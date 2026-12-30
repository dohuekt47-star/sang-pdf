// Xử lý ảnh chụp giấy tờ: tìm mép, làm phẳng, xóa nền, làm rõ chữ. Chỉ dùng ImageData nên chạy được cả trong Worker.
// findPaper: tìm bốn mép tờ giấy trong ảnh chụp. Nhận ImageData nhỏ (cạnh dài khoảng 360px), trả về bốn góc theo tỉ lệ 0..1 hoặc null.
// Cách làm: tìm các đường thẳng mà một bên sáng hơn bên kia, rồi chọn tứ giác có bốn cạnh rõ nhất và bên trong là giấy.
{
const blur = (a, w, h) => {
  const t = new Float32Array(a.length), o = new Float32Array(a.length), K = [1, 4, 6, 4, 1];
  const c = (v, m) => v < 0 ? 0 : v > m ? m : v;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = -2; k < 3; k++) s += K[k + 2] * a[y * w + c(x + k, w - 1)]; t[y * w + x] = s / 16; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = -2; k < 3; k++) s += K[k + 2] * t[c(y + k, h - 1) * w + x]; o[y * w + x] = s / 16; }
  return o;
};
self.findPaper = ({ data: D, width: w, height: h }) => {
  let L = new Float32Array(w * h);
  const paper = new Float32Array(w * h), hist = new Uint32Array(256);
  for (let i = 0; i < w * h; i++) { L[i] = .3 * D[i * 4] + .59 * D[i * 4 + 1] + .11 * D[i * 4 + 2]; hist[L[i] | 0]++; }
  let hi = 255; for (let n = 0; hi > 0 && (n += hist[hi]) < w * h * .1;) hi--;
  for (let i = 0; i < w * h; i++) { const r = D[i * 4], g = D[i * 4 + 1], b = D[i * 4 + 2], M = Math.max(r, g, b); paper[i] = M > hi * .6 && (M - Math.min(r, g, b)) / M < .2 ? 1 : 0; }
  L = blur(L, w, h);
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { const i = y * w + x; gx[i] = (L[i + 2] - L[i - 2]) / hi * 200; gy[i] = (L[i + 2 * w] - L[i - 2 * w]) / hi * 200; }
  // Tổng dồn của vùng giấy để tính nhanh tỉ lệ giấy
  const T = 10, R = Math.ceil(Math.hypot(w, h)), DEG = 26, tops = [];
  // kind 0: trái (sáng dần sang phải), 1: phải, 2: trên, 3: dưới
  for (let kind = 0; kind < 4; kind++) {
    const acc = new Float32Array((2 * DEG + 1) * (2 * R + 1)), sg = kind % 2 ? -1 : 1, vert = kind < 2;
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const i = y * w + x, a = (vert ? gx[i] : gy[i]) * sg, b = (vert ? gy[i] : gx[i]) * sg;
      if (a < 4) continue;
      const deg = Math.atan2(b, a) * 180 / Math.PI;
      if (Math.abs(deg) > DEG + 6) continue;
      const v = Math.min(1, a / T);
      for (let d = Math.max(-DEG, Math.round(deg) - 8); d <= Math.min(DEG, Math.round(deg) + 8); d++) {
        const t = d * Math.PI / 180, r = vert ? x * Math.cos(t) + y * Math.sin(t) : y * Math.cos(t) + x * Math.sin(t);
        acc[(d + DEG) * (2 * R + 1) + Math.round(r) + R] += v;
      }
    }
    const list = [];
    for (let n = 0; n < 14; n++) {
      let best = 0, bi = -1; for (let i = 0; i < acc.length; i++) if (acc[i] > best) { best = acc[i]; bi = i; }
      if (best < (vert ? h : w) * .15) break;
      const d = Math.floor(bi / (2 * R + 1)) - DEG, r = bi % (2 * R + 1) - R, t = d * Math.PI / 180;
      list.push({ a: vert ? Math.cos(t) : Math.sin(t), b: vert ? Math.sin(t) : Math.cos(t), r });
      const mid = (vert ? h : w) / 2; // xóa các đường gần trùng
      const at = (d2, r2) => { const q = d2 * Math.PI / 180; return (r2 - mid * Math.sin(q)) / Math.cos(q); }, p0 = at(d, r);
      for (let e = -DEG; e <= DEG; e++) if (Math.abs(e - d) <= 4) for (let q = -R; q <= R; q++) if (Math.abs(at(e, q) - p0) < 5) acc[(e + DEG) * (2 * R + 1) + q + R] = 0;
    }
    tops.push(list);
  }
  const cross = (p, q) => { const z = p.a * q.b - q.a * p.b; return [(p.r * q.b - q.r * p.b) / z, (p.a * q.r - q.a * p.r) / z]; };
  // Phần cạnh có biên sáng/tối đúng chiều
  const side = (p, q, l, sg) => {
    let s = 0; const n = 48;
    for (let k = 0; k < n; k++) {
      const f = (k + .5) / n, x = p[0] + (q[0] - p[0]) * f, y = p[1] + (q[1] - p[1]) * f; let m = 0;
      for (let o = -2; o <= 2; o++) { const X = Math.round(x + l.a * o), Y = Math.round(y + l.b * o); if (X > 1 && Y > 1 && X < w - 2 && Y < h - 2) m = Math.max(m, (gx[Y * w + X] * l.a + gy[Y * w + X] * l.b) * sg); }
      // Dòng chữ, đường kẻ bảng là vệt tối mảnh: ngay phía ngoài lại sáng lên mạnh như cũ
      let back = 0; for (let o = 2; o <= 6; o++) { const X = Math.round(x - l.a * o * sg), Y = Math.round(y - l.b * o * sg); if (X > 1 && Y > 1 && X < w - 2 && Y < h - 2) back = Math.max(back, -(gx[Y * w + X] * l.a + gy[Y * w + X] * l.b) * sg); }
      s += Math.min(1, m / T) * (back > m * .6 ? .45 : 1);
    }
    return s / n;
  };
  let win = null, top = 0;
  const pad = .03;
  for (const [li, l] of tops[0].entries()) for (const [ri, r] of tops[1].entries()) for (const [ti, t] of tops[2].entries()) for (const [bi, b] of tops[3].entries()) {
    const q = [cross(l, t), cross(r, t), cross(r, b), cross(l, b)];
    if (q.some(p => !(p[0] > -pad * w && p[0] < w * (1 + pad) && p[1] > -pad * h && p[1] < h * (1 + pad)))) continue;
    const len = (i, j) => Math.hypot(q[i][0] - q[j][0], q[i][1] - q[j][1]), W1 = len(0, 1), W2 = len(3, 2), H1 = len(0, 3), H2 = len(1, 2);
    if (q[1][0] - q[0][0] < w * .2 || q[3][1] - q[0][1] < h * .2 || q[2][0] - q[3][0] < w * .2 || q[2][1] - q[1][1] < h * .2) continue;
    if (Math.min(W1, W2) / Math.max(W1, W2) < .7 || Math.min(H1, H2) / Math.max(H1, H2) < .7) continue;
    let area = 0; for (let i = 0; i < 4; i++) { const u = q[i], v = q[(i + 1) % 4]; area += u[0] * v[1] - v[0] * u[1]; }
    area = area / 2 / (w * h); if (area < .12) continue;
    const s = [side(q[0], q[3], l, 1), side(q[1], q[2], r, -1), side(q[0], q[1], t, 1), side(q[3], q[2], b, -1)];
    const lo = Math.min(...s); if (lo < .35) continue;
    let sc = ((s[0] + s[1] + s[2] + s[3]) / 4 * .6 + lo * .4) * Math.pow(area, .3);
    // Ưu tiên góc gần vuông, cạnh đối gần song song và tỉ lệ khổ A
    let skew = 0; for (let i = 0; i < 4; i++) { const p = q[i], u = q[(i + 1) % 4], v = q[(i + 3) % 4]; skew = Math.max(skew, Math.abs((u[0] - p[0]) * (v[0] - p[0]) + (u[1] - p[1]) * (v[1] - p[1])) / Math.hypot(u[0] - p[0], u[1] - p[1]) / Math.hypot(v[0] - p[0], v[1] - p[1])); }
    const ratio = Math.max(W1 + W2, H1 + H2) / Math.min(W1 + W2, H1 + H2), off = Math.max(0, 1.22 - ratio, ratio - 1.5);
    sc *= (1 - Math.max(0, skew - .08) * .9) * (1 - Math.min(.3, off)) * (.6 + .4 * Math.min(W1, W2) / Math.max(W1, W2)) * (.6 + .4 * Math.min(H1, H2) / Math.max(H1, H2));
    if (sc <= top) continue;
    let pin = 0; for (let i = 0; i < 14; i++) for (let j = 0; j < 14; j++) {
      const u = (i + .5) / 14, v = (j + .5) / 14, x = (q[0][0] * (1 - u) + q[1][0] * u) * (1 - v) + (q[3][0] * (1 - u) + q[2][0] * u) * v, y = (q[0][1] * (1 - u) + q[1][1] * u) * (1 - v) + (q[3][1] * (1 - u) + q[2][1] * u) * v;
      pin += paper[Math.min(h - 1, Math.max(0, y | 0)) * w + Math.min(w - 1, Math.max(0, x | 0))];
    }
    pin /= 196; if (pin < .75) continue;
    sc *= pin; if (sc > top) { top = sc; win = { q, s, area, pin }; }
  }
  if (!win) return null;
  const out = win.q.map(([x, y]) => [Math.min(1, Math.max(0, x / w)), Math.min(1, Math.max(0, y / h))]);
  out.score = top; out.info = win; return out;
};

