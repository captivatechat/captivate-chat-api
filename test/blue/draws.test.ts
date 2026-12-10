// What an app draws (sdk-parity spec §2, §3): the `draws` option, the body's `accepts` and the
// read-backs' `?accepts=`, the stream's `lead`, `text.lead`, `next`, `visuals` and step `stage`
// in the callbacks, the live rules of §2.9, onMessage's text rule (§2.7), every answer path
// (§2.8) and the transcript (§3.4). Draws off: every callback exactly 7.1.2's.
import { FakeWebSocket, appKey, freshId } from './helpers';
import { clearLogs } from '../fakes/console';
import { FakeFetch, FakeResponse, jsonResponse } from '../fakes/fetch';
import { FakeClock } from '../fakes/clock';
import { Call, NDJSON, blueConversation, chain, flush, lineChunks, record, tick } from './answers';
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { CaptivateChatAPI } from '../../src/api/CaptivateChatAPI';
import { Conversation } from '../../src/api/Conversation';
import { FOLLOW_WAITS, STOPPED_TEXT } from '../../src/api/blue/answer';
import { BlueDraw } from '../../src/api/blue/layout';
import { SETUP_WORDS } from '../../src/api/blue/words';
import { LINE_MAX_BYTES } from '../../src/api/blue/ndjson';

let fake: FakeFetch;
let api: CaptivateChatAPI;
let clock: FakeClock;

beforeEach(() => {
  FakeWebSocket.reset();
  clearLogs();
  fake = new FakeFetch().install();
  api = new CaptivateChatAPI(appKey(), 'prod', { blueUrl: 'https://blue.example', stream: 'fetch' });
  clock = new FakeClock();
});

afterEach(() => {
  api.dispose();
  fake.restore();
});

const ID = '0000000000000000000000c1';
const line = (event: unknown) => `${JSON.stringify(event)}\n`;
const ID_YT = 'dQw4w9WgXcQ';
const SOURCE = { number: 1, title: 'Price list' };
const TABLE = {
  kind: 'table',
  title: 'Plans',
  columns: [{ label: 'Plan' }, { label: 'Price', numeric: true }],
  rows: [
    { cells: ['Basic', '$29'], cite: [1] },
    { cells: ['Plus', '$49'], cite: [1] },
  ],
  text: 'Plans\n\n| Plan | Price |\n| --- | ---: |\n| Basic | $29 |\n| Plus | $49 |',
};
const TABLE_MODEL = { ...TABLE, columns: [{ label: 'Plan' }, { label: 'Price', numeric: true }] };
const WORDS = 'Plus costs $49 a month.\n\nBasic is $29.';
const NEXT = ['What does Plus include?', 'Can I switch plans later?'];

/** Today's wire for an app that asked for both: a box, a table, the words with its lead, the chips. */
const FULL = [
  line({ type: 'conversation', conversationId: ID }),
  line({ type: 'step', label: 'Looking into it', stage: 'search' }),
  line({ type: 'step', label: 'Reading', stage: 'compose' }),
  line({ type: 'lead' }),
  line({ type: 'delta', text: 'Plus costs $49 a month.' }),
  line({ type: 'sources', sources: [SOURCE] }),
  line({ type: 'visuals', visuals: [TABLE] }),
  line({ type: 'text', text: WORDS, lead: true }),
  line({ type: 'next', questions: NEXT }),
  line({ type: 'done' }),
];

const conversation = (): Conversation => blueConversation(api, clock, ID);
const sends = () => fake.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/v1/chat'));
const of = (calls: Call[], listener: string) => calls.filter((c) => c.listener === listener);

async function run(lines: string[], draws: BlueDraw[] | null, c = conversation(), calls = record(c)): Promise<Call[]> {
  if (draws) api.configure({ draws });
  fake.reply(new FakeResponse({ headers: NDJSON, body: lineChunks(lines.join('')) }));
  await c.sendMessage('Which plan?');
  await flush();
  return calls;
}

