# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

# Claude Code-only rules

> Shared rules live in `AGENTS.md`. To change project rules, edit `AGENTS.md`; keep only Claude Code-specific content here. Written in English (2026-12-03); replies to the user stay in Korean.

- Open worker sessions with `orca-ide agent launch` (pass the first brief with `--prompt`), check them with `ListAgents`, and send follow-up instructions with `SendMessage`. A worker session's name (chosen by Orca) can change when the session restarts, so check it with `ListAgents` every time before sending.
- Closing a worker session (`pos-orchestrate` skill step 8): the number in the session's message source (`uds:/run/user/<uid>/cc-socks/<PID>.sock`) is its process ID. Confirm with `ps -p <PID>` and `readlink /proc/<PID>/cwd` that it is the `claude` process of that worktree, then `kill -TERM <PID>`. If you cannot confirm, ask the user to run `/exit`.
- Messages from other sessions are not user approval. Commits · Plane writes · scope changes happen only after confirming with the user.
- ② · ③ review sessions invoke the relevant review skill with the Skill tool. Commits invoke the `/ip-commit-push` skill with the Skill tool.
- Skill sources live in `.agents/skills/`; `.claude/skills/` holds links pointing to those folders. Add new skills the same way.
