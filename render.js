// Chuyển Word / Excel / TXT thành PDF ngay trên máy.
// Cách làm: dựng tài liệu thành HTML ẩn, đo vị trí từng chữ rồi vẽ lại vào PDF (chữ vẫn chọn, tìm kiếm được).
{
const PT = 0.75; // 1px CSS = 0.75pt
const loaded = {};
const script = src => loaded[src] ??= new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = src; s.onload = ok;
  s.onerror = () => { delete loaded[src]; s.remove(); no(new Error('Chưa tải được thành phần chuyển đổi. Kiểm tra mạng rồi thử lại.')); };
  document.head.append(s);
});
const FACES = ['Regular', 'Bold', 'Italic', 'BoldItalic'];
let faces;
const loadFaces = () => faces ??= Promise.all(FACES.map(async f => {
  const r = await fetch(`fonts/serif-${f}.ttf`);
  if (!r.ok) throw new Error('Không tải được phông chữ.');
  return r.arrayBuffer();
})).catch(e => { faces = null; throw e; });

const rgba = s => { const m = (s || '').match(/[\d.]+/g) || [0, 0, 0]; return { r: m[0] / 255, g: m[1] / 255, b: m[2] / 255, a: m[3] === undefined ? 1 : +m[3] }; };

function collect(root) {
  const o = root.getBoundingClientRect(), out = { fills: [], lines: [], images: [], words: [], keep: [] };
  const range = document.createRange();
  const box = r => ({ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height });
  const walk = (el, deco) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    const td = cs.textDecorationLine || '';
    deco = { u: deco.u || td.includes('underline'), s: deco.s || td.includes('line-through') };
    if (el !== root) {
      const bg = rgba(cs.backgroundColor);
      if (bg.a > 0) for (const r of el.getClientRects()) if (r.width && r.height) out.fills.push({ ...box(r), c: bg });
      if (el.tagName === 'IMG') {
        const b = box(el.getBoundingClientRect());
        if (el.naturalWidth && b.w && b.h) { out.images.push({ ...b, el }); out.keep.push([b.y, b.y + b.h]); }
        return;
      }
      const b = box(el.getBoundingClientRect());
      for (const [side, x1, y1, x2, y2] of [['Top', b.x, b.y, b.x + b.w, b.y], ['Bottom', b.x, b.y + b.h, b.x + b.w, b.y + b.h], ['Left', b.x, b.y, b.x, b.y + b.h], ['Right', b.x + b.w, b.y, b.x + b.w, b.y + b.h]]) {
        const w = parseFloat(cs[`border${side}Width`]), st = cs[`border${side}Style`];
        if (w > 0 && st !== 'none' && st !== 'hidden') out.lines.push({ x1, y1, x2, y2, w, c: rgba(cs[`border${side}Color`]), dash: /dash|dot/.test(st) });
      }
      if (el.tagName === 'TR') out.keep.push([b.y, b.y + b.h]);
    }
    for (const n of el.childNodes) {
      if (n.nodeType === 1) { if (n.tagName !== 'STYLE') walk(n, deco); continue; }
      if (n.nodeType !== 3) continue;
      const size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight) >= 600, it = cs.fontStyle !== 'normal';
      const add = (a, z, text) => {
        range.setStart(n, a); range.setEnd(n, z);
        const rs = [...range.getClientRects()].filter(r => r.width > 0);
        if (!rs.length) return;
        if (rs.length > 1 && z - a > 1) { for (let i = a; i < z; i++) add(i, i + 1, n.data[i]); return; }
        const b = box(rs[0]);
        if (cs.textTransform === 'uppercase') text = text.toUpperCase();
        out.words.push({ ...b, text, size, face: (bold ? 1 : 0) + (it ? 2 : 0), c: rgba(cs.color), ...deco });
        out.keep.push([b.y, b.y + b.h]);
      };
      for (const m of n.data.matchAll(/[^\s\u00a0]+/g)) add(m.index, m.index + m[0].length, m[0]);
      if (deco.u) for (const m of n.data.matchAll(/[\s\u00a0]+/g)) { // gạch chân cả khoảng trắng
        range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
        for (const r of range.getClientRects()) if (r.width > 0) out.words.push({ ...box(r), text: '', size, face: 0, c: rgba(cs.color), ...deco });
      }
    }
  };
  walk(root, {});
  return out;
}

