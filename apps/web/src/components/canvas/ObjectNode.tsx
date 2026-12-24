import React from 'react';
import type Konva from 'konva';
import { Ellipse, Group, Line, Rect, Text } from 'react-konva';
import type { BoardObject } from '../../types/api';

export function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.48;
}

function darkenBorder(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#94A3B8';
  const factor = 0.78;
  const r = Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * factor));
  const g = Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * factor));
  const b = Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * factor));
  return `#${r.toString(16).padStart(2, '0')}${g
    .toString(16)
    .padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

interface ObjectNodeProps {
  obj: BoardObject;
  isSelected: boolean;
  isHovered: boolean;
  isEditing: boolean;
  isDraggable: boolean;
  isConnectorTarget: boolean;
  shadowsEnabled: boolean;
  showTextDetail: boolean;
  unresolvedCommentCount: number;
  onSelect: (
    id: string,
    e: Konva.KonvaEventObject<MouseEvent | TouchEvent | Event>
  ) => void;
  onDoubleClick: (id: string) => void;
  onMouseEnter: (id: string) => void;
  onMouseLeave: (id: string) => void;
  onDragStart: (id: string, e: Konva.KonvaEventObject<DragEvent>) => void;
  onDragMove: (id: string, e: Konva.KonvaEventObject<DragEvent>) => void;
  onDragEnd: (id: string, e: Konva.KonvaEventObject<DragEvent>) => void;
  onOpenComments: (id: string) => void;
}

function ObjectNodeComponent({
  obj,
  isSelected,
  isHovered,
  isEditing,
  isDraggable,
  isConnectorTarget,
  shadowsEnabled,
  showTextDetail,
  unresolvedCommentCount,
  onSelect,
  onDoubleClick,
  onMouseEnter,
  onMouseLeave,
  onDragStart,
  onDragMove,
  onDragEnd,
  onOpenComments,
}: ObjectNodeProps) {
  const w = Math.max(30, obj.w || 100);
  const h = Math.max(24, obj.h || 60);
  const fill = obj.color || '#FEF08A';
  const inkColor = isDarkHex(fill) ? '#F8FAFC' : '#1E293B';
  const shouldRenderText = !isEditing && (showTextDetail || isSelected);

  const highlightStroke = isConnectorTarget
    ? '#4F46E5'
    : isSelected
    ? '#2563EB'
    : null;

  return (
    <>
      {/* External Frame Title Pill (outside transformed Group so Transformer box stays exact) */}
      {obj.type === 'frame' && !isEditing && (showTextDetail || isSelected) && (
        <Group
          x={obj.x}
          y={obj.y - 26}
          onClick={(e) => onSelect(obj.id, e)}
          onTap={(e) => onSelect(obj.id, e)}
          onDblClick={() => onDoubleClick(obj.id)}
          onDblTap={() => onDoubleClick(obj.id)}
        >
          <Rect
            width={Math.min(Math.max(88, (obj.text || 'Frame').length * 8 + 20), w)}
            height={22}
            fill={isSelected ? '#EEF2FF' : '#F1F5F9'}
            stroke={isSelected ? '#6366F1' : '#CBD5E1'}
            strokeWidth={1}
            cornerRadius={6}
            perfectDrawEnabled={false}
            shadowForStrokeEnabled={false}
          />
          <Text
            x={8}
            y={4}
            width={Math.min(Math.max(72, (obj.text || 'Frame').length * 8 + 4), w - 16)}
            height={16}
            text={obj.text || 'Frame'}
            fontSize={12}
            fontStyle="bold"
            fontFamily="Inter, system-ui, sans-serif"
            fill={isSelected ? '#4338CA' : '#475569'}
            ellipsis={true}
            wrap="none"
            listening={false}
            perfectDrawEnabled={false}
          />
        </Group>
      )}

      <Group
        id={obj.id}
        x={obj.x}
        y={obj.y}
        width={w}
        height={h}
        draggable={isDraggable}
        onClick={(e) => onSelect(obj.id, e)}
        onTap={(e) => onSelect(obj.id, e)}
        onDblClick={() => onDoubleClick(obj.id)}
        onDblTap={() => onDoubleClick(obj.id)}
        onMouseEnter={() => {
          if (obj.type === 'text') onMouseEnter(obj.id);
        }}
        onMouseLeave={() => {
          if (obj.type === 'text') onMouseLeave(obj.id);
        }}
        onDragStart={(e) => onDragStart(obj.id, e)}
        onDragMove={(e) => onDragMove(obj.id, e)}
        onDragEnd={(e) => onDragEnd(obj.id, e)}
      >
        {obj.type === 'sticky' && (
          <>
            <Rect
              width={w}
              height={h}
              fill={fill}
              cornerRadius={6}
              stroke={highlightStroke ?? 'rgba(15, 23, 42, 0.08)'}
              strokeWidth={highlightStroke ? 2 : 1}
              shadowEnabled={shadowsEnabled}
              shadowColor="rgba(15, 23, 42, 0.16)"
              shadowBlur={14}
              shadowOffsetY={5}
              shadowOpacity={1}
              perfectDrawEnabled={false}
              shadowForStrokeEnabled={false}
            />
            <Rect
              x={0}
              y={0}
              width={w}
              height={10}
              fill="rgba(15, 23, 42, 0.05)"
              cornerRadius={[6, 6, 0, 0]}
              listening={false}
              perfectDrawEnabled={false}
            />
            <Line
              points={[w - 16, h, w, h - 16, w - 16, h - 16]}
              closed
              fill="rgba(15, 23, 42, 0.08)"
              listening={false}
              perfectDrawEnabled={false}
            />
            {shouldRenderText && obj.text && (
              <Text
                x={14}
                y={16}
                width={Math.max(10, w - 28)}
                height={Math.max(10, h - 28)}
                text={obj.text}
                fontSize={15}
                lineHeight={1.35}
                fontFamily="Inter, system-ui, sans-serif"
                fill={inkColor}
                align="center"
                verticalAlign="middle"
                wrap="word"
                listening={false}
                perfectDrawEnabled={false}
              />
            )}
          </>
        )}

        {obj.type === 'rect' && (
          <>
            <Rect
              width={w}
              height={h}
              fill={fill}
              cornerRadius={8}
              stroke={highlightStroke ?? darkenBorder(fill)}
              strokeWidth={highlightStroke ? 2.2 : 1.5}
              shadowEnabled={shadowsEnabled}
              shadowColor="rgba(15, 23, 42, 0.07)"
              shadowBlur={8}
              shadowOffsetY={2}
              perfectDrawEnabled={false}
              shadowForStrokeEnabled={false}
            />
            {shouldRenderText && obj.text && (
              <Text
                x={12}
                y={10}
                width={Math.max(10, w - 24)}
                height={Math.max(10, h - 20)}
                text={obj.text}
                fontSize={15}
                lineHeight={1.3}
                fontFamily="Inter, system-ui, sans-serif"
                fill={inkColor}
                align="center"
                verticalAlign="middle"
                wrap="word"
                listening={false}
                perfectDrawEnabled={false}
              />
            )}
          </>
        )}

        {obj.type === 'ellipse' && (
          <>
            <Rect
              width={w}
              height={h}
              fill="rgba(0,0,0,0)"
              perfectDrawEnabled={false}
            />
            <Ellipse
              x={w / 2}
              y={h / 2}
              radiusX={w / 2}
              radiusY={h / 2}
              fill={fill}
              stroke={highlightStroke ?? darkenBorder(fill)}
              strokeWidth={highlightStroke ? 2.2 : 1.5}
              shadowEnabled={shadowsEnabled}
              shadowColor="rgba(15, 23, 42, 0.07)"
              shadowBlur={8}
              shadowOffsetY={2}
              listening={false}
              perfectDrawEnabled={false}
              shadowForStrokeEnabled={false}
            />
            {shouldRenderText && obj.text && (
              <Text
                x={Math.round(w * 0.14)}
                y={Math.round(h * 0.16)}
                width={Math.max(10, Math.round(w * 0.72))}
                height={Math.max(10, Math.round(h * 0.68))}
                text={obj.text}
                fontSize={15}
                lineHeight={1.3}
                fontFamily="Inter, system-ui, sans-serif"
                fill={inkColor}
                align="center"
                verticalAlign="middle"
                wrap="word"
                listening={false}
                perfectDrawEnabled={false}
              />
            )}
          </>
        )}

        {obj.type === 'text' && (
          <>
            <Rect
              width={w}
              height={h}
              fill="rgba(255,255,255,0.001)"
              stroke={
                highlightStroke ??
                (isHovered ? '#94A3B8' : 'transparent')
              }
              strokeWidth={1}
              dash={isSelected ? undefined : [4, 4]}
              cornerRadius={4}
              perfectDrawEnabled={false}
              shadowForStrokeEnabled={false}
            />
            {shouldRenderText && (
              <Text
                x={6}
                y={6}
                width={Math.max(10, w - 12)}
                height={Math.max(10, h - 12)}
                text={obj.text || 'Type text…'}
                fontSize={20}
                lineHeight={1.3}
                fontFamily="Inter, system-ui, sans-serif"
                fill={obj.text ? obj.color || '#0F172A' : '#94A3B8'}
                align="left"
                verticalAlign="top"
                wrap="word"
                listening={false}
                perfectDrawEnabled={false}
              />
            )}
          </>
        )}

        {obj.type === 'frame' && (
          <Rect
            width={w}
            height={h}
            fill={
              fill === '#F8FAFC' || fill === '#FFFFFF'
                ? 'rgba(248, 250, 252, 0.72)'
                : `${fill}55`
            }
            stroke={highlightStroke ?? '#CBD5E1'}
            strokeWidth={highlightStroke ? 2.2 : 1.5}
            dash={isSelected ? undefined : [8, 5]}
            cornerRadius={10}
            perfectDrawEnabled={false}
            shadowForStrokeEnabled={false}
          />
        )}
      </Group>

      {/* Unresolved Comment Count Pill Badge (outside transformed Group so Transformer box stays exact) */}
      {unresolvedCommentCount > 0 && (
        <Group
          x={obj.x + w - 14}
          y={obj.y - 10}
          onClick={(e) => {
            e.cancelBubble = true;
            onOpenComments(obj.id);
          }}
          onTap={(e) => {
            e.cancelBubble = true;
            onOpenComments(obj.id);
          }}
        >
          <Rect
            width={unresolvedCommentCount > 9 ? 28 : 22}
            height={20}
            fill="#2563EB"
            stroke="#FFFFFF"
            strokeWidth={1.5}
            cornerRadius={10}
            perfectDrawEnabled={false}
            shadowForStrokeEnabled={false}
          />
          <Text
            x={0}
            y={4}
            width={unresolvedCommentCount > 9 ? 28 : 22}
            height={14}
            text={String(unresolvedCommentCount)}
            fontSize={11}
            fontStyle="bold"
            fontFamily="Inter, system-ui, sans-serif"
            fill="#FFFFFF"
            align="center"
            listening={false}
            perfectDrawEnabled={false}
          />
        </Group>
      )}
    </>
  );
}

export const ObjectNode = React.memo(ObjectNodeComponent);
