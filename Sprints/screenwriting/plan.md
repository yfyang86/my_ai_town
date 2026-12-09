# Plan — 编剧室: screenwriting with a cast that plays

Status: **done** (sprints 21–25 merged into `dev`, 2026-12-08; see `Sprints/sprint-25/report.md` for what was left open). Approved 2026-12-08 with every recommendation in the last section taken. Five sprints (21–25), same loop as before; each `sprint-N/report.md` says what shipped and what changed from this plan.

## The idea

Screenwriting software formats and organises a script. It cannot tell the writer whether a scene _plays_. This town can: its residents have personas, goals, secrets, memory and free will, and they already act out a story draft.

编剧室 is a writing desk where the script is the document and the town is the rehearsal room:

1. **Set up** — write or import a screenplay; characters and locations are bound to residents and places on a map.
2. **Play** — pick a scene and let the cast play it: improvised from the given circumstances, read as written, or steered between written beats.
3. **Tune** — give notes (to a scene, to one character), change what someone wants or knows, swap a model, and run another take.
4. **Harvest** — read takes side by side with what each character was _thinking_, keep the lines and turns worth keeping, and put them back into the script.

The script stays the writer's. The cast proposes; nothing a model produces enters the script unless the writer puts it there.

## What a writer needs, and what exists

| Writer needs | Exists today | Gap |
| --- | --- | --- |
| A formatted script: scene heading, action, character, parenthetical, dialogue, transition | Story editor holds a _story draft_ (cast, beats, milestones), not a script | Screenplay document, editor, import/export |
| Outline, scene list, beat board | Beats list in the story editor | Scene navigator and board over the screenplay |
| Play **one scene now**, in minutes | Storyline runs a whole story on the world clock (days); beats are announcements, nobody is placed anywhere | A scene-scale stage: place the cast, give circumstances, run, stop |
| Repeat a scene as **takes** from the same starting point | A town is one continuous save; `ResetWorld` only | A take is a throw-away world built from the script, never from the previous take |
| Characters know what came before — and only what _they_ would know | Memory (FTS index, notes, dreaming) grows only by living through things | Per-character "so far" built from the script's earlier scenes |
| Direct: cut, whisper a note, throw something in | `Rules::control` + `GameModeControl` (player manages a running mode), private briefs in storyline | Director commands on the stage |
| Hear the lines as written | Storyline `scene` (speakers in turn, length cap) | Table read: written lines delivered in order, the model adds only reaction and subtext |
| See subtext | `thought` and `reason` are recorded per line; `transcript/` keeps chat, thought, event; `agent_trace` keeps reasoning | Show it beside the dialogue |
| Re-watch a take | `recordings/` + `game.html?replay`, no world, no model | Keep a recording per take |
| Tune the writing voice | `tuning.rs`: default / style modules / professional, test-and-compare page | A third tunable prompt for performance and for turning a take into script pages |
| Know the cost first | Usage and pricing per call, cost report | Estimate per take, budget per run |
| Reports: who speaks how much, who is in which scene | — | Character and scene reports, who-knows-what table |
| Take the script elsewhere | — | Fountain in and out; Final Draft XML out |

## Design

### 1. The screenplay is the source of truth ("canon")

```
Screenplay
  title, logline, premise
  characters[]   name, intro, persona fields, look, model     → a resident template each
  locations[]    name, INT/EXT, map place                     → a locale on the chosen map
  scenes[]
    heading      INT/EXT · location · time of day
    synopsis     one or two lines (the board card)
    present[]    characters in the scene
    given[]      per character: wants, obstacle, what they hide, how they come in
    elements[]   action | character | parenthetical | dialogue | transition | note
    direction    notes for the whole scene
    takes[]      references into takes/
    status       outline | drafted | played | locked
```

- Stored as user data, next to towns: `screenplays/<id>/screenplay.json`, with `takes/<take id>/`. Read and written in one place in the manager (`crates/manager`), validated like drafts are.
- A screenplay is bound to one map (built-in or made in the town creator). Locations match locales by name, as storyline places do; an unmatched location is played at a default spot and flagged.
- The existing story draft stays. A storyline script can be turned into a screenplay outline and a screenplay's outline into a storyline script, so 故事模式 remains the way to _play a whole story_ and 编剧室 the way to _write scene by scene_.

### 2. A take is a throw-away world

Each take opens a fresh, temporary world: the map, the scene's cast moved in with their personas, each character's "so far", placed at the scene's location at the scene's time of day. It runs, is recorded, and is discarded; only the take's record is kept.

