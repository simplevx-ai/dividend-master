/**
 * 배당 마스터 공개 시세 중계 (키 없음, 누구나 읽기)
 * 브라우저에서 막히는(CORS) 네이버·야후 시세를 대신 받아 JSON으로 돌려줌. 같은 요청은 60초 저장본을 씀.
 *   ?a=q&kr=005930,033780      네이버 국내 현재가(가격·거래 시각·장 상태)
 *   ?a=q&y=KO,005930.KS        야후 현재가(가격·거래 시각·통화)
 *   (둘 다 한 번에 넣어도 됨, 각각 최대 20개)
 * 배포: 배포 > 새 배포 > 웹 앱, 실행: 나, 액세스: 모든 사용자
 * 비밀값 없음. 사장님 토스 개인 통로와는 다른 스크립트입니다.
 */
var VERSION = 1;
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';

function doGet(e) {
  var p = (e && e.parameter) || {}, out;
  try {
    if (p.a !== 'q') throw new Error('a=q 만 받습니다');
    out = { ok: true, v: VERSION, at: new Date().toISOString(), kr: p.kr ? naver_(list_(p.kr, /^\d{6}$/)) : {}, y: p.y ? yahoo_(list_(p.y, /^[A-Z0-9.\-^=]{1,15}$/)) : {} };
  } catch (err) { out = { ok: false, v: VERSION, error: String(err && err.message || err) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function list_(s, re) {
  return String(s).toUpperCase().split(',').map(function (x) { return x.trim(); }).filter(function (x) { return re.test(x); }).slice(0, 20);
}
function num_(v) { var n = Number(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : null; }

function naver_(codes) {
  if (!codes.length) return {};
  var cache = CacheService.getScriptCache(), key = 'n' + codes.join(','), hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  var r = UrlFetchApp.fetch('https://polling.finance.naver.com/api/realtime/domestic/stock/' + codes.join(','),
    { muteHttpExceptions: true, headers: { 'User-Agent': UA, Referer: 'https://m.stock.naver.com/' } });
  if (r.getResponseCode() !== 200) throw new Error('네이버 응답 ' + r.getResponseCode());
  var out = {};
  (JSON.parse(r.getContentText('UTF-8')).datas || []).forEach(function (d) {
    var p = num_(d.closePrice);
    if (p > 0) out[d.itemCode] = { p: p, t: d.localTradedAt || '', st: d.marketStatus || '' };
  });
  cache.put(key, JSON.stringify(out), 60);
  return out;
}

function yahoo_(syms) {
  if (!syms.length) return {};
  var cache = CacheService.getScriptCache(), out = {}, need = [];
  syms.forEach(function (s) { var hit = cache.get('y' + s); if (hit) out[s] = JSON.parse(hit); else need.push(s); });
  if (need.length) {
    // 브라우저 흉내 헤더를 붙이면 야후가 429로 막아서 헤더 없이 부름
    var rs = UrlFetchApp.fetchAll(need.map(function (s) {
      return { url: 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(s) + '?range=1d&interval=1d', muteHttpExceptions: true };
    }));
    rs.forEach(function (r, i) {
      if (r.getResponseCode() !== 200) return;
      try {
        var m = JSON.parse(r.getContentText()).chart.result[0].meta;
        if (m && m.regularMarketPrice > 0) {
          var v = { p: m.regularMarketPrice, t: m.regularMarketTime ? new Date(m.regularMarketTime * 1000).toISOString() : '', cur: m.currency || '' };
          out[need[i]] = v; cache.put('y' + need[i], JSON.stringify(v), 60);
        }
      } catch (e) { /* 이 종목은 건너뜀 */ }
    });
  }
  return out;
}
