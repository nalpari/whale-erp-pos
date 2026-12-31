// 점포의 주문받기 · 연결 신호 · 종료 알림 (SPEC-order-sync 3.4 · 3.5). 두 층이다.
// - StoreStatusWire: 서버에 한 번 보내는 것. 실제(store-status-http.ts)와 모의(orders.ts)가 있다.
// - StoreStatusApi: 화면이 쓰는 것. 실행 ID, 409 회복, 멈춤 · 정지를 여기 한 곳에서 다룬다.
import { logInfo } from "../log/log";
import { logMessages } from "../log/log-messages";
import { randomUuid } from "../session/device-uid";
import { withTimeout } from "./with-timeout";

export type AutoOffReason = "UNACCEPTED_STREAK";

export interface AcceptanceState {
  /** 서버가 저장한 주문받기 값. */
  accepting: boolean;
  /** 자동으로 꺼진 이유. 사람이 켜거나 껐으면 null. */
  autoOffReason: AutoOffReason | null;
  /** 서버의 현재 시각(ms). 읽을 수 없으면 없다. */
  serverTime?: number;
}

/** 서버가 이미 끝난 실행이라고 답했다 (409 RUN_ENDED). */
export class RunEndedError extends Error {
  constructor() {
    super("이미 끝난 실행");
    this.name = "RunEndedError";
  }
}

export interface StoreStatusWire {
  heartbeat(runUid: string): Promise<AcceptanceState>;
  setAccepting(runUid: string, accepting: boolean): Promise<AcceptanceState>;
  close(runUid: string): Promise<void>;
}

/** "stopped": 로그아웃 · 종료로 멈췄다. "halted": 409를 회복하지 못해 정지했다. 둘 다 보내지 않았거나 답을 버렸다. */
export type HeartbeatOutcome =
  /** overlappedToggle: 켜기 · 끄기와 겹친 신호라 주문받기 값 · 이유를 믿지 않는다. */
  | (AcceptanceState & {
      overlappedToggle?: true;
      /** 409로 새 실행 ID를 만든 뒤 처음 성공한 신호다. */
      recovered?: true;
    })
  | "stopped"
  | "halted";

export interface StoreStatusApi {
  /** 새 실행 ID. 멈춤 · 정지 · 진행 중 신호를 지운다 (로그인 · 자동 로그인 · 다시시작 실패). */
  begin(): void;
  /** 신호와 재전송을 멈춘다. 서버에는 보내지 않는다 (로그아웃 · 만료). */
  end(): void;
  heartbeat(): Promise<HeartbeatOutcome>;
  /** 저장된 값을 돌려준다. 실패하면 예외를 던진다. */
  setAcceptingOrders(accepting: boolean): Promise<AcceptanceState>;
  /** 먼저 멈춘 뒤 종료 알림을 한 번 보낸다. */
  close(): Promise<void>;
  /** 정지가 된 순간 한 번 알린다. 반환값은 해제 함수. */
  onHalted(listener: () => void): () => void;
}

// 409 때문에 새 실행 ID를 만드는 것이 이 시간 안에 이만큼째가 되면 만들지 않고 정지한다 (2026-12-31 사용자 B-1).
const RECOVERY_WINDOW_MS = 5 * 60_000;
const RECOVERY_LIMIT = 3;

