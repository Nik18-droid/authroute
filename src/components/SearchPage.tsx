import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Link2,
  Loader2,
  Search,
} from 'lucide-react';
import type {
  DisambiguationCandidate,
  GuideSummaryItem,
  IdentifyResponse,
} from '../shared/types';
import { formatShortDate, getRouteToneClasses, getSafeHref } from '../lib/safeUrl';
import { readJson } from '../lib/readJson';

interface SearchPageProps {
  onOpenGuide: (guideId: string) => void;
}

const SAMPLE_QUERIES = [
  { label: 'linear.app', hint: 'Unfamiliar provider by website' },
  { label: 'calendly.com', hint: 'Unfamiliar provider by website' },
  { label: 'Mercury', hint: 'Ambiguous name test' },
  { label: 'craigslist.org', hint: 'Unverified third-party OAuth test' },
];

export function SearchPage({ onOpenGuide }: SearchPageProps) {
  const [query, setQuery] = useState('');
  const [useCaseHint, setUseCaseHint] = useState('');
  const [showQaOptions, setShowQaOptions] = useState(false);
  const [simulateUnavailable, setSimulateUnavailable] = useState('');
  const [bypassLibrary, setBypassLibrary] = useState(false);

  const [guides, setGuides] = useState<GuideSummaryItem[]>([]);
  const [loadingGuides, setLoadingGuides] = useState(true);

  const [phase, setPhase] = useState<
    'idle' | 'identifying' | 'ambiguous' | 'generating'
  >('idle');
  const [activeCandidate, setActiveCandidate] =
    useState<DisambiguationCandidate | null>(null);
  const [candidates, setCandidates] = useState<DisambiguationCandidate[]>([]);
  const [ambiguityNote, setAmbiguityNote] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadGuides = async () => {
    try {
      const res = await fetch('/api/guides');
      if (!res.ok) return;
      const data = (await readJson(res)) as { guides?: GuideSummaryItem[] };
      setGuides(data.guides || []);
    } finally {
      setLoadingGuides(false);
    }
  };

  useEffect(() => {
    void loadGuides();
  }, []);

  const parseSimPatterns = (): string[] =>
    simulateUnavailable
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const runLiveGeneration = async (candidate: DisambiguationCandidate) => {
    setErrorMessage(null);
    setActiveCandidate(candidate);
    setPhase('generating');

    try {
      const res = await fetch('/api/research/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerName: candidate.name,
          providerDomain: candidate.domain,
          providerWebsite: candidate.website,
          useCaseHint: useCaseHint.trim() || undefined,
          simulateUnavailablePatterns: parseSimPatterns(),
        }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate live guide.');
      }
      await loadGuides();
      onOpenGuide(data.guide.id);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Live guide generation failed.'
      );
      setPhase('idle');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setErrorMessage('Enter an app name or website URL first.');
      return;
    }

    setErrorMessage(null);
    setCandidates([]);
    setAmbiguityNote('');
    setActiveCandidate(null);
    setPhase('identifying');

    try {
      const res = await fetch('/api/research/identify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: trimmed,
          bypassLibrary,
          simulateUnavailablePatterns: parseSimPatterns(),
        }),
      });
      const data = (await readJson(res)) as IdentifyResponse & { error?: string };
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Provider identification failed.');
      }

      if (data.status === 'library_hit' && data.guideId) {
        onOpenGuide(data.guideId);
        return;
      }

      if (data.status === 'ambiguous' && data.candidates?.length) {
        setCandidates(data.candidates);
        setAmbiguityNote(data.note || 'Multiple providers match that query.');
        setPhase('ambiguous');
        return;
      }

      if (data.status === 'resolved' && data.candidate) {
        await runLiveGeneration(data.candidate);
        return;
      }

      throw new Error('Could not resolve provider. Try entering its website URL.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to identify provider.'
      );
      setPhase('idle');
    }
  };

  const handleCopyGuideLink = async (id: string) => {
    const url = `${window.location.origin}/g/${id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const readyGuides = guides.filter((g) => g.kind === 'ready');
  const liveGuides = guides.filter((g) => g.kind === 'live');
  const isBusy = phase === 'identifying' || phase === 'generating';

  return (
    <main className="mx-auto max-w-6xl px-6 py-10 space-y-12">
      {/* Primary Search Workbench */}
      <section className="rounded-xl border border-slate-200 bg-white p-8">
        <div className="max-w-3xl">
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Verify how customers connect any app to your AI agent
          </h1>
          <p className="mt-3 text-base leading-relaxed text-slate-600">
            Enter an app name or website URL. AuthRoute checks Composio’s live managed OAuth directory, fetches official provider documentation, probes the registration entry point, and saves a shareable guide.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-7 space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="md:col-span-6">
              <label
                htmlFor="provider-query"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                App name or official website
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="provider-query"
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  disabled={isBusy}
                  placeholder="e.g., linear.app, calendly.com, Notion, Mercury"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:bg-slate-50"
                />
              </div>
            </div>

            <div className="md:col-span-4">
              <label
                htmlFor="use-case-hint"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Agent use case (optional)
              </label>
              <input
                id="use-case-hint"
                type="text"
                value={useCaseHint}
                onChange={(e) => setUseCaseHint(e.target.value)}
                disabled={isBusy}
                placeholder="e.g., Read tickets & post replies for customers"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:bg-slate-50"
              />
            </div>

            <div className="md:col-span-2 flex items-end">
              <button
                type="submit"
                disabled={isBusy}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                {isBusy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Running</span>
                  </>
                ) : (
                  <>
                    <span>Research</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Sample quick-fill links (unboxed typography, zero pills) */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 pt-1">
            <span className="font-medium text-slate-600">Try examples:</span>
            {SAMPLE_QUERIES.map((sample, idx) => (
              <span key={sample.label} className="inline-flex items-center gap-3">
                {idx > 0 && <span aria-hidden="true">·</span>}
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setQuery(sample.label)}
                  title={sample.hint}
                  className="font-mono text-blue-700 hover:text-blue-800 hover:underline cursor-pointer disabled:opacity-50"
                >
                  {sample.label}
                </button>
              </span>
            ))}
          </div>

          {/* Collapsible QA / Fault-injection testing options */}
          <div className="pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowQaOptions((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              {showQaOptions ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>QA &amp; source unavailability test options</span>
            </button>

            {showQaOptions && (
              <div className="mt-3 grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4 md:grid-cols-12">
                <div className="md:col-span-7">
                  <label
                    htmlFor="sim-unavailable"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Simulate unavailable source host or URL substring (comma-separated)
                  </label>
                  <input
                    id="sim-unavailable"
                    type="text"
                    value={simulateUnavailable}
                    onChange={(e) => setSimulateUnavailable(e.target.value)}
                    placeholder="e.g., docs.composio.dev or developers.linear.app"
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    Forces matching fetches to return HTTP 503 so you can verify missing facts are reported without inventing guidance.
                  </p>
                </div>

                <div className="md:col-span-5 flex items-start pt-5">
                  <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={bypassLibrary}
                      onChange={(e) => setBypassLibrary(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                    />
                    <span>
                      <strong className="font-semibold text-slate-900 block">
                        Bypass ready library
                      </strong>
                      Force fresh live retrieval even if a pre-verified guide exists (GitHub, Slack, Google Drive).
                    </span>
                  </label>
                </div>
              </div>
            )}
          </div>
        </form>

        {/* Live Progress Panel */}
        {isBusy && (
          <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-5">
            <div className="flex items-center gap-3">
              <Loader2 className="h-4 w-4 animate-spin text-blue-700 shrink-0" />
              <p className="text-sm font-semibold text-slate-900">
                {phase === 'identifying'
                  ? `Identifying provider for "${query.trim()}"...`
                  : `Running live source retrieval for ${activeCandidate?.name} (${activeCandidate?.domain})...`}
              </p>
            </div>
            <ol className="mt-3 space-y-1.5 pl-7 text-xs text-slate-600 list-decimal">
              <li className={phase === 'generating' ? 'text-emerald-700 font-medium' : 'text-slate-900 font-medium'}>
                Resolve canonical provider and check for ambiguity
              </li>
              <li className={phase === 'generating' ? 'text-slate-900 font-medium' : ''}>
                Fetch Composio’s live managed-auth directory (<span className="font-mono">docs.composio.dev/toolkits/managed-auth</span>)
              </li>
              <li className={phase === 'generating' ? 'text-slate-900 font-medium' : ''}>
                Discover and HTTP-fetch official provider OAuth and review documentation pages
              </li>
              <li className={phase === 'generating' ? 'text-slate-900 font-medium' : ''}>
                Live-probe the registration entry point URL to record exact sign-in or public form behavior
              </li>
              <li>
                Synthesize evidence-backed guide and persist a shareable link
              </li>
            </ol>
          </div>
        )}

        {/* Error Display */}
        {errorMessage && (
          <div
            role="alert"
            className="mt-6 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50/70 p-4 text-sm text-red-800"
          >
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-red-700" aria-hidden="true" />
            <div>
              <p className="font-semibold text-red-900">Research request did not complete</p>
              <p className="mt-0.5 text-xs leading-relaxed text-red-800">{errorMessage}</p>
            </div>
          </div>
        )}

        {/* Disambiguation Chooser */}
        {phase === 'ambiguous' && candidates.length > 0 && (
          <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50/50 p-5">
            <h2 className="text-base font-semibold text-slate-900">
              Which provider did you mean?
            </h2>
            <p className="mt-1 text-sm text-slate-600">{ambiguityNote}</p>
            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
              {candidates.map((cand) => {
                const safeWeb = getSafeHref(cand.website);
                return (
                  <div
                    key={cand.domain + cand.name}
                    className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-4"
                  >
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900">
                          {cand.name}
                        </h3>
                        {safeWeb ? (
                          <a
                            href={safeWeb}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-xs text-slate-500 hover:text-blue-700"
                          >
                            <span>{cand.domain}</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        ) : (
                          <span className="font-mono text-xs text-slate-500">
                            {cand.domain}
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                        {cand.description}
                      </p>
                    </div>
                    <div className="mt-4">
                      <button
                        type="button"
                        onClick={() => void runLiveGeneration(cand)}
                        className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                      >
                        <span>Research {cand.name}</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Ready-to-Use Verified Guides */}
      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Ready Guides
          </h2>
          <p className="text-xs text-slate-500">
            Pre-verified against live official docs · Opens immediately
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {loadingGuides && readyGuides.length === 0
            ? [1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-44 rounded-xl border border-slate-200 bg-white p-6 animate-pulse"
                />
              ))
            : readyGuides.map((item) => {
                const tone = getRouteToneClasses(item.recommendedRoute);
                return (
                  <div
                    key={item.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 transition-colors hover:border-slate-300"
                  >
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-lg font-bold text-slate-900">
                          {item.providerName}
                        </h3>
                        <span className="font-mono text-xs text-slate-500">
                          {item.providerDomain}
                        </span>
                      </div>
                      <p className={`mt-1.5 text-xs font-semibold ${tone.labelColor}`}>
                        {item.routeLabel}
                      </p>
                      <div className="mt-3 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                        <span className="font-mono tabular-nums">
                          {item.sourcesFetchedCount} sources verified
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatShortDate(item.updatedAt)}
                        </span>
                      </div>
                    </div>

                    <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => onOpenGuide(item.id)}
                        className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
                      >
                        <span>Open guide</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyGuideLink(item.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                      >
                        {copiedId === item.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                            <span className="text-emerald-700">Copied</span>
                          </>
                        ) : (
                          <>
                            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Share</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
        </div>
      </section>

      {/* Persisted Live-Generated Guides Table */}
      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Saved Live Guides
          </h2>
          <p className="text-xs text-slate-500">
            Persistent server-backed links · Accessible by teammates without an account
          </p>
        </div>

        {liveGuides.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center">
            <p className="text-sm font-medium text-slate-700">
              No unfamiliar providers researched yet.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Enter any provider website above (such as <span className="font-mono">linear.app</span> or <span className="font-mono">calendly.com</span>) to generate and persist your first live guide.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Provider</th>
                  <th className="py-3 px-4">Recommended Route</th>
                  <th className="py-3 px-4">Composio Managed</th>
                  <th className="py-3 px-4 text-right">Sources</th>
                  <th className="py-3 px-4 text-right">Checked</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {liveGuides.map((g) => {
                  const tone = getRouteToneClasses(g.recommendedRoute);
                  const composioText =
                    g.composioManagedStatus === 'managed_available'
                      ? 'Available'
                      : g.composioManagedStatus === 'bring_your_own'
                        ? 'BYO OAuth'
                        : g.composioManagedStatus === 'unverified'
                          ? 'Unverified'
                          : 'Not listed';
                  return (
                    <tr
                      key={g.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => onOpenGuide(g.id)}
                          className="text-left cursor-pointer group"
                        >
                          <span className="block font-semibold text-slate-900 group-hover:text-blue-700">
                            {g.providerName}
                          </span>
                          <span className="block font-mono text-xs text-slate-500">
                            {g.providerDomain}
                          </span>
                        </button>
                      </td>
                      <td className={`py-3 px-4 text-xs font-semibold ${tone.labelColor}`}>
                        {g.routeLabel}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {composioText}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-600">
                        {g.sourcesFetchedCount} ok
                        {g.sourcesFailedCount > 0 && (
                          <span className="text-red-700">
                            {' '}
                            / {g.sourcesFailedCount} failed
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-500">
                        {formatShortDate(g.updatedAt)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-4">
                          <button
                            type="button"
                            onClick={() => onOpenGuide(g.id)}
                            className="text-xs font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyGuideLink(g.id)}
                            className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                          >
                            {copiedId === g.id ? 'Copied' : 'Copy Link'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
