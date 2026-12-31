// 프로그램 틀의 화면 상태. 라이브러리 없이 useReducer로 관리한다 (스펙 11장 D).
import type { Session } from "../../shared/api/auth";
import type { AutoOffReason } from "../../shared/api/store-status";
import type { MainTabId, SettingsTabId } from "./tabs";

export type DialogKind = "stop-orders" | "restart" | "logout" | "exit";

export interface AppShellState {
  session: Session | null;
  /** 시작 시 자동 로그인을 확인하는 중인지. 이 동안 로그인 폼 대신 빈 화면을 보인다 (스펙 4장). */
  restoring: boolean;
  activeTab: MainTabId;
  settingsTab: SettingsTabId;
  /** 서버가 성공을 돌려준 주문 받기 상태. 요청 중에는 바뀌지 않는다. */
  accepting: boolean;
  togglePending: boolean;
  toggleError: boolean;
  /** [다시시작]이 실패해 토스트를 보이는 중. */
  restartError: boolean;
  /** 서버가 OFF이고 자동으로 꺼진 이유가 있어 빨간 띠를 보이는 중인지 (Q54). */
  autoOffBanner: boolean;
  /** ON이던 PC가 409를 회복하면서 주문받기가 꺼져 빨간 띠를 보이는 중인지. */
  recoveryOffBanner: boolean;
  /** 409를 회복하지 못해 연결 신호가 정지했는지. 다시시작 · 다시 로그인하면 풀린다. */
  halted: boolean;
  dialog: DialogKind | null;
  /** 로그아웃 · 다시시작 · 프로그램 종료 팝업에서 확인을 누른 뒤 처리 중인지. */
  dialogPending: boolean;
  /** "로그 확인" 화면이 탭 · 로그인 화면 대신 보이는 중인지 (개발자 추가 기능, SPEC-logging 3.1). */
  logViewerOpen: boolean;
  /** 쓰던 중 접속이 끝나 로그인 화면으로 왔는지. 로그인 화면에 안내를 보인다. */
  sessionExpired: boolean;
}

export type AppShellAction =
  | { type: "login"; session: Session }
  | { type: "restore-finished"; session: Session | null }
  | { type: "logout" }
  | { type: "session-expired" }
  /** 프로그램 종료 처리 중의 로그아웃. 종료가 끝날 때까지 팝업(처리 중)을 그대로 둔다. */
  | { type: "logout-for-shutdown" }
  /** 종료 알림을 보낸 뒤 화면 토글을 OFF로 내린다. 다시시작이 실패하면 다음 신호가 실제 값으로 맞춘다. */
  | { type: "orders-stopped" }
  | { type: "select-tab"; tab: MainTabId }
  | { type: "select-settings-tab"; tab: SettingsTabId }
  | { type: "toggle-request" }
  | {
      type: "toggle-success";
      accepting: boolean;
      reason: AutoOffReason | null;
    }
  | { type: "heartbeat-halted" }
  /** 다시시작이 실패해 새 실행을 시작했다. */
  | { type: "heartbeat-resumed" }
  | { type: "toggle-failure" }
  /** 연결 신호의 답(다른 PC · 자동 OFF)을 확인창 없이 반영한다 (T03 스펙 3.5). */
  | {
      type: "server-accepting";
      accepting: boolean;
      reason: AutoOffReason | null;
      /** 409로 새 실행 ID를 만든 뒤 처음 성공한 신호의 답인지. */
      recovered: boolean;
    }
  | { type: "dismiss-toggle-error" }
  | { type: "restart-failed" }
  | { type: "dismiss-restart-error" }
  | { type: "open-dialog"; dialog: DialogKind }
  | { type: "close-dialog" }
  | { type: "dialog-confirmed" }
  | { type: "dialog-finished" }
  | { type: "open-log-viewer" }
  | { type: "close-log-viewer" };

// 로그인할 때마다 이 값으로 되돌린다. 주문받기는 첫 연결 신호의 답 전까지 OFF로 보인다 (스펙 2.2-1, Q03).
const SIGNED_IN_DEFAULTS = {
  activeTab: "order-board",
  settingsTab: "widget",
  accepting: false,
  togglePending: false,
  toggleError: false,
  restartError: false,
  autoOffBanner: false,
  halted: false,
  recoveryOffBanner: false,
} as const satisfies Partial<AppShellState>;

export function createInitialState(session: Session | null): AppShellState {
  return {
    session,
    restoring: false,
    ...SIGNED_IN_DEFAULTS,
    dialog: null,
    dialogPending: false,
    logViewerOpen: false,
    sessionExpired: false,
  };
}

