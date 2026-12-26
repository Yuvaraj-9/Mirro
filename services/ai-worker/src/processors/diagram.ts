import dagre from '@dagrejs/dagre';
import { v4 as uuidv4 } from 'uuid';
import { generateStructuredJson } from '../gemini.js';
import { computeBounds, findEmptyCanvasOrigin } from '../layout.js';
import { applyAiBatchToSync, fetchBoardObjects } from '../syncClient.js';
import { AiUserError } from '../types.js';

interface DiagramNodeSpec {
  key: string;
  type: 'rect' | 'ellipse' | 'sticky';
  label: string;
  color?: string;
}

interface DiagramEdgeSpec {
  from: string;
  to: string;
  label?: string;
}

interface DiagramGeminiSchema {
  title: string;
  direction: 'LR' | 'TB';
  nodes: DiagramNodeSpec[];
  edges: DiagramEdgeSpec[];
}

const NODE_COLORS: Record<'rect' | 'ellipse' | 'sticky', string> = {
  ellipse: '#FCE7F3',
  rect: '#DBEAFE',
  sticky: '#FEF08A',
};

function buildFallbackDiagram(userPrompt: string): DiagramGeminiSchema {
  const lower = userPrompt.toLowerCase();

  if (lower.includes('url') && lower.includes('shorten')) {
    return {
      title: 'URL Shortener System Architecture',
      direction: 'LR',
      nodes: [
        { key: 'client', type: 'ellipse', label: 'Web / Mobile Client', color: '#FCE7F3' },
        { key: 'cdn', type: 'rect', label: 'API Gateway & Rate Limiter', color: '#E9D5FF' },
        { key: 'write_svc', type: 'rect', label: 'URL Shortening Service\n(Base62 / Snowflake ID)', color: '#DBEAFE' },
        { key: 'read_svc', type: 'rect', label: 'Redirect Service\n(HTTP 301/302)', color: '#DBEAFE' },
        { key: 'redis', type: 'rect', label: 'Redis Hot-Link Cache', color: '#FED7AA' },
        { key: 'db', type: 'rect', label: 'PostgreSQL / Cassandra\nURL Mappings', color: '#BBF7D0' },
        { key: 'analytics', type: 'sticky', label: 'Async Click Analytics\nvia Kafka Queue', color: '#FEF08A' },
      ],
      edges: [
        { from: 'client', to: 'cdn', label: 'HTTPS' },
        { from: 'cdn', to: 'write_svc', label: 'POST /shorten' },
        { from: 'cdn', to: 'read_svc', label: 'GET /:slug' },
        { from: 'read_svc', to: 'redis', label: 'Cache Lookup' },
        { from: 'read_svc', to: 'db', label: 'Cache Miss' },
        { from: 'write_svc', to: 'db', label: 'Persist Slug' },
        { from: 'read_svc', to: 'analytics', label: 'Emit Event' },
      ],
    };
  }

  if (lower.includes('checkout') || lower.includes('commerce') || lower.includes('payment')) {
    return {
      title: 'E-Commerce Checkout Flow',
      direction: 'LR',
      nodes: [
        { key: 'shopper', type: 'ellipse', label: 'Shopper Cart', color: '#FCE7F3' },
        { key: 'checkout', type: 'rect', label: 'Checkout Orchestrator', color: '#DBEAFE' },
        { key: 'inventory', type: 'rect', label: 'Inventory Reservation', color: '#BBF7D0' },
        { key: 'payment', type: 'rect', label: 'Payment Gateway', color: '#FED7AA' },
        { key: 'order_db', type: 'rect', label: 'Orders Database', color: '#E9D5FF' },
        { key: 'notify', type: 'ellipse', label: 'Receipt & Fulfillment', color: '#DCFCE7' },
      ],
      edges: [
        { from: 'shopper', to: 'checkout', label: 'Submit Order' },
        { from: 'checkout', to: 'inventory', label: 'Hold Stock' },
        { from: 'inventory', to: 'payment', label: 'Charge Card' },
        { from: 'payment', to: 'order_db', label: 'Confirm Paid' },
        { from: 'order_db', to: 'notify', label: 'Dispatch' },
      ],
    };
  }

  const cleanTopic = userPrompt.trim().slice(0, 60) || 'System Workflow';
  return {
    title: `Diagram: ${cleanTopic}`,
    direction: 'LR',
    nodes: [
      { key: 'entry', type: 'ellipse', label: 'User / Request Entry', color: '#FCE7F3' },
      { key: 'gateway', type: 'rect', label: 'Ingress & Auth Layer', color: '#E9D5FF' },
      { key: 'core', type: 'rect', label: `Core Service\n(${cleanTopic.slice(0, 28)})`, color: '#DBEAFE' },
      { key: 'cache', type: 'rect', label: 'In-Memory Cache', color: '#FED7AA' },
      { key: 'store', type: 'rect', label: 'Primary Data Store', color: '#BBF7D0' },
      { key: 'worker', type: 'sticky', label: 'Async Background Worker', color: '#FEF08A' },
    ],
    edges: [
      { from: 'entry', to: 'gateway', label: 'Request' },
      { from: 'gateway', to: 'core', label: 'Authorized' },
      { from: 'core', to: 'cache', label: 'Read/Write' },
      { from: 'core', to: 'store', label: 'Persist' },
      { from: 'core', to: 'worker', label: 'Enqueue Job' },
    ],
  };
}

