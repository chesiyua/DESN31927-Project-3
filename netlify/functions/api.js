import express from 'express';
import serverless from 'serverless-http';
import { connect } from '../../server/db.js';
import MenuItem from '../../server/models/MenuItem.js';
import Order from '../../server/models/Order.js';
import AiLog from '../../server/models/AiLog.js';
import { askJson, notePrompt, validateNote, nudgePrompt, validateNudge, MODEL } from '../../server/ai.js';
import { summary, fullness, fallbackAdvice, missing, mentionsAllergy } from '../../public/js/balance.js';
import { fallbackNudge } from '../../public/rosa/rosa-lines.js';
import { summarizeLog, tallyLogs } from '../../public/js/ai-log.js';

const app = express();
app.use(express.json({ limit: '50kb' }));

const router = express.Router();

// Every route needs the database. API answers are never cached as-is: the browser revalidates
// with the ETag Express adds, so an unchanged menu comes back as a tiny "304 Not Modified".
router.use(async (req, res, next) => {
  res.set('Cache-Control', 'no-cache');
  try {
    await connect();
  } catch (err) {
    console.error(err);
    return res.status(503).json({ error: 'The kitchen\'s database is not reachable right now. Please try again in a moment.' });
  }
  next();
});

/* ---------- Small helpers shared by the routes ---------- */

const DAY = 24 * 60 * 60 * 1000;
const STATUSES = ['new', 'cooking', 'ready', 'served'];
const isId = id => /^[a-f0-9]{24}$/i.test(String(id));
const guestsFrom = v => Math.min(12, Math.max(1, Math.round(Number(v) || 1)));
const textFrom = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const openMenu = () => MenuItem.find({ available: true, 'rating.protein': { $ne: null } }).lean();

// A budget for live AI calls, shared by every visitor: past AI_PER_MINUTE calls in the last minute,
// the rules answer instead. It keeps one busy evening (or someone hammering the API) inside the free tier.
const LIVE_KINDS = ['note', 'nudge'];
const AI_PER_MINUTE = () => Number(process.env.AI_PER_MINUTE) || 12;
async function aiBudgetLeft() {
  const recent = await AiLog.countDocuments({ kind: { $in: LIVE_KINDS }, createdAt: { $gte: new Date(Date.now() - 60000) } });
  return recent < AI_PER_MINUTE();
}

// Ask Gemini, check the answer, and log both, or fall back to the rules (also logged).
// The log is awaited: a serverless function may be frozen as soon as it has answered.
async function liveAi({ kind, prompt, timeoutMs, validate, input, failInput, fallback }) {
  const started = Date.now();
  try {
    if (!(await aiBudgetLeft())) throw new Error(`Skipped: more than ${AI_PER_MINUTE()} AI calls in the last minute`);
    const reply = await askJson(prompt, { timeoutMs });
    const out = validate(reply);
    await AiLog.create({ kind, model: MODEL(), input, output: reply, rejected: out.rejected, ms: Date.now() - started }).catch(() => {});
    return { ...out, source: 'ai' };
  } catch (err) {
    await AiLog.create({ kind, model: MODEL(), input: failInput, ok: false, error: err.message, ms: Date.now() - started }).catch(() => {});
    return { ...fallback(), source: 'rules' };
  }
}

/* GET /api/menu: tonight's menu, straight from MongoDB (sold-out dishes included, marked available: false) */
router.get('/menu', async (req, res) => {
  res.json(await MenuItem.find().sort({ price: 1 }).lean());
});

/* PATCH /api/menu/:id: the kitchen marks a dish sold out, or back on */
router.patch('/menu/:id', async (req, res) => {
  if (typeof req.body?.available !== 'boolean') return res.status(400).json({ error: 'Send { "available": true } or { "available": false }.' });
  const item = await MenuItem.findByIdAndUpdate(req.params.id, { available: req.body.available }, { returnDocument: 'after', runValidators: true });
  if (!item) return res.status(404).json({ error: 'Dish not found.' });
  res.json(item);
});

/* GET /api/popular: the dishes ordered most in the last 24 hours, counted from saved orders */
function popularCounts(limit = 3) {
  return Order.aggregate([
    { $match: { createdAt: { $gte: new Date(Date.now() - DAY) } } },
    { $unwind: '$items' },
    { $group: { _id: '$items.menuItem', count: { $sum: '$items.qty' } } },
    { $sort: { count: -1 } },
    { $limit: limit }
  ]);
}

