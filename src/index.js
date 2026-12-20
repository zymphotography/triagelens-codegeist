const Resolver = require('@forge/resolver').default;
const api = require('@forge/api').default;
const { route } = require('@forge/api');
const { triage, tokens, adfText } = require('./triage.js');

const KEY_RE = /^[A-Z][A-Z0-9]+-\d+$/;
const FIELDS = 'summary,description,priority,status,assignee,updated';

// Panel runs as the viewing user (never surfaces issues they cannot see).
// The Rovo action has no viewing user in chat context, so it runs as the app;
// both stay inside the frozen read:jira-work scope.
const client = asUser => (asUser ? api.asUser() : api.asApp());

async function fetchIssue(key, asUser) {
  const res = await client(asUser).requestJira(route`/rest/api/3/issue/${key}?fields=${FIELDS}`);
  if (!res.ok) throw new Error(`Jira ${res.status} for ${key}`);
  const j = await res.json();
  return {
    key: j.key,
    summary: j.fields.summary || '',
    description: adfText(j.fields.description),
    priority: j.fields.priority?.name || '',
    status: j.fields.status?.name || '',
    assignee: j.fields.assignee?.displayName || '',
  };
}

async function relatedIssues(issue, asUser) {
  const terms = tokens(`${issue.summary} ${issue.description}`).slice(0, 6);
  if (!terms.length) return { related: [], searchFailed: false };
  // OR'd single terms (quoted multi-word text~ rarely co-occurs); terms are
  // alphanumeric-only from tokens(), so no JQL escaping holes.
  const clause = terms.map(t => `text ~ "${t}"`).join(' OR ');
  const jql = `(${clause}) AND key != "${issue.key}" ORDER BY updated DESC`;
  const res = await client(asUser).requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jql, maxResults: 10, fields: FIELDS.split(',') }),
  });
  if (!res.ok) return { related: [], searchFailed: true };
  const j = await res.json();
  return {
    searchFailed: false,
    related: (j.issues || []).map(i => ({
      key: i.key,
      summary: i.fields.summary || '',
      description: adfText(i.fields.description),
      status: i.fields.status?.name || '',
      assignee: i.fields.assignee?.displayName || '',
    })),
  };
}

async function run(key, asUser) {
  const issue = await fetchIssue(key, asUser);
  const { related, searchFailed } = await relatedIssues(issue, asUser);
  return { ...triage(issue, related), relatedSearchFailed: searchFailed };
}

async function triageIssue(payload) {
  const raw = payload?.inputs?.issueKey || payload?.issueKey || '';
  const key = String(raw).trim().toUpperCase();
  if (!KEY_RE.test(key)) {
    return { error: 'invalid_issue_key', hint: 'Pass a Jira issue key like PAY-123. Do not invent one; ask the user if none was given.' };
  }
  try { return await run(key, false); }
  catch (e) { return { error: 'jira_lookup_failed', hint: String(e.message || e) }; }
}

const resolver = new Resolver();
resolver.define('getTriage', async ({ context }) => {
  const key = context?.extension?.issue?.key;
  if (!key) return { error: 'no issue in context' };
  try {
    const result = await run(key, true);
    return { ...result, siteUrl: context?.siteUrl || '' };
  } catch (e) { return { error: String(e.message || e) }; }
});
const handler = resolver.getDefinitions();
module.exports = { handler, triageIssue };
