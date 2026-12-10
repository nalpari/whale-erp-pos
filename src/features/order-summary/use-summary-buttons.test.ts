import { act, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { PICKUP_WINDOW_MS } from "../../shared/api/orders";
import {
  OrdersContext,
  type OrdersContextValue,
} from "../../shared/orders/orders-context";
import { useSummaryButtons } from "./use-summary-buttons";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const pickedUp = (pickedUpAt: number) => ({
  status: "picked-up" as const,
  statusTimes: { preparingAt: null, readyAt: null, pickedUpAt },
});
const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

it("30분 상한에 먼저 깨어나도 남은 시간만큼 다시 걸어 기한에 막는다", () => {
  vi.useFakeTimers();
  const order = pickedUp(Date.now() + 5);
  const { result } = renderHook(() => useSummaryButtons(order));
  advance(PICKUP_WINDOW_MS);
  expect(result.current.buttons.cancel).toBe("enabled");
  advance(5);
  expect(result.current.buttons.cancel).toBe("disabled");
});

const MIN = 60_000;
/** 서버 시각과의 차이를 바꿔 가며 훅을 돌린다. */
function renderWithOffset(offset: number, pickedUpIn = 0) {
  let current = offset;
  const order = pickedUp(Date.now() + pickedUpIn);
  const view = renderHook(() => useSummaryButtons(order), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(
        OrdersContext.Provider,
        { value: { serverTimeOffset: current } as OrdersContextValue },
        children,
      ),
  });
  return {
    unmount: view.unmount,
    cancel: () => view.result.current.buttons.cancel,
    setOffset(next: number) {
      current = next;
      view.rerender();
    },
  };
}

it("서버가 PC보다 5분 앞서면 PC 기준 25분에 막는다", () => {
  vi.useFakeTimers();
  const hook = renderWithOffset(5 * MIN);
  advance(25 * MIN - 1);
  expect(hook.cancel()).toBe("enabled");
  advance(1);
  expect(hook.cancel()).toBe("disabled");
});

it("서버가 PC보다 5분 뒤처지면 PC 기준 35분에 막는다", () => {
  vi.useFakeTimers();
  const hook = renderWithOffset(-5 * MIN);
  advance(30 * MIN);
  expect(hook.cancel()).toBe("enabled");
  advance(5 * MIN - 1);
  expect(hook.cancel()).toBe("enabled");
  advance(1);
  expect(hook.cancel()).toBe("disabled");
});

it("열어 둔 채 차이가 바뀌면 버튼과 타이머를 새 기준으로 다시 계산한다", () => {
  vi.useFakeTimers();
  const hook = renderWithOffset(0);
  advance(26 * MIN);
  hook.setOffset(5 * MIN); // 서버로는 31분
  advance(0);
  expect(hook.cancel()).toBe("disabled");
  hook.setOffset(0); // 다시 26분
  expect(hook.cancel()).toBe("enabled");
  advance(4 * MIN);
  expect(hook.cancel()).toBe("disabled");
});

it("PC 시계가 1시간 뒤로 가고 차이가 +1시간이 되면(서버 시각은 그대로) 계속 눌린다", () => {
  vi.useFakeTimers();
  const hook = renderWithOffset(0);
  vi.setSystemTime(Date.now() - 60 * MIN);
  hook.setOffset(60 * MIN);
  expect(hook.cancel()).toBe("enabled");
});

it("차이가 바뀌어도 타이머는 하나이고, 화면이 닫히면 남지 않는다", () => {
  vi.useFakeTimers();
  const hook = renderWithOffset(0);
  expect(vi.getTimerCount()).toBe(1);
  hook.setOffset(5 * MIN);
  expect(vi.getTimerCount()).toBe(1);
  hook.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

// 서버 시각이 없으면 PC 시계를 믿는 수밖에 없어, 시계가 바뀌어도 따라가게 1분마다 다시 본다.
it("서버 시각이 없는 동안은 PC 시계가 앞뒤로 바뀌어도 1분 안에 다시 판단한다", () => {
  vi.useFakeTimers();
  const hook = renderWithOffset(0);
  vi.setSystemTime(Date.now() + 31 * MIN);
  advance(MIN);
  expect(hook.cancel()).toBe("disabled");
  vi.setSystemTime(Date.now() - 20 * MIN);
  advance(MIN);
  expect(hook.cancel()).toBe("enabled");
});

// setTimeout은 약 24.8일을 넘는 대기를 바로 실행해 버려, PC 시계가 크게 뒤처지면 다시 그리기가 끝없이 돈다.
it.each([
  ["서버 시각이 있으면 30분", 5 * MIN, PICKUP_WINDOW_MS],
  ["PC 시계를 쓰면 1분", 0, MIN],
])(
  "기한이 한참 뒤여도 타이머 대기는 %s를 넘지 않고 다시 건다",
  (_n, offset, longest) => {
    vi.useFakeTimers();
    const timer = vi.spyOn(globalThis, "setTimeout");
    const hook = renderWithOffset(offset, 30 * 86_400_000);
    expect(timer).toHaveBeenLastCalledWith(expect.any(Function), longest);
    timer.mockClear();
    advance(longest);
    expect(hook.cancel()).toBe("enabled");
    expect(timer).toHaveBeenCalledWith(expect.any(Function), longest);
  },
);
