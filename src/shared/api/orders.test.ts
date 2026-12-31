import { describe, expect, it, vi } from "vitest";
import type { OrderEvent } from "./order-feed";
import { RunEndedError } from "./store-status";
import {
  createMockOrderBackend,
  isCancelledStatus,
  type OrderStatus,
} from "./orders";

describe("모의 서버", () => {
  it("새 주문의 autoCancelAt은 들어올 때의 자동 취소 시간을 따르고, 나중에 바꿔도 그대로다 (SPEC-settings-order 13장 B)", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    backend.dev.addOrders(1);
    await backend.orderSettingsApi.save({
      ...backend.orderSettingsApi.current(),
      autoCancelMinutes: 5,
      arrivalMinMinutes: 5,
    });
    backend.dev.addOrders(1);
    const [first, second] = await backend.api.fetchOrders();
    expect(first.autoCancelAt - first.paidAt).toBe(15 * 60_000);
    expect(second.autoCancelAt - second.paidAt).toBe(5 * 60_000);
  });

  it("상태가 바뀔 때마다 상태별 시각을 채우고, 완료 취소하면 픽업완료 시각을 지운다 (T05 결정 B)", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    backend.dev.addOrders(1);
    const [order] = await backend.api.fetchOrders();
    expect(order.statusTimes).toEqual({
      preparingAt: null,
      readyAt: null,
      pickedUpAt: null,
    });
    const send = (action: "accept" | "complete" | "pickup" | "undo-pickup") =>
      backend.api.changeStatus({
        orderId: order.orderId,
        action,
        idempotencyKey: `k-${action}`,
      });
    const times = async () => (await backend.api.fetchOrders())[0].statusTimes;

    await send("accept");
    const afterAccept = await times();
    expect(afterAccept.preparingAt).toEqual(expect.any(Number));
    expect(afterAccept.readyAt).toBeNull();
    await send("complete");
    expect((await times()).readyAt).toEqual(expect.any(Number));
    await send("pickup");
    const afterPickup = await times();
    expect(afterPickup.pickedUpAt).toEqual(expect.any(Number));
    expect(afterPickup.readyAt).toEqual(expect.any(Number));
    expect(afterPickup.preparingAt).toBe(afterAccept.preparingAt);
    await send("undo-pickup");
    expect((await times()).pickedUpAt).toBeNull();
    // 제조완료가 된 처음 시각은 그대로다
    expect((await times()).readyAt).toBe(afterPickup.readyAt);
  });

  it("같은 멱등키로 다시 보내도 한 번만 처리한다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    backend.dev.addOrders(1);
    const [order] = await backend.api.fetchOrders();
    const request = {
      orderId: order.orderId,
      action: "accept" as const,
      idempotencyKey: "k1",
    };

    const first = await backend.api.changeStatus(request);
    const second = await backend.api.changeStatus(request);

    expect(first.kind).toBe("ok");
    expect(second).toEqual(first);
    expect((await backend.api.fetchOrders())[0].status).toBe("preparing");
  });

  it("다른 PC가 먼저 처리했으면 already-handled, 고객이 먼저 취소했으면 customer-cancelled", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    backend.dev.addOrders(2);
    const [a, b] = await backend.api.fetchOrders();
    backend.dev.otherPcAcceptsOldestPending();
    backend.dev.customerCancelsOldestPending();

    const r1 = await backend.api.changeStatus({
      orderId: a.orderId,
      action: "accept",
      idempotencyKey: "k1",
    });
    const r2 = await backend.api.changeStatus({
      orderId: b.orderId,
      action: "accept",
      idempotencyKey: "k2",
    });

    expect(r1.kind).toBe("already-handled");
    expect(r2.kind).toBe("customer-cancelled");
  });

  it("제조완료와 픽업완료 30분 안은 취소되고, 30분이 지난 픽업완료는 too-late로 거절한다 (T26, 가정)", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 10, 25, 23, 50));
      const backend = createMockOrderBackend({ delayMs: 0 });
      backend.dev.addOrders(3);
      const ids = (await backend.api.fetchOrders()).map((o) => o.orderId);
      const send = (i: number, action: "complete" | "pickup" | "cancel") =>
        backend.api.changeStatus({
          orderId: ids[i],
          action,
          reason: action === "cancel" ? "시험" : undefined,
          idempotencyKey: `k-${i}-${action}`,
        });
      for (const i of [0, 1, 2]) {
        await backend.api.changeStatus({
          orderId: ids[i],
          action: "accept",
          idempotencyKey: `k-${i}-accept`,
        });
        await send(i, "complete");
      }
      vi.setSystemTime(new Date(2026, 10, 26, 0, 10)); // 23:50 결제, 0:10 픽업
      await send(2, "pickup"); // 먼저 보낸 쪽의 픽업 시각이 정확히 0:10이다 (뒤는 1ms 밀린다)
      await send(1, "pickup");

      vi.setSystemTime(new Date(2026, 10, 26, 0, 39));
      expect((await send(0, "cancel")).kind).toBe("ok"); // 제조완료
      expect((await send(1, "cancel")).kind).toBe("ok"); // 픽업완료 29분 뒤

      vi.setSystemTime(new Date(2026, 10, 26, 0, 40)); // 30분 정각부터 막힌다
      const late = await send(2, "cancel");
      expect(late.kind).toBe("too-late");
      expect(late.order.status).toBe("picked-up"); // 상태는 그대로
    } finally {
      vi.useRealTimers();
    }
  });

  it("재제조: 제조완료 · 픽업완료 30분 안은 기록을 쌓고 상태는 그대로, 취소됐거나 30분이 지났으면 거절한다 (T21 · T26, 가정)", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 10, 25, 23, 50));
      const backend = createMockOrderBackend({ delayMs: 0 });
      backend.dev.addOrders(3);
      const ids = (await backend.api.fetchOrders()).map((o) => o.orderId);
      for (const i of [0, 1, 2]) {
        for (const action of ["accept", "complete"] as const) {
          await backend.api.changeStatus({
            orderId: ids[i],
            action,
            idempotencyKey: `k-${i}-${action}`,
          });
        }
      }
      vi.setSystemTime(new Date(2026, 10, 26, 0, 10)); // 23:50 결제, 0:10 픽업
      await backend.api.changeStatus({
        orderId: ids[1],
        action: "pickup",
        idempotencyKey: "k-1-pickup",
      });
      backend.dev.customerCancels(ids[2]);
      const remake = (i: number, key: string, reason = "이물질") =>
        backend.api.requestRemake({
          orderId: ids[i],
          items: [{ itemIndex: 0, quantity: 1 }],
          reason,
          fault: "store",
          idempotencyKey: key,
        });

      const first = await remake(0, "r1");
      expect(first.kind).toBe("ok");
      expect(first.order.status).toBe("ready");
      expect((await remake(0, "r1")).kind).toBe("ok"); // 같은 키: 한 번만 기록
      await remake(0, "r2", "고객 주문 실수");
      expect((await remake(1, "r3")).kind).toBe("ok");
      const rejected = await remake(2, "r4");
      expect(rejected.kind).toBe("rejected");
      expect(rejected.order.status).toBe("customer-cancelled");

      const detail = await backend.historyApi.fetchDetail(ids[0]);
      expect(detail.remakes.map((r) => r.reason)).toEqual([
        "이물질",
        "고객 주문 실수",
      ]);
      expect(detail.remakes[0].items).toEqual([{ itemIndex: 0, quantity: 1 }]);
      expect(detail.status).toBe("ready");

      // 가정: 없는 줄 · 주문 수량을 넘는 수량 · 빈 목록은 화면 버그로 보고 오류
      for (const items of [
        [],
        [{ itemIndex: 9, quantity: 1 }],
        [{ itemIndex: 0, quantity: 2 }], // 짧은 주문은 1잔
        [{ itemIndex: 0, quantity: 0 }],
        [
          { itemIndex: 0, quantity: 1 },
          { itemIndex: 0, quantity: 1 },
        ], // 같은 줄 두 번
      ]) {
        await expect(
          backend.api.requestRemake({
            orderId: ids[0],
            items,
            reason: "이물질",
            fault: "store",
            idempotencyKey: `bad-${JSON.stringify(items)}`,
          }),
        ).rejects.toThrow();
      }

      vi.setSystemTime(new Date(2026, 10, 26, 0, 39));
      expect((await remake(1, "r5")).kind).toBe("ok");
      vi.setSystemTime(new Date(2026, 10, 26, 0, 40));
      expect((await remake(1, "r6")).kind).toBe("rejected");
      expect((await remake(0, "r7")).kind).toBe("ok"); // 제조완료는 기한 없음
    } finally {
      vi.useRealTimers();
    }
  });

  it("끊기면 요청이 실패하지만 저장된 주문받기 값은 그대로다 (60)", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    await backend.storeStatusApi.setAcceptingOrders(true);

    backend.dev.setConnected(false);
    expect(backend.dev.isAccepting()).toBe(true);
    await expect(backend.api.fetchOrders()).rejects.toThrow();
    await expect(backend.storeStatusApi.heartbeat()).rejects.toThrow();
    expect(() =>
      backend.subscribe(
        () => {},
        () => {},
      ),
    ).toThrow();

    backend.dev.setConnected(true);
    expect(backend.dev.isAccepting()).toBe(true);
  });

  describe("연결 신호 · 주문받기 규칙 (실제 서버에 맞춤)", () => {
    async function running() {
      const backend = createMockOrderBackend({ delayMs: 0 });
      const wire = backend.storeStatusWire;
      await wire.setAccepting("run-1", true);
      return { backend, wire };
    }

    it("새 실행의 첫 신호는 다른 PC가 없으면 OFF, 있으면 그대로다", async () => {
      const { backend, wire } = await running();
      expect((await wire.heartbeat("run-1")).accepting).toBe(true);
      backend.dev.setOtherPcOn(true);
      expect((await wire.heartbeat("run-2")).accepting).toBe(true);
      backend.dev.setOtherPcOn(false);
      expect((await wire.heartbeat("run-3")).accepting).toBe(false);
    });

    it("첫 신호보다 먼저 온 종료 알림은 PC를 닫고 OFF로 한다. 두 번째는 바꾸지 않는다", async () => {
      const backend = createMockOrderBackend({ delayMs: 0 });
      const wire = backend.storeStatusWire;
      backend.dev.setOtherPcOn(true);
      backend.dev.otherPcSetsAccepting(true);
      backend.dev.setOtherPcOn(false);
      await wire.close("run-1");
      await expect(wire.heartbeat("run-1")).rejects.toThrow(RunEndedError);
      backend.dev.setOtherPcOn(true);
      expect((await wire.heartbeat("run-2")).accepting).toBe(false);
    });

    it("이미 닫힌 실행의 종료 알림은 다른 PC가 켠 값을 바꾸지 않는다", async () => {
      const { backend, wire } = await running();
      backend.dev.setOtherPcOn(true);
      await wire.close("run-1");
      backend.dev.setOtherPcOn(false);
      await wire.close("run-1");
      backend.dev.setOtherPcOn(true);
      expect((await wire.heartbeat("run-2")).accepting).toBe(true);
    });

    it("끝난 실행의 신호 · 토글은 409다", async () => {
      const { wire } = await running();
      await wire.heartbeat("run-2");
      await expect(wire.heartbeat("run-1")).rejects.toThrow(RunEndedError);
      await expect(wire.setAccepting("run-1", true)).rejects.toThrow(
        RunEndedError,
      );
    });

    it("종료하면 다른 PC가 없을 때만 OFF이고, 그 실행은 끝난다", async () => {
      const { backend, wire } = await running();
      backend.dev.setOtherPcOn(true);
      await wire.close("run-1");
      expect(backend.dev.isAccepting()).toBe(true);
      await expect(wire.heartbeat("run-1")).rejects.toThrow(RunEndedError);
      backend.dev.setOtherPcOn(false);
      await wire.heartbeat("run-2");
      await wire.setAccepting("run-2", true);
      await wire.close("run-2");
      expect(backend.dev.isAccepting()).toBe(false);
    });

    it("자동 OFF 이유는 신호 · 새 실행 · 종료에 남고, 켜거나 끄면 비워진다", async () => {
      const { backend, wire } = await running();
      backend.dev.triggerAutoOff();
      const reason = "UNACCEPTED_STREAK";
      expect(await wire.heartbeat("run-1")).toMatchObject({
        accepting: false,
        autoOffReason: reason,
      });
      await wire.close("run-1");
      expect((await wire.heartbeat("run-2")).autoOffReason).toBe(reason);
      expect(
        (await wire.setAccepting("run-2", false)).autoOffReason,
      ).toBeNull();
    });

    it("다른 PC가 값을 바꾸면 이유가 비워지고 사건이 온다", async () => {
      const { backend, wire } = await running();
      const events: OrderEvent[] = [];
      backend.subscribe(
        (event) => events.push(event),
        () => {},
      );
      backend.dev.triggerAutoOff();
      backend.dev.otherPcSetsAccepting(true);
      expect(await wire.heartbeat("run-1")).toMatchObject({
        accepting: true,
        autoOffReason: null,
      });
      expect(events[events.length - 1]).toMatchObject({
        type: "accepting-changed",
        accepting: true,
      });
    });

    it("화면이 쓰는 storeStatusApi는 409를 새 실행으로 회복한다", async () => {
      const { backend } = await running();
      await backend.storeStatusApi.setAcceptingOrders(true);
      await backend.storeStatusWire.heartbeat("other"); // 앞 실행을 끝낸다
      const result = await backend.storeStatusApi.heartbeat();
      expect(result).toMatchObject({ accepting: false, recovered: true });
    });
  });

  it("끊기면 구독자에게 알리고, 끊긴 동안 생긴 주문은 보관했다가 조회로 준다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const onClose = vi.fn();
    const events: OrderEvent[] = [];
    backend.subscribe((e) => events.push(e), onClose);

    backend.dev.setConnected(false);
    backend.dev.addOrders(1);
    backend.dev.setConnected(true);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(0);
    expect(await backend.api.fetchOrders()).toHaveLength(1);
  });

  it("조회에는 취소된 주문이 들어 있지 않고, updatedAt은 계속 늘어난다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    backend.dev.addOrders(3);
    backend.dev.customerCancelsOldestPending();

    const orders = await backend.api.fetchOrders();

    expect(orders).toHaveLength(2);
    const times = orders.map((o) => o.updatedAt);
    expect([...times].sort((x, y) => x - y)).toEqual(times);
    expect(new Set(times).size).toBe(times.length);
  });

  it("[가장 최근 취소 → 환불 완료]: 가장 최근 취소 주문이 환불로 바뀌고 취소 정보에 환불 시각이 붙는다 (T22, 가정)", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const events: OrderEvent[] = [];
    backend.subscribe(
      (e) => events.push(e),
      () => {},
    );
    backend.dev.addOrders(3);
    const ids = (await backend.api.fetchOrders()).map((o) => o.orderId);
    backend.dev.customerCancels(ids[0]);
    await backend.api.changeStatus({
      orderId: ids[1],
      action: "cancel",
      reason: "재료 소진",
      idempotencyKey: "k1",
    });

    backend.dev.refundLatestCancelled();

    const refunded = await backend.historyApi.fetchDetail(ids[1]);
    expect(refunded.status).toBe("refunded");
    expect(refunded.cancel).toMatchObject({ by: "store", reason: "재료 소진" });
    expect(refunded.cancel?.refundedAt).toBe(refunded.updatedAt);
    expect((await backend.historyApi.fetchDetail(ids[0])).status).toBe(
      "customer-cancelled",
    );
    const last = events[events.length - 1];
    expect(last.type === "order-updated" && last.order.status).toBe("refunded");
    // 환불도 처리할 주문 조회에 없다
    expect((await backend.api.fetchOrders()).map((o) => o.orderId)).toEqual([
      ids[2],
    ]);
    // 이미 환불된 주문은 다시 고르지 않는다
    backend.dev.refundLatestCancelled();
    expect((await backend.historyApi.fetchDetail(ids[0])).status).toBe(
      "refunded",
    );
  });

  it("isCancelledStatus: 매장취소 · 고객취소 · 환불만 취소로 본다 (T22)", () => {
    const all: OrderStatus[] = [
      "pending",
      "preparing",
      "ready",
      "picked-up",
      "store-cancelled",
      "customer-cancelled",
      "refunded",
    ];
    expect(all.filter(isCancelledStatus)).toEqual([
      "store-cancelled",
      "customer-cancelled",
      "refunded",
    ]);
  });

  it("전체 주문 삭제는 취소 · 픽업완료까지 모두 지우고 구독자에게 알린다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const events: string[] = [];
    backend.subscribe(
      (e) => events.push(e.type),
      () => {},
    );
    backend.dev.addOrders(2);
    backend.dev.customerCancelsOldestPending();
    backend.dev.deleteAllOrders();
    expect(await backend.api.fetchOrders()).toEqual([]);
    expect(events[events.length - 1]).toBe("orders-cleared");
    backend.dev.addOrders(1);
    const [fresh] = await backend.api.fetchOrders();
    expect(fresh.pickupNumber).toBe(900); // 지우면 지금 번호대의 시작 번호부터 다시 센다
    expect(fresh.orderId).not.toBe("mock-order-1"); // 지우기 전 orderId는 다시 쓰지 않는다
  });

  describe("픽업번호 번호대 (SPEC-settings-order 14장)", () => {
    const numbers = async (
      backend: ReturnType<typeof createMockOrderBackend>,
    ) => (await backend.api.fetchOrders()).map((o) => o.pickupNumber);

    it("번호대 안에서 매기고, 끝 다음은 시작 번호, 취소된 번호를 채워 쓰지 않고 차례대로 간다", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date(2026, 11, 9, 10, 0));
        const backend = createMockOrderBackend({ delayMs: 0 });
        backend.dev.addOrders(2);
        expect(await numbers(backend)).toEqual([900, 901]);
        backend.dev.customerCancelsOldestPending();
        backend.dev.addOrders(99);
        const all = await numbers(backend);
        expect(all[0]).toBe(901);
        expect(all[all.length - 2]).toBe(999);
        expect(all[all.length - 1]).toBe(900); // 999 다음은 다시 900 (취소된 900을 건너뛰지 않고 돌아온 것)
        expect(all).toHaveLength(100);
      } finally {
        vi.useRealTimers();
      }
    });

    it("바꾼 번호대는 다음 날 0시부터 쓰고, 0시가 지나면 시작 번호부터 다시 센다", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date(2026, 11, 9, 23, 58));
        const backend = createMockOrderBackend({ delayMs: 0 });
        backend.dev.addOrders(2);
        await backend.orderSettingsApi.save({
          ...backend.orderSettingsApi.current(),
          pickupRange: { start: 300, end: 399 },
        });
        backend.dev.addOrders(1);
        expect(await numbers(backend)).toEqual([900, 901, 902]);

        vi.setSystemTime(new Date(2026, 11, 10, 0, 0));
        backend.dev.addOrders(2);
        expect((await numbers(backend)).slice(3)).toEqual([300, 301]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("오늘 나간 번호가 없으면 바꾼 번호대를 첫 주문부터 쓴다", async () => {
      const backend = createMockOrderBackend({ delayMs: 0 });
      await backend.orderSettingsApi.save({
        pickupRange: { start: 300, end: 399 },
      });
      backend.dev.addOrders(2);
      expect(await numbers(backend)).toEqual([300, 301]);
    });

    it("어제만 번호가 나갔으면 0시 직후 저장한 번호대가 바로 적용된다", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date(2026, 11, 9, 23, 59));
        const backend = createMockOrderBackend({ delayMs: 0 });
        backend.dev.addOrders(1);
        vi.setSystemTime(new Date(2026, 11, 10, 0, 1));
        const saved = await backend.orderSettingsApi.save({
          pickupRange: { start: 300, end: 399 },
        });
        expect(saved.pickupRangeStartsOn).toBeNull();
        backend.dev.addOrders(1);
        expect((await numbers(backend))[1]).toBe(300);
      } finally {
        vi.useRealTimers();
      }
    });

    it("0시 직전에 몰려 주문 시각이 1ms씩 밀려도, 번호는 서버 시계의 날로 매기고 0시 뒤 첫 건은 새 번호대 시작이다", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date(2026, 11, 9, 12, 0));
        const backend = createMockOrderBackend({
          delayMs: 0,
          pickupRange: { start: 100, end: 199 },
        });
        backend.dev.addOrders(1);
        await backend.orderSettingsApi.save({
          ...backend.orderSettingsApi.current(),
          pickupRange: { start: 900, end: 999 },
        });
        // 시계는 23:59:59.999에 멈춰 있다. 두 번째 주문의 정렬용 시각은 1ms 밀려 다음 날 0시가 되지만, 실제로는 아직 0시 전이다.
        vi.setSystemTime(new Date(2026, 11, 9, 23, 59, 59, 999));
        backend.dev.addOrders(2);
        expect(await numbers(backend)).toEqual([100, 101, 102]);
        vi.setSystemTime(new Date(2026, 11, 10, 0, 0, 1));
        backend.dev.addOrders(1);
        expect((await numbers(backend))[3]).toBe(900);
      } finally {
        vi.useRealTimers();
      }
    });

    it("발급 시각을 한 번만 읽어, 읽는 사이에 0시가 지나도 번호대와 날짜가 어긋나지 않는다", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date(2026, 11, 9, 12, 0));
        const backend = createMockOrderBackend({
          delayMs: 0,
          pickupRange: { start: 100, end: 199 },
        });
        backend.dev.addOrders(1);
        await backend.orderSettingsApi.save({
          ...backend.orderSettingsApi.current(),
          pickupRange: { start: 900, end: 999 },
        });
        // 시계를 읽을 때마다 1ms씩 가게 해, 주문 하나를 만드는 동안 0시를 넘기게 한다.
        let t = new Date(2026, 11, 9, 23, 59, 59, 998).getTime();
        const now = vi.spyOn(Date, "now").mockImplementation(() => t++);
        backend.dev.addOrders(1);
        now.mockRestore();
        // 옛 날짜면 옛 번호대로 이어서(101), 새 날짜면 새 번호대 시작(900). 섞이면(옛 번호대 + 새 날짜 → 100) 안 된다.
        expect([101, 900]).toContain((await numbers(backend))[1]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("번호대를 바꾸지 않아도 0시가 지나면 시작 번호부터 다시 센다", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date(2026, 11, 9, 23, 59));
        const backend = createMockOrderBackend({ delayMs: 0 });
        backend.dev.addOrders(3);
        vi.setSystemTime(new Date(2026, 11, 10, 0, 1));
        backend.dev.addOrders(1);
        expect((await numbers(backend))[3]).toBe(900);
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
