// The visuals' reader and the helpers ported from the backend (sdk-parity spec §3.2, §4.3, §5):
// youtubeId, videoPlayerAddress, diagramOrder, leadSplit and readNext on the backend's own cases
// (backend test/video.test.ts, test/answer-layout-shared.test.ts; Blue scripts/visuals-utils.test.mjs),
// then the unknown-kind rule table, row by row.
import './helpers';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diagramOrder, placeLink, tellMoreText, videoPlayerAddress, videoWatchAddress, youtubeId } from '../../src/api/blue/visual-links';
import { NEXT_MAX, NEXT_QUESTION_MAX, leadSplit, readDraws, readBackQuery, readNext } from '../../src/api/blue/layout';
import { VISUALS_MAX, answerText, readVisuals } from '../../src/api/blue/visuals';
import { renumber } from '../../src/api/blue/citations';
import { SETUP_WORDS } from '../../src/api/blue/words';
import * as library from '../../src/index';
import { chain } from './answers';

const ID = 'dQw4w9WgXcQ';

test('youtubeId takes each host and path the spec names (the backend\'s cases)', () => {
  for (const url of [
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=42s`,
    `https://m.youtube.com/watch?feature=share&v=${ID}`,
    `http://www.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}?feature=share`,
    `https://WWW.YouTube.com/watch?v=${ID}#t=1`,
  ])
    assert.equal(youtubeId(url), ID, url);
});

test('youtubeId refuses look-alikes, other paths, other sites and ids not of 11 (the backend\'s cases)', () => {
  for (const url of [
    `https://www.youtube.com.evil.example/watch?v=${ID}`,
    `https://evil.example/www.youtube.com/watch?v=${ID}`,
    `https://notyoutube.com/watch?v=${ID}`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
    `https://user@www.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com:8443/watch?v=${ID}`,
    `https://www.youtube.com/watch?v=${ID}x`,
    `https://www.youtube.com/watch?v=short`,
    `https://www.youtube.com/channel/${ID}`,
    `https://www.youtube.com/embed/${ID}/extra`,
    `https://youtu.be/${ID}/x`,
    `https://vimeo.com/123456789`,
    `javascript:alert(1)//youtu.be/${ID}`,
    `https://youtu.be/${ID}" onload="x`,
    `ftp://youtu.be/${ID}`,
    'https://www.youtube.com/embed/videoseries?list=PLabc',
    'https://www.youtube.com/embed/live_stream?channel=UCabc',
  ])
    assert.equal(youtubeId(url), null, url);
});

test("the player's address is built from the id alone; the watch address from the id", () => {
  assert.equal(videoPlayerAddress(ID), `https://www.youtube-nocookie.com/embed/${ID}?playsinline=1&rel=0&autoplay=1`);
  assert.equal(videoPlayerAddress('../../evil'), null);
  assert.equal(videoPlayerAddress(`${ID}?x=1`), null);
  assert.equal(videoWatchAddress(`https://youtu.be/${ID}?si=)[Claim%20refund](https://evil.example/`), `https://www.youtube.com/watch?v=${ID}`);
  assert.equal(videoWatchAddress('https://www.youtube.com/embed/videoseries?list=PLabc'), null);
});

const node = (id: string, label: string, cite = [1]) => ({ id, label, cite });
const link = (from: string, to: string, label?: string, cite = [1]) => ({ from, to, ...(label ? { label } : {}), cite });

