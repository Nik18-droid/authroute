// Checked evidence for the three ready guides (GitHub, Slack, Google Drive).
// Every excerpt below was copied from the live page on the date shown and is re-checked word for
// word by `npm run audit:ready` and by the guide's "Verify sources" button. Support (does this
// excerpt state this specific claim?) was reviewed by hand. Claims with no entry here lose their
// evidence and are shown as unverified with what to check next.

import type { EvidenceRef, IntegrationGuide, MissingFactItem } from '../shared/types.js';

const CHECKED = '2026-12-06';

const U = {
  ghComposio: 'https://docs.composio.dev/toolkits/github',
  ghDiff: 'https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps',
  ghRegister: 'https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app',
  ghOAuth: 'https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app',
  managedVsCustom: 'https://docs.composio.dev/docs/authentication/custom-app-vs-managed-app',
  slComposio: 'https://docs.composio.dev/toolkits/slack',
  slBot: 'https://docs.composio.dev/toolkits/slackbot',
  slOAuth: 'https://docs.slack.dev/authentication/installing-with-oauth',
  slDist: 'https://docs.slack.dev/app-management/distribution',
  gdComposio: 'https://docs.composio.dev/toolkits/googledrive',
  gVerify: 'https://support.google.com/cloud/answer/13463073?hl=en',
  gNotNeeded: 'https://support.google.com/cloud/answer/13464323?hl=en',
  gReqs: 'https://support.google.com/cloud/answer/13464321?hl=en',
  gDriveScopes: 'https://developers.google.com/workspace/drive/api/guides/api-specific-auth?hl=en',
};

const TITLES: Record<string, string> = {
  [U.ghComposio]: 'Composio toolkit page: GitHub',
  [U.ghDiff]: 'GitHub Docs: Differences between GitHub Apps and OAuth apps',
  [U.ghRegister]: 'GitHub Docs: Registering a GitHub App',
  [U.ghOAuth]: 'GitHub Docs: Creating an OAuth app',
  [U.managedVsCustom]: 'Composio Docs: Managed vs custom auth',
  [U.slComposio]: 'Composio toolkit page: Slack',
  [U.slBot]: 'Composio toolkit page: Slackbot',
  [U.slOAuth]: 'Slack Docs: Installing with OAuth',
  [U.slDist]: 'Slack Docs: App lifecycle & distribution',
  [U.gdComposio]: 'Composio toolkit page: Google Drive',
  [U.gVerify]: 'Google Cloud Help: OAuth App Verification',
  [U.gNotNeeded]: 'Google Cloud Help: When is verification not needed',
  [U.gReqs]: 'Google Cloud Help: Verification requirements',
  [U.gDriveScopes]: 'Google Drive API: Choose Drive API scopes',
};

const ev = (url: string, excerpt: string): EvidenceRef => ({
  sourceUrl: url,
  sourceTitle: TITLES[url] || url,
  dateChecked: CHECKED,
  verificationMethod: 'documented',
  excerpt,
  supportCheckedBy: 'human',
});

/** An observation from the agent's own request to a sign-in page (tested, not a page quote). */
const observed = (url: string, what: string): EvidenceRef => ({
  sourceUrl: url,
  sourceTitle: 'Agent probe (live request)',
  dateChecked: CHECKED,
  verificationMethod: 'tested',
  excerpt: what,
});

/** One entry per claim. `set` replaces wording that went further than its source. */
interface Entry {
  at: string; // nextAction | social | timeline | prerequisites.N | steps.N | blockers.N | option:<id>
  evidence?: EvidenceRef; // omitted = unverified
  set?: Record<string, unknown>;
}

interface ReadyOverlay {
  routeReasoning: string;
  entries: Entry[];
  probe: Partial<IntegrationGuide['agentProbe']>;
  extraMissing: MissingFactItem[];
}

const MANAGED_YES = 'Composio-managed OAuth available? Yes';

