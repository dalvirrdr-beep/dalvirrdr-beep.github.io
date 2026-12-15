/* Signals tool - EVT (peaks-over-threshold + GPD) crypto futures signals.
   Signals only. No orders, no keys, no accounts. Runs fully in the browser. */
(function (root) {
'use strict';
const M = {};
const VN = 24; // volatility lookback (candles)

/* ---------- maths ---------- */
M.quantile = function (a, q) { // a sorted ascending
  if (!a.length) return NaN;
  const p = (a.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p);
  return a[lo] + (a[hi] - a[lo]) * (p - lo);
};
M.stdev = function (a) {
  const n = a.length; if (n < 2) return 0;
  let m = 0; for (const x of a) m += x; m /= n;
  let s = 0; for (const x of a) s += (x - m) * (x - m);
  return Math.sqrt(s / (n - 1));
};
M.ema = function (a, n) {
  const k = 2 / (n + 1); let e = a[0]; const out = [e];
  for (let i = 1; i < a.length; i++) { e = a[i] * k + e * (1 - k); out.push(e); }
  return out;
};
M.atr = function (h, l, c, n) { // Wilder ATR, aligned with candles
  const out = new Array(c.length).fill(NaN); if (c.length <= n) return out;
  const tr = [0];
  for (let i = 1; i < c.length; i++) tr.push(Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])));
  let a = 0; for (let i = 1; i <= n; i++) a += tr[i]; a /= n; out[n] = a;
  for (let i = n + 1; i < c.length; i++) { a = (a * (n - 1) + tr[i]) / n; out[i] = a; }
  return out;
};
/* GPD fit by probability-weighted moments (Hosking & Wallis 1987), shape clamped for robustness.
   exc = excesses over threshold (all > 0). Returns {xi, beta, n}. */
M.fitGPD = function (exc) {
  const n = exc.length, y = exc.slice().sort((a, b) => a - b);
  let a0 = 0, a1 = 0;
  for (let i = 0; i < n; i++) { a0 += y[i]; a1 += y[i] * (1 - (i + 1 - 0.35) / n); }
  a0 /= n; a1 /= n;
  const d = a0 - 2 * a1;
  let xi = 0;
  if (d > 1e-15 && a0 > 0) xi = 2 - a0 / d;
  xi = Math.max(-0.25, Math.min(0.5, xi));
  const beta = a0 * (1 - xi); // keeps the fitted mean equal to the sample mean
  return { xi: xi, beta: beta, n: n };
};
M.gpdSurv = function (y, xi, beta) { // P(Y > y | exceed)
  if (y <= 0) return 1;
  if (Math.abs(xi) < 1e-6) return Math.exp(-y / beta);
  const b = 1 + xi * y / beta;
  if (b <= 0) return 0;
  return Math.pow(b, -1 / xi);
};
/* Tail model for a sample of positive-ish moves. P(M > x) = p_u [1 + xi (x-u)/beta]^(-1/xi) for x > u,
   empirical frequency for x <= u. */
M.tailModel = function (samples, q) {
  const s = samples.slice().sort((a, b) => a - b), n = s.length;
  const u = M.quantile(s, q), exc = [];
  for (const v of s) if (v > u) exc.push(v - u);
  const pu = exc.length / n;
  const fit = exc.length >= 8 ? M.fitGPD(exc) : { xi: 0, beta: exc.length ? exc.reduce((a, b) => a + b, 0) / exc.length : 1e-9, n: exc.length };
  const model = { u: u, pu: pu, xi: fit.xi, beta: fit.beta, nExc: exc.length, n: n };
  model.prob = function (x) {
    if (x <= u) { // empirical: count of s > x
      let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (s[m] > x) hi = m; else lo = m + 1; }
      return (n - lo) / n;
    }
    if (!exc.length) return 0;
    return pu * M.gpdSurv(x - u, fit.xi, fit.beta);
  };
  return model;
};

/* ---------- data prep (no look-ahead: sample i only uses candles i..i+H) ---------- */
M.prep = function (cs, H) {
  const n = cs.length, c = cs.map(x => x.c), h = cs.map(x => x.h), l = cs.map(x => x.l);
  const lr = [0]; for (let i = 1; i < n; i++) lr.push(Math.log(c[i] / c[i - 1]));
  const vol = new Array(n).fill(NaN);
  for (let i = VN; i < n; i++) vol[i] = M.stdev(lr.slice(i - VN + 1, i + 1));
  const up = new Array(n).fill(NaN), dn = new Array(n).fill(NaN);
  for (let i = 0; i + H < n; i++) {
    let mx = -Infinity, mn = Infinity;
    for (let k = i + 1; k <= i + H; k++) { if (h[k] > mx) mx = h[k]; if (l[k] < mn) mn = l[k]; }
    up[i] = Math.log(mx / c[i]);     // r = ln(S_t/S_0) at the best point inside the horizon
    dn[i] = -Math.log(mn / c[i]);    // same for the worst point (as a positive number)
  }
  return { n: n, H: H, c: c, h: h, l: l, t: cs.map(x => x.t), vol: vol, up: up, dn: dn,
    atr: M.atr(h, l, c, 14), e20: M.ema(c, 20), e50: M.ema(c, 50) };
};

