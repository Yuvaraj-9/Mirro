import { useCallback, useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { IndexeddbPersistence } from 'y-indexeddb';
import * as decoding from 'lib0/decoding';
import type {
  BoardEvent,
  BoardObject,
  BoardObjectType,
  BoardRole,
  OnlinePresenceUser,
  PresenceUserInfo,
  RemotePresence,
  User,
} from '../types/api';
import { OBJECT_DEFAULTS } from '../components/canvas/types';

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

const CURSOR_THROTTLE_MS = 40;
const MESSAGE_AI_BATCH = 100;
const MESSAGE_BOARD_EVENT = 101;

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
  onBoardEvent?: (event: BoardEvent) => void;
  onAuthRejected?: () => void;
}

export interface CreateObjectInput {
  id?: string;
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

export interface BatchObjectUpdate {
  id: string;
  changes: Partial<Omit<BoardObject, 'id'>>;
}

interface RawAwarenessState {
  user?: Partial<PresenceUserInfo>;
  cursor?: { x: number; y: number } | null;
  selectedIds?: unknown;
}

export function useBoardSync({
  boardId,
  token,
  user,
  myRole,
  onBoardEvent,
  onAuthRejected,
}: UseBoardSyncParams) {
  const onBoardEventRef = useRef<((event: BoardEvent) => void) | undefined>(
    onBoardEvent
  );
  onBoardEventRef.current = onBoardEvent;
  const onAuthRejectedRef = useRef<(() => void) | undefined>(onAuthRejected);
  onAuthRejectedRef.current = onAuthRejected;
  const [objects, setObjects] = useState<BoardObject[]>([]);
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>('connecting');
  const [isIndexedDbSynced, setIsIndexedDbSynced] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState<OnlinePresenceUser[]>([]);
  const [remotePresences, setRemotePresences] = useState<RemotePresence[]>([]);
  const [isSimulatedOffline, setIsSimulatedOffline] = useState(false);

  const [canUndoState, setCanUndoState] = useState(false);
  const [canRedoState, setCanRedoState] = useState(false);

  const [ydocState, setYdocState] = useState<Y.Doc | null>(null);
  const [providerState, setProviderState] = useState<WebsocketProvider | null>(
    null
  );

  const docRef = useRef<Y.Doc | null>(null);
  const providerRef = useRef<WebsocketProvider | null>(null);
  const idbRef = useRef<IndexeddbPersistence | null>(null);
  const undoManagerRef = useRef<Y.UndoManager | null>(null);

  // Cursor throttling refs
  const lastCursorSentAtRef = useRef<number>(0);
  const pendingCursorRef = useRef<{ x: number; y: number } | null | undefined>(
    undefined
  );
  const cursorTimerRef = useRef<number | null>(null);
  const lastSelectedIdsKeyRef = useRef<string>('');

  const canEdit = myRole === 'owner' || myRole === 'editor';

  useEffect(() => {
    if (!boardId || !token || !user || !myRole) {
      return;
    }

    setConnectionStatus('connecting');
    setIsIndexedDbSynced(false);
    setIsSimulatedOffline(false);
    setCanUndoState(false);
    setCanRedoState(false);
    lastSelectedIdsKeyRef.current = '';

    const ydoc = new Y.Doc();
    docRef.current = ydoc;
    setYdocState(ydoc);

    const yObjects = ydoc.getMap<Y.Map<unknown>>('objects');

    // Per-user UndoManager tracking ONLY local & future Day 5 ai-facilitator transactions
    const undoManager = new Y.UndoManager(yObjects, {
      trackedOrigins: new Set(['local', 'ai-facilitator']),
      captureTimeout: 500,
    });
    undoManagerRef.current = undoManager;

    const syncUndoStacks = () => {
      setCanUndoState(undoManager.undoStack.length > 0);
      setCanRedoState(undoManager.redoStack.length > 0);
    };

    undoManager.on('stack-item-added', syncUndoStacks);
    undoManager.on('stack-item-popped', syncUndoStacks);
    undoManager.on('stack-item-updated', syncUndoStacks);
    undoManager.on('stack-cleared', syncUndoStacks);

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

    // 1. Attach IndexedDB persistence immediately for instant offline load
    const idb = new IndexeddbPersistence(`mirro-board-${boardId}`, ydoc);
    idbRef.current = idb;
    idb.on('synced', () => {
      setIsIndexedDbSynced(true);
      syncObjectsToState();
    });

    // 2. Attach WebsocketProvider
    const provider = new WebsocketProvider(SYNC_WS_URL, boardId, ydoc, {
      params: { token },
    });
    providerRef.current = provider;
    setProviderState(provider);

    // Register custom MESSAGE_AI_BATCH (100) handler for single-step undoable AI edits
    provider.messageHandlers[MESSAGE_AI_BATCH] = (_encoder, decoder) => {
      try {
        const update = decoding.readVarUint8Array(decoder);
        undoManager.stopCapturing();
        Y.applyUpdate(ydoc, update, 'ai-facilitator');
        undoManager.stopCapturing();
      } catch (err) {
        console.error('[useBoardSync] Failed applying AI batch 100:', err);
      }
    };

    // Register custom MESSAGE_BOARD_EVENT (101) handler for live comments, notifications, version restores & AI progress
    provider.messageHandlers[MESSAGE_BOARD_EVENT] = (_encoder, decoder) => {
      try {
        const raw = decoding.readVarString(decoder);
        const evt = JSON.parse(raw) as BoardEvent;
        onBoardEventRef.current?.(evt);
      } catch (err) {
        console.error('[useBoardSync] Failed decoding board event 101:', err);
      }
    };

    let hasEverConnected = false;
    let consecutiveFailedHandshakes = 0;

    provider.on(
      'status',
      (event: { status: 'connected' | 'connecting' | 'disconnected' }) => {
        if (event.status === 'connected') {
          hasEverConnected = true;
          consecutiveFailedHandshakes = 0;
        }
        setConnectionStatus(event.status);
      }
    );

    provider.on('connection-close', () => {
      if (!hasEverConnected && provider.shouldConnect) {
        consecutiveFailedHandshakes += 1;
        if (consecutiveFailedHandshakes >= 3) {
          // Stop infinite 401/403 WebSocket handshake retry spam
          provider.shouldConnect = false;
          provider.disconnect();
          setConnectionStatus('disconnected');
          onAuthRejectedRef.current?.();
        }
      }
    });

    // 3. Configure local Awareness state (user, cursor, selectedIds)
    const localColor = deterministicColor(user.id);
    provider.awareness.setLocalState({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        color: localColor,
        role: myRole,
      },
      cursor: null,
      selectedIds: [],
    });

    const handleBeforeUnload = () => {
      provider.awareness.setLocalState(null);
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    const syncAwarenessToState = (
      changes?: { added: number[]; updated: number[]; removed: number[] }
    ) => {
      // Skip unnecessary React re-renders when only our own local cursor/selection changed
      if (
        changes &&
        changes.added.length === 0 &&
        changes.removed.length === 0 &&
        changes.updated.length === 1 &&
        changes.updated[0] === ydoc.clientID
      ) {
        return;
      }

      const states = provider.awareness.getStates();
      const uniquePeers = new Map<string, OnlinePresenceUser>();
      const remotes: RemotePresence[] = [];

      states.forEach((raw, clientId) => {
        const state = raw as RawAwarenessState;
        const u = state?.user;
        if (!u || typeof u.id !== 'string') return;

        const userInfo: PresenceUserInfo = {
          id: u.id,
          name: u.name || 'Collaborator',
          email: typeof u.email === 'string' ? u.email : undefined,
          color: u.color || deterministicColor(u.id),
          role: (u.role as BoardRole) || 'viewer',
        };

        const dedupKey = userInfo.id || userInfo.email || userInfo.name;
        if (!uniquePeers.has(dedupKey) || clientId === ydoc.clientID) {
          uniquePeers.set(dedupKey, {
            clientId,
            ...userInfo,
          });
        }

        if (clientId !== ydoc.clientID) {
          const cursor =
            state.cursor &&
            typeof state.cursor.x === 'number' &&
            typeof state.cursor.y === 'number'
              ? { x: state.cursor.x, y: state.cursor.y }
              : null;

          const selectedIds = Array.isArray(state.selectedIds)
            ? state.selectedIds.filter(
                (item): item is string => typeof item === 'string'
              )
            : [];

          remotes.push({
            clientId,
            user: userInfo,
            cursor,
            selectedIds,
          });
        }
      });

      setOnlineUsers(Array.from(uniquePeers.values()));
      setRemotePresences(remotes);
    };

    provider.awareness.on('change', syncAwarenessToState);
    syncAwarenessToState();
    syncObjectsToState();

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (cursorTimerRef.current !== null) {
        window.clearTimeout(cursorTimerRef.current);
        cursorTimerRef.current = null;
      }
      pendingCursorRef.current = undefined;
      undoManager.off('stack-item-added', syncUndoStacks);
      undoManager.off('stack-item-popped', syncUndoStacks);
      undoManager.off('stack-item-updated', syncUndoStacks);
      undoManager.off('stack-cleared', syncUndoStacks);
      undoManager.destroy();
      yObjects.unobserveDeep(syncObjectsToState);
      provider.awareness.setLocalState(null);
      provider.awareness.off('change', syncAwarenessToState);
      provider.destroy();
      void idb.destroy();
      ydoc.destroy();
      undoManagerRef.current = null;
      providerRef.current = null;
      idbRef.current = null;
      docRef.current = null;
      setProviderState(null);
      setYdocState(null);
    };
  }, [boardId, token, user?.id, user?.name, myRole]);

