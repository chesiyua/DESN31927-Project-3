// What Chef Rosa says, and recommends, when Gemini is unavailable. Shared by the server and the preview's sample API.
import { pick, missing, dishFills } from '../js/balance.js';

const REASON = { food: 'A proper main', vegetables: 'Something green', protein: 'Adds protein', carbs: 'Something filling', light: 'Light and fresh', dessert: 'To finish' };

// Up to `n` dishes that fill what the table is missing (or a good start when nothing is ordered yet)
export function picksFor(lines, guests, menu, popular = [], n = 2) {
  const ordered = new Set(lines.map(l => String(l._id)));
  const open = menu.filter(m => m.available !== false && m.rating && !ordered.has(String(m._id)));
  const take = (list, reason) => list.slice(0, n).map(m => ({ menuItem: String(m._id), name: m.name, reason }));
  // Lighter and cheaper first, so a pick never feels like an upsell
  const gentle = list => [...list].sort((a, b) => (a.rating.richness - b.rating.richness) || (a.price - b.price));
  if (!lines.length) {
    // Start with a main: what is popular tonight first, then the gentlest mains
    const fav = popular.map(id => open.find(m => String(m._id) === String(id))).filter(m => m && m.course === 'main');
    const rest = gentle(open.filter(m => m.course === 'main' && !fav.includes(m)));
    return [...take(fav, 'Popular tonight'), ...take(rest, 'A good start')].slice(0, n);
  }
  const { items, plenty } = missing(lines, guests);
  if (plenty) return [];
  const gap = items[0];
  return gap ? take(gentle(open.filter(m => dishFills(m, gap.find))), REASON[gap.key]) : [];
}

// Rosa's short line when she walks over on her own, or when the guest taps her.
// trigger: welcome | idle | firstDish | curious | balanced | tap
// Returns { line, mood, suggestions: [{ menuItem, name, reason }] }
export function fallbackNudge(trigger, { lines = [], menu = [], dish = null, popular = [], guests = 1 } = {}) {
  const seed = trigger + lines.map(l => l.name + l.qty).join('|') + (dish?.name || '');
  const ordered = new Set(lines.map(l => String(l._id)));
  const count = lines.reduce((s, l) => s + l.qty, 0);
  switch (trigger) {
    case 'welcome':
      return { line: 'Welcome in! I am Rosa. Tap me any time and I will tell you what to order.', suggestions: [], mood: 'happy' };
    case 'firstDish':
      return { line: pick([`${dish?.name || 'That'}, a strong opening move. What is everyone else having?`, `Good start! ${dish?.name || 'That one'} never comes back to the kitchen unfinished.`], seed), suggestions: [], mood: 'excited' };
    case 'curious': {
      // Talk about what the dish has most of, not what it lacks
      const top = dish?.rating ? Object.entries(dish.rating).filter(([k]) => dish.ratingWhy?.[k]).sort((a, b) => b[1] - a[1])[0] : null;
      const why = top ? dish.ratingWhy[top[0]] : '';
      const canAdd = dish && !ordered.has(String(dish._id)) && dish.available !== false;
      return { line: `Reading up on the ${dish?.name || 'dish'}? ${why ? `Short version: ${why}.` : 'It is one of my favourites.'} Want it on the table?`, suggestions: canAdd ? [{ menuItem: String(dish._id), name: dish.name, reason: 'The one you were reading about' }] : [], mood: 'curious' };
    }
    case 'balanced':
      return { line: pick(['Look at that table. Balanced, generous, and not a calculator in sight.', 'Now that is a meal. I would not change a thing.'], seed), suggestions: [], mood: 'proud' };
    case 'tap': {
      // Tapping Rosa means "what should we order?": she always answers with picks when there is a gap
      const picks = picksFor(lines, guests, menu, popular);
      if (!lines.length) return { line: pick(['Start here! These never come back to the kitchen unfinished.', 'If it were my table, I would begin with these.'], seed), suggestions: picks, mood: 'excited' };
      if (!picks.length) return { line: pick(['Honestly? Your table has everything it needs. I would not add a thing.', 'Nothing missing here. Send it to the kitchen when you are ready!'], seed), suggestions: [], mood: 'proud' };
      return { line: pick(['Here is what your table is missing. Either of these would do it.', 'I know just the thing. One of these would round it off.'], seed), suggestions: picks, mood: 'love' };
    }
    case 'idle':
    default: {
      if (count) return { line: pick([`No rush, but your ${count} ${count === 1 ? 'dish is' : 'dishes are'} getting lonely on the check. Send it to the kitchen when you are ready?`, 'Still deciding? Tap me and I will tell you what goes well with what you have.'], seed), suggestions: [], mood: 'gentle' };
      const picks = picksFor(lines, guests, menu, popular, 1);
      return { line: picks.length ? `Can't decide? The ${picks[0].name} is what I would cook for my own family.` : 'Can\'t decide? Tap me and I will help.', suggestions: picks, mood: 'cheeky' };
    }
  }
}
