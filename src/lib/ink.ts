/**
 * Handwriting ("ink"): the strokes of a handwritten page, how to draw them,
 * and how to cut a page into lines of writing for turning it into text.
 *
 * A page is PAGE_W × PAGE_H units whatever the screen, so it looks the same
 * on any phone. The strokes are kept (not just a picture) so the page can be
 * edited again and read by the handwriting recognizer.
 */

export const PAGE_W = 1000;
export const PAGE_H = 1400;
/** Ruled paper: the first line, and the space between lines. */
export const FIRST_RULE = 130;
export const RULE_GAP = 72;

export type InkTool = 'pen' | 'highlighter';

export interface InkStroke {
  tool: InkTool;
  color: string;
  /** Pen width in page units at normal pressure. */
  size: number;
  /** x, y, pressure (0–1), t (ms since the page was started), repeated for each point. */
  points: number[];
}

export interface InkDoc {
  v: 1;
  width: number;
  height: number;
  /** Ruled paper. */
  lined: boolean;
  strokes: InkStroke[];
}

export const INK_COLORS = [
  { color: '#1f2329', label: 'Black' },
  { color: '#2f5bd3', label: 'Blue' },
  { color: '#d93a3a', label: 'Red' },
  { color: '#1f8a4c', label: 'Green' },
];
export const HIGHLIGHT_COLORS = [
  { color: '#ffd400', label: 'Yellow' },
  { color: '#7ee07e', label: 'Green' },
  { color: '#ff9ccf', label: 'Pink' },
];
export const PEN_SIZES = [
  { size: 3, label: 'Fine' },
  { size: 5, label: 'Medium' },
  { size: 9, label: 'Thick' },
];
export const HIGHLIGHT_SIZE = 28;
const HIGHLIGHT_ALPHA = 0.38;
const PAPER = '#ffffff';
const RULE = '#dbe3ec';

/** A name for a page: "Handwriting 2026-12-14 16.40.png". */
export function inkFileName(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `Handwriting ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.png`;
}

export function newInkDoc(lined = true): InkDoc {
  return { v: 1, width: PAGE_W, height: PAGE_H, lined, strokes: [] };
}

/** A stroke as saved in a backup: checked, since the file could be anything. */
export function isInkDoc(v: unknown): v is InkDoc {
  if (!v || typeof v !== 'object') return false;
  const d = v as InkDoc;
  return (
    d.v === 1 &&
    typeof d.width === 'number' &&
    typeof d.height === 'number' &&
    Array.isArray(d.strokes) &&
    d.strokes.every(
      (s) =>
        !!s &&
        (s.tool === 'pen' || s.tool === 'highlighter') &&
        typeof s.color === 'string' &&
        typeof s.size === 'number' &&
        Array.isArray(s.points) &&
        s.points.length % 4 === 0 &&
        s.points.every((n) => typeof n === 'number' && Number.isFinite(n)),
    )
  );
}

export function hasInk(doc: InkDoc): boolean {
  return doc.strokes.length > 0;
}

/** Round a point for storage: a tenth of a unit is far finer than any pen. */
export function inkPoint(x: number, y: number, pressure: number, t: number): [number, number, number, number] {
  return [Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(Math.max(0, Math.min(1, pressure)) * 100) / 100, Math.round(t)];
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function strokeBounds(s: InkStroke): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < s.points.length; i += 4) {
    const x = s.points[i];
    const y = s.points[i + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

/** Line width where the pen pressed this hard. Fingers report no pressure; they get the plain size. */
export function widthAt(s: InkStroke, pressure: number): number {
  if (s.tool === 'highlighter') return s.size;
  return s.size * (0.35 + 1.3 * pressure);
}

// ---- Drawing --------------------------------------------------------------------------------

export function drawPaper(ctx: CanvasRenderingContext2D, doc: Pick<InkDoc, 'width' | 'height' | 'lined'>, scale: number) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, doc.width * scale, doc.height * scale);
  if (!doc.lined) return;
  ctx.strokeStyle = RULE;
  ctx.lineWidth = Math.max(1, 1.5 * scale);
  ctx.beginPath();
  for (let y = FIRST_RULE; y < doc.height - 30; y += RULE_GAP) {
    const yy = Math.round(y * scale) + 0.5;
    ctx.moveTo(0, yy);
    ctx.lineTo(doc.width * scale, yy);
  }
  ctx.stroke();
}