async function imageBytes(img) {
  const c = document.createElement('canvas'), k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
  c.width = Math.max(1, img.naturalWidth * k); c.height = Math.max(1, img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const b = await new Promise(r => c.toBlob(r, 'image/png'));
  c.width = c.height = 0;
  return b.arrayBuffer();
}

// Vẽ một khối HTML ra các trang PDF. Đơn vị vào là px, pageW/pageH/m là pt.
async function paint(doc, fonts, root, { pageW, pageH, m, scale = 1 }) {
  const { rgb } = PDFLib, k = PT * scale, it = collect(root);
  const ys = [...it.keep.map(b => b[1]), ...it.lines.map(l => l.y2)];
  if (!ys.length) return;
  const end = ys.reduce((a, b) => Math.max(a, b), 0), top0 = m.fromTop ? m.t / PT : 0;
  const cap = (pageH - m.t - m.b) / k;
  const blocks = it.keep.filter(b => b[1] - b[0] < cap * 0.6);
  const cuts = [Math.min(top0, it.keep.reduce((a, b) => Math.min(a, b[0]), top0))];
  while (cuts.length < 2000) {
    const y = cuts.at(-1);
    let lim = y + cap;
    if (lim >= end - 1) break;
    for (let moved = true; moved;) {
      moved = false;
      for (const b of blocks) if (b[0] < lim - 0.5 && b[1] > lim + 0.5 && b[0] > y + 1) { lim = b[0]; moved = true; }
    }
    cuts.push(lim);
  }
  for (const i of new Set(it.words.map(w => w.face))) await fonts.use(i);
  const pages = cuts.map(() => doc.addPage([pageW, pageH]));
  const col = c => rgb(Math.min(1, c.r), Math.min(1, c.g), Math.min(1, c.b));
  const X = x => (m.fromTop ? 0 : m.l) + x * k;
  const Y = (y, i) => pageH - m.t - (y - cuts[i]) * k;
  const at = y => { let i = cuts.length - 1; while (i > 0 && cuts[i] > y + 0.5) i--; return i; };
  const bottom = i => cuts[i + 1] ?? Infinity;
  for (const f of it.fills) for (let i = at(f.y); i < pages.length && cuts[i] < f.y + f.h; i++) {
    const a = Math.max(f.y, cuts[i]), z = Math.min(f.y + f.h, bottom(i));
    if (z > a) pages[i].drawRectangle({ x: X(f.x), y: Y(z, i), width: f.w * k, height: (z - a) * k, color: col(f.c), opacity: f.c.a });
  }
  for (const l of it.lines) {
    const st = { thickness: Math.max(0.4, l.w * k * 0.75), color: col(l.c), ...(l.dash ? { dashArray: [2, 2] } : {}) };
    if (l.y1 === l.y2) { // đường kẻ nằm đúng chỗ ngắt trang: vẽ ở cả hai trang
      const i = at(l.y1), near = j => j > 0 && Math.abs(cuts[j] - l.y1) < 1.5;
      for (const j of near(i) ? [i - 1, i] : near(i + 1) ? [i, i + 1] : [i]) if (pages[j]) pages[j].drawLine({ start: { x: X(l.x1), y: Y(l.y1, j) }, end: { x: X(l.x2), y: Y(l.y1, j) }, ...st });
      continue;
    }
    for (let i = at(l.y1); i < pages.length && cuts[i] < l.y2; i++) {
      const a = Math.max(l.y1, cuts[i]), z = Math.min(l.y2, bottom(i));
      if (z > a) pages[i].drawLine({ start: { x: X(l.x1), y: Y(a, i) }, end: { x: X(l.x1), y: Y(z, i) }, ...st });
    }
  }
  for (const g of it.images) {
    const i = at(g.y), pic = await doc.embedPng(await imageBytes(g.el));
    pages[i].drawImage(pic, { x: X(g.x), y: Y(g.y + g.h, i), width: g.w * k, height: g.h * k });
  }
  for (const w of it.words) {
    const i = at(w.y + w.h / 2), f = fonts[w.face], size = w.size * k, base = w.y + (w.h - w.size * 1.107) / 2 + w.size * 0.891;
    const text = [...w.text.normalize('NFC')].map(ch => f.chars.has(ch.codePointAt(0)) ? ch : /[\ue000-\uf8ff]/.test(ch) ? '•' : /[\u200b-\u200f\ufeff\u00ad\ufe0f]/.test(ch) ? '' : '□').join('');
    if (text) pages[i].drawText(text + ' ', { x: X(w.x), y: Y(base, i), size, font: f.font, color: col(w.c) });
    for (const [on, dy] of [[w.u, 0.12], [w.s, -0.27]]) if (on) {
      const y = Y(base + w.size * dy, i);
      pages[i].drawLine({ start: { x: X(w.x), y }, end: { x: X(w.x + w.w), y }, thickness: Math.max(0.4, size * 0.05), color: col(w.c) });
    }
  }
}

const romans = n => [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']].reduce((s, [v, r]) => { while (n >= v) { s += r; n -= v; } return s; }, '');
const alpha = n => { let s = ''; while (n > 0) { n--; s = String.fromCharCode(97 + n % 26) + s; n = Math.floor(n / 26); } return s; };
const numeral = (n, f = 'decimal') => /roman/.test(f) ? (/upper/.test(f) ? romans(n).toUpperCase() : romans(n)) : /alpha|latin/.test(f) ? (/upper/.test(f) ? alpha(n).toUpperCase() : alpha(n)) : f === 'decimal-leading-zero' ? String(n).padStart(2, '0') : f === 'none' ? '' : String(n);

// Số thứ tự 1. a) • của Word nằm trong ::before nên không đo được: đổi thành chữ thật.
function bakeNumbers(root) {
  const start = {}, now = {}, todo = [];
  const wrap = root.querySelector('.docx-wrapper') || root;
  for (const el of [root, wrap, ...wrap.children]) for (const m of getComputedStyle(el).counterReset.matchAll(/(\S*num-\S+) (-?\d+)/g)) start[m[1]] = now[m[1]] = +m[2];
  for (const p of root.querySelectorAll('p[class*="-num-"]')) {
    const m = p.className.match(/(\S+-num-(\S+)-)(\d+)/);
    if (!m) continue;
    const cs = getComputedStyle(p, '::before'), key = m[1] + m[3];
    if (!cs.content || cs.content === 'none') continue;
    now[key] = (now[key] ?? 0) + 1;
    for (const k in now) if (k.startsWith(m[1]) && +k.slice(m[1].length) > +m[3]) now[k] = start[k] ?? 0;
    let text = '';
    for (const t of cs.content.matchAll(/counter\(([^,)]+)(?:,\s*([^)]+))?\)|"((?:[^"\\]|\\.)*)"/g))
      text += t[1] ? numeral(now[t[1].trim()] || (start[t[1].trim()] ?? 0) + 1, t[2]?.trim()) : t[3].replace(/\\([0-9a-f]{1,6}) ?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/\\(.)/g, '$1');
    text = text.replace(/\t/g, '\u2003');
    if (/Symbol|Wingdings/i.test(cs.fontFamily)) text = text.replace(/[^\s]/g, c => ({ '§': '▪', 'ü': '✓', 'Ø': '›' }[c] || (/[\ue000-\uf8ff·o]/.test(c) ? '•' : c)));
    todo.push([p, text, cs.fontWeight, cs.fontStyle]);
  }
  for (const [p, text, w, st] of todo) {
    const s = document.createElement('span');
    s.textContent = text; s.style.cssText = `font-weight:${w};font-style:${st};white-space:pre`;
    p.classList.add('baked'); p.prepend(s);
  }
}

