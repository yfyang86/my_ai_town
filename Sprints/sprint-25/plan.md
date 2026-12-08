# Sprint 25 — Reports, export, release

Last sprint of the 编剧室 epoch (`Sprints/screenwriting/plan.md`).

## Goal

The studio is usable from a story to a file another program opens: the writer can see where the script stands, knows what a run will cost before pressing 开拍, exports to Final Draft and to paper, and can do all of it on a phone. One short script goes through the whole path with a real model.

## Scope

1. Reports: per scene and per character, from the script and the takes (`screenplay/report.ts`, `studio/report.ts`).
2. Estimate beside 开拍.
3. Export: `.fdx`, print / PDF (`screenplay/export.ts`); one export menu.
4. Phone layout: one column at a time.
5. End-to-end with a real model: story → outline → takes → pages → report → `.fdx`.
6. Wiki, README, `AGENTS.md`; epoch closed; `dev` ready for `main`.

## Acceptance

- Script test: `.fdx` and print carry the script only; report counts.
- Browser: report, each export, phone panes without horizontal overflow.
- Real model: the path above on a three-scene script, numbers in the report.
