import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import analyzeHandler from '../api/analyze.ts';
import healthHandler from '../api/health.ts';
import { AnalyzerHttpError, analyzePrdDocument, getHealthStatus } from '../server/analyzer.ts';
import { GeminiProvider, type GeminiClientLike } from '../server/providers/geminiProvider.ts';
import { GroqProvider } from '../server/providers/groqProvider.ts';
import { STANDARD_RESPONSE_SCHEMA, toStrictJsonSchema } from '../server/providers/schema.ts';
import type { AiProviderAdapter, ProviderCallInput, ProviderCallResult } from '../server/providers/types.ts';
import { ISSUE_CATEGORIES } from '../shared/types.ts';

const SAMPLE_PRD_TEXT = `
Section 1: Overview
The PRD Guardian Test System shall allow Product Managers to upload PRDs in PDF or DOCX format.
Section 2: Performance & Security
The system must be fast and user-friendly. Passwords should be stored safely.
Section 3: Contradiction Example
Admin users require MFA for login, while Section 4 says all users bypass MFA on mobile.
`;

function createValidRawAnalysis(tag = 'test'): Record<string, unknown> {
  return {
    documentSummary: `Summary (${tag}): Covers PRD upload, security, and performance requirements.`,
    overallAssessment: `Assessment (${tag}): Not ready for sprint commitment due to ambiguity and contradiction.`,
    limitations: '',
    rubricScores: {
      clarityAndUnambiguity: { score: 11, rationale: 'Contains vague terms such as fast and user-friendly.' },
      functionalCompleteness: { score: 13, rationale: 'Basic upload flow described but error states missing.' },
      nonFunctionalAndSecurity: { score: 8, rationale: 'Password hashing and MFA rules conflict.' },
      acceptanceCriteriaAndTestability: { score: 9, rationale: 'No measurable acceptance criteria provided.' },
      consistencyAndEdgeCases: { score: 10, rationale: 'Contradiction between Section 3 and Section 4.' },
    },
    findings: [
      {
        id: 'ISSUE-001',
        title: 'Vague performance and usability terms',
        category: 'Ambiguity',
        severity: 'High',
        section: 'Section 2: Performance & Security',
        evidence: 'The system must be fast and user-friendly.',
        explanation: 'Terms like fast and user-friendly lack measurable thresholds.',
        whyItMatters: 'QA cannot verify subjective criteria.',
        impact: 'Inconsistent implementation and disputed sign-off.',
        recommendation: 'Define explicit p95 latency and usability benchmarks.',
        improvedRequirement: 'The system shall process uploads within 3 seconds at p95 latency.',
      },
      {
        id: 'ISSUE-002',
        title: 'Conflicting MFA policy across sections',
        category: 'Contradiction',
        severity: 'Critical',
        section: 'Section 3: Contradiction Example',
        evidence: 'Admin users require MFA for login, while Section 4 says all users bypass MFA on mobile.',
        explanation: 'Admin MFA requirement directly conflicts with blanket mobile MFA bypass.',
        whyItMatters: 'Creates a critical authentication security vulnerability.',
        impact: 'Privileged admin accounts could bypass MFA on mobile.',
        recommendation: 'Clarify that admin accounts require MFA across all clients.',
        improvedRequirement: 'Admin users shall authenticate via MFA on both web and mobile.',
      },
      {
        id: 'ISSUE-003',
        title: 'Missing error-handling specification for invalid files',
        category: 'Missing Requirement',
        severity: 'Medium',
        section: 'Section 1: Overview',
        evidence: 'No explicit specification found in the uploaded PRD.',
        explanation: 'No behavior is specified for corrupted or unsupported uploads.',
        whyItMatters: 'Developers must guess failure handling.',
        impact: 'Poor user experience and inconsistent error codes.',
        recommendation: 'Specify error codes and UI messages for unsupported uploads.',
        improvedRequirement: 'Return HTTP 400 with actionable error details for unsupported file formats.',
      },
    ],
    mostImportantProblems: [
      'Conflicting MFA policy across web and mobile.',
      'Unmeasurable performance requirements.',
    ],
    recommendedNextSteps: [
      'Resolve MFA policy contradiction with security lead.',
      'Add quantitative SLA metrics to Section 2.',
    ],
    recommendations: [
      'Replace subjective adjectives with measurable thresholds.',
      'Add explicit acceptance criteria per functional requirement.',
    ],
    missingInformationQuestions: [
      'What is the maximum supported upload size in MB?',
    ],
    requirementsToRewrite: [
      {
        section: 'Section 2: Performance & Security',
        originalText: 'The system must be fast and user-friendly.',
        rewrittenText: 'The dashboard shall render within 1.5s at p95 under 500 concurrent users.',
        reason: 'Makes performance testable.',
      },
    ],
    suggestedAcceptanceCriteria: [
      {
        requirementRef: 'Section 1: Overview',
        criteria: ['Given a valid PDF under 20 MB, when uploaded, then text extraction completes within 5 seconds.'],
      },
    ],
    recommendedAdditionalRequirements: [
      'Specify audit logging for all admin account modifications.',
    ],
  };
}

