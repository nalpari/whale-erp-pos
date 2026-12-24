---
type: Task Report
title: T30 실제 API 2차 — 주문설정
description: 주문설정 화면의 읽기 · 저장을 모의 서버에서 실제 API로 바꾸고, 바뀐 칸만 저장하게 한다.
tags: [api, settings-order, network]
status: stable
generated:
  by: claude-code/claude-opus-5-6
  at: 2026-12-24T13:34:00+09:00
sources:
  - id: spec
    resource: /docs/specs/SPEC-settings-order.md
    title: 4장 저장 · 반영, 14장 픽업번호 번호대
  - id: plan
    resource: /docs/plans/PLAN-real-api-login.md
    title: 4.2 주문설정을 뗄 때의 영향, 10장 얹히는 방법
  - id: task
    resource: plane:WHALEERPPO-63
    title: T30. 주문설정 실제 API 연결
verified:
  - by: human:yjnoh
    at: 2026-12-24T14:04:35+09:00
---

# 목표
- 서버 주소가 있으면 주문설정이 실제 API(`GET` · `PATCH /pickup/pos/order-settings`)로 읽고 저장된다. 주소가 없으면 지금처럼 모의 서버다.
- 완료 기준: 바뀐 칸만 보낸다 / 저장 응답으로 화면을 맞춘다 / 시간 초과 · 응답 끊김이면 다시 읽는다 / 응답 모양이 틀리면 읽기 실패 화면 / 내 PC API 서버에서 세 값을 저장하고 다시 열어 확인 / ①~④ 통과

# 작업 내용
- 서버 주소를 넣고 켜면 주문설정이 실제 API로 읽고 저장된다. 주소가 없으면 전처럼 모의 서버다.
- 바꾼 칸만 보낸다. 다른 PC가 바꾼 값을 옛 값으로 덮지 않는다.
- 다른 PC가 번호대를 바꿨으면 저장 · 다시 읽기 때 새 값을 보인다. 직원이 고치는 중인 숫자는 남긴다.
- 서버 답의 모양이 틀리면 「설정을 불러오지 못했습니다.」 화면을 보인다.
- PC 시계가 서버보다 조금 빨라도 0시 뒤 「내일 0시부터」 안내가 사라진다.
- 저장 · 읽기 실패 로그에 상태 코드와 전송 실패 종류를 남긴다.

# 작업 방법
- 진행: 지휘 세션 pos-boss / 작업 세션(Sonnet 5.6) · 리뷰 세션 2개(Opus 5.6), 워크트리 `~/.whale-smart-pos-worktrees/T30-real-api-order-settings` · 브랜치 `feature/WHALEERPPO-63-real-api-order-settings`
- 접근: 서버와 다른 칸 이름은 `order-settings-http.ts` 한 곳에서만 바꾼다. 모의 주문 서버 안의 주문설정은 그대로 둔다[^plan]
- 쓴 스킬 · 도구: pos-orchestrate, test-driven-development, superpowers:requesting-code-review, pr-review-toolkit:review-pr, agent-browser
- 시도했다 버린 방법: 0시가 지났는지를 읽기 앞뒤 번호대 비교로 판단(양쪽으로 틀릴 수 있어 서버가 주는 적용일로 바꿈)

# 변경 파일
- `src/shared/api/order-settings-http.ts`(새로) · `order-settings.ts` · `auth.ts`: 실제 API 구현, 바뀐 칸만 저장, 응답 검사, 오류의 상태 코드
- `src/features/settings-order/OrderSettingsScreen.tsx`: 저장 응답 쓰기, 다시 읽기 조건, 0시 재시도, 키패드
- `src/app/create-apis.ts` · `mocked-features.ts`: 주문설정을 실제 API로
- `src/shared/log/log-messages.ts` · `src/shared/date-days.ts`: 실패 원인, 날짜 글자
- 문서: SPEC-settings-order, T17-real-api, dev-setup, AGENTS.md, status, `docs/test-scenarios/T30-real-api-order-settings.md`(새로) · T23

# 검증
- 실행한 명령(pos-boss가 워크트리에서 재실행): `pnpm lint` · `typecheck` · `format:check` · `test` · `build`, `cargo fmt --check` · `cargo clippy -- -D warnings` · `cargo test`
- 결과: Vitest 1165 통과 · 5 건너뜀, cargo test 64 통과, 나머지 통과. 매장용 빌드(`POS_BUILD=store`)는 모의 기능이 남아 실패(첫 구현 때 확인)
- 연동: whale-erp-api main(`12f70274`)을 복제해 일회용 PostgreSQL로 띄우고 브라우저로 확인. 사용자가 실제 창에서 A1 ~ A4를 봤다(`docs/test-scenarios/T30-real-api-order-settings.md`)
- 로그: `app.log`에서 시험 아이디 · 비밀번호 · 점포코드 · 서버 주소 0건
- 리뷰: ② 블로커 0 · 중요 1 · 사소 8, ③ 블로커 0 · 중요 0 · 사소 7, ④ PR 봇 블로커 0 · 지적 4(1건 고침, 3건은 이유를 답글로)
- ④에서 고친 것: 키패드를 연 사이 다른 PC가 번호대를 바꿨을 때 숫자를 안 바꾸고 [확인]하면 옛 값이 돌아오던 것. 고친 뒤 실제 창 · API 연동은 다시 돌리지 않았다(자동 테스트만)

