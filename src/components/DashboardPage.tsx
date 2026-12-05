import {
  ArrowRight,
  CheckSquare,
  Download,
  FileSearch,
  FileText,
  Scale,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { ISSUE_CATEGORIES, type PrdAnalysisResult, type SavedAnalysisRecord } from '../../shared/types.ts';
import { formatFileSize } from '../utils/documentExtractor.ts';
import { generatePrdPdfReport } from '../utils/pdfReport.ts';

interface DashboardPageProps {
  reports: SavedAnalysisRecord[];
  onNavigateAnalyze: () => void;
  onOpenReport: (result: PrdAnalysisResult) => void;
  onDeleteReport: (id: string) => void;
  onNavigateAbout: () => void;
}

const CAPABILITY_PILLARS = [
  {
    icon: FileSearch,
    title: 'Ambiguity & Precision Audit',
    description:
      'Flags subjective phrasing ("fast", "intuitive", "scalable") and converts vague intent into measurable specifications.',
  },
  {
    icon: Scale,
    title: 'Cross-Section Contradiction Check',
    description:
      'Evaluates requirements across the entire document to surface conflicting rules, permissions, or edge-case behaviors.',
  },
  {
    icon: ShieldCheck,
    title: 'Security, Roles & NFR Coverage',
    description:
      'Inspects authentication, authorization roles, error recovery, latency bounds, and operational constraints.',
  },
  {
    icon: CheckSquare,
    title: 'Testable Acceptance Criteria',
    description:
      'Evaluates whether QA and engineers have verifiable definitions of done and generates actionable rewrites.',
  },
];

export function DashboardPage({
  reports,
  onNavigateAnalyze,
  onOpenReport,
  onDeleteReport,
  onNavigateAbout,
}: DashboardPageProps) {
  const totalAudits = reports.length;
  const totalIssuesDetected = reports.reduce((sum, r) => sum + r.result.statistics.total, 0);
  const totalCritical = reports.reduce((sum, r) => sum + r.result.statistics.critical, 0);
  const averageScore =
    totalAudits > 0
      ? Math.round(reports.reduce((sum, r) => sum + r.result.qualityScore, 0) / totalAudits)
      : null;

  return (
    <div className="space-y-8">
      {/* Hero Workspace Banner */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 sm:p-8">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-medium tracking-wide text-indigo-600 dark:text-indigo-400">
              Requirements Engineering Workspace
            </p>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
              Detect ambiguities, contradictions, and hidden engineering risks before sprint kickoff.
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
              Upload any Product Requirement Document in PDF, DOCX, or TXT format. PRD Guardian reads the complete
              specification, cites verbatim evidence, scores quality against a transparent rubric, and produces
              practical rewrites and a shareable PDF audit report.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onNavigateAnalyze}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white px-5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 cursor-pointer"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>Analyze a PRD</span>
            </button>
            <button
              type="button"
              onClick={onNavigateAbout}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200 px-4 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>How Analysis Works</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* Real Workspace Overview Metrics */}
      <section aria-label="Workspace Summary" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Analyzed PRDs</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
            {totalAudits}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Saved in this browser</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Average Quality Score</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
            {averageScore !== null ? `${averageScore}/100` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Across completed audits</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Findings Identified</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
            {totalIssuesDetected}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Total issues flagged</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Critical Blockers</p>
          <p className="mt-2 text-2xl font-semibold text-red-600 dark:text-red-400 tabular-nums">
            {totalCritical}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">High-risk specification gaps</p>
        </div>
      </section>

      {/* Recent Analysis History */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">Recent Analysis History</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Select a previous PRD audit to inspect detailed findings or export its PDF report.
            </p>
          </div>
          {reports.length > 0 && (
            <button
              type="button"
              onClick={onNavigateAnalyze}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              New Analysis
            </button>
          )}
        </div>

        {reports.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400">
              <FileText className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-4 text-sm font-semibold text-slate-900 dark:text-slate-100">
              No PRDs analyzed yet
            </h3>
            <p className="mt-1.5 max-w-md mx-auto text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Upload your first Product Requirement Document (.pdf, .docx, or .txt) to receive an evidence-based
              requirements audit and rubric score.
            </p>
            <button
              type="button"
              onClick={onNavigateAnalyze}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 text-xs font-medium transition-colors cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Upload First PRD</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {reports.slice(0, 6).map((record) => {
              const { result } = record;
              const dateStr = new Date(result.analysisMeta.analyzedAt).toLocaleDateString(undefined, {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              });
              return (
                <div
                  key={record.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-6 py-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenReport(result)}
                      className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400 text-left truncate block max-w-full cursor-pointer"
                    >
                      {result.analysisMeta.fileName}
                    </button>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>{result.analysisMeta.fileType}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatFileSize(result.analysisMeta.fileSizeBytes)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{result.analysisMeta.wordCount.toLocaleString()} words</span>
                      <span aria-hidden="true">·</span>
                      <span>{dateStr}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 shrink-0">
                    <div className="flex items-center gap-3 text-xs tabular-nums">
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        Score {result.qualityScore}/100
                      </span>
                      <span className="text-slate-400" aria-hidden="true">
                        /
                      </span>
                      <span className="text-slate-600 dark:text-slate-300">
                        {result.statistics.total} issues
                        {result.statistics.critical > 0 ? ` (${result.statistics.critical} critical)` : ''}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenReport(result)}
                        className="rounded-md border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => generatePrdPdfReport(result)}
                        aria-label={`Download PDF report for ${result.analysisMeta.fileName}`}
                        className="rounded-md border border-slate-200 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteReport(record.id)}
                        aria-label={`Delete report for ${result.analysisMeta.fileName}`}
                        className="rounded-md border border-slate-200 dark:border-slate-700 p-1.5 text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Capabilities & Audit Scope */}
      <section className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
            What PRD Guardian Audits
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Every document is evaluated across {ISSUE_CATEGORIES.length} requirements engineering dimensions.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {CAPABILITY_PILLARS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex items-start gap-4"
              >
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-2.5 text-indigo-600 dark:text-indigo-400 shrink-0">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{item.title}</h3>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {item.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
