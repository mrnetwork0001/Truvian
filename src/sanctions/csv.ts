/**
 * RFC 4180 CSV parsing: quoted fields, doubled quotes, commas and line breaks
 * inside quotes, CRLF or LF rows. `eachCsvRow` hands rows over one at a time,
 * so a 50 MB list is never held as a whole array of rows.
 */
export function eachCsvRow(text: string, onRow: (row: string[]) => void): void {
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"' && field.trim() === '') { field = ''; quoted = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; i++; continue; }
    if (c === '\r' && text[i + 1] === '\n') { i++; continue; }
    if (c === '\n') { row.push(field); onRow(row); row = []; field = ''; i++; continue; }
    field += c; i++;
  }
  if (field !== '' || row.length) { row.push(field); onRow(row); }
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  eachCsvRow(text, (r) => rows.push(r));
  return rows;
}
