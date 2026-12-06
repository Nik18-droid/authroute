// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEvidenceGate, buildPageIndex, excerptOnPage, normalizeForMatch } from '../src/server/evidenceGate.js';
import { applyRouteRules } from '../src/server/researchAgent.js';
import { READY_GUIDES } from '../src/server/readyGuides.js';
import type { IntegrationGuide } from '../src/shared/types.js';

const PAGE = 'https://developers.example.com/oauth';
const pageText = `# Create an app\nOpen the **Developer portal** and click Create app. Every public app must belong to a developer account.\n\n## Review\nListing in the marketplace requires a review by our partner team.`;

function guide(over: Partial<IntegrationGuide> = {}): IntegrationGuide {
  const ev = (excerpt: string, url = PAGE) => ({ sourceUrl: url, sourceTitle: 't', dateChecked: '2026-12-06', verificationMethod: 'documented' as const, excerpt });
  return {
    id: 'x-1', kind: 'live', providerName: 'Example', providerDomain: 'example.com', providerWebsite: 'https://example.com', summary: '', createdAt: '2026-12-06T00:00:00Z', updatedAt: '2026-12-06T00:00:00Z',
    recommendedRoute: 'register_own_app', routeLabel: '', immediateNextAction: 'Open the developer portal and click Create app.', immediateNextActionEvidence: ev('Open the Developer portal and click Create app.'),
    routeReasoning: '',
    composioStatus: { status: 'not_listed', directoryUrl: 'https://docs.composio.dev/toolkits/managed-auth', checkedAt: '', note: '' },
    socialLoginCheck: { thirdPartyOAuthVerified: true, onlyConsumerSocialLoginDetected: false, summary: 'Developers can create apps.', evidence: ev('Every public app must belong to a developer account.') },
    prerequisites: [{ text: 'A developer account.', actor: 'developer', required: true, evidence: ev('Every public app must belong to a developer account.') }],
    steps: [
      { stepNumber: 1, title: 'Create app', instruction: 'Click Create app in the portal.', actor: 'developer', completionSignal: 'x', verificationMethod: 'documented', evidence: ev('Open the Developer portal and click Create app.') },
      { stepNumber: 2, title: 'Wait for approval', instruction: 'Approval takes 5 business days.', actor: 'provider_reviewer', completionSignal: 'x', verificationMethod: 'documented', evidence: ev('Approval takes 5 business days.') },
      { stepNumber: 3, title: 'No excerpt', instruction: 'x', actor: 'developer', completionSignal: 'x', verificationMethod: 'documented', evidence: { ...ev(''), excerpt: undefined } },
      { stepNumber: 4, title: 'Wrong page', instruction: 'x', actor: 'developer', completionSignal: 'x', verificationMethod: 'documented', evidence: ev('Open the Developer portal and click Create app.', 'https://other.example.com/') },
    ],
    agentProbe: { status: 'not_applicable', observedFields: [], agentPreparedItems: [], stoppedReason: '', developerNextAction: '', checkedAt: '' },
    effortAndTimeline: { handsOnRange: '1 h', handsOnBasis: 'x', approvalWaitStatus: 'published_timeline', approvalWaitText: '5 days', approvalWaitBasis: 'x', approvalWaitEvidence: ev('Review completes within 5 days.') },
    blockers: [], missingFacts: [], sourceWarnings: [], sourcesChecked: [],
    ...over,
  };
}

test('excerpt matching: verbatim passes, paraphrase and fragments fail', () => {
  const n = normalizeForMatch(pageText);
  assert.ok(excerptOnPage('open the developer portal and click create app.', n));
  assert.ok(excerptOnPage('Open the Developer portal ... must belong to a developer account.', n));
  assert.equal(excerptOnPage('Every app must be owned by a developer account.', n), false);
  assert.equal(excerptOnPage('Create app', n), false);
});

test('gate removes unsupported evidence, marks steps unverified and lists what to check', async () => {
  const g = guide();
  const pages = buildPageIndex([{ urls: [PAGE], text: pageText }]);
  const report = await applyEvidenceGate(g, { pages, supportMode: 'human' });
  assert.equal(g.steps[0].verificationMethod, 'documented');
  assert.equal(g.steps[1].evidence, undefined, 'invented approval time must fail');
  assert.equal(g.steps[1].verificationMethod, 'unverified');
  assert.equal(g.steps[2].verificationMethod, 'unverified', 'missing excerpt fails');
  assert.equal(g.steps[3].verificationMethod, 'unverified', 'excerpt cited to a page that was not fetched fails');
  assert.equal(g.effortAndTimeline.approvalWaitStatus, 'timeline_unverified', 'unsupported timeline is downgraded');
  assert.ok(g.immediateNextActionEvidence, 'supported next action keeps its evidence');
  assert.ok(report.failures.length >= 4);
  assert.ok(g.missingFacts.some((m) => m.fact.includes('Wait for approval') && m.resolveUrl === PAGE));
});

test('route rules: managed auth unverified never becomes "register your own app"', () => {
  const g = guide({ composioStatus: { status: 'unverified', directoryUrl: 'https://docs.composio.dev/toolkits/managed-auth', checkedAt: '', note: '' } });
  applyRouteRules(g, buildPageIndex([]), undefined);
  assert.equal(g.recommendedRoute, 'unverified');
  assert.match(g.immediateNextAction, /managed OAuth directory/);
});

test('route rules: not listed + registration not verified -> unverified', () => {
  const g = guide();
  g.socialLoginCheck.thirdPartyOAuthVerified = false;
  applyRouteRules(g, buildPageIndex([]), undefined);
  assert.equal(g.recommendedRoute, 'unverified');
});

test('route rules: Composio managed listing -> composio_managed; missing toolkit page is reported', () => {
  const g = guide({ composioStatus: { status: 'managed_available', toolkitDocUrl: 'https://docs.composio.dev/toolkits/example', directoryUrl: '', checkedAt: '', note: '' } });
  applyRouteRules(g, buildPageIndex([]), undefined);
  assert.equal(g.recommendedRoute, 'composio_managed');
  assert.ok(g.missingFacts.some((m) => /could not be loaded/.test(m.fact)));
});

test('ready guides: every documented claim carries an excerpt; no paid/unsourced timeline', () => {
  for (const g of READY_GUIDES) {
    assert.equal(g.effortAndTimeline.approvalWaitStatus, 'timeline_unverified', g.id);
    for (const s of g.steps) if (s.evidence) assert.ok((s.evidence.excerpt || '').length >= 20, `${g.id} step ${s.stepNumber}`);
    assert.ok(g.immediateNextActionEvidence?.excerpt, `${g.id} next action`);
  }
});
