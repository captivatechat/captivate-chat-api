// The bot's tables, cards, steps, plan cards, places, videos and diagrams under an answer
// (sdk-parity spec §2.4, §2.5, §3.2, §4.3), as typed models. Read by shape, never by the
// backend's caps, which the backend holds: a known kind of the right shape is its model; a
// known kind of the wrong shape, a video with no YouTube id, or a kind this version doesn't know
// is `unknown` with its text form when it has one, else dropped. `report` is never kept. Every
// string is the model's: an app draws it as text, never as HTML.
import { diagramOrder, placeLink, videoPlayerAddress, videoWatchAddress, youtubeId } from './visual-links';

interface BlueVisualBase {
  /** Markdown text form, written by Blue; show it where the kind can't be drawn. */
  text: string;
}

export interface BlueTable extends BlueVisualBase {
  kind: 'table';
  title: string;
  columns: { label: string; numeric?: boolean }[];
  rows: { cells: string[]; cite: number[] }[];
  /** A comparison: the columns after the first are the things compared. */
  compare?: true;
  /** A comparison across many documents: up to 99 rows. */
  wide?: true;
  /** Rows left out: show "Some are left out. Ask about the rest." under it. */
  more?: true;
}
export interface BlueNumbers extends BlueVisualBase {
  kind: 'numbers';
  title: string;
  items: { value: string; label: string; cite: number[] }[];
}
export interface BlueSteps extends BlueVisualBase {
  kind: 'steps';
  title: string;
  steps: { text: string; more?: string; cite: number[] }[];
}
export interface BlueOptions extends BlueVisualBase {
  kind: 'options';
  title: string;
  /** `open`: an https page Blue checked ("See details"). `ask`: "Ask about this" sends tellMoreText(name). */
  options: { name: string; lines: string[]; cite: number[]; open?: string; ask?: true }[];
}
export interface BluePlace extends BlueVisualBase {
  kind: 'place';
  /** `link`: "Open in Google Maps". */
  places: { name?: string; address: string; cite: number[]; link: string }[];
}
export interface BlueVideo extends BlueVisualBase {
  kind: 'video';
  title: string;
  /** As the document wrote it. */
  url: string;
  /** YouTube's 11-character id, found by the library. */
  videoId: string;
  /** https://www.youtube.com/watch?v=<id> */
  watchUrl: string;
  /** YouTube's privacy-enhanced player, starting at once: open it only on the customer's press. */
  playerUrl: string;
  /** [] when Blue sends none (an owner's rule's video, or sources hidden). */
  cite: number[];
}
export interface BlueDiagram extends BlueVisualBase {
  kind: 'diagram';
  title: string;
  shape: 'flow' | 'tree' | 'links';
  nodes: { id: string; label: string; more?: string; cite: number[] }[];
  links: { from: string; to: string; label?: string; cite: number[] }[];
  /** The nodes' indexes in reading order (Blue's diagramOrder), for drawing it as a numbered list. */
  order: number[];
}
/** A kind this version doesn't know (a newer Blue), or one that came in a shape it can't draw: show its text. */
export interface BlueUnknownVisual extends BlueVisualBase {
  kind: 'unknown';
  /** The kind's name as Blue sent it. */
  type: string;
}

/** One of the bot's tables, cards, steps, plan cards, places, videos or diagrams under an answer. */
export type BlueVisual = BlueTable | BlueNumbers | BlueSteps | BlueOptions | BluePlace | BlueVideo | BlueDiagram | BlueUnknownVisual;

/** At most this many visuals an answer (the backend sends 1 or 2), so a bad line can't flood an app. */
export const VISUALS_MAX = 5;
/** A text form's longest; past it the text is no text. */
export const VISUAL_TEXT_MAX = 4000;

type Fields = Record<string, unknown>;
const isRecord = (x: unknown): x is Fields => typeof x === 'object' && x !== null && !Array.isArray(x);
const isText = (x: unknown): x is string => typeof x === 'string';

