import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  A4,
  PRESETS,
  anchors,
  escapePdfText,
  labelsPerSheet,
  renderLabelPDF,
  renderLabelSVG,
  renderLabelSheetPDF,
  resolvePreset,
  wrap,
} from '../src/index.js';

// `qrcode` is a peer dependency. The pure geometry tests run regardless; the
// rendering tests skip with a clear message instead of erroring when it is absent.
let qrInstalled = true;
try {
  await import('qrcode');
} catch {
  qrInstalled = false;
}
const qrSkip = qrInstalled ? false : 'needs the peer dependency: npm i qrcode';

const label = {
  url: 'https://shop.example/p/abc123',
  brand: 'Acme',
  title: 'Recycled teak side table with a mahogany inlay',
  code: 'SKU-001',
  serial: 'pub_9f3a1',
  note: 'Batch 42',
};

/** Parse the xref table and confirm every offset really points at its object. */
function checkPdf(buffer) {
  const text = buffer.toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4\n'), 'missing header');
  assert.ok(text.endsWith('%%EOF\n'), 'missing EOF');

  const startxref = Number(text.match(/startxref\n(\d+)\n/)[1]);
  assert.equal(text.slice(startxref, startxref + 4), 'xref', 'startxref does not point at the xref table');

  const table = text.slice(startxref);
  const [, count, first] = table.match(/xref\n0 (\d+)\n0000000000 65535 f \n([\s\S]*?)trailer/);
  const entries = first.trim().split('\n');
  assert.equal(entries.length, Number(count) - 1, 'xref entry count mismatch');

  entries.forEach((entry, index) => {
    const offset = Number(entry.slice(0, 10));
    const id = index + 1;
    assert.equal(text.slice(offset, offset + `${id} 0 obj`.length), `${id} 0 obj`, `object ${id} offset is wrong`);
  });

  // Every declared stream length must match the bytes actually written.
  let streams = 0;
  for (const stream of text.matchAll(/<< \/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/g)) {
    assert.equal(Buffer.byteLength(stream[2], 'latin1'), Number(stream[1]), 'stream /Length mismatch');
    streams += 1;
  }
  assert.ok(streams > 0, 'no content streams found');
  return text;
}

describe('wrap', () => {
  it('breaks on words and respects the line count', () => {
    assert.deepEqual(wrap('one two three', 9, 2), ['one two', 'three']);
  });

  it('adds an ellipsis when the text overflows', () => {
    const lines = wrap('aaaaaaaaaaaaaaaaaaaaaaaaaaaa bbbbbbbb', 10, 2);
    assert.equal(lines.length, 2);
    assert.ok(lines[1].endsWith('…'));
  });

  it('collapses whitespace and handles empty input', () => {
    assert.deepEqual(wrap('  a   b  ', 10, 2), ['a b']);
    assert.deepEqual(wrap('', 10, 2), []);
    assert.deepEqual(wrap(null, 10, 2), []);
  });
});

describe('presets', () => {
  it('resolves names and overrides', () => {
    assert.equal(resolvePreset('50x30').widthMm, 50);
    assert.equal(resolvePreset('63x38').heightMm, 38.1);
    assert.equal(resolvePreset({ widthMm: 40 }).widthMm, 40);
    assert.equal(resolvePreset({ widthMm: 40 }).heightMm, 30, 'unspecified keys fall back to the default preset');
  });

  it('rejects an unknown name', () => {
    assert.throws(() => resolvePreset('nope'), /Unknown preset/);
  });

  it('counts labels per A4 sheet', () => {
    assert.equal(labelsPerSheet('50x30'), 24);
    assert.equal(labelsPerSheet('63x38'), 14);
    assert.equal(PRESETS['50x30'].columns * PRESETS['50x30'].rows, 24);
  });

  it('scales text anchors with the label', () => {
    const small = anchors('50x30');
    const large = anchors('63x38');
    assert.ok(large.textX > small.textX);
    assert.ok(large.title > small.title);
  });
});

describe('escapePdfText', () => {
  it('escapes delimiters and drops non-latin1', () => {
    assert.equal(escapePdfText('a(b)c\\d'), 'a\\(b\\)c\\\\d');
    assert.equal(escapePdfText('café ✓'), 'caf? ?');
    assert.equal(escapePdfText(''), '');
  });
});

describe('renderLabelSVG', { skip: qrSkip }, () => {
  const svg = renderLabelSVG(label);

  it('sizes the label in millimetres, not pixels', () => {
    assert.match(svg, /width="50mm"/);
    assert.match(svg, /height="30mm"/);
    assert.match(svg, /viewBox="0 0 50 30"/);
  });

  it('draws vector modules at error correction Q', () => {
    assert.match(svg, /data-qr-error-correction="Q"/);
    assert.ok((svg.match(/<rect /g) ?? []).length > 20, 'expected a QR grid');
  });

  it('escapes text content', () => {
    const risky = renderLabelSVG({ url: 'https://a.dev', title: 'Milk & <honey>' });
    assert.match(risky, /Milk &amp; &lt;honey&gt;/);
    assert.doesNotMatch(risky, /<honey>/);
  });

  it('omits optional lines when absent', () => {
    const bare = renderLabelSVG({ url: 'https://a.dev' });
    assert.doesNotMatch(bare, /SKU/);
    assert.ok(bare.includes('<svg'));
  });

  it('requires a url', () => {
    assert.throws(() => renderLabelSVG({}), /url is required/);
  });

  it('honours a custom preset', () => {
    const big = renderLabelSVG(label, '63x38');
    assert.match(big, /width="63.5mm"/);
  });
});

describe('renderLabelSheetPDF', { skip: qrSkip }, () => {
  it('writes a structurally valid one-page PDF', () => {
    const text = checkPdf(renderLabelPDF(label));
    assert.match(text, /\/Count 1/);
    assert.match(text, /MediaBox \[0 0 595\.28 841\.89\]/);
  });

  it('fits 24 labels on one sheet and spills the 25th to a second page', () => {
    const many = Array.from({ length: 25 }, (_, index) => ({ ...label, url: `https://a.dev/${index}` }));
    const text = checkPdf(renderLabelSheetPDF(many));
    assert.match(text, /\/Count 2/);
    assert.match(text, /\/Kids \[6 0 R 8 0 R\]/);
  });

  it('grows to exactly the pages needed', () => {
    for (const count of [1, 24, 25, 48, 49]) {
      const labels = Array.from({ length: count }, (_, index) => ({ url: `https://a.dev/${index}` }));
      const text = checkPdf(renderLabelSheetPDF(labels));
      assert.match(text, new RegExp(`/Count ${Math.ceil(count / 24)}`));
    }
  });

  it('places the first label inside the page box', () => {
    const labels = [{ url: 'https://a.dev' }];
    const text = renderLabelSheetPDF(labels).toString('latin1');
    const match = text.match(/q 1 1 1 rg ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re f Q/);
    const [x, y, w, h] = match.slice(1).map(Number);
    assert.ok(x > 0 && x + w < A4.widthPt, 'label is off the left/right edge');
    assert.ok(y > 0 && y + h < A4.heightPt, 'label is off the top/bottom edge');
  });

  it('rejects an empty sheet and a label without a url', () => {
    assert.throws(() => renderLabelSheetPDF([]), /at least one label/);
    assert.throws(() => renderLabelSheetPDF([{ title: 'x' }]), /Label 0 has no url/);
  });
});
