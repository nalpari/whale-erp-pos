---
type: Task Report
title: T23 환경설정 — 주문설정 픽업번호 번호대
description: 점포가 [주문설정]에서 픽업번호 번호대(시작 ~ 끝)를 정하고, 모의 서버가 그 번호대 안에서 번호를 매기게 한다.
tags: [settings-order, pickup-number, mock-server]
status: draft
generated:
  by: claude-code/claude-opus-5-5
  at: 2026-12-09T09:34:18+09:00
sources:
  - id: spec
    resource: /docs/specs/SPEC-settings-order.md
    title: 14장 픽업번호 번호대
  - id: answers
    resource: /docs/tasks/planner-answers.md
    title: 픽업번호 번호대 (2026-12-08, 담당자 · 대표님 협의)
  - id: task
    resource: plane:WHALEERPPO-56
    title: "[F-ACPTOG] T23. 환경설정 — 주문설정 픽업번호 번호대"
---

# 목표
점포가 환경설정 [주문설정]에서 픽업번호 번호대(시작 ~ 끝)를 정하게 한다. 실제 매장은 키오스크 · 매대 주문 · 픽업 번호대를 나눠 쓰기 때문이다[^answers]. 번호는 서버가 매기고 앱은 설정 · 표시만 한다.

완료 기준: ① 두 계정 모두 번호대를 바꾸고 [저장], 다시 열면 서버 값 ② 규칙 3가지(1~9999 · 시작 < 끝 · 100개 이상) 막고 안내 ③ 저장 실패 · 시간 초과 처리 ④ 모의 서버가 번호대 안에서 매기고 끝 다음 시작, 바꾼 값은 다음 날 0시부터, 0시에 시작 번호부터(잠정) ⑤ 1024 × 768 스크롤 없음 · 키패드 입력 ⑥ ① 자기 점검 · ② · ③ 리뷰[^spec]

# 작업 내용
- [주문설정] 맨 아래 「픽업번호를 매길 번호 범위」 줄: 시작 ~ 끝 두 칸, 기본 900 ~ 999, [저장] 버튼. [저장]은 값이 바뀌었고 규칙이 맞을 때만 눌린다.
- 규칙을 어기면 칸 아래에 「1부터 9999 사이로 정해 주세요.」 · 「시작 번호는 끝 번호보다 작아야 합니다.」 · 「100개 이상으로 정해 주세요.」.
- 저장한 값이 오늘 번호대와 다르면 「내일 0시부터 300 ~ 399로 바뀝니다.」.
- 칸을 누르면 숫자 키패드 팝업: 1 2 3 / 4 5 6 / 7 8 9 / [지우기] [0] [99], 아래 [취소] · [확인] 반씩. 열면 지금 값이 보이고 첫 숫자부터 덮어쓴다.
- 저장이 실패하면 넣던 두 칸은 남기고 [저장]을 다시 누르게 한다.
- 모의 서버: 오늘 번호대 안에서 차례로 매기고 끝 다음은 시작 번호. 취소된 번호를 되채우지 않는다. 0시가 지나면 내일 번호대를 적용하고 시작 번호부터. 잘못된 번호대 저장은 거절한다. [모든 주문 지우기] 뒤에는 오늘 번호대 시작 번호부터. 모의 지난 주문내역도 900번대로.
- 1024 × 768에 세 줄을 넣으려고 여백 · 설명 글자 · 분 선택 버튼 높이(56 → 48px)를 줄였다. 기존 두 설정 화면도 같이 작아졌다.

# 작업 방법
- 진행: 지휘 세션 pos-boss, 워크트리 `~/.whale-smart-pos-worktrees/T23-pickup-number-range`, 브랜치 `feature/WHALEERPPO-56-pickup-number-range`. 작업 세션 t23-pickup-number-range-de(Sonnet 5.5), ② 리뷰 t23-pickup-number-range-a7 · ③ 리뷰 t23-pickup-number-range-8a(Opus 5.5)
- 접근: 설정에 「저장된 번호대(내일부터)」와 「오늘 번호대」를 나눠 둔다. 모의 서버가 저장 전에 날짜를 먼저 넘겨 0시 전환을 흉내 낸다. 화면은 넣는 값(draft)과 저장된 값을 나눠 [저장] 가능 여부와 안내를 계산한다
- 쓴 스킬 · 도구: test-driven-development, superpowers:requesting-code-review, pr-review-toolkit:review-pr, agent-browser(1024 × 768 측정)
- 시도했다 버린 방법: 개발용 패널의 날짜 넘기기 버튼(사용자 E-2로 만들지 않음, 가짜 시계 테스트로 대신)

