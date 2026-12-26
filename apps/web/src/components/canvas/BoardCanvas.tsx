import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type Konva from 'konva';
import {
  Arrow,
  Group,
  Layer,
  Line,
  Rect,
  Stage,
  Text,
  Transformer,
} from 'react-konva';
import type {
  BoardObject,
  BoardObjectType,
  CanvasBounds,
  RemotePresence,
} from '../../types/api';
import type {
  BatchObjectUpdate,
  CreateObjectInput,
} from '../../hooks/useBoardSync';
import {
  CanvasTool,
  clampScale,
  OBJECT_DEFAULTS,
  screenToWorld,
  ViewportState,
  ZOOM_STEP,
} from './types';
import { ObjectNode } from './ObjectNode';
import { ConnectorNode, resolveConnectorEndpoints } from './ConnectorNode';
import { TextEditorOverlay } from './TextEditorOverlay';
import { RemoteCursorsOverlay } from './RemoteCursorsOverlay';
import { CanvasToolbar } from './CanvasToolbar';
import { PropertiesBar } from './PropertiesBar';
import { ZoomControls } from './ZoomControls';

export interface FocusObjectRequest {
  objectId: string;
  nonce: number;
}

export interface FocusBoundsRequest {
  bounds: CanvasBounds;
  selectIds?: string[];
  nonce: number;
}

interface BoardCanvasProps {
  objects: BoardObject[];
  remotePresences: RemotePresence[];
  canEdit: boolean;
  canComment: boolean;
  canUndo: boolean;
  canRedo: boolean;
  unresolvedCountsByObjectId: Record<string, number>;
  focusObjectRequest: FocusObjectRequest | null;
  focusBoundsRequest?: FocusBoundsRequest | null;
  onUndo: () => void;
  onRedo: () => void;
  onStopCapturing: () => void;
  onCreateObject: (input: CreateObjectInput) => string | null;
  onCreateObjectsBatch?: (inputs: CreateObjectInput[]) => string[];
  onStageReady?: (stage: Konva.Stage | null) => void;
  onUpdateObject: (
    id: string,
    partial: Partial<Omit<BoardObject, 'id'>>
  ) => void;
  onUpdateObjectsBatch: (updates: BatchObjectUpdate[]) => void;
  onDeleteObjects: (ids: string[]) => void;
  onUpdateCursor: (worldPos: { x: number; y: number } | null) => void;
  onUpdateSelection: (selectedIds: string[]) => void;
  onSelectionIdsChange?: (selectedIds: string[]) => void;
  onOpenObjectComments: (objectId: string) => void;
  onQuickClusterStickies?: (stickyIds: string[]) => void;
}

interface MarqueeBox {
  startX: number;
  startY: number;
  currX: number;
  currY: number;
}

interface ConnectorDraft {
  fromId: string | null;
  startX: number;
  startY: number;
  currX: number;
  currY: number;
  awaitingSecondClick: boolean;
}

interface DragSession {
  anchorId: string;
  anchorStartX: number;
  anchorStartY: number;
  peers: Array<{ id: string; startX: number; startY: number }>;
  lastBroadcastAt: number;
}

const TRANSFORMER_ANCHORS = [
  'top-left',
  'top-center',
  'top-right',
  'middle-right',
  'bottom-right',
  'bottom-center',
  'bottom-left',
  'middle-left',
];

const TRANSFORMER_BOUND_BOX_FUNC = <
  T extends {
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
  }
>(
  oldBox: T,
  newBox: T
): T => {
  if (Math.abs(newBox.width) < 30 || Math.abs(newBox.height) < 24) {
    return oldBox;
  }
  return newBox;
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

function findContainingFrameId(
  cx: number,
  cy: number,
  frames: BoardObject[],
  excludeId?: string
): string | null {
  for (let i = frames.length - 1; i >= 0; i--) {
    const f = frames[i];
    if (f.id === excludeId) continue;
    if (cx >= f.x && cx <= f.x + f.w && cy >= f.y && cy <= f.y + f.h) {
      return f.id;
    }
  }
  return null;
}

function findTopmostShapeAtPoint(
  wx: number,
  wy: number,
  shapes: BoardObject[],
  frames: BoardObject[]
): BoardObject | null {
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i];
    if (wx >= s.x && wx <= s.x + s.w && wy >= s.y && wy <= s.y + s.h) {
      return s;
    }
  }
  for (let i = frames.length - 1; i >= 0; i--) {
    const f = frames[i];
    if (wx >= f.x && wx <= f.x + f.w && wy >= f.y && wy <= f.y + f.h) {
      return f;
    }
  }
  return null;
}

