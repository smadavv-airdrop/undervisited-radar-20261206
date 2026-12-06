// make.fun — under-visited radar: rank games most likely to break out.
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const MODEL = JSON.parse(readFileSync(join(HERE, "model.json"), "utf8"));
const IN = process.argv[2] || "/input";
const OUT = process.argv[3] || "/output";
const BREAKOUT = MODEL.rules.breakout_visits;
const ELIGIBLE = MODEL.rules.eligible_below;
const MAXP = MODEL.rules.max_picks;
const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;

function median(a) {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function slope(xs, ys) {
  const n = xs.length;
  if (n < 3) return 0;
  const mx = mean(xs), my = mean(ys);
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  return den > 1e-12 ? num / den : 0;
}

function stats(g) {
  const d = (g.daily_visits || []).map((x) => Math.max(0, Number(x) || 0));
  const n = d.length, v = Number(g.visits) || 0;
  const last3 = d.slice(Math.max(0, n - 3));
  const prev3 = n >= 6 ? d.slice(n - 6, n - 3) : last3;
  const last7 = d.slice(Math.max(0, n - 7)), first7 = d.slice(0, 7);
  const r3 = mean(last3), p3 = mean(prev3), r7 = mean(last7), f7 = mean(first7);
  const g3 = Math.log((r3 + 1) / (p3 + 1));
  const g7 = Math.log((r7 + 1) / (f7 + 1));
  const g1 = n >= 2 ? Math.log((d[n - 1] + 1) / (d[n - 2] + 1)) : 0;
  const logs = d.map((x) => Math.log(x + 1));
  const slope14 = slope([...Array(n).keys()], logs);
  let accel = 0;
  if (n >= 9) accel = g3 - Math.log((p3 + 1) / (mean(d.slice(n - 9, n - 6)) + 1));
  const mx = n ? Math.max(...d) : 0, med = median(d);
  const lv = mean(logs);
  return {
    g3, g7, g1, slope14, accel,
    spike: Math.log(1 + (n ? mx / (med + 1) : 1)),
    peak_pos: n ? (n - 1 - d.indexOf(mx)) / n : 1,
    fav_ratio: (Number(g.favorites) || 0) / Math.max(1, v),
    session: Number(g.avg_session_min) || 0,
    log_days: Math.log((Number(g.days_since_release) || 0) + 1),
    need: Math.log(Math.max(1, (BREAKOUT - v) / 30) / (r3 + 1)),
    vol: n ? Math.sqrt(mean(logs.map((x) => (x - lv) ** 2))) : 0,
    log_level: Math.log(r3 + 1),
    young_ratio: Math.log((v + 1) / (d.reduce((x, y) => x + y, 0) + 1)),
  };
}

function pctRank(col) {
  const idx = col.map((v, i) => i).sort((a, b) => col[a] - col[b] || a - b);
  const out = new Array(col.length), den = Math.max(1, col.length - 1);
  idx.forEach((i, pos) => { out[i] = pos / den; });
  return out;
}

function score(snap) {
  const games = (snap.games || []).map((g) => ({ g, s: stats(g) }));
  const plat = median(games.filter((x) => (x.g.daily_visits || []).length >= 6).map((x) => x.s.g3));
  const slopes = games.filter((x) => (x.g.daily_visits || []).length >= 7).map((x) => x.s.slope14);
  const medSlope = median(slopes);
  const fracUp = slopes.length ? slopes.filter((x) => x > 0).length / slopes.length : 0;
  const W = MODEL.week;
  const kind = medSlope < W.none_med_slope_below ? "none" : fracUp < W.quiet_frac_up_below ? "quiet" : fracUp < W.normal_frac_up_below ? "normal" : "viral";
  const k = Math.min(MAXP, W.picks[kind]);
  if (k === 0) return [];
  const el = games.filter((x) => (Number(x.g.visits) || 0) < ELIGIBLE);
  if (!el.length) return [];
  const base = el.map(({ s }) => MODEL.features.map((f) => f === "rel_g3" ? s.g3 - plat : s[f]));
  const ranks = MODEL.ranked.map((name) => pctRank(base.map((row) => row[MODEL.features.indexOf(name)])));
  const rows = base.map((row, i) => {
    const v = [...row];
    for (const name of MODEL.squared) v.push(row[MODEL.features.indexOf(name)] ** 2);
    for (const r of ranks) v.push(r[i]);
    return v;
  });
  const scored = rows.map((row, i) => {
    let z = MODEL.intercept;
    for (let j = 0; j < row.length; j++) z += row[j] * MODEL.coef[j];
    return { id: el[i].g.id, p: 1 / (1 + Math.exp(-z)) };
  });
  scored.sort((a, b) => b.p - a.p || (a.id < b.id ? -1 : 1));
  return scored.slice(0, k).map((x) => x.id);
}

if (!existsSync(IN)) { console.error(`no input directory at ${IN}`); process.exit(1); }
mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(IN).filter((f) => f.endsWith(".in"))) {
  const ranked = score(JSON.parse(readFileSync(join(IN, f), "utf8")));
  writeFileSync(join(OUT, `${f.replace(/\.in$/, "")}.out`), JSON.stringify({ ranked }));
}