Why not fork the long-lived town: a save is `world.json` + `history/` journals + `residents/` + a memory index, and a take must not leak into the next one. Building from the script instead means every take of scene 12 starts from the same canon, whatever the cast did in a take of scene 11 — which is what a writer means by "again, from the top".

A take record holds: the parameters it ran with (notes, given circumstances, models, prompt tuning, seed), the lines, thoughts and events (`transcript` shape), a recording for replay, usage and cost, and how it ended.

### 3. "So far": what each character knows

Before scene N, each present character gets a private summary of scenes 1…N−1 — only the scenes they were in, plus what they were told in those scenes. A model drafts it from the script; the writer can edit it; it is cached per character and per scene and goes stale when an earlier scene changes.

This is seeded into the character's memory at move-in, so `recall` works on it like on lived memory. The same data gives a **who-knows-what table** (scene × character), which is how dramatic irony is planned.

### 4. The stage: a new game mode, `screenplay` (片场)

A scene has its own goal, clock and ending, so it is a mode (kernel `game_mode/screenplay.rs`, protocol, look, music; registered in the usual places), not switches on storyline.

| | Storyline | Stage |
| --- | --- | --- |
| Scale | Days, world clock | One scene, minutes |
| Start | Wherever residents are | Cast placed at the location, time of day set |
| Content | Beats announce; milestones are tracked | Given circumstances per character; optional cues inside the scene |
| Ends | At a fixed time | Scene goal reached, a cue says so, the director cuts, or a turn/time/cost cap |
| Player | Watches | Directs (`control`) |

Three ways to play a scene:

- **Improv (即兴)** — circumstances only. The cast talks and acts freely. For finding the scene.
- **Rehearsal (排练)** — the written scene's turning points are cues; the cast improvises between them and is nudged towards the next. For testing a draft.
- **Table read (读本)** — the written lines are delivered in order; the model writes nothing but a short reaction and inner thought per line, or nothing at all. Cheap; shows where a line lands oddly.

Director commands through `Rules::control`: cut · hold · whisper a note to one character · something happens (a line of action everyone perceives) · bring a character in or send one out · extend.

Talk on the stage uses the town's ordinary conversation, not storyline's fixed speaking order; how well several characters share one conversation is the main technical risk (see Risks) and is tested first.

The ruleset stays out: no dice on the stage in this epoch.

### 5. Tuning between takes

- Notes at three levels: screenplay (tone, period, register), scene, character-in-scene. They enter the prompts as private direction, never as script.
- Per-character model choice (already there), plus a "performance" prompt in `tuning.rs` beside the story and character prompts, with the same three modes and the same test-and-compare page.
- "Again with…" — a take can be re-run with one thing changed; the take record shows the difference in parameters between two takes.
- **What-ifs** — the studio proposes a handful of variations on a scene (swap who holds the secret, raise the obstacle, change who enters first) and runs them as a batch within a stated budget.

### 6. Harvest

- **Take view**: dialogue in script layout with a second column for what the speaker was thinking; action lines from what characters did; replay button.
- **Compare**: two or three takes of a scene side by side, aligned by speaker turns.
- **Keep**: star a line or a passage; insert it into the scene as dialogue or keep it as an alternative under an existing line; "adopt take" turns a whole take into script pages (a model does the layout and trims filler, under the tunable prompt; the writer reviews the diff).
- **Ask the character**: after a take, question one character out of scene ("why did you leave?") — answered from that take's memory and trace, then discarded.

### 7. The page

A new page, `studio.html`, in the game's own style (the launcher's ink-and-paper look, the same components as settings and the story editor):

- left: navigator — scenes as a list or as board cards, characters, locations;
- middle: the script, typed the usual way (Enter and Tab move between element types; Chinese headings `内景 · 茶馆 · 夜` and `INT. TEAHOUSE - NIGHT` both recognised);
- right: the stage — play controls, live lines with thoughts, director commands, the takes of this scene. The HD-2D view of a take opens on demand and for replay; running without it is the default, so a take costs model calls and nothing else.

Reached from the launcher beside 故事模式. Phone layout is reading and directing only, not script editing.

### 8. In and out

- **Fountain** (plain-text screenplay markup, open) in and out — sprint 21.
- **Final Draft XML (`.fdx`)** out, and print layout for PDF — sprint 25.
- Takes and notes are downloaded through the existing 「记录」 formats.

## Sprints

