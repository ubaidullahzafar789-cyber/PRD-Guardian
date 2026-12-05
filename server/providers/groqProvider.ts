import { toStrictJsonSchema } from './schema.ts';
import {
  AnalyzerHttpError,
  sleep,
  tryParseJson,
  type AiProviderAdapter,
  type ProviderCallInput,
  type ProviderCallResult,
} from './types.ts';

export const DEFAULT_GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';

export interface GroqProviderOptions {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
  maxAttempts?: number;
}

interface GroqErrorBody {
  error?: {
    message?: string;
    type?: string;
    code?: string;
  };
}

async function safeReadErrorDetails(res: Response): Promise<{ message: string; code: string }> {
  try {
    const text = await res.text();
    if (!text) return { message: `HTTP ${res.status}`, code: '' };
    try {
      const parsed = JSON.parse(text) as GroqErrorBody;
      return {
        message: parsed.error?.message || text.slice(0, 300),
        code: parsed.error?.code || parsed.error?.type || '',
      };
    } catch {
      return { message: text.slice(0, 300), code: '' };
    }
  } catch {
    return { message: `HTTP ${res.status}`, code: '' };
  }
}

export function mapGroqHttpStatus(status: number, message: string, code: string): AnalyzerHttpError {
  const upperMsg = message.toUpperCase();
  const upperCode = code.toUpperCase();

  if (status === 401 || status === 403 || upperCode === 'INVALID_API_KEY') {
    return new AnalyzerHttpError(
      status,
      'AUTH_ERROR',
      'The configured Groq API key was rejected or lacks permission.',
      'Check GROQ_API_KEY in your .env file or Vercel Environment Variables.',
      'groq',
    );
  }

  if (status === 429 || status === 413 || upperCode.includes('RATE_LIMIT') || upperMsg.includes('RATE LIMIT')) {
    return new AnalyzerHttpError(
      429,
      'RATE_LIMIT',
      status === 413
        ? 'PRD request exceeds Groq model token-per-minute or payload limit.'
        : 'Groq API rate limit or quota exceeded. Please wait briefly and try again.',
      message,
      'groq',
    );
  }

  if (
    status === 404 ||
    upperCode === 'MODEL_NOT_FOUND' ||
    (status === 400 &&
      (upperMsg.includes('MODEL') || upperMsg.includes('DOES NOT EXIST') || upperMsg.includes('DECOMMISSIONED')))
  ) {
    return new AnalyzerHttpError(
      502,
      'MODEL_ERROR',
      'Configured Groq model is unavailable or unsupported.',
      message,
      'groq',
    );
  }

  if (status === 408 || status === 504) {
    return new AnalyzerHttpError(
      504,
      'TIMEOUT',
      'Groq API request timed out before completing PRD analysis.',
      message,
      'groq',
    );
  }

  if (status >= 500 && status <= 599) {
    return new AnalyzerHttpError(
      503,
      'TEMPORARY_UNAVAILABLE',
      'Groq API is temporarily unavailable. Please try again shortly.',
      message,
      'groq',
    );
  }

  return new AnalyzerHttpError(
    502,
    'MODEL_ERROR',
    'Failed to complete PRD analysis via Groq API.',
    message,
    'groq',
  );
}

export class GroqProvider implements AiProviderAdapter {
  readonly id = 'groq' as const;
  private readonly apiKeyOverride?: string;
  private readonly modelOverride?: string;
  private readonly baseUrlOverride?: string;
  private readonly fetchFn: typeof fetch;
  private readonly maxAttempts: number;

  constructor(options: GroqProviderOptions = {}) {
    this.apiKeyOverride = options.apiKey;
    this.modelOverride = options.model;
    this.baseUrlOverride = options.baseUrl;
    this.fetchFn = options.fetchFn ?? fetch;
    this.maxAttempts = options.maxAttempts ?? 2;
  }

  private getApiKey(): string {
    return (this.apiKeyOverride ?? process.env.GROQ_API_KEY ?? '').trim();
  }

  getModel(): string {
    return (this.modelOverride ?? process.env.GROQ_MODEL ?? DEFAULT_GROQ_MODEL).trim() || DEFAULT_GROQ_MODEL;
  }

  private getBaseUrl(): string {
    const raw = (this.baseUrlOverride ?? process.env.GROQ_BASE_URL ?? DEFAULT_GROQ_BASE_URL).trim();
    return raw.replace(/\/+$/, '') || DEFAULT_GROQ_BASE_URL;
  }

  isConfigured(): boolean {
    return this.getApiKey().length > 0;
  }

