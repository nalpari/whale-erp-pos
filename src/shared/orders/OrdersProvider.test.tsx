import { act, render } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockAuthApi, type Session } from "../api/auth";
import {
  createMockOrderFeed,
  type OrderEvent,
  type OrderFeed,
} from "../api/order-feed";
import {
  createMockOrderBackend,
  type Order,
  type OrderApi,
} from "../api/orders";
import { RunEndedError, type AcceptanceState } from "../api/store-status";
import { ServerError } from "../api/auth";
import { TransportError } from "../api/http";
import { createFakeLogApi } from "../log/log-api";
import { logMessages } from "../log/log-messages";
import { createFakeWindow } from "../../test/fakes";
import {
  AppShellProvider,
  useAppShell,
} from "../../features/app-shell/AppShellContext";
import {
  createFakePrinterApi,
  createMemoryPrinterSettingsStore,
} from "../printer/printer-api";
import { createMemoryTokenStore } from "../session/token-store";
import type { SoundPlayer } from "../sound/sound-player";
import {
  HEARTBEAT_MS,
  POLL_MS,
  type RemakeOutcome,
  type StatusOutcome,
} from "./order-sync";
import { ORDER_MESSAGES } from "./order-texts";
import { OrdersProvider } from "./OrdersProvider";
import { useOrders, type OrdersContextValue } from "./orders-context";

const STORE: Session = {
  accountType: "store",
  store: { id: 1, code: "ST000001", name: "시험 점포" },
  accessToken: "t",
};

let orders: OrdersContextValue;
let shell: ReturnType<typeof useAppShell>;

function Probe() {
  const latestOrders = useOrders();
  const latestShell = useAppShell();
  // 렌더 중에는 바깥 변수를 바꾸지 않는다. 효과는 act 안에서 끝나므로 테스트는 곧바로 읽을 수 있다.
  useEffect(() => {
    orders = latestOrders;
    shell = latestShell;
  });
  return null;
}

function makeSound() {
  return { playNewOrder: vi.fn(), playWarning: vi.fn() } satisfies SoundPlayer;
}

/** 연결 신호의 응답 하나. */
function beatState(extra: { serverTime?: unknown } = {}): AcceptanceState {
  return { accepting: false, autoOffReason: null, ...extra } as AcceptanceState;
}

interface Setup {
  subscribeHeartbeat?: (onTick: () => void) => () => void;
  api?: OrderApi;
  feed?: OrderFeed;
  backend?: ReturnType<typeof createMockOrderBackend>;
  session?: Session | null;
}

async function setup(options: Setup = {}) {
  const backend = options.backend ?? createMockOrderBackend({ delayMs: 0 });
  const sound = makeSound();
  const newOrders: Order[] = [];
  const ui = (session: Session | null) => (
    <AppShellProvider
      windowApi={createFakeWindow().win}
      storeStatusApi={backend.storeStatusApi}
      authApi={createMockAuthApi({ delayMs: 0 })}
      tokenStore={createMemoryTokenStore()}
      printerApi={createFakePrinterApi()}
      printerSettingsStore={createMemoryPrinterSettingsStore()}
      logApi={createFakeLogApi()}
      sound={sound}
      initialSession={session}
    >
      <OrdersProvider
        orderApi={options.api ?? backend.api}
        orderFeed={options.feed ?? createMockOrderFeed(backend)}
        storeStatusApi={backend.storeStatusApi}
        sound={sound}
        subscribeHeartbeat={options.subscribeHeartbeat}
      >
        <Probe />
      </OrdersProvider>
    </AppShellProvider>
  );
  const view = render(
    ui(options.session === undefined ? STORE : options.session),
  );
  await flush();
  const unsubscribe = orders?.onNewOrder((o) => newOrders.push(o));
  return { backend, sound, newOrders, view, unsubscribe, ui };
}

/** 대기 중인 Promise를 모두 처리한다 (시계는 움직이지 않는다). */
async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}
async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("받기 (스펙 3.1 · 3.2)", () => {
  it("로그인하면 처리할 주문을 한 번 조회해 채우고, 첫 조회는 새 주문 신호를 내지 않고 ack한다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    backend.dev.addOrders(3); // 프로그램이 꺼져 있는 동안 들어온 주문
    const ack = vi.spyOn(backend.api, "ackOrders");
    const feed = createMockOrderFeed(backend);
    const { newOrders } = await setup({ backend, feed });
    // 신호는 구독 전에 끝났을 수 있으니 다시 확인용으로 따로 구독한 목록도 본다
    expect(orders.orders).toHaveLength(3);
    expect(orders.pendingOrderCount).toBe(3);
    expect(newOrders).toHaveLength(0);
    expect(ack).toHaveBeenCalledWith(orders.orders.map((o) => o.orderId));
  });

  it("주문 100건을 섞인 순서 · 중복 포함으로 보내도 100건이고 새 주문 신호는 100번이다 (완료 기준 1)", async () => {
    let emit: (e: OrderEvent) => void = () => {};
    const feed: OrderFeed = {
      connect: async ({ onEvent }) => {
        emit = onEvent;
        return () => {};
      },
    };
    const backend = createMockOrderBackend({ delayMs: 0 });
    const { newOrders } = await setup({ backend, feed });
    const make = (i: number): Order => ({
      orderId: `bulk-${i}`,
      orderNumber: "2611180000010001",
      pickupNumber: i,
      status: "pending",
      updatedAt: 100 + i,
      paidAt: 100 + i,
      autoCancelAt: 100 + i + 15 * 60_000,
      arrivalAt: 100 + i + 10 * 60_000,
      items: [{ name: "시험", quantity: 1 }],
      customerName: "홍*동",
      phoneLast4: "0000",
      statusTimes: { preparingAt: null, readyAt: null, pickedUpAt: null },
    });
    const events: OrderEvent[] = [];
    for (let i = 0; i < 100; i += 1) {
      events.push({ eventId: `e${i}`, type: "order-created", order: make(i) });
    }
    // 같은 사건(eventId 같음) 50건 + 같은 주문 다른 사건 50건을 섞는다.
    for (let i = 0; i < 50; i += 1) events.push(events[i]);
    for (let i = 50; i < 100; i += 1) {
      events.push({
        eventId: `dup${i}`,
        type: "order-created",
        order: make(i),
      });
    }
    // 결정적인 섞기
    const shuffled = events
      .map((e, i) => ({ e, k: (i * 7919) % events.length }))
      .sort((a, b) => a.k - b.k)
      .map((x) => x.e);
    act(() => shuffled.forEach((e) => emit(e)));
    await flush();

    expect(orders.orders).toHaveLength(100);
    expect(newOrders).toHaveLength(100);
    expect(new Set(newOrders.map((o) => o.orderId)).size).toBe(100);
  });

  it("실시간으로 들어온 새 주문은 신호를 한 번 내고, 서버에 수신 확인을 보낸다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const ack = vi.spyOn(backend.api, "ackOrders");
    const { newOrders } = await setup({ backend });
    act(() => backend.dev.addOrders(1));
    await flush();

    expect(orders.orders).toHaveLength(1);
    expect(newOrders).toHaveLength(1);
    expect(ack).toHaveBeenLastCalledWith([orders.orders[0].orderId]);
  });

  it("[같은 주문 다시 보내기]를 눌러도 목록과 신호는 늘지 않는다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const { newOrders } = await setup({ backend });
    act(() => backend.dev.addOrders(1));
    act(() => {
      backend.dev.resendLastOrder();
      backend.dev.resendLastOrder();
    });
    await flush();

    expect(orders.orders).toHaveLength(1);
    expect(newOrders).toHaveLength(1);
  });

  it("ack가 실패하면 다음 조회 때 다시 보낸다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const ack = vi
      .spyOn(backend.api, "ackOrders")
      .mockRejectedValueOnce(new Error("실패"));
    await setup({ backend });
    act(() => backend.dev.addOrders(1));
    await flush();
    expect(ack).toHaveBeenCalledTimes(1);

    await advance(POLL_MS);

    expect(ack).toHaveBeenCalledTimes(2);
    expect(ack).toHaveBeenLastCalledWith([orders.orders[0].orderId]);
  });

  it("30초 재조회가 실시간으로 못 받은 주문을 채운다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const silentFeed: OrderFeed = { connect: async () => () => {} };
    const { newOrders } = await setup({ backend, feed: silentFeed });
    act(() => backend.dev.addOrders(2)); // 실시간으로는 안 온다
    await flush();
    expect(orders.orders).toHaveLength(0);

    await advance(POLL_MS);

    expect(orders.orders).toHaveLength(2);
    expect(newOrders).toHaveLength(2);
  });

  it("[새로고침]은 서버에서 전체를 다시 받고 로그인 · 주문받기는 그대로 둔다 (Q05)", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const silentFeed: OrderFeed = { connect: async () => () => {} };
    await setup({ backend, feed: silentFeed });
    await act(async () => shell.actions.requestAccepting(true));
    await flush();
    act(() => backend.dev.addOrders(1));

    await act(async () => {
      await orders.refresh();
    });

    expect(orders.orders).toHaveLength(1);
    expect(shell.state.session).not.toBeNull();
    expect(shell.state.accepting).toBe(true);
  });

  it("로그아웃하면 실시간 연결을 닫는다", async () => {
    const stop = vi.fn();
    const feed: OrderFeed = { connect: async () => stop };
    await setup({ feed });

    act(() => shell.actions.openDialog("logout"));
    await act(async () => shell.actions.confirmDialog());
    await flush();

    expect(stop).toHaveBeenCalled();
  });

  it("다시 연결 중에 로그아웃해도 연결 상태는 처음으로 돌아간다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    await setup({ backend });
    act(() => backend.dev.setConnected(false));
    await flush();
    expect(orders.connection).toBe("reconnecting");

    act(() => shell.actions.openDialog("logout"));
    await act(async () => shell.actions.confirmDialog());
    await flush();

    expect(orders.connection).toBe("connected");
  });

  it("로그아웃하면 수신을 멈추고 목록을 비운다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    backend.dev.addOrders(2);
    const hb = vi.spyOn(backend.storeStatusWire, "heartbeat");
    await setup({ backend });
    expect(orders.orders).toHaveLength(2);
    expect(hb).toHaveBeenCalledTimes(1); // 로그인 직후의 첫 신호

    act(() => shell.actions.openDialog("logout"));
    await act(async () => shell.actions.confirmDialog());
    await flush();
    expect(shell.state.session).toBeNull();
    expect(orders.orders).toHaveLength(0);

    await advance(HEARTBEAT_MS * 4);
    expect(hb).toHaveBeenCalledTimes(1);
    // 끊어진 실시간 연결로 들어오는 주문도 받지 않는다.
    act(() => backend.dev.addOrders(1));
    await flush();
    expect(orders.orders).toHaveLength(0);
  });
});

