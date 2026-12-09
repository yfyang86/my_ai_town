//! 手机上同一台设备的其他应用也连得到这个本机端口：小镇接口要会话 Cookie，写操作要应用自己的请求头，
//! 静态文件读不出前端目录以外的东西。建镇时网页交上来的地图要过 host 的校验才能存成小镇。
//! 内置模型下到一半断网能接着下，核对不上的文件不会换掉在用的模型。
//! 真实进程、临时目录，不启动世界、不读用户数据和密钥。
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const SECRET: &str = "test-session-secret";

struct Manager {
    child: Child,
    dir: PathBuf,
    port: u16,
}

impl Drop for Manager {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = fs::remove_dir_all(&self.dir);
    }
}

impl Manager {
    fn start(name: &str) -> Self {
        Self::start_with(name, serde_json::json!({}))
    }

    /// extra 里的字段写进应用配置
    fn start_with(name: &str, extra: serde_json::Value) -> Self {
        let dir = std::env::temp_dir().join(format!("town-manager-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let (app, web) = (dir.join("app"), dir.join("web"));
        let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        fs::create_dir_all(app.join("config")).unwrap();
        fs::create_dir_all(web.join("assets")).unwrap();
        // 应用自带的内置地图
        for (_, map) in manager::storage::BUILTIN_TOWNS {
            fs::create_dir_all(app.join(map).parent().unwrap()).unwrap();
            fs::copy(repo.join(map), app.join(map)).unwrap();
        }
        // 道具库和场景包用仓库里的（绝对路径）；模型服务和密钥只在临时目录里，读不到仓库的密钥
        let data = |p: &str| repo.join(p).canonicalize().unwrap();
        let mut config = serde_json::json!({
            "port": 0,
            "topology_path": "data/maps/2d-town/map.json",
            "providers_path": "config/providers.json",
            "credentials_path": "config/credentials.json",
            "prop_catalog_path": data("data/props/core/definitions.json"),
            "legacy_prop_catalog_path": data("data/props/compatibility/retired-core-20260925.json"),
            "scene_assets_path": data("data/scene-assets"),
        });
        for (key, value) in extra.as_object().unwrap() {
            config[key] = value.clone();
        }
        fs::write(app.join("config/application.json"), config.to_string()).unwrap();
        // 要真的开世界的测试（名字带 takes）：世界程序还要读天气规则、村民库这些。仓库里的文件抄一份、
        // 目录接过来（只读着用）；上面写好的应用配置不动，密钥不带。
        if name.contains("takes") {
            for part in ["data", "config"] {
                for entry in fs::read_dir(repo.join(part)).unwrap().flatten() {
                    let (from, to) = (entry.path(), app.join(part).join(entry.file_name()));
                    if to.exists() || entry.file_name() == "credentials.json" {
                        continue;
                    }
                    if from.is_dir() {
                        std::os::unix::fs::symlink(from.canonicalize().unwrap(), to).unwrap();
                    } else {
                        fs::copy(from, to).unwrap();
                    }
                }
            }
        }
        // 应用带着推理程序，设定里才有内置模型；这里只要文件在，不会真的启动它
        fs::create_dir_all(app.join("builtin-model")).unwrap();
        let server = format!("llama-server{}", std::env::consts::EXE_SUFFIX);
        fs::write(app.join("builtin-model").join(server), "").unwrap();
        fs::write(web.join("index.html"), "<!doctype html>town").unwrap();
        fs::write(web.join("assets/app.js"), "void 0").unwrap();
        let ready = dir.join("ready.json");
        // 名字带 takes 的测试要真的开世界：用和管理服务编在一起的世界程序（cargo test --workspace 会先编好它）
        let host_bin = name.contains("takes").then(|| {
            let host = Path::new(env!("CARGO_BIN_EXE_town-manager"))
                .with_file_name(format!("host{}", std::env::consts::EXE_SUFFIX));
            assert!(
                host.exists(),
                "没有世界程序 {}：先 cargo build -p host --bin host",
                host.display()
            );
            host
        });
        let child = Command::new(env!("CARGO_BIN_EXE_town-manager"))
            .arg("--root")
            .arg(dir.join("home"))
            .arg("--app")
            .arg(&app)
            .arg("--web")
            .arg(&web)
            .arg("--host-bin")
            .arg(host_bin.unwrap_or_else(|| dir.join("no-host")))
            .args(["--port", "0", "--session-secret", SECRET, "--ready-file"])
            .arg(&ready)
            // 名字带 mock 的测试用假模型（不联网）
            .args(name.contains("mock").then_some("--mock-llm"))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let deadline = Instant::now() + Duration::from_secs(20);
        let port = loop {
            let ready: Option<serde_json::Value> = fs::read(&ready)
                .ok()
                .and_then(|b| serde_json::from_slice(&b).ok());
            if let Some(port) = ready.and_then(|r| r["port"].as_u64()) {
                break port as u16;
            }
            assert!(Instant::now() < deadline, "管理服务没有就绪");
            std::thread::sleep(Duration::from_millis(50));
        };
        Manager { child, dir, port }
    }

    /// 发一个原始请求，返回状态码和整段响应（服务端每次都关连接）。
    fn request(&self, head: &str, body: &str) -> (u16, String) {
        let mut stream = TcpStream::connect(("127.0.0.1", self.port)).unwrap();
        let length = if body.is_empty() {
            String::new()
        } else {
            format!("Content-Length: {}\r\n", body.len())
        };
        write!(stream, "{head}{length}\r\n{body}").unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        let status = response[9..12].parse().unwrap();
        (status, response)
    }

    fn get(&self, path: &str, extra: &str) -> (u16, String) {
        self.request(
            &format!(
                "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\n{extra}",
                self.port
            ),
            "",
        )
    }
}

#[test]
fn town_api_needs_session_and_static_files_stay_in_web_dir() {
    let manager = Manager::start("http");
    let cookie = format!("Cookie: town_session={SECRET}\r\n");

    // 没有会话、口令不对、冒充别的站点：都拿不到小镇列表
    assert_eq!(manager.get("/api/towns", "").0, 403);
    assert_eq!(manager.get("/__session?k=wrong", "").0, 403);
    let (status, _) = manager.request(
        "GET /api/towns HTTP/1.1\r\nHost: evil.example\r\nCookie: town_session=test-session-secret\r\n",
        "",
    );
    assert_eq!(status, 403);

    // 应用壳用口令换到只给本站、脚本读不到的 Cookie
    let (status, response) = manager.get(&format!("/__session?k={SECRET}"), "");
    assert_eq!(status, 302);
    assert!(response.contains("HttpOnly; SameSite=Strict"), "{response}");
    let (status, response) = manager.get("/api/towns", &cookie);
    assert_eq!(status, 200);
    // 随应用发的内置小镇第一次运行就都在
    for (id, _) in manager::storage::BUILTIN_TOWNS {
        assert!(response.contains(id), "{response}");
    }

    // 选择小镇页不显示哪些剧本：和电脑上的管理服务一样的接口，编号不合规矩的整份拒收
    let hidden = serde_json::json!({ "hidden": ["werewolf", "swordholder", "werewolf"] });
    let (status, saved) = post(&manager, "/prefabs", &hidden);
    assert_eq!(status, 200);
    assert_eq!(
        saved["hidden"],
        serde_json::json!(["swordholder", "werewolf"])
    );
    let bad = serde_json::json!({ "hidden": ["../x"] });
    assert_eq!(post(&manager, "/prefabs", &bad).0, 400);
    let (status, response) = manager.get("/api/towns/prefabs", &cookie);
    assert_eq!(status, 200);
    assert!(
        response.contains(r#"["swordholder","werewolf"]"#),
        "{response}"
    );
    // 提示词调校：没存过时两处都是默认
    let (status, response) = manager.get("/api/towns/prompts", &cookie);
    assert_eq!(status, 200);
    assert!(
        response.contains(r#""story":{"mode":"default""#) && response.contains("CAST"),
        "{response}"
    );
    // 记录：只给要的种类；没开过的小镇每种都是空的
    let (status, response) = manager.get(
        "/api/towns/default-town/transcript?kinds=chat,trace",
        &cookie,
    );
    assert_eq!(status, 200);
    assert!(
        response.contains(r#"{"kinds":{"chat":"","trace":""}}"#),
        "{response}"
    );

    // 写操作还要应用自己的请求头：别的网页带不上，就发不出跨站请求
    let post = format!(
        "POST /api/towns/default-town/close HTTP/1.1\r\nHost: 127.0.0.1\r\n{cookie}Content-Type: text/plain\r\n"
    );
    assert_eq!(manager.request(&post, "{}").0, 403);

    // 静态文件只认前端目录里的文件名
    assert_eq!(manager.get("/", "").0, 200);
    assert_eq!(manager.get("/assets/app.js", "").0, 200);
    for path in [
        "/assets/../app/config/application.json",
        "/assets/..%2Fapp%2Fconfig%2Fapplication.json",
        "/assets/%2e%2e%2fhome%2fconfig%2fcredentials.json",
        "/home/config/credentials.json",
        "/config/application.json",
    ] {
        assert_eq!(manager.get(path, "").0, 404, "{path}");
    }
}

/// 带会话 Cookie 和应用请求头的 POST，返回状态码和响应体
fn post(manager: &Manager, path: &str, body: &serde_json::Value) -> (u16, serde_json::Value) {
    let text = body.to_string();
    let (status, response) = manager.request(
        &format!(
            "POST /api/towns{path} HTTP/1.1\r\nHost: 127.0.0.1\r\nCookie: town_session={SECRET}\r\n\
             X-Town-Client: 1\r\nContent-Type: application/json\r\n"
        ),
        &text,
    );
    let json = response
        .split_once("\r\n\r\n")
        .and_then(|(_, b)| serde_json::from_str(b).ok())
        .unwrap_or_default();
    (status, json)
}

#[test]
fn created_maps_are_validated_before_they_become_towns() {
    let manager = Manager::start("creation");
    let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let map: serde_json::Value =
        serde_json::from_slice(&fs::read(repo.join("data/maps/2d-town/map.json")).unwrap())
            .unwrap();

    // 改过内容却没重新封摘要的地图：拒收，不留草稿
    let mut tampered = map.clone();
    tampered["name"] = "改过的小镇".into();
    let (status, _) = post(
        &manager,
        "/drafts",
        &serde_json::json!({ "document": tampered }),
    );
    assert_eq!(status, 400);

    // 完整的地图：校验通过，草稿版本就是它的内容摘要
    let (status, draft) = post(&manager, "/drafts", &serde_json::json!({ "document": map }));
    assert_eq!(status, 200, "{draft}");
    assert_eq!(draft["version"], map["content_hash"]);

    // 故事编辑器：页面改过的故事草稿送来理一遍（和电脑上的管理服务同一个接口），越界的收进范围；
    // 草稿随建镇说明存进小镇，太大的不收
    let choices = serde_json::json!({
        "kinds": [{ "kind": "plaza", "name": "广场" }],
        "presets": [{ "id": "coastal-village", "name": "海岸乡镇" }],
    });
    let mut request = choices.clone();
    request["draft"] = serde_json::json!({
        "title": "丢钟记",
        "cast": [{ "name": "阿钟", "role": "敲钟人", "goal": "找回钟" }, { "name": "小贼" }],
        "places": [{ "kind": "plaza", "name": "钟楼广场" }],
        "beats": [{ "id": "Lost", "title": "钟丢了", "day": 1, "minute": 5000, "place": "广场",
                    "who": [1, 9], "announce": "钟不见了。" }],
        "milestones": [{ "id": "found", "title": "找到了", "when": { "kind": "declare", "seats": [1] } }],
    });
    let (status, story) = post(&manager, "/story", &request);
    assert_eq!(status, 200, "{story}");
    let beat = &story["draft"]["beats"][0];
    assert_eq!(beat["id"], "lost");
    assert_eq!(beat["minute"], 1439);
    assert_eq!(beat["place"], "钟楼广场");
    assert_eq!(beat["who"], serde_json::json!([1]));
    let mut empty = choices.clone();
    empty["draft"] = serde_json::json!({ "title": "空的" });
    assert_eq!(post(&manager, "/story", &empty).0, 400);
    // 提示词调校：存一份风格模式的，拼出来的模板里有那一段、输出格式还在；专业模式少了要紧的东西有提醒
    let styled = serde_json::json!({ "settings": {
        "story": { "mode": "style", "modules": { "style": "短句，留白。" }, "pro": "", "preset": "gulong" },
    } });
    let (status, kept) = post(&manager, "/prompts", &styled);
    assert_eq!(status, 200, "{kept}");
    assert_eq!(
        kept["settings"]["story"]["modules"]["style"],
        "短句，留白。"
    );
    let tuning =
        |tuning: &serde_json::Value| serde_json::json!({ "target": "story", "tuning": tuning });
    let (_, composed) = post(
        &manager,
        "/prompts/preview",
        &tuning(&kept["settings"]["story"]),
    );
    let template = composed["template"].as_str().unwrap();
    assert!(
        template.contains("【文风和气质】\n短句，留白。")
            && template.contains("只输出一个 JSON 对象")
    );
    let bare =
        serde_json::json!({ "mode": "pro", "modules": {}, "pro": "随便写点什么", "preset": "" });
    let (_, warned) = post(&manager, "/prompts/preview", &tuning(&bare));
    assert!(!warned["warnings"].as_array().unwrap().is_empty());
    let (status, reset) = post(&manager, "/prompts", &serde_json::json!({ "settings": {} }));
    assert_eq!(
        (status, &reset["settings"]["story"]["mode"]),
        (200, &serde_json::json!("default"))
    );
    let big = serde_json::json!({
        "draft_id": draft["id"], "request_id": "big", "expected_version": draft["version"],
        "creation": { "scenario": { "blob": "x".repeat(70000) } },
    });
    assert_eq!(post(&manager, "/save", &big).0, 400);

    // 版本对不上（页面拿着旧预览）：不保存。预览后改的名字随保存提交，只换名字、重算摘要
    let save = |version: &serde_json::Value| {
        post(
            &manager,
            "/save",
            &serde_json::json!({
                "draft_id": draft["id"],
                "request_id": "save-1",
                "expected_version": version,
                "name": "改过名的小镇",
                "creation": {
                    "description": "海边的小渔村，村口有一家小酒馆",
                    "worldview": "这里的人想靠海吃饭。",
                    "residents": ["在村口酒馆当老板娘的寡妇"],
                    "prefab": "battle-royale",
                    "scenario": story["draft"],
                },
            }),
        )
    };
    assert_eq!(save(&"旧版本".into()).0, 400);
    let (status, town) = save(&draft["version"]);
    assert_eq!(status, 200, "{town}");
    // 重复提交同一次保存：还是同一个小镇
    assert_eq!(save(&draft["version"]).1["id"], town["id"]);

    let (status, list) = manager.get("/api/towns", &format!("Cookie: town_session={SECRET}\r\n"));
    assert_eq!(status, 200);
    let id = town["id"].as_str().unwrap();
    assert!(list.contains(id), "{list}");
    // 一句话建镇的说明和小镇存在一起：列表简介是玩家那句话，条目里带着世界观建议和适合住进来的人
    assert!(list.contains("海边的小渔村，村口有一家小酒馆"), "{list}");
    assert!(list.contains("在村口酒馆当老板娘的寡妇"), "{list}");
    assert!(list.contains("钟楼广场"), "{list}");
    // 从预制小镇开的一局记着是哪个预制小镇，进镇时据此出开局设置
    assert!(list.contains(r#""prefab":"battle-royale""#), "{list}");
    let saved: serde_json::Value = serde_json::from_slice(
        &fs::read(manager.dir.join("home/towns").join(id).join("map.json")).unwrap(),
    )
    .unwrap();
    assert_eq!(saved["name"], "改过名的小镇");
    assert_eq!(saved["content_hash"], host::maps::hash(&saved).as_str());
    assert_eq!(town["mapHash"], saved["content_hash"]);
    assert_eq!(saved["layout"], map["layout"]);
}

/// 假的发布处：清单和模型文件，文件支持 Range。cut 打开时下一次整个模型文件的请求只给一半就断开，像网断了。
struct Source {
    port: u16,
    files: Arc<Mutex<HashMap<String, Vec<u8>>>>,
    ranges: Arc<Mutex<Vec<String>>>,
    cut: Arc<AtomicBool>,
}

impl Source {
    fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let source = Source {
            port,
            files: Default::default(),
            ranges: Default::default(),
            cut: Default::default(),
        };
        let (files, ranges, cut) = (
            source.files.clone(),
            source.ranges.clone(),
            source.cut.clone(),
        );
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                Self::answer(stream, &files, &ranges, &cut);
            }
        });
        source
    }

    fn answer(
        mut stream: TcpStream,
        files: &Mutex<HashMap<String, Vec<u8>>>,
        ranges: &Mutex<Vec<String>>,
        cut: &AtomicBool,
    ) {
        let mut reader = BufReader::new(stream.try_clone().unwrap());
        let mut first = String::new();
        reader.read_line(&mut first).unwrap();
        let path = first.split(' ').nth(1).unwrap_or_default().to_owned();
        let mut start = None;
        loop {
            let mut line = String::new();
            if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                break;
            }
            if let Some(range) = line.to_ascii_lowercase().strip_prefix("range: bytes=") {
                start = range.trim().trim_end_matches('-').parse::<usize>().ok();
                ranges.lock().unwrap().push(line.trim().to_owned());
            }
        }
        let Some(body) = files.lock().unwrap().get(&path).cloned() else {
            let _ = write!(
                stream,
                "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n"
            );
            return;
        };
        let _ = match start {
            Some(start) => write!(
                stream,
                "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {start}-{}/{}\r\nContent-Length: {}\r\n\r\n",
                body.len() - 1,
                body.len(),
                body.len() - start
            )
            .and_then(|()| stream.write_all(&body[start..])),
            None => write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n",
                body.len()
            )
            .and_then(|()| {
                let end = if path.ends_with(".gguf") && cut.swap(false, Ordering::SeqCst) {
                    body.len() / 2
                } else {
                    body.len()
                };
                stream.write_all(&body[..end])
            }),
        };
    }

    fn put(&self, path: &str, bytes: Vec<u8>) {
        self.files.lock().unwrap().insert(path.to_owned(), bytes);
    }
}

fn sha256(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn version(date: &str, format: u32, bytes: &[u8]) -> serde_json::Value {
    serde_json::json!({
        "date": date, "format": format, "file": format!("{date}/model.gguf"),
        "size": bytes.len(), "sha256": sha256(bytes), "notes": format!("{date} 的版本"),
    })
}

/// 等到内置模型的状态满足条件，返回那一刻的状态
fn builtin_until(
    manager: &Manager,
    done: impl Fn(&serde_json::Value) -> bool,
) -> serde_json::Value {
    let cookie = format!("Cookie: town_session={SECRET}\r\n");
    let deadline = Instant::now() + Duration::from_secs(30);
    loop {
        let (_, response) = manager.get("/api/towns/builtin-model", &cookie);
        let status: serde_json::Value = response
            .split_once("\r\n\r\n")
            .and_then(|(_, b)| serde_json::from_str(b).ok())
            .unwrap_or_default();
        if done(&status) {
            return status;
        }
        assert!(
            Instant::now() < deadline,
            "内置模型一直没到预期的状态：{status}"
        );
        std::thread::sleep(Duration::from_millis(100));
    }
}

#[test]
fn builtin_model_resumes_after_network_break_and_never_installs_a_bad_file() {
    let source = Source::start();
    // 几 MB，下载线程要读好多次；内容不重复，接错位置一定核对不上
    let first: Vec<u8> = (0..3_000_000u32)
        .map(|i| (i.wrapping_mul(2654435761) >> 13) as u8)
        .collect();
    source.put(
        "/manifest.json",
        serde_json::to_vec(&serde_json::json!({ "models": [
            version("2026-10-08", 1, &first),
            // 格式号更大的只提示要先更新游戏，不会下
            version("2026-11-02", 99, b"newer"),
        ]}))
        .unwrap(),
    );
    source.put("/2026-10-08/model.gguf", first.clone());
    source.cut.store(true, Ordering::SeqCst);
    let manager = Manager::start_with(
        "builtin-model",
        serde_json::json!({ "builtin_model_source": format!("http://127.0.0.1:{}", source.port) }),
    );
    let model = manager.dir.join("home/builtin-model/model.gguf");

    let (status, checked) = post(
        &manager,
        "/builtin-model",
        &serde_json::json!({ "action": "check" }),
    );
    assert_eq!(status, 200, "{checked}");
    assert!(checked["supported"].as_bool().unwrap() && checked["installed"].is_null());
    assert_eq!(checked["latest"]["date"], "2026-10-08");
    assert_eq!(checked["needs_app"]["date"], "2026-11-02");

    // 第一次只下到一半就断了：隔一会儿带着 Range 接着下，下完核对过才换上
    let (status, started) = post(
        &manager,
        "/builtin-model",
        &serde_json::json!({ "action": "download" }),
    );
    assert_eq!(status, 200, "{started}");
    let done = builtin_until(&manager, |s| s["installed"]["date"] == "2026-10-08");
    assert!(
        done["download"].is_null() && !done["update"].as_bool().unwrap(),
        "{done}"
    );
    assert_eq!(fs::read(&model).unwrap(), first);
    let ranges = source.ranges.lock().unwrap().clone();
    assert_eq!(ranges, [format!("Range: bytes={}-", first.len() / 2)]);

    // 新版本发布了，可服务器上的文件和清单写的对不上：在用的模型不动，停在出错上等玩家
    let second: Vec<u8> = first.iter().rev().copied().collect();
    let manifest = serde_json::json!({ "models": [
        version("2026-10-08", 1, &first),
        version("2026-10-20", 1, &second),
    ]});
    source.put("/manifest.json", serde_json::to_vec(&manifest).unwrap());
    source.put("/2026-10-20/model.gguf", first.clone());
    let (_, checked) = post(
        &manager,
        "/builtin-model",
        &serde_json::json!({ "action": "check" }),
    );
    assert!(checked["update"].as_bool().unwrap(), "{checked}");
    post(
        &manager,
        "/builtin-model",
        &serde_json::json!({ "action": "download" }),
    );
    let failed = builtin_until(&manager, |s| s["download"]["state"] == "error-file");
    assert_eq!(failed["installed"]["date"], "2026-10-08", "{failed}");
    assert_eq!(fs::read(&model).unwrap(), first);
    assert!(!manager
        .dir
        .join("home/builtin-model/model.gguf.part")
        .exists());
}

/// 取一个 JSON 接口（带会话 Cookie）
fn get_json(manager: &Manager, path: &str) -> (u16, serde_json::Value) {
    let (status, response) = manager.get(
        &format!("/api/towns{path}"),
        &format!("Cookie: town_session={SECRET}\r\n"),
    );
    let json = response
        .split_once("\r\n\r\n")
        .and_then(|(_, b)| serde_json::from_str(b).ok())
        .unwrap_or_default();
    (status, json)
}

#[test]
fn screenplays_are_checked_before_saving_and_a_refused_save_keeps_the_last_good_file() {
    let manager = Manager::start("screenplays-mock");
    let play = serde_json::json!({
        "version": 1, "id": "sp-one", "title": "茶馆今晚",
        "characters": [{ "id": "c1", "name": "沈青" }, { "id": "c2", "name": "沈岩" }],
        "locations": [{ "id": "l1", "name": "茶馆" }],
        "scenes": [{
            "id": "s1", "setting": "int", "location": "l1", "time": "夜", "status": "drafted",
            "line": "茶馆", "present": ["c1", "c2"],
            "given": [{ "character": "c1", "wants": "不签字" }],
            "elements": [{ "kind": "character", "text": "沈青" }, { "kind": "dialogue", "text": "我不签。" }],
        }],
        "events": [{ "id": "e1", "text": "沈岩把茶馆抵了出去", "scene": "s1",
            "learns": [{ "character": "c2", "scene": "s1" }] }],
        "chronology": ["s1"],
        "dream": ["s1"],
    });
    let (status, saved) = post(
        &manager,
        "/screenplays/sp-one",
        &serde_json::json!({ "screenplay": play }),
    );
    assert_eq!(status, 200, "{saved}");
    let stamp = saved["updated_at"].as_u64().unwrap();

    // 读回来一字不差（只多了保存时刻）；列表里有它
    let (_, read) = get_json(&manager, "/screenplays/sp-one");
    let mut expected = play.clone();
    expected["updated_at"] = stamp.into();
    assert_eq!(read["screenplay"], expected);
    let (_, list) = get_json(&manager, "/screenplays");
    assert_eq!(list["screenplays"][0]["title"], "茶馆今晚");
    assert_eq!(list["screenplays"][0]["scenes"], 1);

    // 从大纲里找关键的事只是提议：场次没有梗概时说明原因；知道的人指不到就拒收
    let (status, none) = post(
        &manager,
        "/screenplays/sp-one/events",
        &serde_json::json!({}),
    );
    assert_eq!(status, 400, "{none}");
    let mut dangling = play.clone();
    dangling["events"][0]["learns"][0]["character"] = "c9".into();
    let refused = post(
        &manager,
        "/screenplays/sp-one",
        &serde_json::json!({ "screenplay": dangling, "expected": stamp }),
    );
    assert_eq!(refused.0, 400);
    // Supa：改叙述回来的是提议（假模型在开头添一句旁白，对白原样），剧本不动；只有一场戏排不了故事线
    let (status, rewrite) = post(
        &manager,
        "/screenplays/sp-one/supa",
        &serde_json::json!({ "target": "narration", "mode": "refactor", "style": "first", "scene": "s1", "narrator": "c1" }),
    );
    assert_eq!(status, 200, "{rewrite}");
    let texts: Vec<&str> = rewrite["elements"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["text"].as_str().unwrap())
        .collect();
    assert_eq!(
        texts,
        [
            "沈青",
            "旁白",
            "那天晚上的事，我记得很清楚。",
            "沈青",
            "我不签。"
        ]
    );
    assert_eq!(
        get_json(&manager, "/screenplays/sp-one").1["screenplay"],
        expected
    );
    for body in [
        serde_json::json!({ "target": "storylines", "mode": "refactor", "style": "interweave" }),
        serde_json::json!({ "target": "narration", "mode": "refactor", "style": "nope", "scene": "s1" }),
    ] {
        assert_eq!(post(&manager, "/screenplays/sp-one/supa", &body).0, 400);
    }
    let mut dangling = play.clone();
    dangling["chronology"] = serde_json::json!(["s9"]);
    let refused = post(
        &manager,
        "/screenplays/sp-one",
        &serde_json::json!({ "screenplay": dangling, "expected": stamp }),
    );
    assert_eq!(refused.0, 400);

    // 不合规矩的（在场的人不在人物表上）拒收并说明原因，盘上还是上一份
    let mut broken = play.clone();
    broken["scenes"][0]["present"] = serde_json::json!(["c1", "c9"]);
    let (status, refused) = post(
        &manager,
        "/screenplays/sp-one",
        &serde_json::json!({ "screenplay": broken }),
    );
    assert_eq!(status, 400);
    assert!(
        refused["error"].as_str().unwrap().contains("不在人物表上"),
        "{refused}"
    );
    // 手上那份过时了（别的窗口存过）：不覆盖
    let mut changed = play.clone();
    changed["title"] = "改过的".into();
    let stale = serde_json::json!({ "screenplay": changed, "expected": stamp - 1 });
    assert_eq!(post(&manager, "/screenplays/sp-one", &stale).0, 409);
    assert_eq!(
        get_json(&manager, "/screenplays/sp-one").1["screenplay"],
        expected
    );
    // 编号对不上、编号想钻出目录的都不收
    assert_eq!(
        post(
            &manager,
            "/screenplays/sp-two",
            &serde_json::json!({ "screenplay": play })
        )
        .0,
        400
    );
    assert_ne!(get_json(&manager, "/screenplays/..%2F..%2Fconfig").0, 200);
    assert_eq!(get_json(&manager, "/screenplays/Bad_Id").0, 400);

    // 正常再存一次：上一份留成 .bak
    let fresh = serde_json::json!({ "screenplay": changed, "expected": stamp });
    assert_eq!(post(&manager, "/screenplays/sp-one", &fresh).0, 200);
    let kept: serde_json::Value = serde_json::from_slice(
        &fs::read(
            manager
                .dir
                .join("home/screenplays/sp-one/screenplay.json.bak"),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(kept["title"], "茶馆今晚");

    // 留一稿、再改、回到那一稿：内容回来了，回去之前手上的那份也自动留了一稿（所以回去也退得回来）；
    // 照那一稿另写一份是新开的剧本，原来的不动
    let (status, made) = post(
        &manager,
        "/screenplays/sp-one/versions",
        &serde_json::json!({ "label": "大改之前" }),
    );
    assert_eq!(status, 200, "{made}");
    let version = made["version"].as_str().unwrap().to_string();
    let (_, now) = get_json(&manager, "/screenplays/sp-one");
    let mut rewritten = now["screenplay"].clone();
    rewritten["title"] = "又改了".into();
    let again =
        serde_json::json!({ "screenplay": rewritten, "expected": now["screenplay"]["updated_at"] });
    assert_eq!(post(&manager, "/screenplays/sp-one", &again).0, 200);
    let (status, back) = post(
        &manager,
        &format!("/screenplays/sp-one/versions/{version}/restore"),
        &serde_json::json!({}),
    );
    assert_eq!(status, 200, "{back}");
    let (_, read) = get_json(&manager, "/screenplays/sp-one");
    assert_eq!(read["screenplay"]["title"], "改过的");
    assert_eq!(read["screenplay"], back["screenplay"]);
    let (_, list) = get_json(&manager, "/screenplays/sp-one/versions");
    let rows = list["versions"].as_array().unwrap();
    assert_eq!(rows.len(), 2);
    assert_eq!(
        (
            &rows[0]["label"],
            &rows[0]["auto"],
            &rows[0]["title"],
            &rows[0]["id"]
        ),
        (
            &"回到「大改之前」之前".into(),
            &true.into(),
            &"又改了".into(),
            &back["kept"]
        )
    );
    let (status, other) = post(
        &manager,
        &format!("/screenplays/sp-one/versions/{version}/branch"),
        &serde_json::json!({ "id": "sp-other" }),
    );
    assert_eq!(status, 200, "{other}");
    let (_, copy) = get_json(&manager, "/screenplays/sp-other");
    assert_eq!(copy["screenplay"]["title"], "改过的 · 另一稿");
    assert_eq!(copy["screenplay"]["scenes"], read["screenplay"]["scenes"]);
    assert_eq!(
        post(
            &manager,
            "/screenplays/sp-one/versions/v0/restore",
            &serde_json::json!({})
        )
        .0,
        404
    );

    // 提纲 → 分场大纲（假模型）：引用了不存在的人物的那一项被理掉，其余合规
    let (status, outline) = post(
        &manager,
        "/screenplays/outline",
        &serde_json::json!({ "text": "两个人把一件事说清楚", "id": "sp-draft" }),
    );
    assert_eq!(status, 200, "{outline}");
    let drafted = &outline["screenplay"];
    assert_eq!(drafted["scenes"].as_array().unwrap().len(), 2);
    assert_eq!(
        drafted["scenes"][1]["present"],
        serde_json::json!(["c1", "c2"])
    );
    assert_eq!(drafted["locations"].as_array().unwrap().len(), 2);
    assert_eq!(
        post(
            &manager,
            "/screenplays/sp-draft",
            &serde_json::json!({ "screenplay": drafted })
        )
        .0,
        200
    );

    assert_eq!(
        post(
            &manager,
            "/screenplays/sp-one/delete",
            &serde_json::json!({})
        )
        .0,
        200
    );
    assert_eq!(get_json(&manager, "/screenplays/sp-one").0, 404);
}

#[test]
fn a_take_runs_in_a_hidden_throwaway_town_and_leaves_only_its_record_mock() {
    let manager = Manager::start("takes-mock");
    let play = serde_json::json!({
        "version": 1, "id": "sp-one", "title": "茶馆今晚",
        "characters": [{ "id": "c1", "name": "沈青" }, { "id": "c2", "name": "沈岩" }],
        "scenes": [{ "id": "s1", "setting": "int", "status": "drafted", "present": ["c1", "c2"] }],
    });
    let saved = post(
        &manager,
        "/screenplays/sp-one",
        &serde_json::json!({ "screenplay": play }),
    );
    assert_eq!(saved.0, 200, "{}", saved.1);
    let towns = |manager: &Manager| get_json(manager, "").1["towns"].as_array().unwrap().len();
    let before = towns(&manager);
    let stage = manager.dir.join("home/towns/studio-stage");

    // 剧本里没有的戏不开；开了的那一条有自己的世界，小镇列表里看不到它
    let missing = serde_json::json!({ "scene": "s9" });
    assert_eq!(post(&manager, "/screenplays/sp-one/takes", &missing).0, 400);
    let (status, first) = post(
        &manager,
        "/screenplays/sp-one/takes",
        &serde_json::json!({ "scene": "s1", "setup": { "note": "第一条" } }),
    );
    assert_eq!(
        status,
        200,
        "{first}\n{}",
        fs::read_to_string(stage.join("host.log")).unwrap_or_default()
    );
    assert!(first["town"]["endpoint"]
        .as_str()
        .unwrap()
        .starts_with("ws://"));
    assert!(stage.join("map.json").exists());
    assert_eq!(towns(&manager), before);

    // 上一条没收就开下一条：临时小镇让给新的；旧页面晚到的收尾只记结果，不动新的世界
    let (_, second) = post(
        &manager,
        "/screenplays/sp-one/takes",
        &serde_json::json!({ "scene": "s1", "setup": { "scene": {
            "title": "茶馆今晚", "heading": "内景 · 茶馆 · 夜",
            "cast": [{ "name": "沈青", "wants": "不签" }, { "name": "沈岩" }],
        } } }),
    );
    let (first, second) = (
        first["take"].as_str().unwrap(),
        second["take"].as_str().unwrap(),
    );
    let late = serde_json::json!({ "result": { "ending": "lost", "lines": [] } });
    let path = |take: &str, action: &str| format!("/screenplays/sp-one/takes/{take}{action}");
    assert_eq!(post(&manager, &path(first, "/finish"), &late).0, 200);
    assert!(stage.join("map.json").exists());

    // 收：世界留下的记录搬进这一条，临时小镇删掉
    fs::create_dir_all(stage.join("transcript")).unwrap();
    fs::write(
        stage.join("transcript/chat.jsonl"),
        "{\"name\":\"沈青\",\"minutes\":3.0,\"text\":\"我不签。\"}\n",
    )
    .unwrap();
    fs::write(
        stage.join("transcript/thought.jsonl"),
        "{\"name\":\"沈岩\",\"minutes\":2.0,\"text\":\"她会签的。\"}\n\
         {\"name\":\"沈青\",\"minutes\":2.5,\"text\":\"心里：先拖着他。\"}\n\
         {\"name\":\"沈青\",\"minutes\":4.0,\"text\":\"说完才想到的。\"}\n",
    )
    .unwrap();
    let done = serde_json::json!({
        "result": { "ending": "cap", "lines": [{ "name": "沈青", "text": "我不签。" }] }
    });
    assert_eq!(post(&manager, &path(second, "/finish"), &done).0, 200);
    assert!(!stage.exists());
    let (_, list) = get_json(&manager, "/screenplays/sp-one/takes");
    let list = list["takes"].as_array().unwrap();
    assert_eq!(list.len(), 2);
    assert!(list.iter().all(|t| t["status"] == "done"));
    let (_, read) = get_json(&manager, &path(second, ""));
    assert_eq!(read["take"]["result"]["ending"], "cap");
    assert!(read["transcript"]["kinds"]["chat"]
        .as_str()
        .unwrap()
        .contains("我不签"));
    // 收成：每句话配上说话人开口前自己的念头；打星记在这一条上；戏外问角色、整理成页各调一次模型
    assert_eq!(read["lines"][0]["thought"], "先拖着他。");
    let starred = post(
        &manager,
        &path(second, "/mark"),
        &serde_json::json!({ "stars": [0, 0, 7] }),
    );
    assert_eq!(starred.1["take"]["stars"], serde_json::json!([0]));
    let ask = |who: &str| {
        post(
            &manager,
            &path(second, "/ask"),
            &serde_json::json!({ "character": who, "question": "为什么不签？" }),
        )
    };
    assert_eq!(ask("路人").0, 400);
    assert!(ask("沈青").1["answer"].as_str().unwrap().contains("沈青"));
    let (_, pages) = post(&manager, &path(second, "/pages"), &serde_json::json!({}));
    assert_eq!(
        pages["elements"],
        serde_json::json!([
            { "kind": "character", "text": "沈青" },
            { "kind": "dialogue", "text": "我不签。" },
        ])
    );
    // 排演不动剧本
    let (_, kept) = get_json(&manager, "/screenplays/sp-one");
    assert_eq!(kept["screenplay"]["scenes"][0]["status"], "drafted");
    assert_eq!(
        post(&manager, &path(first, "/delete"), &serde_json::json!({})).0,
        200
    );
    let (_, list) = get_json(&manager, "/screenplays/sp-one/takes");
    assert_eq!(list["takes"].as_array().unwrap().len(), 1);
}
