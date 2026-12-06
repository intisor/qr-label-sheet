/**
 * qr-label-sheet — print-exact QR labels as SVG or as a hand-written PDF.
 *
 * No canvas, no headless browser, no raster step: the QR is drawn as vector modules
 * and the text is Helvetica, so what the printer gets is exactly 50 × 30 mm.
 */

/** Your label geometry. Everything is millimetres; the PDF converts. */
export const PRESETS = {
  /** 50 × 30 mm retail label, 3 across × 8 down on A4. */
  '50x30': {
    widthMm: 50,
    heightMm: 30,
    qrMm: 22,
    marginMm: 3,
    columns: 3,
    rows: 8,
    gapPt: 4,
    titleChars: 23,
  },
  /** 63.5 × 38.1 mm (2.5 × 1.5 in) address label, 2 across × 7 down on A4. */
  '63x38': {
    widthMm: 63.5,
    heightMm: 38.1,
    qrMm: 28,
    marginMm: 3.5,
    columns: 2,
    rows: 7,
    gapPt: 5,
    titleChars: 30,
  },
};

export const A4 = { widthPt: 595.28, heightPt: 841.89 };

export const MM_PER_PT = 25.4 / 72;

/**
 * @typedef {object} Label
 * @property {string} url     payload the QR encodes (usually a deep link)
 * @property {string} [brand] small bold line at the top
 * @property {string} [title] one or two wrapped lines
 * @property {string} [code]  monospace line, e.g. a SKU
 * @property {string} [serial] monospace grey line, e.g. a public id
 * @property {string} [note]  small grey line, e.g. "Batch 42"
 */

/** Resolve a preset name or object into concrete geometry. */
export function resolvePreset(preset) {
  const base = typeof preset === 'string' ? PRESETS[preset] : preset;
  if (!base) throw new Error(`Unknown preset: ${preset}`);
  return { ...PRESETS['50x30'], ...base };
}

/**
 * Vertical anchors as a fraction of label height, taken from the original 50 × 30 layout
 * so a smaller or larger label keeps the same optical rhythm.
 */
export function anchors(preset) {
  const p = resolvePreset(preset);
  const scale = p.heightMm / 30;
  return {
    brand: 7 * scale,
    title: 12.4 * scale,
    code: 20.5 * scale,
    serial: 24 * scale,
    note: 27 * scale,
    lineGap: 3 * scale,
    textX: p.marginMm + p.qrMm + 3,
    fontScale: scale,
  };
}

const XML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeXml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => XML_ESCAPES[character] ?? character);
}

function collapse(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

/** Greedy word wrap with an ellipsis when the text does not fit. */
export function wrap(value, width, lines) {
  const words = collapse(value).split(' ').filter(Boolean);
  const out = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= width) {
      current = candidate;
      continue;
    }
    if (current) {
      out.push(current);
      if (out.length === lines) break;
      current = '';
    }
    current = word.length > width ? `${word.slice(0, width - 1)}…` : word;
  }

  if (current && out.length < lines) out.push(current);

  if (out.length === lines && words.join(' ').length > out.join(' ').length) {
    const last = out[lines - 1] ?? '';
    out[lines - 1] = last.endsWith('…') ? last : `${last.slice(0, Math.max(0, width - 1))}…`;
  }

  return out;
}

function qrGeometry(payload, qrMm) {
  const qr = requireQrCode().create(payload, { errorCorrectionLevel: 'Q' });
  const modules = qr.modules.size;
  return { modules, unit: qrMm / modules, get: (row, column) => qr.modules.get(row, column) };
}

let cachedQrCode = null;
let nodeRequire = null;

try {
  // Node only. Browsers and bundlers fall through to `setQrCode`.
  const { createRequire } = await import('node:module');
  nodeRequire = createRequire(import.meta.url);
} catch {
  nodeRequire = null;
}

/**
 * Resolve the single dependency on first use, so importing this module costs nothing.
 * Throws a message that names the install command instead of a bare MODULE_NOT_FOUND.
 */
