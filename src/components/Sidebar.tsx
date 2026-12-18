import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { locationOf, placeOf, sharedWith, shownFolderId, type Folder, type List, type Place } from '../db/types';
import type { Counts, TagInfo } from '../hooks/useData';
import { useUI, type View } from '../state/ui';
import { deleteFolder, deleteList, moveLists, placeAmong, reorderFolders, reorderLists, setExcludeFromAll, updateFolder } from '../db/repo';
import { useBackHandler } from '../lib/backStack';
import { blockScrollWhileHeld, useHoldToDrag } from '../lib/useHoldToDrag';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import {
  AllIcon,
  ChevronIcon,
  CheckIcon,
  CloseIcon,
  DoneIcon,
  FolderIcon,
  InboxIcon,
  ListIcon,
  MoreIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  TagIcon,
  CalendarIcon,
  TodayIcon,
  WeekIcon,
  WontDoIcon,
  UserIcon,
  EyeOffIcon,
} from './Icons';
import { Menu } from './Menu';
import { useAuth, useSyncStatus } from '../cloud';
import { InvitationsCard, VerifyNotice } from './InvitationsCard';
import { isNative } from '../lib/platform';

interface Props {
  folders: Folder[];
  lists: List[];
  tags: TagInfo[];
  counts: Counts;
}

function sameView(a: View, b: View): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'list' && b.kind === 'list') return a.listId === b.listId;
  if (a.kind === 'tag' && b.kind === 'tag') return a.tag === b.tag;
  if (a.kind === 'folder' && b.kind === 'folder') return a.folderId === b.folderId;
  return true;
}

function NavItem({ v, icon, label, count }: { v: View; icon: ReactNode; label: string; count?: number }) {
  const { view, setView } = useUI();
  const active = sameView(view, v);
  return (
    <button type="button" className={`nav-item${active ? ' active' : ''}`} onClick={() => setView(v)} aria-current={active ? 'page' : undefined}>
      <span className="nav-icon smart">{icon}</span>
      <span className="nav-label">{label}</span>
      {count !== undefined && count > 0 && <span className="nav-count">{count}</span>}
    </button>
  );
}

/** Drops in the side panel: a list or folder dragged onto another row (see LocationSection). */
type DropHandler = (kind: 'list' | 'folder', id: string, target: HTMLElement | null, place: 'before' | 'after' | 'into') => void;
const DropContext = createContext<DropHandler>(() => undefined);

function ListRow({ list, nested, folderId = null, count, onDelete }: { list: List; nested?: boolean; folderId?: string | null; count: number; onDelete: (l: List) => void }) {
  const { view, setView, openDialog, selection, startSelection, toggleSelected, clearSelection } = useUI();
  const active = sameView(view, { kind: 'list', listId: list.id });
  const selecting = selection?.kind === 'lists';
  const picked = selecting && selection.ids.includes(list.id);
  const onDrop = useContext(DropContext);
  // Hold to select it (and others); hold and drag to move it.
  const press = useHoldToDrag({
    onHold: () => startSelection('lists', list.id),
    onDragStart: clearSelection,
    onDrop: (target, place) => onDrop('list', list.id, target, place),
    canDropInto: true,
  });
  return (
    <div
      className={`nav-row${nested ? ' nested' : ''}${picked ? ' picked' : ''}`}
      data-drag-id={list.id}
      data-drag-kind="list"
      data-drag-place={placeOf(list)}
      data-drag-folder={folderId ?? ''}
    >
      <button
        type="button"
        className={`nav-item${active && !selecting ? ' active' : ''}`}
        onClick={() => (selecting ? toggleSelected(list.id) : setView({ kind: 'list', listId: list.id }))}
        aria-pressed={selecting ? picked : undefined}
        {...press}
      >
        <span className="nav-icon">
          {selecting ? (
            <span className={`sel-check${picked ? ' on' : ''}`} aria-hidden="true">
              {picked && <CheckIcon size={14} />}
            </span>
          ) : list.color ? (
            <span className="list-dot" style={{ background: list.color }} />
          ) : (
            <ListIcon />
          )}
        </span>
        <span className="nav-label">
          {list.name}
          <SharedBadge item={list} />
          {list.excludeFromAll && <ExcludedMark />}
        </span>
        {count > 0 && <span className="nav-count">{count}</span>}
      </button>
      <Menu
        label={`Options for ${list.name}`}
        trigger={<MoreIcon size={16} />}
        className="row-menu"
        items={
          locationOf(list) === 'shared'
            ? [
                { label: 'Sharing…', onSelect: () => openDialog({ kind: 'share', target: 'list', id: list.id }) },
                { label: 'Move to folder…', onSelect: () => openDialog({ kind: 'moveLists', ids: [list.id] }) },
                excludeItem('list', list),
                { label: 'Leave list', danger: true, onSelect: () => onDelete(list) },
              ]
            : [
                { label: 'Share…', onSelect: () => openDialog({ kind: 'share', target: 'list', id: list.id }) },
                { label: 'Edit list', onSelect: () => openDialog({ kind: 'list', listId: list.id }) },
                excludeItem('list', list),
                { label: 'Delete list', danger: true, onSelect: () => onDelete(list) },
              ]
        }
      />
    </div>
  );
}