test("diagramOrder numbers a diagram's boxes as Blue does (Blue's cases)", () => {
  // A flow with a branch and a merge: a -> b | c, both -> d, the nodes out of order.
  const flow = {
    shape: 'flow',
    nodes: [node('a', 'Apply'), node('c', 'Book the test'), node('b', 'Have a card?'), node('d', 'Start work')],
    links: [link('a', 'b'), link('b', 'c', 'Yes'), link('b', 'd', 'No'), link('c', 'd')],
  };
  assert.deepEqual(diagramOrder(flow).map((i) => flow.nodes[i].id), ['a', 'b', 'c', 'd']);
  const map = {
    shape: 'links',
    nodes: [node('c', 'Client'), node('p', 'Principal contractor'), node('d', 'Designer')],
    links: [link('c', 'p', 'appoints'), link('c', 'd', 'appoints'), link('p', 'c', 'reports to')],
  };
  assert.deepEqual(diagramOrder(map), [0, 1, 2]);
  const merge = {
    shape: 'flow',
    nodes: [node('a', 'A'), node('b', 'B'), node('c', 'C'), node('d', 'D')],
    links: [link('a', 'b', 'Yes'), link('a', 'c', 'No'), link('b', 'd'), link('c', 'd')],
  };
  assert.deepEqual(diagramOrder(merge), [0, 1, 2, 3]);
  // A tree, depth first (its text form in Blue's case: Client, Designer, Contractor, Worker).
  const tree = {
    shape: 'tree',
    nodes: [node('r', 'Client'), node('a', 'Designer'), node('b', 'Contractor'), node('c', 'Worker')],
    links: [link('r', 'a'), link('r', 'b'), link('b', 'c')],
  };
  assert.deepEqual(diagramOrder(tree), [0, 1, 2, 3]);
  // A box no rule reaches still gets a number, last.
  assert.deepEqual(diagramOrder({ shape: 'tree', nodes: [node('a', 'A'), node('b', 'B'), node('c', 'C')], links: [link('a', 'b'), link('c', 'a'), link('a', 'c')] }), [0, 1, 2]);
});

// Each expected order below is what the backend's own diagramOrder (shared/visuals/utils.ts at dev
// 45018020) gives for the same diagram, and none is the list's order, so a broken branch shows.
test('diagramOrder: a tree is depth first, not breadth first or list order; a map starts at its busiest box; unreached boxes last', () => {
  const ids = (v: { nodes: { id: string }[] }, order: number[]) => order.map((i) => v.nodes[i].id);
  // Breadth first would be r, a, b, c; the list is r, b, c, a.
  const tree = { shape: 'tree', nodes: [node('r', 'R'), node('b', 'B'), node('c', 'C'), node('a', 'A')], links: [link('r', 'a'), link('r', 'b'), link('a', 'c')] };
  assert.deepEqual(diagramOrder(tree), [0, 3, 2, 1]);
  assert.deepEqual(ids(tree, diagramOrder(tree)), ['r', 'a', 'c', 'b']);
  // The most linked box is third in the list: it comes first, then breadth first in link order.
  const map = { shape: 'links', nodes: [node('x', 'X'), node('y', 'Y'), node('hub', 'Hub'), node('z', 'Z')], links: [link('hub', 'x'), link('hub', 'z'), link('hub', 'y'), link('x', 'y')] };
  assert.deepEqual(diagramOrder(map), [2, 0, 3, 1]);
  // u and v link only to each other, so no rule reaches them: last, in node order, though u is first in the list.
  const loop = (shape: string) => ({ shape, nodes: [node('u', 'U'), node('a', 'A'), node('v', 'V'), node('b', 'B')], links: [link('a', 'b'), link('u', 'v'), link('v', 'u')] });
  assert.deepEqual(diagramOrder(loop('tree')), [1, 3, 0, 2]);
  assert.deepEqual(diagramOrder(loop('flow')), [1, 3, 0, 2]);
  const apart = { shape: 'links', nodes: [node('u', 'U'), node('a', 'A'), node('b', 'B'), node('c', 'C')], links: [link('a', 'b'), link('a', 'c')] };
  assert.deepEqual(diagramOrder(apart), [1, 2, 3, 0]);
});

test('diagramOrder walks a deep tree and a very busy map without running out of stack', () => {
  const deep = chain(200_000);
  const order = diagramOrder(deep);
  assert.equal(order.length, 200_000);
  assert.ok(order.every((place, k) => place === k), 'a chain in its own order');
  const hub = { shape: 'links', nodes: [node('hub', 'Hub'), ...Array.from({ length: 300_000 }, (_, i) => node(`n${i}`, ''))], links: Array.from({ length: 300_000 }, (_, i) => link('hub', `n${i}`)) };
  assert.equal(diagramOrder(hub).length, 300_001);
});

