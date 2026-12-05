import type { PrdAnalysisResult, SavedAnalysisRecord } from '../../shared/types.ts';

const STORAGE_KEY = 'prd_guardian_reports_v1';
const MAX_SAVED_REPORTS = 25;

export function loadSavedReports(): SavedAnalysisRecord[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedAnalysisRecord =>
        Boolean(item && typeof item.id === 'string' && item.result && item.result.analysisMeta),
    );
  } catch {
    return [];
  }
}

export function saveAnalysisReport(result: PrdAnalysisResult): SavedAnalysisRecord {
  const id = `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const record: SavedAnalysisRecord = { id, result };
  const existing = loadSavedReports();
  const next = [record, ...existing].slice(0, MAX_SAVED_REPORTS);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota overflow without breaking active view
  }
  return record;
}

export function deleteSavedReport(id: string): SavedAnalysisRecord[] {
  const next = loadSavedReports().filter((r) => r.id !== id);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}

export function clearAllSavedReports(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}
