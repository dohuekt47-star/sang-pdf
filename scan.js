// Tìm bốn mép tờ giấy trong ảnh chụp. Nhận ImageData nhỏ (cạnh dài khoảng 360px), trả về bốn góc theo tỉ lệ 0..1 hoặc null.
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
}
