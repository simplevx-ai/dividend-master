// 배당 마스터 자료 만들기
// 야후 파이낸스(월봉 종가·배당·분할)와 네이버 증권(국내 종목 이름·주당배당금 대조)을 받아 data/*.json 으로 저장한다.
// 브라우저는 두 곳 모두 CORS 로 막혀 있어서, 자료는 여기(PC 또는 GitHub Actions)에서 미리 받는다.
// 실행: node tools/build-data.mjs
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'data');
mkdirSync(OUT, { recursive: true });

// 종목 목록: 이름은 화면에 쓰는 한국어 이름, kind 는 주식/ETF, market 은 KR/US
const LIST = [
  ['005930.KS', '삼성전자', 'stock', 'KR'],
  ['005935.KS', '삼성전자우', 'stock', 'KR'],
  ['458730.KS', 'TIGER 미국배당다우존스', 'etf', 'KR'],
  ['161510.KS', 'PLUS 고배당주', 'etf', 'KR'],
  ['069500.KS', 'KODEX 200', 'etf', 'KR'],
  ['AAPL', '애플', 'stock', 'US'],
  ['MSFT', '마이크로소프트', 'stock', 'US'],
  ['KO', '코카콜라', 'stock', 'US'],
  ['JNJ', '존슨앤드존슨', 'stock', 'US'],
  ['PG', '프록터앤드갬블', 'stock', 'US'],
  ['PEP', '펩시코', 'stock', 'US'],
  ['O', '리얼티인컴', 'stock', 'US'],
  ['JPM', 'JP모건체이스', 'stock', 'US'],
  ['XOM', '엑슨모빌', 'stock', 'US'],
  ['VZ', '버라이즌', 'stock', 'US'],
  ['ABBV', '애브비', 'stock', 'US'],
  ['SCHD', 'SCHD (슈왑 미국 배당주)', 'etf', 'US'],
  ['VYM', 'VYM (뱅가드 고배당)', 'etf', 'US'],
  ['DGRO', 'DGRO (아이셰어즈 배당성장)', 'etf', 'US'],
  ['VIG', 'VIG (뱅가드 배당성장)', 'etf', 'US'],
  ['HDV', 'HDV (아이셰어즈 고배당)', 'etf', 'US'],
  ['JEPI', 'JEPI (JP모건 프리미엄 인컴)', 'etf', 'US'],
  ['SPY', 'SPY (S&P500)', 'etf', 'US'],
  ['VOO', 'VOO (뱅가드 S&P500)', 'etf', 'US'],
  ['QQQ', 'QQQ (나스닥100)', 'etf', 'US'],
];

const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' };
const day = (t) => new Date(t * 1000).toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, headers = {}) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(20000) });
      if (r.ok) return await r.json();
    } catch (e) { /* 다시 시도 */ }
    await sleep(1500 * (i + 1));
  }
  return null;
}

async function yahoo(sym) {
  const j = await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?period1=946684800&period2=${Math.floor(Date.now() / 1000)}&interval=1mo&events=div%7Csplit`);
  const r = j && j.chart && j.chart.result && j.chart.result[0];
  if (!r) return null;
  const q = r.indicators.quote[0];
  const months = [];
  (r.timestamp || []).forEach((t, i) => { const c = q.close[i]; if (c != null && c > 0) months.push([day(t).slice(0, 7), +c.toFixed(4)]); });
  const divs = Object.values((r.events && r.events.dividends) || {}).sort((a, b) => a.date - b.date).map((d) => [day(d.date), +d.amount.toFixed(6)]);
  const splits = Object.values((r.events && r.events.splits) || {}).map((s) => [day(s.date), s.splitRatio]);
  const m = r.meta;
  return {
    currency: m.currency, exchange: m.fullExchangeName || m.exchangeName, yahooName: m.longName || m.shortName,
    price: m.regularMarketPrice, priceDate: day(m.regularMarketTime), months, divs, splits,
  };
}

async function naver(code) {
  const j = await getJson(`https://m.stock.naver.com/api/stock/${code}/integration`, { Referer: 'https://m.stock.naver.com/' });
  if (!j) return null;
  const get = (k) => { const x = (j.totalInfos || []).find((v) => v.key === k); return x ? x.value : null; };
  const num = (s) => (s == null ? null : Number(String(s).replace(/[^\d.-]/g, '')) || null);
  return { name: j.stockName, dps: num(get('주당배당금')), yieldPct: num(get('배당수익률')), per: num(get('PER')), pbr: num(get('PBR')) };
}