router.get('/popular', async (req, res) => {
  res.json((await popularCounts()).map(t => ({ menuItem: String(t._id), count: t.count })));
});

// Turn [{ menuItem, qty }] from the browser into full lines, using our own database for names and prices
// (at most 40 different dishes, at most 20 of each, notes cut to 80 characters)
async function linesFrom(items) {
  const wanted = (Array.isArray(items) ? items : []).slice(0, 40);
  const ids = wanted.map(i => i?.menuItem).filter(isId);
  const docs = await MenuItem.find({ _id: { $in: ids } }).lean();
  const byId = new Map(docs.map(d => [String(d._id), d]));
  return wanted
    .map(i => ({ doc: byId.get(String(i?.menuItem)), qty: Math.min(20, Math.round(Number(i?.qty))), note: textFrom(i?.note, 80) }))
    .filter(l => l.doc && l.qty > 0)
    .map(l => ({ _id: l.doc._id, name: l.doc.name, price: l.doc.price, course: l.doc.course, rating: l.doc.rating, available: l.doc.available, qty: l.qty, note: l.note }));
}

// Dishes ordered at least twice in the last 24 hours (the same rule as the "Popular tonight" tags)
const popularIds = async () => (await popularCounts()).filter(t => t.count >= 2).map(t => String(t._id));
// What the table is missing, in words for a prompt, e.g. "Something green (Hardly any vegetables on the table yet.)"
const gapsFor = (lines, guests) => missing(lines, guests).items.filter(g => !g.optional).map(g => `${g.title} (${g.detail})`);

/* POST /api/balance: the chef's note for the whole table, written on the sticky note.
   Code calculates the balance and what is missing; Gemini writes the note. It does not recommend dishes:
   that is Rosa's job. If Gemini is slow or wrong, the rule-based note is used so the diner always gets an answer. */
router.post('/balance', async (req, res) => {
  const guests = guestsFrom(req.body?.guests);
  const tableNote = textFrom(req.body?.note, 200);
  const lines = (await linesFrom(req.body?.items)).filter(l => l.rating?.protein != null);
  const balance = summary(lines, guests);
  const food = fullness(lines, guests);
  if (!lines.length) return res.json({ balance, food, ...fallbackAdvice([], guests, tableNote), source: 'rules' });
  const order = lines.map(l => `${l.qty} x ${l.name}`);
  res.json({ balance, food, ...await liveAi({
    kind: 'note',
    prompt: notePrompt({ guests, lines, balance, food, gaps: gapsFor(lines, guests), tableNote }),
    timeoutMs: 7000,
    validate: validateNote,
    input: { guests, balance, food, order },
    failInput: { guests, balance, order },
    fallback: () => fallbackAdvice(lines, guests, tableNote)
  }) });
});

/* POST /api/nudge: Chef Rosa comes over with one short line, on her own or because the guest tapped her.
   She is the one who recommends dishes (up to two). The browser decides when; the AI decides what to say. */
const TRIGGER_NAMES = ['welcome', 'idle', 'firstDish', 'curious', 'balanced', 'tap'];
router.post('/nudge', async (req, res) => {
  const trigger = TRIGGER_NAMES.includes(req.body?.trigger) ? req.body.trigger : 'tap';
  const guests = guestsFrom(req.body?.guests);
  const tableNote = textFrom(req.body?.note, 200);
  const [lines, menu, dish, popular] = await Promise.all([
    linesFrom(req.body?.items),
    openMenu(),
    isId(req.body?.dish) ? MenuItem.findById(req.body.dish).lean() : null,
    popularIds()
  ]);
  const ordered = new Set(lines.map(l => String(l._id)));
  const candidates = menu.filter(m => !ordered.has(String(m._id)));
  const order = lines.map(l => `${l.qty} x ${l.name}`);
  const answer = await liveAi({
    kind: 'nudge',
    prompt: nudgePrompt({ trigger, guests, lines, dish, gaps: gapsFor(lines, guests), popular: popular.map(id => menu.find(m => String(m._id) === id)?.name).filter(Boolean), tableNote, candidates }),
    timeoutMs: 6000,
    validate: reply => validateNudge(reply, candidates),
    input: { trigger, guests, order },
    failInput: { trigger, order },
    fallback: () => fallbackNudge(trigger, { lines, menu, dish, popular, guests })
  });
  delete answer.rejected;
  res.json(answer);
});

