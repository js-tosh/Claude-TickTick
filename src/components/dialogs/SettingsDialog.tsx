import { useState, type ReactNode } from 'react';
import { useAuth } from '../../cloud';
import { isNative } from '../../lib/platform';
import { PALETTES, useUI, type SettingsScreen } from '../../state/ui';
import { AccountSection } from '../AccountSection';
import { AllIcon, BellIcon, CalendarIcon, ChevronIcon, DownloadIcon, InfoIcon, PaletteIcon, UserIcon } from '../Icons';
import { Modal } from '../Modal';
import { AboutScreen } from '../settings/AboutScreen';
import { AppearanceScreen } from '../settings/AppearanceScreen';
import { BackupScreen } from '../settings/BackupScreen';
import { CalendarsScreen } from '../settings/CalendarsScreen';
import { NotificationsScreen } from '../settings/NotificationsScreen';
import { WidgetsScreen } from '../settings/WidgetsScreen';
import { effectiveCalendarIds, useCalendarState } from '../../state/calendarEvents';
import { useSettings } from '../../state/settings';

interface Props {
  stats: { folders: number; lists: number; tasks: number; habits: number; sessions: number };
  /** Open straight on one page (for example from a "tap for details" message). */
  screen?: SettingsScreen;
}

const TITLES: Record<SettingsScreen, string> = {
  account: 'Account',
  appearance: 'Appearance',
  widgets: 'Widgets',
  notifications: 'Notifications & sounds',
  calendars: 'Calendars',
  backup: 'Backup & data',
  about: 'About & tips',
};

/** Settings: a short list of topics; each opens its own page. */
export function SettingsDialog({ stats, screen: first }: Props) {
  const { closeDialog, theme, palette } = useUI();
  const auth = useAuth();
  const settings = useSettings();
  const calendars = useCalendarState();
  const [screen, setScreen] = useState<SettingsScreen | null>(first ?? null);

  const themeLabel = theme === 'system' ? 'Follows your phone' : theme === 'light' ? 'Light' : 'Dark';
  const paletteLabel = PALETTES.find((p) => p.id === palette)?.label ?? '';
  const accountSub = auth.status === 'signedIn' && auth.user ? (auth.user.email ?? auth.user.name ?? 'Signed in') : 'Sign in to keep lists in the cloud';

  const rows: { id: SettingsScreen; icon: ReactNode; sub: string; show: boolean }[] = [
    { id: 'account', icon: <UserIcon size={20} />, sub: accountSub, show: true },
    { id: 'appearance', icon: <PaletteIcon size={20} />, sub: `${themeLabel} · ${paletteLabel}`, show: true },
    { id: 'widgets', icon: <AllIcon size={20} />, sub: 'Look, adding from the home screen', show: isNative },
    { id: 'notifications', icon: <BellIcon size={20} />, sub: isNative ? 'Reminders, alarm sounds' : 'Completion sound', show: true },
    {
      id: 'calendars',
      icon: <CalendarIcon size={20} />,
      sub: settings.calendarEnabled
        ? `${effectiveCalendarIds(settings, calendars.calendars).length} calendar${effectiveCalendarIds(settings, calendars.calendars).length === 1 ? '' : 's'} shown`
        : "Show events from your phone's calendars",
      show: isNative,
    },
    { id: 'backup', icon: <DownloadIcon size={20} />, sub: 'Save, restore, delete', show: true },
    { id: 'about', icon: <InfoIcon size={20} />, sub: 'Where data lives, quick-add tips', show: true },
  ];

  if (screen === null) {
    return (
      <Modal title="Settings" onClose={closeDialog}>
        <div className="settings-menu">
          {rows
            .filter((r) => r.show)
            .map((r) => (
              <button key={r.id} type="button" className="settings-row" onClick={() => setScreen(r.id)}>
                <span className="settings-row-icon">{r.icon}</span>
                <span className="settings-row-text">
                  <div className="settings-row-title">{TITLES[r.id]}</div>
                  <div className="settings-row-sub">{r.sub}</div>
                </span>
                <ChevronIcon size={16} className="settings-row-chevron" />
              </button>
            ))}
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={TITLES[screen]} onClose={closeDialog} onBack={() => setScreen(null)} wide>
      {screen === 'account' && <AccountSection />}
      {screen === 'appearance' && <AppearanceScreen />}
      {screen === 'widgets' && <WidgetsScreen />}
      {screen === 'notifications' && <NotificationsScreen />}
      {screen === 'calendars' && <CalendarsScreen />}
      {screen === 'backup' && <BackupScreen stats={stats} />}
      {screen === 'about' && <AboutScreen />}
    </Modal>
  );
}
