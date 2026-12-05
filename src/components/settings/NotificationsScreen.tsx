import { isNative } from '../../lib/platform';
import { updateSettings, useSettings } from '../../state/settings';
import { ReminderSettings } from '../BackgroundNotice';
import { FocusSoundSetting, ReminderSoundSetting } from '../SoundSetting';

/** Reminders that arrive with the app closed, and the sounds. */
export function NotificationsScreen() {
  const settings = useSettings();
  return (
    <>
      <div className="settings-group">
        <h3>Reminders</h3>
        <ReminderSettings />
      </div>
      <div className="settings-group">
        <h3>Sounds</h3>
        <ReminderSoundSetting />
        <FocusSoundSetting />
        {!isNative && <p className="muted small">Reminder and Pomodoro alarm sounds are picked in the Android app.</p>}
        <label className="switch-row">
          <span>
            Completion sound
            <span className="muted small"> A soft ting when you tick off a task</span>
          </span>
          <span className="switch">
            <input
              type="checkbox"
              role="switch"
              checked={settings.completeSound}
              onChange={(e) => updateSettings({ completeSound: e.target.checked })}
              aria-label="Completion sound"
            />
            <span className="switch-track" aria-hidden="true" />
          </span>
        </label>
      </div>
    </>
  );
}
