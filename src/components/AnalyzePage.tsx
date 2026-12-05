import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import type { ApiErrorPayload, HealthStatusPayload, PrdAnalysisResult } from '../../shared/types.ts';
import {
  DocumentExtractionError,
  extractDocumentFromFile,
  formatFileSize,
  type ExtractedDocument,
} from '../utils/documentExtractor.ts';

interface AnalyzePageProps {
  onAnalysisComplete: (result: PrdAnalysisResult) => void;
}

type AnalysisStage = 'idle' | 'extracting' | 'analyzing';

type StreamEvent =
  | { type: 'ping' }
  | { type: 'progress'; message: string }
  | { type: 'result'; data: PrdAnalysisResult }
  | {
      type: 'error';
      status?: number;
      error: string;
      errorCode?: ApiErrorPayload['errorCode'];
      details?: string;
    };

export function AnalyzePage({ onAnalysisComplete }: AnalyzePageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [stage, setStage] = useState<AnalysisStage>('idle');
  const [progressNote, setProgressNote] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [extractedDoc, setExtractedDoc] = useState<ExtractedDocument | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [errorBanner, setErrorBanner] = useState<{ title: string; message: string } | null>(null);
  const [apiConfigured, setApiConfigured] = useState<boolean | null>(null);
  const [healthStatus, setHealthStatus] = useState<HealthStatusPayload | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: HealthStatusPayload | null) => {
        if (!cancelled && data && typeof data.configured === 'boolean') {
          setApiConfigured(data.configured);
          if (data.providers) {
            setHealthStatus(data);
          }
        }
      })
      .catch(() => {
        // Ignore network error during background health check
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (stage !== 'analyzing') {
      setElapsedSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [stage]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleFile = useCallback(async (file: File) => {
    setErrorBanner(null);
    setExtractedDoc(null);
    setShowPreview(false);
    setStage('extracting');
    setProgressNote(`Extracting readable text from "${file.name}"...`);

    try {
      const doc = await extractDocumentFromFile(file);
      setExtractedDoc(doc);
      setStage('idle');
      setProgressNote('');
    } catch (err) {
      setStage('idle');
      setProgressNote('');
      if (err instanceof DocumentExtractionError) {
        const titleMap: Record<DocumentExtractionError['code'], string> = {
          UNSUPPORTED_TYPE: 'Unsupported File Format',
          EMPTY_FILE: 'Empty Document',
          FILE_TOO_LARGE: 'File Exceeds Size Limit',
          SCANNED_PDF: 'OCR Required — Scanned PDF Detected',
          CORRUPTED_FILE: 'Corrupted or Unreadable File',
          EMPTY_CONTENT: 'Insufficient Text Content',
        };
        setErrorBanner({
          title: titleMap[err.code],
          message: err.message,
        });
      } else {
        setErrorBanner({
          title: 'Document Extraction Failed',
          message: err instanceof Error ? err.message : 'Unable to process the uploaded document.',
        });
      }
    }
  }, []);

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFile(file);
    }
  };

  const handleRemoveDocument = () => {
    setExtractedDoc(null);
    setErrorBanner(null);
    setShowPreview(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleCancelAnalysis = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setStage('idle');
    setProgressNote('');
  };

  const handleRunAnalysis = async () => {
    if (!extractedDoc || stage !== 'idle') return;
    setErrorBanner(null);
    setStage('analyzing');
    setProgressNote('Connecting to PRD Guardian analysis engine...');

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const timeoutId = window.setTimeout(() => {
      controller.abort('TIMEOUT');
    }, 120_000);

    const payloadJson = JSON.stringify({
      documentText: extractedDoc.text,
      fileName: extractedDoc.fileName,
      fileSizeBytes: extractedDoc.fileSizeBytes,
      fileType: extractedDoc.fileType,
      pageCount: extractedDoc.pageCount,
    });

    if (new Blob([payloadJson]).size > 4_200_000) {
      setErrorBanner({
        title: 'Extracted Text Exceeds API Payload Limit',
        message:
          'The extracted text from this PRD exceeds the 4.2 MB serverless request payload limit. Please split the document into smaller sections and try again.',
      });
      setStage('idle');
      setProgressNote('');
      return;
    }

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/x-ndjson, application/json',
        },
        signal: controller.signal,
        body: payloadJson,
      });

      const contentType = (response.headers.get('content-type') || '').toLowerCase();

      if (contentType.includes('application/x-ndjson') && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finalResult: PrdAnalysisResult | null = null;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;
            let evt: StreamEvent;
            try {
              evt = JSON.parse(line) as StreamEvent;
            } catch {
              continue;
            }

            if (evt.type === 'progress') {
              setProgressNote(evt.message);
            } else if (evt.type === 'result') {
              finalResult = evt.data;
            } else if (evt.type === 'error') {
              if (evt.errorCode === 'MISSING_API_KEY') {
                setApiConfigured(false);
              }
              setErrorBanner({
                title:
                  evt.errorCode === 'MISSING_API_KEY'
                    ? 'Server API Key Not Configured'
                    : evt.errorCode === 'RATE_LIMIT'
                      ? 'Rate Limit / Quota Reached'
                      : 'Analysis Request Failed',
                message: evt.details ? `${evt.error} ${evt.details}` : evt.error,
              });
              setStage('idle');
              setProgressNote('');
              return;
            }
          }
        }

        if (buffer.trim()) {
          try {
            const evt = JSON.parse(buffer.trim()) as StreamEvent;
            if (evt.type === 'result') finalResult = evt.data;
          } catch {
            // ignore trailing incomplete chunk
          }
        }

        if (!finalResult || !Array.isArray(finalResult.findings) || !finalResult.statistics) {
          setErrorBanner({
            title: 'Incomplete Analysis Response',
            message: 'The server closed the stream before returning a complete analysis report. Please retry.',
          });
          setStage('idle');
          setProgressNote('');
          return;
        }

        setStage('idle');
        setProgressNote('');
        onAnalysisComplete(finalResult);
        return;
      }

      // Standard JSON response fallback
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const errData = data as ApiErrorPayload | null;
        if (errData?.errorCode === 'MISSING_API_KEY') {
          setApiConfigured(false);
        }
        setErrorBanner({
          title:
            errData?.errorCode === 'MISSING_API_KEY'
              ? 'Server API Key Not Configured'
              : errData?.errorCode === 'RATE_LIMIT'
                ? 'Rate Limit / Quota Reached'
                : 'Analysis Request Failed',
          message: errData?.details
            ? `${errData.error} ${errData.details}`
            : errData?.error ||
              (response.status === 413
                ? 'The document payload exceeds the server request size limit (4.5 MB on Vercel).'
                : `Server responded with HTTP ${response.status}.`),
        });
        setStage('idle');
        setProgressNote('');
        return;
      }

      const result = data as PrdAnalysisResult;
      if (!result || !Array.isArray(result.findings) || !result.statistics) {
        setErrorBanner({
          title: 'Invalid Response Structure',
          message: 'The server returned an incomplete analysis payload. Please try again.',
        });
        setStage('idle');
        setProgressNote('');
        return;
      }

      setStage('idle');
      setProgressNote('');
      onAnalysisComplete(result);
    } catch (err) {
      setStage('idle');
      setProgressNote('');
      if (controller.signal.aborted) {
        if (controller.signal.reason === 'TIMEOUT') {
          setErrorBanner({
            title: 'Analysis Timed Out',
            message:
              'The request exceeded 120 seconds without completing. If the document is very large, please retry or split appendices.',
          });
        }
        return;
      }
      setErrorBanner({
        title: 'Network Error',
        message:
          err instanceof Error
            ? `Could not reach the analysis API: ${err.message}`
            : 'Network error while communicating with the analysis server.',
      });
    } finally {
      window.clearTimeout(timeoutId);
      abortControllerRef.current = null;
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
          Analyze Product Requirement Document
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
          Upload a real PRD in PDF, DOCX, or TXT format. Text is extracted locally in your browser and audited on
          the server by the configured AI engine.
        </p>
        {healthStatus && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] px-2.5 py-1 font-medium text-slate-700 dark:text-slate-200">
              Mode: {healthStatus.providerMode.toUpperCase()}
              {healthStatus.providerMode === 'auto' ? ` (Primary: ${healthStatus.preferredProvider})` : ''}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 ${
                healthStatus.providers.gemini.configured
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400'
              }`}
            >
              Gemini: {healthStatus.providers.gemini.configured ? healthStatus.providers.gemini.model : 'Not configured'}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 ${
                healthStatus.providers.groq.configured
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400'
              }`}
            >
              Groq: {healthStatus.providers.groq.configured ? healthStatus.providers.groq.model : 'Not configured'}
            </span>
          </div>
        )}
      </div>

      {/* Missing API Key Setup Notice */}
      {apiConfigured === false && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex items-start gap-3"
        >
          <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-xs sm:text-sm text-amber-900 dark:text-amber-200 space-y-1">
            <p className="font-semibold">Required AI provider API key is not configured on the server</p>
            <p className="text-amber-800 dark:text-amber-300/90 leading-relaxed">
              PRD Guardian requires a server-side <code className="font-mono">GEMINI_API_KEY</code> and/or{' '}
              <code className="font-mono">GROQ_API_KEY</code> matching your{' '}
              <code className="font-mono">AI_PROVIDER</code> mode. Configure them in <code className="font-mono">.env</code>{' '}
              or Vercel Project Environment Variables, then retry.
            </p>
          </div>
        </div>
      )}

      {/* Error Banner */}
      {errorBanner && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 flex items-start gap-3"
        >
          <AlertTriangle className="h-5 w-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-red-900 dark:text-red-200">{errorBanner.title}</p>
            <p className="text-xs sm:text-sm text-red-800 dark:text-red-300 leading-relaxed">{errorBanner.message}</p>
          </div>
        </div>
      )}

      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleFile(file);
          }
        }}
      />

      {/* Upload Dropzone */}
      {!extractedDoc && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={onDrop}
          className={`rounded-xl border-2 border-dashed p-10 sm:p-14 text-center transition-colors ${
            isDragging
              ? 'border-indigo-500 bg-indigo-500/5'
              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:border-slate-400 dark:hover:border-slate-600'
          }`}
        >
          {stage === 'extracting' ? (
            <div className="flex flex-col items-center gap-3">
              <Loader2 className="h-8 w-8 animate-spin text-indigo-500" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{progressNote}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Reading document structure and validating readable text layer
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-indigo-600 dark:text-indigo-400">
                <UploadCloud className="h-6 w-6" aria-hidden="true" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-slate-100">
                Drop your PRD file here
              </h2>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Supported formats: PDF (.pdf), Microsoft Word (.docx), Plain Text (.txt) · Max 20 MB
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-5 inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 text-sm font-medium transition-colors cursor-pointer"
              >
                <span>Browse Files</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Loaded Document Summary & Analyze Action */}
      {extractedDoc && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
          <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-2.5 text-emerald-600 dark:text-emerald-400 shrink-0">
                <FileText className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {extractedDoc.fileName}
                  </h2>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  <span>{extractedDoc.fileType}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatFileSize(extractedDoc.fileSizeBytes)}</span>
                  {extractedDoc.pageCount !== undefined && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{extractedDoc.pageCount} pages</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{extractedDoc.wordCount.toLocaleString()} words</span>
                  <span aria-hidden="true">·</span>
                  <span>{extractedDoc.charCount.toLocaleString()} chars</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={stage === 'analyzing'}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Upload Another</span>
              </button>
              <button
                type="button"
                disabled={stage === 'analyzing'}
                onClick={handleRemoveDocument}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Remove</span>
              </button>
            </div>
          </div>

          {/* Extracted Text Verification Toggle */}
          <div className="px-6 py-3 bg-slate-50/70 dark:bg-slate-900/40 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs text-slate-600 dark:text-slate-400">
              Text extraction succeeded. Inspect extracted text or run the AI audit.
            </span>
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap cursor-pointer"
            >
              <span>{showPreview ? 'Hide Extracted Text' : 'Preview Extracted Text'}</span>
              {showPreview ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>

          {showPreview && (
            <div className="p-6 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17]">
              <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap text-xs font-mono text-slate-700 dark:text-slate-300 leading-relaxed">
                {extractedDoc.text}
              </pre>
            </div>
          )}

          {/* Action Footer / Processing Status */}
          <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            {stage === 'analyzing' ? (
              <div className="flex items-center gap-3 text-sm text-indigo-600 dark:text-indigo-400">
                <Loader2 className="h-5 w-5 animate-spin shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                    Analyzing PRD with AI Engine ({elapsedSeconds}s)
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{progressNote}</p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Ready to run requirements audit across 13 issue categories and compute rubric quality score.
              </p>
            )}

            <div className="flex items-center gap-2.5 shrink-0">
              {stage === 'analyzing' && (
                <button
                  type="button"
                  onClick={handleCancelAnalysis}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <XCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Cancel</span>
                </button>
              )}

              <button
                type="button"
                disabled={stage === 'analyzing'}
                onClick={handleRunAnalysis}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-600/60 text-white px-5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {stage === 'analyzing' ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Analyzing Document...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>Run PRD Analysis</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
