// 토큰 보관 · 자동 갱신 · 401 재시도 (계획 7장). 갱신한 토큰은 여기 메모리에만 있다(Session의 값은 넘겨줄 때만 쓴다).
import { logInfo } from "../log/log";
import { logMessages } from "../log/log-messages";
import { ServerError, SessionExpiredError } from "./auth";
import {
  TransportError,
  type ApiRequest,
  type ApiResponse,
  type Transport,
  type TransportFailure,
} from "./http";
import { RequestTimeoutError, withTimeout } from "./with-timeout";

const CHECK_MS = 30_000;
const REFRESH_BEFORE_MS = 3 * 60_000;
// 재발급은 토큰마다 10분에 10번까지라, 쉬지 않고 다시 하면 서버가 살아난 뒤에도 스스로 막힌다.
const COOLDOWN_MS = 90_000;

export interface TokenSet {
  accessToken: string;
  /** 접근 토큰이 남은 시간. */
  accessTokenLifetimeMs: number;
  refreshToken: string;
}

export interface ApiClient {
  /** 로그인 · 자동 로그인 직후 토큰을 넘긴다. 앞 접속은 잊는다. */
  start(tokens: TokenSet): void;
  stop(): void;
  /** 접근 토큰을 붙여 보낸다. 4xx · 5xx 도 응답으로 돌려준다. */
  request(request: Omit<ApiRequest, "token">): Promise<ApiResponse>;
  /** 쓰던 중 접속이 끝났을 때. 해제 함수를 돌려준다. */
  onExpired(listener: () => void): () => void;
}

/** PC 시계가 틀려도 맞게 셈하도록 만료 시각을 응답의 Date 헤더와 견준다. */
export function tokenLifetimeMs(
  expiresAt: string,
  date: string | null,
): number {
  const sent = date ? Date.parse(date) : Number.NaN;
  return Date.parse(expiresAt) - (Number.isNaN(sent) ? Date.now() : sent);
}

/** 로그인 · 재발급 응답의 토큰 칸. 모양이 다르면 null. refreshToken이 없으면 보낸 것(previous)을 쓴다. */
export function readTokens(
  response: ApiResponse,
  previous?: string,
): TokenSet | null {
  try {
    const body = JSON.parse(response.body) as Record<string, unknown>;
    const { accessToken, accessTokenExpiresAt } = body;
    const refreshToken = body.refreshToken ?? previous;
    if (
      typeof accessToken !== "string" ||
      !accessToken ||
      typeof accessTokenExpiresAt !== "string" ||
      typeof refreshToken !== "string" ||
      !refreshToken
    )
      return null;
    const lifetime = tokenLifetimeMs(accessTokenExpiresAt, response.date);
    if (!Number.isFinite(lifetime) || lifetime <= 0) return null;
    return { accessToken, accessTokenLifetimeMs: lifetime, refreshToken };
  } catch {
    return null;
  }
}

/** 응답 본문의 오류 code. 없으면 undefined. */
export function errorCode(response: ApiResponse): string | undefined {
  try {
    const body = JSON.parse(response.body) as { code?: unknown } | null;
    return typeof body?.code === "string" ? body.code : undefined;
  } catch {
    return undefined;
  }
}

interface Connection {
  accessToken: string;
  refreshToken: string;
  /** PC 시계 기준 만료 시각. 절전에서 깨어나면 곧바로 지난 것으로 보인다. */
  expiresAt: number;
  retryAfter: number;
  /** 마지막으로 남긴 갱신 실패. 같은 실패가 이어지면 다시 남기지 않는다. */
  loggedFailure?: TransportFailure | "timeout" | number;
  refreshing: Promise<void> | null;
  timer: ReturnType<typeof setInterval>;
}