export function BoardCanvas({
  objects,
  remotePresences,
  canEdit,
  canComment,
  canUndo,
  canRedo,
  unresolvedCountsByObjectId,
  focusObjectRequest,
  focusBoundsRequest = null,
  onUndo,
  onRedo,
  onStopCapturing,
  onCreateObject,
  onCreateObjectsBatch,
  onStageReady,
  onUpdateObject,
  onUpdateObjectsBatch,
  onDeleteObjects,
  onUpdateCursor,
  onUpdateSelection,
  onSelectionIdsChange,
  onOpenObjectComments,
  onQuickClusterStickies,
}: BoardCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const transformerRef = useRef<Konva.Transformer>(null);

  const [containerSize, setContainerSize] = useState({ width: 1200, height: 800 });
  const [viewport, setViewport] = useState<ViewportState>({
    x: 0,
    y: 0,
    scale: 1,
  });

  const [activeTool, setActiveTool] = useState<CanvasTool>('select');
  const [isSpacePanning, setIsSpacePanning] = useState(false);
  const [isPanningDrag, setIsPanningDrag] = useState(false);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [marquee, setMarquee] = useState<MarqueeBox | null>(null);
  const [connectorDraft, setConnectorDraft] = useState<ConnectorDraft | null>(
    null
  );
  const [liveDragOverrides, setLiveDragOverrides] = useState<
    Record<string, { x: number; y: number }>
  >({});

  const panSessionRef = useRef<{
    startClientX: number;
    startClientY: number;
    startViewX: number;
    startViewY: number;
  } | null>(null);
  const dragSessionRef = useRef<DragSession | null>(null);
  const isTransformingRef = useRef(false);
  const suppressStageClickRef = useRef(false);

  useEffect(() => {
    onStageReady?.(stageRef.current);
    return () => onStageReady?.(null);
  }, [onStageReady]);

  // Measure container viewport using ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setContainerSize({
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Prune selectedIds if any selected object was deleted remotely
  useEffect(() => {
    const existingIds = new Set(objects.map((o) => o.id));
    setSelectedIds((prev) => {
      const filtered = prev.filter((id) => existingIds.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
    if (editingId && !existingIds.has(editingId)) {
      setEditingId(null);
    }
  }, [objects, editingId]);

  // Broadcast selection changes to Yjs Awareness & parent page
  useEffect(() => {
    onUpdateSelection(selectedIds);
    onSelectionIdsChange?.(selectedIds);
  }, [selectedIds, onUpdateSelection, onSelectionIdsChange]);

  // Merge live drag overrides for 60fps local co-dragging
  const displayObjects = useMemo(() => {
    const hasOverrides = Object.keys(liveDragOverrides).length > 0;
    if (!hasOverrides) return objects;
    return objects.map((obj) => {
      const override = liveDragOverrides[obj.id];
      return override ? { ...obj, x: override.x, y: override.y } : obj;
    });
  }, [objects, liveDragOverrides]);

  // Complete board map (all objects, unculled) for connectors, marquee & fit-to-content
  const displayObjectsById = useMemo(() => {
    const map = new Map<string, BoardObject>();
    for (const obj of displayObjects) {
      map.set(obj.id, obj);
    }
    return map;
  }, [displayObjects]);

  // All frames & shapes (for hit-testing & parenting)
  const { allFrames, allConnectors, allShapes } = useMemo(() => {
    const f: BoardObject[] = [];
    const c: BoardObject[] = [];
    const s: BoardObject[] = [];
    for (const obj of displayObjects) {
      if (obj.type === 'frame') f.push(obj);
      else if (obj.type === 'connector') c.push(obj);
      else s.push(obj);
    }
    return { allFrames: f, allConnectors: c, allShapes: s };
  }, [displayObjects]);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  // 2,000-Object Viewport Culling (300px screen-space buffer around visible viewport)
  const { visibleFrames, visibleConnectors, visibleShapes, visibleCount } =
    useMemo(() => {
      const scale = viewport.scale;
      const pad = 300 / scale;
      const minX = -viewport.x / scale - pad;
      const maxX = (containerSize.width - viewport.x) / scale + pad;
      const minY = -viewport.y / scale - pad;
      const maxY = (containerSize.height - viewport.y) / scale + pad;

      const isBoxVisible = (obj: BoardObject, topExtra = 0) => {
        if (selectedIdSet.has(obj.id) || obj.id === editingId) return true;
        const right = obj.x + Math.max(30, obj.w || 100);
        const bottom = obj.y + Math.max(24, obj.h || 60);
        return (
          right >= minX &&
          obj.x <= maxX &&
          bottom >= minY &&
          obj.y - topExtra <= maxY
        );
      };

      const vFrames = allFrames.filter((f) => isBoxVisible(f, 30));
      const vShapes = allShapes.filter((s) => isBoxVisible(s, 14));

      const vConnectors: Array<{
        obj: BoardObject;
        endpoints: [number, number, number, number];
      }> = [];

      for (const conn of allConnectors) {
        const endpoints = resolveConnectorEndpoints(conn, displayObjectsById);
        const [x1, y1, x2, y2] = endpoints;
        const cMinX = Math.min(x1, x2);
        const cMaxX = Math.max(x1, x2);
        const cMinY = Math.min(y1, y2);
        const cMaxY = Math.max(y1, y2);
        const intersects =
          selectedIdSet.has(conn.id) ||
          conn.id === editingId ||
          (cMaxX >= minX && cMinX <= maxX && cMaxY >= minY && cMinY <= maxY);

        if (intersects) {
          vConnectors.push({ obj: conn, endpoints });
        }
      }

      return {
        visibleFrames: vFrames,
        visibleConnectors: vConnectors,
        visibleShapes: vShapes,
        visibleCount: vFrames.length + vConnectors.length + vShapes.length,
      };
    }, [
      viewport,
      containerSize,
      allFrames,
      allShapes,
      allConnectors,
      displayObjectsById,
      selectedIdSet,
      editingId,
    ]);

  // Dynamic Shadow Budget & Zoom Level-of-Detail (LOD)
  const shadowsEnabled = visibleCount <= 250 && viewport.scale >= 0.35;
  const showTextDetail = viewport.scale >= 0.22;

  // Center & jump viewport onto a target object (from Comments or Notification Bell)
  useEffect(() => {
    if (!focusObjectRequest) return;
    const target = displayObjectsById.get(focusObjectRequest.objectId);
    if (!target) return;

    setSelectedIds([target.id]);
    let centerX = target.x + (target.w || 100) / 2;
    let centerY = target.y + (target.h || 60) / 2;
    if (target.type === 'connector') {
      const [x1, y1, x2, y2] = resolveConnectorEndpoints(
        target,
        displayObjectsById
      );
      centerX = (x1 + x2) / 2;
      centerY = (y1 + y2) / 2;
    }

    setViewport((prev) => {
      const targetScale = clampScale(Math.max(0.85, Math.min(1.25, prev.scale)));
      return {
        scale: targetScale,
        x: Math.round(containerSize.width / 2 - centerX * targetScale),
        y: Math.round(containerSize.height / 2 - centerY * targetScale),
      };
    });
  }, [focusObjectRequest, displayObjectsById, containerSize]);

  // Fit & jump viewport onto an AI-generated bounding box (from AI Facilitator / Toast)
  useEffect(() => {
    if (!focusBoundsRequest) return;
    const { bounds, selectIds } = focusBoundsRequest;
    if (selectIds && selectIds.length > 0) {
      setSelectedIds(selectIds);
    }

    const padding = 90;
    const contentW = Math.max(160, bounds.w || 400);
    const contentH = Math.max(140, bounds.h || 300);
    const availW = Math.max(200, containerSize.width - padding * 2);
    const availH = Math.max(200, containerSize.height - padding * 2);
    const nextScale = clampScale(
      Math.min(1.2, availW / contentW, availH / contentH)
    );
    const centerX = bounds.x + contentW / 2;
    const centerY = bounds.y + contentH / 2;

    setViewport({
      scale: nextScale,
      x: Math.round(containerSize.width / 2 - centerX * nextScale),
      y: Math.round(containerSize.height / 2 - centerY * nextScale),
    });
  }, [focusBoundsRequest, containerSize]);

  // Sync Konva Transformer attached nodes via stage.findOne('#' + id)
  useEffect(() => {
    const tr = transformerRef.current;
    const stage = stageRef.current;
    if (!tr || !stage || isTransformingRef.current) return;

    if (!canEdit || editingId) {
      tr.nodes([]);
      tr.getLayer()?.batchDraw();
      return;
    }

    const attachedNodes: Konva.Node[] = [];
    for (const id of selectedIds) {
      if (id === editingId) continue;
      const obj = displayObjectsById.get(id);
      if (!obj || obj.type === 'connector') continue;
      const node = stage.findOne('#' + id);
      if (node) {
        attachedNodes.push(node);
      }
    }

    tr.nodes(attachedNodes);
    tr.forceUpdate();
    tr.getLayer()?.batchDraw();
  }, [selectedIds, objects, displayObjectsById, canEdit, editingId, visibleCount]);

  // Zoom helpers
  const zoomAtScreenPoint = useCallback(
    (newScaleRaw: number, screenX: number, screenY: number) => {
      setViewport((prev) => {
        const newScale = clampScale(newScaleRaw);
        const mousePointTo = {
          x: (screenX - prev.x) / prev.scale,
          y: (screenY - prev.y) / prev.scale,
        };
        return {
          scale: newScale,
          x: screenX - mousePointTo.x * newScale,
          y: screenY - mousePointTo.y * newScale,
        };
      });
    },
    []
  );

  const handleZoomIn = useCallback(() => {
    zoomAtScreenPoint(
      viewport.scale * ZOOM_STEP,
      containerSize.width / 2,
      containerSize.height / 2
    );
  }, [viewport.scale, containerSize, zoomAtScreenPoint]);

  const handleZoomOut = useCallback(() => {
    zoomAtScreenPoint(
      viewport.scale / ZOOM_STEP,
      containerSize.width / 2,
      containerSize.height / 2
    );
  }, [viewport.scale, containerSize, zoomAtScreenPoint]);

  const handleResetZoom = useCallback(() => {
    zoomAtScreenPoint(1, containerSize.width / 2, containerSize.height / 2);
  }, [containerSize, zoomAtScreenPoint]);

  const handleFitToContent = useCallback(() => {
    if (objects.length === 0) {
      setViewport({ x: 0, y: 0, scale: 1 });
      return;
    }

    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    for (const obj of objects) {
      if (obj.type === 'connector') {
        const [x1, y1, x2, y2] = resolveConnectorEndpoints(
          obj,
          displayObjectsById
        );
        minX = Math.min(minX, x1, x2);
        minY = Math.min(minY, y1, y2);
        maxX = Math.max(maxX, x1, x2);
        maxY = Math.max(maxY, y1, y2);
      } else {
        const topOffset = obj.type === 'frame' ? 28 : 0;
        minX = Math.min(minX, obj.x);
        minY = Math.min(minY, obj.y - topOffset);
        maxX = Math.max(maxX, obj.x + Math.max(20, obj.w));
        maxY = Math.max(maxY, obj.y + Math.max(20, obj.h));
      }
    }

    if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
      setViewport({ x: 0, y: 0, scale: 1 });
      return;
    }

    const padding = 80;
    const contentW = Math.max(100, maxX - minX);
    const contentH = Math.max(100, maxY - minY);
    const availW = Math.max(200, containerSize.width - padding * 2);
    const availH = Math.max(200, containerSize.height - padding * 2);
    const nextScale = clampScale(
      Math.min(1.5, availW / contentW, availH / contentH)
    );

    const centerX = minX + contentW / 2;
    const centerY = minY + contentH / 2;

    setViewport({
      scale: nextScale,
      x: Math.round(containerSize.width / 2 - centerX * nextScale),
      y: Math.round(containerSize.height / 2 - centerY * nextScale),
    });
  }, [objects, displayObjectsById, containerSize]);

  // Duplicate, Z-order, Color & Delete actions
  const handleDuplicateSelected = useCallback(() => {
    if (!canEdit || selectedIds.length === 0) return;
    const maxZ = objects.reduce((acc, o) => Math.max(acc, o.zIndex || 0), Date.now());
    const newIds: string[] = [];

    selectedIds.forEach((id, idx) => {
      const src = displayObjectsById.get(id);
      if (!src) return;
      const createdId = onCreateObject({
        type: src.type,
        x: src.x + 28,
        y: src.y + 28,
        w: src.w,
        h: src.h,
        text: src.text,
        color: src.color,
        fromId: src.fromId,
        toId: src.toId,
        points: src.points ? src.points.map((v) => v + 28) : null,
        parentId: src.parentId,
        zIndex: maxZ + idx + 1,
      });
      if (createdId) newIds.push(createdId);
    });

    if (newIds.length > 0) {
      setSelectedIds(newIds);
    }
  }, [canEdit, selectedIds, objects, displayObjectsById, onCreateObject]);

  const handleBringToFront = useCallback(() => {
    if (!canEdit || selectedIds.length === 0) return;
    const maxZ = objects.reduce((acc, o) => Math.max(acc, o.zIndex || 0), Date.now());
    onStopCapturing();
    onUpdateObjectsBatch(
      selectedIds.map((id, idx) => ({
        id,
        changes: { zIndex: maxZ + idx + 1 },
      }))
    );
    onStopCapturing();
  }, [canEdit, selectedIds, objects, onUpdateObjectsBatch, onStopCapturing]);

  const handleSendToBack = useCallback(() => {
    if (!canEdit || selectedIds.length === 0) return;
    const minZ = objects.reduce((acc, o) => Math.min(acc, o.zIndex || 0), Date.now());
    onStopCapturing();
    onUpdateObjectsBatch(
      selectedIds.map((id, idx) => ({
        id,
        changes: { zIndex: minZ - (selectedIds.length - idx) },
      }))
    );
    onStopCapturing();
  }, [canEdit, selectedIds, objects, onUpdateObjectsBatch, onStopCapturing]);

  const handleSelectColor = useCallback(
    (hex: string) => {
      if (!canEdit || selectedIds.length === 0) return;
      onStopCapturing();
      onUpdateObjectsBatch(
        selectedIds.map((id) => ({
          id,
          changes: { color: hex },
        }))
      );
      onStopCapturing();
    },
    [canEdit, selectedIds, onUpdateObjectsBatch, onStopCapturing]
  );

  const handleDeleteSelected = useCallback(() => {
    if (!canEdit || selectedIds.length === 0) return;
    onDeleteObjects(selectedIds);
    setSelectedIds([]);
  }, [canEdit, selectedIds, onDeleteObjects]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isEditableElement(e.target) || editingId !== null) {
        return;
      }

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setIsSpacePanning(true);
        return;
      }

      const isMod = e.metaKey || e.ctrlKey;

      if (isMod) {
        const lower = e.key.toLowerCase();
        if (lower === 'z') {
          e.preventDefault();
          if (e.shiftKey) {
            onRedo();
          } else {
            onUndo();
          }
          return;
        }
        if (lower === 'y') {
          e.preventDefault();
          onRedo();
          return;
        }
        if (lower === 'd') {
          e.preventDefault();
          handleDuplicateSelected();
          return;
        }
        if (lower === '0') {
          e.preventDefault();
          handleFitToContent();
          return;
        }
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (canEdit && selectedIds.length > 0) {
          e.preventDefault();
          handleDeleteSelected();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (connectorDraft) {
          setConnectorDraft(null);
        } else if (selectedIds.length > 0) {
          setSelectedIds([]);
        } else if (activeTool !== 'select') {
          setActiveTool('select');
        }
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'v') setActiveTool('select');
      else if (key === 'h') setActiveTool('hand');
      else if (canEdit && key === 's') setActiveTool('sticky');
      else if (canEdit && key === 'r') setActiveTool('rect');
      else if (canEdit && key === 'o') setActiveTool('ellipse');
      else if (canEdit && key === 't') setActiveTool('text');
      else if (canEdit && key === 'c') setActiveTool('connector');
      else if (canEdit && key === 'f') setActiveTool('frame');
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpacePanning(false);
      }
    };

    const handleWindowBlur = () => {
      setIsSpacePanning(false);
      setIsPanningDrag(false);
      panSessionRef.current = null;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [
    editingId,
    canEdit,
    selectedIds,
    connectorDraft,
    activeTool,
    onUndo,
    onRedo,
    handleDuplicateSelected,
    handleFitToContent,
    handleDeleteSelected,
  ]);

  // Wheel Zoom to Pointer
  const handleWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;

    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    if (
      !e.evt.ctrlKey &&
      Math.abs(e.evt.deltaX) > 0 &&
      Math.abs(e.evt.deltaY) === 0
    ) {
      setViewport((prev) => ({
        ...prev,
        x: prev.x - e.evt.deltaX,
      }));
      return;
    }

    const zoomFactor = e.evt.ctrlKey
      ? Math.pow(1.01, -e.evt.deltaY)
      : e.evt.deltaY < 0
      ? 1.08
      : 1 / 1.08;

    zoomAtScreenPoint(viewport.scale * zoomFactor, pointer.x, pointer.y);
  };

  // Finalize Connector creation helper
  const finalizeConnector = (
    draft: ConnectorDraft,
    endWorld: { x: number; y: number },
    targetShape: BoardObject | null
  ) => {
    const toId =
      targetShape && targetShape.id !== draft.fromId ? targetShape.id : null;

    const createdId = onCreateObject({
      type: 'connector',
      x: Math.round(Math.min(draft.startX, endWorld.x)),
      y: Math.round(Math.min(draft.startY, endWorld.y)),
      w: Math.round(Math.abs(endWorld.x - draft.startX)),
      h: Math.round(Math.abs(endWorld.y - draft.startY)),
      fromId: draft.fromId,
      toId,
      points: [
        Math.round(draft.startX),
        Math.round(draft.startY),
        Math.round(endWorld.x),
        Math.round(endWorld.y),
      ],
    });

    setConnectorDraft(null);
    setActiveTool('select');
    if (createdId) {
      setSelectedIds([createdId]);
    }
  };

  // Stage MouseDown
  const handleStageMouseDown = (
    e: Konva.KonvaEventObject<MouseEvent | TouchEvent>
  ) => {
    const stage = stageRef.current;
    if (!stage) return;

    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    const mouseEvt = e.evt as MouseEvent;
    const isMiddleClick =
      typeof mouseEvt.button === 'number' && mouseEvt.button === 1;
    const isRightClick =
      typeof mouseEvt.button === 'number' && mouseEvt.button === 2;
    if (isRightClick) return;

    // 1. Pan mode
    if (isMiddleClick || isSpacePanning || activeTool === 'hand') {
      e.evt.preventDefault();
      panSessionRef.current = {
        startClientX: mouseEvt.clientX ?? pointer.x,
        startClientY: mouseEvt.clientY ?? pointer.y,
        startViewX: viewport.x,
        startViewY: viewport.y,
      };
      setIsPanningDrag(true);
      return;
    }

    // Guard: Do NOT clear selection or start marquee when grabbing a Transformer resize handle
    const isTransformer =
      e.target.getClassName() === 'Transformer' ||
      e.target.getParent()?.getClassName() === 'Transformer';
    if (isTransformer) {
      return;
    }

    const worldPos = screenToWorld(pointer.x, pointer.y, viewport);

    // 2. Interactive Connector tool ('C')
    if (canEdit && activeTool === 'connector') {
      const hitShape = findTopmostShapeAtPoint(
        worldPos.x,
        worldPos.y,
        allShapes,
        allFrames
      );

      if (connectorDraft && connectorDraft.awaitingSecondClick) {
        finalizeConnector(connectorDraft, worldPos, hitShape);
        suppressStageClickRef.current = true;
        return;
      }

      const startX = hitShape ? hitShape.x + hitShape.w / 2 : worldPos.x;
      const startY = hitShape ? hitShape.y + hitShape.h / 2 : worldPos.y;
      setConnectorDraft({
        fromId: hitShape ? hitShape.id : null,
        startX,
        startY,
        currX: worldPos.x,
        currY: worldPos.y,
        awaitingSecondClick: false,
      });
      suppressStageClickRef.current = true;
      return;
    }

    // 3. Shape / Frame / Text creation tools
    const clickedOnEmptyStage = e.target === stage;
    const creationTools: BoardObjectType[] = [
      'sticky',
      'rect',
      'ellipse',
      'text',
      'frame',
    ];

    if (
      canEdit &&
      (creationTools as string[]).includes(activeTool) &&
      (clickedOnEmptyStage ||
        findTopmostShapeAtPoint(worldPos.x, worldPos.y, allShapes, []) === null)
    ) {
      const createType = activeTool as BoardObjectType;
      const defaults = OBJECT_DEFAULTS[createType];
      const newX = Math.round(worldPos.x - defaults.w / 2);
      const newY = Math.round(worldPos.y - defaults.h / 2);
      const parentId =
        createType !== 'frame'
          ? findContainingFrameId(worldPos.x, worldPos.y, allFrames)
          : null;

      const createdId = onCreateObject({
        type: createType,
        x: newX,
        y: newY,
        w: defaults.w,
        h: defaults.h,
        text: defaults.defaultText,
        color: defaults.color,
        parentId,
      });

      setActiveTool('select');
      suppressStageClickRef.current = true;

      if (createdId) {
        setSelectedIds([createdId]);
        if (createType === 'sticky' || createType === 'text') {
          setEditingId(createdId);
        }
      }
      return;
    }

    // 4. Select tool on empty canvas -> begin marquee selection
    if (activeTool === 'select' && clickedOnEmptyStage) {
      if (!mouseEvt.shiftKey) {
        setSelectedIds([]);
      }
      setMarquee({
        startX: worldPos.x,
        startY: worldPos.y,
        currX: worldPos.x,
        currY: worldPos.y,
      });
    }
  };

  const handleStageMouseMove = (
    e: Konva.KonvaEventObject<MouseEvent | TouchEvent>
  ) => {
    const stage = stageRef.current;
    if (!stage) return;

    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    const worldPos = screenToWorld(pointer.x, pointer.y, viewport);
    onUpdateCursor(worldPos);

    if (panSessionRef.current) {
      const mouseEvt = e.evt as MouseEvent;
      const clientX = mouseEvt.clientX ?? pointer.x;
      const clientY = mouseEvt.clientY ?? pointer.y;
      const dx = clientX - panSessionRef.current.startClientX;
      const dy = clientY - panSessionRef.current.startClientY;
      setViewport((prev) => ({
        ...prev,
        x: panSessionRef.current!.startViewX + dx,
        y: panSessionRef.current!.startViewY + dy,
      }));
      return;
    }

    if (connectorDraft) {
      setConnectorDraft((prev) =>
        prev
          ? {
              ...prev,
              currX: worldPos.x,
              currY: worldPos.y,
            }
          : null
      );
      return;
    }

    if (marquee) {
      setMarquee((prev) =>
        prev
          ? {
              ...prev,
              currX: worldPos.x,
              currY: worldPos.y,
            }
          : null
      );
    }
  };

  const handleStageMouseUp = () => {
    if (panSessionRef.current) {
      panSessionRef.current = null;
      setIsPanningDrag(false);
      return;
    }

    if (connectorDraft && !connectorDraft.awaitingSecondClick) {
      const endWorld = { x: connectorDraft.currX, y: connectorDraft.currY };
      const hitShape = findTopmostShapeAtPoint(
        endWorld.x,
        endWorld.y,
        allShapes,
        allFrames
      );
      const dist = Math.hypot(
        endWorld.x - connectorDraft.startX,
        endWorld.y - connectorDraft.startY
      );

      if ((hitShape && hitShape.id !== connectorDraft.fromId) || dist >= 24) {
        finalizeConnector(connectorDraft, endWorld, hitShape);
      } else {
        setConnectorDraft((prev) =>
          prev ? { ...prev, awaitingSecondClick: true } : null
        );
      }
      return;
    }

    if (marquee) {
      const minX = Math.min(marquee.startX, marquee.currX);
      const maxX = Math.max(marquee.startX, marquee.currX);
      const minY = Math.min(marquee.startY, marquee.currY);
      const maxY = Math.max(marquee.startY, marquee.currY);

      if (maxX - minX > 3 || maxY - minY > 3) {
        const hitIds: string[] = [];
        for (const obj of displayObjects) {
          if (obj.type === 'connector') {
            const [x1, y1, x2, y2] = resolveConnectorEndpoints(
              obj,
              displayObjectsById
            );
            const cMinX = Math.min(x1, x2);
            const cMaxX = Math.max(x1, x2);
            const cMinY = Math.min(y1, y2);
            const cMaxY = Math.max(y1, y2);
            if (
              cMaxX >= minX &&
              cMinX <= maxX &&
              cMaxY >= minY &&
              cMinY <= maxY
            ) {
              hitIds.push(obj.id);
            }
          } else {
            const objRight = obj.x + obj.w;
            const objBottom = obj.y + obj.h;
            if (
              objRight >= minX &&
              obj.x <= maxX &&
              objBottom >= minY &&
              obj.y <= maxY
            ) {
              hitIds.push(obj.id);
            }
          }
        }
        setSelectedIds(hitIds);
        suppressStageClickRef.current = true;
      }
      setMarquee(null);
    }
  };

  // Stable handlers for React.memo ObjectNode & ConnectorNode
  const handleSelectObject = useCallback(
    (
      id: string,
      e: Konva.KonvaEventObject<MouseEvent | TouchEvent | Event>
    ) => {
      if (
        activeTool === 'connector' ||
        activeTool === 'hand' ||
        isSpacePanning
      ) {
        return;
      }
      e.cancelBubble = true;

      const shiftKey = Boolean((e.evt as MouseEvent).shiftKey);
      if (shiftKey) {
        setSelectedIds((prev) =>
          prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
        );
      } else {
        setSelectedIds((prev) =>
          prev.length === 1 && prev[0] === id ? prev : [id]
        );
      }
    },
    [activeTool, isSpacePanning]
  );

  const handleDoubleClickObject = useCallback(
    (id: string) => {
      if (!canEdit) return;
      onStopCapturing();
      setSelectedIds([id]);
      setEditingId(id);
    },
    [canEdit, onStopCapturing]
  );

  const handleMouseLeaveObject = useCallback((id: string) => {
    setHoveredId((curr) => (curr === id ? null : curr));
  }, []);

  const handleOpenBadgeComments = useCallback(
    (id: string) => {
      setSelectedIds([id]);
      onOpenObjectComments(id);
    },
    [onOpenObjectComments]
  );

  const handleObjectDragStart = useCallback(
    (id: string) => {
      if (!canEdit) return;
      onStopCapturing();

      const activeSelection = selectedIds.includes(id) ? selectedIds : [id];
      if (!selectedIds.includes(id)) {
        setSelectedIds([id]);
      }

      const peerMap = new Map<
        string,
        { id: string; startX: number; startY: number }
      >();
      for (const selId of activeSelection) {
        const o = displayObjectsById.get(selId);
        if (!o || o.type === 'connector') continue;
        peerMap.set(o.id, { id: o.id, startX: o.x, startY: o.y });

        if (o.type === 'frame') {
          for (const candidate of objects) {
            if (
              candidate.type === 'frame' ||
              candidate.type === 'connector' ||
              peerMap.has(candidate.id)
            ) {
              continue;
            }
            const cx = candidate.x + candidate.w / 2;
            const cy = candidate.y + candidate.h / 2;
            const insideBounds =
              cx >= o.x && cx <= o.x + o.w && cy >= o.y && cy <= o.y + o.h;
            if (insideBounds || candidate.parentId === o.id) {
              peerMap.set(candidate.id, {
                id: candidate.id,
                startX: candidate.x,
                startY: candidate.y,
              });
            }
          }
        }
      }

      const anchor = peerMap.get(id);
      if (!anchor) return;

      dragSessionRef.current = {
        anchorId: id,
        anchorStartX: anchor.startX,
        anchorStartY: anchor.startY,
        peers: Array.from(peerMap.values()),
        lastBroadcastAt: 0,
      };
    },
    [canEdit, selectedIds, displayObjectsById, objects, onStopCapturing]
  );

  const handleObjectDragMove = useCallback(
    (id: string, e: Konva.KonvaEventObject<DragEvent>) => {
      const session = dragSessionRef.current;
      if (!session || session.anchorId !== id) return;

      const dx = Math.round(e.target.x() - session.anchorStartX);
      const dy = Math.round(e.target.y() - session.anchorStartY);

      const overrides: Record<string, { x: number; y: number }> = {};
      const batch: BatchObjectUpdate[] = [];

      for (const peer of session.peers) {
        const nextX = peer.startX + dx;
        const nextY = peer.startY + dy;
        overrides[peer.id] = { x: nextX, y: nextY };
        batch.push({ id: peer.id, changes: { x: nextX, y: nextY } });
      }

      setLiveDragOverrides(overrides);

      const now = performance.now();
      if (now - session.lastBroadcastAt >= 40) {
        session.lastBroadcastAt = now;
        onUpdateObjectsBatch(batch);
      }
    },
    [onUpdateObjectsBatch]
  );

  const handleObjectDragEnd = useCallback(
    (id: string, e: Konva.KonvaEventObject<DragEvent>) => {
      const session = dragSessionRef.current;
      dragSessionRef.current = null;
      setLiveDragOverrides({});

      if (!session || session.anchorId !== id) return;

      const dx = Math.round(e.target.x() - session.anchorStartX);
      const dy = Math.round(e.target.y() - session.anchorStartY);

      const batch: BatchObjectUpdate[] = session.peers.map((peer) => {
        const nextX = peer.startX + dx;
        const nextY = peer.startY + dy;
        const currentObj = displayObjectsById.get(peer.id);
        let parentIdUpdate: string | null | undefined = undefined;

        if (currentObj && currentObj.type !== 'frame') {
          const cx = nextX + currentObj.w / 2;
          const cy = nextY + currentObj.h / 2;
          parentIdUpdate = findContainingFrameId(cx, cy, allFrames);
        }

        return {
          id: peer.id,
          changes:
            parentIdUpdate !== undefined
              ? { x: nextX, y: nextY, parentId: parentIdUpdate }
              : { x: nextX, y: nextY },
        };
      });

      onUpdateObjectsBatch(batch);
      onStopCapturing();
    },
    [displayObjectsById, allFrames, onUpdateObjectsBatch, onStopCapturing]
  );

  // Konva Transformer Scale-to-Dimension Normalization
  const handleTransformStart = useCallback(() => {
    isTransformingRef.current = true;
    suppressStageClickRef.current = true;
    onStopCapturing();
  }, [onStopCapturing]);

  const handleTransformEnd = useCallback(() => {
    isTransformingRef.current = false;
    const tr = transformerRef.current;
    if (!canEdit || !tr) return;

    const nodes = tr.nodes();
    if (nodes.length === 0) return;

    const updates: BatchObjectUpdate[] = [];
    for (const node of nodes) {
      const objId = node.id();
      const orig = displayObjectsById.get(objId);
      if (!orig) continue;

      const scaleX = node.scaleX();
      const scaleY = node.scaleY();

      const newW = Math.max(40, Math.round(orig.w * scaleX));
      const newH = Math.max(30, Math.round(orig.h * scaleY));
      const newX = Math.round(node.x());
      const newY = Math.round(node.y());

      node.scaleX(1);
      node.scaleY(1);

      updates.push({
        id: objId,
        changes: { x: newX, y: newY, w: newW, h: newH },
      });
    }

    suppressStageClickRef.current = true;
    if (updates.length > 0) {
      onUpdateObjectsBatch(updates);
      onStopCapturing();
    }
  }, [canEdit, displayObjectsById, onUpdateObjectsBatch, onStopCapturing]);

  const editingObject = editingId
    ? displayObjectsById.get(editingId) ?? null
    : null;

  const hoveredConnectorTargetId = useMemo(() => {
    if (!connectorDraft) return null;
    const hit = findTopmostShapeAtPoint(
      connectorDraft.currX,
      connectorDraft.currY,
      allShapes,
      allFrames
    );
    return hit && hit.id !== connectorDraft.fromId ? hit.id : null;
  }, [connectorDraft, allShapes, allFrames]);

  const activeSelectedColor = useMemo(() => {
    if (selectedIds.length === 0) return null;
    return displayObjectsById.get(selectedIds[0])?.color ?? null;
  }, [selectedIds, displayObjectsById]);

  const selectedStickyIds = useMemo(
    () =>
      selectedIds.filter(
        (id) => displayObjectsById.get(id)?.type === 'sticky'
      ),
    [selectedIds, displayObjectsById]
  );

  const isDraggableMode =
    canEdit &&
    activeTool === 'select' &&
    !isSpacePanning &&
    !isPanningDrag &&
    editingId === null;

  const cursorClass = isPanningDrag
    ? 'cursor-grabbing'
    : activeTool === 'hand' || isSpacePanning
    ? 'cursor-grab'
    : activeTool !== 'select'
    ? 'cursor-crosshair'
    : 'cursor-default';

  const handleCreateStickiesFromVoice = useCallback(
    (ideas: string[]) => {
      if (!canEdit || ideas.length === 0) return;
      const centerWorld = screenToWorld(
        containerSize.width / 2,
        containerSize.height / 2,
        viewport
      );
      const palette = ['#FEF08A', '#DBEAFE', '#DCFCE7', '#FCE7F3', '#EDE9FE', '#FFEDD5'];
      const cols = Math.min(3, Math.ceil(Math.sqrt(ideas.length)));
      const rows = Math.ceil(ideas.length / cols);
      const cardW = 200;
      const cardH = 150;
      const gap = 24;
      const gridW = cols * cardW + (cols - 1) * gap;
      const gridH = rows * cardH + (rows - 1) * gap;
      const startX = Math.round(centerWorld.x - gridW / 2);
      const startY = Math.round(centerWorld.y - gridH / 2);
      const baseZ = Date.now();

      const items: CreateObjectInput[] = ideas.map((idea, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        return {
          type: 'sticky',
          x: startX + col * (cardW + gap),
          y: startY + row * (cardH + gap),
          w: cardW,
          h: cardH,
          text: idea,
          color: palette[idx % palette.length],
          zIndex: baseZ + idx,
        };
      });

      if (onCreateObjectsBatch) {
        const createdIds = onCreateObjectsBatch(items);
        if (createdIds.length > 0) setSelectedIds(createdIds);
      } else {
        for (const item of items) onCreateObject(item);
      }
    },
    [canEdit, containerSize, viewport, onCreateObjectsBatch, onCreateObject]
  );

  const gridSpacing = Math.max(8, 24 * viewport.scale);
  const dotRadius = Math.max(0.9, Math.min(2.2, 1.25 * viewport.scale));

  return (
    <div
      ref={containerRef}
      onMouseLeave={() => onUpdateCursor(null)}
      style={{
        backgroundColor: '#F8FAFC',
        backgroundImage: `radial-gradient(#CBD5E1 ${dotRadius}px, transparent ${dotRadius}px)`,
        backgroundSize: `${gridSpacing}px ${gridSpacing}px`,
        backgroundPosition: `${viewport.x}px ${viewport.y}px`,
      }}
      className={`relative flex-1 overflow-hidden select-none ${cursorClass}`}
    >
      {/* Left Floating Tool Dock */}
      <CanvasToolbar
        activeTool={activeTool}
        isSpacePanning={isSpacePanning}
        canEdit={canEdit}
        onSelectTool={(tool) => {
          setConnectorDraft(null);
          setEditingId(null);
          setActiveTool(tool);
        }}
        onCreateStickiesFromVoice={handleCreateStickiesFromVoice}
      />

      {/* Top Contextual Properties Bar */}
      <PropertiesBar
        selectedCount={selectedIds.length}
        selectedStickyCount={selectedStickyIds.length}
        activeColor={activeSelectedColor}
        canEdit={canEdit}
        canComment={canComment}
        onSelectColor={handleSelectColor}
        onDuplicate={handleDuplicateSelected}
        onBringToFront={handleBringToFront}
        onSendToBack={handleSendToBack}
        onDelete={handleDeleteSelected}
        onCommentSelected={() => {
          if (selectedIds[0]) {
            onOpenObjectComments(selectedIds[0]);
          }
        }}
        onAiClusterSelected={
          onQuickClusterStickies
            ? () => onQuickClusterStickies(selectedStickyIds)
            : undefined
        }
      />

      {/* Connector Mode Hint Pill */}
      {activeTool === 'connector' && canEdit && (
        <div className="pointer-events-none absolute left-1/2 top-4 z-20 -translate-x-1/2 rounded-full border border-indigo-200 bg-indigo-50/95 px-3.5 py-1 text-xs font-semibold text-indigo-700 shadow-sm">
          {connectorDraft
            ? 'Click or release on target object to connect (Esc to cancel)'
            : 'Click or drag from a source object to draw a connector'}
        </div>
      )}

      {/* Main Konva Infinite Stage */}
      <Stage
        ref={stageRef}
        width={containerSize.width}
        height={containerSize.height}
        x={viewport.x}
        y={viewport.y}
        scaleX={viewport.scale}
        scaleY={viewport.scale}
        onWheel={handleWheel}
        onMouseDown={handleStageMouseDown}
        onTouchStart={handleStageMouseDown}
        onMouseMove={handleStageMouseMove}
        onTouchMove={handleStageMouseMove}
        onMouseUp={handleStageMouseUp}
        onTouchEnd={handleStageMouseUp}
        onClick={(e) => {
          if (suppressStageClickRef.current) {
            suppressStageClickRef.current = false;
            return;
          }
          if (e.target === stageRef.current && editingId) {
            onStopCapturing();
            setEditingId(null);
          }
        }}
      >
        <Layer>
          {/* 1. Visible Frames first */}
          {visibleFrames.map((frame) => (
            <ObjectNode
              key={frame.id}
              obj={frame}
              isSelected={selectedIdSet.has(frame.id)}
              isHovered={hoveredId === frame.id}
              isEditing={editingId === frame.id}
              isDraggable={isDraggableMode}
              isConnectorTarget={hoveredConnectorTargetId === frame.id}
              shadowsEnabled={shadowsEnabled}
              showTextDetail={showTextDetail}
              unresolvedCommentCount={
                unresolvedCountsByObjectId[frame.id] ?? 0
              }
              onSelect={handleSelectObject}
              onDoubleClick={handleDoubleClickObject}
              onMouseEnter={setHoveredId}
              onMouseLeave={handleMouseLeaveObject}
              onDragStart={handleObjectDragStart}
              onDragMove={handleObjectDragMove}
              onDragEnd={handleObjectDragEnd}
              onOpenComments={handleOpenBadgeComments}
            />
          ))}

          {/* 2. Visible Connectors second */}
          {visibleConnectors.map(({ obj: conn, endpoints }) => (
            <ConnectorNode
              key={conn.id}
              id={conn.id}
              color={conn.color}
              text={conn.text}
              x1={endpoints[0]}
              y1={endpoints[1]}
              x2={endpoints[2]}
              y2={endpoints[3]}
              isSelected={selectedIdSet.has(conn.id)}
              isEditing={editingId === conn.id}
              showTextDetail={showTextDetail}
              unresolvedCommentCount={
                unresolvedCountsByObjectId[conn.id] ?? 0
              }
              onSelect={handleSelectObject}
              onDoubleClick={handleDoubleClickObject}
              onOpenComments={handleOpenBadgeComments}
            />
          ))}

          {/* 3. Visible Shapes (sticky, rect, ellipse, text) sorted by zIndex */}
          {visibleShapes.map((shape) => (
            <ObjectNode
              key={shape.id}
              obj={shape}
              isSelected={selectedIdSet.has(shape.id)}
              isHovered={hoveredId === shape.id}
              isEditing={editingId === shape.id}
              isDraggable={isDraggableMode}
              isConnectorTarget={hoveredConnectorTargetId === shape.id}
              shadowsEnabled={shadowsEnabled}
              showTextDetail={showTextDetail}
              unresolvedCommentCount={
                unresolvedCountsByObjectId[shape.id] ?? 0
              }
              onSelect={handleSelectObject}
              onDoubleClick={handleDoubleClickObject}
              onMouseEnter={setHoveredId}
              onMouseLeave={handleMouseLeaveObject}
              onDragStart={handleObjectDragStart}
              onDragMove={handleObjectDragMove}
              onDragEnd={handleObjectDragEnd}
              onOpenComments={handleOpenBadgeComments}
            />
          ))}

          {/* 4. Remote Collaborator Selection Outlines & Name Tags */}
          <Group listening={false}>
            {remotePresences.map((remote) =>
              remote.selectedIds.map((selId) => {
                const target = displayObjectsById.get(selId);
                if (!target) return null;
                const invScale = 1 / viewport.scale;

                if (target.type === 'connector') {
                  const [x1, y1, x2, y2] = resolveConnectorEndpoints(
                    target,
                    displayObjectsById
                  );
                  return (
                    <Line
                      key={`${remote.clientId}-${selId}`}
                      points={[x1, y1, x2, y2]}
                      stroke={remote.user.color}
                      strokeWidth={4 * invScale}
                      dash={[6 * invScale, 4 * invScale]}
                      perfectDrawEnabled={false}
                    />
                  );
                }

                const tagWidth =
                  (Math.min(18, remote.user.name.length) * 6.5 + 12) * invScale;
                const tagHeight = 18 * invScale;

                return (
                  <Group key={`${remote.clientId}-${selId}`}>
                    <Rect
                      x={target.x - 4 * invScale}
                      y={target.y - 4 * invScale}
                      width={target.w + 8 * invScale}
                      height={target.h + 8 * invScale}
                      stroke={remote.user.color}
                      strokeWidth={2 * invScale}
                      dash={[6 * invScale, 4 * invScale]}
                      cornerRadius={8 * invScale}
                      perfectDrawEnabled={false}
                    />
                    <Rect
                      x={target.x - 4 * invScale}
                      y={target.y - (4 + 20) * invScale}
                      width={tagWidth}
                      height={tagHeight}
                      fill={remote.user.color}
                      cornerRadius={4 * invScale}
                      perfectDrawEnabled={false}
                    />
                    <Text
                      x={target.x + 2 * invScale}
                      y={target.y - (4 + 17) * invScale}
                      text={remote.user.name}
                      fontSize={10 * invScale}
                      fontStyle="bold"
                      fontFamily="Inter, system-ui, sans-serif"
                      fill="#FFFFFF"
                      perfectDrawEnabled={false}
                    />
                  </Group>
                );
              })
            )}
          </Group>

          {/* 5. Live Connector Creation Preview Arrow */}
          {connectorDraft && (
            <Arrow
              points={[
                connectorDraft.startX,
                connectorDraft.startY,
                connectorDraft.currX,
                connectorDraft.currY,
              ]}
              stroke="#4F46E5"
              fill="#4F46E5"
              strokeWidth={2.25 / viewport.scale}
              dash={[6 / viewport.scale, 4 / viewport.scale]}
              pointerLength={10 / viewport.scale}
              pointerWidth={10 / viewport.scale}
              listening={false}
              perfectDrawEnabled={false}
            />
          )}

          {/* 6. Marquee Selection Box */}
          {marquee && (
            <Rect
              x={Math.min(marquee.startX, marquee.currX)}
              y={Math.min(marquee.startY, marquee.currY)}
              width={Math.abs(marquee.currX - marquee.startX)}
              height={Math.abs(marquee.currY - marquee.startY)}
              fill="rgba(59, 130, 246, 0.12)"
              stroke="#3B82F6"
              strokeWidth={1.5 / viewport.scale}
              listening={false}
              perfectDrawEnabled={false}
            />
          )}

          {/* 7. Resize Transformer (VERY LAST child inside Layer when canEdit is true) */}
          {canEdit && (
            <Transformer
              ref={transformerRef}
              resizeEnabled={true}
              rotateEnabled={false}
              flipEnabled={false}
              keepRatio={false}
              ignoreStroke={true}
              enabledAnchors={TRANSFORMER_ANCHORS}
              borderStroke="#2563EB"
              borderStrokeWidth={1.5}
              anchorFill="#FFFFFF"
              anchorStroke="#2563EB"
              anchorSize={8}
              anchorCornerRadius={2}
              boundBoxFunc={TRANSFORMER_BOUND_BOX_FUNC}
              onTransformStart={handleTransformStart}
              onTransformEnd={handleTransformEnd}
            />
          )}
        </Layer>
      </Stage>

      {/* Inline Textarea Editor Overlay */}
      <TextEditorOverlay
        obj={editingObject}
        objectsById={displayObjectsById}
        viewport={viewport}
        onChangeText={(id, text) => onUpdateObject(id, { text })}
        onCommit={() => {
          onStopCapturing();
          setEditingId(null);
        }}
      />

      {/* Live Remote Cursors Overlay */}
      <RemoteCursorsOverlay
        remotePresences={remotePresences}
        viewport={viewport}
      />

      {/* Bottom-Right Undo/Redo & Zoom Controls */}
      <ZoomControls
        scale={viewport.scale}
        visibleCount={visibleCount}
        objectCount={objects.length}
        canEdit={canEdit}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={onUndo}
        onRedo={onRedo}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onResetZoom={handleResetZoom}
        onFitToContent={handleFitToContent}
      />
    </div>
  );
}
