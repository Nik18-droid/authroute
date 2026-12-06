// Express API routes, shared by the local/AI Studio server (server.ts) and Vercel (api/index.ts).
import express from 'express';
import { z } from 'zod';
import {
  generateLiveGuide,
  identifyProvider,
  reverifyGuideSources,
} from './researchAgent.ts';
import {
  getGuideById,
  isValidGuideId,
  listGuideSummaries,
} from './store.ts';

const identifyBodySchema = z.object({
  query: z.string().trim().min(1).max(200),
  bypassLibrary: z.boolean().optional(),
  simulateUnavailablePatterns: z.array(z.string().max(200)).max(5).optional(),
});

const generateBodySchema = z.object({
  providerName: z.string().trim().min(1).max(120),
  providerDomain: z.string().trim().min(2).max(160),
  providerWebsite: z.string().trim().min(4).max(300),
  useCaseHint: z.string().trim().max(300).optional(),
  simulateUnavailablePatterns: z.array(z.string().max(200)).max(5).optional(),
});

const verifySourcesSchema = z.object({
  simulateUnavailablePatterns: z.array(z.string().max(200)).max(5).optional(),
});

export function createApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  // Minimal healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // List ready guides + saved generated guides
  app.get('/api/guides', async (_req, res) => {
    try {
      const guides = await listGuideSummaries();
      res.json({ guides });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to list guides.';
      res.status(500).json({ error: message });
    }
  });

  // Retrieve a persistent guide by ID (used by share links in fresh sessions)
  app.get('/api/guides/:id', async (req, res) => {
    const id = req.params.id;
    if (!isValidGuideId(id)) {
      res.status(400).json({ error: 'Invalid guide identifier.' });
      return;
    }
    try {
      const guide = await getGuideById(id);
      if (!guide) {
        res.status(404).json({ error: 'Guide not found.' });
        return;
      }
      res.json({ guide });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load guide.';
      res.status(500).json({ error: message });
    }
  });

  // Step 1 of unfamiliar-app flow: Identify or disambiguate provider
  app.post('/api/research/identify', async (req, res) => {
    const parsed = identifyBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Please enter a valid app name or website URL.',
      });
      return;
    }
    try {
      const result = await identifyProvider(parsed.data.query, {
        bypassLibrary: parsed.data.bypassLibrary,
        simulateUnavailablePatterns: parsed.data.simulateUnavailablePatterns,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message.startsWith('Could not identify a software provider matching')) {
        res.json({ error: 'Could not verify that app by name. Enter its official website to continue.' });
        return;
      }
      res.status(502).json({ error: 'App lookup is temporarily unavailable. Try again or enter its official website.' });
    }
  });

  // Step 2 of unfamiliar-app flow: Live fetch official sources, probe portal, synthesize & save
  app.post('/api/research/generate', async (req, res) => {
    const parsed = generateBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Provider name, domain, and website are required to generate a guide.',
      });
      return;
    }
    try {
      const guide = await generateLiveGuide(parsed.data);
      const baseUrl =
        process.env.APP_URL?.replace(/\/$/, '') ||
        `${req.protocol}://${req.get('host')}`;
      res.status(201).json({
        guide,
        sharePath: `/g/${guide.id}`,
        shareUrl: `${baseUrl}/g/${guide.id}`,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Live guide generation failed.';
      res.status(502).json({ error: message });
    }
  });

  // Live re-verification of all official sources cited in an existing guide
  app.post('/api/guides/:id/verify-sources', async (req, res) => {
    const id = req.params.id;
    if (!isValidGuideId(id)) {
      res.status(400).json({ error: 'Invalid guide identifier.' });
      return;
    }
    const parsed = verifySourcesSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid verification options.' });
      return;
    }
    try {
      const guide = await getGuideById(id);
      if (!guide) {
        res.status(404).json({ error: 'Guide not found.' });
        return;
      }
      const report = await reverifyGuideSources(
        guide,
        parsed.data.simulateUnavailablePatterns
      );
      res.json(report);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Source re-verification failed.';
      res.status(502).json({ error: message });
    }
  });

  return app;
}
