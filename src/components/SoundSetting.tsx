import { useEffect, useMemo, useState } from 'react';
import { FocusAlarm, type Ringtone, type RingtoneGroup, type SoundUsage } from '../lib/focusAlarmPlugin';
import { ensureFocusChannel, ensureReminderChannels, openFocusAlarmSettings, openReminderSettings } from '../lib/notifications';
import { isNative } from '../lib/platform';
import { resyncFocusAlarms } from '../state/focusTimer';
import { updateSettings, useSettings, type AlarmSound } from '../state/settings';
import { useUI } from '../state/ui';
import { ChevronDownIcon, PauseIcon, PlayIcon } from './Icons';

const GROUP_LABELS: Record<RingtoneGroup, string> = {
  alarm: 'Alarm sounds',
  ringtone: 'Ringtones',
  notification: 'Notification sounds',
};

/** The phone's sounds, read once and shared by every picker. */
let ringtonesOnce: Promise<Ringtone[]> | null = null;
function loadRingtones(): Promise<Ringtone[]> {
  ringtonesOnce ??= FocusAlarm.listRingtones()
    .then((r) => r.ringtones)
    .catch((e: unknown) => {
      ringtonesOnce = null; // try again next time
      throw e;
    });
  return ringtonesOnce;
}

interface PickerProps {
  value: AlarmSound | null;
  /** The choice that stands for "no sound picked". */
  defaultLabel: string;
  defaultNote: string;
  /** Played by the default row's preview button. */
  defaultUri: string;
  /** Which kinds of sounds come first. */
  order: RingtoneGroup[];
  usage: SoundUsage;
  onChange: (sound: AlarmSound | null) => void;
}

