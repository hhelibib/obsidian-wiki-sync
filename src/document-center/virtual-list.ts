export interface VirtualWindow {
  start: number;
  end: number;
  offset: number;
  total: number;
  itemHeight: number;
  /** Total scrollable height for spacer/scrollbar sizing. */
  scrollHeight: number;
}

/** Compute a windowed slice for large lists. Pure helper; UI applies scrollTop. */
export function computeVirtualWindow(input: {
  total: number;
  scrollTop: number;
  viewportHeight: number;
  itemHeight: number;
  overscan?: number;
}): VirtualWindow {
  const itemHeight = Math.max(1, input.itemHeight);
  const overscan = input.overscan ?? 8;
  const total = Math.max(0, input.total);
  const scrollHeight = total * itemHeight;
  if (total === 0) return { start: 0, end: 0, offset: 0, total: 0, itemHeight, scrollHeight: 0 };
  const visible = Math.ceil(Math.max(1, input.viewportHeight) / itemHeight);
  const start = Math.max(0, Math.floor(Math.max(0, input.scrollTop) / itemHeight) - overscan);
  const end = Math.min(total, start + visible + overscan * 2);
  return { start, end, offset: start * itemHeight, total, itemHeight, scrollHeight };
}

export function sliceVirtualWindow<T>(items: readonly T[], window: VirtualWindow): T[] {
  return items.slice(window.start, window.end);
}
