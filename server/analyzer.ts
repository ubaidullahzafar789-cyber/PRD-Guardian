import {
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
  type AcceptanceCriterionSuggestion,
  type AiProviderId,
  type AiProviderMode,
  type AnalysisStatistics,
  type AnalyzeRequestBody,
  type HealthStatusPayload,
  type IssueCategory,
  type IssueSeverity,
  type PrdAnalysisResult,
  type PrdFinding,
  type RewriteSuggestion,
  type RubricBreakdown,
  type RubricDimension,
} from '../shared/types.ts';
import { GeminiProvider } from './providers/geminiProvider.ts';
import { GroqProvider } from './providers/groqProvider.ts';
import { STANDARD_CHUNK_SCHEMA, STANDARD_RESPONSE_SCHEMA } from './providers/schema.ts';
import {
  AnalyzerHttpError,
  isFallbackEligibleError,
  type AiProviderAdapter,
} from './providers/types.ts';

export { AnalyzerHttpError } from './providers/types.ts';

const SINGLE_PASS_CHAR_LIMIT = 100_000;
const CHUNK_CHAR_SIZE = 72_000;
const CHUNK_OVERLAP_CHARS = 2_500;

export interface AnalyzerOptions {
  providerMode?: AiProviderMode;
  preferredProvider?: AiProviderId;
  geminiProvider?: AiProviderAdapter;
  groqProvider?: AiProviderAdapter;
  timeoutMs?: number;
}

export function resolveProviderMode(override?: string): AiProviderMode {
  const raw = (override ?? process.env.AI_PROVIDER ?? 'auto').trim().toLowerCase();
  if (raw === 'gemini') return 'gemini';
  if (raw === 'groq') return 'groq';
  return 'auto';
}

export function resolvePreferredProvider(
  override: AiProviderId | undefined,
  gemini: AiProviderAdapter,
  groq: AiProviderAdapter,
): AiProviderId {
  if (override === 'gemini' || override === 'groq') return override;
  const envPref = (process.env.AI_PREFERRED_PROVIDER ?? '').trim().toLowerCase();
  if (envPref === 'groq') return 'groq';
  if (envPref === 'gemini') return 'gemini';
  if (!gemini.isConfigured() && groq.isConfigured()) return 'groq';
  return 'gemini';
}

export function getHealthStatus(options: AnalyzerOptions = {}): HealthStatusPayload {
  const gemini = options.geminiProvider ?? new GeminiProvider();
  const groq = options.groqProvider ?? new GroqProvider();
  const providerMode = resolveProviderMode(options.providerMode);
  const preferredProvider = resolvePreferredProvider(options.preferredProvider, gemini, groq);

  const geminiConfigured = gemini.isConfigured();
  const groqConfigured = groq.isConfigured();

  let configured = false;
  if (providerMode === 'gemini') {
    configured = geminiConfigured;
  } else if (providerMode === 'groq') {
    configured = groqConfigured;
  } else {
    configured = geminiConfigured || groqConfigured;
  }

  return {
    ok: true,
    configured,
    providerMode,
    preferredProvider,
    providers: {
      gemini: {
        configured: geminiConfigured,
        model: gemini.getModel(),
      },
      groq: {
        configured: groqConfigured,
        model: groq.getModel(),
      },
    },
  };
}

