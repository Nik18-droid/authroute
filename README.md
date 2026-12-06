# AuthRoute: OAuth Integration Guide Builder

[Try the live app](https://authroute.vercel.app) · [Open a guide generated on Vercel: HubSpot](https://authroute.vercel.app/g/hubspot-b05821)

Built for the Composio APM Integrations take-home. Enter an app name or official website to find out whether you need your own OAuth app, what to do first, what might delay launch, and where a human must take over. AuthRoute saves each generated guide at a shareable link.

## Try it

- **GitHub:** Compare managed OAuth with a GitHub App when access must be limited to specific repositories.
- **Slack:** Compare managed and custom routes when workspace installation or branding matters.
- **Google Drive:** See how the files an agent needs to access affect the choice of scopes.
- **Live generation:** Enter **HubSpot** or an app outside the three starter guides. Copy the generated guide link and open it in another browser session.

## Setup

Use Node.js 22.12+ and a Gemini API key from a free-tier project. Set only `GEMINI_API_KEY` in a local, untracked `.env` file. Leave the optional model variables unset: the values in `.env.example` are older examples, not current defaults.

```bash
npm install
npm run dev
```

Open http://localhost:3000. Without Redis, local guides are stored in a JSON file.

**Vercel:** Import the repository, add `GEMINI_API_KEY` under Environment Variables for Production, and connect Upstash Redis via Storage. The server accepts `KV_REST_API_URL` / `KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`. Redeploy after adding credentials. Without Redis, the deployment cannot save shareable guides. Keep all credentials server-side and out of Git.

The code defaults are `gemini-3.5-flash-lite` (`GEMINI_MODEL`) and `gemini-3.1-flash-lite` (`GEMINI_FALLBACK_MODEL`).

## Key decisions

1. **Lead with the next action.** Check the live Composio directory first. When it confirms managed OAuth and Composio's authentication docs support the Connect Link step, show that route instead of asking the developer to register an app.
2. **Fetch sources directly.** AuthRoute reads official pages itself rather than relying on Gemini's built-in Google Search. Gemini can suggest a provider and write from fetched pages, but a suggestion is not evidence. Unknown names prompt for an official website.
3. **Check evidence claim by claim.** An excerpt must appear on the fetched page and support the specific claim. Unsupported instructions stay unverified. Hands-on effort is an estimate; approval time stays unverified without evidence.
4. **Make the handoff visible.** The agent can inspect a public registration entry point and prepare a checklist. A sign-in wall or access denial is an observation, not a completed registration. Consumer sign-in also does not prove third-party app registration is available.

## What we checked

| Case | Result |
| --- | --- |
| HubSpot on Vercel | Generated a guide outside the starter library and reopened its saved link in a separate tab. The Connect Link step had a supporting quote; several custom-app steps stayed unverified. |
| GitHub, Slack and Google Drive on Vercel | All three ready guides opened with documented next actions. The GitHub registration probe returned an access denial; the Google console required sign-in. |
| Zoho and Gmail in AI Studio | Replaced a generic dashboard instruction with the documented Connect Link step. Verified that Gmail's name and official URL resolve to the same toolkit. |
| Unknown name in AI Studio | Verified that AuthRoute asks for the official website rather than guessing or showing a server-start error. |

These are manual demo checks, not a fresh run of the full automated suite. To run the repository checks:

```bash
npm test
npm run audit:ready
npm run acceptance -- https://authroute.vercel.app
```

## Limitations

This is a focused prototype, not a complete toolkit library. It does not sign in to providers, register apps, or obtain approval on a developer's behalf. Direct discovery can miss documentation behind sign-in, bot protection or client-side rendering. Free-tier quota can interrupt generation. Automated evidence checks help catch unsupported claims but cannot replace a human review or a real setup attempt.
