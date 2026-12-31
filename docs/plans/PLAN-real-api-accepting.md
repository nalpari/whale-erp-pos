# 구현 계획: 실제 API 3차 — 주문받기 · 연결 신호 (`real-api-accepting`, T31)

- **태스크**: WHALEERPPO-64. 같은 PR에서 WHALEERPPO-60(연결이 끊겨도 주문받기 값 유지)을 함께 한다
- **스펙**: `SPEC-order-sync.md` 3.4 · 3.5, `SPEC-app-shell.md` 2.2 ~ 2.4 (고칠 곳은 10장)
- **API**: whale-erp-api `origin/main`의 `okf/api/pos-acceptance.md` · `src/pos/devices/`, 명세 보관소 S-APHBAC
- **상태**: 승인 (2026-12-31, 사용자). 정한 것은 12장
- **근거 표시**: [코드] = 이 저장소 · API · 라이브러리 소스에서 읽음, 링크 = 공식 문서, [추정] = 확인하지 못함. 이번에는 아무것도 실행해 보지 않았다

## 1. 개요

- **하는 것**: 주문받기 켜기 · 끄기, 15초 연결 신호, 종료 알림을 실제 API로 보낸다. 실행 ID(`runUid`)와 409 회복을 한 곳에서 다룬다. 15초는 Rust가 잰다. 한 PC에서 프로그램이 둘 켜지지 않게 한다. 모의 서버를 실제 서버 규칙에 맞춘다.
- **하지 않는 것**: 주문 조회 · 상태 변경 · 실시간 수신 · 수신 확인(다음 작업), API 서버 수정. `mocked-features.ts`에서는 `store-status`만 뺀다.
- API 서버를 고쳐야 할 것은 찾지 못했다.

## 2. 구조

```
Rust heartbeat.rs (15초마다 알림만) ─→ heartbeat-ticker.ts ─→ order-sync.ts ─┐
AppShellContext.tsx (로그인 · 토글 · 종료 · 다시시작 · 로그아웃) ─────────────┤
                                                                              ▼
                              StoreStatusApi : 지금 실행 ID · 409 회복 · 멈춤 (하나를 함께 쓴다)
                                                                              ▼
                              StoreStatusWire : 실제(store-status-http.ts) 또는 모의(orders.ts)
```

- **아래층 `StoreStatusWire`**: `heartbeat(runUid)` · `setAccepting(runUid, accepting)` → `{ accepting, autoOffReason, serverTime }`, `close(runUid)`. 409 `RUN_ENDED`는 `RunEndedError`로 던진다.
- **위층 `StoreStatusApi`**: 화면 쪽은 이것만 안다. 이름과 prop(`storeStatusApi`)을 그대로 두어 AppShell과 OrdersProvider가 지금처럼 같은 객체를 받는다.

| 함수 | 하는 일 |
|---|---|
| `begin()` | 새 실행 ID, 로그인 세대 +1, 멈춤 · 정지 · 진행 중 신호를 지운다 |
| `end()` | 이 세대의 신호와 재전송을 멈춘다. 서버에는 아무것도 보내지 않는다 (로그아웃 · 만료) |
| `heartbeat()` | 신호. 진행 중이면 새로 보내지 않고 같은 결과를 기다린다(StrictMode의 두 번째 `OrderSync`, 복구 시도). 보내지 않았으면 까닭을 돌려준다: 멈춤 `"stopped"`, 정지 `"halted"` |
| `setAcceptingOrders(on)` | 켜기 · 끄기. 저장된 값을 돌려준다 |
| `close()` | 먼저 멈춘 뒤 종료 알림을 한 번 보낸다 |
| `onHalted(listener)` | 정지가 된 순간 한 번 알린다. AppShell이 듣는다. 해제 함수를 돌려준다 |

- 객체를 만들 때 첫 실행 ID를 하나 둔다. 로그인을 거치지 않고 `initialSession`으로 시작하는 테스트를 위해서다.
- UUID는 `device-uid.ts`의 `randomUuid`를 내보내 다시 쓴다. 실행 ID는 저장하지 않고 로그에도 남기지 않는다.
- 10초 제한(`withTimeout`)은 위층이 409 재전송까지 합친 한 번에 씌운다. 시간이 지난 요청은 버린 것으로 표시해, 뒤늦게 409가 와도 다시 보내지 않는다.

### 2.1 409 회복

