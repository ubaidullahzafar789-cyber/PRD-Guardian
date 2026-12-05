import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
  type AcceptanceCriterionSuggestion,
  type AnalysisStatistics,
  type AnalyzeRequestBody,
  type IssueCategory,
  type IssueSeverity,
  type PrdAnalysisResult,
  type PrdFinding,
  type RewriteSuggestion,
  type RubricBreakdown,
  type RubricDimension,
} from '../shared/types.ts';

const MODEL_NAME = 'gemini-4-hydrogen';
const SINGLE_PASS_CHAR_LIMIT = 100_000;
const CHUNK_CHAR_SIZE = 72_000;
const CHUNK_OVERLAP_CHARS = 2_500;

export class AnalyzerHttpError extends Error {
  status: number;
  errorCode:
    | 'MISSING_API_KEY'
    | 'INVALID_INPUT'
    | 'RATE_LIMIT'
    | 'AUTH_ERROR'
    | 'MODEL_ERROR'
    | 'INVALID_AI_RESPONSE'
    | 'INTERNAL_ERROR';
  details?: string;

  constructor(
    status: number,
    errorCode: AnalyzerHttpError['errorCode'],
    message: string,
    details?: string,
  ) {
    super(message);
    this.status = status;
    this.errorCode = errorCode;
    this.details = details;
  }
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

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    documentSummary: {
      type: Type.STRING,
      description: 'Concise, accurate 3-5 sentence summary of what the uploaded PRD specifies, its target users, and primary scope.',
    },
    overallAssessment: {
      type: Type.STRING,
      description: 'Balanced engineering readiness assessment highlighting strengths, primary systemic risks, and whether the PRD is ready for implementation.',
    },
    limitations: {
      type: Type.STRING,
      description: 'Any limitations encountered while reading the document (e.g., incomplete draft, missing appendices, formatting artifacts), or empty string if none.',
    },
    rubricScores: {
      type: Type.OBJECT,
      properties: {
        clarityAndUnambiguity: {
          type: Type.OBJECT,
          properties: {
            score: { type: Type.INTEGER },
            rationale: { type: Type.STRING },
          },
          required: ['score', 'rationale'],
        },
        functionalCompleteness: {
          type: Type.OBJECT,
          properties: {
            score: { type: Type.INTEGER },
            rationale: { type: Type.STRING },
          },
          required: ['score', 'rationale'],
        },
        nonFunctionalAndSecurity: {
          type: Type.OBJECT,
          properties: {
            score: { type: Type.INTEGER },
            rationale: { type: Type.STRING },
          },
          required: ['score', 'rationale'],
        },
        acceptanceCriteriaAndTestability: {
          type: Type.OBJECT,
          properties: {
            score: { type: Type.INTEGER },
            rationale: { type: Type.STRING },
          },
          required: ['score', 'rationale'],
        },
        consistencyAndEdgeCases: {
          type: Type.OBJECT,
          properties: {
            score: { type: Type.INTEGER },
            rationale: { type: Type.STRING },
          },
          required: ['score', 'rationale'],
        },
      },
      required: [
        'clarityAndUnambiguity',
        'functionalCompleteness',
        'nonFunctionalAndSecurity',
        'acceptanceCriteriaAndTestability',
        'consistencyAndEdgeCases',
      ],
    },
    findings: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING, description: 'Sequential ID like ISSUE-001' },
          title: { type: Type.STRING },
          category: { type: Type.STRING, enum: [...ISSUE_CATEGORIES] },
          severity: { type: Type.STRING, enum: [...ISSUE_SEVERITIES] },
          section: { type: Type.STRING },
          evidence: { type: Type.STRING },
          explanation: { type: Type.STRING },
          whyItMatters: { type: Type.STRING },
          impact: { type: Type.STRING },
          recommendation: { type: Type.STRING },
          improvedRequirement: { type: Type.STRING },
        },
        required: [
          'id',
          'title',
          'category',
          'severity',
          'section',
          'evidence',
          'explanation',
          'whyItMatters',
          'impact',
          'recommendation',
          'improvedRequirement',
        ],
      },
    },
    mostImportantProblems: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Top 3-5 highest-priority systemic issues in this PRD.',
    },
    recommendedNextSteps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Ordered, practical next steps for the product and engineering team before sprint commitment.',
    },
    recommendations: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Actionable, specific improvements tailored to this PRD.',
    },
    missingInformationQuestions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Concrete clarification questions the Product Owner or stakeholders should answer.',
    },
    requirementsToRewrite: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          section: { type: Type.STRING },
          originalText: { type: Type.STRING },
          rewrittenText: { type: Type.STRING },
          reason: { type: Type.STRING },
        },
        required: ['section', 'originalText', 'rewrittenText', 'reason'],
      },
    },
    suggestedAcceptanceCriteria: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          requirementRef: { type: Type.STRING },
          criteria: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['requirementRef', 'criteria'],
      },
    },
    recommendedAdditionalRequirements: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Specific functional, security, error-handling, or NFR requirements missing from the current PRD.',
    },
  },
  required: [
    'documentSummary',
    'overallAssessment',
    'limitations',
    'rubricScores',
    'findings',
    'mostImportantProblems',
    'recommendedNextSteps',
    'recommendations',
    'missingInformationQuestions',
    'requirementsToRewrite',
    'suggestedAcceptanceCriteria',
    'recommendedAdditionalRequirements',
  ],
};

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AnalyzerHttpError(
      503,
      'MISSING_API_KEY',
      'Gemini API key is not configured on the server.',
      'Set the GEMINI_API_KEY environment variable in Secrets (AI Studio) or Environment Variables (Vercel) and redeploy/restart.',
    );
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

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

