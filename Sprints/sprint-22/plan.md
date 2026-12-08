# Sprint 22 — The stage

Second sprint of the 编剧室 epoch (`Sprints/screenwriting/plan.md`). Built on the decisions at the end of `Sprints/sprint-21/report.md`.

## Goal

A writer selects a scene in the studio, presses 开拍, and watches the characters present play it line by line; the take is kept as a record beside the screenplay. Nothing a take produces changes the script.

## Design

- **A scene is one conversation.** The kernel already has group conversations with turn order, an addressee who answers first, passing, and leaving — and the agent already has a slim one-line turn for them. The new game mode `screenplay` (片场) places the cast and convenes that conversation directly; it does not reimplement turn-taking.
- **What the mode adds**: staging (move the cast to the location, drop what they were doing), a private note for each character on every turn (the scene, what they want, what blocks them, what they hide, the director's words), and the ending — one silent round, everyone but one gone, a line cap, or the director's cut. No character can declare a scene over.
- **A take is a throw-away world.** The manager builds one hidden town from the screenplay's map (one at a time), the studio page connects, submits a setup plan (worldview, needs off, cast joins with the script's personas, the mode) — the same plan mechanism prefab towns use — and watches the roster. When the mode reports the end, the page collects the lines and usage and the manager files the take and deletes the town.
- **Records**: `screenplays/<id>/takes/<take>/take.json` (scene, setup, how it ended, lines, time, usage) with the world's `transcript/` and `recordings/` next to it.

## Scope

1. Protocol: `StageScene`, `StagePart`, `StageEnding`, `ScreenplayView`, `ScreenplayContext`; `GameModeChoice::Screenplay`.
2. Kernel: `game_mode/screenplay.rs`; `Interactions::convene`; new hook `Rules::chat_note`.
3. Agent: a chat turn shows the mode's note when there is one (no mode, or a mode without a note: unchanged).
4. Host, look, music, `protocol.ts`: registrations.
5. Manager: hidden stage town, take routes and records.
6. Studio: stage panel in the scene inspector — cap, 开拍, live lines, 停, past takes.

## Acceptance

- Kernel test: a staged scene places the cast, gives each only their own circumstances, and ends by cap, by silence and by cut.
- Manager test: a take opens a world that is not in the town list; finishing files the record and removes the town; a late finish from a replaced take touches nothing.
- Script test: screenplay scene → setup plan.
- Browser, mock model: run a take from the studio end to end.
- Real model: one scene of the Gu Long screenplay; lines on the scene, cost per line well under the sprint 21 spike.

## Out of scope (sprint 23)

Director notes mid-take, what each character knows so far, rehearsal against written lines, table read, the performance prompt, time of day on the stage.
