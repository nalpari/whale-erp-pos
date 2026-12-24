// 로그인 API의 인터페이스 · 오류 종류 · 모의 구현. 실제 구현은 auth-http.ts.
export type AccountType = "store" | "master";

export interface Session {
  accountType: AccountType;
  store: { id: number; code: string; name: string };
  accessToken: string;
  /** 접근 토큰이 남은 시간. 실제 API만 준다(서버 시계로 셈한 값). */
  accessTokenLifetimeMs?: number;
  /** 재발급 토큰. 실제 API는 두 계정 모두 주며, 없으면 갱신이 시작되지 않는다. 저장(자동 로그인)은 점포번호 계정만 한다. */
  refreshToken?: string;
}

/** 서버가 PC를 가리는 값과 PC 이름. */
export interface Device {
  uid: string;
  name: string;
}

export interface AuthApi {
  /** 점포번호 계정 로그인. 없으면(실제 API에 아직 없다) 점포번호 탭을 보이지 않는다. */
  loginWithStoreCode?(
    storeCode: string,
    password: string,
    device: Device,
  ): Promise<Session>;
  loginWithMaster(
    erpId: string,
    password: string,
    storeCode: string,
    device: Device,
  ): Promise<Session>;
  /** 저장된 재발급 토큰으로 다시 로그인한다 (자동 로그인). */
  resume(refreshToken: string): Promise<Session>;
  /** 서버의 이 접속을 끝낸다. */
  logout(): Promise<void>;
}

// 로그인 오류 (계획 6.2). 전송 실패는 TransportError · RequestTimeoutError다.
/** 아이디 · 비밀번호(또는 점포코드 · 비밀번호)가 틀렸을 때. */
export class InvalidCredentialsError extends Error {
  constructor() {
    super("아이디 또는 비밀번호 불일치");
    this.name = "InvalidCredentialsError";
  }
}

/** 픽업오더를 구독하지 않은 점포. */
export class NotSubscribedError extends Error {
  constructor() {
    super("픽업오더 미구독 점포");
    this.name = "NotSubscribedError";
  }
}

/** 웨일ERP 계정이 관리하지 않는 점포 (웨일ERP 탭). */
export class StoreNotManagedError extends Error {
  constructor() {
    super("계정이 관리하지 않는 점포");
    this.name = "StoreNotManagedError";
  }
}

/** 매장 프로그램 비밀번호가 설정되지 않은 점포 (점포번호 탭). */
export class PasswordNotSetError extends Error {
  constructor() {
    super("매장 프로그램 비밀번호 미설정");
    this.name = "PasswordNotSetError";
  }
}

/** 연속 실패로 서버가 잠근 상태. 잠금은 서버가 판단하고 화면은 문구만 보인다 (스펙 3.4). */
export class LoginLockedError extends Error {
  constructor() {
    super("로그인 잠김");
    this.name = "LoginLockedError";
  }
}

/** 접속이 끝났거나 재발급 토큰이 만료 · 폐기됐을 때. 자동 로그인에서는 이때만 저장된 토큰을 지운다 (스펙 4장). */
export class SessionExpiredError extends Error {
  constructor() {
    super("재발급 토큰 만료 · 폐기");
    this.name = "SessionExpiredError";
  }
}

/** 사용이 제한된 웨일ERP 계정. */
export class AccountUnavailableError extends Error {
  constructor() {
    super("사용 제한 계정");
    this.name = "AccountUnavailableError";
  }
}

/** 웨일ERP에서 비밀번호를 먼저 바꿔야 하는 계정. */
export class PasswordChangeRequiredError extends Error {
  constructor() {
    super("비밀번호 변경 필요");
    this.name = "PasswordChangeRequiredError";
  }
}

/** 서버에서 다른 처리와 겹쳤다. */
export class LoginBusyError extends Error {
  constructor() {
    super("로그인 겹침");
    this.name = "LoginBusyError";
  }
}

/** 요청 제한에 걸렸다. */
export class RateLimitedError extends Error {
  constructor() {
    super("요청 제한");
    this.name = "RateLimitedError";
  }
}

