# qr-label-sheet

<p>
  <a href="https://github.com/intisor/qr-label-sheet/actions/workflows/test.yml"><img alt="tests" src="https://github.com/intisor/qr-label-sheet/actions/workflows/test.yml/badge.svg"></a>
  <img alt="platform" src="https://img.shields.io/badge/JavaScript-ESM-f7df1e?style=flat-square&labelColor=111">
  <img alt="dependencies" src="https://img.shields.io/badge/peer_dependency-1-blue?style=flat-square">
  <img alt="tests" src="https://img.shields.io/badge/tests-19_passing-2ea44f?style=flat-square">
  <img alt="license" src="https://img.shields.io/badge/license-MIT-blue?style=flat-square">
</p>

**Print-exact QR labels.** One sticker as millimetre-true SVG, or a whole A4 sheet as a PDF
written byte by byte. No canvas, no headless browser, no raster step.

> Agents and editors: [`llms.txt`](llms.txt) is the machine-readable spec — label shape,
> geometry contract, and the four PDF invariants a reader will reject the file for.

```bash
npm i qr-label-sheet qrcode
```

```js
import { writeFileSync } from 'node:fs';
import { renderLabelSVG, renderLabelSheetPDF } from 'qr-label-sheet';

const labels = products.map((p) => ({
  url: `https://shop.example/p/${p.publicId}`,
  brand: 'Acme',
  title: p.name,
  code: p.sku,
  serial: p.publicId,
  note: `Batch ${p.batch}`,
}));

writeFileSync('label.svg', renderLabelSVG(labels[0]));
writeFileSync('sheet.pdf', renderLabelSheetPDF(labels)); // 24 per A4 page
```

## Why not print the SVG from the browser?

Because browsers do not print like that. `Ctrl+P` adds headers and footers, margins you did
not ask for, and a "fit to page" scale that silently turns 50 mm into 47.3 mm. A run of 50
labels then has to be assembled by hand from 50 separate copies.

Writing the PDF directly makes the geometry the geometry: `50 × 30 mm` is `141.73 × 85.04`
points, three across and eight down, centred on A4, with a 4 pt gutter so a guillotine cut
lands in white space.

Measured against a printed run, the QR modules are vector rectangles — no anti-aliasing, no
resampling, so a 22 mm level-Q code stays readable at whatever the printer does.

## The label

```
┌──────────────────────────────┐
│ ┌────────┐  ACME             │
│ │        │  Recycled teak    │
│ │  QR    │  side table       │
│ │  22mm  │                   │
│ │        │  SKU-001          │
│ └────────┘  pub_9f3a1        │
│             Batch 42         │
└──────────────────────────────┘
```

No price is printed. Prices change; labels do not.

## API

| Function | Returns |
| :--- | :--- |
| `renderLabelSVG(label, preset?)` | SVG string, sized in `mm` |
| `renderLabelPDF(label, preset?)` | `Buffer`, one label on A4 |
| `renderLabelSheetPDF(labels, preset?)` | `Buffer`, 24 per page |
| `labelsPerSheet(preset?)` | number |
| `resolvePreset(preset?)` / `anchors(preset?)` | geometry in mm |
| `wrap(text, width, lines)` | wrapped lines with `…` |
| `setQrCode(implementation)` | inject your own QR encoder |

`label`:

```js
{ url, brand?, title?, code?, serial?, note? }
```

`url` is the QR payload and the only required field. Everything else is optional text.

Presets: `'50x30'` (3 × 8 on A4) and `'63x38'` (2 × 7). Pass an object to override any key:

```js
renderLabelSheetPDF(labels, { widthMm: 70, heightMm: 36, columns: 2, rows: 7, qrMm: 30 });
```

## Dependency policy

`qrcode` is the only dependency and it is a **peer**, resolved on first render — so importing
this package in a browser bundle costs nothing until you draw a label. In a Worker or
bundler where `createRequire` is unavailable, pass your encoder in:

```js
import QRCode from 'qrcode';
import { setQrCode } from 'qr-label-sheet';
setQrCode(QRCode);
```

The PDF writer itself (`src/pdf.js`) has no dependencies. It is ~90 lines: one catalog, one
page tree, three base-14 fonts, raw content streams, a correct xref table. If you need
outlines, transparency or CMYK, use a real PDF library — this one is optimised for labels
being exactly the right size.

## Test

```bash
npm i qrcode
npm test    # node --test, 19 assertions
```

Without `qrcode` installed the geometry, preset and escaping tests still run and the
rendering tests skip with a message naming the install command — they never fail with a bare
`MODULE_NOT_FOUND`.

The PDF tests parse the produced file back: they check the header and EOF, walk the xref
table and assert that every offset lands on its object, verify each stream's `/Length`
against the bytes written, and confirm 24 labels fit one page while 25 spill onto a second.

## License

MIT © 2026 Abdulawwal Intisor

---

<sub>Built by **[INTItech.dev](https://intitech.dev)** — Intisor Abdulawwal</sub>
