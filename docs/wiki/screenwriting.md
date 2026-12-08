# 编剧室 (screenwriting)

A writing desk where the screenplay is the document and the town is the rehearsal room. Plan and decisions: [`Sprints/screenwriting/plan.md`](../../Sprints/screenwriting/plan.md). This page says where things are; it grows with each sprint of that plan.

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

## Fountain

`frontend/town-shared/src/screenplay/fountain.ts`: `parseFountain`, `toFountain`, `parseHeading`. Reading also accepts common Chinese script layout — `内景 茶馆 夜`, `第 3 场 …` as headings and `沈青：台词` / `沈青（冷笑）：台词` as dialogue. Writing is standard Fountain (`INT. 地点 - 时间`, `@` before non-Latin character names, `!` before an action line that would otherwise read as something else). Only the script travels: given circumstances and notes to actors stay in the studio file.

## Tests

- `frontend/town-shared/tests/fountain.test.mjs` — a script with every element kind, in Chinese and in English, survives export and import unchanged.
- `crates/manager/tests/http.rs` (`screenplays_…`) — save, read back, list; an invalid save and a stale save are refused and leave the file; the previous version is kept; outline drafting on the mock model; delete.
- `crates/kernel/tests/game_mode.rs` (`screenplay_…`) — staging, private notes, the cap, silence and cut endings.
- `crates/kernel/tests/game_mode.rs` (`screenplay_takes_direction_…`) — notes reach the right character, a cue moves the floor, rehearsal follows the written order and fills in a line nobody says, a table read needs no turns.
- `crates/manager/tests/http.rs` (`a_take_…`) — a take's world is hidden, finishing files the record and removes the town, a late finish touches nothing. Needs the `host` binary built (it is, under `cargo test --workspace`).
- `frontend/town-shared/tests/stage.test.mjs` — scene → setup plan: written lines, the one-off request, what a character knows so far, the diff between two takes, a read without models.
