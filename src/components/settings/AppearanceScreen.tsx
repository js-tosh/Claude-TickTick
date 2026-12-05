import { PALETTES, useUI, type Theme } from '../../state/ui';
import { MoonIcon, SunIcon } from '../Icons';

/** Light or dark, and the colours. */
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
    </>
  );
}
