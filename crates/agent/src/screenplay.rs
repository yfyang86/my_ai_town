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

pub(crate) fn text(value: &Value, max: usize) -> String {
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

pub(crate) fn items(value: &Value) -> impl Iterator<Item = &Value> {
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
            line: String::new(),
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
        events: Vec::new(),
        chronology: Vec::new(),
        dream: Vec::new(),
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

/// 一条排演里的一句：谁说的、说了什么、（有的话）说之前心里想的
pub struct TakeLine<'a> {
    pub name: &'a str,
    pub text: &'a str,
    pub thought: &'a str,
}

/// 文稿不是用中文写的时候，在题面后面添一句：给人看的字照文稿的语言写。
/// 看的是文稿本身（`sample`：提纲、梗概、台词），不是界面的语言；中文文稿的题面一字不变。
pub fn in_script_language(prompt: String, sample: &str) -> String {
    let han = sample
        .chars()
        .filter(|c| ('\u{4e00}'..='\u{9fff}').contains(c))
        .count();
    let letters = sample.chars().filter(|c| c.is_alphabetic()).count();
    if letters == 0 || han * 5 >= letters {
        return prompt;
    }
    format!(
        "{prompt}\n\n这份文稿不是用中文写的：你写给人看的文字（梗概、叙述、对白、回答、说明）一律用文稿本身的语言，人名地名照原样；JSON 的键名、格式和上面规定的取值不变。\nThe script is not in Chinese: write every human-readable string in the script's own language."
    )
}

/// 问角色、整理成页时带进题面的台词最多这么多句：放不下时留靠后的
const TAKE_LINES_SHOWN: usize = 80;
pub const QUESTION_MAX_CHARS: usize = 400;

fn take_lines(lines: &[TakeLine<'_>], own: Option<&str>) -> String {
    let from = lines.len().saturating_sub(TAKE_LINES_SHOWN);
    lines[from..]
        .iter()
        .map(|l| {
            // 别人心里想的他不知道：只带自己的
            let inner = if Some(l.name) == own && !l.thought.is_empty() {
                format!("（你当时心里：{}）", l.thought)
            } else {
                String::new()
            };
            format!("{}：{}{}", l.name, l.text, inner)
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// 排完一条之后在戏外问一个角色：只凭这一条里他带着的东西、说过听过的话和当时的念头回答
pub fn ask_prompt(
    scene: &protocol::StageScene,
    name: &str,
    persona: &str,
    lines: &[TakeLine<'_>],
    question: &str,
) -> String {
    let part = scene.cast.iter().find(|p| p.name.trim() == name);
    let mut given = String::new();
    if !persona.trim().is_empty() {
        given.push_str(&format!("你是这样的人：{}\n", persona.trim()));
    }
    for (label, value) in part.into_iter().flat_map(|p| {
        [
            ("想要的", &p.wants),
            ("挡着的", &p.obstacle),
            ("瞒着的", &p.hides),
            ("进场时知道的", &p.knows),
        ]
    }) {
        if !value.trim().is_empty() {
            given.push_str(&format!("{label}：{}\n", value.trim()));
        }
    }
    format!(
        "你是剧本《{}》里的{name}。刚排完一场戏：{}。{}\n{given}这场戏里说过的话：\n{}\n\n\
编剧在戏外问你：{}\n以{name}的身份、用第一人称老实回答，三五句话，说出当时为什么那样说、那样做；\
只凭上面这些，不知道的就说不知道，不要编后面的剧情。直接写回答，不要别的。",
        scene.title.trim(),
        scene.heading.trim(),
        scene.synopsis.trim(),
        take_lines(lines, Some(name)),
        question.trim(),
    )
}

pub fn mock_answer(name: &str, question: &str) -> String {
    format!(
        "（离线）{name}：关于「{}」，我当时只是照这场戏里想要的去说。",
        question.trim()
    )
}

/// 一条排演整理成剧本的一段正文：模型排版式、删掉兜圈子的话，不许添新的内容
pub fn pages_prompt(scene: &protocol::StageScene, lines: &[TakeLine<'_>]) -> String {
    let names: Vec<&str> = scene.cast.iter().map(|p| p.name.trim()).collect();
    format!(
        r#"下面是一场戏排演出来的台词。把它整理成剧本正文，只输出一个 JSON 对象：
{{"elements":[{{"kind":"action|character|parenthetical|dialogue","text":"……"}}]}}
规则：
- 每句对白前面是一个 character（只写名字，只能是：{}），带动作或语气时中间加一个 parenthetical（不带括号，十来个字以内）。
- 台词里括号写的大段动作改成 action，放在那句对白前后。开头可以有一个 action 交代场面。
- 删掉重复、兜圈子、互相客套的话；意思相同的几句留最好的一句。可以把一句话收短，不许添台词里没有的事，不许换说话的人，次序不变。
- 用台词原来的语言。
场景：{}
梗概：{}
台词：
{}"#,
        names.join("、"),
        scene.heading.trim(),
        scene.synopsis.trim(),
        take_lines(lines, None),
    )
}

/// 模型排的那一段理成合规的段落：种类认得、人物是在场的人、对白前面有人物，其余丢掉
pub fn parse_pages(
    reply: &str,
    names: &[&str],
) -> Result<Vec<protocol::ScreenElement>, ModelError> {
    use protocol::ScreenElementKind as K;
    let invalid = || ModelError::Reply("模型未返回有效 JSON，请再试一次".into());
    let object = first_object(reply).ok_or_else(invalid)?;
    let raw = parse_unclosed(object.trim_end()).map_err(|_| invalid())?;
    let mut out: Vec<protocol::ScreenElement> = Vec::new();
    let mut speaker = false;
    for item in items(&raw["elements"]) {
        let body = text(&item["text"], 2000);
        let kind = match item["kind"].as_str() {
            Some("action") => K::Action,
            Some("character") => K::Character,
            Some("parenthetical") => K::Parenthetical,
            Some("dialogue") => K::Dialogue,
            _ => continue,
        };
        if body.is_empty() {
            continue;
        }
        match kind {
            K::Character => {
                speaker = names.contains(&body.as_str());
                if !speaker {
                    continue;
                }
            }
            K::Parenthetical | K::Dialogue if !speaker => continue,
            K::Action => speaker = false,
            _ => {}
        }
        let body = if kind == K::Parenthetical {
            body.trim_matches(['（', '）', '(', ')']).to_string()
        } else {
            body
        };
        out.push(protocol::ScreenElement {
            kind,
            text: body,
            alts: Vec::new(),
        });
        if out.len() >= protocol::SCREEN_ELEMENTS_MAX {
            break;
        }
    }
    // 没跟着对白的人物名去掉
    let mut kept = Vec::new();
    for (i, e) in out.iter().enumerate() {
        let spoken = out[i + 1..]
            .iter()
            .take_while(|n| n.kind != K::Character && n.kind != K::Action)
            .any(|n| n.kind == K::Dialogue);
        if e.kind != K::Character || spoken {
            kept.push(e.clone());
        }
    }
    if !kept.iter().any(|e| e.kind == K::Dialogue) {
        return Err(ModelError::Reply("模型没排出对白，请再试一次".into()));
    }
    Ok(kept)
}

/// 假模型的整理（测试用）：每句原样排成人物加对白，外加一个指不到人的名字，parse_pages 要去掉
pub fn mock_pages(lines: &[TakeLine<'_>]) -> String {
    let mut elements = vec![
        json!({"kind":"character","text":"不在场的人"}),
        json!({"kind":"dialogue","text":"这句不该留下。"}),
    ];
    for l in lines {
        elements.push(json!({"kind":"character","text":l.name}));
        elements.push(json!({"kind":"dialogue","text":l.text}));
    }
    json!({ "elements": elements }).to_string()
}

/// 请模型从分场大纲里找关键的事：每件事一句话、发生在第几场、谁在第几场知道的。
/// 只是提议：页面一件一件给写作者看，点了才进剧本。
pub fn events_prompt(play: &Screenplay) -> String {
    let name = |id: &String| {
        play.characters
            .iter()
            .find(|c| &c.id == id)
            .map(|c| c.name.trim())
            .unwrap_or_default()
    };
    let scenes: Vec<String> = play
        .scenes
        .iter()
        .enumerate()
        .map(|(i, s)| {
            let present: Vec<&str> = s.present.iter().map(name).collect();
            let hides: Vec<String> = s
                .given
                .iter()
                .filter(|g| !g.hides.trim().is_empty())
                .map(|g| format!("{}瞒着：{}", name(&g.character), g.hides.trim()))
                .collect();
            format!(
                "第 {} 场｜在场：{}｜{}{}",
                i + 1,
                present.join("、"),
                s.synopsis.trim(),
                if hides.is_empty() {
                    String::new()
                } else {
                    format!("｜{}", hides.join("；"))
                }
            )
        })
        .collect();
    format!(
        r#"下面是剧本《{}》的分场大纲。找出推动故事的关键的事（发生了什么、谁做了什么、哪个秘密），只输出一个 JSON 对象：
{{"events":[{{"text":"一句话说清这件事（二十字左右）","scene":这件事发生在第几场,"learns":[{{"character":"人物名","scene":他在第几场知道的}}]}}]}}
规则：
- 最多 12 件，只挑后面的戏会用到的；不要把每场的梗概重抄一遍。
- learns 只写一眼看得出的：做这件事的人和当场看见的人写发生的那一场，大纲明说后来才知道的写后来那一场。拿不准的不写，写作者自己会补；不用反复推敲。
- 人物名只能用在场名单里出现过的名字，场次用数字。
- 用大纲的语言写。
前情：{}
{}"#,
        play.title.trim(),
        play.premise.trim(),
        scenes.join("\n"),
    )
}

/// 模型提的事理成合规的：场次和人对得上的留下，其余丢掉；编号从 taken 之后接着给
pub fn parse_events(
    reply: &str,
    play: &Screenplay,
) -> Result<Vec<protocol::ScreenEvent>, ModelError> {
    let invalid = || ModelError::Reply("模型未返回有效 JSON，请再试一次".into());
    let object = first_object(reply).ok_or_else(invalid)?;
    let raw = parse_unclosed(object.trim_end()).map_err(|_| invalid())?;
    let scene = |v: &Value| {
        v.as_u64()
            .or_else(|| v.as_str().and_then(|s| s.trim().parse().ok()))
            .and_then(|n| play.scenes.get((n as usize).checked_sub(1)?))
            .map(|s| s.id.clone())
    };
    let mut out: Vec<protocol::ScreenEvent> = Vec::new();
    let mut n = 0;
    for item in items(&raw["events"]).take(24) {
        let body = text(&item["text"], 120);
        if body.is_empty() {
            continue;
        }
        let mut learns: Vec<protocol::ScreenLearn> = Vec::new();
        for l in items(&item["learns"]) {
            let who = text(&l["character"], 24);
            let Some(c) = play.characters.iter().find(|c| c.name.trim() == who) else {
                continue;
            };
            let Some(at) = scene(&l["scene"]) else {
                continue;
            };
            if !learns.iter().any(|x| x.character == c.id) {
                learns.push(protocol::ScreenLearn {
                    character: c.id.clone(),
                    scene: at,
                });
            }
        }
        // 编号不和剧本里已有的撞
        let id = loop {
            n += 1;
            let id = format!("e{n}");
            if !play.events.iter().any(|e| e.id == id) {
                break id;
            }
        };
        out.push(protocol::ScreenEvent {
            id,
            text: body,
            scene: scene(&item["scene"]).unwrap_or_default(),
            learns,
        });
    }
    if out.is_empty() {
        return Err(ModelError::Reply("模型没找出关键的事，请再试一次".into()));
    }
    Ok(out)
}

/// 假模型提的事（测试用）：第一场的梗概当一件事，在场的第一个人当场知道；外加一个不存在的人，parse_events 要去掉
pub fn mock_events(play: &Screenplay) -> String {
    let first = play.scenes.first();
    let who = first
        .and_then(|s| s.present.first())
        .and_then(|id| play.characters.iter().find(|c| &c.id == id))
        .map(|c| c.name.clone())
        .unwrap_or_default();
    json!({ "events": [{
        "text": first.map(|s| s.synopsis.trim()).filter(|t| !t.is_empty()).unwrap_or("出了一件事"),
        "scene": 1,
        "learns": [{ "character": who, "scene": 1 }, { "character": "不存在的人", "scene": 1 }],
    }] })
    .to_string()
}
