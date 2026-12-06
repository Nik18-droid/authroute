import type { ComposioAuthStatus, ComposioSecondaryToolkit, SourceRecord } from '../shared/types.ts';
import { safeFetchPage, type ParsedLink } from './safeFetch.ts';

const COMPOSIO_DIRECTORY_HTML_URL = 'https://docs.composio.dev/toolkits/managed-auth';
const COMPOSIO_DIRECTORY_MD_URL = 'https://docs.composio.dev/toolkits/managed-auth.md';

interface ParsedToolkitEntry {
  name: string;
  slug: string;
  docPath: string;
  docUrl: string;
  managed: boolean;
}

interface DirectoryCache {
  fetchedAt: number;
  checkedAt: string;
  entries: ParsedToolkitEntry[];
  managedCount: number;
  byoCount: number;
}

let directoryCache: DirectoryCache | null = null;
let directoryTextCache = '';
const CACHE_TTL_MS = 10 * 60 * 1000;

function parseManagedAuthMarkdown(md: string): {
  entries: ParsedToolkitEntry[];
  managedCount: number;
  byoCount: number;
} {
  const entries: ParsedToolkitEntry[] = [];
  let section: 'none' | 'managed' | 'byo' = 'none';
  let managedCount = 0;
  let byoCount = 0;

  for (const rawLine of md.split('\n')) {
    const line = rawLine.trim();
    if (line.startsWith('## ')) {
      const lower = line.toLowerCase();
      if (lower.includes('composio-managed oauth available')) {
        section = 'managed';
      } else if (lower.includes('bring your own oauth app')) {
        section = 'byo';
      } else {
        section = 'none';
      }
      continue;
    }

    if (section === 'none' || !line.startsWith('|')) continue;
    // Match markdown row: | [GitHub](/toolkits/github.md) | `GITHUB` |
    const match = line.match(/^\|\s*\[([^\]]+)\]\(([^)]+)\)\s*\|\s*`([^`]+)`\s*\|/);
    if (!match) continue;
    const [, name, docPath, slug] = match;
    const cleanHtmlPath = docPath.replace(/\.md$/, '');
    const docUrl = docPath.startsWith('http')
      ? cleanHtmlPath
      : `https://docs.composio.dev${cleanHtmlPath.startsWith('/') ? '' : '/'}${cleanHtmlPath}`;
    entries.push({
      name: name.trim(),
      slug: slug.trim(),
      docPath: docPath.trim(),
      docUrl,
      managed: section === 'managed',
    });
    if (section === 'managed') managedCount += 1;
    else byoCount += 1;
  }

  return { entries, managedCount, byoCount };
}

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export async function lookupComposioManagedAuth(
  providerName: string,
  providerDomain: string,
  simulateUnavailablePatterns?: string[]
): Promise<{
  composioStatus: ComposioAuthStatus;
  sources: SourceRecord[];
  toolkitDocContent?: string;
  toolkitLinks?: ParsedLink[];
  directoryText?: string;
}> {
  const sources: SourceRecord[] = [];
  const checkedAt = new Date().toISOString();

  // If simulating unavailability, bypass cache so QA tests always hit safeFetchPage
  const bypassCache = Boolean(simulateUnavailablePatterns && simulateUnavailablePatterns.length > 0);
  const cacheValid =
    !bypassCache && directoryCache && Date.now() - directoryCache.fetchedAt < CACHE_TTL_MS;

  let entries: ParsedToolkitEntry[] = [];
  let directoryTextForGate = '';
  let dirCheckedAt = checkedAt;

  if (cacheValid && directoryCache) {
    entries = directoryCache.entries;
    directoryTextForGate = directoryTextCache;
    dirCheckedAt = directoryCache.checkedAt;
    sources.push({
      url: COMPOSIO_DIRECTORY_HTML_URL,
      finalUrl: COMPOSIO_DIRECTORY_MD_URL,
      title: 'Composio Managed OAuth Apps Directory',
      category: 'composio_directory',
      status: 'fetched',
      httpStatus: 200,
      checkedAt: dirCheckedAt,
      excerpt: `Loaded ${directoryCache.managedCount} Composio-managed OAuth toolkits and ${directoryCache.byoCount} Bring-your-own OAuth toolkits from Composio's live managed-auth directory.`,
    });
  } else {
    const res = await safeFetchPage(COMPOSIO_DIRECTORY_MD_URL, {
      simulateUnavailablePatterns,
      acceptHeader: 'text/markdown,text/plain,*/*',
    });

    if (res.status !== 'fetched') {
      sources.push({
        url: COMPOSIO_DIRECTORY_HTML_URL,
        finalUrl: res.finalUrl,
        title: 'Composio Managed OAuth Apps Directory',
        category: 'composio_directory',
        status: res.status,
        httpStatus: res.httpStatus,
        checkedAt: res.checkedAt,
        errorReason: res.errorReason || 'Could not fetch Composio managed OAuth directory.',
      });

      return {
        composioStatus: {
          status: 'unverified',
          directoryUrl: COMPOSIO_DIRECTORY_HTML_URL,
          checkedAt: res.checkedAt,
          note: 'Could not verify whether Composio offers a managed OAuth app because the Composio managed-auth directory could not be fetched.',
          errorReason: res.errorReason,
        },
        sources,
      };
    }

    const parsed = parseManagedAuthMarkdown(res.textContent);
    directoryTextForGate = res.textContent;
    if (!bypassCache) directoryTextCache = res.textContent;
    entries = parsed.entries;
    dirCheckedAt = res.checkedAt;
    if (!bypassCache && entries.length > 0) {
      directoryCache = {
        fetchedAt: Date.now(),
        checkedAt: dirCheckedAt,
        entries,
        managedCount: parsed.managedCount,
        byoCount: parsed.byoCount,
      };
    }

    sources.push({
      url: COMPOSIO_DIRECTORY_HTML_URL,
      finalUrl: COMPOSIO_DIRECTORY_MD_URL,
      title: 'Composio Managed OAuth Apps Directory',
      category: 'composio_directory',
      status: 'fetched',
      httpStatus: res.httpStatus,
      checkedAt: dirCheckedAt,
      excerpt: `Verified live: ${parsed.managedCount} toolkits under "Composio-managed OAuth available" and ${parsed.byoCount} toolkits under "Bring your own OAuth app".`,
    });
  }

  const nameNorm = normalizeToken(providerName);
  const domainRoot = normalizeToken(providerDomain.replace(/^www\./i, '').split('.')[0] || '');

  const exactMatches = entries.filter((e) => {
    const eName = normalizeToken(e.name);
    const eSlug = normalizeToken(e.slug);
    return (
      eName === nameNorm ||
      eSlug === nameNorm ||
      (domainRoot.length >= 3 && (eName === domainRoot || eSlug === domainRoot))
    );
  });

  // Also detect related toolkits (e.g., Slack + Slackbot, Linear + Linear MCP)
  const relatedMatches = entries.filter((e) => {
    const eName = normalizeToken(e.name);
    const eSlug = normalizeToken(e.slug);
    if (exactMatches.includes(e)) return false;
    if (nameNorm.length < 4) return false;
    return (
      (eName.startsWith(nameNorm) || eSlug.startsWith(nameNorm)) &&
      !eSlug.endsWith('mcp')
    );
  });

  // Exact matches only. A prefix match ("Google" -> "Google Ads") could send a developer to the
  // wrong toolkit, so related toolkits are only listed as secondary, never used as the route.
  const primary = exactMatches.find((m) => m.managed) || exactMatches[0] || undefined;

  const secondaryToolkits: ComposioSecondaryToolkit[] = [...exactMatches, ...relatedMatches]
    .filter((m) => m !== primary)
    .slice(0, 4)
    .map((m) => ({
      name: m.name,
      slug: m.slug,
      docUrl: m.docUrl,
      managed: m.managed,
    }));

  if (!primary) {
    return {
      composioStatus: {
        status: 'not_listed',
        directoryUrl: COMPOSIO_DIRECTORY_HTML_URL,
        checkedAt: dirCheckedAt,
        note: `"${providerName}" was not found in Composio's OAuth managed-auth catalog (checked both the Composio-managed and Bring-your-own OAuth tables). If this provider supports OAuth, you will need to register your own OAuth app or verify custom auth support.`,
      },
      sources,
    };
  }

  // Fetch the toolkit's specific markdown doc for richer evidence (auth schemes, caveats)
  let toolkitDocContent: string | undefined;
  let toolkitLinks: ParsedLink[] = [];
  const toolkitMdUrl = primary.docPath.startsWith('http')
    ? primary.docPath
    : `https://docs.composio.dev${primary.docPath.startsWith('/') ? '' : '/'}${primary.docPath}`;

  const tkRes = await safeFetchPage(toolkitMdUrl, {
    simulateUnavailablePatterns,
    acceptHeader: 'text/markdown,text/plain,*/*',
  });

  if (tkRes.status === 'fetched') {
    // Keep ALL setup instructions (FAQ, own-app steps, scopes). Only the long per-tool
    // reference that starts at "## Tools" is dropped.
    const cut = tkRes.textContent.search(/^##\s+(Tools|Triggers)\s*$/m);
    toolkitDocContent = cut > 0 ? tkRes.textContent.slice(0, cut) : tkRes.textContent;
    toolkitLinks = tkRes.links;
    sources.push({
      url: primary.docUrl,
      finalUrl: toolkitMdUrl,
      title: `Composio Toolkit Docs: ${primary.name} (${primary.slug})`,
      category: 'composio_directory',
      status: 'fetched',
      httpStatus: tkRes.httpStatus,
      checkedAt: tkRes.checkedAt,
      excerpt: tkRes.excerpt,
    });
  } else {
    sources.push({
      url: primary.docUrl,
      finalUrl: toolkitMdUrl,
      title: `Composio Toolkit Docs: ${primary.name} (${primary.slug})`,
      category: 'composio_directory',
      status: tkRes.status,
      httpStatus: tkRes.httpStatus,
      checkedAt: tkRes.checkedAt,
      errorReason: tkRes.errorReason,
    });
  }

  return {
    composioStatus: {
      status: primary.managed ? 'managed_available' : 'bring_your_own',
      toolkitName: primary.name,
      toolkitSlug: primary.slug,
      toolkitDocUrl: primary.docUrl,
      secondaryToolkits: secondaryToolkits.length ? secondaryToolkits : undefined,
      directoryUrl: COMPOSIO_DIRECTORY_HTML_URL,
      checkedAt: dirCheckedAt,
      note: primary.managed
        ? `Listed under "Composio-managed OAuth available" as ${primary.name} (${primary.slug}).`
        : `Listed under "Bring your own OAuth app" as ${primary.name} (${primary.slug}). Composio does not provide the OAuth app for this toolkit.`,
    },
    sources,
    toolkitDocContent,
    toolkitLinks,
    directoryText: directoryTextForGate,
  };
}
