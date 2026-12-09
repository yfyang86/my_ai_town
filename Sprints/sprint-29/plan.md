# Sprint 29 — Kept versions: undo for Supa storylines

Requested: undo for adopting a Supa storyline proposal, built on version management with the ability to fork — needed because model output cannot be reproduced — and without showing writers any version-control vocabulary or tool.

## Decisions

- A **version** is the whole screenplay at one moment, kept on disk next to it. Undo means going back to one; nothing is recomputed.
- Versions are kept by the writer (留一稿, with a name) and automatically before a model's large change (Supa storylines) and before going back, so every step can be reversed.
- **Forking** is "write another script from this version": a new screenplay that then goes its own way. Its rehearsal records are copied along.
- **Cast memory**: the studio stores none between takes; what a character knows is computed from the script (key events, story time, earlier synopses). It therefore follows the version in force, and a forked script computes its own.
- **Words on the page**: 稿本, 留一稿, 回到这一稿, 照这一稿另写一份, 撤回, 丢掉. No version-control terms; no version-control tool underneath.

## Work

1. Storage and routes: keep, list, read, go back, write another, discard; cap with automatic ones dropped first.
2. "What changed" between a version and now, in the writer's words.
3. 稿本 view; store support for keeping and going back; Supa keeps before adopting and offers 撤回.

## Out of scope

Merging two scripts back together; per-scene history; versions of takes; automatic versions on every save.
