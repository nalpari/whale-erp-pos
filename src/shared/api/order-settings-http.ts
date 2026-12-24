// 주문설정 실제 API. 서버와 화면의 칸 이름이 달라 여기서만 바꾼다. 서버의 message는 옮기지 않는다.
// 주의: pickupNumberRange는 응답에서는 오늘 번호대, 요청에서는 저장할 번호대다(오늘 나간 픽업번호가 없으면 바로, 있으면 내일 0시부터 쓴다).
import type { ApiClient } from "./api-client";
import { ServerError } from "./auth";
import type { ApiResponse } from "./http";
import {
  InvalidResponseError,
  ORDER_SETTING_MINUTES,
  pickupRangeError,
  type LoadedOrderSettings,
  type OrderSettingMinutes,
  type OrderSettingsApi,
  type PickupRange,
} from "./order-settings";

const PATH = "/pickup/pos/order-settings";

function minutes(value: unknown): OrderSettingMinutes {
  const found = ORDER_SETTING_MINUTES.find((m) => m === value);
  if (found === undefined) throw new InvalidResponseError();
  return found;
}

function range(value: unknown): PickupRange {
  if (typeof value !== "object" || value === null)
    throw new InvalidResponseError();
  const { start, end } = value as PickupRange;
  if (pickupRangeError({ start, end })) throw new InvalidResponseError();
  return { start, end };
}

function startsOn(value: unknown): string {
  const text = (value as { startsOn?: unknown }).startsOn;
  if (typeof text !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(text))
    throw new InvalidResponseError();
  return text;
}

function toSettings(response: ApiResponse): LoadedOrderSettings {
  if (response.status !== 200) throw new ServerError(response.status);
  let body: Record<string, unknown>;
  try {
    body = (JSON.parse(response.body) ?? {}) as Record<string, unknown>;
  } catch {
    throw new InvalidResponseError();
  }
  const active = range(body.pickupNumberRange);
  const next = body.nextPickupNumberRange;
  return {
    autoCancelMinutes: minutes(body.autoCancelMinutes),
    arrivalMinMinutes: minutes(body.minPickupMinutes),
    pickupRange: next === null ? active : range(next),
    activePickupRange: active,
    pickupRangeStartsOn: next === null ? null : startsOn(next),
  };
}

export function createHttpOrderSettingsApi(
  client: ApiClient,
): OrderSettingsApi {
  return {
    async load() {
      return toSettings(await client.request({ method: "GET", path: PATH }));
    },
    async save({ autoCancelMinutes, arrivalMinMinutes, pickupRange }) {
      // 서버는 null · 모르는 칸 · 빈 본문을 400으로 막는다. 바뀐 칸만 담는다.
      const body = {
        ...(autoCancelMinutes !== undefined && { autoCancelMinutes }),
        ...(arrivalMinMinutes !== undefined && {
          minPickupMinutes: arrivalMinMinutes,
        }),
        ...(pickupRange && {
          pickupNumberRange: {
            start: pickupRange.start,
            end: pickupRange.end,
          },
        }),
      };
      return toSettings(
        await client.request({ method: "PATCH", path: PATH, body }),
      );
    },
  };
}