function confidence(edge, margin, expR, nMin) {
  if (nMin < 20) return 'Low';
  if (edge >= 2 * margin && expR >= 0.3) return 'High';
  if (edge >= margin && expR >= 0.1) return 'Medium';
  return 'Low';
}

/* decision at the close of candle t. o: {q, R, margin, fee, window, frac, slMult, price} */
M.analyzeAt = function (P, t, o) {
  o = Object.assign({ q: 0.92, R: 1.5, margin: 0.05, fee: 0.0005, window: 1000, frac: 0.6, slMult: 1.5 }, o || {});
  const H = P.H, from = Math.max(VN, t - o.window + 1), to = t - H;
  const vnow = P.vol[t];
  let idx = [];
  for (let i = from; i <= to; i++) if (P.vol[i] > 0 && isFinite(P.up[i]) && isFinite(P.dn[i])) idx.push(i);
  if (!(vnow > 0) || idx.length < 150 || !(P.atr[t] > 0)) return { ok: false, reason: 'few', n: idx.length };
  // volatility-regime-similar subset: closest in log volatility ratio to now
  const key = new Map(); for (const i of idx) key.set(i, Math.abs(Math.log(P.vol[i] / vnow)));
  idx.sort((a, b) => key.get(a) - key.get(b));
  idx = idx.slice(0, Math.max(120, Math.ceil(idx.length * o.frac)));
  const mu = M.tailModel(idx.map(i => P.up[i]), o.q), md = M.tailModel(idx.map(i => P.dn[i]), o.q);
  const price = o.price || P.c[t], atr = P.atr[t];
  const dSL = o.slMult * atr, dTP = o.R * dSL;
  const be = 1 / (1 + o.R), feeR = 2 * o.fee * price / dSL;
  const xUp = d => Math.log((price + d) / price), xDn = d => (price - d > 0 ? -Math.log((price - d) / price) : 9);
  function side(pTP, pSL) {
    const tot = pTP + pSL, pWin = tot > 0 ? pTP / tot : 0.5;
    return { pTP: pTP, pSL: pSL, pWin: pWin, edge: pWin - be, expR: pWin * o.R - (1 - pWin) - feeR };
  }
  const L = side(mu.prob(xUp(dTP)), md.prob(xDn(dSL)));
  const S = side(md.prob(xDn(dTP)), mu.prob(xUp(dSL)));
  const trendUp = P.e20[t] > P.e50[t] && P.c[t] > P.e50[t], trendDn = P.e20[t] < P.e50[t] && P.c[t] < P.e50[t];
  const roc = t >= 6 ? P.c[t] / P.c[t - 6] - 1 : 0;
  const okL = trendUp && roc > 0 && L.edge >= o.margin && L.expR > 0.05;
  const okS = trendDn && roc < 0 && S.edge >= o.margin && S.expR > 0.05;
  const nMin = Math.min(mu.nExc, md.nExc);
  let sd = 'NONE';
  if (nMin >= 15) { if (okL && (!okS || L.expR >= S.expR)) sd = 'LONG'; else if (okS) sd = 'SHORT'; }
  const dir = sd === 'SHORT' ? -1 : 1;
  const best = sd === 'NONE' ? (L.expR >= S.expR ? 'LONG' : 'SHORT') : sd;
  const bs = best === 'LONG' ? L : S, bdir = best === 'LONG' ? 1 : -1;
  const probs = [dSL, dTP, 2 * dTP].map(d => ({ d: d, pct: d / price * 100, up: mu.prob(xUp(d)), dn: md.prob(xDn(d)) }));
  return { ok: true, side: sd, best: best, price: price, atr: atr, dSL: dSL, dTP: dTP, R: o.R,
    sl: price - bdir * dSL, tp: price + bdir * dTP, be: be, feeR: feeR, L: L, S: S, stat: bs, margin: o.margin,
    conf: sd === 'NONE' ? 'Low' : confidence(bs.edge, o.margin, bs.expR, nMin),
    up: { u: mu.u, pu: mu.pu, xi: mu.xi, beta: mu.beta, nExc: mu.nExc }, dn: { u: md.u, pu: md.pu, xi: md.xi, beta: md.beta, nExc: md.nExc },
    nSamples: idx.length, volRatio: vnow / (P.vol.slice(Math.max(VN, t - 300), t + 1).reduce((a, b) => a + b, 0) / Math.max(1, Math.min(301, t - VN + 1))),
    trend: trendUp ? 'UP' : trendDn ? 'DOWN' : 'FLAT', roc: roc, nMin: nMin, probs: probs, dir: dir, fewTail: nMin < 15 };
};

