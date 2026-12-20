// Choose the AI and how carefully (model-switcher thinking spec §5): what a bot offers an app
// (GET /v1/chat/choices), the levels an app may send, and the three events that say what the
// choice did. Everything here is optional on the wire: a server that doesn't know a word sends
// nothing of it, and the library works as before.
import { isRecord } from './shapes';

/**
 * How carefully the AI answers, by the makers' own range: the library sends the word, the backend
 * maps it to each AI's own setting. A bot offers a few of them at most, up to 'high' for customers.
 */
export type BlueLevel = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export const BLUE_LEVELS: readonly BlueLevel[] = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

/** A maker's mark, for a logo beside the AI's name; a newer backend's passes through. */
export type BlueModelMark = 'google' | 'claude' | 'openai' | 'plain' | (string & {});

/** Why an answer used the AI's usual level in place of the one asked for: this chat's limit, or the bot's day. A newer backend's passes through. */
export type BlueLevelLimit = 'chat' | 'day' | (string & {});

/** One level a customer may pick: `value` is what is sent back, `word` the plain word to show. */
export interface BlueLevelChoice {
  value: BlueLevel | (string & {});
  word: string;
}

/** One AI the bot lets people choose (getChoices). */
export interface BlueModelChoice {
  /** What is sent as `model`: "m1", "m2" and so on. */
  key: string;
  /** The owner's name for it. */
  label: string;
  /** Its real name, where the owner shows real names. */
  displayName?: string;
  mark?: BlueModelMark;
  /** The levels to pick from, only when there are 2 or more. */
  levels?: BlueLevelChoice[];
  /** The level used when none is picked; none means the bot's own way. */
  defaultLevel?: BlueLevel | (string & {});
}

/**
 * sendMessage's second argument. `model` is a key from getChoices(), kept for the conversation
 * (the backend reads it on a new conversation's first message); `level` goes with this message
 * and stays for the next ones, and `null` takes the AI back to its usual level.
 */
export interface BlueSendOptions {
  model?: string;
  level?: BlueLevel | (string & {}) | null;
}

/** onAnsweredBy's argument: the AI that answered in place of the one picked. */
export interface BlueAnsweredBy {
  displayName: string;
  mark: BlueModelMark;
}

/** onLevelLimited's argument. */
export interface BlueLevelLimited {
  why: BlueLevelLimit;
}

const isText = (value: unknown): value is string => typeof value === 'string';

/**
 * GET /v1/chat/choices' body as the models, read strictly: an entry without its key and label is
 * dropped, a level without its value and word is dropped, and fewer than 2 levels is none.
 */
export function readChoices(body: unknown): BlueModelChoice[] {
  const list = isRecord(body) && Array.isArray(body.models) ? (body.models as unknown[]) : [];
  const models: BlueModelChoice[] = [];
  for (const item of list) {
    if (!isRecord(item) || !isText(item.key) || !item.key || !isText(item.label)) continue;
    const levels = (Array.isArray(item.levels) ? (item.levels as unknown[]) : []).flatMap((l): BlueLevelChoice[] =>
      isRecord(l) && isText(l.value) && l.value && isText(l.word) ? [{ value: l.value, word: l.word }] : []
    );
    models.push({
      key: item.key,
      label: item.label,
      ...(isText(item.displayName) && item.displayName ? { displayName: item.displayName } : {}),
      ...(isText(item.mark) && item.mark ? { mark: item.mark } : {}),
      ...(levels.length >= 2 ? { levels } : {}),
      ...(levels.length >= 2 && isText(item.defaultLevel) && item.defaultLevel ? { defaultLevel: item.defaultLevel } : {}),
    });
  }
  return models;
}