/** Draw one stroke, or only its part from point `from` on (while it is being written). */
export function drawStroke(ctx: CanvasRenderingContext2D, s: InkStroke, scale: number, from = 0) {
  const p = s.points;
  const n = p.length / 4;
  if (!n) return;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (s.tool === 'highlighter') {
    // One path, so the see-through colour doesn't darken where segments overlap.
    ctx.save();
    ctx.globalAlpha = HIGHLIGHT_ALPHA;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.size * scale;
    ctx.beginPath();
    ctx.moveTo(p[0] * scale, p[1] * scale);
    for (let i = 1; i < n; i++) ctx.lineTo(p[i * 4] * scale, p[i * 4 + 1] * scale);
    if (n === 1) ctx.lineTo(p[0] * scale + 0.1, p[1] * scale);
    ctx.stroke();
    ctx.restore();
    return;
  }
  ctx.strokeStyle = s.color;
  ctx.fillStyle = s.color;
  if (n === 1) {
    ctx.beginPath();
    ctx.arc(p[0] * scale, p[1] * scale, (widthAt(s, p[2]) * scale) / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  // Each piece as wide as the pressure there; round ends hide the joins.
  for (let i = Math.max(1, from); i < n; i++) {
    const a = (i - 1) * 4;
    const b = i * 4;
    ctx.lineWidth = Math.max(0.6, ((widthAt(s, p[a + 2]) + widthAt(s, p[b + 2])) / 2) * scale);
    ctx.beginPath();
    ctx.moveTo(p[a] * scale, p[a + 1] * scale);
    ctx.lineTo(p[b] * scale, p[b + 1] * scale);
    ctx.stroke();
  }
}

/** The whole page: paper, then highlighter under the pen, as a highlighter on paper looks. */
export function drawInk(ctx: CanvasRenderingContext2D, doc: InkDoc, scale: number) {
  drawPaper(ctx, doc, scale);
  for (const s of doc.strokes) if (s.tool === 'highlighter') drawStroke(ctx, s, scale);
  for (const s of doc.strokes) if (s.tool === 'pen') drawStroke(ctx, s, scale);
}

// ---- Erasing ------------------------------------------------------------------------------

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Does the eraser at (x, y) with this radius touch the stroke? */
export function touchesStroke(s: InkStroke, x: number, y: number, radius: number): boolean {
  const p = s.points;
  const reach = radius + widthAt(s, 1) / 2;
  if (p.length === 4) return Math.hypot(x - p[0], y - p[1]) <= reach;
  for (let i = 4; i < p.length; i += 4) {
    if (distToSegment(x, y, p[i - 4], p[i - 3], p[i], p[i + 1]) <= reach) return true;
  }
  return false;
}

// ---- Lines of writing, for the recognizer ------------------------------------------------------

export interface InkLine {
  top: number;
  bottom: number;
  /** In the order they were written. */
  strokes: InkStroke[];
}

/**
 * Group a page's pen strokes into lines of writing, top to bottom. Strokes
 * whose middles sit at the same height belong together; small marks above or
 * below a line (dots, accents, the tilde of ñ) join the nearest line.
 * Highlighter strokes are not writing and are left out.
 */
export function splitIntoLines(doc: InkDoc): InkLine[] {
  const items = doc.strokes
    .map((s, order) => ({ s, order, b: strokeBounds(s) }))
    .filter((it) => it.s.tool === 'pen' && it.s.points.length >= 4);
  if (!items.length) return [];
  const heights = items.map((it) => it.b.maxY - it.b.minY).filter((h) => h > 4).sort((a, b) => a - b);
  const typical = Math.max(18, heights.length ? heights[Math.floor(heights.length / 2)] : 24);

  type Group = { top: number; bottom: number; items: typeof items };
  let groups: Group[] = [];
  for (const it of items) {
    const cy = (it.b.minY + it.b.maxY) / 2;
    let best: Group | null = null;
    let bestDist = Infinity;
    for (const g of groups) {
      if (cy < g.top - typical * 0.3 || cy > g.bottom + typical * 0.3) continue;
      const d = Math.abs(cy - (g.top + g.bottom) / 2);
      if (d < bestDist) {
        best = g;
        bestDist = d;
      }
    }
    if (best) {
      best.items.push(it);
      best.top = Math.min(best.top, it.b.minY);
      best.bottom = Math.max(best.bottom, it.b.maxY);
    } else {
      groups.push({ top: it.b.minY, bottom: it.b.maxY, items: [it] });
    }
  }

  // Lines that grew into each other are one line.
  groups.sort((a, b) => a.top - b.top);
  const merged: Group[] = [];
  for (const g of groups) {
    const last = merged[merged.length - 1];
    const overlap = last ? Math.min(last.bottom, g.bottom) - Math.max(last.top, g.top) : -1;
    if (last && overlap > 0.5 * Math.min(last.bottom - last.top, g.bottom - g.top)) {
      last.items.push(...g.items);
      last.top = Math.min(last.top, g.top);
      last.bottom = Math.max(last.bottom, g.bottom);
    } else merged.push(g);
  }
  groups = merged;

  // A "line" of only small marks is dots or accents: give it to the nearest real line (below first: accents sit above).
  const small = (g: Group) => g.bottom - g.top < typical * 0.6 && g.items.every((it) => it.b.maxY - it.b.minY < typical * 0.6);
  const real = groups.filter((g) => !small(g));
  if (real.length) {
    for (const g of groups.filter(small)) {
      const cy = (g.top + g.bottom) / 2;
      let target = real[0];
      let best = Infinity;
      for (const r of real) {
        const d = cy < r.top ? r.top - cy : cy > r.bottom ? (cy - r.bottom) * 1.5 : 0;
        if (d < best) {
          best = d;
          target = r;
        }
      }
      target.items.push(...g.items);
      target.top = Math.min(target.top, g.top);
      target.bottom = Math.max(target.bottom, g.bottom);
    }
    groups = real;
  }

  return groups
    .sort((a, b) => a.top - b.top)
    .map((g) => ({ top: g.top, bottom: g.bottom, strokes: g.items.sort((a, b) => a.order - b.order).map((it) => it.s) }));
}

/** What the recognizer is given for one line: strokes as x, y, t triples, moved to the line's own top. */
export interface RecognizerLine {
  strokes: number[][];
  width: number;
  height: number;
}

export function linesForRecognizer(doc: InkDoc): RecognizerLine[] {
  return splitIntoLines(doc).map((line) => {
    const top = line.top - 10;
    return {
      width: doc.width,
      height: Math.max(40, line.bottom - line.top + 20),
      strokes: line.strokes.map((s) => {
        const out: number[] = [];
        for (let i = 0; i < s.points.length; i += 4) out.push(s.points[i], s.points[i + 1] - top, s.points[i + 3]);
        return out;
      }),
    };
  });
}
