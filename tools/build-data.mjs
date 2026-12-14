// 배당 마스터 자료 만들기 (v0.3.0 — 공식·무료 출처만)
// - 국내 주식: OpenDART 1분기·반기·3분기·사업보고서의 "배당에 관한 사항"(누적 주당배당금·시가배당률)과 연결 재무제표.
//   분기 배당 = 누적 주당배당금의 차이. 기준 주가 = 누적 주당배당금 ÷ 시가배당률 (DART 숫자로 거꾸로 계산한 값).
// - 환율: FRED DEXKOUS (미국 연준 H.10 원/달러, 공공 자료).
// - 미국 주식: SEC EDGAR XBRL 주당배당. SEC 는 요청에 연락처를 밝혀야 해서 환경변수 SEC_USER_AGENT 가 있을 때만 받는다.
// - 야후·네이버는 약관(개인용·재배포 금지) 때문에 쓰지 않는다. 주가(시세)는 공개해도 되는 무료 출처가 없어 넣지 않는다.
// 실행: node tools/build-data.mjs              (DART_API_KEY 필요 — 값은 어디에도 찍지 않음)
//       node tools/build-data.mjs 005930,KO    (일부만)
import { writeFileSync, mkdirSync, readFileSync, readdirSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const P = createRequire(import.meta.url)('./parse-sources.cjs');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'data');
mkdirSync(OUT, { recursive: true });

// 국내: [종목코드, 이름, DART 고유번호, 우선주?]  (고유번호는 DART 회사 정보의 종목코드로 다시 확인함)
const KR = [
  ['005930', '삼성전자', '00126380', false],
  ['005935', '삼성전자우', '00126380', true],
  ['033780', 'KT&G', '00244455', false],
  ['017670', 'SK텔레콤', '00159023', false],
  ['030200', 'KT', '00190321', false],
  ['105560', 'KB금융', '00688996', false],
  ['055550', '신한지주', '00382199', false],
  ['086790', '하나금융지주', '00547583', false],
  ['024110', '기업은행', '00149646', false],
  ['005380', '현대차', '00164742', false],
];
// 미국: [티커, 이름] — SEC 연락처(SEC_USER_AGENT)가 있을 때만
const US = [
  ['AAPL', '애플'], ['MSFT', '마이크로소프트'], ['KO', '코카콜라'], ['JNJ', '존슨앤드존슨'], ['PG', '프록터앤드갬블'],
  ['PEP', '펩시코'], ['O', '리얼티인컴'], ['JPM', 'JP모건체이스'], ['XOM', '엑슨모빌'], ['VZ', '버라이즌'], ['ABBV', '애브비'],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, headers = {}, as = 'json') {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
      if (r.ok) return as === 'json' ? await r.json() : await r.text();
      if (r.status === 403 || r.status === 404) return null;
    } catch (e) { /* 다시 시도 */ }
    await sleep(1500 * (i + 1));
  }
  return null;
}
const ONLY = process.argv[2] ? process.argv[2].split(',') : null;
const want = (s) => !ONLY || ONLY.includes(s);
const builtAt = new Date().toISOString();
const fileOf = (sym) => join(OUT, sym.replace(/[^A-Za-z0-9.]/g, '_') + '.json');
const readOld = (sym) => { try { return JSON.parse(readFileSync(fileOf(sym), 'utf8')); } catch (e) { return null; } };

// ---------- 환율: FRED DEXKOUS ----------
async function fxFred() {
  const t = await get('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXKOUS', {}, 'text');
  if (!t) return null;
  const rows = t.trim().split('\n').slice(1).map((l) => l.trim().split(',')).filter((r) => r[1] && r[1] !== '.' && isFinite(+r[1]));
  const last = rows[rows.length - 1];
  return last ? { rate: +last[1], date: last[0], source: 'FRED DEXKOUS (미국 연준 H.10 원/달러)' } : null;
}

// ---------- OpenDART ----------
const DART_KEY = (process.env.DART_API_KEY || '').trim();
async function dart(path, params) {
  const q = new URLSearchParams({ crtfc_key: DART_KEY, ...params });
  return (await get(`https://opendart.fss.or.kr/api/${path}?${q}`)) || { status: 'net' };
}
const REPORTS = ['11013', '11012', '11014', '11011']; // 1분기·반기·3분기·사업