# 변경 파일
- `src/shared/api/order-settings.ts`: 번호대 타입 · 기본값 · 규칙 검사 함수, 모의 서버의 0시 전환 · 잘못된 번호대 거절
- `src/shared/api/orders.ts`: 픽업번호를 번호대 안에서 매기기(pickupBase → nextPickupNumber)
- `src/shared/api/order-history.ts`: 모의 지난 주문 픽업번호를 900번대로
- `src/features/settings-order/OrderSettingsScreen.tsx` · `order-settings-texts.ts` · `NumberKeypad.tsx`(새): 번호대 줄 · 키패드
- `src/shared/log/log-messages.ts`: 번호대 저장 로그
- 테스트: `order-settings.test.ts`(새) · `orders.test.ts` · `OrderSettingsScreen.test.tsx` · `log-messages.test.ts`, 기존 5개 파일(#1부터 보던 테스트에 번호대 1 ~ 9999를 넘김, 기대값 그대로)과 `OrderHistoryScreen.test.tsx` 검색어(#1 → #900)
- `docs/test-scenarios/T23-pickup-number-range.md`(새)

# 검증
- 지휘 세션이 직접 실행(2026-12-09): `pnpm lint` · `pnpm typecheck` · `pnpm format:check` · `pnpm test`(899 통과 · 5 건너뜀) · `pnpm build` 모두 통과. Rust 변경 없음(작업 세션의 cargo fmt · clippy · test 53 통과 보고)
- 1024 × 768: 가장 긴 상태(규칙 안내 + 「내일 0시부터」)에서 본문 scrollHeight 598 = clientHeight 598, 스크롤 없음(여유 0px, 작업 세션 · ② 리뷰가 브라우저로 잼)
- 0시 전환 · 날짜 경계: 가짜 시계 테스트. 저장 즉시 적용으로 망가뜨리거나 0시 초기화를 빼면 실패하는 것을 ② 리뷰가 확인
- 실제 창: 사용자 확인 `docs/test-scenarios/T23-pickup-number-range.md`(A1 · A3 · B3 · C1 통과, 주방 출력 정상)
- ② 리뷰: 블로커 0 · 아님 6 → 5 고침, 1 백엔드 요청으로
- ③ 리뷰: 블로커 0 · 아님 14 → 10 고침, 1 사용자 결정(A-2) 반영, 3 지휘 세션 문서 정리(스펙 14.1 B · C · D, 다시 쓰지 않음 문구) · 이미 확인(1024 × 768)

# 결정 사항
- 0시 초기화는 잠정안으로 만든다(대표님 답 대기, 2026-12-09 사용자 A-1)[^answers]
- 번호대는 두 칸을 넣고 [저장]을 누른다. 시작 · 끝이 서로 묶인 규칙이라 칸마다 바로 저장하면 중간에 규칙에 걸린다(사용자 B-1)
- 입력은 화면 숫자 키패드 팝업(사용자 C-1)
- 백엔드에는 T17 회의 때 알린다(사용자 D-2)
- 0시 번호대 전환은 테스트로만 확인하고 개발용 패널 버튼은 만들지 않는다(사용자 E-2)
- [저장]은 값이 바뀌었고 규칙이 맞을 때만 눌린다(사용자 F-1)

# 남은 일 / 위험
- 0시 초기화는 잠정: 새벽 영업 매장 때문에 담당자가 대표님께 확인 중. 영업일 단위면 [업무 시작] · [업무 종료]가 필요하다(범위 밖)
- T17: 실서버 번호대 API, 칸별 부분 저장(다른 PC 번호대 덮어쓰기 방지), 읽기 응답 형태 검사(칸이 빠지면 화면이 깨짐 → 읽기 실패로)
- 주문설정 화면은 1024 × 768에서 여유가 0px라 줄을 더하면 스크롤이 생긴다
- 다음 태스크 T24(WHALEERPPO-57): 상태 꼬리표 회색조 · 위젯 표시 켜기/끄기

# 히스토리
- 2026-12-09T09:34+09:00 계획 승인 · 결정 A-1 · B-1 · C-1 · D-2 · E-2 · F-1 (사용자)
- 2026-12-09T09:34+09:00 워크트리 · 브랜치 생성, 지시서 전달 (pos-boss → 작업 세션)
- 2026-12-09T09:52+09:00 작업 세션 완료 보고 · 지휘 세션 확인(lint · typecheck · format · test 885 · build 통과, Rust 변경 없음)
- 2026-12-09T09:52+09:00 사용자 실제 창 확인(정상, 주방 출력 정상). 작업 세션 질문 A(키패드 덮어쓰기) · B([취소] 없음) → 사용자 A-1 · B-2, 아래 줄 [취소] · [확인] 반씩, 0 옆 [99] 버튼
- 2026-12-09T09:52+09:00 키패드 수정 보고 · 지휘 세션 확인(test 891 통과)
- 2026-12-09T09:52+09:00 ② 리뷰 세션 열기 (superpowers:requesting-code-review, Opus 5.5)
- 2026-12-09T09:59+09:00 ② 리뷰(t23-pickup-number-range-a7, Opus 5.5): 블로커 0 · 아님 6 → 고침 5(시간 초과 다시 읽기 · applyServer 번호대 분기 테스트, 저장 기대값 toEqual 복원, 제목 text-2xl 복원, 테스트 이름), 안 고침 1(다른 PC 번호대 덮어쓰기 — 모의 서버 단계, 백엔드 요청에 칸별 부분 저장으로 적음)
- 2026-12-09T09:59+09:00 ② 처리 보고 · 지휘 세션 확인(test 894 통과), ③ 리뷰 세션 열기 (pr-review-toolkit:review-pr, Opus 5.5)
- 2026-12-09T10:07+09:00 ③ 처리 보고 · 지휘 세션 확인(test 899), ③ 11번 사용자 A-2(저장 실패 때 넣던 값 남김) 반영 · 확인
- 2026-12-09T10:07+09:00 사용자 "커밋해"

[^answers]: docs/tasks/planner-answers.md 「픽업번호 번호대」
[^spec]: docs/specs/SPEC-settings-order.md 14장
