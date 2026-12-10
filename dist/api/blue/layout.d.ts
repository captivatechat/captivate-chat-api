/**
 * What an app can draw: 'visuals' (tables, cards, steps, plans, places, videos, diagrams), 'layout'
 * (the answer box and the chips), 'form-kinds' (a form's newer fields as their own kinds: a date
 * and time, pick several, a stepper, a rating; without it the backend sends them as plain boxes,
 * its plainOffer). Each is the backend's own `accepts` word (FIELD_ACCEPTS.kinds for the last).
 */
export type BlueDraw = 'visuals' | 'layout' | 'form-kinds';
export declare const BLUE_DRAWS: readonly BlueDraw[];
/** What the bot is doing for a step; a newer backend's value passes through. */
export type BlueStage = 'start' | 'search' | 'read' | 'files' | 'page' | 'check' | 'fix';
/**
 * options.draws as kept: each word once, in BLUE_DRAWS' fixed order (visuals, layout, form-kinds,
 * as Vienna's BlueLayout.Words sends them) whatever order the app gives, so a send's `accepts` and
 * a read-back's query are the same for the same draws. Anything else is refused in the developer's words.
 */
export declare function readDraws(value: unknown): BlueDraw[];
/** A read-back's query for what the app draws: "?accepts=visuals,layout,form-kinds", or "" with nothing, so the request is today's. */
export declare function readBackQuery(draws: readonly BlueDraw[]): string;
/** The questions to ask next under an answer, at most (backend NEXT_MAX), and each one's longest (NEXT_QUESTION_MAX). */
export declare const NEXT_MAX = 3;
export declare const NEXT_QUESTION_MAX = 80;
/**
 * An answer whose first paragraph is its direct answer, split for the box: `lead` is the text
 * before the first blank line and `rest` what follows, each trimmed.
 */
export declare function leadSplit(text: string): {
    lead: string;
    rest: string;
};
/**
 * The questions to ask next, read strictly: strings with their whitespace folded, not empty, at
 * most NEXT_QUESTION_MAX characters, each once, the first NEXT_MAX. Fewer than 2 is none.
 */
export declare function readNext(raw: unknown): string[];
