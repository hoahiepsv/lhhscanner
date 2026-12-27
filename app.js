/* LHH SCANNER - ứng dụng. Tác giả: Lê Hòa Hiệp - 0983.676.470 */
(() => {
'use strict';
const $ = id => document.getElementById(id), wait = ms => new Promise(r => setTimeout(r, ms));
const FULL = [[0, 0], [1, 0], [1, 1], [0, 1]], copy = q => q.map(p => p.slice());
const FNAME = [['net', 'Nét màu'], ['sang', 'Trắng sáng'], ['bong', 'Xóa bóng'], ['muc', 'Đậm mực'], ['xam', 'Xám'], ['bw', 'Đen trắng'], ['anh', 'Ảnh chụp'], ['goc', 'Ảnh gốc']];
const native = window.LHHNative && window.LHHNative.ready ? window.LHHNative : null;
const inClaude = !!(window.claude && window.claude.use);
let downloads = null; if (inClaude) window.claude.use('downloads').then(d => { downloads = d; }).catch(() => {});
$('logo').src = window.LHH_LOGO || 'icon.png';

/* ---------- Lõi xử lý chạy ở luồng riêng ---------- */
const core = LHHCore();
const run = (cmd, a) => cmd === 'detect' ? core.detect(a.px, a.w, a.h, a.fast) : cmd === 'refine' ? core.refine(a.px, a.w, a.h, a.quad) : cmd === 'filter' ? core.filter(a.px, a.w, a.h, a.o) : core.render(a.px, a.w, a.h, a.o);
function makeWorker() {
  let w = null, n = 0; const wait = new Map();
  try {
    const src = `const core=(${LHHCore})();const run=${run};onmessage=e=>{const{id,cmd,a}=e.data;try{const r=run(cmd,a);const b=r.px?r.px.buffer:r.buffer;postMessage({id,r},b?[b]:[])}catch(x){postMessage({id,err:String(x)})}}`;
    w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    w.onmessage = e => { const { id, r, err } = e.data, p = wait.get(id); if (!p) return; wait.delete(id); err ? p.no(Error(err)) : p.ok(r); };
    w.onerror = () => { w = null; for (const p of wait.values()) p.no(Error('worker')); wait.clear(); };
  } catch (e) { w = null; }
  const f = (cmd, a, give) => w ? new Promise((ok, no) => { wait.set(++n, { ok, no }); w.postMessage({ id: n, cmd, a }, give ? [a.px.buffer] : []); }) : Promise.resolve().then(() => run(cmd, a)); f.load = () => wait.size; return f;
}
const CPU = navigator.hardwareConcurrency || 4, POOL = Math.max(1, Math.min(4, CPU - 1, (navigator.deviceMemory || 4) >= 4 ? 4 : 2)), team = []; // nhiều luồng, tạo dần khi cần
const work = (cmd, a, give) => { let w = team.find(t => !t.load()); if (!w) { if (team.length < POOL) team.push(w = makeWorker()); else w = team.reduce((x, y) => y.load() < x.load() ? y : x); } return w(cmd, a, give); };
const live = makeWorker();
/* GPU: tự tạo lại nếu hệ thống thu hồi; máy không hỗ trợ thì dùng CPU */
let gpuO = null, gpuFail = 0; const gpu = () => { if (gpuFail > 2) return null; if (!gpuO || gpuO.lost()) { gpuO = null; try { gpuO = LHHGpu(core); } catch (e) { /* CPU */ } if (!gpuO) gpuFail = 9; } return gpuO; };
const gpuErr = () => { gpuFail++; gpuO = null; };

/* ---------- Ảnh ---------- */
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const ctx2 = c => c.getContext('2d', { willReadFrequently: true });
async function decode(blob) {
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch (e) { /* thử cách khác */ }
  const u = URL.createObjectURL(blob), i = new Image(); i.src = u;
  try { await i.decode(); return i; } finally { setTimeout(() => URL.revokeObjectURL(u), 4000); }
}
function pixels(im, max) { // ImageData với cạnh dài tối đa max
  const W = im.naturalWidth || im.width, H = im.naturalHeight || im.height, s = Math.min(1, max / Math.max(W, H), Math.sqrt(16e6 / (W * H)));
  const c = canvas(Math.max(1, Math.round(W * s)), Math.max(1, Math.round(H * s))), x = ctx2(c); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height); c.width = c.height = 0; return d;
}
const norm = (q, w, h) => q.map(p => [p[0] / w, p[1] / h]), px4 = (q, w, h) => q.map(p => [p[0] * w, p[1] * h]);
async function findQuad(im) { // im: nguồn đã mở bằng open()
  const s = shrink(im, 400), W = s.width, H = s.height, m = shrink(im, 1400), d = await work('detect', { px: s.data, w: W, h: H }, true);
  if (!d.found) return { quad: copy(FULL), found: false };
  const q = await work('refine', { px: m.data, w: m.width, h: m.height, quad: px4(norm(d.quad, W, H), m.width, m.height) }, true);
  return { quad: norm(q, m.width, m.height), found: true };
}
/* Nguồn ảnh: giữ ảnh đã giải nén và bản trên GPU để các bước sau dùng lại */
const open = bm => ({ bm, tex: null, g: null, free() { if (this.tex && this.g === gpuO && this.g) this.tex.free(); this.tex = null; if (this.bm?.close) this.bm.close(); this.bm = null; } });
function onGpu(im) { const g = gpu(); if (!g) return null; if (im.g !== g) { im.tex = g.upload(im.bm); im.g = g; } return g; }
function shrink(im, max) { try { const g = onGpu(im); if (g) return g.shrink(im.tex, max); } catch (e) { gpuErr(); } return pixels(im.bm, max); }
const opts = (p, max) => ({ quad: p.quad, filter: p.filter, bright: p.bright, contrast: p.contrast, sharp: p.sharp, rot: p.rot, paper: p.paper, max });
const quadScale = p => { const q = p.quad; return Math.max(0.15, Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]), Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1])); };
async function renderTo(im, o, use) { // use(canvas) phải lấy nội dung ngay khi được gọi
  try { const g = onGpu(im); if (g) { const c = g.render(im.tex, o); return await use(c); } } catch (e) { if (e?.name === 'SecurityError') throw e; gpuErr(); }
  const d = pixels(im.bm, Math.min(4600, o.max / quadScale(o) * 1.15)), c = toCanvas(await work('render', { px: d.data, w: d.width, h: d.height, o }, true)); try { return await use(c); } finally { c.width = c.height = 0; }
}
function toCanvas(r) { const c = canvas(r.w, r.h); c.getContext('2d').putImageData(new ImageData(r.px, r.w, r.h), 0, 0); return c; }
const toBlob = (c, type, q) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(Error('blob')), type, q));
function limiter(n) { let run = 0; const q = [], next = () => { if (run >= n || !q.length) return; run++; const [f, ok, no] = q.shift(); f().then(ok, no).finally(() => { run--; next(); }); }; return f => new Promise((ok, no) => { q.push([f, ok, no]); next(); }); }
const lane = limiter((navigator.deviceMemory || 4) >= 4 ? 3 : 2);