export async function runDiagramProcessor(params: {
  boardId: string;
  userId: string;
  jobId: string;
  payload: Record<string, unknown>;
  onStage: (status: 'analyzing' | 'generating' | 'applying', progress: number, msg: string) => Promise<void>;
}) {
  const { boardId, userId, jobId, payload, onStage } = params;

  const userPrompt =
    typeof payload.prompt === 'string' ? payload.prompt.trim() : '';
  if (!userPrompt) {
    throw new AiUserError('Diagram prompt is required.');
  }

  await onStage('analyzing', 25, 'Analyzing board layout & prompt…');
  const existingObjects = await fetchBoardObjects(boardId);
  const origin = findEmptyCanvasOrigin(existingObjects);

  await onStage('generating', 55, 'Generating architecture graph with Gemini…');

  const geminiPrompt = `You are a principal software architect generating a clean, editable whiteboard diagram.
User prompt: "${userPrompt}"

Return ONLY valid JSON matching this exact schema:
{
  "title": "Concise Diagram Title",
  "direction": "LR" | "TB",
  "nodes": [
    {
      "key": "n1",
      "type": "rect" | "ellipse" | "sticky",
      "label": "Clear Node Label",
      "color": "#DBEAFE"
    }
  ],
  "edges": [
    {
      "from": "n1",
      "to": "n2",
      "label": "short edge label"
    }
  ]
}
Guidelines:
- Generate between 5 and 11 nodes and clean directed edges.
- Use "ellipse" (#FCE7F3) for users/clients/start/end, "rect" (#DBEAFE, #BBF7D0, #E9D5FF, #FED7AA) for services/databases/caches/gateways, and "sticky" (#FEF08A) for callout notes.
- Every edge "from" and "to" must reference an existing node "key".`;

  const { data: diagram, usedFallback } = await generateStructuredJson(
    geminiPrompt,
    (parsed): DiagramGeminiSchema => {
      const obj = parsed as Partial<DiagramGeminiSchema>;
      if (
        !obj ||
        !Array.isArray(obj.nodes) ||
        obj.nodes.length < 2 ||
        !Array.isArray(obj.edges)
      ) {
        throw new Error('Invalid diagram schema');
      }
      return {
        title: (obj.title || 'Generated Diagram').trim().slice(0, 120),
        direction: obj.direction === 'TB' ? 'TB' : 'LR',
        nodes: obj.nodes.slice(0, 16),
        edges: obj.edges.slice(0, 28),
      };
    },
    () => buildFallbackDiagram(userPrompt)
  );

  // Run @dagrejs/dagre auto-layout
  const g = new dagre.graphlib.Graph();
  g.setGraph({
    rankdir: diagram.direction || 'LR',
    nodesep: 60,
    ranksep: 100,
    marginx: 40,
    marginy: 40,
  });
  g.setDefaultEdgeLabel(() => ({}));

  const validNodeSpecs: DiagramNodeSpec[] = [];
  const seenKeys = new Set<string>();

  for (const rawNode of diagram.nodes) {
    if (!rawNode || typeof rawNode.key !== 'string' || !rawNode.key.trim()) {
      continue;
    }
    const key = rawNode.key.trim();
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const nodeType: 'rect' | 'ellipse' | 'sticky' =
      rawNode.type === 'ellipse' || rawNode.type === 'sticky'
        ? rawNode.type
        : 'rect';

    const width = nodeType === 'ellipse' ? 190 : nodeType === 'sticky' ? 200 : 210;
    const height = nodeType === 'ellipse' ? 84 : nodeType === 'sticky' ? 110 : 90;

    g.setNode(key, { width, height });
    validNodeSpecs.push({
      key,
      type: nodeType,
      label: (rawNode.label || key).trim().slice(0, 140),
      color:
        typeof rawNode.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(rawNode.color)
          ? rawNode.color
          : NODE_COLORS[nodeType],
    });
  }

  const validEdges: DiagramEdgeSpec[] = [];
  for (const rawEdge of diagram.edges) {
    if (
      !rawEdge ||
      typeof rawEdge.from !== 'string' ||
      typeof rawEdge.to !== 'string'
    ) {
      continue;
    }
    const from = rawEdge.from.trim();
    const to = rawEdge.to.trim();
    if (from !== to && seenKeys.has(from) && seenKeys.has(to)) {
      g.setEdge(from, to);
      validEdges.push({
        from,
        to,
        label: typeof rawEdge.label === 'string' ? rawEdge.label.trim().slice(0, 50) : '',
      });
    }
  }

  dagre.layout(g);

  const frameId = uuidv4();
  const keyToUuid = new Map<string, string>();
  const keyToBox = new Map<
    string,
    { x: number; y: number; w: number; h: number }
  >();

  let baseZ = existingObjects.reduce(
    (acc, o) => Math.max(acc, o.zIndex || 0),
    Date.now()
  );

  const frameZ = ++baseZ;
  const shapeCreates: Array<Record<string, unknown>> = [];

  for (const spec of validNodeSpecs) {
    const layoutNode = g.node(spec.key);
    const w = layoutNode?.width ?? 210;
    const h = layoutNode?.height ?? 90;
    const cx = Number.isFinite(layoutNode?.x) ? layoutNode.x : 150;
    const cy = Number.isFinite(layoutNode?.y) ? layoutNode.y : 120;

    const topLeftX = Math.round(origin.x + 40 + (cx - w / 2));
    const topLeftY = Math.round(origin.y + 56 + (cy - h / 2));
    const nodeUuid = uuidv4();

    keyToUuid.set(spec.key, nodeUuid);
    keyToBox.set(spec.key, { x: topLeftX, y: topLeftY, w, h });

    shapeCreates.push({
      id: nodeUuid,
      type: spec.type,
      x: topLeftX,
      y: topLeftY,
      w,
      h,
      text: spec.label,
      color: spec.color ?? NODE_COLORS[spec.type],
      parentId: frameId,
      zIndex: ++baseZ,
      createdBy: userId,
    });
  }

  const shapeBounds = computeBounds(Array.from(keyToBox.values()));
  const frameBox = {
    x: shapeBounds.x - 40,
    y: shapeBounds.y - 48,
    w: shapeBounds.w + 80,
    h: shapeBounds.h + 88,
  };

  const outerFrame: Record<string, unknown> = {
    id: frameId,
    type: 'frame',
    x: frameBox.x,
    y: frameBox.y,
    w: frameBox.w,
    h: frameBox.h,
    text: diagram.title,
    color: '#F8FAFC',
    parentId: null,
    zIndex: frameZ,
    createdBy: userId,
  };

  const connectorCreates: Array<Record<string, unknown>> = [];
  for (const edge of validEdges) {
    const fromUuid = keyToUuid.get(edge.from);
    const toUuid = keyToUuid.get(edge.to);
    const b1 = keyToBox.get(edge.from);
    const b2 = keyToBox.get(edge.to);
    if (!fromUuid || !toUuid || !b1 || !b2) continue;

    const c1x = Math.round(b1.x + b1.w / 2);
    const c1y = Math.round(b1.y + b1.h / 2);
    const c2x = Math.round(b2.x + b2.w / 2);
    const c2y = Math.round(b2.y + b2.h / 2);

    connectorCreates.push({
      id: uuidv4(),
      type: 'connector',
      x: Math.min(c1x, c2x),
      y: Math.min(c1y, c2y),
      w: Math.abs(c2x - c1x),
      h: Math.abs(c2y - c1y),
      text: edge.label || '',
      color: '#475569',
      fromId: fromUuid,
      toId: toUuid,
      points: [c1x, c1y, c2x, c2y],
      parentId: frameId,
      zIndex: ++baseZ,
      createdBy: userId,
    });
  }

  await onStage('applying', 85, 'Syncing diagram nodes & connectors to canvas…');
  const applied = await applyAiBatchToSync(boardId, {
    creates: [outerFrame, ...shapeCreates, ...connectorCreates],
    meta: { jobId, action: 'diagram', requestedBy: userId },
  });

  return {
    title: diagram.title,
    nodeCount: shapeCreates.length,
    edgeCount: connectorCreates.length,
    createdIds: applied.createdIds,
    bounds: frameBox,
    usedFallback,
  };
}
