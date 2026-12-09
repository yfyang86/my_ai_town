# Sprint 31 — Report: the game screen in English

## What shipped

- The rest of the client is wrapped and translated: HUD, menu, worldview and first-run guide, villager cards (profile, look, model, memory, log, chats), villager library and character maker, props (library, editor, placing, detail), reading, activity feed, avatar controls and chat, usage, limits holds and model-wait notices, records download, help and tips, weather panel, prompt tuning, recording controls, and the views of every game mode (battle royale, werewolf, swordholder, lighthouse, Frostlamp, story mode, fifth-edition rules, the stage). The English table now has 3271 entries.
- The game shell's HTML (`gameShell.html`, `shell/plain.html`) is translated when inserted; `translateTree` accepts a fragment.
- The clock's time-of-day word is translated where it is shown; the avatar's stored marker likewise.
- Settings → Display has a 语言 · Language row, so the switch is reachable inside a game.

## Taken back out

- Shader source: about 40 GLSL snippets carry Chinese comments and were picked up by the wrapper; all unwrapped, and the hook string the tide ring looks for in the sea shader stays identical on both sides.
- Data: the default worldview; `拾取` / `取回` sent as intent verbs; the avatar marker `我` as stored; the four persona notes matched against host text; `坐下 / 躺下 / 牵手 / 依偎 / 拥抱` matched against roster verbs; the prompt-preview labels that mirror the server's template; prompt presets and persona word lists (not wrapped at all).
- Re-running the wrapper over files finished in sprint 30 wrapped their kept-as-data strings again (display settings, `试法：`, the full-width brackets, `万`); those files were restored. The wiki notes this.

## Verification

- `tests/i18n.test.mjs`: every wrapped string has an English line with the same blanks (3271 entries; existing tests still read Chinese).
- Browser, mock model, English: the default town's game screen, first-run guide, Worldview, Invite, Props, Reading, All activity, Enter avatar, Menu, Villagers, Settings, Help, Records — no looked-up-but-missing strings, no page errors. All Chinese still visible is world data (place, prop, action, book and author names, the town's name).
- Browser, Chinese: the same screen loads with the Chinese HUD and no errors; sprint 29's studio flow still passes in Chinese.
- Gates: `cargo fmt`, `clippy -D warnings`, `cargo test`, `pnpm build`, `typecheck`, `format:check`, `pnpm test`.

## Not verified

- Game-mode views (werewolf, swordholder, battle royale, Frostlamp, story mode) are translated and typecheck, but were not played through in English; their layouts were designed for short Chinese labels and may need trimming.
- Phone layout in English.
- Translations were produced in batches against one glossary and spot-checked on screen, not proofread line by line. Sentences assembled from fragments (prop effects, body status, invitations) are the likeliest to read awkwardly.

## Still Chinese

| Area | Notes |
| --- | --- |
| Built-in towns: place, prop, action, book names; villagers; prefab stories | Data files; needs a decision on translated data or a second set |
| What villagers think, say and write; event text; the kernel's prompts | The world itself runs in Chinese; only the Writers' Room follows the script's language |
| Town-service error and validation messages | Shown as received |
| Server text embedded in English sentences (an action name in "… failed", a need name in a prop effect) | Follows from the two rows above |
