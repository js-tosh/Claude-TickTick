import { PALETTES, useUI, type Theme } from '../../state/ui';
import { decorImage, paletteDef, widgetAccent, type PaletteDef } from '../../lib/palettes';
import { updateSettings, useSettings, WIDGET_THEMES } from '../../state/settings';
import { isNative } from '../../lib/platform';
import { MoonIcon, SunIcon } from '../Icons';

/** Light or dark, the colours, and (in the Android app) how the home-screen widgets look. */
export function AppearanceScreen() {
  const { theme, setTheme, palette } = useUI();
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
      {paletteDef(palette).alwaysDark && theme !== 'dark' && <p className="muted small">Midnight is always dark, whatever the Theme above.</p>}
      <PaletteGroup title="Colours" items={PALETTES.filter((p) => p.group === 'colours')} />
      <PaletteGroup title="Themed" items={PALETTES.filter((p) => p.group === 'themed')} />
      {isNative && <WidgetLook />}
    </>
  );
}

/** A grid of colour tiles to pick from; the one in use has a ring and a tick. */
function PaletteGroup({ title, items }: { title: string; items: PaletteDef[] }) {
  const { palette, setPalette } = useUI();
  return (
    <div className="settings-group">
      <h3>{title}</h3>
      <div className="palette-grid" role="radiogroup" aria-label={title}>
        {items.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={palette === p.id} className={`palette-tile${palette === p.id ? ' on' : ''}`} onClick={() => setPalette(p.id)}>
            <span
              className="palette-tile-colour"
              aria-hidden="true"
              style={{
                background: p.decor && p.accent ? `${decorImage(p.decor, '#ffffff', 0.75)} right -30px top -8px / 150% no-repeat, ${p.tile}` : p.tile,
              }}
            >
              {palette === p.id && <span className="palette-tick">✓</span>}
            </span>
            <span className="palette-tile-label">{p.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Home-screen widgets: background opacity and light / dark. */
export function WidgetLook() {
  const { widgetOpacity, widgetTheme } = useSettings();
  const { theme, palette } = useUI();
  const systemDark = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const appDark = paletteDef(palette).alwaysDark || theme === 'dark' || (theme === 'system' && systemDark);
  const dark = widgetTheme === 'dark' || (widgetTheme === 'app' && appDark);
  // The palette's own card and accent (not for Classic and Mellow Green, which have theirs in CSS).
  const own = widgetAccent(palette);
  return (
    <div className="settings-group">
      <h3>Home-screen widgets</h3>
      <div className="widget-preview" aria-hidden="true">
        <div className={`widget-preview-card${dark ? ' dark' : ''}${palette === 'mellow' ? ' mellow' : ''}`}>
          <span className="widget-preview-bg" style={{ opacity: widgetOpacity / 100, ...(own ? { background: dark ? own.bgDark : own.bg } : {}) }} />
          <strong style={own ? { color: dark ? own.accentDark : own.accent } : undefined}>Today</strong>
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