function tryParseJson(rawText: string): unknown {
  const trimmed = rawText.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // Strip markdown fences if present
    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (fenceMatch && fenceMatch[1]) {
      try {
        return JSON.parse(fenceMatch[1].trim());
      } catch {
        // continue to brace recovery
      }
    }
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Response does not contain valid JSON.');
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mapUpstreamError(err: unknown): AnalyzerHttpError {
  if (err instanceof AnalyzerHttpError) return err;

  const message = err instanceof Error ? err.message : String(err);
  const statusMatch = (err as { status?: number })?.status;
  const upper = message.toUpperCase();

  if (upper.includes('API_KEY_INVALID') || upper.includes('PERMISSION_DENIED') || statusMatch === 401 || statusMatch === 403) {
    return new AnalyzerHttpError(
      403,
      'AUTH_ERROR',
      'The configured Gemini API key was rejected or lacks permission.',
      'Check GEMINI_API_KEY in Settings > Secrets or your Vercel environment variables.',
    );
  }

  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429') || statusMatch === 429) {
    return new AnalyzerHttpError(
      429,
      'RATE_LIMIT',
      'Gemini API rate limit or quota exceeded. Please wait briefly and try again.',
      message,
    );
  }

  if (upper.includes('NOT_FOUND') || statusMatch === 404) {
    return new AnalyzerHttpError(
      502,
      'MODEL_ERROR',
      'Configured Gemini model is unavailable or unsupported.',
      message,
    );
  }

  return new AnalyzerHttpError(
    502,
    'MODEL_ERROR',
    'Failed to complete PRD analysis via Gemini API.',
    message,
  );
}

