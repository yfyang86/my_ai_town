# Sprint 21 — Script and desk: report

## Shipped

- **Screenplay document** — `protocol::Screenplay` with one `validate`; mirrored in TypeScript.
- **Storage and routes** — `screenplays/<id>/screenplay.json` in the data root, written atomically with the previous file kept as `.bak`; list, read, save, delete; a save from a stale copy is refused (409) instead of overwriting.
- **Fountain** in and out, plus reading common Chinese script text (`内景 茶馆 夜`, `沈青：台词`).
- **Studio page** (`studio.html`): library, three-column desk, script editor with the usual keyboard flow, scene list and board with drag reorder, details panel for scenes, characters, locations and the screenplay; autosave. A link beside 「写一个故事」 on the town selection page.
- **Binding** — a screenplay picks a map; a location is matched to a named place on it; a character's persona can be filled in by the existing character prompt.
- **Outline draft** — pasted text → characters, locations and scenes with who is present and what each brings in; no dialogue. A story draft from the story editor converts to an outline.

## Checks

- `cargo fmt`, `clippy -D warnings`, `cargo test --workspace`: pass. New: `screenplays_are_checked_before_saving_and_a_refused_save_keeps_the_last_good_file` (manager, mock model).
- `pnpm build`, `typecheck`, `format:check`: clean. `pnpm test`: all pass except `readonly.test.mjs`, which cannot pass as root (as before). New: `fountain.test.mjs`.
- Browser, mock model: outline drafted from a sentence; a scene written by keyboard only (action, two characters, a parenthetical, dialogue); typing a heading split off a new scene; a card dragged to the front on the board; Fountain exported and imported again into a new screenplay with the same three scenes and two characters. No page errors.
- Real model (deepseek-flash): the Gu Long text used in earlier sprints → 12 characters, 10 locations, 10 scenes, each with concrete wants and secrets per character. One call, 106 s, 16 k tokens.

## Spike: a scene played on today's story mode

The same scene (a teahouse, a contract on the table, everyone wants something different) was run on the default map with story mode as it is: residents moved in, one beat at once saying "everyone to the dining hall now", one milestone to be declared.

| | 3 characters | 5 characters |
| --- | --- | --- |
| Moving in the cast | 0.6 s | 1.0 s |
| Wall time | 42 s (speed 4) | 78 s (speed 2) |
| Model calls | 22 | 61 |
| Tokens | 220 k (209 k of it prompt) | 642 k (612 k prompt) |
| Lines spoken | 4 | 15 |
| World time used | 3.6 hours | 4.6 hours |
| How it ended | One character declared the outcome | One character declared the outcome, mid-scene |

What it shows:

1. **The talk itself is good.** In the five-person run everyone took part, lines answered each other, and a secret came out at a sensible moment. Character voice is not the problem.
2. **Most calls are not lines.** About four calls per spoken line: walking there, looking around, inviting, accepting. Each call carries roughly 10 k tokens of fixed prompt (system text 8.9 k characters, tool definitions 9.5 k).
3. **The world clock runs while models think.** A two-minute exchange took hours of world time, so "time of day" drifts and the scene is fragmented into pair conversations that only later merge.
4. **Endings are wrong for a scene.** With three characters the outcome was declared after four lines — the declaration narrated a confrontation that was never played.
5. **Moving in is cheap.** A second or less; no need for prepared worlds.

## Decisions for sprint 22 (from the numbers)

- The stage places the cast and puts everyone in **one conversation from the first second**; no walking, inviting or accepting.
- On the stage a turn is **one line through `mode_action`** (say, do, pass, leave) with a short stage prompt and only that tool, instead of the full life turn. Target: about one call per line, a fraction of the prompt.
- The mode **offers the floor**: to whoever was addressed, otherwise to whoever has waited longest; a character may pass. Not a fixed order.
- **Stage time moves per line**, not with the wall clock.
- A scene ends when everyone passes in a row, on a cue, when the director cuts, or at a line or cost cap — **never by one character declaring an outcome**.
- **Move in per take**; no prepared worlds. The manager runs one world at a time, so takes run one after another; "parallel temporary worlds" in the plan is dropped.

## Changed from the plan

- Prompt tuning for the outline prompt is not in this sprint: the outline uses a fixed template. It joins the tunable prompts with the performance prompt in sprint 23.
- Character looks are not chosen in the studio yet; the stage will assign them in order, as prefabs do.

## Left for later

- The script column does not paginate or show page counts (out of scope for the epoch).
- Undo is per field (the browser's), not across the document.
