import { COURSES, DIMS, ratios, wordFor, flagged, fullness, mentionsAllergy } from './balance.js';
import { drawMini, drawPlate, drawDishPlate, drawFace } from './plate.js';
import { withFace } from '../rosa/rosa-faces.js';
import { every } from './poll.js';

const $ = id => document.getElementById(id);
const money = n => `$${n.toFixed(2)}`;
const hhmm = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const fromTemplate = id => $(id).content.firstElementChild.cloneNode(true);

const form = $('order-form');
const tableInput = $('table');
const guestsInput = $('guests');

let menu = [];                 // menu items exactly as MongoDB sent them
const order = new Map();       // menu item _id -> quantity
const dishNotes = new Map();   // menu item _id -> note for that dish, e.g. "no chilli"
const kitchenNote = $('kitchen-note');
let lastAdded = null;          // the dish to animate onto the table
let askedFor = null;           // the order the chef's note was written for
let lastNote = null;
let triedToSend = false;

const itemById = id => menu.find(m => m._id === id);
const guests = () => Math.min(12, Math.max(1, Math.round(Number(guestsInput.value) || 1)));
const lines = () => [...order].map(([id, qty]) => ({ ...itemById(id), qty, note: dishNotes.get(id) || '' })).filter(l => l._id);
const signature = () => JSON.stringify([guests(), [...order].sort()]);

// Chef Rosa, the tomato desktop pet, is a plug-in (public/rosa/).
// The page tells her what happens through events; she decides whether to react.
const announce = (name, detail) => document.dispatchEvent(new CustomEvent(name, { detail }));
// Loaded on its own: if rosa/rosa.js is missing or fails, the dining room works exactly the same, just without her
import('../rosa/rosa.js')
  .then(({ createRosa }) => createRosa({
    state: () => ({ guests: guests(), items: [...order].map(([menuItem, qty]) => ({ menuItem, qty })), note: kitchenNote.value }),
    add: id => change(id, 1),
    canAdd: id => { const m = itemById(id); return !!m && m.available !== false && !order.has(id); }
  }))
  .catch(err => console.warn('Chef Rosa is off tonight:', err));

/* ---------- Menu ---------- */

let popular = new Map();       // menu item _id -> times ordered in the last 24 hours

async function loadPopular() {
  try {
    const res = await fetch('/api/popular');
    if (res.ok) popular = new Map((await res.json()).filter(p => p.count >= 2).map(p => [p.menuItem, p.count]));
  } catch { /* popularity is a nice extra; the menu works without it */ }
}

// What the diner can actually see change: a dish selling out, a new price or rating, popularity
let shownSig = '';
const menuSig = () => JSON.stringify([menu.map(m => [m._id, m.available, m.price, m.ratedAt]), [...popular]]);

