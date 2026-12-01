# 매장 픽업 호출 화면(주문번호 표시판) 연동 방식 조사

- 조사 기준일: 2026-12-01
- 한 줄 결론: 주문번호 화면은 대부분 **POS · KDS(주방 화면) 업체가 자기 제품의 부속 기능으로 같이 판다**. 화면은 TV에 꽂은 작은 기기(셋톱박스 · PC 스틱)나 웹 브라우저로 돌고, 「준비중 → 픽업 대기」 신호는 **주방(KDS)에서 완료 버튼을 누르거나 POS · 주문 관리 화면에서 직원이 누르는 것**이다. 화면 전용 공개 API를 주는 업체는 이번 조사에서 확인하지 못했다.

## 이 프로젝트와의 관계

`AGENTS.md`상 **픽업 호출 모니터(DID)는 이 프로젝트(whale-smart-order) 범위 밖**이다("만들지 않는 것"). 이 문서는 나중에 범위를 넓히거나 다른 팀과 협의할 때 참고하려는 **참고용 리서치**이고, 구현 · 일정 결정의 근거가 아니다. 주문 상태를 서버가 어떤 형태로 내보내야 하는지는 6장에 [판단]으로만 적었다.

표기: 원문 페이지를 직접 열어 확인한 것은 링크만 붙였다. 검색 도구 요약만 보고 원문을 못 연 것은 **[도구 요약 경유]**, 블로그 · 커뮤니티 · 리셀러 글은 **[2차 출처]**, 찾지 못한 것은 **확인 불가**로 적었다.

## 1. 요약

1. 주문번호 화면은 보통 **POS · KDS 업체가 제품에 넣어서 같이 제공**한다 (Toast, Lightspeed, Fresh KDS, 페이히어, 아임유). 화면 업체가 따로 API를 열어 주는 구조는 공식 자료에서 확인하지 못했다.
2. 연결 방식은 두 갈래다. **클라우드 경유**(Toast: 브라우저로 Toast 주소에 로그인) 또는 **매장 안 같은 Wi-Fi/LAN**(Fresh KDS: 같은 네트워크의 Fire TV Stick). 클라우드 · LAN 여부를 문서가 밝히지 않은 곳도 많다(Lightspeed, 아임유, 페이히어).
3. 화면은 TV에 연결한 작은 기기(Fire TV Stick · Apple TV · Windows 미니 PC 스틱 · 스마트 TV 앱) 또는 TV 내장 브라우저로 돈다.
4. 「준비중 → 픽업 대기」는 **KDS의 완료(bump) 버튼** 또는 **POS · 주문 관리 화면의 「주문 준비 완료」 조작**이 보낸다. 사람이 누르는 신호 하나가 화면과 고객 알림(문자 · 알림톡)을 같이 바꾸는 구조가 흔하다.
5. 외부 주문(자체 앱 · 배달앱)을 올리려면 **그 주문이 POS · KDS 쪽 주문 목록에 들어와 있어야** 한다. Toast · Square는 상태를 읽는 웹훅(주문이 바뀌면 서버가 알려 주는 알림)이 있지만 화면 전용은 아니다.

## 2. 구현 방식 유형