1. 보낸 실행 ID · 세대를 기억하고 보낸다.
2. 409면 멈춤 · 세대 · 시간 초과를 다시 본다. 하나라도 어긋나면 다시 보내지 않고 실패로 끝낸다. 만료 전 접속의 늦은 ON이 새 로그인의 실행으로 다시 나가는 일을 막는다.
3. 보낸 값이 지금 실행 ID와 같으면 새로 만든다. 단, 5분 안의 세 번째면 만들지 않고 정지한다(아래 「세는 법」). 이미 바뀌었으면 만들지 않는다. 정지가 아니면 지금 ID로 **한 번만** 다시 보낸다.
4. 다시 보낸 것이 또 409면 횟수와 상관없이 **정지**다. 신호를 더 보내지 않고 화면에 알린다(2.3).

**세는 법 (B-1)**

- **409 때문에 새로 만든 것만** 센다. 프로그램을 켤 때의 첫 ID와 `begin()`이 만든 ID는 세지 않는다. 이미 바뀐 ID로 다시 보내기만 한 409도 세지 않는다.
- 만든 시각을 기억한다. 새로 만들기 전에 5분이 지난 기록(정확히 5분 포함)을 버리고, 남은 것이 2개면 이번이 세 번째다. **세 번째 ID는 만들지도 보내지도 않고 바로 정지한다.** 그래서 5분 안에 실제로 만드는 ID는 2개까지다.
- 신호와 토글이 같은 횟수를 쓴다. 중간에 신호가 성공해도 횟수를 지우지 않는다. 지우면 15초마다 되풀이되는 409를 잡지 못한다.
- `begin()`(로그인 · 자동 로그인 · 다시시작 실패)은 횟수와 정지를 함께 지운다.
- 5분 · 3번은 상수 둘로 둔다.

- 복구 시도에서 신호가 `"halted"`면(그 자리에서 정지로 바뀐 때도) 실시간 연결 · 조회 성공만으로 연결됨으로 돌리고 정지 안내만 남긴다. `"stopped"`면 연결됨으로 돌리지 않고 다음 시도만 예약한다. 다시시작이 실패해 `begin()`한 뒤 그 시도가 복구를 마친다.
- 정지는 인터넷 끊김이 아니다. 서버가 답했으므로 실패 횟수에 세지 않는다. 끊김으로 다루면 재연결 → 신호 → 새 실행이 되풀이되고, 다른 PC가 없으면 그때마다 점포가 OFF가 된다.

### 2.2 엇갈린 응답

- 신호와 토글을 한 줄로 세우지 않는다. 세우면 느린 신호 때문에 토글이 최대 10초 늦는다.
- 규칙: **토글이 진행되는 동안과 겹친 신호의 응답은 주문받기 값 · 이유를 화면에 반영하지 않는다.** 토글을 시작할 때와 끝날 때 번호를 올리고, 신호는 보낼 때의 번호와 같고 진행 중 토글이 없을 때만 반영한다. 연결 성공 · 서버 시각은 그대로 쓴다.
- 서버 쪽 순서는 안전하다. 같은 실행의 신호는 저장값을 바꾸지 않고, 끝난 실행의 신호는 409다 [코드].
- 토글이 시간 초과로 실패했는데 서버에서는 처리됐으면 다음 신호가 실제 값으로 맞춘다.

### 2.3 정지했을 때의 화면 (A-1)

- 헤더 아래 빨간 띠: 「이 PC의 연결 신호가 멈췄습니다. 새 주문을 받을 수 없습니다. 프로그램을 다시시작해 주세요.」 닫을 수 없다. 문구는 `order-texts.ts`에 둔다.
- 경고음(`playWarning`)을 정지가 된 순간 한 번 낸다.
- 헤더 토글은 OFF로 보이고 눌리지 않는다. 토글을 누르다 정지가 됐으면 지금의 실패 토스트도 함께 보인다.
- 띠 순서는 인터넷 끊김 → 연결 신호 정지 → 자동 OFF다.
- [다시시작]이나 다시 로그인하면 풀린다. 다시시작이 실패해도 `begin()`과 함께 정지 표시를 지운다. 정지 중에도 종료 · 다시시작의 `close`와 로그아웃은 평소대로 보낸다.

### 2.4 확인창 문구 (D-1)

제목 · 버튼 · 「처리할 주문이 N건 있습니다…」 경고 줄은 그대로다. `dialog-texts.ts`의 `message`만 바꾼다.

