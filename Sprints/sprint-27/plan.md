# Sprint 27 — Time bar on the relationship graph

Requested after sprint 26: a time bar on the graph that (1) shows what happened within a selected range and (2) replays in natural time, arranged order (the cut, montage) or dreaming order (Memento, Mulholland Drive).

## Decisions

- **Natural time** needs data the script did not have: `chronology`, the scenes in story order, arranged by the writer. Unset means the script is told in order.
- **Arranged order** is the script's own scene order.
- **Dreaming order** is a third order the writer arranges (`dream`), with starting points: reversed, braided from both ends, shuffled. It is for playback only and never changes the script.
- What a character already knows follows story time, not script order.

## Work

1. Format and validation for `chronology` and `dream`.
2. Shared logic: the three orders, moving a scene, presets, graph over a range, what happened in a range.
3. View: order tabs, scene strip and sliders for the range, replay, arranging, the list of what happened.

## Out of scope

Clock times or dates on scenes; animation between steps; replaying takes along the bar.
