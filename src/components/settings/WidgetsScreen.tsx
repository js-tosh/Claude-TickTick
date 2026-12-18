import { updateSettings, useSettings } from '../../state/settings';
import { WidgetLook } from './AppearanceScreen';

/** Home-screen widgets (Android app): how they look, and how their + popup behaves. */
export function WidgetsScreen() {
  const { widgetEnterKeepsOpen } = useSettings();
  const choices = [
    { keep: false, label: 'Add and close' },
    { keep: true, label: 'Add and keep open' },
  ];
  return (
    <>
      <WidgetLook />
      <div className="settings-group">
        <h3>Adding a task</h3>
        <p className="muted small">What Enter does in the popup a widget's + button opens.</p>
        <div className="segmented" role="radiogroup" aria-label="Enter in the widget's add popup">
          {choices.map((c) => (
            <button
              key={c.label}
              type="button"
              role="radio"
              aria-checked={widgetEnterKeepsOpen === c.keep}
              className={widgetEnterKeepsOpen === c.keep ? 'on' : ''}
              onClick={() => updateSettings({ widgetEnterKeepsOpen: c.keep })}
            >
              {c.label}
            </button>
          ))}
        </div>
        <p className="muted small">
          {widgetEnterKeepsOpen
            ? 'The task is added and the popup clears, ready for the next one. The send button still adds and closes.'
            : 'The task is added and the popup closes.'}
        </p>
      </div>
    </>
  );
}
