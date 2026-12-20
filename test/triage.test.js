const { test } = require('node:test');
const assert = require('node:assert');
const { triage, tokens, adfText } = require('../src/triage.js');

test('outage payments P1 with signal evidence', () => {
  const r = triage({ key: 'PAY-1', summary: 'Payment outage, checkout down urgent', priority: 'Highest' });
  assert.equal(r.team, 'payments'); assert.equal(r.level, 'P1');
  assert.ok(r.signals.some(s => s.label === 'critical' && s.matched.includes('outage')));
  assert.ok(r.teamEvidence.matched.includes('payment'));
});
test('cosmetic low', () => {
  const r = triage({ summary: 'minor typo on page' });
  assert.ok(r.urgency < 15); assert.equal(r.team, 'frontend');
});
test('related overlap with shared tokens, status, assignee', () => {
  const r = triage({ summary: 'login token timeout' },
    [{ key: 'A-1', summary: 'login token expired', status: 'Done', assignee: 'Ada' },
     { key: 'B-2', summary: 'invoice refund' }]);
  assert.equal(r.related[0].key, 'A-1');
  assert.deepEqual(r.related[0].sharedTokens.sort(), ['login', 'token']);
  assert.equal(r.related[0].status, 'Done');
  assert.equal(r.suggestedAssignee, 'Ada');
});
test('empty issue is insufficient context, not a guess', () => {
  const r = triage({});
  assert.equal(r.urgency, 0); assert.equal(r.team, 'general');
  assert.equal(r.insufficientContext, true); assert.equal(r.confidence, 'low');
});
test('one-word issue is insufficient context', () => {
  assert.equal(triage({ key: 'GEN-1', summary: 'Investigate' }).insufficientContext, true);
});
test('tokens dedupe stopwords', () => {
  assert.deepEqual(tokens('the login login page'), ['login', 'page']);
});
test('download does not trigger down (word boundaries)', () => {
  const r = triage({ summary: 'Download button renders incorrectly on pricing page' });
  assert.ok(!r.signals.some(s => s.label === 'critical'));
  assert.equal(r.team, 'frontend');
});
test('ui/app substrings do not match build/happy', () => {
  const r = triage({ summary: 'Build guide makes team happy about rollout' });
  assert.equal(r.team, 'general');
});
test('negated signals are ignored and reported', () => {
  const r = triage({ summary: 'No outage, not urgent: checkout page spacing question' });
  assert.ok(!r.signals.some(s => s.label === 'critical'));
  assert.ok(r.negatedSignals.length >= 1);
  assert.ok(r.urgency < 35);
});
test('team by hit count, not first match', () => {
  const r = triage({ summary: 'Android iOS mobile push broken for payment receipt' });
  assert.equal(r.team, 'mobile');
  assert.equal(r.teamEvidence.runnerUp.team, 'payments');
});
test('ADF description extracts text only', () => {
  const adf = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Checkout payment fails' }] }] };
  assert.equal(adfText(adf), 'Checkout payment fails');
  const r = triage({ summary: 'Help', description: adf });
  assert.equal(r.team, 'payments');
  assert.ok(!JSON.stringify(r).includes('paragraph'));
});
test('possible duplicate flagged with evidence', () => {
  const r = triage({ key: 'PAY-9', summary: 'checkout payment card declined europe' },
    [{ key: 'PAY-2', summary: 'checkout payment card declined europe region', status: 'In Progress', assignee: 'Ben' }]);
  assert.equal(r.related[0].possibleDuplicate, true);
  assert.match(r.nextAction, /PAY-2/);
});
test('self excluded from related', () => {
  const r = triage({ key: 'PAY-1', summary: 'payment checkout outage' },
    [{ key: 'PAY-1', summary: 'payment checkout outage' }]);
  assert.equal(r.related.length, 0);
});
test('priority lowers urgency for lowest', () => {
  const base = triage({ summary: 'login page slow for some accounts' });
  const low = triage({ summary: 'login page slow for some accounts', priority: 'Lowest' });
  assert.ok(low.urgency < base.urgency);
});
test('auth high urgency sample', () => {
  const r = triage({ key: 'AUTH-1', summary: 'Login token timeout, users cannot login' });
  assert.equal(r.team, 'auth'); assert.ok(['P1', 'P2'].includes(r.level));
});
test('mobile sample', () => {
  const r = triage({ summary: 'Android app push notifications delayed' });
  assert.equal(r.team, 'mobile');
});
test('confidence high only with signals and clear team', () => {
  const r = triage({ summary: 'Payment outage checkout down urgent', priority: 'Highest' });
  assert.equal(r.confidence, 'high');
});
test('score clamped 0..100', () => {
  const r = triage({ summary: 'outage down cannot login data loss crash error urgent blocker', priority: 'Highest' });
  assert.ok(r.urgency <= 100);
});
test('curly apostrophe cannot-login still critical', () => {
  const r = triage({ summary: 'Users can’t login since deploy' });
  assert.ok(r.signals.some(s => s.label === 'critical'));
});
test('issue key PAY-500 is not an HTTP 500 signal', () => {
  const r = triage({ summary: 'Regression from PAY-500 fix, page spacing' });
  assert.ok(!r.signals.some(s => s.matched.includes('500')));
});
test('URGENT OUTAGE two words is not insufficient', () => {
  assert.equal(triage({ summary: 'URGENT OUTAGE' }).insufficientContext, false);
});
test('priority alone does not fake confidence', () => {
  const r = triage({ summary: 'Something happened yesterday afternoon maybe', priority: 'Highest' });
  assert.equal(r.insufficientContext, true);
});
test('ADF mention preserved', () => {
  const adf = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Escalated to ' }, { type: 'mention', attrs: { text: '@Ada' } }] }] };
  assert.equal(adfText(adf), 'Escalated to @Ada');
});
