/**
 * 속성 칸 너비 조절 (2026-12-19 사용자 요청)
 *  - 오른쪽 정보창의 두 칸짜리 속성 표(시설물·블록·정수배수지·관망관리 입력창): 가운데 선을 끌면 왼쪽·오른쪽 칸 너비가 바뀜
 *  - 객체 속성 창(편집 막대 표 아이콘, js/qgSelect.js): 목록 | 항목 이름 | 값 칸과 창 너비
 *  마우스·손가락 모두 됨. 두 번 누르면 처음 너비. 저장은 이 기기(localStorage attr_cols_v1)에만.
 */
(function () {
    'use strict';
    const LS = 'attr_cols_v1', GRIDS = '.fe-grid, .attr-grid, .nm-form:not(.cols3)';
    const DEF = { dr: 0.5, list: 180, th: 190, card: 760 };
    let st = {};
    try { st = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) {}
    const save = () => { try { localStorage.setItem(LS, JSON.stringify(st)); } catch (e) {} };
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

    // 손잡이 하나: move(움직인 px, 시작값) · reset()
    function grip(cls, title, start, move, reset) {
        const g = document.createElement('div');
        g.className = 'col-grip ' + cls;
        g.title = title + ' (두 번 누르면 처음 너비)';
        let x0 = 0, v0 = 0, on = false;
        g.addEventListener('pointerdown', (e) => {
            if (e.button) return;
            on = true; x0 = e.clientX; v0 = start();
            try { g.setPointerCapture(e.pointerId); } catch (er) {}
            g.classList.add('on');
            e.preventDefault(); e.stopPropagation();
        });
        g.addEventListener('pointermove', (e) => { if (on) move(e.clientX - x0, v0); });
        const end = () => { if (!on) return; on = false; g.classList.remove('on'); save(); };
        g.addEventListener('pointerup', end);
        g.addEventListener('pointercancel', end);
        g.addEventListener('click', (e) => e.stopPropagation());
        g.addEventListener('dblclick', (e) => { e.stopPropagation(); reset(); save(); });
        return g;
    }

    // ── 정보창의 두 칸 표 ──
    function applyPanel(c) { c.style.setProperty('--dr', st.dr || DEF.dr); }
    function addGrips(c) {
        c.querySelectorAll(GRIDS).forEach(box => {
            if (box.querySelector(':scope > .col-grip')) return;
            box.classList.add('col-2');
            box.appendChild(grip('mid', '끌어서 두 칸 너비 조절', () => st.dr || DEF.dr,
                (dx, v) => { st.dr = Math.round(clamp(v + dx / Math.max(80, box.clientWidth), 0.22, 0.78) * 1000) / 1000; applyPanel(c); },
                () => { delete st.dr; applyPanel(c); }));
        });
    }
    function init() {
        const c = document.getElementById('facilityDetailContent');
        if (!c) return;
        applyPanel(c);
        addGrips(c);
        new MutationObserver(() => addGrips(c)).observe(c, { childList: true, subtree: true });
    }

    // ── 객체 속성 창 ──
    function attachAttr(card) {
        const body = card.querySelector('.qa-body'), list = card.querySelector('.qa-list'), tbl = card.querySelector('.qa-tbl');
        const apply = () => ['list', 'th', 'card'].forEach(k => { if (st[k]) card.style.setProperty('--qa-' + k, st[k] + 'px'); else card.style.removeProperty('--qa-' + k); });
        apply();
        const add = (host, cls, title, k, cur, lim, mul) => host.appendChild(grip(cls, title, cur,
            (dx, v) => { st[k] = Math.round(clamp(v + dx * (mul || 1), lim()[0], lim()[1])); apply(); },
            () => { delete st[k]; apply(); }));
        if (body && list) add(body, 'qa-g-list', '끌어서 목록 너비 조절', 'list', () => list.offsetWidth, () => [90, Math.max(120, card.clientWidth * 0.5)]);
        if (tbl) add(tbl, 'qa-g-th', '끌어서 항목 이름·값 칸 너비 조절', 'th', () => { const t = tbl.querySelector('th'); return t ? t.offsetWidth : DEF.th; }, () => [70, Math.max(90, tbl.clientWidth * 0.7)]);
        // 창은 화면 가운데에 있으므로 오른쪽 끝을 끈 만큼 양쪽으로 넓어짐 → 2배로 해야 끝이 손을 따라옴
        add(card, 'qa-g-card', '끌어서 창 너비 조절', 'card', () => card.offsetWidth, () => [Math.min(420, innerWidth - 24), innerWidth - 24], 2);
    }

    window.ColResize = { attachAttr };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
