// 위젯 창을 주 모니터 작업 영역(작업표시줄 제외)의 네 모서리 중 하나에 놓는 계산 (T06 스펙 3.1 · 11장 E, 위치 선택은 T10). 기본은 오른쪽 아래.
export const WIDGET_WIDTH = 340;
export const WIDGET_MARGIN = 16;
/** 위젯 창의 최소 높이(논리 px). 접힌 막대와 0장 펼친 위젯이 같은 높이를 써서 접고 펼 때 배경 박스가 들쭉날쭉하지 않게 한다 (T25). */
export const WIDGET_MIN_HEIGHT = 120;

export interface WorkArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const WIDGET_POSITIONS = [
  "top-right",
  "top-left",
  "bottom-right",
  "bottom-left",
] as const;
export type WidgetPosition = (typeof WIDGET_POSITIONS)[number];

/** 작업 영역은 실제 픽셀, 크기 · 여백은 논리 픽셀이라 배율(scale)로 맞춘다. 높이는 화면을 넘지 않게 자른다. */
export function widgetBounds(
  area: WorkArea,
  scale: number,
  contentHeight: number,
  position: WidgetPosition = "bottom-right",
): { logicalHeight: number; x: number; y: number } {
  const maxHeight = area.height / scale - 2 * WIDGET_MARGIN;
  const logicalHeight = Math.max(1, Math.min(contentHeight, maxHeight));
  return {
    logicalHeight,
    x: Math.round(
      position.endsWith("left")
        ? area.x + WIDGET_MARGIN * scale
        : area.x + area.width - (WIDGET_WIDTH + WIDGET_MARGIN) * scale,
    ),
    y: Math.round(
      position.startsWith("top")
        ? area.y + WIDGET_MARGIN * scale
        : area.y + area.height - (logicalHeight + WIDGET_MARGIN) * scale,
    ),
  };
}
