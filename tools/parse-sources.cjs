// 출처 자료(DART·SEC)를 앱 자료 모양으로 바꾸는 순수 함수 — build-data.mjs 와 시험이 같이 쓴다.
'use strict';

const dnum = (s) => { if (s == null) return null; const t = String(s).replace(/,/g, '').trim(); if (!t || t === '-') return null; const v = Number(t); return isFinite(v) ? v : null; };
const QEND = ['03-31', '06-30', '09-30', '12-31'];
const QNAME = ['1분기', '반기', '3분기', '사업'];

/** DART alotMatter 보고서 한 장에서 당기(누적) 배당 항목 꺼내기. kind = '보통주' | '우선주'
 *  주식 종류 칸이 '-'인 회사(보통주만 있는 회사)는 같은 이름의 첫 줄을 보통주로 본다. */
function alotRow(list, kind) {
  const blank = (k) => k == null || k === '' || k === '-';
  const find = (se, knd) => {
    const rows = (list || []).filter((x) => String(x.se).replace(/\s/g, '') === se);
    if (!knd) return rows[0];
    return rows.find((x) => x.stock_knd === knd) || (knd === '보통주' ? rows.find((x) => blank(x.stock_knd)) : undefined);
  };
  const g = (se, knd) => { const x = find(se, knd); return x ? dnum(x.thstrm) : null; };
  const stlm = (list || []).find((x) => x.stlm_dt);
  return {
    dps: g('주당현금배당금(원)', kind), yieldPct: g('현금배당수익률(%)', kind), payoutPct: g('(연결)현금배당성향(%)'),
    eps: g('(연결)주당순이익(원)'), totalDivM: g('현금배당금총액(백만원)'), par: g('주당액면가액(원)'), periodEnd: stlm ? stlm.stlm_dt : null,
  };
}

/** 한 해의 [1분기, 반기, 3분기, 사업] 보고서 누적 주당배당금 → 분기 배당 [[기간 끝, 금액]] 과
 *  기준 주가 점 [['YYYY-MM', 누적 배당 ÷ 시가배당률]].
 *  - 액면분할: 그때 액면가 ÷ 지금 액면가(latestPar)로 나눠 지금 주식 기준으로 맞춤
 *  - 앞뒤가 안 맞는 값(이미 받은 뒤 0으로 나옴, 뒤 보고서보다 큰 누적값 = 지난해 값을 잘못 적은 것)은 빼고 다음 보고서가 몫을 가져감
 *  - 빠진 보고서가 있으면 거기서 멈춤 */
function quartersFromCumulative(year, reps, latestPar) {
  const divs = [], prices = [], warn = [];
  let n = Math.min(4, reps.length);
  while (n > 0 && !reps[n - 1]) n--; // 뒤쪽 아직 안 나온 보고서
  // 액면가 칸이 비면 같은 해 다른 보고서의 액면가를 씀
  const parOf = (i) => { for (const k of [i, i - 1, i + 1, i - 2, i + 2, i - 3, i + 3]) if (reps[k] && reps[k].par > 0) return reps[k].par; return null; };
  const f = reps.slice(0, n).map((r, i) => { const p = parOf(i); return p > 0 && latestPar > 0 ? p / latestPar : 1; });
  const v = reps.slice(0, n).map((r, i) => (!r || r.dps == null ? (r ? 0 : null) : r.dps / f[i]));
  let seen = false;
  for (let i = 0; i < n; i++) {
    if (v[i] > 0) seen = true;
    else if (seen && reps[i]) { v[i] = null; warn.push(`${year} ${QNAME[i]}보고서 배당 칸이 비어 뺌`); }
  }
  let max = Infinity;
  for (let i = n - 1; i >= 0; i--) {
    if (v[i] == null) continue;
    if (v[i] > max * 1.001) { warn.push(`${year} ${QNAME[i]}보고서 누적 배당(${Math.round(v[i])})이 뒤 보고서보다 커서 뺌`); v[i] = null; } else max = v[i];
  }
  let prev = 0;
  for (let i = 0; i < n; i++) {
    if (v[i] == null) continue;
    if (!reps[i]) continue;
    const date = reps[i].periodEnd || `${year}-${QEND[i]}`;
    const amt = Math.round((v[i] - prev) * 100) / 100;
    if (amt > 0) divs.push([date, amt]);
    if (v[i] > 0 && reps[i].yieldPct > 0) prices.push([date.slice(0, 7), Math.round(v[i] / (reps[i].yieldPct / 100))]);
    prev = v[i];
  }
  return { divs, prices, warn, factor: f[n - 1] || 1 };
}

