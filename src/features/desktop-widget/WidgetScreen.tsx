// 위젯 창 화면 (T06 스펙 3.3 · 3.4). 본 창이 보내 준 WidgetView를 그리고, 누른 것은 onCommand로 돌려보낸다.
// 터치 우선이라 버튼은 44px 이상이다. 마우스를 올렸을 때만 보이는 것은 없다.
import { AUTO_OFF_BANNER } from "../../shared/orders/order-texts";
import {
  ACTION_BUTTONS,
  BOARD_TEXTS,
  STATUS_LABELS,
} from "../order-board/board-texts";
import { formatClock } from "../order-board/order-board-logic";
import { BUTTON_COLORS, CARD_COLORS } from "../order-board/card-colors";
import { ArrivalText } from "../order-board/OrderCard";
import { useNow } from "../order-board/use-now";
import { widgetMenu } from "./widget-logic";
import type {
  WidgetCardView,
  WidgetCommand,
  WidgetView,
} from "./widget-protocol";
import { WIDGET_MIN_HEIGHT } from "./widget-position";
import { WIDGET_TEXTS } from "./widget-texts";

interface Props {
  view: WidgetView;
  /** 작은 막대로 접힌 상태 (T25). */
  collapsed: boolean;
  onCollapsedChange(collapsed: boolean): void;
  /** 연결 실패 안내를 보일지 (위젯 쪽 받기 · 보내기 실패 + 본 창이 알린 linkFailed, 닫은 안내는 false). */
  linkFailed?: boolean;
  /** 연결 실패 안내의 [닫기] (펼친 위젯 · 접힌 막대 모두). 안내만 닫는다 (WidgetApp). */
  onCloseFailure?(): void;
  onCommand(command: WidgetCommand): void;
}

const CLOSE =
  "flex min-h-11 min-w-11 items-center justify-center rounded-lg text-2xl text-gray-500";
const BUTTON =
  "min-h-11 flex-1 rounded-lg text-lg font-bold disabled:opacity-60";

function UndoCard({
  card,
  onCommand,
}: {
  card: WidgetCardView;
  onCommand(command: WidgetCommand): void;
}) {
  const now = useNow(1000);
  const seconds = Math.max(
    0,
    Math.ceil(((card.undoExpiresAt ?? now) - now) / 1000),
  );
  return (
    <article
      data-widget-card
      aria-label={`픽업번호 ${card.pickupNumber}`}
      className="flex flex-col gap-2 rounded-xl border-2 border-gray-400 bg-gray-100 p-3"
    >
      <p className="text-lg font-bold">
        #{card.pickupNumber} {WIDGET_TEXTS.pickedUp}
      </p>
      <button
        type="button"
        disabled={card.busy}
        onClick={() =>
          onCommand({
            type: "action",
            orderId: card.orderId,
            action: "undo-pickup",
          })
        }
        className={`${BUTTON} border border-gray-400 bg-white text-gray-800`}
      >
        {BOARD_TEXTS.undoPickup(seconds)}
      </button>
      {card.failure && (
        <p role="alert" className="text-base font-bold text-red-600">
          {card.failure}
        </p>
      )}
    </article>
  );
}

