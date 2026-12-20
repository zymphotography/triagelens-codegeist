import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Text, Heading, Stack, Lozenge, Link } from '@forge/react';
import { invoke } from '@forge/bridge';

const APPEARANCE = { P1: 'removed', P2: 'moved', P3: 'inprogress', P4: 'default' };

const App = () => {
  const [data, setData] = useState(null);
  useEffect(() => { invoke('getTriage').then(setData).catch(e => setData({ error: String(e) })); }, []);
  if (!data) return <Text>Triaging…</Text>;
  if (data.error) return <Text>TriageLens could not read this issue: {data.error}</Text>;
  const browse = key => `${(data.siteUrl || '').replace(/\/$/, '')}/browse/${key}`;
  return (
    <Stack space="space.100">
      <Heading as="h3">TriageLens <Lozenge appearance={APPEARANCE[data.level]}>{data.level}</Lozenge></Heading>
      {data.insufficientContext ? (
        <Text>⚠ Insufficient context — not enough detail to route this confidently. {data.nextAction}</Text>
      ) : (
        <Text>Urgency {data.urgency}/100 · Owner team: {data.team} · Confidence: {data.confidence}</Text>
      )}
      {data.signals?.length > 0 && (
        <Text>Evidence: {data.signals.map(s => `${s.label} [${s.matched.join(', ')}] ${s.points > 0 ? '+' : ''}${s.points}`).join(' · ')}</Text>
      )}
      {data.negatedSignals?.length > 0 && (
        <Text>Ignored (negated): {data.negatedSignals.map(s => s.matched.join(', ')).join('; ')}</Text>
      )}
      {data.teamEvidence?.matched?.length > 0 && (
        <Text>Team match: {data.teamEvidence.matched.join(', ')}
          {data.teamEvidence.runnerUp ? ` (runner-up ${data.teamEvidence.runnerUp.team}: ${data.teamEvidence.runnerUp.matched.join(', ')})` : ''}</Text>
      )}
      {data.suggestedAssignee && <Text>Handled similar issues before: {data.suggestedAssignee}</Text>}
      <Text>Next: {data.nextAction}</Text>
      {data.relatedSearchFailed && <Text>Related-issue search failed; showing verdict without precedent.</Text>}
      {data.related?.length > 0 ? (
        <Stack space="space.050">
          <Text>Related issues (shared terms = why):</Text>
          {data.related.map(r => (
            <Text key={r.key}>
              <Link href={browse(r.key)} openNewTab>{r.key}</Link>
              {` ${r.summary} — ${r.status || 'unknown status'}${r.assignee ? `, ${r.assignee}` : ', unassigned'} · shared: ${r.sharedTokens.join(', ')}${r.possibleDuplicate ? ' · ⚠ possible duplicate' : ''}`}
            </Text>
          ))}
        </Stack>
      ) : (!data.relatedSearchFailed && <Text>Related: none found</Text>)}
    </Stack>
  );
};
ForgeReconciler.render(<App />);