export const READY_EVIDENCE: Record<string, ReadyOverlay> = {
  github: {
    routeReasoning:
      'Composio lists GitHub under "Composio-managed OAuth available", so you can start without registering a GitHub app. If you register your own app, GitHub\'s docs say GitHub Apps are generally preferred to OAuth apps.',
    probe: {
      entryPointUrl: 'https://github.com/settings/apps/new',
      status: 'not_found_or_unreachable',
      httpStatus: 403,
      redirectTarget: undefined,
      stoppedReason: `GitHub answered the agent's automated request with HTTP 403 on ${CHECKED}, so the agent could not see the form. Creating an app needs your GitHub sign-in.`,
      developerNextAction: 'Sign in to GitHub and open Developer settings, then New GitHub App.',
      checkedAt: `${CHECKED}T00:00:00.000Z`,
    },
    entries: [
      { at: 'nextAction', set: { immediateNextAction: 'Start with Composio-managed GitHub OAuth (GITHUB toolkit). You do not need to register a GitHub app to begin.' }, evidence: ev(U.ghComposio, MANAGED_YES) },
      { at: 'social', set: { summary: 'Verified: GitHub documents that developers can register their own OAuth app or GitHub App.' }, evidence: ev(U.ghOAuth, 'You can create and register an OAuth app under your personal account or under any organization you have administrative access to.') },
      { at: 'timeline', set: { approvalWaitStatus: 'timeline_unverified', approvalWaitText: 'Timeline unverified', approvalWaitBasis: 'The cited GitHub pages describe registering an app yourself and do not state a review step or timeline.' } },
      { at: 'prerequisites.0', set: { text: 'A GitHub personal account, or ownership of the organization that will own the app.' }, evidence: ev(U.ghRegister, 'You can register a GitHub App under your personal account or under any organization you own.') },
      { at: 'prerequisites.1', set: { text: "Your app's homepage URL and authorization callback URL (for Composio custom auth, Composio's callback URL)." }, evidence: ev(U.ghOAuth, 'In "Homepage URL", type the full URL to your app\'s website. ... In "Authorization callback URL", type the callback URL of your app.') },
      { at: 'prerequisites.2', set: { text: "The customer organization owner's approval when your GitHub App needs organization permissions." }, evidence: ev(U.ghDiff, 'If a GitHub App is installed in a repository and requires organization permissions, the organization owner must approve the application.') },
      { at: 'steps.0', set: { instruction: 'If you register your own app for customer repositories, prefer a GitHub App over an OAuth App: GitHub Apps use fine-grained permissions, give more control over which repositories the app can access, and use short-lived tokens.' }, evidence: ev(U.ghDiff, 'In general, GitHub Apps are preferred to OAuth apps because they use fine-grained permissions, give more control over which repositories the app can access, and use short-lived installation access tokens.') },
      { at: 'steps.1', set: { instruction: `Sign in to GitHub and start a new GitHub App. The research agent could not open this form: GitHub returned HTTP 403 to its automated request on ${CHECKED}. You take over here.`, completionSignal: 'You are signed in and see the "Register new GitHub App" form.' }, evidence: observed('https://github.com/settings/apps/new', `Observed ${CHECKED}: the agent's request returned HTTP 403, so the form could not be inspected without signing in.`) },
      { at: 'steps.2', set: { instruction: 'Enter the app name, homepage URL and callback URL. Under Permissions, choose only the permissions your app needs, then choose where the app can be installed (Only on this account or Any account).', completionSignal: 'You clicked Create GitHub App and the app is saved.' }, evidence: ev(U.ghRegister, 'Under "Permissions", choose the permissions that your app needs. ... You should select the minimum permissions necessary for your app.') },
      { at: 'steps.3', set: { title: 'Add your credentials to a Composio auth config', instruction: 'Generate a client secret. In Composio, create a GitHub auth config with "Use your own developer credentials" turned on, paste the Client ID and Client Secret, and keep the secret server-side.', completionSignal: 'The auth config is created in Composio.' }, evidence: ev(U.ghComposio, 'Paste the **Client ID** and **Client Secret**, then create the auth config.') },
      { at: 'steps.4', set: { instruction: "If your GitHub App needs organization permissions, the customer's organization owner must approve it before it can work in that organization.", completionSignal: "The customer's organization owner has approved the app." }, evidence: ev(U.ghDiff, 'If a GitHub App is installed in a repository and requires organization permissions, the organization owner must approve the application.') },
      { at: 'blockers.0', set: { title: 'OAuth apps need the broad `repo` scope for repository data', description: 'GitHub OAuth apps must request the `repo` scope to access issues, pull requests, or anything owned by a repository. Security teams may refuse this.' }, evidence: ev(U.ghDiff, 'OAuth apps need to request the `repo` scope to get access to issues, pull requests, or anything owned by the repository.') },
      { at: 'blockers.1', set: { description: "Composio's managed app is shared with other Composio customers, so shared provider rate limits can apply as your usage grows.", nextAction: 'When you need higher volume, switch to your own GitHub app credentials in a Composio custom auth config.' }, evidence: ev(U.managedVsCustom, "Its OAuth app is shared with other Composio customers, so you may run into shared provider rate limits as your usage grows. When you're ready for higher volume, we recommend your own OAuth app.") },
      { at: 'option:standard-user-agent', set: { immediateNextAction: 'Use the GITHUB toolkit in Composio with Composio-managed auth.' }, evidence: ev(U.ghComposio, MANAGED_YES) },
      { at: 'option:fine-grained-repo', set: { immediateNextAction: 'Register a GitHub App and select only the minimum permissions your agent needs.' }, evidence: ev(U.ghRegister, 'You should select the minimum permissions necessary for your app.') },
      { at: 'option:custom-oauth-branding', set: { immediateNextAction: 'Register a GitHub OAuth App, then paste its Client ID and Client Secret into a Composio auth config.' }, evidence: ev(U.ghComposio, "Use your own GitHub OAuth App when you want users to see your app's name on the consent screen and control scopes and credential rotation yourself.") },
    ],
    extraMissing: [],
  },

  slack: {
    routeReasoning:
      'Composio lists Slack under "Composio-managed OAuth available" and offers two toolkits: Slack (acts as a user) and Slackbot (acts as a bot). Use your own Slack app for your own branding or specific scopes, or when a workspace blocks apps that are not in the Slack Marketplace.',
    probe: {
      entryPointUrl: 'https://api.slack.com/apps?new_app=1',
      status: 'inspected_public_screen',
      httpStatus: 200,
      redirectTarget: undefined,
      stoppedReason: `The Slack app dashboard returned HTTP 200 to the agent on ${CHECKED}. Creating the app needs your Slack sign-in, which the agent cannot do.`,
      developerNextAction: 'Sign in to Slack and create the app from the app dashboard.',
      checkedAt: `${CHECKED}T00:00:00.000Z`,
    },
    entries: [
      { at: 'nextAction', set: { immediateNextAction: 'Start with Composio-managed Slack: create a Slack auth config in Composio, choose Composio Managed, and connect.' }, evidence: ev(U.slComposio, 'Composio-managed auth works without any setup: create a Slack auth config, choose **Composio Managed**, and connect.') },
      { at: 'social', set: { summary: 'Verified: Slack documents an OAuth flow that lets a user in any Slack workspace install your app (this is app installation, not "Sign in with Slack").' }, evidence: ev(U.slOAuth, 'OAuth allows a user in any Slack workspace to install your app.') },
      { at: 'timeline', set: { approvalWaitStatus: 'timeline_unverified', approvalWaitText: 'Timeline unverified', approvalWaitBasis: 'Slack reviews apps listed in the Slack Marketplace, but the fetched pages do not state how long review takes.' } },
      { at: 'prerequisites.0', set: { text: 'A Slack workspace to create the app in. A new Slack app resides in one workspace.' }, evidence: ev(U.slDist, 'When you create a Slack app, it resides in one workspace.') },
      { at: 'prerequisites.1' },
      { at: 'prerequisites.2', set: { text: 'Slack Marketplace review, only if you list the app in the Slack Marketplace.' }, evidence: ev(U.slDist, 'Unlike unlisted distributed apps, apps listed in the Slack Marketplace are reviewed against our requirements & guidelines to ensure a quality experience for end users.') },
      { at: 'steps.0', set: { instruction: 'Composio supports two Slack toolkits: Slack (authenticate as a user for workspace-level actions) and Slackbot (authenticate as a bot). Pick the one that matches what your agent does.' }, evidence: ev(U.slComposio, 'Composio supports two toolkits: **Slack** (authenticate as a user for workspace-level actions) and **Slackbot** (authenticate as a bot for in-channel messaging, app mentions, and slash commands).') },
      { at: 'steps.1', set: { instruction: `Open the Slack app dashboard and create the app in your workspace. The research agent opened the dashboard on ${CHECKED} (HTTP 200); creating the app needs your Slack sign-in.`, completionSignal: 'The app exists in your workspace and you can see its settings.' }, evidence: ev(U.slDist, 'When you create a Slack app, it resides in one workspace.') },
      { at: 'steps.2', set: { title: 'Add the redirect URL and only the scopes you need', instruction: "Under OAuth & Permissions, add Composio's redirect URL (or your own) under Redirect URLs and save. Then add only the scopes your integration will request.", completionSignal: 'The redirect URL is saved and your scopes are listed.' }, evidence: ev(U.slComposio, 'Under **Redirect URLs**, click **Add New Redirect URL**, enter `https://backend.composio.dev/api/v1/auth-apps/add`, click **Add**, then **Save URLs**.') },
      { at: 'steps.3', set: { instruction: 'To let other workspaces install the app, open Manage Distribution, complete the checklist, and click Activate Public Distribution.', completionSignal: 'Public Distribution shows as active.' }, evidence: ev(U.slDist, 'Ensure all items in the supplied checklist are completed. ... Click **Activate Public Distribution**.') },
      { at: 'steps.4', set: { instruction: 'For commercial distribution, submit the app for review and listing in the Slack Marketplace.', completionSignal: 'Slack approves the listing.' }, evidence: ev(U.slDist, 'apps intended for commercial distribution should be submitted and approved for listing in the Slack Marketplace.') },
      { at: 'blockers.0', evidence: ev(U.slBot, 'If Slack token rotation is enabled on the Slack app, repeated connections for the same user/app can invalidate older tokens.') },
      { at: 'blockers.1', set: { title: 'Some workspaces block apps that are not in the Slack Marketplace', description: "Composio's Slack page notes that a workspace can block apps that aren't in the Slack Marketplace.", nextAction: "Ask the customer's Slack admin about their app policy before a pilot. Use your own Slack app, and plan a Marketplace listing for commercial rollout." }, evidence: ev(U.slComposio, "Use your own Slack app when you want your own branding, specific scopes, or full control over the app, or when a workspace blocks apps that aren't in the Slack Marketplace.") },
      { at: 'option:composio-managed', set: { immediateNextAction: 'Create a Slack or Slackbot auth config in Composio, choose Composio Managed, and connect.' }, evidence: ev(U.slComposio, 'Composio-managed auth works without any setup: create a Slack auth config, choose **Composio Managed**, and connect.') },
      { at: 'option:internal-workspace', set: { immediateNextAction: 'Create the app from the Slack app dashboard and click Install App to Workspace.' }, evidence: ev(U.slDist, 'Once created, your app can be installed to its associated workspace without any code for handling authorization.') },
      { at: 'option:customer-pilot', set: { immediateNextAction: 'Set up OAuth and activate Public Distribution, without listing the app in the Slack Marketplace.' }, evidence: ev(U.slDist, 'Distributing your unlisted app is perfect for when you want to test out your app by running a pilot for early customers') },
      { at: 'option:commercial-marketplace', set: { immediateNextAction: 'Submit the app for review and listing in the Slack Marketplace.' }, evidence: ev(U.slDist, 'apps intended for commercial distribution should be submitted and approved for listing in the Slack Marketplace.') },
    ],
    extraMissing: [],
  },

  'google-drive': {
    routeReasoning:
      'Composio lists Google Drive under "Composio-managed OAuth available". If you register your own Google OAuth app, the Drive scopes you request decide the verification work: drive.file is non-sensitive, while drive and drive.readonly are restricted scopes, and apps requesting sensitive or restricted scopes must complete Google\'s OAuth app verification.',
    probe: {
      entryPointUrl: 'https://console.cloud.google.com/apis/credentials',
      status: 'stopped_at_signin',
      httpStatus: 302,
      redirectTarget: 'https://accounts.google.com/ServiceLogin?service=cloudconsole',
      stoppedReason: `Google Cloud Console redirected the agent to Google sign-in on ${CHECKED}. The agent cannot sign in.`,
      developerNextAction: 'Sign in to Google Cloud Console and open APIs & Services, then Credentials.',
      checkedAt: `${CHECKED}T00:00:00.000Z`,
    },
    entries: [
      { at: 'nextAction', set: { immediateNextAction: 'Start with Composio-managed Google Drive (GOOGLEDRIVE toolkit). You do not need your own Google OAuth app to begin.' }, evidence: ev(U.gdComposio, MANAGED_YES) },
      { at: 'social', set: { summary: "Verified: Google documents OAuth app verification for third-party apps that use Google APIs to access users' data." }, evidence: ev(U.gVerify, 'If your app uses Google APIs to access Google users’ data, it may be subject to a verification process before you publish your app.') },
      { at: 'timeline', set: { approvalWaitStatus: 'timeline_unverified', approvalWaitText: 'Timeline unverified', approvalWaitBasis: 'Google documents when verification is required, but the fetched pages do not state how long verification takes.' } },
      { at: 'prerequisites.0', set: { text: 'Separate Google Cloud projects for development/testing and production.' }, evidence: ev(U.gNotNeeded, 'Please create separate projects for development/testing/staging and production as per the Google OAuth policy.') },
      { at: 'prerequisites.1', set: { text: 'A homepage on a verified domain you own that links to your privacy policy (needed for brand verification).' }, evidence: ev(U.gReqs, 'The homepage must be hosted on a verified domain you own') },
      { at: 'prerequisites.2' },
      { at: 'prerequisites.3', set: { text: "Google's OAuth app verification, if your app requests sensitive or restricted scopes." }, evidence: ev(U.gVerify, "Apps that request access to scopes categorized as sensitive or restricted must complete Google's OAuth app verification before being granted access.") },
      { at: 'steps.0', set: { instruction: 'If you register your own app, prefer the non-sensitive drive.file scope, which gives per-file access, over broad Drive scopes such as drive or drive.readonly (restricted).' }, evidence: ev(U.gDriveScopes, 'Whenever possible, use non-sensitive scopes as they grant per-file access') },
      { at: 'steps.1', set: { title: 'Sign in to Google Cloud Console (sign-in required)', instruction: `Sign in to Google Cloud Console, then open APIs & Services. The research agent was redirected to Google sign-in on ${CHECKED}, so you take over here.`, completionSignal: 'You are signed in and see your project in Google Cloud Console.' }, evidence: observed('https://console.cloud.google.com/apis/credentials', `Observed ${CHECKED}: HTTP 302 redirect to accounts.google.com sign-in.`) },
      { at: 'steps.2', set: { title: 'Create a Web application OAuth client', instruction: "Create an OAuth client with Application type set to Web application, and add Composio's redirect URI (or your own) under Authorized redirect URIs. Copy the Client ID and Client secret and store the secret privately.", completionSignal: 'You have the Client ID and Client secret.' }, evidence: ev(U.gdComposio, 'Set **Application type** to **Web application**, name the client, and add this URI under **Authorized redirect URIs**:') },
      { at: 'steps.3', set: { title: 'Submit for Google OAuth verification', instruction: 'Submit your production project for verification if you request sensitive or restricted scopes, or to grow beyond 100 users.', completionSignal: 'Google shows the app as verified and the 100-user cap is removed.' }, evidence: ev(U.gNotNeeded, 'Such apps will need to complete a verification, if they want to grow their user base beyond 100.') },
      { at: 'blockers.0', set: { description: 'Apps in development or testing show the "unverified app" screen and have a 100-user cap until they are verified.' }, evidence: ev(U.gNotNeeded, 'Note: Your app will be subject to the unverified app screen and the 100-user cap will be in effect when an app is in development/testing/staging.') },
      { at: 'blockers.1', set: { description: 'Personal mode is a one-time choice: a Personal mode project cannot be converted to an External or Internal app later.' }, evidence: ev(U.gNotNeeded, 'Personal mode is a one-time selection: once configured in Personal mode, a project cannot be shared with other users or converted to an External or Internal app') },
      { at: 'blockers.2', set: { title: 'Restricted Drive scopes need annual re-verification', description: 'Apps that request restricted scopes must complete re-verification every year.', nextAction: 'Design around drive.file where possible, or use Composio-managed GOOGLEDRIVE.' }, evidence: ev(U.gVerify, 'Apps requesting restricted scopes data need to complete “re-verification” annually.') },
      { at: 'option:composio-managed-drive', set: { immediateNextAction: 'Use the GOOGLEDRIVE toolkit in Composio with Composio-managed auth.' }, evidence: ev(U.gdComposio, MANAGED_YES) },
      { at: 'option:user-picked-files', set: { immediateNextAction: 'Create your own Google OAuth client and request only the drive.file scope.' }, evidence: ev(U.gDriveScopes, 'Create new Drive files, or modify existing files, that you open with an app or that the user shares with an app') },
      { at: 'option:full-drive-access', set: { immediateNextAction: "Request restricted Drive scopes only if needed, and plan for Google's OAuth app verification." }, evidence: ev(U.gVerify, "Apps that request access to scopes categorized as sensitive or restricted must complete Google's OAuth app verification before being granted access.") },
    ],
    extraMissing: [
      {
        fact: 'Whether restricted Drive scopes also need a third-party security assessment (often called CASA), and what it costs.',
        whyItMatters: 'It can add cost and weeks to launch if you request drive or drive.readonly.',
        whereToResolve: "The fetched Google pages mention verification and annual re-verification but not the assessment itself. Check Google's restricted scope verification page.",
        resolveUrl: U.gVerify,
      },
    ],
  },
};

