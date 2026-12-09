// 위젯 창이 열 때 그리는 최상위. 본 창이 보낸 화면을 받아 그리고, 보일지 · 크기는 창 쪽(WidgetClient)에 맡긴다.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { logInfo } from "../../shared/log/log";
import { logMessages } from "../../shared/log/log-messages";
import { startWithRetry, WIDGET_VIEW_RETRY_LONG_MS } from "./retry";
import { WidgetScreen } from "./WidgetScreen";
import type { WidgetClient } from "./widget-host";
import { WIDGET_MARGIN, WIDGET_MIN_HEIGHT } from "./widget-position";
import { HIDDEN_VIEW, type WidgetView } from "./widget-protocol";

/** 위젯이 쓸 수 있는 높이(논리 px). 위젯은 늘 주 모니터에 있으므로 screen.availHeight(작업 영역 높이)로 대신하고 위아래 여백을 뺀다. 못 읽으면(0) 제한하지 않는다. */
function availableHeight(): number {
  const h = window.screen.availHeight;
  return h > 0 ? h - 2 * WIDGET_MARGIN : Infinity;
}

export function WidgetApp({ client }: { client: WidgetClient }) {
  const [view, setView] = useState<WidgetView>(HIDDEN_VIEW);
  const [viewFailed, setViewFailed] = useState(false);
  const [sendFailed, setSendFailed] = useState(false);
  // 연결 실패 안내의 [닫기]를 눌렀다. 안내만 닫힌다: 화면 받기 실패(viewFailed)는 보낼 화면이 없어 위젯도 숨고(회복하면 다시 뜸),
  // 보내기 실패 · 본 창 쪽 실패는 위젯이 늘 떠 있다. 닫은 안내는 같은 실패가 이어지는 동안 안 보이고, 본 창 쪽 실패가 새로 생기거나
  // 사용자가 다시 누른 동작이 또 실패하면 다시 보인다(다시 시도한 동작이 실패했다는 걸 알려야 하므로).
  const [failureClosed, setFailureClosed] = useState(false);
  const [mainFailed, setMainFailed] = useState(false);
  if (!!view.linkFailed !== mainFailed) {
    setMainFailed(!!view.linkFailed);
    if (view.linkFailed) setFailureClosed(false);
  }
  const linkFailed =
    (viewFailed || sendFailed || !!view.linkFailed) && !failureClosed;
  // 숨김 화면을 받았다는 것은 본 창과 이어져 있다는 뜻이다. 로그아웃 · 위젯 끄기 뒤 지난 전송 실패 표시 때문에 창이 남지 않게 한다.
  if (!view.visible && sendFailed) setSendFailed(false);
  // 접힘은 위젯 창만 아는 모양 상태다. 위젯이 새로 뜰 때(숨었다 다시 뜰 때 포함)는 카드가 없으면 접힌 막대, 있으면 펼쳐서 뜬다.
  // 떠 있는 동안 알림 번호(alertSeq)가 바뀌면 펼친다 (T25 3.4).
  const [collapsed, setCollapsed] = useState(false);
  const [wasVisible, setWasVisible] = useState(false);
  const [seenSeq, setSeenSeq] = useState(0);
  if (view.visible !== wasVisible) {
    setWasVisible(view.visible);
    setSeenSeq(view.alertSeq);
    setCollapsed(
      view.visible &&
        !view.autoOffCard &&
        view.cards.every((c) => c.status === "picked-up"),
    );
  } else if (view.alertSeq !== seenSeq) {
    setSeenSeq(view.alertSeq);
    setCollapsed(false);
  }
  const box = useRef<HTMLDivElement>(null);

  // 화면 받기 등록이 실패하면 다시 시도하고, 계속 실패하면 「본 화면에서 처리해 주세요」를 보인다 (A-2).
  useEffect(
    () =>
      startWithRetry(
        async () => {
          const off = await client.onView(setView);
          try {
            // 받을 준비가 된 뒤에 요청해야 본 창이 보낸 화면을 놓치지 않는다.
            await client.send({ type: "ready" });
          } catch (error) {
            off();
            throw error;
          }
          return off;
        },
        {
          onGiveUp: () => {
            void logInfo(logMessages.widgetGaveUp("view"));
            setViewFailed(true);
            setFailureClosed(false);
          },
          // 포기한 뒤에도 계속 시도한다. 성공하면 위의 복구 처리로 안내가 풀리고 위젯이 다시 뜬다 (T25).
          keepTryingMs: WIDGET_VIEW_RETRY_LONG_MS,
          onRecovered: () => {
            setViewFailed(false);
            setFailureClosed(false);
          },
        },
      ),
    [client],
  );

  // 보이는 모양이 바뀌면 높이를 다시 재서 창 크기를 맞춘다 (높이는 카드에 맞춤, 3.1).
  // 목록은 창 안에서 스크롤되므로 창에 갇힌 높이가 아닌 목록 전체 높이(scrollHeight)로 재고, 화면 높이에서 멈춘다.
  useLayoutEffect(() => {
    const el = box.current;
    let height = el?.offsetHeight ?? 0;
    const root = el?.firstElementChild;
    const list = root?.querySelector<HTMLElement>("[data-widget-list]");
    if (root && list) {
      // 머리 · 고정 안내는 각자 높이, 목록은 내용 전체 높이(scrollHeight)를 더한다. 박스 높이(offsetHeight)는 지금 창 높이에 묶여
      // (예: 120px 막대에서 자동 OFF로 펼칠 때) 안내 높이가 빠지므로 쓰지 않는다.
      const natural = Array.from(root.children).reduce(
        (sum, c) =>
          sum +
          (c === list ? list.scrollHeight : (c as HTMLElement).offsetHeight),
        0,
      );
      // 올림한다: 소수 높이를 내림해 창이 1px 모자라면 스크롤할 것이 없는데도 스크롤 막대가 생긴다.
      height = Math.min(
        Math.ceil(Math.max(natural, WIDGET_MIN_HEIGHT)),
        availableHeight(),
      );
    }
    // 창 호출이 실패하면 다시 시도한다. 화면이 바뀌면 이전 재시도는 멈춘다(특히 「숨김」은 끝내 전달돼야 창이 안 남는다).
    // 연결이 실패했으면 카드가 없어도 안내만 띄운다.
    return startWithRetry(
      () =>
        client.present(view.visible || linkFailed, height, view.position).then(
          () => () => {},
          (e: unknown) => {
            void logInfo(logMessages.widgetFailed("present"));
            throw e;
          },
        ),
      { onGiveUp: () => void logInfo(logMessages.widgetGaveUp("present")) },
    );
  }, [client, view, linkFailed, collapsed]);

  return (
    <div ref={box}>
      <WidgetScreen
        view={view}
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
        linkFailed={linkFailed}
        onCloseFailure={() => setFailureClosed(true)}
        onCommand={(c) => {
          return client.send(c).then(
            () => setSendFailed(false),
            () => {
              void logInfo(logMessages.widgetFailed("send"));
              setSendFailed(true);
              setFailureClosed(false);
            },
          );
        }}
      />
    </div>
  );
}
