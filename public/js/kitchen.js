import { every } from './poll.js';

const $ = id => document.getElementById(id);
const empty = (list, text) => list.replaceChildren(Object.assign(document.createElement('li'), { className: 'al-empty', textContent: text }));
const hhmm = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

const NEXT = { new: 'cooking', cooking: 'ready', ready: 'served' };
const BUTTON = { new: 'Start cooking', cooking: 'Mark ready', ready: 'Served' };
const LABEL = { new: 'New', cooking: 'Cooking', ready: 'Ready' };

let known = new Set();   // ticket ids already on the rail, so new ones can drop in
let first = true;
let shownSig = null;     // what the rail shows now: it is only redrawn when a ticket changed
let focusAfter = null;   // the ticket whose button was just pressed (a disabled button loses focus)

async function load() {
  try {
    const res = await fetch('/api/orders?status=new,cooking,ready');
    if (!res.ok) throw new Error(`Server answered ${res.status}`);
    render(await res.json());
    $('updated').textContent = `Updated ${hhmm(new Date())}.`;
  } catch (err) {
    $('updated').textContent = `Could not reach the server (${err.message}). Retrying…`;
  }
}

function render(orders) {
  const sig = JSON.stringify(orders.map(o => [o._id, o.status, o.updatedAt]));
  if (sig === shownSig) return;
  shownSig = sig;
  const rail = $('rail');
  // If a ticket's button had focus, give focus back to that ticket (or the next one) after redrawing
  const before = [...rail.querySelectorAll('.kt')];
  const focusedIndex = before.findIndex(t => t.contains(document.activeElement) || t.dataset.id === focusAfter);
  const focusedId = focusedIndex >= 0 ? before[focusedIndex].dataset.id : null;
  focusAfter = null;
  for (const s of ['new', 'cooking', 'ready']) $(`c-${s}`).textContent = orders.filter(o => o.status === s).length;

  if (!orders.length) {
    const empty = document.createElement('p');
    empty.className = 'k-empty';
    empty.textContent = 'No open tickets. The pass is clear.';
    rail.replaceChildren(empty);
    known = new Set();
    if (focusedId) rail.focus();
    return;
  }

  rail.replaceChildren(...orders.map(o => {
    const t = $('ticket-tpl').content.firstElementChild.cloneNode(true);
    t.dataset.status = o.status;
    t.dataset.id = o._id;
    if (!first && !known.has(o._id)) t.classList.add('new');
    t.querySelector('.kt-no').textContent = `#${o.ticketNo}`;
    t.querySelector('.kt-meta').textContent = `Table ${o.table} · ${hhmm(new Date(o.createdAt))}`;
    t.querySelector('.st').textContent = `${LABEL[o.status]} · ${o.guests} ${o.guests === 1 ? 'guest' : 'guests'}`;
    t.querySelector('.kt-items').replaceChildren(...o.items.map(i => {
      const li = document.createElement('li');
      li.textContent = `${i.qty} × ${i.name}`;
      if (i.note) {
        const n = document.createElement('span');
        n.className = 'kt-inote';
        n.textContent = i.note;
        li.append(n);
      }
      return li;
    }));
    if (o.note) {
      const tn = t.querySelector('.kt-tnote');
      tn.hidden = false;
      tn.textContent = o.note;
    }
    t.querySelector('.kt-allergy').hidden = !o.allergyFlag;
    if (o.allergyFlag) t.classList.add('allergy');
    const btn = t.querySelector('.kt-next');
    btn.textContent = BUTTON[o.status];
    btn.addEventListener('click', () => advance(o, btn));
    return t;
  }));
  known = new Set(orders.map(o => o._id));
  first = false;
  if (focusedId) {
    const tickets = [...rail.querySelectorAll('.kt')];
    const target = tickets.find(t => t.dataset.id === focusedId) || tickets[Math.min(focusedIndex, tickets.length - 1)];
    (target?.querySelector('.kt-next') || $('rail')).focus();
  }
}

