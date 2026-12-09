// 위젯 판단 순수 함수 (T06 스펙 3.2 · 3.3). 시간 · 창 · 서버를 모른다.
import type { Order } from "../../shared/api/orders";
import type { WidgetCardView, WidgetView } from "./widget-protocol";

/** 위젯 안 실패 문구가 보이는 시간 (11장 F). */
export const WIDGET_FAILURE_MS = 3000;

export type WidgetStatus = "pending" | "preparing" | "ready";
/** 보일 상태 기본값: 모두 (11장 C, 설정은 T10). 접수대기는 설정과 상관없이 늘 보인다 (3.3). */
export const DEFAULT_WIDGET_STATUSES: ReadonlySet<WidgetStatus> = new Set([
  "pending",
  "preparing",
  "ready",
]);

export interface CardInput {
  /** 카드 [×]로 숨긴 주문. */
  dismissed: ReadonlySet<string>;
  /** [픽업완료] 직후 「완료 취소」 카드가 떠 있는 주문 (마감 시각). */
  lingering: ReadonlyMap<string, number>;
  statuses?: ReadonlySet<WidgetStatus>;
}

/** 보일 주문과 순서: 접수대기가 먼저, 남는 자리에 제조중 · 제조완료. 각각 오래된 주문이 위 (3.3). */
export function pickWidgetOrders(
  orders: readonly Order[],
  { dismissed, lingering, statuses = DEFAULT_WIDGET_STATUSES }: CardInput,
): Order[] {
  const shown = orders.filter((o) => {
    // [픽업완료] 요청 중에는 아직 제조완료라 보통 카드로 보이고, 성공하면 「완료 취소」 카드로 바뀐다.
    if (lingering.has(o.orderId) && o.status === "picked-up") return true;
    if (dismissed.has(o.orderId)) return false;
    if (o.status === "pending") return true;
    return (
      (o.status === "preparing" || o.status === "ready") &&
      statuses.has(o.status)
    );
  });
  const group = (o: Order) => (o.status === "pending" ? 0 : 1);
  return shown.sort(
    (a, b) =>
      group(a) - group(b) ||
      a.paidAt - b.paidAt ||
      a.orderId.localeCompare(b.orderId),
  );
}

export function hasPendingOrder(orders: readonly Order[]): boolean {
  return orders.some((o) => o.status === "pending");
}

export interface ViewInput extends CardInput {
  /** 서버 자동 OFF 안내 카드를 보일지. */
  autoOffCard: boolean;
  inFlight: Readonly<Record<string, true>>;
  /** 주문별 실패 문구. */
  failures: Readonly<Record<string, string>>;
  /** 주문서 출력에 실패한 주문 (「미출력」 꼬리표, T12). */
  unprinted?: ReadonlySet<string>;
}

/** 본 창이 위젯에 보내는 화면. 위젯을 띄울지는 본 창(Provider)이 정하고, 카드가 0장이어도 보인다 (3.2, T25). */
export function buildWidgetView(
  orders: readonly Order[],
  input: ViewInput,
): Omit<WidgetView, "alertSeq" | "accepting"> {
  const cards: WidgetCardView[] = pickWidgetOrders(orders, input).map((o) => ({
    orderId: o.orderId,
    pickupNumber: o.pickupNumber,
    status: o.status as WidgetCardView["status"],
    paidAt: o.paidAt,
    arrivalAt: o.arrivalAt,
    note: o.note,
    items: o.items.map(({ name, quantity }) => ({ name, quantity })),
    busy: !!input.inFlight[o.orderId],
    ...(input.unprinted?.has(o.orderId) ? { unprinted: true as const } : {}),
    failure: input.failures[o.orderId],
    undoExpiresAt: input.lingering.get(o.orderId),
  }));
  return {
    visible: true,
    autoOffCard: input.autoOffCard,
    cards,
  };
}

/** 메뉴는 2줄까지 보이고 넘으면 「+ 외 N개」 (3.3). N은 남은 메뉴 종류 수. */
export const WIDGET_MENU_LINES = 2;
export function widgetMenu<T>(items: readonly T[]): {
  shown: T[];
  moreCount: number;
} {
  return {
    shown: items.slice(0, WIDGET_MENU_LINES),
    moreCount: Math.max(0, items.length - WIDGET_MENU_LINES),
  };
}
