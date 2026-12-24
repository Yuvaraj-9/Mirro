import {
  Layers,
  Maximize2,
  Minus,
  Plus,
  Redo2,
  Undo2,
} from 'lucide-react';

interface ZoomControlsProps {
  scale: number;
  visibleCount: number;
  objectCount: number;
  canEdit: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onFitToContent: () => void;
}

export function ZoomControls({
  scale,
  visibleCount,
  objectCount,
  canEdit,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onFitToContent,
}: ZoomControlsProps) {
  const zoomPercent = Math.round(scale * 100);
  const isCulled = visibleCount < objectCount;

  return (
    <div className="absolute bottom-4 right-4 z-20 flex items-center gap-2">
      {/* Visible / Total Object Counter Pill */}
      <div
        title={
          isCulled
            ? `Viewport culling active: rendering ${visibleCount.toLocaleString()} of ${objectCount.toLocaleString()} objects`
            : `${objectCount.toLocaleString()} objects on board`
        }
        className="hidden items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/95 px-3 py-2 text-xs font-semibold text-slate-600 shadow-md backdrop-blur-sm sm:flex"
      >
        <Layers className="h-3.5 w-3.5 text-indigo-600" />
        <span>
          {isCulled
            ? `${visibleCount.toLocaleString()} / ${objectCount.toLocaleString()} visible`
            : `${objectCount.toLocaleString()} ${
                objectCount === 1 ? 'object' : 'objects'
              }`}
        </span>
      </div>

      {/* Undo / Redo Pill */}
      {canEdit && (
        <div className="flex items-center gap-0.5 rounded-xl border border-slate-200/90 bg-white/95 p-1 shadow-md backdrop-blur-sm">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="rounded-lg p-1.5 text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
            className="rounded-lg p-1.5 text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
          >
            <Redo2 className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Zoom & Fit Controls */}
      <div className="flex items-center gap-0.5 rounded-xl border border-slate-200/90 bg-white/95 p-1 shadow-md backdrop-blur-sm">
        <button
          type="button"
          onClick={onZoomOut}
          title="Zoom out"
          aria-label="Zoom out"
          className="rounded-lg p-1.5 text-slate-700 transition hover:bg-slate-100"
        >
          <Minus className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onResetZoom}
          title="Reset zoom to 100%"
          className="min-w-[54px] rounded-lg px-2 py-1 text-center text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
        >
          {zoomPercent}%
        </button>

        <button
          type="button"
          onClick={onZoomIn}
          title="Zoom in"
          aria-label="Zoom in"
          className="rounded-lg p-1.5 text-slate-700 transition hover:bg-slate-100"
        >
          <Plus className="h-4 w-4" />
        </button>

        <div className="mx-0.5 h-4 w-px bg-slate-200" />

        <button
          type="button"
          onClick={onFitToContent}
          title="Fit to content (Ctrl+0)"
          aria-label="Fit to content"
          className="rounded-lg p-1.5 text-slate-700 transition hover:bg-slate-100"
        >
          <Maximize2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
