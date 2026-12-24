// 주문설정 화면 (SPEC-settings-order 3 · 4 · 9 · 11장). 탭 연결은 진짜 AppShell과 모의 서버로 돌린다.
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  createMockAuthApi,
  ServerError,
  type Session,
} from "../../shared/api/auth";
import { TransportError } from "../../shared/api/http";
import {
  createMockOrderSettingsApi,
  InvalidResponseError,
  type OrderSettingsApi,
} from "../../shared/api/order-settings";
import { REQUEST_TIMEOUT_MS } from "../../shared/api/with-timeout";
import { logMessages } from "../../shared/log/log-messages";
import { OrderSettingsApiContext } from "../../shared/api/order-settings-context";
import { createMockStoreStatusApi } from "../../shared/api/store-status";
import { createFakeLogApi } from "../../shared/log/log-api";
import {
  createFakePrinterApi,
  createMemoryPrinterSettingsStore,
} from "../../shared/printer/printer-api";
import { createMemoryTokenStore } from "../../shared/session/token-store";
import { createFakeWindow } from "../../test/fakes";
import { AppShell } from "../app-shell/AppShell";
import { AppShellProvider } from "../app-shell/AppShellContext";
import { MIDNIGHT_RETRY_MS, OrderSettingsScreen } from "./OrderSettingsScreen";
import {
  KEYPAD_TEXTS as K,
  ORDER_SETTINGS_TEXTS as T,
} from "./order-settings-texts";

vi.mock("@tauri-apps/plugin-log", () => {
  const noop = async () => {};
  return { info: noop, warn: noop, error: noop };
});

const group = (label: string) => screen.getByRole("group", { name: label });
const radio = (label: string, minutes: number) =>
  within(group(label)).getByRole("radio", { name: `${minutes}분` });

const field = (name: string) =>
  within(group(T.pickupRange.label)).getByRole("button", { name });
const saveButton = () =>
  within(group(T.pickupRange.label)).getByRole("button", {
    name: T.pickupRange.save,
  });
/** 칸을 눌러 키패드를 열고 숫자를 누른 뒤 [확인]. */
function typeRange(name: string, digits: string) {
  fireEvent.click(field(name));
  const pad = screen.getByRole("dialog", { name });
  for (const d of digits) {
    fireEvent.click(within(pad).getByRole("button", { name: d }));
  }
  fireEvent.click(within(pad).getByRole("button", { name: K.confirm }));
}

// 「내일 0시부터」를 보려면 오늘 픽업번호가 이미 나가 있어야 한다.
const ISSUED = { hasIssuedToday: () => true };

function mountShell(
  accountType: Session["accountType"],
  api: ReturnType<typeof createMockOrderSettingsApi>,
) {
  const view = render(
    <AppShellProvider
      windowApi={createFakeWindow().win}
      storeStatusApi={createMockStoreStatusApi({ delayMs: 0 })}
      authApi={createMockAuthApi({ delayMs: 0 })}
      tokenStore={createMemoryTokenStore()}
      printerApi={createFakePrinterApi()}
      printerSettingsStore={createMemoryPrinterSettingsStore()}
      logApi={createFakeLogApi()}
      initialSession={{
        accountType,
        store: { id: 1, code: "ST000001", name: "시험 점포" },
        accessToken: "t",
      }}
    >
      <OrderSettingsApiContext.Provider value={api}>
        <AppShell />
      </OrderSettingsApiContext.Provider>
    </AppShellProvider>,
  );
  fireEvent.click(screen.getByRole("tab", { name: "환경설정" }));
  fireEvent.click(screen.getByRole("tab", { name: "주문설정" }));
  return view;
}