async function loadMenu({ quiet = false } = {}) {
  const status = $('menu-status');
  if (!quiet) status.textContent = 'Setting the table…';
  try {
    // The menu and "popular tonight" are fetched side by side
    const [res] = await Promise.all([fetch('/api/menu'), loadPopular()]);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Server answered ${res.status}`);
    const first = !menu.length;
    menu = await res.json();
    status.textContent = menu.length ? '' : 'The menu is empty. Run "npm run seed" to fetch dishes from TheMealDB.';
    if (first) restoreDraft();
    // The 30-second check redraws nothing unless something changed, so nobody loses their place
    if (quiet && menuSig() === shownSig) return;
    keepFocus(() => { renderMenu(); renderTable(); });
    if (first && menu.length) { rosaReady = true; announce('ct:menu-ready'); }
  } catch (err) {
    if (quiet) return;
    status.textContent = `The menu could not be loaded. ${err.message}`;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'linkb';
    retry.textContent = 'Try again';
    retry.addEventListener('click', () => loadMenu());
    status.append(' ', retry);
  }
}

function control(item) {
  const qty = order.get(item._id) || 0;
  if (!qty && item.available === false) {
    const out = document.createElement('span');
    out.className = 'outnote';
    out.textContent = 'Sold out tonight';
    return out;
  }
  if (!qty) {
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'addb';
    add.textContent = '+ Add';
    add.setAttribute('aria-label', `Add ${item.name}`);
    add.addEventListener('click', () => change(item._id, 1));
    return add;
  }
  const step = document.createElement('span');
  step.className = 'step';
  const minus = document.createElement('button');
  minus.type = 'button';
  minus.textContent = '−';
  minus.setAttribute('aria-label', `One less ${item.name}`);
  minus.addEventListener('click', () => change(item._id, -1));
  const count = document.createElement('b');
  count.textContent = qty;
  const plus = document.createElement('button');
  plus.type = 'button';
  plus.textContent = '+';
  plus.setAttribute('aria-label', `One more ${item.name}`);
  plus.addEventListener('click', () => change(item._id, 1));
  step.append(minus, count, plus);
  return step;
}

// Rotate each drawn plate a little differently, so a tray of dishes does not look stamped out
const turnFor = item => (Number(item.mealDbId) * 37) % 360;

const COURSE_NOTES = { starter: 'To begin', main: 'The heart of the meal', side: 'To share', dessert: 'To finish' };

/* ---------- Search and the vegetarian filter ----------
   (Recommending dishes for what the table is missing is Rosa's job, so the menu has no "suits my table" filter.) */

const filters = { q: '', veg: false };

function matches(item) {
  if (filters.veg && !['vegan', 'vegetarian'].includes(item.diet)) return false;
  const q = filters.q.trim().toLowerCase();
  if (!q) return true;
  const haystack = [item.name, item.area, item.category, item.diet, ...(item.tags || []), ...(item.ingredients || []).map(i => i.name)].join(' ').toLowerCase();
  return q.split(/\s+/).every(word => haystack.includes(word));
}

$('q').addEventListener('input', e => { filters.q = e.target.value; renderMenu(); });
$('f-veg').addEventListener('click', e => {
  filters.veg = !filters.veg;
  e.currentTarget.setAttribute('aria-pressed', String(filters.veg));
  renderMenu();
});

/* ---------- Keeping keyboard focus when the menu or the check is redrawn ---------- */

// Redrawing replaces buttons. Note which control had focus and put focus back on its replacement,
// so keyboard and screen reader users are never thrown back to the top of the page.
function focusKey() {
  const a = document.activeElement;
  if (!a || a === document.body) return null;
  const dish = a.closest('.dish');
  const line = a.closest('#lines li');
  if (!dish && !line) return null;
  const role = a.matches('.addb, .step button:last-child, .inc') ? 'plus'
    : a.matches('.step button:first-child, .dec') ? 'minus'
    : a.matches('.ln-note') ? 'note' : a.matches('.ln-addnote') ? 'addnote'
    : a.matches('.more') ? 'more' : a.matches('.pic') ? 'pic' : 'other';
  return { area: dish ? 'dish' : 'line', id: (dish || line).dataset.id, role, caret: role === 'note' ? a.selectionStart : null };
}

const FOCUS_TARGETS = {
  dish: { plus: '.step button:last-child, .addb', minus: '.step button:first-child, .addb', more: '.more', pic: '.pic', other: 'button' },
  line: { plus: '.inc', minus: '.dec', note: '.ln-note', addnote: '.ln-addnote:not([hidden]), .ln-note', other: 'button' }
};

function restoreFocus(k) {
  if (!k || (document.activeElement !== document.body && document.contains(document.activeElement))) return;
  const scope = k.area === 'dish' ? $('menu') : $('lines');
  const holder = scope.querySelector(`[data-id="${k.id}"]`);
  // The dish may have left the list (filtered out, or its last portion removed): stay close by
  const target = holder?.querySelector(FOCUS_TARGETS[k.area][k.role] || 'button')
    || (k.area === 'line' ? scope.querySelector('.dec') : null)
    || $('q');
  target.focus();
  if (k.role === 'note' && target.matches('.ln-note') && k.caret != null) target.setSelectionRange(k.caret, k.caret);
}

function keepFocus(render) {
  const k = focusKey();
  render();
  restoreFocus(k);
}

function renderMenu() {
  shownSig = menuSig();
  // Say once, above the menu, what the kitchen has run out of (the dishes also carry a "Sold out" stamp)
  const gone = menu.filter(m => m.available === false).map(m => m.name);
  $('soldline').hidden = !gone.length;
  $('soldline').textContent = gone.length ? `Sold out tonight: ${gone.join(', ')}.` : '';
  const box = $('menu');
  box.replaceChildren();
  let shownCount = 0;
  const filtering = filters.q.trim() || filters.veg;
  for (const c of COURSES) {
    const items = menu.filter(m => m.course === c.id && matches(m));
    if (!items.length) continue;
    shownCount += items.length;
    const section = fromTemplate('course-tpl');
    section.dataset.course = c.id;
    section.id = `course-${c.id}`;
    section.querySelector('h3').textContent = c.name;
    const onTable = items.reduce((s, m) => s + (order.get(m._id) || 0), 0);
    section.querySelector('p').textContent = `${COURSE_NOTES[c.id]} · ${items.length} ${items.length === 1 ? 'dish' : 'dishes'}` + (onTable ? ` · ${onTable} on your table` : '');
    const grid = section.querySelector('.dishes');
    for (const item of items) {
      const card = fromTemplate('dish-tpl');
      // With a photo: the photo on a plate, the AI's reading as a small badge.
      // Without one: the whole plate drawn from the AI's reading.
      const img = card.querySelector('img');
      const mini = card.querySelector('.mini');
      const rating = item.ratedAt ? item.rating : null;
      const turn = turnFor(item);
      if (item.thumb) {
        img.src = `${item.thumb}/medium`;
        drawMini(mini, rating);
        img.addEventListener('error', () => { img.remove(); drawDishPlate(mini, rating, turn); }, { once: true });
      } else {
        img.remove();
        drawDishPlate(mini, rating, turn);
      }
      card.dataset.id = item._id;
      card.querySelector('.pic').setAttribute('aria-label', `${item.name}: recipe and AI notes`);
      card.querySelector('.more').setAttribute('aria-label', `Details for ${item.name}`);
      for (const b of card.querySelectorAll('.open-dish')) b.addEventListener('click', () => openDish(item._id));
      card.querySelector('.dish-name').textContent = item.name;
      card.querySelector('.dish-area').textContent = item.area || 'House';
      card.querySelector('.dish-diet').textContent = item.ratedAt ? (item.diet && item.diet !== 'none' ? ` · ${item.diet}` : '') : ' · not rated yet';
      const names = (item.ingredients || []).map(i => i.name.toLowerCase());
      card.querySelector('.dish-ing').textContent = names.slice(0, 5).join(', ') + (names.length > 5 ? ` and ${names.length - 5} more` : '');
      card.querySelector('.price').textContent = Number.isInteger(item.price) ? `$${item.price}` : money(item.price);
      card.querySelector('.ctl').append(control(item));
      if (item.available === false) {
        card.classList.add('soldout');
        card.querySelector('.stamp').hidden = false;
      }
      const times = popular.get(item._id);
      if (times && item.available !== false) {
        const pop = card.querySelector('.pop');
        pop.hidden = false;
        pop.textContent = `Popular tonight · ${times}×`;
      }
      if (order.has(item._id)) card.classList.add('on');
      grid.append(card);
    }
    box.append(section);
  }
  $('results').textContent = filtering ? (shownCount ? `${shownCount} ${shownCount === 1 ? 'dish matches' : 'dishes match'}` : '') : '';
  if (filtering && !shownCount) {
    const empty = document.createElement('div');
    empty.className = 'nomatch';
    const p = Object.assign(document.createElement('p'), { textContent: 'Nothing on tonight\'s menu matches.' });
    const clear = Object.assign(document.createElement('button'), { type: 'button', className: 'linkb', textContent: 'Clear search and filters' });
    clear.addEventListener('click', () => {
      filters.q = ''; filters.veg = false;
      $('q').value = '';
      $('f-veg').setAttribute('aria-pressed', 'false');
      renderMenu();
    });
    empty.append(p, clear);
    box.append(empty);
  }
}

/* ---------- Dish details (everything TheMealDB knows, plus the AI's reasons) ---------- */

const dialog = $('dish-dialog');
let openId = null;
const LEVELS = { protein: ['little', 'some', 'a lot'], vegetables: ['little', 'some', 'a lot'], carbs: ['little', 'some', 'a lot'], richness: ['light', 'some', 'rich'] };

// TheMealDB writes methods as paragraphs, sometimes with "STEP 1" lines in between
const methodSteps = text => String(text || '').split(/\r?\n+/)
  .map(s => s.replace(/^\s*(step\s*\d+\s*[:.)-]?|\d+\s*[.)])\s*/i, '').trim())
  .filter(s => s.length > 3);

function refreshDialogControl() {
  if (!openId || !dialog.open) return;
  const hadFocus = $('dd-ctl').contains(document.activeElement);
  $('dd-ctl').replaceChildren(control(itemById(openId)));
  if (hadFocus || document.activeElement === document.body) [...$('dd-ctl').querySelectorAll('button')].pop()?.focus();
}

function openDish(id) {
  const item = itemById(id);
  if (!item) return;
  openId = id;
  const rating = item.ratedAt ? item.rating : null;

  // Photo if there is one, otherwise the drawn plate
  const img = $('dd-img');
  const svg = $('dd-svg');
  const plate = img.parentElement;
  const drawn = () => { plate.classList.remove('has-photo'); img.hidden = true; drawDishPlate(svg, rating, turnFor(item)); };
  if (item.thumb) {
    plate.classList.add('has-photo');
    img.hidden = false;
    img.onerror = drawn;
    img.src = item.thumb;
    img.alt = item.name;
  } else drawn();

  const course = COURSES.find(c => c.id === item.course);
  const kicker = [course?.one, item.area, item.category && item.category.toLowerCase() !== item.course ? item.category : null].filter(Boolean);
  $('dd-kicker').textContent = kicker.join(' · ');
  $('dd-name').textContent = item.name;
  $('dd-price').textContent = Number.isInteger(item.price) ? `$${item.price}` : money(item.price);

  const chips = (item.tags || []).map(t => Object.assign(document.createElement('li'), { textContent: t }));
  if (item.diet && item.diet !== 'none') chips.unshift(Object.assign(document.createElement('li'), { className: 'diet', textContent: item.diet }));
  $('dd-tags').replaceChildren(...chips);
  $('dd-ctl').replaceChildren(control(item));

  const links = [];
  if (item.youtube) links.push(['Watch it being made', item.youtube]);
  if (item.source) links.push(['Original recipe', item.source]);
  $('dd-links').replaceChildren(...links.map(([label, href]) => {
    const a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = label;
    return a;
  }));

  // The AI's reading, with its reasons
  $('dd-why').replaceChildren(...(rating ? DIMS.map(d => {
    const row = fromTemplate('why-tpl');
    row.style.setProperty('--c', d.color);
    row.dataset.level = rating[d.key];
    row.querySelector('.why-name').textContent = d.name;
    row.querySelector('.why-level').textContent = LEVELS[d.key][rating[d.key]] ?? '';
    row.querySelector('.why-text').textContent = item.ratingWhy?.[d.key] || '';
    return row;
  }) : [Object.assign(document.createElement('p'), { textContent: 'This dish has not been rated yet. Run "npm run seed" to ask Gemini.' })]));

  const ing = item.ingredients || [];
  $('dd-count').textContent = `${ing.length}`;
  $('dd-ing').replaceChildren(...ing.map(i => {
    const li = document.createElement('li');
    const name = Object.assign(document.createElement('span'), { className: 'n', textContent: i.name });
    const dots = Object.assign(document.createElement('span'), { className: 'dots' });
    const measure = Object.assign(document.createElement('span'), { className: 'm', textContent: i.measure || '' });
    li.append(name, dots, measure);
    return li;
  }));

  const steps = methodSteps(item.instructions);
  $('dd-method').replaceChildren(...steps.map(s => Object.assign(document.createElement('li'), { textContent: s })));
  $('dd-method-empty').hidden = steps.length > 0;
  $('dd-src').textContent = `Dish data from TheMealDB, meal ${item.mealDbId}. AI notes are estimates from the ingredient list.`;

  dialog.showModal();
  dialog.querySelector('.dd-in').scrollTop = 0;
  announce('ct:dish-open', { id });
}

$('dd-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
dialog.addEventListener('close', () => {
  announce('ct:dish-close');
  const id = openId;
  openId = null;
  document.querySelector(`.dish[data-id="${id}"] .pic`)?.focus();
});

/* ---------- Order changes ---------- */

/* ---------- The order in progress survives a refresh ---------- */

const DRAFT_KEY = 'common-table-draft';
function saveDraft() {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ order: [...order], notes: [...dishNotes], note: kitchenNote.value, guests: guests(), table: tableInput.value })); } catch { /* private mode: nothing to keep */ }
}
function restoreDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY));
    if (!d) return;
    for (const [id, qty] of d.order || []) if (itemById(id) && qty > 0) order.set(id, Math.min(20, qty));
    for (const [id, n] of d.notes || []) if (order.has(id) && n) dishNotes.set(id, String(n).slice(0, 80));
    if (d.note) { kitchenNote.value = String(d.note).slice(0, 200); updateNoteCount(); }
    if (d.guests) guestsInput.value = d.guests;
    if (d.table && !tableInput.value) { tableInput.value = d.table; updateTitle(); }
  } catch { /* a broken draft is simply ignored */ }
}

function change(id, delta) {
  const wasEmpty = order.size === 0;
  const qty = Math.max(0, Math.min(20, (order.get(id) || 0) + delta));
  if (qty) order.set(id, qty); else { order.delete(id); dishNotes.delete(id); }
  lastAdded = delta > 0 ? id : null;
  $('sent').textContent = '';
  keepFocus(() => { renderMenu(); renderTable(); });
  refreshDialogControl();
  saveDraft();
  if (triedToSend) checkItems();
  if (wasEmpty && order.size === 1 && delta > 0) announce('ct:first-dish', { id });
}

/* ---------- The table: plate, legend, chef's note, ticket ---------- */

let wasBalanced = false;
let rosaReady = false;           // stays false until the first menu (and any saved draft) is on screen
function renderTable() {
  const ls = lines();
  const g = guests();
  const r = ratios(ls.filter(l => l.ratedAt), g);

  drawPlate($('plate'), r);
  renderScene(ls, g);
  updateBar();
  $('legend').replaceChildren(...DIMS.map((d, i) => {
    const row = fromTemplate('legend-tpl');
    row.style.setProperty('--c', d.color);
    row.querySelector('.l-name').textContent = d.name;
    const word = row.querySelector('.l-word');
    word.textContent = ls.length ? wordFor(i, r[i]) : '—';
    word.classList.toggle('flag', ls.length > 0 && flagged(i, r[i]));
    return row;
  }));
  // A fifth chip: is there enough food for everyone?
  const food = fullness(ls, g);
  const foodChip = fromTemplate('legend-tpl');
  foodChip.classList.add('food');
  foodChip.style.setProperty('--c', '#1d1b18');
  const face = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  face.setAttribute('viewBox', '0 0 24 24');
  face.setAttribute('class', 'face');
  face.setAttribute('aria-hidden', 'true');
  drawFace(face, !ls.length ? 'waiting' : ['hungry', 'happy', 'full'][food.level]);
  foodChip.querySelector('i').replaceWith(face);
  foodChip.querySelector('.l-name').textContent = 'Enough food?';
  const fw = foodChip.querySelector('.l-word');
  fw.textContent = ls.length ? food.word : '—';
  fw.classList.toggle('flag', ls.length > 0 && food.level !== 1);
  $('legend').append(foodChip);
  $('per-guest').textContent = ls.length ? `About ${money(food.perGuest)} per guest` : '';
  // Tell Rosa the moment the table becomes balanced (not every time it is redrawn)
  const isBalanced = ls.reduce((s, l) => s + l.qty, 0) >= 2 && food.level === 1 && DIMS.every((d, i) => !flagged(i, r[i]));
  if (isBalanced && !wasBalanced && rosaReady) announce('ct:balanced');
  wasBalanced = isBalanced;
  $('guests-note').textContent = `${g} ${g === 1 ? 'guest' : 'guests'}`;

  // Ticket lines
  $('lines').replaceChildren(...(ls.length ? ls.map(l => {
    const li = fromTemplate('line-tpl');
    li.dataset.id = l._id;
    li.querySelector('.ln-name').textContent = l.available === false ? `${l.name} (sold out)` : l.name;
    if (l.available === false) li.classList.add('gone');
    li.querySelector('.ln-qty').textContent = l.qty;
    li.querySelector('.amt').textContent = money(l.price * l.qty);
    const dec = li.querySelector('.dec');
    const inc = li.querySelector('.inc');
    dec.setAttribute('aria-label', `One less ${l.name}`);
    inc.setAttribute('aria-label', `One more ${l.name}`);
    dec.addEventListener('click', () => change(l._id, -1));
    inc.addEventListener('click', () => change(l._id, 1));
    // A note for this dish: hidden until asked for, kept while typing (no re-render)
    const noteInput = li.querySelector('.ln-note');
    const noteBtn = li.querySelector('.ln-addnote');
    noteInput.setAttribute('aria-label', `Note for ${l.name}`);
    noteBtn.setAttribute('aria-label', `Add a note for ${l.name}`);
    if (l.note) { noteInput.hidden = false; noteInput.value = l.note; noteBtn.hidden = true; }
    noteBtn.addEventListener('click', () => { noteInput.hidden = false; noteBtn.hidden = true; noteInput.focus(); });
    noteInput.addEventListener('input', () => { const v = noteInput.value.trim(); if (v) dishNotes.set(l._id, v); else dishNotes.delete(l._id); saveDraft(); updateAllergyHint(); });
    noteInput.addEventListener('blur', () => { if (!noteInput.value.trim()) { noteInput.hidden = true; noteBtn.hidden = false; } });
    return li;
  }) : [Object.assign(document.createElement('li'), { className: 'none', textContent: 'Nothing written down yet. Add dishes from the menu.' })]));

  const count = ls.reduce((s, l) => s + l.qty, 0);
  const total = ls.reduce((s, l) => s + l.price * l.qty, 0);
  $('count').textContent = `${count} ${count === 1 ? 'item' : 'items'}`;
  $('total').textContent = money(total);
  $('mtext').textContent = count ? `${count} ${count === 1 ? 'dish' : 'dishes'} · ${money(total)}` : 'Nothing ordered yet';
  // The phone bar's small plate: each quarter empty, half or full
  drawMini($('mplate'), Object.fromEntries(DIMS.map((d, i) => [d.key, r[i] < 0.3 ? 0 : r[i] < 0.9 ? 1 : 2])));

  // Chef's note: mark it out of date when the order changes
  $('ask').disabled = !ls.length;
  const note = $('note');
  if (lastNote && askedFor !== signature()) {
    note.classList.add('stale');
    note.textContent = 'Your order changed since I looked. Ask me again for a fresh note.';
    $('headline').hidden = true;
    lastNote = null;
  }
}

async function askChef() {
  const btn = $('ask');
  const ls = lines();
  if (!ls.length) return;
  btn.disabled = true;
  btn.textContent = 'Reading your order…';
  announce('ct:chef-asking'); // Rosa walks over to the note to write it
  let mood = 'worried';
  const sig = signature();
  try {
    const res = await fetch('/api/balance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ guests: guests(), note: kitchenNote.value, items: ls.map(l => ({ menuItem: l._id, qty: l.qty, note: l.note })) })
    });
    if (!res.ok) throw new Error();
    const data = await res.json();
    if (sig !== signature()) return; // the order changed while we waited
    askedFor = sig;
    lastNote = data.headline ? `${data.headline}${/[.!?]$/.test(data.headline) ? '' : '.'} ${data.note}` : data.note;
    const note = $('note');
    note.classList.remove('stale');
    note.textContent = data.note;
    mood = data.mood;
    $('headline').hidden = !data.headline;
    if (data.headline) withFace($('headline'), data.headline, data.mood); else $('headline').textContent = '';
    $('chef-src').hidden = false;
    $('chef-src').textContent = data.source === 'ai' ? '✦ Gemini' : 'Quick check';
    $('chef-src').classList.toggle('gem', data.source === 'ai');
    $('chef-src').title = data.source === 'ai' ? 'Written just now by Google Gemini, from what is on your table' : 'Gemini did not answer in time, so a simple rule wrote this note';
  } catch {
    $('note').textContent = 'I could not be reached just now. The plate still shows your balance.';
  } finally {
    announce('ct:chef-answered', { mood });
    btn.textContent = 'Ask the chef';
    btn.disabled = !lines().length;
  }
}
$('ask').addEventListener('click', askChef);

/* ---------- Notes for the kitchen ---------- */

function updateNoteCount() {
  $('knote-count').textContent = `${kitchenNote.value.length} / 200`;
  updateAllergyHint();
}
function updateAllergyHint() {
  $('knote-allergy').hidden = !(mentionsAllergy(kitchenNote.value) || [...dishNotes.values()].some(mentionsAllergy));
}
kitchenNote.addEventListener('input', () => { updateNoteCount(); $('note-err').textContent = ''; saveDraft(); });
form.querySelector('.chips').addEventListener('click', e => {
  const chip = e.target.closest('[data-chip]');
  if (!chip) return;
  const text = chip.dataset.chip;
  if (!kitchenNote.value.includes(text.trim())) {
    const joined = (kitchenNote.value.trim() ? kitchenNote.value.trim() + ' ' : '') + text;
    kitchenNote.value = joined.slice(0, 200);
  }
  kitchenNote.focus();
  kitchenNote.setSelectionRange(kitchenNote.value.length, kitchenNote.value.length);
  updateNoteCount();
  saveDraft();
});

/* ---------- Form: Constraint Validation API with inline messages ---------- */

const MESSAGES = {
  table: { valueMissing: 'Enter your table number.', rangeUnderflow: 'Table numbers start at 1.', rangeOverflow: 'We only have tables 1 to 40.', default: 'Use a whole number, like 4.' },
  guests: { valueMissing: 'How many guests are at the table?', rangeUnderflow: 'At least 1 guest.', rangeOverflow: 'For more than 12 guests, please ask a server.', default: 'Use a whole number.' }
};

function messageFor(input) {
  const m = MESSAGES[input.name];
  for (const key of ['valueMissing', 'rangeUnderflow', 'rangeOverflow']) if (input.validity[key]) return m[key];
  return m.default;
}

function showFieldError(input, message) {
  const err = $(`${input.id}-err`);
  const text = message ?? (input.validity.valid ? '' : messageFor(input));
  err.textContent = text;
  if (text) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
  return !text;
}

function checkItems(message) {
  const text = message ?? (order.size ? '' : 'Add at least one dish.');
  $('items-err').textContent = text;
  return !text;
}

for (const input of [tableInput, guestsInput]) {
  input.addEventListener('blur', () => showFieldError(input));
  input.addEventListener('input', () => {
    if (triedToSend || input.hasAttribute('aria-invalid')) showFieldError(input);
    if (input === tableInput) updateTitle();
    if (input === guestsInput) { renderTable(); renderMenu(); }
    saveDraft();
  });
}

form.addEventListener('click', e => {
  const btn = e.target.closest('[data-guests]');
  if (!btn) return;
  guestsInput.value = Math.min(12, Math.max(1, guests() + Number(btn.dataset.guests)));
  showFieldError(guestsInput);
  renderTable();
  renderMenu();
  saveDraft();
});

function updateTitle() {
  const n = Math.round(Number(tableInput.value));
  $('table-title').textContent = tableInput.validity.valid && n ? `Table ${n}` : 'Your table';
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  triedToSend = true;
  const okTable = showFieldError(tableInput);
  const okGuests = showFieldError(guestsInput);
  const okItems = checkItems();
  if (!okTable) { tableInput.focus(); return; }
  if (!okGuests) { guestsInput.focus(); return; }
  if (!okItems) return;

  const send = $('send');
  send.disabled = true;
  send.textContent = 'Sending…';
  try {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table: Number(tableInput.value),
        guests: guests(),
        items: lines().map(l => ({ menuItem: l._id, qty: l.qty, note: l.note || undefined })),
        note: kitchenNote.value.trim() || undefined
      })
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 400 && data.fields) {
      // Show the server's (Mongoose's) messages next to the matching fields
      if (data.fields.table) showFieldError(tableInput, data.fields.table);
      if (data.fields.guests) showFieldError(guestsInput, data.fields.guests);
      if (data.fields.items) checkItems(data.fields.items);
      if (data.fields.note) $('note-err').textContent = data.fields.note;
      if (data.soldOut) loadMenu({ quiet: true });
      return;
    }
    if (!res.ok) throw new Error(data.error || `Server answered ${res.status}`);
    order.clear();
    dishNotes.clear();
    kitchenNote.value = '';
    updateNoteCount();
    askedFor = null;
    lastNote = null;
    triedToSend = false;
    $('note').classList.remove('stale');
    $('note').textContent = 'Pick a few dishes, then ask me how the table is shaping up: enough food, a good balance, a fair bill.';
    $('headline').hidden = true;
    $('chef-src').hidden = true;
    renderMenu();
    renderTable();
    $('sent').textContent = `Ticket #${data.ticketNo} sent at ${hhmm(new Date(data.createdAt))}. Follow it under “Your tickets”.`;
    trackTicket(data);
    saveDraft();
    loadPopular().then(renderMenu);
  } catch (err) {
    $('sent').textContent = `Not sent. ${err.message}`;
  } finally {
    send.disabled = false;
    send.textContent = 'Send to kitchen';
  }
});

