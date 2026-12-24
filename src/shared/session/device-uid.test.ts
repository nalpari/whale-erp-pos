import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// 메모리에 들고 있는 값이 테스트끼리 섞이지 않게 모듈을 새로 읽는다.
async function load() {
  vi.resetModules();
  return (await import("./device-uid")).getDeviceUid;
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("getDeviceUid", () => {
  it("처음에 UUID를 만들고, 다시 켜도 같은 값을 쓴다", async () => {
    const first = (await load())();
    expect(first).toMatch(UUID);
    expect((await load())()).toBe(first);
  });

  it("저장된 값이 UUID 모양이 아니면 새로 만든다", async () => {
    localStorage.setItem("deviceUid", "broken");
    const uid = (await load())();
    expect(uid).toMatch(UUID);
    expect(localStorage.getItem("deviceUid")).toBe(uid);
  });

  it.each(["getItem", "setItem"] as const)(
    "%s 실패는 식별값 없이 한 줄 남긴다",
    async (method) => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error("blocked");
      });
      const uid = (await load())();
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0][1]).toEqual({
        name: "Error",
        message: "blocked",
      });
      expect(JSON.stringify(log.mock.calls)).not.toContain(uid);
    },
  );

  it("저장소가 막혀 있어도 그 실행 동안은 같은 값을 쓴다", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const get = await load();
    const uid = get();
    expect(uid).toMatch(UUID);
    expect(get()).toBe(uid);
  });
});
