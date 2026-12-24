// What a send says beside its words, voice and a server's customer's language, and the chat as a
// file to keep (GET /v1/chat/:id/transcript).
import { FakeWebSocket, appKey } from './helpers';
import { clearLogs } from '../fakes/console';
import { FakeFetch, FakeResponse, jsonResponse } from '../fakes/fetch';
import { FakeStorage } from '../fakes/storage';
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { CaptivateChatAPI } from '../../src/api/CaptivateChatAPI';
import { Conversation } from '../../src/api/Conversation';
import { BlueError } from '../../src/api/blue/transport';
import { SETUP_WORDS, WORDS } from '../../src/api/blue/words';

const BASE = 'https://vienna-blue-backend.prod.captivat.io';
const ID = '0000000000000000000000c1';

let fake: FakeFetch;
const made: CaptivateChatAPI[] = [];

beforeEach(() => {
  FakeWebSocket.reset();
  clearLogs();
  fake = new FakeFetch().install();
});

afterEach(() => {
  made.splice(0).forEach((api) => api.dispose());
  fake.restore();
});

async function app(): Promise<CaptivateChatAPI> {
  const api = await CaptivateChatAPI.create(appKey(), 'prod', { storage: new FakeStorage() });
  made.push(api);
  return api;
}

async function server(): Promise<CaptivateChatAPI> {
  const api = await CaptivateChatAPI.create(`vbk_${randomBytes(12).toString('hex')}_${randomBytes(32).toString('hex')}`, 'prod');
  made.push(api);
  return api;
}

const start = () => jsonResponse({ conversationId: ID, greeting: null, details: [] }, 201);
const answer = () =>
  new FakeResponse({
    headers: { 'content-type': 'application/x-ndjson' },
    body: [{ type: 'conversation', conversationId: ID }, { type: 'text', text: 'Hi.' }, { type: 'done' }].map((e) => `${JSON.stringify(e)}\n`).join(''),
  });
const back = (metadata: Record<string, unknown>) => jsonResponse({ _id: ID, messages: [], answering: false, metadata, details: [] });
const flush = async () => {
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
};
async function sent(c: Conversation, content: object | string): Promise<any> {
  fake.reply(answer());
  await c.sendMessage(content);
  await flush();
  return fake.last!.json;
}

test('spoken: true goes with a message only when the app says it', async () => {
  fake.reply(start());
  const c = await (await app()).createConversation('user-1', {}, {}, 'user-first');
  assert.equal((await sent(c, { type: 'text', text: 'one', spoken: true })).spoken, true);
  for (const content of [{ text: 'two', spoken: false }, { text: 'three', spoken: 'true' }, { text: 'four' }, 'five']) {
    assert.equal('spoken' in (await sent(c, content)), false);
  }
});

test('a server\'s message carries the customer\'s language: as given, as changed, as kept, and none after null', async () => {
  const api = await server();
  fake.reply(start());
  const c = await api.createConversation('usr_a', {}, { language: 'de-DE' }, 'user-first');
  assert.equal((await sent(c, 'Hallo')).language, 'de-DE');
  fake.reply(jsonResponse({ metadata: { language: 'fr' } }));
  await c.setMetadata({ language: 'fr' });
  assert.equal((await sent(c, 'Salut')).language, 'fr');
  fake.reply(jsonResponse({ metadata: {} }));
  await c.setMetadata({ language: null });
  assert.equal('language' in (await sent(c, 'Hi')), false);

  // The next request's handle: named in its metadata, else as Blue keeps it.
  fake.reply(back({ language: 'fr' }));
  assert.equal((await sent(api.getConversation(ID, 'usr_a', { language: 'es' }), 'Hola')).language, 'es');
  fake.reply(back({ language: 'fr' }));
  assert.equal((await sent(api.getConversation(ID, 'usr_a'), 'Salut')).language, 'fr');
  for (const odd of [3, '', ' ', 'x'.repeat(36)]) {
    fake.reply(back({}));
    assert.equal('language' in (await sent(api.getConversation(ID, 'usr_a', { language: odd }), 'Hi')), false);
  }
});

test('an app key\'s message carries no language: Blue reads the one it keeps', async () => {
  fake.reply(start());
  const c = await (await app()).createConversation('user-1', {}, { language: 'de-DE' }, 'user-first');
  assert.deepEqual(fake.last!.json.metadata, { language: 'de-DE' });
  assert.equal('language' in (await sent(c, 'Hallo')), false);
});

test('the chat as a PDF comes as bytes under Blue\'s name; as Markdown, or a PDF that couldn\'t be made, as text', async () => {
  fake.reply(start());
  const c = await (await app()).createConversation('user-1', {}, {}, 'user-first');
  const bytes = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0xff, 0x00]);
  fake.reply(new FakeResponse({ headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="Chat with Ada, 5 Jan.pdf"' }, body: [bytes] }));
  const pdf = await c.downloadTranscript();
  assert.equal(fake.last!.method, 'GET');
  assert.equal(fake.last!.url, `${BASE}/v1/chat/${ID}/transcript?format=pdf`);
  assert.ok(fake.last!.headers['x-blue-conversation']);
  assert.equal(pdf.fileName, 'Chat with Ada, 5 Jan.pdf');
  assert.equal(pdf.type, 'application/pdf');
  assert.deepEqual(new Uint8Array(pdf.data as ArrayBuffer), bytes);

  fake.reply(new FakeResponse({ headers: { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': 'attachment; filename="chat.txt"' }, body: 'Ada: 你好' }));
  assert.deepEqual(await c.downloadTranscript('pdf'), { fileName: 'chat.txt', type: 'text/plain', data: 'Ada: 你好' });
  fake.reply(new FakeResponse({ headers: { 'content-type': 'text/markdown; charset=utf-8' }, body: '# Chat' }));
  assert.deepEqual(await c.downloadTranscript('md'), { fileName: 'chat.md', type: 'text/markdown', data: '# Chat' });
  assert.equal(fake.last!.url, `${BASE}/v1/chat/${ID}/transcript?format=md`);
});

test('a download refused reads as any other call; another format and one of Captivate\'s own keys are refused here', async () => {
  fake.reply(start());
  const c = await (await app()).createConversation('user-1', {}, {}, 'user-first');
  fake.reply(jsonResponse({ error: { code: 'not_found', message: 'Not found.' } }, 404));
  const gone = (await c.downloadTranscript().catch((e) => e)) as BlueError;
  assert.equal(gone.errorDesc, WORDS.conversationGone);
  assert.equal(gone.status, 404);
  const before = fake.requests.length;
  await assert.rejects(c.downloadTranscript('docx' as any), { message: SETUP_WORDS.transcriptFormat });
  const core = new Conversation(ID, null, {}, 'a-captivate-key', 'prod');
  await assert.rejects(core.downloadTranscript(), { status: 501 } as any);
  assert.equal(fake.requests.length, before);
});
