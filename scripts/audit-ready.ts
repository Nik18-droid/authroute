// Re-checks every excerpt in the ready guides against the live page it cites.
// Usage: npm run audit:ready   (exit code 1 if any excerpt is missing from its page)
import { READY_GUIDES } from '../src/server/readyGuides.js';
import { safeFetchPage } from '../src/server/safeFetch.js';
import { buildPageIndex, excerptOnPage } from '../src/server/evidenceGate.js';
import type { EvidenceRef } from '../src/shared/types.js';

const items: Array<{ guide: string; ev: EvidenceRef }> = [];
const walk = (o: unknown, guide: string) => {
  if (!o || typeof o !== 'object') return;
  const r = o as Record<string, unknown>;
  if (typeof r.sourceUrl === 'string' && 'verificationMethod' in r) {
    if (r.verificationMethod === 'tested') return; // agent observations, not page quotes
    items.push({ guide, ev: r as unknown as EvidenceRef });
    return;
  }
  for (const v of Object.values(r)) walk(v, guide);
};
for (const g of READY_GUIDES) walk({ ...g, sourcesChecked: undefined, qaVerificationNotes: undefined }, g.id);

const urls = [...new Set(items.map((i) => i.ev.sourceUrl))];
const pages = await Promise.all(urls.map(async (u) => ({ u, r: await safeFetchPage(u, {}) })));
const index = buildPageIndex(pages.map(({ u, r }) => ({ urls: [u, r.finalUrl], text: r.status === 'fetched' ? r.textContent : '' })));
let bad = 0;
for (const { guide, ev } of items) {
  const page = index.get(ev.sourceUrl);
  const res = !page ? 'PAGE_UNAVAILABLE' : excerptOnPage(ev.excerpt, page) ? 'FOUND' : 'NOT_FOUND';
  if (res !== 'FOUND') bad++;
  console.log(`${res.padEnd(16)} ${guide.padEnd(12)} ${ev.sourceUrl}\n${''.padEnd(17)}"${(ev.excerpt || '').slice(0, 110)}"`);
}
for (const { u, r } of pages) if (r.status !== 'fetched') console.log(`page ${u}: ${r.status} ${r.errorReason || ''}`);
console.log(`\n${items.length - bad}/${items.length} excerpts found word for word on their cited pages (${urls.length} pages).`);
process.exit(bad ? 1 : 0);
