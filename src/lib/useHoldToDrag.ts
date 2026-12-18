import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type SyntheticEvent } from 'react';

/**
 * Hold, then drag: press and hold a row (as for a long press), and without lifting the finger
 * move it to drag the row somewhere else. Rows that can be dropped on carry data-drag-id (and
 * data-drag-kind); while dragging, the row under the finger gets data-drop = "before", "after"
 * or "into" (a folder), which the stylesheet shows as a line or a highlight.
 *
 * Holding without moving is still a long press (`onHold`), e.g. to start selecting.
 */
export interface HoldToDragOptions {
  /** The row was held (before any drag). */
  onHold?: () => void;
  /** The held row started moving. */
  onDragStart?: () => void;
  /** Dropped on `target` (null: nowhere useful). */
  onDrop: (target: HTMLElement | null, place: 'before' | 'after' | 'into') => void;
  /** May this row be dropped into a folder row (lists: yes; folders: no)? */
  canDropInto?: boolean;
}

const HOLD_MS = 450;

/** How many rows are held right now (see blockScrollWhileHeld). */
let held = 0;

/**
 * Lets a held row be dragged instead of scrolling `scroller` (the side panel). The phone
 * decides when a finger touches down whether its moves may stop a scroll, so the listener
 * that stops it has to be there already, not added once the hold completes.
 */
export function blockScrollWhileHeld(scroller: HTMLElement): () => void {
  const onTouchMove = (e: TouchEvent) => {
    if (held > 0 && e.cancelable) e.preventDefault();
  };
  scroller.addEventListener('touchmove', onTouchMove, { passive: false });
  return () => scroller.removeEventListener('touchmove', onTouchMove);
}
const MOVE_TO_DRAG = 8;
const SCROLL_EDGE = 48;

export function useHoldToDrag(opts: HoldToDragOptions) {
  const latest = useRef(opts);
  latest.current = opts;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const source = useRef<HTMLElement | null>(null);
  const armed = useRef(false);
  const dragging = useRef(false);
  const target = useRef<{ el: HTMLElement; place: 'before' | 'after' | 'into' } | null>(null);
  const swallowClick = useRef(false);
  const cleanupRef = useRef<() => void>(() => undefined);

  const clearMark = () => {
    if (target.current) delete target.current.el.dataset.drop;
    target.current = null;
  };

  const finish = (drop: boolean) => {
    cleanupRef.current();
    if (armed.current) held = Math.max(0, held - 1);
    if (dragging.current && drop) latest.current.onDrop(target.current?.el ?? null, target.current?.place ?? 'after');
    if (armed.current) {
      // The click that follows a hold or a drag is not a tap.
      swallowClick.current = true;
      setTimeout(() => (swallowClick.current = false), 400);
    }
    clearMark();
    source.current?.classList.remove('dragging');
    document.body.classList.remove('reordering');
    armed.current = false;
    dragging.current = false;
  };

  const onMove = (e: PointerEvent) => {
    const o = origin.current;
    if (!armed.current || !o) return;
    if (!dragging.current) {
      if (Math.hypot(e.clientX - o.x, e.clientY - o.y) < MOVE_TO_DRAG) return;
      dragging.current = true;
      source.current?.classList.add('dragging');
      document.body.classList.add('reordering');
      latest.current.onDragStart?.();
    }
    // Keep the list moving when the finger nears its top or bottom edge.
    const scroller = source.current?.closest<HTMLElement>('.sidebar-scroll');
    if (scroller) {
      const r = scroller.getBoundingClientRect();
      if (e.clientY < r.top + SCROLL_EDGE) scroller.scrollTop -= 10;
      else if (e.clientY > r.bottom - SCROLL_EDGE) scroller.scrollTop += 10;
    }
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-drag-id]') ?? null;
    if (!el || el === source.current) {
      clearMark();
      return;
    }
    const r = el.getBoundingClientRect();
    const place: 'before' | 'after' | 'into' =
      el.dataset.dragKind === 'folder' && latest.current.canDropInto ? 'into' : e.clientY < r.top + r.height / 2 ? 'before' : 'after';
    if (target.current?.el !== el || target.current.place !== place) {
      clearMark();
      el.dataset.drop = place;
      target.current = { el, place };
    }
  };
  const onUp = () => finish(true);
  const onCancel = () => finish(false);
  // While a row is held, a finger moving must drag it, not scroll the page.
  const onTouchMove = (e: TouchEvent) => {
    if (armed.current && e.cancelable) e.preventDefault();
  };

  const arm = () => {
    timer.current = null;
    armed.current = true;
    held++;
    try {
      navigator.vibrate?.(14);
    } catch {
      /* no haptics */
    }
    latest.current.onHold?.();
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onCancel);
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    cleanupRef.current = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onCancel);
      document.removeEventListener('touchmove', onTouchMove);
      cleanupRef.current = () => undefined;
    };
  };

  const cancelHold = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  useEffect(
    () => () => {
      cancelHold();
      if (armed.current) held = Math.max(0, held - 1);
      armed.current = false;
      cleanupRef.current();
      document.body.classList.remove('reordering');
    },
    [],
  );

  return {
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      cancelHold();
      origin.current = { x: e.clientX, y: e.clientY };
      source.current = (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-drag-id]');
      timer.current = setTimeout(arm, HOLD_MS);
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const o = origin.current;
      // Moving before the hold completes is a scroll, not a hold.
      if (!armed.current && o && timer.current && Math.hypot(e.clientX - o.x, e.clientY - o.y) > 10) cancelHold();
    },
    onPointerUp: () => {
      if (!armed.current) cancelHold();
    },
    onPointerCancel: () => {
      if (!armed.current) cancelHold();
    },
    // Android shows a text menu on long press; this is not that.
    onContextMenu: (e: SyntheticEvent) => e.preventDefault(),
    onClickCapture: (e: SyntheticEvent) => {
      if (swallowClick.current) {
        swallowClick.current = false;
        e.preventDefault();
        e.stopPropagation();
      }
    },
  };
}