async function dartStock(code, name, corp, isPref) {
  const co = await dart('company.json', { corp_code: corp });
  if (co.status !== '000' || co.stock_code !== code.replace(/5$/, '0')) { console.log('  DART 회사 확인 실패', code, co.status); return null; }
  const kind = isPref ? '우선주' : '보통주';
  const thisYear = new Date().getFullYear();
  const divs = [], months = [], annual = [], warn = [];
  let asOf = null;
  const years = [];
  for (let y = thisYear - 11; y <= thisYear; y++) { // 10년 성장률을 보려고 11년 전부터
    const reps = [];
    for (const rc of REPORTS) {
      let r;
      for (let t = 0; t < 3; t++) { // 013 = 자료 없음(아직 안 나온 보고서), 그 밖의 오류는 잠깐 쉬고 다시
        r = await dart('alotMatter.json', { corp_code: corp, bsns_year: y, reprt_code: rc });
        if (r.status === '000' || r.status === '013') break;
        await sleep(2000);
      }
      if (r.status !== '000' && r.status !== '013') warn.push(`${y} ${rc} 보고서 못 받음(${r.status})`);
      reps.push(r.status === '000' ? P.alotRow(r.list, kind) : null);
      await sleep(100);
    }
    if (reps.some(Boolean)) years.push([y, reps]);
  }
  // 지금 액면가(가장 최근 보고서) 기준으로 액면분할 전 값을 나눔
  let latestPar = null; // 가장 최근 보고서의 액면가(칸이 비면 그 앞 보고서)
  for (const [, reps] of years) for (const r of reps) if (r && r.par > 0) latestPar = r.par;
  const splits = [];
  for (const [y, reps] of years) {
    const q = P.quartersFromCumulative(y, reps, latestPar);
    divs.push(...q.divs); months.push(...q.prices); warn.push(...q.warn);
    for (const r of reps) if (r && r.periodEnd) asOf = r.periodEnd;
    if (reps[3]) {
      const f = reps[3], k = f.par > 0 && latestPar > 0 ? f.par / latestPar : 1;
      if (k !== 1) splits.push(y);
      annual.push({ year: y, dps: f.dps == null ? null : f.dps / k, yieldPct: f.yieldPct, payoutPct: f.payoutPct, eps: f.eps == null ? null : Math.round(f.eps / k), totalDivM: f.totalDivM, parAdj: k !== 1 ? k : undefined });
    }
  }
  if (splits.length) warn.unshift(`${splits.join('·')}년 값은 액면분할 전이라 지금 주식 기준으로 나눔`);
  if (!asOf) return null;
  // 전체 재무제표(연결): 한 번에 당기·전기 2년 → 2년씩 건너 10년
  const fin = new Map();
  const ids = {
    revenue: 'ifrs-full_Revenue', op: 'dart_OperatingIncomeLoss', net: 'ifrs-full_ProfitLoss', netOwner: 'ifrs-full_ProfitLossAttributableToOwnersOfParent',
    assets: 'ifrs-full_Assets', liabilities: 'ifrs-full_Liabilities', equity: 'ifrs-full_Equity', equityOwner: 'ifrs-full_EquityAttributableToOwnersOfParent',
    ocf: 'ifrs-full_CashFlowsFromUsedInOperatingActivities', divPaid: 'ifrs-full_DividendsPaidClassifiedAsFinancingActivities',
  };
  const sj = { revenue: 'IS', op: 'IS', net: 'IS', netOwner: 'IS', assets: 'BS', liabilities: 'BS', equity: 'BS', equityOwner: 'BS', ocf: 'CF', divPaid: 'CF' };
  const lastFy = annual.length ? annual[annual.length - 1].year : thisYear - 1;
  for (let y = lastFy; y > lastFy - 10; y -= 2) {
    const r = await dart('fnlttSinglAcntAll.json', { corp_code: corp, bsns_year: y, reprt_code: '11011', fs_div: 'CFS' });
    if (r.status !== '000') continue;
    [['thstrm_amount', 0], ['frmtrm_amount', 1]].forEach(([col, back]) => {
      const year = y - back; if (fin.has(year)) return;
      const o = { year };
      for (const k in ids) { const x = (r.list || []).find((v) => v.account_id.replace(/^ifrs_/, 'ifrs-full_') === ids[k] && (v.sj_div === sj[k] || (sj[k] === 'IS' && v.sj_div === 'CIS'))); o[k] = x ? P.dnum(x[col]) : null; }
      fin.set(year, o);
    });
    await sleep(150);
  }
  const price = months.length ? months[months.length - 1] : null;
  return {
    sym: code, name, kind: 'stock', market: 'KR', currency: 'KRW',
    exchange: co.corp_cls === 'Y' ? '코스피' : co.corp_cls === 'K' ? '코스닥' : '',
    asOf, price: price ? price[1] : null, priceDate: price ? price[0] : null, priceKind: 'dart',
    months, divs, divDateKind: 'period',
    dart: { corp, name: co.corp_name, kind, lastYear: lastFy, dividends: annual, financials: [...fin.values()].sort((a, b) => a.year - b.year),
      source: 'OpenDART 정기보고서(배당에 관한 사항 alotMatter, 전체 재무제표 연결 fnlttSinglAcntAll)' },
    source: 'OpenDART 1분기·반기·3분기·사업보고서', builtAt, warn,
  };
}

