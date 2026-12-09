# Sprint 32 — The language villagers use

Requested: a "Language" option for a newly created world — the system prompt names the language, and the model is expected to follow it.

## Decisions

- **A world setting, chosen when the world is new.** It sits next to the worldview (`WorldSettings.language`, a code from a fixed list) and is saved with it; the opening guide, the first-run dialog and a prefab's setup page all offer it, and the Worldview panel can change it later. A new world defaults to the interface language.
- **Not chosen means Chinese and nothing changes**: no field in the save, none on the wire, and every prompt byte-identical to before.
- **Only the villagers' own words change.** The rules, the briefing, observations, place and prop names and action verbs stay Chinese; the instruction says to copy names, verbs and ids exactly, because they go back to tools as data.
- **Where the instruction goes is decided by what a real model does**, not by where it is tidy to put it.
- Old saves need no migration: the field is optional and absent.

## Work

1. Host and protocol: the setting, its validation, `set_worldview` and the prefab's worldview step carry it, the settings view reports it.
2. Agent: the instruction in the villagers' prompts.
3. Pages: one picker shared by the three new-world paths and the Worldview panel.
4. Real model: an English world with two villagers; read what they think and say.

## Out of scope

Translating world data (built-in towns, villagers, props, books), kernel event text, the narrator and game-mode text, the default worldview.
