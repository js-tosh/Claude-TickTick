import { describe, expect, it } from 'vitest';
import { clampOpacity } from './settings';

describe('widget opacity setting', () => {
  it('stays between 0 and 100 in steps of 5', () => {
    expect(clampOpacity(37)).toBe(35);
    expect(clampOpacity(-10)).toBe(0);
    expect(clampOpacity(140)).toBe(100);
    expect(clampOpacity('50')).toBe(100);
    expect(clampOpacity(undefined)).toBe(100);
    expect(clampOpacity(Number.NaN)).toBe(100);
  });
});
