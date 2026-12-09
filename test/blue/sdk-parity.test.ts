// The sdk-parity fixtures and checks of spec §5 beyond what answer.test reads from every fixture:
// what each fixture covers, the cut after visuals read back, getTranscript on read-back-next, the
// draws-off body, the body's accepts and the read-back's query for each draws mix, next's caps
// through the stream and the read-back, and a chip pressed as an ordinary send.
//
// TODO(spec §6.2): the parity test proper checks the union of the fixtures' `covers` against
// contract/blue-wire.json, which the backend's `npm run sdk:wire` writes and which doesn't exist
// yet. Until it does, the union is checked against the items spec §1 and §6.1 list for apps.
import { FakeWebSocket, appKey } from './helpers';
import { clearLogs } from '../fakes/console';
import { FakeFetch, FakeResponse, RecordedRequest, jsonResponse } from '../fakes/fetch';
import { FakeClock } from '../fakes/clock';
import { Call, NDJSON, blueConversation, flush, handBody, lineChunks, record, tick } from './answers';
import { FIXTURES, callbacksOf, jsonOf, parityNames, setupOf, streamOf } from './fixtures';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { CaptivateChatAPI } from '../../src/api/CaptivateChatAPI';
import { Conversation } from '../../src/api/Conversation';
import { BlueAnswer, FOLLOW_WAITS } from '../../src/api/blue/answer';
import { BlueDraw, NEXT_QUESTION_MAX, readBackQuery } from '../../src/api/blue/layout';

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

const BASE = 'https://blue.example';
const ID = '0000000000000000000000c1';
const line = (event: unknown) => `${JSON.stringify(event)}\n`;
const sends = (): RecordedRequest[] => fake.requests.filter((r) => r.method === 'POST' && r.url === `${BASE}/v1/chat`);
const idOf = (name: string): string => JSON.parse(streamOf(name).split('\n')[0]).conversationId;
const of = (calls: Call[], listener: string) => calls.filter((c) => c.listener === listener);
const hi = (id = ID) => new FakeResponse({ headers: NDJSON, body: [line({ type: 'conversation', conversationId: id }), line({ type: 'text', text: 'Hi.' }), line({ type: 'done' })] });

/** A fixture's read-back, with its messages' clientId put back as the one the library sent. */
function fixtureReadBack(name: string, clientId?: string) {
  const back = jsonOf(`${name}.read-back.json`) as { messages: { clientId?: string }[] };
  if (clientId) for (const m of back.messages) if (m.clientId) m.clientId = clientId;
  return jsonResponse(back);
}

/** A fixture's conversation, set up as its callbacks file says, every call recorded. */
function setUp(name: string): { c: Conversation; calls: Call[] } {
  const { draws, listeners } = setupOf(name);
  api.configure({ draws });
  const c = blueConversation(api, clock, idOf(name));
  return { c, calls: record(c, listeners) };
}

test('each sdk-parity fixture says what it draws and covers; the union covers every app item of spec §1', () => {
  const names = parityNames();
  assert.equal(names.length, 22);
  const union = new Set<string>();
  for (const name of names) {
    const file = callbacksOf(name)!;
    assert.ok(file.about && Array.isArray(file.draws) && file.calls.length > 0, name);
    assert.ok(file.covers!.length > 0, `${name} covers something`);
    assert.deepEqual(file.covers, [...new Set(file.covers)].sort(), `${name}: covers sorted, each once`);
    for (const item of file.covers!) {
      assert.match(item, /^(events|visuals|accepts|stages|readBack)\.[A-Za-z-]+(\.[A-Za-z]+)?$/, `${name}: ${item}`);
      union.add(item);
    }
  }
  // Spec §1's events the SDKs handle, with the new ones (§6.1's SDK_WIRE marks each "apps").
  const events = ['conversation', 'step', 'delta', 'reset', 'lead', 'sources', 'visuals', 'text', 'next', 'offer', 'choices', 'stopped', 'done', 'error'];
  const kinds = ['table', 'numbers', 'steps', 'options', 'place', 'video', 'diagram', 'unknown'];
  const stages = ['start', 'search', 'read', 'files', 'page', 'check', 'fix'];
  const fields = ['events.step.stage', 'events.text.lead', 'events.next.questions', 'events.error.message', 'events.error.down', 'visuals.table.wide', 'visuals.table.compare', 'visuals.table.more', 'visuals.optionsItem.open', 'visuals.optionsItem.ask', 'visuals.placeItem.link', 'visuals.diagramNode.more', 'visuals.diagramLink.label'];
  const wanted = [
    ...events.map((e) => `events.${e}`),
    ...kinds.map((k) => `visuals.${k}`),
    ...stages.map((s) => `stages.${s}`),
    ...['visuals', 'layout', 'offers', 'form-kinds'].map((a) => `accepts.${a}`),
    ...fields,
    ...['visuals', 'lead', 'next'].map((f) => `readBack.${f}`),
  ];
  for (const item of wanted) assert.ok(union.has(item), `no fixture covers ${item}`);
});

