// TriageLens core: deterministic, explainable Jira triage.
// Every conclusion carries its evidence (matched signal words, team keyword
// hits, shared tokens with related issues). No LLM, no external calls, and
// when the issue text is too thin it says so instead of guessing.
const STOP = new Set(
  ('the a an and or to of in on for is are with when after before this that it as at by from ' +
   'we i you our my me not no be been has have had will would can could should please issue bug ' +
   'error errors problem problems user users using use used get gets getting').split(' ')
);

function tokens(s = '') {
  return [...new Set(String(s).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/)
    .filter(w => w.length > 2 && !STOP.has(w)))];
}

// Atlassian Document Format -> plain text (walk text nodes only, so JSON
// structure words like "content"/"paragraph" never pollute scoring).
function adfText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  const parts = [];
  const walk = n => {
    if (!n || typeof n !== 'object') return;
    if (n.type === 'text' && typeof n.text === 'string') parts.push(n.text);
    if (n.type === 'mention' && n.attrs?.text) parts.push(n.attrs.text);
    if ((n.type === 'inlineCard' || n.type === 'blockCard') && n.attrs?.url) parts.push(n.attrs.url);
    if (n.type === 'hardBreak') parts.push(' ');
    for (const c of n.content || []) walk(c);
  };
  walk(node);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordRe = phrase => new RegExp(`\\b${esc(phrase).replace(/ /g, '\\s+')}\\b`, 'g');
const NEGATORS = new Set(['no', 'not', 'never', 'without', 'isnt', "isn't", 'arent', 'non']);

// Find phrase hits, split into active vs negated ("no outage", "not urgent").
function hits(text, phrase) {
  const active = [], negated = [];
  for (const m of text.matchAll(wordRe(phrase))) {
    const before = text.slice(Math.max(0, m.index - 24), m.index).trim().split(/\s+/).slice(-3);
    (before.some(w => NEGATORS.has(w)) ? negated : active).push(m[0]);
  }
  return { active, negated };
}

const SIGNALS = [
  { label: 'critical', points: 40, phrases: ['outage', 'down', 'cannot login', "can't login", 'data loss', 'security breach', 'all users', 'production down', 'site down'] },
  { label: 'failure', points: 25, phrases: ['crash', 'crashes', 'error', 'fails', 'failing', 'failed', 'broken', 'timeout', 'exception', '500'] },
  { label: 'urgency marker', points: 20, phrases: ['urgent', 'asap', 'blocking', 'blocker', 'p1', 'sev1'] },
  { label: 'degradation', points: 12, phrases: ['slow', 'latency', 'delayed', 'delay', 'intermittent', 'degraded'] },
  { label: 'cosmetic', points: -15, phrases: ['typo', 'cosmetic', 'minor', 'alignment', 'spacing'] },
];

const TEAMS = [
  { team: 'payments', keys: ['payment', 'payments', 'billing', 'invoice', 'charge', 'refund', 'checkout', 'card', 'stripe'] },
  { team: 'auth', keys: ['login', 'password', 'sso', 'token', 'permission', 'permissions', 'access', 'oauth', 'session'] },
  { team: 'infra', keys: ['deploy', 'deployment', 'timeout', 'server', 'database', 'latency', 'crash', 'outage', 'kubernetes', 'api'] },
  { team: 'mobile', keys: ['android', 'ios', 'mobile', 'push', 'iphone', 'app store'] },
  { team: 'frontend', keys: ['button', 'page', 'layout', 'css', 'render', 'rendering', 'ui', 'modal', 'dropdown'] },
  { team: 'data', keys: ['report', 'reports', 'export', 'csv', 'analytics', 'dashboard', 'sync'] },
];

const PRIORITY_POINTS = { highest: 20, high: 10, medium: 0, low: -5, lowest: -10 };

