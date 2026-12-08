//! 编剧室的剧本文件：用户目录 screenplays/<编号>/screenplay.json，只在这里读写。
//! 剧本是写作者的文稿，不属于哪个小镇；保存前照 protocol::Screenplay 查一遍，上一份留作 .bak。
use crate::error::ApiError;
use crate::storage::{safe_id, write_json};
use protocol::Screenplay;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const FILE: &str = "screenplay.json";

pub struct Screenplays {
    root: PathBuf,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or_default()
}

impl Screenplays {
    pub fn new(data_root: &Path) -> Self {
        Self {
            root: data_root.join("screenplays"),
        }
    }

    pub fn dir(&self, id: &str) -> Result<PathBuf, ApiError> {
        Ok(self
            .root
            .join(safe_id(id).map_err(|_| ApiError::bad("剧本编号无效"))?))
    }

    pub fn load(&self, id: &str) -> Result<Screenplay, ApiError> {
        let bytes = fs::read(self.dir(id)?.join(FILE)).map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => ApiError::new(404, "没有这个剧本"),
            _ => ApiError::from(e),
        })?;
        serde_json::from_slice(&bytes).map_err(|e| ApiError::bad(format!("剧本文件读不了：{e}")))
    }

    /// 列表：名字、梗概、场数、人数、改动时刻，最近改的在前
    pub fn list(&self) -> Result<Value, ApiError> {
        let mut rows: Vec<(u64, Value)> = Vec::new();
        let entries = match fs::read_dir(&self.root) {
            Ok(entries) => entries,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                return Ok(json!({ "screenplays": [] }))
            }
            Err(e) => return Err(e.into()),
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(id) = name.to_str().filter(|id| safe_id(id).is_ok()) else {
                continue;
            };
            let Ok(play) = self.load(id) else { continue };
            rows.push((
                play.updated_at,
                json!({
                    "id": play.id, "title": play.title, "logline": play.logline,
                    "scenes": play.scenes.len(), "characters": play.characters.len(),
                    "updated_at": play.updated_at,
                }),
            ));
        }
        rows.sort_by(|a, b| b.0.cmp(&a.0));
        Ok(json!({ "screenplays": rows.into_iter().map(|r| r.1).collect::<Vec<_>>() }))
    }

    /// 存一份：查过才写；写之前把现有的那份留成 .bak。`expected` 是页面手上那份的改动时刻，
    /// 对不上说明别处改过（另一个窗口），不覆盖。
    pub fn save(&self, id: &str, body: &Value) -> Result<Value, ApiError> {
        let mut play: Screenplay = serde_json::from_value(body["screenplay"].clone())
            .map_err(|e| ApiError::bad(format!("剧本的格式不对：{e}")))?;
        if play.id != id {
            return Err(ApiError::bad("剧本编号对不上"));
        }
        play.validate().map_err(ApiError::bad)?;
        let dir = self.dir(id)?;
        let path = dir.join(FILE);
        if let Ok(current) = self.load(id) {
            if body["expected"]
                .as_u64()
                .is_some_and(|e| e != current.updated_at)
            {
                let mut error = ApiError::new(409, "这个剧本在别处改过了，刷新后再改");
                error.code = Some("STALE".into());
                return Err(error);
            }
            fs::copy(&path, dir.join(format!("{FILE}.bak")))?;
        }
        play.updated_at = now_ms().max(play.updated_at + 1);
        let value = serde_json::to_value(&play).map_err(|e| ApiError::bad(e.to_string()))?;
        write_json(&path, &value)?;
        Ok(json!({ "ok": true, "updated_at": play.updated_at }))
    }

    pub fn remove(&self, id: &str) -> Result<Value, ApiError> {
        let dir = self.dir(id)?;
        match fs::remove_dir_all(&dir) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.into()),
        }
        Ok(json!({ "ok": true }))
    }
}
