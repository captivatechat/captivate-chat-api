// What a visual's buttons and lists need, ported from the backend's src/shared (visuals/utils.ts,
// visuals/constants.ts at backend dev 45018020), so an app draws them as Blue's own window does:
// a YouTube video's id and its two addresses, a place's "Open in Google Maps" address, a
// diagram's reading order, and the message "Ask about this" sends. Keep each one in step with
// the backend's; their tests are the backend's own cases.

/** A YouTube video's id: exactly 11 of A-Z a-z 0-9 _ - (backend YOUTUBE_ID). */
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
/** YouTube's privacy-enhanced player: the only frame address a video gets (backend YOUTUBE_PLAYER). */
const YOUTUBE_PLAYER = 'https://www.youtube-nocookie.com/embed/';
/** A video's address as a passage writes it, at most (backend VISUAL_LIMITS.videoUrl). */
const VIDEO_URL_MAX = 2048;
const YOUTUBE_HOSTS: readonly string[] = ['youtube.com', 'www.youtube.com', 'm.youtube.com'];
/** YouTube's embed path names that fit an id's shape but aren't one. */
const NOT_VIDEO_IDS: readonly string[] = ['videoseries', 'live_stream'];

/** Every "Open in Google Maps" address starts so (backend MAPS_LINK_PREFIX). */
export const MAPS_LINK_PREFIX = 'https://www.google.com/maps/search/?api=1&';
/** A place's link, at most (backend VISUAL_LIMITS.placeLink). */
const PLACE_LINK_MAX = 2048;

/**
 * A YouTube video's id from its address, or null: https or http, `youtube.com`, `www.`, `m.` with
 * `watch?v=`, `embed/`, `shorts/` or `live/`, or `youtu.be/`, and an id of exactly 11 of A-Z a-z
 * 0-9 _ -. No user name, password or port; anything else is not a video.
 */
export function youtubeId(url: string): string | null {
  if (typeof url !== 'string' || url.length > VIDEO_URL_MAX || /[\s"'<>\\]/.test(url)) return null;
  const m = /^https?:\/\/([A-Za-z0-9.-]+)(\/[^?#]*)?(\?[^#]*)?(#.*)?$/.exec(url);
  if (!m) return null;
  const host = (m[1] ?? '').toLowerCase();
  const path = m[2] ?? '';
  const query = m[3] ?? '';
  let id: string | undefined;
  if (host === 'youtu.be') id = /^\/([^/]+)\/?$/.exec(path)?.[1];
  else if (YOUTUBE_HOSTS.includes(host)) {
    if (path === '/watch' || path === '/watch/') id = /[?&]v=([^&]*)/.exec(query)?.[1];
    else id = /^\/(?:embed|shorts|live)\/([^/]+)\/?$/.exec(path)?.[1];
  }
  return id && YOUTUBE_ID.test(id) && !NOT_VIDEO_IDS.includes(id) ? id : null;
}

/** A video's YouTube page, written from its id alone, or null. */
export function videoWatchAddress(url: string): string | null {
  const id = youtubeId(url);
  return id ? `https://www.youtube.com/watch?v=${id}` : null;
}

/**
 * The player's address for an id youtubeId found: privacy-enhanced, inline on phones, no other
 * channels' videos after, starting at once (open it only after the customer's press). Null for
 * anything that isn't an id.
 */
export function videoPlayerAddress(id: string): string | null {
  return YOUTUBE_ID.test(id) ? `${YOUTUBE_PLAYER}${id}?playsinline=1&rel=0&autoplay=1` : null;
}

/**
 * A place's "Open in Google Maps" address: its own `link` when that is MAPS_LINK_PREFIX's, else a
 * search for the address alone. Built from constants and encoded words, so nothing in it can
 * leave Google's page.
 */
export function placeLink(place: { address: string; link?: unknown }): string {
  const link = place.link;
  if (typeof link === 'string' && link.length <= PLACE_LINK_MAX && link.startsWith(MAPS_LINK_PREFIX) && !/[\s"'<>\\]/.test(link)) return link;
  const encode = (text: string) =>
    encodeURIComponent(text)
      .replace(/%20/g, '+')
      .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${MAPS_LINK_PREFIX}query=${encode(place.address.replace(/\s+/g, ' ').trim())}`;
}

/**
 * The order a diagram's boxes are numbered in, as places in `nodes` (box 1 is `order[0]`). A
 * flow: topological, so every arrow points to a later number; the next box taken is the one
 * whose last arrow in came first, ties in link order. A tree: depth first, children in link
 * order. A map of links: from the box with the most links out (ties in node order), then breadth
 * first along the links. Any box a rule doesn't reach comes last in node order, so every box is
 * numbered once.
 */
export function diagramOrder(v: {
  shape: string;
  nodes: readonly { id: string }[];
  links: readonly { from: string; to: string }[];
}): number[] {
  const at = new Map(v.nodes.map((n, i) => [n.id, i] as [string, number]));
  const outOf = v.nodes.map(() => [] as number[]);
  const inCount = v.nodes.map(() => 0);
  for (const link of v.links) {
    const from = at.get(link.from);
    const to = at.get(link.to);
    if (from === undefined || to === undefined) continue;
    outOf[from].push(to);
    inCount[to] += 1;
  }
  const order: number[] = [];
  const seen = new Set<number>();
  const take = (i: number) => {
    if (!seen.has(i)) {
      seen.add(i);
      order.push(i);
    }
  };
  if (v.shape === 'flow') {
    const queue: number[] = [];
    inCount.forEach((count, i) => {
      if (count === 0) queue.push(i);
    });
    const left = inCount.slice();
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head];
      take(i);
      for (const to of outOf[i]) {
        left[to] -= 1;
        if (left[to] === 0) queue.push(to);
      }
    }
  } else if (v.shape === 'tree') {
    // Depth first, as the backend's recursive walk, but on a stack of its own so a deep tree
    // can't run out of the call stack: children pushed last first, so they come off in link order.
    const walk = (root: number) => {
      const stack = [root];
      while (stack.length) {
        const i = stack.pop()!;
        if (seen.has(i)) continue;
        take(i);
        for (let k = outOf[i].length - 1; k >= 0; k--) stack.push(outOf[i][k]);
      }
    };
    inCount.forEach((count, i) => {
      if (count === 0) walk(i);
    });
  } else {
    let start = 0;
    outOf.forEach((out, i) => {
      if (out.length > (outOf[start]?.length ?? 0)) start = i;
    });
    const queue = v.nodes.length ? [start] : [];
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head];
      if (seen.has(i)) continue;
      take(i);
      // One at a time: spreading a busy node's links could pass more arguments than a call takes.
      for (const to of outOf[i]) queue.push(to);
    }
  }
  for (let i = 0; i < v.nodes.length; i++) take(i);
  return order;
}

/**
 * What a plan card's "Ask about this" sends as the customer's own message: the backend's
 * VISUAL_WORDS.tellMore, English as the window's are. `sendMessage(tellMoreText(option.name))`.
 */
export function tellMoreText(name: string): string {
  return `Tell me more about ${name}.`;
}