/** A required string, or null. */
const textOf = (x: unknown): string | null => (isText(x) ? x : null);
/** An optional string: undefined when missing, null when of the wrong type. */
const optionalText = (x: unknown): string | undefined | null => (x === undefined || x === null ? undefined : isText(x) ? x : null);
/** Source numbers: [] when missing, null when not a list of whole numbers. */
function citeOf(x: unknown): number[] | null {
  if (x === undefined || x === null) return [];
  if (!Array.isArray(x)) return null;
  return x.every((n) => typeof n === 'number' && Number.isInteger(n)) ? (x as number[]).slice() : null;
}
/** A list of at least `min` records, each read; null when it isn't, or when any item fails. */
function each<T>(x: unknown, read: (item: Fields) => T | null, min = 1): T[] | null {
  if (!Array.isArray(x) || x.length < min) return null;
  const out: T[] = [];
  for (const item of x as unknown[]) {
    const v = isRecord(item) ? read(item) : null;
    if (v === null) return null;
    out.push(v);
  }
  return out;
}

function readTable(o: Fields, title: string, text: string): BlueTable | null {
  const columns = each(o.columns, (c) => {
    const label = textOf(c.label);
    if (label === null || (c.numeric !== undefined && typeof c.numeric !== 'boolean')) return null;
    return { label, ...(c.numeric === true ? { numeric: true } : {}) };
  });
  if (!columns) return null;
  const rows = each(o.rows, (r) => {
    const cite = citeOf(r.cite);
    if (!Array.isArray(r.cells) || r.cells.length !== columns.length || !r.cells.every(isText) || !cite) return null;
    return { cells: (r.cells as string[]).slice(), cite };
  });
  if (!rows) return null;
  return {
    kind: 'table',
    title,
    columns,
    rows,
    ...(o.compare === true ? { compare: true as const } : {}),
    ...(o.wide === true ? { wide: true as const } : {}),
    ...(o.more === true ? { more: true as const } : {}),
    text,
  };
}

function readNumbers(o: Fields, title: string, text: string): BlueNumbers | null {
  const items = each(o.items, (item) => {
    const value = textOf(item.value);
    const label = textOf(item.label);
    const cite = citeOf(item.cite);
    return value === null || label === null || !cite ? null : { value, label, cite };
  });
  return items && { kind: 'numbers', title, items, text };
}

function readSteps(o: Fields, title: string, text: string): BlueSteps | null {
  const steps = each(o.steps, (step) => {
    const words = textOf(step.text);
    const more = optionalText(step.more);
    const cite = citeOf(step.cite);
    return words === null || more === null || !cite ? null : { text: words, ...(more ? { more } : {}), cite };
  });
  return steps && { kind: 'steps', title, steps, text };
}