async function callGeminiWithRetry(
  ai: GoogleGenAI,
  contents: string,
  schema: Record<string, unknown>,
  systemInstruction: string,
  onProgress?: (msg: string) => void,
): Promise<Record<string, unknown>> {
  const maxAttempts = 2;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      onProgress?.(
        attempt === 1
          ? 'Sending PRD to Gemini requirements engine...'
          : `Retrying structured audit (attempt ${attempt})...`,
      );

      const stream = await ai.models.generateContentStream({
        model: MODEL_NAME,
        contents,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: schema,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
        },
      });

      let rawText = '';
      let chunkIndex = 0;
      let lastReportAt = Date.now();

      for await (const chunk of stream) {
        const piece = chunk.text ?? '';
        if (piece) {
          rawText += piece;
          chunkIndex++;
          const now = Date.now();
          if (now - lastReportAt >= 1200 || chunkIndex === 1) {
            lastReportAt = now;
            const kb = (rawText.length / 1024).toFixed(1);
            onProgress?.(`Analyzing requirements & generating structured findings (${kb} KB received)...`);
          }
        }
      }

      if (!rawText || !rawText.trim()) {
        throw new AnalyzerHttpError(
          502,
          'INVALID_AI_RESPONSE',
          'Gemini returned an empty response.',
        );
      }

      const parsed = tryParseJson(rawText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new AnalyzerHttpError(
          502,
          'INVALID_AI_RESPONSE',
          'Gemini response was not a structured JSON object.',
        );
      }

      return parsed as Record<string, unknown>;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const status = (err as { status?: number })?.status;
      const isRetryable =
        err instanceof AnalyzerHttpError
          ? err.errorCode === 'INVALID_AI_RESPONSE' || err.errorCode === 'RATE_LIMIT'
          : status === 429 || status === 500 || status === 503 || /ECONNRESET|ETIMEDOUT|fetch failed|JSON/i.test(msg);

      if (attempt < maxAttempts && isRetryable) {
        await sleep(750 * attempt);
        continue;
      }
      break;
    }
  }

  throw mapUpstreamError(lastError);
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

  // Transparent deterministic severity penalty normalized gently for very large documents
  const sizeNormalizationFactor = wordCount > 2500 ? Math.min(2.0, 1 + (wordCount - 2500) / 8000) : 1;
  const rawSeverityPoints = stats.critical * 9 + stats.high * 4.5 + stats.medium * 2 + stats.low * 0.5;
  const severityDeduction = Math.min(60, Math.round((rawSeverityPoints / sizeNormalizationFactor) * 10) / 10);
  const penaltyFloorScore = Math.max(0, 100 - severityDeduction);

  // Blend 65% structural 5-dimension rubric sum + 35% verified severity-deduction score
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

export async function analyzePrdDocument(
  input: AnalyzeRequestBody,
  onProgress?: (msg: string) => void,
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
  const fileSizeBytes = typeof input.fileSizeBytes === 'number' && input.fileSizeBytes >= 0 ? input.fileSizeBytes : cleanedText.length;
  const wordCount = cleanedText.split(/\s+/).filter(Boolean).length;
  const charCount = cleanedText.length;

  const ai = getGeminiClient();
  onProgress?.(`Indexing document outline (${wordCount.toLocaleString()} words)...`);
  const outline = extractDocumentOutline(cleanedText);
  const chunks = splitIntoContextualChunks(cleanedText);

  let rawResult: Record<string, unknown>;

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

    rawResult = await callGeminiWithRetry(ai, prompt, RESPONSE_SCHEMA, PRD_SYSTEM_INSTRUCTION, onProgress);
  } else {
    // Multi-chunk analysis for very large PRDs (> 100k chars)
    const executiveContext = cleanedText.slice(0, 3500);
    const chunkFindings: unknown[] = [];

    const chunkSchema = {
      type: Type.OBJECT,
      properties: {
        sectionNotes: { type: Type.STRING },
        findings: RESPONSE_SCHEMA.properties.findings,
      },
      required: ['sectionNotes', 'findings'],
    };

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

      const chunkRes = await callGeminiWithRetry(ai, chunkPrompt, chunkSchema, PRD_SYSTEM_INSTRUCTION, onProgress);
      if (Array.isArray(chunkRes.findings)) {
        chunkFindings.push(...chunkRes.findings);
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

    rawResult = await callGeminiWithRetry(ai, synthesisPrompt, RESPONSE_SCHEMA, PRD_SYSTEM_INSTRUCTION, onProgress);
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
      modelUsed: MODEL_NAME,
      limitations: limitations || undefined,
    },
  };
}
