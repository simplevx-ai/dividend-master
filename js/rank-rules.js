// 배당률 순위 거르기 규칙 — 자료 만들기(tools/build-rank.mjs)와 앱 화면이 같이 쓴다.
(function (root) {
  'use strict';
  const RULES = {
    kr: ['보통주만(우선주·ETF·ETN·스팩 뺌)', '시가총액 1,000억 원 이상', '하루 거래대금 1억 원 이상', '리츠는 따로 표시(켜야 순위에 들어감)',
      '특별배당으로 튄 종목은 뺌: 1년 배당이 지난 3년 가운데값의 2배를 넘으면 맨 아래 "빠진 종목"에 이유와 함께 적음',
      '지난 3년 배당이 없는 종목은 표시만 하고 켜야 순위에 들어감'],
    us: ['보통주만(우선주·예탁증서형 우선주·조합 지분(유닛)·폐쇄형 펀드 뺌)', '시가총액 20억 달러 이상', '리츠는 따로 표시(켜야 순위에 들어감)',
      '특별배당으로 튄 종목은 뺌: 지난 1년 배당 중 한 번이 나머지 가운데값의 2배를 넘거나, 지난 1년 합계가 그 전 1년의 2배를 넘으면(횟수가 같을 때) 맨 아래 "빠진 종목"에 적음'],
    kretf: ['국내 상장 ETF 중 순자산(시가총액) 1,000억 원 이상', '분배율 = 네이버의 최근 1년 분배율(TTM)', '1년 분배금 합·주기 = 야후 분배 기록(지난 1년)',
      '분배가 크게 튄 ETF(지난 1년 합이 그 전 1년의 2배 넘음, 한 번이 나머지의 2배 넘음)는 뺌', '레버리지·인버스·커버드콜은 표시함'],
    usetf: ['미국 상장 ETF 전체(나스닥·NYSE·NYSE Arca 등) 중 운용자산 10억 달러 이상', '분배율 = 야후 지난 1년 분배금 합 ÷ 지금 가격(없으면 네이버 값, 표시)',
      '분배가 크게 튄 ETF(지난 1년 합이 그 전 1년의 2배 넘음, 한 번이 나머지의 2배 넘음)는 뺌', '레버리지·인버스·커버드콜은 표시함'],
    why: ['"높은 이유"는 자료로 알 수 있는 것만 규칙으로 적음: 리츠·지주회사·매달/매주 배당·1년 주가 25% 넘게 하락·배당 30% 넘게 늘림·업종(해운·에너지)·ETF 종류(커버드콜·채권·우선주·MLP·BDC·원자재·리츠·배당주). 맞는 규칙이 없으면 비워 둠'],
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
    // 지난 1년: 마지막 배당에서 1년 거꾸로 세되, 배당 사이 간격의 절반만큼 줄여서 1년 1번 주는 곳이 작년 것까지 두 번 잡히지 않게 함
    const D = 864e5, all = (ev || []).filter((d) => d.a > 0 && d.t > now - 730 * D && d.t <= now + 7 * D).sort((x, z) => x.t - z.t);
    const gaps = all.slice(1).map((d, i) => d.t - all[i].t);
    const g = gaps.length ? median(gaps) : 365 * D, L = all.length ? all[all.length - 1].t : now;
    const start = Math.max(L - 365 * D + g / 2, now - 365 * D);
    const y = all.filter((d) => d.t > start);
    const n = y.length, sum = y.reduce((s, d) => s + d.a, 0);
    const freq = !n ? null : n >= 40 ? 52 : n >= 10 ? 12 : n === 5 ? 4 : n; // 날짜가 걸쳐서 5번 보이는 분기 배당 = 4번
    const irregular = n >= 3 && Math.max(...y.map((d) => d.a)) > 2 * median(y.map((d) => d.a));
    const p = all.filter((d) => d.t > start - 365 * D && d.t <= start);
    const sumPrev = p.reduce((s, d) => s + d.a, 0);
    // 그 전 1년과 횟수가 같을 때만 비교(새로 생긴 ETF·주기 바꾼 회사는 비교 안 함)
    const comparable = n > 0 && p.length === n && sumPrev > 0;
    return { n12: n, sum12: n ? Math.round(sum * 10000) / 10000 : null, freq, irregular,
      grow: comparable ? Math.round((sum / sumPrev - 1) * 1000) / 1000 : null, jump: comparable && sum > 2 * sumPrev };
  }
  // 월봉 종가 [{t, c}] → 1년 주가 변화(마지막 종가 ÷ 1년 전 무렵 종가 - 1)
  function chg1y(pts, now) {
    const ok = (pts || []).filter((p) => p.c > 0 && p.t <= now);
    if (ok.length < 10) return null;
    const last = ok[ok.length - 1], target = now - 365 * 864e5;
    const base = ok.reduce((b, p) => (Math.abs(p.t - target) < Math.abs(b.t - target) ? p : b), ok[0]);
    if (Math.abs(base.t - target) > 45 * 864e5) return null;
    return Math.round((last.c / base.c - 1) * 1000) / 1000;
  }
  // a(순위 자료 값)와 b(확인한 값)가 tol 비율 안이면 ok
  function compare(a, b, tol) {
    if (!(a > 0) || !(b > 0)) return { diff: null, ok: null };
    const diff = (a - b) / b;
    return { diff: Math.round(diff * 1000) / 1000, ok: Math.abs(diff) <= tol };
  }
  // 특별배당으로 튄 것('up' 국내 지난 3년 대비, 'irr' 한 번만 큼, 'jump' 1년 합이 전 1년의 2배)은 늘 뺌
  const isSpecial = (r) => r.spike === 'up' || r.spike === 'irr' || r.spike === 'jump';
  // 앱 화면 순위: 특별배당 뺌, 리츠·"지난 3년 배당 없음"은 켜고 끔, 배당률 높은 순
  function rankRows(rows, opt) {
    const o = opt || {};
    return (rows || []).filter((r) => !isSpecial(r) && (o.reit || !r.reit) && (o.newDiv || r.spike !== 'new')).sort((a, b) => b.y - a.y);
  }
  const specials = (rows) => (rows || []).filter(isSpecial).sort((a, b) => b.y - a.y);
  // ETF 종류 표시
  const isLev = (n) => /레버리지|인버스|곱버스|\b[23]X\b|-[123]X\b|ultra|leveraged|\bbull\b|\bbear\b|inverse|\bshort\b/i.test(n || '');
  const isCC = (n) => /커버드콜|프리미엄|위클리|옵션|covered call|premium income|option income|buywrite|buy-write|high income|target inc|income advantage|autocallable|yieldmax|weeklypay/i.test(n || '');
  // 배당이 높은 이유(자료로 판단할 수 있는 것만, 최대 2개). type: kr | us | kretf | usetf
  function reasons(r, type) {
    const out = [], etf = /etf$/.test(type), n = (r.n || '') + ' ' + (r.ne || '');
    if (etf) {
      if (r.cc) out.push('커버드콜 분배(옵션 판 돈, 원금 깎일 수 있음)');
      else if (r.lev) out.push('레버리지·인버스');
      else if (/채권|국채|회사채|단기채|bond|treasury|high yield|corporate|tips|bd\b|bd etf/i.test(n)) out.push('채권 이자 분배');
      else if (/preferred|우선주/i.test(n)) out.push('우선주 모음(높은 고정 배당)');
      else if (/\bmlp\b/i.test(n)) out.push('MLP 모음(높은 분배)');
      else if (/\bbdc\b/i.test(n)) out.push('BDC 모음(이익 대부분 분배)');
      else if (/commodity|\bcmd\b|원자재/i.test(n)) out.push('원자재 ETF(해마다 분배 크게 바뀜)');
      else if (/리츠|reit|부동산|real estate/i.test(n)) out.push('리츠 모음(이익 대부분 분배)');
      else if (/고배당|배당|dividend/i.test(n)) out.push('배당주 모음');
    } else {
      if (r.reit) out.push('리츠(이익 대부분 배당)');
      if (type === 'kr' && /홀딩스|지주/.test(r.n || '')) out.push('지주회사(자회사 배당을 모아 나눔)');
      if (type === 'us' && /\bbdc\b/i.test(n)) out.push('BDC(이익 대부분 배당)');
      if (type === 'us' && /해양|해운|탱커|오일|가스|석탄/.test(r.ind || '')) out.push('경기 따라 배당이 크게 바뀌는 업종');
      if (r.spike === 'new') out.push('지난 3년 배당 없음(새로 시작)');
    }
    if (r.freq === 52) out.push(etf ? '매주 분배' : '매주 배당');
    else if (r.freq === 12) out.push(etf ? '매달 분배' : '매달 배당');
    if (r.chg != null && r.chg <= -0.25) out.push(`주가 1년 ${Math.round(-r.chg * 100)}% 하락으로 ${etf ? '분배율' : '배당률'} 올라감`);
    const g = type === 'kr' ? (r.past && r.past[0] > 0 ? r.dps / r.past[0] - 1 : null) : r.grow;
    if (g != null && g >= 0.3) out.push(`${etf ? '분배' : '배당'} 늘림(+${Math.round(g * 100)}%)`);
    return out.slice(0, 2);
  }
  const api = { RULES, krDrop, usDrop, isReitKR, isReitUS, spike, yahooFacts, chg1y, compare, rankRows, specials, isSpecial, isLev, isCC, reasons, median };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RankRules = api;
})(typeof self !== 'undefined' ? self : this);