/* ---------- honest walk-forward backtest (conservative: SL first if SL and TP in the same candle) ---------- */
M.backtest = function (P, o) {
  const H = P.H, trades = []; let i = 300;
  while (i < P.n - 1) {
    const r = M.analyzeAt(P, i, o);
    if (!r.ok || r.side === 'NONE') { i++; continue; }
    if (i + H > P.n - 1) break; // unresolved at the end of data
    const d = r.side === 'LONG' ? 1 : -1, entry = P.c[i], sl = entry - d * r.dSL, tp = entry + d * r.dTP;
    let res = null, j = i + 1;
    for (; j <= i + H; j++) {
      const hitSL = d === 1 ? P.l[j] <= sl : P.h[j] >= sl, hitTP = d === 1 ? P.h[j] >= tp : P.l[j] <= tp;
      if (hitSL) { res = { g: -1, why: 'SL' }; break; }
      if (hitTP) { res = { g: r.R, why: 'TP' }; break; }
    }
    if (!res) { j = i + H; res = { g: d * (P.c[j] - entry) / r.dSL, why: 'TIME' }; }
    trades.push({ i: i, side: r.side, gross: res.g, net: res.g - r.feeR, why: res.why });
    i = j + 1;
  }
  let eq = 0, peak = 0, dd = 0, wins = 0, sum = 0, gp = 0, gl = 0;
  for (const t of trades) { eq += t.net; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq); sum += t.net; if (t.net > 0) { wins++; gp += t.net; } else gl += -t.net; }
  const n = trades.length;
  return { trades: n, wins: wins, winRate: n ? wins / n : 0, avgR: n ? sum / n : 0, totalR: sum, maxDD: dd,
    profitFactor: gl > 0 ? gp / gl : (gp > 0 ? Infinity : 0),
    tp: trades.filter(t => t.why === 'TP').length, sl: trades.filter(t => t.why === 'SL').length, timeout: trades.filter(t => t.why === 'TIME').length,
    candles: P.n - 300, list: trades };
};

/* ---------- position sizing (linear USDT-margined futures) ---------- */
M.sizing = function (a) {
  const risk = Math.min(Math.max(a.riskPct, 0.01), 2), lev = Math.max(1, a.lev), mmr = a.mmr == null ? 0.005 : a.mmr;
  const riskAmt = a.bankroll * risk / 100, dist = Math.abs(a.entry - a.stop);
  if (!(dist > 0) || !(a.entry > 0)) return null;
  const qty = riskAmt / dist, notional = qty * a.entry, margin = notional / lev;
  const liq = a.side === 'LONG' ? a.entry * (1 - 1 / lev + mmr) : a.entry * (1 + 1 / lev - mmr);
  const liqBeforeStop = a.side === 'LONG' ? liq >= a.stop : liq <= a.stop;
  return { riskPct: risk, riskAmt: riskAmt, qty: qty, notional: notional, margin: margin, liq: liq, liqBeforeStop: liqBeforeStop,
    marginTooBig: margin > a.bankroll, feeEst: notional * 0.0005 * 2, capped: a.riskPct > 2 };
};

M.fmtPrice = function (p) {
  if (!isFinite(p)) return '—';
  const a = Math.abs(p); const d = a >= 1000 ? 2 : a >= 10 ? 3 : a >= 1 ? 4 : 6;
  return p.toFixed(d);
};

root.Signals = M;
if (typeof module !== 'undefined' && module.exports) module.exports = M;

