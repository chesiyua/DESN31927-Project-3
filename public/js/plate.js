// Draws the plates: a small one for each dish, a large one for the whole table.
// Everything is built with DOM methods, never from HTML strings.
import { DIMS } from './balance.js';

const NS = 'http://www.w3.org/2000/svg';

function svgEl(name, attrs = {}, children = []) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

// A quarter of the plate: quarter i (0 top-right, then clockwise) with radius r around centre c
function quarter(c, i, r) {
  const a0 = (-90 + i * 90 + 4) * Math.PI / 180;
  const a1 = (-90 + (i + 1) * 90 - 4) * Math.PI / 180;
  const f = v => v.toFixed(1);
  return `M${c} ${c} L${f(c + r * Math.cos(a0))} ${f(c + r * Math.sin(a0))} A${r} ${r} 0 0 1 ${f(c + r * Math.cos(a1))} ${f(c + r * Math.sin(a1))} Z`;
}

export function drawMini(svg, rating) {
  svg.replaceChildren(
    svgEl('circle', { cx: 20, cy: 20, r: 19, fill: '#fff', stroke: '#d9d1c6', 'stroke-width': 1.5 }),
    svgEl('circle', { cx: 20, cy: 20, r: 15, fill: '#f8f5f0' })
  );
  if (!rating) return;
  DIMS.forEach((d, i) => {
    const v = Number(rating[d.key]) || 0;
    if (v) svg.append(svgEl('path', { d: quarter(20, i, [0, 9, 15][v]), fill: d.color }));
  });
}

// A dish with no photo: a real-looking plate, the food drawn with textures from the AI's reading.
// turn rotates the food so the dishes on a tray do not all look identical.
export function drawDishPlate(svg, rating, turn = 0) {
  const p = (id, size, extra, kids) => svgEl('pattern', { id, width: size, height: size, patternUnits: 'userSpaceOnUse', ...extra }, kids);
  const defs = svgEl('defs', {}, [
    svgEl('radialGradient', { id: 'dt-rim', cx: '42%', cy: '38%', r: '62%' }, [
      svgEl('stop', { offset: '0%', 'stop-color': '#ffffff' }),
      svgEl('stop', { offset: '82%', 'stop-color': '#f6f2ec' }),
      svgEl('stop', { offset: '100%', 'stop-color': '#e6dfd4' })
    ]),
    svgEl('radialGradient', { id: 'dt-well', cx: '50%', cy: '45%', r: '55%' }, [
      svgEl('stop', { offset: '0%', 'stop-color': '#fdfcf9' }),
      svgEl('stop', { offset: '100%', 'stop-color': '#efe9e0' })
    ]),
    p('dt-protein', 3.4, { patternTransform: 'rotate(35)' }, [svgEl('rect', { width: 3.4, height: 3.4, fill: '#a2402a' }), svgEl('rect', { width: 3.4, height: .8, fill: '#7e2f1e' })]),
    p('dt-vegetables', 4, {}, [svgEl('rect', { width: 4, height: 4, fill: '#3f8f3a' }), svgEl('circle', { cx: 1, cy: 1, r: .75, fill: '#6db35c' }), svgEl('circle', { cx: 3, cy: 2.9, r: .6, fill: '#5aa24b' })]),
    p('dt-carbs', 3, {}, [svgEl('rect', { width: 3, height: 3, fill: '#e0a521' }), svgEl('ellipse', { cx: 1, cy: 1, rx: .75, ry: .38, fill: '#f3cb62' }), svgEl('ellipse', { cx: 2.3, cy: 2.3, rx: .6, ry: .33, fill: '#c98f12' })]),
    p('dt-richness', 3.6, {}, [svgEl('rect', { width: 3.6, height: 3.6, fill: '#7a4b94' }), svgEl('circle', { cx: 1.8, cy: 1.8, r: .85, fill: 'none', stroke: '#a585bd', 'stroke-width': .4 })])
  ]);
  const food = svgEl('g', { transform: `rotate(${turn} 20 20)` });
  if (rating) DIMS.forEach((d, i) => {
    const v = Number(rating[d.key]) || 0;
    if (!v) return;
    const path = quarter(20, i, [0, 9.2, 14.2][v]);
    // a soft shadow under each portion, then the portion, then a little shine
    food.append(
      svgEl('path', { d: path, fill: 'rgba(60,30,10,.16)', transform: 'translate(.45 .7)' }),
      svgEl('path', { d: path, fill: `url(#dt-${d.key})` }),
      svgEl('path', { d: path, fill: 'none', stroke: 'rgba(255,255,255,.35)', 'stroke-width': .35 })
    );
  });
  svg.replaceChildren(
    defs,
    svgEl('circle', { cx: 20, cy: 20, r: 19.6, fill: 'url(#dt-rim)' }),
    svgEl('circle', { cx: 20, cy: 20, r: 16.4, fill: 'url(#dt-well)' }),
    svgEl('circle', { cx: 20, cy: 20, r: 16.4, fill: 'none', stroke: '#e4ddd2', 'stroke-width': .35 }),
    svgEl('path', { d: 'M8.5 9.5 A16 16 0 0 1 17 5.2', fill: 'none', stroke: '#fff', 'stroke-width': .9, 'stroke-linecap': 'round', opacity: .9 }),
    food
  );
}

