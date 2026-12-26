import { v4 as uuidv4 } from 'uuid';
import { generateStructuredJson } from '../gemini.js';
import { findEmptyCanvasOrigin } from '../layout.js';
import { applyAiBatchToSync, fetchBoardObjects } from '../syncClient.js';
import { AiUserError, BoardObjectRecord } from '../types.js';

export interface SummaryActionItem {
  task: string;
  owner?: string;
  priority: 'High' | 'Medium' | 'Low';
}

export interface BoardSummarySchema {
  title: string;
  overview: string;
  keyThemes: string[];
  decisions: string[];
  actionItems: SummaryActionItem[];
}

const PRIORITY_COLORS: Record<'High' | 'Medium' | 'Low', string> = {
  High: '#FECACA',
  Medium: '#FEF08A',
  Low: '#DCFCE7',
};

function buildFallbackSummary(
  textObjects: BoardObjectRecord[]
): BoardSummarySchema {
  const frames = textObjects.filter((o) => o.type === 'frame');
  const notes = textObjects.filter((o) => o.type !== 'frame');

  const sampleTexts = notes
    .map((n) => n.text.trim())
    .filter(Boolean)
    .slice(0, 8);

  const keyThemes =
    frames.length > 0
      ? frames.slice(0, 4).map((f) => f.text.trim())
      : sampleTexts.slice(0, 3).map((t) => t.slice(0, 48));

  const actionItems: SummaryActionItem[] = sampleTexts
    .slice(0, 4)
    .map((snippet, idx) => ({
      task: `Follow up on: ${snippet.slice(0, 70)}`,
      owner: idx === 0 ? 'Tech Lead' : idx === 1 ? 'Product' : 'Team',
      priority: idx === 0 ? 'High' : idx === 1 ? 'Medium' : 'Low',
    }));

  if (actionItems.length === 0) {
    actionItems.push({
      task: 'Review board items and assign owners',
      owner: 'Team',
      priority: 'Medium',
    });
  }

  return {
    title: 'AI Board Summary & Action Items',
    overview: `Synthesized ${textObjects.length} board items across ${Math.max(
      1,
      frames.length
    )} section(s), highlighting core architecture components, themes, and prioritized next steps.`,
    keyThemes: keyThemes.length > 0 ? keyThemes : ['Core Board Discussion'],
    decisions: [
      'Aligned on core architecture & workflow structure captured on board.',
      'Prioritized actionable follow-ups from active sticky notes.',
    ],
    actionItems,
  };
}

