# AuthRoute: OAuth Integration Guide Builder

[Try the live app](https://authroute.vercel.app) · [Open a guide generated on Vercel: HubSpot](https://authroute.vercel.app/g/hubspot-b05821)

Built for the Composio APM Integrations take-home. Enter an app name or official website to find out whether you need your own OAuth app, what to do first, what might delay launch, and where a human must take over. AuthRoute saves each generated guide at a shareable link.

## Problem & scope

A developer needs to know whether an integration is viable before committing to building it. OAuth setup has three layers:

1. **Provider app:** The developer registers an app when needed. It defines the app identity, permissions, and any provider review.
2. **Integration route:** Use Composio’s managed OAuth app where it fits, or configure credentials for your own app.
3. **End-user connection:** Each user authorizes access to their own account. Registering the provider app is not the same as completing these connections.

AuthRoute recommends the route and gives the first source-backed action. It does not register apps or connect live accounts.

## Try it

- **GitHub:** Compare managed OAuth with a GitHub App when access must be limited to specific repositories.
- **Slack:** Compare managed and custom routes when workspace installation or branding matters.
- **Google Drive:** See how the files an agent needs to access affect the choice of scopes.
- **Snapchat:** See the bring-your-own OAuth path for the Marketing API. Open the ready guide or check Snap’s official setup instructions from its first action.
- **Live generation:** Enter **HubSpot** or an app outside the three starter guides. Copy the generated guide link and open it in another browser session.

## Setup

Use Node.js 22.12+ and a Gemini API key from a free-tier project. Set only `GEMINI_API_KEY` in a local, untracked `.env` file. Leave the optional model variables unset to use the defaults shown in `.env.example`.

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

## Verification log

| Outcome | Case | What the check showed |
| --- | --- | --- |
| Learned | [HubSpot live guide](https://authroute.vercel.app/g/hubspot-b05821) | Generated outside the starter library. The Connect Link action had a supporting quote, and the saved link reopened in a separate session. |
| Learned | Ready guides | GitHub, Slack, and Google Drive opened on Vercel. The guides distinguish workspace installation, app identity, and differing access needs. |
| Corrected | Gmail and Zoho | Replaced generic dashboard advice with the documented Connect Link. Gmail’s name and official URL resolve to the same toolkit. |
| Corrected | Snapchat | The live preview cited Snap's Business Details and Organization Admin requirement. The ready guide makes the bring-your-own route easy to find. |
| Corrected | KAtlas Analysis | No public API or OAuth docs confirmed on the pages checked. The guide asks for official instructions instead of claiming the API does not exist. |
| Could not verify | GitHub and Google Drive | The GitHub registration probe returned an access denial. Google Console required sign-in. No app registration was completed. |
| Could not verify | Provider wait and some custom setup steps | A passing HTTP response is not proof of a setup step or approval timeline. Unsupported instructions stay unverified. |

The table records manual checks. Re-run these checks against the final build after deployment; do not treat preview results as production results:

```bash
npm test
npm run audit:ready
npm run acceptance -- https://authroute.vercel.app
```

For persistence, save a live guide, redeploy, then reopen that same link signed out. A signed-out check before redeploy only verifies public access.

## Limitations

This is a focused prototype, not a complete toolkit library. It does not sign in to providers, register apps, or obtain approval on a developer's behalf. Direct discovery can miss documentation behind sign-in, bot protection or client-side rendering. Free-tier quota can interrupt generation. Automated evidence checks help catch unsupported claims but cannot replace a human review or a real setup attempt.
