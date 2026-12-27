/* LHH SCANNER - lõi xử lý ảnh. Tác giả: Lê Hòa Hiệp - 0983.676.470
   Hàm này tự chứa: vừa chạy trực tiếp, vừa được đóng thành Web Worker.
   Tứ giác luôn theo thứ tự: trên-trái, trên-phải, dưới-phải, dưới-trái. */
function LHHCore() {
  'use strict';
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  /* ---------- Nhận diện 4 góc ---------- */
  /* Phép đóng (cực đại rồi cực tiểu) cửa sổ 2r+1: nhân đôi cửa sổ mỗi bước, không rẽ nhánh */
  function closing(src, w, h, r) {
    const N = src.length; let a = src, b = new Uint8Array(N); const c = new Uint8Array(N);
    const swap = () => { const t = b; b = a === src ? c : a; a = t; };
    const pass = (st, max, dir) => {
      const size = 2 * r + 1;
      for (let len = 1; len < size;) {
        const k = Math.min(len, size - len), d = k * st * dir; len += k;
        const row = (i0, i1) => { if (max) for (let i = i0; i < i1; i++) { const u = a[i], e = u - a[i + d]; b[i] = u - (e & (e >> 31)); } else for (let i = i0; i < i1; i++) { const v = a[i + d], e = a[i] - v; b[i] = v + (e & (e >> 31)); } };
        b.set(a); if (st === 1) for (let y = 0; y < h; y++) row(y * w + (dir < 0 ? k : 0), (y + 1) * w - (dir > 0 ? k : 0)); else row(dir < 0 ? k * w : 0, N - (dir > 0 ? k * w : 0));
        swap();
      }
    };
    pass(1, true, 1); pass(w, true, 1); pass(1, false, -1); pass(w, false, -1); // hai chiều ngược nhau nên không bị lệch
    return a;
  }
  function blur5(src, w, h) {
    const t = new Uint16Array(src.length), o = new Float32Array(src.length);
    for (let y = 0; y < h; y++) {
      const q = y * w; for (let x = 2; x < w - 2; x++) { const i = q + x; t[i] = src[i - 2] + src[i + 2] + 4 * (src[i - 1] + src[i + 1]) + 6 * src[i]; }
      for (const x of [0, 1, w - 2, w - 1]) { const g = k => src[q + Math.max(0, Math.min(w - 1, x + k))]; t[q + x] = g(-2) + g(2) + 4 * (g(-1) + g(1)) + 6 * g(0); }
    }
    for (let y = 0; y < h; y++) {
      const q = y * w, a = (y > 1 ? y - 2 : 0) * w - q, b = (y > 0 ? y - 1 : 0) * w - q, c = (y < h - 1 ? y + 1 : h - 1) * w - q, d = (y < h - 2 ? y + 2 : h - 1) * w - q;
      for (let i = q; i < q + w; i++) o[i] = (t[i + a] + t[i + d] + 4 * (t[i + b] + t[i + c]) + 6 * t[i]) * 0.00390625;
    }
    return o;
  }
  function gradients(rgba, w, h, r) {
    const N = w * h, gx = new Float32Array(N), gy = new Float32Array(N), mag = new Float32Array(N);
    for (let ch = 0; ch < 3; ch++) {
      let p = new Uint8Array(N);
      for (let i = 0; i < N; i++) p[i] = rgba[i * 4 + ch];
      if (r) { // phép đóng: xóa chữ và đường kẻ mảnh, giữ mép giấy
        p = closing(p, w, h, r);
      }
      const f = blur5(p, w, h);
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const dx = (f[i - w + 1] - f[i - w - 1] + 2 * (f[i + 1] - f[i - 1]) + f[i + w + 1] - f[i + w - 1]) / 8;
        const dy = (f[i + w - 1] - f[i - w - 1] + 2 * (f[i + w] - f[i - w]) + f[i + w + 1] - f[i - w + 1]) / 8;
        const m = dx * dx + dy * dy;
        if (m > mag[i]) { mag[i] = m; gx[i] = dx; gy[i] = dy; }
      }
    }
    for (let i = 0; i < N; i++) mag[i] = Math.sqrt(mag[i]);
    return { gx, gy, mag };
  }
  function findLines(g, w, h, T, maxLines) {
    const { gx, gy, mag } = g, NT = 180, diag = Math.ceil(Math.hypot(w, h)), NR = diag + 2;
    const cs = new Float32Array(NT), sn = new Float32Array(NT);
    for (let t = 0; t < NT; t++) { cs[t] = Math.cos(t * Math.PI / NT); sn[t] = Math.sin(t * Math.PI / NT); }
    const acc = new Float32Array(NT * NR); // rho từ -diag..diag, bước 2px
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const i = y * w + x, m = mag[i];
      if (m < T) continue;
      const ux = gx[i] / m, uy = gy[i] / m, ox = Math.round(ux), oy = Math.round(uy);
      if (mag[i + oy * w + ox] > m || mag[i - oy * w - ox] >= m) continue;
      let t0 = Math.round(Math.atan2(uy, ux) * NT / Math.PI);
      const wt = Math.min(3, Math.sqrt(m / T));
      for (let d = -3; d <= 3; d++) {
        const t = ((t0 + d) % NT + NT) % NT;
        const r = (x * cs[t] + y * sn[t] + diag) / 2, ri = r | 0, fr = r - ri;
        acc[t * NR + ri] += wt * (1 - fr); acc[t * NR + ri + 1] += wt * fr;
      }
    }
    const lines = [], minV = Math.min(w, h) * 0.12;
    const cand = [];
    for (let t = 0; t < NT; t++) for (let r = 1; r < NR - 1; r++) {
      const v = acc[t * NR + r];
      if (v > minV && v >= acc[t * NR + r - 1] && v > acc[t * NR + r + 1]) cand.push([v, t, r]);
    }
    cand.sort((a, b) => b[0] - a[0]);
    const cx = w / 2, cy = h / 2;
    for (const [v, t, r] of cand) {
      const rho = r * 2 - diag, c0 = rho - cx * cs[t] - cy * sn[t];
      let dup = false;
      for (const l of lines) {
        let dt = Math.abs(l.t - t), s = 1;
        if (dt > NT / 2) { dt = NT - dt; s = -1; }
        if (dt <= 5 && Math.abs(c0 - s * l.c0) < 7) { dup = true; break; }
      }
      if (dup) continue;
      lines.push({ t, c0, a: cs[t], b: sn[t], c: rho, v });
      if (lines.length >= maxLines) break;
    }
    return lines;
  }
  const cross = (p, q) => { const d = p.a * q.b - q.a * p.b; return Math.abs(d) < 1e-6 ? null : [(p.c * q.b - q.c * p.b) / d, (p.a * q.c - q.a * p.c) / d]; };
  function order(q) {
    const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
    const s = q.slice().sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
    let k = 0;
    for (let i = 1; i < 4; i++) if (s[i][0] + s[i][1] < s[k][0] + s[k][1]) k = i;
    return [s[k], s[(k + 1) % 4], s[(k + 2) % 4], s[(k + 3) % 4]];
  }
  function area(q) { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; }
  function convex(q) {
    let sg = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
      const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (Math.abs(z) < 1e-3) return false;
      if (!sg) sg = Math.sign(z); else if (Math.sign(z) !== sg) return false;
    }
    return true;
  }
  function detect(rgba, w, h, fast) {
    const best = { quad: [[0, 0], [w, 0], [w, h], [0, h]], score: 0, found: false };
    const r = Math.max(2, Math.round(Math.min(w, h) / 80));
    for (const rad of fast ? [r] : [r, 0]) {
      const c = search(rgba, w, h, rad, fast ? 14 : 22);
      if (c && c.score > best.score) { best.quad = c.quad; best.score = c.score; }
      if (best.score > 0.62) break;
    }
    best.found = best.score > 0.4;
    if (!best.found) best.quad = [[0, 0], [w, 0], [w, h], [0, h]];
    return best;
  }
  function search(rgba, w, h, rad, maxLines) {
    const g = gradients(rgba, w, h, rad), { gx, gy, mag } = g;
    const hist = new Uint32Array(256); let n = 0;
    for (let i = 0; i < mag.length; i += 3) { hist[Math.min(255, mag[i] * 4 | 0)]++; n++; }
    let k = 255, s = 0; while (k > 0 && (s += hist[k]) < n * 0.1) k--;
    const T = clamp(k / 4 * 0.6, 2.2, 9);
    k = 255; s = 0; while (k > 0 && (s += hist[k]) < n * 0.015) k--;
    const strong = Math.max(T * 1.5, k / 4 * 0.6); // độ mạnh của những mép rõ nhất ảnh
    const lines = findLines(g, w, h, T, maxLines);
    // mép khung hình: dùng khi tờ giấy tràn ra ngoài ảnh
    lines.push({ a: 1, b: 0, c: 0, border: 1 }, { a: 1, b: 0, c: w - 1, border: 1 }, { a: 0, b: 1, c: 0, border: 1 }, { a: 0, b: 1, c: h - 1, border: 1 });
    const L = lines.length, pairs = [];
    for (let i = 0; i < L; i++) for (let j = i + 1; j < L; j++) {
      const d = Math.abs(lines[i].a * lines[j].a + lines[i].b * lines[j].b);
      if (d > 0.8) pairs.push([i, j]);
    }
    const ix = new Array(L * L).fill(null), M = 0.06 * Math.max(w, h);
    for (let i = 0; i < L; i++) for (let j = i + 1; j < L; j++) {
      const p = cross(lines[i], lines[j]);
      if (p && p[0] > -M && p[1] > -M && p[0] < w + M && p[1] < h + M && Math.abs(lines[i].a * lines[j].a + lines[i].b * lines[j].b) < 0.72) ix[i * L + j] = ix[j * L + i] = p;
    }
    const memo = new Map();
    function side(p, q, border) { // [độ phủ mép, độ phủ kéo dài quá góc]
      if (border) return [0.42, 0];
      const key = (p[0] * 4 | 0) + ',' + (p[1] * 4 | 0) + ',' + (q[0] * 4 | 0) + ',' + (q[1] * 4 | 0);
      const c = memo.get(key); if (c) return c;
      const len = dist(p, q), dx = (q[0] - p[0]) / len, dy = (q[1] - p[1]) / len, nx = -dy, ny = dx;
      const probe = (px, py) => {
        for (let o = 0; o < 5; o++) {
          const e = o === 0 ? 0 : (o & 1 ? 1 : -1) * ((o + 1) >> 1) * 1.1;
          const x = Math.round(px + nx * e), y = Math.round(py + ny * e);
          if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
          const i = y * w + x, m = mag[i];
          if (m < T) continue;
          const d = gx[i] * nx + gy[i] * ny;
          if (Math.abs(d) > 0.88 * m) return d > 0 ? m : -m;
        }
        return 0;
      };
      const S = 36; let hit = 0, pol = 0, str = 0;
      for (let i = 0; i < S; i++) {
        const t = (i + 0.5) / S * len, x = p[0] + dx * t, y = p[1] + dy * t;
        if (x < 1 || y < 1 || x > w - 2 || y > h - 2) continue;
        const v = probe(x, y); if (v) { hit++; pol += Math.sign(v); str += Math.min(1, Math.abs(v) / strong); }
      }
      let over = 0;
      for (let i = 1; i <= 6; i++) { const e = 3 + i * len * 0.03; if (probe(p[0] - dx * e, p[1] - dy * e)) over++; if (probe(q[0] + dx * e, q[1] + dy * e)) over++; }
      const f = hit ? hit / S * (0.45 + 0.55 * Math.abs(pol) / hit) * (0.65 + 0.35 * str / hit) : 0;
      const o = [f, over / 12]; memo.set(key, o); return o;
    }
    let best = null; const A = w * h;
    for (let u = 0; u < pairs.length; u++) for (let v = u + 1; v < pairs.length; v++) {
      const [a, b] = pairs[u], [c, d] = pairs[v];
      if (a === c || a === d || b === c || b === d) continue;
      const nb = (lines[a].border | 0) + (lines[b].border | 0) + (lines[c].border | 0) + (lines[d].border | 0);
      if (nb > 2) continue;
      const p1 = ix[a * L + c], p2 = ix[a * L + d], p3 = ix[b * L + d], p4 = ix[b * L + c];
      if (!p1 || !p2 || !p3 || !p4) continue;
      const q = [p1, p2, p3, p4];
      if (!convex(q)) continue;
      const ar = area(q) / A; if (ar < 0.07) continue;
      const l = [dist(p1, p2), dist(p2, p3), dist(p3, p4), dist(p4, p1)];
      const mn = Math.min(l[0], l[1], l[2], l[3]); if (mn < 0.12 * Math.min(w, h)) continue;
      if (Math.max(l[0], l[2]) > 2.6 * Math.min(l[0], l[2]) || Math.max(l[1], l[3]) > 2.6 * Math.min(l[1], l[3])) continue;
      const areaW = 0.55 + 0.45 * Math.min(1, Math.sqrt(ar / 0.6));
      if (best && areaW <= best.score) continue;
      const s1 = side(p1, p2, lines[a].border), s2 = side(p2, p3, lines[d].border), s3 = side(p3, p4, lines[b].border), s4 = side(p4, p1, lines[c].border);
      const per = l[0] + l[1] + l[2] + l[3];
      const cov = (l[0] * s1[0] + l[1] * s2[0] + l[2] * s3[0] + l[3] * s4[0]) / per;
      const ov = (s1[1] + s2[1] + s3[1] + s4[1]) / 4;
      const sc = cov * (0.45 + 0.55 * Math.min(s1[0], s2[0], s3[0], s4[0])) * areaW * (1 - 0.3 * ov);
      if (!best || sc > best.score) best = { quad: q, score: sc };
    }
    if (!best) return null;
    best.quad = order(best.quad).map(p => [clamp(p[0], 0, w), clamp(p[1], 0, h)]);
    return best;
  }

  /* Tinh chỉnh từng cạnh trên ảnh phân giải cao để cắt khít mép giấy */
  function refine(rgba, w, h, quad) {
    const R = Math.max(5, Math.round(Math.max(w, h) * 0.011)), K = 2 * R + 1, S = 72, fit = [];
    for (let e = 0; e < 4; e++) {
      const p = quad[e], q = quad[(e + 1) % 4], len = dist(p, q), dx = (q[0] - p[0]) / len, dy = (q[1] - p[1]) / len, nx = -dy, ny = dx;
      const base = { a: nx, b: ny, c: nx * p[0] + ny * p[1] };
      const nearBorder = (Math.min(p[0], q[0]) < 3 && Math.max(p[0], q[0]) < 3) || Math.min(p[0], q[0]) > w - 4 || Math.max(p[1], q[1]) < 3 || Math.min(p[1], q[1]) > h - 4;
      if (nearBorder) { fit.push(base); continue; }
      const G = [], sum = [0, 0, 0];
      const half = Math.max(1, Math.round(len / S / 3));
      for (let i = 0; i < S; i++) {
        const t = (0.03 + 0.94 * (i + 0.5) / S) * len, prof = [new Float32Array(K + 4), new Float32Array(K + 4), new Float32Array(K + 4)];
        let ok = true;
        for (let j = 0; j < K + 4; j++) {
          const o = j - R - 2;
          for (let u = -2; u <= 2; u++) {
            const x = Math.round(p[0] + dx * (t + u * half / 2) + nx * o), y = Math.round(p[1] + dy * (t + u * half / 2) + ny * o);
            if (x < 0 || y < 0 || x >= w || y >= h) { ok = false; break; }
            const k = (y * w + x) * 4; prof[0][j] += rgba[k]; prof[1][j] += rgba[k + 1]; prof[2][j] += rgba[k + 2];
          }
          if (!ok) break;
        }
        if (!ok) continue;
        const gr = prof.map(P => { const o = new Float32Array(K); for (let j = 0; j < K; j++) o[j] = (P[j + 3] + P[j + 4] - P[j] - P[j + 1]) / 10; return o; });
        G.push([t, gr]);
        for (let c = 0; c < 3; c++) { let b = 0; for (let j = 0; j < K; j++) if (Math.abs(gr[c][j]) > Math.abs(b)) b = gr[c][j]; sum[c] += b; }
      }
      let ch = 0; for (let c = 1; c < 3; c++) if (Math.abs(sum[c]) > Math.abs(sum[ch])) ch = c;
      const sg = Math.sign(sum[ch]) || 1, pts = [];
      for (const [t, gr] of G) {
        let b = 0, bj = -1;
        for (let j = 0; j < K; j++) { const v = sg * gr[ch][j] * (1 - 0.3 * Math.abs(j - R) / R); if (v > b) { b = v; bj = j; } }
        if (b < 2.5 || bj < 0) continue;
        const f = j => j < 0 || j >= K ? 0 : sg * gr[ch][j], den = f(bj - 1) - 2 * f(bj) + f(bj + 1);
        pts.push([t, bj - R + (den < -1e-3 ? clamp(0.5 * (f(bj - 1) - f(bj + 1)) / den, -1, 1) : 0)]);
      }
      if (pts.length < S * 0.3) { fit.push(base); continue; }
      const tol = Math.max(1.5, R * 0.16); let bi = -1, bm = 0, bk = 0;
      for (let i = 0; i < pts.length; i += 2) for (let j = i + 6; j < pts.length; j += 3) {
        const m = (pts[j][1] - pts[i][1]) / (pts[j][0] - pts[i][0]), k = pts[i][1] - m * pts[i][0];
        let c = 0; for (const s of pts) { const er = Math.abs(s[1] - m * s[0] - k); if (er < tol) c += 1 - er / tol * 0.5; }
        if (c > bi) { bi = c; bm = m; bk = k; }
      }
      for (let it = 0; it < 3; it++) {
        let n = 0, st = 0, so = 0, tt = 0, to = 0;
        for (const s of pts) if (Math.abs(s[1] - bm * s[0] - bk) < tol) { n++; st += s[0]; so += s[1]; tt += s[0] * s[0]; to += s[0] * s[1]; }
        const D = n * tt - st * st; if (n < 6 || Math.abs(D) < 1e-6) break;
        bm = (n * to - st * so) / D; bk = (so - bm * st) / n;
      }
      if (bi < pts.length * 0.3) { fit.push(base); continue; }
      const P = [p[0] + nx * bk, p[1] + ny * bk], Q = [p[0] + dx * len + nx * (bk + bm * len), p[1] + dy * len + ny * (bk + bm * len)];
      const l2 = dist(P, Q), a = -(Q[1] - P[1]) / l2, b = (Q[0] - P[0]) / l2, inset = Math.max(0.7, Math.max(w, h) * 0.0006);
      fit.push({ a, b, c: a * P[0] + b * P[1] + inset }); // pháp tuyến (a,b) hướng vào trong
    }
    const out = [];
    for (let i = 0; i < 4; i++) {
      const c = cross(fit[(i + 3) % 4], fit[i]);
      if (!c || dist(c, quad[i]) > R * 3.2) return quad;
      out.push([clamp(c[0], 0, w), clamp(c[1], 0, h)]);
    }
    return convex(out) ? out : quad;
  }

  /* ---------- Tỉ lệ thật của tờ giấy khi nhìn nghiêng ---------- */
  function ratio(q, W, H) {
    const [a, b, d, c] = q; // a trên-trái, b trên-phải, c dưới-trái, d dưới-phải
    const flat = (dist(a, b) + dist(c, d)) / (dist(a, c) + dist(b, d));
    const X = (p, r) => [p[1] * r[2] - p[2] * r[1], p[2] * r[0] - p[0] * r[2], p[0] * r[1] - p[1] * r[0]], D = (p, r) => p[0] * r[0] + p[1] * r[1] + p[2] * r[2];
    const m = p => [p[0] - W / 2, p[1] - H / 2, 1], m1 = m(a), m2 = m(b), m3 = m(c), m4 = m(d), x14 = X(m1, m4);
    const k2 = D(x14, m3) / D(X(m2, m4), m3), k3 = D(x14, m2) / D(X(m3, m4), m2);
    const n2 = m2.map((v, i) => k2 * v - m1[i]), n3 = m3.map((v, i) => k3 * v - m1[i]), big = Math.max(W, H);
    let f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
    const f = Math.sqrt(f2);
    if (!(f > 0.55 * big && f < 2 * big)) f2 = (0.85 * big) ** 2;
    const r = Math.sqrt(((n2[0] ** 2 + n2[1] ** 2) / f2 + n2[2] ** 2) / ((n3[0] ** 2 + n3[1] ** 2) / f2 + n3[2] ** 2));
    return r > 0 && isFinite(r) ? clamp(r, flat / 1.45, flat * 1.45) : flat;
  }
  const PAPER = { a4: Math.SQRT2, letter: 11 / 8.5, card: 85.6 / 53.98, vuong: 1 };
  function outSize(q, W, H, paper, maxSide) {
    const [a, b, d, c] = q;
    let w = Math.max(dist(a, b), dist(c, d)), h = Math.max(dist(a, c), dist(b, d));
    const full = area(q) > 0.998 * W * H;
    let r = full ? w / h : ratio(q, W, H);
    if (PAPER[paper]) r = r >= 1 ? PAPER[paper] : 1 / PAPER[paper];
    else if (!full) for (const k of [PAPER.a4, PAPER.card]) { const s = r >= 1 ? r / k : 1 / r / k; if (Math.abs(s - 1) < 0.045) { r = r >= 1 ? k : 1 / k; break; } }
    if (w / h > r) h = w / r; else w = h * r;
    const s = Math.min(1, maxSide / Math.max(w, h));
    return [Math.max(8, Math.round(w * s)), Math.max(8, Math.round(h * s))];
  }

  /* ---------- Nắn phẳng (nội suy bicubic) ---------- */
  function homography(q, w, h) { // từ hình chữ nhật đích -> ảnh gốc
    const [p0, p1, p2, p3] = q, dx1 = p1[0] - p2[0], dx2 = p3[0] - p2[0], dx3 = p0[0] - p1[0] + p2[0] - p3[0];
    const dy1 = p1[1] - p2[1], dy2 = p3[1] - p2[1], dy3 = p0[1] - p1[1] + p2[1] - p3[1], D = dx1 * dy2 - dx2 * dy1;
    const g = (dx3 * dy2 - dx2 * dy3) / D, k = (dx1 * dy3 - dx3 * dy1) / D;
    return [(p1[0] - p0[0] + g * p1[0]) / w, (p3[0] - p0[0] + k * p3[0]) / h, p0[0], (p1[1] - p0[1] + g * p1[1]) / w, (p3[1] - p0[1] + k * p3[1]) / h, p0[1], g / w, k / h];
  }
  function warp(src, W, H, q, w, h, cubic) {
    const o = new Uint8ClampedArray(w * h * 4), m = homography(q, w, h);
    const tab = new Float32Array(257 * 4);
    for (let i = 0; i <= 256; i++) { const t = i / 256, a = -0.5; tab[i * 4] = a * (t ** 3 - 2 * t * t + t); tab[i * 4 + 1] = (a + 2) * t ** 3 - (a + 3) * t * t + 1; tab[i * 4 + 2] = -(a + 2) * t ** 3 + (2 * a + 3) * t * t - a * t; tab[i * 4 + 3] = a * (t * t - t ** 3); }
    let k = 0;
    for (let y = 0; y < h; y++) {
      const Y = y + 0.5, bx = m[1] * Y + m[2], by = m[4] * Y + m[5], bz = m[7] * Y + 1;
      for (let x = 0; x < w; x++, k += 4) {
        const X = x + 0.5, z = 1 / (m[6] * X + bz);
        let u = (m[0] * X + bx) * z - 0.5, v = (m[3] * X + by) * z - 0.5;
        u = u < 0 ? 0 : u > W - 1 ? W - 1 : u; v = v < 0 ? 0 : v > H - 1 ? H - 1 : v;
        const iu = u | 0, iv = v | 0, fu = u - iu, fv = v - iv;
        if (cubic && iu > 0 && iv > 0 && iu < W - 2 && iv < H - 2) {
          const a = (fu * 256 | 0) * 4, b = (fv * 256 | 0) * 4, a0 = tab[a], a1 = tab[a + 1], a2 = tab[a + 2], a3 = tab[a + 3];
          let R = 0, G = 0, B = 0, i = ((iv - 1) * W + iu - 1) * 4;
          for (let j = 0; j < 4; j++, i += W * 4) {
            const f = tab[b + j];
            R += f * (a0 * src[i] + a1 * src[i + 4] + a2 * src[i + 8] + a3 * src[i + 12]);
            G += f * (a0 * src[i + 1] + a1 * src[i + 5] + a2 * src[i + 9] + a3 * src[i + 13]);
            B += f * (a0 * src[i + 2] + a1 * src[i + 6] + a2 * src[i + 10] + a3 * src[i + 14]);
          }
          o[k] = R; o[k + 1] = G; o[k + 2] = B;
        } else {
          const i = (iv * W + iu) * 4, r = iu < W - 1 ? 4 : 0, d = iv < H - 1 ? W * 4 : 0, A = (1 - fu) * (1 - fv), B = fu * (1 - fv), C = (1 - fu) * fv, E = fu * fv;
          for (let c = 0; c < 3; c++) o[k + c] = A * src[i + c] + B * src[i + r + c] + C * src[i + d + c] + E * src[i + d + r + c];
        }
        o[k + 3] = 255;
      }
    }
    return o;
  }
  function rotate(px, w, h, deg) {
    deg = ((deg % 360) + 360) % 360; if (!deg) return { px, w, h };
    const s = new Uint32Array(px.buffer, px.byteOffset, w * h), o = new Uint32Array(w * h), W = deg === 180 ? w : h, H = deg === 180 ? h : w;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = s[y * w + x];
      if (deg === 90) o[x * W + h - 1 - y] = v; else if (deg === 270) o[(w - 1 - x) * W + y] = v; else o[(h - 1 - y) * W + w - 1 - x] = v;
    }
    return { px: new Uint8ClampedArray(o.buffer), w: W, h: H };
  }

  /* ---------- Bộ lọc ---------- */
  // nen: 1 = khử nền từng kênh màu, 2 = chỉ khử độ sáng (giữ màu giấy)
  const FILTERS = {
    goc: { sharp: 0 },
    net: { nen: 1, lo: 0.2, hi: 0.93, gam: 1.05, sat: 1.12, sharp: 0.9 },
    sang: { nen: 1, lo: 0.14, hi: 0.83, gam: 1.15, sat: 1.2, sharp: 0.9 },
    bong: { nen: 2, lo: 0.02, hi: 1.0, gam: 1, sat: 1.05, sharp: 0.5 },
    muc: { nen: 1, lo: 0.34, hi: 0.93, gam: 1.4, sat: 1.35, sharp: 1.2 },
    xam: { nen: 1, lo: 0.18, hi: 0.93, gam: 1.1, sat: 0, sharp: 0.9 },
    bw: { nen: 1, bw: 1, sat: 0, sharp: 1.1 },
    anh: { auto: 1, lo: 0, hi: 1, gam: 1, sat: 1.18, sharp: 0.6 }
  };
  function background(px, w, h) {
    const cell = Math.max(4, Math.round(Math.min(w, h) / 56)), gw = Math.ceil(w / cell), gh = Math.ceil(h / cell), st = Math.max(1, cell / 8 | 0);
    let G = [0, 1, 2].map(() => new Float32Array(gw * gh)); const hist = new Uint32Array(256), all = new Float32Array(gw * gh);
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      hist.fill(0); let n = 0; const x1 = Math.min(w, (i + 1) * cell), y1 = Math.min(h, (j + 1) * cell);
      for (let y = j * cell; y < y1; y += st) for (let x = i * cell; x < x1; x += st) { const k = (y * w + x) * 4; hist[(px[k] * 77 + px[k + 1] * 150 + px[k + 2] * 29) >> 8]++; n++; }
      let t = 255, s = 0; while (t > 0 && (s += hist[t]) < n * 0.35) t--;
      let r = 0, g = 0, b = 0, c = 0;
      for (let y = j * cell; y < y1; y += st) for (let x = i * cell; x < x1; x += st) { const k = (y * w + x) * 4; if ((px[k] * 77 + px[k + 1] * 150 + px[k + 2] * 29) >> 8 >= t) { r += px[k]; g += px[k + 1]; b += px[k + 2]; c++; } }
      const q = j * gw + i; G[0][q] = r / c; G[1][q] = g / c; G[2][q] = b / c;
    }
    const close = (a, r) => { // phép đóng trên lưới thô, đệm biên lặp để góc bị bóng không sai
      const W = gw + 2 * r, H = gh + 2 * r; let g = new Float32Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g[y * W + x] = a[clamp(y - r, 0, gh - 1) * gw + clamp(x - r, 0, gw - 1)];
      for (const f of [Math.max, Math.min]) {
        const t = new Float32Array(W * H), o = new Float32Array(W * H);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = g[y * W + x]; for (let k = Math.max(0, x - r); k <= Math.min(W - 1, x + r); k++) v = f(v, g[y * W + k]); t[y * W + x] = v; }
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = t[y * W + x]; for (let k = Math.max(0, y - r); k <= Math.min(H - 1, y + r); k++) v = f(v, t[k * W + x]); o[y * W + x] = v; }
        g = o;
      }
      const o = new Float32Array(gw * gh); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) o[y * gw + x] = g[(y + r) * W + x + r]; return o;
    };
    const bl = a => { const o = new Float32Array(a.length); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { let s = 0, n = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= gw || Y >= gh) continue; const q = (2 - Math.abs(i)) * (2 - Math.abs(j)); s += q * a[Y * gw + X]; n += q; } o[y * gw + x] = s / n; } return o; };
    G = G.map(a => {
      let b = bl(close(a, 4));
      for (let i = 0; i < b.length; i++) all[i] = b[i];
      const p = all.slice().sort()[Math.floor(all.length * 0.9)], floor = Math.max(24, p * 0.48);
      for (let i = 0; i < b.length; i++) if (b[i] < floor) b[i] = floor;
      return b;
    });
    return { G, gw, gh, cell };
  }
  function params(opt, px, w, h, bg) { // thông số bộ lọc, dùng chung cho CPU và GPU
    const F = FILTERS[opt.filter] || FILTERS.net, ct = (opt.contrast || 0) / 100;
    const P = { nen: F.nen || 0, lo: F.lo ?? 0, hi: F.hi ?? 1, gam: F.gam || 1, sat: F.sat ?? 1, sh: clamp(F.sharp + (opt.sharp || 0) / 50, 0, 3.2), br: (opt.bright || 0) / 100, C: 1 + ct * (ct > 0 ? 1.6 : 0.8) }, N = w * h;
    if (F.auto) {
      const H = new Uint32Array(256); let n = 0; for (let k = 0; k < N * 4; k += 16) { H[(px[k] * 77 + px[k + 1] * 150 + px[k + 2] * 29) >> 8]++; n++; }
      let s = 0, a = 0, b = 255; while (a < 90 && (s += H[a]) < n * 0.006) a++; s = 0; while (b > 150 && (s += H[b]) < n * 0.006) b--; P.lo = a / 255; P.hi = b / 255;
    }
    if (F.bw) { // ngưỡng Otsu trên ảnh đã khử nền
      const H = new Float64Array(256), sy = Math.max(1, h / 700 | 0), sx = Math.max(1, w / 700 | 0), G = bg.G;
      for (let y = 0; y < h; y += sy) { const j = Math.min(bg.gh - 1, y / bg.cell | 0) * bg.gw; for (let x = 0; x < w; x += sx) { const k = (y * w + x) * 4, i = j + Math.min(bg.gw - 1, x / bg.cell | 0); H[Math.min(255, (px[k] * 77 + px[k + 1] * 150 + px[k + 2] * 29) / (G[0][i] * 77 + G[1][i] * 150 + G[2][i] * 29) * 245 | 0)]++; } }
      let n = 0, s = 0; for (let i = 0; i < 256; i++) { n += H[i]; s += i * H[i]; } let wb = 0, sb = 0, bv = -1, th = 180;
      for (let i = 0; i < 256; i++) { wb += H[i]; if (!wb || wb === n) continue; sb += i * H[i]; const d = sb / wb - (s - sb) / (n - wb), v = wb * (n - wb) * d * d; if (v > bv) { bv = v; th = i; } }
      const t = clamp(th / 245, 0.5, 0.78); P.lo = t - 0.1; P.hi = t + 0.1;
    }
    return P;
  }
  function filter(px, w, h, opt) {
    const F = FILTERS[opt.filter] || FILTERS.net, N = w * h;
    const br = (opt.bright || 0) / 100, ct = opt.contrast || 0, sh = clamp(F.sharp + (opt.sharp || 0) / 50, 0, 3.2);
    if (opt.filter === 'goc' && !br && !ct && !sh) return px;
    // độ nét: tăng cường biên trên kênh sáng, bỏ qua nhiễu nhỏ
    let L = null, B = null;
    if (sh > 0) {
      L = new Uint8Array(N); B = new Uint8Array(N); const t = new Uint8Array(N), r = Math.max(1, Math.round(Math.max(w, h) / 2000));
      for (let i = 0, k = 0; i < N; i++, k += 4) L[i] = (px[k] * 77 + px[k + 1] * 150 + px[k + 2] * 29) >> 8;
      for (let y = 0; y < h; y++) for (let x = 0, q = y * w; x < w; x++) t[q + x] = (L[q + (x < r ? 0 : x - r)] + 2 * L[q + x] + L[q + (x + r >= w ? w - 1 : x + r)] + 2) >> 2;
      for (let y = 0; y < h; y++) { const a = (y < r ? 0 : y - r) * w, b = (y + r >= h ? h - 1 : y + r) * w, q = y * w; for (let x = 0; x < w; x++) B[q + x] = (t[a + x] + 2 * t[q + x] + t[b + x] + 2) >> 2; }
    }
    const bg = F.nen ? background(px, w, h) : null;
    const { lo, hi, gam, C } = params(opt, px, w, h, bg);
    const row = bg && [0, 1, 2].map(() => new Float32Array(w)); let xi, xf;
    if (bg) { xi = new Uint16Array(w); xf = new Float32Array(w); for (let x = 0; x < w; x++) { const g = clamp((x + 0.5) / bg.cell - 0.5, 0, bg.gw - 1), i = Math.min(g | 0, Math.max(0, bg.gw - 2)); xi[x] = i; xf[x] = g - i; } }
    const loadRow = y => {
      const g = clamp((y + 0.5) / bg.cell - 0.5, 0, bg.gh - 1), j = Math.min(g | 0, Math.max(0, bg.gh - 2)), f = g - j, a = j * bg.gw, b = Math.min(bg.gh - 1, j + 1) * bg.gw, one = bg.gw > 1 ? 1 : 0;
      for (let c = 0; c < 3; c++) { const G = bg.G[c], R = row[c]; for (let x = 0; x < w; x++) { const i = xi[x], u = xf[x]; R[x] = (G[a + i] * (1 - u) + G[a + i + one] * u) * (1 - f) + (G[b + i] * (1 - u) + G[b + i + one] * u) * f; } }
      if (F.nen === 2) { let mr = row[0], mg = row[1], mb = row[2]; for (let x = 0; x < w; x++) { const l = (mr[x] * 77 + mg[x] * 150 + mb[x] * 29) / 256; mr[x] = mg[x] = mb[x] = l; } }
    };
    const lut = new Uint8ClampedArray(1281);
    for (let i = 0; i <= 1280; i++) { let v = clamp((i / 1024 - lo) / (hi - lo), 0, 1); if (gam !== 1) v = v ** gam; v = (v - 0.5) * C + 0.5 + br * 0.6; lut[i] = v * 255 + 0.5; }
    const sat = F.sat ?? 1, o = new Uint8ClampedArray(N * 4);
    for (let y = 0, i = 0, k = 0; y < h; y++) {
      if (bg) loadRow(y);
      for (let x = 0; x < w; x++, i++, k += 4) {
        let r = px[k], g = px[k + 1], b = px[k + 2];
        if (sh > 0) { let d = L[i] - B[i]; d = d > 2 ? d - 2 : d < -2 ? d + 2 : 0; d *= sh; r += d; g += d; b += d; }
        if (bg) { r /= row[0][x]; g /= row[1][x]; b /= row[2][x]; } else { r /= 255; g /= 255; b /= 255; }
        if (sat !== 1) { const l = r * 0.3 + g * 0.587 + b * 0.113; r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat; }
        r = r * 1024; g = g * 1024; b = b * 1024;
        o[k] = lut[r < 0 ? 0 : r > 1280 ? 1280 : r | 0]; o[k + 1] = lut[g < 0 ? 0 : g > 1280 ? 1280 : g | 0]; o[k + 2] = lut[b < 0 ? 0 : b > 1280 ? 1280 : b | 0]; o[k + 3] = 255;
      }
    }
    return o;
  }

  /* Độ nét: năng lượng Laplace ở vùng giữa, chuẩn hóa theo độ tương phản */
  function sharpness(rgba, w, h) {
    let s = 0, n = 0, m = 0, m2 = 0; const Y = i => (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) / 256;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = (y * w + x) * 4, c = Y(i), l = 4 * c - Y(i - 4) - Y(i + 4) - Y(i - w * 4) - Y(i + w * 4); s += l * l; m += c; m2 += c * c; n++; }
    const v = m2 / n - (m / n) ** 2; return Math.sqrt(s / n / (v + 60));
  }

  /* quad tính theo tỉ lệ 0..1 của ảnh */
  function render(px, W, H, o) {
    const q = o.quad.map(p => [p[0] * W, p[1] * H]), [w, h] = outSize(q, W, H, o.paper, o.max || 4000);
    let r = warp(px, W, H, q, w, h, true); r = filter(r, w, h, o); return rotate(r, w, h, o.rot || 0);
  }
  return { homography, background, params, detect, refine, outSize, ratio, warp, rotate, filter, sharpness, render, area, convex, FILTERS };
}
if (typeof module !== 'undefined') module.exports = LHHCore;
