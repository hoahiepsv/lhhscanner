/* Tạo PDF và ZIP không cần thư viện ngoài. */
const LHHFile = (() => {
  const enc = new TextEncoder(), MM = 72 / 25.4;
  const SIZE = { a4: [210, 297], a5: [148, 210], letter: [215.9, 279.4] };
  /* pages: [[{bytes,w,h}, ...tối đa n ảnh]] */
  function pdf(groups, { size = 'a4', margin = 0, title = '', perPage = 1 }) {
    const parts = [], off = []; let len = 0;
    const put = d => { const b = typeof d === 'string' ? enc.encode(d) : d; parts.push(b); len += b.length; };
    const obj = (id, body, bin) => { off[id] = len; put(id + ' 0 obj\n' + body); if (bin) { put('\nstream\n'); put(bin); put('\nendstream'); } put('\nendobj\n'); };
    const hex = s => '<FEFF' + [...s].flatMap(c => c.length > 1 ? [c.charCodeAt(0), c.charCodeAt(1)] : [c.charCodeAt(0)]).map(c => c.toString(16).padStart(4, '0')).join('').toUpperCase() + '>';
    put('%PDF-1.4\n'); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
    let id = 4; const kids = [];
    for (const g of groups) {
      const land = g.reduce((s, i) => s + Math.log(i.w / i.h), 0) > 0;
      let [pw, ph] = SIZE[size] || [0, 0], cols = 1, rows = 1;
      if (perPage === 2) { if (land) rows = 2; else { cols = 2;[pw, ph] = [ph, pw]; } }
      else { if (perPage === 4) cols = rows = 2; if (land) [pw, ph] = [ph, pw]; }
      let m = margin;
      if (size === 'fit') { const i = g[0], k = 297 / Math.max(i.w, i.h); pw = i.w * k * cols + 2 * m; ph = i.h * k * rows + 2 * m; }
      const gap = perPage > 1 ? 4 : 0, cw = (pw - 2 * m - gap * (cols - 1)) / cols, ch = (ph - 2 * m - gap * (rows - 1)) / rows;
      let c = ''; const xo = [], pid = id++, cid = id++;
      g.forEach((im, k) => {
        const s = Math.min(cw / im.w, ch / im.h), w = im.w * s, h = im.h * s, x = m + (k % cols) * (cw + gap) + (cw - w) / 2, y = m + (k / cols | 0) * (ch + gap) + (ch - h) / 2, i = id++;
        c += `q ${(w * MM).toFixed(3)} 0 0 ${(h * MM).toFixed(3)} ${(x * MM).toFixed(3)} ${((ph - y - h) * MM).toFixed(3)} cm /I${k} Do Q\n`;
        xo.push(`/I${k} ${i} 0 R`);
        obj(i, `<</Type/XObject/Subtype/Image/Width ${im.w}/Height ${im.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${im.bytes.length}>>`, im.bytes);
      });
      const cb = enc.encode(c); obj(cid, `<</Length ${cb.length}>>`, cb);
      obj(pid, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${(pw * MM).toFixed(2)} ${(ph * MM).toFixed(2)}]/Resources<</XObject<<${xo.join('')}>>>>/Contents ${cid} 0 R>>`); kids.push(pid + ' 0 R');
    }
    obj(1, '<</Type/Catalog/Pages 2 0 R>>'); obj(2, `<</Type/Pages/Count ${kids.length}/Kids[${kids.join(' ')}]>>`);
    obj(3, `<</Title ${hex(title)}/Creator ${hex('LHH SCANNER - Lê Hòa Hiệp')}>>`);
    const x = len; put(`xref\n0 ${id}\n0000000000 65535 f \n`); for (let i = 1; i < id; i++) put(String(off[i]).padStart(10, '0') + ' 00000 n \n');
    put(`trailer\n<</Size ${id}/Root 1 0 R/Info 3 0 R>>\nstartxref\n${x}\n%%EOF`);
    return new Blob(parts, { type: 'application/pdf' });
  }
  const T = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
  const crc = b => { let c = -1; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  function zip(files) { // [{name,bytes}]
    const out = [], cen = []; let o = 0, cs = 0;
    for (const f of files) {
      const n = enc.encode(f.name), c = crc(f.bytes), h = new DataView(new ArrayBuffer(30)), d = new DataView(new ArrayBuffer(46)), L = f.bytes.length;
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 33, true); h.setUint32(14, c, true); h.setUint32(18, L, true); h.setUint32(22, L, true); h.setUint16(26, n.length, true);
      d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x800, true); d.setUint16(14, 33, true); d.setUint32(16, c, true); d.setUint32(20, L, true); d.setUint32(24, L, true); d.setUint16(28, n.length, true); d.setUint32(42, o, true);
      out.push(h.buffer, n, f.bytes); o += 30 + n.length + L; cen.push(d.buffer, n); cs += 46 + n.length;
    }
    const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, o, true);
    return new Blob([...out, ...cen, e.buffer], { type: 'application/zip' });
  }
  return { pdf, zip };
})();
