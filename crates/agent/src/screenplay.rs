//! 编剧室：把一段故事或提纲交给模型，要回一份分场大纲——人物、地点、每场戏的场景头、梗概、谁在场、
//! 各人带着什么进这场戏。模型不写台词：台词是写作者的，或者以后排演时演员自己说的。
//! 模型写的不一定守规矩：`tidy` 理一遍（名字对上编号、条数和字数收进上限、指不到的引用去掉），
//! 理出来的就是一份合规的剧本（protocol::Screenplay），页面过目后才换掉手上的。
use crate::completion::{first_object, parse_unclosed, ModelError};
use protocol::{
    ScreenCharacter, ScreenGiven, ScreenLocation, ScreenScene, ScreenSceneStatus, ScreenSetting,
    Screenplay, SCREENPLAY_VERSION, SCREEN_CHARACTERS_MAX, SCREEN_LOCATIONS_MAX,
};
use serde_json::{json, Value};

pub const OUTLINE_MAX_CHARS: usize = 12000;
pub const SCENES: std::ops::RangeInclusive<u64> = 1..=40;

/// 任务说明和输出格式；SCENES 由 prompt() 换。
const TEMPLATE: &str = r#"你是一位编剧的搭档。下面是一段故事或提纲，请把它拆成大约 SCENES 场戏的分场大纲。
你只搭架子：谁、在哪、什么时候、这场戏要发生什么转折、每个人带着什么进来。不要写台词，不要替写作者决定结局里没写的事。

只输出一个 JSON 对象，不要任何解释，结构如下：
{
  "title": "剧名，12 字以内",
  "logline": "一句话梗概，60 字以内",
  "premise": "开场前所有人物都知道的前情，200 字以内",
  "characters": [{
    "name": "名字", "age": "年龄数字", "gender": "男或女", "occupation": "职业",
    "intro": "一句话简介", "tags": ["三四个性格词"], "personality": "性格，80 字以内",
    "speech": "说话方式", "background": "经历，80 字以内", "drives": "整部戏里想要什么"
  }],
  "locations": [{"name": "地点名，8 字以内"}],
  "scenes": [{
    "setting": "int 或 ext",
    "location": "locations 里的地点名",
    "time": "日、夜、黄昏、清晨之类",
    "synopsis": "这场戏发生什么、转折在哪，80 字以内",
    "present": ["在场人物的名字"],
    "given": [{
      "character": "在场人物的名字",
      "wants": "这场戏里他想要什么",
      "obstacle": "什么挡着他（没有就不写）",
      "hides": "他在这场戏里瞒着什么（没有就不写）",
      "enters": "他怎么进这场戏：已经在场、推门进来、被叫来……（没有就不写）"
    }]
  }]
}
规则：
- 人物 2–12 个，只写有戏的人；每场戏在场 2–6 人，present 里的每个人都要有一条 given。
- 每场戏只在一个地点、一段连续的时间里；换了地点或隔了时间就是下一场。
- given 里的 wants 要具体到这场戏里做得到、看得见的事，在场的人想要的东西要互相顶着。
- 用和提纲相同的语言写。
"#;

pub fn prompt(text: &str, scenes: u64) -> String {
    format!(
        "{}\n故事或提纲：\n{}",
        TEMPLATE.replace("SCENES", &scenes.to_string()),
        text.trim()
    )
}

fn text(value: &Value, max: usize) -> String {
    value
        .as_str()
        .map(str::trim)
        .unwrap_or_default()
        .chars()
        .take(max)
        .collect()
}

fn short(value: &Value, max: usize) -> String {
    match value {
        Value::Number(n) => n.to_string(),
        other => text(other, max),
    }
}

