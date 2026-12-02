import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { snoozeTask } from '../../db/repo';
import { SNOOZE_OPTIONS } from '../../lib/taskReminders';
import { useUI } from '../../state/ui';
import { Modal } from '../Modal';

/** "Snooze…": ring this reminder again in 15 minutes, 30 minutes, 1 hour or 1 day. */
export function SnoozeDialog({ taskId }: { taskId: string }) {
  const { closeDialog, showToast } = useUI();
  const task = useLiveQuery(() => db.tasks.get(taskId), [taskId]);

  const pick = async (minutes: number, label: string) => {
    await snoozeTask(taskId, minutes);
    showToast(`Reminder snoozed for ${label}`);
    closeDialog();
  };

  return (
    <Modal
      title="Snooze this reminder?"
      onClose={closeDialog}
      footer={
        <button type="button" className="btn" onClick={closeDialog}>
          Not now
        </button>
      }
    >
      {task && <p className="snooze-task">{task.title}</p>}
      <div className="snooze-options" role="group" aria-label="Snooze for">
        {SNOOZE_OPTIONS.map((o) => (
          <button key={o.minutes} type="button" className="btn big" onClick={() => void pick(o.minutes, o.label)}>
            {o.label}
          </button>
        ))}
      </div>
    </Modal>
  );
}
