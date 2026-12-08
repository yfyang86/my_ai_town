# Sprint 24 — Harvest

Fourth sprint of the 编剧室 epoch (`Sprints/screenwriting/plan.md`). Takes now carry lines, exits, notes, their setup, the world's transcript and a recording (`Sprints/sprint-23/report.md`); this sprint turns them into script.

## Goal

The writer reads a take with what each speaker was thinking, keeps what is worth keeping — a line, an alternative, a whole take as pages — compares takes, asks a character why, watches a take again, and tries variations of a scene within a budget. The screenplay changes only when the writer says so.

## Design

- **Subtext comes from records that already exist.** The world writes thoughts to its transcript; the manager pairs each line with its speaker's last thought before it. To get a thought on most lines, the default acting note asks for one private line before speaking.
- **Shape changes live in one shared module** (`screenplay/harvest.ts`): spoken line → script elements, alternative under a written line, variations of a staged scene, token estimate. The studio calls it; nothing else writes into a scene.
- **Two model calls outside any world**: tidy a take into pages (layout and trimming only), and answer one question as one character from that take. Both go through the manager like outline drafting; neither stores anything.
- **Replay uses the recording each take already has** and the existing replay page; the page plays it itself instead of being driven by the shooting script.
- **What-ifs vary what the stage is given**, not the script. A batch runs takes one after another under a token budget that is a hard stop.

## Scope

1. Manager: `lines` with thoughts on a take, `mark`, `ask`, `pages`, `recording`.
2. Agent/host: prompts and parsing for `ask` and `pages`; a reader for a take's recording.
3. Kernel/agent: acting note asks for a `心里：` line; such a line alone is not speech.
4. Shared: `harvest.ts` and its test.
5. Studio: take view (subtext, stars, insert, alternative, compare, pages preview, ask), what-if box with budget, 重放 link.
6. Replay page: play a take in real time with a transport bar.

## Acceptance

- Manager test: thought pairing, stars, ask and pages on the mock model.
- Script test: elements from lines, alternatives, variations, budget.
- Browser, mock: star, insert, alternative, pages preview and append, ask.
- Real model: a take with thoughts beside the lines; tidy into pages; ask a character; a what-if batch stopped by its budget; replay of a take.

## Out of scope (sprint 25)

Reports, cost estimate shown before every run, `.fdx` and print export, phone layout.
