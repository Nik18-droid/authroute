import fs from 'node:fs/promises';
import path from 'node:path';
import type { GuideSummaryItem, IntegrationGuide } from '../shared/types.ts';
import { READY_GUIDES } from './readyGuides.ts';

const GUIDE_ID_REGEX = /^[a-z0-9][a-z0-9-]{1,72}$/;

const BASE_DATA_DIR = path.resolve(process.cwd(), process.env.DATA_DIR || 'data');
const STORE_FILE = path.resolve(BASE_DATA_DIR, 'guides.json');

if (!STORE_FILE.startsWith(BASE_DATA_DIR + path.sep)) {
  throw new Error('Invalid DATA_DIR path configuration.');
}

let guidesMap = new Map<string, IntegrationGuide>();
let initialized = false;
let writeQueue: Promise<void> = Promise.resolve();

export function isValidGuideId(id: string): boolean {
  return GUIDE_ID_REGEX.test(id);
}

async function persistToDisk(): Promise<void> {
  await fs.mkdir(BASE_DATA_DIR, { recursive: true });
  const payload = JSON.stringify(
    {
      version: 1,
      updatedAt: new Date().toISOString(),
      guides: Array.from(guidesMap.values()),
    },
    null,
    2
  );
  const tmpFile = path.resolve(BASE_DATA_DIR, `guides.${process.pid}.${Date.now()}.tmp`);
  if (!tmpFile.startsWith(BASE_DATA_DIR + path.sep)) {
    throw new Error('Unsafe temp file path.');
  }
  await fs.writeFile(tmpFile, payload, 'utf8');
  await fs.rename(tmpFile, STORE_FILE);
}

export async function initStore(): Promise<void> {
  if (initialized) return;
  await fs.mkdir(BASE_DATA_DIR, { recursive: true });

  // Seed ready guides first
  for (const ready of READY_GUIDES) {
    guidesMap.set(ready.id, ready);
  }

  // Merge any persisted guides from disk (keeping ready guides up to date while preserving generated guides)
  try {
    const raw = await fs.readFile(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as { guides?: IntegrationGuide[] };
    if (Array.isArray(parsed.guides)) {
      for (const g of parsed.guides) {
        if (g && typeof g.id === 'string' && isValidGuideId(g.id)) {
          if (g.kind === 'live') {
            guidesMap.set(g.id, g);
          }
        }
      }
    }
  } catch {
    // First boot: persist seeded store
    await persistToDisk();
  }

  initialized = true;
}

export async function listGuideSummaries(): Promise<GuideSummaryItem[]> {
  await initStore();
  return Array.from(guidesMap.values())
    .sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'ready' ? -1 : 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    })
    .map((g) => ({
      id: g.id,
      kind: g.kind,
      providerName: g.providerName,
      providerDomain: g.providerDomain,
      recommendedRoute: g.recommendedRoute,
      routeLabel: g.routeLabel,
      composioManagedStatus: g.composioStatus.status,
      sourcesFetchedCount: g.sourcesChecked.filter(
        (s) => s.status === 'fetched' || s.status === 'redirected_to_login'
      ).length,
      sourcesFailedCount: g.sourcesChecked.filter(
        (s) => s.status === 'failed' || s.status === 'simulated_unavailable'
      ).length,
      updatedAt: g.updatedAt,
    }));
}

export async function getGuideById(id: string): Promise<IntegrationGuide | null> {
  await initStore();
  if (!isValidGuideId(id)) return null;
  return guidesMap.get(id) ?? null;
}

export async function findReadyGuideMatch(query: string): Promise<IntegrationGuide | null> {
  await initStore();
  const normalized = query.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
  const compact = normalized.replace(/[^a-z0-9]/g, '');

  for (const ready of READY_GUIDES) {
    const nameCompact = ready.providerName.toLowerCase().replace(/[^a-z0-9]/g, '');
    const domain = ready.providerDomain.toLowerCase();
    if (
      compact === nameCompact ||
      compact === ready.id.replace(/[^a-z0-9]/g, '') ||
      normalized === domain ||
      (ready.id === 'google-drive' && (compact === 'gdrive' || compact === 'googledrive')) ||
      (ready.id === 'slack' && compact === 'slackbot')
    ) {
      return guidesMap.get(ready.id) ?? ready;
    }
  }
  return null;
}

export async function saveGuide(guide: IntegrationGuide): Promise<IntegrationGuide> {
  await initStore();
  if (!isValidGuideId(guide.id)) {
    throw new Error(`Invalid guide ID: ${guide.id}`);
  }
  guidesMap.set(guide.id, guide);
  writeQueue = writeQueue.then(() => persistToDisk()).catch((err) => {
    console.error('[store] Failed to persist guides:', err);
  });
  await writeQueue;
  return guide;
}
