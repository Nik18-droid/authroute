// Evidence gate. Every important claim (next action, steps, prerequisites, blockers,
// third-party registration, approval timeline, follow-up next actions) must carry an excerpt that:
//   1. appears verbatim on the page it cites (checked by code against the fetched text), and
//   2. supports that specific claim (checked by a strict Gemini support check).
// A claim that fails either test loses its evidence, is marked unverified, and is listed in
// missingFacts with what the developer should check next. If the support check cannot run,
// the gate fails closed: nothing is shown as verified.

import { Type } from '@google/genai';
import type {
  EvidenceGateReport,
  EvidenceRef,
  GateFailure,
  IntegrationGuide,
  MissingFactItem,
} from '../shared/types.js';
import { generateContentResilient } from './geminiClient.js';

export const MIN_EXCERPT_CHARS = 20;

export function normalizeForMatch(s: string): string {
  return s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]+/g, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[‐-―−]/g, '-')
    .replace(/…/g, '...')
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when the excerpt (or each "..."-separated part, in order) is on the page. */
export function excerptOnPage(excerpt: string | undefined, normalizedPage: string): boolean {
  if (!excerpt) return false;
  const q = normalizeForMatch(excerpt).replace(/^["']|["']$/g, '');
  if (q.length < MIN_EXCERPT_CHARS) return false;
  const parts = q.split(/\s*(?:\.\.\.|\[\.\.\.\])\s*/).map((p) => p.trim()).filter((p) => p.length >= 8);
  if (parts.length === 0) return false;
  let from = 0;
  for (const p of parts) {
    const at = normalizedPage.indexOf(p, from);
    if (at < 0) return false;
    from = at + p.length;
  }
  return true;
}

export interface PageIndex {
  /** Keyed by every URL a page is known by (requested, final, Markdown variant). */
  get(url: string): string | undefined;
}

export function buildPageIndex(pages: Array<{ urls: Array<string | undefined>; text: string }>): PageIndex {
  const map = new Map<string, string>();
  const key = (u: string) => u.replace(/#.*$/, '').replace(/\/$/, '').replace(/\.md$/, '');
  for (const p of pages) {
    if (!p.text) continue;
    const n = normalizeForMatch(p.text);
    for (const u of p.urls) if (u) map.set(key(u), n);
  }
  return { get: (u: string) => map.get(key(u)) };
}

// ---- Claim collection -------------------------------------------------------------------------

interface ClaimRef {
  location: string;
  claim: string;
  get: () => EvidenceRef | undefined;
  set: (ev: EvidenceRef | undefined) => void;
  /** Observations from the agent's own probe are recorded facts, not page quotes. */
  isProbe?: boolean;
}

function collectClaims(g: IntegrationGuide): ClaimRef[] {
  const probeUrl = g.agentProbe?.entryPointUrl;
  const isProbe = (ev?: EvidenceRef) => Boolean(ev && probeUrl && ev.verificationMethod === 'tested' && ev.sourceUrl === probeUrl);
  const out: ClaimRef[] = [];
  out.push({
    location: 'Next action',
    claim: g.immediateNextAction,
    get: () => g.immediateNextActionEvidence,
    set: (ev) => (g.immediateNextActionEvidence = ev),
  });
  if (g.socialLoginCheck.thirdPartyOAuthVerified) out.push({
    location: 'Third-party registration check',
    claim: g.socialLoginCheck.summary,
    get: () => g.socialLoginCheck.evidence,
    set: (ev) => (g.socialLoginCheck.evidence = ev),
  });
  if (g.effortAndTimeline.approvalWaitStatus !== 'timeline_unverified') out.push({
    location: 'Approval timeline',
    claim: `${g.effortAndTimeline.approvalWaitText}. ${g.effortAndTimeline.approvalWaitBasis}`,
    get: () => g.effortAndTimeline.approvalWaitEvidence,
    set: (ev) => (g.effortAndTimeline.approvalWaitEvidence = ev),
  });
  g.prerequisites.forEach((p, i) =>
    out.push({ location: `Prerequisite ${i + 1}`, claim: p.text, get: () => p.evidence, set: (ev) => (p.evidence = ev) })
  );
  g.steps.forEach((s, i) =>
    out.push({
      location: `Step ${i + 1}`,
      claim: `${s.title}: ${s.instruction}`,
      get: () => s.evidence,
      set: (ev) => {
        s.evidence = ev;
        if (!ev) s.verificationMethod = 'unverified';
        else if (s.verificationMethod !== 'tested') s.verificationMethod = 'documented';
      },
      isProbe: isProbe(s.evidence),
    })
  );
  g.blockers.forEach((b, i) =>
    out.push({ location: `Blocker ${i + 1}`, claim: `${b.title}: ${b.description}`, get: () => b.evidence, set: (ev) => (b.evidence = ev) })
  );
  g.followUpQuestion?.options.forEach((o) =>
    out.push({
      location: `Follow-up answer "${o.label}"`,
      claim: o.immediateNextAction,
      get: () => o.immediateNextActionEvidence,
      set: (ev) => (o.immediateNextActionEvidence = ev),
    })
  );
  return out.filter((c) => c.claim && c.claim.trim());
}

// ---- Support check (Gemini, strict, batched) --------------------------------------------------

const SUPPORT_SYSTEM = `You are a strict fact checker. For each item you get a CLAIM and an EXCERPT copied from an official page.
Answer "supported": true ONLY if the excerpt by itself directly states the specific fact the claim relies on (the action, permission, requirement, reviewer, or timeline).
Answer false if the excerpt is about a different topic, a different section, a different product, is merely related, or if the claim adds specifics (numbers, durations, roles, URLs, requirements) that the excerpt does not state.
Judge only from the excerpt. Do not use outside knowledge.`;

async function supportCheck(items: Array<{ id: number; claim: string; excerpt: string }>): Promise<Map<number, { supported: boolean; reason: string }>> {
  const res = await generateContentResilient({
    contents: `Check each item.\n${JSON.stringify(items)}`,
    config: {
      systemInstruction: SUPPORT_SYSTEM,
      temperature: 0,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          results: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.INTEGER },
                supported: { type: Type.BOOLEAN },
                reason: { type: Type.STRING },
              },
              required: ['id', 'supported', 'reason'],
            },
          },
        },
        required: ['results'],
      },
    },
  });
  const parsed = JSON.parse(res.text || '{}') as { results?: Array<{ id: number; supported: boolean; reason: string }> };
  const out = new Map<number, { supported: boolean; reason: string }>();
  for (const r of parsed.results || []) out.set(Number(r.id), { supported: r.supported === true, reason: String(r.reason || '') });
  return out;
}

