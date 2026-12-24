import React from 'react';
import type Konva from 'konva';
import { Arrow, Circle, Group, Rect, Text } from 'react-konva';
import type { BoardObject } from '../../types/api';

function computeBoundaryAnchor(
  shape: BoardObject,
  targetX: number,
  targetY: number
): { x: number; y: number } {
  const w = Math.max(10, shape.w || 100);
  const h = Math.max(10, shape.h || 60);
  const cx = shape.x + w / 2;
  const cy = shape.y + h / 2;
  const dx = targetX - cx;
  const dy = targetY - cy;

  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
    return { x: cx, y: cy };
  }

  if (shape.type === 'ellipse') {
    const rx = w / 2 + 2;
    const ry = h / 2 + 2;
    const t = 1 / Math.sqrt((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry));
    return { x: cx + dx * t, y: cy + dy * t };
  }

  const hw = w / 2 + 2;
  const hh = h / 2 + 2;
  const tx = Math.abs(dx) > 0.0001 ? hw / Math.abs(dx) : Number.POSITIVE_INFINITY;
  const ty = Math.abs(dy) > 0.0001 ? hh / Math.abs(dy) : Number.POSITIVE_INFINITY;
  const t = Math.min(tx, ty);
  return { x: cx + dx * t, y: cy + dy * t };
}

export function resolveConnectorEndpoints(
  connector: BoardObject,
  objectsById: Map<string, BoardObject>
): [number, number, number, number] {
  const fromShape = connector.fromId ? objectsById.get(connector.fromId) : undefined;
  const toShape = connector.toId ? objectsById.get(connector.toId) : undefined;

  if (fromShape && toShape) {
    const toCenter = {
      x: toShape.x + (toShape.w || 100) / 2,
      y: toShape.y + (toShape.h || 60) / 2,
    };
    const fromCenter = {
      x: fromShape.x + (fromShape.w || 100) / 2,
      y: fromShape.y + (fromShape.h || 60) / 2,
    };
    const p1 = computeBoundaryAnchor(fromShape, toCenter.x, toCenter.y);
    const p2 = computeBoundaryAnchor(toShape, fromCenter.x, fromCenter.y);
    return [p1.x, p1.y, p2.x, p2.y];
  }

  const fallbackPts: [number, number, number, number] =
    Array.isArray(connector.points) && connector.points.length >= 4
      ? [
          Number(connector.points[0]) || 0,
          Number(connector.points[1]) || 0,
          Number(connector.points[connector.points.length - 2]) || 0,
          Number(connector.points[connector.points.length - 1]) || 0,
        ]
      : [
          connector.x || 0,
          connector.y || 0,
          (connector.x || 0) + (connector.w || 140),
          (connector.y || 0) + (connector.h || 0),
        ];

  if (fromShape) {
    const p1 = computeBoundaryAnchor(fromShape, fallbackPts[2], fallbackPts[3]);
    return [p1.x, p1.y, fallbackPts[2], fallbackPts[3]];
  }
  if (toShape) {
    const p2 = computeBoundaryAnchor(toShape, fallbackPts[0], fallbackPts[1]);
    return [fallbackPts[0], fallbackPts[1], p2.x, p2.y];
  }

  return fallbackPts;
}

interface ConnectorNodeProps {
  id: string;
  color: string;
  text: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  isSelected: boolean;
  isEditing: boolean;
  showTextDetail: boolean;
  unresolvedCommentCount: number;
  onSelect: (
    id: string,
    e: Konva.KonvaEventObject<MouseEvent | TouchEvent | Event>
  ) => void;
  onDoubleClick: (id: string) => void;
  onOpenComments: (id: string) => void;
}

function ConnectorNodeComponent({
  id,
  color,
  text,
  x1,
  y1,
  x2,
  y2,
  isSelected,
  isEditing,
  showTextDetail,
  unresolvedCommentCount,
  onSelect,
  onDoubleClick,
  onOpenComments,
}: ConnectorNodeProps) {
  const stroke = color || '#64748B';
  const midX = (x1 + x2) / 2;
  const midY = (y1 + y2) / 2;
  const hasLabel = Boolean(text && text.trim().length > 0);
  const labelWidth = hasLabel
    ? Math.min(200, Math.max(56, text.trim().length * 7.5 + 18))
    : 0;

  return (
    <Group
      onClick={(e) => onSelect(id, e)}
      onTap={(e) => onSelect(id, e)}
      onDblClick={() => onDoubleClick(id)}
      onDblTap={() => onDoubleClick(id)}
    >
      {isSelected && (
        <Arrow
          points={[x1, y1, x2, y2]}
          stroke="#60A5FA"
          fill="#60A5FA"
          strokeWidth={6}
          opacity={0.35}
          pointerLength={11}
          pointerWidth={11}
          listening={false}
          perfectDrawEnabled={false}
          shadowForStrokeEnabled={false}
        />
      )}

      <Arrow
        points={[x1, y1, x2, y2]}
        stroke={isSelected ? '#2563EB' : stroke}
        fill={isSelected ? '#2563EB' : stroke}
        strokeWidth={2.25}
        hitStrokeWidth={18}
        pointerLength={10}
        pointerWidth={10}
        lineCap="round"
        lineJoin="round"
        perfectDrawEnabled={false}
        shadowForStrokeEnabled={false}
      />

      {isSelected && (
        <>
          <Circle
            x={x1}
            y={y1}
            radius={4.5}
            fill="#FFFFFF"
            stroke="#2563EB"
            strokeWidth={2}
            listening={false}
            perfectDrawEnabled={false}
          />
          <Circle
            x={x2}
            y={y2}
            radius={4.5}
            fill="#FFFFFF"
            stroke="#2563EB"
            strokeWidth={2}
            listening={false}
            perfectDrawEnabled={false}
          />
        </>
      )}

      {hasLabel && !isEditing && (showTextDetail || isSelected) && (
        <Group x={midX - labelWidth / 2} y={midY - 12}>
          <Rect
            width={labelWidth}
            height={24}
            fill="#FFFFFF"
            stroke={isSelected ? '#2563EB' : '#CBD5E1'}
            strokeWidth={1}
            cornerRadius={6}
            perfectDrawEnabled={false}
            shadowForStrokeEnabled={false}
          />
          <Text
            x={6}
            y={5}
            width={labelWidth - 12}
            height={16}
            text={text}
            fontSize={12}
            fontFamily="Inter, system-ui, sans-serif"
            fill="#1E293B"
            align="center"
            ellipsis={true}
            wrap="none"
            listening={false}
            perfectDrawEnabled={false}
          />
        </Group>
      )}

      {unresolvedCommentCount > 0 && (
        <Group
          x={midX + labelWidth / 2 + 4}
          y={midY - 10}
          onClick={(e) => {
            e.cancelBubble = true;
            onOpenComments(id);
          }}
          onTap={(e) => {
            e.cancelBubble = true;
            onOpenComments(id);
          }}
        >
          <Rect
            width={22}
            height={20}
            fill="#2563EB"
            stroke="#FFFFFF"
            strokeWidth={1.5}
            cornerRadius={10}
            perfectDrawEnabled={false}
          />
          <Text
            x={0}
            y={4}
            width={22}
            height={14}
            text={String(unresolvedCommentCount)}
            fontSize={11}
            fontStyle="bold"
            fill="#FFFFFF"
            align="center"
            listening={false}
            perfectDrawEnabled={false}
          />
        </Group>
      )}
    </Group>
  );
}

export const ConnectorNode = React.memo(ConnectorNodeComponent);
