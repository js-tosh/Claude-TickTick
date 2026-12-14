import { beforeEach, describe, expect, it, vi } from 'vitest';

const plugin = vi.hoisted(() => ({
  modelStatus: vi.fn(),
  downloadModel: vi.fn(),
  deleteModel: vi.fn(),
  recognize: vi.fn(),
}));
vi.mock('./handwritingPlugin', () => ({ Handwriting: plugin }));
vi.mock('./platform', () => ({ isNative: true }));

import { appendToNotes, HandwritingError, joinLines, readHandwriting } from './handwriting';
import { newInkDoc, type InkStroke } from './ink';

const stroke = (top: number): InkStroke => ({ tool: 'pen', color: '#000', size: 5, points: [10, top + 40, 0.5, 0, 20, top, 0.5, 10, 30, top + 40, 0.5, 20] });
const twoLines = { ...newInkDoc(), strokes: [stroke(100), stroke(300)] };

beforeEach(() => {
  for (const f of Object.values(plugin)) f.mockReset();
});

describe('reading handwriting', () => {
  it('downloads the language pack the first time, then reads line by line', async () => {
    plugin.modelStatus.mockResolvedValue({ downloaded: false });
    plugin.downloadModel.mockResolvedValue(undefined);
    plugin.recognize.mockResolvedValue({ texts: ['comprar leche', '', ' y pan '] });
    const stages: string[] = [];
    const text = await readHandwriting(twoLines, 'es', (s) => stages.push(s));
    expect(text).toBe('comprar leche\ny pan');
    expect(stages).toEqual(['checking', 'downloading', 'reading']);
    expect(plugin.downloadModel).toHaveBeenCalledWith({ language: 'es-ES' });
    const sent = plugin.recognize.mock.calls[0][0];
    expect(sent.language).toBe('es-ES');
    expect(sent.lines).toHaveLength(2);
  });

  it("doesn't download again once it's there", async () => {
    plugin.modelStatus.mockResolvedValue({ downloaded: true });
    plugin.recognize.mockResolvedValue({ texts: ['milk', 'bread'] });
    expect(await readHandwriting(twoLines, 'en')).toBe('milk\nbread');
    expect(plugin.downloadModel).not.toHaveBeenCalled();
    expect(plugin.modelStatus).toHaveBeenCalledWith({ language: 'en-US' });
  });

  it('says what went wrong', async () => {
    plugin.modelStatus.mockResolvedValue({ downloaded: false });
    plugin.downloadModel.mockRejectedValue(new Error('offline'));
    await expect(readHandwriting(twoLines, 'es')).rejects.toMatchObject({ reason: 'download' });
    await expect(readHandwriting(twoLines, 'es')).rejects.toThrow(/Spanish handwriting pack/);

    plugin.modelStatus.mockResolvedValue({ downloaded: true });
    plugin.recognize.mockRejectedValue(new Error('boom'));
    await expect(readHandwriting(twoLines, 'en')).rejects.toBeInstanceOf(HandwritingError);
  });

  it('returns nothing for an empty page without asking the phone', async () => {
    expect(await readHandwriting(newInkDoc(), 'en')).toBe('');
    expect(plugin.modelStatus).not.toHaveBeenCalled();
  });
});

describe('text helpers', () => {
  it('joins lines without blanks', () => {
    expect(joinLines([' a ', '', 'b'])).toBe('a\nb');
  });
  it('adds text to the notes as its own paragraph', () => {
    expect(appendToNotes('', 'hola')).toBe('hola');
    expect(appendToNotes('first\n\n', 'hola ')).toBe('first\n\nhola');
    expect(appendToNotes('first', '   ')).toBe('first');
  });
});
