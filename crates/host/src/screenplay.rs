//! 编剧室在管理服务这边调模型的几步。理稿的规则在 agent 的 screenplay.rs；剧本文件由管理服务读写。
use crate::application::Application;
use crate::HostError;
use agent::screenplay::{self, TakeLine, OUTLINE_MAX_CHARS, QUESTION_MAX_CHARS, SCENES};
use serde_json::{json, Value};

/// 当前连着的模型：调用的目标和服务商的名字
pub(crate) fn active(app: &Application) -> Result<(crate::llm::LlmTarget, String), HostError> {
    let providers = crate::config::load_providers(&app.providers_path)?;
    let active = providers
        .active
        .as_ref()
        .ok_or_else(|| HostError::Config("请先在首页的「设定」里连接一个模型".into()))?;
    let provider = providers
        .providers
        .iter()
        .find(|p| p.id == active.provider)
        .map(|p| p.name.clone())
        .ok_or_else(|| HostError::Config("服务商不存在".into()))?;
    let credentials = crate::config::load_credentials(&app.credentials_path)?;
    let target = crate::llm::LlmTarget::active(&providers, &credentials)
        .ok_or_else(|| HostError::Config("服务商不存在".into()))?;
    Ok((target, provider))
}

/// 提纲 → 分场大纲（一份还没存的剧本）。调一次模型；mock 时用固定的回复。
pub fn outline(app: &Application, body: &Value, mock: bool) -> Result<Value, HostError> {
    let text = body["text"]
        .as_str()
        .map(str::trim)
        .filter(|o| !o.is_empty() && o.chars().count() <= OUTLINE_MAX_CHARS)
        .ok_or_else(|| HostError::Runtime(format!("故事或提纲须为 1–{OUTLINE_MAX_CHARS} 字")))?;
    let scenes = match &body["scenes"] {
        Value::Null => 8,
        n => n.as_u64().filter(|n| SCENES.contains(n)).ok_or_else(|| {
            HostError::Runtime(format!("场数要在 {}–{} 之间", SCENES.start(), SCENES.end()))
        })?,
    };
    let id = body["id"].as_str().unwrap_or("draft");
    if mock {
        let play = screenplay::parse(&screenplay::mock_reply(text), id)?;
        return Ok(json!({ "screenplay": play, "model": "mock", "provider": "mock" }));
    }
    let (target, provider) = active(app)?;
    let prompt = screenplay::in_script_language(screenplay::prompt(text, scenes), text);
    let reply = crate::llm::chat_completion(&target, &prompt)?;
    let play = screenplay::parse(&reply, id)?;
    Ok(json!({ "screenplay": play, "model": target.model, "provider": provider }))
}

/// 一句排出来的话：谁、说了什么、开口前想的
type Spoken = (String, String, String);

/// 一条排演里用得上的东西：当时的那场戏，和说过的话（`lines` 每项 `{name, text, thought?}`，下场的不算）
fn take_parts(take: &Value) -> Result<(protocol::StageScene, Vec<Spoken>), HostError> {
    let scene: protocol::StageScene = serde_json::from_value(take["setup"]["scene"].clone())
        .map_err(|_| HostError::Runtime("这条排演没有记下当时的设定".into()))?;
    let field = |l: &Value, key: &str| l[key].as_str().unwrap_or_default().trim().to_string();
    let lines: Vec<_> = take["lines"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|l| l["exit"] != true)
        .map(|l| (field(l, "name"), field(l, "text"), field(l, "thought")))
        .filter(|l| !l.0.is_empty() && !l.1.is_empty())
        .collect();
    if lines.is_empty() {
        return Err(HostError::Runtime("这条排演没有留下台词".into()));
    }
    Ok((scene, lines))
}

/// 剧本里写作者自己写的字（梗概和正文），用来看这份文稿是什么语言
fn written(play: &protocol::Screenplay) -> String {
    play.scenes
        .iter()
        .flat_map(|s| {
            std::iter::once(s.synopsis.as_str()).chain(s.elements.iter().map(|e| e.text.as_str()))
        })
        .collect()
}

fn spoken(lines: &[Spoken]) -> String {
    lines.iter().map(|(_, text, _)| text.as_str()).collect()
}

fn borrowed(lines: &[Spoken]) -> Vec<TakeLine<'_>> {
    lines
        .iter()
        .map(|(name, text, thought)| TakeLine {
            name,
            text,
            thought,
        })
        .collect()
}

/// 排完之后在戏外问一个角色。`take` 是管理服务读出来的那一条（记录加配好想法的台词），
/// `persona` 是剧本里这个人物的人设。答完就完，不留在任何地方。
pub fn ask(
    app: &Application,
    take: &Value,
    persona: &str,
    body: &Value,
    mock: bool,
) -> Result<Value, HostError> {
    let (scene, lines) = take_parts(take)?;
    let name = body["character"].as_str().unwrap_or_default().trim();
    if !scene.cast.iter().any(|p| p.name.trim() == name) {
        return Err(HostError::Runtime("这个人物不在这条排演里".into()));
    }
    let question = body["question"]
        .as_str()
        .map(str::trim)
        .filter(|q| !q.is_empty() && q.chars().count() <= QUESTION_MAX_CHARS)
        .ok_or_else(|| HostError::Runtime(format!("问题须为 1–{QUESTION_MAX_CHARS} 字")))?;
    if mock {
        return Ok(json!({ "answer": screenplay::mock_answer(name, question), "model": "mock" }));
    }
    let (target, _) = active(app)?;
    let prompt = screenplay::ask_prompt(&scene, name, persona, &borrowed(&lines), question);
    let prompt = screenplay::in_script_language(prompt, &format!("{question}{}", spoken(&lines)));
    let answer = crate::llm::chat_completion(&target, &prompt)?;
    Ok(json!({ "answer": answer.trim(), "model": target.model }))
}

