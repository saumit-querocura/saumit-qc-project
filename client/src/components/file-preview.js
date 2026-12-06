export const TEXT_LIMIT = 256 * 1024;
export const BINARY_LIMIT = 16 * 1024 * 1024;

export function previewKind(file) {
  const mime = (file.mime || '').split(';')[0].trim().toLowerCase();
  const ext = file.name?.toLowerCase().split('.').at(-1);
  if (/^image\/(png|jpe?g|gif|webp|bmp|avif)$/.test(mime)) return { type:'image', mime };
  if (ext === 'pdf' && ['application/pdf','application/octet-stream',''].includes(mime)) return { type:'pdf', mime };
  if (['text/csv','application/csv','text/tab-separated-values','text/plain','application/octet-stream',''].includes(mime)) {
    if (ext === 'csv' || ext === 'tsv') return { type:'table', delimiter: ext === 'tsv' ? '\t' : ',' };
    if (mime === 'text/plain' || /^(txt|md|log)$/.test(ext)) return { type:'text' };
  }
  if (mime === 'text/markdown') return { type:'text' };
  return null;
}

/** Parse exported tables as literal cells; never treat formula text as executable. */
export function previewCells(text, delimiter, maxRows = 100, maxColumns = 24) {
  const rows = [];
  let row = [], cell = '', quoted = false, columns = 0, limited = false;
  function endCell() {
    if (columns++ < maxColumns) row.push(cell); else limited = true;
    cell = '';
  }
  function endRow() {
    endCell();
    rows.push(row);
    row = [];
    columns = 0;
  }
  for (let i = 0; i < text.length; i++) {
    if (rows.length >= maxRows) { limited = true; break; }
    const c = text[i];
    if (quoted && c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
    else if (c === '"' && (quoted || !cell)) quoted = !quoted;
    else if (!quoted && c === delimiter) endCell();
    else if (!quoted && (c === '\n' || c === '\r')) { if (c === '\r' && text[i + 1] === '\n') i++; endRow(); }
    else cell += c;
  }
  if (rows.length < maxRows && (cell || columns)) endRow();
  return { rows, limited };
}

/** Read only a bounded prefix, and cancel the response as soon as the limit is hit. */
export async function readPreview(response, limit) {
  const reader = response.body?.getReader();
  if (!reader) throw Error('No preview data was returned.');
  const chunks = [];
  let size = 0, limited = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (size + value.length > limit) {
        chunks.push(value.subarray(0, limit - size)); limited = true;
        await reader.cancel();
        break;
      }
      chunks.push(value); size += value.length;
    }
  } finally { reader.releaseLock(); }
  return { blob:new Blob(chunks), limited };
}
