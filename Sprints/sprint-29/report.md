# Sprint 29 — Kept versions: report

## Shipped

- **Undo for Supa storylines**: adopting a proposal first keeps the script as it was, then shows 撤回 beside the result. 撤回 puts the script back — order, added scenes, line names, synopses and story time.
- **稿本** (bar button): the versions kept for this script, newest first, each with its name, time, scene count and whether it was kept automatically.
  - 留一稿 with a name of the writer's choosing.
  - 和现在差在哪: scenes added or removed, order changed, synopses, pages, set-up, line names, characters, key events, story time.
  - 回到这一稿: the current script is kept first, so going back can be reversed.
  - 照这一稿另写一份 / 照现在的另写一份: a new script titled "… · 另一稿", opened straight away; rehearsal records are copied, the original is untouched.
  - 丢掉.
- At most 60 versions per script; the oldest automatic ones go first.
- The page uses only the writer's words; nothing in the feature uses or exposes a version-control tool.

## How cast memory is handled

The studio keeps no memory for a character between takes. What each one knows on stage is computed from the script when a take starts, so it follows the version in force: after going back, a character no longer knows events that the undone change introduced, and a script written from a version computes its own from then on. Takes already recorded stay as they were, each with the set-up it was played with.

## Checks

- `cargo fmt`, `clippy -D warnings`, `cargo test --workspace`: pass. The manager test keeps a version, edits, goes back (content restored, the pre-return state kept automatically), writes another script from the version, and gets 404 for an unknown version.
- `pnpm build`, `typecheck`, `format:check`: clean. `pnpm test`: all pass except `readonly.test.mjs` (cannot pass as root). New `versions.test.mjs`.
- Browser, mock model, ten-scene script: adopt a storyline proposal (11 scenes, reordered) → 撤回 → the original ten in order, saved; 稿本 lists both automatic versions; a named version kept; difference listed; back to the adopted state and an edit afterwards saves; another script written from a version opens with ten scenes and the copied take. No page errors.

## Not done

- Not run against a real model: the feature makes no model call, and the adoption path it wraps was run in sprint 28.
- Narration rewrites keep their own in-page undo and do not add a version.
- Two scripts written from the same version cannot be merged back.
- Versions hold the script only; a discarded take is not brought back by going back.
