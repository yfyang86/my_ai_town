# Sprint 28 — Supa: change how the story is told

Requested after sprint 27: a feature `Supa` that polishes a script or refactors it to another way of telling, for storylines (interweaving, parallel — Snatch; Lock, Stock and Two Smoking Barrels) and narration (first person, second person).

## Decisions

- Two things can be changed, each either polished (same telling, tightened) or refactored to a named style:
  - **Storylines**, on the outline: interweave, parallel, reverse, frame, multiple viewpoints, linear.
  - **Narration**, on a scene's written pages: first-person voice-over, second person, observer, unreliable narrator, no narration.
- The model proposes; the writer sees old against new and adopts all, part or nothing.
- A narration rewrite may not touch spoken lines. The page counts how many survived.
- Reordering scenes keeps the old order as story time, so the 脉络 view and what characters know stay right.
- Scenes get an optional storyline name (`line`).

## Work

1. `line` on scenes; prompts, style texts and reply tidying in `agent/src/supa.rs`; host call and route.
2. Shared preview and apply logic with tests.
3. Supa view in the studio; storyline label in the scene list and inspector.

## Out of scope

Rewriting dialogue into another person; remembering the narration style for later page drafts; narration at outline level; undo for storyline adoption.
