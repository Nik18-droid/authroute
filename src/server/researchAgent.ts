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
import { generateContentResilient } from './geminiClient.ts';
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

  // If the user typed a direct website URL or domain, resolve it directly without ambiguity
  const directUrl = looksLikeDomainOrUrl(query);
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

  // Bare provider name: use Gemini (with Google Search if quota allows, else standard disambiguation)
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
        tools: [{ googleSearch: {} }],
      },
    },
    { allowWithoutSearchOnQuota: true }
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

  const validCandidates = (parsed.candidates || [])
    .filter((c) => c && c.name && c.website)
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
    note: parsed.note || `Identified ${validCandidates[0].name} (${validCandidates[0].domain}).`,
  };
}

interface DiscoveredDocs {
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

  // Stage B: Optional Gemini Google Search enrichment (if direct discovery found < 3 high-signal OAuth URLs)
  const highSignalDirect = Array.from(scoredMap.values())
    .sort((a, b) => b.score - a.score)
    .filter((item) => item.score >= 30);

  let modelEntryPoint: string | undefined;

  if (highSignalDirect.length < 3) {
    try {
      const discoveryPrompt = `Find up to 5 real, official documentation URLs on ${rootDomain} (or its official developer portal) for "${providerName}" (${providerWebsite}) covering:
1. Third-party OAuth 2.0 app registration / authentication (NOT consumer "Sign in with Google")
2. Direct URL to the developer portal / OAuth app creation page (if one exists)
3. App review / marketplace / verification requirements (if any)

Return ONLY JSON (no markdown fences):
{
  "officialDocUrls": ["https://..."],
  "registrationEntryPointUrl": "https://... or empty string"
}`;

      const res = await generateContentResilient({
        contents: discoveryPrompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });
      const text = cleanJsonText(res.text);
      let parsed: { officialDocUrls?: string[]; registrationEntryPointUrl?: string } = {};
      try {
        parsed = JSON.parse(text);
      } catch {
        const m = text.match(/\{[\s\S]*\}/);
        if (m) parsed = JSON.parse(m[0]);
      }

      for (const u of parsed.officialDocUrls || []) {
        if (typeof u === 'string' && /^https?:\/\//i.test(u) && !u.includes('vertexaisearch')) {
          const clean = u.trim().replace(/#.*$/, '');
          scoredMap.set(clean, { href: clean, text: 'Search discovered', score: 80 });
        }
      }
      if (
        parsed.registrationEntryPointUrl &&
        /^https?:\/\//i.test(parsed.registrationEntryPointUrl.trim())
      ) {
        modelEntryPoint = parsed.registrationEntryPointUrl.trim();
      }
    } catch {
      // Search grounding unavailable or quota-limited; rely cleanly on direct live portal discovery
    }
  }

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
    modelEntryPoint ||
    extractRegistrationPortalFromText(
      validPortalPages.map((p) => p.textContent),
      discoveredLinks,
      rootDomain
    );

  return {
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
        status: looksLikePublicScreen ? 'inspected_public_screen' : 'stopped_at_signin',
        httpStatus: probeRes.httpStatus,
        observedFields,
        agentPreparedItems: [
          `Live-probed ${entryPointUrl} (HTTP ${probeRes.httpStatus}).`,
          ...(looksLikePublicScreen
            ? [`Inspected visible public form fields: ${observedFields.join(', ')}.`]
            : [
                'Verified portal shell is reachable; sign-in or interactive workspace session is required to create credentials.',
              ]),
        ],
        stoppedReason: looksLikePublicScreen
          ? 'Public setup screen was reachable and inspected, but creating and owning OAuth credentials requires the developer’s authenticated account.'
          : `Portal page loaded (HTTP ${probeRes.httpStatus}), but interactive OAuth app creation requires signing into an authenticated developer/admin account.`,
        developerNextAction: `Sign in at ${entryPointUrl} and create the OAuth app using the prepared checklist below.`,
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
  const providerName = input.providerName.trim();
  const providerDomain = input.providerDomain.trim().replace(/^www\./, '').toLowerCase();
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

  // 2. Discover official developer/OAuth docs directly via live portal/llms.txt crawling (+ optional search)
  const discovered = await discoverOfficialUrls(
    providerName,
    providerDomain,
    providerWebsite,
    homepageResult.status === 'fetched' ? homepageResult : null,
    simPatterns
  );

  // 3. Actually fetch every discovered official doc URL over HTTP in parallel
  const uniqueDocUrls = discovered.officialDocUrls.filter((u) => u !== providerWebsite);

  const fetchedDocs = await Promise.all(
    uniqueDocUrls.map((url) => {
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
      `--- SOURCE URL: ${composioLookup.composioStatus.toolkitDocUrl} (HTTP 200, Composio Toolkit Docs) ---\n${composioLookup.toolkitDocContent.slice(0, 4000)}`
    );
  }

  if (homepageResult.status === 'fetched') {
    succeededDocTexts.push(
      `--- SOURCE URL: ${homepageResult.url} (HTTP ${homepageResult.httpStatus}, Provider Homepage) ---\nTitle: ${homepageResult.title}\nConsumer-Social-Login-Only Signal: ${homepageResult.hasConsumerSocialLoginOnlyHint}\nExcerpt:\n${homepageResult.textContent.slice(0, 3000)}`
    );
  }

  for (const docRes of fetchedDocs) {
    if (docRes.status === 'fetched') {
      succeededDocTexts.push(
        `--- SOURCE URL: ${docRes.url} (HTTP ${docRes.httpStatus}, Official Doc) ---\nTitle: ${docRes.title}\nObserved Form Fields: ${docRes.formFields.join(', ') || 'none'}\nContent:\n${docRes.textContent.slice(0, 7500)}`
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
    required: ['sourceUrl', 'sourceTitle', 'verificationMethod'],
  };

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      summary: { type: Type.STRING },
      recommendedRoute: { type: Type.STRING },
      routeLabel: { type: Type.STRING },
      immediateNextAction: { type: Type.STRING },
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
  };

  await saveGuide(guide);
  return guide;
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
}> {
  const checkedAt = new Date().toISOString();
  const results = await Promise.all(
    guide.sourcesChecked.map(async (src) => {
      const targetUrl = src.finalUrl || src.url;
      const isPortal = src.category === 'registration_portal';
      const live = await safeFetchPage(targetUrl, {
        followRedirects: !isPortal,
        simulateUnavailablePatterns,
      });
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

  return { checkedAt, results };
}
