玩家说明见根目录 `README.md`，启动和检查见 `docs/README.md`。以源码、测试和数据为准；除这两份说明、`AGENTS.md`、开发者 wiki（`docs/wiki/`）、迭代计划与报告（`Sprints/`）和必要的许可文件外，不新增说明文档。wiki 讲结构和接入点，改了对应的代码就一起改；实现说明仍写在必要的源码注释里，验证结果写在提交信息、PR 描述或当期的 `Sprints/sprint-N/report.md` 中。

测试只保留关键行为与数据安全的回归，优先走完整调用路径；同一规则不在多层重复覆盖，不保留细小实现、界面排列和批量参数变体测试。

## 项目边界

- `crates/` 是 Rust 世界内核、Agent、协议与服务；`frontend/` 是客户端；`scripts/` 是开发启动脚本、HD-2D 建镇生成器、打包和录像工具。
- 管理服务只有 `crates/manager`（`town-manager`）一份：三个应用壳和电脑上的 `pnpm dev` / `preview`（`scripts/start-client.mjs`）都启动它，不再另写一份。建镇由页面跑生成器，成品经 `/drafts` 交给管理服务校验。
- 安卓版：`android/` 是应用壳，同样启动 `crates/manager`；`scripts/android/build.mjs` 打包 APK。手机和电脑共用前端，手机差异只按 `data-layout` / `data-input` / `data-shell` 分支。
- mac 版：`macos/` 是 Swift 应用壳，同样启动 `crates/manager`，数据目录与电脑版共用；`scripts/macos/build.mjs` 打包签名的 DMG。
- Windows 版：`windows/` 是 Rust 应用壳（WebView2，单独的 Cargo 工作区，不进 CI），同样启动 `crates/manager`；`scripts/windows/build.mjs` 在 Mac 上用 mingw 交叉编译、打成 zip。
- 客户端只提供 HD-2D，立体渲染位于 `frontend/town-2d/src/map/hd2d/`，不恢复独立 3D 客户端和研究工具。
- 玩法（有自己的目标、时间表和输赢的一套规则，如大逃杀的潮水圈；故事模式 `storyline` 也是一个玩法，剧本是开局时带进来的数据）不往本体里加开关：内核在 `crates/kernel/src/game_mode/` 实现 `Rules` 并登记，线上类型在 `crates/protocol/src/game_mode/`，画面在 `frontend/town-2d/src/map/hd2d/gameModes/`，音乐在 `frontend/town-shared/src/audio/gameModes/`。加一个玩法：在这四个目录各写它自己的文件，再补登记（内核的 `GameMode`、协议的三个枚举、服务打开玩法时的回执、前端 `protocol.ts` 的类型、`gameModeLooks` 和 `GAME_MODE_MUSIC`），漏了哪处编译器和协议样本测试会提示；接入点不够就改接入点，不在本体里为某个玩法写专门的判断。玩法的界面素材（生成后缩成的像素块）在 `frontend/town-2d/src/assets/gameModes/<玩法>/`，剧本自己的一套在 `<玩法>/<剧本名>/` 下，按开局设置换；缺了用回代码画的图标（`gameModes/art.ts`）。一个世界同时最多开一个玩法，没开时存档、协议和给模型的题面与没有玩法时一字不差。所有玩法都用得到的能力（天气、生理、陌生环境等）留在本体。选了就玩某个玩法的预制小镇登记在 `frontend/town-shared/src/prefabs/`。
- 存档：`towns/<小镇 ID>/world.json` 只放当前状态，也是提交点；只增不改的历史（事件、过完的日子、做完的动作组、结束了的互动、村民的记忆记录）追加在 `history/` 的流水里，村民的笔记和归档在 `residents/`。三处怎么读写只写在 `crates/host/src/persistence.rs` 和它的子模块；内核只管把历史从快照里拆出来、读档时装回去（`crates/kernel/src/history.rs`）。给人物或会话加会越攒越多的东西时，在那里和 `Session::without_files` 决定它进不进流水，别让 world.json 重新长大。改存档格式要升 `persistence/migration.rs` 的版本号并留原档备份；`crates/host/tests/fixtures/save-v5/` 是旧版本写的真存档，用来回归旧档迁移。
- 录像：世界进程把发给页面的广播录进 `towns/<小镇 ID>/recordings/`（`crates/host/src/recording.rs`，属于用户数据）；`scripts/replay/` 读录像，在 `game.html?replay`（`frontend/town-2d/src/replay/`）里重演画面拍素材，不开世界、不调模型。录像怎么读只写在 `scripts/replay/reel.mjs` 一处。编剧室重放一条排演也走这一页（`replay/take.ts`，录像由管理服务从那一条排演的目录里取）。
- 记录：世界进程把说过的话、想法、世界日志一直追加进 `towns/<小镇 ID>/transcript/`（`crates/host/src/transcript.rs`，属于用户数据），村民 Agent 的轨迹用的是 `logs/` 里有上限的轨迹日志（`agent_trace.rs`）；管理服务的 `/api/towns/<小镇 ID>/transcript` 原样发回，页面菜单里的「记录」（`frontend/town-shared/src/shell/records.ts`）拼成 JSON、JSONL 或文字下载。
- 编剧室：`frontend/town-2d/studio.html`（`src/studio/`）是写剧本的一页，剧本是写作者的文稿，放在用户目录 `screenplays/<剧本编号>/screenplay.json`，不属于哪个小镇，也不走世界的协议；形状和检查只写在 `crates/protocol/src/screenplay.rs`，读写只写在 `crates/manager/src/screenplays.rs`。剧本是正本：模型写的、排演出来的东西，写作者采纳了才进剧本。Fountain 进出只写在 `frontend/town-shared/src/screenplay/fountain.ts`。排演一场戏用的是玩法「片场」（`screenplay`，和别的玩法一样分在那四个目录）：戏就是内核里的一场交谈，片场只管摆人、给每人看自己的处境和导演的话（`Rules::chat_note`）、照排法把话头交给谁（即兴、排练、围读，`Rules::after_chat`）和什么时候收；一条排演开在临时小镇 `studio-stage`（同一时间只有一个，不进小镇列表，收了就删），记录搬进 `screenplays/<剧本编号>/takes/<一条的编号>/`，开局计划只在 `frontend/town-shared/src/screenplay/stage.ts` 拼。从排演往剧本里收（一句话进正文、当另一种说法、整条排成页、换个试法）只在 `frontend/town-shared/src/screenplay/harvest.ts` 换形状，写作者点了才改剧本；戏外问角色、让模型整理成页各调一次模型（`crates/host/src/screenplay.rs`），不留在世界里。结构见 `docs/wiki/screenwriting.md`，计划见 `Sprints/screenwriting/plan.md`。
- `data/maps/2d-town/map.json` 是发布的默认地图（「我的小镇」），`data/maps/spring-valley/map.json`、`data/maps/broken-towers/map.json` 是另外两张随应用发的内置地图（冰雪的「温泉谷」、末日废土的「断楼城」）；内置小镇名单在 `scripts/towns/storage.mjs` 和 `crates/manager/src/storage.rs` 的 `BUILTIN_TOWNS`，两边一致。`data/mapgen/` 是公共生成模板；`data/props/` 是公共道具定义。玩家地图、道具、居民存档、记忆和日志属于用户目录 `towns/<小镇 ID>/`，不迁入仓库的数据目录。
- `config/` 是应用配置和村民库；密钥位于被忽略的 `config/credentials.json`。玩家在设定里调的提示词（写故事、生成人物）存在用户配置目录的 `prompts.json`，怎么拼只写在 `crates/agent/src/tuning.rs` 一处；写故事的默认带着「讲究一点」那几段（`default_modules`），生成人物的默认不带。
- 不从废弃项目重新生成地图。内置地图由 `scripts/maps/` 下各自的设计脚本生成（`default-town.mjs`、`spring-valley.mjs`、`broken-towers.mjs`，重跑即重写地图并用 `scripts/mapgen/document.mjs` 的 `seal` 封摘要）；改了检查逻辑与坐标，再运行 `target/debug/town-map validate < <地图文件>`。
- `data/scene-assets/` 的清单用于 HD-2D 空间校验和旧地图指纹，历史模型名不代表发布 GLB。不要因清理名称改变清单；修改参数或版本前先解决已有地图与存档的兼容。
- 旧 3D 存档不自动转换或删除；删除用户数据须有明确指令。