function makeFakeProvider(
  id: 'gemini' | 'groq',
  model: string,
  configured: boolean,
  handler: (input: ProviderCallInput, callIndex: number) => Promise<Record<string, unknown>>,
): AiProviderAdapter & { callCount: number } {
  let callCount = 0;
  return {
    id,
    get callCount() {
      return callCount;
    },
    getModel: () => model,
    isConfigured: () => configured,
    async generateStructuredJson(input: ProviderCallInput): Promise<ProviderCallResult> {
      callCount++;
      const data = await handler(input, callCount);
      return { provider: id, model, data };
    },
  };
}

test('toStrictJsonSchema enforces additionalProperties: false and full required arrays', () => {
  const strict = toStrictJsonSchema(STANDARD_RESPONSE_SCHEMA);
  function assertStrictObjects(node: Record<string, unknown>, path = 'root') {
    if (node.type === 'object') {
      assert.equal(node.additionalProperties, false, `${path} missing additionalProperties: false`);
      const props = node.properties as Record<string, Record<string, unknown>>;
      assert.ok(props && typeof props === 'object', `${path} missing properties`);
      assert.deepEqual(node.required, Object.keys(props), `${path} required must match property keys`);
      for (const [k, v] of Object.entries(props)) {
        assertStrictObjects(v, `${path}.${k}`);
      }
    } else if (node.type === 'array' && node.items && typeof node.items === 'object') {
      assertStrictObjects(node.items as Record<string, unknown>, `${path}[]`);
    }
  }
  assertStrictObjects(strict);
});

test('Gemini-only mode succeeds and validates normalized structured JSON', async () => {
  const gemini = makeFakeProvider('gemini', 'gemini-4-hydrogen', true, async () => createValidRawAnalysis('gemini'));
  const groq = makeFakeProvider('groq', 'openai/gpt-oss-20b', true, async () => {
    throw new Error('Groq should not be called in gemini mode');
  });

  const result = await analyzePrdDocument(
    { documentText: SAMPLE_PRD_TEXT, fileName: 'prd.txt', fileSizeBytes: 300, fileType: 'TXT' },
    undefined,
    { providerMode: 'gemini', geminiProvider: gemini, groqProvider: groq },
  );

  assert.equal(gemini.callCount, 1);
  assert.equal(groq.callCount, 0);
  assert.equal(result.analysisMeta.providerUsed, 'gemini');
  assert.equal(result.analysisMeta.modelUsed, 'gemini-4-hydrogen');
  assert.equal(result.analysisMeta.providerMode, 'gemini');
  assert.equal(result.analysisMeta.fallbackTriggered, undefined);
  assert.equal(result.statistics.total, 3);
  assert.equal(result.statistics.critical, 1);
  assert.equal(result.statistics.high, 1);
  assert.equal(result.statistics.medium, 1);
  assert.equal(result.rubricBreakdown.finalScore, result.qualityScore);
  assert.ok(result.findings.every((f) => ISSUE_CATEGORIES.includes(f.category)));
  assert.equal(result.requirementsToRewrite.length, 1);
  assert.equal(result.suggestedAcceptanceCriteria.length, 1);
  assert.equal(result.recommendedAdditionalRequirements.length, 1);
});

