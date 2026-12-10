// What an app draws (sdk-parity spec §2, §3.1): `draws`, the words it adds to a send's `accepts`
// and to a read-back's `?accepts=`, off by default so an app that doesn't ask gets today's
// answers. And the answer box's split and the chips' reader, ported from the backend's
// src/shared/published-chat/utils.ts (leadSplit, readNext) at backend dev 45018020.
import { SETUP_WORDS } from './words';

/**
 * What an app can draw: 'visuals' (tables, cards, steps, plans, places, videos, diagrams), 'layout'
 * (the answer box and the chips), 'form-kinds' (a form's newer fields as their own kinds: a date
 * and time, pick several, a stepper, a rating; without it the backend sends them as plain boxes,
 * its plainOffer). Each is the backend's own `accepts` word (FIELD_ACCEPTS.kinds for the last).
 */
export type BlueDraw = 'visuals' | 'layout' | 'form-kinds';
export const BLUE_DRAWS: readonly BlueDraw[] = ['visuals', 'layout', 'form-kinds'];

/** What the bot is doing for a step; a newer backend's value passes through. */
export type BlueStage = 'start' | 'search' | 'read' | 'files' | 'page' | 'check' | 'fix';

/**
 * options.draws as kept: each word once, in BLUE_DRAWS' fixed order (visuals, layout, form-kinds,
 * as Vienna's BlueLayout.Words sends them) whatever order the app gives, so a send's `accepts` and
 * a read-back's query are the same for the same draws. Anything else is refused in the developer's words.
 */
export function readDraws(value: unknown): BlueDraw[] {
  if (!Array.isArray(value)) throw new Error(SETUP_WORDS.draws);
  const given = new Set<BlueDraw>();
  for (const word of value as unknown[]) {
    const draw = BLUE_DRAWS.find((d) => d === word);
    if (!draw) throw new Error(SETUP_WORDS.draws);
    given.add(draw);
  }
  return BLUE_DRAWS.filter((d) => given.has(d));
}

/** A read-back's query for what the app draws: "?accepts=visuals,layout,form-kinds", or "" with nothing, so the request is today's. */
export function readBackQuery(draws: readonly BlueDraw[]): string {
  return draws.length ? `?accepts=${draws.join(',')}` : '';
}

/** The questions to ask next under an answer, at most (backend NEXT_MAX), and each one's longest (NEXT_QUESTION_MAX). */
export const NEXT_MAX = 3;
export const NEXT_QUESTION_MAX = 80;

/**
 * An answer whose first paragraph is its direct answer, split for the box: `lead` is the text
 * before the first blank line and `rest` what follows, each trimmed.
 */
export function leadSplit(text: string): { lead: string; rest: string } {
  const gap = /\n[ \t]*\n/.exec(text);
  if (!gap) return { lead: text.trim(), rest: '' };
  return { lead: text.slice(0, gap.index).trim(), rest: text.slice(gap.index + gap[0].length).trim() };
}

/**
 * The questions to ask next, read strictly: strings with their whitespace folded, not empty, at
 * most NEXT_QUESTION_MAX characters, each once, the first NEXT_MAX. Fewer than 2 is none.
 */
export function readNext(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw as unknown[]) {
    if (out.length >= NEXT_MAX) break;
    if (typeof item !== 'string') continue;
    const question = item.replace(/\s+/g, ' ').trim();
    if (!question || Array.from(question).length > NEXT_QUESTION_MAX || out.includes(question)) continue;
    out.push(question);
  }
  return out.length < 2 ? [] : out;
}
