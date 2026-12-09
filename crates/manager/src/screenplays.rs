//! 编剧室的剧本文件：用户目录 screenplays/<编号>/screenplay.json，只在这里读写。
//! 剧本是写作者的文稿，不属于哪个小镇；保存前照 protocol::Screenplay 查一遍，上一份留作 .bak。
//!
//! 排演的记录也在这里：`screenplays/<编号>/takes/<一条的编号>/take.json` 记这一条是哪场戏、带了什么设置、
//! 怎么收的、花了多少；旁边的 `transcript/`、`recordings/` 是排演用的临时世界留下的记录和录像，
//! 收的时候从那个世界的目录里搬过来（临时世界随后删掉）。一条没人采纳的排演只是参考，不动剧本。
//!
//! 留的稿也在这里：`screenplays/<编号>/versions/<稿的编号>.json` 是某一刻整份剧本的原样，带一句为什么留
//! （写作者自己留的，或者采纳模型的大改动之前自动留的）。模型给的东西每次不一样，退回去不能靠再算一遍，
//! 只能靠留下的这一份。回到某一稿之前先把手上的再留一稿，所以「回去」本身也退得回来；
//! 照某一稿另写一份是新开一个剧本，排演的记录跟着抄过去，原来的不动。角色在排演里「知道的」每次都从
//! 剧本现算（关键的事、故事时间），所以剧本回到哪一稿，角色知道的就跟到哪一稿，不另存。
use crate::error::ApiError;
use crate::storage::{safe_id, write_json};
use protocol::Screenplay;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const FILE: &str = "screenplay.json";
const TAKES: &str = "takes";
const TAKE_FILE: &str = "take.json";
const VERSIONS: &str = "versions";
/// 一个剧本最多留多少稿；满了先丢最早的自动留的，再丢最早的
const VERSIONS_MAX: usize = 60;
const VERSION_LABEL_CHARS: usize = 60;
/// 排演用的临时世界留下、要搬进记录里的两个目录
const TAKE_DIRS: [&str; 2] = [host::transcript::TRANSCRIPT_DIR, "recordings"];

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

    fn version_path(&self, id: &str, version: &str) -> Result<PathBuf, ApiError> {
        let name = safe_id(version).map_err(|_| ApiError::bad("这一稿的编号无效"))?;
        Ok(self.dir(id)?.join(VERSIONS).join(format!("{name}.json")))
    }

    fn read_version(&self, id: &str, version: &str) -> Result<Value, ApiError> {
        crate::storage::read_json(&self.version_path(id, version)?)
            .map_err(|_| ApiError::new(404, "没有这一稿"))
    }

    /// 留的稿，最近的在前（不带剧本本身）
    fn version_rows(&self, id: &str) -> Result<Vec<Value>, ApiError> {
        let mut rows = Vec::new();
        if let Ok(entries) = fs::read_dir(self.dir(id)?.join(VERSIONS)) {
            for entry in entries.flatten() {
                if let Ok(mut record) = crate::storage::read_json(&entry.path()) {
                    let play = record["screenplay"].take();
                    record["title"] = play["title"].clone();
                    record["scenes"] = play["scenes"].as_array().map_or(0, Vec::len).into();
                    record.as_object_mut().map(|o| o.remove("screenplay"));
                    rows.push(record);
                }
            }
        }
        rows.sort_by_key(|r| std::cmp::Reverse(r["at"].as_u64()));
        Ok(rows)
    }

    pub fn versions(&self, id: &str) -> Result<Value, ApiError> {
        self.load(id)?;
        Ok(json!({ "versions": self.version_rows(id)? }))
    }

    /// 一稿的原样：页面拿去和手上的比
    pub fn version(&self, id: &str, version: &str) -> Result<Value, ApiError> {
        Ok(json!({ "version": self.read_version(id, version)? }))
    }

    /// 把盘上现在这份留一稿。`label` 是为什么留，`auto` 是不是程序替写作者留的
    pub fn keep(&self, id: &str, body: &Value) -> Result<Value, ApiError> {
        let play = self.load(id)?;
        let label: String = body["label"]
            .as_str()
            .unwrap_or_default()
            .trim()
            .chars()
            .take(VERSION_LABEL_CHARS)
            .collect();
        let at = now_ms();
        let mut version = format!("v{at}");
        while self.version_path(id, &version)?.exists() {
            version.push('x');
        }
        let path = self.version_path(id, &version)?;
        fs::create_dir_all(path.parent().expect("versions directory"))?;
        let record = json!({
            "id": version, "at": at, "label": label,
            "auto": body["auto"].as_bool().unwrap_or(false),
            "screenplay": play,
        });
        write_json(&path, &record)?;
        // 太多了：先丢最早的自动留的
        let rows = self.version_rows(id)?;
        if rows.len() > VERSIONS_MAX {
            let oldest = |auto: bool| rows.iter().rev().find(|r| r["auto"] == auto);
            if let Some(id_) = oldest(true)
                .or(oldest(false))
                .and_then(|r| r["id"].as_str())
            {
                let _ = fs::remove_file(self.version_path(id, id_)?);
            }
        }
        Ok(json!({ "ok": true, "version": version }))
    }

    /// 回到某一稿：手上的先留一稿（所以这一步也退得回来），再把那一稿写成现在的
    pub fn restore(&self, id: &str, version: &str) -> Result<Value, ApiError> {
        let record = self.read_version(id, version)?;
        let mut play: Screenplay = serde_json::from_value(record["screenplay"].clone())
            .map_err(|e| ApiError::bad(format!("这一稿读不了：{e}")))?;
        play.validate().map_err(ApiError::bad)?;
        // 来回几次以后别把名字一层套一层
        let label = record["label"]
            .as_str()
            .filter(|l| !l.is_empty() && !l.starts_with("回到"));
        let kept = self.keep(
            id,
            &json!({
                "auto": true,
                "label": match label {
                    Some(label) => format!("回到「{label}」之前"),
                    None => "回到早先一稿之前".to_string(),
                },
            }),
        )?;
        let current = self.load(id)?;
        play.updated_at = now_ms().max(current.updated_at + 1);
        let value = serde_json::to_value(&play).map_err(|e| ApiError::bad(e.to_string()))?;
        write_json(&self.dir(id)?.join(FILE), &value)?;
        Ok(json!({ "screenplay": value, "kept": kept["version"] }))
    }

    /// 照某一稿（`current` 是盘上现在这份）另写一份：新开一个剧本，排演的记录抄过去，原来的不动
    pub fn branch(&self, id: &str, version: &str, body: &Value) -> Result<Value, ApiError> {
        let mut play: Screenplay = if version == "current" {
            self.load(id)?
        } else {
            serde_json::from_value(self.read_version(id, version)?["screenplay"].clone())
                .map_err(|e| ApiError::bad(format!("这一稿读不了：{e}")))?
        };
        let new_id = body["id"].as_str().unwrap_or_default();
        let dir = self.dir(new_id)?;
        if dir.exists() {
            return Err(ApiError::bad("这个剧本编号已经有了"));
        }
        let title = body["title"].as_str().map(str::trim).unwrap_or_default();
        play.title = if title.is_empty() {
            format!("{} · 另一稿", play.title.trim())
                .chars()
                .take(60)
                .collect()
        } else {
            title.chars().take(60).collect()
        };
        play.id = new_id.to_string();
        play.updated_at = now_ms();
        play.validate().map_err(ApiError::bad)?;
        fs::create_dir_all(&dir)?;
        let value = serde_json::to_value(&play).map_err(|e| ApiError::bad(e.to_string()))?;
        write_json(&dir.join(FILE), &value)?;
        copy_tree(&self.dir(id)?.join(TAKES), &dir.join(TAKES))?;
        Ok(json!({ "ok": true, "id": new_id, "title": play.title }))
    }

    pub fn remove_version(&self, id: &str, version: &str) -> Result<Value, ApiError> {
        match fs::remove_file(self.version_path(id, version)?) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.into()),
        }
        Ok(json!({ "ok": true }))
    }

    fn take_dir(&self, id: &str, take: &str) -> Result<PathBuf, ApiError> {
        Ok(self
            .dir(id)?
            .join(TAKES)
            .join(safe_id(take).map_err(|_| ApiError::bad("排演编号无效"))?))
    }

    /// 开一条排演：记下是哪场戏和带的设置，返回这一条的编号
    pub fn begin_take(&self, id: &str, scene: &str, setup: &Value) -> Result<String, ApiError> {
        let started = now_ms();
        let mut take = format!("t{started}");
        while self.take_dir(id, &take)?.exists() {
            take.push('x');
        }
        let dir = self.take_dir(id, &take)?;
        fs::create_dir_all(&dir)?;
        write_json(
            &dir.join(TAKE_FILE),
            &json!({
                "id": take, "scene": scene, "status": "running",
                "started_at": started, "setup": setup,
            }),
        )?;
        Ok(take)
    }

    /// 收一条排演：把临时世界留下的记录和录像搬过来（town 是那个世界的目录；已经不在了就不搬），记下结果
    pub fn finish_take(
        &self,
        id: &str,
        take: &str,
        result: &Value,
        town: Option<&Path>,
    ) -> Result<Value, ApiError> {
        let dir = self.take_dir(id, take)?;
        let mut record = crate::storage::read_json(&dir.join(TAKE_FILE))
            .map_err(|_| ApiError::new(404, "没有这条排演"))?;
        for name in town.map(|_| TAKE_DIRS).into_iter().flatten() {
            let (from, to) = (town.unwrap_or(&dir).join(name), dir.join(name));
            if from.is_dir() && !to.exists() {
                copy_dir(&from, &to)?;
            }
        }
        record["status"] = json!("done");
        record["finished_at"] = json!(now_ms());
        record["result"] = result.clone();
        write_json(&dir.join(TAKE_FILE), &record)?;
        Ok(record)
    }

    /// 一个剧本的全部排演，最近的在前
    pub fn takes(&self, id: &str) -> Result<Value, ApiError> {
        let mut rows = Vec::new();
        if let Ok(entries) = fs::read_dir(self.dir(id)?.join(TAKES)) {
            for entry in entries.flatten() {
                if let Ok(record) = crate::storage::read_json(&entry.path().join(TAKE_FILE)) {
                    rows.push(record);
                }
            }
        }
        rows.sort_by_key(|r| std::cmp::Reverse(r["started_at"].as_u64()));
        Ok(json!({ "takes": rows }))
    }

    /// 一条排演：记录本身，加上那个世界留下的台词、想法和世界日志
    pub fn take(&self, id: &str, take: &str) -> Result<Value, ApiError> {
        let dir = self.take_dir(id, take)?;
        let record = crate::storage::read_json(&dir.join(TAKE_FILE))
            .map_err(|_| ApiError::new(404, "没有这条排演"))?;
        let transcript = host::transcript::read(&dir, &["chat", "thought", "event"])
            .map_err(|e| ApiError::bad(format!("读不了这条排演的记录：{e}")))?;
        let lines = with_thoughts(&record["result"]["lines"], &transcript["kinds"]);
        Ok(json!({ "take": record, "lines": lines, "transcript": transcript }))
    }

    /// 一条排演的录像（解开压缩的原样）：页面拿去重放，不开世界、不调模型
    pub fn take_recording(&self, id: &str, take: &str) -> Result<Value, ApiError> {
        Ok(host::recording::read_latest(&self.take_dir(id, take)?)?)
    }

    /// 在一条排演上做记号：哪几句打了星（`stars` 是台词的序号）。只动这一条的记录
    pub fn mark_take(&self, id: &str, take: &str, body: &Value) -> Result<Value, ApiError> {
        let dir = self.take_dir(id, take)?;
        let mut record = crate::storage::read_json(&dir.join(TAKE_FILE))
            .map_err(|_| ApiError::new(404, "没有这条排演"))?;
        let count = record["result"]["lines"].as_array().map_or(0, Vec::len) as u64;
        let mut stars: Vec<u64> = body["stars"]
            .as_array()
            .ok_or_else(|| ApiError::bad("stars 须为台词序号的列表"))?
            .iter()
            .filter_map(Value::as_u64)
            .filter(|i| *i < count)
            .collect();
        stars.sort_unstable();
        stars.dedup();
        record["stars"] = json!(stars);
        write_json(&dir.join(TAKE_FILE), &record)?;
        Ok(json!({ "take": record }))
    }

    pub fn remove_take(&self, id: &str, take: &str) -> Result<Value, ApiError> {
        match fs::remove_dir_all(self.take_dir(id, take)?) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.into()),
        }
        Ok(json!({ "ok": true }))
    }
}

