---
type: Task Report
title: T25 위젯 스크롤 · 접기/펼치기
description: 바탕화면 주문 알림 위젯의 카드 상한을 없애 스크롤로 전부 보이게 하고, 위젯을 막대로 접고 펼 수 있게 한다.
tags: [desktop-widget, ui]
status: stable
generated:
  by: claude-code/claude-opus-5-5
  at: 2026-12-09T17:34:00+09:00
sources:
  - id: spec
    resource: /docs/specs/SPEC-desktop-widget.md
    title: 3.1 창 성질 · 3.3 카드 · 3.4 위젯에서 누르면
  - id: task
    resource: plane:WHALEERPPO-58
    title: "[F-WDGPOP] T25. 위젯 스크롤 · 접기/펼치기"
verified:
  - by: human:yjnoh
    at: 2026-12-09T18:02:44+09:00
---

# 목표
- 위젯에서 들어온 주문을 전부 볼 수 있게 카드 상한(5장)과 「+ N건 더 있음」 줄을 없애고 위젯 안에서 스크롤한다.
- 위젯 머리 [접기]로 작은 막대(「새 주문 알림 · N건」 + [펼치기])로 접고, 접힌 채 새 주문 · 30초 반복이 오면 자동으로 펼친다.
- 완료 기준: 카드 10장 넘어도 스크롤로 전부 보임, 접기 · 펼치기 · 자동 펼침, 1024 × 768에서 화면 밖으로 안 나감, ①~④ 통과.

# 작업 내용
- 위젯 카드 상한(5장)과 「+ N건 더 있음」 줄을 없앴다. 위젯 높이는 카드 수에 맞추다 화면 높이에서 멈추고, 머리는 고정된 채 목록만 스크롤된다. 새 주문이 와도 스크롤 위치는 그대로다.
- 위젯 머리에 [접기]를 두었다. 접으면 같은 구석에 막대(「새 주문 알림」 + 주문받기 ON/OFF + [펼치기], 아랫줄 「N건」)가 뜬다. N은 위젯 카드 수에서 5초 「완료 취소」 카드를 뺀 값이다. 막대 높이는 펼친 0장 위젯과 같은 120px로 고정해 접고 펼 때 박스 크기가 변하지 않는다.
- 접힌 채 새 주문 · 30초 반복 · 자동 OFF 알림이 오면 자동으로 펼친다. 본 창이 앞이어도 펼친다.
- 위젯 표시가 켜져 있으면 로그인 뒤 위젯이 늘 떠 있다. 본 창이 앞이어도, 카드가 0장이어도 숨지 않는다. 처음 뜰 때 0장이면 막대, 첫 주문 조회 뒤 카드가 있으면 펼친다. 0장에서 펼치면 「들어온 주문이 없습니다」 한 줄이다.
- 머리 전체 [×]를 없앴다(카드 [×]는 그대로). [위젯설정]에서 위젯 표시를 다시 켜면 다음 주문을 기다리지 않고 바로 뜬다.
- 위젯 머리 · 막대에 「주문받기 ON」(초록) / 「주문받기 OFF」(빨강)를 보인다(보이기만). 서버 자동 OFF도 같은 OFF 표시로 보이고, 펼친 위젯 맨 위 빨간 안내 카드는 그대로다.
- 위젯 ↔ 본 창 연결 실패: 화면 받기 실패 안내 줄에 [닫기], 포기 뒤에도 30초 간격으로 계속 다시 시도해 회복하면 다시 뜬다. 숨김 화면을 받으면 보내기 실패 표시를 지워 로그아웃 · 끄기 뒤 위젯이 남지 않게 했다. 창 보이기 · 숨기기(present)도 다시 시도하고, 포기하면 로그를 남긴다.