/* ---------- Your tickets: the order's status, read back from the database ---------- */

const TICKETS_KEY = 'common-table-tickets';
const STEP = { new: 0, cooking: 1, ready: 2, served: 3 };
const MESSAGE = { new: 'The kitchen has your check.', cooking: 'On the stove now.', ready: 'Ready! It is on its way to you.', served: 'Served. Enjoy your meal.' };
let tickets = [];
try { tickets = JSON.parse(localStorage.getItem(TICKETS_KEY)) || []; } catch { tickets = []; }
const saveTickets = () => { try { localStorage.setItem(TICKETS_KEY, JSON.stringify(tickets.slice(-4))); } catch { /* ignore */ } };
let stopTicketPolling = null;

function trackTicket(order) {
  tickets = tickets.filter(t => t._id !== order._id).concat(order);
  saveTickets();
  renderTickets();
  startTicketPolling();
}

function renderTickets() {
  // Keep open tickets, and served ones from the last hour
  const recent = tickets.filter(t => t.status !== 'served' || Date.now() - new Date(t.updatedAt || t.createdAt) < 3600000);
  $('tickets').hidden = !recent.length;
  $('ticket-list').replaceChildren(...recent.slice().reverse().map(t => {
    const card = fromTemplate('track-tpl');
    card.dataset.status = t.status;
    card.querySelector('.tr-no').textContent = `#${t.ticketNo} · Table ${t.table}`;
    card.querySelector('.tr-time').textContent = `sent ${hhmm(new Date(t.createdAt))}`;
    card.querySelectorAll('.steps li').forEach((li, i) => {
      li.classList.toggle('done', i <= STEP[t.status]);
      if (i === STEP[t.status]) li.setAttribute('aria-current', 'step');
    });
    card.querySelector('.tr-msg').textContent = MESSAGE[t.status] || '';
    card.querySelector('.tr-items').textContent = (t.items || []).map(i => `${i.qty} × ${i.name}`).join(', ');
    return card;
  }));
}

