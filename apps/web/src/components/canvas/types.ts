import type { BoardObjectType } from '../../types/api';

export type CanvasTool =
  | 'select'
  | 'hand'
  | 'sticky'
  | 'rect'
  | 'ellipse'
  | 'text'
  | 'connector'
  | 'frame';

export interface ViewportState {
  x: number;
  y: number;
  scale: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4.0;
export const ZOOM_STEP = 1.15;

export const OBJECT_DEFAULTS: Record<
  BoardObjectType,
  { w: number; h: number; color: string; defaultText: string }
> = {
  sticky: { w: 200, h: 160, color: '#FEF08A', defaultText: '' },
  rect: { w: 220, h: 120, color: '#DBEAFE', defaultText: '' },
  ellipse: { w: 200, h: 130, color: '#FCE7F3', defaultText: '' },
  text: { w: 220, h: 48, color: '#0F172A', defaultText: '' },
  frame: { w: 480, h: 320, color: '#F8FAFC', defaultText: 'Frame' },
  connector: { w: 0, h: 0, color: '#64748B', defaultText: '' },
};

export const CURATED_SWATCHES: Array<{ label: string; hex: string }> = [
  { label: 'Warm Yellow', hex: '#FEF08A' },
  { label: 'Sky Blue', hex: '#DBEAFE' },
  { label: 'Mint Green', hex: '#BBF7D0' },
  { label: 'Soft Rose', hex: '#FCE7F3' },
  { label: 'Lavender', hex: '#E9D5FF' },
  { label: 'Peach Coral', hex: '#FED7AA' },
  { label: 'Slate Ink', hex: '#1E293B' },
];

export function clampScale(scale: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
}

export function screenToWorld(
  screenX: number,
  screenY: number,
  viewport: ViewportState
): { x: number; y: number } {
  return {
    x: (screenX - viewport.x) / viewport.scale,
    y: (screenY - viewport.y) / viewport.scale,
  };
}

export function worldToScreen(
  worldX: number,
  worldY: number,
  viewport: ViewportState
): { x: number; y: number } {
  return {
    x: worldX * viewport.scale + viewport.x,
    y: worldY * viewport.scale + viewport.y,
  };
}
