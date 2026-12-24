---
type: Task Report
title: T17 실제 API 1차 — 통신 기본 · 웨일ERP 로그인 · 토큰 자동 갱신
description: 모의 서버만 쓰던 앱에 실제 API 통신 기본을 넣고 웨일ERP 계정 로그인 · 로그아웃 · 토큰 자동 갱신을 붙인다.
tags: [api, login, session, network]
status: stable
generated:
  by: claude-code/claude-opus-5-6
  at: 2026-12-24T10:54:00+09:00
sources:
  - id: plan
    resource: /docs/plans/PLAN-real-api-login.md
    title: 구현 계획 (2026-12-24 승인)
  - id: spec
    resource: /docs/specs/SPEC-login.md
    title: 로그인 스펙
  - id: task
    resource: plane:WHALEERPPO-18
    title: T17 모의 서버 → 실제 API 교체
  - id: task-61
    resource: plane:WHALEERPPO-61
    title: T28 임시 비밀번호 안내 문구
verified:
  - by: human:yjnoh
    at: 2026-12-24T13:28:08+09:00
---

# 목표
- 실제 API 로 웨일ERP 계정이 로그인 · 로그아웃되고, 켜 둔 동안 토큰이 저절로 갱신된다. 나머지 기능은 모의 서버로 두고 하나씩 붙인다.
- 완료 기준은 계획 11장[^plan]

# 작업 내용
- 서버 주소를 넣고 켜면 웨일ERP 계정 로그인 · 로그아웃이 실제 API로 된다. 주소가 없으면 전처럼 모두 모의 서버다.
- 켜 둔 동안 토큰을 저절로 갱신한다. 서버나 인터넷이 잠깐 끊겨도 로그아웃하지 않는다. 접속이 끝나면 로그인 화면에 안내를 보이고 경고음을 한 번 낸다.
- 비밀번호 변경 대상(WHALEERPPO-61) · 미사용 계정 · 다른 처리와 겹침 · 요청 제한 안내 문구를 더했다.
- 화면 맨 위에 「시험용」 띠를 보인다. 매장용 빌드는 모의 기능이 하나라도 남아 있으면 실패한다.
- 점포번호 탭은 실제 API가 생길 때까지 서버에 붙였을 때만 숨긴다.

# 작업 방법
- 진행: 지휘 세션 pos-boss / 계획 세션(Opus 5.6) · 작업 세션 2개(Sonnet 5.6, PC가 다시 시작돼 한 번 바뀜) · 리뷰 세션 2개(Opus 5.6), 워크트리 `~/.whale-smart-pos-worktrees/T17-real-api-login` · 브랜치 `feature/WHALEERPPO-18-real-api-login`
- 접근: 통신은 Rust(`api_request`) 한 곳에서 하고 화면은 `/pickup/pos/` 경로만 넘긴다. 토큰 보관 · 갱신 · 401 재시도는 `api-client.ts`, 로그인 요청과 오류 대응은 `auth-http.ts`가 맡는다. 어떤 기능이 아직 모의인지는 `mocked-features.ts` 한 곳에 적고 빌드 검사와 테스트가 함께 본다[^plan]
- 쓴 스킬 · 도구: pos-orchestrate, test-driven-development, superpowers:requesting-code-review, pr-review-toolkit:review-pr, agent-browser
- 시도했다 버린 방법: 화면 fetch(서버 CORS 필요, 숨은 창의 타이머 제한) · tauri-plugin-http(따라오는 패키지가 많고 주소를 권한 파일에 넣어야 함)

