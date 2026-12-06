export type RecommendedRoute =
  | 'composio_managed'
  | 'register_own_app'
  | 'provider_alternative'
  | 'unverified';

export type ActorRole = 'developer' | 'workspace_admin' | 'provider_reviewer';

export type VerificationMethod = 'documented' | 'tested' | 'unverified';

export interface EvidenceRef {
  sourceUrl: string;
  sourceTitle: string;
  dateChecked: string;
  verificationMethod: VerificationMethod;
  excerpt?: string;
  /** Set by the evidence gate. 'model' = Gemini support check, 'human' = reviewed by hand (ready guides). */
  supportCheckedBy?: 'model' | 'human';
}

/** One claim that failed the evidence gate, kept so the developer knows exactly what to check. */
export interface GateFailure {
  claim: string;
  location: string;
  sourceUrl?: string;
  excerpt?: string;
  reason: string;
}

export interface EvidenceGateReport {
  checkedAt: string;
  claimsChecked: number;
  claimsPassed: number;
  supportCheck: 'model' | 'human' | 'unavailable';
  failures: GateFailure[];
}

export interface SourceRecord {
  url: string;
  finalUrl?: string;
  title: string;
  category:
    | 'composio_directory'
    | 'provider_docs'
    | 'registration_portal'
    | 'provider_homepage'
    | 'verification_policy';
  status: 'fetched' | 'redirected_to_login' | 'failed' | 'simulated_unavailable';
  httpStatus?: number;
  redirectTarget?: string;
  checkedAt: string;
  errorReason?: string;
  excerpt?: string;
}

export interface ComposioSecondaryToolkit {
  name: string;
  slug: string;
  docUrl: string;
  managed: boolean;
}

export interface ComposioAuthStatus {
  status: 'managed_available' | 'bring_your_own' | 'not_listed' | 'unverified';
  toolkitName?: string;
  toolkitSlug?: string;
  toolkitDocUrl?: string;
  secondaryToolkits?: ComposioSecondaryToolkit[];
  directoryUrl: string;
  checkedAt: string;
  note: string;
  errorReason?: string;
}

export interface SocialLoginCheck {
  thirdPartyOAuthVerified: boolean;
  onlyConsumerSocialLoginDetected: boolean;
  summary: string;
  evidence?: EvidenceRef;
}

export interface FollowUpOption {
  id: string;
  label: string;
  description: string;
  recommendedRoute: RecommendedRoute;
  routeLabel: string;
  immediateNextAction: string;
  immediateNextActionEvidence?: EvidenceRef;
  routeReasoning: string;
  additionalPrerequisites: string[];
  approvalWaitOverride?: string;
}

export interface FollowUpQuestion {
  question: string;
  context: string;
  defaultOptionId: string;
  options: FollowUpOption[];
}

export interface PrerequisiteItem {
  text: string;
  actor: ActorRole;
  required: boolean;
  evidence?: EvidenceRef;
}

export interface SetupStep {
  stepNumber: number;
  title: string;
  instruction: string;
  actor: ActorRole;
  directUrl?: string;
  directUrlLabel?: string;
  completionSignal: string;
  verificationMethod: VerificationMethod;
  evidence?: EvidenceRef;
}

export interface AgentProbeReport {
  entryPointUrl?: string;
  status:
    | 'inspected_public_screen'
    | 'stopped_at_signin'
    | 'not_found_or_unreachable'
    | 'not_applicable';
  httpStatus?: number;
  redirectTarget?: string;
  observedFields: string[];
  agentPreparedItems: string[];
  stoppedReason: string;
  developerNextAction: string;
  checkedAt: string;
}

export interface EffortAndTimeline {
  handsOnRange: string;
  handsOnBasis: string;
  approvalWaitStatus:
    | 'published_timeline'
    | 'no_published_timeline'
    | 'timeline_unverified'
    | 'no_review_required';
  approvalWaitText: string;
  approvalWaitBasis: string;
  approvalWaitEvidence?: EvidenceRef;
}

export interface BlockerItem {
  title: string;
  description: string;
  actor: ActorRole;
  nextAction: string;
  evidence?: EvidenceRef;
}

export interface MissingFactItem {
  fact: string;
  whyItMatters: string;
  whereToResolve: string;
  resolveUrl?: string;
}

export interface SourceWarning {
  url: string;
  reason: string;
  impact: string;
}

export interface QaVerificationNote {
  claim: string;
  sourceUrl: string;
  dateChecked: string;
  status: 'confirmed' | 'corrected' | 'could_not_verify';
  note: string;
}

export interface IntegrationGuide {
  id: string;
  kind: 'ready' | 'live';
  providerName: string;
  providerDomain: string;
  providerWebsite: string;
  summary: string;
  createdAt: string;
  updatedAt: string;
  recommendedRoute: RecommendedRoute;
  routeLabel: string;
  immediateNextAction: string;
  immediateNextActionEvidence?: EvidenceRef;
  routeReasoning: string;
  composioStatus: ComposioAuthStatus;
  socialLoginCheck: SocialLoginCheck;
  followUpQuestion?: FollowUpQuestion;
  prerequisites: PrerequisiteItem[];
  steps: SetupStep[];
  agentProbe: AgentProbeReport;
  effortAndTimeline: EffortAndTimeline;
  blockers: BlockerItem[];
  missingFacts: MissingFactItem[];
  sourceWarnings: SourceWarning[];
  sourcesChecked: SourceRecord[];
  qaVerificationNotes?: QaVerificationNote[];
  simulatedUnavailablePatterns?: string[];
  evidenceGate?: EvidenceGateReport;
  model?: string;
}

export interface GuideSummaryItem {
  id: string;
  kind: 'ready' | 'live';
  providerName: string;
  providerDomain: string;
  recommendedRoute: RecommendedRoute;
  routeLabel: string;
  composioManagedStatus: ComposioAuthStatus['status'];
  sourcesFetchedCount: number;
  sourcesFailedCount: number;
  updatedAt: string;
}

export interface DisambiguationCandidate {
  name: string;
  domain: string;
  website: string;
  description: string;
}

export interface IdentifyResponse {
  status: 'library_hit' | 'resolved' | 'ambiguous';
  guideId?: string;
  candidate?: DisambiguationCandidate;
  candidates?: DisambiguationCandidate[];
  note?: string;
}