fn copy_dir(from: &Path, to: &Path) -> Result<(), ApiError> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        let target = to.join(entry.file_name());
        if kind.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else if kind.is_file() {
            fs::copy(entry.path(), &target)?;
        }
    }
    Ok(())
}

/// 给一条排演的每句话配上说话人开口前的那个念头（那个世界的想法记录里，这个人在上一句之后、
/// 这一句之前最后想的）。记录里的话和结果里的话按「同一个人、同一句」对上；对不上的（片场替他念的）没有念头。
fn with_thoughts(lines: &Value, kinds: &Value) -> Value {
    let rows = |kind: &str| -> Vec<Value> {
        kinds[kind]
            .as_str()
            .unwrap_or_default()
            .lines()
            .filter_map(|l| serde_json::from_str(l).ok())
            .collect()
    };
    let (chat, thoughts) = (rows("chat"), rows("thought"));
    let mut used = vec![false; chat.len()];
    // 每个人上一句话的时刻：念头要在这之后
    let mut last: std::collections::BTreeMap<String, f64> = Default::default();
    let mut out = Vec::new();
    for line in lines.as_array().into_iter().flatten() {
        let mut line = line.clone();
        let name = line["name"].as_str().unwrap_or_default().to_string();
        let said = (0..chat.len()).find(|&i| {
            !used[i] && chat[i]["name"] == line["name"] && chat[i]["text"] == line["text"]
        });
        if let (Some(i), false) = (said, line["exit"] == true) {
            used[i] = true;
            let at = chat[i]["minutes"].as_f64().unwrap_or(f64::MAX);
            let after = last.get(&name).copied().unwrap_or(f64::MIN);
            let thought = thoughts
                .iter()
                .filter(|t| t["name"] == line["name"])
                .filter(|t| {
                    t["minutes"]
                        .as_f64()
                        .is_some_and(|m| m > after && m <= at + 1e-6)
                })
                .filter_map(|t| t["text"].as_str())
                .next_back()
                .map(|t| {
                    let t = t.trim();
                    t.strip_prefix("心里：")
                        .or_else(|| t.strip_prefix("心里:"))
                        .unwrap_or(t)
                        .trim()
                })
                .filter(|t| !t.is_empty());
            if let Some(thought) = thought {
                line["thought"] = json!(thought);
            }
            last.insert(name, at);
        }
        out.push(line);
    }
    json!(out)
}

/// 把一个目录原样抄一份（排演的记录跟着另写的那一份走）；源头没有就什么都不做
fn copy_tree(from: &Path, to: &Path) -> std::io::Result<()> {
    let entries = match fs::read_dir(from) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e),
    };
    fs::create_dir_all(to)?;
    for entry in entries.flatten() {
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_tree(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}
