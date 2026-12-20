// Choose the AI and how carefully (model-switcher thinking spec §5): getChoices, a pick and a level
// in a send's body, the three events, and an older server that sends none of it.
import { FakeWebSocket, appKey, serverKey } from './helpers';
import { clearLogs } from '../fakes/console';
import { FakeFetch, FakeResponse, RecordedRequest, jsonResponse } from '../fakes/fetch';
import { FakeClock } from '../fakes/clock';
import { Call, NDJSON, blueConversation, flush, lineChunks, record } from './answers';
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { CaptivateChatAPI } from '../../src/api/CaptivateChatAPI';
import { readChoices } from '../../src/api/blue/models';
import { BLUE_EVENTS } from '../../src/api/blue/answer';
import { lineReader } from '../../src/api/blue/ndjson';
import { streamOf } from './fixtures';

const BASE = 'https://blue.example';
const ID = '0000000000000000000000c1';

let fake: FakeFetch;
let api: CaptivateChatAPI;
let clock: FakeClock;

beforeEach(() => {
  FakeWebSocket.reset();
  clearLogs();
  fake = new FakeFetch().install();
  api = new CaptivateChatAPI(appKey(), 'prod', { blueUrl: BASE, stream: 'fetch' });
  clock = new FakeClock();
});

afterEach(() => {
  api.dispose();
  fake.restore();
});

const line = (event: unknown) => `${JSON.stringify(event)}\n`;
const sends = (): RecordedRequest[] => fake.requests.filter((r) => r.method === 'POST' && r.url === `${BASE}/v1/chat`);
const stream = (...events: unknown[]) =>
  new FakeResponse({ headers: NDJSON, body: lineChunks([{ type: 'conversation', conversationId: ID }, ...events, { type: 'text', text: 'Hi.' }, { type: 'done' }].map(line).join('')) });
const names = (calls: Call[]) => calls.map((c) => c.listener);

const OFFER = {
  models: [
    {
      key: 'm1',
      label: 'Quick',
      displayName: 'Gemini 3 Flash',
      mark: 'google',
      levels: [
        { value: 'low', word: 'Quick' },
        { value: 'high', word: 'Think harder' },
      ],
      defaultLevel: 'low',
    },
    { key: 'm2', label: 'Careful' },
  ],
};

test('getChoices asks GET /v1/chat/choices with the key alone and gives the models with their levels and Default', async () => {
  fake.reply(jsonResponse(OFFER));
  const models = await api.getChoices();
  assert.equal(fake.last!.method, 'GET');
  assert.equal(fake.last!.url, `${BASE}/v1/chat/choices`);
  assert.match(fake.last!.headers.authorization, /^Bearer vba_/);
  assert.ok(!('x-blue-conversation' in fake.last!.headers) && !('x-blue-user' in fake.last!.headers));
  assert.deepEqual(models, OFFER.models);
});

test('getChoices is [] when the bot offers nothing, and reads a bad body strictly', async () => {
  fake.reply(jsonResponse({ models: [] }));
  assert.deepEqual(await api.getChoices(), []);
  assert.deepEqual(readChoices(undefined), []);
  assert.deepEqual(readChoices({ models: 'no' }), []);
  assert.deepEqual(
    readChoices({
      models: [
        null,
        { key: 'm1' },
        { key: 'm2', label: 'Two', levels: [{ value: 'high', word: 'Think harder' }], defaultLevel: 'high' },
        { key: 'm3', label: 'Three', levels: [{ value: 'low', word: 'Quick' }, { value: 5 }, { value: 'high', word: 'Think harder' }], defaultLevel: 'low', mark: 'plain' },
      ],
    }),
    // One level is none (the backend sends levels from 2), and a Default goes with them.
    [{ key: 'm2', label: 'Two' }, { key: 'm3', label: 'Three', mark: 'plain', levels: [{ value: 'low', word: 'Quick' }, { value: 'high', word: 'Think harder' }], defaultLevel: 'low' }]
  );
});

test("getChoices on a server key names no user, and a refusal is in the app user's words", async () => {
  const server = await CaptivateChatAPI.create(serverKey(), 'prod', { blueUrl: BASE, stream: 'fetch' });
  try {
    fake.reply(jsonResponse(OFFER));
    assert.equal((await server.getChoices()).length, 2);
    assert.ok(!('x-blue-user' in fake.last!.headers));
    fake.reply(jsonResponse({ error: { code: 'forbidden' } }, 403));
    await assert.rejects(() => server.getChoices(), (e: any) => e.status === 403 && !/conversation/i.test(e.errorDesc));
  } finally {
    server.dispose();
  }
});

