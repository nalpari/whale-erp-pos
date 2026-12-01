# whale-smart-order: 매장 주문접수 프로그램

> 이 문서는 AI 코딩 에이전트(Claude Code, Codex, Cursor, Gemini 등) 공용 규칙이다. 도구별 추가 규칙은 각 도구의 설정 파일(예: `CLAUDE.md`)에 둔다.

## 프로젝트 한 줄 요약

고객 앱에서 **결제가 끝난 주문**을 매장 POS PC(Windows)에서 받아
**알림 → 접수/거부 → 주문서 출력 → 제조 완료 → 픽업 완료**까지 처리하는 설치형 프로그램.
기획서상 이름은 **"픽업오더 주문접수"**(웨일 ERP · 파트너오피스 연계)다.
대표님 프랜차이즈 매장에서 먼저 실사용(파일럿)하고, 이후 가맹점으로 확장한다.

- **개발 인원**: 1명 (이 저장소 담당자)
- **마감**: 2027년 2월 파일럿 매장 실사용
- **현재 단계** (2026-12-01): 개발 중, 모두 모의 서버 기준. T00 ~ T14 · T18 ~ T22를 `main`에 머지했다(보고서 `docs/okf/index.md`). T13 AI챗봇 인기메뉴는 1차 범위에서 빠져 탭을 숨겼다(2026-11-26). 2026-11-25 · 11-26 대표님 정책 변경은 T18 매장 취소 범위 · T19 도착 예정 시각(후속 포함) · T20 주문설정 · T21 재제조 · T22 「환불」로 반영했다. 남은 개발 태스크는 T15 자동 업데이트 · T16 설치 파일 · T17 실제 API이고, 모두 바깥 결정을 기다린다
  - **화면 기준**: 화면정의서 v0.8(`docs/references/pickup-order-screen-spec-v0.8-260717.pdf`). 화면 구성은 이 문서를 그대로 따른다. v0.8이라 내용이 더해질 수 있다.
  - 진행 기록 (2026-11-18 기준, 지난 기록): 리서치 완료. 대표님 질문지(`docs/questions/`)와 백엔드 협의 문서 3종(`docs/requests/`, `docs/proposals/`)은 초안 작성까지 끝났고, 답변·협의 결과를 기다리는 중이다. 화면정의서 v0.8을 받아 태스크 13개와 기획자 문의 52개로 정리했다(`docs/tasks/`). 기술 스택을 확정하고 T00 · T01 · T02 · T11을 구현해 `main`에 머지했다(보고서 `docs/okf/`). T02 자동 로그인과 T11 화면은 Linux 실제 창에서 확인했다. Linux에서 만든 Windows 설치 파일(`-setup.exe`)로 Windows PC에서 화면이 나오는 것을 확인했다(2026-11-17). 입력 방식은 터치스크린 우선으로 정했다. 사무실 테스트 프린터는 SEWOO SLK-TS100이다(`docs/research/test-printer-slk-ts100.md`). 공통 로그(T14)를 넣었다. 기획자 문의 54개의 답을 모두 받았다(2026-11-18, `docs/tasks/planner-answers.md`). 추가 문의 Q55~Q59는 답변 대기다. 회사 명세 보관소(spec-store, 프로젝트 `whalepos`)에 PRD · 요구사항 8 · 기능 17 · 명세 29 · 유저플로우 6 · 정책 8개를 정리했고, Plane 작업 항목 본문을 그 번호에 맞췄다(2026-11-18). 창 최소 크기 · 지원 화면은 1024 × 768이다(사용자 결정).
  - 남은 확인: Windows PC에서 설치 파일로 T01 ~ T22 체크리스트(각 OKF 보고서 「Windows 수동 체크리스트」 · `docs/test-scenarios/`)를 한 번에 본다. 절전에서 돌아온 뒤 카드 시각 · 자동 취소 경고가 맞는지도 본다(T19 후속). 화면은 Linux 실제 창 · 브라우저(`pnpm dev`)에서 확인했다. 리눅스 개발 PC(KDE Wayland)에서는 위젯 위치 · 항상 위가 무시되므로 `GDK_BACKEND=x11 pnpm tauri dev`로 켠다. 기획자 추가 문의 Q55(매장정보) · Q58(권한)은 사용자 결정으로 먼저 구현했고, 답이 다르면 고친다. 사무실 프린터 SEWOO SLK-TS100(USB + Windows 드라이버)으로 시험 인쇄를 확인했고, 실제 주문서 · 영수증 한글 · 줄바꿈 · 커팅은 Windows 체크 때 본다. T01 ~ T14 시나리오 문서 중 결과 칸이 빈 곳이 있다
  - 다음 할 일: 백엔드 PL 회의에서 실제 API 형태 · 실시간 전달 방식을 정한다(요청 문서 `docs/requests/backend-api-request.md` 8장). 그 뒤 T17로 모의 서버를 실제 API로 바꾸고, `arrivalAt` · `autoCancelAt` 빈 값 처리와 서버 자동 취소를 확인한다. T15 자동 업데이트는 Q57 담당자 결정(2026-12-01: 켤 때만 무조건 설치, 켜져 있는 동안은 띠로 안내)으로 정책이 정해졌다. T16은 코드 서명 인증서 결정을 기다린다. 기획자 Q68(재제조 · 취소 비용 부담)은 보류했다(2026-12-01 담당자 결정)

## 범위

**만드는 것**
- POS PC에 설치하는 Windows 프로그램 (기존 POS와 별개로 실행)
- 로그인: 점포번호 계정(점포코드 + 매장 프로그램 비밀번호, 자동 로그인)과 웨일ERP 계정(아이디 + 비밀번호 + 점포코드). PC 한 대가 점포 하나를 맡고, 로그인한 점포의 주문만 표시 (기획자 Q09)
- 주문받기 ON/OFF (헤더). 픽업 상태(여유 · 보통 · 혼잡)는 Lite 범위에서 뺐다 (기획자 Q02)
- 백엔드에서 주문 실시간 수신(방식은 협의 중), 재연결 시 놓친 주문 다시 받기
- 주문 상태 변경을 백엔드 API로 회신
- 주문서·영수증 프린터 출력 (프린터 최대 3대)
- 바탕화면 주문 알림 위젯과 알림음
- 주문내역 조회 (오늘·어제·이번 달·최근 한 달, 결제정보 포함. 기획자 Q34)
- 매장정보 편집, 메뉴품절 설정 (고객 앱에 보이는 값을 고치는 화면만). AI챗봇 인기메뉴 설정은 고객 앱의 AI 주문이 빠져 1차 범위에서 뺌(2026-11-26 재영). 만들어 둔 탭은 숨겼다
- 자동 업데이트

