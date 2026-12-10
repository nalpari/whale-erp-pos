import { useEffect, useState } from "react";
import { PICKUP_WINDOW_MS, type Order } from "../../shared/api/orders";
import { useOrdersOptional } from "../../shared/orders/orders-context";
import { summaryButtons, type SummaryButtons } from "./summary-logic";

type ButtonOrder = Pick<Order, "status" | "statusTimes">;
type Result<B> = { buttons: B; recheck(): void };

/**
 * 팝업 · 상세의 상태 버튼. 열어 둔 채 픽업완료 30분이 지나면 그 시각에 다시 그려 막는다 (T26).
 * 경계는 「PC 시각 + 서버와의 차이(마지막 연결 신호)」로 잰다. 그래도 최종 판단은 서버다 (SPEC-order-summary 13장).
 * recheck는 서버가 늦었다고 거절한 뒤 지금 시각으로 다시 판단할 때 쓴다. 화면 기준으로 아직 30분 안이면 버튼은 그대로 눌린다.
 */
export function useSummaryButtons(order: ButtonOrder): Result<SummaryButtons>;
export function useSummaryButtons(
  order: ButtonOrder | null,
): Result<SummaryButtons | null>;
export function useSummaryButtons(
  order: ButtonOrder | null,
): Result<SummaryButtons | null> {
  // OrdersProvider 밖(훅만 쓰는 테스트)에서는 PC 시계다.
  const offset = useOrdersOptional()?.serverTimeOffset ?? 0;
  // 시각은 그릴 때마다 새로 읽는다: 담아 둔 옛 시각에 새 차이를 더하면 어긋난다. tick은 다시 그리기용이다.
  const [tick, setTick] = useState(0);
  // eslint-disable-next-line react-hooks/purity -- 일부러 그릴 때의 시각을 쓴다. 값이 달라지는 때(타이머 · 거절 · 차이 변경)마다 다시 그린다.
  const now = Date.now() + offset;
  const pickedUpAt = order?.statusTimes.pickedUpAt ?? null;
  const deadline =
    order?.status === "picked-up" && pickedUpAt !== null
      ? pickedUpAt + PICKUP_WINDOW_MS
      : null;
  const expired = deadline !== null && now >= deadline;
  useEffect(() => {
    if (deadline === null || expired) return;
    const timer = setTimeout(
      () => setTick((n) => n + 1),
      // 30분을 넘게 기다리지 않는다: setTimeout은 약 24.8일을 넘으면 바로 실행해 반복이 돈다. 기한이 더 남았으면 깨어나 tick이 바뀌고 다시 건다.
      Math.min(Math.max(0, deadline - Date.now() - offset), PICKUP_WINDOW_MS),
    );
    return () => clearTimeout(timer);
  }, [deadline, expired, offset, tick]);
  return {
    buttons: order ? summaryButtons(order.status, pickedUpAt, now) : null,
    recheck: () => setTick((n) => n + 1),
  };
}