test('getChoices is [] on an older server: 404, or 400 NO_SERVER_USER to a server key', async () => {
  fake.reply(jsonResponse({ error: { code: 'not_found' } }, 404));
  assert.deepEqual(await api.getChoices(), []);
  const server = await CaptivateChatAPI.create(serverKey(), 'prod', { blueUrl: BASE, stream: 'fetch' });
  try {
    fake.reply(jsonResponse({ error: { code: 'invalid_request', message: "A server key's call names its user in X-Blue-User." } }, 400));
    assert.deepEqual(await server.getChoices(), []);
    fake.reply(jsonResponse({ error: { code: 'server_error' } }, 500));
    await assert.rejects(() => server.getChoices(), (e: any) => e.status === 500);
  } finally {
    server.dispose();
  }
});

test('getChoices of a core key is []: nothing to choose, no call', async () => {
  const core = new CaptivateChatAPI('core-key-for-choices', 'prod');
  assert.deepEqual(await core.getChoices(), []);
  assert.equal(fake.requests.length, 0);
  core.dispose();
});

test("sendMessage(text, { model, level }) sends both; the model is kept for the conversation, the level goes where it's given, null clears", async () => {
  const c = blueConversation(api, clock, ID);
  fake.reply(stream(), stream(), stream(), stream());
  await c.sendMessage('One', { model: 'm1', level: 'high' });
  await c.sendMessage('Two');
  await c.sendMessage('Three', { level: null });
  await c.sendMessage('Four', { model: 'm2', level: 'low' });
  await flush();
  const bodies = sends().map((r) => r.json);
  assert.equal(bodies[0].model, 'm1');
  assert.equal(bodies[0].level, 'high');
  assert.equal(bodies[1].model, 'm1', 'kept');
  assert.ok(!('level' in bodies[1]), 'a level not given is not sent (the backend keeps the last)');
  assert.equal(bodies[2].model, 'm1');
  assert.ok('level' in bodies[2] && bodies[2].level === null, 'null goes back to the usual level');
  assert.equal(bodies[3].model, 'm2');
  assert.equal(bodies[3].level, 'low');
});

test('a conversation with no pick sends no model and no level, and another conversation keeps its own model', async () => {
  const one = blueConversation(api, clock, ID);
  const two = blueConversation(api, clock, '0000000000000000000000c2');
  fake.reply(stream(), stream(), stream());
  await one.sendMessage('Hello');
  await two.sendMessage('Hello', { model: 'm2' });
  await one.sendMessage('Again');
  await flush();
  const bodies = sends().map((r) => r.json);
  assert.ok(!('model' in bodies[0]) && !('level' in bodies[0]));
  assert.equal(bodies[1].model, 'm2');
  assert.ok(!('model' in bodies[2]), "one conversation's model is not another's");
});

test('options that are not a model or a level are not sent', async () => {
  const c = blueConversation(api, clock, ID);
  fake.reply(stream());
  await c.sendMessage('Hello', { model: 7, level: 3 } as any);
  await flush();
  const body = sends()[0].json;
  assert.ok(!('model' in body) && !('level' in body));
});

test("a held send (409) goes again with the same model and level", async () => {
  const c = blueConversation(api, clock, ID);
  fake.reply(jsonResponse({ error: { code: 'busy' } }, 409));
  const held = c.sendMessage('Hello', { model: 'm1', level: 'high' });
  await flush();
  fake.reply(jsonResponse({ _id: ID, answering: false, messages: [], metadata: {}, details: [] }), stream());
  clock.tick(3_000);
  await flush();
  await held;
  await flush();
  assert.equal(sends().length, 2);
  for (const r of sends()) assert.deepEqual([r.json.model, r.json.level], ['m1', 'high']);
});

test('the accepts words "models" and "levels" go with the body only while the app listens for them', async () => {
  const cases: [string[], string[]][] = [
    [[], []],
    [['onModelGone'], ['models']],
    [['onAnsweredBy'], ['models']],
    [['onModelGone', 'onAnsweredBy'], ['models']],
    [['onLevelLimited'], ['levels']],
    [['onAnsweredBy', 'onLevelLimited'], ['models', 'levels']],
  ];
  for (const [listeners, words] of cases) {
    const c = blueConversation(api, clock, ID);
    for (const l of listeners) (c as any)[l](() => undefined);
    fake.reply(stream());
    await c.sendMessage('Hello');
    await flush();
    const body = sends()[sends().length - 1].json;
    if (words.length) assert.deepEqual(body.accepts, words, listeners.join());
    else assert.ok(!('accepts' in body), 'no listener, no accepts: 7.2.0\'s body');
  }
  // After forms and draws, as the others.
  api.configure({ draws: ['layout'] });
  const c = blueConversation(api, clock, ID);
  c.onActionReceived(() => undefined);
  c.onLevelLimited(() => undefined);
  fake.reply(stream());
  await c.sendMessage('Hello');
  await flush();
  assert.deepEqual(sends()[sends().length - 1].json.accepts, ['offers', 'layout', 'levels']);
});