function OrderCardView({
  card,
  onCommand,
}: {
  card: WidgetCardView;
  onCommand(command: WidgetCommand): void;
}) {
  if (card.status === "picked-up") {
    return <UndoCard card={card} onCommand={onCommand} />;
  }
  const status = card.status;
  const { shown, moreCount } = widgetMenu(card.items);
  const button = ACTION_BUTTONS[status];
  const open = () => onCommand({ type: "open", orderId: card.orderId });
  return (
    <article
      data-widget-card
      aria-label={`픽업번호 ${card.pickupNumber}`}
      tabIndex={0}
      onClick={open}
      onKeyDown={(e) => {
        if (
          e.target === e.currentTarget &&
          (e.key === "Enter" || e.key === " ")
        ) {
          e.preventDefault();
          open();
        }
      }}
      className={`flex flex-col gap-1 rounded-xl border-2 p-3 ${CARD_COLORS[status]}`}
    >
      <header className="flex items-center justify-between">
        <span className="text-lg font-bold">
          {STATUS_LABELS[status]}
          {card.unprinted && (
            <span className="ml-2 rounded bg-red-600 px-2 py-0.5 text-base text-white">
              {WIDGET_TEXTS.unprinted}
            </span>
          )}
        </span>
        <button
          type="button"
          aria-label={WIDGET_TEXTS.closeCard}
          onClick={(e) => {
            e.stopPropagation();
            onCommand({ type: "close-card", orderId: card.orderId });
          }}
          className={CLOSE}
        >
          ×
        </button>
      </header>
      <p className="flex justify-between text-base text-gray-700">
        <span>
          주문시간 {formatClock(card.paidAt)} | <ArrivalText order={card} />
        </span>
        <span className="text-xl font-bold text-gray-900">
          #{card.pickupNumber}
        </span>
      </p>
      {card.note && (
        <p className="truncate rounded bg-yellow-200 px-2 py-1 text-base">
          {card.note}
        </p>
      )}
      <ul className="text-lg">
        {shown.map((item, i) => (
          <li key={i} className="flex gap-1">
            <span className="truncate">{item.name}</span>
            <span className="shrink-0">× {item.quantity}</span>
          </li>
        ))}
      </ul>
      {moreCount > 0 && (
        <p className="font-bold text-gray-700">
          {WIDGET_TEXTS.moreItems(moreCount)}
        </p>
      )}
      <div className="mt-1 flex gap-2">
        {status === "pending" && (
          <button
            type="button"
            disabled={card.busy}
            onClick={(e) => {
              e.stopPropagation();
              onCommand({ type: "cancel", orderId: card.orderId });
            }}
            className={`${BUTTON} border border-gray-400 bg-white text-gray-800`}
          >
            {WIDGET_TEXTS.cancel}
          </button>
        )}
        <button
          type="button"
          disabled={card.busy}
          onClick={(e) => {
            e.stopPropagation(); // 카드 누름(본 창 요약 팝업)과 겹치지 않게 한다.
            onCommand({
              type: "action",
              orderId: card.orderId,
              action: button.action,
            });
          }}
          className={`${BUTTON} ${BUTTON_COLORS[status]}`}
        >
          {card.busy ? BOARD_TEXTS.busy : button.label}
        </button>
      </div>
      {card.failure && (
        <p role="alert" className="text-base font-bold text-red-600">
          {card.failure}
        </p>
      )}
    </article>
  );
}

/** 주문받기 ON/OFF 표시. 보이기만 하고 누를 수 없다 (T25). */
function AcceptingBadge({ accepting }: { accepting: boolean }) {
  return (
    <p
      className={`text-sm leading-5 font-bold ${accepting ? "text-green-700" : "text-red-600"}`}
    >
      {accepting ? WIDGET_TEXTS.acceptingOn : WIDGET_TEXTS.acceptingOff}
    </p>
  );
}

