import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const logInfo = vi.hoisted(() =>
  vi.fn<(message: string) => Promise<void>>(async () => {}),
);
vi.mock("../log/log", () => ({ logInfo }));

import { createApiClient } from "./api-client";
import { SessionExpiredError } from "./auth";
import { TransportError, type ApiRequest, type ApiResponse } from "./http";

const MIN = 60_000;
/** 서버 시계. 테스트마다 PC 시계(가짜 타이머)와 어긋나게 둘 수 있다. */
let skewMs = 0;
const serverNow = () => Date.now() + skewMs;

const respond = (status: number, body: unknown = {}): ApiResponse => ({
  status,
  body: JSON.stringify(body),
  date: new Date(serverNow()).toUTCString(),
});
const refreshed = (n: number) =>
  respond(200, {
    accessToken: `access-${n}`,
    accessTokenExpiresAt: new Date(serverNow() + 15 * MIN).toISOString(),
    refreshToken: null,
  });

/** 가짜 서버: 재발급은 queue 순서대로, 그 밖의 요청은 api가 답한다. */
function setup() {
  let count = 1;
  const server = {
    refresh: vi.fn(async (): Promise<ApiResponse> => refreshed(++count)),
    api: vi.fn<(request: ApiRequest) => Promise<ApiResponse>>(async () =>
      respond(200),
    ),
  };
  const sent: ApiRequest[] = [];
  const client = createApiClient(async (request) => {
    sent.push(request);
    return request.path.endsWith("/auth/refresh")
      ? server.refresh()
      : server.api(request);
  });
  const expired = vi.fn();
  client.onExpired(expired);
  client.start({
    accessToken: "access-1",
    refreshToken: "refresh-secret",
    accessTokenLifetimeMs: 15 * MIN,
  });
  const get = () => client.request({ method: "GET", path: "/pickup/pos/x" });
  const tokens = () =>
    sent.filter((r) => !r.path.endsWith("/refresh")).map((r) => r.token);
  return { client, server, sent, expired, get, tokens };
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-24T09:00:00+09:00") });
  skewMs = 0;
});
afterEach(() => {
  vi.useRealTimers();
  logInfo.mockClear();
});

describe("미리 갱신", () => {
  it("3분 이하로 남으면 갱신하고 새 토큰을 쓴다", async () => {
    const t = setup();
    await vi.advanceTimersByTimeAsync(11.5 * MIN);
    expect(t.server.refresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(0.5 * MIN);
    expect(t.server.refresh).toHaveBeenCalledTimes(1);
    expect(t.sent[0]).toMatchObject({
      method: "POST",
      path: "/pickup/pos/auth/refresh",
      body: { refreshToken: "refresh-secret" },
    });
    await t.get();
    expect(t.tokens()).toEqual(["access-2"]);
  });

  it("응답의 refreshToken이 null이면 보낸 토큰을 계속 쓴다", async () => {
    const t = setup();
    await vi.advanceTimersByTimeAsync(25 * MIN);
    expect(t.server.refresh).toHaveBeenCalledTimes(2);
    expect(t.sent[1].body).toEqual({ refreshToken: "refresh-secret" });
  });

  it("PC 시계가 1시간 틀려도 서버의 Date로 셈해 때맞춰 갱신한다", async () => {
    skewMs = 60 * MIN;
    const t = setup();
    await vi.advanceTimersByTimeAsync(25 * MIN);
    expect(t.server.refresh).toHaveBeenCalledTimes(2);
  });

  it("절전에서 깨어나 시각이 크게 뛰면 첫 요청이 갱신을 기다려 보낸다", async () => {
    const t = setup();
    vi.setSystemTime(Date.now() + 40 * MIN);
    await t.get();
    expect(t.server.refresh).toHaveBeenCalledTimes(1);
    expect(t.tokens()).toEqual(["access-2"]);
  });

  it("동시에 온 요청 5개는 갱신 한 번을 같이 기다린다", async () => {
    const t = setup();
    vi.setSystemTime(Date.now() + 40 * MIN);
    await Promise.all([t.get(), t.get(), t.get(), t.get(), t.get()]);
    expect(t.server.refresh).toHaveBeenCalledTimes(1);
    expect(t.tokens()).toEqual(Array(5).fill("access-2"));
  });
});

describe("401", () => {
  it("갱신을 한 번 하고 같은 요청을 한 번만 다시 보낸다", async () => {
    const t = setup();
    t.server.api.mockResolvedValue(respond(401));
    await expect(t.get()).resolves.toMatchObject({ status: 401 });
    expect(t.server.refresh).toHaveBeenCalledTimes(1);
    expect(t.tokens()).toEqual(["access-1", "access-2"]);
  });

  it("그 사이 다른 요청이 갱신했으면 새 토큰으로 바로 다시 보낸다", async () => {
    const t = setup();
    let release = () => {};
    t.server.api.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve(respond(401));
        }),
    );
    const slow = t.get();
    await vi.advanceTimersByTimeAsync(12 * MIN);
    release();
    await expect(slow).resolves.toMatchObject({ status: 200 });
    expect(t.server.refresh).toHaveBeenCalledTimes(1);
    expect(t.tokens()).toEqual(["access-1", "access-2"]);
  });
});

