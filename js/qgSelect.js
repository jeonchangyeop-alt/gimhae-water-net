/**
 * 김해관망관리 - 편집 막대 '객체 선택' 도구 + 여러 객체 속성 함께 수정 (js/qgSelect.js, 2026-12-12 사용자 요청: QGIS 처럼)
 *
 * 선택 도구(편집 막대의 화살표): '현재 레이어'의 객체만 고름
 *   · 누르기 = 그것만 선택, Shift+누르기 = 더하기/빼기, 끌기 = 사각형 안 선택, Shift+끌기 = 더함, Ctrl(Alt)+끌기 = 뺌
 *   · Space 를 누른 채 끌기·휠 누른 채 끌기 = 지도 이동, Esc = 선택 비우기 → 도구 끄기
 *   · Delete = 고른 것 지우기 (편집 중이면 편집 세션에 모음)
 * 속성 창(편집 막대의 표 아이콘 또는 다중 선택 목록 [속성 함께 수정]):
 *   · 모두 같은 값은 그대로 보이고, 값이 다른 항목은 빈칸 + '(여러 값)' 표시 (QGIS 다중 편집 모드)
 *   · 고친 항목만 고른 객체 모두에 적용. 편집 중이면 편집 세션에 모았다가 편집을 끌 때 반영, 아니면 바로 저장
 */
