import type { BlueOffer } from './ndjson';
/** A form the customer sent, on the message that sent it. */
export interface BlueSubmission {
    offerId: string;
    title: string;
    /** What was sent, by the form's own labels, only while Blue keeps the request. */
    values?: {
        label: string;
        value: string;
    }[];
}
/** A course the bot is having made, or has made, for this customer. */
export interface BlueCourse {
    state?: 'making' | 'ready' | 'refused' | 'failed' | (string & {});
    /** What the course is about; there once its subject has been checked. */
    card?: {
        title: string;
        description?: string;
        category?: string;
        image?: string;
        createdAt?: string;
    };
    /** How far along it is while it is being made: `step`, from 0 to `of`. */
    progress?: {
        step: number;
        of: number;
    };
    /** Not moving as it should: 'waiting' to start, or 'slow'. */
    delay?: 'waiting' | 'slow' | (string & {});
    /** Why it was turned down: 'off_topic' or 'nothing_in_documents'. */
    refused?: 'off_topic' | 'nothing_in_documents' | (string & {});
    /** The course's own page, open to anyone with the address. */
    page?: string;
}
/** What became of a sent form, on the bot's reply to it. */
export interface BlueOfferResult {
    offerId: string;
    /** 'sent', 'running' while someone or something works on it, then 'done' or 'failed'. */
    status: 'sent' | 'running' | 'done' | 'failed' | (string & {});
    /** How it ended, in the bot's words; already part of the reply's `text`. */
    outcome?: string;
    link?: string;
    /** A look-up found something, and when. What it found is never kept with the chat. */
    lookup?: {
        at: string;
    };
    course?: BlueCourse;
    /** With a `course` you draw as a card: the words to show above it in place of the reply's `text` ("" for the card alone). */
    withCard?: string;
}
/** An offer the app can show and press: never one the bot asks for in the chat itself (`inChat`), whose press is always refused. */
export declare function pressable(offer: unknown): offer is BlueOffer;
export declare function readSubmission(value: unknown): BlueSubmission | undefined;
export declare function readOfferResult(value: unknown): BlueOfferResult | undefined;