/* ---------- Lưu tạm trên máy để mở lại vẫn còn ---------- */
let db = null;
const dbReady = new Promise(ok => { try { const r = indexedDB.open('lhh-scaner', 1); r.onupgradeneeded = () => r.result.createObjectStore('pages', { keyPath: 'id' }); r.onsuccess = () => { db = r.result; ok(); }; r.onerror = () => ok(); setTimeout(ok, 2500); } catch (e) { ok(); } });
const tx = f => { if (!db) return; try { f(db.transaction('pages', 'readwrite').objectStore('pages')); } catch (e) { /* bộ nhớ không dùng được: vẫn chạy bình thường */ } };
const store = p => tx(s => { const { url, undo, busy, ready, cache, ...o } = p; o.order = pages.indexOf(p); s.put(o); });
const storeAll = () => pages.forEach(store);
const pref = { get: (k, d) => { try { return localStorage.getItem('lhh-' + k) ?? d; } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem('lhh-' + k, v); } catch (e) { /* bỏ qua */ } } };

/* ---------- Danh sách trang ---------- */
let pages = [];
async function thumb(p, im) { const own = !im; if (own) im = open(await decode(p.blob)); try { const b = await renderTo(im, opts(p, 460), c => toBlob(c, 'image/jpeg', 0.85)); if (p.url) URL.revokeObjectURL(p.url); p.thumb = b; p.url = URL.createObjectURL(b); } finally { if (own) im.free(); } }
/* Trang hiện ngay trong danh sách, xử lý song song phía sau. src: file ảnh hoặc canvas vừa chụp */
function addPage(src) {
  const p = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), blob: src instanceof Blob ? src : null, quad: copy(FULL), found: true, rot: 0, filter: pref.get('filter', 'net'), bright: 0, contrast: 0, sharp: 0, paper: 'auto', undo: [], busy: true }; pages.push(p);
  p.ready = lane(async () => {
    const enc = p.blob ? null : toBlob(src, 'image/jpeg', 0.95), im = open(p.blob ? await decode(p.blob) : src);
    try { const f = await findQuad(im); p.quad = f.quad; p.found = f.found; await thumb(p, im); if (enc) p.blob = await enc; } finally { im.free(); if (enc) src.width = src.height = 0; }
    p.busy = false; if (pages.includes(p)) store(p);
  }).catch(e => { p.fail = true; pages = pages.filter(x => x !== p); throw e; }).finally(() => { drawSoon(); idle(); });
  p.ready.catch(() => {}); return p;
}
let dq = 0; const drawSoon = () => { if (!dq) dq = requestAnimationFrame(() => { dq = 0; if ($('ed-v').hidden && $('cam-v').hidden && dragI < 0) draw(); }); };
async function addFiles(list) {
  const fs = [...list].filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|bmp|gif)$/i.test(f.name)); let bad = [], n = 0;
  if (!fs.length) { if (list.length) toast('Hãy chọn file ảnh như JPG hoặc PNG.'); return; }
  const L = fs.map(f => [f, addPage(f)]); draw(); await Promise.all(L.map(([f, p]) => p.ready.catch(() => bad.push(f.name)))); n = L.length - bad.length;
  if (bad.length) toast(`Không mở được: ${bad.slice(0, 2).join(', ')}${bad.length > 2 ? ` và ${bad.length - 2} file khác` : ''}. Hãy đổi sang JPG hoặc PNG.`);
  if (fs.length === 1 && n === 1 && !onClose) openEd(pages.indexOf(L[0][1]));
}
const icon = n => `<svg class="i"><use href="#i-${n}"/></svg>`;
function draw() {
  const n = pages.length, s = pages.filter(p => p.sel).length;
  $('hero').hidden = n > 0; $('foot').hidden = n > 0; $('lib').hidden = $('dock').hidden = !n;
  $('count').textContent = s ? `Đã chọn ${s}/${n} trang` : `${n} trang`; $('exl').textContent = s ? `Xuất ${s}` : 'Xuất'; $('selall').textContent = s === n ? 'Bỏ chọn' : 'Chọn tất cả'; $('clear').textContent = s ? `Xóa ${s} trang` : 'Xóa hết';
  $('grid').innerHTML = pages.map((p, i) => `<div class="pg" draggable="true" data-i="${i}"><button class="im" data-a="open" aria-label="Chỉnh trang ${i + 1}">${p.url ? `<img src="${p.url}" alt="Trang ${i + 1}" draggable="false">` : '<span class="wait">Đang cắt…</span>'}</button><button class="ck" data-a="sel" aria-pressed="${!!p.sel}" aria-label="Chọn trang ${i + 1}"><span>${icon('ok')}</span></button>${p.found ? '' : '<div class="warn">Chưa thấy góc, bấm để chỉnh</div>'}<div class="ft"><button data-a="l" aria-label="Chuyển lên trước" ${i ? '' : 'disabled'}>${icon('l')}</button><b>${i + 1}</b><button data-a="r" aria-label="Chuyển ra sau" ${i < n - 1 ? '' : 'disabled'}>${icon('r')}</button><button data-a="del" aria-label="Xóa trang ${i + 1}">${icon('del')}</button></div></div>`).join('');
}
function move(a, b) { if (b < 0 || b >= pages.length || a === b) return; pages.splice(b, 0, pages.splice(a, 1)[0]); storeAll(); draw(); }
function remove(list) {
  const old = pages.slice(); pages = pages.filter(p => !list.includes(p)); list.forEach(p => tx(s => s.delete(p.id))); draw();
  toast(`Đã xóa ${list.length} trang.`, () => { const added = pages.filter(p => !old.includes(p)); pages = old.concat(added); storeAll(); draw(); });
}
$('grid').onclick = e => { const b = e.target.closest('[data-a]'); if (!b) return; const i = +b.closest('.pg').dataset.i, p = pages[i]; if (p.busy && b.dataset.a === 'open') return; ({ open: () => openEd(i), sel: () => { p.sel = !p.sel; draw(); }, l: () => move(i, i - 1), r: () => move(i, i + 1), del: () => remove([p]) })[b.dataset.a](); };
let dragI = -1; const g = $('grid'), cardAt = e => e.target.closest('.pg');
g.ondragstart = e => { const c = cardAt(e); if (!c) return; dragI = +c.dataset.i; c.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); };
g.ondragover = e => { if (dragI < 0) return; e.preventDefault(); g.querySelectorAll('.over').forEach(x => x.classList.remove('over')); const c = cardAt(e); if (c) c.classList.add('over'); };
g.ondrop = e => { const c = cardAt(e); if (dragI >= 0 && c) { e.preventDefault(); move(dragI, +c.dataset.i); } };
g.ondragend = () => { dragI = -1; g.querySelectorAll('.drag,.over').forEach(x => x.classList.remove('drag', 'over')); };
$('selall').onclick = () => { const v = !pages.every(p => p.sel); pages.forEach(p => p.sel = v); draw(); };
$('clear').onclick = () => { const s = pages.filter(p => p.sel); remove(s.length ? s : pages.slice()); };

