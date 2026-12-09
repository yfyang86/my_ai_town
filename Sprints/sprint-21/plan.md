# Sprint 21 — Script and desk

First sprint of the 编剧室 epoch (`Sprints/screenwriting/plan.md`). Starts when that plan is approved.

## Goal

A writer can open the studio, write or import a screenplay, organise its scenes, and get a scene outline drafted from a premise. No scene is played yet — but the sprint ends with measured evidence of how a played scene behaves, so sprint 22 is designed on numbers.

## Scope

1. **Screenplay document** — types in `crates/protocol` (title, logline, premise, characters, locations, scenes with heading, synopsis, present, given circumstances, elements, direction, status), with a format version; validation with reasons, tolerant of what an import or a model draft gets slightly wrong.
2. **Storage and routes** — `screenplays/<id>/screenplay.json` in the user data directory, read and written in one module of `crates/manager`; routes to list, read, save, delete; saves are atomic and keep the previous file.
3. **Fountain** — import and export; a round trip of a script keeps every element.
4. **Studio page** (`studio.html`) in the game's style:
   - navigator: scenes as list and as board cards (drag to reorder), characters, locations;
   - editor: element types with Enter/Tab flow, Chinese and English scene headings recognised, character names completed from the cast;
   - a link from the launcher next to 故事模式.
5. **Binding** — a screenplay chooses a map; each location is matched to a locale (flagged when not found); each character is a resident template (new or from the library), persona generated with the existing character prompt.
6. **Outline draft** — premise or pasted story → scene list with headings, synopses and who is present, through the existing story prompt machinery (`tuning.rs`), reviewed before it replaces anything. A storyline script can be imported as an outline.
7. **Spike: a scene on a temporary world** (scratch scripts, not product code) — a three-person and a five-person scene with given circumstances, improvised with a real model on the default map:
   - does everyone take part, does the talk stay on the scene, does it end;
   - wall-clock time, model calls and cost per scene;
   - how long moving in the cast takes.

## Acceptance

- Protocol test: a screenplay sample round-trips; a broken one is refused with the reason.
- Manager test: save, list, read, delete over HTTP; a failed save leaves the previous file.
- Script test: Fountain → screenplay → Fountain is unchanged for a sample with every element type, in Chinese and in English.
- Browser (mock model): write a two-scene script by keyboard only, reorder on the board, export, re-import.
- Real model: an outline drafted from the Gu Long text used in earlier sprints.
- The spike's numbers and a recommendation (ordinary conversation as is / with a stage manager; move in per take / prepared world per scene) in `report.md`.
- Full local gate; PR into `dev`.

## Not in this sprint

Playing scenes from the studio, takes, direction, harvest (sprints 22–24).