/** 서버가 요청 모양을 거절했다. 화면에는 연결 실패로 보이고 로그에서만 가린다. */
export class BadRequestError extends Error {
  constructor() {
    super("잘못된 요청");
    this.name = "BadRequestError";
  }
}

/** 서버 오류나 모르는 응답. */
export class ServerError extends Error {
  /** status: 응답 상태 코드. 로그에서 가리려고 고정 문구 뒤에 숫자만 붙인다. */
  readonly status?: number;
  constructor(status?: number) {
    super(status === undefined ? "서버 오류" : `서버 오류 (상태 ${status})`);
    this.name = "ServerError";
    this.status = status;
  }
}

// 모의 데이터: 개발 · 테스트용 시험 계정이다. 실제 고객 · 점포 정보가 아니다.
// codes: 오류 경우마다 하나씩 둔 시험용 점포코드 (스펙 5장).
export const MOCK_ACCOUNTS = {
  store: { storeCode: "ST000001", password: "1234" },
  master: {
    masterId: "master-demo",
    password: "demo1234!",
    storeCode: "ST000001",
  },
  codes: {
    notSubscribed: "ST000002",
    notManaged: "ST000003",
    passwordNotSet: "ST000004",
    locked: "ST000005",
  },
} as const;

// 모의 데이터: 시험 점포.
const MOCK_STORE = {
  id: 1,
  code: MOCK_ACCOUNTS.store.storeCode,
  name: "모의 점포 (개발용)",
};
const MOCK_REFRESH_TOKEN = "mock-refresh-token";

export interface MockAuthOptions {
  /** 응답까지 걸리는 시간. 기본 300ms. */
  delayMs?: number;
  /** true면 모든 요청을 네트워크 오류로 실패시킨다. 테스트에서 쓴다. */
  networkDown?: boolean;
}

export function createMockAuthApi(
  options: MockAuthOptions = {},
): Required<AuthApi> {
  const { delayMs = 300, networkDown = false } = options;

  function respond<T>(result: () => T): Promise<T> {
    return new Promise((resolve, reject) => {
      setTimeout(() => {
        if (networkDown) {
          reject(new Error("모의 서버 연결 실패"));
          return;
        }
        try {
          resolve(result());
        } catch (error) {
          reject(error);
        }
      }, delayMs);
    });
  }

  const storeSession = (): Session => ({
    accountType: "store",
    store: MOCK_STORE,
    accessToken: "mock-access-token",
    refreshToken: MOCK_REFRESH_TOKEN,
  });

  // 점포코드로 정해지는 오류. 두 탭이 같이 쓴다. 웨일ERP 탭만 StoreNotManagedError가 난다.
  function checkStoreCode(storeCode: string, kind: AccountType) {
    const { codes } = MOCK_ACCOUNTS;
    if (storeCode === codes.notSubscribed) throw new NotSubscribedError();
    if (storeCode === codes.locked) throw new LoginLockedError();
    if (kind === "master" && storeCode === codes.notManaged)
      throw new StoreNotManagedError();
    if (kind === "store" && storeCode === codes.passwordNotSet)
      throw new PasswordNotSetError();
  }

  return {
    // PC 값(device)은 모의 구현이 쓰지 않는다.
    loginWithStoreCode: (storeCode, password) =>
      respond(() => {
        checkStoreCode(storeCode, "store");
        const { store } = MOCK_ACCOUNTS;
        if (storeCode !== store.storeCode || password !== store.password) {
          throw new InvalidCredentialsError();
        }
        return storeSession();
      }),
    loginWithMaster: (erpId, password, storeCode) =>
      respond(() => {
        checkStoreCode(storeCode, "master");
        const { master } = MOCK_ACCOUNTS;
        if (
          erpId !== master.masterId ||
          password !== master.password ||
          storeCode !== master.storeCode
        ) {
          throw new InvalidCredentialsError();
        }
        return {
          accountType: "master",
          store: MOCK_STORE,
          accessToken: "mock-access-token",
        };
      }),
    resume: (refreshToken) =>
      respond(() => {
        if (refreshToken !== MOCK_REFRESH_TOKEN)
          throw new SessionExpiredError();
        return storeSession();
      }),
    // 화면이 답을 쓰지 않아 지연 없이 끝낸다.
    logout: () => Promise.resolve(),
  };
}
