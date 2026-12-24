// 주문설정 실제 API 구현: 요청 본문 · 칸 이름 바꾸기 · 응답 검사 (SPEC-settings-order 4 · 14장).
import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./api-client";
import { ServerError } from "./auth";
import { InvalidResponseError } from "./order-settings";
import { createHttpOrderSettingsApi } from "./order-settings-http";

const PATH = "/pickup/pos/order-settings";
const BODY = {
  autoCancelMinutes: 20,
  minPickupMinutes: 10,
  pickupNumberRange: { start: 900, end: 999 },
  nextPickupNumberRange: { start: 300, end: 399, startsOn: "2026-12-25" },
  updatedAt: "2026-12-24T10:00:00+09:00",
};

function setup(body: unknown = BODY, status = 200) {
  const request = vi.fn<ApiClient["request"]>(async () => ({
    status,
    body: typeof body === "string" ? body : JSON.stringify(body),
    date: null,
  }));
  const api = createHttpOrderSettingsApi({
    request,
  } as unknown as ApiClient);
  return { api, request };
}

describe("주문설정 실제 API", () => {
  it("읽기: 칸 이름을 화면 쪽으로 바꾸고, 다음 번호대가 있으면 저장된 번호대로 본다", async () => {
    const { api, request } = setup();
    await expect(api.load()).resolves.toStrictEqual({
      autoCancelMinutes: 20,
      arrivalMinMinutes: 10,
      pickupRange: { start: 300, end: 399 },
      activePickupRange: { start: 900, end: 999 },
      pickupRangeStartsOn: "2026-12-25",
    });
    expect(request).toHaveBeenCalledWith({ method: "GET", path: PATH });
  });

  it("읽기: 다음 번호대가 null이면 오늘 번호대가 저장된 번호대다", async () => {
    const { api } = setup({ ...BODY, nextPickupNumberRange: null });
    const loaded = await api.load();
    expect(loaded.pickupRange).toEqual({ start: 900, end: 999 });
    expect(loaded.activePickupRange).toEqual({ start: 900, end: 999 });
    expect(loaded.pickupRangeStartsOn).toBeNull();
  });

  it.each([
    [{ autoCancelMinutes: 5 }, { autoCancelMinutes: 5 }],
    [{ arrivalMinMinutes: 30 }, { minPickupMinutes: 30 }],
    [
      { pickupRange: { start: 100, end: 199 } },
      { pickupNumberRange: { start: 100, end: 199 } },
    ],
  ] as const)("저장 %j 는 %j 만 보낸다", async (changes, sent) => {
    const { api, request } = setup();
    await expect(api.save(changes)).resolves.toMatchObject({
      arrivalMinMinutes: 10,
      pickupRange: { start: 300, end: 399 },
    });
    expect(request.mock.calls[0][0]).toStrictEqual({
      method: "PATCH",
      path: PATH,
      body: sent,
    });
  });

  // undefined 칸은 JSON에서 빠진다.
  const withoutNext = { ...BODY, nextPickupNumberRange: undefined };
  it.each([
    ["JSON이 아님", "<html>"],
    ["null", "null"],
    ["빈 객체", {}],
    ["고를 수 없는 자동 취소 분", { ...BODY, autoCancelMinutes: 7 }],
    ["글자로 온 도착 분", { ...BODY, minPickupMinutes: "10" }],
    ["오늘 번호대 없음", { ...BODY, pickupNumberRange: null }],
    [
      "규칙에 어긋난 오늘 번호대",
      { ...BODY, pickupNumberRange: { start: 1, end: 2 } },
    ],
    ["다음 번호대 칸 없음", withoutNext],
    [
      "적용일 없음",
      { ...BODY, nextPickupNumberRange: { start: 300, end: 399 } },
    ],
    [
      "적용일 모양 틀림",
      {
        ...BODY,
        nextPickupNumberRange: {
          start: 300,
          end: 399,
          startsOn: "2026-12-25T00:00:00",
        },
      },
    ],
    [
      "규칙에 어긋난 다음 번호대",
      { ...BODY, nextPickupNumberRange: { start: 500, end: 100 } },
    ],
  ])("응답이 틀리면(%s) 읽기 · 저장 모두 예외다", async (_name, body) => {
    const { api } = setup(body);
    await expect(api.load()).rejects.toThrow(InvalidResponseError);
    await expect(api.save({ autoCancelMinutes: 5 })).rejects.toThrow(
      InvalidResponseError,
    );
  });

  it.each([400, 403, 500])(
    "%i 응답은 ServerError이고 서버 message는 담지 않는다",
    async (status) => {
      const { api } = setup({ message: "secret-message" }, status);
      for (const call of [api.load(), api.save({ autoCancelMinutes: 5 })]) {
        const error = await call.catch((e: unknown) => e);
        expect(error).toBeInstanceOf(ServerError);
        expect((error as Error).message).toBe(`서버 오류 (상태 ${status})`);
      }
    },
  );
});
