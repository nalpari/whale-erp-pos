// 실제 로그인 구현 (계획 6장). 요청 · 응답 · 오류 code를 화면 쪽 말로 바꾼다.
// 서버의 message는 화면에도 로그에도 옮기지 않는다.
import { errorCode, readTokens, type ApiClient } from "./api-client";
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
  type AuthApi,
  type Session,
} from "./auth";
import type { ApiResponse, Transport } from "./http";

const DEVICE_NAME_MAX = 64;

const ERRORS = new Map<string, new () => Error>([
  ["INVALID_CREDENTIALS", InvalidCredentialsError],
  ["SESSION_EXPIRED", SessionExpiredError],
  ["STORE_NOT_MANAGED", StoreNotManagedError],
  ["ACCOUNT_UNAVAILABLE", AccountUnavailableError],
  ["PASSWORD_CHANGE_REQUIRED", PasswordChangeRequiredError],
  ["LOGIN_BUSY", LoginBusyError],
  ["LOGIN_LOCKED", LoginLockedError],
  // 아래 둘은 지금 API가 보내지 않지만 설계에 있는 이름이다.
  ["NOT_SUBSCRIBED", NotSubscribedError],
  ["PASSWORD_NOT_SET", PasswordNotSetError],
]);

function failure(response: ApiResponse): Error {
  const code = errorCode(response);
  if (code === undefined) {
    if (response.status === 429) return new RateLimitedError();
    if (response.status === 400) return new BadRequestError();
  }
  const Known = ERRORS.get(code ?? "");
  return Known ? new Known() : new ServerError(response.status);
}

interface SessionBody {
  accountKind?: unknown;
  store?: { storeId?: unknown; storeCode?: unknown; storeName?: unknown };
}

function toSession(response: ApiResponse, sentRefreshToken?: string): Session {
  if (response.status !== 200) throw failure(response);
  let body: SessionBody;
  try {
    body = (JSON.parse(response.body) ?? {}) as SessionBody;
  } catch {
    throw new ServerError(response.status);
  }
  const { accountKind, store } = body;
  const tokens = readTokens(response, sentRefreshToken);
  if (
    (accountKind !== "STORE" && accountKind !== "ERP") ||
    typeof store?.storeId !== "number" ||
    typeof store.storeCode !== "string" ||
    typeof store.storeName !== "string" ||
    !tokens
  )
    throw new ServerError(response.status);
  return {
    accountType: accountKind === "ERP" ? "master" : "store",
    store: { id: store.storeId, code: store.storeCode, name: store.storeName },
    ...tokens,
  };
}

export function createHttpAuthApi(
  transport: Transport,
  client: ApiClient,
): AuthApi {
  return {
    async loginWithMaster(erpId, password, storeCode, device) {
      const response = await transport({
        method: "POST",
        path: "/pickup/pos/auth/erp-login",
        body: {
          loginId: erpId,
          password,
          storeCode,
          deviceUid: device.uid,
          // 넘으면 서버가 code 없는 400으로 답한다. 글자(코드 포인트) 수로 자른다.
          deviceName: Array.from(device.name)
            .slice(0, DEVICE_NAME_MAX)
            .join(""),
        },
      });
      return toSession(response);
    },

    async resume(refreshToken) {
      const response = await transport({
        method: "POST",
        path: "/pickup/pos/auth/refresh",
        body: { refreshToken },
      });
      return toSession(response, refreshToken);
    },

    async logout() {
      // 접속은 부른 쪽이 멈춘다. 여기서 멈추면 늦게 끝난 로그아웃이 새 로그인의 접속을 끊는다.
      const response = await client.request({
        method: "POST",
        path: "/pickup/pos/auth/logout",
      });
      if (response.status !== 204) throw failure(response);
    },
  };
}