export function createApiClient(transport: Transport): ApiClient {
  // 접속마다 새 객체다. 늦게 온 결과는 지금 객체와 견줘 버린다.
  let current: Connection | null = null;
  const listeners = new Set<() => void>();

  function stop() {
    if (current) clearInterval(current.timer);
    current = null;
  }

  function logFailure(
    connection: Connection,
    failure: NonNullable<Connection["loggedFailure"]>,
  ) {
    if (connection.loggedFailure !== failure)
      logInfo(logMessages.tokenRefreshFailed(failure));
    connection.loggedFailure = failure;
  }

  async function renew(connection: Connection): Promise<void> {
    let response: ApiResponse;
    try {
      response = await withTimeout(
        transport({
          method: "POST",
          path: "/pickup/pos/auth/refresh",
          body: { refreshToken: connection.refreshToken },
        }),
      );
    } catch (error) {
      if (current === connection) {
        const timedOut = error instanceof RequestTimeoutError;
        const failure = timedOut
          ? "timeout"
          : error instanceof TransportError
            ? error.kind
            : "network";
        // 서버에 닿았을 수 있는데 30초마다 보내면 10분 10번 한도에 걸린다. 연결 실패는 닿지 않았으니 쉬지 않는다.
        if (failure === "timeout" || failure === "interrupted")
          connection.retryAfter = Date.now() + COOLDOWN_MS;
        logFailure(connection, failure);
      }
      throw error;
    }
    if (current !== connection) return;
    const tokens =
      response.status === 200
        ? readTokens(response, connection.refreshToken)
        : null;
    if (tokens) {
      connection.loggedFailure = undefined;
      connection.accessToken = tokens.accessToken;
      connection.refreshToken = tokens.refreshToken;
      connection.expiresAt = Date.now() + tokens.accessTokenLifetimeMs;
      return;
    }
    if (response.status === 401 && errorCode(response) === "SESSION_EXPIRED") {
      stop();
      logInfo(logMessages.sessionExpired());
      listeners.forEach((listener) => listener());
      throw new SessionExpiredError();
    }
    connection.retryAfter = Date.now() + COOLDOWN_MS;
    logFailure(connection, response.status);
    throw new ServerError(response.status);
  }

  /** 진행 중인 갱신이 있으면 같이 기다린다. */
  function refresh(connection: Connection): Promise<void> {
    if (connection.refreshing) return connection.refreshing;
    if (Date.now() < connection.retryAfter)
      return Promise.reject(new ServerError());
    connection.refreshing = renew(connection).finally(() => {
      connection.refreshing = null;
    });
    return connection.refreshing;
  }

  return {
    start(tokens) {
      stop();
      let checkedAt = Date.now();
      const connection: Connection = {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt: Date.now() + tokens.accessTokenLifetimeMs,
        retryAfter: 0,
        refreshing: null,
        // 만료 시각에 맞춰 걸지 않고 30초마다 지금 시각과 견준다 (절전).
        timer: setInterval(() => {
          const now = Date.now();
          // PC 시계가 뒤로 가면 만료 시각 · 쉬는 시간을 믿을 수 없어 바로 갱신한다.
          if (now < checkedAt) {
            connection.expiresAt = Math.min(
              connection.expiresAt,
              now + REFRESH_BEFORE_MS,
            );
            connection.retryAfter = 0;
          }
          checkedAt = now;
          if (connection.expiresAt - now <= REFRESH_BEFORE_MS)
            // 실패는 renew가 남긴다. 다음 확인 때 다시 한다.
            void refresh(connection).catch(() => {});
        }, CHECK_MS),
      };
      current = connection;
    },

    stop,

    async request(request) {
      const connection = current;
      if (!connection) throw new SessionExpiredError();
      // 갱신을 기다리는 사이 로그아웃 · 다시 로그인했으면 옛 토큰으로 보내지 않는다.
      const renewToken = async () => {
        await refresh(connection);
        if (current !== connection) throw new SessionExpiredError();
      };
      if (Date.now() >= connection.expiresAt) await renewToken();
      const token = connection.accessToken;
      const response = await transport({ ...request, token });
      // 401은 서버가 처리 전에 막은 것이라 다시 보내도 두 번 처리되지 않는다.
      if (response.status !== 401 || current !== connection) return response;
      if (connection.accessToken === token) await renewToken();
      return transport({ ...request, token: connection.accessToken });
    },

    onExpired(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
