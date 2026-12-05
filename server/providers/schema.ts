import { Type } from '@google/genai';
import { ISSUE_CATEGORIES, ISSUE_SEVERITIES } from '../../shared/types.ts';

const FINDINGS_SCHEMA: Record<string, unknown> = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'Sequential ID like ISSUE-001' },
      title: { type: 'string' },
      category: { type: 'string', enum: [...ISSUE_CATEGORIES] },
      severity: { type: 'string', enum: [...ISSUE_SEVERITIES] },
      section: { type: 'string' },
      evidence: { type: 'string' },
      explanation: { type: 'string' },
      whyItMatters: { type: 'string' },
      impact: { type: 'string' },
      recommendation: { type: 'string' },
      improvedRequirement: { type: 'string' },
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
};

function makeRubricDimensionSchema(): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      score: { type: 'integer' },
      rationale: { type: 'string' },
    },
    required: ['score', 'rationale'],
  };
}

export const STANDARD_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    documentSummary: {
      type: 'string',
      description: 'Concise, accurate 3-5 sentence summary of what the uploaded PRD specifies, its target users, and primary scope.',
    },
    overallAssessment: {
      type: 'string',
      description: 'Balanced engineering readiness assessment highlighting strengths, primary systemic risks, and whether the PRD is ready for implementation.',
    },
    limitations: {
      type: 'string',
      description: 'Any limitations encountered while reading the document (e.g., incomplete draft, missing appendices, formatting artifacts), or empty string if none.',
    },
    rubricScores: {
      type: 'object',
      properties: {
        clarityAndUnambiguity: makeRubricDimensionSchema(),
        functionalCompleteness: makeRubricDimensionSchema(),
        nonFunctionalAndSecurity: makeRubricDimensionSchema(),
        acceptanceCriteriaAndTestability: makeRubricDimensionSchema(),
        consistencyAndEdgeCases: makeRubricDimensionSchema(),
      },
      required: [
        'clarityAndUnambiguity',
        'functionalCompleteness',
        'nonFunctionalAndSecurity',
        'acceptanceCriteriaAndTestability',
        'consistencyAndEdgeCases',
      ],
    },
    findings: FINDINGS_SCHEMA,
    mostImportantProblems: {
      type: 'array',
      items: { type: 'string' },
      description: 'Top 3-5 highest-priority systemic issues in this PRD.',
    },
    recommendedNextSteps: {
      type: 'array',
      items: { type: 'string' },
      description: 'Ordered, practical next steps for the product and engineering team before sprint commitment.',
    },
    recommendations: {
      type: 'array',
      items: { type: 'string' },
      description: 'Actionable, specific improvements tailored to this PRD.',
    },
    missingInformationQuestions: {
      type: 'array',
      items: { type: 'string' },
      description: 'Concrete clarification questions the Product Owner or stakeholders should answer.',
    },
    requirementsToRewrite: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          section: { type: 'string' },
          originalText: { type: 'string' },
          rewrittenText: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['section', 'originalText', 'rewrittenText', 'reason'],
      },
    },
    suggestedAcceptanceCriteria: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          requirementRef: { type: 'string' },
          criteria: { type: 'array', items: { type: 'string' } },
        },
        required: ['requirementRef', 'criteria'],
      },
    },
    recommendedAdditionalRequirements: {
      type: 'array',
      items: { type: 'string' },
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

export const STANDARD_CHUNK_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    sectionNotes: { type: 'string' },
    findings: FINDINGS_SCHEMA,
  },
  required: ['sectionNotes', 'findings'],
};

const GEMINI_TYPE_MAP: Record<string, Type> = {
  object: Type.OBJECT,
  array: Type.ARRAY,
  string: Type.STRING,
  integer: Type.INTEGER,
  number: Type.NUMBER,
  boolean: Type.BOOLEAN,
};

export function toGeminiSchema(node: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === 'type' && typeof value === 'string') {
      out.type = GEMINI_TYPE_MAP[value.toLowerCase()] ?? value;
    } else if (key === 'properties' && value && typeof value === 'object' && !Array.isArray(value)) {
      const props: Record<string, unknown> = {};
      for (const [pKey, pVal] of Object.entries(value as Record<string, unknown>)) {
        props[pKey] = pVal && typeof pVal === 'object' ? toGeminiSchema(pVal as Record<string, unknown>) : pVal;
      }
      out.properties = props;
    } else if (key === 'items' && value && typeof value === 'object') {
      out.items = toGeminiSchema(value as Record<string, unknown>);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function toStrictJsonSchema(node: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === 'properties' && value && typeof value === 'object' && !Array.isArray(value)) {
      const props: Record<string, unknown> = {};
      for (const [pKey, pVal] of Object.entries(value as Record<string, unknown>)) {
        props[pKey] = pVal && typeof pVal === 'object' ? toStrictJsonSchema(pVal as Record<string, unknown>) : pVal;
      }
      out.properties = props;
      out.required = Object.keys(props);
      out.additionalProperties = false;
    } else if (key === 'items' && value && typeof value === 'object') {
      out.items = toStrictJsonSchema(value as Record<string, unknown>);
    } else {
      out[key] = value;
    }
  }
  if (out.type === 'object' && out.additionalProperties === undefined) {
    out.additionalProperties = false;
  }
  return out;
}
