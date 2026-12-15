import type { Location } from '../db/types';
import type { DeviceEvent } from '../lib/deviceCalendar';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type View =
  | { kind: 'inbox' }
  | { kind: 'today' }
  | { kind: 'week' }
  | { kind: 'all' }
  | { kind: 'completed' }
  | { kind: 'wontdo' }
  /** Open tasks assigned to this account (in shared lists). */
  | { kind: 'assigned'; uid: string }
  | { kind: 'list'; listId: string }
  | { kind: 'tag'; tag: string }
  | { kind: 'search'; query: string };

export type Tab = 'tasks' | 'calendar' | 'matrix' | 'focus' | 'habits';

export type SortBy = 'manual' | 'dueDate' | 'priority' | 'title';
export type Theme = 'system' | 'light' | 'dark';
/** Colour palette: the original blue, or Mellow Green. Works with every Theme. */
export type Palette = 'classic' | 'mellow';

export const PALETTES: { id: Palette; label: string; swatch: string[] }[] = [
  { id: 'classic', label: 'Classic', swatch: ['#4772fa', '#ffffff', '#1f2329'] },
  { id: 'mellow', label: 'Mellow Green', swatch: ['#1b5e48', '#cdeb6b', '#f3f6f2'] },
];

const PALETTE_COLOR: Record<Palette, string> = { classic: '#4772fa', mellow: '#1b5e48' };

/** The pages of Settings. */
export type SettingsScreen = 'account' | 'appearance' | 'notifications' | 'calendars' | 'backup' | 'about';

export type Dialog =
  | { kind: 'moveTasks'; ids: string[] }
  | { kind: 'moveLists'; ids: string[] }
  | { kind: 'snooze'; taskId: string }
  | { kind: 'folder'; folderId?: string; location?: Location }
  | { kind: 'list'; listId?: string; folderId?: string | null; location?: Location }
  | { kind: 'tag'; tag: string }
  | { kind: 'settings'; screen?: SettingsScreen }
  | { kind: 'signin' }
  | { kind: 'event'; event: DeviceEvent; dayKey: string }
  | { kind: 'share'; target: 'list' | 'folder'; id: string }
  | { kind: 'attachment'; id: string }
  | { kind: 'ink'; taskId: string; attachmentId?: string; toText?: boolean }
  | { kind: 'confirm'; title: string; message: string; confirmLabel?: string; danger?: boolean; onConfirm: () => void | Promise<void> }
  | null;

/** Several tasks or several lists picked by long press, to delete or move together. */
export interface Selection {
  kind: 'tasks' | 'lists';
  ids: string[];
}

interface UIState {
  selection: Selection | null;
  startSelection: (kind: Selection['kind'], id: string) => void;
  toggleSelected: (id: string) => void;
  clearSelection: () => void;
  tab: Tab;
  setTab: (t: Tab) => void;
  view: View;
  setView: (v: View) => void;
  selectedTaskId: string | null;
  selectTask: (id: string | null) => void;
  /** A task just made with "open the full editor": it opens in the short "new task" form first. */
  newTaskId: string | null;
  /** Open a just-created task in the short form (title, notes, place, due date). */
  openNewTask: (id: string) => void;
  /** "More settings": switch the short form to the full editor. */
  showFullEditor: () => void;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  theme: Theme;
  setTheme: (t: Theme) => void;
  palette: Palette;
  setPalette: (p: Palette) => void;
  sortBy: SortBy;
  setSortBy: (s: SortBy) => void;
  showCompleted: boolean;
  setShowCompleted: (v: boolean) => void;
  dialog: Dialog;
  openDialog: (d: Dialog) => void;
  closeDialog: () => void;
  toast: string | null;
  showToast: (msg: string) => void;
}

const Ctx = createContext<UIState | null>(null);

const LS = {
  theme: 'tt.theme',
  palette: 'tt.palette',
  sortBy: 'tt.sortBy',
  showCompleted: 'tt.showCompleted',
  view: 'tt.view',
};

function readLS<T>(key: string, fallback: T, validate?: (v: unknown) => v is T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw) as unknown;
    if (validate && !validate(parsed)) return fallback;
    return parsed as T;
  } catch {
    return fallback;
  }
}

function writeLS(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode / quota: ignore */
  }
}