const pick = () => { $('file').value = ''; $('file').click(); };
$('file').onchange = async e => { if (!$('cam-v').hidden) closeView(); await addFiles(e.target.files); };
$('snap').onchange = async e => { if (!$('cam-v').hidden) closeView(); await addFiles(e.target.files); };
document.querySelectorAll('[data-act]').forEach(b => b.onclick = () => b.dataset.act === 'cam' ? openCam() : pick());
{ let n = 0; const has = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (has(e)) { n++; $('drop').hidden = false; } }); addEventListener('dragleave', e => { if (has(e) && --n <= 0) { n = 0; $('drop').hidden = true; } });
  addEventListener('dragover', e => { if (has(e)) e.preventDefault(); }); addEventListener('drop', e => { if (has(e)) { e.preventDefault(); n = 0; $('drop').hidden = true; if ($('ed-v').hidden && $('cam-v').hidden) addFiles(e.dataTransfer.files); } });
  addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])]; if (f.length && $('ed-v').hidden) addFiles(f); }); }

/* ---------- Thông báo, chuyển màn hình ---------- */
function busy(t, v) { $('busy').hidden = !t; if (t) { $('bt').textContent = t; $('bp').value = v || 0; } }
let tt; function toast(t, undo) { const b = $('toast'); b.firstElementChild.textContent = t; b.lastElementChild.hidden = !undo; b.lastElementChild.onclick = () => { b.hidden = true; undo(); }; b.hidden = false; clearTimeout(tt); tt = setTimeout(() => b.hidden = true, undo ? 7000 : 5000); }
let onClose = null;
function openView(id, close) { $(id).hidden = false; document.body.style.overflow = 'hidden'; onClose = () => { $(id).hidden = true; document.body.style.overflow = ''; onClose = null; close(); }; if (!inClaude) history.pushState({ v: id }, ''); }
function closeView() { if (!onClose) return; if (inClaude) onClose(); else { const f = onClose; f(); history.back(); } }
addEventListener('popstate', () => { if (onClose) onClose(); });