export function Sidebar({ folders, lists, tags, counts }: Props) {
  const { view, setView, openDialog, sidebarOpen, setSidebarOpen } = useUI();
  const [query, setQuery] = useState(view.kind === 'search' ? view.query : '');
  const lastNonSearch = useRef<View>(view.kind === 'search' ? { kind: 'inbox' } : view);

  useBackHandler(sidebarOpen, () => setSidebarOpen(false));
  // A held folder or list drags; the panel must not scroll under it.
  const scrollRef = useRef<HTMLElement>(null);
  useEffect(() => (scrollRef.current ? blockScrollWhileHeld(scrollRef.current) : undefined), []);

  useEffect(() => {
    if (view.kind !== 'search') {
      lastNonSearch.current = view;
      setQuery('');
    }
  }, [view]);

  const onSearch = (q: string) => {
    setQuery(q);
    if (q.trim()) setView({ kind: 'search', query: q });
    else setView(lastNonSearch.current);
  };

  const listsByFolder = groupByFolder(lists);

  const confirmDeleteList = (l: List) => {
    const n = counts.perList.get(l.id) ?? 0;
    if (locationOf(l) === 'shared') {
      openDialog({
        kind: 'confirm',
        title: `Leave "${l.name}"?`,
        message: `It will be removed from this phone. ${l.ownerName ?? 'The owner'}'s list is not changed, and they can invite you again.`,
        confirmLabel: 'Leave list',
        danger: true,
        onConfirm: () => deleteList(l.id),
      });
      return;
    }
    const others = Object.keys(l.people ?? {}).length;
    openDialog({
      kind: 'confirm',
      title: `Delete "${l.name}"?`,
      message: `The list and ${n === 1 ? 'the 1 open task' : `all ${n} open tasks`} in it will be deleted. This cannot be undone.${others ? ` It is shared with ${others === 1 ? '1 person' : `${others} people`}, who will lose it too.` : ''}`,
      confirmLabel: 'Delete list',
      danger: true,
      onConfirm: async () => {
        await deleteList(l.id);
        if (view.kind === 'list' && view.listId === l.id) setView({ kind: 'inbox' });
      },
    });
  };

  const confirmDeleteFolder = (f: Folder) => {
    if (locationOf(f) === 'shared') {
      openDialog({
        kind: 'confirm',
        title: `Leave "${f.name}"?`,
        message: `The folder and its lists will be removed from this phone. ${f.ownerName ?? 'The owner'}'s folder is not changed, and they can invite you again.`,
        confirmLabel: 'Leave folder',
        danger: true,
        onConfirm: async () => {
          for (const l of lists.filter((x) => x.folderId === f.id)) await deleteList(l.id);
          await deleteFolder(f.id, false);
        },
      });
      return;
    }
    const inside = listsByFolder.get(f.id) ?? [];
    openDialog({
      kind: 'confirm',
      title: `Delete folder "${f.name}"?`,
      message: inside.length
        ? `The ${inside.length} list${inside.length === 1 ? '' : 's'} inside will be moved out of the folder. No tasks are deleted.`
        : 'This folder is empty.',
      confirmLabel: 'Delete folder',
      danger: true,
      onConfirm: () => deleteFolder(f.id, false),
    });
  };

  return (
    <>
      {sidebarOpen && <div className="scrim" onClick={() => setSidebarOpen(false)} aria-hidden="true" />}
      <aside className={`sidebar${sidebarOpen ? ' open' : ''}`} aria-label="Lists">
        <div className="sidebar-top">
          <label className="search">
            <SearchIcon size={16} />
            <input type="search" placeholder="Search tasks" value={query} onChange={(e) => onSearch(e.target.value)} aria-label="Search tasks" />
          </label>
          <button type="button" className="icon-btn sidebar-close" onClick={() => setSidebarOpen(false)} aria-label="Close menu">
            <CloseIcon />
          </button>
        </div>

        <nav className="sidebar-scroll" ref={scrollRef}>
          <InvitationsCard />
          {isNative && (
            <div className="nav-group">
              <button
                type="button"
                className="nav-item"
                onClick={() => {
                  setSidebarOpen(false);
                  openDialog({ kind: 'settings', screen: 'calendars' });
                }}
              >
                <span className="nav-icon nav-icon-accent">
                  <CalendarIcon />
                </span>
                <span className="nav-label">Subscribed calendars</span>
                <ChevronIcon size={14} />
              </button>
            </div>
          )}
          <div className="nav-group">
            <NavItem v={{ kind: 'inbox' }} icon={<InboxIcon />} label="Inbox" count={counts.inbox} />
            <NavItem v={{ kind: 'today' }} icon={<TodayIcon />} label="Today" count={counts.today} />
            <NavItem v={{ kind: 'week' }} icon={<WeekIcon />} label="Next 7 Days" count={counts.week} />
            <NavItem v={{ kind: 'all' }} icon={<AllIcon />} label="All" count={counts.all} />
            <NavItem v={{ kind: 'completed' }} icon={<DoneIcon />} label="Completed" />
            <NavItem v={{ kind: 'wontdo' }} icon={<WontDoIcon />} label="Won't Do" />
            <AssignedToMe lists={lists} />
          </div>

          <LocationSection
            place="local"
            title="Local"
            subtitle="On this phone"
            folders={folders}
            lists={lists}
            counts={counts}
            onDeleteList={confirmDeleteList}
            onDeleteFolder={confirmDeleteFolder}
          />
          <LocationSection
            place="cloud"
            title="Cloud"
            subtitle="Your account, and lists shared with you"
            folders={folders}
            lists={lists}
            counts={counts}
            onDeleteList={confirmDeleteList}
            onDeleteFolder={confirmDeleteFolder}
          />

          {tags.length > 0 && (
            <div className="nav-group">
              <div className="nav-heading">
                <span>Tags</span>
              </div>
              {tags.map(({ tag, count }) => (
                <div key={tag} className="nav-row">
                  <NavItem v={{ kind: 'tag', tag }} icon={<TagIcon />} label={tag} count={count} />
                  <Menu
                    label={`Options for tag ${tag}`}
                    trigger={<MoreIcon size={16} />}
                    className="row-menu"
                    items={[{ label: 'Rename or delete tag', onSelect: () => openDialog({ kind: 'tag', tag }) }]}
                  />
                </div>
              ))}
            </div>
          )}
        </nav>

        <div className="sidebar-bottom">
          <button
            type="button"
            className="nav-item"
            onClick={() => {
              setSidebarOpen(false);
              openDialog({ kind: 'settings' });
            }}
          >
            <span className="nav-icon">
              <SettingsIcon />
            </span>
            <span className="nav-label">Settings</span>
          </button>
        </div>
      </aside>
    </>
  );
}

