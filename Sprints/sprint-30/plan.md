# Sprint 30 — Interface language: English | Chinese

Requested: i18n (English | Chinese) support for the international version.

## Decisions

- **Chinese stays the source text.** Code keeps its Chinese strings, wrapped in `$t`; English is one lookup table keyed by the Chinese. A string with no English shows the Chinese, so coverage can grow page by page without breaking anything.
- **One switch, fixed per page load.** The language is read once when a page loads (saved choice, else the browser language) and changing it reloads. No live re-rendering, so module-level constants and existing render code stay as they are.
- **Interface language ≠ content language.** The interface language never changes what is stored or what a model is asked. What the model writes follows the language the script itself is written in; a Chinese script's prompts stay byte-identical.
- **Scope of this sprint** (about 1,250 of roughly 5,000 interface strings): everything needed to arrive, connect a model and write — home page, town builder, story editor, settings and model connection, and the whole Writers' Room.

## Work

1. `town-shared/src/i18n.ts`: detection, `$t` (call and tagged template), `langSwitch`, `locale`, translation of text written in `.html` files and `innerHTML` templates, a list of misses for development.
2. Wrap the strings of the covered pages (mechanically, then review every string that is stored, compared or parsed and take those back out).
3. English table `town-shared/src/i18n/en.ts`, one glossary across the studio vocabulary; the drafts feature keeps its no-version-control-words rule in English too.
4. Model output in the script's language: studio model calls and rehearsals.
5. A test that every wrapped string has an English line with the same blanks.
6. Browser pass in English (no leftover interface Chinese on covered pages; switch back to Chinese), real-model pass with an English script.

## Out of scope (next phases)

The game screen (`game.html`: HUD, panels, game modes, records, help); built-in towns, villagers, props, prefab stories and music credits (data); text the kernel produces and the prompts in `crates/`; error messages from the town service; README in English; a third language.