(function () {
    'use strict';

    const $ = (id) => document.getElementById(id);
    const mm = () => window.mapManager;
    const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const isTouch = () => (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);
    const optVal = (o) => (typeof o === 'object' ? o.v : o);
    const optLabel = (o) => (typeof o === 'object' ? `${o.l} (${o.v})` : o);

    let on = false, layer = null;
    let sel = [];                 // 선택 결과 {item, sel, facility}
    let drag = null, spacePan = false, dragWas = null;
    const pointers = new Set();
    let box = null;

    const idOf = (h) => h.item.id;
    function show() {
        const m = mm();
        if (!m) return;
        if (sel.length >= 2) {
            m.multiSel = sel.slice();
            m.gisSelection = null;
            m.gisSelectionMulti = sel.map(h => h.sel);
            if (m.gisCanvasLayer) m.gisCanvasLayer.redraw();
            if (typeof window.showMultiSelection === 'function') window.showMultiSelection(sel.slice());
        } else if (sel.length === 1) {
            m.clearMultiSelect();
            m._lastPickHit = sel[0];
            m.setGisSelection(sel[0].sel);
            if (typeof m.onFacilitySelect === 'function') m.onFacilitySelect(sel[0].facility);
        } else {
            m.clearMultiSelect();
            m.clearGisSelection();
        }
        if (window.QgEdit) window.QgEdit.sync();
    }
    function setSel(list, mode) {   // mode: 'set' | 'add' | 'sub' | 'toggle'
        const ids = new Set(sel.map(idOf));
        if (mode === 'set') sel = list.slice();
        else if (mode === 'add') list.forEach(h => { if (!ids.has(idOf(h))) { sel.push(h); ids.add(idOf(h)); } });
        else if (mode === 'sub') { const rm = new Set(list.map(idOf)); sel = sel.filter(h => !rm.has(idOf(h))); }
        else if (mode === 'toggle') list.forEach(h => { if (ids.has(idOf(h))) sel = sel.filter(x => idOf(x) !== idOf(h)); else sel.push(h); });
        show();
    }

    function ensureBox() {
        const m = mm();
        if (box || !m || !m.map) return;
        box = document.createElement('div');
        box.className = 'qg-sel-box';
        box.style.display = 'none';
        m.map.getContainer().appendChild(box);
    }
    function drawBox() {
        if (!box) return;
        if (!drag || !drag.moved) { box.style.display = 'none'; return; }
        const x = Math.min(drag.x0, drag.x), y = Math.min(drag.y0, drag.y);
        box.style.display = 'block';
        box.style.left = x + 'px'; box.style.top = y + 'px';
        box.style.width = Math.abs(drag.x - drag.x0) + 'px'; box.style.height = Math.abs(drag.y - drag.y0) + 'px';
        box.classList.toggle('sub', !!drag.sub);
    }
    const BLOCK_TARGET = '.leaflet-control-container, .leaflet-popup, .leaflet-marker-icon, button, input, select, textarea, a, .field-add-bar, .qg-edit-bar, .map-toolbar-group, #mapRightFabs';
    const BLOCK_TARGET_PT = BLOCK_TARGET.replace('.leaflet-marker-icon, ', '');
    function relPt(e) {
        const r = mm().map.getContainer().getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    function onDown(e) {
        if (!on || spacePan) return;
        pointers.add(e.pointerId);
        if (pointers.size > 1) { drag = null; if (hold) hold.cancel(); drawBox(); return; }
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.target && e.target.closest && e.target.closest(BLOCK_TARGET_PT)) return;
        const p = relPt(e);
        drag = { id: e.pointerId, x0: p.x, y0: p.y, x: p.x, y: p.y, moved: false, shift: e.shiftKey, sub: e.ctrlKey || e.altKey || e.metaKey };
        if (hold) hold.down(e, () => { drag = null; drawBox(); });
    }
    let hold = null;   // 휴대폰: 꾹 누른 뒤 끌면 지도 이동 (map.js gisHoldPan)
    let raf = 0;
    function onMove(e) {
        if (hold && hold.move(e)) return;
        if (!drag || e.pointerId !== drag.id) return;
        const p = relPt(e);
        drag.x = p.x; drag.y = p.y;
        if (!drag.moved && Math.hypot(p.x - drag.x0, p.y - drag.y0) > (e.pointerType === 'mouse' ? 5 : 10)) {
            if (hold) hold.cancel();
            drag.moved = true;
            try { mm().map.getContainer().setPointerCapture(e.pointerId); } catch (er) {}
        }
        if (drag.moved && !raf) raf = requestAnimationFrame(() => { raf = 0; drawBox(); });
    }
    let lastMs = 0;
    function onUp(e) {
        pointers.delete(e.pointerId);
        if (hold && hold.up(e)) return;
        if (!drag || e.pointerId !== drag.id) return;
        const d = drag;
        drag = null;
        drawBox();
        if (e.type === 'pointercancel') return;
        const m = mm();
        const t0 = performance.now();
        if (d.moved) {
            const items = m.itemsInRect(layer, { x: d.x0, y: d.y0 }, { x: d.x, y: d.y });
            const hits = items.map(it => m.hitOfItem(it)).filter(Boolean);
            setSel(hits, d.sub ? 'sub' : d.shift ? 'add' : 'set');
            say(hits.length ? `${d.sub ? '뺌' : '선택'} ${hits.length}개 · 모두 ${sel.length}개` : '사각형 안에 이 레이어 객체가 없습니다');
        } else {
            const ll = m.map.containerPointToLatLng([d.x, d.y]);
            const hit = m.pickFacilityAt(ll, layer);
            if (!hit) { if (!d.shift && sel.length) { sel = []; mm().releaseSelection(); if (window.QgEdit) window.QgEdit.sync(); } }
            else setSel([hit], d.shift ? 'toggle' : 'set');
        }
        lastMs = performance.now() - t0;
    }
    function onKey(e) {
        if (!on) return;
        const tag = (e.target && e.target.tagName) || '';
        if (/INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable)) return;
        if (document.querySelector('.svm-backdrop')) return;
        const mp = mm().map;
        if (e.code === 'Space') {
            e.preventDefault();
            if (e.type === 'keydown' && !spacePan) {
                spacePan = true; drag = null; drawBox();
                if (mp.dragging) mp.dragging.enable();
                mp.getContainer().classList.add('survey-panning');
            } else if (e.type === 'keyup' && spacePan) {
                spacePan = false;
                if (mp.dragging) mp.dragging.disable();
                mp.getContainer().classList.remove('survey-panning');
            }
            return;
        }
        if (e.type !== 'keydown') return;
        if ((e.key === 'Delete') && sel.length) {
            e.preventDefault(); e.stopPropagation();
            deleteSel();
        } else if (e.key === 'Escape') {
            e.preventDefault(); e.stopPropagation();
            if (drag) { drag = null; drawBox(); }
            else if (sel.length) setSel([], 'set');
            else stop();
        } else if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) {
            // Ctrl+A = 화면에 보이는 이 레이어 객체 모두
            e.preventDefault(); e.stopPropagation();
            const m = mm(), sz = m.map.getSize();
            setSel(m.itemsInRect(layer, { x: 0, y: 0 }, { x: sz.x, y: sz.y }).map(it => m.hitOfItem(it)).filter(Boolean), 'set');
            say(`화면 안 ${sel.length}개 선택`);
        }
    }
    function say(t, ms) { if (window.QgEdit && window.QgEdit.say) window.QgEdit.say(t, ms); }

    function start(key) {
        const m = mm();
        if (!m || !m.map || !key) return;
        if (on) stop(true);
        on = true; layer = key; sel = [];
        ensureBox();
        const c = m.map.getContainer();
        c.addEventListener('pointerdown', onDown, true);
        window.addEventListener('pointermove', onMove, true);
        window.addEventListener('pointerup', onUp, true);
        window.addEventListener('pointercancel', onUp, true);
        document.addEventListener('keydown', onKey, true);
        document.addEventListener('keyup', onKey, true);
        if (m.map.dragging) { dragWas = m.map.dragging.enabled(); m.map.dragging.disable(); }
        if (m.map.boxZoom) m.map.boxZoom.disable();
        if (m.map.doubleClickZoom) m.map.doubleClickZoom.disable();
        c.classList.add('survey-selecting');
        hold = window.gisHoldPan ? window.gisHoldPan(m.map) : null;
        // 지금 고른 것이 이 레이어 것이면 그대로 이어서
        const cur = m.multiSel && m.multiSel.length ? m.multiSel : m._lastPickHit && m.gisSelection ? [m._lastPickHit] : [];
        const lk = (h) => (h.item._added ? h.item._vis : (window.gisEditLayerById(h.item.id) || {}).layer);
        sel = cur.filter(h => h && h.item && lk(h) === key);
        say(isTouch() ? '객체를 누르거나 끌어서 사각형으로 고르세요 · 꾹 누른 뒤 끌면 지도 이동' : '누르기·끌기로 선택 · Shift 더하기 · Ctrl 빼기 · Space/휠 끌기 = 지도 이동 · Delete 지우기 · Esc 끝', 6000);
    }
    function stop(keepSel) {
        const m = mm();
        if (!on) return;
        on = false; drag = null; spacePan = false; pointers.clear();
        if (hold) { hold.cancel(); hold = null; }
        drawBox();
        if (m && m.map) {
            const c = m.map.getContainer();
            c.removeEventListener('pointerdown', onDown, true);
            window.removeEventListener('pointermove', onMove, true);
            window.removeEventListener('pointerup', onUp, true);
            window.removeEventListener('pointercancel', onUp, true);
            document.removeEventListener('keydown', onKey, true);
            document.removeEventListener('keyup', onKey, true);
            if (m.map.dragging && dragWas !== false) m.map.dragging.enable();
            if (m.map.boxZoom) m.map.boxZoom.enable();
            if (m.map.doubleClickZoom) m.map.doubleClickZoom.enable();
            c.classList.remove('survey-selecting', 'survey-panning');
        }
        if (!keepSel) sel = [];
        if (window.QgEdit) window.QgEdit.sync();
    }

    async function deleteSel() {
        if (!sel.length || !window.LayerEdit) return;
        const items = sel.map(h => h.item);
        const m = mm();
        if (m) m.clearMultiSelect();
        sel = [];
        await window.LayerEdit.deleteItems(items);
        if (window.LayerEdit.isBusy && window.LayerEdit.isBusy()) window.LayerEdit.stop();
        show();
    }

    // ───────────────────────── 여러 객체 속성 함께 수정 ─────────────────────────
    function currentItems() {
        const m = mm();
        if (on && sel.length) return sel.map(h => h.item);
        if (m && m.multiSel && m.multiSel.length) return m.multiSel.map(h => h.item);
        if (m && m.gisSelection && m.gisSelection.item) return [m.gisSelection.item];
        return [];
    }
    async function openAttr(items) {
        const FE = window.FacilityEditor, ES = window.EditSession;
        items = (items && items.length ? items : currentItems()).filter(Boolean);
        if (!FE || !ES) return;
        if (!items.length) { say('먼저 선택 도구로 객체를 고르세요'); return; }
        await FE.loadAttrs();
        // 저장 전에 추가한 객체는 최신 모습으로
        items = items.map(it => (it._added && FE.getAdded(it.id)) || it);
        const form = FE.attrForm(items);
        if (!form || !form.fields.length) { alert('고른 객체에 함께 고칠 수 있는 속성 항목이 없습니다.'); return; }
        const lk = FE.layerKeyOf(form.rows[0].f);
        const sameLayer = form.rows.every(r => FE.layerKeyOf(r.f) === lk);
        const sesOn = ES.isOn(lk);
        const n = form.rows.length;
        const fieldRow = (fd) => {
            const c = form.common[fd.key];
            const ph = c.same ? (fd.placeholder || '') : `(여러 값 · ${c.n}가지)`;
            const v = c.same ? c.v : '';
            let input;
            if (fd.type === 'select') {
                const opts = fd.options.slice();
                input = `<select class="qa-in" data-key="${fd.key}">${c.same ? '' : '<option value="__keep" selected>(여러 값 · 그대로)</option>'}${opts.map(o => `<option value="${esc(optVal(o))}" ${c.same && String(v) === String(optVal(o)) ? 'selected' : ''}>${optVal(o) ? esc(optLabel(o)) : '선택 안 함'}</option>`).join('')}</select>`;
            } else {
                const tp = fd.type === 'number' ? 'number' : fd.type === 'date' ? 'date' : 'text';
                input = `<input class="qa-in" data-key="${fd.key}" type="${tp}" ${fd.step ? `step="${fd.step}"` : ''} value="${esc(v)}" placeholder="${esc(ph)}">`;
            }
            return `<tr data-key="${fd.key}" class="${c.same ? '' : 'qa-mixed'}"><th>${esc(fd.label)}${fd.unit ? ` <small>(${esc(fd.unit)})</small>` : ''}</th><td>${input}</td><td class="qa-flag" title="${c.same ? '모두 같은 값' : '객체마다 값이 다름'}">${c.same ? '' : '≠'}</td></tr>`;
        };
        const listHtml = form.rows.map((r, i) => `<li data-i="${i}">${esc(r.f._added ? (r.f._pending ? '저장 전 ' : '현장 추가 ') : '')}${esc(r.f.id)}</li>`).join('');
        const wrap = document.createElement('div');
        wrap.className = 'svm-backdrop qa-back';
        wrap.innerHTML = `<div class="svm-card qa-card" role="dialog">
            <div class="svm-head"><b>객체 속성 · ${esc(form.layerName)} ${n}개${sameLayer ? '' : ' (여러 레이어)'}</b><button type="button" class="svm-x" data-r="x">✕</button></div>
            <div class="svm-body qa-body">
                <ul class="qa-list">${listHtml}</ul>
                <div class="qa-form">
                    <div class="qa-tip">${n >= 2 ? '같은 값은 그대로 보이고, <b>값이 다른 항목은 빈칸</b>(≠)입니다. 고친 항목만 고른 객체 모두에 들어갑니다.' : '고친 항목만 저장됩니다.'}${form.skipped ? ` <br><span class="qa-warn">속성을 고칠 수 없는 ${form.skipped}개는 뺐습니다.</span>` : ''}</div>
                    <div class="qa-tbl"><table class="qa-table">${form.fields.map(fieldRow).join('')}</table></div>
                    <div class="qa-tip">${sesOn ? '편집 중인 레이어 → 모아 두었다가 <b>편집을 끌 때 반영</b>합니다.' : '편집 중이 아니라서 <b>바로 저장</b>합니다.'}</div>
                </div>
            </div>
            <div class="svm-foot">
                <span class="qa-changed" id="qaChanged"></span>
                <button type="button" class="svm-btn" data-r="x">취소</button>
                <button type="button" class="svm-btn primary" data-r="ok">적용</button>
            </div></div>`;
        document.body.appendChild(wrap);
        if (window.L) { L.DomEvent.disableClickPropagation(wrap); L.DomEvent.disableScrollPropagation(wrap); }
        if (window.ColResize) window.ColResize.attachAttr(wrap.querySelector('.qa-card'));
        const changed = new Set();
        const mark = (inp) => {
            const k = inp.dataset.key, c = form.common[k];
            const v = inp.value;
            const ch = inp.tagName === 'SELECT' ? v !== '__keep' && !(c.same && String(v) === String(c.v)) : (c.same ? String(v) !== String(c.v) : v !== '');
            if (ch) changed.add(k); else changed.delete(k);
            inp.closest('tr').classList.toggle('qa-ch', ch);
            $('qaChanged').textContent = changed.size ? `바꿀 항목 ${changed.size}개` : '';
        };
        wrap.querySelectorAll('.qa-in').forEach(inp => { inp.addEventListener('input', () => mark(inp)); inp.addEventListener('change', () => mark(inp)); });
        wrap.querySelectorAll('.qa-list li').forEach(li => li.onclick = () => {
            const r = form.rows[Number(li.dataset.i)], m = mm();
            if (!r || !m || !m.map) return;
            const it = r.f;
            const p = it.lat !== undefined && !(it.coordinates || it.c) ? [it.lat, it.lng] : (it.coordinates || it.c || [])[Math.floor(((it.coordinates || it.c || []).length - 1) / 2)];
            if (p) m.map.setView(p, Math.max(m.map.getZoom(), 18), { animate: true });
            wrap.querySelectorAll('.qa-list li').forEach(x => x.classList.toggle('on', x === li));
        });
        const close = () => { wrap.remove(); document.removeEventListener('keydown', onEsc, true); };
        const onEsc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
        document.addEventListener('keydown', onEsc, true);
        wrap.querySelectorAll('[data-r="x"]').forEach(b => b.onclick = close);
        wrap.querySelector('[data-r="ok"]').onclick = async () => {
            if (!changed.size) { close(); return; }
            const nv = {};
            changed.forEach(k => { nv[k] = wrap.querySelector(`.qa-in[data-key="${k}"]`).value; });
            const t0 = performance.now();
            const cnt = FE.queueAttrs(form.rows.map(r => r.f), nv, '');
            const ms = performance.now() - t0;
            close();
            if (sesOn) { say(`${cnt}개 객체 속성 ${changed.size}항목 수정 · 저장 전 (편집을 끌 때 반영) · ${ms.toFixed(0)}ms`, 4000); return; }
            // 편집 중이 아니면 이 수정만 바로 저장
            const layers = [...new Set(form.rows.map(r => FE.layerKeyOf(r.f)))];
            const before = ES.count(layers);
            const res = await ES.commit(layers);
            if (res === 'cancel') { ES.discard(layers); say('이름을 넣지 않아 취소했습니다'); return; }
            if (res === 'error') { ES.discard(layers); alert('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'); return; }
            if (before) setTimeout(() => alert(`[저장 완료] ${cnt}개 객체 속성 수정\n${ES.resultMsg(res)}`), 30);
        };
        setTimeout(() => { const f0 = wrap.querySelector('.qa-in'); if (f0) f0.focus(); }, 0);
        return wrap;
    }

    window.QgSelect = {
        start, stop, isOn: () => on, layer: () => layer,
        selected: () => sel.slice(), setSel, deleteSel, openAttr,
        _lastMs: () => lastMs
    };
})();
