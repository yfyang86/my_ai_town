//! Supa：请模型把一部戏换个讲法，或者照现在的讲法收拾得更好。两样东西可以动——
//! 故事线（几条线怎么分、场次照什么次序讲：交织、平行、倒叙、套层、多视角、拉直）
//! 和叙述（一场戏的正文用谁的口气讲：第一人称旁白、第二人称、旁观、不可靠的叙述者、不要旁白）。
//! 模型给的只是提议：这里理成合规的形状（场次一场不少、人物对得上、对白前有人物），
//! 页面给写作者过目，点了才进剧本（town-shared 的 screenplay/supa.ts）。
use crate::completion::{first_object, parse_unclosed, ModelError};
use crate::screenplay::{items, parse_pages, text};
use protocol::{ScreenElement, ScreenElementKind as K, ScreenScene, Screenplay};
use serde_json::{json, Value};

pub const NOTE_MAX_CHARS: usize = 400;
/// 改故事线时最多添几场新戏（套层的头尾、把两条线接上的过场）
const NEW_SCENES_MAX: usize = 6;

/// 故事线的几种讲法：给模型的说明。认不得的返回 None
fn lines_style(style: &str) -> Option<&'static str> {
    Some(match style {
        "interweave" => "交织：分成两到四条线，各有各的人和目的，靠同一件东西、同一个人或同一场意外一次次撞在一起，一条线里的举动成了另一条线的麻烦（像《偷拐抢骗》）。交替着讲，每次换线停在一个悬着的地方。",
        "parallel" => "平行：两到三条线各走各的，同一段时间里并排发生，互相不知道；交替着讲，让观众看出它们的对照，到最后一两场才碰头（像《两杆大烟枪》）。",
        "reverse" => "倒叙：从结局讲起，一场一场往回走，每一场回答上一场留下的「怎么会这样」（像《记忆碎片》）。",
        "frame" => "套层：有人在事后讲这个故事。开头和结尾各添一场讲述的戏，中间必要时回到讲述的人那里一次。",
        "rashomon" => "多视角：同一件事由不同的人各讲一遍，每个人的版本里自己都更有理；把场次按「谁的说法」分成几条线，说法之间留下对不上的地方。",
        "linear" => "拉直：照事情真正发生的先后讲，一条线到底。",
        _ => return None,
    })
}

/// 叙述的几种口气：给模型的说明。narrator 是由谁来讲（没有就是空的）
fn narration_style(style: &str, narrator: &str) -> Option<String> {
    let who = if narrator.is_empty() {
        "主角"
    } else {
        narrator
    };
    Some(match style {
        "first" => format!("第一人称：由{who}当旁白，用「我」讲。旁白写成人物名「{who}」加括注「旁白」再加一句对白；只讲{who}看得见、想得到的，不替别人说心里话。动作行只写{who}在场或看得见的。"),
        "second" => format!("第二人称：动作行对着「你」写，「你」就是{who}——「你推开门」「你没有回头」。不加旁白；别的人物照常写名字。"),
        "third" => "第三人称旁观：动作行只写看得见、听得见的，不进任何人的心里；去掉所有旁白。".to_string(),
        "unreliable" => format!("不可靠的叙述者：由{who}当旁白，用「我」讲（人物名「{who}」加括注「旁白」），可他讲的和画面上发生的对不上——动作行如实写，旁白往对自己有利的方向说，至少留两处明显对不上的地方。"),
        "none" => "不要旁白：去掉所有旁白，把旁白交代的事尽量改成动作行里看得见的东西。".to_string(),
        _ => return None,
    })
}

