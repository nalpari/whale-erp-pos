import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  WIDGET_RETRY_MAX,
  WIDGET_RETRY_MS,
  WIDGET_VIEW_RETRY_LONG_MS,
} from "./retry";
import { WidgetApp } from "./WidgetApp";
import type { WidgetClient } from "./widget-host";
import type { WidgetView } from "./widget-protocol";

function fakeClient() {
  let push: (v: WidgetView) => void = () => {};
  const client: WidgetClient = {
    onView: vi.fn(async (h) => {
      push = h;
      return () => {};
    }),
    send: vi.fn(async () => {}),
    present: vi.fn(async () => {}),
  };
  return { client, push: (v: WidgetView) => act(() => push(v)) };
}

const card = (id: string, n: number): WidgetView["cards"][number] => ({
  orderId: id,
  pickupNumber: n,
  status: "pending",
  paidAt: Date.now(),
  arrivalAt: Date.now() + 15 * 60_000,
  items: [{ name: "시험 메뉴", quantity: 1 }],
  busy: false,
});
const shownView = (cards: WidgetView["cards"], alertSeq = 1): WidgetView => ({
  visible: true,
  autoOffCard: false,
  cards,
  alertSeq,
  accepting: true,
});

describe("WidgetApp", () => {
  it("뜨면 본 창에 ready를 보내고, 받은 화면대로 창을 띄우거나 숨긴다", async () => {
    const { client, push } = fakeClient();
    render(<WidgetApp client={client} />);
    await act(async () => {});
    expect(client.send).toHaveBeenCalledWith({ type: "ready" });
    expect(client.present).toHaveBeenLastCalledWith(
      false,
      expect.any(Number),
      undefined,
    );

    push({
      visible: true,
      autoOffCard: false,
      cards: [
        {
          orderId: "o1",
          pickupNumber: 3,
          status: "pending",
          paidAt: Date.now(),
          arrivalAt: Date.now() + 15 * 60_000,
          items: [{ name: "시험 메뉴", quantity: 1 }],
          busy: false,
        },
      ],
      alertSeq: 0,
      accepting: true,
    });
    expect(screen.getByLabelText("픽업번호 3")).toBeInTheDocument();
    expect(client.present).toHaveBeenLastCalledWith(
      true,
      expect.any(Number),
      undefined,
    );
  });

  it("본 창이 보낸 위치를 창 쪽 present에 넘긴다", async () => {
    const { client, push } = fakeClient();
    render(<WidgetApp client={client} />);
    await act(async () => {});
    push({
      visible: true,
      autoOffCard: true,
      position: "top-left",
      cards: [],
      alertSeq: 0,
      accepting: true,
    });
    expect(client.present).toHaveBeenLastCalledWith(
      true,
      expect.any(Number),
      "top-left",
    );
  });

  it("화면 받기 등록이 계속 실패하면 다시 시도하다가 안내만 띄운다", async () => {
    vi.useFakeTimers();
    try {
      const client: WidgetClient = {
        onView: vi.fn(async () => {
          throw new Error("listen 실패");
        }),
        send: vi.fn(async () => {}),
        present: vi.fn(async () => {}),
      };
      render(<WidgetApp client={client} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(
          WIDGET_RETRY_MS * (WIDGET_RETRY_MAX + 1),
        );
      });
      expect(client.onView).toHaveBeenCalledTimes(WIDGET_RETRY_MAX + 1);
      expect(screen.getByRole("alert")).toHaveTextContent(
        "본 화면에서 처리해 주세요",
      );
      expect(client.present).toHaveBeenLastCalledWith(
        true,
        expect.any(Number),
        undefined,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("동작 보내기가 실패하면 안내를 보이고, 다시 성공하면 지운다", async () => {
    const { client, push } = fakeClient();
    render(<WidgetApp client={client} />);
    await act(async () => {});
    push({
      visible: true,
      autoOffCard: false,
      cards: [
        {
          orderId: "o1",
          pickupNumber: 3,
          status: "pending",
          paidAt: Date.now(),
          arrivalAt: Date.now() + 15 * 60_000,
          items: [{ name: "시험 메뉴", quantity: 1 }],
          busy: false,
        },
      ],
      alertSeq: 0,
      accepting: true,
    });
    vi.mocked(client.send).mockRejectedValueOnce(new Error("emit 실패"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "주문접수" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "본 화면에서 처리해 주세요",
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "주문접수" }));
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("[접기]로 막대가 되고 N은 카드 수를 따라 바뀐다. [펼치기]로 돌아온다 (T25)", async () => {
    const { client, push } = fakeClient();
    render(<WidgetApp client={client} />);
    await act(async () => {});
    push(shownView([card("a", 1), card("b", 2)]));
    fireEvent.click(screen.getByRole("button", { name: "접기" }));
    expect(screen.getByText("2건")).toBeVisible();
    expect(screen.queryByRole("article")).toBeNull();
    // 접힌 채 카드가 늘어도(알림 번호는 그대로) 접힌 채 N만 바뀐다.
    push(shownView([card("a", 1), card("b", 2), card("c", 3)]));
    expect(screen.getByText("3건")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "펼치기" }));
    expect(screen.getAllByRole("article")).toHaveLength(3);
  });

  it("접힌 채 새 주문 · 30초 반복 알림(알림 번호가 바뀜)이 오면 자동으로 펼친다 (T25)", async () => {
    const { client, push } = fakeClient();
    render(<WidgetApp client={client} />);
    await act(async () => {});
    push(shownView([card("a", 1)], 1));
    fireEvent.click(screen.getByRole("button", { name: "접기" }));
    expect(screen.queryByRole("article")).toBeNull();
    push(shownView([card("a", 1), card("b", 2)], 2));
    expect(screen.getAllByRole("article")).toHaveLength(2);
    // 펼친 뒤 같은 알림 번호의 화면이 다시 와도 다시 접히지 않는다. 접으면 그 번호로는 다시 펼치지 않는다.
    fireEvent.click(screen.getByRole("button", { name: "접기" }));
    push(shownView([card("a", 1), card("b", 2)], 2));
    expect(screen.queryByRole("article")).toBeNull();
    push(shownView([card("a", 1), card("b", 2)], 3));
    expect(screen.getAllByRole("article")).toHaveLength(2);
  });

  it("접힌 채 위젯이 숨었다 다시 뜨면 펼친 상태다 (T25)", async () => {
    const { client, push } = fakeClient();
    render(<WidgetApp client={client} />);
    await act(async () => {});
    push(shownView([card("a", 1)], 1));
    fireEvent.click(screen.getByRole("button", { name: "접기" }));
    push({
      visible: false,
      autoOffCard: false,
      cards: [],
      alertSeq: 0,
      accepting: true,
    });
    push(shownView([card("a", 1)], 1));
    expect(screen.getAllByRole("article")).toHaveLength(1);
  });

  it("새 주문이 와도 목록 요소를 다시 만들지 않는다 (스크롤 위치가 유지되는 조건, T25)", async () => {
    const { client, push } = fakeClient();
    render(<WidgetApp client={client} />);
    await act(async () => {});
    push(shownView([card("a", 1), card("b", 2)], 1));
    const list = document.querySelector<HTMLElement>("[data-widget-list]")!;
    list.scrollTop = 300;
    push(shownView([card("a", 1), card("b", 2), card("c", 3)], 2));
    expect(document.querySelector("[data-widget-list]")).toBe(list); // 목록이 새로 만들어지지 않는다
    // jsdom은 레이아웃이 없어 실제 스크롤 위치는 못 잰다. 같은 요소가 남는지만 확인하고 실제 창 단계에서 본다.
    expect(list.scrollTop).toBe(300);
  });

  it("처음 뜰 때 카드가 0장이면 접힌 막대, 있으면 펼친 위젯으로 뜬다 (T25)", async () => {
    const { client, push } = fakeClient();
    render(<WidgetApp client={client} />);
    await act(async () => {});
    push(shownView([], 0));
    expect(screen.getByText("0건")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "펼치기" }));
    expect(screen.getByText("들어온 주문이 없습니다")).toBeVisible();
    // 숨었다가 다시 뜰 때도 같은 규칙이다.
    push({
      visible: false,
      autoOffCard: false,
      cards: [],
      alertSeq: 0,
      accepting: true,
    });
    push(shownView([card("a", 1)], 0));
    expect(screen.getAllByRole("article")).toHaveLength(1);
  });

  // jsdom에는 레이아웃이 없어 요소별 높이를 스텁으로 준다: 머리 64 · 고정 안내(안내 영역) · 목록(scrollHeight)은 따로, 나머지(박스 · 루트)는
  // 지금 창 높이(120)에 묶인 값이다.
  function stubHeights(parts: { fixed: number; list: number; avail?: number }) {
    const spy = (prop: "offsetHeight" | "clientHeight" | "scrollHeight") =>
      vi.spyOn(HTMLElement.prototype, prop, "get").mockImplementation(function (
        this: HTMLElement,
      ) {
        const isList = this.hasAttribute("data-widget-list");
        if (prop === "clientHeight") return isList ? 0 : 0;
        if (prop === "scrollHeight") return isList ? parts.list : 0;
        if (this.tagName === "HEADER") return 64;
        if (this.hasAttribute("data-widget-fixed")) return parts.fixed;
        return 120;
      });
    const spies = [
      spy("offsetHeight"),
      spy("clientHeight"),
      spy("scrollHeight"),
      vi
        .spyOn(window.screen, "availHeight", "get")
        .mockReturnValue(parts.avail ?? 768),
    ];
    return () => spies.forEach((s) => s.mockRestore());
  }

  it("높이는 머리 + 목록 전체 높이에 맞추되 화면 높이(위아래 여백 뺀)에서 멈추고 최소 120이다 (T25)", async () => {
    const restore = stubHeights({ fixed: 0, list: 2000 });
    try {
      const { client, push } = fakeClient();
      render(<WidgetApp client={client} />);
      await act(async () => {});
      push(shownView([card("a", 1)]));
      // 머리 64 + 목록 2000이지만 768 - 2 × 16 = 736에서 멈춘다.
      expect(client.present).toHaveBeenLastCalledWith(true, 736, undefined);
    } finally {
      restore();
    }
    const restore2 = stubHeights({ fixed: 0, list: 100 });
    try {
      const { client, push } = fakeClient();
      render(<WidgetApp client={client} />);
      await act(async () => {});
      push(shownView([card("a", 1)]));
      expect(client.present).toHaveBeenLastCalledWith(true, 164, undefined);
    } finally {
      restore2();
    }
    // 머리 + 목록이 120보다 작으면 최소 120이다.
    const restore3 = stubHeights({ fixed: 0, list: 20 });
    try {
      const { client, push } = fakeClient();
      render(<WidgetApp client={client} />);
      await act(async () => {});
      push(shownView([card("a", 1)]));
      expect(client.present).toHaveBeenLastCalledWith(true, 120, undefined);
    } finally {
      restore3();
    }
  });

  it("120px 막대에서 자동 OFF로 펼쳐질 때 높이는 머리 + 고정 안내 + 목록 합 이상이다 (창 높이에 묶인 박스 높이를 쓰지 않는다, T25 ④ 봇)", async () => {
    // 막대일 때 창 높이는 120이라 박스(offsetHeight)는 120에 묶인다. 안내 56 + 머리 64 + 목록 60 = 180 > 120.
    const restore = stubHeights({ fixed: 56, list: 60 });
    try {
      const { client, push } = fakeClient();
      render(<WidgetApp client={client} />);
      await act(async () => {});
      push(shownView([], 0));
      expect(screen.getByText("0건")).toBeVisible(); // 120px 막대
      push({ ...shownView([], 1), autoOffCard: true });
      expect(screen.getByRole("alert")).toBeInTheDocument();
      expect(client.present).toHaveBeenLastCalledWith(
        true,
        64 + 56 + 60,
        undefined,
      );
    } finally {
      restore();
    }
  });
  it("동작 보내기 실패 뒤 숨김 화면을 받으면 실패 표시가 풀려 창이 숨는다 (T25 ③ 리뷰)", async () => {
    const { client, push } = fakeClient();
    render(<WidgetApp client={client} />);
    await act(async () => {});
    push(shownView([card("a", 1)]));
    vi.mocked(client.send).mockRejectedValueOnce(new Error("emit 실패"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "주문접수" }));
    });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    push({
      visible: false,
      autoOffCard: false,
      cards: [],
      alertSeq: 0,
      accepting: true,
    });
    expect(client.present).toHaveBeenLastCalledWith(
      false,
      expect.any(Number),
      undefined,
    );
  });

  it("화면 받기를 포기한 안내 줄의 [닫기]를 누르면 위젯이 숨는다 (T25 ③ 리뷰)", async () => {
    vi.useFakeTimers();
    try {
      const client: WidgetClient = {
        onView: vi.fn(async () => {
          throw new Error("listen 실패");
        }),
        send: vi.fn(async () => {}),
        present: vi.fn(async () => {}),
      };
      render(<WidgetApp client={client} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(
          WIDGET_RETRY_MS * (WIDGET_RETRY_MAX + 1),
        );
      });
      const close = screen.getByRole("button", { name: "닫기" });
      expect(close).toHaveClass("min-h-11");
      await act(async () => {
        fireEvent.click(close);
      });
      expect(screen.queryByRole("alert")).toBeNull();
      expect(client.present).toHaveBeenLastCalledWith(
        false,
        expect.any(Number),
        undefined,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("다시 뜰 때 알림 번호가 0이 아니어도 카드가 0장이면 접힌 막대다 (T25 ③ 리뷰)", async () => {
    const { client, push } = fakeClient();
    render(<WidgetApp client={client} />);
    await act(async () => {});
    push(shownView([], 3));
    expect(screen.getByText("0건")).toBeVisible();
    push({
      visible: false,
      autoOffCard: false,
      cards: [],
      alertSeq: 0,
      accepting: true,
    });
    push(shownView([], 3));
    expect(screen.getByText("0건")).toBeVisible();
  });

  it("숨김 창 호출이 실패해도 그 사이 카드가 있는 화면이 오면 재시도가 멈춰 위젯이 다시 숨지 않는다 (T25 ③ 리뷰)", async () => {
    const { client, push } = fakeClient();
    render(<WidgetApp client={client} />);
    await act(async () => {});
    vi.useFakeTimers();
    try {
      vi.mocked(client.present).mockRejectedValueOnce(new Error("창 실패"));
      push({
        visible: false,
        autoOffCard: false,
        cards: [],
        alertSeq: 0,
        accepting: true,
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      // 재시도 대기 중에 카드가 있는 화면이 온다.
      push(shownView([card("a", 1)]));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(WIDGET_RETRY_MS * 3);
      });
      const calls = vi.mocked(client.present).mock.calls.map((c) => c[0]);
      expect(calls[calls.length - 1]).toBe(true);
      expect(calls.lastIndexOf(false)).toBeLessThan(calls.indexOf(true));
    } finally {
      vi.useRealTimers();
    }
  });

  it("화면 받기를 포기해도 30초마다 다시 시도해, 성공하면 안내가 풀리고 위젯이 다시 뜬다 (T25 ③ 리뷰)", async () => {
    vi.useFakeTimers();
    try {
      let push: (v: WidgetView) => void = () => {};
      let calls = 0;
      const client: WidgetClient = {
        onView: vi.fn(async (h) => {
          calls += 1;
          if (calls <= WIDGET_RETRY_MAX + 1) throw new Error("listen 실패");
          push = h;
          return () => {};
        }),
        send: vi.fn(async () => {}),
        present: vi.fn(async () => {}),
      };
      render(<WidgetApp client={client} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(
          WIDGET_RETRY_MS * (WIDGET_RETRY_MAX + 1),
        );
      });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "닫기" }));
      });
      expect(screen.queryByRole("alert")).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(WIDGET_VIEW_RETRY_LONG_MS);
      });
      expect(client.send).toHaveBeenCalledWith({ type: "ready" });
      act(() => push(shownView([card("a", 1)])));
      expect(screen.getAllByRole("article")).toHaveLength(1);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(client.present).toHaveBeenLastCalledWith(
        true,
        expect.any(Number),
        undefined,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("처음 뜰 때 카드가 「완료 취소」 하나뿐이면 접힌 막대다 (T25 ③ 리뷰)", async () => {
    const { client, push } = fakeClient();
    render(<WidgetApp client={client} />);
    await act(async () => {});
    push(
      shownView([
        {
          ...card("a", 1),
          status: "picked-up",
          undoExpiresAt: Date.now() + 5000,
        },
      ]),
    );
    expect(screen.getByText("0건")).toBeVisible();
  });

  it("접힌 막대일 때 창 높이는 막대 높이(목록 없음)로 맞춘다 (T25 ③ 리뷰)", async () => {
    const spy = vi
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockReturnValue(64);
    try {
      const { client, push } = fakeClient();
      render(<WidgetApp client={client} />);
      await act(async () => {});
      push(shownView([card("a", 1)]));
      fireEvent.click(screen.getByRole("button", { name: "접기" }));
      expect(client.present).toHaveBeenLastCalledWith(true, 64, undefined);
    } finally {
      spy.mockRestore();
    }
  });

  it("처음 뜰 때 카드가 0장이어도 자동 OFF 안내 카드가 있으면 펼친 채 뜬다 (T25 ④ 봇)", async () => {
    const { client, push } = fakeClient();
    render(<WidgetApp client={client} />);
    await act(async () => {});
    push({ ...shownView([], 0), autoOffCard: true });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "펼치기" })).toBeNull();
  });

  it("본 창 쪽 연결 실패 안내도 [닫기]로 안내만 닫고 위젯은 떠 있다. 새로 실패하면 다시 보인다 (T25 ④ 봇)", async () => {
    const { client, push } = fakeClient();
    render(<WidgetApp client={client} />);
    await act(async () => {});
    push({ ...shownView([card("a", 1)]), linkFailed: true });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(client.present).toHaveBeenLastCalledWith(
      true,
      expect.any(Number),
      undefined,
    );
    // 같은 실패 상태의 새 화면이 와도 닫은 채다.
    push({ ...shownView([card("a", 1)], 2), linkFailed: true });
    expect(screen.queryByRole("alert")).toBeNull();
    // 실패가 풀렸다가 다시 실패하면 다시 보인다.
    push(shownView([card("a", 1)], 2));
    push({ ...shownView([card("a", 1)], 2), linkFailed: true });
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
