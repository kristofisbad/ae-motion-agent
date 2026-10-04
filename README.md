# AE Motion Agent

Let any AI agent control Adobe After Effects safely.

AE Motion Agent is a local MCP server and After Effects panel. You describe
motion graphics to an MCP client such as Claude Code, Codex, or Gemini CLI.
The AI writes a structured plan, and this tool validates it and builds it in
After Effects as native, editable layers and keyframes. Each applied plan is
undone with a single Ctrl+Z.

**Status:** Stage 0 passed in real After Effects, including one-step undo.
Stage 1 (the typed AE engine, without AI) is next. No usable AI server or panel
has shipped yet. See [PLAN.md](PLAN.md) for scope and checkpoints.

## Planned features

- Inspect and explain compositions
- Create and animate text, shapes, and nulls from plain-language requests
- Edit existing comps: stagger, retime, recolor, reparent
- Self-check: render frames and fix obvious mistakes
- A curated template library for good-looking motion
- Full scenes from a prompt, then approximate recreation from a style frame

## Requirements (planned)

- Windows 11 and Adobe After Effects 2026
- Node.js 22+
- An MCP-capable AI client

Setup instructions will be added once Stage 1 exists.
