import { Cpu, FileCheck2, ShieldAlert, Upload } from 'lucide-react';
import { ISSUE_CATEGORIES } from '../../shared/types.ts';

interface AboutPageProps {
  onNavigateAnalyze: () => void;
}

const PIPELINE_STEPS = [
  {
    step: '01. Client-Side Document Extraction',
    detail:
      'PDF files are parsed page-by-page using PDF.js with Y-coordinate line reconstruction and scanned-PDF detection. DOCX documents are extracted via Mammoth, and TXT files are validated for encoding integrity.',
  },
  {
    step: '02. Structural Outline & Context Chunking',
    detail:
      'Headings and requirement sections are indexed before sending text to the backend. Very large PRDs (> 100k characters) are split along section boundaries with an executive outline attached to preserve cross-section relationships.',
  },
  {
    step: '03. Server-Side Gemini Requirements Reasoning',
    detail:
      'A dedicated senior BA, Requirements Engineer, and QA Analyst system prompt evaluates every requirement individually and cross-checks sections for contradictions, missing acceptance criteria, security gaps, and edge cases.',
  },
  {
    step: '04. Schema Validation & Transparent Rubric Scoring',
    detail:
      'Structured JSON output is validated and deduplicated on the server. Quality scores combine 5 explicit 20-point rubric dimensions with deterministic severity risk deductions.',
  },
  {
    step: '05. Findings Explorer & PDF Audit Export',
    detail:
      'Review evidence-quoted issues, copy improved requirement rewrites, and download a formatted multi-page PDF report for sprint planning or academic submission.',
  },
];

export function AboutPage({ onNavigateAnalyze }: AboutPageProps) {
  return (
    <div className="max-w-4xl space-y-8">
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
          About PRD Guardian
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          PRD Guardian is an AI requirements engineering agent built to help software engineers, product managers,
          business analysts, QA teams, and computer science students catch specification flaws before development
          begins.
        </p>
      </div>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-2">
          <FileCheck2 className="h-5 w-5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Evidence-Grounded</h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Every finding cites verbatim quotations from your uploaded document or explicitly states when a
            specification is missing.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-2">
          <Cpu className="h-5 w-5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Server-Side AI Security</h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            All Gemini API calls execute exclusively on the Node.js server using environment variables—never in
            browser JavaScript.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-2">
          <ShieldAlert className="h-5 w-5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Honest Limitations</h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Scanned image-only PDFs are detected and flagged as requiring OCR rather than producing fabricated
            analysis.
          </p>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">How the Analysis Pipeline Works</h2>
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {PIPELINE_STEPS.map((item) => (
            <div key={item.step} className="py-3.5 first:pt-0 last:pb-0 space-y-1">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{item.step}</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{item.detail}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
          13 Requirements Classification Categories
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          {ISSUE_CATEGORIES.join(' · ')}
        </p>
      </section>

      <div>
        <button
          type="button"
          onClick={onNavigateAnalyze}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white px-5 py-2.5 text-sm font-medium transition-colors cursor-pointer"
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          <span>Start Analyzing a PRD</span>
        </button>
      </div>
    </div>
  );
}
