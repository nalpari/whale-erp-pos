// 위젯 문구. 상태 글자 · 버튼 글자는 주문접수 화면(T04)과 같은 값을 쓴다.
export const WIDGET_TEXTS = {
  title: "새 주문 알림",
  /** 위젯과 본 창의 연결이 계속 실패했을 때 (사용자 결정 A-2). */
  useMainWindow: "본 화면에서 처리해 주세요",
  /** 카드가 0장일 때 펼친 위젯에 보이는 한 줄 (T25). */
  empty: "들어온 주문이 없습니다",
  closeCard: "이 주문 닫기",
  cancel: "주문취소",
  collapse: "접기",
  expand: "펼치기",
  /** 접힌 막대 머리 아래 줄. N은 「완료 취소」 카드를 뺀 카드 수 (T25). */
  collapsed: (n: number) => `${n}건`,
  /** 위젯 머리 · 접힌 막대의 주문받기 상태 표시. 보이기만 한다 (T25). */
  acceptingOn: "주문받기 ON",
  acceptingOff: "주문받기 OFF",
  /** 화면 받기를 포기한 안내 줄의 [닫기] (회복하면 다시 뜬다). */
  closeFailure: "닫기",
  pickedUp: "픽업완료",
  unprinted: "미출력",
  moreItems: (n: number) => `+ 외 ${n}개`,
} as const;
