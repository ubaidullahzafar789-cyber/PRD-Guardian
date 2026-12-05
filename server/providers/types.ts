import type { AiProviderId, ApiErrorPayload } from '../../shared/types.ts';

export class AnalyzerHttpError extends Error {
  status: number;
  errorCode: ApiErrorPayload['errorCode'];
  details?: string;
  provider?: AiProviderId;

  constructor(
    status: number,
    errorCode: ApiErrorPayload['errorCode'],
    message: string,
    details?: string,
    provider?: AiProviderId,
  ) {
    super(message);
    this.status = status;
    this.errorCode = errorCode;
    this.details = details;
    this.provider = provider;
  }
}

export interface ProviderCallInput {
  prompt: string;
  systemInstruction: string;
  jsonSchema: Record<string, unknown>;
  schemaName: string;
  onProgress?: (msg: string) => void;
  timeoutMs?: number;
}

export interface ProviderCallResult {
  provider: AiProviderId;
  model: string;
  data: Record<string, unknown>;
}

export interface AiProviderAdapter {
  readonly id: AiProviderId;
  getModel(): string;
  isConfigured(): boolean;
  generateStructuredJson(input: ProviderCallInput): Promise<ProviderCallResult>;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function tryParseJson(rawText: string): unknown {
  const trimmed = rawText.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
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

export function isFallbackEligibleError(err: unknown): boolean {
  if (!(err instanceof AnalyzerHttpError)) {
    return true;
  }
  return (
    err.errorCode === 'RATE_LIMIT' ||
    err.errorCode === 'TEMPORARY_UNAVAILABLE' ||
    err.errorCode === 'TIMEOUT' ||
    err.errorCode === 'MISSING_API_KEY'
  );
}
