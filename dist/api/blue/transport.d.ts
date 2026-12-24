import { BlueCall } from './words';
import { BlueDraw } from './layout';
/** How an answer is read: picked before the POST goes out, since a sent POST can't be read again (§2.3). */
export type BlueStreamMode = 'auto' | 'fetch' | 'xhr' | 'whole';
/**
 * Where the user's secrets are kept: `{ get, set, remove }`, or localStorage's and React Native's
 * AsyncStorage's own `{ getItem, setItem, removeItem }`, each call possibly a Promise.
 */
export type BlueStorage = {
    get(name: string): string | null | undefined | Promise<string | null | undefined>;
    set(name: string, value: string): void | Promise<void>;
    remove(name: string): void | Promise<void>;
} | {
    getItem(name: string): string | null | undefined | Promise<string | null | undefined>;
    setItem(name: string, value: string): void | Promise<void>;
    removeItem(name: string): void | Promise<void>;
};
/** Blue mode's options (§1.1), all optional, beside core's tunables in CaptivateChatAPIOptions. */
export interface BlueOptions {
    /** The backend's address; `prod` and `dev` have defaults. */
    blueUrl?: string;
    /** A fetch to use in place of the global one: expo/fetch, Electron's net.fetch or a polyfill. */
    fetch?: (input: string, init?: any) => Promise<any>;
    /** How answers are read: "auto" (the default) picks by the runtime. */
    stream?: BlueStreamMode;
    /** Where each user's secret is kept; localStorage or memory without it. */
    storage?: BlueStorage;
    /** A secure random source, where crypto.getRandomValues is missing (React Native: expo-crypto). */
    randomValues?: (bytes: Uint8Array) => Uint8Array;
    /** The user's secret from the app's own server, the same on every device (§2.6). */
    userSecret?: (userId: string) => string | Promise<string>;
    /**
     * What the app draws under its answers (sdk-parity spec §3.1): 'visuals' (tables, cards, steps,
     * plan cards, places, videos, diagrams), 'layout' (the answer box and the questions to ask
     * next), 'form-kinds' (a form's date and time, pick several, stepper and rating fields as their
     * own kinds, not plain boxes). None by default: answers are as they were. Changed by
     * configure(), from each conversation's next send and read-back.
     */
    draws?: BlueDraw[];
}
/** The backend's address per mode: Blue's BLUE_BACKEND_PUBLIC_URL in its wrangler.jsonc (§7). */
export declare const BLUE_URLS: {
    readonly prod: "https://vienna-blue-backend.prod.captivat.io";
    readonly dev: "https://vienna-blue-backend.dev.captivat.io";
};
/** Every call but a send's stream and a start waits this long, a press too (gaps G16). */
export declare const CALL_MS = 30000;
/** What Blue mode throws and gives onError: §1.2's words, the status, and what the refusal said beyond words. */
export interface BlueError extends Error {
    /** The HTTP status; none when the backend couldn't be reached or the call ran out of time. */
    status?: number;
    /** §1.2's words, for the app user. */
    errorDesc: string;
    /** The body's `error.code`. */
    code?: string;
    /** A 429's Retry-After, in seconds. */
    retryAfter?: number;
    /** The names of a refused form's fields. */
    fields?: string[];
    /** What is wrong with each of them, by its name, in Blue's words for the customer ("Please enter an email address, …"). */
    fieldWords?: Record<string, string>;
    /**
     * On a press that can't go through now (its form closed, look-ups switched off, a limit): Blue's own
     * sentence for the customer, with the business's advice on what to do instead when it gave some.
     * Kept apart from `errorDesc`, whose words never change.
     */
    customerWords?: string;
}
/** What a refusal said beyond its status. */
type Refusal = Pick<BlueError, 'code' | 'retryAfter' | 'fields' | 'fieldWords' | 'customerWords'>;
/** An Error in core's buildHttpError shape, with §1.2's words where core puts the body. */
export declare function blueError(words: string, refusal?: {
    status?: number;
    statusText?: string;
} & Refusal): BlueError;
/** Retry-After as seconds: a number, or an HTTP date. */
export declare function retryAfterOf(value: string | null | undefined, now?: number): number | undefined;
export declare const DISPOSED = "This CaptivateChatAPI instance has been disposed. Create a new one.";
export interface BlueRequest {
    /** What the call is, for its refusal's words. */
    call: BlueCall;
    /** Sent as JSON. */
    body?: unknown;
    /** The user's secret, as X-Blue-Conversation; in server mode the user's ID, as X-Blue-User. */
    secret?: string;
    /** How long the whole call may take; CALL_MS by default. */
    timeoutMs?: number;
    /** A send with files, for its 413's words. */
    withFiles?: boolean;
    /** A call no user is bound to (GET /v1/chat/choices): a server key sends no X-Blue-User with it. */
    noUser?: boolean;
}
/** What downloadTranscript asks for. */
export type BlueTranscriptFormat = 'pdf' | 'md';
/** A conversation as a file: an ArrayBuffer for a PDF, text for the rest; both fit `new Blob([data], { type })`. */
export interface BlueTranscriptFile {
    /** Its name with its extension, as Blue names it. */
    fileName: string;
    /** Its media type: "application/pdf", "text/markdown" or "text/plain". */
    type: string;
    data: ArrayBuffer | string;
}
export type Logger = {
    log: (...args: any[]) => void;
    warn: (...args: any[]) => void;
};
export declare class BlueTransport {
    readonly apiKey: string;
    readonly mode: 'prod' | 'dev';
    /**
     * Server mode (first-channels-server-key-spec §3.1): a whole vbk_ key on the app's own server.
     * Every call names its user by X-Blue-User where app mode sends the user's secret, and nothing
     * is kept on the machine.
     */
    readonly serverMode: boolean;
    private options;
    private disposed;
    private readonly inFlight;
    private readonly warned;
    readonly logger: Logger;
    constructor(apiKey: string, mode: 'prod' | 'dev', options: BlueOptions, logger: Logger, serverMode?: boolean);
    /** Takes the Blue members of the options; anything left out keeps its value. */
    configure(options?: BlueOptions): void;
    /** The options as they stand, for the reader and the user's secret. */
    get settings(): Readonly<BlueOptions>;
    /** What the app draws, as configured: [] by default. */
    get draws(): readonly BlueDraw[];
    get baseUrl(): string;
    get isDisposed(): boolean;
    /** `count` secure random bytes. */
    randomBytes(count: number): Uint8Array;
    /**
     * The only headers Blue's preflight allows: Authorization, Content-Type and X-Blue-Conversation
     * (§2.3); in server mode X-Blue-User, the user's ID, in place of the secret, on every call.
     */
    headers(secret?: string, json?: boolean, noUser?: boolean): Record<string, string>;
    /** The fetch to call: the option's, else the runtime's. */
    get fetchImpl(): ((input: string, init?: any) => Promise<any>) | undefined;
    /**
     * One call and its answer read whole, within its time. Resolves with the body as JSON
     * (undefined when empty); rejects with a BlueError in §1.2's words, never sending it again.
     */
    request<T = any>(method: string, path: string, request: BlueRequest): Promise<T>;
    /** A file of Blue's (GET), named and typed by its answer's headers: a PDF as bytes, anything else as text. */
    download(path: string, request: BlueRequest): Promise<BlueTranscriptFile>;
    /** One call and its answer's body, read by `read` within the call's time; a failure to reach Blue in §1.2's words. */
    private call;
    /** A refusal as a BlueError, with the developer's console line when the key was refused. */
    refused(response: {
        status: number;
        statusText?: string;
        headers?: {
            get(name: string): string | null;
        };
    }, text: string, request: BlueRequest): BlueError;
    /** A console warning for the developer, once per instance. */
    warnOnce(name: string, words: string): void;
    /** Counts a call made outside request() (an answer's stream) among those dispose() ends; gives back its untrack. */
    track(handle: {
        abort(): void;
    }): () => void;
    /** Aborts every call in flight; later calls refuse. */
    dispose(): void;
}
export {};
