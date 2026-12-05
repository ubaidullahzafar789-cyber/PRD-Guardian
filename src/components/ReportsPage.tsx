import { Download, FileJson, FileText, Search, Trash2, Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { PrdAnalysisResult, SavedAnalysisRecord } from '../../shared/types.ts';
import { formatFileSize } from '../utils/documentExtractor.ts';
import { generatePrdPdfReport } from '../utils/pdfReport.ts';

interface ReportsPageProps {
  reports: SavedAnalysisRecord[];
  onOpenReport: (result: PrdAnalysisResult) => void;
  onDeleteReport: (id: string) => void;
  onClearAll: () => void;
  onNavigateAnalyze: () => void;
}

export function ReportsPage({
  reports,
  onOpenReport,
  onDeleteReport,
  onClearAll,
  onNavigateAnalyze,
}: ReportsPageProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return reports;
    return reports.filter(
      (r) =>
        r.result.analysisMeta.fileName.toLowerCase().includes(q) ||
        r.result.documentSummary.toLowerCase().includes(q),
    );
  }, [reports, query]);

  const downloadJson = (result: PrdAnalysisResult) => {
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const base = result.analysisMeta.fileName.replace(/\.[^/.]+$/, '');
    a.href = url;
    a.download = `prd-guardian-${base || 'report'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            Saved Audit Reports
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Review past PRD analyses stored in your browser and export formatted PDF or JSON reports.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {reports.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
            >
              Clear All
            </button>
          )}
          <button
            type="button"
            onClick={onNavigateAnalyze}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 text-xs font-medium transition-colors cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New Analysis</span>
          </button>
        </div>
      </div>

      {reports.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-6 py-16 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400">
            <FileText className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-slate-100">
            No saved reports yet
          </h2>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            Every completed PRD analysis is automatically saved here so you can reopen findings or generate a PDF
            report at any time.
          </p>
          <button
            type="button"
            onClick={onNavigateAnalyze}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 text-xs font-medium transition-colors cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Analyze a PRD</span>
          </button>
        </div>
      ) : (
        <>
          <div className="relative max-w-md">
            <Search
              className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter reports by filename or summary..."
              aria-label="Filter saved reports"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden divide-y divide-slate-200 dark:divide-slate-800">
            {filtered.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No reports match “{query}”.
              </div>
            ) : (
              filtered.map((record) => {
                const { result } = record;
                return (
                  <div
                    key={record.id}
                    className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <button
                        type="button"
                        onClick={() => onOpenReport(result)}
                        className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400 text-left truncate block max-w-full cursor-pointer"
                      >
                        {result.analysisMeta.fileName}
                      </button>
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 max-w-3xl">
                        {result.documentSummary}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums pt-0.5">
                        <span>{result.analysisMeta.fileType}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatFileSize(result.analysisMeta.fileSizeBytes)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{result.analysisMeta.wordCount.toLocaleString()} words</span>
                        <span aria-hidden="true">·</span>
                        <span>{new Date(result.analysisMeta.analyzedAt).toLocaleString()}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 shrink-0">
                      <div className="text-xs tabular-nums space-y-0.5 text-left lg:text-right">
                        <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          Score {result.qualityScore}/100
                        </p>
                        <p className="text-slate-500 dark:text-slate-400">
                          {result.statistics.total} issues · {result.statistics.critical} critical ·{' '}
                          {result.statistics.high} high
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenReport(result)}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                          Open Results
                        </button>
                        <button
                          type="button"
                          onClick={() => generatePrdPdfReport(result)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>PDF</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadJson(result)}
                          aria-label={`Export JSON for ${result.analysisMeta.fileName}`}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                          <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteReport(record.id)}
                          aria-label={`Delete report ${result.analysisMeta.fileName}`}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}
