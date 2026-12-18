import { useEffect, useMemo, useState } from 'react';
import { SyncBadge } from './SyncBadge';
import { canEditList, locationOf, type Folder, type List, type Task } from '../db/types';
import { useViewData } from '../hooks/useData';
import { deleteCompletedInList } from '../db/repo';
import { todayKey } from '../lib/dates';
import { useUI, type SortBy } from '../state/ui';
import { MenuIcon, MoreIcon } from './Icons';
import { Menu, type MenuEntry } from './Menu';
import { QuickAdd } from './QuickAdd';
import { Fab, QuickAddSheet } from './QuickAddSheet';
import { TaskList } from './TaskList';
import { EventsBlock } from './calendar/Events';

interface Props {
  tasks: Task[];
  lists: List[];
  folders: Folder[];
  inbox: List;
  /** Lists excluded from All Items (lib/privacy.ts). */
  privateLists?: ReadonlySet<string>;
}

const SORT_LABELS: Record<SortBy, string> = {
  manual: 'Manual (newest first)',
  dueDate: 'Due date',
  priority: 'Priority',
  title: 'Title',
};

export function MainPane({ tasks, lists, folders, inbox, privateLists }: Props) {
  const ui = useUI();
  const { view, sortBy, setSortBy, showCompleted, setShowCompleted, openDialog, setSidebarOpen } = ui;
  const data = useViewData(view, tasks, inbox.id, sortBy, privateLists, lists, folders);
  const [sheetOpen, setSheetOpen] = useState(false);
  // A widget's + button opens the app straight into quick add.
  useEffect(() => {
    const open = () => setSheetOpen(true);
    window.addEventListener('tt:quick-add', open);
    return () => window.removeEventListener('tt:quick-add', open);
  }, []);

  const currentList = view.kind === 'list' ? lists.find((l) => l.id === view.listId) : view.kind === 'inbox' ? inbox : undefined;
  const folder = currentList?.folderId ? folders.find((f) => f.id === currentList.folderId) : undefined;
  // A folder view adds to its first list you can edit.
  const currentFolder = view.kind === 'folder' ? folders.find((f) => f.id === view.folderId) : undefined;
  const folderTarget = currentFolder
    ? lists.filter((l) => l.folderId === currentFolder.id && canEditList(l)).sort((a, b) => a.sortOrder - b.sortOrder)[0]
    : undefined;

  const title = useMemo(() => {
    switch (view.kind) {
      case 'inbox':
        return 'Inbox';
      case 'today':
        return 'Today';
      case 'week':
        return 'Next 7 Days';
      case 'all':
        return 'All';
      case 'completed':
        return 'Completed';
      case 'wontdo':
        return "Won't Do";
      case 'assigned':
        return 'Assigned to me';
      case 'list':
        return currentList?.name ?? 'List';
      case 'folder':
        return currentFolder?.name ?? 'Folder';
      case 'tag':
        return `#${view.tag}`;
      case 'search':
        return `Search: ${view.query}`;
    }
  }, [view, currentList, currentFolder]);

  // Where quick-added tasks go and which defaults they get.
  const quickAddListId = currentList?.id ?? folderTarget?.id ?? inbox.id;
  const quickDefaults =
    view.kind === 'today' || view.kind === 'week'
      ? { dueDate: todayKey() }
      : view.kind === 'tag'
        ? { tags: [view.tag] }
        : undefined;
  const viewOnly = !!currentList && !canEditList(currentList);
  const canQuickAdd = view.kind !== 'completed' && view.kind !== 'wontdo' && view.kind !== 'assigned' && view.kind !== 'search' && !viewOnly && (view.kind !== 'folder' || !!folderTarget);

  const emptyMessage = (() => {
    switch (view.kind) {
      case 'today':
        return 'Nothing due today. Enjoy the calm.';
      case 'week':
        return 'Nothing due in the next 7 days.';
      case 'completed':
        return 'Completed tasks will show up here.';
      case 'wontdo':
        return "Tasks you decide not to do show up here. Open a task and choose Won't do.";
      case 'assigned':
        return 'Tasks someone gives you in a shared list show up here.';
      case 'search':
        return 'No tasks match your search.';
      case 'tag':
        return 'No tasks with this tag.';
      case 'folder':
        return 'No open tasks in this folder.';
      default:
        return 'No tasks yet. Add one above.';
    }
  })();

  const menuItems: MenuEntry[] = [
    { heading: 'Sort by' },
    ...(Object.keys(SORT_LABELS) as SortBy[]).map((s) => ({
      label: SORT_LABELS[s],
      checked: sortBy === s,
      onSelect: () => setSortBy(s),
    })),
    'separator',
    { label: 'Show completed', checked: showCompleted, onSelect: () => setShowCompleted(!showCompleted) },
  ];
  if (currentList) {
    menuItems.push('separator');
    if (!currentList.isInbox && locationOf(currentList) !== 'shared') {
      menuItems.push({ label: 'Edit list', onSelect: () => openDialog({ kind: 'list', listId: currentList.id }) });
    }
    if (!currentList.isInbox) {
      menuItems.push({
        label: locationOf(currentList) === 'shared' ? 'Sharing…' : 'Share…',
        onSelect: () => openDialog({ kind: 'share', target: 'list', id: currentList.id }),
      });
    }
    menuItems.push({
      label: 'Clear completed tasks',
      danger: true,
      disabled: viewOnly || !data || data.completed.length === 0,
      onSelect: () =>
        openDialog({
          kind: 'confirm',
          title: 'Clear completed tasks?',
          message: `${data?.completed.length ?? 0} completed task(s) in "${currentList.name}" will be permanently deleted.`,
          confirmLabel: 'Clear',
          danger: true,
          onConfirm: () => deleteCompletedInList(currentList.id),
        }),
    });
  }

  return (
    <main className="main" aria-label={title}>
      <header className="main-header">
        <button type="button" className="icon-btn hamburger" onClick={() => setSidebarOpen(true)} aria-label="Open menu">
          <MenuIcon />
        </button>
        <div className="main-title">
          {folder && <div className="crumb-static">{folder.name}</div>}
          <h1>
            {currentList?.color && <span className="list-dot" style={{ background: currentList.color }} />}
            {title}
            {data && data.total > 0 && <span className="title-count">{data.total}</span>}
          </h1>
        </div>
        <SyncBadge list={currentList} />
        <Menu label="View options" trigger={<MoreIcon />} items={menuItems} />
      </header>

      {viewOnly && currentList && (
        <p className="readonly-note" role="note">
          {currentList.ownerName ?? 'Someone'} shared this list with you to view only.
        </p>
      )}
      {canQuickAdd && (
        <QuickAdd
          key={quickAddListId + (view.kind === 'tag' ? view.tag : '')}
          listId={quickAddListId}
          defaults={quickDefaults}
          placeholder={
            view.kind === 'today'
              ? 'Add a task for today…'
              : view.kind === 'tag'
                ? `Add a task tagged #${view.tag}…`
                : undefined
          }
        />
      )}
      {canQuickAdd && <Fab onClick={() => setSheetOpen(true)} />}
      {sheetOpen && (
        <QuickAddSheet
          listId={quickAddListId}
          defaults={quickDefaults}
          note={
            view.kind === 'today' || view.kind === 'week'
              ? 'Due today · adds to Inbox unless you write @list'
              : view.kind === 'tag'
                ? `Tagged #${view.tag} · adds to Inbox unless you write @list`
                : `Adds to ${currentList?.name ?? 'Inbox'} unless you write @list`
          }
          onClose={() => setSheetOpen(false)}
        />
      )}

      {(view.kind === 'today' || view.kind === 'week') && <EventsBlock days={view.kind === 'today' ? 1 : 7} />}

      {data ? (
        <TaskList
          data={data}
          allTasks={tasks}
          lists={lists}
          showList={!currentList}
          emptyMessage={emptyMessage}
          showCompleted={showCompleted || view.kind === 'completed' || view.kind === 'wontdo'}
          headingStyle={view.kind === 'week' || view.kind === 'completed' || view.kind === 'wontdo' ? 'date' : 'plain'}
        />
      ) : (
        <div className="empty">Loading…</div>
      )}
    </main>
  );
}
