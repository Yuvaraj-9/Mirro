import { v4 as uuidv4 } from 'uuid';
import { generateStructuredJson } from '../gemini.js';
import { computeBounds } from '../layout.js';
import { applyAiBatchToSync, fetchBoardObjects } from '../syncClient.js';
import { AiUserError, BoardObjectRecord } from '../types.js';

interface ClusterTheme {
  title: string;
  stickyIds: string[];
}

interface ClusterGeminiSchema {
  themes: ClusterTheme[];
}

const THEME_PALETTE = [
  { sticky: '#FEF08A', frame: '#FEFCE8' },
  { sticky: '#DBEAFE', frame: '#EFF6FF' },
  { sticky: '#DCFCE7', frame: '#F0FDF4' },
  { sticky: '#FCE7F3', frame: '#FDF2F8' },
  { sticky: '#EDE9FE', frame: '#F5F3FF' },
  { sticky: '#FFEDD5', frame: '#FFF7ED' },
];

function buildFallbackClusters(stickies: BoardObjectRecord[]): ClusterGeminiSchema {
  const buckets: Array<{ title: string; keywords: RegExp; ids: string[] }> = [
    {
      title: 'Product & User Experience',
      keywords: /\b(ui|ux|design|user|frontend|onboarding|screen|mobile|layout|view|customer)\b/i,
      ids: [],
    },
    {
      title: 'Architecture & Engineering',
      keywords: /\b(api|db|database|redis|cache|sync|server|scale|perf|latency|auth|backend|bug|fix)\b/i,
      ids: [],
    },
    {
      title: 'Roadmap & Action Items',
      keywords: /\b(launch|ship|goal|milestone|sprint|plan|metric|risk|todo|next|test|deploy)\b/i,
      ids: [],
    },
  ];

  const unmatched: string[] = [];
  for (const s of stickies) {
    const text = s.text || '';
    const hit = buckets.find((b) => b.keywords.test(text));
    if (hit) {
      hit.ids.push(s.id);
    } else {
      unmatched.push(s.id);
    }
  }

  const activeThemes = buckets
    .filter((b) => b.ids.length > 0)
    .map((b) => ({ title: b.title, stickyIds: b.ids }));

  if (activeThemes.length === 0) {
    // Evenly split into 2 or 3 clean theme groups
    const groupCount = stickies.length >= 6 ? 3 : 2;
    const names = ['Theme A — Core Ideas', 'Theme B — Execution', 'Theme C — Follow-ups'];
    const groups: ClusterTheme[] = Array.from({ length: groupCount }, (_, i) => ({
      title: names[i],
      stickyIds: [],
    }));
    stickies.forEach((s, idx) => {
      groups[idx % groupCount].stickyIds.push(s.id);
    });
    return { themes: groups.filter((g) => g.stickyIds.length > 0) };
  }

  if (unmatched.length > 0) {
    activeThemes.push({ title: 'General Notes', stickyIds: unmatched });
  }

  return { themes: activeThemes };
}

function normalizeThemes(
  raw: ClusterGeminiSchema,
  stickies: BoardObjectRecord[]
): ClusterTheme[] {
  const validIds = new Set(stickies.map((s) => s.id));
  const assigned = new Set<string>();
  const cleaned: ClusterTheme[] = [];

  for (const theme of raw.themes.slice(0, 6)) {
    const title = (theme.title || 'Theme').trim().slice(0, 80) || 'Theme';
    const ids: string[] = [];
    for (const id of theme.stickyIds || []) {
      if (validIds.has(id) && !assigned.has(id)) {
        assigned.add(id);
        ids.push(id);
      }
    }
    if (ids.length > 0) {
      cleaned.push({ title, stickyIds: ids });
    }
  }

  const missing: string[] = [];
  for (const s of stickies) {
    if (!assigned.has(s.id)) {
      missing.push(s.id);
    }
  }

  if (missing.length > 0) {
    cleaned.push({ title: 'General', stickyIds: missing });
  }

  return cleaned;
}

