// 배당률 순위 거르기 규칙 — 자료 만들기(tools/build-rank.mjs)와 앱 화면이 같이 쓴다.
(function (root) {
  'use strict';
  const RULES = {
    kr: ['보통주만(우선주·ETF·ETN·스팩 뺌)', '시가총액 1,000억 원 이상', '하루 거래대금 1억 원 이상', '리츠는 따로 표시(켜야 순위에 들어감)',
      '지난 3년보다 배당이 2배 넘게 많거나 지난 3년 배당이 없으면 "튄 배당"으로 표시(켜야 순위에 들어감)'],
    us: ['보통주만(우선주·예탁증서형 우선주·조합 지분(유닛)·폐쇄형 펀드 뺌)', '시가총액 20억 달러 이상', '리츠는 따로 표시(켜야 순위에 들어감)',
      '지난 1년 배당 중 한 번이 다른 때의 2배가 넘으면 "튄 배당(특별배당 포함 가능)"으로 표시(켜야 순위에 들어감)'],
  };
  const median = (a) => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const has = (r) => r.dps > 0 && r.y > 0 && r.px > 0;

  function krDrop(r) {
    if (r.end && r.end !== 'stock') return 'ETF·ETN 등';
    if (!/0$/.test(r.c) || /우[A-C]?$|우\(전환\)$/.test(r.n)) return '우선주';
    if (/스팩|SPAC/i.test(r.n)) return '스팩';
    if (!has(r)) return '배당·가격 자료 없음';
    if (r.mcap == null) return '시가총액 자료 없음';
    if (r.mcap < 1000e8) return '시가총액 1,000억 원 미만';
    if (!(r.tv >= 1e8)) return '하루 거래대금 1억 원 미만';
    return null;
  }
  const US_NOT_COMMON = /\bunits?\b|preferred|\bpref\b|\bprf\b|\bpfd\b|perpetual|depositary|\bdep shs\b|\bds\b|\bnotes?\b|warrants?|\brights\b|limited partner|closed fu|\bfund\b|cumulative|redeemable/i;
  function usDrop(r) {
    if (r.end && r.end !== 'stock') return 'ETF 등';
    if (US_NOT_COMMON.test(r.ne || '')) return '우선주·채권형·조합 지분(유닛)·펀드';
    if (r.ind && /폐쇄형 펀드/.test(r.ind)) return '우선주·채권형·조합 지분(유닛)·펀드';
    if (!has(r)) return '배당·가격 자료 없음';
    if (!(r.mcap >= 2e9)) return '시가총액 20억 달러 미만';
    return null;
  }
  const isReitKR = (n) => /리츠|REIT/i.test(n || '');
  const isReitUS = (ind) => /REIT|리츠/i.test(ind || '');
  // 국내: 네이버의 지난 3년 배당(past)과 비교. 'new' = 지난 3년 배당 없음, 'up' = 지난 3년 가운데값의 2배 넘음
  function spike(dps, past) {
    const prev = (past || []).filter((v) => v > 0);
    if (!prev.length) return 'new';
    return dps > 2 * median(prev) ? 'up' : false;
  }
  // 야후 배당 기록 → 지난 1년(365일) 횟수·합계, 한 번이 나머지 가운데값의 2배 넘으면 irregular
  function yahooFacts(ev, now) {
    const y = (ev || []).filter((d) => d.t > now - 365 * 864e5 && d.t <= now + 7 * 864e5 && d.a > 0);
    const n = y.length, sum = y.reduce((s, d) => s + d.a, 0);
    const freq = !n ? null : n >= 10 ? 12 : n === 5 ? 4 : n; // 날짜가 걸쳐서 5번 보이는 분기 배당 = 4번
    const irregular = n >= 3 && Math.max(...y.map((d) => d.a)) > 2 * median(y.map((d) => d.a));
    return { n12: n, sum12: n ? Math.round(sum * 10000) / 10000 : null, freq, irregular };
  }
  // a(순위 자료 값)와 b(확인한 값)가 tol 비율 안이면 ok
  function compare(a, b, tol) {
    if (!(a > 0) || !(b > 0)) return { diff: null, ok: null };
    const diff = (a - b) / b;
    return { diff: Math.round(diff * 1000) / 1000, ok: Math.abs(diff) <= tol };
  }
  // 앱 화면 순위: 리츠·튄 배당 켜고 끔, 배당률 높은 순
  function rankRows(rows, opt) {
    const o = opt || {};
    return (rows || []).filter((r) => (o.reit || !r.reit) && (o.spike || !r.spike)).sort((a, b) => b.y - a.y);
  }
  const api = { RULES, krDrop, usDrop, isReitKR, isReitUS, spike, yahooFacts, compare, rankRows, median };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RankRules = api;
})(typeof self !== 'undefined' ? self : this);
