import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileSearch,
  Info,
  Search,
  Upload,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
  type IssueSeverity,
  type PrdAnalysisResult,
} from '../../shared/types.ts';
import { formatFileSize } from '../utils/documentExtractor.ts';
import { generatePrdPdfReport } from '../utils/pdfReport.ts';
import { getSeverityWeight, SeverityIndicator } from './SeverityBadge.tsx';

interface ResultsPageProps {
  result: PrdAnalysisResult | null;
  onNavigateAnalyze: () => void;
  onNavigateReports: () => void;
}

type SortOption = 'severity-desc' | 'severity-asc' | 'id-asc' | 'category-asc';
type RecommendationTab =
  | 'improvements'
  | 'questions'
  | 'rewrites'
  | 'acceptance'
  | 'additional';

export function ResultsPage({ result, onNavigateAnalyze, onNavigateReports }: ResultsPageProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'All' | IssueSeverity>('All');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [sortBy, setSortBy] = useState<SortOption>('severity-desc');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set(['ISSUE-001']));
  const [showRubric, setShowRubric] = useState(false);
  const [activeRecTab, setActiveRecTab] = useState<RecommendationTab>('improvements');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredFindings = useMemo(() => {
    if (!result) return [];
    const q = searchQuery.trim().toLowerCase();

    const filtered = result.findings.filter((item) => {
      if (severityFilter !== 'All' && item.severity !== severityFilter) return false;
      if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.id.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.section.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.evidence.toLowerCase().includes(q) ||
        item.explanation.toLowerCase().includes(q) ||
        item.recommendation.toLowerCase().includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'severity-desc') {
        const diff = getSeverityWeight(b.severity) - getSeverityWeight(a.severity);
        return diff !== 0 ? diff : a.id.localeCompare(b.id);
      }
      if (sortBy === 'severity-asc') {
        const diff = getSeverityWeight(a.severity) - getSeverityWeight(b.severity);
        return diff !== 0 ? diff : a.id.localeCompare(b.id);
      }
      if (sortBy === 'category-asc') {
        const diff = a.category.localeCompare(b.category);
        return diff !== 0 ? diff : getSeverityWeight(b.severity) - getSeverityWeight(a.severity);
      }
      return a.id.localeCompare(b.id);
    });
  }, [result, searchQuery, severityFilter, categoryFilter, sortBy]);

  if (!result) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-6 py-16 text-center max-w-2xl mx-auto">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400">
          <FileSearch className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
          No active analysis loaded
        </h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
          Upload a PRD to run a live AI requirements audit, or open a previously saved report from your workspace
          archive.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onNavigateAnalyze}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 text-sm font-medium transition-colors cursor-pointer"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>Analyze a PRD</span>
          </button>
          <button
            type="button"
            onClick={onNavigateReports}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <span>Open Saved Reports</span>
          </button>
        </div>
      </div>
    );
  }

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAllVisible = () => {
    setExpandedIds(new Set(filteredFindings.map((f) => f.id)));
  };

  const collapseAll = () => {
    setExpandedIds(new Set());
  };

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    });
  };

  const score = result.qualityScore;
  const scoreStrokeColor =
    score >= 80 ? 'stroke-emerald-500' : score >= 60 ? 'stroke-amber-500' : 'stroke-red-500';
  const scoreTextColor =
    score >= 80
      ? 'text-emerald-600 dark:text-emerald-400'
      : score >= 60
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-red-600 dark:text-red-400';

  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (Math.max(0, Math.min(100, score)) / 100) * circumference;

  const rubricDimensions = [
    result.rubricBreakdown.clarityAndUnambiguity,
    result.rubricBreakdown.functionalCompleteness,
    result.rubricBreakdown.nonFunctionalAndSecurity,
    result.rubricBreakdown.acceptanceCriteriaAndTestability,
    result.rubricBreakdown.consistencyAndEdgeCases,
  ];

  const categoryCounts = new Map<string, number>();
  for (const f of result.findings) {
    categoryCounts.set(f.category, (categoryCounts.get(f.category) || 0) + 1);
  }

  return (
    <div className="space-y-8">
      {/* Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 truncate">
            {result.analysisMeta.fileName}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>{result.analysisMeta.fileType}</span>
            <span aria-hidden="true">·</span>
            <span>{formatFileSize(result.analysisMeta.fileSizeBytes)}</span>
            {result.analysisMeta.pageCount !== undefined && (
              <>
                <span aria-hidden="true">·</span>
                <span>{result.analysisMeta.pageCount} pages</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{result.analysisMeta.wordCount.toLocaleString()} words</span>
            <span aria-hidden="true">·</span>
            <span>
              {result.analysisMeta.providerUsed ? `${result.analysisMeta.providerUsed.toUpperCase()} · ` : ''}
              {result.analysisMeta.modelUsed}
            </span>
            {result.analysisMeta.fallbackTriggered && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-600 dark:text-amber-400 font-medium">Auto fallback used</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>Analyzed {new Date(result.analysisMeta.analyzedAt).toLocaleString()}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onNavigateAnalyze}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Analyze Another</span>
          </button>
          <button
            type="button"
            onClick={() => generatePrdPdfReport(result)}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download PDF Report</span>
          </button>
        </div>
      </div>

      {/* Limitations Notice if present */}
      {result.analysisMeta.limitations && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 flex items-start gap-3">
          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
            <span className="font-semibold">Document Limitation Noted: </span>
            {result.analysisMeta.limitations}
          </div>
        </div>
      )}

      {/* Score + Severity Metrics Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Quality Score Card */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 flex flex-col justify-between gap-4">
          <div className="flex items-center gap-5">
            <div className="relative h-24 w-24 shrink-0">
              <svg className="h-24 w-24 -rotate-90" viewBox="0 0 96 96" aria-hidden="true">
                <circle
                  cx="48"
                  cy="48"
                  r={radius}
                  fill="none"
                  strokeWidth="8"
                  className="stroke-slate-200 dark:stroke-slate-800"
                />
                <circle
                  cx="48"
                  cy="48"
                  r={radius}
                  fill="none"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className={scoreStrokeColor}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className={`text-2xl font-bold tabular-nums ${scoreTextColor}`}>{score}</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">/ 100</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                PRD Quality Rubric Score
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Calculated from 5 weighted requirements engineering dimensions minus normalized severity risk
                penalties.
              </p>
              <button
                type="button"
                onClick={() => setShowRubric((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline pt-1 cursor-pointer"
              >
                <span>{showRubric ? 'Hide Rubric Breakdown' : 'Inspect Scoring Rubric'}</span>
                {showRubric ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-slate-800 pt-3 flex items-start gap-1.5">
            <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              A high score indicates fewer detected specification risks, not proof that a PRD is complete or bug-free.
            </span>
          </p>
        </div>

        {/* Severity Statistics Cards */}
        <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-5 gap-3">
          <button
            type="button"
            onClick={() => setSeverityFilter('All')}
            className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
              severityFilter === 'All'
                ? 'border-indigo-500/60 bg-indigo-500/5'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Issues</p>
            <p className="mt-3 text-2xl font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
              {result.statistics.total}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">All severities</p>
          </button>

          {(
            [
              { label: 'Critical', count: result.statistics.critical, color: 'text-red-600 dark:text-red-400' },
              { label: 'High', count: result.statistics.high, color: 'text-orange-600 dark:text-orange-400' },
              { label: 'Medium', count: result.statistics.medium, color: 'text-amber-600 dark:text-amber-400' },
              { label: 'Low', count: result.statistics.low, color: 'text-sky-600 dark:text-sky-400' },
            ] as const
          ).map((stat) => (
            <button
              key={stat.label}
              type="button"
              onClick={() =>
                setSeverityFilter((prev) => (prev === stat.label ? 'All' : stat.label))
              }
              className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                severityFilter === stat.label
                  ? 'border-indigo-500/60 bg-indigo-500/5'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{stat.label}</p>
              <p className={`mt-3 text-2xl font-semibold tabular-nums ${stat.color}`}>{stat.count}</p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Click to filter</p>
            </button>
          ))}
        </div>
      </section>

      {/* Expandable Transparent Rubric Breakdown */}
      {showRubric && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Transparent Evaluation Rubric Breakdown
            </h2>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              Dimension Sum: {result.rubricBreakdown.rawRubricSum}/100 · Severity Deduction: -
              {result.rubricBreakdown.severityDeduction}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {rubricDimensions.map((dim) => {
              const pct = Math.round((dim.score / dim.maxScore) * 100);
              return (
                <div
                  key={dim.name}
                  className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">{dim.name}</span>
                    <span className="text-xs font-mono font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                      {dim.score}/{dim.maxScore}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 dark:bg-indigo-500 rounded-full"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{dim.rationale}</p>
                </div>
              );
            })}
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono leading-relaxed">
            {result.rubricBreakdown.formulaExplanation}
          </p>
        </section>
      )}

      {/* Executive Summary & Assessment */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Document Summary</h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {result.documentSummary}
            </p>
          </div>
          <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Overall Assessment</h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {result.overallAssessment}
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Most Important Problems</h2>
            <ul className="mt-2 space-y-1.5 text-sm text-slate-600 dark:text-slate-300">
              {result.mostImportantProblems.length > 0 ? (
                result.mostImportantProblems.map((prob, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="font-mono text-xs text-indigo-600 dark:text-indigo-400 mt-1 shrink-0 tabular-nums">
                      0{idx + 1}.
                    </span>
                    <span className="leading-relaxed">{prob}</span>
                  </li>
                ))
              ) : (
                <li className="text-xs text-slate-500">No systemic blockers highlighted.</li>
              )}
            </ul>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Recommended Next Steps</h2>
            <ul className="mt-2 space-y-1.5 text-sm text-slate-600 dark:text-slate-300">
              {result.recommendedNextSteps.length > 0 ? (
                result.recommendedNextSteps.map((step, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="font-mono text-xs text-emerald-600 dark:text-emerald-400 mt-1 shrink-0 tabular-nums">
                      →
                    </span>
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))
              ) : (
                <li className="text-xs text-slate-500">Review individual findings below.</li>
              )}
            </ul>
          </div>
        </div>
      </section>

      {/* Findings Explorer */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50">Findings Explorer</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              Showing {filteredFindings.length} of {result.findings.length} detected issues
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={expandAllVisible}
              className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Expand All
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Collapse All
            </button>
          </div>
        </div>

        {/* Filter & Search Toolbar */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-5 relative">
              <Search
                className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ID, title, section, evidence..."
                aria-label="Search findings"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="md:col-span-4">
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter by category"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="All">All Categories ({result.findings.length})</option>
                {ISSUE_CATEGORIES.map((cat) => {
                  const count = categoryCounts.get(cat) || 0;
                  return (
                    <option key={cat} value={cat}>
                      {cat} ({count})
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="md:col-span-3">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                aria-label="Sort findings"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="severity-desc">Sort: Severity (High to Low)</option>
                <option value="severity-asc">Sort: Severity (Low to High)</option>
                <option value="id-asc">Sort: Issue ID</option>
                <option value="category-asc">Sort: Category</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {(['All', ...ISSUE_SEVERITIES] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverityFilter(sev)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  severityFilter === sev
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {sev}
              </button>
            ))}
          </div>
        </div>

        {/* Finding List */}
        {filteredFindings.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-6 py-10 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No findings match the active filters
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Clear or adjust your search query, severity filter, or category selection.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSeverityFilter('All');
                setCategoryFilter('All');
              }}
              className="mt-4 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredFindings.map((finding) => {
              const isExpanded = expandedIds.has(finding.id);
              return (
                <article
                  key={finding.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => toggleExpand(finding.id)}
                    aria-expanded={isExpanded}
                    className="w-full px-5 py-4 flex items-start justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                          {finding.id}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{finding.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate max-w-xs sm:max-w-md">{finding.section}</span>
                      </div>
                      <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                        {finding.title}
                      </h3>
                    </div>

                    <div className="flex items-center gap-3 shrink-0 pt-0.5">
                      <SeverityIndicator severity={finding.severity} />
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4 text-slate-400" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
                      )}
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="px-5 pb-5 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4 text-sm">
                      {/* Evidence from PRD */}
                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          Evidence from Uploaded PRD ({finding.section})
                        </p>
                        <blockquote className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-3.5 text-xs font-mono text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                          “{finding.evidence}”
                        </blockquote>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="space-y-1">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            Explanation of Problem
                          </p>
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {finding.explanation}
                          </p>
                        </div>
                        <div className="space-y-1">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            Why This Matters
                          </p>
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {finding.whyItMatters}
                          </p>
                        </div>
                        <div className="space-y-1">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            Potential Impact
                          </p>
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {finding.impact}
                          </p>
                        </div>
                      </div>

                      <div className="border-t border-slate-200 dark:border-slate-800 pt-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                            Recommended Solution
                          </p>
                          <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                            {finding.recommendation}
                          </p>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                              Example of Improved Requirement
                            </p>
                            <button
                              type="button"
                              onClick={() => copyText(finding.id, finding.improvedRequirement)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                            >
                              {copiedId === finding.id ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-500" aria-hidden="true" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" aria-hidden="true" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>
                          <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
                            {finding.improvedRequirement}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* AI Recommendations Section */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              AI Actionable Recommendations
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Specific rewrites, stakeholder questions, and acceptance criteria derived from your PRD.
            </p>
          </div>
        </div>

        <div className="px-6 pt-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-1.5">
          {(
            [
              { key: 'improvements', label: `Improvements (${result.recommendations.length})` },
              { key: 'questions', label: `Owner Questions (${result.missingInformationQuestions.length})` },
              { key: 'rewrites', label: `Rewrites (${result.requirementsToRewrite.length})` },
              { key: 'acceptance', label: `Acceptance Criteria (${result.suggestedAcceptanceCriteria.length})` },
              { key: 'additional', label: `Additional Reqs (${result.recommendedAdditionalRequirements.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveRecTab(tab.key)}
              className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                activeRecTab === tab.key
                  ? 'border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="p-6">
          {activeRecTab === 'improvements' && (
            <ul className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
              {result.recommendations.length > 0 ? (
                result.recommendations.map((rec, i) => (
                  <li key={i} className="flex items-start gap-3">
                    <span className="font-mono text-xs text-indigo-600 dark:text-indigo-400 mt-1 tabular-nums">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="leading-relaxed">{rec}</span>
                  </li>
                ))
              ) : (
                <li className="text-xs text-slate-500">No additional improvements generated.</li>
              )}
            </ul>
          )}

          {activeRecTab === 'questions' && (
            <ul className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
              {result.missingInformationQuestions.length > 0 ? (
                result.missingInformationQuestions.map((q, i) => (
                  <li key={i} className="flex items-start gap-3">
                    <span className="font-mono text-xs text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
                      Q{i + 1}
                    </span>
                    <span className="leading-relaxed">{q}</span>
                  </li>
                ))
              ) : (
                <li className="text-xs text-slate-500">No missing information questions raised.</li>
              )}
            </ul>
          )}

          {activeRecTab === 'rewrites' && (
            <div className="space-y-4">
              {result.requirementsToRewrite.length > 0 ? (
                result.requirementsToRewrite.map((rw, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3"
                  >
                    <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">{rw.section}</p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 p-3">
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                          Original Wording
                        </p>
                        <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                          “{rw.originalText}”
                        </p>
                      </div>
                      <div className="rounded-lg bg-emerald-500/5 border border-emerald-500/25 p-3">
                        <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 mb-1">
                          Suggested Rewrite
                        </p>
                        <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
                          {rw.rewrittenText}
                        </p>
                      </div>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Why: {rw.reason}</p>
                  </div>
                ))
              ) : (
                <p className="text-xs text-slate-500">No specific requirement rewrites suggested.</p>
              )}
            </div>
          )}

          {activeRecTab === 'acceptance' && (
            <div className="space-y-4">
              {result.suggestedAcceptanceCriteria.length > 0 ? (
                result.suggestedAcceptanceCriteria.map((ac, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2"
                  >
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {ac.requirementRef}
                    </p>
                    <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                      {ac.criteria.map((c, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="text-emerald-500 mt-0.5">✓</span>
                          <span className="leading-relaxed">{c}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              ) : (
                <p className="text-xs text-slate-500">No additional acceptance criteria suggested.</p>
              )}
            </div>
          )}

          {activeRecTab === 'additional' && (
            <ul className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
              {result.recommendedAdditionalRequirements.length > 0 ? (
                result.recommendedAdditionalRequirements.map((req, i) => (
                  <li key={i} className="flex items-start gap-3">
                    <span className="font-mono text-xs text-indigo-600 dark:text-indigo-400 mt-1 tabular-nums">
                      +{String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="leading-relaxed">{req}</span>
                  </li>
                ))
              ) : (
                <li className="text-xs text-slate-500">No additional requirements suggested.</li>
              )}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
