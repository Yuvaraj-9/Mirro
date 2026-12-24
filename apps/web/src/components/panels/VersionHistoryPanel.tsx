import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Clock,
  History,
  Loader2,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import type { BoardVersion } from '../../types/api';
import { formatRelativeTime } from '../NotificationBell';

interface VersionHistoryPanelProps {
  boardId: string;
  open: boolean;
  canEdit: boolean;
  refreshTrigger: number;
  onClose: () => void;
}

function formatIstTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

export function VersionHistoryPanel({
  boardId,
  open,
  canEdit,
  refreshTrigger,
  onClose,
}: VersionHistoryPanelProps) {
  const [versions, setVersions] = useState<BoardVersion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const [labelInput, setLabelInput] = useState('');
  const [saving, setSaving] = useState(false);

  const [confirmVersionId, setConfirmVersionId] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const loadVersions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.versions.list(boardId);
      setVersions(data);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to load version history'
      );
    } finally {
      setLoading(false);
    }
  }, [boardId]);

  useEffect(() => {
    if (open) {
      void loadVersions();
    }
  }, [open, refreshTrigger, loadVersions]);

  if (!open) return null;

  const handleSaveCheckpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    setError(null);
    setBanner(null);
    try {
      const created = await api.versions.create(boardId, labelInput);
      setVersions((prev) => [
        created,
        ...prev.filter((v) => v.id !== created.id),
      ]);
      setLabelInput('');
      setBanner(`Saved checkpoint "${created.label}"`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to save checkpoint'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmRestore = async (version: BoardVersion) => {
    if (!canEdit) return;
    setRestoringId(version.id);
    setError(null);
    setBanner(null);
    try {
      await api.versions.restore(boardId, version.id);
      setConfirmVersionId(null);
      setBanner(`Restored "${version.label}" live (auto-backup created)`);
      await loadVersions();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to restore version'
      );
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <aside
      aria-label="Version history"
      className="z-30 flex h-full w-96 shrink-0 flex-col border-l border-slate-200 bg-white shadow-xl"
    >
      {/* Drawer Header */}
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-bold text-slate-900">Version History</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close version history"
          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Save Checkpoint Form (Owner / Editor) */}
      {canEdit && (
        <form
          onSubmit={handleSaveCheckpoint}
          className="border-b border-slate-100 bg-slate-50/70 p-4"
        >
          <label
            htmlFor="checkpoint-label-input"
            className="block text-xs font-semibold text-slate-700"
          >
            Save New Checkpoint
          </label>
          <div className="mt-2 flex gap-2">
            <input
              id="checkpoint-label-input"
              type="text"
              maxLength={200}
              value={labelInput}
              onChange={(e) => setLabelInput(e.target.value)}
              placeholder="Optional checkpoint name…"
              className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
            <button
              type="submit"
              disabled={saving}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <BookmarkPlus className="h-3.5 w-3.5" />
              )}
              <span>Save Checkpoint</span>
            </button>
          </div>
        </form>
      )}

      {error && (
        <div
          role="alert"
          className="mx-4 mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {banner && (
        <div
          role="status"
          className="mx-4 mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"
        >
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{banner}</span>
        </div>
      )}

      {/* Versions List */}
      <div className="flex-1 overflow-y-auto p-4">
        {loading && versions.length === 0 ? (
          <div className="flex items-center justify-center py-12 text-xs text-slate-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-600" />
            Loading versions…
          </div>
        ) : versions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center">
            <Clock className="mx-auto h-8 w-8 text-slate-300" />
            <h3 className="mt-2.5 text-xs font-semibold text-slate-800">
              No saved checkpoints yet
            </h3>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              Save checkpoints at key milestones to preview or live-restore the board state anytime.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {versions.map((ver) => {
              const isAutoBackup = ver.label.startsWith(
                'Auto-backup before restoring:'
              );
              const isConfirming = confirmVersionId === ver.id;
              const isRestoring = restoringId === ver.id;

              return (
                <div
                  key={ver.id}
                  className={`rounded-2xl border p-3.5 transition ${
                    isAutoBackup
                      ? 'border-amber-200/80 bg-amber-50/40'
                      : 'border-slate-200 bg-white hover:border-indigo-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-bold text-slate-900">
                        {ver.label}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                        <span className="font-medium text-slate-700">
                          {ver.createdByName}
                        </span>
                        <span>•</span>
                        <span title={formatIstTimestamp(ver.createdAt)}>
                          {formatRelativeTime(ver.createdAt)} ({formatIstTimestamp(ver.createdAt)} IST)
                        </span>
                      </div>
                    </div>

                    {canEdit && !isConfirming && (
                      <button
                        type="button"
                        onClick={() => setConfirmVersionId(ver.id)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Restore</span>
                      </button>
                    )}
                  </div>

                  {canEdit && isConfirming && (
                    <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-2.5 text-[11px] text-slate-700">
                      <p className="leading-relaxed">
                        An <strong>auto-backup</strong> of the current board will be saved first, and all connected collaborators will update immediately.
                      </p>
                      <div className="mt-2.5 flex justify-end gap-2">
                        <button
                          type="button"
                          disabled={isRestoring}
                          onClick={() => setConfirmVersionId(null)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isRestoring}
                          onClick={() => void handleConfirmRestore(ver)}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:opacity-60"
                        >
                          {isRestoring && (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          )}
                          <span>Confirm Restore</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
