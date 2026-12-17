/** The checkboxes that keep things to their own list (lib/privacy.ts). */

/** "Exclude from All Items", for a folder or a list. */
export function ExcludeFromAllField({
  checked,
  onChange,
  what,
  byFolder,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  what: 'folder' | 'list';
  /** The list's folder is excluded already (so is the list). */
  byFolder?: string;
}) {
  return (
    <label className="check-line privacy-field">
      <input type="checkbox" checked={checked || !!byFolder} disabled={!!byFolder} onChange={(e) => onChange(e.target.checked)} />
      <span>
        Exclude from All Items
        <span className="muted small">
          {byFolder
            ? ` · Its folder “${byFolder}” is excluded, so this list is too.`
            : ` · Its tasks show only inside this ${what}: not in All, Today, Next 7 days, the calendar, the matrix or other widgets.`}
        </span>
      </span>
    </label>
  );
}

/** "Hide outside the app", for one task or note. */
export function HideOutsideField({ checked, onChange, note }: { checked: boolean; onChange: (value: boolean) => void; note?: boolean }) {
  return (
    <label className="check-line privacy-field">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        Hide outside the app
        <span className="muted small">
          {` · Only in its own list in the app: not in All, Today, the calendar, the matrix or any widget.${note ? '' : ' Reminders still ring.'}`}
        </span>
      </span>
    </label>
  );
}