# 작업 방법
- 진행: 지휘 세션 pos-boss / 작업 세션 t25-widget-scroll-collapse-68 (Sonnet 5.5), 워크트리 `~/.whale-smart-pos-worktrees/T25-widget-scroll-collapse` · 브랜치 `feature/WHALEERPPO-58-widget-scroll-collapse`
- 접근: 접힘은 위젯 창만 아는 상태로 두고, 본 창(Provider)은 알림 때마다 알림 번호(alertSeq)를 올려 화면(view)에 실어 보낸다. 위젯은 번호가 바뀌면 펼친다. 처음 뜰 때 접을지는 보임이 바뀌는 렌더에서 카드 수로 정한다. 주문받기 ON/OFF는 본 창 shell 상태를 view에 실어 보낸다(위젯이 서버에 직접 묻지 않음, T06 원칙). 첫 주문 조회 끝 신호는 order-sync → OrdersContext.onFirstLoaded로 새로 냈다. 높이는 목록 scrollHeight 기준으로 재고(Math.ceil) 화면 높이에서 멈추며, 최소 120px(WIDGET_MIN_HEIGHT).
- 쓴 스킬 · 도구: pos-orchestrate, test-driven-development
- 시도했다 버린 방법: 막대를 버튼 높이(52px)로 줄였다가, 사용자가 접고 펼 때 박스가 커졌다 작아지는 게 어색하다고 해서 펼친 0장 위젯과 같은 높이로 고정했다. 「본 창이 앞이면 위젯을 띄우지 않음」(I-1)은 「늘 떠 있음」 결정으로 버리고 isMainFront · revealGen · 머리 [×](close-all) 코드를 지웠다.

# 변경 파일
- `src/features/desktop-widget/WidgetApp.tsx`: 접힘 상태 · 알림 번호로 펼침 · 처음 뜰 때 접기, 높이 재기(scrollHeight · ceil · 최소 120), present 재시도, 연결 실패 표시 정리 · [닫기]
- `src/features/desktop-widget/WidgetScreen.tsx`: 공통 머리(제목 · ON/OFF · [접기]/[펼치기]), 스크롤 목록, 막대, 빈 줄, 연결 실패 줄. 「+ N건」 줄 · 머리 [×] 삭제
- `src/features/desktop-widget/DesktopWidgetProvider.tsx`: 늘 보임 view, signalAlert(알림 번호), accepting 실어 보내기, 첫 조회 뒤 펼침, publish 포기 로그. isMainFront · revealGen · close-all 삭제
- `src/features/desktop-widget/widget-logic.ts` · `widget-protocol.ts` · `widget-texts.ts` · `widget-position.ts` · `widget-host.ts` · `open-request.ts` · `retry.ts`: 5장 자르기 · moreCount 삭제, alertSeq · accepting 필드, 문구, WIDGET_MIN_HEIGHT, isMainFront 삭제, orderId 필수, 첫 시도 동기 · 포기 뒤 긴 간격 재시도
- `src/shared/orders/order-sync.ts` · `orders-context.ts` · `OrdersProvider.tsx`: 첫 주문 조회 끝 신호(onFirstLoaded)
- `src/shared/log/log-messages.ts`: 위젯 재시도 포기 로그(widgetGaveUp)
- `src/features/order-board/OrderBoardScreen.tsx`: 위젯 열기 요청 orderId 필수에 맞춘 정리
- `src-tauri/tauri.conf.json`: 위젯 창 resizable true + 폭 340 고정(Linux GTK가 resizable:false 창의 setSize를 무시했다)
- 테스트: `WidgetApp.test.tsx` · `WidgetScreen.test.tsx` · `DesktopWidgetProvider.test.tsx` · `widget-logic.test.ts` · `retry.test.ts` · `AppShell.test.tsx`
- 문서: `docs/specs/SPEC-desktop-widget.md`(3장 · 4 · 6 · 7 · 8장, 13 · 13.1 · 13.2 신설), `SPEC-settings-widget.md` 11장 F, `docs/tasks/planner-answers.md` Q30 · Q31 개정 표시, `docs/status.md`, `docs/test-scenarios/T25-widget-scroll-collapse.md`(새로), `T06-desktop-widget.md` · `T24-status-badge-widget-toggle.md`(없어지거나 바뀐 항목 표시)

