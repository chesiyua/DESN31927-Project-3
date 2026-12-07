// Chef Rosa's moods and faces. Shared by the browser and the server (the server only needs MOODS and moodOf).
import { pick } from '../js/balance.js';

/* ---------- Chef Rosa's faces ----------
   The AI (or the rules) picks a mood word; code turns it into a kaomoji.
   That keeps the faces friendly, consistent, and readable in every font. */
export const MOODS = ['happy', 'excited', 'proud', 'curious', 'cheeky', 'gentle', 'amazed', 'worried', 'hungry', 'love', 'cool', 'sorry', 'thinking', 'celebrate'];
const KAOMOJI = {
  happy: ['(◕‿◕)', '(＾▽＾)', '(´• ω •`)ﾉ', '(＾◡＾)', 'ヽ(・∀・)ﾉ'],
  excited: ['٩(◕‿◕)۶', 'ヽ(>∀<☆)ノ', '(ﾉ◕ヮ◕)ﾉ*:･ﾟ✧', '(☆▽☆)', '\\(★ω★)/'],
  proud: ['(￣▽￣)b', '(⌐■_■)', 'ヾ(＾∇＾)', '( ￣▽￣)ノ', '(•̀ᴗ•́)و'],
  curious: ['(・・?)', '(〃・ω・〃)?', '(°ー°〃)', '( ˙▿˙ )?', '(・ω・)?'],
  cheeky: ['(¬‿¬)', '(￣ー￣)', '( ˘ ³˘)♪', '(≖‿≖)', '(˵¬ᴗ¬˵)'],
  gentle: ['(｡•ᴗ•｡)', '(◡‿◡)', '(´｡• ᵕ •｡`)', '(˘ᵕ˘)', '(｡◕‿◕｡)'],
  amazed: ['Σ(°ロ°)', '(⊙_⊙)', '(ﾟοﾟ)', '(°o°)', '(ﾉﾟ0ﾟ)ﾉ'],
  worried: ['(・_・;)', '(´・ω・`)', '(；・∀・)', '(＞﹏＜)', '(・・;)'],
  hungry: ['(っ˘ω˘ς)', '(*´ч`*)', '( ˘▽˘)っ♨', '(๑´ڡ`๑)', '(ﾟ¬ﾟ)'],
  love: ['(♡˙︶˙♡)', '(´∀`)♡', '(｡♥‿♥｡)', '♡(˘▽˘>ԅ( ˘⌣˘)', '(◍•ᴗ•◍)♡'],
  cool: ['(⌐■_■)', '( •_•)>⌐■-■', '(￣ー￣)ｂ', '(˘▽˘)ｂ', 'ᕦ(ò_óˇ)ᕤ'],
  sorry: ['(´；ω；`)', '(シ_ _)シ', 'm(_ _)m', '(｡•́︿•̀｡)', '(っ˘̩╭╮˘̩)っ'],
  thinking: ['φ(．．)', '(￣～￣;)', '( ˘•ω•˘ )', '(´-ω-`)', '( ･ั﹏･ั)'],
  celebrate: ['\\(^o^)/', '٩(ˊᗜˋ*)و', '☆*:.｡.o(≧▽≦)o.｡.:*☆', 'ヽ(°〇°)ﾉ', '(ﾉ´ヮ`)ﾉ*: ･ﾟ']
};
export const moodOf = m => (MOODS.includes(m) ? m : 'happy');
export const kaomoji = (mood, seed = '') => pick(KAOMOJI[moodOf(mood)], String(seed));

// A line of text followed by its kaomoji. Screen readers skip the face: "left parenthesis, circle…" helps nobody.
export function withFace(el, text, mood) {
  const face = el.ownerDocument.createElement('span');
  face.className = 'kao';
  face.setAttribute('aria-hidden', 'true');
  face.textContent = kaomoji(mood, text);
  el.replaceChildren(el.ownerDocument.createTextNode(`${text} `), face);
}
