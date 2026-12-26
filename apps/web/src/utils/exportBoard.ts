import { jsPDF } from 'jspdf';
import type Konva from 'konva';
import type { BoardObject } from '../types/api';
import { resolveConnectorEndpoints } from '../components/canvas/ConnectorNode';

export interface ExportBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

const EXPORT_PADDING = 48;

function sanitizeFileName(name: string): string {
  const cleaned = (name || 'mirro-board')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '-')
    .replace(/\s+/g, '-')
    .slice(0, 80);
  return cleaned || 'mirro-board';
}

function escapeXml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isDarkHex(hex: string): boolean {
  const clean = (hex || '').replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.48;
}

function triggerDownload(url: string, filename: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function computeFullBoardBounds(objects: BoardObject[]): ExportBounds {
  if (objects.length === 0) {
    return {
      minX: 0,
      minY: 0,
      maxX: 1200,
      maxY: 800,
      width: 1200,
      height: 800,
    };
  }

  const byId = new Map<string, BoardObject>();
  for (const o of objects) byId.set(o.id, o);

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const obj of objects) {
    if (obj.type === 'connector') {
      const [x1, y1, x2, y2] = resolveConnectorEndpoints(obj, byId);
      minX = Math.min(minX, x1, x2);
      minY = Math.min(minY, y1, y2);
      maxX = Math.max(maxX, x1, x2);
      maxY = Math.max(maxY, y1, y2);
    } else {
      const topExtra = obj.type === 'frame' ? 28 : 0;
      minX = Math.min(minX, obj.x);
      minY = Math.min(minY, obj.y - topExtra);
      maxX = Math.max(maxX, obj.x + Math.max(30, obj.w || 100));
      maxY = Math.max(maxY, obj.y + Math.max(24, obj.h || 60));
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return {
      minX: 0,
      minY: 0,
      maxX: 1200,
      maxY: 800,
      width: 1200,
      height: 800,
    };
  }

  const paddedMinX = Math.floor(minX - EXPORT_PADDING);
  const paddedMinY = Math.floor(minY - EXPORT_PADDING);
  const paddedMaxX = Math.ceil(maxX + EXPORT_PADDING);
  const paddedMaxY = Math.ceil(maxY + EXPORT_PADDING);

  return {
    minX: paddedMinX,
    minY: paddedMinY,
    maxX: paddedMaxX,
    maxY: paddedMaxY,
    width: Math.max(200, paddedMaxX - paddedMinX),
    height: Math.max(200, paddedMaxY - paddedMinY),
  };
}

function captureFullBoardDataUrl(
  stage: Konva.Stage,
  bounds: ExportBounds,
  pixelRatio = 2
): string {
  // Temporarily reset stage transform so stage.toDataURL captures the entire board in world space
  const prevX = stage.x();
  const prevY = stage.y();
  const prevScaleX = stage.scaleX();
  const prevScaleY = stage.scaleY();
  const prevWidth = stage.width();
  const prevHeight = stage.height();

  // Cap raster size defensively so very huge boards stay under browser canvas limits
  const maxDim = 4096;
  const effectiveRatio = Math.min(
    pixelRatio,
    maxDim / Math.max(bounds.width, bounds.height)
  );

  try {
    stage.position({ x: -bounds.minX, y: -bounds.minY });
    stage.scale({ x: 1, y: 1 });
    stage.size({ width: bounds.width, height: bounds.height });
    stage.batchDraw();

    return stage.toDataURL({
      x: 0,
      y: 0,
      width: bounds.width,
      height: bounds.height,
      pixelRatio: Math.max(0.5, effectiveRatio),
      mimeType: 'image/png',
    });
  } finally {
    stage.position({ x: prevX, y: prevY });
    stage.scale({ x: prevScaleX, y: prevScaleY });
    stage.size({ width: prevWidth, height: prevHeight });
    stage.batchDraw();
  }
}

export function exportBoardAsPng(
  stage: Konva.Stage,
  objects: BoardObject[],
  boardTitle: string
): void {
  const bounds = computeFullBoardBounds(objects);
  const dataUrl = captureFullBoardDataUrl(stage, bounds, 2);
  triggerDownload(dataUrl, `${sanitizeFileName(boardTitle)}.png`);
}

function wrapTextLines(text: string, maxCharsPerLine: number): string[] {
  const result: string[] = [];
  const paragraphs = String(text || '').split(/\r?\n/);
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      result.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const next = `${current} ${words[i]}`;
      if (next.length <= maxCharsPerLine) {
        current = next;
      } else {
        result.push(current);
        current = words[i];
      }
    }
    result.push(current);
  }
  return result;
}