describe("상태 변경 (스펙 3.3)", () => {
  async function withOnePending() {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const ctx = await setup({ backend });
    act(() => backend.dev.addOrders(1));
    await flush();
    return { backend, ctx, id: orders.orders[0].orderId };
  }

  it("서버 성공 뒤에만 상태가 바뀌고 접수되면 '접수됨' 신호를 낸다", async () => {
    const { backend, id } = await withOnePending();
    const accepted = vi.fn();
    orders.onAccepted(accepted);
    let release: () => void = () => {};
    const real = backend.api.changeStatus.bind(backend.api);
    vi.spyOn(backend.api, "changeStatus").mockImplementation(
      (req) =>
        new Promise((resolve, reject) => {
          release = () => real(req).then(resolve, reject);
        }),
    );

    let outcome: Promise<StatusOutcome> = Promise.resolve({ ok: true });
    act(() => {
      outcome = orders.changeStatus(id, "accept");
    });
    await flush();
    expect(orders.orders[0].status).toBe("pending"); // 아직 서버 응답 전
    expect(orders.inFlight[id]).toBe(true);
    expect(accepted).not.toHaveBeenCalled();

    release();
    await flush();

    await expect(outcome).resolves.toEqual({ ok: true });
    expect(orders.orders[0].status).toBe("preparing");
    expect(orders.inFlight[id]).toBeUndefined();
    expect(accepted).toHaveBeenCalledTimes(1);
  });

  it("접수 → 제조완료 → 픽업완료까지 표대로 간다", async () => {
    const { id } = await withOnePending();
    for (const [action, status] of [
      ["accept", "preparing"],
      ["complete", "ready"],
      ["pickup", "picked-up"],
    ] as const) {
      await act(async () => {
        await expect(orders.changeStatus(id, action)).resolves.toEqual({
          ok: true,
        });
      });
      expect(orders.orders[0].status).toBe(status);
    }
  });

  it("다른 PC가 먼저 처리했으면 서버의 최신 상태로 맞추고 문구를 돌려준다 (Q13)", async () => {
    const { backend, id } = await withOnePending();
    // 실시간 연결이 놓친 것처럼 서버에서만 바꾼다.
    vi.spyOn(backend.api, "changeStatus").mockResolvedValueOnce({
      kind: "already-handled",
      order: { ...orders.orders[0], status: "preparing", updatedAt: 9e15 },
    });

    let outcome: StatusOutcome | undefined;
    await act(async () => {
      outcome = await orders.changeStatus(id, "accept");
    });

    expect(outcome).toEqual({
      ok: false,
      reason: "already-handled",
      message: ORDER_MESSAGES.alreadyHandled,
    });
    expect(orders.orders[0].status).toBe("preparing");
  });

  it("서버가 too-late로 거절하면 상태를 바꾸지 않고 안내 문구를 돌려준다 (T18)", async () => {
    const { backend, id } = await withOnePending();
    for (const action of ["accept", "complete", "pickup"] as const) {
      await act(async () => {
        await orders.changeStatus(id, action);
      });
    }
    vi.spyOn(backend.api, "changeStatus").mockResolvedValueOnce({
      kind: "too-late",
      order: { ...orders.orders[0] },
    });

    let outcome: StatusOutcome | undefined;
    await act(async () => {
      outcome = await orders.changeStatus(id, "cancel", "영업 종료");
    });

    expect(outcome).toEqual({
      ok: false,
      reason: "too-late",
      message: ORDER_MESSAGES.tooLate,
    });
    expect(ORDER_MESSAGES.tooLate).toBe("취소할 수 있는 시간이 지났습니다.");
    expect(orders.orders[0].status).toBe("picked-up");
  });

  it("고객이 먼저 취소했으면 고객취소로 맞추고 문구를 돌려준다 (Q19)", async () => {
    const { backend, id } = await withOnePending();
    vi.spyOn(backend.api, "changeStatus").mockResolvedValueOnce({
      kind: "customer-cancelled",
      order: {
        ...orders.orders[0],
        status: "customer-cancelled",
        updatedAt: 9e15,
      },
    });

    let outcome: StatusOutcome | undefined;
    await act(async () => {
      outcome = await orders.changeStatus(id, "accept");
    });

    expect(outcome).toEqual({
      ok: false,
      reason: "customer-cancelled",
      message: ORDER_MESSAGES.customerCancelled,
    });
    expect(orders.orders[0].status).toBe("customer-cancelled");
    expect(orders.pendingOrderCount).toBe(0);
  });

  it("실패 · 다른 PC · 고객 취소 때는 '접수됨' 신호를 내지 않는다 (Q13: 누른 PC만 출력)", async () => {
    const { backend, id } = await withOnePending();
    const accepted = vi.fn();
    orders.onAccepted(accepted);
    const base = orders.orders[0];
    vi.spyOn(backend.api, "changeStatus")
      .mockResolvedValueOnce({
        kind: "already-handled",
        order: { ...base, status: "preparing", updatedAt: 9e15 },
      })
      .mockResolvedValueOnce({
        kind: "customer-cancelled",
        order: { ...base, status: "customer-cancelled", updatedAt: 9e15 + 1 },
      })
      .mockRejectedValueOnce(new Error("500"));

    await act(async () => {
      await orders.changeStatus(id, "accept");
    });
    expect(accepted).not.toHaveBeenCalled();
    // 두 번째 · 세 번째는 접수대기가 아니라 표가 거절하므로 서버 오류만 따로 확인한다.
    expect(orders.orders[0].status).toBe("preparing");
  });

  it("서버 오류일 때도 '접수됨' 신호를 내지 않는다", async () => {
    const { backend, id } = await withOnePending();
    const accepted = vi.fn();
    orders.onAccepted(accepted);
    vi.spyOn(backend.api, "changeStatus").mockRejectedValueOnce(
      new Error("500"),
    );

    await act(async () => {
      await orders.changeStatus(id, "accept");
    });

    expect(accepted).not.toHaveBeenCalled();
  });

  it("[주문취소] 사유를 서버 요청에 실어 보낸다 (Q17)", async () => {
    const { backend, id } = await withOnePending();
    const spy = vi.spyOn(backend.api, "changeStatus");

    await act(async () => {
      await orders.changeStatus(id, "cancel", "재료 소진");
    });

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ action: "cancel", reason: "재료 소진" }),
    );
    expect(orders.orders[0].status).toBe("store-cancelled");
  });

  it("서버 오류면 목록을 바꾸지 않고 실패 문구를 돌려준다 (Q51 ②)", async () => {
    const { backend, id } = await withOnePending();
    vi.spyOn(backend.api, "changeStatus").mockRejectedValueOnce(
      new Error("500"),
    );

    let outcome: StatusOutcome | undefined;
    await act(async () => {
      outcome = await orders.changeStatus(id, "accept");
    });

    expect(outcome).toEqual({
      ok: false,
      reason: "failed",
      message: ORDER_MESSAGES.failed,
    });
    expect(orders.orders[0].status).toBe("pending");
    expect(orders.inFlight[id]).toBeUndefined();
  });

  it("10초 안에 응답이 없으면 실패로 끝나고 목록은 그대로다", async () => {
    const { backend, id } = await withOnePending();
    vi.spyOn(backend.api, "changeStatus").mockReturnValue(
      new Promise(() => {}),
    );

    let outcome: StatusOutcome | undefined;
    act(() => {
      void orders.changeStatus(id, "accept").then((o) => (outcome = o));
    });
    await advance(9_999);
    expect(outcome).toBeUndefined();
    await advance(1);

    expect(outcome).toEqual({
      ok: false,
      reason: "failed",
      message: ORDER_MESSAGES.failed,
    });
    expect(orders.orders[0].status).toBe("pending");
  });

  it("시간 초과 뒤 다시 누르면 같은 멱등키로 보내, 서버가 늦게 처리했어도 '접수됨' 신호가 한 번 나간다 (스펙 3.3-1)", async () => {
    // 실시간 사건이 아직 안 온 경우(목록은 접수대기 그대로)를 만들려고 사건이 오지 않는 연결을 쓴다.
    const backend = createMockOrderBackend({ delayMs: 0 });
    const silentFeed: OrderFeed = { connect: async () => () => {} };
    await setup({ backend, feed: silentFeed });
    act(() => backend.dev.addOrders(1));
    await advance(POLL_MS);
    const id = orders.orders[0].orderId;
    const accepted = vi.fn();
    orders.onAccepted(accepted);
    const real = backend.api.changeStatus.bind(backend.api);
    const spy = vi
      .spyOn(backend.api, "changeStatus")
      .mockImplementationOnce((req) => {
        void real(req); // 서버는 처리했지만 응답이 오지 않는다
        return new Promise(() => {});
      })
      .mockImplementation((req) => real(req));

    act(() => void orders.changeStatus(id, "accept"));
    await advance(10_000); // 시간 초과
    expect(accepted).not.toHaveBeenCalled();
    expect(orders.orders[0].status).toBe("pending");

    let outcome: StatusOutcome | undefined;
    await act(async () => {
      outcome = await orders.changeStatus(id, "accept");
    });

    expect(spy.mock.calls[1][0].idempotencyKey).toBe(
      spy.mock.calls[0][0].idempotencyKey,
    );
    expect(outcome).toEqual({ ok: true });
    expect(orders.orders[0].status).toBe("preparing");
    expect(accepted).toHaveBeenCalledTimes(1);
  });

  it("시간 초과 난 접수를 서버가 늦게 처리해 제조중으로 들어오면 같은 키로 한 번 더 물어 '접수됨' 신호를 한 번 낸다 (결정 A-1)", async () => {
    const { backend, id } = await withOnePending();
    const accepted = vi.fn();
    orders.onAccepted(accepted);
    const real = backend.api.changeStatus.bind(backend.api);
    const spy = vi
      .spyOn(backend.api, "changeStatus")
      .mockImplementationOnce((req) => {
        void real(req); // 서버는 처리했지만 응답이 오지 않는다 (실시간 사건은 온다)
        return new Promise(() => {});
      })
      .mockImplementation((req) => real(req));

    act(() => void orders.changeStatus(id, "accept"));
    await advance(10_000); // 시간 초과. 그 사이 실시간 사건으로 목록은 이미 제조중이다.
    await flush();

    expect(orders.orders[0].status).toBe("preparing");
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[1][0]).toMatchObject({
      action: "accept",
      idempotencyKey: spy.mock.calls[0][0].idempotencyKey,
    });
    expect(accepted).toHaveBeenCalledTimes(1);

    // 이후 조회가 와도 다시 묻거나 신호를 또 내지 않는다.
    await advance(POLL_MS * 2);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(accepted).toHaveBeenCalledTimes(1);
  });

  it("다시 물어도 실패하면 기억을 남겨 다음 조회 때 다시 묻는다", async () => {
    const { backend, id } = await withOnePending();
    const accepted = vi.fn();
    orders.onAccepted(accepted);
    const real = backend.api.changeStatus.bind(backend.api);
    const spy = vi
      .spyOn(backend.api, "changeStatus")
      .mockImplementationOnce((req) => {
        void real(req);
        return new Promise(() => {});
      })
      .mockRejectedValueOnce(new Error("500"))
      .mockImplementation((req) => real(req));

    act(() => void orders.changeStatus(id, "accept"));
    await advance(10_000);
    await flush();
    expect(accepted).not.toHaveBeenCalled();

    await advance(POLL_MS);

    expect(spy).toHaveBeenCalledTimes(3);
    expect(accepted).toHaveBeenCalledTimes(1);
  });

  it("다른 PC가 먼저 접수한 주문이면 다시 물어도 '접수됨' 신호를 내지 않는다 (Q13)", async () => {
    const { backend, id } = await withOnePending();
    const accepted = vi.fn();
    orders.onAccepted(accepted);
    vi.spyOn(backend.api, "changeStatus")
      .mockReturnValueOnce(new Promise(() => {})) // 서버는 이 요청을 못 받았다
      .mockImplementationOnce(async () => ({
        kind: "already-handled" as const,
        order: {
          ...orders.orders[0],
          status: "preparing" as const,
          updatedAt: 9e15,
        },
      }));

    act(() => void orders.changeStatus(id, "accept"));
    await advance(10_000);
    act(() => backend.dev.otherPcAcceptsOldestPending()); // 다른 PC가 접수 → 제조중으로 들어온다
    await flush();

    expect(orders.orders[0].status).toBe("preparing");
    expect(accepted).not.toHaveBeenCalled();
  });

  it("시간 초과 난 접수의 주문이 취소로 끝나면 다시 묻지 않는다", async () => {
    const { backend, id } = await withOnePending();
    const spy = vi
      .spyOn(backend.api, "changeStatus")
      .mockReturnValue(new Promise(() => {}));

    act(() => void orders.changeStatus(id, "accept"));
    await advance(10_000);
    act(() => backend.dev.customerCancelsOldestPending());
    await flush();
    await advance(POLL_MS * 2);

    expect(orders.orders[0].status).toBe("customer-cancelled");
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("접수 결과를 확인하는 동안 같은 주문의 다른 버튼은 막고, 그 사이 주문이 취소되면 늦게 온 ok로 '접수됨' 신호를 내지 않는다", async () => {
    const { backend, id } = await withOnePending();
    const accepted = vi.fn();
    orders.onAccepted(accepted);
    const real = backend.api.changeStatus.bind(backend.api);
    let resolveConfirm: (
      r: Awaited<ReturnType<typeof real>>,
    ) => void = () => {};
    vi.spyOn(backend.api, "changeStatus")
      .mockImplementationOnce((req) => {
        void real(req); // 서버는 처리했지만 응답이 오지 않는다
        return new Promise(() => {});
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveConfirm = resolve;
          }),
      )
      .mockImplementation((req) => real(req));

    act(() => void orders.changeStatus(id, "accept"));
    await advance(10_000); // 시간 초과 → 제조중으로 보이므로 결과 확인 시작
    await flush();
    expect(orders.inFlight[id]).toBe(true);
    let blocked: StatusOutcome | undefined;
    await act(async () => {
      blocked = await orders.changeStatus(id, "complete");
    });
    expect(blocked).toEqual({ ok: false, reason: "busy" });

    // 확인 응답이 오기 전에 주문이 끝났다 (예: 서버가 취소했다).
    await act(async () => {
      await real({
        orderId: id,
        action: "cancel",
        reason: "시험",
        idempotencyKey: "other",
      });
    });
    await flush();
    expect(orders.orders[0].status).toBe("store-cancelled");
    resolveConfirm({ kind: "ok", order: orders.orders[0] });
    await flush();

    expect(accepted).not.toHaveBeenCalled();
    expect(orders.inFlight[id]).toBeUndefined();
  });

  it("[새로고침]은 성공하면 true, 조회에 실패하면 false를 돌려준다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    await setup({ backend });

    let ok: boolean | undefined;
    await act(async () => {
      ok = await orders.refresh();
    });
    expect(ok).toBe(true);

    vi.spyOn(backend.api, "fetchOrders").mockRejectedValue(new Error("500"));
    await act(async () => {
      ok = await orders.refresh();
    });
    expect(ok).toBe(false);
  });

  it("이미 다시 연결을 시도하는 중에 [새로고침]을 누르면 그 시도의 결과를 기다린다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    await setup({ backend });
    act(() => backend.dev.setConnected(false));
    await flush();
    act(() => backend.dev.setConnected(true));
    const real = backend.api.fetchOrders.bind(backend.api);
    let release: () => void = () => {};
    const fetchSpy = vi.spyOn(backend.api, "fetchOrders").mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve(real());
        }),
    );
    await advance(1000); // 타이머로 시작한 시도가 조회 응답을 기다리는 중

    let result: boolean | undefined;
    act(() => {
      void orders.refresh().then((ok) => (result = ok));
    });
    await flush();
    expect(result).toBeUndefined(); // 끝나기 전에는 실패로 단정하지 않는다
    release();
    await flush();

    expect(result).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1); // 같은 시도를 같이 쓴다
  });

  it("[주문취소]는 사유가 없거나 공백뿐이면 요청을 보내지 않는다 (결정 B-1)", async () => {
    const { backend, id } = await withOnePending();
    const spy = vi.spyOn(backend.api, "changeStatus");

    for (const reason of [undefined, "", "   "]) {
      let outcome: StatusOutcome | undefined;
      await act(async () => {
        // 타입이 막는 호출이라 일부러 우회해 실행 시점 방어를 확인한다.
        outcome = await (
          orders.changeStatus as (
            id: string,
            action: "cancel",
            reason?: string,
          ) => Promise<StatusOutcome>
        )(id, "cancel", reason);
      });
      expect(outcome).toEqual({ ok: false, reason: "not-allowed" });
    }

    expect(spy).not.toHaveBeenCalled();
    expect(orders.orders[0].status).toBe("pending");
  });

  it("사유 앞뒤 공백은 지우고 보낸다", async () => {
    const { backend, id } = await withOnePending();
    const spy = vi.spyOn(backend.api, "changeStatus");

    await act(async () => {
      await orders.changeStatus(id, "cancel", "  재료 소진  ");
    });

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ action: "cancel", reason: "재료 소진" }),
    );
  });

  it("사유 없는 [주문취소] 호출은 타입 검사에서 막힌다", () => {
    // 컴파일 시점 확인용: 아래 호출은 타입 오류여야 한다 (실행하지 않는다).
    const never = () => {
      // @ts-expect-error 취소는 사유가 필요하다
      void orders.changeStatus("o1", "cancel");
      // @ts-expect-error 취소가 아닌 동작은 사유를 받지 않는다
      void orders.changeStatus("o1", "accept", "사유");
    };
    expect(never).toBeTypeOf("function");
  });

  it("확정 응답을 받은 뒤의 다음 누름은 새 멱등키를 쓴다", async () => {
    const { backend, id } = await withOnePending();
    const spy = vi.spyOn(backend.api, "changeStatus");
    await act(async () => {
      await orders.changeStatus(id, "accept");
      await orders.changeStatus(id, "complete");
    });
    expect(spy.mock.calls[0][0].idempotencyKey).not.toBe(
      spy.mock.calls[1][0].idempotencyKey,
    );
  });

  it("새 주문 · 접수 신호를 받는 쪽이 예외를 던져도 수신과 요청 결과는 그대로다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    await setup({ backend });
    orders.onNewOrder(() => {
      throw new Error("구독자 오류");
    });
    const second = vi.fn();
    orders.onNewOrder(second);
    orders.onAccepted(() => {
      throw new Error("구독자 오류");
    });

    act(() => backend.dev.addOrders(2));
    await flush();

    expect(orders.orders).toHaveLength(2);
    expect(second).toHaveBeenCalledTimes(2);
    await act(async () => {
      await expect(
        orders.changeStatus(orders.orders[0].orderId, "accept"),
      ).resolves.toEqual({ ok: true });
    });
    expect(orders.connection).toBe("connected");
  });

  it("같은 주문을 두 번 누르면 요청은 한 번만 나간다 (3.3-3)", async () => {
    const { backend, id } = await withOnePending();
    const real = backend.api.changeStatus.bind(backend.api);
    const spy = vi
      .spyOn(backend.api, "changeStatus")
      .mockImplementation((req) => real(req));

    let second: StatusOutcome | undefined;
    await act(async () => {
      const first = orders.changeStatus(id, "accept");
      second = await orders.changeStatus(id, "accept");
      await first;
    });

    expect(spy).toHaveBeenCalledTimes(1);
    expect(second).toEqual({ ok: false, reason: "busy" });
  });

  it("표에 없는 변경은 서버로 보내지 않는다", async () => {
    const { backend, id } = await withOnePending();
    const spy = vi.spyOn(backend.api, "changeStatus");

    let outcome: StatusOutcome | undefined;
    await act(async () => {
      outcome = await orders.changeStatus(id, "pickup"); // 접수대기에서 픽업완료는 불가
    });

    expect(outcome).toEqual({
      ok: false,
      reason: "not-allowed",
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it("[픽업완료]는 즉시 보내고, 5초 안 [완료 취소]는 되돌리기 요청을 보낸다 (11장 F)", async () => {
    const { backend, id } = await withOnePending();
    const spy = vi.spyOn(backend.api, "changeStatus");
    for (const action of ["accept", "complete", "pickup"] as const) {
      await act(async () => {
        await orders.changeStatus(id, action);
      });
    }
    expect(spy).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: "pickup" }),
    );

    await advance(4_000);
    await act(async () => {
      await expect(orders.changeStatus(id, "undo-pickup")).resolves.toEqual({
        ok: true,
      });
    });

    expect(spy).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: "undo-pickup" }),
    );
    expect(orders.orders[0].status).toBe("ready");
  });

  it("5초가 지나면 [완료 취소]를 받지 않는다", async () => {
    const { backend, id } = await withOnePending();
    for (const action of ["accept", "complete", "pickup"] as const) {
      await act(async () => {
        await orders.changeStatus(id, action);
      });
    }
    const spy = vi.spyOn(backend.api, "changeStatus");
    await advance(5_001);

    let outcome: StatusOutcome | undefined;
    await act(async () => {
      outcome = await orders.changeStatus(id, "undo-pickup");
    });

    expect(outcome).toEqual({
      ok: false,
      reason: "not-allowed",
    });
    expect(spy).not.toHaveBeenCalled();
    expect(orders.orders[0].status).toBe("picked-up");
  });

  it("고객이 접수대기 주문을 취소하면 실시간으로 반영한다", async () => {
    const { backend } = await withOnePending();
    act(() => backend.dev.customerCancelsOldestPending());
    await flush();

    expect(orders.orders[0].status).toBe("customer-cancelled");
    expect(orders.pendingOrderCount).toBe(0);
  });

  it("다른 PC가 접수하면 '접수됨' 신호 없이 상태만 맞춘다 (Q13: 누른 PC만 출력)", async () => {
    const { backend } = await withOnePending();
    const accepted = vi.fn();
    orders.onAccepted(accepted);
    act(() => backend.dev.otherPcAcceptsOldestPending());
    await flush();

    expect(orders.orders[0].status).toBe("preparing");
    expect(accepted).not.toHaveBeenCalled();
  });
});