async function pollTickets() {
  const open = tickets.filter(t => t.status !== 'served');
  if (!open.length) { stopTicketPolling?.(); stopTicketPolling = null; return; }
  await Promise.all(open.map(async t => {
    try {
      const res = await fetch(`/api/orders/${t._id}`);
      if (res.status === 404) { t.status = 'served'; return; }
      if (res.ok) Object.assign(t, await res.json());
    } catch { /* try again next time */ }
  }));
  saveTickets();
  renderTickets();
}

function startTicketPolling() {
  stopTicketPolling ||= every(8000, pollTickets);
}

/* ---------- Start ---------- */

// A QR code on each table can open /?table=4 so the number is filled in
const fromUrl = new URLSearchParams(location.search).get('table');
if (fromUrl) tableInput.value = fromUrl;
updateTitle();

function renderScene(ls, g) {
  // Chairs: one per guest, evenly around the table, each turned to face the middle
  $('chairs').replaceChildren(...Array.from({ length: g }, (_, i) => {
    const a = -90 + (360 / g) * i + (g % 2 ? 0 : 180 / g);
    const chair = document.createElement('span');
    chair.className = 'chair';
    chair.style.left = `${50 + 46 * Math.cos(a * Math.PI / 180)}%`;
    chair.style.top = `${50 + 46 * Math.sin(a * Math.PI / 180)}%`;
    chair.style.setProperty('--turn', `${a + 90}deg`);
    return chair;
  }));

  // Plates: each ordered dish sits on one of eight places around the middle plate
  const SLOTS = 8;
  const n = Math.min(ls.length, SLOTS);
  // Spread the plates evenly around the table, whatever their number
  const at = (el, i) => {
    const step = 360 / Math.max(n, 1);
    const a = (-90 + step * i + (n > 1 ? step / 2 : 0)) * Math.PI / 180;
    el.style.left = `${50 + 35 * Math.cos(a)}%`;
    el.style.top = `${50 + 35 * Math.sin(a)}%`;
  };
  const shown = ls.length > SLOTS ? ls.slice(0, SLOTS - 1) : ls;
  const plates = shown.map((l, i) => {
    const p = fromTemplate('tplate-tpl');
    at(p, i);
    drawMini(p.querySelector('.mini'), l.ratedAt ? l.rating : null);
    p.querySelector('.tq').textContent = l.qty > 1 ? `×${l.qty}` : '';
    p.querySelector('.tcard').textContent = l.name;
    if (l._id === lastAdded) p.classList.add('arrive');
    return p;
  });
  if (ls.length > SLOTS) {
    const more = fromTemplate('tplate-tpl');
    at(more, SLOTS - 1);
    more.classList.add('more');
    more.querySelector('.mini').remove();
    more.querySelector('.tq').textContent = `+${ls.length - SLOTS + 1}`;
    more.querySelector('.tcard').textContent = 'more on your check';
    plates.push(more);
  }
  $('tplates').replaceChildren(...plates);
  $('emptyhint').hidden = ls.length > 0;
  lastAdded = null;
}

// The bar at the bottom appears only while the table is out of sight
const bar = $('mbar');
let tableInView = true;
const updateBar = () => bar.classList.toggle('show', !tableInView && order.size > 0);
new IntersectionObserver(([entry]) => { tableInView = entry.isIntersecting; updateBar(); }, { threshold: 0.12 }).observe($('scene'));

const tick = () => { $('clock').textContent = hhmm(new Date()); };
tick();
setInterval(tick, 30000);

renderTable();
renderTickets();
if (tickets.some(t => t.status !== 'served')) { pollTickets(); startTicketPolling(); }
loadMenu();
// Check every 30 seconds (while the page is on screen) for dishes the kitchen has sold out, and what is popular
every(30000, () => loadMenu({ quiet: true }));