**만들지 않는 것**: 범위를 넓히기 전에 반드시 사용자에게 먼저 묻는다
- 고객 앱, 결제·환불, 고객 알림 발송 → 앱 팀 / 백엔드 팀 담당
- 백엔드 API 서버 → 백엔드 팀 담당 (요청 문서: `docs/requests/backend-api-request.md`)
- 기존 POS 프로그램과의 연동
- KDS, 픽업 호출 모니터(DID), 컵 라벨, 재고/BOM, 정산, 본사 관리 화면, 배달앱 연동
- AI 챗봇 자체, 한 달보다 이전 주문내역 조회(웨일ERP 담당, 기획자 Q34)

## 미결정 사항 (추측해서 정하지 말 것)

| 항목 | 상태 | 영향 |
|---|---|---|
| 프린터 모델·연결 방식, 전용 프린터 여부 | 대표님 확인 대기. 화면정의서는 Windows 드라이버로 설치된 프린터를 목록에서 고르는 방식을 전제한다(p.19). 출력 실패 처리는 기획자가 정했다(Q47: 접수는 그대로, 경고음 · 빨간 띠 · 「미출력」 꼬리표) | 출력 방식 (드라이버 vs 포트 직접) |
| 주문 실시간 전달 방식 (WebSocket / SSE / 롱 폴링 / 짧은 폴링 / MQTT)과 서버 측 담당 | 백엔드 PL 회의 대기 (`docs/proposals/realtime-delivery-options.md`) | 수신 모듈 (화면은 무관) |
| 백엔드 API 형태 (엔드포인트, 상태명) | 백엔드 팀 협의 전. 화면정의서로 요청 범위가 늘었다(`docs/requests/backend-api-request.md` 7장) | 통신 계층 |

위 항목에 기대는 작업을 할 때는 **가정임을 명시**하고, 확정되면 이 표를 갱신한다.

## 확정 사항

| 항목 | 결정 | 결정일 | 비고 |
|---|---|---|---|
| Windows 7 지원 | **지원하지 않는다.** Windows 10 이상만 지원 | 2026-11-16 (담당자) | 파일럿 매장 PC의 실제 Windows 버전은 아직 확인하지 못했다. Windows 7이면 PC 교체가 필요하다 (`docs/questions/ceo-store-environment.md` Q1, Q2) |
| 기술 스택 | **Tauri v2 (Rust) + Vite + React** | 2026-11-16 (담당자) | Next.js는 쓰지 않는다. 화면 내장 방식에서는 서버 기능을 쓸 수 없어 Vite가 더 단순하다 |
| 화면 배포 방식 | **화면 내장(A-2).** 화면 파일을 설치 파일에 넣고, 수정은 Tauri 자동 업데이트로 배포 | 2026-11-16 (담당자) | 화면용 웹 서버를 두지 않는다. 비교 근거는 `docs/proposals/ui-delivery-options.md`. 매장이 늘어 즉시 반영이 필요해지면 원격 웹(A-1)을 다시 검토한다 |
| 입력 방식 | **터치스크린 우선.** 손가락으로 누르는 것을 기본으로 화면과 버튼을 크게 만들고, 마우스는 보조로 지원한다 | 2026-11-17 (담당자) | 파일럿 매장 PC가 실제로 터치스크린인지는 아직 확인하지 못했다. 버튼 크기는 화면정의서를 따르고, 손가락으로 누르기에 작아 보이는 버튼은 기획자에게 묻는다. 이미 만든 T01 · T02 화면은 Windows 터치 테스트에서 문제가 나온 곳만 고친다 |
| 기획자 답변 | **54개 모두 확정으로 본다.** "(제안)"으로 시작하는 답도 구현 기준으로 쓴다 | 2026-11-18 (담당자) | 원문 `docs/tasks/planner-answers.md`. 화면정의서와 다르면 답변을 따른다. 이미 머지한 태스크는 원래 Plane 작업 항목을 다시 열어 고친다 |
| 주문 정책 변경 (대표님) | ① 매장은 **픽업완료 전까지**(제조완료 포함) 주문을 취소할 수 있다(같은 날 Q63 답 뒤 담당자 결정으로 **픽업완료 뒤에도 결제한 날 0시 전까지**로 넓힘, 고객센터는 없음). 고객 앱 취소는 지금처럼 접수대기에서만 ② 고객이 **도착 시각**을 5분 단위로 고른다(Q26 픽업 예정 선택지를 대신함). 가장 이른 값은 매장이 정한 최소값(예: 15분이면 15 · 20 · 25분 …). 도착 시각을 영수증에 찍는다 ③ 미접수 **자동 취소 시간**을 매장이 정한다: 5~30분, 5분 단위, 기본 15분 ④ ②의 최소값과 ③은 매장 프로그램 **환경설정**에서 두 계정 모두 바꾼다 ⑤ (2026-11-26 대표님 결정) **0시 자동 픽업완료를 하지 않는다.** 0시가 지나도 제조중 · 제조완료 주문은 다음 날 첫 탭에 그대로 남고 매장이 [픽업완료]나 [주문취소]로 정리한다 | 2026-11-25 · 11-26 (대표님 결정, 담당자 전달) | Q17 · Q20 · Q26 · Q63과 정책 ORD-04 · ORD-05를 이 결정으로 바꾼다. 클레임은 Q60~Q69 담당자 결정(2026-11-25, `docs/tasks/planner-answers.md` 끝)으로 정했다: 부분 취소 · 교환 없음, [재제조] 버튼, 환불되면 상태 「환불」. 0시 자동 픽업완료 표시(Q65)는 ⑤로 해당 없음. Q21의 0시 자동 픽업완료도 ⑤로 바꾼다. Q68은 보류(2026-12-01) |
| AI챗봇 인기메뉴 | **1차 범위에서 뺀다.** 픽업오더 고객 앱이 AI 주문(챗봇)과 그 진입점을 1차 범위에서 빼서, POS의 짝 기능(T13)도 뺀다. 환경설정 탭만 숨기고 코드는 남긴다 | 2026-11-26 (재영 결정, 담당자 전달) | spec-store F-AIPOPM · S-AIPICK · DC-SPAIPM · R-STRINF · UF-PSTORE · PRD에 「1차 범위에서 뺌(2026-11-26 재영)」 표시. 다음 차수에 탭을 되살린다 |