function triage(issue = {}, related = []) {
  const summary = issue.summary || '';
  const description = typeof issue.description === 'string' ? issue.description : adfText(issue.description);
  // Normalize smart punctuation (real Jira text: can’t/isn’t) and strip issue
  // keys so PAY-500 never reads as an HTTP-500 failure signal. Cap length so a
  // huge description cannot bloat the panel or Rovo context.
  const text = `${summary} ${description}`.slice(0, 6000).toLowerCase()
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
    .replace(/\b[a-z][a-z0-9]+-\d+\b/g, ' ');

  let score = 0;
  const signals = [], negatedSignals = [];
  for (const s of SIGNALS) {
    const matched = [], negated = [];
    for (const p of s.phrases) {
      const h = hits(text, p);
      matched.push(...h.active); negated.push(...h.negated);
    }
    if (matched.length) { score += s.points; signals.push({ label: s.label, points: s.points, matched: [...new Set(matched)] }); }
    if (negated.length) negatedSignals.push({ label: s.label, matched: [...new Set(negated)] });
  }
  const prio = (issue.priority || '').toLowerCase();
  if (prio in PRIORITY_POINTS && PRIORITY_POINTS[prio] !== 0) {
    score += PRIORITY_POINTS[prio];
    signals.push({ label: `priority ${prio}`, points: PRIORITY_POINTS[prio], matched: [prio] });
  }
  score = Math.max(0, Math.min(100, score));
  const level = score >= 60 ? 'P1' : score >= 35 ? 'P2' : score >= 15 ? 'P3' : 'P4';

  // Team by keyword-hit count (not first match); ties keep rule order.
  const GENERIC = new Set(['api', 'access', 'server', 'page', 'ui', 'sync', 'token', 'card', 'session']);
  const teamScores = TEAMS.map((r, i) => {
    const matched = r.keys.filter(k => hits(text, k).active.length);
    const count = matched.reduce((n, k) => n + (GENERIC.has(k) ? 0.5 : 1), 0);
    return { team: r.team, matched, count, order: i };
  }).filter(t => t.count > 0).sort((a, b) => b.count - a.count || a.order - b.order);
  const top = teamScores[0], runnerUp = teamScores[1];
  const team = top ? top.team : 'general';

  const mine = new Set(tokens(text));
  const rel = related
    .filter(r => r && r.key && r.key !== issue.key)
    .map(r => {
      const shared = tokens(`${r.summary || ''} ${typeof r.description === 'string' ? r.description : adfText(r.description)}`)
        .filter(t => mine.has(t));
      return {
        key: r.key, summary: (r.summary || '').slice(0, 120), status: r.status || '', assignee: r.assignee || '',
        sharedTokens: shared, overlap: shared.length,
        possibleDuplicate: shared.length >= 4 && mine.size > 0 && shared.length / mine.size >= 0.6,
      };
    })
    .filter(r => r.overlap > 0)
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, 3);

  // Precedent: who handled similar issues before (from related assignees).
  const precedent = {};
  for (const r of rel) if (r.assignee) precedent[r.assignee] = (precedent[r.assignee] || 0) + r.overlap;
  const suggestedAssignee = Object.entries(precedent).sort((a, b) => b[1] - a[1])[0]?.[0] || '';

  const wordCount = tokens(text).length;
  const strongSignal = signals.some(s => s.label === 'critical' || s.label === 'urgency marker');
  const contentSignals = signals.filter(s => !s.label.startsWith('priority'));
  const insufficientContext = (wordCount < 3 && !strongSignal) || (contentSignals.length === 0 && !top);
  const confidence = insufficientContext ? 'low'
    : signals.length >= 2 && top && (!runnerUp || top.count > runnerUp.count) ? 'high' : 'medium';

  const reasons = signals.map(s => `${s.label}: ${s.matched.join(', ')} (${s.points > 0 ? '+' : ''}${s.points})`);
  const nextAction = insufficientContext
    ? 'Ask the reporter for impact, steps to reproduce, and affected users before routing.'
    : rel.some(r => r.possibleDuplicate)
      ? `Check ${rel.find(r => r.possibleDuplicate).key} first — likely duplicate; link instead of re-triaging.`
      : level === 'P1' ? `Page the ${team} on-call now and link the related issues below.`
      : level === 'P2' ? `Route to ${team} today${suggestedAssignee ? `; ${suggestedAssignee} handled similar issues` : ''}.`
      : `Queue for ${team} in normal order; no escalation signals found.`;

  return {
    key: issue.key || '', urgency: score, level, team,
    teamEvidence: top ? { matched: top.matched, runnerUp: runnerUp ? { team: runnerUp.team, matched: runnerUp.matched } : null } : { matched: [], runnerUp: null },
    signals, negatedSignals, reasons, related: rel, suggestedAssignee,
    insufficientContext, confidence, nextAction,
    summary: insufficientContext
      ? `${issue.key || 'Issue'} → insufficient context (${wordCount} meaningful words); not guessing a route.`
      : `${issue.key || 'Issue'} → ${team}${runnerUp && top && runnerUp.count === top.count ? ` (tied with ${runnerUp.team})` : ''}, ${level} urgency ${score}/100 (${reasons.join('; ') || 'no strong signals'}), confidence ${confidence}.`,
  };
}

module.exports = { tokens, adfText, triage };
