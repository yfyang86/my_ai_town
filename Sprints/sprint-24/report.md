# Sprint 24 — Harvest: report

## Shipped

- **Take view with subtext.** Opening a take shows each line with what its speaker was thinking just before (toggle 心里话). In a rehearsal the written line is shown above the spoken one.
- **Keep.** ☆ stars a line (stored on the take). 进正文 appends the line to the scene as character / parenthetical / dialogue. 当另一种说法 hangs it under a written line of the same speaker as an alternative — the desk's existing 换上 / 删 then apply.
- **Take → pages.** 原样排成正文 (or 打星的排成正文 when lines are starred) lays the take out as spoken; 让模型整理成页 has the model lay it out and trim. Either way the writer sees the elements first and chooses append, replace the scene's text, or discard.
- **Ask a character.** Pick one of the cast, ask in plain words; the answer comes from that character's persona, their part in that take, what was said and their own thoughts. Nothing is kept.
- **Compare.** Any other take of the scene beside this one, with what differed in the setups.
- **Replay.** 重放 opens the take in the town view and plays its recording in real time (停 / 从头 / ×1 ×2 ×4). No world, no model.
- **What-ifs within a budget.** 换个试法 lists variations that fit the scene (someone else speaks first; an obstacle with no way out; another character already knows the secret; the secret moves to someone else), each with an estimate; a token budget decides how many run. Each becomes a take labelled 试法：….
- A `locked` scene takes nothing from a take.

## Checks

- `cargo fmt`, `clippy -D warnings`, `cargo test --workspace` (182): pass. The manager's take test now also covers thought pairing, stars, ask and pages.
- `pnpm build`, `typecheck`, `format:check`: clean. `pnpm test`: all pass except `readonly.test.mjs` (cannot pass as root, as before). New: `harvest.test.mjs` (2).
- Browser, mock model: a table read, then star two lines, insert one, add an alternative, preview and append the starred lines, model pages (mock), ask (mock). The scene went from 14 to 21 elements with one alternative; no page errors.

## Real model (deepseek-flash)

Scene 2 of the Gu Long screenplay, four characters, improv capped at 8 lines.

| Step | Time | Calls | Tokens |
| --- | --- | --- | --- |
| One take | 28 s | 9 | 38 k |
| Tidy into pages | 51 s | 1 | (one long completion) |
| Ask a character | 3 s | 1 | — |
| What-if batch, budget 100 k, four variations offered | 58 s | 18 | 74 k — two takes ran, two did not fit |
| All of the above | | 29 | 126 k |

- **Subtext**: 5 of 8 lines carried a thought, and they read as subtext rather than paraphrase — 程小青 says "这三人身上的针，你看得出路数吗？" while thinking "三角金针不能点破，先记下手法，再逼出这案子的线头"; 聂小虫: "卜鹰听得懂我，那便再递半句". The other three lines had none (the model called the tool without writing one).
- **Pages**: 8 lines became 22 elements — opening action, bracketed business turned into action lines or parentheticals, each speech shortened, order and speakers kept, nothing invented. It dropped one of 聂小虫's two speeches as a repeat, which is the kind of cut a writer should see before accepting; the preview is where they see it.
- **Ask**: 卜鹰, asked why he did not just tell 程小青 the list: "我猜到的只是名单，不是证据……名单一出口，真凶手听见风声就会换页" — in voice, from what the take contained.
- **Budget**: estimates were 44 k a take, actual 37 k; with 100 k the batch ran two and stopped.
- **Replay**: the take plays back at real time (0:24 of 0:27 after 24 s), cast framed, speech in bubbles, the stage banner counting lines.

## Not done, and why

- **Tidy-into-pages is slow** (51 s for 8 lines on this model): one long completion with no streaming. It is correct and optional; streaming the result is not worth doing before knowing writers use it.
- **The pages prompt is fixed**, not under the tunable prompt settings as the epoch plan said. One prompt has not yet needed a second variant.
- **Ask a character does not read the agent trace**, only the take's lines and the character's thoughts. That was enough for a grounded answer; the trace is larger and mostly tool bookkeeping.
- **The cast stands on one spot in replay** (as any chatting group does in the town view) and an exterior scene whose place is not on the map plays wherever the first character arrived. Blocking and places are the stage's next gap, not the harvest's.
- **The budget is checked between takes**, not inside one: a take that runs long can pass the limit by its own overrun (bounded by the line cap).

## For sprint 25

- The estimate per take exists (`estimateTokens`); the cost shown before a run should use it and the prices already in the usage report.
- Reports can read takes directly: lines per character, stars, alternatives kept.
