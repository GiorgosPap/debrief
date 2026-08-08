/**
 * Slice-and-dice treemap.
 *
 * Squarified layouts look nicer but need more code for little gain at the
 * scale of a session heatmap (tens of files, not thousands). Alternating
 * horizontal and vertical splits keeps large tiles readable and small ones
 * tucked into the remainder.
 */

export interface TreemapInput {
  id: string;
  weight: number;
}

export interface TreemapRect<T extends TreemapInput> {
  item: T;
  x: number;
  y: number;
  w: number;
  h: number;
}

export function layoutTreemap<T extends TreemapInput>(
  items: T[],
  width: number,
  height: number,
): TreemapRect<T>[] {
  const positive = items.filter((item) => item.weight > 0);
  if (!positive.length || width <= 0 || height <= 0) return [];

  const total = positive.reduce((sum, item) => sum + item.weight, 0);
  return split(positive, total, 0, 0, width, height, true);
}

function split<T extends TreemapInput>(
  items: T[],
  total: number,
  x: number,
  y: number,
  w: number,
  h: number,
  horizontal: boolean,
): TreemapRect<T>[] {
  if (!items.length) return [];
  if (items.length === 1) {
    return [{ item: items[0]!, x, y, w, h }];
  }

  // Cut near the middle of the weight mass so the first tile is never a sliver.
  let running = 0;
  let cut = 1;
  const half = total / 2;
  for (let index = 0; index < items.length - 1; index += 1) {
    running += items[index]!.weight;
    cut = index + 1;
    if (running >= half) break;
  }

  const leftItems = items.slice(0, cut);
  const rightItems = items.slice(cut);
  const leftWeight = leftItems.reduce((sum, item) => sum + item.weight, 0);
  const rightWeight = total - leftWeight;

  if (horizontal) {
    const leftW = w * (leftWeight / total);
    return [
      ...split(leftItems, leftWeight, x, y, leftW, h, false),
      ...split(rightItems, rightWeight, x + leftW, y, w - leftW, h, false),
    ];
  }

  const topH = h * (leftWeight / total);
  return [
    ...split(leftItems, leftWeight, x, y, w, topH, true),
    ...split(rightItems, rightWeight, x, y + topH, w, h - topH, true),
  ];
}