| 확인창 | 바뀐 본문 전문 |
|---|---|
| 다시시작 | 다시 켜면 주문받기가 꺼집니다. 다른 PC가 켜져 있으면 점포의 주문받기는 그대로입니다. |
| 로그아웃 | 주문 수신이 자동으로 중단됩니다. 다른 PC가 켜져 있으면 점포의 주문받기는 그대로입니다. |
| 프로그램 종료 | 주문 수신이 자동으로 중단됩니다. 다른 PC가 켜져 있으면 점포의 주문받기는 그대로입니다. |

## 3. 요청이 나가는 순서

| 때 | 순서 |
|---|---|
| 로그인 | 토큰 넘김 → `begin()` → 로그인 화면 전환 → `OrderSync.start()`가 실시간 연결 · 조회를 **기다리지 않고** 바로 신호 → 응답을 헤더에 반영 |
| 자동 로그인 | `resume` 성공 → `restore-finished` 직전에 `begin()` → 로그인과 같다 |
| 켜 둔 동안 | Rust 알림마다 신호 하나. `heartbeatTick`은 자기가 보낸 신호가 진행 중이면 바로 돌아간다. **실패는 요청 하나에 한 번만 센다** |
| 켜기 | `PUT` → 응답의 저장값 · 이유를 반영. OFF를 먼저 보내는 처리는 없다 |
| 끄기 | 확인창 → `PUT` → 응답 반영 |
| 로그아웃 | `end()` → `/auth/logout` → 접속 멈춤 → 로그인 화면. `PUT` · `close`는 보내지 않는다 |
| 프로그램 종료 | `close()` → 접속 멈춤 → 창 없앰. 실패 · 10초 초과여도 진행 |
| 다시시작 | `close()` → 헤더 OFF → `restart_app` |
| 다시시작 실패 | 접속이 남아 있으면 `begin()`. 헤더는 OFF로 두고 다음 알림(15초 안)의 신호가 실제 값으로 맞춘다 |
| 접속 만료 | `end()` → 로그인 화면. 토큰이 죽어 아무것도 보내지 못한다. 서버에는 끊김과 같다 |
| 끊김 | 신호나 조회가 연달아 2번 실패하거나 실시간 연결이 끊김 → 띠 · 경고음 한 번. 서버의 저장값은 그대로 |
| 복구 | 실시간 연결 → 조회 → **신호 성공** → 연결됨. 응답의 값 · 이유 · 서버 시각은 평소 신호와 같은 함수로 처리한다 |

- 종료 · 다시시작 때 진행 중인 토글을 기다리지 않는다. 닫힌 실행으로 늦게 도착한 ON은 서버가 409로 막는다 [코드]. 로그아웃 뒤에 도착한 ON은 끝난 접속이라 401이다 [코드].
- 복구 때 신호를 맨 뒤에 둔다. 주문을 받지 못하는 동안 「살아 있다」고 알리지 않게 한다.

## 4. 고칠 파일

| 파일 | 고칠 것 |
|---|---|
| `src/shared/api/store-status.ts` | `StoreStatusWire` · `StoreStatusApi` · `RunEndedError`, 위층을 만드는 `createStoreStatusApi(wire)`, 모의 `createMockStoreStatusApi` |
| `src/shared/api/store-status-http.ts` (새로) | 세 경로. 응답 검사, `serverTime` 문자열 → ms, 409 → `RunEndedError`. 형식은 `order-settings-http.ts`를 따른다 |
| `src/shared/api/orders.ts` | `OrderApi`에서 `sendHeartbeat` · `getAcceptingOrders`를 뺀다. 모의 서버 규칙(5장) |
| `src/shared/session/device-uid.ts` | `randomUuid` 내보내기 |
| `src/shared/orders/order-sync.ts` | `syncAccepting` · `syncAcceptingSafely` · `acceptingReconciled` 삭제. `start` · `heartbeatTick` · `runReconnectAttempt` · `handleEvent`. 15초 `setInterval` 대신 알림 구독을 주입받는다 |
| `src/shared/orders/OrdersProvider.tsx` | 구독 함수 prop(기본값 `heartbeat-ticker`의 `subscribeHeartbeat`), 서버 값 · 이유 전달 |
| `src/shared/platform/heartbeat-ticker.ts` (새로) | Tauri면 Rust 이벤트 구독, 아니면 `setInterval`. 구독 등록이 실패해도 `setInterval`로 돈다 |
| `src/features/app-shell/AppShellContext.tsx` | `login` · 자동 로그인 · 만료 · `sendAccepting` · `confirmDialog`, `applyServerAccepting`. `stopOrdersBestEffort`는 `close()`만 부르는 함수로 바꾼다 |
| `src/features/app-shell/app-shell-state.ts` | `toggle-success` · `server-accepting`에 이유를 싣는다. 띠 조건, 정지 상태(2.3) |
| `StatusBanners.tsx` · `Header.tsx` · `OrderAcceptToggle.tsx` (`src/features/app-shell/`), `src/shared/orders/order-texts.ts` | 정지 띠, 토글 막기 (2.3) |
| `src/features/app-shell/dialog-texts.ts` | 확인창 문구 셋 (2.4) |
| `src/app/create-apis.ts` · `mocked-features.ts` · `App.tsx` | 서버가 있으면 실제 wire. 목록에서 `store-status` 제거. 알림 구독 연결 |
| `src/shared/log/log-messages.ts` | `accepting` 종류 삭제. 「실행 ID 새로 만듦」 · 「연결 신호 정지」 줄 추가(값은 남기지 않음) |
| `src/test/fakes.ts` | `createControlledStoreStatusApi`를 새 모양으로 |
| `src-tauri/src/heartbeat.rs` (새로) · `lib.rs` | 15초 알림 스레드, single-instance를 맨 먼저 등록 |
| `src-tauri/src/system.rs` · `Cargo.toml` · `Cargo.lock` | `restart_app`의 잠금 풀기, `tauri-plugin-single-instance = "2.5.5"` |