test('model_gone, answered_by and level_limited reach onModelGone, onAnsweredBy and onLevelLimited, once each, before the answer', async () => {
  const c = blueConversation(api, clock, ID);
  const calls = record(c, ['onAnswer']);
  const more: Call[] = [];
  c.onModelGone((...args: unknown[]) => more.push({ listener: 'onModelGone', args }));
  c.onAnsweredBy((...args: unknown[]) => more.push({ listener: 'onAnsweredBy', args }));
  c.onLevelLimited((...args: unknown[]) => more.push({ listener: 'onLevelLimited', args }));
  fake.reply(stream({ type: 'model_gone' }, { type: 'answered_by', displayName: 'Claude Sonnet', mark: 'claude' }, { type: 'level_limited', why: 'chat' }));
  await c.sendMessage('Hello');
  await flush();
  assert.deepEqual(more, [
    { listener: 'onModelGone', args: [] },
    { listener: 'onAnsweredBy', args: [{ displayName: 'Claude Sonnet', mark: 'claude' }] },
    { listener: 'onLevelLimited', args: [{ why: 'chat' }] },
  ]);
  assert.equal(names(calls).length, 1, 'then the answer');
});

test('a newer why and mark pass through, and a line missing its fields is ignored', () => {
  const read = lineReader();
  const { events } = read.lines(
    [
      { type: 'level_limited', why: 'week' },
      { type: 'level_limited' },
      { type: 'answered_by', displayName: 'X', mark: 'mistral' },
      { type: 'answered_by', displayName: 'X' },
      { type: 'model_gone' },
      { type: 'model', asked: 'm1', by: 'own' },
    ]
      .map(line)
      .join('')
  );
  assert.deepEqual(events, [
    { type: 'level_limited', why: 'week' },
    { type: 'answered_by', displayName: 'X', mark: 'mistral' },
    { type: 'model_gone' },
  ]);
});

test("an older server that sends none of it: the listeners hear nothing, and the answer comes as before", async () => {
  const c = blueConversation(api, clock, ID);
  const calls = record(c, ['onAnswer', 'onMessage', 'onModelGone', 'onAnsweredBy', 'onLevelLimited']);
  fake.reply(new FakeResponse({ headers: NDJSON, body: lineChunks(streamOf('answer-stage')) }));
  await c.sendMessage('Hello', { model: 'm1', level: 'high' });
  await flush();
  assert.deepEqual(names(calls), ['onMessage', 'onAnswer']);
  assert.equal(clock.pending, 0);
});

test("listeners for the three do nothing on a core key's conversation", () => {
  const core = new CaptivateChatAPI('core-key-for-listeners', 'prod');
  const none = () => undefined;
  assert.doesNotThrow(() => {
    core.getConversation('c1').onModelGone(none);
    core.getConversation('c1').onAnsweredBy(none);
    core.getConversation('c1').onLevelLimited(none);
  });
  core.dispose();
});

test('the event names are Blue mode\'s own list names, not core\'s', () => {
  assert.deepEqual([BLUE_EVENTS.modelGone, BLUE_EVENTS.answeredBy, BLUE_EVENTS.levelLimited], ['model_gone', 'answered_by', 'level_limited']);
});

test("getModelChoice reads the conversation's model key and level word, and a read-back without them gives {}", async () => {
  const c = blueConversation(api, clock, ID);
  fake.reply(jsonResponse({ _id: ID, model: 'm2', levelWord: 'Think harder', messages: [], metadata: {}, details: [] }));
  assert.deepEqual(await c.getModelChoice(), { model: 'm2', levelWord: 'Think harder' });
  fake.reply(jsonResponse({ _id: ID, messages: [], metadata: {}, details: [] }));
  assert.deepEqual(await c.getModelChoice(), {});
});

test('getTranscript gives an answer\'s `limited` only to an app that asked for levels, and none where there is none', async () => {
  const c = blueConversation(api, clock, ID);
  c.onLevelLimited(() => {});
  fake.reply(
    jsonResponse({
      _id: ID,
      messages: [
        { _id: 'a', role: 'user', content: 'Q', sources: [], at: '2026-12-20T10:00:00.000Z', limited: 'day' },
        { _id: 'b', role: 'assistant', content: 'A', sources: [], at: '2026-12-20T10:00:01.000Z', limited: 'chat' },
        { _id: 'c', role: 'assistant', content: 'B', sources: [], at: '2026-12-20T10:00:02.000Z' },
      ],
    })
  );
  const entries = (await c.getTranscript()) as { limited?: string }[];
  assert.deepEqual(entries.map((e) => e.limited), [undefined, 'chat', undefined]);
});

test('getTranscript leaves `limited` out for an app that did not ask for levels', async () => {
  const c = blueConversation(api, clock, ID);
  fake.reply(
    jsonResponse({
      _id: ID,
      messages: [{ _id: 'b', role: 'assistant', content: 'A', sources: [], at: '2026-12-20T10:00:01.000Z', limited: 'chat' }],
    })
  );
  const entries = (await c.getTranscript()) as object[];
  assert.ok(!('limited' in entries[0]));
});