// ---------- OpenDART (무료 키, 환경변수 DART_API_KEY — 값은 어디에도 찍지 않음) ----------
// 국내 회사만. ETF 는 DART 회사가 아니라 없음. 종목코드 → DART 고유번호(회사 정보로 맞는지 확인함)
const DART_CORP = { '005930': '00126380', '005935': '00126380' };
const DART_KEY = (process.env.DART_API_KEY || '').trim();
const dnum = (s) => { if (s == null) return null; const t = String(s).replace(/,/g, '').trim(); if (!t || t === '-') return null; const v = Number(t); return isFinite(v) ? v : null; };
async function dart(path, params) {
  const q = new URLSearchParams({ crtfc_key: DART_KEY, ...params });
  const j = await getJson(`https://opendart.fss.or.kr/api/${path}?${q}`);
  if (!j) return { status: 'net' };
  return j;
}
async function dartData(code6, isPref) {
  const corp = DART_CORP[code6];
  if (!corp || !DART_KEY) return null;
  const co = await dart('company.json', { corp_code: corp });
  if (co.status !== '000' || co.stock_code !== code6.replace(/5$/, '0')) { console.log('  DART 회사 확인 실패', code6, co.status); return null; }
  const thisYear = new Date().getFullYear();
  // 가장 최근 사업보고서 연도 찾기 (작년 → 재작년)
  let last = null;
  for (const y of [thisYear - 1, thisYear - 2]) {
    const r = await dart('alotMatter.json', { corp_code: corp, bsns_year: y, reprt_code: '11011' });
    if (r.status === '000') { last = y; break; }
  }
  if (!last) return null;
  // 배당에 관한 사항: 한 번에 당기·전기·전전기 3년 → 3년씩 건너 9년
  const div = new Map();
  const kind = isPref ? '우선주' : '보통주';
  for (const y of [last, last - 3, last - 6]) {
    const r = await dart('alotMatter.json', { corp_code: corp, bsns_year: y, reprt_code: '11011' });
    if (r.status !== '000') continue;
    const row = (se, knd) => (r.list || []).find((x) => x.se.replace(/\s/g, '') === se && (!knd || x.stock_knd === knd));
    [['thstrm', 0], ['frmtrm', 1], ['lwfr', 2]].forEach(([col, back]) => {
      const year = y - back; if (div.has(year)) return;
      const g = (se, knd) => { const x = row(se, knd); return x ? dnum(x[col]) : null; };
      div.set(year, {
        year, dps: g('주당현금배당금(원)', kind), yieldPct: g('현금배당수익률(%)', kind), payoutPct: g('(연결)현금배당성향(%)'),
        eps: g('(연결)주당순이익(원)'), totalDivM: g('현금배당금총액(백만원)'),
      });
    });
    await sleep(300);
  }
  // 전체 재무제표(연결): 한 번에 당기·전기 2년 → 2년씩 건너 10년
  const fin = new Map();
  const ids = {
    revenue: 'ifrs-full_Revenue', op: 'dart_OperatingIncomeLoss', net: 'ifrs-full_ProfitLoss', netOwner: 'ifrs-full_ProfitLossAttributableToOwnersOfParent',
    assets: 'ifrs-full_Assets', liabilities: 'ifrs-full_Liabilities', equity: 'ifrs-full_Equity', equityOwner: 'ifrs-full_EquityAttributableToOwnersOfParent',
    ocf: 'ifrs-full_CashFlowsFromUsedInOperatingActivities', divPaid: 'ifrs-full_DividendsPaidClassifiedAsFinancingActivities',
  };
  const sj = { revenue: 'IS', op: 'IS', net: 'IS', netOwner: 'IS', assets: 'BS', liabilities: 'BS', equity: 'BS', equityOwner: 'BS', ocf: 'CF', divPaid: 'CF' };
  for (let y = last; y > last - 10; y -= 2) {
    const r = await dart('fnlttSinglAcntAll.json', { corp_code: corp, bsns_year: y, reprt_code: '11011', fs_div: 'CFS' });
    if (r.status !== '000') continue;
    [['thstrm_amount', 0], ['frmtrm_amount', 1]].forEach(([col, back]) => {
      const year = y - back; if (fin.has(year)) return;
      const o = { year };
      for (const k in ids) { const x = (r.list || []).find((v) => v.account_id.replace(/^ifrs_/, 'ifrs-full_') === ids[k] && (v.sj_div === sj[k] || (sj[k] === 'IS' && v.sj_div === 'CIS'))); o[k] = x ? dnum(x[col]) : null; }
      fin.set(year, o);
    });
    await sleep(300);
  }
  return {
    corp, name: co.corp_name, lastYear: last, kind,
    dividends: [...div.values()].sort((a, b) => a.year - b.year),
    financials: [...fin.values()].sort((a, b) => a.year - b.year),
    source: 'OpenDART 사업보고서(배당에 관한 사항 alotMatter, 전체 재무제표 연결 fnlttSinglAcntAll)',
  };
}

const builtAt = new Date().toISOString();
const index = [];
if (!DART_KEY) console.log('DART_API_KEY 없음 — DART 자료는 건너뜀');
let fx = null;
const fxRaw = await yahoo('KRW=X');
if (fxRaw) fx = { rate: fxRaw.price, date: fxRaw.priceDate, source: 'Yahoo Finance KRW=X' };

