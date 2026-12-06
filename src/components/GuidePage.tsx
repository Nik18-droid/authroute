import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ExternalLink,
  Link2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { IntegrationGuide, SourceRecord } from '../shared/types';
import {
  formatActorRole,
  formatShortDate,
  formatVerificationMethod,
  getRouteToneClasses,
  getSafeHref,
} from '../lib/safeUrl';
import { EvidenceLine } from './EvidenceLine';
import { readJson } from '../lib/readJson';

interface GuidePageProps {
  guideId: string;
  onNavigateHome: () => void;
  onShareReady: (shareUrl: string | undefined) => void;
  copiedShare: boolean;
  onCopyShare: () => void;
}

interface ReverifyResult {
  checkedAt: string;
  results: Array<{
    url: string;
    title: string;
    previousStatus: SourceRecord['status'];
    liveStatus: SourceRecord['status'];
    httpStatus?: number;
    redirectTarget?: string;
    errorReason?: string;
  }>;
}

export function GuidePage({
  guideId,
  onNavigateHome,
  onShareReady,
  copiedShare,
  onCopyShare,
}: GuidePageProps) {
  const [guide, setGuide] = useState<IntegrationGuide | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>('');

  const [verifying, setVerifying] = useState(false);
  const [verifyReport, setVerifyReport] = useState<ReverifyResult | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [simHostOnVerify, setSimHostOnVerify] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setVerifyReport(null);
    setVerifyError(null);

    fetch(`/api/guides/${encodeURIComponent(guideId)}`)
      .then(async (res) => {
        const data = await readJson(res);
        if (!res.ok) {
          throw new Error(data.error || 'Guide not found.');
        }
        return data.guide as IntegrationGuide;
      })
      .then((loaded) => {
        if (cancelled) return;
        setGuide(loaded);
        const urlParams = new URLSearchParams(window.location.search);
        const scenarioParam = urlParams.get('scenario');
        const validScenario = loaded.followUpQuestion?.options.find(
          (o) => o.id === scenarioParam
        );
        const initialId =
          validScenario?.id ||
          loaded.followUpQuestion?.defaultOptionId ||
          loaded.followUpQuestion?.options[0]?.id ||
          '';
        setSelectedScenarioId(initialId);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load guide.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [guideId]);

  // Keep shareable URL synced with selected scenario
  useEffect(() => {
    if (!guide) {
      onShareReady(undefined);
      return;
    }
    const base = `${window.location.origin}/g/${guide.id}`;
    const fullUrl = selectedScenarioId
      ? `${base}?scenario=${encodeURIComponent(selectedScenarioId)}`
      : base;
    onShareReady(fullUrl);
  }, [guide, selectedScenarioId, onShareReady]);

  const activeScenario = useMemo(() => {
    if (!guide?.followUpQuestion) return null;
    return (
      guide.followUpQuestion.options.find((o) => o.id === selectedScenarioId) ||
      guide.followUpQuestion.options[0] ||
      null
    );
  }, [guide, selectedScenarioId]);

  const handleSelectScenario = (optionId: string) => {
    setSelectedScenarioId(optionId);
    const nextUrl = `/g/${guideId}?scenario=${encodeURIComponent(optionId)}`;
    window.history.replaceState({}, '', nextUrl);
  };

  const handleReverifySources = async () => {
    if (!guide) return;
    setVerifying(true);
    setVerifyError(null);
    try {
      const patterns = simHostOnVerify
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch(
        `/api/guides/${encodeURIComponent(guide.id)}/verify-sources`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            simulateUnavailablePatterns: patterns.length ? patterns : undefined,
          }),
        }
      );
      const data = await readJson(res);
      if (!res.ok) {
        throw new Error(data.error || 'Could not re-verify sources.');
      }
      setVerifyReport(data as ReverifyResult);
    } catch (err) {
      setVerifyError(
        err instanceof Error ? err.message : 'Source verification failed.'
      );
    } finally {
      setVerifying(false);
    }
  };

  if (loading) {
    return (
      <main className="mx-auto max-w-6xl px-6 py-10 space-y-6">
        <div className="h-8 w-40 rounded bg-slate-200 animate-pulse" />
        <div className="h-56 rounded-xl border border-slate-200 bg-white p-8 animate-pulse" />
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="lg:col-span-8 h-96 rounded-xl border border-slate-200 bg-white animate-pulse" />
          <div className="lg:col-span-4 h-96 rounded-xl border border-slate-200 bg-white animate-pulse" />
        </div>
      </main>
    );
  }

  if (error || !guide) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-16">
        <div className="rounded-xl border border-slate-200 bg-white p-8">
          <h1 className="text-xl font-bold text-slate-900">Guide unavailable</h1>
          <p className="mt-2 text-sm text-slate-600">
            {error || 'This guide link could not be found.'}
          </p>
          <button
            type="button"
            onClick={onNavigateHome}
            className="mt-6 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Provider Research</span>
          </button>
        </div>
      </main>
    );
  }

  const effectiveRoute = activeScenario?.recommendedRoute || guide.recommendedRoute;
  const effectiveRouteLabel = activeScenario?.routeLabel || guide.routeLabel;
  const effectiveNextAction =
    activeScenario?.immediateNextAction || guide.immediateNextAction;
  const effectiveNextActionEvidence = activeScenario
    ? activeScenario.immediateNextActionEvidence
    : guide.immediateNextActionEvidence;
  const effectiveReasoning =
    activeScenario?.routeReasoning || guide.routeReasoning;

  const domain = guide.providerDomain.toLowerCase().replace(/^www\./, '');
  const displayName = domain === 'katlasanalysis.com' ? 'KAtlas Analysis' : guide.providerName;
  const oauthDocumented = Boolean(guide.socialLoginCheck.thirdPartyOAuthVerified && guide.socialLoginCheck.evidence && guide.socialLoginCheck.evidence.verificationMethod !== 'unverified');
  const listing = guide.composioStatus.status;
  const listingLabel = ({ managed_available: 'Listed · managed OAuth', bring_your_own: 'Listed · own OAuth app', not_listed: 'Not found in OAuth directory', unverified: 'Directory not verified' } as const)[listing];
  const noConfirmedRoute = listing === 'not_listed' && effectiveRoute === 'unverified';
  const researchHandoff = 'Ask the provider for official developer documentation or confirmation of available OAuth registration before starting setup.';
  const showFetchWarning = guide.sourceWarnings.some((w) => /^https?:/i.test(w.url));
  const approvalHelp = effectiveRoute !== 'unverified' ? ({
    'linear.app': {
      approval: 'If this paid workspace requires third-party app approval, request it during installation. A workspace admin reviews it on non-Enterprise paid plans; an Enterprise workspace owner reviews it on Enterprise.',
      approvalUrl: 'https://linear.app/docs/third-party-application-approvals',
      test: 'After connecting a test workspace, run Composio’s read-only Get teams action. Check that the expected test team appears.',
      testUrl: 'https://docs.composio.dev/toolkits/linear',
    },
    'slack.com': {
      approval: 'If app approval is turned on, request the app from the workspace’s approvers. This is separate from Slack Marketplace review.',
      approvalUrl: 'https://slack.com/help/articles/360024269514-Manage-app-requests-for-your-workspace',
      test: 'On a test connection, use Slack’s auth.test method. Check for ok: true and the expected workspace and identity. This checks identity, not channel or write permissions.',
      testUrl: 'https://docs.slack.dev/reference/methods/auth.test/',
    },
    'github.com': {
      approval: 'For OAuth apps, if the organization restricts access, request approval from an organization owner. If you chose a GitHub App instead, check who can install it and which repositories it can access.',
      approvalUrl: 'https://docs.github.com/en/organizations/managing-programmatic-access-to-your-organization/limiting-oauth-app-and-github-app-access-requests-and-installations',
      test: 'With a test connection, use Get a repository to read the expected test repository’s metadata. Check the returned owner and repository name. This does not verify write access.',
      testUrl: 'https://docs.composio.dev/toolkits/github',
    },
  } as Record<string, { approval: string; approvalUrl: string; test: string; testUrl: string }>)[domain] : undefined;

  const isManagedRoute = effectiveRoute === 'composio_managed';
  const selectedRouteDiffers = effectiveRoute !== guide.recommendedRoute;
  const separateBaseSteps = isManagedRoute || selectedRouteDiffers;
  const nextActionChecked = effectiveNextActionEvidence?.verificationMethod === 'documented' ||
    effectiveNextActionEvidence?.verificationMethod === 'tested';
  const routeTone = getRouteToneClasses(effectiveRoute);
  const actionSource = nextActionChecked && !noConfirmedRoute ? getSafeHref(effectiveNextActionEvidence?.sourceUrl) : undefined;
  const amberBadge = 'inline-flex w-fit rounded-full border border-amber-200 bg-[#FFFBEB] px-2.5 py-1 text-xs font-semibold text-[#78350F]';
  const showRegistrationBadge = effectiveRoute === 'unverified' && listing === 'not_listed';
  const difficulty = effectiveRoute === 'unverified' || !nextActionChecked
    ? { label: 'Unknown', reason: 'The setup path or first step is not verified.' }
    : isManagedRoute
      ? { label: 'Simpler setup', reason: 'No provider app to register on this route.' }
      : { label: 'More setup', reason: domain === 'snapchat.com' ? 'Requires your own OAuth app and a Snap Organization Admin.' : 'You handle the provider-side setup.' };
  const verifiedWait = !selectedRouteDiffers && guide.effortAndTimeline.approvalWaitStatus !== 'timeline_unverified' &&
    guide.effortAndTimeline.approvalWaitEvidence?.verificationMethod === 'documented' ? guide.effortAndTimeline.approvalWaitText : undefined;
  const overviewWait = isManagedRoute ? 'Workspace-dependent' : verifiedWait || 'Not verified';
  const isGitHubApp = guide.kind === 'ready' && domain === 'github.com' && activeScenario?.id === 'fine-grained-repo';
  const isManagedGitHub = guide.kind === 'ready' && domain === 'github.com' && isManagedRoute && nextActionChecked;
  const documentedSetupRange = !selectedRouteDiffers && !isManagedRoute && nextActionChecked && effectiveRoute !== 'unverified' &&
    /[0-9].*(min|hour)/i.test(guide.effortAndTimeline.handsOnRange) ? guide.effortAndTimeline.handsOnRange : undefined;
  const setupEstimate = isGitHubApp ? '30–45 min' : isManagedGitHub ? 'About 10 min' : documentedSetupRange;
  const setupEstimateBasis = isGitHubApp
    ? 'Assumes you can register the GitHub App, select repository permissions, and verify the callback. Excludes approval waits.'
    : isManagedGitHub
      ? 'Assumes Composio and a GitHub test account are ready. Covers creating a connection and checking a read-only action, not organization approval.'
      : setupEstimate
        ? guide.effortAndTimeline.handsOnBasis
        : 'No route-specific estimate is available. Confirm prerequisites and test-account access before budgeting.';
  const setupTime = setupEstimate ? `${setupEstimate} (estimate)` : 'Not independently timed';
  const hasConnectLinkEvidence = isManagedRoute && nextActionChecked && listing === 'managed_available';
  const connectLinkDocs = 'https://docs.composio.dev/docs/authentication#manually-triggering-authentication';
  const showConnectLinkPrep = hasConnectLinkEvidence && !/generate a composio connect link/i.test(effectiveNextAction);
  const probeAttempted = guide.agentProbe.status !== 'not_applicable' && Boolean(guide.agentProbe.entryPointUrl);
  const hasPrerequisites = isManagedRoute || (!separateBaseSteps && guide.prerequisites.length > 0) ||
    Boolean(activeScenario?.additionalPrerequisites?.length);
  const websiteHref = getSafeHref(guide.providerWebsite);
  const composioDirHref = getSafeHref(guide.composioStatus.directoryUrl);
  const composioToolkitHref = getSafeHref(guide.composioStatus.toolkitDocUrl);
  const probeUrlHref = getSafeHref(guide.agentProbe.entryPointUrl);

  const fetchedCount = guide.sourcesChecked.filter(
    (s) => s.status === 'fetched' || s.status === 'redirected_to_login'
  ).length;
  const failedCount = guide.sourcesChecked.filter(
    (s) => s.status === 'failed' || s.status === 'simulated_unavailable'
  ).length;

  const shareDisplayUrl = `${window.location.origin}/g/${guide.id}${
    selectedScenarioId ? `?scenario=${encodeURIComponent(selectedScenarioId)}` : ''
  }`;

  return (
    <main className="mx-auto max-w-6xl px-6 py-8 space-y-8">
      {/* Breadcrumb & Guide Meta Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Research</span>
          </button>
          <span aria-hidden="true">/</span>
          <span className="font-semibold text-slate-900">{displayName}</span>
          <span aria-hidden="true">·</span>
          <span>{guide.kind === 'ready' ? 'Ready Guide' : 'Live Researched Guide'}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            Checked {formatShortDate(guide.updatedAt)}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {fetchedCount} sources checked{failedCount > 0 ? `, ${failedCount} unavailable` : ''}
          </span>
        </div>

        <button
          type="button"
          onClick={onCopyShare}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 cursor-pointer"
        >
          {copiedShare ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              <span className="text-emerald-700">Share link copied</span>
            </>
          ) : (
            <>
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="font-mono truncate max-w-xs">{shareDisplayUrl}</span>
            </>
          )}
        </button>
      </div>

      {/* Source Unavailability Warning Banner (Acceptance Test 4) */}
      {guide.sourceWarnings.length > 0 && (
        <section
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50/70 p-6 space-y-3"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className="h-5 w-5 text-amber-800 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div>
              <h2 className="text-base font-bold text-amber-950">
                {showFetchWarning ? 'Some official pages could not be retrieved' : 'Official-source discovery was limited'}
              </h2>
              <p className="mt-1 text-sm text-amber-900">
                {showFetchWarning ? 'Guidance from reachable official pages is preserved below. Missing information is flagged.' : 'Fewer official pages may have been found. The guide does not fill in the gaps from memory.'}
              </p>
            </div>
          </div>
          <ul className="space-y-2 pl-8 text-xs text-amber-950">
            {guide.sourceWarnings.map((w, i) => (
              <li key={i} className="space-y-0.5">
                <div className="font-mono break-all font-semibold">{w.url}</div>
                <div>
                  <span className="font-semibold">Limit:</span> {w.reason} —{' '}
                  <span className="font-semibold">Impact:</span> {w.impact}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Top Decision Header: Recommended Route & Immediate Next Action */}
      <section className="rounded-xl border border-slate-200 bg-white p-8 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-baseline gap-3">
              <h1 className="text-3xl font-bold tracking-tight text-slate-900">
                {displayName}
              </h1>
              {websiteHref ? (
                <a
                  href={websiteHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-sm text-slate-500 hover:text-blue-700"
                >
                  <span>{guide.providerDomain}</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              ) : (
                <span className="font-mono text-sm text-slate-500">
                  {guide.providerDomain}
                </span>
              )}
            </div>
          </div>
        </div>

        <section aria-labelledby="integration-overview" className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50/60">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 sm:px-5">
            <h2 id="integration-overview" className="text-base font-bold text-slate-900">Integration overview</h2>
            {showRegistrationBadge && <span className={amberBadge}>Registration unverified</span>}
            {!showRegistrationBadge && activeScenario && <span className="text-xs font-medium text-slate-600">{activeScenario.label}</span>}
          </div>
          <dl className="grid gap-2 border-b border-slate-200 bg-white px-4 py-3 text-xs text-slate-700 sm:grid-cols-3 sm:px-5">
            <div><dt className="font-semibold text-slate-900">Difficulty</dt><dd><span className="font-semibold">{difficulty.label}.</span> {difficulty.reason}</dd></div>
            <div><dt className="font-semibold text-slate-900">Hands-on setup</dt><dd>{setupTime}</dd></div>
            <div><dt className="font-semibold text-slate-900">Approval wait</dt><dd>{overviewWait}</dd></div>
          </dl>
          <ol className="space-y-3 px-4 py-4 text-sm leading-relaxed text-slate-700 sm:px-5">
            <li><strong className="text-slate-900">1. Objective:</strong>{' '}Find a supported way to connect {displayName} to your AI product.</li>
            <li><strong className="text-slate-900">2. Route:</strong>{' '}
              {noConfirmedRoute ? 'No verified setup route yet.' : effectiveRouteLabel}{' '}
              <span className={`text-xs font-semibold ${routeTone.labelColor}`}>({listingLabel})</span>
            </li>
            <li className="rounded-lg border border-blue-200 border-l-4 border-l-blue-500 bg-blue-50 px-3 py-2.5 text-slate-900">
              <strong className="text-blue-950">3. First action:</strong>{' '}
              {noConfirmedRoute ? researchHandoff : effectiveNextAction}
              {actionSource && <a href={actionSource} target="_blank" rel="noopener noreferrer" aria-label="Official source for the first action (opens in a new tab)" className="mt-1 flex w-fit items-center gap-1 text-xs font-semibold text-blue-800 underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700">Official source <ExternalLink className="h-3 w-3" aria-hidden="true" /></a>}
              {showConnectLinkPrep && <p className="mt-1 text-xs text-slate-700">For your first test, <a className="font-semibold text-blue-800 underline" href={connectLinkDocs} target="_blank" rel="noopener noreferrer">generate a Connect Link for a test user</a>.</p>}
              {!nextActionChecked && !noConfirmedRoute && <span className={`mt-1 block ${amberBadge}`}>First action unverified</span>}
            </li>
            <li><strong className="text-slate-900">4. What to check:</strong>{' '}
              {noConfirmedRoute
                ? oauthDocumented ? 'OAuth is documented, but public registration and the first setup action are not verified.' : 'No public API or OAuth registration docs were confirmed on the pages checked. That does not mean access is unavailable.'
                : !nextActionChecked ? 'Confirm the first action in official developer docs or with provider support before acting.'
                : isManagedRoute ? 'Check whether the managed permissions fit and whether your workspace requires approval.'
                : 'Check the provider’s approval requirements and timeline before setting a launch date.'}
            </li>
            <li><strong className="text-slate-900">5. Expected result:</strong>{' '}
              {effectiveRoute === 'unverified' ? 'Confirm an official route before starting setup.' : 'In a test account, a documented read-only action returns the expected result.'}
              {effectiveRoute !== 'unverified' && <span className="block text-xs text-slate-600">Suggested test. Not run by AuthRoute.</span>}
            </li>
          </ol>
        </section>

        {(effectiveRoute === 'composio_managed' || effectiveRoute === 'register_own_app') && (
          <section aria-labelledby="auth-ownership" className="rounded-lg border border-slate-200 p-5 space-y-3">
            <h3 id="auth-ownership" className="text-sm font-bold text-slate-900">What Composio handles / What you still own</h3>
            <dl className="grid gap-4 text-sm leading-relaxed text-slate-700 sm:grid-cols-2">
              <div><dt className="font-semibold">Composio</dt><dd>{effectiveRoute === 'composio_managed' ? 'Registers and maintains the managed OAuth app, and stores and refreshes connected-account tokens.' : 'If you use your own OAuth app through Composio, Composio still stores and refreshes connected-account tokens.'}</dd></div>
              <div><dt className="font-semibold">Developer</dt><dd>{effectiveRoute === 'composio_managed' ? 'Check that the managed app’s permissions fit your use case. Test your intended action with a test account.' : 'Register and maintain your app, configure callback URLs and permissions, and handle any required provider review. Test your intended action.'}</dd></div>
            </dl>
            <a href="https://docs.composio.dev/docs/authentication/custom-app-vs-managed-app" target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-blue-700 underline underline-offset-2">Composio: managed vs. custom auth</a>
          </section>
        )}

        <section aria-labelledby="approval-first-test" className="rounded-lg border border-slate-200 p-5 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 id="approval-first-test" className="text-sm font-bold text-slate-900">Approval &amp; first test</h3>
            <span className="text-xs font-medium text-slate-600">{approvalHelp ? 'Suggested test · Not run by AuthRoute' : 'Provider-specific details unverified'}</span>
          </div>
          <dl className="grid gap-4 text-sm leading-relaxed text-slate-700 sm:grid-cols-2">
            <div>
              <dt className="font-semibold">Who may need to approve</dt>
              <dd>{approvalHelp ? approvalHelp.approval : 'No app-specific approval guidance is confirmed in this section. Check the provider’s policy and the target workspace’s settings.'}
                {approvalHelp && <a href={approvalHelp.approvalUrl} target="_blank" rel="noopener noreferrer" className="mt-1 block w-fit font-medium text-blue-700 underline underline-offset-2">Official approval guidance</a>}
              </dd>
            </div>
            <div>
              <dt className="font-semibold">How to know it worked</dt>
              <dd>{approvalHelp ? approvalHelp.test : 'No provider-specific test is confirmed here. Once the route and permissions are confirmed, choose a documented read-only action in a test account and check the result.'}
                {approvalHelp && <a href={approvalHelp.testUrl} target="_blank" rel="noopener noreferrer" className="mt-1 block w-fit font-medium text-blue-700 underline underline-offset-2">Official test reference</a>}
              </dd>
            </div>
          </dl>
        </section>

        <details className="rounded-lg border border-slate-200 px-4 py-3 text-sm text-slate-700">
          <summary className="cursor-pointer font-semibold text-slate-900">Route evidence and source quote</summary>
          <dl className="mt-3 grid gap-3 sm:grid-cols-3">
            <div><dt className="font-semibold">Composio listing</dt><dd>{listingLabel}</dd></div>
            <div><dt className="font-semibold">Provider OAuth</dt><dd>{oauthDocumented ? 'Documented in checked sources' : 'Not confirmed in checked sources'}</dd></div>
            <div><dt className="font-semibold">First setup action</dt><dd>{noConfirmedRoute ? 'Not verified · research handoff' : nextActionChecked ? 'Backed by a checked source' : 'Not verified'}</dd></div>
          </dl>
          {!noConfirmedRoute && <p className="mt-3">{effectiveReasoning}</p>}
          <EvidenceLine evidence={noConfirmedRoute ? undefined : effectiveNextActionEvidence} fallbackLabel={noConfirmedRoute ? 'Research handoff, not a verified setup step.' : 'No checked excerpt supports this action.'} />
          {guide.evidenceGate && <p className="mt-3 text-xs text-slate-600">{guide.evidenceGate.claimsPassed} of {guide.evidenceGate.claimsChecked} important claims passed across the full guide, including any alternate routes. Unsupported claims are flagged under Missing or Unverified Facts.</p>}
        </details>

        {/* Focused Interactive Follow-Up Question */}
        {guide.followUpQuestion && (
          <div className="pt-2 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Focused follow-up: {guide.followUpQuestion.question}
              </h3>
              <p className="mt-0.5 text-xs text-slate-600">
                {guide.followUpQuestion.context}
              </p>
            </div>
            <div
              role="radiogroup"
              aria-label={guide.followUpQuestion.question}
              className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3"
            >
              {guide.followUpQuestion.options.map((opt) => {
                const isSelected = activeScenario?.id === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => handleSelectScenario(opt.id)}
                    className={`text-left rounded-lg border p-4 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
                      isSelected
                        ? 'border-blue-700 bg-blue-50/50 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {opt.label}
                      </span>
                      {isSelected && (
                        <CheckCircle2
                          className="h-4 w-4 text-blue-700 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 3-Column Core Diagnostic Strip */}
        <div className="grid grid-cols-1 gap-6 pt-4 border-t border-slate-200 md:grid-cols-3">
          {/* 1. Composio Managed Auth Check */}
          <div className="space-y-1.5">
            <h3 className="text-xs font-semibold text-slate-500">
              Composio Managed Auth Directory
            </h3>
            <p
              className={`text-sm font-bold ${
                guide.composioStatus.status === 'managed_available'
                  ? 'text-emerald-700'
                  : guide.composioStatus.status === 'bring_your_own'
                    ? 'text-blue-700'
                    : 'text-amber-800'
              }`}
            >
              {guide.composioStatus.status === 'managed_available'
                ? `Managed OAuth available (${guide.composioStatus.toolkitSlug})`
                : guide.composioStatus.status === 'bring_your_own'
                  ? `Bring your own OAuth app (${guide.composioStatus.toolkitSlug})`
                  : guide.composioStatus.status === 'unverified'
                    ? 'Unverified (directory unreachable)'
                    : 'Not listed in Composio OAuth directory'}
            </p>
            <p className="text-xs leading-relaxed text-slate-600">
              {guide.composioStatus.note}
            </p>
            {guide.composioStatus.secondaryToolkits &&
              guide.composioStatus.secondaryToolkits.length > 0 && (
                <p className="text-xs text-slate-600">
                  Related:{' '}
                  {guide.composioStatus.secondaryToolkits.map((tk, idx) => {
                    const href = getSafeHref(tk.docUrl);
                    return (
                      <span key={tk.slug}>
                        {idx > 0 && ', '}
                        {href ? (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono text-blue-700 hover:underline"
                          >
                            {tk.slug}
                          </a>
                        ) : (
                          <span className="font-mono">{tk.slug}</span>
                        )}
                      </span>
                    );
                  })}
                </p>
              )}
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 pt-1">
              <span className="font-mono tabular-nums">
                Checked {formatShortDate(guide.composioStatus.checkedAt)}
              </span>
              {composioDirHref && (
                <>
                  <span aria-hidden="true">·</span>
                  <a
                    href={composioDirHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-700 hover:underline"
                  >
                    Directory
                  </a>
                </>
              )}
              {composioToolkitHref && (
                <>
                  <span aria-hidden="true">·</span>
                  <a
                    href={composioToolkitHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-700 hover:underline"
                  >
                    Toolkit docs
                  </a>
                </>
              )}
            </div>
          </div>

          {/* 2. Hands-on Setup vs External Approval Wait */}
          <div className="space-y-2 md:border-l md:border-slate-200 md:pl-6">
            <h3 className="text-xs font-semibold text-slate-500">
              Effort vs. External Approval Wait
            </h3>
            <div>
              <span className="text-xs font-semibold text-slate-700">
                Hands-on setup:{' '}
              </span>
              <span className="font-mono text-xs font-semibold tabular-nums text-slate-900">
                {setupTime}
              </span>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                {setupEstimateBasis}
              </p>
            </div>
            <div className="pt-1">
              <span className="text-xs font-semibold text-slate-700">
                {isManagedRoute ? 'Workspace approval:' : 'External approval wait:'}{' '}
              </span>
              <span className="text-xs font-semibold text-slate-900">
                {isManagedRoute ? 'Depends on the workspace' : verifiedWait || 'Not verified'}
              </span>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                {isManagedRoute ? 'No separate provider app review for using the managed credentials. Any workspace approval and its timing depend on the customer’s policy.' : verifiedWait ? guide.effortAndTimeline.approvalWaitBasis : 'No approval wait is confirmed for this route. Check provider review and any organization approval separately.'}
              </p>
              {verifiedWait && <EvidenceLine evidence={guide.effortAndTimeline.approvalWaitEvidence} />}
            </div>
          </div>

          {/* 3. Explicit Developer OAuth vs Social Login Check */}
          <div className="space-y-1.5 md:border-l md:border-slate-200 md:pl-6">
            <h3 className="text-xs font-semibold text-slate-500">
              Third-Party API OAuth Verification
            </h3>
            <div className="flex items-start gap-2">
              {oauthDocumented ? (
                <ShieldCheck
                  className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
              ) : (
                <ShieldAlert
                  className="h-4 w-4 text-amber-800 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
              )}
              <p
                className={`text-sm font-bold ${
                  oauthDocumented
                    ? 'text-emerald-700'
                    : 'text-amber-800'
                }`}
              >
                {oauthDocumented
                  ? 'Third-party API OAuth documented'
                  : guide.socialLoginCheck.onlyConsumerSocialLoginDetected
                    ? 'Consumer sign-in found; developer OAuth not confirmed'
                    : 'Third-party API OAuth not confirmed'}
              </p>
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              {oauthDocumented ? 'This evidence describes developer OAuth. It is not proof that a public registration workflow was verified.' : 'The checked pages did not confirm developer OAuth. Consumer sign-in or a reachable page alone is not proof.'}
            </p>
            <EvidenceLine evidence={guide.socialLoginCheck.evidence} />
          </div>
        </div>
      </section>

      {/* Main 2-Column Content Grid */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
        {/* Primary Column (8 cols) */}
        <div className="lg:col-span-8 space-y-8">
          {/* Prerequisites & Who Needs to Act */}
          {hasPrerequisites && <section className="rounded-xl border border-slate-200 bg-white p-7 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">
              01. Prerequisites &amp; Who Needs to Act
            </h2>
            <div className="divide-y divide-slate-100">
              {isManagedRoute && (
                <p className="pb-3 text-sm text-slate-700">Use a test account for the intended workspace. Confirm the managed permissions cover the action you need and check the workspace’s app approval policy. You do not need to register your own OAuth app for this route.</p>
              )}
              {!separateBaseSteps && guide.prerequisites.map((pre, idx) => (
                <div key={idx} className="py-3.5 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 mb-1">
                    <span className="font-semibold text-slate-900">
                      Owner: {formatActorRole(pre.actor)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{pre.required ? 'Required' : 'Conditional'}</span>
                  </div>
                  <p className="text-sm leading-relaxed text-slate-800">
                    {pre.text}
                  </p>
                  <EvidenceLine evidence={pre.evidence} fallbackLabel="No checked excerpt supports this. See missing facts for what to check." />
                </div>
              ))}

              {activeScenario?.additionalPrerequisites?.map((extra, idx) => (
                <div key={`extra-${idx}`} className="py-3.5 last:pb-0">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-blue-700 mb-1">
                    <span className="font-semibold">
                      Added by selected scenario
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-slate-800">
                    {extra}
                  </p>
                </div>
              ))}
            </div>
          </section>}

          {/* Ordered Setup Steps */}
          <section className="rounded-xl border border-slate-200 bg-white p-7 space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">
                02. Ordered Setup Steps
              </h2>
              <span className="text-xs text-slate-500">
                Documented vs. Tested (Observed) kept strictly separate
              </span>
            </div>

            {separateBaseSteps && (
              <ol className="list-decimal space-y-3 pl-5 text-sm text-slate-700" aria-label="Steps for the selected route">
                <li><span className="font-semibold text-slate-900">{isManagedRoute ? 'Start with managed auth.' : 'Start with the selected route.'}</span>{' '}{effectiveNextAction}
                  <EvidenceLine evidence={effectiveNextActionEvidence} fallbackLabel="First action unverified. Confirm it in official documentation before acting." />
                </li>
                {isManagedRoute && (
                  <>
                    <li><span className="font-semibold text-slate-900">Complete the connection in a test account.</span>{' '}If the workspace blocks installation, follow its approval process before continuing.</li>
                    <li><span className="font-semibold text-slate-900">Verify a read-only action.</span>{' '}{approvalHelp?.test || 'Choose a documented read-only action that matches your use case and confirm the result in the intended test account.'}{' '}AuthRoute has not run this test.</li>
                  </>
                )}
              </ol>
            )}
            {separateBaseSteps && guide.steps.length > 0 && (
              <details className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                <summary className="cursor-pointer font-medium">Reference: original setup research, may include another route</summary>
                <p className="mt-2 text-xs text-slate-600">These steps are not the checklist for the selected route. Only use instructions that match the route and provider policy you verified.</p>
                <ol className="mt-3 list-decimal space-y-3 pl-5">
                  {guide.steps.map((step) => (
                    <li key={step.stepNumber}>
                      <p className="font-medium text-slate-900">{step.title}</p><p>{step.instruction}</p>
                      <EvidenceLine evidence={step.evidence} fallbackLabel="Unverified reference." />
                    </li>
                  ))}
                </ol>
              </details>
            )}
            {!separateBaseSteps && (guide.steps.length === 0 ? (
              <p className="text-sm text-slate-600">
                No verified self-serve OAuth registration steps could be confirmed from official sources. See Missing Facts and Agent Handoff for next steps.
              </p>
            ) : (
              <ol className="divide-y divide-slate-200">
                {guide.steps.map((step) => {
                  const directHref = getSafeHref(step.directUrl);
                  return (
                    <li
                      key={step.stepNumber}
                      className="py-5 first:pt-0 last:pb-0 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="text-base font-bold text-slate-900">
                          <span className="font-mono tabular-nums text-slate-400 mr-2">
                            {String(step.stepNumber).padStart(2, '0')}.
                          </span>
                          {step.title}
                        </h3>
                        <div className="flex items-center gap-x-2 text-xs text-slate-500">
                          <span className="font-medium text-slate-700">
                            {formatActorRole(step.actor)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              step.verificationMethod === 'tested'
                                ? 'font-semibold text-emerald-700'
                                : step.verificationMethod === 'documented'
                                  ? 'text-slate-600'
                                  : 'font-medium text-amber-800'
                            }
                          >
                            {formatVerificationMethod(step.verificationMethod)}
                          </span>
                        </div>
                      </div>

                      <p className="text-sm leading-relaxed text-slate-700">
                        {step.instruction}
                      </p>

                      {directHref && (
                        <div>
                          <a
                            href={directHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-800 hover:underline"
                          >
                            <span>{step.directUrlLabel || directHref}</span>
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        </div>
                      )}

                      <div className="rounded-md bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                        <span className="font-semibold text-slate-900">
                          Done when:{' '}
                        </span>
                        {step.completionSignal}
                      </div>

                      <EvidenceLine evidence={step.evidence} fallbackLabel="No checked excerpt supports this. See missing facts for what to check." />
                    </li>
                  );
                })}
              </ol>
            ))}
          </section>

          {/* Likely Blockers & Next Practical Action */}
          <section className="rounded-xl border border-slate-200 bg-white p-7 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">
              03. Likely Blockers &amp; Next Practical Action
            </h2>
            {noConfirmedRoute || guide.blockers.length === 0 ? (
              <p className="text-sm text-slate-600">
                No specific blockers documented on fetched pages.
              </p>
            ) : (
              <div className="divide-y divide-slate-200">
                {guide.blockers.map((blocker, idx) => (
                  <div key={idx} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        {blocker.title}
                      </h3>
                      <span className="text-xs font-medium text-slate-500">
                        Owner: {formatActorRole(blocker.actor)}
                      </span>
                    </div>
                    <p className="text-sm leading-relaxed text-slate-600">
                      {blocker.description}
                    </p>
                    <p className="text-sm text-slate-900 pt-1">
                      <span className="font-semibold">Next practical action: </span>
                      {blocker.nextAction}
                    </p>
                    <EvidenceLine evidence={blocker.evidence} fallbackLabel="No checked excerpt supports this. See missing facts for what to check." />
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 04. Missing & Unverified Facts */}
          <section className="rounded-xl border border-slate-200 bg-white p-7 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">
              Missing or Unverified Facts
            </h2>
            {noConfirmedRoute ? (
              <p className="text-sm text-slate-600">{oauthDocumented ? 'The public app registration steps are still unverified.' : 'Public API and OAuth registration documentation was not confirmed.'} {researchHandoff}</p>
            ) : guide.missingFacts.length === 0 ? (
              <p className="text-sm text-slate-600">
                No additional gaps were recorded. This does not mean the integration was tested.
              </p>
            ) : (
              <details className="rounded-lg border border-amber-200 bg-amber-50/40 p-3">
                <summary className="cursor-pointer text-sm font-semibold text-amber-900">{guide.missingFacts.length} {guide.missingFacts.length === 1 ? 'fact' : 'facts'} unverified · show details</summary>
                <div className="mt-3 divide-y divide-slate-200">
                {guide.missingFacts.map((item, idx) => {
                  const resolveHref = getSafeHref(item.resolveUrl);
                  return (
                    <div key={idx} className="py-4 first:pt-0 last:pb-0 space-y-1">
                      <h3 className="text-sm font-bold text-amber-900">
                        {item.fact.replace(/^Unverified \([^)]*\):\s*/i, '')}
                      </h3>
                      <p className="text-xs leading-relaxed text-slate-600">
                        <span className="font-semibold text-slate-700">
                          Why it matters:{' '}
                        </span>
                        {item.whyItMatters}
                      </p>
                      <p className="text-xs leading-relaxed text-slate-700">
                        <span className="font-semibold text-slate-900">
                          Where to resolve:{' '}
                        </span>
                        {item.whereToResolve}
                      </p>
                      {resolveHref && (
                        <a
                          href={resolveHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 pt-1 font-mono text-xs text-blue-700 hover:underline break-all"
                        >
                          <span>{resolveHref}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  );
                })}
                </div>
              </details>
            )}
          </section>
        </div>

        {/* Side Column (4 cols): Agent Handoff + Sources Ledger + QA Notes */}
        <aside className="lg:col-span-4 space-y-6">
          {/* Agent Preparation vs Developer Takeover */}
          <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Agent Preparation vs. Takeover
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {probeAttempted ? 'Entry point checked' : 'Documentation checked'} ·{' '}
                <span className="font-mono tabular-nums">
                  {formatShortDate(guide.agentProbe.checkedAt)}
                </span>
              </p>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-700">
                Prepared by research agent
              </h3>
              <ul className="space-y-1.5 text-xs leading-relaxed text-slate-600 list-disc pl-4">
                {guide.agentProbe.agentPreparedItems.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  {probeAttempted ? 'Live Entry-Point Probe' : 'Registration not tested'}
                </span>
                {guide.agentProbe.httpStatus && (
                  <span className="font-mono font-semibold tabular-nums text-slate-700">
                    HTTP {guide.agentProbe.httpStatus}
                  </span>
                )}
              </div>

              {probeUrlHref && (
                <a
                  href={probeUrlHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block font-mono text-blue-700 hover:underline break-all"
                >
                  {probeUrlHref}
                </a>
              )}

              {guide.agentProbe.redirectTarget && (
                <div className="text-slate-600 break-all">
                  <span className="font-semibold text-slate-800">Redirected to: </span>
                  <span className="font-mono">{guide.agentProbe.redirectTarget}</span>
                </div>
              )}

              {guide.agentProbe.observedFields.length > 0 && (
                <div className="text-slate-700">
                  <span className="font-semibold text-slate-900">
                    Observed form fields:{' '}
                  </span>
                  {guide.agentProbe.observedFields.join(', ')}
                </div>
              )}

              <p className="text-slate-700 leading-relaxed">
                <span className="font-semibold text-slate-900">Point reached: </span>
                {noConfirmedRoute ? 'A page check does not prove that an app registration form or sign-in requirement exists.' : guide.agentProbe.stoppedReason}
              </p>
            </div>

            <div className="pt-1 space-y-1">
              <h3 className="text-xs font-semibold text-slate-900">
                Where you must take over
              </h3>
              <p className="text-xs leading-relaxed text-slate-700">
                {isManagedRoute ? 'Finish the managed connection with a test account, obtain workspace approval if required, and verify a read-only action. The registration probe above is background research, not a managed setup step.' : noConfirmedRoute ? researchHandoff : guide.agentProbe.developerNextAction}
              </p>
            </div>
          </section>

          {/* Official Sources Checked & Live Re-Verification */}
          <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">
                Official Sources Checked
              </h2>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                {guide.sourcesChecked.length} URLs
              </span>
            </div>

            <ul className="divide-y divide-slate-100 text-xs">
              {guide.sourcesChecked.map((src, idx) => {
                const href = getSafeHref(src.url);
                const liveMatch = verifyReport?.results.find(
                  (r) => r.url === src.url
                );
                const activeStatus = liveMatch?.liveStatus || src.status;
                const activeCode = liveMatch?.httpStatus ?? src.httpStatus;

                const statusLabel =
                  activeStatus === 'fetched'
                    ? `Fetched${activeCode ? ` (${activeCode})` : ''}`
                    : activeStatus === 'redirected_to_login'
                      ? `Login wall${activeCode ? ` (${activeCode})` : ''}`
                      : activeStatus === 'simulated_unavailable'
                        ? 'Simulated 503'
                        : `Failed${activeCode ? ` (${activeCode})` : ''}`;

                const statusColor =
                  activeStatus === 'fetched'
                    ? 'text-emerald-700'
                    : activeStatus === 'redirected_to_login'
                      ? 'text-blue-700'
                      : 'text-red-700';

                return (
                  <li key={`${src.url}-${idx}`} className="py-3 first:pt-0 last:pb-0 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-blue-700 hover:underline leading-snug break-words"
                        >
                          {src.title || src.url}
                        </a>
                      ) : (
                        <span className="font-medium text-slate-800">
                          {src.title || src.url}
                        </span>
                      )}
                      <span
                        className={`font-mono font-semibold whitespace-nowrap shrink-0 tabular-nums ${statusColor}`}
                      >
                        {statusLabel}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-400 break-all">
                      {src.url}
                    </div>
                    {(liveMatch?.errorReason || src.errorReason) && (
                      <div className="text-[11px] text-red-700">
                        {liveMatch?.errorReason || src.errorReason}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            {/* Live Re-Verify Action */}
            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <div>
                <label
                  htmlFor="verify-sim-host"
                  className="block text-[11px] font-medium text-slate-500 mb-1"
                >
                  Optional QA filter: simulate unavailable host on re-check
                </label>
                <input
                  id="verify-sim-host"
                  type="text"
                  value={simHostOnVerify}
                  onChange={(e) => setSimHostOnVerify(e.target.value)}
                  placeholder="Leave blank for normal live check"
                  className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </div>

              <button
                type="button"
                disabled={verifying}
                onClick={() => void handleReverifySources()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
              >
                {verifying ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Re-verifying live URLs...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Re-verify Official Sources Live</span>
                  </>
                )}
              </button>

              {verifyReport && (
                <p className="text-[11px] font-mono text-slate-500">
                  Live re-checked at {verifyReport.checkedAt.slice(0, 19).replace('T', ' ')} UTC
                </p>
              )}
              {verifyError && (
                <p className="text-xs text-red-700">{verifyError}</p>
              )}
            </div>
          </section>

          {/* QA Verification Audit Notes (Ready Guides) */}
          {guide.qaVerificationNotes && guide.qaVerificationNotes.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
              <h2 className="text-base font-bold text-slate-900">
                QA Claim Audit
              </h2>
              <ul className="divide-y divide-slate-100 text-xs">
                {guide.qaVerificationNotes.map((note, idx) => {
                  const href = getSafeHref(note.sourceUrl);
                  const tone =
                    note.status === 'confirmed'
                      ? 'text-emerald-700'
                      : note.status === 'corrected'
                        ? 'text-blue-700'
                        : 'text-amber-800';
                  return (
                    <li key={idx} className="py-3 first:pt-0 last:pb-0 space-y-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className={`font-semibold capitalize ${tone}`}>
                          {note.status.replace(/_/g, ' ')}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {note.dateChecked}
                        </span>
                      </div>
                      <p className="font-medium text-slate-800">{note.claim}</p>
                      <p className="text-slate-600 leading-relaxed">{note.note}</p>
                      {href && (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-[11px] text-blue-700 hover:underline break-all"
                        >
                          <span>Verified source</span>
                          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}