  private async executeOnce(
    apiKey: string,
    model: string,
    input: ProviderCallInput,
    useStrictSchema: boolean,
  ): Promise<Record<string, unknown>> {
    const strictSchema = toStrictJsonSchema(input.jsonSchema);
    const systemPrompt = useStrictSchema
      ? input.systemInstruction
      : `${input.systemInstruction}\n\nReturn ONLY a valid JSON object matching this schema:\n${JSON.stringify(strictSchema)}`;

    const controller = new AbortController();
    const timeoutMs = input.timeoutMs ?? 90_000;
    const timer = setTimeout(() => {
      controller.abort('TIMEOUT');
    }, timeoutMs);

    try {
      const response = await this.fetchFn(`${this.getBaseUrl()}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: input.prompt },
          ],
          temperature: 0.2,
          max_completion_tokens: 16384,
          stream: true,
          response_format: useStrictSchema
            ? {
                type: 'json_schema',
                json_schema: {
                  name: input.schemaName,
                  strict: true,
                  schema: strictSchema,
                },
              }
            : { type: 'json_object' },
        }),
      });

      if (!response.ok) {
        const { message, code } = await safeReadErrorDetails(response);
        if (
          useStrictSchema &&
          response.status === 400 &&
          /json_schema|response_format|strict/i.test(message)
        ) {
          throw new Error('RETRY_WITH_JSON_OBJECT');
        }
        throw mapGroqHttpStatus(response.status, message, code);
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      let rawText = '';
      let finishReason: string | null = null;

      if (contentType.includes('text/event-stream') && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let chunkIndex = 0;
        let lastReportAt = Date.now();

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || !line.startsWith('data:')) continue;
            const dataStr = line.slice(5).trim();
            if (dataStr === '[DONE]') continue;

            let evt: {
              choices?: Array<{
                delta?: { content?: string | null };
                finish_reason?: string | null;
              }>;
              error?: { message?: string; code?: string };
            };
            try {
              evt = JSON.parse(dataStr);
            } catch {
              continue;
            }

            if (evt.error?.message) {
              throw mapGroqHttpStatus(502, evt.error.message, evt.error.code || '');
            }

            const choice = evt.choices?.[0];
            if (choice?.finish_reason) {
              finishReason = choice.finish_reason;
            }
            const piece = choice?.delta?.content ?? '';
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
        }
      } else {
        const jsonBody = (await response.json()) as {
          choices?: Array<{
            message?: { content?: string | null };
            finish_reason?: string | null;
          }>;
        };
        const choice = jsonBody.choices?.[0];
        finishReason = choice?.finish_reason ?? null;
        rawText = choice?.message?.content ?? '';
      }

      if (finishReason === 'length') {
        throw new AnalyzerHttpError(
          502,
          'INVALID_AI_RESPONSE',
          'Groq response was truncated before completing the structured JSON output.',
          'Consider splitting extremely large PRDs if output exceeds model completion limits.',
          'groq',
        );
      }

      if (!rawText || !rawText.trim()) {
        throw new AnalyzerHttpError(
          502,
          'INVALID_AI_RESPONSE',
          'Groq returned an empty response.',
          undefined,
          'groq',
        );
      }

      let parsed: unknown;
      try {
        parsed = tryParseJson(rawText);
      } catch (parseErr) {
        throw new AnalyzerHttpError(
          502,
          'INVALID_AI_RESPONSE',
          'Groq returned malformed JSON.',
          parseErr instanceof Error ? parseErr.message : 'JSON parse failed',
          'groq',
        );
      }

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new AnalyzerHttpError(
          502,
          'INVALID_AI_RESPONSE',
          'Groq response was not a structured JSON object.',
          undefined,
          'groq',
        );
      }

      return parsed as Record<string, unknown>;
    } catch (err) {
      if (controller.signal.aborted) {
        throw new AnalyzerHttpError(
          504,
          'TIMEOUT',
          `Groq request timed out after ${Math.round(timeoutMs / 1000)} seconds.`,
          undefined,
          'groq',
        );
      }
      if (err instanceof AnalyzerHttpError) {
        throw err;
      }
      if (err instanceof Error && err.message === 'RETRY_WITH_JSON_OBJECT') {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (/ECONNRESET|ETIMEDOUT|ENOTFOUND|ECONNREFUSED|fetch failed|network/i.test(msg)) {
        throw new AnalyzerHttpError(
          503,
          'TEMPORARY_UNAVAILABLE',
          'Groq API is temporarily unreachable. Please check connectivity or try again shortly.',
          msg,
          'groq',
        );
      }
      throw new AnalyzerHttpError(
        502,
        'MODEL_ERROR',
        'Failed to complete PRD analysis via Groq API.',
        msg,
        'groq',
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async generateStructuredJson(input: ProviderCallInput): Promise<ProviderCallResult> {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new AnalyzerHttpError(
        503,
        'MISSING_API_KEY',
        'Groq API key is not configured on the server.',
        'Set the GROQ_API_KEY environment variable in .env or Vercel Environment Variables and restart/redeploy.',
        'groq',
      );
    }

    const model = this.getModel();
    let useStrictSchema = true;
    let lastError: unknown;

    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      try {
        input.onProgress?.(
          attempt === 1
            ? 'Sending PRD to AI requirements engine...'
            : `Retrying structured audit (attempt ${attempt})...`,
        );

        const data = await this.executeOnce(apiKey, model, input, useStrictSchema);
        return { provider: 'groq', model, data };
      } catch (err) {
        lastError = err;
        if (err instanceof Error && err.message === 'RETRY_WITH_JSON_OBJECT' && useStrictSchema) {
          useStrictSchema = false;
          continue;
        }
        const isRetryable =
          err instanceof AnalyzerHttpError &&
          (err.errorCode === 'INVALID_AI_RESPONSE' || err.errorCode === 'TEMPORARY_UNAVAILABLE');

        if (attempt < this.maxAttempts && isRetryable) {
          await sleep(500 * attempt);
          continue;
        }
        throw err;
      }
    }

    if (lastError instanceof AnalyzerHttpError) {
      throw lastError;
    }
    throw new AnalyzerHttpError(
      502,
      'MODEL_ERROR',
      'Failed to complete PRD analysis via Groq API.',
      lastError instanceof Error ? lastError.message : String(lastError),
      'groq',
    );
  }
}
