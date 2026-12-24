---
type: Task Report
title: T35 주문설정 — 번호대 바로 적용 안내
description: 번호대 설명 줄과 모의 서버를 새 적용 규칙(오늘 번호가 안 나갔으면 바로, 나갔으면 내일 0시부터)에 맞춘다.
tags: [settings-order, api]
status: stable
generated:
  by: claude-code/claude-opus-5-6
  at: 2026-12-24T14:56:00+09:00
sources:
  - id: spec
    resource: /docs/specs/SPEC-settings-order.md
    title: 14장 픽업번호 번호대
  - id: task
    resource: plane:WHALEERPPO-68
    title: T35. 주문설정 — 번호대 바로 적용 안내
verified:
  - by: human:yjnoh
    at: 2026-12-24T15:28:18+09:00
---

# 목표
- 주문설정의 번호대 설명 줄이 새 적용 규칙을 알려 준다. 모의 서버도 실제 API(WHALEERP-839)와 같은 규칙으로 움직인다.
- 완료 기준: 설명 줄 문구 / 오늘 번호가 안 나갔으면 저장 즉시 적용되고 안내가 없다 / 나갔으면 「내일 0시부터…」 안내 / PC 시계가 빠른 채 화면을 처음 열어도 안내가 남지 않는다 / 내 PC API 서버로 두 경우 확인 / ①~④ 통과

# 작업 내용
- 주문설정의 번호대 설명 줄이 「오늘 나간 픽업번호가 없으면 바로, 있으면 내일 0시부터 적용됩니다.」로 바뀌었다.
- 모의 서버도 실제 API와 같은 규칙이다. 오늘 나간 번호가 없으면 저장 즉시 새 번호대로 주문 번호를 매기고, 있으면 내일부터다. 분 값만 저장하면 번호대 예약은 그대로다.
- PC 시계가 서버보다 빠를 때 「내일 0시부터…」 안내가 다음 0시까지 남던 것을 고쳤다. 화면을 처음 열 때 · [다시 시도] · 저장한 뒤 모두 30초마다 10번까지 다시 읽는다. 기다리는 중에 저장 응답으로 최신 값을 받으면 기다리던 읽기는 취소한다.

# 작업 방법
- 진행: 지휘 세션 pos-boss / 작업 세션(Sonnet 5.6) · 리뷰 세션 2개(Opus 5.6), 워크트리 `~/.whale-smart-pos-worktrees/T35-instant-number-range` · 브랜치 `feature/WHALEERPPO-68-instant-number-range`
- 접근: 적용 시점은 서버가 판단하고 화면은 응답만 따른다[^spec]. 다시 읽기는 이미 있는 0시 재시도를 함께 쓰고 새 타이머를 만들지 않았다
- 쓴 스킬 · 도구: pos-orchestrate, test-driven-development, superpowers:requesting-code-review, pr-review-toolkit:review-pr, agent-browser
- 시도했다 버린 방법: 저장 응답의 적용일만 보고 다시 읽기를 거는 것(저장 중 0시가 지나면 바로 할 읽기가 30초 밀려, 요청한 날이 그대로일 때만 걸게 바꿈)

# 변경 파일
- `src/features/settings-order/OrderSettingsScreen.tsx` · `order-settings-texts.ts`: 다시 읽기 조건, 설명 줄
- `src/shared/api/order-settings.ts` · `orders.ts` · `order-settings-http.ts`: 모의 서버 적용 규칙, 주석
- 테스트: 위 화면 · 모의 서버 테스트
- 문서: SPEC-settings-order(3 · 4 · 13 · 14장), planner-answers, status, backend-api-request, AGENTS.md, `docs/test-scenarios/T35-instant-number-range.md`(새로) · T23 · T30

# 검증
- 실행한 명령(pos-boss가 워크트리에서 재실행): `pnpm lint` · `typecheck` · `format:check` · `test` · `build`, `cargo fmt --check` · `cargo clippy -- -D warnings` · `cargo test`
- 결과: Vitest 1184 통과 · 5 건너뜀, cargo test 64 통과, 나머지 통과
- 화면: 브라우저 1024 × 768에서 시나리오 T35 A · B(모의 서버) · C(내 PC API 서버, whale-erp-api main `ec65fbbc`) 통과. ③ 지적을 고친 뒤 사용자가 실제 창(모의 서버)에서 A1 ~ A3 · B1을 봤다. API 연동은 다시 돌리지 않았고, ④ 지적을 고친 뒤에는 자동 테스트만 돌렸다
- 리뷰: ② 블로커 0 · 중요 1 · 사소 4, ③ 블로커 0 · 중요 1 · 사소 4, ④ PR 봇 블로커 0 · 지적 1(고침). ③의 다시 읽기 실패의 한도(사소 1건)만 코드는 그대로 두고 스펙에 적었고, 나머지는 고쳤다

