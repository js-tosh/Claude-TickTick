import { describe, expect, it } from 'vitest';
import { inkPoint, isInkDoc, linesForRecognizer, newInkDoc, splitIntoLines, strokeBounds, touchesStroke, type InkDoc, type InkStroke } from './ink';

/** A pen stroke through these (x, y) points, written at time t. */
const pen = (pts: [number, number][], t = 0): InkStroke => ({
  tool: 'pen',
  color: '#000',
  size: 5,
  points: pts.flatMap(([x, y], i) => [x, y, 0.5, t + i * 10]),
});
/** A letter-sized squiggle with its top-left at (x, top), `h` tall. */
const letter = (x: number, top: number, h = 40, t = 0) => pen([[x, top + h], [x + 10, top], [x + 20, top + h], [x + 30, top + h / 2]], t);
const page = (strokes: InkStroke[]): InkDoc => ({ ...newInkDoc(), strokes });
const texts = (lines: ReturnType<typeof splitIntoLines>, all: InkStroke[]) => lines.map((l) => l.strokes.map((s) => all.indexOf(s)));

describe('ink: points and shapes', () => {
  it('rounds points for storage', () => {
    expect(inkPoint(10.123, 20.987, 0.4567, 12.6)).toEqual([10.1, 21, 0.46, 13]);
    expect(inkPoint(0, 0, 3, 0)[2]).toBe(1);
  });

  it('measures a stroke', () => {
    expect(strokeBounds(pen([[10, 50], [30, 20], [25, 80]]))).toEqual({ minX: 10, minY: 20, maxX: 30, maxY: 80 });
  });

  it('knows when the eraser touches a stroke', () => {
    const s = pen([[100, 100], [200, 100]]);
    expect(touchesStroke(s, 150, 108, 10)).toBe(true);
    expect(touchesStroke(s, 150, 130, 10)).toBe(false);
    expect(touchesStroke(s, 212, 100, 10)).toBe(true); // just past the end, within reach
    expect(touchesStroke(s, 220, 100, 10)).toBe(false);
    expect(touchesStroke(pen([[50, 50]]), 55, 55, 10)).toBe(true); // a dot
  });

  it('checks pages read from a backup', () => {
    expect(isInkDoc(page([letter(10, 10)]))).toBe(true);
    expect(isInkDoc({ ...page([]), v: 2 })).toBe(false);
    expect(isInkDoc({ ...page([]), strokes: [{ tool: 'pen', color: '#000', size: 5, points: [1, 2, 3] }] })).toBe(false);
    expect(isInkDoc({ ...page([]), strokes: [{ tool: 'brush', color: '#000', size: 5, points: [] }] })).toBe(false);
    expect(isInkDoc(null)).toBe(false);
  });
});

describe('ink: lines of writing', () => {
  it('splits a page into lines, top to bottom, keeping writing order', () => {
    // Line 2 is written first, then line 1.
    const all = [letter(10, 300), letter(50, 300), letter(10, 150), letter(50, 152), letter(90, 148)];
    expect(texts(splitIntoLines(page(all)), all)).toEqual([[2, 3, 4], [0, 1]]);
  });

  it('puts dots and accents with their line, not on a line of their own', () => {
    // "sí" and "año": an accent above the i, the tilde above the n, a dot of an i
    const all = [letter(10, 200), letter(50, 200), pen([[62, 186], [70, 180]]), letter(100, 200), pen([[110, 185], [118, 182], [126, 186]]), pen([[150, 190]])];
    const lines = splitIntoLines(page(all));
    expect(lines).toHaveLength(1);
    expect(lines[0].strokes).toHaveLength(6);
  });

  it('keeps close lines apart and merges strokes of one tall line', () => {
    const all = [letter(10, 100, 40), letter(50, 95, 60), letter(10, 175, 40), letter(50, 178, 40)];
    expect(texts(splitIntoLines(page(all)), all)).toEqual([[0, 1], [2, 3]]);
  });

  it('leaves highlighter out', () => {
    const hl: InkStroke = { tool: 'highlighter', color: '#ff0', size: 28, points: [0, 120, 0.5, 0, 300, 120, 0.5, 10] };
    const all = [hl, letter(10, 100)];
    const lines = splitIntoLines(page(all));
    expect(lines).toHaveLength(1);
    expect(lines[0].strokes).toEqual([all[1]]);
    expect(splitIntoLines(page([hl]))).toEqual([]);
  });

  it('gives the recognizer x, y, t triples measured from the top of each line', () => {
    const all = [pen([[10, 200], [20, 240]], 1000), pen([[10, 400], [20, 430]], 2000)];
    const lines = linesForRecognizer(page(all));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toEqual({ width: 1000, height: 60, strokes: [[10, 10, 1000, 20, 50, 1010]] });
    expect(lines[1].strokes[0].slice(0, 3)).toEqual([10, 10, 2000]);
  });
});
