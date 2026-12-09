# Sprint 26 — Threads: report

## Shipped

- **脉络** (bar button), three parts:
  - **Timeline**: characters down, scenes across. Each cell shows present, present and hiding something, events learned in that scene, and how many events the character already knows on entering. A scene number goes to that scene.
  - **Key events**: one line each, the scene it happens in, and who learns it in which scene. A new event defaults to the scene's cast learning it there. 对不上的地方 lists a character who learns an event before it happens or in a scene they are not in, and events nobody knows.
  - **Graph**: characters on a circle sized by scenes, edges weighted by scenes shared; events in the middle, solid line for learned on the spot, dashed for learned later. Clicking a node dims everything not connected to it.
- **让模型从大纲里找**: one model call proposes up to 12 events from the outline; each is kept or dropped by the writer.
- **On stage**: events a character learned in earlier scenes are added to what they know (`已经知道的事：…`) in the inspector's default and in the take's opening plan.
- Saving removes references to deleted scenes and characters from events.

## Checks

- `cargo fmt`, `clippy -D warnings`, `cargo test --workspace`: pass. The manager's screenplay test now round-trips an event, refuses a learn that names a missing character, and gets 400 from `/events` when no scene has a synopsis.
- `pnpm build`, `typecheck`, `format:check`: clean. `pnpm test`: all pass except `readonly.test.mjs` (cannot pass as root, as before). New: `threads.test.mjs` (timeline, problems, graph, pruning, known events into the stage plan).
- Browser: timeline, manual event, problems after moving an event later than its knowers, graph focus, save and reload; 390 px wide has no horizontal page scroll. No page errors.

## With a real model (deepseek-flash)

The ten-scene, twelve-character Gu Long outline:

- 12 proposals, all with valid scenes and character names; 11 kept. Examples: 「南宫玉查出巨款转出，韩浪称有总盟主手令。」 (scene 7, four knowers), 「韩浪瞒着手令只是传音口述、并无纸。」 (scene 7, 韩浪 only).
- Scene 9's default knowledge for 金碎心 then listed five earlier events.
- The call took about 3 minutes and 25–27 k tokens, nearly all of it the model's own reasoning over 1.5 k of prompt. The first run overran the page's 120 s wait; the wait is now 300 s. Telling the model not to deliberate over who knows what did not shorten it.

## Not done

- No take was run with the new knowledge lines against a real model; the plan text is covered by the test and seen in the inspector.
- Proposals come only from the outline, not from written pages or takes.
- The graph layout is fixed (circle and columns); with many events the lines cross heavily and the focus click is the way to read it.