function groupByFolder(lists: List[]): Map<string, List[]> {
  const m = new Map<string, List[]>();
  for (const l of lists) {
    if (!l.folderId) continue;
    if (!m.has(l.folderId)) m.set(l.folderId, []);
    m.get(l.folderId)!.push(l);
  }
  return m;
}


/** "Assigned to me", once there is a shared list (signed in). */
function AssignedToMe({ lists }: { lists: List[] }) {
  const uid = useAuth().user?.uid;
  const shared = lists.some((l) => sharedWith(l) > 0);
  const count = useLiveQuery(
    () => (uid ? db.tasks.where('status').equals('open').filter((t) => t.assigneeId === uid && t.parentId === null).count() : 0),
    [uid],
  );
  if (!uid || !shared) return null;
  return <NavItem v={{ kind: 'assigned', uid }} icon={<UserIcon />} label="Assigned to me" count={count || undefined} />;
}

/**
 * "+2": how many other people a list or folder is shared with. Small, next to
 * the name, so shared things stand out without taking room.
 */
export function SharedBadge({ item }: { item: Pick<List, 'people' | 'ownerName' | 'access'> }) {
  const n = sharedWith(item);
  if (!n) return null;
  const who = item.access ? `Shared with you by ${item.ownerName ?? 'someone'}` : `Shared with ${n === 1 ? '1 person' : `${n} people`}`;
  return (
    <span className="shared-badge" title={who} aria-label={who}>
      +{n}
    </span>
  );
}