test('the sdk-parity fixtures are today\'s wire: no [n] marker in any delta, text or text form', () => {
  for (const name of parityNames()) {
    for (const raw of streamOf(name).split('\n').filter((l) => l.trim())) {
      const event = JSON.parse(raw) as { type: string; text?: string; visuals?: { text?: string }[] };
      const texts = [event.text, ...(event.visuals ?? []).map((v) => v.text)].filter((t): t is string => typeof t === 'string');
      for (const text of texts) assert.doesNotMatch(text, /\[\d{1,3}(,\s*\d{1,3})*\]/, `${name}: ${event.type}`);
      // The backend keeps at most two visuals an answer, the second only of another kind (its
      // VISUAL_LIMITS.perAnswer and show_visual's same_kind refusal).
      if (event.type === 'visuals') {
        const kinds = (event.visuals as { kind?: string }[]).map((v) => v.kind);
        assert.ok(kinds.length <= 2, `${name}: at most two visuals`);
        assert.equal(new Set(kinds).size, kinds.length, `${name}: each visual of another kind`);
      }
    }
  }
});

test('each sdk-parity fixture has its read-back; getTranscript asks with its draws and gives the entries its callbacks file holds', async () => {
  for (const name of parityNames()) {
    assert.ok(existsSync(join(FIXTURES, `${name}.read-back.json`)), `${name}.read-back.json is beside it`);
    // The cut case and read-back-next have tests of their own below.
    if (name.startsWith('case-cut-')) continue;
    const { c } = setUp(name);
    fake.reply(new FakeResponse({ headers: NDJSON, body: lineChunks(streamOf(name)) }));
    await c.sendMessage('Hello');
    await flush();
    fake.reply(fixtureReadBack(name, sends()[sends().length - 1].json.clientId));
    const entries = JSON.parse(JSON.stringify(await c.getTranscript()));
    const query = readBackQuery(setupOf(name).draws);
    assert.equal(fake.last!.url, `${BASE}/v1/chat/${idOf(name)}${query}`, name);
    const file = callbacksOf(name)!;
    if (process.env.WRITE_CALLBACKS === '1' && name !== 'read-back-next') {
      writeFileSync(join(FIXTURES, `${name}.callbacks.json`), `${JSON.stringify({ ...file, transcript: entries }, null, 2)}\n`);
      continue;
    }
    assert.deepEqual(entries, file.transcript, `${name}: getTranscript`);
  }
});

test('case-cut-after-visuals: the recovery read-back asks the same accepts and gives the same visuals, lead and next', async () => {
  const name = 'case-cut-after-visuals';
  const { c, calls } = setUp(name);
  fake.reply(new FakeResponse({ headers: NDJSON, body: lineChunks(streamOf(name)) }));
  await c.sendMessage('Which plan?');
  await flush();
  assert.equal(of(calls, 'onAnswer').length, 0, 'nothing answered before the read-back');
  fake.reply(fixtureReadBack(name, sends()[0].json.clientId));
  await tick(clock, FOLLOW_WAITS[0]);
  assert.equal(fake.last!.method, 'GET');
  assert.equal(fake.last!.url, `${BASE}/v1/chat/${idOf(name)}?accepts=visuals,layout`);
  assert.deepEqual(calls, callbacksOf(name)!.calls);
  // The read-back's are the stream's: the visuals the cut left, and the box and chips it never sent.
  const answer = of(calls, 'onAnswer')[0].args[0] as BlueAnswer;
  assert.deepEqual(answer.visuals?.map((v) => v.kind), ['table']);
  assert.equal(clock.pending, 0);
});

