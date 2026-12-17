import { describe, expect, it } from 'vitest';
import type { Folder, List } from '../db/types';
import { privateListIds, showsOutside } from './privacy';

const list = (p: Partial<List>): List => ({ id: 'l', name: 'L', folderId: null, color: null, sortOrder: 0, isInbox: false, createdAt: 0, updatedAt: 0, ...p });
const folder = (p: Partial<Folder>): Folder => ({ id: 'f', name: 'F', sortOrder: 0, collapsed: false, createdAt: 0, updatedAt: 0, ...p });

describe('which lists stay to themselves', () => {
  it('a list excluded itself, or inside an excluded folder (that this phone has)', () => {
    const folders = [folder({ id: 'secret', excludeFromAll: true }), folder({ id: 'open' })];
    const lists = [
      list({ id: 'a', excludeFromAll: true }),
      list({ id: 'b', folderId: 'secret' }),
      list({ id: 'c', folderId: 'open' }),
      list({ id: 'd', folderId: 'not-here' }),
    ];
    expect([...privateListIds(lists, folders)].sort()).toEqual(['a', 'b']);
  });
  it('a hidden task never shows outside; others only when their list is not private', () => {
    const priv = new Set(['a']);
    expect(showsOutside({ listId: 'x', hidden: true }, priv)).toBe(false);
    expect(showsOutside({ listId: 'a' }, priv)).toBe(false);
    expect(showsOutside({ listId: 'x' }, priv)).toBe(true);
  });
});
