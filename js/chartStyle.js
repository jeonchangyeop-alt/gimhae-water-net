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
    /** 단추 아래 고르는 창: items = [{t 이름, s 설명, run}] */
    function choose(btn, title, items, foot) {
        popup(btn, () => {
            pop.classList.add('cs-save');
            pop.innerHTML = `<div class="cs-head"><b>${title}</b><button type="button" class="cs-x" title="닫기">✕</button></div>${items.map((x, i) => `<button type="button" data-n="${i}"><b>${x.t}</b><small>${x.s}</small></button>`).join('')}${foot ? `<p>${foot}</p>` : ''}`;
            pop.querySelector('.cs-x').onclick = close;
            pop.querySelectorAll('[data-n]').forEach((b) => { b.onclick = () => { close(); items[+b.dataset.n].run(); }; });
        });
    }
    /** o = { canvas(), name(), file() } — 누르는 순간의 그래프·블록명을 씀 */
    function savePng(btn, o) {
        const go = (withB) => () => { const cv = o.canvas(), a = document.createElement('a'); if (!cv) return; a.href = (withB ? withName(cv, o.name()) : cv).toDataURL('image/png'); a.download = o.file(); a.click(); };
        choose(btn, '그래프 그림 저장', [{ t: '블록명 넣어서 저장', s: `그래프 위에 '${o.name()}'`, run: go(true) }, { t: '블록명 없이 저장', s: '그래프만', run: go(false) }]);
    }

    // ── 그래프 위쪽에 쓰는 블록명(가운데)·글상자(오른쪽 위) (2026-12-30, 1.공급량 분석) ──
    const CHIP = { green: ['#16A34A', '#86EFAC', '#34D399', '#064E3B', '#059669'], red: ['#DC2626', '#FCA5A5', '#FCA5A5', '#7F1D1D', '#DC2626'], blue: ['#2563EB', '#93C5FD', '#BFDBFE', '#1E3A8A', '#3B82F6'], orange: ['#C2410C', '#FDBA74', '#FDBA74', '#7C2D12', '#EA580C'], gray: ['#475569', '#CBD5E1', '#E2E8F0', '#334155', '#64748B'] };
    let meas = null;
    /** chips = [[글, 색이름]], W = 그래프 폭. { plugin, top(그래프 위 여백) } — 첫 줄은 블록명 오른쪽에 들어가는 만큼, 넘치면 아랫줄 */
    function info(name, chips, W) {
        const fam = getComputedStyle(document.body).fontFamily, F = `bold 12px ${fam}`, FN = `bold 22px ${fam}`, H = 24, GAP = 6, R = 14;
        meas = meas || document.createElement('canvas').getContext('2d');
        meas.font = FN; const nw = name ? meas.measureText(name).width : 0;
        meas.font = F; const list = chips.map(([t, c]) => ({ t, c, w: Math.ceil(meas.measureText(t).width) + 20 })), rows = [[]];
        const room = (i) => (i === 0 && name ? W / 2 - nw / 2 - 24 : W - R * 2), len = (r) => r.reduce((s, x) => s + x.w + GAP, 0);
        list.forEach((x) => { let i = rows.length - 1; while (len(rows[i]) + x.w > room(i) && (rows[i].length || i === 0)) { rows.push([]); i++; } rows[i].push(x); });
        const top = Math.max(40, 8 + rows.length * (H + 5) + 4);
        const draw = (ch) => {
            const x = ch.ctx, cs = get(); x.save(); x.textBaseline = 'middle';
            if (name) { x.font = FN; x.textAlign = 'center'; x.fillStyle = cs.dark ? '#F8FAFC' : '#0F172A'; x.fillText(name, ch.width / 2, 8 + H / 2 + 1, ch.width - 20); }
            x.font = F; x.textAlign = 'left';
            rows.forEach((r, i) => {
                let left = ch.width - R - len(r) + GAP; const y = 8 + i * (H + 5);
                r.forEach((c) => {
                    const k = CHIP[c.c] || CHIP.gray; x.beginPath(); if (x.roundRect) x.roundRect(left, y, c.w, H, 6); else x.rect(left, y, c.w, H);
                    x.fillStyle = cs.dark ? k[3] : '#FFFFFF'; x.fill(); x.lineWidth = 1.5; x.strokeStyle = cs.dark ? k[4] : k[1]; x.stroke();
                    x.fillStyle = cs.dark ? k[2] : k[0]; x.fillText(c.t, left + 10, y + H / 2 + 1); left += c.w + GAP;
                });
            });
            x.restore();
        };
        return { top, plugin: { id: 'csInfo', beforeDraw: draw } };
    }
    window.ChartStyle = { get, plugin, open, close, savePng, choose, info, state: () => ({ ...st }), set: (v) => { Object.assign(st, v); changed(); } };
})();