const PRD_SYSTEM_INSTRUCTION = `You are PRD Guardian — a Principal Business Analyst, Senior Software Requirements Engineer, and Lead QA Analyst.

Your mission is to perform a rigorous, evidence-grounded requirements engineering audit on the uploaded Product Requirement Document (PRD).

CRITICAL ANALYSIS RULES (MUST OBEY):
1. Read the entire extracted PRD carefully. Understand its domain, product purpose, intended users, and constraints before judging individual clauses.
2. Analyze each requirement individually AND cross-check requirements against one another across all sections.
3. NEVER invent missing requirements out of thin air if they are unrelated to the product's scope, and NEVER fabricate quotations from the PRD.
4. For the "evidence" field of every finding:
   - When the issue concerns existing wording (ambiguity, contradiction, incomplete spec, unclear behavior), copy a verbatim excerpt from the PRD.
   - When the issue is a genuine omission (missing acceptance criteria, missing error handling, missing security/role details), state "No explicit specification found in the uploaded PRD." and reference the nearest relevant section.
5. Identify the exact relevant section heading or requirement ID (e.g., "Section 3.2 - Checkout Flow", "FR-04", or "[Page 2]") whenever present in the document.
6. Distinguish genuinely missing information from information that is merely ambiguous or under-specified.
7. Do NOT classify every requirement as ambiguous. Be precise, selective, and high-signal.
8. Do NOT report a missing requirement when another section of the PRD already addresses it.
9. Consider the complete document before reporting any Contradiction, and cite both conflicting parts in the evidence/explanation.
10. Explain uncertainty explicitly when document evidence is incomplete or cut off. If the document appears truncated, fragmented, or poorly structured, note that limitation clearly in "limitations" and "overallAssessment".
11. Avoid duplicate findings. Merge overlapping observations into one clear, comprehensive finding.
12. Write explanations and recommendations clearly so both university software engineering students and senior engineering teams can act on them immediately.
13. Keep responses concise and high-signal: limit to the most impactful 5–15 findings (prioritizing Critical/High issues), and keep each explanation, impact, and recommendation to 1–3 crisp, direct sentences.

ISSUE CATEGORIES (use exact string values):
${ISSUE_CATEGORIES.map((c) => `- ${c}`).join('\n')}

SEVERITY RUBRIC (use exact string values):
- Critical: Causes severe security vulnerabilities, data loss, contradictory core workflows, or blocks engineering from implementing a primary feature without guessing core business logic.
- High: Significant ambiguity, missing core acceptance criteria, missing permissions/error handling, or NFR gaps likely to cause rework or production defects.
- Medium: Moderate specification gaps, edge cases, or unclear boundary conditions that create QA/dev friction.
- Low: Minor clarity improvements, terminology inconsistencies, or helpful polish.

RUBRIC SCORING (0 to 20 per dimension, grounded strictly in evidence):
- clarityAndUnambiguity (0-20): Precision of language, absence of vague terms ("fast", "user-friendly", "etc.", "TBD") without measurable bounds.
- functionalCompleteness (0-20): Completeness of user journeys, business rules, inputs/outputs, and system behaviors.
- nonFunctionalAndSecurity (0-20): Coverage of authentication, authorization/roles, data privacy, performance, scalability, and reliability targets.
- acceptanceCriteriaAndTestability (0-20): Presence of verifiable, testable acceptance criteria and measurable definitions of done.
- consistencyAndEdgeCases (0-20): Internal consistency across sections, error handling, failure modes, and boundary/edge-case coverage.`;

function extractDocumentOutline(text: string): string {
  const lines = text.split(/\r?\n/);
  const headings: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.length > 110) continue;
    if (
      /^#{1,4}\s+\S+/.test(trimmed) ||
      /^(section\s+\d+|chapter\s+\d+|\d+(\.\d+){0,3}[\.\):]\s+[A-Z])/i.test(trimmed) ||
      /^\[Page\s+\d+\]/i.test(trimmed) ||
      (/^[A-Z][A-Za-z0-9\s,&/-]{3,60}$/.test(trimmed) && !trimmed.endsWith('.'))
    ) {
      headings.push(trimmed);
    }
    if (headings.length >= 60) break;
  }
  return headings.length > 0 ? headings.join('\n') : 'No explicit section headers detected.';
}

function splitIntoContextualChunks(text: string): string[] {
  if (text.length <= SINGLE_PASS_CHAR_LIMIT) {
    return [text];
  }

  const chunks: string[] = [];
  let start = 0;

  while (start < text.length) {
    let end = Math.min(start + CHUNK_CHAR_SIZE, text.length);
    if (end < text.length) {
      const searchWindowStart = Math.max(start + Math.floor(CHUNK_CHAR_SIZE * 0.75), start);
      const breakIndex = text.lastIndexOf('\n\n', end);
      if (breakIndex > searchWindowStart) {
        end = breakIndex;
      } else {
        const lineBreak = text.lastIndexOf('\n', end);
        if (lineBreak > searchWindowStart) {
          end = lineBreak;
        }
      }
    }
    chunks.push(text.slice(start, end));
    if (end >= text.length) break;
    start = Math.max(end - CHUNK_OVERLAP_CHARS, start + 1);
  }

  return chunks;
}

