import type { Folder, List } from '../../db/types';
import { useUI } from '../../state/ui';
import { AttachmentViewer } from '../Attachments';
import { InkEditor } from '../InkEditor';
import { ConfirmDialog } from './ConfirmDialog';
import { EventDialog } from './EventDialog';
import { FolderDialog } from './FolderDialog';
import { ListDialog } from './ListDialog';
import { MoveListsDialog, MoveTasksDialog } from './MoveDialog';
import { SettingsDialog } from './SettingsDialog';
import { ShareDialog } from './ShareDialog';
import { SignInDialog } from './SignInDialog';
import { SnoozeDialog } from './SnoozeDialog';
import { TagDialog } from './TagDialog';

interface Props {
  folders: Folder[];
  lists: List[];
  taskCount: number;
  habitCount: number;
  sessionCount: number;
}

export function Dialogs({ folders, lists, taskCount, habitCount, sessionCount }: Props) {
  const { dialog } = useUI();
  if (!dialog) return null;
  switch (dialog.kind) {
    case 'folder':
      return <FolderDialog folder={folders.find((f) => f.id === dialog.folderId)} location={dialog.location} />;
    case 'list':
      return (
        <ListDialog list={lists.find((l) => l.id === dialog.listId)} folders={folders} defaultFolderId={dialog.folderId} location={dialog.location} />
      );
    case 'moveTasks':
      return <MoveTasksDialog ids={dialog.ids} lists={lists} folders={folders} />;
    case 'moveLists':
      return <MoveListsDialog ids={dialog.ids} lists={lists} folders={folders} />;
    case 'snooze':
      return <SnoozeDialog taskId={dialog.taskId} />;
    case 'tag':
      return <TagDialog tag={dialog.tag} />;
    case 'settings':
      return (
        <SettingsDialog
          screen={dialog.screen}
          stats={{ folders: folders.length, lists: lists.length, tasks: taskCount, habits: habitCount, sessions: sessionCount }}
        />
      );
    case 'share':
      return <ShareDialog target={dialog.target} id={dialog.id} lists={lists} folders={folders} />;
    case 'event':
      return <EventDialog event={dialog.event} dayKey={dialog.dayKey} />;
    case 'signin':
      return <SignInDialog />;
    case 'attachment':
      return <AttachmentViewer id={dialog.id} />;
    case 'ink':
      return <InkEditor taskId={dialog.taskId} attachmentId={dialog.attachmentId} startWithText={dialog.toText} />;
    case 'confirm':
      return (
        <ConfirmDialog
          title={dialog.title}
          message={dialog.message}
          confirmLabel={dialog.confirmLabel}
          danger={dialog.danger}
          onConfirm={dialog.onConfirm}
        />
      );
  }
}
