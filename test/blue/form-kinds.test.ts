// A form's newer field kinds (sdk-parity spec D6 (a): date and time and pick several now, address
// later): draws: ['form-kinds'] adds the backend's FIELD_ACCEPTS.kinds word to each send's
// `accepts` and to the read-backs' `?accepts=`, the offer's fields come as their own kinds, and a
// pick several's picks may be pressed as a list. Draws off: the body, the offer and a press are
// 7.1.2's. The date and time check is the backend's dateTimeParts, its cases copied from the
// backend's test/forms.test.ts at dev 45018020.
import { FakeWebSocket, appKey } from './helpers';
import { clearLogs } from '../fakes/console';
import { FakeFetch, FakeResponse, jsonResponse } from '../fakes/fetch';
import { FakeClock } from '../fakes/clock';
import { Call, NDJSON, blueConversation, flush, lineChunks, names, record, tick } from './answers';
import { callbacksOf, jsonOf, streamOf } from './fixtures';
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { CaptivateChatAPI } from '../../src/api/CaptivateChatAPI';
import { Conversation } from '../../src/api/Conversation';
import { FOLLOW_WAITS } from '../../src/api/blue/answer';
import { BlueOfferField, isDateTimeValue, picksValue } from '../../src/api/blue/forms';
import { BlueDraw, readBackQuery, readDraws } from '../../src/api/blue/layout';
import { BlueOffer } from '../../src/api/blue/ndjson';
import { pressValues } from '../../src/api/blue/offers';
import { BlueError } from '../../src/api/blue/transport';
import { SETUP_WORDS, WORDS } from '../../src/api/blue/words';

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
const KINDS = 'offer-form-kinds';
const OFF = 'offer-form-kinds-off';
const idOf = (name: string): string => JSON.parse(streamOf(name).split('\n')[0]).conversationId;
const offerOf = (name: string): BlueOffer => JSON.parse(streamOf(name).split('\n')[5]).offer;
const sends = () => fake.requests.filter((r) => r.method === 'POST' && r.url === `${BASE}/v1/chat`);
const presses = () => fake.requests.filter((r) => r.method === 'POST' && r.url.includes('/offers/'));
const of = (calls: Call[], listener: string) => calls.filter((c) => c.listener === listener);

/** A fixture's stream sent with the draws given, every listener recorded. */
async function offered(name: string, draws: BlueDraw[]): Promise<{ c: Conversation; calls: Call[] }> {
  api.configure({ draws });
  const c = blueConversation(api, clock, idOf(name));
  const calls = record(c);
  fake.reply(new FakeResponse({ headers: NDJSON, body: lineChunks(streamOf(name)) }));
  await c.sendMessage("I'd like a test ride");
  await flush();
  return { c, calls };
}

test("'form-kinds' is a draws word: kept once in the fixed order, mixed with the others; its look-alikes and 'address' refused", () => {
  assert.deepEqual(readDraws(['form-kinds']), ['form-kinds']);
  assert.deepEqual(readDraws(['form-kinds', 'visuals', 'form-kinds', 'layout']), ['visuals', 'layout', 'form-kinds']);
  for (const bad of [['forms'], ['form_kinds'], ['Form-Kinds'], ['address'], ['offers']]) assert.throws(() => readDraws(bad), { message: SETUP_WORDS.draws });
  assert.equal(readBackQuery(['form-kinds']), '?accepts=form-kinds');
  assert.equal(readBackQuery(['visuals', 'layout', 'form-kinds']), '?accepts=visuals,layout,form-kinds');
});

test("the body's accepts: 'form-kinds' after the forms' word, while drawn; draws off, 7.1.2's body", async () => {
  const { c } = await offered(KINDS, ['form-kinds']);
  assert.deepEqual(sends()[0].json.accepts, ['offers', 'form-kinds'], 'onActionReceived is among the seven');
  api.configure({ draws: [] });
  fake.reply(new FakeResponse({ headers: NDJSON, body: lineChunks(streamOf(KINDS)) }));
  await c.sendMessage("I'd like a test ride");
  await flush();
  assert.deepEqual(sends()[1].json.accepts, ['offers'], 'no new word once off');
  // No action listener: the word alone, which the backend reads only on a form it would send.
  const bare = blueConversation(api, clock, idOf(KINDS));
  record(bare, ['onAnswer']);
  api.configure({ draws: ['form-kinds'] });
  fake.reply(new FakeResponse({ headers: NDJSON, body: lineChunks(streamOf(KINDS)) }));
  await bare.sendMessage('Hello');
  await flush();
  assert.deepEqual(sends()[2].json.accepts, ['form-kinds']);
});

