import { PALETTES, useUI, type Theme } from '../../state/ui';
import { updateSettings, useSettings, WIDGET_THEMES } from '../../state/settings';
import { isNative } from '../../lib/platform';
import { MoonIcon, SunIcon } from '../Icons';

/** Light or dark, the colours, and (in the Android app) how the home-screen widgets look. */
export function AppearanceScreen() {
  const { theme, setTheme, palette, setPalette } = useUI();
  return (
    <>
      <div className="settings-group">
        <h3>Theme</h3>
        <div className="segmented" role="radiogroup" aria-label="Theme">
          {(['system', 'light', 'dark'] as Theme[]).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={theme === t} className={theme === t ? 'on' : ''} onClick={() => setTheme(t)}>
              {t === 'light' && <SunIcon size={14} />}
              {t === 'dark' && <MoonIcon size={14} />}
              {t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
      </div>
      <div className="settings-group">
        <h3>Colours</h3>
        <div className="palette-row" role="radiogroup" aria-label="Colors">
          {PALETTES.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={palette === p.id}
              className={`palette-option${palette === p.id ? ' on' : ''}`}
              onClick={() => setPalette(p.id)}
            >
              <span className="palette-swatch" aria-hidden="true">
                {p.swatch.map((c) => (
                  <span key={c} style={{ background: c }} />
                ))}
              </span>
              {p.label}
            </button>
          ))}
        </div>
      </div>
      {isNative && <WidgetLook />}
    </>
  );
}

/** Home-screen widgets: background opacity and light / dark. */
export function WidgetLook() {
  const { widgetOpacity, widgetTheme } = useSettings();
  const { theme, palette } = useUI();
  const systemDark = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const dark = widgetTheme === 'dark' || (widgetTheme === 'app' && (theme === 'dark' || (theme === 'system' && systemDark)));
  return (
    <div className="settings-group">
      <h3>Home-screen widgets</h3>
      <div className="widget-preview" aria-hidden="true">
        <div className={`widget-preview-card${dark ? ' dark' : ''}${palette === 'mellow' ? ' mellow' : ''}`}>
          <span className="widget-preview-bg" style={{ opacity: widgetOpacity / 100 }} />
          <strong>Today</strong>
          <span>○ Buy milk</span>
          <span>○ Call the school</span>
        </div>
      </div>
      <label className="field">
        <span className="field-label">
          Background <span className="muted">{widgetOpacity === 0 ? 'see-through' : `${widgetOpacity}%`}</span>
        </span>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={widgetOpacity}
          onChange={(e) => updateSettings({ widgetOpacity: Number(e.target.value) })}
          aria-label="Widget background opacity"
        />
      </label>
      <div className="field">
        <span className="field-label">Widget colours</span>
        <div className="segmented" role="radiogroup" aria-label="Widget colours">
          {WIDGET_THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={widgetTheme === t.id}
              className={widgetTheme === t.id ? 'on' : ''}
              onClick={() => updateSettings({ widgetTheme: t.id })}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <p className="muted small">
        With a see-through background, pick Dark for light text on a dark wallpaper, or Light for dark text on a light one. Widgets update within a few
        seconds.
      </p>
    </div>
  );
}
