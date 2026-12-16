import { useRef, useState, type ReactNode } from 'react';
import type { Attachment, List } from '../db/types';
import { addAttachments, deleteAttachment } from '../db/attachments';
import { locationOf, sharedWith } from '../db/types';
import { SYNC_LIMIT_TEXT, syncsToCloud, useAttachmentSyncStatus } from '../cloud/attachmentSync';
import { AttachmentTooBigError, canPreview, fileBadge, formatSize, MAX_ATTACHMENT_BYTES, prepareFile, type PreparedFile } from '../lib/attachments';
import { openElsewhere, shareAttachment } from '../lib/openAttachment';
import { isNative } from '../lib/platform';
import { useAttachment, useAttachments, useObjectUrl } from '../hooks/useAttachments';
import { useUI } from '../state/ui';
import { Modal } from './Modal';
import { CameraIcon, CloseIcon, FileIcon, HandwritingIcon, ImageIcon, OpenExternalIcon, PaperclipIcon, PencilIcon, ShareIcon, TextIcon, TrashIcon } from './Icons';
import { canReadHandwriting } from '../lib/handwriting';

/**
 * The hidden file inputs behind "Photo", "Camera" and "File", and the work of
 * adding what was picked to a task. `inputs` must be rendered somewhere.
 */
export function useAttachPicker(taskId: string) {
  const { showToast } = useUI();
  const [busy, setBusy] = useState(false);
  const photos = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);

  const add = async (list: FileList | null, input: HTMLInputElement) => {
    const picked = list ? Array.from(list) : [];
    // Let the same file be picked again later.
    input.value = '';
    if (!picked.length) return;
    setBusy(true);
    const ready: PreparedFile[] = [];
    const tooBig: string[] = [];
    try {
      for (const f of picked) {
        try {
          ready.push(await prepareFile(f));
        } catch (e) {
          if (e instanceof AttachmentTooBigError) tooBig.push(e.fileName);
          else throw e;
        }
      }
      if (ready.length) await addAttachments(taskId, ready);
      if (tooBig.length) showToast(`${tooBig.join(', ')} ${tooBig.length === 1 ? 'is' : 'are'} over ${formatSize(MAX_ATTACHMENT_BYTES)} and wasn't added.`);
      else if (ready.length > 1) showToast(`Attached ${ready.length} files`);
    } catch {
      showToast("Couldn't attach that file. Try again, or pick a smaller one.");
    } finally {
      setBusy(false);
    }
  };

  const inputs = (
    <span hidden>
      <input ref={photos} type="file" accept="image/*" multiple onChange={(e) => void add(e.target.files, e.target)} aria-hidden="true" tabIndex={-1} />
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => void add(e.target.files, e.target)}
        aria-hidden="true"
        tabIndex={-1}
      />
      <input ref={files} type="file" multiple onChange={(e) => void add(e.target.files, e.target)} aria-hidden="true" tabIndex={-1} />
    </span>
  );

  return {
    inputs,
    busy,
    pickPhotos: () => photos.current?.click(),
    takePhoto: () => camera.current?.click(),
    pickFiles: () => files.current?.click(),
  };
}

/** Write by hand / Photo / Camera / File buttons. */
export function AttachButtons({ taskId }: { taskId: string }) {
  const picker = useAttachPicker(taskId);
  const { openDialog } = useUI();
  return (
    <div className="attach-buttons">
      {picker.inputs}
      <button type="button" className="chip" onClick={() => openDialog({ kind: 'ink', taskId })}>
        <HandwritingIcon size={15} /> Write by hand
      </button>
      <button type="button" className="chip" onClick={picker.pickPhotos} disabled={picker.busy}>
        <ImageIcon size={15} /> Photo
      </button>
      {isNative && (
        <button type="button" className="chip" onClick={picker.takePhoto} disabled={picker.busy}>
          <CameraIcon size={15} /> Camera
        </button>
      )}
      <button type="button" className="chip" onClick={picker.pickFiles} disabled={picker.busy}>
        <FileIcon size={15} /> File
      </button>
      {picker.busy && <span className="muted small">Adding…</span>}
    </div>
  );
}