describe("요청 10초 제한: 수신 쪽 요청 (완료 기준 6)", () => {
  it("간격은 스펙 값이다: 연결 신호 15초 · 재조회 30초", () => {
    expect(HEARTBEAT_MS).toBe(15_000);
    expect(POLL_MS).toBe(30_000);
  });

  it("연결 신호가 응답 없이 멈추면 10초 뒤 실패로 세고, 연달아 2번이면 끊긴 것으로 본다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const { sound } = await setup({ backend });
    vi.spyOn(backend.storeStatusWire, "heartbeat").mockReturnValue(
      new Promise(() => {}),
    );

    await advance(HEARTBEAT_MS + 9_999);
    await advance(1); // 첫 실패
    expect(sound.playWarning).not.toHaveBeenCalled();
    await advance(HEARTBEAT_MS - 1); // 두 번째 신호(30초)는 40초에 실패한다
    expect(sound.playWarning).not.toHaveBeenCalled();
    await advance(1);

    // 연달아 2번 실패: 끊긴 것으로 보고 경고음 한 번 (모의 서버는 멀쩡하므로 곧 다시 연결된다)
    expect(sound.playWarning).toHaveBeenCalledTimes(1);
  });

  it("처음 조회가 응답 없이 멈추면 10초 뒤 다시 연결 중이 된다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    vi.spyOn(backend.api, "fetchOrders").mockReturnValue(new Promise(() => {}));
    await setup({ backend });
    expect(orders.connection).toBe("connected");

    await advance(10_000);

    expect(orders.connection).toBe("reconnecting");
  });

  it("다시 연결할 때 연결이 응답 없이 멈추면 10초 뒤 실패로 보고 다음 시도를 예약한다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    let connects = 0;
    let closeFeed: () => void = () => {};
    const feed: OrderFeed = {
      connect: ({ onClose }) => {
        connects += 1;
        if (connects === 1) {
          closeFeed = onClose;
          return Promise.resolve(() => {});
        }
        return new Promise(() => {}); // 이후 시도는 응답이 없다
      },
    };
    await setup({ backend, feed });
    act(() => closeFeed());
    await advance(1000); // 첫 시도 시작
    expect(connects).toBe(2);

    await advance(10_000); // 시간 초과 → 2초 뒤 다음 시도
    expect(connects).toBe(2);
    await advance(2_000);

    expect(connects).toBe(3);
  });
});

