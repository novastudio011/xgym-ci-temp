// © 2026 وكالة السعودي للبرمجيات، إحدى علامات NOVA STUDIO، متخصصة في تصميم الأنظمة. X GYM. See LICENSE-X-GYM.txt and THIRD-PARTY-LICENSES.txt.
// Read the fridge product file the manager picks: a real .xlsx (Excel) or a .csv.
// No external packages: the xlsx zip is opened by hand and inflated with node's zlib.
// Returns rows [{name, price, barcode, qty}] for XC.frImport, plus row errors.
// Columns are found from an Arabic or English header row; without a header the order is: name, price, barcode, qty.
const zlib = require('zlib');

const MAXFILE = 20 * 1024 * 1024, MAXROWS = 3000;

// ---- tiny zip reader: central directory -> inflated entries
function unzip(buf) {
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error('ليس ملف Excel');
  // end of central directory: search backwards for its signature
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i >= buf.length - 22 - 66000; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('ملف Excel غير صالح');
  const n = buf.readUInt16LE(eocd + 10), off = buf.readUInt32LE(eocd + 16);
  const out = new Map(); let p = off;
  for (let k = 0; k < n && p + 46 <= buf.length; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), lho = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    const lh = lho; if (lh + 30 <= buf.length && buf.readUInt32LE(lh) === 0x04034b50) {
      const dstart = lh + 30 + buf.readUInt16LE(lh + 26) + buf.readUInt16LE(lh + 28);
      const raw = buf.slice(dstart, dstart + csize);
      try {
        const data = method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: 64 * 1024 * 1024 }) : method === 0 ? raw : null;
        if (data) out.set(name, data);
      } catch (e) { /* a broken entry is skipped, the missing-sheet error below will say so */ }
    }
    p += 46 + nlen + elen + clen;
  }
  return out;
}

const unx = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, '&');

// shared strings + first worksheet -> array of rows, each an array of cell strings
function xlsxRows(buf) {
  const z = unzip(buf);
  const ss = [];
  const ssx = z.get('xl/sharedStrings.xml');
  if (ssx) { const x = ssx.toString('utf8'); const re = /<si>([\s\S]*?)<\/si>/g; let m; while ((m = re.exec(x))) { const t = []; const tr = /<t[^>]*>([\s\S]*?)<\/t>/g; let q; while ((q = tr.exec(m[1]))) t.push(q[1]); ss.push(unx(t.join(''))); } }
  let sheet = z.get('xl/worksheets/sheet1.xml');
  if (!sheet) { for (const [k, v] of z) if (/^xl\/worksheets\/sheet\d+\.xml$/.test(k)) { sheet = v; break; } }
  if (!sheet) throw new Error('ملف Excel بدون ورقة بيانات');
  const x = sheet.toString('utf8'), rows = [];
  const rowRe = /<row[^>]*>([\s\S]*?)<\/row>/g; let rm;
  while ((rm = rowRe.exec(x)) && rows.length < MAXROWS + 5) {
    const cells = []; const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g; let cm;
    while ((cm = cellRe.exec(rm[1]))) {
      const attrs = cm[1] || '', body = cm[2] || '';
      const refM = /r="([A-Z]+)\d+"/.exec(attrs); const col = refM ? refM[1].split('').reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1 : cells.length;
      let val = '';
      if (/t="s"/.test(attrs)) { const vm = /<v>(\d+)<\/v>/.exec(body); if (vm) val = ss[+vm[1]] || ''; }
      else if (/t="inlineStr"/.test(attrs)) { const tm = /<t[^>]*>([\s\S]*?)<\/t>/.exec(body); val = tm ? unx(tm[1]) : ''; }
      else { const vm = /<v>([\s\S]*?)<\/v>/.exec(body); val = vm ? unx(vm[1]) : ''; }
      while (cells.length < col) cells.push('');
      cells.push(val);
    }
    rows.push(cells);
  }
  return rows;
}