  const stopCapturing = useCallback(() => {
    undoManagerRef.current?.stopCapturing();
  }, []);

  const undo = useCallback(() => {
    if (!canEdit) return;
    undoManagerRef.current?.undo();
  }, [canEdit]);

  const redo = useCallback(() => {
    if (!canEdit) return;
    undoManagerRef.current?.redo();
  }, [canEdit]);

  const createObject = useCallback(
    (input: CreateObjectInput): string | null => {
      const ydoc = docRef.current;
      if (!ydoc || !canEdit || !user) return null;

      const id = input.id ?? generateUuid();
      const now = Date.now();
      const type = input.type;
      const defaults = OBJECT_DEFAULTS[type];
      const yObjects = ydoc.getMap<Y.Map<unknown>>('objects');

      undoManagerRef.current?.stopCapturing();
      ydoc.transact(() => {
        const yObj = new Y.Map<unknown>();
        yObj.set('id', id);
        yObj.set('type', type);
        yObj.set('x', Math.round(input.x ?? 100));
        yObj.set('y', Math.round(input.y ?? 100));
        yObj.set('w', Math.round(input.w ?? defaults.w));
        yObj.set('h', Math.round(input.h ?? defaults.h));
        yObj.set('text', input.text ?? defaults.defaultText);
        yObj.set('color', input.color ?? defaults.color);
        yObj.set('fromId', input.fromId ?? null);
        yObj.set('toId', input.toId ?? null);
        yObj.set('points', input.points ?? null);
        yObj.set('parentId', input.parentId ?? null);
        yObj.set('zIndex', input.zIndex ?? now);
        yObj.set('createdBy', user.id);
        yObj.set('updatedAt', now);
        yObjects.set(id, yObj);
      }, 'local');
      undoManagerRef.current?.stopCapturing();

      return id;
    },
    [canEdit, user]
  );

