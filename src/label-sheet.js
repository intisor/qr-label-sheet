/**
 * A4 label sheets as PDF, without a rendering dependency.
 *
 * A single SVG label is right for one sticker and wrong for a print run: browsers add
 * margins, headers and a scale-to-fit step. This writes the PDF itself — vector QR
 * modules and Helvetica text — so the sheet reaches the printer at true size.
 */

import {
  A4,
  MM_PER_PT,
  anchors,
  escapePdfText,
  requireQrCode,
  resolvePreset,
  wrap,
} from './label.js';
import { assemblePdf } from './pdf.js';

/** Points per millimetre. */
const MM = 1 / MM_PER_PT;

export function labelsPerSheet(preset = '50x30') {
  const p = resolvePreset(preset);
  return p.columns * p.rows;
}

function fmt(value) {
  return value.toFixed(2);
}

/**
 * One label's drawing operators, from the bottom-left corner of its box.
 * QR modules are emitted as squares; text uses the three base-14 fonts.
 */
function labelOperators(label, x, y, p) {
  const a = anchors(p);
  const width = p.widthMm * MM;
  const height = p.heightMm * MM;

  const qr = requireQrCode().create(label.url, { errorCorrectionLevel: 'Q' });
  const size = qr.modules.size;
  const qrSide = p.qrMm * MM;
  const unit = qrSide / size;

  const ops = [];
  // White box first: pre-printed or tinted stock still has to scan.
  ops.push(`q 1 1 1 rg ${fmt(x)} ${fmt(y)} ${fmt(width - p.gapPt)} ${fmt(height - p.gapPt)} re f Q`);

  const qrX = x + p.marginMm * MM;
  const qrY = y + (p.heightMm - (p.heightMm - p.qrMm) / 2 - p.qrMm) * MM;

  ops.push('q 0 0 0 rg');
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      if (!qr.modules.get(row, column)) continue;
      // PDF grows upwards; QR row 0 is the top.
      ops.push(
        `${fmt(qrX + column * unit)} ${fmt(qrY + (size - 1 - row) * unit)} ${fmt(unit + 0.02)} ${fmt(unit + 0.02)} re f`,
      );
    }
  }
  ops.push('Q');

  const text = (xMm, yFromTopMm, value, sizePt, font = 'F1', grey = false) => {
    if (!value) return;
    const colour = grey ? '0.35 0.4 0.37 rg' : '0 0 0 rg';
    ops.push(
      `${colour} BT /${font} ${fmt(sizePt)} Tf 1 0 0 1 ${fmt(x + xMm * MM)} ${fmt(y + height - yFromTopMm * MM)} Tm (${escapePdfText(value)}) Tj ET`,
    );
  };

  if (label.brand) text(a.textX, a.brand, label.brand, 9.5 * a.fontScale, 'F2');

  const titleLines = wrap(label.title ?? '', p.titleChars, 2);
  titleLines.forEach((line, index) => text(a.textX, a.title + index * a.lineGap, line, 7.2 * a.fontScale));

  if (label.code) text(a.textX, a.code, label.code, 6.5 * a.fontScale, 'F3');
  if (label.serial) text(a.textX, a.serial, label.serial, 6 * a.fontScale, 'F3', true);
  if (label.note) text(a.textX, a.note, label.note, 5 * a.fontScale, 'F1', true);

  return ops.join('\n');
}

/**
 * Render any number of labels as A4 sheets.
 *
 * @param {import('./label.js').Label[]} labels
 * @param {string|object} [preset]
 * @param {{ marginTopPt?: number, marginLeftPt?: number }} [options]
 * @returns {Buffer}
 */
export function renderLabelSheetPDF(labels, preset = '50x30', options = {}) {
  if (!Array.isArray(labels) || labels.length === 0) {
    throw new Error('A label sheet needs at least one label');
  }
  for (const [index, label] of labels.entries()) {
    if (!label?.url) throw new Error(`Label ${index} has no url`);
  }

  const p = resolvePreset(preset);
  const labelWidth = p.widthMm * MM;
  const labelHeight = p.heightMm * MM;

  const marginX = options.marginLeftPt ?? (A4.widthPt - p.columns * labelWidth) / 2;
  const marginY = options.marginTopPt ?? (A4.heightPt - p.rows * labelHeight) / 2;

  const pages = [];
  const perSheet = p.columns * p.rows;

  for (let start = 0; start < labels.length; start += perSheet) {
    const ops = [];
    labels.slice(start, start + perSheet).forEach((label, index) => {
      const column = index % p.columns;
      const row = Math.floor(index / p.columns);
      const x = marginX + column * labelWidth;
      const y = A4.heightPt - marginY - (row + 1) * labelHeight;
      ops.push(labelOperators(label, x, y, p));
    });
    pages.push({ widthPt: A4.widthPt, heightPt: A4.heightPt, content: ops.join('\n') });
  }

  return assemblePdf(pages);
}

/** One label on its own A4 page. */
export function renderLabelPDF(label, preset = '50x30') {
  return renderLabelSheetPDF([label], preset);
}