/* ---------- Camera ---------- */
const video = $('video'), ov = $('ov'); let stream = null, track = null, camOn = false, quadL = null, still = 0, armed = true, lastQ = null, shooting = false, peak = 0, focusV = 0, shots = 0, autoOn = false, camSeq = 0;
async function openCam() {
  if (camOn) return; camOn = true; shots = 0; lastQ = null; armed = true; $('dn').textContent = 'Xong'; $('last').hidden = true;
  openView('cam-v', () => { camOn = false; stopCam(); draw(); });
  await startCam(pref.get('cam', ''));
}
function stopCam() { camSeq++; if (stream) stream.getTracks().forEach(t => t.stop()); stream = track = null; video.srcObject = null; quadL = null; onG = false; if (gpuO && !gpuO.lost()) gpuO.endVideo(); }
async function startCam(id) {
  stopCam(); const seq = camSeq; $('nocam').hidden = true; $('hint').textContent = 'Đang mở camera…'; $('hint').hidden = $('meter').hidden = false; $('shot').disabled = true; $('torch').hidden = $('zoom').hidden = true; peak = 0;
  const size = { width: { ideal: 3840 }, height: { ideal: 2160 } };
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(Error(), { name: 'NoApi' });
    let s;
    try { s = await navigator.mediaDevices.getUserMedia({ audio: false, video: id ? { deviceId: { exact: id }, ...size } : { facingMode: { ideal: 'environment' }, ...size } }); }
    catch (e) { if (!id || e.name === 'NotAllowedError') throw e; s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, ...size } }); }
    if (seq !== camSeq || !camOn) { s.getTracks().forEach(t => t.stop()); return; }
    stream = s; track = s.getVideoTracks()[0]; video.srcObject = s; await video.play().catch(() => {});
    track.onended = () => { if (seq === camSeq) noCam('Camera đã ngắt kết nối. Cắm lại hoặc chọn camera khác.'); };
    const cap = track.getCapabilities ? track.getCapabilities() : {}, adv = [];
    if (cap.focusMode?.includes('continuous')) adv.push({ focusMode: 'continuous' }); if (cap.exposureMode?.includes('continuous')) adv.push({ exposureMode: 'continuous' });
    if (adv.length) track.applyConstraints({ advanced: adv }).catch(() => {});
    $('torch').hidden = !cap.torch; $('torch').setAttribute('aria-pressed', 'false');
    if (cap.zoom && cap.zoom.max > cap.zoom.min) { const z = $('zoom'); z.min = cap.zoom.min; z.max = Math.min(cap.zoom.max, 6); z.step = cap.zoom.step || 0.1; z.value = track.getSettings().zoom || cap.zoom.min; z.hidden = false; }
    await listCams(); $('shot').disabled = false; loop(seq);
  } catch (e) {
    if (seq !== camSeq) return; await listCams().catch(() => {});
    noCam({ NotAllowedError: 'Camera chưa được cấp quyền. Hãy cho phép LHH SCANNER dùng camera trong cài đặt, hoặc dùng một trong hai cách dưới đây.', NotFoundError: 'Không tìm thấy camera nào. Hãy cắm webcam, hoặc nạp ảnh có sẵn.', NotReadableError: 'Camera đang được ứng dụng khác sử dụng. Hãy đóng ứng dụng đó rồi chọn lại camera.', NoApi: 'Trình duyệt chỉ mở camera trên trang https. Bạn vẫn chụp được bằng ứng dụng camera của máy.' }[e.name] || 'Không mở được camera này. Hãy chọn camera khác hoặc nạp ảnh.');
  }
}
function noCam(t) { $('nct').textContent = t; $('nocam').hidden = false; $('hint').hidden = $('meter').hidden = true; $('shot').disabled = true; }
async function listCams() {
  const d = (await navigator.mediaDevices.enumerateDevices()).filter(x => x.kind === 'videoinput'), cur = track?.getSettings().deviceId, s = $('devs'); s.textContent = '';
  d.forEach((x, i) => { const o = document.createElement('option'); o.value = x.deviceId; o.textContent = (x.label || `Camera ${i + 1}`).replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)/i, '').replace(/facing back/i, 'sau').replace(/facing front/i, 'trước'); o.selected = x.deviceId === cur; s.append(o); }); s.hidden = !d.length;
}
$('devs').onchange = e => { pref.set('cam', e.target.value); startCam(e.target.value); };
navigator.mediaDevices?.addEventListener?.('devicechange', () => { if (camOn) listCams().catch(() => {}); });
$('torch').onclick = async () => { const on = $('torch').getAttribute('aria-pressed') !== 'true'; try { await track.applyConstraints({ advanced: [{ torch: on }] }); $('torch').setAttribute('aria-pressed', on); } catch (e) { toast('Camera này không bật được đèn.'); } };
$('zoom').oninput = e => track?.applyConstraints({ advanced: [{ zoom: +e.target.value }] }).catch(() => {});
const setAuto = v => { autoOn = v; $('autoc').setAttribute('aria-pressed', v); $('autoc').textContent = v ? 'Tự chụp: bật' : 'Tự chụp: tắt'; still = 0; pref.set('auto', v ? 1 : 0); }; setAuto(pref.get('auto', '0') === '1');
$('autoc').onclick = () => { setAuto(!autoOn); still = 0; armed = true; };
const fit = () => { const W = $('cwrap').clientWidth, H = $('cwrap').clientHeight, w = video.videoWidth || 1, h = video.videoHeight || 1, s = Math.min(W / w, H / h); return { x: (W - w * s) / 2, y: (H - h * s) / 2, w: w * s, h: h * s, W, H }; };
$('cwrap').onclick = async e => { // chạm để lấy nét
  if (!track || e.target.closest('button,input')) return; const r = $('cwrap').getBoundingClientRect(), f = fit(), x = e.clientX - r.left, y = e.clientY - r.top, u = (x - f.x) / f.w, v = (y - f.y) / f.h; if (u < 0 || v < 0 || u > 1 || v > 1) return;
  const b = $('focus'); b.style.left = x + 'px'; b.style.top = y + 'px'; b.hidden = false; setTimeout(() => b.hidden = true, 1100); peak = 0;
  const c = track.getCapabilities ? track.getCapabilities() : {}, a = {}; if (c.pointsOfInterest || 'pointsOfInterest' in (navigator.mediaDevices.getSupportedConstraints?.() || {})) a.pointsOfInterest = [{ x: u, y: v }];
  if (c.focusMode?.includes('single-shot')) a.focusMode = 'single-shot'; else if (c.focusMode?.includes('continuous')) a.focusMode = 'continuous'; if (!Object.keys(a).length) return;
  const t = track; await t.applyConstraints({ advanced: [a] }).catch(() => {}); if (a.focusMode === 'single-shot' && c.focusMode.includes('continuous')) setTimeout(() => t.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {}), 4000);
};
const small = canvas(4, 4), sc = canvas(224, 224); let onG = false; // onG: khung hình hiện tại đang nằm trên GPU
function measure(q) { // đo độ nét ở giữa tài liệu, trên điểm ảnh thật của camera
  const w = video.videoWidth, h = video.videoHeight, cx = q ? (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4 : 0.5, cy = q ? (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4 : 0.5, s = Math.min(w, h, 448); if (onG) try { return core.sharpness(gpuO.crop(cx, cy, s, 224), 224, 224); } catch (e) { onG = false; }
  const x = ctx2(sc);
  x.drawImage(video, Math.max(0, Math.min(w - s, cx * w - s / 2)), Math.max(0, Math.min(h - s, cy * h - s / 2)), s, s, 0, 0, 224, 224); return core.sharpness(x.getImageData(0, 0, 224, 224).data, 224, 224);
}
async function loop(seq) {
  while (camOn && seq === camSeq) {
    const t0 = performance.now(), w = video.videoWidth, h = video.videoHeight;
    if (!w || shooting || document.hidden) { await wait(80); continue; }
    const k = 320 / Math.max(w, h); if (small.width !== Math.round(w * k) || small.height !== Math.round(h * k)) { small.width = Math.round(w * k); small.height = Math.round(h * k); }
    let d = null, g = gpu(); onG = false; if (g) try { d = g.shrink(g.video(video), 320); onG = true; } catch (e) { gpuErr(); }
    if (!d) { const x = ctx2(small); x.drawImage(video, 0, 0, small.width, small.height); d = x.getImageData(0, 0, small.width, small.height); }
    const dw = d.width, dh = d.height, s = measure(quadL); let r; try { r = await live('detect', { px: d.data, w: dw, h: dh, fast: true }, true); } catch (e) { await wait(200); continue; }
    if (seq !== camSeq || shooting) continue;
    const ok = r.score > 0.48, q = ok ? norm(r.quad, dw, dh) : null; let mv = 1;
    if (q && quadL) { mv = Math.max(...q.map((p, i) => Math.hypot(p[0] - quadL[i][0], p[1] - quadL[i][1]))); quadL = mv > 0.12 ? q : quadL.map((p, i) => [p[0] + (q[i][0] - p[0]) * 0.55, p[1] + (q[i][1] - p[1]) * 0.55]); } else quadL = q;
    peak = Math.max(peak * 0.997, s, 0.12); focusV = focusV * 0.5 + 0.5 * Math.min(1, s / peak); const sharpOK = focusV > 0.82;
    $('mb').style.width = Math.round(focusV * 100) + '%'; $('mb').className = sharpOK ? 'ok' : ''; $('mt').textContent = sharpOK ? 'Ảnh đang nét' : 'Đang lấy nét, giữ yên tay';
    still = q && mv < 0.014 ? still + (performance.now() - t0) + 30 : 0;
    if (!armed && (!q || (lastQ && Math.max(...q.map((p, i) => Math.hypot(p[0] - lastQ[i][0], p[1] - lastQ[i][1]))) > 0.07))) armed = true;
    $('hint').textContent = !q ? 'Đưa cả tờ giấy vào khung hình' : !autoOn ? (sharpOK ? 'Đã thấy tài liệu, bấm chụp' : 'Đã thấy tài liệu, chờ lấy nét') : !armed ? 'Đã chụp, đổi sang trang tiếp theo' : 'Giữ yên, đang tự chụp…';
    drawOv(still > 300 && sharpOK);
    if (autoOn && armed && q && sharpOK && still > 450) shoot();
    await wait(Math.max(15, 45 - (performance.now() - t0)));
  }
}
function drawOv(ready) {
  const f = fit(), k = devicePixelRatio || 1, c = ov.getContext('2d'); if (ov.width !== Math.round(f.W * k)) ov.width = Math.round(f.W * k); if (ov.height !== Math.round(f.H * k)) ov.height = Math.round(f.H * k);
  c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, f.W, f.H); if (!quadL) return; const P = quadL.map(p => [f.x + p[0] * f.w, f.y + p[1] * f.h]);
  c.beginPath(); P.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p)); c.closePath(); c.fillStyle = ready ? '#ffffff30' : '#ff5a1f26'; c.fill(); c.lineWidth = 4; c.lineJoin = 'round'; c.strokeStyle = ready ? '#fff' : '#ff5a1f'; c.stroke(); P.forEach(p => { c.beginPath(); c.arc(p[0], p[1], 8, 0, 7); c.fillStyle = '#ff5a1f'; c.fill(); });
}
const setHi = v => { hiRes = v; $('hires').setAttribute('aria-pressed', v); pref.set('hires', v ? 1 : 0); }; let hiRes = false; setHi(pref.get('hires', '0') === '1');
$('hires').onclick = () => { setHi(!hiRes); toast(hiRes ? 'Nét cao: dùng độ phân giải tối đa của máy, mỗi lần chụp lâu hơn.' : 'Chụp nhanh: lấy ngay khung hình đang thấy.'); };
async function grab() {
  const w = video.videoWidth, h = video.videoHeight;
  if (hiRes && window.ImageCapture && track.readyState === 'live') try { // ảnh thật của cảm biến: nét hơn nhưng chậm
    const ic = new ImageCapture(track), c = await Promise.race([ic.getPhotoCapabilities(), wait(800).then(() => null)]);
    if (c?.imageWidth?.max * c?.imageHeight?.max > w * h * 1.3) { const b = await Promise.race([ic.takePhoto({ imageWidth: c.imageWidth.max, imageHeight: c.imageHeight.max }), wait(5000).then(() => null)]); if (b && b.size > 20000) return b; }
  } catch (e) { /* dùng khung video */ }
  let best = canvas(w, h), tmp = null, bs = -1; const n = focusV > 0.88 ? 1 : 3; onG = false; // đang nét thì lấy ngay, chưa nét thì chọn khung tốt nhất trong 3
  for (let i = 0; i < n; i++) { const c = tmp || (i ? canvas(w, h) : best); c.getContext('2d', { alpha: false }).drawImage(video, 0, 0); if (n > 1) { const s = measure(quadL); if (s > bs) { bs = s; tmp = c === best ? null : best; best = c; } else tmp = c; if (i < n - 1) await wait(40); } }
  if (tmp) tmp.width = tmp.height = 0; return best;
}
async function shoot() {
  if (shooting || !track) return; shooting = true; $('shot').disabled = true; lastQ = quadL; armed = false; still = 0;
  try {
    const p = addPage(await grab()); $('cwrap').animate?.([{ opacity: 0.25 }, { opacity: 1 }], 180); navigator.vibrate?.(30); shots++; $('dn').textContent = `Xong (${shots})`;
    p.ready.then(() => { if (!camOn) return; $('last').src = p.url; $('last').hidden = false; if (!p.found) toast('Có ảnh chưa thấy đủ 4 góc. Bạn chỉnh tay sau khi bấm Xong.'); }).catch(() => { shots--; toast('Một ảnh chưa xử lý được. Hãy chụp lại.'); });
  } catch (e) { toast('Chụp chưa được. Hãy thử lại.'); }
  shooting = false; $('shot').disabled = !track;
}
$('shot').onclick = shoot; $('cx').onclick = closeView; $('native').onclick = () => { $('snap').value = ''; $('snap').click(); };
$('done').onclick = () => { const n = shots, p = pages[pages.length - 1]; closeView(); if (n === 1 && p) p.ready?.then(() => { if (!onClose && pages.includes(p)) openEd(pages.indexOf(p)); }).catch(() => {}); };
document.addEventListener('visibilitychange', () => { if (!document.hidden && camOn && track && track.readyState === 'ended') startCam(pref.get('cam', '')); });

