# Sprint 26 — Threads: timeline and knowledge graph

Added after the epoch at the user's request: a tool for the writer to follow characters and key events through the script.

## Goal

The writer can record the events that drive the story, see scene by scene who is on, who hides what and who knows which event by then, and spot where the knowledge does not add up. What a character knows carries onto the stage.

## Work

1. **Format**: `events` in the screenplay (`id`, `text`, `scene`, `learns: [{character, scene}]`), validated with the rest of the document.
2. **Shared logic** (`screenplay/threads.ts`): timeline grid, problems, graph layout, new event defaults, pruning on save.
3. **Stage**: events learned in earlier scenes join what a character knows when a scene is played.
4. **Model proposals**: one call reads the outline and proposes events; nothing enters the script until the writer keeps it.
5. **View** (脉络 in the bar): timeline, problems, event editor, graph.

## Out of scope

Events inferred from takes; dragging nodes in the graph; relations other than sharing scenes and knowing events.
