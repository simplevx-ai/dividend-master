// 배당률 순위 자료(data/rank.json) 만들기 — 평일 자동 실행(GitHub Actions)과 내 PC에서 같이 쓴다.
// - 순위: 네이버 증권 배당 목록(국내 코스피·코스닥 / 미국 나스닥 / 국내·미국 ETF). 실시간이 아니라 만든 시각 기준.
// - 거르기(공부용 기준, 화면에도 적음): 보통주만, 너무 작은 종목 빼기, 특별배당으로 튄 종목 빼기(따로 목록), 리츠 표시.
// - "높은 이유"는 js/rank-rules.js reasons() 규칙으로만(자료로 판단 못 하면 비움).
// - 교차 확인: 국내 상위 종목은 OpenDART 사업보고서 주당배당(DART_API_KEY 있을 때만, 없으면 전에 확인한 값 유지),
//   배당 주기·미국 지난 1년 배당 합계는 야후 배당 기록으로 확인.
// 숫자를 지어내지 않는다: 못 받은 칸은 null(앱에서 "자료 없음").
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const P = createRequire(import.meta.url)('./parse-sources.cjs');
const R = createRequire(import.meta.url)('../js/rank-rules.js');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'data', 'rank.json');
const UA = 'dividend-master (+https://github.com/simplevx-ai/dividend-master)';
const KEEP = 140; // 시장마다 저장할 후보 수(앱에서 리츠·튄 배당을 켜고 끌 때 20개를 채우려고 넉넉히)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, as = 'json') {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (r.ok) return as === 'json' ? await r.json() : Buffer.from(await r.arrayBuffer());
      if (r.status === 404) return null;
    } catch (e) { /* 다시 시도 */ }
    await sleep(1500 * (i + 1));
  }
  return null;
}
const num = (s) => { if (s == null) return null; const v = Number(String(s).replace(/,/g, '')); return isFinite(v) ? v : null; };
let old = null;
try { old = JSON.parse(readFileSync(OUT, 'utf8')); } catch (e) { /* 처음 */ }
const oldRow = (mk, c) => (old && old[mk] ? old[mk].find((x) => x.c === c) : null);

// ---------- 국내: 배당 목록 + 시가총액·거래대금 ----------
async function pages(make, key) {
  const all = [];
  for (let p = 1; p <= 40; p++) {
    const j = await get(make(p));
    if (!j || !Array.isArray(j[key])) { if (p === 1) return null; break; }
    all.push(...j[key]);
    if (j[key].length < 100 || (j.totalCount && all.length >= j.totalCount)) break;
    await sleep(200);
  }
  return all;
}
async function buildKR() {
  const divs = await pages((p) => `https://m.stock.naver.com/api/stocks/dividend?page=${p}&pageSize=100`, 'dividends');
  if (!divs) return null;
  const size = {};
  for (const mk of ['KOSPI', 'KOSDAQ']) {
    const L = await pages((p) => `https://m.stock.naver.com/api/stocks/marketValue/${mk}?page=${p}&pageSize=100`, 'stocks');
    if (!L) return null;
    for (const s of L) size[s.itemCode] = { mcap: num(s.marketValueRaw), tv: num(s.accumulatedTradingValueRaw), end: s.stockEndType };
  }
  const out = { KOSPI: [], KOSDAQ: [] }, drop = { KOSPI: {}, KOSDAQ: {} };
  for (const s of divs) {
    const mk = s.sosok === '0' ? 'KOSPI' : s.sosok === '1' ? 'KOSDAQ' : null;
    if (!mk) continue;
    const z = size[s.itemCode] || {};
    const row = {
      c: s.itemCode, n: s.stockName, px: num(s.closePrice), dps: num(s.dividend), y: num(s.dividendRate),
      past: [num(s.dividend1), num(s.dividend2), num(s.dividend3)], base: s.dividendDate || null,
      mcap: z.mcap, tv: z.tv, end: s.stockEndType === 'stock' && (!z.end || z.end === 'stock') ? 'stock' : s.stockEndType,
    };
    const why = R.krDrop(row);
    if (why) { drop[mk][why] = (drop[mk][why] || 0) + 1; continue; }
    row.reit = R.isReitKR(row.n);
    row.spike = R.spike(row.dps, row.past);
    delete row.end;
    out[mk].push(row);
  }
  for (const mk of ['KOSPI', 'KOSDAQ']) out[mk] = out[mk].sort((a, b) => b.y - a.y).slice(0, KEEP);
  return { out, drop };
}

