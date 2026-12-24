# 구현 계획: 실제 API 1차 — 통신 기본 · 웨일ERP 로그인 · 토큰 자동 갱신 (`real-api-login`, T17)

- **태스크**: T17 (Plane WHALEERPPO-18), `docs/tasks/T17-real-api.md`. 「비밀번호 먼저 변경」 안내(WHALEERPPO-61)를 함께 한다
- **스펙**: `docs/specs/SPEC-login.md` (고칠 곳은 11장)
- **API**: whale-erp-api `src/pos` 의 웨일ERP 계정 로그인 · 재발급 · 로그아웃 (머지됨, PR #385)
- **상태**: 승인 (2026-12-24, 사용자). 결정은 14장
- **근거 표시**: [실측] = 2026-12-24 에 임시 복제본과 일회용 PostgreSQL 로 직접 돌려 본 것, [코드] = 저장소 · 라이브러리 소스에서 읽은 것, 링크 = 공식 문서.

## 1. 개요

로그인 화면이 모의 서버 대신 실제 API 를 부르게 하고, 나머지 기능(2~6번)이 그대로 얹힐 통신 기본을 만든다.

- **하는 것**: 서버 통신 한 곳, 서버 주소 · 환경 구분, 웨일ERP 계정 로그인 · 로그아웃, 접근 토큰 자동 갱신, PC 식별값, 「비밀번호 먼저 변경」 안내(WHALEERPPO-61), 섞인 빌드가 매장으로 나가지 않게 막기.
- **하지 않는 것**: 점포번호 계정 로그인(API 없음), 구독 띠(WHALEERPPO-62), 주문설정 · 주문받기 · 연결 신호 · 주문내역 · 품절 · 매장정보 · 실시간 수신(2~6번).

## 2. 서버 통신 방식

### 2.1 비교

| | ① Rust HTTP (`reqwest` + 우리 명령) | ② `tauri-plugin-http` | ③ 화면 `fetch` |
|---|---|---|---|
| 서버 CORS | 필요 없음 | 필요 없음. [Rust 가 대신 보낸다](https://v2.tauri.app/plugin/http-client/) | **필요.** 지금 API 는 CORS 를 켜지 않아 사전 요청이 404 다 [실측]. Windows · Linux 웹뷰 출처와 `Authorization` 을 허용해야 한다 |
| 창 최소화 · 숨김 | 연결과 시간 제한이 Rust 에 있어 화면 타이머 제한을 받지 않는다. 주기 작업도 Rust 로 옮길 수 있다 | 연결은 Rust, 읽기와 주기 작업은 화면 타이머 | 연결 · 읽기 · 주기 작업이 모두 화면 |
| SSE (6번) | [`chunk()`](https://docs.rs/reqwest/latest/reqwest/struct.Response.html) 로 조각씩 받아 [Channel](https://v2.tauri.app/develop/calling-frontend/#channels) 로 넘긴다. [`read_timeout`](https://docs.rs/reqwest/latest/reqwest/struct.ClientBuilder.html) 이 `:ping` 이 끊긴 것을 잡는다 [실측: 1초마다 온 `:ping` 이 바로 도착했고, 멈춘 뒤 정한 시간에 시간 초과가 났다] | 된다. 화면이 조각을 하나씩 가져온다 [코드]. 읽기 시간 제한 옵션이 없어 화면이 따로 센다 | 된다. `fetch` 스트림. 끊김 감지는 화면이 따로 센다 |
| 서버 주소 | Rust 안에만 있다. 화면은 경로만 넘긴다 | 화면 코드와 권한 파일(`capabilities`)의 허용 주소에 들어간다. 저장소가 공개라 빌드 때 넣는 장치가 더 필요하다 | 화면 코드에 들어간다 |
| 코드 양 | 가장 많다. Rust 명령 하나(100줄 안팎) + 화면 쪽 얇은 함수 | 적다 | 가장 적다 |
| 테스트 | Rust 는 표준 라이브러리 `TcpListener` 로 가짜 서버, 화면은 가짜 전송 함수 | 화면에서 가짜 `fetch` | 화면에서 가짜 `fetch` |
| 새 의존성 | crate `reqwest` 하나. 잠금 파일에 TLS 관련 패키지가 함께 늘어난다 | crate + npm 패키지. `tauri-plugin-fs` · `reqwest` 0.12 · 쿠키 저장소가 따라온다 [코드] | 없음 |

### 2.2 결정: ① Rust HTTP

1. **창을 내려 둔 매장 PC 에서 가장 안전하다.** Chromium 은 5분 넘게 숨은 화면의 반복 타이머를 [1분에 한 번만](https://developer.chrome.com/blog/timer-throttling-in-chrome-88) 돌린다. 연결 신호는 15초마다 나가야 하고, API 의 결제 전 확인은 30초 안의 신호를 본다(API 공통 설계 문서). Tauri 의 `backgroundThrottling` 설정은 [Windows · Linux 에서 지원하지 않는다](https://v2.tauri.app/reference/config/). Rust 로 가면 3번에서 이 신호를 Rust 로 옮길 길이 열린다.
2. **1번부터 6번까지 한 방식이다.** 일반 요청과 SSE 가 같은 라이브러리를 쓰고, 서버에 CORS 를 부탁할 일이 없다.
3. **주소와 허용 경로를 한 곳에서 잠근다.** 화면은 `/pickup/pos/` 로 시작하는 경로만 부를 수 있고 다른 서버로는 보내지 못한다.

- 대가는 Rust 코드와 crate 하나다. 화면이 최소화 때 실제로 숨김으로 바뀌는지는 확인하지 못했다(12장). 숨김으로 바뀌지 않더라도 2 · 3 의 까닭은 남는다.
- `reqwest` 설정: `default-features = false`, `features = ["native-tls", "system-proxy"]`. 기본값인 rustls 는 [aws-lc 를 함께 빌드한다](https://github.com/seanmonstar/reqwest/blob/master/CHANGELOG.md). `native-tls` 는 [Windows 에서 SChannel, Linux 에서 OpenSSL](https://docs.rs/native-tls/latest/native_tls/) 을 써서 Windows 빌드에 C 라이브러리가 더 들지 않는다. 이 조합의 빌드 · https 요청은 Linux 에서 확인했다 [실측].

## 3. 구조

```
로그인 화면 · AppShell
  → AuthApi (인터페이스 그대로)
      → 실제 구현 auth-http.ts  : 요청 · 응답 · 오류 code 를 화면 말로 바꾼다
          → api-client.ts       : 토큰 보관 · 갱신 · 401 재시도
              → http.ts         : 전송. 앱은 Rust 명령, 브라우저 개발은 Vite 프록시
                  → api.rs      : 서버 주소 · 시간 제한 · 경로 제한
      → 모의 구현 (테스트 · 주소 없이 켠 개발)
```

- **Rust 명령 하나** `api_request({ method, path, token?, body? }) → { status, body, date }`. 상태 코드가 4xx · 5xx 여도 성공으로 돌려주고, 해석은 화면이 한다. 실패는 고정된 종류(`timeout` · `network` · `not-configured` · `invalid-request`)만 돌려준다.
- 경로가 `/pickup/pos/` 로 시작하지 않으면 보내지 않는다. 다른 곳으로 넘기는 응답(리다이렉트)은 따라가지 않는다. 전체 시간 제한은 10초다(`REQUEST_TIMEOUT_MS` 와 같음).
- `date` 는 응답의 `Date` 헤더다. PC 시계가 틀려도 남은 시간을 맞게 셈하는 데 쓴다(7장). API 응답에 이 헤더가 온다 [실측].
- **브라우저 개발(`pnpm dev`)**: Rust 가 없으므로 같은 모양의 `fetch` 전송을 쓰고, [Vite 프록시](https://vite.dev/config/server-options#server-proxy)가 `/pickup/pos` 를 서버로 넘긴다. CORS 가 필요 없고 에이전트가 브라우저로 QA 할 수 있다. 개발 빌드에만 들어간다.

## 4. 진짜와 가짜를 나눠 켜기

### 4.1 켜는 방법

- 스위치는 **서버 주소가 있느냐** 하나다. 주소가 없으면 지금처럼 모두 모의 서버, 주소가 있으면 붙인 기능만 실제 API 다. 기능별 스위치는 만들지 않는다.
- `App.tsx` 의 만들기 코드를 `src/app/create-apis.ts` 로 옮긴다. 기능을 붙일 때마다 그 기능의 줄을 실제 구현으로 바꾸고, `src/app/mocked-features.ts` 의 「아직 모의인 기능」 목록에서 뺀다.
- 1번을 마치면 목록은 주문설정 · 주문받기와 연결 신호 · 주문내역 · 품절 · 매장정보 · 점포번호 로그인 · 주문 수신이다. AI챗봇 인기메뉴는 탭을 숨긴 1차 범위 밖이라 목록에 넣지 않는다.

### 4.2 주문설정을 뗄 때(2번)의 영향

지금 `createMockOrderBackend` 는 모의 주문설정을 안에 만들어 세 곳에 쓴다: 새 주문의 자동 취소 시각, 도착 예정 시각, 픽업번호 번호대 [코드].

- 2번에서는 `OrderSettingsApiContext` 에 넣는 값만 실제 구현으로 바꾼다. 모의 주문 서버는 안에 가진 기본값(15분 · 5분 · 900~999)으로 계속 돈다. 코드가 깨지는 곳은 없다.
- 대신 **설정 화면에서 바꾼 값이 모의 주문에 나타나지 않는다.** 그 연결은 6번에서 확인한다. 개발용 [연결 끊기] 버튼도 주문설정을 실패시키지 않는다.
- 두 값을 억지로 맞추는 코드는 만들지 않는다. 6번에서 버릴 코드다.
- **3~5번 동안의 주의**: 주문받기를 실제로 켜면 개발 서버의 고객 앱에는 영업중으로 보이는데 이 앱은 아직 실제 주문을 받지 못한다. 개발 서버에서만 켜고, 시험 점포만 쓴다.

### 4.3 섞인 앱이 매장으로 나가지 않게 막기

1. 빌드 종류를 환경 변수 `POS_BUILD` 로 나눈다. **기본값은 시험용(`test`)** 이고, 매장용은 `POS_BUILD=store` 를 직접 넣어야 한다.
2. 매장용 빌드는 `vite.config.ts` 가 다음을 검사하고 하나라도 어긋나면 빌드를 멈춘다: 「아직 모의인 기능」 목록이 비어 있음, 서버 주소가 있음, 주소가 `https` 임.
3. 시험용 빌드는 화면 맨 위에 늘 「시험용 — 실제 주문을 받지 않습니다」 띠를 보인다. 파일이 잘못 전달돼도 켜면 바로 안다.
4. 목록이 실제와 어긋나지 않게, 주소가 있을 때 부른 모의 구현과 목록이 같은지 단위 테스트로 묶는다.

## 5. 서버 주소 · 환경

| 환경 | 주소 | 어떻게 넣나 |
|---|---|---|
| 모의(기본) | 없음 | 아무것도 넣지 않는다. 테스트 · 평소 개발 |
| 내 PC | `http://127.0.0.1:<포트>` | 실행할 때 `POS_API_BASE_URL=… pnpm tauri dev` |
| 개발 | 저장소에 적지 않는다 | `.env.api-dev.local` 에 적고 실행 전에 셸로 읽는다. `*.local` 은 이미 `.gitignore` 에 있다 |
| 운영 | 저장소에 적지 않는다 | 매장용 빌드를 만드는 PC 의 환경 변수. 자동 빌드를 만들면 그 저장소의 비밀값(T16) |

- 주소는 https 만 받는다. http 는 내 PC(`127.0.0.1` · `localhost` · `[::1]`)만 된다. 시험용 빌드 · 개발 실행은 `vite.config.ts` 가 멈추고, Rust 도 어긋난 주소로는 보내지 않는다. 매장용은 https 만 된다.
- 변수는 `POS_API_BASE_URL` 하나다. Rust 는 빌드 때 [`option_env!`](https://doc.rust-lang.org/std/macro.option_env.html) 로 굳히고, `build.rs` 에 [`rerun-if-env-changed`](https://doc.rust-lang.org/cargo/reference/build-scripts.html) 를 넣어 주소만 바꿔도 다시 빌드되게 한다.
- 화면에는 주소를 넘기지 않고 「주소가 있음」 여부만 Vite `define` 으로 넘긴다. `VITE_` 로 시작하는 변수는 [화면 파일에 그대로 들어가므로](https://vite.dev/guide/env-and-mode) 쓰지 않는다.
- 설치 파일을 뜯으면 주소를 찾을 수 있다. 숨기는 목적은 공개 저장소에 두지 않는 것까지다. 서버 보호는 인증이 맡는다.
- 저장소에는 변수 이름과 쓰는 법만 `docs/dev-setup.md` 에 적는다.

## 6. 로그인

### 6.1 요청 · 응답 대응

| 화면 쪽 | API | 비고 |
|---|---|---|
| `loginWithMaster(erpId, password, storeCode, device)` | `POST /pickup/pos/auth/erp-login` `{ loginId, password, storeCode, deviceUid, deviceName }` | `deviceName: string` 인자를 `device: { uid, name }` 으로 바꾼다. PC 이름은 64자까지 자른다(넘으면 400) |
| `resume(refreshToken)` | `POST /pickup/pos/auth/refresh` | 응답의 `refreshToken` 이 `null` 이면 보낸 토큰을 그대로 쓴다 |
| `logout()` (새로) | `POST /pickup/pos/auth/logout` | 접근 토큰 필요. 204 |
| `accountType: "store" \| "master"` | `accountKind: 'STORE' \| 'ERP'` | **안쪽 이름은 그대로 두고 `auth-http.ts` 에서만 바꾼다.** 이름을 바꾸면 권한 · 로그인 · 로그 · 테스트가 함께 바뀌는데 얻는 것이 없다(SPEC-login 2장과 같은 까닭) |
| `store.id` 문자열 | `store.storeId` 숫자 | 타입을 숫자로 바꾼다. 제품 코드에서 이 값을 읽는 곳은 없고, 테스트의 세션 표본만 고친다 [코드] |
| `store.code` · `store.name` | `storeCode` · `storeName` | |
| (새로) `accessTokenLifetimeMs` | `accessTokenExpiresAt`(`+09:00` 문자열)로 셈한다. 세션에는 이 시각을 두지 않는다 | 7장 |
| 쓰지 않음 | `account` · `subscription` | `subscription` 은 WHALEERPPO-62 가 쓴다 |

입력 길이는 API 한도에 맞춘다: 아이디 20자, 웨일ERP 비밀번호 128자. 넘은 입력이 `code` 없는 400 이 되어 「서버에 연결할 수 없습니다」로 보이는 일을 막는다.

### 6.2 오류 대응

| 응답 | 화면 문구 | 로그 사유 |
|---|---|---|
| 401 `INVALID_CREDENTIALS` | ! 아이디와 비밀번호가 올바르지 않습니다. | `invalid-credentials` |
| 403 `STORE_NOT_MANAGED` | 이 계정으로 관리할 수 없는 점포입니다. (없는 점포코드 · 폐점도 같다) | `store-not-managed` |
| 403 `ACCOUNT_UNAVAILABLE` | 사용이 제한된 계정입니다. 관리자에게 문의해 주세요. (API 문구, 새로) | `account-unavailable` |
| 403 `PASSWORD_CHANGE_REQUIRED` | 웨일ERP에서 비밀번호를 먼저 변경해 주세요 (API 문구, 새로. WHALEERPPO-61) | `password-change-required` |
| 409 `LOGIN_BUSY` | 다른 처리와 겹쳐 로그인하지 못했습니다. 잠시 뒤 다시 시도해 주세요. (API 문구, 새로) | `login-busy` |
| 429 `LOGIN_LOCKED` | 로그인이 잠겼습니다. 5분 뒤에 다시 시도해 주세요. | `locked` |
| 429 `code` 없음 | 로그인 시도가 많습니다. 잠시 뒤 다시 시도해 주세요. (새로, 기획자에게 알림) | `rate-limited` |
| 400 `code` 없음 | 서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요. | `bad-request` |
| 404 · 5xx · 모르는 `code` | 위와 같음 | `server-error` |
| 연결 실패 · 시간 초과 | 위와 같음 | `network` |

- 문구는 `code` 로 고르고 우리 쪽 상수를 쓴다. 서버의 `message` 를 화면이나 로그에 그대로 쓰지 않는다.
- `NOT_SUBSCRIBED` · `PASSWORD_NOT_SET` 은 지금 API 가 보내지 않는다. 설계에 있는 이름이라 대응표에는 넣어 둔다.
- 409 는 자동으로 다시 보내지 않는다. 서버가 이미 한 번 다시 시도한 결과다.
- 요청 제한은 아이디마다 10분에 10번이고 **성공한 로그인도 센다** [코드 · 실측].
- **잠금 범위가 스펙과 다르다**: 웨일ERP 계정은 PC 가 아니라 계정이 잠기고, 관리자 웹과 횟수를 함께 센다. SPEC-login 3.4 의 「그 PC만」은 점포번호 계정에만 맞는다.
- 시간 초과 뒤 서버에서는 로그인이 됐을 수 있다. 그 접속은 쓰이지 않다가 1시간 뒤 끝난다.

### 6.3 점포번호 탭

API 가 생길 때까지 숨긴다. `AuthApi.loginWithStoreCode` 를 없어도 되는 항목으로 바꾸고, 없으면 탭을 보이지 않는다. 실제 API 모드에서만 숨고 모의 서버에서는 그대로다. 5번에서 구현을 넣으면 탭이 돌아온다.

### 6.4 PC 식별값 (`deviceUid`)

- 처음 필요할 때 UUID 를 만들어 `localStorage` 에 둔다(`last-store-code.ts` 와 같은 방식). 비밀값이 아니다.
- 저장된 값이 UUID 모양이 아니면 새로 만든다. 저장소가 막혀 있으면 그 실행 동안만 메모리의 값을 쓰고 로그인은 되게 한다.
- 잃어버리면 서버에는 새 PC 로 보인다. 로그인된 접속의 PC 는 서버가 접속 기록으로 정하므로 [코드] 켜 둔 동안 어긋나지 않는다.
- [`crypto.randomUUID()`](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/randomUUID) 는 보안 출처에서만 된다. Linux 웹뷰의 `tauri://` 에서 되는지는 2단계에서 먼저 확인하고, 안 되면 `crypto.getRandomValues()` 로 만든다.

## 7. 토큰 자동 갱신

토큰은 `api-client.ts` 가 메모리에 가진다. 화면 상태(`Session`)의 토큰은 로그인 직후 넘겨주는 데만 쓰고, 그 뒤에는 읽지 않는다.

| 상황 | 동작 |
|---|---|
| 남은 시간 셈 | `accessTokenExpiresAt − 응답의 Date 헤더`. 헤더가 없으면 PC 시계 |
| 미리 갱신 | 30초마다 살펴 **3분 이하로 남으면** 갱신한다. 대략 12분에 한 번이라 웨일ERP 계정의 1시간도 계속 늘어난다. 숨은 화면에서 살피는 간격이 1분으로 늘어나도 여유가 있다 |
| 요청할 때 이미 만료 | 갱신을 기다렸다가 보낸다 |
| 요청이 401 | 갱신을 한 번 하고 같은 요청을 한 번만 다시 보낸다. 그 사이 다른 요청이 이미 갱신했으면 새 토큰으로 바로 다시 보낸다. 또 401 이면 그 요청만 실패로 끝낸다. 401 은 가드가 처리 전에 막은 것이라 다시 보내도 두 번 처리되지 않는다 |
| 동시에 여러 요청 | 진행 중인 갱신 Promise 하나를 같이 기다린다 |
| 절전에서 깨어남 | 타이머를 만료 시각에 맞춰 걸지 않고 30초마다 지금 시각과 견준다. 깨어난 뒤 첫 확인이나 첫 요청이 갱신한다. 1시간 넘게 잤으면 웨일ERP 계정은 로그인 화면이다 |
| 갱신이 401 `SESSION_EXPIRED` | 토큰을 지우고 로그인 화면으로 간다. 저장된 자동 로그인 토큰도 지운다. 「주문 중단」 요청은 보내지 않는다(토큰이 이미 죽었다). 로그인 화면에 「로그인이 만료되었습니다. 다시 로그인해 주세요.」를 보이고 경고음을 한 번 낸다(기획자에게 알림). 프로그램을 켤 때의 자동 로그인 실패는 지금처럼 안내가 없다 |
| 갱신이 연결 실패 | **로그아웃하지 않는다.** 토큰을 그대로 두고 다음 확인 때 다시 한다 |
| 갱신이 시간 초과 · 응답 도중 끊김 · 5xx · 429 · 그 밖 | 로그아웃하지 않는다. **90초 쉬고** 다시 한다. 시간 초과 · 응답 도중 끊김은 서버가 요청을 받았을 수 있다 (2026-12-24 사용자 결정). 브라우저 개발의 `fetch` 는 끊김을 가를 수 없어 연결 실패로 본다 |
| 같은 갱신 실패가 이어짐 | 처음만 로그에 남긴다. 종류 · 상태가 바뀌거나 성공한 뒤에는 다시 남긴다 |
| PC 시계가 뒤로 감 | 다음 확인 때 바로 갱신한다 |
| 로그아웃 · 다시 로그인 중에 늦게 온 갱신 결과 | 버린다(접속마다 번호를 붙여 견준다) |

- **90초 쉬는 까닭**: 재발급은 토큰마다 10분에 10번까지이고 11번째는 `code` 없는 429 다 [실측]. 쉬지 않고 다시 하면 서버가 살아난 뒤에도 스스로 막힌다.
- **로그아웃 순서**: 주문 중단(지금은 모의) → `logout` API → 토큰 삭제 → 로그인 화면. API 가 실패해도 진행한다. 접근 토큰이 만료됐으면 갱신한 뒤 보낸다.
- **프로그램 종료 · 다시시작**은 `logout` 을 부르지 않는다. 자동 로그인이 풀리면 안 된다(Q06).
- **인터넷이 1시간 넘게 끊기면** 웨일ERP 계정은 다시 로그인해야 한다. 서버 결정(마지막 사용 + 1시간)에서 나오는 결과이고 매장 프로그램이 늘릴 수 없다.
- 자동 로그인 재개(`restoreSession`)는 지금 흐름 그대로 `resume` 을 부른다. 모의 서버 시절에 저장된 토큰은 서버가 401 `SESSION_EXPIRED` 로 답해 [실측] 저절로 지워진다.

## 8. 로그에 남기지 않는 것

- 토큰 · 아이디 · 비밀번호 · 점포코드 · PC 이름 · PC 식별값 · 요청과 응답 본문 · 서버 주소를 남기지 않는다.
- **Rust**: 명령은 고정된 실패 종류만 돌려주고, `reqwest` 오류 글을 로그나 응답에 쓰지 않는다. 그 글에는 [주소가 들어갈 수 있다](https://docs.rs/reqwest/latest/reqwest/struct.Error.html) [실측: 들어간다]. 요청 구조체에 `Debug` 를 붙이지 않고, `connection_verbose` 를 켜지 않는다.
- **화면**: 새 오류 클래스의 문구는 고정 글자다. `logMessages` 에 요청 종류 · 상태 코드 · 표에 있는 `code` 만 받는 문장을 더한다. 표에 없는 `code` 는 「알 수 없음」으로 바꾼다.
- 남기는 것: 로그인 실패 사유, 토큰 갱신 실패(연결 실패 · 상태 코드), 접속 만료로 로그인 화면으로 감. 갱신 성공은 남기지 않는다(며칠 켜 두면 줄이 쌓인다).
- 확인: 표식 글자를 넣은 토큰 · 비밀번호로 단위 테스트를 돌려 로그 호출에 나오지 않는지 보고, 9.2 의 연동 테스트 뒤 `app.log` 를 검색한다.

## 9. 테스트

### 9.1 단위 · 화면 · Rust

| 대상 | 확인할 것 |
|---|---|
| `api.rs` | 경로 제한, 토큰 헤더, 4xx 를 성공으로 돌려줌, `Date` 전달, 빈 본문(204), 시간 초과, 연결 실패, 리다이렉트를 따라가지 않음, 주소 없음, 오류에 주소가 없음 |
| `http.ts` | Rust 실패 종류 → 오류 클래스, 브라우저 전송이 같은 모양을 돌려줌 |
| `api-client.ts` | 7장 표의 줄마다 하나. 가짜 시계로 미리 갱신 · 절전(시각이 크게 뜀) · 90초 쉼, 동시 요청 5개에 갱신 1번, 401 재시도 1번만, 늦은 결과 버림, PC 시계가 1시간 틀려도 맞게 갱신 |
| `auth-http.ts` | 6.1 대응, 6.2 표의 줄마다 하나, `refreshToken: null` |
| `device-uid.ts` | 처음 만들고 다음에 같은 값, 깨진 값 교체, 저장소가 막힘 |
| 로그인 화면 | 새 문구, 만료 문구, 길이 제한, 점포번호 탭 숨김 · 보임 |
| AppShell | 로그인 때 토큰 넘김, 로그아웃 순서와 API 실패, 만료되면 로그인 화면 · 만료 문구 · 경고음 한 번 · 자동 로그인 토큰 삭제, 종료 처리 중 만료돼도 종료가 이어짐 |
| `create-apis.ts` · 빌드 검사 | 주소 유무에 따른 구성, 모의 목록 일치, 매장용 빌드 거부 조건 |

### 9.2 내 PC 연동 테스트 (공용 개발 DB 를 쓰지 않는다)

1~4 는 이 순서로 실제로 되는 것을 확인했다 [실측].

1. **API 복제**: whale-erp-api 의 `main` 을 임시 폴더에 `git clone` 한다. 새 복제본에는 `.env.local` 이 없어 공용 DB 로 붙을 길이 없다. 원래 폴더에서 돌리지 않는다.
2. **일회용 DB**: `docker run --rm -d --name pos-t17-db -e POSTGRES_PASSWORD=<임시값> -p 127.0.0.1:55432:5432 postgres:18`
3. **환경 변수를 셸에 직접 넣는다**: `DATABASE_URL`(위 DB), `APP_ENV=test`, `PORT=18000`, `JWT_SECRET` · `POS_JWT_SECRET`(서로 다른 32바이트 이상 임시값), `BIZPPURIO_BASE_URL` · `BIZPPURIO_ACCOUNT` · `BIZPPURIO_PASSWORD` · `BIZPPURIO_SENDER_KEY`(형식만 맞는 가짜 값). 그다음 `corepack pnpm install` → `corepack pnpm exec prisma generate` → `corepack pnpm exec prisma migrate deploy` → `corepack pnpm exec nest build`. **`pnpm db:deploy` 는 공용 DB 에 붙으므로 쓰지 않는다.**
4. **시험 자료를 넣고 서버를 켠다**: BP 하나, 점포 둘(관리함 · 관리하지 않음), 계정 셋(정상 · 강제 비밀번호 변경 · 미사용). API 의 e2e 가 쓰는 `createBp` · `hashPassword` 를 다시 쓰는 스크립트로 넣고, 스크립트는 DB 주소가 내 PC 가 아니면 멈춘다. 비밀번호는 환경 변수로 받는다. 서버는 `node dist/main`.
   - 스크립트는 whale-erp-api 의 별도 작은 PR 로 `test/` 에 넣는다. **POS 작업 세션은 그 저장소를 고치지 않는다.** PR 이 머지되기 전에는 지휘 세션이 준 파일을 복제본의 `test/` 에 넣어 쓴다.
5. **에이전트 · 브라우저**: `POS_API_BASE_URL=http://127.0.0.1:18000 pnpm dev` 로 로그인 성공, 6.2 의 401 · 403 셋 · 400, 로그아웃을 본다. 409 는 만들기 어려워 단위 테스트로만 본다.
6. **실제 앱**: `POS_API_BASE_URL=http://127.0.0.1:18000 GDK_BACKEND=x11 pnpm tauri dev` 로 Rust 쪽을 본다.
7. **갱신**: 복제본의 접근 토큰 수명 상수를 6분으로 줄여 다시 빌드하고 15분 켜 둔다(더 줄이면 갱신이 잦아져 10분에 10번 제한에 걸린다). 갱신이 이어지는지, 서버를 1분 껐다 켜도 로그인이 유지되는지, DB 에서 접속을 끝내면 로그인 화면으로 가는지 본다.
8. **잠금 · 요청 제한**: 한 계정으로 5번 틀리면 잠긴다. 같은 아이디는 10분에 10번뿐이라 이 항목은 맨 끝에 하거나 서버를 다시 켜고 한다(횟수는 서버 메모리에 있다).
9. **정리**: 자기가 켠 서버와 `pos-t17-db` 컨테이너만 끄고 임시 폴더를 지운다. 다른 세션의 컨테이너 · 프로세스는 건드리지 않는다. `app.log` 에서 비밀번호 · 아이디 · 점포코드를 검색해 0건인지 본다. 서버 주소 · 비밀번호는 저장소의 어떤 파일에도 쓰지 않는다.

### 9.3 개발 서버에서 사용자 확인

앞서 필요한 것: 개발 서버에 PR #385 와 `pos_*` 표 · `POS_JWT_SECRET` 이 올라가 있음, 서버 주소, 시험 점포와 웨일ERP 계정.

1. `.env.api-dev.local` 을 읽고 앱을 켠다. 맨 위에 「시험용」 띠가 보인다.
2. 웨일ERP 계정으로 로그인한다. 헤더에 실제 점포명이 나온다.
3. 틀린 비밀번호 한 번, 관리하지 않는 점포코드 한 번으로 문구를 본다.
4. 로그인한 채 20분 둔다. 로그인 화면으로 가지 않는다.
5. 창을 최소화하고 20분 둔 뒤 다시 연다. 그대로다.
6. 절전 10분 뒤 깨운다. 그대로다.
7. 관리자 웹에서 그 계정의 비밀번호를 바꾼다. 늦어도 15분 안에 로그인 화면으로 간다.
8. 로그아웃하고 다시 로그인한다. 점포코드가 채워져 있다.
9. Windows 시험용 설치 파일로 2 · 5 · 6 을 다시 본다.

순서와 결과는 `docs/test-scenarios/T17-real-api-login.md` 에 남긴다(지휘 세션).

## 10. 변경 목록과 작업 순서

각 단계는 실패하는 테스트부터 쓰고, `pnpm lint` · `typecheck` · `test` 가 통과한 상태로 끝낸다. 7단계까지는 주소가 없으면 앱 동작이 지금과 같다.

| 단계 | 하는 일 | 파일 | 크기 |
|---|---|---|---|
| 1 | `AuthApi` 모양 바꾸기: `store.id` 숫자, `device` 인자, `logout`, `accessTokenLifetimeMs`, 새 오류 클래스. 모의 구현과 테스트 표본도 함께 | `src/shared/api/auth.ts`, `LoginForm.tsx`, 세션 표본을 쓰는 테스트들 | M |
| 2 | PC 식별값 | `src/shared/session/device-uid.ts`(새로), `LoginForm.tsx` | S |
| 3 | Rust 통신 명령 | `src-tauri/src/api.rs`(새로), `lib.rs`(명령 등록), `Cargo.toml` · `Cargo.lock`, `build.rs` | M |
| 3-1 | **시험용 Windows 빌드로 `reqwest` + `native-tls` 가 빌드되는지 확인**(`docs/dev-setup.md` 의 Linux 방법). 막히면 4단계로 가지 않고 지휘 세션에 보고한다 | 고치는 파일 없음 | S |
| 4 | 화면 전송과 개발 프록시 | `src/shared/api/http.ts`(새로), `vite.config.ts` | S |
| 5 | 토큰 보관 · 갱신 · 재시도 | `src/shared/api/api-client.ts`(새로) | M |
| 6 | 실제 로그인 구현 · 문구 · 로그 사유 | `src/shared/api/auth-http.ts`(새로), `login-texts.ts`, `LoginForm.tsx`(`classify` · 길이), `log-messages.ts` | M |
| 7 | AppShell 연결: 로그인 · 재개 때 토큰 넘김, 로그아웃 순서, 만료 처리 | `AppShellContext.tsx`, `app-shell-state.ts`(`session-expired`), `LoginScreen.tsx`(탭 · 만료 문구), 경고음 연결 | M |
| 8 | 진짜 · 가짜 구성, 빌드 검사, 시험용 띠 | `src/app/create-apis.ts` · `mocked-features.ts`(새로), `App.tsx`, `vite.config.ts`, `tsconfig.node.json` | M |
| 9 | ① 자체 검사 전체, 9.2 연동 테스트 | — | M |

- 중간 보고는 5단계 뒤와 8단계 뒤에 한다.
- `capabilities` 는 고치지 않는다. 앱 자체 명령은 권한 파일 없이 부를 수 있다 [코드]. `tauri.conf.json` 도 고치지 않는다.
- `token-store.ts` · `auto_login.rs` · `restore-session.ts` 의 흐름은 그대로다. 웨일ERP 토큰은 지금 코드도 저장하지 않는다.

### 2~6번이 얹히는 방법

| 차례 | 얹는 것 |
|---|---|
| 2 주문설정 | `api-client` 로 GET · PATCH 하는 `OrderSettingsApi` 구현. 칸 이름과 「바뀐 칸만 저장」만 바꾼다. 4.2 참고 |
| 3 주문받기 · 연결 신호 | 실행 ID 를 로그인마다 만든다. `sendHeartbeat` · `setAcceptingOrders` 만 실제로, 나머지 `OrderApi` 는 모의 그대로. 켤 때 OFF 요청(SPEC-order-sync 3.5-3)을 없앤다. **연결 신호 타이머를 Rust 로 옮길지는 여기서 정한다**(12장의 최소화 확인 결과로) |
| 4 주문내역 | GET 두 개. 상태 · 탭 이름과 날짜 모양 바꾸기 |
| 5 품절 · 매장정보 · 점포번호 로그인 | GET · 저장. `loginWithStoreCode` 구현을 넣으면 탭과 자동 로그인이 살아난다 |
| 6 실시간 수신 · 접수 | Rust 에 스트림 명령 하나를 더한다. 전체 시간 제한 없이 `read_timeout` 45초(`:ping` 3번), 조각은 Channel 로 넘긴다. `OrderFeed` 인터페이스에 끼우고, 토큰이 바뀌면 새 토큰으로 조용히 다시 연결한다. 끝나면 모의 목록이 비어 매장용 빌드가 열린다 |

## 11. 완료 기준 · 고칠 문서

### 완료 기준

1. 내 PC 의 실제 API 로 웨일ERP 계정이 로그인 · 로그아웃된다(브라우저와 실제 앱 둘 다).
2. 6.2 표의 문구가 모두 테스트로 확인된다.
3. 접근 토큰 수명보다 오래 켜 두어도 로그인이 유지되고, 서버가 잠깐 죽어도 로그아웃되지 않는다.
4. `SESSION_EXPIRED` 면 로그인 화면으로 간다.
5. 매장용 빌드(`POS_BUILD=store`)가 지금은 실패하고, 시험용 빌드에는 띠가 보인다.
6. 주소 없이 켜면 모든 기능이 지금처럼 모의 서버로 돈다.
7. 로그 · 저장소 · 저장소의 커밋에 8장의 값과 서버 주소가 없다.
8. ① 자체 검사 통과, ② · ③ 리뷰 완료, 9.3 사용자 확인.

### 고칠 스펙 · 문서

| 문서 | 고칠 곳 |
|---|---|
| `docs/specs/SPEC-login.md` | 3.4 문구 추가(만료 · 요청 제한은 기획자 확인 대기로 표시) · 잠금 범위, 4장 갱신과 만료, 5장 데이터(가정 → 실제), 8장의 「실제 서버 주소 연결 하지 않기」, 점포번호 탭 임시 처리 |
| `docs/specs/SPEC-logging.md` | 2.3 토큰 갱신 실패 · 접속 만료, 2.4 PC 식별값 · 서버 주소 |
| `docs/specs/SPEC-order-sync.md` | 고치지 않는다. 3번 · 6번에서 고친다 |
| `docs/tasks/T17-real-api.md` | 기능 하나씩 붙이는 순서(2026-12-24 결정) |
| `docs/specs/README.md` | `pos-auth` 줄의 「구현 중」 → 웨일ERP 계정 쪽 머지됨 |
| `docs/dev-setup.md` | `POS_API_BASE_URL` · `POS_BUILD`, 연동 테스트 절차 |
| `AGENTS.md` | 「항상 모의 서버를 쓴다」 줄, 새 환경 변수 |
| `docs/status.md` | 진행 상황, 통신 방식 결정 |

## 12. 위험 · 확인하지 못한 것

| 위험 | 영향 | 대응 |
|---|---|---|
| 섞인 앱을 매장에서 씀 | 높음 | 4.3 의 빌드 검사와 띠 |
| 3~5번 동안 실제 주문받기를 켬 | 중 | 개발 서버의 시험 점포에서만. 운영은 `/pickup` 이 닫혀 있고 매장용 빌드도 막힌다 |
| 웨일ERP 계정으로 켜 둔 매장이 긴 끊김 · 절전 뒤 로그인 화면에 머묾 | 높음(주문을 못 받음) | 만료 문구와 경고음(7장). 점포번호 로그인이 붙으면 매장은 그 계정을 쓴다 |
| 갱신 반복으로 스스로 429 | 중 | 90초 쉼 |
| 새 crate 가 Windows 교차 빌드에서 막힘 | 중 | 3-1 단계에서 바로 시험용 Windows 빌드를 한 번 만든다 |

**확인하지 못한 것**

- WebView2 에서 창을 최소화하면 화면이 숨김으로 바뀌는지. wry 는 최소화 때 WebView2 를 숨김으로 바꾸지 않고 [코드], Microsoft 는 [앱이 직접 바꾸라고](https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2controller) 안내한다. 실제 타이머 간격은 Windows PC 에서 재야 한다. 3번 전에 확인한다.
- WebKitGTK 의 숨김 때 타이머 제한. 공식 문서에서 찾지 못했다. 배포 대상이 아니라 영향은 작다.
- `reqwest` + `native-tls` 의 Windows 빌드와 실행. 의존성 목록에 OpenSSL 이 들어가지 않는 것만 확인했다.
- `reqwest` 가 매장 PC 의 프록시 설정 · 백신의 https 검사와 함께 도는지.
- 개발 서버의 주소, https 여부, PR #385 배포 여부.
- 9.2 의 7번 갱신 절차(수명 상수 줄이기, DB 에서 접속 끝내기)는 적기만 하고 돌려 보지 않았다.

## 13. API 쪽에 알릴 것

막는 문제는 없다. 1번은 API 를 고치지 않고 시작할 수 있다.

1. **재발급 요청 제한이 토큰마다 10분에 10번이다.** `okf/api/pos-auth.md` 와 openapi 에 이 숫자가 없다. 매장 프로그램은 90초 쉼으로 맞추지만, 6번에서 SSE 재연결마다 갱신이 겹치면 모자랄 수 있다. 문서에 적고, POS 경로의 한도를 올릴지 6번 전에 정하면 좋다.
2. **로그인 요청 제한도 성공까지 세어 아이디마다 10분에 10번이다.** 같은 웨일ERP 계정으로 여러 PC 가 아침에 함께 로그인하면 걸릴 수 있다. 문서에 적어 두면 좋다.
3. `PASSWORD_CHANGE_REQUIRED` 문구에만 마침표가 없다. 매장 프로그램 문구를 정할 때 함께 맞춘다.
4. Rust HTTP 로 정해 매장 프로그램용 CORS 설정은 필요 없다. 서버 팀에 알린다.
5. 시험 자료 스크립트를 `test/` 에 넣는 작은 PR 이 필요하다(지휘 세션이 맡는다).

## 14. 정한 것 (2026-12-24, 사용자)

| | 항목 | 결정 | 까닭 |
|---|---|---|---|
| A | 서버 통신 방식 | Rust HTTP. crate `reqwest` 추가 승인 | 창을 내려도 연결이 안정적이고, CORS 없이 6번 SSE 까지 한 방식이다 |
| B | 점포번호 탭 | 실제 API 모드에서는 API 가 생길 때까지 숨긴다 | 눌러서 헷갈릴 일이 없고 코드가 가장 적다 |
| C | 「비밀번호 먼저 변경」 안내 | 이번에 같이 한다(WHALEERPPO-61) | 빼면 이 계정에 「서버에 연결할 수 없습니다」라는 틀린 안내가 나온다 |
| D | 쓰던 중 접속 만료 | 로그인 화면에 「로그인이 만료되었습니다. 다시 로그인해 주세요.」 + 경고음 한 번 | 주문을 못 받는 상태를 매장이 알아채야 한다 |
| E | PC 식별값 위치 | `localStorage` | 마지막 점포코드와 같은 방식이고 Rust 코드가 늘지 않는다 |
| F | 섞인 앱 막기 | 기본 빌드는 시험용 + 맨 위 띠, 매장용은 모의 기능이 하나라도 남으면 빌드 실패 | 시험 설치 파일은 계속 만들면서 매장으로 나가는 것을 막는다 |
| G | `code` 없는 429 문구 | 「로그인 시도가 많습니다. 잠시 뒤 다시 시도해 주세요.」 | 인터넷 문제로 오해해 계속 누르지 않게 한다 |
| H | 시험 자료 스크립트 | whale-erp-api 의 `test/`, 별도 작은 PR | 그 저장소의 도우미를 바로 쓰고 표가 바뀌면 같이 고쳐진다 |
| I | 서버 주소 | https 만. http 는 내 PC 만 | 토큰 · 비밀번호가 평문으로 나가지 않게 한다 |

**기획자에게 알릴 것**: D 의 만료 문구와 경고음, G 의 요청 제한 문구는 화면정의서에 없다. 구현은 위 결정대로 하고, 답이 다르면 고친다.

**9.3 전에 받아야 할 것**: 개발 서버 주소(이 문서에 적지 않고 따로), https 여부, PR #385 배포 여부, 시험 점포와 웨일ERP 계정.