  const createObjectsBatch = useCallback(
    (inputs: CreateObjectInput[]): string[] => {
      const ydoc = docRef.current;
      if (!ydoc || !canEdit || !user || inputs.length === 0) return [];

      const yObjects = ydoc.getMap<Y.Map<unknown>>('objects');
      const createdIds: string[] = [];
      const now = Date.now();

      undoManagerRef.current?.stopCapturing();
      ydoc.transact(() => {
        for (const input of inputs) {
          const id = input.id ?? generateUuid();
          const defaults = OBJECT_DEFAULTS[input.type];
          const yObj = new Y.Map<unknown>();
          yObj.set('id', id);
          yObj.set('type', input.type);
          yObj.set('x', Math.round(input.x ?? 100));
          yObj.set('y', Math.round(input.y ?? 100));
          yObj.set('w', Math.round(input.w ?? defaults.w));
          yObj.set('h', Math.round(input.h ?? defaults.h));
          yObj.set('text', input.text ?? defaults.defaultText);
          yObj.set('color', input.color ?? defaults.color);
          yObj.set('fromId', input.fromId ?? null);
          yObj.set('toId', input.toId ?? null);
          yObj.set('points', input.points ?? null);
          yObj.set('parentId', input.parentId ?? null);
          yObj.set('zIndex', input.zIndex ?? now);
          yObj.set('createdBy', user.id);
          yObj.set('updatedAt', now);
          yObjects.set(id, yObj);
          createdIds.push(id);
        }
      }, 'local');
      undoManagerRef.current?.stopCapturing();

      return createdIds;
    },
    [canEdit, user]
  );

