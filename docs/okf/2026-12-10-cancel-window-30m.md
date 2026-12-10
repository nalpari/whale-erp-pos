---
type: Task Report
title: T26 픽업완료 뒤 30분 취소 · 재제조 기한
description: 픽업완료한 주문의 주문취소 · 재제조 기한을 결제한 날 0시에서 픽업완료 뒤 30분으로 바꾸고, 지나면 버튼을 비활성화한다.
tags: [order-summary, order-history, remake, policy]
status: draft
generated:
  by: claude-code/claude-opus-5-5
  at: 2026-12-10T15:29:57+09:00
sources:
  - id: spec
    resource: /docs/specs/SPEC-order-summary.md
    title: 2.3 상태별 버튼 · 12장(T18)
  - id: task
    resource: plane:WHALEERPPO-59
    title: "[F-ORDSUM] T26. 픽업완료 뒤 30분 취소 · 재제조 기한"
---

# 목표
- 픽업완료한 주문의 [주문취소] · [재제조] 기한을 「결제한 날 0시까지」에서 「픽업완료 뒤 30분」으로 바꾼다. 지나면 버튼을 숨기지 않고 비활성화한다.
- 픽업번호 0시 초기화(T23 잠정안)를 확정으로 문서에 반영한다.
- 완료 기준: 30분 경계 테스트(가짜 시계), 23:50 결제 · 0:10 픽업 주문이 0:40까지 취소 · 재제조됨, ①~④ 통과.

# 작업 내용
- 픽업완료한 주문의 [주문취소] · [재제조]를 픽업완료 시각 + 30분까지 누를 수 있게 했다(전에는 결제한 날 0시까지). 지나면 버튼을 숨기지 않고 흐리게 비활성화한다. 요약 팝업 · 주문내역 상세를 연 채 경계를 넘어도 저절로 바뀐다.
- 30분 경계를 서버 시간 기준으로 판단한다. 15초 연결 신호 응답의 서버 현재 시각으로 PC 시계 차이를 보정하고, 값이 없거나 12시간 넘게 차이 나면 PC 시계를 쓴다(로그 한 번).
- 모의 서버도 같은 기한으로 취소(「취소할 수 있는 시간이 지났습니다.」) · 재제조(「재제조할 수 없는 주문입니다.」)를 거절한다.
- 픽업번호 0시 초기화를 확정으로 문서에 반영했다(코드는 T23 그대로).

# 작업 방법
- 진행: 지휘 세션 pos-boss / 작업 세션 t26-cancel-window-30m-47 (Sonnet 5.5), 워크트리 `~/.whale-smart-pos-worktrees/T26-cancel-window-30m` · 브랜치 `feature/WHALEERPPO-59-cancel-window-30m`
- 접근: 기한 판단 함수 하나(`isWithinPickupWindow`, `PICKUP_WINDOW_MS`)를 화면과 모의 서버가 같이 쓴다. 화면은 `useSummaryButtons` 훅이 「PC 시각 + 서버 시각 차이」로 판단하고 경계 시각에 타이머(최대 30분 상한)로 다시 그린다. 서버 시각 차이는 order-sync가 연결 신호마다 계산해 OrdersContext로 내보내되, 1초 미만 변화는 무시해 15초마다 앱 전체가 다시 그려지지 않게 했다.
- 쓴 스킬 · 도구: pos-orchestrate, test-driven-development
- 시도했다 버린 방법: 서버 시각을 주문 시각(DB에 찍힌 결제 시각)으로 재는 안 — 늦게 받은 주문은 결제와 받기 사이 지연만큼 틀려 버림(사용자와 확인). 서버 거절 뒤 버튼 고정(D-1)은 드문 경우라 하지 않음(D-2).

