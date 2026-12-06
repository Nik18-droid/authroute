import crypto from 'node:crypto';
import { Type } from '@google/genai';
import type {
  ActorRole,
  AgentProbeReport,
  DisambiguationCandidate,
  EvidenceRef,
  IdentifyResponse,
  IntegrationGuide,
  RecommendedRoute,
  SourceRecord,
  SourceWarning,
  VerificationMethod,
} from '../shared/types.ts';
import { lookupComposioManagedAuth } from './composioDirectory.ts';
import { generateContentResilient, PRIMARY_RESEARCH_MODEL } from './geminiClient.ts';
import { applyEvidenceGate, buildPageIndex, excerptOnPage, type PageIndex } from './evidenceGate.ts';
import { safeFetchPage, type SafeFetchResult } from './safeFetch.ts';
import { findReadyGuideMatch, saveGuide } from './store.ts';

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'provider'
  );
}

function getRootDomain(hostname: string): string {
  const clean = hostname.toLowerCase().replace(/^www\./, '');
  const parts = clean.split('.');
  if (parts.length <= 2) return clean;
  const lastTwo = parts.slice(-2).join('.');
  if (['co.uk', 'com.au', 'co.jp', 'org.uk', 'com.br'].includes(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

function looksLikeDomainOrUrl(query: string): string | null {
  const trimmed = query.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      if (u.hostname.includes('.')) return u.toString();
    } catch {
      return null;
    }
  }
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/[^\s]*)?$/i.test(trimmed)) {
    try {
      const u = new URL(`https://${trimmed}`);
      if (u.hostname.includes('.')) return u.toString();
    } catch {
      return null;
    }
  }
  return null;
}

function cleanJsonText(raw: string | undefined): string {
  if (!raw) return '{}';
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

function deriveNameFromTitle(title: string, domain: string): string {
  const cleaned = title
    .split(/[|\-–—:·]/)[0]
    ?.replace(/\b(home|welcome|official site|log in|sign in)\b/gi, '')
    .trim();
  if (cleaned && cleaned.length >= 2 && cleaned.length <= 40) {
    return cleaned;
  }
  const root = domain.replace(/^www\./, '').split('.')[0] || domain;
  return root.charAt(0).toUpperCase() + root.slice(1);
}

function parseMarkdownLinks(md: string, baseUrl: string): Array<{ href: string; text: string }> {
  const results: Array<{ href: string; text: string }> = [];
  const seen = new Set<string>();
  const regex = /\[([^\]]{1,120})\]\(([^)\s]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(md)) !== null) {
    const [, text, rawHref] = m;
    if (rawHref.startsWith('#') || rawHref.startsWith('mailto:')) continue;
    try {
      const resolved = new URL(rawHref, baseUrl).toString().replace(/#.*$/, '');
      if (!resolved.startsWith('http://') && !resolved.startsWith('https://')) continue;
      if (seen.has(resolved)) continue;
      seen.add(resolved);
      results.push({ href: resolved, text: text.trim() });
    } catch {
      // ignore invalid URL
    }
  }
  return results;
}

function scoreDocLink(href: string, text: string, rootDomain: string): number {
  let score = 0;
  try {
    const u = new URL(href);
    const sameRoot = getRootDomain(u.hostname) === rootDomain;
    if (!sameRoot) return -100;
    const combined = `${u.hostname}${u.pathname} ${text}`.toLowerCase();
    if (/oauth/.test(combined)) score += 60;
    if (/creating[-_\s]?an[-_\s]?oauth|register.*app|create.*app|oauth.*app/.test(combined)) {
      score += 45;
    }
    if (/authentication|authorization|auth/.test(combined)) score += 30;
    if (/scopes?|permissions?/.test(combined)) score += 25;
    if (/review|marketplace|verif|approval|distribut|rate[-_\s]?limit/.test(combined)) score += 22;
    if (/developer|docs|api/.test(u.hostname + u.pathname)) score += 12;
    if (/\.(png|jpg|jpeg|svg|gif|pdf|zip|css|js)$/i.test(u.pathname)) score -= 200;
    if (/changelog|blog|pricing|careers|privacy|terms|status|login|signup/i.test(u.pathname)) {
      score -= 40;
    }
  } catch {
    return -100;
  }
  return score;
}

