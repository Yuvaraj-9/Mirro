import * as Y from 'yjs';
import { v4 as uuidv4 } from 'uuid';

export const VALID_OBJECT_TYPES = [
  'sticky',
  'rect',
  'ellipse',
  'text',
  'connector',
  'frame',
] as const;

export type BoardObjectType = (typeof VALID_OBJECT_TYPES)[number];

export type BoardRole = 'owner' | 'editor' | 'commenter' | 'viewer';

export interface BoardObjectRecord {
  id: string;
  type: BoardObjectType;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  color: string;
  fromId: string | null;
  toId: string | null;
  points: number[] | null;
  parentId: string | null;
  zIndex: number;
  createdBy: string;
  updatedAt: number;
  [extraKey: string]: unknown;
}

const DEFAULT_WIDTH: Record<BoardObjectType, number> = {
  sticky: 200,
  rect: 200,
  ellipse: 200,
  text: 200,
  frame: 400,
  connector: 0,
};

const DEFAULT_HEIGHT: Record<BoardObjectType, number> = {
  sticky: 150,
  rect: 150,
  ellipse: 150,
  text: 60,
  frame: 300,
  connector: 0,
};

const DEFAULT_COLOR: Record<BoardObjectType, string> = {
  sticky: '#FEF08A',
  rect: '#DBEAFE',
  ellipse: '#FCE7F3',
  text: '#1E293B',
  connector: '#64748B',
  frame: '#F8FAFC',
};

const CANONICAL_KEYS = new Set([
  'id',
  'type',
  'x',
  'y',
  'w',
  'h',
  'text',
  'color',
  'fromId',
  'toId',
  'points',
  'parentId',
  'zIndex',
  'createdBy',
  'updatedAt',
]);

export function isValidObjectType(val: unknown): val is BoardObjectType {
  return (
    typeof val === 'string' &&
    (VALID_OBJECT_TYPES as readonly string[]).includes(val)
  );
}

export function getObjectsMap(doc: Y.Doc): Y.Map<Y.Map<unknown>> {
  return doc.getMap<Y.Map<unknown>>('objects');
}

export function serializeYObject(yObj: Y.Map<unknown>): BoardObjectRecord {
  return yObj.toJSON() as BoardObjectRecord;
}

export function buildYObjectFromPayload(
  payload: Record<string, unknown>
): { id: string; yObj: Y.Map<unknown> } {
  if (!isValidObjectType(payload.type)) {
    throw new Error(
      `Invalid object type '${String(payload.type)}'. Must be one of: ${VALID_OBJECT_TYPES.join(', ')}`
    );
  }

  const type = payload.type;
  const now = Date.now();
  const id =
    typeof payload.id === 'string' && payload.id.trim().length > 0
      ? payload.id.trim()
      : uuidv4();

  const yObj = new Y.Map<unknown>();
  yObj.set('id', id);
  yObj.set('type', type);
  yObj.set(
    'x',
    typeof payload.x === 'number' && Number.isFinite(payload.x) ? payload.x : 0
  );
  yObj.set(
    'y',
    typeof payload.y === 'number' && Number.isFinite(payload.y) ? payload.y : 0
  );
  yObj.set(
    'w',
    typeof payload.w === 'number' && Number.isFinite(payload.w)
      ? payload.w
      : DEFAULT_WIDTH[type]
  );
  yObj.set(
    'h',
    typeof payload.h === 'number' && Number.isFinite(payload.h)
      ? payload.h
      : DEFAULT_HEIGHT[type]
  );
  yObj.set('text', typeof payload.text === 'string' ? payload.text : '');
  yObj.set(
    'color',
    typeof payload.color === 'string' && payload.color.length > 0
      ? payload.color
      : DEFAULT_COLOR[type]
  );
  yObj.set('fromId', typeof payload.fromId === 'string' ? payload.fromId : null);
  yObj.set('toId', typeof payload.toId === 'string' ? payload.toId : null);
  yObj.set('points', Array.isArray(payload.points) ? payload.points : null);
  yObj.set(
    'parentId',
    typeof payload.parentId === 'string' ? payload.parentId : null
  );
  yObj.set(
    'zIndex',
    typeof payload.zIndex === 'number' && Number.isFinite(payload.zIndex)
      ? payload.zIndex
      : now
  );
  yObj.set(
    'createdBy',
    typeof payload.createdBy === 'string' && payload.createdBy.length > 0
      ? payload.createdBy
      : 'system'
  );
  yObj.set('updatedAt', now);

  // Preserve any extra arbitrary keys passed via POST
  for (const [key, value] of Object.entries(payload)) {
    if (!CANONICAL_KEYS.has(key) && value !== undefined) {
      yObj.set(key, value);
    }
  }

  return { id, yObj };
}