export function createStoreStatusApi(wire: StoreStatusWire): StoreStatusApi {
  let runUid = randomUuid();
  let generation = 0;
  let stopped = false;
  let halted = false;
  let renewals: number[] = [];
  // 새 실행 ID를 만든 뒤 아직 답을 화면에 넘기지 못했다. 재전송의 답을 잃어도 다음 신호가 알린다.
  let recovering = false;
  let pending: Promise<HeartbeatOutcome> | null = null;
  // 신호와 켜기 · 끄기는 한 줄로 세우지 않는다 (느린 신호가 토글을 늦춘다). 대신 겹쳤는지를 번호로 안다.
  let toggleSeq = 0;
  let togglesInFlight = 0;
  const listeners = new Set<() => void>();

  function halt(why: "resent" | "limit") {
    if (halted) return;
    halted = true;
    void logInfo(logMessages.heartbeatHalted(why));
    listeners.forEach((listener) => listener());
  }

  function renew(): boolean {
    const now = Date.now();
    renewals = renewals.filter((at) => now - at < RECOVERY_WINDOW_MS);
    if (renewals.length >= RECOVERY_LIMIT - 1) {
      halt("limit");
      return false;
    }
    renewals.push(now);
    runUid = randomUuid();
    recovering = true;
    void logInfo(logMessages.runRenewed());
    return true;
  }

  /** 409면 새 실행 ID로 한 번만 다시 보낸다. 10초는 다시 보내는 것까지 합친 시간이다. */
  async function send<T>(request: (id: string) => Promise<T>): Promise<T> {
    const sentBy = generation;
    let abandoned = false;
    const isStale = () => stopped || sentBy !== generation;
    const attempt = async () => {
      const sent = runUid;
      try {
        return await request(sent);
      } catch (error) {
        if (!(error instanceof RunEndedError)) throw error;
        // 로그아웃 · 다시 로그인 · 시간 초과 뒤의 늦은 409는 다시 보내지 않는다.
        if (abandoned || isStale() || halted) throw error;
        // 다른 요청이 이미 새로 만들었으면 그 ID로 보내기만 한다.
        if (sent === runUid && !renew()) throw error;
        try {
          return await request(runUid);
        } catch (again) {
          if (again instanceof RunEndedError && !abandoned && !isStale())
            halt("resent");
          throw again;
        }
      }
    };
    try {
      return await withTimeout(attempt());
    } finally {
      abandoned = true;
    }
  }

  return {
    begin() {
      runUid = randomUuid();
      generation += 1;
      stopped = false;
      halted = false;
      renewals = [];
      recovering = false;
      pending = null;
      togglesInFlight = 0;
    },
    end() {
      stopped = true;
    },
    heartbeat() {
      if (stopped) return Promise.resolve("stopped");
      if (halted) return Promise.resolve("halted");
      if (pending) return pending;
      const sentBy = generation;
      const sentSeq = toggleSeq;
      const outcome = (result: () => HeartbeatOutcome) => {
        if (stopped || sentBy !== generation) return "stopped";
        return halted ? "halted" : result();
      };
      let used = "";
      const request: Promise<HeartbeatOutcome> = send((id) => {
        used = id;
        return wire.heartbeat(id);
      })
        .then(
          (value) =>
            outcome(() => {
              // 버리는 신호는 표시를 남겨 다음 신호가 알리게 한다.
              if (togglesInFlight > 0 || toggleSeq !== sentSeq) {
                return { ...value, overlappedToggle: true };
              }
              if (!recovering || used !== runUid) return value;
              recovering = false;
              return { ...value, recovered: true };
            }),
          (error: unknown) =>
            outcome(() => {
              throw error;
            }),
        )
        .finally(() => {
          if (pending === request) pending = null;
        });
      pending = request;
      return request;
    },
    setAcceptingOrders(accepting) {
      if (stopped || halted) {
        return Promise.reject(new Error("연결 신호가 멈춰 보내지 않음"));
      }
      const sentBy = generation;
      toggleSeq += 1;
      togglesInFlight += 1;
      let used = "";
      return send((id) => {
        used = id;
        return wire.setAccepting(id, accepting);
      })
        .then((saved) => {
          // 신호와 같게: 그 사이 멈춤 · 정지 · 새 실행이면 늦은 성공을 화면에 넘기지 않는다.
          if (stopped || halted || sentBy !== generation) {
            throw new Error("연결 신호가 멈춰 답을 버림");
          }
          // 지금 실행으로 저장된 값은 점원이 누른 값이라 알릴 것이 없다.
          if (used === runUid) recovering = false;
          return saved;
        })
        .finally(() => {
          // 앞 접속의 토글은 새 접속의 겹침 판단에 끼지 않는다.
          if (sentBy !== generation) return;
          toggleSeq += 1;
          togglesInFlight -= 1;
        });
    },
    close() {
      stopped = true;
      return withTimeout(wire.close(runUid));
    },
    onHalted(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export interface MockStoreStatusOptions {
  /** 응답까지 걸리는 시간. 기본 300ms (스펙 3장). */
  delayMs?: number;
  /** true를 돌려주면 그 켜기 · 끄기를 실패시킨다. 테스트에서 실패를 만들 때 쓴다. */
  shouldFail?: (accepting: boolean) => boolean;
}

/** 서버 규칙 없이 보낸 값만 기억하는 가짜. 서버 규칙까지 흉내 내는 것은 orders.ts의 모의 서버다. */
export function createMockStoreStatusApi(
  options: MockStoreStatusOptions = {},
): StoreStatusApi {
  const { delayMs = 300, shouldFail = () => false } = options;
  let accepting = false;
  const answer = (fail = false) =>
    new Promise<AcceptanceState>((resolve, reject) => {
      setTimeout(() => {
        if (fail) reject(new Error("모의 서버 요청 실패"));
        else
          resolve({ accepting, autoOffReason: null, serverTime: Date.now() });
      }, delayMs);
    });
  return createStoreStatusApi({
    heartbeat: () => answer(),
    setAccepting: (_runUid, next) => {
      if (shouldFail(next)) return answer(true);
      accepting = next;
      return answer();
    },
    close: async () => {
      await answer();
    },
  });
}