# 결정 사항
- PC 시계가 빠를 때의 안내만 고치고, PC 시간대가 한국이 아닌 경우는 고치지 않는다 (2026-12-24 사용자 A-1)
- 저장 응답의 적용일이 PC의 오늘이거나 그 이전이면 그때만 다시 읽는다. 13장 G 「저장에 성공하면 다시 읽지 않는다」의 예외다 (2026-12-24 사용자 A-1)[^spec]
- 다시 읽기가 실패하면 한도 없이 30초마다 다시 읽는다 (2026-12-24 사용자 A-1)[^spec]

# 남은 일 / 위험
- PC 시계가 5분 넘게 빠르면 10번을 다 쓴 뒤 안내가 남을 수 있다. 화면을 다시 열면 맞고, 번호 발급은 서버가 해서 맞다
- 시험용 빌드는 위 노란 띠 때문에 「내일 0시부터…」 안내가 뜬 동안 10px쯤 스크롤된다. 매장용 빌드에서는 재 보지 않았다
- 개발 서버 · Windows · 실제 터치스크린은 보지 않았다

# 히스토리
- 2026-12-24T14:56+09:00 사용자 계획 승인(A-1 PC 시계가 빠를 때의 안내만 고침 · B-1 시작) → 워크트리 `~/.whale-smart-pos-worktrees/T35-instant-number-range` · 브랜치 `feature/WHALEERPPO-68-instant-number-range`, 작업 세션(Sonnet 5.6) 지시서 전달
- 2026-12-24T15:02+09:00 작업 세션 구현 · ① 보고(vitest 1174 · cargo test 64) → pos-boss 가 diff 를 읽고 ① 전체를 다시 돌려 통과 → ② 리뷰 세션(Opus 5.6) 지시서 전달
- 2026-12-24T15:06+09:00 ② 리뷰(Opus 5.6 + 하위 1개): 블로커 0 · 중요 1(PC 시계가 빠를 때 저장 응답으로 생긴 안내가 남음) · 사소 4 → 사소 3건 고침 지시, 시나리오 T23 · T30은 pos-boss 가 고침, 중요 1건은 13장 G와 닿아 사용자에게 물음
- 2026-12-24T15:07+09:00 사용자 A-1: 저장 응답이 stale이면 그때만 30초 뒤 다시 읽는다(13장 G의 예외) → 작업 세션에 수정 지시
- 2026-12-24T15:10+09:00 작업 세션 ② 지적 처리(vitest 1180 · cargo test 64) → pos-boss 가 고친 곳을 읽고 ① 전체를 다시 돌려 통과, 시나리오 T35 새로 · T23 · T30 고침 → ③ 리뷰 세션(Opus 5.6) 지시서 전달
- 2026-12-24T15:12+09:00 pos-boss 가 브라우저로 시나리오 T35 A · B(모의 서버) · C(내 PC API 서버, whale-erp-api main `ec65fbbc`) 확인 모두 통과. 브라우저 시계를 하루 앞당긴 저장도 30초 뒤 다시 읽어 안내가 사라짐
- 2026-12-24T15:16+09:00 ③ 리뷰(Opus 5.6 + 하위 5개): 블로커 0 · 중요 1(저장 중 0시가 지나면 안내가 30초 더 남음, ② 수정이 만든 회귀) · 사소 4 → 중요 1 · 주석은 작업 세션에 고침 지시, 시나리오 2건은 pos-boss 가 고침, 다시 읽기 실패의 한도는 사용자에게 물음
- 2026-12-24T15:16+09:00 사용자 A-1: 다시 읽기가 실패하면 한도 없이 30초마다 다시 읽는 것은 그대로 두고 스펙 14장에 적는다 → 작업 세션에 전달
- 2026-12-24T15:19+09:00 작업 세션 ③ 지적 처리(vitest 1182 · cargo test 64) → pos-boss 가 고친 곳을 읽고 ① 전체를 다시 돌려 통과 → 실제 앱(모의 서버)을 띄워 사용자에게 확인 순서 전달, 커밋 승인 요청
- 2026-12-24T15:21+09:00 사용자 실제 창 확인(A1 ~ A3 · B1) · "커밋해" → 커밋 · 푸시 · PR
- 2026-12-24T15:24+09:00 PR #11 의 ④ 봇 리뷰: 블로커 0 · 지적 1(저장으로 최신 값을 받은 뒤에도 걸려 있던 다시 읽기가 돎) → 사용자 A-2(고침) → 작업 세션에 수정 지시
- 2026-12-24T15:26+09:00 작업 세션 ④ 지적 처리(vitest 1184 · cargo test 64) → pos-boss 가 고친 곳을 읽고 ① 전체를 다시 돌려 통과 → 커밋 승인 요청
- 2026-12-24T15:26+09:00 사용자 "커밋해" → 커밋 · PR #11 푸시
- 2026-12-24T15:28+09:00 사용자 승인 → `main` 머지(`fc02cc5`) · 푸시, 보고서 stable

[^spec]: SPEC-settings-order 14장