# 변경 파일
- `src/features/order-summary/use-summary-buttons.ts`(새로) · `summary-logic.ts` · `OrderSummaryDialog.tsx`, `src/features/order-history/HistoryDetail.tsx`: 30분 기한 · 비활성화 · 경계 타이머 · 거절 뒤 다시 판단
- `src/shared/api/orders.ts`: `PICKUP_WINDOW_MS` · `isWithinPickupWindow`, 모의 서버 취소 · 재제조 거절, 연결 신호 응답 serverTime(가정)
- `src/shared/orders/order-sync.ts` · `OrdersProvider.tsx` · `orders-context.ts`: 서버 시각 차이(serverTimeOffset) 계산 · 1초 미만 무시 · 12시간 기준 · 로그아웃 0
- `src/shared/log/log-messages.ts`: 서버 시각 무시 로그
- `src/shared/orders/order-texts.ts` · `orders-state.ts`: 주석
- 테스트: `use-summary-buttons.test.ts`(새로), `summary-logic.test.ts`, `OrderSummaryDialog.test.tsx`, `OrderHistoryScreen.test.tsx`, `orders.test.ts`, `OrdersProvider.test.tsx`, `AppShell.test.tsx`, `PrintForms.integration.test.tsx`
- 문서: `AGENTS.md` Decided(Order policy ① · Pickup number range 확정), `docs/specs/` SPEC-order-summary 13장 · SPEC-remake · SPEC-order-history · SPEC-order-sync · SPEC-settings-order 개정 장 · README, `docs/requests/backend-api-request.md`(기한 · 서버 현재 시각 · 상세 pickedUpAt), `docs/status.md`, `docs/tasks/planner-answers.md`, `docs/test-scenarios/T26-cancel-window-30m.md`(새로) · T18 · T21 · T07(바뀐 항목 표시)

# 검증
- 실행한 명령(pos-boss가 워크트리에서 재실행): `pnpm lint` · `pnpm typecheck` · `pnpm format:check` · `pnpm test`. 작업 세션 ①: 위 + `pnpm build` · `cargo fmt --check` · `cargo clippy -- -D warnings` · `cargo test`
- 결과: lint 0경고, Vitest 973 통과 · 5 건너뜀, build 통과, cargo test 53 통과
- 리뷰: ② 블로커 0 · 중요 1 · 사소 6, ③ 블로커 0 · 중요 2 · 사소 5, 서버 시각 보정 뒤 ③ 재실행(사용자 요청) 블로커 0 · 중요 4 · 사소 4 — 모두 처리 또는 기록(히스토리)
- 실제 창: 사용자가 `docs/test-scenarios/T26-cancel-window-30m.md` A1 · A2 · B1 확인, 통과(2026-12-10). B2 · 서버 시각 보정 · 0시 넘는 사례는 자동 테스트로만

# 결정 사항
- 픽업완료 뒤 [주문취소] · [재제조] 기한은 픽업완료 시각 + 30분, 둘 다 같은 기한 (2026-12-10 사용자 A-1). 대표님 정책 ①(결제한 날 0시)을 바꾼다. 픽업 쪽 제안(2시간)에서 30분으로 정해 버즈로 공유[^spec]
- 30분이 지나면 버튼을 숨기지 않고 비활성화. [픽업완료] 탭 목록은 지금처럼 오늘 결제한 주문 (2026-12-10 사용자 B)
- 남은 시간은 보이지 않는다. 최종 판단은 서버 (2026-12-10 사용자 C-1)
- 30분 경계는 서버 시간 기준: 15초 연결 신호 응답의 서버 현재 시각으로 PC 시계 차이를 보정해 판단한다. 다른 시각 계산(0시 기준 등)은 이번 범위 밖 (2026-12-10 사용자 A-1 · B-1). 서버 거절 뒤 버튼 고정은 하지 않는다 (D-2)
- 픽업번호는 0시에 시작 번호로 초기화, 확정 (2026-12-10 사용자)