/* ================= UI (browser only) ================= */
if (typeof document === 'undefined') return;
const $ = id => document.getElementById(id);
const TF = { '15m': { H: 16, kr: 15 }, '1h': { H: 12, kr: 60 }, '4h': { H: 6, kr: 240 } };
const KRAKEN = { BTCUSDT: 'XBTUSDT', ETHUSDT: 'ETHUSDT', SOLUSDT: 'SOLUSDT', XRPUSDT: 'XRPUSDT' };
const T = {
  pa: {
    title: 'ਸਿਗਨਲ ਟੂਲ', sub: 'ਸਿਰਫ਼ ਸੰਕੇਤ – ਆਰਡਰ ਤੁਸੀਂ ਆਪ ਲਾਓ', back: '← ਹੋਮ',
    symbol: 'ਸਿੱਕਾ', tf: 'ਸਮਾਂ-ਫ੍ਰੇਮ', rr: 'ਇਨਾਮ : ਜੋਖਮ (R)', margin: 'ਘੱਟੋ-ਘੱਟ ਫ਼ਾਇਦਾ (ਪ੍ਰਤੀਸ਼ਤ ਅੰਕ)', refresh: 'ਤਾਜ਼ਾ ਕਰੋ', notify: 'ਸੂਚਨਾ ਚਾਲੂ',
    signal: 'ਸਿਗਨਲ', LONG: 'ਲੌਂਗ (ਖਰੀਦ)', SHORT: 'ਸ਼ਾਰਟ (ਵਿਕਰੀ)', NONE: 'ਕੋਈ ਟਰੇਡ ਨਹੀਂ',
    entry: 'ਐਂਟਰੀ', sl: 'ਸਟਾਪ-ਲੌਸ', tp: 'ਟੇਕ-ਪ੍ਰੋਫਿਟ', conf: 'ਭਰੋਸਾ', Low: 'ਘੱਟ', Medium: 'ਦਰਮਿਆਨਾ', High: 'ਵੱਧ',
    pwin: 'ਜਿੱਤ ਦੀ ਸੰਭਾਵਨਾ', be: 'ਬਰਾਬਰੀ ਲਈ ਲੋੜੀਂਦੀ', expr: 'ਔਸਤ ਕਮਾਈ (R, ਫ਼ੀਸ ਤੋਂ ਬਾਅਦ)',
    price: 'ਭਾਅ', mark: 'ਮਾਰਕ', funding: 'ਫੰਡਿੰਗ', source: 'ਡੇਟਾ ਸਰੋਤ', updated: 'ਅੱਪਡੇਟ', next: 'ਅਗਲਾ ਰਿਫ੍ਰੈਸ਼',
    tails: 'ਟੇਲ (EVT) ਸੰਭਾਵਨਾਵਾਂ', dist: 'ਦੂਰੀ', upP: 'P(ਉੱਪਰ ਵੱਲ ਚਾਲ > x)', dnP: 'P(ਥੱਲੇ ਵੱਲ ਚਾਲ > x)', fit: 'GPD ਫਿੱਟ',
    sizing: 'ਪੋਜ਼ੀਸ਼ਨ ਸਾਈਜ਼ ਕੈਲਕੁਲੇਟਰ', bankroll: 'ਕੁੱਲ ਪੂੰਜੀ', cur: 'ਕਰੰਸੀ', inr: '₹ ਪ੍ਰਤੀ USDT', risk: 'ਜੋਖਮ % (ਵੱਧ ਤੋਂ ਵੱਧ 2)', lev: 'ਲੀਵਰੇਜ (x)', side: 'ਪਾਸਾ',
    auto: 'ਸਿਗਨਲ ਅਨੁਸਾਰ', qty: 'ਮਾਤਰਾ', notional: 'ਕੁੱਲ ਆਕਾਰ', marginNeed: 'ਲੋੜੀਂਦਾ ਮਾਰਜਿਨ', riskAmt: 'ਸਟਾਪ \'ਤੇ ਨੁਕਸਾਨ', liq: 'ਲਗਭਗ ਲਿਕੁਇਡੇਸ਼ਨ ਭਾਅ', fees: 'ਅੰਦਾਜ਼ਨ ਫ਼ੀਸ',
    wLiq: '⚠ ਇਸ ਲੀਵਰੇਜ \'ਤੇ ਸਟਾਪ-ਲੌਸ ਤੋਂ ਪਹਿਲਾਂ ਹੀ ਲਿਕੁਇਡੇਸ਼ਨ ਹੋ ਜਾਵੇਗੀ! ਲੀਵਰੇਜ ਘਟਾਓ।', wMargin: '⚠ ਲੋੜੀਂਦਾ ਮਾਰਜਿਨ ਤੁਹਾਡੀ ਪੂੰਜੀ ਤੋਂ ਵੱਧ ਹੈ।', wCap: 'ਜੋਖਮ 2% \'ਤੇ ਰੋਕਿਆ ਗਿਆ।', noPlan: 'ਗਣਨਾ ਲਈ ਪਾਸਾ ਚੁਣੋ (ਹਾਲੇ ਕੋਈ ਸਿਗਨਲ ਨਹੀਂ)।',
    bt: 'ਬੈਕਟੈਸਟ (ਲੋਡ ਕੀਤੇ ਇਤਿਹਾਸ \'ਤੇ)', btTrades: 'ਟਰੇਡ', btWin: 'ਜਿੱਤ ਦਰ', btAvg: 'ਔਸਤ R', btTot: 'ਕੁੱਲ R', btDD: 'ਵੱਧ ਤੋਂ ਵੱਧ ਡ੍ਰਾਅਡਾਊਨ (R)', btPF: 'ਪ੍ਰਾਫਿਟ ਫੈਕਟਰ', btSplit: 'TP / SL / ਸਮਾਂ-ਸਮਾਪਤ',
    btNote: 'ਪਿਛਲੇ ਨਤੀਜੇ ਭਵਿੱਖ ਦੀ ਗਰੰਟੀ ਨਹੀਂ। ਟਰੇਡ ਓਵਰਲੈਪ ਨਹੀਂ ਕਰਦੇ, ਫ਼ੀਸ ਕੱਟੀ ਗਈ ਹੈ, ਪਰ ਸਲਿੱਪੇਜ ਨਹੀਂ। ਇੱਕੋ ਕੈਂਡਲ ਵਿੱਚ SL ਤੇ TP ਦੋਵੇਂ ਹੋਣ ਤਾਂ SL ਗਿਣਿਆ ਜਾਂਦਾ ਹੈ। ਥੋੜ੍ਹੇ ਟਰੇਡਾਂ ਦਾ ਨਤੀਜਾ ਭਰੋਸੇਯੋਗ ਨਹੀਂ ਹੁੰਦਾ।',
    btRun: 'ਚੱਲ ਰਿਹਾ ਹੈ…', btNone: 'ਇਸ ਡੇਟਾ ਵਿੱਚ ਕੋਈ ਟਰੇਡ ਨਹੀਂ ਬਣਿਆ।',
    disc: '⚠ ਇਹ ਸਿਰਫ਼ ਸਿਗਨਲ ਹਨ, ਵਿੱਤੀ ਸਲਾਹ ਨਹੀਂ। ਕ੍ਰਿਪਟੋ ਫਿਊਚਰਜ਼ ਵਿੱਚ ਉਮੀਦ ਤੋਂ ਵੱਧ ਨੁਕਸਾਨ ਹੋ ਸਕਦਾ ਹੈ, ਪੂਰੀ ਪੂੰਜੀ ਵੀ ਡੁੱਬ ਸਕਦੀ ਹੈ। ਇਹ ਪੰਨਾ ਕੋਈ ਆਰਡਰ ਨਹੀਂ ਲਾਉਂਦਾ ਅਤੇ ਕੋਈ key ਨਹੀਂ ਮੰਗਦਾ। ਆਪਣਾ 1–2% ਜੋਖਮ ਨਿਯਮ ਮੰਨੋ।',
    loading: 'ਡੇਟਾ ਲੋਡ ਹੋ ਰਿਹਾ ਹੈ…', err: 'ਡੇਟਾ ਨਹੀਂ ਮਿਲਿਆ। ਇੰਟਰਨੈੱਟ ਜਾਂਚੋ ਜਾਂ ਹੋਰ ਸਿੱਕਾ ਚੁਣੋ।', sec: 'ਸਕਿੰਟ'
  },
  en: {
    title: 'Signals Tool', sub: 'Signals only – you place the orders yourself', back: '← Home',
    symbol: 'Symbol', tf: 'Timeframe', rr: 'Reward : Risk (R)', margin: 'Min edge (percentage points)', refresh: 'Refresh', notify: 'Notifications on',
    signal: 'Signal', LONG: 'LONG (buy)', SHORT: 'SHORT (sell)', NONE: 'NO TRADE',
    entry: 'Entry', sl: 'Stop-loss', tp: 'Take-profit', conf: 'Confidence', Low: 'Low', Medium: 'Medium', High: 'High',
    pwin: 'Win probability', be: 'Break-even needs', expr: 'Expected R (after fees)',
    price: 'Price', mark: 'Mark', funding: 'Funding', source: 'Data source', updated: 'Updated', next: 'Next refresh',
    tails: 'Tail (EVT) probabilities', dist: 'Distance', upP: 'P(up move > x)', dnP: 'P(down move > x)', fit: 'GPD fit',
    sizing: 'Position size calculator', bankroll: 'Bankroll', cur: 'Currency', inr: '₹ per USDT', risk: 'Risk % (max 2)', lev: 'Leverage (x)', side: 'Side',
    auto: 'Follow signal', qty: 'Quantity', notional: 'Position value', marginNeed: 'Margin needed', riskAmt: 'Loss at stop', liq: 'Approx. liquidation price', fees: 'Est. fees',
    wLiq: '⚠ At this leverage you would be liquidated BEFORE your stop-loss. Lower the leverage.', wMargin: '⚠ Margin needed is more than your bankroll.', wCap: 'Risk capped at 2%.', noPlan: 'Pick a side to calculate (no signal right now).',
    bt: 'Backtest (on the loaded history)', btTrades: 'Trades', btWin: 'Win rate', btAvg: 'Avg R', btTot: 'Total R', btDD: 'Max drawdown (R)', btPF: 'Profit factor', btSplit: 'TP / SL / timed out',
    btNote: 'Past results do not guarantee anything. Trades do not overlap, fees are deducted, slippage is not. If SL and TP are both inside one candle, SL is counted. A small number of trades is not reliable.',
    btRun: 'Running…', btNone: 'No trades were generated on this data.',
    disc: '⚠ Signals only, not financial advice. Crypto futures can lose more than you expect, even your whole bankroll. This page places no orders and asks for no keys. Follow your own 1–2% risk rule.',
    loading: 'Loading data…', err: 'Could not load data. Check your internet or try another symbol.', sec: 's'
  }
};
let lang = localStorage.getItem('sig_lang') || 'pa';
const defaults = { symbol: 'BTCUSDT', tf: '1h', R: 1.5, margin: 5, bankroll: 1000, cur: 'USDT', inr: 90, risk: 1, lev: 5, side: 'auto', notify: false };
let S = Object.assign({}, defaults, JSON.parse(localStorage.getItem('sig_settings') || '{}'));
const save = () => localStorage.setItem('sig_settings', JSON.stringify(S));
const tr = k => (T[lang][k] != null ? T[lang][k] : k);
let cur = null, lastSig = {}, timer = null, countdown = 60, busy = false;