test('draws is refused in create() and configure() alike for a word it doesn\'t take; a refused configure changes nothing', async () => {
  assert.throws(() => new CaptivateChatAPI(appKey(), 'prod', { draws: ['charts' as BlueDraw] }), { message: SETUP_WORDS.draws });
  await assert.rejects(CaptivateChatAPI.create(appKey(), 'prod', { draws: 'visuals' as unknown as BlueDraw[] }), { message: SETUP_WORDS.draws });
  api.configure({ draws: ['layout'] });
  assert.throws(() => api.configure({ draws: ['layout', 'maps' as BlueDraw], stream: 'whole' }), { message: SETUP_WORDS.draws });
  assert.deepEqual((api as any).blue.draws, ['layout']);
  assert.equal((api as any).blue.settings.stream, 'fetch', 'nothing else taken either');
  api.configure({ blueUrl: 'https://blue.example' });
  assert.deepEqual((api as any).blue.draws, ['layout'], 'left out, kept');
  api.configure({ draws: [] });
  assert.deepEqual((api as any).blue.draws, []);
});

test("each send's accepts: the forms' word while an action listener exists, then what the app draws", async () => {
  const c = conversation();
  const done = [line({ type: 'conversation', conversationId: ID }), line({ type: 'text', text: 'Hi.' }), line({ type: 'done' })];
  const accepts = async () => {
    await run(done, null, c, []);
    return sends()[sends().length - 1].json.accepts;
  };
  assert.equal(await accepts(), undefined, 'draws off and no action listener: no accepts, as 7.1.2');
  api.configure({ draws: ['visuals'] });
  assert.deepEqual(await accepts(), ['visuals']);
  api.configure({ draws: ['layout', 'visuals'] });
  assert.deepEqual(await accepts(), ['visuals', 'layout'], 'the fixed order, whatever order draws gives');
  c.onActionReceived(() => undefined);
  assert.deepEqual(await accepts(), ['offers', 'visuals', 'layout']);
  api.configure({ draws: [] });
  assert.deepEqual(await accepts(), ['offers']);
});

test('draws off: the extra lines are ignored and every callback is 7.1.2\'s; a stage only as the second argument', async () => {
  const calls = await run(FULL, null);
  assert.deepEqual(of(calls, 'onStep').map((c) => c.args), [
    ['Looking into it', { stage: 'search' }],
    ['Reading', { stage: 'compose' }],
  ]);
  assert.deepEqual(of(calls, 'onDelta').map((c) => c.args), [['Plus costs $49 a month.', { reset: false }]]);
  assert.deepEqual(of(calls, 'onAnswer')[0].args, [{ text: WORDS, sources: [SOURCE] }]);
  assert.deepEqual(of(calls, 'onMessage')[0].args, [[{ type: 'text', text: WORDS }], 'ai_agent']);
  // A step with no stage, or a stage that isn't a string, is one argument.
  const plain = await run([line({ type: 'conversation', conversationId: ID }), line({ type: 'step', label: 'Thinking', stage: 3 }), line({ type: 'step', label: 'Still' }), line({ type: 'done' })], null);
  assert.deepEqual(of(plain, 'onStep').map((c) => c.args), [['Thinking'], ['Still']]);
});

test('draws on: onDelta\'s lead, onAnswer\'s visuals, lead and next', async () => {
  const calls = await run(FULL, ['visuals', 'layout']);
  assert.deepEqual(of(calls, 'onDelta').map((c) => c.args), [['Plus costs $49 a month.', { reset: false, lead: true }]]);
  assert.deepEqual(of(calls, 'onAnswer')[0].args, [{ text: WORDS, sources: [SOURCE], visuals: [TABLE_MODEL], lead: true, next: NEXT }]);
  // With onAnswer registered, onMessage keeps the words alone: the app draws the table.
  assert.deepEqual(of(calls, 'onMessage')[0].args, [[{ type: 'text', text: WORDS }], 'ai_agent']);
});

test('each word brings its own fields: visuals alone, layout alone; none present means empty', async () => {
  const visualsOnly = await run(FULL, ['visuals']);
  assert.deepEqual(of(visualsOnly, 'onAnswer')[0].args, [{ text: WORDS, sources: [SOURCE], visuals: [TABLE_MODEL] }]);
  assert.deepEqual(of(visualsOnly, 'onDelta')[0].args[1], { reset: false });
  const layoutOnly = await run(FULL, ['layout']);
  assert.deepEqual(of(layoutOnly, 'onAnswer')[0].args, [{ text: WORDS, sources: [SOURCE], lead: true, next: NEXT }]);
  const bare = await run([line({ type: 'conversation', conversationId: ID }), line({ type: 'text', text: 'Hi.' }), line({ type: 'done' })], ['visuals', 'layout']);
  assert.deepEqual(of(bare, 'onAnswer')[0].args, [{ text: 'Hi.', sources: [], visuals: [], lead: false, next: [] }]);
});