// An https: address of one piece; anything else leaves the card without its "See details".
const HTTPS_ADDRESS = /^https:\/\/[^\s"'<>\\]+$/i;

function readOptions(o: Fields, title: string, text: string): BlueOptions | null {
  const options = each(o.options, (option) => {
    const name = textOf(option.name);
    const cite = citeOf(option.cite);
    const lines = option.lines;
    if (name === null || !cite || !Array.isArray(lines) || lines.length === 0 || !lines.every(isText)) return null;
    const open = isText(option.open) && HTTPS_ADDRESS.test(option.open) ? option.open : undefined;
    return { name, lines: (lines as string[]).slice(), cite, ...(open ? { open } : {}), ...(option.ask === true ? { ask: true as const } : {}) };
  });
  return options && { kind: 'options', title, options, text };
}

function readPlace(o: Fields, text: string): BluePlace | null {
  const places = each(o.places, (place) => {
    const address = textOf(place.address);
    const name = optionalText(place.name);
    const cite = citeOf(place.cite);
    if (address === null || name === null || !cite) return null;
    // Its link only when it is Google Maps' own; else written again from the address. Never a map frame.
    return { ...(name ? { name } : {}), address, cite, link: placeLink({ address, link: place.link }) };
  });
  return places && { kind: 'place', places, text };
}

function readVideo(o: Fields, title: string, text: string): BlueVideo | null {
  const url = textOf(o.url);
  const cite = citeOf(o.cite);
  if (url === null || !cite) return null;
  const videoId = youtubeId(url);
  // Without an id there is nothing to play: its text form holds the link.
  if (!videoId) return null;
  return { kind: 'video', title, url, videoId, watchUrl: videoWatchAddress(url)!, playerUrl: videoPlayerAddress(videoId)!, cite, text };
}

function readDiagram(o: Fields, title: string, text: string): BlueDiagram | null {
  const shape = o.shape === 'flow' || o.shape === 'tree' || o.shape === 'links' ? o.shape : null;
  if (!shape) return null;
  const nodes = each(o.nodes, (node) => {
    const id = textOf(node.id);
    const label = textOf(node.label);
    const more = optionalText(node.more);
    const cite = citeOf(node.cite);
    return id === null || label === null || more === null || !cite ? null : { id, label, ...(more ? { more } : {}), cite };
  });
  if (!nodes) return null;
  const ids = new Set(nodes.map((n) => n.id));
  if (ids.size !== nodes.length) return null;
  const links = each(
    o.links,
    (link) => {
      const from = textOf(link.from);
      const to = textOf(link.to);
      const label = optionalText(link.label);
      const cite = citeOf(link.cite);
      if (from === null || to === null || !ids.has(from) || !ids.has(to) || label === null || !cite) return null;
      return { from, to, ...(label ? { label } : {}), cite };
    },
    0
  );
  if (!links) return null;
  return { kind: 'diagram', title, shape, nodes, links, order: diagramOrder({ shape, nodes, links }), text };
}

/** One visual as an app gets it, or null: dropped. */
export function readVisual(raw: unknown): BlueVisual | null {
  if (!isRecord(raw)) return null;
  const sent = isText(raw.text) && raw.text.length <= VISUAL_TEXT_MAX ? raw.text : '';
  const type = isText(raw.kind) ? raw.kind : '';
  // Its words alone, when it has some.
  const unknown = (): BlueUnknownVisual | null => (sent.trim() ? { kind: 'unknown', type, text: sent } : null);
  // A PDF card's text is a "here is a PDF" sentence with no button: it would mislead.
  if (type === 'report') return null;
  if (type === 'place') return readPlace(raw, sent) ?? unknown();
  const title = textOf(raw.title);
  let read: BlueVisual | null = null;
  if (title !== null) {
    if (type === 'table') read = readTable(raw, title, sent);
    else if (type === 'numbers') read = readNumbers(raw, title, sent);
    else if (type === 'steps') read = readSteps(raw, title, sent);
    else if (type === 'options') read = readOptions(raw, title, sent);
    else if (type === 'video') read = readVideo(raw, title, sent);
    else if (type === 'diagram') read = readDiagram(raw, title, sent);
  }
  return read ?? unknown();
}

/** The visuals of an event or a read-back message: each read, at most VISUALS_MAX kept. */
export function readVisuals(raw: unknown): BlueVisual[] {
  if (!Array.isArray(raw)) return [];
  const out: BlueVisual[] = [];
  for (const item of raw as unknown[]) {
    if (out.length >= VISUALS_MAX) break;
    // Never throws: an item that can't be read for any reason is dropped, as a bad shape is, so
    // one visual can't leave a send unfinished or a conversation unreadable.
    let v: BlueVisual | null = null;
    try {
      v = readVisual(item);
    } catch (_) {
      v = null;
    }
    if (v) out.push(v);
  }
  return out;
}

/**
 * An answer as one text, for an app that only shows text: its words, then each visual's text
 * form, a blank line before each (the backend's answerText). With no text forms, the words as they are.
 */
export function answerText(words: string, visuals: readonly BlueVisual[] | undefined): string {
  const forms = (visuals ?? []).map((v) => v.text).filter(Boolean);
  if (!forms.length) return words;
  return [words.trimEnd(), ...forms].filter(Boolean).join('\n\n');
}

/** A visual with every `cite` passed through `map`. */
export function mapCites(v: BlueVisual, map: (cite: number[]) => number[]): BlueVisual {
  switch (v.kind) {
    case 'table':
      return { ...v, rows: v.rows.map((r) => ({ ...r, cite: map(r.cite) })) };
    case 'numbers':
      return { ...v, items: v.items.map((i) => ({ ...i, cite: map(i.cite) })) };
    case 'steps':
      return { ...v, steps: v.steps.map((s) => ({ ...s, cite: map(s.cite) })) };
    case 'options':
      return { ...v, options: v.options.map((o) => ({ ...o, cite: map(o.cite) })) };
    case 'place':
      return { ...v, places: v.places.map((p) => ({ ...p, cite: map(p.cite) })) };
    case 'video':
      return { ...v, cite: map(v.cite) };
    case 'diagram':
      return { ...v, nodes: v.nodes.map((n) => ({ ...n, cite: map(n.cite) })), links: v.links.map((l) => ({ ...l, cite: map(l.cite) })) };
    default:
      return v;
  }
}