# 결정 사항
- 저장에 성공하면 저장 응답의 값을 쓴다. 다시 읽지 않는다 (2026-12-24 사용자 A-1, 14장의 「저장 성공 뒤에도 다시 읽어」를 바꿈)[^spec]
- 저장 요청의 답이 도중에 끊기면 시간 초과처럼 다시 읽어 실제 값을 보인다 (2026-12-24 사용자 B-1). 200인데 응답 모양이 틀린 저장도 같다(지휘 세션 판단, 13장 H)
- 번호대 적용 시점을 바꾸기로 함: 오늘 픽업번호가 안 나갔으면 바로, 나갔으면 내일부터. 이 태스크에 넣지 않고 API → POS 순서로 따로 한다 (2026-12-24 사용자 A-1 · B-1)

# 남은 일 / 위험
- 번호대 적용 시점 변경(API → WHALEERP-839, 화면 문구 → WHALEERPPO-68). 대표님과 정한 규칙(2026-12-08)이 바뀌므로 사용자가 대표님께 알린다
- PC 시간대가 한국이 아니거나, PC 시계가 빠른 채 0시 직후에 화면을 처음 열면 「내일 0시부터」 안내가 늦게 사라질 수 있다(번호는 맞다) → WHALEERPPO-68
- 화면을 연 채 0시가 지날 때 · 응답이 도중에 끊길 때 · 시간 초과는 자동 테스트로만 확인했다. 개발 서버 · Windows는 보지 않았다
- 시간 초과 뒤 서버 저장이 늦게 끝나면 옛 값이 보일 수 있다. 화면을 다시 열면 맞는다(13장 H)[^spec]
- 바꾼 자동 취소 시간 · 번호대는 모의 주문에 나타나지 않는다 → WHALEERPPO-67에서 확인

# 히스토리
- 2026-12-24T13:34+09:00 사용자 계획 승인(A-1 · B-1) → 워크트리 `~/.whale-smart-pos-worktrees/T30-real-api-order-settings` · 브랜치 `feature/WHALEERPPO-63-real-api-order-settings`, 작업 세션(Sonnet 5.6) 지시서 전달
- 2026-12-24T13:39+09:00 작업 세션 구현 · ① 보고(vitest 1152 · cargo test 64) → pos-boss 가 diff 를 읽고 ① 전체를 다시 돌려 통과 → ② 리뷰 세션(Opus 5.6) 지시서 전달
- 2026-12-24T13:44+09:00 pos-boss 가 내 PC API 서버(whale-erp-api main `12f70274`, 일회용 DB)로 브라우저 연동 확인: 바뀐 칸만 PATCH · 번호대 예약과 다시 열기 · 다른 PC 가 바꾼 값 따라가기 · 고치는 중이면 유지 · 서버 꺼짐 때 저장 되돌림과 읽기 실패 · [다시 시도] 모두 맞음
- 2026-12-24T13:44+09:00 ② 리뷰(Opus 5.6 + 하위 1개): 블로커 0 · 중요 1(PC 시계가 빠르면 0시 다시 읽기가 헛돎) · 사소 8 → 4번(시간 초과 뒤 늦은 저장)은 한계로 스펙에 적고, 나머지 고침 지시
- 2026-12-24T13:46+09:00 작업 세션 ② 지적 처리(vitest 1160 · cargo test 64) → pos-boss 가 고친 곳을 읽고 ① 전체를 다시 돌려 통과 → ③ 리뷰 세션(Opus 5.6) 지시서 전달
- 2026-12-24T13:49+09:00 ③ 리뷰(Opus 5.6 + 하위 6개): 블로커 0 · 중요 0 · 사소 7(0시 판정이 양쪽으로 틀릴 수 있음 · 테스트 빈틈 2 · 주석 2 · 스펙 문구 · 읽기 쉽게) → 모두 고침 지시. 0시 판정은 서버가 주는 적용일로 바꿈
- 2026-12-24T13:53+09:00 작업 세션 ③ 지적 7건 처리(vitest 1164 · cargo test 64) → pos-boss 가 고친 곳을 읽고 ① 전체를 다시 돌려 통과, 브라우저 연동 다시 확인(A1 ~ A6 · B1) → 실제 앱을 띄워 사용자에게 확인 순서 전달
- 2026-12-24T13:57+09:00 사용자 실제 창 확인(A1 ~ A4, app.log로 확인) · 번호대 적용 시점 결정(A-1) → 커밋 · PR 승인(B-1)
- 2026-12-24T14:02+09:00 PR #10 의 ④ 봇 리뷰: 블로커 0 · 지적 4 → 사용자 A-1(키패드 1건만 고침, 3건은 답글) · B-1(번호대 적용 시점 작업 WHALEERP-839 · WHALEERPPO-68 등록)
- 2026-12-24T14:03+09:00 작업 세션 ④ 지적 처리(vitest 1165 · cargo test 64) → pos-boss 가 고친 곳을 읽고 ① 전체를 다시 돌려 통과 → 커밋
- 2026-12-24T14:04+09:00 사용자 승인 → `main` 머지(`44b5247`) · 푸시, 보고서 stable

[^plan]: 구현 계획 4.2
[^spec]: SPEC-settings-order 14장
