# 编剧室 (screenwriting)

A writing desk where the screenplay is the document and the town is the rehearsal room. Plan and decisions: [`Sprints/screenwriting/plan.md`](../../Sprints/screenwriting/plan.md). This page says where things are; it grows with each sprint of that plan. The writer's walkthrough with screenshots is in the root [`README.md`](../../README.md) under 编剧室; the same path from the code's side is in [One script, end to end](#one-script-end-to-end) below.

## The screenplay

`protocol::Screenplay` (`crates/protocol/src/screenplay.rs`), mirrored in `frontend/town-shared/src/screenplay/types.ts`:

| Part | Holds |
| --- | --- |
| `characters[]` | Name and persona fields (the same ones a resident template has), optional `template` (look), `model`, and `direction` (notes that go with this character into every scene) |
| `locations[]` | Name and optional `place` — the name of a place on the chosen map |
| `scenes[]` | `setting` (int / ext / int_ext), `location`, `time`, `synopsis`, `present[]`, `given[]`, `elements[]`, `direction`, `status` (outline / drafted / played / locked) |
| `given[]` | Per character in a scene: `wants`, `obstacle`, `hides`, `enters`, `direction`, and `knows` (what they know by this scene) |
| `elements[]` | The script itself, a flat list: action, character, parenthetical, dialogue, transition, note. A dialogue element may carry `alts` |

The screenplay is canon. Nothing a model produces enters it unless the writer puts it there. It is not a save and never travels over the world's WebSocket; it has its own `version`.

`Screenplay::validate` is the one place the limits and references are checked (ids unique, `present` and `given` point at characters, `location` at a location, counts and lengths). The manager refuses a save that fails it and says why.

## Files and routes

`<data root>/screenplays/<id>/screenplay.json`, read and written only in `crates/manager/src/screenplays.rs`. A save writes atomically and keeps the previous file as `screenplay.json.bak`. `updated_at` is set by the manager; a save that carries `expected` is refused with 409 (`code: "STALE"`) when the file on disk is newer, so two windows cannot silently overwrite each other.

| Method and path (under `/api/towns`) | Purpose |
| --- | --- |
| GET `/screenplays` | List: id, title, logline, counts, `updated_at`, newest first |
| GET `/screenplays/<id>` | `{screenplay}` |
| POST `/screenplays/<id>` | `{screenplay, expected?}` → validate and save |
| POST `/screenplays/<id>/delete` | Remove the folder |
| POST `/screenplays/outline` | `{text, scenes?, id?}` → one model call → `{screenplay, model, provider}`, nothing saved |

## Outline drafting

`crates/agent/src/screenplay.rs`: `prompt` asks for characters, locations and scenes with who is present and what each brings in — no dialogue. `tidy` turns the reply into a valid `Screenplay`: names are matched to ids, unknown people and empty scenes are dropped, lengths are cut. `crates/host/src/screenplay.rs::outline` is the step the manager calls (mock mode uses `mock_reply`).

## The studio page

`frontend/town-2d/studio.html` → `src/studio/`:

| File | Role |
| --- | --- |
| `page.ts` | Entry. No `?id` → the library; with one → the desk (three columns) |
| `library.ts` | List, new, import (Fountain, plain Chinese script text, or a studio JSON file), outline from pasted text, convert a story draft |
| `store.ts` | The open screenplay, selection, and autosave (800 ms after the last change, with `expected`) |
| `editor.ts` | The script. Typing changes data without redrawing; structure changes redraw one pass and restore the caret |
| `navigator.ts` | Scenes as list or board (drag to reorder), characters, locations |
| `inspector.ts` | Details of the selection: a scene's cast, given circumstances and direction; a character's persona (can be filled by the character prompt, `/prompts/character`); a location's place on the map; screenplay settings |
| `convert.ts` | Story draft (story editor) → scene outline |
| `stage.ts` | The stage panel under a scene's details: runs a take, shows lines as they come, lists earlier takes |

Keyboard in the script: Enter moves to the next element (character → dialogue → character), Tab changes the element's kind, Backspace on an empty element removes it, Enter on an empty character line turns it into action, and typing a scene heading (`内景 茶馆 夜`, `INT. TEAHOUSE - NIGHT`) in an action line and pressing Enter starts a new scene there.

## The stage: playing a scene

A take plays one scene with the model and files what was said. It never changes the screenplay.

**The mode.** `screenplay` (片场) is a game mode like the others (`crates/kernel/src/game_mode/screenplay.rs`, types in `crates/protocol/src/game_mode/screenplay.rs`, look and music under the usual two frontend folders). It is opened with a `StageScene`: title, heading, place, synopsis, direction, and one `StagePart` per character present (wants, obstacle, hides, enters, knows, direction).

| Step | Where | What happens |
| --- | --- | --- |
| Open | `Screenplay::open` | Cast names must match residents in the world (2–8); the place is a locale id, else a locale whose name contains it, else where the first character stands |
| Stage | first `advance` | Cast is moved to the place, plans dropped, and `Interactions::convene` starts one running conversation with all of them — no invitation |
| Play | kernel chat (`interactions/chat.rs`) | Ordinary conversation turns: `say` (with `to`, the addressee answers next), `listen`, `leave` |
| Note | `Rules::chat_note` → `stage` field in the agent's chat turn (`runtime/chat.rs`) | Each character sees the scene and only their own circumstances, plus how to play (one line, stay on what you want, no other activities) |
| End | `advance`, every 0.25 min | `silence` (a round where everyone listened), `exits` (conversation ended because people left), `cap` (`max_lines`, default 24), `cut` (`GameModeControl` `cut`). The conversation is ended and `ScreenplayView.ended` is set |
| Guard | `judge` | Cast members cannot queue ordinary actions while the mode is open |

`chat_note` is a general hook: any mode may add a paragraph to conversation turns. Without a mode, or with a mode that returns `None`, the chat prompt is unchanged.

**The take.** One hidden town, `studio-stage` (`storage::STAGE_TOWN`), exists only while a take runs. It is skipped by the town list and removed at manager start-up if a previous run left it.

| Method and path (under `/api/towns/screenplays/<id>`) | Purpose |
| --- | --- |
| POST `/takes` `{scene, map?, setup?}` | Discard any earlier stage town, create it from the screenplay's map (default town if none), open the world, write `take.json` (`status: running`). Returns `{take, town}` with the world's `endpoint` |
| POST `/takes/<take>/finish` `{result}` | If the stage town still belongs to this take: close the world, move `transcript/` and `recordings/` into the take, delete the town. Always: store `result`, `status: done` |
| GET `/takes` | All takes of the screenplay, newest first |
| GET `/takes/<take>` | `{take, transcript}` — the record plus the world's chat, thought and event lines |
| POST `/takes/<take>/delete` | Remove the take's folder |

Between those two calls the studio page drives the world itself over the WebSocket (`frontend/town-2d/src/studio/stage.ts`): `get_world_settings` → `begin_prefab_setup` with the plan from `frontend/town-shared/src/screenplay/stage.ts` (worldview, needs off, one join per character with the script's persona and the world's active model, then the mode) → `advance_prefab_setup` per step → `set_speed 1`. It lists lines from each roster (`member.speech` of the stage conversation), ends when `game_mode.ended` appears, then asks for the conversation's full history and usage and posts the result. 停 sends `game_mode_control` `cut`.

`take.json`: `id`, `scene`, `status`, `started_at`, `finished_at`, `setup.scene` (the `StageScene` that was played), `setup.note` (the one-off request for this take), `result` (`ending`, `lines` as `{name, text, exit?}`, `notes` as `{to?, text, at_line}`, `seconds`, `usage.calls`, `usage.tokens`).

**Three ways to play** (`StageScene.play`, chosen in the panel):

| `play` | Who speaks | Ends | Model |
| --- | --- | --- | --- |
| `improv` (default) | Ordinary conversation turns | silence, exits, cap, cut | every turn |
| `rehearse` | The stage hands the floor to whoever owns the next written line (`Interactions::give_floor`); their note carries that line to say in their own voice. If they pass once, the stage says the written line for them (`Interactions::voice`) | `script` when the written lines run out; `exits` if the next speaker has left; cut | one call per line |
| `read` | The stage holds the conversation (`Interactions::hold`) and voices one written line every half minute | `script`; cut | none — characters join without a model |

`StageScene.script` is the scene's written dialogue in order (`stageScript`: only lines of characters present, a parenthetical is folded into the line). Rehearsal and table read need at least one.

**Direction while it runs** — `GameModeControl` actions on the mode:

| Action | Fields | Effect |
| --- | --- | --- |
| `note` | `text`, optional `target` (name or resident id) | Kept in `ScreenplayView.notes` with the line count at that moment; the last three addressed to a character (or to everyone) are in their next notes |
| `cue` | `target` | Improv only: that character speaks next |
| `cut` | — | Ends the take |

`Rules::after_chat` is the hook that lets a mode react as soon as someone has spoken, passed or left, rather than at its next tick; the stage uses it to hand over the floor and to end on the cap without a gap.

**Off stage means off the model.** A character who has left the conversation, and everyone once the take has ended, is taken out of agent control (`bench`), so a take costs nothing outside the scene.

**A line that arrives as plain text.** Some models answer a conversation turn with prose and a broken tool call. When a mode supplies a chat note, the agent takes that text (up to the first tag, 300 characters) as the spoken line instead of counting the turn as a pass (`runtime/response.rs`, trace `chat_plain_line`). Conversations outside such a mode are unchanged.

**What a character knows.** `StagePart.knows` is filled from `soFar`: the synopses of earlier scenes the character was present in (latest kept when over 1,500 characters). The scene inspector shows it per character; once the writer edits it (`knows_edited`), the edited text is used until they press 照前面的戏重算.

**How to play.** The paragraph every character sees on every turn is `StageScene.craft`; empty means the kernel's default (`kernel::game_mode::stage_craft()`). The studio keeps one for all screenplays in `prompts.json` as `performance` (`crates/agent/src/tuning.rs`), edited in the panel's 怎么演 box through `/prompts`. Saving the other prompt settings from elsewhere leaves it alone.

**Comparing takes.** `stageDiff(now, before)` names what changed in the setup between a take and the one before it (way of playing, request, synopsis, a character's wants…); the panel prints it at the top of the later take. 照这条再来 loads a take's way of playing, cap and request back into the panel.

## Harvest: from a take back into the script

Nothing below changes the screenplay until the writer presses the button that says so; the only thing written without asking is a star, and that goes on the take.

| What | Where | How |
| --- | --- | --- |
| Subtext column | `Screenplays::take` → `with_thoughts` (`crates/manager/src/screenplays.rs`) | GET `/takes/<take>` returns `lines`: the take's lines, each with `thought` — the speaker's last entry in the world's thought transcript after their previous line and not later than this one. Lines the stage voiced have none. The default 怎么演 asks each actor for one `心里：…` line before the call; a reply that is only that line is a pass, not a spoken line |
| Star | POST `/takes/<take>/mark` `{stars: [line index]}` | Stored as `stars` in `take.json` |
| Insert a line, keep an alternative | `takeElements`, `dialogueSlots`, `addAlt` (`frontend/town-shared/src/screenplay/harvest.ts`) | A spoken line becomes character + parenthetical (a leading bracket up to 16 characters; longer becomes an action line) + dialogue, appended to the scene. An alternative goes into `alts` of a written dialogue line of the same speaker; the desk already shows 换上 / 删 for those |
| Take → pages | same `takeElements` for the take as spoken (or only the starred lines); POST `/takes/<take>/pages` for the model's version | `agent::screenplay::pages_prompt` asks for layout and trimming only; `parse_pages` keeps known kinds, speakers who are in the cast, and dialogue that has a speaker. The page shows the result and offers append, replace, or discard |
| Ask a character | POST `/takes/<take>/ask` `{character, question}` | One model call with the character's persona from the screenplay, their part of that take's `StageScene`, the lines, and their own thoughts only. Returns `{answer}`; nothing is stored |
| Compare | `stageDiff` | Two takes of the scene side by side, with what differed in their setups |
| Replay | GET `/takes/<take>/recording` → `host::recording::read_latest`; `frontend/town-2d/src/replay/take.ts` | `game.html?map=studio-stage&replay=1&take=<screenplay>/<take>` fetches the take's recording (header, map, segments, uncompressed) and plays it in the HD-2D view in real time with a small transport bar. No world, no model. The lines of a recording are still decoded only in `scripts/replay/reel.mjs` |
| What-ifs | `whatIfs`, `estimateTokens`, `withinBudget` (`harvest.ts`); `runTries` in `studio/stage.ts` | Variations of the `StageScene` handed to the stage — never of the screenplay: another character speaks first, an obstacle with no way out, another character already knows a secret, the secret moves to someone else. Each is one take, run one after another. The budget is a hard stop twice: takes whose estimate does not fit are not started, and the batch stops once what was actually spent leaves no room for the next, or on 停 |

A scene with status `locked` takes nothing from a take.

## Reports, estimate, export, phone

| What | Where | Notes |
| --- | --- | --- |
| Reports | `frontend/town-shared/src/screenplay/report.ts` (`sceneRows`, `characterRows`, `minutes`); view in `studio/report.ts` | Per scene: cast, written lines and characters, alternatives kept, takes, stars, tokens spent, and what is missing before it can be played (fewer than two present, someone without a want, no location). Per character: scenes, lines, share of dialogue, lines spoken in takes, scenes where they have no want. Running time is estimated from character counts (4 a second for dialogue, 6 for action). Takes are fetched when the report opens; a row click goes to that scene or character |
| Threads (脉络) | `frontend/town-shared/src/screenplay/threads.ts` (`timeline`, `graph`, `threadProblems`, `newEvent`, `pruneEvents`); view in `studio/threads.ts`; proposals in `crates/agent/src/screenplay.rs` (`events_prompt`, `parse_events`) behind `POST /screenplays/<id>/events` | Key events live in the screenplay as `events: [{id, text, scene, learns: [{character, scene}]}]` (validated in `protocol/src/screenplay.rs`: ids unique, scene and characters exist). The timeline is a character × scene grid: present, hiding something, learned an event here, events known on entering. Problems listed: learned before it happened, learned in a scene the character is not in, an event nobody knows. The graph puts characters on a circle (edge weight = scenes shared) and events in the middle (solid = learned where it happened, dashed = later). The model call reads the outline and returns proposals only; the writer keeps or drops each. `stage.ts` `knownEvents` adds events learned in earlier scenes to what a character brings on stage (`已经知道的事：…`). Saving drops references to deleted scenes and characters. **Orders and the time bar**: scenes have three orders — `cut` (the script), `story` (`Screenplay.chronology`, what really happened first; `stage.ts` `storyOrder`) and `dream` (`Screenplay.dream`, a playback order the writer arranges; unset falls back to `dreamPreset(play, 'braid')`). Both lists hold scene ids, are validated (unique, existing) and unlisted scenes follow in script order (`listedScenes`). `sceneOrder`, `moveScene`, `dreamPreset` (`reverse` / `braid` / `shuffle`) and `happened` (events and late learnings per scene) are in `threads.ts`; `graph(play, size, range)` keeps node positions and counts only the scenes in the range, marking the rest `off`. `knownEvents` and the learned-before-it-happened check compare by story order, so a flashback scene does not know the future. The view keeps the bar's state (order, range, replay timer at 1.8 s a scene) and redraws only the graph section |
| Supa | `crates/agent/src/supa.rs` (`lines_prompt` / `parse_lines`, `narration_prompt` / `parse_narration`, style texts); `host::screenplay::supa` behind `POST /screenplays/<id>/supa` `{target: storylines\|narration, mode: polish\|refactor, style, scene?, narrator?, note?}`; `frontend/town-shared/src/screenplay/supa.ts` (`SUPA_STYLES`, `linesPreview`, `applyLines`, `dialogueKept`, `applyNarration`); view in `studio/supa.ts` | One model call per request, proposals only. **Storylines** work on the outline: the reply is the scenes in their new order, each with a line name, optionally a rewritten synopsis, plus up to 6 new scenes; `parse_lines` guarantees every existing scene appears once (missing ones are appended) and, in polish mode, keeps the order and drops additions. Adopting can take labels only (`ScreenScene.line`), labels and order, or synopses too; a reorder stores the previous story order in `chronology` unless the style is `linear`, which clears it. **Narration** works on one scene's elements and reuses `parse_pages`; a voice-over is a character, a parenthetical `旁白`, and a dialogue. The page shows how many spoken lines survived verbatim (`dialogueKept`), adoption carries a line's alternatives along and can be undone until the page is left. Styles: `interweave`, `parallel`, `reverse`, `frame`, `rashomon`, `linear`; `first`, `second`, `third`, `unreliable`, `none`. Adding a style: one entry in `SUPA_STYLES` and one arm in `lines_style` or `narration_style` |
| Kept versions (稿本) | `crates/manager/src/screenplays.rs` (`keep`, `versions`, `version`, `restore`, `branch`, `remove_version`) behind `/screenplays/<id>/versions[/<version>[/restore\|branch\|delete]]`; `frontend/town-shared/src/screenplay/versions.ts` (`versionDiff`); `studio/store.ts` (`keep`, `goBack`); view in `studio/versions.ts` | A version is the whole screenplay at one moment, `screenplays/<id>/versions/v<ms>.json` = `{id, at, label, auto, screenplay}`; at most 60, oldest automatic ones dropped first. Model output cannot be recomputed, so undo is always "go back to a kept version": Supa keeps one before adopting storylines and its 撤回 restores it. `restore` first keeps the current file (label `回到「…」之前`), so going back can itself be reversed. `branch` writes the version (or `current`) as a new screenplay titled `… · 另一稿` and copies `takes/`; the two then diverge. There is no stored cast memory to move: what a character knows on stage is computed from the script each take (`knownEvents`, `soFar`), so it follows whichever version is current. After a restore the page replaces the contents of the store's screenplay object in place. **Wording rule**: the page says 稿本, 留一稿, 回到这一稿, 另写一份, 撤回 — never version-control terms, and nothing here uses or exposes a version-control tool |
| Estimate before a run | `estimateTokens` (`harvest.ts`) | Shown beside 开拍 and per what-if: lines × (4,500 + 250 per character present). Improv uses the line cap, so it is an upper bound; a rehearsal uses the written line count; a table read is free. Tokens only — the app holds no prices |
| Final Draft | `toFdx` (`screenplay/export.ts`) | `Scene Heading`, `Action`, `Character`, `Parenthetical`, `Dialogue`, `Transition` paragraphs and a title page. Script only: notes, alternatives, given circumstances and directions stay in the studio file. Dialogue without a speaker is written as action rather than dropped |
| Print / PDF | `toPrintHtml` (same file) | One self-contained page with screenplay margins; the studio loads it in an off-screen frame and calls the browser's print |
| Phone | `[data-layout='compact']` rules in `studio.css`; `showPane` in `studio/page.ts` | One of the three columns at a time (场次 / 正文 / 细目 · 排演) behind a row of buttons; the keep buttons on take lines are always visible, since there is no hover |

## Fountain

`frontend/town-shared/src/screenplay/fountain.ts`: `parseFountain`, `toFountain`, `parseHeading`. Reading also accepts common Chinese script layout — `内景 茶馆 夜`, `第 3 场 …` as headings and `沈青：台词` / `沈青（冷笑）：台词` as dialogue. Writing is standard Fountain (`INT. 地点 - 时间`, `@` before non-Latin character names, `!` before an action line that would otherwise read as something else). Only the script travels: given circumstances and notes to actors stay in the studio file.

## Tests

- `frontend/town-shared/tests/fountain.test.mjs` — a script with every element kind, in Chinese and in English, survives export and import unchanged.
- `crates/manager/tests/http.rs` (`screenplays_…`) — save, read back, list; an invalid save and a stale save are refused and leave the file; the previous version is kept; outline drafting on the mock model; delete.
- `crates/kernel/tests/game_mode.rs` (`screenplay_…`) — staging, private notes, the cap, silence and cut endings.
- `crates/kernel/tests/game_mode.rs` (`screenplay_takes_direction_…`) — notes reach the right character, a cue moves the floor, rehearsal follows the written order and fills in a line nobody says, a table read needs no turns.
- `crates/manager/tests/http.rs` (`a_take_…`) — a take's world is hidden, finishing files the record and removes the town, a late finish touches nothing; a line gets its speaker's own thought, stars are stored, asking and pages run on the mock model. Needs the `host` binary built (it is, under `cargo test --workspace`).
- `frontend/town-shared/tests/export.test.mjs` — `.fdx` and print carry the script and nothing else; report counts.
- `frontend/town-shared/tests/harvest.test.mjs` — spoken lines → script elements, alternatives, what-if variations leave the base scene untouched, the budget cut-off.
- `frontend/town-shared/tests/stage.test.mjs` — scene → setup plan: written lines, the one-off request, what a character knows so far, the diff between two takes, a read without models.

## One script, end to end

What happens, in order, when a writer goes from a pasted story to an exported script. Each step names the entry point to read first.

| Step | What the writer does | Call | Where it is handled | What changes on disk |
| --- | --- | --- | --- | --- |
| 1 | Pastes a story, asks for an outline | `POST /screenplays/outline` | `host::screenplay::outline` → `agent::screenplay::{prompt, parse, tidy}` | Nothing: the reply is an unsaved screenplay the page then saves |
| 2 | Edits scenes, cast, wants | `POST /screenplays/<id>` (autosave, `studio/store.ts`) | `manager/src/screenplays.rs` `save` → `Screenplay::validate` | `screenplays/<id>/screenplay.json` |
| 3 | 开拍 | `POST /screenplays/<id>/takes`, then the world socket | `frontend/town-shared/src/screenplay/stage.ts` builds the opening plan; kernel `game_mode/screenplay.rs` runs the scene as one chat | Temporary town `studio-stage` |
| 4 | Take ends | `POST …/takes/<take>/finish` | `screenplays.rs` moves the transcript and recording | `screenplays/<id>/takes/<take>/`; the temporary town is deleted |
| 5 | Keeps a line, asks for pages | `POST …/takes/<take>/pages` (model) or none (as spoken) | `host::screenplay::pages`; shape changes in `screenplay/harvest.ts` | The script only when the writer accepts (step 2 again) |
| 6 | Records key events, reads the timeline | `POST /screenplays/<id>/events` for proposals | `agent::screenplay::{events_prompt, parse_events}`; everything shown is computed in `screenplay/threads.ts` | `events`, `chronology`, `dream` in the script when the writer keeps or arranges them |
| 7 | Changes the telling | `POST /screenplays/<id>/supa` | `host::screenplay::supa` → `agent/src/supa.rs`; preview and apply in `screenplay/supa.ts` | The script only on adoption: `line`, scene order, synopses, or a scene's elements |
| 8 | Report, export | none (takes are listed with `GET …/takes`) | `screenplay/report.ts`, `screenplay/export.ts`, `screenplay/fountain.ts` | Nothing |

Two rules hold across every step: a model reply is tidied into a valid shape on the server before the page sees it, and the script changes only through the autosave in step 2 after the writer has clicked.

### Trying it locally

- Without a model: `TOWN_MOCK_LLM=1 corepack pnpm preview`. Outline, pages, events and Supa return fixed replies (`mock_*` in `agent/src/screenplay.rs` and `supa.rs`); a table read (围读) is the fast way to get a take, since the mock cast does not speak in improv.
- With a model: connect one under 设定 on the home page, then open `/studio.html`. A three-scene story with 8-line takes costs about 120 k tokens end to end.

### Redoing the README screenshots

The ten `assets/readme/studio-*.jpg` images come from one run of the README's walkthrough against a real model, shot with Playwright at 1280×820, device scale 2, JPEG quality 82, in this order: `library`, `desk`, `take`, `pages`, `script`, `report`, `threads`, `timebar`, `supa-lines`, `supa-narration`. Use a throwaway `AI_TOWN_HOME` so no personal scripts or keys end up in a picture, and retake the whole set together when the layout changes so the story in the pictures stays the same.