describe("갱신 실패", () => {
  it("401 SESSION_EXPIRED면 토큰을 버리고 알린다", async () => {
    const t = setup();
    t.server.refresh.mockResolvedValue(
      respond(401, { code: "SESSION_EXPIRED" }),
    );
    await vi.advanceTimersByTimeAsync(30 * MIN);
    expect(t.expired).toHaveBeenCalledTimes(1);
    expect(t.server.refresh).toHaveBeenCalledTimes(1);
    await expect(t.get()).rejects.toBeInstanceOf(SessionExpiredError);
    expect(logInfo).toHaveBeenCalledWith("접속 만료: 로그인 화면으로 감");
  });

  it("연결 실패면 로그아웃하지 않고 30초 뒤 다음 확인 때 다시 한다", async () => {
    const t = setup();
    t.server.refresh.mockRejectedValueOnce(new TransportError("network"));
    await vi.advanceTimersByTimeAsync(12 * MIN);
    await vi.advanceTimersByTimeAsync(0.5 * MIN);
    expect(t.server.refresh).toHaveBeenCalledTimes(2);
    expect(t.expired).not.toHaveBeenCalled();
    expect(logInfo).toHaveBeenCalledWith("토큰 갱신 실패: 연결 실패");
  });

  it.each([500, 429, 401, 200])(
    "그 밖의 응답(%i)은 90초 쉬고 다시 한다",
    async (status) => {
      const t = setup();
      t.server.refresh.mockResolvedValueOnce(respond(status));
      await vi.advanceTimersByTimeAsync(12 * MIN);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(t.server.refresh).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(t.server.refresh).toHaveBeenCalledTimes(2);
      expect(t.expired).not.toHaveBeenCalled();
    },
  );

  it("쉬는 동안 만료된 토큰의 요청은 보내지 않고 실패한다", async () => {
    const t = setup();
    t.server.refresh.mockResolvedValue(respond(500));
    vi.setSystemTime(Date.now() + 40 * MIN);
    await expect(t.get()).rejects.toThrow();
    await expect(t.get()).rejects.toThrow();
    expect(t.server.refresh).toHaveBeenCalledTimes(1);
    expect(t.server.api).not.toHaveBeenCalled();
  });
});

describe("보내지 못한 까닭", () => {
  it.each([
    ["not-configured", "서버 주소 없음"],
    ["invalid-request", "보낼 수 없는 요청"],
  ] as const)("갱신 실패 로그에서 %s 를 가린다", async (kind, text) => {
    const t = setup();
    t.server.refresh.mockRejectedValueOnce(new TransportError(kind));
    await vi.advanceTimersByTimeAsync(12 * MIN);
    expect(logInfo).toHaveBeenCalledWith(`토큰 갱신 실패: ${text}`);
  });
});

