// The customer's files in a transcript come with a link that works for about 15 minutes. A chat
// left open longer would show broken pictures, so shortly before the links run out the library reads
// the conversation back once and puts the new ones in place, on the entries the app already holds:
// once for each file, never over and over. A transcript read again starts afresh. Not in server
// mode, whose handles live for one request.
import type { ReadBack, TranscriptEntry } from './shapes';
import { filesOf } from './shapes';
import { Clock } from './stream';
import type { BlueTransport } from './transport';

/** How long before the links run out they are asked for again. */
export const RENEW_BEFORE_MS = 60_000;
/** Bounds for the wait, so a device whose own clock is wrong neither asks at once nor too late. */
export const RENEW_MIN_MS = 60_000;
export const RENEW_MAX_MS = 14 * 60_000;

export class FileLinks {
  private timer: unknown = null;
  private untrack: (() => void) | null = null;

  constructor(
    private readonly transport: BlueTransport,
    private readonly clock: Clock,
    private readonly read: () => Promise<ReadBack>
  ) {}

  /** Watches a transcript's links in place of the one before. */
  watch(entries: readonly TranscriptEntry[]): void {
    this.stop();
    if (this.transport.serverMode || this.transport.isDisposed) return;
    const held = entries.filter((e) => e.files?.some((f) => f.url && f.expiresAt));
    const ends = held.flatMap((e) => e.files!.flatMap((f) => (f.url && f.expiresAt ? [Date.parse(f.expiresAt)] : []))).filter((at) => !Number.isNaN(at));
    if (!ends.length) return;
    const wait = Math.min(...ends) - this.clock.now() - RENEW_BEFORE_MS;
    this.untrack = this.transport.track({ abort: () => this.stop() });
    this.timer = this.clock.setTimeout(() => {
      this.stop();
      void this.renew(held);
    }, Math.max(RENEW_MIN_MS, Math.min(RENEW_MAX_MS, wait)));
    // Never what keeps a Node process alive.
    (this.timer as { unref?: () => void } | null)?.unref?.();
  }

  stop(): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    this.untrack?.();
    this.untrack = null;
  }

  private async renew(held: readonly TranscriptEntry[]): Promise<void> {
    let back: ReadBack;
    try {
      back = await this.read();
    } catch (_) {
      return; // The app reads the transcript again when it needs to.
    }
    for (const message of Array.isArray(back.messages) ? back.messages : []) {
      const entry = held.find((e) => e.message_id && e.message_id === message?._id);
      if (!entry) continue;
      const fresh = filesOf(message);
      entry.files!.forEach((file, i) => {
        const now = fresh[i];
        if (!now?.url || now.filename !== file.filename) return;
        file.url = now.url;
        if (now.expiresAt) file.expiresAt = now.expiresAt;
      });
    }
  }
}