export function appShellReducer(
  state: AppShellState,
  action: AppShellAction,
): AppShellState {
  switch (action.type) {
    case "open-log-viewer":
      return { ...state, logViewerOpen: true };
    case "close-log-viewer":
      return { ...state, logViewerOpen: false };
    case "login":
      // 로그 화면을 열어 둔 채 로그인이 끝나도 점원이 [닫기]를 누르기 전에는 닫지 않는다.
      return {
        ...createInitialState(action.session),
        logViewerOpen: state.logViewerOpen,
      };
    case "restore-finished":
      // 확인 중이 아니면(이미 끝난 뒤) 늦은 결과는 버린다.
      if (!state.restoring) return state;
      if (!action.session) return { ...state, restoring: false };
      // 열려 있던 팝업(예: 확인 중 Alt+F4)은 그대로 둔다.
      return {
        ...createInitialState(action.session),
        logViewerOpen: state.logViewerOpen,
        dialog: state.dialog,
        dialogPending: state.dialogPending,
      };
    case "logout":
      return createInitialState(null);
    case "session-expired":
      return {
        ...createInitialState(null),
        sessionExpired: true,
        // 「로그 확인」도 닫혀(초기값) 만료 안내가 보인다. 로그인 화면에서 다시 열 수 있다.
        // 종료 · 다시시작 팝업은 이어 간다. 주문 중단 · 로그아웃 확인은 할 일이 없어져 닫는다.
        dialog:
          state.dialog === "exit" || state.dialog === "restart"
            ? state.dialog
            : null,
        dialogPending: state.dialogPending,
      };
    case "logout-for-shutdown":
      // 종료가 끝날 때까지 팝업(처리 중)을 남겨 둔다. dialogPending 때문에 그 사이 Alt+F4가
      // 새 팝업을 열지 못하고(open-dialog 무시), 점원도 처리 중임을 본다. 뒤 화면은 로그인 화면으로 바뀐다.
      return {
        ...createInitialState(null),
        dialog: state.dialog,
        dialogPending: state.dialogPending,
      };
    case "orders-stopped":
      return { ...state, accepting: false };
    case "select-tab":
      return { ...state, activeTab: action.tab };
    case "select-settings-tab":
      return { ...state, settingsTab: action.tab };
    case "toggle-request":
      return { ...state, togglePending: true, toggleError: false };
    // 방어 코드: 요청 중이 아닐 때(로그인 · 로그아웃으로 상태가 초기화된 뒤) 늦게 온 결과는 버린다.
    case "toggle-success":
      if (!state.togglePending) return state;
      return {
        ...state,
        togglePending: false,
        accepting: action.accepting,
        autoOffBanner: !action.accepting && action.reason !== null,
        recoveryOffBanner:
          !action.accepting &&
          action.reason === null &&
          state.recoveryOffBanner,
      };
    case "server-accepting": {
      // 로그인 전에 온 사건은 반영할 곳이 없다.
      if (!state.session) return state;
      const autoOffBanner = !action.accepting && action.reason !== null;
      // 자동 OFF 띠가 있으면 그것만 보인다. 켜지기 전까지 남는다.
      const recoveryOffBanner =
        !action.accepting &&
        !autoOffBanner &&
        (state.recoveryOffBanner || (action.recovered && state.accepting));
      // 15초마다 같은 답이 온다. 같으면 그대로 돌려줘 앱 전체를 다시 그리지 않는다.
      return state.accepting === action.accepting &&
        state.autoOffBanner === autoOffBanner &&
        state.recoveryOffBanner === recoveryOffBanner
        ? state
        : {
            ...state,
            accepting: action.accepting,
            autoOffBanner,
            recoveryOffBanner,
          };
    }
    case "heartbeat-halted":
      // 주문을 받을 수 없는 PC라 OFF로 둔다. 헤더와 위젯이 이 값을 그대로 보인다.
      return state.session
        ? {
            ...state,
            halted: true,
            accepting: false,
            recoveryOffBanner: false,
          }
        : state;
    case "heartbeat-resumed":
      return { ...state, halted: false };
    case "toggle-failure":
      if (!state.togglePending) return state;
      return { ...state, togglePending: false, toggleError: true };
    case "restart-failed":
      return { ...state, restartError: true };
    case "dismiss-restart-error":
      return { ...state, restartError: false };
    case "dismiss-toggle-error":
      return { ...state, toggleError: false };
    case "open-dialog":
      // 처리 중인 팝업이 있으면 다른 팝업으로 바꾸지 않는다 (예: 종료 처리 중 Alt+F4).
      if (state.dialogPending) return state;
      return { ...state, dialog: action.dialog };
    case "close-dialog":
      if (state.dialogPending) return state;
      return { ...state, dialog: null };
    case "dialog-confirmed":
      return { ...state, dialogPending: true };
    case "dialog-finished":
      return { ...state, dialog: null, dialogPending: false };
  }
}
