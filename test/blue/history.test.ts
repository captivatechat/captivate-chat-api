// A chat opened again (GET /v1/chat/:id through getTranscript): the bot's open form, what became of
// a sent one, voice, the offline reply, an answer still being written, and links that run out; and
// what an answer read back after a dropped connection gives.
import { FakeWebSocket, appKey } from './helpers';
import { clearLogs } from '../fakes/console';
import { FakeFetch, FakeResponse, jsonResponse } from '../fakes/fetch';
import { FakeStorage } from '../fakes/storage';
import { FakeClock } from '../fakes/clock';
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { CaptivateChatAPI } from '../../src/api/CaptivateChatAPI';
import { Conversation } from '../../src/api/Conversation';
import type { BlueTranscriptEntry } from '../../src/index';
import { jsonOf } from './fixtures';

const ID = '0000000000000000000000c1';
const OFFER = 'of-0000000000000000000000aa';
const AT = '2026-01-05T09:00:01.000Z';

let fake: FakeFetch;
let clock: FakeClock;
let api: CaptivateChatAPI;

beforeEach(async () => {
  FakeWebSocket.reset();
  clearLogs();
  fake = new FakeFetch().install();
  clock = new FakeClock();
  api = await CaptivateChatAPI.create(appKey(), 'prod', { storage: new FakeStorage() });
  (api as any).blueClock = clock;
});

afterEach(() => {
  api.dispose();
  fake.restore();
});

const back = (messages: Record<string, unknown>[], body: Record<string, unknown> = {}) =>
  jsonResponse({ _id: ID, createdAt: AT, updatedAt: AT, messages, answering: false, metadata: {}, details: [], ...body });

async function created(): Promise<Conversation> {
  fake.reply(jsonResponse({ conversationId: ID, greeting: null, details: [] }, 201));
  return api.createConversation('user-1', {}, {}, 'user-first');
}

const read = async (c: Conversation) => (await c.getTranscript()) as BlueTranscriptEntry[];
const flush = async () => {
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
};
const offer = (more: Record<string, unknown> = {}) => ({
  id: OFFER, kind: 'form', title: 'Request a quote', status: 'open', sendLabel: 'Send', fields: [{ name: 'email', label: 'Email', kind: 'email', required: true }], ...more,
});

test('a form still open comes back in the transcript, as the listener gave it, and can be sent', async () => {
  const c = await created();
  const recorded = jsonOf('offer.read-back.json');
  const stored = recorded.messages.find((m: any) => m.offer).offer;
  fake.reply(jsonResponse(recorded));
  const entry = (await read(c)).find((m) => m.offer);
  assert.equal(entry!.from, 'bot');
  assert.deepEqual(entry!.offer, stored);
  fake.reply(jsonResponse({ offer: { id: stored.id, status: 'sent' }, messages: [] }));
  await c.sendAction(entry!.offer!.id, { choice: 'send', values: { email: 'sam@example.com' } });
  assert.ok(fake.last!.url.endsWith(`/offers/${stored.id}`));
});

test('a closed form comes with its status, one the bot asks for in the chat not at all', async () => {
  const c = await created();
  fake.reply(back([
    { _id: 'm1', role: 'assistant', content: 'Here is the form.', at: AT, offer: offer({ status: 'expired' }) },
    { _id: 'm2', role: 'assistant', content: 'What is your email?', at: AT, offer: offer({ inChat: true }) },
    { _id: 'm3', role: 'assistant', content: 'Broken.', at: AT, offer: 'x' },
  ]));
  const [closed, asked, broken] = await read(c);
  assert.equal(closed.offer!.status, 'expired');
  assert.equal('offer' in asked, false);
  assert.equal('offer' in broken, false);
});