fn items(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

/// 模型的回复或导入的东西理成一份合规的剧本。人物、地点按名字对上，编号这里给。
pub fn tidy(raw: &Value, id: &str) -> Result<Screenplay, String> {
    let mut characters: Vec<ScreenCharacter> = Vec::new();
    for c in items(&raw["characters"]).take(SCREEN_CHARACTERS_MAX) {
        let name = text(&c["name"], 24);
        if name.is_empty() || characters.iter().any(|x| x.name == name) {
            continue;
        }
        characters.push(ScreenCharacter {
            id: format!("c{}", characters.len() + 1),
            name,
            intro: text(&c["intro"], 200),
            age: short(&c["age"], 8),
            gender: text(&c["gender"], 8),
            occupation: text(&c["occupation"], 40),
            personality: text(&c["personality"], 400),
            speech: text(&c["speech"], 400),
            background: text(&c["background"], 400),
            drives: text(&c["drives"], 400),
            tags: items(&c["tags"])
                .map(|t| text(t, 12))
                .filter(|t| !t.is_empty())
                .take(8)
                .collect(),
            template: None,
            model: None,
            direction: String::new(),
        });
    }
    let mut locations: Vec<ScreenLocation> = Vec::new();
    let place = |name: String, locations: &mut Vec<ScreenLocation>| -> String {
        if name.is_empty() {
            return String::new();
        }
        if let Some(found) = locations.iter().find(|l| l.name == name) {
            return found.id.clone();
        }
        if locations.len() >= SCREEN_LOCATIONS_MAX {
            return String::new();
        }
        let id = format!("l{}", locations.len() + 1);
        locations.push(ScreenLocation {
            id: id.clone(),
            name,
            place: None,
        });
        id
    };
    for l in items(&raw["locations"]) {
        place(text(&l["name"], 40), &mut locations);
    }
    let who = |name: &Value, characters: &[ScreenCharacter]| {
        let name = text(name, 24);
        characters
            .iter()
            .find(|c| c.name == name)
            .map(|c| c.id.clone())
    };
    let mut scenes: Vec<ScreenScene> = Vec::new();
    for s in items(&raw["scenes"]).take(*SCENES.end() as usize) {
        let mut present: Vec<String> = Vec::new();
        let mut given: Vec<ScreenGiven> = Vec::new();
        for g in items(&s["given"]) {
            let Some(character) = who(&g["character"], &characters) else {
                continue;
            };
            if given.iter().any(|x| x.character == character) {
                continue;
            }
            given.push(ScreenGiven {
                character,
                wants: text(&g["wants"], 300),
                obstacle: text(&g["obstacle"], 300),
                hides: text(&g["hides"], 300),
                enters: text(&g["enters"], 120),
                direction: String::new(),
                knows: String::new(),
                knows_edited: false,
            });
        }
        for id in items(&s["present"])
            .filter_map(|n| who(n, &characters))
            .chain(given.iter().map(|g| g.character.clone()))
        {
            if !present.contains(&id) {
                present.push(id);
            }
        }
        let synopsis = text(&s["synopsis"], 400);
        if synopsis.is_empty() && present.is_empty() {
            continue;
        }
        scenes.push(ScreenScene {
            id: format!("s{}", scenes.len() + 1),
            setting: match s["setting"].as_str().unwrap_or_default() {
                "ext" => ScreenSetting::Ext,
                "int_ext" => ScreenSetting::IntExt,
                _ => ScreenSetting::Int,
            },
            location: place(text(&s["location"], 40), &mut locations),
            time: text(&s["time"], 12),
            synopsis,
            present,
            given,
            elements: Vec::new(),
            direction: String::new(),
            status: ScreenSceneStatus::Outline,
        });
    }
    if scenes.is_empty() {
        return Err("一场戏也没有".into());
    }
    let title = text(&raw["title"], 40);
    let play = Screenplay {
        version: SCREENPLAY_VERSION,
        id: id.to_string(),
        title: if title.is_empty() {
            "未命名".into()
        } else {
            title
        },
        logline: text(&raw["logline"], 200),
        premise: text(&raw["premise"], 600),
        direction: String::new(),
        map: None,
        characters,
        locations,
        scenes,
        updated_at: 0,
    };
    play.validate()?;
    Ok(play)
}

/// 模型的回复：取出第一个 JSON 对象，理成合规的剧本
pub fn parse(reply: &str, id: &str) -> Result<Screenplay, ModelError> {
    let invalid = || ModelError::Reply("模型未返回有效 JSON，请改一改提纲后重试".into());
    let object = first_object(reply).ok_or_else(invalid)?;
    let raw = parse_unclosed(object.trim_end()).map_err(|_| invalid())?;
    tidy(&raw, id).map_err(|e| ModelError::Reply(format!("模型写的大纲用不了：{e}")))
}

/// 假模型的回复（测试用）：两个人、两场戏，第二场里引用了一个不存在的人，tidy 要去掉
pub fn mock_reply(outline: &str) -> String {
    let title: String = outline.trim().chars().take(8).collect();
    json!({
        "title": if title.is_empty() { "假剧本".to_string() } else { title },
        "logline": "两个人把一件事说清楚。",
        "premise": "镇上出了一件事。",
        "characters": [
            { "name": "甲", "age": 30, "gender": "男", "occupation": "店主", "intro": "开店的", "tags": ["稳"],
              "personality": "稳重", "speech": "平常", "background": "一直在镇上", "drives": "把店开下去" },
            { "name": "乙", "age": "28", "gender": "女", "occupation": "邻居", "intro": "住隔壁", "tags": ["直"],
              "personality": "直爽", "speech": "快", "background": "刚搬来", "drives": "弄清真相" },
        ],
        "locations": [{ "name": "店里" }],
        "scenes": [
            { "setting": "int", "location": "店里", "time": "日", "synopsis": "乙上门问话，甲躲闪。",
              "present": ["甲", "乙"],
              "given": [{ "character": "甲", "wants": "把乙打发走", "hides": "昨晚不在店里" },
                        { "character": "乙", "wants": "问出昨晚的事", "enters": "推门进来" }] },
            { "setting": "ext", "location": "街上", "time": "夜", "synopsis": "甲追出来说了实话。",
              "present": ["甲", "乙", "丙"],
              "given": [{ "character": "甲", "wants": "让乙别说出去" }] },
        ],
    })
    .to_string()
}
