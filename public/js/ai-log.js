// Turns raw ai_logs documents into what the kitchen's "Gemini at work" panel shows.
// Shared by the server and the preview's sample API, so both describe the log the same way.

export const KIND_LABEL = { nudge: 'Rosa', note: "Chef's note", rate: 'Dish rating' };
const TRIGGER_LABEL = { welcome: 'greeting', idle: 'quiet table', firstDish: 'first dish', curious: 'reading a dish', balanced: 'balanced table', tap: 'tapped for picks' };
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const LEVEL = ['low', 'some', 'high'];

export function summarizeLog(log) {
  const out = log.output || {};
  let said = '';
  if (log.ok !== false) {
    if (log.kind === 'nudge') said = [out.line, ...(Array.isArray(out.suggest) ? out.suggest : out.suggest ? [out.suggest] : []).map(x => x?.id && `→ ${x.reason || 'a pick'}`)].filter(Boolean).join(' ');
    else if (log.kind === 'note') said = [out.headline, out.note].filter(Boolean).join(': ');
    else if (log.kind === 'rate' && out.rating) said = ['protein', 'vegetables', 'carbs', 'richness'].map(k => `${k} ${LEVEL[out.rating[k]] ?? '?'}`).join(' · ');
  }
  return {
    id: String(log._id),
    at: log.createdAt,
    kind: log.kind,
    label: KIND_LABEL[log.kind] || log.kind,
    detail: log.kind === 'nudge' ? (TRIGGER_LABEL[log.input?.trigger] || '')
      : log.kind === 'rate' ? (log.menuItem?.name || '') : (log.input?.order || []).join(', '),
    ok: log.ok !== false,
    ms: Math.round(log.ms || 0),
    model: log.model || '',
    said: clip(String(said), 180),
    rejected: (log.rejected || []).length,
    error: log.ok === false ? clip(String(log.error || 'No answer'), 120) : ''
  };
}

// Totals for the last 24 hours: how often Gemini answered, and how often the rules had to step in
export function tallyLogs(logs) {
  const t = { calls: logs.length, gemini: 0, rules: 0, avgMs: 0, byKind: {} };
  let ms = 0;
  for (const l of logs) {
    const ok = l.ok !== false;
    ok ? t.gemini++ : t.rules++;
    if (ok) ms += l.ms || 0;
    const k = (t.byKind[l.kind] ||= { gemini: 0, rules: 0 });
    ok ? k.gemini++ : k.rules++;
  }
  t.avgMs = t.gemini ? Math.round(ms / t.gemini) : 0;
  return t;
}