test('the live rules (§2.9): lead false at a reset, onAnswer\'s lead from text alone, visuals before a reset cleared, after text ignored', async () => {
  const calls = await run(
    [
      line({ type: 'conversation', conversationId: ID }),
      line({ type: 'lead' }),
      line({ type: 'delta', text: 'Yes.' }),
      line({ type: 'visuals', visuals: [TABLE] }),
      line({ type: 'reset' }),
      line({ type: 'delta', text: 'Fill this in.' }),
      // The new draft had no box; text has none beside the form.
      line({ type: 'text', text: 'Fill this in.' }),
      line({ type: 'visuals', visuals: [TABLE] }),
      line({ type: 'next', questions: ['one only'] }),
      line({ type: 'done' }),
    ],
    ['visuals', 'layout']
  );
  assert.deepEqual(of(calls, 'onDelta').map((c) => c.args), [
    ['Yes.', { reset: false, lead: true }],
    ['', { reset: true, lead: false }],
    ['Fill this in.', { reset: false, lead: false }],
  ]);
  assert.deepEqual(of(calls, 'onAnswer')[0].args, [{ text: 'Fill this in.', sources: [], visuals: [], lead: false, next: [] }]);

  // The streamed box alone never makes onAnswer's: text's word does.
  const streamedOnly = await run(
    [line({ type: 'conversation', conversationId: ID }), line({ type: 'lead' }), line({ type: 'delta', text: 'Yes.' }), line({ type: 'text', text: 'Yes.' }), line({ type: 'done' })],
    ['layout']
  );
  assert.equal((of(streamedOnly, 'onAnswer')[0].args[0] as { lead: boolean }).lead, false);
});

test("onMessage without onAnswer: the words, each visual's text form, then the footer (§2.7)", async () => {
  api.configure({ draws: ['visuals', 'layout'] });
  const c = conversation();
  const calls = record(c, ['onMessage']);
  await run(FULL, null, c, calls);
  assert.deepEqual(calls, [
    { listener: 'onMessage', args: [[{ type: 'text', text: `${WORDS}\n\n${TABLE.text}\n\nSources:\n- [1] Price list` }], 'ai_agent'] },
  ]);
});

test('a stopped answer and a press: no visuals, no box, no chips, while the app draws', async () => {
  const calls = await run([line({ type: 'conversation', conversationId: ID }), line({ type: 'delta', text: 'Plus' }), line({ type: 'stopped' }), line({ type: 'done' })], ['visuals', 'layout']);
  assert.deepEqual(of(calls, 'onAnswer')[0].args, [{ text: STOPPED_TEXT, sources: [], stopped: true, visuals: [], lead: false, next: [] }]);

  const c = conversation();
  const pressed = record(c, ['onAnswer']);
  fake.reply(jsonResponse({ offer: { id: 'of-000000000000000000000025', status: 'sent' }, messages: [] }));
  await c.sendAction('of-000000000000000000000025', { choice: 'send', values: {} });
  assert.deepEqual(pressed.map((p) => p.args[0]), [
    { text: '', sources: [], offer: { offer: { id: 'of-000000000000000000000025', status: 'sent' }, messages: [] }, visuals: [], lead: false, next: [] },
  ]);
});

