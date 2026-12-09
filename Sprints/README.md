# Sprints

Six sprints, one folder each. Every sprint runs the same loop:

**plan → dev → test & fix → plan next → commit → PR to `dev` → merge when CI is green**

- `sprint-N/plan.md` — goal, scope, acceptance checks, written before any code.
- `sprint-N/report.md` — what shipped, test results, defects found and fixed, what moved to the next sprint.
- Work happens on the sprint branch, is merged into `dev` by pull request, and the next sprint restarts from `dev`.
- `main` is untouched until all six sprints are done.

## Roadmap

| Sprint | Theme | Outcome |
| --- | --- | --- |
| 1 | Understand & document | Developer notes and repo wiki under `docs/wiki/`, `AGENTS.md` amended, this roadmap |
| 2 | Configurable scenarios | 执剑人之夜's timetable, phases and cast become data (`rules`), editable in the setup screen; every phase can be switched off or re-timed |
| 3 | Storyline mode (runtime) | A generic `storyline` game mode: scheduled beats, tracked milestones, soft goals; kernel + protocol + look + music |
| 4 | Storyline editor | Story/outline → LLM → `{characters, events, milestones, style}` harness, reviewed and edited in the page, then played; endpoints in both managers |
| 5 | Agent memory | SQLite FTS5 word index (Chinese-capable), importance · recency · relevance ranking, "dreaming" while asleep |
| 6 | Memory UI, hardening, release | Dreams visible in the memory page, cross-feature regression, docs and wiki brought up to date, `dev` ready for `main` |

**Status (2026-11-11):** all six sprints are merged into `dev` and from there into `main`; each `sprint-N/report.md` says what shipped, how it was checked, and what was left.

## Second roadmap: fifth-edition rules (sprints 7–12)

An optional ruleset on the storyline mode, built from SRD 5.1. The plan, scope and decisions are in `ruleset-5e/plan.md`.

| Sprint | Theme | State |
| --- | --- | --- |
| 7 | Ruleset framework, dice, scripted checks | merged into `dev` |
| 8 | Classes, saves, contests, advantage, passive checks, help | merged into `dev` |
| 9 | Combat: initiative, turns, attacks, death saves | merged into `dev` |
| 10 | Magic, long rest, experience and levels, duels | merged into `dev` |
| 11 | Model narrator, adventure drafting in the story editor | merged into `dev` |
| 12 | SRD check, short rest, cost report, player notes | merged into `dev` |

## Decisions taken with the product owner (2026-11-11)

1. Docs live in the repo: `docs/wiki/` and `Sprints/`; `AGENTS.md` is amended to allow exactly these.
2. Feature 1 means **data-driven scenarios**, and that data is what the storyline editor writes.
3. Memory database is **bundled SQLite + FTS5** — no extra service or model, works offline on every platform.
4. Git flow: `dev` created from `main`; each sprint is a PR into `dev`, merged once CI passes.
5. Storyline strength: **scheduled beats + soft goals** — events fire on time, milestones are tracked, agents still decide.
6. Platforms: shared frontend; new manager endpoints exist in both the Node and the Rust manager. Only the desktop/web path can be run in the development environment; phone and desktop shells are compile-checked.

## After the two roadmaps

| Sprint | Theme | State |
| --- | --- | --- |
| 13 | `main` merged in; town log (chat, thoughts, events, agent traces) with download; twelve-character story playtest | merged into `dev` |
| 14 | A half-finished game start resumes after a page reload | merged into `dev` |
| 15 | Prompt tuning in settings: style modules, professional editing, test and compare | merged into `dev` |
| 16 | 讲究一点 becomes the default story prompt | merged into `dev` |
| 17 | Upstream 0.5.0 (`mewamew/my_ai_town`) cherry-picked: Rust-only manager, save and roster performance, trace limits, fixes | merged into `dev` |
| 18 | Characters are reminded to declare their milestones; Gu Long story replayed three times | merged into `dev` |
| 19 | Drafted encounters sized to the party, milestone kinds mixed by default, grace period for late declarations | merged into `dev` |
| 20 | Upstream cherry-picked again: Frostlight mode, music controls, save protection, setup recovery kept by the world | merged into `dev` |

## Third roadmap: 编剧室, screenwriting with a cast that plays (sprints 21–29)

A writing desk where the screenplay is the document and the town is the rehearsal room: set up a script, have the cast play a scene, tune, and harvest what is worth keeping. The plan, design, risks and open decisions are in `screenwriting/plan.md`.

| Sprint | Theme | State |
| --- | --- | --- |
| 21 | Script and desk: screenplay document, studio page, Fountain, outline draft, played-scene spike | merged into `main` |
| 22 | The stage: `screenplay` mode, takes on temporary worlds | merged into `main` |
| 23 | Direction: director commands, notes, what each character knows, rehearsal and table read | merged into `main` |
| 24 | Harvest: takes with subtext, compare, keep lines, what-ifs | merged into `main` |
| 25 | Reports, export, release | merged into `main` |
| 26 | Threads: key events, who knows what by when, timeline and relationship graph | merged into `main` |
| 27 | Time bar on the graph: a range of scenes, replay in story, script or dream order | merged into `main` |
| 28 | Supa: polish or restructure storylines (interweaving, parallel, …) and narration (first / second person, …) | merged into `main` |
| 29 | Kept versions (稿本): undo for Supa storylines, go back to a version, write another script from one | merged into `main` |
| 30 | Interface language, English \| Chinese: language layer and switch; home page, town builder, story editor, settings and the Writers' Room in English; model output follows the script's language | merged into `main` |
| 31 | The game screen in English: HUD, panels, villager and prop pages, avatar, game-mode views; language row in Settings → Display | merged into `main` |
| 32 | Villagers' language: a per-world setting chosen at the start (中文, English, 日本語, …) that tells the model which language to think, speak and write in | merged into `dev` |