describe("연결 상태 (스펙 3.4)", () => {
  it("끊기면 빨간 띠 상태 + 경고음 한 번, 다시 연결되면 전체 재조회와 주문받기 값 유지 (완료 기준 2 · 4)", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const { sound, newOrders } = await setup({ backend });
    await act(async () => shell.actions.requestAccepting(true));
    await flush();
    expect(shell.state.accepting).toBe(true);

    act(() => backend.dev.setConnected(false));
    await flush();

    expect(orders.connection).toBe("reconnecting");
    expect(sound.playWarning).toHaveBeenCalledTimes(1);

    act(() => backend.dev.addOrders(2)); // 끊긴 동안 결제된 주문 (서버가 보관)
    await advance(1000); // 첫 시도: 아직 끊겨 있다
    expect(orders.connection).toBe("reconnecting");
    expect(sound.playWarning).toHaveBeenCalledTimes(1);

    act(() => backend.dev.setConnected(true));
    await advance(2000); // 두 번째 시도

    expect(orders.connection).toBe("connected");
    expect(orders.orders).toHaveLength(2);
    expect(newOrders).toHaveLength(2);
    expect(shell.state.accepting).toBe(true); // 저장값 그대로 (60)
    expect(sound.playWarning).toHaveBeenCalledTimes(1);
  });

  it("다시 연결하는 도중 실시간 연결이 또 끊기면 연결됨으로 돌리지 않고 다시 시도한다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const closers: Array<() => void> = [];
    const feed: OrderFeed = {
      connect: async ({ onClose }) => {
        closers.push(onClose);
        return () => {};
      },
    };
    await setup({ backend, feed });
    const real = backend.api.fetchOrders.bind(backend.api);
    let release: () => void = () => {};
    vi.spyOn(backend.api, "fetchOrders").mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve(real());
        }),
    );

    act(() => closers[0]()); // 끊김 → 다시 연결 중
    await flush();
    await advance(1000); // 첫 시도: 연결은 열었고 조회 응답을 기다리는 중
    expect(closers).toHaveLength(2);
    act(() => closers[1]()); // 그 사이 실시간 연결이 또 끊김
    release();
    await flush();

    expect(orders.connection).toBe("reconnecting");

    await advance(2000); // 한 번 실패했으니 간격 2초
    expect(closers).toHaveLength(3);
    release();
    await flush();

    expect(orders.connection).toBe("connected");
  });

  it("끊긴 동안 서버의 주문받기가 바뀌었으면 다시 연결 뒤 헤더에 반영한다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    await setup({ backend });
    await act(async () => shell.actions.requestAccepting(true));
    await flush();
    expect(shell.state.accepting).toBe(true);
    act(() => backend.dev.setConnected(false));
    await flush();
    // 끊긴 동안 다른 PC가 껐다. 실시간 사건은 받지 못한다.
    act(() => backend.dev.otherPcSetsAccepting(false));
    expect(shell.state.accepting).toBe(true);
    act(() => backend.dev.setConnected(true));
    await advance(1000);

    expect(orders.connection).toBe("connected");
    expect(shell.state.accepting).toBe(false);
  });

  it("다시 연결 간격은 1초 → 2초 → 4초 …로 늘고 최대 30초다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    let attempts = 0;
    let closeFeed: () => void = () => {};
    const feed: OrderFeed = {
      connect: async ({ onClose }) => {
        attempts += 1;
        if (attempts > 1) throw new Error("연결 실패");
        closeFeed = onClose;
        return () => {};
      },
    };
    await setup({ backend, feed });
    expect(attempts).toBe(1);
    act(() => closeFeed());
    await flush();

    const at: number[] = [];
    let elapsed = 0;
    let last = attempts;
    while (elapsed < 140_000 && at.length < 9) {
      await advance(500);
      elapsed += 500;
      if (attempts !== last) {
        at.push(elapsed);
        last = attempts;
      }
    }
    // 끊긴 시각 0 기준: 1초, +2초, +4초, +8초, +16초, +30초, +30초 …
    expect(at.slice(0, 7)).toEqual([
      1000, 3000, 7000, 15000, 31000, 61000, 91000,
    ]);
  });

  it("연결 신호가 연달아 2번 실패하면 끊긴 것으로 본다. 한 번만 실패하면 아니다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const { sound } = await setup({ backend });
    const hb = vi
      .spyOn(backend.storeStatusWire, "heartbeat")
      .mockRejectedValueOnce(new Error("실패"));

    await advance(HEARTBEAT_MS);
    expect(orders.connection).toBe("connected");
    await advance(HEARTBEAT_MS); // 두 번째는 성공
    expect(hb).toHaveBeenCalledTimes(2);
    expect(orders.connection).toBe("connected");

    hb.mockRejectedValue(new Error("실패"));
    await advance(HEARTBEAT_MS);
    expect(orders.connection).toBe("connected");
    await advance(HEARTBEAT_MS);
    expect(orders.connection).toBe("reconnecting");
    expect(sound.playWarning).toHaveBeenCalledTimes(1);
  });

  it("조회도 연달아 실패하면 끊긴 것으로 본다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    await setup({ backend });
    vi.spyOn(backend.api, "fetchOrders").mockRejectedValue(new Error("실패"));

    // 조회는 30초마다 한 번이므로 [새로고침] 한 번 + 30초 조회 한 번이 연달아 실패한다.
    await act(async () => {
      await orders.refresh();
    });
    expect(orders.connection).toBe("connected");
    await advance(POLL_MS);

    expect(orders.connection).toBe("reconnecting");
  });

  it("처음부터 연결하지 못하면 바로 다시 연결 중이 되고, 연결되면 첫 조회는 신호 없이 채운다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    backend.dev.addOrders(2);
    backend.dev.setConnected(false);
    const { sound, newOrders } = await setup({ backend });
    expect(orders.connection).toBe("reconnecting");
    expect(sound.playWarning).toHaveBeenCalledTimes(1);

    act(() => backend.dev.setConnected(true));
    await advance(1000);

    expect(orders.connection).toBe("connected");
    expect(orders.orders).toHaveLength(2);
    expect(newOrders).toHaveLength(0);
  });

  it("다시 연결 중에 [새로고침]을 누르면 기다리지 않고 지금 다시 시도한다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    await setup({ backend });
    act(() => backend.dev.setConnected(false));
    await flush();
    act(() => backend.dev.setConnected(true));

    await act(async () => {
      await orders.refresh();
    });

    expect(orders.connection).toBe("connected");
  });
});

describe("주문받기 (스펙 3.5)", () => {
  it("서버가 자동으로 끄면 확인창 없이 OFF로 바꾸고 빨간 띠 상태 + 알림음 한 번, 켜면 띠가 사라진다 (완료 기준 5)", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const { sound } = await setup({ backend });
    await act(async () => shell.actions.requestAccepting(true));
    await flush();
    expect(shell.state.accepting).toBe(true);

    act(() => backend.dev.triggerAutoOff());
    await flush();

    expect(shell.state.accepting).toBe(false);
    expect(shell.state.dialog).toBeNull();
    expect(shell.state.autoOffBanner).toBe(true);
    expect(sound.playNewOrder).toHaveBeenCalledTimes(1);

    await act(async () => shell.actions.requestAccepting(true));
    await flush();

    expect(shell.state.accepting).toBe(true);
    expect(shell.state.autoOffBanner).toBe(false);
  });

  it("다른 PC가 주문받기를 바꾸면 사건을 받아 바로 신호를 보내고 그 응답을 반영한다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const hb = vi.spyOn(backend.storeStatusWire, "heartbeat");
    const { sound } = await setup({ backend });
    hb.mockClear();

    act(() => backend.dev.otherPcSetsAccepting(true));
    await flush();

    expect(hb).toHaveBeenCalledTimes(1);
    expect(shell.state.accepting).toBe(true);
    expect(shell.state.autoOffBanner).toBe(false);
    expect(sound.playNewOrder).not.toHaveBeenCalled();
  });

  it("사건의 값은 쓰지 않는다: 서버의 답이 헤더에 남는다", async () => {
    let emit: (e: OrderEvent) => void = () => {};
    const feed: OrderFeed = {
      connect: async ({ onEvent }) => {
        emit = onEvent;
        return () => {};
      },
    };
    await setup({ feed });

    act(() =>
      emit({ eventId: "a1", type: "accepting-changed", accepting: true }),
    );
    await flush();

    expect(shell.state.accepting).toBe(false);
  });

  it("같은 자동 OFF 사건이 다시 와도 알림음은 한 번이다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const { sound } = await setup({ backend });

    act(() => {
      backend.dev.triggerAutoOff();
      backend.dev.triggerAutoOff();
    });
    await flush();
    await advance(HEARTBEAT_MS);

    expect(sound.playNewOrder).toHaveBeenCalledTimes(1);
  });

  it("다른 PC에서 끄기를 눌러 이유가 비워지면 띠가 사라진다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    await setup({ backend });
    act(() => backend.dev.triggerAutoOff());
    await flush();
    expect(shell.state.autoOffBanner).toBe(true);

    act(() => backend.dev.otherPcSetsAccepting(false));
    await flush();

    expect(shell.state.autoOffBanner).toBe(false);
  });

  it("로그인 뒤 첫 응답에 이미 자동 OFF 이유가 있으면 띠만 보이고 소리는 없다 (C-1)", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    backend.dev.triggerAutoOff();
    const { sound } = await setup({ backend });
    await advance(HEARTBEAT_MS);

    expect(shell.state.autoOffBanner).toBe(true);
    expect(sound.playNewOrder).not.toHaveBeenCalled();
  });
});