function applyLang() {
  document.documentElement.lang = lang === 'pa' ? 'pa' : 'en';
  document.querySelectorAll('[data-t]').forEach(e => { e.textContent = tr(e.getAttribute('data-t')); });
  $('langBtn').textContent = lang === 'pa' ? 'EN' : 'ਪੰਜਾਬੀ';
  $('disc').textContent = tr('disc'); $('btNote').textContent = tr('btNote');
}
function explain(r) {
  const pc = v => (v * 100).toFixed(1) + '%', f = M.fmtPrice;
  const st = r.stat, trendTxt = { UP: ['ਰੁਝਾਨ ਉੱਪਰ ਵੱਲ', 'trend is up'], DOWN: ['ਰੁਝਾਨ ਥੱਲੇ ਵੱਲ', 'trend is down'], FLAT: ['ਰੁਝਾਨ ਸਾਫ਼ ਨਹੀਂ', 'trend is unclear'] }[r.trend];
  if (r.fewTail) return lang === 'pa' ? 'ਟੇਲ ਦਾ ਅੰਦਾਜ਼ਾ ਲਾਉਣ ਲਈ ਡੇਟਾ ਕਾਫ਼ੀ ਨਹੀਂ, ਇਸ ਲਈ ਕੋਈ ਟਰੇਡ ਨਹੀਂ।' : 'Not enough tail data to estimate reliably, so no trade.';
  const dirPa = r.best === 'LONG' ? 'ਲੌਂਗ' : 'ਸ਼ਾਰਟ', dirEn = r.best === 'LONG' ? 'long' : 'short';
  if (r.side === 'NONE') {
    return lang === 'pa'
      ? 'ਕੋਈ ਟਰੇਡ ਨਹੀਂ: ' + dirPa + ' ਲਈ ਟੀਚੇ ਤੱਕ ਪਹੁੰਚਣ ਦੀ ਸੰਭਾਵਨਾ ' + pc(st.pTP) + ' ਅਤੇ ਸਟਾਪ ਲੱਗਣ ਦੀ ' + pc(st.pSL) + ' ਹੈ (ਜਿੱਤ ' + pc(st.pWin) + ', ਲੋੜ ' + pc(r.be + r.margin) + '), ' + trendTxt[0] + '। ਫ਼ਾਇਦਾ ਜਾਂ ਰੁਝਾਨ ਕਾਫ਼ੀ ਨਹੀਂ – ਸਬਰ ਰੱਖੋ।'
      : 'No trade: for a ' + dirEn + ' the chance of reaching the target is ' + pc(st.pTP) + ' vs ' + pc(st.pSL) + ' of hitting the stop (win ' + pc(st.pWin) + ', needs ' + pc(r.be + r.margin) + '), ' + trendTxt[1] + '. Edge or trend is not strong enough – be patient.';
  }
  return lang === 'pa'
    ? tr(r.side) + ': ਟੀਚੇ (' + f(r.tp) + ') ਤੱਕ ਪਹੁੰਚਣ ਦੀ ਸੰਭਾਵਨਾ ' + pc(st.pTP) + ' ਹੈ, ਸਟਾਪ (' + f(r.sl) + ') ਲੱਗਣ ਦੀ ' + pc(st.pSL) + '। ਜਿੱਤ ਦੀ ਸੰਭਾਵਨਾ ' + pc(st.pWin) + ' ਹੈ ਜਦਕਿ ਬਰਾਬਰੀ ਲਈ ' + pc(r.be) + ' ਚਾਹੀਦੀ ਹੈ, ' + trendTxt[0] + ' ਅਤੇ ਮੋਮੈਂਟਮ ਸਾਥ ਦੇ ਰਿਹਾ ਹੈ।'
    : tr(r.side) + ': the chance of reaching the target (' + f(r.tp) + ') is ' + pc(st.pTP) + ' vs ' + pc(st.pSL) + ' of hitting the stop (' + f(r.sl) + '). Win probability ' + pc(st.pWin) + ' against ' + pc(r.be) + ' needed to break even; ' + trendTxt[1] + ' and momentum agrees.';
}

