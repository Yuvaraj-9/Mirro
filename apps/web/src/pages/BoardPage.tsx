import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type Konva from 'konva';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Compass,
  Download,
  History,
  LayoutTemplate,
  Loader2,
  Lock,
  MessageSquare,
  Pencil,
  RotateCcw,
  Share2,
  Sparkles,
  Undo2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api, ApiError } from '../lib/api';
import type {
  AiAction,
  AiBoardSummary,
  AppNotification,
  Board,
  BoardComment,
  BoardEvent,
  BoardMember,
  BoardObject,
  CanvasBounds,
} from '../types/api';
import { RoleBadge } from '../components/RoleBadge';
import { ShareModal } from '../components/ShareModal';
import { NotificationBell } from '../components/NotificationBell';
import {
  BoardCanvas,
  FocusBoundsRequest,
  FocusObjectRequest,
} from '../components/canvas/BoardCanvas';
import { VersionHistoryPanel } from '../components/panels/VersionHistoryPanel';
import {
  CommentFilterTab,
  CommentsPanel,
} from '../components/panels/CommentsPanel';
import {
  ActiveAiJobView,
  AiFacilitatorPanel,
} from '../components/panels/AiFacilitatorPanel';
import { TemplatesModal } from '../components/panels/TemplatesModal';
import {
  exportBoardAsPdf,
  exportBoardAsPng,
  exportBoardAsSvg,
} from '../utils/exportBoard';
import { CreateObjectInput, useBoardSync } from '../hooks/useBoardSync';

interface AiCompletionToast {
  jobId: string;
  action: AiAction;
  label: string;
  bounds?: CanvasBounds;
}

function actionPastLabel(action: AiAction): string {
  switch (action) {
    case 'cluster':
      return 'AI clustered sticky notes';
    case 'diagram':
      return 'AI generated diagram';
    case 'summarize':
      return 'AI summarized board';
    case 'critique':
      return 'AI Architect posted design review comments';
  }
}