// ---- Gate ---------------------------------------------------------------------------------------

export interface GateOptions {
  pages: PageIndex;
  /** 'model' runs the Gemini support check; 'human' trusts excerpts reviewed by hand (ready guides). */
  supportMode: 'model' | 'human';
}

export async function applyEvidenceGate(g: IntegrationGuide, opts: GateOptions): Promise<EvidenceGateReport> {
  const claims = collectClaims(g);
  const failures: GateFailure[] = [];
  const pendingSupport: Array<{ id: number; ref: ClaimRef; ev: EvidenceRef }> = [];
  let passed = 0;

  const fail = (ref: ClaimRef, ev: EvidenceRef | undefined, reason: string) => {
    failures.push({ claim: ref.claim, location: ref.location, sourceUrl: ev?.sourceUrl, excerpt: ev?.excerpt, reason });
    ref.set(undefined);
  };

  claims.forEach((ref, idx) => {
    const ev = ref.get();
    if (!ev) {
      failures.push({ claim: ref.claim, location: ref.location, reason: 'No supporting excerpt was provided.' });
      ref.set(undefined);
      return;
    }
    if (ref.isProbe) {
      passed++; // recorded agent observation, shown as "tested" with the probe details
      return;
    }
    const page = opts.pages.get(ev.sourceUrl);
    if (!page) return fail(ref, ev, 'The cited page was not fetched in this run, so the excerpt cannot be checked.');
    if (!ev.excerpt || normalizeForMatch(ev.excerpt).length < MIN_EXCERPT_CHARS) return fail(ref, ev, 'Excerpt missing or too short to support a claim.');
    if (!excerptOnPage(ev.excerpt, page)) return fail(ref, ev, 'Excerpt was not found word for word on the cited page.');
    pendingSupport.push({ id: idx, ref, ev });
  });

  let supportMode: EvidenceGateReport['supportCheck'] = opts.supportMode;
  if (pendingSupport.length) {
    if (opts.supportMode === 'human') {
      for (const p of pendingSupport) {
        p.ev.supportCheckedBy = 'human';
        p.ref.set(p.ev);
        passed++;
      }
    } else {
      let verdicts: Map<number, { supported: boolean; reason: string }> | null = null;
      try {
        verdicts = await supportCheck(pendingSupport.map((p) => ({ id: p.id, claim: p.ref.claim, excerpt: p.ev.excerpt! })));
      } catch (err) {
        supportMode = 'unavailable';
        const why = err instanceof Error ? err.message : String(err);
        for (const p of pendingSupport) fail(p.ref, p.ev, `The support check could not run (${why}), so this claim is not shown as verified.`);
      }
      if (verdicts) {
        for (const p of pendingSupport) {
          const v = verdicts.get(p.id);
          if (v?.supported) {
            p.ev.supportCheckedBy = 'model';
            p.ev.verificationMethod = p.ev.verificationMethod === 'tested' ? 'tested' : 'documented';
            p.ref.set(p.ev);
            passed++;
          } else {
            fail(p.ref, p.ev, `Excerpt is on the page but does not support this specific claim${v?.reason ? `: ${v.reason}` : '.'}`);
          }
        }
      }
    }
  }

  // Consequences that must follow from failed evidence.
  if (!g.socialLoginCheck.evidence) g.socialLoginCheck.thirdPartyOAuthVerified = false;
  if (!g.effortAndTimeline.approvalWaitEvidence && g.effortAndTimeline.approvalWaitStatus !== 'timeline_unverified') {
    g.effortAndTimeline.approvalWaitStatus = 'timeline_unverified';
    g.effortAndTimeline.approvalWaitText = 'Timeline unverified';
    g.effortAndTimeline.approvalWaitBasis = 'No checked excerpt from an official page states the review or approval timeline.';
  }

  // Tell the developer exactly what to check next for each failed claim.
  const extra: MissingFactItem[] = failures.map((f) => ({
      fact: `Unverified (${f.location}): ${f.claim.slice(0, 220)}`,
      whyItMatters: f.reason,
      whereToResolve: f.sourceUrl ? 'Read the cited page and confirm this claim before relying on it.' : 'Find an official page that states this before relying on it.',
      resolveUrl: f.sourceUrl,
    }));
  g.missingFacts = [...g.missingFacts, ...extra];

  return { checkedAt: new Date().toISOString(), claimsChecked: claims.length, claimsPassed: passed, supportCheck: supportMode, failures };
}