/** One of the two places lists live: Local, and Cloud (mine and the ones shared with me). */
function LocationSection({
  place,
  title,
  subtitle,
  folders: allFolders,
  lists: allLists,
  counts,
  onDeleteList,
  onDeleteFolder,
}: {
  place: Place;
  title: string;
  subtitle: string;
  folders: Folder[];
  lists: List[];
  counts: Counts;
  onDeleteList: (l: List) => void;
  onDeleteFolder: (f: Folder) => void;
}) {
  const { openDialog, showToast } = useUI();
  const auth = useAuth();
  const sync = useSyncStatus();
  const cloudReady = auth.status === 'signedIn';
  const folders = allFolders.filter((f) => placeOf(f) === place);
  const lists = allLists.filter((l) => placeOf(l) === place);
  // A list sits under its folder only if that folder is here: one shared with me on its own
  // can point at its owner's folder, which I don't have, and then shows at the top level.
  const folderIds = new Set(folders.map((f) => f.id));
  const listsByFolder = new Map<string, List[]>();
  const topLevelLists: List[] = [];
  for (const l of lists) {
    if (l.isInbox) continue;
    const f = shownFolderId(l, folderIds);
    if (f) listsByFolder.set(f, [...(listsByFolder.get(f) ?? []), l]);
    else topLevelLists.push(l);
  }
  const location = place;
  const canAdd = place === 'local' || cloudReady;
  const empty = folders.length === 0 && topLevelLists.length === 0;

  /** A list or folder of this section was dragged onto a row. */
  const onDrop: DropHandler = (kind, id, target, where) => {
    if (!target) return;
    const t = { kind: target.dataset.dragKind, id: target.dataset.dragId ?? '', place: target.dataset.dragPlace, folder: target.dataset.dragFolder || null };
    if (t.place !== place) {
      showToast('To move between Local and Cloud, use Edit → Location.');
      return;
    }
    void (async () => {
      if (kind === 'folder') {
        if (t.kind !== 'folder') return;
        await reorderFolders(placeAmong(folders.map((f) => f.id), id, t.id, where === 'after'));
        return;
      }
      const list = lists.find((l) => l.id === id);
      if (!list) return;
      // Onto a folder: into it, at the end. Onto a list: next to it, in its folder.
      const folderId = t.kind === 'folder' ? t.id : t.folder;
      const nextTo = t.kind === 'folder' ? null : t.id;
      if (shownFolderId(list, folderIds) !== folderId) {
        await moveLists([id], folderId);
        const moved = await db.lists.get(id);
        if (!moved || (moved.folderId ?? null) !== folderId) {
          showToast("That folder belongs to someone else, so your list can't go in it.");
          return;
        }
      }
      const siblings = lists.filter((l) => !l.isInbox && l.id !== id && shownFolderId(l, folderIds) === folderId).map((l) => l.id);
      await reorderLists(placeAmong(siblings, id, nextTo, where === 'after'));
    })();
  };

  return (
    <DropContext.Provider value={onDrop}>
    <div className={`nav-group location-section loc-${location}`}>
      <div className="nav-heading">
        <span className="location-title">
          <span>{title}</span>
          <span className="location-sub">{subtitle}</span>
        </span>
        {canAdd && (
          <Menu
            label={`Add a ${title.toLowerCase()} list or folder`}
            trigger={<PlusIcon size={16} />}
            items={[
              { label: 'New list', icon: <ListIcon size={16} />, onSelect: () => openDialog({ kind: 'list', location }) },
              { label: 'New folder', icon: <FolderIcon size={16} />, onSelect: () => openDialog({ kind: 'folder', location }) },
            ]}
          />
        )}
      </div>

      {folders.map((f) => {
        const inside = listsByFolder.get(f.id) ?? [];
        const openCount = inside.reduce((n, l) => n + (counts.perList.get(l.id) ?? 0), 0);
        return (
          <div key={f.id} className="folder">
            <FolderRow folder={f} openCount={openCount} onDeleteFolder={onDeleteFolder} />
            {!f.collapsed && (
              <div className="folder-lists">
                {inside.length === 0 && <div className="nav-empty">No lists yet</div>}
                {inside.map((l) => (
                  <ListRow key={l.id} list={l} nested folderId={f.id} count={counts.perList.get(l.id) ?? 0} onDelete={onDeleteList} />
                ))}
              </div>
            )}
          </div>
        );
      })}

      {topLevelLists.map((l) => (
        <ListRow key={l.id} list={l} count={counts.perList.get(l.id) ?? 0} onDelete={onDeleteList} />
      ))}

      {location === 'cloud' && cloudReady && sync.phase === 'error' && (
        <button type="button" className="nav-empty nav-warning" onClick={() => openDialog({ kind: 'settings', screen: 'account' })}>
          Not saving to the cloud. Tap for details.
        </button>
      )}

      {empty && (
        <div className="nav-empty">
          {location === 'local'
            ? 'Create a list or folder with the + button.'
            : cloudReady
              ? 'Create a cloud list with the + button, or move a list here (Edit list → Location). Lists people share with you show up here too.'
              : auth.status === 'checking'
                ? 'Checking your sign-in…'
                : 'Sign in to keep lists in the cloud, use them on all your devices and share them.'}
        </div>
      )}

      {place === 'cloud' && cloudReady && <VerifyNotice />}

      {location === 'cloud' && !cloudReady && auth.status !== 'checking' && (
        <button type="button" className="btn small nav-signin" onClick={() => openDialog({ kind: 'signin' })}>
          Sign in
        </button>
      )}
    </div>
    </DropContext.Provider>
  );
}