# 검증
- 실행한 명령(pos-boss가 워크트리에서 직접 재실행): `pnpm lint` · `pnpm typecheck` · `pnpm format:check` · `pnpm test`. 작업 세션 ①: 위 + `pnpm build` · `cargo fmt --check` · `cargo clippy -- -D warnings` · `cargo test`
- 결과: lint 0경고, typecheck · format 통과, Vitest 931 통과 · 5 건너뜀, build 통과, cargo test 53 통과
- 리뷰: ② 블로커 0 · 중요 1 · 사소 5, ③ 블로커 1 · 중요 5 · 사소 6 → 고친 뒤 ③ 재실행 블로커 0 · 중요 5 · 사소 12, 모두 처리(히스토리)
- 실제 창: 사용자가 Linux x11에서 `docs/test-scenarios/T25-widget-scroll-collapse.md` A1~D5 확인, 통과(2026-12-09). 실측 막대 · 0장 펼침 높이 120px로 같음
- 확인 못 한 것: Windows 항상 위 · 초점 안 빼앗기 · 터치 스크롤 · 테두리 없는 창 가장자리 크기 바꾸기 가능 여부, 연결 실패 안내(자동 테스트로만)

# 결정 사항
- 카드 상한 없음 · 화면 높이까지 늘고 안에서 스크롤 · 「+ N건」 줄 없앰 · 새 주문은 순서 자리, 스크롤 그대로 (2026-12-09 사용자 A-1 · B-1 · C-1 · D-1). 기획자 Q31을 덮어쓴다[^spec]
- 접기는 같은 구석의 항상 위 막대, 펼치기는 카드 수 높이로 복귀, 접힌 채 새 주문 · 30초 반복이면 자동 펼침, 머리 [×] 유지, 본 창이 앞이면 지금처럼 안 띄움 (2026-12-09 사용자 E-1 · F-1 · G-2 · H-1 · I-1)
- 막대의 N은 위젯 카드 전체 수(접수대기 · 제조중 · 제조완료) (2026-12-09 사용자 A-1)
- 배경: 대표님 말씀 — 현장에선 본 창보다 위젯을 더 많이 쓸 것 (2026-12-09)

# 남은 일 / 위험
- 접은 상태를 앱 재시작 뒤까지 기억하는 기능은 범위 밖
- 위젯 창을 resizable:true로 바꿔서 Windows에서 테두리 없는 창 가장자리를 끌어 높이를 바꿀 수 있을 수 있다(폭은 340 고정). Windows 실기에서 확인
- 위젯이 늘 떠 있으므로 1024 × 768에서 펼친 위젯이 본 창 오른쪽(약 356px)을 가린다. 접수대기가 있으면 30초마다 펼친다. 현장에서 불편하면 「30초 반복 때는 안 펼침」 같은 보기로 다시 정한다
- 위쪽에 새 접수대기 카드가 끼면 스크롤 숫자는 같아도 보던 카드가 아래로 밀린다(WebKitGTK 스크롤 앵커링 없음)
- ④ 봇 마지막 실행의 블로커 아님 3건(후속 후보): ① 창 최소 높이를 120으로 제한(Windows에서 가장자리로 줄일 수 있으면 막대가 잘림, tauri.conf minHeight 한 줄) ② 닫은 본 창 쪽 실패 안내가 보내기 실패 → 성공 뒤 다시 보임(실패 경로별 닫힘 상태) ③ 화면 받기 복구를 ready 전송 성공으로 판정(실제 화면을 받은 뒤 판정해야 함, 주문 없는 매장에서 다음 갱신까지 숨을 수 있음)
- 다시 켤 때 이미 있던 주문은 첫 조회 끝 신호로 펼치지만, 첫 조회가 실패하면 막대로 남고 30초 반복(접수대기 있을 때)에 펼친다

