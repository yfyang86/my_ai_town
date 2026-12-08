# Sprint 25 — Reports, export, release: report

## Shipped

- **报表** (bar button): a scene table (cast, written lines, alternatives, takes and tokens, stars, what is missing) and a character table (scenes, lines, share of dialogue, lines spoken in takes, scenes without a want), with totals and a running-time estimate. A row click goes to that scene or character.
- **Estimate before a run**: 约 N k tokens 以内 beside 开拍, following the line cap and the way of playing.
- **Export menu**: Fountain, Final Draft (`.fdx`), 打印 / 存成 PDF, and the studio file. The first three carry the script only.
- **Phone**: the three columns become one at a time behind 场次 / 正文 / 细目 · 排演; no horizontal scrolling at 412 px.
- Fix: the estimate did not follow a change of the line cap until the panel was redrawn.

## Checks

- `cargo fmt`, `clippy -D warnings`, `cargo test --workspace` (182): pass (no Rust change this sprint).
- `pnpm build`, `typecheck`, `format:check`: clean. `pnpm test`: all pass except `readonly.test.mjs` (cannot pass as root, as before). New: `export.test.mjs` (2).
- Browser, mock model: report opens and returns to a scene; `.fdx` and Fountain download; the print frame holds 10 scene headings; Pixel 7 viewport shows one pane at a time with the stage reachable. No page errors.

## End to end with a real model (deepseek-flash)

A 150-character story (an old dock hand's last night shift, an apprentice's undeclared crate, the shopkeeper who owns it) through the whole studio:

| Step | Time | Calls | Tokens |
| --- | --- | --- | --- |
| Story → outline (3 scenes, 3 characters, wants / obstacles / secrets per scene) | 34 s | 1 | |
| Scene 1 take, 8 lines | 20 s | 9 | 36 k |
| Scene 2 take, 8 lines | 18 s | 8 | 32 k |
| Scene 3 take, 8 lines | 24 s | 9 | 37 k |
| Three takes tidied into pages (24, 26, 33 elements) | 20 s, 30 s, 22 s | 3 | |
| Total | about 3 minutes of model time | 30 | 130 k |

- The outline kept the story's three beats as three scenes and gave each character opposing wants.
- 23 of 24 lines carried the speaker's thought.
- After accepting the three page drafts the script had 27 dialogue lines, 11 parentheticals and 18 action lines; the report put it at about 5 minutes, dialogue split 41 / 38 / 21 %.
- The `.fdx` came out as 86 paragraphs with the expected types, opening on `INT. 夜班船舱 - 夜`.
- Estimates were 40–42 k per take against 32–37 k spent.

The first lines of the result, untouched:

> 周伯明：阿潮，这箱子谁的？别跟我打马虎眼——我这船四十多年没沾过一箱不明不白的货。
> 阿潮（手在裤腿上蹭了一下）：师父，是南街李叔托我捎的，先搁这儿。他说明早来取，我一忙就给忘了。
> 周伯明（敲了敲箱子）：李叔托的？报关的单子呢？拿不出来，天亮前抬下船，一口都不许多待。

## Not done, and why

- **No money figure in the estimate.** The app stores no prices per model; tokens are what it can state truthfully.
- **The `.fdx` was not opened in Final Draft** — there is no copy here. It follows the documented paragraph types and is checked structurally by the test.
- **Print was checked by content, not by a rendered PDF**: the frame holds the laid-out page; page breaks were not inspected.
- **The phone layout was checked in a phone-sized browser**, not inside the Android shell.

## The epoch, against its plan

Done across sprints 21–25: script format and desk, outline drafting, Fountain in and out; scenes played as takes on throw-away worlds; direction (notes, cues, one-off requests, rehearsal, table read, what each character knows, the acting note); harvest (subtext, stars, insert, alternatives, pages, ask a character, compare, replay, what-ifs under a budget); reports, estimate, `.fdx`, print, phone.

Left open, all stated in the sprint reports where they came up: time of day and blocking on the stage (a scene plays as one standing group, and a place that is not on the map falls back to where the first character arrived); the outline and pages prompts are fixed rather than tunable; the budget is enforced between takes, not inside one; takes run one at a time, so what-ifs are sequential.

Cost of one line of dialogue, same model, same four-character scene: 43 k tokens in story mode before the epoch, 15 k on the first stage, about 5 k now.

`dev` holds the whole epoch and passes every gate above; it is ready to go to `main` when asked.
