// What Blue mode's draws give an answer, drawn as plain DOM: the answer box, the questions to ask next (chips), and
// each visual kind. Every string from the bot is set as textContent (or an https address as an href), never as HTML;
// only an unknown kind's text form goes through the example's Markdown, which escapes everything first.
(function () {
  const ui = window.ExampleUI;
  const ROWS_SHOWN = 8;

  function h(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = text;
    return el;
  }
  const isHttps = (url) => typeof url === 'string' && /^https:\/\//i.test(url);
  function link(url, text, className) {
    const a = h('a', className, text);
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  }
  function button(text, onPress, className) {
    const b = h('button', className, text);
    b.type = 'button';
    b.onclick = onPress;
    return b;
  }
  // The answer's source numbers beside an item: "[1, 2]". Empty when the bot's sources are hidden.
  function cites(cite) {
    return cite && cite.length ? h('sup', 'cite', `[${cite.join(', ')}]`) : null;
  }
  function titled(className, title) {
    const box = h('figure', `visual ${className}`);
    if (title) box.appendChild(h('figcaption', '', title));
    return box;
  }

  // The answer's words, with its first paragraph in a tinted box when the bot marks it as the direct answer.
  function answerBody(el, text, lead) {
    el.textContent = '';
    if (!lead) { el.innerHTML = ui.markdown(text); return; }
    const parts = window.leadSplit(text);
    const box = h('div', 'answer-box');
    box.innerHTML = ui.markdown(parts.lead);
    el.appendChild(box);
    if (parts.rest) {
      const rest = h('div');
      rest.innerHTML = ui.markdown(parts.rest);
      el.appendChild(rest);
    }
  }

  function table(v) {
    const box = titled('table', v.title);
    const scroll = h('div', 'scroll');
    const t = h('table');
    const head = h('tr');
    v.columns.forEach((c) => {
      const th = h('th', c.numeric ? 'numeric' : '', c.label);
      th.scope = 'col';
      head.appendChild(th);
    });
    t.appendChild(h('thead')).appendChild(head);
    const body = t.appendChild(h('tbody'));
    const rows = v.rows.map((r) => {
      const tr = h('tr');
      r.cells.forEach((cell, i) => {
        const td = h(i === 0 ? 'th' : 'td', v.columns[i] && v.columns[i].numeric ? 'numeric' : '', cell);
        if (i === 0) td.scope = 'row';
        if (i === r.cells.length - 1) { const c = cites(r.cite); if (c) td.append(' ', c); }
        tr.appendChild(td);
      });
      body.appendChild(tr);
      return tr;
    });
    scroll.appendChild(t);
    box.appendChild(scroll);
    if (rows.length > ROWS_SHOWN) {
      let all = false;
      const toggle = button('', () => { all = !all; show(); }, 'link');
      const show = () => {
        rows.forEach((tr, i) => { tr.hidden = !all && i >= ROWS_SHOWN; });
        toggle.textContent = all ? 'Show fewer rows' : `Show all ${rows.length} rows`;
      };
      show();
      box.appendChild(toggle);
    }
    if (v.more) box.appendChild(h('p', 'hint', 'Some are left out. Ask about the rest.'));
    return box;
  }

  function numbers(v) {
    const box = titled('numbers', v.title);
    const cards = box.appendChild(h('div', 'cards'));
    for (const item of v.items) {
      const card = cards.appendChild(h('div', 'card'));
      card.appendChild(h('strong', 'value', item.value));
      const label = card.appendChild(h('span', 'label', item.label));
      const c = cites(item.cite);
      if (c) label.append(' ', c);
    }
    return box;
  }

  function steps(v) {
    const box = titled('steps', v.title);
    const ol = box.appendChild(h('ol'));
    for (const step of v.steps) {
      const li = ol.appendChild(h('li', '', step.text));
      const c = cites(step.cite);
      if (c) li.append(' ', c);
      if (step.more) li.appendChild(h('p', 'hint', step.more));
    }
    return box;
  }

  // Plan cards: "Ask about this" sends tellMoreText(name) as the customer's message; "See details" opens Blue's checked page.
  function options(v, send) {
    const box = titled('options', v.title);
    const cards = box.appendChild(h('div', 'cards'));
    for (const option of v.options) {
      const card = cards.appendChild(h('div', 'card'));
      const name = card.appendChild(h('strong', 'value', option.name));
      const c = cites(option.cite);
      if (c) name.append(' ', c);
      if (option.lines.length) {
        const ul = card.appendChild(h('ul'));
        for (const line of option.lines) ul.appendChild(h('li', '', line));
      }
      const actions = h('div', 'actions');
      if (option.ask) actions.appendChild(button('Ask about this', () => send(window.tellMoreText(option.name))));
      if (isHttps(option.open)) {
        const a = actions.appendChild(link(option.open, 'See details', 'button'));
        a.setAttribute('aria-label', `See details: ${option.name}`);
      }
      if (actions.childElementCount) card.appendChild(actions);
    }
    return box;
  }

  // A place: its address and a link to Google Maps. Apps never get a map frame.
  function place(v) {
    const box = titled('place');
    for (const p of v.places) {
      const item = box.appendChild(h('div', 'place-item'));
      if (p.name) item.appendChild(h('strong', '', p.name));
      const address = item.appendChild(h('div', '', p.address));
      const c = cites(p.cite);
      if (c) address.append(' ', c);
      if (isHttps(p.link)) item.appendChild(link(p.link, 'Open in Google Maps'));
    }
    return box;
  }

  // A video: a link card with YouTube's thumbnail; the player frame is made only when the customer presses Play.
  function video(v) {
    const box = titled('video');
    const card = box.appendChild(link(v.watchUrl, '', 'video-card'));
    const img = card.appendChild(h('img'));
    img.src = `https://i.ytimg.com/vi/${encodeURIComponent(v.videoId)}/hqdefault.jpg`;
    img.alt = '';
    img.loading = 'lazy';
    card.appendChild(h('span', 'video-title', v.title || 'Watch on YouTube'));
    const c = cites(v.cite);
    const play = button('Play here', () => {
      const frame = h('iframe');
      frame.src = v.playerUrl;
      frame.title = v.title || 'YouTube video';
      frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      card.replaceWith(frame);
      play.remove();
    });
    const row = box.appendChild(h('div', 'actions'));
    row.appendChild(play);
    if (c) row.appendChild(c);
    return box;
  }

  // A diagram as a numbered list in reading order (the library's `order`), each node's links under it with their labels.
  function diagram(v) {
    const box = titled('diagram', v.title);
    const position = new Map(v.order.map((nodeIndex, i) => [v.nodes[nodeIndex].id, i + 1]));
    const labelOf = new Map(v.nodes.map((n) => [n.id, n.label]));
    const ol = box.appendChild(h('ol'));
    for (const nodeIndex of v.order) {
      const node = v.nodes[nodeIndex];
      const li = ol.appendChild(h('li', '', node.label));
      const c = cites(node.cite);
      if (c) li.append(' ', c);
      if (node.more) li.appendChild(h('p', 'hint', node.more));
      const out = v.links.filter((l) => l.from === node.id);
      if (out.length) {
        const ul = li.appendChild(h('ul', 'links'));
        for (const l of out) {
          const to = `${position.has(l.to) ? `${position.get(l.to)}. ` : ''}${labelOf.get(l.to) || l.to}`;
          ul.appendChild(h('li', '', l.label ? `${l.label} → ${to}` : `→ ${to}`));
        }
      }
    }
    return box;
  }

  // A kind this example doesn't know (a newer Blue): its text form, as Markdown.
  function unknown(v) {
    const box = titled('unknown');
    const body = box.appendChild(h('div'));
    body.innerHTML = ui.markdown(v.text);
    return box;
  }

  const KINDS = { table, numbers, steps, options, place, video, diagram };
  function visuals(el, list, send) {
    for (const v of list || []) {
      const draw = Object.prototype.hasOwnProperty.call(KINDS, v.kind) ? KINDS[v.kind] : unknown;
      el.appendChild(draw(v, send));
    }
    if (list && list.length) ui.scrollDown();
  }

  // The questions to ask next, as chips under the newest answer only: pressing one sends its words.
  let chipRow = null;
  function clearChips() { if (chipRow) { chipRow.remove(); chipRow = null; } }
  function chips(list, send) {
    clearChips();
    if (!list || !list.length) return;
    chipRow = h('div', 'chips');
    chipRow.setAttribute('aria-label', 'Questions to ask next');
    for (const q of list) chipRow.appendChild(button(q, () => send(q)));
    ui.$('messages').appendChild(chipRow);
    ui.scrollDown();
  }

  window.BlueDraws = { answerBody, visuals, chips, clearChips };
})();
