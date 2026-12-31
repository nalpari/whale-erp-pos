// 주문 수신 · 재연결 · 상태 변경 요청을 한 곳에서 돌린다 (SPEC-order-sync 3장). React를 모른다.
// OrdersProvider가 로그인 때 만들고 로그아웃 때 멈춘다.
import { ServerError } from "../api/auth";
import { TransportError } from "../api/http";
import type { OrderFeed, OrderEvent } from "../api/order-feed";
import type {
  Order,
  OrderAction,
  OrderApi,
  RemakeFault,
  RemakeItem,
} from "../api/orders";
import type {
  AutoOffReason,
  HeartbeatOutcome,
  StoreStatusApi,
} from "../api/store-status";
import { RequestTimeoutError, withTimeout } from "../api/with-timeout";
import { errorSummary } from "../error-summary";
import { logInfo } from "../log/log";
import {
  logMessages,
  type OrderLogResult,
  type RemakeLogResult,
  type SyncRequestKind,
} from "../log/log-messages";
import type { SoundPlayer } from "../sound/sound-player";
import { ORDER_MESSAGES } from "./order-texts";
import {
  canApplyAction,
  canUndoPickup,
  rememberEventId,
  type OrdersAction,
  type OrdersState,
} from "./orders-state";

export const HEARTBEAT_MS = 15_000;
export const POLL_MS = 30_000;
/** 서버 시각 차이가 이만큼 달라져야 화면에 새로 알린다. */
const OFFSET_STEP_MS = 1000;
/** 서버 시각이 PC와 이보다 크게 다르면 잘못 온 값(초 단위 등)으로 본다 (T26, 2026-12-10 사용자 결정). */
const MAX_SERVER_OFFSET_MS = 12 * 3_600_000;
/** 연결 신호와 조회가 각각 연달아 이만큼 실패하면 끊긴 것으로 본다 (11장 H). */
export const FAILURES_TO_DISCONNECT = 2;
export const RECONNECT_FIRST_MS = 1000;
export const RECONNECT_MAX_MS = 30_000;

export type ConnectionState = "connected" | "reconnecting";

export type StatusOutcome =
  | { ok: true }
  /** 화면에 보일 문구가 없는 거절. 요청은 서버로 가지 않았다. */
  | { ok: false; reason: "not-allowed" | "busy" }
  /** 화면(T04 · T05)이 message를 토스트로 보인다. */
  | {
      ok: false;
      reason: "already-handled" | "customer-cancelled" | "too-late" | "failed";
      message: string;
    };

/** [재제조]에 고른 사유. reasonNo는 팝업 목록의 1부터 번호(직접 입력 포함)로, 로그에 글 대신 남긴다. */
export interface RemakeReason {
  text: string;
  fault: RemakeFault;
  reasonNo: number;
}

export type RemakeOutcome =
  /** order: 서버가 돌려준 주문. 재제조 주문서를 이것으로 뽑는다. */
  | { ok: true; order: Order }
  | { ok: false; reason: "not-allowed" | "busy" }
  | { ok: false; reason: "rejected" | "failed"; message: string };

export interface OrderSyncDeps {
  orderApi: OrderApi;
  orderFeed: OrderFeed;
  storeStatusApi: StoreStatusApi;
  sound: SoundPlayer;
  getState(): OrdersState;
  /** 액션을 반영하고 반영된 새 상태를 돌려준다. */
  commit(action: OrdersAction): OrdersState;
  setConnection(connection: ConnectionState): void;
  /** 「서버 시각 − PC 시각」(ms)이 연결 신호로 1초 이상 달라졌을 때. 30분 기한 판단에만 쓴다 (T26). */
  setServerTimeOffset(offset: number): void;
  /** 연결 신호의 답에 있는 주문받기를 헤더에 반영한다 (확인창 없음, 스펙 3.5-1). */
  applyServerAccepting(
    accepting: boolean,
    reason: AutoOffReason | null,
    recovered: boolean,
  ): void;
  /** 15초마다 알려 주는 것을 구독한다. */
  subscribeHeartbeat(onTick: () => void): () => void;
  onNewOrder(order: Order): void;
  onAccepted(order: Order): void;
  /** 처음 주문 조회가 성공해 목록이 채워진 직후 한 번 (로그인 · 재시작 때 위젯을 펼칠지 정하는 데 쓴다, T25). */
  onFirstLoaded?(): void;
}

