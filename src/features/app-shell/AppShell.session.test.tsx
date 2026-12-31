// 토큰 넘김 · 로그아웃 순서 · 접속 만료 (계획 7장).
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../../shared/api/api-client";
import {
  createMockAuthApi,
  MOCK_ACCOUNTS,
  type AuthApi,
  type Session,
} from "../../shared/api/auth";
import { createMockStoreStatusApi } from "../../shared/api/store-status";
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

const EXPIRED = "로그인이 만료되었습니다. 다시 로그인해 주세요.";
const SESSION: Session = {
  accountType: "store",
  store: { id: 1, code: "ST000001", name: "시험 점포" },
  accessToken: "access-1",
  accessTokenLifetimeMs: 900_000,
  refreshToken: "refresh-1",
};

function setup(
  options: {
    restore?: Session | null;
    authApi?: AuthApi;
    session?: Session | null;
  } = {},
) {
  let expire = () => {};
  const apiClient: ApiClient = {
    start: vi.fn(),
    stop: vi.fn(),
    request: vi.fn(),
    onExpired: (listener) => {
      expire = listener;
      return () => {};
    },
  };
  const authApi = options.authApi ?? createMockAuthApi({ delayMs: 0 });
  const storeStatusApi = createMockStoreStatusApi({ delayMs: 0 });
  const setAccepting = vi.spyOn(storeStatusApi, "setAcceptingOrders");
  const end = vi.spyOn(storeStatusApi, "end");
  const tokenStore = createMemoryTokenStore("saved");
  const sound = { ...createNoopSoundPlayer(), playWarning: vi.fn() };
  const fake = createFakeWindow();
  render(
    <AppShellProvider
      windowApi={fake.win}
      storeStatusApi={storeStatusApi}
      authApi={authApi}
      apiClient={apiClient}
      sound={sound}
      tokenStore={tokenStore}
      printerApi={createFakePrinterApi()}
      printerSettingsStore={createMemoryPrinterSettingsStore()}
      logApi={createFakeLogApi()}
      restoreSession={
        options.restore === undefined
          ? undefined
          : async () => options.restore ?? null
      }
      initialSession={options.session ?? null}
    >
      <AppShell />
    </AppShellProvider>,
  );
  return {
    apiClient,
    authApi,
    setAccepting,
    end,
    tokenStore,
    sound,
    fake,
    expire: () => act(() => expire()),
  };
}

const TOKENS = {
  accessToken: "access-1",
  accessTokenLifetimeMs: 900_000,
  refreshToken: "refresh-1",
};

function chooseMenu(item: string, confirm: string) {
  fireEvent.click(screen.getByRole("button", { name: "더보기" }));
  fireEvent.click(
    within(screen.getByRole("menu")).getByRole("menuitem", { name: item }),
  );
  fireEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: confirm,
    }),
  );
}

describe("토큰 넘김", () => {
  it("로그인하면 토큰을 넘긴다", async () => {
    const authApi = createMockAuthApi({ delayMs: 0 });
    vi.spyOn(authApi, "loginWithStoreCode").mockResolvedValue(SESSION);
    const t = setup({ authApi });
    const { storeCode, password } = MOCK_ACCOUNTS.store;
    fireEvent.change(screen.getByLabelText("점포코드 (예: ST000001)"), {
      target: { value: storeCode },
    });
    fireEvent.change(screen.getByLabelText("매장 프로그램 비밀번호"), {
      target: { value: password },
    });
    fireEvent.click(screen.getByRole("button", { name: "로그인" }));
    await screen.findByRole("tab", { name: "주문접수" });
    expect(t.apiClient.start).toHaveBeenCalledWith(TOKENS);
  });

  it("자동 로그인으로 되살려도 넘긴다", async () => {
    const t = setup({ restore: SESSION });
    await screen.findByRole("tab", { name: "주문접수" });
    expect(t.apiClient.start).toHaveBeenCalledWith(TOKENS);
  });
});

