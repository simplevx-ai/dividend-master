/* 배당 마스터 그래프 — 외부 라이브러리 없이 SVG 로 그린다. */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; };

  /** 눈금: 4~5칸이 되도록 1·2·2.5·5 단위로 */
  function niceAxis(v) {
    if (!(v > 0)) return { max: 1, n: 4 };
    const raw = v / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), r = raw / p;
    const step = (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * p;
    const n = Math.max(1, Math.ceil(v / step - 1e-9));
    return { max: n * step, n };
  }

  /** 여러 줄 그래프. series=[{name,color,points:[[x,y]]}], opt={marks:[5,10,20], yFmt, xFmt, yMin0} */
  function line(box, series, opt) {
    box.innerHTML = '';
    const W = Math.max(320, Math.min(640, box.clientWidth || 640)), H = Math.round(Math.max(220, 300 * W / 640)), L = 54, R = 12, T = 14, B = 30;
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': opt.label || '그래프' });
    const xs = series.flatMap((s) => s.points.map((p) => p[0])), ys = series.flatMap((s) => s.points.map((p) => p[1]));
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    const ax = niceAxis(Math.max(...ys)), yMax = ax.max, yMin = 0;
    const X = (x) => L + (x - x0) / Math.max(1e-9, x1 - x0) * (W - L - R);
    const Y = (y) => T + (1 - (y - yMin) / (yMax - yMin)) * (H - T - B);
    for (let i = 0; i <= ax.n; i++) {
      const v = yMin + (yMax - yMin) * i / ax.n, y = Y(v);
      svg.appendChild(el('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'grid' }));
      svg.appendChild(el('text', { x: L - 6, y: y + 4, 'text-anchor': 'end', class: 'tick' }, opt.yFmt ? opt.yFmt(v) : v));
    }
    const span = x1 - x0, step = span <= 10 ? (W < 480 && span > 5 ? 2 : 1) : W < 480 || span > 20 ? 5 : 2;
    for (let x = x0; x <= x1; x += step) svg.appendChild(el('text', { x: X(x), y: H - 12, 'text-anchor': 'middle', class: 'tick' }, opt.xFmt ? opt.xFmt(x) : x));
    (opt.marks || []).filter((m) => m > x0 && m <= x1).forEach((m) => {
      svg.appendChild(el('line', { x1: X(m), x2: X(m), y1: T, y2: H - B, class: 'mark' }));
    });
    series.forEach((s) => {
      const d = s.points.map((p, i) => (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join(' ');
      svg.appendChild(el('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 2.4, 'stroke-linejoin': 'round', 'stroke-dasharray': s.dash || '' }));
      (opt.marks || []).forEach((m) => {
        const p = s.points.find((q) => q[0] === m);
        if (p) svg.appendChild(el('circle', { cx: X(p[0]), cy: Y(p[1]), r: 3.6, fill: s.color }));
      });
    });
    box.appendChild(svg);
    const lg = document.createElement('div'); lg.className = 'legend';
    lg.innerHTML = series.map((s) => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join('');
    box.appendChild(lg);
  }

  /** 연도별 막대(정기 + 특별 쌓기). rows=[{year, regular, special}] */
  function bars(box, rows, opt) {
    box.innerHTML = '';
    if (!rows.length) { box.innerHTML = '<p class="muted">배당 자료 없음</p>'; return; }
    const W = Math.max(320, Math.min(640, box.clientWidth || 640)), H = Math.round(Math.max(190, 240 * W / 640)), L = 50, R = 8, T = 12, B = 28;
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': opt.label || '연도별 배당' });
    const ax = niceAxis(Math.max(...rows.map((r) => r.regular + r.special))), yMax = ax.max;
    const Y = (v) => T + (1 - v / yMax) * (H - T - B);
    for (let i = 0; i <= ax.n; i++) {
      const v = yMax * i / ax.n, y = Y(v);
      svg.appendChild(el('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'grid' }));
      svg.appendChild(el('text', { x: L - 6, y: y + 4, 'text-anchor': 'end', class: 'tick' }, opt.yFmt ? opt.yFmt(v) : v));
    }
    const bw = (W - L - R) / rows.length;
    rows.forEach((r, i) => {
      const x = L + i * bw + bw * 0.15, w = bw * 0.7;
      const yr = Y(r.regular), ys = Y(r.regular + r.special);
      svg.appendChild(el('rect', { x, y: yr, width: w, height: H - B - yr, class: r.partial ? 'bar partial' : 'bar' }, null));
      if (r.special > 0) svg.appendChild(el('rect', { x, y: ys, width: w, height: yr - ys, class: 'bar special' }));
      const every = Math.max(1, Math.ceil(rows.length / (W < 480 ? 5 : 10)));
      if (i % every === 0 || i === rows.length - 1) svg.appendChild(el('text', { x: x + w / 2, y: H - 10, 'text-anchor': 'middle', class: 'tick' }, String(r.year).slice(2) + '년'));
      const t = el('title', {}, `${r.year}년: 정기 ${opt.yFmt(r.regular)}${r.special ? ' + 특별 ' + opt.yFmt(r.special) : ''}${r.partial ? ' (올해, 아직 안 끝남)' : ''}`);
      svg.lastChild.appendChild(t);
    });
    box.appendChild(svg);
    const lg = document.createElement('div'); lg.className = 'legend';
    lg.innerHTML = '<span><i class="lg-bar"></i>정기 배당</span><span><i class="lg-special"></i>특별 배당</span><span><i class="lg-partial"></i>올해(진행 중)</span>';
    box.appendChild(lg);
  }

  window.Chart = { line, bars };
})();
