// 점포 주문설정 모의 서버와 픽업번호 번호대 입력 규칙 (SPEC-settings-order 14장).
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_PICKUP_RANGE,
  createMockOrderSettingsApi,
  pickupRangeError,
} from "./order-settings";

afterEach(() => {
  vi.useRealTimers();
});

describe("pickupRangeError", () => {
  it.each([
    [{ start: 900, end: 999 }, null],
    [{ start: 1, end: 100 }, null],
    [{ start: 9900, end: 9999 }, null],
    [{ start: 0, end: 999 }, "out-of-range"],
    [{ start: 900, end: 10000 }, "out-of-range"],
    [{ start: 1.5, end: 999 }, "out-of-range"],
    [{ start: 999, end: 999 }, "start-not-less"],
    [{ start: 999, end: 300 }, "start-not-less"],
    [{ start: 300, end: 398 }, "too-few"],
  ] as const)("%o → %s", (range, expected) => {
    expect(pickupRangeError(range)).toBe(expected);
  });
});

describe("모의 주문설정 서버의 픽업번호 번호대", () => {
  it("기본은 900 ~ 999이고, 바꾼 번호대는 다음 날 0시부터 지금 번호대가 된다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 9, 23, 59));
    const api = createMockOrderSettingsApi({
      delayMs: 0,
      hasIssuedToday: () => true,
    });
    const first = await api.load();
    expect(first.pickupRange).toEqual(DEFAULT_PICKUP_RANGE);
    expect(first.activePickupRange).toEqual({ start: 900, end: 999 });

    await api.save({ ...first, pickupRange: { start: 300, end: 399 } });
    const saved = await api.load();
    expect(saved.pickupRange).toEqual({ start: 300, end: 399 });
    expect(saved.activePickupRange).toEqual({ start: 900, end: 999 });
    expect(saved.pickupRangeStartsOn).toBe("2026-12-10");

    vi.setSystemTime(new Date(2026, 11, 10, 0, 0));
    expect((await api.load()).activePickupRange).toEqual({
      start: 300,
      end: 399,
    });
    expect((await api.load()).pickupRangeStartsOn).toBeNull();
  });

  it("며칠 뒤 처음 저장해도 그날 번호대는 그대로다 (저장 전에 날짜를 넘긴다)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 9, 12, 0));
    const api = createMockOrderSettingsApi({
      delayMs: 0,
      hasIssuedToday: () => true,
    });
    vi.setSystemTime(new Date(2026, 11, 11, 12, 0));
    await api.save({ pickupRange: { start: 100, end: 199 } });
    expect(api.current().activePickupRange).toEqual({ start: 900, end: 999 });
  });

  it("오늘 나간 번호가 없으면 저장한 번호대가 바로 지금 번호대가 된다", async () => {
    const api = createMockOrderSettingsApi({ delayMs: 0 });
    const saved = await api.save({ pickupRange: { start: 300, end: 399 } });
    expect(saved.activePickupRange).toEqual({ start: 300, end: 399 });
    expect(saved.pickupRangeStartsOn).toBeNull();
  });

  it("내일로 잡힌 예약은 분 값만 저장해도 바로 적용되지 않는다", async () => {
    let issued = true;
    const api = createMockOrderSettingsApi({
      delayMs: 0,
      hasIssuedToday: () => issued,
    });
    await api.save({ pickupRange: { start: 300, end: 399 } });
    issued = false;
    const saved = await api.save({ autoCancelMinutes: 30 });
    expect(saved.activePickupRange).toEqual({ start: 900, end: 999 });
    expect(saved.pickupRange).toEqual({ start: 300, end: 399 });
  });

  it("보낸 칸만 바꾸고 저장 뒤 전체 값을 돌려준다", async () => {
    const api = createMockOrderSettingsApi({ delayMs: 0 });
    await api.save({ autoCancelMinutes: 30 });
    await expect(api.save({ arrivalMinMinutes: 10 })).resolves.toStrictEqual({
      autoCancelMinutes: 30,
      arrivalMinMinutes: 10,
      pickupRange: { start: 900, end: 999 },
      activePickupRange: { start: 900, end: 999 },
      pickupRangeStartsOn: null,
    });
  });

  it("규칙에 어긋난 번호대는 저장을 거절하고 값을 바꾸지 않는다 (실서버 거절 흉내)", async () => {
    const api = createMockOrderSettingsApi({ delayMs: 0 });
    await expect(
      api.save({ ...api.current(), pickupRange: { start: 300, end: 350 } }),
    ).rejects.toThrow();
    expect(api.current().pickupRange).toEqual({ start: 900, end: 999 });
  });
});