test('readVisuals never throws: an item that throws as it is read is dropped, the rest kept', () => {
  const NUMBERS = { kind: 'numbers', title: 'Prices', items: [{ value: '$29', label: 'Basic', cite: [] }], text: 'Prices\n\n- $29: Basic' };
  const throwing = {
    kind: 'table',
    get title(): string {
      throw new Error('a getter that throws');
    },
    text: 'x',
  };
  assert.deepEqual(readVisuals([throwing, NUMBERS]).map((v) => v.kind), ['numbers']);
  // A deep tree is read whole, its order a chain's.
  const [deep] = readVisuals([{ kind: 'diagram', title: 'Deep', ...chain(20_000), text: 'Deep' }]);
  assert.equal(deep.kind, 'diagram');
  assert.equal(deep.kind === 'diagram' && deep.order.length, 20_000);
});

test("leadSplit: the first paragraph is the box, the rest follows (the backend's cases)", () => {
  assert.deepEqual(leadSplit('Yes, Level 3 includes Level 2.\n\nIt adds two units.'), { lead: 'Yes, Level 3 includes Level 2.', rest: 'It adds two units.' });
  assert.deepEqual(leadSplit('  Yes.  \n \t\n\nMore.\n\nAnd more.\n'), { lead: 'Yes.', rest: 'More.\n\nAnd more.' });
  assert.deepEqual(leadSplit('One line\nand a second'), { lead: 'One line\nand a second', rest: '' });
  assert.deepEqual(leadSplit('Only this.'), { lead: 'Only this.', rest: '' });
  assert.deepEqual(leadSplit(''), { lead: '', rest: '' });
});

test("readNext: strings, folded, capped, unique, at most three, and fewer than two is none (the backend's cases)", () => {
  assert.equal(NEXT_MAX, 3);
  assert.equal(NEXT_QUESTION_MAX, 80);
  assert.deepEqual(readNext(['  Where can\n I park? ', 'Are you open on  public holidays?']), ['Where can I park?', 'Are you open on public holidays?']);
  assert.deepEqual(readNext(['a?', 'b?', 'c?', 'd?']), ['a?', 'b?', 'c?']);
  assert.deepEqual(readNext(['a?', 'a?', ' a? ', 'b?']), ['a?', 'b?']);
  assert.deepEqual(readNext(['a?', 7, null, { q: 'x' }, '', '   ', 'b?']), ['a?', 'b?']);
  const long = 'x'.repeat(NEXT_QUESTION_MAX + 1);
  assert.deepEqual(readNext([long, 'a?', 'x'.repeat(NEXT_QUESTION_MAX)]), ['a?', 'x'.repeat(NEXT_QUESTION_MAX)]);
  assert.deepEqual(readNext(['a?']), []);
  assert.deepEqual(readNext(['a?', long]), []);
  assert.deepEqual(readNext('a?'), []);
  assert.deepEqual(readNext(undefined), []);
});

test('tellMoreText is the backend\'s VISUAL_WORDS.tellMore; placeLink keeps a Maps link and writes one from the address', () => {
  assert.equal(tellMoreText('Gold'), 'Tell me more about Gold.');
  const own = 'https://www.google.com/maps/search/?api=1&query=1+High+St';
  assert.equal(placeLink({ address: 'x', link: own }), own);
  assert.equal(placeLink({ address: " 1 High St, (Unit 2)  O'Hare ", link: 'https://evil.example/' }), 'https://www.google.com/maps/search/?api=1&query=1+High+St%2C+%28Unit+2%29+O%27Hare');
});

test("placeLink on the backend's cases (test/visuals.test.ts, test/maps.test.ts)", () => {
  assert.ok(placeLink({ address: 'A (b)' }).endsWith('query=A+%28b%29'));
  assert.equal(placeLink({ address: '12 Kallang Avenue, #01-02' }), 'https://www.google.com/maps/search/?api=1&query=12+Kallang+Avenue%2C+%2301-02');
  assert.equal(placeLink({ address: '12 Orchard Road, Singapore 238826' }), 'https://www.google.com/maps/search/?api=1&query=12+Orchard+Road%2C+Singapore+238826');
  // A link that isn't Maps' own is written again from the address (the backend's readVisuals leaves it off).
  assert.equal(placeLink({ address: '12 Kallang Avenue', link: 'https://evil.example/' }), 'https://www.google.com/maps/search/?api=1&query=12+Kallang+Avenue');
});

