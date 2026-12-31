// 연결 신호를 보낼 때를 알려 준다. Tauri에서는 Rust가 15초를 잰다 (src-tauri/src/heartbeat.rs):
// 화면의 타이머는 숨은 창에서 1분에 한 번까지 늦어질 수 있다. 브라우저 · 테스트에서는 setInterval이다.
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { errorSummary } from "../error-summary";
import { HEARTBEAT_MS } from "../orders/order-sync";

/** onTick을 15초마다 부른다. 반환값은 구독을 푸는 함수. */
export type SubscribeHeartbeat = (onTick: () => void) => () => void;

export const subscribeHeartbeat: SubscribeHeartbeat = (onTick) => {
  let disposed = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  let unlisten: (() => void) | undefined;
  const startTimer = () => {
    timer = setInterval(onTick, HEARTBEAT_MS);
  };
  if (!isTauri()) {
    startTimer();
  } else {
    getCurrentWebviewWindow()
      .listen("heartbeat-tick", () => onTick())
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch((error: unknown) => {
        // 등록이 안 되면 신호가 아예 안 나간다. 늦어질 수 있어도 화면 타이머로 돈다.
        console.error("[heartbeat] 알림 등록 실패", errorSummary(error));
        if (!disposed) startTimer();
      });
  }
  return () => {
    disposed = true;
    clearInterval(timer);
    unlisten?.();
  };
};
