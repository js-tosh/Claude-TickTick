/**
 * Handing an attachment to the rest of the phone: open it in another app
 * (gallery, PDF viewer…) or share it. In a browser it is downloaded instead.
 */
import type { Attachment } from '../db/types';
import { bufferToBase64, guessType, safeFileName } from './attachments';
import { FocusAlarm } from './focusAlarmPlugin';
import { isNative } from './platform';

export type OpenResult = 'opened' | 'shared' | 'downloaded' | 'cancelled';

function download(a: Attachment) {
  const url = URL.createObjectURL(new Blob([a.data], { type: a.type || 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = safeFileName(a.name);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Write the attachment to the app's cache, where other apps can be given it. */
async function toCacheFile(a: Attachment): Promise<string> {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const written = await Filesystem.writeFile({
    path: `attachments/${a.id}/${safeFileName(a.name)}`,
    data: bufferToBase64(a.data),
    directory: Directory.Cache,
    recursive: true,
  });
  return written.uri;
}

async function shareUri(uri: string, name: string): Promise<OpenResult> {
  const { Share } = await import('@capacitor/share');
  try {
    await Share.share({ title: name, files: [uri], dialogTitle: 'Send or save' });
    return 'shared';
  } catch (e) {
    if (e instanceof Error && /cancel/i.test(e.message)) return 'cancelled';
    throw e;
  }
}

/** Open in another app; if no app opens this kind of file, offer the share sheet instead. */
export async function openElsewhere(a: Attachment): Promise<OpenResult> {
  if (!isNative) {
    download(a);
    return 'downloaded';
  }
  const uri = await toCacheFile(a);
  try {
    await FocusAlarm.openFile({ uri, mime: a.type || guessType(a.name) || '*/*' });
    return 'opened';
  } catch (e) {
    if ((e as { code?: string })?.code === 'NO_APP') return shareUri(uri, a.name);
    throw e;
  }
}

export async function shareAttachment(a: Attachment): Promise<OpenResult> {
  if (!isNative) {
    download(a);
    return 'downloaded';
  }
  return shareUri(await toCacheFile(a), a.name);
}
