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

// 실제 자료로 시험
const samsungFile = path.join(__dirname, '..', 'data', '005930.KS.json');
if (fs.existsSync(samsungFile)) {
  const rec = JSON.parse(fs.readFileSync(samsungFile, 'utf8'));
  const s = E.summary(rec);
  t(`삼성전자 실제 자료: 12개월 배당 ${Math.round(s.ttm)}원 = 네이버 ${rec.naver && rec.naver.dps}원, 분기 배당`, () => {
    assert.equal(Math.round(s.ttm), rec.naver.dps);
    assert.equal(s.freq, 4);
    assert.ok(s.specials.length >= 1, '특별 배당을 찾아야 함');
    assert.ok(s.ttmRegular < s.ttm);
  });
  if (rec.dart) t(`삼성전자 DART 주당배당금 ${rec.dart.dividends.length}년이 야후 연도 합계와 모두 일치`, () => {
    assert.ok(rec.dart.dividends.length >= 5);
    assert.ok(rec.dart.dividends.every((r) => r.match === true), rec.dart.dividends.filter((r) => !r.match).map((r) => r.year).join(','));
    assert.ok(rec.dart.financials.length >= 5 && rec.dart.financials.every((f) => f.revenue > 0));
  });
  t('삼성전자 1억 원 20년: C ≥ B ≥ A, 값이 모두 숫자', () => {
    const sim = E.simulate({ amount: 1e8, price: s.price, fx: 1, dps: s.ttmRegular, freq: s.freq, years: 20, priceGrowth: 0.03, divGrowth: 0.03, taxRate: 0.154, fractional: false, feePct: 0.00015, crash: { year: 3, pct: 0.3, divCutPct: 0, recoverYears: 2 } });
    const last = (k) => sim[k].rows[20].total;
    assert.equal(sim.C.rows.length, 21);
    assert.ok(last('C') >= last('B') && last('B') >= last('A'), `${last('A')} ${last('B')} ${last('C')}`);
    assert.ok([last('A'), last('B'), last('C')].every(Number.isFinite));
    console.log('   20년 뒤(원):', 'A', Math.round(last('A')).toLocaleString(), 'B', Math.round(last('B')).toLocaleString(), 'C', Math.round(last('C')).toLocaleString());
  });
} else console.log('건너뜀: data/005930.KS.json 없음 (node tools/build-data.mjs 먼저)');

console.log(`\n결과: 통과 ${pass}, 실패 ${fail}`);
process.exit(fail ? 1 : 0);
