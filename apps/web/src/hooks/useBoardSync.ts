import { useCallback, useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { IndexeddbPersistence } from 'y-indexeddb';
import type {
  BoardObject,
  BoardObjectType,
  BoardRole,
  OnlinePresenceUser,
  User,
} from '../types/api';

export type ConnectionStatus = 'connected' | 'connecting' | 'disconnected';

const SYNC_WS_URL = (
  import.meta.env.VITE_SYNC_URL || 'ws://localhost:4000'
).replace(/\/+$/, '');

const PRESENCE_PALETTE = [
  '#4F46E5',
  '#059669',
  '#D97706',
  '#DC2626',
  '#7C3AED',
  '#0284C7',
  '#DB2777',
  '#0D9488',
];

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

export function deterministicColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return PRESENCE_PALETTE[Math.abs(hash) % PRESENCE_PALETTE.length];
}

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

interface UseBoardSyncParams {
  boardId: string | null;
  token: string | null;
  user: User | null;
  myRole: BoardRole | null;
}

export interface CreateObjectInput {
  type: BoardObjectType;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  text?: string;
  color?: string;
  fromId?: string | null;
  toId?: string | null;
  points?: number[] | null;
  parentId?: string | null;
  zIndex?: number;
}

export function useBoardSync({
  boardId,
  token,
  user,
  myRole,
}: UseBoardSyncParams) {
  const [objects, setObjects] = useState<BoardObject[]>([]);
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>('connecting');
  const [isIndexedDbSynced, setIsIndexedDbSynced] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState<OnlinePresenceUser[]>([]);
  const [isSimulatedOffline, setIsSimulatedOffline] = useState(false);

  const docRef = useRef<Y.Doc | null>(null);
  const providerRef = useRef<WebsocketProvider | null>(null);
  const idbRef = useRef<IndexeddbPersistence | null>(null);

  const canMutate = myRole === 'owner' || myRole === 'editor';

  useEffect(() => {
    if (!boardId || !token || !user || !myRole) {
      return;
    }

    setConnectionStatus('connecting');
    setIsIndexedDbSynced(false);
    setIsSimulatedOffline(false);

    const ydoc = new Y.Doc();
    docRef.current = ydoc;

    const yObjects = ydoc.getMap<Y.Map<unknown>>('objects');

    const syncObjectsToState = () => {
      const next: BoardObject[] = [];
      yObjects.forEach((yObj) => {
        if (yObj instanceof Y.Map) {
          const json = yObj.toJSON() as BoardObject;
          if (json && typeof json.id === 'string') {
            next.push(json);
          }
        }
      });
      next.sort((a, b) => {
        const zDiff = (a.zIndex ?? 0) - (b.zIndex ?? 0);
        return zDiff !== 0 ? zDiff : a.id.localeCompare(b.id);
      });
      setObjects(next);
    };

    yObjects.observeDeep(syncObjectsToState);

    // 1. Attach IndexedDB persistence immediately so cached offline data renders right away
    const idb = new IndexeddbPersistence(`mirro-board-${boardId}`, ydoc);
    idbRef.current = idb;
    idb.on('synced', () => {
      setIsIndexedDbSynced(true);
      syncObjectsToState();
    });

    // 2. Attach WebsocketProvider with JWT token query parameter
    const provider = new WebsocketProvider(SYNC_WS_URL, boardId, ydoc, {
      params: { token },
    });
    providerRef.current = provider;

    provider.on(
      'status',
      (event: { status: 'connected' | 'connecting' | 'disconnected' }) => {
        setConnectionStatus(event.status);
      }
    );

    // 3. Configure local Awareness state
    provider.awareness.setLocalStateField('user', {
      id: user.id,
      name: user.name,
      color: deterministicColor(user.id),
      role: myRole,
    });

    const syncAwarenessToState = () => {
      const states = provider.awareness.getStates();
      const peers: OnlinePresenceUser[] = [];
      states.forEach((state, clientId) => {
        const u = (state as { user?: Omit<OnlinePresenceUser, 'clientId'> })
          ?.user;
        if (u && typeof u.id === 'string') {
          peers.push({
            clientId,
            id: u.id,
            name: u.name || 'Collaborator',
            color: u.color || deterministicColor(u.id),
            role: u.role || 'viewer',
          });
        }
      });
      setOnlineUsers(peers);
    };

    provider.awareness.on('change', syncAwarenessToState);
    syncAwarenessToState();
    syncObjectsToState();

    return () => {
      yObjects.unobserveDeep(syncObjectsToState);
      provider.awareness.off('change', syncAwarenessToState);
      provider.destroy();
      void idb.destroy();
      ydoc.destroy();
      providerRef.current = null;
      idbRef.current = null;
      docRef.current = null;
    };
  }, [boardId, token, user?.id, user?.name, myRole]);

  const createObject = useCallback(
    (input: CreateObjectInput): string | null => {
      const ydoc = docRef.current;
      if (!ydoc || !canMutate || !user) return null;

      const id = generateUuid();
      const now = Date.now();
      const type = input.type;
      const yObjects = ydoc.getMap<Y.Map<unknown>>('objects');

      ydoc.transact(() => {
        const yObj = new Y.Map<unknown>();
        yObj.set('id', id);
        yObj.set('type', type);
        yObj.set('x', input.x ?? Math.round(80 + Math.random() * 320));
        yObj.set('y', input.y ?? Math.round(80 + Math.random() * 240));
        yObj.set('w', input.w ?? DEFAULT_WIDTH[type]);
        yObj.set('h', input.h ?? DEFAULT_HEIGHT[type]);
        yObj.set('text', input.text ?? '');
        yObj.set('color', input.color ?? DEFAULT_COLOR[type]);
        yObj.set('fromId', input.fromId ?? null);
        yObj.set('toId', input.toId ?? null);
        yObj.set('points', input.points ?? null);
        yObj.set('parentId', input.parentId ?? null);
        yObj.set('zIndex', input.zIndex ?? now);
        yObj.set('createdBy', user.id);
        yObj.set('updatedAt', now);
        yObjects.set(id, yObj);
      }, 'local');

      return id;
    },
    [canMutate, user]
  );

  const updateObject = useCallback(
    (objectId: string, partial: Partial<Omit<BoardObject, 'id'>>) => {
      const ydoc = docRef.current;
      if (!ydoc || !canMutate) return;

      const yObjects = ydoc.getMap<Y.Map<unknown>>('objects');
      const yObj = yObjects.get(objectId);
      if (!yObj) return;

      const now = Date.now();
      ydoc.transact(() => {
        for (const [key, value] of Object.entries(partial)) {
          if (key === 'id' || value === undefined) continue;
          yObj.set(key, value);
        }
        yObj.set('updatedAt', now);
      }, 'local');
    },
    [canMutate]
  );

  const deleteObject = useCallback(
    (objectId: string) => {
      const ydoc = docRef.current;
      if (!ydoc || !canMutate) return;

      const yObjects = ydoc.getMap<Y.Map<unknown>>('objects');
      if (!yObjects.has(objectId)) return;

      ydoc.transact(() => {
        yObjects.delete(objectId);
      }, 'local');
    },
    [canMutate]
  );

  const toggleOfflineSimulation = useCallback(() => {
    const provider = providerRef.current;
    if (!provider) return;

    if (isSimulatedOffline) {
      setIsSimulatedOffline(false);
      setConnectionStatus('connecting');
      provider.connect();
    } else {
      setIsSimulatedOffline(true);
      provider.disconnect();
      setConnectionStatus('disconnected');
    }
  }, [isSimulatedOffline]);

  return {
    objects,
    connectionStatus,
    isIndexedDbSynced,
    onlineUsers,
    isSimulatedOffline,
    canMutate,
    createObject,
    updateObject,
    deleteObject,
    toggleOfflineSimulation,
  };
}
