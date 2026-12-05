export const ISSUE_CATEGORIES = [
  'Ambiguity',
  'Missing Requirement',
  'Incomplete Requirement',
  'Contradiction',
  'Functional Requirement',
  'Non-Functional Requirement',
  'Acceptance Criteria',
  'Security',
  'Performance',
  'Business Logic',
  'User Roles and Permissions',
  'Error Handling',
  'Edge Cases',
] as const;

export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];

export const ISSUE_SEVERITIES = ['Critical', 'High', 'Medium', 'Low'] as const;

export type IssueSeverity = (typeof ISSUE_SEVERITIES)[number];

export interface PrdFinding {
  id: string;
  title: string;
  category: IssueCategory;
  severity: IssueSeverity;
  section: string;
  evidence: string;
  explanation: string;
  whyItMatters: string;
  impact: string;
  recommendation: string;
  improvedRequirement: string;
}

export interface RubricDimension {
  name: string;
  score: number;
  maxScore: number;
  rationale: string;
}

export interface RubricBreakdown {
  clarityAndUnambiguity: RubricDimension;
  functionalCompleteness: RubricDimension;
  nonFunctionalAndSecurity: RubricDimension;
  acceptanceCriteriaAndTestability: RubricDimension;
  consistencyAndEdgeCases: RubricDimension;
  rawRubricSum: number;
  severityDeduction: number;
  finalScore: number;
  formulaExplanation: string;
}

export interface RewriteSuggestion {
  section: string;
  originalText: string;
  rewrittenText: string;
  reason: string;
}

export interface AcceptanceCriterionSuggestion {
  requirementRef: string;
  criteria: string[];
}

export interface AnalysisStatistics {
  critical: number;
  high: number;
  medium: number;
  low: number;
  total: number;
}

export type AiProviderId = 'gemini' | 'groq';

export type AiProviderMode = 'gemini' | 'groq' | 'auto';

export interface AnalysisMeta {
  fileName: string;
  fileSizeBytes: number;
  fileType: string;
  pageCount?: number;
  wordCount: number;
  charCount: number;
  chunkCount: number;
  analyzedAt: string;
  modelUsed: string;
  providerUsed?: AiProviderId;
  providerMode?: AiProviderMode;
  fallbackTriggered?: boolean;
  fallbackReason?: string;
  limitations?: string;
}

export interface HealthStatusPayload {
  ok: boolean;
  configured: boolean;
  providerMode: AiProviderMode;
  preferredProvider: AiProviderId;
  providers: {
    gemini: {
      configured: boolean;
      model: string;
    };
    groq: {
      configured: boolean;
      model: string;
    };
  };
}

export interface PrdAnalysisResult {
  documentSummary: string;
  qualityScore: number;
  overallAssessment: string;
  statistics: AnalysisStatistics;
  findings: PrdFinding[];
  recommendations: string[];
  missingInformationQuestions: string[];
  mostImportantProblems: string[];
  recommendedNextSteps: string[];
  requirementsToRewrite: RewriteSuggestion[];
  suggestedAcceptanceCriteria: AcceptanceCriterionSuggestion[];
  recommendedAdditionalRequirements: string[];
  rubricBreakdown: RubricBreakdown;
  analysisMeta: AnalysisMeta;
}

export interface SavedAnalysisRecord {
  id: string;
  result: PrdAnalysisResult;
}

export interface AnalyzeRequestBody {
  documentText: string;
  fileName: string;
  fileSizeBytes: number;
  fileType: string;
  pageCount?: number;
}

export interface ApiErrorPayload {
  error: string;
  errorCode:
    | 'MISSING_API_KEY'
    | 'INVALID_INPUT'
    | 'RATE_LIMIT'
    | 'AUTH_ERROR'
    | 'MODEL_ERROR'
    | 'TIMEOUT'
    | 'TEMPORARY_UNAVAILABLE'
    | 'INVALID_AI_RESPONSE'
    | 'INTERNAL_ERROR';
  details?: string;
}
