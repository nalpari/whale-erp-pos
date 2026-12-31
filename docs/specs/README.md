# 스펙 목록

- 기능 지도(무엇을 어떤 순서로 만드는지)는 `docs/tasks/README.md`다. 스펙 파일 이름의 모듈 id는 아래 표를 따르고, 한 번 정하면 바꾸지 않는다.
- 스펙은 태스크를 구현하기 전에 쓰고, 사용자 승인을 받은 뒤 구현한다. 결정이 바뀌면 스펙을 먼저 고친다.

| 모듈 id | 태스크 | Plane | 스펙 | 상태 |
|---|---|---|---|---|
| `project-skeleton` | T00 프로젝트 골격 | WHALEERPPO-1 | 없음 (지시서로 진행) | 진행 중 |
| `app-shell` | T01 프로그램 틀 · 헤더 · 창 제어 | WHALEERPPO-2 | [SPEC-app-shell.md](./SPEC-app-shell.md) | 승인 (2026-11-18 개정, 기획자 답변 반영) |
| `login` | T02 로그인 | WHALEERPPO-3 | [SPEC-login.md](./SPEC-login.md) | 승인 (2026-11-18 개정, 기획자 답변 반영) |
| `settings-printer` | T11 환경설정 — 프린터설정 | WHALEERPPO-12 | [SPEC-settings-printer.md](./SPEC-settings-printer.md) | 승인 (2026-11-18 개정, 기획자 답변 반영) |
| `logging` | T14 공통 로그 · 오류 기록 | WHALEERPPO-15 | [SPEC-logging.md](./SPEC-logging.md) | 승인 (2026-11-17) |
| `order-sync` | T03 주문 수신 · 상태 동기화 | WHALEERPPO-4 | [SPEC-order-sync.md](./SPEC-order-sync.md) | 승인 (2026-11-18) |
| `order-board` | T04 주문접수 화면 | WHALEERPPO-5 | [SPEC-order-board.md](./SPEC-order-board.md) | 승인 (2026-11-18) |
| `order-summary` | T05 주문 요약 팝업 · 주문취소 팝업 | WHALEERPPO-6 | [SPEC-order-summary.md](./SPEC-order-summary.md) | 승인 (2026-11-19) |
| `desktop-widget` | T06 바탕화면 주문 알림 위젯 · 알림음 | WHALEERPPO-7 | [SPEC-desktop-widget.md](./SPEC-desktop-widget.md) | 승인 (2026-11-19) |
| `settings-widget` | T10 환경설정 — 위젯설정 · 알림음 | WHALEERPPO-11 | [SPEC-settings-widget.md](./SPEC-settings-widget.md) | 승인 (2026-11-19) |
| `order-history` | T07 주문내역 · 주문내역 상세 | WHALEERPPO-8 | [SPEC-order-history.md](./SPEC-order-history.md) | 승인 (2026-11-19) |
| `store-info` | T08 매장정보 | WHALEERPPO-9 | [SPEC-store-info.md](./SPEC-store-info.md) | 승인 (2026-11-19) |
| `soldout` | T09 메뉴품절 · 품절상품 추가 팝업 | WHALEERPPO-10 | [SPEC-soldout.md](./SPEC-soldout.md) | 승인 (2026-11-19) |
| `settings-ai-popular` | T13 환경설정 — AI챗봇 인기메뉴 설정 | WHALEERPPO-14 | [SPEC-settings-ai-popular.md](./SPEC-settings-ai-popular.md) | 승인 (2026-11-19). 1차 범위에서 뺌(2026-11-26 재영), 탭 숨김 |
| `print-forms` | T12 출력 — 주문서 · 영수증 | WHALEERPPO-13 | [SPEC-print-forms.md](./SPEC-print-forms.md) | 승인 (2026-11-19) |
| `order-summary` (개정) | T18 매장 취소 범위 넓히기 | WHALEERPPO-51 | [SPEC-order-summary.md](./SPEC-order-summary.md) 12장 | 승인 (2026-11-25, 대표님 결정) |
| `order-board` (개정) | T19 도착 예정 시각 | WHALEERPPO-52 | [SPEC-order-board.md](./SPEC-order-board.md) 12장 · print-forms 12장 | 승인 (2026-11-25, 대표님 결정) |
| `settings-order` | T20 환경설정 — 주문설정 | WHALEERPPO-53 | [SPEC-settings-order.md](./SPEC-settings-order.md) | 승인 (2026-11-25, 대표님 결정) |
| `remake` | T21 재제조 | WHALEERPPO-54 | [SPEC-remake.md](./SPEC-remake.md) · print-forms 13장 | 승인 (2026-11-25, Q62 답) |
| `order-summary` (개정) | T26 픽업완료 뒤 30분 취소 · 재제조 기한 | WHALEERPPO-59 | [SPEC-order-summary.md](./SPEC-order-summary.md) 13장 · [SPEC-remake.md](./SPEC-remake.md) 13장 | 승인 (2026-12-10, 사용자 결정) |
| `order-history` (개정) | T22 「환불」 표시 (자동 픽업완료는 2026-11-26 없앰) | WHALEERPPO-55 | [SPEC-order-history.md](./SPEC-order-history.md) 12.1 | 승인 (2026-11-25 Q66, 2026-11-26 자동 픽업완료 뺌) |

