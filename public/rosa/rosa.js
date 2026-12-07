// Chef Rosa, the tomato desktop pet: a plug-in for the dining room.
//
// The page only has to (1) load rosa/rosa.css, (2) call createRosa() once with a few callbacks,
// and (3) announce what happens with events on document:
//   ct:menu-ready  ct:first-dish {id}  ct:balanced  ct:dish-open {id}  ct:dish-close
//   ct:chef-asking  ct:chef-answered {mood}   (the guest pressed "Ask the chef")
// Rosa builds her own markup and decides by herself whether to react.
// The browser decides WHEN she speaks (and keeps her polite); the server's Gemini decides WHAT she says (POST /api/nudge).
import { drawChef } from './rosa-draw.js';
import { withFace, kaomoji } from './rosa-faces.js';

const $ = id => document.getElementById(id);

// Her drawn face follows the same mood as her kaomoji
const FACE_FOR = { excited: 'amazed', amazed: 'amazed', celebrate: 'amazed', curious: 'thinking', thinking: 'thinking', worried: 'worried', sorry: 'worried', hungry: 'hungry' };

// Manners, so a proactive helper never turns into a pop-up
const GAP_EVENT = 20000;     // after something the guest did (first dish, balanced table, long read)
const GAP_IDLE = 40000;      // before she walks over to a quiet table
const IDLE_AFTER = 30000;    // how long "quiet" is
const CURIOUS_AFTER = 12000; // how long reading one dish counts as curious
const MAX_PER_VISIT = 8;
const MAX_IDLE = 3;
const HIDE_AFTER = 14000;    // the bubble tucks itself away unless you are reading it
const QUIET_KEY = 'common-table-rosa-quiet';
const COUNT_KEY = 'common-table-rosa-count';
const WELCOME_KEY = 'common-table-rosa-welcomed';
const POS_KEY = 'common-table-rosa-spot';
const WALK_MS = 900;          // matches the transition in rosa.css
const ASK_TIMEOUT = 9000;     // the server gives Gemini 6 s, then answers with the rules

const store = {
  get: (s, k) => { try { return s.getItem(k); } catch { return null; } },
  set: (s, k, v) => { try { s.setItem(k, v); } catch { /* private mode: forget it */ } }
};

const MARKUP = `
  <div class="rosa-bubble" id="rosa-bubble" hidden>
    <p class="rosa-who">Chef Rosa <span class="ai gem" id="rosa-src" hidden title="Written just now by Google Gemini">✦ Gemini</span></p>
    <p class="rosa-line" id="rosa-line" role="status" aria-live="polite"></p>
    <div class="rosa-sug" id="rosa-sug" hidden></div>
    <div class="rosa-acts">
      <button type="button" id="rosa-thanks">Thanks, Rosa</button>
      <button type="button" class="linkb" id="rosa-quiet">Let me browse in peace</button>
      <button type="button" class="linkb" id="rosa-move" aria-label="Move Rosa to the other side of the screen">Swap sides ⇄</button>
    </div>
  </div>
  <button type="button" class="rosa-btn" id="rosa-btn" aria-expanded="false" aria-controls="rosa-bubble" aria-describedby="rosa-hint">
    <svg id="rosa-face" viewBox="0 0 120 130" aria-hidden="true"></svg>
    <span class="rosa-zz" aria-hidden="true">z<i>z</i><i>z</i></span>
  </button>
  <span class="sr-only" id="rosa-hint">Drag Rosa to move her, or use the arrow keys.</span>`;

const DIALOG_NOTE = '<svg viewBox="0 0 120 130" aria-hidden="true"></svg><span></span><b class="ai gem" hidden title="Written just now by Google Gemini">✦ Gemini</b>';