test('a stream cut after visuals: the recovery read-back asks the same accepts and gives the same visuals, lead and next', async () => {
  api.configure({ draws: ['visuals', 'layout'] });
  const c = conversation();
  const calls = record(c);
  fake.reply(new FakeResponse({ headers: NDJSON, body: lineChunks(FULL.slice(0, 7).join('')) }));
  await c.sendMessage('Which plan?');
  await flush();
  assert.equal(of(calls, 'onAnswer').length, 0);
  const clientId = sends()[0].json.clientId;
  fake.reply(
    jsonResponse({
      _id: ID,
      answering: false,
      messages: [
        { role: 'user', content: 'Which plan?', sources: [], clientId },
        { role: 'assistant', content: WORDS, sources: [SOURCE], stopped: false, visuals: [TABLE], lead: true, next: NEXT },
      ],
    })
  );
  await tick(clock, FOLLOW_WAITS[0]);
  const back = fake.requests[fake.requests.length - 1];
  assert.equal(back.method, 'GET');
  assert.equal(back.url, `https://blue.example/v1/chat/${ID}?accepts=visuals,layout`);
  assert.deepEqual(of(calls, 'onAnswer')[0].args, [{ text: WORDS, sources: [SOURCE], visuals: [TABLE_MODEL], lead: true, next: NEXT }]);
  assert.equal(clock.pending, 0);
});

const NUMBERS = { kind: 'numbers', title: 'Prices', items: [{ value: '$29', label: 'Basic, a month', cite: [1] }], text: 'Prices\n\n- $29: Basic, a month' };

/** A stream cut after `lines`, then the read-back answering with `reply`; the app's calls. */
async function cutThenReadBack(lines: string[], reply: object, draws: BlueDraw[] = ['visuals', 'layout']): Promise<Call[]> {
  api.configure({ draws });
  const c = conversation();
  const calls = record(c);
  fake.reply(new FakeResponse({ headers: NDJSON, body: lineChunks(lines.join('')) }));
  await c.sendMessage('Which plan?');
  await flush();
  assert.equal(of(calls, 'onAnswer').length, 0, 'nothing answered before the read-back');
  const clientId = sends()[sends().length - 1].json.clientId;
  fake.reply(jsonResponse({ _id: ID, answering: false, messages: [{ role: 'user', content: 'Which plan?', sources: [], clientId }, { role: 'assistant', content: WORDS, sources: [SOURCE], stopped: false, ...reply }] }));
  await tick(clock, FOLLOW_WAITS[0]);
  assert.equal(clock.pending, 0);
  return calls;
}

test('a stream cut before visuals: the answer\'s visuals are the read-back\'s', async () => {
  // Cut after sources: the stream never sent a visual, so they can come from the read-back alone.
  assert.equal(JSON.parse(FULL[5]).type, 'sources');
  const calls = await cutThenReadBack(FULL.slice(0, 6), { visuals: [NUMBERS], lead: true, next: NEXT });
  assert.deepEqual(of(calls, 'onAnswer')[0].args, [{ text: WORDS, sources: [SOURCE], visuals: [NUMBERS], lead: true, next: NEXT }]);
});

test('a stream cut after visuals: the stored answer\'s visuals win over the streamed ones', async () => {
  const calls = await cutThenReadBack(FULL.slice(0, 7), { visuals: [NUMBERS], lead: true, next: NEXT });
  assert.deepEqual((of(calls, 'onAnswer')[0].args[0] as { visuals: unknown[] }).visuals, [NUMBERS]);
  // And a stored answer with none has none, though the stream sent a table.
  const none = await cutThenReadBack(FULL.slice(0, 7), { lead: true });
  assert.deepEqual((of(none, 'onAnswer')[0].args[0] as { visuals: unknown[] }).visuals, []);
});

test('a cut answer read back as still answering: the reset brings lead back to false (§2.9)', async () => {
  api.configure({ draws: ['layout'] });
  const c = conversation();
  const calls = record(c);
  fake.reply(new FakeResponse({ headers: NDJSON, body: lineChunks([FULL[0], FULL[3], FULL[4]].join('')) }));
  await c.sendMessage('Which plan?');
  await flush();
  assert.deepEqual(of(calls, 'onDelta').map((d) => d.args), [['Plus costs $49 a month.', { reset: false, lead: true }]]);
  const clientId = sends()[0].json.clientId;
  fake.reply(jsonResponse({ _id: ID, answering: true, messages: [{ role: 'user', content: 'Which plan?', sources: [], clientId }] }));
  await tick(clock, FOLLOW_WAITS[0]);
  assert.deepEqual(of(calls, 'onDelta').map((d) => d.args)[1], ['', { reset: true, lead: false }]);
  fake.reply(jsonResponse({ _id: ID, answering: false, messages: [{ role: 'user', content: 'Which plan?', sources: [], clientId }, { role: 'assistant', content: 'Basic is $29.', sources: [], stopped: false }] }));
  for (let i = 0; i < 10 && !of(calls, 'onAnswer').length; i++) await tick(clock, 10_000);
  assert.deepEqual(of(calls, 'onAnswer')[0].args, [{ text: 'Basic is $29.', sources: [], lead: false, next: [] }]);
});