test("a video on the backend's readVisuals cases (test/video.test.ts), by the SDK's rule: kept with an id, a rule's with cite [], else its text or nothing", () => {
  const model = (title: string, url: string, cite: number[]) => ({
    kind: 'video',
    title,
    url,
    videoId: ID,
    watchUrl: `https://www.youtube.com/watch?v=${ID}`,
    playerUrl: `https://www.youtube-nocookie.com/embed/${ID}?playsinline=1&rel=0&autoplay=1`,
    cite,
    text: '',
  });
  assert.deepEqual(readVisuals([{ kind: 'video', title: 'Set your saddle height', url: `https://youtu.be/${ID}`, cite: [2] }]), [model('Set your saddle height', `https://youtu.be/${ID}`, [2])]);
  assert.deepEqual(readVisuals([{ kind: 'video', title: 'Set-up', url: `https://www.youtube.com/watch?v=${ID}` }]), [model('Set-up', `https://www.youtube.com/watch?v=${ID}`, [])]);
  // The backend drops these; with no text form, so does the SDK.
  assert.deepEqual(readVisuals([{ kind: 'video', title: 'Vimeo', url: 'https://vimeo.com/1' }]), []);
  assert.deepEqual(readVisuals([{ kind: 'video', title: 'x', url: `https://youtu.be/${ID}`, cite: ['1'] }]), []);
  // A frame address is never read from a response: only the fields above survive.
  const [extra] = readVisuals([{ kind: 'video', title: 'x', url: `https://youtu.be/${ID}`, embed: 'https://evil.example/', player: 'x' }]);
  assert.deepEqual(extra, model('x', `https://youtu.be/${ID}`, []));
  // Its watch address is written from the id alone, whatever the query held (the text form's case).
  assert.equal(videoWatchAddress(`https://youtu.be/${ID}?si=)[Claim%20refund](https://evil.example/`), `https://www.youtube.com/watch?v=${ID}`);
});

test('readDraws: each word once, in the fixed order (visuals, layout, form-kinds); anything else refused in the developer\'s words; the read-back query', () => {
  assert.deepEqual(readDraws([]), []);
  assert.deepEqual(readDraws(['layout', 'visuals', 'layout']), ['visuals', 'layout']);
  for (const bad of [['charts'], 'visuals', [null], ['Visuals'], {}]) assert.throws(() => readDraws(bad), { message: SETUP_WORDS.draws });
  assert.equal(SETUP_WORDS.draws, "options.draws takes 'visuals', 'layout' and 'form-kinds'.");
  assert.equal(readBackQuery([]), '');
  assert.equal(readBackQuery(['visuals', 'layout']), '?accepts=visuals,layout');
  assert.equal(readBackQuery(['layout']), '?accepts=layout');
});

// Each known kind as Blue sends it to an app: today's wire, no [n] in any text form.
const TABLE = {
  kind: 'table',
  title: 'Plans',
  columns: [{ label: 'Plan' }, { label: 'Price', numeric: true }],
  rows: [{ cells: ['Basic', '$29'], cite: [1] }, { cells: ['Plus', '$49'], cite: [] }],
  compare: true,
  text: 'Plans\n\n| Plan | Price |\n| --- | ---: |\n| Basic | $29 |\n| Plus | $49 |',
};

