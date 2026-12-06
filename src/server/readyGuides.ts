import type { IntegrationGuide } from '../shared/types.ts';
import { applyReadyEvidence } from './readyEvidence.ts';

const VERIFIED_DATE = '2026-12-05';
const VERIFIED_ISO = '2026-12-05T23:27:00.000Z';

const SNAP_CHECKED = '2026-12-06';
const SNAP_CHECKED_ISO = '2026-12-06T16:14:00.000Z';
const SNAP_AUTH = 'https://developers.snap.com/marketing-api/Ads-API/authentication';
const SNAP_TOOLKIT = 'https://docs.composio.dev/toolkits/snapchat';
const SNAP_KB = 'https://docs.composio.dev/kb/guide/toolkits-snapchat';
const SNAP_LIST = 'https://docs.composio.dev/toolkits/managed-auth';
const snapEvidence = (excerpt: string) => ({
  sourceUrl: SNAP_AUTH, sourceTitle: 'Snap for Developers: Marketing API authentication',
  dateChecked: SNAP_CHECKED, verificationMethod: 'documented' as const,
  excerpt,
});
const snapSetup = snapEvidence("OAuth apps are set up in the 'Business Details' section in Snap Business Manager, you need to be an Organization Admin to see the app dashboard");
const snapRedirect = snapEvidence('When setting up an OAuth app you need to provide a name and a redirect_uri');
const snapOAuth = snapEvidence('The Snapchat Marketing API uses OAuth 2.0 access tokens to authenticate requests.');
const snapNext = 'As an Organization Admin, open Business Details in Snap Business Manager to set up your Marketing API OAuth app.';

