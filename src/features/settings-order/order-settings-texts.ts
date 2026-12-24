import type { PickupRange } from "../../shared/api/order-settings";

// 주문설정 화면 문구 (SPEC-settings-order 3 · 4 · 14장).
export const ORDER_SETTINGS_TEXTS = {
  title: "주문 처리 시간을 설정합니다.",
  autoCancel: {
    label: "접수하지 않은 주문을 자동으로 취소하는 시간",
    note: "이 시간 동안 접수하지 않으면 주문이 취소되고 고객에게 자동 환불됩니다.",
  },
  arrivalMin: {
    label: "고객이 고를 수 있는 가장 빠른 도착 시간",
    note: "고객 앱에는 이 시간부터 5분 단위로 보입니다.",
  },
  pickupRange: {
    label: "픽업번호를 매길 번호 범위",
    note: "키오스크 · 매대 주문 번호와 겹치지 않게 정합니다. 오늘 나간 픽업번호가 없으면 바로, 있으면 내일 0시부터 적용됩니다.",
    start: "시작 번호",
    end: "끝 번호",
    save: "저장",
    pending: ({ start, end }: PickupRange) =>
      `내일 0시부터 ${start} ~ ${end}로 바뀝니다.`,
    errors: {
      "out-of-range": "1부터 9999 사이로 정해 주세요.",
      "start-not-less": "시작 번호는 끝 번호보다 작아야 합니다.",
      "too-few": "100개 이상으로 정해 주세요.",
    },
  },
  minutes: (m: number) => `${m}분`,
  saved: "저장되었습니다",
  saveFailed: "처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.",
  loading: "설정을 불러오는 중입니다.",
  loadFailed: "설정을 불러오지 못했습니다.",
  retry: "다시 시도",
} as const;

export const KEYPAD_TEXTS = {
  clear: "지우기",
  confirm: "확인",
  cancel: "취소",
} as const;
