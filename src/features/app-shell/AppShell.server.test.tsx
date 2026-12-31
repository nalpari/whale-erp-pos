// 가짜 전송 + 진짜 api-client · auth-http 로 프로그램 틀까지 잇는다 (계획 7장).
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../../shared/api/api-client";
import { SessionExpiredError } from "../../shared/api/auth";
import { createHttpAuthApi } from "../../shared/api/auth-http";
import type { ApiRequest, ApiResponse } from "../../shared/api/http";
import { createMockStoreStatusApi } from "../../shared/api/store-status";
import { withTimeout } from "../../shared/api/with-timeout";
import { createFakeLogApi } from "../../shared/log/log-api";
import {
  createFakePrinterApi,
  createMemoryPrinterSettingsStore,
} from "../../shared/printer/printer-api";
import { createMemoryTokenStore } from "../../shared/session/token-store";
import { createNoopSoundPlayer } from "../../shared/sound/sound-player";
import { createFakeWindow } from "../../test/fakes";
import { AppShell } from "./AppShell";
import { AppShellProvider } from "./AppShellContext";

const MIN = 60_000;
const EXPIRED = "로그인이 만료되었습니다. 다시 로그인해 주세요.";

const respond = (status: number, body: unknown = {}): ApiResponse => ({
  status,
  body: JSON.stringify(body),
  date: new Date().toUTCString(),
});
const tokens = (n: number) => ({
  accessToken: `access-${n}`,
  accessTokenExpiresAt: new Date(Date.now() + 15 * MIN).toISOString(),
  refreshToken: "refresh-1",
});
const after = <T,>(ms: number, value: T) =>
  new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

function setup() {
  let logins = 0;
  const server = {
    refresh: vi.fn(async () => respond(200, tokens(99))),
    logout: vi.fn(async () => respond(204)),
  };
  const transport = async ({ path }: ApiRequest) => {
    if (path.endsWith("/erp-login"))
      return respond(200, {
        accountKind: "ERP",
        store: { storeId: 1, storeCode: "ST000001", storeName: "시험 점포" },
        ...tokens(++logins),
      });
    if (path.endsWith("/refresh")) return server.refresh();
    if (path.endsWith("/logout")) return server.logout();
    return respond(200);
  };
  const apiClient = createApiClient(transport);
  const storeStatusApi = createMockStoreStatusApi({ delayMs: 0 });
  const sound = { ...createNoopSoundPlayer(), playWarning: vi.fn() };
  const fake = createFakeWindow();
  render(
    <AppShellProvider
      windowApi={fake.win}
      storeStatusApi={storeStatusApi}
      authApi={createHttpAuthApi(transport, apiClient)}
      apiClient={apiClient}
      sound={sound}
      tokenStore={createMemoryTokenStore()}
      printerApi={createFakePrinterApi()}
      printerSettingsStore={createMemoryPrinterSettingsStore()}
      logApi={createFakeLogApi()}
      initialSession={null}
    >
      <AppShell />
    </AppShellProvider>,
  );
  const request = () =>
    apiClient.request({ method: "GET", path: "/pickup/pos/x" });
  return { server, storeStatusApi, sound, fake, request };
}

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

async function login() {
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  type("웨일ERP 아이디 입력", "erp-id");
  type("웨일ERP 비밀번호 입력", "pw");
  type("점포코드 (예: ST000001)", "ST000001");
  fireEvent.click(screen.getByRole("button", { name: "로그인" }));
  await advance(0);
  screen.getByRole("tab", { name: "주문접수" });
}

function chooseMenu(item: string) {
  fireEvent.click(screen.getByRole("button", { name: "더보기" }));
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
  fireEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", { name: item }),
  );
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-24T09:00:00+09:00") });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("서버에 붙인 프로그램 틀", () => {
  it("늦게 끝난 로그아웃이 새 로그인의 접속을 끊지 않는다", async () => {
    const t = setup();
    await login();
    vi.setSystemTime(Date.now() + 40 * MIN);
    t.server.refresh.mockImplementationOnce(() =>
      after(8_000, respond(200, tokens(99))),
    );
    t.server.logout.mockImplementationOnce(() => after(9_000, respond(204)));

    chooseMenu("로그아웃");
    await advance(10_000);
    await login();
    await advance(10_000);

    expect(t.server.logout).toHaveBeenCalled();
    await expect(t.request()).resolves.toMatchObject({ status: 200 });
  });

  it("다시 로그인하면 옛 타이머 없이 한 번만 갱신한다", async () => {
    const t = setup();
    await login();
    chooseMenu("로그아웃");
    await advance(0);
    await login();
    await advance(12.5 * MIN);
    expect(t.server.refresh).toHaveBeenCalledTimes(1);
  });

  it("로그아웃이 시간 초과여도 로그인 화면으로 가고 토큰을 버린다", async () => {
    const t = setup();
    await login();
    t.server.logout.mockImplementationOnce(() => new Promise(() => {}));

    chooseMenu("로그아웃");
    await advance(10_000);

    screen.getByRole("button", { name: "로그인" });
    await expect(t.request()).rejects.toBeInstanceOf(SessionExpiredError);
  });

  it.each([
    ["프로그램 종료", "exit"],
    ["다시시작", "restart"],
  ] as const)(
    "%s 처리 중 만료되면 안내를 보이고 팝업은 처리 중으로 남는다",
    async (menu, action) => {
      const t = setup();
      await login();
      vi.spyOn(t.storeStatusApi, "close").mockImplementation(() =>
        withTimeout(new Promise<void>(() => {})),
      );
      vi.spyOn(console, "error").mockImplementation(() => {});
      t.server.refresh.mockResolvedValue(
        respond(401, { code: "SESSION_EXPIRED" }),
      );
      chooseMenu(menu);
      vi.setSystemTime(Date.now() + 40 * MIN);

      await act(() =>
        expect(t.request()).rejects.toBeInstanceOf(SessionExpiredError),
      );

      expect(screen.getByText(EXPIRED)).toBeInTheDocument();
      expect(t.sound.playWarning).toHaveBeenCalledTimes(1);
      const buttons = within(screen.getByRole("alertdialog")).getAllByRole(
        "button",
      );
      buttons.forEach((button) => expect(button).toBeDisabled());
      await advance(11_000);
      expect(t.fake.win[action]).toHaveBeenCalled();
    },
  );

  it("종료하면 서버 로그아웃 없이 접속만 멈춘다", async () => {
    const t = setup();
    await login();

    chooseMenu("프로그램 종료");
    await advance(1_000);

    expect(t.fake.win.exit).toHaveBeenCalled();
    expect(t.server.logout).not.toHaveBeenCalled();
    await advance(20 * MIN);
    expect(t.server.refresh).not.toHaveBeenCalled();
  });
});
