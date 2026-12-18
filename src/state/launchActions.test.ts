import { describe, expect, it } from 'vitest';
import { viewFromKey } from './launchActions';

describe("a widget's view key opens that view", () => {
  it('maps lists, folders and the built-in views', () => {
    expect(viewFromKey('list:l1')).toEqual({ kind: 'list', listId: 'l1' });
    expect(viewFromKey('folder:f1')).toEqual({ kind: 'folder', folderId: 'f1' });
    expect(viewFromKey('today')).toEqual({ kind: 'today' });
    expect(viewFromKey('week')).toEqual({ kind: 'week' });
    expect(viewFromKey('all')).toEqual({ kind: 'all' });
    expect(viewFromKey('inbox')).toEqual({ kind: 'inbox' });
    expect(viewFromKey(undefined)).toEqual({ kind: 'inbox' });
    expect(viewFromKey('nonsense')).toEqual({ kind: 'inbox' });
  });
});
