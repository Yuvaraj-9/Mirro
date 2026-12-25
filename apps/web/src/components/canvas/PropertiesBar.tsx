import {
  ArrowDownToLine,
  ArrowUpToLine,
  Copy,
  MessageSquarePlus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { CURATED_SWATCHES } from './types';

interface PropertiesBarProps {
  selectedCount: number;
  selectedStickyCount?: number;
  activeColor: string | null;
  canEdit: boolean;
  canComment: boolean;
  onSelectColor: (hex: string) => void;
  onDuplicate: () => void;
  onBringToFront: () => void;
  onSendToBack: () => void;
  onDelete: () => void;
  onCommentSelected: () => void;
  onAiClusterSelected?: () => void;
}

export function PropertiesBar({
  selectedCount,
  selectedStickyCount = 0,
  activeColor,
  canEdit,
  canComment,
  onSelectColor,
  onDuplicate,
  onBringToFront,
  onSendToBack,
  onDelete,
  onCommentSelected,
  onAiClusterSelected,
}: PropertiesBarProps) {
  if (selectedCount === 0) return null;
  if (!canEdit && !(canComment && selectedCount === 1)) return null;

  return (
    <div
      role="toolbar"
      aria-label="Selected object properties"
      className="absolute left-1/2 top-4 z-20 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-slate-200/90 bg-white/95 px-3 py-2 shadow-lg backdrop-blur-sm"
    >
      <span className="px-1.5 text-xs font-semibold text-slate-500">
        {selectedCount} selected
      </span>

      {canEdit && (
        <>
          <span
            role="separator"
            aria-orientation="vertical"
            className="h-5 border-l border-slate-200"
          />

          {/* 7 Curated Color Swatches */}
          <div
            role="group"
            aria-label="Object color"
            className="flex items-center gap-1.5 px-1"
          >
            {CURATED_SWATCHES.map((swatch) => {
              const isCurrent =
                activeColor?.toUpperCase() === swatch.hex.toUpperCase();
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  aria-pressed={isCurrent}
                  onClick={() => onSelectColor(swatch.hex)}
                  title={swatch.label}
                  aria-label={`Set color ${swatch.label}`}
                  style={{ backgroundColor: swatch.hex }}
                  className={`min-h-6 min-w-6 rounded-full border transition hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-1 ${
                    isCurrent
                      ? 'border-indigo-600 ring-2 ring-indigo-500/40'
                      : 'border-slate-300'
                  }`}
                />
              );
            })}
          </div>

          <span
            role="separator"
            aria-orientation="vertical"
            className="h-5 border-l border-slate-200"
          />

          {/* Z-Order & Duplicate Controls */}
          <div
            role="group"
            aria-label="Arrange and duplicate"
            className="flex items-center gap-1"
          >
            <button
              type="button"
              onClick={onBringToFront}
              title="Bring to front"
              aria-label="Bring to front"
              className="rounded-xl p-1.5 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <ArrowUpToLine className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onSendToBack}
              title="Send to back"
              aria-label="Send to back"
              className="rounded-xl p-1.5 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <ArrowDownToLine className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onDuplicate}
              title="Duplicate (Ctrl+D)"
              aria-label="Duplicate selected"
              className="rounded-xl p-1.5 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <Copy className="h-4 w-4" />
            </button>
          </div>
        </>
      )}

      {canEdit && selectedStickyCount >= 2 && onAiClusterSelected && (
        <>
          <span
            role="separator"
            aria-orientation="vertical"
            className="h-5 border-l border-slate-200"
          />
          <button
            type="button"
            onClick={onAiClusterSelected}
            title={`Cluster ${selectedStickyCount} selected sticky notes into AI themes`}
            aria-label={`AI Cluster ${selectedStickyCount} sticky notes`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-2.5 py-1 text-xs font-semibold text-white shadow-sm transition hover:from-violet-500 hover:to-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>AI Cluster</span>
          </button>
        </>
      )}

      {selectedCount === 1 && canComment && (
        <>
          <span
            role="separator"
            aria-orientation="vertical"
            className="h-5 border-l border-slate-200"
          />
          <button
            type="button"
            onClick={onCommentSelected}
            title="Comments on this object"
            aria-label="Comments on this object"
            className="inline-flex items-center gap-1 rounded-xl px-2 py-1 text-xs font-semibold text-indigo-600 transition hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <MessageSquarePlus className="h-4 w-4" />
            <span>Comment</span>
          </button>
        </>
      )}

      {canEdit && (
        <>
          <span
            role="separator"
            aria-orientation="vertical"
            className="h-5 border-l border-slate-200"
          />

          {/* Delete */}
          <button
            type="button"
            onClick={onDelete}
            title="Delete (Del)"
            aria-label="Delete selected"
            className="rounded-xl p-1.5 text-rose-600 transition hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </>
      )}
    </div>
  );
}
