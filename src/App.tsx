import {
  FileBarChart2,
  FileSearch,
  FolderArchive,
  Info,
  LayoutDashboard,
  Menu,
  Moon,
  ShieldCheck,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PrdAnalysisResult, SavedAnalysisRecord } from '../shared/types.ts';
import { AboutPage } from './components/AboutPage.tsx';
import { AnalyzePage } from './components/AnalyzePage.tsx';
import { DashboardPage } from './components/DashboardPage.tsx';
import { ReportsPage } from './components/ReportsPage.tsx';
import { ResultsPage } from './components/ResultsPage.tsx';
import { generatePrdPdfReport } from './utils/pdfReport.ts';
import {
  clearAllSavedReports,
  deleteSavedReport,
  loadSavedReports,
  saveAnalysisReport,
} from './utils/storage.ts';

type PageKey = 'dashboard' | 'analyze' | 'results' | 'reports' | 'about';

const NAV_ITEMS: { key: PageKey; label: string; icon: typeof LayoutDashboard }[] = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'analyze', label: 'Analyze PRD', icon: FileSearch },
  { key: 'results', label: 'Analysis Results', icon: FileBarChart2 },
  { key: 'reports', label: 'Reports', icon: FolderArchive },
  { key: 'about', label: 'About', icon: Info },
];

export default function App() {
  const [activePage, setActivePage] = useState<PageKey>('dashboard');
  const [isDark, setIsDark] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [reports, setReports] = useState<SavedAnalysisRecord[]>(() => loadSavedReports());
  const [activeResult, setActiveResult] = useState<PrdAnalysisResult | null>(() => {
    const initial = loadSavedReports();
    return initial.length > 0 ? initial[0].result : null;
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  const navigate = (page: PageKey) => {
    setActivePage(page);
    setMobileNavOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAnalysisComplete = (result: PrdAnalysisResult) => {
    saveAnalysisReport(result);
    setReports(loadSavedReports());
    setActiveResult(result);
    navigate('results');
  };

  const handleOpenReport = (result: PrdAnalysisResult) => {
    setActiveResult(result);
    navigate('results');
  };

  const handleDeleteReport = (id: string) => {
    const updated = deleteSavedReport(id);
    setReports(updated);
    if (activeResult && !updated.some((r) => r.result.analysisMeta.analyzedAt === activeResult.analysisMeta.analyzedAt)) {
      setActiveResult(updated.length > 0 ? updated[0].result : null);
    }
  };

  const handleClearAll = () => {
    clearAllSavedReports();
    setReports([]);
    setActiveResult(null);
  };

  const currentPageLabel = NAV_ITEMS.find((item) => item.key === activePage)?.label ?? 'Dashboard';

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F141F]">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-200 dark:border-slate-800">
          <div className="h-8 w-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          </div>
          <span className="font-display text-base font-semibold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap">
            PRD Guardian
          </span>
        </div>

        <nav aria-label="Primary Sidebar" className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => navigate(item.key)}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-indigo-600/10 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                {item.key === 'results' && activeResult && (
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {activeResult.statistics.total}
                  </span>
                )}
                {item.key === 'reports' && reports.length > 0 && (
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {reports.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setIsDark((d) => !d)}
            className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              {isDark ? <Moon className="h-4 w-4" aria-hidden="true" /> : <Sun className="h-4 w-4" aria-hidden="true" />}
              <span>{isDark ? 'Dark Theme' : 'Light Theme'}</span>
            </span>
            <span className="text-[11px] text-slate-400">Switch</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-64 max-w-[80vw] bg-white dark:bg-[#0F141F] border-r border-slate-200 dark:border-slate-800 flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="h-7 w-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                </div>
                <span className="font-display text-sm font-semibold text-slate-900 dark:text-slate-50">
                  PRD Guardian
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <nav className="flex-1 px-3 py-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activePage === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => navigate(item.key)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                      active
                        ? 'bg-indigo-600/10 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="p-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsDark((d) => !d)}
                className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
              >
                <span className="flex items-center gap-2">
                  {isDark ? <Moon className="h-4 w-4" aria-hidden="true" /> : <Sun className="h-4 w-4" aria-hidden="true" />}
                  <span>{isDark ? 'Dark Theme' : 'Light Theme'}</span>
                </span>
                <span className="text-[11px] text-slate-400">Switch</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-14 sm:h-16 px-4 sm:px-8 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-[#0B0F17]/90 backdrop-blur-sm flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-1 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <div className="flex items-center gap-2 text-xs sm:text-sm text-slate-500 dark:text-slate-400 min-w-0">
              <span className="hidden sm:inline whitespace-nowrap">PRD Guardian</span>
              <span className="hidden sm:inline text-slate-400" aria-hidden="true">
                /
              </span>
              <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                {currentPageLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activePage === 'results' && activeResult ? (
              <button
                type="button"
                onClick={() => generatePrdPdfReport(activeResult)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Export PDF</span>
              </button>
            ) : (
              activePage !== 'analyze' && (
                <button
                  type="button"
                  onClick={() => navigate('analyze')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Analyze PRD</span>
                </button>
              )
            )}
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 px-4 sm:px-8 py-6 sm:py-8 max-w-7xl w-full mx-auto">
          {activePage === 'dashboard' && (
            <DashboardPage
              reports={reports}
              onNavigateAnalyze={() => navigate('analyze')}
              onOpenReport={handleOpenReport}
              onDeleteReport={handleDeleteReport}
              onNavigateAbout={() => navigate('about')}
            />
          )}

          {activePage === 'analyze' && (
            <AnalyzePage onAnalysisComplete={handleAnalysisComplete} />
          )}

          {activePage === 'results' && (
            <ResultsPage
              result={activeResult}
              onNavigateAnalyze={() => navigate('analyze')}
              onNavigateReports={() => navigate('reports')}
            />
          )}

          {activePage === 'reports' && (
            <ReportsPage
              reports={reports}
              onOpenReport={handleOpenReport}
              onDeleteReport={handleDeleteReport}
              onClearAll={handleClearAll}
              onNavigateAnalyze={() => navigate('analyze')}
            />
          )}

          {activePage === 'about' && (
            <AboutPage onNavigateAnalyze={() => navigate('analyze')} />
          )}
        </main>
      </div>
    </div>
  );
}