export function requireQrCode() {
  if (cachedQrCode) return cachedQrCode;
  if (!nodeRequire) {
    throw new Error('qr-label-sheet needs a QR implementation: pass one to setQrCode(qrcode) or run in Node with the qrcode package installed');
  }
  try {
    cachedQrCode = nodeRequire('qrcode');
  } catch {
    throw new Error('qr-label-sheet needs the "qrcode" package: npm i qrcode');
  }
  return cachedQrCode;
}

/** Inject a qrcode-compatible implementation (bundlers, workers, tests). */
export function setQrCode(implementation) {
  cachedQrCode = implementation;
}

function svgText(x, y, value, { size, weight, fill, family }) {
  const attrs = [
    `x="${x}"`,
    `y="${y}"`,
    `font-family="${family ?? 'Helvetica, Arial, sans-serif'}"`,
    `font-size="${size}"`,
    weight ? `font-weight="${weight}"` : '',
    `fill="${fill ?? '#1f2421'}"`,
  ]
    .filter(Boolean)
    .join(' ');
  return `<text ${attrs}>${escapeXml(value)}</text>`;
}

/**
 * One label as an SVG string, sized in millimetres so it prints at true size.
 *
 * @param {Label} label
 * @param {string|object} [preset]
 * @returns {string}
 */
export function renderLabelSVG(label, preset = '50x30') {
  if (!label?.url) throw new Error('renderLabelSVG: label.url is required');

  const p = resolvePreset(preset);
  const a = anchors(p);
  const qr = qrGeometry(label.url, p.qrMm);

  let grid = '';
  for (let row = 0; row < qr.modules; row += 1) {
    for (let column = 0; column < qr.modules; column += 1) {
      if (!qr.get(row, column)) continue;
      grid += `<rect x="${(column * qr.unit).toFixed(3)}" y="${(row * qr.unit).toFixed(3)}" width="${qr.unit.toFixed(3)}" height="${qr.unit.toFixed(3)}"/>`;
    }
  }

  const titleLines = wrap(label.title ?? '', p.titleChars, 2);
  const body = titleLines
    .map((line, index) => svgText(a.textX, a.title + index * a.lineGap, line, { size: 2.6 * a.fontScale }))
    .join('\n');

  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${p.widthMm}mm" height="${p.heightMm}mm" viewBox="0 0 ${p.widthMm} ${p.heightMm}" role="img" aria-label="Label ${escapeXml(label.code ?? label.url)}">`,
    `<title>${escapeXml(collapse(label.title ?? label.url))}</title>`,
    `<rect width="${p.widthMm}" height="${p.heightMm}" fill="#ffffff"/>`,
    `<svg x="${p.marginMm}" y="${(p.heightMm - p.qrMm) / 2}" width="${p.qrMm}mm" height="${p.qrMm}mm" viewBox="0 0 ${p.qrMm} ${p.qrMm}" data-qr-error-correction="Q" shape-rendering="crispEdges">`,
    `<rect width="${p.qrMm}" height="${p.qrMm}" fill="#ffffff"/>`,
    `<g fill="#111111">${grid}</g>`,
    '</svg>',
    label.brand ? svgText(a.textX, a.brand, label.brand, { size: 3.4 * a.fontScale, weight: 700 }) : '',
    body,
    label.code ? svgText(a.textX, a.code, label.code, { size: 2.3 * a.fontScale, fill: '#46564c', family: 'ui-monospace, Menlo, monospace' }) : '',
    label.serial ? svgText(a.textX, a.serial, label.serial, { size: 2.1 * a.fontScale, fill: '#6b7a70', family: 'ui-monospace, Menlo, monospace' }) : '',
    label.note ? svgText(a.textX, a.note, label.note, { size: 1.8 * a.fontScale, fill: '#6b7a70' }) : '',
    '</svg>',
  ];

  return parts.filter(Boolean).join('\n');
}

/** Escape a string for a PDF literal string. WinAnsi covers Latin-1; the rest degrades. */
export function escapePdfText(value) {
  return String(value ?? '')
    .replace(/[^\x20-\x7E]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}