| 유형 | 누가 제공 | 연결 방식 | 예시 업체 | 출처 |
|---|---|---|---|---|
| A. POS · KDS 업체의 클라우드 브라우저 화면 | POS 업체 | TV · 스틱의 브라우저가 업체 웹 주소에 로그인, 상태는 업체 클라우드가 내려줌 | Toast Order Ready Board | [Toast 지원](https://support.toasttab.com/en/article/Order-Ready-Board-Overview-Configuration) |
| B. KDS 업체의 전용 앱 + 같은 네트워크 | KDS 업체 | Fire TV Stick 앱이 같은 Wi-Fi의 KDS를 찾아 연결 | Fresh KDS Order Tracker | [Fresh 도움말](https://help.freshkds.com/en/articles/3040739-how-does-the-order-tracker-work), [Fresh 기능 소개](https://www.fresh.technology/features/order-tracker) |
| C. POS 업체의 유료 부가 화면 + 셋톱박스 | POS 업체 | Apple TV를 TV에 HDMI 연결, POS · KDS 조작에 따라 자동 갱신 (통신 경로는 문서에 없음) | Lightspeed Order Display Screen | [Lightspeed 도움말](https://k-series-support.lightspeedhq.com/hc/en-us/articles/4413369711771-About-Lightspeed-Order-Display-Screen) |
| D. POS 업체의 스마트 TV 앱 | POS 업체 | 스마트 TV에 앱 설치 후 계정 로그인 (통신 경로는 문서에 없음) | 페이히어 DID 앱 | [페이히어 스위치 안내](https://payhere.in/downloads/switch/) |
| E. 호출 전문 제품 + 앱으로 직원이 번호 입력 | POS · 호출 시스템 업체 | 앱으로 제어, 직원이 주문번호를 넣거나 주방이 완료 처리 | 아임유 UP CALL / UP DID | [아임유](https://imupos.com/kr/sub/manage/updid/) |
| F. 주문을 만드는 중에 보여 주는 확인 화면 (픽업 호출 아님) | POS 업체 | 매장 LAN(TCP/IP) 또는 POS 화면 영상 스트리밍 | Oracle Simphony OCB, Toast + Delphi | [Oracle](https://docs.oracle.com/en/industries/food-beverage/simphony/19.6/simcg/c_order_confirmation_board.htm), [Toast](https://support.toasttab.com/en/article/Getting-Started-Delphi-Order-Confirmation-Screen) |
| G. 화면 대신 고객 휴대폰으로 알림 | POS · KDS 업체 | 문자 · 알림톡 | Square(문자), 토스 · 페이히어 · OKPOS(알림톡) | [Square](https://squareup.com/help/us/en/article/8069-text-customers-order-is-ready-with-square-for-restaurants), [토스플레이스](https://tossplace.com/product/kiosk), [OKPOS KDS](https://okpos-kds.okpos.co.kr/) |

## 3. 업체별 정리

### Toast (미국, 가장 자세한 공식 자료)
- **Order Ready Board**: 손님 이름(이니셜) · 주문번호 · 수령 방식을 「준비중(In Progress)」과 「준비 완료(Order Ready)」 두 칸으로 보여 준다. 화면은 `toasttab.com/order-display`에 로그인하는 **브라우저 방식**이고, Windows 11 미니 PC 스틱 · 스마트 TV 내장 브라우저 · 화면 캐스팅으로 띄운다. 업데이트는 자동이다. 문서에 LAN 연결 언급은 없다. [Toast 지원](https://support.toasttab.com/en/article/Order-Ready-Board-Overview-Configuration)
- **상태 신호**: 직원이 Orders Hub에서 「Order Ready」를 누르거나, 「Mark KDS-fulfilled orders as Order Ready」 설정을 켜 두면 **expediter(마무리 담당) KDS에서 완료할 때** 자동으로 바뀐다. 조리 파트(prep) KDS 완료는 해당 안 된다. POS 버튼으로 바꾸는 방법은 문서에 없다(확인 불가). 같은 문서.
- 보드에서 빠지는 시점: 마감 시각(오전 4시)에 자동 삭제, 또는 설정한 시간이 지나면 삭제. 보드에서 지워도 주문 상태는 안 바뀐다. 같은 문서.
- 같은 화면 여러 대는 내용이 똑같고 화면별로 다르게 못 한다. 같은 문서.
- **KDS 쪽 조작**: 주방 직원이 티켓을 더블탭하면 주문 전체가 완료된다(기기별 설정). [Toast KDS 완료](https://support.toasttab.com/en/article/Item-and-Order-Fulfillment-on-KDS)
- Toast 개발자용 플랫폼 가이드의 「KDS 주문을 Order Ready로 표시」 페이지(doc.toasttab.com)는 열리지 않아(403) 못 읽었다: 확인 불가.

### Square
- 공식 도움말에서 **고객용 주문번호 화면은 찾지 못했다**. 공식 기능은 주문 완료 시 **고객에게 문자를 보내는 것**(Square KDS 앱의 Expeditor 기기 또는 POS에서 완료 처리하면 발송). [Square 도움말](https://squareup.com/help/us/en/article/8069-text-customers-order-is-ready-with-square-for-restaurants)
- 커뮤니티 글은 Square에 내장 픽업 화면이 없다고 말한다 [2차 출처][도구 요약 경유]. Fresh KDS 같은 외부 업체가 Square용 KDS · 주문 추적 화면을 판다 [2차 출처, 업체 블로그].
- 개발자용: Orders API는 픽업 주문 상태를 `PROPOSED → RESERVED(접수) → PREPARED(준비 완료) → COMPLETED`로 `UpdateOrder`를 불러 바꿀 수 있고, 외부에서 바뀐 것은 Orders 웹훅을 구독하라고 안내한다. [Square 주문 이행 가이드](https://developer.squareup.com/docs/orders-api/fulfillments)
- `order.fulfillment.updated` 웹훅은 베타이며 **UpdateOrder 호출로만 발생**한다. 이전 · 새 상태(`old_state`, `new_state`)가 담긴다. [Square 웹훅 문서](https://developer.squareup.com/reference/square/orders-api/webhooks/order.fulfillment.updated)
- 개발자 포럼 답변: KDS 스테이션별 완료는 **공개 저지연(빠른 반응) API · 웹훅이 없고**, 주문 단위 상태만 `RetrieveOrder` · `SearchOrders`로 조회하라고 한다. [Square 개발자 포럼](https://developer.squareup.com/forums/t/square-kds-supported-low-latency-kitchen-bar-completion-and-recall/28062) (포럼 글이라 공식 문서보다 약함)

### Clover
- 개발자 문서의 Order Display 엔드포인트는 **결제 단말 화면에 주문 내역을 보여 주는 것**(POS가 `/connect/v1/device/display-order`로 전송)이다. 주문번호 호출 화면이 아니다. 네트워크 또는 클라우드로 POS와 단말을 연결한다. [Clover 문서](https://docs.clover.com/dev/docs/displaying-an-order)
- 웹훅은 주문 생성 · 수정 · 삭제(CREATE/UPDATE/DELETE) 알림을 HTTPS 주소로 보낸다. 표시 화면 전용은 아니다. [Clover 웹훅](https://docs.clover.com/dev/docs/webhooks)
- 고객용 주문번호 화면: 공식 자료에서 **확인 불가**.

### Oracle MICROS Simphony
- **Order Confirmation Board(OCB)**는 주문을 **입력하는 중에** 고객에게 보여 주는 화면이다(드라이브스루 · 카운터). POS와 OCB는 **매장 LAN의 TCP/IP**로 통신하고 터치스크린 버튼으로 조작한다. 문서에 KDS 연동 · 「준비 완료」 상태 · API는 없다. [Oracle 문서](https://docs.oracle.com/en/industries/food-beverage/simphony/19.6/simcg/c_order_confirmation_board.htm)
- 주문 준비 완료 번호 표시판 · KDS 연동은 이번에 읽은 공식 문서에서 **확인 불가**(KDS 설정서 PDF는 본문 추출 실패). 제3자 업체가 Simphony와 연동한 주문 상태 화면을 판다는 검색 결과가 있다 [도구 요약 경유].

### NCR Aloha
- Aloha Kitchen의 「Customer Order Display」는 주문 이름 · 번호로 진행 상황을 보는 고객용 화면이고(주로 퀵서비스), 전용 키친 화면 · 스테이션 · 터미널을 설정해서 쓴다고 한다 [도구 요약 경유]. 원문 페이지는 열었으나 본문이 비어 있어 확인하지 못했다(`developer.ncrvoyix.com`). 상태 신호 · API: 확인 불가.

### Lightspeed (K-Series)
- Order Display Screen(ODS)은 **유료 부가 기능**이다. 화면에 주문번호를 보여 주고 「진행중」 또는 「픽업 가능」을 알린다. **Apple TV(4세대 이상) + TV · 모니터(HDMI)**가 필요하고, Lightspeed Restaurant 앱이나 KDS에서 직원이 주문을 처리하면 **자동으로 갱신**된다. 정확히 어떤 버튼인지, 통신 경로가 클라우드인지 LAN인지, API 유무는 이 페이지에 없다. [Lightspeed 도움말](https://k-series-support.lightspeedhq.com/hc/en-us/articles/4413369711771-About-Lightspeed-Order-Display-Screen)

### Fresh KDS (KDS 전문 업체, Square · Clover · Lightspeed 등에 붙여 씀)
- Order Tracker는 「Being Prepared」 · 「Ready」 두 칸 화면. **Fire TV Stick(또는 Google TV)** 앱이고 **KDS와 같은 Wi-Fi**에 있어야 하며, KDS 설정에서 Order Tracker를 찾는다(스캔). Premium 이상 요금제. 신호: KDS의 「완료(bump)할 때 동작」 설정이 주문을 Ready로 옮기거나 지우고, Ready는 설정 시간이 지나면 자동으로 사라진다. KDS가 여러 대면 각각에서 켜야 한다. [Fresh 도움말](https://help.freshkds.com/en/articles/3040739-how-does-the-order-tracker-work)
- 인터넷이 필요 없다는 문구는 마케팅 페이지에만 있고 도움말은 같은 Wi-Fi만 말한다. [Fresh 기능 소개](https://www.fresh.technology/features/order-tracker)
- 화면에는 주문번호가 아니라 「주문 이름」이 나온다고 적혀 있다(번호 표시 여부는 확인 불가). 같은 페이지.

### 국내 업체
| 업체 | 확인된 것 | 출처 |
|---|---|---|
| 토스플레이스 | 키오스크 고객 호출 방식 옵션(랜덤 닉네임 · 알림톡 · 진동벨). 포스의 주문 현황(KDS)에서 호출까지 바로 가능. **주문번호 표시 화면(DID)은 확인 불가**. 개발자 API: 확인 불가 | [키오스크](https://tossplace.com/product/kiosk), [KDS](https://tossplace.com/story/pos_kds) |
| 오케이포스(OKPOS) | 공식 FAQ에 「DID 서비스가 현재 제공되지 않으며 향후 개발 시 공지」(FAQ 작성 시점은 확인 불가). 새 OKPOS KDS는 「픽업용」 모드가 있고 알림톡을 보낼 수 있으며 포스 · 키오스크 · QR · 테이블오더 주문을 받는다. 외부 표시 API 언급 없음 | [FAQ](https://okpos.gitbook.io/okpos/faqs), [OKPOS KDS](https://okpos-kds.okpos.co.kr/) |
| 페이히어 | 「페이히어 DID」 스마트 TV 앱으로 키오스크 모드와 같이 사용(전화번호로 로그인). 「페이히어 디스플레이」 앱은 포스 · 키오스크 · 테이블오더와 실시간 연동해 주문번호 · 직원호출을 보여 준다고 소개됨 [도구 요약 경유: Google Play 원문은 본문이 잘려 못 읽음]. 결제 후 호출번호를 입력하면 알림톡이 나가고 주문 완료 처리 시 완료 알림톡 [도구 요약 경유: 도움말 원문은 별도 페이지, 직접 확인한 페이지는 테이블 오더에서 직원이 「완료로 변경」을 누른다는 내용] | [스위치 안내](https://payhere.in/downloads/switch/), [테이블오더 도움말](https://help-center.payhere.in/94786d48-a42c-4e90-bdf5-b78b1d6363ac) |
| 아임유(IMU) | UP CALL + UP CALL DID: 직원이 앱에 주문번호를 넣으면 29인치 모니터에 표시, 주방 모니터에서 완료 처리하면 호출. POS · 키오스크 · 배달 · 모바일 주문과 KDS를 한 시스템으로 묶는다고 소개. 통신 경로 · API는 문서에 없음 | [아임유 UP DID](https://imupos.com/kr/sub/manage/updid/) |
| 포스뱅크 | 검색에서 KDS 주문모니터를 시리얼 방식으로 연동하는 영상이 나왔으나 [도구 요약 경유], 공식 제품 · 개발자 문서에서 픽업 호출 화면 **확인 불가** (제품 페이지 URL은 404) | - |
| 스타벅스 사이렌오더 | 매장 호출 화면 구현을 설명한 공식 자료 **확인 불가** (검색 결과가 블로그 · 뉴스뿐) | - |

## 4. 상태 신호 흐름

| 단계 | 누가 보내나 | 실제 조작 | 근거 |
|---|---|---|---|
| 주문 접수 → 「준비중」 칸에 등장 | 주문이 POS · KDS 주문 목록에 들어오는 순간 (결제 · 접수) | 직원 조작 없이 자동 | Fresh: 새 주문은 Preparing에 나타남 / Square: 결제 끝난 주문만 POS에 올라옴 ([Fresh](https://www.fresh.technology/features/order-tracker), [Square](https://developer.squareup.com/docs/orders-api/fulfillments)) |
| 「준비중」 → 「픽업 대기」 | **주방 KDS의 완료(bump) 버튼** | Toast: expediter KDS 완료 / Fresh: 완료 시 동작 설정 | [Toast](https://support.toasttab.com/en/article/Order-Ready-Board-Overview-Configuration), [Fresh](https://help.freshkds.com/en/articles/3040739-how-does-the-order-tracker-work) |
| 같은 전환 (KDS가 없는 매장) | **POS · 주문 관리 화면의 직원 조작** | Toast Orders Hub 「Order Ready」, 페이히어 「완료로 변경」, 아임유 번호 입력 | 위 Toast 문서, [페이히어](https://help-center.payhere.in/94786d48-a42c-4e90-bdf5-b78b1d6363ac), [아임유](https://imupos.com/kr/sub/manage/updid/) |
| 같은 전환 (외부 시스템이 직접) | 외부 앱이 업체 API 호출 | Square `UpdateOrder`로 `PREPARED` 설정 | [Square](https://developer.squareup.com/docs/orders-api/fulfillments) |
| 「픽업 대기」 → 화면에서 사라짐 | 시간 경과 또는 직원 조작 | Toast: 설정 시간 · 마감 시각 / Fresh: Ready Time Expiration | 위 Toast · Fresh 문서 |
| 고객 알림 | 같은 완료 신호 | Square: 완료 처리 시 문자 / 페이히어: 완료 처리 시 알림톡 | [Square](https://squareup.com/help/us/en/article/8069-text-customers-order-is-ready-with-square-for-restaurants) |

핵심: **화면이 스스로 판단하지 않는다.** 사람(주방 · 계산대)이 누른 완료 한 번이 주문 상태를 바꾸고, 화면은 그 상태를 구독해서 그리는 쪽이다. 자동 시간 경과로 「준비 완료」로 넘어간다는 근거는 이번에 찾지 못했다(확인 불가).

## 5. 외부 API로 직접 만드는 경우

| 업체 | 주문 상태를 밖으로 내보내는 수단 | 직접 표시 화면을 만들 수 있나 | 출처 |
|---|---|---|---|
| Square | Orders API(`RetrieveOrder` · `SearchOrders`), 웹훅 `order.created` · `order.updated` · `order.fulfillment.updated`(베타, UpdateOrder 호출로만 발생). 픽업 상태 `RESERVED` → `PREPARED` → `COMPLETED` | 가능해 보인다(추론). 단 KDS 스테이션별 완료는 웹훅 없음(포럼 답변). 화면 전용 API는 아님 | [Orders 개요](https://developer.squareup.com/docs/orders-api/what-it-does), [웹훅](https://developer.squareup.com/reference/square/orders-api/webhooks/order.fulfillment.updated), [포럼](https://developer.squareup.com/forums/t/square-kds-supported-low-latency-kitchen-bar-completion-and-recall/28062) |
| Toast | 게스트 주문 이행 상태 웹훅: `IN_PREPARATION` · `READY_FOR_PICKUP` · `CLOSED` · `VOIDED`. 「주문 준비 완료(Orders Hub)」나 KDS 완료가 트리거. **그 주문을 넣은 온라인 주문 채널에게만** 전달됨(그 채널이 아닌 제3자 화면은 못 받음) | 이 웹훅만으로는 어렵다(수신자 제한). 주문 조회 API의 품목 `fulfillmentStatus`(NEW · HOLD · SENT · READY, READY는 Toast KDS 사용 시만)는 검색 요약으로만 확인 [도구 요약 경유] | [Toast 웹훅](https://doc.toasttab.com/doc/devguide/apiGuestOrderFulfillmentStatusWebhook.html) |
| Clover | 웹훅(주문 CREATE · UPDATE · DELETE), 주문 표시 엔드포인트는 결제 단말용 | 주문 변경 알림은 받을 수 있으나 「준비 완료」 상태 필드 존재 여부는 이번 조사에서 확인 불가 | [웹훅](https://docs.clover.com/dev/docs/webhooks) |
| Oracle · NCR · Lightspeed · Fresh | 이번에 읽은 공식 페이지에는 표시 화면용 API · 웹훅 언급 없음. Fresh는 개발자 가이드 링크만 있고 내용은 못 읽음 | 확인 불가 | 3장 각 항목 |
| 토스플레이스 · OKPOS · 페이히어 · 아임유 · 포스뱅크 | 공개 개발자 API로 표시 화면을 만든다는 공식 자료 확인 불가 | 확인 불가 | 3장 각 항목 |

## 6. 우리 프로젝트에 주는 시사점 [판단]

(아래는 모두 조사 결과를 바탕으로 한 담당자용 의견이다. 확정이 아니다.)

1. **[판단] 화면은 별도 제품이고, 상태 원본은 하나다.** 조사한 업체는 모두 「주문 서버가 가진 상태를 화면이 구독해서 그린다」 구조다. 우리가 나중에 호출 모니터를 붙인다면 매장 프로그램이 상태를 따로 들고 있기보다 **백엔드의 주문 상태가 유일한 원본**이어야 한다.
2. **[판단] 서버가 내보낼 것(최소):** 주문 식별자(`orderId`), 표시용 주문번호, 상태(접수대기 · 제조중 · 제조완료(픽업 대기) · 픽업완료 · 취소 · 환불), 상태 바뀐 시각, 매장 식별자. Square · Toast 웹훅도 `old_state` / `new_state` · 주문 식별자 · 매장 식별자 · 이벤트 식별자 중심이다.
3. **[판단] 「제조완료」를 사람이 누른 이벤트로 남겨야 한다.** 호출 화면은 그 이벤트 하나로 바뀐다(4장). 우리 앱의 [제조 완료] 버튼이 그 신호다. 서버는 이 전환을 별도 이벤트(웹훅 또는 구독 가능한 상태 조회)로 낼 수 있어야 하고, 화면이 놓친 신호를 복구할 수 있게 **현재 상태 전체를 다시 조회하는 방법**도 있어야 한다(Square 포럼 답변도 웹훅 대신 주문 조회 폴링을 권한다).
4. **[판단] 같은 이벤트를 두 번 받아도 안전해야 한다.** Square 개발자 포럼에 웹훅 중복 보고 글이 있다는 검색 결과가 있어(제목만 확인, 원문 미확인 [도구 요약 경유]) 이벤트 식별자 기준으로 한 번만 처리하는 방식이 맞다. 우리 핵심 설계 원칙 2번(중복 방지)과 같다.
5. **[판단] 채널과 상관없이 같은 주문 객체로.** 외부 주문(배달앱 · 자체 앱)을 같은 화면에 올리는 방식은 업체마다 달랐지만(토스 · OKPOS KDS가 여러 채널 주문을 한 화면에 모음), 공통점은 **화면이 채널을 구분하지 않고 주문 목록만 본다**는 것이다. 서버가 모든 채널 주문에 같은 형태의 번호 · 상태를 주면 화면은 단순해진다.
6. **[판단] 지금 범위에서는 아무것도 만들 필요가 없다.** 범위 밖이므로, 백엔드 협의 문서(`docs/requests/backend-api-request.md`)에 「제조완료 전환 이벤트를 다른 구독자도 받을 수 있게」 한 줄만 두는 정도가 비용 대비 적당하다.

## 7. 출처 목록

직접 열어 읽은 것
- Toast Order Ready Board: https://support.toasttab.com/en/article/Order-Ready-Board-Overview-Configuration
- Toast KDS 완료: https://support.toasttab.com/en/article/Item-and-Order-Fulfillment-on-KDS
- Toast Delphi 주문 확인 화면: https://support.toasttab.com/en/article/Getting-Started-Delphi-Order-Confirmation-Screen
- Toast 게스트 주문 이행 상태 웹훅: https://doc.toasttab.com/doc/devguide/apiGuestOrderFulfillmentStatusWebhook.html
- Toast Orders API 개요: https://doc.toasttab.com/openapi/orders/overview/
- Square 문자 알림: https://squareup.com/help/us/en/article/8069-text-customers-order-is-ready-with-square-for-restaurants
- Square 주문 이행: https://developer.squareup.com/docs/orders-api/fulfillments
- Square Orders API 개요: https://developer.squareup.com/docs/orders-api/what-it-does
- Square order.fulfillment.updated: https://developer.squareup.com/reference/square/orders-api/webhooks/order.fulfillment.updated
- Square 개발자 포럼(KDS 완료 API): https://developer.squareup.com/forums/t/square-kds-supported-low-latency-kitchen-bar-completion-and-recall/28062
- Clover Order Display: https://docs.clover.com/dev/docs/displaying-an-order
- Clover 웹훅: https://docs.clover.com/dev/docs/webhooks
- Oracle Simphony OCB: https://docs.oracle.com/en/industries/food-beverage/simphony/19.6/simcg/c_order_confirmation_board.htm
- Lightspeed ODS: https://k-series-support.lightspeedhq.com/hc/en-us/articles/4413369711771-About-Lightspeed-Order-Display-Screen
- Fresh KDS Order Tracker(소개): https://www.fresh.technology/features/order-tracker
- Fresh KDS 도움말: https://help.freshkds.com/en/articles/3040739-how-does-the-order-tracker-work
- 토스플레이스 키오스크: https://tossplace.com/product/kiosk
- 토스플레이스 KDS: https://tossplace.com/story/pos_kds
- OKPOS FAQ: https://okpos.gitbook.io/okpos/faqs
- OKPOS KDS: https://okpos-kds.okpos.co.kr/
- 페이히어 스위치: https://payhere.in/downloads/switch/
- 페이히어 테이블오더 도움말: https://help-center.payhere.in/94786d48-a42c-4e90-bdf5-b78b1d6363ac
- 아임유 UP DID: https://imupos.com/kr/sub/manage/updid/

[도구 요약 경유] (원문을 못 열었거나 본문이 비어 있음)
- NCR Aloha Customer Order Display: https://developer.ncrvoyix.com/restaurant/aloha-kitchen/implementing/customer_order_display/implementing_customer_order_display
- 페이히어 디스플레이 앱(Google Play): https://play.google.com/store/apps/details?id=com.payherepickupboard.prd
- Toast 주문 조회 API의 품목 `fulfillmentStatus` 값: https://doc.toasttab.com/doc/devguide/portalOrdersApiOverview.html (원문 403)
- Toast 플랫폼 가이드 KDS Order Ready: https://doc.toasttab.com/doc/platformguide/platformMarkingKDSOrdersAsOrderReady.html (원문 403)
- Oracle Simphony KDS 설정서 PDF · Order Confirmation System 설정서 PDF: PDF 본문 추출 실패, 목차만 확인

[2차 출처] (근거로 쓰지 않고 참고만)
- Square Community 「Pickup Display Screen」 글들: https://community.squareup.com/t5/Orders-Menu-Items-Catalog/Pickup-Display-Screen/m-p/853541

확인 불가
- 스타벅스 사이렌오더 매장 호출 화면 구현, 포스뱅크 호출 모니터 공식 자료, Clover 고객용 주문번호 화면, 토스플레이스 · OKPOS · 페이히어 · 아임유의 개발자용 API, NCR · Oracle의 외부 표시 API.