/* ---------- Màn hình chỉnh ---------- */
let edI = null, ei = 0, P = null, src = null, srcC = null, tab = 'crop', box = null, esq = 0;
const stage = $('stage'), cv = $('cv'), svg = $('svg');
async function openEd(i, t = 'crop') { if (!pages[i]) return; openView('ed-v', () => { esq++; flush(); if (edI) edI.free(); P = src = srcC = edI = null; draw(); idle(); }); await loadEd(i, t); }
let dirty = false;
function flush() { if (P && dirty) { const p = P; dirty = false; store(p); thumb(p, null).then(() => { store(p); drawSoon(); }).catch(() => {}); } }
async function loadEd(i, t) {
  flush(); const s = ++esq; ei = i; P = pages[i]; if (P.busy) { $('spin').hidden = false; await P.ready.catch(() => {}); if (s !== esq) return; } P.undo = P.undo || []; src = null; $('pos').textContent = `Trang ${i + 1}/${pages.length}`; $('prev').disabled = !i; $('next').disabled = i >= pages.length - 1; $('spin').hidden = false;
  const bm = await decode(P.blob); if (s !== esq) { bm.close?.(); return; } if (edI) edI.free(); edI = open(bm);
  const W = bm.naturalWidth || bm.width, H = bm.naturalHeight || bm.height, k = Math.min(1, 1700 / Math.max(W, H)); src = { width: Math.round(W * k), height: Math.round(H * k) };
  srcC = canvas(src.width, src.height); const x = srcC.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(bm, 0, 0, src.width, src.height); $('spin').hidden = true; setTab(t || tab);
}
function setTab(t) { tab = t; $('t-crop').setAttribute('aria-selected', t === 'crop'); $('t-fil').setAttribute('aria-selected', t !== 'crop'); $('p-crop').style.display = t === 'crop' ? 'contents' : 'none'; $('p-fil').style.display = t === 'crop' ? 'none' : 'contents'; svg.style.display = t === 'crop' ? '' : 'none'; if (!src) return; if (t === 'crop') { $('paper').value = P.paper; layout(); } else { sync(); preview().then(chips); } }
function place(w, h) { const m = tab === 'crop' ? 26 : 12, W = stage.clientWidth, H = stage.clientHeight, s = Math.min((W - 2 * m) / w, (H - 2 * m) / h); box = { x: (W - w * s) / 2, y: (H - h * s) / 2, w: w * s, h: h * s }; cv.style.cssText = `left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px`; }
function layout() { // ảnh gốc theo chiều xoay hiện tại để dễ nhìn
  const r = P.rot, sw = r % 180 ? src.height : src.width, sh = r % 180 ? src.width : src.height; place(sw, sh); cv.width = sw; cv.height = sh; const x = cv.getContext('2d'); x.translate(sw / 2, sh / 2); x.rotate(r * Math.PI / 180); x.drawImage(srcC, -src.width / 2, -src.height / 2); handles();
}
const R = (p, r) => r === 90 ? [1 - p[1], p[0]] : r === 180 ? [1 - p[0], 1 - p[1]] : r === 270 ? [p[1], 1 - p[0]] : p, inv = (p, r) => R(p, (360 - r) % 360);
const scr = p => { const q = R(p, P.rot); return [box.x + q[0] * box.w, box.y + q[1] * box.h]; };
const VN = ['trên trái', 'trên phải', 'dưới phải', 'dưới trái'];
function handles() {
  const q = P.quad.map(scr), f = document.activeElement?.dataset?.c; const mid = i => [(q[i][0] + q[(i + 1) % 4][0]) / 2, (q[i][1] + q[(i + 1) % 4][1]) / 2, Math.atan2(q[(i + 1) % 4][1] - q[i][1], q[(i + 1) % 4][0] - q[i][0]) * 180 / Math.PI];
  const okq = core.convex(q);
  svg.innerHTML = `<path d="M${box.x} ${box.y}h${box.w}v${box.h}h${-box.w}zM${q.map(p => p.join(' ')).join('L')}z" fill="#0f1118a8" fill-rule="evenodd"/><path d="M${q.map(p => p.join(' ')).join('L')}z" fill="none" stroke="${okq ? '#ff5a1f' : '#ff3b6b'}" stroke-width="3" ${okq ? '' : 'stroke-dasharray="8 6"'}/>` + [0, 1, 2, 3].map(i => { const m = mid(i); return `<rect data-e="${i}" x="${m[0] - 15}" y="${m[1] - 5}" width="30" height="10" rx="5" transform="rotate(${m[2]} ${m[0]} ${m[1]})"/>`; }).join('') + q.map((p, i) => `<circle data-c="${i}" cx="${p[0]}" cy="${p[1]}" r="13" tabindex="0" role="button" aria-label="Góc ${VN[(i + P.rot / 90) % 4]}, dùng phím mũi tên để dịch"/>`).join('');
  if (f) svg.querySelector(`[data-c="${f}"]`)?.focus({ preventScroll: true }); $('undo').disabled = !P.undo.length;
}
const saveUndo = () => { P.undo.push({ quad: copy(P.quad), rot: P.rot, paper: P.paper, found: P.found }); if (P.undo.length > 40) P.undo.shift(); };
let drag = null;
stage.onpointerdown = e => {
  if (tab !== 'crop' || !src || drag) return; const b = stage.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, q = P.quad.map(scr); let best = null, bd = 46;
  q.forEach((p, i) => { const d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; best = { c: i }; } });
  if (!best) { bd = 34; for (let i = 0; i < 4; i++) { const a = q[i], c = q[(i + 1) % 4], d = Math.hypot((a[0] + c[0]) / 2 - x, (a[1] + c[1]) / 2 - y); if (d < bd) { bd = d; best = { e: i }; } } }
  if (!best) return; e.preventDefault(); stage.setPointerCapture(e.pointerId); saveUndo(); drag = { ...best, x, y, q, id: e.pointerId }; if (best.c != null) loupe(q[best.c]);
};
const back = p => inv([Math.min(1, Math.max(0, (p[0] - box.x) / box.w)), Math.min(1, Math.max(0, (p[1] - box.y) / box.h))], P.rot);
stage.onpointermove = e => {
  if (!drag || e.pointerId !== drag.id) return; const b = stage.getBoundingClientRect(), dx = e.clientX - b.left - drag.x, dy = e.clientY - b.top - drag.y;
  if (drag.c != null) { const p = [drag.q[drag.c][0] + dx, drag.q[drag.c][1] + dy]; P.quad[drag.c] = back(p); loupe(scr(P.quad[drag.c])); }
  else { const i = drag.e, j = (i + 1) % 4, a = drag.q[i], c = drag.q[j], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, nx = -(c[1] - a[1]) / l, ny = (c[0] - a[0]) / l, t = dx * nx + dy * ny; // trượt cạnh dọc theo hai cạnh kề
    const mv = (p, o) => { const vx = p[0] - o[0], vy = p[1] - o[1], d = vx * nx + vy * ny; return Math.abs(d) < 1 ? [p[0] + nx * t, p[1] + ny * t] : [p[0] + vx * t / d, p[1] + vy * t / d]; }; P.quad[i] = back(mv(a, drag.q[(i + 3) % 4])); P.quad[j] = back(mv(c, drag.q[(j + 1) % 4])); }
  P.found = dirty = true; handles();
};
stage.onpointerup = stage.onpointercancel = e => { if (!drag || e.pointerId !== drag.id) return; const u = P.undo[P.undo.length - 1]; if (JSON.stringify(u.quad) === JSON.stringify(P.quad)) P.undo.pop(); else if (!core.convex(P.quad)) { P.quad = u.quad; P.undo.pop(); toast('Bốn góc không được bắt chéo nhau.'); } else P.quad = fixOrder(P.quad); drag = null; $('loupe').hidden = true; handles(); };
const fixOrder = q => { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; s += a[0] * b[1] - b[0] * a[1]; } return s < 0 ? [q[1], q[0], q[3], q[2]] : q; };
function loupe(p) {
  const l = $('loupe'), x = l.getContext('2d'), k = cv.width / box.w, u = (p[0] - box.x) * k, v = (p[1] - box.y) * k, s = 34 * Math.max(1, k); l.hidden = false; const left = p[0] < stage.clientWidth / 2 && p[1] < 190; l.style.left = left ? 'auto' : '12px'; l.style.right = left ? '12px' : 'auto'; l.style.top = '12px';
  x.fillStyle = '#0f1118'; x.fillRect(0, 0, 264, 264); x.imageSmoothingEnabled = true; x.save(); x.scale(264 / (2 * s), 264 / (2 * s)); x.translate(s - u, s - v); x.drawImage(cv, 0, 0);
  const q = P.quad.map(c => { const r = R(c, P.rot); return [r[0] * cv.width, r[1] * cv.height]; }); x.beginPath(); q.forEach((c, i) => i ? x.lineTo(...c) : x.moveTo(...c)); x.closePath(); x.lineWidth = s / 45; x.strokeStyle = '#ff5a1f'; x.stroke(); x.restore(); x.strokeStyle = '#ff5a1f'; x.lineWidth = 2; x.beginPath(); x.moveTo(132, 112); x.lineTo(132, 152); x.moveTo(112, 132); x.lineTo(152, 132); x.stroke();
}
svg.addEventListener('keydown', e => { const c = e.target.dataset?.c, d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (c == null || !d) return; e.preventDefault(); e.stopPropagation(); const o = P.quad[c], s = scr(o), k = e.shiftKey ? 10 : 1; saveUndo(); P.quad[c] = back([s[0] + d[0] * k, s[1] + d[1] * k]); if (!core.convex(P.quad)) { P.quad[c] = o; P.undo.pop(); } P.found = dirty = true; handles(); });
const change = f => { saveUndo(); f(); dirty = true; layout(); };
$('redo').onclick = async () => { const p = P; $('spin').hidden = false; const f = await findQuad(edI); $('spin').hidden = true; if (p !== P || tab !== 'crop') return; if (!f.found) return toast('Chưa tìm được 4 góc. Hãy kéo các chấm cam vào góc giấy.'); change(() => { P.quad = f.quad; P.found = true; }); };
$('snapb').onclick = async () => { const p = P, m = shrink(edI, 1600), w = m.width, h = m.height, q = await work('refine', { px: m.data, w, h, quad: px4(P.quad, w, h) }, true); if (p === P) change(() => { P.quad = norm(q, w, h); P.found = true; }); };
$('whole').onclick = () => change(() => { P.quad = copy(FULL); P.found = true; });
$('undo').onclick = () => { const u = P.undo.pop(); if (u) { Object.assign(P, u); dirty = true; $('paper').value = P.paper; layout(); } };
document.querySelectorAll('[data-rot]').forEach(b => b.onclick = () => { if (src) change(() => P.rot = (P.rot + +b.dataset.rot + 360) % 360); });
$('paper').onchange = e => change(() => P.paper = e.target.value);
$('t-crop').onclick = () => setTab('crop'); $('t-fil').onclick = $('gofil').onclick = () => setTab('fil');
$('ex').onclick = closeView; $('prev').onclick = () => loadEd(ei - 1); $('next').onclick = () => loadEd(ei + 1);
$('edel').onclick = () => { const p = P; dirty = false; const i = ei; P = null; remove([p]); if (pages.length) loadEd(Math.min(i, pages.length - 1)); else closeView(); };
new ResizeObserver(() => { if (!P || !src || $('ed-v').hidden) return; if (tab === 'crop') layout(); else if (cv.width) place(cv.width, cv.height); }).observe(stage);
addEventListener('keydown', e => { if (e.key === 'Escape' && onClose && !$('dlg').open) closeView(); if ($('ed-v').hidden || !P || /INPUT|SELECT/.test(e.target.tagName)) return; if (e.key === 'ArrowLeft' && ei) loadEd(ei - 1); if (e.key === 'ArrowRight' && ei < pages.length - 1) loadEd(ei + 1); if ((e.ctrlKey || e.metaKey) && e.key === 'z' && tab === 'crop') $('undo').click(); });

