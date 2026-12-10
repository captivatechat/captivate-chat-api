interface BlueVisualBase {
    /** Markdown text form, written by Blue; show it where the kind can't be drawn. */
    text: string;
}
export interface BlueTable extends BlueVisualBase {
    kind: 'table';
    title: string;
    columns: {
        label: string;
        numeric?: boolean;
    }[];
    rows: {
        cells: string[];
        cite: number[];
    }[];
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
    items: {
        value: string;
        label: string;
        cite: number[];
    }[];
}
export interface BlueSteps extends BlueVisualBase {
    kind: 'steps';
    title: string;
    steps: {
        text: string;
        more?: string;
        cite: number[];
    }[];
}
export interface BlueOptions extends BlueVisualBase {
    kind: 'options';
    title: string;
    /** `open`: an https page Blue checked ("See details"). `ask`: "Ask about this" sends tellMoreText(name). */
    options: {
        name: string;
        lines: string[];
        cite: number[];
        open?: string;
        ask?: true;
    }[];
}
export interface BluePlace extends BlueVisualBase {
    kind: 'place';
    /** `link`: "Open in Google Maps". */
    places: {
        name?: string;
        address: string;
        cite: number[];
        link: string;
    }[];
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
    nodes: {
        id: string;
        label: string;
        more?: string;
        cite: number[];
    }[];
    links: {
        from: string;
        to: string;
        label?: string;
        cite: number[];
    }[];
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
export declare const VISUALS_MAX = 5;
/** A text form's longest; past it the text is no text. */
export declare const VISUAL_TEXT_MAX = 4000;
/** One visual as an app gets it, or null: dropped. */
export declare function readVisual(raw: unknown): BlueVisual | null;
/** The visuals of an event or a read-back message: each read, at most VISUALS_MAX kept. */
export declare function readVisuals(raw: unknown): BlueVisual[];
/**
 * An answer as one text, for an app that only shows text: its words, then each visual's text
 * form, a blank line before each (the backend's answerText). With no text forms, the words as they are.
 */
export declare function answerText(words: string, visuals: readonly BlueVisual[] | undefined): string;
/** A visual with every `cite` passed through `map`. */
export declare function mapCites(v: BlueVisual, map: (cite: number[]) => number[]): BlueVisual;
export {};
