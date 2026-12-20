/**
 * How carefully the AI answers, by the makers' own range: the library sends the word, the backend
 * maps it to each AI's own setting. A bot offers a few of them at most, up to 'high' for customers.
 */
export type BlueLevel = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export declare const BLUE_LEVELS: readonly BlueLevel[];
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
/**
 * GET /v1/chat/choices' body as the models, read strictly: an entry without its key and label is
 * dropped, a level without its value and word is dropped, and fewer than 2 levels is none.
 */
export declare function readChoices(body: unknown): BlueModelChoice[];