test('a very deep tree diagram is read on the stream, the recovery read-back and the transcript, and the send finishes', async () => {
  const DEEP = { kind: 'diagram', title: 'Deep', ...chain(15_000), text: 'Deep' };
  const visualsLine = line({ type: 'visuals', visuals: [DEEP] });
  assert.ok(Buffer.byteLength(visualsLine) < LINE_MAX_BYTES, 'within a line');
  const deepOf = (calls: Call[]) => (of(calls, 'onAnswer')[0].args[0] as { visuals: { kind: string; order: number[] }[] }).visuals[0];

  // The stream.
  const streamed = await run([FULL[0], FULL[5], visualsLine, FULL[7], FULL[9]], ['visuals']);
  assert.equal(of(streamed, 'onAnswer').length, 1);
  assert.equal(deepOf(streamed).kind, 'diagram');
  assert.equal(deepOf(streamed).order.length, 15_000);

  // The recovery read-back of a stream cut before it.
  const recovered = await cutThenReadBack(FULL.slice(0, 6), { visuals: [DEEP] }, ['visuals']);
  assert.equal(of(recovered, 'onAnswer').length, 1, 'the send finishes');
  assert.equal(deepOf(recovered).order.length, 15_000);

  // The transcript.
  const c = conversation();
  fake.reply(jsonResponse({ _id: ID, answering: false, messages: [{ _id: 'm1', role: 'assistant', content: WORDS, sources: [], at: '2026-12-09T10:00:00.000Z', visuals: [DEEP] }] }));
  const [entry] = (await c.getTranscript()) as { visuals?: { kind: string; order: number[] }[] }[];
  assert.equal(entry.visuals?.[0].kind, 'diagram');
  assert.equal(entry.visuals?.[0].order.length, 15_000);
});

test('draws off: the recovery read-back is 7.1.2\'s request', async () => {
  const c = conversation();
  record(c);
  fake.reply(new FakeResponse({ headers: NDJSON, body: lineChunks(FULL.slice(0, 5).join('')) }));
  await c.sendMessage('Which plan?');
  await flush();
  fake.reply(jsonResponse({ _id: ID, answering: false, messages: [{ role: 'user', content: 'Which plan?', sources: [], clientId: sends()[0].json.clientId }, { role: 'assistant', content: 'Hi.', sources: [] }] }));
  await tick(clock, FOLLOW_WAITS[0]);
  assert.equal(fake.requests[fake.requests.length - 1].url, `https://blue.example/v1/chat/${ID}`);
});

const STORED = (extra: object = {}) =>
  jsonResponse({
    _id: ID,
    answering: false,
    metadata: {},
    details: [],
    messages: [
      { _id: 'm1', role: 'user', content: 'Which plan?', sources: [], at: '2026-12-09T10:00:00.000Z' },
      { _id: 'm2', role: 'assistant', content: 'Basic.', sources: [], at: '2026-12-09T10:00:01.000Z', visuals: [TABLE], lead: true, next: ['Old one?', 'Old two?'] },
      { _id: 'm3', role: 'user', content: 'And Plus?', sources: [], at: '2026-12-09T10:00:02.000Z' },
      { _id: 'm4', role: 'assistant', content: WORDS, sources: [SOURCE], at: '2026-12-09T10:00:03.000Z', next: NEXT, ...extra },
    ],
  });