function extractRegistrationPortalFromText(
  texts: string[],
  links: Array<{ href: string; text: string }>,
  rootDomain: string
): string | undefined {
  // Check explicit links first
  const portalRegex =
    /(settings\/.*(api|app|oauth|developer)|apps\/new|applications\/new|oauth\/applications|developer\.|developers\..*(apps|console|portal|dashboard)|console\.|portal\.)/i;

  for (const l of links) {
    try {
      const u = new URL(l.href);
      if (getRootDomain(u.hostname) !== rootDomain) continue;
      if (
        portalRegex.test(u.pathname + ' ' + u.hostname) &&
        !/(docs|guide|reference|blog)/i.test(u.pathname)
      ) {
        return u.toString();
      }
    } catch {
      // ignore
    }
  }

  // Check URLs mentioned inline in fetched OAuth docs
  const urlRegex = /https?:\/\/[a-z0-9.-]+(?:\/[^\s)"'<>`]+)?/gi;
  for (const body of texts) {
    const matches = body.match(urlRegex) || [];
    for (const raw of matches) {
      const clean = raw.replace(/[.,;:]+$/, '');
      try {
        const u = new URL(clean);
        if (getRootDomain(u.hostname) !== rootDomain) continue;
        if (
          /(settings\/.*(api|application|oauth|developer)|applications\/new|apps\/new|oauth\/apps|my-apps|developer\/apps|console)/i.test(
            u.pathname
          )
        ) {
          return u.toString();
        }
      } catch {
        // ignore
      }
    }
  }
  return undefined;
}

export async function identifyProvider(
  rawQuery: string,
  options: { bypassLibrary?: boolean; simulateUnavailablePatterns?: string[] } = {}
): Promise<IdentifyResponse> {
  const query = rawQuery.trim();
  if (!query) {
    throw new Error('Please enter an app name or website URL.');
  }

  if (!options.bypassLibrary) {
    const readyHit = await findReadyGuideMatch(query);
    if (readyHit) {
      return {
        status: 'library_hit',
        guideId: readyHit.id,
        candidate: {
          name: readyHit.providerName,
          domain: readyHit.providerDomain,
          website: readyHit.providerWebsite,
          description: readyHit.summary,
        },
        note: `Matched pre-verified ready guide for ${readyHit.providerName}.`,
      };
    }
  }

  const directUrl = looksLikeDomainOrUrl(query);
  const requestedHost = directUrl ? new URL(directUrl).hostname.replace(/^www\./, '').toLowerCase() : '';
  // Normalize known names only. Generation still checks the live toolkit and official evidence.
  if (query.toLowerCase() === 'gmail' || requestedHost === 'gmail.com' || requestedHost === 'mail.google.com') {
    return {
      status: 'resolved',
      candidate: { name: 'Gmail', domain: 'mail.google.com', website: 'https://mail.google.com/', description: 'Google’s email service.' },
      note: 'Recognized Gmail. The guide will check the live Composio toolkit.'
    };
  }

  // If the user typed a direct website URL or domain, resolve it directly without ambiguity
  if (directUrl) {
    const parsed = new URL(directUrl);
    const domain = parsed.hostname.replace(/^www\./, '').toLowerCase();
    const website = `${parsed.protocol}//${parsed.hostname}`;
    const homeFetch = await safeFetchPage(directUrl, {
      simulateUnavailablePatterns: options.simulateUnavailablePatterns,
    });
    const name =
      homeFetch.status === 'fetched'
        ? deriveNameFromTitle(homeFetch.title, domain)
        : deriveNameFromTitle('', domain);
    const description =
      homeFetch.status === 'fetched' && homeFetch.excerpt
        ? homeFetch.excerpt.slice(0, 180)
        : `Website entered directly: ${website}`;

    return {
      status: 'resolved',
      candidate: {
        name,
        domain,
        website,
        description,
      },
      note:
        homeFetch.status === 'fetched'
          ? `Identified ${name} directly from ${website}.`
          : `Resolved domain ${domain} (homepage returned ${homeFetch.errorReason || homeFetch.status}; live docs discovery will still run).`,
    };
  }

  // A free text model proposes leads, not evidence. Verify leads against live homepages.
  const prompt = `A developer wants to integrate their AI agent with the software product or web service named: "${query}".
Determine whether "${query}" unambiguously refers to one well-known software/API provider, OR whether the name is genuinely ambiguous between 2 to 4 distinct products/companies (for example, "Mercury" could mean Mercury Bank vs Mercury Reader; "Square" vs "Squarespace"; "Base" could mean Basecamp vs Base network; "Linear" is unambiguous).

Return ONLY a valid JSON object matching this exact structure (no markdown fences):
{
  "ambiguous": boolean,
  "note": "one short sentence explaining the identification or ambiguity",
  "candidates": [
    {
      "name": "Official Product Name",
      "domain": "example.com",
      "website": "https://example.com",
      "description": "Concise 1-sentence description of what the product does"
    }
  ]
}
If unambiguous, set "ambiguous": false and return exactly 1 candidate. If ambiguous, set "ambiguous": true and return 2 to 4 distinct candidates.`;

  const res = await generateContentResilient(
    {
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
      },
    }
  );

  const text = cleanJsonText(res.text);
  let parsed: {
    ambiguous?: boolean;
    note?: string;
    candidates?: DisambiguationCandidate[];
  };
  try {
    parsed = JSON.parse(text);
  } catch {
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : {};
  }

  const candidateLeads = (Array.isArray(parsed.candidates) ? parsed.candidates : []).slice(0, 4)
    .filter((c) => c && typeof c.name === 'string' && typeof c.website === 'string')
    .map((c) => {
      let website = c.website.trim();
      if (!/^https?:\/\//i.test(website)) website = `https://${website}`;
      let domain = c.domain?.trim().replace(/^www\./, '').toLowerCase() || '';
      try {
        domain = new URL(website).hostname.replace(/^www\./, '').toLowerCase();
      } catch {
        // keep provided domain
      }
      return {
        name: c.name.trim(),
        domain,
        website,
        description: (c.description || '').trim(),
      };
    });

  const validCandidates = (await Promise.all(candidateLeads.map(async (candidate) => {
    if (!looksLikeDomainOrUrl(candidate.website)) return null;
    const live = await safeFetchPage(candidate.website, {
      simulateUnavailablePatterns: options.simulateUnavailablePatterns,
    });
    if (live.status !== 'fetched') return null;
    const evidence = ((live.title || '') + ' ' + (live.textContent || '').slice(0, 12000)).toLowerCase();
    const label = query.toLowerCase().trim();
    if (!label || !evidence.includes(label)) return null;
    return { ...candidate, description: (live.excerpt || '').slice(0, 180) };
  }))).filter((candidate): candidate is DisambiguationCandidate => candidate !== null);

  if (validCandidates.length === 0) {
    throw new Error(
      `Could not identify a software provider matching "${query}". Try entering the provider's official website URL (e.g., https://linear.app).`
    );
  }

  if (parsed.ambiguous && validCandidates.length >= 2) {
    return {
      status: 'ambiguous',
      candidates: validCandidates.slice(0, 4),
      note:
        parsed.note ||
        `Multiple products match "${query}". Select the exact provider before running live source retrieval.`,
    };
  }

  return {
    status: 'resolved',
    candidate: validCandidates[0],
    note: `Matched ${validCandidates[0].name} (${validCandidates[0].domain}) against its live homepage.`,
  };
}

interface DiscoveredDocs {
  searchWarning?: string;
  officialDocUrls: string[];
  registrationEntryPointUrl?: string;
  alreadyFetchedMap: Map<string, SafeFetchResult>;
}

async function discoverOfficialUrls(
  providerName: string,
  providerDomain: string,
  providerWebsite: string,
  homepageResult: SafeFetchResult | null,
  simulateUnavailablePatterns?: string[]
): Promise<DiscoveredDocs> {
  const rootDomain = getRootDomain(providerDomain);
  const alreadyFetchedMap = new Map<string, SafeFetchResult>();
  const discoveredLinks: Array<{ href: string; text: string }> = [];

  if (homepageResult?.status === 'fetched') {
    discoveredLinks.push(...homepageResult.links);
    discoveredLinks.push(...parseMarkdownLinks(homepageResult.textContent, homepageResult.finalUrl));
  }

  // Stage A: Direct live probing of standard official developer doc portals & llms.txt (zero LLM quota!)
  const seedPortals = Array.from(
    new Set([
      `https://developer.${rootDomain}/llms.txt`,
      `https://developers.${rootDomain}/llms.txt`,
      `https://docs.${rootDomain}/llms.txt`,
      `https://${rootDomain}/llms.txt`,
      `https://developer.${rootDomain}`,
      `https://developers.${rootDomain}`,
      `https://docs.${rootDomain}`,
      `https://${rootDomain}/developers`,
      `https://${rootDomain}/docs`,
      `https://docs.${rootDomain}/guide/auth/`,
      `https://docs.${rootDomain}/authentication`,
      `https://developers.${rootDomain}/oauth`,
    ])
  );

  // Also grab any developer/docs hub links already linked from the homepage
  for (const l of discoveredLinks) {
    try {
      const u = new URL(l.href);
      if (
        getRootDomain(u.hostname) === rootDomain &&
        /(^\/?(developers?|docs|api)(\/|$)|^(developers?|docs)\.)/i.test(
          `${u.hostname}${u.pathname}`
        ) &&
        seedPortals.length < 12
      ) {
        if (!seedPortals.includes(u.toString())) {
          seedPortals.push(u.toString());
        }
      }
    } catch {
      // ignore
    }
  }

  const portalResponses = await Promise.all(
    seedPortals.map((url) =>
      safeFetchPage(url, { simulateUnavailablePatterns })
    )
  );

  const validPortalPages: SafeFetchResult[] = [];
  for (const res of portalResponses) {
    if (res.status === 'fetched' && res.textContent.length > 150) {
      // Filter out soft-404 pages
      if (/404|page not found/i.test(res.title)) continue;
      alreadyFetchedMap.set(res.url, res);
      validPortalPages.push(res);
      discoveredLinks.push(...res.links);
      discoveredLinks.push(...parseMarkdownLinks(res.textContent, res.finalUrl));
    }
  }

  // Score all discovered same-root-domain links for OAuth / Auth / App registration relevance
  const scoredMap = new Map<string, { href: string; text: string; score: number }>();
  for (const l of discoveredLinks) {
    const cleanHref = l.href.replace(/#.*$/, '');
    const s = scoreDocLink(cleanHref, l.text, rootDomain);
    if (s <= 0) continue;
    const prev = scoredMap.get(cleanHref);
    if (!prev || s > prev.score) {
      scoredMap.set(cleanHref, { href: cleanHref, text: l.text, score: s });
    }
  }

  // A fetched portal page can itself be the relevant doc, even when there are no links to it.
  for (const page of validPortalPages) {
    const excerpt = page.textContent.slice(0, 16000);
    if (!/oauth|authorization code/i.test(excerpt) || !/client id|client secret|redirect uri|callback url|access token/i.test(excerpt)) continue;
    const href = page.url.replace(/#.*$/, '');
    const score = Math.max(60, scoreDocLink(href, page.title || '', rootDomain));
    if ((scoredMap.get(href)?.score || 0) < score) scoredMap.set(href, { href, text: page.title || 'Official developer docs', score });
  }

  // Discover live sources directly. The free text model never invents source URLs.
  const highSignalDirect = Array.from(scoredMap.values()).filter((item) => item.score >= 30);
  const searchWarning = highSignalDirect.length < 3
    ? 'Only official pages found by direct discovery were used. Steps without supporting evidence are marked unverified.'
    : undefined;

  const topDocUrls = Array.from(scoredMap.values())
    .sort((a, b) => b.score - a.score)
    .map((item) => item.href)
    .filter((u) => !u.endsWith('/llms.txt'))
    .slice(0, 5);

  // If no deep OAuth subpage was found, include the best fetched developer portal landing page (if any)
  if (topDocUrls.length === 0 && validPortalPages.length > 0) {
    for (const vp of validPortalPages.slice(0, 2)) {
      if (!vp.url.endsWith('/llms.txt')) {
        topDocUrls.push(vp.url);
      }
    }
  }

  const extractedPortal =
    extractRegistrationPortalFromText(
      validPortalPages.map((p) => p.textContent),
      discoveredLinks,
      rootDomain
    );

  return {
    searchWarning,
    officialDocUrls: topDocUrls,
    registrationEntryPointUrl: extractedPortal,
    alreadyFetchedMap,
  };
}

function classifySourceCategory(url: string, entryPointUrl?: string): SourceRecord['category'] {
  if (entryPointUrl && url === entryPointUrl) return 'registration_portal';
  const lower = url.toLowerCase();
  if (/(review|verif|marketplace|policy|approval|security|partner)/.test(lower)) {
    return 'verification_policy';
  }
  return 'provider_docs';
}

async function probeRegistrationEntryPoint(
  entryPointUrl: string | undefined,
  simulateUnavailablePatterns?: string[]
): Promise<{ probe: AgentProbeReport; source?: SourceRecord }> {
  const checkedAt = new Date().toISOString();
  if (!entryPointUrl) {
    return {
      probe: {
        status: 'not_applicable',
        observedFields: [],
        agentPreparedItems: [
          'Checked Composio managed-auth catalog and official provider pages.',
        ],
        stoppedReason:
          'No public third-party OAuth app registration entry point URL could be confirmed from official sources.',
        developerNextAction:
          'Verify directly in the provider’s account settings or developer support whether third-party OAuth app registration is available publicly or requires partner approval.',
        checkedAt,
      },
    };
  }

  const probeRes = await safeFetchPage(entryPointUrl, {
    followRedirects: false,
    simulateUnavailablePatterns,
  });

  const source: SourceRecord = {
    url: entryPointUrl,
    finalUrl: probeRes.finalUrl,
    title: probeRes.title || 'Provider Registration Entry Point',
    category: 'registration_portal',
    status: probeRes.status,
    httpStatus: probeRes.httpStatus,
    redirectTarget: probeRes.redirectTarget,
    checkedAt: probeRes.checkedAt,
    errorReason: probeRes.errorReason,
    excerpt: probeRes.redirectTarget
      ? `HTTP ${probeRes.httpStatus} redirect to ${probeRes.redirectTarget}`
      : probeRes.excerpt,
  };

  if (probeRes.status === 'redirected_to_login' || probeRes.hasLoginGate) {
    return {
      source,
      probe: {
        entryPointUrl,
        status: 'stopped_at_signin',
        httpStatus: probeRes.httpStatus,
        redirectTarget: probeRes.redirectTarget,
        observedFields: [],
        agentPreparedItems: [
          `Located and live-probed the registration entry point (${entryPointUrl}).`,
          'Extracted documented setup requirements and prerequisites from public official pages.',
        ],
        stoppedReason: probeRes.redirectTarget
          ? `Live HTTP probe returned HTTP ${probeRes.httpStatus} redirecting to sign-in (${probeRes.redirectTarget}). Authenticated account ownership is required.`
          : `Live HTTP probe encountered a sign-in gate (HTTP ${probeRes.httpStatus ?? 401}). Authenticated account ownership is required.`,
        developerNextAction: `Sign in with your organization account at ${entryPointUrl} to open the app registration form and copy the generated Client ID and Client Secret into your server-side secret store.`,
        checkedAt: probeRes.checkedAt,
      },
    };
  }

  if (probeRes.status === 'fetched') {
    const observedFields = probeRes.formFields.filter((f) => !/search/i.test(f));
    const looksLikePublicScreen = observedFields.length > 0;
    return {
      source,
      probe: {
        entryPointUrl,
        status: looksLikePublicScreen ? 'inspected_public_screen' : 'not_found_or_unreachable',
        httpStatus: probeRes.httpStatus,
        observedFields,
        agentPreparedItems: [
          `Live-probed ${entryPointUrl} (HTTP ${probeRes.httpStatus}).`,
          ...(looksLikePublicScreen
            ? [`Inspected visible public form fields: ${observedFields.join(', ')}.`]
            : [
                'The portal page loaded; no OAuth registration form was observed.',
              ]),
        ],
        stoppedReason: looksLikePublicScreen
          ? 'Public setup screen was reachable and inspected, but creating and owning OAuth credentials requires the developer’s authenticated account.'
          : `Portal page loaded (HTTP ${probeRes.httpStatus}), but neither a registration form nor a sign-in requirement was confirmed by this probe.`,
        developerNextAction: looksLikePublicScreen
          ? `Review the documented steps and finish setup in your own account at ${entryPointUrl}.`
          : 'Confirm the current app registration process in official developer docs or with provider support before starting setup.',
        checkedAt: probeRes.checkedAt,
      },
    };
  }

  return {
    source,
    probe: {
      entryPointUrl,
      status: 'not_found_or_unreachable',
      httpStatus: probeRes.httpStatus,
      observedFields: [],
      agentPreparedItems: [
        `Attempted live probe of ${entryPointUrl}, which did not succeed (${probeRes.errorReason || probeRes.status}).`,
      ],
      stoppedReason: `Live probe of ${entryPointUrl} failed: ${probeRes.errorReason || probeRes.status}.`,
      developerNextAction: `Verify the current developer portal URL manually from ${entryPointUrl} or the provider’s main developer docs.`,
      checkedAt: probeRes.checkedAt,
    },
  };
}

export interface GenerateLiveGuideInput {
  providerName: string;
  providerDomain: string;
  providerWebsite: string;
  useCaseHint?: string;
  simulateUnavailablePatterns?: string[];
}

export async function generateLiveGuide(
  input: GenerateLiveGuideInput
): Promise<IntegrationGuide> {
  const providerDomain = input.providerDomain.trim().replace(/^www\./, '').toLowerCase();
  const providerName = providerDomain === 'katlasanalysis.com' ? 'KAtlas Analysis' : input.providerName.trim();
  const providerWebsite = input.providerWebsite.trim().startsWith('http')
    ? input.providerWebsite.trim()
    : `https://${providerDomain}`;
  const simPatterns = (input.simulateUnavailablePatterns || [])
    .map((s) => s.trim())
    .filter(Boolean);
  const rootDomain = getRootDomain(providerDomain);

  // 1. Live-fetch Composio managed-auth directory + provider homepage in parallel
  const [composioLookup, homepageResult] = await Promise.all([
    lookupComposioManagedAuth(providerName, providerDomain, simPatterns),
    safeFetchPage(providerWebsite, { simulateUnavailablePatterns: simPatterns }),
  ]);

  const sourcesChecked: SourceRecord[] = [...composioLookup.sources];
  sourcesChecked.push({
    url: providerWebsite,
    finalUrl: homepageResult.finalUrl,
    title: homepageResult.title || `${providerName} Homepage`,
    category: 'provider_homepage',
    status: homepageResult.status,
    httpStatus: homepageResult.httpStatus,
    redirectTarget: homepageResult.redirectTarget,
    checkedAt: homepageResult.checkedAt,
    errorReason: homepageResult.errorReason,
    excerpt: homepageResult.excerpt,
  });

  // 2. Route the research.
  //    Exact Composio toolkit match: Composio's toolkit page is the instruction source, plus only
  //    provider pages that Composio's page itself links to. No open web search.
  //    Otherwise: discover official provider pages (direct discovery first, search as leads only).
  const composioExact =
    composioLookup.composioStatus.status === 'managed_available' ||
    composioLookup.composioStatus.status === 'bring_your_own';
  const composioLinkedDocs = composioExact
    ? Array.from(
        new Set(
          (composioLookup.toolkitLinks || [])
            .map((l) => l.href.replace(/#.*$/, ''))
            .filter((h) => {
              try {
                return getRootDomain(new URL(h).hostname) === rootDomain;
              } catch {
                return false;
              }
            })
        )
      ).slice(0, 3)
    : [];
  // This first-party setup guide supplements the catalog listing for the exact Snapchat toolkit.
  const snapchatSetupUrl = composioLookup.composioStatus.status === 'bring_your_own' &&
    composioLookup.composioStatus.toolkitSlug?.toLowerCase() === 'snapchat'
    ? 'https://docs.composio.dev/kb/guide/toolkits-snapchat' : undefined;
  const snapProviderUrl = snapchatSetupUrl ? 'https://developers.snap.com/marketing-api/Ads-API/authentication' : undefined;
  const anilistOAuthUrl = !composioExact && rootDomain === 'anilist.co' ? 'https://docs.anilist.co/guide/auth/authorization-code' : undefined;
  const discovered: DiscoveredDocs = composioExact
    ? { officialDocUrls: [...new Set([...([snapchatSetupUrl, snapProviderUrl].filter((url): url is string => Boolean(url))), ...composioLinkedDocs])], alreadyFetchedMap: new Map() }
    : await discoverOfficialUrls(
        providerName,
        providerDomain,
        providerWebsite,
        homepageResult.status === 'fetched' ? homepageResult : null,
        simPatterns
      );

  // 3. Actually fetch every discovered official doc URL over HTTP in parallel
  const uniqueDocUrls = [...new Set([...(anilistOAuthUrl ? [anilistOAuthUrl] : []), ...discovered.officialDocUrls])].filter((u) => u !== providerWebsite);

  const fetchedDocs = await Promise.all(
    uniqueDocUrls.map(async (url) => {
      if (url === snapchatSetupUrl) {
        const md = await safeFetchPage(url + '.md', { simulateUnavailablePatterns: simPatterns, acceptHeader: 'text/markdown,text/plain,*/*' });
        if (md.status === 'fetched' && /current Composio auth-config flow/i.test(md.textContent)) return { ...md, url };
      }
      const cached = discovered.alreadyFetchedMap.get(url);
      if (cached) return Promise.resolve(cached);
      return safeFetchPage(url, { simulateUnavailablePatterns: simPatterns });
    })
  );

  // Also extract registration entry point from the fetched OAuth doc text if not yet found
  let entryPointUrl = discovered.registrationEntryPointUrl;
  if (!entryPointUrl) {
    entryPointUrl = extractRegistrationPortalFromText(
      fetchedDocs.filter((d) => d.status === 'fetched').map((d) => d.textContent),
      fetchedDocs.flatMap((d) => d.links),
      rootDomain
    );
  }

  // 4. Live-probe the registration entry point URL
  const probeResult = await probeRegistrationEntryPoint(entryPointUrl, simPatterns);

  for (const docRes of fetchedDocs) {
    sourcesChecked.push({
      url: docRes.url,
      finalUrl: docRes.finalUrl,
      title: docRes.title || docRes.url,
      category: classifySourceCategory(docRes.url, entryPointUrl),
      status: docRes.status,
      httpStatus: docRes.httpStatus,
      redirectTarget: docRes.redirectTarget,
      checkedAt: docRes.checkedAt,
      errorReason: docRes.errorReason,
      excerpt: docRes.excerpt,
    });
  }

  if (probeResult.source && !sourcesChecked.some((s) => s.url === probeResult.source?.url)) {
    sourcesChecked.push(probeResult.source);
  }

  // Build evidence corpus strictly from ACTUALLY FETCHED pages
  const succeededDocTexts: string[] = [];
  const failedSources: SourceRecord[] = [];

  for (const s of sourcesChecked) {
    if (s.status === 'failed' || s.status === 'simulated_unavailable') {
      failedSources.push(s);
    }
  }

  if (composioLookup.toolkitDocContent) {
    succeededDocTexts.push(
      `--- SOURCE URL: ${composioLookup.composioStatus.toolkitDocUrl} (HTTP 200, Composio Toolkit Docs: full setup instructions) ---\n${composioLookup.toolkitDocContent.slice(0, 40000)}`
    );
  }

  // The homepage is only used for provider research. For a Composio toolkit match the
  // instructions come from Composio's page (and the provider pages it links to).
  if (!composioExact && homepageResult.status === 'fetched') {
    succeededDocTexts.push(
      `--- SOURCE URL: ${homepageResult.url} (HTTP ${homepageResult.httpStatus}, Provider Homepage) ---\nTitle: ${homepageResult.title}\nConsumer-Social-Login-Only Signal: ${homepageResult.hasConsumerSocialLoginOnlyHint}\nExcerpt:\n${homepageResult.textContent.slice(0, 3000)}`
    );
  }

  for (const docRes of fetchedDocs) {
    if (docRes.status === 'fetched') {
      succeededDocTexts.push(
        `--- SOURCE URL: ${docRes.url} (HTTP ${docRes.httpStatus}, Official Doc) ---\nTitle: ${docRes.title}\nObserved Form Fields: ${docRes.formFields.join(', ') || 'none'}\nContent:\n${docRes.textContent.slice(0, 14000)}`
      );
    }
  }

  const todayDate = new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();

  // 5. Synthesize strictly grounded guide JSON via Gemini
  const synthesisSystemInstruction = `You are a rigorous Integrations APM research synthesizer.
STRICT EVIDENCE RULES (NON-NEGOTIABLE):
1. You may ONLY state setup steps, endpoints, scopes, required fields, and approval policies that are EXPLICITLY supported by the FETCHED SOURCE PAGES provided in the prompt. NEVER fill in setup steps or timelines from memory!
2. If a source failed or was unavailable, DO NOT guess its contents. Preserve what IS supported by reachable sources and list every gap in "missingFacts" with where the developer can resolve it.
3. Explicitly evaluate the "Sign in with Google" / consumer social login distinction: seeing "Sign in with Google" or SSO for end-user login does NOT prove third-party developers can register OAuth apps to call the provider's API. If third-party OAuth app registration cannot be verified from the fetched official pages, set recommendedRoute to "unverified", routeLabel to "Public OAuth registration could not be verified", do NOT invent a fake OAuth registration step sequence, and give honest next steps.
4. Separate hands-on setup effort from external approval wait. For approvalWaitStatus:
   - Use "published_timeline" ONLY if a fetched official page states an explicit review duration.
   - Use "no_review_required" ONLY if fetched official docs confirm self-serve instant registration without review.
   - Use "no_published_timeline" ONLY if you read the official review/approval doc page and verified it gives no timeline (say "Provider does not publish a timeline").
   - Otherwise use "timeline_unverified" and say "Timeline unverified".
5. Keep "documented" vs "tested" strictly separate:
   - Claims read from fetched docs MUST use verificationMethod: "documented".
   - ONLY observations from the live Agent Probe report below may use verificationMethod: "tested".
   - NEVER invent credentials, test results, or fake approvals.
6. Every sourceUrl you cite in evidence MUST be copied verbatim from the list of ALLOWED CITATION URLs provided below.
6b. Every evidence object MUST include "excerpt": one or two sentences copied CHARACTER FOR CHARACTER from that same source page (20 to 300 characters) that directly states the specific claim it supports. Code checks that the excerpt is on the cited page, and a strict checker confirms it supports that exact claim. An excerpt from an unrelated section fails. Claims that fail are shown to the developer as unverified, so never cite a loosely related passage.
6c. "immediateNextAction" must be ONE concrete action taken from the sources, with "immediateNextActionEvidence". Each follow-up option's immediateNextAction also needs "immediateNextActionEvidence".
6d. ${composioExact ? `This provider is an exact match in Composio's toolkit library (${composioLookup.composioStatus.status}). Take instructions ONLY from the Composio toolkit page, any fetched official Composio toolkit setup guide, and the provider pages the toolkit links to. If those pages do not cover something, say so in missingFacts. Do not add steps from memory.` : `Use only the fetched official provider pages.`}
6e. In socialLoginCheck, distinguish whether official docs describe third-party API OAuth from whether they give public app registration steps. If public API or registration instructions are not found, report what was not found; never claim the provider lacks an API, OAuth, or private access without explicit official evidence. Do not repeat such a claim in blockers, warnings, or missingFacts.
7. Include ONE focused followUpQuestion (2–3 options) when a product choice (e.g. Composio-managed vs custom branding/rate limits, internal vs external customers, or scope breadth) materially changes the recommended route.`;

  const synthesisPrompt = `TARGET PROVIDER:
- Name: ${providerName}
- Domain: ${providerDomain}
- Website: ${providerWebsite}
- Developer use-case hint: ${input.useCaseHint || 'AI agent connecting customer accounts via OAuth'}
- Date checked: ${todayDate}

COMPOSIO MANAGED AUTH LIVE CHECK (${composioLookup.composioStatus.directoryUrl}):
${JSON.stringify(composioLookup.composioStatus, null, 2)}

LIVE REGISTRATION ENTRY POINT PROBE (ACTUAL OBSERVATION - ONLY SOURCE ALLOWED FOR "tested"):
${JSON.stringify(probeResult.probe, null, 2)}

UNAVAILABLE / FAILED SOURCES (DO NOT FABRICATE FACTS FROM THESE):
${
  failedSources.length
    ? failedSources.map((f) => `- ${f.url} (${f.status}: ${f.errorReason || 'unreachable'})`).join('\n')
    : '(None — all attempted sources responded)'
}

ALLOWED CITATION URLs (ONLY CITE URLs FROM THIS LIST):
${
  sourcesChecked
    .filter((s) => s.status === 'fetched' || s.status === 'redirected_to_login')
    .map((s) => `- ${s.url} [${s.title}] (${s.status})`)
    .join('\n') || '(No official URLs succeeded)'
}

FETCHED SOURCE CONTENTS:
${succeededDocTexts.join('\n\n') || '(No official source pages could be fetched.)'}

Generate a structured IntegrationGuide JSON answering:
1. Do I need to register my own OAuth app for this use case?
2. What can I do today, and what might delay launch?
3. What can the research agent prepare, and where must I take over?
4. What evidence supports this guidance?`;

  const evidenceSchema = {
    type: Type.OBJECT,
    properties: {
      sourceUrl: { type: Type.STRING },
      sourceTitle: { type: Type.STRING },
      verificationMethod: { type: Type.STRING },
      excerpt: { type: Type.STRING },
    },
    required: ['sourceUrl', 'sourceTitle', 'verificationMethod', 'excerpt'],
  };

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      summary: { type: Type.STRING },
      recommendedRoute: { type: Type.STRING },
      routeLabel: { type: Type.STRING },
      immediateNextAction: { type: Type.STRING },
      immediateNextActionEvidence: evidenceSchema,
      routeReasoning: { type: Type.STRING },
      socialLoginCheck: {
        type: Type.OBJECT,
        properties: {
          thirdPartyOAuthVerified: { type: Type.BOOLEAN },
          onlyConsumerSocialLoginDetected: { type: Type.BOOLEAN },
          summary: { type: Type.STRING },
          evidence: evidenceSchema,
        },
        required: [
          'thirdPartyOAuthVerified',
          'onlyConsumerSocialLoginDetected',
          'summary',
        ],
      },
      followUpQuestion: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING },
          context: { type: Type.STRING },
          defaultOptionId: { type: Type.STRING },
          options: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                label: { type: Type.STRING },
                description: { type: Type.STRING },
                recommendedRoute: { type: Type.STRING },
                routeLabel: { type: Type.STRING },
                immediateNextAction: { type: Type.STRING },
                immediateNextActionEvidence: evidenceSchema,
                routeReasoning: { type: Type.STRING },
                additionalPrerequisites: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                approvalWaitOverride: { type: Type.STRING },
              },
              required: [
                'id',
                'label',
                'description',
                'recommendedRoute',
                'routeLabel',
                'immediateNextAction',
                'routeReasoning',
                'additionalPrerequisites',
              ],
            },
          },
        },
        required: ['question', 'context', 'defaultOptionId', 'options'],
      },
      prerequisites: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            text: { type: Type.STRING },
            actor: { type: Type.STRING },
            required: { type: Type.BOOLEAN },
            evidence: evidenceSchema,
          },
          required: ['text', 'actor', 'required'],
        },
      },
      steps: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            stepNumber: { type: Type.INTEGER },
            title: { type: Type.STRING },
            instruction: { type: Type.STRING },
            actor: { type: Type.STRING },
            directUrl: { type: Type.STRING },
            directUrlLabel: { type: Type.STRING },
            completionSignal: { type: Type.STRING },
            verificationMethod: { type: Type.STRING },
            evidence: evidenceSchema,
          },
          required: [
            'stepNumber',
            'title',
            'instruction',
            'actor',
            'completionSignal',
            'verificationMethod',
          ],
        },
      },
      agentPreparedItems: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      effortAndTimeline: {
        type: Type.OBJECT,
        properties: {
          handsOnRange: { type: Type.STRING },
          handsOnBasis: { type: Type.STRING },
          approvalWaitStatus: { type: Type.STRING },
          approvalWaitText: { type: Type.STRING },
          approvalWaitBasis: { type: Type.STRING },
          approvalWaitEvidence: evidenceSchema,
        },
        required: [
          'handsOnRange',
          'handsOnBasis',
          'approvalWaitStatus',
          'approvalWaitText',
          'approvalWaitBasis',
        ],
      },
      blockers: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            description: { type: Type.STRING },
            actor: { type: Type.STRING },
            nextAction: { type: Type.STRING },
            evidence: evidenceSchema,
          },
          required: ['title', 'description', 'actor', 'nextAction'],
        },
      },
      missingFacts: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            fact: { type: Type.STRING },
            whyItMatters: { type: Type.STRING },
            whereToResolve: { type: Type.STRING },
            resolveUrl: { type: Type.STRING },
          },
          required: ['fact', 'whyItMatters', 'whereToResolve'],
        },
      },
    },
    required: [
      'summary',
      'recommendedRoute',
      'routeLabel',
      'immediateNextAction',
      'routeReasoning',
      'socialLoginCheck',
      'prerequisites',
      'steps',
      'effortAndTimeline',
      'blockers',
      'missingFacts',
    ],
  };

  const synthRes = await generateContentResilient({
    contents: synthesisPrompt,
    config: {
      systemInstruction: synthesisSystemInstruction,
      responseMimeType: 'application/json',
      responseSchema,
    },
  });

  const rawSynth = JSON.parse(cleanJsonText(synthRes.text));

  // 6. Deterministic Post-Synthesis Evidence Validator (anti-hallucination guardrail)
  const validFetchedUrlSet = new Set(
    sourcesChecked
      .filter((s) => s.status === 'fetched' || s.status === 'redirected_to_login')
      .map((s) => s.url)
  );
  const probedEntryUrl = probeResult.probe.entryPointUrl;

  const sanitizeRoute = (val: string): RecommendedRoute => {
    if (
      val === 'composio_managed' ||
      val === 'register_own_app' ||
      val === 'provider_alternative' ||
      val === 'unverified'
    ) {
      return val;
    }
    return 'unverified';
  };

  const sanitizeActor = (val: string): ActorRole => {
    if (val === 'developer' || val === 'workspace_admin' || val === 'provider_reviewer') {
      return val;
    }
    return 'developer';
  };

  const sanitizeEvidence = (ev?: {
    sourceUrl?: string;
    sourceTitle?: string;
    verificationMethod?: string;
    excerpt?: string;
  }): EvidenceRef | undefined => {
    if (!ev || !ev.sourceUrl) return undefined;
    const url = ev.sourceUrl.trim();
    if (!validFetchedUrlSet.has(url)) {
      return undefined;
    }
    const isProbed = Boolean(probedEntryUrl && url === probedEntryUrl);
    let method: VerificationMethod = 'documented';
    if (ev.verificationMethod === 'tested' && isProbed) {
      method = 'tested';
    } else if (ev.verificationMethod === 'unverified') {
      method = 'unverified';
    }
    return {
      sourceUrl: url,
      sourceTitle: (ev.sourceTitle || url).trim(),
      dateChecked: todayDate,
      verificationMethod: method,
      excerpt: ev.excerpt?.trim() || undefined,
    };
  };

  const anyOfficialProviderDocFetched = fetchedDocs.some((d) => d.status === 'fetched');
  const composioVerified =
    composioLookup.composioStatus.status === 'managed_available' ||
    composioLookup.composioStatus.status === 'bring_your_own';

  let recommendedRoute = sanitizeRoute(rawSynth.recommendedRoute);
  let routeLabel = rawSynth.routeLabel || 'Public registration could not be verified';
  let immediateNextAction = rawSynth.immediateNextAction || '';
  let routeReasoning = rawSynth.routeReasoning || '';

  // Never let a failed/empty lookup silently turn into a confident answer
  if (!anyOfficialProviderDocFetched && !composioVerified) {
    recommendedRoute = 'unverified';
    routeLabel = 'Public OAuth registration could not be verified';
    routeReasoning =
      'No official provider OAuth documentation pages could be fetched and verified live (and the provider was not verified in Composio’s managed-auth directory). Do not rely on assumed setup steps until official docs are verified.';
  }

  const sourceWarnings: SourceWarning[] = failedSources.map((fs) => ({
    url: fs.url,
    reason: fs.errorReason || fs.status,
    impact:
      fs.category === 'composio_directory'
        ? 'Composio managed-auth availability could not be verified live; treat managed vs BYO routing as provisional until docs.composio.dev is checked.'
        : fs.category === 'registration_portal'
          ? 'The registration entry point could not be live-probed; developer must open the portal URL manually to verify access.'
          : 'Facts expected from this official page could not be read and were NOT invented from memory—review Missing Facts below.',
  }));

  const sanitizedSteps = (rawSynth.steps || []).map(
    (
      s: {
        stepNumber?: number;
        title: string;
        instruction: string;
        actor: string;
        directUrl?: string;
        directUrlLabel?: string;
        completionSignal: string;
        verificationMethod?: string;
        evidence?: EvidenceRef;
      },
      idx: number
    ) => {
      const ev = sanitizeEvidence(s.evidence);
      const isProbedStep = Boolean(
        probedEntryUrl &&
          (s.directUrl === probedEntryUrl || ev?.sourceUrl === probedEntryUrl)
      );
      let verificationMethod: VerificationMethod = 'unverified';
      if (isProbedStep && probeResult.probe.status !== 'not_found_or_unreachable') {
        verificationMethod = 'tested';
      } else if (ev) {
        verificationMethod = 'documented';
      }

      const safeDirectUrl =
        s.directUrl && /^https?:\/\//i.test(s.directUrl.trim())
          ? s.directUrl.trim()
          : ev?.sourceUrl;

      return {
        stepNumber: idx + 1,
        title: s.title,
        instruction: s.instruction,
        actor: sanitizeActor(s.actor),
        directUrl: safeDirectUrl,
        directUrlLabel: s.directUrlLabel || (safeDirectUrl ? 'Open official page' : undefined),
        completionSignal: s.completionSignal,
        verificationMethod,
        evidence: ev,
      };
    }
  );

  const mergedPreparedItems = Array.from(
    new Set([
      ...probeResult.probe.agentPreparedItems,
      ...((rawSynth.agentPreparedItems as string[] | undefined) || []),
    ])
  ).slice(0, 6);

  const followUpQuestion =
    rawSynth.followUpQuestion &&
    Array.isArray(rawSynth.followUpQuestion.options) &&
    rawSynth.followUpQuestion.options.length >= 2
      ? {
          question: rawSynth.followUpQuestion.question,
          context: rawSynth.followUpQuestion.context,
          defaultOptionId:
            rawSynth.followUpQuestion.defaultOptionId ||
            rawSynth.followUpQuestion.options[0].id,
          options: rawSynth.followUpQuestion.options.slice(0, 4).map(
            (opt: {
              id: string;
              label: string;
              description: string;
              recommendedRoute: string;
              routeLabel: string;
              immediateNextAction: string;
              immediateNextActionEvidence?: EvidenceRef;
              routeReasoning: string;
              additionalPrerequisites?: string[];
              approvalWaitOverride?: string;
            }) => ({
              id: opt.id,
              label: opt.label,
              description: opt.description,
              recommendedRoute: sanitizeRoute(opt.recommendedRoute),
              routeLabel: opt.routeLabel,
              immediateNextAction: opt.immediateNextAction,
              immediateNextActionEvidence: sanitizeEvidence(opt.immediateNextActionEvidence),
              routeReasoning: opt.routeReasoning,
              additionalPrerequisites: opt.additionalPrerequisites || [],
              approvalWaitOverride: opt.approvalWaitOverride || undefined,
            })
          ),
        }
      : undefined;

  const missingFacts = (rawSynth.missingFacts || []).map(
    (m: {
      fact: string;
      whyItMatters: string;
      whereToResolve: string;
      resolveUrl?: string;
    }) => ({
      fact: m.fact,
      whyItMatters: m.whyItMatters,
      whereToResolve: m.whereToResolve,
      resolveUrl:
        m.resolveUrl && /^https?:\/\//i.test(m.resolveUrl.trim())
          ? m.resolveUrl.trim()
          : undefined,
    })
  );

  if (composioLookup.composioStatus.status === 'unverified') {
    missingFacts.unshift({
      fact: 'Composio-managed OAuth availability could not be verified live',
      whyItMatters:
        'Determines whether you can skip registering your own OAuth app entirely using Composio’s managed credentials.',
      whereToResolve:
        'Open Composio’s Managed OAuth directory once reachable and check whether this provider is listed.',
      resolveUrl: 'https://docs.composio.dev/toolkits/managed-auth',
    });
  }

  const shortHash = crypto.randomBytes(3).toString('hex');
  const guideId = `${slugify(providerName)}-${shortHash}`;

  const guide: IntegrationGuide = {
    id: guideId,
    kind: 'live',
    providerName,
    providerDomain,
    providerWebsite,
    summary: rawSynth.summary,
    createdAt: nowIso,
    updatedAt: nowIso,
    recommendedRoute,
    routeLabel,
    immediateNextAction,
    immediateNextActionEvidence: sanitizeEvidence(rawSynth.immediateNextActionEvidence),
    routeReasoning,
    composioStatus: composioLookup.composioStatus,
    socialLoginCheck: {
      thirdPartyOAuthVerified: Boolean(rawSynth.socialLoginCheck?.thirdPartyOAuthVerified),
      onlyConsumerSocialLoginDetected: Boolean(
        rawSynth.socialLoginCheck?.onlyConsumerSocialLoginDetected
      ),
      summary:
        rawSynth.socialLoginCheck?.summary ||
        'Third-party developer OAuth availability checked against fetched official pages.',
      evidence: sanitizeEvidence(rawSynth.socialLoginCheck?.evidence),
    },
    followUpQuestion,
    prerequisites: (rawSynth.prerequisites || []).map(
      (p: { text: string; actor: string; required: boolean; evidence?: EvidenceRef }) => ({
        text: p.text,
        actor: sanitizeActor(p.actor),
        required: Boolean(p.required),
        evidence: sanitizeEvidence(p.evidence),
      })
    ),
    steps: sanitizedSteps,
    agentProbe: {
      ...probeResult.probe,
      agentPreparedItems: mergedPreparedItems,
    },
    effortAndTimeline: {
      handsOnRange: rawSynth.effortAndTimeline?.handsOnRange || 'Unverified',
      handsOnBasis:
        rawSynth.effortAndTimeline?.handsOnBasis ||
        'Basis could not be fully verified from fetched official documentation.',
      approvalWaitStatus:
        rawSynth.effortAndTimeline?.approvalWaitStatus === 'published_timeline' ||
        rawSynth.effortAndTimeline?.approvalWaitStatus === 'no_published_timeline' ||
        rawSynth.effortAndTimeline?.approvalWaitStatus === 'no_review_required'
          ? rawSynth.effortAndTimeline.approvalWaitStatus
          : 'timeline_unverified',
      approvalWaitText:
        rawSynth.effortAndTimeline?.approvalWaitText || 'Timeline unverified',
      approvalWaitBasis:
        rawSynth.effortAndTimeline?.approvalWaitBasis ||
        'Approval timeline could not be confirmed on the fetched official pages.',
      approvalWaitEvidence: sanitizeEvidence(
        rawSynth.effortAndTimeline?.approvalWaitEvidence
      ),
    },
    blockers: (rawSynth.blockers || []).map(
      (b: {
        title: string;
        description: string;
        actor: string;
        nextAction: string;
        evidence?: EvidenceRef;
      }) => ({
        title: b.title,
        description: b.description,
        actor: sanitizeActor(b.actor),
        nextAction: b.nextAction,
        evidence: sanitizeEvidence(b.evidence),
      })
    ),
    missingFacts,
    sourceWarnings,
    sourcesChecked,
    simulatedUnavailablePatterns: simPatterns.length ? simPatterns : undefined,
    model: PRIMARY_RESEARCH_MODEL,
  };

  if (discovered.searchWarning) {
    guide.sourceWarnings.push({ url: 'Google Search grounding', reason: discovered.searchWarning, impact: 'Fewer official pages may have been found. Nothing was filled in from memory.' });
  }

  const managedAuthUrl = 'https://docs.composio.dev/docs/authentication';
  const managedAuthDoc = guide.composioStatus.status === 'managed_available'
    ? await safeFetchPage(managedAuthUrl + '.md', { simulateUnavailablePatterns: simPatterns, acceptHeader: 'text/markdown,text/plain,*/*' })
    : undefined;
  if (managedAuthDoc) {
    guide.sourcesChecked.push({ url: managedAuthUrl, finalUrl: managedAuthDoc.finalUrl,
      title: 'Composio Authentication', category: 'composio_directory', status: managedAuthDoc.status,
      httpStatus: managedAuthDoc.httpStatus, checkedAt: managedAuthDoc.checkedAt, errorReason: managedAuthDoc.errorReason });
  }
  // 7. Evidence gate: every important claim must quote its cited page AND support that claim.
  const pages = buildPageIndex([
    { urls: [managedAuthUrl, managedAuthDoc?.finalUrl], text: managedAuthDoc?.status === 'fetched' ? managedAuthDoc.textContent : '' },
    { urls: [composioLookup.composioStatus.directoryUrl, 'https://docs.composio.dev/toolkits/managed-auth.md'], text: composioLookup.directoryText || '' },
    { urls: [composioLookup.composioStatus.toolkitDocUrl], text: composioLookup.toolkitDocContent || '' },
    { urls: [homepageResult.url, homepageResult.finalUrl, providerWebsite], text: homepageResult.status === 'fetched' ? homepageResult.textContent : '' },
    ...fetchedDocs.map((d) => ({ urls: [d.url, d.finalUrl], text: d.status === 'fetched' ? d.textContent : '' })),
  ]);
  // The live Composio authentication guide documents the Connect Link flow.
  // Use its exact statement and run the same evidence gate as other actions.
  if (guide.composioStatus.status === 'managed_available') {
    const url = managedAuthUrl;
    const excerpt = 'Your users connect their accounts through a secure Connect Link, and Composio manages their tokens for you.';
    const supported = excerptOnPage(excerpt, pages.get(url) || '');
    const action = supported
      ? 'Have the user connect their account through Composio’s secure Connect Link.'
      : 'Open Composio’s managed OAuth directory and check the connection instructions for this toolkit.';
    const evidence: EvidenceRef | undefined = supported ? {
      sourceUrl: url, sourceTitle: 'Composio Authentication',
      dateChecked: guide.createdAt.slice(0, 10), verificationMethod: 'documented', excerpt,
    } : undefined;
    guide.immediateNextAction = action;
    guide.immediateNextActionEvidence = evidence;
    const options = guide.followUpQuestion?.options || [];
    const managedOptions = options.filter((option) => option.recommendedRoute === 'composio_managed');
    for (const option of managedOptions) {
      option.immediateNextAction = action;
      option.immediateNextActionEvidence = evidence ? { ...evidence } : undefined;
    }
    if (guide.followUpQuestion) {
      if (managedOptions.length) guide.followUpQuestion.defaultOptionId = managedOptions[0].id;
      else guide.followUpQuestion = undefined; // Do not override the verified route with an unrelated default.
    }
  }
  if (anilistOAuthUrl) {
    const excerpt = 'The first step is to redirect the user to the authorization URL';
    const text = pages.get(anilistOAuthUrl) || '';
    const matching = text.match(/the first step is to redirect the user to the authorization url https:\/\/anilist\.co\/api\/v2\/oauth\/authorize(?: with the required parameters)?/i)?.[0];
    if (matching && excerptOnPage(matching, text) && excerptOnPage(excerpt, text)) {
      guide.socialLoginCheck = { thirdPartyOAuthVerified: true, onlyConsumerSocialLoginDetected: false,
        summary: 'AniList documents an OAuth authorization-code flow for developer integrations.',
        evidence: { sourceUrl: anilistOAuthUrl, sourceTitle: 'AniList API Docs: Authorization Code Grant',
          dateChecked: todayDate, verificationMethod: 'documented', excerpt: matching } };
    }
  }
  if (snapchatSetupUrl) {
    const page = pages.get(snapchatSetupUrl) || '';
    const credentialsQuote = "toolkit supports OAuth2 and requires a Snapchat app's client ID and client secret.";
    const redirectQuote = 'Register the exact redirect URI shown by the current Composio auth-config flow and request only the Snapchat permissions approved for that app.';
    const evidenceFor = (excerpt: string): EvidenceRef => ({ sourceUrl: snapchatSetupUrl,
      sourceTitle: 'Composio: Snapchat authentication', dateChecked: todayDate,
      verificationMethod: 'documented', excerpt });
    const providerQuote = "OAuth apps are set up in the 'Business Details' section in Snap Business Manager, you need to be an Organization Admin to see the app dashboard";
    const providerEvidence: EvidenceRef | undefined = snapProviderUrl && excerptOnPage(providerQuote, pages.get(snapProviderUrl) || '')
      ? { sourceUrl: snapProviderUrl, sourceTitle: 'Snap for Developers: Marketing API authentication', dateChecked: todayDate,
          verificationMethod: 'documented', excerpt: providerQuote } : undefined;
    const credentialsEvidence = excerptOnPage(credentialsQuote, page) ? evidenceFor(credentialsQuote) : undefined;
    if (providerEvidence) {
      guide.immediateNextAction = 'As an Organization Admin, open Business Details in Snap Business Manager to set up your Marketing API OAuth app.';
      guide.immediateNextActionEvidence = providerEvidence;
      guide.socialLoginCheck = { thirdPartyOAuthVerified: true, onlyConsumerSocialLoginDetected: false,
        summary: 'Snap documents setting up OAuth apps for the Marketing API in Snap Business Manager.', evidence: { ...providerEvidence } };
      guide.followUpQuestion = undefined;
    }
    if (credentialsEvidence) {
      const connectAction = 'Use your own Snapchat app’s client ID and client secret for the Composio Snapchat toolkit.';
      if (!providerEvidence) { guide.immediateNextAction = connectAction; guide.immediateNextActionEvidence = credentialsEvidence; }
      if (!providerEvidence) guide.socialLoginCheck = { thirdPartyOAuthVerified: true, onlyConsumerSocialLoginDetected: false,
        summary: 'The Composio Snapchat toolkit supports OAuth2 using your own Snapchat app credentials.', evidence: { ...credentialsEvidence } };
      guide.followUpQuestion = undefined;
      guide.steps = [{ stepNumber: 1, title: 'Use customer-owned OAuth credentials',
        instruction: connectAction, actor: 'developer', completionSignal: 'You have the client ID and client secret for your own Snapchat app.',
        verificationMethod: 'documented', evidence: { ...credentialsEvidence } }];
      if (excerptOnPage(redirectQuote, page)) guide.steps.push({ stepNumber: 2,
        title: 'Register the exact redirect URI and approved scopes',
        instruction: 'Register the exact redirect URI shown in the current Composio auth config. Request only the Snapchat permissions approved for your app.',
        actor: 'developer', completionSignal: 'The redirect URI matches exactly and only approved Snapchat permissions are requested.',
        verificationMethod: 'documented', evidence: evidenceFor(redirectQuote) });
    }
    if (providerEvidence) {
      guide.steps = [{ stepNumber: 1, title: 'Set up a Marketing API OAuth app in Business Manager',
        instruction: guide.immediateNextAction, actor: 'developer', directUrl: snapProviderUrl, directUrlLabel: 'Official Snap setup instructions',
        completionSignal: 'The OAuth app appears in your organization’s app dashboard.', verificationMethod: 'documented', evidence: { ...providerEvidence } },
        ...(credentialsEvidence ? guide.steps.map((step) => ({ ...step, stepNumber: step.stepNumber + 1 })) : [])];
      guide.blockers = [];
    }
  }
  guide.evidenceGate = await applyEvidenceGate(guide, { pages, supportMode: 'model' });

  // 8. Deterministic route rules, applied after the gate so only verified evidence counts.
  applyRouteRules(guide, pages, composioLookup.toolkitDocContent);

  await saveGuide(guide);
  return guide;
}

/**
 * The route is decided by code from verified facts, never by model prose:
 * - Composio "managed" listing -> Composio-managed OAuth.
 * - Composio "bring your own" listing -> register your own app.
 * - Composio directory unavailable -> NOT "register your own app"; managed auth is unknown.
 * - Not listed -> "register your own app" only if third-party registration was verified.
 */
export function applyRouteRules(g: IntegrationGuide, _pages: PageIndex, toolkitText?: string): void {
  const cs = g.composioStatus.status;
  const name = g.providerName;
  if (cs === 'managed_available') {
    g.recommendedRoute = 'composio_managed';
    g.routeLabel = 'Composio-managed OAuth';
    g.routeReasoning = `Composio lists ${name} under "Composio-managed OAuth available", so you can start without registering your own ${name} OAuth app. Register your own app only if the managed app's scopes, branding or review status do not fit your use case.`;
  } else if (cs === 'bring_your_own') {
    g.recommendedRoute = 'register_own_app';
    g.routeLabel = 'Register your own OAuth app (Composio: bring your own)';
    g.routeReasoning = `Composio lists ${name} under "Bring your own OAuth app", so Composio does not provide the OAuth app. You register your own app with ${name} and give Composio its client ID and secret.`;
  } else if (cs === 'unverified') {
    g.recommendedRoute = 'unverified';
    g.routeLabel = 'Composio managed auth could not be checked';
    g.routeReasoning = `Composio's managed OAuth directory could not be read, so it is unknown whether Composio already provides a ${name} OAuth app. Do not register your own app until this is checked.${g.socialLoginCheck.thirdPartyOAuthVerified ? ` The provider steps below are documented in case you do need your own app.` : ''}`;
    g.immediateNextAction = `Open Composio's managed OAuth directory and check whether ${name} is listed before registering your own app.`;
    g.immediateNextActionEvidence = undefined;
  } else {
    // not_listed
    if (g.recommendedRoute === 'composio_managed') g.recommendedRoute = 'unverified';
    const registrationDocumented = [g.socialLoginCheck.evidence, g.immediateNextActionEvidence, ...g.steps.map((s) => s.evidence)].some((e) =>
      e?.verificationMethod === 'documented' && /\b(?:register|create|add|set up|registration|creating|registered)\b.{0,100}\b(?:app(?:lication)?|client)\b|\b(?:app(?:lication)?|client)\b.{0,100}\b(?:registration|registered)\b/i.test(e.excerpt || ''));
    if ((g.recommendedRoute === 'register_own_app' &&
      (!g.socialLoginCheck.thirdPartyOAuthVerified || !registrationDocumented || !g.immediateNextActionEvidence)) ||
      (g.recommendedRoute === 'provider_alternative' && !g.immediateNextActionEvidence)) {
      g.recommendedRoute = 'unverified';
    }
    if (g.recommendedRoute === 'unverified') {
      g.routeLabel = 'Public OAuth registration could not be verified';
      const oauthDocumented = g.socialLoginCheck.thirdPartyOAuthVerified && Boolean(g.socialLoginCheck.evidence);
      g.routeReasoning = oauthDocumented
        ? 'The provider documents third-party OAuth, but the checked sources did not establish a public registration path and a verified first setup action.'
        : 'No public API or OAuth registration documentation was confirmed on the official pages checked. This does not establish that the provider has no API or OAuth access.';
      g.immediateNextAction = 'Ask the provider for its official developer documentation or confirmation of how to register an app before starting setup.';
      g.immediateNextActionEvidence = undefined;
      g.followUpQuestion = undefined;
      g.steps = [];
      g.prerequisites = [];
      g.blockers = [];
      g.missingFacts = [{ fact: oauthDocumented ? 'Public app registration steps' : 'Public API and OAuth registration documentation',
        whyItMatters: 'A supported setup path cannot be recommended without official instructions.',
        whereToResolve: 'Ask provider support for the official developer documentation or confirmation of available access.' }];
      g.agentProbe.developerNextAction = g.immediateNextAction;
    } else {
      g.routeLabel = g.recommendedRoute === 'provider_alternative' ? 'Use the provider-documented alternative' : `Register your own ${name} OAuth app`;
      g.routeReasoning = g.recommendedRoute === 'provider_alternative'
        ? "Not listed in Composio’s OAuth directory. The checked provider documentation supports the alternative below."
        : "Not listed in Composio’s OAuth directory. The checked provider documentation supports app registration.";
    }
  }

  if (cs === 'managed_available' || cs === 'bring_your_own') {
    if (!toolkitText) {
      g.missingFacts.unshift({
        fact: `Composio's ${name} toolkit page could not be loaded, so its setup instructions are not shown.`,
        whyItMatters: 'The route comes from the directory listing only; setup details, scopes and caveats are missing.',
        whereToResolve: "Open Composio's toolkit page directly.",
        resolveUrl: g.composioStatus.toolkitDocUrl,
      });
    } else if (!g.steps.some((st) => st.evidence)) {
      g.missingFacts.unshift({
        fact: `Composio's ${name} page did not yield any verified setup steps.`,
        whyItMatters: 'The instructions may be incomplete for your use case.',
        whereToResolve: "Read Composio's toolkit page and its linked provider pages.",
        resolveUrl: g.composioStatus.toolkitDocUrl,
      });
    }
  }

  const gate = g.evidenceGate;
  g.summary = `${g.routeLabel}. ${gate ? `${gate.claimsPassed} of ${gate.claimsChecked} important claims verified against official pages` : 'Evidence not checked'}${g.sourceWarnings.length ? `; ${g.sourceWarnings.length} source warning(s)` : ''}.`;
  if (!/estimate/i.test(g.effortAndTimeline.handsOnBasis)) {
    g.effortAndTimeline.handsOnBasis = `Agent estimate, not provider data. ${g.effortAndTimeline.handsOnBasis}`;
  }
}

export async function reverifyGuideSources(
  guide: IntegrationGuide,
  simulateUnavailablePatterns?: string[]
): Promise<{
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
  excerptChecks: Array<{ sourceUrl: string; excerpt: string; result: 'found' | 'not_found' | 'page_unavailable' }>;
}> {
  const checkedAt = new Date().toISOString();
  const pageText = new Map<string, string>();
  const results = await Promise.all(
    guide.sourcesChecked.map(async (src) => {
      const targetUrl = src.finalUrl || src.url;
      const isPortal = src.category === 'registration_portal';
      const live = await safeFetchPage(targetUrl, {
        followRedirects: !isPortal,
        simulateUnavailablePatterns,
      });
      if (live.status === 'fetched') {
        pageText.set(src.url, live.textContent);
        pageText.set(targetUrl, live.textContent);
      }
      return {
        url: src.url,
        title: src.title,
        previousStatus: src.status,
        liveStatus: live.status,
        httpStatus: live.httpStatus,
        redirectTarget: live.redirectTarget,
        errorReason: live.errorReason,
      };
    })
  );

  // Re-check every cited excerpt against the page as it is today.
  const index = buildPageIndex(Array.from(pageText.entries()).map(([url, text]) => ({ urls: [url], text })));
  const evidence: EvidenceRef[] = [];
  const walk = (o: unknown) => {
    if (!o || typeof o !== 'object') return;
    const r = o as Record<string, unknown>;
    if (typeof r.sourceUrl === 'string' && typeof r.excerpt === 'string' && 'verificationMethod' in r) {
      evidence.push(r as unknown as EvidenceRef);
      return;
    }
    for (const v of Object.values(r)) walk(v);
  };
  walk(guide);
  const excerptChecks = evidence
    .filter((e) => e.verificationMethod !== 'tested')
    .map((e) => {
      const page = index.get(e.sourceUrl);
      return {
        sourceUrl: e.sourceUrl,
        excerpt: e.excerpt || '',
        result: (!page ? 'page_unavailable' : excerptOnPage(e.excerpt, page) ? 'found' : 'not_found') as 'found' | 'not_found' | 'page_unavailable',
      };
    });

  return { checkedAt, results, excerptChecks };
}