// ---------- Làm phẳng
// Lưới toạ độ: mỗi nút (u,v) của tờ giấy phẳng ứng với một điểm trong ảnh chụp
const NU = 48, NV = 64;
const homography = q => {
  const [a, b, c, d] = q, sx = a[0] - b[0] + c[0] - d[0], sy = a[1] - b[1] + c[1] - d[1], dx1 = b[0] - c[0], dx2 = d[0] - c[0], dy1 = b[1] - c[1], dy2 = d[1] - c[1];
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9, g = (sx * dy2 - dx2 * sy) / det, h = (dx1 * sy - sx * dy1) / det;
  const A = b[0] - a[0] + g * b[0], B = d[0] - a[0] + h * d[0], D = b[1] - a[1] + g * b[1], E = d[1] - a[1] + h * d[1];
  return (u, v) => { const z = g * u + h * v + 1; return [(A * u + B * v + a[0]) / z, (D * u + E * v + a[1]) / z]; };
};
const grayOf = ({ data: D, width: w, height: h }) => { const L = new Float32Array(w * h); for (let i = 0; i < L.length; i++) L[i] = .3 * D[i * 4] + .59 * D[i * 4 + 1] + .11 * D[i * 4 + 2]; return L; };

// Dò mép giấy cong: từ cạnh thẳng, mỗi điểm được dời vào/ra để bám đúng mép thật
function curves(small, quad) {
  const w = small.width, h = small.height, L = blur(grayOf(small), w, h), N = 48, M = Math.round(Math.max(w, h) * .035);
  const at = (x, y) => { x = Math.min(w - 1.001, Math.max(0, x)); y = Math.min(h - 1.001, Math.max(0, y)); const X = x | 0, Y = y | 0, f = x - X, g = y - Y, i = Y * w + X; return (L[i] * (1 - f) + L[i + 1] * f) * (1 - g) + (L[i + w] * (1 - f) + L[i + w + 1] * f) * g; };
  const q = quad.map(p => [p[0] * w, p[1] * h]), H = homography(q);
  const sides = [t => H(0, t), t => H(1, t), t => H(t, 0), t => H(t, 1)], mid = H(.5, .5);
  return sides.map(P => {
    const a = P(0), b = P(1), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let n = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; // pháp tuyến hướng vào trong giấy
    if ((mid[0] - a[0]) * n[0] + (mid[1] - a[1]) * n[1] < 0) n = [-n[0], -n[1]];
    const S = 2 * M + 1, cost = [], from = [];
    for (let k = 0; k <= N; k++) {
      const p = P(k / N), c = new Float32Array(S), f = new Int16Array(S);
      for (let o = 0; o < S; o++) {
        const x = p[0] + n[0] * (o - M), y = p[1] + n[1] * (o - M), inside = x > 2 && y > 2 && x < w - 3 && y < h - 3;
        const g = inside ? (at(x + n[0] * 2, y + n[1] * 2) - at(x - n[0] * 2, y - n[1] * 2)) / 10 : 0;
        const e = -Math.max(0, Math.min(2, g)) + Math.abs(o - M) * .02;
        if (!k) { c[o] = e; continue; }
        let best = 1e9, bi = o; for (let d = -2; d <= 2; d++) { const j = o + d; if (j < 0 || j >= S) continue; const v = cost[k - 1][j] + d * d * .35; if (v < best) { best = v; bi = j; } }
        c[o] = e + best; f[o] = bi;
      }
      cost.push(c); from.push(f);
    }
    let o = cost[N].indexOf(Math.min(...cost[N])); const off = new Float32Array(N + 1);
    for (let k = N; k >= 0; k--) { off[k] = o - M; o = from[k][o]; }
    const sm = off.map((_, k) => { let s = 0, m = 0; for (let d = -2; d <= 2; d++) if (off[k + d] !== undefined) { s += off[k + d]; m++; } return s / m; });
    return t => { const f = Math.min(N - .001, Math.max(0, t * N)), i = f | 0, v = sm[i] * (1 - (f - i)) + sm[i + 1] * (f - i) + 1.2; return [n[0] * v / w, n[1] * v / h]; };
  });
}
function mesh(quad, cv, bend) {
  const H = homography(quad), X = new Float32Array((NU + 1) * (NV + 1)), Y = new Float32Array(X.length);
  for (let j = 0, i = 0; j <= NV; j++) for (let k = 0; k <= NU; k++, i++) {
    let u = k / NU, v = j / NV;
    if (bend) [u, v] = bend(u, v);
    let [x, y] = H(u, v);
    if (cv) { const l = cv[0](v), r = cv[1](v), t = cv[2](u), b = cv[3](u); x += l[0] * (1 - u) + r[0] * u + t[0] * (1 - v) + b[0] * v; y += l[1] * (1 - u) + r[1] * u + t[1] * (1 - v) + b[1] * v; }
    X[i] = x; Y[i] = y;
  }
  return { X, Y };
}
function sample(src, { X, Y }, W, H) {
  const S = src.data, w = src.width, h = src.height, O = new Uint8ClampedArray(W * H * 4), n = NU + 1;
  for (let y = 0, i = 0; y < H; y++) {
    const gy = Math.min(NV - 1e-4, y / (H - 1) * NV), j = gy | 0, fy = gy - j;
    for (let x = 0; x < W; x++, i += 4) {
      const gx = Math.min(NU - 1e-4, x / (W - 1) * NU), k = gx | 0, fx = gx - k, m = j * n + k, a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, d = fx * fy;
      const px = Math.min(w - 1.001, Math.max(0, (X[m] * a + X[m + 1] * b + X[m + n] * c + X[m + n + 1] * d) * w - .5)), py = Math.min(h - 1.001, Math.max(0, (Y[m] * a + Y[m + 1] * b + Y[m + n] * c + Y[m + n + 1] * d) * h - .5));
      const x0 = px | 0, y0 = py | 0, f = px - x0, g = py - y0, p = (y0 * w + x0) * 4, q = p + w * 4;
      for (let e = 0; e < 3; e++) O[i + e] = (S[p + e] * (1 - f) + S[p + 4 + e] * f) * (1 - g) + (S[q + e] * (1 - f) + S[q + 4 + e] * f) * g;
      O[i + 3] = 255;
    }
  }
  return { data: O, width: W, height: H };
}
// Độ lượn của dòng chữ: so khớp từng dải dọc với dải kề bên, rồi khớp một mặt cong trơn
function measure(img, across) {
  let w = img.width, h = img.height, L = grayOf(img);
  if (across) { const T = new Float32Array(L.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) T[x * h + y] = L[y * w + x]; L = T; [w, h] = [h, w]; }
  const ink = new Float32Array(w * h), R = 12; // mực = tối hơn nền xung quanh theo chiều đứng
  for (let x = 0; x < w; x++) { let s = 0, m = 0; const add = (y, k) => { if (y >= 0 && y < h) { s += k * L[y * w + x]; m += k; } }; for (let y = 0; y < R; y++) add(y, 1); for (let y = 0; y < h; y++) { add(y + R, 1); add(y - R - 1, -1); const d = s / m - L[y * w + x]; ink[y * w + x] = d > 6 ? Math.min(d, 60) : 0; } }
  const n = 20, sw = w / n, prof = [];
  for (let k = 0; k < n; k++) { const p = new Float32Array(h), a = Math.floor(k * sw), b = Math.floor((k + 1) * sw); for (let y = 0; y < h; y++) { let s = 0; for (let x = a; x < b; x++) s += ink[y * w + x]; p[y] = s / (b - a); } prof.push(p); }
  const pts = [], win = 26, K = 6;
  for (let k = 0; k + 1 < n; k++) for (let c = win + K + 4; c < h - win - K - 4; c += 13) {
    const p = prof[k], q = prof[k + 1]; let mp = 0, sp = 0; for (let y = c - win; y <= c + win; y++) mp += p[y]; mp /= 2 * win + 1; for (let y = c - win; y <= c + win; y++) sp += (p[y] - mp) ** 2;
    if (sp < 60) continue;
    const r = []; for (let d = -K; d <= K; d++) { let mq = 0, sq = 0, x = 0; for (let y = c - win; y <= c + win; y++) mq += q[y + d]; mq /= 2 * win + 1; for (let y = c - win; y <= c + win; y++) { const e = q[y + d] - mq; sq += e * e; x += e * (p[y] - mp); } r.push(sq < 60 ? 0 : x / Math.sqrt(sp * sq)); }
    let b = 0; for (let i = 1; i < r.length; i++) if (r[i] > r[b]) b = i;
    if (r[b] < .7 || b === 0 || b === r.length - 1) continue;
    const z = r[b - 1] - 2 * r[b] + r[b + 1], d = b - K + (z ? .5 * (r[b - 1] - r[b + 1]) / z : 0);
    pts.push({ u: (k + 1) / n, v: c / h, s: d * n / h, w: (r[b] - .6) });
  }
  return { pts, sum: pts.reduce((a, p) => a + p.w, 0) };
}
function fitBend(pts) {
  const I = 4, J = 4, n = I * J, dphi = (u, v) => { const o = []; const U = 2 * u - 1, V = 2 * v - 1; for (let i = 1; i <= I; i++) for (let j = 0; j < J; j++) o.push(2 * i * U ** (i - 1) * V ** j); return o; };
  const ph = pts.map(p => dphi(p.u, p.v)); let c = new Array(n).fill(0);
  for (let it = 0; it < 5; it++) {
    const A = Array.from({ length: n }, () => new Float64Array(n + 1)); let tot = 0;
    pts.forEach((p, k) => { const f = ph[k], e = p.s - f.reduce((a, x, i) => a + x * c[i], 0), wt = it ? p.w / (1 + (e / .012) ** 2) : p.w; tot += wt; for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += wt * f[i] * f[j]; A[i][n] += wt * f[i] * p.s; } });
    for (let i = 0; i < n; i++) A[i][i] += tot * .01 * (1 + (i % J) + ((i / J) | 0));
    for (let i = 0; i < n; i++) { let m = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r; [A[i], A[m]] = [A[m], A[i]]; for (let r = 0; r < n; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let k = i; k <= n; k++) A[r][k] -= f * A[i][k]; } }
    c = A.map((r, i) => r[n] / r[i]);
  }
  const val = (u, v) => { let s = 0, k = 0; const U = 2 * u - 1, V = 2 * v - 1; for (let i = 1; i <= I; i++) for (let j = 0; j < J; j++) s += c[k++] * U ** i * V ** j; return s; };
  const lim = x => Math.max(-.05, Math.min(.05, x));
  // Giữ vị trí trung bình của mỗi dòng, chỉ bỏ phần lượn
  return (u, v) => { let m = 0; for (let k = 0; k <= 8; k++) m += val(k / 8, v); return lim(val(u, v) - m / 9); };
}
// Trả về ảnh tờ giấy đã nắn. small: bản thu nhỏ (360px) của src
self.straighten = (src, small, quad, flat) => {
  const full = quad.every(([x, y]) => (x < .004 || x > .996) && (y < .004 || y > .996)); // chưa cắt thì không dò mép, không đổi tỉ lệ
  const P = quad.map(p => [p[0] * src.width, p[1] * src.height]), len = (a, b) => Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1]);
  let W = Math.max(len(0, 1), len(3, 2)), H = Math.max(len(0, 3), len(1, 2));
  const r = Math.max(W, H) / Math.min(W, H); // gần khổ A thì đưa về đúng tỉ lệ khổ A
  if (flat && !full && r > 1.26 && r < 1.58) { const a = Math.sqrt(W * H / Math.SQRT2); [W, H] = W < H ? [a, a * Math.SQRT2] : [a * Math.SQRT2, a]; }
  W = Math.max(8, Math.round(W)); H = Math.max(8, Math.round(H));
  if (!flat) return sample(src, mesh(quad), W, H);
  const cv = full ? null : curves(small, quad), k = 900 / Math.max(W, H), sw = Math.round(W * k), sh = Math.round(H * k), bends = [];
  const bend = (u, v) => { for (let i = bends.length - 1; i >= 0; i--) { const [f, x] = bends[i]; if (x) u = u + f(v, u); else v = v + f(u, v); } return [Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, v))]; };
  let across = null;
  for (let it = 0; it < 3; it++) {
    const s = sample(src, mesh(quad, cv, bend), sw, sh);
    let m;
    if (across === null) { const a = measure(s, false), b = measure(s, true); across = b.sum > a.sum * 1.2; m = across ? b : a; } else m = measure(s, across);
    if (m.pts.length < 30) break;
    bends.push([fitBend(m.pts), across]);
  }
  return sample(src, mesh(quad, cv, bend), W, H);
};