test('a sent form: its values on the customer\'s message, its state and course card on the reply', async () => {
  const c = await created();
  const course = {
    state: 'making', card: { title: 'Fire safety', description: 'For new staff', category: 'Safety', image: null, createdAt: AT },
    progress: { step: 2, of: 5 }, page: 'https://blue.example/c/abc', banner: 'x.png',
  };
  fake.reply(back([
    { _id: 'm1', role: 'user', content: 'Sent: Make a course', at: AT, submission: { submissionId: 's1', offerId: OFFER, title: 'Make a course', values: [{ label: 'Topic', value: 'Fire safety' }, { label: 3 }] } },
    { _id: 'm2', role: 'assistant', content: 'Your course is being made.', at: AT, offerResult: { offerId: OFFER, status: 'running', course, withCard: '' } },
    { _id: 'm3', role: 'assistant', content: 'I found it.', at: AT, offerResult: { offerId: OFFER, status: 'done', outcome: 'Shipped', link: 'https://shop.example/1', lookup: { at: AT } } },
  ]));
  const [sent, making, found] = await read(c);
  assert.deepEqual(sent.submission, { offerId: OFFER, title: 'Make a course', values: [{ label: 'Topic', value: 'Fire safety' }] });
  assert.deepEqual(making.offerResult, {
    offerId: OFFER, status: 'running', withCard: '',
    course: { state: 'making', card: { title: 'Fire safety', description: 'For new staff', category: 'Safety', createdAt: AT }, progress: { step: 2, of: 5 }, page: 'https://blue.example/c/abc' },
  });
  assert.deepEqual(found.offerResult, { offerId: OFFER, status: 'done', outcome: 'Shipped', link: 'https://shop.example/1', lookup: { at: AT } });
});

test('voice and the offline reply are marked only when they are so', async () => {
  const c = await created();
  fake.reply(back([
    { _id: 'm1', role: 'user', content: 'one', at: AT, spoken: true, clientId: 'abcdefghijklmnopqrstuv' },
    { _id: 'm2', role: 'assistant', content: 'Not here now.', at: AT, offline: true, stopped: false },
    { _id: 'm3', role: 'user', content: 'two', at: AT, offline: false },
  ]));
  const [spoken, offline, plain] = await read(c);
  assert.equal(spoken.spoken, true);
  assert.equal(offline.offline, true);
  for (const name of ['spoken', 'offline', 'offer', 'submission', 'offerResult']) assert.equal(name in plain, false, name);
});

test('answering says whether an answer was still being written at the last read', async () => {
  const c = await created();
  assert.equal(c.answering, false);
  fake.reply(back([{ _id: 'm1', role: 'user', content: 'Hello?', at: AT }], { answering: true }));
  await c.getTranscript();
  assert.equal(c.answering, true);
  fake.reply(back([{ _id: 'm1', role: 'user', content: 'Hello?', at: AT }, { _id: 'm2', role: 'assistant', content: 'Hi.', at: AT }]));
  await c.getTranscript();
  assert.equal(c.answering, false);
});

const file = (n: number, minutes: number) => ({ name: 'a.png', type: 'image/png', size: 12, url: `https://files.example/${n}`, expiresAt: new Date(minutes * 60_000).toISOString() });
const withFile = (n: number, minutes: number) => back([{ _id: 'm1', role: 'user', content: '', at: AT, attachments: [file(n, minutes)] }]);

test('a picture\'s link is renewed in place, once, shortly before it runs out', async () => {
  const c = await created();
  fake.reply(withFile(1, 15));
  const [entry] = await read(c);
  assert.deepEqual(entry.files, [{ filename: 'a.png', type: 'image/png', size: 12, url: 'https://files.example/1', expiresAt: new Date(15 * 60_000).toISOString() }]);
  const before = fake.requests.length;
  clock.tick(14 * 60_000 - 1);
  assert.equal(fake.requests.length, before);
  fake.reply(withFile(2, 29));
  clock.tick(1);
  await flush();
  assert.equal(fake.requests.length, before + 1);
  assert.equal(entry.files![0].url, 'https://files.example/2');
  assert.equal(entry.files![0].expiresAt, new Date(29 * 60_000).toISOString());
  clock.tick(60 * 60_000);
  await flush();
  assert.equal(fake.requests.length, before + 1);
  assert.equal(clock.pending, 0);
});

/** A page the tests hide and show. */
function fakePage(): { set(state: 'visible' | 'hidden'): void; listeners: number; remove(): void } {
  const heard = new Set<() => void>();
  const page = {
    visibilityState: 'visible',
    addEventListener: (_: string, run: () => void) => heard.add(run),
    removeEventListener: (_: string, run: () => void) => heard.delete(run),
  };
  (globalThis as any).document = page;
  return {
    set(state) {
      page.visibilityState = state;
      [...heard].forEach((run) => run());
    },
    get listeners() {
      return heard.size;
    },
    remove: () => delete (globalThis as any).document,
  };
}

