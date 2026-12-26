/* 배당 마스터 화면 */
(function () {
  'use strict';
  const APP_VERSION = '0.7.6';
  const E = window.Engine;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // px: 지금 1주 가격, pxKind: dart(DART 역산 참고 가격) | av(알파밴티지) | krx(공공데이터포털) | toss(토스 개인 통로) | naver | yahoo | input(직접) | none
  // buyPx: "내가 살 1주 가격"(null 이면 지금 가격을 따라감)
  const state = { index: null, rec: null, sum: null, n: 0, px: null, pxKind: 'none', pxDate: null, pxTime: null, buyPx: null, help: '' };
  const QUICK = ['005930', '033780', '105560', '017670', 'O', 'KO'];
  const COLORS = { A: '#8a94a6', B: '#7c5cd6', C: '#0f9d8a' };
  const AV_KEY = 'dm-avkey', KR_KEY = 'dm-krkey', RELAY_URL = 'dm-relay', RELAY_KEY = 'dm-relaykey';
  const RELAY_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/, RK_RE = /^[A-Za-z0-9_-]{24,64}$/;
  const PUBLIC_URL = 'https://simplevx-ai.github.io/dividend-master/';
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 6000); }

  // 바탕화면 vbs·QR이 연 주소(#avkey=…&relay=…&rk=…)에서 알파밴티지 키·토스 통로를 받아 이 기기에 저장하고,
  // 주소에서는 바로 지움. 키·열쇠 전체는 화면·콘솔·오류 어디에도 찍지 않음(알파밴티지 끝 4자리만).
  (function takeKeysFromHash() {
    const h = location.hash.replace(/^#/, '');
    if (!/(^|&)(avkey|relay|rk)=/.test(h)) return;
    const p = {};
    h.split('&').forEach((s) => { const i = s.indexOf('='); if (i > 0) { let v = ''; try { v = decodeURIComponent(s.slice(i + 1)).trim(); } catch (e) { v = ''; } p[s.slice(0, i)] = v; } });
    history.replaceState(null, '', location.pathname + location.search);
    const msg = []; let good = false;
    if ('avkey' in p) {
      if (/^[A-Za-z0-9]{8,40}$/.test(p.avkey)) {
        localStorage.setItem(AV_KEY, p.avkey); good = true;
        Object.keys(localStorage).filter((k) => k.startsWith('dm-avq-')).forEach((k) => localStorage.removeItem(k));
        msg.push(`알파밴티지 키 저장됨(끝 ${p.avkey.slice(-4)})`);
      } else msg.push('알파밴티지 키 모양이 맞지 않아 저장하지 않았습니다');
    }
    if ('relay' in p || 'rk' in p) {
      if (RELAY_RE.test(p.relay || '') && RK_RE.test(p.rk || '')) { localStorage.setItem(RELAY_URL, p.relay); localStorage.setItem(RELAY_KEY, p.rk); good = true; msg.push('토스 개인 통로 연결됨'); }
      else msg.push('통로 주소·열쇠 모양이 맞지 않아 저장하지 않았습니다');
    }
    setTimeout(() => toast(msg.join(' · ') + (good ? ' — 이 기기에서는 다시 넣지 않아도 됩니다.' : '')), 300);
  })();

  // ---------- 숫자 모양 ----------
  const num = (v, d = 0) => (v == null || !isFinite(v) ? '데이터 없음' : v.toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const pct = (v, d = 1) => (v == null || !isFinite(v) ? '데이터 없음' : (v * 100).toFixed(d) + '%');
  function won(v) {
    if (v == null || !isFinite(v)) return '데이터 없음';
    const s = v < 0 ? '-' : ''; v = Math.abs(Math.round(v));
    const eok = Math.floor(v / 1e8), man = Math.floor((v % 1e8) / 1e4), rest = v % 1e4;
    if (eok) return s + eok.toLocaleString() + '억' + (man ? ' ' + man.toLocaleString() + '만' : '') + ' 원';
    if (man) return s + man.toLocaleString() + '만' + (rest && v < 1e6 ? ' ' + rest.toLocaleString() : '') + ' 원';
    return s + rest.toLocaleString() + ' 원';
  }
  const wonShort = (v) => (v >= 1e8 ? +(v / 1e8).toFixed(2) + '억' : v >= 1e4 ? Math.round(v / 1e4).toLocaleString() + '만' : Math.round(v).toLocaleString());
  const money = (v, cur) => (v == null || !isFinite(v) ? '데이터 없음' : cur === 'KRW' ? num(v) + '원' : '$' + num(v, v < 10 ? 3 : 2));
  const parseNum = (s) => Number(String(s).replace(/[^\d.-]/g, '')) || 0;
  const updown = (a, b) => (!(a > 0) || !(b > 0) || a === b ? '<span class="flat">-</span>' : a > b ? `<span class="up">▲ ${((a / b - 1) * 100).toFixed(1)}%</span>` : `<span class="down">▼ ${((1 - a / b) * 100).toFixed(1)}%</span>`);
  const chg = (r) => (r == null ? '<span class="flat">데이터 없음</span>' : Math.abs(r) < 0.005 ? '<span class="flat">그대로</span>' : r > 0 ? `<span class="up">▲ ${(r * 100).toFixed(1)}%</span>` : `<span class="down">▼ ${(-r * 100).toFixed(1)}%</span>`);
  const ymWord = (ym) => (ym ? `${ym.slice(0, 4)}년 ${+ym.slice(5, 7)}월` : '데이터 없음');
  const fileOf = (sym) => 'data/' + sym.replace(/[^A-Za-z0-9.]/g, '_') + '.json';
  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  const hhmm = (t) => (t ? new Date(t) : new Date()).toTimeString().slice(0, 5);
  const isKR = () => !!state.rec && state.rec.currency === 'KRW';
  const fxRate = () => (isKR() ? 1 : state.index && state.index.fx ? state.index.fx.rate : 0); // 종목 목록을 못 받았어도 직접 입력은 되게
  const pxText = (v) => (v ? (isKR() ? Math.round(v).toLocaleString('ko-KR') : String(v)) : '');
  const PXTAG = { dart: ['calc', '참고'], av: ['real', '실제'], krx: ['real', '실제'], toss: ['real', '실제'], naver: ['real', '실제'], yahoo: ['real', '실제'], rank: ['calc', '참고'], input: ['input', '입력'], none: ['input', '입력'] };
  const SRC = { toss: '토스 개인 통로', naver: '네이버', yahoo: '야후', krx: '공공데이터포털', av: '알파밴티지' };
  const dayWord = (k) => `${+k.day.slice(5, 7)}월 ${+k.day.slice(8, 10)}일 ${k.hm}`;
  const tossAge = () => (state.pxKind === 'toss' ? E.tossAge(state.pxDate, Date.now()) : null);
  // 이 가격을 부르는 말: 참고 가격 / 지난 가격 / 지금 가격
  const pxWord = () => { const a = tossAge(); return state.pxKind === 'dart' || state.pxKind === 'rank' ? '참고 가격' : a && a.kind === 'old' ? '지난 가격' : '지금 가격'; };
  const pxIsRef = () => state.pxKind === 'dart' || state.pxKind === 'rank' || (tossAge() || {}).kind === 'old';
  function pxLabel() {
    const r = state.rec, at = state.pxTime ? ` · ${state.pxTime}에 받음` : '', ta = tossAge();
    if (ta) return ta.kind === 'fresh' ? `오늘 가격(토스, ${ta.hm} 기준) · 내 개인 통로`
      : ta.kind === 'close' ? `오늘 장 마감 가격(토스, ${ta.hm} 기준) · 내 개인 통로`
        : `지난 가격(토스, ${+ta.day.slice(5, 7)}월 ${+ta.day.slice(8, 10)}일 ${ta.hm} 기준) — 지금 가격 아님, 통로가 멈췄거나 장이 쉬는 중`;
    const m = state.pxMeta || {}, k = m.t ? E.kst(m.t) : null, got = state.pxTime ? ` · ${state.pxTime}에 받음` : '';
    if (state.pxKind === 'naver') return `네이버 ${m.st === 'OPEN' ? '장중 가격' : m.st === 'CLOSE' ? '장 마감 가격' : '현재가'}${k ? ` (${dayWord(k)} 거래)` : ''}${got}`;
    if (state.pxKind === 'yahoo') return `야후 마지막 거래가${k ? ` (${dayWord(k)} 한국 시간)` : ''}${got}`;
    return {
      rank: `배당률 순위 자료 가격(${rankTime(state.pxDate)} 기준) — 지금 가격 아님`,
      dart: `DART 시가배당률로 거꾸로 계산한 ${r.priceDate} 무렵 값 — 지금 가격 아님`,
      av: `알파밴티지 ${state.pxDate} 마지막 거래가(내 키, 실시간 아님)${at}`,
      krx: `공공데이터포털(금융위원회) ${state.pxDate} 종가(내 키, 하루 늦음)${at}`,
      input: `직접 넣은 가격${state.pxTime ? ' · ' + state.pxTime : ''}`,
      none: '키를 넣거나 가격을 직접 넣으면 나옵니다',
    }[state.pxKind];
  }
  const buyPx = () => (state.buyPx > 0 ? state.buyPx : state.px);

  // ---------- 자료 받기 ----------
  const whyFail = (e) => (e instanceof SyntaxError ? '받은 자료가 깨졌습니다' : e.message);
  const keep = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* 저장 공간이 차도 화면은 그대로 */ } };
  async function loadIndex() {
    const r = await fetch('data/index.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('응답 ' + r.status);
    state.index = await r.json();
    $('builtAt').textContent = state.index.builtAt ? state.index.builtAt.slice(0, 16).replace('T', ' ') + ' (UTC)' : '-';
    $('quick').innerHTML = QUICK.map((s) => state.index.list.find((x) => x.sym === s)).filter(Boolean)
      .map((x) => `<button class="chip" data-sym="${esc(x.sym)}">${esc(x.name)}</button>`).join('')
      + '<button class="chip" data-manual="1">✏️ 직접 입력</button>';
  }
  function recompute() {
    const r = state.rec;
    if (r.manual) {
      const dps = parseNum($('mDps').value), freq = +$('mFreq').value, price = state.px;
      state.sum = { asOf: today(), price, currency: r.currency, marked: [], annual: [], lastYear: +today().slice(0, 4) - 1, ttm: dps, ttmRegular: dps, freq,
        yieldPct: price > 0 ? dps / price * 100 : null, yieldRegularPct: price > 0 ? dps / price * 100 : null, specials: [], divCagr5: null, divCagr10: null, priceCagr5: null, priceCagr10: null, firstDiv: null };
      state.n = freq;
    } else {
      state.sum = E.summary(r, state.px);
      state.n = E.frequency(r.divs || [], state.sum.asOf); // 자료 간격으로 센 1년 횟수
    }
  }
  function setPrice(px, kind, date, t) {
    state.px = px > 0 ? px : null; state.pxKind = px > 0 ? kind : 'none'; state.pxDate = date || null; state.pxMeta = null;
    state.pxTime = px > 0 && kind !== 'dart' && kind !== 'toss' && kind !== 'rank' ? hhmm(t) : null;
  }
  const recPrice = (r) => { if (r.price > 0) setPrice(r.price, r.priceKind === 'dart' || r.priceKind === 'rank' ? r.priceKind : 'av', r.priceDate); else setPrice(null, 'none'); };
  function show(rec) {
    pickId++; // 아직 받는 중인 다른 종목 답은 버림
    state.rec = rec; state.buyPx = null; state.help = '';
    recPrice(rec);
    recompute();
    $('q').value = ''; $('results').innerHTML = '';
    setDefaults();
    renderAll();
    if (rec.manual && !rec.fromRank) return;
    quoteChain(rec);
  }
  // 지금 가격 순서(앞에서 실패·시간 초과·값 이상이면 다음으로):
  //  국내: 네이버 → 야후 → 토스 개인 통로(연결했을 때만, 예비) → 공공데이터포털 전날 종가(내 키) → DART 참고 가격
  //  미국: 야후 → 알파밴티지(내 키) → (가격 없음: 직접 입력)
  // 토스가 30분 넘게 멈춘 "지난 가격"이면 다음 출처를 먼저 보고, 다 실패할 때만 씀.
  let chainId = 0;
  async function quoteChain(rec, force) {
    const id = ++chainId, code = rec.sym, ref = rec.price > 0 ? rec.price : null;
    const seq = rec.market === 'KR'
      ? [['naver', () => naverGet(code)], QUOTE_RELAY && ['yahoo', () => yahooGet(code, 'KR')], relayOn() && ['toss', () => tossGet(code, force)], krKey() && ['krx', () => krxGet(code)]]
      : [QUOTE_RELAY && ['yahoo', () => yahooGet(code, 'US')], avKey() && ['av', () => avGet(code)]];
    const fails = []; let stale = null;
    state.tried = []; state.help = '';
    if (seq.some(Boolean) && state.pxKind !== 'input') { state.help = '지금 가격 받는 중…'; renderNow(); }
    for (const [kind, get] of seq.filter(Boolean)) {
      if (id !== chainId) return; // 다른 종목으로 넘어감
      try {
        const q = await get();
        if (!E.priceSane(q.p, ref)) throw new Error('값이 이상함');
        if (kind === 'toss' && (E.tossAge(q.d, Date.now()) || {}).kind === 'old') { stale = q; throw new Error(`지난 가격(${dayWord(E.kst(q.d))})`); }
        if (id !== chainId) return;
        state.tried = fails; applyQuote(code, kind, q); return;
      } catch (e) { fails.push(`${SRC[kind]}: ${e.message}`); }
    }
    if (id !== chainId) return;
    state.tried = fails;
    if (stale) { applyQuote(code, 'toss', stale); return; }
    if (fails.length) state.help = '⚠ 지금 가격을 못 받았습니다. ' + (pxIsRef() ? '참고 가격을 보여 줍니다. ' : '') + '증권사 앱에서 본 가격을 "가격 직접 넣기" 칸에 넣어도 됩니다.';
    if (state.rec && state.rec.sym === code) renderNow();
  }
  // 시간 제한(기본 9초) 붙인 JSON 받기. 시세 중계(Apps Script)는 보통 1.5~2초, 느린 폰 인터넷에서는 5초를 넘기도 함
  async function getJson(url, opt, ms) {
    const c = new AbortController(), tm = setTimeout(() => c.abort(), ms || 9000);
    try {
      const r = await fetch(url, Object.assign({ signal: c.signal }, opt || {}));
      if (!r.ok) throw new Error('응답 ' + r.status);
      return await r.json();
    } catch (e) { throw new Error(e.name === 'AbortError' ? '시간 초과' : /^응답/.test(e.message) ? e.message : '연결 실패'); }
    finally { clearTimeout(tm); }
  }
  function renderAll() { renderNow(); renderBuy(); renderHist(); renderDart(); renderSim(); }
  function renderMoney() { recompute(); renderNow(); renderBuy(); renderSim(); }
  let pickId = 0; // 늦게 온 답이 나중에 고른 종목을 덮지 않게
  async function pick(sym) {
    const my = ++pickId, box = $('results');
    const slow = setTimeout(() => { if (my === pickId) box.innerHTML = '<p class="muted small">종목 자료를 받는 중…</p>'; }, 400);
    let rec;
    try {
      const r = await fetch(fileOf(sym), { cache: 'no-cache' });
      if (!r.ok) throw new Error('응답 ' + r.status);
      rec = await r.json();
    } catch (e) {
      if (my !== pickId) return true; // 그 사이 다른 종목을 고름
      box.innerHTML = `<p class="warn small">⚠ ${esc(sym)} 자료를 못 받았습니다(${esc(whyFail(e))}).</p><button class="btn" data-sym="${esc(sym)}">다시 받기</button>`;
      return false;
    } finally { clearTimeout(slow); }
    if (my !== pickId) return true;
    keep('dm-last', sym);
    show(rec);
    return true;
  }
  function pickManual() {
    const cur = $('mCur').value;
    show({ sym: '직접 입력', name: $('mName').value || '직접 입력 종목', manual: true, market: cur === 'KRW' ? 'KR' : 'US', currency: cur, divs: [], months: [], price: null, source: '직접 입력', warn: [] });
  }
  // 받아 온 가격을 화면에 넣음(사용자가 직접 넣은 가격은 덮지 않음)
  function applyQuote(sym, kind, q) {
    if (!(state.rec && state.rec.sym === sym && state.pxKind !== 'input')) return;
    setPrice(q.p, kind, q.d, q.got); state.help = ''; state.pxMeta = q; state.pxGot = Date.now();
    if (!(state.buyPx > 0)) $('bPx').value = pxText(q.p);
    renderMoney();
  }

  // ---------- 공개 시세 중계(키 없음) ----------
  // 네이버·야후는 브라우저에서 바로 부르면 막혀서(CORS) Apps Script 중계로 받음.
  // QUOTE_RELAY = 이 저장소 relay/Code.gs(네이버+야후, 사장님이 배포한 공개 주소). 비어 있으면 야후는 건너뜀.
  // KS_RELAY = 한국 주식 스캐너 앱의 공개 중계(네이버 현재가). QUOTE_RELAY가 없거나 실패하면 씀.
  const QUOTE_RELAY = 'https://script.google.com/macros/s/AKfycbyNNVNbdcZjVt8epv8W8lLQvgomQGjB8bUBqB5F35XPeEkz0N8JDL_kFKDm5UuxcpkaJw/exec';
  const KS_RELAY = 'https://script.google.com/macros/s/AKfycbxrf7qnRQg1GLyMW9zk_jSWHM_3GIXLOBvT3NaUZT6Tk8cNqQmxBeSZzbP1kBj2vjKd/exec';
  // 네이버: 두 중계를 동시에 불러 먼저 온 쓸 만한 값을 씀(하나가 느리거나 멈춰도 기다리지 않게)
  async function naverGet(code) {
    const a = QUOTE_RELAY && getJson(`${QUOTE_RELAY}?a=q&kr=${code}`).then((j) => {
      const x = j.ok && j.kr && j.kr[code]; if (!x) throw new Error('이 종목 가격 없음');
      return { p: x.p, t: x.t, st: x.st, d: x.t, got: Date.now() };
    });
    const b = getJson(`${KS_RELAY}?a=quote&codes=${code}`).then((j) => {
      const x = j.ok && (j.items || []).find((i) => i.code === code); if (!x) throw new Error('이 종목 가격 없음');
      return { p: x.price, st: x.status, got: Date.now() };
    });
    try { return await Promise.any([a, b].filter(Boolean)); }
    catch (e) { throw (e.errors && e.errors[0]) || e; }
  }
  async function yahooGet(sym, market) {
    const syms = E.yahooSyms(sym, market), j = await getJson(`${QUOTE_RELAY}?a=q&y=${encodeURIComponent(syms.join(','))}`);
    const x = j.ok && j.y && E.pickYahoo(syms.map((s) => j.y[s]), Date.now());
    if (!x) throw new Error('이 종목 최근 가격 없음');
    return { p: x.p, t: x.t, d: x.t, got: Date.now() };
  }

  // ---------- 알파밴티지(본인 키, 이 브라우저에서만) ----------
  const avKey = () => (localStorage.getItem(AV_KEY) || '').trim();
  async function av(fn, sym) {
    const u = `https://www.alphavantage.co/query?function=${fn}&symbol=${encodeURIComponent(sym)}&apikey=${encodeURIComponent(avKey())}`;
    const j = await getJson(u, null, 20000);
    if (j['Error Message']) throw new Error('없는 티커이거나 지원하지 않는 종목입니다.');
    if (j.Note || j.Information) throw new Error('알파밴티지 무료 사용량(하루 25번)을 다 썼거나 키가 맞지 않습니다.');
    return j;
  }
  async function avLoad(sym) {
    sym = sym.toUpperCase();
    const ck = 'dm-av-' + sym, cached = JSON.parse(localStorage.getItem(ck) || 'null');
    if (cached && Date.now() - cached.t < 12 * 3600e3) { show(cached.rec); return; }
    const my = ++pickId;
    $('results').innerHTML = `<p class="muted small">${esc(sym)} 불러오는 중… (알파밴티지 3번 사용)</p>`;
    try {
      const pause = () => new Promise((r) => setTimeout(r, 1500)); // 너무 빨리 연달아 부르면 막힘
      const dv = await av('DIVIDENDS', sym); await pause();
      const sp = await av('SPLITS', sym); await pause();
      const mo = await av('TIME_SERIES_MONTHLY_ADJUSTED', sym);
      const splits = (sp.data || []).map((x) => [x.effective_date, +x.split_factor]).filter((x) => x[1] > 0);
      const adj = (d) => splits.filter(([e]) => e > d).reduce((f, [, k]) => f * k, 1); // 분할 전 값은 나눠서 지금 주식 기준으로
      const ser = mo['Monthly Adjusted Time Series'] || {};
      const months = Object.keys(ser).sort().map((d) => [d.slice(0, 7), +(+ser[d]['4. close'] / adj(d)).toFixed(4)]);
      const divs = (dv.data || []).filter((x) => +x.amount > 0).map((x) => [x.ex_dividend_date, +(+x.amount / adj(x.ex_dividend_date)).toFixed(6)]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
      if (!months.length) throw new Error('주가 자료가 없습니다.');
      const lastDay = (mo['Meta Data'] || {})['3. Last Refreshed'] || Object.keys(ser).sort().pop();
      const rec = { sym, name: sym, kind: 'us', market: 'US', currency: 'USD', exchange: '미국', asOf: lastDay, price: months[months.length - 1][1], priceDate: lastDay, priceKind: 'av',
        months, divs, divDateKind: 'ex', splits: splits.map(([d, k]) => [d, k + ':1']), source: 'Alpha Vantage(본인 키, 이 브라우저에서만 받음)', warn: [] };
      keep(ck, JSON.stringify({ t: Date.now(), rec }));
      if (my === pickId) show(rec);
    } catch (e) { if (my === pickId) $('results').innerHTML = `<p class="warn small">⚠ ${esc(e.message)}</p>`; }
  }
  // 지금 가격(마지막 거래가). 같은 종목은 1시간 동안 저장본을 씀(하루 25번 아끼기)
  async function avGet(sym) {
    const ck = 'dm-avq-' + sym;
    let q = JSON.parse(localStorage.getItem(ck) || 'null');
    if (!(q && Date.now() - q.t < 3600e3)) {
      const g = (await av('GLOBAL_QUOTE', sym))['Global Quote'] || {};
      if (!(+g['05. price'] > 0)) throw new Error('이 종목 가격 없음');
      q = { t: Date.now(), p: +g['05. price'], d: g['07. latest trading day'] };
      keep(ck, JSON.stringify(q));
    }
    return { p: q.p, d: q.d, got: q.t };
  }

  // ---------- (선택·예비) 토스 개인 통로(사장님 Apps Script, 읽기 열쇠가 맞을 때만 가격) ----------
  const relayUrl = () => (localStorage.getItem(RELAY_URL) || '').trim();
  const relayKey = () => (localStorage.getItem(RELAY_KEY) || '').trim();
  const relayOn = () => RELAY_RE.test(relayUrl()) && RK_RE.test(relayKey());
  const relay = { doc: null, got: 0, busy: null, err: '' };
  function relayLoad(force) {
    if (!force && relay.doc && Date.now() - relay.got < 120e3) return Promise.resolve(relay.doc);
    if (relay.busy) return relay.busy;
    relay.busy = (async () => {
      try {
        // 열쇠는 주소가 아니라 본문으로 보냄(글자 본문 = 브라우저 사전 확인 없음)
        let j = null;
        try { j = await getJson(relayUrl(), { method: 'POST', body: JSON.stringify({ a: 'get', rk: relayKey() }) }); } catch (e) { throw new Error(e.message === '시간 초과' ? '통로 응답이 늦습니다(시간 초과).' : '통로에 연결하지 못했습니다(인터넷·배포 확인).'); }
        if (!j.ok) throw new Error(j.err === 'key' ? '통로 열쇠가 맞지 않습니다. 바탕화면 연결 vbs를 다시 실행하세요.' : '통로가 가격을 주지 않았습니다.');
        relay.doc = j; relay.got = Date.now(); relay.err = '';
        return j;
      } catch (e) {
        relay.err = e.message;
        throw e;
      } finally { relay.busy = null; paintRelay(); }
    })();
    return relay.busy;
  }
  async function tossGet(code, force) {
    const j = await relayLoad(force), q = j.q && j.q[code];
    if (!(q && q.p > 0)) { relay.err = j.at ? '통로에 이 종목 가격이 없습니다.' : '통로에 아직 가격이 없습니다(집 PC가 장 시간에 보냄).'; paintRelay(); throw new Error(relay.err); }
    relay.err = ''; paintRelay();
    return { p: q.p, d: j.at };
  }
  function paintRelay() {
    if (!$('relayState')) return;
    $('relayClear').hidden = !relayOn();
    if (!relayOn()) { $('relayState').textContent = '연결 안 됨(선택 — 없어도 네이버·야후로 지금 가격이 나옵니다). 쓰려면 집 PC에서 바탕화면 클로드 폴더의 "배당마스터_토스통로_연결.vbs"를 실행하거나, 연결된 PC 화면의 QR을 폰으로 찍으세요.'; return; }
    const a = relay.doc && relay.doc.at ? E.tossAge(relay.doc.at, Date.now()) : null;
    $('relayState').textContent = '이 기기에 연결됨' + (a ? ` · 마지막 가격 ${+a.day.slice(5, 7)}월 ${+a.day.slice(8, 10)}일 ${a.hm}` : '') + (relay.err ? ' · ⚠ ' + relay.err : '');
  }

  // ---------- 공공데이터포털 주식시세(본인 키, 전 영업일 종가) ----------
  const krKey = () => (localStorage.getItem(KR_KEY) || '').trim();
  const KR_URL = 'https://apis.data.go.kr/1160100/GetStockSecuritiesInfoService_V2/getStockPriceInfo';
  async function krxGet(code) {
    const ck = 'dm-krq-' + code;
    let q = JSON.parse(localStorage.getItem(ck) || 'null');
    {
      if (!(q && Date.now() - q.t < 3 * 3600e3)) {
        const k = krKey(), from = new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10).replace(/-/g, '');
        const u = `${KR_URL}?serviceKey=${k.includes('%') ? k : encodeURIComponent(k)}&resultType=json&numOfRows=30&pageNo=1&likeSrtnCd=${code}&beginBasDt=${from}`;
        const c = new AbortController(), tm = setTimeout(() => c.abort(), 5000);
        let t = '';
        try { t = await (await fetch(u, { signal: c.signal })).text(); } catch (e) { throw new Error(e.name === 'AbortError' ? '시간 초과' : '연결 실패'); } finally { clearTimeout(tm); }
        let j = null; try { j = JSON.parse(t); } catch (e) { /* 키 오류는 XML·글로 옴 */ }
        if (!j) throw new Error(/SERVICE_KEY|Unauthorized|등록되지/i.test(t) ? '공공데이터포털 키가 맞지 않거나 아직 쓸 수 없습니다(신청 뒤 1~2시간 걸릴 수 있음).' : '공공데이터포털 응답을 읽지 못했습니다.');
        const p = E.krPick(j, code);
        if (!p) throw new Error('공공데이터포털에 이 종목 최근 종가가 없습니다.');
        q = { t: Date.now(), p: p.price, d: p.date };
        keep(ck, JSON.stringify(q));
      }
      return { p: q.p, d: q.d, got: q.t };
    }
  }

  // ---------- 검색 ----------
  function search() {
    const raw = $('q').value.trim(), q = raw.toLowerCase();
    if (!q || !state.index) { $('results').innerHTML = ''; return; }
    const hits = state.index.list.filter((x) => x.name.toLowerCase().includes(q) || x.sym.toLowerCase().includes(q)).slice(0, 10);
    let html = hits.map((x) => `<button class="hit" data-sym="${esc(x.sym)}" role="option"><b>${esc(x.name)}</b><span>${esc(x.sym)} · ${x.market === 'KR' ? '국내' : '미국'} 주식</span></button>`).join('');
    const tk = /^[A-Za-z][A-Za-z.\-]{0,6}$/.test(raw) && !hits.some((x) => x.sym.toLowerCase() === q) ? raw.toUpperCase() : null;
    if (tk) html += avKey()
      ? `<button class="hit" data-av="${esc(tk)}" role="option"><b>미국 ${esc(tk)} 불러오기</b><span>내 알파밴티지 키 · 주식·ETF</span></button>`
      : `<p class="muted small">미국 ${esc(tk)}: "앱 정보" 탭에 본인 알파밴티지 무료 키를 넣으면 불러올 수 있습니다. 아니면 ✏️ 직접 입력으로 계산하세요.</p>`;
    if (!html) html = '<p class="muted small">목록에 없는 종목입니다(데이터 없음). ✏️ 직접 입력으로 주가·배당을 넣어 계산할 수 있습니다.</p>';
    $('results').innerHTML = html;
  }

  // ---------- 한눈에 (맨 위 한 장) ----------
  const taxRate = () => parseNum($('bTax').value) / 100;
  const dpsNow = () => ($('bDps').value === 'reg' ? state.sum.ttmRegular : state.sum.ttm);
  function nextPayText(np) {
    if (!np) return ['데이터 없음', '', false];
    if (np.kind === 'ir') {
      const b = np.payDay ? `${np.payDay.slice(0, 4)}년 ${+np.payDay.slice(5, 7)}월 ${+np.payDay.slice(8, 10)}일` : ymWord(np.pay) + '쯤';
      return [b, np.known ? '회사가 발표한 지급 예정' + (np.approx ? '(날짜는 어림)' : '') : '작년 지급 달로 어림' + (np.approx ? '(실적 발표문 기준)' : ''), !!np.known];
    }
    if (np.kind === 'kr') {
      const b = np.payFrom === np.payTo ? ymWord(np.payFrom) + '쯤' : `${ymWord(np.payFrom)}~${+np.payTo.slice(5, 7)}월쯤`;
      return [b, `${ymWord(np.record)} 끝 기준분 · 보통 기준 뒤 ${np.record.slice(5) === '12' ? '다음 해 4월' : '1~2달'}, 회사 공시로 확인`, false];
    }
    return [ymWord(np.record) + ' 끝 분기분', '지급 날짜는 회사 공시로 확인', false];
  }
  function renderNow() {
    const rec = state.rec, s = state.sum, cur = rec.currency, fx = fxRate(), px = state.px, kr = cur === 'KRW';
    $('manualBox').hidden = !rec.manual;
    $('sumHead').innerHTML = `<h2>${esc(rec.name)}</h2><span class="muted">${rec.fromRank ? esc(rec.sym) + ' · ' + esc(rec.exchange) + ' · 배당률 순위에서 연 종목' : rec.manual ? '직접 입력 · ' + (kr ? '원' : '달러') : esc(rec.sym) + (rec.exchange ? ' · ' + esc(rec.exchange) : '')}</span>`;
    const [tc, tt] = PXTAG[state.pxKind], ref = pxIsRef();
    const krw = !kr && fx && px ? ` <span class="muted small">(약 ${num(px * fx)}원)</span>` : '';
    $('pxShow').innerHTML = `<small>${ref ? pxWord() : '지금 1주 가격'} <span class="tag ${tc}">${tt}</span></small>
      <b class="price${ref ? ' ref' : ''}">${px ? money(px, cur) : '가격 없음'}</b>${krw}<em>${esc(pxLabel())}</em>`;
    // 가격 안내: 키가 없으면 무엇을 넣으면 되는지
    let help = state.help, html = false;
    if (!help && !rec.manual && state.pxKind !== 'input') {
      if (rec.market === 'US' && state.pxKind === 'none' && !avKey() && !QUOTE_RELAY) { help = '내 알파밴티지 무료 키를 넣으면 지금 가격이 나옵니다. <button data-goinfo="1">키 넣으러 가기</button> · 아니면 증권사 앱에서 본 가격을 "가격 직접 넣기" 칸에 넣으세요.'; html = true; }
    }
    // 앞 출처가 실패해서 다음 출처로 받았으면 무엇이 안 됐는지 작게 보여 줌
    if (!help && !rec.manual && state.pxKind !== 'input' && state.tried && state.tried.length) help = '먼저 시도: ' + state.tried.join(' · ');
    if (help.startsWith('⚠') && state.tried && state.tried.length) help += ' (시도: ' + state.tried.join(' · ') + ')';
    if (rec.fromRank) help = [help, `1년 배당·주기는 배당률 순위 자료(${rec.source})로 채웠습니다${rec.freqNote || ''}. 이 종목은 10년 배당 기록이 없습니다. 증권사 앱 값으로 바꿔도 됩니다.`].filter(Boolean).join(' · ');
    else if (rec.manual) help = '증권사 앱에서 본 지금 가격과 1년 배당(분배금)을 넣으면 아래 계산이 같이 바뀝니다.';
    $('pxHelp').innerHTML = html ? help : help.startsWith('⚠') ? `<span class="warn">${esc(help)}</span>` : esc(help);

    const t = taxRate(), dps = s.ttm, net = dps * (1 - t);
    const k = [];
    k.push(`<div><small>최근 1년 1주 배당 <span class="tag ${rec.manual ? 'input' : 'real'}">${rec.manual ? '입력' : '실제'}</span></small><b>${money(dps, cur)}</b><em>세후 <b>${money(net, cur)}</b> (세금 ${num(t * 100, 1)}%)${!kr && fx && dps ? ` · 약 ${num(net * fx)}원` : ''}</em></div>`);
    k.push(`<div><small>${pxWord()} 기준 배당률 <span class="tag calc">계산</span></small><b class="big">${px && dps ? pct(dps / px, 2) : '데이터 없음'}</b><em>${px && dps ? `세후 ${pct(net / px, 2)}` : '가격을 넣으면 나옵니다'}</em></div>`);
    const np = rec.manual ? null : E.nextPay(rec, today(), s.asOf);
    const monthsTxt = np && np.months ? np.months.join('·') + '월' : '';
    const cycleNote = rec.manual ? '직접 넣은 값' : !np ? '' : np.kind === 'ir' ? `${monthsTxt} 지급(회사 IR 기록)` : np.kind === 'kr' ? `${monthsTxt} 끝 기준(DART)` : '회계 분기마다(SEC)';
    k.push(`<div><small>배당 주기 <span class="tag calc">계산</span></small><b>${s.freq ? '1년 ' + s.freq + '번' : '데이터 없음'}</b><em>${esc(cycleNote)}</em></div>`);
    if (!rec.manual) {
      const [nb, ne, known] = nextPayText(np);
      k.push(`<div><small>다음 지급 <span class="tag ${known ? 'real' : 'est'}">${known ? '발표' : '추정'}</span></small><b>${nb}</b><em>${esc(ne)}</em></div>`);
      const tr = E.trend(s.marked);
      const word = tr.ttmChange == null ? '데이터 없음' : Math.abs(tr.ttmChange) < 0.005 ? '그대로' : tr.ttmChange > 0 ? '늘었음' : '줄었음';
      k.push(`<div><small>최근 배당 <span class="tag calc">계산</span></small><b>${word} ${tr.ttmChange == null || Math.abs(tr.ttmChange) < 0.005 ? '' : chg(tr.ttmChange)}</b><em>${tr.last ? tr.last.date + '까지 ' : ''}1년 합계를 그 전 1년과 비교${tr.lastChange == null ? '' : ` · 마지막 배당은 1년 전 같은 때보다 ${chg(tr.lastChange)}`}</em></div>`);
    }
    $('sumKpis').innerHTML = k.join('');
    $('sumSrc').innerHTML = rec.manual ? '' : `배당 출처: ${esc(rec.source)} · 자료 기준 ${s.asOf}${!kr && state.index && state.index.fx ? ` · 환율 ${num(state.index.fx.rate, 2)}원(${state.index.fx.date}, FRED)` : ''}`;
  }

  // ---------- 내가 살 가격 ----------
  function buyParams() {
    const v = parseNum($('bIn').value), mode = $('bMode').value;
    return { price: buyPx(), dps: dpsNow(), fx: fxRate(), taxRate: taxRate(), freq: state.sum.freq, shares: mode === 'shares' ? v : 0, amount: mode === 'amount' ? v : 0, fractional: $('bFrac').checked };
  }
  function renderBuy() {
    const rec = state.rec, cur = rec.currency, kr = cur === 'KRW', s = state.sum;
    $('bInLbl').textContent = $('bMode').value === 'amount' ? '투자 금액(원)' : '주식 수(주)';
    const reg = $('bDps').value === 'reg';
    $('bDpsTag').className = 'tag ' + (rec.manual ? 'input' : reg ? 'calc' : 'real'); $('bDpsTag').textContent = rec.manual ? '입력' : reg ? '계산' : '실제';
    const own = state.buyPx > 0;
    $('bPxHint').innerHTML = own ? `내가 넣은 가격 · <button class="linkbtn" data-reset="1">${pxWord()}(${state.px ? money(state.px, cur) : '없음'})으로 되돌리기</button>`
      : state.px ? `${pxWord()}과 같음 — 과거·미래 아무 가격으로 바꿔 계산해 보세요` : '가격을 넣어 주세요';
    $('bPxTag').className = 'tag ' + (own ? 'input' : PXTAG[state.pxKind][0]); $('bPxTag').textContent = own ? '입력' : PXTAG[state.pxKind][1];
    const p = buyParams();
    const stop = (msg) => { $('buyOut').innerHTML = msg; $('goalOut').innerHTML = ''; renderFut(null); };
    if (!(p.fx > 0)) return stop('<p>환율 데이터 없음</p>');
    if (!(p.price > 0)) return stop('<p class="warn">1주 가격이 없습니다. 위 "가격 직접 넣기" 칸이나 "내가 살 1주 가격" 칸에 넣어 주세요.</p>');
    if (!(p.dps > 0)) return stop('<p class="warn">1년 배당이 없습니다(데이터 없음).</p>');
    const b = E.buy(p), cases = E.growthCases(s.divCagr5, s.divCagr10, rec.manual ? null : E.divCagrShort(s.annual, s.lastYear, state.n));
    const pb0 = E.paybackYears(b.invested, b.netYear, 0), pbG = cases ? E.paybackYears(b.invested, b.netYear, cases.basic) : null;
    const usd = (v) => (kr ? '' : ` ($${num(v / p.fx, 2)})`);
    const nowY = state.px > 0 ? p.dps / state.px : null;
    $('buyOut').innerHTML = `
      <div class="kpis">
        <div><small>내 매수가 배당률</small><b class="big">${pct(b.yieldGross, 2)}</b><em>세후 ${pct(b.yieldNet, 2)}${own && nowY ? ` · ${pxWord()}이면 ${pct(nowY, 2)}` : ''}</em></div>
        <div><small>살 수 있는 주식</small><b>${num(b.shares, p.fractional ? 3 : 0)}주</b><em>매수 금액 ${won(b.invested)}${usd(b.invested)}</em></div>
        <div><small>1년 배당(세후)</small><b class="big">${won(b.netYear)}</b><em>세전 ${won(b.grossYear)}${usd(b.grossYear)} · 세금 ${won(b.tax)}</em></div>
        <div><small>한 달 평균(세후)</small><b>${won(b.monthly)}</b><em>${b.perPay != null ? `1번 받을 때 ${won(b.perPay)} · 1년 ${p.freq}번` : ''}</em></div>
        <div><small>배당만으로 원금 회수</small><b>${pb0 == null ? '100년 넘음' : '약 ' + pb0.toFixed(1) + '년'}</b><em>배당 그대로일 때(세후)${pbG != null ? ` · 과거 성장률(${pct(cases.basic)})이 이어지면 약 ${pbG.toFixed(1)}년 <span class="tag est">추정</span>` : ''}</em></div>
      </div>
      ${b.overFinancialIncome ? '<p class="warn small">⚠ 1년 배당만으로 2천만 원을 넘어 금융소득종합과세 대상일 수 있습니다(예금·채권 이자까지 합쳐 계산). 실제 세금은 더 클 수 있습니다.</p>' : b.grossYear > 10000000 ? '<p class="muted small">ℹ 예금·채권 이자와 합친 금융소득이 1년 2천만 원을 넘으면 넘는 부분은 종합과세(다음 해 5월 신고)입니다. 이자도 함께 확인하세요.</p>' : ''}
      <p class="muted small">1주 ${money(p.price, cur)}, 1년 배당 ${money(p.dps, cur)}/주${kr ? '' : `, 환율 ${num(p.fx, 2)}원`}으로 계산. 매수 수수료·환율 변화는 넣지 않았습니다.</p>`;
    // 거꾸로 계산
    const want = parseNum($('gMonthly').value), need = E.needFor(want, p);
    const gy = parseNum($('gYield').value) / 100, maxP = E.maxPriceFor(gy, p.dps), base = state.px;
    const vsNow = maxP && base ? (maxP >= base ? `${pxWord()}(${money(base, cur)})이면 이미 ${pct(gy, 1)} 넘음` : `${pxWord()}(${money(base, cur)})보다 ${pct(1 - maxP / base, 1)} 낮아야 함`) : '';
    $('goalOut').innerHTML = `<div class="kpis">
      <div><small>한 달 ${won(want)}(세후) 받으려면</small><b>${need ? num(need.shares, p.fractional ? 2 : 0) + '주' : '데이터 없음'}</b><em>${need ? `약 ${won(need.amount)} 필요 (1주 ${money(p.price, cur)} 기준)` : ''}</em></div>
      <div><small>배당률 ${pct(gy, 1)}(세전)이 되려면</small><b>1주 ${maxP ? money(maxP, cur) : '데이터 없음'} 이하</b><em>${esc(vsNow)}${!kr && maxP ? ` · 약 ${num(maxP * p.fx)}원` : ''}</em></div>
    </div><p class="muted small">지금 1년 배당이 그대로라고 볼 때의 계산입니다.</p>`;
    renderFut({ p, b, cases });
  }

  // ---------- 앞으로 추정 ----------
  function renderFut(ctx) {
    if (!ctx) { $('futOut').innerHTML = '<p class="muted small">가격과 배당이 있어야 추정합니다(데이터 없음).</p>'; return; }
    const { p, b, cases } = ctx, my = $('fG').value === '' ? null : parseNum($('fG').value) / 100;
    const rows = [];
    if (cases) {
      rows.push(['보수', cases.conservative, `${cases.from < 5 ? '기본' : '5·10년 중 낮은 배당 성장률'}의 ${cases.conservative < 0 ? '그대로' : '절반'}`]);
      rows.push(['기본', cases.basic, `과거 ${cases.from}년 배당 성장률${cases.from < 5 ? '(자료가 짧아 짧은 기간)' : ''}${cases.capped ? '(너무 커서 잘라 씀)' : ''}`]);
    }
    if (my != null && isFinite(my)) rows.push(['내 가정', my, '내가 정한 성장률']);
    if (!rows.length) { $('futOut').innerHTML = '<p class="muted small">과거 배당 성장률 자료가 없어 추정하지 않습니다(데이터 없음). 위 칸에 내가 정한 성장률을 넣으면 그걸로 계산합니다.</p>'; return; }
    const cell = (g, n) => { const y = E.futureYoc(p.dps, p.price, g, n), m = b.netYear * Math.pow(1 + g, n) / 12; return `<td><b>${pct(y, 2)}</b><small>월 ${won(m)}</small></td>`; };
    $('futOut').innerHTML = `<div class="tablewrap"><table class="fut"><thead><tr><th>성장률(연)</th><th>지금</th><th>5년 뒤</th><th>10년 뒤</th></tr></thead><tbody>${
      rows.map(([nm, g, why]) => `<tr><td><b>${nm} ${pct(g, 1)}</b><small>${esc(why)}</small></td>${cell(g, 0)}${cell(g, 5)}${cell(g, 10)}</tr>`).join('')
    }</tbody></table></div>
    <p class="muted small">칸 위 = 내 매수가(1주 ${money(p.price, state.rec.currency)}) 기준 배당률(세전), 칸 아래 = 지금 산 ${num(b.shares, p.fractional ? 2 : 0)}주로 받는 한 달 평균 배당(세후, 지금 환율). 과거 성장률이 그대로 이어진다고 볼 때의 <b>추정</b>이며, 배당은 줄거나 끊길 수 있습니다.</p>`;
  }

  // ---------- 배당 기록 탭 ----------
  function renderHist() {
    const rec = state.rec, s = state.sum, cur = rec.currency;
    if (rec.manual) {
      $('histCard').innerHTML = '<p class="muted small">직접 입력 종목은 배당 기록이 없습니다(데이터 없음).</p>';
      $('divBars').innerHTML = '<p class="muted small">데이터 없음</p>'; $('divTable').innerHTML = '<p class="muted small">데이터 없음</p>';
      return;
    }
    const sp = s.specials.length ? `<p class="small">특별 배당: ${s.specials.slice(-3).map((d) => `${d.date} ${money(d.amount, cur)}`).join(', ')}</p>` : '';
    const dateWord = { period: '보고 기간 끝', fiscal: '회계 분기 끝', ex: '배당락일' }[rec.divDateKind] || '날짜';
    $('histCard').innerHTML = `
      <div class="head"><h2>${esc(rec.name)}</h2><span class="muted">${esc(rec.sym)}</span></div>
      <div class="kpis">
        <div><small>정기 배당 추정 <span class="tag calc">계산</span></small><b>${money(s.ttmRegular, cur)}</b><em>${s.specials.length && s.ttmRegular < s.ttm ? '최근 1년에서 특별 배당 빼고' : '특별 배당 없음'}</em></div>
        <div><small>배당 성장률 <span class="tag calc">계산</span></small><b>5년 ${pct(s.divCagr5)}</b><em>10년 ${pct(s.divCagr10)} (${s.lastYear}년까지, 정기 배당)</em></div>
        <div><small>주가 연 변화율 <span class="tag calc">계산</span></small><b>5년 ${pct(s.priceCagr5)}</b><em>10년 ${pct(s.priceCagr10)} (배당 빼고${rec.priceKind === 'dart' ? ', DART 역산 주가' : ''})</em></div>
      </div>
      ${sp}
      <p class="src small">출처: ${esc(rec.source)} · 자료 기준 ${s.asOf}${s.firstDiv ? ` · 배당 자료 ${s.firstDiv}부터` : ''}</p>
      ${rec.warn && rec.warn.length ? `<details class="small"><summary>자료 점검 ${rec.warn.length}건 (원본 자료에서 빠졌거나 앞뒤가 안 맞아 고친 곳)</summary><p class="muted">${rec.warn.map(esc).join('<br>')}</p></details>` : ''}`;
    if (!$('tab-hist').classList.contains('on')) { $('divBars').innerHTML = ''; } else {
      const thisYear = +s.asOf.slice(0, 4);
      const rows = s.annual.slice(-20).map((a) => ({ year: a.year, regular: a.regular, special: Math.max(0, a.total - a.regular), partial: a.year === thisYear && s.asOf.slice(5) !== '12-31' }));
      if (rows.length) Chart.bars($('divBars'), rows, { yFmt: (v) => (cur === 'KRW' ? num(v) : '$' + (v < 10 ? v.toFixed(2) : num(v))), label: rec.name + ' 연도별 배당' });
      else $('divBars').innerHTML = '<p class="muted small">배당 기록 없음(데이터 없음)</p>';
    }
    const recent = s.marked.slice(-16).reverse();
    $('divTable').innerHTML = recent.length ? `<table><thead><tr><th>${dateWord}</th><th>1주 배당</th><th>직전 대비</th><th></th></tr></thead><tbody>${
      recent.map((d, i) => { const prev = recent[i + 1]; return `<tr><td>${d.date}</td><td>${money(d.amount, cur)}</td><td>${prev ? updown(d.amount, prev.amount) : '-'}</td><td>${d.special ? '<span class="tag special">특별</span>' : ''}</td></tr>`; }).join('')
    }</tbody></table><p class="${rec.divDateKind === 'ex' ? 'muted' : 'warn'} small">${rec.divDateKind === 'ex' ? '' : '⚠ 위 날짜는 배당락일이 아닙니다. 배당을 받으려면 회사 공시의 배당 기준일(배당락일 전날까지 보유)을 꼭 확인하세요. '}${{ period: 'DART 보고서의 누적 주당배당금 차이로 계산한 분기 배당입니다. 날짜는 보고 기간 끝(배당 기준일과 다를 수 있음).', fiscal: 'SEC 공시의 회계 분기 주당배당(선언 기준)입니다. 날짜는 회계 분기 끝입니다.' + (rec.payFreq === 12 ? ' 매달 주는 배당을 분기마다 합친 값입니다.' : ''), ex: '알파밴티지 배당락일 기준, 분할은 반영한 값입니다.' }[rec.divDateKind] || ''}</p>` : '<p class="muted small">데이터 없음</p>';
  }

  // ---------- DART 사업보고서 (국내 회사만) ----------
  function renderDart() {
    const d = state.rec.dart, box = $('dartCard');
    if (!d) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    const jo = (v) => (v == null ? '데이터 없음' : (v / 1e12).toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '조');
    const pc = (v) => (v == null ? '데이터 없음' : (v * 100).toFixed(1) + '%');
    const pp = (v) => (v == null ? '데이터 없음' : v + '%');
    const divs = d.dividends.slice().reverse();
    const ratios = E.finRatios(d.financials);
    const fin = d.financials.slice().reverse();
    box.innerHTML = `
      <h3>DART 사업보고서 배당 <span class="tag real">실제</span></h3>
      <div class="tablewrap"><table><thead><tr><th>사업연도</th><th>주당 배당(${esc(d.kind)})</th><th>시가배당률</th><th>배당성향</th><th>주당순이익</th></tr></thead><tbody>${
        divs.map((r, i) => `<tr><td>${r.year}${r.parAdj ? '*' : ''}</td><td>${num(r.dps)}원 ${divs[i + 1] ? updown(r.dps, divs[i + 1].dps) : ''}</td><td>${pp(r.yieldPct)}</td><td>${pp(r.payoutPct)}</td><td>${num(r.eps)}원</td></tr>`).join('')
      }</tbody></table></div>
      ${divs.some((r) => r.parAdj) ? '<p class="muted small">* 액면분할 전 해라서 주당 배당·주당순이익을 지금 주식 기준으로 나눈 값입니다.</p>' : ''}
      <h3 style="margin-top:16px">DART 재무(연결) <span class="tag real">실제</span> · 비율 <span class="tag calc">계산</span></h3>
      <div class="tablewrap"><table><thead><tr><th>연도</th><th>매출</th><th>영업이익</th><th>순이익(지배)</th><th>영업이익률</th><th>ROE</th><th>부채비율</th><th>배당÷영업현금</th></tr></thead><tbody>${
        fin.map((f) => { const r = ratios.find((x) => x.year === f.year); return `<tr><td>${f.year}</td><td>${jo(f.revenue)}</td><td>${jo(f.op)}</td><td>${jo(f.netOwner)}</td><td>${pc(r.opMargin)}</td><td>${pc(r.roe)}</td><td>${pc(r.debtRatio)}</td><td>${pc(r.divToOcf)}</td></tr>`; }).join('')
      }</tbody></table></div>
      <p class="src small">출처: ${esc(d.source)} · ${esc(d.name)} · 최근 ${d.lastYear}년 사업보고서. 시가배당률·배당성향은 회사가 공시한 값. ROE는 지배주주 순이익 ÷ 평균 지배주주 자본.</p>`;
  }

  // ---------- 기본값 ----------
  function setDefaults() {
    const rec = state.rec, s = state.sum, kr = rec.currency === 'KRW', man = !!rec.manual;
    $('px').value = state.pxKind === 'input' && state.px ? pxText(state.px) : '';
    $('bPx').value = pxText(state.px);
    const opts = man ? ['<option value="ttm">직접 넣은 배당</option>'] : [`<option value="ttm">최근 1년 합계 ${money(s.ttm, rec.currency)}</option>`];
    if (!man && s.ttmRegular < s.ttm) opts.push(`<option value="reg">정기 배당 추정 ${money(s.ttmRegular, rec.currency)} (특별 배당 뺌)</option>`);
    $('bDps').innerHTML = opts.join(''); $('sDpsSel').innerHTML = opts.join('');
    $('bDps').value = $('sDpsSel').value = s.ttmRegular < s.ttm ? 'reg' : 'ttm';
    $('bTax').value = $('sTax').value = kr ? 15.4 : 15;
    $('sFee').value = kr ? 0.015 : 0.25;
    $('bFrac').checked = $('sFrac').checked = !kr;
    $('sFxWrap').style.display = kr ? 'none' : '';
    if (!kr && state.index && state.index.fx) $('sFx').value = state.index.fx.rate.toFixed(2);
    const dg = s.divCagr5;
    $('sDg').value = dg == null ? 3 : Math.max(0, Math.min(10, dg * 100)).toFixed(1);
    $('sDgHint').innerHTML = dg == null ? '과거 자료 없음 — 기본 3%는 가정' : `과거 5년 ${pct(s.divCagr5)} · 10년 ${pct(s.divCagr10)} <span class="tag calc">계산</span>${dg > 0.1 || dg < 0 ? ' (0~10%로 잘라 넣음)' : ''}`;
    $('sPg').value = 3;
    $('sPgHint').innerHTML = s.priceCagr5 == null && s.priceCagr10 == null ? '과거 자료 없음 — 기본 3%는 가정' : `과거 5년 ${pct(s.priceCagr5)} · 10년 ${pct(s.priceCagr10)} <span class="tag calc">계산</span> — 기본 3%는 가정`;
  }

  const fxNow = () => (isKR() ? 1 : parseNum($('sFx').value) || (state.index && state.index.fx && state.index.fx.rate) || 0);

  // ---------- 장기 복리 ----------
  function simParams() {
    return {
      amount: parseNum($('sAmt').value), price: buyPx(), fx: fxNow(), dps: $('sDpsSel').value === 'reg' ? state.sum.ttmRegular : state.sum.ttm, freq: state.sum.freq || 1,
      years: Math.max(1, Math.min(40, Math.round(parseNum($('sYears').value) || 20))),
      priceGrowth: parseNum($('sPg').value) / 100, divGrowth: parseNum($('sDg').value) / 100, taxRate: parseNum($('sTax').value) / 100,
      feePct: parseNum($('sFee').value) / 100, fractional: $('sFrac').checked,
      crash: $('cOn').checked ? { year: parseNum($('cYear').value), pct: parseNum($('cPct').value) / 100, divCutPct: parseNum($('cCut').value) / 100, recoverYears: parseNum($('cRec').value) } : null,
    };
  }
  function renderSim() {
    if (!state.rec) return;
    const p = simParams(), m = state.rec.manual, reg = $('sDpsSel').value === 'reg';
    $('sDpsTag').className = 'tag ' + (m ? 'input' : reg ? 'calc' : 'real'); $('sDpsTag').textContent = m ? '입력' : reg ? '계산' : '실제';
    if (!(p.amount > 0) || !(p.fx > 0) || !(p.price > 0)) { $('simChart').innerHTML = ''; $('simNote').innerHTML = ''; $('simTable').innerHTML = '<p class="warn">투자금·환율·1주 가격 중 데이터 없음. 가격은 "한눈에·계산" 탭에 넣어 주세요.</p>'; return; }
    if (!$('tab-sim').classList.contains('on')) return; // 숨은 탭은 열 때 그림(그래프 너비 때문)
    const sim = E.simulate(p);
    const marks = [5, 10, 20].filter((y) => y <= p.years);
    if (!marks.includes(p.years)) marks.push(p.years);
    Chart.line($('simChart'), ['A', 'B', 'C'].map((k) => ({
      name: { A: 'A 현금 수령', B: 'B 배당 성장', C: 'C 세후 재투자' }[k], color: COLORS[k],
      points: sim[k].rows.map((r) => [r.year, r.total]),
    })).concat([{ name: '처음 투자금', color: '#c5cad3', dash: '4 4', points: [[0, p.amount], [p.years, p.amount]] }]),
    { marks, yFmt: wonShort, xFmt: (x) => x + '년', label: '연도별 자산' });
    const row = (k, y) => sim[k].rows[y];
    const first = sim.A.rows[0];
    $('simTable').innerHTML = `<table class="sim"><thead><tr><th></th>${marks.map((y) => `<th>${y}년 뒤</th>`).join('')}</tr></thead><tbody>${
      ['A', 'B', 'C'].map((k) => `
        <tr class="grp"><th colspan="${marks.length + 1}"><b class="dot ${k.toLowerCase()}"></b>${{ A: 'A 현금 수령', B: 'B 배당 성장 반영', C: 'C 세후 재투자' }[k]}</th></tr>
        <tr><td>합계(평가+받은 배당)</td>${marks.map((y) => `<td><b>${won(row(k, y).total)}</b> ${updown(row(k, y).total, p.amount)}</td>`).join('')}</tr>
        <tr><td>평가금액</td>${marks.map((y) => `<td>${won(row(k, y).value)}</td>`).join('')}</tr>
        <tr><td>${k === 'C' ? '재투자한 배당 누적(세후)' : '받은 배당 누적(세후)'}</td>${marks.map((y) => `<td>${won(row(k, y).cumNet)}</td>`).join('')}</tr>
        <tr><td>그해 월평균 배당(세후)</td>${marks.map((y) => `<td>${won(row(k, y).yearNet / 12)}</td>`).join('')}</tr>
        <tr><td>보유 주식</td>${marks.map((y) => `<td>${num(row(k, y).shares, p.fractional ? 2 : 0)}주</td>`).join('')}</tr>`).join('')
    }</tbody></table>`;
    const lastC = row('C', p.years), cur = state.rec.currency;
    $('simNote').innerHTML = `
      <p>처음: ${num(first.shares, p.fractional ? 3 : 0)}주 매수, 남은 돈 ${won(first.cashLeft)}. 시작 주가 ${money(p.price, cur)}(${state.buyPx > 0 ? '내가 넣은 매수가' : esc(pxLabel())}), 시작 배당 ${money(p.dps, cur)}/주·년.</p>
      <p>${p.years}년째 주가(가정) ${money(lastC.price, cur)}, 1주 배당(가정) ${money(lastC.dps, cur)}.${p.crash ? ` 하락 시나리오: ${p.crash.year}년째 주가 -${(p.crash.pct * 100).toFixed(0)}%${p.crash.divCutPct ? `, 배당 -${(p.crash.divCutPct * 100).toFixed(0)}%` : ''}, ${p.crash.recoverYears ? p.crash.recoverYears + '년에 걸쳐 회복' : '회복 없음'}.` : ''}</p>
      <p>매수 수수료만 넣었고 매도 비용·환율 변화·금융소득종합과세는 넣지 않았습니다. 공부용 계산이며 결과를 보장하지 않습니다.</p>`;
  }

  // ---------- 배당률 순위 ----------
  const RR = window.RankRules;
  const rank = { doc: null, mk: 'kospi', busy: null, err: '' };
  const MK = { kospi: ['코스피', 'KRW', 'kr'], kosdaq: ['코스닥', 'KRW', 'kr'], nasdaq: ['나스닥', 'USD', 'us'], kretf: ['국내 ETF', 'KRW', 'kretf'], usetf: ['미국 ETF', 'USD', 'usetf'] };
  const rankTime = (iso) => { if (!iso) return '-'; const d = new Date(iso); return isNaN(d) ? String(iso) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${hhmm(d)}`; };
  function loadRank() {
    if (rank.doc || rank.busy) return rank.busy;
    rank.busy = fetch('data/rank.json', { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error('응답 ' + r.status); return r.json(); })
      .then((d) => { rank.doc = d; rank.err = ''; }).catch((e) => { rank.err = '순위 자료를 못 받았습니다(' + whyFail(e) + ').'; })
      .finally(() => { rank.busy = null; renderRank(); });
    return rank.busy;
  }
  const FREQ = (n) => (n === 52 ? '매주' : n === 12 ? '매달' : n === 4 ? '분기(4번)' : n === 2 ? '반기(2번)' : n === 1 ? '1년 1번' : n ? '1년 ' + n + '번' : '자료 없음');
  const SPIKE = { new: '지난 3년 배당 없음', up: '지난 3년 가운데값의 2배 넘음', irr: '1년 중 한 번이 나머지의 2배 넘음', jump: '1년 합이 그 전 1년의 2배 넘음' };
  const TOP = 30;
  function rankRows() { return RR.rankRows(rank.doc[rank.mk], { reit: $('rkReit').checked, newDiv: $('rkSpike').checked }).slice(0, TOP); }
  function chkText(r, type) {
    const why = (r.why || []).length ? `<b class="why">${r.why.map(esc).join(' · ')}</b>` : '';
    const c = r.chk;
    let k = '';
    if (!c) k = type === 'kr' ? '<small>교차 확인: 상위 5개만</small>' : type === 'usetf' ? `<small>분배율: ${r.ysrc === '야후' ? '야후 1년 합 ÷ 가격' : '네이버 값(야후 기록 없음)'}</small>` : '<small>교차 확인 자료 없음</small>';
    else if (c.src === 'DART') k = c.ok ? `<small><span class="up">✔</span> DART ${c.year} 같음</small>` : `<small><span class="warn">⚠ DART ${c.year} ${num(c.dps)}원</span> — 최근 1년에 중간·특별배당이 더해졌거나 기준이 다를 수 있음</small>`;
    else if (type === 'kretf') k = c.ok ? '<small><span class="up">✔</span> 야후 1년 합으로 센 값과 비슷</small>' : `<small><span class="warn">⚠ 야후 1년 합으로 세면 ${num(r.ysum / r.px * 100, 2)}%</span></small>`;
    else k = c.ok ? `<small><span class="up">✔</span> 야후 1년 합 $${c.sum}</small>` : `<small><span class="warn">⚠ 야후 1년 합 $${c.sum}</span> — 배당을 바꿨을 수 있음</small>`;
    return why + k;
  }
  function renderRank() {
    const d = rank.doc;
    $('rankAt').innerHTML = rank.err ? `<span class="warn">${esc(rank.err)}</span> <button class="linkbtn" data-rankre>다시 받기</button>`
      : !d ? '순위 자료를 받는 중…'
        : `만든 시각 ${rankTime(d.builtAt)} · 출처 ${esc(d.src)} · 평일 자동 갱신(실시간 아님)${d.krOld || d.usOld || d.etfOld ? ' · <span class="warn">일부는 지난 자료</span>' : ''}`;
    document.querySelectorAll('[data-rmk]').forEach((b) => b.classList.toggle('on', b.dataset.rmk === rank.mk));
    const [, cur, type] = MK[rank.mk], etf = /etf$/.test(type), us = cur === 'USD';
    $('usHow').hidden = !us;
    $('etfNote').hidden = !etf;
    if (etf) $('etfNote').innerHTML = `<b>범위: ${type === 'usetf' ? '미국 상장 ETF 전체(나스닥·NYSE·NYSE Arca 등) 중 운용자산 10억 달러 이상' : '국내 상장 ETF 중 순자산 1,000억 원 이상'}.</b> 커버드콜 ETF는 옵션을 팔아 받은 돈을 나눠 주는 구조라, 분배율이 높아도 주가(원금)가 깎일 수 있습니다. 레버리지·인버스 ETF는 오래 들고 있으면 지수와 다르게 움직일 수 있습니다.`;
    $('rkSpikeL').hidden = type !== 'kr';
    $('rkReitL').hidden = etf;
    if (!d || !d[rank.mk]) { $('rankTable').innerHTML = `<p class="muted">${d ? '이 목록 자료가 아직 없습니다(데이터 없음).' : ''}</p>`; $('rankOut').innerHTML = ''; return; }
    const rows = rankRows();
    const m = (v, px) => (v == null ? '자료 없음' : cur === 'KRW' ? num(v) + '원' : '$' + (px ? Number(v).toFixed(2) : Math.round(v * 1000) / 1000));
    const aum = (v) => (v == null ? '자료 없음' : cur === 'KRW' ? (v >= 1e12 ? num(v / 1e12, 1) + '조 원' : num(v / 1e8) + '억 원') : '$' + num(v / 1e9, 1) + 'B');
    const tags = (r) => (r.reit ? '<span class="tag reit">리츠</span>' : '') + (r.lev ? '<span class="tag special">레버리지·인버스</span>' : '') + (r.cc ? '<span class="tag est">커버드콜</span>' : '')
      + (r.spike === 'new' ? `<span class="tag special">${SPIKE.new}</span>` : '');
    const col7 = etf ? '운용자산' : us ? '지급일' : '기준(연.월)';
    const v7 = (r) => (etf ? aum(r.aum) : us ? (r.pay ? esc(r.pay.slice(5).replace('-', '/')) : '자료 없음') : r.base ? esc(String(r.base).replace(/\.$/, '')) : '자료 없음');
    $('rankTable').innerHTML = `<table class="rank"><thead><tr><th>순위</th><th>${etf ? 'ETF' : '종목'}</th><th>가격</th><th>${etf ? '1년 분배금 합' : '1년 주당 배당'}</th><th>${etf ? '분배율' : '배당률'}</th><th>주기</th><th>${col7}</th><th>높은 이유·확인</th></tr></thead><tbody>${
      rows.map((r, i) => `<tr data-rank="${rank.mk}:${esc(r.c)}"><td>${i + 1}</td><td><b>${esc(r.n)}</b>${tags(r)}<small>${esc(r.c)}${type === 'us' && r.ind ? ' · ' + esc(r.ind) : ''}</small></td>
        <td>${m(r.px, 1)}</td><td>${m(r.dps)}</td><td><b>${r.y != null ? num(r.y, 2) + '%' : '자료 없음'}</b></td><td>${FREQ(r.freq)}</td><td>${v7(r)}</td><td class="chk">${chkText(r, type)}</td></tr>`).join('')
    }</tbody></table>${rows.length < TOP ? `<p class="small muted">기준에 맞는 ${etf ? 'ETF' : '종목'}가 ${rows.length}개뿐입니다.</p>` : ''}`;
    const sp = RR.specials(d[rank.mk]);
    $('rankOut').innerHTML = sp.length ? `<details class="crash"><summary>빠진 ${etf ? 'ETF(분배가 크게 튐)' : '종목(특별배당)'} ${sp.length}개</summary><ul class="info small">${
      sp.map((r) => `<li>${esc(r.n)} <span class="muted">${esc(r.c)}</span> — ${esc(SPIKE[r.spike])}${r.y != null ? ` (자료상 ${etf ? '분배율' : '배당률'} ${num(r.y, 2)}%)` : ''}</li>`).join('')}</ul></details>` : '';
    const dr = d.drop && d.drop[rank.mk] ? Object.entries(d.drop[rank.mk]).map(([k, v]) => `${esc(k)} ${v}개`).join(', ') : '';
    const how = {
      kr: '1년 배당은 네이버가 보여 주는 최근 연간 배당, "기준"은 네이버가 표시한 배당 기준 연·월입니다. 주기는 야후 배당 기록(지난 1년)으로 셌고, 순위 위 5개는 OpenDART 사업보고서의 보통주 주당 배당과 비교해 10% 넘게 다르면 ⚠로 표시합니다.',
      us: '1년 배당은 네이버가 보여 주는 연간 배당(보통 최근 배당 × 1년 횟수)입니다. 주기·확인 칸은 야후 배당 기록(지난 1년)으로 셌고, 네이버 1년 배당과 25% 넘게 다르면 ⚠로 표시합니다.',
      kretf: '분배율은 네이버가 보여 주는 최근 1년(TTM) 분배율, 1년 분배금 합과 주기는 야후 분배 기록입니다. 둘로 센 분배율이 25% 넘게 다르면 ⚠로 표시합니다.',
      usetf: '1년 분배금 합·주기는 야후 분배 기록(지난 1년), 분배율 = 그 합 ÷ 만든 시각 가격입니다. 야후 기록이 없으면 네이버 값을 쓰고 표시합니다.',
    }[type];
    $('rankRules').innerHTML = `<ul class="info">${(d.rules[type] || []).concat(d.rules.why || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <p>뺀 ${etf ? 'ETF' : '종목'}: ${dr || '자료 없음'}</p>
      <p>가격은 ${esc(d.src)}(만든 시각 값)입니다. ${how} 못 받은 값은 "자료 없음"입니다.</p>`;
  }
  async function openRank(key) {
    const [mk, code] = key.split(':'), r = rank.doc && (rank.doc[mk] || []).find((x) => x.c === code);
    if (!r) return;
    goTab('now');
    if (state.index && state.index.list.some((x) => x.sym === code) && await pick(code)) return; // 10년 자료가 있는 종목
    const cur = MK[mk][1];
    $('mName').value = r.n; $('mCur').value = cur; $('mDps').value = r.dps != null ? String(r.dps) : '';
    const f = [1, 2, 3, 4, 12].includes(r.freq) ? r.freq : cur === 'USD' ? 4 : 1;
    $('mFreq').value = String(f);
    show({ sym: code, name: r.n, manual: true, fromRank: true, market: cur === 'KRW' ? 'KR' : 'US', currency: cur, exchange: MK[mk][0],
      divs: [], months: [], price: r.px, priceKind: 'rank', priceDate: rank.doc.builtAt, source: `${rank.doc.src}, ${rankTime(rank.doc.builtAt)}`,
      freqNote: r.freq ? '' : ` — 주기 자료가 없어 ${f}번으로 넣었으니 확인하세요`, warn: [] });
  }
  ['rkReit', 'rkSpike'].forEach((id) => $(id).addEventListener('change', renderRank));

  // ---------- 이벤트 ----------
  const goTab = (name) => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x.dataset.tab === name));
    document.querySelectorAll('.pane').forEach((x) => x.classList.toggle('on', x.id === 'tab-' + name));
    if (name === 'rank') loadRank();
    if (name !== 'info') paintQr(false); // 다른 탭으로 가면 QR 숨김
    if (state.rec) { if (name === 'sim') renderSim(); if (name === 'hist') renderHist(); } // 숨어 있던 그래프를 지금 너비로 다시 그림
  };
  document.addEventListener('click', (e) => {
    const m = e.target.closest('[data-manual]'); if (m) { pickManual(); return; }
    const rm = e.target.closest('[data-rmk]'); if (rm) { rank.mk = rm.dataset.rmk; renderRank(); return; }
    if (e.target.closest('[data-rankre]')) { rank.err = ''; loadRank(); renderRank(); return; }
    const rr = e.target.closest('[data-rank]'); if (rr) { openRank(rr.dataset.rank); return; }
    const a = e.target.closest('[data-av]'); if (a) { avLoad(a.dataset.av); return; }
    const b = e.target.closest('[data-sym]'); if (b) { pick(b.dataset.sym); return; }
    if (e.target.closest('[data-goinfo]')) { goTab('info'); $(isKR() ? 'krKey' : 'avKey').focus(); return; }
    if (e.target.closest('[data-reset]')) { state.buyPx = null; $('bPx').value = pxText(state.px); renderBuy(); renderSim(); return; }
    const t = e.target.closest('.tab'); if (t) goTab(t.dataset.tab);
  });
  let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (state.rec) { renderHist(); renderSim(); } }, 250); });
  $('q').addEventListener('input', search);
  $('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const h = $('results').querySelector('.hit'); if (h) h.click(); } });
  $('px').addEventListener('input', () => {
    if (!state.rec) return;
    const v = parseNum($('px').value);
    if (v > 0) setPrice(v, 'input');
    else if (state.pxKind === 'input') { recPrice(state.rec); if (!state.rec.manual || state.rec.fromRank) quoteChain(state.rec); }
    if (!(state.buyPx > 0)) $('bPx').value = pxText(state.px);
    renderMoney();
  });
  $('bPx').addEventListener('input', () => {
    if (!state.rec) return;
    const v = parseNum($('bPx').value);
    state.buyPx = v > 0 && v !== state.px ? v : null;
    renderBuy(); renderSim();
  });
  ['mName', 'mDps', 'mFreq'].forEach((id) => $(id).addEventListener('input', () => {
    if (!state.rec || !state.rec.manual) return;
    state.rec.name = $('mName').value || '직접 입력 종목';
    renderMoney();
  }));
  $('mCur').addEventListener('change', () => { if (state.rec && state.rec.manual) { const px = state.px, k = state.pxKind; pickManual(); if (px) { setPrice(px, k); $('bPx').value = px; } renderMoney(); } });
  ['bMode', 'bIn', 'bDps', 'bTax', 'bFrac', 'gMonthly', 'gYield', 'fG'].forEach((id) => $(id).addEventListener('input', () => { if (!state.rec) return; if (id === 'bTax') renderNow(); renderBuy(); }));
  ['sAmt', 'sYears', 'sDpsSel', 'sPg', 'sDg', 'sTax', 'sFee', 'sFx', 'sFrac', 'cOn', 'cYear', 'cPct', 'cCut', 'cRec'].forEach((id) => $(id).addEventListener('input', renderSim));
  ['bIn', 'sAmt', 'gMonthly'].forEach((id) => $(id).addEventListener('blur', () => { const v = parseNum($(id).value); if (v) $(id).value = v.toLocaleString('ko-KR'); }));
  $('bMode').addEventListener('change', () => { $('bIn').value = $('bMode').value === 'amount' ? '10,000,000' : '100'; if (state.rec) renderBuy(); });
  $('cOn').addEventListener('change', () => { if ($('cOn').checked) $('crashBox').open = true; });
  // 폰으로 키 옮기기: 키가 든 주소를 이 화면 안에서만 QR로 그림(바깥 QR 서비스에 보내지 않음)
  const qrHash = () => [relayOn() ? 'relay=' + relayUrl() + '&rk=' + relayKey() : '', avKey() ? 'avkey=' + encodeURIComponent(avKey()) : ''].filter(Boolean).join('&');
  const paintQr = (show) => {
    const h = qrHash();
    $('avQrBox').hidden = !h;
    const box = $('avQr');
    if (!show || !h) { box.hidden = true; box.innerHTML = ''; $('avQrBtn').textContent = '📱 폰으로 키·통로 옮기기(QR 보이기)'; return; }
    box.innerHTML = QR.svg(PUBLIC_URL + '#' + h, 240)
      + '<p class="small">폰 카메라로 찍어 열면 폰의 배당 마스터에 ' + [relayOn() ? '토스 통로' : '', avKey() ? '알파밴티지 키' : ''].filter(Boolean).join('·') + '가 저장됩니다.</p><p class="warn small">이 QR에는 내 키·열쇠가 들어 있습니다. 남에게 보여 주거나 사진으로 보내지 마세요.</p>';
    box.hidden = false; $('avQrBtn').textContent = 'QR 숨기기';
  };
  $('avQrBtn').addEventListener('click', () => paintQr($('avQr').hidden));
  $('relayClear').addEventListener('click', () => {
    localStorage.removeItem(RELAY_URL); localStorage.removeItem(RELAY_KEY); relay.doc = null; relay.err = '';
    paintKeys(); if (state.rec && !state.rec.manual && state.pxKind === 'toss') { recPrice(state.rec); renderMoney(); quoteChain(state.rec, true); }
  });
  const paintKeys = () => {
    paintQr(false); paintRelay();
    $('avState').textContent = avKey() ? '키(끝 ' + avKey().slice(-4) + ')가 이 기기에 저장되어 있습니다. 미국 종목을 고르면 지금 가격을 받고, 검색 칸에 미국 티커(예: SCHD)를 쓰면 불러오기 단추가 나옵니다. 지우려면 칸을 비우세요.' : '키 없음 — 미국 종목 가격은 직접 넣어 계산합니다.';
    $('krState').textContent = krKey() ? '키가 이 기기에 저장되어 있습니다. 국내 종목을 고르면 전 영업일 종가를 받습니다. 지우려면 칸을 비우세요.' : '키 없음 — 국내는 DART 참고 가격을 보여 주고, 지금 가격은 직접 넣습니다.';
  };
  const keyInput = (id, key, prefix, after) => $(id).addEventListener('change', () => {
    const v = $(id).value.trim(); if (v) localStorage.setItem(key, v); else localStorage.removeItem(key);
    Object.keys(localStorage).filter((k) => k.startsWith(prefix)).forEach((k) => localStorage.removeItem(k)); // 키를 바꾸면 저장해 둔 가격도 지움
    paintKeys(); if (v && state.rec && !state.rec.manual) after(state.rec); else if (state.rec) renderNow();
  });
  keyInput('avKey', AV_KEY, 'dm-avq-', (r) => { if (r.market === 'US' && state.pxKind !== 'input') quoteChain(r); });
  keyInput('krKey', KR_KEY, 'dm-krq-', (r) => { if (r.market === 'KR' && state.pxKind !== 'input') quoteChain(r); });

  // ---------- 시작 ----------
  $('verTop').textContent = 'v' + APP_VERSION;
  $('verInfo').textContent = 'v' + APP_VERSION;
  $('avKey').value = avKey(); $('krKey').value = krKey(); paintKeys();
  if (window.updButton) $('upd').innerHTML = window.updButton(APP_VERSION);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  loadIndex().then(async () => {
    if (state.rec) return; // 목록을 받는 동안 직접 입력을 골랐으면 그대로 둠
    const last = localStorage.getItem('dm-last');
    await pick(last && state.index.list.some((x) => x.sym === last) ? last : state.index.list[0] ? state.index.list[0].sym : '005930');
  }).catch((e) => {
    $('results').innerHTML = `<p class="warn small">⚠ 종목 목록을 못 받았습니다(${esc(whyFail(e))}). ✏️ 직접 입력은 쓸 수 있습니다.</p><button class="btn" onclick="location.reload()">다시 불러오기</button>`;
  });
  // 화면을 보고 있으면 5분마다 지금 가격을 다시 받음, 1분마다 '몇 시 기준'을 다시 그림
  setInterval(() => {
    if (document.visibilityState !== 'visible' || !state.rec || (state.rec.manual && !state.rec.fromRank) || state.pxKind === 'input') return;
    if (Date.now() - (state.pxGot || 0) > 5 * 60e3) quoteChain(state.rec, true);
    else if (state.pxKind === 'toss') renderNow();
  }, 60e3);
  window.DM = { state, simParams, buyParams, applyQuote, relay, rank }; // 점검용
})();
