import { describe, expect, it, vi } from "vitest";

vi.mock("../shared/api/store-info", async (original) => {
  const real = await original<typeof import("../shared/api/store-info")>();
  return {
    ...real,
    createMockStoreInfoApi: vi.fn(real.createMockStoreInfoApi),
  };
});
vi.mock("../shared/api/order-feed", async (original) => {
  const real = await original<typeof import("../shared/api/order-feed")>();
  return { ...real, createMockOrderFeed: vi.fn(real.createMockOrderFeed) };
});
vi.mock("../shared/api/soldout", async (original) => {
  const real = await original<typeof import("../shared/api/soldout")>();
  return { ...real, createMockSoldOutApi: vi.fn(real.createMockSoldOutApi) };
});

import { createMockOrderFeed } from "../shared/api/order-feed";
import { createMockSoldOutApi } from "../shared/api/soldout";
import { createMockStoreInfoApi } from "../shared/api/store-info";
import { createApis } from "./create-apis";
import { MOCKED_FEATURES, storeBuildProblems } from "./mocked-features";

describe("createApis", () => {
  it("서버 주소가 없으면 모두 모의 서버다", () => {
    const apis = createApis(false);
    expect(apis.apiClient).toBeUndefined();
    expect(apis.authApi.loginWithStoreCode).toBeDefined();
  });

  it("주소가 있으면 로그인 · 주문설정 · 주문받기만 실제이고, 모의로 남은 것이 목록과 같다", () => {
    vi.mocked(createMockStoreInfoApi).mockClear();
    vi.mocked(createMockSoldOutApi).mockClear();
    vi.mocked(createMockOrderFeed).mockClear();
    const apis = createApis(true);
    expect(apis.apiClient).toBeDefined();

    const mocked = {
      "order-settings": apis.orderSettingsApi === apis.backend.orderSettingsApi,
      "store-status": apis.storeStatusApi === apis.backend.storeStatusApi,
      "order-history": apis.historyApi === apis.backend.historyApi,
      soldout:
        apis.soldoutApi ===
        vi.mocked(createMockSoldOutApi).mock.results[0]?.value,
      "store-info":
        apis.storeInfoApi ===
        vi.mocked(createMockStoreInfoApi).mock.results[0]?.value,
      // API가 없어 탭을 숨긴다.
      "store-number-login": !apis.authApi.loginWithStoreCode,
      "order-feed":
        apis.orderApi === apis.backend.api ||
        apis.orderFeed ===
          vi.mocked(createMockOrderFeed).mock.results[0]?.value,
    };
    expect(
      Object.entries(mocked)
        .filter(([, isMocked]) => isMocked)
        .map(([name]) => name),
    ).toEqual([...MOCKED_FEATURES]);
  });
});

describe("매장용 빌드 검사 (계획 4.3)", () => {
  const URL_OK = "https://api.example.invalid";

  it.each([
    [["soldout"], URL_OK, /모의/],
    [[], "", /주소/],
    [[], "http://api.example.invalid", /https/],
    [[], "not a url", /https/],
  ])("%j %s 는 거부한다", (mocked, url, reason) => {
    expect(storeBuildProblems(url, mocked).join()).toMatch(reason);
  });

  it.each([
    "https://",
    "https:///pickup",
    "https://api.example.invalid ",
    "https://api.example.invalid\n",
    "https://api.example.invalid?a=1",
    "https://api.example.invalid/x?a=1",
    "https://api.example.invalid#x",
    "https://user@api.example.invalid",
    "http://127.0.0.1:18000",
    "http://localhost",
    "HTTPS ://api.example.invalid",
  ])("Rust가 못 쓰는 주소 %j 는 거부한다", (url) => {
    expect(storeBuildProblems(url, [])).not.toEqual([]);
  });

  it.each([URL_OK, `${URL_OK}/`, `${URL_OK}:8443`, `${URL_OK}/base/path`])(
    "모의 기능이 없고 %j 면 통과한다",
    (url) => {
      expect(storeBuildProblems(url, [])).toEqual([]);
    },
  );

  it("지금은 모의 기능이 남아 있어 통과할 수 없다", () => {
    expect(storeBuildProblems(URL_OK)).not.toEqual([]);
  });
});
