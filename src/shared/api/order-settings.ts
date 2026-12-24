// 점포 주문설정 API (SPEC-settings-order 4 · 7 · 14장): 인터페이스와 모의 구현. 실제 구현은 order-settings-http.ts.
import { addDays, dateText, startOfDay } from "../date-days";

/** 두 값 모두 고를 수 있는 분 (스펙 3장, 13장 A). */
export const ORDER_SETTING_MINUTES = [5, 10, 15, 20, 25, 30] as const;
export type OrderSettingMinutes = (typeof ORDER_SETTING_MINUTES)[number];

/** 픽업번호 번호대. 끝 번호 다음은 시작 번호 (스펙 14장). */
export interface PickupRange {
  start: number;
  end: number;
}

export const DEFAULT_PICKUP_RANGE: Readonly<PickupRange> = Object.freeze({
  start: 900,
  end: 999,
});

export interface OrderSettings {
  /** 미접수 자동 취소 시간(분). 서버가 이 시간으로 접수대기 주문을 취소한다. */
  autoCancelMinutes: OrderSettingMinutes;
  /** 고객이 고를 수 있는 가장 빠른 도착 시간(분). 고객 앱이 쓴다. */
  arrivalMinMinutes: OrderSettingMinutes;
  /** 저장된 픽업번호 번호대. 오늘 나간 픽업번호가 없으면 바로, 있으면 다음 날 0시부터 쓴다. */
  pickupRange: PickupRange;
}

/** 읽기 · 저장 응답. 서버가 오늘 쓰는 번호대를 같이 준다. */
export interface LoadedOrderSettings extends OrderSettings {
  /** 오늘 서버가 픽업번호를 매기는 번호대. */
  activePickupRange: PickupRange;
  /** 예약한 번호대를 쓰기 시작하는 날(YYYY-MM-DD). 예약이 없으면 null. */
  pickupRangeStartsOn: string | null;
}

export const DEFAULT_ORDER_SETTINGS: Readonly<
  Omit<OrderSettings, "pickupRange"> & { pickupRange: Readonly<PickupRange> }
> = Object.freeze({
  autoCancelMinutes: 15,
  arrivalMinMinutes: 5,
  pickupRange: DEFAULT_PICKUP_RANGE,
});

export type PickupRangeError = "out-of-range" | "start-not-less" | "too-few";

/** 번호대 입력 규칙: 1~9999 정수, 시작 < 끝, 100개 이상 (스펙 14장). 맞으면 null. */
export function pickupRangeError({
  start,
  end,
}: PickupRange): PickupRangeError | null {
  const inRange = (n: number) => Number.isInteger(n) && n >= 1 && n <= 9999;
  if (!inRange(start) || !inRange(end)) return "out-of-range";
  if (start >= end) return "start-not-less";
  if (end - start + 1 < 100) return "too-few";
  return null;
}

/** 서버가 200으로 답했는데 응답 모양이 틀림. 저장이었다면 반영됐는지 알 수 없다. */
export class InvalidResponseError extends Error {
  constructor() {
    super("서버 응답 모양이 틀림");
    this.name = "InvalidResponseError";
  }
}

export interface OrderSettingsApi {
  /** 실패하면 예외를 던진다. 10초 제한은 부르는 쪽(withTimeout)이 건다. */
  load(): Promise<LoadedOrderSettings>;
  /** 보낸 칸만 저장하고 저장 뒤 전체 값을 돌려준다. 실패하면 예외를 던진다. 제한 시간이 지나도 서버에는 반영됐을 수 있다(늦은 응답은 버려진다). */
  save(changes: Partial<OrderSettings>): Promise<LoadedOrderSettings>;
}

export interface MockOrderSettingsOptions {
  /** 응답까지 걸리는 시간. 기본 300ms. */
  delayMs?: number;
  /** true면 그 요청을 실패시킨다. */
  shouldFail?: (kind: "load" | "save") => boolean;
  /** 처음 번호대(저장된 값 · 오늘 값 모두). 기본 900 ~ 999. 픽업번호를 #1부터 보던 기존 테스트가 쓴다. */
  pickupRange?: PickupRange;
  /** 그 시각의 날에 픽업번호가 나갔는지. 모의 주문 서버가 알려 준다. 기본은 안 나감. */
  hasIssuedToday?: (now: number) => boolean;
}

/** 모의 구현. current()는 모의 주문 서버가 새 주문의 autoCancelAt · 픽업번호를 정할 때 쓴다(서버 안에서 같은 값을 본다). */
export function createMockOrderSettingsApi(
  options: MockOrderSettingsOptions = {},
): OrderSettingsApi & {
  /** now: 서버 시계. 부르는 쪽이 한 번 읽은 시각을 넘기면 그 시각의 날로 오늘 번호대를 정한다. */
  current(now?: number): LoadedOrderSettings;
} {
  const {
    delayMs = 300,
    shouldFail = () => false,
    pickupRange = DEFAULT_PICKUP_RANGE,
    hasIssuedToday = () => false,
  } = options;
  let stored: OrderSettings = {
    ...DEFAULT_ORDER_SETTINGS,
    pickupRange: { ...pickupRange },
  };
  let active: PickupRange = { ...pickupRange };
  let activeDay = startOfDay(Date.now());
  // 서버는 0시가 지나면 저장된 번호대를 오늘 번호대로 삼는다(실서버는 한국 날짜 0시, 모의는 PC 로컬 0시로 흉내 낸다). 저장보다 먼저 넘겨야 지난 날에 잡힌 예약이 빠지지 않는다.
  function rollDay(now = Date.now()) {
    const today = startOfDay(now);
    if (today === activeDay) return;
    activeDay = today;
    active = { ...stored.pickupRange };
  }
  const snapshot = (now?: number): LoadedOrderSettings => {
    rollDay(now);
    return {
      ...stored,
      pickupRange: { ...stored.pickupRange },
      activePickupRange: { ...active },
      pickupRangeStartsOn:
        stored.pickupRange.start === active.start &&
        stored.pickupRange.end === active.end
          ? null
          : dateText(addDays(activeDay, 1)),
    };
  };
  const reply = <T>(kind: "load" | "save", value: () => T) =>
    new Promise<T>((resolve, reject) => {
      setTimeout(() => {
        if (shouldFail(kind)) {
          reject(new Error("모의 서버 요청 실패"));
          return;
        }
        try {
          resolve(value());
        } catch (error) {
          reject(error);
        }
      }, delayMs);
    });
  return {
    load: () => reply("load", () => snapshot()),
    save: (changes) =>
      reply("save", () => {
        const {
          autoCancelMinutes = stored.autoCancelMinutes,
          arrivalMinMinutes = stored.arrivalMinMinutes,
          pickupRange = stored.pickupRange,
        } = changes;
        // 실서버처럼 규칙에 어긋난 번호대는 거절한다. 입력값은 문구에 넣지 않는다.
        if (pickupRangeError(pickupRange)) {
          throw new Error("모의 서버: 잘못된 번호대");
        }
        const now = Date.now();
        rollDay(now);
        // 오늘 나간 번호가 없으면 새 번호대를 바로 쓴다. 분 값만 저장할 때는 잡힌 예약을 당기지 않는다.
        if (changes.pickupRange && !hasIssuedToday(now)) {
          active = { ...pickupRange };
        }
        // 읽기 응답(오늘 번호대 포함)을 그대로 넘겨도 저장할 칸만 골라 둔다.
        stored = {
          autoCancelMinutes,
          arrivalMinMinutes,
          pickupRange: { ...pickupRange },
        };
        return snapshot(now);
      }),
    current: snapshot,
  };
}
