import dns from 'node:dns/promises';
import net from 'node:net';
import * as cheerio from 'cheerio';

const MAX_REDIRECTS = 5;
const FETCH_TIMEOUT_MS = 12000;
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB cap
// Full page text is kept so the evidence gate can check excerpts anywhere on the page.
// Prompts apply their own, smaller limits.
const MAX_TEXT_CHARS = 150000;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 168) return true; // private
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
  if (
    normalized.startsWith('fe8') ||
    normalized.startsWith('fe9') ||
    normalized.startsWith('fea') ||
    normalized.startsWith('feb')
  ) {
    return true; // link-local fe80::/10
  }
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice('::ffff:'.length);
    if (net.isIPv4(mapped)) {
      return isPrivateIPv4(mapped);
    }
  }
  return false;
}

function isBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  if (net.isIPv6(ip)) return isPrivateIPv6(ip);
  return true;
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Unsupported URL scheme: ${parsed.protocol}`);
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost')
  ) {
    throw new Error(`Blocked internal or local hostname: ${hostname}`);
  }

  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      throw new Error(`Blocked private or loopback IP address: ${hostname}`);
    }
    return parsed;
  }

  const records = await dns.lookup(hostname, { all: true });
  if (!records.length) {
    throw new Error(`DNS lookup returned no addresses for ${hostname}`);
  }
  for (const record of records) {
    if (isBlockedIp(record.address)) {
      throw new Error(`Resolved address for ${hostname} is in a blocked range`);
    }
  }

  return parsed;
}

export function matchesSimulatedUnavailable(
  url: string,
  patterns?: string[]
): string | null {
  if (!patterns || patterns.length === 0) return null;
  const lowerUrl = url.toLowerCase();
  for (const raw of patterns) {
    const pat = raw.trim().toLowerCase();
    if (!pat) continue;
    if (pat === '*' || pat === 'all' || lowerUrl.includes(pat)) {
      return raw.trim();
    }
  }
  return null;
}

export interface SafeFetchOptions {
  followRedirects?: boolean;
  simulateUnavailablePatterns?: string[];
  acceptHeader?: string;
}

export interface ParsedLink {
  href: string;
  text: string;
}

export interface SafeFetchResult {
  url: string;
  finalUrl: string;
  status: 'fetched' | 'redirected_to_login' | 'failed' | 'simulated_unavailable';
  httpStatus?: number;
  redirectTarget?: string;
  contentType?: string;
  title: string;
  textContent: string;
  excerpt: string;
  links: ParsedLink[];
  formFields: string[];
  hasLoginGate: boolean;
  hasConsumerSocialLoginOnlyHint: boolean;
  checkedAt: string;
  errorReason?: string;
}

function isLoginUrl(urlStr: string): boolean {
  const lower = urlStr.toLowerCase();
  return (
    /\/(login|signin|sign-in|sign_in|auth\/login|oauth\/authorize|servicelogin|accounts\.google\.com|sso|session\/new)/.test(
      lower
    ) || lower.includes('return_to=')
  );
}

function extractHtmlSignals(html: string, baseUrl: string) {
  const $ = cheerio.load(html);
  const title =
    $('title').first().text().replace(/\s+/g, ' ').trim() ||
    $('h1').first().text().replace(/\s+/g, ' ').trim() ||
    new URL(baseUrl).hostname;

  const links: ParsedLink[] = [];
  const seenHref = new Set<string>();
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href')?.trim();
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('javascript:')) {
      return;
    }
    try {
      const resolved = new URL(href, baseUrl).toString();
      if (!resolved.startsWith('http://') && !resolved.startsWith('https://')) return;
      if (seenHref.has(resolved)) return;
      seenHref.add(resolved);
      const text = $(el).text().replace(/\s+/g, ' ').trim().slice(0, 120);
      links.push({ href: resolved, text });
    } catch {
      // ignore invalid relative URLs
    }
  });

  const formFields: string[] = [];
  const seenFields = new Set<string>();
  $('form input, form select, form textarea').each((_, el) => {
    const type = ($(el).attr('type') || 'text').toLowerCase();
    if (['hidden', 'submit', 'button', 'csrf'].includes(type)) return;
    const id = $(el).attr('id');
    const name = $(el).attr('name');
    const aria = $(el).attr('aria-label');
    const placeholder = $(el).attr('placeholder');
    let labelText = '';
    if (id) {
      labelText = $(`label[for="${id.replace(/"/g, '')}"]`).text().replace(/\s+/g, ' ').trim();
    }
    const descriptor = labelText || aria || placeholder || name || '';
    if (descriptor && !seenFields.has(descriptor.toLowerCase())) {
      seenFields.add(descriptor.toLowerCase());
      formFields.push(descriptor.slice(0, 80));
    }
  });

  // Remove noise before extracting body prose
  $('script, style, noscript, svg, iframe').remove();
  const mainContainer = $('main, article, [role="main"]').first();
  const rawText = (mainContainer.length ? mainContainer.text() : $('body').text())
    .replace(/\s+/g, ' ')
    .trim();

  const lowerText = rawText.toLowerCase();
  const hasPasswordField = formFields.some((f) => /password/i.test(f));
  const hasLoginPhrase =
    /\b(sign in to continue|log in to your account|sign in to your account|create an account to continue)\b/i.test(
      rawText
    );
  const hasLoginGate = hasPasswordField && hasLoginPhrase && rawText.length < 4000;

  const mentionsSocialLogin =
    /\b(sign in with google|continue with google|log in with google|sign in with apple|continue with microsoft)\b/i.test(
      lowerText
    );
  const mentionsDevOAuth =
    /\b(oauth\s*2\.0|client_id|client secret|redirect_uri|authorization_code|register.*app|developer portal|oauth apps?)\b/i.test(
      lowerText
    );

  return {
    title,
    textContent: rawText.slice(0, MAX_TEXT_CHARS),
    excerpt: rawText.slice(0, 420),
    links: links.slice(0, 120),
    formFields: formFields.slice(0, 25),
    hasLoginGate,
    hasConsumerSocialLoginOnlyHint: mentionsSocialLogin && !mentionsDevOAuth,
  };
}