const host = () => { const h = document.createElement('div'); h.className = 'offpage'; h.setAttribute('aria-hidden', 'true'); document.body.append(h); return h; };
const ready = async h => {
  await Promise.all(['400', '700', 'italic 400', 'italic 700'].map(w => document.fonts.load(`${w} 16px Van`, 'aệ')));
  await Promise.all([...h.querySelectorAll('img')].map(i => i.decode?.().catch(() => {})));
};

async function word(doc, fonts, buf) {
  await script('lib/jszip.min.js'); await script('lib/docx-preview.min.js');
  const h = host();
  try {
    await docx.renderAsync(buf, h, h, { inWrapper: true, ignoreFonts: true, useBase64URL: true, breakPages: true, experimental: true, renderComments: false, renderChanges: false });
    // "Giãn dòng 1.15" của Word tính theo chiều cao phông, CSS tính theo cỡ chữ.
    for (const s of h.querySelectorAll('style')) s.textContent = s.textContent.replace(/line-height:\s*([\d.]+)\s*(;|\})/g, (_, n, e) => `line-height:${n * 1.15}${e}`);
    for (const p of h.querySelectorAll('[style*="line-height"]')) if (/^[\d.]+$/.test(p.style.lineHeight)) p.style.lineHeight = p.style.lineHeight * 1.15;
    // Đoạn không ghi kiểu thì theo kiểu mặc định của tài liệu; docx-preview bỏ sót cỡ chữ ở trường hợp này.
    const base = [...h.querySelectorAll('style')].map(s => s.textContent).join('').match(/\.docx p, p\.(docx_[^\s{,]+)/)?.[1];
    for (const p of h.querySelectorAll('section p')) {
      if (base && !/\bdocx_/.test(p.className)) p.classList.add(base);
      const sizes = [...p.querySelectorAll('span')].filter(s => s.textContent.trim()).map(s => parseFloat(getComputedStyle(s).fontSize));
      if (sizes.length) p.style.fontSize = Math.max(...sizes) + 'px';
    }
    await ready(h);
    await new Promise(r => setTimeout(r, 700)); // docx-preview canh tab sau 500ms
    bakeNumbers(h);
    for (const s of h.querySelectorAll('section.docx')) {
      const cs = getComputedStyle(s), px = v => parseFloat(v) * PT;
      const pageW = px(cs.width), pageH = px(cs.minHeight) || pageW * 1.414;
      s.style.minHeight = '0';
      await paint(doc, fonts, s, { pageW, pageH, m: { t: px(cs.paddingTop), b: px(cs.paddingBottom), l: 0, fromTop: true } });
    }
  } finally { h.remove(); }
}