# 남은 일 / 위험
- 서버 시각 필드(연결 신호 응답 serverTime) · 상세 pickedUpAt은 가정이다. T17에서 실제 값으로 연결하고, 서버도 기한을 픽업완료 + 30분으로 맞춰야 한다(버즈로 요청함)
- 0시 기준 등 다른 시각 계산은 아직 PC 시계 기준(A-1 범위 밖)
- ④ 봇 마지막 지적(후속 후보): 실시간 목록 상태가 상세보다 오래됐을 때(다른 PC가 막 픽업완료, 목록엔 아직 제조중) 목록을 우선해 요청을 안 보냄 → updatedAt으로 더 최신 쪽을 쓰면 됨. 실시간 사건 · 30초 조회로 길어야 30초 안에 맞춰져 블로커 아님
- 어제 결제 · 오늘 0시 넘어 픽업한 주문은 [픽업완료] 탭에 없어 [주문내역]에서만 30분 안에 취소 · 재제조한다 (2026-12-10 사용자 C-1)
- 서버 기한도 픽업완료 + 30분으로 맞춰야 한다(버즈로 요청함). PC 시계와 서버 시계가 다르면 경계에서 버튼과 서버 답이 어긋날 수 있다 — 서버 거절 문구로 처리

# 히스토리
- 2026-12-10T15:29+09:00 픽업(서버) 쪽 버즈 확인 요청 파악 → 사용자 지시로 답글 발송, 이어 사용자 결정(0시 초기화 확정 · 픽업완료 뒤 30분) 답글 발송
- 2026-12-10T15:29+09:00 Plane WHALEERPPO-59 등록(In Progress), 워크트리 · 브랜치 생성, 지시서 전달 (pos-boss → t26-cancel-window-30m-47), 모델 Sonnet 5.5 확인
- 2026-12-10T15:36+09:00 작업 세션 구현 · ① 보고(test 940) → pos-boss가 lint · typecheck · format · test 재실행 통과, 코드에 남은 「결제한 날 0시」 없음 확인. 작업 세션이 정한 것: 연 팝업은 안 닫고 서버 거절 문구, pickedUpAt 없으면 화면은 안 막음
- 2026-12-10T15:36+09:00 ② 리뷰 세션(Opus 5.5) 지시서 전달
- 2026-12-10T15:40+09:00 ② 리뷰(Opus 5.5): 블로커 0 · 중요 1(대기 24.8일 넘으면 setTimeout 즉시 실행 반복) · 사소 6 → 1 · 3 · 4 · 6 고침 지시, 2(PC 시계 30분 넘게 빠르면 화면이 먼저 막음) · 5 · 7은 기록만. 옛 시나리오 T18 · T21 · T07 문구는 pos-boss가 처리
- 2026-12-10T15:40+09:00 사용자 C-1: 23:50 결제 · 0:10 픽업처럼 어제 결제한 주문은 [픽업완료] 탭에서 빠지므로 [주문내역]에서 30분 안에 처리(탭 규칙 그대로)
- 2026-12-10T15:42+09:00 작업 세션 ② 지적 처리, ① 통과(test 942) → pos-boss 재실행 확인 → ③ 리뷰 세션(Opus 5.5) 지시서 전달(테스트 시계 1초 보정이 실제 문제를 가리는지 확인 요청)
- 2026-12-10T15:45+09:00 ③ 리뷰(Opus 5.5 + 하위 4개): 블로커 0 · 중요 2(재제조 거절 recheck · 타이머 다시 걸기 경로 테스트 없음) · 사소 5. 1초 보정은 실제 버그를 가리지 않음(모의 서버 stamp가 pickedUpAt을 몇 ms 늦게 찍어 옛 기대값이 틀렸던 것) → 1~5 · 7 고침 지시, 6(서버 거절 뒤 버튼 고정)은 사용자 확인
- 2026-12-10T15:46+09:00 작업 세션 ③ 지적 1~5 · 7 처리, ① 통과(test 948) → pos-boss 재실행 확인
- 2026-12-10T15:50+09:00 사용자 결정: 30분 기한을 서버 시간 기준으로(A-1 기한 판단에만, B-1 15초 연결 신호 응답에 서버 현재 시각을 실어 PC 시계 차이 보정 — 주문 시각은 늦게 받을 수 있어 기준으로 못 씀), D-2(서버 거절 뒤 버튼 고정 안 함) → 작업 세션에 전달
- 2026-12-10T15:52+09:00 작업 세션 서버 시각 보정 반영(연결 신호 응답 serverTime → offset), ① 통과(test 958) → pos-boss 재실행 확인 → 사용자 요청으로 ③ 재실행 리뷰 세션(Opus 5.5) 지시서 전달
- 2026-12-10T15:55+09:00 ③ 재실행(Opus 5.5 + 하위 3개): 연결 신호 원래 일은 그대로 확인, 블로커 0 · 중요 4(15초마다 앱 전체 다시 그림 · 이상 serverTime 범위 검사 없음 · 옛 now + 새 offset 섞임 · 로그아웃 0 테스트 없음) · 사소 4 → 2(기준값)는 사용자 확인, 나머지 고침 지시
- 2026-12-10T15:57+09:00 사용자 A-1: 서버 시각 차이가 12시간을 넘거나 serverTime이 0 이하면 이상값으로 보고 PC 시계 사용 + 로그 → 작업 세션에 전달
- 2026-12-10T15:59+09:00 작업 세션 ③ 재리뷰 1~8 처리(1초 미만 차이 무시, 판단에 Date.now()+offset 바로 사용 — react-hooks/purity 한 줄 이유 적고 끔, 12시간 기준), ① 통과(test 973) → pos-boss 재실행 확인, 앱 실행

