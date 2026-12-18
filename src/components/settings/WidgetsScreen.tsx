import { updateSettings, useSettings, WIDGET_ENTER } from '../../state/settings';
import { WidgetLook } from './AppearanceScreen';

/** Home-screen widgets (Android app): how they look, their + popup, and their sound. */
export function WidgetsScreen() {
  const { widgetEnter, widgetCompleteSound, completeSound } = useSettings();
  return (
    <>
      <WidgetLook />
      <div className="settings-group">
        <h3>Enter when adding a task</h3>
        <p className="muted small">In the popup a widget's + button opens.</p>
        <div className="radio-list" role="radiogroup" aria-label="Enter in the widget's add popup">
          {WIDGET_ENTER.map((e) => (
            <label key={e.id} className="radio-row">
              <input type="radio" name="widget-enter" checked={widgetEnter === e.id} onChange={() => updateSettings({ widgetEnter: e.id })} />
              <span>
                <span className="radio-row-title">{e.label}</span>
                <span className="muted small radio-row-help">{e.help}</span>
              </span>
            </label>
          ))}
        </div>
      </div>
      <div className="settings-group">
        <h3>Sound</h3>
        <label className="switch-row">
          <span>
            Completion sound on widgets
            <span className="muted small"> The same ting when you tick off a task on a widget</span>
          </span>
          <span className="switch">
            <input
              type="checkbox"
              role="switch"
              checked={completeSound && widgetCompleteSound}
              disabled={!completeSound}
              onChange={(e) => updateSettings({ widgetCompleteSound: e.target.checked })}
              aria-label="Completion sound on widgets"
            />
            <span className="switch-track" aria-hidden="true" />
          </span>
        </label>
        {!completeSound && <p className="muted small">The completion sound is off (Settings → Notifications &amp; sounds).</p>}
      </div>
    </>
  );
}