/** SEC XBRL 주당배당(USD/shares) 항목 → 분기 배당 [[기간 끝, 금액]].
 *  같은 기간은 가장 늦게 낸 값, 4분기는 1년 값에서 그 안의 1~3분기를 뺀 값. */
function secQuarters(units) {
  const days = (a, b) => (new Date(b) - new Date(a)) / 864e5;
  const latest = new Map();
  for (const x of units || []) {
    if (!x.start || !x.end || !(x.val >= 0)) continue;
    const k = x.start + '|' + x.end, o = latest.get(k);
    if (!o || String(x.filed) > String(o.filed)) latest.set(k, x);
  }
  const all = [...latest.values()];
  const q = new Map();
  for (const x of all) { const d = days(x.start, x.end); if (d >= 80 && d <= 100) q.set(x.end, x.val); }
  // 누적(6·9·12개월) 값만 있는 분기: 같은 시작일의 바로 앞 누적값을 뺀다
  const byStart = new Map();
  for (const x of all) { if (!byStart.has(x.start)) byStart.set(x.start, []); byStart.get(x.start).push(x); }
  for (const g of byStart.values()) {
    g.sort((a, b) => (a.end < b.end ? -1 : 1));
    for (let i = 1; i < g.length; i++) {
      const a = g[i - 1], b = g[i], gap = days(a.end, b.end);
      if (gap < 80 || gap > 100 || q.has(b.end) || days(b.start, b.end) > 380) continue;
      const v = b.val - a.val; if (v >= 0) q.set(b.end, Math.round(v * 1e4) / 1e4);
    }
  }
  for (const y of all) {
    const d = days(y.start, y.end); if (d < 340 || d > 380 || q.has(y.end)) continue;
    const inside = [...q.entries()].filter(([e]) => e > y.start && e < y.end);
    if (inside.length === 3) { const v = y.val - inside.reduce((s, [, a]) => s + a, 0); if (v >= 0) q.set(y.end, Math.round(v * 1e4) / 1e4); }
  }
  return [...q.entries()].filter(([, v]) => v > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

// 미국 분기 배당 정리: 빈 구간(120일 넘게 끊김) 뒤의 이어진 부분만 쓰고,
// 마지막 자료가 오래됐거나(400일) 8분기보다 짧으면 쓰지 않는다(지어내지 않음).
function secClean(divs, today) {
  const days = (a, b) => (new Date(b) - new Date(a)) / 864e5;
  const d = (divs || []).filter((x) => x[1] > 0);
  if (!d.length) return { divs: [], warn: [], drop: '배당 자료 없음' };
  let s = 0; for (let i = 1; i < d.length; i++) if (days(d[i - 1][0], d[i][0]) > 120) s = i;
  const run = d.slice(s), warn = [];
  if (s > 0) warn.push(`${d[s - 1][0]} 뒤에 SEC 자료가 끊겨 ${run[0][0]}부터만 씀`);
  if (days(run[run.length - 1][0], today) > 400) return { divs: [], warn, drop: `마지막 자료가 ${run[run.length - 1][0]}로 오래됨` };
  if (run.length < 8) return { divs: [], warn, drop: `이어진 자료가 ${run.length}분기뿐` };
  return { divs: run, warn, drop: null };
}

module.exports = { dnum, alotRow, quartersFromCumulative, secQuarters, secClean };
