import * as mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type SupportedFileType = 'PDF' | 'DOCX' | 'TXT';

export interface ExtractedDocument {
  fileName: string;
  fileSizeBytes: number;
  fileType: SupportedFileType;
  pageCount?: number;
  wordCount: number;
  charCount: number;
  text: string;
}

export class DocumentExtractionError extends Error {
  code: 'UNSUPPORTED_TYPE' | 'EMPTY_FILE' | 'FILE_TOO_LARGE' | 'SCANNED_PDF' | 'CORRUPTED_FILE' | 'EMPTY_CONTENT';

  constructor(code: DocumentExtractionError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

export function detectSupportedType(file: File): SupportedFileType | null {
  const name = file.name.toLowerCase();
  const mime = (file.type || '').toLowerCase();

  if (name.endsWith('.pdf') || mime === 'application/pdf') {
    return 'PDF';
  }
  if (
    name.endsWith('.docx') ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'DOCX';
  }
  if (name.endsWith('.txt') || mime === 'text/plain') {
    return 'TXT';
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(timeoutMessage)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function loadPdfDocumentWithFallback(bytes: Uint8Array): Promise<pdfjsLib.PDFDocumentProxy> {
  const primaryTask = pdfjsLib.getDocument({ data: bytes.slice() });
  try {
    return await withTimeout(primaryTask.promise, 6000, 'PDF_WORKER_TIMEOUT');
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/password/i.test(msg)) {
      throw err;
    }
    try {
      await primaryTask.destroy();
    } catch {
      // Ignore cleanup errors
    }

    // Fallback to in-process worker module if Web Worker fetch fails or stalls in iframe/proxy
    const workerModule = await import('pdfjs-dist/build/pdf.worker.min.mjs');
    (globalThis as Record<string, unknown>).pdfjsWorker = workerModule;
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'invalid://fallback';
    const fallbackTask = pdfjsLib.getDocument({ data: bytes.slice() });
    return await withTimeout(fallbackTask.promise, 12000, 'PDF parsing timed out.');
  }
}

async function extractPdfText(file: File): Promise<{ text: string; pageCount: number }> {
  let arrayBuffer: ArrayBuffer;
  try {
    arrayBuffer = await file.arrayBuffer();
  } catch {
    throw new DocumentExtractionError('CORRUPTED_FILE', 'Could not read the uploaded PDF file.');
  }

  let pdf: pdfjsLib.PDFDocumentProxy;
  try {
    pdf = await loadPdfDocumentWithFallback(new Uint8Array(arrayBuffer));
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/password/i.test(msg)) {
      throw new DocumentExtractionError(
        'CORRUPTED_FILE',
        'This PDF is password-protected. Please upload an unlocked PDF document.',
      );
    }
    throw new DocumentExtractionError(
      'CORRUPTED_FILE',
      'Unable to parse this PDF file. The file may be corrupted or invalid.',
    );
  }

  const pageCount = pdf.numPages;
  if (pageCount === 0) {
    throw new DocumentExtractionError('EMPTY_CONTENT', 'The PDF contains zero pages.');
  }

  const pageTexts: string[] = [];

  for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    let lastY: number | null = null;
    const lines: string[] = [];
    let currentLine = '';

    for (const item of content.items) {
      if (!('str' in item)) continue;
      const textItem = item as { str: string; transform?: number[]; hasEOL?: boolean };
      const y = Array.isArray(textItem.transform) ? Math.round(textItem.transform[5]) : null;

      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = textItem.str;
      } else {
        currentLine +=
          (currentLine && textItem.str && !currentLine.endsWith(' ') && !textItem.str.startsWith(' ') ? ' ' : '') +
          textItem.str;
      }

      if (textItem.hasEOL) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = '';
      }

      if (y !== null) lastY = y;
    }

    if (currentLine.trim()) {
      lines.push(currentLine.trim());
    }

    const pageBody = lines.join('\n').trim();
    if (pageBody) {
      pageTexts.push(`[Page ${pageNum}]\n${pageBody}`);
    }
  }

  const combined = pageTexts.join('\n\n').trim();
  const alphanumericCount = (combined.replace(/\[Page\s+\d+\]/g, '').match(/[A-Za-z0-9]/g) || []).length;

  if (alphanumericCount < 40) {
    throw new DocumentExtractionError(
      'SCANNED_PDF',
      'No extractable text layer was detected in this PDF. It appears to be a scanned or image-based PDF — OCR processing is required before PRD Guardian can analyze it.',
    );
  }

  return { text: combined, pageCount };
}

async function extractDocxText(file: File): Promise<string> {
  try {
    const arrayBuffer = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer });
    const text = (result.value || '').replace(/\r\n/g, '\n').trim();
    const alphanumericCount = (text.match(/[A-Za-z0-9]/g) || []).length;
    if (alphanumericCount < 40) {
      throw new DocumentExtractionError(
        'EMPTY_CONTENT',
        'The DOCX file contains no readable requirements text (minimum 40 characters required).',
      );
    }
    return text;
  } catch (err) {
    if (err instanceof DocumentExtractionError) throw err;
    throw new DocumentExtractionError(
      'CORRUPTED_FILE',
      'Unable to extract text from this DOCX file. Ensure it is a valid, uncorrupted .docx Word document (legacy .doc binary files are not supported).',
    );
  }
}

async function extractTxtText(file: File): Promise<string> {
  try {
    const raw = await file.text();
    if (raw.includes('\u0000')) {
      throw new DocumentExtractionError(
        'CORRUPTED_FILE',
        'The uploaded .txt file appears to contain binary or corrupted data.',
      );
    }
    const text = raw.replace(/\r\n/g, '\n').trim();
    const alphanumericCount = (text.match(/[A-Za-z0-9]/g) || []).length;
    if (alphanumericCount < 40) {
      throw new DocumentExtractionError(
        'EMPTY_CONTENT',
        'The text file is empty or contains too little readable text to analyze (minimum 40 characters required).',
      );
    }
    return text;
  } catch (err) {
    if (err instanceof DocumentExtractionError) throw err;
    throw new DocumentExtractionError('CORRUPTED_FILE', 'Failed to read the uploaded text file.');
  }
}

export async function extractDocumentFromFile(file: File): Promise<ExtractedDocument> {
  const fileType = detectSupportedType(file);
  if (!fileType) {
    throw new DocumentExtractionError(
      'UNSUPPORTED_TYPE',
      `Unsupported file format "${file.name}". Please upload a PDF (.pdf), Word (.docx), or plain text (.txt) document.`,
    );
  }

  if (file.size === 0) {
    throw new DocumentExtractionError('EMPTY_FILE', `The file "${file.name}" is empty (0 bytes).`);
  }

  if (file.size > MAX_FILE_BYTES) {
    throw new DocumentExtractionError(
      'FILE_TOO_LARGE',
      `The file "${file.name}" (${formatFileSize(file.size)}) exceeds the 20 MB upload limit.`,
    );
  }

  let text = '';
  let pageCount: number | undefined;

  if (fileType === 'PDF') {
    const pdfRes = await extractPdfText(file);
    text = pdfRes.text;
    pageCount = pdfRes.pageCount;
  } else if (fileType === 'DOCX') {
    text = await extractDocxText(file);
  } else {
    text = await extractTxtText(file);
  }

  const wordCount = text.split(/\s+/).filter(Boolean).length;

  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    fileType,
    pageCount,
    wordCount,
    charCount: text.length,
    text,
  };
}
