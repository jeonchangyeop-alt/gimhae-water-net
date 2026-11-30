/**
 * 김해관망관리 - 떠 있는 창 끌어서 옮기기 (마우스·손가락 공용)
 *
 * 창의 머리(제목줄)를 잡고 끌면 창이 따라 움직임. 버튼·입력칸을 누를 때는 끌지 않음.
 * 위치는 CSS 'translate' 로만 옮겨 원래 배치(가운데 정렬 등)를 건드리지 않음.
 * 대상 (머리 → 창):
 *   - 현장 추가·조사항목 선택 도구 막대  .field-add-bar .fab-msg → .field-add-bar
 *   - 조사항목 지정·조건 선택 창           .svm-head → .svm-card
 *   - 레이어 라벨 설정 창                  .glc-modal-header → .glc-label-modal
 *   - 관리자 화면 등의 일반 창            .modal-card > .modal-header → .modal-card
 */
(function () {
    'use strict';

    const PAIRS = [
        ['.field-add-bar .fab-msg', '.field-add-bar'],
        ['.svm-head', '.svm-card'],
        ['.glc-modal-header', '.glc-label-modal'],
        ['.modal-card > .modal-header', '.modal-card']
    ];
    const SKIP = 'button, input, select, textarea, a, label';

    let drag = null;

    function findTarget(e) {
        if (e.button !== undefined && e.button !== 0) return null;
        const t = e.target;
        if (!t || !t.closest || t.closest(SKIP)) return null;
        for (const [h, w] of PAIRS) {
            const handle = t.closest(h);
            if (handle) {
                const win = handle.closest(w);
                if (win) return { handle, win };
            }
        }
        return null;
    }

    function current(win) {
        const v = (win.style.translate || '').split(' ').map(parseFloat);
        return { x: v[0] || 0, y: v[1] || 0 };
    }

    document.addEventListener('pointerdown', (e) => {
        const f = findTarget(e);
        if (!f) return;
        const c = current(f.win);
        drag = { win: f.win, handle: f.handle, id: e.pointerId, sx: e.clientX, sy: e.clientY, x0: c.x, y0: c.y, moved: false, rect: f.win.getBoundingClientRect() };
        try { f.handle.setPointerCapture(e.pointerId); } catch (err) {}
    }, true);

    document.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        let dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
        if (!drag.moved && Math.hypot(dx, dy) < 4) return;
        drag.moved = true;
        e.preventDefault();
        // 화면 밖으로 완전히 나가지 않게 (가장자리 40px 은 남김)
        const r = drag.rect, W = window.innerWidth, H = window.innerHeight, keep = 40;
        dx = Math.min(Math.max(dx, keep - r.right), W - keep - r.left);
        dy = Math.min(Math.max(dy, -r.top), H - keep - r.top);
        drag.win.style.translate = `${Math.round(drag.x0 + dx)}px ${Math.round(drag.y0 + dy)}px`;
        drag.win.classList.add('is-float-dragging');
    }, { passive: false });

    const end = (e) => {
        if (!drag || (e && e.pointerId !== drag.id)) return;
        try { drag.handle.releasePointerCapture(drag.id); } catch (err) {}
        drag.win.classList.remove('is-float-dragging');
        if (drag.moved) {
            // 끌기 직후 생기는 클릭은 무시 (지도 클릭으로 넘어가지 않게)
            const block = (ev) => { ev.stopPropagation(); ev.preventDefault(); window.removeEventListener('click', block, true); };
            window.addEventListener('click', block, true);
            setTimeout(() => window.removeEventListener('click', block, true), 30);
        }
        drag = null;
    };
    document.addEventListener('pointerup', end, true);
    document.addEventListener('pointercancel', end, true);
})();
