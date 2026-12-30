/**
 * 공급량 그래프 색 (2026-12-28 사용자 요청: 보는 사람마다 보기 좋게 배경·라벨 색 고르기, 한 번 고르면 해당 그래프 모두)
 *  - 쓰는 곳: 1.공급량 분석 그래프(app.js renderSupplyAnalyticsChart) · 블록 공급량 그래프 창(modernManage.js, 유수율 리포트·현대화관리)
 *  - bg 배경, mnf 야간최소 선(점·오른쪽 축도), lab 야간최소 라벨(점 위 숫자, 2026-12-28 선과 따로), num 막대 안 일공급량 숫자. 이 기기에만 저장(localStorage chart_style_v1)
 *  - 배경 '자동' = 밤/낮모드를 따름(예전 모양 그대로). 배경에 묻혀 안 보이는 색이면 기본색(빨강)으로 그림
 */
(function () {
    'use strict';
    const KEY = 'chart_style_v1';
    const BG = [['auto', '자동', ''], ['white', '흰색', '#FFFFFF'], ['gray', '연회색', '#F1F5F9'], ['cream', '아이보리', '#FFFBEB'], ['navy', '네이비', '#0F1F3D'], ['dark', '진회색', '#1F2937'], ['black', '검정', '#000000']];
    const COL = [['red', '빨강', '#FF3B30'], ['white', '흰색', '#FFFFFF'], ['black', '검정', '#111111'], ['yellow', '노랑', '#FACC15'], ['orange', '주황', '#F97316'], ['green', '초록', '#16A34A'], ['sky', '하늘', '#38BDF8'], ['pink', '분홍', '#EC4899']];
    const DEF = { bg: 'auto', mnf: 'red', lab: 'red', num: 'white' };
    const hex = (L, k) => (L.find((x) => x[0] === k) || [])[2];
    let st = { ...DEF };
    try { const v = JSON.parse(localStorage.getItem(KEY)) || {}; if (BG.some((x) => x[0] === v.bg)) st.bg = v.bg; if (hex(COL, v.mnf)) st.mnf = st.lab = v.mnf; if (hex(COL, v.lab)) st.lab = v.lab; if (hex(COL, v.num)) st.num = v.num; } catch (e) {}
    const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const seen = (c, bg) => contrast(c, bg) >= 1.7;
    /** 지금 그래프에 쓸 색 */
    function get() {
        const night = document.body.classList.contains('theme-navy'), bg = hex(BG, st.bg) || (night ? '#111827' : '#FFFFFF'), dark = lum(bg) < 0.2;
        const pick = (k) => (seen(hex(COL, k), bg) ? hex(COL, k) : hex(COL, 'red'));
        return {
            bg, dark, mnf: pick(st.mnf), lab: pick(st.lab), num: hex(COL, st.num),
            title: dark ? '#CBD5E1' : '#475569', tick: dark ? '#CBD5E1' : '#64748B', xtick: dark ? '#E2E8F0' : '#334155', legend: dark ? '#E2E8F0' : '#475569',
            grid: dark ? 'rgba(255, 255, 255, 0.12)' : lum(bg) > 0.97 ? '#F1F5F9' : 'rgba(15, 23, 42, 0.08)', xgrid: dark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(15, 23, 42, 0.03)',
            // 목표야간최소유량 글상자
            target: 'position:absolute;top:10px;right:20px;z-index:10;font-size:11.5px;padding:4px 12px;border-radius:6px;font-weight:800;pointer-events:none;'
                + (dark ? 'color:#34D399;background:#064E3B;border:1.5px solid #059669;box-shadow:0 2px 6px rgba(0,0,0,0.3);' : 'color:#16A34A;background:#FFFFFF;border:1.5px solid #86EFAC;box-shadow:0 2px 6px rgba(0,0,0,0.06);')
        };
    }
    /** 배경을 그래프 안에 칠함(그림으로 저장해도 배경이 남게). new Chart 의 plugins 에 넣음 */
    const plugin = { id: 'csBg', beforeDraw(c) { const x = c.ctx; x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-over'; x.fillStyle = get().bg; x.fillRect(0, 0, c.canvas.width, c.canvas.height); x.restore(); } };

    function changed() {
        try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {}
        document.dispatchEvent(new CustomEvent('chart-style-change'));
    }

    // ── 고르는 창 ──
    let pop = null, from = null;
    const close = () => { if (!pop) return; pop.remove(); pop = null; from = null; document.removeEventListener('pointerdown', out, true); document.removeEventListener('keydown', key, true); window.removeEventListener('resize', close); };
    const out = (e) => { if (pop && !pop.contains(e.target) && !(from && from.contains(e.target))) close(); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    function draw() {
        const c = get();
        const row = (k, t, L, sub) => `<div class="cs-row"><b>${t}</b>${sub ? `<small>${sub}</small>` : ''}<div>${L.map(([v, n, h]) => { const hid = (k === 'mnf' || k === 'lab') && !seen(h, c.bg); return `<button type="button" data-k="${k}" data-v="${v}" class="${st[k] === v ? 'on' : ''}" title="${n}${hid ? ' (이 배경에서는 안 보임)' : ''}" ${hid ? 'disabled' : ''} aria-pressed="${st[k] === v}"><i style="background:${h || 'linear-gradient(135deg,#FFFFFF 50%,#111827 50%)'}"></i><span>${n}</span></button>`; }).join('')}</div></div>`;
        pop.innerHTML = `<div class="cs-head"><b>그래프 색</b><button type="button" class="cs-x" title="닫기">✕</button></div>
            ${row('bg', '배경', BG, '자동 = 밤/낮모드를 따름')}${row('mnf', '야간최소 선', COL, '선·점·오른쪽 눈금')}${row('lab', '야간최소 라벨', COL, '점 위 숫자')}${row('num', '일공급량 숫자', COL, '막대 안')}
            <div class="cs-foot"><span>공급량 그래프 모두에 적용 · 이 기기에 기억</span><button type="button" class="cs-reset">기본값</button></div>`;
        pop.querySelectorAll('[data-k]').forEach((b) => { b.onclick = () => { st[b.dataset.k] = b.dataset.v; changed(); draw(); }; });
        pop.querySelector('.cs-x').onclick = close;
        pop.querySelector('.cs-reset').onclick = () => { st = { ...DEF }; changed(); draw(); };
    }
    const open = (btn) => popup(btn, draw);
    function popup(btn, fill) {
        if (pop) { const same = from === btn; close(); if (same) return; }
        from = btn;
        pop = document.createElement('div'); pop.className = 'cs-pop'; pop.setAttribute('role', 'dialog');
        document.body.appendChild(pop); fill();
        const r = btn.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
        pop.style.left = Math.max(6, Math.min(r.right - w, innerWidth - w - 6)) + 'px';
        pop.style.top = (r.bottom + 6 + h <= innerHeight ? r.bottom + 6 : Math.max(6, Math.min(r.top - h - 6, innerHeight - h - 6))) + 'px';
        document.addEventListener('pointerdown', out, true); document.addEventListener('keydown', key, true); window.addEventListener('resize', close);
    }
    // ── 그림(PNG) 저장 (2026-12-30 사용자 요청: 블록명을 넣어서 / 지금처럼 없이 고르기) ──
    /** 그래프 위에 블록명 줄을 붙인 새 캔버스. 그래프 자체는 그대로 */
    function withName(cv, name) {
        const ch = window.Chart && Chart.getChart(cv), k = (ch && ch.currentDevicePixelRatio) || 1, H = Math.round(46 * k), c = get();
        const o = document.createElement('canvas'); o.width = cv.width; o.height = cv.height + H;
        const x = o.getContext('2d'), font = (px) => `bold ${px * k}px ${getComputedStyle(document.body).fontFamily}`;
        x.fillStyle = c.bg; x.fillRect(0, 0, o.width, o.height);
        x.fillStyle = c.dark ? '#F8FAFC' : '#0F172A'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = font(24);
        x.fillText(name, o.width / 2, H * 0.56, o.width - 20 * k);
        x.drawImage(cv, 0, H);
        return o;
    }
    /** o = { canvas(), name(), file() } — 누르는 순간의 그래프·블록명을 씀 */
    function savePng(btn, o) {
        popup(btn, () => {
            pop.classList.add('cs-save');
            pop.innerHTML = '<div class="cs-head"><b>그래프 그림 저장</b><button type="button" class="cs-x" title="닫기">✕</button></div><button type="button" data-n="1"><b>블록명 넣어서 저장</b><small></small></button><button type="button" data-n=""><b>블록명 없이 저장</b><small>그래프만</small></button>';
            pop.querySelector('[data-n="1"] small').textContent = `그래프 위에 '${o.name()}'`;
            pop.querySelector('.cs-x').onclick = close;
            pop.querySelectorAll('[data-n]').forEach((b) => { b.onclick = () => {
                const cv = o.canvas(), a = document.createElement('a'); close(); if (!cv) return;
                a.href = (b.dataset.n ? withName(cv, o.name()) : cv).toDataURL('image/png'); a.download = o.file(); a.click();
            }; });
        });
    }
    window.ChartStyle = { get, plugin, open, close, savePng, state: () => ({ ...st }), set: (v) => { Object.assign(st, v); changed(); } };
})();
