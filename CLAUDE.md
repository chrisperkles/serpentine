@AGENTS.md

# For Claude Code

Everything above comes from [AGENTS.md](AGENTS.md), the instructions every agent shares. Change shared rules there, not
here. This file is not a symlink because Git on Windows often checks those out as plain text.

- Subagents run on Haiku (`model: "haiku"`), Sonnet only when Haiku clearly can't do the task.
- Visual reviews go to the `serpentine-reviewer` agent (`.claude/agents/`). It only looks, scores and says APPROVE or
  REJECT. Builder and approver are never the same agent.
- When Chris gives feedback on a route, record what he said and his reason in the brief's feedback log ("too dark at
  dusk: the road disappears").
- On Chris's Mac he rides at http://localhost:5199 (Chrome) and :5198 (the app). Never close, reload or navigate that tab,
  restart that server, or edit `server/` or `vite.config.ts` there without asking.
- `scripts/blender/` drives the open Blender through the Blender Lab MCP add-on on port 9876.
