// 본 창과 위젯 창이 주고받는 메시지 (T06 스펙 4장). 주문 목록은 본 창 하나가 가지므로,
// 위젯은 본 창이 보낸 WidgetView를 그리기만 하고 누른 것은 WidgetCommand로 돌려보낸다.
import type { Order } from "../../shared/api/orders";
import type { WidgetPosition } from "./widget-position";

export const WIDGET_VIEW_EVENT = "widget:view";
export const WIDGET_COMMAND_EVENT = "widget:command";
/** tauri.conf.json에 미리 만들어 두는 위젯 창의 label. */
export const WIDGET_LABEL = "widget";

/** 위젯 카드에 필요한 값만 보낸다. 고객명 · 연락처는 위젯에 필요 없으므로 넘기지 않는다. */
export interface WidgetCardView {
  orderId: string;
  pickupNumber: number;
  /** picked-up은 [픽업완료] 직후 5초 동안 보이는 「완료 취소」 카드다. */
  status: "pending" | "preparing" | "ready" | "picked-up";
  paidAt: number;
  arrivalAt: Order["arrivalAt"];
  note?: string;
  items: Array<{ name: string; quantity: number }>;
  /** 이 주문의 요청이 진행 중이라 버튼을 막는다. */
  busy: boolean;
  /** 주문서 출력에 실패해 「미출력」 꼬리표를 붙인다 (T12 스펙 5장). 아니면 없다. */
  unprinted?: true;
  /** 「#12 …」 실패 문구. 3초 보인다 (11장 F). */
  failure?: string;
  /** 「완료 취소」를 받는 마감 시각(ms). picked-up 카드에만 있다. */
  undoExpiresAt?: number;
}

export interface WidgetView {
  /** 로그인해 있고 위젯 표시가 켜진 동안 true. 카드가 0장이어도 true다 (T25). */
  visible: boolean;
  /** 서버 자동 OFF 안내 카드 (Q54). 접힌 막대의 건수 N에 넣지 않는다. */
  autoOffCard: boolean;
  /** 본 창이 위젯의 동작을 못 받는다 (받기 등록이 계속 실패). 위젯이 「본 화면에서 처리해 주세요」를 보인다. */
  linkFailed?: boolean;
  /** 위젯을 놓을 모서리 (환경설정, T10). 없으면 오른쪽 아래. */
  position?: WidgetPosition;
  cards: WidgetCardView[];
  /** 새 주문 · 30초 반복 알림 · 서버 자동 OFF마다 올라가는 번호. 바뀌면 접힌 위젯이 펼쳐진다 (T25 3.4). */
  alertSeq: number;
  /** 본 창이 가진 주문받기 상태. 위젯은 보이기만 하고 켜고 끄지 않는다 (T25). */
  accepting: boolean;
}

export const HIDDEN_VIEW: WidgetView = {
  visible: false,
  autoOffCard: false,
  cards: [],
  alertSeq: 0,
  accepting: false,
};

export type WidgetCommand =
  | {
      type: "action";
      orderId: string;
      action: "accept" | "complete" | "pickup" | "undo-pickup";
    }
  | { type: "cancel"; orderId: string }
  | { type: "open"; orderId: string }
  | { type: "close-card"; orderId: string }
  | { type: "auto-off-open" }
  | { type: "auto-off-close" }
  | { type: "ready" };