export async function safeFetchPage(
  rawUrl: string,
  options: SafeFetchOptions = {}
): Promise<SafeFetchResult> {
  const checkedAt = new Date().toISOString();
  const followRedirects = options.followRedirects ?? true;

  const matchedSim = matchesSimulatedUnavailable(rawUrl, options.simulateUnavailablePatterns);
  if (matchedSim) {
    return {
      url: rawUrl,
      finalUrl: rawUrl,
      status: 'simulated_unavailable',
      httpStatus: 503,
      title: rawUrl,
      textContent: '',
      excerpt: '',
      links: [],
      formFields: [],
      hasLoginGate: false,
      hasConsumerSocialLoginOnlyHint: false,
      checkedAt,
      errorReason: `Simulated source unavailability matched "${matchedSim}" (HTTP 503).`,
    };
  }

  let currentUrl = rawUrl;
  let hops = 0;

  try {
    while (hops <= MAX_REDIRECTS) {
      const parsed = await assertSafePublicUrl(currentUrl);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

      let response: Response;
      try {
        response = await fetch(parsed.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (compatible; AuthRouteResearchAgent/1.0; +https://docs.composio.dev)',
            Accept:
              options.acceptHeader ||
              'text/markdown,text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });
      } finally {
        clearTimeout(timer);
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          return {
            url: rawUrl,
            finalUrl: currentUrl,
            status: 'failed',
            httpStatus: response.status,
            title: currentUrl,
            textContent: '',
            excerpt: '',
            links: [],
            formFields: [],
            hasLoginGate: false,
            hasConsumerSocialLoginOnlyHint: false,
            checkedAt,
            errorReason: `HTTP ${response.status} redirect with no Location header.`,
          };
        }

        const nextUrl = new URL(location, currentUrl).toString();
        const simNext = matchesSimulatedUnavailable(nextUrl, options.simulateUnavailablePatterns);
        if (simNext) {
          return {
            url: rawUrl,
            finalUrl: nextUrl,
            status: 'simulated_unavailable',
            httpStatus: 503,
            title: rawUrl,
            textContent: '',
            excerpt: '',
            links: [],
            formFields: [],
            hasLoginGate: false,
            hasConsumerSocialLoginOnlyHint: false,
            checkedAt,
            errorReason: `Simulated source unavailability on redirect target matched "${simNext}" (HTTP 503).`,
          };
        }

        if (!followRedirects || isLoginUrl(nextUrl)) {
          return {
            url: rawUrl,
            finalUrl: currentUrl,
            status: isLoginUrl(nextUrl) ? 'redirected_to_login' : 'fetched',
            httpStatus: response.status,
            redirectTarget: nextUrl,
            title: currentUrl,
            textContent: '',
            excerpt: `HTTP ${response.status} redirect to ${nextUrl}`,
            links: [],
            formFields: [],
            hasLoginGate: isLoginUrl(nextUrl),
            hasConsumerSocialLoginOnlyHint: false,
            checkedAt,
          };
        }

        currentUrl = nextUrl;
        hops += 1;
        continue;
      }

      if (response.status === 401 || response.status === 403) {
        return {
          url: rawUrl,
          finalUrl: currentUrl,
          status: response.status === 401 ? 'redirected_to_login' : 'failed',
          httpStatus: response.status,
          title: currentUrl,
          textContent: '',
          excerpt: '',
          links: [],
          formFields: [],
          hasLoginGate: response.status === 401,
          hasConsumerSocialLoginOnlyHint: false,
          checkedAt,
          errorReason: `HTTP ${response.status} (${response.status === 401 ? 'Authentication required' : 'Access forbidden / bot-protected'})`,
        };
      }

      if (!response.ok) {
        return {
          url: rawUrl,
          finalUrl: currentUrl,
          status: 'failed',
          httpStatus: response.status,
          title: currentUrl,
          textContent: '',
          excerpt: '',
          links: [],
          formFields: [],
          hasLoginGate: false,
          hasConsumerSocialLoginOnlyHint: false,
          checkedAt,
          errorReason: `HTTP ${response.status} ${response.statusText || 'Error'}`,
        };
      }

      const contentType = response.headers.get('content-type') || 'text/plain';
      const arrayBuffer = await response.arrayBuffer();
      const slice =
        arrayBuffer.byteLength > MAX_BODY_BYTES
          ? arrayBuffer.slice(0, MAX_BODY_BYTES)
          : arrayBuffer;
      const bodyText = new TextDecoder('utf-8', { fatal: false }).decode(slice);

      if (contentType.includes('text/html') || bodyText.trimStart().startsWith('<!')) {
        const extracted = extractHtmlSignals(bodyText, currentUrl);
        return {
          url: rawUrl,
          finalUrl: currentUrl,
          status: extracted.hasLoginGate ? 'redirected_to_login' : 'fetched',
          httpStatus: response.status,
          contentType,
          ...extracted,
          checkedAt,
        };
      }

      // Markdown or plain text
      const firstHeading = bodyText.match(/^#\s+(.+)$/m)?.[1]?.trim();
      const cleanText = bodyText.slice(0, MAX_TEXT_CHARS);
      const mdLinks: ParsedLink[] = [];
      for (const m of cleanText.matchAll(/(?<!!)\[([^\]]{0,200})\]\(([^)\s]+)\)/g)) {
        try {
          const abs = new URL(m[2], currentUrl);
          if (abs.protocol === 'https:' || abs.protocol === 'http:') {
            abs.hash = '';
            mdLinks.push({ href: abs.toString(), text: m[1].replace(/[*_`]/g, '').trim().slice(0, 120) });
          }
        } catch {
          // ignore malformed link
        }
      }
      return {
        url: rawUrl,
        finalUrl: currentUrl,
        status: 'fetched',
        httpStatus: response.status,
        contentType,
        title: firstHeading || new URL(currentUrl).hostname,
        textContent: cleanText,
        excerpt: cleanText.replace(/\s+/g, ' ').slice(0, 420),
        links: mdLinks.slice(0, 200),
        formFields: [],
        hasLoginGate: false,
        hasConsumerSocialLoginOnlyHint: false,
        checkedAt,
      };
    }

    return {
      url: rawUrl,
      finalUrl: currentUrl,
      status: 'failed',
      title: rawUrl,
      textContent: '',
      excerpt: '',
      links: [],
      formFields: [],
      hasLoginGate: false,
      hasConsumerSocialLoginOnlyHint: false,
      checkedAt,
      errorReason: `Exceeded maximum redirects (${MAX_REDIRECTS}).`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      url: rawUrl,
      finalUrl: currentUrl,
      status: 'failed',
      title: rawUrl,
      textContent: '',
      excerpt: '',
      links: [],
      formFields: [],
      hasLoginGate: false,
      hasConsumerSocialLoginOnlyHint: false,
      checkedAt,
      errorReason: message.includes('aborted') ? `Request timed out after ${FETCH_TIMEOUT_MS}ms` : message,
    };
  }
}
