import { registerPlugin } from '@capacitor/core';
import type { RecognizerLine } from './ink';

/** JS side of android/app/src/main/java/com/family/tasks/HandwritingPlugin.java (Android only). */
export interface HandwritingPlugin {
  modelStatus(options: { language: string }): Promise<{ downloaded: boolean }>;
  /** Needs the internet once per language. */
  downloadModel(options: { language: string }): Promise<void>;
  deleteModel(options: { language: string }): Promise<void>;
  /** One text per line, in the order given. */
  recognize(options: { language: string; lines: RecognizerLine[] }): Promise<{ texts: string[] }>;
}

export const Handwriting = registerPlugin<HandwritingPlugin>('Handwriting');
