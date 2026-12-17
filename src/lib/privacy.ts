/**
 * Keeping things to their own list.
 *
 *  - A folder or list marked "Exclude from All Items": its tasks show only inside it (and in a
 *    widget set to it), not in All, Today, Next 7 days, Completed, tags, the calendar, the
 *    matrix or other widgets. It applies at once to everything already in it.
 *  - A task or note marked "Hide outside the app": shown only in its own list in the app; no
 *    widget shows it. Its reminders still ring.
 *
 * Search still finds both: searching is a deliberate look.
 */
import type { Folder, List, Task } from '../db/types';
import { shownFolderId } from '../db/types';

/** Lists whose tasks stay inside them: excluded themselves, or in an excluded folder. */
export function privateListIds(lists: List[], folders: Folder[]): Set<string> {
  const foldersHere = new Set(folders.map((f) => f.id));
  const excludedFolders = new Set(folders.filter((f) => f.excludeFromAll).map((f) => f.id));
  const out = new Set<string>();
  for (const l of lists) {
    const f = shownFolderId(l, foldersHere);
    if (l.excludeFromAll || (f && excludedFolders.has(f))) out.add(l.id);
  }
  return out;
}

/** May this task show outside its own list? */
export function showsOutside(t: Pick<Task, 'hidden' | 'listId'>, privateLists: ReadonlySet<string>): boolean {
  return !t.hidden && !privateLists.has(t.listId);
}