export function buildBoardSvgString(
  objects: BoardObject[],
  boardTitle: string
): string {
  const bounds = computeFullBoardBounds(objects);
  const byId = new Map<string, BoardObject>();
  for (const o of objects) byId.set(o.id, o);

  const frames = objects
    .filter((o) => o.type === 'frame')
    .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
  const connectors = objects.filter((o) => o.type === 'connector');
  const shapes = objects
    .filter((o) => o.type !== 'frame' && o.type !== 'connector')
    .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));

  const lines: string[] = [];
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bounds.minX} ${bounds.minY} ${bounds.width} ${bounds.height}" width="${bounds.width}" height="${bounds.height}">`
  );
  lines.push(`<title>${escapeXml(boardTitle)}</title>`);
  lines.push(`<defs>`);
  lines.push(
    `  <marker id="mirro-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">`
  );
  lines.push(`    <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569" />`);
  lines.push(`  </marker>`);
  lines.push(`</defs>`);
  lines.push(
    `<rect x="${bounds.minX}" y="${bounds.minY}" width="${bounds.width}" height="${bounds.height}" fill="#F8FAFC" />`
  );

  // 1. Frames
  for (const f of frames) {
    const fill = f.color || '#F8FAFC';
    const label = f.text || 'Frame';
    lines.push(`<g>`);
    lines.push(
      `  <rect x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}" rx="10" fill="${escapeXml(
        fill
      )}" fill-opacity="0.72" stroke="#CBD5E1" stroke-width="1.5" stroke-dasharray="8 5" />`
    );
    lines.push(
      `  <text x="${f.x + 8}" y="${f.y - 8}" font-family="Inter, system-ui, sans-serif" font-size="13" font-weight="600" fill="#475569">${escapeXml(
        label
      )}</text>`
    );
    lines.push(`</g>`);
  }

  // 2. Connectors
  for (const c of connectors) {
    const [x1, y1, x2, y2] = resolveConnectorEndpoints(c, byId);
    const stroke = c.color || '#475569';
    lines.push(`<g>`);
    lines.push(
      `  <line x1="${Math.round(x1)}" y1="${Math.round(y1)}" x2="${Math.round(
        x2
      )}" y2="${Math.round(y2)}" stroke="${escapeXml(
        stroke
      )}" stroke-width="2.2" marker-end="url(#mirro-arrow)" />`
    );
    if (c.text && c.text.trim()) {
      const mx = Math.round((x1 + x2) / 2);
      const my = Math.round((y1 + y2) / 2);
      const label = c.text.trim();
      const boxW = Math.max(40, label.length * 7 + 14);
      lines.push(
        `  <rect x="${mx - boxW / 2}" y="${my - 11}" width="${boxW}" height="22" rx="6" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1" />`
      );
      lines.push(
        `  <text x="${mx}" y="${my + 4}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="11" font-weight="600" fill="#334155">${escapeXml(
          label
        )}</text>`
      );
    }
    lines.push(`</g>`);
  }

  // 3. Shapes
  for (const s of shapes) {
    const w = Math.max(30, s.w || 100);
    const h = Math.max(24, s.h || 60);
    const fill = s.color || '#FEF08A';
    const textFill = s.type === 'text' ? fill : isDarkHex(fill) ? '#F8FAFC' : '#1E293B';

    lines.push(`<g>`);
    if (s.type === 'sticky') {
      lines.push(
        `  <rect x="${s.x}" y="${s.y}" width="${w}" height="${h}" rx="6" fill="${escapeXml(
          fill
        )}" stroke="#00000018" stroke-width="1" />`
      );
    } else if (s.type === 'rect') {
      lines.push(
        `  <rect x="${s.x}" y="${s.y}" width="${w}" height="${h}" rx="8" fill="${escapeXml(
          fill
        )}" stroke="#64748B" stroke-width="1.5" />`
      );
    } else if (s.type === 'ellipse') {
      lines.push(
        `  <ellipse cx="${s.x + w / 2}" cy="${s.y + h / 2}" rx="${w / 2}" ry="${
          h / 2
        }" fill="${escapeXml(fill)}" stroke="#64748B" stroke-width="1.5" />`
      );
    }

    if (s.text && s.text.trim()) {
      const fontSize = s.type === 'text' ? 18 : 14;
      const charsPerLine = Math.max(8, Math.floor((w - 24) / (fontSize * 0.56)));
      const wrapped = wrapTextLines(s.text, charsPerLine);
      const lineHeight = fontSize * 1.3;
      const totalTextH = wrapped.length * lineHeight;
      const startY =
        s.type === 'text'
          ? s.y + fontSize + 4
          : s.y + (h - totalTextH) / 2 + fontSize * 0.85;
      const anchor = s.type === 'text' ? 'start' : 'middle';
      const tx = s.type === 'text' ? s.x + 6 : s.x + w / 2;

      lines.push(
        `  <text x="${tx}" y="${startY}" text-anchor="${anchor}" font-family="Inter, system-ui, sans-serif" font-size="${fontSize}" fill="${escapeXml(
          textFill
        )}">`
      );
      wrapped.forEach((line, idx) => {
        lines.push(
          `    <tspan x="${tx}" dy="${idx === 0 ? 0 : lineHeight}">${escapeXml(
            line
          )}</tspan>`
        );
      });
      lines.push(`  </text>`);
    }
    lines.push(`</g>`);
  }

  lines.push(`</svg>`);
  return lines.join('\n');
}

