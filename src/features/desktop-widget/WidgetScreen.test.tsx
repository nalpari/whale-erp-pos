import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AUTO_OFF_BANNER } from "../../shared/orders/order-texts";
import { WidgetScreen } from "./WidgetScreen";
import { WIDGET_MIN_HEIGHT } from "./widget-position";
import type { WidgetCardView, WidgetView } from "./widget-protocol";

function card(patch: Partial<WidgetCardView> = {}): WidgetCardView {
  return {
    orderId: "o1",
    pickupNumber: 12,
    status: "pending",
    paidAt: new Date(2026, 10, 19, 13, 21).getTime(),
    arrivalAt: new Date(2026, 10, 19, 13, 36).getTime(),
    items: [{ name: "아이스 아메리카노(시험)", quantity: 2 }],
    busy: false,
    ...patch,
  };
}
const view = (patch: Partial<WidgetView> = {}): WidgetView => ({
  visible: true,
  autoOffCard: false,
  cards: [card()],
  alertSeq: 0,
  accepting: true,
  ...patch,
});

function setup(
  v: WidgetView,
  collapsed = false,
  failure: { linkFailed?: boolean; onCloseFailure?(): void } = {},
) {
  const onCommand = vi.fn();
  const onCollapsedChange = vi.fn();
  render(
    <WidgetScreen
      view={v}
      {...failure}
      collapsed={collapsed}
      onCollapsedChange={onCollapsedChange}
      onCommand={onCommand}
    />,
  );
  return Object.assign(onCommand, { onCollapsedChange });
}

