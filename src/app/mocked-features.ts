// 아직 모의 서버로 도는 기능 (계획 4.1). 기능을 실제 API로 바꿀 때 create-apis.ts와 함께 여기서 뺀다.
// vite.config.ts도 읽으므로 다른 파일을 import하지 않는다.
export const MOCKED_FEATURES = [
  "order-settings",
  "store-status",
  "order-history",
  "soldout",
  "store-info",
  "store-number-login",
  "order-feed",
] as const;

// Rust는 주소 뒤에 경로를 그대로 붙여, 빈 호스트 · 공백 · 쿼리가 있으면 요청을 만들지 못한다.
const HTTPS = /^https:\/\/[^\s/?#@]+(\/[^\s?#]*)?$/;
// http는 토큰이 평문으로 나가므로 내 PC 서버만 받는다. api.rs의 target()과 같은 규칙이다.
const LOCAL_HTTP =
  /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/[^\s?#]*)?$/;

/** 서버 주소를 쓸 수 있는가. 주소 값은 빌드 출력에 남기지 않는다. */
export function isAllowedServerUrl(url: string, httpsOnly = false): boolean {
  return HTTPS.test(url) || (!httpsOnly && LOCAL_HTTP.test(url));
}

/** 매장용 빌드(POS_BUILD=store)를 막아야 하는 까닭. 비어 있으면 만들어도 된다 (계획 4.3). */
export function storeBuildProblems(
  apiBaseUrl: string,
  mocked: readonly string[] = MOCKED_FEATURES,
): string[] {
  const problems: string[] = [];
  if (mocked.length > 0)
    problems.push(`아직 모의인 기능이 있다: ${mocked.join(", ")}`);
  if (!apiBaseUrl) problems.push("서버 주소(POS_API_BASE_URL)가 없다");
  else if (!isAllowedServerUrl(apiBaseUrl, true))
    problems.push("서버 주소가 https 주소 모양이 아니다");
  return problems;
}
