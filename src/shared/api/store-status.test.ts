import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createMockStoreStatusApi,
  createStoreStatusApi,
  RunEndedError,
  type AcceptanceState,
  type StoreStatusWire,
} from "./store-status";
import { logMessages } from "../log/log-messages";
import { RequestTimeoutError, REQUEST_TIMEOUT_MS } from "./with-timeout";

const state = (accepting = false): AcceptanceState => ({
  accepting,
  autoOffReason: null,
  serverTime: 1,
});

/** 요청마다 테스트가 직접 답을 정하는 가짜 서버. */
function fakeWire() {
  interface Call {
    kind: "heartbeat" | "setAccepting" | "close";
    runUid: string;
    accepting?: boolean;
    ok(value?: AcceptanceState): void;
    fail(error?: unknown): void;
    ended(): void;
  }
  const calls: Call[] = [];
  const add = <T>(
    kind: Call["kind"],
    runUid: string,
    accepting?: boolean,
  ): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      calls.push({
        kind,
        runUid,
        accepting,
        ok: (value = state()) => resolve(value as T),
        fail: (error = new Error("실패")) => reject(error),
        ended: () => reject(new RunEndedError()),
      });
    });
  const wire: StoreStatusWire = {
    heartbeat: (id) => add("heartbeat", id),
    setAccepting: (id, on) => add("setAccepting", id, on),
    close: (id) => add("close", id),
  };
  const api = createStoreStatusApi(wire);
  const halted = vi.fn();
  api.onHalted(halted);
  return { api, calls, halted, last: () => calls[calls.length - 1]! };
}

const tick = () => vi.advanceTimersByTimeAsync(0);

