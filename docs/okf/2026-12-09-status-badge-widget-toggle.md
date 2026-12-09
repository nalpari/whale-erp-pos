---
type: Task Report
title: T24 상태 꼬리표 회색조 · 위젯 표시 켜기/끄기
description: 주문내역 상세 맨 위 상태를 회색 꼬리표로 바꾸고, [위젯설정]에서 바탕화면 위젯을 켜고 끌 수 있게 한다.
tags: [order-history, settings-widget, desktop-widget]
status: stable
generated:
  by: claude-code/claude-opus-5-5
  at: 2026-12-09T10:28:15+09:00
sources:
  - id: spec-widget
    resource: /docs/specs/SPEC-settings-widget.md
    title: 11장 F 위젯 표시 켜기 · 끄기
  - id: spec-desktop
    resource: /docs/specs/SPEC-desktop-widget.md
    title: 3.2 언제 뜨나
  - id: spec-history
    resource: /docs/specs/SPEC-order-history.md
    title: 3장 상세 머리
  - id: task
    resource: plane:WHALEERPPO-57
    title: "[F-WDGSET] T24. 상태 꼬리표 회색조 · 위젯 표시 켜기/끄기"
verified:
  - by: human:yjnoh
    at: 2026-12-09T11:13:00+09:00
---

# 목표
① 주문내역 상세 맨 위 상태 글자가 파란 처리 버튼과 색이 겹쳐 헷갈리지 않게 회색 꼬리표로 바꾼다[^spec-history]. ② [위젯설정]에서 바탕화면 위젯을 켜고 끌 수 있게 하되, 꺼도 알림음은 울려 주문을 놓치지 않게 한다[^spec-widget].

완료 기준: 상세 상태 회색 꼬리표 · 목록 색 그대로, 끄면 위젯 안 뜸 · 알림음 그대로 · 켜면 다시 뜸 · 다시 켜도 유지, 끄면 상태 · 위치 · 미리보기 막힘, 1024 × 768 스크롤 없음, ① · ② · ③

# 작업 내용
- 주문내역 상세 머리의 상태를 모든 상태에서 연한 회색 바탕 + 진한 회색 글자 꼬리표(inline-block)로. 목록 행 색은 그대로.
- [위젯설정] 오른쪽 열 미리보기 위에 「위젯 표시」 [켜기] [끄기]와 설명 줄. 기본 켜짐, PC마다 저장, 예전 저장 값에 칸이 없으면 로그 없이 켜짐. 같은 값을 다시 누르면 저장하지 않는다.
- 끄면 표시할 상태 · 위치 · 미리보기를 흐리게 막고, 떠 있는 위젯을 바로 닫으며, 새 주문 · 30초 반복 · 자동 OFF 안내에도 위젯을 띄우지 않는다. 알림음과 본 창 띠는 그대로. 다시 켜면 다음 새 주문 · 30초 반복부터 뜬다.
- 1024 × 768에 들어가게 위젯설정 바깥 여백을 줄였고(원래 14px 넘침도 해결), 넓은 창에서 미리보기가 커져 넘치지 않게 너비를 456px로 막았다.

# 작업 방법
- 진행: 지휘 세션 pos-boss, 워크트리 `~/.whale-smart-pos-worktrees/T24-status-badge-widget-toggle`, 브랜치 `feature/WHALEERPPO-57-status-badge-widget-toggle`. 작업 세션 t24-status-badge-widget-toggle-d9(Sonnet 5.5), ② 리뷰 t24-status-badge-widget-toggle-ba · ③ 리뷰 t24-status-badge-widget-toggle-39(Opus 5.5)
- 접근: 위젯 창은 설정을 직접 읽지 않고 본 창이 보낸 화면만 그리므로, 본 창 쪽 reveal 입구와 렌더 두 곳에서 꺼짐을 막았다. 알림음 호출은 reveal 밖이라 그대로다
- 쓴 스킬 · 도구: test-driven-development, superpowers:requesting-code-review, pr-review-toolkit:review-pr, agent-browser(창 크기 측정)

# 변경 파일
- `src/features/order-history/HistoryDetail.tsx`: 상세 머리 상태 꼬리표
- `src/features/settings-widget/widget-settings.ts` · `widget-settings-texts.ts` · `WidgetSettingsScreen.tsx`: 위젯 표시 설정 · 화면 · 배치
- `src/features/desktop-widget/DesktopWidgetProvider.tsx`: 꺼지면 위젯을 띄우지 않고 닫음
- 테스트: `OrderHistoryScreen.test.tsx` · `widget-settings.test.ts` · `WidgetSettingsScreen.test.tsx` · `DesktopWidgetProvider.test.tsx`
- `docs/test-scenarios/T24-status-badge-widget-toggle.md`(새)

