import React, { useEffect, useRef } from 'react';
import type { BoardObject } from '../../types/api';
import type { ViewportState } from './types';
import { isDarkHex } from './ObjectNode';
import { resolveConnectorEndpoints } from './ConnectorNode';

interface TextEditorOverlayProps {
  obj: BoardObject | null;
  objectsById: Map<string, BoardObject>;
  viewport: ViewportState;
  onChangeText: (id: string, text: string) => void;
  onCommit: () => void;
}

export function TextEditorOverlay({
  obj,
  objectsById,
  viewport,
  onChangeText,
  onCommit,
}: TextEditorOverlayProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!obj) return;
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [obj?.id]);

  if (!obj) return null;

  const { scale, x: vx, y: vy } = viewport;

  let left = obj.x * scale + vx;
  let top = obj.y * scale + vy;
  let width = Math.max(80, obj.w * scale);
  let height = Math.max(36, obj.h * scale);
  let fontSize = Math.max(11, 15 * scale);
  let textAlign: 'left' | 'center' = 'center';
  let bg = 'transparent';
  let textColor = '#1E293B';
  let padding = `${Math.round(12 * scale)}px`;

  if (obj.type === 'text') {
    fontSize = Math.max(12, 20 * scale);
    textAlign = 'left';
    textColor = obj.color || '#0F172A';
    bg = 'rgba(255, 255, 255, 0.92)';
    padding = `${Math.round(6 * scale)}px`;
  } else if (obj.type === 'frame') {
    left = obj.x * scale + vx;
    top = (obj.y - 28) * scale + vy;
    width = Math.max(160, Math.min(obj.w, 260) * scale);
    height = Math.max(28, 26 * scale);
    fontSize = Math.max(11, 12 * scale);
    textAlign = 'left';
    bg = '#FFFFFF';
    textColor = '#1E293B';
    padding = `${Math.round(4 * scale)}px ${Math.round(8 * scale)}px`;
  } else if (obj.type === 'connector') {
    const [x1, y1, x2, y2] = resolveConnectorEndpoints(obj, objectsById);
    const midX = (x1 + x2) / 2;
    const midY = (y1 + y2) / 2;
    width = 160;
    height = 34;
    left = midX * scale + vx - width / 2;
    top = midY * scale + vy - height / 2;
    fontSize = 12;
    textAlign = 'center';
    bg = '#FFFFFF';
    textColor = '#1E293B';
    padding = '6px 10px';
  } else {
    textColor = isDarkHex(obj.color || '#FEF08A') ? '#F8FAFC' : '#1E293B';
    if (obj.type === 'sticky') {
      padding = `${Math.round(16 * scale)}px ${Math.round(14 * scale)}px`;
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      onCommit();
      return;
    }
    if (
      e.key === 'Enter' &&
      (e.metaKey || e.ctrlKey || obj.type === 'frame' || obj.type === 'connector')
    ) {
      e.preventDefault();
      onCommit();
    }
  };

  return (
    <textarea
      ref={textareaRef}
      value={obj.text ?? ''}
      onChange={(e) => onChangeText(obj.id, e.target.value)}
      onBlur={onCommit}
      onKeyDown={handleKeyDown}
      aria-label={`Edit ${obj.type} text`}
      placeholder={obj.type === 'connector' ? 'Connector label…' : 'Type text…'}
      style={{
        position: 'absolute',
        left: `${left}px`,
        top: `${top}px`,
        width: `${width}px`,
        height: `${height}px`,
        fontSize: `${fontSize}px`,
        lineHeight: 1.35,
        textAlign,
        color: textColor,
        backgroundColor: bg,
        padding,
        zIndex: 40,
      }}
      className="resize-none rounded-lg border-2 border-indigo-500 font-sans shadow-lg focus:outline-none"
    />
  );
}
