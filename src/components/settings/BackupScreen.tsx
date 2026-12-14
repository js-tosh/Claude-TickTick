import { useEffect, useRef, useState } from 'react';
import { backupFilename, exportCSV, exportJSON, importJSON, parseBackup, type ImportMode } from '../../db/backup';
import { clearAll, ensureInbox } from '../../db/repo';
import { attachmentsSize } from '../../db/attachments';
import { formatSize } from '../../lib/attachments';
import { isNative, saveTextFile } from '../../lib/platform';
import { useUI } from '../../state/ui';
import { CopyIcon, DownloadIcon, PasteIcon, UploadIcon } from '../Icons';

interface Props {
  stats: { folders: number; lists: number; tasks: number; habits: number; sessions: number };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Save a copy of everything, load one back, or wipe this device. */
export function BackupScreen({ stats }: Props) {
  const { closeDialog, showToast, openDialog, setView } = useUI();
  const fileRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<ImportMode>('merge');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState('');
  const [files, setFiles] = useState<{ count: number; bytes: number } | null>(null);
  const [withFiles, setWithFiles] = useState(true);
  useEffect(() => {
    void attachmentsSize().then(setFiles, () => undefined);
  }, []);

  const doExport = async (kind: 'json' | 'csv') => {
    setBusy(true);
    setError(null);
    try {
      const result =
        kind === 'json'
          ? await saveTextFile(backupFilename('json'), await exportJSON(withFiles), 'application/json')
          : await saveTextFile(backupFilename('csv'), await exportCSV(), 'text/csv');
      if (result === 'downloaded') showToast(kind === 'json' ? 'Backup downloaded' : 'CSV downloaded');
      if (result === 'shared') showToast('Backup ready to save or send');
    } catch (e) {
      setError(`Could not export: ${e instanceof Error ? e.message : 'unknown error'}. Try "Copy backup" instead.`);
    } finally {
      setBusy(false);
    }
  };

  // Some hosts (sandboxed pages, certain WebViews) block downloads. The
  // clipboard is a dependable fallback: copy here, paste into "Paste a backup" elsewhere.
  const copyBackup = async () => {
    setBusy(true);
    try {
      // Photos and files would make the copied text far too long to paste.
      await navigator.clipboard.writeText(await exportJSON(false));
      showToast('Backup copied to clipboard');
    } catch {
      setError('Could not access the clipboard. Try the download button instead.');
    } finally {
      setBusy(false);
    }
  };

  const importText = async (text: string) => {
    setError(null);
    // Check the file first, so a bad file is reported here instead of after
    // the "Replace all data?" confirmation (which closes this dialog).
    try {
      parseBackup(text);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That file is not a backup from this app.');
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    const run = async () => {
      setBusy(true);
      try {
        const r = await importJSON(text, mode);
        showToast(`Imported ${r.tasks} tasks, ${r.habits} habits, ${r.focusSessions} focus sessions${r.attachments ? `, ${r.attachments} attachments` : ''}`);
        setView({ kind: 'inbox' });
        closeDialog();
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Import failed.';
        setError(msg);
        showToast(`Import failed: ${msg}`);
      } finally {
        setBusy(false);
        if (fileRef.current) fileRef.current.value = '';
      }
    };
    if (mode === 'replace') {
      openDialog({
        kind: 'confirm',
        title: 'Replace all data?',
        message: `Everything currently on this device (${stats.tasks} tasks, ${stats.habits} habits, ${stats.sessions} focus sessions) will be deleted and replaced with the file's contents.`,
        confirmLabel: 'Replace',
        danger: true,
        onConfirm: run,
      });
    } else {
      await run();
    }
  };

  const reset = () =>
    openDialog({
      kind: 'confirm',
      title: 'Delete all data on this device?',
      message:
        'All tasks, habits and focus history on this device will be permanently deleted. Export a backup first if you want to keep them. Cloud lists are not deleted from your account; they come back when this device syncs.',
      confirmLabel: 'Delete everything',
      danger: true,
      onConfirm: async () => {
        await clearAll();
        await ensureInbox();
        setView({ kind: 'inbox' });
        showToast('All data deleted');
      },
    });

  return (
    <>
      <div className="settings-group">
        <h3>Back up</h3>
        <p className="muted">
          Local lists, habits and focus history live only on this device (Cloud lists are also kept in your account). Save a copy to keep it safe or to move it
          to another device. Right now: {plural(stats.tasks, 'task')} in {plural(stats.lists, 'list')} and {plural(stats.folders, 'folder')},{' '}
          {plural(stats.habits, 'habit')}, {plural(stats.sessions, 'focus session')}.
        </p>
        {files && files.count > 0 && (
          <label className="check-line">
            <input type="checkbox" checked={withFiles} onChange={(e) => setWithFiles(e.target.checked)} />
            <span>
              Include photos and files ({plural(files.count, 'attachment')}, {formatSize(files.bytes)})
              <span className="muted small"> · "Copy backup" always leaves them out.</span>
            </span>
          </label>
        )}
        <div className="btn-row">
          <button type="button" className="btn primary" onClick={() => doExport('json')} disabled={busy}>
            <DownloadIcon size={16} /> {isNative ? 'Save or share backup' : 'Backup (JSON)'}
          </button>
          <button type="button" className="btn" onClick={() => doExport('csv')} disabled={busy}>
            <DownloadIcon size={16} /> Spreadsheet (CSV)
          </button>
          <button type="button" className="btn" onClick={copyBackup} disabled={busy}>
            <CopyIcon size={16} /> Copy backup
          </button>
        </div>
      </div>

      <details className="settings-fold">
        <summary>Restore from a backup</summary>
        <div className="settings-fold-body">
          <p className="muted">Load a JSON backup made by this app, for example from another device.</p>
          <div className="segmented" role="radiogroup" aria-label="Import mode">
            <button type="button" role="radio" aria-checked={mode === 'merge'} className={mode === 'merge' ? 'on' : ''} onClick={() => setMode('merge')}>
              Merge
            </button>
            <button type="button" role="radio" aria-checked={mode === 'replace'} className={mode === 'replace' ? 'on' : ''} onClick={() => setMode('replace')}>
              Replace
            </button>
          </div>
          <p className="muted small">
            {mode === 'merge'
              ? 'Adds anything new and updates tasks that changed more recently in the file. Nothing is deleted.'
              : 'Deletes everything on this device first, then loads the file.'}
          </p>
          <input
            ref={fileRef}
            type="file"
            // Android file pickers often label .json files as "unknown", which an accept filter would grey out.
            accept={isNative ? undefined : 'application/json,.json'}
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void file.text().then(importText);
            }}
          />
          <div className="btn-row">
            <button type="button" className="btn" onClick={() => fileRef.current?.click()} disabled={busy}>
              <UploadIcon size={16} /> Choose backup file…
            </button>
            <button type="button" className="btn" onClick={() => setPasteOpen((v) => !v)} disabled={busy} aria-expanded={pasteOpen}>
              <PasteIcon size={16} /> Paste a backup
            </button>
          </div>
          {pasteOpen && (
            <div className="field" style={{ marginTop: 10 }}>
              <textarea
                className="paste-box"
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                placeholder='Paste the copied backup here (it starts with {"app":"ticktick-clone"…)'
                aria-label="Pasted backup"
              />
              <div className="btn-row">
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy || !pasted.trim()}
                  onClick={async () => {
                    await importText(pasted);
                    setPasted('');
                  }}
                >
                  Import pasted backup
                </button>
              </div>
            </div>
          )}
        </div>
      </details>

      <details className="settings-fold">
        <summary>Delete everything on this device</summary>
        <div className="settings-fold-body">
          <p className="muted small">Removes all tasks, habits and focus history from this device. Lists in Cloud stay in your account.</p>
          <div className="btn-row">
            <button type="button" className="btn danger" onClick={reset} disabled={busy}>
              Delete all data on this device
            </button>
          </div>
        </div>
      </details>

      {error && <p className="error">{error}</p>}
    </>
  );
}
