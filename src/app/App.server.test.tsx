// App이 apiClient · sound를 프로그램 틀에 넘기는지 서버 모드로 그려 본다.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import App from "./App";

const playWarning = vi.hoisted(() => vi.fn());

vi.mock("./create-apis", async (original) => {
  const real = await original<typeof import("./create-apis")>();
  return { createApis: () => real.createApis(true) };
});
vi.mock("../shared/sound/web-audio-player", () => ({
  createWebAudioSoundPlayer: () => ({ playNewOrder: () => {}, playWarning }),
}));
vi.mock("../shared/api/http", async (original) => ({
  ...(await original<typeof import("../shared/api/http")>()),
  createTransport:
    () =>
    async ({ path }: { path: string }) => ({
      status: path.endsWith("/refresh") ? 401 : 200,
      body: JSON.stringify(
        path.endsWith("/refresh")
          ? { code: "SESSION_EXPIRED" }
          : {
              accountKind: "ERP",
              store: {
                storeId: 1,
                storeCode: "ST000001",
                storeName: "시험 점포",
              },
              accessToken: "access-1",
              accessTokenExpiresAt: new Date(
                Date.now() + 15 * 60_000,
              ).toISOString(),
              refreshToken: "refresh-1",
            },
      ),
      date: new Date().toUTCString(),
    }),
}));

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

it("서버 모드: 로그인한 접속이 만료되면 안내와 경고음이 난다", async () => {
  vi.useFakeTimers();
  render(<App />);
  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  await advance(0);
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  type("웨일ERP 아이디 입력", "erp-id");
  type("웨일ERP 비밀번호 입력", "pw");
  type("점포코드 (예: ST000001)", "ST000001");
  fireEvent.click(screen.getByRole("button", { name: "로그인" }));
  await advance(0);
  screen.getByRole("tab", { name: "주문접수" });

  await advance(13 * 60_000);

  expect(
    screen.getByText("로그인이 만료되었습니다. 다시 로그인해 주세요."),
  ).toBeInTheDocument();
  expect(playWarning).toHaveBeenCalled();
});
