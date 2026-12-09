# Sprint 32 — Report: the language villagers use

## What shipped

- **Villagers' language** is a setting of the world: 中文 (not set), English, 日本語, 한국어, Español, Français, Deutsch. It is offered in the opening guide's last step, the first-run worldview dialog and a prefab's setup page, defaulting to the interface language, and can be changed in the Worldview panel (which shows it when set). Saved in `world_settings.language`; absent when not set.
- When set, every system prompt a villager's model gets (life, conversation, notes, dream) starts and ends with a sentence naming the language, and each turn's user message ends with a one-line reminder (`agent::prompts::in_language`, `remind_language`). The text says names, action verbs and ids are data to be copied as given.
- `set_worldview` takes an optional `language` (`zh` clears it, omitted keeps it); the prefab plan's worldview step takes the same. A code outside the list is refused.
- The runtime's language is not in the agent's checkpoint, so a rolled-back save, a reset and startup each hand it over again from the settings.

## What the real model did (deepseek-flash, default town, two villagers, one in-game day each run)

1. One line appended to the shared background (mid-prompt, after the persona): ignored. Thoughts and speech Chinese, a single English reply.
2. A sentence at the start and the end of each system prompt: thoughts in English, conversations still Chinese — the model answers in the language of the last thing it read.
3. Plus a reminder at the end of each turn's message: thoughts and a six-line conversation all in English; place, book and villager names kept as given (`最后一班慢船`, `榛`); eating, drinking, reading and walking still succeeded, so verbs and ids were not translated.

Run 3 is what shipped. 186 calls, about 2.0M tokens across the three runs.

## Verification

- `crates/host/tests/world_settings.rs`: over the real socket — an unknown code is refused, `en` is saved and reported, a save without the field keeps it, `zh` removes it from the save. `agent::prompts`: no language returns the prompt unchanged.
- Browser, mock model: English interface → the guide's picker shows English, the save holds `"language":"en"`, the Worldview panel shows it and offers it for editing; Chinese interface → 中文 and no field. No missing strings, no page errors.
- Gates: `cargo fmt`, `clippy -D warnings`, `cargo test`, `pnpm build`, `typecheck`, `format:check`, `pnpm test`.

## Not verified

- Languages other than English: the same instruction with another name, not run.
- A prefab (werewolf, story mode…) in English: the setup page sends the language and the host stores it, but no game was played; scripts, roles and narrator text are Chinese and the narrator's own calls carry no language instruction.
- Longer than one day: notes, dreams and memory summaries get the instruction, but the run did not reach a dream, and folded summaries are produced by the program in Chinese.
- Changing the language of a world that has already run: earlier Chinese conversation stays in context and may pull the model back.

## Still Chinese in an English world

World data (places, props, actions, books, villager names and personas), the event log, the default worldview text, and what the town service says.