/** The thumbnails of a task's attachments; tapping one opens it. */
export function AttachmentGrid({ attachments, readOnly }: { attachments: Attachment[]; readOnly?: boolean }) {
  if (!attachments.length) return null;
  return (
    <div className="attachment-grid">
      {attachments.map((a) => (
        <AttachmentTile key={a.id} att={a} readOnly={readOnly} />
      ))}
    </div>
  );
}

function AttachmentTile({ att, readOnly }: { att: Attachment; readOnly?: boolean }) {
  const { openDialog } = useUI();
  const image = canPreview(att.type);
  const url = useObjectUrl(image ? att : null);
  const remove = () =>
    openDialog({
      kind: 'confirm',
      title: 'Remove this attachment?',
      message: `${att.name} will be deleted from this phone.`,
      confirmLabel: 'Remove',
      danger: true,
      onConfirm: () => deleteAttachment(att.id),
    });
  return (
    <div className={`attachment-tile${image ? ' image' : ''}${att.ink ? ' ink' : ''}`}>
      <button type="button" className="attachment-open" onClick={() => openDialog({ kind: 'attachment', id: att.id })} aria-label={`Open ${att.name}`}>
        {image ? (
          url ? <img src={url} alt="" draggable={false} /> : <span className="attachment-placeholder" />
        ) : (
          <span className="attachment-file">
            <span className="attachment-badge">{fileBadge(att.name, att.type)}</span>
            <span className="attachment-name">{att.name}</span>
            <span className="muted small">{formatSize(att.size)}</span>
          </span>
        )}
      </button>
      {att.ink && (
        <span className="attachment-ink-badge" aria-hidden="true">
          <HandwritingIcon size={13} />
        </span>
      )}
      {!readOnly && (
        <button type="button" className="attachment-remove" onClick={remove} aria-label={`Remove ${att.name}`}>
          <CloseIcon size={12} />
        </button>
      )}
    </div>
  );
}

/** The Attachments section of the task editor: thumbnails, then the buttons to add more. */
export function AttachmentsField({ taskId, list, readOnly }: { taskId: string; list: List | undefined; readOnly: boolean }) {
  const attachments = useAttachments(taskId) ?? [];
  const sync = useAttachmentSyncStatus();
  const cloud = !!list && locationOf(list) !== 'local';
  // Nothing to show, unless the cloud is refusing attachments: then say so even here, where they can't arrive.
  if (readOnly && !attachments.length && !(cloud && sync.refused)) return null;
  return (
    <div className="field attachments-field">
      <span className="field-label">
        <PaperclipIcon size={16} /> Attachments {attachments.length > 0 && <span className="muted">{attachments.length}</span>}
      </span>
      <AttachmentGrid attachments={attachments} readOnly={readOnly} />
      {!readOnly && <AttachButtons taskId={taskId} />}
      {list && cloud && <CloudNote list={list} attachments={attachments} />}
    </div>
  );
}

/** Under the attachments of a Cloud list's task: who has them, and which ones stay on this phone. */
function CloudNote({ list, attachments }: { list: List; attachments: Attachment[] }) {
  const status = useAttachmentSyncStatus();
  if (locationOf(list) === 'local') return null;
  const big = attachments.filter((a) => !syncsToCloud(a)).map((a) => `“${a.name}”`);
  if (status.refused) {
    return (
      <span className="muted small" role="status">
        The cloud refused attachments, so they can't be shared or brought here yet. If you just published the security rules, this clears by
        itself within a few minutes (or reload the page). Otherwise publish the latest rules in Firebase (Firestore Database → Rules).
      </span>
    );
  }
  if (big.length) {
    const one = big.length === 1;
    return (
      <span className="muted small">
        {big.join(', ')} {one ? 'is' : 'are'} over {SYNC_LIMIT_TEXT}, so {one ? 'it stays' : 'they stay'} on this phone and {one ? "isn't" : "aren't"} shared.
      </span>
    );
  }
  return sharedWith(list) > 0 && attachments.length > 0 ? <span className="muted small">Everyone in this list sees these attachments.</span> : null;
}

