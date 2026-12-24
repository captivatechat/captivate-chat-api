import type { ReadBack, TranscriptEntry } from './shapes';
import { Clock } from './stream';
import type { BlueTransport } from './transport';
/** How long before the links run out they are asked for again. */
export declare const RENEW_BEFORE_MS = 60000;
/** Bounds for the first wait, so a device whose own clock is wrong neither asks at once nor too late. */
export declare const RENEW_MIN_MS = 60000;
export declare const RENEW_MAX_MS: number;
/** And for each one after it. */
export declare const RENEW_AGAIN_MIN_MS: number;
export declare class FileLinks {
    private readonly transport;
    private readonly clock;
    private readonly read;
    private timer;
    private untrack;
    private unseen;
    private closed;
    constructor(transport: BlueTransport, clock: Clock, read: () => Promise<ReadBack>);
    /** Watches a transcript's links in place of the one before. */
    watch(entries: readonly TranscriptEntry[]): void;
    /** The handle is in use again (restartListeners). */
    open(): void;
    /** The handle was let go: nothing more is watched, also by a read still on its way. */
    close(): void;
    /** `missed`: the read before didn't come, so the links are old and only the least wait counts. */
    private wait;
    /** Now, or once the page is seen again. */
    private whenSeen;
    stop(): void;
    private renew;
}