/** A folder in the side panel: tap to open or close it; hold and drag to move it among the folders. */
function FolderRow({ folder: f, openCount, onDeleteFolder }: { folder: Folder; openCount: number; onDeleteFolder: (f: Folder) => void }) {
  const { openDialog, setView, view } = useUI();
  const onDrop = useContext(DropContext);
  const location = placeOf(f);
  const showAll = { label: 'Show all tasks', onSelect: () => setView({ kind: 'folder', folderId: f.id }) };
  const active = sameView(view, { kind: 'folder', folderId: f.id });
  const press = useHoldToDrag({ onDrop: (target, place) => onDrop('folder', f.id, target, place) });
  return (
    <div className="nav-row" data-drag-id={f.id} data-drag-kind="folder" data-drag-place={location}>
      <button
        type="button"
        className={`nav-item folder-toggle${active ? ' active' : ''}`}
        onClick={() => updateFolder(f.id, { collapsed: !f.collapsed })}
        aria-expanded={!f.collapsed}
        {...press}
      >
        <span className={`nav-icon chevron${f.collapsed ? '' : ' open'}`}>
          <ChevronIcon size={14} />
        </span>
        <span className="nav-icon">
          <FolderIcon />
        </span>
        <span className="nav-label">
          {f.name}
          <SharedBadge item={f} />
          {f.excludeFromAll && <ExcludedMark />}
        </span>
        {f.collapsed && openCount > 0 && <span className="nav-count">{openCount}</span>}
      </button>
      <Menu
        label={`Options for folder ${f.name}`}
        trigger={<MoreIcon size={16} />}
        className="row-menu"
        items={
          locationOf(f) === 'shared'
            ? [
                showAll,
                { label: 'Sharing…', onSelect: () => openDialog({ kind: 'share', target: 'folder', id: f.id }) },
                excludeItem('folder', f),
                { label: 'Leave folder', danger: true, onSelect: () => onDeleteFolder(f) },
              ]
            : [
                showAll,
                { label: 'New list in folder', onSelect: () => openDialog({ kind: 'list', folderId: f.id, location }) },
                { label: 'Share…', onSelect: () => openDialog({ kind: 'share', target: 'folder', id: f.id }) },
                { label: 'Edit folder', onSelect: () => openDialog({ kind: 'folder', folderId: f.id }) },
                excludeItem('folder', f),
                { label: 'Delete folder', danger: true, onSelect: () => onDeleteFolder(f) },
              ]
        }
      />
    </div>
  );
}

/** Shown after the name of a folder or list excluded from All Items. */
function ExcludedMark() {
  return (
    <span className="excluded-mark" title="Excluded from All Items" aria-label="Excluded from All Items">
      <EyeOffIcon size={13} />
    </span>
  );
}

/** The ⋯ menu's switch for "Exclude from All Items". */
function excludeItem(kind: 'list' | 'folder', item: List | Folder) {
  const on = !!item.excludeFromAll;
  return {
    label: on ? 'Show in All Items' : 'Exclude from All Items',
    onSelect: () => void setExcludeFromAll(kind, item.id, !on),
  };
}