// csv: Excel writes UTF-8 with BOM (or without); separator comma or semicolon
function csvRows(buf) {
  let t = buf.toString('utf8'); if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
  const lines = t.split(/\r\n|\r|\n/).filter((l) => l.trim() !== '').slice(0, MAXROWS + 5);
  return lines.map((l) => {
    const sep = (l.match(/;/g) || []).length > (l.match(/,/g) || []).length ? ';' : ',';
    const out = []; let cur = '', q = false;
    for (let i = 0; i < l.length; i++) { const c = l[i]; if (q) { if (c === '"') { if (l[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else if (c === '"') q = true; else if (c === sep) { out.push(cur); cur = ''; } else cur += c; }
    out.push(cur); return out.map((s) => s.trim());
  });
}

const HDRS = {
  name: ['اسم', 'الاسم', 'المنتج', 'الصنف', 'اسم المنتج', 'name', 'product', 'item'],
  price: ['سعر', 'السعر', 'price', 'سعر البيع'],
  barcode: ['باركود', 'الباركود', 'barcode', 'code', 'كود'],
  qty: ['كمية', 'الكمية', 'مخزون', 'المخزون', 'العدد', 'qty', 'quantity', 'stock', 'count'],
};
const norm = (s) => String(s == null ? '' : s).trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه');
const HMAP = {}; for (const k of Object.keys(HDRS)) for (const h of HDRS[k]) HMAP[norm(h)] = k;

// rows (arrays of strings) -> {rows:[{name,price,barcode,qty}], bad:[], header:bool}
function mapRows(raw) {
  const bad = [], out = [];
  if (!raw.length) return { rows: out, bad: ['الملف فاضي'], header: false };
  const first = raw[0].map(norm);
  let cols = null;
  if (first.some((c) => HMAP[c])) { cols = {}; first.forEach((c, ix) => { const k = HMAP[c]; if (k && cols[k] === undefined) cols[k] = ix; }); }
  const startAt = cols ? 1 : 0;
  if (!cols) cols = { name: 0, price: 1, barcode: 2, qty: 3 }; // no header: the agreed column order
  if (cols.name === undefined) return { rows: out, bad: ['عمود الاسم غير موجود'], header: !!cols };
  raw.slice(startAt).forEach((r, n) => {
    const g = (k) => (cols[k] === undefined ? '' : String(r[cols[k]] == null ? '' : r[cols[k]]).trim());
    const name = g('name'), price = g('price'), barcode = g('barcode'), qty = g('qty');
    if (!name && !price && !barcode && !qty) return; // an empty line in the sheet is not an error
    out.push({ name, price, barcode, qty, _row: n + startAt + 1 });
  });
  if (!out.length) bad.push('لا توجد صفوف منتجات في الملف');
  if (out.length > MAXROWS) { bad.push('عدد الأصناف كبير جدًا (الحد ' + MAXROWS + ')'); out.length = MAXROWS; }
  return { rows: out, bad, header: startAt === 1 };
}

// buf -> {ok, rows, bad} ; name is the file name (for the extension)
function parseProductFile(name, buf) {
  try {
    if (!Buffer.isBuffer(buf) || !buf.length) return { ok: false, errors: ['الملف فاضي'] };
    if (buf.length > MAXFILE) return { ok: false, errors: ['الملف كبير جدًا'] };
    const isX = /\.xlsx$/i.test(name) || (buf[0] === 0x50 && buf[1] === 0x4b);
    const raw = isX ? xlsxRows(buf) : csvRows(buf);
    const m = mapRows(raw);
    if (!m.rows.length) return { ok: false, errors: m.bad.length ? m.bad : ['لا توجد صفوف منتجات في الملف'] };
    return { ok: true, rows: m.rows, bad: m.bad, header: m.header };
  } catch (e) { return { ok: false, errors: ['تعذر قراءة الملف: ' + (e.message || e)] }; }
}


// ---- writer (1.8.0): a plain .xlsx with one or more sheets, no packages. Strings are inline, numbers stay numbers. ----
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const xe = (v) => String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
function sheetXml(rows) {
  let x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews><sheetData>';
  rows.forEach((r, ri) => { x += '<row r="' + (ri + 1) + '">'; r.forEach((v, ci) => { const ref = colName(ci) + (ri + 1); if (v === null || v === undefined || v === '') return; if (typeof v === 'number' && Number.isFinite(v)) x += '<c r="' + ref + '"><v>' + v + '</v></c>'; else { let t = String(v); if (/^[=+\-@]/.test(t)) t = "'" + t; x += '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + xe(t) + '</t></is></c>'; } }); x += '</row>'; });
  return x + '</sheetData></worksheet>';
}
function zipStore(files) { // files: [{name, data(Buffer)}]
  const parts = [], cen = []; let off = 0;
  for (const f of files) {
    const nm = Buffer.from(f.name), crc = crc32(f.data), h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(0, 8); h.writeUInt16LE(0, 10); h.writeUInt16LE(0x21, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(f.data.length, 18); h.writeUInt32LE(f.data.length, 22); h.writeUInt16LE(nm.length, 26); h.writeUInt16LE(0, 28);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(0, 10); c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(f.data.length, 20); c.writeUInt32LE(f.data.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42);
    parts.push(h, nm, f.data); cen.push(Buffer.concat([c, nm])); off += 30 + nm.length + f.data.length;
  }
  const cd = Buffer.concat(cen), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, e]);
}
function writeXlsx(sheets) {
  if (!Array.isArray(sheets) || !sheets.length || sheets.length > 12) throw new Error('bad sheets');
  const names = sheets.map((s, i) => String(s.name || 'Sheet' + (i + 1)).replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31) || 'Sheet' + (i + 1));
  const files = [
    { name: '[Content_Types].xml', data: Buffer.from('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' + sheets.map((_, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>') },
    { name: '_rels/.rels', data: Buffer.from('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') },
    { name: 'xl/workbook.xml', data: Buffer.from('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + names.map((n, i) => '<sheet name="' + xe(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets></workbook>') },
    { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((_, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') + '</Relationships>') },
    ...sheets.map((s, i) => ({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: Buffer.from(sheetXml(s.rows || [])) })),
  ];
  return zipStore(files);
}
module.exports = { writeXlsx, parseProductFile, mapRows, csvRows, xlsxRows, unzip };
