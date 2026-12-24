// 서버 요청 전송 (계획 3장). 앱에서는 Rust 명령이 보내고, 브라우저 개발(pnpm dev)에서는 fetch를 쓴다
// (Vite 프록시가 서버로 넘긴다). 오류에는 요청 · 응답 값과 서버 주소를 담지 않는다.
import { invoke, isTauri } from "@tauri-apps/api/core";
import { REQUEST_TIMEOUT_MS, RequestTimeoutError } from "./with-timeout";

export interface ApiRequest {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** `/pickup/pos/` 로 시작하는 경로. 서버 주소는 화면이 모른다. */
  path: string;
  token?: string;
  body?: unknown;
}

export interface ApiResponse {
  status: number;
  body: string;
  /** 응답의 Date 헤더. PC 시계가 틀려도 남은 시간을 맞게 셈하는 데 쓴다. */
  date: string | null;
}

/** 4xx · 5xx 도 응답으로 돌려준다. 응답을 못 받았을 때만 거절한다. */
export type Transport = (request: ApiRequest) => Promise<ApiResponse>;

export type TransportFailure =
  | "network"
  /** 연결은 됐는데 답을 다 받지 못했다. 서버가 요청을 처리했을 수 있다. */
  | "interrupted"
  | "not-configured"
  | "invalid-request";

export class TransportError extends Error {
  readonly kind: TransportFailure;
  constructor(kind: TransportFailure) {
    super("서버 요청을 보내지 못함");
    this.name = "TransportError";
    this.kind = kind;
  }
}

const sendByRust: Transport = async (request) => {
  try {
    return await invoke<ApiResponse>("api_request", { ...request });
  } catch (error) {
    // Rust는 고정된 종류 글자만 돌려준다 (api.rs). 그 밖의 값은 옮기지 않는다.
    if (error === "timeout") throw new RequestTimeoutError();
    throw new TransportError(
      error === "interrupted" ||
        error === "not-configured" ||
        error === "invalid-request"
        ? error
        : "network",
    );
  }
};

const sendByFetch: Transport = async ({ method, path, token, body }) => {
  const headers: Record<string, string> = {};
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  try {
    const response = await fetch(path, {
      method,
      headers,
      // 토큰 · 본문이 다른 곳으로 따라가지 않게 한다 (api.rs와 같다).
      redirect: "error",
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    return {
      status: response.status,
      body: await response.text(),
      date: response.headers.get("date"),
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError")
      throw new RequestTimeoutError();
    throw new TransportError("network");
  }
};

export function createTransport(): Transport {
  return isTauri() ? sendByRust : sendByFetch;
}