- 2026-12-10T16:01+09:00 사용자 실제 창 확인(A1 · A2 · B1 통과) → "커밋해" → 시나리오 문서 · 보고서 마무리, 커밋 · PR
- 2026-12-10T16:04+09:00 커밋 6892851 · 97b7aa5 · ffeb2e0, PR #7 · 작업 요약 코멘트. ④ 봇 지적 1건(이상 응답 뒤 1초 미만 필터로 +500ms 보정값이 남음) 블로커 아님 → 사용자 A-1(고치고 /review, 블로커 없으면 머지) → 작업 세션에 전달
- 2026-12-10T16:05+09:00 작업 세션 ④ 지적 처리(이상 응답이면 필터 없이 offset 0), ① 통과(test 974) → pos-boss 재실행 확인 → 커밋 · 푸시, `/review` 재실행
- 2026-12-10T16:08+09:00 ④ 봇 재실행: 앞 1건 RESOLVED, 새 3건 — ① 실시간 목록에 없는 주문은 취소 · 재제조를 안 보냄(실서버가 오늘 결제 기준이면 자정 넘긴 주문을 [주문내역]에서 처리 못 함) pos-boss 블로커로 분류 ② 서버 시각 없을 때 PC 시계 변경 반영 늦음 ③ 0.5ms 잔류 → 사용자 A-2(앱이 상세 정보로 보냄) · B-1(2 · 3도 고침) → 작업 세션에 전달
- 2026-12-10T16:11+09:00 작업 세션 처리(취소 · 재제조에 상세 주문 스냅샷 인자 — 목록에 없어도 상세 기준으로 보내고 응답은 목록에 안 넣음, PC 시계 사용 중 1분마다 재확인, 이상 응답이면 바로 0), ① 통과(test 978) → pos-boss 재실행 확인(build 포함) → 커밋 · 푸시, `/review` 재실행
- 2026-12-10T16:12+09:00 ④ 봇 재실행: 앞 3건 RESOLVED(블로커 해결), 새 1건(목록이 상세보다 오래된 경우) 블로커 아님(최대 30초 일시 상태) → 코멘트 · 남은 일 기록, 사용자 A-1 지시대로 머지 진행

[^spec]: docs/specs/SPEC-order-summary.md 2.3 · 12장
