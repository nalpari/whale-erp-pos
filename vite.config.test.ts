// @vitest-environment node
// 빌드 종류 · 서버 주소가 화면에 어떻게 넘어가는지 (계획 4장).
import { afterEach, describe, expect, it, vi } from "vitest";

const URL_OK = "https://api.example.invalid";

async function load(env: { POS_API_BASE_URL?: string; POS_BUILD?: string }) {
  vi.resetModules();
  vi.stubEnv("POS_API_BASE_URL", env.POS_API_BASE_URL);
  vi.stubEnv("POS_BUILD", env.POS_BUILD);
  const config = (await import("./vite.config")).default;
  return (command: "build" | "serve", mode = "production") =>
    config({ command, mode }).define;
}

afterEach(() => vi.unstubAllEnvs());

describe("vite.config", () => {
  it("매장용 빌드는 조건이 어긋나면 멈춘다", async () => {
    const run = await load({ POS_BUILD: "store", POS_API_BASE_URL: URL_OK });
    expect(() => run("build")).toThrow("매장용 빌드를 만들 수 없다");
  });

  it.each([
    "http://api.example.invalid",
    "http://127.0.0.1.evil.invalid",
    "http://localhost@evil.invalid",
    "ftp://api.example.invalid",
    "https://",
  ])(
    "주소 %s 는 시험용 빌드 · 개발 실행도 멈추고 주소를 찍지 않는다",
    async (url) => {
      const run = await load({ POS_API_BASE_URL: url });
      for (const [command, mode] of [
        ["build", "production"],
        ["serve", "development"],
      ] as const) {
        expect(() => run(command, mode)).toThrow("POS_API_BASE_URL");
        expect(() => run(command, mode)).not.toThrow(url);
      }
      expect(() => run("serve", "test")).not.toThrow();
    },
  );

  it.each([
    "http://127.0.0.1:18000",
    "http://localhost",
    "http://[::1]:3000/base",
    URL_OK,
  ])("주소 %s 는 된다", async (url) => {
    const run = await load({ POS_API_BASE_URL: url });
    expect(() => run("build")).not.toThrow();
    expect(() => run("serve", "development")).not.toThrow();
  });

  it("POS_BUILD 오타는 빌드를 멈춘다", async () => {
    const run = await load({ POS_BUILD: "Store" });
    expect(() => run("build")).toThrow("POS_BUILD");
  });

  it.each([undefined, "", "test"])(
    "POS_BUILD=%s 는 시험용이다",
    async (kind) => {
      const run = await load({ POS_BUILD: kind });
      expect(run("build")).toEqual({
        __POS_HAS_SERVER__: "false",
        __POS_STORE_BUILD__: "false",
      });
    },
  );

  it("주소가 있으면 서버를 쓰되 테스트는 늘 모의 서버다", async () => {
    const run = await load({ POS_API_BASE_URL: URL_OK });
    expect(run("build")).toMatchObject({ __POS_HAS_SERVER__: "true" });
    expect(run("serve", "development")).toMatchObject({
      __POS_HAS_SERVER__: "true",
    });
    expect(run("serve", "test")).toMatchObject({
      __POS_HAS_SERVER__: "false",
    });
  });

  it("셸에 POS_BUILD=store 가 남아도 개발 · 테스트는 매장용이 아니다", async () => {
    const run = await load({ POS_BUILD: "store" });
    for (const mode of ["development", "test"])
      expect(run("serve", mode)).toMatchObject({
        __POS_STORE_BUILD__: "false",
      });
  });
});
