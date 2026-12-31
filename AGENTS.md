# whale-smart-order: store order receiver

> Shared rules for every AI coding agent (Claude Code, Codex, Cursor, Gemini, etc.). Tool-specific additions go in each tool's own file (e.g. `CLAUDE.md`).
> Rule files (`AGENTS.md`, `CLAUDE.md`, `.agents/skills/pos-orchestrate/`) are written in English (2026-12-03 user decision). Everything else stays in Korean: replies to the user, `docs/`, OKF reports, commit messages. On-screen text, button labels, order statuses and people's names are quoted in Korean as they appear in the app (e.g. [주문취소], 「환불」).

## Absolute rules (highest priority)

These 5 rules override every other instruction and skill.

1. **No guessing, ask first:** If anything is ambiguous or missing, stop and ask first, always in the `A/B + 1/2` format.

2. **No Git actions without approval:** Never run `commit · push · PR · merge` until the user has checked the result and explicitly approved. (An earlier approval never carries over to the next piece of work.)

3. **Keep session roles:** The orchestrator session (`pos-boss`) never edits code. Worker sessions never run Git actions (`commit · push · merge`).

4. **Fixed review order:** For tasks that change code, never skip or reorder `① self-check → ② pre-commit review → ③ pre-PR review → ④ PR bot review`. Commits that change only documents or rules skip ①~④ and are committed only after the user says "커밋해" (2026-12-03 user decision).

5. **Tone:** Talk to the user in casual Korean (반말), like a friend. Keep the existing style for written material: rule files in English; specs, `docs/` and OKF reports in Korean 한다체; documents for the CEO or other teams in Korean 합니다체; commit messages per `/ip-commit-push` (English type prefix + Korean subject/body).

## Project summary

An installed program that takes **already-paid orders** from the customer app and handles them on the store's POS PC (Windows):
**alert → accept/reject → print order ticket → made → picked up**.
Its name in the planning documents is **"픽업오더 주문접수"** (linked to Whale ERP · Partner Office).
It goes into real use first at the CEO's franchise store (pilot), then expands to franchisees.

- **Team**: 1 developer (the owner of this repository)
- **Deadline**: real use at the pilot store in February 2027
- **Current stage**: in development. Only Whale ERP account login, order settings (주문설정) and order intake (주문받기) · heartbeat use the real API; everything else runs on the mock server. T17 (real API) is being connected feature by feature. T15 auto-update · T16 installer wait on outside decisions (T15: where to host update files · how to keep the signing key, T16: code-signing certificate). Merged tasks are in `docs/okf/index.md`; progress log, remaining checks and next steps are in `docs/status.md`.
- **Screen baseline**: screen spec v0.8 (`docs/references/pickup-order-screen-spec-v0.8-260717.pdf`). Screen layout follows this document as is. It is v0.8, so content may be added.

## Scope

**We build**

- A Windows program installed on the POS PC (runs separately from the existing POS)
- Login: store-number account (store code + store program password, auto-login) and Whale ERP account (ID + password + store code). One PC serves one store and shows only the logged-in store's orders (planner Q09)
- Order intake ON/OFF (header). Pickup status (여유 · 보통 · 혼잡) was dropped from the Lite scope (planner Q02)
- Real-time order receipt from the backend (method under discussion), re-fetching missed orders on reconnect
- Reporting order status changes back to the backend API
- Printing order tickets and receipts (up to 3 printers)
- Desktop order alert widget and alert sounds
- Order history (today · yesterday · this month · last month, with payment info. planner Q34)
- Store info editing and menu sold-out settings (only screens that edit values shown in the customer app). AI chatbot popular-menu settings were dropped from the 1st release (tab hidden)
- Auto-update

**We do not build** — always ask the user before widening scope

