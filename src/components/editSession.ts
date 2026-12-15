import { createContext, useContext, useEffect } from 'react';

/** Text boxes in the task editor that save on their own: each gives a way to save now and wait for it. */
export type Settle = () => unknown;
export const SettleContext = createContext<Set<Settle> | null>(null);

/** Inside the task editor, have `settle` run before it checks for unsaved changes. */
export function useSettleOnLeave(settle: Settle): void {
  const set = useContext(SettleContext);
  useEffect(() => {
    if (!set) return;
    set.add(settle);
    return () => {
      set.delete(settle);
    };
  }, [set, settle]);
}
