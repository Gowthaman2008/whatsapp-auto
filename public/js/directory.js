// The importer reads positioned text and link annotations. It never renders or executes a PDF.
const columns = [
  ['row', '#'], ['name', 'Business Name'], ['category', 'Category'], ['address', 'Address'],
  ['rating', 'Rating'], ['reviews', 'Reviews'], ['phone', 'Phone'], ['call', 'Call'],
  ['whatsapp', 'WhatsApp'], ['meta', 'Meta AI'], ['map', 'Map'], ['pitched', 'Pitched']
];
const linkFields = new Set(['call', 'whatsapp', 'meta', 'map']);

function clean(value) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return /^(?:n\s*\/\s*a|n\.a\.|—|–)$/i.test(text) ? '' : text;
}

function normalized(value) {
  return clean(value).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function googlePlaceId(row) {
  if (row.placeId) return String(row.placeId);
  try {
    const url = new URL(row.map);
    if (!/^([\w-]+\.)*google\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(url.hostname)) return '';
    return url.searchParams.get('query_place_id') || url.searchParams.get('place_id') ||
      (/^place_id:(.+)$/.exec(url.searchParams.get('q') || '')?.[1] ?? '');
  } catch {
    return '';
  }
}

export function duplicateOf(row, existingRows) {
  const place = googlePlaceId(row);
  const name = normalized(row.name);
  const address = normalized(row.address);
  return existingRows.find(item => {
    if (row.sourceId && row.sourceId === item.sourceId && row.page === item.page && row.row === item.row) return true;
    const otherPlace = googlePlaceId(item);
    // Distinct place IDs can identify two businesses in the same building.
    if (place && otherPlace) return place === otherPlace;
    return name && address && normalized(item.name) === name && normalized(item.address) === address;
  }) ?? null;
}

export function reviewReasons(row) {
  const reasons = [];
  if (!clean(row.name)) reasons.push('Missing business name');
  if (!clean(row.category) || normalized(row.category) === 'uncategorized') reasons.push('Check business category');
  if (!clean(row.address)) reasons.push('Missing address');
  if (!clean(row.whatsapp) && !clean(row.phone)) reasons.push('Missing contact number');
  if (clean(row.phone) && !/^\+?[\d\s().-]+$/.test(row.phone)) reasons.push('Check phone number');
  if (clean(row.phone) && !/^[1-9]\d{6,14}$/.test(row.phone.replace(/\D/g, ''))) reasons.push('Check phone length or country code');
  if (clean(row.rating) && (!Number.isFinite(Number(row.rating)) || Number(row.rating) < 0 || Number(row.rating) > 5)) reasons.push('Check rating');
  if (clean(row.reviews) && !/^\d+$/.test(String(row.reviews).replace(/,/g, ''))) reasons.push('Check review count');
  if (clean(row.pitched) && !/^(?:no|false|0|unchecked)$/i.test(clean(row.pitched))) reasons.push('Check prior pitch record');
  return reasons;
}

function extractHeader(items) {
  for (const marker of items.filter(item => item.str.trim() === '#')) {
    const header = items.filter(item => Math.abs(item.y - marker.y) < 2);
    const fields = columns.map(([key, label]) => {
      const match = header.find(item => clean(item.str).toLowerCase() === label.toLowerCase());
      return match && {key, x: match.x};
    });
    if (fields.every(Boolean) && fields.every((field, i) => !i || field.x > fields[i - 1].x)) {
      return {y: marker.y, fields};
    }
  }
  return null;
}

function fieldAt(fields, x) {
  // The fixture left-aligns each column's header and body with the same padding.
  return fields.findLast(field => x >= field.x - 1.5)?.key;
}

function safeAnnotation(field, raw) {
  try {
    const url = new URL(raw);
    if (field === 'call') return /^tel:\+?[\d(). -]+$/i.test(url.href) ? url.href : '';
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
    if (field === 'whatsapp' && !/^(wa\.me|(?:api|www|web)\.whatsapp\.com|whatsapp\.com)$/i.test(url.hostname)) return '';
    return url.href;
  } catch {
    return '';
  }
}

function cellText(fragments) {
  // PDF generators sometimes change font mid-word, creating adjacent text runs.
  let text = '';
  let previous;
  for (const fragment of fragments.sort((a, b) => Math.abs(a.y - b.y) < 1 ? a.x - b.x : b.y - a.y)) {
    const gap = previous && (Math.abs(fragment.y - previous.y) >= 1 || fragment.x - (previous.x + previous.width) > 1.2);
    text += (gap ? ' ' : '') + fragment.str;
    previous = fragment;
  }
  return clean(text);
}

function restorePrintedText(record) {
  // Some directory generators split a single word across lines or print non-Latin
  // characters as boxes. The same row's embedded Meta link contains a plain-text
  // transcription. Use only spacing corrections and exact, corroborated glyph runs.
  if (!record.meta) return;
  const text = new URL(record.meta).searchParams.get('text') || '';
  const lines = text.split('\n');
  const mapLine = lines.find(entry => entry.startsWith('Google Maps: '));
  if (!text.startsWith('Shop details:') || !mapLine || !record.map || safeAnnotation('map', mapLine.slice(13)) !== record.map) return;
  for (const [label, field] of [['Name', 'name'], ['Category', 'category'], ['Address', 'address']]) {
    const line = lines.find(entry => entry.startsWith(label + ': '));
    if (!line) continue;
    const alternate = clean(line.slice(label.length + 2));
    const fromPdf = record[field];
    if (!alternate || !fromPdf || alternate === fromPdf) continue;
    if (alternate.replace(/\s/g, '') === fromPdf.replace(/\s/g, '')) {
      record[field] = alternate;
      continue;
    }
    // Only restore non-Latin writing when every other token matches and each
    // substituted character accounts for exactly one missing glyph in the PDF.
    const placeholderText = alternate.replace(/[^\u0000-\u007f]/gu, 'n');
    if (placeholderText === fromPdf && /n{3,}/.test(fromPdf)) record[field] = alternate;
  }
}

function pageRows(items, annotations, header, provenance) {
  const body = items.filter(item => item.y < header.y - 2 && !/^Page\s+\d+(?:\s+of\s+\d+)?$/i.test(item.str.trim()));
  const markers = body.filter(item => fieldAt(header.fields, item.x) === 'row' && /^\d+$/.test(item.str.trim())).sort((a, b) => b.y - a.y);
  return markers.map((marker, index) => {
    const next = markers[index + 1];
    const inside = y => y <= marker.y + 2 && (!next || y > next.y + 2);
    const cells = Object.fromEntries(columns.map(([key]) => [key, []]));
    for (const item of body) {
      const key = fieldAt(header.fields, item.x);
      if (key && inside(item.y)) cells[key].push(item);
    }
    const record = {...provenance, row: Number(marker.str)};
    for (const [key] of columns.slice(1)) record[key] = linkFields.has(key) ? '' : cellText(cells[key]);
    for (const annotation of annotations) {
      if (annotation.subtype !== 'Link' || !annotation.url || !annotation.rect) continue;
      const [x, lower, , upper] = annotation.rect;
      // Match the link rectangle to its underlying text baseline to avoid drift between rows.
      const key = fieldAt(header.fields, x);
      if (!linkFields.has(key) || record[key]) continue;
      if (cells[key].some(item => item.y >= lower - 1 && item.y <= upper + 1)) {
        record[key] = safeAnnotation(key, annotation.url);
      }
    }
    restorePrintedText(record);
    return record;
  });
}

function fontDirectory() {
  const url = new URL('../vendor/pdfjs/fonts/', import.meta.url);
  // PDF.js uses a local path in its Node text-extraction adapter.
  return url.protocol === 'file:' ? decodeURIComponent(url.pathname) : url.href;
}

export async function parsePDF(file) {
  if (file.size > 35 * 1024 * 1024) throw new Error('Choose a PDF smaller than 35 MB.');
  const pdfjs = await import('../vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  const data = new Uint8Array(await file.arrayBuffer());
  // Use the uploaded bytes for origin identity. A PDF's own metadata ID may be
  // copied into unrelated documents, which would collapse different branches.
  const digest = globalThis.crypto?.subtle && await crypto.subtle.digest('SHA-256', data);
  const sourceId = digest ? Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') : '';
  const task = pdfjs.getDocument({
    data,
    isEvalSupported: false,
    useSystemFonts: true,
    useWasm: false,
    standardFontDataUrl: fontDirectory(),
    disableFontFace: true
  });
  try {
    const document = await task.promise;
    const rows = [];
    let expected = null;
    if (document.numPages > 1000) throw new Error('Choose a directory with 1,000 pages or fewer.');
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const items = content.items.filter(item => item.str?.trim()).map(({str, transform, width}) => ({
        str, width, x: transform[4], y: transform[5]
      }));
      if (pageNumber === 1) {
        const cover = items.map(item => item.str).join(' ');
        const count = /total\s+listings\s*[:\-]?\s*([\d,]+)/i.exec(cover);
        if (count) expected = Number(count[1].replaceAll(',', ''));
      }
      const header = extractHeader(items);
      if (header) {
        const annotations = await page.getAnnotations();
        rows.push(...pageRows(items, annotations, header, {
          page: pageNumber, sourceFile: file.name || 'Directory.pdf', sourceId
        }));
      }
      page.cleanup();
    }
    if (!rows.length) throw new Error('No numbered directory rows found. Choose a text-based PDF with the directory’s 12 column headings.');
    return {rows, expected};
  } finally {
    await task.destroy();
  }
}