// Rosa puts herself on the page (and a little note slot inside the dish card, if there is one)
function mount() {
  const aside = document.createElement('aside');
  aside.className = 'rosa';
  aside.id = 'rosa';
  aside.setAttribute('aria-label', 'Chef Rosa');
  aside.hidden = true;
  aside.innerHTML = MARKUP;
  document.body.append(aside);
  const ctl = $('dd-ctl');
  if (ctl && !$('dd-rosa')) {
    const note = document.createElement('p');
    note.className = 'dd-rosa';
    note.id = 'dd-rosa';
    note.setAttribute('role', 'status');
    note.hidden = true;
    note.innerHTML = DIALOG_NOTE;
    ctl.after(note);
  }
}

/**
 * state(): { guests, items: [{ menuItem, qty }], note }
 * add(id): put one of a dish on the table
 * canAdd(id): is the dish still on tonight's menu and not on the table yet
 */
export function createRosa({ state, add, canAdd }) {
  mount();
  const root = $('rosa');
  const btn = $('rosa-btn');
  const face = $('rosa-face');
  const bubble = $('rosa-bubble');
  const lineEl = $('rosa-line');
  const sugEl = $('rosa-sug');
  const srcEl = $('rosa-src');
  const dialogNote = $('dd-rosa');
  document.querySelectorAll('[data-rosa]').forEach(el => { el.hidden = false; }); // page hints that only make sense with her

  let quiet = store.get(localStorage, QUIET_KEY) === '1';
  let spoken = Number(store.get(sessionStorage, COUNT_KEY)) || 0;
  let lastSpoke = 0;
  let lastActive = Date.now();
  let idleArmed = true;      // she only walks over again after the guest has done something
  let idleTimes = 0;
  let busy = false;
  let hideTimer = null;
  let firstDishTimer = null;
  let curiousTimer = null;
  let watching = null;
  let addedForRosa = false;  // set while the guest adds the dish she suggested
  let writing = false;       // she is at the chef's note, writing it

  /* ----- Her face: a mood, eyes that follow you, sleepy when asked for quiet ----- */
  let look = '';
  const base = () => (quiet ? 'sleepy' : 'happy');
  const applyLook = () => face.querySelectorAll('.r-look').forEach(g => g.setAttribute('transform', look));
  let lastLook = '';
  const mood = m => { drawChef(face, m, { spoon: true }); applyLook(); };

  function paintQuiet() {
    root.classList.toggle('quiet', quiet);
    btn.setAttribute('aria-label', quiet ? 'Chef Rosa is napping. Talk to Rosa' : 'Talk to Chef Rosa');
    btn.title = quiet ? 'Rosa is napping. Tap to chat, drag to move her.' : 'Talk to Chef Rosa. Drag to move her.';
    if (bubble.hidden) mood(base());
  }

  /* ----- Where she stands: docked to the left or right edge, wherever the guest put her ----- */
  const bar = $('mbar');
  const W = () => btn.offsetWidth || 72;
  const H = () => btn.offsetHeight || 78;
  const TOP = 70;
  const bottomLimit = () => innerHeight - H() - (bar?.classList.contains('show') ? 86 : 12);
  const clampY = y => Math.max(TOP, Math.min(bottomLimit(), y));
  const clampX = x => Math.max(6, Math.min(innerWidth - W() - 6, x));
  const fraction = y => (clampY(y) - TOP) / Math.max(1, bottomLimit() - TOP);
  let home = { side: 'left', y: 1 };   // y: 0 = top of her range, 1 = bottom
  try {
    const saved = JSON.parse(localStorage.getItem(POS_KEY));
    if (saved && ['left', 'right'].includes(saved.side) && saved.y >= 0 && saved.y <= 1) home = saved;
  } catch { /* first visit: bottom left */ }
  const saveHome = () => store.set(localStorage, POS_KEY, JSON.stringify(home));
  const homeXY = () => ({ x: home.side === 'left' ? 12 : innerWidth - W() - 12, y: TOP + home.y * (bottomLimit() - TOP) });

  let pos = { x: 0, y: 0 };
  let away = false;          // visiting somewhere that is not her spot
  let walkTimer = null;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const walkTime = () => (reduced.matches ? 0 : WALK_MS);
  const pause = ms => new Promise(r => setTimeout(r, ms));

  function paintAt(x, y) {
    pos = { x, y };
    root.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    root.classList.toggle('right', x + W() / 2 > innerWidth / 2);
    root.classList.toggle('below', y < 300);
  }
  function moveTo(x, y, { walk = false } = {}) {
    paintAt(clampX(x), clampY(y));
    if (walk && !reduced.matches) {
      root.classList.add('walking');
      clearTimeout(walkTimer);
      walkTimer = setTimeout(() => root.classList.remove('walking'), WALK_MS);
    }
  }
  function goHome(opts) { away = false; const h = homeXY(); moveTo(h.x, h.y, opts); }
  function bounce(cls, ms) { root.classList.remove(cls); void root.offsetWidth; root.classList.add(cls); setTimeout(() => root.classList.remove(cls), ms); }

  // She walks in from the side of the screen where she lives
  root.hidden = false;
  mood(base());
  paintQuiet();
  root.classList.add('still');
  const start = homeXY();
  paintAt(home.side === 'left' ? -W() - 20 : innerWidth + 20, start.y);
  requestAnimationFrame(() => requestAnimationFrame(() => { root.classList.remove('still'); goHome({ walk: true }); }));

  addEventListener('resize', () => (away ? moveTo(pos.x, pos.y) : goHome()));
  if (bar) new MutationObserver(() => { if (!away && !root.classList.contains('dragging')) goHome({ walk: true }); }).observe(bar, { attributes: true, attributeFilter: ['class'] });

  // Her eyes follow the pointer (a little)
  let lookFrame = 0;
  addEventListener('pointermove', e => {
    if (lookFrame || root.classList.contains('dragging')) return;
    lookFrame = requestAnimationFrame(() => {
      lookFrame = 0;
      const dx = e.clientX - (pos.x + W() / 2);
      const dy = e.clientY - (pos.y + H() * 0.62);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 260);
      look = `translate(${(dx / d * 2.8 * k).toFixed(1)} ${(dy / d * 2.2 * k).toFixed(1)})`;
      if (look !== lastLook) { lastLook = look; applyLook(); }
    });
  }, { passive: true });

  // Before she speaks on her own, she may walk somewhere first
  async function visit(trigger) {
    if (trigger === 'firstDish') { bounce('hop', 650); return; }
    let target = null;
    if (trigger === 'balanced') {
      const r = $('scene')?.getBoundingClientRect();
      if (r && r.top < innerHeight - 180 && r.bottom > 180) target = { x: r.right - W() * 0.7, y: r.top + r.height * 0.6 };
      else { bounce('hop', 650); return; }
    } else if (trigger === 'idle') {
      const h = homeXY();
      target = { x: h.x + (home.side === 'left' ? 1 : -1) * Math.min(150, innerWidth * 0.15), y: h.y };
    }
    if (!target) return;
    away = true;
    moveTo(target.x, target.y, { walk: true });
    await pause(walkTime());
  }

  const typing = () => {
    const a = document.activeElement;
    return !!a && (a.matches('input, textarea, select') || a.isContentEditable);
  };
  const dialogOpen = () => !!document.querySelector('dialog[open]');
  const bubbleOpen = () => !bubble.hidden;

  // May she walk over right now, on her own?
  function mayInterrupt(gap) {
    return !quiet && !busy && !writing && !document.hidden && !bubbleOpen() && !typing()
      && spoken < MAX_PER_VISIT && Date.now() - lastSpoke >= gap;
  }

  async function ask(trigger, dish) {
    const s = state();
    const res = await fetch('/api/nudge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trigger, guests: s.guests, items: s.items, note: s.note, dish: dish || undefined }),
      signal: AbortSignal.timeout(ASK_TIMEOUT)
    });
    if (!res.ok) throw new Error(`Server answered ${res.status}`);
    return res.json();
  }

  /* ----- The bubble by the avatar ----- */

  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (root.matches(':hover') || root.contains(document.activeElement)) return scheduleHide();
      close();
    }, HIDE_AFTER);
  }

  function open() {
    bubble.hidden = false;
    root.classList.add('talking');
    btn.setAttribute('aria-expanded', 'true');
  }

  function close({ focusAvatar = false } = {}) {
    clearTimeout(hideTimer);
    const hadFocus = bubble.contains(document.activeElement);
    bubble.hidden = true;
    root.classList.remove('talking');
    btn.setAttribute('aria-expanded', 'false');
    mood(base());
    if (away) goHome({ walk: true });
    if (focusAvatar || hadFocus) btn.focus();
  }

  function show(data, trigger) {
    withFace(lineEl, data.line, data.mood);
    srcEl.hidden = data.source !== 'ai';
    // Rosa is the one who recommends: up to two dishes, each with its own "+ Add"
    const picks = (data.suggestions || []).filter(s => s && canAdd(s.menuItem)).slice(0, 2);
    sugEl.replaceChildren(...picks.map(s => {
      const row = document.createElement('div');
      row.className = 'rs';
      const text = document.createElement('span');
      text.append(Object.assign(document.createElement('b'), { textContent: s.name }), Object.assign(document.createElement('small'), { textContent: s.reason || 'Rosa\'s pick' }));
      const plus = Object.assign(document.createElement('button'), { type: 'button', textContent: '+ Add' });
      plus.setAttribute('aria-label', `Add ${s.name}`);
      plus.addEventListener('click', () => {
        addedForRosa = true;
        add(s.menuItem);
        addedForRosa = false;
        const done = Object.assign(document.createElement('small'), { className: 'rs-done', textContent: `${s.name} is on your table ♪ ` });
        done.append(Object.assign(document.createElement('span'), { className: 'kao', textContent: kaomoji('love', s.name) }));
        done.lastChild.setAttribute('aria-hidden', 'true');
        row.replaceChildren(done);
        (sugEl.querySelector('button') || btn).focus();
        scheduleHide();
      });
      row.append(text, plus);
      return row;
    }));
    sugEl.hidden = !sugEl.childElementCount;
    mood(FACE_FOR[data.mood] || (trigger === 'balanced' ? 'amazed' : 'happy'));
    open();
    scheduleHide();
  }

  /* ----- Inside the dish card: she leans over your shoulder ----- */

  function showInDialog(data) {
    if (!dialogNote) return;
    drawChef(dialogNote.querySelector('svg'), FACE_FOR[data.mood] || 'happy');
    withFace(dialogNote.querySelector('span'), data.line, data.mood);
    dialogNote.querySelector('.ai').hidden = data.source !== 'ai';
    dialogNote.hidden = false;
  }

  /* ----- Speaking ----- */

  async function speak(trigger, { dish = null, gap = GAP_EVENT, asked = false } = {}) {
    if (!asked && !mayInterrupt(gap)) return false;
    busy = true;
    if (asked) {
      lineEl.replaceChildren('Coming over ', Object.assign(document.createElement('span'), { className: 'kao', textContent: 'ε=ε=┌( >_<)┘' }));
      lineEl.lastChild.setAttribute('aria-hidden', 'true');
      sugEl.hidden = true;
      srcEl.hidden = true;
      mood('thinking');
      open();
    }
    try {
      const data = await ask(trigger, dish);
      if (!data?.line) throw new Error('No line');
      // The guest may have moved on while she was walking over
      if (trigger === 'curious') {
        if (watching !== dish || !dialogOpen()) return false;
        showInDialog(data);
      } else if (!asked && (typing() || dialogOpen())) {
        return false;
      } else {
        if (!asked) await visit(trigger);
        if (!asked && (typing() || dialogOpen() || root.classList.contains('dragging'))) { if (away) goHome({ walk: true }); return false; }
        show(data, trigger);
      }
      if (!asked) { spoken += 1; store.set(sessionStorage, COUNT_KEY, String(spoken)); }
      lastSpoke = Date.now();
      return true;
    } catch {
      if (asked) show({ line: 'Sorry, I got pulled into the kitchen for a second. Tap me again?', suggestions: [], mood: 'sorry' }, 'tap');
      return false;
    } finally {
      busy = false;
    }
  }

  /* ----- Things the diner page tells her about ----- */

  function welcome() {
    if (store.get(sessionStorage, WELCOME_KEY) || state().items.length) return;
    store.set(sessionStorage, WELCOME_KEY, '1');
    setTimeout(() => speak('welcome', { gap: 0 }), 5000);
  }

  function firstDish(id) {
    clearTimeout(firstDishTimer);
    if (addedForRosa) { addedForRosa = false; return; } // she already knows: she suggested it
    // Wait a moment (a guest clicking around fast is not looking for conversation),
    // and if she spoke only just now, wait until her usual gap has passed
    const wait = Math.max(2000, GAP_EVENT - (Date.now() - lastSpoke));
    firstDishTimer = setTimeout(() => { const n = state().items.length; if (n && n <= 2) speak('firstDish', { dish: id }); }, wait);
  }

  function balanced() { speak('balanced'); }

  function watchDish(id) {
    clearTimeout(curiousTimer);
    watching = id;
    if (dialogNote) dialogNote.hidden = true;
    if (!id) return;
    // The usual manners apply; the open dish card is the one place she may lean in
    curiousTimer = setTimeout(() => speak('curious', { dish: id }), Math.max(CURIOUS_AFTER, GAP_EVENT - (Date.now() - lastSpoke)));
  }

  /* ----- "Ask the chef": the note on the table is hers, so she walks over and writes it ----- */

  function goWrite() {
    if (root.classList.contains('dragging')) return;
    if (bubbleOpen()) close();
    writing = true;
    root.classList.add('writing');
    mood('thinking');
    const r = document.querySelector('.sticky-note')?.getBoundingClientRect();
    if (!r || r.bottom < 160 || r.top > innerHeight - 160) return; // the note is off screen: she scribbles where she is
    // Lean on the note's left side (wide screens), or stand on its top edge (phones), or its right side;
    // if none of those is on screen, she stays where she is
    const above = r.top - H() * 0.72;
    const side = clampY(r.top + r.height * 0.3);
    const spot = r.left - W() - 8 >= 0 ? { x: r.left - W() + 6, y: side }
      : above >= TOP ? { x: r.right - W() * 0.75, y: above }
      : r.right + W() + 8 <= innerWidth ? { x: r.right - 6, y: side }
      : null;
    if (!spot) return;
    away = true;
    moveTo(spot.x, spot.y, { walk: true });
  }

  function doneWriting(e) {
    if (!writing) return;
    writing = false;
    root.classList.remove('writing');
    mood(FACE_FOR[e.detail?.mood] || 'happy');
    bounce('hop', 650);
    lastSpoke = Date.now(); // she has just said her piece: no walk-over right after
    setTimeout(() => {
      if (writing || bubbleOpen() || root.classList.contains('dragging')) return;
      mood(base());
      if (away) goHome({ walk: true });
    }, 2600);
  }

  /* ----- A quiet table ----- */

  // Talking to Rosa herself (or closing her bubble) does not count as the guest being busy again
  const wake = e => { if (root.contains(e.target)) return; lastActive = Date.now(); idleArmed = true; };
  for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'input', 'touchstart']) {
    addEventListener(type, wake, { passive: true, capture: true });
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) lastActive = Date.now(); });
  setInterval(() => {
    if (document.hidden || !idleArmed || idleTimes >= MAX_IDLE || dialogOpen()) return;
    if (Date.now() - lastActive < IDLE_AFTER) return;
    if (!mayInterrupt(GAP_IDLE)) return;
    idleArmed = false;
    idleTimes += 1;
    speak('idle', { gap: GAP_IDLE });
  }, 3000);

  /* ----- The guest's own controls. Drag her anywhere; she settles on the nearest side ----- */
  let drag = null;
  let dragged = false;
  btn.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    dragged = false;
    drag = { px: e.clientX, py: e.clientY, x: pos.x, y: pos.y, id: e.pointerId };
    btn.setPointerCapture(e.pointerId);
  });
  btn.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.px;
    const dy = e.clientY - drag.py;
    if (!dragged) {
      if (Math.hypot(dx, dy) < 6) return;
      dragged = true;
      root.classList.add('dragging');
      if (bubbleOpen()) close();
      mood('drag');
    }
    paintAt(clampX(drag.x + dx), Math.max(6, Math.min(innerHeight - H() - 6, drag.y + dy)));
  });
  const drop = () => {
    if (!drag) return;
    drag = null;
    if (!dragged) return;
    root.classList.remove('dragging');
    home = { side: pos.x + W() / 2 < innerWidth / 2 ? 'left' : 'right', y: fraction(pos.y) };
    saveHome();
    goHome();
    bounce('land', 520);
    mood(base());
  };
  btn.addEventListener('pointerup', drop);
  btn.addEventListener('pointercancel', drop);

  // Without a mouse: arrow keys move her, and her bubble has a button to swap sides
  function moveHome(change) {
    home = { ...home, ...change };
    saveHome();
    goHome({ walk: true });
  }
  btn.addEventListener('keydown', e => {
    const step = { ArrowLeft: { side: 'left' }, ArrowRight: { side: 'right' }, ArrowUp: { y: Math.max(0, home.y - 0.2) }, ArrowDown: { y: Math.min(1, home.y + 0.2) } }[e.key];
    if (!step) return;
    e.preventDefault();
    moveHome(step);
  });
  $('rosa-move').addEventListener('click', () => { moveHome({ side: home.side === 'left' ? 'right' : 'left' }); scheduleHide(); });

  btn.addEventListener('click', () => {
    if (dragged) { dragged = false; return; } // that was a drag, not a tap
    if (bubbleOpen() && !busy) return close({ focusAvatar: true });
    if (quiet) { quiet = false; store.set(localStorage, QUIET_KEY, '0'); paintQuiet(); }
    if (!busy) speak('tap', { asked: true });
  });
  $('rosa-thanks').addEventListener('click', () => close({ focusAvatar: true }));
  $('rosa-quiet').addEventListener('click', () => {
    quiet = true;
    store.set(localStorage, QUIET_KEY, '1');
    paintQuiet();
    close({ focusAvatar: true });
  });
  root.addEventListener('keydown', e => { if (e.key === 'Escape' && bubbleOpen()) { e.stopPropagation(); close({ focusAvatar: true }); } });
  bubble.addEventListener('pointerenter', () => clearTimeout(hideTimer));
  bubble.addEventListener('pointerleave', () => { if (bubbleOpen()) scheduleHide(); });

  /* ----- Listening to the page ----- */
  document.addEventListener('ct:menu-ready', welcome);
  if (document.querySelector('.dish')) welcome(); // the menu arrived before she did
  document.addEventListener('ct:first-dish', e => firstDish(e.detail?.id));
  document.addEventListener('ct:balanced', balanced);
  document.addEventListener('ct:dish-open', e => watchDish(e.detail?.id));
  document.addEventListener('ct:dish-close', () => watchDish(null));
  document.addEventListener('ct:chef-asking', goWrite);
  document.addEventListener('ct:chef-answered', doneWriting);
}
