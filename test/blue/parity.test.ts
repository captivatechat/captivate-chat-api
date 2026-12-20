// The parity test (sdk-parity spec §6.2): contract/blue-wire.json is the SDK's copy of the
// backend's wire list (SDK_WIRE), written by the backend's `npm run sdk:wire`, never by hand. It
// fails when any "apps" event, field, visual kind, value, accepts word or stage in the copy has no
// fixture whose callbacks file covers it; a fixture covers only what its stream really sends (or
// its setup really asks for), and then runs to its callbacks file, so a name added without a real
// parse fails. An "apps" item the copy's waivers exempt this SDK from (a waiver with no "sdk", or
// "sdk": "ts") needs no fixture, and no fixture may cover it. Vienna's tests/Vienna.Tests/Blue/ParityTests.cs is the same test over the same files.
//
// Then the sdk-parity fixtures and checks of spec §5 beyond what answer.test reads from every
// fixture: today's wire, the cut after visuals read back, getTranscript on read-back-next, the
// draws-off body, the body's accepts and the read-back's query for each draws mix, next's caps
// through the stream and the read-back, and a chip pressed as an ordinary send.
import { FakeWebSocket, appKey } from './helpers';
import { clearLogs } from '../fakes/console';
import { FakeFetch, FakeResponse, RecordedRequest, jsonResponse } from '../fakes/fetch';
import { FakeClock } from '../fakes/clock';
import { Call, NDJSON, blueConversation, flush, handBody, lineChunks, record, tick } from './answers';
import { FIXTURES, WIRE_COPY, callbacksOf, coveringNames, jsonOf, parityNames, setupOf, streamOf } from './fixtures';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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

/** A waiver as the backend writes it: an item an SDK knowingly lacks, with who said so. No sdk: both SDKs. */
interface WireWaiver {
  item: string;
  why: string;
  by: string;
  on: string;
  sdk?: 'ts' | 'dotnet';
}

/** The copy as the backend writes it: its revision, each item with who gets it, and the waivers. */
interface WireCopy {
  revision: number;
  items: Record<string, string>;
  waivers: WireWaiver[];
}

const isWaiver = (value: unknown): value is WireWaiver => {
  const w = objectOf(value);
  return (
    !!w &&
    ['item', 'why', 'by', 'on'].every((key) => typeof w[key] === 'string' && (w[key] as string).length > 0) &&
    (w.sdk === undefined || w.sdk === 'ts' || w.sdk === 'dotnet')
  );
};

function readWireCopy(): WireCopy {
  const json: unknown = JSON.parse(readFileSync(WIRE_COPY, 'utf8'));
  const copy = json as Partial<WireCopy> | null;
  assert.ok(copy && Number.isInteger(copy.revision), `${WIRE_COPY}: a revision`);
  assert.ok(copy.items && typeof copy.items === 'object' && Object.values(copy.items).every((r) => typeof r === 'string'), `${WIRE_COPY}: items`);
  const waivers: unknown = copy.waivers ?? [];
  assert.ok(Array.isArray(waivers) && waivers.every(isWaiver), `${WIRE_COPY}: waivers, each with item, why, by and on`);
  return { revision: copy.revision!, items: copy.items, waivers };
}

/** The items the copy's waivers exempt this SDK from: those with no sdk, or this one's. */
const waivedHere = (waivers: WireWaiver[]): Set<string> => new Set(waivers.filter((w) => w.sdk === undefined || w.sdk === 'ts').map((w) => w.item));

/**
 * What only this SDK names, beside the wire's items: the unknown rule (spec §4.3) and the
 * recovery and transcript read-backs (§2.6). Not on the wire, so not checked against a stream.
 */
const SDK_OWN = new Set(['visuals.unknown', 'visuals.unknown.shape', 'readBack.visuals', 'readBack.lead', 'readBack.next']);

/** The items a visual's lists hold, by the name the copy gives their fields. */
const VISUAL_ITEMS: Record<string, Record<string, string>> = {
  table: { columns: 'tableColumn', rows: 'tableRow' },
  numbers: { items: 'numbersItem' },
  steps: { steps: 'stepsItem' },
  options: { options: 'optionsItem' },
  place: { places: 'placeItem' },
  diagram: { nodes: 'diagramNode', links: 'diagramLink' },
};

const objectOf = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
const objectsOf = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.map(objectOf).filter((o): o is Record<string, unknown> => o !== null) : [];

/**
 * Every wire item a fixture really exercises: each line's type and fields, each source's and
 * picture's fields, each visual's kind, fields, items' fields and diagram shape, each step's
 * stage, and the accepts words its setup sends (its draws, and offers while onActionReceived is
 * registered).
 */