async function getJSON(url, ms) {
  const ac = new AbortController(), id = setTimeout(() => ac.abort(), ms || 9000);
  try { const r = await fetch(url, { signal: ac.signal }); if (!r.ok) throw new Error(r.status); return await r.json(); }
  finally { clearTimeout(id); }
}
const mapBin = a => a.map(k => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4] }));
async function loadCandles(sym, tf) {
  const q = 'symbol=' + sym + '&interval=' + tf + '&limit=1500';
  const src = [
    ['Binance Futures', () => getJSON('https://fapi.binance.com/fapi/v1/klines?' + q).then(mapBin)],
    ['Binance Spot (data-api)', () => getJSON('https://data-api.binance.vision/api/v3/klines?' + q).then(mapBin)],
    ['Binance Spot (api)', () => getJSON('https://api.binance.com/api/v3/klines?' + q).then(mapBin)],
    ['Kraken Spot', async () => {
      const p = KRAKEN[sym]; if (!p) throw new Error('no kraken pair');
      const j = await getJSON('https://api.kraken.com/0/public/OHLC?pair=' + p + '&interval=' + TF[tf].kr);
      const k = Object.keys(j.result).find(x => x !== 'last');
      return j.result[k].map(x => ({ t: x[0] * 1000, o: +x[1], h: +x[2], l: +x[3], c: +x[4] }));
    }]
  ];
  for (const [name, fn] of src) {
    try { const cs = await fn(); if (cs && cs.length > 400) return { name: name, cs: cs }; } catch (e) { /* try next */ }
  }
  throw new Error('no data');
}
async function loadExtras(sym) {
  const out = {};
  try { out.price = +(await getJSON('https://fapi.binance.com/fapi/v1/ticker/price?symbol=' + sym, 6000)).price; } catch (e) { /* ignore */ }
  try { const p = await getJSON('https://fapi.binance.com/fapi/v1/premiumIndex?symbol=' + sym, 6000); out.mark = +p.markPrice; out.funding = +p.lastFundingRate; out.nextFunding = +p.nextFundingTime; } catch (e) { /* ignore */ }
  return out;
}
const pct = (v, d) => (v * 100).toFixed(d == null ? 1 : d) + '%';

