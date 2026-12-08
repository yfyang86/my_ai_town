# Sprint 28 — Supa: report

## Shipped

- **Supa** (bar button). Pick what to change (故事线 or 叙述), whether to polish (收拾) or refactor (改成…) and, for a refactor, the style; add a free-form request if wanted.
- **Storylines**: 交织, 平行, 倒叙, 套层, 多视角, 拉直. The proposal names the lines, explains the arrangement, and lists the scenes in their new order against the old numbers, with moved scenes, added bridge scenes and rewritten synopses marked. Three ways to adopt: line names only, names and order, or synopses too. Reordering stores the previous order as story time (拉直 clears it instead).
- **Narration**: 第一人称, 第二人称, 旁观, 不可靠的叙述者, 不要旁白, for one scene or every scene that has pages, with a choice of who narrates or who "you" is. Old and new pages side by side, a count of spoken lines kept verbatim, adopt and undo. A locked scene cannot be overwritten.
- Scenes carry an optional storyline name, shown in the scene list and editable in the inspector.

## Checks

- `cargo fmt`, `clippy -D warnings`, `cargo test --workspace`: pass. The manager test covers a narration proposal through the route (script untouched afterwards), a refused unknown style, and storylines refused on a one-scene script.
- `pnpm build`, `typecheck`, `format:check`: clean. `pnpm test`: all pass except `readonly.test.mjs` (cannot pass as root). New `supa.test.mjs` (2): preview, the three ways of adopting, story time kept, spoken lines kept, alternatives carried.

## With a real model (deepseek-flash), ten-scene Gu Long outline

| Request | Time | Result |
| --- | --- | --- |
| Storylines → 交织 | about 2.5 min | Four lines (程金杀局, 菜单灭口, 阿莲线索, 账册杀令), all ten scenes kept, three bridge scenes added where lines meet, one synopsis rewritten, a three-sentence note on where the lines cross |
| Narration → 第一人称 (程小青), scene 2 | 19 s | One voice-over line added, all 6 spoken lines verbatim |
| Narration → 第二人称 (程小青), scene 2 | 4 s | Action line rewritten to 「你蹲着验尸」, all 6 spoken lines verbatim |

Three calls, 18.6 k tokens, nearly all in the storyline call's reasoning. Adopting the storyline proposal saved 13 scenes with their lines and the original ten as story time; adopting and undoing the narration rewrite round-tripped.

## Not done

- Polish mode, and the styles other than 交织, 第一人称 and 第二人称, were not run against a real model.
- Added scenes go to the end of story time; a bridge scene that belongs mid-story has to be moved in 脉络.
- Adopting a storyline proposal has no undo.
- The narration style is not remembered: a later "整理成页" does not follow it.
- Fountain, `.fdx` and print do not carry storyline names.
