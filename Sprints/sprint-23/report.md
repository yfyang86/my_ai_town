# Sprint 23 — Direction: report

## Shipped

- **Three ways to play** (`StageScene.play`): 即兴 as before; 排练 — the stage hands the floor to whoever owns the next written line and that actor says it in their own voice; 围读 — the stage reads the written dialogue aloud, no model, characters join without one. Both new kinds end with `script` when the lines run out.
- **Direction while a take runs**: `note` (to everyone or to one character; the last three are in that character's next turns), `cue` (improv: this character speaks next), `cut`. Notes are kept in the take at the line they were given and shown there.
- **One-off request** before 开拍 (「再来一条，这回……」): goes into that take's direction and record, not into the screenplay. 照这条再来 reloads a take's settings; each take shows what changed in its setup against the previous one.
- **What a character knows**: filled from the synopses of earlier scenes they were present in; the writer can overwrite it per scene and go back to the computed text.
- **怎么演**: the paragraph every character sees on every turn is editable under the stage panel (one for all screenplays, stored as `performance` in `prompts.json`), with the kernel's default to return to.
- **Kernel hook `Rules::after_chat`** and conversation operations `give_floor`, `hold`, `voice` — general, used by the stage.
- **Fixes from the sprint 22 real take**:
  - A model that answers a staged turn with prose (and a broken tool call) is now heard: the text is the line. Only in conversations where a mode supplies a note.
  - Exits are listed in the take.
  - Characters who have left, and everyone after the take ends, are taken off agent control. Found here: after a scene ended, the freed cast each started planning their day before the town was torn down — 8 calls and 76 k tokens on a table read that should cost nothing. Now 0.
  - In rehearsal a character who passes on their line gets the written line said for them after one miss, not three.

## Checks

- `cargo fmt`, `clippy -D warnings`, `cargo test --workspace` (182): pass. New: `screenplay_takes_direction_and_follows_written_lines_in_rehearsal_and_table_read`.
- `pnpm build`, `typecheck`, `format:check`: clean. `pnpm test`: all pass except `readonly.test.mjs` (cannot pass as root, as before). `stage.test.mjs` extended.
- Browser, mock model: table read of six written lines (7 s, no model calls); rehearsal of the same lines to the end; improv with a one-off request, a live note to one character and a cue — all filed with their notes. No page errors. The mock answers conversation turns with tools that are not allowed there, so mock rehearsals are slow (≈40 s a line) and say only the fallback lines; that is the mock, not the stage.

## Real model (deepseek-flash)

Scene 2 of the Gu Long screenplay, four characters.

| | Sprint 22 improv | Improv with direction | Rehearsal (6 written lines) |
| --- | --- | --- | --- |
| Wall time | 36 s | 33 s | 15 s |
| Model calls | 20 | 13 | 8 |
| Tokens | 90 k | 54 k | 32 k |
| Lines | 6 | 10 (cap) | 6 |
| Tokens per line | 15 k | 5.4 k | 5.4 k |

- Improv: the request was 「这回卜鹰先开口，谁都别直接说出金针两个字」. 卜鹰 spoke first; nobody said 金针 in ten lines. The scene ran to the cap instead of dying on an early silent round, and no line was lost.
- Rehearsal: every written line came back in order, in voice, with business added (「五个，是淹死的。剩下八个，心脉断得干净，水一口没进。」). One drift to watch: an actor sometimes pulls a later written fact forward — 程小青 gave the count of eight in her first line, two lines early.
- The live note (「再冷一点，话少一点」, to 程小青) was recorded and her two later lines were among the shorter ones; one take is not evidence of more than that.

## Not done, and why

- **Time of day on the stage** is still only words in the heading. Changing the world clock for a take touches weather and light for little gain in a dialogue scene; left for when takes are replayed as pictures (sprint 24).
- **The outline prompt is not tunable yet**, and 怎么演 is one free paragraph rather than a set of switchable modules like the story prompts. One paragraph was enough to direct with; modules can be added when there is more than one thing to switch.
- **Rehearsal does not check wording**: it trusts the actor to carry the written line's meaning. Comparing a take against the written lines belongs with sprint 24's take comparison.

## For sprint 24

- Takes now carry everything harvest needs: lines with speakers, exits, notes with positions, the setup that produced them, and the world's thought transcript for the subtext column.
- Early facts in rehearsal suggest showing written line and spoken line side by side.