빌드 순서: `project-skeleton` → `app-shell` → `login` → `settings-printer` → `logging` → `order-sync` → `order-board` → `order-summary` → `desktop-widget` → `settings-widget` → `order-history` → `store-info` → `soldout` → `settings-ai-popular` → `print-forms`

## 매장 프로그램 API

매장 프로그램이 부르는 API는 whale-erp-api 저장소의 `src/pos`에 만든다. 스펙 파일은 이 저장소에 없고 명세 보관소(whalepos) 「문서」에 있다. 함께 쓰는 규칙은 DC-POSAPI 「매장 프로그램 API 공통 규칙」이다. Plane은 3팀 프로젝트(WHALEERP)를 쓴다.

| 모듈 id | API | Plane | 스펙 | 상태 |
|---|---|---|---|---|
| `pos-auth` | 로그인 · 재발급 · 로그아웃 | WHALEERP-830 · 831 | DC-APLOGN | 승인 (2026-12-23). 웨일ERP 계정 쪽 머지됨(2026-12-24, whale-erp-api PR #385), 점포번호 계정은 1팀 답 대기 |
| `pos-subscription` | 구독 확인과 구독 종료 | WHALEERP-832 | DC-APSUBS | 승인 (2026-12-23). 3팀 구독 서비스 전에는 임시 구현 |
| `pos-devices` | 연결 신호 · 주문받기 | WHALEERP-833 | DC-APHBAC | 승인 (2026-12-23). 머지됨(2026-12-24, whale-erp-api PR #400 · #401) |
| `pos-order-settings` | 주문설정 | WHALEERP-834 | DC-APOSET | 승인 (2026-12-23). 머지됨(2026-12-24, whale-erp-api PR #390) |
| `pos-orders` | 주문내역 목록 · 상세 | WHALEERP-835 | DC-APHIST | 승인 (2026-12-23). 주문 모양 공용 변환은 픽업 쪽 답 대기 |
| `pos-sold-out` | 메뉴품절 | WHALEERP-836 | DC-APSOLD | 설계 승인 (2026-12-23). 1팀 답 대기 |
| `pos-store-info` | 매장정보 | WHALEERP-837 | DC-APSTRI | 설계 승인 (2026-12-23). 1팀 답 대기 |

구현 계획은 `docs/plans/PLAN-<모듈 id>.md`에 둔다. 단계는 그 문서의 체크리스트로 관리하고, Plane에는 태스크 하나만 둔다.
