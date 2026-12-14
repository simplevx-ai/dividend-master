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
// keepSpikes=false 이면 한 분기만 앞뒤 분기의 1.25배 넘게 튀는 값(다음 분기에 다시 내려감)은 SEC 입력 오류로 보고 뺀다
// (회사 IR 기록과 대조해 맞은 자료는 keepSpikes=true 로 그대로 둠)
function secClean(divs, today, keepSpikes) {
  const days = (a, b) => (new Date(b) - new Date(a)) / 864e5;
  let d = (divs || []).filter((x) => x[1] > 0);
  if (!d.length) return { divs: [], warn: [], drop: '배당 자료 없음' };
  const warn0 = [];
  if (!keepSpikes) {
    const src = d;
    d = src.filter((x, i) => {
      const a = src[i - 1], b = src[i + 1]; if (!a || !b) return true;
      const hi = Math.max(a[1], b[1]);
      if (x[1] > 1.25 * hi) { warn0.push(`${x[0]} 분기 값(${x[1]})이 앞뒤 분기와 크게 달라 SEC 입력 오류로 보고 뺌`); return false; }
      return true;
    });
  }
  let s = 0; for (let i = 1; i < d.length; i++) if (days(d[i - 1][0], d[i][0]) > 120) s = i;
  const run = d.slice(s), warn = warn0;
  if (s > 0) warn.push(`${d[s - 1][0]} 뒤에 SEC 자료가 끊겨 ${run[0][0]}부터만 씀`);
  if (days(run[run.length - 1][0], today) > 400) return { divs: [], warn, drop: `마지막 자료가 ${run[run.length - 1][0]}로 오래됨` };
  if (run.length < 8) return { divs: [], warn, drop: `이어진 자료가 ${run.length}분기뿐` };
  return { divs: run, warn, drop: null };
}

// SEC companyfacts 한 회사(여러 CIK 가능)의 주당 배당 항목들에서 분기 배당 고르기.
// facts: [{ name, units }] (units = USD/shares 값 목록). 가장 최근까지 이어지는 항목을 바탕으로 쓰고,
// 다른 항목은 겹치는 분기가 4개 넘게 90% 이상 같을 때만(또는 irCheck가 있으면 겹침 없이도) 빈 분기를 채운다.
const DIV_BAD = /Payable|Receivable|Preferred|Accrued|Unpaid|Reinvest|Noncontrolling|LimitedPartner|Subsidiar|Investee|EquityMethod|Option|Warrant|Conversion|Liquidat|Tax|Withh/i;
function secPick(facts, allowNoOverlap, today) {
  const pri = (n) => (/CommonStockDividendsPerShareDeclared$/.test(n) ? 0 : /CommonStockDividendsPerShareCashPaid$/.test(n) ? 1 : 2);
  const cands = (facts || []).filter((f) => /Dividend|Distribution/i.test(f.name) && !DIV_BAD.test(f.name))
    .map((f) => ({ name: f.name, q: new Map(secQuarters(f.units)) })).filter((c) => c.q.size);
  if (!cands.length) return { divs: [], used: [] };
  // 바탕 항목: 정리(secClean) 뒤에도 남는 항목 가운데 가장 최근까지 이어진 것 → 같으면 선언·지급 순, 긴 것
  const t = today || new Date().toISOString().slice(0, 10);
  const good = cands.map((c) => ({ c, k: secClean([...c.q.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)), t) })).filter((x) => !x.k.drop);
  if (!good.length) return { divs: [], used: [] };
  const lastOf = (x) => x.k.divs[x.k.divs.length - 1][0];
  good.sort((a, b) => (lastOf(a) !== lastOf(b) ? (lastOf(a) < lastOf(b) ? 1 : -1) : pri(a.c.name) - pri(b.c.name) || b.k.divs.length - a.k.divs.length));
  const base = good[0].c;
  const q = new Map(base.q), used = [base.name];
  const same = (a, b) => Math.abs(a - b) <= Math.max(0.0006, 0.003 * Math.max(a, b));
  for (const c of cands.filter((x) => x !== base).sort((a, b) => pri(a.name) - pri(b.name) || b.q.size - a.q.size)) {
    const ov = [...c.q.keys()].filter((k) => q.has(k)), ok = ov.filter((k) => same(q.get(k), c.q.get(k))).length;
    if (!((ov.length >= 4 && ok / ov.length >= 0.9) || (allowNoOverlap && ov.length === 0))) continue;
    let n = 0; for (const [k, v] of c.q) if (!q.has(k)) { q.set(k, v); n++; }
    if (n) used.push(c.name);
  }
  return { divs: [...q.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)), used };
}

