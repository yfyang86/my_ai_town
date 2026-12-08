# Sprint 23 — Direction

Third sprint of the 编剧室 epoch (`Sprints/screenwriting/plan.md`). Built on what the first real takes showed (`Sprints/sprint-22/report.md`).

## Goal

The writer directs a take instead of only starting and stopping it: says something to the cast or to one actor while it runs, decides who speaks next, asks for another take with one thing changed, runs the written dialogue as a rehearsal or a table read, and controls what each character knows when the scene starts.

## Design

- **Three ways to play one scene**: improv (as in sprint 22), rehearsal (written lines decide whose turn it is; each actor says that line's meaning in their own voice), table read (the stage reads the written lines; no model).
- **Direction is a control on the mode**, not a new channel: `note` (to all or to one), `cue` (who speaks next), `cut`. Notes are part of the take's record, placed at the line they were given.
- **The mode needs to act the moment someone has spoken**, so the kernel gets one more general hook, `Rules::after_chat`, and conversations get three small operations the stage calls: hand over the floor, hold, voice a line for someone.
- **What a character knows** comes from the script: synopses of the earlier scenes they were in. Editable per scene.
- **How to play** is one paragraph the writer can change for all screenplays.
- Fix what the sprint 22 real take showed: lines lost when the model writes prose instead of calling the tool; exits not marked.

## Scope

1. Protocol: `StagePlay`, `StageLine`, `StageNote`, `StageScene.play/script/craft`, `StageEnding::Script`, view `play`/`notes`.
2. Kernel: play kinds, `note`/`cue` controls, `after_chat`, `give_floor`/`hold`/`voice`.
3. Agent: a plain-text answer in a staged conversation is the line; `performance` in the prompt settings.
4. Studio: play-kind buttons, one-off request, live direction row, 怎么演 editor, take rows with notes, exits and the diff against the previous take, 照这条再来; inspector fields 给他的话 and 知道的.

## Acceptance

- Kernel test: a note reaches only whom it is for; a cue moves the floor; rehearsal follows the written order and fills in a line nobody says; a read finishes without anyone taking a turn.
- Script test: written lines, the one-off request, so-far knowledge and the take diff.
- Browser, mock model: a table read, a rehearsal, an improv with a note and a cue.
- Real model: an improv with direction and a rehearsal of written lines on the Gu Long scene; fewer tokens per line than sprint 22.

## Out of scope

Harvesting lines into the script, subtext view, replaying a take, what-if batches (sprint 24). Time of day on the stage stays text.