const isTheme = (v: unknown): v is Theme => v === 'system' || v === 'light' || v === 'dark';
const isPalette = (v: unknown): v is Palette => v === 'classic' || v === 'mellow';
const isSort = (v: unknown): v is SortBy => v === 'manual' || v === 'dueDate' || v === 'priority' || v === 'title';
const isView = (v: unknown): v is View =>
  !!v && typeof v === 'object' && typeof (v as View).kind === 'string' && (v as View).kind !== 'search';

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  if (theme === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
}

/** Sets the palette on the page and the browser's address-bar colour to match. */
export function applyPalette(palette: Palette) {
  const root = document.documentElement;
  if (palette === 'classic') root.removeAttribute('data-palette');
  else root.setAttribute('data-palette', palette);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', PALETTE_COLOR[palette]);
}

export function UIProvider({ children }: { children: ReactNode }) {
  // The app always opens on the to-do list, the main page.
  const [tab, setTabState] = useState<Tab>('tasks');
  const [view, setViewState] = useState<View>(() => readLS(LS.view, { kind: 'inbox' } as View, isView));
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [newTaskId, setNewTaskId] = useState<string | null>(null);
  const selectTask = useCallback((id: string | null) => {
    setSelectedTaskId(id);
    setNewTaskId(null);
  }, []);
  const openNewTask = useCallback((id: string) => {
    setSelectedTaskId(id);
    setNewTaskId(id);
  }, []);
  const showFullEditor = useCallback(() => setNewTaskId(null), []);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [theme, setThemeState] = useState<Theme>(() => readLS(LS.theme, 'system' as Theme, isTheme));
  const [palette, setPaletteState] = useState<Palette>(() => readLS(LS.palette, 'classic' as Palette, isPalette));
  const [sortBy, setSortByState] = useState<SortBy>(() => readLS(LS.sortBy, 'manual' as SortBy, isSort));
  const [showCompleted, setShowCompletedState] = useState<boolean>(() => readLS(LS.showCompleted, true));
  const [dialog, setDialog] = useState<Dialog>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);

  const startSelection = useCallback((kind: Selection['kind'], id: string) => setSelection({ kind, ids: [id] }), []);
  const clearSelection = useCallback(() => setSelection(null), []);
  const toggleSelected = useCallback(
    (id: string) =>
      setSelection((s) => {
        if (!s) return s;
        const ids = s.ids.includes(id) ? s.ids.filter((x) => x !== id) : [...s.ids, id];
        return ids.length ? { ...s, ids } : null; // un-picking the last one ends selecting
      }),
    [],
  );

  useEffect(() => applyTheme(theme), [theme]);
  useEffect(() => applyPalette(palette), [palette]);

  const setView = useCallback((v: View) => {
    setViewState(v);
    setSelectedTaskId(null);
    setSidebarOpen(false);
    setSelection(null);
    if (v.kind !== 'search') writeLS(LS.view, v);
  }, []);

  const setTab = useCallback((t: Tab) => {
    setTabState(t);
    setSelectedTaskId(null);
    setSidebarOpen(false);
    setSelection(null);
  }, []);

  const closeDialog = useCallback(() => setDialog(null), []);

  const setPalette = useCallback((p: Palette) => {
    setPaletteState(p);
    writeLS(LS.palette, p);
  }, []);

  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    writeLS(LS.theme, t);
  }, []);

  const setSortBy = useCallback((s: SortBy) => {
    setSortByState(s);
    writeLS(LS.sortBy, s);
  }, []);

  const setShowCompleted = useCallback((v: boolean) => {
    setShowCompletedState(v);
    writeLS(LS.showCompleted, v);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const value = useMemo<UIState>(
    () => ({
      selection,
      startSelection,
      toggleSelected,
      clearSelection,
      tab,
      setTab,
      view,
      setView,
      selectedTaskId,
      selectTask,
      newTaskId,
      openNewTask,
      showFullEditor,
      sidebarOpen,
      setSidebarOpen,
      theme,
      setTheme,
      palette,
      setPalette,
      sortBy,
      setSortBy,
      showCompleted,
      setShowCompleted,
      dialog,
      openDialog: setDialog,
      closeDialog,
      toast,
      showToast,
    }),
    [selection, startSelection, toggleSelected, clearSelection, tab, setTab, view, setView, selectedTaskId, selectTask, newTaskId, openNewTask, showFullEditor, sidebarOpen, theme, setTheme, palette, setPalette, sortBy, setSortBy, showCompleted, setShowCompleted, dialog, closeDialog, toast, showToast],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useUI(): UIState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useUI must be used inside UIProvider');
  return v;
}