// ---------- 미국: 나스닥 배당 목록 ----------
async function buildNQ() {
  const L = await pages((p) => `https://api.stock.naver.com/stock/exchange/NASDAQ/dividend?page=${p}&pageSize=100`, 'stocks');
  if (!L) return null;
  const out = [], drop = {};
  for (const s of L) {
    const ind = (s.industryCodeType || {}).industryGroupKor || null;
    const row = {
      c: s.symbolCode, n: s.stockName, ne: (s.stockNameEng || '').replace(/\s+/g, ' ').trim(), px: num(s.closePriceRaw || s.closePrice),
      dps: num(s.dividendRaw || s.dividend), y: num(s.dividendYield), pay: s.dividendPayAt ? s.dividendPayAt.slice(0, 10) : null,
      mcap: num(s.marketValueRaw), ind, end: s.stockEndType,
    };
    const why = R.usDrop(row);
    if (why) { drop[why] = (drop[why] || 0) + 1; continue; }
    row.reit = R.isReitUS(ind);
    delete row.end;
    out.push(row);
  }
  return { out: out.sort((a, b) => b.y - a.y).slice(0, KEEP), drop };
}

// ---------- ETF: 국내(네이버 ETF 목록 + 종목별 최근 1년 분배율), 미국(네이버 미국 ETF 배당 목록) ----------
async function buildKRETF() {
  const j = await get('https://finance.naver.com/api/sise/etfItemList.nhn?etfType=0', 'buf');
  if (!j) return null;
  let L;
  try { L = JSON.parse(new TextDecoder('euc-kr').decode(j)).result.etfItemList; } catch (e) { return null; }
  const big = L.filter((x) => x.marketSum >= 1000); // 억 원
  const out = [], drop = { '순자산 1,000억 원 미만': L.length - big.length };
  for (const x of big) {
    const d = await get(`https://m.stock.naver.com/api/stock/${x.itemcode}/integration`);
    await sleep(120);
    const y = d && d.etfKeyIndicator ? num(d.etfKeyIndicator.dividendYieldTtm) : null;
    if (!(y > 0)) { drop['분배 없음·자료 없음'] = (drop['분배 없음·자료 없음'] || 0) + 1; continue; }
    out.push({ c: x.itemcode, n: x.itemname, px: num(x.nowVal), y, aum: x.marketSum * 1e8, lev: R.isLev(x.itemname), cc: R.isCC(x.itemname) });
  }
  return { out: out.sort((a, b) => b.y - a.y).slice(0, KEEP), drop };
}
async function buildUSETF() {
  const all = [];
  for (let p = 1; p <= 120; p++) {
    const j = await get(`https://api.stock.naver.com/etf/dividend?nation=USA&page=${p}&pageSize=60`);
    if (!j || !Array.isArray(j.etfs)) { if (p === 1) return null; break; }
    all.push(...j.etfs);
    if (j.etfs.length < 60 || (j.totalCount && all.length >= j.totalCount)) break;
    await sleep(150);
  }
  const out = [], drop = {};
  for (const e of all) {
    const aum = num(e.marketValueRaw), ny = num(e.dividendYield);
    if (!(aum >= 1e9)) { drop['운용자산 10억 달러 미만'] = (drop['운용자산 10억 달러 미만'] || 0) + 1; continue; }
    if (!(ny > 0) || !(num(e.closePriceRaw || e.closePrice) > 0)) { drop['분배 없음·자료 없음'] = (drop['분배 없음·자료 없음'] || 0) + 1; continue; }
    const n = e.stockName || e.stockNameEng || e.symbolCode;
    out.push({ c: e.symbolCode, n, px: num(e.closePriceRaw || e.closePrice), ny, ndps: num(e.dividend), pay: e.dividendPayAt ? e.dividendPayAt.slice(0, 10) : null,
      aum, lev: R.isLev(n), cc: R.isCC(n) });
  }
  // 네이버 분배율(최근 분배 × 1년 횟수라 매주 분배는 크게 나옴) 순으로 후보를 넉넉히 고르고, 야후 1년 합으로 다시 셈
  return { out: out.sort((a, b) => b.ny - a.ny).slice(0, KEEP), drop };
}

