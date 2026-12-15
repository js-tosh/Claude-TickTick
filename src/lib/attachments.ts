/**
 * Photos and files on tasks: preparing a picked file for storage, and small
 * helpers for showing one. Storage itself is in db/attachments.ts.
 */

import type { InkDoc } from './ink';

/** Bigger files are refused: they would make the phone's database and backups heavy. */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
/**
 * Photos are scaled down so their longest side is at most this many pixels: still sharp on a
 * phone, and small enough (well under 1 MB) to share through the cloud's free plan.
 */
export const MAX_IMAGE_SIDE = 2048;
/** Photos smaller than this (and within MAX_IMAGE_SIDE) are kept exactly as they are. */
const KEEP_IMAGE_BYTES = 1024 * 1024;
const JPEG_QUALITY = 0.82;

export interface PreparedFile {
  /** Only when the id must be known beforehand (a page written in the handwriting popup). */
  id?: string;
  name: string;
  type: string;
  data: ArrayBuffer;
  width?: number;
  height?: number;
  /** A handwritten page's strokes. */
  ink?: InkDoc;
}

export class AttachmentTooBigError extends Error {
  constructor(public readonly fileName: string) {
    super(`${fileName} is bigger than ${formatSize(MAX_ATTACHMENT_BYTES)}.`);
    this.name = 'AttachmentTooBigError';
  }
}

export function isImage(type: string): boolean {
  return /^image\/(jpeg|png|gif|webp|bmp|avif|heic|heif)$/i.test(type);
}

/** Images a WebView can show inline (HEIC usually can't, so it opens in another app). */
export function canPreview(type: string): boolean {
  return /^image\/(jpeg|png|gif|webp|bmp|avif)$/i.test(type);
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** A short label for a file's kind, from its type or extension: PDF, DOC, ZIP… */
export function fileBadge(name: string, type: string): string {
  const ext = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1];
  if (ext) return ext.toUpperCase();
  if (type.includes('pdf')) return 'PDF';
  if (type.startsWith('image/')) return 'IMG';
  if (type.startsWith('audio/')) return 'AUDIO';
  if (type.startsWith('video/')) return 'VIDEO';
  return 'FILE';
}

/** A file name that is safe to write to the phone's storage. */
export function safeFileName(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^\.+/, '').trim();
  return clean.slice(-120) || 'attachment';
}

/** Width × height that fit within `max` on the longest side, keeping the shape. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const side = Math.max(width, height);
  if (side <= max) return { width, height };
  const scale = max / side;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Read a picked file. Large photos are scaled down and saved as JPEG so a
 * few dozen photos don't fill the phone; small images and other files are
 * kept exactly. Throws AttachmentTooBigError for files over the limit.
 */
export async function prepareFile(file: File): Promise<PreparedFile> {
  const type = file.type || guessType(file.name);
  const name = file.name || 'attachment';
  if (isImage(type) && canPreview(type) && !/gif/i.test(type)) {
    const scaled = await scaleImage(file, type).catch(() => null);
    if (scaled) return { name: scaled.renamed ? jpegName(name) : name, ...scaled.file };
  }
  if (file.size > MAX_ATTACHMENT_BYTES) throw new AttachmentTooBigError(name);
  return { name, type, data: await file.arrayBuffer() };
}

async function scaleImage(file: File, type: string): Promise<{ file: Omit<PreparedFile, 'name'>; renamed: boolean } | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  // Turned the way the camera meant (EXIF orientation), so the saved copy isn't sideways. A very
  // big photo may not fit in memory at full size: then let the decoder scale it down as it reads.
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() =>
    createImageBitmap(file, { imageOrientation: 'from-image', resizeWidth: MAX_IMAGE_SIDE, resizeQuality: 'high' }),
  );
  try {
    const { width, height } = bitmap;
    if (file.size <= KEEP_IMAGE_BYTES && Math.max(width, height) <= MAX_IMAGE_SIDE) {
      return { file: { type, data: await file.arrayBuffer(), width, height }, renamed: false };
    }
    const size = fitWithin(width, height, MAX_IMAGE_SIDE);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    // JPEG has no transparency: put PNGs on white rather than black.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
    if (!blob) return null;
    // Re-encoding can make an already small file bigger; keep the original then.
    if (blob.size >= file.size && file.size <= MAX_ATTACHMENT_BYTES && Math.max(width, height) <= MAX_IMAGE_SIDE) {
      return { file: { type, data: await file.arrayBuffer(), width, height }, renamed: false };
    }
    return { file: { type: 'image/jpeg', data: await blob.arrayBuffer(), ...size }, renamed: !/jpe?g/i.test(type) };
  } finally {
    bitmap.close();
  }
}

function jpegName(name: string): string {
  return name.replace(/\.[a-z0-9]{1,5}$/i, '') + '.jpg';
}

const TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  pdf: 'application/pdf',
  txt: 'text/plain',
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
};

/** Some pickers hand over files without a type; guess it from the extension. */
export function guessType(name: string): string {
  const ext = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toLowerCase();
  return (ext && TYPES[ext]) || '';
}

// ---- base64, for backups and for handing a file to another app ----------------------------

export function bufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let out = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    out += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(out);
}

export function base64ToBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}