## 문서 위치

| 경로 | 내용 | 신뢰도 |
|---|---|---|
| `docs/research/coffee-smart-order-admin-system.md` | 업계 전반 리서치 | **참고용.** 범위가 이 프로젝트보다 훨씬 넓고, 출처 없는 수치와 부정확한 기술 설명(ESC/POS 명령, 2PC 등)이 있음. 설계 근거로 직접 인용하지 말 것 |
| `docs/research/store-order-receiver-tech-research.md` | 이 프로젝트 범위 기술 리서치 (Win 버전 지원, Tauri v2, Next.js 정적 내보내기, 프린터 출력, 실시간 전달, 코드 서명) | 1차 출처 기반, 주장마다 출처 링크. "확인 불가" 항목은 근거로 쓰지 말 것 (2026-11-12 기준) |
| `docs/research/store-order-delivery-industry-practices.md` | 다른 서비스의 매장 주문 전달 방식 조사 (배달의민족 폴링 → MQTT → SSE, 미접수 자동 취소 규칙 등) | 회사가 직접 밝힌 자료만 근거. 매장 단말 구간이 확인된 곳은 배달의민족뿐. `[도구 요약 경유]` 표시 항목은 인용 전 링크 확인 (2026-11-16 기준) |
| `docs/research/test-printer-slk-ts100.md` | 사무실 테스트 프린터 SEWOO SLK-TS100 사양 (연결 단자, ESC/POS, 드라이버) | 한글 매뉴얼(`docs/research/SLK-TS100 USERS MANUAL_KOR.pdf`, Rev.A 04/2025) · 데이터시트(해외판) 기준. **파일럿 매장 프린터 아님.** 한글 출력 · 상태 응답은 미확인 (2026-11-17) |
| `docs/research/research-comparison.md` | 두 리서치 문서 비교, 기존 문서 활용 가이드 | 기존 문서를 볼 때 먼저 확인 |
| `docs/questions/ceo-store-environment.md` | 대표님께 드릴 질문 (매장 환경, Win7, 프린터) | 답변 기록 표 확인. Win7 미지원은 확정(Q7), 파일럿 PC의 실제 버전(Q1)은 아직 필요 |
| `docs/requests/backend-api-request.md` | 백엔드 팀 API 요청 초안 | 협의 전 초안 |
| `docs/proposals/ui-delivery-options.md` | 화면 배포 방식(A-1/A-2) 비교 문서 | **결정됨: A-2 화면 내장 (2026-11-16).** 비교 근거와 A-2의 업데이트 적용 시점(3.1절) 참고용 |
| `docs/proposals/realtime-delivery-options.md` | 주문 실시간 전달 방식 협의 문서 | 협의 전 초안 |
| `docs/reviews/2026-11-16-docs-verification.md` | 위 문서 전체에 대한 검증 보고서 (틀린 곳, 빠진 것, 방향 판단) | [확인]은 공식 문서로 확인한 사실, [판단]은 검증자 의견(출처 없음). 반영 현황은 8장 |
| `docs/meetings/backend-pl-brief.md` | 백엔드 PL 회의 준비 자료 (물을 질문, 담당자 의견, 받아 올 결정) | 담당자 메모. "내 의견" 절은 확정이 아님. 회의 후 6장 기록 칸 확인 |
| `docs/references/pickup-order-screen-spec-v0.8-260717.pdf` | 기획자가 만든 화면정의서 v0.8 (24쪽) | **화면 구성의 기준.** 설명만으로 확정되지 않는 부분은 문의 목록 참고 |
| `docs/tasks/README.md` | 화면정의서 기준 태스크 13개(T01~T13), 권장 순서, 기존 문서와 달라진 점 | 스펙 전 단계의 할 일 정리. "가정" 표시 항목은 확정 아님 |
| `docs/tasks/planner-answers.md` | 기획자 답변 54개 원문 (2026-11-18 받음) | **화면 동작의 기준.** "(제안)" 답도 확정으로 본다 (2026-11-18 담당자 결정). 화면정의서와 다르면 이 답변을 따른다 |
| `docs/tasks/planner-questions.md` | 기획자 문의 54개 (처음 보낸 52개 + 2026-11-17 추가 2개) | 질문 원문. 답변은 `docs/tasks/planner-answers.md` (기획자 아티팩트 https://claude.ai/artifact/CeRKJfncV9gJH8LJYzLvrY 에서 2026-11-18 복사해 옴. 아티팩트 답변 DB는 Claude Code에서 읽을 수 없다) |
| `docs/presentations/` | 대표님·백엔드 팀 발표 자료 | 화면정의서를 받기 전에 만든 초안 |
| `docs/test-scenarios/` | 태스크별 실제 창 테스트 시나리오 (준비 · 동작 · 기대 결과 · 확인 기록) | 모의 서버 · Linux 개발 PC 기준. 맨 위 「확인하지 못하는 것」을 먼저 볼 것 (2026-11-26~) |
| `docs/specs/` | 태스크별 스펙 (`README.md`가 목록). 구현 계획은 `docs/plans/` | 상태가 "승인"인 것만 구현 기준 |

## 핵심 설계 원칙

1. **주문 누락 0건이 최우선이다.** 실시간 수신만 믿지 않는다. 재연결·재시작 시 미확인 주문을 조회하고, 주문마다 수신 확인(ack)을 보낸다.
2. **중복 처리 방지.** 같은 주문·이벤트가 두 번 와도 한 번만 알리고 한 번만 출력한다 (`orderId`/`eventId` 기준). 상태 변경 요청에는 멱등키를 붙인다.
3. **피크타임 기준으로 생각한다.** 출근·점심 시간에 주문이 몰려도 화면·알림·출력이 밀리지 않아야 한다.
4. **점원은 바쁘다.** 화면은 배달앱 주문접수 프로그램처럼 익숙하고 단순하게. 큰 글씨, 적은 클릭, 확실한 알림음.
5. **매장 PC는 며칠씩 켜져 있다.** 메모리 누수, 토큰 만료, 연결 끊김 후 복구를 고려한다.

## 작업 방식

- **요청이 애매하거나 궁금한 점이 생기면 추측하지 말고 반드시 먼저 묻는다.**
  - 요청을 두 가지 이상으로 해석할 수 있거나, 작업에 필요한 정보(대상, 범위, 동작, 기준값 등)가 빠져 있으면 작업을 시작하기 전에 질문한다.
  - 작업 도중에 새로 생긴 의문도 마찬가지다. 그럴듯한 값을 임의로 채워 넣고 진행하지 않는다.
  - 질문할 때는 무엇이 애매한지와 가능한 선택지를 함께 제시한다.
  - **질문·확인 항목 표기 형식**: 사용자에게 확인받을 항목은 알파벳(A, B, C …)으로 번호를 붙이고, 각 항목의 보기는 숫자(1, 2, 3 …)로 제시한다. 사용자가 "A-2, B-1"처럼 답할 수 있게 한다.
    ```
    A. 실시간 연결 방식은?
       1. WebSocket (권장)
       2. SSE
    B. 주문서 출력 시점은?
       1. 접수 버튼을 누를 때
       2. 주문이 들어오자마자
    ```
  - 저장소 코드·문서를 확인해서 답할 수 있는 것은 먼저 확인하고, 그래도 모르는 것만 묻는다.
  - **작업 세션도 같은 규칙을 따른다.** 작업 세션은 애매한 점을 만나면 임의로 정하지 말고 작업을 멈춘 뒤, 무엇이 애매한지와 선택지를 지휘 세션에 보고한다. 지휘 세션은 이를 사용자에게 묻고, 답을 받아 작업 세션에 다시 맡긴다. 작업을 넘길 때 이 규칙을 지시서에 넣는다.
- **기능 구현을 마쳐도 바로 git commit · push · merge 하지 않는다.**
  - 구현과 검증(테스트·빌드)이 끝나면 작업을 멈추고, 변경 내용을 요약해 사용자에게 리뷰를 요청한다. 리뷰는 아래 "리뷰 · QA" 절차를 따른다.
  - 사용자가 리뷰 결과를 확인하고 명시적으로 요청한 경우에만 commit · push · merge 한다. 이전에 받은 승인은 다음 작업에 적용하지 않는다.
  - 작업 세션도 commit · push · merge 하지 않는다. 작업을 넘길 때 이 규칙을 지시서에 넣는다.
- **태스크 = 개발 작업의 기능 단위.** Plane을 쓰면 기능마다 작업 항목(work item) 하나로 나누고, 그 작업 항목을 태스크로 본다. 규칙·문서 수정, 리서치, 협의 문서 작성은 태스크가 아니다.
- **태스크를 하나 마칠 때마다 OKF 작업 보고서를 작성한다.** 태스크가 아닌 작업에는 쓰지 않는다. (아래 "OKF 작업 보고서" 참고)
- **응답과 문서는 한국어**로 작성한다. 코드 식별자와 커밋 type 접두는 영어.
- **사용자와의 대화는 친구처럼 반말**로 한다. 문서(`docs/` 아래, 대표님·다른 팀 전달 문서, OKF 보고서)와 커밋 메시지는 지금 문체를 그대로 쓴다.
- **`i-have-adhd` 스킬을 항상 켜 둔다.** 세션을 시작하면 `~/.agents/skills/i-have-adhd/SKILL.md`를 읽고, 그 규칙(다음 할 일을 맨 앞에, 여러 단계는 번호 목록, 매 턴 진행 상태 다시 알리기, 곁가지 줄이기, 구체적인 소요 시간)을 모든 응답에 적용한다. 사용자가 "stop adhd mode" 또는 "normal mode"라고 하기 전까지 유지한다. 위의 질문 형식(A/B + 1/2)과 리뷰 절차가 이 스킬보다 우선한다.
- 사용자는 POS·프린터 등 하드웨어 영역에 익숙하지 않을 수 있다. 기술 개념은 비유와 함께 쉽게 설명하고, 결정이 필요하면 선택지와 장단점을 표로 제시한다.
- 대표님·다른 팀에 전달할 문서는 개발 용어를 줄이고 "왜 중요한가"를 붙인다.
- 외부 사실(지원 종료 시점, 라이브러리 버전, 프린터 명령어)은 공식 문서로 확인한 뒤 쓴다. 확인하지 못했으면 그렇다고 표시한다.
- **개발은 싱글 콘솔 오케스트레이션으로 한다 (2026-11-16 확정).** 아래 "싱글 콘솔 오케스트레이션" 절과 `pos-orchestrate` 스킬을 따른다.
- 개발 단계 스킬(agent-skills)은 이 순서로 쓴다: `interview-me` → `spec-driven-development` → `planning-and-task-breakdown` → `incremental-implementation` + `test-driven-development` → 리뷰는 "리뷰 · QA (회사 방침)" 순서를 따른다

## 싱글 콘솔 오케스트레이션 (2026-11-16 확정)

사용자는 **지휘 세션 하나**에서 명령 · 승인 · "커밋해"만 한다. 구현과 ①~③ 검증 · 리뷰는 태스크마다 따로 연 **작업 세션**이 한다.

| 세션 | 이름 | 하는 일 |
|---|---|---|
| 지휘 세션 | `pos-boss` | 계획 · 워크트리 만들기 · 지시서 보내기 · 결과 확인 · OKF 보고서 · 커밋 · Plane · 문서. **코드를 직접 고치지 않는다** (워크트리 안에서는 `docs/okf/`만 쓴다) |
| 작업 세션 | Orca가 정한 이름 (예: `t11-printer-revision-d3`. 2026-11-17까지는 `pos-T<번호>`) | 태스크 하나의 구현, ① 자체 검증, ② · ③ 리뷰와 지적 고치기 |

- **지휘 세션은 태스크 계획 · 워크트리 · 작업 세션 열기 · 커밋 · PR · 머지 · 정리를 하기 전에 `pos-orchestrate` 스킬(`.agents/skills/pos-orchestrate/SKILL.md`)을 읽고 그 순서를 따른다.** 순서 · 지시서에 넣을 것 · 모델 사용 규칙이 거기 있다.

## 리뷰 · QA (회사 방침)

리뷰는 아래 순서를 따른다. 단계를 건너뛰거나 순서를 바꾸지 않는다.

> **2026-12-01 사용자 결정: ①~④를 한다.** ①은 구현 세션이, ② · ③은 단계마다 새로 연 리뷰 세션(Opus 5.5)이, ④는 GitHub `nalpari/whale-erp-pos`의 PR 봇(PR-Agent)이 한다. (2026-11-16 ~ 11-26에는 ①~③만, 2026-11-27 ~ 11-30에는 ④ `code-review:code-review` · ⑤ `ip-code-review-claude`를 새 리뷰 세션에서 했다.)

| 단계 | 시점 | 실행 | 대상 |
|---|---|---|---|
| ① 자체 검증 (**리뷰 아님, 반드시 선행**) | 구현 직후 | lint / 타입 검사 / build / 로컬 API 실동작 테스트 | 작업 중인 코드 |
| ② 커밋 전 리뷰 | 구현 뒤 커밋 전 | 새 리뷰 세션: `superpowers:requesting-code-review` | 커밋하지 않은 변경 |
| ③ PR 전 리뷰 | ② 지적을 고친 뒤 | 새 리뷰 세션: `pr-review-toolkit:review-pr` | 로컬 diff |
| — 커밋 · PR 생성 | ③ 지적을 고친 뒤 | 지휘 세션: `/ip-commit-push`로 커밋, `origin`에 브랜치를 올려 PR. **base 브랜치: `main`** | |
| ④ PR 봇 리뷰 | PR 생성 직후 (자동) | PR-Agent(`.github/workflows/pr-agent.yml`). 지휘 세션이 결과를 블로커 · 아님으로 나눠 사용자에게 보고. 다시 돌릴 때는 PR에 `/review` 댓글 | PR |
| — 코드 동결 | ④에 블로커가 없을 때 | 이후 코드 변경 금지 (변경이 필요하면 사용자에게 먼저 묻는다) | |

- ①이 통과하지 않으면 ②로 넘어가지 않는다. ①의 구체적인 명령어는 기술 스택이 확정되면 "기술 스택 / 명령어"에 적는다.
- **①은 구현한 세션에서**, **② · ③은 단계마다 새로 연 리뷰 세션에서**, **④는 PR 봇이** 실행한다(2026-12-01 변경). 리뷰 세션 지시서에는 **리뷰 대상(워크트리 · diff 범위 · 커밋 · PR 번호), 관련 스펙 구간, OKF 작업 보고서 경로, 완료 기준**을 넣는다. 지적은 구현 세션이 고치고, 같은 단계를 다시 돌리지 않고 다음 단계로 간다. 머지 블로커만은 고친 뒤 그 단계를 다시 돌리고(④는 `/review` 댓글), PR이 있으면 작업 내용 · 해결 방안을 PR 댓글로 남긴다(`pos-orchestrate` 스킬 7.5단계 4).
- 각 단계의 commit · push · PR 생성 · merge는 사용자가 명시적으로 요청한 경우에만 한다.
- 리뷰 지적 사항을 반영하면 OKF 작업 보고서 본문에 단계 번호와 함께 무엇을 고쳤는지 덧붙인다.
- 스킬 이름은 Claude Code 기준이다. 다른 도구는 같은 관점의 리뷰로 대체하되, 단계와 순서는 지킨다.
- **테스트 시나리오 문서 (2026-11-26 사용자 결정)**: 화면이 있는 태스크는 사용자가 실제 창에서 따라 할 확인 순서를 `docs/test-scenarios/T<번호>-<짧은-영어-이름>.md`로 남긴다. 나중에 회귀 테스트 시나리오로 다시 쓴다.
  - 작업 세션은 끝 보고에 실제 창 확인 순서(준비 · 동작 · 기대 결과)를 넣는다. 지휘 세션이 메뉴 이름 · 버튼 이름 · 모의 계정을 코드로 확인해 고친 뒤 문서로 쓰고, 태스크 문서 커밋에 넣는다.
  - 형식: 준비 표, 묶음별 표(ID · 동작 · 기대 결과 · 결과), 맨 아래 확인 기록 표(날짜 · 확인한 사람 · 환경 · 결과). 확인하지 못하는 것(실물 프린터 · 터치 등)을 맨 위에 적는다.
  - 사용자가 확인하면 결과 칸과 확인 기록을 채운다. OKF 보고서 「검증」에서 이 문서를 가리킨다.
- **QA는 에이전트가 수행한다.** 단, 실물 하드웨어 확인(프린터 출력물의 한글·줄바꿈·커팅, 알림음 크기 등)은 에이전트가 판단할 수 없으므로, 확인할 항목을 체크리스트로 만들어 사용자에게 요청한다. 에이전트는 가상 프린터·모의 서버로 검증 가능한 범위까지만 "통과"로 보고한다.

## 기술 스택 / 명령어

- **스택 (2026-11-16 확정)**: Tauri v2 (Rust) + Vite + React. 화면은 설치 파일에 내장한다.
- 지원 OS: Windows 10 이상.
- 프로젝트 골격: T00(WHALEERPPO-1)에서 `create-tauri-app` 4.7.5의 `react-ts` 템플릿으로 만들었다 (2026-11-16).
- 패키지 매니저: **pnpm** (12.10.1에서 확인). Node 22.12 이상의 22.x, 24.x, 26 이상 (Vitest 5.1.0의 `engines`가 `^22.12.0 || ^24.0.0 || >=26.0.0`이라 23.x · 25.x는 지원하지 않는다. 개발 PC는 v24.21.0).
- 앱 이름(productName): `픽업오더 주문접수`. 식별자(identifier): `com.whale.pickuporder.dev` (**임시값**. 바꾸면 앱 데이터 폴더가 달라진다).

### 주요 버전 (2026-11-16 설치 기준)

| 영역 | 패키지 | 버전 |
|---|---|---|
| 데스크톱 | Tauri (Rust crate `tauri`, `@tauri-apps/cli`, `@tauri-apps/api`) | crate 2.12.5 · CLI/API 2.12.4 |
| 화면 | React · React DOM | 19.3.1 |
| 빌드 | Vite · `@vitejs/plugin-react` | 8.3.8 · 6.3.0 |
| 언어 | TypeScript | 6.0.3 (`~6.0.3`로 고정. typescript-eslint 8.72.2의 peer 조건이 `>=4.8.4 <6.1.0`이라 6.1 이상(7.x 포함)은 쓰지 않는다. `^`로 바꾸지 말 것) |
| 스타일 | Tailwind CSS · `@tailwindcss/vite` | 4.3.5 |
| 테스트 | Vitest · jsdom · React Testing Library · jest-dom | 5.1.0 · 31.0.1 · 16.3.3 · 7.0.1 |
| 검사 | ESLint · typescript-eslint · Prettier | 10.15.0 · 8.72.2 · 3.10.1 |
| Rust | rustup stable 툴체인의 rustc · cargo | 1.100.0 (개발 PC, rustup 1.29.3). **버전을 고정하지 않는다**: `rust-toolchain` 파일 없이 rustup의 최신 stable을 쓴다 (2026-11-16 사용자 결정) |

### 명령어

| 명령 | 하는 일 |
|---|---|
| `pnpm install` | 의존성 설치 |
| `pnpm dev` | 화면만 브라우저로 실행 (http://localhost:1420) |
| `pnpm tauri dev` | 데스크톱 앱으로 실행 (Linux는 webkit2gtk 등 시스템 패키지 필요) |
| `pnpm build` | 타입 검사 후 화면 빌드 (`dist/`) |
| `pnpm tauri build` | 설치 파일 빌드. Windows 설치 파일은 Windows PC에서 만든다 |
| `pnpm lint` | ESLint (경고도 실패로 본다: `--max-warnings 0`) |
| `pnpm format` / `pnpm format:check` | Prettier 정리 / 검사 |
| `pnpm typecheck` | TypeScript 타입 검사 (`tsconfig.json`, `tsconfig.node.json`) |
| `pnpm test` | Vitest 한 번 실행 |
| `cd src-tauri && cargo fmt --check` | Rust 서식 검사 |
| `cd src-tauri && cargo clippy -- -D warnings` | Rust 정적 검사 (경고도 실패) |
| `cd src-tauri && cargo test` | Rust 테스트 |

- ① 자체 검증 순서: `pnpm lint` → `pnpm typecheck` → `pnpm format:check` → `pnpm test` → `pnpm build` → Rust 검사 3종.
- Rust 검사 결과 (2026-11-16, Linux 개발 PC, rustc 1.100.0): `cargo check` · `cargo fmt --check` · `cargo clippy -- -D warnings`(경고 0개) · `cargo test`(테스트 0개) 모두 통과. `pnpm tauri dev`로 창 제목과 화면 제목 "픽업오더 주문접수"를 확인했다.
- `any` 금지는 ESLint `@typescript-eslint/no-explicit-any: error`로 막는다.

### 개발 환경 준비 (Linux)

Ubuntu 26.04.1 LTS에서 확인했다 (2026-11-16). 근거: [Tauri Prerequisites](https://v2.tauri.app/start/prerequisites/) (Linux는 Debian 탭의 명령을 그대로 썼다).

1. 시스템 패키지 설치:
   ```
   sudo apt update
   sudo apt install libwebkit2gtk-4.1-dev \
     build-essential \
     curl \
     wget \
     file \
     libxdo-dev \
     libssl-dev \
     libayatana-appindicator3-dev \
     librsvg2-dev
   ```
2. rustup으로 Rust 설치 (공식 설치 스크립트, 기본 선택):
   ```
   curl --proto '=https' --tlsv1.2 https://sh.rustup.rs -sSf | sh
   ```
3. Rust 검사 도구 추가: `rustup component add rustfmt clippy`
4. `which cargo`가 `~/.cargo/bin/cargo`를 가리키는지 확인한다. 배포판 Rust 패키지(`/usr/bin/cargo`, 1.93.1)는 지우지 않고 남겨 두었으므로, rustup 쪽이 먼저 잡혀야 한다. 셸에서 배포판 쪽이 잡히면 `export PATH="$HOME/.cargo/bin:$PATH"`를 앞에 붙인다.
   - 자동 로그인 토큰을 Linux에서는 Secret Service(gnome-keyring)에 저장한다. 데스크톱에 로그인해 키링이 잠금 해제된 상태여야 하고, 잠겨 있으면 `pnpm tauri dev` 시작 때 멈추거나 잠금 해제 창이 뜰 수 있다. SSH처럼 화면 없는 환경에서는 실패할 수 있다 (T02, 2026-11-16).
5. Node(22.12 이상의 22.x · 24.x · 26 이상)와 pnpm을 준비한 뒤 `pnpm install`.

### 개발 환경 준비 (Windows, 미확인)

> 아래는 공식 문서 기준으로 정리한 것이다. **사용자가 Windows PC에서 아직 확인하지 않았다.** 근거: [Tauri Prerequisites](https://v2.tauri.app/start/prerequisites/)

1. Microsoft C++ Build Tools 설치, "Desktop development with C++" 선택
2. WebView2: Windows 10(1803 이상)에는 기본으로 들어 있다
3. Rust: `winget install --id Rustlang.Rustup` 후 `rustup default stable-msvc`
4. Node · pnpm 설치 후 `pnpm install`
5. 설치 파일: `pnpm tauri build` (`.msi`는 Windows에서만 만들 수 있다)
6. 확인할 것: productName이 한글이라 설치 파일 · 실행 파일 · 바로가기 이름도 한글이 된다. 정상 동작하는지 확인이 필요하다.

### 개발 환경 준비 (macOS, 미확인)

> 공식 문서 기준으로 정리했다. **아무도 Mac에서 확인하지 않았다.** 근거: [Tauri Prerequisites](https://v2.tauri.app/start/prerequisites/)

1. 데스크톱 앱만 만들면 Xcode 전체 대신 Xcode Command Line Tools로 된다: `xcode-select --install`
2. Rust: `curl --proto '=https' --tlsv1.2 https://sh.rustup.rs -sSf | sh` 후 `rustup component add rustfmt clippy`
3. Node(22.12 이상의 22.x · 24.x · 26 이상)와 pnpm을 준비한 뒤 `pnpm install`
4. 자동 로그인 토큰은 macOS 키체인에 저장될 것으로 보지만 확인하지 않았다 (`keyring` 크레이트 기본 설정 그대로).
5. Mac은 개발 · 화면 확인용이다. 배포 대상은 Windows뿐이다.

### Windows 설치 파일 만들기

배포 대상은 Windows 10 이상이다. 어느 PC에서 개발하든 **운영 배포용 설치 파일은 Windows에서 만든다** (`.msi`와 코드 서명은 Windows에서만 정식 지원). Linux · macOS에서 만드는 방법은 테스트용 `-setup.exe`(NSIS)를 빨리 만들 때만 쓴다. Tauri도 이 방법을 "실험적", "VM이나 CI가 안 될 때 마지막 수단"이라고 한다. 근거: [Tauri Windows Installer](https://v2.tauri.app/distribute/windows-installer/)

| 빌드하는 PC | 나오는 것 | 명령 | 확인 |
|---|---|---|---|
| Windows | `.msi`, `-setup.exe` | `pnpm tauri build` | 미확인 |
| Linux | `-setup.exe`만, 서명 없음 | 아래 "Linux에서" | **확인 (2026-11-17)** |
| macOS | `-setup.exe`만, 서명 없음 | 아래 "macOS에서" | 미확인 |

**Linux에서** (Ubuntu 26.04.1, cargo-xwin 0.23.1, clang 21.1.8에서 확인. 2026-11-17)

1. `sudo apt install nsis lld llvm clang`. clang은 공식 문서상 선택이지만, 이 프로젝트는 Windows 실행 파일에 아이콘 · 앱 정보를 넣는 `embed-resource`(Tauri 기본)가 `clang-cl`을 찾으므로 **필요하다**.
2. `rustup target add x86_64-pc-windows-msvc`
3. `cargo install --locked cargo-xwin`. 개발 PC에만 설치되는 도구다. 프로젝트 의존성(`Cargo.toml`, `package.json`)에는 들어가지 않고, 운영 배포에는 쓰지 않는다.
4. `pnpm tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc`. 처음 빌드할 때 Microsoft Windows SDK를 `~/.cache/cargo-xwin`에 내려받는다.
5. 결과물: `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/픽업오더 주문접수_<버전>_x64-setup.exe`
6. 서명이 없어서 Windows에서 실행하면 "Windows의 PC 보호" 경고가 뜬다. "추가 정보" → "실행".

**macOS에서** (공식 문서 기준, 미확인)

1. Homebrew로 `brew install nsis llvm`. 설치 안내대로 `/opt/homebrew/opt/llvm/bin`을 `PATH`에 더한다 (Apple Silicon 기준. Intel Mac 경로는 문서에 없다).
2. 3단계부터는 Linux와 같다. 문서에는 macOS용 clang 단계가 따로 없지만, Linux처럼 `clang-cl`을 못 찾으면 Homebrew llvm의 `clang-cl`이 `PATH`에 있는지 본다.

주의: 지금 앱은 모의 서버(`createMockAuthApi`, `createMockStoreStatusApi`)를 항상 쓴다 (`src/app/App.tsx`). 실제 API로 바꾸기 전 설치 파일은 테스트용이다.

## 개발 규칙 (2026-11-16 확정)

> 사용자와 정한 규칙이다. 바꿀 때는 사용자에게 먼저 묻는다. 도구의 버전과 설정 방법은 프로젝트를 만들 때(T00) 공식 문서로 확인해 "기술 스택 / 명령어"에 적는다.

### 브랜치

- **`main` + 작업 브랜치** 방식이다. `development` 브랜치는 두지 않는다.
- 작업 브랜치는 `main`에서 만들고, 이름은 `feature/WHALEERPPO-<번호>-<짧은-영어-이름>`이다. 버그 수정은 `fix/` 접두를 쓴다. 예: `feature/WHALEERPPO-2-app-shell`
- 코드 변경은 작업 브랜치에서만 한다. 작업 브랜치는 PR로 `main`에 머지한다.
- **GitHub 원격 (2026-11-27 사용자 결정)**: 로컬 저장소의 `origin`은 GitHub `nalpari/whale-erp-pos`(공개)다. `docs/` · `AGENTS.md`까지 모두 올리고, 로컬과 원격의 이력이 같다. (2026-11-23 ~ 11-27 오전에는 `docs/` · `AGENTS.md`를 뺀 필터 사본이었고, 2026-11-27에 로컬 `main`으로 한 번 덮어써 맞췄다.)
  - 작업 브랜치는 `git push -u origin <브랜치>`로 올려 PR을 만들고, `main`은 로컬 머지 뒤 `git push origin main`으로 올린다(`pos-orchestrate` 스킬 7.5단계).
  - 강제 푸시 · GitHub Merge 버튼은 쓰지 않는다. 공개 저장소이므로 비밀값 · 실제 개인정보를 커밋하지 않는다.

### 코드 스타일

- **TypeScript**: 엄격 모드(strict). `any`는 쓰지 않는다. 타입을 모르면 `unknown`으로 받고 좁힌다.
- **검사·정리**: 화면은 ESLint + Prettier, Rust는 rustfmt + clippy. 경고를 남긴 채 리뷰 ②로 넘기지 않는다.
- **스타일링**: Tailwind CSS.
- **터치 우선 (2026-11-17)**: 손가락 탭으로 모든 기능을 쓸 수 있어야 한다. 마우스를 올렸을 때(hover)만 보이는 기능, 오른쪽 클릭 · 더블 클릭이 필요한 기능은 만들지 않는다.
- **이름**: React 컴포넌트 파일은 PascalCase, 그 밖의 파일·폴더는 kebab-case. 코드 식별자는 영어.
- **주석**: 한국어. 코드가 "무엇을" 하는지보다 "왜" 그렇게 하는지를 적는다.

### 구조

- Tauri 기본 구조를 따른다: `src/`는 화면(React), `src-tauri/`는 Rust.
- 화면은 기능별 폴더로 나눈다: `src/features/<기능>/` (예: `login`, `order-board`). 여러 기능이 같이 쓰는 것만 `src/shared/`에 둔다.
- 화면 상태 관리 방식(라이브러리)은 스펙 단계에서 주문 수신 구조를 보고 정한다.

### 테스트

- 화면: Vitest + React Testing Library. Rust: `cargo test`.
- `test-driven-development` 순서(실패하는 테스트 → 구현 → 정리)로 진행한다.
- 백엔드 API가 정해지기 전에는 모의 서버로 테스트한다. 모의 서버 응답은 가정임을 코드 주석에 적는다.

### 의존성

- 새 라이브러리를 추가하기 전에 사용자에게 묻는다. 무엇을 왜 쓰는지와 대안을 함께 말한다.

### 개인정보 · 로그

- 로그와 오류 보고에 고객 이름·연락처(휴대폰 번호 끝 4자리 검색어 포함)·카드 정보·로그인 비밀번호(매장 프로그램 비밀번호, 웨일ERP 비밀번호. T02 개편 전 코드는 대표 휴대폰 번호)를 남기지 않는다. 주문은 `orderId`로만 남긴다.
- 오류 문구 · panic 메시지에 입력값(휴대폰 번호, 점포 고유번호, 아이디, 토큰, 요청 · 응답 본문)을 넣지 않는다. 이 문구들은 그대로 로그 파일(`app.log`)과 "로그 확인" 화면에 남는다. 로그는 `src/shared/log/`의 함수로만 남긴다 (2026-11-17, T14 리뷰).

### 커밋

- 커밋 방식은 전역 규칙(`/ip-commit-push`)을 따른다.
- Plane 작업 항목에 속한 커밋은 본문 마지막 줄(공동 작성자 줄 앞)에 `Refs: WHALEERPPO-<번호>`를 적는다.

## OKF 작업 보고서

기능(태스크, Plane 작업 항목 1개)을 하나 만들 때마다 [Open Knowledge Format(OKF) v0.2](https://github.com/GoogleCloudPlatform/open-knowledge-format/blob/main/SPEC.md) 형식으로 작업 보고서를 남긴다. 보고서에는 **작업 내용, 작업 방법, 히스토리**를 반드시 담는다 (2026-11-16 사용자 결정). 나중에 "무엇을, 어떻게, 어떤 과정을 거쳐" 만들었는지 이 파일만 보고 알 수 있어야 한다.

- **위치·파일명**: `docs/okf/YYYY-MM-DD-<태스크-slug>.md` (태스크마다 파일 1개, 날짜는 시작일). 그 태스크의 워크트리(작업 브랜치)에 두고 태스크 커밋에 함께 넣는다.
- **작성 시점**: 지시서를 보낼 때 `status: draft`로 만들고, 일이 생길 때마다 "히스토리"에 한 줄씩 더한다. 구현과 검증이 끝나면 나머지 절을 채운 뒤 사용자에게 결과를 보고한다.
- **작성 주체**: 지휘 세션(`pos-boss`). 작업 세션의 보고를 그대로 옮기지 말고, 직접 확인한 검증 결과를 적는다.
- **함께 갱신**:
  - `docs/okf/index.md`: 보고서 목록. 형식은 `* [제목](./파일명.md) - 한 줄 설명`. 이 파일만 프런트매터 `okf_version: "0.2"`를 가질 수 있다.
  - `docs/okf/log.md`: 날짜별 변경 이력. 최신순, 날짜 제목은 `## YYYY-MM-DD`.
- **리뷰 후**: ② · ③ 리뷰 결과는 "히스토리"와 "검증"에 적는다. 사용자가 최종 승인하면 `verified`에 `human:<id>`와 시각을 추가하고 `status`를 `draft`에서 `stable`로 바꾼다. 리뷰에서 수정 요청이 나오면 반영한 내용을 본문에 덧붙인다.

### 템플릿

```markdown
---
type: Task Report
title: <태스크 이름>
description: <무엇을 했는지 한 문장>
tags: [<영역>, ...]
status: draft
generated:
  by: <도구>/<모델>          # 예: claude-code/claude-opus-5-5
  at: 2027-01-10T15:30:00+09:00
sources:
  - id: spec
    resource: /docs/specs/<스펙 파일>.md
    title: <관련 스펙 구간>
  - id: task
    resource: plane:<작업 항목 ID>   # 예: plane:PROJ-12
    title: <Plane 작업 항목 이름>
# 사용자 리뷰 후 추가:
# verified:
#   - by: human:<id>
#     at: 2027-01-11T10:00:00+09:00
---

# 목표
<이 태스크로 달성하려던 것, 완료 기준>

# 작업 내용
- <무엇을 만들고 바꿨는지, 사용자가 보는 결과 기준으로>

# 작업 방법
- 진행: <지휘 세션 / 작업 세션 이름, 워크트리 · 브랜치>
- 접근: <어떤 구조 · 방식으로 만들었는지, 왜 그 방식인지>
- 쓴 스킬 · 도구: <예: test-driven-development, superpowers:requesting-code-review>
- 시도했다 버린 방법: <있으면, 이유와 함께>

# 변경 파일
- `<경로>`: <무엇을 바꿨는지>

# 검증
- 실행한 명령: `<명령>`
- 결과: <통과/실패, 핵심 출력>

# 결정 사항
- <결정>: <이유>[^spec]

# 남은 일 / 위험
- <다음 태스크로 넘긴 것, 미해결 질문, 알려진 문제>

# 히스토리
<!-- 시간순. 한 줄에 한 사건. 지시서 · 보고 · 질문과 답 · 리뷰 지적과 처리 · 사용자 승인 · 커밋 -->
- 2027-01-10T09:00+09:00 지시서 전달 (pos-boss → pos-T01)
- 2027-01-10T11:20+09:00 작업 세션 질문: <내용> → 사용자 답: <내용>
- 2027-01-10T15:00+09:00 ② 리뷰: 지적 3건 → 고침 2 · 보류 1(<이유>)
- 2027-01-10T16:00+09:00 사용자 "커밋해" → 커밋 `<해시>`

[^spec]: 근거가 된 스펙 구간
```

- 필수 키는 `type` 하나지만, 이 프로젝트에서는 위 템플릿의 키를 모두 채운다(`verified`는 리뷰 후).
- 시각은 시간대를 포함한 ISO 8601 형식(`2027-01-10T15:30:00+09:00`)으로 쓴다.
- 본문의 주장이 특정 문서에 근거하면 각주 라벨을 `sources[].id`와 같게 붙인다.