/// 一条排演整理成一段剧本正文（人物、括注、对白、动作），交给写作者过目；不动剧本。
pub fn pages(app: &Application, take: &Value, mock: bool) -> Result<Value, HostError> {
    let (scene, lines) = take_parts(take)?;
    let lines = borrowed(&lines);
    let names: Vec<&str> = scene.cast.iter().map(|p| p.name.trim()).collect();
    if mock {
        let elements = screenplay::parse_pages(&screenplay::mock_pages(&lines), &names)?;
        return Ok(json!({ "elements": elements, "model": "mock" }));
    }
    let (target, _) = active(app)?;
    let prompt = screenplay::pages_prompt(&scene, &lines);
    let said: String = lines.iter().map(|l| l.text).collect();
    let reply =
        crate::llm::chat_completion(&target, &screenplay::in_script_language(prompt, &said))?;
    let elements = screenplay::parse_pages(&reply, &names)?;
    Ok(json!({ "elements": elements, "model": target.model }))
}

/// 从分场大纲里找关键的事（提议，不动剧本）。调一次模型。
pub fn events(
    app: &Application,
    play: &protocol::Screenplay,
    mock: bool,
) -> Result<Value, HostError> {
    if play.scenes.iter().all(|s| s.synopsis.trim().is_empty()) {
        return Err(HostError::Runtime(
            "先给场次写上梗概，才找得出关键的事".into(),
        ));
    }
    if mock {
        let events = screenplay::parse_events(&screenplay::mock_events(play), play)?;
        return Ok(json!({ "events": events, "model": "mock" }));
    }
    let (target, _) = active(app)?;
    let prompt = screenplay::in_script_language(screenplay::events_prompt(play), &written(play));
    let reply = crate::llm::chat_completion(&target, &prompt)?;
    let events = screenplay::parse_events(&reply, play)?;
    Ok(json!({ "events": events, "model": target.model }))
}

/// Supa：请模型把故事线或一场戏的叙述换个讲法、或者照现在的讲法收拾（提议，不动剧本）。调一次模型。
/// 请求：`{target: "storylines"|"narration", mode: "polish"|"refactor", style, scene?, narrator?, note?}`。
pub fn supa(
    app: &Application,
    play: &protocol::Screenplay,
    body: &Value,
    mock: bool,
) -> Result<Value, HostError> {
    use agent::supa;
    let bad = |message: &str| HostError::Runtime(message.into());
    let word = |key: &str| body[key].as_str().unwrap_or_default().trim();
    let refactor = match word("mode") {
        "polish" => false,
        "refactor" => true,
        _ => return Err(bad("要说清是收拾还是改成另一种讲法")),
    };
    let (style, note) = (word("style"), word("note"));
    // 讲法认不得时先拒掉（假模型也一样），再调模型
    let ask = |prompt: Option<String>, mocked: &dyn Fn() -> String| {
        let prompt = prompt.ok_or_else(|| bad("没有这种讲法"))?;
        if mock {
            return Ok::<_, HostError>((mocked(), "mock".to_string()));
        }
        let (target, _) = active(app)?;
        let prompt = agent::screenplay::in_script_language(prompt, &written(play));
        Ok((crate::llm::chat_completion(&target, &prompt)?, target.model))
    };
    match word("target") {
        "storylines" => {
            if play.scenes.len() < 2 || play.scenes.iter().all(|s| s.synopsis.trim().is_empty()) {
                return Err(bad("先有两场以上写了梗概的戏，才排得了故事线"));
            }
            let (reply, model) = ask(supa::lines_prompt(play, refactor, style, note), &|| {
                supa::mock_lines(play, refactor)
            })?;
            let mut proposal = supa::parse_lines(&reply, play, refactor)?;
            proposal["model"] = model.into();
            Ok(proposal)
        }
        "narration" => {
            let scene = play
                .scenes
                .iter()
                .find(|s| s.id == word("scene"))
                .ok_or_else(|| bad("这场戏找不到"))?;
            if !scene
                .elements
                .iter()
                .any(|e| e.kind == protocol::ScreenElementKind::Dialogue)
            {
                return Err(bad("这场戏还没有正文，先写或者排一条再来"));
            }
            let narrator = play
                .characters
                .iter()
                .find(|c| c.id == word("narrator"))
                .map(|c| c.name.trim())
                .unwrap_or_default();
            let (reply, model) = ask(
                supa::narration_prompt(play, scene, refactor, style, narrator, note),
                &|| supa::mock_narration(play, scene, narrator),
            )?;
            let elements = supa::parse_narration(&reply, play, scene)?;
            Ok(json!({ "scene": scene.id, "elements": elements, "model": model }))
        }
        _ => Err(bad("Supa 只管故事线和叙述")),
    }
}
