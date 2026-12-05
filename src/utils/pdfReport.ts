import { jsPDF } from 'jspdf';
import type { IssueSeverity, PrdAnalysisResult } from '../../shared/types.ts';
import { formatFileSize } from './documentExtractor.ts';

const SEVERITY_COLORS: Record<IssueSeverity, [number, number, number]> = {
  Critical: [220, 38, 38],
  High: [234, 88, 12],
  Medium: [217, 119, 6],
  Low: [2, 132, 199],
};

function sanitizeReportFilename(originalName: string): string {
  const base = originalName.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return `prd-guardian-report-${base || 'document'}.pdf`;
}

export function generatePrdPdfReport(result: PrdAnalysisResult): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 16;
  const contentWidth = pageWidth - marginX * 2;
  const topLimit = 20;
  const bottomLimit = pageHeight - 18;
  let y = 18;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > bottomLimit) {
      doc.addPage();
      y = topLimit;
    }
  };

  const addSectionHeading = (title: string) => {
    ensureSpace(14);
    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(30, 41, 59);
    doc.text(title, marginX, y);
    y += 2;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 6;
  };

  const addParagraph = (
    text: string,
    opts?: {
      fontSize?: number;
      style?: 'normal' | 'bold' | 'italic';
      color?: [number, number, number];
      indent?: number;
      lineGap?: number;
    },
  ) => {
    const fontSize = opts?.fontSize ?? 9.5;
    const style = opts?.style ?? 'normal';
    const color = opts?.color ?? [51, 65, 85];
    const indent = opts?.indent ?? 0;
    const lineGap = opts?.lineGap ?? 4.6;

    doc.setFont('helvetica', style);
    doc.setFontSize(fontSize);
    doc.setTextColor(...color);

    const lines = doc.splitTextToSize(text, contentWidth - indent) as string[];
    for (const line of lines) {
      ensureSpace(lineGap + 1);
      doc.text(line, marginX + indent, y);
      y += lineGap;
    }
  };

  const addBulletList = (items: string[], emptyFallback = 'None identified.') => {
    if (items.length === 0) {
      addParagraph(emptyFallback, { style: 'italic', color: [100, 116, 139] });
      return;
    }
    for (const item of items) {
      ensureSpace(8);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(79, 70, 229);
      doc.text('•', marginX + 1, y);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(51, 65, 85);
      const lines = doc.splitTextToSize(item, contentWidth - 6) as string[];
      lines.forEach((line, idx) => {
        if (idx > 0) ensureSpace(5);
        doc.text(line, marginX + 5, y);
        y += 4.6;
      });
      y += 1.2;
    }
  };

  // --- Cover / Title Banner ---
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 40, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(255, 255, 255);
  doc.text('PRD GUARDIAN', marginX, 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(199, 210, 254);
  doc.text('Requirements Ambiguity, Completeness & Risk Audit Report', marginX, 23);

  const analyzedDate = new Date(result.analysisMeta.analyzedAt).toLocaleString();
  const engineLabel = result.analysisMeta.providerUsed
    ? `${result.analysisMeta.providerUsed.toUpperCase()} (${result.analysisMeta.modelUsed})`
    : result.analysisMeta.modelUsed;
  doc.setFontSize(8.5);
  doc.setTextColor(148, 163, 184);
  doc.text(`Analyzed: ${analyzedDate}  |  Document: ${result.analysisMeta.fileName}  |  Engine: ${engineLabel}`, marginX, 32);

  y = 48;

  // --- Metadata & Score Summary Grid ---
  const boxHeight = 32;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(marginX, y, contentWidth, boxHeight, 2, 2, 'FD');

  // Quality Score block
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('QUALITY SCORE', marginX + 6, y + 8);

  doc.setFontSize(22);
  const scoreColor: [number, number, number] =
    result.qualityScore >= 80 ? [22, 163, 74] : result.qualityScore >= 60 ? [217, 119, 6] : [220, 38, 38];
  doc.setTextColor(...scoreColor);
  doc.text(`${result.qualityScore}/100`, marginX + 6, y + 20);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `${result.analysisMeta.fileType} · ${formatFileSize(result.analysisMeta.fileSizeBytes)} · ${result.analysisMeta.wordCount.toLocaleString()} words`,
    marginX + 6,
    y + 27,
  );

  // Severity Counts
  const statsCols = [
    { label: 'TOTAL ISSUES', val: result.statistics.total, color: [15, 23, 42] as [number, number, number] },
    { label: 'CRITICAL', val: result.statistics.critical, color: SEVERITY_COLORS.Critical },
    { label: 'HIGH', val: result.statistics.high, color: SEVERITY_COLORS.High },
    { label: 'MEDIUM', val: result.statistics.medium, color: SEVERITY_COLORS.Medium },
    { label: 'LOW', val: result.statistics.low, color: SEVERITY_COLORS.Low },
  ];

  statsCols.forEach((col, i) => {
    const colX = marginX + 74 + i * 21;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(col.label, colX, y + 9);

    doc.setFontSize(15);
    doc.setTextColor(...col.color);
    doc.text(String(col.val), colX, y + 20);
  });

  y += boxHeight + 6;

  // --- 1. Document Summary & Overall Assessment ---
  addSectionHeading('1. Document Summary & Overall Assessment');
  addParagraph('Document Summary', { fontSize: 10, style: 'bold', color: [15, 23, 42] });
  addParagraph(result.documentSummary);
  y += 2;
  addParagraph('Overall Engineering Assessment', { fontSize: 10, style: 'bold', color: [15, 23, 42] });
  addParagraph(result.overallAssessment);

  if (result.analysisMeta.limitations) {
    y += 2;
    addParagraph(`Document Limitations Noted: ${result.analysisMeta.limitations}`, {
      fontSize: 9,
      style: 'italic',
      color: [180, 83, 9],
    });
  }

  // --- 2. Transparent Quality Rubric Breakdown ---
  addSectionHeading('2. Quality Score Rubric Breakdown');
  const dims = [
    result.rubricBreakdown.clarityAndUnambiguity,
    result.rubricBreakdown.functionalCompleteness,
    result.rubricBreakdown.nonFunctionalAndSecurity,
    result.rubricBreakdown.acceptanceCriteriaAndTestability,
    result.rubricBreakdown.consistencyAndEdgeCases,
  ];
  for (const dim of dims) {
    ensureSpace(12);
    addParagraph(`${dim.name}: ${dim.score}/${dim.maxScore} — ${dim.rationale}`, { fontSize: 9 });
  }
  y += 1;
  addParagraph(result.rubricBreakdown.formulaExplanation, {
    fontSize: 8.5,
    style: 'italic',
    color: [100, 116, 139],
  });

  // --- 3. Detailed Findings ---
  addSectionHeading(`3. Detailed Findings (${result.findings.length})`);
  if (result.findings.length === 0) {
    addParagraph('No critical ambiguities or gaps were detected in the uploaded PRD.');
  } else {
    for (const finding of result.findings) {
      ensureSpace(40);
      const sevColor = SEVERITY_COLORS[finding.severity];

      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(marginX, y, contentWidth, 12, 1.5, 1.5, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...sevColor);
      doc.text(`${finding.id}  ·  ${finding.severity.toUpperCase()}  ·  ${finding.category}`, marginX + 4, y + 5.2);

      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      const titleLines = doc.splitTextToSize(finding.title, contentWidth - 8) as string[];
      doc.text(titleLines[0], marginX + 4, y + 10);
      y += 15;

      addParagraph(`Relevant Section: ${finding.section}`, {
        fontSize: 8.8,
        style: 'bold',
        color: [71, 85, 105],
      });

      // Evidence Quote Block
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8.8);
      const evLines = doc.splitTextToSize(`Evidence: "${finding.evidence}"`, contentWidth - 8) as string[];
      const evHeight = evLines.length * 4.4 + 4;
      ensureSpace(evHeight + 4);
      doc.setFillColor(241, 245, 249);
      doc.rect(marginX + 2, y - 1, contentWidth - 4, evHeight, 'F');
      doc.setTextColor(51, 65, 85);
      evLines.forEach((line) => {
        doc.text(line, marginX + 5, y + 3);
        y += 4.4;
      });
      y += 4;

      addParagraph(`Explanation: ${finding.explanation}`, { fontSize: 9 });
      addParagraph(`Why It Matters: ${finding.whyItMatters}`, { fontSize: 9 });
      addParagraph(`Potential Impact: ${finding.impact}`, { fontSize: 9 });
      addParagraph(`Recommended Solution: ${finding.recommendation}`, {
        fontSize: 9,
        style: 'bold',
        color: [30, 64, 175],
      });
      addParagraph(`Improved Requirement Example: ${finding.improvedRequirement}`, {
        fontSize: 9,
        color: [21, 128, 61],
      });
      y += 4;
    }
  }

  // --- 4. Final Recommendations & Action Plan ---
  addSectionHeading('4. Recommendations & Action Plan');

  addParagraph('Most Important Problems', { fontSize: 10, style: 'bold', color: [15, 23, 42] });
  addBulletList(result.mostImportantProblems);
  y += 2;

  addParagraph('Recommended Next Steps', { fontSize: 10, style: 'bold', color: [15, 23, 42] });
  addBulletList(result.recommendedNextSteps);
  y += 2;

  addParagraph('Key Actionable Improvements', { fontSize: 10, style: 'bold', color: [15, 23, 42] });
  addBulletList(result.recommendations);
  y += 2;

  addParagraph('Missing Information — Questions for Product Owner', {
    fontSize: 10,
    style: 'bold',
    color: [15, 23, 42],
  });
  addBulletList(result.missingInformationQuestions);
  y += 2;

  if (result.requirementsToRewrite.length > 0) {
    addParagraph('Requirements Recommended for Rewriting', {
      fontSize: 10,
      style: 'bold',
      color: [15, 23, 42],
    });
    for (const rw of result.requirementsToRewrite) {
      ensureSpace(22);
      addParagraph(`[${rw.section}]`, { fontSize: 9, style: 'bold', color: [79, 70, 229] });
      addParagraph(`Original: "${rw.originalText}"`, { fontSize: 8.8, indent: 3, color: [100, 116, 139] });
      addParagraph(`Rewritten: "${rw.rewrittenText}"`, { fontSize: 8.8, indent: 3, color: [21, 128, 61] });
      addParagraph(`Reason: ${rw.reason}`, { fontSize: 8.5, indent: 3 });
      y += 2;
    }
  }

  if (result.suggestedAcceptanceCriteria.length > 0) {
    addParagraph('Suggested Acceptance Criteria', {
      fontSize: 10,
      style: 'bold',
      color: [15, 23, 42],
    });
    for (const ac of result.suggestedAcceptanceCriteria) {
      ensureSpace(14);
      addParagraph(ac.requirementRef, { fontSize: 9, style: 'bold', color: [15, 23, 42] });
      addBulletList(ac.criteria);
    }
  }

  if (result.recommendedAdditionalRequirements.length > 0) {
    addParagraph('Recommended Additional Requirements', {
      fontSize: 10,
      style: 'bold',
      color: [15, 23, 42],
    });
    addBulletList(result.recommendedAdditionalRequirements);
  }

  // --- Add Running Headers & Page Numbers Across All Pages ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    if (p > 1) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text(`PRD Guardian Audit — ${result.analysisMeta.fileName}`, marginX, 11);
      doc.setDrawColor(226, 232, 240);
      doc.line(marginX, 13.5, pageWidth - marginX, 13.5);
    }

    doc.setDrawColor(226, 232, 240);
    doc.line(marginX, pageHeight - 13, pageWidth - marginX, pageHeight - 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('Generated by PRD Guardian', marginX, pageHeight - 8);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - marginX, pageHeight - 8, { align: 'right' });
  }

  doc.save(sanitizeReportFilename(result.analysisMeta.fileName));
}
