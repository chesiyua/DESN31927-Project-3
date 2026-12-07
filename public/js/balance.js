// Shared balance rules. Pure functions with no DOM, so both the browser
// (public/js/diner.js) and the server (netlify/functions/api.js) import this file.
// The numbers are decided by code; the AI only writes words (the chef's note, Rosa's lines) and picks dishes.

export const COURSES = [
  { id: 'starter', name: 'Starters', one: 'Starter' },
  { id: 'main', name: 'Mains', one: 'Main' },
  { id: 'side', name: 'Sides', one: 'Side' },
  { id: 'dessert', name: 'Desserts', one: 'Dessert' }
];

// target = a balanced share per guest, in rating points (each dish scores 0, 1 or 2)
export const DIMS = [
  { key: 'protein', name: 'Protein', color: '#a2402a', target: 2, words: ['light', 'good', 'plenty'] },
  { key: 'vegetables', name: 'Vegetables', color: '#3f8f3a', target: 3, words: ['low', 'good', 'plenty'] },
  { key: 'carbs', name: 'Carbs', color: '#e0a521', target: 2, words: ['light', 'good', 'a lot'] },
  { key: 'richness', name: 'Richness', color: '#7a4b94', target: 2, cap: true, words: ['fine', 'fine', 'heavy'] }
];

// lines: [{ rating: {protein, vegetables, carbs, richness}, qty }]
export function totals(lines) {
  return DIMS.map(d => lines.reduce((sum, l) => sum + (Number(l.rating?.[d.key]) || 0) * l.qty, 0));
}

export function ratios(lines, guests) {
  const t = totals(lines);
  return DIMS.map((d, i) => t[i] / (d.target * Math.max(1, guests)));
}

// 0 = under, 1 = balanced, 2 = over
export function level(i, r) {
  if (DIMS[i].cap) return r > 1 ? 2 : 0;
  return r < 0.6 ? 0 : r <= 1.25 ? 1 : 2;
}

export const wordFor = (i, r) => DIMS[i].words[level(i, r)];

// true when this dimension deserves attention
export function flagged(i, r) {
  const l = level(i, r);
  if (DIMS[i].cap) return l === 2;
  if (DIMS[i].key === 'vegetables') return l === 0;
  return l !== 1;
}

export function summary(lines, guests) {
  const r = ratios(lines, guests);
  return Object.fromEntries(DIMS.map((d, i) => [d.key, wordFor(i, r[i])]));
}

// Words that mean the kitchen must take extra care with a note
const ALLERGY_WORDS = /\b(allerg\w*|anaphyla\w*|epipen|coeliac|celiac|nut|nuts|peanut\w*|gluten|lactose|dairy[- ]free|shellfish|sesame)\b/i;
export const mentionsAllergy = text => ALLERGY_WORDS.test(String(text || ''));
export const CELEBRATION_WORDS = /\b(birthday|anniversary|celebrat\w*|congrat\w*|engag\w*|graduat\w*)\b/i;

// How much one order of each course fills one person (a main = one full portion)
export const PORTION = { starter: 0.4, main: 1, side: 0.5, dessert: 0.35 };

// Is there enough food? lines: [{ course, qty, price }]
export function fullness(lines, guests) {
  const g = Math.max(1, guests);
  const portions = lines.reduce((s, l) => s + (PORTION[l.course] ?? 0.5) * l.qty, 0);
  const each = portions / g;
  const mains = lines.filter(l => l.course === 'main').reduce((s, l) => s + l.qty, 0);
  const total = lines.reduce((s, l) => s + (Number(l.price) || 0) * l.qty, 0);
  return {
    each: Math.round(each * 100) / 100,
    level: each < 0.8 ? 0 : each <= 1.5 ? 1 : 2,
    word: each < 0.8 ? 'still hungry' : each <= 1.5 ? 'just right' : 'plenty',
    mains,
    total,
    perGuest: Math.round(total / g * 100) / 100
  };
}

// Pick a phrase that stays the same for the same order (no flicker), but differs between orders
export function pick(options, seed) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return options[h % options.length];
}