test('on a page the links are renewed for as long as the chat is open, and wait while it is hidden', async () => {
  const c = await created();
  const page = fakePage();
  try {
    fake.reply(withFile(1, 15));
    const [entry] = await read(c);
    const before = fake.requests.length;
    fake.reply(withFile(2, 29));
    clock.tick(14 * 60_000);
    await flush();
    fake.reply(withFile(3, 43));
    clock.tick(14 * 60_000);
    await flush();
    assert.equal(entry.files![0].url, 'https://files.example/3');
    assert.equal(fake.requests.length, before + 2);

    page.set('hidden');
    clock.tick(3 * 60 * 60_000);
    await flush();
    assert.equal(fake.requests.length, before + 2, 'nothing is read while nobody looks');
    fake.reply(withFile(4, 230));
    page.set('visible');
    await flush();
    assert.equal(entry.files![0].url, 'https://files.example/4');
    assert.equal(page.listeners, 0);

    // A read that fails, or links that run out sooner, is tried again after ten minutes, never before.
    fake.reply(jsonResponse({ error: { code: 'internal', message: 'x' } }, 500));
    clock.tick(14 * 60_000);
    await flush();
    const tried = fake.requests.length;
    clock.tick(10 * 60_000 - 1);
    await flush();
    assert.equal(fake.requests.length, tried);
    fake.reply(withFile(5, 260));
    clock.tick(1);
    await flush();
    assert.equal(entry.files![0].url, 'https://files.example/5');
    page.set('hidden');
    clock.tick(14 * 60_000);
    api.releaseConversation(ID);
    assert.equal(clock.pending, 0);
    assert.equal(page.listeners, 0);
  } finally {
    page.remove();
  }
});

test('a renewal that fails keeps the link, and dispose() or releaseConversation() ends the wait', async () => {
  const c = await created();
  fake.reply(withFile(1, 15));
  const [entry] = await read(c);
  fake.reply(jsonResponse({ error: { code: 'internal', message: 'x' } }, 500));
  clock.tick(15 * 60_000);
  await flush();
  assert.equal(entry.files![0].url, 'https://files.example/1');
  fake.reply(withFile(1, 45));
  await c.getTranscript();
  assert.equal(clock.pending, 1);
  api.releaseConversation(ID);
  assert.equal(clock.pending, 0);
});

test('a chat that is gone or a refused key ends the renewal; the newest chat takes the watch; restartListeners opens it again', async () => {
  const c = await created();
  const page = fakePage();
  const other = '0000000000000000000000c2';
  try {
    for (const status of [404, 401, 403]) {
      fake.reply(withFile(1, 15 + clock.now() / 60_000));
      await c.getTranscript();
      fake.reply(jsonResponse({ error: { code: 'x', message: 'x' } }, status));
      clock.tick(14 * 60_000);
      await flush();
      assert.equal(clock.pending, 0, String(status));
    }
    fake.reply(withFile(1, 15 + clock.now() / 60_000));
    const [first] = await read(c);
    fake.reply(withFile(5, 15 + clock.now() / 60_000));
    const [second] = await read(api.getConversation(other));
    assert.equal(clock.pending, 1);
    const before = fake.requests.length;
    page.set('hidden');
    clock.tick(60 * 60_000);
    fake.reply(withFile(6, 15 + clock.now() / 60_000));
    page.set('visible');
    await flush();
    assert.equal(fake.requests.length, before + 1, 'one read, however many chats were opened');
    assert.ok(fake.last!.url.includes(other));
    assert.equal(second.files![0].url, 'https://files.example/6');
    assert.equal(first.files![0].url, 'https://files.example/1');

    c.detachListeners();
    assert.equal(clock.pending, 1, "the other chat's watch goes on");
    assert.equal(api.getConversation(ID), c);
    fake.reply(withFile(7, 15 + clock.now() / 60_000));
    await c.getTranscript();
    fake.reply(withFile(8, 29 + clock.now() / 60_000));
    const last = fake.requests.length;
    clock.tick(14 * 60_000);
    await flush();
    assert.equal(fake.requests.length, last + 1);
  } finally {
    page.remove();
  }
});

test('messages an app froze are left alone, and a handle let go in the middle of a read watches nothing', async () => {
  const c = await created();
  fake.reply(withFile(1, 15));
  const [entry] = await read(c);
  Object.freeze(entry.files![0]);
  const unhandled: unknown[] = [];
  const note = (reason: unknown) => unhandled.push(reason);
  process.on('unhandledRejection', note);
  try {
    fake.reply(withFile(2, 29));
    clock.tick(14 * 60_000);
    await flush();
    assert.equal(entry.files![0].url, 'https://files.example/1');
    assert.equal(clock.pending, 0);
    assert.deepEqual(unhandled, []);
  } finally {
    process.off('unhandledRejection', note);
  }
  fake.reply(withFile(3, 45));
  const reading = c.getTranscript();
  api.releaseConversation(ID);
  await reading;
  assert.equal(clock.pending, 0);
});