test('read-back-next: getTranscript asks with the draws; visuals and lead on each answer, next on the last only', async () => {
  const name = 'read-back-next';
  const { c, calls } = setUp(name);
  fake.reply(new FakeResponse({ headers: NDJSON, body: lineChunks(streamOf(name)) }));
  await c.sendMessage('Does Plus include classes?');
  await flush();
  assert.deepEqual(calls, callbacksOf(name)!.calls);

  fake.reply(fixtureReadBack(name));
  const entries = await c.getTranscript();
  assert.equal(fake.last!.url, `${BASE}/v1/chat/${idOf(name)}?accepts=visuals,layout`);
  assert.deepEqual(JSON.parse(JSON.stringify(entries)), callbacksOf(name)!.transcript);

  // A text-only app (no onAnswer) keeps each visual's text form in the words.
  const textOnly = blueConversation(api, clock, idOf(name));
  fake.reply(fixtureReadBack(name));
  const read = (await textOnly.getTranscript()) as { text: string; visuals?: { text: string }[] }[];
  assert.equal(read[1].text, `${jsonOf(`${name}.read-back.json`).messages[1].content}\n\n${read[1].visuals![0].text}`);
  assert.equal(read[3].text, jsonOf(`${name}.read-back.json`).messages[3].content);
});

test('draws-off: the body asks for no visuals or layout (forms only, while listened for), and the read-back no accepts', async () => {
  const name = 'draws-off';
  const { c } = setUp(name);
  fake.reply(new FakeResponse({ headers: NDJSON, body: lineChunks(streamOf(name)) }));
  await c.sendMessage('Which plan?');
  await flush();
  assert.deepEqual(sends()[0].json.accepts, ['offers'], 'onActionReceived is among the seven');
  fake.reply(jsonResponse({ _id: idOf(name), answering: false, messages: [], metadata: {}, details: [] }));
  await c.getTranscript();
  assert.equal(fake.last!.url, `${BASE}/v1/chat/${idOf(name)}`);

  // With no action listener, no accepts at all: 7.1.2's body.
  const bare = blueConversation(api, clock, idOf(name));
  record(bare, ['onMessage', 'onAnswer']);
  fake.reply(new FakeResponse({ headers: NDJSON, body: lineChunks(streamOf(name)) }));
  await bare.sendMessage('Which plan?');
  await flush();
  assert.ok(!('accepts' in sends()[1].json));
});

test("the body's accepts and the read-back's query for each draws mix, with and without an action listener", async () => {
  const mixes: [BlueDraw[], string[]][] = [
    [[], []],
    [['visuals'], ['visuals']],
    [['layout'], ['layout']],
    [['visuals', 'layout'], ['visuals', 'layout']],
    [['layout', 'visuals'], ['layout', 'visuals']],
    [['visuals', 'visuals', 'layout'], ['visuals', 'layout']],
    [['form-kinds'], ['form-kinds']],
    [['visuals', 'layout', 'form-kinds'], ['visuals', 'layout', 'form-kinds']],
  ];
  for (const [draws, words] of mixes) {
    for (const forms of [false, true]) {
      api.configure({ draws });
      const c = blueConversation(api, clock, ID);
      if (forms) c.onActionReceived(() => undefined);
      fake.reply(hi());
      await c.sendMessage('Hello');
      await flush();
      const body = sends()[sends().length - 1].json;
      const expected = [...(forms ? ['offers'] : []), ...words];
      const label = `draws [${draws.join(', ')}], forms ${forms}`;
      if (expected.length) assert.deepEqual(body.accepts, expected, label);
      else assert.ok(!('accepts' in body), `${label}: no accepts, as 7.1.2`);
      fake.reply(jsonResponse({ _id: ID, answering: false, messages: [], metadata: {}, details: [] }));
      await c.getTranscript();
      assert.equal(fake.last!.url, `${BASE}/v1/chat/${ID}${words.length ? `?accepts=${words.join(',')}` : ''}`, label);
    }
  }
});

test('configure({ draws }) changes every conversation of the instance from its next send', async () => {
  const one = blueConversation(api, clock, ID);
  const two = blueConversation(api, clock, '0000000000000000000000c2');
  fake.reply(hi(), hi('0000000000000000000000c2'));
  await one.sendMessage('Hello');
  api.configure({ draws: ['layout'] });
  await two.sendMessage('Hello');
  await flush();
  assert.ok(!('accepts' in sends()[0].json));
  assert.deepEqual(sends()[1].json.accepts, ['layout']);
});