## 5. 모의 서버 규칙 (60)

- `setConnected`는 요청과 실시간 연결만 끊는다. 주문받기 값을 바꾸지 않고 `acceptingBeforeDisconnect`를 지운다.
- 마지막 실행 · 끝난 실행 목록 · 닫힘 · 다른 PC 켜짐 여부를 가진다. 새 실행의 첫 신호는 다른 PC가 없으면 OFF. 끝난 실행의 신호 · 토글은 409. `close`는 다른 PC가 없으면 OFF.
- 켜기 · 끄기는 이유를 비운다. [미접수 2건 자동 OFF]는 값과 이유를 함께 저장한다. 신호 · 새 실행 · 종료는 이유를 바꾸지 않는다.
- 테스트용으로 다른 PC가 켜져 있음 · 다른 PC가 값을 바꿈을 `dev`에 둔다. 개발용 버튼은 늘리지 않는다.
- 모의 로그아웃은 모의 주문 서버에 닿지 않아 값이 남는다. 다시 로그인하면 새 실행이라 OFF로 맞춰진다.

## 6. 지시서 1 ~ 12의 답

1. **섞인 모드의 가짜 복구 — 맞다.** `runReconnectAttempt`는 신호를 보내지 않고 실시간 연결 · 조회만 본다 [코드]. 둘 다 모의라 1초 뒤 바로 복구되고, 신호가 다시 2번 실패하면 경고음이 또 난다. 신호 성공을 `connected`의 조건으로 넣는다. 지금 테스트 「두 번 실패해 끊겼다 다시 연결돼도…」가 이 잘못된 동작을 기대하고 있다.
2. **모의 값이 헤더를 덮음 — 맞다.** `getAcceptingOrders`를 없애고 신호 응답을 쓴다. **같은 함정이 하나 더 있다**: 모의 실시간 연결의 `accepting-changed` 사건도 헤더를 덮는다. 사건의 값은 쓰지 않고, 사건이 오면 신호를 바로 보내 그 응답만 반영한다. 진행 중인 신호가 있으면 끝난 뒤 한 번 더 보낸다.
3. **첫 신호 — 맞다.** 지금은 `setInterval`뿐이라 15초 뒤다. `start()`에서 바로 보낸다.
4. **실행 ID 하나.** 로그인 액션과 자동 로그인 완료에서만 `begin()`을 부른다. 자동 로그인 확인은 StrictMode에서도 한 번만 반영된다(첫 effect의 결과는 `disposed`로 버린다) [코드]. effect와 `createOrderSync`는 실행 ID를 만들지 않는다. `handOverTokens`의 토큰 조건 **안**에 넣으면 모의 모드에서 불리지 않으므로 밖에 둔다. 409는 2.1.
5. **종료 · 다시시작 · 로그아웃 — 맞다.** `setAcceptingOrders(false)`는 다른 PC가 있어도 점포를 끈다. 3장 순서로 바꾼다. `close()`는 요청보다 먼저 멈춤을 건다. 다시시작이 실패하면 `begin()`으로 새 실행을 만든다.
6. **엇갈린 응답.** 2.2의 순서 규칙.
7. **이유와 띠.** `autoOffBanner = !accepting && 이유 있음`. 서버가 OFF · null을 답하면 띠가 없어진다. 소리는 이유가 없다가 생긴 때 한 번만 내고, 판단은 `applyServerAccepting` 한 곳에서 한다. 토글 응답도 「지난 이유」를 고쳐, 켠 뒤 다시 자동 OFF가 되면 또 울린다. 로그인 · 재시작 뒤 첫 신호 응답에 이미 이유가 있으면 띠만 보이고 소리는 내지 않는다(C-1). 위젯은 띠와 함께 저절로 펼쳐진다.
8. **`serverTime`.** `store-status-http.ts`에서 `Date.parse`로 ms로 바꾼다. 읽을 수 없으면 비워 두고, 지금의 `readServerOffset` 규칙(PC 시계 사용, 로그 한 번)을 그대로 탄다.
9. **Rust 타이머.** 7장.
10. **다시시작과 잠금 — 맞다.** 8장.
11. **만료 뒤 토글 — 맞다.** 만료 · 로그인 때 `toggleInFlightRef`를 비운다. 요청마다 표식을 두고, 끝났을 때 자기 표식이 ref와 같을 때만 화면을 바꾸고 ref를 지운다. 옛 접속의 신호는 `OrderSync`가 멈춰 있어 버려지고, 진행 중 신호도 `begin()`이 지워 새 접속이 옛 결과를 기다리지 않는다.
12. **깨지는 테스트.** 9.2.