export function BoardPage() {
  const { boardId } = useParams<{ boardId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, token, setAuthToken, logout } = useAuth();

  const [board, setBoard] = useState<Board | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [savingTitle, setSavingTitle] = useState(false);
  const [titleError, setTitleError] = useState<string | null>(null);

  const [shareOpen, setShareOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const konvaStageRef = useRef<Konva.Stage | null>(null);
  const [activeRightPanel, setActiveRightPanel] = useState<
    'ai' | 'comments' | 'history' | null
  >(null);

  // Comments, Members & Notification state
  const [comments, setComments] = useState<BoardComment[]>([]);
  const [members, setMembers] = useState<BoardMember[]>([]);
  const [commentFilterTab, setCommentFilterTab] =
    useState<CommentFilterTab>('all');
  const [selectedCanvasIds, setSelectedCanvasIds] = useState<string[]>([]);
  const [highlightedCommentId, setHighlightedCommentId] = useState<
    string | null
  >(null);
  const [focusObjectRequest, setFocusObjectRequest] =
    useState<FocusObjectRequest | null>(null);
  const [focusBoundsRequest, setFocusBoundsRequest] =
    useState<FocusBoundsRequest | null>(null);

  // Day 5: AI Facilitator state
  const [activeAiJob, setActiveAiJob] = useState<ActiveAiJobView | null>(null);
  const [latestSummary, setLatestSummary] = useState<AiBoardSummary | null>(
    null
  );
  const [latestSummaryBounds, setLatestSummaryBounds] =
    useState<CanvasBounds | null>(null);
  const [aiToast, setAiToast] = useState<AiCompletionToast | null>(null);
  const aiToastTimerRef = useRef<number | null>(null);

  const [versionRefreshNonce, setVersionRefreshNonce] = useState(0);
  const [notifRefreshNonce, setNotifRefreshNonce] = useState(0);
  const [liveBanner, setLiveBanner] = useState<string | null>(null);
  const bannerTimerRef = useRef<number | null>(null);

  const showTransientBanner = useCallback((msg: string) => {
    setLiveBanner(msg);
    if (bannerTimerRef.current !== null) {
      window.clearTimeout(bannerTimerRef.current);
    }
    bannerTimerRef.current = window.setTimeout(() => {
      setLiveBanner(null);
      bannerTimerRef.current = null;
    }, 4500);
  }, []);

  const showAiCompletionToast = useCallback((toast: AiCompletionToast) => {
    setAiToast(toast);
    if (aiToastTimerRef.current !== null) {
      window.clearTimeout(aiToastTimerRef.current);
    }
    aiToastTimerRef.current = window.setTimeout(() => {
      setAiToast(null);
      aiToastTimerRef.current = null;
    }, 10000);
  }, []);

  const handleFocusBounds = useCallback((bounds: CanvasBounds) => {
    setFocusBoundsRequest({ bounds, nonce: Date.now() });
  }, []);

  const handleAuthInvalid = useCallback(() => {
    setBoard(null);
    logout();
    const nextParams = new URLSearchParams(location.search);
    nextParams.delete('token');
    const qs = nextParams.toString();
    const redirectTarget = encodeURIComponent(
      location.pathname + (qs ? `?${qs}` : '')
    );
    navigate(`/login?redirect=${redirectTarget}`, { replace: true });
  }, [logout, navigate, location.pathname, location.search]);

  const fetchBoard = useCallback(
    async (id: string) => {
      setLoading(true);
      setError(null);
      try {
        const data = await api.boards.get(id);
        setBoard(data);
        setDraftTitle(data.title);
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          handleAuthInvalid();
          return;
        }
        setBoard(null);
        setError(
          err instanceof ApiError
            ? err.message
            : 'Unable to load board or verify permissions.'
        );
      } finally {
        setLoading(false);
      }
    },
    [handleAuthInvalid]
  );

  const loadComments = useCallback(async (id: string) => {
    try {
      const data = await api.comments.list(id, { includeResolved: true });
      setComments(data);
    } catch {
      // Non-fatal
    }
  }, []);

  const loadMembers = useCallback(async (id: string) => {
    try {
      const data = await api.boards.listMembers(id);
      setMembers(data);
    } catch {
      // Non-fatal
    }
  }, []);

  // Prioritize any ?token=... query parameter over stale localStorage tokens
  useEffect(() => {
    const queryToken = searchParams.get('token')?.trim();
    if (!queryToken) return;

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('token');
    setSearchParams(nextParams, { replace: true });

    if (queryToken !== token) {
      setBoard(null);
      setAuthToken(queryToken);
    }
  }, [searchParams, setSearchParams, token, setAuthToken]);

  useEffect(() => {
    if (boardId && !searchParams.get('token')) {
      void fetchBoard(boardId);
      void loadComments(boardId);
      void loadMembers(boardId);
    }
  }, [boardId, token, searchParams, fetchBoard, loadComments, loadMembers]);

  // Handle incoming live WebSocket MESSAGE_BOARD_EVENT (101)
  const handleBoardEvent = useCallback(
    (evt: BoardEvent) => {
      if (!board) return;

      if (evt.type === 'AI_JOB_PROGRESS' && evt.jobId && evt.action && evt.status) {
        const nextJob: ActiveAiJobView = {
          jobId: evt.jobId,
          action: evt.action,
          status: evt.status,
          progress: typeof evt.progress === 'number' ? evt.progress : 10,
          message: evt.message || 'Processing AI request…',
          error: evt.error || null,
          bounds: evt.bounds,
          usedFallback: evt.usedFallback,
        };
        setActiveAiJob(nextJob);

        if (evt.status === 'completed') {
          if (evt.summary) {
            setLatestSummary(evt.summary);
            if (evt.bounds) {
              setLatestSummaryBounds(evt.bounds);
            }
          }
          if (evt.bounds) {
            setFocusBoundsRequest({ bounds: evt.bounds, nonce: Date.now() });
          }
          if (evt.action === 'critique') {
            void loadComments(board.id);
            setCommentFilterTab('all');
            setActiveRightPanel('comments');
          }
          showAiCompletionToast({
            jobId: evt.jobId,
            action: evt.action,
            label: actionPastLabel(evt.action),
            bounds: evt.bounds,
          });
        }
        return;
      }

      if (
        evt.type === 'COMMENT_CREATED' ||
        evt.type === 'COMMENT_UPDATED' ||
        evt.type === 'COMMENT_DELETED'
      ) {
        void loadComments(board.id);

        if (
          evt.type === 'COMMENT_CREATED' &&
          user &&
          Array.isArray(evt.notifiedUserIds) &&
          evt.notifiedUserIds.includes(user.id)
        ) {
          setNotifRefreshNonce((n) => n + 1);
        }
      } else if (evt.type === 'VERSION_CREATED') {
        setVersionRefreshNonce((n) => n + 1);
      } else if (evt.type === 'VERSION_RESTORED') {
        setVersionRefreshNonce((n) => n + 1);
        const label = evt.versionLabel || 'checkpoint';
        const by = evt.restoredBy ? ` by ${evt.restoredBy}` : '';
        showTransientBanner(`Board restored to "${label}"${by}`);
      }
    },
    [board, user, loadComments, showTransientBanner, showAiCompletionToast]
  );

  // Fallback status poller if an AI job stays running (ensures completion even across brief reconnects)
  useEffect(() => {
    if (
      !board ||
      !activeAiJob ||
      activeAiJob.status === 'completed' ||
      activeAiJob.status === 'failed'
    ) {
      return;
    }

    const timer = window.setInterval(async () => {
      try {
        const detail = await api.ai.getJob(board.id, activeAiJob.jobId);
        if (detail.status === 'completed' || detail.status === 'failed') {
          setActiveAiJob({
            jobId: detail.jobId,
            action: detail.action,
            status: detail.status,
            progress: detail.progress,
            message: detail.message,
            error: detail.error,
            bounds: detail.result?.bounds,
            usedFallback: detail.result?.usedFallback,
          });
          if (detail.status === 'completed') {
            if (detail.result?.summary) {
              setLatestSummary(detail.result.summary);
              if (detail.result.bounds) {
                setLatestSummaryBounds(detail.result.bounds);
              }
            }
            showAiCompletionToast({
              jobId: detail.jobId,
              action: detail.action,
              label: actionPastLabel(detail.action),
              bounds: detail.result?.bounds,
            });
          }
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 2500);

    return () => window.clearInterval(timer);
  }, [board, activeAiJob, showAiCompletionToast]);

  const handleWsAuthRejected = useCallback(() => {
    if (!boardId) return;
    // Re-check board authorization via REST; if 401/403, clear stale token and redirect cleanly
    api.boards
      .get(boardId)
      .catch((err) => {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          handleAuthInvalid();
        }
      });
  }, [boardId, handleAuthInvalid]);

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
    createObjectsBatch,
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
    onBoardEvent: handleBoardEvent,
    onAuthRejected: handleWsAuthRejected,
  });

  // Handle deep-link query params (?commentId=...&objectId=...) from NotificationBell
  useEffect(() => {
    if (!board || objects.length === 0) return;
    const qCommentId = searchParams.get('commentId');
    const qObjectId = searchParams.get('objectId');
    if (!qCommentId && !qObjectId) return;

    if (qCommentId) {
      setActiveRightPanel('comments');
      setCommentFilterTab('all');
      setHighlightedCommentId(qCommentId);
    }
    if (qObjectId) {
      setFocusObjectRequest({ objectId: qObjectId, nonce: Date.now() });
    }

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('commentId');
    nextParams.delete('objectId');
    setSearchParams(nextParams, { replace: true });
  }, [board, objects.length, searchParams, setSearchParams]);

  const objectsById = useMemo(() => {
    const map = new Map<string, BoardObject>();
    for (const o of objects) {
      map.set(o.id, o);
    }
    return map;
  }, [objects]);

  const { selectedStickyIds, totalStickyCount, totalTextObjectCount } =
    useMemo(() => {
      let stickies = 0;
      let textBearing = 0;
      for (const o of objects) {
        if (o.type === 'sticky') stickies += 1;
        if (typeof o.text === 'string' && o.text.trim().length > 0) {
          textBearing += 1;
        }
      }
      const selStickies = selectedCanvasIds.filter(
        (id) => objectsById.get(id)?.type === 'sticky'
      );
      return {
        selectedStickyIds: selStickies,
        totalStickyCount: stickies,
        totalTextObjectCount: textBearing,
      };
    }, [objects, selectedCanvasIds, objectsById]);

  const { unresolvedThreadCount, unresolvedCountsByObjectId } = useMemo(() => {
    let totalUnresolved = 0;
    const byObj: Record<string, number> = {};
    for (const c of comments) {
      if (!c.parentId && !c.resolved) {
        totalUnresolved += 1;
        if (c.objectId) {
          byObj[c.objectId] = (byObj[c.objectId] ?? 0) + 1;
        }
      }
    }
    return {
      unresolvedThreadCount: totalUnresolved,
      unresolvedCountsByObjectId: byObj,
    };
  }, [comments]);

  const isOwner = board?.myRole === 'owner';
  const canComment =
    board?.myRole === 'owner' ||
    board?.myRole === 'editor' ||
    board?.myRole === 'commenter';

  const isAiJobRunning =
    activeAiJob !== null &&
    activeAiJob.status !== 'completed' &&
    activeAiJob.status !== 'failed';

  const handleTriggerCluster = useCallback(
    async (stickyIds?: string[]) => {
      if (!board) return;
      const queued = await api.ai.cluster(board.id, stickyIds);
      setActiveAiJob({
        jobId: queued.jobId,
        action: 'cluster',
        status: 'queued',
        progress: 10,
        message: 'Queued sticky note clustering…',
      });
    },
    [board]
  );

  const handleTriggerDiagram = useCallback(
    async (prompt: string) => {
      if (!board) return;
      const queued = await api.ai.diagram(board.id, prompt);
      setActiveAiJob({
        jobId: queued.jobId,
        action: 'diagram',
        status: 'queued',
        progress: 10,
        message: 'Queued diagram generation…',
      });
    },
    [board]
  );

  const handleTriggerSummarize = useCallback(async () => {
    if (!board) return;
    const queued = await api.ai.summarize(board.id);
    setActiveAiJob({
      jobId: queued.jobId,
      action: 'summarize',
      status: 'queued',
      progress: 10,
      message: 'Queued board summary…',
    });
  }, [board]);

  const handleTriggerCritique = useCallback(async () => {
    if (!board) return;
    const queued = await api.ai.critique(board.id);
    setActiveAiJob({
      jobId: queued.jobId,
      action: 'critique',
      status: 'queued',
      progress: 10,
      message: 'Queued architecture critique…',
    });
  }, [board]);

  const handleInsertTemplate = useCallback(
    (items: CreateObjectInput[], bounds: CanvasBounds, label: string) => {
      createObjectsBatch(items);
      setFocusBoundsRequest({ bounds, nonce: Date.now() });
      showTransientBanner(`Inserted "${label}" template (Ctrl+Z to undo)`);
    },
    [createObjectsBatch, showTransientBanner]
  );

  const handleQuickClusterFromToolbar = useCallback(
    (stickyIds: string[]) => {
      setActiveRightPanel('ai');
      void handleTriggerCluster(stickyIds);
    },
    [handleTriggerCluster]
  );

  const handleOpenObjectComments = useCallback((objectId: string) => {
    setSelectedCanvasIds([objectId]);
    setCommentFilterTab('selected');
    setActiveRightPanel('comments');
  }, []);

  const handleJumpToObject = useCallback((objectId: string) => {
    setFocusObjectRequest({ objectId, nonce: Date.now() });
  }, []);

  const handleSelectLocalNotification = useCallback(
    (notif: AppNotification) => {
      setActiveRightPanel('comments');
      setCommentFilterTab('all');
      if (notif.commentId) {
        setHighlightedCommentId(notif.commentId);
      }
      if (notif.objectId) {
        setFocusObjectRequest({ objectId: notif.objectId, nonce: Date.now() });
      }
    },
    []
  );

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
      setTitleError(
        err instanceof ApiError ? err.message : 'Failed to update board title'
      );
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
          <h1 className="mt-4 text-lg font-semibold text-slate-900">
            Board Unavailable
          </h1>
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
                className="w-52 rounded-lg border border-indigo-400 px-2.5 py-1 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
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
              <Lock
                className="h-3.5 w-3.5 shrink-0 text-slate-400"
                aria-label="Read-only title"
              />
            </div>
          )}

          {titleError && (
            <span className="text-xs font-medium text-rose-600">
              {titleError}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Live Connection Status Badge */}
          {connectionStatus === 'connected' && !isSimulatedOffline ? (
            <span className="hidden items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 md:inline-flex">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <span>Synced</span>
            </span>
          ) : connectionStatus === 'connecting' && !isSimulatedOffline ? (
            <span className="hidden items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 md:inline-flex">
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
            className={`hidden items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition lg:inline-flex ${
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

          {/* Connected User Avatars (deduplicated by user.id / email / name) */}
          {(() => {
            const seen = new Set<string>();
            const uniqueOnlineUsers = onlineUsers.filter((peer) => {
              const key = peer.id || peer.email || peer.name;
              if (seen.has(key)) return false;
              seen.add(key);
              return true;
            });

            return (
              <div
                className="hidden items-center -space-x-1.5 sm:flex"
                aria-label="Connected users"
              >
                {uniqueOnlineUsers.slice(0, 5).map((peer) => (
                  <div
                    key={peer.id || peer.email || peer.name}
                    title={`${peer.name} (${peer.role})`}
                    style={{ backgroundColor: peer.color }}
                    className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-[11px] font-bold text-white shadow-sm"
                  >
                    {peer.name.charAt(0).toUpperCase()}
                  </div>
                ))}
                {uniqueOnlineUsers.length > 5 && (
                  <div className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-slate-700 text-[10px] font-bold text-white">
                    +{uniqueOnlineUsers.length - 5}
                  </div>
                )}
              </div>
            );
          })()}

          <div className="h-5 w-px bg-slate-200" />

          {/* Standout AI Facilitator Slide-Over Trigger */}
          <button
            type="button"
            aria-pressed={activeRightPanel === 'ai'}
            onClick={() =>
              setActiveRightPanel((curr) => (curr === 'ai' ? null : 'ai'))
            }
            title="AI Facilitator (Cluster Stickies, Text-to-Diagram, Board Summary)"
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              activeRightPanel === 'ai'
                ? 'bg-gradient-to-r from-violet-700 to-indigo-700 text-white shadow-md ring-2 ring-violet-400/40'
                : 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-sm hover:from-violet-500 hover:to-indigo-500'
            }`}
          >
            {isAiJobRunning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">AI Facilitator</span>
            {isAiJobRunning && activeAiJob && (
              <span className="rounded-full bg-white/20 px-1.5 py-0.2 text-[10px] font-bold">
                {activeAiJob.progress}%
              </span>
            )}
          </button>

          {/* Comments Slide-Over Trigger */}
          <button
            type="button"
            aria-pressed={activeRightPanel === 'comments'}
            onClick={() =>
              setActiveRightPanel((curr) =>
                curr === 'comments' ? null : 'comments'
              )
            }
            title="Comments & threads"
            className={`relative inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              activeRightPanel === 'comments'
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Comments</span>
            {unresolvedThreadCount > 0 && (
              <span className="rounded-full bg-indigo-600 px-1.5 py-0.2 text-[10px] font-bold text-white">
                {unresolvedThreadCount}
              </span>
            )}
          </button>

          {/* Version History Slide-Over Trigger */}
          <button
            type="button"
            aria-pressed={activeRightPanel === 'history'}
            onClick={() =>
              setActiveRightPanel((curr) =>
                curr === 'history' ? null : 'history'
              )
            }
            title="Version history"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              activeRightPanel === 'history'
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">History</span>
          </button>

          {/* Templates Modal Trigger */}
          {canEdit && (
            <button
              type="button"
              onClick={() => setTemplatesOpen(true)}
              title="Insert a board template"
              className="hidden items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 md:inline-flex"
            >
              <LayoutTemplate className="h-3.5 w-3.5" />
              <span>Templates</span>
            </button>
          )}

          {/* Export Dropdown (PNG 2x / SVG / PDF) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setExportMenuOpen((v) => !v)}
              title="Export full board"
              aria-expanded={exportMenuOpen}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Export</span>
            </button>

            {exportMenuOpen && (
              <div
                role="menu"
                onMouseLeave={() => setExportMenuOpen(false)}
                className="absolute right-0 top-10 z-50 w-44 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    if (konvaStageRef.current) {
                      exportBoardAsPng(
                        konvaStageRef.current,
                        objects,
                        board.title
                      );
                    }
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <span>Export PNG</span>
                  <span className="text-[10px] text-slate-400">2x</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    exportBoardAsSvg(objects, board.title);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <span>Export SVG</span>
                  <span className="text-[10px] text-slate-400">Vector</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    if (konvaStageRef.current) {
                      exportBoardAsPdf(
                        konvaStageRef.current,
                        objects,
                        board.title
                      );
                    }
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <span>Export PDF</span>
                  <span className="text-[10px] text-slate-400">A4</span>
                </button>
              </div>
            )}
          </div>

          {/* Real-Time Notification Bell */}
          <NotificationBell
            currentBoardId={board.id}
            liveRefreshTrigger={notifRefreshNonce}
            onSelectLocalNotification={handleSelectLocalNotification}
          />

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

      {/* Floating Live AI Progress Pill when drawer is closed */}
      {isAiJobRunning && activeAiJob && activeRightPanel !== 'ai' && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-violet-300 bg-slate-900/95 px-4 py-2 text-xs font-semibold text-white shadow-xl backdrop-blur-sm"
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-400" />
          <span>{activeAiJob.message}</span>
          <span className="rounded-full bg-violet-600 px-2 py-0.5 text-[10px] font-bold">
            {activeAiJob.progress}%
          </span>
          <button
            type="button"
            onClick={() => setActiveRightPanel('ai')}
            className="text-[11px] font-semibold text-violet-300 underline hover:text-white"
          >
            Details
          </button>
        </div>
      )}

      {/* Interactive AI Completion Toast with One-Click Undo & Jump */}
      {aiToast && !isAiJobRunning && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2.5 rounded-2xl border border-violet-300/40 bg-slate-900/95 px-4 py-2.5 text-xs font-medium text-white shadow-2xl backdrop-blur-sm"
        >
          <Sparkles className="h-4 w-4 shrink-0 text-violet-400" />
          <span>
            <strong className="font-semibold">{aiToast.label}</strong>
            {canEdit
              ? ' — Press Ctrl+Z or click Undo to revert for everyone'
              : ' — Synced live to canvas'}
          </span>

          {aiToast.bounds && (
            <button
              type="button"
              onClick={() => handleFocusBounds(aiToast.bounds!)}
              className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-violet-200 transition hover:bg-white/20 hover:text-white"
            >
              <Compass className="h-3 w-3" />
              <span>Jump to Result</span>
            </button>
          )}

          {canEdit && canUndo && (
            <button
              type="button"
              onClick={() => {
                undo();
                setAiToast(null);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm transition hover:bg-violet-500"
            >
              <Undo2 className="h-3 w-3" />
              <span>Undo</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setAiToast(null)}
            aria-label="Dismiss AI notification"
            className="ml-0.5 rounded-md p-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Transient Live Version-Restore Toast Banner */}
      {liveBanner && (
        <div
          role="status"
          className="pointer-events-none fixed bottom-28 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border border-indigo-200 bg-indigo-950/90 px-4 py-2 text-xs font-semibold text-white shadow-xl backdrop-blur-sm"
        >
          <RotateCcw className="h-3.5 w-3.5 text-indigo-300" />
          <span>{liveBanner}</span>
        </div>
      )}

      {/* Workspace Body: Canvas + Optional Right Slide-Over Panel */}
      <div className="relative flex flex-1 overflow-hidden">
        <BoardCanvas
          objects={objects}
          remotePresences={remotePresences}
          canEdit={canEdit}
          canComment={canComment}
          canUndo={canUndo}
          canRedo={canRedo}
          unresolvedCountsByObjectId={unresolvedCountsByObjectId}
          focusObjectRequest={focusObjectRequest}
          focusBoundsRequest={focusBoundsRequest}
          onUndo={undo}
          onRedo={redo}
          onStopCapturing={stopCapturing}
          onCreateObject={createObject}
          onCreateObjectsBatch={createObjectsBatch}
          onStageReady={(stage) => {
            konvaStageRef.current = stage;
          }}
          onUpdateObject={updateObject}
          onUpdateObjectsBatch={updateObjectsBatch}
          onDeleteObjects={deleteObjects}
          onUpdateCursor={updateCursor}
          onUpdateSelection={updateSelection}
          onSelectionIdsChange={setSelectedCanvasIds}
          onOpenObjectComments={handleOpenObjectComments}
          onQuickClusterStickies={handleQuickClusterFromToolbar}
        />

        <AiFacilitatorPanel
          open={activeRightPanel === 'ai'}
          canEdit={canEdit}
          canUndo={canUndo}
          selectedStickyIds={selectedStickyIds}
          totalStickyCount={totalStickyCount}
          totalTextObjectCount={totalTextObjectCount}
          activeJob={activeAiJob}
          latestSummary={latestSummary}
          latestSummaryBounds={latestSummaryBounds}
          onClose={() => setActiveRightPanel(null)}
          onTriggerCluster={handleTriggerCluster}
          onTriggerDiagram={handleTriggerDiagram}
          onTriggerSummarize={handleTriggerSummarize}
          onTriggerCritique={handleTriggerCritique}
          onFocusBounds={handleFocusBounds}
          onUndo={undo}
        />

        <VersionHistoryPanel
          boardId={board.id}
          open={activeRightPanel === 'history'}
          canEdit={canEdit}
          refreshTrigger={versionRefreshNonce}
          onClose={() => setActiveRightPanel(null)}
        />

        <CommentsPanel
          boardId={board.id}
          open={activeRightPanel === 'comments'}
          comments={comments}
          members={members}
          objectsById={objectsById}
          selectedObjectId={
            selectedCanvasIds.length === 1 ? selectedCanvasIds[0] : null
          }
          highlightedCommentId={highlightedCommentId}
          filterTab={commentFilterTab}
          onChangeFilterTab={setCommentFilterTab}
          currentUser={user}
          myRole={board.myRole}
          onClose={() => setActiveRightPanel(null)}
          onJumpToObject={handleJumpToObject}
          onCommentsMutated={() => void loadComments(board.id)}
        />
      </div>

      {isOwner && user && (
        <ShareModal
          boardId={board.id}
          currentUserId={user.id}
          open={shareOpen}
          onClose={() => {
            setShareOpen(false);
            void loadMembers(board.id);
          }}
        />
      )}

      <TemplatesModal
        open={templatesOpen}
        existingObjects={objects}
        onClose={() => setTemplatesOpen(false)}
        onInsertTemplate={handleInsertTemplate}
      />
    </div>
  );
}
