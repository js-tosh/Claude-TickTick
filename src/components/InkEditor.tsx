import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Attachment } from '../db/types';
import { addAttachments, deleteAttachment, updateAttachment } from '../db/attachments';
import { db } from '../db/db';
import { updateTask } from '../db/repo';
import { useAttachment } from '../hooks/useAttachments';
import { useBackHandler } from '../lib/backStack';
import { appendToNotes, canReadHandwriting, INK_LANGUAGES, readHandwriting, type ReadStage } from '../lib/handwriting';
import {
  drawInk,
  drawStroke,
  HIGHLIGHT_COLORS,
  HIGHLIGHT_SIZE,
  INK_COLORS,
  inkPoint,
  newInkDoc,
  PAGE_H,
  PAGE_W,
  PEN_SIZES,
  splitIntoLines,
  touchesStroke,
  type InkDoc,
  type InkStroke,
} from '../lib/ink';
import { updateSettings, useSettings, type InkLanguage } from '../state/settings';
import { useUI } from '../state/ui';
import { CloseIcon, EraserIcon, HighlighterIcon, LinesIcon, PenIcon, RedoIcon, TextIcon, UndoIcon } from './Icons';

type Tool = 'pen' | 'highlighter' | 'eraser';

interface Props {
  taskId: string;
  /** Edit this handwritten page; a new page when missing. */
  attachmentId?: string;
  /** Open straight into "As text". */
  startWithText?: boolean;
}

/** The handwriting page: write with a finger or a stylus, then save it to the task or turn it into text. */
export function InkEditor({ taskId, attachmentId, startWithText }: Props) {
  const existing = useAttachment(attachmentId ?? '');
  if (attachmentId && existing === undefined) return null; // still loading
  const attachment = attachmentId && existing?.ink ? existing : null;
  return (
    <InkPage
      key={attachment?.id ?? 'new'}
      taskId={taskId}
      attachment={attachment}
      initial={attachment?.ink ?? newInkDoc()}
      startWithText={!!startWithText && !!attachment}
    />
  );
}

interface Reader {
  lang: InkLanguage;
  stage: ReadStage | 'done' | 'error';
  text: string;
  error?: string;
}

/** A name for a new page: "Handwriting 2026-12-14 16.40.png". */
export function inkFileName(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `Handwriting ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.png`;
}

async function renderPng(doc: InkDoc): Promise<ArrayBuffer> {
  const canvas = document.createElement('canvas');
  canvas.width = doc.width;
  canvas.height = doc.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  drawInk(ctx, doc, 1);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('No picture');
  return blob.arrayBuffer();
}

const ERASER_RADIUS = 14;

