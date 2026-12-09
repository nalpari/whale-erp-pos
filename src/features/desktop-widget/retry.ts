// 위젯 ↔ 본 창 연결 · 창 호출 · 화면 보내기가 실패했을 때 다시 시도한다 (사용자 결정 A-2, 2026-11-19).
// 운영해 보고 조정할 값이라 상수로 둔다.
export const WIDGET_RETRY_MS = 3000;
/** 처음 시도가 실패한 뒤 다시 시도하는 횟수. 이만큼 실패하면 포기를 알린다 (화면 받기는 「본 화면에서 처리해 주세요」를 보인다). */
export const WIDGET_RETRY_MAX = 5;
/** 화면 받기는 포기한 뒤에도 이 간격으로 계속 다시 시도한다. 성공하면 위젯이 다시 뜬다 (T25 사용자 결정 A-1). */
export const WIDGET_VIEW_RETRY_LONG_MS = 30_000;

/**
 * attempt가 실패하면 WIDGET_RETRY_MS 뒤에 다시 한다. 성공하면 attempt가 돌려준 정리 함수를 기억해 두었다가 돌려주는 취소 함수가 부른다.
 * 계속 실패하면 onGiveUp을 한 번 부른다. keepTryingMs가 있으면 포기한 뒤에도 그 간격으로 계속 시도한다.
 * onRecovered는 한 번이라도 실패한 뒤 성공했을 때 부른다.
 * 첫 시도는 이 함수 안에서 바로(동기) 부른다. 호출한 쪽이 화면을 바꾼 직후 창 호출이 한 틱 늦어지지 않게 하려는 것이다.
 */
export function startWithRetry(
  attempt: () => Promise<() => void>,
  {
    onGiveUp,
    onRecovered,
    keepTryingMs,
  }: { onGiveUp(): void; onRecovered?(): void; keepTryingMs?: number },
): () => void {
  let cancelled = false;
  let cleanup: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  const run = () => {
    // attempt가 Promise를 돌려주기 전에 던져도 실패로 센다.
    let started: Promise<() => void>;
    try {
      started = Promise.resolve(attempt());
    } catch (error) {
      started = Promise.reject(error);
    }
    started.then(
      (stop) => {
        if (cancelled) return stop();
        cleanup = stop;
        if (failures > 0) onRecovered?.();
      },
      () => {
        if (cancelled) return;
        failures += 1;
        if (failures === WIDGET_RETRY_MAX + 1) onGiveUp();
        if (failures > WIDGET_RETRY_MAX && keepTryingMs === undefined) return;
        timer = setTimeout(
          run,
          failures > WIDGET_RETRY_MAX ? keepTryingMs : WIDGET_RETRY_MS,
        );
      },
    );
  };
  run();
  return () => {
    cancelled = true;
    clearTimeout(timer);
    cleanup?.();
  };
}