test('next is read as readNext reads it, through the stream and the read-back: 2 or 3, each at most 80 characters, each once', async () => {
  api.configure({ draws: ['layout'] });
  const long = 'x'.repeat(NEXT_QUESTION_MAX + 1);
  const cases: [unknown, string[]][] = [
    [['Where can\n I park?', 'Where can I park?', long, 'Is there a pool?', 'Can I freeze it?', 'Do you have lockers?'], ['Where can I park?', 'Is there a pool?', 'Can I freeze it?']],
    [['Only one?'], []],
    [['One?', long], []],
    [['One?', 7, null, 'Two?'], ['One?', 'Two?']],
    [['x'.repeat(NEXT_QUESTION_MAX), 'Two?'], ['x'.repeat(NEXT_QUESTION_MAX), 'Two?']],
    ['not a list', []],
  ];
  for (const [questions, expected] of cases) {
    const c = blueConversation(api, clock, ID);
    const calls = record(c, ['onAnswer']);
    fake.reply(
      new FakeResponse({
        headers: NDJSON,
        body: lineChunks([line({ type: 'conversation', conversationId: ID }), line({ type: 'text', text: 'Yes.' }), line({ type: 'next', questions }), line({ type: 'done' })].join('')),
      })
    );
    await c.sendMessage('Hello');
    await flush();
    assert.deepEqual((calls[0].args[0] as BlueAnswer).next, expected, JSON.stringify(questions));

    fake.reply(jsonResponse({ _id: ID, answering: false, messages: [{ _id: 'm1', role: 'assistant', content: 'Yes.', sources: [], at: '2026-12-09T10:00:00.000Z', next: questions }] }));
    const [entry] = (await c.getTranscript()) as { next?: string[] }[];
    assert.deepEqual(entry.next ?? [], expected, `read back: ${JSON.stringify(questions)}`);
  }
});

test('a chip press is an ordinary send: its words, a new clientId, the same accepts and queue; the library never presses one', async () => {
  const name = 'answer-layout';
  const { c, calls } = setUp(name);
  const hand = handBody();
  fake.reply(new FakeResponse({ headers: NDJSON, body: lineChunks(streamOf(name)) }), hand.response as unknown as FakeResponse);
  await c.sendMessage('Does Plus include classes?');
  await flush();
  await tick(clock, 60_000);
  assert.equal(sends().length, 1, 'nothing sent for the chips on its own');
  const { next } = of(calls, 'onAnswer')[0].args[0] as BlueAnswer;
  assert.equal(next!.length, 3);

  // Pressed while a second answer still streams: queued behind it, as any message is.
  const sent = c.sendMessage('And on weekends?');
  await flush();
  const chip = c.sendMessage(next![1]);
  await flush();
  assert.equal(sends().length, 2, 'the chip waits for the stream before it');
  fake.reply(hi(idOf(name)));
  hand.push(line({ type: 'conversation', conversationId: idOf(name) }) + line({ type: 'text', text: 'Yes.' }) + line({ type: 'done' }));
  hand.close();
  await sent;
  await chip;
  await flush();
  const [first, , pressed] = sends().map((r) => r.json);
  assert.equal(pressed.message, 'Can I bring a guest to a class?');
  assert.deepEqual(pressed.accepts, first.accepts);
  assert.deepEqual(pressed.accepts, ['offers', 'visuals', 'layout']);
  assert.notEqual(pressed.clientId, first.clientId);
  assert.deepEqual(Object.keys(pressed).sort(), Object.keys(first).sort(), 'the same body as a typed message');
});

test("a 409's hold reads back with the same accepts, then sends with the same clientId and accepts", async () => {
  api.configure({ draws: ['visuals', 'layout'] });
  const c = blueConversation(api, clock, ID);
  const calls = record(c, ['onAnswer']);
  fake.reply(jsonResponse({ error: { code: 'busy' } }, 409));
  const held = c.sendMessage('Hello');
  await flush();
  fake.reply(jsonResponse({ _id: ID, answering: false, messages: [], metadata: {}, details: [] }), hi());
  await tick(clock, FOLLOW_WAITS[0]);
  await held;
  await flush();
  assert.deepEqual(
    fake.requests.map((r) => `${r.method} ${r.url.replace(BASE, '')}`),
    ['POST /v1/chat', `GET /v1/chat/${ID}?accepts=visuals,layout`, 'POST /v1/chat']
  );
  assert.equal(sends()[0].json.clientId, sends()[1].json.clientId);
  assert.deepEqual(sends()[1].json.accepts, ['visuals', 'layout']);
  assert.deepEqual(calls[0].args, [{ text: 'Hi.', sources: [], visuals: [], lead: false, next: [] }]);
});
