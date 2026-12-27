import { jsPDF } from 'jspdf';
import { ChatSource, GeneratedPdfSpec, GeneratedTestSpec } from '../types/nstse';
import { toPlainEnglish } from './plainEnglish';

const PAGE_WIDTH = 210; // A4 mm
const PAGE_HEIGHT = 297;
const MARGIN_X = 16;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const FOOTER_Y = PAGE_HEIGHT - 12;

/**
 * Normalizes Unicode math/punctuation symbols that built-in PDF Helvetica (WinAnsi)
 * cannot encode directly, so formulas and notes always render cleanly.
 */
function pdfSafeText(input: string): string {
  const plain = toPlainEnglish(input || '');
  return plain
    .replace(/[−–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/•/g, '-')
    .replace(/→|⇒/g, '->')
    .replace(/←/g, '<-')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/≠/g, '!=')
    .replace(/≈/g, '~')
    .replace(/∞/g, 'infinity')
    .replace(/√/g, 'sqrt')
    .replace(/π/g, 'pi')
    .replace(/θ/g, 'theta')
    .replace(/α/g, 'alpha')
    .replace(/β/g, 'beta')
    .replace(/γ/g, 'gamma')
    .replace(/Δ/g, 'Delta')
    .replace(/δ/g, 'delta')
    .replace(/λ/g, 'lambda')
    .replace(/μ/g, 'mu')
    .replace(/Ω/g, 'Ohm')
    .replace(/₀/g, '0')
    .replace(/₁/g, '1')
    .replace(/₂/g, '2')
    .replace(/₃/g, '3')
    .replace(/₄/g, '4')
    .replace(/₅/g, '5')
    .replace(/₆/g, '6')
    .replace(/₇/g, '7')
    .replace(/₈/g, '8')
    .replace(/₉/g, '9')
    .replace(/⁰/g, '^0')
    .replace(/⁴/g, '^4')
    .replace(/⁵/g, '^5')
    .replace(/⁶/g, '^6')
    .replace(/⁷/g, '^7')
    .replace(/⁸/g, '^8')
    .replace(/⁹/g, '^9')
    .replace(/⁺/g, '+')
    .replace(/⁻/g, '-')
    .replace(/★/g, '*')
    .replace(/◆/g, '<>')
    .replace(/·/g, ' - ')
    // Strip any remaining unsupported characters outside Latin-1 printable range
    .replace(/[^\x09\x0A\x20-\x7E\xA0-\xFF]/g, '');
}