/* GET /api/ai-log: what Gemini has been doing (read from the ai_logs collection).
   The kitchen shows it, so anyone can see the AI at work and how often the rules had to step in. */
router.get('/ai-log', async (req, res) => {
  const since = new Date(Date.now() - DAY);
  const [day, recent, rated, dishes] = await Promise.all([
    AiLog.find({ createdAt: { $gte: since }, kind: { $in: LIVE_KINDS } }, 'kind ok ms').lean(),
    AiLog.find().sort({ createdAt: -1 }).limit(12).populate('menuItem', 'name').lean(),
    MenuItem.countDocuments({ ratedAt: { $ne: null } }),
    MenuItem.countDocuments()
  ]);
  res.json({ model: MODEL(), today: tallyLogs(day), rated, dishes, recent: recent.map(summarizeLog) });
});

/* POST /api/orders: a table sends its order to the kitchen */
router.post('/orders', async (req, res) => {
  const lines = await linesFrom(req.body?.items);
  const soldOut = lines.filter(l => l.available === false);
  if (soldOut.length) {
    return res.status(400).json({ error: 'Something just sold out.', fields: { items: `Sorry, ${soldOut.map(l => l.name).join(' and ')} just sold out. Please remove it and choose again.` }, soldOut: soldOut.map(l => String(l._id)) });
  }
  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : ''; // length is checked by the model, with its message
  const ticket = {
    table: req.body?.table,
    guests: req.body?.guests,
    items: lines.map(l => ({ menuItem: l._id, name: l.name, price: l.price, qty: l.qty, note: l.note || undefined })),
    total: lines.reduce((sum, l) => sum + l.price * l.qty, 0),
    note: note || undefined,
    allergyFlag: mentionsAllergy(note) || lines.some(l => mentionsAllergy(l.note))
  };
  // Ticket numbers count up. If two tables send at the same moment, the unique index refuses
  // the second copy of a number, and that table simply takes the next one.
  for (let attempt = 0; ; attempt++) {
    const last = await Order.findOne().sort({ ticketNo: -1 }).select('ticketNo').lean();
    try {
      const order = await Order.create({ ...ticket, ticketNo: (last?.ticketNo || 1000) + 1 });
      return res.status(201).json(order);
    } catch (err) {
      if (err.code !== 11000 || attempt >= 4) throw err;
    }
  }
});

/* GET /api/orders?status=new,cooking,ready: the kitchen's open tickets */
router.get('/orders', async (req, res) => {
  const statuses = String(req.query.status || 'new,cooking,ready').split(',').map(s => s.trim()).filter(s => STATUSES.includes(s));
  res.json(await Order.find({ status: { $in: statuses } }).sort({ createdAt: 1 }).lean());
});

/* GET /api/orders/:id: a table checks on its own ticket */
router.get('/orders/:id', async (req, res) => {
  const order = await Order.findById(req.params.id).lean();
  if (!order) return res.status(404).json({ error: 'Ticket not found.' });
  res.json(order);
});

/* PATCH /api/orders/:id: the kitchen moves a ticket along */
router.patch('/orders/:id', async (req, res) => {
  if (!STATUSES.includes(req.body?.status)) return res.status(400).json({ error: `Status must be one of: ${STATUSES.join(', ')}.` });
  const order = await Order.findByIdAndUpdate(
    req.params.id,
    { status: req.body?.status },
    { returnDocument: 'after', runValidators: true }
  );
  if (!order) return res.status(404).json({ error: 'Ticket not found.' });
  res.json(order);
});

// Netlify may hand the request over with either path, so mount on both
app.use('/api', router);
app.use('/.netlify/functions/api', router);

// Mongoose validation errors become { error, fields: { table: 'Enter your table number.' } }
// so the browser can show each message next to the right field.
app.use((err, req, res, next) => {
  if (err.name === 'ValidationError') {
    const fields = Object.fromEntries(Object.entries(err.errors).map(([path, e]) => [path.split('.')[0], e.message]));
    return res.status(400).json({ error: 'Please check the highlighted fields.', fields });
  }
  if (err.name === 'CastError') return res.status(400).json({ error: `Invalid value for ${err.path}.` });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong in the kitchen. Please try again.' });
});

export const handler = serverless(app);