// 회사 IR 기록과 대조: SEC 분기(끝날 e) 값이 그 석 달 동안의 IR 배당 합(지급일·배당락일·발표일 가운데 하나 기준)과 맞는지.
// IR 기록이 있는 기간만 쓰고, 맞지 않는 분기가 있으면 그 뒤부터만 쓴다. IR 기록보다 새 분기는 그대로 두고 알림.
function irVerify(divs, ir) {
  const ix = (k) => ir.cols.indexOf(k);
  const iEx = ix('exDate'), iPay = ix('payDate'), iAnn = ix('announced') >= 0 ? ix('announced') : ix('declared'), iAmt = ix('amount');
  const rows = ir.rows.map((r) => ({ ex: iEx >= 0 ? r[iEx] : null, pay: iPay >= 0 ? r[iPay] : null, ann: iAnn >= 0 ? r[iAnn] : null, amt: r[iAmt] }));
  const dates = rows.flatMap((r) => [r.ex, r.pay, r.ann]).filter(Boolean).sort();
  const first = dates[0], last = dates[dates.length - 1];
  const back3 = (e) => { const d = new Date(e + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 3); return d.toISOString().slice(0, 10); };
  const same = (a, b) => Math.abs(a - b) <= Math.max(0.0006, 0.003 * Math.max(a, b));
  const res = [];
  for (const [e, v] of divs) {
    const s = back3(e);
    if (s < first) { res.push([e, v, 'before']); continue; }
    if (e > last) { res.push([e, v, 'after']); continue; }
    const sums = ['pay', 'ex', 'ann'].map((k) => rows.filter((r) => r[k] && r[k] > s && r[k] <= e).reduce((t, r) => t + r.amt, 0));
    res.push([e, v, sums.some((t) => t > 0 && same(t, v)) ? 'ok' : 'bad', sums]);
  }
  let cut = 0; res.forEach((r, i) => { if (r[2] === 'bad' || r[2] === 'before') cut = i + 1; });
  const keep = res.slice(cut).filter((r) => r[2] === 'ok' || r[2] === 'after');
  const bad = res.filter((r) => r[2] === 'bad').map((r) => r[0]);
  return { divs: keep.map((r) => [r[0], r[1]]), checked: keep.filter((r) => r[2] === 'ok').length, after: keep.filter((r) => r[2] === 'after').length, bad, lastBad: bad[bad.length - 1] || null };
}

// 회사 IR 기록에서 기준일까지 1년 동안 지급(없으면 배당락) 횟수 → 1·2·4·12 가운데 가까운 값
function irPayFreq(ir, asOf) {
  const k = ir.cols.indexOf('payDate') >= 0 ? ir.cols.indexOf('payDate') : ir.cols.indexOf('exDate');
  const e = new Date(asOf), s = new Date(e); s.setFullYear(s.getFullYear() - 1);
  const n = ir.rows.filter((r) => new Date(r[k]) > s && new Date(r[k]) <= e).length;
  return n ? [1, 2, 4, 12].reduce((b, f) => (Math.abs(f - n) < Math.abs(b - n) ? f : b), 1) : null;
}

// 회사 IR 기록에서 지급 달(마지막 지급일 앞 1년)과 마지막 지급일 → 다음 지급 달 추정에 씀
function irPayInfo(ir) {
  const k = ir.cols.indexOf('payDate'); if (k < 0) return null;
  const ds = ir.rows.map((r) => r[k]).filter(Boolean).sort(); if (!ds.length) return null;
  const last = ds[ds.length - 1], cut = new Date(last); cut.setFullYear(cut.getFullYear() - 1);
  const months = [...new Set(ds.filter((d) => new Date(d) > cut).map((d) => +d.slice(5, 7)))].sort((a, b) => a - b);
  return { months, last, recent: ds.slice(-3), approx: !!ir.note, read: ir.read };
}

module.exports = { dnum, alotRow, quartersFromCumulative, secQuarters, secClean, secPick, irVerify, irPayFreq, irPayInfo };