describe("WidgetScreen", () => {
  afterEach(() => vi.useRealTimers());

  it("도착 시각: 도착 전 「N분 뒤」, 지나면 빨간 「N분 지남」 (12장)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 19, 13, 30));
    setup(view());
    const c = screen.getByLabelText("픽업번호 12");
    expect(c).toHaveTextContent("13:36 도착 (6분 뒤)");
    vi.setSystemTime(new Date(2026, 10, 19, 13, 40));
    cleanup();
    setup(view());
    expect(screen.getByText("4분 지남")).toHaveClass("text-red-600");
  });

  it("주문서 출력에 실패한 카드에만 「미출력」 꼬리표를 보인다 (T12)", () => {
    setup(
      view({
        cards: [
          card({ orderId: "a", pickupNumber: 1, unprinted: true }),
          card({ orderId: "b", pickupNumber: 2 }),
        ],
      }),
    );
    const [first, second] = screen.getAllByRole("article");
    expect(within(first).getByText("미출력")).toBeInTheDocument();
    expect(within(second).queryByText("미출력")).toBeNull();
  });

  it("접수대기 카드는 시간 · 번호 · 메뉴와 [주문취소] [주문접수]를 보인다", () => {
    setup(
      view({
        cards: [
          card({
            note: "얼음 조금만",
            items: [
              { name: "가", quantity: 1 },
              { name: "나", quantity: 1 },
              { name: "다", quantity: 1 },
            ],
          }),
        ],
      }),
    );
    const c = screen.getByLabelText("픽업번호 12");
    expect(c).toHaveTextContent("접수대기");
    expect(c).toHaveTextContent("주문시간 13:21 | 13:36 도착");
    expect(c).toHaveTextContent("#12");
    expect(c).toHaveTextContent("얼음 조금만");
    expect(c).toHaveTextContent("+ 외 1개");
    expect(within(c).getByRole("button", { name: "주문취소" })).toBeVisible();
    expect(within(c).getByRole("button", { name: "주문접수" })).toBeVisible();
    expect(screen.getByText("새 주문 알림")).toBeVisible();
  });

  it("제조중은 [제조완료], 제조완료는 [픽업완료]만 있고 인쇄 버튼은 없다", () => {
    setup(
      view({
        cards: [
          card({ orderId: "a", pickupNumber: 1, status: "preparing" }),
          card({ orderId: "b", pickupNumber: 2, status: "ready" }),
        ],
      }),
    );
    const a = screen.getByLabelText("픽업번호 1");
    expect(
      within(a)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["×", "제조완료"]);
    const b = screen.getByLabelText("픽업번호 2");
    expect(within(b).getByRole("button", { name: "픽업완료" })).toBeVisible();
    expect(screen.queryByText(/인쇄/)).toBeNull();
  });

  it("버튼은 본 창으로 동작을 돌려보내고 카드 누름(열기)과 겹치지 않는다", () => {
    const onCommand = setup(view());
    fireEvent.click(screen.getByRole("button", { name: "주문접수" }));
    expect(onCommand).toHaveBeenLastCalledWith({
      type: "action",
      orderId: "o1",
      action: "accept",
    });
    fireEvent.click(screen.getByRole("button", { name: "주문취소" }));
    expect(onCommand).toHaveBeenLastCalledWith({
      type: "cancel",
      orderId: "o1",
    });
    expect(onCommand).toHaveBeenCalledTimes(2); // 카드 열기가 끼어들지 않았다
    fireEvent.click(screen.getByLabelText("픽업번호 12"));
    expect(onCommand).toHaveBeenLastCalledWith({ type: "open", orderId: "o1" });
  });

  it("카드 [×]. 머리에는 위젯 전체를 닫는 [×]가 없다 (T25)", () => {
    const onCommand = setup(view());
    fireEvent.click(screen.getByRole("button", { name: "이 주문 닫기" }));
    expect(onCommand).toHaveBeenLastCalledWith({
      type: "close-card",
      orderId: "o1",
    });
    expect(screen.queryByRole("button", { name: "위젯 닫기" })).toBeNull();
    expect(onCommand).toHaveBeenCalledTimes(1);
  });

  it("요청 중에는 그 카드 버튼을 막고, 실패 문구를 카드 안에 보인다", () => {
    setup(
      view({
        cards: [card({ busy: true, failure: "#12 처리하지 못했습니다." })],
      }),
    );
    expect(screen.getByRole("button", { name: "처리 중…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "주문취소" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "#12 처리하지 못했습니다.",
    );
  });

  it("카드가 많아도 전부 그리고 「+ N건」 줄은 없다. 목록만 스크롤되고 머리는 그 밖에 있다 (T25)", () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      card({ orderId: `o${i}`, pickupNumber: i + 1 }),
    );
    setup(view({ cards: many }));
    expect(screen.getAllByRole("article")).toHaveLength(12);
    expect(screen.queryByText(/건 더 있음/)).toBeNull();
    const list = document.querySelector<HTMLElement>("[data-widget-list]")!;
    expect(list).toHaveClass("overflow-y-auto", "touch-pan-y");
    expect(list).toContainElement(screen.getAllByRole("article")[0]);
    const title = screen.getByRole("heading", { name: "새 주문 알림" });
    expect(list).not.toContainElement(title);
  });

  it("[접기]를 누르면 접기를 알린다. 버튼은 44px 이상 (T25)", () => {
    const onCommand = setup(view());
    const button = screen.getByRole("button", { name: "접기" });
    expect(button).toHaveClass("min-h-11");
    fireEvent.click(button);
    expect(onCommand.onCollapsedChange).toHaveBeenCalledWith(true);
    expect(onCommand).not.toHaveBeenCalled();
  });

  it("연결 실패면 접힌 막대에도 빨간 안내가 보이고, 펼친 위젯은 「들어온 주문이 없습니다」 대신 안내만 보인다 (T25 ③ 리뷰)", () => {
    const collapsed = setup(view({ cards: [] }), true, { linkFailed: true });
    expect(screen.getByText("본 화면에서 처리해 주세요")).toHaveClass(
      "text-red-600",
    );
    expect(collapsed).not.toHaveBeenCalled();
    cleanup();
    setup(view({ cards: [] }), false, { linkFailed: true });
    expect(screen.queryByText("들어온 주문이 없습니다")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "본 화면에서 처리해 주세요",
    );
  });

  it("접힌 막대의 N에서 5초 「완료 취소」 카드는 뺀다 (T25 ③ 리뷰)", () => {
    setup(
      view({
        cards: [
          card({ orderId: "a", pickupNumber: 1 }),
          card({
            orderId: "b",
            pickupNumber: 2,
            status: "picked-up",
            undoExpiresAt: Date.now() + 5000,
          }),
        ],
      }),
      true,
    );
    expect(screen.getByText("1건")).toBeVisible();
  });

  it("위젯 머리와 접힌 막대에 주문받기 ON(초록) / OFF(빨강)를 보이기만 한다 (T25)", () => {
    setup(view({ accepting: false }));
    expect(screen.getByText("주문받기 OFF")).toHaveClass("text-red-600");
    expect(screen.queryByRole("button", { name: /주문받기/ })).toBeNull();
    cleanup();
    setup(view({ accepting: false }), true);
    expect(screen.getByText("주문받기 OFF")).toHaveClass("text-red-600");
    cleanup();
    setup(view({ accepting: true }));
    expect(screen.getByText("주문받기 ON")).toHaveClass("text-green-700");
  });

  it("접힌 막대와 0장 펼친 위젯은 같은 높이(WIDGET_MIN_HEIGHT)를 쓰고, [접기]/[펼치기]는 같은 머리 자리에 있다 (T25)", () => {
    setup(view({ cards: [] }), true);
    const expand = screen.getByRole("button", { name: "펼치기" });
    const barRoot = expand.closest("header")!.parentElement!;
    expect(barRoot.style.height).toBe(`${WIDGET_MIN_HEIGHT}px`);
    expect(expand.closest("header")).toBe(barRoot.firstElementChild);
    expect(expand).toHaveClass("min-h-11");
    cleanup();
    setup(view({ cards: [] }));
    const collapse = screen.getByRole("button", { name: "접기" });
    const openRoot = collapse.closest("header")!.parentElement!;
    expect(openRoot.style.minHeight).toBe(`${WIDGET_MIN_HEIGHT}px`);
    expect(collapse.closest("header")).toBe(openRoot.firstElementChild);
  });
  it("연결 실패 안내의 [닫기]는 펼친 위젯과 접힌 막대 모두에 있고 44px 이상이며, 막대 높이는 그대로다 (T25 ④ 봇)", () => {
    const close = vi.fn();
    setup(view(), false, { linkFailed: true, onCloseFailure: close });
    const open = screen.getByRole("button", { name: "닫기" });
    expect(open).toHaveClass("min-h-11");
    fireEvent.click(open);
    expect(close).toHaveBeenCalledTimes(1);
    cleanup();
    setup(view(), true, { linkFailed: true, onCloseFailure: close });
    const bar = screen.getByRole("button", { name: "닫기" });
    expect(bar).toHaveClass("min-h-11");
    fireEvent.click(bar);
    expect(close).toHaveBeenCalledTimes(2);
    expect(bar.closest("[role=alert]")!.parentElement!.style.height).toBe(
      `${WIDGET_MIN_HEIGHT}px`,
    );
  });

  it("연결 실패 안내와 자동 OFF 안내 카드는 스크롤 목록 밖, 머리 바로 아래에 고정된다 (T25 ④ 봇)", () => {
    setup(view({ autoOffCard: true }), false, { linkFailed: true });
    const list = document.querySelector<HTMLElement>("[data-widget-list]")!;
    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(2);
    for (const a of alerts) expect(list).not.toContainElement(a);
    expect(list).toContainElement(screen.getByLabelText("픽업번호 12"));
    const header = screen.getByRole("heading", { name: "새 주문 알림" })
      .parentElement!.parentElement!;
    expect(header.nextElementSibling).toContainElement(alerts[0]);
    expect(header.nextElementSibling).toContainElement(alerts[1]);
    expect(header.nextElementSibling).not.toBe(list);
  });

  it("카드가 0장이면 「들어온 주문이 없습니다」 한 줄을 보인다 (T25)", () => {
    setup(view({ cards: [] }));
    expect(screen.getByText("들어온 주문이 없습니다")).toBeVisible();
    expect(screen.getByRole("button", { name: "접기" })).toBeVisible();
  });

  it("접힌 막대는 「새 주문 알림 · N건」과 [펼치기]만 보인다. N은 카드 전체 수, 자동 OFF 안내는 뺀다 (T25)", () => {
    const onCommand = setup(
      view({
        autoOffCard: true,
        cards: [
          card({ orderId: "a", pickupNumber: 1 }),
          card({ orderId: "b", pickupNumber: 2, status: "preparing" }),
          card({ orderId: "c", pickupNumber: 3, status: "ready" }),
        ],
      }),
      true,
    );
    expect(screen.getByText("3건")).toBeVisible();
    expect(screen.queryByRole("article")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    // 막대의 주문받기 표시는 상태(ON/OFF) 하나만 보인다. 자동 OFF 안내 줄은 따로 없다.
    expect(screen.getByText("주문받기 ON")).toHaveClass("text-green-700");
    expect(screen.queryByText("주문받기 꺼짐")).toBeNull();
    const expand = screen.getByRole("button", { name: "펼치기" });
    expect(expand).toHaveClass("min-h-11");
    fireEvent.click(expand);
    expect(onCommand.onCollapsedChange).toHaveBeenCalledWith(false);
  });

  it("픽업완료 카드는 [완료 취소(05)]를 보이고 누르면 되돌린다", () => {
    const onCommand = setup(
      view({
        cards: [
          card({ status: "picked-up", undoExpiresAt: Date.now() + 5000 }),
        ],
      }),
    );
    const undo = screen.getByRole("button", { name: "완료 취소(05)" });
    fireEvent.click(undo);
    expect(onCommand).toHaveBeenCalledWith({
      type: "action",
      orderId: "o1",
      action: "undo-pickup",
    });
  });

  it("자동 OFF 안내 카드는 맨 위에 문구를 보이고, 누르면 본 창 · [×]는 닫기", () => {
    const onCommand = setup(view({ autoOffCard: true }));
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(AUTO_OFF_BANNER);
    fireEvent.click(alert);
    expect(onCommand).toHaveBeenLastCalledWith({ type: "auto-off-open" });
    fireEvent.click(within(alert).getByRole("button"));
    expect(onCommand).toHaveBeenLastCalledWith({ type: "auto-off-close" });
    expect(onCommand).toHaveBeenCalledTimes(2);
  });

  it("자동 OFF 카드는 주문 카드보다 위에 있다", () => {
    setup(view({ autoOffCard: true }));
    const alert = screen.getByRole("alert");
    const first = screen.getByLabelText("픽업번호 12");
    expect(
      alert.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("본 창이 알린 연결 실패(linkFailed)도 안내를 보인다", () => {
    setup(view(), false, { linkFailed: true });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "본 화면에서 처리해 주세요",
    );
  });
});
