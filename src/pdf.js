/**
 * A very small PDF writer: pages, three base-14 fonts, raw content streams.
 *
 * Enough for labels, not a general PDF library. Avoids a 300 KB renderer dependency
 * for something the printer only needs to be exact about.
 */

const LATIN1 = 'latin1';

/** Byte length of a string when written as latin1 — what `/Length` must report. */
export function byteLength(value) {
  return Buffer.byteLength(value, LATIN1);
}

/**
 * @param {Array<{ widthPt: number, heightPt: number, content: string }>} pages
 * @returns {Buffer}
 */
export function assemblePdf(pages) {
  if (!Array.isArray(pages) || pages.length === 0) {
    throw new Error('assemblePdf needs at least one page');
  }

  /** @type {Array<{ id: number, body: string }>} */
  const objects = [{ id: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' }];
  const kids = [];
  let nextId = 6; // 1 catalog, 2 pages tree, 3–5 fonts

  for (const page of pages) {
    const pageId = nextId;
    const contentId = nextId + 1;
    nextId += 2;
    kids.push(pageId);

    objects.push({
      id: pageId,
      body:
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.widthPt} ${page.heightPt}]` +
        ' /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >>' +
        ` /Contents ${contentId} 0 R >>`,
    });
    objects.push({
      id: contentId,
      body: `<< /Length ${byteLength(page.content)} >>\nstream\n${page.content}\nendstream`,
    });
  }

  objects.push({
    id: 2,
    body: `<< /Type /Pages /Kids [${kids.map((id) => `${id} 0 R`).join(' ')}] /Count ${kids.length} >>`,
  });
  objects.push({ id: 3, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>' });
  objects.push({ id: 4, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>' });
  objects.push({ id: 5, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>' });

  objects.sort((a, b) => a.id - b.id);

  let out = '%PDF-1.4\n';
  const offsets = new Map();
  for (const object of objects) {
    offsets.set(object.id, byteLength(out));
    out += `${object.id} 0 obj\n${object.body}\nendobj\n`;
  }

  const xrefOffset = byteLength(out);
  const maxId = objects[objects.length - 1].id;

  out += `xref\n0 ${maxId + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= maxId; id += 1) {
    out += `${String(offsets.get(id) ?? 0).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${maxId + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(out, LATIN1);
}