const ONLY = process.argv[2] ? process.argv[2].split(",") : null; // 예: node tools/build-data.mjs 005930.KS
for (const [sym, name, kind, market] of LIST) {
  if (ONLY && !ONLY.includes(sym)) continue;
  const y = await yahoo(sym);
  if (!y) { console.log('실패', sym); continue; }
  const rec = { sym, name, kind, market, ...y, source: 'Yahoo Finance (월봉 종가·배당·분할)', builtAt };
  if (market === 'KR') {
    const n = await naver(sym.slice(0, 6));
    if (n) {
      // 최근 12개월 배당 합계와 네이버 주당배당금 비교
      const cut = new Date(y.priceDate); cut.setFullYear(cut.getFullYear() - 1);
      const ttm = y.divs.filter(([d]) => new Date(d) > cut).reduce((s, [, a]) => s + a, 0);
      rec.naver = { ...n, ttmYahoo: Math.round(ttm), match: n.dps ? Math.abs(ttm - n.dps) / n.dps < 0.02 : null, source: '네이버 증권 종목 통합정보' };
      if (n.name) rec.krxName = n.name;
    }
    const d = await dartData(sym.slice(0, 6), name.endsWith('우'));
    if (d) {
      // DART 주당배당금(사업연도) 과 야후 배당락일 기준 연도 합계 비교
      for (const r of d.dividends) {
        const yy = y.divs.filter(([dt]) => +dt.slice(0, 4) === r.year).reduce((s, [, a]) => s + a, 0);
        r.yahooYear = Math.round(yy * 100) / 100;
        r.match = r.dps ? Math.abs(yy - r.dps) / r.dps < 0.02 : null;
      }
      rec.dart = d;
      console.log('  DART', d.name, d.lastYear, '배당', d.dividends.map((r) => `${r.year}:${r.dps}${r.match ? '✔' : '✘'}`).join(' '), '재무', d.financials.length, '년');
    }
  }
  // DART 를 못 받았으면(키 없음·오류) 전에 받아 둔 DART 자료를 그대로 둔다
  const file = join(OUT, sym.replace(/[^A-Za-z0-9.]/g, '_') + '.json');
  if (market === 'KR' && !rec.dart) {
    try { const old = JSON.parse(readFileSync(file, 'utf8')); if (old.dart) { rec.dart = { ...old.dart, kept: true }; console.log('  DART 전 자료 유지', old.dart.lastYear); } } catch (e) { /* 처음 */ }
  }
  // 자료 점검: 배당 사이가 400일 넘게 빈 곳(최근 10년), 마지막 배당이 13개월보다 오래됨
  const warn = [];
  const ten = new Date(y.priceDate); ten.setFullYear(ten.getFullYear() - 10);
  for (let i = 1; i < y.divs.length; i++) {
    const a = new Date(y.divs[i - 1][0]), b = new Date(y.divs[i][0]);
    if (b > ten && (b - a) / 864e5 > 400) warn.push(`배당 빈 기간 ${y.divs[i - 1][0]} ~ ${y.divs[i][0]}`);
  }
  if (y.divs.length && (new Date(y.priceDate) - new Date(y.divs[y.divs.length - 1][0])) / 864e5 > 400) warn.push('최근 13개월 배당 없음');
  if (rec.naver && rec.naver.match === false) warn.push(`네이버 주당배당금 ${rec.naver.dps} 와 야후 12개월 합계 ${rec.naver.ttmYahoo} 다름`);
  rec.warn = warn;
  writeFileSync(file, JSON.stringify(rec));
  index.push({ sym, name, kind, market, currency: y.currency, price: y.price, priceDate: y.priceDate, divCount: y.divs.length, naverMatch: rec.naver ? rec.naver.match : undefined, warn: warn.length });
  const nv = rec.naver ? (rec.naver.match == null ? '네이버 비교 불가(ETF)' : `네이버 ${rec.naver.dps} / 야후 ${rec.naver.ttmYahoo} ${rec.naver.match ? '일치' : '다름'}`) : '';
  console.log('ok', sym, y.currency, y.price, y.priceDate, '배당', y.divs.length, y.divs.length ? y.divs[0][0] : '-', nv, warn.join(' / '));
  await sleep(400);
}

let list = index;
if (ONLY) { // 일부만 받았으면 기존 목록에 덮어 넣기 (순서는 LIST 그대로)
  const old = JSON.parse(readFileSync(join(OUT, 'index.json'), 'utf8')).list;
  list = LIST.map(([s]) => index.find((x) => x.sym === s) || old.find((x) => x.sym === s)).filter(Boolean);
}
writeFileSync(join(OUT, 'index.json'), JSON.stringify({ builtAt, fx, list }, null, 1));
console.log('끝', index.length, '종목, 환율', fx && fx.rate);
