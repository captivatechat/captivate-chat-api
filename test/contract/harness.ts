// The contract diff's harness (sdk-parity spec §5; memory sdk-release-before-publish): every
// Blue-mode fixture through a library build with draws off, as an app of 7.1.2 sets it up, and
// what an app gets printed as JSON: the listeners' calls (all seven, onMessage alone, onMessage and
// onAnswer; read by fetch and whole), the requests sent, the send's body, and getTranscript()'s
// entries for a fixture with a read-back. scripts/contract-diff.mjs builds it against the base
// release's src and against this tree's, and compares the two. It uses only what 7.1.2 has.
import { appKey } from '../blue/helpers';
import { FakeFetch, FakeResponse, jsonResponse } from '../fakes/fetch';
import { FakeClock } from '../fakes/clock';
import { Call, LISTENERS, ListenerName, NDJSON, blueConversation, flush, lineChunks, record, tick } from '../blue/answers';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { CaptivateChatAPI } from '../../src/api/CaptivateChatAPI';
import { FOLLOW_WAITS } from '../../src/api/blue/answer';

const fixtures = process.argv[2];
if (!fixtures) throw new Error('Usage: node harness.js <fixtures directory>');

interface Run {
  listeners: string;
  way: string;
  calls: Call[];
  requests: string[];
  body: unknown;
  transcript?: unknown;
}

const LISTENER_SETS: Record<string, readonly ListenerName[]> = {
  all: LISTENERS,
  message: ['onMessage'],
  'message+answer': ['onMessage', 'onAnswer'],
};

/** A read-back with each message's clientId put back as the one the library sent. */
function readBackOf(file: string, clientId: string | undefined): FakeResponse {
  const back = JSON.parse(readFileSync(join(fixtures, file), 'utf8')) as { messages: { clientId?: string }[] };
  if (clientId) for (const m of back.messages) if (m.clientId) m.clientId = clientId;
  return jsonResponse(back);
}

async function runOne(name: string, listenerSet: string, way: 'fetch' | 'whole'): Promise<Run> {
  const text = readFileSync(join(fixtures, `${name}.ndjson`), 'utf8');
  const id = (JSON.parse(text.split('\n').find((l) => l.trim())!) as { conversationId: string }).conversationId;
  const fake = new FakeFetch().install();
  const clock = new FakeClock();
  const api = new CaptivateChatAPI(appKey(), 'prod', { blueUrl: 'https://blue.example', stream: way });
  try {
    const c = blueConversation(api, clock, id);
    const calls = record(c, LISTENER_SETS[listenerSet]);
    fake.reply(new FakeResponse({ headers: NDJSON, body: way === 'fetch' ? lineChunks(text) : text }));
    await c.sendMessage('Hello');
    await flush();
    const sent = fake.requests[0]?.json as { clientId?: string } | undefined;
    const clientId = sent?.clientId;
    // A cut stream is read back: its own read-back, or answer-cited's for the case cut after text.
    if (!/"type":"(done|stopped|error)"/.test(text)) {
      const file = existsSync(join(fixtures, `${name}.read-back.json`)) ? `${name}.read-back.json` : 'answer-cited.read-back.json';
      fake.reply(readBackOf(file, clientId));
      await tick(clock, FOLLOW_WAITS[0]);
    }
    const run: Run = {
      listeners: listenerSet,
      way,
      calls,
      requests: fake.requests.map((r) => `${r.method} ${r.url}`),
      body: { ...sent, clientId: clientId ? '<clientId>' : undefined },
    };
    if (existsSync(join(fixtures, `${name}.read-back.json`))) {
      fake.reply(readBackOf(`${name}.read-back.json`, clientId));
      run.transcript = JSON.parse(JSON.stringify(await c.getTranscript()));
      run.requests.push(`${fake.last!.method} ${fake.last!.url}`);
    }
    return run;
  } finally {
    api.dispose();
    fake.restore();
  }
}

async function main(): Promise<void> {
  const names = readdirSync(fixtures)
    .filter((f) => f.endsWith('.ndjson') && f !== 'case-not-json.ndjson')
    .map((f) => f.slice(0, -'.ndjson'.length))
    .sort();
  const out: Record<string, Run[]> = {};
  for (const name of names) {
    out[name] = [];
    for (const listeners of Object.keys(LISTENER_SETS)) for (const way of ['fetch', 'whole'] as const) out[name].push(await runOne(name, listeners, way));
  }
  process.stdout.write(`${JSON.stringify(out)}\n`);
}

// The fakes hold console's lines, so a failure is written straight to stderr.
main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exit(1);
});