export async function runSummarizeProcessor(params: {
  boardId: string;
  userId: string;
  jobId: string;
  onStage: (status: 'analyzing' | 'generating' | 'applying', progress: number, msg: string) => Promise<void>;
}) {
  const { boardId, userId, jobId, onStage } = params;

  await onStage('analyzing', 25, 'Reading board frames, shapes & notes…');
  const allObjects = await fetchBoardObjects(boardId);
  const textObjects = allObjects.filter(
    (o) => typeof o.text === 'string' && o.text.trim().length > 0
  );

  if (textObjects.length === 0) {
    throw new AiUserError(
      'Add some notes or shapes to the board before summarizing.'
    );
  }

  const origin = findEmptyCanvasOrigin(allObjects);

  await onStage(
    'generating',
    55,
    'Synthesizing executive summary & action items…'
  );

  const digest = textObjects.slice(0, 120).map((o) => ({
    type: o.type,
    text: o.text.trim().slice(0, 200),
  }));

  const prompt = `You are an executive workshop facilitator summarizing a collaborative whiteboard.
Board contents JSON:
${JSON.stringify(digest, null, 2)}

Return ONLY valid JSON matching this exact schema:
{
  "title": "AI Board Summary",
  "overview": "2-3 sentence executive summary of the board",
  "keyThemes": ["Theme 1", "Theme 2"],
  "decisions": ["Key takeaway or decision 1"],
  "actionItems": [
    {
      "task": "Concrete actionable next step",
      "owner": "Role or Owner",
      "priority": "High" | "Medium" | "Low"
    }
  ]
}
Include 2 to 6 concrete actionItems.`;

  const { data: summary, usedFallback } = await generateStructuredJson(
    prompt,
    (parsed): BoardSummarySchema => {
      const obj = parsed as Partial<BoardSummarySchema>;
      if (
        !obj ||
        typeof obj.overview !== 'string' ||
        !obj.overview.trim() ||
        !Array.isArray(obj.actionItems) ||
        obj.actionItems.length === 0
      ) {
        throw new Error('Invalid summary schema');
      }
      return {
        title: (obj.title || 'AI Board Summary').trim().slice(0, 100),
        overview: obj.overview.trim(),
        keyThemes: Array.isArray(obj.keyThemes)
          ? obj.keyThemes.map(String).slice(0, 6)
          : [],
        decisions: Array.isArray(obj.decisions)
          ? obj.decisions.map(String).slice(0, 5)
          : [],
        actionItems: obj.actionItems.slice(0, 8).map((item) => ({
          task: String(item.task || 'Follow up').trim(),
          owner: item.owner ? String(item.owner).trim() : 'Team',
          priority:
            item.priority === 'High' || item.priority === 'Low'
              ? item.priority
              : 'Medium',
        })),
      };
    },
    () => buildFallbackSummary(textObjects)
  );

  // Layout Summary Frame + Overview Card + Action Item Stickies
  const padX = 28;
  const padTop = 36;
  const padBottom = 32;
  const stickyW = 205;
  const stickyH = 145;
  const gap = 22;
  const cols = Math.min(3, Math.max(2, summary.actionItems.length));
  const rows = Math.ceil(summary.actionItems.length / cols);

  const innerWidth = Math.max(640, cols * stickyW + (cols - 1) * gap);
  const overviewH = 185;
  const frameW = innerWidth + padX * 2;
  const frameH =
    padTop + overviewH + 26 + rows * stickyH + Math.max(0, rows - 1) * gap + padBottom;

  const frameId = uuidv4();
  let baseZ = allObjects.reduce(
    (acc, o) => Math.max(acc, o.zIndex || 0),
    Date.now()
  );

  const summaryFrame: Record<string, unknown> = {
    id: frameId,
    type: 'frame',
    x: origin.x,
    y: origin.y,
    w: frameW,
    h: frameH,
    text: summary.title || 'AI Board Summary',
    color: '#F8FAFC',
    parentId: null,
    zIndex: ++baseZ,
    createdBy: userId,
  };

  const themesLine =
    summary.keyThemes.length > 0
      ? `\n\nThemes: ${summary.keyThemes.join(' • ')}`
      : '';
  const overviewCard: Record<string, unknown> = {
    id: uuidv4(),
    type: 'rect',
    x: origin.x + padX,
    y: origin.y + padTop,
    w: innerWidth,
    h: overviewH,
    text: `${summary.overview}${themesLine}`.slice(0, 480),
    color: '#EFF6FF',
    parentId: frameId,
    zIndex: ++baseZ,
    createdBy: userId,
  };

  const actionStickies: Array<Record<string, unknown>> =
    summary.actionItems.map((item, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const sx = origin.x + padX + col * (stickyW + gap);
      const sy = origin.y + padTop + overviewH + 26 + row * (stickyH + gap);
      const ownerSuffix = item.owner ? `\n— ${item.owner}` : '';

      return {
        id: uuidv4(),
        type: 'sticky',
        x: sx,
        y: sy,
        w: stickyW,
        h: stickyH,
        text: `[${item.priority.toUpperCase()}] ${item.task}${ownerSuffix}`,
        color: PRIORITY_COLORS[item.priority] ?? '#FEF08A',
        parentId: frameId,
        zIndex: ++baseZ,
        createdBy: userId,
      };
    });

  await onStage('applying', 85, 'Placing summary & action cards on canvas…');
  const applied = await applyAiBatchToSync(boardId, {
    creates: [summaryFrame, overviewCard, ...actionStickies],
    meta: { jobId, action: 'summarize', requestedBy: userId },
  });

  const bounds = {
    x: origin.x,
    y: origin.y,
    w: frameW,
    h: frameH,
  };

  return {
    summary,
    createdIds: applied.createdIds,
    bounds,
    usedFallback,
  };
}
