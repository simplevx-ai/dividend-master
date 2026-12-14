/* 배당 마스터 화면 */
(function () {
  'use strict';
  const APP_VERSION = '0.4.1';
  const E = window.Engine;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // px: 계산에 쓸 1주 가격, pxKind: dart(DART로 역산) | av(알파밴티지 종가) | input(직접 넣음) | none
  const state = { index: null, rec: null, sum: null, px: null, pxKind: 'none' };
  const QUICK = ['005930', '033780', '105560', '017670', 'PEP', 'VZ'];
  const COLORS = { A: '#8a94a6', B: '#7c5cd6', C: '#0f9d8a' };
  const AV_KEY = 'dm-avkey';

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
  const fileOf = (sym) => 'data/' + sym.replace(/[^A-Za-z0-9.]/g, '_') + '.json';
  const today = () => new Date().toISOString().slice(0, 10);
  const PXTAG = { dart: ['calc', '계산'], av: ['real', '실제'], input: ['input', '입력'], none: ['input', '입력'] };
  function pxLabel() {
    const r = state.rec;
    return { dart: `DART 시가배당률로 거꾸로 계산한 ${r.priceDate} 무렵 주가`, av: `알파밴티지 ${r.priceDate} 종가`, input: '직접 넣은 값', none: '주가 없음' }[state.pxKind];
  }

  // ---------- 자료 받기 ----------
  async function loadIndex() {
    const r = await fetch('data/index.json', { cache: 'no-cache' });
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
    } else state.sum = E.summary(r, state.px);
  }
  function show(rec) {
    state.rec = rec;
    state.px = rec.price > 0 ? rec.price : null;
    state.pxKind = rec.price > 0 ? (rec.priceKind === 'dart' ? 'dart' : 'av') : 'none';
    recompute();
    $('q').value = ''; $('results').innerHTML = '';
    setDefaults();
    renderAll();
    if (rec.market === 'US' && !(rec.price > 0) && !rec.manual && avKey()) avQuote(rec.sym);
  }
  function renderAll() { renderStock(); renderDart(); renderCalc(); renderSim(); }
  async function pick(sym) {
    const r = await fetch(fileOf(sym), { cache: 'no-cache' });
    if (!r.ok) { $('stockCard').innerHTML = '<p>자료를 못 받았습니다(데이터 없음).</p>'; return false; }
    localStorage.setItem('dm-last', sym);
    show(await r.json());
    return true;
  }
  function pickManual() {
    const cur = $('mCur').value;
    show({ sym: '직접 입력', name: $('mName').value || '직접 입력 종목', manual: true, market: cur === 'KRW' ? 'KR' : 'US', currency: cur, divs: [], months: [], price: null, source: '직접 입력', warn: [] });
  }

  // ---------- 알파밴티지(본인 키, 이 브라우저에서만) ----------
  const avKey = () => (localStorage.getItem(AV_KEY) || '').trim();
  async function av(fn, sym) {
    const u = `https://www.alphavantage.co/query?function=${fn}&symbol=${encodeURIComponent(sym)}&apikey=${encodeURIComponent(avKey())}`;
    const j = await (await fetch(u)).json();
    if (j['Error Message']) throw new Error('없는 티커이거나 지원하지 않는 종목입니다.');
    if (j.Note || j.Information) throw new Error('알파밴티지 무료 사용량(하루 25번)을 다 썼거나 키가 맞지 않습니다. 내일 다시 해 주세요.');
    return j;
  }
  async function avLoad(sym) {
    sym = sym.toUpperCase();
    const ck = 'dm-av-' + sym, cached = JSON.parse(localStorage.getItem(ck) || 'null');
    if (cached && Date.now() - cached.t < 12 * 3600e3) { show(cached.rec); return; }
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
      localStorage.setItem(ck, JSON.stringify({ t: Date.now(), rec }));
      show(rec);
    } catch (e) { $('results').innerHTML = `<p class="warn small">⚠ ${esc(e.message)}</p>`; }
  }
  async function avQuote(sym) {
    try {
      const q = (await av('GLOBAL_QUOTE', sym))['Global Quote'] || {};
      const p = +q['05. price'];
      if (p > 0 && state.rec && state.rec.sym === sym && state.pxKind === 'none') {
        state.rec.priceDate = q['07. latest trading day']; state.px = p; state.pxKind = 'av';
        recompute(); setDefaults(); renderAll();
      }
    } catch (e) { /* 주가는 직접 넣으면 됨 */ }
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

  // ---------- 종목 카드 ----------
  function renderStock() {
    const rec = state.rec, s = state.sum, cur = rec.currency, fx = state.index.fx, px = state.px;
    const [tc, tt] = PXTAG[state.pxKind];
    if (rec.manual) {
      $('stockCard').innerHTML = `<div class="head"><h2>${esc(rec.name)}</h2><span class="muted">직접 입력 · ${cur === 'KRW' ? '원' : '달러'}</span></div>
        <div class="kpis"><div><small>1주 가격 <span class="tag input">입력</span></small><b>${money(px, cur)}</b></div>
        <div><small>1년 배당 <span class="tag input">입력</span></small><b>${money(s.ttm, cur)}</b><em>배당수익률 ${s.yieldPct == null ? '데이터 없음' : s.yieldPct.toFixed(2) + '%'} <span class="tag calc">계산</span></em></div>
        <div><small>지급 횟수 <span class="tag input">입력</span></small><b>1년 ${s.freq}번</b></div></div>
        <p class="src small">ETF나 목록에 없는 종목은 증권사 앱에서 지금 주가와 1년 분배금(배당)을 보고 위 칸에 넣으면 계산기와 복리 시뮬레이션이 같이 바뀝니다.</p>`;
      $('divBars').innerHTML = '<p class="muted small">직접 입력 종목은 배당 이력이 없습니다(데이터 없음).</p>';
      $('divTable').innerHTML = '<p class="muted small">데이터 없음</p>';
      return;
    }
    const sp = s.specials.length ? `<p class="small">특별 배당: ${s.specials.slice(-3).map((d) => `${d.date} ${money(d.amount, cur)}`).join(', ')}</p>` : '';
    const krw = cur !== 'KRW' && fx && px ? ` <span class="muted small">(약 ${num(px * fx.rate)}원, 환율 ${num(fx.rate, 2)} ${fx.date})</span>` : '';
    const dateWord = { period: '보고 기간 끝', fiscal: '회계 분기 끝', ex: '배당락일' }[rec.divDateKind] || '날짜';
    $('stockCard').innerHTML = `
      <div class="head"><h2>${esc(rec.name)}</h2><span class="muted">${esc(rec.sym)}${rec.exchange ? ' · ' + esc(rec.exchange) : ''}</span></div>
      <div class="kpis">
        <div><small>1주 가격 <span class="tag ${tc}">${tt}</span></small><b>${px ? money(px, cur) : '데이터 없음'}</b>${krw}<em>${esc(pxLabel())}</em></div>
        <div><small>최근 12개월 배당 <span class="tag real">실제</span></small><b>${money(s.ttm, cur)}</b><em>${s.asOf}까지 · 배당수익률 ${s.yieldPct == null ? '데이터 없음' : s.yieldPct.toFixed(2) + '%'}</em></div>
        <div><small>정기 배당 추정 <span class="tag calc">계산</span></small><b>${money(s.ttmRegular, cur)}</b><em>${s.specials.length && s.ttmRegular < s.ttm ? '특별 배당 빼고' : '특별 배당 없음'}${s.yieldRegularPct == null ? '' : ' · ' + s.yieldRegularPct.toFixed(2) + '%'}</em></div>
        <div><small>지급 횟수 <span class="tag calc">계산</span></small><b>${s.freq ? '1년 ' + s.freq + '번' : '데이터 없음'}</b><em>${rec.payFreq ? '회사 IR 지급 기록 기준 · 아래 배당은 분기 합계' : '최근 2년 기준'}</em></div>
        <div><small>배당 성장률 <span class="tag calc">계산</span></small><b>5년 ${pct(s.divCagr5)}</b><em>10년 ${pct(s.divCagr10)} (${s.lastYear}년까지, 정기 배당)</em></div>
        <div><small>주가 연 변화율 <span class="tag calc">계산</span></small><b>5년 ${pct(s.priceCagr5)}</b><em>10년 ${pct(s.priceCagr10)} (배당 빼고${rec.priceKind === 'dart' ? ', DART 역산 주가' : ''})</em></div>
      </div>
      ${sp}
      <p class="src small">출처: ${esc(rec.source)} · 자료 기준 ${s.asOf}${s.firstDiv ? ` · 배당 자료 ${s.firstDiv}부터` : ''}</p>
      ${rec.warn && rec.warn.length ? `<details class="small"><summary>자료 점검 ${rec.warn.length}건 (원본 자료에서 빠졌거나 앞뒤가 안 맞아 고친 곳)</summary><p class="muted">${rec.warn.map(esc).join('<br>')}</p></details>` : ''}`;

    const thisYear = +s.asOf.slice(0, 4);
    const rows = s.annual.slice(-20).map((a) => ({ year: a.year, regular: a.regular, special: Math.max(0, a.total - a.regular), partial: a.year === thisYear && s.asOf.slice(5) !== '12-31' }));
    if (rows.length) Chart.bars($('divBars'), rows, { yFmt: (v) => (cur === 'KRW' ? num(v) : '$' + (v < 10 ? v.toFixed(2) : num(v))), label: rec.name + ' 연도별 배당' });
    else $('divBars').innerHTML = '<p class="muted small">배당 기록 없음(데이터 없음)</p>';

    const recent = s.marked.slice(-16).reverse();
    $('divTable').innerHTML = recent.length ? `<table><thead><tr><th>${dateWord}</th><th>1주 배당</th><th>직전 대비</th><th></th></tr></thead><tbody>${
      recent.map((d, i) => { const prev = recent[i + 1]; return `<tr><td>${d.date}</td><td>${money(d.amount, cur)}</td><td>${prev ? updown(d.amount, prev.amount) : '-'}</td><td>${d.special ? '<span class="tag special">특별</span>' : ''}</td></tr>`; }).join('')
    }</tbody></table><p class="muted small">${{ period: 'DART 보고서의 누적 주당배당금 차이로 계산한 분기 배당입니다. 날짜는 보고 기간 끝(배당 기준일과 다를 수 있음).', fiscal: 'SEC 공시의 회계 분기 주당배당(선언 기준)입니다. 날짜는 회계 분기 끝입니다.', ex: '알파밴티지 배당락일 기준, 분할은 반영한 값입니다.' }[rec.divDateKind] || ''}</p>` : '<p class="muted small">데이터 없음</p>';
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
    ['mNameWrap', 'mCurWrap', 'mDpsWrap', 'mFreqWrap'].forEach((id) => { $(id).hidden = !man; $(id).style.display = man ? '' : 'none'; });
    $('px').value = state.px ? (kr ? Math.round(state.px).toLocaleString('ko-KR') : state.px) : '';
    paintPx();
    const opts = man ? ['<option value="ttm">직접 넣은 배당</option>'] : [`<option value="ttm">최근 12개월 합계 ${money(s.ttm, rec.currency)}</option>`];
    if (!man && s.ttmRegular < s.ttm) opts.push(`<option value="reg">정기 배당 추정 ${money(s.ttmRegular, rec.currency)} (특별 배당 뺌)</option>`);
    $('cDpsSel').innerHTML = opts.join(''); $('sDpsSel').innerHTML = opts.join('');
    $('sDpsSel').value = s.ttmRegular < s.ttm ? 'reg' : 'ttm';
    $('cTax').value = $('sTax').value = kr ? 15.4 : 15;
    $('sFee').value = kr ? 0.015 : 0.25;
    $('cFrac').checked = $('sFrac').checked = !kr;
    $('sFxWrap').style.display = kr ? 'none' : '';
    if (!kr && state.index.fx) $('sFx').value = state.index.fx.rate.toFixed(2);
    const dg = s.divCagr5;
    $('sDg').value = dg == null ? 3 : Math.max(0, Math.min(10, dg * 100)).toFixed(1);
    $('sDgHint').innerHTML = dg == null ? '과거 자료 없음 — 기본 3%는 가정' : `과거 5년 ${pct(s.divCagr5)} · 10년 ${pct(s.divCagr10)} <span class="tag calc">계산</span>${dg > 0.1 || dg < 0 ? ' (0~10%로 잘라 넣음)' : ''}`;
    $('sPg').value = 3;
    $('sPgHint').innerHTML = s.priceCagr5 == null && s.priceCagr10 == null ? '과거 자료 없음 — 기본 3%는 가정' : `과거 5년 ${pct(s.priceCagr5)} · 10년 ${pct(s.priceCagr10)} <span class="tag calc">계산</span> — 기본 3%는 가정`;
  }
  function paintPx() {
    const [tc, tt] = PXTAG[state.pxKind];
    $('pxTag').className = 'tag ' + tc; $('pxTag').textContent = tt;
    const rec = state.rec;
    $('pxHint').textContent = rec.manual ? '증권사 앱에서 본 지금 주가를 넣어 주세요.'
      : state.pxKind === 'dart' ? `${pxLabel()}입니다. 지금 주가를 넣으면 더 정확합니다.`
      : state.pxKind === 'av' ? `${pxLabel()}. 다른 값을 넣어도 됩니다.`
      : state.pxKind === 'input' ? '직접 넣은 주가로 계산합니다.'
      : '공개 앱에 넣어도 되는 무료 주가 출처가 없어 비어 있습니다. 지금 주가를 넣어 주세요.';
  }

  const dpsOf = (sel) => (sel.value === 'reg' ? state.sum.ttmRegular : state.sum.ttm);
  const fxNow = () => (state.rec.currency === 'KRW' ? 1 : parseNum($('sFx').value) || (state.index.fx && state.index.fx.rate) || 0);
  const dpsTag = (sel, tag) => {
    const m = state.rec.manual, reg = sel.value === 'reg';
    tag.className = 'tag ' + (m ? 'input' : reg ? 'calc' : 'real'); tag.textContent = m ? '입력' : reg ? '계산' : '실제';
  };

  // ---------- 배당금 계산기 ----------
  function renderCalc() {
    if (!state.rec) return;
    const rec = state.rec, mode = $('cMode').value, fx = rec.currency === 'KRW' ? 1 : (state.index.fx ? state.index.fx.rate : 0);
    $('cInLbl').textContent = mode === 'amount' ? '투자금(원)' : '주식 수(주)';
    dpsTag($('cDpsSel'), $('cDpsTag'));
    if (!fx) { $('calcOut').innerHTML = '<p>환율 데이터 없음</p>'; return; }
    if (!(state.px > 0)) { $('calcOut').innerHTML = '<p class="warn">1주 가격이 없습니다. "종목·배당" 탭 맨 위 칸에 지금 주가를 넣어 주세요.</p>'; return; }
    const v = parseNum($('cIn').value);
    const c = E.calc({ amount: mode === 'amount' ? v : 0, shares: mode === 'shares' ? v : 0, price: state.px, dps: dpsOf($('cDpsSel')), fx, freq: state.sum.freq, taxRate: parseNum($('cTax').value) / 100, fractional: $('cFrac').checked });
    $('calcOut').innerHTML = `
      <div class="kpis">
        <div><small>살 수 있는 주식</small><b>${num(c.shares, $('cFrac').checked ? 3 : 0)}주</b><em>매수 금액 ${won(c.invested)}</em></div>
        <div><small>1년 배당(세전)</small><b>${won(c.gross)}</b><em>세금 ${won(c.tax)}</em></div>
        <div><small>1년 배당(세후)</small><b class="big">${won(c.net)}</b><em>한 달 평균 ${won(c.monthly)}</em></div>
        <div><small>1번 받을 때(세후)</small><b>${state.sum.freq ? won(c.perPayment) : '데이터 없음'}</b><em>1년 ${state.sum.freq || '-'}번</em></div>
      </div>
      ${c.overFinancialIncome ? '<p class="warn small">⚠ 1년 배당이 2천만 원을 넘어 금융소득종합과세 대상일 수 있습니다. 실제 세금은 더 클 수 있습니다.</p>' : ''}
      <p class="muted small">1주 가격 ${money(state.px, rec.currency)}(${esc(pxLabel())})${rec.currency !== 'KRW' ? `, 환율 ${num(fx, 2)}원` : ''}으로 계산. 배당은 앞으로 달라질 수 있습니다.</p>`;
  }

  // ---------- 복리 시뮬레이션 ----------
  function simParams() {
    return {
      amount: parseNum($('sAmt').value), price: state.px, fx: fxNow(), dps: dpsOf($('sDpsSel')), freq: state.sum.freq || 1,
      years: Math.max(1, Math.min(40, Math.round(parseNum($('sYears').value) || 20))),
      priceGrowth: parseNum($('sPg').value) / 100, divGrowth: parseNum($('sDg').value) / 100, taxRate: parseNum($('sTax').value) / 100,
      feePct: parseNum($('sFee').value) / 100, fractional: $('sFrac').checked,
      crash: $('cOn').checked ? { year: parseNum($('cYear').value), pct: parseNum($('cPct').value) / 100, divCutPct: parseNum($('cCut').value) / 100, recoverYears: parseNum($('cRec').value) } : null,
    };
  }
  function renderSim() {
    if (!state.rec) return;
    const p = simParams();
    dpsTag($('sDpsSel'), $('sDpsTag'));
    if (!(p.amount > 0) || !(p.fx > 0) || !(p.price > 0)) { $('simChart').innerHTML = ''; $('simNote').innerHTML = ''; $('simTable').innerHTML = '<p class="warn">투자금·환율·1주 가격 중 데이터 없음. 주가는 "종목·배당" 탭 맨 위 칸에 넣어 주세요.</p>'; return; }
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
      <p>처음: ${num(first.shares, p.fractional ? 3 : 0)}주 매수, 남은 돈 ${won(first.cashLeft)}. 시작 주가 ${money(p.price, cur)}(${esc(pxLabel())}), 시작 배당 ${money(p.dps, cur)}/주·년.</p>
      <p>${p.years}년째 주가(가정) ${money(lastC.price, cur)}, 1주 배당(가정) ${money(lastC.dps, cur)}.${p.crash ? ` 하락 시나리오: ${p.crash.year}년째 주가 -${(p.crash.pct * 100).toFixed(0)}%${p.crash.divCutPct ? `, 배당 -${(p.crash.divCutPct * 100).toFixed(0)}%` : ''}, ${p.crash.recoverYears ? p.crash.recoverYears + '년에 걸쳐 회복' : '회복 없음'}.` : ''}</p>
      <p>매수 수수료만 넣었고 매도 비용·환율 변화·금융소득종합과세는 넣지 않았습니다. 공부용 계산이며 결과를 보장하지 않습니다.</p>`;
  }

  // ---------- 이벤트 ----------
  document.addEventListener('click', (e) => {
    const m = e.target.closest('[data-manual]'); if (m) { pickManual(); return; }
    const a = e.target.closest('[data-av]'); if (a) { avLoad(a.dataset.av); return; }
    const b = e.target.closest('[data-sym]'); if (b) { pick(b.dataset.sym); return; }
    const t = e.target.closest('.tab'); if (t) {
      document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === t));
      document.querySelectorAll('.pane').forEach((x) => x.classList.toggle('on', x.id === 'tab-' + t.dataset.tab));
      if (state.rec) { if (t.dataset.tab === 'sim') renderSim(); if (t.dataset.tab === 'stock') renderStock(); } // 숨어 있던 그래프를 지금 너비로 다시 그림
    }
  });
  let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (state.rec) { renderStock(); renderSim(); } }, 250); });
  $('q').addEventListener('input', search);
  $('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const h = $('results').querySelector('.hit'); if (h) h.click(); } });
  $('px').addEventListener('input', () => {
    if (!state.rec) return;
    const v = parseNum($('px').value);
    state.px = v > 0 ? v : null; state.pxKind = v > 0 ? 'input' : 'none';
    recompute(); paintPx(); renderStock(); renderCalc(); renderSim();
  });
  ['mName', 'mDps', 'mFreq'].forEach((id) => $(id).addEventListener('input', () => {
    if (!state.rec || !state.rec.manual) return;
    state.rec.name = $('mName').value || '직접 입력 종목';
    recompute(); renderStock(); renderCalc(); renderSim();
  }));
  $('mCur').addEventListener('change', () => { if (state.rec && state.rec.manual) { const px = state.px, k = state.pxKind; pickManual(); state.px = px; state.pxKind = px ? k : 'none'; recompute(); setDefaults(); renderAll(); } });
  ['cMode', 'cIn', 'cDpsSel', 'cTax', 'cFrac'].forEach((id) => $(id).addEventListener('input', renderCalc));
  ['sAmt', 'sYears', 'sDpsSel', 'sPg', 'sDg', 'sTax', 'sFee', 'sFx', 'sFrac', 'cOn', 'cYear', 'cPct', 'cCut', 'cRec'].forEach((id) => $(id).addEventListener('input', renderSim));
  ['cIn', 'sAmt'].forEach((id) => $(id).addEventListener('blur', () => { const v = parseNum($(id).value); if (v) $(id).value = v.toLocaleString('ko-KR'); }));
  $('cMode').addEventListener('change', () => { $('cIn').value = $('cMode').value === 'amount' ? '100,000,000' : '100'; renderCalc(); });
  $('cOn').addEventListener('change', () => { if ($('cOn').checked) $('crashBox').open = true; });
  const paintAv = () => { $('avState').textContent = avKey() ? '키가 이 기기에 저장되어 있습니다. 검색 칸에 미국 티커(예: SCHD)를 쓰면 불러오기 단추가 나옵니다. 지우려면 칸을 비우세요.' : '키 없음 — 미국 종목은 직접 입력으로 계산합니다.'; };
  $('avKey').addEventListener('change', () => { const v = $('avKey').value.trim(); if (v) localStorage.setItem(AV_KEY, v); else localStorage.removeItem(AV_KEY); paintAv(); });

  // ---------- 시작 ----------
  $('verTop').textContent = 'v' + APP_VERSION;
  $('verInfo').textContent = 'v' + APP_VERSION;
  $('avKey').value = avKey(); paintAv();
  if (window.updButton) $('upd').innerHTML = window.updButton(APP_VERSION);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  loadIndex().then(async () => {
    const last = localStorage.getItem('dm-last');
    if (!(last && state.index.list.some((x) => x.sym === last) && await pick(last))) await pick(state.index.list[0] ? state.index.list[0].sym : '005930');
  }).catch(() => {
    $('stockCard').innerHTML = '<p>자료 목록(data/index.json)을 못 받았습니다. 데이터 없음.</p>';
  });
  window.DM = { state, simParams }; // 점검용
})();
