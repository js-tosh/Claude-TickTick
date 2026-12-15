/**
 * The cloud account signed in on this device (set by src/cloud). New tasks record it as their
 * creator, and every change records it as the last editor ("Edited by").
 */
let currentAccount: string | null = null;

export function setCurrentAccount(uid: string | null): void {
  currentAccount = uid;
}

export function getCurrentAccount(): string | null {
  return currentAccount;
}

/** The fields every change to a task carries: when, and who (when someone is signed in). */
export function editStamp(at = Date.now()): { updatedAt: number; updatedBy?: string } {
  return currentAccount ? { updatedAt: at, updatedBy: currentAccount } : { updatedAt: at };
}