export function exportBoardAsSvg(
  objects: BoardObject[],
  boardTitle: string
): void {
  const svgString = buildBoardSvgString(objects, boardTitle);
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  triggerDownload(url, `${sanitizeFileName(boardTitle)}.svg`);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportBoardAsPdf(
  stage: Konva.Stage,
  objects: BoardObject[],
  boardTitle: string
): void {
  const bounds = computeFullBoardBounds(objects);
  const dataUrl = captureFullBoardDataUrl(stage, bounds, 2);

  const isLandscape = bounds.width >= bounds.height;
  const pdf = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 32;
  const footerH = 26;
  const availW = pageW - margin * 2;
  const availH = pageH - margin * 2 - footerH;

  const scale = Math.min(availW / bounds.width, availH / bounds.height);
  const drawW = bounds.width * scale;
  const drawH = bounds.height * scale;
  const offsetX = margin + (availW - drawW) / 2;
  const offsetY = margin + (availH - drawH) / 2;

  pdf.setFillColor(248, 250, 252);
  pdf.rect(margin, margin, availW, availH, 'F');
  pdf.addImage(dataUrl, 'PNG', offsetX, offsetY, drawW, drawH);

  // Subtle footer with board title and export timestamp
  const footerY = pageH - margin + 6;
  pdf.setDrawColor(226, 232, 240);
  pdf.line(margin, footerY - 16, pageW - margin, footerY - 16);
  pdf.setFontSize(9);
  pdf.setTextColor(71, 85, 105);
  pdf.text(boardTitle || 'Mirro Board', margin, footerY);
  const timestamp = new Date().toLocaleString();
  pdf.text(`Exported from Mirro • ${timestamp}`, pageW - margin, footerY, {
    align: 'right',
  });

  pdf.save(`${sanitizeFileName(boardTitle)}.pdf`);
}