describe("같은 갱신 실패", () => {
  const failures = () =>
    logInfo.mock.calls.map(([m]) => m).filter((m) => m.startsWith("토큰 갱신"));

  it("처음만 남기고, 상태가 바뀌거나 성공한 뒤에는 다시 남긴다", async () => {
    const t = setup();
    for (const status of [500, 500, 429])
      t.server.refresh.mockResolvedValueOnce(respond(status));
    await vi.advanceTimersByTimeAsync(17 * MIN);
    expect(failures()).toEqual([
      "토큰 갱신 실패: 상태 500",
      "토큰 갱신 실패: 상태 429",
    ]);
    expect(t.server.refresh).toHaveBeenCalledTimes(4);

    // 성공 직전과 같은 429 여도 다시 남긴다.
    t.server.refresh.mockResolvedValueOnce(respond(429));
    t.server.refresh.mockRejectedValueOnce(new TransportError("network"));
    await vi.advanceTimersByTimeAsync(14 * MIN);
    expect(failures().slice(2)).toEqual([
      "토큰 갱신 실패: 상태 429",
      "토큰 갱신 실패: 연결 실패",
    ]);
  });
});

describe("갱신 응답", () => {
  it.each([
    ["빈 accessToken", { accessToken: "" }],
    ["빈 refreshToken", { refreshToken: "" }],
    ["이미 지난 만료 시각", { accessTokenExpiresAt: "2000-01-01T00:00:00Z" }],
  ])("%s 는 실패로 보고 90초 쉰다", async (_name, bad) => {
    const t = setup();
    t.server.refresh.mockResolvedValueOnce(
      respond(200, {
        accessToken: "access-2",
        accessTokenExpiresAt: new Date(serverNow() + 27 * MIN).toISOString(),
        refreshToken: null,
        ...bad,
      }),
    );
    await vi.advanceTimersByTimeAsync(13 * MIN);
    expect(t.server.refresh).toHaveBeenCalledTimes(1);
    expect(logInfo).toHaveBeenCalledWith("토큰 갱신 실패: 상태 200");
    await t.get();
    expect(t.tokens()).toEqual(["access-1"]);
  });

  it("답이 오다 끊기면 90초 쉰 뒤 다시 한다", async () => {
    const t = setup();
    t.server.refresh.mockRejectedValueOnce(new TransportError("interrupted"));
    await vi.advanceTimersByTimeAsync(13 * MIN);
    expect(logInfo).toHaveBeenCalledWith("토큰 갱신 실패: 응답 도중 끊김");
    expect(t.server.refresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.server.refresh).toHaveBeenCalledTimes(2);
  });

  it("바뀐 refreshToken을 다음 갱신에 쓴다", async () => {
    const t = setup();
    t.server.refresh.mockResolvedValueOnce(
      respond(200, {
        accessToken: "access-2",
        accessTokenExpiresAt: new Date(serverNow() + 27 * MIN).toISOString(),
        refreshToken: "rotated",
      }),
    );
    await vi.advanceTimersByTimeAsync(40 * MIN);
    const bodies = t.sent.map((r) => r.body);
    expect(bodies[1]).toEqual({ refreshToken: "rotated" });
  });

  it("10초 동안 답이 없으면 시간 초과로 남기고 90초 쉰 뒤 다시 한다", async () => {
    const t = setup();
    t.server.refresh.mockImplementationOnce(() => new Promise(() => {}));
    await vi.advanceTimersByTimeAsync(12 * MIN + 10_000);
    expect(logInfo).toHaveBeenCalledWith("토큰 갱신 실패: 시간 초과");
    // 시간 초과(12:10)부터 90초 = 13:40. 그 뒤 첫 확인은 14:00.
    await vi.advanceTimersByTimeAsync(100_000);
    expect(t.server.refresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.server.refresh).toHaveBeenCalledTimes(2);
  });
});