# 변경 파일
- `src-tauri/src/api.rs`(새로) · `lib.rs` · `build.rs` · `Cargo.toml` · `Cargo.lock`: 통신 명령, crate reqwest
- `src/shared/api/` `http.ts` · `api-client.ts` · `auth-http.ts`(새로) · `auth.ts`: 전송, 토큰 관리, 실제 로그인, 오류 종류
- `src/app/` `create-apis.ts` · `mocked-features.ts`(새로) · `App.tsx`: 진짜와 모의 나누기
- `src/shared/session/device-uid.ts`(새로): PC 식별값
- `src/features/app-shell/` · `src/features/login/` · `src/shared/log/log-messages.ts`: 만료 처리, 안내 문구, 로그
- `vite.config.ts` · `tsconfig.node.json` · `src/vite-env.d.ts`: 서버 주소 · 빌드 종류 · 개발 프록시
- 문서: 계획(새로), SPEC-login · SPEC-logging · README, dev-setup, T17-real-api, AGENTS.md, status, `docs/test-scenarios/T17-real-api-login.md`(새로)

# 검증
- 실행한 명령(pos-boss가 워크트리에서 재실행): `pnpm lint` · `typecheck` · `format:check` · `test` · `build`, `cargo fmt --check` · `cargo clippy -- -D warnings` · `cargo test`
- 결과: Vitest 1128 통과 · 5 건너뜀, cargo test 64 통과, 나머지 통과. `POS_BUILD=store`와 오타(`Store`) 빌드, 내 PC 밖의 http 주소 빌드가 실패하는 것 확인
- 연동: whale-erp-api main(`12f70274`)을 복제해 일회용 PostgreSQL로 띄우고 확인. 사용자가 실제 창에서 A1 ~ A5를 봤다(`docs/test-scenarios/T17-real-api-login.md`)
- 로그: `app.log`에서 시험 아이디 · 비밀번호 · 점포코드 · 서버 주소 0건
- 리뷰: ② 블로커 0 · 중요 4 · 사소 9, ③ 블로커 0 · 중요 4 · 사소 13, ④ PR 봇 블로커 0 · 지적 4(모두 고침)
- ④에서 고친 것: 브라우저 개발의 리다이렉트 거부, http 주소는 내 PC만, 응답 도중 끊긴 갱신도 90초 쉼, 빈 토큰 · 만료된 토큰 거부. 고친 뒤 실제 창 · 내 PC API 연동은 다시 돌리지 않았다(자동 테스트만)

# 결정 사항
- 기능 하나씩 API → POS → 연동 테스트로 붙인다 (2026-12-24 사용자 A-1)
- 계획 「정한 것」 A~H 모두 추천대로 (2026-12-24 사용자)[^plan]
- 갱신이 시간 초과일 때도 90초 쉰다. 연결 실패는 30초마다 다시 한다 (2026-12-24 사용자 A-1, ③ 리뷰 지적)
- 서버 주소는 https만 받고 http는 내 PC만 된다. 개발 서버도 https다 (2026-12-24 사용자 B-1, ④ 봇 지적)

# 남은 일 / 위험
- 아직 못 본 것: 창 최소화 · 절전 뒤 유지, 경고음 소리, 개발 서버, Windows에서 켜기(시험용 설치 파일이 만들어지는 것까지만 확인)
- 만료 안내(경고음 포함)와 요청 제한 문구는 화면정의서에 없다. 기획자에게 알려야 한다
- 만료 뒤 바로 다시 로그인하면 주문받기 토글이 최대 10초 무시될 수 있다 → WHALEERPPO-64
- 점포번호 계정이 붙을 때 갱신 중 바뀐 재발급 토큰을 저장소에도 저장하는지 확인 → WHALEERPPO-66
- [웨일ERP 열기]의 주소가 임시 값이다. 매장용 빌드 전에 바꾸고 빌드 검사에도 넣는다
- 연동 테스트용 시험 자료 스크립트를 whale-erp-api `test/`에 넣는 작은 PR이 남았다
- 재발급 · 로그인 요청 제한(10분에 10번)이 실시간 주문을 붙일 때 모자랄 수 있다 → WHALEERPPO-67 전에 API 쪽과 정한다

