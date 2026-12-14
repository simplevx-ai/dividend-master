/* 배당 마스터 계산 엔진 — 브라우저와 node 시험에서 같이 쓴다.
 * 실제 자료(배당 이력·주가)를 정리하는 함수와, 가정 숫자로 장기 복리를 계산하는 함수로 나뉜다.
 * 배당 재투자 방식은 DanMat/Divvy(MIT)의 생각을 따름: 지급일에 보유 주식 × 주당 배당 → 세금 떼고 남은 돈으로 같은 종목 재매수.
 */
(function (root) {
  'use strict';
  const E = {};

  const toDate = (s) => new Date(s + (s.length === 7 ? '-01' : '') + 'T00:00:00Z');
  const yearsBack = (s, n) => { const d = toDate(s); d.setUTCFullYear(d.getUTCFullYear() - n); return d; };
  const median = (a) => { if (!a.length) return 0; const b = a.slice().sort((x, y) => x - y); const h = b.length >> 1; return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2; };

  /** 특별 배당 찾기: 직전 정기 배당 4번의 가장 큰 값보다 2.5배 넘게 크고,
   *  다음 배당(있으면 최대 4번)의 가장 큰 값보다도 2.5배 넘게 크면 한 번만 튄 특별 배당으로 본다.
   *  (배당을 크게 올린 뒤 계속 그 수준이면 특별 배당이 아님) 정기 배당 추정값(regular)은 직전 정기 배당 4번의 가운데값. */
  E.markSpecials = function (divs) {
    const out = []; const prev = [];
    divs.forEach(([date, amount], i) => {
      const last = prev.slice(-4);
      const next = divs.slice(i + 1, i + 5).map((d) => d[1]);
      const special = last.length >= 2 && amount > Math.max(...last) * 2.5 && (!next.length || amount > Math.max(...next) * 2.5);
      out.push({ date, amount, special, regular: special ? median(last) : amount });
      if (!special) prev.push(amount);
    });
    return out;
  };

  /** 최근 12개월(asOf 기준) 배당 합계. regular=true 면 특별 배당 대신 정기 배당 추정값을 더함 */
  // days: 회계 분기 끝(52·53주 회계연도)은 날짜가 조금씩 밀려 1년 안에 5번이 들어올 수 있어 350일로 자름
  E.ttm = function (marked, asOf, regular, days) {
    const end = toDate(asOf), cut = days ? new Date(end.getTime() - days * 864e5) : yearsBack(asOf, 1);
    return marked.filter((d) => { const t = toDate(d.date); return t > cut && t <= end; }).reduce((s, d) => s + (regular ? d.regular : d.amount), 0);
  };

  /** 1년에 몇 번 주는지: 최근 2년 지급 횟수 ÷ 2 를 1·2·4·12 가운데 가까운 값으로 */
  E.frequency = function (divs, asOf) {
    const cut = yearsBack(asOf, 2), end = toDate(asOf);
    const n = divs.filter((d) => { const t = toDate(d[0] || d.date); return t > cut && t <= end; }).length / 2;
    if (n <= 0) return 0;
    return [1, 2, 4, 12].reduce((best, f) => (Math.abs(f - n) < Math.abs(best - n) ? f : best), 1);
  };

  /** 달력 연도별 배당 합계 [{year,total,regular,count}] */
  E.annual = function (marked, shiftDays) { // shiftDays: 1월 초로 넘어간 회계 분기를 앞 해로 넣으려고 그만큼 당겨서 해를 정함
    const m = new Map();
    for (const d of marked) {
      const y = shiftDays ? new Date(toDate(d.date).getTime() - shiftDays * 864e5).getUTCFullYear() : +d.date.slice(0, 4);
      const r = m.get(y) || { year: y, total: 0, regular: 0, count: 0 };
      r.total += d.amount; r.regular += d.regular; r.count += 1; m.set(y, r);
    }
    return [...m.values()].sort((a, b) => a.year - b.year);
  };

  /** 연평균 성장률. 시작·끝 값이 0 이하이면 null */
  E.cagr = function (start, end, years) {
    if (!(start > 0) || !(end > 0) || !(years > 0)) return null;
    return Math.pow(end / start, 1 / years) - 1;
  };

  /** 배당 성장률: 마지막으로 다 끝난 해(lastYear)와 n년 전의 정기 배당 합계로 계산 */
  E.divCagr = function (annual, lastYear, n) {
    const a = annual.find((r) => r.year === lastYear - n), b = annual.find((r) => r.year === lastYear);
    if (!a || !b) return null;
    return E.cagr(a.regular, b.regular, n);
  };

  /** 주가 연평균 변화율: 월봉 종가 [['YYYY-MM', close]] 마지막 값과 n년 전 같은 달 값 */
  E.priceCagr = function (months, n) {
    if (!months || months.length < 2) return null;
    const last = months[months.length - 1];
    const y = +last[0].slice(0, 4) - n, key = y + last[0].slice(4);
    const first = months.find((m) => m[0] === key);
    if (!first) return null;
    return E.cagr(first[1], last[1], n);
  };

  /** 종목 자료(rec) 한 장 요약 — 모두 실제 자료에서 계산한 값 */
  E.summary = function (rec, price) {
    // asOf: 자료 기준일(마지막 보고 기간 끝). price: 계산에 쓸 주가(직접 넣은 값이 있으면 그것)
    const asOf = rec.asOf || rec.priceDate || new Date().toISOString().slice(0, 10);
    if (price === undefined) price = rec.price;
    const marked = E.markSpecials(rec.divs || []);
    const ann = E.annual(marked, rec.divDateKind === 'fiscal' ? 10 : 0);
    const lastYear = asOf.slice(5, 10) === '12-31' ? +asOf.slice(0, 4) : +asOf.slice(0, 4) - 1; // 다 끝난 마지막 해
    const win = rec.divDateKind === 'fiscal' ? 350 : null;
    const ttm = E.ttm(marked, asOf, false, win), ttmRegular = E.ttm(marked, asOf, true, win);
    const freq = rec.payFreq || E.frequency(rec.divs || [], asOf); // payFreq: 회사 IR 기록의 실제 지급 횟수(자료가 분기 합계일 때)
    return {
      asOf, price, currency: rec.currency, marked, annual: ann, lastYear,
      ttm, ttmRegular, freq,
      yieldPct: price > 0 ? ttm / price * 100 : null,
      yieldRegularPct: price > 0 ? ttmRegular / price * 100 : null,
      specials: marked.filter((d) => d.special),
      divCagr5: E.divCagr(ann, lastYear, 5), divCagr10: E.divCagr(ann, lastYear, 10),
      priceCagr5: E.priceCagr(rec.months, 5), priceCagr10: E.priceCagr(rec.months, 10),
      firstDiv: marked.length ? marked[0].date : null,
    };
  };

  /** 지급 달인가: 1년 freq 번을 고르게 (12월 끝) */
  E.isPayMonth = function (m, freq) {
    if (!(freq > 0)) return false;
    const step = 12 / freq;
    return m % step === 0;
  };

  /** 주가 하락 시나리오 배수: crashYear 해 첫 달에 (1-pct) 로 떨어지고, recoverYears 동안 원래 흐름으로 돌아감(0이면 안 돌아감) */
  E.shockFactor = function (m, crash, pctKey) {
    if (!crash || !(crash.year > 0)) return 1;
    const pct = crash[pctKey] || 0;
    if (pct <= 0) return 1;
    const cm = (crash.year - 1) * 12 + 1;
    if (m < cm) return 1;
    const R = (crash.recoverYears || 0) * 12;
    const left = R > 0 ? Math.max(0, 1 - (m - cm) / R) : 1;
    return Math.pow(1 - pct, left);
  };

  /** 한 가지 시나리오 계산
   * p: { amount(원), price, fx(원/종목통화, 원화면 1), dps(연 주당배당, 종목통화), freq, years, priceGrowth, divGrowth, taxRate,
   *      fractional, feePct, reinvest, crash:{year,pct,divCutPct,recoverYears} }
   * 돌려줌: rows[0..years] 해마다 {year, price, dps, shares, cashLeft, value, cumGross, cumNet, yearNet, total} (돈은 원)
   */
  E.runOne = function (p) {
    const fx = p.fx > 0 ? p.fx : 1, fee = p.feePct || 0, unit = p.price * (1 + fee);
    const buy = (cash, price) => {
      const u = price * (1 + fee);
      const n = p.fractional ? cash / u : Math.floor(cash / u + 1e-9);
      return { n, left: Math.max(0, cash - n * u) };
    };
    let cash0 = p.amount / fx;
    const first = buy(cash0, p.price);
    let shares = first.n, cashLeft = first.left;
    let cumGross = 0, cumNet = 0, yearNet = 0;
    const krw = (v) => v * fx;
    const rows = [{ year: 0, price: p.price, dps: p.dps, shares, cashLeft: krw(cashLeft), value: krw(shares * p.price + cashLeft), cumGross: 0, cumNet: 0, yearNet: 0, total: krw(shares * p.price + cashLeft) }];
    const months = Math.round(p.years * 12);
    for (let m = 1; m <= months; m++) {
      const price = p.price * Math.pow(1 + p.priceGrowth, m / 12) * E.shockFactor(m, p.crash, 'pct');
      const dpsYear = p.dps * Math.pow(1 + p.divGrowth, Math.floor((m - 1) / 12)) * E.shockFactor(m, p.crash, 'divCutPct');
      if (E.isPayMonth(m, p.freq) && shares > 0) {
        const gross = shares * dpsYear / p.freq;
        const net = gross * (1 - p.taxRate);
        cumGross += gross; cumNet += net; yearNet += net;
        if (p.reinvest) { const b = buy(cashLeft + net, price); shares += b.n; cashLeft = b.left; }
      }
      if (m % 12 === 0) {
        const value = shares * price + cashLeft;
        rows.push({ year: m / 12, price, dps: dpsYear, shares, cashLeft: krw(cashLeft), value: krw(value), cumGross: krw(cumGross), cumNet: krw(cumNet), yearNet: krw(yearNet), total: krw(value + (p.reinvest ? 0 : cumNet)) });
        yearNet = 0;
      }
    }
    return { rows, unitCost: unit };
  };

  /** A·B·C 세 가지 비교
   * A 현금 수령(배당 그대로) / B 현금 수령 + 배당 성장 / C 세후 배당 재투자 + 배당 성장
   */
  E.simulate = function (p) {
    return {
      A: E.runOne({ ...p, divGrowth: 0, reinvest: false }),
      B: E.runOne({ ...p, reinvest: false }),
      C: E.runOne({ ...p, reinvest: true }),
    };
  };

  /** 배당금 계산기: 금액(원) 또는 주식 수로 1년 배당 */
  E.calc = function (p) {
    const fx = p.fx > 0 ? p.fx : 1;
    let shares = p.shares;
    if (!(shares > 0)) shares = p.fractional ? (p.amount / fx) / p.price : Math.floor((p.amount / fx) / p.price + 1e-9);
    const gross = shares * p.dps * fx, tax = gross * p.taxRate, net = gross - tax;
    return {
      shares, invested: shares * p.price * fx, gross, tax, net,
      perPayment: p.freq > 0 ? net / p.freq : 0, monthly: net / 12,
      overFinancialIncome: gross > 20000000, // 금융소득종합과세 기준(연 2천만 원) 넘는지
    };
  };

  /** DART 재무제표로 비율 계산: 영업이익률, 부채비율, ROE(지배, 평균 자본), 배당 지급 ÷ 영업현금흐름. 없으면 null */
  E.finRatios = function (fin) {
    const div = (a, b) => (a == null || b == null || !(b !== 0) ? null : a / b);
    return fin.map((f, i) => {
      const prev = fin[i - 1] && fin[i - 1].year === f.year - 1 ? fin[i - 1] : null;
      const eqAvg = prev && prev.equityOwner != null && f.equityOwner != null ? (prev.equityOwner + f.equityOwner) / 2 : f.equityOwner;
      return {
        year: f.year,
        opMargin: div(f.op, f.revenue),
        debtRatio: div(f.liabilities, f.equity),
        roe: div(f.netOwner != null ? f.netOwner : f.net, eqAvg),
        divToOcf: div(f.divPaid, f.ocf),
        revenueGrowth: prev ? div(f.revenue - prev.revenue, prev.revenue) : null,
      };
    });
  };


  // ---------- v0.5.0: 한눈에 보기·내가 살 가격 ----------
  const ymAdd = (y, m, k) => { const t = y * 12 + (m - 1) + k; return [Math.floor(t / 12), (t % 12) + 1]; };
  const ymStr = (y, m) => y + '-' + String(m).padStart(2, '0');

  const DAY = 864e5, YEAR = 365.25 * DAY, EDGE = 20 * DAY; // EDGE: 52·53주 회계 분기처럼 날짜가 조금씩 밀리는 것을 받아 주는 여유
  /** 최근 배당 변화(정기 배당만, 날짜로 자름): 마지막 배당일까지 1년 합계 vs 그 전 1년,
   *  마지막 배당 vs 1년 전 같은 때(±45일) 배당. 그 전 1년을 다 덮을 자료가 없으면 null */
  E.trend = function (marked) {
    const reg = marked.filter((d) => !d.special), end = reg.length ? toDate(reg[reg.length - 1].date).getTime() : 0;
    const sumIn = (a, b) => reg.filter((d) => { const t = toDate(d.date).getTime(); return t > a && t <= b; }).reduce((x, d) => x + d.amount, 0);
    const last = reg[reg.length - 1] || null;
    if (!last) return { ttmChange: null, lastChange: null, last: null, ago: null };
    const covered = toDate(reg[0].date).getTime() <= end - 2 * YEAR + EDGE + 120 * DAY;
    const now = sumIn(end - YEAR + EDGE, end), prev = covered ? sumIn(end - 2 * YEAR + EDGE, end - YEAR + EDGE) : 0;
    const want = toDate(last.date).getTime() - YEAR;
    const ago = reg.slice(0, -1).filter((d) => Math.abs(toDate(d.date).getTime() - want) <= 45 * DAY)
      .sort((x, y) => Math.abs(toDate(x.date).getTime() - want) - Math.abs(toDate(y.date).getTime() - want))[0] || null;
    return { ttmChange: prev > 0 ? now / prev - 1 : null, lastChange: ago && ago.amount > 0 ? last.amount / ago.amount - 1 : null, last, ago, now, prev };
  };

  /** 다음 지급 달 추정. today·asOf: 'YYYY-MM-DD'
   *  - 회사 IR 지급 기록(rec.pay): 이미 발표된 지급일이 있으면 그 날, 없으면 지급 달 순서대로 다음 달 → kind 'ir'
   *  - 그 밖: 자료 기준일 앞 1년에 배당 기준이 있던 달 순서대로 다음 기준 달.
   *    국내(DART)는 지급을 결산(12월)이면 다음 해 4월쯤, 나머지는 기준 뒤 1~2달로 어림 → kind 'kr'
   *    미국 SEC는 다음 회계 분기 끝 달만 → kind 'us' (지급일은 회사 공시로 확인) */
  E.nextPay = function (rec, today, asOf) {
    const ty = +today.slice(0, 4), tm = +today.slice(5, 7);
    const after = (y, m) => y > ty || (y === ty && m >= tm);
    const cycle = (months, from) => {
      let y = +from.slice(0, 4), m = +from.slice(5, 7);
      for (let i = 0; i < 40; i++) {
        const nx = months.find((x) => x > m); if (nx) m = nx; else { y += 1; m = months[0]; }
        if (after(y, m)) return [y, m];
      }
      return null;
    };
    if (rec.pay && rec.pay.months && rec.pay.months.length) {
      const known = (rec.pay.recent || []).find((d) => d >= today); // 회사가 이미 발표한 지급일
      if (known) return { kind: 'ir', pay: known.slice(0, 7), payDay: rec.pay.approx ? null : known, known: true, months: rec.pay.months, approx: rec.pay.approx };
      const c = cycle(rec.pay.months, rec.pay.last);
      return c && { kind: 'ir', pay: ymStr(c[0], c[1]), months: rec.pay.months, approx: rec.pay.approx };
    }
    const divs = rec.divs || []; if (!divs.length) return null;
    const end = toDate(asOf || divs[divs.length - 1][0]).getTime();
    const months = [...new Set(divs.filter((d) => toDate(d[0]).getTime() > end - YEAR + EDGE && toDate(d[0]).getTime() <= end).map((d) => +d[0].slice(5, 7)))].sort((a, b) => a - b);
    if (!months.length) return null;
    const c = cycle(months, divs[divs.length - 1][0]); if (!c) return null;
    const [y, m] = c;
    if (rec.market === 'KR') {
      const [py, pm] = m === 12 ? [y + 1, 4] : ymAdd(y, m, 1);
      const [qy, qm] = m === 12 ? [y + 1, 4] : ymAdd(y, m, 2);
      return { kind: 'kr', record: ymStr(y, m), payFrom: ymStr(py, pm), payTo: ymStr(qy, qm), months };
    }
    return { kind: 'us', record: ymStr(y, m), months };
  };

  /** 5·10년 성장률이 없을 때(자료가 짧은 종목) 쓸 짧은 기간 성장률: 3년, 안 되면 2년.
   *  시작·끝 해 모두 지급 횟수가 freq 이상인(다 찬) 해일 때만 */
  E.divCagrShort = function (annual, lastYear, freq) {
    for (const n of [3, 2]) {
      const a = annual.find((r) => r.year === lastYear - n), b = annual.find((r) => r.year === lastYear);
      if (a && b && a.count >= freq && b.count >= freq) { const g = E.cagr(a.regular, b.regular, n); if (g != null) return { g, n }; }
    }
    return null;
  };

  /** 공공데이터포털 주식시세 응답에서 그 종목의 가장 최근 종가 → {price, date:'YYYY-MM-DD'} 또는 null */
  // 토스 개인 통로 가격이 얼마나 새것인지(통로가 받은 시각 at 기준, 한국 시간).
  // fresh = 30분 안, close = 오늘 15:20 뒤 받은 값이고 지금은 장 끝남(15:30 뒤), old = 그 밖(통로 멈춤·지난날)
  E.tossAge = function (at, nowMs) {
    let ms = typeof at === 'number' ? (at < 1e12 ? at * 1000 : at) : Date.parse(at);
    if (!isFinite(ms)) return null;
    const k = (x) => new Date(x + 9 * 3600e3).toISOString();
    const kt = k(ms), kn = k(nowMs), day = kt.slice(0, 10), hm = kt.slice(11, 16), age = (nowMs - ms) / 6e4;
    const kind = age <= 30 ? 'fresh' : day === kn.slice(0, 10) && hm >= '15:20' && kn.slice(11, 16) >= '15:30' ? 'close' : 'old';
    return { kind, day, hm, ageMin: Math.round(age) };
  };

  // ISO 시각 → 한국 시간 {day:'YYYY-MM-DD', hm:'HH:MM'}
  E.kst = function (t) {
    const ms = typeof t === 'number' ? (t < 1e12 ? t * 1000 : t) : Date.parse(t);
    if (!isFinite(ms)) return null;
    const s = new Date(ms + 9 * 3600e3).toISOString();
    return { day: s.slice(0, 10), hm: s.slice(11, 16) };
  };
  // 야후 기호: 국내는 코스피 .KS 먼저 코스닥 .KQ, 미국 BRK.B → BRK-B
  E.yahooSyms = function (sym, market) { return market === 'KR' ? [sym + '.KS', sym + '.KQ'] : [String(sym).replace(/\./g, '-')]; };
  // 야후 후보(.KS/.KQ 등) 중 가장 최근 거래 시각 값. 10일 넘은 값은 버림(야후가 없는 기호에 옛 값을 줄 때가 있음)
  E.pickYahoo = function (list, nowMs) {
    const ok = (list || []).filter((v) => v && v.p > 0 && isFinite(Date.parse(v.t)) && nowMs - Date.parse(v.t) < 10 * 864e5);
    return ok.sort((a, b) => Date.parse(b.t) - Date.parse(a.t))[0] || null;
  };
  // 받은 가격이 말이 되는지: 0보다 크고, 참고 가격이 있으면 그 1/5~5배 안
  E.priceSane = function (p, ref) { return typeof p === 'number' && isFinite(p) && p > 0 && (!(ref > 0) || (p / ref > 0.2 && p / ref < 5)); };

  E.krPick = function (j, code) {
    const body = j && j.response && j.response.body, it = body && body.items && body.items.item;
    const arr = Array.isArray(it) ? it : it ? [it] : [];
    const rows = arr.filter((x) => String(x.srtnCd || '').replace(/^A/, '') === code && +x.clpr > 0 && /^\d{8}$/.test(String(x.basDt)));
    if (!rows.length) return null;
    const r = rows.sort((a, b) => (String(a.basDt) < String(b.basDt) ? 1 : -1))[0], d = String(r.basDt);
    return { price: +r.clpr, date: d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8) };
  };

  /** 원금 회수 햇수: 투자금 ÷ 해마다 받는 세후 배당(성장률 g). 100년 넘으면 null */
  E.paybackYears = function (invested, netYear, g) {
    if (!(invested > 0) || !(netYear > 0)) return null;
    g = g || 0; let cum = 0;
    for (let k = 1; k <= 100; k++) {
      const y = netYear * Math.pow(1 + g, k - 1);
      if (cum + y >= invested) return k - 1 + (invested - cum) / y;
      cum += y;
    }
    return null;
  };

  /** 내가 살 가격 계산
   * p: { price(내 매수가, 종목 통화), dps(1주 1년 배당, 종목 통화), fx(원/통화, 원화면 1), taxRate, freq,
   *      shares 또는 amount(원), fractional }
   */
  E.buy = function (p) {
    const fx = p.fx > 0 ? p.fx : 1;
    let shares = p.shares;
    if (!(shares > 0)) shares = p.price > 0 ? (p.fractional ? (p.amount / fx) / p.price : Math.floor((p.amount / fx) / p.price + 1e-9)) : 0;
    const invested = shares * p.price * fx, grossYear = shares * p.dps * fx, netYear = grossYear * (1 - p.taxRate);
    return {
      shares, invested, grossYear, netYear, tax: grossYear - netYear,
      monthly: netYear / 12, perPay: p.freq > 0 ? netYear / p.freq : null,
      yieldGross: p.price > 0 ? p.dps / p.price : null, yieldNet: p.price > 0 ? p.dps * (1 - p.taxRate) / p.price : null,
      overFinancialIncome: grossYear > 20000000,
    };
  };

  /** 원하는 한 달 세후 배당(원)을 받으려면 몇 주·얼마 */
  E.needFor = function (monthlyNet, p) {
    const fx = p.fx > 0 ? p.fx : 1, perShare = p.dps * fx * (1 - p.taxRate);
    if (!(monthlyNet > 0) || !(perShare > 0) || !(p.price > 0)) return null;
    let shares = monthlyNet * 12 / perShare;
    if (!p.fractional) shares = Math.ceil(shares - 1e-9);
    return { shares, amount: shares * p.price * fx };
  };

  /** 배당률 y(0.05=5%)를 원하면 1주 얼마 이하에 사야 하나(세전 배당 기준) */
  E.maxPriceFor = (y, dps) => (y > 0 && dps > 0 ? dps / y : null);

  /** 미래 추정 성장률: 기본 = 과거 5년(없으면 10년, 둘 다 없으면 short={g,n} 짧은 기간) 배당 성장률, 보수 = 5·10년 중 낮은 값의 절반(0 이하면 그대로).
   *  너무 큰 값은 -20%~15%로 자름(capped=true) */
  E.growthCases = function (g5, g10, short) {
    const have = [g5, g10].filter((g) => g != null && isFinite(g));
    if (!have.length) {
      if (!short) return null;
      const c = Math.max(-0.2, Math.min(0.15, short.g));
      return { basic: c, conservative: c > 0 ? c / 2 : c, capped: c !== short.g, from: short.n };
    }
    const clip = (g) => Math.max(-0.2, Math.min(0.15, g));
    const basicRaw = g5 != null && isFinite(g5) ? g5 : g10, low = Math.min(...have);
    const basic = clip(basicRaw), conservative = clip(low > 0 ? low / 2 : low);
    return { basic, conservative, capped: basic !== basicRaw, from: g5 != null && isFinite(g5) ? 5 : 10 };
  };

  /** n년 뒤 내 매수가 배당률(추정): 지금 배당이 해마다 g씩 바뀐다고 볼 때 */
  E.futureYoc = (dps, price, g, n) => (price > 0 && dps > 0 ? dps * Math.pow(1 + g, n) / price : null);

  if (typeof module !== 'undefined' && module.exports) module.exports = E; else root.Engine = E;
})(typeof self !== 'undefined' ? self : this);