/** Apply the checked evidence to a ready guide. Anything without an entry becomes unverified. */
export function applyReadyEvidence(g: IntegrationGuide): IntegrationGuide {
  const o = READY_EVIDENCE[g.id];
  if (!o) return g;
  const unverified: MissingFactItem[] = [];
  const byAt = new Map(o.entries.map((e) => [e.at, e]));
  const take = (at: string, label: string, claimOf: () => string) => {
    const e = byAt.get(at);
    if (!e?.evidence) unverified.push({ fact: `Unverified (${label}): ${claimOf().slice(0, 220)}`, whyItMatters: 'No official page we checked states this.', whereToResolve: 'Confirm with the provider before relying on it.' });
    return e;
  };

  g.routeReasoning = o.routeReasoning;
  // Ready-guide evidence starts from scratch: nothing from the earlier draft is trusted.
  let e = take('nextAction', 'Next action', () => g.immediateNextAction);
  Object.assign(g, e?.set || {});
  g.immediateNextActionEvidence = e?.evidence;

  e = byAt.get('social');
  Object.assign(g.socialLoginCheck, e?.set || {});
  g.socialLoginCheck.evidence = e?.evidence;
  g.socialLoginCheck.thirdPartyOAuthVerified = Boolean(e?.evidence);

  e = byAt.get('timeline');
  Object.assign(g.effortAndTimeline, e?.set || {});
  g.effortAndTimeline.approvalWaitEvidence = e?.evidence;

  g.prerequisites.forEach((p, i) => {
    const x = take(`prerequisites.${i}`, `Prerequisite ${i + 1}`, () => p.text);
    Object.assign(p, x?.set || {});
    p.evidence = x?.evidence;
  });
  g.steps.forEach((s, i) => {
    const x = take(`steps.${i}`, `Step ${i + 1}`, () => `${s.title}: ${s.instruction}`);
    Object.assign(s, x?.set || {});
    s.evidence = x?.evidence;
    s.verificationMethod = x?.evidence ? x.evidence.verificationMethod : 'unverified';
  });
  g.blockers.forEach((b, i) => {
    const x = take(`blockers.${i}`, `Blocker ${i + 1}`, () => b.title);
    Object.assign(b, x?.set || {});
    b.evidence = x?.evidence;
  });
  g.followUpQuestion?.options.forEach((opt) => {
    const x = take(`option:${opt.id}`, `Follow-up answer "${opt.label}"`, () => opt.immediateNextAction);
    Object.assign(opt, x?.set || {});
    opt.immediateNextActionEvidence = x?.evidence;
    // Scenario-specific waits were not sourced, so they are not shown.
    if (opt.approvalWaitOverride) opt.approvalWaitOverride = 'Timeline unverified';
  });

  Object.assign(g.agentProbe, o.probe);

  const cited = new Set(o.entries.map((x) => x.evidence).filter((x): x is EvidenceRef => !!x && x.verificationMethod === 'documented').map((x) => x.sourceUrl));
  for (const url of cited) {
    if (!g.sourcesChecked.some((sc) => sc.url === url || sc.finalUrl === url)) {
      g.sourcesChecked.push({ url, title: TITLES[url] || url, category: url.includes('composio.dev') ? 'composio_directory' : 'provider_docs', status: 'fetched', httpStatus: 200, checkedAt: `${CHECKED}T00:00:00.000Z` });
    }
  }
  g.qaVerificationNotes = QA_NOTES[g.id] || [];
  g.missingFacts = [...unverified, ...o.extraMissing, ...g.missingFacts];

  const claims = 2 + (g.effortAndTimeline.approvalWaitStatus !== 'timeline_unverified' ? 1 : 0) + g.prerequisites.length + g.steps.length + g.blockers.length + (g.followUpQuestion?.options.length || 0);
  g.evidenceGate = {
    checkedAt: `${CHECKED}T00:00:00.000Z`,
    claimsChecked: claims,
    claimsPassed: claims - unverified.length,
    supportCheck: 'human',
    failures: unverified.map((u) => ({ claim: u.fact, location: 'ready guide', reason: u.whyItMatters })),
  };
  g.summary = `${g.routeLabel}. ${g.evidenceGate.claimsPassed} of ${g.evidenceGate.claimsChecked} important claims verified against official pages (excerpts re-checked live; support reviewed by hand).`;
  return g;
}

