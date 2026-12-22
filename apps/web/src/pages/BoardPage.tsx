import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRightLeft,
  Check,
  Circle,
  Database,
  Frame,
  Loader2,
  Lock,
  Pencil,
  Share2,
  Square,
  StickyNote,
  Trash2,
  Type,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api, ApiError } from '../lib/api';
import type { Board, BoardObjectType } from '../types/api';
import { RoleBadge } from '../components/RoleBadge';
import { ShareModal } from '../components/ShareModal';
import { useBoardSync } from '../hooks/useBoardSync';

const QUICK_ADD_TOOLS: Array<{
  type: BoardObjectType;
  label: string;
  defaultText: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { type: 'sticky', label: 'Sticky Note', defaultText: 'New sticky note', icon: StickyNote },
  { type: 'rect', label: 'Rectangle', defaultText: 'Process step', icon: Square },
  { type: 'ellipse', label: 'Ellipse', defaultText: 'Start / End', icon: Circle },
  { type: 'text', label: 'Text', defaultText: 'Heading label', icon: Type },
  { type: 'connector', label: 'Connector', defaultText: 'Flow link', icon: ArrowRightLeft },
  { type: 'frame', label: 'Frame', defaultText: 'Section Frame', icon: Frame },
];

export function BoardPage() {
  const { boardId } = useParams<{ boardId: string }>();
  const { user, token } = useAuth();

  const [board, setBoard] = useState<Board | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [savingTitle, setSavingTitle] = useState(false);
  const [titleError, setTitleError] = useState<string | null>(null);

  const [shareOpen, setShareOpen] = useState(false);

  const fetchBoard = useCallback(async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.boards.get(id);
      setBoard(data);
      setDraftTitle(data.title);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to load board or verify permissions.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (boardId) {
      void fetchBoard(boardId);
    }
  }, [boardId, fetchBoard]);

  const {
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
  } = useBoardSync({
    boardId: board?.id ?? null,
    token,
    user,
    myRole: board?.myRole ?? null,
  });

  const canEditBoard = board?.myRole === 'owner' || board?.myRole === 'editor';
  const isOwner = board?.myRole === 'owner';

  const saveTitle = async () => {
    if (!board || !canEditBoard) return;
    const trimmed = draftTitle.trim();
    if (!trimmed || trimmed === board.title) {
      setDraftTitle(board.title);
      setEditingTitle(false);
      return;
    }

    setSavingTitle(true);
    setTitleError(null);
    try {
      const updated = await api.boards.updateTitle(board.id, trimmed);
      setBoard(updated);
      setDraftTitle(updated.title);
      setEditingTitle(false);
    } catch (err) {
      setTitleError(err instanceof ApiError ? err.message : 'Failed to update board title');
      setDraftTitle(board.title);
      setEditingTitle(false);
    } finally {
      setSavingTitle(false);
    }
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void saveTitle();
    } else if (e.key === 'Escape') {
      if (board) setDraftTitle(board.title);
      setEditingTitle(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex items-center gap-2.5 text-sm font-medium text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
          <span>Loading board…</span>
        </div>
      </div>
    );
  }

  if (error || !board) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-lg font-semibold text-slate-900">Board Unavailable</h1>
          <p className="mt-1.5 text-sm text-slate-600">
            {error || 'Board could not be found.'}
          </p>
          <Link
            to="/"
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Dashboard</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-50">
      {/* Top Bar */}
      <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 shadow-sm">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Dashboard</span>
          </Link>

          <div className="h-5 w-px bg-slate-200" />

          {canEditBoard && editingTitle ? (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                autoFocus
                maxLength={255}
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                onBlur={() => void saveTitle()}
                onKeyDown={handleTitleKeyDown}
                aria-label="Edit board title"
                className="w-56 rounded-lg border border-indigo-400 px-2.5 py-1 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              <button
                type="button"
                disabled={savingTitle}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => void saveTitle()}
                aria-label="Save board title"
                className="rounded-lg bg-indigo-600 p-1.5 text-white hover:bg-indigo-500"
              >
                {savingTitle ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          ) : canEditBoard ? (
            <button
              type="button"
              onClick={() => setEditingTitle(true)}
              title="Click to rename board"
              className="group flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-semibold text-slate-900 transition hover:bg-slate-100"
            >
              <span className="truncate">{board.title}</span>
              <Pencil className="h-3.5 w-3.5 shrink-0 text-slate-400 opacity-0 transition group-hover:opacity-100" />
            </button>
          ) : (
            <div className="flex min-w-0 items-center gap-1.5 px-2 py-1 text-sm font-semibold text-slate-900">
              <span className="truncate">{board.title}</span>
              <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-label="Read-only title" />
            </div>
          )}

          {titleError && (
            <span className="text-xs font-medium text-rose-600">{titleError}</span>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {/* Live Connection Status Badge */}
          {connectionStatus === 'connected' && !isSimulatedOffline ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <span>Synced</span>
            </span>
          ) : connectionStatus === 'connecting' && !isSimulatedOffline ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">
              <Loader2 className="h-3 w-3 animate-spin text-amber-600" />
              <span>Connecting</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700">
              <span className="h-2 w-2 rounded-full bg-rose-500" />
              <span>Offline (Saving Locally)</span>
            </span>
          )}

          {/* Offline Toggle Button */}
          <button
            type="button"
            onClick={toggleOfflineSimulation}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              isSimulatedOffline
                ? 'border-emerald-300 bg-emerald-600 text-white shadow-sm hover:bg-emerald-500'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {isSimulatedOffline ? (
              <>
                <Wifi className="h-3.5 w-3.5" />
                <span>Go Online</span>
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5" />
                <span>Simulate Offline</span>
              </>
            )}
          </button>

          {/* Live Presence Avatars */}
          <div className="hidden items-center -space-x-1.5 sm:flex" aria-label="Connected users">
            {onlineUsers.slice(0, 6).map((peer) => (
              <div
                key={peer.clientId}
                title={`${peer.name} (${peer.role})`}
                style={{ backgroundColor: peer.color }}
                className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-[11px] font-bold text-white shadow-sm"
              >
                {peer.name.charAt(0).toUpperCase()}
              </div>
            ))}
            {onlineUsers.length > 6 && (
              <div className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-slate-700 text-[10px] font-bold text-white">
                +{onlineUsers.length - 6}
              </div>
            )}
          </div>

          <RoleBadge role={board.myRole} />

          <button
            type="button"
            disabled={!isOwner}
            onClick={() => isOwner && setShareOpen(true)}
            title={
              isOwner
                ? 'Manage board members and share links'
                : 'Only board owners can manage share settings'
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none"
          >
            <Share2 className="h-3.5 w-3.5" />
            <span>Share</span>
          </button>
        </div>
      </header>

      {/* Day 2 Live CRDT Workbench */}
      <main className="canvas-dotted-grid flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-6xl space-y-5">
          {/* Workbench Header & Quick-Add Toolbar */}
          <div className="rounded-2xl border border-slate-200 bg-white/95 p-5 shadow-sm backdrop-blur-sm">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <h1 className="text-base font-bold text-slate-900">
                    Live Yjs CRDT Workbench
                  </h1>
                  <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                    {objects.length} {objects.length === 1 ? 'object' : 'objects'}
                  </span>
                  {isIndexedDbSynced && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      <Database className="h-3 w-3 text-slate-500" />
                      <span>IndexedDB Cached</span>
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Board <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">{board.id}</code> •{' '}
                  {onlineUsers.length} active {onlineUsers.length === 1 ? 'peer' : 'peers'} • Every object is a nested{' '}
                  <code className="font-mono text-slate-700">Y.Map</code> for property-level conflict resolution
                </p>
              </div>

              {!canMutate && (
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
                  <Lock className="h-3.5 w-3.5 text-amber-600" />
                  <span>Read-only ({board.myRole}) — live updates stream automatically</span>
                </div>
              )}
            </div>

            {/* Quick-Add Object Toolbar */}
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
              <span className="mr-1 text-xs font-semibold tracking-wider text-slate-400 uppercase">
                Quick Add:
              </span>
              {QUICK_ADD_TOOLS.map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.type}
                    type="button"
                    disabled={!canMutate}
                    onClick={() =>
                      createObject({
                        type: tool.type,
                        text: `${tool.defaultText} #${objects.length + 1}`,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-slate-200 disabled:hover:bg-white disabled:hover:text-slate-700"
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tool.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Synced Objects Grid */}
          {objects.length === 0 ? (
            <div className="flex h-72 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/90 p-8 text-center">
              <StickyNote className="h-10 w-10 text-slate-300" />
              <h2 className="mt-3 text-sm font-semibold text-slate-900">
                No objects on this board yet
              </h2>
              <p className="mt-1 max-w-md text-xs text-slate-500">
                {canMutate
                  ? 'Use the Quick Add toolbar above or send a POST /api/boards/:id/objects request—new objects will appear here instantaneously.'
                  : 'Waiting for an owner or editor to add objects to this board.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {objects.map((obj) => (
                <div
                  key={obj.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-indigo-200"
                >
                  <div>
                    {/* Card Header */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          style={{ backgroundColor: obj.color || '#E2E8F0' }}
                          className="h-3.5 w-3.5 rounded-full border border-slate-300"
                          title={`Color: ${obj.color}`}
                        />
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold tracking-wide text-slate-700 uppercase">
                          {obj.type}
                        </span>
                        <code
                          title={obj.id}
                          className="font-mono text-[11px] text-slate-400"
                        >
                          {obj.id.slice(0, 8)}…
                        </code>
                      </div>

                      {canMutate && (
                        <button
                          type="button"
                          onClick={() => deleteObject(obj.id)}
                          aria-label={`Delete ${obj.type} ${obj.id}`}
                          className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    {/* Inline Live Text Input */}
                    <div className="mt-3">
                      <label
                        htmlFor={`obj-text-${obj.id}`}
                        className="block text-[11px] font-medium text-slate-400"
                      >
                        Text (live Y.Map sync)
                      </label>
                      <input
                        id={`obj-text-${obj.id}`}
                        type="text"
                        value={obj.text ?? ''}
                        readOnly={!canMutate}
                        disabled={!canMutate}
                        onChange={(e) =>
                          updateObject(obj.id, { text: e.target.value })
                        }
                        placeholder="Empty text…"
                        className="mt-1 block w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-75"
                      />
                    </div>
                  </div>

                  {/* Geometry Metadata & Live X/Y Controls */}
                  <div className="mt-3 grid grid-cols-4 gap-1.5 border-t border-slate-100 pt-3 text-[11px]">
                    <div>
                      <span className="text-slate-400">x</span>
                      <input
                        type="number"
                        aria-label={`x coordinate for ${obj.id}`}
                        value={Math.round(obj.x ?? 0)}
                        disabled={!canMutate}
                        onChange={(e) =>
                          updateObject(obj.id, {
                            x: Number(e.target.value) || 0,
                          })
                        }
                        className="mt-0.5 block w-full rounded-lg border border-slate-200 px-1.5 py-1 font-mono text-xs text-slate-700 focus:border-indigo-500 focus:outline-none disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <span className="text-slate-400">y</span>
                      <input
                        type="number"
                        aria-label={`y coordinate for ${obj.id}`}
                        value={Math.round(obj.y ?? 0)}
                        disabled={!canMutate}
                        onChange={(e) =>
                          updateObject(obj.id, {
                            y: Number(e.target.value) || 0,
                          })
                        }
                        className="mt-0.5 block w-full rounded-lg border border-slate-200 px-1.5 py-1 font-mono text-xs text-slate-700 focus:border-indigo-500 focus:outline-none disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <span className="text-slate-400">w</span>
                      <div className="mt-0.5 rounded-lg border border-slate-100 bg-slate-50 px-1.5 py-1 font-mono text-xs text-slate-600">
                        {Math.round(obj.w ?? 0)}
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-400">h</span>
                      <div className="mt-0.5 rounded-lg border border-slate-100 bg-slate-50 px-1.5 py-1 font-mono text-xs text-slate-600">
                        {Math.round(obj.h ?? 0)}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      {isOwner && user && (
        <ShareModal
          boardId={board.id}
          currentUserId={user.id}
          open={shareOpen}
          onClose={() => setShareOpen(false)}
        />
      )}
    </div>
  );
}
