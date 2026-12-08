//! 编剧室在管理服务这边调模型的几步。理稿的规则在 agent 的 screenplay.rs；剧本文件由管理服务读写。
use crate::application::Application;
use crate::HostError;
use agent::screenplay::{self, OUTLINE_MAX_CHARS, SCENES};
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
    let reply = crate::llm::chat_completion(&target, &screenplay::prompt(text, scenes))?;
    let play = screenplay::parse(&reply, id)?;
    Ok(json!({ "screenplay": play, "model": target.model, "provider": provider }))
}
