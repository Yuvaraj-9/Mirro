import React from 'react';
import {
  ArrowUpRight,
  Circle,
  Frame,
  Hand,
  Lock,
  MousePointer2,
  Square,
  StickyNote,
  Type,
} from 'lucide-react';
import type { CanvasTool } from './types';
import { VoiceStickyButton } from './VoiceStickyButton';

interface CanvasToolbarProps {
  activeTool: CanvasTool;
  isSpacePanning: boolean;
  canEdit: boolean;
  onSelectTool: (tool: CanvasTool) => void;
  onCreateStickiesFromVoice?: (ideas: string[]) => void;
}

const TOOLS: Array<{
  id: CanvasTool;
  label: string;
  shortcut: string;
  requiresEdit: boolean;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'select', label: 'Select', shortcut: 'V', requiresEdit: false, icon: MousePointer2 },
  { id: 'hand', label: 'Hand / Pan', shortcut: 'H', requiresEdit: false, icon: Hand },
  { id: 'sticky', label: 'Sticky Note', shortcut: 'S', requiresEdit: true, icon: StickyNote },
  { id: 'rect', label: 'Rectangle', shortcut: 'R', requiresEdit: true, icon: Square },
  { id: 'ellipse', label: 'Ellipse', shortcut: 'O', requiresEdit: true, icon: Circle },
  { id: 'text', label: 'Text', shortcut: 'T', requiresEdit: true, icon: Type },
  { id: 'connector', label: 'Connector', shortcut: 'C', requiresEdit: true, icon: ArrowUpRight },
  { id: 'frame', label: 'Frame', shortcut: 'F', requiresEdit: true, icon: Frame },
];

export function CanvasToolbar({
  activeTool,
  isSpacePanning,
  canEdit,
  onSelectTool,
  onCreateStickiesFromVoice,
}: CanvasToolbarProps) {
  const effectiveTool: CanvasTool = isSpacePanning ? 'hand' : activeTool;

  return (
    <aside className="absolute left-4 top-1/2 z-20 flex -translate-y-1/2 flex-col items-center gap-1.5">
      <div
        role="toolbar"
        aria-orientation="vertical"
        aria-label="Canvas tools"
        className="flex flex-col gap-1 rounded-2xl border border-slate-200/90 bg-white/95 p-1.5 shadow-lg backdrop-blur-sm"
      >
        {TOOLS.map((tool, index) => {
          const disabled = tool.requiresEdit && !canEdit;
          const isActive = effectiveTool === tool.id && !disabled;
          const Icon = tool.icon;

          return (
            <React.Fragment key={tool.id}>
              {index === 2 && (
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  className="my-0.5 border-t border-slate-200"
                />
              )}
              <button
                type="button"
                aria-disabled={disabled}
                onClick={() => {
                  if (!disabled) onSelectTool(tool.id);
                }}
                title={`${tool.label} (${tool.shortcut})`}
                aria-label={`${tool.label} (${tool.shortcut})`}
                aria-pressed={isActive}
                className={`group relative flex min-h-10 min-w-10 items-center justify-center rounded-xl transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-1 ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : disabled
                    ? 'cursor-not-allowed text-slate-300'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute bottom-1 right-1 text-[9px] font-bold ${
                    isActive
                      ? 'text-indigo-200'
                      : disabled
                      ? 'text-slate-300'
                      : 'text-slate-400'
                  }`}
                >
                  {tool.shortcut}
                </span>
              </button>
            </React.Fragment>
          );
        })}

        {canEdit && onCreateStickiesFromVoice && (
          <>
            <div
              role="separator"
              aria-orientation="horizontal"
              className="my-0.5 border-t border-slate-200"
            />
            <VoiceStickyButton
              canEdit={canEdit}
              onCreateStickiesFromIdeas={onCreateStickiesFromVoice}
            />
          </>
        )}
      </div>

      {!canEdit && (
        <div className="mt-1 flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50/95 px-2.5 py-1 text-[11px] font-semibold text-amber-800 shadow-sm">
          <Lock className="h-3 w-3 text-amber-600" />
          <span>Read-only mode</span>
        </div>
      )}
    </aside>
  );
}