const RAW_READY_GUIDES: IntegrationGuide[] = [
  {
    id: 'snapchat', kind: 'ready', providerName: 'Snapchat', providerDomain: 'snapchat.com',
    providerWebsite: 'https://www.snapchat.com/', createdAt: SNAP_CHECKED_ISO, updatedAt: SNAP_CHECKED_ISO,
    summary: 'Marketing API only. Composio lists Snapchat, but you supply your own OAuth app.',
    recommendedRoute: 'register_own_app', routeLabel: 'Register your own Marketing API OAuth app',
    immediateNextAction: snapNext, immediateNextActionEvidence: snapSetup,
    routeReasoning: 'Composio lists Snapchat as bring-your-own OAuth. Snap documents an Organization Admin setting up the Marketing API OAuth app in Business Manager. This guide does not cover consumer Snapchat.',
    composioStatus: { status: 'bring_your_own', toolkitName: 'Snapchat', toolkitSlug: 'SNAPCHAT',
      toolkitDocUrl: SNAP_TOOLKIT, directoryUrl: SNAP_LIST, checkedAt: SNAP_CHECKED_ISO,
      note: 'The listed Snapchat toolkit is for the Marketing API and Ads Manager. Composio-managed OAuth is not available for this toolkit.' },
    socialLoginCheck: { thirdPartyOAuthVerified: true, onlyConsumerSocialLoginDetected: false,
      summary: 'Snap documents OAuth 2.0 for the Marketing API. That is not evidence for consumer Snapchat access.', evidence: snapOAuth },
    prerequisites: [{ text: 'Organization Admin access to see the Business Manager app dashboard.', actor: 'workspace_admin', required: true, evidence: snapSetup }],
    steps: [
      { stepNumber: 1, title: 'Open Business Details in Snap Business Manager', instruction: snapNext,
        actor: 'workspace_admin', directUrl: SNAP_AUTH, directUrlLabel: 'Official Snap setup instructions',
        completionSignal: 'An Organization Admin can open the app dashboard.', verificationMethod: 'documented', evidence: snapSetup },
      { stepNumber: 2, title: 'Provide the app name and redirect URI',
        instruction: 'For the OAuth app, enter a name and a redirect URI.',
        actor: 'developer', directUrl: SNAP_KB, directUrlLabel: 'Composio’s Snapchat setup guide',
        completionSignal: 'You have confirmed the redirect URI for the intended configuration.', verificationMethod: 'documented', evidence: snapRedirect },
    ],
    agentProbe: { status: 'not_applicable', observedFields: [],
      agentPreparedItems: ['Checked the Composio listing and Snap’s public Marketing API documentation.'],
      stoppedReason: 'A signed-in registration session was not tested; no app or credentials were created.',
      developerNextAction: 'Use an authorized Snap Business Manager account to complete setup and confirm the permissions needed for your use case.', checkedAt: SNAP_CHECKED_ISO },
    effortAndTimeline: { handsOnRange: 'Not independently timed', handsOnBasis: 'Depends on existing Organization Admin access and the intended app configuration.',
      approvalWaitStatus: 'timeline_unverified', approvalWaitText: 'Timeline unverified',
      approvalWaitBasis: 'No approval timeline was verified for this particular Marketing API setup.' },
    blockers: [{ title: 'App dashboard is not visible', description: 'Snap documents an Organization Admin requirement to see the app dashboard.',
      actor: 'workspace_admin', nextAction: 'Ask an Organization Admin to check Business Details in the intended organization.', evidence: snapSetup }],
    missingFacts: [{ fact: 'Approval requirements and wait for your specific permissions', whyItMatters: 'The first setup action is documented, but launch timing can depend on the access needed.',
      whereToResolve: 'Confirm the requirements for the specific suite of actions with Snap before planning a launch.', resolveUrl: SNAP_AUTH }],
    sourceWarnings: [],
    sourcesChecked: [
      { url: SNAP_LIST, title: 'Composio Managed OAuth Apps Directory', category: 'composio_directory', status: 'fetched', httpStatus: 200, checkedAt: SNAP_CHECKED_ISO },
      { url: SNAP_TOOLKIT, title: 'Composio Snapchat toolkit', category: 'composio_directory', status: 'fetched', httpStatus: 200, checkedAt: SNAP_CHECKED_ISO },
      { url: SNAP_AUTH, title: 'Snap for Developers: Marketing API authentication', category: 'provider_docs', status: 'fetched', httpStatus: 200, checkedAt: SNAP_CHECKED_ISO },
    ],
    qaVerificationNotes: [
      { claim: 'Snapchat is listed but requires customer-owned OAuth credentials', sourceUrl: SNAP_TOOLKIT, dateChecked: SNAP_CHECKED, status: 'confirmed', note: 'Confirmed the toolkit is for the Marketing API and does not offer managed OAuth.' },
      { claim: 'First step in Business Manager', sourceUrl: SNAP_AUTH, dateChecked: SNAP_CHECKED, status: 'corrected', note: 'Replaced the generic registration handoff with Snap’s documented Business Details entry point and Organization Admin requirement.' },
      { claim: 'Approval timeline for the intended permissions', sourceUrl: SNAP_AUTH, dateChecked: SNAP_CHECKED, status: 'could_not_verify', note: 'No timeline was confirmed; no authenticated setup or approval was attempted.' },
    ],
  },
  {
    id: 'github',
    kind: 'ready',
    providerName: 'GitHub',
    providerDomain: 'github.com',
    providerWebsite: 'https://github.com',
    summary:
      'Decide between Composio-managed GitHub OAuth, a GitHub App (recommended by GitHub for fine-grained repository access and short-lived tokens), or a custom GitHub OAuth App.',
    createdAt: VERIFIED_ISO,
    updatedAt: VERIFIED_ISO,
    recommendedRoute: 'composio_managed',
    routeLabel: 'Composio-managed OAuth (or GitHub App for fine-grained repo access)',
    immediateNextAction:
      'Start with Composio-managed GitHub OAuth (slug: GITHUB) to ship today with zero app registration, unless your agent needs per-repository permissions, org-level installs, or your own brand on GitHub’s consent screen—in which case register a GitHub App.',
    routeReasoning:
      'GitHub is listed under "Composio-managed OAuth available" (GITHUB) on Composio’s managed-auth directory. For custom integrations, GitHub’s own official docs recommend GitHub Apps over OAuth Apps whenever you need fine-grained permissions, repository-level scoping, or expiring tokens.',
    composioStatus: {
      status: 'managed_available',
      toolkitName: 'GitHub',
      toolkitSlug: 'GITHUB',
      toolkitDocUrl: 'https://docs.composio.dev/toolkits/github',
      directoryUrl: 'https://docs.composio.dev/toolkits/managed-auth',
      checkedAt: VERIFIED_ISO,
      note: 'Listed under "Composio-managed OAuth available" as GitHub (GITHUB). Works in production immediately; register your own GitHub App or OAuth App if you outgrow shared rate limits, require custom consent branding, or need per-repo installation scoping.',
    },
    socialLoginCheck: {
      thirdPartyOAuthVerified: true,
      onlyConsumerSocialLoginDetected: false,
      summary:
        'Verified: GitHub provides full third-party developer registration for both GitHub Apps and GitHub OAuth Apps with documented API scopes, token exchange, and organization approval controls.',
      evidence: {
        sourceUrl:
          'https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps',
        sourceTitle: 'Differences between GitHub Apps and OAuth apps — GitHub Docs',
        dateChecked: VERIFIED_DATE,
        verificationMethod: 'documented',
        excerpt:
          'GitHub documents both GitHub Apps (fine-grained permissions, selectable repositories, short-lived tokens) and OAuth apps (broad scopes acting strictly on behalf of the authorizing user).',
      },
    },
    followUpQuestion: {
      question: 'Does your agent need per-repository access control, org-level installs, or custom branding?',
      context:
        'Your answer changes whether you can launch immediately on Composio-managed OAuth, or whether you should register a GitHub App instead of a legacy OAuth App.',
      defaultOptionId: 'standard-user-agent',
      options: [
        {
          id: 'standard-user-agent',
          label: 'No — standard user-authorized repo/issue actions',
          description:
            'Users connect their GitHub account and the agent acts with standard permissions using Composio’s shared OAuth app.',
          recommendedRoute: 'composio_managed',
          routeLabel: 'Composio-managed OAuth',
          immediateNextAction:
            'Enable the GITHUB toolkit in Composio with managed OAuth and send users through a Connect Link today.',
          routeReasoning:
            'Zero registration or review delay. Composio handles token storage and refresh out of the box; migrate to your own app only if you hit shared rate limits or need custom consent branding.',
          additionalPrerequisites: [],
          approvalWaitOverride: 'No external review required — ready immediately.',
        },
        {
          id: 'fine-grained-repo',
          label: 'Yes — per-repo permissions, org install, or short-lived tokens',
          description:
            'Enterprise customers want to grant access to specific repositories only (not every repo the user can access).',
          recommendedRoute: 'provider_alternative',
          routeLabel: 'Register a GitHub App (instead of an OAuth App)',
          immediateNextAction:
            'Register a GitHub App at https://github.com/settings/apps/new with minimal fine-grained repository permissions and a Callback URL.',
          routeReasoning:
            'GitHub OAuth Apps grant broad scopes (such as `repo`, covering all private repositories a user can access) and never expire tokens by default. A GitHub App scopes access to specific chosen repositories, supports short-lived expiring tokens, and works independently of a single user leaving the org.',
          additionalPrerequisites: [
            'Customer GitHub Organization owner must approve the GitHub App installation if org restrictions are enabled.',
          ],
          approvalWaitOverride:
            'No GitHub review required for direct installs (only needed if publishing a public listing on GitHub Marketplace).',
        },
        {
          id: 'custom-oauth-branding',
          label: 'Custom branding only (simple OAuth 2.0 user flow)',
          description:
            'You want your own app name/logo on the authorization screen and simple user-scoped OAuth tokens.',
          recommendedRoute: 'register_own_app',
          routeLabel: 'Register your own GitHub OAuth App',
          immediateNextAction:
            'Create an OAuth App at https://github.com/settings/applications/new and add its Client ID and Client Secret to your Composio custom auth config.',
          routeReasoning:
            'Fastest custom-branded route when repository-level restriction is not required, though GitHub itself recommends evaluating a GitHub App first for production security.',
          additionalPrerequisites: [
            'Customer GitHub Organization admins may still need to approve third-party OAuth app access per org policy.',
          ],
          approvalWaitOverride:
            'No GitHub platform review required for OAuth App creation; org-level admin approval depends on each customer.',
        },
      ],
    },
    prerequisites: [
      {
        text: 'GitHub account (or Organization owner role if registering under a company org) to create a GitHub App or OAuth App.',
        actor: 'developer',
        required: true,
        evidence: {
          sourceUrl:
            'https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app',
          sourceTitle: 'Registering a GitHub App — GitHub Docs',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        text: 'Production callback URL (e.g., Composio callback URL or your backend OAuth redirect URI) and public homepage URL.',
        actor: 'developer',
        required: true,
        evidence: {
          sourceUrl:
            'https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app',
          sourceTitle: 'Creating an OAuth app — GitHub Docs',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        text: 'Customer GitHub Organization owner approval when the target org enables Third-Party OAuth App restrictions or GitHub App install requests.',
        actor: 'workspace_admin',
        required: false,
        evidence: {
          sourceUrl:
            'https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps',
          sourceTitle: 'Differences between GitHub Apps and OAuth apps — GitHub Docs',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
    ],
    steps: [
      {
        stepNumber: 1,
        title: 'Choose between Composio-managed OAuth, GitHub App, or OAuth App',
        instruction:
          'Check whether Composio’s managed GITHUB toolkit satisfies your scopes and consent branding. If registering your own app for customer repositories, choose a GitHub App over an OAuth App to get per-repository scoping and expiring tokens.',
        actor: 'developer',
        directUrl:
          'https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps',
        directUrlLabel: 'GitHub Apps vs OAuth Apps Docs',
        completionSignal:
          'Written decision confirming either Composio-managed GITHUB, custom GitHub App, or custom OAuth App.',
        verificationMethod: 'documented',
        evidence: {
          sourceUrl:
            'https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps',
          sourceTitle: 'Differences between GitHub Apps and OAuth apps — GitHub Docs',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        stepNumber: 2,
        title: 'Open the GitHub registration screen (sign-in required)',
        instruction:
          'Sign in to GitHub and open the new GitHub App form (or OAuth App form under Settings → Developer settings). The research agent probed both endpoints and hit GitHub’s login redirect, so developer authentication is required here.',
        actor: 'developer',
        directUrl: 'https://github.com/settings/apps/new',
        directUrlLabel: 'Register New GitHub App',
        completionSignal:
          'You are signed into GitHub and viewing the "Register new GitHub App" (or "Register a new OAuth application") form.',
        verificationMethod: 'tested',
        evidence: {
          sourceUrl: 'https://github.com/settings/apps/new',
          sourceTitle: 'GitHub App Registration Entry Point (Live Probe)',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'tested',
          excerpt:
            'Live HTTP probe returned 302 redirecting to https://github.com/login?return_to=https%3A%2F%2Fgithub.com%2Fsettings%2Fapps%2Fnew.',
        },
      },
      {
        stepNumber: 3,
        title: 'Configure app identity, callback URL, and minimal permissions',
        instruction:
          'Enter App Name, Homepage URL, and Callback URL (from Composio custom auth config or your app). For a GitHub App, select only the exact fine-grained Repository and Account permissions your agent needs and decide whether the app is public ("Any account") or restricted to your own org.',
        actor: 'developer',
        directUrl:
          'https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app',
        directUrlLabel: 'GitHub App Registration Guide',
        completionSignal:
          'App is saved and GitHub displays the generated Client ID (plus App ID for GitHub Apps).',
        verificationMethod: 'documented',
        evidence: {
          sourceUrl:
            'https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app',
          sourceTitle: 'Registering a GitHub App — GitHub Docs',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        stepNumber: 4,
        title: 'Generate credentials and store secrets server-side',
        instruction:
          'Generate a Client Secret (and a Private Key `.pem` file if using GitHub App installation tokens). Store them strictly in Composio’s custom auth config or server-side secret manager—never in client code or Git.',
        actor: 'developer',
        directUrl: 'https://docs.composio.dev/toolkits/github',
        directUrlLabel: 'Composio GitHub Toolkit Docs',
        completionSignal:
          'Test OAuth handshake completes against a sandbox repository and returns an authorized token.',
        verificationMethod: 'documented',
        evidence: {
          sourceUrl: 'https://docs.composio.dev/toolkits/github',
          sourceTitle: 'Composio Toolkit Docs: GitHub (GITHUB)',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        stepNumber: 5,
        title: 'Coordinate customer organization approval (enterprise orgs)',
        instruction:
          'When a customer’s GitHub Organization restricts third-party apps, the user submits an access/install request and their Organization Owner approves it before the agent can access private org repos.',
        actor: 'workspace_admin',
        directUrl:
          'https://docs.github.com/en/apps/creating-github-apps/about-creating-github-apps/about-creating-github-apps',
        directUrlLabel: 'About GitHub Apps',
        completionSignal:
          'Customer org shows the app under Installed GitHub Apps (or Approved OAuth Apps) and private repo calls succeed.',
        verificationMethod: 'documented',
        evidence: {
          sourceUrl:
            'https://docs.github.com/en/apps/creating-github-apps/about-creating-github-apps/about-creating-github-apps',
          sourceTitle: 'About creating GitHub Apps — GitHub Docs',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
    ],
    agentProbe: {
      entryPointUrl: 'https://github.com/settings/apps/new',
      status: 'stopped_at_signin',
      httpStatus: 302,
      redirectTarget:
        'https://github.com/login?return_to=https%3A%2F%2Fgithub.com%2Fsettings%2Fapps%2Fnew',
      observedFields: [],
      agentPreparedItems: [
        'Verified GitHub is listed under Composio-managed OAuth available (slug: GITHUB).',
        'Verified official GitHub documentation comparing GitHub Apps vs OAuth Apps.',
        'Confirmed both direct registration URLs (/settings/apps/new and /settings/applications/new) resolve to GitHub login walls.',
        'Prepared the permission & credential checklist for developer takeover.',
      ],
      stoppedReason:
        'Live HTTP probe of https://github.com/settings/apps/new (and /settings/applications/new) returned HTTP 302 redirecting to GitHub sign-in. Account ownership is required to open the form.',
      developerNextAction:
        'Sign in to GitHub under your company organization account, open https://github.com/settings/apps/new, and create the app with your callback URL.',
      checkedAt: VERIFIED_ISO,
    },
    effortAndTimeline: {
      handsOnRange: '15–45 minutes',
      handsOnBasis:
        '~10 min with Composio-managed GITHUB; 30–45 min to register a GitHub App, configure fine-grained permissions, and verify the callback handshake.',
      approvalWaitStatus: 'no_review_required',
      approvalWaitText: 'No GitHub review required for direct installs (Marketplace listing timeline unverified)',
      approvalWaitBasis:
        'GitHub allows developers to register and distribute GitHub Apps and OAuth Apps directly via OAuth/install links without waiting for GitHub platform review. Only optional GitHub Marketplace listing requires review (timeline unverified in fetched docs).',
      approvalWaitEvidence: {
        sourceUrl:
          'https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app',
        sourceTitle: 'Registering a GitHub App — GitHub Docs',
        dateChecked: VERIFIED_DATE,
        verificationMethod: 'documented',
      },
    },
    blockers: [
      {
        title: 'Enterprise orgs reject broad `repo` OAuth App scope',
        description:
          'Classic GitHub OAuth Apps require the all-or-nothing `repo` scope for private repositories, which security teams routinely block.',
        actor: 'workspace_admin',
        nextAction:
          'Switch to a GitHub App so customer org admins can grant access to specific repositories with read-only or narrow write permissions.',
        evidence: {
          sourceUrl:
            'https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps',
          sourceTitle: 'Differences between GitHub Apps and OAuth apps — GitHub Docs',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        title: 'Shared rate limits on Composio-managed OAuth at high scale',
        description:
          'Composio-managed OAuth shares the OAuth app across Composio customers, which can hit provider rate limits as traffic grows.',
        actor: 'developer',
        nextAction:
          'Launch with Composio-managed GITHUB for early validation, then swap in your own GitHub App credentials in Composio custom auth config when scaling.',
        evidence: {
          sourceUrl: 'https://docs.composio.dev/docs/authentication/custom-app-vs-managed-app',
          sourceTitle: 'Managed vs custom auth — Composio Docs',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
    ],
    missingFacts: [
      {
        fact: 'GitHub Marketplace public listing review turnaround time',
        whyItMatters:
          'Only needed if you plan to list your app publicly in GitHub Marketplace for discovery (not needed for direct customer installs).',
        whereToResolve: 'Check GitHub Marketplace listing requirements documentation after your app is built.',
        resolveUrl: 'https://docs.github.com/en/apps/github-marketplace/creating-apps-for-github-marketplace/requirements-for-listing-an-app',
      },
    ],
    sourceWarnings: [],
    sourcesChecked: [
      {
        url: 'https://docs.composio.dev/toolkits/managed-auth',
        finalUrl: 'https://docs.composio.dev/toolkits/managed-auth.md',
        title: 'Composio Managed OAuth Apps Directory',
        category: 'composio_directory',
        status: 'fetched',
        httpStatus: 200,
        checkedAt: VERIFIED_ISO,
        excerpt: 'GitHub (GITHUB) verified under Composio-managed OAuth available.',
      },
      {
        url: 'https://docs.composio.dev/toolkits/github',
        finalUrl: 'https://docs.composio.dev/toolkits/github.md',
        title: 'Composio Toolkit Docs: GitHub (GITHUB)',
        category: 'composio_directory',
        status: 'fetched',
        httpStatus: 200,
        checkedAt: VERIFIED_ISO,
        excerpt: 'Composio-managed OAuth available: Yes. Slug: GITHUB.',
      },
      {
        url: 'https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps',
        title: 'Differences between GitHub Apps and OAuth apps — GitHub Docs',
        category: 'provider_docs',
        status: 'fetched',
        httpStatus: 200,
        checkedAt: VERIFIED_ISO,
        excerpt: 'Comparison of GitHub Apps (fine-grained, selectable repos, expiring tokens) vs OAuth apps.',
      },
      {
        url: 'https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app',
        title: 'Registering a GitHub App — GitHub Docs',
        category: 'provider_docs',
        status: 'fetched',
        httpStatus: 200,
        checkedAt: VERIFIED_ISO,
        excerpt: 'Official steps to register a GitHub App under a personal or organization account.',
      },
      {
        url: 'https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app',
        title: 'Creating an OAuth app — GitHub Docs',
        category: 'provider_docs',
        status: 'fetched',
        httpStatus: 200,
        checkedAt: VERIFIED_ISO,
        excerpt: 'Official steps to register a GitHub OAuth app.',
      },
      {
        url: 'https://github.com/settings/apps/new',
        title: 'GitHub App Registration Entry Point',
        category: 'registration_portal',
        status: 'redirected_to_login',
        httpStatus: 302,
        redirectTarget:
          'https://github.com/login?return_to=https%3A%2F%2Fgithub.com%2Fsettings%2Fapps%2Fnew',
        checkedAt: VERIFIED_ISO,
        excerpt: 'HTTP 302 redirect to GitHub login wall.',
      },
    ],
    qaVerificationNotes: [
      {
        claim: 'GitHub is available under Composio-managed OAuth (GITHUB)',
        sourceUrl: 'https://docs.composio.dev/toolkits/managed-auth',
        dateChecked: VERIFIED_DATE,
        status: 'confirmed',
        note: 'Verified live in managed-auth.md table under "Composio-managed OAuth available (139)".',
      },
      {
        claim: 'Official URL for GitHub Apps vs OAuth Apps comparison',
        sourceUrl:
          'https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps',
        dateChecked: VERIFIED_DATE,
        status: 'corrected',
        note: 'Legacy path /apps/creating-github-apps/.../deciding-between-a-github-app-and-a-github-oauth-app returned HTTP 404; updated to verified HTTP 200 path under /apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps.',
      },
      {
        claim: 'Registration entry point requires GitHub sign-in',
        sourceUrl: 'https://github.com/settings/apps/new',
        dateChecked: VERIFIED_DATE,
        status: 'confirmed',
        note: 'Observed HTTP 302 redirect to https://github.com/login?return_to=... during live probe.',
      },
    ],
  },

  {
    id: 'slack',
    kind: 'ready',
    providerName: 'Slack',
    providerDomain: 'slack.com',
    providerWebsite: 'https://slack.com',
    summary:
      'Distinguish Composio-managed Slack vs Slackbot, internal single-workspace install, unlisted customer pilot (OAuth v2), and listed commercial Slack Marketplace distribution.',
    createdAt: VERIFIED_ISO,
    updatedAt: VERIFIED_ISO,
    recommendedRoute: 'composio_managed',
    routeLabel: 'Composio-managed OAuth (SLACK or SLACKBOT)',
    immediateNextAction:
      'Pick Composio’s SLACK toolkit (user-token workspace actions) or SLACKBOT toolkit (bot posting + workspace read) to connect today—unless you need custom bot branding, custom slash commands/events, or a Slack Marketplace listing.',
    routeReasoning:
      'Composio provides TWO production-ready managed Slack OAuth apps—SLACK (174 tools, acts as user) and SLACKBOT (108 tools, acts as bot with read access). Register your own Slack app only when you need custom app branding/identity, dedicated rate limits, custom triggers, or Slack Marketplace distribution.',
    composioStatus: {
      status: 'managed_available',
      toolkitName: 'Slack',
      toolkitSlug: 'SLACK',
      toolkitDocUrl: 'https://docs.composio.dev/toolkits/slack',
      secondaryToolkits: [
        {
          name: 'Slackbot',
          slug: 'SLACKBOT',
          docUrl: 'https://docs.composio.dev/toolkits/slackbot',
          managed: true,
        },
      ],
      directoryUrl: 'https://docs.composio.dev/toolkits/managed-auth',
      checkedAt: VERIFIED_ISO,
      note: 'Both Slack (SLACK, 174 tools, user-scoped) and Slackbot (SLACKBOT, 108 tools, bot identity) are listed under "Composio-managed OAuth available". Composio notes the two managed apps have different rate limits and trigger capabilities.',
    },
    socialLoginCheck: {
      thirdPartyOAuthVerified: true,
      onlyConsumerSocialLoginDetected: false,
      summary:
        'Verified: Slack supports full third-party developer app registration and OAuth 2.0 v2 installation across external customer workspaces (separate from "Sign in with Slack").',
      evidence: {
        sourceUrl: 'https://docs.slack.dev/authentication/installing-with-oauth',
        sourceTitle: 'Installing via OAuth authorization code flow — Slack Developer Docs',
        dateChecked: VERIFIED_DATE,
        verificationMethod: 'documented',
        excerpt:
          'Slack apps are installed with a v2 OAuth 2.0 flow allowing a user in any Slack workspace to install your app and grant specific bot/user scopes.',
      },
    },
    followUpQuestion: {
      question: 'Will customers install this in their own Slack workspaces, and do you need your own branded Slack app?',
      context:
        'Slack separates apps into Undistributed (single workspace), Unlisted Distributed (customer pilot via OAuth v2), and Listed Distributed (Slack Marketplace review).',
      defaultOptionId: 'composio-managed',
      options: [
        {
          id: 'composio-managed',
          label: 'Use Composio-managed Slack / Slackbot',
          description:
            'Fastest path for AI agents: users connect their workspace via Composio’s managed OAuth app (no Slack app creation required).',
          recommendedRoute: 'composio_managed',
          routeLabel: 'Composio-managed OAuth (SLACK or SLACKBOT)',
          immediateNextAction:
            'Choose SLACK (user actions) or SLACKBOT (bot messaging & triggers) in Composio and test a workspace connection immediately.',
          routeReasoning:
            'Avoids building OAuth v2 distribution and Slack Marketplace submission while supporting multi-workspace installs out of the box.',
          additionalPrerequisites: [],
          approvalWaitOverride: 'No Slack platform review required — ready today (customer workspace admins may still approve app installs).',
        },
        {
          id: 'internal-workspace',
          label: 'Internal use in one Slack workspace only',
          description:
            'Build an undistributed Slack app tied to a single company workspace.',
          recommendedRoute: 'register_own_app',
          routeLabel: 'Register an Undistributed Slack App (internal workspace)',
          immediateNextAction:
            'Create an app at https://api.slack.com/apps, add required Bot/User scopes, and click "Install App to Workspace".',
          routeReasoning:
            'Per Slack’s Distribution docs, an undistributed app resides in one workspace and issues an immediate access token without enabling public distribution or OAuth v2 multi-workspace flows.',
          additionalPrerequisites: [
            'Internal Slack Workspace Admin must approve the app if workspace app approval is enabled.',
          ],
          approvalWaitOverride: 'No Slack review required. Ready as soon as your internal workspace admin approves.',
        },
        {
          id: 'customer-pilot',
          label: 'Customer pilot in external workspaces (unlisted)',
          description:
            'Branded Slack app installed by pilot customers via a direct "Add to Slack" OAuth v2 link without public Marketplace listing.',
          recommendedRoute: 'register_own_app',
          routeLabel: 'Register an Unlisted Distributed Slack App (OAuth v2)',
          immediateNextAction:
            'Create a Slack app at https://api.slack.com/apps, configure OAuth v2 Redirect URLs, remove hardcoded tokens, and enable Public Distribution (without submitting to Slack Marketplace).',
          routeReasoning:
            'Slack supports unlisted distributed apps: you can distribute via OAuth v2 to external customer workspaces immediately without passing Slack Marketplace review, though customers see an unreviewed/external app notice and workspace admins must approve.',
          additionalPrerequisites: [
            'HTTPS Redirect URL configured under OAuth & Permissions.',
            'Each customer’s Slack Workspace Admin may need to approve installing an unlisted app.',
          ],
          approvalWaitOverride: 'No Slack Marketplace review required for unlisted pilots; per-customer Workspace Admin approval still applies.',
        },
        {
          id: 'commercial-marketplace',
          label: 'Commercial distribution via Slack Marketplace',
          description:
            'Publicly listed, reviewed Slack app discoverable in the Slack Marketplace with full trust signals.',
          recommendedRoute: 'register_own_app',
          routeLabel: 'Register a Listed Distributed Slack App + Marketplace Review',
          immediateNextAction:
            'Build and test your OAuth v2 app across multiple workspaces, complete Slack’s security/UX checklist, and submit for Slack Marketplace review.',
          routeReasoning:
            'Commercial distribution through the Slack Marketplace removes external-app friction and increases enterprise trust, but adds formal Slack App Review work.',
          additionalPrerequisites: [
            'Published privacy policy, support page, and complete OAuth v2 multi-workspace installation flow.',
            'Formal Slack Marketplace reviewer approval before public listing.',
          ],
          approvalWaitOverride: 'Timeline unverified (Slack review takes multiple rounds depending on feedback; verify current SLA in Slack Marketplace submission portal).',
        },
      ],
    },
    prerequisites: [
      {
        text: 'A Slack workspace where you have permission to create and test a Slack app (or a free Slack developer sandbox workspace).',
        actor: 'developer',
        required: true,
        evidence: {
          sourceUrl: 'https://docs.slack.dev/app-management/distribution',
          sourceTitle: 'App lifecycle & distribution — Slack Developer Docs',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        text: 'Customer Workspace Admin approval when enterprise workspaces enforce Approved Apps policies.',
        actor: 'workspace_admin',
        required: true,
        evidence: {
          sourceUrl: 'https://docs.slack.dev/authentication/installing-with-oauth',
          sourceTitle: 'Installing via OAuth authorization code flow — Slack Developer Docs',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        text: 'Slack Marketplace reviewer sign-off ONLY if pursuing commercial listed distribution (not required for Composio-managed, internal, or unlisted pilots).',
        actor: 'provider_reviewer',
        required: false,
        evidence: {
          sourceUrl: 'https://docs.slack.dev/slack-marketplace',
          sourceTitle: 'Slack Marketplace — Slack Developer Docs',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
    ],
    steps: [
      {
        stepNumber: 1,
        title: 'Decide between Composio-managed (SLACK vs SLACKBOT) and custom Slack app',
        instruction:
          'Verify whether Composio’s SLACK (user-token workspace actions) or SLACKBOT (bot posting + workspace reads) covers your agent’s tools and branding needs before building a custom Slack app.',
        actor: 'developer',
        directUrl: 'https://docs.composio.dev/toolkits/slack',
        directUrlLabel: 'Composio Slack Toolkit Docs',
        completionSignal:
          'Confirmed either SLACK/SLACKBOT managed route or custom Slack app distribution tier (undistributed, unlisted, or listed).',
        verificationMethod: 'documented',
        evidence: {
          sourceUrl: 'https://docs.composio.dev/toolkits/slack',
          sourceTitle: 'Composio Toolkit Docs: Slack (SLACK)',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        stepNumber: 2,
        title: 'Open Slack App Management dashboard and sign in',
        instruction:
          'Navigate to https://api.slack.com/apps?new_app=1. The agent probed this endpoint and received HTTP 200 on the public landing page, which gates app creation behind workspace sign-in.',
        actor: 'developer',
        directUrl: 'https://api.slack.com/apps?new_app=1',
        directUrlLabel: 'Slack Your Apps Portal',
        completionSignal:
          'Signed into your Slack workspace and created the app shell (from scratch or via App Manifest).',
        verificationMethod: 'tested',
        evidence: {
          sourceUrl: 'https://api.slack.com/apps?new_app=1',
          sourceTitle: 'Slack App Creation Portal (Live Probe)',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'tested',
          excerpt:
            'Live HTTP probe returned HTTP 200 on the Slack App Management page; creating an app requires signing in to a Slack workspace.',
        },
      },
      {
        stepNumber: 3,
        title: 'Configure minimal OAuth v2 Bot/User scopes and Redirect URLs',
        instruction:
          'Under OAuth & Permissions, add only the exact granular v2 scopes needed (avoid requesting excessive permissions that cause workspace admins to reject installs) and register your HTTPS Redirect URL.',
        actor: 'developer',
        directUrl: 'https://docs.slack.dev/authentication/installing-with-oauth',
        directUrlLabel: 'Slack OAuth v2 Guide',
        completionSignal:
          'Redirect URL saved, scopes listed, and Client ID + Client Secret copied into Composio custom auth config or server env.',
        verificationMethod: 'documented',
        evidence: {
          sourceUrl: 'https://docs.slack.dev/authentication/installing-with-oauth',
          sourceTitle: 'Installing via OAuth authorization code flow — Slack Developer Docs',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        stepNumber: 4,
        title: 'Enable Manage Distribution for external workspaces (pilot or commercial)',
        instruction:
          'If customers outside your workspace will install the app, open Manage Distribution, satisfy Slack’s checklist (remove hardcoded workspace info, verify HTTPS redirect URLs), and activate Public Distribution.',
        actor: 'developer',
        directUrl: 'https://docs.slack.dev/app-management/distribution',
        directUrlLabel: 'Slack Distribution Guide',
        completionSignal:
          'A test user in a second external Slack workspace successfully completes the OAuth v2 install flow.',
        verificationMethod: 'documented',
        evidence: {
          sourceUrl: 'https://docs.slack.dev/app-management/distribution',
          sourceTitle: 'App lifecycle & distribution — Slack Developer Docs',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        stepNumber: 5,
        title: 'Submit for Slack Marketplace review (commercial distribution only)',
        instruction:
          'If listing publicly in the Slack Marketplace, complete Slack’s app listing details, support links, and review checklist, then submit to Slack’s reviewers.',
        actor: 'provider_reviewer',
        directUrl: 'https://docs.slack.dev/slack-marketplace',
        directUrlLabel: 'Slack Marketplace Docs',
        completionSignal:
          'Slack review team approves the listing and the app appears in the Slack Marketplace.',
        verificationMethod: 'documented',
        evidence: {
          sourceUrl: 'https://docs.slack.dev/slack-marketplace',
          sourceTitle: 'Slack Marketplace — Slack Developer Docs',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
    ],
    agentProbe: {
      entryPointUrl: 'https://api.slack.com/apps?new_app=1',
      status: 'stopped_at_signin',
      httpStatus: 200,
      observedFields: [],
      agentPreparedItems: [
        'Verified BOTH SLACK (174 tools) and SLACKBOT (108 tools) under Composio-managed OAuth available.',
        'Verified Slack’s 3-tier distribution model (Undistributed, Unlisted Distributed, Listed Distributed) from live Slack docs.',
        'Captured Slackbot custom-auth caveat: verification token / token rotation behavior from Composio’s Slackbot docs.',
        'Probed https://api.slack.com/apps?new_app=1 (HTTP 200 landing; workspace sign-in required to create app).',
      ],
      stoppedReason:
        'https://api.slack.com/apps?new_app=1 returned HTTP 200 for the portal shell, but creating or configuring an app requires signing in to an owned Slack workspace.',
      developerNextAction:
        'Sign in at https://api.slack.com/apps?new_app=1 with your workspace account (or use Composio’s managed SLACK/SLACKBOT directly without creating a Slack app).',
      checkedAt: VERIFIED_ISO,
    },
    effortAndTimeline: {
      handsOnRange: '15–60 minutes',
      handsOnBasis:
        '~15 min using Composio-managed SLACK/SLACKBOT; 45–60 min to configure a custom Slack app with OAuth v2 scopes, redirect URLs, and multi-workspace distribution.',
      approvalWaitStatus: 'timeline_unverified',
      approvalWaitText:
        'No Slack wait for managed/internal/unlisted pilots; Marketplace review timeline unverified',
      approvalWaitBasis:
        'Managed, internal, and unlisted distributed apps do not wait on Slack platform review (only each customer’s Workspace Admin approval). Commercial Slack Marketplace review timeline was not published on the fetched Slack Marketplace overview page ("Timeline unverified").',
      approvalWaitEvidence: {
        sourceUrl: 'https://docs.slack.dev/slack-marketplace',
        sourceTitle: 'Slack Marketplace — Slack Developer Docs',
        dateChecked: VERIFIED_DATE,
        verificationMethod: 'documented',
      },
    },
    blockers: [
      {
        title: 'Slack token rotation invalidating earlier user connections',
        description:
          'Composio’s Slackbot docs note that if Slack token rotation is enabled on a custom Slack app, repeated connections for the same user/app can invalidate older tokens.',
        actor: 'developer',
        nextAction:
          'Check token rotation settings in your Slack app OAuth config and avoid creating duplicate overlapping connections for the same user.',
        evidence: {
          sourceUrl: 'https://docs.composio.dev/toolkits/slackbot',
          sourceTitle: 'Composio Toolkit Docs: Slackbot (SLACKBOT)',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        title: 'Customer Workspace Admin blocks unapproved external apps',
        description:
          'Enterprise Slack workspaces often restrict app installations to workspace admins even for valid OAuth v2 apps.',
        actor: 'workspace_admin',
        nextAction:
          'Request minimal granular scopes and provide customers a short security/scope summary their Slack admin can approve.',
        evidence: {
          sourceUrl: 'https://docs.slack.dev/authentication/installing-with-oauth',
          sourceTitle: 'Installing via OAuth authorization code flow — Slack Developer Docs',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
    ],
    missingFacts: [
      {
        fact: 'Current Slack Marketplace app review turnaround SLA',
        whyItMatters:
          'Needed to schedule launch dates if you choose Listed Distributed commercial distribution.',
        whereToResolve:
          'Review the Slack Marketplace submission guidelines inside your Slack App dashboard under Manage Distribution.',
        resolveUrl: 'https://docs.slack.dev/slack-marketplace',
      },
    ],
    sourceWarnings: [],
    sourcesChecked: [
      {
        url: 'https://docs.composio.dev/toolkits/managed-auth',
        finalUrl: 'https://docs.composio.dev/toolkits/managed-auth.md',
        title: 'Composio Managed OAuth Apps Directory',
        category: 'composio_directory',
        status: 'fetched',
        httpStatus: 200,
        checkedAt: VERIFIED_ISO,
        excerpt: 'Both SLACK and SLACKBOT verified under Composio-managed OAuth available.',
      },
      {
        url: 'https://docs.composio.dev/toolkits/slack',
        finalUrl: 'https://docs.composio.dev/toolkits/slack.md',
        title: 'Composio Toolkit Docs: Slack (SLACK)',
        category: 'composio_directory',
        status: 'fetched',
        httpStatus: 200,
        checkedAt: VERIFIED_ISO,
        excerpt: 'Tools: 174, Triggers: 9, Composio-managed OAuth available: Yes.',
      },
      {
        url: 'https://docs.composio.dev/toolkits/slackbot',
        finalUrl: 'https://docs.composio.dev/toolkits/slackbot.md',
        title: 'Composio Toolkit Docs: Slackbot (SLACKBOT)',
        category: 'composio_directory',
        status: 'fetched',
        httpStatus: 200,
        checkedAt: VERIFIED_ISO,
        excerpt: 'Tools: 108, Triggers: 9, bot messaging + workspace read; notes token rotation caveat.',
      },
      {
        url: 'https://docs.slack.dev/authentication/installing-with-oauth',
        title: 'Installing via OAuth authorization code flow — Slack Developer Docs',
        category: 'provider_docs',
        status: 'fetched',
        httpStatus: 200,
        checkedAt: VERIFIED_ISO,
        excerpt: 'Slack apps use v2 OAuth 2.0 flow with granular scopes for multi-workspace installation.',
      },
      {
        url: 'https://docs.slack.dev/app-management/distribution',
        finalUrl: 'https://docs.slack.dev/app-management/distribution.md',
        title: 'App lifecycle & distribution — Slack Developer Docs',
        category: 'provider_docs',
        status: 'fetched',
        httpStatus: 200,
        checkedAt: VERIFIED_ISO,
        excerpt: 'Defines Undistributed, Unlisted Distributed, and Listed Distributed apps.',
      },
      {
        url: 'https://docs.slack.dev/slack-marketplace',
        finalUrl: 'https://docs.slack.dev/slack-marketplace.md',
        title: 'Slack Marketplace — Slack Developer Docs',
        category: 'verification_policy',
        status: 'fetched',
        httpStatus: 200,
        checkedAt: VERIFIED_ISO,
        excerpt: 'Overview of commercial listing in the Slack Marketplace.',
      },
      {
        url: 'https://api.slack.com/apps?new_app=1',
        title: 'Slack App Management Portal',
        category: 'registration_portal',
        status: 'fetched',
        httpStatus: 200,
        checkedAt: VERIFIED_ISO,
        excerpt: 'Public portal shell loads (HTTP 200); workspace sign-in required to register an app.',
      },
    ],
    qaVerificationNotes: [
      {
        claim: 'Composio offers two managed Slack toolkits (SLACK and SLACKBOT)',
        sourceUrl: 'https://docs.composio.dev/toolkits/slack',
        dateChecked: VERIFIED_DATE,
        status: 'confirmed',
        note: 'Confirmed live across managed-auth.md, slack.md (174 tools), and slackbot.md (108 tools).',
      },
      {
        claim: 'Slack distribution tiers documentation URL',
        sourceUrl: 'https://docs.slack.dev/app-management/distribution',
        dateChecked: VERIFIED_DATE,
        status: 'corrected',
        note: 'Initial guess /app-management/distributing-apps returned 404; located official live URL via docs.slack.dev/llms.txt at /app-management/distribution.',
      },
      {
        claim: 'Slack Marketplace review turnaround SLA',
        sourceUrl: 'https://docs.slack.dev/slack-marketplace',
        dateChecked: VERIFIED_DATE,
        status: 'could_not_verify',
        note: 'No fixed review SLA published on the fetched Slack Marketplace page; marked "Timeline unverified".',
      },
    ],
  },

  {
    id: 'google-drive',
    kind: 'ready',
    providerName: 'Google Drive',
    providerDomain: 'drive.google.com',
    providerWebsite: 'https://drive.google.com',
    summary:
      'Understand how the exact Drive files your agent accesses determine whether you can use Composio-managed Google Drive, stay on non-sensitive `drive.file`, or trigger Google OAuth verification and CASA security assessment.',
    createdAt: VERIFIED_ISO,
    updatedAt: VERIFIED_ISO,
    recommendedRoute: 'composio_managed',
    routeLabel: 'Composio-managed OAuth (or custom Google Cloud OAuth with scope review)',
    immediateNextAction:
      'Start with Composio-managed Google Drive (GOOGLEDRIVE) to avoid Google OAuth app verification and CASA assessment during initial launch. If you must show your own brand on Google’s consent screen, design around `drive.file` (non-sensitive) before requesting broad `drive` / `drive.readonly` restricted scopes.',
    routeReasoning:
      'Google Drive is listed under "Composio-managed OAuth available" (GOOGLEDRIVE, 105 tools). If you register your own Google Cloud OAuth app for external users, Google classifies broad Drive access (`drive`, `drive.readonly`) as Restricted Scopes requiring formal OAuth app verification and a CASA security assessment—whereas `drive.file` (files created or opened by your app) avoids restricted-scope review.',
    composioStatus: {
      status: 'managed_available',
      toolkitName: 'Google Drive',
      toolkitSlug: 'GOOGLEDRIVE',
      toolkitDocUrl: 'https://docs.composio.dev/toolkits/googledrive',
      directoryUrl: 'https://docs.composio.dev/toolkits/managed-auth',
      checkedAt: VERIFIED_ISO,
      note: 'Listed under "Composio-managed OAuth available" as Google Drive (GOOGLEDRIVE, 105 tools, 7 triggers). Composio’s toolkit docs explicitly note: use your own Google OAuth app when you want your app’s name on Google’s consent screen, a dedicated API quota, or scopes Composio’s managed app doesn’t cover.',
    },
    socialLoginCheck: {
      thirdPartyOAuthVerified: true,
      onlyConsumerSocialLoginDetected: false,
      summary:
        'Verified: Google Cloud provides full third-party OAuth 2.0 client registration for Google Drive API access, with explicit scope tiers (non-sensitive, sensitive, restricted) separate from basic "Sign in with Google" identity scopes.',
      evidence: {
        sourceUrl: 'https://support.google.com/cloud/answer/13463073?hl=en',
        sourceTitle: 'OAuth App Verification Help Center — Google Cloud Help',
        dateChecked: VERIFIED_DATE,
        verificationMethod: 'documented',
        excerpt:
          'Apps that request access to scopes categorized as sensitive or restricted must complete Google’s OAuth app verification before being granted access.',
      },
    },
    followUpQuestion: {
      question: 'Which Google Drive files does your agent need to read or modify?',
      context:
        'In Google Drive, file-access scope directly determines whether your own OAuth app avoids verification, needs lightweight brand verification, or triggers full restricted-scope verification + CASA security assessment.',
      defaultOptionId: 'composio-managed-drive',
      options: [
        {
          id: 'composio-managed-drive',
          label: 'Use Composio-managed Google Drive (skip own Google review for now)',
          description:
            'Connect customer Google Drives immediately via Composio’s verified OAuth app (GOOGLEDRIVE).',
          recommendedRoute: 'composio_managed',
          routeLabel: 'Composio-managed OAuth (GOOGLEDRIVE)',
          immediateNextAction:
            'Use the GOOGLEDRIVE toolkit in Composio with managed OAuth to test and ship without waiting on Google OAuth verification.',
          routeReasoning:
            'Avoids the 100-user unverified app cap and restricted-scope CASA security assessment while you validate your agent.',
          additionalPrerequisites: [],
          approvalWaitOverride: 'No Google review wait — ready today via Composio-managed OAuth.',
        },
        {
          id: 'user-picked-files',
          label: 'Own OAuth app — only files the user creates or picks (`drive.file`)',
          description:
            'Narrow per-file access via Google Picker or files created by your agent.',
          recommendedRoute: 'register_own_app',
          routeLabel: 'Register own Google OAuth App (Non-sensitive `drive.file` scope)',
          immediateNextAction:
            'Create a Google Cloud OAuth client, enable Google Drive API, and request only `https://www.googleapis.com/auth/drive.file` (avoiding restricted scopes).',
          routeReasoning:
            'Google’s OAuth Verification Help Center confirms apps using only non-sensitive scopes do not require sensitive/restricted verification—only lightweight brand verification if you want to display your app name and logo on the consent screen.',
          additionalPrerequisites: [
            'Verified domain + public homepage and privacy policy if completing lightweight brand verification.',
          ],
          approvalWaitOverride:
            'No restricted-scope review or CASA assessment; lightweight brand verification only if showing custom logo/name (timeline unverified).',
        },
        {
          id: 'full-drive-access',
          label: 'Own OAuth app — search/read existing Drive files (`drive.readonly` / `drive`)',
          description:
            'Broad read or read/write access across files the user did not create with your app.',
          recommendedRoute: 'register_own_app',
          routeLabel: 'Register own Google OAuth App + Restricted Scope Verification & CASA',
          immediateNextAction:
            'Create a production Google Cloud project, narrow scopes as far as possible, prepare for the 100-user unverified cap during testing, and budget time for Google Restricted Scope Verification + annual CASA security assessment.',
          routeReasoning:
            'Broad Drive scopes (`drive`, `drive.readonly`, `drive.metadata.readonly`) are categorized as Restricted Scopes. External apps beyond 100 users must pass Google’s OAuth app verification, scope justification video, and annual CASA security assessment.',
          additionalPrerequisites: [
            'Verified homepage domain, privacy policy, and YouTube demo video proving minimal scope use.',
            'Annual Cloud Application Security Assessment (CASA) for restricted Drive scopes.',
            'Separate development/staging vs production Google Cloud projects.',
          ],
          approvalWaitOverride:
            'External review + CASA security assessment required before exceeding 100 external users (exact review duration unverified on fetched summary pages; plan multi-week lead time).',
        },
      ],
    },
    prerequisites: [
      {
        text: 'Google Cloud project with the Google Drive API enabled (separate dev/staging and production projects per Google policy).',
        actor: 'developer',
        required: true,
        evidence: {
          sourceUrl: 'https://support.google.com/cloud/answer/13464323?hl=en',
          sourceTitle: 'Exemptions & Testing/Production Projects — Google Cloud Help',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        text: 'Verified domain and public homepage/privacy policy for brand verification and external OAuth publishing.',
        actor: 'developer',
        required: true,
        evidence: {
          sourceUrl: 'https://support.google.com/cloud/answer/13464321?hl=en',
          sourceTitle: 'Verification requirements — Google Cloud Help',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        text: 'Google Workspace Admin allowlisting if enterprise customers block third-party apps accessing Google Drive.',
        actor: 'workspace_admin',
        required: false,
        evidence: {
          sourceUrl: 'https://support.google.com/cloud/answer/13463073?hl=en',
          sourceTitle: 'OAuth App Verification Help Center — Google Cloud Help',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        text: 'Google Trust & Safety OAuth verification reviewer (plus CASA assessor for restricted Drive scopes) when publishing a custom External app past 100 users.',
        actor: 'provider_reviewer',
        required: false,
        evidence: {
          sourceUrl: 'https://support.google.com/cloud/answer/13463073?hl=en',
          sourceTitle: 'OAuth App Verification Help Center — Google Cloud Help',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
    ],
    steps: [
      {
        stepNumber: 1,
        title: 'Audit Drive scopes before registering your own OAuth app',
        instruction:
          'Check whether Composio-managed GOOGLEDRIVE works for launch. If building your own Google OAuth app, prefer `https://www.googleapis.com/auth/drive.file` (per-file access) over broad `drive` or `drive.readonly` scopes whenever possible.',
        actor: 'developer',
        directUrl: 'https://developers.google.com/workspace/drive/api/guides/api-specific-auth?hl=en',
        directUrlLabel: 'Google Drive API Scopes Guide',
        completionSignal:
          'Documented minimal scope list classifying each scope as non-sensitive, sensitive, or restricted.',
        verificationMethod: 'documented',
        evidence: {
          sourceUrl: 'https://developers.google.com/workspace/drive/api/guides/api-specific-auth?hl=en',
          sourceTitle: 'Choose Google Drive API scopes — Google for Developers',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        stepNumber: 2,
        title: 'Open Google Cloud Console and enable Google Drive API (sign-in required)',
        instruction:
          'Sign into Google Cloud Console (the agent probed the credentials URL and hit Google Accounts login redirect), select/create your project, go to APIs & Services → Library, and enable Google Drive API.',
        actor: 'developer',
        directUrl: 'https://console.cloud.google.com/apis/credentials',
        directUrlLabel: 'Google Cloud Credentials Console',
        completionSignal:
          'Google Drive API shows as Enabled in your Google Cloud project.',
        verificationMethod: 'tested',
        evidence: {
          sourceUrl: 'https://console.cloud.google.com/apis/credentials',
          sourceTitle: 'Google Cloud Credentials Console (Live Probe)',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'tested',
          excerpt:
            'Live HTTP probe returned 302 redirecting to https://accounts.google.com/ServiceLogin?service=cloudconsole...',
        },
      },
      {
        stepNumber: 3,
        title: 'Configure OAuth Consent Screen and create Web Application Client ID',
        instruction:
          'Set User Type (Internal for single Workspace org, External for customers, or Personal mode for single-creator testing—note Personal mode cannot be converted later). Add your scopes and Authorized Redirect URI, then create an OAuth 2.0 Client ID.',
        actor: 'developer',
        directUrl: 'https://docs.composio.dev/toolkits/googledrive',
        directUrlLabel: 'Composio Google Drive Custom Auth FAQ',
        completionSignal:
          'OAuth Client ID and Client Secret generated and stored server-side (or in Composio custom auth config).',
        verificationMethod: 'documented',
        evidence: {
          sourceUrl: 'https://docs.composio.dev/toolkits/googledrive',
          sourceTitle: 'Composio Toolkit Docs: Google Drive (GOOGLEDRIVE)',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        stepNumber: 4,
        title: 'Submit for Brand Verification or Restricted Scope Verification + CASA',
        instruction:
          'Before exceeding 100 external users (or to remove the "unverified app" warning screen), publish the production project to "In Production" and submit for Google OAuth verification. If requesting restricted Drive scopes, complete the required Security Assessment (CASA).',
        actor: 'provider_reviewer',
        directUrl: 'https://support.google.com/cloud/answer/13464321?hl=en',
        directUrlLabel: 'Google Verification Requirements',
        completionSignal:
          'Google OAuth consent screen status shows Verified and the 100-user cap is lifted.',
        verificationMethod: 'documented',
        evidence: {
          sourceUrl: 'https://support.google.com/cloud/answer/13464321?hl=en',
          sourceTitle: 'Verification requirements — Google Cloud Help',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
    ],
    agentProbe: {
      entryPointUrl: 'https://console.cloud.google.com/apis/credentials',
      status: 'stopped_at_signin',
      httpStatus: 302,
      redirectTarget:
        'https://accounts.google.com/ServiceLogin?service=cloudconsole&continue=https://console.cloud.google.com/apis/credentials',
      observedFields: [],
      agentPreparedItems: [
        'Verified Google Drive is listed under Composio-managed OAuth available (GOOGLEDRIVE, 105 tools).',
        'Verified Google’s non-sensitive vs sensitive vs restricted scope verification rules and the 100-user limited-audience cap.',
        'Verified Google’s Personal mode one-time warning (cannot be converted to External later).',
        'Probed https://console.cloud.google.com/apis/credentials and confirmed HTTP 302 sign-in wall.',
      ],
      stoppedReason:
        'Live HTTP probe of https://console.cloud.google.com/apis/credentials returned HTTP 302 redirecting to Google Accounts sign-in. Google Cloud project ownership is required.',
      developerNextAction:
        'Sign into Google Cloud Console under your company Google account (or use Composio-managed GOOGLEDRIVE directly to avoid building a Google Cloud app first).',
      checkedAt: VERIFIED_ISO,
    },
    effortAndTimeline: {
      handsOnRange: '20 minutes (managed) to 2–6 hours (custom + verification prep)',
      handsOnBasis:
        '~20 min via Composio-managed GOOGLEDRIVE or dev/testing Google Cloud client; 2–6 hours to prepare verified homepage, privacy policy, scope demo video, and CASA submission materials for restricted scopes.',
      approvalWaitStatus: 'timeline_unverified',
      approvalWaitText:
        'No wait for managed/internal/under-100 testing; Google verification & CASA duration unverified on fetched pages',
      approvalWaitBasis:
        'Google explicitly exempts Internal apps, Personal mode, and Limited Audience (<100 users with unverified screen) from mandatory verification. Exact review turnaround days for sensitive/restricted verification and CASA were not published on the fetched Help Center summary pages ("Timeline unverified").',
      approvalWaitEvidence: {
        sourceUrl: 'https://support.google.com/cloud/answer/13464323?hl=en',
        sourceTitle: 'When is verification not needed — Google Cloud Help',
        dateChecked: VERIFIED_DATE,
        verificationMethod: 'documented',
      },
    },
    blockers: [
      {
        title: '100-user cap and "unverified app" warning screen on custom External apps',
        description:
          'Custom External apps in testing or unverified production hit a hard 100-user cap and show a scary warning screen to end users.',
        actor: 'provider_reviewer',
        nextAction:
          'Use Composio-managed GOOGLEDRIVE during launch, or restrict scopes to `drive.file` and submit brand verification early.',
        evidence: {
          sourceUrl: 'https://support.google.com/cloud/answer/13464323?hl=en',
          sourceTitle: 'Exemptions & Limited Audience Cap — Google Cloud Help',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        title: 'Personal mode lock-in trap',
        description:
          'Google documents that configuring an OAuth client in Personal mode is a one-time irreversible choice—it cannot be converted to External or Internal later.',
        actor: 'developer',
        nextAction:
          'Choose External (in Testing status) rather than Personal mode if you ever plan to onboard customers on that project.',
        evidence: {
          sourceUrl: 'https://support.google.com/cloud/answer/13464323?hl=en',
          sourceTitle: 'Personal mode apps — Google Cloud Help',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
      {
        title: 'Annual CASA Security Assessment for restricted Drive scopes',
        description:
          'Requesting restricted scopes (`drive`, `drive.readonly`) requires completing Google’s Security Assessment (CASA) and annual recertification.',
        actor: 'provider_reviewer',
        nextAction:
          'Redesign agent workflows around `drive.file` + Google Picker where possible, or rely on Composio-managed GOOGLEDRIVE until CASA budget/timeline is allocated.',
        evidence: {
          sourceUrl: 'https://support.google.com/cloud/answer/13463073?hl=en',
          sourceTitle: 'OAuth App Verification Help Center — Google Cloud Help',
          dateChecked: VERIFIED_DATE,
          verificationMethod: 'documented',
        },
      },
    ],
    missingFacts: [
      {
        fact: 'Exact Google OAuth verification & CASA Tier 2/3 turnaround time and lab fees',
        whyItMatters:
          'Impacts launch schedule and compliance budget when requesting restricted Drive scopes on your own OAuth app.',
        whereToResolve:
          'Check Google Cloud Help’s Security Assessment (CASA) subpage and FAQ inside the OAuth App Verification Help Center.',
        resolveUrl: 'https://support.google.com/cloud/answer/13463073?hl=en',
      },
    ],
    sourceWarnings: [],
    sourcesChecked: [
      {
        url: 'https://docs.composio.dev/toolkits/managed-auth',
        finalUrl: 'https://docs.composio.dev/toolkits/managed-auth.md',
        title: 'Composio Managed OAuth Apps Directory',
        category: 'composio_directory',
        status: 'fetched',
        httpStatus: 200,
        checkedAt: VERIFIED_ISO,
        excerpt: 'Google Drive (GOOGLEDRIVE) verified under Composio-managed OAuth available.',
      },
      {
        url: 'https://docs.composio.dev/toolkits/googledrive',
        finalUrl: 'https://docs.composio.dev/toolkits/googledrive.md',
        title: 'Composio Toolkit Docs: Google Drive (GOOGLEDRIVE)',
        category: 'composio_directory',
        status: 'fetched',
        httpStatus: 200,
        checkedAt: VERIFIED_ISO,
        excerpt: 'Auth: OAUTH2, S2S_OAUTH2; Composio-managed OAuth available: Yes; 105 tools.',
      },
      {
        url: 'https://developers.google.com/workspace/drive/api/guides/api-specific-auth?hl=en',
        title: 'Choose Google Drive API scopes — Google for Developers',
        category: 'provider_docs',
        status: 'fetched',
        httpStatus: 200,
        checkedAt: VERIFIED_ISO,
        excerpt: 'Documents Drive API scopes including drive.file and drive.metadata.readonly.',
      },
      {
        url: 'https://support.google.com/cloud/answer/13463073?hl=en',
        title: 'OAuth App Verification Help Center — Google Cloud Help',
        category: 'verification_policy',
        status: 'fetched',
        httpStatus: 200,
        checkedAt: VERIFIED_ISO,
        excerpt:
          'Explains non-sensitive, sensitive, and restricted scopes, brand verification, and Security Assessment (CASA).',
      },
      {
        url: 'https://support.google.com/cloud/answer/13464321?hl=en',
        title: 'Verification requirements — Google Cloud Help',
        category: 'verification_policy',
        status: 'fetched',
        httpStatus: 200,
        checkedAt: VERIFIED_ISO,
        excerpt: 'Documents brand verification and homepage/domain requirements.',
      },
      {
        url: 'https://support.google.com/cloud/answer/13464323?hl=en',
        title: 'Exemptions & Limited Audience Cap — Google Cloud Help',
        category: 'verification_policy',
        status: 'fetched',
        httpStatus: 200,
        checkedAt: VERIFIED_ISO,
        excerpt:
          'Documents Personal mode lock-in, Limited Audience (<100 users) cap, and separate dev/prod project policy.',
      },
      {
        url: 'https://console.cloud.google.com/apis/credentials',
        title: 'Google Cloud Credentials Console',
        category: 'registration_portal',
        status: 'redirected_to_login',
        httpStatus: 302,
        redirectTarget:
          'https://accounts.google.com/ServiceLogin?service=cloudconsole&continue=https://console.cloud.google.com/apis/credentials',
        checkedAt: VERIFIED_ISO,
        excerpt: 'HTTP 302 redirect to Google Accounts sign-in.',
      },
    ],
    qaVerificationNotes: [
      {
        claim: 'Google Drive is available under Composio-managed OAuth (GOOGLEDRIVE)',
        sourceUrl: 'https://docs.composio.dev/toolkits/googledrive',
        dateChecked: VERIFIED_DATE,
        status: 'confirmed',
        note: 'Verified live in managed-auth.md and googledrive.md (105 tools, 7 triggers).',
      },
      {
        claim: 'Personal mode apps cannot be converted to External or Internal later, and Limited Audience cap is 100 users',
        sourceUrl: 'https://support.google.com/cloud/answer/13464323?hl=en',
        dateChecked: VERIFIED_DATE,
        status: 'confirmed',
        note: 'Verified verbatim from Google Cloud Help answer 13464323.',
      },
      {
        claim: 'Exact verification turnaround time in business days/weeks',
        sourceUrl: 'https://support.google.com/cloud/answer/13463073?hl=en',
        dateChecked: VERIFIED_DATE,
        status: 'could_not_verify',
        note: 'Summary pages did not publish a fixed turnaround SLA; labeled "Timeline unverified" rather than guessing.',
      },
    ],
  },
];

// Evidence is applied from readyEvidence.ts: only excerpts checked against the live pages survive.
export const READY_GUIDES: IntegrationGuide[] = RAW_READY_GUIDES.map(applyReadyEvidence);