# 검증
- 지휘 세션이 직접 실행(2026-12-09): `pnpm lint` · `pnpm typecheck` · `pnpm format:check` · `pnpm test`(916 통과 · 5 건너뜀) · `pnpm build` 통과. Rust 변경 없음(작업 세션의 cargo 3종 통과 보고)
- 창 크기(작업 세션 측정, agent-browser): 1024 × 768 · 1280 × 768 · 1366 × 768 · 1536 × 864 모두 scrollHeight = clientHeight
- ② 리뷰: 블로커 0 · 아님 5 → 4 고침, 1 스펙대로 허용
- ④ PR 봇: 지적 2 → 모두 고침(사용자 결정)
- ③ 리뷰: 블로커 0 · 아님 10 → 5 고침(넓은 창 넘침 — 사용자 A-1, 테스트 3, 주석), 5 안 고침(시나리오로 확인 2, 원래 있던 동작 · 구조 3)
- 실제 창: `docs/test-scenarios/T24-status-badge-widget-toggle.md` (사용자 확인 전)

# 결정 사항
- 상세 맨 위 상태만 회색 꼬리표, 모든 상태 같은 회색(사용자 A-1 · B-1). 목록 행 색은 그대로[^spec-history]
- 위젯을 꺼도 알림음은 울린다(사용자 C-1), 기본 켜짐(D-1)[^spec-widget]
- 끄면 표시할 상태 · 위치 · 미리보기는 흐리게 막고 알림음 크기는 그대로(사용자 F-1), 설명 줄 「끄면 바탕화면 위젯이 뜨지 않고 알림음만 울립니다.」(G-1)
- T23 머지 뒤에 시작(사용자 E-1)

# 남은 일 / 위험
- 위젯설정은 1024 × 768에서 여유가 0px라 줄을 더하면 스크롤이 생긴다
- [끄기] 저장이 실패하면 이번 실행에서만 꺼지고 다시 켜면 켜짐(원래 있던 동작)
- 위젯 화면 전달이 5번(3초 간격) 다 실패하면 위젯이 남을 수 있음(로그는 남음)

# 히스토리
- 2026-12-09T10:28+09:00 계획 승인 · 결정 F-1 · G-1 (사용자)
- 2026-12-09T10:28+09:00 워크트리 · 브랜치 생성, 지시서 전달 (pos-boss → 작업 세션)
- 2026-12-09T10:34+09:00 작업 세션 질문: 1024 × 768에서 위젯설정이 102px 넘침(원래 14px 넘침 포함) → 사용자 A-1(위젯 표시 줄을 오른쪽 열 미리보기 위로) · B-1(원래 넘침도 고침)
- 2026-12-09T10:34+09:00 작업 세션 완료 보고 · 지휘 세션 확인(lint · typecheck · format · test 910 · build 통과, Rust 변경 없음). 1024 × 768 scrollHeight 598 = clientHeight 598
- 2026-12-09T10:34+09:00 ② 리뷰 세션 열기 (superpowers:requesting-code-review, Opus 5.5)
- 2026-12-09T10:38+09:00 ② 리뷰(t24-status-badge-widget-toggle-ba, Opus 5.5): 블로커 0 · 아님 5 → 고침 4(같은 값 다시 누르면 저장 안 함, 버튼 묶음 접근성 이름, 끈 동안 자동 OFF 테스트, 꼬리표 inline-block), 안 고침 1(저장 실패 문구 때 스크롤 — 스펙대로 허용)
- 2026-12-09T10:38+09:00 ② 처리 보고 · 지휘 세션 확인(test 912), ③ 리뷰 세션 열기 (pr-review-toolkit:review-pr, Opus 5.5)
- 2026-12-09T10:44+09:00 ③ 리뷰(t24-status-badge-widget-toggle-39, Opus 5.5): 블로커 0 · 아님 10 → 넓은 창 넘침은 사용자 A-1(미리보기 너비 456px로 막음), 테스트 3 · 주석 고침, 나머지 안 고침
- 2026-12-09T10:44+09:00 ③ 처리 보고 · 지휘 세션 확인(test 914)
- 2026-12-09T10:47+09:00 사용자 "커밋해"
- 2026-12-09T11:02+09:00 PR #5 열기 · 작업 요약 댓글. docs/okf/log.md가 main과 충돌해 사용자 승인 뒤 main을 작업 브랜치에 머지(f115549, 두 줄 다 남김)
- 2026-12-09T11:02+09:00 ④ PR 봇: 지적 2(끄기 · 켜기 사이 늦은 표시, 숨김 전달 실패 재시도 없음) → 블로커 아님, 사용자가 모두 고치기로 함 → 세대 번호로 늦은 reveal 무효, 화면 전달 실패 때 3초 간격 최대 5번 재시도. 지휘 세션 확인(test 916)
- 2026-12-09T11:13+09:00 머지 `6a9c5ee`(PR #5) · 사용자 화면 확인 뒤 OKF 승인(stable)

[^spec-history]: docs/specs/SPEC-order-history.md 3장
[^spec-widget]: docs/specs/SPEC-settings-widget.md 11장 F
