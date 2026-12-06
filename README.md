# AuthRoute: OAuth Integration Guide Builder

Sourced, actionable guidance for registering and getting approval for provider OAuth apps (Composio APM Integrations take-home).

Enter an app name or website. AuthRoute checks Composio's live managed-auth directory, reads the right official pages, and saves a guide at a shareable link (`/g/:id`). Every important claim shows the exact passage that supports it. Anything that cannot be backed by a passage is marked unverified, with what to check next.

---

## Setup

Requirements: Node.js 22+, a free-tier Gemini API key.

```bash
npm install
```

```bash
cp .env.example .env
```

Put `GEMINI_API_KEY` in `.env`, then:

```bash
npm run dev
```

Open `http://localhost:3000`. Without Redis, guides are saved to `./data/guides.json`.

### Deploy to Vercel

1. Import the repository in Vercel. `vercel.json` already sets the build (`vite build`, output `dist`) and the API function (`api/index.ts`, 60 s).
2. Project > Settings > Environment Variables: add `GEMINI_API_KEY`.
3. Project > Storage: connect **Upstash Redis** from the Marketplace (free plan). It sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Without it, the deployed app refuses to save guides rather than losing them.
4. Deploy.

### Checks

```bash
npm test
```

```bash
npm run audit:ready
```

```bash
npm run acceptance -- https://your-app.vercel.app
```

After a redeploy, re-open the guide that the acceptance run printed:

```bash
npm run acceptance -- https://your-app.vercel.app --check <guide-id>
```

---

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Server only. Never sent to the browser, logs or saved guides. |
| `GEMINI_MODEL` | No | Default `gemini-2.5-flash` (free tier). |
| `GEMINI_FALLBACK_MODEL` | No | Default `gemini-2.5-flash-lite`, used only on a quota error, with the same request. |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | On Vercel | Upstash Redis for persistent guides. |
| `APP_URL` | No | Base URL for share links. |
| `DATA_DIR`, `PORT` | No | Local file storage and port. |

---

## Architecture

- **UI** (`src/App.tsx`, `src/components/*`): React 19 + Tailwind. Search page and guide page `/g/:id`.
- **Server** (`src/server/app.ts`): Express routes. `server.ts` runs it locally; `api/index.ts` runs it on Vercel.
- **Routing source** (`composioDirectory.ts`): reads `docs.composio.dev/toolkits/managed-auth.md` live, with an exact toolkit match only. For a match, the full toolkit page (up to its Tools list) is the instruction source.
- **Research agent** (`researchAgent.ts`):
  - Composio match: uses Composio's instructions, plus provider pages that Composio links to.
  - No match: finds official pages on the provider's own domain only (search results on other domains are dropped).
  - Probes the registration entry point without following redirects ("tested" evidence).
  - Asks Gemini for a structured guide where each claim must carry an exact excerpt.
- **Evidence gate** (`evidenceGate.ts`), applied to every generated guide:
  1. The excerpt must appear word for word on the page it cites, as fetched in this run (checked in code).
  2. A strict Gemini check confirms the excerpt supports that specific claim. A quote from the wrong section fails.
  3. If the check cannot run, it fails closed.
  4. A failed claim loses its evidence, is shown as unverified, and is added to Missing facts with the page to check.
- **Route rules** (`applyRouteRules`): deterministic. "Managed auth could not be checked" stays unverified; it never becomes "register your own app".
- **Ready guides** (`readyGuides.ts` + `readyEvidence.ts`): GitHub, Slack, Google Drive, with hand-checked excerpts.
- **Storage** (`store.ts`): Upstash Redis when configured, JSON file locally.

---

## Product decisions

1. **No answer from memory.** If Google Search grounding or the model is unavailable, generation fails visibly. There is no silent fallback.
2. **Composio first, Composio only.** For a toolkit in Composio's directory, instructions come from Composio. If its page is incomplete or unreachable, the guide says so.
3. **Claim level evidence.** A link is not proof. Each step, prerequisite, blocker, approval claim and next action needs its own passage.
4. **Timelines.** "Timeline unverified" unless a passage states it. Hands-on effort is labelled as an agent estimate.
5. **Sign in with X.** A guide only says third-party OAuth registration exists when a passage proves it.

---

## QA results

| Check | Result |
|---|---|
| Unit tests (`npm test`) | 6/6 pass |
| Ready-guide excerpt audit (`npm run audit:ready`) | 43/43 excerpts found word for word on 14 live pages, plus 2 tested probe observations |
| `vercel build` and compiled function | Pass (health, ready guide, 404) |
| Live acceptance on Vercel | Not run yet: needs the deployed URL, a Gemini key and Upstash Redis |

Ready-guide items left unverified on purpose (no passage found): Slack workspace admin approval, Google Workspace admin allowlisting, Google CASA assessment details.

---

## Limitations

- Pages behind bot protection or client-side rendering cannot be read; they are reported as failed sources.
- Free-tier Gemini quotas can stop a generation. The app says so and produces nothing.
- The support check is a model judgment. It is strict and fails closed, but it is not a human review.