# 히스토리
- 2026-12-24T10:37+09:00 워크트리 `~/.whale-smart-pos-worktrees/T17-real-api-login` · 브랜치 `feature/WHALEERPPO-18-real-api-login` 생성, 계획 세션(Opus 5.6) 지시서 전달
- 2026-12-24T10:46+09:00 계획 초안 보고(정할 것 8개) → pos-boss 검토 → 사용자 「추천으로 진행」(계획 승인 · crate reqwest 승인)
- 2026-12-24T10:54+09:00 계획 확정, 계획 세션 종료. 작업 세션(Sonnet 5.6) 지시서 전달
- 2026-12-24T11:05+09:00 작업 세션 중간 보고 ①(1~5단계, 시험용 Windows 빌드 됨), ②(6~8단계)
- 2026-12-24T11:35+09:00 작업 세션 구현 · ① · 내 PC 연동 테스트 보고(브라우저 · 실제 앱 로그인, 6분 수명으로 15분 유지, 서버 70초 중단 뒤 회복, 만료 화면)
- 2026-12-24T11:38+09:00 pos-boss 가 diff 를 읽고 ① 전체(lint · typecheck · format · test · build · cargo fmt · clippy · test)를 다시 돌려 통과, POS_BUILD=store 빌드가 막히는 것 확인 → ② 리뷰 세션(Opus 5.6) 지시서 전달
- 2026-12-24T11:46+09:00 ② 리뷰(Opus 5.6 + 하위 2개): 블로커 0 · 중요 4 · 사소 9 → 1~6 · 8~12 고침 지시, 7 은 WHALEERPPO-64 로 넘김, 13 은 그대로(동작 문제 없음). 변경 밖 발견: [웨일ERP 열기] 주소가 임시 값이라 매장용 전에 바꿔야 함
- 2026-12-24T12:38+09:00 PC 가 다시 시작돼(12:18) 작업 세션이 닫힘. 커밋 전 변경은 그대로, ② 지적은 아직 고치기 전 → 새 작업 세션(Sonnet 5.6)에 지적과 함께 지시서 전달
- 2026-12-24T12:42+09:00 작업 세션 ② 지적 11건 처리(vitest 1089 · cargo test 61) → pos-boss 가 고친 곳을 읽고 ① 전체를 다시 돌려 통과, POS_BUILD=store · 오타 빌드가 막히는 것 확인 → ③ 리뷰 세션(Opus 5.6) 지시서 전달
- 2026-12-24T13:02+09:00 ③ 리뷰(Opus 5.6 + 하위 6개): 블로커 0 · 중요 4 · 사소 13 → 5번(갱신 시간 초과 때 90초 쉼)은 사용자 확인, 나머지 고침 지시(16번은 일부만)
- 2026-12-24T13:05+09:00 사용자 A-1: 갱신 시간 초과 때도 90초 쉰다(연결 실패는 그대로 30초마다). 계획 7장 · SPEC-login 을 함께 맞춤 → 작업 세션에 전달
- 2026-12-24T13:06+09:00 작업 세션 ③ 지적 처리(vitest 1108 · cargo test 62) → pos-boss 가 고친 곳을 읽고 ① 전체를 다시 돌려 통과
- 2026-12-24T13:09+09:00 pos-boss 가 내 PC API 서버로 브라우저 연동 확인(로그인 5가지 · 로그아웃 · 서버가 꺼진 채 로그아웃 뒤 재로그인), 실제 앱을 띄워 사용자에게 확인 순서 전달
- 2026-12-24T13:17+09:00 사용자 실제 창 확인(A1 ~ A5) → "커밋해" → 보고서 · 시나리오 마무리, 커밋 · PR
- 2026-12-24T13:21+09:00 PR #9 의 ④ 봇 리뷰: 블로커 0 · 지적 4 → 사용자 A-1 · B-1(모두 고침, 봇은 다시 돌리지 않음) → 작업 세션에 전달
- 2026-12-24T13:25+09:00 작업 세션 ④ 지적 처리(vitest 1128 · cargo test 64) → pos-boss 가 고친 곳을 읽고 ① 전체를 다시 돌려 통과 → 커밋
- 2026-12-24T13:28+09:00 사용자 승인 → `main` 머지(`b1e6637`) · 푸시, 보고서 stable

[^plan]: 구현 계획
