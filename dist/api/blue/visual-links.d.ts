/** Every "Open in Google Maps" address starts so (backend MAPS_LINK_PREFIX). */
export declare const MAPS_LINK_PREFIX = "https://www.google.com/maps/search/?api=1&";
/**
 * A YouTube video's id from its address, or null: https or http, `youtube.com`, `www.`, `m.` with
 * `watch?v=`, `embed/`, `shorts/` or `live/`, or `youtu.be/`, and an id of exactly 11 of A-Z a-z
 * 0-9 _ -. No user name, password or port; anything else is not a video.
 */
export declare function youtubeId(url: string): string | null;
/** A video's YouTube page, written from its id alone, or null. */
export declare function videoWatchAddress(url: string): string | null;
/**
 * The player's address for an id youtubeId found: privacy-enhanced, inline on phones, no other
 * channels' videos after, starting at once (open it only after the customer's press). Null for
 * anything that isn't an id.
 */
export declare function videoPlayerAddress(id: string): string | null;
/**
 * A place's "Open in Google Maps" address: its own `link` when that is MAPS_LINK_PREFIX's, else a
 * search for the address alone. Built from constants and encoded words, so nothing in it can
 * leave Google's page.
 */
export declare function placeLink(place: {
    address: string;
    link?: unknown;
}): string;
/**
 * The order a diagram's boxes are numbered in, as places in `nodes` (box 1 is `order[0]`). A
 * flow: topological, so every arrow points to a later number; the next box taken is the one
 * whose last arrow in came first, ties in link order. A tree: depth first, children in link
 * order. A map of links: from the box with the most links out (ties in node order), then breadth
 * first along the links. Any box a rule doesn't reach comes last in node order, so every box is
 * numbered once.
 */
export declare function diagramOrder(v: {
    shape: string;
    nodes: readonly {
        id: string;
    }[];
    links: readonly {
        from: string;
        to: string;
    }[];
}): number[];
/**
 * What a plan card's "Ask about this" sends as the customer's own message: the backend's
 * VISUAL_WORDS.tellMore, English as the window's are. `sendMessage(tellMoreText(option.name))`.
 */
export declare function tellMoreText(name: string): string;
