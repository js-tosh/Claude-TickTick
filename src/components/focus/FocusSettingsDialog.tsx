import { isNative } from '../../lib/platform';
import { BREAK_MIN, FOCUS_MIN_OPTIONS, type FocusMinutes } from '../../lib/pomodoro';
import { updateSettings, useSettings } from '../../state/settings';
import { Modal } from '../Modal';
import { BackgroundNotice } from '../BackgroundNotice';
import { FocusSoundSetting } from '../SoundSetting';

export function FocusSettingsDialog({ onClose, timerRunning }: { onClose: () => void; timerRunning: boolean }) {
  const settings = useSettings();

  return (
    <Modal title="Focus settings" onClose={onClose} wide>
      <section className="settings-section">
        <h3>Focus block length</h3>
        <div className="segmented full" role="radiogroup" aria-label="Focus block length">
          {FOCUS_MIN_OPTIONS.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={settings.focusMin === m}
              className={settings.focusMin === m ? 'on' : ''}
              onClick={() => updateSettings({ focusMin: m as FocusMinutes })}
            >
              {m} min
            </button>
          ))}
        </div>
        <p className="muted small">
          Breaks stay {BREAK_MIN} minutes. {timerRunning ? 'The session that is running keeps its current length; the new one applies from the next session.' : 'Applies to Focus and to scheduled sessions.'}
        </p>
      </section>

      <section className="settings-section">
        <h3>Alarm sound</h3>
        {isNative ? (
          <>
            <FocusSoundSetting startOpen />
            <p className="muted small">
              The alarm plays at the phone's alarm volume, so it rings even when notifications are quiet. Each time it goes off it rings 3 times, then
              again every 5 minutes until you continue. Reminder sounds are in Settings → Notifications &amp; sounds.
            </p>
            <BackgroundNotice />
          </>
        ) : (
          <p className="muted small">In the Android app you can pick any of the phone's ringtones here. The web version plays its own chime.</p>
        )}
      </section>
    </Modal>
  );
}

