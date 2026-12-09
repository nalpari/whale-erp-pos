import { describe, expect, it } from "vitest";
import type { Order } from "../../shared/api/orders";
import {
  buildWidgetView,
  hasPendingOrder,
  pickWidgetOrders,
  widgetMenu,
} from "./widget-logic";

function order(id: string, status: Order["status"], paidAt: number): Order {
  return {
    orderId: id,
    orderNumber: "x",
    pickupNumber: Number(id.replace(/\D/g, "")) || 1,
    status,
    updatedAt: paidAt,
    paidAt,
    autoCancelAt: paidAt + 15 * 60_000,
    arrivalAt: paidAt + 15 * 60_000,
    items: [{ name: "아메리카노(시험)", quantity: 1 }],
    customerName: "홍*동",
    phoneLast4: "1234",
    statusTimes: { preparingAt: null, readyAt: null, pickedUpAt: null },
  };
}
const none = {
  dismissed: new Set<string>(),
  lingering: new Map<string, number>(),
};
const ids = (list: Order[]) => list.map((o) => o.orderId);

describe("pickWidgetOrders", () => {
  it("접수대기가 먼저, 그 안에서 오래된 주문이 위다. 나머지도 오래된 순", () => {
    const list = [
      order("a", "ready", 1),
      order("b", "pending", 5),
      order("c", "preparing", 2),
      order("d", "pending", 3),
    ];
    expect(ids(pickWidgetOrders(list, none))).toEqual(["d", "b", "a", "c"]);
  });

  it("픽업완료 · 취소 주문은 보이지 않는다", () => {
    const list = [
      order("a", "picked-up", 1),
      order("b", "store-cancelled", 2),
      order("c", "customer-cancelled", 3),
      order("d", "refunded", 4), // 환불도 위젯에 없다 (T22)
    ];
    expect(pickWidgetOrders(list, none)).toEqual([]);
  });

  it("숨긴 카드는 빠지고, 보일 상태를 줄여도 접수대기는 늘 보인다", () => {
    const list = [order("a", "pending", 1), order("b", "ready", 2)];
    const out = pickWidgetOrders(list, {
      ...none,
      dismissed: new Set(["a", "b"]),
    });
    expect(out).toEqual([]);
    const only = pickWidgetOrders(list, {
      ...none,
      statuses: new Set(["preparing"]),
    });
    expect(ids(only)).toEqual(["a"]);
  });

  it("완료 취소 카드가 떠 있는 픽업완료 주문은 보인다", () => {
    const list = [order("a", "picked-up", 1)];
    const out = pickWidgetOrders(list, {
      ...none,
      lingering: new Map([["a", 9]]),
    });
    expect(ids(out)).toEqual(["a"]);
  });
});

describe("widgetMenu", () => {
  it("2줄까지 보이고 남은 종류 수를 센다", () => {
    expect(widgetMenu(["a", "b", "c", "d"])).toEqual({
      shown: ["a", "b"],
      moreCount: 2,
    });
  });
});

describe("hasPendingOrder", () => {
  it("접수대기가 하나라도 있으면 참", () => {
    expect(hasPendingOrder([order("a", "preparing", 1)])).toBe(false);
    expect(hasPendingOrder([order("a", "pending", 1)])).toBe(true);
  });
});

describe("buildWidgetView", () => {
  const base = {
    ...none,
    autoOffCard: false,
    inFlight: {},
    failures: {},
  };
  it("띄운 상태에서 카드가 있으면 보인다", () => {
    const view = buildWidgetView([order("a", "pending", 1)], base);
    expect(view.visible).toBe(true);
    expect(view.cards).toHaveLength(1);
    expect(view.cards[0].arrivalAt).toBe(1 + 15 * 60_000); // 도착 시각을 그대로 넘긴다 (12장)
  });
  it("주문서 출력에 실패한 주문의 카드에만 「미출력」 표시를 싣는다 (T12)", () => {
    const view = buildWidgetView(
      [order("a1", "pending", 1), order("b2", "pending", 2)],
      { ...base, unprinted: new Set(["b2"]) },
    );
    expect(view.cards[0]).not.toHaveProperty("unprinted");
    expect(view.cards[1]).toMatchObject({ unprinted: true });
  });
  it("카드가 0장이어도 보인다 (위젯은 늘 떠 있다, T25)", () => {
    const view = buildWidgetView([], base);
    expect(view.visible).toBe(true);
    expect(view.cards).toHaveLength(0);
  });
  it("요청 중 · 실패 문구 · 완료 취소 마감을 카드에 싣고, 고객 정보는 싣지 않는다", () => {
    const view = buildWidgetView(
      [order("a1", "pending", 1), order("b2", "picked-up", 2)],
      {
        ...base,
        inFlight: { a1: true },
        failures: { a1: "#1 실패" },
        lingering: new Map([["b2", 99]]),
      },
    );
    expect(view.cards[0]).toMatchObject({ busy: true, failure: "#1 실패" });
    expect(view.cards[1]).toMatchObject({
      status: "picked-up",
      undoExpiresAt: 99,
    });
    expect(JSON.stringify(view)).not.toContain("홍*동");
    expect(JSON.stringify(view)).not.toContain("1234");
  });
  it("카드 수에 상한이 없다: 12장이면 12장 모두 보낸다 (T25)", () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      order(`o${i}`, "pending", i),
    );
    expect(buildWidgetView(many, base).cards).toHaveLength(12);
  });
});