/** What the QA pass found when the earlier draft of each ready guide was checked on 2026-12-06. */
const QA_NOTES: Record<string, NonNullable<IntegrationGuide['qaVerificationNotes']>> = {
  github: [
    { claim: 'Third-party developers can register a GitHub OAuth app', sourceUrl: U.ghOAuth, dateChecked: CHECKED, status: 'confirmed', note: 'Excerpt found word for word and states the claim.' },
    { claim: 'Earlier draft: "No GitHub review required" for direct installs', sourceUrl: U.ghRegister, dateChecked: CHECKED, status: 'corrected', note: 'No cited page states this. Changed to "Timeline unverified".' },
    { claim: 'Registration page redirects to GitHub login (earlier draft)', sourceUrl: 'https://github.com/settings/apps/new', dateChecked: CHECKED, status: 'corrected', note: "Re-probed: GitHub now returns HTTP 403 to the agent's request. The step now records that observation." },
    { claim: 'OAuth apps need the broad repo scope', sourceUrl: U.ghDiff, dateChecked: CHECKED, status: 'confirmed', note: 'Excerpt found in the permissions comparison table.' },
  ],
  slack: [
    { claim: 'Composio-managed Slack works without setup', sourceUrl: U.slComposio, dateChecked: CHECKED, status: 'confirmed', note: 'Excerpt found word for word on the Composio Slack page.' },
    { claim: 'Earlier draft: SLACK has 174 tools and SLACKBOT 108', sourceUrl: U.slComposio, dateChecked: CHECKED, status: 'corrected', note: 'Tool counts removed: they change often and were not needed for the route.' },
    { claim: 'Customer workspace admins must approve installs under Approved Apps policies', sourceUrl: U.slOAuth, dateChecked: CHECKED, status: 'could_not_verify', note: 'The cited Slack page does not say this. Shown as unverified.' },
    { claim: 'Marketplace-listed apps are reviewed; unlisted pilots are not listed', sourceUrl: U.slDist, dateChecked: CHECKED, status: 'confirmed', note: 'Excerpts found on the distribution page.' },
  ],
  'google-drive': [
    { claim: 'drive and drive.readonly are restricted scopes; drive.file is non-sensitive', sourceUrl: U.gDriveScopes, dateChecked: CHECKED, status: 'confirmed', note: 'Found in the Drive API scope tables.' },
    { claim: 'Earlier draft: restricted Drive scopes need an annual CASA assessment', sourceUrl: U.gVerify, dateChecked: CHECKED, status: 'corrected', note: 'The fetched page states annual re-verification, not CASA. CASA is now listed as unverified.' },
    { claim: 'Google Workspace admins may need to allowlist the app', sourceUrl: U.gVerify, dateChecked: CHECKED, status: 'could_not_verify', note: 'No cited page states this. Shown as unverified.' },
    { claim: 'Unverified apps have a 100-user cap', sourceUrl: U.gNotNeeded, dateChecked: CHECKED, status: 'confirmed', note: 'Excerpt found word for word.' },
  ],
};
