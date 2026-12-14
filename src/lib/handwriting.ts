/**
 * Turning a handwritten page into text, on the phone. The page is cut into
 * lines of writing (lib/ink.ts), each line is read by the recognizer, and the
 * lines are joined. The first time a language is used its recognition pack
 * (about 20 MB) is downloaded; after that it works offline.
 */
import type { InkLanguage } from '../state/settings';
import { Handwriting } from './handwritingPlugin';
import { linesForRecognizer, type InkDoc } from './ink';
import { isNative } from './platform';

export const INK_LANGUAGES: { id: InkLanguage; label: string; name: string; tag: string }[] = [
  { id: 'en', label: 'English', name: 'English', tag: 'en-US' },
  { id: 'es', label: 'Español', name: 'Spanish', tag: 'es-ES' },
];

/** Only the Android app has the recognizer. */
export const canReadHandwriting = isNative;

export type ReadStage = 'checking' | 'downloading' | 'reading';

export class HandwritingError extends Error {
  constructor(
    message: string,
    public readonly reason: 'download' | 'read' | 'unavailable',
  ) {
    super(message);
    this.name = 'HandwritingError';
  }
}

function language(lang: InkLanguage) {
  return INK_LANGUAGES.find((l) => l.id === lang) ?? INK_LANGUAGES[0];
}

/** Read a page; '' when there is no writing on it. */
export async function readHandwriting(doc: InkDoc, lang: InkLanguage, onStage: (stage: ReadStage) => void = () => undefined): Promise<string> {
  const lines = linesForRecognizer(doc);
  if (!lines.length) return '';
  if (!canReadHandwriting) throw new HandwritingError('Turning handwriting into text works in the Android app.', 'unavailable');
  const { tag, name } = language(lang);
  onStage('checking');
  let downloaded = false;
  try {
    downloaded = (await Handwriting.modelStatus({ language: tag })).downloaded;
  } catch (e) {
    throw new HandwritingError(`${name} handwriting can't be read on this phone (${message(e)}).`, 'unavailable');
  }
  if (!downloaded) {
    onStage('downloading');
    try {
      await Handwriting.downloadModel({ language: tag });
    } catch {
      throw new HandwritingError(`Couldn't download the ${name} handwriting pack. Connect to the internet and try again; it's needed only once.`, 'download');
    }
  }
  onStage('reading');
  try {
    const { texts } = await Handwriting.recognize({ language: tag, lines });
    return joinLines(texts);
  } catch (e) {
    throw new HandwritingError(`The handwriting couldn't be read (${message(e)}).`, 'read');
  }
}

/** The recognized lines as one text, without empty lines. */
export function joinLines(texts: string[]): string {
  return texts
    .map((t) => t.trim())
    .filter(Boolean)
    .join('\n');
}

/** Text to add after a task's notes: on its own paragraph. */
export function appendToNotes(notes: string, text: string): string {
  const add = text.trim();
  if (!add) return notes;
  const base = notes.replace(/\s+$/, '');
  return base ? `${base}\n\n${add}` : add;
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
