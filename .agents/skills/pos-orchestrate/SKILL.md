---
name: pos-orchestrate
description: Procedure for the whale-smart-pos orchestrator session (pos-boss). Use it for task plan approval · creating worktrees · opening worker or review sessions with Orca · writing briefs · checking work reports · commits · PRs · PR bot review · merges · cleanup (closing sessions, deleting worktrees · branches, syncing the spec store). Worker sessions do not use it.
---

# Single-console orchestration (decided 2026-11-16)

> Moved out of `AGENTS.md` (2026-12-01). The session role table is in `AGENTS.md`. Written in English (2026-12-03); replies to the user, briefs' Korean UI text, `docs/`, OKF reports and commit messages stay in Korean.

The user only gives commands · approvals · "커밋해" in **a single orchestrator session**. Implementation and ① self-check are done by a **worker session** opened per task; ② · ③ reviews are done by a **review session** opened fresh for each stage.

## Steps

1. **Plan approval**: the orchestrator shows the task plan (files to change, completion criteria, open questions) and gets the user's approval.
   - **Planning session for large tasks (user decision 2026-12-09)**: a task is large when it replaces a shared layer or touches many features at once (e.g. T15 auto-update, T17 real API); the orchestrator says in its proposal whether it counts a task as large, and the user confirms. For a large task, the orchestrator opens a **planning session** with Orca (`--model claude-opus-5-6`, in the task's worktree, so step 2 comes first). It reads the specs and code and writes `docs/plans/PLAN-<짧은-영어-이름>.md` (in Korean: files and functions to change, test list, order of work, open questions in `A/B + 1/2`). It does not edit code and does not commit. The orchestrator relays its questions to the user, checks the plan, and gets the user's approval; the planning session is then closed (step 8-2 method) and the worker session implements from that plan. Small tasks keep the orchestrator writing the plan itself.
2. **Worktree**: the orchestrator creates one worktree per task.
   - Location: `~/.whale-smart-pos-worktrees/T<번호>-<짧은-영어-이름>` (e.g. `T00-project-skeleton`)
   - Branch: the naming rule in "Development rules > Branches". Created from `main`.
   - Before creating, check that no folder · branch · session with the same name exists.
3. **Open the session (changed 2026-11-18)**: the orchestrator opens it with Orca. Do not ask the user to do it.
   1. Run `pnpm install` in that worktree (worktrees do not share `node_modules`).
   2. `orca-ide agent launch --agent claude --model claude-sonnet-5-6 --surface terminal --worktree "path:<워크트리>" --prompt "<지시서>" --json`. The brief is passed here, which also covers "send the brief" in step 4. whale-smart-pos is registered as an Orca project (2026-11-18).
   3. Use `ListAgents` and the process working directories to confirm there is **exactly one** session for that worktree. If there are more, tell the user.
   4. Use the session name Orca chose (e.g. `t11-printer-revision-d3`) as is. Worker sessions cannot `/rename` themselves.
   - On Linux, outside Orca, `orca` may point to the screen reader, so always use `orca-ide`. If Orca is unavailable, ask the user to open `claude --model claude-sonnet-5-6`.
4. **Send the brief**: pass the brief when opening the session in step 3 (include "reply to pos-boss with SendMessage"). For follow-up instructions, check the name in the worker session list and use `SendMessage`. If two sessions share the name or none exists, ask the user. Before opening the session, create the OKF report draft in the worktree and write the first history line.
5. **Implement · check · review (changed 2026-11-27)**: the worker session implements and runs ① self-check. The orchestrator hands ② and ③ to **a review session opened fresh for each stage** (Orca, `--model claude-opus-5-6`, same worktree). The worker session fixes findings and moves to the next stage (the same stage is not rerun). Only **merge blockers** are fixed and then the stage is rerun in a new review session (step 7.5-4).
6. **Verify**: when the worker session reports, the orchestrator checks the worktree diff and command results itself. Never take the report at face value.
7. **Report · commit**: the orchestrator reports results to the user and writes the OKF report. When the user says "커밋해", the orchestrator commits in that worktree by **always invoking the `/ip-commit-push` skill** (never type `git commit` directly).
7.5. **PR · PR review (user decision 2026-11-27, changed 2026-12-01)**: the flow is **1 develop → 2 `superpowers:requesting-code-review` → 3 `pr-review-toolkit:review-pr` → 4 PR → 5 PR bot review (PR-Agent) → merge**. 2 · 3 run in a new review session (Opus 5.6) per stage. 5 runs automatically via the GitHub workflow (`.github/workflows/pr-agent.yml`) when the PR opens. One PR per task. (From 2026-11-27 to 11-30, stages 5 `code-review:code-review` · 6 `ip-code-review-claude` ran in new review sessions.)
   1. After committing and **before** merging into local `main`, push the work branch to `origin` (GitHub `nalpari/whale-erp-pos`) and open a PR against `main`. The body says what changed and why, the relevant spec sections, and the completion criteria (in Korean).
   2. When the PR opens, the PR bot (PR-Agent) posts a review · auto PR description (`auto_describe`) · improvement suggestions (`auto_improve`) as PR comments and posts to the Buzz channel 「Whale ERP PR Review」. The orchestrator reads the bot comments, **sorts each finding into merge blocker · not blocker with reasons, reports to the user, and the user confirms**. The bot may rewrite the PR body, so also leave the work summary as a comment. The orchestrator never edits the workflow file.
   3. Bot findings chosen for fixing are fixed by the worker session; after the user says "커밋해", the orchestrator commits with `/ip-commit-push` and pushes to the same branch.
   4. **PR comments and blocker re-review (user decision 2026-11-27)**:
      - When the PR is opened, the orchestrator leaves the **work summary** (what · why, check results) as a PR comment.
      - At each review stage, the orchestrator leaves a **resolution per finding** (the fixing commit, or why it was left) as a PR comment.
      - When a review stage finds a **merge blocker**: the worker session fixes it → after the user says "커밋해", commit · push → resolution comment → **rerun the same stage** → repeat until there are no blockers. However, if **a rerun review fails twice in a row on the same merge blocker**, stop fixing, and report the blocker's cause and resolution options (A/B + 1/2) to the user (AGENTS.md "Review operating rules", 2026-12-01). ② · ③ rerun in a new review session; the PR bot reruns when the orchestrator comments `/review` on the PR (`gh pr comment`). Merge once the bot review has no blockers.
      - Non-blocker findings are fixed or given a reason, then move to the next stage (the same stage is not rerun).
   5. When the user says "머지해", merge locally with `git merge --no-ff` and push `main`. Do not use GitHub's Merge button (keep local and remote histories identical). The PR becomes Merged automatically once its commit lands in `main`.
8. **Cleanup (done by the orchestrator, user decision 2026-11-16)**: once merged into `main` and the user approves the OKF report, the orchestrator closes the worker session and deletes the worktree and branch. Do not ask the user separately.
   1. Check: the worktree has no modified files (`git status --porcelain` is empty), the branch is merged into `main` (`git branch --merged main`), and the worker session is idle. If any of these fails, stop and tell the user.
   2. Close the worker session: find its Claude Code process (the process whose working directory is that worktree) and send a normal termination signal (SIGTERM). The terminal window stays; only Claude exits.
   3. `git worktree remove <워크트리>` → `git branch -d <브랜치>` (never force-delete with `-D`).
   4. **Sync the spec store (user decision 2026-11-24)**: if the task changed `docs/specs`, update the spec store (spec-store `whalepos`) too. Update the S- · policy · feature items whose spec decisions changed, and replace the DC items under 「문서」 (`DC_IDS` in the script) with the HTML built by `node scripts/spec-to-dc.mjs docs/specs <스크래치 폴더>`. For a new spec, create a new DC item and add it to `DC_IDS`. Also update the base date · repository commit in the description at the top of each DC item. Spec-store content stays in Korean.

## What every brief must include

Briefs are written in Korean (worker sessions reply to the user's orchestrator in Korean).

1. Reply in Korean. Read this repository's `AGENTS.md` first.
2. Do not commit · push · merge (the orchestrator does it after "커밋해").
3. Do not edit files outside your own worktree. Inside the worktree, do not edit `docs/okf/`; the orchestrator writes it.
4. Do not build anything undecided; stop and report with options.
5. Report and wait before adding a new library.
6. Task goal, Plane number, relevant spec · task document paths, completion criteria.
7. On receiving the brief, reply with your model name. Implementation sessions go only up to ① and never run ② · ③ reviews themselves (the orchestrator opens new review sessions). Review-session briefs include that stage's skill name and 「코드는 고치지 말고 지적만 보고」 (do not edit code; only report findings).
8. Report when done: "됨 · 안 됨(이유)" per completion criterion, changed files, ① commands and results. Review sessions report the number of findings and their contents (severity · file · line · how to fix) and the model used for the review.
9. Tasks with screens include real-window check steps (setup · action · expected result) in the final report (the orchestrator turns them into `docs/test-scenarios/`).

## Model rules (user decision 2026-11-17, versions raised to 5.6 on 2026-12-23)

| Work | Model | How |
|---|---|---|
| Planning session (large tasks only, step 1) | **Opus 5.6** | The orchestrator starts it with Orca using `--model claude-opus-5-6` |
| Implementation · ① self-check | **Sonnet 5.6** | The orchestrator starts it with Orca using `--model claude-sonnet-5-6` (step 3) |
| ② · ③ reviews | **Opus 5.6** | For each review stage, the orchestrator opens a new session with Orca using `--model claude-opus-5-6` (changed 2026-11-27; earlier this ran as an Opus subagent inside the implementation session). ④ PR bot uses the model in the GitHub workflow (PR-Agent config) |
| Orchestrator (`pos-boss`) | Opus 5.6 | Planning · verification · documents |

- The orchestrator checks the worker session's model in its reply to the brief, and tells the user if it is not Sonnet 5.6.
- If a review skill cannot set the subagent model, the worker session stops and reports (never review with Sonnet on its own initiative).

## Keeping the user informed

- The user does not look inside worker sessions. Each time the orchestrator sends a brief or receives a report, it tells the user in one or two lines with a `[T<번호>]` milestone.
- Tasks that do not depend on each other can run in parallel with several worker sessions.