function renderSignal(r, meta) {
  const f = M.fmtPrice, el = $('sigCard');
  el.className = 'card sig ' + (r.side === 'LONG' ? 'long' : r.side === 'SHORT' ? 'short' : 'none');
  $('sigName').textContent = tr(r.side);
  $('sigExplain').textContent = explain(r);
  const rows = [
    [tr('entry'), f(r.price)], [tr('sl'), f(r.sl) + ' (' + pct(r.dSL / r.price, 2) + ')'], [tr('tp'), f(r.tp) + ' (' + pct(r.dTP / r.price, 2) + ', ' + r.R + 'R)'],
    [tr('pwin'), pct(r.stat.pWin)], [tr('be'), pct(r.be)], [tr('expr'), r.stat.expR.toFixed(2) + ' R'], [tr('conf'), tr(r.conf)]
  ];
  $('sigRows').innerHTML = rows.map(x => '<div class="kv"><span>' + x[0] + '</span><b>' + x[1] + '</b></div>').join('');
  $('sigRows').style.opacity = r.side === 'NONE' ? 0.55 : 1;
  const fund = meta.funding != null && isFinite(meta.funding) ? (meta.funding * 100).toFixed(4) + '%' : '—';
  $('meta').innerHTML = [[tr('price'), f(r.price)], [tr('mark'), meta.mark ? f(meta.mark) : '—'], [tr('funding'), fund], [tr('source'), meta.source], [tr('updated'), new Date().toLocaleTimeString()]]
    .map(x => '<div class="kv"><span>' + x[0] + '</span><b>' + x[1] + '</b></div>').join('');
  $('tailRows').innerHTML = r.probs.map(p => '<tr><td>' + f(p.d) + ' (' + p.pct.toFixed(2) + '%)</td><td>' + pct(p.up, 2) + '</td><td>' + pct(p.dn, 2) + '</td></tr>').join('');
  $('fitInfo').textContent = 'up: u=' + pct(r.up.u, 2) + ' ξ=' + r.up.xi.toFixed(2) + ' β=' + r.up.beta.toFixed(4) + ' n=' + r.up.nExc + ' | down: u=' + pct(r.dn.u, 2) + ' ξ=' + r.dn.xi.toFixed(2) + ' β=' + r.dn.beta.toFixed(4) + ' n=' + r.dn.nExc + ' | samples=' + r.nSamples + ' | ' + r.trend;
}
function renderSizing() {
  const r = cur && cur.res; const box = $('sizeOut'); if (!r || !r.ok) { box.textContent = ''; return; }
  const rate = S.cur === 'INR' ? Math.max(1, +S.inr || 90) : 1, bankU = (+S.bankroll || 0) / rate;
  const side = S.side === 'auto' ? (r.side !== 'NONE' ? r.side : null) : S.side.toUpperCase();
  if (!side) { box.innerHTML = '<p class="warn">' + tr('noPlan') + '</p>'; return; }
  const d = side === 'LONG' ? 1 : -1, entry = r.price, stop = entry - d * r.dSL;
  const z = M.sizing({ bankroll: bankU, riskPct: +S.risk || 1, lev: +S.lev || 1, entry: entry, stop: stop, side: side });
  if (!z) { box.textContent = ''; return; }
  const money = u => S.cur === 'INR' ? '₹' + (u * rate).toFixed(0) + ' (' + u.toFixed(2) + ' USDT)' : u.toFixed(2) + ' USDT';
  const base = (cur.sym || '').replace('USDT', '');
  const rows = [[tr('side'), tr(side)], [tr('entry'), M.fmtPrice(entry)], [tr('sl'), M.fmtPrice(stop)], [tr('qty'), z.qty.toPrecision(4) + ' ' + base], [tr('notional'), money(z.notional)],
    [tr('marginNeed'), money(z.margin)], [tr('riskAmt'), money(z.riskAmt) + ' (' + z.riskPct + '%)'], [tr('liq'), M.fmtPrice(z.liq)], [tr('fees'), money(z.feeEst)]];
  box.innerHTML = rows.map(x => '<div class="kv"><span>' + x[0] + '</span><b>' + x[1] + '</b></div>').join('') +
    (z.liqBeforeStop ? '<p class="warn">' + tr('wLiq') + '</p>' : '') + (z.marginTooBig ? '<p class="warn">' + tr('wMargin') + '</p>' : '') + (z.capped ? '<p class="note">' + tr('wCap') + '</p>' : '');
}
function renderBT(b) {
  const box = $('btOut');
  if (!b || !b.trades) { box.innerHTML = '<p class="note">' + tr('btNone') + '</p>'; return; }
  const rows = [[tr('btTrades'), b.trades + ' / ' + b.candles + ' candles'], [tr('btWin'), pct(b.winRate)], [tr('btAvg'), b.avgR.toFixed(3)], [tr('btTot'), b.totalR.toFixed(2)],
    [tr('btDD'), b.maxDD.toFixed(2)], [tr('btPF'), isFinite(b.profitFactor) ? b.profitFactor.toFixed(2) : '∞'], [tr('btSplit'), b.tp + ' / ' + b.sl + ' / ' + b.timeout]];
  box.innerHTML = rows.map(x => '<div class="kv"><span>' + x[0] + '</span><b>' + x[1] + '</b></div>').join('');
}
function maybeNotify(r, sym, tf) {
  const k = sym + tf, prev = lastSig[k]; lastSig[k] = r.side;
  if (!S.notify || r.side === 'NONE' || prev === r.side || prev === undefined) return;
  try { if (Notification.permission === 'granted') new Notification(sym + ' ' + tf + ': ' + T[lang][r.side], { body: 'Entry ' + M.fmtPrice(r.price) + ' SL ' + M.fmtPrice(r.sl) + ' TP ' + M.fmtPrice(r.tp) }); } catch (e) { /* ignore */ }
}
function opts() { return { R: +S.R, margin: (+S.margin || 5) / 100 }; }

