import { useRef, type PointerEvent as ReactPointerEvent, type SyntheticEvent } from 'react';

/**
 * Press and hold (about half a second) without moving. Spread the result on
 * the element. The click that follows a long press is swallowed, so holding a
 * row does not also open it. A tiny buzz tells the finger it registered.
 */
export function useLongPress(onLongPress: () => void, ms = 450) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const latest = useRef(onLongPress);
  latest.current = onLongPress;

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    origin.current = null;
  };

  return {
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      fired.current = false;
      origin.current = { x: e.clientX, y: e.clientY };
      cancel();
      origin.current = { x: e.clientX, y: e.clientY };
      timer.current = setTimeout(() => {
        fired.current = true;
        timer.current = null;
        try {
          navigator.vibrate?.(14);
        } catch {
          /* no haptics */
        }
        latest.current();
      }, ms);
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const o = origin.current;
      if (o && Math.hypot(e.clientX - o.x, e.clientY - o.y) > 10) cancel(); // it is a scroll, not a hold
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    // Android shows a text menu on long press; this is not that.
    onContextMenu: (e: SyntheticEvent) => e.preventDefault(),
    onClickCapture: (e: SyntheticEvent) => {
      if (!fired.current) return;
      fired.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
  };
}