/** Full-size view of one attachment, with Open in another app, Share and Remove. */
export function AttachmentViewer({ id, readOnly }: { id: string; readOnly?: boolean }) {
  const { closeDialog, openDialog } = useUI();
  const att = useAttachment(id);
  const image = !!att && canPreview(att.type);
  const url = useObjectUrl(image ? att : null);
  const [zoomed, setZoomed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // Shown in the viewer: a toast would be hidden behind it.
  const [problem, setProblem] = useState<string | null>(null);

  if (att === undefined) return null;
  if (att === null) {
    return (
      <Modal title="Attachment" onClose={closeDialog}>
        <p>This attachment was removed.</p>
      </Modal>
    );
  }

  const run = async (fn: (a: Attachment) => Promise<unknown>) => {
    try {
      await fn(att);
    } catch {
      setProblem("Couldn't hand the file to another app.");
    }
  };

  const ink = !!att.ink && !readOnly;
  let footer: ReactNode = ink ? (
    <>
      <button type="button" className="btn" onClick={() => openDialog({ kind: 'ink', taskId: att.taskId, attachmentId: att.id })}>
        <PencilIcon size={16} /> Edit
      </button>
      {canReadHandwriting && (
        <button type="button" className="btn" onClick={() => openDialog({ kind: 'ink', taskId: att.taskId, attachmentId: att.id, toText: true })}>
          <TextIcon size={16} /> To text
        </button>
      )}
      {isNative && (
        <button type="button" className="btn" onClick={() => void run(shareAttachment)}>
          <ShareIcon size={16} /> Share
        </button>
      )}
      <button type="button" className="btn danger-text" onClick={() => setConfirming(true)} aria-label="Remove" title="Remove">
        <TrashIcon size={16} />
      </button>
    </>
  ) : (
    <>
      <button type="button" className="btn" onClick={() => void run(openElsewhere)}>
        <OpenExternalIcon size={16} /> {isNative ? 'Open with…' : 'Download'}
      </button>
      {isNative && (
        <button type="button" className="btn" onClick={() => void run(shareAttachment)}>
          <ShareIcon size={16} /> Share
        </button>
      )}
      {!readOnly && (
        <button type="button" className="btn danger-text" onClick={() => setConfirming(true)}>
          <TrashIcon size={16} /> Remove
        </button>
      )}
    </>
  );
  if (confirming) {
    footer = (
      <>
        <span className="viewer-confirm">Remove from this phone?</span>
        <button type="button" className="btn" onClick={() => setConfirming(false)}>
          Keep
        </button>
        <button
          type="button"
          className="btn danger"
          onClick={async () => {
            await deleteAttachment(att.id);
            closeDialog();
          }}
        >
          Remove
        </button>
      </>
    );
  }

  return (
    <Modal title={att.name} onClose={closeDialog} className="attachment-viewer" footer={footer}>
      {image ? (
        <div className={`viewer-stage${zoomed ? ' zoomed' : ''}`}>
          {url && (
            <img
              src={url}
              alt={att.name}
              onClick={() => setZoomed((z) => !z)}
              title={zoomed ? 'Tap to fit' : 'Tap to see full size'}
              draggable={false}
            />
          )}
        </div>
      ) : (
        <div className="viewer-file">
          <span className="attachment-badge large">{fileBadge(att.name, att.type)}</span>
          <strong>{att.name}</strong>
          <span className="muted">
            {formatSize(att.size)}
            {att.type ? ` · ${att.type}` : ''}
          </span>
          <p className="muted small">{isNative ? 'Open it with one of the apps on your phone.' : 'Download it to open it.'}</p>
        </div>
      )}
      {problem && <p className="viewer-problem">{problem}</p>}
      <p className="muted small viewer-meta">
        Added {new Date(att.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
        {att.width && att.height ? ` · ${att.width}×${att.height}` : ''} · {formatSize(att.size)}
      </p>
    </Modal>
  );
}
