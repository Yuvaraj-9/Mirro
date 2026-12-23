import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Loader2,
  Lock,
  Pencil,
  Share2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api, ApiError } from '../lib/api';
import type { Board } from '../types/api';
import { RoleBadge } from '../components/RoleBadge';
import { ShareModal } from '../components/ShareModal';
import { BoardCanvas } from '../components/canvas/BoardCanvas';
import { useBoardSync } from '../hooks/useBoardSync';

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
    onlineUsers,
    remotePresences,
    isSimulatedOffline,
    canEdit,
    canUndo,
    canRedo,
    undo,
    redo,
    stopCapturing,
    createObject,
    updateObject,
    updateObjectsBatch,
    deleteObjects,
    updateCursor,
    updateSelection,
    toggleOfflineSimulation,
  } = useBoardSync({
    boardId: board?.id ?? null,
    token,
    user,
    myRole: board?.myRole ?? null,
  });

  const isOwner = board?.myRole === 'owner';

  const saveTitle = async () => {
    if (!board || !canEdit) return;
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
      {/* Compact Miro-Style Top Bar */}
      <header className="z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 shadow-sm">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Dashboard</span>
          </Link>

          <div className="h-5 w-px bg-slate-200" />

          {canEdit && editingTitle ? (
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
          ) : canEdit ? (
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

          {/* Connected User Avatars */}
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

      {/* Production Infinite Collaborative React-Konva Canvas */}
      <BoardCanvas
        objects={objects}
        remotePresences={remotePresences}
        canEdit={canEdit}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onStopCapturing={stopCapturing}
        onCreateObject={createObject}
        onUpdateObject={updateObject}
        onUpdateObjectsBatch={updateObjectsBatch}
        onDeleteObjects={deleteObjects}
        onUpdateCursor={updateCursor}
        onUpdateSelection={updateSelection}
      />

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
