import type { BoardObjectRecord, CanvasBounds } from './types.js';

export function findEmptyCanvasOrigin(
  existingObjects: BoardObjectRecord[]
): { x: number; y: number } {
  const shapes = existingObjects.filter((o) => o.type !== 'connector');
  if (shapes.length === 0) {
    return { x: 100, y: 100 };
  }

  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;

  for (const obj of shapes) {
    const right = (obj.x || 0) + Math.max(40, obj.w || 200);
    const top = obj.y || 0;
    if (right > maxX) maxX = right;
    if (top < minY) minY = top;
  }

  if (!Number.isFinite(maxX) || !Number.isFinite(minY)) {
    return { x: 100, y: 100 };
  }

  return {
    x: Math.round(maxX + 140),
    y: Math.round(minY),
  };
}

export function computeBounds(
  boxes: Array<{ x: number; y: number; w: number; h: number }>
): CanvasBounds {
  if (boxes.length === 0) {
    return { x: 0, y: 0, w: 400, h: 300 };
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const b of boxes) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + Math.max(20, b.w));
    maxY = Math.max(maxY, b.y + Math.max(20, b.h));
  }

  return {
    x: Math.round(minX),
    y: Math.round(minY),
    w: Math.round(maxX - minX),
    h: Math.round(maxY - minY),
  };
}
