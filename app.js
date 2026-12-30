{
const $ = id => document.getElementById(id);
const items = []; // {id, kind:'img'|'pdf', name, src|blob, rot, quad, filter, out, pages}
const urls = new Map();
let dl = null, result = null, embedded = false, saving, tick;
try { embedded = window.top !== window; } catch { embedded = true; }
if (window.claude?.use) { embedded = true; window.claude.use('downloads').then(d => dl = d); }

const FULL = () => [[0, 0], [1, 0], [1, 1], [0, 1]];
const MAX = 2600, uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const stem = n => n.replace(/\.[^.]+$/, '');
const day = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `Tai-lieu-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

function busy(t) { $('busy').hidden = !t; if (t) $('busy').querySelector('span').textContent = t; return new Promise(r => setTimeout(r, 30)); }
function toast(t, undo, label = 'Hoàn tác') {
  const [s, b] = $('toast').children;
  s.textContent = t; b.hidden = !undo; b.textContent = label; b.onclick = () => { undo(); $('toast').hidden = true; };
  $('toast').hidden = false; clearTimeout(tick); tick = setTimeout(() => $('toast').hidden = true, 6000);
}

// ---------- Bản nháp lưu trong máy
const db = new Promise(ok => { try { const r = indexedDB.open('sang-pdf', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); } catch { ok(null); } });
function keep() {
  clearTimeout(saving);
  saving = setTimeout(async () => {
    const d = await db; if (!d) return;
    try { d.transaction('kv', 'readwrite').objectStore('kv').put({ items: items.map(i => ({ ...i })), name: $('name').value, opt: Object.fromEntries(OPTS.map(k => [k, $(k).value])) }, 'draft'); } catch {}
  }, 300);
}
const OPTS = ['paper', 'margin', 'quality', 'dots'];

// ---------- Xử lý ảnh
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const ctx = c => c.getContext('2d', { willReadFrequently: true });
const toJpeg = (c, q) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('Máy không đủ bộ nhớ để xử lý ảnh này.')), 'image/jpeg', q));
const free = c => { c.width = c.height = 0; };
async function decode(blob) {
  const u = URL.createObjectURL(blob), im = new Image();
  im.src = u;
  try { await im.decode(); } catch { throw new Error('Không đọc được ảnh này.'); } finally { setTimeout(() => URL.revokeObjectURL(u), 5000); }
  return im;
}
function drawTurned(im, rot, max) {
  const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), w = im.naturalWidth * k, h = im.naturalHeight * k;
  const c = rot % 2 ? canvas(h, w) : canvas(w, h), x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.translate(c.width / 2, c.height / 2); x.rotate(rot * Math.PI / 2); x.drawImage(im, -w / 2, -h / 2, w, h);
  return c;
}
const pixels = c => ctx(c).getImageData(0, 0, c.width, c.height);
const shrink = (c, max) => { const k = Math.min(1, max / Math.max(c.width, c.height)), s = canvas(c.width * k, c.height * k); ctx(s).drawImage(c, 0, 0, s.width, s.height); const d = pixels(s); free(s); return d; };
const toCanvas = im => { const c = canvas(im.width, im.height); ctx(c).putImageData(im instanceof ImageData ? im : new ImageData(im.data, im.width, im.height), 0, 0); return c; };
// Tự nhận mép giấy; không đủ chắc chắn thì trả về null để giữ nguyên ảnh
function paperQuad(c) {
  let q = null; try { q = findPaper(shrink(c, 360)); } catch (e) { console.error(e); }
  return q && q.score > .55 ? q.map(p => [...p]) : null;
}
async function bake(it) {
  const im = await decode(it.src), t = drawTurned(im, it.rot, MAX), small = shrink(t, 360), src = pixels(t); free(t);
  const flat = straighten(src, small, it.quad, !!it.flat), c = toCanvas(it.filter === 'none' ? flat : cleanUp(flat, it.filter, !!it.flat));
  it.out = await toJpeg(c, .88); it.w = c.width; it.h = c.height; free(c);
  URL.revokeObjectURL(urls.get(it.id)); urls.delete(it.id);
}

// ---------- Thêm tệp
async function add(files) {
  const fails = [];
  let n = 0, cut = 0;
  for (const f of files) {
    n++;
    await busy(files.length > 1 ? `Đang thêm ${n}/${files.length}` : 'Đang thêm…');
    try {
      const ext = (f.name.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
      if (f.type.startsWith('image/') || /^(jpe?g|png|heic|heif|webp|gif|bmp)$/.test(ext)) {
        const im = await decode(f), c = drawTurned(im, 0, MAX), quad = paperQuad(c) || f.quad, src = await toJpeg(c, .92); free(c);
        const it = { id: uid(), kind: 'img', name: f.name, src, rot: 0, quad: quad || FULL(), filter: quad ? 'doc' : 'none', flat: !!quad };
        if (quad) cut++;
        await bake(it); items.push(it);
      } else if (ext === 'pdf' || f.type === 'application/pdf') {
        let d;
        try { d = await PDFLib.PDFDocument.load(await f.arrayBuffer()); } catch (e) { throw new Error(/encrypt/i.test(e.message) ? 'PDF có mật khẩu hoặc bị khóa, chưa gộp được.' : 'Tệp PDF bị hỏng.'); }
        items.push({ id: uid(), kind: 'pdf', name: f.name, blob: new Blob([await f.arrayBuffer()], { type: 'application/pdf' }), pages: d.getPageCount() });
      } else if (['docx', 'xlsx', 'txt'].includes(ext)) {
        await busy(`Đang chuyển ${f.name}`);
        const r = await officeToPdf(await f.arrayBuffer(), ext, { dots: !!$('dots').value, pageW: 595.28, pageH: 841.89 });
        items.push({ id: uid(), kind: 'pdf', name: f.name, blob: new Blob([r.bytes], { type: 'application/pdf' }), pages: r.pages });
      } else if (ext === 'doc' || ext === 'xls') throw new Error(`Tệp .${ext} đời cũ chưa hỗ trợ. Hãy lưu lại thành .${ext}x.`);
      else throw new Error('Loại tệp này chưa hỗ trợ.');
      if (items.length === 1 && !$('name').dataset.typed) $('name').value = items[0].kind === 'pdf' ? stem(f.name) : day();
    } catch (e) { console.error(e); fails.push(`${f.name}: ${/[à-ỹđ]/i.test(e.message) ? e.message : 'Không đọc được nội dung tệp.'}`); }
  }
  busy(); draw(); keep();
  if (fails.length) toast(fails.join(' '));
  else if (cut) toast(`Đã cắt, làm phẳng và xóa nền ${cut} ảnh. Chạm vào ảnh để chỉnh lại.`);
}
for (const id of ['in-cam', 'in-lib', 'in-file']) $(id).onchange = e => { const f = [...(id === 'in-cam' ? camStop() : []), ...e.target.files]; e.target.value = ''; if (f.length) add(f); };
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files.length) add([...e.dataTransfer.files]); });

// ---------- Danh sách trang
const ic = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
function draw() {
  document.body.classList.toggle('empty', !items.length);
  $('pages').replaceChildren(...items.map((it, i) => {
    const li = document.createElement('li'), face = document.createElement(it.kind === 'img' ? 'button' : 'div');
    face.className = 'face' + (it.kind === 'img' ? '' : ' file');
    if (it.kind === 'img') {
      if (!urls.has(it.id)) urls.set(it.id, URL.createObjectURL(it.out));
      const im = new Image(); im.src = urls.get(it.id); im.alt = ''; face.append(im);
      face.setAttribute('aria-label', `Chỉnh ảnh ${i + 1}`); face.onclick = () => openEdit(it);
    } else {
      const b = document.createElement('b'), s = document.createElement('span'), p = document.createElement('span');
      b.textContent = (it.name.match(/\.([^.]+)$/)?.[1] || 'pdf').toUpperCase(); s.textContent = stem(it.name); p.textContent = `${it.pages} trang`;
      face.append(b, s, p);
    }
    const acts = document.createElement('div'); acts.className = 'acts';
    acts.innerHTML = `<button aria-label="Chuyển mục ${i + 1} lên trước" ${i ? '' : 'disabled'}>${ic('M15 5l-7 7 7 7')}</button><span>${i + 1}</span><button aria-label="Chuyển mục ${i + 1} ra sau" ${i < items.length - 1 ? '' : 'disabled'}>${ic('M9 5l7 7-7 7')}</button><button aria-label="Xóa mục ${i + 1}">${ic('M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13')}</button>`;
    const [l, r, x] = acts.querySelectorAll('button');
    const move = d => { items.splice(i + d, 0, items.splice(i, 1)[0]); draw(); keep(); $('pages').children[i + d].querySelectorAll('.acts button')[d < 0 ? 0 : 1].focus({ preventScroll: true }); };
    l.onclick = () => move(-1); r.onclick = () => move(1);
    x.onclick = () => { items.splice(i, 1); draw(); keep(); toast('Đã xóa một mục.', () => { items.splice(i, 0, it); draw(); keep(); }); };
    li.append(face, acts); return li;
  }));
}
$('clear').onclick = () => { const old = items.splice(0); draw(); keep(); toast('Đã xóa hết.', () => { items.push(...old); draw(); keep(); }); };

// ---------- Chỉnh ảnh
let ed = null;
const grips = ['trên trái', 'trên phải', 'dưới phải', 'dưới trái'].map((n, i) => {
  const b = document.createElement('button'); b.className = 'grip'; b.setAttribute('aria-label', `Góc ${n}, dùng phím mũi tên để dời`); $('fit').append(b);
  const set = (x, y) => { ed.quad[i] = [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))]; quadDraw(); };
  b.onpointerdown = e => { b.setPointerCapture(e.pointerId); e.preventDefault(); };
  b.onpointermove = e => { if (!b.hasPointerCapture(e.pointerId)) return; const r = $('fit').getBoundingClientRect(); set((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); };
  b.onkeydown = e => { const d = { ArrowLeft: [-.01, 0], ArrowRight: [.01, 0], ArrowUp: [0, -.01], ArrowDown: [0, .01] }[e.key]; if (d) { e.preventDefault(); set(ed.quad[i][0] + d[0], ed.quad[i][1] + d[1]); } };
  return b;
});
function quadDraw() {
  const q = ed.quad.map(p => p.join(' '));
  $('crop').querySelector('polygon').setAttribute('points', q.join(' '));
  $('crop').querySelector('path').setAttribute('d', `M0 0H1V1H0ZM${q.join('L')}Z`);
  grips.forEach((b, i) => { b.style.left = ed.quad[i][0] * 100 + '%'; b.style.top = ed.quad[i][1] * 100 + '%'; });
}
function stageDraw() {
  let c = drawTurned(ed.im, ed.rot, 1100); const cv = $('cv');
  if (ed.filter !== 'none') { const d = cleanUp(pixels(c), ed.filter, false); ctx(c).putImageData(d, 0, 0); }
  cv.width = c.width; cv.height = c.height; cv.getContext('2d').drawImage(c, 0, 0); free(c); fit(); quadDraw();
  for (const b of document.querySelectorAll('.seg button')) b.setAttribute('aria-pressed', b.dataset.f === ed.filter);
}
function fit() {
  if (!ed) return;
  const s = $('stage'), k = Math.min((s.clientWidth - 48) / $('cv').width, (s.clientHeight - 48) / $('cv').height);
  $('fit').style.width = $('cv').width * k + 'px'; $('fit').style.height = $('cv').height * k + 'px';
}
const stageRO = new ResizeObserver(fit); stageRO.observe($('stage'));
async function openEdit(it) {
  try { ed = { it, im: await decode(it.src), rot: it.rot, quad: it.quad.map(p => [...p]), filter: it.filter }; $('e-flat').checked = !!it.flat; } catch (e) { return toast(e.message); }
  $('e-note').textContent = 'Kéo bốn góc vào mép tờ giấy để cắt và nắn thẳng.';
  $('e-all').checked = false; $('edit').showModal(); stageDraw();
}
for (const b of document.querySelectorAll('.seg button')) b.onclick = () => { ed.filter = b.dataset.f; if (ed.filter !== 'none') $('e-flat').checked = true; stageDraw(); };
$('e-rot').onclick = () => { ed.rot = (ed.rot + 1) % 4; const q = ed.quad.map(([x, y]) => [1 - y, x]); ed.quad = [q[3], q[0], q[1], q[2]]; stageDraw(); };
$('e-auto').onclick = () => {
  const c = drawTurned(ed.im, ed.rot, 1100), q = paperQuad(c); free(c);
  $('e-note').textContent = q ? 'Đã nhận mép giấy. Kéo góc nếu cần chỉnh thêm.' : 'Không nhận rõ mép giấy. Hãy kéo bốn góc bằng tay.';
  if (q) { ed.quad = q; $('e-flat').checked = true; quadDraw(); }
};
$('e-reset').onclick = () => { ed.quad = FULL(); quadDraw(); };
$('e-cancel').onclick = () => $('edit').close();
$('edit').onclose = () => { ed = null; };
$('e-done').onclick = async () => {
  const { it, rot, quad, filter } = ed, all = $('e-all').checked, flat = $('e-flat').checked;
  // Bốn góc phải tạo thành hình lồi, nếu không ảnh sẽ bị xoắn
  const ok = quad.every((p, i) => { const a = quad[(i + 1) % 4], b = quad[(i + 2) % 4]; return (a[0] - p[0]) * (b[1] - a[1]) - (a[1] - p[1]) * (b[0] - a[0]) > .0005; });
  $('edit').close();
  if (!ok) return toast('Bốn góc bị chéo nhau nên chưa cắt được. Hãy kéo lại.');
  Object.assign(it, { rot, quad, filter, flat });
  const todo = items.filter(x => x === it || (all && x.kind === 'img' && x.filter !== filter));
  try { for (const [i, x] of todo.entries()) { await busy(todo.length > 1 ? `Đang chỉnh ${i + 1}/${todo.length}` : 'Đang chỉnh…'); x.filter = filter; await bake(x); } } catch (e) { toast(e.message); }
  busy(); draw(); keep();
};

// ---------- Camera nhận góc trực tiếp
let cam = null, eye;
const look = data => new Promise(ok => { // tìm mép trong Worker cho hình không giật, không có thì chạy tại chỗ
  if (eye === undefined) try { eye = new Worker('scan.js'); eye.onerror = () => { eye = null; }; } catch { eye = null; }
  const here = () => { const q = findPaper(data); ok(q && { quad: q.map(p => [...p]), score: q.score }); };
  if (!eye) return here();
  const t = setTimeout(() => { eye = null; here(); }, 4000);
  eye.onmessage = e => { clearTimeout(t); ok(e.data); };
  eye.postMessage(data);
});
const hint = t => { if ($('c-hint').textContent !== t) $('c-hint').textContent = t; };
function camFit() {
  const v = $('c-video'), s = $('c-stage'); if (!v.videoWidth) return;
  const k = Math.min(s.clientWidth / v.videoWidth, s.clientHeight / v.videoHeight);
  $('c-fit').style.width = v.videoWidth * k + 'px'; $('c-fit').style.height = v.videoHeight * k + 'px';
}
const camRO = new ResizeObserver(camFit); camRO.observe($('c-stage'));
async function camStart() {
  const me = cam; hint('Đang mở camera…');
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('none');
    const st = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
    if (cam !== me) return st.getTracks().forEach(t => t.stop());
    me.stream = st; $('c-video').srcObject = st; await $('c-video').play(); camFit(); $('c-shoot').disabled = false; camLoop(me);
  } catch (e) { console.error(e); if (cam === me) hint('Chưa mở được camera ở đây. Hãy cho phép dùng camera, hoặc bấm “Camera iPhone” bên dưới.'); }
}
async function camLoop(me) {
  const v = $('c-video'); let last = null, still = 0;
  while (cam === me && me.stream?.active) {
    if (v.videoWidth && !document.hidden) {
      const s = canvas(v.videoWidth * 320 / Math.max(v.videoWidth, v.videoHeight), v.videoHeight * 320 / Math.max(v.videoWidth, v.videoHeight));
      ctx(s).drawImage(v, 0, 0, s.width, s.height); const d = pixels(s); free(s);
      const r = await look(d); if (cam !== me) return;
      const q = r && r.score > .55 ? r.quad : null, gap = q && last ? Math.max(...q.map((p, i) => Math.hypot(p[0] - last[i][0], p[1] - last[i][1]))) : 1;
      me.quad = q; $('c-poly').setAttribute('points', q ? q.map(p => p.join(' ')).join(' ') : '');
      still = q && gap < .02 ? still + 1 : 0; last = q;
      if (!q || (me.shot && Math.max(...q.map((p, i) => Math.hypot(p[0] - me.shot[i][0], p[1] - me.shot[i][1]))) > .12)) me.shot = null; // đã đổi tờ khác
      $('c-poly').classList.toggle('ok', still > 1);
      hint(!q ? 'Đưa cả tờ giấy vào khung, nền sẫm màu là tốt nhất' : me.shot ? 'Đã chụp. Đổi sang tờ khác hoặc bấm Xong' : $('c-auto').checked ? 'Đã nhận bốn góc, giữ yên máy…' : 'Đã nhận bốn góc, bấm nút tròn để chụp');
      if (still >= 4 && !me.shot && $('c-auto').checked) await camShoot();
    }
    await new Promise(r => setTimeout(r, 180));
  }
}
async function camShoot() {
  const v = $('c-video'), me = cam; if (!me || me.busy || !v.videoWidth) return;
  me.busy = true;
  try {
    const c = canvas(v.videoWidth, v.videoHeight), quad = me.quad; c.getContext('2d').drawImage(v, 0, 0);
    $('c-fit').classList.remove('flash'); void $('c-fit').offsetWidth; $('c-fit').classList.add('flash');
    me.shot = quad || FULL();
    const f = new File([await toJpeg(c, .93)], `Trang-${me.shots.length + 1}.jpg`, { type: 'image/jpeg' }); free(c);
    f.quad = quad; me.shots.push(f); $('c-done').textContent = `Xong (${me.shots.length})`;
  } catch (e) { hint(e.message); }
  me.busy = false;
}
function camStop() { const m = cam; cam = null; m?.stream?.getTracks().forEach(t => t.stop()); $('c-video').srcObject = null; $('c-poly').setAttribute('points', ''); if ($('cam').open) $('cam').close(); return m?.shots || []; }
$('open-cam').onclick = () => { cam = { shots: [] }; $('c-done').textContent = 'Xong'; $('c-shoot').disabled = true; $('cam').showModal(); camStart(); };
$('c-shoot').onclick = camShoot;
$('c-done').onclick = () => { const f = camStop(); if (f.length) add(f); };
$('cam').addEventListener('cancel', e => { e.preventDefault(); $('c-done').click(); });
try { $('c-auto').checked = localStorage.getItem('auto') !== 'no'; } catch {}
$('c-auto').onchange = () => { try { localStorage.setItem('auto', $('c-auto').checked ? 'yes' : 'no'); } catch {} };
document.addEventListener('visibilitychange', () => { if (!document.hidden && cam && cam.stream && !cam.stream.active) camStart(); }); // iPhone tắt camera khi rời ứng dụng

// ---------- Tạo PDF
const PAPER = { a4: [595.28, 841.89], a5: [419.53, 595.28], letter: [612, 792] };
async function build() {
  const { PDFDocument } = PDFLib, doc = await PDFDocument.create(), low = $('quality').value === 'low', m = +$('margin').value;
  for (const [i, it] of items.entries()) {
    await busy(`Đang tạo PDF ${i + 1}/${items.length}`);
    if (it.kind === 'pdf') { const s = await PDFDocument.load(await it.blob.arrayBuffer()); for (const p of await doc.copyPages(s, s.getPageIndices())) doc.addPage(p); continue; }
    let b = it.out;
    if (low) { const c = drawTurned(await decode(it.out), 0, 1500); b = await toJpeg(c, .62); free(c); }
    const pic = await doc.embedJpg(await b.arrayBuffer());
    let [W, H] = PAPER[$('paper').value] || [];
    if (!W) { const k = 595.28 / Math.min(pic.width, pic.height); W = pic.width * k + 2 * m; H = pic.height * k + 2 * m; }
    else if (pic.width > pic.height) [W, H] = [H, W];
    const k = Math.min((W - 2 * m) / pic.width, (H - 2 * m) / pic.height), w = pic.width * k, h = pic.height * k;
    doc.addPage([W, H]).drawImage(pic, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
  }
  doc.setCreator('Sang PDF'); doc.setTitle($('name').value.trim() || day());
  return { bytes: await doc.save(), pages: doc.getPageCount() };
}
$('make').onclick = async () => {
  try {
    const r = await build(), name = ($('name').value.trim().replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]+/g, '-') || day()) + '.pdf';
    result = { name, blob: new Blob([r.bytes], { type: 'application/pdf' }) };
    const kb = r.bytes.length / 1024;
    $('d-info').textContent = `${name}, ${r.pages} trang, ${kb < 1000 ? Math.ceil(kb) + '\u00a0KB' : (kb / 1024).toFixed(1).replace('.', ',') + '\u00a0MB'}`;
    $('d-err').textContent = ''; busy(); $('done').showModal();
  } catch (e) { console.error(e); busy(); toast('Chưa tạo được PDF. Hãy thử chọn chất lượng nhẹ hoặc bớt trang.'); }
};
$('save').onclick = async () => {
  const { name, blob } = result, file = new File([blob], name, { type: 'application/pdf' });
  $('d-err').textContent = '';
  try {
    if (dl) await dl.save({ filename: name, data: blob });
    else if (embedded) throw new Error('embedded');
    else if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
  } catch (e) {
    if (e?.name === 'AbortError' || e?.code === 'declined') return;
    console.error(e);
    $('d-err').textContent = 'Tệp chưa được lưu. Bấm lại để thử lần nữa. Nếu vẫn không được, hãy mở trang này bằng Safari.';
  }
};
$('d-close').onclick = () => $('done').close();

// ---------- Khởi động
$('name').oninput = () => { $('name').dataset.typed = 1; keep(); };
for (const k of OPTS) $(k).onchange = keep;
$('install-no').onclick = () => { $('install').hidden = true; try { localStorage.setItem('install', 'no'); } catch {} };
let seen; try { seen = localStorage.getItem('install'); } catch {}
if (!embedded && !seen && /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone) $('install').hidden = false;
if (!embedded && 'serviceWorker' in navigator) {
  const sw = navigator.serviceWorker, had = !!sw.controller;
  sw.register('sw.js', { updateViaCache: 'none' }).then(r => {
    // iPhone thường mở lại ứng dụng từ nền mà không tải lại trang, nên phải tự hỏi bản mới
    document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}); });
  }).catch(() => {});
  sw.addEventListener('controllerchange', () => {
    if (!had) return;
    if (!items.length && !cam && $('busy').hidden) location.reload();
    else { toast('Đã có bản mới.', () => location.reload(), 'Cập nhật'); clearTimeout(tick); }
  });
}
$('name').value = day();
(async () => {
  const d = await db; if (!d) return;
  const r = d.transaction('kv').objectStore('kv').get('draft');
  r.onsuccess = () => {
    const s = r.result; if (!s || items.length) return;
    for (const k of OPTS) if (s.opt?.[k] !== undefined) $(k).value = s.opt[k];
    if (s.items.length) { items.push(...s.items); $('name').value = s.name || day(); }
    draw();
  };
})();
}