test('getTranscript: asked with the draws; visuals and lead on each answer, next on the last only; text forms kept for a text-only app', async () => {
  api.configure({ draws: ['visuals', 'layout'] });
  const c = conversation();
  fake.reply(STORED());
  const textOnly = (await c.getTranscript()) as Record<string, unknown>[];
  assert.equal(fake.requests[0].url, `https://blue.example/v1/chat/${ID}?accepts=visuals,layout`);
  assert.equal(textOnly[1].text, `Basic.\n\n${TABLE.text}`, 'no onAnswer: the table in the words');
  assert.deepEqual(textOnly[1].visuals, [TABLE_MODEL]);
  assert.equal(textOnly[1].lead, true);
  assert.ok(!('next' in textOnly[1]), 'an older answer keeps no chips');
  assert.deepEqual(textOnly[3].next, NEXT);
  assert.ok(!('visuals' in textOnly[3]) && !('lead' in textOnly[3]));
  assert.ok(!('visuals' in textOnly[0]) && !('next' in textOnly[2]));

  c.onAnswer(() => undefined);
  fake.reply(STORED());
  const drawing = (await c.getTranscript()) as Record<string, unknown>[];
  assert.equal(drawing[1].text, 'Basic.', 'with onAnswer the words alone');
  assert.deepEqual(drawing[1].content, [{ type: 'text', text: 'Basic.' }]);
});

test('getTranscript with draws off: the request and the entries are 7.1.2\'s', async () => {
  const c = conversation();
  fake.reply(STORED());
  const entries = (await c.getTranscript()) as Record<string, unknown>[];
  assert.equal(fake.requests[0].url, `https://blue.example/v1/chat/${ID}`);
  for (const entry of entries) assert.ok(!('visuals' in entry) && !('lead' in entry) && !('next' in entry));
  assert.equal(entries[1].text, 'Basic.');
});

test('the greeting: its starters stay quick replies; while the app draws, no visuals, no box, no chips', async () => {
  api.configure({ draws: ['visuals', 'layout'] });
  const transport = (api as any).blue;
  const c = new Conversation(ID, null, {}, transport.apiKey, 'prod', null, api, {
    transport,
    secret: 's'.repeat(43),
    clock,
    details: [],
    greeting: { text: 'Hi! Ask me anything.', starters: ['Prices?', 'Hours?'], at: '2026-12-09T10:00:00.000Z' },
  });
  const calls = record(c, ['onAnswer']);
  await tick(clock, 0);
  assert.deepEqual(calls[0].args, [{ text: 'Hi! Ask me anything.', sources: [], choices: ['Prices?', 'Hours?'], visuals: [], lead: false, next: [] }]);
});

test('a chip press is an ordinary send: its words as the message, the same accepts', async () => {
  const calls = await run(FULL, ['layout']);
  const [chip] = (of(calls, 'onAnswer')[0].args[0] as { next: string[] }).next;
  const c = conversation();
  await run([line({ type: 'conversation', conversationId: ID }), line({ type: 'text', text: 'It includes classes.' }), line({ type: 'done' })], null, c, []);
  fake.reply(new FakeResponse({ headers: NDJSON, body: [line({ type: 'conversation', conversationId: ID }), line({ type: 'done' })] }));
  await c.sendMessage(chip);
  await flush();
  const last = sends()[sends().length - 1].json;
  assert.equal(last.message, 'What does Plus include?');
  assert.deepEqual(last.accepts, ['layout']);
});

test('server mode (vbk_) takes draws too: the send\'s accepts and the read-back\'s query', async () => {
  const server = await CaptivateChatAPI.create(`vbk_${freshId()}_${'ab'.repeat(32)}`, 'prod', { stream: 'fetch', draws: ['visuals'] });
  try {
    const c = server.getConversation(ID, 'usr_1');
    // A fresh server-mode handle reads the details' names before its first send: asked with the draws too.
    fake.reply((request) =>
      request.method === 'GET' ? jsonResponse({ _id: ID, answering: false, messages: [], metadata: {}, details: [] }) : new Error('unexpected')
    );
    fake.reply(new FakeResponse({ headers: NDJSON, body: [line({ type: 'conversation', conversationId: ID }), line({ type: 'text', text: 'Hi.' }), line({ type: 'done' })] }));
    await c.sendMessage('Hello');
    await flush();
    const read = fake.requests.find((r) => r.method === 'GET')!;
    assert.match(read.url, /\/v1\/chat\/0000000000000000000000c1\?accepts=visuals$/);
    const sent = fake.requests.find((r) => r.method === 'POST' && r.url.endsWith('/v1/chat'))!;
    assert.deepEqual(sent.json.accepts, ['visuals']);
    assert.equal(sent.headers['x-blue-user'], 'usr_1');
  } finally {
    server.dispose();
  }
});
