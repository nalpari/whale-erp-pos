import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HEARTBEAT_MS } from "../orders/order-sync";
import { subscribeHeartbeat } from "./heartbeat-ticker";

const tauri = vi.hoisted(() => ({ isTauri: vi.fn(), listen: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: tauri.isTauri }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ listen: tauri.listen }),
}));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  tauri.isTauri.mockReset();
  tauri.listen.mockReset();
});

describe("subscribeHeartbeat", () => {
  it("Tauri 밖에서는 15초마다 부르고, 풀면 멈춘다", async () => {
    const onTick = vi.fn();
    const unsubscribe = subscribeHeartbeat(onTick);
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 2);
    expect(onTick).toHaveBeenCalledTimes(2);
    unsubscribe();
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 2);
    expect(onTick).toHaveBeenCalledTimes(2);
  });

  it("Tauri에서는 Rust 알림을 듣고, 풀면 등록도 푼다", async () => {
    tauri.isTauri.mockReturnValue(true);
    const unlisten = vi.fn();
    tauri.listen.mockResolvedValue(unlisten);
    const onTick = vi.fn();
    const unsubscribe = subscribeHeartbeat(onTick);
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 2);
    expect(onTick).not.toHaveBeenCalled(); // 화면 타이머는 돌지 않는다
    expect(tauri.listen.mock.calls[0]?.[0]).toBe("heartbeat-tick");
    (tauri.listen.mock.calls[0]?.[1] as () => void)();
    expect(onTick).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it("등록이 끝나기 전에 풀면 등록되자마자 푼다", async () => {
    tauri.isTauri.mockReturnValue(true);
    const unlisten = vi.fn();
    tauri.listen.mockResolvedValue(unlisten);
    subscribeHeartbeat(vi.fn())();
    await vi.advanceTimersByTimeAsync(0);
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it("등록에 실패하면 화면 타이머로 돈다", async () => {
    tauri.isTauri.mockReturnValue(true);
    tauri.listen.mockRejectedValue(new Error("denied"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onTick = vi.fn();
    const unsubscribe = subscribeHeartbeat(onTick);
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(onTick).toHaveBeenCalledTimes(1);
    unsubscribe();
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(onTick).toHaveBeenCalledTimes(1);
  });
});

describe("subscribeHeartbeat 해제 뒤", () => {
  it("구독을 푼 뒤 등록이 실패하면 타이머를 켜지 않는다", async () => {
    tauri.isTauri.mockReturnValue(true);
    tauri.listen.mockRejectedValue(new Error("denied"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onTick = vi.fn();
    subscribeHeartbeat(onTick)();
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 2);
    expect(onTick).not.toHaveBeenCalled();
  });
});
