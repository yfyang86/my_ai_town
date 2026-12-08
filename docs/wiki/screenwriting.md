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

Keyboard in the script: Enter moves to the next element (character → dialogue → character), Tab changes the element's kind, Backspace on an empty element removes it, Enter on an empty character line turns it into action, and typing a scene heading (`内景 茶馆 夜`, `INT. TEAHOUSE - NIGHT`) in an action line and pressing Enter starts a new scene there.

## Fountain

`frontend/town-shared/src/screenplay/fountain.ts`: `parseFountain`, `toFountain`, `parseHeading`. Reading also accepts common Chinese script layout — `内景 茶馆 夜`, `第 3 场 …` as headings and `沈青：台词` / `沈青（冷笑）：台词` as dialogue. Writing is standard Fountain (`INT. 地点 - 时间`, `@` before non-Latin character names, `!` before an action line that would otherwise read as something else). Only the script travels: given circumstances and notes to actors stay in the studio file.

## Tests

- `frontend/town-shared/tests/fountain.test.mjs` — a script with every element kind, in Chinese and in English, survives export and import unchanged.
- `crates/manager/tests/http.rs` (`screenplays_…`) — save, read back, list; an invalid save and a stale save are refused and leave the file; the previous version is kept; outline drafting on the mock model; delete.
