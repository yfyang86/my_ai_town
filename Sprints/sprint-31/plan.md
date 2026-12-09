# Sprint 31 — The game screen in English

Requested: translate the game screen next (after sprint 30's language layer, home page and Writers' Room).

## Decisions

- Same mechanism as sprint 30: wrap in `$t`, add English lines; nothing new in the language layer except translating the game shell's HTML fragments when they are inserted.
- **Everything the client itself says is translated.** What the world says stays as the world wrote it: place, prop, action, book and villager names, event text, thoughts, speech, and server messages are data and are shown as received.
- **Text that leaves the page as data is not translated**: the default worldview, intent verbs sent with an action, the avatar's stored marker, the persona notes matched against server text, pose names matched against roster verbs, prompt presets and the persona word lists (they become model input).
- Preset lines the player's avatar can say are translated: the player has to be able to read their own buttons, and the other side is a model.

## Work

1. Wrap the rest of `town-shared/src` and `town-2d/src` (about 2,000 strings); take shader source and data back out.
2. English lines, same glossary extended with game terms.
3. `gameShell.html` and `shell/plain.html` translated on insertion; the clock's time-of-day word translated where shown; a language row in Settings → Display so the switch is reachable in game.
4. Browser pass over the game screen in both languages.

## Out of scope

Built-in towns, villagers, props and prefab stories (data); kernel text and prompts; town-service messages.
