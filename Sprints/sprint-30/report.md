# Sprint 30 — Report: interface language, English | Chinese

## What shipped

- **Language layer** (`frontend/town-shared/src/i18n.ts`): `$t('…')` and `` $t`… ${x} …` `` look Chinese source text up in the English table; a miss shows the Chinese. The language is chosen once per page load — the saved choice, else the browser language (Chinese for `zh*`, English otherwise) — and the 中文 / English box (home page top right, Writers' Room library top right) saves and reloads. Text written in `.html` files and in `innerHTML` templates is translated by the same table; three CSS-generated labels switch on `<html lang>`.
- **English table** (`town-shared/src/i18n/en.ts`): 1,269 entries, one glossary. Covered: home page, town builder, story editor, settings (models, limits, display, sound, prompts, trace), model connection and the built-in model rows, and the whole Writers' Room — desk, inspector, stage, harvest, threads, Supa, drafts, report, export. The drafts feature keeps its rule in English: Drafts, Keep a draft, Go back to this draft, Start a copy, Undo.
- **Model output follows the script, not the interface.** When a script is not written in Chinese, the five studio model calls (outline, ask a character, turn into pages, key events, Supa) get one extra line asking for the script's own language, and a take adds a line to the director's note. A Chinese script's prompts are unchanged byte for byte.
- **A bug English exposed**: a character blurb longer than 80 characters made the stage refuse the cast and the take ended at once as "the world disconnected". The blurb is now clipped when casting (`clip` in `screenplay/stage.ts`).
- Large numbers on the limits page use k / M in English instead of 万.

## Things taken back out of translation

Stored or parsed text must stay as it is: the saved display settings (`标准 / 较大`, `系统 / 减少`), the `试法：` marker on a take's note, the full-width brackets that carry a parenthetical into a line, Fountain keywords, a regex replacement on server text, and `placeGroups.ts` (imported by the build service, so it stays import-free; its names are translated where they are shown).

## Verification

- `tests/i18n.test.mjs`: every wrapped string in `town-shared/src` and `town-2d/src` has an English line with the same blanks; outside a browser `$t` returns the Chinese with values filled in. Existing tests still read Chinese.
- Browser, mock model, English: home page, settings tabs, Writers' Room library, desk, a scene, Supa, Threads, Report, Drafts — the list of looked-up-but-missing strings is empty and no page errors; switching back with the box returns the page to Chinese.
- Browser, real model (`deepseek-flash`), English interface and an English premise: outline in 53 s (three scenes, English synopses, wants, obstacles); a six-line improvised take in 17 s with dialogue, bracketed action and private thoughts in English; "turn into pages" in 23 s, English action and dialogue. 21 calls, about 93k tokens in all.
- Gates: `cargo fmt`, `clippy -D warnings`, `cargo test --workspace`, `pnpm build`, `typecheck`, `format:check`, `pnpm test`.

## Not translated yet

| Area | Size | Notes |
| --- | --- | --- |
| Game screen (`game.html`): HUD, panels, records, help, game-mode views | about 3,600 strings | Same mechanism; wrap and add lines |
| Built-in towns, villagers, props, prefab stories, map place names | data, about 5,600 strings | Needs a decision: translated data files or names kept as they are |
| World text from the kernel, prompts in `crates/` | about 3,700 strings | Villagers think and speak Chinese in towns; only the studio follows the script's language |
| Town-service error and validation messages | about 250 strings | Shown as received |
| README and player docs in English | — | README has one bilingual paragraph on language |

Other limits: town names and descriptions on the home page come from map data and stay Chinese; a model's own notes in the town builder are in the model's language; the default name of a new town or beat is written in the interface language at the time; mock-model replies are Chinese.
