import { useEffect } from 'react';

/** Phones: below this width the lists panel is a drawer. */
const DRAWER_MAX_WIDTH = 760;
/** A swipe to open has to start in this left share of the screen. */
const START_ZONE = 0.24;

/**
 * Swipe right from the left side of the screen to open the lists panel, and
 * swipe left to close it. Only horizontal, quick swipes count, so scrolling
 * a list and dragging a slider are not mistaken for it.
 */
export function useSwipeSidebar(enabled: boolean, open: boolean, setOpen: (open: boolean) => void) {
  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number; at: number; mode: 'open' | 'close' } | null = null;

    const onStart = (e: TouchEvent) => {
      start = null;
      if (e.touches.length !== 1 || window.innerWidth > DRAWER_MAX_WIDTH) return;
      const target = e.target as Element | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], dialog, .sheet, .selection-bar')) return;
      const t = e.touches[0];
      if (open) start = { x: t.clientX, y: t.clientY, at: Date.now(), mode: 'close' };
      else if (t.clientX <= window.innerWidth * START_ZONE) start = { x: t.clientX, y: t.clientY, at: Date.now(), mode: 'open' };
    };
    const onEnd = (e: TouchEvent) => {
      const s = start;
      start = null;
      if (!s) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - s.x;
      const dy = t.clientY - s.y;
      const quick = Date.now() - s.at < 700;
      const horizontal = Math.abs(dy) < Math.abs(dx) * 0.6;
      if (s.mode === 'open' && dx > 70 && horizontal && quick) setOpen(true);
      if (s.mode === 'close' && dx < -60 && horizontal && quick) setOpen(false);
    };
    const onCancel = () => {
      start = null;
    };

    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchend', onEnd, { passive: true });
    document.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onCancel);
    };
  }, [enabled, open, setOpen]);
}
