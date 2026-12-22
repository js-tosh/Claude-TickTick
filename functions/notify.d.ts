export interface Notice {
  taskId: string;
  listId: string;
  title: string;
  assigneeId: string;
  assignedBy: string;
  assignedAt: number;
}
export const ANNOUNCE_WITHIN_MS: number;
export function assignmentNotice(before: Record<string, unknown> | null, after: Record<string, unknown> | null, now: number): Notice | null;
export function nameOn(list: Record<string, unknown> | null | undefined, uid: string): string;
export function pushMessage(notice: Notice, byName: string): { data: Record<string, string>; android: { priority: 'high'; ttl: number } };