test('offer-form-kinds: the four kinds go to onActionReceived and onAnswer as they came, nothing else added', async () => {
  const { calls } = await offered(KINDS, ['form-kinds']);
  assert.deepEqual(calls, callbacksOf(KINDS)!.calls);
  const offer = offerOf(KINDS);
  assert.deepEqual(of(calls, 'onActionReceived')[0].args, [[{ id: offer.id, data: offer }]]);
  // 'form-kinds' brings no new answer field: the answer is 7.1.2's shape.
  assert.deepEqual(Object.keys(of(calls, 'onAnswer')[0].args[0] as object).sort(), ['offer', 'sources', 'text']);
  const fields = offer.fields as BlueOfferField[];
  assert.deepEqual(fields.map((f) => f.kind), ['date_time', 'multi_choice', 'stepper', 'rating']);
  const bikes = fields[1];
  assert.ok(bikes.kind === 'multi_choice');
  assert.deepEqual([bikes.options.length, bikes.max], [4, 2]);
});

test("offer-form-kinds-off: the backend's plain boxes for an app that draws nothing, passed on as 7.1.2 does", async () => {
  const { calls } = await offered(OFF, []);
  assert.deepEqual(calls, callbacksOf(OFF)!.calls);
  const offer = offerOf(OFF);
  assert.deepEqual((offer.fields as BlueOfferField[]).map((f) => f.kind), ['text', 'choice', 'choice', 'choice']);
  assert.match(String(offer.intro), /a date and a time, for example 21 October 2026 at 3pm\.$/);
  assert.deepEqual(Object.keys(of(calls, 'onAnswer')[0].args[0] as object).sort(), ['offer', 'sources', 'text']);
});

test('a press of the four kinds: picks as a list sent one a line, a stepper as its digits, a date and time as wall time', async () => {
  const { c, calls } = await offered(KINDS, ['form-kinds']);
  calls.length = 0;
  const offer = offerOf(KINDS);
  fake.reply(jsonResponse(jsonOf(`${KINDS}.press.json`)));
  await c.sendAction(offer.id, { values: { when: '2026-11-14T10:00', bikes: ['Folding bike', 'Electric bike'], riders: 3, visit: '4' } });
  assert.equal(presses()[0].url, `${BASE}/v1/chat/${idOf(KINDS)}/offers/${offer.id}`);
  assert.deepEqual(presses()[0].json.values, { when: '2026-11-14T10:00', bikes: 'Folding bike\nElectric bike', riders: '3', visit: '4' });
  const text = 'Thanks! The workshop will email you to confirm.';
  assert.deepEqual(names(calls), ['onMessage', 'onAnswer']);
  assert.deepEqual(calls[1].args, [{ text, sources: [], offer: jsonOf(`${KINDS}.press.json`) }]);
  // Already one a line, as the backend keeps it: sent as given.
  fake.reply(jsonResponse({ offer: { id: offer.id, status: 'sent' }, messages: [] }));
  await c.sendAction(offer.id, { values: { bikes: 'Folding bike\nElectric bike' } });
  assert.deepEqual(presses()[1].json.values, { bikes: 'Folding bike\nElectric bike' });
});