/* bộ lọc */
let pv = false, again = false;
async function preview() { // chỉ giữ lần chỉnh mới nhất
  if (pv) { again = true; return; } pv = true;
  do { again = false; const p = P, e = edI; if (!p || !src || !e) break; const st = setTimeout(() => $('spin').hidden = false, 120); try { await renderTo(e, opts(p, Math.min(2000, Math.max(900, Math.max(stage.clientWidth, stage.clientHeight) * (devicePixelRatio || 1)))), c => { if (p !== P || tab !== 'fil') return; if (cv.width !== c.width) cv.width = c.width; if (cv.height !== c.height) cv.height = c.height; const x = cv.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.drawImage(c, 0, 0); place(c.width, c.height); }); clearTimeout(st); } catch (e) { clearTimeout(st); if (p === P) toast('Không xử lý được trang này.'); } } while (again);
  pv = false; $('spin').hidden = true;
}
$('fl-l').innerHTML = FNAME.map(([k, n]) => `<button data-f="${k}" aria-pressed="false"><canvas></canvas>${n}</button>`).join('');
async function chips() {
  if (!P || !src || tab !== 'fil') return;
  const p = P, k = canvas(Math.round(src.width / Math.max(src.width, src.height) * 460), Math.round(src.height / Math.max(src.width, src.height) * 460)), x = k.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(srcC, 0, 0, k.width, k.height); const im = open(k);
  for (const b of $('fl-l').children) { if (p !== P) break; await renderTo(im, { quad: p.quad, rot: p.rot, paper: p.paper, filter: b.dataset.f, max: 230 }, c => { const t = b.firstChild; t.width = c.width; t.height = c.height; t.getContext('2d').drawImage(c, 0, 0); }).catch(() => {}); } im.free();
}
const SL = ['bright', 'contrast', 'sharp'];
function sync() { for (const b of $('fl-l').children) b.setAttribute('aria-pressed', b.dataset.f === P.filter); SL.forEach(k => { $(k).value = P[k]; $(k).nextElementSibling.textContent = P[k]; }); }
$('fl-l').onclick = e => { const b = e.target.closest('button'); if (!b || !src) return; P.filter = b.dataset.f; pref.set('filter', P.filter); dirty = true; sync(); preview(); };
SL.forEach(k => $(k).oninput = e => { if (!src) return; P[k] = +e.target.value; dirty = true; sync(); preview(); });
$('reset').onclick = () => { SL.forEach(k => P[k] = 0); dirty = true; sync(); preview(); };
$('all').onclick = async () => { const s = P, L = pages.filter(p => p !== s && !p.busy); let n = 0; await Promise.all(L.map(p => lane(async () => { p.filter = s.filter; SL.forEach(k => p[k] = s[k]); await thumb(p).catch(() => {}); store(p); busy('Đang áp dụng bộ lọc cho mọi trang', ++n / L.length); }))); busy(); toast(`Đã áp dụng cho ${L.length + 1} trang.`); };

