import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { toGeminiSchema } from './schema.ts';
import {
  AnalyzerHttpError,
  sleep,
  tryParseJson,
  type AiProviderAdapter,
  type ProviderCallInput,
  type ProviderCallResult,
} from './types.ts';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.1-flash-lite';

export interface GeminiClientLike {
  models: {
    generateContentStream: (params: {
      model: string;
      contents: string;
      config: Record<string, unknown>;
    }) => Promise<AsyncIterable<{ text?: string }>>;
  };
}

export interface GeminiProviderOptions {
  apiKey?: string;
  model?: string;
  clientFactory?: (apiKey: string) => GeminiClientLike;
  maxAttempts?: number;
}

export function mapGeminiError(err: unknown): AnalyzerHttpError {
  if (err instanceof AnalyzerHttpError) return err;

  const message = err instanceof Error ? err.message : String(err);
  const statusMatch = (err as { status?: number })?.status;
  const upper = message.toUpperCase();

  if (
    upper.includes('API_KEY_INVALID') ||
    upper.includes('INVALID_ARGUMENT') && upper.includes('API KEY') ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('UNAUTHENTICATED') ||
    statusMatch === 401 ||
    statusMatch === 403
  ) {
    return new AnalyzerHttpError(
      statusMatch === 401 ? 401 : 403,
      'AUTH_ERROR',
      'The configured Gemini API key was rejected or lacks permission.',
      'Check GEMINI_API_KEY in your .env file or Vercel Environment Variables.',
      'gemini',
    );
  }

  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429') || statusMatch === 429) {
    return new AnalyzerHttpError(
      429,
      'RATE_LIMIT',
      'Gemini API rate limit or quota exceeded. Please wait briefly and try again.',
      message,
      'gemini',
    );
  }

  if (upper.includes('TIMED OUT') || upper.includes('TIMEOUT') || upper.includes('ABORTED') || statusMatch === 408 || statusMatch === 504) {
    return new AnalyzerHttpError(
      504,
      'TIMEOUT',
      'Gemini API request timed out before completing PRD analysis.',
      message,
      'gemini',
    );
  }

  if (upper.includes('NOT_FOUND') || statusMatch === 404) {
    return new AnalyzerHttpError(
      502,
      'MODEL_ERROR',
      'Configured Gemini model is unavailable or unsupported.',
      message,
      'gemini',
    );
  }

  if (
    statusMatch === 500 ||
    statusMatch === 502 ||
    statusMatch === 503 ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('ECONNRESET') ||
    upper.includes('ETIMEDOUT') ||
    upper.includes('FETCH FAILED')
  ) {
    return new AnalyzerHttpError(
      503,
      'TEMPORARY_UNAVAILABLE',
      'Gemini API is temporarily unavailable. Please try again shortly.',
      message,
      'gemini',
    );
  }

  return new AnalyzerHttpError(
    502,
    'MODEL_ERROR',
    'Failed to complete PRD analysis via Gemini API.',
    message,
    'gemini',
  );
}

export class GeminiProvider implements AiProviderAdapter {
  readonly id = 'gemini' as const;
  private readonly apiKeyOverride?: string;
  private readonly modelOverride?: string;
  private readonly clientFactory?: (apiKey: string) => GeminiClientLike;
  private readonly maxAttempts: number;

  constructor(options: GeminiProviderOptions = {}) {
    this.apiKeyOverride = options.apiKey;
    this.modelOverride = options.model;
    this.clientFactory = options.clientFactory;
    this.maxAttempts = options.maxAttempts ?? 2;
  }

  private getApiKey(): string {
    return (this.apiKeyOverride ?? process.env.GEMINI_API_KEY ?? '').trim();
  }

  getModel(): string {
    return (this.modelOverride ?? process.env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
  }

  isConfigured(): boolean {
    return this.getApiKey().length > 0;
  }

  private createClient(): GeminiClientLike {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new AnalyzerHttpError(
        503,
        'MISSING_API_KEY',
        'Gemini API key is not configured on the server.',
        'Set the GEMINI_API_KEY environment variable in .env or Vercel Environment Variables and restart/redeploy.',
        'gemini',
      );
    }

    if (this.clientFactory) {
      return this.clientFactory(apiKey);
    }

    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    }) as unknown as GeminiClientLike;
  }

  async generateStructuredJson(input: ProviderCallInput): Promise<ProviderCallResult> {
    const ai = this.createClient();
    const model = this.getModel();
    const geminiSchema = toGeminiSchema(input.jsonSchema);
    const timeoutMs = input.timeoutMs ?? 90_000;
    let lastError: unknown;

    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        input.onProgress?.(
          attempt === 1
            ? 'Sending PRD to AI requirements engine...'
            : `Retrying structured audit (attempt ${attempt})...`,
        );

        const timeoutPromise = new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(
              new AnalyzerHttpError(
                504,
                'TIMEOUT',
                `Gemini request timed out after ${Math.round(timeoutMs / 1000)} seconds.`,
                undefined,
                'gemini',
              ),
            );
          }, timeoutMs);
        });

        const executePromise = (async () => {
          const stream = await ai.models.generateContentStream({
            model,
            contents: input.prompt,
            config: {
              systemInstruction: input.systemInstruction,
              responseMimeType: 'application/json',
              responseSchema: geminiSchema,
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
                input.onProgress?.(`Analyzing requirements & generating structured findings (${kb} KB received)...`);
              }
            }
          }

          if (!rawText || !rawText.trim()) {
            throw new AnalyzerHttpError(
              502,
              'INVALID_AI_RESPONSE',
              'Gemini returned an empty response.',
              undefined,
              'gemini',
            );
          }

          let parsed: unknown;
          try {
            parsed = tryParseJson(rawText);
          } catch (parseErr) {
            throw new AnalyzerHttpError(
              502,
              'INVALID_AI_RESPONSE',
              'Gemini returned malformed JSON.',
              parseErr instanceof Error ? parseErr.message : 'JSON parse failed',
              'gemini',
            );
          }

          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new AnalyzerHttpError(
              502,
              'INVALID_AI_RESPONSE',
              'Gemini response was not a structured JSON object.',
              undefined,
              'gemini',
            );
          }

          return parsed as Record<string, unknown>;
        })();

        const data = await Promise.race([executePromise, timeoutPromise]);
        return { provider: 'gemini', model, data };
      } catch (err) {
        lastError = err;
        const mapped = mapGeminiError(err);
        const isRetryable =
          mapped.errorCode === 'INVALID_AI_RESPONSE' ||
          mapped.errorCode === 'TEMPORARY_UNAVAILABLE';

        if (attempt < this.maxAttempts && isRetryable) {
          await sleep(500 * attempt);
          continue;
        }
        throw mapped;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    throw mapGeminiError(lastError);
  }
}
