// Live acceptance tests against a deployed URL.
//   npm run acceptance -- https://your-app.vercel.app            (tests 1 and 2, prints the guide id)
//   npm run acceptance -- https://your-app.vercel.app --check ID  (test 3, after a redeploy)
// Excerpts are re-checked here against the live official pages, independently of the server.
import { safeFetchPage } from '../src/server/safeFetch.js';
import { buildPageIndex, excerptOnPage } from '../src/server/evidenceGate.js';
import type { EvidenceRef, IntegrationGuide } from '../src/shared/types.js';

const base = (process.argv[2] || '').replace(/\/$/, '');
const checkIdx = process.argv.indexOf('--check');
const checkId = checkIdx > 0 ? process.argv[checkIdx + 1] : '';
if (!/^https?:\/\//.test(base)) {
  console.error('Usage: npm run acceptance -- <base-url> [--check <guide-id>]');
  process.exit(2);
}

const results: Array<{ test: string; pass: boolean; detail: string }> = [];
const record = (test: string, pass: boolean, detail: string) => {
  results.push({ test, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${test}\n      ${detail.replace(/\n/g, '\n      ')}`);
};

async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(`${path} -> HTTP ${r.status}: ${j.error || ''}`);
  return j;
}

function allEvidence(g: IntegrationGuide): EvidenceRef[] {
  const out: EvidenceRef[] = [];
  const walk = (o: unknown) => {
    if (!o || typeof o !== 'object') return;
    const r = o as Record<string, unknown>;
    if (typeof r.sourceUrl === 'string' && 'verificationMethod' in r) return void out.push(r as unknown as EvidenceRef);
    for (const v of Object.values(r)) walk(v);
  };
  walk({ ...g, sourcesChecked: undefined, qaVerificationNotes: undefined });
  return out;
}

/** Independent re-check: every documented excerpt must be on its live page. */
async function excerptsHold(g: IntegrationGuide): Promise<{ ok: number; bad: string[] }> {
  const evs = allEvidence(g).filter((e) => e.verificationMethod !== 'tested');
  const urls = [...new Set(evs.map((e) => e.sourceUrl))];
  const pages = await Promise.all(urls.map(async (u) => ({ u, r: await safeFetchPage(u, {}) })));
  const idx = buildPageIndex(pages.map(({ u, r }) => ({ urls: [u, r.finalUrl], text: r.status === 'fetched' ? r.textContent : '' })));
  const bad: string[] = [];
  for (const e of evs) {
    const p = idx.get(e.sourceUrl);
    if (!p || !excerptOnPage(e.excerpt, p)) bad.push(`${e.sourceUrl} :: "${(e.excerpt || '').slice(0, 80)}"`);
  }
  return { ok: evs.length - bad.length, bad };
}

async function generateHubSpot(simulate?: string[]): Promise<IntegrationGuide> {
  const id = await post<{ status: string; candidate?: { name: string; domain: string; website: string } }>('/api/research/identify', { query: 'https://www.hubspot.com', bypassLibrary: true });
  if (id.status !== 'resolved' || !id.candidate) throw new Error(`identify returned ${id.status}`);
  const res = await post<{ guide: IntegrationGuide }>('/api/research/generate', {
    providerName: id.candidate.name,
    providerDomain: id.candidate.domain,
    providerWebsite: id.candidate.website,
    simulateUnavailablePatterns: simulate,
  });
  return res.guide;
}

async function main() {
  if (checkId) {
    // TEST 3: the saved guide opens in a fresh session (no cookies) after a redeploy.
    const r = await fetch(`${base}/api/guides/${checkId}`, { headers: { cookie: '' } });
    const j = (await r.json().catch(() => ({}))) as { guide?: IntegrationGuide };
    const page = await fetch(`${base}/g/${checkId}`);
    record(
      'Test 3: saved guide opens in a fresh session after redeploy',
      r.ok && j.guide?.id === checkId && page.ok,
      r.ok && j.guide ? `API 200, id ${j.guide.id}, created ${j.guide.createdAt}, next action: "${j.guide.immediateNextAction}". Page /g/${checkId}: HTTP ${page.status}.` : `API HTTP ${r.status}. Page HTTP ${page.status}.`
    );
    return;
  }

  // TEST 1: generate HubSpot live (library bypassed) and confirm the next action against its passage.
  try {
    const g = await generateHubSpot();
    const ne = g.immediateNextActionEvidence;
    const check = await excerptsHold(g);
    const nextOnPage = ne ? (await excerptsHold({ ...g, immediateNextActionEvidence: ne, steps: [], prerequisites: [], blockers: [], followUpQuestion: undefined, socialLoginCheck: { ...g.socialLoginCheck, evidence: undefined }, effortAndTimeline: { ...g.effortAndTimeline, approvalWaitEvidence: undefined } } as IntegrationGuide)).bad.length === 0 : false;
    record(
      'Test 1: HubSpot generated live; next action confirmed against its cited passage',
      g.kind === 'live' && g.composioStatus.status === 'managed_available' && Boolean(ne?.excerpt) && nextOnPage && check.bad.length === 0,
      `Guide ${g.id} (share: ${base}/g/${g.id})\nRoute: ${g.recommendedRoute} | Composio: ${g.composioStatus.status}\nNext action: "${g.immediateNextAction}"\nCited passage: "${ne?.excerpt ?? 'NONE'}"\n  from ${ne?.sourceUrl ?? '-'} (support checked by: ${ne?.supportCheckedBy ?? '-'})\nEvidence gate: ${g.evidenceGate?.claimsPassed}/${g.evidenceGate?.claimsChecked} passed (support check: ${g.evidenceGate?.supportCheck})\nIndependent live re-check: ${check.ok} excerpts found, ${check.bad.length} not found${check.bad.length ? '\n  ' + check.bad.join('\n  ') : ''}\nNow redeploy, then run: npm run acceptance -- ${base} --check ${g.id}`
    );
  } catch (e) {
    record('Test 1: HubSpot generated live; next action confirmed against its cited passage', false, String(e));
  }

  // TEST 2a: Composio's HubSpot toolkit page unavailable.
  try {
    const failed = 'docs.composio.dev/toolkits/hubspot';
    const g = await generateHubSpot([failed]);
    const citesFailed = allEvidence(g).some((e) => e.sourceUrl.includes(failed));
    const check = await excerptsHold(g);
    const reported = g.missingFacts.some((m) => /toolkit page could not be loaded/i.test(m.fact)) && g.sourceWarnings.some((w) => w.url.includes(failed));
    record(
      'Test 2a: Composio toolkit page unavailable -> no invented requirement',
      !citesFailed && reported && check.bad.length === 0 && g.recommendedRoute === 'composio_managed',
      `Route: ${g.recommendedRoute} (from the directory listing). Failure reported to developer: ${reported}. Evidence citing the failed page: ${citesFailed ? 'YES (bad)' : 'none'}.\nRemaining excerpts re-checked live: ${check.ok} found, ${check.bad.length} not found.\nSteps: ${g.steps.length} (${g.steps.filter((s) => s.verificationMethod === 'unverified').length} unverified).`
    );
  } catch (e) {
    record('Test 2a: Composio toolkit page unavailable -> no invented requirement', false, String(e));
  }

  // TEST 2b: Composio directory unavailable -> managed auth unknown, never "register your own app".
  try {
    const g = await generateHubSpot(['docs.composio.dev/toolkits/managed-auth']);
    const check = await excerptsHold(g);
    record(
      'Test 2b: Composio directory unavailable -> not turned into "register your own app"',
      g.composioStatus.status === 'unverified' && g.recommendedRoute !== 'register_own_app' && check.bad.length === 0,
      `Composio status: ${g.composioStatus.status}. Route: ${g.recommendedRoute} ("${g.routeLabel}").\nNext action: "${g.immediateNextAction}"\nRemaining excerpts re-checked live: ${check.ok} found, ${check.bad.length} not found.`
    );
  } catch (e) {
    record('Test 2b: Composio directory unavailable -> not turned into "register your own app"', false, String(e));
  }
}

main().then(() => {
  console.log(`\n${results.filter((r) => r.pass).length}/${results.length} passed`);
  process.exit(results.every((r) => r.pass) ? 0 : 1);
});