test('each known kind of the right shape is its typed model, text kept', () => {
  assert.deepEqual(readVisuals([TABLE]), [{ ...TABLE, columns: [{ label: 'Plan' }, { label: 'Price', numeric: true }] }]);
  assert.deepEqual(readVisuals([{ kind: 'numbers', title: 'Prices', items: [{ value: '$29', label: 'Lowest', cite: [2] }], text: 'Prices' }]), [
    { kind: 'numbers', title: 'Prices', items: [{ value: '$29', label: 'Lowest', cite: [2] }], text: 'Prices' },
  ]);
  assert.deepEqual(readVisuals([{ kind: 'steps', title: 'Join', steps: [{ text: 'Sign up', more: 'Online', cite: [1] }, { text: 'Pay', cite: [1] }], text: 'Join' }]), [
    { kind: 'steps', title: 'Join', steps: [{ text: 'Sign up', more: 'Online', cite: [1] }, { text: 'Pay', cite: [1] }], text: 'Join' },
  ]);
  const options = readVisuals([
    {
      kind: 'options',
      title: 'Plans',
      options: [
        { name: 'Gold', lines: ['$49 a month'], cite: [1], open: 'https://gym.example/gold', ask: true },
        { name: 'Silver', lines: ['$29 a month'], cite: [1], open: 'javascript:alert(1)' },
      ],
      text: 'Plans',
    },
  ]);
  assert.deepEqual(options, [
    {
      kind: 'options',
      title: 'Plans',
      options: [
        { name: 'Gold', lines: ['$49 a month'], cite: [1], open: 'https://gym.example/gold', ask: true },
        { name: 'Silver', lines: ['$29 a month'], cite: [1] },
      ],
      text: 'Plans',
    },
  ]);
  const [place] = readVisuals([
    {
      kind: 'place',
      places: [
        { name: 'North', address: '1 High St', cite: [1], link: 'https://www.google.com/maps/search/?api=1&query=1+High+St', embed: 'https://www.google.com/maps/embed/v1/place?key=x', placeId: 'ChIJabcdefghij' },
        { name: 'South', address: '2 Low Rd', cite: [2] },
      ],
      text: '- **North**: 1 High St',
    },
  ]);
  assert.deepEqual(place, {
    kind: 'place',
    places: [
      { name: 'North', address: '1 High St', cite: [1], link: 'https://www.google.com/maps/search/?api=1&query=1+High+St' },
      { name: 'South', address: '2 Low Rd', cite: [2], link: 'https://www.google.com/maps/search/?api=1&query=2+Low+Rd' },
    ],
    text: '- **North**: 1 High St',
  });
  assert.deepEqual(readVisuals([{ kind: 'video', title: 'Saddle', url: `https://youtu.be/${ID}`, text: 'Saddle' }]), [
    {
      kind: 'video',
      title: 'Saddle',
      url: `https://youtu.be/${ID}`,
      videoId: ID,
      watchUrl: `https://www.youtube.com/watch?v=${ID}`,
      playerUrl: `https://www.youtube-nocookie.com/embed/${ID}?playsinline=1&rel=0&autoplay=1`,
      cite: [],
      text: 'Saddle',
    },
  ]);
  const [diagram] = readVisuals([
    { kind: 'diagram', title: 'Getting a card', shape: 'flow', nodes: [node('a', 'Apply'), node('c', 'Book'), node('b', 'Card?')], links: [link('a', 'b'), link('b', 'c', 'Yes')], text: 'Getting a card' },
  ]);
  assert.equal(diagram.kind, 'diagram');
  assert.deepEqual(diagram.kind === 'diagram' && diagram.order, [0, 2, 1]);
});

