// 계산 엔진 단위 시험: node tools/test-engine.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const E = require('../js/engine.js');

let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('통과', name); } catch (e) { fail++; console.log('실패', name, '-', e.message); } };
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} ≠ ${b}`);

const base = { amount: 1000000, price: 10000, fx: 1, dps: 500, freq: 1, years: 2, priceGrowth: 0, divGrowth: 0, taxRate: 0, fractional: false, feePct: 0 };

t('A 현금 수령: 2년 배당 10만 원, 평가 100만 원', () => {
  const r = E.runOne({ ...base, reinvest: false }).rows;
  assert.equal(r[0].shares, 100);
  near(r[1].cumNet, 50000); near(r[2].cumNet, 100000);
  near(r[2].value, 1000000); near(r[2].total, 1100000);
});

t('C 재투자(정수 주): 105주 → 110주 + 남은 돈 2,500원', () => {
  const r = E.runOne({ ...base, reinvest: true }).rows;
  assert.equal(r[1].shares, 105); assert.equal(r[2].shares, 110);
  near(r[2].cashLeft, 2500); near(r[2].value, 1102500); near(r[2].total, 1102500);
});

t('C 재투자(소수점): 110.25주, 남은 돈 0', () => {
  const r = E.runOne({ ...base, reinvest: true, fractional: true }).rows;
  near(r[2].shares, 110.25); near(r[2].cashLeft, 0); near(r[2].value, 1102500);
});

t('세금 15.4%: 1년 세후 배당 42,300원', () => {
  const r = E.runOne({ ...base, taxRate: 0.154, reinvest: false }).rows;
  near(r[1].cumNet, 42300); near(r[1].cumGross, 50000);
});

t('주가 연 10%: 1년 뒤 11,000원', () => {
  const r = E.runOne({ ...base, priceGrowth: 0.1, reinvest: false }).rows;
  near(r[1].price, 11000); near(r[1].value, 1100000);
});

t('배당 성장 10%: B 2년 누적 105,000원, A 100,000원', () => {
  const s = E.simulate({ ...base, divGrowth: 0.1 });
  near(s.B.rows[2].cumNet, 105000); near(s.A.rows[2].cumNet, 100000);
});

t('분기 배당: 1년 4번 나눠 받음, 합계 같음', () => {
  const r = E.runOne({ ...base, freq: 4, years: 1, reinvest: false }).rows;
  near(r[1].cumNet, 50000);
  assert.equal([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter((m) => E.isPayMonth(m, 4)).join(','), '3,6,9,12');
});

t('주가 50% 하락(회복 없음): 재투자 주식 수가 더 많음', () => {
  const normal = E.runOne({ ...base, reinvest: true, fractional: true }).rows;
  const crash = E.runOne({ ...base, reinvest: true, fractional: true, crash: { year: 1, pct: 0.5, divCutPct: 0, recoverYears: 0 } }).rows;
  near(crash[1].price, 5000);
  near(crash[1].shares, 110); // 50,000원 ÷ 5,000원 = 10주
  assert.ok(crash[2].shares > normal[2].shares);
});

t('하락 뒤 3년에 걸쳐 회복하면 원래 흐름으로 돌아옴', () => {
  const c = { year: 1, pct: 0.3, divCutPct: 0.2, recoverYears: 3 };
  near(E.shockFactor(1, c, 'pct'), 0.7);
  near(E.shockFactor(37, c, 'pct'), 1);
  assert.ok(E.shockFactor(19, c, 'pct') > 0.7 && E.shockFactor(19, c, 'pct') < 1);
  near(E.shockFactor(1, c, 'divCutPct'), 0.8);
});

t('수수료 포함 정수 매수: 남은 돈은 음수가 아니고 돈이 맞음', () => {
  const p = { ...base, feePct: 0.0025, amount: 1234567, reinvest: true };
  const r = E.runOne(p).rows;
  assert.ok(r.every((x) => x.cashLeft >= 0));
  near(r[0].shares * 10000 * 1.0025 + r[0].cashLeft, 1234567);
});

t('달러 종목: 1억 원 ÷ 환율 1,325 ÷ 100달러 = 754.7주(소수점)', () => {
  const r = E.runOne({ ...base, amount: 1e8, fx: 1325, price: 100, dps: 4, fractional: true, reinvest: false }).rows;
  near(r[0].shares, 1e8 / 1325 / 100); near(r[0].value, 1e8);
  near(r[1].cumNet, r[0].shares * 4 * 1325);
});

t('특별 배당 찾기: 100원 8번 뒤 1,000원은 특별, 정기 추정 100원', () => {
  const divs = []; for (let i = 0; i < 8; i++) divs.push([`202${Math.floor(i / 4)}-0${(i % 4) * 3 + 1}-15`, 100]);
  divs.push(['2022-03-15', 1000]);
  const m = E.markSpecials(divs);
  assert.equal(m[8].special, true); assert.equal(m[8].regular, 100);
  assert.equal(m.slice(0, 8).some((d) => d.special), false);
});

t('배당을 3배로 올린 뒤 계속 유지하면 특별 배당 아님', () => {
  const divs = [100, 100, 100, 100, 300, 300, 300, 300].map((a, i) => [`202${Math.floor(i / 4)}-0${(i % 4) * 3 + 1}-15`, a]);
  assert.equal(E.markSpecials(divs).some((d) => d.special), false);
});

t('중간 1번 튄 배당(다음은 원래대로)은 특별 배당', () => {
  const divs = [100, 100, 100, 100, 1000, 100, 100].map((a, i) => [`202${Math.floor(i / 4)}-0${(i % 4) * 3 + 1}-15`, a]);
  const m = E.markSpecials(divs);
  assert.equal(m[4].special, true); assert.equal(m.filter((d) => d.special).length, 1);
});

t('지급 횟수: 분기 4, 월 12', () => {
  const q = [], mo = [];
  for (let y = 2025; y <= 2026; y++) for (const mm of ['03', '06', '09', '12']) q.push([`${y}-${mm}-10`, 1]);
  for (let y = 2025; y <= 2026; y++) for (let mm = 1; mm <= 12; mm++) mo.push([`${y}-${String(mm).padStart(2, '0')}-10`, 1]);
  assert.equal(E.frequency(q, '2026-12-31'), 4); assert.equal(E.frequency(mo, '2026-12-31'), 12);
});

t('성장률: 100 → 161.051 (5년) = 10%', () => { near(E.cagr(100, 161.051, 5), 0.1); assert.equal(E.cagr(0, 5, 3), null); });

t('배당금 계산기: 1억 원, 1만 원, 주당 500원, 15.4%', () => {
  const c = E.calc({ amount: 1e8, price: 10000, dps: 500, fx: 1, freq: 4, taxRate: 0.154, fractional: false });
  assert.equal(c.shares, 10000); near(c.gross, 5e6); near(c.net, 4230000); near(c.perPayment, 1057500);
  assert.equal(c.overFinancialIncome, false);
  assert.equal(E.calc({ amount: 5e8, price: 10000, dps: 500, fx: 1, freq: 4, taxRate: 0.154 }).overFinancialIncome, true);
});

t('재무 비율: 영업이익률·부채비율·평균 자본 ROE·배당/영업현금', () => {
  const r = E.finRatios([
    { year: 2024, revenue: 100, op: 10, net: 8, netOwner: 8, liabilities: 50, equity: 100, equityOwner: 100, ocf: 20, divPaid: 5 },
    { year: 2025, revenue: 120, op: 18, net: 12, netOwner: 11, liabilities: 60, equity: 120, equityOwner: 120, ocf: 30, divPaid: 6 },
  ]);
  near(r[1].opMargin, 0.15); near(r[1].debtRatio, 0.5); near(r[1].roe, 11 / 110); near(r[1].divToOcf, 0.2); near(r[1].revenueGrowth, 0.2);
  near(r[0].roe, 0.08); assert.equal(r[0].revenueGrowth, null);
  assert.equal(E.finRatios([{ year: 2025, revenue: null, op: 1 }])[0].opMargin, null);
});

// 출처 바꾸는 함수
const P = require('./parse-sources.cjs');
t('DART 누적 배당 → 분기 배당·역산 주가 (삼성전자 2025 실제 공시값)', () => {
  const r = (dps, y, d) => ({ dps, yieldPct: y, par: 100, periodEnd: d });
  const q = P.quartersFromCumulative(2025, [r(365, 0.6, '2025-03-31'), r(732, 1.2, '2025-06-30'), r(1102, 1.3, '2025-09-30'), r(1668, 1.5, '2025-12-31')], 100);
  assert.deepEqual(q.divs, [['2025-03-31', 365], ['2025-06-30', 367], ['2025-09-30', 370], ['2025-12-31', 566]]);
  assert.deepEqual(q.prices.map((p) => p[1]), [60833, 61000, 84769, 111200]);
  assert.equal(q.warn.length, 0);
});
t('DART 액면분할 전 값은 지금 액면가 기준으로 나눔 (5,000원 → 100원)', () => {
  const q = P.quartersFromCumulative(2017, [{ dps: 7000, yieldPct: 0.3, par: 5000 }, { dps: 14000, yieldPct: 0.6, par: 5000 }, { dps: 21000, yieldPct: 0.8, par: 5000 }, { dps: 42500, yieldPct: 1.7, par: 5000 }], 100);
  assert.deepEqual(q.divs.map((d) => d[1]), [140, 140, 140, 430]);
  assert.equal(q.divs[0][0], '2017-03-31');
});
t('DART 앞뒤 안 맞는 값: 지난해 값을 적은 분기·빈 칸은 빼고 합계는 사업보고서 값', () => {
  const r = (dps) => ({ dps, yieldPct: null, par: 5000 });
  const a = P.quartersFromCumulative(2019, [r(690), r(690), r(690), r(670)], 5000); // 연 1회 회사가 분기마다 지난해 값을 적음
  assert.deepEqual(a.divs.map((d) => d[1]), [670]); assert.equal(a.warn.length, 3);
  const b = P.quartersFromCumulative(2025, [r(600), r(null), r(null), r(2400)], 5000); // 반기·3분기 칸이 빔
  assert.deepEqual(b.divs.map((d) => d[1]), [600, 1800]);
  const c = P.quartersFromCumulative(2026, [r(500), r(1000), null, null], 5000); // 3분기·사업보고서 아직 안 나옴
  assert.deepEqual(c.divs.map((d) => d[1]), [500, 500]);
});
t('DART 보고서 줄 읽기: 주식 종류 칸이 "-"인 회사', () => {
  const list = [{ se: '주당액면가액(원)', stock_knd: '-', thstrm: '5,000', stlm_dt: '2024-12-31' }, { se: '주당 현금배당금(원)', stock_knd: '-', thstrm: '3,174' }, { se: '주당 현금배당금(원)', stock_knd: '-', thstrm: '-' }, { se: '현금배당수익률(%)', stock_knd: '-', thstrm: '3.50' }];
  const r = P.alotRow(list, '보통주');
  assert.equal(r.dps, 3174); assert.equal(r.yieldPct, 3.5); assert.equal(r.par, 5000); assert.equal(r.periodEnd, '2024-12-31');
  assert.equal(P.alotRow(list, '우선주').dps, null);
});
t('SEC 분기 주당배당: 같은 기간은 늦은 값, 4분기 = 1년 - 1~3분기', () => {
  const u = [
    { start: '2024-01-01', end: '2024-03-31', val: 0.48, filed: '2024-04-25' },
    { start: '2024-04-01', end: '2024-06-30', val: 0.485, filed: '2024-07-25' },
    { start: '2024-04-01', end: '2024-06-30', val: 0.485, filed: '2025-07-25' },
    { start: '2024-07-01', end: '2024-09-30', val: 0.485, filed: '2024-10-25' },
    { start: '2024-01-01', end: '2024-06-30', val: 0.965, filed: '2024-07-25' },
    { start: '2024-01-01', end: '2024-12-31', val: 1.94, filed: '2025-02-20' },
  ];
  assert.deepEqual(P.secQuarters(u), [['2024-03-31', 0.48], ['2024-06-30', 0.485], ['2024-09-30', 0.485], ['2024-12-31', 0.49]]);
});

// 실제 자료로 시험 (DART 로 만든 data/005930.json)
const samsungFile = path.join(__dirname, '..', 'data', '005930.json');

t('내가 살 가격: 1주 1만 원·배당 500원·100만 원 → 100주, 세후 42,300원, 배당률 5%', () => {
  const b = E.buy({ price: 10000, dps: 500, fx: 1, taxRate: 0.154, freq: 4, amount: 1000000, fractional: false });
  assert.equal(b.shares, 100); near(b.grossYear, 50000); near(b.netYear, 42300); near(b.yieldGross, 0.05); near(b.yieldNet, 0.0423); near(b.perPay, 10575);
  const u = E.buy({ price: 50, dps: 2, fx: 1400, taxRate: 0.15, freq: 4, shares: 10 });
  near(u.invested, 700000); near(u.grossYear, 28000); near(u.yieldGross, 0.04);
});
t('거꾸로: 한 달 10만 원 받으려면 2,837주, 배당률 5%면 1주 1만 원 이하', () => {
  const n = E.needFor(100000, { price: 10000, dps: 500, fx: 1, taxRate: 0.154, fractional: false });
  assert.equal(n.shares, 2837); near(n.amount, 28370000);
  near(E.maxPriceFor(0.05, 500), 10000); assert.equal(E.maxPriceFor(0, 500), null);
});
t('원금 회수: 배당 그대로 10년, 성장하면 더 짧음, 배당 0이면 없음', () => {
  near(E.paybackYears(1000, 100, 0), 10); assert.ok(E.paybackYears(1000, 100, 0.05) < 10); assert.equal(E.paybackYears(1000, 0, 0), null);
});
t('5·10년 뒤 매수가 배당률(추정)과 성장률 두 가지', () => {
  near(E.futureYoc(500, 10000, 0.05, 10), 0.05 * Math.pow(1.05, 10));
  const c = E.growthCases(0.06, 0.04); near(c.basic, 0.06); near(c.conservative, 0.02);
  const d = E.growthCases(0.3, null); near(d.basic, 0.15); assert.equal(d.capped, true);
  const e = E.growthCases(-0.05, null); near(e.conservative, -0.05);
  const f = E.growthCases(null, null, { g: 0.04, n: 3 }); near(f.basic, 0.04); near(f.conservative, 0.02); assert.equal(f.from, 3);
  assert.equal(E.growthCases(null, null, null), null);
});
t('공공데이터포털 응답에서 그 종목 가장 최근 종가만 고름', () => {
  const j = { response: { header: { resultCode: '00' }, body: { items: { item: [
    { basDt: '20261210', srtnCd: '005930', clpr: '106500' }, { basDt: '20261211', srtnCd: '005930', clpr: '107000' }, { basDt: '20261211', srtnCd: '005935', clpr: '88000' }] } } } };
  assert.deepEqual(E.krPick(j, '005930'), { price: 107000, date: '2026-12-11' });
  assert.deepEqual(E.krPick({ response: { body: { items: { item: { basDt: '20261211', srtnCd: 'A033780', clpr: '150000' } } } } }, '033780'), { price: 150000, date: '2026-12-11' });
  assert.equal(E.krPick({ response: { body: { items: '' } } }, '005930'), null);
  assert.equal(E.krPick(null, '005930'), null);
});
t('다음 지급: 발표된 지급일 먼저, 지나면 작년 지급 달로', () => {
  const rec = { pay: { months: [4, 7, 10, 12], last: '2026-12-15', recent: ['2026-07-01', '2026-10-01', '2026-12-15'] } };
  const a = E.nextPay(rec, '2026-12-14'); assert.equal(a.payDay, '2026-12-15'); assert.equal(a.known, true);
  const b = E.nextPay(rec, '2026-12-16'); assert.equal(b.pay, '2027-04'); assert.ok(!b.known);
  const kr = E.nextPay({ market: 'KR', divs: [['2025-09-30', 1], ['2025-12-31', 3], ['2026-09-30', 1]] }, '2026-12-14', '2026-09-30');
  assert.equal(kr.record, '2026-12'); assert.equal(kr.payFrom, '2027-04');
  const kq = E.nextPay({ market: 'KR', divs: [['2025-12-31', 3], ['2026-03-31', 1], ['2026-06-30', 1], ['2026-09-30', 1]] }, '2027-01-05', '2026-09-30');
  assert.equal(kq.record, '2027-03'); assert.equal(kq.payFrom, '2027-04'); assert.equal(kq.payTo, '2027-05');
});
t('최근 배당 변화: 날짜로 1년씩 잘라 비교(지급 방식이 바뀌어도)', () => {
  const m = E.markSpecials([['2023-12-31', 900], ['2024-12-31', 1000], ['2025-06-30', 200], ['2025-12-31', 1000]]);
  const r = E.trend(m); near(r.ttmChange, 0.2); near(r.lastChange, 0);
  assert.equal(E.trend(E.markSpecials([['2025-06-30', 1], ['2025-12-31', 1]])).ttmChange, null); // 그 전 1년 자료 없음
});

t('토스 통로 가격 나이: 30분 안=오늘, 장 끝난 뒤=마감, 그 밖=지난 가격', () => {
  const at = (s) => Date.parse(s + '+09:00');
  let a = E.tossAge('2026-12-15T10:05:00+09:00', at('2026-12-15T10:20:00'));
  assert.equal(a.kind, 'fresh'); assert.equal(a.hm, '10:05'); assert.equal(a.day, '2026-12-15');
  assert.equal(E.tossAge('2026-12-15T10:05:00+09:00', at('2026-12-15T10:40:00')).kind, 'old'); // 통로 멈춤
  assert.equal(E.tossAge('2026-12-15T15:40:00+09:00', at('2026-12-15T19:00:00')).kind, 'close');
  assert.equal(E.tossAge('2026-12-15T15:40:00+09:00', at('2026-12-16T08:30:00')).kind, 'old'); // 다음 날 아침
  assert.equal(E.tossAge('2026-12-15T13:00:00+09:00', at('2026-12-15T16:00:00')).kind, 'old'); // 오후 1시에 멈춤
  assert.equal(E.tossAge(Date.parse('2026-12-15T01:00:00Z') / 1000, Date.parse('2026-12-15T01:10:00Z')).hm, '10:00'); // 초 단위 숫자
  assert.equal(E.tossAge('엉터리', Date.now()), null);
});

t('출처 도우미: 한국 시간·야후 기호·값 검사', () => {
  assert.deepEqual(E.kst('2026-12-14T11:00:00Z'), { day: '2026-12-14', hm: '20:00' });
  assert.deepEqual(E.kst(1765700000), E.kst(1765700000 * 1000));
  assert.equal(E.kst('엉터리'), null);
  assert.deepEqual(E.yahooSyms('005930', 'KR'), ['005930.KS', '005930.KQ']);
  assert.deepEqual(E.yahooSyms('BRK.B', 'US'), ['BRK-B']);
  assert.ok(E.priceSane(175200, 107000)); assert.ok(!E.priceSane(17520, 107000)); assert.ok(!E.priceSane(0, null));
  const now = Date.parse('2026-12-14T15:00:00Z');
  assert.equal(E.pickYahoo([{ p: 175500, t: '2026-12-14T06:30:28Z' }, { p: 84400, t: '2024-07-19T20:00:00Z' }], now).p, 175500);
  assert.equal(E.pickYahoo([null, { p: 84400, t: '2024-07-19T20:00:00Z' }], now), null);
  assert.equal(E.pickYahoo([{ p: 1, t: '2026-12-10T00:00:00Z' }, { p: 2, t: '2026-12-12T00:00:00Z' }], now).p, 2);
  assert.ok(!E.priceSane(NaN, null)); assert.ok(!E.priceSane('100', null)); assert.ok(E.priceSane(61.2, null));
});

t('개인정보 검사: 키 값·메일은 막고 깃허브 noreply는 통과, 값은 이유에 안 나옴', () => {
  const C = require('./check-secrets.cjs');
  const sec = [{ name: 'ALPHAVANTAGE_API_KEY', value: 'FAKEAVKEY123456' }, { name: 'DART_API_KEY', value: '' }];
  assert.deepEqual(C.scanText('const k = "FAKEAVKEY123456";', sec), ['ALPHAVANTAGE_API_KEY 값']);
  assert.deepEqual(C.scanText('연락: someone' + '@' + 'gmail.com', sec), ['메일 주소 모양 1곳']);
  assert.deepEqual(C.scanText('git config user.email "358262813+simplevx-ai' + '@users.noreply.github.com"', sec), []);
  assert.deepEqual(C.scanText('평범한 글 @사장님 1@2', sec), []);
  assert.deepEqual(C.scanText('u = "https://script.google.com/macros/s/' + 'AKfycbxAbc123_-def456ghi789/exec"', sec), ['Apps Script 웹앱 주소 1곳(공개 중계 목록에 없음)']);
  assert.deepEqual(C.scanText(fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8'), sec), []); // 앱 코드의 주소 모양 검사 글자는 통과
  assert.ok(C.scanText('FAKEAVKEY123456', sec).every((w) => !w.includes('FAKEAVKEY')));
});
t('QR: 키 주소는 버전 5(37칸), 660바이트 넘으면 거절', () => {
  const QR = require('../js/qr.js');
  assert.equal(QR.matrix('https://simplevx-ai.github.io/dividend-master/#avkey=ABCD1234EFGH5678').length, 37);
  assert.equal(QR.matrix('HELLO').length, 21);
  assert.throws(() => QR.matrix('x'.repeat(700)));
  assert.ok(QR.svg('HELLO').startsWith('<svg'));
});

if (fs.existsSync(samsungFile)) {
  const rec = JSON.parse(fs.readFileSync(samsungFile, 'utf8'));
  const s = E.summary(rec);
  t(`삼성전자 DART 자료: 분기 배당, 연도별 합계 = 사업보고서 주당배당금(${rec.dart.dividends.length}년)`, () => {
    assert.equal(s.freq, 4);
    assert.ok(s.ttm > 0 && rec.price > 0);
    for (const r of rec.dart.dividends) {
      const a = s.annual.find((x) => x.year === r.year);
      assert.ok(a && Math.abs(a.total - r.dps) < 0.6, `${r.year}: 분기 합 ${a && a.total} ≠ ${r.dps}`);
    }
    assert.equal(rec.dart.dividends.find((r) => r.year === 2025).dps, 1668);
    assert.ok(s.specials.length >= 1, '2020년 특별 배당을 찾아야 함');
    assert.ok(rec.dart.financials.length >= 5 && rec.dart.financials.every((f) => f.revenue > 0));
  });  t('SEC 누적(6·9개월)만 있는 분기도 뺄셈으로 채움', () => {
    const u = [
      { start: '2024-01-01', end: '2024-03-31', val: 0.5, filed: '2024-05-01' },
      { start: '2024-01-01', end: '2024-06-30', val: 1.0, filed: '2024-08-01' },
      { start: '2024-01-01', end: '2024-09-30', val: 1.5, filed: '2024-11-01' },
      { start: '2024-01-01', end: '2024-12-31', val: 2.1, filed: '2025-02-01' },
    ];
    assert.deepEqual(P.secQuarters(u), [['2024-03-31', 0.5], ['2024-06-30', 0.5], ['2024-09-30', 0.5], ['2024-12-31', 0.6]]);
  });
  t('SEC 항목 고르기: 가장 최근까지 이어진 항목 바탕, 맞는 항목만 빈 분기 채움', () => {
    const qv = (e, v, s) => ({ start: s, end: e, val: v, filed: '2026-01-01' });
    const decl = { name: 'us-gaap:CommonStockDividendsPerShareDeclared', units: [qv('2018-03-31', 1, '2018-01-01'), qv('2018-06-30', 1, '2018-04-01')] };
    const ends = []; for (const y of [2018, 2019]) for (const m of ['03-31', '06-30', '09-30', '12-31']) ends.push(y + '-' + m);
    const paid = { name: 'us-gaap:CommonStockDividendsPerShareCashPaid', units: [...ends, '2020-03-31'].map((e) => qv(e, 1, new Date(new Date(e) - 89 * 864e5).toISOString().slice(0, 10))) };
    const wrong = { name: 'xx:DividendsSomething', units: [qv('2020-06-30', 9, '2020-04-01')] };
    const pay = { name: 'us-gaap:DividendsPayableCurrent', units: [qv('2020-03-31', 5, '2020-01-01')] };
    const r = P.secPick([decl, paid, wrong, pay], false, '2020-06-01');
    assert.equal(r.divs.length, 9); assert.equal(r.used[0], paid.name); assert.ok(!r.divs.some((x) => x[1] === 9)); assert.ok(!r.used.some((n) => /Payable/.test(n)));
    assert.equal(P.secPick([pay], false, '2020-06-01').divs.length, 0);
  });
  t('회사 IR 대조: 분기 지급 합과 맞으면 통과, 다르면 그 뒤부터만', () => {
    const ir = JSON.parse(fs.readFileSync(path.join(__dirname, 'ir-check', 'JNJ.json'), 'utf8'));
    const qs = []; for (let y = 2015; y <= 2026; y++) for (const m of ['03-31', '06-30', '09-30', '12-31']) qs.push(y + '-' + m);
    qs.pop();
    const paidIn = (e) => { const s = new Date(e); s.setMonth(s.getMonth() - 3); return ir.rows.filter((r) => new Date(r[2]) > s && new Date(r[2]) <= new Date(e)).reduce((a, r) => a + r[1], 0); };
    const sec = qs.map((e) => [e, Math.round(paidIn(e) * 1e4) / 1e4]);
    const v = P.irVerify(sec, ir); assert.equal(v.bad.length, 0); assert.equal(v.checked, sec.length);
    const broken = sec.map((x) => (x[0] === '2020-06-30' ? [x[0], 2.02] : x));
    const w = P.irVerify(broken, ir); assert.deepEqual(w.bad, ['2020-06-30']); assert.equal(w.divs[0][0], '2020-09-30');
  });
  t('회사 IR 대조: 월 배당(리얼티인컴)은 석 달 합과 비교', () => {
    const ir = JSON.parse(fs.readFileSync(path.join(__dirname, 'ir-check', 'O.json'), 'utf8'));
    const sum = (e) => { const s = new Date(e); s.setMonth(s.getMonth() - 3); return ir.rows.filter((r) => new Date(r[3]) > s && new Date(r[3]) <= new Date(e)).reduce((a, r) => a + r[1], 0); };
    const sec = ['2025-03-31', '2025-06-30', '2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30', '2026-09-30'].map((e) => [e, Math.round(sum(e) * 1e4) / 1e4]);
    assert.ok(sec.every((x) => x[1] > 0.79 && x[1] < 0.83));
    assert.equal(P.irVerify(sec, ir).bad.length, 0);
    assert.equal(ir.rows.filter((r) => r[2] >= '2025-01-01' && r[2] < '2026-01-01').length, 12); // 지급일 기준 1년 12번
  });
  t('SEC 정리: 한 분기만 튀고 다시 내려가는 값은 오류로 빼고, IR로 맞춘 자료는 그대로', () => {
    const d = [['2018-03-31', 0.56], ['2018-06-30', 1.12], ['2018-09-30', 0.8], ['2018-12-31', 0.8]];
    assert.deepEqual(P.secClean(d, '2019-01-31').divs.map((x) => x[0]).includes('2018-06-30'), false);
    assert.equal(P.secClean([...d, ...['2019-03-31', '2019-06-30', '2019-09-30', '2019-12-31'].map((e) => [e, 0.8])], '2020-01-31', true).divs.length, 8);
  });
  t('회계 분기(52·53주)가 1월 초에 끝나도 앞 해 배당으로 묶음', () => {
    const r = { divDateKind: 'fiscal', asOf: '2024-12-29', currency: 'USD', divs: [['2023-01-01', 1.13], ['2023-04-02', 1.13], ['2023-07-02', 1.19], ['2023-10-01', 1.19], ['2023-12-31', 1.19], ['2024-03-31', 1.19], ['2024-06-30', 1.24], ['2024-09-29', 1.24], ['2024-12-29', 1.24]] };
    const a = E.summary(r, 100).annual; assert.equal(a.find((x) => x.year === 2023).count, 4); assert.equal(a.find((x) => x.year === 2024).count, 4);
  });
  t('리얼티인컴은 지급 횟수 1년 12번(회사 IR), 나머지 3곳은 4번', () => {
    for (const [s, f] of [['O', 12], ['KO', 4], ['JNJ', 4], ['XOM', 4]]) {
      const ir = JSON.parse(fs.readFileSync(path.join(__dirname, 'ir-check', s + '.json'), 'utf8'));
      assert.equal(P.irPayFreq(ir, '2026-09-30'), f, s);
    }
  });
  t('SEC 정리: 끊긴 구간 뒤만 쓰고, 오래되거나 짧은 자료는 뺌', () => {
    const q = (y) => [[y + '-03-31', 1], [y + '-06-30', 1], [y + '-09-30', 1], [y + '-12-31', 1]];
    const a = P.secClean([...q(2018), ...q(2020), ...q(2021), ...q(2022)], '2023-03-01');
    assert.equal(a.drop, null); assert.equal(a.divs[0][0], '2020-03-31'); assert.equal(a.divs.length, 12); assert.equal(a.warn.length, 1);
    assert.match(P.secClean([...q(2016), ...q(2017), ...q(2018)], '2026-12-14').drop, /오래됨/);
    assert.match(P.secClean([['2012-03-31', 0.1458]], '2012-06-01').drop, /1분기뿐/);
    assert.match(P.secClean([...q(2024), ['2026-06-30', 1], ['2026-09-30', 1]], '2026-12-14').drop, /2분기뿐/);
  });

  t('삼성전자 1억 원 20년: C ≥ B ≥ A, 값이 모두 숫자', () => {
    const sim = E.simulate({ amount: 1e8, price: s.price, fx: 1, dps: s.ttmRegular, freq: s.freq, years: 20, priceGrowth: 0.03, divGrowth: 0.03, taxRate: 0.154, fractional: false, feePct: 0.00015, crash: { year: 3, pct: 0.3, divCutPct: 0, recoverYears: 2 } });
    const last = (k) => sim[k].rows[20].total;
    assert.equal(sim.C.rows.length, 21);
    assert.ok(last('C') >= last('B') && last('B') >= last('A'), `${last('A')} ${last('B')} ${last('C')}`);
    assert.ok([last('A'), last('B'), last('C')].every(Number.isFinite));
    console.log('   20년 뒤(원):', 'A', Math.round(last('A')).toLocaleString(), 'B', Math.round(last('B')).toLocaleString(), 'C', Math.round(last('C')).toLocaleString());
  });
  t('직접 넣은 주가로 요약하면 배당수익률이 그 주가 기준', () => {
    const s2 = E.summary(rec, 100000);
    near(s2.yieldPct, s.ttm / 100000 * 100);
  });
  t('미국 자료는 모두 이어진 8분기 이상, 1년 안의 최신 자료', () => {
    const dir = path.join(__dirname, '..', 'data');
    const ix = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
    for (const x of ix.list.filter((y) => y.market === 'US')) {
      const r = JSON.parse(fs.readFileSync(path.join(dir, x.sym + '.json'), 'utf8'));
      const c = P.secClean(r.divs, ix.builtAt.slice(0, 10));
      assert.equal(c.drop, null, x.sym); assert.equal(c.divs.length, r.divs.length, x.sym + ' 끊김');
    }
  });
  t('미국 회계 분기(52·53주)도 최근 12개월은 4분기만', () => {
    const dir = path.join(__dirname, '..', 'data');
    for (const s of ['AAPL', 'PEP']) {
      const f = path.join(dir, s + '.json'); if (!fs.existsSync(f)) continue;
      const r = JSON.parse(fs.readFileSync(f, 'utf8')), last4 = r.divs.slice(-4).reduce((x, d) => x + d[1], 0);
      near(E.summary(r, 100).ttm, last4);
    }
  });
  t('공개 자료에 메일 주소 없음', () => {
    const dir = path.join(__dirname, '..', 'data');
    for (const f of fs.readdirSync(dir)) assert.ok(!/[\w.+-]+@[\w-]+\.[\w.]+/.test(fs.readFileSync(path.join(dir, f), 'utf8')), f);
  });
  t('공개 자료에 야후·네이버 흔적 없음', () => {
    const dir = path.join(__dirname, '..', 'data');
    for (const f of fs.readdirSync(dir)) { const txt = fs.readFileSync(path.join(dir, f), 'utf8'); assert.ok(!/yahoo|naver/i.test(txt), f); }
  });
} else console.log('건너뜀: data/005930.json 없음 (node tools/build-data.mjs 먼저)');

{
  const RR = require('../js/rank-rules.js');
  t('순위 거르기: 우선주·스팩·작은 종목은 빼고 보통주는 남김', () => {
    const ok = { c: '033780', n: 'KT&G', px: 160000, dps: 6000, y: 3.75, mcap: 2e13, tv: 5e10, end: 'stock' };
    assert.equal(RR.krDrop(ok), null);
    assert.equal(RR.krDrop({ ...ok, c: '005935', n: '삼성전자우' }), '우선주');
    assert.equal(RR.krDrop({ ...ok, c: '019680', n: '대교우B' }), '우선주');
    assert.equal(RR.krDrop({ ...ok, n: '하나30호스팩' }), '스팩');
    assert.equal(RR.krDrop({ ...ok, mcap: 500e8 }), '시가총액 1,000억 원 미만');
    assert.equal(RR.krDrop({ ...ok, tv: 5e7 }), '하루 거래대금 1억 원 미만');
    assert.equal(RR.krDrop({ ...ok, dps: null }), '배당·가격 자료 없음');
    const us = { c: 'PEP', ne: 'PepsiCo Inc', px: 140, dps: 5.6, y: 4, mcap: 2e11, end: 'stock', ind: '음료' };
    assert.equal(RR.usDrop(us), null);
    for (const ne of ['Strategy 10 00 Perpetual Stride Prf Shs', 'Icahn Enterprises Units', 'Alphabet Dep Shs Repstg 1 20Th', 'Plains GP Holdings Limited Partner Inter'])
      assert.ok(RR.usDrop({ ...us, ne }), ne);
    assert.ok(RR.usDrop({ ...us, ind: '폐쇄형 펀드' }));
    assert.equal(RR.usDrop({ ...us, mcap: 1e9 }), '시가총액 20억 달러 미만');
  });
  t('순위: 특별배당은 늘 빼고, 리츠·새 배당은 켜고 끄기', () => {
    assert.equal(RR.spike(400, [0, 0, 0]), 'new');
    assert.equal(RR.spike(15010, [5500, 4000, 500]), 'up');
    assert.equal(RR.spike(4200, [2200, 2200, 2200]), false);
    assert.ok(RR.isReitKR('NH프라임리츠') && !RR.isReitKR('KT&G'));
    assert.ok(RR.isReitUS('특수 REITs') && !RR.isReitUS('은행'));
    const rows = [{ c: 'a', y: 9, reit: true }, { c: 'b', y: 8, spike: 'up' }, { c: 'c', y: 5 }, { c: 'd', y: 7 }, { c: 'e', y: 10, spike: 'irr' }, { c: 'f', y: 6, spike: 'new' }, { c: 'g', y: 11, spike: 'jump' }];
    assert.deepEqual(RR.rankRows(rows, {}).map((r) => r.c), ['d', 'c']);
    assert.deepEqual(RR.rankRows(rows, { reit: true, newDiv: true }).map((r) => r.c), ['a', 'd', 'f', 'c']);
    assert.deepEqual(RR.specials(rows).map((r) => r.c), ['g', 'e', 'b']);
  });
  t('순위: 야후 배당 기록으로 1년 횟수·합계·특별배당', () => {
    const now = Date.parse('2026-12-14T00:00:00Z'), d = (s, a) => ({ t: Date.parse(s), a });
    const q = [d('2025-11-10', 1), d('2026-02-10', 1), d('2026-05-10', 1), d('2026-08-10', 1), d('2026-11-10', 1.1)];
    const f = RR.yahooFacts(q, now);
    assert.equal(f.n12, 4); assert.equal(f.freq, 4); assert.equal(f.sum12, 4.1); assert.equal(f.irregular, false);
    assert.equal(RR.yahooFacts([...q, d('2026-12-01', 5)], now).irregular, true);
    assert.equal(RR.yahooFacts([], now).freq, null);
    assert.deepEqual(RR.compare(4200, 2400, 0.1), { diff: 0.75, ok: false });
    assert.deepEqual(RR.compare(206, 206, 0.1), { diff: 0, ok: true });
    assert.deepEqual(RR.compare(null, 2, 0.1), { diff: null, ok: null });
    // 그 전 1년과 견주기: 같은 횟수에 합이 2배 넘으면 jump, 30% 늘면 grow
    const prev = [d('2025-01-10', 1), d('2025-04-10', 1), d('2025-07-10', 1), d('2025-10-10', 1)];
    const cur = [d('2026-01-10', 3), d('2026-04-10', 3), d('2026-07-10', 3), d('2026-10-10', 3)];
    const g = RR.yahooFacts([...prev, ...cur], now);
    assert.equal(g.jump, true); assert.equal(g.grow, 2);
    assert.equal(RR.yahooFacts([...prev, ...cur.map((x) => ({ ...x, a: 1.3 }))], now).jump, false);
    assert.equal(RR.yahooFacts(cur, now).grow, null); // 그 전 1년 기록 없으면 비교 안 함
    const wk = Array.from({ length: 52 }, (_, i) => ({ t: now - i * 7 * 864e5, a: 0.1 }));
    assert.equal(RR.yahooFacts(wk, now).freq, 52);
    const pts = Array.from({ length: 13 }, (_, i) => ({ t: now - (12 - i) * 30.4 * 864e5, c: 100 - i * 4 }));
    assert.equal(RR.chg1y(pts, now), -0.48);
    // 1년 1번 주는 ETF: 작년 12월분과 올해 12월분이 둘 다 잡히면 안 됨(PDBC 2025-12-22·2026-12-03)
    const an = RR.yahooFacts([d('2024-12-23', 0.575), d('2025-12-22', 0.509), d('2026-12-03', 4.487)], Date.parse('2026-12-15T00:00:00Z'));
    assert.equal(an.n12, 1); assert.equal(an.sum12, 4.487); assert.equal(an.jump, true);
  });
  t('순위: ETF 종류와 높은 이유(자료로 아는 것만)', () => {
    assert.ok(RR.isLev('KODEX 레버리지') && RR.isLev('Direxion Daily Semiconductor Bear 3X ETF') && !RR.isLev('Schwab US Dividend Equity ETF'));
    assert.ok(RR.isCC('JPMorgan Nasdaq Equity Premium Income ETF') && RR.isCC('TIGER 미국배당+7%프리미엄다우존스') && RR.isCC('Global X NASDAQ 100 Covered Call ETF'));
    assert.ok(!RR.isCC('TIGER 미국배당다우존스'));
    assert.deepEqual(RR.reasons({ n: 'X', cc: true, freq: 12 }, 'usetf'), ['커버드콜 분배(옵션 판 돈, 원금 깎일 수 있음)', '매달 분배']);
    assert.deepEqual(RR.reasons({ n: '맥쿼리인프라', reit: false, freq: 2 }, 'kr'), []);
    assert.deepEqual(RR.reasons({ n: 'NH프라임리츠', reit: true }, 'kr'), ['리츠(이익 대부분 배당)']);
    assert.deepEqual(RR.reasons({ n: '○○홀딩스', chg: -0.4 }, 'kr'), ['지주회사(자회사 배당을 모아 나눔)', '주가 1년 40% 하락으로 배당률 올라감']);
    assert.deepEqual(RR.reasons({ n: 'A', dps: 1300, past: [1000, 900, 800] }, 'kr'), ['배당 늘림(+30%)']);
    assert.deepEqual(RR.reasons({ n: 'iShares 20+ Year Treasury Bond ETF' }, 'usetf'), ['채권 이자 분배']);
  });
  t('순위 자료 파일 모양(있으면)', () => {
    const f = path.join(__dirname, '..', 'data', 'rank.json');
    if (!fs.existsSync(f)) return;
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    for (const mk of ['kospi', 'kosdaq', 'nasdaq']) {
      assert.ok(Array.isArray(d[mk]) && RR.rankRows(d[mk], {}).length >= 30, mk + ' 순위 30개');
      for (const r of d[mk]) { assert.ok(r.c && r.n && r.y > 0 && r.dps > 0 && r.px > 0, mk + ' ' + r.c); assert.equal(mk === 'nasdaq' ? RR.usDrop(r) : RR.krDrop({ ...r, end: 'stock' }), null, r.c); assert.ok(Array.isArray(r.why), r.c + ' why'); }
    }
    for (const mk of ['kretf', 'usetf']) {
      assert.ok(Array.isArray(d[mk]) && RR.rankRows(d[mk], {}).length >= 30, mk + ' 순위 30개');
      for (const r of d[mk]) { assert.ok(r.c && r.n && r.y > 0 && r.px > 0 && r.aum > 0, mk + ' ' + r.c); assert.ok(Array.isArray(r.why), r.c + ' why'); }
      for (const r of d[mk].filter((x) => x.cc)) assert.ok(r.why[0].includes('원금 깎일 수 있음'), r.c);
    }
  });
}
console.log(`\n결과: 통과 ${pass}, 실패 ${fail}`);
process.exit(fail ? 1 : 0);
