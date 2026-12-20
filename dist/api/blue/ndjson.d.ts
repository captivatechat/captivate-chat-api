import { BlueOfferField } from './forms';
import { BlueStage } from './layout';
import type { BlueLevelLimit, BlueModelMark } from './models';
import { BlueVisual } from './visuals';
/** One line's cap, in UTF-8 bytes (gaps G15). */
export declare const LINE_MAX_BYTES = 1048576;
/**
 * A source of an answer, by the backend's number. Since sources-at-end the final text carries no
 * `[n]` markers: the number is what a visual's `cite` and the footer name.
 */
export interface BlueSource {
    number: number;
    /** The document's readable title; null for an internal document. */
    title: string | null;
    /** The PDF page the passage starts on, when known. */
    page?: number;
    /** The start of the cited passage, at most about 240 characters. */
    excerpt?: string;
    /** A web page's address (http or https), never an uploaded file's. */
    url?: string;
    /** The passage holds words the owner edited: the edit's day, YYYY-MM-DD ("Edited by the owner on 4 Nov 2026"). */
    edited?: string;
    /** The words that edit replaced, as plain words (at most 240 characters), where the bot shows them ("See the earlier wording"). */
    was?: string;
    /** The document's kept pictures for this passage; only on a source with a title. */
    pictures?: BluePicture[];
}
/** A document's kept picture, under the source that cites its passage. */
export interface BluePicture {
    /** Blue's reference for it. */
    ref: string;
    title: string;
    /** Its kept size, in pixels. */
    width: number;
    height: number;
    /** Its public address, when Blue gives one. */
    url?: string;
    /** Its short label ("Gold · Level 3"), drawn on the picture's corner; none on a document read before labels. */
    badge?: string;
}
/** One of the bot's forms offered under an answer, as the backend sends it. */
export interface BlueOffer {
    id: string;
    /**
     * A form's fields. The newer kinds (date_time, multi_choice, stepper, rating) come only while
     * the app draws 'form-kinds'; else the backend sends them as plain boxes.
     */
    fields?: BlueOfferField[];
    [field: string]: unknown;
}
/**
 * What POST /v1/chat streams for an app key: Blue's PublishedChatEvent, less `verification`
 * (a signed-in person's only) and `handoff` (a website's only). The backend's order is
 * conversation, step, lead/delta/reset, sources, visuals, text, next, offer, choices, done;
 * `stopped` and `error` end an answer too. `lead`, text's `lead` and `next` come only to an app
 * that draws the layout, `visuals` only to one that draws visuals (sdk-parity spec §1).
 * `model_gone` and `answered_by` come only to an app with an onModelGone or onAnsweredBy listener
 * (`accepts` "models"), `level_limited` only to one with onLevelLimited ("levels").
 */
export type BlueStreamEvent = {
    type: 'conversation';
    conversationId: string;
} | {
    type: 'step';
    label: string;
    stage?: BlueStage | (string & {});
} | {
    type: 'delta';
    text: string;
} | {
    type: 'reset';
} | {
    type: 'lead';
} | {
    type: 'sources';
    sources: BlueSource[];
} | {
    type: 'visuals';
    visuals: BlueVisual[];
} | {
    type: 'text';
    text: string;
    lead?: true;
} | {
    type: 'next';
    questions: string[];
} | {
    type: 'offer';
    offer: BlueOffer;
} | {
    type: 'choices';
    choices: string[];
} | {
    type: 'stopped';
} | {
    type: 'done';
} | {
    type: 'error';
    message: string;
    down?: boolean;
} | {
    type: 'model_gone';
} | {
    type: 'answered_by';
    displayName: string;
    mark: BlueModelMark;
} | {
    type: 'level_limited';
    why: BlueLevelLimit;
};
/** Why a stream's lines broke it. */
export type LineProblem = 'line-too-long' | 'not-json';
/** What a piece of the body gave: its events, and the problem that broke the stream, if any. */
export interface LinesRead {
    events: BlueStreamEvent[];
    problem?: LineProblem;
}
export interface LineReader {
    /** The events of the lines this piece completes; the partial tail is kept for the next. */
    lines(chunk: string): LinesRead;
    /** The body ended: a last line without "\n" is read too. */
    end(): LinesRead;
}
/** A string's length in UTF-8 bytes. */
export declare function utf8Length(text: string): number;
/** A reader for one response's body. */
export declare function lineReader(maxLineBytes?: number): LineReader;
/** Bytes to text across chunks: a character split between two chunks comes out whole with the second. */
export interface Utf8Stream {
    decode(bytes: Uint8Array): string;
    /** The body ended: a character left unfinished reads as U+FFFD. */
    end(): string;
}
/** TextDecoder with `{ stream: true }` where the runtime has one, else the library's own (Hermes has none). */
export declare function utf8Stream(): Utf8Stream;
/** A small streaming UTF-8 decoder, WHATWG's algorithm: bad bytes read as U+FFFD, as TextDecoder reads them. */
export declare function ownUtf8Stream(): Utf8Stream;