export interface OrderSync {
  start(): Promise<void>;
  stop(): void;
  /** [새로고침]: 전체 다시 조회. 못 했으면 false (화면이 실패 문구를 보인다). */
  refresh(): Promise<boolean>;
  changeStatus: ChangeStatus;
  remake(
    orderId: string,
    reason: RemakeReason,
    items: RemakeItem[],
    snapshot?: Order,
  ): Promise<RemakeOutcome>;
}

/** [주문취소]는 사유가 있어야 보낸다 (Q17). 다른 동작에는 사유를 받지 않는다. */
export interface ChangeStatus {
  (
    orderId: string,
    action: Exclude<OrderAction, "cancel">,
    reason?: undefined,
    /** 주문내역 상세가 받은 주문. 목록에 없거나 목록보다 최신이면 이것으로 판단한다. */
    snapshot?: Order,
  ): Promise<StatusOutcome>;
  /** snapshot: 주문내역 상세가 받은 주문. 목록에 없거나 목록보다 최신이면 이것으로 판단한다. */
  (
    orderId: string,
    action: "cancel",
    reason: string,
    snapshot?: Order,
  ): Promise<StatusOutcome>;
}

function startOfToday(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function createOrderSync(deps: OrderSyncDeps): OrderSync {
  let disposed = false;
  let connection: ConnectionState = "connected";
  let serverTimeOffset = 0;
  let serverTimeIgnored = false;
  // 연결 신호와 조회는 따로 센다. 서로의 성공이 상대의 실패 횟수를 지우면, 두 타이머가 겹치는 순간(30초마다)
  // 어느 쪽이 먼저 끝나느냐에 따라 끊김 판단이 달라진다.
  const failures = { heartbeat: 0, fetch: 0 };
  let firstLoadDone = false;
  let stopFeed: (() => void) | null = null;
  let feedToken = 0;
  let stopHeartbeat: (() => void) | undefined;
  // 이 수신이 보낸 신호가 진행 중인지. 겹쳐 기다리면 한 번의 실패를 두 번 센다.
  let beating = false;
  let beatAgain = false;
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let reconnectDelay = RECONNECT_FIRST_MS;
  // 진행 중인 다시 연결 시도. 겹쳐 시작하지 않고, [새로고침]이 그 결과를 기다릴 수 있게 Promise를 둔다.
  let reconnectAttempt: Promise<void> | null = null;
  // 다시 연결 시도 도중 실시간 연결이 또 끊겼는지. 이미 "다시 연결 중"이라 goDisconnected가 무시하므로 따로 기억한다.
  let feedLostDuringAttempt = false;
  let disconnectedAt = 0;
  let eventIds: string[] = [];
  let duplicateEvents = 0;
  let loggedDropped = 0;
  const unacked = new Set<string>();
  let acking = false;
  // 실패 · 시간 초과로 끝난 요청의 멱등키. 점원이 다시 누르면 같은 키로 보내, 서버가 늦게 처리했더라도
  // 한 번만 처리되고 결과(ok)가 돌아와 "접수됨" 신호가 빠지지 않는다 (스펙 3.3-1). 확정 응답이 오면 지운다.
  const retryKeys = new Map<string, string>();
  // 시간 초과가 난 [접수]의 멱등키(orderId → key). 서버가 늦게 처리해 목록이 제조중으로 바뀌면 같은 키로 한 번 더
  // 물어, 성공이면 이 PC의 "접수됨" 신호를 낸다. 안 그러면 점원이 누른 PC인데도 주문서가 안 나온다.
  // 주문이 끝나면(취소 · 픽업완료 등) 지운다.
  const timedOutAccepts = new Map<string, string>();
  // 그중 누를 때 목록에 없던 주문(주문내역 상세에서 접수). 목록에 없다는 이유로 키를 지우지 않는다.
  // 목록에 들어오거나 재시도가 확정되거나 로그아웃하면 지운다.
  const unlistedAccepts = new Set<string>();
  const confirming = new Set<string>();
  let requestCounter = 0;

  // 로그에는 요청 종류와 원인(오류 이름 · 상태 코드 · 전송 실패)만 남긴다. 오류 본문은 남기지 않는다 (개인정보 규칙).
  function logFailure(kind: SyncRequestKind, error: unknown) {
    void logInfo(
      logMessages.syncRequestFailed(
        kind,
        error instanceof RequestTimeoutError,
        errorSummary(error).name,
        error instanceof ServerError
          ? error.status
          : error instanceof TransportError
            ? error.kind
            : undefined,
      ),
    );
  }

  function afterCommit(next: OrdersState) {
    next.lastAdded.forEach((id) => unacked.add(id));
    for (const id of next.lastNew) {
      const order = next.orders[id];
      if (order) deps.onNewOrder(order);
    }
    if (next.lastAdded.length > 0) void flushAck();
    void confirmTimedOutAccepts();
  }

  async function confirmTimedOutAccepts() {
    for (const [orderId, key] of [...timedOutAccepts]) {
      // 앞선 확인을 기다리는 사이 멈췄거나 다른 쪽이 이미 처리해 기억이 지워졌으면 건너뛴다.
      if (disposed) return;
      if (timedOutAccepts.get(orderId) !== key) continue;
      const order = deps.getState().orders[orderId];
      const pressKey = `${orderId}:accept`;
      if (order) unlistedAccepts.delete(orderId);
      // 처음부터 없던 주문은 남긴다. 다시 누르면 같은 키로 가고, 목록에 들어오면 아래에서 확인한다.
      else if (unlistedAccepts.has(orderId)) continue;
      // 목록에서 사라졌거나 접수대기 · 제조중이 아니면 더 물을 이유가 없다 (취소 · 제조완료 · 픽업완료 · 조회에서 빠져 지워짐).
      if (
        !order ||
        (order.status !== "pending" && order.status !== "preparing")
      ) {
        timedOutAccepts.delete(orderId);
        retryKeys.delete(pressKey);
        continue;
      }
      // 아직 접수대기면 서버가 처리했는지 모른다. 점원이 다시 누르면 같은 키로 간다.
      if (
        order.status !== "preparing" ||
        confirming.has(orderId) ||
        deps.getState().inFlight[orderId]
      ) {
        continue;
      }
      confirming.add(orderId);
      // 확인하는 동안 같은 주문의 다른 버튼([제조완료] · [주문취소])이 눌려 결과가 엇갈리지 않게 "요청 중"으로 잡는다.
      deps.commit({ type: "request-started", orderId });
      try {
        const result = await withTimeout(
          deps.orderApi.changeStatus({
            orderId,
            action: "accept",
            idempotencyKey: key,
          }),
        );
        // 기다리는 사이 점원이 다시 눌러 이미 처리됐거나 멈췄으면 신호를 또 내지 않는다.
        if (disposed || timedOutAccepts.get(orderId) !== key) continue;
        timedOutAccepts.delete(orderId);
        retryKeys.delete(pressKey);
        deps.commit({
          type: "received",
          order: result.order,
          source: "response",
        });
        void logInfo(
          logMessages.orderStatusChanged(
            orderId,
            "accept",
            result.kind === "ok" ? "success" : result.kind,
          ),
        );
        // 같은 키라 서버는 처음 요청의 결과(ok)를 돌려준다. 다른 PC가 먼저 접수했다면 ok가 아니므로 신호를 내지 않는다 (Q13).
        if (result.kind === "ok") deps.onAccepted(result.order);
      } catch (error) {
        // 실패하면 기억을 남겨 다음 조회 때 다시 묻는다.
        if (!disposed) logFailure("confirm", error);
      } finally {
        confirming.delete(orderId);
        if (!disposed) deps.commit({ type: "request-finished", orderId });
      }
    }
  }

  async function flushAck() {
    if (acking || unacked.size === 0 || disposed) return;
    acking = true;
    const ids = [...unacked];
    try {
      await withTimeout(deps.orderApi.ackOrders(ids));
      ids.forEach((id) => unacked.delete(id));
    } catch (error) {
      // 실패하면 남겨 두었다가 다음 조회 때 다시 보낸다 (스펙 3.1-5). 끊김 판단에는 쓰지 않는다.
      logFailure("ack", error);
    } finally {
      acking = false;
    }
    // 보내는 동안 새로 들어온 주문은 바로 이어서 확인한다.
    if ([...unacked].some((id) => !ids.includes(id))) void flushAck();
  }

  function flushDropLog() {
    const total = deps.getState().droppedCount + duplicateEvents;
    if (total > loggedDropped) {
      void logInfo(logMessages.duplicatesDropped(total - loggedDropped));
      loggedDropped = total;
    }
  }

  function handleEvent(event: OrderEvent) {
    if (disposed) return;
    const remembered = rememberEventId(eventIds, event.eventId);
    eventIds = remembered.list;
    if (remembered.duplicate) {
      duplicateEvents += 1;
      return;
    }
    if (event.type === "orders-cleared") {
      // 개발용 모의 서버만 보내는 신호다. 운영에서 잘못 오면 주문이 소리 없이 사라지므로 무시하고 로그만 남긴다.
      if (!import.meta.env.DEV) {
        void logInfo(logMessages.ordersClearedIgnored());
        return;
      }
      afterCommit(deps.commit({ type: "reset" }));
      return;
    }
    if (event.type === "accepting-changed") {
      // 사건의 값은 쓰지 않는다. 서버에 저장된 값은 신호의 답에 있다.
      // 신호가 가는 중이거나 복구 중이면 기억했다가 뒤에 한 번 더 보낸다.
      if (beating || connection !== "connected") beatAgain = true;
      else void heartbeatTick();
      return;
    }
    afterCommit(deps.commit({ type: "received", order: event.order }));
  }

  function closeFeed() {
    feedToken += 1;
    stopFeed?.();
    stopFeed = null;
  }

  async function openFeed() {
    closeFeed();
    const token = feedToken;
    const connecting = deps.orderFeed.connect({
      onEvent: (event) => {
        if (token === feedToken) handleEvent(event);
      },
      onClose: () => {
        if (token !== feedToken) return;
        if (connection === "reconnecting") feedLostDuringAttempt = true;
        else goDisconnected();
      },
    });
    let stop: () => void;
    try {
      stop = await withTimeout(connecting);
    } catch (error) {
      // 시간 초과 뒤 늦게 열린 연결이 남지 않게 닫는다.
      connecting.then((late) => late()).catch(() => {});
      throw error;
    }
    if (disposed || token !== feedToken) {
      stop();
      return;
    }
    stopFeed = stop;
  }

  async function load(silent: boolean) {
    const fromSeq = deps.getState().seq;
    const orders = await withTimeout(deps.orderApi.fetchOrders());
    if (disposed) return;
    afterCommit(
      deps.commit({
        type: "loaded",
        orders,
        silent,
        fromSeq,
        dayStart: startOfToday(),
      }),
    );
    const first = !firstLoadDone;
    firstLoadDone = true;
    if (first) deps.onFirstLoaded?.();
  }

  // attemptReconnect가 바꾼 값을 읽는다. 호출 전에 좁혀진 타입에 가려지지 않게 함수로 둔다.
  const isConnected = () => connection === "connected";

  function recordSuccess(channel: keyof typeof failures) {
    failures[channel] = 0;
  }
  function recordFailure(channel: keyof typeof failures, error: unknown) {
    logFailure(channel, error);
    failures[channel] += 1;
    if (failures[channel] >= FAILURES_TO_DISCONNECT) goDisconnected();
  }

  function goDisconnected() {
    if (disposed || connection === "reconnecting") return;
    connection = "reconnecting";
    disconnectedAt = Date.now();
    closeFeed();
    deps.setConnection("reconnecting");
    deps.sound.playWarning(); // 경고음 한 번 (Q51 ①)
    void logInfo(logMessages.connectionLost());
    reconnectDelay = RECONNECT_FIRST_MS;
    scheduleReconnect();
  }

  function scheduleReconnect() {
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => void attemptReconnect(), reconnectDelay);
  }

  function attemptReconnect(): Promise<void> {
    if (disposed) return Promise.resolve();
    reconnectAttempt ??= runReconnectAttempt().finally(() => {
      reconnectAttempt = null;
    });
    return reconnectAttempt;
  }

  async function runReconnectAttempt() {
    feedLostDuringAttempt = false;
    // 지금 단계. 실패하면 이 이름으로 로그에 남긴다.
    let step: SyncRequestKind | null = "connect";
    try {
      await openFeed();
      if (disposed) return;
      step = "fetch";
      await load(!firstLoadDone);
      step = "heartbeat";
      // 신호를 맨 뒤에 둔다: 주문을 받지 못하는 동안 "살아 있다"고 알리지 않는다.
      const beat = await deps.storeStatusApi.heartbeat();
      if (disposed) return;
      // 종료 알림 뒤(다시시작이 실패하기 전)에는 연결됨으로 돌리지 않고 다음 시도만 한다.
      if (beat === "stopped") {
        step = null; // 보내지 않은 것이라 요청 실패가 아니다.
        throw new Error("연결 신호가 멈춤");
      }
      // 정지는 인터넷 끊김이 아니라 연결됨으로 돌리고 정지 안내만 남긴다.
      if (beat !== "halted") applyHeartbeat(beat);
      // 시도하는 사이 연결이 또 끊겼으면 죽은 연결을 "연결됨"으로 믿지 않는다. 다음 시도로 넘긴다.
      if (feedLostDuringAttempt) {
        step = "connect";
        throw new Error("실시간 연결이 다시 끊김");
      }
      connection = "connected";
      failures.heartbeat = 0;
      failures.fetch = 0;
      deps.setConnection("connected");
      void logInfo(
        logMessages.connectionRestored((Date.now() - disconnectedAt) / 1000),
      );
      sendAgain();
    } catch (error) {
      if (disposed) return;
      if (step) logFailure(step, error);
      closeFeed();
      reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_MS);
      scheduleReconnect();
    }
  }

  // 서버 시각이 없거나, 숫자가 아니거나, 0 이하이거나, PC와 12시간 넘게 다르면 PC 시계를 쓴다. 왕복 지연(1초 안쪽)은 보정하지 않는다.
  function readServerOffset(serverTime: unknown): number {
    const diff =
      typeof serverTime === "number" && Number.isFinite(serverTime)
        ? serverTime - Date.now()
        : null;
    const usable =
      diff !== null &&
      (serverTime as number) > 0 &&
      Math.abs(diff) <= MAX_SERVER_OFFSET_MS;
    // 15초마다 같은 값이 와도 로그가 넘치지 않게 정상 → 이상으로 바뀔 때만 남긴다.
    if (!usable && !serverTimeIgnored) {
      void logInfo(logMessages.serverTimeIgnored(diff));
    }
    serverTimeIgnored = !usable;
    return usable ? diff : 0;
  }

  function applyHeartbeat(
    beat: Exclude<HeartbeatOutcome, "stopped" | "halted">,
  ) {
    const offset = readServerOffset(beat.serverTime);
    // 왕복 지연으로 몇 ms씩 흔들리는 값까지 반영하면 15초마다 앱 전체를 다시 그린다. 이상한 응답이면 폭과 상관없이 바로 0으로 되돌린다.
    const changed = serverTimeIgnored
      ? serverTimeOffset !== 0
      : Math.abs(offset - serverTimeOffset) >= OFFSET_STEP_MS;
    if (changed) {
      serverTimeOffset = offset;
      deps.setServerTimeOffset(offset);
    }
    if (!beat.overlappedToggle) {
      deps.applyServerAccepting(
        beat.accepting,
        beat.autoOffReason,
        beat.recovered === true,
      );
    }
  }

  async function heartbeatTick() {
    if (connection !== "connected" || beating) return;
    beating = true;
    try {
      const beat = await deps.storeStatusApi.heartbeat();
      if (disposed || beat === "stopped" || beat === "halted") return;
      recordSuccess("heartbeat");
      applyHeartbeat(beat);
    } catch (error) {
      if (!disposed) recordFailure("heartbeat", error);
    } finally {
      beating = false;
      sendAgain();
    }
  }

  function sendAgain() {
    // 끊긴 동안에는 남겨 둔다. 복구가 함께 기다리던 옛 답일 수 있어 복구 뒤에 보낸다.
    if (!beatAgain || disposed || connection !== "connected") return;
    beatAgain = false;
    void heartbeatTick();
  }

  async function pollTick() {
    if (connection !== "connected") return;
    try {
      await load(false);
      if (disposed) return;
      recordSuccess("fetch");
      void flushAck();
      flushDropLog();
    } catch (error) {
      if (!disposed) recordFailure("fetch", error);
    }
  }

  async function start() {
    void logInfo(logMessages.ordersStarted());
    const onTick = () => void heartbeatTick();
    stopHeartbeat = deps.subscribeHeartbeat(onTick);
    // 첫 신호는 실시간 연결 · 조회를 기다리지 않는다: 늦으면 헤더가 서버와 어긋난 채로 남는다.
    void heartbeatTick();
    pollTimer = setInterval(() => void pollTick(), POLL_MS);
    try {
      await openFeed();
      if (disposed) return;
      await load(true);
    } catch (error) {
      if (disposed) return;
      // 처음부터 연결하지 못하면 바로 "다시 연결 중"으로 보고 다시 시도한다.
      logFailure("connect", error);
      goDisconnected();
    }
  }

  function stop() {
    if (disposed) return;
    disposed = true;
    timedOutAccepts.clear();
    unlistedAccepts.clear();
    stopHeartbeat?.();
    clearInterval(pollTimer);
    clearTimeout(reconnectTimer);
    flushDropLog();
    closeFeed();
    void logInfo(logMessages.ordersStopped());
  }

  async function refresh(): Promise<boolean> {
    if (disposed) return false;
    if (connection === "reconnecting") {
      // 기다리지 않고 지금 다시 연결을 시도한다.
      clearTimeout(reconnectTimer);
      await attemptReconnect();
      return isConnected();
    }
    try {
      await load(false);
      if (disposed) return false;
      recordSuccess("fetch");
      void flushAck();
      return true;
    } catch (error) {
      if (!disposed) recordFailure("fetch", error);
      return false;
    }
  }

  // 실시간 목록에 없는 주문(자정 전에 결제해 조회에서 빠진 픽업완료 등)은 주문내역 상세가 넘긴 주문으로 판단한다 (T26).
  // 둘 다 있으면 updatedAt이 최신인 쪽이다: 다른 PC의 처리가 목록에 아직 안 왔을 수 있다.
  // 같으면 목록: 같은 시각이면 같은 내용으로 보고, 실시간으로 계속 갱신되는 쪽을 기본으로 둔다.
  function findOrder(
    state: OrdersState,
    orderId: string,
    snapshot?: Order,
  ): Order | undefined {
    const listed = state.orders[orderId];
    if (snapshot?.orderId !== orderId) return listed;
    return listed && listed.updatedAt >= snapshot.updatedAt ? listed : snapshot;
  }

  // 목록에 없던 주문의 응답은 새로 넣지 않는다: 지난 주문이 주문접수 화면에 끼어들지 않게.
  function applyResponse(order: Order, wasListed: boolean) {
    if (disposed) return;
    if (!wasListed && !deps.getState().orders[order.orderId]) return;
    afterCommit(deps.commit({ type: "received", order, source: "response" }));
  }

  async function changeStatus(
    orderId: string,
    action: OrderAction,
    reasonInput?: string,
    snapshot?: Order,
  ): Promise<StatusOutcome> {
    const state = deps.getState();
    // [주문취소]는 사유가 없으면 보내지 않는다 (Q17). 타입으로도 막지만 JS 호출도 막는다.
    const reason = action === "cancel" ? reasonInput?.trim() : undefined;
    if (action === "cancel" && !reason) {
      return { ok: false, reason: "not-allowed" };
    }
    const order = findOrder(state, orderId, snapshot);
    // 표에 없는 변경은 보내지 않는다 (스펙 2.1). [완료 취소]는 5초 안에만 받는다 (11장 F).
    if (
      !order ||
      !canApplyAction(order.status, action) ||
      (action === "undo-pickup" && !canUndoPickup(state, orderId, Date.now()))
    ) {
      return { ok: false, reason: "not-allowed" };
    }
    // 같은 주문의 요청이 진행 중이면 받지 않는다 (두 번 누름 방지, 스펙 3.3-3).
    if (state.inFlight[orderId]) {
      return { ok: false, reason: "busy" };
    }
    deps.commit({ type: "request-started", orderId });
    const pressKey = `${orderId}:${action}`;
    let idempotencyKey = retryKeys.get(pressKey);
    if (!idempotencyKey) {
      requestCounter += 1;
      idempotencyKey = `${pressKey}:${Date.now()}:${requestCounter}`;
      retryKeys.set(pressKey, idempotencyKey);
    }
    const log = (result: OrderLogResult) =>
      void logInfo(logMessages.orderStatusChanged(orderId, action, result));
    try {
      const result = await withTimeout(
        deps.orderApi.changeStatus({ orderId, action, reason, idempotencyKey }),
      );
      retryKeys.delete(pressKey); // 서버가 확정해서 답했다. 다음 누름은 새 요청이다.
      if (action === "accept") {
        timedOutAccepts.delete(orderId);
        unlistedAccepts.delete(orderId);
      }
      // 서버가 응답한 뒤에만 목록을 바꾼다 (낙관적 갱신 없음, 스펙 3.3-2). 결과 종류와 상관없이 서버가 준 최신 상태를 쓴다.
      applyResponse(result.order, !!state.orders[orderId]);
      if (result.kind === "ok") {
        log("success");
        if (!disposed) {
          // [완료 취소]는 목록의 주문에만 있다. 목록에 없는 주문의 기록은 지워질 길이 없어 남기지 않는다.
          if (action === "pickup" && deps.getState().orders[orderId]) {
            deps.commit({ type: "pickup-confirmed", orderId, at: Date.now() });
          }
          if (action === "accept") deps.onAccepted(result.order);
        }
        return { ok: true };
      }
      if (result.kind === "already-handled") {
        log("already-handled");
        return {
          ok: false,
          reason: "already-handled",
          message: ORDER_MESSAGES.alreadyHandled,
        };
      }
      if (result.kind === "too-late") {
        log("too-late");
        return {
          ok: false,
          reason: "too-late",
          message: ORDER_MESSAGES.tooLate,
        };
      }
      log("customer-cancelled");
      return {
        ok: false,
        reason: "customer-cancelled",
        message: ORDER_MESSAGES.customerCancelled,
      };
    } catch (error) {
      const timedOut = error instanceof RequestTimeoutError;
      if (timedOut && action === "accept") {
        timedOutAccepts.set(orderId, idempotencyKey);
        if (!state.orders[orderId]) unlistedAccepts.add(orderId);
      }
      log(timedOut ? "timeout" : "failed");
      return { ok: false, reason: "failed", message: ORDER_MESSAGES.failed };
    } finally {
      // 멈춘 뒤에는 건드리지 않는다. 바로 다시 로그인했다면 새 세션의 요청 중 표시를 지우게 된다.
      if (!disposed) {
        deps.commit({ type: "request-finished", orderId });
        // 시간 초과가 나는 사이 서버가 이미 처리해 목록이 제조중이 됐다면 지금 바로 결과를 확인한다.
        void confirmTimedOutAccepts();
      }
    }
  }

  /** [재제조] (SPEC-remake 4 · 5장). 상태는 바꾸지 않는다. 같은 주문의 요청 중 잠금 · 멱등키 재사용은 changeStatus와 같다. */
  async function remake(
    orderId: string,
    { text, fault, reasonNo }: RemakeReason,
    items: RemakeItem[],
    snapshot?: Order,
  ): Promise<RemakeOutcome> {
    const state = deps.getState();
    const order = findOrder(state, orderId, snapshot);
    const reason = text.trim();
    // 기한(픽업완료 뒤 30분) 판단은 서버가 한다. 여기서는 상태만 본다.
    if (
      !reason ||
      items.length === 0 ||
      !order ||
      (order.status !== "ready" && order.status !== "picked-up")
    ) {
      return { ok: false, reason: "not-allowed" };
    }
    if (state.inFlight[orderId]) return { ok: false, reason: "busy" };
    deps.commit({ type: "request-started", orderId });
    // shortcut: 실패 뒤 사유 · 메뉴를 바꿔 다시 눌러도 같은 키다. 서버가 앞 요청을 처리했다면 기록(재고 포함)은 앞 값으로 한 번만 남고, 주문서는 새 사유로 나와 둘이 어긋날 수 있다. 백엔드 협의 때 다시 본다.
    const pressKey = `${orderId}:remake`;
    let idempotencyKey = retryKeys.get(pressKey);
    if (!idempotencyKey) {
      requestCounter += 1;
      idempotencyKey = `${pressKey}:${Date.now()}:${requestCounter}`;
      retryKeys.set(pressKey, idempotencyKey);
    }
    // 직접 입력한 글은 개인정보가 섞일 수 있어 로그에 남기지 않는다: 사유 번호만.
    const log = (result: RemakeLogResult) =>
      void logInfo(
        logMessages.remakeRequested(
          orderId,
          fault,
          reasonNo,
          {
            lines: items.length,
            total: items.reduce((n, i) => n + i.quantity, 0),
          },
          result,
        ),
      );
    try {
      const result = await withTimeout(
        deps.orderApi.requestRemake({
          orderId,
          items,
          reason,
          fault,
          idempotencyKey,
        }),
      );
      retryKeys.delete(pressKey);
      applyResponse(result.order, !!state.orders[orderId]);
      if (result.kind === "ok") {
        log("success");
        return { ok: true, order: result.order };
      }
      log("rejected");
      return {
        ok: false,
        reason: "rejected",
        message: ORDER_MESSAGES.remakeRejected,
      };
    } catch (error) {
      log(error instanceof RequestTimeoutError ? "timeout" : "failed");
      return { ok: false, reason: "failed", message: ORDER_MESSAGES.failed };
    } finally {
      if (!disposed) deps.commit({ type: "request-finished", orderId });
    }
  }

  return {
    start,
    stop,
    refresh,
    changeStatus: changeStatus as ChangeStatus,
    remake,
  };
}