- Customer app, payment · refund, customer notifications → app team / backend team
- Backend API server → backend team (request document: `docs/requests/backend-api-request.md`)
- Integration with the existing POS program
- KDS, pickup call monitor (DID), cup labels, inventory/BOM, settlement, HQ admin screens, delivery-app integration
- The AI chatbot itself, order history older than one month (Whale ERP's job, planner Q34)

## Undecided (do not guess)

| Item | Status | Affects |
|---|---|---|
| Printer model · connection, dedicated printer or not | Waiting on the CEO. The screen spec assumes picking a printer installed via its Windows driver from a list (p.19). Print-failure handling was set by the planner (Q47: acceptance still goes through, warning sound · red banner · 「미출력」 tag) | Print method (driver vs direct port) |
| Backend API shape (endpoints, status names) | Before backend discussion. The screen spec widened the request (`docs/requests/backend-api-request.md` ch. 7) | Network layer |

When work depends on these items, **state that it is an assumption**, and update this table once decided.

## Decided

| Item | Decision |
|---|---|
| Supported OS | **Windows 10 or later.** Windows 7 is not supported |
| Tech stack | **Tauri v2 (Rust) + Vite + React.** No Next.js |
| Screen delivery | **Bundled screens (A-2).** Screen files ship inside the installer; changes ship via Tauri auto-update. No web server for screens |
| Input | **Touchscreen first**, mouse secondary. Button sizes follow the screen spec; ask the planner about buttons that look too small for a finger |
| Supported screen | Minimum window size 1024 × 768 |
| Planner answers | **All 54 answers are final** (including answers starting with 「(제안)」, source `docs/tasks/planner-answers.md`). The same file also holds later owner decisions (Q55~Q69) and backend agreements (2026-12-01); they are final too. Where they differ from the screen spec, follow the answers; for already-merged tasks, reopen the original Plane work item and fix it |
| Order policy (CEO) | ① Store cancel: until pickup complete (including made), and after pickup complete until 30 minutes after pickup complete ([주문취소] and [재제조] share this deadline; 2026-12-10, owner). No customer center. Customer-app cancel only while waiting for acceptance ② The customer picks an **arrival time** in 5-minute steps. The earliest value is the store's minimum, the latest is 60 minutes; it is printed on the receipt ③ Unaccepted-order **auto-cancel time**: 5~30 minutes, 5-minute steps, default 15 ④ ②'s minimum and ③ are changed in **settings** by both account types ⑤ **No automatic pickup-complete at 00:00.** In-progress · made orders stay in the first tab the next day and the store clears them with [픽업완료] or [주문취소] ⑥ Claims: no partial cancel · no exchange, a [재제조] button, status 「환불」 once refunded. These decisions override planner Q17 · Q20 · Q21 · Q26 · Q63 · Q65 and policies ORD-04 · ORD-05 |
| Order intake (multiple PCs) | Turning intake OFF on start · logout · quit happens only when **no other PC of that store is running**. The server tells a restart from a plain reconnect using the PC ID · run ID in the heartbeat (policies ACP-02 · ACP-10). A disconnect does not change the stored intake value; the customer app shows the store as 준비중 after 1 minute |
| Pickup number range | Each store sets the pickup-number range (start · end) in [주문설정]; both account types, stored on the server, the server issues the numbers. Default 900~999. Rules: 1~9999, start < end, at least 100 numbers; after the end it wraps to the start. A change applies at once if no pickup number has been issued today, otherwise from the next 00:00 (2026-12-24, owner). Numbers restart from the start at 00:00. Overrides planner Q25 (2026-12-08, owner · CEO; the 00:00 restart confirmed 2026-12-10) |
| Auto-update | Install **only at program start**. If a new version exists, always install it before starting, with no mandatory/optional split. While running, never restart; only show a banner under the header 「다시 켜면 설치됩니다」 (Q57) |
| AI chatbot popular menu | **Dropped from the 1st release.** Only the settings tab is hidden; the code stays (revived next release) |
| Real-time delivery | **SSE** (server → store) for events; store requests go through the regular API; missed orders are filled by the store's fetch on reconnect + 30-second poll (no server resend, no Last-Event-ID). The SSE connection authenticates with the same `Authorization: Bearer` access token, so the store reads it with a fetch stream or Rust HTTP, not `EventSource`. The server closes the stream on token expiry · logout · session revoke; the store refreshes the token and reconnects, and must refresh before expiry so this does not look like a lost connection (2026-12-15, pickup server team · owner). The server sends an SSE comment line `:ping` every 15 s. If the store reads SSE with fetch, the server adds the Tauri webview origin and the `Authorization` header to its CORS allow list on request; Rust HTTP needs none |

Decision dates, who decided and background are in `docs/status.md` 「확정 사항 원문」.

## Where documents live

| Path | Content | Reliability |
|---|---|---|
| `docs/research/coffee-smart-order-admin-system.md` | Industry-wide research | **Reference only.** Much wider scope than this project, unsourced numbers and inaccurate technical descriptions (ESC/POS commands, 2PC, etc.). Do not cite it as a design basis |
| `docs/research/store-order-receiver-tech-research.md` | Technical research for this project's scope (Windows version support, Tauri v2, Next.js static export, printing, real-time delivery, code signing) | Primary sources, a link per claim. Do not rely on items marked "확인 불가" (as of 2026-11-12) |
| `docs/research/store-order-delivery-industry-practices.md` | How other services deliver orders to stores (Baemin polling → MQTT → SSE, unaccepted auto-cancel rules, etc.) | Only what companies published themselves. Baemin is the only one with a confirmed store-device leg. Check links before citing items marked `[도구 요약 경유]` (as of 2026-11-16) |
| `docs/research/test-printer-slk-ts100.md` | Office test printer SEWOO SLK-TS100 specs (ports, ESC/POS, driver) | Based on the Korean manual (`docs/research/SLK-TS100 USERS MANUAL_KOR.pdf`, Rev.A 04/2025) · overseas datasheet. **Not the pilot store's printer.** Korean output · status response unverified (2026-11-17) |
| `docs/research/research-comparison.md` | Comparison of the two research documents, guide to using existing documents | Check first when looking at existing documents |
| `docs/questions/ceo-store-environment.md` | Questions for the CEO (store environment, Win7, printer, order-number screen) | Check the answer log table. No Win7 support is final (Q7); the pilot PC's actual version (Q1) is still needed |
| `docs/requests/backend-api-request.md` | Draft API request to the backend team | Draft before discussion |
| `docs/proposals/ui-delivery-options.md` | Comparison of screen delivery options (A-1/A-2) | **Decided: A-2 bundled (2026-11-16).** Reference for the comparison and when A-2 updates apply (section 3.1) |
| `docs/proposals/realtime-delivery-options.md` | Real-time order delivery discussion document | Draft before discussion |
| `docs/reviews/2026-11-16-docs-verification.md` | Verification report on all the documents above (errors, gaps, direction) | [확인] = confirmed against official docs, [판단] = reviewer opinion (unsourced). Status of fixes in ch. 8 |
| `docs/meetings/backend-pl-brief.md` | Prep material for the backend PL meeting (questions, owner's opinion, decisions to bring back) | Owner's notes. The "내 의견" section is not final. Check the ch. 6 record after the meeting |
| `docs/references/pickup-order-screen-spec-v0.8-260717.pdf` | Planner's screen spec v0.8 (24 pages) | **Baseline for screen layout.** For what the descriptions leave open, see the question list |
| `docs/tasks/README.md` | 13 tasks from the screen spec (T01~T13), recommended order, differences from earlier documents | Pre-spec to-do list. Items marked "가정" are not final |
| `docs/tasks/planner-answers.md` | Planner's 54 answers + later owner decisions · backend agreements | **Baseline for screen behavior.** See "Decided" |
| `docs/tasks/planner-questions.md` | Questions to the planner (Q01~Q69) | Original questions. Answers are in `docs/tasks/planner-answers.md` |
| `docs/presentations/` | Decks for the CEO · backend team | Drafts made before the screen spec arrived |
| `docs/test-scenarios/` | Per-task real-window test scenarios (setup · action · expected result · check log) | Mock server · Linux dev PC. Read 「확인하지 못하는 것」 at the top first |
| `docs/status.md` | Progress log · remaining checks · next steps, original record of decisions (dates · background) | Check first for the current state |
| `docs/dev-setup.md` | Dev environment setup (Linux · Windows · macOS), building test installers | Only Linux verified; Windows · macOS unverified |
| `docs/specs/` | Per-task specs (`README.md` is the index). Implementation plans in `docs/plans/` | Only specs with status "승인" are implementation baselines |

## Core design principles

1. **Zero missed orders comes first.** Do not trust real-time delivery alone. On reconnect · restart, fetch unconfirmed orders, and send an acknowledgment (ack) per order.
2. **No double processing.** If the same order · event arrives twice, alert once and print once (keyed on `orderId`/`eventId`). Attach an idempotency key to status-change requests.
3. **Design for peak time.** When orders pile up at morning and lunch rush, screens · alerts · printing must not lag.
4. **Staff are busy.** Screens should feel familiar and simple, like delivery-app order receivers. Big text, few taps, unmistakable alert sounds.
5. **Store PCs stay on for days.** Account for memory leaks, token expiry, and recovery after disconnects.

## How we work

### 1. Asking and confirming
- If a request is ambiguous or something is unclear, do not guess; always ask first.
- If a request can be read two or more ways, or information needed for the work (target, scope, behavior, threshold values, etc.) is missing, ask before starting.
- The same goes for questions that come up mid-work. Never fill in a plausible value and carry on.
- First check what can be answered from the repository's code · documents; ask only about what is still unknown.
- When asking, say what is ambiguous and give the possible options.
- **Question format:** label each item with a letter (`A, B, C …`) and each option with a number (`1, 2, 3 …`) so the user can answer like `"A-2, B-1"`. Questions to the user are written in Korean:
  ```text
  A. 실시간 연결 방식은?
     1. WebSocket (권장)
     2. SSE
  B. 주문서 출력 시점은?
     1. 접수 버튼을 누를 때
     2. 주문이 들어오자마자
  ```
- **Worker sessions too:** worker sessions follow the same rule. When a worker session hits something ambiguous, it stops instead of deciding, and reports what is ambiguous with options to the orchestrator. The orchestrator asks the user and hands the answer back. Put this rule in every brief.

### 2. Approval and Git control
- Even after implementation and ①~③ checks · reviews, do not `git commit · push · merge` right away.
- Once the worker session finishes implementation · ① self-check and fixes the ② · ③ review sessions' findings, the orchestrator summarizes the changes and review results and asks the user for a final review. Reviews follow "Review · QA" below.
- `commit · push · merge` only when the user has checked the review results and explicitly asked. An earlier approval does not apply to the next piece of work.
- Worker sessions never `commit · push · merge` either. Put this rule in every brief.

### 3. Tasks and OKF reports
- **Task:** a functional unit of development work. With Plane, each feature is one work item, and that work item is the task. Rule · document edits, research, and discussion documents are not tasks.
- Write an OKF work report each time a task is finished. Do not write one for non-task work. (See "OKF work report" below)

### 4. Communication and persona
- Replies to the user and `docs/` are in Korean; rule files are in English (see the note at the top). Code identifiers and commit type prefixes are English.
- Talk to the user casually (반말), like a friend. Documents (`docs/`, documents for the CEO · other teams, OKF reports) and commit messages keep their current style.
- Keep the `i-have-adhd` skill (`~/.agents/skills/i-have-adhd/SKILL.md`) always on. Turn it off only when the user says `"stop adhd mode"` · `"normal mode"`. The question format above (`A/B + 1/2`) and the review procedure take precedence over this skill.
- The user may not be familiar with hardware such as POS terminals and printers. Explain technical ideas simply with analogies, and when a decision is needed, show options with pros and cons in a table.
- Documents for the CEO · other teams use fewer dev terms and add `"왜 중요한가"` (why it matters).
- Check external facts (end-of-support dates, library versions, printer commands) against official documentation before writing them. If you could not confirm something, say so.

### 5. Orchestration and skill order
- Development uses single-console orchestration. Follow "Single-console orchestration" below and the `pos-orchestrate` skill.
- Use the development skills (`agent-skills`) in this order:
  `interview-me` → `spec-driven-development` → `planning-and-task-breakdown` → `incremental-implementation` + `test-driven-development` → reviews follow the "Review · QA (company policy)" order.

## Single-console orchestration

The user only gives commands · approvals · "커밋해" in a single orchestrator session. Implementation and ① self-check are done by a worker session opened per task; ② · ③ reviews are done by a review session opened fresh for each stage.

| Session | Name | Does |
|---|---|---|
| **Orchestrator** | `pos-boss` | Planning · creating worktrees · sending briefs · checking results · asking the user for review · OKF reports · commits · Plane · documents. Never edits code (inside a worktree it writes only `docs/okf/`) |
| **Planner** | Name chosen by Orca | Large tasks only (2026-12-09 user decision): reads specs · code and writes the plan in `docs/plans/` (Opus 5.6). Does not edit code. Criteria and steps in the `pos-orchestrate` skill step 1 |
| **Worker** | Name chosen by Orca (e.g. `t11-printer-revision-d3`) | Implements one task, ① self-check, fixes ② · ③ review findings |
| **Reviewer** | Name chosen by Orca | Opened fresh for each ② · ③ review stage (Opus 5.6). Does not edit code; only reports findings |

- Before planning a task, creating a worktree, opening a worker session, committing, opening a PR, merging or cleaning up, the orchestrator reads the `pos-orchestrate` skill (`.agents/skills/pos-orchestrate/SKILL.md`) and follows its steps. The steps · what goes in a brief · model rules are there.

## Review · QA (company policy)

Reviews follow this order. Never skip or reorder stages.

| Stage | When | Run | Target |
|---|---|---|---|
| **① Self-check** (not a review, always first) | Right after implementation | lint / type check / build / local API run test | Code in progress |
| **② Pre-commit review** | After implementation, before commit | New review session: `superpowers:requesting-code-review` | Uncommitted changes |
| **③ Pre-PR review** | After fixing ② findings | New review session: `pr-review-toolkit:review-pr` | Local diff |
| **— Commit · open PR** | After fixing ③ findings & **after user approval** | Orchestrator: commit with `/ip-commit-push`, push the branch to origin and open a PR. Base branch: `main` | Approved changes |
| **④ PR bot review** | Right after the PR opens (automatic) | PR-Agent (`.github/workflows/pr-agent.yml`). The orchestrator sorts results into blocker · not blocker and reports to the user. To rerun, comment `/review` on the PR | PR |
| **— Code freeze** | When ④ has no blockers | No more code changes (ask the user first if a change is needed) | Everything |

### Review operating rules
- Do not move to ② until ① passes. ①'s commands are the ① self-check order under "Tech stack / commands".
- A review session's brief includes the review target (worktree · diff range · commit · PR number), the relevant spec sections, the OKF report path, and the completion criteria.
- The worker session fixes findings and moves on to the next stage without rerunning the same stage. Only **merge blockers** are fixed and then the same stage is rerun (④ via a `/review` comment); if a PR exists, leave the work done · resolution as PR comments (`pos-orchestrate` skill step 7.5-4).
- **Loop guard:** if a rerun review fails **twice in a row** on the same merge blocker, stop fixing, and report the blocker's cause and resolution options (`A/B + 1/2`) to the orchestrator (the user).
- `commit · push · open PR · merge` at any stage only when the user explicitly asks.
- When review findings are applied, add to the OKF report body what was fixed, with the stage number.
- Skill names are Claude Code names. Other tools substitute a review with the same focus but keep the stages and order.

### QA and test scenarios
- **Test scenario document:** for tasks with screens, record the steps the user follows in the real window in `docs/test-scenarios/T<번호>-<짧은-영어-이름>.md` (in Korean). They are reused later as regression scenarios.
  - The worker session's final report includes real-window check steps (setup · action · expected result). The orchestrator verifies menu names · button names · mock accounts against the code, writes the document, and includes it in the task's documentation commit.
  - **Format:** setup table, grouped tables (ID · action · expected result · result), and a check log table at the bottom (date · who checked · environment · result). List what cannot be checked (real printer · touch, etc.) at the top.
  - When the user checks, fill in the result cells and the check log. The OKF report's 「검증」 section points to this document.
- **QA scope:** agents do QA. However, agents cannot judge real-hardware checks (Korean text · line breaks · cutting on printed output, alert volume, etc.), so turn those into a checklist and ask the user. Agents report "통과" only for what can be verified with a virtual printer · mock server.

## Tech stack / commands

- Package manager: **pnpm**. Node 22.x from 22.12, 24.x, or 26+ (Vitest 5.1.0's `engines` is `^22.12.0 || ^24.0.0 || >=26.0.0`, so 23.x · 25.x are not supported. The dev PC runs v24.21.0).
- App name (productName): `픽업오더 주문접수`. Identifier: `com.whale.pickuporder.dev` (**temporary**. Changing it changes the app data folder).
- For versions see `package.json` · `src-tauri/Cargo.toml`. Only the pitfalls:
  - TypeScript is pinned to `~6.0.3`. typescript-eslint's peer range is `<6.1.0`, so do not use 6.1 or later (including 7.x). Do not change it to `^`.
  - Rust is not pinned. No `rust-toolchain` file; use rustup's latest stable.

### Commands

| Command | Does |
|---|---|
| `pnpm install` | Install dependencies |
| `pnpm dev` | Run screens only in a browser (http://localhost:1420) |
| `pnpm tauri dev` | Run as the desktop app (Linux needs system packages such as webkit2gtk) |
| `pnpm build` | Type check, then build screens (`dist/`) |
| `pnpm tauri build` | Build installers. Windows installers are built on a Windows PC |
| `pnpm lint` | ESLint (warnings count as failures: `--max-warnings 0`) |
| `pnpm format` / `pnpm format:check` | Prettier write / check |
| `pnpm typecheck` | TypeScript type check (`tsconfig.json`, `tsconfig.node.json`) |
| `pnpm test` | Run Vitest once |
| `cd src-tauri && cargo fmt --check` | Rust format check |
| `cd src-tauri && cargo clippy -- -D warnings` | Rust lint (warnings fail) |
| `cd src-tauri && cargo test` | Rust tests |

- ① self-check order: `pnpm lint` → `pnpm typecheck` → `pnpm format:check` → `pnpm test` → `pnpm build` → the 3 Rust checks.
- `any` is blocked by ESLint `@typescript-eslint/no-explicit-any: error`.

### Dev environment · building installers

Setup steps (Linux verified · Windows · macOS unverified) and building a test `-setup.exe` on Linux are in `docs/dev-setup.md`. Only what agents need to know:

- On the Linux dev PC (KDE Wayland), widget position · always-on-top are ignored, so start with `GDK_BACKEND=x11 pnpm tauri dev`.
- Rust must resolve to `~/.cargo/bin/cargo` (rustup) first. If the distro `/usr/bin/cargo` is picked up, use `export PATH="$HOME/.cargo/bin:$PATH"`.
- On Linux the auto-login token is stored in Secret Service (gnome-keyring). If the keyring is locked, `pnpm tauri dev` hangs or shows an unlock prompt, and it may fail in headless environments such as SSH.
- **Production installers are built on Windows.** Linux · macOS builds (`-setup.exe`, unsigned) are for testing.
- Without a server address every feature runs on the mock server. With `POS_API_BASE_URL` set, only the features already attached use the real API (now: Whale ERP account login, order settings, order intake · heartbeat); the rest are listed in `src/app/mocked-features.ts` (wired in `src/app/create-apis.ts`). Never write a server address into the repository.
- Builds are test builds by default (a 「시험용」 banner stays at the top). `POS_BUILD=store` makes a store build and fails while any feature is still mocked or the address is missing or not https. See `docs/dev-setup.md`.

## Development rules

> Rules agreed with the user. Ask the user before changing them.

### Branches

- **`main` + work branches.** No `development` branch.
- Work branches come from `main` and are named `feature/WHALEERPPO-<번호>-<짧은-영어-이름>`. Bug fixes use the `fix/` prefix. Example: `feature/WHALEERPPO-2-app-shell`
- Code changes happen only on work branches. Work branches merge into `main` through a PR.
- **GitHub remote**: the local repository's `origin` is GitHub `nalpari/whale-erp-pos` (public). Everything including `docs/` · `AGENTS.md` is pushed, and local and remote histories are identical.
  - Push work branches with `git push -u origin <브랜치>` and open a PR; push `main` with `git push origin main` after merging locally (`pos-orchestrate` skill step 7.5).
  - No force push · no GitHub Merge button. The repository is public, so never commit secrets · real personal data.

### Code style

- **TypeScript**: strict mode. No `any`. If a type is unknown, take `unknown` and narrow it.
- **Lint · format**: screens use ESLint + Prettier, Rust uses rustfmt + clippy. Do not go to review ② with warnings left.
- **Styling**: Tailwind CSS.
- **Touch first**: every feature must be usable with finger taps. Do not build features that only appear on hover, or that need right-click · double-click.
- **Names**: React component files in PascalCase, other files · folders in kebab-case. Code identifiers in English.
- **Comments**: Korean. Write "why" rather than "what" the code does.

### Structure

- Follow the default Tauri layout: `src/` is the screens (React), `src-tauri/` is Rust.
- Split screens by feature folder: `src/features/<기능>/` (e.g. `login`, `order-board`). Only things shared by several features go in `src/shared/`.
- The screen state-management approach (library) is decided at the spec stage after looking at the order-receiving design.

### Tests

- Screens: Vitest + React Testing Library. Rust: `cargo test`.
- Follow `test-driven-development` order (failing test → implementation → cleanup).
- Until the backend API is decided, test against the mock server. Note in code comments that mock responses are assumptions.

### Dependencies

- Ask the user before adding a new library. Say what it is for and the alternatives.

### Privacy · logs

- Never put customer names · contact info (including the last-4-digit phone search term) · card info · login passwords (store program password, Whale ERP password; in pre-T02-rework code, the representative's phone number) in logs or error reports. Refer to orders only by `orderId`.
- Never put input values (phone numbers, store unique numbers, IDs, tokens, request · response bodies) in error messages · panic messages. These messages land verbatim in the log file (`app.log`) and the "로그 확인" screen. Log only through the functions in `src/shared/log/`.

### Commits

- Commits follow the global rule (`/ip-commit-push`).
- Commits that belong to a Plane work item put `Refs: WHALEERPPO-<번호>` on the last body line (before the co-author line).

## OKF work report

Each time a feature (task, one Plane work item) is built, leave a work report in [Open Knowledge Format (OKF) v0.2](https://github.com/GoogleCloudPlatform/open-knowledge-format/blob/main/SPEC.md). The report must contain **what was done, how it was done, and the history**. Reading only this file should tell later readers "what, how, and through what process" it was built. Reports are written in Korean.

- **Location · file name**: `docs/okf/YYYY-MM-DD-<태스크-slug>.md` (one file per task, date = start date). Keep it in that task's worktree (work branch) and include it in the task commit.
- **When to write**: create it with `status: draft` when sending the brief, and add a line to "히스토리" whenever something happens. When implementation and checks are done, fill in the remaining sections and then report results to the user.
- **Author**: the orchestrator (`pos-boss`). Do not copy the worker session's report as is; write the check results you verified yourself.
- **Update together**:
  - `docs/okf/index.md`: list of reports. Format `* [제목](./파일명.md) - 한 줄 설명`. Only this file may carry the front matter `okf_version: "0.2"`.
  - `docs/okf/log.md`: change history by date. Newest first, date headings `## YYYY-MM-DD`.
- **After review**: record ② · ③ review results in "히스토리" and "검증". When the user gives final approval, add `human:<id>` and the time to `verified` and change `status` from `draft` to `stable`. If a review asks for changes, append what was applied to the body.
- **Template**: copy `docs/okf/TEMPLATE.md`. This project fills every key in the template (`verified` after review) and writes times in ISO 8601 with time zone (`2027-01-10T15:30:00+09:00`). When a claim in the body rests on a specific document, give its footnote label the same value as `sources[].id`.
