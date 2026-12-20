// The Blue-mode fixtures in test/fixtures/blue-mode: the backend's recordings (its
// scripts/blue-mode-fixtures.mjs, copied as recorded), the hand-written cases beside them, named
// case-*, for what the backend's stub can't make, and the sdk-parity fixtures (spec §5), written
// from today's wire with the backend's own visualText and readVisuals at dev 45018020. Beside each
// stream that ends, its <name>.callbacks.json: what an app's listeners get, which Vienna's suite
// reads too (dotnet own choice 110). An sdk-parity fixture's file also says what the app draws
// (`draws`), which listeners it registers when not all seven (`listeners`), and getTranscript's
// entries (`transcript`). Any fixture's file may name the wire items it covers (`covers`, as
// contract/blue-wire.json names them), for the parity test (spec §6.2, test/blue/parity.test.ts).
// `WRITE_CALLBACKS=1 npm test -- answer.test` writes the calls again. Read from the source tree,
// since the tests run from build-test/.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { LISTENERS, ListenerName, MODEL_LISTENERS } from './answers';
import { BlueDraw, readDraws } from '../../src/api/blue/layout';

export const FIXTURES = join(__dirname, '..', '..', '..', 'test', 'fixtures', 'blue-mode');

/** The SDK's copy of the backend's wire list, written by its `npm run sdk:wire` (spec §6.2). */
export const WIRE_COPY = join(__dirname, '..', '..', '..', 'contract', 'blue-wire.json');

/** Every stream's name, without .ndjson: the recordings and the hand-written cases. */
export function streamNames(): string[] {
  return readdirSync(FIXTURES)
    .filter((name) => name.endsWith('.ndjson'))
    .map((name) => name.slice(0, -'.ndjson'.length))
    .sort();
}

/** The sdk-parity fixtures (spec §5): the ones whose callbacks file says what the app draws. */
export function parityNames(): string[] {
  return streamNames().filter((name) => callbacksOf(name)?.draws !== undefined);
}

/** The fixtures whose callbacks file names the wire items they cover: the sdk-parity ones and some recordings. */
export function coveringNames(): string[] {
  return streamNames().filter((name) => callbacksOf(name)?.covers !== undefined);
}

/** The recordings alone. */
export function recordedNames(): string[] {
  const parity = new Set(parityNames());
  return streamNames().filter((name) => !name.startsWith('case-') && !parity.has(name));
}

/** A stream's body as the backend sent it. */
export function streamOf(name: string): string {
  return readFileSync(join(FIXTURES, `${name}.ndjson`), 'utf8');
}

/** A JSON file beside a stream: `<name>.read-back.json`, `<name>.press.json` or `<name>.callbacks.json`. */
export function jsonOf(file: string): any {
  return JSON.parse(readFileSync(join(FIXTURES, file), 'utf8'));
}

/** A callbacks file, as the tests read it. */
export interface CallbacksFile {
  about: string;
  /** What the app draws; none when missing (every fixture made before sdk-parity). */
  draws?: BlueDraw[];
  /** The listeners registered; all seven when missing. */
  listeners?: ListenerName[];
  /** The wire items the fixture exercises, as contract/blue-wire.json names them. */
  covers?: string[];
  calls: { listener: string; args: unknown[] }[];
  /** getTranscript()'s entries for the read-back beside it, where the fixture has one. */
  transcript?: unknown[];
}

/** A stream's callbacks file, or null when it has none (a cut case). */
export function callbacksOf(name: string): CallbacksFile | null {
  let raw: string;
  try {
    raw = readFileSync(join(FIXTURES, `${name}.callbacks.json`), 'utf8');
  } catch (_) {
    return null;
  }
  return JSON.parse(raw) as CallbacksFile;
}

/** How an app is set up for a fixture: what it draws and the listeners it registers. */
export function setupOf(name: string): { draws: BlueDraw[]; listeners: readonly ListenerName[] } {
  const file = callbacksOf(name);
  const listeners = file?.listeners ?? LISTENERS;
  for (const listener of listeners) if (!(LISTENERS as readonly string[]).includes(listener) && !(MODEL_LISTENERS as readonly string[]).includes(listener)) throw new Error(`${name}: no listener ${listener}`);
  return { draws: readDraws(file?.draws ?? []), listeners };
}