// Rule-based chef's note, used when the AI is slow, unavailable or returns something invalid.
// Like the AI note, it only says how the table is doing and what is missing; recommending dishes is Rosa's job.
// It tries to sound like the AI chef: warm, a little cheeky, never a calculator.
// lines: [{ _id, name, qty, rating, course, price }]
export function fallbackAdvice(lines, guests, tableNote = '') {
  if (!lines.length) return { headline: 'Pull up a chair', note: 'Order a few dishes and I will tell you honestly how the table is shaping up.', mood: 'happy' };
  const g = Math.max(1, guests);
  const r = ratios(lines, g);
  const f = fullness(lines, g);
  const seed = lines.map(l => `${l.name}${l.qty}`).join('|') + g;
  const heavyIn = key => lines.filter(l => Number(l.rating?.[key]) === 2).map(l => l.name);
  const parts = [];

  // 1. Is there enough food?
  if (f.level === 0) {
    parts.push(f.mains === 0
      ? pick(['No mains yet, so officially this is a snack.', 'Lovely start, but nobody has ordered a main. Bold strategy.'], seed)
      : pick([`${f.mains} ${f.mains === 1 ? 'main' : 'mains'} for ${g} people? Someone is going to stare at their neighbour's plate.`, `Feeding ${g} on this would be a magic trick. One more dish and nobody fights over the last bite.`], seed));
  } else if (f.level === 2) {
    parts.push(pick([`This could feed ${g} plus anyone who walks past. Doggy bags are on the house.`, `Ambitious! I admire it. We have boxes for the leftovers.`], seed));
  } else {
    parts.push(pick([`That is a proper amount of food for ${g}.`, `Nobody leaves hungry with this, nobody needs rolling out either.`], seed));
  }

  // 2. How does it balance? (at most one remark, the most useful)
  const carbs = heavyIn('carbs');
  const rich = heavyIn('richness');
  if (r[1] < 0.6) parts.push(pick(['The vegetables did not get an invitation yet.', 'Nothing green on the table yet.'], seed));
  else if (r[2] > 1.25 && carbs.length) parts.push(`The carbs are throwing a party here, and ${carbs[0]} is the host.`);
  else if (r[3] > 1 && rich.length) parts.push(`${rich[0]} brings the butter; a fresh side would be a nice bodyguard.`);
  else if (r[0] < 0.6) parts.push('Protein is a little shy tonight.');

  // 3. A compliment, or a word on the bill
  const balanced = r[1] >= 0.6 && r[2] <= 1.25 && r[3] <= 1 && r[0] >= 0.6;
  if (balanced && f.level === 1) parts.push(pick(['Honestly, I would order this myself.', 'Chef approved. Do not change a thing.'], seed));
  else if (f.level > 0) parts.push(f.perGuest <= 30 ? `Around $${Math.round(f.perGuest)} a head, a very respectable night out.` : `About $${Math.round(f.perGuest)} each. Treating yourselves, and rightly so.`);

  // 4. Respond to the table's note
  const allergy = mentionsAllergy(tableNote) || lines.some(l => mentionsAllergy(l.note));
  const party = CELEBRATION_WORDS.test(tableNote);
  if (party) parts.unshift('A celebration! I will tell the kitchen to make it special.');
  if (allergy) parts.push('I have flagged your allergy note for the kitchen; please tell your server too.');

  const headline = party ? 'Happy celebrations!' : balanced && f.level === 1 ? pick(["Chef's kiss", 'Now that is a table'], seed)
    : f.level === 0 ? pick(['Room for more', 'Hungry table alert'], seed)
    : f.level === 2 ? 'Bring the doggy bags'
    : r[1] < 0.6 ? 'Where are the greens?' : 'Nearly perfect';

  const mood = party ? 'excited' : balanced && f.level === 1 ? 'proud' : f.level === 0 ? 'hungry' : f.level === 2 ? 'amazed' : r[1] < 0.6 ? 'worried' : 'gentle';
  return { headline, note: parts.join(' '), mood };
}

/* ---------- What the table is still missing ----------
   Worked out by code on every change (no AI), most important first.
   find: which dishes would fill the gap (see dishFills). */
export function missing(lines, guests) {
  const g = Math.max(1, guests);
  const rated = lines.filter(l => l.rating);
  const r = ratios(rated, g);
  const f = fullness(lines, g);
  const items = [];
  if (!lines.length) return { items, plenty: false, f };
  if (f.level === 0) {
    const detail = f.each < 0.5 ? 'Barely a snack each so far.' : 'Not quite a full plate each yet.';
    items.push(f.mains < g
      ? { key: 'food', title: `Mains for everyone (${f.mains} of ${g})`, detail, find: 'main', mood: 'hungry' }
      : { key: 'food', title: 'A little more food', detail, find: 'main', mood: 'hungry' });
  }
  if (rated.length && level(1, r[1]) === 0) items.push({ key: 'vegetables', title: 'Something green', detail: 'Hardly any vegetables on the table yet.', find: 'vegetables', mood: 'worried' });
  if (rated.length && level(0, r[0]) === 0) items.push({ key: 'protein', title: 'Some protein', detail: 'Meat, fish, eggs, beans or cheese.', find: 'protein', mood: 'curious' });
  if (rated.length && level(2, r[2]) === 0 && f.level < 2) items.push({ key: 'carbs', title: 'Something filling', detail: 'Rice, bread, pasta or potatoes.', find: 'carbs', mood: 'curious' });
  if (rated.length && level(3, r[3]) === 2) items.push({ key: 'light', title: 'Something lighter', detail: 'It is getting rich; a fresh dish would balance it.', find: 'light', mood: 'gentle' });
  if (!items.length && f.level < 2 && !lines.some(l => l.course === 'dessert')) {
    items.push({ key: 'dessert', title: 'Dessert?', detail: 'Only if there is room. No pressure.', find: 'dessert', mood: 'cheeky', optional: true });
  }
  return { items, plenty: f.level === 2, f };
}

// Does this dish fill a gap from missing()? Used by the menu filter and by Rosa's rule-based picks.
export function dishFills(item, find) {
  const r = item.rating || {};
  switch (find) {
    case 'main': return item.course === 'main';
    case 'dessert': return item.course === 'dessert';
    case 'light': return item.course !== 'dessert' && Number(r.richness) === 0;
    case 'vegetables': case 'protein': case 'carbs': return item.course !== 'dessert' && Number(r[find]) === 2;
    default: return false;
  }
}
