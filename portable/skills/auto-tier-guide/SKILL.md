---
name: auto-tier-guide
description: Use at the start of a task, and when a task gets stuck, to decide whether the current model and reasoning effort fit the work, and to tell the user which to switch to. Guidance only — it cannot switch models by itself.
---

# auto-tier guide

This is the portable half of auto-tier for agents that have no per-request model hook (Codex, Antigravity and others that read `SKILL.md`). It cannot change the model. It tells the user when a change is worth making.

## When the task starts

Judge the scope and amount of work, not the message length.

- **Lighter model, low effort**: a quick answer with no planning, a bug whose cause is visible, a clearly specified small feature, documents.
- **Default model, medium effort**: most work. Stay here when unsure.
- **Higher effort first**: work that is clearly harder than usual and costly if wrong. Raise effort before changing the model.
- **Strongest model**: large refactors, architecture design, deep research, or the user asks for it.

If the current setting is clearly off, say so in one line before starting, with how to switch in this tool (below). Do not switch for small differences: a model change mid-conversation rereads the whole conversation.

## When it is stuck

In this order, one step at a time:

1. Build a way to check the result yourself (a test, a build or a script), then fix and verify with it.
2. If it still fails, suggest one step higher effort.
3. Only then suggest one step higher model, starting at medium effort.

## How to switch

- **Codex**: `/model` in the session picks model and reasoning effort. For repeat use, keep profiles in `~/.codex/config.toml` (for example `[profiles.deep]` with `model_reasoning_effort = "high"`) and start with `codex --profile deep`.
- **Antigravity**: pick the model in the agent panel's model menu.
- **Claude Code**: install the auto-tier plugin instead; it switches per request on its own.