describe("연결 신호 (T31)", () => {
  it("로그인하면 조회를 기다리지 않고 바로 신호를 보낸다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    vi.spyOn(backend.api, "fetchOrders").mockReturnValue(new Promise(() => {}));
    const hb = vi.spyOn(backend.storeStatusWire, "heartbeat");
    await setup({ backend });

    expect(hb).toHaveBeenCalledTimes(1);
  });

  it("알림을 받을 때마다 신호를 보내고, 로그아웃하면 구독을 푼다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const hb = vi.spyOn(backend.storeStatusWire, "heartbeat");
    let tick = () => {};
    const unsubscribe = vi.fn();
    await setup({
      backend,
      subscribeHeartbeat: (onTick) => {
        tick = onTick;
        return unsubscribe;
      },
    });
    await advance(HEARTBEAT_MS * 2);
    expect(hb).toHaveBeenCalledTimes(1); // 화면 타이머는 돌지 않는다
    await act(async () => tick());
    expect(hb).toHaveBeenCalledTimes(2);

    act(() => shell.actions.openDialog("logout"));
    await act(async () => shell.actions.confirmDialog());
    await flush();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it("신호가 가는 중에 알림이 또 와도 실패는 한 번만 센다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    vi.spyOn(backend.storeStatusWire, "heartbeat").mockReturnValue(
      new Promise(() => {}),
    );
    let tick = () => {};
    await setup({
      backend,
      subscribeHeartbeat: (onTick) => {
        tick = onTick;
        return () => {};
      },
    });
    act(() => tick());
    await advance(10_000);

    expect(orders.connection).toBe("connected");
  });

  it("신호가 계속 실패하면 실시간 연결 · 조회가 돼도 연결됨으로 돌리지 않는다. 경고음은 한 번이다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const { sound } = await setup({ backend });
    const hb = vi
      .spyOn(backend.storeStatusWire, "heartbeat")
      .mockRejectedValue(new Error("실패"));
    await advance(HEARTBEAT_MS * 2);
    await advance(60_000);

    expect(orders.connection).toBe("reconnecting");
    expect(sound.playWarning).toHaveBeenCalledTimes(1);

    hb.mockRestore();
    await advance(30_000);
    expect(orders.connection).toBe("connected");
  });

  it("409를 회복하지 못하면 끊김이 아니라 정지다. 경고음은 한 번이다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const hb = vi
      .spyOn(backend.storeStatusWire, "heartbeat")
      .mockResolvedValue({ accepting: true, autoOffReason: null });
    const { sound } = await setup({ backend });
    expect(shell.state.accepting).toBe(true);
    hb.mockClear().mockRejectedValue(new RunEndedError());
    await advance(HEARTBEAT_MS * 4);

    expect(shell.state.halted).toBe(true);
    // 헤더와 위젯이 같은 값을 쓴다. 주문을 못 받는 PC가 ON으로 보이면 안 된다.
    expect(shell.state.accepting).toBe(false);
    expect(orders.connection).toBe("connected");
    expect(sound.playWarning).toHaveBeenCalledTimes(1);
    expect(hb).toHaveBeenCalledTimes(2); // 처음 · 새 ID로 다시
  });

  it("끊긴 동안 409로 정지하면 연결됨으로 돌리고 정지만 남긴다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    await setup({ backend });
    act(() => backend.dev.setConnected(false));
    await flush();
    vi.spyOn(backend.storeStatusWire, "heartbeat").mockRejectedValue(
      new RunEndedError(),
    );
    act(() => backend.dev.setConnected(true));
    await advance(1000);

    expect(orders.connection).toBe("connected");
    expect(shell.state.halted).toBe(true);
  });

  it("종료 알림 뒤(다시시작 실패)에는 새 실행을 만들 때까지 연결됨으로 돌리지 않는다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    await setup({ backend });
    act(() => backend.dev.setConnected(false));
    await flush();
    await act(async () => backend.storeStatusApi.end());
    act(() => backend.dev.setConnected(true));
    await advance(1000);
    expect(orders.connection).toBe("reconnecting");

    act(() => backend.storeStatusApi.begin());
    await advance(30_000);
    expect(orders.connection).toBe("connected");
  });
});

describe("연결 신호의 순서 · 겹침 (T31)", () => {
  async function ticking() {
    const backend = createMockOrderBackend({ delayMs: 0 });
    let onTick = () => {};
    const t = await setup({
      backend,
      subscribeHeartbeat: (next) => {
        onTick = next;
        return () => {};
      },
    });
    const tick = () => act(async () => onTick());
    return { ...t, backend, tick };
  }
  /** 테스트가 끝내는 신호 하나. */
  function heldBeat() {
    let resolve!: (value: AcceptanceState) => void;
    const promise = new Promise<AcceptanceState>((done) => {
      resolve = done;
    });
    return { promise, resolve: () => resolve(beatState()) };
  }

  it("토글과 겹친 신호의 주문받기 값은 반영하지 않는다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    vi.spyOn(backend.storeStatusApi, "heartbeat").mockResolvedValue({
      accepting: true,
      autoOffReason: null,
      overlappedToggle: true,
    });
    await setup({ backend });

    expect(shell.state.accepting).toBe(false);
  });

  it("복구 때 조회가 실패하면 신호를 보내지 않는다", async () => {
    const { backend } = await ticking();
    act(() => backend.dev.setConnected(false));
    await flush();
    vi.spyOn(backend.api, "fetchOrders").mockRejectedValue(new Error("실패"));
    const hb = vi.spyOn(backend.storeStatusWire, "heartbeat");
    act(() => backend.dev.setConnected(true));
    await advance(1000);

    expect(hb).not.toHaveBeenCalled();
  });

  it("끊긴 동안에는 알림이 와도 신호를 보내지 않는다", async () => {
    const { backend, tick } = await ticking();
    act(() => backend.dev.setConnected(false));
    await flush();
    const hb = vi.spyOn(backend.storeStatusWire, "heartbeat");
    await tick();

    expect(hb).not.toHaveBeenCalled();
  });

  it("복구하면 신호 실패 횟수를 처음부터 센다", async () => {
    const { backend, tick } = await ticking();
    const hb = vi
      .spyOn(backend.storeStatusWire, "heartbeat")
      .mockRejectedValueOnce(new Error("실패"))
      .mockRejectedValueOnce(new Error("실패"));
    await tick();
    await tick();
    expect(orders.connection).toBe("reconnecting");
    await advance(1000);
    expect(orders.connection).toBe("connected");

    hb.mockRejectedValueOnce(new Error("실패"));
    await tick();

    expect(orders.connection).toBe("connected");
  });

  it("신호가 가는 중에 온 변경 사건은 끝난 뒤 한 번 더 보낸다", async () => {
    const { backend, tick } = await ticking();
    const held = heldBeat();
    const hb = vi
      .spyOn(backend.storeStatusWire, "heartbeat")
      .mockReturnValueOnce(held.promise);
    await tick();
    act(() => backend.dev.otherPcSetsAccepting(true));
    expect(hb).toHaveBeenCalledTimes(1);
    await act(async () => held.resolve());
    await flush();

    expect(hb).toHaveBeenCalledTimes(2);
  });

  it("복구 신호 중에 온 변경 사건은 복구 직후 한 번 더 보낸다", async () => {
    const { backend } = await ticking();
    act(() => backend.dev.setConnected(false));
    await flush();
    const held = heldBeat();
    const hb = vi
      .spyOn(backend.storeStatusWire, "heartbeat")
      .mockReturnValueOnce(held.promise);
    act(() => backend.dev.setConnected(true));
    await advance(1000);
    expect(hb).toHaveBeenCalledTimes(1);
    act(() => backend.dev.otherPcSetsAccepting(true));
    await act(async () => held.resolve());
    await flush();

    expect(orders.connection).toBe("connected");
    expect(hb).toHaveBeenCalledTimes(2);
    expect(shell.state.accepting).toBe(true);
  });

  it("복구가 함께 기다리던 신호의 답 전에 온 변경 사건은 복구 뒤 한 번 더 보낸다", async () => {
    const { backend, tick } = await ticking();
    const held = heldBeat();
    const hb = vi
      .spyOn(backend.storeStatusWire, "heartbeat")
      .mockReturnValueOnce(held.promise);
    await tick();
    act(() => backend.dev.otherPcSetsAccepting(true));
    act(() => backend.dev.setConnected(false));
    await flush();
    act(() => backend.dev.setConnected(true));
    await advance(1000);
    expect(hb).toHaveBeenCalledTimes(1);
    await act(async () => held.resolve());
    await flush();

    expect(orders.connection).toBe("connected");
    expect(hb).toHaveBeenCalledTimes(2);
  });

  it("사건의 값은 신호의 답 전에 반영하지 않는다", async () => {
    const { backend } = await ticking();
    const held = heldBeat();
    vi.spyOn(backend.storeStatusWire, "heartbeat").mockReturnValueOnce(
      held.promise,
    );
    act(() => backend.dev.otherPcSetsAccepting(true));
    await flush();

    expect(shell.state.accepting).toBe(false);
  });

  it("겹친 신호라도 서버 시각은 쓴다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    vi.spyOn(backend.storeStatusApi, "heartbeat").mockResolvedValue({
      accepting: false,
      autoOffReason: null,
      serverTime: Date.now() + 60_000,
      overlappedToggle: true,
    });
    await setup({ backend });

    expect(orders.serverTimeOffset).toBe(60_000);
  });

  it("다시 로그인한 뒤 첫 답에 이미 자동 OFF 이유가 있으면 소리는 없다 (C-1)", async () => {
    const { backend, sound } = await ticking();
    act(() => shell.actions.openDialog("logout"));
    await act(async () => shell.actions.confirmDialog());
    await flush();
    backend.dev.triggerAutoOff();
    act(() => shell.actions.login(STORE, false));
    await flush();

    expect(shell.state.autoOffBanner).toBe(true);
    expect(sound.playNewOrder).not.toHaveBeenCalled();
  });

  it("켠 뒤 다시 자동 OFF가 되면 알림음이 또 난다", async () => {
    const { backend, sound } = await ticking();
    await act(async () => backend.dev.triggerAutoOff());
    await flush();
    expect(sound.playNewOrder).toHaveBeenCalledTimes(1);

    await act(async () => shell.actions.requestAccepting(true));
    await flush();
    await act(async () => backend.dev.triggerAutoOff());
    await flush();

    expect(sound.playNewOrder).toHaveBeenCalledTimes(2);
  });
});

