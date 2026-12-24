// 화면 문구. 기획자 답변 · 화면정의서 원문 그대로 둔다 (스펙 3장). 테스트도 이 원문으로 확인한다.
export const INVALID_CREDENTIALS_MESSAGE =
  "! 아이디와 비밀번호가 올바르지 않습니다.";
export const NOT_SUBSCRIBED_MESSAGE =
  "픽업오더를 구독한 점포만 사용할 수 있습니다.";
export const STORE_NOT_MANAGED_MESSAGE =
  "이 계정으로 관리할 수 없는 점포입니다.";
export const PASSWORD_NOT_SET_MESSAGE =
  "웨일ERP 점포 상세에서 매장 프로그램 비밀번호를 먼저 설정해 주세요.";
export const LOCKED_MESSAGE =
  "로그인이 잠겼습니다. 5분 뒤에 다시 시도해 주세요.";
// 아래 셋은 API 문구와 같다. 화면은 서버의 message가 아니라 이 상수를 쓴다.
export const ACCOUNT_UNAVAILABLE_MESSAGE =
  "사용이 제한된 계정입니다. 관리자에게 문의해 주세요.";
export const PASSWORD_CHANGE_REQUIRED_MESSAGE =
  "웨일ERP에서 비밀번호를 먼저 변경해 주세요";
export const LOGIN_BUSY_MESSAGE =
  "다른 처리와 겹쳐 로그인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.";
// 화면정의서에 없는 문구 (2026-12-24 사용자 결정, 기획자 확인 대기).
export const RATE_LIMITED_MESSAGE =
  "로그인 시도가 많습니다. 잠시 뒤 다시 시도해 주세요.";
export const SESSION_EXPIRED_MESSAGE =
  "로그인이 만료되었습니다. 다시 로그인해 주세요.";
// 임시 문구 (스펙 3.4, 2026-11-16 결정). 서버 장애를 비밀번호 오류로 오해하지 않게 따로 둔다.
export const NETWORK_ERROR_MESSAGE =
  "서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.";

export const STORE_TAB_HINT =
  "점포코드와 매장 프로그램 비밀번호는 웨일ERP 점포 상세에서 확인할 수 있습니다.";
export const ERP_TAB_HINT =
  "아이디 · 비밀번호를 잊으셨나요? 웨일ERP에서 찾을 수 있습니다.";