/** 신호 하나를 보내고 409 → 새 ID 재전송 성공까지 진행한다. */
async function recoverOnce(f: ReturnType<typeof fakeWire>) {
  const result = f.api.heartbeat();
  f.last().ended();
  await tick();
  f.last().ok();
  await result;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("실행 ID", () => {
  it("신호 · 토글 · 종료가 같은 ID를 쓰고 begin마다 새로 만든다", async () => {
    const f = fakeWire();
    void f.api.heartbeat();
    f.last().ok();
    await tick();
    void f.api.setAcceptingOrders(true);
    const first = f.calls[0]!.runUid;
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(f.last().runUid).toBe(first);
    f.api.begin();
    void f.api.heartbeat();
    const second = f.last().runUid;
    expect(second).not.toBe(first);
    void f.api.close();
    expect(f.last()).toMatchObject({ kind: "close", runUid: second });
  });

  it("진행 중인 신호가 있으면 새로 보내지 않고 같은 결과를 기다린다", async () => {
    const f = fakeWire();
    const a = f.api.heartbeat();
    const b = f.api.heartbeat();
    expect(f.calls).toHaveLength(1);
    f.last().ok(state(true));
    await expect(a).resolves.toEqual(state(true));
    await expect(b).resolves.toEqual(state(true));
  });

  it("begin 전의 늦은 신호는 새 신호의 자리를 지우지 않고 stopped다", async () => {
    const f = fakeWire();
    const old = f.api.heartbeat();
    f.api.begin();
    void f.api.heartbeat();
    f.calls[0]!.ok(state(true));
    await expect(old).resolves.toBe("stopped");
    void f.api.heartbeat();
    expect(f.calls).toHaveLength(2);
  });
});

describe("409 회복", () => {
  it("새 ID로 한 번 다시 보내고 그 값을 돌려준다", async () => {
    const f = fakeWire();
    const result = f.api.setAcceptingOrders(true);
    f.last().ended();
    await tick();
    expect(f.calls).toHaveLength(2);
    expect(f.calls[1]).toMatchObject({ accepting: true });
    expect(f.calls[1]!.runUid).not.toBe(f.calls[0]!.runUid);
    f.last().ok(state(true));
    await expect(result).resolves.toEqual(state(true));
    expect(f.halted).not.toHaveBeenCalled();
  });

  it("신호와 토글이 함께 409여도 새 ID는 하나다", async () => {
    const f = fakeWire();
    void f.api.heartbeat();
    void f.api.setAcceptingOrders(true);
    f.calls[0]!.ended();
    await tick();
    f.calls[1]!.ended();
    await tick();
    expect(f.calls).toHaveLength(4);
    expect(f.calls[3]!.runUid).toBe(f.calls[2]!.runUid);
  });

  it("다시 보낸 것이 또 409면 정지하고, 신호가 더 안 나간다", async () => {
    const f = fakeWire();
    const result = f.api.heartbeat();
    f.last().ended();
    await tick();
    f.last().ended();
    await expect(result).resolves.toBe("halted");
    await expect(f.api.heartbeat()).resolves.toBe("halted");
    await expect(f.api.setAcceptingOrders(true)).rejects.toThrow();
    expect(f.calls).toHaveLength(2);
    expect(f.halted).toHaveBeenCalledTimes(1);
  });

  it("5분 안의 세 번째 409는 새 ID도 재전송도 없이 정지한다 (사이의 성공은 지우지 않는다)", async () => {
    const f = fakeWire();
    await recoverOnce(f);
    void f.api.heartbeat();
    f.last().ok();
    await tick();
    await recoverOnce(f);
    const before = f.calls.length;
    const result = f.api.setAcceptingOrders(true);
    const failed = expect(result).rejects.toThrow(RunEndedError);
    f.last().ended();
    await failed;
    expect(f.calls).toHaveLength(before + 1);
    expect(f.halted).toHaveBeenCalledTimes(1);
  });

  it("첫 기록에서 5분이 지나면(정확히 5분 포함) 정지 없이 회복한다", async () => {
    const f = fakeWire();
    await recoverOnce(f);
    await vi.advanceTimersByTimeAsync(60_000);
    await recoverOnce(f);
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    await recoverOnce(f);
    expect(f.halted).not.toHaveBeenCalled();
  });

  it("begin 뒤에는 처음부터 센다", async () => {
    const f = fakeWire();
    await recoverOnce(f);
    await recoverOnce(f);
    f.api.begin();
    await recoverOnce(f);
    await recoverOnce(f);
    expect(f.halted).not.toHaveBeenCalled();
  });

  it.each([
    ["end", (f: ReturnType<typeof fakeWire>) => f.api.end()],
    ["begin", (f: ReturnType<typeof fakeWire>) => f.api.begin()],
    ["close", (f: ReturnType<typeof fakeWire>) => void f.api.close()],
  ])("%s 뒤의 409는 다시 보내지 않는다", async (_name, act) => {
    const f = fakeWire();
    const beat = f.api.heartbeat();
    const toggle = f.api.setAcceptingOrders(true);
    const failed = expect(toggle).rejects.toThrow();
    act(f);
    const before = f.calls.length;
    f.calls[0]!.ended();
    f.calls[1]!.ended();
    await failed;
    await expect(beat).resolves.toBe("stopped");
    expect(f.calls).toHaveLength(before);
    expect(f.halted).not.toHaveBeenCalled();
  });

  it("10초 시간 초과 뒤 늦게 온 409는 다시 보내지 않는다", async () => {
    const f = fakeWire();
    const failed = expect(f.api.heartbeat()).rejects.toThrow(
      RequestTimeoutError,
    );
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    await failed;
    f.calls[0]!.ended();
    await tick();
    expect(f.calls).toHaveLength(1);
  });

  it("409가 아닌 실패는 그대로 던지고 다시 보내지 않는다", async () => {
    const f = fakeWire();
    const failed = expect(f.api.heartbeat()).rejects.toThrow("실패");
    f.last().fail();
    await failed;
    expect(f.calls).toHaveLength(1);
  });
});

describe("멈춤 · 종료", () => {
  it("end 뒤에는 아무것도 보내지 않는다", async () => {
    const f = fakeWire();
    f.api.end();
    await expect(f.api.heartbeat()).resolves.toBe("stopped");
    await expect(f.api.setAcceptingOrders(true)).rejects.toThrow();
    expect(f.calls).toHaveLength(0);
  });

  it("close는 먼저 멈추고 한 번 보낸다. 응답이 없으면 10초 뒤 실패한다", async () => {
    const f = fakeWire();
    const failed = expect(f.api.close()).rejects.toThrow(RequestTimeoutError);
    await expect(f.api.heartbeat()).resolves.toBe("stopped");
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    await failed;
    expect(f.calls).toHaveLength(1);
  });
});

describe("토글과 겹친 신호", () => {
  it.each([
    ["신호가 토글 중에 끝남", [0, 1]],
    ["토글이 먼저 끝남", [1, 0]],
  ])("%s: overlappedToggle을 붙인다", async (_name, order) => {
    const f = fakeWire();
    const beat = f.api.heartbeat();
    const toggle = f.api.setAcceptingOrders(true);
    for (const i of order) {
      f.calls[i]!.ok(state(true));
      await tick();
    }
    await expect(beat).resolves.toMatchObject({ overlappedToggle: true });
    await expect(toggle).resolves.toEqual(state(true));
  });

  it("토글이 끝난 뒤 보낸 신호에는 붙이지 않는다", async () => {
    const f = fakeWire();
    void f.api.setAcceptingOrders(true);
    f.last().ok();
    await tick();
    const beat = f.api.heartbeat();
    f.last().ok(state(true));
    await expect(beat).resolves.toEqual(state(true));
  });
});

describe("createMockStoreStatusApi", () => {
  it("기본 300ms 뒤 저장한 값을 돌려준다", async () => {
    const done = vi.fn();
    void createMockStoreStatusApi().setAcceptingOrders(true).then(done);
    await vi.advanceTimersByTimeAsync(299);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalledWith(
      expect.objectContaining({ accepting: true, autoOffReason: null }),
    );
  });

  it("shouldFail이 true면 실패한다", async () => {
    const api = createMockStoreStatusApi({
      delayMs: 10,
      shouldFail: (a) => !a,
    });
    const result = expect(api.setAcceptingOrders(false)).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(10);
    await result;
  });
});

describe("늦게 온 성공한 켜기 · 끄기", () => {
  it.each([
    ["end", (f: ReturnType<typeof fakeWire>) => f.api.end()],
    ["begin", (f: ReturnType<typeof fakeWire>) => f.api.begin()],
    ["close", (f: ReturnType<typeof fakeWire>) => void f.api.close()],
  ])("%s 뒤에 도착하면 거절한다", async (_name, act) => {
    const f = fakeWire();
    const failed = expect(f.api.setAcceptingOrders(true)).rejects.toThrow();
    act(f);
    f.calls[0]!.ok(state(true));
    await failed;
  });

  it("정지 뒤에 도착하면 거절한다", async () => {
    const f = fakeWire();
    const beat = f.api.heartbeat();
    const failed = expect(f.api.setAcceptingOrders(true)).rejects.toThrow();
    f.calls[0]!.ended();
    await tick();
    f.last().ended();
    await expect(beat).resolves.toBe("halted");
    f.calls[1]!.ok(state(true));
    await failed;
  });
});

describe("정지 · 겹침 규칙", () => {
  async function halt(f: ReturnType<typeof fakeWire>) {
    const beat = f.api.heartbeat();
    f.last().ended();
    await tick();
    f.last().ended();
    await beat;
  }

  it("begin 하면 정지가 풀려 신호가 다시 나간다", async () => {
    const f = fakeWire();
    await halt(f);
    f.api.begin();
    void f.api.heartbeat();
    expect(f.calls).toHaveLength(3);
  });

  it("begin 은 앞 접속의 진행 중 토글을 잊는다", async () => {
    const f = fakeWire();
    void f.api.setAcceptingOrders(true);
    f.api.begin();
    const beat = f.api.heartbeat();
    f.last().ok(state(true));
    await expect(beat).resolves.toEqual(state(true));
  });

  it("정지한 뒤에 온 첫 409는 다시 보내지 않는다", async () => {
    const f = fakeWire();
    const beat = f.api.heartbeat();
    const failed = expect(f.api.setAcceptingOrders(true)).rejects.toThrow();
    f.calls[0]!.ended();
    await tick();
    f.last().ended();
    await beat;
    f.calls[1]!.ended();
    await failed;
    expect(f.calls).toHaveLength(3);
  });

  it("begin 앞에 보낸 재전송의 409는 정지시키지 않는다", async () => {
    const f = fakeWire();
    const beat = f.api.heartbeat();
    f.last().ended();
    await tick();
    f.api.begin();
    f.last().ended();
    await expect(beat).resolves.toBe("stopped");
    expect(f.halted).not.toHaveBeenCalled();
  });

  it("시간 초과로 버린 재전송의 409는 정지시키지 않는다", async () => {
    const f = fakeWire();
    const failed = expect(f.api.heartbeat()).rejects.toThrow(
      RequestTimeoutError,
    );
    f.last().ended();
    await tick();
    const late = f.last();
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    await failed;
    await recoverOnce(f);
    late.ended();
    await tick();
    expect(f.halted).not.toHaveBeenCalled();
  });

  it("토글 중에 보내 토글 중에 끝난 신호에도 overlappedToggle을 붙인다", async () => {
    const f = fakeWire();
    void f.api.setAcceptingOrders(true);
    const beat = f.api.heartbeat();
    f.last().ok(state(true));
    await expect(beat).resolves.toMatchObject({ overlappedToggle: true });
  });

  it("토글 중에 보내 토글이 먼저 끝난 신호에도 붙인다", async () => {
    const f = fakeWire();
    void f.api.setAcceptingOrders(true);
    const beat = f.api.heartbeat();
    f.calls[0]!.ok(state(true));
    await tick();
    f.calls[1]!.ok(state(true));
    await expect(beat).resolves.toMatchObject({ overlappedToggle: true });
  });
});

describe("409로 회복한 신호 표시", () => {
  it("다시 보낸 신호의 답에는 recovered를 붙인다", async () => {
    const f = fakeWire();
    const beat = f.api.heartbeat();
    f.last().ended();
    await tick();
    f.last().ok(state());
    await expect(beat).resolves.toEqual({ ...state(), recovered: true });

    const next = f.api.heartbeat();
    f.last().ok(state());
    await expect(next).resolves.toEqual(state());
  });
});

describe("409 뒤 처음 성공한 신호", () => {
  /** 신호가 409를 받고 새 ID 재전송은 실패한다. */
  async function lostResend(f: ReturnType<typeof fakeWire>) {
    const failed = expect(f.api.heartbeat()).rejects.toThrow("실패");
    f.last().ended();
    await tick();
    f.last().fail();
    await failed;
  }
  async function beat(f: ReturnType<typeof fakeWire>) {
    const result = f.api.heartbeat();
    f.last().ok(state());
    return result;
  }

  it("다음 신호에 recovered를 한 번만 붙인다", async () => {
    const f = fakeWire();
    await lostResend(f);
    await expect(beat(f)).resolves.toEqual({ ...state(), recovered: true });
    await expect(beat(f)).resolves.toEqual(state());
  });

  it("토글과 겹쳐 버리는 신호는 표시를 지우지 않는다", async () => {
    const f = fakeWire();
    await lostResend(f);
    const overlapped = f.api.heartbeat();
    const beatCall = f.last();
    const toggle = expect(f.api.setAcceptingOrders(true)).rejects.toThrow();
    const toggleCall = f.last();
    beatCall.ok(state());
    toggleCall.fail();
    await toggle;
    await expect(overlapped).resolves.toEqual({
      ...state(),
      overlappedToggle: true,
    });
    await expect(beat(f)).resolves.toEqual({ ...state(), recovered: true });
  });

  it("켜기가 먼저 성공하면 지운다", async () => {
    const f = fakeWire();
    await lostResend(f);
    const toggle = f.api.setAcceptingOrders(true);
    f.last().ok(state(true));
    await toggle;
    await expect(beat(f)).resolves.toEqual(state());
  });

  it("켜기가 새 ID를 만들고 실패한 뒤의 첫 신호도 회복한 신호다", async () => {
    const f = fakeWire();
    const toggle = expect(f.api.setAcceptingOrders(true)).rejects.toThrow();
    f.last().ended();
    await tick();
    f.last().fail();
    await toggle;
    await expect(beat(f)).resolves.toEqual({ ...state(), recovered: true });
  });

  it("옛 ID로 보낸 켜기의 늦은 성공은 지우지 않는다", async () => {
    const f = fakeWire();
    const toggle = f.api.setAcceptingOrders(true);
    const old = f.last();
    await lostResend(f);
    old.ok(state(true));
    await toggle;
    await expect(beat(f)).resolves.toEqual({ ...state(), recovered: true });
  });

  it.each([
    ["begin", (f: ReturnType<typeof fakeWire>) => f.api.begin()],
    [
      "end 뒤 begin",
      (f: ReturnType<typeof fakeWire>) => {
        f.api.end();
        f.api.begin();
      },
    ],
  ])("%s 하면 지운다", async (_name, act) => {
    const f = fakeWire();
    await lostResend(f);
    act(f);
    await expect(beat(f)).resolves.toEqual(state());
  });
});

describe("③ 리뷰 (T31)", () => {
  it("begin 뒤의 신호는 앞 접속의 진행 중 신호를 기다리지 않고 새로 보낸다", () => {
    const f = fakeWire();
    void f.api.heartbeat();
    f.api.begin();
    void f.api.heartbeat();
    expect(f.calls).toHaveLength(2);
  });

  it("옛 접속의 토글이 끝나도 새 접속의 진행 중 토글은 남는다", async () => {
    const f = fakeWire();
    const old = expect(f.api.setAcceptingOrders(true)).rejects.toThrow();
    const oldCall = f.last();
    f.api.begin();
    void f.api.setAcceptingOrders(true);
    oldCall.ok(state(true));
    await old;
    const beat = f.api.heartbeat();
    f.last().ok(state(true));
    await expect(beat).resolves.toEqual({
      ...state(true),
      overlappedToggle: true,
    });
  });

  it("옛 접속의 토글이 새 접속의 신호 중에 끝나도 겹침으로 보지 않는다", async () => {
    const f = fakeWire();
    const old = expect(f.api.setAcceptingOrders(true)).rejects.toThrow();
    const oldCall = f.last();
    f.api.end();
    f.api.begin();
    const beat = f.api.heartbeat();
    const beatCall = f.last();
    oldCall.fail();
    await old;
    beatCall.ok(state(true));
    await expect(beat).resolves.toEqual(state(true));
  });

  it("신호와 토글이 함께 409를 받고 재전송도 409면 정지는 한 번 알린다", async () => {
    const f = fakeWire();
    const beat = f.api.heartbeat();
    const toggle = expect(f.api.setAcceptingOrders(true)).rejects.toThrow();
    f.calls[0]!.ended();
    f.calls[1]!.ended();
    await tick();
    expect(f.calls).toHaveLength(4);
    f.calls[2]!.ended();
    f.calls[3]!.ended();
    await toggle;
    await beat;
    expect(f.halted).toHaveBeenCalledTimes(1);
  });

  it("5분에서 1ms 모자라면 세 번째 409는 정지한다", async () => {
    const f = fakeWire();
    await recoverOnce(f);
    await recoverOnce(f);
    await vi.advanceTimersByTimeAsync(5 * 60_000 - 1);
    const beat = f.api.heartbeat();
    f.last().ended();
    await expect(beat).resolves.toBe("halted");
  });

  it("정지 로그는 까닭에 따라 다른 고정 문구다", async () => {
    const log = vi.spyOn(logMessages, "heartbeatHalted");
    const resent = fakeWire();
    const beat = resent.api.heartbeat();
    resent.last().ended();
    await tick();
    resent.last().ended();
    await beat;
    const limit = fakeWire();
    await recoverOnce(limit);
    await recoverOnce(limit);
    const third = limit.api.heartbeat();
    limit.last().ended();
    await third;

    expect(log.mock.results.map((r) => r.value)).toEqual([
      "연결 신호 정지: 새 실행 ID도 끝남",
      "연결 신호 정지: 5분 안 세 번째 409",
    ]);
    log.mockRestore();
  });
});