/* ---------- Xuất ---------- */
const QL = { hi: [3600, 0.93], mid: [2300, 0.84], lo: [1500, 0.72] }, fmt = () => document.querySelector('[name=fmt]:checked').value, chosen = () => { const s = pages.filter(p => p.sel); return s.length ? s : pages; };
const canShareFiles = (() => { try { return !inClaude && !!navigator.canShare?.({ files: [new File(['a'], 'a.pdf', { type: 'application/pdf' })] }); } catch (e) { return false; } })();
function exUI() { const n = chosen().length, f = fmt(); $('pdfo').hidden = f !== 'pdf'; $('exh').textContent = `Xuất ${n} trang`; $('exn').textContent = f === 'pdf' ? `${n} ảnh được ghép vào một file PDF theo đúng thứ tự trong danh sách.` : f === 'long' ? 'Các trang nối dọc thành một ảnh JPG.' : n > 1 && !native ? `${n} ảnh được gói trong một file ZIP.` : 'Mỗi trang là một ảnh riêng.'; }
$('export').onclick = () => { const d = new Date(), z = v => String(v).padStart(2, '0'); $('fname').value = `LHH_Scan_${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}`; $('shareb').hidden = !(canShareFiles || native); exUI(); $('dlg').showModal(); };
document.querySelectorAll('[name=fmt]').forEach(r => r.onchange = exUI); $('dx').onclick = () => $('dlg').close(); $('exf').onsubmit = e => { e.preventDefault(); $('save').click(); };
const outKey = (p, max, type, q) => JSON.stringify([opts(p, max), type, q]);
async function pageOut(p, max, type, q) { // kết quả đã làm được giữ lại, chỉ làm lại khi trang thay đổi
  if (p.busy) await p.ready; const k = outKey(p, max, type, q); if (p.cache?.k === k) return p.cache; const im = open(await decode(p.blob)); let w, h;
  try { const blob = await renderTo(im, opts(p, max), c => { w = c.width; h = c.height; return toBlob(c, type, q); }); return p.cache = { k, w, h, blob }; } finally { im.free(); }
}
let idT = 0, idling = false; function idle() { clearTimeout(idT); idT = setTimeout(async () => { // lúc rảnh, làm sẵn bản xuất để bấm Lưu là có ngay
  if (idling) return; idling = true; const [max, q] = QL[pref.get('qual', 'hi')] || QL.hi;
  for (const p of pages.slice(0, 60)) { if (onClose || document.hidden || !$('busy').hidden || !pages.includes(p) || p.busy) continue; if (p.cache?.k !== outKey(p, max, 'image/jpeg', q)) { await lane(() => pageOut(p, max, 'image/jpeg', q)).catch(() => {}); await wait(60); } } idling = false; }, 700); }