describe("요청 실패 로그 (T31)", () => {
  afterEach(() => vi.restoreAllMocks());
  const failed = () => vi.spyOn(logMessages, "syncRequestFailed");

  it("신호 실패는 오류 이름과 상태 코드를 남긴다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    await setup({ backend });
    const log = failed();
    vi.spyOn(backend.storeStatusWire, "heartbeat").mockRejectedValueOnce(
      new ServerError(500),
    );
    await advance(HEARTBEAT_MS);

    expect(log.mock.results[0]?.value).toBe(
      "연결 신호 요청 실패: ServerError (상태 500)",
    );
  });

  it.each([
    ["fetch", "주문 조회"],
    ["heartbeat", "연결 신호"],
  ])("복구가 %s 단계에서 실패하면 그 요청으로 적는다", async (step, name) => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    await setup({ backend });
    act(() => backend.dev.setConnected(false));
    await flush();
    const error = new TransportError("network");
    if (step === "fetch") {
      vi.spyOn(backend.api, "fetchOrders").mockRejectedValue(error);
    } else {
      vi.spyOn(backend.storeStatusWire, "heartbeat").mockRejectedValue(error);
    }
    const log = failed();
    act(() => backend.dev.setConnected(true));
    await advance(1000);

    expect(log.mock.results[0]?.value).toBe(
      `${name} 요청 실패: TransportError (연결 실패)`,
    );
  });

  it("복구 중 신호가 멈춘 상태면 요청 실패로 적지 않는다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    await setup({ backend });
    act(() => backend.dev.setConnected(false));
    await flush();
    await act(async () => backend.storeStatusApi.end());
    const log = failed();
    act(() => backend.dev.setConnected(true));
    await advance(1000);

    expect(orders.connection).toBe("reconnecting");
    expect(log).not.toHaveBeenCalled();
  });

  it("신호 뒤 실시간 연결이 또 끊겨 있으면 실시간 연결로 적는다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const closers: Array<() => void> = [];
    const feed: OrderFeed = {
      connect: async ({ onClose }) => {
        closers.push(onClose);
        return () => {};
      },
    };
    await setup({ backend, feed });
    act(() => closers[closers.length - 1]!());
    vi.spyOn(backend.storeStatusApi, "heartbeat").mockImplementationOnce(
      async () => {
        closers[closers.length - 1]!();
        return { accepting: false, autoOffReason: null };
      },
    );
    const log = failed();
    await advance(1000);

    expect(log.mock.results[0]?.value).toBe("실시간 연결 요청 실패: Error");
  });
});

describe("409 회복으로 꺼졌을 때의 띠 (T31)", () => {
  /** 주문받기를 켠 PC. recover()는 다음 신호가 409를 받고 새 실행으로 다시 보내게 한다. */
  async function accepting() {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const t = await setup({ backend });
    await act(async () => shell.actions.requestAccepting(true));
    await flush();
    expect(shell.state.accepting).toBe(true);
    const recover = async () => {
      vi.spyOn(backend.storeStatusWire, "heartbeat").mockRejectedValueOnce(
        new RunEndedError(),
      );
      await advance(HEARTBEAT_MS);
    };
    return { ...t, backend, recover };
  }
  const banner = () => shell.state.recoveryOffBanner;

  it("ON이던 PC가 회복한 신호에서 OFF를 받으면 띠와 경고음 한 번", async () => {
    const { recover, sound } = await accepting();
    await recover();
    await advance(HEARTBEAT_MS * 2);

    expect(shell.state.accepting).toBe(false);
    expect(banner()).toBe(true);
    expect(sound.playWarning).toHaveBeenCalledTimes(1);
  });

  it("끊긴 뒤 복구하는 신호가 회복한 때도 같다", async () => {
    const { backend, sound } = await accepting();
    act(() => backend.dev.setConnected(false));
    await flush();
    sound.playWarning.mockClear();
    vi.spyOn(backend.storeStatusWire, "heartbeat").mockRejectedValueOnce(
      new RunEndedError(),
    );
    act(() => backend.dev.setConnected(true));
    await advance(1000);

    expect(banner()).toBe(true);
    expect(sound.playWarning).toHaveBeenCalledTimes(1);
  });

  it("헤더가 이미 OFF였으면 띄우지 않는다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const { sound } = await setup({ backend });
    vi.spyOn(backend.storeStatusWire, "heartbeat").mockRejectedValueOnce(
      new RunEndedError(),
    );
    await advance(HEARTBEAT_MS);

    expect(banner()).toBe(false);
    expect(sound.playWarning).not.toHaveBeenCalled();
  });

  it("다른 PC가 켜져 있어 답이 ON이면 띄우지 않는다", async () => {
    const { backend, recover, sound } = await accepting();
    backend.dev.setOtherPcOn(true);
    await recover();

    expect(shell.state.accepting).toBe(true);
    expect(banner()).toBe(false);
    expect(sound.playWarning).not.toHaveBeenCalled();
  });

  it("점원이 누른 끄기가 회복한 때는 띄우지 않는다", async () => {
    const { backend, sound } = await accepting();
    vi.spyOn(backend.storeStatusWire, "setAccepting").mockRejectedValueOnce(
      new RunEndedError(),
    );
    act(() => shell.actions.requestAccepting(false));
    await act(async () => shell.actions.confirmDialog());
    await advance(HEARTBEAT_MS);

    expect(shell.state.accepting).toBe(false);
    expect(banner()).toBe(false);
    expect(sound.playWarning).not.toHaveBeenCalled();
  });

  it("토글과 겹쳐 버리는 신호는 띄우지 않는다", async () => {
    const { backend, sound } = await accepting();
    vi.spyOn(backend.storeStatusApi, "heartbeat").mockResolvedValueOnce({
      accepting: false,
      autoOffReason: null,
      recovered: true,
      overlappedToggle: true,
    });
    await advance(HEARTBEAT_MS);

    expect(banner()).toBe(false);
    expect(sound.playWarning).not.toHaveBeenCalled();
  });

  it("새 실행(로그인 · 다시시작 실패)으로 꺼진 것은 띄우지 않는다", async () => {
    const { backend, sound } = await accepting();
    act(() => backend.storeStatusApi.begin());
    await advance(HEARTBEAT_MS);

    expect(shell.state.accepting).toBe(false);
    expect(banner()).toBe(false);
    expect(sound.playWarning).not.toHaveBeenCalled();
  });

  it("409 없이 다른 PC에서 끈 것은 띄우지 않는다", async () => {
    const { backend, sound } = await accepting();
    act(() => backend.dev.otherPcSetsAccepting(false));
    await flush();

    expect(shell.state.accepting).toBe(false);
    expect(banner()).toBe(false);
    expect(sound.playWarning).not.toHaveBeenCalled();
  });

  it("이유가 자동 OFF면 자동 OFF 띠만 보인다", async () => {
    const { backend, sound } = await accepting();
    vi.spyOn(backend.storeStatusApi, "heartbeat").mockResolvedValueOnce({
      accepting: false,
      autoOffReason: "UNACCEPTED_STREAK",
      recovered: true,
    });
    await advance(HEARTBEAT_MS);

    expect(shell.state.autoOffBanner).toBe(true);
    expect(banner()).toBe(false);
    expect(sound.playWarning).not.toHaveBeenCalled();
  });

  it("회복에 실패해 정지하면 정지 띠만 보인다", async () => {
    const { backend, sound } = await accepting();
    vi.spyOn(backend.storeStatusWire, "heartbeat").mockRejectedValue(
      new RunEndedError(),
    );
    await advance(HEARTBEAT_MS);

    expect(shell.state.halted).toBe(true);
    expect(banner()).toBe(false);
    expect(sound.playWarning).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["재전송이 시간 초과", () => new Promise<AcceptanceState>(() => {})],
    ["재전송이 실패", () => Promise.reject(new Error("끊김"))],
  ])("%s하면 다음 신호의 OFF에 띠와 경고음 한 번", async (_name, resend) => {
    const { backend, sound } = await accepting();
    vi.spyOn(backend.storeStatusWire, "heartbeat")
      .mockRejectedValueOnce(new RunEndedError())
      .mockImplementationOnce(resend);
    await advance(HEARTBEAT_MS * 4);

    expect(banner()).toBe(true);
    expect(sound.playWarning).toHaveBeenCalledTimes(1);
  });

  it("재전송이 서버에는 닿고 답만 잃어도 다음 신호에서 띄운다", async () => {
    const { backend, sound } = await accepting();
    const send = backend.storeStatusWire.heartbeat;
    vi.spyOn(backend.storeStatusWire, "heartbeat")
      .mockRejectedValueOnce(new RunEndedError())
      .mockImplementationOnce(async (runUid) => {
        await send(runUid);
        throw new Error("끊김");
      });
    await advance(HEARTBEAT_MS * 2);

    expect(banner()).toBe(true);
    expect(sound.playWarning).toHaveBeenCalledTimes(1);
  });

  it("끊긴 뒤 복구에서 재전송이 실패해도 다음 복구 신호에서 띄운다", async () => {
    const { backend } = await accepting();
    act(() => backend.dev.setConnected(false));
    await flush();
    vi.spyOn(backend.storeStatusWire, "heartbeat")
      .mockRejectedValueOnce(new RunEndedError())
      .mockRejectedValueOnce(new Error("끊김"));
    act(() => backend.dev.setConnected(true));
    await advance(10_000);

    expect(orders.connection).toBe("connected");
    expect(banner()).toBe(true);
  });

  it("점원의 켜기가 먼저 성공하면 뜨지 않는다", async () => {
    const { backend } = await accepting();
    vi.spyOn(backend.storeStatusWire, "heartbeat")
      .mockRejectedValueOnce(new RunEndedError())
      .mockRejectedValueOnce(new Error("끊김"));
    await advance(HEARTBEAT_MS);
    await act(async () => shell.actions.requestAccepting(true));
    await flush();
    act(() => backend.dev.otherPcSetsAccepting(false));
    await flush();

    expect(shell.state.accepting).toBe(false);
    expect(banner()).toBe(false);
  });

  it("회복 표시는 두 번 쓰이지 않는다", async () => {
    const { backend, recover, sound } = await accepting();
    backend.dev.setOtherPcOn(true);
    await recover();
    backend.dev.setOtherPcOn(false);
    act(() => backend.dev.otherPcSetsAccepting(false));
    await flush();

    expect(shell.state.accepting).toBe(false);
    expect(banner()).toBe(false);
    expect(sound.playWarning).not.toHaveBeenCalled();
  });

  it("이 PC에서 켜면 사라진다", async () => {
    const { recover } = await accepting();
    await recover();
    await act(async () => shell.actions.requestAccepting(true));
    await flush();

    expect(banner()).toBe(false);
  });

  it("신호의 답이 ON이 되면 사라진다", async () => {
    const { backend, recover } = await accepting();
    await recover();
    act(() => backend.dev.otherPcSetsAccepting(true));
    await flush();

    expect(banner()).toBe(false);
  });

  it("자동 OFF 띠가 뜨면 사라진다", async () => {
    const { backend, recover } = await accepting();
    await recover();
    act(() => backend.dev.triggerAutoOff());
    await flush();

    expect(shell.state.autoOffBanner).toBe(true);
    expect(banner()).toBe(false);
  });

  it("정지하면 사라진다", async () => {
    const { backend, recover } = await accepting();
    await recover();
    vi.spyOn(backend.storeStatusWire, "heartbeat").mockRejectedValue(
      new RunEndedError(),
    );
    await advance(HEARTBEAT_MS);

    expect(shell.state.halted).toBe(true);
    expect(banner()).toBe(false);
  });
});