export async function runClusterProcessor(params: {
  boardId: string;
  userId: string;
  jobId: string;
  payload: Record<string, unknown>;
  onStage: (status: 'analyzing' | 'generating' | 'applying', progress: number, msg: string) => Promise<void>;
}) {
  const { boardId, userId, jobId, payload, onStage } = params;

  await onStage('analyzing', 25, 'Reading sticky notes on board…');
  const allObjects = await fetchBoardObjects(boardId);

  const selectedIds = Array.isArray(payload.selectedIds)
    ? payload.selectedIds.filter((id): id is string => typeof id === 'string')
    : [];
  const selectedSet = new Set(selectedIds);

  const targetStickies =
    selectedSet.size > 0
      ? allObjects.filter(
          (o) => o.type === 'sticky' && selectedSet.has(o.id)
        )
      : allObjects.filter((o) => o.type === 'sticky');

  if (targetStickies.length < 2) {
    throw new AiUserError(
      'Select or add at least 2 sticky notes to cluster.'
    );
  }

  await onStage(
    'generating',
    55,
    `Clustering ${targetStickies.length} sticky notes into themes…`
  );

  const stickyDigest = targetStickies.map((s) => ({
    id: s.id,
    text: (s.text || '(empty note)').slice(0, 240),
  }));

  const prompt = `You are an expert workshop facilitator clustering whiteboard sticky notes into 2 to 6 concise, meaningful themes.
Input sticky notes JSON:
${JSON.stringify(stickyDigest, null, 2)}

Return ONLY valid JSON matching this exact schema:
{
  "themes": [
    {
      "title": "Short Theme Name (2-5 words)",
      "stickyIds": ["<exact-sticky-uuid>"]
    }
  ]
}
Rules:
- Every input sticky ID MUST appear in exactly one theme.
- Create between 2 and ${Math.min(6, targetStickies.length)} themes.`;

  const { data: rawResult, usedFallback } = await generateStructuredJson(
    prompt,
    (parsed): ClusterGeminiSchema => {
      const obj = parsed as { themes?: unknown };
      if (!obj || !Array.isArray(obj.themes) || obj.themes.length === 0) {
        throw new Error('Missing themes array');
      }
      return obj as ClusterGeminiSchema;
    },
    () => buildFallbackClusters(targetStickies)
  );

  const themes = normalizeThemes(rawResult, targetStickies);
  const stickyById = new Map(targetStickies.map((s) => [s.id, s]));

  // Anchor near original stickies' top-left
  const originX = Math.round(
    Math.min(...targetStickies.map((s) => s.x || 0))
  );
  const originY = Math.round(
    Math.min(...targetStickies.map((s) => s.y || 0)) + 28
  );

  const creates: Array<Record<string, unknown>> = [];
  const updates: Array<{ id: string; changes: Record<string, unknown> }> = [];
  const frameBoxes: Array<{ x: number; y: number; w: number; h: number }> = [];

  const maxFramesPerRow = 3;
  const frameGap = 60;
  const padX = 24;
  const padTop = 36;
  const padBottom = 36;
  const cellGap = 24;
  const stickyW = 200;
  const stickyH = 150;

  let cursorX = originX;
  let cursorY = originY;
  let rowMaxHeight = 0;

  let baseZ = allObjects.reduce(
    (acc, o) => Math.max(acc, o.zIndex || 0),
    Date.now()
  );

  themes.forEach((theme, idx) => {
    if (idx > 0 && idx % maxFramesPerRow === 0) {
      cursorX = originX;
      cursorY += rowMaxHeight + frameGap + 28;
      rowMaxHeight = 0;
    }

    const cols = theme.stickyIds.length === 1 ? 1 : 2;
    const rows = Math.ceil(theme.stickyIds.length / cols);
    const frameW = padX * 2 + cols * stickyW + (cols - 1) * cellGap;
    const frameH = padTop + padBottom + rows * stickyH + (rows - 1) * cellGap;

    const frameId = uuidv4();
    const palette = THEME_PALETTE[idx % THEME_PALETTE.length];

    creates.push({
      id: frameId,
      type: 'frame',
      x: cursorX,
      y: cursorY,
      w: frameW,
      h: frameH,
      text: theme.title,
      color: palette.frame,
      parentId: null,
      zIndex: ++baseZ,
      createdBy: userId,
    });

    frameBoxes.push({ x: cursorX, y: cursorY, w: frameW, h: frameH });

    theme.stickyIds.forEach((stickyId, sIdx) => {
      const orig = stickyById.get(stickyId);
      if (!orig) return;
      const col = sIdx % cols;
      const row = Math.floor(sIdx / cols);
      const sx = cursorX + padX + col * (stickyW + cellGap);
      const sy = cursorY + padTop + row * (stickyH + cellGap);

      updates.push({
        id: stickyId,
        changes: {
          x: sx,
          y: sy,
          w: stickyW,
          h: stickyH,
          color: palette.sticky,
          parentId: frameId,
          zIndex: ++baseZ,
        },
      });
    });

    cursorX += frameW + frameGap;
    rowMaxHeight = Math.max(rowMaxHeight, frameH);
  });

  await onStage('applying', 85, 'Applying clustered theme frames to canvas…');
  const applied = await applyAiBatchToSync(boardId, {
    creates,
    updates,
    meta: { jobId, action: 'cluster', requestedBy: userId },
  });

  return {
    themeCount: themes.length,
    clusteredCount: updates.length,
    themes: themes.map((t) => ({ title: t.title, count: t.stickyIds.length })),
    createdIds: applied.createdIds,
    updatedIds: applied.updatedIds,
    bounds: computeBounds(frameBoxes),
    usedFallback,
  };
}