describe("주문설정 화면", () => {
  it("두 칸 모두 5~30분 6개 선택지와 기본값(자동 취소 15분 · 도착 최소 5분)을 보인다", async () => {
    render(
      <OrderSettingsScreen
        onSavingChange={() => {}}
        api={createMockOrderSettingsApi({ delayMs: 0 })}
      />,
    );
    await screen.findByText(T.title);
    for (const label of [T.autoCancel.label, T.arrivalMin.label]) {
      expect(
        within(group(label))
          .getAllByRole("radio")
          .map((r) => r.closest("label")?.textContent),
      ).toEqual(["5분", "10분", "15분", "20분", "25분", "30분"]);
    }
    expect(radio(T.autoCancel.label, 15)).toBeChecked();
    expect(radio(T.arrivalMin.label, 5)).toBeChecked();
    expect(screen.getByText(T.autoCancel.note)).toBeInTheDocument();
    expect(screen.getByText(T.arrivalMin.note)).toBeInTheDocument();
  });

  it.each(["store", "master"] as const)(
    "%s 계정도 두 값을 바꿀 수 있고, 다시 열면 서버 값이 보인다",
    async (accountType) => {
      const api = createMockOrderSettingsApi({ delayMs: 0, ...ISSUED });
      const save = vi.spyOn(api, "save");
      const view = mountShell(accountType, api);
      await screen.findByText(T.title);
      fireEvent.click(radio(T.autoCancel.label, 5));
      await screen.findByText(T.saved);
      expect(save).toHaveBeenLastCalledWith({ autoCancelMinutes: 5 });
      fireEvent.click(radio(T.arrivalMin.label, 30));
      await waitFor(() =>
        expect(save).toHaveBeenLastCalledWith({ arrivalMinMinutes: 30 }),
      );
      // 저장이 끝나야 칸이 풀린다.
      await waitFor(() => expect(radio(T.autoCancel.label, 10)).toBeEnabled());
      expect(saveButton()).toBeDisabled();
      typeRange(T.pickupRange.start, "300");
      typeRange(T.pickupRange.end, "399");
      fireEvent.click(saveButton());
      await screen.findByText(T.pickupRange.pending({ start: 300, end: 399 }));
      expect(api.current()).toMatchObject({
        autoCancelMinutes: 5,
        arrivalMinMinutes: 30,
        pickupRange: { start: 300, end: 399 },
        activePickupRange: { start: 900, end: 999 },
      });
      view.unmount();

      mountShell(accountType, api);
      await waitFor(() => expect(radio(T.autoCancel.label, 5)).toBeChecked());
      expect(radio(T.arrivalMin.label, 30)).toBeChecked();
      expect(field(T.pickupRange.start)).toHaveTextContent("300");
      expect(field(T.pickupRange.end)).toHaveTextContent("399");
      expect(
        screen.getByText(T.pickupRange.pending({ start: 300, end: 399 })),
      ).toBeInTheDocument();
    },
  );

  it("저장에 실패하면 마지막으로 저장된 값으로 되돌리고 안내를 띄운다", async () => {
    let failSave = true;
    const api = createMockOrderSettingsApi({
      delayMs: 0,
      shouldFail: (kind) => kind === "save" && failSave,
    });
    render(<OrderSettingsScreen onSavingChange={() => {}} api={api} />);
    await screen.findByText(T.title);
    fireEvent.click(radio(T.autoCancel.label, 30));
    expect(radio(T.autoCancel.label, 30)).toBeChecked();
    expect(await screen.findByText(T.saveFailed)).toBeInTheDocument();
    expect(radio(T.autoCancel.label, 15)).toBeChecked();
    expect(screen.queryByText(T.saved)).toBeNull();

    // 한 번 저장에 성공한 뒤 실패하면 처음 값이 아니라 성공한 값으로 돌아간다.
    failSave = false;
    fireEvent.click(radio(T.autoCancel.label, 5));
    await screen.findByText(T.saved);
    failSave = true;
    fireEvent.click(radio(T.autoCancel.label, 25));
    await screen.findByText(T.saveFailed);
    expect(radio(T.autoCancel.label, 5)).toBeChecked();
  });

  it("저장이 끝나기 전에는 선택지를 막아 한 번에 하나만 보낸다", async () => {
    const api = createMockOrderSettingsApi({ delayMs: 50 });
    const save = vi.spyOn(api, "save");
    render(<OrderSettingsScreen onSavingChange={() => {}} api={api} />);
    await screen.findByText(T.title, {}, { timeout: 1000 });
    fireEvent.click(radio(T.autoCancel.label, 30));
    expect(radio(T.autoCancel.label, 10)).toBeDisabled();
    expect(radio(T.arrivalMin.label, 10)).toBeDisabled();
    fireEvent.click(radio(T.autoCancel.label, 10));
    expect(save).toHaveBeenCalledTimes(1);
    await screen.findByText(T.saved);
    expect(radio(T.autoCancel.label, 10)).toBeEnabled();
  });

  it("저장이 가는 중에는 메인 탭 · 하위 탭으로 옮기지 않는다", async () => {
    const api = createMockOrderSettingsApi({ delayMs: 50 });
    mountShell("store", api);
    await screen.findByText(T.title, {}, { timeout: 1000 });
    fireEvent.click(radio(T.autoCancel.label, 30));
    fireEvent.click(screen.getByRole("tab", { name: "위젯설정" }));
    fireEvent.click(screen.getByRole("tab", { name: "주문내역" }));
    expect(screen.getByRole("tab", { name: "주문설정" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await screen.findByText(T.saved);
    // 탭 막기는 부모(MainContent)가 화면의 저장 상태를 효과로 받아 풀므로, 풀릴 때까지 다시 누르며 기다린다.
    await waitFor(() => {
      fireEvent.click(screen.getByRole("tab", { name: "위젯설정" }));
      expect(screen.getByRole("tab", { name: "위젯설정" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });
  });

  describe("저장이 시간 초과로 끝나면 (13장 F)", () => {
    // 서버 응답이 오지 않는 저장. stored가 있으면 서버에는 반영된 것으로 본다.
    function timeoutApi(failReload: () => boolean, storeOnServer: boolean) {
      const server = createMockOrderSettingsApi({
        ...ISSUED,
        delayMs: 0,
        shouldFail: (kind) => kind === "load" && failReload(),
      });
      const api: OrderSettingsApi = {
        load: () => server.load(),
        save: (settings) => {
          if (storeOnServer) void server.save(settings);
          return new Promise<never>(() => {});
        },
      };
      return api;
    }
    async function tick(ms: number) {
      await act(() => vi.advanceTimersByTimeAsync(ms));
    }

    it("서버에 저장됐으면 안내 뒤 다시 읽어 새 값을 남긴다", async () => {
      vi.useFakeTimers();
      try {
        const api = timeoutApi(() => false, true);
        const load = vi.spyOn(api, "load");
        render(<OrderSettingsScreen onSavingChange={() => {}} api={api} />);
        await tick(0);
        fireEvent.click(radio(T.autoCancel.label, 5));
        await tick(REQUEST_TIMEOUT_MS);
        expect(screen.getByText(T.saveFailed)).toBeInTheDocument();
        // 다시 읽기는 시간 초과 뒤에 시작돼 모의 응답 타이머가 한 번 더 돈다.
        await tick(10);
        expect(load).toHaveBeenCalledTimes(2);
        expect(radio(T.autoCancel.label, 5)).toBeChecked();
        expect(radio(T.autoCancel.label, 10)).toBeEnabled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("번호대 저장도 서버에 저장됐으면 다시 읽어 새 번호대를 보인다", async () => {
      vi.useFakeTimers();
      try {
        const api = timeoutApi(() => false, true);
        const load = vi.spyOn(api, "load");
        render(<OrderSettingsScreen onSavingChange={() => {}} api={api} />);
        await tick(0);
        typeRange(T.pickupRange.start, "300");
        typeRange(T.pickupRange.end, "399");
        fireEvent.click(saveButton());
        await tick(REQUEST_TIMEOUT_MS);
        expect(screen.getByText(T.saveFailed)).toBeInTheDocument();
        await tick(10);
        expect(load).toHaveBeenCalledTimes(2);
        expect(field(T.pickupRange.start)).toHaveTextContent("300");
        expect(
          screen.getByText(T.pickupRange.pending({ start: 300, end: 399 })),
        ).toBeInTheDocument();
        expect(saveButton()).toBeDisabled(); // 서버 값과 같아져 다시 누를 것이 없다
      } finally {
        vi.useRealTimers();
      }
    });

    it.each([
      ["서버에 저장되지 않았으면(다시 읽은 서버 값 900 ~ 999)", false],
      ["다시 읽기도 실패하면(마지막 저장값 900 ~ 999)", true],
    ])(
      "번호대 저장이 시간 초과로 끝나고 %s 넣던 300 ~ 399는 남고 [저장]이 다시 눌린다 (사용자 결정 A-2)",
      async (_, failReload) => {
        vi.useFakeTimers();
        try {
          let reloadFails = false;
          const api = timeoutApi(() => reloadFails, false);
          const load = vi.spyOn(api, "load");
          render(<OrderSettingsScreen onSavingChange={() => {}} api={api} />);
          await tick(0);
          reloadFails = failReload;
          typeRange(T.pickupRange.start, "300");
          typeRange(T.pickupRange.end, "399");
          fireEvent.click(saveButton());
          await tick(REQUEST_TIMEOUT_MS);
          expect(screen.getByText(T.saveFailed)).toBeInTheDocument();
          // 다시 읽는 동안에는 칸이 막혀 있다.
          expect(field(T.pickupRange.start)).toBeDisabled();
          await tick(10);
          expect(load).toHaveBeenCalledTimes(2);
          expect(field(T.pickupRange.start)).toHaveTextContent("300");
          expect(field(T.pickupRange.end)).toHaveTextContent("399");
          // 저장된 값은 900 ~ 999 그대로라 「내일 0시부터」 안내가 없다.
          expect(screen.queryByText(/로 바뀝니다/)).toBeNull();
          expect(field(T.pickupRange.start)).toBeEnabled();
          expect(saveButton()).toBeEnabled();
        } finally {
          vi.useRealTimers();
        }
      },
    );

    it("분 값 저장이 시간 초과여도 넣는 중인 번호대는 남는다", async () => {
      vi.useFakeTimers();
      try {
        const api = timeoutApi(() => false, false);
        render(<OrderSettingsScreen onSavingChange={() => {}} api={api} />);
        await tick(0);
        typeRange(T.pickupRange.start, "300");
        fireEvent.click(radio(T.autoCancel.label, 30));
        await tick(REQUEST_TIMEOUT_MS);
        await tick(10);
        expect(radio(T.autoCancel.label, 15)).toBeChecked();
        expect(field(T.pickupRange.start)).toHaveTextContent("300");
        expect(saveButton()).toBeEnabled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("다시 읽기도 실패하면 이전 값으로 되돌린다", async () => {
      vi.useFakeTimers();
      try {
        let failReload = false;
        const api = timeoutApi(() => failReload, false);
        const onSavingChange = vi.fn();
        render(
          <OrderSettingsScreen onSavingChange={onSavingChange} api={api} />,
        );
        await tick(0);
        failReload = true;
        fireEvent.click(radio(T.autoCancel.label, 5));
        await tick(REQUEST_TIMEOUT_MS);
        expect(screen.getByText(T.saveFailed)).toBeInTheDocument();
        // 다시 읽는 동안 선택지와 탭 이동이 계속 막혀 있다.
        expect(radio(T.autoCancel.label, 10)).toBeDisabled();
        expect(onSavingChange).toHaveBeenLastCalledWith(true);
        await tick(10);
        expect(radio(T.autoCancel.label, 15)).toBeChecked();
        expect(radio(T.autoCancel.label, 10)).toBeEnabled();
        expect(onSavingChange).toHaveBeenLastCalledWith(false);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("저장 결과와 서버 값 (2026-12-24)", () => {
    // 저장은 주어진 결과로 끝나고, 읽기는 처음엔 모의 서버 값, 그 뒤에는 server 값을 준다.
    async function mount(save: OrderSettingsApi["save"]) {
      const mock = createMockOrderSettingsApi({ delayMs: 0 });
      const server = { ...mock.current() };
      const load = vi.fn(async () => ({ ...server }));
      render(
        <OrderSettingsScreen onSavingChange={() => {}} api={{ load, save }} />,
      );
      await screen.findByText(T.title);
      return { server, load };
    }
    const otherRange = { start: 500, end: 599 };
    const response = () => ({
      ...createMockOrderSettingsApi({ delayMs: 0 }).current(),
      autoCancelMinutes: 30 as const,
      arrivalMinMinutes: 20 as const,
      pickupRange: otherRange,
    });

    it("성공하면 응답 값을 보이고 다시 읽지 않으며, 손대지 않은 번호대는 따라간다", async () => {
      const { load } = await mount(async () => response());
      fireEvent.click(radio(T.autoCancel.label, 30));
      await screen.findByText(T.saved);
      expect(load).toHaveBeenCalledTimes(1);
      expect(radio(T.autoCancel.label, 10)).toBeEnabled();
      expect(radio(T.arrivalMin.label, 20)).toBeChecked();
      expect(field(T.pickupRange.start)).toHaveTextContent("500");
      expect(field(T.pickupRange.end)).toHaveTextContent("599");
      expect(
        screen.getByText(T.pickupRange.pending(otherRange)),
      ).toBeInTheDocument();
      expect(saveButton()).toBeDisabled();
    });

    it("고치는 중인 번호대는 응답이 달라도 그대로 둔다", async () => {
      await mount(async () => response());
      typeRange(T.pickupRange.start, "100");
      fireEvent.click(radio(T.autoCancel.label, 30));
      await screen.findByText(T.saved);
      expect(field(T.pickupRange.start)).toHaveTextContent("100");
      expect(field(T.pickupRange.end)).toHaveTextContent("999");
    });

    it.each([
      ["interrupted", new TransportError("interrupted")],
      ["200인데 응답 모양이 틀림", new InvalidResponseError()],
    ])("%s 이면 다시 읽어 실제 값을 보인다", async (_name, error) => {
      const { server, load } = await mount(async () => {
        throw error;
      });
      server.autoCancelMinutes = 25;
      server.pickupRange = otherRange;
      fireEvent.click(radio(T.autoCancel.label, 5));
      await screen.findByText(T.saveFailed);
      await waitFor(() => expect(radio(T.autoCancel.label, 25)).toBeChecked());
      expect(load).toHaveBeenCalledTimes(2);
      expect(field(T.pickupRange.start)).toHaveTextContent("500");
    });

    it.each([
      ["network", new TransportError("network")],
      ["500", new ServerError(500)],
    ])("%s 이면 다시 읽지 않고 바로 되돌린다", async (_name, error) => {
      const { load } = await mount(async () => {
        throw error;
      });
      fireEvent.click(radio(T.autoCancel.label, 5));
      await screen.findByText(T.saveFailed);
      expect(radio(T.autoCancel.label, 15)).toBeChecked();
      expect(radio(T.autoCancel.label, 10)).toBeEnabled();
      expect(load).toHaveBeenCalledTimes(1);
    });
  });

  describe("0시 다시 읽기와 서버 값 (② 리뷰)", () => {
    const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    const today = { start: 900, end: 999 };
    const next = { start: 300, end: 399 };
    const pending = T.pickupRange.pending(next);

    // server를 바꾸면 다음 읽기부터 그 값이 온다.
    async function mountAt(at: Date, delayMs = 0, initial = {}) {
      vi.setSystemTime(at);
      const server = {
        autoCancelMinutes: 15 as const,
        arrivalMinMinutes: 5 as const,
        pickupRange: next,
        activePickupRange: today,
        pickupRangeStartsOn: "2026-12-10" as string | null,
        ...initial,
      };
      const load = vi.fn(
        () =>
          new Promise<typeof server>((resolve) => {
            const value = { ...server };
            setTimeout(() => resolve(value), delayMs);
          }),
      );
      // 저장 응답은 저장을 받은 때의 server 값이다. 시간 초과를 보려면 save를 바꿔 끼운다.
      const save = vi.fn(() => Promise.resolve({ ...server }));
      render(
        <OrderSettingsScreen onSavingChange={() => {}} api={{ load, save }} />,
      );
      await tick(0);
      return { server, load, save };
    }

    // PC 시계가 서버보다 빠른 상황: 저장 응답의 적용일이 PC의 오늘이다.
    const noon = new Date(2026, 11, 9, 12, 0);
    const saveRange = () => {
      typeRange(T.pickupRange.start, "100");
      fireEvent.click(saveButton());
    };
    const saveMinutes = () => fireEvent.click(radio(T.autoCancel.label, 5));

    it.each([
      ["번호대", saveRange],
      ["분 값", saveMinutes],
    ])(
      "%s 저장 응답이 오늘 것이면 30초 뒤 다시 읽어 안내를 지운다",
      async (_, act_) => {
        vi.useFakeTimers();
        try {
          const { server, load } = await mountAt(noon);
          server.pickupRangeStartsOn = "2026-12-09";
          act_();
          await tick(0);
          server.activePickupRange = next;
          server.pickupRangeStartsOn = null;
          await tick(MIDNIGHT_RETRY_MS - 10);
          expect(load).toHaveBeenCalledTimes(1);
          await tick(20);
          await tick(10);
          expect(load).toHaveBeenCalledTimes(2);
          expect(screen.queryByText(pending)).toBeNull();
        } finally {
          vi.useRealTimers();
        }
      },
    );

    it("저장 시간 초과 뒤 다시 읽은 값이 오늘 것이면 30초 뒤 또 읽는다", async () => {
      vi.useFakeTimers();
      try {
        const { server, load, save } = await mountAt(noon);
        save.mockImplementation(() => new Promise<never>(() => {}));
        server.pickupRangeStartsOn = "2026-12-09";
        saveMinutes();
        await tick(REQUEST_TIMEOUT_MS);
        await tick(10);
        expect(load).toHaveBeenCalledTimes(2);
        server.activePickupRange = next;
        server.pickupRangeStartsOn = null;
        await tick(MIDNIGHT_RETRY_MS + 10);
        await tick(10);
        expect(load).toHaveBeenCalledTimes(3);
        expect(screen.queryByText(pending)).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("저장 응답이 0시를 넘겨 오면 30초를 기다리지 않고 바로 다시 읽는다", async () => {
      vi.useFakeTimers();
      try {
        const { server, load, save } = await mountAt(
          new Date(2026, 11, 9, 23, 59, 59, 900),
        );
        // 서버는 0시 전 값(적용일 = 내일)으로 답하고, 응답은 0시 뒤에 온다.
        save.mockImplementation(() => {
          const value = { ...server };
          return new Promise((resolve) => setTimeout(resolve, 200, value));
        });
        saveMinutes();
        server.activePickupRange = next;
        server.pickupRangeStartsOn = null;
        await tick(300);
        await tick(10);
        expect(load).toHaveBeenCalledTimes(2);
        expect(screen.queryByText(pending)).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("시간 초과 뒤 다시 읽기가 0시를 넘기면 30초를 기다리지 않고 바로 또 읽는다", async () => {
      vi.useFakeTimers();
      try {
        const midnight = new Date(2026, 11, 10).getTime();
        const { server, load, save } = await mountAt(
          new Date(midnight - REQUEST_TIMEOUT_MS - 300),
          200,
        );
        await tick(200); // 첫 읽기 끝
        save.mockImplementation(() => new Promise<never>(() => {}));
        saveMinutes();
        await tick(REQUEST_TIMEOUT_MS); // 0시 100ms 전: 다시 읽기 시작
        expect(load).toHaveBeenCalledTimes(2);
        server.activePickupRange = next;
        server.pickupRangeStartsOn = null;
        await tick(300); // 0시를 넘겨 옛 값이 온다
        await tick(300);
        expect(load).toHaveBeenCalledTimes(3);
        expect(screen.queryByText(pending)).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("첫 읽기가 옛 값이라 기다리는 중에 저장 응답이 최신이면 다시 읽지 않는다", async () => {
      vi.useFakeTimers();
      try {
        const { server, load, save } = await mountAt(
          new Date(2026, 11, 10, 0, 1),
        );
        server.activePickupRange = next;
        server.pickupRangeStartsOn = null;
        saveMinutes();
        await tick(0);
        expect(save).toHaveBeenCalledTimes(1);
        for (let i = 0; i < 5; i += 1) await tick(MIDNIGHT_RETRY_MS + 10);
        expect(load).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("0시 다시 읽기가 실패해 기다리는 중에 저장 응답이 최신이면 더 읽지 않는다", async () => {
      vi.useFakeTimers();
      try {
        const { server, load, save } = await mountAt(
          new Date(2026, 11, 9, 23, 59),
        );
        load.mockImplementationOnce(() => Promise.reject(new Error("실패")));
        await tick(60_000 + 10);
        await tick(10);
        expect(load).toHaveBeenCalledTimes(2);
        server.activePickupRange = next;
        server.pickupRangeStartsOn = null;
        saveMinutes();
        await tick(0);
        expect(save).toHaveBeenCalledTimes(1);
        for (let i = 0; i < 5; i += 1) await tick(MIDNIGHT_RETRY_MS + 10);
        expect(load).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it("저장 응답이 내일 것이면 다시 읽지 않는다", async () => {
      vi.useFakeTimers();
      try {
        const { load } = await mountAt(noon);
        saveMinutes();
        for (let i = 0; i < 5; i += 1) await tick(MIDNIGHT_RETRY_MS + 10);
        expect(load).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("다시 읽기를 기다리는 중에 저장 응답도 오늘 것이면 겹쳐 읽지 않고, 10번을 다시 센다", async () => {
      vi.useFakeTimers();
      try {
        const { load, save } = await mountAt(new Date(2026, 11, 10, 0, 1));
        for (let i = 0; i < 3; i += 1) await tick(MIDNIGHT_RETRY_MS + 10);
        await tick(10); // 도는 중인 읽기를 끝내야 선택지가 눌린다
        const before = load.mock.calls.length;
        expect(before).toBeGreaterThan(1);
        saveMinutes();
        await tick(0);
        expect(save).toHaveBeenCalledTimes(1);
        for (let i = 0; i < 40; i += 1) await tick(MIDNIGHT_RETRY_MS + 10);
        expect(load).toHaveBeenCalledTimes(before + 10);
      } finally {
        vi.useRealTimers();
      }
    });

    it("서버 날짜가 아직 안 넘어갔으면 30초 뒤 다시 읽어 안내를 지운다", async () => {
      vi.useFakeTimers();
      try {
        const { server, load } = await mountAt(new Date(2026, 11, 9, 23, 59));
        await tick(60_000 + 10);
        await tick(10);
        expect(load).toHaveBeenCalledTimes(2);
        expect(screen.getByText(pending)).toBeInTheDocument();
        server.activePickupRange = next;
        server.pickupRangeStartsOn = null;
        await tick(MIDNIGHT_RETRY_MS);
        await tick(10);
        expect(load).toHaveBeenCalledTimes(3);
        expect(screen.queryByText(pending)).toBeNull();
        await tick(MIDNIGHT_RETRY_MS * 3);
        expect(load).toHaveBeenCalledTimes(3);
      } finally {
        vi.useRealTimers();
      }
    });

    it("계속 안 넘어가면 10번까지만 다시 읽고, 다음 0시에는 다시 읽는다", async () => {
      vi.useFakeTimers();
      try {
        const { load } = await mountAt(new Date(2026, 11, 9, 23, 59));
        await tick(60_000 + 10);
        for (let i = 0; i < 40; i += 1) await tick(MIDNIGHT_RETRY_MS + 10);
        expect(load).toHaveBeenCalledTimes(12); // 첫 읽기 + 0시 읽기 + 다시 10번
        await tick(24 * 60 * 60_000);
        for (let i = 0; i < 40; i += 1) await tick(MIDNIGHT_RETRY_MS + 10);
        expect(load).toHaveBeenCalledTimes(23); // 다음 0시 읽기 + 다시 10번
      } finally {
        vi.useRealTimers();
      }
    });

    it("키패드를 연 채 서버 값이 바뀌고 숫자를 안 바꾼 채 [확인]하면 새 값이 남는다", async () => {
      vi.useFakeTimers();
      try {
        const { server } = await mountAt(new Date(2026, 11, 9, 23, 59));
        fireEvent.click(field(T.pickupRange.start));
        const changed = { start: 500, end: 599 };
        server.pickupRange = changed;
        server.activePickupRange = changed;
        server.pickupRangeStartsOn = null;
        await tick(60_000 + 10);
        await tick(10);
        fireEvent.click(screen.getByRole("button", { name: K.confirm }));
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(field(T.pickupRange.start)).toHaveTextContent("500");
        expect(field(T.pickupRange.end)).toHaveTextContent("599");
        expect(saveButton()).toBeDisabled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("0시 뒤에 새로 예약된 값이면 한 번만 읽고 끝난다", async () => {
      vi.useFakeTimers();
      try {
        const { server, load } = await mountAt(new Date(2026, 11, 9, 23, 59));
        server.pickupRange = { start: 500, end: 599 };
        server.pickupRangeStartsOn = "2026-12-11";
        await tick(60_000 + 10);
        for (let i = 0; i < 5; i += 1) await tick(MIDNIGHT_RETRY_MS + 10);
        expect(load).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it("화면이 모르던 예약을 다른 PC가 했고 서버가 아직 어제면 다시 읽는다", async () => {
      vi.useFakeTimers();
      try {
        const { server, load } = await mountAt(
          new Date(2026, 11, 9, 23, 59),
          0,
          { pickupRange: today, pickupRangeStartsOn: null },
        );
        server.pickupRange = next;
        server.pickupRangeStartsOn = "2026-12-10";
        await tick(60_000 + 10);
        await tick(10);
        expect(screen.getByText(pending)).toBeInTheDocument();
        server.activePickupRange = next;
        server.pickupRangeStartsOn = null;
        await tick(MIDNIGHT_RETRY_MS);
        await tick(10);
        expect(load).toHaveBeenCalledTimes(3);
        expect(screen.queryByText(pending)).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("처음 열 때 어제 값이면 30초 뒤 다시 읽고, 안 넘어가면 10번에서 멈춘다", async () => {
      vi.useFakeTimers();
      try {
        const { load } = await mountAt(new Date(2026, 11, 10, 0, 1));
        await tick(MIDNIGHT_RETRY_MS - 10);
        expect(load).toHaveBeenCalledTimes(1);
        await tick(20);
        expect(load).toHaveBeenCalledTimes(2);
        for (let i = 0; i < 40; i += 1) await tick(MIDNIGHT_RETRY_MS + 10);
        expect(load).toHaveBeenCalledTimes(11); // 첫 읽기 + 다시 10번
      } finally {
        vi.useRealTimers();
      }
    });

    it("처음 stale 뒤 다시 읽어도 넣는 중인 칸은 남는다", async () => {
      vi.useFakeTimers();
      try {
        const { server, load } = await mountAt(new Date(2026, 11, 10, 0, 1));
        typeRange(T.pickupRange.start, "100");
        server.activePickupRange = next;
        server.pickupRangeStartsOn = null;
        await tick(MIDNIGHT_RETRY_MS + 10);
        await tick(10);
        expect(load).toHaveBeenCalledTimes(2);
        expect(screen.queryByText(pending)).toBeNull();
        expect(field(T.pickupRange.start)).toHaveTextContent("100");
      } finally {
        vi.useRealTimers();
      }
    });

    it("처음 읽은 예약이 내일 것이면 다시 읽지 않는다", async () => {
      vi.useFakeTimers();
      try {
        const { load } = await mountAt(new Date(2026, 11, 9, 12, 0));
        for (let i = 0; i < 5; i += 1) await tick(MIDNIGHT_RETRY_MS + 10);
        expect(load).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("[다시 시도]로 읽은 값이 어제 것이어도 다시 읽는다", async () => {
      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date(2026, 11, 10, 0, 1));
        const load = vi
          .fn()
          .mockRejectedValueOnce(new Error("실패"))
          .mockResolvedValue({
            autoCancelMinutes: 15,
            arrivalMinMinutes: 5,
            pickupRange: next,
            activePickupRange: today,
            pickupRangeStartsOn: "2026-12-10",
          });
        render(
          <OrderSettingsScreen
            onSavingChange={() => {}}
            api={{ load, save: vi.fn() }}
          />,
        );
        await tick(0);
        fireEvent.click(screen.getByRole("button", { name: T.retry }));
        await tick(0);
        await tick(MIDNIGHT_RETRY_MS + 10);
        expect(load).toHaveBeenCalledTimes(3);
      } finally {
        vi.useRealTimers();
      }
    });

    it("첫 읽기 도중 0시가 지나 어제 값이 오면 30초를 기다리지 않고 바로 다시 읽는다", async () => {
      vi.useFakeTimers();
      try {
        const { load } = await mountAt(
          new Date(2026, 11, 9, 23, 59, 59, 950),
          100,
        );
        await tick(60); // 0시 지남, 첫 읽기는 아직
        await tick(100); // 첫 읽기 끝
        await tick(200);
        expect(load).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it("첫 읽기 도중 0시가 지나면 읽은 뒤 한 번 더 읽는다", async () => {
      vi.useFakeTimers();
      try {
        const { server, load } = await mountAt(
          new Date(2026, 11, 9, 23, 59, 59, 950),
          100,
        );
        server.activePickupRange = next;
        server.pickupRangeStartsOn = null;
        await tick(60); // 0시 지남, 첫 읽기는 아직
        await tick(100); // 첫 읽기 끝
        await tick(200);
        expect(load).toHaveBeenCalledTimes(2);
        expect(screen.queryByText(pending)).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("키패드를 연 채 서버 값이 바뀌어도 [확인]은 열 때의 두 칸에 합친다", async () => {
      vi.useFakeTimers();
      try {
        const { server } = await mountAt(new Date(2026, 11, 9, 23, 59));
        fireEvent.click(field(T.pickupRange.start));
        const pad = screen.getByRole("dialog", { name: T.pickupRange.start });
        server.pickupRange = { start: 500, end: 599 };
        server.activePickupRange = { start: 500, end: 599 };
        server.pickupRangeStartsOn = null;
        await tick(60_000 + 10);
        await tick(10);
        expect(field(T.pickupRange.end)).toHaveTextContent("599");
        for (const d of "100")
          fireEvent.click(within(pad).getByRole("button", { name: d }));
        fireEvent.click(within(pad).getByRole("button", { name: K.confirm }));
        expect(field(T.pickupRange.start)).toHaveTextContent("100");
        expect(field(T.pickupRange.end)).toHaveTextContent("399");
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it.each([
    [new ServerError(500), 500],
    [new TransportError("interrupted"), "interrupted"],
    [new Error("x"), undefined],
  ])("실패 로그에 원인을 덧붙인다: %s", async (error, cause) => {
    const log = vi.spyOn(logMessages, "orderSettingsFailed");
    render(
      <OrderSettingsScreen
        onSavingChange={() => {}}
        api={{ load: () => Promise.reject(error), save: vi.fn() }}
      />,
    );
    await screen.findByText(T.loadFailed);
    expect(log).toHaveBeenLastCalledWith("load", false, error.name, cause);
    log.mockRestore();
  });

  it("읽기에 실패하면 안내와 [다시 시도]를 보이고, 누르면 다시 읽는다", async () => {
    let fail = true;
    const api = createMockOrderSettingsApi({
      delayMs: 0,
      shouldFail: () => fail,
    });
    render(<OrderSettingsScreen onSavingChange={() => {}} api={api} />);
    expect(await screen.findByText(T.loadFailed)).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: T.retry }));
    expect(await screen.findByText(T.title)).toBeInTheDocument();
    expect(radio(T.autoCancel.label, 15)).toBeChecked();
  });

  describe("픽업번호 번호대 (스펙 14장)", () => {
    async function mount(api = createMockOrderSettingsApi({ delayMs: 0 })) {
      render(<OrderSettingsScreen onSavingChange={() => {}} api={api} />);
      await screen.findByText(T.title);
      return api;
    }

    it("기본 900 ~ 999와 설명을 보이고, 바꾸기 전에는 [저장]이 막혀 있다", async () => {
      await mount();
      expect(field(T.pickupRange.start)).toHaveTextContent("900");
      expect(field(T.pickupRange.end)).toHaveTextContent("999");
      expect(
        screen.getByText(
          "키오스크 · 매대 주문 번호와 겹치지 않게 정합니다. 오늘 나간 픽업번호가 없으면 바로, 있으면 내일 0시부터 적용됩니다.",
        ),
      ).toBeInTheDocument();
      expect(saveButton()).toBeDisabled();
      expect(screen.queryByText(/로 바뀝니다/)).toBeNull();
    });

    it.each([
      ["0", "999", T.pickupRange.errors["out-of-range"]],
      ["999", "999", T.pickupRange.errors["start-not-less"]],
      ["300", "398", T.pickupRange.errors["too-few"]],
    ])(
      "%s ~ %s는 막고 칸 아래에 안내를 보인다",
      async (start, end, message) => {
        await mount();
        typeRange(T.pickupRange.end, end);
        typeRange(T.pickupRange.start, start);
        expect(screen.getByText(message)).toBeInTheDocument();
        expect(saveButton()).toBeDisabled();
      },
    );

    it("규칙에 맞게 바꾸면 [저장]이 눌리고, 원래 값으로 돌리면 다시 막힌다", async () => {
      await mount();
      typeRange(T.pickupRange.start, "100");
      expect(saveButton()).toBeEnabled();
      typeRange(T.pickupRange.start, "900");
      expect(saveButton()).toBeDisabled();
    });

    it("저장하면 토스트와 「내일 0시부터」 안내를 보이고, 저장이 끝나기 전에는 칸과 [저장]을 막는다", async () => {
      const api = await mount(
        createMockOrderSettingsApi({ delayMs: 50, ...ISSUED }),
      );
      const save = vi.spyOn(api, "save");
      typeRange(T.pickupRange.start, "300");
      typeRange(T.pickupRange.end, "399");
      fireEvent.click(saveButton());
      expect(field(T.pickupRange.start)).toBeDisabled();
      expect(saveButton()).toBeDisabled();
      await screen.findByText(T.saved);
      expect(save).toHaveBeenCalledTimes(1);
      expect(save).toHaveBeenLastCalledWith({
        pickupRange: { start: 300, end: 399 },
      });
      expect(
        screen.getByText(T.pickupRange.pending({ start: 300, end: 399 })),
      ).toBeInTheDocument();
      expect(saveButton()).toBeDisabled();
    });

    it("오늘 나간 번호가 없으면 저장 즉시 새 값이고 안내가 없다", async () => {
      await mount();
      typeRange(T.pickupRange.start, "300");
      typeRange(T.pickupRange.end, "399");
      fireEvent.click(saveButton());
      await screen.findByText(T.saved);
      expect(field(T.pickupRange.start)).toHaveTextContent("300");
      expect(screen.queryByText(/로 바뀝니다/)).toBeNull();
    });

    it("300 ~ 399 저장 뒤 900 ~ 999로 되돌려 저장하면 「내일 0시부터」 안내가 사라진다", async () => {
      const save = vi.spyOn(logMessages, "orderSettingsPickupRangeSaved");
      await mount(createMockOrderSettingsApi({ delayMs: 0, ...ISSUED }));
      typeRange(T.pickupRange.start, "300");
      typeRange(T.pickupRange.end, "399");
      fireEvent.click(saveButton());
      await screen.findByText(T.saved);
      expect(
        screen.getByText(T.pickupRange.pending({ start: 300, end: 399 })),
      ).toBeInTheDocument();
      expect(save).toHaveBeenLastCalledWith({ start: 300, end: 399 });
      typeRange(T.pickupRange.start, "900");
      typeRange(T.pickupRange.end, "999");
      fireEvent.click(saveButton());
      await waitFor(() => expect(screen.queryByText(/로 바뀝니다/)).toBeNull());
      expect(save).toHaveBeenLastCalledWith({ start: 900, end: 999 });
      save.mockRestore();
    });

    it("화면을 연 채 0시가 지나면 다시 읽어 「내일 0시부터」 안내를 갱신하고, 넣는 중인 칸은 그대로 둔다", async () => {
      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date(2026, 11, 9, 23, 50));
        const api = createMockOrderSettingsApi({ delayMs: 0, ...ISSUED });
        const load = vi.spyOn(api, "load");
        render(<OrderSettingsScreen onSavingChange={() => {}} api={api} />);
        const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
        await tick(0);
        typeRange(T.pickupRange.start, "300");
        typeRange(T.pickupRange.end, "399");
        fireEvent.click(saveButton());
        await tick(10);
        expect(screen.getByText(T.saved)).toBeInTheDocument();
        expect(
          screen.getByText(T.pickupRange.pending({ start: 300, end: 399 })),
        ).toBeInTheDocument();
        // 넣는 중인 값은 0시 다시 읽기에도 남는다.
        typeRange(T.pickupRange.start, "500");
        const loadsBefore = load.mock.calls.length;

        await tick(10 * 60_000); // 0시 지남
        await tick(10);
        expect(load.mock.calls.length).toBe(loadsBefore + 1);
        expect(screen.queryByText(/로 바뀝니다/)).toBeNull();
        expect(field(T.pickupRange.start)).toHaveTextContent("500");

        // 0시 뒤 900 ~ 999로 되돌려 저장하면 내일부터 다시 900 ~ 999다.
        typeRange(T.pickupRange.start, "900");
        typeRange(T.pickupRange.end, "999");
        fireEvent.click(saveButton());
        await tick(10);
        expect(
          screen.getByText(T.pickupRange.pending({ start: 900, end: 999 })),
        ).toBeInTheDocument();

        // 다음 날 0시에도 다시 읽는다(날마다).
        await tick(24 * 60 * 60_000);
        await tick(10);
        expect(screen.queryByText(/로 바뀝니다/)).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("0시 다시 읽기가 실패하면 간격마다 한 번씩 다시 읽고, 성공하면 멈춘다", async () => {
      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date(2026, 11, 9, 23, 50));
        let failLoad = false;
        const api = createMockOrderSettingsApi({
          ...ISSUED,
          delayMs: 0,
          shouldFail: (kind) => kind === "load" && failLoad,
        });
        const load = vi.spyOn(api, "load");
        render(<OrderSettingsScreen onSavingChange={() => {}} api={api} />);
        const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
        await tick(0);
        typeRange(T.pickupRange.start, "300");
        typeRange(T.pickupRange.end, "399");
        fireEvent.click(saveButton());
        await tick(10);
        const pending = T.pickupRange.pending({ start: 300, end: 399 });
        expect(screen.getByText(pending)).toBeInTheDocument();
        const before = load.mock.calls.length;

        failLoad = true;
        await tick(10 * 60_000 + 10); // 0시 지남 → 읽기 실패
        await tick(10); // 실패 처리 뒤 재시도 타이머가 걸린다(효과는 act 경계에서 돈다)
        expect(load.mock.calls.length).toBe(before + 1);
        expect(screen.getByText(pending)).toBeInTheDocument();
        await tick(MIDNIGHT_RETRY_MS - 1_000); // 간격 전에는 다시 읽지 않는다
        expect(load.mock.calls.length).toBe(before + 1);

        failLoad = false; // 연결 복구
        await tick(1_000 + 10);
        await tick(10);
        expect(load.mock.calls.length).toBe(before + 2);
        expect(screen.queryByText(pending)).toBeNull();
        await tick(MIDNIGHT_RETRY_MS * 5);
        expect(load.mock.calls.length).toBe(before + 2); // 성공 뒤 추가 요청 없음
      } finally {
        vi.useRealTimers();
      }
    });

    it("번호대 저장 응답을 기다리는 동안에는 「내일 0시부터」 안내를 띄우지 않는다", async () => {
      await mount(createMockOrderSettingsApi({ delayMs: 50, ...ISSUED }));
      typeRange(T.pickupRange.start, "300");
      typeRange(T.pickupRange.end, "399");
      fireEvent.click(saveButton());
      expect(screen.queryByText(/로 바뀝니다/)).toBeNull();
      await screen.findByText(T.saved);
      expect(
        screen.getByText(T.pickupRange.pending({ start: 300, end: 399 })),
      ).toBeInTheDocument();
    });

    it("분 값 저장이 실패해도 넣는 중인 번호대는 지우지 않는다", async () => {
      await mount(
        createMockOrderSettingsApi({
          delayMs: 0,
          shouldFail: (kind) => kind === "save",
        }),
      );
      typeRange(T.pickupRange.start, "300");
      fireEvent.click(radio(T.autoCancel.label, 30));
      await screen.findByText(T.saveFailed);
      expect(radio(T.autoCancel.label, 15)).toBeChecked();
      expect(field(T.pickupRange.start)).toHaveTextContent("300");
      expect(saveButton()).toBeEnabled();
    });

    it("저장에 실패하면 안내를 띄우고, 넣던 300 ~ 399는 남겨 [저장]을 다시 누를 수 있다 (사용자 결정 A-2)", async () => {
      await mount(
        createMockOrderSettingsApi({
          delayMs: 0,
          shouldFail: (kind) => kind === "save",
        }),
      );
      typeRange(T.pickupRange.start, "300");
      typeRange(T.pickupRange.end, "399");
      fireEvent.click(saveButton());
      await screen.findByText(T.saveFailed);
      expect(field(T.pickupRange.start)).toHaveTextContent("300");
      expect(field(T.pickupRange.end)).toHaveTextContent("399");
      expect(screen.queryByText(/로 바뀝니다/)).toBeNull();
      expect(saveButton()).toBeEnabled();
    });

    it("키패드: 지금 값을 보이고, 첫 숫자는 새로 쓰며, 4자리까지, [지우기]는 한 자리씩, 비면 [확인]을 막는다", async () => {
      await mount();
      fireEvent.click(field(T.pickupRange.start));
      const pad = screen.getByRole("dialog", { name: T.pickupRange.start });
      const display = within(pad).getByRole("status");
      const press = (name: string) =>
        fireEvent.click(within(pad).getByRole("button", { name }));
      expect(display).toHaveTextContent("900");
      for (const d of "12345") press(d);
      expect(display).toHaveTextContent("1234");
      press(K.clear);
      expect(display).toHaveTextContent("123");
      for (let i = 0; i < 3; i += 1) press(K.clear);
      expect(
        within(pad).getByRole("button", { name: K.confirm }),
      ).toBeDisabled();
      press("5");
      press("0");
      press(K.confirm);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(field(T.pickupRange.start)).toHaveTextContent("50");

      // 0 다음 숫자는 0을 덮어쓴다 (앞자리 0 없음).
      fireEvent.click(field(T.pickupRange.end));
      const pad2 = screen.getByRole("dialog", { name: T.pickupRange.end });
      for (let i = 0; i < 3; i += 1) {
        fireEvent.click(within(pad2).getByRole("button", { name: K.clear }));
      }
      fireEvent.click(within(pad2).getByRole("button", { name: "0" }));
      fireEvent.click(within(pad2).getByRole("button", { name: "5" }));
      expect(within(pad2).getByRole("status").textContent).toBe("5");
    });

    it.each([
      ["빈 칸", "지우기x3", "99"],
      ["첫 입력(지금 값 999를 덮어씀)", "", "99"],
      ["한 자리 뒤", "3", "399"],
      ["세 자리 뒤 (4자리를 넘는 자리는 버림)", "123", "1239"],
      ["네 자리 뒤", "1234", "1234"],
    ])("키패드 [99]: %s", async (_, before, expected) => {
      await mount();
      fireEvent.click(field(T.pickupRange.end));
      const pad = screen.getByRole("dialog", { name: T.pickupRange.end });
      const press = (name: string) =>
        fireEvent.click(within(pad).getByRole("button", { name }));
      if (before === "지우기x3") for (let i = 0; i < 3; i += 1) press(K.clear);
      else for (const d of before) press(d);
      press("99");
      expect(within(pad).getByRole("status").textContent).toBe(expected);
    });

    it("키패드 초점: 열면 팝업 안, Tab · Shift+Tab은 안에서만 돌고, 닫으면 연 칸으로 돌아오며, Esc는 취소다", async () => {
      await mount();
      const start = field(T.pickupRange.start);
      start.focus();
      fireEvent.click(start);
      const pad = screen.getByRole("dialog", { name: T.pickupRange.start });
      const buttons = within(pad).getAllByRole("button");
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      expect(pad).toContainElement(document.activeElement as HTMLElement);
      expect(document.activeElement).toBe(first);
      // 맨 앞에서 Shift+Tab → 맨 뒤([확인]), 맨 뒤에서 Tab → 맨 앞
      fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
      expect(document.activeElement).toBe(last);
      fireEvent.keyDown(last, { key: "Tab" });
      expect(document.activeElement).toBe(first);

      fireEvent.click(within(pad).getByRole("button", { name: "3" }));
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(start).toHaveTextContent("900");
      expect(document.activeElement).toBe(start);

      // [확인]으로 닫아도 연 칸으로 돌아온다.
      const end = field(T.pickupRange.end);
      end.focus();
      fireEvent.click(end);
      fireEvent.click(screen.getByRole("button", { name: K.confirm }));
      expect(document.activeElement).toBe(end);
    });

    it("키패드 [취소] · 바깥 누르기는 값을 바꾸지 않고 닫는다", async () => {
      await mount();
      fireEvent.click(field(T.pickupRange.start));
      let pad = screen.getByRole("dialog", { name: T.pickupRange.start });
      fireEvent.click(within(pad).getByRole("button", { name: "3" }));
      fireEvent.click(within(pad).getByRole("button", { name: K.cancel }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(field(T.pickupRange.start)).toHaveTextContent("900");

      fireEvent.click(field(T.pickupRange.start));
      pad = screen.getByRole("dialog", { name: T.pickupRange.start });
      fireEvent.click(within(pad).getByRole("button", { name: "3" }));
      const backdrop = pad.parentElement;
      if (!backdrop) throw new Error("배경 없음");
      fireEvent.click(pad); // 팝업 안을 누르면 닫히지 않는다
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      fireEvent.click(backdrop);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(field(T.pickupRange.start)).toHaveTextContent("900");
      expect(saveButton()).toBeDisabled();
    });
  });
});