| Sprint | Theme | Outcome |
| --- | --- | --- |
| 21 | Script and desk | Screenplay data model, storage and manager routes; `studio.html` with navigator, formatted editor and board; Fountain import/export; outline → scenes draft by model; characters and locations bound to templates and map places. **Spike, reported with numbers:** a three- and a five-person scene improvised on a temporary world with a real model — does shared conversation hold, how long, how much |
| 22 | The stage | `screenplay` mode (kernel, protocol, look, music): placement, time of day, given circumstances, improv play, endings and caps; temporary worlds per take in the manager; take records with transcript, recording, usage; run and watch a take from the studio |
| 23 | Direction | Director commands (`control`); notes at three levels; "so far" per character with memory seeding and the who-knows-what table; rehearsal with cues; table read; performance prompt in tuning; "again with…" and parameter diff |
| 24 | Harvest | Take view with subtext column; compare; star, insert, alternatives; adopt a take as pages; ask the character; replay a take; what-if batches with a budget |
| 25 | Reports, export, release | Character and scene reports; cost estimate before a run; `.fdx` and print export; phone layout; end-to-end with a real model on a full short script; wiki, README, `AGENTS.md`; `dev` ready for `main` |
| 26 | Threads (added after the epoch) | Key events in the script with who learns them when; timeline and relationship graph; model proposals from the outline; known events carried onto the stage |
| 27 | Time bar (added after the epoch) | Story-time and dream orders in the script; graph limited to a range of scenes with what happened in it; replay in story, script or dream order |
| 28 | Supa (added after the epoch) | Polish or refactor storylines (interweave, parallel, reverse, frame, multiple viewpoints, linear) and narration (first person, second person, observer, unreliable, none); proposals the writer adopts in parts |
| 29 | Kept versions (added after the epoch) | Whole-script versions kept by the writer or automatically before a model's large change; undo for Supa storylines; go back; write another script from a version; no version-control vocabulary on the page |
| 30 | Interface language (added after the epoch) | The Writers' Room in English and Chinese; drafting, tidying and rehearsing follow the language the script is written in; long English blurbs no longer stop a take |

Each sprint ends usable on its own: after 21 it is a script editor with an AI outline; after 22 a scene can be played.

## Rules of the house this touches

- `AGENTS.md` gets: the `screenplays/` user-data directory and where it is read and written; the studio page; the fifth registration of a mode's files is unchanged (four directories plus the registrations).
- No mode open → saves, wire and prompts unchanged, as for every mode. Temporary worlds never appear in the town list.
- A save-format change is not expected: screenplays are their own files with their own version number from day one.
- Tests stay few: one full path per behaviour (document round-trip through Fountain; a take from open to record on the mock model; canon isolation — a take leaves nothing behind; "so far" contains only scenes the character was in).

## Risks

| Risk | Why it matters | Answer |
| --- | --- | --- |
| Several characters in one conversation drift, talk past each other, or one dominates | The whole feature rests on scenes reading like scenes | Spike in sprint 21 before the mode is designed in detail; fallback is a light stage manager in the mode that offers the floor (not a fixed order) |
| Scenes do not end, or end at once | Unusable takes | Layered endings: goal, cue, director, caps; every take reports why it ended |
| A take is slow (model latency × turns) | Kills the tune-and-retry loop | Run without rendering at full speed; caps on turns; table read for cheap passes; takes of different scenes or what-ifs run as parallel temporary worlds |
| Cost surprises | Batches multiply calls | Estimate before every run from the scene's size and the chosen models; budget is a hard stop |
| Moving in the cast for every take is slow | 12 residents took minutes in earlier runs | Only the scene's cast moves in; if still slow, keep a prepared world per scene and copy it (decided from the spike's numbers) |
| The editor grows into a product of its own | Formatting, pagination, revisions are endless | In: element types, keyboard flow, navigator, board, Fountain. Out for this epoch: page-accurate pagination, revision colours, collaboration, production breakdowns |
| Model-written "so far" invents things | Characters then act on false memories | Built only from the script's text, shown to the writer, editable, with the source scenes listed |

## Out of scope for this epoch

Voices (text to speech), page-locked production drafts, co-writing, storyboards or image generation, the dice ruleset on the stage, importing `.fdx`.

## Decisions for the product owner

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | Name | 编剧室 for the feature, 片场 for the stage mode |
| 2 | What is canon when a scene is played | The script. Takes never feed later takes; only what the writer adopts does |
| 3 | New mode or more switches on storyline | New mode `screenplay`; storyline stays the whole-story mode, with conversion both ways at outline level |
| 4 | Default way to play | Improv first (sprint 22), rehearsal and table read in 23 |
| 5 | Watch takes in HD-2D by default | No — text first, view on demand and for replay |
| 6 | Script language and format | Chinese-first editor that also recognises the English heading forms; Fountain as the interchange format |
| 7 | Where screenplays live | User data, `screenplays/<id>/`, not inside a town |
| 8 | Real-model testing | Same temporary key arrangement as before, used only from the scratch directory; the spike in sprint 21 needs it |
