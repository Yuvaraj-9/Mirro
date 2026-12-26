import React, { useId, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Compass,
  FileText,
  Layers,
  Loader2,
  Lock,
  Network,
  ShieldAlert,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import type {
  AiAction,
  AiBoardSummary,
  AiJobStatus,
  CanvasBounds,
} from '../../types/api';

export interface ActiveAiJobView {
  jobId: string;
  action: AiAction;
  status: AiJobStatus;
  progress: number;
  message: string;
  error?: string | null;
  bounds?: CanvasBounds;
  usedFallback?: boolean;
}

interface AiFacilitatorPanelProps {
  open: boolean;
  canEdit: boolean;
  canUndo: boolean;
  selectedStickyIds: string[];
  totalStickyCount: number;
  totalTextObjectCount: number;
  activeJob: ActiveAiJobView | null;
  latestSummary: AiBoardSummary | null;
  latestSummaryBounds: CanvasBounds | null;
  onClose: () => void;
  onTriggerCluster: (selectedIds?: string[]) => Promise<void>;
  onTriggerDiagram: (prompt: string) => Promise<void>;
  onTriggerSummarize: () => Promise<void>;
  onTriggerCritique: () => Promise<void>;
  onFocusBounds: (bounds: CanvasBounds) => void;
  onUndo: () => void;
}

const DIAGRAM_EXAMPLES = [
  'URL shortener architecture',
  'E-commerce checkout flow',
  'Real-time chat system',
];

const STAGE_STEPS: Array<{ key: AiJobStatus; label: string; pct: number }> = [
  { key: 'queued', label: 'Queued', pct: 10 },
  { key: 'analyzing', label: 'Analyzing board', pct: 25 },
  { key: 'generating', label: 'Generating with Gemini', pct: 55 },
  { key: 'applying', label: 'Syncing to canvas', pct: 85 },
  { key: 'completed', label: 'Done', pct: 100 },
];

function formatStageLabel(status: AiJobStatus, progress: number): string {
  switch (status) {
    case 'queued':
      return `Queued ${progress}%`;
    case 'analyzing':
      return `Analyzing board ${progress}%`;
    case 'generating':
      return `Generating with Gemini ${progress}%`;
    case 'applying':
      return `Syncing to canvas ${progress}%`;
    case 'completed':
      return 'Done 100%';
    case 'failed':
      return 'Failed';
  }
}

function priorityBadgeStyle(priority: 'High' | 'Medium' | 'Low'): string {
  switch (priority) {
    case 'High':
      return 'border-rose-200 bg-rose-50 text-rose-700';
    case 'Medium':
      return 'border-amber-200 bg-amber-50 text-amber-800';
    case 'Low':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  }
}

export function AiFacilitatorPanel({
  open,
  canEdit,
  canUndo,
  selectedStickyIds,
  totalStickyCount,
  totalTextObjectCount,
  activeJob,
  latestSummary,
  latestSummaryBounds,
  onClose,
  onTriggerCluster,
  onTriggerDiagram,
  onTriggerSummarize,
  onTriggerCritique,
  onFocusBounds,
  onUndo,
}: AiFacilitatorPanelProps) {
  const [activeTab, setActiveTab] = useState<AiAction>('diagram');
  const [diagramPrompt, setDiagramPrompt] = useState(
    'Draw the architecture of a URL shortener'
  );
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const progressLabelId = useId();

  if (!open) return null;

  const isJobRunning =
    activeJob !== null &&
    activeJob.status !== 'completed' &&
    activeJob.status !== 'failed';

  const targetStickyCount =
    selectedStickyIds.length > 0 ? selectedStickyIds.length : totalStickyCount;

  const handleClusterClick = async () => {
    if (!canEdit || isJobRunning || submitting) return;
    setLocalError(null);
    setSubmitting(true);
    try {
      await onTriggerCluster(
        selectedStickyIds.length > 0 ? selectedStickyIds : undefined
      );
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Failed starting AI cluster job'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDiagramSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || isJobRunning || submitting) return;
    const trimmed = diagramPrompt.trim();
    if (!trimmed) {
      setLocalError('Enter a diagram description first.');
      return;
    }
    setLocalError(null);
    setSubmitting(true);
    try {
      await onTriggerDiagram(trimmed);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Failed starting AI diagram job'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSummarizeClick = async () => {
    if (!canEdit || isJobRunning || submitting) return;
    setLocalError(null);
    setSubmitting(true);
    try {
      await onTriggerSummarize();
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Failed starting AI summary job'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCritiqueClick = async () => {
    if (!canEdit || isJobRunning || submitting) return;
    setLocalError(null);
    setSubmitting(true);
    try {
      await onTriggerCritique();
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Failed starting AI critique job'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <aside
      aria-label="AI Facilitator panel"
      className="z-20 flex h-full w-96 shrink-0 flex-col border-l border-slate-200 bg-white shadow-xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200 bg-gradient-to-r from-violet-50/90 via-indigo-50/80 to-white px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-sm">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">AI Facilitator</h2>
            <p className="text-[11px] font-medium text-slate-500">
              Async CRDT co-pilot • 1-click undoable
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close AI Facilitator"
          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Read-only role notice for Viewers & Commenters */}
      {!canEdit && (
        <div className="mx-4 mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
          <span>
            Read-only mode: Owners and Editors can trigger AI actions. You can
            watch live progress and inspect board summaries here.
          </span>
        </div>
      )}

      {/* Live Async Progress Banner (driven by MESSAGE_BOARD_EVENT = 101) */}
      {activeJob && (
        <div
          role="status"
          aria-live="polite"
          className={`mx-4 mt-3 rounded-xl border p-3 ${
            activeJob.status === 'failed'
              ? 'border-rose-200 bg-rose-50/90'
              : activeJob.status === 'completed'
              ? 'border-emerald-200 bg-emerald-50/80'
              : 'border-indigo-200 bg-indigo-50/70'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div
              id={progressLabelId}
              className="flex items-center gap-1.5 text-xs font-bold text-slate-900"
            >
              {activeJob.status === 'failed' ? (
                <AlertCircle className="h-3.5 w-3.5 text-rose-600" />
              ) : activeJob.status === 'completed' ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-600" />
              )}
              <span>
                {formatStageLabel(activeJob.status, activeJob.progress)}
              </span>
            </div>
            <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 shadow-sm">
              {activeJob.action}
            </span>
          </div>

          <p className="mt-1 text-xs text-slate-600">
            {activeJob.error || activeJob.message}
          </p>

          {activeJob.status !== 'failed' && (
            <progress
              aria-labelledby={progressLabelId}
              max={100}
              value={Math.max(5, Math.min(100, activeJob.progress))}
              className="mirro-progress mt-2.5 block h-2 w-full"
            />
          )}

          {isJobRunning && (
            <div className="mt-2 flex flex-wrap items-center gap-1">
              {STAGE_STEPS.slice(0, 4).map((step) => {
                const reached = activeJob.progress >= step.pct;
                return (
                  <span
                    key={step.key}
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                      reached
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white/70 text-slate-400'
                    }`}
                  >
                    {step.label}
                  </span>
                );
              })}
            </div>
          )}

          {activeJob.status === 'completed' && (
            <div className="mt-2.5 flex items-center gap-2">
              {activeJob.bounds && (
                <button
                  type="button"
                  onClick={() => onFocusBounds(activeJob.bounds!)}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 shadow-sm transition hover:bg-emerald-50"
                >
                  <Compass className="h-3 w-3" />
                  <span>Jump to Result</span>
                </button>
              )}
              {canEdit && canUndo && (
                <button
                  type="button"
                  onClick={onUndo}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
                >
                  <Undo2 className="h-3 w-3" />
                  <span>Undo AI Edit</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {localError && (
        <div className="mx-4 mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{localError}</span>
        </div>
      )}

      {/* 4 Mode Switcher Tabs */}
      <div
        role="tablist"
        aria-label="AI Facilitator capabilities"
        className="mx-4 mt-3 grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'cluster'}
          onClick={() => setActiveTab('cluster')}
          className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition ${
            activeTab === 'cluster'
              ? 'bg-white text-indigo-700 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Layers className="h-3 w-3" />
          <span>Cluster</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'diagram'}
          onClick={() => setActiveTab('diagram')}
          className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition ${
            activeTab === 'diagram'
              ? 'bg-white text-indigo-700 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Network className="h-3 w-3" />
          <span>Diagram</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'summarize'}
          onClick={() => setActiveTab('summarize')}
          className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition ${
            activeTab === 'summarize'
              ? 'bg-white text-indigo-700 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <FileText className="h-3 w-3" />
          <span>Summary</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'critique'}
          onClick={() => setActiveTab('critique')}
          className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition ${
            activeTab === 'critique'
              ? 'bg-white text-indigo-700 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ShieldAlert className="h-3 w-3" />
          <span>Critique</span>
        </button>
      </div>

      {/* Body Content */}
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {/* TAB 1: CLUSTER STICKIES */}
        {activeTab === 'cluster' && (
          <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-violet-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Cluster Sticky Notes
              </h3>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Automatically groups sticky notes by semantic theme into neatly
              arranged, color-coded frames on the canvas.
            </p>

            <div className="mt-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-slate-700">
              {selectedStickyIds.length > 0 ? (
                <span className="font-semibold text-indigo-700">
                  {selectedStickyIds.length} sticky note
                  {selectedStickyIds.length === 1 ? '' : 's'} selected
                </span>
              ) : (
                <span>
                  No stickies selected — will cluster all{' '}
                  <strong className="text-slate-900">{totalStickyCount}</strong>{' '}
                  stickies on board
                </span>
              )}
            </div>

            {targetStickyCount < 2 && (
              <p className="mt-2 text-[11px] font-medium text-amber-700">
                Add or select at least 2 sticky notes to cluster into themes.
              </p>
            )}

            <button
              type="button"
              disabled={!canEdit || isJobRunning || submitting || targetStickyCount < 2}
              onClick={() => void handleClusterClick()}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:from-violet-500 hover:to-indigo-500 disabled:cursor-not-allowed disabled:from-slate-200 disabled:to-slate-200 disabled:text-slate-500 disabled:shadow-none"
            >
              {isJobRunning && activeJob?.action === 'cluster' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Clustering…</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Cluster into Themes</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* TAB 2: TEXT TO DIAGRAM */}
        {activeTab === 'diagram' && (
          <form
            onSubmit={(e) => void handleDiagramSubmit(e)}
            className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4"
          >
            <div className="flex items-center gap-2">
              <Network className="h-4 w-4 text-violet-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Text to Architecture Diagram
              </h3>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Generates real editable shapes, frames, and connected arrows laid
              out automatically on an open region of the board.
            </p>

            <label
              htmlFor="ai-diagram-prompt"
              className="mt-3 block text-xs font-semibold text-slate-700"
            >
              Diagram prompt
            </label>
            <textarea
              id="ai-diagram-prompt"
              rows={3}
              disabled={!canEdit || isJobRunning}
              value={diagramPrompt}
              onChange={(e) => setDiagramPrompt(e.target.value)}
              placeholder="e.g. Draw the architecture of a URL shortener…"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100"
            />

            <div className="mt-2.5">
              <span className="text-[11px] font-semibold text-slate-500">
                Quick examples:
              </span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {DIAGRAM_EXAMPLES.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={!canEdit || isJobRunning}
                    onClick={() => setDiagramPrompt(chip)}
                    className="rounded-full border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-medium text-indigo-700 transition hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={
                !canEdit ||
                isJobRunning ||
                submitting ||
                diagramPrompt.trim().length === 0
              }
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:from-violet-500 hover:to-indigo-500 disabled:cursor-not-allowed disabled:from-slate-200 disabled:to-slate-200 disabled:text-slate-500 disabled:shadow-none"
            >
              {isJobRunning && activeJob?.action === 'diagram' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Generating Diagram…</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Generate Diagram</span>
                </>
              )}
            </button>
          </form>
        )}

        {/* TAB 3: BOARD SUMMARY */}
        {activeTab === 'summarize' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-violet-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Board Summary & Action Items
                </h3>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Synthesizes every note, shape, and flow on the board into an
                executive summary card and priority-coded action item stickies.
              </p>

              {totalTextObjectCount === 0 && (
                <p className="mt-2 text-[11px] font-medium text-amber-700">
                  Add at least one note or labeled shape to the board first.
                </p>
              )}

              <button
                type="button"
                disabled={
                  !canEdit ||
                  isJobRunning ||
                  submitting ||
                  totalTextObjectCount === 0
                }
                onClick={() => void handleSummarizeClick()}
                className="mt-3.5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:from-violet-500 hover:to-indigo-500 disabled:cursor-not-allowed disabled:from-slate-200 disabled:to-slate-200 disabled:text-slate-500 disabled:shadow-none"
              >
                {isJobRunning && activeJob?.action === 'summarize' ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Summarizing Board…</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    <span>Summarize Board & Action Items</span>
                  </>
                )}
              </button>
            </div>

            {/* Structured Display of Latest Generated Summary */}
            {latestSummary && (
              <div className="space-y-3 rounded-2xl border border-indigo-100 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">
                      Latest Synthesis
                    </span>
                    <h4 className="text-sm font-bold text-slate-900">
                      {latestSummary.title}
                    </h4>
                  </div>
                  {latestSummaryBounds && (
                    <button
                      type="button"
                      onClick={() => onFocusBounds(latestSummaryBounds)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-100"
                    >
                      <Compass className="h-3 w-3" />
                      <span>Focus on Canvas</span>
                    </button>
                  )}
                </div>

                <p className="text-xs leading-relaxed text-slate-700">
                  {latestSummary.overview}
                </p>

                {latestSummary.keyThemes.length > 0 && (
                  <div>
                    <h5 className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      Key Themes
                    </h5>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {latestSummary.keyThemes.map((theme, idx) => (
                        <span
                          key={`${theme}-${idx}`}
                          className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700"
                        >
                          {theme}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {latestSummary.decisions.length > 0 && (
                  <div>
                    <h5 className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      Decisions & Takeaways
                    </h5>
                    <ul className="mt-1 space-y-1 text-xs text-slate-700">
                      {latestSummary.decisions.map((dec, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500" />
                          <span>{dec}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {latestSummary.actionItems.length > 0 && (
                  <div>
                    <h5 className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      Action Items ({latestSummary.actionItems.length})
                    </h5>
                    <div className="mt-1.5 space-y-1.5">
                      {latestSummary.actionItems.map((item, idx) => (
                        <div
                          key={idx}
                          className="flex items-start justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-2.5 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-slate-800">
                              {item.task}
                            </p>
                            {item.owner && (
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                Owner: {item.owner}
                              </p>
                            )}
                          </div>
                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${priorityBadgeStyle(
                              item.priority
                            )}`}
                          >
                            {item.priority}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: CRITIQUE SYSTEM DESIGN */}
        {activeTab === 'critique' && (
          <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-violet-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Critique System Design
              </h3>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              AI Principal Distributed Systems Architect reviews your diagram for
              single points of failure, caching, rate limits, and scaling gaps —
              leaving real anchored comment threads on your shapes.
            </p>

            {totalTextObjectCount === 0 && (
              <p className="mt-2 text-[11px] font-medium text-amber-700">
                Generate or add a diagram with labeled shapes first.
              </p>
            )}

            <button
              type="button"
              disabled={
                !canEdit ||
                isJobRunning ||
                submitting ||
                totalTextObjectCount === 0
              }
              onClick={() => void handleCritiqueClick()}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:from-violet-500 hover:to-indigo-500 disabled:cursor-not-allowed disabled:from-slate-200 disabled:to-slate-200 disabled:text-slate-500 disabled:shadow-none"
            >
              {isJobRunning && activeJob?.action === 'critique' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Reviewing Architecture…</span>
                </>
              ) : (
                <>
                  <ShieldAlert className="h-4 w-4" />
                  <span>Run Architecture Critique</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