function exercised(name: string): Set<string> {
  const seen = new Set<string>();
  for (const raw of streamOf(name).split('\n').filter((l) => l.trim())) {
    const event = objectOf(JSON.parse(raw) as unknown);
    if (!event || typeof event.type !== 'string') continue;
    const type = event.type;
    seen.add(`events.${type}`);
    for (const key of Object.keys(event)) if (key !== 'type') seen.add(`events.${type}.${key}`);
    if (type === 'step' && typeof event.stage === 'string') seen.add(`stages.${event.stage}`);
    if (type === 'sources') {
      for (const source of objectsOf(event.sources)) {
        for (const key of Object.keys(source)) seen.add(`events.sourcesItem.${key}`);
        for (const picture of objectsOf(source.pictures)) for (const key of Object.keys(picture)) seen.add(`events.picture.${key}`);
      }
    }
    if (type === 'visuals') {
      for (const visual of objectsOf(event.visuals)) {
        if (typeof visual.kind !== 'string') continue;
        const kind = visual.kind;
        seen.add(`visuals.${kind}`);
        for (const key of Object.keys(visual)) if (key !== 'kind') seen.add(`visuals.${kind}.${key}`);
        for (const [list, owner] of Object.entries(VISUAL_ITEMS[kind] ?? {})) {
          for (const item of objectsOf(visual[list])) for (const key of Object.keys(item)) seen.add(`visuals.${owner}.${key}`);
        }
        if (kind === 'diagram' && typeof visual.shape === 'string') seen.add(`values.diagramShape.${visual.shape}`);
      }
    }
  }
  const { draws, listeners } = setupOf(name);
  for (const word of draws) seen.add(`accepts.${word}`);
  if (listeners.includes('onActionReceived')) seen.add('accepts.offers');
  if (listeners.includes('onModelGone') || listeners.includes('onAnsweredBy')) seen.add('accepts.models');
  if (listeners.includes('onLevelLimited')) seen.add('accepts.levels');
  return seen;
}

test('contract/blue-wire.json: every "apps" item is covered by a fixture, and every covered name is the wire\'s or this SDK\'s own', () => {
  const { items, waivers } = readWireCopy();
  const waived = waivedHere(waivers);
  // The sdk-parity fixtures (spec §5 and the three the copy asked for) each cover something.
  const parity = parityNames();
  assert.equal(parity.length, 26);
  for (const name of parity) {
    const file = callbacksOf(name)!;
    assert.ok(file.about && Array.isArray(file.draws) && file.calls.length > 0 && file.covers, name);
  }
  const names = coveringNames();
  const union = new Set<string>();
  for (const name of names) {
    const file = callbacksOf(name)!;
    assert.ok(file.covers!.length > 0, `${name} covers something`);
    assert.deepEqual(file.covers, [...new Set(file.covers)].sort(), `${name}: covers sorted, each once`);
    for (const item of file.covers!) {
      assert.ok(items[item] === 'apps' || SDK_OWN.has(item), `${name} covers ${item}, which the copy doesn't give apps`);
      union.add(item);
    }
  }
  const missing = Object.entries(items)
    .filter(([item, reach]) => reach === 'apps' && !union.has(item) && !waived.has(item))
    .map(([item]) => item);
  assert.deepEqual(missing, [], `no fixture covers: ${missing.join(', ')}`);
  // A waiver is the backend's to drop: a fixture covering a waived item means the waiver is stale.
  for (const item of waived) assert.ok(!union.has(item), `a fixture covers ${item}, which the copy waives for this SDK: ask for the waiver to go`);
});

test("each fixture covers only what it exercises: every event, field, kind, value and stage it names is on its stream, every accepts word in its setup", () => {
  const unmet: string[] = [];
  for (const name of coveringNames()) {
    const seen = exercised(name);
    for (const item of callbacksOf(name)!.covers!) if (!SDK_OWN.has(item) && !seen.has(item)) unmet.push(`${name}: ${item}`);
  }
  assert.deepEqual(unmet, [], 'covered, but not on the stream or in the setup');
});

test('each covering fixture runs to its callbacks file: its calls, set up as the file says, read one line a chunk', async () => {
  for (const name of coveringNames()) {
    // The cut cases end in a read-back: tested on their own below.
    if (name.startsWith('case-cut-')) continue;
    const { c, calls } = setUp(name);
    fake.reply(new FakeResponse({ headers: NDJSON, body: lineChunks(streamOf(name)) }));
    await c.sendMessage('Hello');
    await flush();
    assert.equal(clock.pending, 0, `${name}: nothing is left waiting`);
    assert.deepEqual(JSON.parse(JSON.stringify(calls)), callbacksOf(name)!.calls, name);
  }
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
    [['layout', 'visuals'], ['visuals', 'layout']],
    [['form-kinds', 'layout', 'visuals'], ['visuals', 'layout', 'form-kinds']],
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
