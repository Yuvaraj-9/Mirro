import { useEffect, useRef } from 'react';
import { Columns3, LayoutGrid, Network, X } from 'lucide-react';
import type { BoardObject, CanvasBounds } from '../../types/api';
import type { CreateObjectInput } from '../../hooks/useBoardSync';

export type TemplateId = 'retro' | 'journey' | 'architecture';

interface TemplatesModalProps {
  open: boolean;
  existingObjects: BoardObject[];
  onClose: () => void;
  onInsertTemplate: (
    items: CreateObjectInput[],
    bounds: CanvasBounds,
    label: string
  ) => void;
}

function findEmptyCanvasOrigin(objects: BoardObject[]): { x: number; y: number } {
  if (objects.length === 0) return { x: 100, y: 100 };
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  for (const obj of objects) {
    if (obj.type === 'connector') continue;
    maxX = Math.max(maxX, obj.x + Math.max(30, obj.w || 100));
    minY = Math.min(minY, obj.y);
  }
  if (!Number.isFinite(maxX) || !Number.isFinite(minY)) {
    return { x: 100, y: 100 };
  }
  return { x: Math.round(maxX + 140), y: Math.round(minY) };
}

function uid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tpl-${Math.random().toString(36).slice(2)}-${Date.now()}`;
}

function buildTemplateObjects(
  templateId: TemplateId,
  origin: { x: number; y: number }
): { items: CreateObjectInput[]; bounds: CanvasBounds; label: string } {
  const baseZ = Date.now();
  const items: CreateObjectInput[] = [];

  if (templateId === 'retro') {
    const outerId = uid();
    const ox = origin.x;
    const oy = origin.y;
    const colW = 280;
    const colH = 440;
    const gap = 36;
    const pad = 32;
    const totalW = pad * 2 + colW * 3 + gap * 2;
    const totalH = 540;

    items.push({
      id: outerId,
      type: 'frame',
      x: ox,
      y: oy,
      w: totalW,
      h: totalH,
      text: 'Sprint Retrospective',
      color: '#F8FAFC',
      zIndex: baseZ,
    });

    const cols = [
      {
        title: 'What Went Well',
        frameColor: '#DCFCE7',
        stickyColor: '#BBF7D0',
        notes: [
          'Zero-downtime deployment pipeline ran smoothly',
          'Strong collaboration across API & UI teams',
        ],
      },
      {
        title: 'What Needs Improvement',
        frameColor: '#FEF3C7',
        stickyColor: '#FEF08A',
        notes: [
          'Staging database resets slowed QA verification',
          'Need clearer API contract docs before sprint start',
        ],
      },
      {
        title: 'Action Items',
        frameColor: '#DBEAFE',
        stickyColor: '#BFDBFE',
        notes: [
          'Automate seed fixtures in CI pipeline',
          'Add PR checklist for RBAC edge cases',
        ],
      },
    ];

    cols.forEach((col, i) => {
      const colId = uid();
      const cx = ox + pad + i * (colW + gap);
      const cy = oy + 62;

      items.push({
        id: colId,
        type: 'frame',
        x: cx,
        y: cy,
        w: colW,
        h: colH,
        text: col.title,
        color: col.frameColor,
        parentId: outerId,
        zIndex: baseZ + 1 + i,
      });

      col.notes.forEach((note, j) => {
        items.push({
          id: uid(),
          type: 'sticky',
          x: cx + 28,
          y: cy + 44 + j * 176,
          w: 224,
          h: 148,
          text: note,
          color: col.stickyColor,
          parentId: colId,
          zIndex: baseZ + 10 + i * 5 + j,
        });
      });
    });

    return {
      items,
      bounds: { x: ox, y: oy, w: totalW, h: totalH },
      label: 'Sprint Retrospective',
    };
  }

  if (templateId === 'journey') {
    const outerId = uid();
    const ox = origin.x;
    const oy = origin.y;
    const stages = [
      '1. Discovery',
      '2. Onboarding',
      '3. Core Action',
      '4. Collaboration',
      '5. Retention',
    ];
    const colW = 220;
    const gap = 36;
    const pad = 32;
    const totalW = pad * 2 + stages.length * colW + (stages.length - 1) * gap;
    const totalH = 660;

    items.push({
      id: outerId,
      type: 'frame',
      x: ox,
      y: oy,
      w: totalW,
      h: totalH,
      text: 'User Journey Map',
      color: '#F8FAFC',
      zIndex: baseZ,
    });

    const stageIds: string[] = [];
    stages.forEach((stage, i) => {
      const stageId = uid();
      stageIds.push(stageId);
      const sx = ox + pad + i * (colW + gap);
      const sy = oy + 62;

      items.push({
        id: stageId,
        type: 'rect',
        x: sx,
        y: sy,
        w: colW,
        h: 58,
        text: stage,
        color: '#DBEAFE',
        parentId: outerId,
        zIndex: baseZ + 5 + i,
      });

      const rows = [
        { label: `User Goal:\nStage ${i + 1} objective`, color: '#DCFCE7' },
        { label: `Pain Points:\nFriction to solve`, color: '#FECACA' },
        { label: `Opportunities:\nFeature ideas`, color: '#FEF08A' },
      ];

      rows.forEach((row, r) => {
        items.push({
          id: uid(),
          type: 'sticky',
          x: sx + 10,
          y: sy + 92 + r * 164,
          w: 200,
          h: 136,
          text: row.label,
          color: row.color,
          parentId: outerId,
          zIndex: baseZ + 20 + i * 5 + r,
        });
      });

      if (i > 0) {
        items.push({
          id: uid(),
          type: 'connector',
          x: sx - gap,
          y: sy + 29,
          w: gap,
          h: 2,
          text: '',
          color: '#475569',
          fromId: stageIds[i - 1],
          toId: stageId,
          parentId: outerId,
          zIndex: baseZ + 50 + i,
        });
      }
    });

    return {
      items,
      bounds: { x: ox, y: oy, w: totalW, h: totalH },
      label: 'User Journey Map',
    };
  }

  // System Architecture Starter
  const outerId = uid();
  const ox = origin.x;
  const oy = origin.y;
  const totalW = 1040;
  const totalH = 380;

  items.push({
    id: outerId,
    type: 'frame',
    x: ox,
    y: oy,
    w: totalW,
    h: totalH,
    text: 'System Architecture Blueprint',
    color: '#F8FAFC',
    zIndex: baseZ,
  });

  const clientId = uid();
  const gwId = uid();
  const svcId = uid();
  const cacheId = uid();
  const dbId = uid();

  const nodes: CreateObjectInput[] = [
    {
      id: clientId,
      type: 'ellipse',
      x: ox + 40,
      y: oy + 145,
      w: 170,
      h: 90,
      text: 'Client\n(Web / Mobile)',
      color: '#FCE7F3',
      parentId: outerId,
      zIndex: baseZ + 1,
    },
    {
      id: gwId,
      type: 'rect',
      x: ox + 275,
      y: oy + 145,
      w: 190,
      h: 90,
      text: 'API Gateway\n& Auth',
      color: '#E9D5FF',
      parentId: outerId,
      zIndex: baseZ + 2,
    },
    {
      id: svcId,
      type: 'rect',
      x: ox + 530,
      y: oy + 145,
      w: 190,
      h: 90,
      text: 'Core Service\n(Business Logic)',
      color: '#DBEAFE',
      parentId: outerId,
      zIndex: baseZ + 3,
    },
    {
      id: cacheId,
      type: 'rect',
      x: ox + 790,
      y: oy + 70,
      w: 190,
      h: 90,
      text: 'Redis Cache\n(Hot Keys)',
      color: '#FED7AA',
      parentId: outerId,
      zIndex: baseZ + 4,
    },
    {
      id: dbId,
      type: 'rect',
      x: ox + 790,
      y: oy + 225,
      w: 190,
      h: 90,
      text: 'PostgreSQL DB\n(Primary Store)',
      color: '#BBF7D0',
      parentId: outerId,
      zIndex: baseZ + 5,
    },
  ];
  items.push(...nodes);

  const edges: Array<[string, string, string]> = [
    [clientId, gwId, 'HTTPS'],
    [gwId, svcId, 'REST / WS'],
    [svcId, cacheId, 'Read/Write'],
    [svcId, dbId, 'Persist'],
  ];

  edges.forEach(([fromId, toId, text], i) => {
    items.push({
      id: uid(),
      type: 'connector',
      x: ox,
      y: oy,
      w: 100,
      h: 2,
      text,
      color: '#475569',
      fromId,
      toId,
      parentId: outerId,
      zIndex: baseZ + 10 + i,
    });
  });

  return {
    items,
    bounds: { x: ox, y: oy, w: totalW, h: totalH },
    label: 'System Architecture Blueprint',
  };
}

const TEMPLATE_CARDS: Array<{
  id: TemplateId;
  title: string;
  description: string;
  icon: typeof Columns3;
  accent: string;
}> = [
  {
    id: 'retro',
    title: 'Sprint Retrospective',
    description:
      '3 color-coded column frames (Went Well, Needs Improvement, Action Items) with starter sticky notes.',
    icon: Columns3,
    accent: 'from-emerald-500 to-teal-600',
  },
  {
    id: 'journey',
    title: 'User Journey Map',
    description:
      '5 horizontal stages linked by arrows, with Goal, Pain Points, and Opportunities rows.',
    icon: LayoutGrid,
    accent: 'from-indigo-500 to-violet-600',
  },
  {
    id: 'architecture',
    title: 'System Architecture Starter',
    description:
      'Client, API Gateway, Core Service, Redis Cache, and PostgreSQL connected with arrows.',
    icon: Network,
    accent: 'from-sky-500 to-blue-600',
  },
];

export function TemplatesModal({
  open,
  existingObjects,
  onClose,
  onInsertTemplate,
}: TemplatesModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) return null;

  const handleChoose = (id: TemplateId) => {
    const origin = findEmptyCanvasOrigin(existingObjects);
    const { items, bounds, label } = buildTemplateObjects(id, origin);
    onInsertTemplate(items, bounds, label);
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Insert Board Template
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Placed in an open area of the canvas in one atomic undoable step.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close templates dialog"
          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="grid gap-3 p-6 sm:grid-cols-3">
        {TEMPLATE_CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => handleChoose(card.id)}
              className="group flex flex-col items-start rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-left transition hover:border-indigo-400 hover:bg-indigo-50/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <div
                className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br ${card.accent} text-white shadow-sm`}
              >
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="mt-3 text-sm font-bold text-slate-900 group-hover:text-indigo-700">
                {card.title}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                {card.description}
              </p>
            </button>
          );
        })}
      </div>
    </dialog>
  );
}