function normalizeCategory(val: unknown): IssueCategory {
  if (typeof val === 'string') {
    const found = ISSUE_CATEGORIES.find((c) => c.toLowerCase() === val.trim().toLowerCase());
    if (found) return found;
  }
  return 'Ambiguity';
}

function normalizeSeverity(val: unknown): IssueSeverity {
  if (typeof val === 'string') {
    const found = ISSUE_SEVERITIES.find((s) => s.toLowerCase() === val.trim().toLowerCase());
    if (found) return found;
  }
  return 'Medium';
}

function asNonEmptyString(val: unknown, fallback: string): string {
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : fallback;
}

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim());
}

function sanitizeFindings(rawFindings: unknown): PrdFinding[] {
  if (!Array.isArray(rawFindings)) return [];

  const seenKeys = new Set<string>();
  const cleaned: PrdFinding[] = [];

  for (const item of rawFindings) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const title = asNonEmptyString(obj.title, '');
    const explanation = asNonEmptyString(obj.explanation, '');
    if (!title || !explanation) continue;

    const section = asNonEmptyString(obj.section, 'General / Document-wide');
    const dedupeKey = `${title.toLowerCase()}::${section.toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    cleaned.push({
      id: `ISSUE-${String(cleaned.length + 1).padStart(3, '0')}`,
      title,
      category: normalizeCategory(obj.category),
      severity: normalizeSeverity(obj.severity),
      section,
      evidence: asNonEmptyString(obj.evidence, 'No explicit specification found in the uploaded PRD.'),
      explanation,
      whyItMatters: asNonEmptyString(
        obj.whyItMatters,
        'Unresolved requirements ambiguity increases implementation risk and rework.',
      ),
      impact: asNonEmptyString(
        obj.impact,
        'Engineering and QA teams may interpret the requirement inconsistently.',
      ),
      recommendation: asNonEmptyString(obj.recommendation, 'Clarify and formalize this requirement with stakeholders.'),
      improvedRequirement: asNonEmptyString(
        obj.improvedRequirement,
        'Specify measurable actors, triggers, constraints, and testable acceptance criteria.',
      ),
    });
  }

  return cleaned;
}

function computeStatistics(findings: PrdFinding[]): AnalysisStatistics {
  const stats: AnalysisStatistics = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    total: findings.length,
  };

  for (const f of findings) {
    if (f.severity === 'Critical') stats.critical++;
    else if (f.severity === 'High') stats.high++;
    else if (f.severity === 'Medium') stats.medium++;
    else stats.low++;
  }

  return stats;
}

function sanitizeDimension(raw: unknown, name: string): RubricDimension {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawScore = typeof obj.score === 'number' && Number.isFinite(obj.score) ? obj.score : 10;
  const clamped = Math.max(0, Math.min(20, Math.round(rawScore)));
  return {
    name,
    score: clamped,
    maxScore: 20,
    rationale: asNonEmptyString(obj.rationale, 'Evaluated based on uploaded PRD specification coverage.'),
  };
}

function buildTransparentRubric(
  rawRubric: unknown,
  stats: AnalysisStatistics,
  wordCount: number,
): RubricBreakdown {
  const obj = rawRubric && typeof rawRubric === 'object' ? (rawRubric as Record<string, unknown>) : {};

  const clarityAndUnambiguity = sanitizeDimension(obj.clarityAndUnambiguity, 'Clarity & Unambiguity');
  const functionalCompleteness = sanitizeDimension(obj.functionalCompleteness, 'Functional Completeness');
  const nonFunctionalAndSecurity = sanitizeDimension(obj.nonFunctionalAndSecurity, 'Non-Functional & Security Rigor');
  const acceptanceCriteriaAndTestability = sanitizeDimension(
    obj.acceptanceCriteriaAndTestability,
    'Acceptance Criteria & Testability',
  );
  const consistencyAndEdgeCases = sanitizeDimension(obj.consistencyAndEdgeCases, 'Consistency & Edge Cases');

  const rawRubricSum =
    clarityAndUnambiguity.score +
    functionalCompleteness.score +
    nonFunctionalAndSecurity.score +
    acceptanceCriteriaAndTestability.score +
    consistencyAndEdgeCases.score;

  const sizeNormalizationFactor = wordCount > 2500 ? Math.min(2.0, 1 + (wordCount - 2500) / 8000) : 1;
  const rawSeverityPoints = stats.critical * 9 + stats.high * 4.5 + stats.medium * 2 + stats.low * 0.5;
  const severityDeduction = Math.min(60, Math.round((rawSeverityPoints / sizeNormalizationFactor) * 10) / 10);
  const penaltyFloorScore = Math.max(0, 100 - severityDeduction);

  const finalScore = Math.max(0, Math.min(100, Math.round(rawRubricSum * 0.65 + penaltyFloorScore * 0.35)));

  const formulaExplanation =
    `Weighted calculation: 65% × Rubric Dimension Sum (${rawRubricSum}/100) + 35% × Finding-Density Score (100 - ${severityDeduction} severity deduction = ${Math.round(penaltyFloorScore)}/100). ` +
    `Note: Quality score reflects detected specification risks and completeness; a high score does not guarantee domain correctness without stakeholder review.`;

  return {
    clarityAndUnambiguity,
    functionalCompleteness,
    nonFunctionalAndSecurity,
    acceptanceCriteriaAndTestability,
    consistencyAndEdgeCases,
    rawRubricSum,
    severityDeduction,
    finalScore,
    formulaExplanation,
  };
}

function sanitizeRewrites(raw: unknown): RewriteSuggestion[] {
  if (!Array.isArray(raw)) return [];
  const list: RewriteSuggestion[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const originalText = asNonEmptyString(obj.originalText, '');
    const rewrittenText = asNonEmptyString(obj.rewrittenText, '');
    if (!originalText || !rewrittenText) continue;
    list.push({
      section: asNonEmptyString(obj.section, 'Specified Requirement'),
      originalText,
      rewrittenText,
      reason: asNonEmptyString(obj.reason, 'Improves precision, verifiability, and implementation clarity.'),
    });
  }
  return list;
}

function sanitizeAcceptanceCriteria(raw: unknown): AcceptanceCriterionSuggestion[] {
  if (!Array.isArray(raw)) return [];
  const list: AcceptanceCriterionSuggestion[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const criteria = asStringArray(obj.criteria);
    if (criteria.length === 0) continue;
    list.push({
      requirementRef: asNonEmptyString(obj.requirementRef, 'General Requirement'),
      criteria,
    });
  }
  return list;
}

async function runAnalysisPipelineWithProvider(
  provider: AiProviderAdapter,
  params: {
    cleanedText: string;
    fileName: string;
    fileType: string;
    wordCount: number;
    outline: string;
    chunks: string[];
    timeoutMs?: number;
  },
  onProgress?: (msg: string) => void,
): Promise<{ rawResult: Record<string, unknown>; modelUsed: string }> {
  const { cleanedText, fileName, fileType, wordCount, outline, chunks, timeoutMs } = params;

  if (chunks.length === 1) {
    const prompt = `Analyze the following Product Requirement Document (PRD) thoroughly.

DOCUMENT METADATA:
- Filename: ${fileName}
- Format: ${fileType}
- Word Count: ${wordCount}
- Detected Outline:
${outline}

FULL EXTRACTED PRD CONTENT:
"""
${chunks[0]}
"""

Return a complete, evidence-grounded JSON analysis following the schema. Only cite text that actually appears in the PRD above.`;

    const res = await provider.generateStructuredJson({
      prompt,
      systemInstruction: PRD_SYSTEM_INSTRUCTION,
      jsonSchema: STANDARD_RESPONSE_SCHEMA,
      schemaName: 'prd_guardian_analysis',
      onProgress,
      timeoutMs,
    });
    return { rawResult: res.data, modelUsed: res.model };
  }

  // Multi-chunk analysis for very large PRDs (> 100k chars) — runs completely on one consistent provider
  const executiveContext = cleanedText.slice(0, 3500);
  const chunkFindings: unknown[] = [];

  for (let idx = 0; idx < chunks.length; idx++) {
    onProgress?.(`Analyzing large PRD segment ${idx + 1} of ${chunks.length}...`);
    const chunkPrompt = `You are analyzing PART ${idx + 1} of ${chunks.length} of a large PRD ("${fileName}").

FULL DOCUMENT OUTLINE (for cross-section context):
${outline}

EXECUTIVE OPENING CONTEXT:
"""
${executiveContext}
"""

CHUNK ${idx + 1}/${chunks.length} CONTENT:
"""
${chunks[idx]}
"""

Identify genuine ambiguities, missing requirements, security/NFR gaps, unclear workflows, or inconsistencies present in this chunk without duplicating global boilerplate.`;

    const chunkRes = await provider.generateStructuredJson({
      prompt: chunkPrompt,
      systemInstruction: PRD_SYSTEM_INSTRUCTION,
      jsonSchema: STANDARD_CHUNK_SCHEMA,
      schemaName: 'prd_guardian_chunk_analysis',
      onProgress,
      timeoutMs,
    });
    if (Array.isArray(chunkRes.data.findings)) {
      chunkFindings.push(...chunkRes.data.findings);
    }
  }

  onProgress?.('Synthesizing cross-section findings and deduplicating...');
  const synthesisPrompt = `Synthesize a unified, deduplicated final PRD audit for "${fileName}" (${wordCount} words across ${chunks.length} analyzed segments).

FULL DOCUMENT OUTLINE:
${outline}

OPENING CONTEXT:
"""
${executiveContext}
"""

CLOSING CONTEXT:
"""
${cleanedText.slice(-3000)}
"""

RAW FINDINGS COLLECTED ACROSS CHUNKS:
${JSON.stringify(chunkFindings, null, 2)}

Instructions:
- Deduplicate overlapping findings and verify cross-section contradictions.
- Assign sequential ISSUE-001, ISSUE-002 IDs.
- Score the 5 rubric dimensions fairly across the entire document.
- Produce complete executive summary, assessment, recommendations, missing information questions, rewrite suggestions, and suggested acceptance criteria.`;

  const finalRes = await provider.generateStructuredJson({
    prompt: synthesisPrompt,
    systemInstruction: PRD_SYSTEM_INSTRUCTION,
    jsonSchema: STANDARD_RESPONSE_SCHEMA,
    schemaName: 'prd_guardian_analysis',
    onProgress,
    timeoutMs,
  });

  return { rawResult: finalRes.data, modelUsed: finalRes.model };
}

export async function analyzePrdDocument(
  input: AnalyzeRequestBody,
  onProgress?: (msg: string) => void,
  options: AnalyzerOptions = {},
): Promise<PrdAnalysisResult> {
  if (!input || typeof input.documentText !== 'string') {
    throw new AnalyzerHttpError(400, 'INVALID_INPUT', 'Document text is required.');
  }

  const cleanedText = input.documentText.replace(/\u0000/g, '').trim();
  if (cleanedText.length < 40) {
    throw new AnalyzerHttpError(
      400,
      'INVALID_INPUT',
      'The uploaded document contains too little readable text to analyze (minimum 40 characters required).',
    );
  }

  const fileName = asNonEmptyString(input.fileName, 'uploaded-prd.txt');
  const fileType = asNonEmptyString(input.fileType, 'TXT');
  const fileSizeBytes =
    typeof input.fileSizeBytes === 'number' && input.fileSizeBytes >= 0 ? input.fileSizeBytes : cleanedText.length;
  const wordCount = cleanedText.split(/\s+/).filter(Boolean).length;
  const charCount = cleanedText.length;

  const gemini = options.geminiProvider ?? new GeminiProvider();
  const groq = options.groqProvider ?? new GroqProvider();
  const providerMode = resolveProviderMode(options.providerMode);
  const preferredProvider = resolvePreferredProvider(options.preferredProvider, gemini, groq);

  onProgress?.(`Indexing document outline (${wordCount.toLocaleString()} words)...`);
  const outline = extractDocumentOutline(cleanedText);
  const chunks = splitIntoContextualChunks(cleanedText);
  const pipelineParams = {
    cleanedText,
    fileName,
    fileType,
    wordCount,
    outline,
    chunks,
    timeoutMs: options.timeoutMs,
  };

  let rawResult: Record<string, unknown>;
  let modelUsed: string;
  let providerUsed: AiProviderId;
  let fallbackTriggered = false;
  let fallbackReason: string | undefined;

  if (providerMode === 'gemini') {
    const out = await runAnalysisPipelineWithProvider(gemini, pipelineParams, onProgress);
    rawResult = out.rawResult;
    modelUsed = out.modelUsed;
    providerUsed = 'gemini';
  } else if (providerMode === 'groq') {
    const out = await runAnalysisPipelineWithProvider(groq, pipelineParams, onProgress);
    rawResult = out.rawResult;
    modelUsed = out.modelUsed;
    providerUsed = 'groq';
  } else {
    const primary = preferredProvider === 'groq' ? groq : gemini;
    const secondary = preferredProvider === 'groq' ? gemini : groq;

    if (!primary.isConfigured() && !secondary.isConfigured()) {
      throw new AnalyzerHttpError(
        503,
        'MISSING_API_KEY',
        'No AI provider API key is configured on the server.',
        'Set GEMINI_API_KEY and/or GROQ_API_KEY in .env or Vercel Environment Variables and restart/redeploy.',
      );
    }

    if (!primary.isConfigured() && secondary.isConfigured()) {
      const out = await runAnalysisPipelineWithProvider(secondary, pipelineParams, onProgress);
      rawResult = out.rawResult;
      modelUsed = out.modelUsed;
      providerUsed = secondary.id;
    } else {
      try {
        const out = await runAnalysisPipelineWithProvider(primary, pipelineParams, onProgress);
        rawResult = out.rawResult;
        modelUsed = out.modelUsed;
        providerUsed = primary.id;
      } catch (primaryErr) {
        if (!secondary.isConfigured() || !isFallbackEligibleError(primaryErr)) {
          throw primaryErr;
        }

        const reasonMsg =
          primaryErr instanceof Error ? primaryErr.message : 'Primary AI provider failed temporarily.';
        onProgress?.(`Primary provider encountered a temporary/quota issue. Switching safely to backup provider...`);

        try {
          const out = await runAnalysisPipelineWithProvider(secondary, pipelineParams, onProgress);
          rawResult = out.rawResult;
          modelUsed = out.modelUsed;
          providerUsed = secondary.id;
          fallbackTriggered = true;
          fallbackReason = reasonMsg;
        } catch (secondaryErr) {
          const secondaryMsg =
            secondaryErr instanceof Error ? secondaryErr.message : 'Backup provider also failed.';
          const status =
            primaryErr instanceof AnalyzerHttpError && primaryErr.errorCode === 'RATE_LIMIT' ? 429 : 503;
          const errorCode =
            primaryErr instanceof AnalyzerHttpError && primaryErr.errorCode === 'RATE_LIMIT'
              ? 'RATE_LIMIT'
              : 'TEMPORARY_UNAVAILABLE';
          throw new AnalyzerHttpError(
            status,
            errorCode,
            'Both configured AI providers are currently unavailable.',
            `${primary.id}: ${reasonMsg} | ${secondary.id}: ${secondaryMsg}`,
          );
        }
      }
    }
  }

  onProgress?.('Validating schema and computing transparent rubric score...');

  const findings = sanitizeFindings(rawResult.findings);
  const statistics = computeStatistics(findings);
  const rubricBreakdown = buildTransparentRubric(rawResult.rubricScores, statistics, wordCount);
  const limitations = asNonEmptyString(rawResult.limitations, '');

  return {
    documentSummary: asNonEmptyString(
      rawResult.documentSummary,
      'Summary unavailable for the uploaded document.',
    ),
    qualityScore: rubricBreakdown.finalScore,
    overallAssessment: asNonEmptyString(
      rawResult.overallAssessment,
      'Assessment completed based on extracted PRD content.',
    ),
    statistics,
    findings,
    recommendations: asStringArray(rawResult.recommendations),
    missingInformationQuestions: asStringArray(rawResult.missingInformationQuestions),
    mostImportantProblems: asStringArray(rawResult.mostImportantProblems),
    recommendedNextSteps: asStringArray(rawResult.recommendedNextSteps),
    requirementsToRewrite: sanitizeRewrites(rawResult.requirementsToRewrite),
    suggestedAcceptanceCriteria: sanitizeAcceptanceCriteria(rawResult.suggestedAcceptanceCriteria),
    recommendedAdditionalRequirements: asStringArray(rawResult.recommendedAdditionalRequirements),
    rubricBreakdown,
    analysisMeta: {
      fileName,
      fileSizeBytes,
      fileType,
      pageCount: typeof input.pageCount === 'number' ? input.pageCount : undefined,
      wordCount,
      charCount,
      chunkCount: chunks.length,
      analyzedAt: new Date().toISOString(),
      modelUsed,
      providerUsed,
      providerMode,
      fallbackTriggered: fallbackTriggered || undefined,
      fallbackReason,
      limitations: limitations || undefined,
    },
  };
}