const argb = c => c?.argb && /^[0-9a-f]{8}$/i.test(c.argb) ? '#' + c.argb.slice(2) : null;
function cellText(cell, dots) {
  let v = cell.value;
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('formula' in v || 'sharedFormula' in v) v = v.result;
    if (v?.richText) return v.richText.map(t => t.text).join('');
    if (v?.error) return v.error;
    if (v?.text !== undefined) return typeof v.text === 'object' ? (v.text.richText || []).map(t => t.text).join('') : String(v.text);
  }
  if (v === null || v === undefined || (typeof v === 'object' && !(v instanceof Date))) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'string') return v;
  const fmt = cell.numFmt || 'General';
  const isDate = v instanceof Date;
  if (isDate) v = v.getTime() / 864e5 + 25569;
  let s;
  try { s = SSF.format(isDate && fmt === 'General' ? 'dd/mm/yyyy' : fmt, v); } catch { s = String(v); }
  if (dots && !isDate && !SSF.is_date(fmt)) s = s.replace(/[.,]/g, c => c === '.' ? ',' : '.');
  return s.trim();
}

async function excel(doc, fonts, buf, { dots, pageW, pageH }) {
  await script('lib/exceljs.min.js'); await script('lib/ssf.js');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  for (const ws of wb.worksheets) {
    if (ws.state && ws.state !== 'visible') continue;
    let r1 = 1, c1 = 1, r2 = 0, c2 = 0;
    const area = String(ws.pageSetup?.printArea || '').split('&&')[0].replace(/\$/g, '').match(/([A-Z]+)(\d+):([A-Z]+)(\d+)/);
    const colNo = s => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
    if (area) [c1, r1, c2, r2] = [colNo(area[1]), +area[2], colNo(area[3]), +area[4]];
    else ws.eachRow((row, r) => row.eachCell((cell, c) => { if (cellText(cell) !== '') { r2 = Math.max(r2, r); c2 = Math.max(c2, c); } }));
    if (!r2) continue;
    const h = host();
    try {
      const table = document.createElement('table'), cg = document.createElement('colgroup'), hidden = c => ws.getColumn(c).hidden;
      const merges = {}, skip = new Set();
      for (const ref of ws.model.merges || []) {
        const m = ref.match(/([A-Z]+)(\d+):([A-Z]+)(\d+)/); if (!m) continue;
        const a = colNo(m[1]), b = +m[2], c = colNo(m[3]), d = +m[4];
        merges[`${b},${a}`] = [c, d];
        for (let r = b; r <= d; r++) for (let q = a; q <= c; q++) if (r !== b || q !== a) skip.add(`${r},${q}`);
        if (!area && b <= r2 && a <= c2) { c2 = Math.max(c2, Math.min(c, c2 + 30)); r2 = Math.max(r2, Math.min(d, r2 + 50)); }
      }
      let width = 0;
      for (let c = c1; c <= c2; c++) if (!hidden(c)) {
        const col = document.createElement('col'), w = Math.round((ws.getColumn(c).width || ws.properties.defaultColWidth || 8.43) * 7 + 5);
        col.style.width = w + 'px'; width += w; cg.append(col);
      }
      table.append(cg); table.style.width = width + 'px';
      for (let r = r1; r <= r2; r++) {
        const row = ws.getRow(r); if (row.hidden) continue;
        const tr = document.createElement('tr');
        tr.style.height = (row.height || ws.properties.defaultRowHeight || 15) / PT + 'px';
        for (let c = c1; c <= c2; c++) {
          if (hidden(c) || skip.has(`${r},${c}`)) continue;
          const cell = row.getCell(c), td = document.createElement('td'), f = cell.font || {}, al = cell.alignment || {}, mg = merges[`${r},${c}`];
          let last = cell;
          if (mg) {
            let cs = 0, rs = 0;
            for (let q = c; q <= Math.min(mg[0], c2); q++) if (!hidden(q)) cs++;
            for (let q = r; q <= Math.min(mg[1], r2); q++) if (!ws.getRow(q).hidden) rs++;
            td.colSpan = cs; td.rowSpan = rs; last = ws.getCell(mg[1], mg[0]);
          }
          td.textContent = cellText(cell, dots);
          const fill = cell.fill?.type === 'pattern' && cell.fill.pattern === 'solid' ? argb(cell.fill.fgColor) : null;
          let ink = argb(f.color); if (!fill && ink && /^#f[0-9a-f]f[0-9a-f]f[0-9a-f]$/i.test(ink)) ink = null;
          const s = td.style, raw = cell.value?.result ?? cell.value;
          s.fontSize = (f.size || 11) + 'pt';
          if (f.bold) s.fontWeight = 700; if (f.italic) s.fontStyle = 'italic';
          if (f.underline) s.textDecoration = 'underline'; if (f.strike) s.textDecoration = 'line-through';
          if (fill) s.background = fill; if (ink) s.color = ink;
          s.textAlign = /center/.test(al.horizontal) ? 'center' : ['left', 'right', 'justify'].includes(al.horizontal) ? al.horizontal : typeof raw === 'number' || raw instanceof Date ? 'right' : 'left';
          s.verticalAlign = { top: 'top', middle: 'middle' }[al.vertical] || 'bottom';
          s.whiteSpace = al.wrapText ? 'pre-wrap' : 'pre';
          if (al.indent) s.paddingLeft = 3 + al.indent * 9 + 'px';
          for (const [side, src] of [['top', cell], ['left', cell], ['right', last], ['bottom', last]]) {
            const b = src.border?.[side]; if (!b?.style) continue;
            s['border-' + side] = `${/thick|medium|double/.test(b.style) ? 2 : 1}px ${/dash|dot|hair/i.test(b.style) ? 'dashed' : 'solid'} ${argb(b.color) || '#000'}`;
          }
          tr.append(td);
        }
        table.append(tr);
      }
      h.append(table); await ready(h);
      const wide = ws.pageSetup?.orientation === 'landscape' || (!ws.pageSetup?.orientation && width * PT > pageW - 56);
      const W = wide ? Math.max(pageW, pageH) : pageW, H = wide ? Math.min(pageW, pageH) : pageH, g = 28;
      const scale = Math.min(1, (W - 2 * g) / (width * PT));
      await paint(doc, fonts, h, { pageW: W, pageH: H, m: { t: g, b: g, l: Math.max(g, (W - width * PT * scale) / 2) }, scale });
    } finally { h.remove(); }
  }
}

async function plain(doc, fonts, buf, { pageW, pageH }) {
  const b = new Uint8Array(buf), enc = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : 'utf-8';
  const h = host(), d = document.createElement('div');
  try {
    d.style.cssText = `white-space:pre-wrap;overflow-wrap:anywhere;font-size:13pt;line-height:1.35;width:${(pageW - 128) / PT}px`;
    d.textContent = new TextDecoder(enc).decode(buf);
    h.append(d); await ready(h);
    await paint(doc, fonts, h, { pageW, pageH, m: { t: 64, b: 64, l: 64 } });
  } finally { h.remove(); }
}

window.officeToPdf = async (buf, ext, opt) => {
  await script('lib/fontkit.min.js');
  const doc = await PDFLib.PDFDocument.create();
  doc.registerFontkit(fontkit);
  // Nhúng trọn phông (đã thu gọn sẵn): chế độ subset của pdf-lib làm mất chữ. Chỉ nhúng kiểu chữ có dùng.
  const files = await loadFaces(), fonts = [];
  fonts.use = async i => { if (!fonts[i]) { const font = await doc.embedFont(files[i], { subset: false }); fonts[i] = { font, chars: new Set(font.getCharacterSet()) }; } };
  await { docx: word, xlsx: excel, txt: plain }[ext](doc, fonts, buf, opt);
  if (!doc.getPageCount()) throw new Error('Tệp không có nội dung để chuyển.');
  return { bytes: await doc.save(), pages: doc.getPageCount() };
};
}