test('a device whose clock is ahead still renews in time; a renewal leaves answering and the metadata as they were', async () => {
  const c = await created();
  clock.tick(60 * 60_000);
  fake.reply(back([{ _id: 'm1', role: 'user', content: '', at: AT, attachments: [file(1, 15)] }], { metadata: { title: 'Orders' } }));
  const [entry] = await read(c);
  const before = fake.requests.length;
  clock.tick(14 * 60_000 - 1);
  await flush();
  assert.equal(fake.requests.length, before);
  fake.reply(back([{ _id: 'm1', role: 'user', content: '', at: AT, attachments: [file(2, 29)] }], { answering: true, metadata: { title: 'Old' } }));
  clock.tick(1);
  await flush();
  assert.equal(entry.files![0].url, 'https://files.example/2');
  assert.equal(c.answering, false);
  assert.deepEqual(((await c.getMetadata()) as any).channelMetadata.custom, { title: 'Orders' });
});

test('an answer read back after a cut leaves out the reply to a form pressed meanwhile', async () => {
  const c = await created();
  const answers: any[] = [];
  c.onAnswer((a) => answers.push(a));
  fake.reply(new FakeResponse({ headers: { 'content-type': 'application/x-ndjson' }, body: `${JSON.stringify({ type: 'conversation', conversationId: ID })}\n` }));
  await c.sendMessage('And another thing');
  const clientId = fake.last!.json.clientId;
  fake.reply(back([
    { _id: 'm0', role: 'assistant', content: 'I can check that.', at: AT, offer: offer({ lookUp: true }) },
    { _id: 'm1', role: 'user', content: 'And another thing', at: AT, clientId },
    { _id: 'm2', role: 'assistant', content: 'Yes?', at: AT },
    { _id: 'm3', role: 'assistant', content: "Here's what I found.", at: AT, offerResult: { offerId: OFFER, status: 'done', lookup: { at: AT } } },
  ]));
  await flush();
  clock.tick(3_000);
  await flush();
  assert.equal(answers[0].text, 'Yes?');
});

test('an answer read back after a cut: no form that can\'t be sent, and the level limit told once', async () => {
  const c = await created();
  const answers: any[] = [];
  const actions: any[] = [];
  const limits: any[] = [];
  c.onAnswer((a) => answers.push(a));
  c.onActionReceived((a) => actions.push(a));
  c.onLevelLimited((l) => limits.push(l));
  fake.reply(new FakeResponse({ headers: { 'content-type': 'application/x-ndjson' }, body: `${JSON.stringify({ type: 'conversation', conversationId: ID })}\n` }));
  await c.sendMessage('Hello');
  const clientId = fake.last!.json.clientId;
  fake.reply(back([
    { _id: 'm1', role: 'user', content: 'Hello', at: AT, clientId },
    { _id: 'm2', role: 'assistant', content: 'What is your email?', at: AT, offer: offer({ inChat: true }), limited: 'chat' },
  ]));
  await flush();
  clock.tick(3_000);
  await flush();
  assert.equal(answers.length, 1);
  assert.equal(answers[0].text, 'What is your email?');
  assert.equal('offer' in answers[0], false);
  assert.equal(actions.length, 0);
  assert.deepEqual(limits, [{ why: 'chat' }]);
});

test('an answer read back after a cut keeps the line a look-up asked in the chat stored after it', async () => {
  const c = await created();
  const answers: any[] = [];
  c.onAnswer((a) => answers.push(a));
  fake.reply(new FakeResponse({ headers: { 'content-type': 'application/x-ndjson' }, body: `${JSON.stringify({ type: 'conversation', conversationId: ID })}\n` }));
  await c.sendMessage('Where is my order?');
  const clientId = fake.last!.json.clientId;
  fake.reply(back([
    { _id: 'm1', role: 'user', content: 'Where is my order?', at: AT, clientId },
    { _id: 'm2', role: 'assistant', content: 'Let me look.', at: AT },
    { _id: 'm3', role: 'assistant', content: "I couldn't find that.", at: AT },
    { _id: 'm4', role: 'user', content: 'Thanks', at: AT },
    { _id: 'm5', role: 'assistant', content: 'Not this one.', at: AT },
  ]));
  await flush();
  clock.tick(3_000);
  await flush();
  assert.equal(answers[0].text, "Let me look.\n\nI couldn't find that.");
});
