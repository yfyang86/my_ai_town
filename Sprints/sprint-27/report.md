# Sprint 27 — Time bar: report

## Shipped

- **Time bar** above the relationship graph: the scenes laid out in the chosen order. Click a scene to see only it, Shift-click or drag the two sliders for a range. The graph keeps every node in place, fades people who are not on and events with nothing going on in the range, and counts shared scenes and knowledge only inside it. Below it, **what happened** in the range, scene by scene: the events, and who learned what there.
- **Three orders**: 故事时间 (what really happened first), 剧本次序 (the cut), 梦的次序 (a playback order of the writer's). In the first and third a selected scene can be moved earlier or later; the dream order also starts from 倒着放, 两头交错 or 打散. Both orders are saved in the script and can be cleared.
- **Replay**: steps through the order one scene every 1.8 s, growing the graph, marking the scene being played, its cast and the events happening or learned there. A selected range replays just that range.
- **Story time drives knowledge**: what a character already knows on entering a scene, and the "knew it before it happened" check, now go by story time. With no story order set nothing changes.

## Checks

- `cargo fmt`, `clippy -D warnings`, `cargo test --workspace`: pass; the manager test round-trips both orders and refuses one naming a missing scene.
- `pnpm build`, `typecheck`, `format:check`: clean. `pnpm test`: all pass except `readonly.test.mjs` (cannot pass as root). `threads.test.mjs` extended: graph over a range, the three orders, presets, what happened, knowledge under a reordered story time.
- Browser (mock home, ten-scene script with seven events): single scene and a five-scene range; dream default and reversed; scene 10 moved to the front of story time, saved, and scene 1's cast then knew its event; replay ran to the end and stopped; 390 px wide has no horizontal page scroll. No page errors.

## Not done

- No model is involved, so nothing was run against a real model.
- Scenes have an order, not clock times: the bar cannot show gaps or simultaneous scenes.
- Each replay step is a redraw, not an animation.
- Moving a scene is by buttons, one place at a time.
