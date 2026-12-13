/* 배당 마스터 화면 */
(function () {
  'use strict';
  const APP_VERSION = '0.2.0';
  const E = window.Engine;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const state = { index: null, rec: null, sum: null };
  const QUICK = ['005930.KS', 'SCHD', 'KO', 'O', 'JEPI', '458730.KS'];
  const COLORS = { A: '#8a94a6', B: '#7c5cd6', C: '#0f9d8a' };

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

  // ---------- 자료 받기 ----------
  async function loadIndex() {
    const r = await fetch('data/index.json', { cache: 'no-cache' });
    state.index = await r.json();
    $('builtAt').textContent = state.index.builtAt ? state.index.builtAt.slice(0, 16).replace('T', ' ') + ' (UTC)' : '-';
    $('quick').innerHTML = QUICK.map((s) => state.index.list.find((x) => x.sym === s)).filter(Boolean)
      .map((x) => `<button class="chip" data-sym="${esc(x.sym)}">${esc(x.name.split(' (')[0])}</button>`).join('');
  }
  async function pick(sym) {
    const r = await fetch(fileOf(sym), { cache: 'no-cache' });
    if (!r.ok) { $('stockCard').innerHTML = '<p>자료를 못 받았습니다(데이터 없음).</p>'; return; }
    state.rec = await r.json();
    state.sum = E.summary(state.rec);
    localStorage.setItem('dm-last', sym);
    $('q').value = ''; $('results').innerHTML = '';
    setDefaults();
    renderStock(); renderDart(); renderCalc(); renderSim();
  }

  // ---------- 검색 ----------
  function search() {
    const q = $('q').value.trim().toLowerCase();
    if (!q || !state.index) { $('results').innerHTML = ''; return; }
    const hits = state.index.list.filter((x) => x.name.toLowerCase().includes(q) || x.sym.toLowerCase().includes(q)).slice(0, 10);
    $('results').innerHTML = hits.length
      ? hits.map((x) => `<button class="hit" data-sym="${esc(x.sym)}" role="option"><b>${esc(x.name)}</b><span>${esc(x.sym)} · ${x.market === 'KR' ? '국내' : '미국'} ${x.kind === 'etf' ? 'ETF' : '주식'}</span></button>`).join('')
      : '<p class="muted small">목록에 없는 종목입니다. 지금은 국내 5개·미국 20개만 있습니다(데이터 없음).</p>';
  }

  // ---------- 종목 카드 ----------
  function renderStock() {
    const rec = state.rec, s = state.sum, cur = rec.currency, fx = state.index.fx;
    const nv = rec.naver;
    const check = nv ? (nv.match === true ? `<span class="ok">✔ 네이버 주당배당금 ${num(nv.dps)}원과 일치</span>` : nv.match === false ? `<span class="warn">⚠ 네이버 주당배당금 ${num(nv.dps)}원과 다름</span>` : '<span class="muted">네이버 대조 불가(ETF)</span>') : '<span class="muted">대조할 무료 출처 없음(야후만)</span>';
    const sp = s.specials.length ? `<p class="small">특별 배당: ${s.specials.slice(-3).map((d) => `${d.date} ${money(d.amount, cur)}`).join(', ')}</p>` : '';
    const krw = cur !== 'KRW' && fx ? ` <span class="muted small">(약 ${num(rec.price * fx.rate)}원, 환율 ${num(fx.rate, 2)} ${fx.date})</span>` : '';
    $('stockCard').innerHTML = `
      <div class="head"><h2>${esc(rec.name)}</h2><span class="muted">${esc(rec.sym)} · ${esc(rec.exchange || '')} · ${rec.kind === 'etf' ? 'ETF' : '주식'}</span></div>
      <div class="kpis">
        <div><small>현재가 <span class="tag real">실제</span></small><b>${money(rec.price, cur)}</b>${krw}<em>${rec.priceDate} 종가 기준</em></div>
        <div><small>최근 12개월 배당 <span class="tag real">실제</span></small><b>${money(s.ttm, cur)}</b><em>배당수익률 ${s.yieldPct == null ? '데이터 없음' : s.yieldPct.toFixed(2) + '%'}</em></div>
        <div><small>정기 배당 추정 <span class="tag calc">계산</span></small><b>${money(s.ttmRegular, cur)}</b><em>${s.specials.length && s.ttmRegular < s.ttm ? '특별 배당 빼고' : '특별 배당 없음'} · ${s.yieldRegularPct == null ? '' : s.yieldRegularPct.toFixed(2) + '%'}</em></div>
        <div><small>지급 횟수 <span class="tag calc">계산</span></small><b>${s.freq ? '1년 ' + s.freq + '번' : '데이터 없음'}</b><em>최근 2년 기준</em></div>
        <div><small>배당 성장률 <span class="tag calc">계산</span></small><b>5년 ${pct(s.divCagr5)}</b><em>10년 ${pct(s.divCagr10)} (${s.lastYear}년까지, 정기 배당)</em></div>
        <div><small>주가 연 변화율 <span class="tag calc">계산</span></small><b>10년 ${pct(s.priceCagr10)}</b><em>5년 ${pct(s.priceCagr5)} (배당 빼고)</em></div>
      </div>
      ${sp}
      <p class="src small">출처: ${esc(rec.source)} · 기준일 ${rec.priceDate} · ${check}${s.firstDiv ? ` · 배당 자료 ${s.firstDiv}부터` : ''}</p>
      ${rec.warn && rec.warn.length ? `<p class="warn small">⚠ 자료 점검: ${rec.warn.map(esc).join(' / ')}</p>` : ''}`;

    const thisYear = +rec.priceDate.slice(0, 4);
    const rows = s.annual.slice(-20).map((a) => ({ year: a.year, regular: a.regular, special: Math.max(0, a.total - a.regular), partial: a.year === thisYear }));
    Chart.bars($('divBars'), rows, { yFmt: (v) => (cur === 'KRW' ? num(v) : '$' + (v < 10 ? v.toFixed(2) : num(v))), label: rec.name + ' 연도별 배당' });

    const recent = s.marked.slice(-16).reverse();
    $('divTable').innerHTML = `<table><thead><tr><th>배당락일</th><th>1주 배당</th><th>직전 대비</th><th></th></tr></thead><tbody>${
      recent.map((d, i) => { const prev = recent[i + 1]; return `<tr><td>${d.date}</td><td>${money(d.amount, cur)}</td><td>${prev ? updown(d.amount, prev.amount) : '-'}</td><td>${d.special ? '<span class="tag special">특별</span>' : ''}</td></tr>`; }).join('')
    }</tbody></table><p class="muted small">날짜는 야후 기준 배당락일입니다. 분할은 반영된 값입니다${rec.splits && rec.splits.length ? ' (분할: ' + rec.splits.map((x) => x.join(' ')).join(', ') + ')' : ''}.</p>`;
  }

  // ---------- DART 사업보고서 (국내 회사만) ----------
  function renderDart() {
    const d = state.rec.dart, box = $('dartCard');
    if (!d) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    const jo = (v) => (v == null ? '데이터 없음' : (v / 1e12).toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '조');
    const pc = (v) => (v == null ? '데이터 없음' : (v * 100).toFixed(1) + '%');
    const divs = d.dividends.slice().reverse();
    const ratios = E.finRatios(d.financials);
    const fin = d.financials.slice().reverse();
    box.innerHTML = `
      <h3>DART 사업보고서 배당 <span class="tag real">실제</span></h3>
      <div class="tablewrap"><table><thead><tr><th>사업연도</th><th>주당 배당(${esc(d.kind)})</th><th>야후 그해 합계</th><th>배당성향</th><th>주당순이익</th></tr></thead><tbody>${
        divs.map((r, i) => `<tr><td>${r.year}</td><td>${num(r.dps)}원 ${divs[i + 1] ? updown(r.dps, divs[i + 1].dps) : ''}</td><td>${num(r.yahooYear)}원 ${r.match === true ? '<span class="ok">✔</span>' : r.match === false ? '<span class="warn">✘</span>' : ''}</td><td>${r.payoutPct == null ? '데이터 없음' : r.payoutPct + '%'}</td><td>${num(r.eps)}원</td></tr>`).join('')
      }</tbody></table></div>
      <h3 style="margin-top:16px">DART 재무(연결) <span class="tag real">실제</span> · 비율 <span class="tag calc">계산</span></h3>
      <div class="tablewrap"><table><thead><tr><th>연도</th><th>매출</th><th>영업이익</th><th>순이익(지배)</th><th>영업이익률</th><th>ROE</th><th>부채비율</th><th>배당÷영업현금</th></tr></thead><tbody>${
        fin.map((f) => { const r = ratios.find((x) => x.year === f.year); return `<tr><td>${f.year}</td><td>${jo(f.revenue)}</td><td>${jo(f.op)}</td><td>${jo(f.netOwner)}</td><td>${pc(r.opMargin)}</td><td>${pc(r.roe)}</td><td>${pc(r.debtRatio)}</td><td>${pc(r.divToOcf)}</td></tr>`; }).join('')
      }</tbody></table></div>
      <p class="src small">출처: ${esc(d.source)} · ${esc(d.name)} · 최근 ${d.lastYear}년 사업보고서. ✔ = 야후 배당락일 기준 그해 합계와 2% 안으로 일치. ROE는 지배주주 순이익 ÷ 평균 지배주주 자본.</p>`;
  }

  // ---------- 기본값 ----------
  function setDefaults() {
    const rec = state.rec, s = state.sum, kr = rec.market === 'KR';
    const opts = [`<option value="ttm">최근 12개월 합계 ${money(s.ttm, rec.currency)}</option>`];
    if (s.ttmRegular < s.ttm) opts.push(`<option value="reg">정기 배당 추정 ${money(s.ttmRegular, rec.currency)} (특별 배당 뺌)</option>`);
    $('cDpsSel').innerHTML = opts.join(''); $('sDpsSel').innerHTML = opts.join('');
    // 특별 배당이 있으면 장기 계산은 정기 배당 추정으로 시작
    $('sDpsSel').value = s.ttmRegular < s.ttm ? 'reg' : 'ttm';
    $('cTax').value = $('sTax').value = kr ? 15.4 : 15;
    $('sFee').value = kr ? 0.015 : 0.25;
    $('cFrac').checked = $('sFrac').checked = !kr;
    $('sFxWrap').style.display = kr ? 'none' : '';
    if (!kr && state.index.fx) $('sFx').value = state.index.fx.rate.toFixed(2);
    const dg = s.divCagr5;
    $('sDg').value = dg == null ? 0 : Math.max(0, Math.min(10, dg * 100)).toFixed(1);
    $('sDgHint').innerHTML = `과거 5년 ${pct(s.divCagr5)} · 10년 ${pct(s.divCagr10)} <span class="tag calc">계산</span>${dg != null && (dg > 0.1 || dg < 0) ? ' (0~10%로 잘라 넣음)' : ''}`;
    $('sPg').value = 3;
    $('sPgHint').innerHTML = `과거 10년 ${pct(s.priceCagr10)} · 5년 ${pct(s.priceCagr5)} <span class="tag calc">계산</span> — 기본 3%는 가정`;
  }

  const dpsOf = (sel) => (sel.value === 'reg' ? state.sum.ttmRegular : state.sum.ttm);
  const fxNow = () => (state.rec.currency === 'KRW' ? 1 : parseNum($('sFx').value) || (state.index.fx && state.index.fx.rate) || 0);

  // ---------- 배당금 계산기 ----------
  function renderCalc() {
    if (!state.rec) return;
    const rec = state.rec, mode = $('cMode').value, fx = rec.currency === 'KRW' ? 1 : (state.index.fx ? state.index.fx.rate : 0);
    $('cInLbl').textContent = mode === 'amount' ? '투자금(원)' : '주식 수(주)';
    if (!fx) { $('calcOut').innerHTML = '<p>환율 데이터 없음</p>'; return; }
    const v = parseNum($('cIn').value);
    const c = E.calc({ amount: mode === 'amount' ? v : 0, shares: mode === 'shares' ? v : 0, price: rec.price, dps: dpsOf($('cDpsSel')), fx, freq: state.sum.freq, taxRate: parseNum($('cTax').value) / 100, fractional: $('cFrac').checked });
    $('cDpsTag').className = 'tag ' + ($('cDpsSel').value === 'reg' ? 'calc' : 'real');
    $('cDpsTag').textContent = $('cDpsSel').value === 'reg' ? '계산' : '실제';
    $('calcOut').innerHTML = `
      <div class="kpis">
        <div><small>살 수 있는 주식</small><b>${num(c.shares, $('cFrac').checked ? 3 : 0)}주</b><em>매수 금액 ${won(c.invested)}</em></div>
        <div><small>1년 배당(세전)</small><b>${won(c.gross)}</b><em>세금 ${won(c.tax)}</em></div>
        <div><small>1년 배당(세후)</small><b class="big">${won(c.net)}</b><em>한 달 평균 ${won(c.monthly)}</em></div>
        <div><small>1번 받을 때(세후)</small><b>${state.sum.freq ? won(c.perPayment) : '데이터 없음'}</b><em>1년 ${state.sum.freq || '-'}번</em></div>
      </div>
      ${c.overFinancialIncome ? '<p class="warn small">⚠ 1년 배당이 2천만 원을 넘어 금융소득종합과세 대상일 수 있습니다. 실제 세금은 더 클 수 있습니다.</p>' : ''}
      <p class="muted small">현재가 ${money(rec.price, rec.currency)}(${rec.priceDate})${rec.currency !== 'KRW' ? `, 환율 ${num(fx, 2)}원` : ''}으로 계산. 배당은 앞으로 달라질 수 있습니다.</p>`;
  }

  // ---------- 복리 시뮬레이션 ----------
  function simParams() {
    const rec = state.rec;
    return {
      amount: parseNum($('sAmt').value), price: rec.price, fx: fxNow(), dps: dpsOf($('sDpsSel')), freq: state.sum.freq || 1,
      years: Math.max(1, Math.min(40, Math.round(parseNum($('sYears').value) || 20))),
      priceGrowth: parseNum($('sPg').value) / 100, divGrowth: parseNum($('sDg').value) / 100, taxRate: parseNum($('sTax').value) / 100,
      feePct: parseNum($('sFee').value) / 100, fractional: $('sFrac').checked,
      crash: $('cOn').checked ? { year: parseNum($('cYear').value), pct: parseNum($('cPct').value) / 100, divCutPct: parseNum($('cCut').value) / 100, recoverYears: parseNum($('cRec').value) } : null,
    };
  }
  function renderSim() {
    if (!state.rec) return;
    const p = simParams();
    $('sDpsTag').className = 'tag ' + ($('sDpsSel').value === 'reg' ? 'calc' : 'real');
    $('sDpsTag').textContent = $('sDpsSel').value === 'reg' ? '계산' : '실제';
    if (!(p.amount > 0) || !(p.fx > 0) || !(p.price > 0)) { $('simTable').innerHTML = '<p>투자금·환율·주가 중 데이터 없음</p>'; return; }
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
    const lastC = row('C', p.years);
    $('simNote').innerHTML = `
      <p>처음: ${num(first.shares, p.fractional ? 3 : 0)}주 매수, 남은 돈 ${won(first.cashLeft)}. 시작 주가 ${money(p.price, state.rec.currency)}(${state.rec.priceDate}, 실제), 시작 배당 ${money(p.dps, state.rec.currency)}/주·년.</p>
      <p>${p.years}년째 주가(가정) ${money(lastC.price, state.rec.currency)}, 1주 배당(가정) ${money(lastC.dps, state.rec.currency)}.${p.crash ? ` 하락 시나리오: ${p.crash.year}년째 주가 -${(p.crash.pct * 100).toFixed(0)}%${p.crash.divCutPct ? `, 배당 -${(p.crash.divCutPct * 100).toFixed(0)}%` : ''}, ${p.crash.recoverYears ? p.crash.recoverYears + '년에 걸쳐 회복' : '회복 없음'}.` : ''}</p>
      <p>매수 수수료만 넣었고 매도 비용·환율 변화·금융소득종합과세는 넣지 않았습니다. 공부용 계산이며 결과를 보장하지 않습니다.</p>`;
  }

  // ---------- 이벤트 ----------
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sym]'); if (b) { pick(b.dataset.sym); return; }
    const t = e.target.closest('.tab'); if (t) {
      document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === t));
      document.querySelectorAll('.pane').forEach((x) => x.classList.toggle('on', x.id === 'tab-' + t.dataset.tab));
      if (state.rec) { if (t.dataset.tab === 'sim') renderSim(); if (t.dataset.tab === 'stock') renderStock(); } // 숨어 있던 그래프를 지금 너비로 다시 그림
    }
  });
  let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (state.rec) { renderStock(); renderSim(); } }, 250); });
  $('q').addEventListener('input', search);
  $('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const h = $('results').querySelector('.hit'); if (h) pick(h.dataset.sym); } });
  ['cMode', 'cIn', 'cDpsSel', 'cTax', 'cFrac'].forEach((id) => $(id).addEventListener('input', renderCalc));
  ['sAmt', 'sYears', 'sDpsSel', 'sPg', 'sDg', 'sTax', 'sFee', 'sFx', 'sFrac', 'cOn', 'cYear', 'cPct', 'cCut', 'cRec'].forEach((id) => $(id).addEventListener('input', renderSim));
  ['cIn', 'sAmt'].forEach((id) => $(id).addEventListener('blur', () => { const v = parseNum($(id).value); if (v) $(id).value = v.toLocaleString('ko-KR'); }));
  $('cMode').addEventListener('change', () => { $('cIn').value = $('cMode').value === 'amount' ? '100,000,000' : '100'; renderCalc(); });
  $('cOn').addEventListener('change', () => { if ($('cOn').checked) $('crashBox').open = true; });

  // ---------- 시작 ----------
  $('verTop').textContent = 'v' + APP_VERSION;
  $('verInfo').textContent = 'v' + APP_VERSION;
  if (window.updButton) $('upd').innerHTML = window.updButton(APP_VERSION);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  loadIndex().then(() => pick(localStorage.getItem('dm-last') || '005930.KS')).catch(() => {
    $('stockCard').innerHTML = '<p>자료 목록(data/index.json)을 못 받았습니다. 데이터 없음.</p>';
  });
  window.DM = { state, simParams }; // 점검용
})();