# 히스토리
- 2026-12-09T16:29+09:00 사용자 요청 · 결정 (위 결정 사항), Plane WHALEERPPO-58 등록(In Progress)
- 2026-12-09T16:29+09:00 워크트리 · 브랜치 생성, 지시서 전달 (pos-boss → t25-widget-scroll-collapse-68), 모델 Sonnet 5.5 확인
- 2026-12-09T16:36+09:00 작업 세션 구현 · ① 보고(테스트 919 통과) → pos-boss가 lint · typecheck · format · test 직접 재실행 통과, 남은 「+ N건」 주석 2곳 고침 요청 → 고침
- 2026-12-09T16:36+09:00 ② 리뷰 세션(Opus 5.5) 지시서 전달
- 2026-12-09T16:41+09:00 ② 리뷰(t25-widget-scroll-collapse-a6, Opus 5.5): 블로커 0 · 중요 1 · 사소 5. 중요(본 창이 앞이면 접힌 막대가 안 펼쳐짐) → 사용자 A-1(떠 있으면 펼침), 사소 2(막대가 자동 OFF 안내를 가림) → 사용자 B-1(막대에 「주문받기 꺼짐」), 3 · 4 · 5 고침, 6(T06 시나리오 옛 문구)은 pos-boss가 시나리오 문서에서 처리
- 2026-12-09T16:41+09:00 작업 세션 ② 지적 1~6 처리, ① 전체 통과(test 920)
- 2026-12-09T16:43+09:00 사용자 추가 결정: 켜면 위젯 늘 떠 있음(C-1 0건이면 막대 · D-1 본 창 앞 · 0건에도 유지, I-1 덮어씀 · E-1 머리 [×] 없앰 · F-1 0건 펼치면 「들어온 주문이 없습니다」) → 작업 세션에 전달. 카드 있을 때 켜면 펼친 상태는 pos-boss 판단
- 2026-12-09T16:47+09:00 작업 세션 반영 · ① 전체 통과(test 914, 바뀐 결정에 어긋나는 테스트 정리), pos-boss 재실행 확인
- 2026-12-09T16:47+09:00 ③ 리뷰 세션(Opus 5.5) 지시서 전달
- 2026-12-09T16:51+09:00 ③ 리뷰(t25-widget-scroll-collapse-00, Opus 5.5 + 하위 4개): 블로커 1(연결 실패 표시 때문에 로그아웃 · 끄기 뒤 위젯이 남음) · 중요 5 · 사소 6. 사용자 결정 A-1(화면 받기 실패 안내에 [닫기]) · B-1(막대에 연결 실패 줄) · C-1(N에서 「완료 취소」 카드 제외), 나머지 그대로 고침 지시. 블로커가 있어 고친 뒤 ③ 재실행 예정. T06 시나리오 B4 · C5 · D2는 pos-boss가 처리
- 2026-12-09T16:54+09:00 작업 세션 ③ 지적 1~12 처리, ① 전체 통과(test 921) → pos-boss 재실행 확인 → ③ 재실행 리뷰 세션(Opus 5.5) 지시서 전달
- 2026-12-09T17:00+09:00 ③ 재실행(t25-widget-scroll-collapse-25, Opus 5.5 + 하위 4개): 1차 블로커 고쳐짐 확인, 블로커 0 · 중요 5 · 사소 12. 사용자 결정 A-1(화면 받기 포기 뒤 30초 간격 계속 재시도) · B-1(첫 주문 조회 뒤 카드 있으면 펼침), 나머지 고침 지시. 1024 × 768 겹침은 실제 창에서 확인
- 2026-12-09T17:15+09:00 작업 세션 ③ 재실행 지적 처리, ① 전체 통과(test 927) → pos-boss 재실행 확인, T25 워크트리에서 앱 실행
- 2026-12-09T17:15+09:00 사용자 추가 결정: 접힌 막대 높이를 「들어온 주문이 없습니다」 줄 높이에 맞춤, 위젯 머리 · 막대에 주문받기 ON/OFF 표시(보이기만, B-1), 막대 「주문받기 꺼짐」 줄은 OFF 표시로 합침(C-1) → 작업 세션에 전달
- 2026-12-09T17:17+09:00 작업 세션 반영 · ① 전체 통과(test 930), 막대 52px = 빈 줄 52px(계산값). 연결 실패 중 막대 둘째 줄은 실패 안내가 ON/OFF 대신(작업 세션 판단, 사용자 확인 대기)
- 2026-12-09T17:25+09:00 사용자 실제 창: ① 본 창 주문받기 ON이 위젯에 안 바뀜 ② 0장 펼친 위젯 아래 빈 공간 → 작업 세션 조사: ②는 위젯 창 resizable:false라 GTK가 setSize를 무시(창 높이 200 고정) → resizable:true + 폭 340 고정, 실측 0장 104px · 막대 52px. ①은 코드 흐름 정상(실제 토글 테스트 추가), HMR로 본 창 Provider만 옛 코드였던 것으로 추정 → 재빌드 뒤 재확인 요청
- 2026-12-09T17:27+09:00 사용자 요청: 접힌 막대 높이를 펼친 0장 위젯 높이와 같게 고정(박스가 커졌다 작아졌다 하지 않게) → 작업 세션에 전달, 0장인데 스크롤 막대 보이는 것도 같이
- 2026-12-09T17:30+09:00 작업 세션 반영: WIDGET_MIN_HEIGHT 120 상수로 막대 높이 고정 · 펼친 위젯 최소 높이, 머리 컴포넌트 공유, 높이 Math.ceil로 스크롤 막대 제거, ① 전체 통과(test 931)