function sanitizeFilename(name: string, fallback: string): string {
  const base = (name || fallback)
    .toLowerCase()
    .replace(/\.pdf$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${base || fallback}.pdf`;
}

function drawHeader(doc: jsPDF, title: string, subtitle?: string): number {
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, PAGE_WIDTH, 28, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  const titleLines = doc.splitTextToSize(pdfSafeText(title), CONTENT_WIDTH);
  doc.text(titleLines[0] || 'NSTSE Class 9 Study Sheet', MARGIN_X, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225); // slate-300
  const subText = subtitle
    ? pdfSafeText(subtitle)
    : `NSTSE Class 9 Prep  |  Generated ${new Date().toLocaleDateString()}`;
  const subLines = doc.splitTextToSize(subText, CONTENT_WIDTH);
  doc.text(subLines[0] || '', MARGIN_X, 21);

  doc.setTextColor(15, 23, 42);
  return 38;
}

function finalizeFooters(doc: jsPDF, label: string): void {
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(MARGIN_X, FOOTER_Y - 5, PAGE_WIDTH - MARGIN_X, FOOTER_Y - 5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfSafeText(label), MARGIN_X, FOOTER_Y);
    doc.text(`Page ${i} of ${totalPages}`, PAGE_WIDTH - MARGIN_X, FOOTER_Y, { align: 'right' });
  }
}

function ensureSpace(doc: jsPDF, y: number, needed: number): number {
  if (y + needed > FOOTER_Y - 10) {
    doc.addPage();
    return 18;
  }
  return y;
}

export function downloadStudyPdf(spec: GeneratedPdfSpec): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = drawHeader(doc, spec.title, spec.subtitle);

  for (const section of spec.sections) {
    y = ensureSpace(doc, y, 18);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(30, 64, 175); // blue-800
    const headingLines = doc.splitTextToSize(pdfSafeText(section.heading), CONTENT_WIDTH);
    doc.text(headingLines, MARGIN_X, y);
    y += headingLines.length * 5.2 + 1;

    doc.setDrawColor(219, 234, 254);
    doc.line(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y);
    y += 5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.8);
    doc.setTextColor(30, 41, 59);
    const bodyLines = doc.splitTextToSize(pdfSafeText(section.body), CONTENT_WIDTH);
    for (const line of bodyLines) {
      y = ensureSpace(doc, y, 6);
      doc.text(line, MARGIN_X, y);
      y += 4.8;
    }
    y += 5;
  }

  finalizeFooters(doc, 'NSTSE Class 9 Offline Prep  |  AI Study PDF');
  doc.save(sanitizeFilename(spec.filename || spec.title, 'nstse-study-notes'));
}

export function downloadTestPdf(spec: GeneratedTestSpec): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const totalMins = Math.max(5, Math.ceil((spec.questions.length * spec.secondsPerQuestion) / 60));
  const subtitle = `${spec.subject}${spec.chapter ? ` - ${spec.chapter}` : ''}  |  ${spec.questions.length} Questions  |  Suggested Time: ${totalMins} mins`;
  let y = drawHeader(doc, spec.title, subtitle);

  // Student info line
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(MARGIN_X, y - 4, CONTENT_WIDTH, 11, 2, 2, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text('Name: ________________________    Date: ______________    Score: ______ / ' + spec.questions.length, MARGIN_X + 4, y + 3);
  y += 14;

  const letters = ['A', 'B', 'C', 'D'];

  // Part 1: Questions
  for (let i = 0; i < spec.questions.length; i++) {
    const q = spec.questions[i];
    const promptLines = doc.splitTextToSize(
      `Q${i + 1}. ${pdfSafeText(q.prompt)}`,
      CONTENT_WIDTH
    );
    const estHeight = promptLines.length * 4.8 + 4 * 4.8 + 8;
    y = ensureSpace(doc, y, Math.min(estHeight, 55));

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.8);
    doc.setTextColor(15, 23, 42);
    doc.text(promptLines, MARGIN_X, y);
    y += promptLines.length * 4.8 + 1;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.3);
    doc.setTextColor(51, 65, 85);
    for (let optIdx = 0; optIdx < 4; optIdx++) {
      const optLines = doc.splitTextToSize(
        `(${letters[optIdx]}) ${pdfSafeText(q.options[optIdx] || '')}`,
        CONTENT_WIDTH - 6
      );
      y = ensureSpace(doc, y, optLines.length * 4.6 + 1);
      doc.text(optLines, MARGIN_X + 4, y);
      y += optLines.length * 4.6;
    }
    y += 4;
  }

  // Part 2: Answer Key & Explanations on new page
  doc.addPage();
  y = drawHeader(doc, `${spec.title} - Answer Key`, 'Solutions & Step-by-Step Explanations');

  for (let i = 0; i < spec.questions.length; i++) {
    const q = spec.questions[i];
    const ansLetter = letters[q.correctIndex] || 'A';
    const ansText = pdfSafeText(q.options[q.correctIndex] || '');
    const expLines = doc.splitTextToSize(pdfSafeText(q.explanation), CONTENT_WIDTH - 4);
    y = ensureSpace(doc, y, expLines.length * 4.5 + 12);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(21, 128, 61); // green-700
    doc.text(`Q${i + 1}: (${ansLetter}) ${ansText}`, MARGIN_X, y);
    y += 4.8;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    doc.text(expLines, MARGIN_X + 3, y);
    y += expLines.length * 4.5 + 3.5;
  }

  finalizeFooters(doc, 'NSTSE Class 9 Offline Prep  |  AI Test Paper & Answer Key');
  doc.save(sanitizeFilename(spec.title, 'nstse-practice-test'));
}

export function downloadAnswerAsPdf(title: string, content: string, sources?: ChatSource[]): void {
  const sections = [
    {
      heading: 'Detailed Explanation',
      body: content,
    },
  ];
  if (sources && sources.length > 0) {
    sections.push({
      heading: 'Web Sources Referenced',
      body: sources.map((s, idx) => `${idx + 1}. ${s.title ? `${s.title} - ` : ''}${s.url}`).join('\n'),
    });
  }
  downloadStudyPdf({
    id: `export-${Date.now()}`,
    title: title || 'NSTSE AI Study Explanation',
    subtitle: `NSTSE Class 9 Prep  |  Saved ${new Date().toLocaleDateString()}`,
    filename: title || 'nstse-explanation',
    sections,
  });
}