async function advance(order, btn) {
  btn.disabled = true;
  focusAfter = order._id;
  try {
    const res = await fetch(`/api/orders/${order._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: NEXT[order.status] })
    });
    if (!res.ok) throw new Error();
    await load();
  } catch {
    focusAfter = null;
    btn.disabled = false;
    btn.textContent = 'Try again';
    btn.focus();
  }
}

load();
every(10000, load); // check for new tickets every 10 seconds while the page is on screen

/* ---------- Sold out switches: the kitchen changes the menu every diner sees ---------- */

const COURSE_NAMES = { starter: 'Starters', main: 'Mains', side: 'Sides', dessert: 'Desserts' };

async function loadStock() {
  try {
    const res = await fetch('/api/menu');
    if (!res.ok) throw new Error();
    renderStock(await res.json());
  } catch {
    $('stock').textContent = 'The menu could not be loaded.';
  }
}

function renderStock(menu) {
  $('stock').replaceChildren(...Object.keys(COURSE_NAMES).map(course => {
    const items = menu.filter(m => m.course === course);
    const group = document.createElement('div');
    group.className = 'stock-group';
    const h = document.createElement('h3');
    h.textContent = COURSE_NAMES[course];
    group.append(h, ...items.map(item => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'switch';
      btn.setAttribute('role', 'switch');
      btn.setAttribute('aria-checked', String(item.available !== false));
      const name = document.createElement('span');
      name.textContent = item.name;
      const state = document.createElement('b');
      state.textContent = item.available !== false ? 'On' : 'Sold out';
      btn.append(name, state);
      btn.addEventListener('click', () => toggle(item, btn));
      return btn;
    }));
    return group;
  }));
}

async function toggle(item, btn) {
  btn.disabled = true;
  try {
    const res = await fetch(`/api/menu/${item._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ available: item.available === false })
    });
    if (!res.ok) throw new Error();
    await loadStock();
  } catch {
    btn.disabled = false;
  }
}

loadStock();

/* ---------- Gemini at work: the AI log, read back from MongoDB ---------- */

async function loadAiLog() {
  try {
    const res = await fetch('/api/ai-log');
    if (!res.ok) throw new Error();
    renderAiLog(await res.json());
  } catch {
    empty($('ai-recent'), 'The AI log could not be loaded.');
  }
}

function renderAiLog({ model, today, rated, dishes, recent }) {
  $('ai-model').textContent = model ? `Model: ${model}.` : '';
  $('ai-teaser').textContent = `${today.calls} ${today.calls === 1 ? 'call' : 'calls'} today, ${today.gemini} answered by Gemini`;
  $('ai-calls').textContent = today.calls;
  $('ai-ok').textContent = today.gemini;
  $('ai-rules').textContent = today.rules;
  $('ai-ms').textContent = today.gemini ? `${(today.avgMs / 1000).toFixed(1)}s` : '–';
  $('ai-rated').textContent = `${rated}/${dishes}`;
  if (!recent.length) return empty($('ai-recent'), 'No calls yet. Open the dining room and Rosa will soon have something to say.');
  $('ai-recent').replaceChildren(...recent.map(l => {
    const li = $('ailog-tpl').content.firstElementChild.cloneNode(true);
    li.classList.toggle('fell-back', !l.ok);
    li.querySelector('.al-time').textContent = l.at ? hhmm(new Date(l.at)) : '';
    li.querySelector('.al-kind').textContent = l.label;
    li.querySelector('.al-detail').textContent = l.detail;
    li.querySelector('.al-src').textContent = l.ok ? `✦ Gemini · ${(l.ms / 1000).toFixed(1)}s` : 'Rules stepped in';
    const said = li.querySelector('.al-said');
    if (l.ok && l.said) said.textContent = l.said;
    else if (!l.ok) said.replaceWith(Object.assign(document.createElement('span'), { className: 'al-err', textContent: l.error }));
    else said.remove();
    return li;
  }));
}

// Folded away by default: one load for the summary line, then it only refreshes while open
loadAiLog();
$('ailog').addEventListener('toggle', () => { if ($('ailog').open) loadAiLog(); });
every(15000, () => { if ($('ailog').open) loadAiLog(); });