  const updateObject = useCallback(
    (objectId: string, partial: Partial<Omit<BoardObject, 'id'>>) => {
      const ydoc = docRef.current;
      if (!ydoc || !canEdit) return;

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
    [canEdit]
  );

  const updateObjectsBatch = useCallback(
    (updates: BatchObjectUpdate[]) => {
      const ydoc = docRef.current;
      if (!ydoc || !canEdit || updates.length === 0) return;

      const yObjects = ydoc.getMap<Y.Map<unknown>>('objects');
      const now = Date.now();

      ydoc.transact(() => {
        for (const { id, changes } of updates) {
          const yObj = yObjects.get(id);
          if (!yObj) continue;
          for (const [key, value] of Object.entries(changes)) {
            if (key === 'id' || value === undefined) continue;
            yObj.set(key, value);
          }
          yObj.set('updatedAt', now);
        }
      }, 'local');
    },
    [canEdit]
  );

  const deleteObjects = useCallback(
    (ids: string[]) => {
      const ydoc = docRef.current;
      if (!ydoc || !canEdit || ids.length === 0) return;

      const yObjects = ydoc.getMap<Y.Map<unknown>>('objects');
      undoManagerRef.current?.stopCapturing();
      ydoc.transact(() => {
        for (const id of ids) {
          if (yObjects.has(id)) {
            yObjects.delete(id);
          }
        }
      }, 'local');
      undoManagerRef.current?.stopCapturing();
    },
    [canEdit]
  );

  const deleteObject = useCallback(
    (objectId: string) => {
      deleteObjects([objectId]);
    },
    [deleteObjects]
  );

  const updateCursor = useCallback(
    (worldPos: { x: number; y: number } | null) => {
      const provider = providerRef.current;
      if (!provider) return;

      const rounded =
        worldPos !== null
          ? { x: Math.round(worldPos.x), y: Math.round(worldPos.y) }
          : null;

      const now = performance.now();
      const elapsed = now - lastCursorSentAtRef.current;

      if (elapsed >= CURSOR_THROTTLE_MS || rounded === null) {
        if (cursorTimerRef.current !== null) {
          window.clearTimeout(cursorTimerRef.current);
          cursorTimerRef.current = null;
        }
        pendingCursorRef.current = undefined;
        lastCursorSentAtRef.current = now;
        provider.awareness.setLocalStateField('cursor', rounded);
      } else {
        pendingCursorRef.current = rounded;
        if (cursorTimerRef.current === null) {
          cursorTimerRef.current = window.setTimeout(() => {
            cursorTimerRef.current = null;
            if (pendingCursorRef.current !== undefined && providerRef.current) {
              lastCursorSentAtRef.current = performance.now();
              providerRef.current.awareness.setLocalStateField(
                'cursor',
                pendingCursorRef.current
              );
              pendingCursorRef.current = undefined;
            }
          }, CURSOR_THROTTLE_MS - elapsed);
        }
      }
    },
    []
  );

  const updateSelection = useCallback((selectedIds: string[]) => {
    const provider = providerRef.current;
    if (!provider) return;

    const key = selectedIds.join(',');
    if (key === lastSelectedIdsKeyRef.current) return;
    lastSelectedIdsKeyRef.current = key;
    provider.awareness.setLocalStateField('selectedIds', selectedIds);
  }, []);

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
    ydoc: ydocState,
    provider: providerState,
    objects,
    connectionStatus,
    isIndexedDbSynced,
    onlineUsers,
    remotePresences,
    isSimulatedOffline,
    canEdit,
    canMutate: canEdit,
    canUndo: canEdit && canUndoState,
    canRedo: canEdit && canRedoState,
    undo,
    redo,
    stopCapturing,
    createObject,
    createObjectsBatch,
    updateObject,
    updateObjectsBatch,
    deleteObject,
    deleteObjects,
    updateCursor,
    updateSelection,
    toggleOfflineSimulation,
  };
}
