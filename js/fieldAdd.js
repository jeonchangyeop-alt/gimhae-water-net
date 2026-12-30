/**
 * 김해관망관리 - 현장 추가 (관로·밸브·누수지점·수용가 새로 그리기)
 *
 * - 지도 왼쪽 위 [+] 버튼 → 추가할 항목 선택 → 지도에서 위치를 누름
 *   · 점(밸브·누수지점·수용가): 한 번 누르면 위치 지정, 다시 누르면 옮김, 점을 끌어서 미세 조정
 *   · 선(상수관로·급수관로): 차례로 눌러 꼭지점 추가, 꼭지점을 끌어서 조정, [완료]
 * - 스냅: 화면에 보이는 관로의 꼭지점(우선)·선 위에 자동으로 붙음 (자석 버튼으로 켜고 끔)
 * - [내 위치]: GPS 현재 위치에 점을 찍음 (스냅 적용)
 * - 위치를 확정하면 주소·소블록·인근 관로(관리번호·용도·관종·구경)를 자동으로 채운 속성 입력창이 열리고,
 *   [신규 등록 저장]을 누르면 해당 레이어(밸브는 밸브류, 누수는 누수지점 …)에 추가됨 (저장: js/facilityEditor.js)
 */
(function () {
    'use strict';

    const TYPES = {
        lm: { name: '상수관로', geom: 'line', snap: true, color: '#0040FF' },
        sp: { name: '급수관로', geom: 'line', snap: true, color: '#06B6D4' },
        valve: { name: '밸브', geom: 'point', snap: true, color: '#F59E0B' },
        leak: { name: '누수지점', geom: 'point', snap: true, color: '#DC2626' },
        consumer: { name: '수용가', geom: 'point', snap: false, color: '#10B981' }
    };
    // 그 밖의 레이어는 'g:레이어키' (2026-12-12, map.js gisEditLayerOf 로 점·선을 알아냄)
    function typeOf(t) {
        if (TYPES[t]) return TYPES[t];
        if (!t || !String(t).startsWith('g:')) return null;
        const e = window.gisEditLayerOf ? window.gisEditLayerOf(String(t).slice(2)) : null;
        if (!e || (e.geom !== 'point' && e.geom !== 'line')) return null;
        return (TYPES[t] = { name: e.name, geom: e.geom, snap: true, color: '#7C3AED' });
    }
    const LS_SNAP = 'field_add_snap_v1';
    const isTouch = () => (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);

    let st = null; // { t, type, pts:[{lat,lng,snap}], phase:'draw'|'form', group, line, rubber, ind, markers:[] }
    let snapOn = true;
    try { snapOn = localStorage.getItem(LS_SNAP) !== 'false'; } catch (e) {}

    const $ = (id) => document.getElementById(id);
    const mm = () => window.mapManager;
    const map = () => (window.mapManager && window.mapManager.map) || null;

    // ───────────────────────── 스냅 ─────────────────────────
    // 화면 픽셀 기준 반경 안의 관로 꼭지점(우선) 또는 선 위 가장 가까운 점
    function snapLatLng(ll, opts) {
        const m = mm(), mp = map();
        const out = { lat: ll.lat, lng: ll.lng, kind: null, pipe: null };
        if (!m || !mp) return out;
        const useSnap = opts && opts.force !== undefined ? opts.force : (snapOn && st && st.type.snap !== false);
        if (!useSnap) return out;
        const tol = isTouch() ? 24 : 14;
        const cp = mp.latLngToContainerPoint(ll);
        const mpp = 40075016.686 * Math.cos(ll.lat * Math.PI / 180) / Math.pow(2, mp.getZoom() + 8);
        const dLat = (tol * mpp * 1.6) / 111320;
        const dLng = dLat / Math.cos(ll.lat * Math.PI / 180);
        const vis = m.layerVisibility || {};
        const cands = [];
        if (vis.pipesLm && m.spatialIndexLm) m.spatialIndexLm.query(ll.lat - dLat, ll.lat + dLat, ll.lng - dLng, ll.lng + dLng, cands);
        if (vis.pipesLm2 && m.spatialIndexLm2) m.spatialIndexLm2.query(ll.lat - dLat, ll.lat + dLat, ll.lng - dLng, ll.lng + dLng, cands);
        if (vis.servicePipes && m.spatialIndexSp) m.spatialIndexSp.query(ll.lat - dLat, ll.lat + dLat, ll.lng - dLng, ll.lng + dLng, cands);
        const FE = window.FacilityEditor;
        if (FE) FE.addedFeatures().forEach(a => {
            if (a._geom !== 'line' || !a._bb) return;
            if (a._vis && vis[a._vis] === false) return;
            const bb = a._bb;
            if (bb[1] < ll.lat - dLat || bb[0] > ll.lat + dLat || bb[3] < ll.lng - dLng || bb[2] > ll.lng + dLng) return;
            cands.push(a);
        });
        // 그리는 중인 선의 앞 꼭지점에도 붙음 (닫힌 선·되돌아가기)
        const own = st && st.type.geom === 'line' && st.pts.length >= 2 ? st.pts.slice(0, -1) : [];

        let bestV = null, bv = tol, bestE = null, be = tol;
        const seen = new Set();
        for (let i = 0; i < cands.length; i++) {
            const p = cands[i];
            if (seen.has(p) || (opts && opts.exclude === p)) continue; // 레이어 수정: 고치는 관로 자신에는 붙지 않음
            seen.add(p);
            const cs = p.coordinates || p.c;
            if (!cs || cs.length < 2) continue;
            let prev = mp.latLngToContainerPoint(cs[0]);
            for (let j = 0; j < cs.length; j++) {
                const q = j === 0 ? prev : mp.latLngToContainerPoint(cs[j]);
                const dv = Math.hypot(q.x - cp.x, q.y - cp.y);
                if (dv < bv) { bv = dv; bestV = { lat: cs[j][0], lng: cs[j][1], pipe: p }; }
                if (j > 0 && !(p.brk && p.brk.includes(j))) {
                    const dx = q.x - prev.x, dy = q.y - prev.y;
                    const L2 = dx * dx + dy * dy;
                    if (L2 > 0) {
                        const t = Math.max(0, Math.min(1, ((cp.x - prev.x) * dx + (cp.y - prev.y) * dy) / L2));
                        const de = Math.hypot(prev.x + t * dx - cp.x, prev.y + t * dy - cp.y);
                        if (de < be) {
                            be = de;
                            const a = cs[j - 1], b = cs[j];
                            bestE = { lat: a[0] + (b[0] - a[0]) * t, lng: a[1] + (b[1] - a[1]) * t, pipe: p };
                        }
                    }
                }
                prev = q;
            }
        }
        own.forEach(pt => {
            const q = mp.latLngToContainerPoint([pt.lat, pt.lng]);
            const dv = Math.hypot(q.x - cp.x, q.y - cp.y);
            if (dv < bv) { bv = dv; bestV = { lat: pt.lat, lng: pt.lng, pipe: null }; }
        });
        // 꼭지점이 반경 안에 있으면 꼭지점 우선
        if (bestV) return { lat: bestV.lat, lng: bestV.lng, kind: 'vertex', pipe: bestV.pipe };
        if (bestE) return { lat: bestE.lat, lng: bestE.lng, kind: 'edge', pipe: bestE.pipe };
        return out;
    }

    // 레이어 켜짐과 상관없이 가장 가까운 관로 (자동 기입용)
    function nearestPipeAny(lat, lng, maxM) {
        const m = mm();
        if (!m) return null;
        const dLat = (maxM / 111000) * 1.5;
        const dLng = dLat / Math.cos(lat * Math.PI / 180);
        const cands = [];
        [m.spatialIndexLm, m.spatialIndexLm2, m.spatialIndexSp].forEach(ix => {
            if (ix) ix.query(lat - dLat, lat + dLat, lng - dLng, lng + dLng, cands);
        });
        const FE = window.FacilityEditor;
        if (FE) FE.addedFeatures().forEach(a => { if (a._geom === 'line') cands.push(a); });
        let best = null, bd = maxM;
        for (const p of cands) {
            const cs = p.coordinates || p.c;
            if (!cs || cs.length < 2) continue;
            for (let j = 0; j < cs.length - 1; j++) {
                if (p.brk && p.brk.includes(j + 1)) continue;
                const d = m.distToSegmentMeters(lat, lng, cs[j][0], cs[j][1], cs[j + 1][0], cs[j + 1][1]);
                if (d < bd) { bd = d; best = p; }
            }
        }
        return best ? { pipe: best, dist: bd } : null;
    }

    function lengthM(pts) {
        let s = 0;
        for (let i = 1; i < pts.length; i++) {
            const a = pts[i - 1], b = pts[i];
            const R = 6371008.8, toR = Math.PI / 180;
            const dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
            const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) ** 2;
            s += 2 * R * Math.asin(Math.sqrt(h));
        }
        return s;
    }

    // ───────────────────────── 화면 (메뉴·도구 막대·미리보기) ─────────────────────────
    function toggleMenu(show) {
        const menu = $('fieldAddMenu');
        if (!menu) return;
        const on = show !== undefined ? show : menu.style.display === 'none';
        menu.style.display = on ? 'block' : 'none';
        $('btnFieldAdd') && $('btnFieldAdd').classList.toggle('active', on);
        if (on) placeMenu();
    }

    // 메뉴는 + 버튼 옆(공간이 없으면 왼쪽·위쪽)으로 표시
    function placeMenu() {
        const menu = $('fieldAddMenu'), fab = $('btnFieldAdd');
        if (!menu || !fab) return;
        const host = fab.offsetParent || fab.parentElement;
        const hw = host.clientWidth, hh = host.clientHeight;
        const mw = menu.offsetWidth || 180, mh = menu.offsetHeight || 260;
        // 버튼이 서랍을 따라 움직이는 중이어도 도착할 위치 기준으로 계산
        const fcs = getComputedStyle(fab);
        const fx = drawerEdge(host) + (parseFloat(fcs.getPropertyValue('--fab-dx')) || 10);
        const fy = parseFloat(fcs.getPropertyValue('--fab-y')) || fab.offsetTop;
        const fw = fab.offsetWidth;
        let left = fx + fw + 8;
        if (left + mw > hw - 6) left = Math.max(6, fx - mw - 8);
        let top = Math.min(Math.max(6, fy), Math.max(6, hh - mh - 6));
        menu.style.left = left + 'px';
        menu.style.top = top + 'px';
    }

    // ───────────────────────── + 버튼 위치 (레이어 서랍 끝을 따라 움직이고, 끌어서 옮길 수 있음) ─────────────────────────
    const LS_FAB = 'field_add_fab_pos_v1';
    let fabPos = { dx: 10, y: 14 };
    try {
        const v = JSON.parse(localStorage.getItem(LS_FAB) || 'null');
        if (v && typeof v.dx === 'number' && typeof v.y === 'number') fabPos = v;
    } catch (e) {}
    function drawerEdge(host) {
        const v = parseFloat(getComputedStyle(host).getPropertyValue('--glc-edge'));
        return isNaN(v) ? 16 : v;
    }
    // 저장한 위치는 그대로 두고, 화면 밖으로 나가는 경우에만 보이는 위치를 안쪽으로 당김
    function applyFabPos() {
        const fab = $('btnFieldAdd');
        if (!fab) return;
        const host = fab.offsetParent || fab.parentElement;
        if (!host) return;
        const edge = drawerEdge(host);
        const w = fab.offsetWidth || 44, h = fab.offsetHeight || 44;
        const maxLeft = host.clientWidth - w - 6, maxTop = host.clientHeight - h - 6;
        const left = Math.min(Math.max(edge + 4, edge + fabPos.dx), Math.max(edge + 4, maxLeft));
        const top = Math.min(Math.max(6, fabPos.y), Math.max(6, maxTop));
        fab.style.setProperty('--fab-dx', (left - edge) + 'px');
        fab.style.setProperty('--fab-y', top + 'px');
    }
    let fabJustDragged = false;
    function initFabDrag(fab) {
        let down = null, dragging = false;
        fab.addEventListener('pointerdown', (e) => {
            if (e.button && e.button !== 0) return;
            const host = fab.offsetParent || fab.parentElement;
            down = { x: e.clientX, y: e.clientY, left: fab.offsetLeft, top: fab.offsetTop, id: e.pointerId, host };
            dragging = false;
            // 손가락·마우스를 빠르게 움직여도 버튼 밖으로 놓치지 않게 바로 포인터를 붙잡음
            try { fab.setPointerCapture(e.pointerId); } catch (err) {}
        });
        fab.addEventListener('pointermove', (e) => {
            if (!down) return;
            const dx = e.clientX - down.x, dy = e.clientY - down.y;
            if (!dragging && Math.hypot(dx, dy) > 6) {
                dragging = true;
                fab.classList.add('fab-dragging');
                toggleMenu(false);
            }
            if (!dragging) return;
            e.preventDefault();
            const host = down.host, edge = drawerEdge(host);
            const w = fab.offsetWidth, h = fab.offsetHeight;
            const left = Math.min(Math.max(edge + 4, down.left + dx), host.clientWidth - w - 6);
            const top = Math.min(Math.max(6, down.top + dy), host.clientHeight - h - 6);
            fabPos = { dx: Math.round(left - edge), y: Math.round(top) };
            fab.style.setProperty('--fab-dx', fabPos.dx + 'px');
            fab.style.setProperty('--fab-y', fabPos.y + 'px');
        });
        const end = (e) => {
            if (!down) return;
            try { fab.releasePointerCapture(down.id); } catch (err) {}
            down = null;
            if (dragging) {
                dragging = false;
                fab.classList.remove('fab-dragging');
                fabJustDragged = true; // 끌어 놓은 직후의 클릭은 메뉴를 열지 않음
                setTimeout(() => { fabJustDragged = false; }, 350);
                try { localStorage.setItem(LS_FAB, JSON.stringify(fabPos)); } catch (err) {}
            }
        };
        fab.addEventListener('pointerup', end);
        fab.addEventListener('pointercancel', end);
    }

    function setHint() {
        if (!st) return;
        const t = st.type;
        const n = st.pts.length;
        $('fieldAddTitle').textContent = `${t.name} 추가`;
        let hint;
        if (t.geom === 'point') {
            hint = n ? '위치를 옮기려면 다시 누르거나 점을 끄세요 · [완료]로 속성 입력' : '지도에서 위치를 누르세요';
        } else {
            hint = n === 0 ? '시작점을 누르세요' : n === 1 ? '다음 꼭지점을 누르세요' : `꼭지점 ${n}개 · ${lengthM(st.pts).toFixed(1)}m · [완료]로 속성 입력`;
        }
        if (snapOn && t.snap !== false) hint += ' · 관로에 자동으로 붙음';
        if (!isTouch() && (t.geom === 'point' ? n >= 1 : n >= 2)) hint += ' · 오른쪽 클릭 = 완료';
        $('fieldAddHint').textContent = hint;
        const done = $('faDone');
        if (done) done.disabled = t.geom === 'point' ? n < 1 : n < 2;
        const undo = $('faUndo');
        if (undo) undo.style.display = t.geom === 'line' ? '' : 'none';
        const snapBtn = $('faSnap');
        if (snapBtn) snapBtn.classList.toggle('active', snapOn);
    }

    function vertexIcon(snapKind, first) {
        return L.divIcon({
            className: 'fa-vertex-wrap',
            html: `<span class="fa-vertex ${snapKind ? 'snapped-' + snapKind : ''} ${first ? 'first' : ''}"></span>`,
            iconSize: [22, 22],
            iconAnchor: [11, 11]
        });
    }

    function redrawPreview() {
        if (!st || !st.group) return;
        const mp = map();
        st.markers.forEach(mk => st.group.removeLayer(mk));
        st.markers = [];
        const lls = st.pts.map(p => [p.lat, p.lng]);
        if (st.type.geom === 'line') {
            if (!st.line) {
                st.line = L.polyline([], { color: '#EC4899', weight: 4, opacity: 0.95, interactive: false }).addTo(st.group);
            }
            st.line.setLatLngs(lls);
        }
        st.pts.forEach((p, i) => {
            const mk = L.marker([p.lat, p.lng], {
                icon: vertexIcon(p.snap, st.type.geom === 'line' && i === 0),
                draggable: true,
                autoPan: true,
                zIndexOffset: 1000,
                keyboard: false
            });
            mk.on('drag', (e) => {
                const ll = e.target.getLatLng();
                const s = snapLatLng(ll);
                st.pts[i] = { lat: ll.lat, lng: ll.lng, snap: null, pipe: null };
                if (st.line) st.line.setLatLngs(st.pts.map(q => [q.lat, q.lng]));
                showIndicator(s.kind ? s : null);
            });
            mk.on('dragend', (e) => {
                const ll = e.target.getLatLng();
                const s = snapLatLng(ll);
                st.pts[i] = { lat: s.lat, lng: s.lng, snap: s.kind, pipe: s.pipe };
                showIndicator(null);
                redrawPreview();
                setHint();
            });
            mk.addTo(st.group);
            st.markers.push(mk);
        });
        if (mp) updateRubber(null);
    }

    function showIndicator(s) {
        if (!st || !st.group) return;
        if (!s) {
            if (st.ind) { st.group.removeLayer(st.ind); st.ind = null; }
            return;
        }
        const icon = L.divIcon({ className: 'fa-vertex-wrap', html: `<span class="fa-snap-ind ${s.kind}"></span>`, iconSize: [26, 26], iconAnchor: [13, 13] });
        if (!st.ind) st.ind = L.marker([s.lat, s.lng], { icon, interactive: false, keyboard: false, zIndexOffset: 900 }).addTo(st.group);
        else { st.ind.setLatLng([s.lat, s.lng]); st.ind.setIcon(icon); }
    }

    function updateRubber(ll) {
        if (!st || st.type.geom !== 'line' || !st.group) return;
        const last = st.pts[st.pts.length - 1];
        if (!ll || !last) {
            if (st.rubber) { st.group.removeLayer(st.rubber); st.rubber = null; }
            return;
        }
        const lls = [[last.lat, last.lng], [ll.lat, ll.lng]];
        if (!st.rubber) st.rubber = L.polyline(lls, { color: '#EC4899', weight: 2, dashArray: '6 5', opacity: 0.9, interactive: false }).addTo(st.group);
        else st.rubber.setLatLngs(lls);
    }

    // ───────────────────────── 그리기 진행 ─────────────────────────
    // opts.batch: 편집 막대에서 시작 (2026-12-12) → 입력창 없이 클릭마다 계속 추가, 편집 세션(js/editSession.js)에 모음
    function start(t, opts) {
        const mp = map();
        if (!mp || !typeOf(t)) return;
        if (st) stop();
        if (window.LayerEdit && window.LayerEdit.isBusy()) window.LayerEdit.stop();
        if (window.SurveyTargets && window.SurveyTargets.isSelecting()) window.SurveyTargets.stopSelect();
        // 이미 열린 신규 등록 입력창이 있으면 정리
        if (window.FacilityEditor && window.FacilityEditor.cancelDraft) window.FacilityEditor.cancelDraft();
        toggleMenu(false);
        if (typeof window.closeSidePanel === 'function') window.closeSidePanel();
        st = { t, type: typeOf(t), pts: [], phase: 'draw', group: L.layerGroup().addTo(mp), line: null, rubber: null, ind: null, markers: [], batch: !!(opts && opts.batch), added: 0 };
        if (window.FacilityEditor) window.FacilityEditor.loadAttrs();   // 자동 기입(관로 관리번호)용, 미리 불러 둠
        if (mp.doubleClickZoom) mp.doubleClickZoom.disable();
        mp.getContainer().classList.add('field-add-drawing');
        // 아래 '…추가 · 스냅·내 위치·취소·완료' 막대는 띄우지 않음 (2026-12-12 사용자 요청, 편집 막대만 씀)
        //  점 = 한 번 누르면 바로 속성 입력창 / 선 = 두 번 누르기·오른쪽 클릭·Enter·선 도구 다시 누르기로 완료, Esc 취소, Backspace 되돌리기
        $('fieldAddBar').style.display = 'none';
        $('btnFieldAdd') && $('btnFieldAdd').classList.add('drawing');
        if (window.QgEdit) window.QgEdit.sync();
        mp.on('click', onMapClick);
        mp.on('mousemove', onMouseMove);
        mp.on('dblclick', onDblClick);
        mp.on('zoomend', onZoomEnd);
        mp.on('contextmenu', onContextMenu);
        // 점 레이어는 확대해야 보이므로 너무 넓게 보고 있으면 확대
        if (mp.getZoom() < 17) mp.setZoom(17);
        setHint();
    }

    function stop() {
        const mp = map();
        if (mp) {
            mp.off('click', onMapClick);
            mp.off('mousemove', onMouseMove);
            mp.off('dblclick', onDblClick);
            mp.off('zoomend', onZoomEnd);
            mp.off('contextmenu', onContextMenu);
            if (mp.doubleClickZoom) mp.doubleClickZoom.enable();
            mp.getContainer().classList.remove('field-add-drawing');
        }
        if (st && st.group && mp) mp.removeLayer(st.group);
        st = null;
        if ($('fieldAddBar')) $('fieldAddBar').style.display = 'none';
        $('btnFieldAdd') && $('btnFieldAdd').classList.remove('drawing');
        if (window.QgEdit) window.QgEdit.sync();
    }

    function addPoint(ll) {
        if (!st || st.phase !== 'draw') return;
        const s = snapLatLng(ll);
        const pt = { lat: s.lat, lng: s.lng, snap: s.kind, pipe: s.pipe };
        if (st.type.geom === 'point') st.pts = [pt];
        else {
            const last = st.pts[st.pts.length - 1];
            if (last && Math.abs(last.lat - pt.lat) < 1e-9 && Math.abs(last.lng - pt.lng) < 1e-9) return; // 같은 점 두 번
            st.pts.push(pt);
        }
        showIndicator(null);
        redrawPreview();
        setHint();
        if (st.type.geom === 'point') finish();   // 완료 단추가 없으므로 점은 찍으면 바로 속성 입력
    }

    function onMapClick(e) { addPoint(e.latlng); }

    let moveRaf = 0, moveLL = null;
    function onMouseMove(e) {
        if (!st || st.phase !== 'draw' || isTouch()) return;
        moveLL = e.latlng;
        if (moveRaf) return;
        moveRaf = requestAnimationFrame(() => {
            moveRaf = 0;
            if (!st || !moveLL) return;
            const s = snapLatLng(moveLL);
            showIndicator(s.kind ? s : null);
            updateRubber(s.kind ? s : moveLL);
        });
    }
    function onDblClick(e) {
        if (st && st.type.geom === 'line' && st.pts.length >= 2) finish();
    }
    function onZoomEnd() { if (st) setHint(); }
    // 오른쪽 클릭: 그리기 완료 (점은 위치를 찍은 뒤, 선은 꼭지점 2개 이상일 때)
    function onContextMenu(e) {
        if (e && e.originalEvent) e.originalEvent.preventDefault();
        if (!st || st.phase !== 'draw') return;
        if (st.type.geom === 'point' ? st.pts.length >= 1 : st.pts.length >= 2) finish();
    }

    function undo() {
        if (st && st.batch && !st.pts.length && window.EditSession) {   // 그리는 중인 점이 없으면 마지막 추가를 되돌림
            const lk = window.FacilityEditor && window.FacilityEditor.addTypeOf(st.t);
            const o = window.EditSession.undoLast(lk ? lk.vis : null);
            if (o && window.QgEdit) window.QgEdit.say(`되돌림: ${o.label || ''}`);
            return;
        }
        if (!st || !st.pts.length) return;
        st.pts.pop();
        redrawPreview();
        setHint();
    }

    function useGps() {
        const m = mm();
        const go = (lat, lng) => {
            const mp = map();
            if (mp) mp.setView([lat, lng], Math.max(mp.getZoom(), 18));
            setTimeout(() => addPoint(L.latLng(lat, lng)), 350);
        };
        if (m && m.currentUserLatLng) {
            const c = m.currentUserLatLng;
            go(c.lat !== undefined ? c.lat : c[0], c.lng !== undefined ? c.lng : c[1]);
            return;
        }
        if (!navigator.geolocation) { alert('이 기기에서는 위치(GPS)를 사용할 수 없습니다.'); return; }
        $('fieldAddHint').textContent = '내 위치를 찾는 중…';
        navigator.geolocation.getCurrentPosition(
            (pos) => go(pos.coords.latitude, pos.coords.longitude),
            () => { alert('현재 위치를 가져오지 못했습니다. 위치 권한을 확인해 주세요.'); setHint(); },
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
        );
    }

    // ───────────────────────── 위치 확정 → 자동 기입 → 속성 입력창 ─────────────────────────
    async function finish() {
        if (!st || st.phase !== 'draw') return;
        const t = st.t, type = st.type;
        if (type.geom === 'point' ? st.pts.length < 1 : st.pts.length < 2) return;
        const FE = window.FacilityEditor;
        if (!FE) return;
        const pts = st.pts.slice();
        const batch = !!st.batch;
        if (batch) { st.pts = []; redrawPreview(); setHint(); }   // 바로 다음 점·선을 그릴 수 있게
        await FE.loadAttrs();
        const m = mm();
        const id = 'ADD-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
        const mid = type.geom === 'point' ? pts[0] : pts[Math.floor((pts.length - 1) / 2)];
        let midLat = mid.lat, midLng = mid.lng;
        if (type.geom === 'line' && pts.length % 2 === 0) {
            const a = pts[pts.length / 2 - 1], b = pts[pts.length / 2];
            midLat = (a.lat + b.lat) / 2; midLng = (a.lng + b.lng) / 2;
        }

        const AT = FE.addTypeOf ? FE.addTypeOf(t) : null;
        const auto = { addrPending: true };
        auto.blk = (m && m.findContainingBlock && m.findContainingBlock(midLat, midLng)) || '';
        const info = (p, d) => (p ? FE.pipeInfo(p, d) : null);
        const init = {};
        const year = String(new Date().getFullYear());
        if (type.geom === 'point') {
            const p0 = pts[0];
            const near = p0.pipe ? { pipe: p0.pipe, dist: 0 } : nearestPipeAny(p0.lat, p0.lng, 30);
            auto.near = near ? info(near.pipe, near.dist) : null;
            const n = auto.near;
            if (t === 'valve') {
                Object.assign(init, { cde: 'SA200', year, dia: n && n.dia ? n.dia : '', turn: '', state: '열림' });
            } else if (t === 'leak') {
                const today = new Date();
                const pad = (x) => String(x).padStart(2, '0');
                Object.assign(init, {
                    date: `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`,
                    part: n ? (n.layer === '급수관로' ? '급수관' : '배수관(본관)') : '',
                    cause: '', mat: n ? n.mat : '', dia: n ? n.dia : '', qty: '', state: '미복구', rdate: ''
                });
            } else if (t === 'consumer') {
                Object.assign(init, { name: '', cno: '', mno: '', dia: '', cat: '' });
            } else if (AT && AT.kind === 'resNew') {
                Object.assign(init, { cde: 'SA114', name: '', year, memo: '' });
            } else if (AT && AT.kind === 'facNew') {
                Object.assign(init, { name: '', year, memo: '' });
            }
        } else if (AT && AT.kind === 'lineNew') {
            const a = pts[0], b = pts[pts.length - 1];
            auto.start = a.pipe ? info(a.pipe, 0) : null;
            auto.end = b.pipe ? info(b.pipe, 0) : null;
            Object.assign(init, { name: '', len: lengthM(pts).toFixed(1), memo: '' });
        } else {
            const a = pts[0], b = pts[pts.length - 1];
            auto.start = a.pipe ? info(a.pipe, 0) : null;
            auto.end = b.pipe ? info(b.pipe, 0) : null;
            const ref = auto.start || auto.end;
            Object.assign(init, {
                year,
                mat: ref ? ref.mat : '',
                dia: ref ? ref.dia : '',
                len: lengthM(pts).toFixed(1),
                dep: ''
            });
        }

        if (batch) { addBatch(id, t, type, pts, auto, init, midLat, midLng); return; }

        const draft = {
            id, t, _draft: true, _added: true, _geom: type.geom, auto, init,
            facilityType: (FE.facilityTypeOf && FE.facilityTypeOf({ _added: true, t })) || 'PIPE'
        };
        if (type.geom === 'point') { draft.lat = pts[0].lat; draft.lng = pts[0].lng; }
        else draft.coordinates = pts.map(p => [p.lat, p.lng]);

        // 그리기 끝: 미리보기 대신 선택 표시(노란색)로 위치 표시, 속성 입력창 열기
        st.phase = 'form';
        st.draft = draft;
        const mp = map();
        if (mp) {
            mp.off('click', onMapClick);
            mp.off('mousemove', onMouseMove);
            mp.off('dblclick', onDblClick);
            mp.off('contextmenu', onContextMenu);
            if (mp.doubleClickZoom) mp.doubleClickZoom.enable();
            mp.getContainer().classList.remove('field-add-drawing');
            if (st.group) mp.removeLayer(st.group);
            st.group = null;
        }
        $('fieldAddBar').style.display = 'none';
        $('btnFieldAdd') && $('btnFieldAdd').classList.remove('drawing');
        if (m) {
            if (type.geom === 'point') m.setGisSelection({ kind: 'point', lat: draft.lat, lng: draft.lng, item: draft });
            else m.setGisSelection({ kind: 'line', item: draft });
        }
        if (typeof window.onFacilitySelected === 'function') await window.onFacilitySelected(draft);
        // 패널이 열려 지도 크기가 바뀐 뒤, 추가한 위치가 보이게 이동
        setTimeout(() => {
            const mp2 = map();
            if (mp2 && st && st.draft === draft) mp2.panTo([midLat, midLng], { animate: true });
        }, 450);

        // 주소는 인터넷 조회라 나중에 채움
        if (m && typeof m.resolveAddressAt === 'function') {
            const timeout = new Promise(r => setTimeout(() => r(null), 5000));
            let ad = null;
            try { ad = await Promise.race([m.resolveAddressAt(midLat, midLng), timeout]); } catch (e) { ad = null; }
            draft.auto.road = (ad && ad.road) || '';
            draft.auto.parcel = (ad && ad.parcel) || '';
            if (ad && ad.nearRoad) draft.auto.nearRoad = ad.nearRoad;
            delete draft.auto.addrPending;
            FE.refreshDraftAddress(draft);
        }
    }

    // ───────────────────────── 연속 추가 (편집 세션) ─────────────────────────
    const r7 = (x) => Math.round(Number(x) * 1e7) / 1e7;
    function addBatch(id, t, type, pts, auto, init, midLat, midLng) {
        const FE = window.FacilityEditor, ES = window.EditSession;
        if (!FE || !ES) return;
        const rec = { t, auto, init };
        if (type.geom === 'point') { rec.lat = r7(pts[0].lat); rec.lng = r7(pts[0].lng); }
        else rec.c = pts.map(p => [r7(p.lat), r7(p.lng)]);
        FE.addPending(id, rec);
        const AT = FE.addTypeOf(t);
        ES.queue({
            layer: AT ? AT.vis : null, kind: 'add', fid: id, label: `${type.name} 추가`,
            build: (by, now) => FE.buildAddUpdates(id, by, now),
            after: () => FE.commitPending(id),
            revert: () => FE.removePending(id)
        });
        if (st && st.t === t) st.added++;
        const n = ES.count(AT ? AT.vis : null);
        if (window.QgEdit) window.QgEdit.say(`${type.name} 추가 · 저장 전 ${n}건 · 편집을 끌 때 반영 (Ctrl+Z 되돌리기)`, 2500);
        addrLater(id, midLat, midLng);
    }
    // 주소는 인터넷 조회라 뒤에서 채움 (동시에 3곳까지)
    const addrQ = [];
    let addrBusy = 0;
    function addrLater(id, lat, lng) { addrQ.push({ id, lat, lng }); pumpAddr(); }
    function pumpAddr() {
        const m = mm(), FE = window.FacilityEditor;
        while (addrBusy < 3 && addrQ.length) {
            const j = addrQ.shift();
            if (!m || typeof m.resolveAddressAt !== 'function' || !FE || !FE.isPending(j.id)) continue;
            addrBusy++;
            const timeout = new Promise(r => setTimeout(() => r(null), 5000));
            Promise.race([m.resolveAddressAt(j.lat, j.lng), timeout]).catch(() => null).then(ad => {
                addrBusy--;
                if (FE.isPending(j.id)) FE.patchPending(j.id, { auto: { road: (ad && ad.road) || '', parcel: (ad && ad.parcel) || '', nearRoad: (ad && ad.nearRoad) || '', addrPending: false } });
                pumpAddr();
            });
        }
    }

    // ───────────────────────── 지도에서 현장 추가 시설물 선택 ─────────────────────────
    function hitTest(ll) {
        const FE = window.FacilityEditor, mp = map(), m = mm();
        if (!FE || !mp || !m) return null;
        const list = FE.addedFeatures();
        if (!list.length) return null;
        const vis = m.layerVisibility || {};
        const z = mp.getZoom();
        const cp = mp.latLngToContainerPoint(ll);
        let best = null, bd = m.pickTolPx ? m.pickTolPx('point') : (isTouch() ? 16 : 9);
        for (const a of list) {
            if (a._vis && vis[a._vis] === false) continue;
            if (a._geom === 'point') {
                if (z < 15) continue;
                const q = mp.latLngToContainerPoint([a.lat, a.lng]);
                const d = Math.hypot(q.x - cp.x, q.y - cp.y);
                if (d < bd) { bd = d; best = a; }
            }
        }
        if (best) return best;
        bd = m.pickTolPx ? m.pickTolPx('line') : (isTouch() ? 11 : 5);
        for (const a of list) {
            if (a._geom !== 'line' || z < 14) continue;
            if (a._vis && vis[a._vis] === false) continue;
            const cs = a.coordinates;
            let prev = mp.latLngToContainerPoint(cs[0]);
            for (let j = 1; j < cs.length; j++) {
                const q = mp.latLngToContainerPoint(cs[j]);
                const dx = q.x - prev.x, dy = q.y - prev.y, L2 = dx * dx + dy * dy;
                const t = L2 ? Math.max(0, Math.min(1, ((cp.x - prev.x) * dx + (cp.y - prev.y) * dy) / L2)) : 0;
                const d = Math.hypot(prev.x + t * dx - cp.x, prev.y + t * dy - cp.y);
                if (d < bd) { bd = d; best = a; }
                prev = q;
            }
        }
        return best;
    }

    // ───────────────────────── 등록 결과 연동 ─────────────────────────
    function onDraftSaved() { stop(); }
    function onDraftCancelled() {
        if (!st) return;
        const m = mm();
        if (st.phase === 'form' && m) m.clearGisSelection();
        stop();
    }
    function onPanelClosed() {
        if (st && st.phase === 'form' && window.FacilityEditor) window.FacilityEditor.cancelDraft();
        if (st && st.phase === 'form') stop();
    }

    // ───────────────────────── 초기화 ─────────────────────────
    function init() {
        const fab = $('btnFieldAdd');
        if (!fab) return;
        initFabDrag(fab);
        applyFabPos();
        document.addEventListener('glc-drawer-change', () => { applyFabPos(); toggleMenu(false); });
        window.addEventListener('resize', applyFabPos);
        fab.addEventListener('click', (e) => {
            e.stopPropagation();
            if (fabJustDragged) return;
            // QGIS 방식 편집 도구 막대(js/qgEdit.js): + 를 누를 때마다 펼치고 접음
            if (window.QgEdit) { window.QgEdit.toggleBar(); return; }
            // 레이어 수정(선택 편집·블록 그리기) 중이면 + 버튼은 끝내기
            if (window.LayerEdit && window.LayerEdit.isBusy()) {
                const les = window.LayerEdit._state().ed;
                if (les && (les.dirty || (les.mode === 'draw' && les.geom && les.geom.length)) && !confirm('수정 중인 내용을 버리고 끝낼까요?')) return;
                window.LayerEdit.stop();
                return;
            }
            if (st && st.phase === 'draw') {
                if (st.pts.length && !confirm('그리던 내용을 취소할까요?')) return;
                stop();
                return;
            }
            toggleMenu();
        });
        document.querySelectorAll('#fieldAddMenu .fam-item').forEach(b => {
            b.addEventListener('click', (e) => { e.stopPropagation(); start(b.dataset.t); });
        });
        document.addEventListener('click', (e) => {
            const menu = $('fieldAddMenu');
            if (menu && menu.style.display !== 'none' && !menu.contains(e.target) && e.target !== fab) toggleMenu(false);
        });
        const bar = $('fieldAddBar');
        if (bar) {
            // 도구 막대를 누를 때 지도 클릭으로 전달되지 않게
            L.DomEvent.disableClickPropagation(bar);
            L.DomEvent.disableScrollPropagation(bar);
        }
        $('faSnap').addEventListener('click', () => setSnap(!snapOn));
        $('faGps').addEventListener('click', useGps);
        $('faUndo').addEventListener('click', undo);
        $('faCancel').addEventListener('click', () => {
            if (st && st.pts.length && !confirm('그리던 내용을 취소할까요?')) return;
            stop();
        });
        $('faDone').addEventListener('click', finish);
        document.addEventListener('keydown', (e) => {
            if (!st || st.phase !== 'draw') return;
            if (e.key === 'Escape') stop();
            else if (e.key === 'Enter') finish();
            else if ((e.key === 'Backspace' || (e.key === 'z' && (e.ctrlKey || e.metaKey))) && !/INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) { e.preventDefault(); undo(); }
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    // 스냅 켜고 끄기 (편집 도구 막대·레이어 수정 막대와 함께 맞춤)
    function setSnap(v, fromOther) {
        snapOn = !!v;
        try { localStorage.setItem(LS_SNAP, snapOn ? 'true' : 'false'); } catch (e) {}
        if (st) setHint();
        if (!fromOther && window.LayerEdit && window.LayerEdit.setSnap) window.LayerEdit.setSnap(snapOn);
        if (window.QgEdit) window.QgEdit.sync();
    }

    window.FieldAdd = {
        start,
        setSnap,
        getSnap: () => snapOn,
        stop,
        finish,
        undo,
        addPoint: (lat, lng) => addPoint(L.latLng(lat, lng)),
        isDrawing: () => !!(st && st.phase === 'draw'),
        hitTest,
        snapLatLng,
        onDraftSaved,
        onDraftCancelled,
        onPanelClosed,
        _state: () => st
    };
})();
