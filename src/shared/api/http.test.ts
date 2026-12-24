import { afterEach, describe, expect, it, vi } from "vitest";

const core = vi.hoisted(() => ({ invoke: vi.fn(), tauri: true }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: core.invoke,
  isTauri: () => core.tauri,
}));

import { createTransport, TransportError } from "./http";
import { RequestTimeoutError } from "./with-timeout";

const REQUEST = {
  method: "POST",
  path: "/pickup/pos/auth/refresh",
  token: "tok",
  body: { a: 1 },
} as const;

afterEach(() => {
  core.invoke.mockReset();
  core.tauri = true;
  vi.unstubAllGlobals();
});

describe("앱: Rust 명령으로 보낸다", () => {
  it("요청을 그대로 넘기고 응답을 돌려준다", async () => {
    const response = { status: 401, body: "{}", date: null };
    core.invoke.mockResolvedValue(response);

    await expect(createTransport()(REQUEST)).resolves.toEqual(response);
    expect(core.invoke).toHaveBeenCalledWith("api_request", REQUEST);
  });

  it("시간 초과는 RequestTimeoutError, 나머지는 종류를 담은 TransportError", async () => {
    core.invoke.mockRejectedValueOnce("timeout");
    await expect(createTransport()(REQUEST)).rejects.toBeInstanceOf(
      RequestTimeoutError,
    );
    for (const kind of [
      "network",
      "interrupted",
      "not-configured",
      "invalid-request",
    ]) {
      core.invoke.mockRejectedValueOnce(kind);
      await expect(createTransport()(REQUEST)).rejects.toMatchObject({
        name: "TransportError",
        kind,
      });
    }
  });

  it("Rust가 아닌 오류의 글은 옮기지 않는다", async () => {
    core.invoke.mockRejectedValueOnce(new Error("http://secret.invalid"));
    const error = await createTransport()(REQUEST).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TransportError);
    expect(String(error)).not.toContain("secret");
  });
});

describe("브라우저 개발: fetch로 같은 모양을 돌려준다", () => {
  it("경로 · 토큰 · 본문을 보내고 상태 · 본문 · Date를 돌려준다", async () => {
    core.tauri = false;
    const fetch = vi.fn().mockResolvedValue(
      new Response("{}", {
        status: 403,
        headers: { date: "Thu, 24 Dec 2026 01:00:00 GMT" },
      }),
    );
    vi.stubGlobal("fetch", fetch);

    await expect(createTransport()(REQUEST)).resolves.toEqual({
      status: 403,
      body: "{}",
      date: "Thu, 24 Dec 2026 01:00:00 GMT",
    });
    expect(fetch).toHaveBeenCalledWith(
      REQUEST.path,
      expect.objectContaining({
        method: "POST",
        body: '{"a":1}',
        headers: {
          authorization: "Bearer tok",
          "content-type": "application/json",
        },
      }),
    );
  });

  it("리다이렉트를 따라가지 않는다", async () => {
    core.tauri = false;
    const fetchMock = vi.fn<typeof fetch>(async () => {
      throw new TypeError("redirect");
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(createTransport()(REQUEST)).rejects.toMatchObject({
      kind: "network",
    });
    expect(fetchMock.mock.calls[0][1]?.redirect).toBe("error");
  });

  it("연결 실패는 TransportError(network), 시간 초과는 RequestTimeoutError", async () => {
    core.tauri = false;
    const fetch = vi.fn().mockRejectedValueOnce(new TypeError("failed"));
    fetch.mockRejectedValueOnce(new DOMException("x", "TimeoutError"));
    vi.stubGlobal("fetch", fetch);

    await expect(createTransport()(REQUEST)).rejects.toMatchObject({
      kind: "network",
    });
    await expect(createTransport()(REQUEST)).rejects.toBeInstanceOf(
      RequestTimeoutError,
    );
  });
});
