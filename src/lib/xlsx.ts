// Writes an Excel file in the browser: several sheets, any number of rows, without waiting for all of it in memory as text.
export type Cell = string | number | null | undefined;
export type Kind = 'text' | 'whole' | 'number' | 'date' | 'time' | 'bold' | 'wrap';
export interface Sheet { name: string; columns: {name: string; width: number; kind: Kind}[]; rows: Iterable<Cell[]>; /** Without headings, filter and frozen first row, for a page of words */ plain?: boolean; /** Another kind for single cells */ kindOf?: (row: number, column: number) => Kind | undefined }
const Kinds: Kind[] = ['text', 'whole', 'number', 'date', 'time', 'bold', 'wrap'], head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', pack = 'http://schemas.openxmlformats.org/package/2006';
// Signs that XML can't hold are left out
const safe = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]!);
const letter = (n: number): string => (n > 25 ? letter(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + n % 26);
const cell = (v: Cell, at: string, kind: Kind) => v === null || v === undefined || Number.isNaN(v) ? '' : typeof v === 'number' && Number.isFinite(v) ? `<c r="${at}" s="${Kinds.indexOf(kind)}"><v>${+v.toFixed(8)}</v></c>` : `<c r="${at}" s="${Kinds.indexOf(kind)}" t="inlineStr"><is><t xml:space="preserve">${safe(String(v === Infinity ? '∞' : v)).slice(0, 32_000)}</t></is></c>`;
function* sheetXml({columns, rows, plain, kindOf}: Sheet, count: {rows: number}): Generator<string> {
  yield `${head}<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0">${plain ? '' : '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'}</sheetView></sheetViews><cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`).join('')}</cols><sheetData>`;
  const letters = columns.map((_, i) => letter(i));
  let n = 0, text = '';
  if (!plain) text = `<row r="${++n}">${columns.map((c, i) => cell(c.name, letters[i] + 1, 'bold')).join('')}</row>`;
  let k = 0;
  for (const row of rows) { n++; text += `<row r="${n}">`; for (let i = 0; i < row.length; i++) text += cell(row[i], letters[i] + n, kindOf?.(k, i) ?? columns[i].kind); text += '</row>'; k++; if (text.length > 500_000) { yield text; text = ''; } }
  count.rows = n;
  yield `${text}</sheetData>${plain || n < 2 ? '' : `<autoFilter ref="A1:${letters[letters.length - 1]}${n}"/>`}</worksheet>`;
}
const Crc = Uint32Array.from({length: 256}, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
async function squeezed(parts: Iterable<string>) {
  const packer = new CompressionStream('deflate-raw'), to = packer.writable.getWriter(), out = new Response(packer.readable).arrayBuffer(), encoder = new TextEncoder();
  let crc = 0xffffffff, size = 0, since = performance.now();
  for (const p of parts) {
    const b = encoder.encode(p); size += b.length;
    for (let i = 0; i < b.length; i++) crc = Crc[(crc ^ b[i]) & 255] ^ (crc >>> 8);
    await to.write(b);
    if (performance.now() - since > 30) { await new Promise(r => setTimeout(r)); since = performance.now(); }   // the page stays usable
  }
  await to.close();
  return {data: new Uint8Array(await out), crc: (crc ^ 0xffffffff) >>> 0, size};
}
export async function workbook(sheets: Sheet[]): Promise<Blob> {
  const list = sheets.map((s, i) => ({s, i: i + 1})), files: [string, Iterable<string>][] = [
    ['[Content_Types].xml', [`${head}<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${list.map(({i}) => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`]],
    ['_rels/.rels', [`${head}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`]],
    ['xl/_rels/workbook.xml.rels', [`${head}<Relationships xmlns="${pack}/relationships">${list.map(({i}) => `<Relationship Id="rId${i}" Type="${rel}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join('')}<Relationship Id="rId${list.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`]],
    ['xl/styles.xml', [`${head}<styleSheet xmlns="${main}"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd\\ mmm\\ yyyy"/><numFmt numFmtId="165" formatCode="hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="7"><xf/>${[3, 4, 164, 165].map(f => `<xf numFmtId="${f}" applyNumberFormat="1"/>`).join('')}<xf fontId="1" applyFont="1"/><xf applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`]]];
  const counts = list.map(() => ({rows: 0}));
  list.forEach(({s, i}) => files.push([`xl/worksheets/sheet${i}.xml`, sheetXml(s, counts[i - 1])]));
  // Last, because Excel wants to know how far each filter reaches, and that is known only after the rows
  files.push(['xl/workbook.xml', (function* () { yield `${head}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${list.map(({s, i}) => `<sheet name="${safe(s.name)}" sheetId="${i}" r:id="rId${i}"/>`).join('')}</sheets><definedNames>${list.map(({s, i}) => s.plain || counts[i - 1].rows < 2 ? '' : `<definedName name="_xlnm._FilterDatabase" localSheetId="${i - 1}" hidden="1">'${safe(s.name)}'!$A$1:$${letter(s.columns.length - 1)}$${counts[i - 1].rows}</definedName>`).join('')}</definedNames></workbook>`; })()]);
  const body: BlobPart[] = [], index: BlobPart[] = [];
  let at = 0, indexSize = 0;
  for (const [name, parts] of files) {
    const {data, crc, size} = await squeezed(parts), label = new TextEncoder().encode(name);
    const fields = (v: DataView, o: number) => { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 4, 8, true); v.setUint16(o + 8, 0x21, true); v.setUint32(o + 10, crc, true); v.setUint32(o + 14, data.length, true); v.setUint32(o + 18, size, true); v.setUint16(o + 22, label.length, true); };
    const local = new DataView(new ArrayBuffer(30)), entry = new DataView(new ArrayBuffer(46));
    local.setUint32(0, 0x04034b50, true); fields(local, 4);
    entry.setUint32(0, 0x02014b50, true); entry.setUint16(4, 20, true); fields(entry, 6); entry.setUint32(42, at, true);
    body.push(local.buffer as ArrayBuffer, label, data); index.push(entry.buffer as ArrayBuffer, label);
    at += 30 + label.length + data.length; indexSize += 46 + label.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, indexSize, true); end.setUint32(16, at, true);
  return new Blob([...body, ...index, end.buffer as ArrayBuffer], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
