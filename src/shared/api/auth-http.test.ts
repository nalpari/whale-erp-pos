import { describe, expect, it, vi } from "vitest";
import {
  AccountUnavailableError,
  BadRequestError,
  InvalidCredentialsError,
  LoginBusyError,
  LoginLockedError,
  NotSubscribedError,
  PasswordChangeRequiredError,
  PasswordNotSetError,
  RateLimitedError,
  ServerError,
  SessionExpiredError,
  StoreNotManagedError,
} from "./auth";
import { createApiClient } from "./api-client";
import { createHttpAuthApi } from "./auth-http";
import { TransportError, type ApiRequest, type ApiResponse } from "./http";

const DATE = "Thu, 24 Dec 2026 01:00:00 GMT";
const DEVICE = { uid: "00000000-0000-4000-8000-000000000000", name: "PC-1" };
const BODY = {
  accountKind: "ERP",
  store: { storeId: 7, storeCode: "ST000007", storeName: "시험 점포" },
  account: { adminAccountId: 1, name: "x", roleTypeCode: "x" },
  accessToken: "access-1",
  accessTokenExpiresAt: "2026-12-24T10:15:00+09:00",
  refreshToken: "refresh-1",
  subscription: {},
};
const LONG = {
  accessToken: "access-1",
  accessTokenLifetimeMs: 60_000_000,
  refreshToken: "r",
};

const respond = (status: number, body: unknown = BODY): ApiResponse => ({
  status,
  body: body === "" ? "" : JSON.stringify(body),
  date: DATE,
});

function setup(response: ApiResponse = respond(200)) {
  const transport = vi.fn<(r: ApiRequest) => Promise<ApiResponse>>(
    async () => response,
  );
  const client = createApiClient(transport);
  return { api: createHttpAuthApi(transport, client), client, transport };
}

const login = (api: ReturnType<typeof setup>["api"]) =>
  api.loginWithMaster("erp-id", "pw", "ST000007", DEVICE);

describe("요청 · 응답 대응 (계획 6.1)", () => {
  it("웨일ERP 로그인: 요청 칸을 맞추고 세션으로 바꾼다", async () => {
    const t = setup();
    await expect(login(t.api)).resolves.toEqual({
      accountType: "master",
      store: { id: 7, code: "ST000007", name: "시험 점포" },
      accessToken: "access-1",
      accessTokenLifetimeMs: 15 * 60_000,
      refreshToken: "refresh-1",
    });
    expect(t.transport).toHaveBeenCalledWith({
      method: "POST",
      path: "/pickup/pos/auth/erp-login",
      body: {
        loginId: "erp-id",
        password: "pw",
        storeCode: "ST000007",
        deviceUid: DEVICE.uid,
        deviceName: "PC-1",
      },
    });
  });

  it("PC 이름은 64자까지만 보낸다", async () => {
    const t = setup();
    await t.api.loginWithMaster("a", "b", "c", {
      uid: DEVICE.uid,
      name: "가".repeat(70),
    });
    expect(t.transport.mock.calls[0][0].body).toMatchObject({
      deviceName: "가".repeat(64),
    });
  });

  it("점포번호 로그인은 API가 없어 두지 않는다", () => {
    expect("loginWithStoreCode" in setup().api).toBe(false);
  });

  it("resume: refreshToken이 null이면 보낸 토큰을 그대로 쓴다", async () => {
    const t = setup(
      respond(200, { ...BODY, accountKind: "STORE", refreshToken: null }),
    );
    await expect(t.api.resume("saved")).resolves.toMatchObject({
      accountType: "store",
      refreshToken: "saved",
    });
    expect(t.transport).toHaveBeenCalledWith({
      method: "POST",
      path: "/pickup/pos/auth/refresh",
      body: { refreshToken: "saved" },
    });
  });

  it("logout: 접근 토큰을 붙여 보낸다", async () => {
    const t = setup(respond(204, ""));
    t.client.start(LONG);
    await t.api.logout();
    expect(t.transport).toHaveBeenCalledWith({
      method: "POST",
      path: "/pickup/pos/auth/logout",
      token: "access-1",
    });
  });

  it("늦게 끝난 logout은 그 사이 다시 로그인한 접속을 끊지 않는다", async () => {
    const t = setup(respond(204, ""));
    let release = () => {};
    t.transport.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve(respond(204, ""));
        }),
    );
    t.client.start(LONG);
    const late = t.api.logout();
    t.client.start({ ...LONG, accessToken: "new-login" });
    release();
    await late;
    await t.client.request({ method: "GET", path: "/pickup/pos/x" });
    expect(t.transport.mock.lastCall?.[0].token).toBe("new-login");
  });
});

describe("오류 대응 (계획 6.2)", () => {
  it.each([
    [401, "INVALID_CREDENTIALS", InvalidCredentialsError],
    [401, "SESSION_EXPIRED", SessionExpiredError],
    [403, "STORE_NOT_MANAGED", StoreNotManagedError],
    [403, "ACCOUNT_UNAVAILABLE", AccountUnavailableError],
    [403, "PASSWORD_CHANGE_REQUIRED", PasswordChangeRequiredError],
    [403, "NOT_SUBSCRIBED", NotSubscribedError],
    [403, "PASSWORD_NOT_SET", PasswordNotSetError],
    [409, "LOGIN_BUSY", LoginBusyError],
    [429, "LOGIN_LOCKED", LoginLockedError],
    [429, undefined, RateLimitedError],
    [400, undefined, BadRequestError],
    [404, undefined, ServerError],
    [500, undefined, ServerError],
    [403, "SOMETHING_NEW", ServerError],
    [403, "toString", ServerError],
  ])("%i %s", async (status, code, expected) => {
    const t = setup(respond(status, { code, message: "서버 문구" }));
    await expect(login(t.api)).rejects.toBeInstanceOf(expected);
  });

  it("JSON이 아닌 응답 · 모양이 다른 성공 응답은 서버 오류", async () => {
    for (const response of [
      { status: 502, body: "<html>", date: null },
      respond(200, { accessToken: 1 }),
      { status: 200, body: "null", date: null },
    ]) {
      await expect(login(setup(response).api)).rejects.toBeInstanceOf(
        ServerError,
      );
    }
  });

  it("서버 오류에는 상태 코드만 붙인다", async () => {
    const t = setup(respond(404, { code: "X", message: "서버 문구" }));
    const message = "서버 오류 (상태 404)";
    await expect(login(t.api)).rejects.toThrow(message);
    await expect(t.api.resume("saved")).rejects.toThrow(message);
    t.client.start(LONG);
    await expect(t.api.logout()).rejects.toThrow(message);
    await expect(login(setup(respond(200, {})).api)).rejects.toThrow(
      "서버 오류 (상태 200)",
    );
  });

  it.each([
    { accessToken: "" },
    { refreshToken: "" },
    { accessTokenExpiresAt: "2000-01-01T00:00:00Z" },
  ])("쓸 수 없는 토큰 %j 는 서버 오류", async (bad) => {
    const t = setup(respond(200, { ...BODY, ...bad }));
    await expect(login(t.api)).rejects.toBeInstanceOf(ServerError);
  });

  it("연결 실패는 그대로 던진다", async () => {
    const t = setup();
    t.transport.mockRejectedValue(new TransportError("network"));
    await expect(login(t.api)).rejects.toBeInstanceOf(TransportError);
  });
});
