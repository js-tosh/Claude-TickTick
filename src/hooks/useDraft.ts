import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Local text state for an input that saves itself: shortly after typing stops,
 * on blur (call flush), and when the component unmounts — so closing the task
 * panel with the Android back button or Escape never drops an edit.
 */
export function useDraft(initial: string, commit: (value: string) => unknown, delayMs = 600, opts: { follow?: boolean } = {}) {
  const [value, setValue] = useState(initial);
  const latest = useRef(value);
  latest.current = value;
  const saved = useRef(initial);
  const commitRef = useRef(commit);
  commitRef.current = commit;
  /** The last save, while it is being written. */
  const pending = useRef<Promise<unknown>>(Promise.resolve());

  const flush = useCallback(() => {
    if (latest.current === saved.current) return;
    saved.current = latest.current;
    pending.current = Promise.resolve(commitRef.current(latest.current)).catch(() => undefined);
  }, []);

  /** Save what was typed, and wait until it is written (e.g. before checking for unsaved changes). */
  const settle = useCallback(async () => {
    flush();
    await pending.current;
  }, [flush]);

  /** Replace the draft without saving (e.g. revert an invalid edit). */
  const reset = useCallback((v: string) => {
    saved.current = v;
    latest.current = v;
    setValue(v);
  }, []);

  useEffect(() => {
    if (value === saved.current) return;
    const t = setTimeout(flush, delayMs);
    return () => clearTimeout(t);
  }, [value, flush, delayMs]);

  useEffect(() => () => flush(), [flush]);

  // `follow`: when the saved text changes from elsewhere (text added from handwriting, a
  // cloud sync) and nothing is being typed here, show the new text. Not for fields whose
  // save trims what was typed: a pause after a space would lose the space.
  const follow = !!opts.follow;
  useEffect(() => {
    if (!follow || initial === saved.current || latest.current !== saved.current) return;
    saved.current = initial;
    latest.current = initial;
    setValue(initial);
  }, [initial, follow]);

  return { value, setValue, flush, reset, settle };
}
