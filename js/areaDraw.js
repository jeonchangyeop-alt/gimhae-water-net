/**
 * 구역 그리기 (2026-12-24 사용자 요청): 지도에 다각형을 그리면 그 안의 배수관로·급수관로 연장이 나옴.
 *  - 관망도(지도 화면 모두): 오른쪽 위 [구역] 단추 → 목록 창에서 새로 그리기·켜고 끄기
 *  - 8.블록현황도: 도구 막대 [구역 ▾]. 켜 둔 구역은 인쇄에도 나옴 (단수 안내문 위치도에는 안 나옴)
 *  - 그린 구역(빈 곳 또는 이름표)을 누르면 정보창: 이름·배수관로·급수관로·합계·면적·색
 *
 * 연장 = 관로를 구역 경계에서 잘라 안쪽만 더함 (현장에서 추가한 관로 포함). 급수관로는 꺼 두어도 계산함.
 *  - 배수관로 = 켜 둔 상수관로 레이어 하나(mapManager.mainPipe: LM2 만 켰으면 LM2, 그 밖은 LM). 둘은 대부분 같은 관로라 더하면 두 배가 됨
 *  - 상수관로에는 용도코드가 급수(SAA005)인 관로도 있어 정보창에 그 길이를 따로 적음
 * 저장 = 이 기기 localStorage area_draw_v1 : [{id, name, c:[[lat,lng]…], color, m(관망도에 보임), s(블록현황도에 보임)}]
 */
