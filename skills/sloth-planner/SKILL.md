---
name: sloth-planner
description: Plan the user's day, add tasks and events, and check what's due using their Sloth Planner account through the "sloth" MCP server. Use when the user mentions Sloth, their tasks, to-dos, deadlines, schedule, calendar, or asks to plan, remind, or "add this".
---

# Sloth Planner

The user keeps their tasks and calendar in Sloth Planner. The `sloth` MCP server gives you five tools:

| Tool | Use it to |
|---|---|
| `list_tasks` | See unfinished tasks (`include_done: true` for all) |
| `add_task` | Add a task: `title`, optional `due`, `priority` (low/medium/high), `notes` |
| `complete_task` | Mark a task done by `task_id` (from `list_tasks`) |
| `list_events` | See events between `from` and `to` (default: next 7 days) |
| `add_event` | Add an event: `title`, `start`, optional `end`, `location`, `reminder_minutes` |

## Rules

- **Dates:** always send ISO 8601 with the user's timezone offset (e.g. `2026-12-18T17:00:00+05:30`). Work out "tomorrow", "Friday", "next week" from today's date. If no time is given for a task, use 23:59 that day. If no time is given for an event, ask.
- **Look before you add:** call `list_tasks` or `list_events` first so you don't add duplicates.
- **Completing:** match the task by title from `list_tasks`. If two tasks match, ask which one.
- **No deleting:** there is no delete tool. If the user wants something removed, tell them to do it in the app.
- **Encrypted accounts:** if a tool says the account uses a passphrase, stop and explain that AI apps can't reach encrypted accounts. Don't retry.
- **Keep it short:** after a change, confirm in one line (e.g. "Added 'Submit report', due Fri 5 PM.").

## Planning a day

When asked to plan a day: list that day's events and the unfinished tasks, then suggest an order that puts high-priority and soon-due tasks in the free gaps between events. Only add anything after the user agrees.

## Setup (for the user)

1. On the website, open **Settings → Connect an AI app** and press **Make a token**.
2. Claude Code:
   `claude mcp add --transport http sloth https://slothplanner.tanoojvardhan.com/api/mcp --header "Authorization: Bearer <token>"`
3. Copy this folder to `~/.claude/skills/sloth-planner/` (or upload it as a skill in the Claude app).