- 2026-12-09T17:34+09:00 사용자 실제 창 확인 완료(시나리오 A1~D5 통과, 막대 · 펼친 0장 높이 같음 확인) → pos-boss 시나리오 문서 작성 · T06 · T24 시나리오 바뀐 항목 표시 · 보고서 마무리
- 2026-12-09T17:34+09:00 사용자 "확인했어 ofk도 마무리하고 pr 리뷰까지 해" → 커밋 · PR · ④ 진행
- 2026-12-09T17:35+09:00 커밋 471815b · a9efba7 · dc0781e, 푸시, PR #6 열고 작업 요약 코멘트
- 2026-12-09T17:37+09:00 ④ PR 봇: 지적 3건(보내기 실패 [닫기] 뒤 위젯 남음 · 복구 직후 0장 + 자동 OFF면 접힘 · 본 창 쪽 실패와 막대에 [닫기] 없음), pos-boss 분류 모두 블로커 아님 → 사용자 A-1(셋 다 고침: 1은 스펙, 2 · 3은 코드) → 작업 세션에 전달
- 2026-12-09T17:45+09:00 작업 세션 ④ 지적 3건 처리, ① 전체 통과(test 934) → pos-boss 재실행 확인. 실창 높이 9분 관찰: 0장 · 막대 120px 일정, 카드 많을 때 1010px(화면 높이 한도)
- 2026-12-09T17:45+09:00 사용자 "커밋해" → defbaa8 · b6302f6 푸시, 처리 코멘트, `/review` 재실행
- 2026-12-09T17:48+09:00 ④ 봇 재실행: 앞 3건 RESOLVED, 새 지적 2건(닫은 실패 안내가 다시 눌러 실패하면 재노출 · 안내가 스크롤 목록 안이라 내려 보던 중 못 봄), 블로커 아님 → 사용자 A-1(1은 스펙, 2는 안내를 목록 밖 고정) → 작업 세션에 전달
- 2026-12-09T17:50+09:00 작업 세션 재리뷰 2건 처리(1은 코드가 이미 그 뜻이라 주석 · 스펙만, 2는 안내를 목록 밖 고정 영역으로), ① 전체 통과(test 935) → pos-boss 재실행 확인(build 포함) → 사용자 "커밋해" → 커밋 · 푸시, `/review` 재실행
- 2026-12-09T17:56+09:00 ④ 봇 재실행: 앞 2건 RESOLVED, 새 지적 「안내 잘림」(막대 120px에서 자동 OFF로 펼칠 때 고정 안내 높이가 빠짐) → pos-boss 블로커로 분류(자동 OFF는 대개 카드 0장일 때 남) → 사용자 A-1 + "끝나면 커밋하고 머지까지" → 작업 세션 재현(요청 164 vs 필요 220, 56px 모자람) · 고침(요소별 높이 합) · ① 통과(test 936) → pos-boss 재실행 확인 → 커밋 · 푸시, `/review` 재실행
- 2026-12-09T17:58+09:00 ④ 봇 재실행: 「안내 잘림」 RESOLVED, 새 지적 3건(창 최소 높이 · 실패 경로별 닫힘 · 복구 조기 판정) 모두 블로커 아님 → 사용자 지시("끝나면 커밋하고 머지까지")대로 코멘트로 남기고 남은 일에 기록, 머지 진행
- 2026-12-09T18:02+09:00 PR #6 머지 `167f1d9` · main 푸시, main에서 Windows 테스트 설치 파일 빌드
- 2026-12-09T18:02+09:00 사용자 보고서 승인(A-1) → stable, 세션 4개 종료 · 워크트리 · 브랜치 삭제, Plane WHALEERPPO-58 Done, spec-store 동기화(S-WPSHOW · F-WDGPOP · PL-PSNTFY · S-WSSETT · DC-SPWDGT · DC-SPWSET)

[^spec]: docs/specs/SPEC-desktop-widget.md 3.3 (Q31)
