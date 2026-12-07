// Chef Rosa's look: a tomato in a chef's hat, drawn in SVG for each mood.
// Used by the pet (rosa.js), the chef's sticky note and the note inside a dish card.

const NS = 'http://www.w3.org/2000/svg';
function svgEl(name, attrs = {}, children = []) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

// Chef Rosa: a tomato in a chef's hat. viewBox 0 0 120 130.
// The eyes sit in .r-eyes (so CSS can make her blink) and .r-look (so script can make her look around).
const INK = '#1d1b18';
const TOMATO = '#d8432c';
const MOUTH = '#7a1a10';
const line = (d, w = 3) => svgEl('path', { d, fill: 'none', stroke: INK, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
const eye = (cx, cy, big = false) => [
  svgEl('ellipse', { cx, cy, rx: big ? 5.6 : 4.6, ry: big ? 7.4 : 6, fill: INK }),
  svgEl('circle', { cx: cx + 1.6, cy: cy - 2.6, r: big ? 2 : 1.6, fill: '#fff' })
];
const openEyes = (big = false, look = '') => svgEl('g', { class: 'r-eyes' }, [svgEl('g', { class: 'r-look', transform: look }, [...eye(47, 84, big), ...eye(73, 84, big)])]);

function tomatoFace(mood) {
  switch (mood) {
    case 'amazed':
      return [openEyes(true), svgEl('ellipse', { cx: 60, cy: 101, rx: 4.5, ry: 5.5, fill: MOUTH, stroke: INK, 'stroke-width': 2.5 })];
    case 'thinking':
      return [openEyes(false, 'translate(2 -2)'), line('M68 72 l10 -3'), line('M54 100 q6 2.5 12 -2')];
    case 'worried':
      return [openEyes(), line('M39 75 L51 71'), line('M81 75 L69 71'), line('M51 101 q2.2 -3 4.5 0 t4.5 0 t4.5 0')];
    case 'hungry':
      return [line('M42 86 q5 -8 10 0'), line('M68 86 q5 -8 10 0'),
        svgEl('path', { d: 'M51 95 Q60 107 69 95 Z', fill: MOUTH, stroke: INK, 'stroke-width': 2.5, 'stroke-linejoin': 'round' }),
        svgEl('ellipse', { cx: 60, cy: 100.5, rx: 3.6, ry: 2.4, fill: '#ff8a7a' })];
    case 'sleepy':
      return [line('M42 85 q5 4 10 0'), line('M68 85 q5 4 10 0'), svgEl('circle', { cx: 60, cy: 99, r: 2.6, fill: MOUTH, stroke: INK, 'stroke-width': 2 })];
    case 'drag':
      return [line('M42 79 l8 5 l-8 5'), line('M78 79 l-8 5 l8 5'), svgEl('ellipse', { cx: 60, cy: 100, rx: 6, ry: 4.6, fill: MOUTH, stroke: INK, 'stroke-width': 2.5 })];
    default: // happy, waiting, full
      return [openEyes(), line('M51 95 Q60 104 69 95')];
  }
}

export function drawChef(svg, mood = 'happy', { spoon = false } = {}) {
  svg.setAttribute('viewBox', '0 0 120 130');
  const pen3 = { stroke: INK, 'stroke-width': 3 };
  svg.replaceChildren(
    svgEl('ellipse', { cx: 46, cy: 121, rx: 10, ry: 6, fill: '#7a2416', ...pen3 }),
    svgEl('ellipse', { cx: 74, cy: 121, rx: 10, ry: 6, fill: '#7a2416', ...pen3 }),
    ...(spoon ? [svgEl('path', { d: 'M101 100 L113 64', stroke: '#b07a4a', 'stroke-width': 5, 'stroke-linecap': 'round' }),
      svgEl('ellipse', { cx: 115, cy: 57, rx: 5.5, ry: 8.5, fill: '#b07a4a', ...pen3, 'stroke-width': 2.5 })] : []),
    svgEl('ellipse', { cx: 15, cy: 98, rx: 9, ry: 8, fill: TOMATO, ...pen3, class: 'r-arm r-arm-l' }),
    svgEl('ellipse', { cx: 105, cy: 98, rx: 9, ry: 8, fill: TOMATO, ...pen3, class: 'r-arm r-arm-r' }),
    svgEl('ellipse', { cx: 60, cy: 84, rx: 46, ry: 40, fill: TOMATO, ...pen3 }),
    svgEl('ellipse', { cx: 38, cy: 62, rx: 10, ry: 5.5, fill: '#fff', opacity: .35, transform: 'rotate(-22 38 62)' }),
    svgEl('path', { d: 'M60 40 L49 31 L54 43 L40 42 L53 49 L60 55 L67 49 L80 42 L66 43 L71 31 Z', fill: '#3f8f3a', ...pen3, 'stroke-width': 2.5, 'stroke-linejoin': 'round' }),
    svgEl('g', { transform: 'rotate(-12 68 26)', class: 'r-hat' }, [
      svgEl('circle', { cx: 54, cy: 26, r: 12, fill: '#fff', ...pen3 }),
      svgEl('circle', { cx: 82, cy: 26, r: 12, fill: '#fff', ...pen3 }),
      svgEl('circle', { cx: 68, cy: 18, r: 16, fill: '#fff', ...pen3 }),
      svgEl('rect', { x: 52, y: 27, width: 32, height: 13, rx: 3, fill: '#fff', ...pen3 })
    ]),
    svgEl('ellipse', { cx: 37, cy: 96, rx: 8, ry: 5, fill: '#f6b3a4' }),
    svgEl('ellipse', { cx: 83, cy: 96, rx: 8, ry: 5, fill: '#f6b3a4' }),
    ...tomatoFace(mood)
  );
}