async function build(sharing) {
  if (pages.some(p => p.busy)) { busy('Đang cắt nốt các trang', 0); await Promise.all(pages.map(p => p.ready?.catch(() => {}))); }
  const list = chosen(), f = fmt(), [max, q] = QL[$('qual').value], name = ($('fname').value.trim() || 'LHH_Scan').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\.(pdf|jpe?g|png|zip)$/i, ''), out = [], bytes = async b => new Uint8Array(await b.arrayBuffer());
  if (f === 'long') {
    const S = list.map(p => p.url), im = await Promise.all(S.map(async u => { const i = new Image(); i.src = u; await i.decode(); return i.naturalHeight / i.naturalWidth; })), sum = im.reduce((a, b) => a + b, 0), W = Math.floor(Math.min(max / 1.414, 16000 / sum, Math.sqrt(16e6 / sum))), c = canvas(W, Math.round(W * sum)), x = c.getContext('2d'); let y = 0; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high';
    for (let i = 0; i < list.length; i++) { busy(`Đang ghép trang ${i + 1}/${list.length}`, i / list.length); const o = await pageOut(list[i], Math.round(Math.max(W, W * im[i])), 'image/jpeg', 0.95), t = await createImageBitmap(o.blob); const h = W * t.height / t.width; x.drawImage(t, 0, Math.round(y), W, Math.ceil(h)); y += h; t.close(); }
    return [new File([await toBlob(c, 'image/jpeg', q)], name + '.jpg', { type: 'image/jpeg' })];
  }
  const png = f === 'png';
  let dn = 0; busy(`Đang xuất ${list.length} trang`, 0); await Promise.all(list.map((p, i) => lane(async () => { const o = await pageOut(p, max, png ? 'image/png' : 'image/jpeg', q); out[i] = { w: o.w, h: o.h, blob: o.blob }; busy(`Đang xuất trang ${++dn}/${list.length}`, dn / list.length); })));
  if (f === 'pdf') { const n = +$('nup').value, G = []; for (const o of out) { o.bytes = await bytes(o.blob); if (!G.length || G[G.length - 1].length >= n) G.push([]); G[G.length - 1].push(o); } return [new File([LHHFile.pdf(G, { size: $('psize').value, margin: +$('margin').value, perPage: n, title: name })], name + '.pdf', { type: 'application/pdf' })]; }
  const ext = png ? '.png' : '.jpg', files = out.map((o, i) => new File([o.blob], out.length > 1 ? `${name}_${String(i + 1).padStart(2, '0')}${ext}` : name + ext, { type: o.blob.type }));
  if (files.length === 1 || sharing || native) return files;
  return [new File([LHHFile.zip(await Promise.all(files.map(async f => ({ name: f.name, bytes: await bytes(f) }))))], name + '.zip', { type: 'application/zip' })];
}
let ready = null; // file đã tạo, chờ người dùng bấm chia sẻ
async function doExport(share) {
  try {
    const files = share && ready ? ready : await build(share); busy(); ready = null;
    if (native) { await native.save(files, share); $('dlg').close(); toast(share ? 'Đã mở bảng chia sẻ.' : `Đã lưu vào ${native.where || 'thư mục Tài liệu / LHH SCANNER'}.`); return; }
    if (share) { try { await navigator.share({ files }); $('dlg').close(); } catch (e) { if (e.name === 'NotAllowedError') { ready = files; toast('File đã sẵn sàng. Bấm Chia sẻ lần nữa để gửi.'); } else if (e.name !== 'AbortError') toast('Máy không chia sẻ được file này. Hãy dùng Lưu file.'); } return; }
    if (inClaude) { if (!downloads) downloads = await Promise.race([window.claude.use('downloads'), wait(6000).then(() => null)]); if (!downloads) { toast('Nơi đang xem không cho lưu file. Hãy mở trang này bằng trình duyệt.'); return; } await downloads.save({ filename: files[0].name, data: files[0] }); }
    else { const u = URL.createObjectURL(files[0]), a = document.createElement('a'); a.href = u; a.download = files[0].name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
    $('dlg').close(); toast(`Đã lưu ${files[0].name}`);
  } catch (e) { busy(); toast(e?.code === 'declined' ? 'Bạn đã hủy lưu file.' : e?.code === 'host_unavailable' ? 'Ứng dụng này không lưu được file. Hãy mở trang bằng trình duyệt.' : 'Chưa xuất được. Hãy chọn chất lượng thấp hơn rồi thử lại.'); }
}
$('save').onclick = () => doExport(false); $('shareb').onclick = () => doExport(true); $('exf').oninput = e => { ready = null; if (e.target.id === 'qual') pref.set('qual', e.target.value); }; $('qual').value = QL[pref.get('qual', 'hi')] ? pref.get('qual', 'hi') : 'hi';

/* ---------- Khởi động ---------- */
(async () => {
  await dbReady; let old = [];
  if (db) old = await new Promise(ok => { try { const r = db.transaction('pages').objectStore('pages').getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => ok([]); } catch (e) { ok([]); } });
  old.sort((a, b) => a.order - b.order); if (!old.length) $('hero').hidden = $('foot').hidden = false; else busy('Đang mở lại tài liệu gần đây', 0);
  let n = 0; await Promise.all(old.map(p => lane(async () => { p.undo = []; try { if (p.thumb) p.url = URL.createObjectURL(p.thumb); else { await thumb(p); } } catch (e) { p.bad = true; tx(s => s.delete(p.id)); } busy('Đang mở lại tài liệu gần đây', ++n / old.length); })));
  pages = old.filter(p => !p.bad).concat(pages); setTimeout(gpu, 50);
  busy(); draw(); idle();
})();
if ('serviceWorker' in navigator && !inClaude && !native && !window.LHH_SINGLE && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
