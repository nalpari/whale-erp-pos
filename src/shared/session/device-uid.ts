// 이 PC를 서버가 가리는 값 (계획 6.4). 비밀값이 아니라 localStorage에 둔다.
import { errorSummary } from "../error-summary";

const KEY = "deviceUid";
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// 저장소가 막힌 PC에서도 그 실행 동안은 같은 PC로 보이게 메모리에도 둔다.
let cached: string | null = null;

// crypto.randomUUID()는 보안 출처에서만 된다(Linux 웹뷰의 tauri:// 가 그런지 보장이 없다). getRandomValues는 어디서나 된다.
export function randomUuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (v) => v.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function getDeviceUid(): string {
  if (cached) return cached;
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && UUID.test(saved)) return (cached = saved);
  } catch (error) {
    // 읽지 못하면 새로 만든다.
    console.error("[device-uid] 저장소 읽기 실패", errorSummary(error));
  }
  cached = randomUuid();
  try {
    localStorage.setItem(KEY, cached);
  } catch (error) {
    // 다음 실행에는 새 PC로 보일 뿐이고 로그인은 된다.
    console.error("[device-uid] 저장소 쓰기 실패", errorSummary(error));
  }
  return cached;
}