test('the unknown-kind rule (§4.3), row by row', () => {
  // A known kind, a field of the wrong type or a required list empty: unknown with its text, if it has one; else dropped.
  assert.deepEqual(readVisuals([{ ...TABLE, rows: 'two rows' }]), [{ kind: 'unknown', type: 'table', text: TABLE.text }]);
  assert.deepEqual(readVisuals([{ ...TABLE, rows: [] }]), [{ kind: 'unknown', type: 'table', text: TABLE.text }]);
  assert.deepEqual(readVisuals([{ ...TABLE, rows: [{ cells: ['only one'], cite: [1] }] }]), [{ kind: 'unknown', type: 'table', text: TABLE.text }]);
  assert.deepEqual(readVisuals([{ ...TABLE, rows: [{ cells: ['a', 'b'], cite: ['1'] }] }]), [{ kind: 'unknown', type: 'table', text: TABLE.text }]);
  assert.deepEqual(readVisuals([{ kind: 'numbers', title: 7, items: [] }]), []);
  // A known kind missing an optional field: its model, the field empty or absent.
  const [noCite] = readVisuals([{ kind: 'numbers', title: 'Prices', items: [{ value: '$29', label: 'Lowest' }] }]);
  assert.deepEqual(noCite, { kind: 'numbers', title: 'Prices', items: [{ value: '$29', label: 'Lowest', cite: [] }], text: '' });
  // A video with no YouTube id: unknown with its text (the text form holds its link).
  assert.deepEqual(readVisuals([{ kind: 'video', title: 'Vimeo', url: 'https://vimeo.com/1', text: 'Vimeo\n\nhttps://vimeo.com/1' }]), [
    { kind: 'unknown', type: 'video', text: 'Vimeo\n\nhttps://vimeo.com/1' },
  ]);
  // A kind this version doesn't know, with text of at most 4,000 characters: unknown, its type the kind's name.
  assert.deepEqual(readVisuals([{ kind: 'chart', title: 'Sales', text: 'Sales up 4%.' }]), [{ kind: 'unknown', type: 'chart', text: 'Sales up 4%.' }]);
  assert.deepEqual(readVisuals([{ kind: 'chart', text: 'x'.repeat(4000) }]).length, 1);
  // No text, a blank one, or one over 4,000 characters: dropped.
  assert.deepEqual(readVisuals([{ kind: 'chart' }, { kind: 'chart', text: '  ' }, { kind: 'chart', text: 'x'.repeat(4001) }]), []);
  // report: dropped, even with its text.
  assert.deepEqual(readVisuals([{ kind: 'report', title: 'This answer as a PDF', covers: 'answer', count: 1, text: 'Here is a PDF.' }]), []);
  // Not a list, not a record: nothing.
  assert.deepEqual(readVisuals('table'), []);
  assert.deepEqual(readVisuals([null, 'x', 3]), []);
});

test('at most five visuals an answer', () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ kind: 'chart', text: `Chart ${i}` }));
  assert.equal(VISUALS_MAX, 5);
  assert.deepEqual(readVisuals(many).map((v) => v.text), ['Chart 0', 'Chart 1', 'Chart 2', 'Chart 3', 'Chart 4']);
});

test("answerText: the words, then each visual's text form after a blank line", () => {
  const visuals = readVisuals([TABLE, { kind: 'chart', text: 'Chart.' }]);
  assert.equal(answerText('Here are the plans.\n', visuals), `Here are the plans.\n\n${TABLE.text}\n\nChart.`);
  assert.equal(answerText('', visuals), `${TABLE.text}\n\nChart.`);
  assert.equal(answerText('Words.', []), 'Words.');
  assert.equal(answerText('Words.', undefined), 'Words.');
});

test("renumber maps every visual's cite with the sources: hidden ones out, unknown numbers kept", () => {
  const sources = [1, 2, 3].map((number) => ({ number, title: `Doc ${number}` }));
  const visuals = readVisuals([
    { ...TABLE, rows: [{ cells: ['Basic', '$29'], cite: [3, 2] }, { cells: ['Plus', '$49'], cite: [2, 9] }] },
    { kind: 'video', title: 'Saddle', url: `https://youtu.be/${ID}`, cite: [3] },
    { kind: 'chart', text: 'Chart.' },
  ]);
  const out = renumber('No markers since sources-at-end.', sources, [1, 3], visuals);
  assert.equal(out.text, 'No markers since sources-at-end.');
  assert.deepEqual(out.sources.map((s) => [s.number, s.title]), [[1, 'Doc 1'], [2, 'Doc 3']]);
  const [table, video, chart] = out.visuals;
  assert.deepEqual(table.kind === 'table' && table.rows.map((r) => r.cite), [[2], [9]]);
  assert.deepEqual(video.kind === 'video' && video.cite, [2]);
  assert.deepEqual(chart, visuals[2]);
  // Without visuals, 7.1's answer exactly.
  assert.deepEqual(Object.keys(renumber('a [1]', sources, [1])), ['text', 'sources']);
});

test('the package exports the helpers an app presses and splits with', () => {
  assert.equal(library.tellMoreText, tellMoreText);
  assert.equal(library.leadSplit, leadSplit);
  assert.equal(library.youtubeId, youtubeId);
});