// ---------- 야후 배당 기록: 1년 횟수(주기)·지난 1년 합계 ----------
async function yahooDivs(sym) {
  const j = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=2y&interval=1mo&events=div`);
  const r = j && j.chart && j.chart.result && j.chart.result[0];
  if (!r) return null;
  const ev = Object.values((r.events || {}).dividends || {}).map((d) => ({ t: d.date * 1000, a: d.amount })).sort((a, b) => a.t - b.t);
  const ts = r.timestamp || [], cl = (((r.indicators || {}).quote || [])[0] || {}).close || [];
  const pts = ts.map((t, i) => ({ t: t * 1000, c: cl[i] })).filter((p) => p.c > 0);
  return { ev, pts, cur: (r.meta || {}).currency || null };
}
async function addYahoo(rows, symOf, mk) {
  const at = new Date().toISOString().slice(0, 10);
  for (const row of rows) {
    let got = null;
    try { got = await yahooDivs(symOf(row)); } catch (e) { /* 아래 */ }
    await sleep(350);
    const now = Date.now(), f = got ? R.yahooFacts(got.ev, now) : null;
    if (got) row.chg = R.chg1y(got.pts, now);
    if (f && f.n12 > 0) { row.freq = f.freq; row.ysum = f.sum12; row.yat = at; row.grow = f.grow; row.yirr = f.irregular; row.yjump = f.jump; continue; }
    const o = oldRow(mk, row.c); // 못 받으면 전에 확인한 값(날짜 같이)
    if (o && o.freq) { row.freq = o.freq; row.ysum = o.ysum ?? null; row.yat = o.yat; row.grow = o.grow ?? null; row.yirr = o.spike === 'irr'; row.yjump = o.spike === 'jump'; if (row.chg == null) row.chg = o.chg ?? null; }
    else { row.freq = null; row.ysum = null; row.yat = null; }
  }
}

// ---------- OpenDART: 국내 상위 종목 사업보고서 주당배당 ----------
const DART_KEY = (process.env.DART_API_KEY || '').trim();
async function dartCorpMap() {
  const zip = await get(`https://opendart.fss.or.kr/api/corpCode.xml?crtfc_key=${encodeURIComponent(DART_KEY)}`, 'buf');
  if (!zip || zip[0] !== 0x50) return null; // PK
  const dir = mkdtempSync(join(tmpdir(), 'dm-corp-'));
  try {
    const f = join(dir, 'c.zip'); writeFileSync(f, zip);
    const xml = execFileSync('unzip', ['-p', f], { maxBuffer: 64 << 20 }).toString('utf8');
    const map = {};
    for (const m of xml.matchAll(/<corp_code>(\d+)<\/corp_code>\s*<corp_name>[^<]*<\/corp_name>\s*(?:<corp_eng_name>[^<]*<\/corp_eng_name>\s*)?<stock_code>\s*(\d{6})\s*<\/stock_code>/g)) map[m[2]] = m[1];
    return map;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
async function dartDps(corp) {
  const y0 = new Date().getFullYear();
  for (const y of [y0, y0 - 1, y0 - 2]) {
    const q = new URLSearchParams({ crtfc_key: DART_KEY, corp_code: corp, bsns_year: String(y), reprt_code: '11011' });
    const r = await get(`https://opendart.fss.or.kr/api/alotMatter.json?${q}`);
    await sleep(150);
    if (r && r.status === '000') { const a = P.alotRow(r.list, '보통주'); if (a && a.dps != null) return { year: y, dps: a.dps }; }
  }
  return null;
}
async function addDart(rows, mk, top) {
  const pick = R.rankRows(rows, { reit: false, spike: false }).slice(0, top);
  let map = null;
  if (DART_KEY) { try { map = await dartCorpMap(); } catch (e) { map = null; } }
  for (const row of pick) {
    let chk = null;
    if (map && map[row.c]) {
      const d = await dartDps(map[row.c]);
      if (d) chk = { src: 'DART', at: new Date().toISOString().slice(0, 10), year: d.year, dps: d.dps, ...R.compare(row.dps, d.dps, 0.1) };
    }
    if (!chk) { const o = oldRow(mk, row.c); if (o && o.chk && o.chk.src === 'DART') chk = o.chk; } // 키가 없으면 전에 확인한 값
    if (chk) row.chk = chk;
  }
  return !!map;
}

// ---------- 실행 ----------
const at = new Date().toISOString();
const kr = await buildKR();
const nq = await buildNQ();
const ke = await buildKRETF();
const ue = await buildUSETF();
if (!kr && !nq && !ke && !ue) { console.log('네이버 배당 목록을 못 받음 — 전에 만든 순위 그대로 둠'); process.exit(0); }
const doc = { builtAt: at, src: '네이버 증권 배당 목록', rules: R.RULES, drop: {} };
if (kr) {
  for (const mk of ['KOSPI', 'KOSDAQ']) {
    await addYahoo(kr.out[mk], (r) => r.c + (mk === 'KOSPI' ? '.KS' : '.KQ'), mk.toLowerCase());
    doc[mk.toLowerCase()] = kr.out[mk];
    doc.drop[mk.toLowerCase()] = kr.drop[mk];
  }
  const dk = await addDart(doc.kospi, 'kospi', 5);
  await addDart(doc.kosdaq, 'kosdaq', 5);
  console.log(`국내: 코스피 ${doc.kospi.length} · 코스닥 ${doc.kosdaq.length} (DART 확인 ${dk ? '새로' : '전에 한 값'})`);
} else if (old) { doc.kospi = old.kospi; doc.kosdaq = old.kosdaq; doc.drop.kospi = old.drop.kospi; doc.drop.kosdaq = old.drop.kosdaq; doc.krOld = old.krOld || old.builtAt; }
if (nq) {
  await addYahoo(nq.out, (r) => r.c, 'nasdaq');
  for (const row of nq.out) row.spike = row.yirr ? 'irr' : row.yjump ? 'jump' : false;
  for (const row of nq.out) if (row.ysum != null) row.chk = { src: '야후', at: row.yat, sum: row.ysum, ...R.compare(row.dps, row.ysum, 0.25) };
  doc.nasdaq = nq.out; doc.drop.nasdaq = nq.drop;
  console.log(`나스닥: ${doc.nasdaq.length}`);
} else if (old) { doc.nasdaq = old.nasdaq; doc.drop.nasdaq = old.drop.nasdaq; doc.usOld = old.usOld || old.builtAt; }
const ETF_SPIKE = (row) => (row.yirr ? 'irr' : row.yjump ? 'jump' : false);
if (ke) {
  await addYahoo(ke.out, (r) => r.c + '.KS', 'kretf');
  for (const row of ke.out) {
    row.spike = ETF_SPIKE(row); row.dps = row.ysum ?? null;
    if (row.ysum != null) row.chk = { src: '야후', at: row.yat, sum: row.ysum, ...R.compare(row.y, row.ysum / row.px * 100, 0.25) };
  }
  doc.kretf = ke.out; doc.drop.kretf = ke.drop;
  console.log(`국내 ETF: ${doc.kretf.length}`);
} else if (old && old.kretf) { doc.kretf = old.kretf; doc.drop.kretf = old.drop.kretf; doc.etfOld = old.etfOld || old.builtAt; }
if (ue) {
  await addYahoo(ue.out, (r) => r.c, 'usetf');
  for (const row of ue.out) {
    row.spike = ETF_SPIKE(row);
    if (row.ysum != null) { row.dps = row.ysum; row.y = Math.round(row.ysum / row.px * 10000) / 100; row.ysrc = '야후'; }
    else { row.dps = row.ndps; row.y = row.ny; row.ysrc = '네이버'; }
    delete row.ndps;
  }
  doc.usetf = ue.out.filter((r) => r.y > 0).sort((a, b) => b.y - a.y); doc.drop.usetf = ue.drop;
  console.log(`미국 ETF: ${doc.usetf.length}`);
} else if (old && old.usetf) { doc.usetf = old.usetf; doc.drop.usetf = old.drop.usetf; doc.etfOld = old.etfOld || old.builtAt; }
// 높은 이유(규칙)·보조 값 정리
for (const [mk, type] of [['kospi', 'kr'], ['kosdaq', 'kr'], ['nasdaq', 'us'], ['kretf', 'kretf'], ['usetf', 'usetf']]) {
  for (const row of doc[mk] || []) { row.why = R.reasons(row, type); delete row.yirr; delete row.yjump; }
}
writeFileSync(OUT, JSON.stringify(doc));
console.log('저장', OUT);