describe("접속이 바뀐 뒤", () => {
  it("로그아웃 뒤에 온 갱신 결과는 버리고 타이머도 멈춘다", async () => {
    const t = setup();
    let release = () => {};
    t.server.refresh.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve(respond(401, { code: "SESSION_EXPIRED" }));
        }),
    );
    await vi.advanceTimersByTimeAsync(12 * MIN);
    t.client.stop();
    release();
    await vi.advanceTimersByTimeAsync(30 * MIN);
    expect(t.expired).not.toHaveBeenCalled();
    expect(t.server.refresh).toHaveBeenCalledTimes(1);
  });

  it("다시 로그인한 뒤에 온 옛 갱신 결과는 새 토큰을 덮지 않는다", async () => {
    const t = setup();
    let release = () => {};
    t.server.refresh.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve(refreshed(99));
        }),
    );
    await vi.advanceTimersByTimeAsync(12 * MIN);
    t.client.start({
      accessToken: "new-login",
      refreshToken: "r2",
      accessTokenLifetimeMs: 15 * MIN,
    });
    release();
    await vi.advanceTimersByTimeAsync(0);
    await t.get();
    expect(t.tokens()).toEqual(["new-login"]);
  });

  it("로그에 토큰이 남지 않는다", async () => {
    const t = setup();
    t.server.refresh.mockResolvedValueOnce(
      respond(500, { code: "refresh-secret" }),
    );
    await vi.advanceTimersByTimeAsync(20 * MIN);
    expect(logInfo).toHaveBeenCalled();
    expect(JSON.stringify(logInfo.mock.calls)).not.toMatch(/secret|access-/);
  });
});

describe("갱신을 기다리는 동안 접속이 바뀜", () => {
  const relogin = (t: ReturnType<typeof setup>) =>
    t.client.start({
      accessToken: "new-login",
      refreshToken: "r2",
      accessTokenLifetimeMs: 15 * MIN,
    });

  it.each(["만료", "401"])(
    "%s 갱신 뒤에는 옛 토큰으로 보내지 않는다",
    async (why) => {
      const t = setup();
      let release = () => {};
      t.server.refresh.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = () => resolve(refreshed(99));
          }),
      );
      if (why === "만료") vi.setSystemTime(Date.now() + 40 * MIN);
      else t.server.api.mockResolvedValueOnce(respond(401));
      const pending = expect(t.get()).rejects.toBeInstanceOf(
        SessionExpiredError,
      );
      await vi.advanceTimersByTimeAsync(0);
      relogin(t);
      release();
      await pending;
      expect(t.tokens()).toEqual(why === "만료" ? [] : ["access-1"]);
    },
  );
});

describe("PC 시계가 뒤로 감", () => {
  it("다음 확인 때 바로 갱신한다", async () => {
    const t = setup();
    await vi.advanceTimersByTimeAsync(MIN);
    vi.setSystemTime(Date.now() - 60 * MIN);
    await vi.advanceTimersByTimeAsync(0.5 * MIN);
    expect(t.server.refresh).toHaveBeenCalledTimes(1);
  });

  it("한 번 뒤로 간 뒤에는 다시 90초 쉼을 지킨다", async () => {
    const t = setup();
    t.server.refresh.mockResolvedValue(respond(500));
    await vi.advanceTimersByTimeAsync(MIN);
    vi.setSystemTime(Date.now() - 60 * MIN);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(t.server.refresh).toHaveBeenCalledTimes(1);
  });

  it("90초 쉬던 중이어도 바로 갱신한다", async () => {
    const t = setup();
    t.server.refresh.mockResolvedValueOnce(respond(500));
    await vi.advanceTimersByTimeAsync(12 * MIN);
    vi.setSystemTime(Date.now() - 60 * MIN);
    await vi.advanceTimersByTimeAsync(0.5 * MIN);
    expect(t.server.refresh).toHaveBeenCalledTimes(2);
  });
});