// Food textures for the big plate: grill marks, peas, grains, cream swirls
function textures() {
  const p = (id, size, extra, kids) => svgEl('pattern', { id, width: size, height: size, patternUnits: 'userSpaceOnUse', ...extra }, kids);
  return svgEl('defs', {}, [
    p('tex-protein', 10, { patternTransform: 'rotate(35)' }, [svgEl('rect', { width: 10, height: 10, fill: '#a2402a' }), svgEl('rect', { width: 10, height: 2.4, fill: '#7e2f1e' })]),
    p('tex-vegetables', 12, {}, [svgEl('rect', { width: 12, height: 12, fill: '#3f8f3a' }), svgEl('circle', { cx: 3, cy: 3, r: 2.2, fill: '#6db35c' }), svgEl('circle', { cx: 9, cy: 8.5, r: 1.8, fill: '#5aa24b' })]),
    p('tex-carbs', 9, {}, [svgEl('rect', { width: 9, height: 9, fill: '#e0a521' }), svgEl('ellipse', { cx: 3, cy: 3, rx: 2.2, ry: 1.1, fill: '#f3cb62' }), svgEl('ellipse', { cx: 7, cy: 7, rx: 1.8, ry: 1, fill: '#c98f12' })]),
    p('tex-richness', 11, {}, [svgEl('rect', { width: 11, height: 11, fill: '#7a4b94' }), svgEl('circle', { cx: 5.5, cy: 5.5, r: 2.6, fill: 'none', stroke: '#a585bd', 'stroke-width': 1.2 })])
  ]);
}

// ratios: one number per dimension, 1 = a balanced share for this many guests
export function drawPlate(svg, ratios) {
  const W = 82;          // radius of the plate's well
  const MAX = 1.3;       // a quarter is full at 130% of a balanced share
  const kids = [
    textures(),
    svgEl('ellipse', { cx: 114, cy: 118, rx: 104, ry: 104, fill: 'rgba(60,8,0,.28)' }),
    svgEl('circle', { cx: 110, cy: 110, r: 104, fill: '#fff' }),
    svgEl('circle', { cx: 110, cy: 110, r: 90, fill: 'none', stroke: '#ece6de', 'stroke-width': 2 }),
    svgEl('circle', { cx: 110, cy: 110, r: 86, fill: '#fbf9f6' })
  ];
  DIMS.forEach((d, i) => {
    kids.push(svgEl('path', { d: quarter(110, i, W), fill: d.color, opacity: 0.09 }));
    const r = Math.min(MAX, ratios[i] || 0) / MAX * W;
    if (r > 3) kids.push(svgEl('path', { d: quarter(110, i, r), fill: `url(#tex-${d.key})` }));
  });
  kids.push(svgEl('circle', { cx: 110, cy: 110, r: (W / MAX).toFixed(1), fill: 'none', stroke: '#191614', 'stroke-width': 1.3, 'stroke-dasharray': '4 4', opacity: 0.55 }));
  svg.replaceChildren(...kids);
}

// Pen-drawn faces that match the hand-written style. Moods change with the table.
const pen = { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
const dot = (cx, cy) => svgEl('circle', { cx, cy, r: 1.25, fill: 'currentColor' });

function faceParts(mood, cx, cy) {
  const P = (d, extra = {}) => svgEl('path', { d, ...pen, ...extra });
  switch (mood) {
    case 'hungry':   // eyes up, mouth open
      return [dot(cx - 3.5, cy - 2.5), dot(cx + 3.5, cy - 2.5), svgEl('ellipse', { cx, cy: cy + 3.6, rx: 2, ry: 2.4, ...pen })];
    case 'happy':    // smiling eyes, big smile
      return [P(`M${cx - 5} ${cy - 1.8} q1.5 -2 3 0`), P(`M${cx + 2} ${cy - 1.8} q1.5 -2 3 0`), P(`M${cx - 4.2} ${cy + 2} q4.2 4.6 8.4 0`)];
    case 'full':     // puffed cheeks, small tight mouth
      return [dot(cx - 3.5, cy - 2.5), dot(cx + 3.5, cy - 2.5), svgEl('circle', { cx: cx - 5.6, cy: cy + 2.4, r: 1.9, ...pen }), svgEl('circle', { cx: cx + 5.6, cy: cy + 2.4, r: 1.9, ...pen }), P(`M${cx - 1.6} ${cy + 3.4} h3.2`)];
    case 'worried':  // raised brows, wobbly mouth
      return [P(`M${cx - 5} ${cy - 5} l3 -1`), P(`M${cx + 5} ${cy - 5} l-3 -1`), dot(cx - 3.5, cy - 2), dot(cx + 3.5, cy - 2), P(`M${cx - 3.5} ${cy + 4} q1.2 -1.6 2.4 0 t2.4 0 t2.4 0`)];
    case 'amazed':   // wide eyes, round mouth
      return [svgEl('circle', { cx: cx - 3.5, cy: cy - 2.2, r: 1.8, ...pen }), svgEl('circle', { cx: cx + 3.5, cy: cy - 2.2, r: 1.8, ...pen }), svgEl('circle', { cx, cy: cy + 3.8, r: 1.6, ...pen })];
    case 'thinking': // one brow up, sideways mouth
      return [P(`M${cx + 2} ${cy - 5.4} l3 -1.2`), dot(cx - 3.5, cy - 2), dot(cx + 3.5, cy - 2), P(`M${cx - 2.5} ${cy + 3.6} q2.5 1 5 -1`)];
    default:         // waiting
      return [dot(cx - 3.5, cy - 2), dot(cx + 3.5, cy - 2), P(`M${cx - 2.6} ${cy + 3.4} h5.2`)];
  }
}

export function drawFace(svg, mood) {
  svg.replaceChildren(svgEl('circle', { cx: 12, cy: 12, r: 10, ...pen }), ...faceParts(mood, 12, 12.5));
}