function InkPage({ taskId, attachment, initial, startWithText }: { taskId: string; attachment: Attachment | null; initial: InkDoc; startWithText: boolean }) {
  const { closeDialog, showToast } = useUI();
  const { inkLanguage } = useSettings();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const scaleRef = useRef(1);
  const dprRef = useRef(1);
  const rafRef = useRef(0);

  const [strokes, setStrokesState] = useState<InkStroke[]>(initial.strokes);
  const strokesRef = useRef(strokes);
  const setStrokes = (next: InkStroke[]) => {
    strokesRef.current = next;
    setStrokesState(next);
  };
  const [lined, setLined] = useState(initial.lined);
  const [undo, setUndo] = useState<InkStroke[][]>([]);
  const [redo, setRedo] = useState<InkStroke[][]>([]);
  const [tool, setTool] = useState<Tool>('pen');
  const [penColor, setPenColor] = useState(INK_COLORS[0].color);
  const [hlColor, setHlColor] = useState(HIGHLIGHT_COLORS[0].color);
  const [penSize, setPenSize] = useState(PEN_SIZES[1].size);
  // Once a stylus is used, fingers stop drawing, so a hand can rest on the screen.
  const [penSeen, setPenSeen] = useState(false);
  const [fingers, setFingers] = useState(true);
  const fingersRef = useRef(fingers);
  fingersRef.current = fingers;
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [reader, setReader] = useState<Reader | null>(null);
  const [keepPage, setKeepPage] = useState(true);
  // Shown on the page: a toast would be hidden behind this full-screen window.
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const readRun = useRef(0);

  // Times keep counting from the page's last stroke, so strokes stay in writing order for the recognizer.
  const t0 = useRef(0);
  if (!t0.current) {
    let last = 0;
    for (const s of initial.strokes) if (s.points.length) last = Math.max(last, s.points[s.points.length - 1]);
    t0.current = performance.now() - last - 1000;
  }
  const current = useRef<{ stroke: InkStroke; pointerId: number } | null>(null);
  const erasing = useRef<{ pointerId: number; before: InkStroke[]; changed: boolean } | null>(null);

  const doc = (): InkDoc => ({ v: 1, width: PAGE_W, height: PAGE_H, lined, strokes: strokesRef.current });

  // ---- Drawing on screen ------------------------------------------------------------------

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const base = baseRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !base) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(base, 0, 0);
    if (current.current) drawStroke(ctx, current.current.stroke, scaleRef.current * dprRef.current);
  }, []);

  const requestPaint = useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      paint();
    });
  }, [paint]);

  /** Everything already written, drawn once; strokes being written are drawn over it. */
  const rebuild = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const base = baseRef.current ?? document.createElement('canvas');
    baseRef.current = base;
    base.width = canvas.width;
    base.height = canvas.height;
    const ctx = base.getContext('2d');
    if (!ctx) return;
    drawInk(ctx, { v: 1, width: PAGE_W, height: PAGE_H, lined, strokes: strokesRef.current }, scaleRef.current * dprRef.current);
    paint();
  }, [lined, paint]);

  const layout = useCallback(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;
    const scale = Math.max(0.1, Math.min((stage.clientWidth - 16) / PAGE_W, (stage.clientHeight - 16) / PAGE_H));
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    scaleRef.current = scale;
    dprRef.current = dpr;
    const w = Math.round(PAGE_W * scale);
    const h = Math.round(PAGE_H * scale);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    rebuild();
  }, [rebuild]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    layout();
    const ro = new ResizeObserver(() => layout());
    ro.observe(stage);
    return () => ro.disconnect();
  }, [layout]);

  // A pen stroke just finished only needs drawing on top; anything else (erasing, undo, a
  // highlighter, which goes under the ink) redraws the page.
  const appended = useRef<InkStroke | null>(null);
  useEffect(() => {
    const s = appended.current;
    appended.current = null;
    const ctx = baseRef.current?.getContext('2d');
    if (s?.tool === 'pen' && ctx) {
      drawStroke(ctx, s, scaleRef.current * dprRef.current);
      paint();
      return;
    }
    rebuild();
  }, [strokes, rebuild, paint]);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  // ---- Pen and eraser -----------------------------------------------------------------------

  const toPage = (e: PointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / scaleRef.current, y: (e.clientY - rect.top) / scaleRef.current };
  };
  const pressureOf = (e: PointerEvent) => (e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5);

  const eraseAt = (x: number, y: number) => {
    const list = strokesRef.current;
    const keep = list.filter((s) => !touchesStroke(s, x, y, ERASER_RADIUS));
    if (keep.length !== list.length && erasing.current) {
      erasing.current.changed = true;
      setStrokes(keep);
    }
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const ne = e.nativeEvent;
    if (ne.pointerType === 'pen' && !penSeen) {
      setPenSeen(true);
      setFingers(false);
      fingersRef.current = false;
    }
    if (ne.pointerType === 'touch' && !fingersRef.current) return;
    if (ne.pointerType === 'mouse' && ne.button !== 0) return;
    if (current.current || erasing.current) return; // one pen at a time
    e.preventDefault();
    try {
      // Keep getting the pen's moves even if it slides off the page.
      e.currentTarget.setPointerCapture(ne.pointerId);
    } catch {
      /* the pointer is already gone; draw what arrives */
    }
    const { x, y } = toPage(ne);
    // A stylus's eraser end (or eraser button) erases whatever tool is picked.
    if (tool === 'eraser' || (ne.pointerType === 'pen' && (ne.buttons & 32) !== 0)) {
      erasing.current = { pointerId: ne.pointerId, before: strokesRef.current, changed: false };
      eraseAt(x, y);
      return;
    }
    const highlighter = tool === 'highlighter';
    current.current = {
      pointerId: ne.pointerId,
      stroke: {
        tool: highlighter ? 'highlighter' : 'pen',
        color: highlighter ? hlColor : penColor,
        size: highlighter ? HIGHLIGHT_SIZE : penSize,
        points: inkPoint(x, y, pressureOf(ne), performance.now() - t0.current),
      },
    };
    requestPaint();
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const ne = e.nativeEvent;
    const events = typeof ne.getCoalescedEvents === 'function' && ne.getCoalescedEvents().length ? ne.getCoalescedEvents() : [ne];
    if (erasing.current?.pointerId === ne.pointerId) {
      for (const ev of events) {
        const { x, y } = toPage(ev);
        eraseAt(x, y);
      }
      return;
    }
    const cur = current.current;
    if (!cur || cur.pointerId !== ne.pointerId) return;
    const pts = cur.stroke.points;
    for (const ev of events) {
      const { x, y } = toPage(ev);
      const lx = pts[pts.length - 4];
      const ly = pts[pts.length - 3];
      if (Math.hypot(x - lx, y - ly) < 0.8) continue;
      pts.push(...inkPoint(x, y, pressureOf(ev), performance.now() - t0.current));
    }
    requestPaint();
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const id = e.nativeEvent.pointerId;
    if (erasing.current?.pointerId === id) {
      const { before, changed } = erasing.current;
      erasing.current = null;
      if (changed) {
        setUndo((u) => [...u.slice(-99), before]);
        setRedo([]);
        setDirty(true);
      }
      return;
    }
    const cur = current.current;
    if (!cur || cur.pointerId !== id) return;
    current.current = null;
    setUndo((u) => [...u.slice(-99), strokesRef.current]);
    setRedo([]);
    appended.current = cur.stroke;
    setStrokes([...strokesRef.current, cur.stroke]);
    setDirty(true);
  };

  const undoLast = () => {
    if (!undo.length) return;
    setRedo((r) => [...r, strokesRef.current]);
    setStrokes(undo[undo.length - 1]);
    setUndo(undo.slice(0, -1));
    setDirty(true);
  };
  const redoLast = () => {
    if (!redo.length) return;
    setUndo((u) => [...u, strokesRef.current]);
    setStrokes(redo[redo.length - 1]);
    setRedo(redo.slice(0, -1));
    setDirty(true);
  };
  const clearPage = () => {
    if (!strokesRef.current.length) return;
    setUndo((u) => [...u.slice(-99), strokesRef.current]);
    setRedo([]);
    setStrokes([]);
    setDirty(true);
  };

  // ---- Saving and leaving ---------------------------------------------------------------------

  /** Save the page to the task (or remove it if it was emptied). */
  const savePage = async () => {
    const d = doc();
    if (!d.strokes.length) {
      if (attachment) await deleteAttachment(attachment.id);
      return;
    }
    const data = await renderPng(d);
    if (attachment) await updateAttachment(attachment.id, { data, width: d.width, height: d.height, ink: d });
    else await addAttachments(taskId, [{ name: inkFileName(new Date()), type: 'image/png', data, width: d.width, height: d.height, ink: d }]);
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      if (dirty || !attachment) await savePage();
      closeDialog();
    } catch {
      setSaving(false);
      setProblem("Couldn't save the page. Try again.");
    }
  };

  const requestLeave = () => {
    if (reader) setReader(null);
    else if (confirmLeave) setConfirmLeave(false);
    else if (dirty && strokesRef.current.length) setConfirmLeave(true);
    else closeDialog();
  };
  useBackHandler(true, requestLeave);
  const leaveRef = useRef(requestLeave);
  leaveRef.current = requestLeave;

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (!el.open) el.showModal();
    const onCancel = (e: Event) => {
      e.preventDefault();
      leaveRef.current();
    };
    el.addEventListener('cancel', onCancel);
    return () => el.removeEventListener('cancel', onCancel);
  }, []);

  // ---- As text ----------------------------------------------------------------------------------

  const readText = async (lang: InkLanguage) => {
    const run = ++readRun.current;
    if (lang !== inkLanguage) updateSettings({ inkLanguage: lang });
    const d = doc();
    if (!splitIntoLines(d).length) {
      setReader({ lang, stage: 'error', text: '', error: 'Write something first.' });
      return;
    }
    setReader({ lang, stage: 'checking', text: '' });
    try {
      const text = await readHandwriting(d, lang, (stage) => {
        if (run === readRun.current) setReader((r) => r && { ...r, stage });
      });
      if (run === readRun.current) setReader((r) => r && { ...r, stage: 'done', text });
    } catch (e) {
      if (run === readRun.current) setReader((r) => r && { ...r, stage: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  };

  useEffect(() => {
    if (startWithText) void readText(inkLanguage);
    // Only when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addToNotes = async () => {
    if (!reader?.text.trim() || saving) return;
    setSaving(true);
    try {
      const task = await db.tasks.get(taskId);
      if (task) await updateTask(taskId, { notes: appendToNotes(task.notes, reader.text) });
      if (keepPage) {
        if (dirty || !attachment) await savePage();
      } else if (attachment) {
        await deleteAttachment(attachment.id);
      }
      showToast(keepPage ? 'Added to the notes' : 'Added to the notes; the handwritten page was not kept');
      closeDialog();
    } catch {
      setSaving(false);
      setProblem("Couldn't add it to the notes. Try again.");
    }
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(reader?.text ?? '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setProblem("Couldn't copy. Select the text and copy it instead.");
    }
  };

  const langName = INK_LANGUAGES.find((l) => l.id === reader?.lang)?.name ?? '';
  const busy = reader && (reader.stage === 'checking' || reader.stage === 'downloading' || reader.stage === 'reading');

  return (
    <dialog ref={dialogRef} className="ink-dialog" aria-label="Handwriting">
      <div className="ink-editor">
        <header className="ink-header">
          <button type="button" className="icon-btn" onClick={requestLeave} aria-label="Close">
            <CloseIcon />
          </button>
          <h2>Handwriting</h2>
          {canReadHandwriting && (
            <button type="button" className="btn ink-text-btn" onClick={() => void readText(inkLanguage)} disabled={!strokes.length || saving}>
              <TextIcon size={16} /> To text
            </button>
          )}
          <button type="button" className="btn primary" onClick={() => void save()} disabled={saving || (!attachment && !strokes.length)}>
            Save
          </button>
        </header>

        <div className="ink-toolbar" role="toolbar" aria-label="Tools">
          <div className="segmented small ink-tools" role="radiogroup" aria-label="Tool">
            {(
              [
                ['pen', 'Pen', <PenIcon key="p" size={16} />],
                ['highlighter', 'Highlighter', <HighlighterIcon key="h" size={16} />],
                ['eraser', 'Eraser', <EraserIcon key="e" size={16} />],
              ] as const
            ).map(([id, label, icon]) => (
              <button key={id} type="button" role="radio" aria-checked={tool === id} className={tool === id ? 'on' : ''} onClick={() => setTool(id)} aria-label={label} title={label}>
                {icon}
              </button>
            ))}
          </div>
          <span className="ink-spacer" />
          <button type="button" className="icon-btn" onClick={undoLast} disabled={!undo.length} aria-label="Undo" title="Undo">
            <UndoIcon />
          </button>
          <button type="button" className="icon-btn" onClick={redoLast} disabled={!redo.length} aria-label="Redo" title="Redo">
            <RedoIcon />
          </button>
          <button
            type="button"
            className={`icon-btn${lined ? ' on' : ''}`}
            onClick={() => {
              setLined(!lined);
              setDirty(true);
            }}
            aria-pressed={lined}
            aria-label="Lined paper"
            title="Lined paper"
          >
            <LinesIcon />
          </button>
        </div>

        <div className="ink-toolbar ink-options">
          {tool === 'eraser' ? (
            <>
              <span className="muted small">Touch a line to erase it.</span>
              <span className="ink-spacer" />
              <button type="button" className="chip" onClick={clearPage} disabled={!strokes.length}>
                Clear page
              </button>
            </>
          ) : (
            <>
              {(tool === 'pen' ? INK_COLORS : HIGHLIGHT_COLORS).map((c) => {
                const on = (tool === 'pen' ? penColor : hlColor) === c.color;
                return (
                  <button
                    key={c.color}
                    type="button"
                    className={`ink-swatch${on ? ' on' : ''}${tool === 'highlighter' ? ' hl' : ''}`}
                    style={{ background: c.color }}
                    onClick={() => (tool === 'pen' ? setPenColor(c.color) : setHlColor(c.color))}
                    aria-label={c.label}
                    aria-pressed={on}
                  />
                );
              })}
              {tool === 'pen' && (
                <>
                  <span className="ink-divider" />
                  {PEN_SIZES.map((s) => (
                    <button
                      key={s.size}
                      type="button"
                      className={`ink-size${penSize === s.size ? ' on' : ''}`}
                      onClick={() => setPenSize(s.size)}
                      aria-label={s.label}
                      aria-pressed={penSize === s.size}
                    >
                      <span style={{ width: s.size + 3, height: s.size + 3, background: penColor }} />
                    </button>
                  ))}
                </>
              )}
              <span className="ink-spacer" />
              {penSeen && (
                <button type="button" className={`chip${fingers ? ' on' : ''}`} onClick={() => setFingers(!fingers)} aria-pressed={fingers}>
                  Fingers draw
                </button>
              )}
            </>
          )}
        </div>

        <div className="ink-stage" ref={stageRef}>
          <canvas
            ref={canvasRef}
            className={`ink-canvas${tool === 'eraser' ? ' erasing' : ''}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onContextMenu={(e) => e.preventDefault()}
            aria-label="Writing page"
          />
        </div>

        {problem && (
          <div className="ink-bar" role="alert">
            <span>{problem}</span>
            <button type="button" className="btn" onClick={() => setProblem(null)}>
              OK
            </button>
          </div>
        )}

        {confirmLeave && (
          <div className="ink-bar" role="alertdialog" aria-label="Discard changes?">
            <span>{attachment ? 'Discard your changes to this page?' : 'Discard this page?'}</span>
            <button type="button" className="btn" onClick={() => setConfirmLeave(false)}>
              Keep writing
            </button>
            <button type="button" className="btn danger" onClick={closeDialog}>
              Discard
            </button>
          </div>
        )}

        {reader && (
          <div className="ink-reader" role="dialog" aria-label="Handwriting as text">
            <div className="ink-reader-top">
              <h3>As text</h3>
              <div className="segmented small" role="radiogroup" aria-label="Language of the writing">
                {INK_LANGUAGES.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    role="radio"
                    aria-checked={reader.lang === l.id}
                    className={reader.lang === l.id ? 'on' : ''}
                    onClick={() => reader.lang !== l.id && void readText(l.id)}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>
            {busy && (
              <p className="ink-reader-status">
                <span className="spinner" aria-hidden="true" />
                {reader.stage === 'downloading'
                  ? `Downloading the ${langName} handwriting pack (about 20 MB, only the first time)…`
                  : 'Reading your handwriting…'}
              </p>
            )}
            {reader.stage === 'error' && <p className="ink-reader-error">{reader.error}</p>}
            {reader.stage === 'done' &&
              (reader.text ? (
                <>
                  <textarea
                    className="ink-reader-text"
                    value={reader.text}
                    onChange={(e) => setReader({ ...reader, text: e.target.value })}
                    aria-label="Recognized text (you can correct it)"
                    rows={Math.min(8, Math.max(3, reader.text.split('\n').length + 1))}
                  />
                  <label className="check-line">
                    <input type="checkbox" checked={keepPage} onChange={(e) => setKeepPage(e.target.checked)} />
                    <span>Also keep the handwritten page</span>
                  </label>
                </>
              ) : (
                <p className="muted">No words found. Try writing a little bigger, or pick the other language.</p>
              ))}
            <div className="btn-row ink-reader-buttons">
              <button type="button" className="btn" onClick={() => setReader(null)}>
                Back to the page
              </button>
              {reader.stage === 'error' && reader.error !== 'Write something first.' && (
                <button type="button" className="btn" onClick={() => void readText(reader.lang)}>
                  Try again
                </button>
              )}
              {reader.stage === 'done' && reader.text && (
                <>
                  <button type="button" className="btn" onClick={() => void copyText()}>
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <button type="button" className="btn primary" onClick={() => void addToNotes()} disabled={saving}>
                    Add to notes
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