## 7. 15초 타이머

| | ① Rust가 알리고 TS가 보냄 (채택) | ② Rust가 HTTP까지 보냄 |
|---|---|---|
| 토큰 갱신 · 409 | `api-client` · `StoreStatusApi` 한 곳 | Rust와 화면 두 곳이 토큰 · 실행 ID를 맞춰야 한다 |
| 화면이 죽었을 때 | 신호도 멈춰 고객 앱이 1분 뒤 준비중 | 주문을 아무도 못 보는데 신호가 계속 나가 결제가 통과한다 |
| 숨은 창 | 이벤트가 화면에 닿아야 한다 | 영향 없음 |

- `setup`에서 스레드 하나가 15초마다 `main` 창에만 이벤트를 보낸다. 로그인 여부는 모른다. 받을 `OrderSync`가 없으면 아무 일도 없다. `main` 창의 `core:default` 권한으로 구독할 수 있는지는 1단계에서 확인한다.
- **제때 닿는가**: Tauri 이벤트는 화면 타이머가 아니라 스크립트 실행(`ExecuteScript`)으로 온다 [코드]. [Chrome의 숨은 화면 제한](https://developer.chrome.com/blog/timer-throttling-in-chrome-88)은 `setTimeout` · `setInterval`을 다룬다. WebView2의 [일시 중지](https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2_3)는 앱이 `TrySuspend`를 불러야 하고, wry에는 그 호출이 없다 [코드]. wry는 최소화 때 웹뷰를 숨김으로 바꾸지도 않는다 [코드]. 그래서 닿을 것으로 보지만, 공식 문서에 「닿는다」는 문장은 없다 [추정]. 11장의 실측으로 확정한다.
- **`withTimeout`**: 이어지지 않은 한 번짜리 타이머라 1분 제한이 아니라 1초 단위 확인에 걸린다(위 문서). 10초가 11초쯤 되는 정도다.
- **토큰 갱신 타이머**: 30초 간격이 1분으로 늘어도 만료 3분 전부터 갱신하므로 여유가 있다. 신호 요청 자체도 만료를 보면 먼저 갱신한다 [코드].
- **30초 주문 조회**는 숨은 창에서 1분에 한 번이 될 수 있다. 주문을 실제 API로 바꾸는 다음 작업에서 정한다.

## 8. single-instance와 [다시시작]

- **잠금**: Windows는 이름 있는 뮤텍스와 숨은 창, Linux는 D-Bus 이름이다. 2.5.5부터 `cleanup_before_exit`(종료 직전)에 놓는다 [코드, [플러그인 소스](https://github.com/tauri-apps/plugins-workspace)의 `CHANGELOG`]. 그 전 판은 시점이 달라 최소 2.5.5로 적는다.
- **문제 확인**: 지금 `restart_app`은 새 프로세스를 띄운 뒤 `exit(0)`을 요청한다. 새 프로세스가 먼저 잠금을 보면 옛 창을 앞으로 부르고 스스로 꺼지고, 옛 프로세스도 이어서 끝나 프로그램이 사라진다.
- **해결**: 실행 파일 위치 확인 → `tauri_plugin_single_instance::destroy(&app)` → 새 프로세스 띄우기 → `app.exit(0)`.
  - Windows에서 뮤텍스 놓기와 창 없애기는 만든 스레드에서 해야 한다. 플러그인은 메인 스레드에서 준비되고, [async가 아닌 명령은 메인 스레드에서 돈다](https://v2.tauri.app/develop/calling-rust/). `restart_app`을 async로 바꾸지 말라는 주석을 단다.
  - `AppHandle::restart` · `request_restart`는 쓰지 않는다. 새로 띄우기에 실패해도 앱을 끝낸다 [코드].
  - **한계**: 잠금을 놓은 뒤 띄우기에 실패하면 그 실행은 잠금 없이 돈다. 플러그인에 다시 잠그는 함수가 없다. 로그를 남기고 받아들인다.
- **등록**: [맨 먼저 등록한다](https://v2.tauri.app/plugin/single-instance/). 로그 플러그인보다 앞이다. 플러그인 준비는 창을 만들기 전에 끝나므로 [코드] 두 번째 프로그램은 자동 로그인이나 신호를 보내지 못하고 꺼진다. 화면 쪽 권한 설정은 필요 없다(같은 문서).
- **콜백**: `main` 창을 `unminimize` → `show` → `set_focus`.
- **알아 둘 것**: 첫 프로그램이 멈춰 있으면 두 번째는 Windows에서 10초 기다리다 꺼진다 [코드]. 작업 관리자로 끝내야 한다. Linux에서 D-Bus가 없으면 잠금 없이 켜진다 [코드]. 식별자가 같은 개발용 앱도 한 PC에서 하나만 켜지므로, PC 두 대 시험의 한쪽은 브라우저(`pnpm dev`)로 한다.

## 9. 테스트

### 9.1 새로 쓸 것

| 대상 | 확인할 것 |
|---|---|
| `store-status.ts` | `begin`마다 새 ID, 신호 · 토글이 같은 ID. 409 → 새 ID로 한 번 재전송. 신호와 토글이 함께 409여도 새 ID는 하나. 또 409면 정지하고 신호가 더 안 나감. **횟수**: 재전송이 매번 성공해도 5분 안의 세 번째 409에서 새 ID도 재전송도 없이 정지. 첫 기록에서 5분이 지난 뒤의 409는 정지 없이 회복. `begin`의 ID와 이미 바뀐 ID로 다시 보낸 것은 세지 않음. 신호와 토글의 409를 합쳐 셈. 사이에 신호가 성공해도 횟수가 남음. `begin` 뒤에는 처음부터 셈. `onHalted`는 한 번. 멈춤 · 새 로그인 · 시간 초과 뒤의 409는 재전송 없음. 진행 중이면 신호 하나 |
| `store-status-http.ts` | 경로 · 본문, `+09:00` 변환, 깨진 시각, 이상한 응답, 409와 그 밖의 상태 코드 |
| `order-sync` | 첫 신호가 바로 나감(조회가 멈춰 있어도). 신호가 계속 실패하면 모의 연결로 복구되지 않고 경고음 한 번. 복구 때 값 반영. 정지는 끊김이 아님. 첫 신호 진행 중에 알림이 와도 실패는 1회. 끊긴 동안 409 정지면 연결됨 + 정지 안내. 끊긴 채 다시시작이 실패해도 뒤에 복구됨. 토글과 겹친 신호는 값만 버림. `accepting-changed`는 신호를 부름 |
| AppShell | 종료 · 다시시작은 `close`만, 로그아웃은 `logout`만. 다시시작 실패 뒤 새 ID. 만료 뒤 바로 로그인해도 토글이 됨, 옛 토글의 늦은 결과 무시. 이유 없는 OFF면 띠가 사라짐, 소리 한 번. 첫 응답에 이유가 있으면 띠만 있고 소리 없음. 정지하면 띠 문구 · 경고음 한 번 · 토글 막힘, 다시 로그인하면 풀림. 확인창 본문 셋이 2.4와 글자까지 같음 |
| StrictMode | 자동 로그인 뒤 신호가 두 번 나가도 실행 ID는 하나 |
| 모의 서버 | 5장의 규칙마다 하나 |
| `heartbeat-ticker.ts` | Tauri 이벤트 구독 · 해제, 등록 전에 해제, 등록 실패 시 대체 |

### 9.2 깨지는 테스트

코드를 읽고 뽑았다. 돌려 보지 않았으므로 빠진 것은 `pnpm typecheck` · `pnpm test`로 채운다.

- `OrdersProvider.test.tsx`
  - 뜻이 바뀜: 「로그인했을 때 서버가 ON이면 OFF 요청을 보내…(11장 J)」, 「처음 맞추는 사이 점원이…」, 「주문받기 상태를 맞추는 요청만 실패해도…」, 「두 번 실패해 끊겼다 다시 연결돼도 마지막 차이를…」
  - 신호 횟수 · 시점: 「로그아웃하면 수신을 멈추고…」(신호 0회 기대), 「연결 신호가 연달아 2번 실패하면…」, 「연결 신호가 응답 없이 멈추면…」
  - 신호 함수가 옮겨 감: 「조회도 연달아 실패하면…」, 「서버 시각 차이 (T26)」 묶음, 「모의 서버는 연결 신호에 자기 시각을 싣는다」
  - 값의 출처: 「끊긴 동안 서버의 주문받기가 바뀌었으면…」, 「다른 PC가 주문받기를 바꾸면…」, 「같은 자동 OFF 사건이 다시 와도…」, 「서버가 자동으로 끄면…」(소리를 AppShell이 냄)
- `orders.test.ts`: 「끊기면 요청이 실패하고 주문받기를 끄며…(11장 I)」
- `store-status.test.ts`: 둘 다
- `AppShell.test.tsx`: 로그아웃 · 프로그램 종료 · 다시시작에서 `setAcceptingOrders(false)`를 기대하거나 그 응답을 기다리는 것 전부. 확인창 문구를 글자로 견주는 로그아웃 · 종료 · 다시시작 테스트. 「ON 요청이 가는 중이면 그 요청이 끝난 뒤에…」 둘은 없어진다. 토글 테스트는 응답 모양만 바뀐다
- `AppShell.orders.test.tsx`: 「로그아웃 전 '주문 중단' 요청이 10초…」, 「주문받기 켜기 요청이 10초…」
- `AppShell.session.test.tsx`: 「주문 중단 → 로그아웃 API → …」, 종료 · 만료에서 `setAccepting`을 보는 것
- `AppShell.server.test.tsx`: 「%s 처리 중 만료되면…」
- `create-apis.test.ts`: 실제 · 모의 목록
- `DesktopWidgetProvider.test.tsx`: 자동 OFF 카드 · 알림 번호. 띠가 사건 직후가 아니라 신호 응답 뒤에 떠서 영향을 확인한다
- `createMockStoreStatusApi`를 쓰는 `SoldOutTab` · `StoreInfoScreen` 등은 만드는 함수의 모양을 지키면 그대로다

## 10. 고칠 문서

| 문서 | 고칠 것 |
|---|---|
| `SPEC-order-sync.md` | 3.4(첫 신호, 복구 조건, 저장값 유지) · 3.5(이유로 띠 판단, 켤 때 OFF 안 보냄, 정지 띠) · 10장 4번 · 11장 I · J |
| `SPEC-app-shell.md` | 2.2-1, 2.3 확인창 문구(2.4), 2.4(표의 「OFF로 보낸 뒤」, 「서버가 1분 무응답이면 자동으로 끈다」), 2.6 |
| `AGENTS.md` | 「Order intake (multiple PCs)」의 끊김 뒤 복귀 문장(12장 E-1), 「Tech stack」의 실제 API 목록 |
| `docs/tasks/planner-answers.md` | 「연결 끊김 뒤 복귀」 줄에 바뀐 결정 |
| `docs/requests/backend-api-request.md` | 3.9 · 7장의 1분 자동 OFF · 직전 상태 복구 |
| `docs/dev-setup.md` · `docs/status.md` | 실제 API 목록, 한 PC에 하나만 켜짐 |
| `docs/test-scenarios/` | T31 새로, T03의 C3 설명 |
| 명세 보관소 | PL-PSACPT ACP-06 · 07 · 10, S-ACAUTO(1분 OFF · 직전 복귀), S-ACTOGL(상태 조회 · 직전 복귀), S-APHBAC의 미정 질문 |

- Q54의 「띠는 켤 때까지 남는다」도 달라진다. 다른 PC에서 사람이 끄기를 누르면 이유가 비워져 띠가 사라진다.

## 11. 작업 순서와 완료 기준

각 단계는 실패하는 테스트부터 쓰고 `lint` · `typecheck` · `test`를 통과시킨 뒤 넘어간다.

1. **Rust 먼저**: single-instance · `restart_app` · 15초 알림. Linux에서 확인하고, 시험용 Windows 빌드가 되는지 본다. 막히면 멈추고 보고한다.
2. `store-status.ts` 두 층과 모의 서버 규칙(60).
3. `order-sync` · `OrdersProvider`: 첫 신호, 복구 조건, 응답 반영.
4. AppShell: `begin` · `end` · `close`, 띠 · 소리, 만료 뒤 토글.
5. `store-status-http.ts`와 `create-apis.ts` 연결, 목록에서 제거.
6. 내 PC의 API(login 계획 9.2의 방법)로 연동 확인, ① 자체 검증.

**확인 방법**

- **다시시작**: `pnpm tauri dev`가 아니라 빌드한 실행 파일로 한다. 연달아 10번 눌러 매번 창이 하나 남는지, 최소화한 채 두 번째로 켜면 창이 앞으로 오는지, 종료 직후 바로 켜지는지 본다. Linux(`GDK_BACKEND=x11`)와 Windows 모두.
- **숨은 창**: Windows에서 최소화 20분, 다른 창으로 가린 채 20분. 서버의 `pos_devices.last_heartbeat_at` 간격이 30초를 넘지 않아야 한다. 절전에서 깨운 뒤에도 본다.

**완료 기준**

1. PC 한 대: 켜면 OFF, 켜기 · 끄기가 서버에 저장된다. 다시시작하면 OFF다.
2. PC 두 대: 한 대를 다시시작 · 종료 · 로그아웃해도 점포 값이 그대로고, 다시 켠 PC의 헤더가 그 값을 보인다.
3. 1분 넘게 끊겼다 이어져도 값이 그대로다. 끊김 띠와 경고음은 한 번이다.
4. 마지막 PC를 종료하면 바로 OFF로 저장된다.
5. 프로그램을 두 번 켜면 창은 하나고 앞으로 온다. [다시시작]은 늘 다시 켜진다.
6. 숨은 창에서도 신호 간격이 30초를 넘지 않는다.
7. ① 자체 검증 전부 통과.

**위험 · 확인 못 한 것**

- 숨은 창에서 Rust 이벤트가 제때 닿는지, Chromium이 가려진 창을 숨김으로 보는지, Linux WebKitGTK의 제한. 실측에서 30초를 넘으면 ②로 바꿀지 다시 묻는다.
- 플러그인을 넣은 빌드와 다시시작은 소스로만 확인했다. Windows에서 돌려 보지 않았다.
- 잠금은 Windows 로그인 사용자마다 따로일 수 있다(뮤텍스 이름에 `Global\`이 없다 [코드]). 한 PC에서 두 사용자가 켜면 막지 못한다. PC를 통째로 복제해 식별값이 같은 경우도 같다. 이때는 2.1의 횟수로 멈춘다.
- 주문은 아직 모의인데 주문받기는 실제로 켜진다. 시험 점포에서만 쓴다.
- 나중에 자동 업데이트(T15)가 앱을 끄고 켤 때도 잠금 순서를 봐야 한다.

## 12. 정한 것 (2026-12-31, 사용자)

| | 정한 것 | 까닭 |
|---|---|---|
| A-1 | 409 회복에 실패해 신호를 멈추면 새 빨간 띠와 경고음 한 번으로 알린다. 문구와 동작은 2.3 | 점원이 모르면 주문을 놓친다. 인터넷 문제가 아니라서 끊김 띠는 틀린 안내다 |
| B-1 | 곧바로 또 409이거나, 5분 안에 새 실행 ID를 3번 만들게 되면 멈춘다. 세는 법은 2.1 | 같은 PC 식별값이 둘이면 재전송은 매번 성공하고 15초 뒤 다시 409가 난다. 「곧바로」만 세면 멈추지 않고 점포가 계속 꺼진다 |
| C-1 | 로그인 · 재시작 뒤 첫 응답에 이미 자동 OFF 이유가 있으면 띠만 보이고 소리는 내지 않는다 | 다시 켠 직후라 사람이 화면 앞에 있다. 첫 조회의 주문도 알림을 내지 않는다(SPEC-order-sync 11장 G) |
| D-1 | 다시시작 · 로그아웃 · 종료 확인창에 「다른 PC가 켜져 있으면 점포의 주문받기는 그대로입니다.」를 더한다. 전문은 2.4 | 프로그램은 다른 PC가 켜져 있는지 몰라, 한 문장으로 두 경우를 다 말한다 |
| E-1 | `AGENTS.md`의 「끊기기 전 상태로 되돌린다(ACP-07)」를 「끊겨도 서버는 저장한 주문받기 값을 바꾸지 않는다. 고객 앱에는 1분 뒤 준비중으로 보인다」로 고친다 | 실제 서버와 60의 결정이 이렇다. 이어지면 원래 값이라는 결과는 같다 |
