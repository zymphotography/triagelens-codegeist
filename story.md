## Inspiration
Every on-call engineer knows the moment: a new Jira issue lands and three questions decide the next hour. Who should take it? Has it happened before? How urgent is it, really? Jira's native triage manages fields. TriageLens manages the evidence chain behind the call.

## What it does
Open any Jira issue and TriageLens scores urgency (P1-P4), suggests the owner team, and ranks related issues by token overlap - each with the exact signals that produced it. It flags possible duplicates, suggests a precedent assignee from related resolved work, handles negated signals ("not urgent" does not page anyone), and says "insufficient context" instead of guessing when an issue is too thin to route. The same engine powers a Rovo agent and an MCP tool for Rovo Studio and external clients: ask "Triage PAY-123" in chat and get the same brief. It never changes the issue; a human decides.

Verified live on sample issues: PAY-1 scores P1, urgency 80/100, owner payments, with evidence critical [outage, down] +40, urgency marker [urgent] +20, priority highest +20, and related issue PAY-2 linked by shared terms checkout, payment, card, customers. AUTH-1 scores P1/65/auth. WEB-1, a minor typo, scores P4/0/frontend. GEN-1, titled only "Investigate", returns insufficient context and asks the reporter for impact and reproduction steps.

## How we built it
Atlassian Forge: UI Kit issue panel plus rovo:agent plus rovo:mcp exposing one read-only GET action. A deterministic scoring engine (word-boundary signal matching, negation window, weighted team matching with runner-up, ADF text extraction) covered by 23 unit tests. Jira REST via @forge/api; the panel runs asUser so it only sees what the viewer sees, while the Rovo action runs asApp and says so in its prompt. No external services, no data leaves Atlassian. Scopes: read:jira-work and read:chat:rovo.

## Challenges we ran into
The panel originally ran asApp, which widens the permission surface; we split panel (asUser) from action (asApp) and documented the trade-off in the agent prompt. Two production fixes came from live testing: the Forge runtime rejected our ESM backend, so we moved to CommonJS; related-issue search needed POST /search/jql before duplicates listed correctly. Rovo requires a paid or trial site, so the panel works fully standalone without it.

## Accomplishments that we're proud of
An evidence chain on every call: signal words with scores, team match with runner-up, related issues with shared terms, a possible-duplicate flag, precedent assignee, negated-signal handling, and an honest insufficient-context state - all verified live in production on the sample issues above.

## What we learned
Heuristic triage is only trusted when it shows its work. The differentiator is not algorithm complexity but the evidence chain and honest low confidence.

## What's next for TriageLens
Evidence from resolved similar issues (assignee history), Confluence runbook links, and one-click assign/link with human confirmation.