(function () {
    'use strict';
    const LS = 'area_draw_v1', LS_SHOW = 'area_draw_show_v1';
    const COLORS = ['#7C3AED', '#E11D48', '#EA580C', '#CA8A04', '#16A34A', '#0891B2', '#2563EB', '#111827'];
    const $ = (id) => document.getElementById(id);
    const mm = () => window.mapManager;
    const gis = () => mm() && mm().map;
    const BS = () => window.BlockSheet;
    const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const col = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : COLORS[0]);
    let items = [], showMap = true;
    try { items = (JSON.parse(localStorage.getItem(LS) || '[]') || []).filter(a => a && Array.isArray(a.c) && a.c.length >= 3); } catch (e) {}
    try { showMap = localStorage.getItem(LS_SHOW) !== '0'; } catch (e) {}
    function save() { try { localStorage.setItem(LS, JSON.stringify(items)); } catch (e) { alert('이 기기에 구역을 저장하지 못했습니다. 새로고침하면 사라집니다.'); } }

    // ── 계산 ──────────────────────────────────────────────────
    // 위도 1도·경도 1도의 길이(m, WGS84)
    function deg(lat) {
        const p = lat * Math.PI / 180;
        return [111132.954 - 559.822 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p), 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p)];
    }
    function inRing(y, x, r) {
        let v = false;
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
            if ((r[i][0] > y) !== (r[j][0] > y) && x < (r[j][1] - r[i][1]) * (y - r[i][0]) / (r[j][0] - r[i][0]) + r[i][1]) v = !v;
        }
        return v;
    }
    function box(r) {
        let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
        r.forEach(p => { if (p[0] < a) a = p[0]; if (p[0] > b) b = p[0]; if (p[1] < c) c = p[1]; if (p[1] > d) d = p[1]; });
        return [a, b, c, d];
    }
    // 선분 p→q 가 r→s 와 만나는 자리(p→q 의 0~1), 안 만나면 -1
    function cut(p, q, r, s) {
        const ax = q[1] - p[1], ay = q[0] - p[0], bx = s[1] - r[1], by = s[0] - r[0], den = ax * by - ay * bx;
        if (!den) return -1;
        const cx = r[1] - p[1], cy = r[0] - p[0], t = (cx * by - cy * bx) / den, u = (cx * ay - cy * ax) / den;
        return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1;
    }
    // 관로 한 줄의 구역 안 길이(도 단위로 자른 뒤 m 로)
    function lineIn(pc, ring, bb, k) {
        let s = 0;
        for (let i = 1; i < pc.length; i++) {
            const p = pc[i - 1], q = pc[i];
            if (Math.max(p[0], q[0]) < bb[0] || Math.min(p[0], q[0]) > bb[1] || Math.max(p[1], q[1]) < bb[2] || Math.min(p[1], q[1]) > bb[3]) continue;
            const ts = [0, 1];
            for (let j = 0, n = ring.length; j < n; j++) { const t = cut(p, q, ring[j], ring[(j + 1) % n]); if (t > 0 && t < 1) ts.push(t); }
            ts.sort((a, b) => a - b);
            const L1 = Math.hypot((q[0] - p[0]) * k[0], (q[1] - p[1]) * k[1]);
            for (let j = 1; j < ts.length; j++) {
                const m = (ts[j - 1] + ts[j]) / 2;
                if (ts[j] > ts[j - 1] && inRing(p[0] + (q[0] - p[0]) * m, p[1] + (q[1] - p[1]) * m, ring)) s += L1 * (ts[j] - ts[j - 1]);
            }
        }
        return s;
    }
    function measure(ring) {
        const m = mm(), bb = box(ring), k = deg((bb[0] + bb[1]) / 2);
        let ar = 0, crossed = false;
        const n = ring.length;
        for (let i = 0, j = n - 1; i < n; j = i++) ar += (ring[j][1] - ring[0][1]) * (ring[i][0] - ring[0][0]) - (ring[i][1] - ring[0][1]) * (ring[j][0] - ring[0][0]);
        for (let i = 0; i < n && !crossed; i++) for (let j = i + 2; j < n; j++) {
            if (i === 0 && j === n - 1) continue;
            if (cut(ring[i], ring[i + 1], ring[j], ring[(j + 1) % n]) >= 0) { crossed = true; break; }
        }
        const r = { lm: 0, sp: 0, use: null, area: Math.abs(ar) / 2 * k[0] * k[1], crossed, main: m && m.mainPipe ? m.mainPipe().name : 'LM', ready: !!(m && m.spatialIndexLm && m.gisData) };
        if (!r.ready) return r;
        const fe = window.FacilityEditor, at = fe && fe.loadAttrsReady && fe.loadAttrsReady();
        const add = (ix, f) => { if (ix) ix.query(bb[0], bb[1], bb[2], bb[3], []).forEach(p => { if (p._deleted) return; const v = window.gisParts(p).reduce((s, c) => s + lineIn(c, ring, bb, k), 0); if (v) f(v, p); }); };
        if (at) r.use = 0;
        const main = m.mainPipe();
        add(main.ix, (v, p) => { r.lm += v; if (at && fe.attrsOf(p).saa === 'SAA005') r.use += v; });
        add(m.spatialIndexSp, (v) => { r.sp += v; });
        (fe && fe.addedFeatures ? fe.addedFeatures() : []).forEach(f => {
            if (f._geom !== 'line' || f._deleted) return;
            const v = f._vis;
            if (v === 'servicePipes') r.sp += lineIn(f.coordinates || f.c || [], ring, bb, k);
            else if (v === main.key) r.lm += lineIn(f.coordinates || f.c || [], ring, bb, k);
        });
        return r;
    }
    const calc = new Map();     // id → 계산값 (목록·정보창을 열 때 다시 계산)
    function of(a, again) { if (again || !calc.has(a.id) || !calc.get(a.id).ready) calc.set(a.id, measure(a.c)); return calc.get(a.id); }
    const fm = (v) => Math.round(v).toLocaleString() + ' m';
    const short = (v) => (v >= 1000 ? (v / 1000).toFixed(2) + 'km' : Math.round(v) + 'm');
    function overlaps(a, b) {
        const x = box(a), y = box(b);
        if (x[0] > y[1] || x[1] < y[0] || x[2] > y[3] || x[3] < y[2]) return false;
        if (a.some(p => inRing(p[0], p[1], b)) || b.some(p => inRing(p[0], p[1], a))) return true;
        return a.some((p, i) => b.some((q, j) => cut(p, a[(i + 1) % a.length], q, b[(j + 1) % b.length]) >= 0));
    }
    // 이름표 자리: 가장 넓게 트인 곳
    function center(ring) {
        try {
            const k = deg(ring[0][0]), o = ring[0], q = gisPolylabel(ring.map(p => [(p[1] - o[1]) * k[1], (p[0] - o[0]) * k[0]]), 2);
            const x = q.x === undefined ? q[0] : q.x, y = q.y === undefined ? q[1] : q.y;
            if (isFinite(x) && isFinite(y)) return [o[0] + y / k[0], o[1] + x / k[1]];
        } catch (e) {}
        const b = box(ring); return [(b[0] + b[1]) / 2, (b[2] + b[3]) / 2];
    }
    const poly = (a, renderer, pane) => L.polygon(a.c, Object.assign({ renderer, interactive: false, color: col(a.color), weight: 2.5, fillColor: col(a.color), fillOpacity: 0.16 }, pane ? { pane } : {}));
    function label(a, cls) {
        const r = of(a);
        return L.divIcon({ className: 'ad-lbl-wrap', iconSize: [0, 0], html: `<div class="ad-lbl ${cls || ''}" style="border-color:${col(a.color)}"><b style="color:${col(a.color)}">${esc(a.name)}</b><span>배수 ${short(r.lm)} · 급수 ${short(r.sp)}</span></div>` });
    }

    // ── 관망도에 그리기 ────────────────────────────────────────
    let group = null, rend = null;
    function pane(m) {
        if (!m.getPane('areaPane')) { const p = m.createPane('areaPane', m._rotatePane || undefined); p.style.zIndex = 585; p.style.pointerEvents = 'none'; }
        if (!rend) rend = L.svg({ pane: 'areaPane', padding: 0.5 });
        return rend;
    }
    function drawMap() {
        const m = gis();
        if (group) { group.remove(); group = null; }
        const list = showMap ? items.filter(a => a.m && !(draw && draw.edit === a && draw.view === 'map')) : [];
        const b = $('btnMapArea');
        if (b) b.classList.toggle('active', !!list.length);
        if (!m || !list.length) return;
        group = L.layerGroup().addTo(m);
        list.forEach(a => {
            poly(a, pane(m), 'areaPane').addTo(group);
            const mk = L.marker(center(a.c), { icon: label(a), keyboard: false, zIndexOffset: 400 }).addTo(group);
            mk.on('click', (e) => {
                if (window.__gisToolBusy && window.__gisToolBusy()) { if (mm()._forwardMarkerClick) mm()._forwardMarkerClick(mk, e); return; }
                L.DomEvent.stopPropagation(e);
                const o = e.originalEvent || {};
                openInfo(a, 'map', o.clientX, o.clientY);
            });
            mk._adRing = a.c;
        });
        if (!m._adZoom) { m._adZoom = true; m.on('zoomend', () => fitLabels(m, group)); }
        fitLabels(m, group);
    }
    // 블록현황도 (blockSheet.js 가 겹쳐 그릴 때 부름)
    function drawSheet(g, blk, renderer) {
        items.filter(a => a.s && overlaps(a.c, blk.coordinates) && !(draw && draw.edit === a && draw.view === 'sheet')).forEach(a => {
            poly(a, renderer).addTo(g);
            const mk = L.marker(center(a.c), { icon: label(a, 'bs'), interactive: false, keyboard: false, zIndexOffset: 900 }).addTo(g);
            mk._adRing = a.c;
        });
    }
    // 축척을 줄이면 이름표도 구역 크기에 맞춰 함께 작아짐 (키우면 원래 크기까지)
    function fitLabels(m, g) {
        if (!g) return;
        g.eachLayer(k => {
            const el = k._adRing && k._icon && k._icon.firstElementChild;
            if (!el) return;
            const ps = k._adRing.map(c => m.project(c)), xs = ps.map(p => p.x);
            const f = Math.max(0.3, Math.min(1, (Math.max(...xs) - Math.min(...xs)) * 0.9 / (el.offsetWidth || 1)));
            el.style.transform = `translate(-50%, -50%) scale(${f.toFixed(3)})`;
        });
    }
    function redraw(view) {
        if (view !== 'sheet') drawMap();
        if (view !== 'map' && BS() && BS().current()) BS().applyShow();
        lists();
    }

    // ── 누르기 ────────────────────────────────────────────────
    const at = (list, ll) => list.filter(a => inRing(ll.lat, ll.lng, a.c)).sort((a, b) => of(a).area - of(b).area)[0];
    function onMapClick(e) {
        const a = showMap ? at(items.filter(x => x.m), e.latlng) : null, o = e.originalEvent || {};
        if (!a) { closeInfo(); return false; }
        if (mm().releaseSelection) mm().releaseSelection();
        openInfo(a, 'map', o.clientX, o.clientY);
        return true;
    }
    function onSheetClick(e, on) {
        if (draw || !BS()) return;
        const blk = BS().current(), o = e.originalEvent || {};
        const a = on && blk ? at(items.filter(x => x.s && overlaps(x.c, blk.coordinates)), e.latlng) : null;
        if (a) openInfo(a, 'sheet', o.clientX, o.clientY); else closeInfo();
    }

    // ── 정보창 ────────────────────────────────────────────────
    let info = null;            // {id, view}
    const host = () => document.fullscreenElement || document.body;
    function infoBody(a, r) {
        if (!r.ready) return '<p class="ad-note">관망 자료를 받는 중입니다. 잠시 뒤 다시 눌러 주세요.</p>';
        return `<table><tr><th>배수관로</th><td>${fm(r.lm)}</td></tr><tr><th>급수관로</th><td>${fm(r.sp)}</td></tr><tr class="sum"><th>합계</th><td>${fm(r.lm + r.sp)}</td></tr><tr><th>면적</th><td>${Math.round(r.area).toLocaleString()} m²</td></tr></table><p class="ad-note">배수관로는 상수관로(${r.main}) 기준${r.use ? ` · 그중 용도가 급수관인 것 ${fm(r.use)}` : ''}</p>${r.crossed ? '<p class="ad-note">그린 선이 서로 엇갈려 있어 값이 맞지 않을 수 있습니다.</p>' : ''}`;
    }
    function openInfo(a, view, x, y) {
        info = { id: a.id, view };
        let w = $('adInfo');
        if (!w) { w = document.createElement('div'); w.id = 'adInfo'; w.className = 'ad-win'; }
        host().appendChild(w);
        const r = of(a, true);
        w.innerHTML = `<div class="ad-head"><i class="fa-solid fa-draw-polygon" style="color:${col(a.color)}"></i><input class="ad-name" maxlength="30" value="${esc(a.name)}" title="이름 (눌러서 고침)" aria-label="구역 이름"><button type="button" class="ad-x" aria-label="닫기"><i class="fa-solid fa-xmark"></i></button></div>
            <div class="ad-val">${infoBody(a, r)}</div>
            <div class="ad-cols">${COLORS.map(c => `<button type="button" data-c="${c}" style="background:${c}" class="${c.toLowerCase() === col(a.color).toLowerCase() ? 'on' : ''}" aria-label="색 ${c}"></button>`).join('')}<input type="color" value="${col(a.color)}" title="다른 색"></div>
            <div class="ad-btns"><button type="button" data-a="edit"><i class="fa-solid fa-pen"></i> 모양</button><button type="button" data-a="hide"><i class="fa-solid fa-eye-slash"></i> 숨기기</button><button type="button" data-a="del" class="del"><i class="fa-solid fa-trash"></i> 지우기</button></div>`;
        w.style.display = 'block';
        const fe = window.FacilityEditor;      // 용도코드는 처음 한 번 받음
        if (r.ready && r.use === null && fe && fe.loadAttrs) fe.loadAttrs().then(() => { if (info && info.id === a.id && w.isConnected) w.querySelector('.ad-val').innerHTML = infoBody(a, of(a, true)); });
        const W = w.offsetWidth, H = w.offsetHeight;
        x = x === undefined ? innerWidth / 2 - W / 2 : x + 16; y = y === undefined ? innerHeight / 2 - H / 2 : y - 30;
        w.style.left = Math.max(8, Math.min(innerWidth - W - 8, x)) + 'px';
        w.style.top = Math.max(8, Math.min(innerHeight - H - 8, y)) + 'px';
        const paint = (c, done) => {
            a.color = c;
            w.querySelector('.ad-head > i').style.color = c;
            w.querySelectorAll('[data-c]').forEach(b => b.classList.toggle('on', b.dataset.c.toLowerCase() === c.toLowerCase()));
            if (done) { save(); redraw(); } else redraw(view);
        };
        w.querySelectorAll('[data-c]').forEach(b => { b.onclick = () => { w.querySelector('[type=color]').value = b.dataset.c; paint(b.dataset.c, true); }; });
        const ci = w.querySelector('[type=color]');
        let raf = 0;
        ci.oninput = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(ci.value); }); };
        ci.onchange = () => paint(ci.value, true);
        const nm = w.querySelector('.ad-name');
        nm.onchange = () => { a.name = nm.value.trim() || a.name; nm.value = a.name; save(); redraw(); };
        nm.onkeydown = (e) => { if (e.key === 'Enter') nm.blur(); };
        w.querySelector('.ad-x').onclick = closeInfo;
        w.querySelector('[data-a=edit]').onclick = () => start(view, a);
        w.querySelector('[data-a=hide]').onclick = () => { a[view === 'map' ? 'm' : 's'] = false; save(); closeInfo(); redraw(); };
        w.querySelector('[data-a=del]').onclick = () => remove(a);
        // 머리를 끌어 옮기기
        const hd = w.querySelector('.ad-head');
        hd.onpointerdown = (e) => {
            if (e.target.closest('input, button')) return;
            const sx = e.clientX - w.offsetLeft, sy = e.clientY - w.offsetTop;
            hd.setPointerCapture(e.pointerId);
            hd.onpointermove = (v) => { w.style.left = Math.max(0, Math.min(innerWidth - 60, v.clientX - sx)) + 'px'; w.style.top = Math.max(0, Math.min(innerHeight - 40, v.clientY - sy)) + 'px'; };
            hd.onpointerup = hd.onpointercancel = () => { hd.onpointermove = null; };
        };
    }
    function closeInfo() { const w = $('adInfo'); info = null; if (w) w.remove(); }
    function remove(a) {
        if (!confirm(`'${a.name}' 구역을 지울까요? 되돌릴 수 없습니다.`)) return;
        items = items.filter(x => x !== a); calc.delete(a.id); save();
        if (info && info.id === a.id) closeInfo();
        redraw();
    }

    // ── 목록 (관망도 단추 아래 창 / 블록현황도 [구역 ▾] 안) ─────────────
    function listHtml(view) {
        const blk = view === 'sheet' && BS() ? BS().current() : null;
        const list = view === 'map' ? items : items.filter(a => blk && overlaps(a.c, blk.coordinates));
        const k = view === 'map' ? 'm' : 's';
        return `<button type="button" class="ad-new"><i class="fa-solid fa-draw-polygon"></i> 새 구역 그리기</button>`
            + (list.length ? list.map(a => { const r = of(a); return `<div class="ad-row" data-id="${esc(a.id)}"><input type="checkbox" ${a[k] ? 'checked' : ''} aria-label="${esc(a.name)} 보이기"><button type="button" class="ad-go"><i style="background:${col(a.color)}"></i><b>${esc(a.name)}</b><small>배수 ${fm(r.lm)} · 급수 ${fm(r.sp)}</small></button><button type="button" class="ad-del" aria-label="지우기" title="지우기"><i class="fa-solid fa-trash"></i></button></div>`; }).join('')
                : `<p class="ad-note">${view === 'map' ? '그린 구역이 없습니다.' : '이 블록에 그린 구역이 없습니다.'}</p>`);
    }
    function fill(el, view) {
        el.innerHTML = listHtml(view);
        el.querySelector('.ad-new').onclick = () => { closeList(); start(view); };
        el.querySelectorAll('.ad-row').forEach(d => {
            const a = items.find(x => x.id === d.dataset.id);
            d.querySelector('input').onchange = (e) => { a[view === 'map' ? 'm' : 's'] = e.target.checked; save(); redraw(view); };
            d.querySelector('.ad-del').onclick = () => remove(a);
            d.querySelector('.ad-go').onclick = () => {
                const k = view === 'map' ? 'm' : 's';
                if (!a[k]) { a[k] = true; save(); }
                if (view === 'map') { if (!showMap) setShow(true); closeList(); gis().fitBounds(L.latLngBounds(a.c), { padding: [60, 60], maxZoom: 18 }); }
                redraw(view);
                const bt = d.isConnected ? d.getBoundingClientRect() : null;
                openInfo(a, view, bt ? bt.right : undefined, bt ? bt.top + 30 : undefined);
            };
        });
    }
    function lists() {
        const s = $('bsAreaList'), p = $('adList');
        if (s && $('bsArea').open) fill(s, 'sheet');
        if (p) fill(p.querySelector('.ad-body'), 'map');
        if (p) p.querySelector('[data-show]').checked = showMap;
    }
    function setShow(v) { showMap = v; try { localStorage.setItem(LS_SHOW, v ? '1' : '0'); } catch (e) {} }
    function openList() {
        const b = $('btnMapArea').getBoundingClientRect(), p = document.createElement('div');
        calc.clear();
        p.id = 'adList'; p.className = 'ad-win';
        p.innerHTML = '<div class="ad-head"><label><input type="checkbox" data-show> 그린 구역 보기</label><button type="button" class="ad-x" aria-label="닫기"><i class="fa-solid fa-xmark"></i></button></div><div class="ad-body"></div>';
        host().appendChild(p);
        p.querySelector('.ad-x').onclick = closeList;
        p.querySelector('[data-show]').onchange = (e) => { setShow(e.target.checked); if (!showMap && info && info.view === 'map') closeInfo(); drawMap(); };
        lists();
        p.style.left = Math.max(8, Math.min(innerWidth - p.offsetWidth - 8, b.right - p.offsetWidth)) + 'px';
        p.style.top = Math.max(8, Math.min(innerHeight - p.offsetHeight - 8, b.bottom + 6)) + 'px';
    }
    function closeList() { const p = $('adList'), d = $('bsArea'); if (p) p.remove(); if (d) d.open = false; }

    // ── 그리기 ────────────────────────────────────────────────
    let draw = null;            // {view, map, pts, line, dots, poly, moved}
    const prevBusy = window.__gisToolBusy || (() => false);
    window.__gisToolBusy = () => !!(draw && draw.view === 'map') || prevBusy();
    const touch = () => !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
    function start(view, a) {      // a = 있으면 그 구역의 모양 고치기
        if (draw) cancel();
        closeInfo();
        const map = view === 'map' ? gis() : BS() && BS().mainMap();
        if (!map) return;
        if (view === 'map' && prevBusy()) { alert('지금 쓰고 있는 지도 도구를 먼저 끝낸 뒤 구역을 그려 주세요.'); return; }
        const rd = view === 'map' ? pane(map) : L.svg({ padding: 0.5 });
        const op = Object.assign({ renderer: rd, interactive: false }, view === 'map' ? { pane: 'areaPane' } : {});
        draw = { view, map, op, edit: a || null, hist: [], mks: [], pts: a ? a.c.map(p => p.slice()) : [], g: L.layerGroup().addTo(map), cur: null, dbl: map.doubleClickZoom && map.doubleClickZoom.enabled() };
        if (draw.dbl) map.doubleClickZoom.disable();
        map.on('click', onClick).on('mousemove', onMove).on('dblclick', onDbl).on('contextmenu', onCtx);
        map.getContainer().classList.add('ad-drawing');
        const h = document.createElement('div');
        h.id = 'adHint';
        h.innerHTML = '<span></span><button type="button" data-h="undo">되돌리기</button><button type="button" data-h="done" class="ok">완료</button><button type="button" data-h="no">취소</button>';
        host().appendChild(h);
        h.querySelector('[data-h=undo]').onclick = undo;
        h.querySelector('[data-h=done]').onclick = finish;
        h.querySelector('[data-h=no]').onclick = cancel;
        if (a) { redraw(view); handles(); } else sketch();
    }
    function sketch() {
        const d = draw;
        d.g.clearLayers();
        d.rub = null;
        if (d.pts.length > 1) L.polygon(d.pts, { ...d.op, color: COLORS[0], weight: 2.5, fillOpacity: 0.12 }).addTo(d.g);
        d.pts.forEach((p, i) => L.circleMarker(p, { ...d.op, radius: i ? 4 : 7, color: COLORS[0], weight: 2, fillColor: i ? '#FFFFFF' : '#FDE047', fillOpacity: 1 }).addTo(d.g));
        const n = d.pts.length, h = $('adHint');
        h.firstChild.textContent = n < 3 ? `구역 모서리를 차례로 누르세요 (${n}개)` : (touch() ? `모서리 ${n}개 · [완료] 또는 노란 첫 점을 누르면 끝` : `모서리 ${n}개 · 두 번 누르거나 노란 첫 점을 누르면 끝`);
        h.querySelector('[data-h=done]').disabled = n < 3;
        h.querySelector('[data-h=undo]').disabled = !n;
    }
    // 모양 고치기: 모서리(흰 점)를 끌고, 변 가운데(작은 점)를 끌면 모서리가 늘고, 모서리를 두 번 누르면 지워짐. 지도는 그대로 옮기고 확대·축소할 수 있음
    function editHint() {
        const r = measure(draw.pts), h = $('adHint');
        h.firstChild.textContent = `점을 끌어 고치기 · 두 번 누르면 점 삭제 | 배수 ${fm(r.lm)} · 급수 ${fm(r.sp)}`;
        h.querySelector('[data-h=done]').disabled = false;
        h.querySelector('[data-h=undo]').disabled = !draw.hist.length;
    }
    function handles() {
        const d = draw, c = col(d.edit.color);
        d.g.clearLayers();
        d.shape = L.polygon(d.pts, { ...d.op, color: c, weight: 2.5, fillColor: c, fillOpacity: 0.16 }).addTo(d.g);
        const ic = (k) => L.divIcon({ className: 'ad-h' + (k ? ' mid' : ''), iconSize: touch() ? [26, 26] : [16, 16], html: `<i style="border-color:${c}"></i>` });
        const mk = (ll, i, mid) => {
            const k = L.marker(ll, { icon: ic(mid), draggable: true, keyboard: false, zIndexOffset: mid ? 1400 : 1500 }).addTo(d.g);
            k.on('dragstart', () => { d.hist.push(d.pts.map(p => p.slice())); if (mid) d.pts.splice(i, 0, ll.slice()); });
            k.on('drag', () => { const q = k.getLatLng(); d.pts[i] = [+q.lat.toFixed(7), +q.lng.toFixed(7)]; d.shape.setLatLngs(d.pts); editHint(); });
            k.on('dragend', handles);
            if (!mid) k.on('dblclick', (e) => { L.DomEvent.stopPropagation(e); if (d.pts.length < 4) return; d.hist.push(d.pts.map(p => p.slice())); d.pts.splice(i, 1); handles(); });
        };
        d.pts.forEach((p, i) => { const q = d.pts[(i + 1) % d.pts.length]; mk([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], i + 1, true); });
        d.pts.forEach((p, i) => mk(p, i, false));
        editHint();
    }
    function px(ll) { return draw.map.latLngToContainerPoint(ll); }
    function onClick(e) {
        if (!draw) return;
        if (draw.view === 'map' && prevBusy()) { cancel(); return; }      // 그리는 중에 다른 도구를 켬
        if (draw.edit) return;
        const c = px(e.latlng), P = draw.pts;
        if (P.length >= 3 && c.distanceTo(px(P[0])) <= (touch() ? 22 : 11)) { finish(); return; }
        if (P.length && c.distanceTo(px(P[P.length - 1])) < 4) return;    // 두 번 누르기의 두 번째
        P.push([+e.latlng.lat.toFixed(7), +e.latlng.lng.toFixed(7)]);
        sketch();
    }
    function onMove(e) {
        const d = draw, n = d && d.pts.length;
        if (!n || d.edit || touch()) return;
        const l = [d.pts[n - 1], [e.latlng.lat, e.latlng.lng]];
        if (n > 1) l.push(d.pts[0]);
        if (d.rub) d.rub.setLatLngs(l); else d.rub = L.polyline(l, { ...d.op, color: COLORS[0], weight: 1.5, dashArray: '5 5' }).addTo(d.g);
    }
    function onDbl() { if (draw && !draw.edit && draw.pts.length >= 3) finish(); }
    function onCtx(e) { if (e.originalEvent) e.originalEvent.preventDefault(); if (draw && !draw.edit && draw.pts.length >= 3) finish(); }
    function undo() { if (draw && draw.edit) { if (draw.hist.length) { draw.pts = draw.hist.pop(); handles(); } } else if (draw && draw.pts.length) { draw.pts.pop(); sketch(); } }
    function stop() {
        const d = draw;
        draw = null;
        if ($('adHint')) $('adHint').remove();
        if (!d) return;
        try {
            d.map.off('click', onClick).off('mousemove', onMove).off('dblclick', onDbl).off('contextmenu', onCtx);
            if (d.dbl) setTimeout(() => d.map.doubleClickZoom.enable(), 350);
            d.map.getContainer().classList.remove('ad-drawing');
            d.g.remove();
        } catch (e) {}      // 블록을 바꿔 지도가 이미 없어짐
    }
    function cancel() { const d = draw; stop(); if (d && d.edit) redraw(d.view); }
    function finish() {
        const d = draw;
        if (!d || d.pts.length < 3) return;
        const pt = d.map.getContainer().getBoundingClientRect(), k = d.map.getSize().x ? pt.width / d.map.getSize().x : 1, last = px(d.pts[d.pts.length - 1]);
        if (d.edit) { const a = d.edit, o = d.map.latLngToContainerPoint(center(d.pts)); a.c = d.pts; calc.delete(a.id); save(); stop(); redraw(); openInfo(a, d.view, pt.left + o.x * k, pt.top + o.y * k); return; }
        let n = 1;
        while (items.some(a => a.name === '구역 ' + n)) n++;
        const a = { id: 'A' + Date.now().toString(36), name: '구역 ' + n, c: d.pts, color: COLORS[(n - 1) % COLORS.length], m: d.view === 'map', s: d.view === 'sheet' };
        stop();
        items.push(a); save();
        if (d.view === 'map' && !showMap) setShow(true);
        if (d.view === 'sheet' && BS().showArea) BS().showArea();
        redraw(d.view);
        openInfo(a, d.view, pt.left + last.x * k, pt.top + last.y * k);
    }

    // ── 연결 ──────────────────────────────────────────────────
    document.addEventListener('keydown', (e) => {
        const typing = e.target && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable);
        if (draw && !typing) {
            if (e.key === 'Enter') finish(); else if (e.key === 'Backspace') undo(); else if (e.key === 'Escape') cancel(); else return;
        } else if (e.key === 'Escape' && !typing && (info || $('adList'))) { if (info) closeInfo(); else closeList(); } else return;
        e.preventDefault(); e.stopImmediatePropagation();
    }, true);
    document.addEventListener('pointerdown', (e) => {
        if (e.target.closest && e.target.closest('#adInfo, #adList, #btnMapArea, #bsArea')) return;
        closeList();
    });
    document.addEventListener('fullscreenchange', () => ['adInfo', 'adList', 'adHint'].forEach(i => { if ($(i)) host().appendChild($(i)); }));
    document.addEventListener('bs-rendered', () => { if (draw && draw.view === 'sheet') stop(); if (info && info.view === 'sheet') closeInfo(); lists(); });
    document.addEventListener('gis-data-ready', () => { calc.clear(); drawMap(); });
    let tgT = 0;       // LM ↔ LM2 를 바꿔 켜면 연장을 다시 냄
    document.addEventListener('glc-layer-toggle', (e) => {
        if (!/^pipesLm2?$/.test(e.detail.key) || !items.length) return;
        clearTimeout(tgT);
        tgT = setTimeout(() => { calc.clear(); drawMap(); lists(); const w = $('adInfo'), a = info && items.find(x => x.id === info.id); if (w && a) w.querySelector('.ad-val').innerHTML = infoBody(a, of(a, true)); }, 60);
    });
    function init() {
        const b = $('btnMapArea'), d = $('bsArea');
        if (b) b.onclick = (e) => { e.stopPropagation(); if ($('adList')) closeList(); else openList(); };
        if (d) d.addEventListener('toggle', () => { if (d.open) { calc.clear(); lists(); } });
        let n = 0;
        (function ready() { if (gis()) drawMap(); else if (items.length && n++ < 100) setTimeout(ready, 300); })();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
    window.AreaDraw = {
        onMapClick, onSheetClick, drawSheet, fitLabels, start, isDrawing: () => !!draw,
        viewChanged: () => { stop(); closeInfo(); closeList(); },
        _t: { measure, items: () => items, draw: () => draw }
    };
})();