// ---------- SEC EDGAR (연락처가 있을 때만) ----------
const SEC_UA = (process.env.SEC_USER_AGENT || '').trim();
// 회사 번호(CIK) 고정·추가: 엑슨모빌은 2026년 지주회사(ExxonMobil Holdings, 2115436)로 바뀌어 옛 번호(34088) 자료도 합친다
const CIK_FIX = { KO: [21344], JNJ: [200406], O: [726728], XOM: [2115436, 34088] };
const IR_DIR = join(dirname(fileURLToPath(import.meta.url)), 'ir-check');
const readIr = (tk) => { try { return JSON.parse(readFileSync(join(IR_DIR, tk + '.json'), 'utf8')); } catch (e) { return null; } };
async function secStock(tk, name, cikMap) {
  const ciks = [...new Set([...(CIK_FIX[tk] || []), cikMap[tk]].filter(Boolean))];
  if (!ciks.length) return null;
  // companyfacts: 회사가 낸 모든 XBRL 항목. 주당 배당 항목을 모두 모은다(여러 CIK면 합침)
  const byName = new Map();
  for (const cik of ciks) {
    const j = await get(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, '0')}.json`, { 'User-Agent': SEC_UA });
    await sleep(200); // SEC 규칙: 초당 10번 아래
    if (!j || !j.facts) { console.log('  SEC companyfacts 없음', tk, cik); continue; }
    for (const [ns, obj] of Object.entries(j.facts)) for (const [nm, f] of Object.entries(obj)) {
      const u = f.units && f.units['USD/shares']; if (!u) continue;
      const k = ns + ':' + nm; byName.set(k, (byName.get(k) || []).concat(u));
    }
  }
  const ir = readIr(tk);
  const pick = P.secPick([...byName.entries()].map(([n, u]) => ({ name: n, units: u })), !!ir, builtAt.slice(0, 10));
  let divs = pick.divs; const warn = [];
  let irNote = '';
  if (ir) {
    const v = P.irVerify(divs, ir);
    console.log('  IR 대조', tk, '맞음', v.checked, '분기 | 안 맞음', v.bad.join(',') || '없음', '| IR 뒤', v.after);
    if (v.lastBad) warn.push(`${v.lastBad} 분기가 회사 IR 기록과 달라 그 뒤부터만 씀`);
    if (v.checked < 8) { console.log('  뺌', tk, 'IR과 맞는 분기가', v.checked, '개뿐'); return null; }
    divs = v.divs; irNote = `, 회사 IR 배당 기록(${ir.read} 읽음)과 분기마다 대조`;
  }
  const c = P.secClean(divs, builtAt.slice(0, 10), !!ir);
  if (c.drop) { console.log('  뺌', tk, c.drop); return null; }
  const concept = pick.used.map((n) => n.replace(/^us-gaap:/, '')).join(' + ');
  return {
    sym: tk, name, kind: 'stock', market: 'US', currency: 'USD', exchange: 'SEC CIK ' + ciks.join('·'),
    asOf: c.divs[c.divs.length - 1][0], price: null, priceDate: null, priceKind: 'none', months: [], divs: c.divs, divDateKind: 'fiscal',
    source: `SEC EDGAR XBRL (${concept}, 회계 분기 기준${irNote})`, builtAt, warn: [...warn, ...c.warn],
    ...(ir ? { payFreq: P.irPayFreq(ir, c.divs[c.divs.length - 1][0]), pay: P.irPayInfo(ir) } : {}),
  };
}

// ---------- 만들기 ----------
const index = [];
const fx = await fxFred();
console.log('환율', fx ? `${fx.rate} (${fx.date})` : '실패');

if (!DART_KEY) console.log('DART_API_KEY 없음 — 국내 자료는 전에 만든 파일을 그대로 둠');
for (const [code, name, corp, pref] of KR) {
  if (!want(code)) continue;
  let rec = DART_KEY ? await dartStock(code, name, corp, pref) : null;
  if (!rec) { const old = readOld(code); if (old && old.priceKind === 'dart') { rec = { ...old, kept: true }; console.log('  전 자료 유지', code); } }
  if (!rec) { console.log('실패', code); continue; }
  writeFileSync(fileOf(code), JSON.stringify(rec));
  index.push({ sym: code, name, kind: 'stock', market: 'KR', currency: 'KRW', price: rec.price, priceDate: rec.priceDate, asOf: rec.asOf, divCount: rec.divs.length, warn: rec.warn.length });
  console.log('ok', code, name, '기준', rec.asOf, '주가(역산)', rec.price, rec.priceDate, '배당', rec.divs.length, '회 |', rec.dart.dividends.map((r) => `${r.year}:${r.dps}`).join(' '), rec.warn.join(' / '));
}

// SEC 는 요청마다 "이름 + 연락 메일"이 필요하다(공정 접속 규칙, 초당 10번 아래). 메일은 코드에 적지 않고 환경변수로만 받는다.
if (!SEC_UA) console.log('SEC_USER_AGENT 없음 — 미국 주식은 전에 만든 파일을 그대로 둠');
const secList = SEC_UA ? await get('https://www.sec.gov/files/company_tickers.json', { 'User-Agent': SEC_UA }) : null;
if (SEC_UA && !secList) console.log('SEC 목록 실패(연락처 확인 필요) — 전 자료 유지');
const cikMap = {}; if (secList) for (const v of Object.values(secList)) cikMap[v.ticker] = v.cik_str;
for (const [tk, name] of US) {
  if (!want(tk)) continue;
  let rec = secList ? await secStock(tk, name, cikMap) : null;
  if (!rec && !secList) {
    const old = readOld(tk);
    if (old && old.priceKind === 'none') {
      const c = P.secClean(old.divs, builtAt.slice(0, 10), !!readIr(tk));
      if (c.drop) console.log('  뺌', tk, c.drop);
      else { const ir = readIr(tk); rec = { ...old, ...(ir ? { payFreq: P.irPayFreq(ir, c.divs[c.divs.length - 1][0]), pay: P.irPayInfo(ir) } : {}), divs: c.divs, asOf: c.divs[c.divs.length - 1][0], warn: [...new Set([...(old.warn || []), ...c.warn])], kept: true }; console.log('  전 자료 유지', tk); }
    }
  }
  if (!rec) { console.log('실패', tk); continue; }
  writeFileSync(fileOf(tk), JSON.stringify(rec));
  index.push({ sym: tk, name, kind: 'stock', market: 'US', currency: 'USD', price: null, asOf: rec.asOf, divCount: rec.divs.length, warn: rec.warn.length });
  console.log('ok', tk, name, '배당', rec.divs.length, '회', rec.divs[0] && rec.divs[0][0], '~', rec.divs.slice(-4).map((d) => d.join(':')).join(' '));
}

const order = [...KR.map((x) => x[0]), ...US.map((x) => x[0])];
let list = index;
if (ONLY) {
  let old = [];
  try { old = JSON.parse(readFileSync(join(OUT, 'index.json'), 'utf8')).list || []; } catch (e) { /* 처음 */ }
  list = order.map((s) => index.find((x) => x.sym === s) || old.find((x) => x.sym === s)).filter(Boolean);
} else {
  // 목록에 없는 옛 파일(야후 자료) 지우기
  const keep = new Set(list.map((x) => x.sym.replace(/[^A-Za-z0-9.]/g, '_') + '.json').concat('index.json', 'rank.json')); // rank.json = 배당률 순위(build-rank.mjs)
  for (const f of readdirSync(OUT)) if (f.endsWith('.json') && !keep.has(f)) { unlinkSync(join(OUT, f)); console.log('옛 파일 지움', f); }
}
writeFileSync(join(OUT, 'index.json'), JSON.stringify({ builtAt, fx, list }, null, 1));
console.log('끝', list.length, '종목');
