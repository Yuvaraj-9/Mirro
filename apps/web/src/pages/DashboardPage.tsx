import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Clock,
  FolderKanban,
  Layers,
  LayoutGrid,
  Loader2,
  LogOut,
  Plus,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api, ApiError } from '../lib/api';
import type { Board, Workspace } from '../types/api';
import { Modal } from '../components/Modal';
import { RoleBadge } from '../components/RoleBadge';
import { NotificationBell } from '../components/NotificationBell';

export function DashboardPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null);
  const [boards, setBoards] = useState<Board[]>([]);

  const [loadingWorkspaces, setLoadingWorkspaces] = useState(true);
  const [loadingBoards, setLoadingBoards] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [workspaceModalOpen, setWorkspaceModalOpen] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);

  const [boardModalOpen, setBoardModalOpen] = useState(false);
  const [newBoardTitle, setNewBoardTitle] = useState('');
  const [creatingBoard, setCreatingBoard] = useState(false);

  const loadWorkspaces = useCallback(async () => {
    setLoadingWorkspaces(true);
    setError(null);
    try {
      const list = await api.workspaces.list();
      setWorkspaces(list);
      if (list.length > 0) {
        setSelectedWorkspaceId((prev) =>
          prev && list.some((w) => w.id === prev) ? prev : list[0].id
        );
      } else {
        setSelectedWorkspaceId(null);
        setBoards([]);
      }
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        logout();
        navigate('/login', { replace: true });
        return;
      }
      setError(err instanceof ApiError ? err.message : 'Failed to load workspaces');
    } finally {
      setLoadingWorkspaces(false);
    }
  }, [logout, navigate]);

  useEffect(() => {
    void loadWorkspaces();
  }, [loadWorkspaces]);

  const loadBoards = useCallback(async (workspaceId: string) => {
    setLoadingBoards(true);
    setError(null);
    try {
      const list = await api.workspaces.listBoards(workspaceId);
      setBoards(list);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        logout();
        navigate('/login', { replace: true });
        return;
      }
      setError(err instanceof ApiError ? err.message : 'Failed to load boards');
    } finally {
      setLoadingBoards(false);
    }
  }, [logout, navigate]);

  useEffect(() => {
    if (selectedWorkspaceId) {
      void loadBoards(selectedWorkspaceId);
    }
  }, [selectedWorkspaceId, loadBoards]);

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWorkspaceName.trim()) return;
    setCreatingWorkspace(true);
    setError(null);
    try {
      const created = await api.workspaces.create(newWorkspaceName.trim());
      setWorkspaces((prev) => [...prev, created]);
      setSelectedWorkspaceId(created.id);
      setNewWorkspaceName('');
      setWorkspaceModalOpen(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create workspace');
    } finally {
      setCreatingWorkspace(false);
    }
  };

  const handleCreateBoard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWorkspaceId || !newBoardTitle.trim()) return;
    setCreatingBoard(true);
    setError(null);
    try {
      const created = await api.workspaces.createBoard(selectedWorkspaceId, newBoardTitle.trim());
      setBoards((prev) => [created, ...prev]);
      setNewBoardTitle('');
      setBoardModalOpen(false);
      navigate(`/board/${created.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create board');
    } finally {
      setCreatingBoard(false);
    }
  };

  const selectedWorkspace = workspaces.find((w) => w.id === selectedWorkspaceId) || null;
  const canCreateBoard =
    selectedWorkspace?.myRole === 'owner' || selectedWorkspace?.myRole === 'editor';

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <Layers className="h-5 w-5" />
          </div>
          <div>
            <span className="text-lg font-bold tracking-tight text-slate-900">Mirro</span>
            <span className="ml-2 rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">
              Workspace Hub
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <NotificationBell />

          <div className="flex items-center gap-2.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-600 text-xs font-semibold text-white">
              {user?.name?.charAt(0).toUpperCase() || 'U'}
            </div>
            <div className="hidden text-left sm:block">
              <div className="text-xs font-semibold text-slate-900">{user?.name}</div>
              <div className="text-[11px] text-slate-500">{user?.email}</div>
            </div>
          </div>

          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 hover:text-slate-900"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Logout</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1">
        {/* Left Sidebar — Workspaces */}
        <aside className="w-72 shrink-0 border-r border-slate-200 bg-white p-4">
          <div className="mb-3 flex items-center justify-between px-2">
            <h2 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
              Workspaces
            </h2>
            <button
              type="button"
              onClick={() => setWorkspaceModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-1 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New</span>
            </button>
          </div>

          {loadingWorkspaces ? (
            <div className="flex items-center justify-center py-8 text-sm text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-600" />
              Loading…
            </div>
          ) : workspaces.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center">
              <p className="text-xs text-slate-500">No workspaces yet.</p>
              <button
                type="button"
                onClick={() => setWorkspaceModalOpen(true)}
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New Workspace</span>
              </button>
            </div>
          ) : (
            <nav className="space-y-1">
              {workspaces.map((ws) => {
                const isSelected = ws.id === selectedWorkspaceId;
                return (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => setSelectedWorkspaceId(ws.id)}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${
                      isSelected
                        ? 'bg-indigo-50 text-indigo-700'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <FolderKanban
                        className={`h-4 w-4 shrink-0 ${
                          isSelected ? 'text-indigo-600' : 'text-slate-400'
                        }`}
                      />
                      <span className="truncate">{ws.name}</span>
                    </span>
                    <span className="ml-2 text-[10px] font-semibold tracking-wide text-slate-400 uppercase">
                      {ws.myRole}
                    </span>
                  </button>
                );
              })}
            </nav>
          )}
        </aside>

        {/* Main Content — Boards Grid */}
        <main className="flex-1 p-6 lg:p-8">
          {error && (
            <div
              role="alert"
              className="mb-6 flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {!selectedWorkspace ? (
            <div className="flex h-96 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                <Sparkles className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-lg font-semibold text-slate-900">
                Create your first workspace
              </h2>
              <p className="mt-1 max-w-sm text-sm text-slate-500">
                Workspaces organize your team’s collaborative whiteboards and access permissions.
              </p>
              <button
                type="button"
                onClick={() => setWorkspaceModalOpen(true)}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500"
              >
                <Plus className="h-4 w-4" />
                <span>New Workspace</span>
              </button>
            </div>
          ) : (
            <div>
              <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-3">
                    <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                      {selectedWorkspace.name}
                    </h1>
                    <RoleBadge role={selectedWorkspace.myRole} />
                  </div>
                  <p className="mt-1 text-sm text-slate-500">
                    {boards.length} {boards.length === 1 ? 'board' : 'boards'} in this workspace
                  </p>
                </div>

                {canCreateBoard && (
                  <button
                    type="button"
                    onClick={() => setBoardModalOpen(true)}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500"
                  >
                    <Plus className="h-4 w-4" />
                    <span>New Board</span>
                  </button>
                )}
              </div>

              {loadingBoards ? (
                <div className="flex items-center justify-center py-16 text-sm text-slate-500">
                  <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-600" />
                  Loading boards…
                </div>
              ) : boards.length === 0 ? (
                <div className="flex h-72 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                  <LayoutGrid className="h-10 w-10 text-slate-300" />
                  <h3 className="mt-3 text-base font-semibold text-slate-900">No boards yet</h3>
                  <p className="mt-1 text-sm text-slate-500">
                    Launch an infinite whiteboard to start brainstorming with your team.
                  </p>
                  {canCreateBoard && (
                    <button
                      type="button"
                      onClick={() => setBoardModalOpen(true)}
                      className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500"
                    >
                      <Plus className="h-4 w-4" />
                      <span>New Board</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {boards.map((board) => (
                    <Link
                      key={board.id}
                      to={`/board/${board.id}`}
                      className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md"
                    >
                      <div className="canvas-dotted-grid flex h-36 items-center justify-center border-b border-slate-100 p-4">
                        <div className="rounded-xl border border-slate-200/80 bg-white/90 px-3 py-1.5 text-xs font-medium text-slate-500 shadow-sm transition group-hover:border-indigo-200 group-hover:text-indigo-600">
                          Open Canvas →
                        </div>
                      </div>
                      <div className="flex flex-1 flex-col justify-between p-4">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="line-clamp-1 text-sm font-semibold text-slate-900 group-hover:text-indigo-600">
                            {board.title}
                          </h3>
                          <RoleBadge role={board.myRole} />
                        </div>
                        <div className="mt-3 flex items-center gap-1.5 text-xs text-slate-400">
                          <Clock className="h-3.5 w-3.5" />
                          <span>
                            Updated {new Date(board.updatedAt).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* New Workspace Modal */}
      <Modal
        open={workspaceModalOpen}
        onClose={() => setWorkspaceModalOpen(false)}
        title="Create New Workspace"
      >
        <form onSubmit={handleCreateWorkspace} className="space-y-4">
          <div>
            <label htmlFor="workspace-name" className="block text-sm font-medium text-slate-700">
              Workspace name
            </label>
            <input
              id="workspace-name"
              type="text"
              required
              autoFocus
              maxLength={200}
              value={newWorkspaceName}
              onChange={(e) => setNewWorkspaceName(e.target.value)}
              placeholder="e.g. Product Architecture"
              className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setWorkspaceModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creatingWorkspace || !newWorkspaceName.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:opacity-60"
            >
              {creatingWorkspace && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Create Workspace</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* New Board Modal */}
      <Modal
        open={boardModalOpen}
        onClose={() => setBoardModalOpen(false)}
        title="Create New Board"
      >
        <form onSubmit={handleCreateBoard} className="space-y-4">
          <div>
            <label htmlFor="board-title" className="block text-sm font-medium text-slate-700">
              Board title
            </label>
            <input
              id="board-title"
              type="text"
              required
              autoFocus
              maxLength={255}
              value={newBoardTitle}
              onChange={(e) => setNewBoardTitle(e.target.value)}
              placeholder="e.g. System Design Q1"
              className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setBoardModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creatingBoard || !newBoardTitle.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:opacity-60"
            >
              {creatingBoard && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Create Board</span>
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