export function WidgetScreen({
  view,
  collapsed,
  onCollapsedChange,
  linkFailed = false,
  onCloseFailure,
  onCommand,
}: Props) {
  // 안내를 보일지는 WidgetApp이 정해 linkFailed로 넘긴다(닫은 안내는 false). view.linkFailed(본 창 쪽 실패)도 거기서 합친다.
  const failed = linkFailed;
  // 머리(제목 + 주문받기 ON/OFF + 접기/펼치기 버튼)는 접힌 막대와 펼친 위젯이 똑같이 쓴다. 버튼도 같은 자리다.
  const header = (
    <header className="flex shrink-0 items-center justify-between p-2 px-3">
      <div>
        <h1 className="text-xl font-bold">{WIDGET_TEXTS.title}</h1>
        <AcceptingBadge accepting={view.accepting} />
      </div>
      <button
        type="button"
        onClick={() => onCollapsedChange(!collapsed)}
        className={`min-h-11 rounded-lg px-3 text-lg font-bold ${collapsed ? "bg-gray-800 text-white" : "border border-gray-400 text-gray-800"}`}
      >
        {collapsed ? WIDGET_TEXTS.expand : WIDGET_TEXTS.collapse}
      </button>
    </header>
  );
  if (collapsed) {
    return (
      // 높이는 0장 펼친 위젯과 같은 WIDGET_MIN_HEIGHT로 고정한다.
      <div
        className="flex flex-col bg-white"
        style={{ height: WIDGET_MIN_HEIGHT }}
      >
        {header}
        {failed ? (
          // 44px 버튼이 들어가도 머리 64 + 44 = 108px라 막대 높이 120을 넘지 않는다.
          <div role="alert" className="flex items-center gap-2 px-3">
            <p className="flex-1 text-base leading-6 font-bold text-red-600">
              {WIDGET_TEXTS.useMainWindow}
            </p>
            {onCloseFailure && (
              <button
                type="button"
                onClick={onCloseFailure}
                className="min-h-11 rounded-lg border border-red-600 px-3 text-base font-bold text-red-600"
              >
                {WIDGET_TEXTS.closeFailure}
              </button>
            )}
          </div>
        ) : (
          <p className="px-3 text-lg leading-7 font-bold">
            {WIDGET_TEXTS.collapsed(
              view.cards.filter((c) => c.status !== "picked-up").length,
            )}
          </p>
        )}
      </div>
    );
  }
  return (
    // max-h-screen: 창 높이를 넘지 않게 해서 머리는 고정하고 목록만 스크롤시킨다. 창 높이는 WidgetApp이 화면 높이까지로 맞춘다 (T25).
    <div
      className="flex max-h-screen flex-col bg-white"
      style={{ minHeight: WIDGET_MIN_HEIGHT }}
    >
      {header}
      {/* 안내는 스크롤 목록 밖, 머리 바로 아래에 고정한다. 목록을 내려 보고 있어도 바로 보이고 보던 위치는 그대로다 (T25). */}
      {(failed || view.autoOffCard) && (
        <div
          data-widget-fixed
          className="flex shrink-0 flex-col gap-2 px-2 pb-2"
        >
          {failed && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl bg-red-600 p-3 text-base font-bold text-white"
            >
              <p className="flex-1">{WIDGET_TEXTS.useMainWindow}</p>
              {onCloseFailure && (
                <button
                  type="button"
                  onClick={onCloseFailure}
                  className="min-h-11 rounded-lg border border-white px-3"
                >
                  {WIDGET_TEXTS.closeFailure}
                </button>
              )}
            </div>
          )}
          {view.autoOffCard && (
            <div
              role="alert"
              tabIndex={0}
              onClick={() => onCommand({ type: "auto-off-open" })}
              onKeyDown={(e) => {
                if (
                  e.target === e.currentTarget &&
                  (e.key === "Enter" || e.key === " ")
                ) {
                  e.preventDefault();
                  onCommand({ type: "auto-off-open" });
                }
              }}
              className="flex items-start gap-1 rounded-xl bg-red-600 p-3 text-base font-bold text-white"
            >
              <p className="flex-1">{AUTO_OFF_BANNER}</p>
              <button
                type="button"
                aria-label={WIDGET_TEXTS.closeCard}
                onClick={(e) => {
                  e.stopPropagation();
                  onCommand({ type: "auto-off-close" });
                }}
                className="flex min-h-11 min-w-11 items-center justify-center text-2xl"
              >
                ×
              </button>
            </div>
          )}
        </div>
      )}
      <div
        data-widget-list
        className="flex min-h-0 touch-pan-y flex-col gap-2 overflow-y-auto overscroll-contain p-2 pt-0"
      >
        {view.cards.length === 0 && !failed && (
          <p className="py-2 text-center text-lg leading-7 text-gray-600">
            {WIDGET_TEXTS.empty}
          </p>
        )}
        {view.cards.map((card) => (
          <OrderCardView key={card.orderId} card={card} onCommand={onCommand} />
        ))}
      </div>
    </div>
  );
}
