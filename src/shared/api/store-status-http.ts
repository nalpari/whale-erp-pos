// 연결 신호 · 주문받기 · 종료 알림의 실제 API (whale-erp-api okf/api/pos-acceptance.md). 서버의 message는 옮기지 않는다.
import { errorCode, type ApiClient } from "./api-client";
import { ServerError } from "./auth";
import type { ApiResponse } from "./http";
import { InvalidResponseError } from "./order-settings";
import {
  RunEndedError,
  type AcceptanceState,
  type StoreStatusWire,
} from "./store-status";

function toState(response: ApiResponse): AcceptanceState {
  if (response.status === 409 && errorCode(response) === "RUN_ENDED")
    throw new RunEndedError();
  if (response.status !== 200) throw new ServerError(response.status);
  let body: Record<string, unknown>;
  try {
    body = (JSON.parse(response.body) ?? {}) as Record<string, unknown>;
  } catch {
    throw new InvalidResponseError();
  }
  const { isAcceptingOrders, autoOffReason, serverTime } = body;
  if (typeof isAcceptingOrders !== "boolean" || autoOffReason === undefined)
    throw new InvalidResponseError();
  // 읽을 수 없으면 비워 둔다: 화면이 PC 시계를 쓰고 로그를 남긴다.
  const time = typeof serverTime === "string" ? Date.parse(serverTime) : NaN;
  return {
    accepting: isAcceptingOrders,
    // 서버가 이유를 늘려도 신호가 실패(끊김)로 잡히지 않게, 모르는 값은 이유 없음으로 본다.
    autoOffReason: autoOffReason === "UNACCEPTED_STREAK" ? autoOffReason : null,
    ...(!Number.isNaN(time) && { serverTime: time }),
  };
}

export function createHttpStoreStatusWire(client: ApiClient): StoreStatusWire {
  return {
    async heartbeat(runUid) {
      return toState(
        await client.request({
          method: "POST",
          path: "/pickup/pos/heartbeats",
          body: { runUid },
        }),
      );
    },
    async setAccepting(runUid, accepting) {
      return toState(
        await client.request({
          method: "PUT",
          path: "/pickup/pos/accepting-orders",
          body: { runUid, isAcceptingOrders: accepting },
        }),
      );
    },
    async close(runUid) {
      const response = await client.request({
        method: "POST",
        path: "/pickup/pos/devices/current/close",
        body: { runUid },
      });
      if (response.status !== 204) throw new ServerError(response.status);
    },
  };
}