async function refresh() {
  if (busy) return; busy = true; countdown = 60;
  const sym = S.symbol.toUpperCase().trim(), tf = S.tf; $('status').textContent = tr('loading'); $('status').style.display = 'block';
  try {
    const [d, ex] = await Promise.all([loadCandles(sym, tf), loadExtras(sym)]);
    const cs = d.cs.slice(0, -1), live = ex.price || d.cs[d.cs.length - 1].c; // drop the unfinished candle
    const P = M.prep(cs, TF[tf].H), t = P.n - 1;
    const res = M.analyzeAt(P, t, Object.assign(opts(), { price: live }));
    cur = { P: P, res: res, sym: sym, tf: tf, meta: { mark: ex.mark, funding: ex.funding, source: d.name + (ex.price ? '' : ' (price from last candle)') } };
    if (!res.ok) throw new Error('few');
    $('status').style.display = 'none';
    renderSignal(res, cur.meta); renderSizing(); maybeNotify(res, sym, tf);
    $('btOut').textContent = tr('btRun');
    setTimeout(() => { try { renderBT(M.backtest(P, opts())); } catch (e) { $('btOut').textContent = String(e); } }, 30);
  } catch (e) { $('status').textContent = tr('err'); $('status').style.display = 'block'; }
  busy = false;
}
function init() {
  const cfg = [['symbol', 'symbol'], ['tf', 'tf'], ['R', 'R'], ['margin', 'margin'], ['bankroll', 'bankroll'], ['cur', 'cur'], ['inr', 'inr'], ['risk', 'risk'], ['lev', 'lev'], ['side', 'side']];
  for (const [id, key] of cfg) {
    const e = $(id); e.value = S[key];
    e.addEventListener('change', () => {
      S[key] = e.value; if (key === 'risk' && +S.risk > 2) { S.risk = 2; e.value = 2; } save();
      if (['symbol', 'tf', 'R', 'margin'].includes(key)) refresh(); else renderSizing();
    });
  }
  ['bankroll', 'inr', 'risk', 'lev'].forEach(id => $(id).addEventListener('input', () => { S[id] = $(id).value; if (id === 'risk' && +S.risk > 2) S.risk = 2; save(); renderSizing(); }));
  $('refreshBtn').onclick = refresh;
  $('langBtn').onclick = () => { lang = lang === 'pa' ? 'en' : 'pa'; localStorage.setItem('sig_lang', lang); applyLang(); if (cur && cur.res && cur.res.ok) { renderSignal(cur.res, cur.meta); renderSizing(); } };
  const nb = $('notifyBtn'); const paintN = () => nb.classList.toggle('on', !!S.notify);
  nb.onclick = async () => {
    if (S.notify) { S.notify = false; } else if ('Notification' in window) { const p = await Notification.requestPermission(); S.notify = p === 'granted'; }
    save(); paintN();
  };
  paintN(); applyLang(); refresh();
  setInterval(() => { countdown--; if (countdown <= 0) refresh(); $('cd').textContent = tr('next') + ': ' + Math.max(0, countdown) + tr('sec'); }, 1000);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : globalThis);
