// The customer's files in a transcript come with a link that works for about 15 minutes. A chat
// left open longer would show broken pictures, so shortly before the links run out the library reads
// the conversation back and puts the new ones in place, on the entries the app already holds. On a
// page and in React Native it does so for as long as the chat stays open, never while the page is
// hidden (it waits until the page is seen again) nor more than once in ten minutes. Anywhere else
// nothing says whether anyone is looking, so once. A transcript read again starts afresh. One chat
// at a time: the newest transcript of an instance takes the watch from the one before, so an app
// that never lets a chat go still makes one read at a time. A chat that is gone, or a key that is
// refused, ends it. Not in server mode, whose handles live for one request.
import type { ReadBack, TranscriptEntry } from './shapes';
import { filesOf } from './shapes';
import { Clock } from './stream';
import type { BlueTransport } from './transport';

/** How long before the links run out they are asked for again. */
export const RENEW_BEFORE_MS = 60_000;
/** Bounds for the first wait, so a device whose own clock is wrong neither asks at once nor too late. */
export const RENEW_MIN_MS = 60_000;
export const RENEW_MAX_MS = 14 * 60_000;
/** And for each one after it. */
export const RENEW_AGAIN_MIN_MS = 10 * 60_000;

/** The page, where there is one. */
const page = (): { visibilityState?: string; addEventListener?: Function; removeEventListener?: Function } | undefined => (globalThis as any).document;
/** React Native has no page, and pauses its timers while the app is in the background. */
const staysOpen = () => page() !== undefined || (globalThis as any).navigator?.product === 'ReactNative';

/** The one conversation watched, by its instance's transport. */
const watched = new WeakMap<BlueTransport, FileLinks>();

export class FileLinks {
  private timer: unknown = null;
  private untrack: (() => void) | null = null;
  private unseen: (() => void) | null = null;
  private closed = false;

  constructor(
    private readonly transport: BlueTransport,
    private readonly clock: Clock,
    private readonly read: () => Promise<ReadBack>
  ) {}

  /** Watches a transcript's links in place of the one before. */
  watch(entries: readonly TranscriptEntry[]): void {
    if (this.closed) return;
    const before = watched.get(this.transport);
    if (before !== this) before?.stop();
    watched.set(this.transport, this);
    this.wait(entries.filter((e) => e.files?.some((f) => f.url && f.expiresAt)), RENEW_MIN_MS);
  }

  /** The handle is in use again (restartListeners). */
  open(): void {
    this.closed = false;
  }

  /** The handle was let go: nothing more is watched, also by a read still on its way. */
  close(): void {
    this.closed = true;
    this.stop();
  }

  /** `missed`: the read before didn't come, so the links are old and only the least wait counts. */
  private wait(held: readonly TranscriptEntry[], least: number, missed = false): void {
    this.stop();
    if (this.closed || this.transport.serverMode || this.transport.isDisposed) return;
    const ends = held.flatMap((e) => e.files!.flatMap((f) => (f.url && f.expiresAt ? [Date.parse(f.expiresAt)] : []))).filter((at) => !Number.isNaN(at));
    if (!ends.length) return;
    const until = Math.min(...ends) - this.clock.now() - RENEW_BEFORE_MS;
    // Links just given have their time before them: when this device's clock says otherwise, the clock is wrong.
    const ms = missed ? least : until > 0 ? Math.max(least, Math.min(RENEW_MAX_MS, until)) : RENEW_MAX_MS;
    this.untrack = this.transport.track({ abort: () => this.stop() });
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      this.whenSeen(() => void this.renew(held));
    }, ms);
    // Never what keeps a Node process alive.
    (this.timer as { unref?: () => void } | null)?.unref?.();
  }

  /** Now, or once the page is seen again. */
  private whenSeen(run: () => void): void {
    const seen = page();
    if (seen?.visibilityState !== 'hidden' || !seen.addEventListener) return run();
    const look = () => {
      if (seen.visibilityState === 'hidden') return;
      this.unseen?.();
      run();
    };
    seen.addEventListener('visibilitychange', look);
    this.unseen = () => {
      seen.removeEventListener?.('visibilitychange', look);
      this.unseen = null;
    };
  }

  stop(): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    this.unseen?.();
    this.untrack?.();
    this.untrack = null;
  }

  private async renew(held: readonly TranscriptEntry[]): Promise<void> {
    const mine = this.untrack;
    let back: ReadBack | null = null;
    try {
      back = await this.read();
    } catch (error) {
      // Stopped meanwhile, or another transcript took its place.
      if (this.untrack !== mine) return;
      // The chat is gone, or the key refused: asking again changes nothing. Anything else is tried again at the next turn.
      if ([401, 403, 404].includes((error as { status?: number })?.status ?? 0)) return this.stop();
    }
    if (this.untrack !== mine) return;
    try {
      for (const message of Array.isArray(back?.messages) ? back!.messages : []) {
        const entry = held.find((e) => e.message_id && e.message_id === message?._id);
        const fresh = filesOf(message);
        entry?.files?.forEach((file, i) => {
          const now = fresh[i];
          if (!now?.url || now.filename !== file.filename) return;
          file.url = now.url;
          if (now.expiresAt) file.expiresAt = now.expiresAt;
        });
      }
    } catch (_) {
      // The app froze its messages (a store that keeps them unchangeable), so nothing can be put in place.
      return this.stop();
    }
    if (staysOpen()) this.wait(held, RENEW_AGAIN_MIN_MS, back === null);
    else this.stop();
  }
}