// ---------- Làm rõ chữ, xóa nền
self.cleanUp = (im, mode, clear) => {
  const W = im.width, H = im.height, P = im.data, cell = Math.max(8, Math.round(Math.max(W, H) / 56)), w = Math.max(2, Math.ceil(W / cell)), h = Math.max(2, Math.ceil(H / cell));
  let bg = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { // mức sáng của giấy trong từng ô
    const v = [[], [], []], st = Math.max(1, cell / 8);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const X = Math.min(W - 1, (x * cell + i * st) | 0), Y = Math.min(H - 1, (y * cell + j * st) | 0), p = (Y * W + X) * 4; v[0].push(P[p]); v[1].push(P[p + 1]); v[2].push(P[p + 2]); }
    for (let n = 0; n < 3; n++) { v[n].sort((a, b) => a - b); bg[(y * w + x) * 3 + n] = v[n][50]; }
  }
  for (const max of [true, false]) {
    const t = new Float32Array(bg.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let n = 0; n < 3; n++) { let s = 0, m = 0; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const q = bg[(Y * w + X) * 3 + n]; s = max ? Math.max(s, q) : s + q; m++; } t[(y * w + x) * 3 + n] = max ? s : s / m; }
    bg = t;
  }
  const N = new Float32Array(W * H * 3), lum = new Float32Array(W * H);
  for (let y = 0, i = 0; y < H; y++) {
    const gy = Math.min(h - 1.001, Math.max(0, (y + .5) / cell - .5)), y0 = gy | 0, fy = gy - y0;
    for (let x = 0; x < W; x++, i++) {
      const gx = Math.min(w - 1.001, Math.max(0, (x + .5) / cell - .5)), x0 = gx | 0, fx = gx - x0, p = (y0 * w + x0) * 3, q = p + w * 3;
      for (let n = 0; n < 3; n++) N[i * 3 + n] = Math.min(1.05, P[i * 4 + n] / Math.max(40, (bg[p + n] * (1 - fx) + bg[p + 3 + n] * fx) * (1 - fy) + (bg[q + n] * (1 - fx) + bg[q + 3 + n] * fx) * fy));
      lum[i] = .3 * N[i * 3] + .59 * N[i * 3 + 1] + .11 * N[i * 3 + 2];
    }
  }
  const soft = blur(lum, W, H), hist = new Uint32Array(110); let ink = 0;
  for (let i = 0; i < lum.length; i++) if (lum[i] < .8) { hist[Math.max(0, lum[i] * 100) | 0]++; ink++; }
  let lo = 0; for (let n = 0; lo < 60 && (n += hist[lo]) < ink * .25;) lo++; // độ đậm của mực trong chính ảnh này
  lo = Math.max(.15, Math.min(.6, lo / 100)); const hi = mode === 'bw' ? .84 : .9;
  for (let i = 0; i < lum.length; i++) {
    const l = lum[i] + (lum[i] - soft[i]) * 1.2; let t = (l - lo) / (hi - lo); t = t < 0 ? 0 : t > 1 ? 1 : t;
    t = mode === 'bw' ? t * t * (3 - 2 * t) : t ** 1.25;
    // Mực màu (dấu đỏ, chữ ký xanh) giữ độ sáng gốc để không bị sẫm thành đen
    const ch = mode === 'bw' ? 0 : Math.min(1, Math.max(0, (Math.max(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) - Math.min(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) - .06) * 6));
    t = t * (1 - ch) + Math.min(1, Math.max(0, lum[i] * 1.08 - .06)) * ch;
    const c = mode === 'bw' ? 0 : .4 + 1.1 * ch;
    for (let n = 0; n < 3; n++) { const d = N[i * 3 + n] - lum[i]; P[i * 4 + n] = (t + (Math.abs(d) < .035 ? 0 : d * c)) * 255; }
  }
  if (clear) { // vệt nền dính vào mép: lan từ ngoài vào, chỉ trong dải sát mép
    const B = Math.round(Math.min(W, H) * .035), seen = new Uint8Array(W * H), st = [], dirty = i => lum[i] < .9;
    const push = (x, y) => { if (x < 0 || y < 0 || x >= W || y >= H || Math.min(x, y, W - 1 - x, H - 1 - y) > B) return; const i = y * W + x; if (seen[i] || !dirty(i)) return; seen[i] = 1; st.push(i); };
    for (let x = 0; x < W; x++) { push(x, 0); push(x, H - 1); push(x, 1); push(x, H - 2); } for (let y = 0; y < H; y++) { push(0, y); push(W - 1, y); push(1, y); push(W - 2, y); }
    while (st.length) { const i = st.pop(), x = i % W, y = (i / W) | 0; push(x + 1, y); push(x - 1, y); push(x, y + 1); push(x, y - 1); }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (Math.min(x, y, W - 1 - x, H - 1 - y) > B + 2) { x = Math.max(x, W - B - 4); if (Math.min(x, y, W - 1 - x, H - 1 - y) > B + 2) continue; } if (seen[y * W + x]) for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const X = x + i, Y = y + j; if (X >= 0 && Y >= 0 && X < W && Y < H) { const p = (Y * W + X) * 4; P[p] = P[p + 1] = P[p + 2] = 255; } } }
  }
  return im;
};
if (typeof document === 'undefined' && typeof postMessage === 'function' && typeof importScripts === 'function') onmessage = e => { const q = self.findPaper(e.data); postMessage(q && { quad: q.map(p => [...p]), score: q.score }); };
}
