import { describe, expect, it } from "vitest";
import { appShellReducer, createInitialState } from "./app-shell-state";

describe("server-accepting", () => {
  it("값과 띠가 그대로면 상태를 그대로 돌려준다", () => {
    const state = createInitialState({} as never);
    const same = appShellReducer(state, {
      type: "server-accepting",
      accepting: false,
      reason: null,
      recovered: false,
    });
    expect(same).toBe(state);
  });
});

describe("409 회복 띠가 없어지는 때", () => {
  const shown = {
    ...createInitialState({} as never),
    recoveryOffBanner: true,
  };

  it.each([
    { type: "logout" },
    { type: "session-expired" },
    { type: "login", session: {} as never },
  ] as const)("$type", (action) => {
    expect(appShellReducer(shown, action).recoveryOffBanner).toBe(false);
  });
});