fn outline(play: &Screenplay) -> String {
    let name = |id: &String| {
        play.characters
            .iter()
            .find(|c| &c.id == id)
            .map(|c| c.name.trim())
            .unwrap_or_default()
    };
    play.scenes
        .iter()
        .enumerate()
        .map(|(i, s)| {
            let present: Vec<&str> = s.present.iter().map(name).collect();
            format!(
                "第 {} 场{}｜在场：{}｜{}",
                i + 1,
                if s.line.trim().is_empty() {
                    String::new()
                } else {
                    format!("｜线：{}", s.line.trim())
                },
                present.join("、"),
                s.synopsis.trim(),
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn asked(note: &str) -> String {
    let note: String = note.trim().chars().take(NOTE_MAX_CHARS).collect();
    if note.is_empty() {
        String::new()
    } else {
        format!("写作者另外的要求：{note}\n")
    }
}

/// 故事线：refactor 是换成 style 那种讲法（可以调次序、添几场过场），否则只在现在的次序上分线、收紧梗概。
pub fn lines_prompt(play: &Screenplay, refactor: bool, style: &str, note: &str) -> Option<String> {
    let task = if refactor {
        format!(
            "把它改成下面这种讲法，重新安排场次的先后：\n{}\n规则：\n- scenes 照新的先后列，原来的每一场都要出现一次、只出现一次，用 \"scene\": 原来的场次号。\n- 确实需要时可以添新的一场（最多 {NEW_SCENES_MAX} 场）：不写 scene，写 \"present\": [在场的人物名] 和 synopsis。\n- 因为换了讲法要改梗概的才写 synopsis（写改好的整段），不用改的不写。",
            lines_style(style)?
        )
    } else {
        "不改场次的先后，也不添不删。看出里面有几条故事线，给每一场标上它属于哪条线；哪一场的梗概松、和别的线接不上，就写一个收紧了的 synopsis（整段），好的不写。scenes 照原来的次序列，用 \"scene\": 场次号。".to_string()
    };
    Some(format!(
        r#"下面是剧本《{}》的分场大纲。{}
只输出一个 JSON 对象：
{{"lines":[{{"name":"线的名字（六个字以内）","about":"这条线讲什么（一句话）"}}],"scenes":[{{"scene":3,"line":"线的名字","synopsis":"……"}}],"notes":"为什么这么排、每条线在哪里碰头（三句话以内）"}}
- 不许添大纲里没有的人物，不许改掉已经发生的事的结果；用大纲的语言写。
{}前情：{}
{}"#,
        play.title.trim(),
        task,
        asked(note),
        play.premise.trim(),
        outline(play),
    ))
}

/// 模型排的故事线理成合规的提议：
/// `{lines:[{name,about}], scenes:[{id}|{synopsis,present} , line?, synopsis?], notes}`。
/// 原来的场次一场不少（漏掉的照原来的先后补在后面）、不重复；不是 refactor 时次序照原样、新添的丢掉。
pub fn parse_lines(reply: &str, play: &Screenplay, refactor: bool) -> Result<Value, ModelError> {
    let invalid = || ModelError::Reply("模型未返回有效 JSON，请再试一次".into());
    let object = first_object(reply).ok_or_else(invalid)?;
    let raw = parse_unclosed(object.trim_end()).map_err(|_| invalid())?;
    let line = |v: &Value| text(v, protocol::SCREEN_LINE_CHARS);
    let mut lines: Vec<Value> = Vec::new();
    for l in items(&raw["lines"]).take(8) {
        let name = line(&l["name"]);
        if !name.is_empty() && !lines.iter().any(|x| x["name"] == name.as_str()) {
            lines.push(json!({ "name": name, "about": text(&l["about"], 120) }));
        }
    }
    let mut seen: Vec<usize> = Vec::new();
    let mut scenes: Vec<(Option<usize>, Value)> = Vec::new();
    let mut added = 0;
    for item in items(&raw["scenes"]).take(protocol::SCREEN_SCENES_MAX) {
        let at = item["scene"]
            .as_u64()
            .or_else(|| item["scene"].as_str().and_then(|s| s.trim().parse().ok()))
            .and_then(|n| (n as usize).checked_sub(1))
            .filter(|i| *i < play.scenes.len());
        let synopsis = text(&item["synopsis"], 600);
        let mut entry = serde_json::Map::new();
        match at {
            Some(i) if !seen.contains(&i) => {
                seen.push(i);
                entry.insert("id".into(), play.scenes[i].id.clone().into());
                if !synopsis.is_empty() && synopsis != play.scenes[i].synopsis.trim() {
                    entry.insert("synopsis".into(), synopsis.into());
                }
            }
            Some(_) => continue,
            None => {
                if !refactor
                    || synopsis.is_empty()
                    || added >= NEW_SCENES_MAX
                    || play.scenes.len() + added >= protocol::SCREEN_SCENES_MAX
                {
                    continue;
                }
                added += 1;
                let present: Vec<&str> = items(&item["present"])
                    .filter_map(Value::as_str)
                    .filter_map(|name| {
                        play.characters
                            .iter()
                            .find(|c| c.name.trim() == name.trim())
                            .map(|c| c.id.as_str())
                    })
                    .collect();
                entry.insert("synopsis".into(), synopsis.into());
                entry.insert("present".into(), json!(present));
            }
        }
        let name = line(&item["line"]);
        if !name.is_empty() {
            if !lines.iter().any(|x| x["name"] == name.as_str()) {
                lines.push(json!({ "name": name, "about": "" }));
            }
            entry.insert("line".into(), name.into());
        }
        scenes.push((at, Value::Object(entry)));
    }
    if seen.is_empty() {
        return Err(ModelError::Reply("模型没排出场次，请再试一次".into()));
    }
    // 漏掉的场次补在后面；只是收拾时次序照原样
    for (i, s) in play.scenes.iter().enumerate() {
        if !seen.contains(&i) {
            scenes.push((Some(i), json!({ "id": s.id })));
        }
    }
    if !refactor {
        scenes.sort_by_key(|(at, _)| *at);
    }
    let scenes: Vec<Value> = scenes.into_iter().map(|(_, v)| v).collect();
    Ok(json!({ "lines": lines, "scenes": scenes, "notes": text(&raw["notes"], 400) }))
}

/// 假模型的故事线（测试用）：单数场一条线、双数场一条线；refactor 时把最后一场提到最前、
/// 再添一场过场和一场指不到的场次（parse_lines 要去掉），故意漏掉第二场（要补回来）
pub fn mock_lines(play: &Screenplay, refactor: bool) -> String {
    let entry =
        |i: usize| json!({ "scene": i + 1, "line": if i % 2 == 0 { "明线" } else { "暗线" } });
    let n = play.scenes.len();
    let mut scenes: Vec<Value> = (0..n).map(entry).collect();
    if refactor {
        scenes.rotate_right(1);
        if n > 1 {
            scenes.retain(|s| s["scene"] != 2);
        }
        scenes.push(
            json!({ "line": "明线", "synopsis": "两条线在这里碰头。", "present": ["不存在的人"] }),
        );
        scenes.push(json!({ "scene": 999, "line": "暗线" }));
    } else if let Some(first) = scenes.first_mut() {
        first["synopsis"] = "收紧了的梗概。".into();
    }
    json!({
        "lines": [{ "name": "明线", "about": "台面上的事" }, { "name": "暗线", "about": "台面下的事" }],
        "scenes": scenes,
        "notes": "假模型排的。",
    })
    .to_string()
}

fn cast<'a>(play: &'a Screenplay, scene: &ScreenScene) -> Vec<&'a str> {
    scene
        .present
        .iter()
        .filter_map(|id| play.characters.iter().find(|c| &c.id == id))
        .map(|c| c.name.trim())
        .collect()
}

fn pages_text(scene: &ScreenScene) -> String {
    let mut out = String::new();
    for e in &scene.elements {
        let line = match e.kind {
            K::Action => format!("[动作] {}", e.text.trim()),
            K::Character => format!("[人物] {}", e.text.trim()),
            K::Parenthetical => format!("[括注] {}", e.text.trim()),
            K::Dialogue => format!("[对白] {}", e.text.trim()),
            K::Transition | K::Note => continue,
        };
        out.push_str(&line);
        out.push('\n');
    }
    out
}

/// 叙述：refactor 是把这场戏的正文换成 style 那种口气，否则照现在的口气收拾（动作行收紧、旁白去掉废话）。
pub fn narration_prompt(
    play: &Screenplay,
    scene: &ScreenScene,
    refactor: bool,
    style: &str,
    narrator: &str,
    note: &str,
) -> Option<String> {
    let task = if refactor {
        format!(
            "把叙述换成下面这种口气：\n{}",
            narration_style(style, narrator)?
        )
    } else {
        "不换口气，照现在的讲法收拾：动作行收紧到看得见的东西，重复的、解释心里话的删掉；有旁白就让它少说一点、说得更像这个人。".to_string()
    };
    Some(format!(
        r#"下面是剧本《{}》里一场戏的正文。{}
只输出一个 JSON 对象：
{{"elements":[{{"kind":"action|character|parenthetical|dialogue","text":"……"}}]}}
规则：
- 人物之间说的对白一句都不许改、不许删、不许换次序，原样抄回来；你只动动作行和旁白。
- 每句对白前面是一个 character（只写名字，只能是：{}），括注（parenthetical）不带括号。旁白也是对白：人物名后面跟一个内容是「旁白」的括注。
- 不许添正文里没有的事；用正文原来的语言。
{}场景梗概：{}
正文：
{}"#,
        play.title.trim(),
        task,
        cast(play, scene).join("、"),
        asked(note),
        scene.synopsis.trim(),
        pages_text(scene),
    ))
}

/// 模型改的正文理成合规的段落（和「整理成页」同一套规矩）
pub fn parse_narration(
    reply: &str,
    play: &Screenplay,
    scene: &ScreenScene,
) -> Result<Vec<ScreenElement>, ModelError> {
    parse_pages(reply, &cast(play, scene))
}

/// 假模型改的叙述（测试用）：开头添一句旁白，对白原样
pub fn mock_narration(play: &Screenplay, scene: &ScreenScene, narrator: &str) -> String {
    let who = if narrator.is_empty() {
        cast(play, scene).first().copied().unwrap_or_default()
    } else {
        narrator
    };
    let mut elements = vec![
        json!({"kind":"character","text":who}),
        json!({"kind":"parenthetical","text":"旁白"}),
        json!({"kind":"dialogue","text":"那天晚上的事，我记得很清楚。"}),
    ];
    for e in &scene.elements {
        let kind = match e.kind {
            K::Action => "action",
            K::Character => "character",
            K::Parenthetical => "parenthetical",
            K::Dialogue => "dialogue",
            K::Transition | K::Note => continue,
        };
        elements.push(json!({ "kind": kind, "text": e.text }));
    }
    json!({ "elements": elements }).to_string()
}
