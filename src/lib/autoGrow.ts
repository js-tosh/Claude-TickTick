/**
 * Grow a textarea to fit its text, without the page jumping.
 *
 * Measuring needs the box at its natural size for a moment ("height: auto"). While it is
 * that small, the scrolling page around it gets shorter, and the browser pulls the page
 * back up; when the box grows again the page stays up there, so the line being typed
 * slides under the keyboard. So: put the page back where it was, then make sure the
 * caret is in view.
 */
export function autoGrow(el: HTMLTextAreaElement, minHeight = 0): void {
  const scroller = scrollParent(el);
  const top = scroller.scrollTop;
  el.style.height = 'auto';
  el.style.height = `${Math.max(el.scrollHeight, minHeight)}px`;
  scroller.scrollTop = top;
  if (document.activeElement === el) keepCaretInView(el, scroller);
}

/** Room left below the caret (the footer, a finger's height). */
const MARGIN = 48;

function keepCaretInView(el: HTMLTextAreaElement, scroller: HTMLElement): void {
  const caret = caretTop(el);
  if (caret === null) return;
  const line = parseFloat(getComputedStyle(el).lineHeight) || 22;
  const box = el.getBoundingClientRect();
  const view = scroller === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect();
  const y = box.top + caret - el.scrollTop;
  if (y + line + MARGIN > view.bottom) scroller.scrollTop += y + line + MARGIN - view.bottom;
  else if (y < view.top + 8) scroller.scrollTop -= view.top + 8 - y;
}

/** The caret's distance from the top of the textarea's text, measured on an invisible copy. */
function caretTop(el: HTMLTextAreaElement): number | null {
  const at = el.selectionEnd;
  if (at === null || at === undefined) return null;
  const s = getComputedStyle(el);
  const copy = document.createElement('div');
  for (const p of ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingLeft', 'paddingRight', 'borderTopWidth', 'borderLeftWidth', 'borderRightWidth', 'boxSizing', 'tabSize'] as const) {
    copy.style[p] = s[p];
  }
  copy.style.position = 'absolute';
  copy.style.visibility = 'hidden';
  copy.style.whiteSpace = 'pre-wrap';
  copy.style.overflowWrap = 'break-word';
  copy.style.width = `${el.clientWidth + parseFloat(s.borderLeftWidth) + parseFloat(s.borderRightWidth)}px`;
  copy.textContent = el.value.slice(0, at);
  const mark = document.createElement('span');
  mark.textContent = '\u200b';
  copy.appendChild(mark);
  document.body.appendChild(copy);
  const top = mark.offsetTop;
  copy.remove();
  return top;
}

function scrollParent(el: HTMLElement): HTMLElement {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if (o === 'auto' || o === 'scroll') return p; // even if it does not scroll yet: it may once the box grows
  }
  return (document.scrollingElement as HTMLElement) ?? document.documentElement;
}
