// 연결 신호 · 주문받기 · 종료 알림의 실제 API: 경로 · 본문 · 응답 검사.
import { describe, expect, it, vi } from "vitest";
import { createApiClient, type ApiClient } from "./api-client";
import { ServerError } from "./auth";
import { InvalidResponseError } from "./order-settings";
import type { ApiRequest } from "./http";
import { createStoreStatusApi, RunEndedError } from "./store-status";
import { createHttpStoreStatusWire } from "./store-status-http";

const BODY = {
  isAcceptingOrders: true,
  autoOffReason: null,
  serverTime: "2026-12-31T10:00:00.000+09:00",
};

function setup(body: unknown = BODY, status = 200) {
  const request = vi.fn<ApiClient["request"]>(async () => ({
    status,
    body: typeof body === "string" ? body : JSON.stringify(body),
    date: null,
  }));
  const wire = createHttpStoreStatusWire({
    request,
  } as unknown as ApiClient);
  return { wire, request };
}

describe("연결 신호 실제 API", () => {
  it("신호: 경로 · 본문, 한국 시각을 ms로 바꾼다", async () => {
    const { wire, request } = setup();
    await expect(wire.heartbeat("run-1")).resolves.toStrictEqual({
      accepting: true,
      autoOffReason: null,
      serverTime: Date.UTC(2026, 11, 31, 1, 0, 0),
    });
    expect(request).toHaveBeenCalledWith({
      method: "POST",
      path: "/pickup/pos/heartbeats",
      body: { runUid: "run-1" },
    });
  });

  it("켜기 · 끄기: 경로 · 본문, 자동 OFF 이유를 옮긴다", async () => {
    const { wire, request } = setup({
      ...BODY,
      isAcceptingOrders: false,
      autoOffReason: "UNACCEPTED_STREAK",
    });
    await expect(wire.setAccepting("run-1", false)).resolves.toMatchObject({
      accepting: false,
      autoOffReason: "UNACCEPTED_STREAK",
    });
    expect(request).toHaveBeenCalledWith({
      method: "PUT",
      path: "/pickup/pos/accepting-orders",
      body: { runUid: "run-1", isAcceptingOrders: false },
    });
  });

  it("종료 알림: 204면 끝난다", async () => {
    const { wire, request } = setup("", 204);
    await expect(wire.close("run-1")).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledWith({
      method: "POST",
      path: "/pickup/pos/devices/current/close",
      body: { runUid: "run-1" },
    });
  });

  it.each([
    ["시각 칸 없음", undefined],
    ["깨진 시각", "어제"],
    ["숫자", 1],
  ])("serverTime을 읽을 수 없으면(%s) 비워 둔다", async (_name, serverTime) => {
    const { wire } = setup({ ...BODY, serverTime });
    expect((await wire.heartbeat("r")).serverTime).toBeUndefined();
  });

  it.each([
    ["JSON이 아님", "<html>"],
    ["null", "null"],
    ["값이 글자", { ...BODY, isAcceptingOrders: "true" }],
    ["이유 칸 없음", { isAcceptingOrders: true }],
  ])("응답이 틀리면(%s) 예외다", async (_name, body) => {
    const { wire } = setup(body);
    await expect(wire.heartbeat("r")).rejects.toThrow(InvalidResponseError);
  });

  it("모르는 자동 OFF 이유는 이유 없음으로 본다", async () => {
    const { wire } = setup({ ...BODY, autoOffReason: "OTHER" });
    await expect(wire.heartbeat("r")).resolves.toMatchObject({
      accepting: true,
      autoOffReason: null,
    });
  });

  it("409 RUN_ENDED는 RunEndedError, 다른 409 · 상태 코드는 ServerError다", async () => {
    const ended = setup({ code: "RUN_ENDED" }, 409).wire;
    await expect(ended.heartbeat("r")).rejects.toThrow(RunEndedError);
    await expect(ended.setAccepting("r", true)).rejects.toThrow(RunEndedError);
    for (const [status, body] of [
      [409, { code: "OTHER" }],
      [401, {}],
      [500, { message: "secret-message" }],
    ] as const) {
      const { wire } = setup(body, status);
      for (const call of [wire.heartbeat("r"), wire.close("r")]) {
        const error = await call.catch((e: unknown) => e);
        expect(error).toBeInstanceOf(ServerError);
        expect((error as Error).message).toBe(`서버 오류 (상태 ${status})`);
      }
    }
  });
});

describe("진짜 api-client 까지", () => {
  it("만료된 토큰에서 신호와 종료가 겹치면 갱신은 한 번이고 둘 다 새 토큰으로 간다", async () => {
    const sent: ApiRequest[] = [];
    const client = createApiClient(async (request) => {
      sent.push(request);
      if (request.path.endsWith("/auth/refresh"))
        return {
          status: 200,
          body: JSON.stringify({
            accessToken: "access-2",
            accessTokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
          }),
          date: null,
        };
      return request.path.endsWith("/close")
        ? { status: 204, body: "", date: null }
        : { status: 200, body: JSON.stringify(BODY), date: null };
    });
    client.start({
      accessToken: "access-1",
      refreshToken: "refresh",
      accessTokenLifetimeMs: 0,
    });
    const api = createStoreStatusApi(createHttpStoreStatusWire(client));

    const beat = api.heartbeat();
    await api.close();

    await expect(beat).resolves.toBe("stopped");
    client.stop();
    expect(sent.map((r) => [r.path, r.token])).toEqual([
      ["/pickup/pos/auth/refresh", undefined],
      ["/pickup/pos/heartbeats", "access-2"],
      ["/pickup/pos/devices/current/close", "access-2"],
    ]);
  });
});