test("a list pressed while 'form-kinds' isn't drawn, or a pick that isn't one line of text: refused before sending, named", async () => {
  const { c } = await offered(OFF, []);
  const offer = offerOf(OFF);
  const refused = (await c.sendAction(offer.id, { values: { when: 'tomorrow', bikes: ['Folding bike'] } }).catch((e) => e)) as BlueError;
  assert.equal(refused.errorDesc, WORDS.formRefused);
  assert.deepEqual(refused.fields, ['bikes']);
  assert.equal(presses().length, 0);
  // The same values, drawn: a pick with a line break would read as two picks, and a pick that isn't text is no pick.
  assert.deepEqual(pressValues({ bikes: ['Folding bike'] }, ['form-kinds']), { bikes: 'Folding bike' });
  assert.deepEqual(pressValues({ bikes: [] }, ['form-kinds']), { bikes: '' });
  for (const bad of [['Folding\nbike'], ['Folding bike\r'], ['Folding bike', 3], [null], [['Folding bike']]]) {
    const each = pressValues({ bikes: bad, when: '2026-11-14T10:00' }, ['form-kinds']) as BlueError;
    assert.ok(each instanceof Error, JSON.stringify(bad));
    assert.deepEqual(each.fields, ['bikes']);
  }
  assert.ok(pressValues({ bikes: ['Folding bike'] }) instanceof Error, 'no draws given: refused, as 7.1.2');
  assert.equal(picksValue(['City commuter', 'Gravel bike']), 'City commuter\nGravel bike');
  assert.equal(picksValue(['a', 1]), null);
});

test('a cut answer read back asks with form-kinds and gives the offer as the read-back sends it', async () => {
  api.configure({ draws: ['form-kinds'] });
  const id = idOf(KINDS);
  const c = blueConversation(api, clock, id);
  const calls = record(c);
  fake.reply(new TypeError('fetch failed'));
  await c.sendMessage("I'd like a test ride");
  await flush();
  const offer = offerOf(KINDS);
  const clientId = sends()[0].json.clientId as string;
  fake.reply(
    jsonResponse({
      _id: id,
      answering: false,
      messages: [
        { _id: 'm1', seq: 1, role: 'user', content: "I'd like a test ride", sources: [], at: '2026-12-09T10:00:15.000Z', clientId },
        { _id: 'm2', seq: 2, role: 'assistant', content: "Here's the form.", sources: [], at: '2026-12-09T10:00:16.000Z', offer },
      ],
      metadata: {},
      details: [],
    })
  );
  await tick(clock, FOLLOW_WAITS[0]);
  assert.equal(fake.last!.method, 'GET');
  assert.equal(fake.last!.url, `${BASE}/v1/chat/${id}?accepts=form-kinds`);
  assert.deepEqual(names(calls), ['onMessage', 'onActionReceived', 'onAnswer']);
  assert.deepEqual(of(calls, 'onActionReceived')[0].args, [[{ id: offer.id, data: offer }]]);
});

test('getTranscript asks with form-kinds; with draws off, no query as 7.1.2', async () => {
  const id = idOf(KINDS);
  api.configure({ draws: ['form-kinds'] });
  const c = blueConversation(api, clock, id);
  fake.reply(jsonResponse({ _id: id, answering: false, messages: [], metadata: {}, details: [] }));
  await c.getTranscript();
  assert.equal(fake.last!.url, `${BASE}/v1/chat/${id}?accepts=form-kinds`);
  api.configure({ draws: [] });
  fake.reply(jsonResponse({ _id: id, answering: false, messages: [], metadata: {}, details: [] }));
  await c.getTranscript();
  assert.equal(fake.last!.url, `${BASE}/v1/chat/${id}`);
});

// The backend's own cases (test/forms.test.ts, "date and time: …" at dev 45018020): what its check
// takes for a date_time field is what isDateTimeValue takes.
test("isDateTimeValue: the backend's cases, wall time with both parts, a real date and a real time", () => {
  assert.equal(isDateTimeValue('2026-11-14T10:00'), true);
  for (const bad of ['2026-11-14', '2026-11-14T', 'T10:00', '2026-02-30T10:00', '2026-11-14T24:00', '2026-11-14T10:60', '14/11/2026 10:00', '2026-11-14T10:00Z']) {
    assert.equal(isDateTimeValue(bad), false, bad);
  }
  assert.equal(isDateTimeValue(''), false);
});

test("isDateTimeValue: a year under 1900 (a native box's half-typed “0026”) is refused, never read as 1926", () => {
  for (const bad of ['0026-11-14T10:00', '0099-02-29T10:00', '1899-12-31T23:59']) assert.equal(isDateTimeValue(bad), false, bad);
  assert.equal(isDateTimeValue('1900-01-01T00:00'), true);
  assert.equal(isDateTimeValue('2028-02-29T09:30'), true, 'a leap day');
});