test('Groq-only mode calls OpenAI-compatible SSE API and normalizes output', async () => {
  let capturedUrl = '';
  let capturedAuth = '';
  let capturedBody: Record<string, unknown> = {};

  const ssePayload = [
    `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(createValidRawAnalysis('groq-sse')).slice(0, 120) } }] })}`,
    `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(createValidRawAnalysis('groq-sse')).slice(120) }, finish_reason: 'stop' }] })}`,
    'data: [DONE]',
  ].join('\n\n');

  const groq = new GroqProvider({
    apiKey: 'gsk_test_fake_key_never_logged',
    model: 'openai/gpt-oss-20b',
    fetchFn: async (url, init) => {
      capturedUrl = String(url);
      capturedAuth = String((init?.headers as Record<string, string>)?.Authorization || '');
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(ssePayload, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    },
  });

  const gemini = makeFakeProvider('gemini', 'gemini-4-hydrogen', true, async () => {
    throw new Error('Gemini should not be called in groq mode');
  });

  const progressMessages: string[] = [];
  const result = await analyzePrdDocument(
    { documentText: SAMPLE_PRD_TEXT, fileName: 'prd.docx', fileSizeBytes: 512, fileType: 'DOCX' },
    (msg) => progressMessages.push(msg),
    { providerMode: 'groq', geminiProvider: gemini, groqProvider: groq },
  );

  assert.equal(capturedUrl, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(capturedAuth, 'Bearer gsk_test_fake_key_never_logged');
  assert.equal(capturedBody.model, 'openai/gpt-oss-20b');
  assert.equal((capturedBody.response_format as { type: string }).type, 'json_schema');
  assert.equal(gemini.callCount, 0);
  assert.equal(result.analysisMeta.providerUsed, 'groq');
  assert.equal(result.analysisMeta.modelUsed, 'openai/gpt-oss-20b');
  assert.equal(result.findings.length, 3);
  assert.ok(progressMessages.length >= 2);
});

test('Auto fallback from Gemini to Groq on 429 rate-limit error', async () => {
  const gemini = makeFakeProvider('gemini', 'gemini-4-hydrogen', true, async () => {
    throw new AnalyzerHttpError(429, 'RATE_LIMIT', 'Gemini quota exceeded.', '429 RESOURCE_EXHAUSTED', 'gemini');
  });
  const groq = makeFakeProvider('groq', 'openai/gpt-oss-20b', true, async () => createValidRawAnalysis('groq-backup'));

  const result = await analyzePrdDocument(
    { documentText: SAMPLE_PRD_TEXT, fileName: 'prd.pdf', fileSizeBytes: 800, fileType: 'PDF' },
    undefined,
    { providerMode: 'auto', preferredProvider: 'gemini', geminiProvider: gemini, groqProvider: groq },
  );

  assert.equal(gemini.callCount, 1);
  assert.equal(groq.callCount, 1);
  assert.equal(result.analysisMeta.providerUsed, 'groq');
  assert.equal(result.analysisMeta.modelUsed, 'openai/gpt-oss-20b');
  assert.equal(result.analysisMeta.fallbackTriggered, true);
  assert.match(result.analysisMeta.fallbackReason || '', /quota exceeded/i);
});

test('Auto fallback from Groq to Gemini on 503 temporary service failure', async () => {
  const groq = makeFakeProvider('groq', 'openai/gpt-oss-20b', true, async () => {
    throw new AnalyzerHttpError(503, 'TEMPORARY_UNAVAILABLE', 'Groq temporarily unavailable.', undefined, 'groq');
  });
  const gemini = makeFakeProvider('gemini', 'gemini-4-hydrogen', true, async () => createValidRawAnalysis('gemini-backup'));

  const result = await analyzePrdDocument(
    { documentText: SAMPLE_PRD_TEXT, fileName: 'prd.pdf', fileSizeBytes: 800, fileType: 'PDF' },
    undefined,
    { providerMode: 'auto', preferredProvider: 'groq', geminiProvider: gemini, groqProvider: groq },
  );

  assert.equal(groq.callCount, 1);
  assert.equal(gemini.callCount, 1);
  assert.equal(result.analysisMeta.providerUsed, 'gemini');
  assert.equal(result.analysisMeta.fallbackTriggered, true);
});

test('Safe fallback restarts full multi-chunk analysis without mixing providers mid-report', async () => {
  const hugePrd = Array.from({ length: 2400 }, (_, i) => `Section ${i + 1}: The system shall support item ${i + 1} reliably.`).join('\n');
  assert.ok(hugePrd.length > 105_000);

  const gemini = makeFakeProvider('gemini', 'gemini-4-hydrogen', true, async (_input, callIndex) => {
    // Succeed chunk 1, fail chunk 2 with 429 -> must restart cleanly on Groq from chunk 1!
    if (callIndex === 1) {
      return { sectionNotes: 'chunk 1', findings: createValidRawAnalysis('partial-gemini').findings };
    }
    throw new AnalyzerHttpError(429, 'RATE_LIMIT', 'Gemini rate limit during chunk 2.', undefined, 'gemini');
  });

  const groq = makeFakeProvider('groq', 'openai/gpt-oss-20b', true, async (input) => {
    if (input.schemaName === 'prd_guardian_chunk_analysis') {
      return { sectionNotes: 'chunk ok', findings: createValidRawAnalysis('groq-chunk').findings };
    }
    return createValidRawAnalysis('groq-synth');
  });

  const result = await analyzePrdDocument(
    { documentText: hugePrd, fileName: 'huge.txt', fileSizeBytes: hugePrd.length, fileType: 'TXT' },
    undefined,
    { providerMode: 'auto', preferredProvider: 'gemini', geminiProvider: gemini, groqProvider: groq },
  );

  assert.equal(gemini.callCount, 2);
  assert.equal(groq.callCount, 3); // 2 chunks + 1 synthesis all on Groq
  assert.equal(result.analysisMeta.chunkCount, 2);
  assert.equal(result.analysisMeta.providerUsed, 'groq');
  assert.equal(result.analysisMeta.fallbackTriggered, true);
  assert.match(result.documentSummary, /groq-synth/);
});

test('Both providers unavailable returns structured error without exposing secrets', async () => {
  const gemini = makeFakeProvider('gemini', 'gemini-4-hydrogen', true, async () => {
    throw new AnalyzerHttpError(429, 'RATE_LIMIT', 'Gemini quota exhausted.', undefined, 'gemini');
  });
  const groq = makeFakeProvider('groq', 'openai/gpt-oss-20b', true, async () => {
    throw new AnalyzerHttpError(503, 'TEMPORARY_UNAVAILABLE', 'Groq upstream 503.', undefined, 'groq');
  });

  await assert.rejects(
    () =>
      analyzePrdDocument(
        { documentText: SAMPLE_PRD_TEXT, fileName: 'prd.txt', fileSizeBytes: 300, fileType: 'TXT' },
        undefined,
        { providerMode: 'auto', preferredProvider: 'gemini', geminiProvider: gemini, groqProvider: groq },
      ),
    (err: unknown) => {
      assert.ok(err instanceof AnalyzerHttpError);
      assert.equal(err.status, 429);
      assert.equal(err.errorCode, 'RATE_LIMIT');
      assert.match(err.message, /Both configured AI providers are currently unavailable/);
      return true;
    },
  );
});

test('Invalid API keys return 401/403 AUTH_ERROR and do not fall back in auto mode', async () => {
  const groq = new GroqProvider({
    apiKey: 'gsk_invalid',
    maxAttempts: 1,
    fetchFn: async () =>
      new Response(JSON.stringify({ error: { message: 'Invalid API Key', code: 'invalid_api_key' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
  });
  const gemini = makeFakeProvider('gemini', 'gemini-4-hydrogen', true, async () => createValidRawAnalysis('should-not-run'));

  await assert.rejects(
    () =>
      analyzePrdDocument(
        { documentText: SAMPLE_PRD_TEXT, fileName: 'prd.txt', fileSizeBytes: 300, fileType: 'TXT' },
        undefined,
        { providerMode: 'auto', preferredProvider: 'groq', geminiProvider: gemini, groqProvider: groq },
      ),
    (err: unknown) => {
      assert.ok(err instanceof AnalyzerHttpError);
      assert.equal(err.status, 401);
      assert.equal(err.errorCode, 'AUTH_ERROR');
      assert.equal(gemini.callCount, 0);
      return true;
    },
  );

  const badGeminiClient: GeminiClientLike = {
    models: {
      generateContentStream: async () => {
        const e = new Error('API_KEY_INVALID') as Error & { status?: number };
        e.status = 403;
        throw e;
      },
    },
  };
  const geminiAuthFail = new GeminiProvider({
    apiKey: 'AIza_invalid',
    maxAttempts: 1,
    clientFactory: () => badGeminiClient,
  });

  await assert.rejects(
    () =>
      analyzePrdDocument(
        { documentText: SAMPLE_PRD_TEXT, fileName: 'prd.txt', fileSizeBytes: 300, fileType: 'TXT' },
        undefined,
        { providerMode: 'gemini', geminiProvider: geminiAuthFail },
      ),
    (err: unknown) => {
      assert.ok(err instanceof AnalyzerHttpError);
      assert.equal(err.status, 403);
      assert.equal(err.errorCode, 'AUTH_ERROR');
      return true;
    },
  );
});

test('Groq handles 429 rate limits, unavailable models, timeouts, and malformed/truncated JSON separately', async () => {
  const rateLimitGroq = new GroqProvider({
    apiKey: 'gsk_test',
    maxAttempts: 1,
    fetchFn: async () =>
      new Response(JSON.stringify({ error: { message: 'Rate limit reached', code: 'rate_limit_exceeded' } }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      }),
  });
  await assert.rejects(
    () =>
      rateLimitGroq.generateStructuredJson({
        prompt: 'p',
        systemInstruction: 's',
        jsonSchema: STANDARD_RESPONSE_SCHEMA,
        schemaName: 'test',
      }),
    (err: unknown) => err instanceof AnalyzerHttpError && err.status === 429 && err.errorCode === 'RATE_LIMIT',
  );

  const missingModelGroq = new GroqProvider({
    apiKey: 'gsk_test',
    model: 'nonexistent/model',
    maxAttempts: 1,
    fetchFn: async () =>
      new Response(JSON.stringify({ error: { message: 'The model does not exist', code: 'model_not_found' } }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      }),
  });
  await assert.rejects(
    () =>
      missingModelGroq.generateStructuredJson({
        prompt: 'p',
        systemInstruction: 's',
        jsonSchema: STANDARD_RESPONSE_SCHEMA,
        schemaName: 'test',
      }),
    (err: unknown) => err instanceof AnalyzerHttpError && err.status === 502 && err.errorCode === 'MODEL_ERROR',
  );

  const timeoutGroq = new GroqProvider({
    apiKey: 'gsk_test',
    maxAttempts: 1,
    fetchFn: async (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      }),
  });
  await assert.rejects(
    () =>
      timeoutGroq.generateStructuredJson({
        prompt: 'p',
        systemInstruction: 's',
        jsonSchema: STANDARD_RESPONSE_SCHEMA,
        schemaName: 'test',
        timeoutMs: 30,
      }),
    (err: unknown) => err instanceof AnalyzerHttpError && err.status === 504 && err.errorCode === 'TIMEOUT',
  );

  const malformedGroq = new GroqProvider({
    apiKey: 'gsk_test',
    maxAttempts: 1,
    fetchFn: async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: '{not valid json' }, finish_reason: 'stop' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  });
  await assert.rejects(
    () =>
      malformedGroq.generateStructuredJson({
        prompt: 'p',
        systemInstruction: 's',
        jsonSchema: STANDARD_RESPONSE_SCHEMA,
        schemaName: 'test',
      }),
    (err: unknown) => err instanceof AnalyzerHttpError && err.status === 502 && err.errorCode === 'INVALID_AI_RESPONSE',
  );
});

test('Complete NDJSON streaming response and /api/health never leak API keys', async () => {
  const prevEnv = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    AI_PROVIDER: process.env.AI_PROVIDER,
    GROQ_MODEL: process.env.GROQ_MODEL,
  };

  const originalFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = '';
  process.env.GROQ_API_KEY = 'gsk_secret_should_never_appear';
  process.env.AI_PROVIDER = 'groq';
  process.env.GROQ_MODEL = 'openai/gpt-oss-20b';

  const fullJsonStr = JSON.stringify(createValidRawAnalysis('ndjson-e2e'));
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const urlStr = typeof url === 'string' ? url : url instanceof URL ? url.toString() : url.url;
    if (urlStr.startsWith('https://api.groq.com/openai/v1/chat/completions')) {
      const sse = [
        `data: ${JSON.stringify({ choices: [{ delta: { content: fullJsonStr }, finish_reason: 'stop' }] })}`,
        'data: [DONE]',
      ].join('\n\n');
      return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    return originalFetch(url, init);
  }) as typeof fetch;

  const server = http.createServer((req, res) => {
    if (req.url === '/api/health') {
      healthHandler(req, res);
    } else if (req.url === '/api/analyze') {
      void analyzeHandler(req, res);
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  try {
    // Health check
    const healthRes = await originalFetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthBody = await healthRes.text();
    assert.ok(!healthBody.includes('gsk_secret_should_never_appear'));
    const healthJson = JSON.parse(healthBody);
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.configured, true);
    assert.equal(healthJson.providerMode, 'groq');
    assert.equal(healthJson.providers.groq.configured, true);
    assert.equal(healthJson.providers.groq.model, 'openai/gpt-oss-20b');
    assert.equal(healthJson.providers.gemini.configured, false);

    // NDJSON streaming analyze
    const streamRes = await originalFetch(`http://127.0.0.1:${port}/api/analyze`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/x-ndjson',
      },
      body: JSON.stringify({
        documentText: SAMPLE_PRD_TEXT,
        fileName: 'ndjson.txt',
        fileSizeBytes: SAMPLE_PRD_TEXT.length,
        fileType: 'TXT',
      }),
    });

    assert.equal(streamRes.status, 200);
    assert.ok((streamRes.headers.get('content-type') || '').includes('application/x-ndjson'));
    const ndjsonRaw = await streamRes.text();
    assert.ok(!ndjsonRaw.includes('gsk_secret_should_never_appear'));

    const events = ndjsonRaw
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { type: string; message?: string; data?: Record<string, unknown> });

    const progressEvents = events.filter((e) => e.type === 'progress');
    const resultEvents = events.filter((e) => e.type === 'result');
    assert.ok(progressEvents.length >= 2);
    assert.equal(resultEvents.length, 1);

    const data = resultEvents[0].data as {
      qualityScore: number;
      findings: unknown[];
      analysisMeta: { providerUsed: string; modelUsed: string };
    };
    assert.equal(data.analysisMeta.providerUsed, 'groq');
    assert.equal(data.analysisMeta.modelUsed, 'openai/gpt-oss-20b');
    assert.equal(data.findings.length, 3);
    assert.ok(typeof data.qualityScore === 'number');
  } finally {
    server.close();
    globalThis.fetch = originalFetch;
    process.env.GEMINI_API_KEY = prevEnv.GEMINI_API_KEY;
    process.env.GROQ_API_KEY = prevEnv.GROQ_API_KEY;
    process.env.AI_PROVIDER = prevEnv.AI_PROVIDER;
    process.env.GROQ_MODEL = prevEnv.GROQ_MODEL;
  }
});

test('getHealthStatus reports mode and provider readiness accurately', () => {
  const prevEnv = { ...process.env };
  try {
    process.env.GEMINI_API_KEY = 'AIza_dummy';
    process.env.GROQ_API_KEY = '';
    process.env.AI_PROVIDER = 'groq';
    process.env.GROQ_MODEL = 'openai/gpt-oss-20b';

    const status = getHealthStatus();
    assert.equal(status.providerMode, 'groq');
    assert.equal(status.configured, false);
    assert.equal(status.providers.gemini.configured, true);
    assert.equal(status.providers.groq.configured, false);
    assert.equal(status.providers.groq.model, 'openai/gpt-oss-20b');
  } finally {
    process.env = prevEnv;
  }
});