describe("주문 수신 로그인 전", () => {
  it("로그인 전에는 수신을 시작하지 않는다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const fetch = vi.spyOn(backend.api, "fetchOrders");
    await setup({ backend, session: null });

    expect(fetch).not.toHaveBeenCalled();
    expect(orders.orders).toHaveLength(0);
  });
});

describe("로그 (스펙 7장)", () => {
  it("주문은 orderId로만 남기고 고객 정보는 남기지 않는다", async () => {
    const logs: string[] = [];
    const log = await import("../log/log");
    vi.spyOn(log, "logInfo").mockImplementation(async (m: string) => {
      logs.push(m);
    });
    const backend = createMockOrderBackend({ delayMs: 0 });
    await setup({ backend });
    act(() => backend.dev.addOrders(1));
    await flush();
    await act(async () => {
      await orders.changeStatus(orders.orders[0].orderId, "accept");
    });

    expect(logs).toContain("주문 수신 시작");
    expect(logs).toContain(
      `주문 상태 변경: ${orders.orders[0].orderId}, 접수, 성공`,
    );
    const all = logs.join("\n");
    expect(all).not.toContain("홍*동");
    expect(all).not.toContain("0000");
  });
});

describe("재제조 (T21, SPEC-remake 4 · 5장)", () => {
  const REASON = {
    text: "직접 쓴 사유 010-1234",
    fault: "store",
    reasonNo: 5,
  } as const;
  const ITEMS = [{ itemIndex: 0, quantity: 1 }];

  async function withReady() {
    const backend = createMockOrderBackend({ delayMs: 0 });
    await setup({ backend });
    act(() => backend.dev.addOrders(1));
    await flush();
    const id = orders.orders[0].orderId;
    for (const action of ["accept", "complete"] as const) {
      await act(async () => {
        await orders.changeStatus(id, action);
      });
    }
    return { backend, id };
  }

  it("성공하면 서버 주문을 돌려주고 상태는 그대로다. 요청 중에는 같은 주문의 다른 요청을 받지 않는다", async () => {
    const { backend, id } = await withReady();
    const spy = vi.spyOn(backend.api, "requestRemake");
    let outcome: Promise<RemakeOutcome> = Promise.resolve({
      ok: false,
      reason: "busy",
    });
    let during: StatusOutcome | undefined;
    await act(async () => {
      outcome = orders.remake(id, REASON, ITEMS);
      during = await orders.changeStatus(id, "pickup");
    });
    expect(during).toEqual({ ok: false, reason: "busy" });
    const result = await outcome;
    expect(result.ok).toBe(true);
    expect(result.ok && result.order.status).toBe("ready");
    expect(orders.orders[0].status).toBe("ready");
    expect(orders.inFlight[id]).toBeUndefined();
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: id,
        items: ITEMS,
        reason: REASON.text,
        fault: "store",
      }),
    );
    const detail = await backend.historyApi.fetchDetail(id);
    expect(detail.remakes).toHaveLength(1);
  });

  it("메뉴를 하나도 안 골랐으면 보내지 않는다", async () => {
    const { backend, id } = await withReady();
    const spy = vi.spyOn(backend.api, "requestRemake");
    await expect(orders.remake(id, REASON, [])).resolves.toEqual({
      ok: false,
      reason: "not-allowed",
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it("제조완료 · 픽업완료가 아니면 보내지 않는다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    await setup({ backend });
    act(() => backend.dev.addOrders(1));
    await flush();
    const spy = vi.spyOn(backend.api, "requestRemake");
    await expect(
      orders.remake(orders.orders[0].orderId, REASON, ITEMS),
    ).resolves.toEqual({ ok: false, reason: "not-allowed" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("서버가 거절하면 최신 상태로 맞추고 「재제조할 수 없는 주문입니다.」", async () => {
    const { backend, id } = await withReady();
    vi.spyOn(backend.api, "requestRemake").mockResolvedValueOnce({
      kind: "rejected",
      order: {
        ...orders.orders[0],
        status: "store-cancelled",
        updatedAt: 9e15,
      },
    });
    let outcome: RemakeOutcome | undefined;
    await act(async () => {
      outcome = await orders.remake(id, REASON, ITEMS);
    });
    expect(outcome).toEqual({
      ok: false,
      reason: "rejected",
      message: ORDER_MESSAGES.remakeRejected,
    });
    expect(ORDER_MESSAGES.remakeRejected).toBe("재제조할 수 없는 주문입니다.");
    expect(orders.orders.find((o) => o.orderId === id)?.status).toBe(
      "store-cancelled",
    );
  });

  it("실패하면 실패 문구, 다시 누르면 같은 멱등키로 보낸다. 로그에는 주문 ID · 구분 · 사유 번호만 남는다", async () => {
    const logs: string[] = [];
    const log = await import("../log/log");
    vi.spyOn(log, "logInfo").mockImplementation(async (m: string) => {
      logs.push(m);
    });
    const { backend, id } = await withReady();
    const spy = vi
      .spyOn(backend.api, "requestRemake")
      .mockRejectedValueOnce(new Error("끊김"));
    let first: RemakeOutcome | undefined;
    await act(async () => {
      first = await orders.remake(id, REASON, ITEMS);
    });
    expect(first).toEqual({
      ok: false,
      reason: "failed",
      message: ORDER_MESSAGES.failed,
    });
    await act(async () => {
      await orders.remake(id, REASON, ITEMS);
    });
    expect(spy.mock.calls[1][0].idempotencyKey).toBe(
      spy.mock.calls[0][0].idempotencyKey,
    );
    expect(logs).toContain(
      `재제조 요청: ${id}, 매장 과실, 사유 5, 메뉴 1줄 1개, 실패`,
    );
    expect(logs).toContain(
      `재제조 요청: ${id}, 매장 과실, 사유 5, 메뉴 1줄 1개, 성공`,
    );
    expect(logs.join("\n")).not.toContain(REASON.text);
  });
});

describe("서버 시각 차이 (T26)", () => {
  it("연결 신호 응답의 서버 시각으로 차이를 기억하고, 받을 때마다 새로 쓴다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const beat = vi
      .spyOn(backend.storeStatusWire, "heartbeat")
      .mockImplementation(async () =>
        beatState({ serverTime: Date.now() + 300_000 }),
      );
    await setup({ backend });
    expect(orders.serverTimeOffset).toBe(300_000);
    beat.mockImplementation(async () =>
      beatState({ serverTime: Date.now() - 1000 }),
    );
    await advance(HEARTBEAT_MS);
    expect(orders.serverTimeOffset).toBe(-1000);
  });

  it.each([
    ["시각 칸 없음", beatState()],
    ["숫자 아님", beatState({ serverTime: "2026-12-10" })],
    ["NaN", beatState({ serverTime: NaN })],
  ])("%s이면 차이를 0으로 둔다", async (_name, response) => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const beat = vi
      .spyOn(backend.storeStatusWire, "heartbeat")
      .mockImplementation(async () =>
        beatState({ serverTime: Date.now() + 300_000 }),
      );
    await setup({ backend });
    await advance(HEARTBEAT_MS);
    beat.mockResolvedValue(response);
    await advance(HEARTBEAT_MS);
    expect(orders.serverTimeOffset).toBe(0);
  });

  it("연결 신호가 실패하면 마지막 차이를 계속 쓴다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const beat = vi
      .spyOn(backend.storeStatusWire, "heartbeat")
      .mockImplementation(async () =>
        beatState({ serverTime: Date.now() + 300_000 }),
      );
    await setup({ backend });
    await advance(HEARTBEAT_MS);
    beat.mockRejectedValue(new Error("끊김"));
    await advance(HEARTBEAT_MS);
    expect(orders.serverTimeOffset).toBe(300_000);
  });

  /** 연결 신호가 PC보다 5분 앞선 서버 시각을 주도록 하고, 첫 신호까지 보낸다. */
  async function setupAhead() {
    const backend = createMockOrderBackend({ delayMs: 0 });
    const beat = vi
      .spyOn(backend.storeStatusWire, "heartbeat")
      .mockImplementation(async () =>
        beatState({ serverTime: Date.now() + 300_000 }),
      );
    await setup({ backend });
    await advance(HEARTBEAT_MS);
    return beat;
  }

  it("차이가 1초 미만으로만 달라지면 context 값을 그대로 둔다 (15초마다 다시 그리지 않게)", async () => {
    const beat = await setupAhead();
    beat.mockImplementation(async () =>
      beatState({ serverTime: Date.now() + 300_999 }),
    );
    await advance(HEARTBEAT_MS);
    expect(orders.serverTimeOffset).toBe(300_000);
    beat.mockImplementation(async () =>
      beatState({ serverTime: Date.now() + 301_000 }),
    );
    await advance(HEARTBEAT_MS);
    expect(orders.serverTimeOffset).toBe(301_000);
  });

  it("로그아웃하면 차이를 0으로 되돌린다", async () => {
    await setupAhead();
    act(() => shell.actions.openDialog("logout"));
    await act(async () => shell.actions.confirmDialog());
    await flush();
    expect(orders.serverTimeOffset).toBe(0);
  });

  it("서버 시각이 이상해도 신호는 성공이라 실패 횟수를 지운다", async () => {
    const beat = await setupAhead();
    beat.mockRejectedValueOnce(new Error("끊김"));
    await advance(HEARTBEAT_MS);
    beat.mockResolvedValueOnce(beatState());
    await advance(HEARTBEAT_MS);
    beat.mockRejectedValueOnce(new Error("끊김"));
    await advance(HEARTBEAT_MS);
    expect(orders.connection).toBe("connected");
  });

  it("두 번 실패해 끊겼다 다시 연결돼도 마지막 차이를 계속 쓴다", async () => {
    const beat = await setupAhead();
    beat
      .mockRejectedValueOnce(new Error("끊김"))
      .mockRejectedValueOnce(new Error("끊김"));
    await advance(HEARTBEAT_MS * 2);
    expect(orders.connection).toBe("reconnecting");
    await advance(1000);
    expect(orders.connection).toBe("connected");
    expect(orders.serverTimeOffset).toBe(300_000);
  });

  const HOUR = 3_600_000;
  it.each([
    ["초 단위 값", () => Math.floor(Date.now() / 1000)],
    ["음수", () => -Date.now()],
    ["0", () => 0],
    ["13시간 앞", () => Date.now() + 13 * HOUR],
    ["13시간 뒤", () => Date.now() - 13 * HOUR],
  ])("%s이면 쓰지 않고 차이를 0으로 둔다", async (_name, serverTime) => {
    const beat = await setupAhead();
    beat.mockImplementation(async () =>
      beatState({ serverTime: serverTime() }),
    );
    await advance(HEARTBEAT_MS);
    expect(orders.serverTimeOffset).toBe(0);
  });

  it.each([11, -11, 12])("%i시간 차이는 쓴다", async (hours) => {
    const beat = await setupAhead();
    beat.mockImplementation(async () =>
      beatState({ serverTime: Date.now() + hours * HOUR }),
    );
    await advance(HEARTBEAT_MS);
    expect(orders.serverTimeOffset).toBe(hours * HOUR);
  });

  it("이상한 값은 정상에서 이상으로 바뀔 때만 로그를 한 번 남긴다", async () => {
    const log = await import("../log/log");
    const logs: string[] = [];
    vi.spyOn(log, "logInfo").mockImplementation(async (m: string) => {
      logs.push(m);
    });
    const ignored = () => logs.filter((m) => m.startsWith("서버 시각 무시"));
    const beat = await setupAhead();
    const bad = async () => beatState({ serverTime: Date.now() + 13 * HOUR });
    beat.mockImplementation(bad);
    await advance(HEARTBEAT_MS * 3);
    expect(ignored()).toEqual(["서버 시각 무시(PC 시계 사용): 차이 46800초"]);
    beat.mockImplementation(async () => beatState({ serverTime: Date.now() }));
    await advance(HEARTBEAT_MS);
    beat.mockImplementation(async () => beatState());
    await advance(HEARTBEAT_MS * 2);
    expect(ignored()).toHaveLength(2);
    expect(ignored()[1]).toBe("서버 시각 무시(PC 시계 사용): 값 없음");
  });

  it("이상한 응답이면 차이가 1초 미만이어도 바로 0으로 되돌린다", async () => {
    const beat = await setupAhead();
    beat.mockImplementation(async () =>
      beatState({ serverTime: Date.now() + 500 }),
    );
    await advance(HEARTBEAT_MS);
    expect(orders.serverTimeOffset).toBe(500);
    beat.mockResolvedValue(beatState());
    await advance(HEARTBEAT_MS);
    expect(orders.serverTimeOffset).toBe(0);
  });

  it("저장한 차이가 1ms보다 작아도 이상한 응답이면 0으로 되돌린다", async () => {
    const beat = await setupAhead();
    beat.mockImplementation(async () =>
      beatState({ serverTime: Date.now() + 0.5 }),
    );
    await advance(HEARTBEAT_MS);
    expect(orders.serverTimeOffset).toBe(0.5);
    beat.mockResolvedValue(beatState());
    await advance(HEARTBEAT_MS);
    expect(orders.serverTimeOffset).toBe(0);
  });

  it("목록에 없는 주문은 넘겨준 주문으로 요청하되 응답을 목록에 새로 넣지 않는다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    backend.dev.addOrders(1);
    const [order] = await backend.api.fetchOrders();
    for (const action of ["accept", "complete"] as const) {
      await backend.api.changeStatus({
        orderId: order.orderId,
        action,
        idempotencyKey: action,
      });
    }
    const [ready] = await backend.api.fetchOrders();
    vi.spyOn(backend.api, "fetchOrders").mockResolvedValue([]);
    const request = vi.spyOn(backend.api, "requestRemake");
    await setup({ backend });
    expect(orders.orders).toHaveLength(0);
    const reason = { text: "이물질", fault: "store" as const, reasonNo: 3 };
    const items = [{ itemIndex: 0, quantity: 1 }];
    // 스냅샷이 없거나 다른 주문이면 지금처럼 보내지 않는다.
    await act(async () => {
      expect(await orders.remake(ready.orderId, reason, items)).toEqual({
        ok: false,
        reason: "not-allowed",
      });
      await orders.remake(ready.orderId, reason, items, {
        ...ready,
        orderId: "other",
      });
    });
    expect(request).not.toHaveBeenCalled();
    await act(async () => {
      expect(
        (await orders.remake(ready.orderId, reason, items, ready)).ok,
      ).toBe(true);
    });
    expect(orders.orders).toHaveLength(0);
  });

  // 서버는 더 나아갔는데(기본 픽업완료) 이 PC의 목록은 아직 「제조중」인 상황을 만든다.
  async function setupStaleList(serverUpTo: "complete" | "pickup" = "pickup") {
    const backend = createMockOrderBackend({ delayMs: 0 });
    backend.dev.addOrders(1);
    const [{ orderId }] = await backend.api.fetchOrders();
    const change = async (action: "accept" | "complete" | "pickup") => {
      await advance(1000);
      await backend.api.changeStatus({
        orderId,
        action,
        idempotencyKey: action,
      });
    };
    await change("accept");
    const [preparing] = await backend.api.fetchOrders();
    await change("complete");
    if (serverUpTo === "pickup") await change("pickup");
    const [latest] = await backend.api.fetchOrders();
    vi.spyOn(backend.api, "fetchOrders").mockResolvedValue([preparing]);
    await setup({ backend });
    expect(orders.orders[0].status).toBe("preparing");
    return { backend, orderId, preparing, latest };
  }
  const remakeReason = {
    text: "이물질",
    fault: "store" as const,
    reasonNo: 3,
  };
  const remakeItems = [{ itemIndex: 0, quantity: 1 }];

  it("넘겨준 주문이 목록보다 최신이면 그 상태로 재제조를 요청하고 목록도 맞춘다", async () => {
    const { backend, orderId, latest } = await setupStaleList();
    const request = vi.spyOn(backend.api, "requestRemake");
    await act(async () => {
      expect(
        (await orders.remake(orderId, remakeReason, remakeItems, latest)).ok,
      ).toBe(true);
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(orders.orders[0].status).toBe("picked-up");
  });

  it.each([
    ["더 최신이면", 1],
    ["같은 시각이면", 0],
  ])("목록이 넘겨준 주문보다 %s 목록 상태로 판단한다", async (_name, newer) => {
    const { backend, orderId, preparing, latest } = await setupStaleList();
    const request = vi.spyOn(backend.api, "requestRemake");
    const snapshot = { ...latest, updatedAt: preparing.updatedAt - newer };
    await act(async () => {
      expect(
        await orders.remake(orderId, remakeReason, remakeItems, snapshot),
      ).toEqual({ ok: false, reason: "not-allowed" });
    });
    expect(request).not.toHaveBeenCalled();
  });

  it("넘겨준 주문이 목록보다 최신인 취소 상태면 취소를 다시 보내지 않는다", async () => {
    const { backend, orderId, latest } = await setupStaleList();
    const request = vi.spyOn(backend.api, "changeStatus");
    const cancelled = { ...latest, status: "store-cancelled" as const };
    await act(async () => {
      expect(
        await orders.changeStatus(orderId, "cancel", "재료 소진", cancelled),
      ).toEqual({ ok: false, reason: "not-allowed" });
    });
    expect(request).not.toHaveBeenCalled();
  });

  it("넘겨준 주문이 목록보다 최신이면 그 상태로 [픽업완료]를 보내고 목록도 맞춘다", async () => {
    const { backend, orderId, latest } = await setupStaleList("complete");
    const request = vi.spyOn(backend.api, "changeStatus");
    await act(async () => {
      expect(
        await orders.changeStatus(orderId, "pickup", undefined, latest),
      ).toEqual({ ok: true });
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(orders.orders[0].status).toBe("picked-up");
  });

  it("목록이 더 최신이면 [픽업완료]도 목록 상태로 판단한다", async () => {
    const { backend, orderId, preparing, latest } =
      await setupStaleList("complete");
    const request = vi.spyOn(backend.api, "changeStatus");
    const snapshot = { ...latest, updatedAt: preparing.updatedAt - 1 };
    await act(async () => {
      expect(
        await orders.changeStatus(orderId, "pickup", undefined, snapshot),
      ).toEqual({ ok: false, reason: "not-allowed" });
    });
    expect(request).not.toHaveBeenCalled();
  });

  it("목록에 없는 주문의 [접수]가 시간 초과 나면 멱등키를 남겨, 다시 누를 때 같은 키로 보내고 '접수됨' 신호를 낸다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    backend.dev.addOrders(1);
    const [pending] = await backend.api.fetchOrders();
    vi.spyOn(backend.api, "fetchOrders").mockResolvedValue([]);
    const real = backend.api.changeStatus.bind(backend.api);
    const spy = vi
      .spyOn(backend.api, "changeStatus")
      .mockImplementationOnce((req) => {
        void real(req); // 서버는 처리했지만 응답이 오지 않는다
        return new Promise(() => {});
      })
      .mockImplementation((req) => real(req));
    await setup({ backend, feed: { connect: async () => () => {} } });
    const accepted = vi.fn();
    orders.onAccepted(accepted);
    const accept = () =>
      orders.changeStatus(pending.orderId, "accept", undefined, pending);

    act(() => void accept());
    await advance(10_000); // 시간 초과
    await advance(POLL_MS);
    await act(async () => {
      expect(await accept()).toEqual({ ok: true });
    });

    expect(spy.mock.calls[1][0].idempotencyKey).toBe(
      spy.mock.calls[0][0].idempotencyKey,
    );
    expect(accepted).toHaveBeenCalledTimes(1);
  });

  it("목록에 없는 주문의 [접수]가 시간 초과 난 뒤 목록에 「제조중」으로 들어오면, 다시 누르지 않아도 같은 키로 확인해 '접수됨' 신호를 한 번 낸다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    backend.dev.addOrders(1);
    const [pending] = await backend.api.fetchOrders();
    const fetchReal = backend.api.fetchOrders.bind(backend.api);
    const fetch = vi.spyOn(backend.api, "fetchOrders").mockResolvedValue([]);
    const real = backend.api.changeStatus.bind(backend.api);
    const spy = vi
      .spyOn(backend.api, "changeStatus")
      .mockImplementationOnce((req) => {
        void real(req); // 서버는 처리했지만 응답이 오지 않는다
        return new Promise(() => {});
      })
      .mockImplementation((req) => real(req));
    await setup({ backend, feed: { connect: async () => () => {} } });
    const accepted = vi.fn();
    orders.onAccepted(accepted);

    act(
      () =>
        void orders.changeStatus(pending.orderId, "accept", undefined, pending),
    );
    await advance(10_000); // 시간 초과
    fetch.mockImplementation(fetchReal);
    await advance(POLL_MS);

    expect(orders.orders[0].status).toBe("preparing");
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[1][0].idempotencyKey).toBe(
      spy.mock.calls[0][0].idempotencyKey,
    );
    expect(accepted).toHaveBeenCalledTimes(1);
  });

  it("목록에 없는 주문의 [픽업완료]는 완료 취소용 기록을 남기지 않는다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    backend.dev.addOrders(1);
    const [{ orderId }] = await backend.api.fetchOrders();
    for (const action of ["accept", "complete"] as const) {
      await backend.api.changeStatus({
        orderId,
        action,
        idempotencyKey: action,
      });
    }
    const [ready] = await backend.api.fetchOrders();
    vi.spyOn(backend.api, "fetchOrders").mockResolvedValue([]);
    await setup({ backend, feed: { connect: async () => () => {} } });
    await act(async () => {
      expect(
        await orders.changeStatus(orderId, "pickup", undefined, ready),
      ).toEqual({ ok: true });
    });
    expect(orders.pickedUpAt(orderId)).toBeUndefined();
  });

  it("모의 서버는 연결 신호에 자기 시각을 싣는다", async () => {
    const backend = createMockOrderBackend({ delayMs: 0 });
    expect(await backend.storeStatusWire.heartbeat("run-1")).toMatchObject({
      serverTime: Date.now(),
    });
  });
});