describe("로그아웃 순서", () => {
  it("신호 멈춤 → 로그아웃 API → 로그인 화면. 주문 중단은 보내지 않고, API가 실패해도 진행한다", async () => {
    const authApi = createMockAuthApi({ delayMs: 0 });
    const logout = vi
      .spyOn(authApi, "logout")
      .mockRejectedValue(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const t = setup({ authApi, session: SESSION });

    chooseMenu("로그아웃", "로그아웃");

    await screen.findByRole("button", { name: "로그인" });
    expect(t.end.mock.invocationCallOrder[0]).toBeLessThan(
      logout.mock.invocationCallOrder[0],
    );
    expect(t.setAccepting).not.toHaveBeenCalled();
    expect(await t.tokenStore.load()).toBeNull();
    expect(screen.queryByText(EXPIRED)).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it("프로그램 종료는 로그아웃 API를 부르지 않는다", async () => {
    const authApi = createMockAuthApi({ delayMs: 0 });
    const logout = vi.spyOn(authApi, "logout");
    const t = setup({ authApi, session: SESSION });

    chooseMenu("프로그램 종료", "프로그램 종료");

    await vi.waitFor(() => expect(t.fake.win.exit).toHaveBeenCalled());
    expect(logout).not.toHaveBeenCalled();
  });
});

describe("접속 만료", () => {
  it("로그인 화면 · 안내 · 경고음 한 번, 저장 토큰 삭제, 주문 중단은 보내지 않는다", async () => {
    const t = setup({ session: SESSION });

    t.expire();

    expect(screen.getByRole("alert")).toHaveTextContent(EXPIRED);
    expect(screen.getByRole("button", { name: "로그인" })).toBeInTheDocument();
    expect(t.sound.playWarning).toHaveBeenCalledTimes(1);
    expect(t.setAccepting).not.toHaveBeenCalled();
    expect(t.end).toHaveBeenCalled();
    await vi.waitFor(async () => expect(await t.tokenStore.load()).toBeNull());
  });

  it("「로그 확인」을 열어 둔 채 만료되면 닫아 안내를 보이고, 다시 열 수 있다", () => {
    const t = setup({ session: SESSION });
    const openLog = () => {
      fireEvent.click(screen.getByRole("button", { name: "더보기" }));
      fireEvent.click(screen.getByRole("menuitem", { name: "로그 확인" }));
    };
    openLog();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    t.expire();

    expect(screen.getByRole("alert")).toHaveTextContent(EXPIRED);
    openLog();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("로그아웃 팝업을 열어만 두고 만료되면 팝업을 닫고 안내를 보인다", () => {
    const t = setup({ session: SESSION });
    fireEvent.click(screen.getByRole("button", { name: "더보기" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "로그아웃" }));
    screen.getByRole("alertdialog");

    t.expire();

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(EXPIRED);
  });

  it("로그아웃 처리 중의 만료는 조용히 넘긴다", async () => {
    const t = setup({ session: SESSION });

    chooseMenu("로그아웃", "로그아웃");
    t.expire();

    await screen.findByRole("button", { name: "로그인" });
    expect(t.sound.playWarning).not.toHaveBeenCalled();
    expect(screen.queryByText(EXPIRED)).not.toBeInTheDocument();
  });

  it("종료 처리 중 만료돼도 종료가 이어진다", async () => {
    const t = setup({ session: SESSION });

    chooseMenu("프로그램 종료", "프로그램 종료");
    t.expire();

    await vi.waitFor(() => expect(t.fake.win.exit).toHaveBeenCalled());
  });
});

describe("시험용 띠", () => {
  it("매장용 빌드가 아니면 맨 위에 늘 보인다", () => {
    setup();
    expect(
      screen.getByText("시험용 — 실제 주문을 받지 않습니다"),
    ).toBeInTheDocument();
  });
});

describe("점포번호 탭", () => {
  it("점포번호 로그인이 없으면 탭을 숨기고 웨일ERP 탭으로 연다", () => {
    const mock = createMockAuthApi({ delayMs: 0 });
    setup({
      authApi: {
        loginWithMaster: mock.loginWithMaster,
        resume: mock.resume,
        logout: mock.logout,
      },
    });

    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "웨일ERP 계정으로 로그인",
    ]);
    expect(screen.getByLabelText("웨일ERP 아이디 입력")).toBeInTheDocument();
  });
});