/** The phone's ringtones, alarm and notification sounds, with a play button on each. */
function SoundPicker({ value, defaultLabel, defaultNote, defaultUri, order, usage, onChange }: PickerProps) {
  const [ringtones, setRingtones] = useState<Ringtone[] | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadRingtones()
      .then((r) => !cancelled && setRingtones(r))
      .catch((e: unknown) => {
        if (cancelled) return;
        setRingtones([]);
        setError(`Could not read the phone's sounds: ${e instanceof Error ? e.message : 'unknown error'}`);
      });
    return () => {
      cancelled = true;
      void FocusAlarm.stopPreview();
    };
  }, []);

  const grouped = useMemo(() => {
    const m = new Map<RingtoneGroup, Ringtone[]>();
    for (const r of ringtones ?? []) m.set(r.group, [...(m.get(r.group) ?? []), r]);
    return m;
  }, [ringtones]);

  const togglePreview = async (uri: string) => {
    if (playing === uri) {
      await FocusAlarm.stopPreview();
      setPlaying(null);
      return;
    }
    try {
      await FocusAlarm.preview({ uri, usage });
      setPlaying(uri);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not play that sound.');
    }
  };

  const selected = value?.uri ?? null;
  return (
    <>
      <ul className="sound-list" role="radiogroup">
        <SoundRow
          title={defaultLabel}
          note={defaultNote}
          selected={selected === null}
          playing={playing === defaultUri}
          onSelect={() => onChange(null)}
          onPreview={() => togglePreview(defaultUri)}
        />
        {ringtones === null && <li className="muted small sound-loading">Reading the phone's sounds…</li>}
        {order.map((group) => {
          const items = grouped.get(group);
          if (!items?.length) return null;
          return (
            <li key={group} className="sound-group">
              <h4>{GROUP_LABELS[group]}</h4>
              <ul>
                {items.map((r) => (
                  <SoundRow
                    key={r.uri}
                    title={r.title}
                    selected={selected === r.uri}
                    playing={playing === r.uri}
                    onSelect={() => onChange({ title: r.title, uri: r.uri })}
                    onPreview={() => togglePreview(r.uri)}
                  />
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

function SoundRow({
  title,
  note,
  selected,
  playing,
  onSelect,
  onPreview,
}: {
  title: string;
  note?: string;
  selected: boolean;
  playing?: boolean;
  onSelect: () => void;
  onPreview?: () => void;
}) {
  return (
    <li className={`sound-row${selected ? ' on' : ''}`}>
      <button type="button" className="sound-pick" role="radio" aria-checked={selected} onClick={onSelect}>
        <span className="sound-radio" aria-hidden="true" />
        <span className="sound-title">{title}</span>
        {note && <span className="sound-note muted small">{note}</span>}
      </button>
      {onPreview && (
        <button type="button" className="icon-btn" onClick={onPreview} aria-label={playing ? `Stop ${title}` : `Play ${title}`}>
          {playing ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
        </button>
      )}
    </li>
  );
}

/** A setting row: what it is, the sound chosen now, and a Change button that opens the list. */
function SoundSettingRow({
  label,
  hint,
  current,
  open,
  onToggle,
  onAndroidSettings,
  children,
}: {
  label: string;
  hint: string;
  current: string;
  open: boolean;
  onToggle: () => void;
  onAndroidSettings: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className={`sound-setting${open ? ' open' : ''}`}>
      <button type="button" className="sound-setting-head" onClick={onToggle} aria-expanded={open}>
        <span className="sound-setting-text">
          <span className="sound-setting-label">{label}</span>
          <span className="muted small">{hint}</span>
        </span>
        <span className="sound-setting-current">{current}</span>
        <ChevronDownIcon size={16} />
      </button>
      {open && (
        <div className="sound-setting-body">
          {children}
          <div className="btn-row">
            <button type="button" className="btn small" onClick={onAndroidSettings}>
              More options in Android settings
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The sound of task and habit reminders. */
export function ReminderSoundSetting({ startOpen = false }: { startOpen?: boolean }) {
  const { reminderSound } = useSettings();
  const { showToast } = useUI();
  const [open, setOpen] = useState(startOpen);
  if (!isNative) return null;
  const choose = async (sound: AlarmSound | null) => {
    updateSettings({ reminderSound: sound });
    await ensureReminderChannels(); // reminders are then scheduled again on the new channel
    showToast(sound ? `Reminder sound: ${sound.title}` : "Reminder sound: the phone's default");
  };
  return (
    <SoundSettingRow
      label="Reminders"
      hint="Task and habit reminders, at notification volume"
      current={reminderSound?.title ?? 'Phone default'}
      open={open}
      onToggle={() => setOpen((v) => !v)}
      onAndroidSettings={() => void openReminderSettings().catch(() => showToast('Could not open Android settings'))}
    >
      <SoundPicker
        value={reminderSound}
        defaultLabel="Phone default"
        defaultNote="Phone setting"
        defaultUri="content://settings/system/notification_sound"
        order={['notification', 'alarm', 'ringtone']}
        usage="notification"
        onChange={(s) => void choose(s)}
      />
    </SoundSettingRow>
  );
}

/** The sound of the focus timer's alarm (end of a block or break). */
export function FocusSoundSetting({ startOpen = false }: { startOpen?: boolean }) {
  const { alarmSound } = useSettings();
  const { showToast } = useUI();
  const [open, setOpen] = useState(startOpen);
  if (!isNative) return null;
  const choose = async (sound: AlarmSound | null) => {
    updateSettings({ alarmSound: sound });
    await ensureFocusChannel();
    resyncFocusAlarms(); // a running timer's next alarm moves to the new sound
    showToast(sound ? `Pomodoro alarm: ${sound.title}` : 'Pomodoro alarm: app chime');
  };
  return (
    <SoundSettingRow
      label="Pomodoro alarm"
      hint="End of a focus block or break, at alarm volume"
      current={alarmSound?.title ?? 'App chime'}
      open={open}
      onToggle={() => setOpen((v) => !v)}
      onAndroidSettings={() => void openFocusAlarmSettings().catch(() => showToast('Could not open Android settings'))}
    >
      <SoundPicker
        value={alarmSound}
        defaultLabel="App chime"
        defaultNote="Built in"
        defaultUri="android.resource://com.family.tasks/raw/focus_alarm"
        order={['alarm', 'ringtone', 'notification']}
        usage="alarm"
        onChange={(s) => void choose(s)}
      />
    </SoundSettingRow>
  );
}
