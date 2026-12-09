# Sprint 22 — The stage: report

## Shipped

- **`screenplay` game mode (片场)** — `crates/kernel/src/game_mode/screenplay.rs`. Opens with one scene (`StageScene`): places the cast at the scene's location, convenes one conversation among them, and from then on only watches for the end: a round in which nobody speaks, everyone but one gone, the line cap, or the director's cut (`GameModeControl` with `cut`). While it is open the cast can do nothing but talk.
- **Private circumstances on every turn** — new hook `Rules::chat_note`; the agent's chat turn carries it as a `stage` field. Each character sees the scene, what they want, what blocks them, what they hide, how they enter and the director's words — never another character's. Worlds without a mode, and modes without a note, send exactly what they sent before.
- **Takes** — the manager builds a hidden town (`studio-stage`, one at a time, never in the town list, cleared at start-up) from the screenplay's map; `POST /screenplays/<id>/takes` opens it, `…/takes/<take>/finish` closes it, moves `transcript/` and `recordings/` into `screenplays/<id>/takes/<take>/` beside `take.json`, and deletes the town. A late finish from a take that has been replaced records its result and touches nothing else.
- **Studio stage panel** — under a scene's details: line cap, 开拍, status and lines as they are spoken, 停, and the scene's earlier takes with lines, ending, time and cost. Setup goes through the existing prefab setup plan (`frontend/town-shared/src/screenplay/stage.ts` builds it), so the host needed no new setup code.
- A scene that has been played is marked 排过 (only from 提纲/初稿); nothing else in the screenplay changes.

## Checks

- `cargo fmt`, `clippy -D warnings`, `cargo test --workspace`: pass. New: `screenplay_stages_a_scene_as_one_conversation_and_ends_it_by_its_own_rules` (kernel), `a_take_runs_in_a_hidden_throwaway_town_and_leaves_only_its_record_mock` (manager, opens a real world process), wire samples for the new choice and view.
- `pnpm build`, `typecheck`, `format:check`: clean. `pnpm test`: all pass except `readonly.test.mjs` (cannot pass as root, as before). New: `stage.test.mjs`.
- Browser, mock model: a four-character scene run from the studio — stage built, cast in, scene played and ended, take filed, stage town gone, town list unchanged. 3 s. No page errors.

## Real model (deepseek-flash)

Scene 2 of the Gu Long screenplay (four characters, a riverside inquest), cap 12:

| | Story mode, sprint 21 spike (5 characters) | Stage (4 characters) |
| --- | --- | --- |
| Wall time | 78 s | 36 s |
| Model calls | 61 | 20 |
| Tokens | 642 k | 90 k |
| Lines | 15 | 6 |
| Tokens per line | 43 k | 15 k |
| First line after start | — | 5 s |

All six lines were on the scene and in character, each picking up the previous one (the examiner states the three causes of death and asks the order; the fox answers and needles him; the fixer offers to canvass the shore; her brother warns her and withdraws). The scene ended on a silent round.

## Found, for sprint 23

- **Lost lines.** Twice the model wrote the line as plain text and a malformed tool call; after the retries the turn was counted as listening, and the scene went quiet sooner than it should have. The text is in the take's `thought.jsonl`. On the stage a turn's plain text should be accepted as the line.
- **Ending is eager.** One silent round ends the scene. With the lost lines fixed this may be right; otherwise let the director's notes ask for more before the round counts.
- **Time of day** is whatever the new world starts at (morning); the heading's time reaches the cast only as text.
- **Leaving** works through the conversation's `leave`, with a parting line, but the take's lines do not yet mark exits.
- The take test needs the world binary next to the manager's (`cargo test --workspace` builds it; `-p manager` alone needs `cargo build -p host --bin host` first).
