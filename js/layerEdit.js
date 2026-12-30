/**
 * 김해관망관리 - 레이어 수정 (js/layerEdit.js)
 *
 * [+] 버튼(레이어 수정) 메뉴의 '편집'과 '블록경계 추가'를 맡음. 시설물 새로 그리기는 js/fieldAdd.js 가 그대로 맡음.
 *  - 선택 편집: 시설물(관로·밸브·수용가·현장 추가)이나 블록을 눌러 고른 뒤
 *      · 점: 분홍 손잡이를 끌어 위치 이동
 *      · 선: 꼭지점을 끌어 옮기거나, 가운데 ✥ 손잡이로 통째로 이동
 *      · 블록: ✥ 로 통째로 이동, [꼭지점] 아이콘을 켜면 꼭지점 끌기·추가(변 가운데 +)·삭제
 *      · [삭제] 로 지도에서 지움 (소프트 삭제, 이력에 남음)
 *  - 블록경계 추가: 꼭지점을 차례로 눌러 폴리곤을 그림 → 블록명 입력 → 저장
 *  - [중첩 허용/금지]: 금지이면 그리거나 고친 블록에서 다른 블록과 겹친 부분을 잘라 냄 (기존 경계 기준)
 *      · 새 블록을 통째로 감싸는 큰 블록(중블록)은 '상위 블록'으로 보고 자르지 않음
 *
 * 저장 위치 (facilityEditor.js 와 같은 곳, localhost 는 _dev):
 *  - {BASE}/geom/{시설ID}   = { lat,lng | c, at, by } 또는 { deleted:{at,by}, at, by }  ← 원본 데이터셋 시설물
 *  - {BASE}/added/{ADD-…}   의 lat·lng·c·deleted                                         ← 현장 추가 시설물
 *  - {BASE}/blocks/{블록ID} = { name, c, at, by, created?, memo?, deleted? }              ← 블록 경계 (BLK-n 원본 / BLKADD-… 신규)
 *  - 모든 변경은 {BASE}/history/{ID}, {BASE}/recent 에도 남음
 */
(function () {
    'use strict';

    const IS_DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const BASE = IS_DEV ? 'waterManager/facilityEdits_dev' : 'waterManager/facilityEdits';
    const LS_GEOM = 'gis_geom_edits_v1' + (IS_DEV ? '_dev' : '');
    const LS_BLOCKS = 'gis_block_edits_v1' + (IS_DEV ? '_dev' : '');
    const LS_OVERLAP = 'layer_edit_overlap_v1';
    const LS_SNAP = 'layer_edit_snap_v1';
    const MAX_VERTEX_HANDLES = 350;

    const $ = (id) => document.getElementById(id);
    const mm = () => window.mapManager;
    const map = () => (window.mapManager && window.mapManager.map) || null;
    const isTouch = () => (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);
    const r7 = (x) => Math.round(Number(x) * 1e7) / 1e7;
    const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

    let geomRaw = {};
    let blockRaw = {};
    try { geomRaw = JSON.parse(localStorage.getItem(LS_GEOM) || '{}') || {}; } catch (e) { geomRaw = {}; }
    try { blockRaw = JSON.parse(localStorage.getItem(LS_BLOCKS) || '{}') || {}; } catch (e) { blockRaw = {}; }
    // 편집 세션(js/editSession.js): 저장 전 위치·모양 변경은 덧씌우기로만 둠 (클라우드 값 = *Cloud)
    let geomCloud = JSON.parse(JSON.stringify(geomRaw)), blockCloud = JSON.parse(JSON.stringify(blockRaw));
    const geomOverlay = {}, blockOverlay = {};
    let overlapOn = false; // 기본: 중첩 금지
    let snapOn = true;
    try { overlapOn = localStorage.getItem(LS_OVERLAP) === 'true'; } catch (e) {}
    try { snapOn = localStorage.getItem(LS_SNAP) !== 'false'; } catch (e) {}

    function getDb() {
        if (window.__facilityEditDb) return window.__facilityEditDb; // 테스트용 대체 저장소
        try {
            if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) return firebase.database();
        } catch (e) {}
        return null;
    }
    function withTimeout(p, ms) {
        return Promise.race([p.then(() => 'ok'), new Promise(r => setTimeout(() => r('timeout'), ms))]);
    }
    async function writeUpdates(updates) {
        const db = getDb();
        if (!db) return 'local';
        try { return await withTimeout(db.ref().update(updates), 6000); }
        catch (e) { console.warn('[LayerEdit] 저장 실패:', e); return 'error'; }
    }
    function newKey(fid) {
        const db = getDb();
        try { if (db) return db.ref(BASE + '/history/' + fid).push().key; } catch (e) {}
        return 'L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    }
    function resultMsg(result) {
        return result === 'ok' ? '클라우드에 저장되어 모든 직원에게 공유됩니다.'
            : result === 'timeout' ? '기기에 저장했습니다. 인터넷이 연결되면 자동으로 클라우드에 올라갑니다.'
            : '기기에만 저장했습니다 (클라우드 연결 없음).';
    }
    function askName(action) {
        let by = (document.getElementById('inputSurveyor')?.value || localStorage.getItem('last_surveyor_name') || '').trim();
        if (!by) by = (prompt(`${action}하는 사람 이름을 입력해 주세요.`) || '').trim();
        if (by) { try { localStorage.setItem('last_surveyor_name', by); } catch (e) {} }
        return by;
    }

    // ───────────────────────── 원본 시설물: 위치 이동·삭제 반영 ─────────────────────────
    // 레이어 목록은 map.js gisEditLayers() 한 곳 (정수·배수지·가압장·유량계·앞으로 들어올 레이어 포함, 2026-12-12)
    //  → [ID 앞글자, gisData 키, 공간 색인(없으면 null), 레이어 이름, 레이어 키]
    function prefixInfo(id) {
        const e = window.gisEditLayerById ? window.gisEditLayerById(id) : null;
        return e && e.data ? [e.prefix, e.data, e.grid || null, e.name, e.layer] : null;
    }
    // 항목 번호(LM-12) = 데이터셋 배열 순서 + 1 → 바로 찾음 (번호가 어긋난 경우만 훑어봄)
    function datasetItem(id) {
        const m = mm(), info = prefixInfo(id);
        if (!m || !m.gisData || !info) return null;
        const list = m.gisData[info[1]] || [];
        const n = parseInt(String(id).slice(info[0].length), 10);
        if (n > 0 && list[n - 1] && list[n - 1].id === id) return list[n - 1];
        return list.find(x => x.id === id) || null;
    }
    function isPointItem(it) { return it && it.coordinates === undefined && it.c === undefined && it.lat !== undefined; }

    function applyGeom(id, rec) {
        const m = mm(), info = prefixInfo(id);
        const it = datasetItem(id);
        if (!m || !info || !it) return;
        const grid = info[2] ? m[info[2]] : null;   // 공간 색인이 없는 레이어(마커·새 레이어)는 항목 값만 바꿈
        if (info[2] && !grid) return;
        const point = isPointItem(it);
        if (!it._origGeom) it._origGeom = point ? { lat: it.lat, lng: it.lng } : { c: it.coordinates, b: it.brk };
        if (grid && !it._idxOut) grid.remove(it);
        it._idxOut = true;
        markerChanged.add(info[4]);
        if (rec && rec.deleted) { it._deleted = true; it._geomEdited = true; return; }
        it._deleted = false;
        const g = rec || it._origGeom;
        if (point) {
            it.lat = Number(g.lat); it.lng = Number(g.lng);
            if (typeof window.gisProjectLatLngToNorm === 'function') {
                const n = window.gisProjectLatLngToNorm(it.lat, it.lng);
                it._nx = n[0]; it._ny = n[1];
            }
            if (grid) grid.insertPoint(it, it.lat, it.lng);
        } else {
            const cs = (g.c || []).map(p => [Number(p[0]), Number(p[1])]);
            if (cs.length < 2) return;
            it.coordinates = cs;
            // 여러 토막 관로(map.js gisParts): 꼭지점 수가 그대로일 때만 끊긴 자리도 그대로
            const b = Array.isArray(g.b) ? g.b.map(Number) : it._origGeom.b && it._origGeom.c.length === cs.length ? it._origGeom.b : null;
            if (b) it.brk = b; else if (it.brk) delete it.brk;
            if (typeof window.gisPreprojectCoords === 'function') it._normCoords = window.gisPreprojectCoords(cs);
            if (grid) grid.insertPoly(it, cs);
        }
        it._idxOut = false;
        it._geomEdited = !!rec;
    }
    // 마커로 그리는 레이어(정수·배수지·가압장·유량계)는 항목 위치를 바꾼 뒤 마커·라벨을 옮김
    const markerChanged = new Set();
    function syncMarkers(m) {
        if (!markerChanged.size) return;
        const keys = [...markerChanged];
        markerChanged.clear();
        const g = m.gisData || {};
        keys.forEach(k => {
            const e = window.gisEditLayerOf ? window.gisEditLayerOf(k) : null;
            if (!e || !e.marker || !Array.isArray(g[e.data])) return;
            const grp = m.layers && m.layers[k];
            g[e.data].forEach(it => {
                const mk = window.gisMarkerOf ? window.gisMarkerOf(it) : null;
                if (!mk) return;
                if (it._deleted) { if (grp && grp.hasLayer(mk)) grp.removeLayer(mk); return; }
                const ll = mk.getLatLng();
                if (Math.abs(ll.lat - it.lat) > 1e-10 || Math.abs(ll.lng - it.lng) > 1e-10) mk.setLatLng([it.lat, it.lng]);
                if (grp && !grp.hasLayer(mk) && k !== 'reservoirs') grp.addLayer(mk);
            });
            if (k === 'reservoirs' && m.applyReservoirSubVisibility) m.applyReservoirSubVisibility();   // 소분류 켜짐 + 라벨
            else if (k === 'boosters' && m.renderBoosterLabels) m.renderBoosterLabels();
            else if (k === 'meters' && m.renderMeterLabels) m.renderMeterLabels();
        });
    }
    let appliedGeom = {};
    function applyAllGeom() {
        const m = mm();
        if (!m || !m.spatialIndexValves) return false;
        const ids = new Set([...Object.keys(appliedGeom), ...Object.keys(geomRaw || {})]);
        ids.forEach(id => {
            const a = appliedGeom[id], b = geomRaw[id];
            if (JSON.stringify(a || null) === JSON.stringify(b || null)) return;
            if (b && window.ChargeReview && window.ChargeReview.keepPos(id, b)) return; // 부과량검토에서 나중에 고친 위치가 우선
            applyGeom(id, b || null); // b 가 없으면(되돌림) 원래 위치로
        });
        syncMarkers(m);
        appliedGeom = JSON.parse(JSON.stringify(geomRaw || {}));
        if (m.gisCanvasLayer) m.gisCanvasLayer.redraw();
        return true;
    }

    // ───────────────────────── 블록 경계: 변경·추가·삭제 반영 ─────────────────────────
    let blockObjs = new Map(); // id → 지도용 블록 객체 (색상 등 유지를 위해 재사용)
    function applyBlockEdits(gisData) {
        if (!gisData) return;
        if (!gisData._blocksOrig) gisData._blocksOrig = (gisData.blocks || []).map(b => ({ id: b.id, name: b.name, coordinates: b.coordinates }));
        const out = [];
        const seen = new Set();
        const get = (id) => {
            let o = blockObjs.get(id);
            if (!o) {
                o = (gisData.blocks || []).find(b => b.id === id) || { id };
                blockObjs.set(id, o);
            }
            return o;
        };
        gisData._blocksOrig.forEach(ob => {
            seen.add(ob.id);
            const rec = blockRaw[ob.id];
            if (rec && rec.deleted) return;
            const o = get(ob.id);
            const cs = rec && Array.isArray(rec.c) && rec.c.length >= 3 ? rec.c.map(p => [Number(p[0]), Number(p[1])]) : ob.coordinates;
            if (o.coordinates !== cs) { o.coordinates = cs; o._geomV = (o._geomV || 0) + 1; }
            o.name = (rec && rec.name) || ob.name;
            o.memo = (rec && rec.memo) || '';
            o._orig = ob;
            o._edited = !!rec;
            out.push(o);
        });
        Object.keys(blockRaw || {}).forEach(id => {
            if (seen.has(id)) return;
            const rec = blockRaw[id];
            if (!rec || rec.deleted || !Array.isArray(rec.c) || rec.c.length < 3) return;
            const o = get(id);
            const cs = rec.c.map(p => [Number(p[0]), Number(p[1])]);
            if (JSON.stringify(o.coordinates) !== JSON.stringify(cs)) { o.coordinates = cs; o._geomV = (o._geomV || 0) + 1; }
            o.name = rec.name || id;
            o.memo = rec.memo || '';
            o._added = true;
            o._edited = true;
            out.push(o);
        });
        gisData.blocks = out;
    }
    let blocksSig = '';
    function refreshBlocksOnMap() {
        const m = mm();
        if (!m || !m.gisData || !m.gisDataLoaded) return;
        const sig = JSON.stringify(blockRaw || {});
        if (sig === blocksSig) return;
        blocksSig = sig;
        applyBlockEdits(m.gisData);
        if (typeof m.refreshBlocks === 'function') m.refreshBlocks();
        document.dispatchEvent(new CustomEvent('gis-blocks-changed'));
        if (window.BlockInfo && window.BlockInfo.onBlocksChanged) window.BlockInfo.onBlocksChanged();
    }
    function blockById(id) {
        const m = mm();
        return ((m && m.gisData && m.gisData.blocks) || []).find(b => b.id === id) || null;
    }
    function blockByName(name) {
        const m = mm();
        return ((m && m.gisData && m.gisData.blocks) || []).find(b => b.name === name) || null;
    }

    // ───────────────────────── 클라우드 동기화 ─────────────────────────
    let listening = false;
    function listen() {
        if (listening) return;
        const db = getDb();
        if (!db) return;
        listening = true;
        db.ref(BASE + '/geom').on('value', (snap) => {
            geomCloud = snap.val() || {};
            try { localStorage.setItem(LS_GEOM, JSON.stringify(geomCloud)); } catch (e) {}
            geomRaw = Object.assign({}, geomCloud, geomOverlay);   // 저장 전 편집(편집 세션)은 계속 보이게
            whenMapReady(applyAllGeom);
        }, () => { listening = false; });
        db.ref(BASE + '/blocks').on('value', (snap) => {
            blockCloud = snap.val() || {};
            try { localStorage.setItem(LS_BLOCKS, JSON.stringify(blockCloud)); } catch (e) {}
            blockRaw = Object.assign({}, blockCloud, blockOverlay);
            whenMapReady(refreshBlocksOnMap);
        });
    }
    let listenTries = 0;
    const listenTimer = setInterval(() => {
        listen();
        if (listening || ++listenTries > 30) clearInterval(listenTimer);
    }, 1000);

    const readyQueue = [];
    let readyTimer = null;
    function whenMapReady(fn) {
        const m = mm();
        if (m && m.gisDataLoaded && m.spatialIndexValves) { fn(); return; }
        if (!readyQueue.includes(fn)) readyQueue.push(fn);
        if (readyTimer) return;
        readyTimer = setInterval(() => {
            const m2 = mm();
            if (!(m2 && m2.gisDataLoaded && m2.spatialIndexValves)) return;
            clearInterval(readyTimer); readyTimer = null;
            readyQueue.splice(0).forEach(f => f());
        }, 400);
    }
    // 기기에 남아 있던 변경을 먼저 반영 (클라우드 응답 전)
    whenMapReady(() => { applyAllGeom(); refreshBlocksOnMap(); });

    // ───────────────────────── 도형 계산 ─────────────────────────
    function pointInRing(lat, lng, cs) {
        let inside = false;
        for (let k = 0, j = cs.length - 1; k < cs.length; j = k++) {
            const a = cs[k], c = cs[j];
            if ((a[0] > lat) !== (c[0] > lat) && lng < (c[1] - a[1]) * (lat - a[0]) / (c[0] - a[0]) + a[1]) inside = !inside;
        }
        return inside;
    }
    function bboxOf(cs) {
        let s = Infinity, n = -Infinity, w = Infinity, e = -Infinity;
        for (const p of cs) { if (p[0] < s) s = p[0]; if (p[0] > n) n = p[0]; if (p[1] < w) w = p[1]; if (p[1] > e) e = p[1]; }
        return [s, n, w, e];
    }
    function ringAreaM2(cs) {
        if (!cs || cs.length < 3) return 0;
        const lat0 = cs[0][0] * Math.PI / 180;
        const kx = 111320 * Math.cos(lat0), ky = 110574;
        let a = 0;
        for (let i = 0, j = cs.length - 1; i < cs.length; j = i++) a += (cs[j][1] * kx) * (cs[i][0] * ky) - (cs[i][1] * kx) * (cs[j][0] * ky);
        return Math.abs(a / 2);
    }
    function lengthM(cs) {
        let s = 0;
        for (let i = 1; i < cs.length; i++) {
            const a = cs[i - 1], b = cs[i];
            const kx = 111320 * Math.cos(a[0] * Math.PI / 180);
            s += Math.hypot((b[1] - a[1]) * kx, (b[0] - a[0]) * 110574);
        }
        return s;
    }

    // 다각형 연산 라이브러리 (중첩 금지일 때만 필요하므로 그때 불러옴, MIT)
    let clipLibPromise = null;
    function loadClipLib() {
        if (window.polygonClipping) return Promise.resolve(window.polygonClipping);
        if (clipLibPromise) return clipLibPromise;
        const urls = [
            'https://cdn.jsdelivr.net/npm/polygon-clipping@0.15.7/dist/polygon-clipping.umd.min.js',
            'https://unpkg.com/polygon-clipping@0.15.7/dist/polygon-clipping.umd.min.js'
        ];
        clipLibPromise = new Promise((resolve, reject) => {
            const tryAt = (i) => {
                if (i >= urls.length) { clipLibPromise = null; reject(new Error('polygon-clipping 을 불러오지 못했습니다')); return; }
                const sc = document.createElement('script');
                sc.src = urls[i];
                sc.onload = () => window.polygonClipping ? resolve(window.polygonClipping) : tryAt(i + 1);
                sc.onerror = () => tryAt(i + 1);
                document.head.appendChild(sc);
            };
            tryAt(0);
        });
        return clipLibPromise;
    }

    /**
     * 중첩 금지: cs(새/수정 블록)에서 다른 블록과 겹친 부분을 빼고, 가장 큰 조각의 바깥 경계를 돌려줌
     *  - cs 를 통째로 감싸는 블록(상위 블록)은 빼지 않음
     *  - 결과: { cs, removed: 뺀 블록 이름들, pieces, hole } 또는 null(남는 부분 없음)
     */
    async function clipAgainstOthers(cs, selfId, excludeIds) {
        const m = mm();
        const blocks = (m && m.gisData && m.gisData.blocks) || [];
        const bb = bboxOf(cs);
        const others = [];
        const removed = [];
        for (const b of blocks) {
            if (b.id === selfId || !b.coordinates || b.coordinates.length < 3) continue;
            if (excludeIds && excludeIds.has(b.id)) continue;
            const ob = bboxOf(b.coordinates);
            if (ob[1] < bb[0] || ob[0] > bb[1] || ob[3] < bb[2] || ob[2] > bb[3]) continue;
            // 상위 블록: 새 블록의 꼭지점이 모두 그 안에 있음
            if (cs.every(p => pointInRing(p[0], p[1], b.coordinates))) continue;
            others.push(b);
        }
        if (!others.length) return { cs, removed, pieces: 1, hole: false };
        const pc = await loadClipLib();
        const toRing = (c) => { const r = c.map(p => [p[1], p[0]]); r.push([c[0][1], c[0][0]]); return r; };
        const subj = [toRing(cs)];
        const clips = others.map(b => [toRing(b.coordinates)]);
        let res;
        try { res = pc.difference(subj, ...clips); }
        catch (e) { console.warn('[LayerEdit] 겹침 계산 실패', e); return { cs, removed, pieces: 1, hole: false, failed: true }; }
        if (!res || !res.length) return null;
        let best = null, bestA = -1;
        for (const poly of res) {
            const ring = poly[0].slice(0, -1).map(p => [p[1], p[0]]);
            const a = ringAreaM2(ring);
            if (a > bestA) { bestA = a; best = { ring, holes: poly.length - 1 }; }
        }
        const before = ringAreaM2(cs);
        others.forEach(b => {
            // 실제로 잘려 나간 블록만 이름을 알림 (면적이 0.1% 이상 줄었거나 꼭지점이 그 안에 있던 경우)
            if (cs.some(p => pointInRing(p[0], p[1], b.coordinates)) || b.coordinates.some(p => pointInRing(p[0], p[1], cs))) removed.push(b.name);
        });
        if (!best || best.ring.length < 3 || bestA < 1) return null;
        return { cs: best.ring.map(p => [r7(p[0]), r7(p[1])]), removed, pieces: res.length, hole: best.holes > 0, cut: Math.abs(before - bestA) > before * 0.001 };
    }

    // 블록 꼭지점·변 스냅 (다른 블록 경계에 맞춰 붙임)
    function snapToBlocks(ll, selfId) {
        const mp = map(), m = mm();
        if (!snapOn || !mp || !m || !m.gisData) return { lat: ll.lat, lng: ll.lng, kind: null };
        const tol = isTouch() ? 24 : 14;
        const cp = mp.latLngToContainerPoint(ll);
        const mpp = 40075016.686 * Math.cos(ll.lat * Math.PI / 180) / Math.pow(2, mp.getZoom() + 8);
        const dLat = (tol * mpp * 1.6) / 111320, dLng = dLat / Math.cos(ll.lat * Math.PI / 180);
        let bestV = null, bv = tol, bestE = null, be = tol;
        for (const b of m.gisData.blocks || []) {
            if (b.id === selfId) continue;
            const cs = b.coordinates;
            if (!cs || cs.length < 3) continue;
            if (!b._bbox) b._bbox = bboxOf(cs);
            const bb = b._bbox;
            if (bb[1] < ll.lat - dLat || bb[0] > ll.lat + dLat || bb[3] < ll.lng - dLng || bb[2] > ll.lng + dLng) continue;
            let prev = mp.latLngToContainerPoint(cs[cs.length - 1]), pa = cs[cs.length - 1];
            for (let j = 0; j < cs.length; j++) {
                const q = mp.latLngToContainerPoint(cs[j]);
                const dv = Math.hypot(q.x - cp.x, q.y - cp.y);
                if (dv < bv) { bv = dv; bestV = { lat: cs[j][0], lng: cs[j][1] }; }
                const dx = q.x - prev.x, dy = q.y - prev.y, L2 = dx * dx + dy * dy;
                if (L2 > 0) {
                    const t = Math.max(0, Math.min(1, ((cp.x - prev.x) * dx + (cp.y - prev.y) * dy) / L2));
                    const de = Math.hypot(prev.x + t * dx - cp.x, prev.y + t * dy - cp.y);
                    if (de < be) { be = de; bestE = { lat: pa[0] + (cs[j][0] - pa[0]) * t, lng: pa[1] + (cs[j][1] - pa[1]) * t }; }
                }
                prev = q; pa = cs[j];
            }
        }
        if (bestV) return { ...bestV, kind: 'vertex' };
        if (bestE) return { ...bestE, kind: 'edge' };
        return { lat: ll.lat, lng: ll.lng, kind: null };
    }

    // ───────────────────────── 편집 상태 ─────────────────────────
    // ed = { mode:'pick'|'edit'|'draw', target, geom, group, vertexMode, selV, dirty, preview, handles }
    //   target = { kind:'point'|'line'|'block', src:'orig'|'added'|'block', id, item, layerName }
    let ed = null;

    function hintText() {
        if (!ed) return '';
        if (ed.mode === 'pick') return '수정할 시설물이나 블록을 누르세요 · Shift+클릭으로 여러 개 선택';
        if (ed.mode === 'multi') return ed.dirty ? `${ed.multi.length}개를 옮겼습니다 · [저장]` : '✥ 로 함께 이동 · [삭제] 로 모두 삭제 · Shift+클릭으로 더하기/빼기';
        if (ed.mode === 'draw') {
            const n = ed.geom.length;
            let h = n === 0 ? '첫 꼭지점을 누르세요' : n < 3 ? '다음 꼭지점을 누르세요' : `꼭지점 ${n}개 · ${(ringAreaM2(ed.geom) / 1e6).toFixed(3)}km² · [완료]${isTouch() ? '' : ' 또는 오른쪽 클릭'}`;
            h += overlapOn ? ' · 중첩 허용' : ' · 겹치면 기존 경계에 맞춰 잘림';
            return h;
        }
        const t = ed.target;
        if (t.kind === 'point') return ed.dirty ? '위치를 옮겼습니다 · [저장]' : '분홍 손잡이를 끌어 옮기거나 [삭제]';
        if (t.kind === 'line') return ed.dirty ? '수정했습니다 · [저장]' : '꼭지점을 끌거나 ✥ 로 통째로 이동';
        if (ed.vertexMode) return ed.selV !== null ? '선택한 꼭지점: 끌어서 옮기거나 [점 삭제]' : '꼭지점을 끌어 옮기기 · 변 가운데 + 를 끌면 꼭지점 추가';
        return ed.dirty ? '수정했습니다 · [저장]' : '✥ 로 통째로 이동 · [꼭지점] 으로 경계 수정 · [삭제]';
    }
    function titleText() {
        if (!ed) return '';
        if (ed.mode === 'pick') return '레이어 수정';
        if (ed.mode === 'draw') return '블록경계 추가';
        if (ed.mode === 'multi') return `${ed.multi.length}개 선택`;
        const t = ed.target;
        return `${t.layerName} ${t.kind === 'block' ? (t.item.name || '') : ''}`.trim();
    }
    function syncBar() {
        const bar = $('layerEditBar');
        if (!bar) return;
        bar.style.display = ed ? 'flex' : 'none';
        if (window.QgEdit) window.QgEdit.sync();
        if (!ed) return;
        $('leTitle').textContent = titleText();
        $('leHint').textContent = hintText();
        const show = (id, on) => { const el = $(id); if (el) el.style.display = on ? '' : 'none'; };
        const isBlock = ed.mode === 'draw' || (ed.mode === 'edit' && ed.target.kind === 'block')
            || (ed.mode === 'multi' && ed.multi.some(x => x.t.kind === 'block'));
        show('leSnap', ed.mode === 'edit' || ed.mode === 'draw');
        show('leOverlap', isBlock);
        show('leVertex', ed.mode === 'edit' && ed.target.kind === 'block');
        show('leDelVertex', ed.mode === 'edit' && ed.target.kind !== 'point' && ed.selV !== null && ed.selV !== undefined);
        show('leUndo', ed.mode === 'draw');
        show('leDelete', ed.mode === 'edit' || ed.mode === 'multi');
        show('leSave', ed.mode !== 'pick');
        $('leSnap') && $('leSnap').classList.toggle('active', snapOn);
        const ov = $('leOverlap');
        if (ov) {
            ov.classList.toggle('active', overlapOn);
            ov.querySelector('span').textContent = overlapOn ? '중첩 허용' : '중첩 금지';
            ov.title = overlapOn ? '지금: 블록끼리 겹쳐도 그대로 저장 (누르면 금지)' : '지금: 겹친 부분은 기존 경계에 맞춰 잘라 냄 (누르면 허용)';
        }
        $('leVertex') && $('leVertex').classList.toggle('active', !!ed.vertexMode);
        const save = $('leSave');
        if (save) {
            save.querySelector('span').textContent = ed.mode === 'draw' ? '완료' : '저장';
            save.disabled = ed.mode === 'draw' ? ed.geom.length < 3 : !ed.dirty;
        }
        const cancel = $('leCancel');
        if (cancel) cancel.querySelector('span').textContent = ed.mode === 'pick' ? '닫기' : '취소';
    }

    function closeFieldAddMenu() {
        const menu = $('fieldAddMenu');
        if (menu) menu.style.display = 'none';
        $('btnFieldAdd') && $('btnFieldAdd').classList.remove('active');
    }

    function begin(mode) {
        const mp = map();
        if (!mp) return;
        if (ed) end();
        if (window.FieldAdd && window.FieldAdd.isDrawing && window.FieldAdd.isDrawing()) window.FieldAdd.stop();
        if (window.SurveyTargets && window.SurveyTargets.isSelecting && window.SurveyTargets.isSelecting()) window.SurveyTargets.stopSelect();
        if (window.FacilityEditor && window.FacilityEditor.cancelDraft) window.FacilityEditor.cancelDraft();
        closeFieldAddMenu();
        ed = { mode, target: null, geom: null, group: L.layerGroup().addTo(mp), vertexMode: false, selV: null, dirty: false, handles: [] };
        mp.on('click', onMapClick);
        mp.on('mousemove', onMouseMove);
        mp.on('moveend', onMoveEnd);
        mp.on('contextmenu', onContextMenu);
        if (mp.doubleClickZoom) mp.doubleClickZoom.disable();
        mp.getContainer().classList.add('layer-editing');
        $('btnFieldAdd') && $('btnFieldAdd').classList.add('drawing');
        if (mode === 'draw') {
            ed.geom = [];
            ensureBlocksVisible();
            mp.getContainer().classList.add('field-add-drawing');
        }
        syncBar();
    }

    function end() {
        const mp = map();
        if (mp) {
            mp.off('click', onMapClick);
            mp.off('mousemove', onMouseMove);
            mp.off('moveend', onMoveEnd);
            mp.off('contextmenu', onContextMenu);
            if (mp.doubleClickZoom) mp.doubleClickZoom.enable();
            mp.getContainer().classList.remove('layer-editing', 'field-add-drawing');
            if (ed && ed.group) mp.removeLayer(ed.group);
        }
        ed = null;
        $('btnFieldAdd') && $('btnFieldAdd').classList.remove('drawing');
        setMultiHighlight(null);
        const m = mm();
        if (m) m.clearGisSelection();
        syncBar();
    }

    function ensureBlocksVisible() {
        const m = mm();
        if (!m || !m.layerVisibility || m.layerVisibility.blocks !== false) return;
        if (typeof m.toggleGisLayer === 'function') m.toggleGisLayer('blocks', true);
        const chk = document.querySelector('.glc-checkbox[data-layer="blocks"], input[data-layer="blocks"]');
        if (chk) chk.checked = true;
    }

    // ───────────────────────── 고르기 ─────────────────────────
    function containingBlock(ll) {
        const m = mm();
        const blocks = (m && m.gisData && m.gisData.blocks) || [];
        let best = null, bestA = Infinity;
        for (const b of blocks) {
            const cs = b.coordinates;
            if (!cs || cs.length < 3) continue;
            if (!b._bbox) b._bbox = bboxOf(cs);
            const bb = b._bbox;
            if (ll.lat < bb[0] || ll.lat > bb[1] || ll.lng < bb[2] || ll.lng > bb[3]) continue;
            if (!pointInRing(ll.lat, ll.lng, cs)) continue;
            const a = ringAreaM2(cs);
            if (a < bestA) { bestA = a; best = b; }
        }
        return best;
    }

    // 지도의 시설물 객체 → 편집 대상
    let svNoteAt = 0;
    function targetFor(it) {
        if (!it) return null;
        // 4.현장조사 화면: 기존 레이어 시설의 이동·삭제는 하지 않음 (현장조사 레이어는 따로, 2026-12-12)
        if (document.body.classList.contains('survey-mode') && !(it._added && it.sv)) {
            if (Date.now() - svNoteAt > 3000) { svNoteAt = Date.now(); const t = '현장조사 화면에서는 기존 레이어 시설을 옮기거나 지우지 않습니다 (관망도 화면에서). 현장조사에서 추가한 것만 고칠 수 있습니다.'; if (window.QgEdit && window.QgEdit.say) window.QgEdit.say(t, 4000); else alert(t); }
            return null;
        }
        if (it._added) {
            const L0 = window.FacilityEditor && window.FacilityEditor.layerOf(it);
            return { kind: it._geom === 'line' ? 'line' : 'point', src: 'added', id: it.id, item: it, layerName: (L0 && L0.name) || '현장 추가' };
        }
        const info = prefixInfo(it.id);
        if (!info) return null;
        const point = isPointItem(it);
        return { kind: point ? 'point' : 'line', src: 'orig', id: it.id, item: it, layerName: point && /^VLV-/.test(it.id) ? (it.cat || '밸브') : info[3], layerKey: info[4] };
    }
    function pickAt(ll) {
        const m = mm();
        if (!m) return null;
        // 편집 도구(js/qgEdit.js)로 연 경우: 편집 중인 레이어 것만 고름
        const only = window.QgEdit ? window.QgEdit.onlyLayer() : null;
        const hit = only === 'blocks' ? null : (typeof m.pickFacilityAt === 'function' ? m.pickFacilityAt(ll, only || undefined) : null);
        const t = hit ? targetFor(hit.item) : null;
        if (t) return t;
        if ((!only || only === 'blocks') && m.layerVisibility.blocks !== false) {
            const b = containingBlock(ll);
            if (b) return { kind: 'block', src: 'block', id: b.id, item: b, layerName: '블록경계' };
        }
        return null;
    }
    function selFor(t) {
        if (t.kind === 'point') return { kind: 'point', lat: t.item.lat, lng: t.item.lng, item: t.item };
        if (t.kind === 'line') return { kind: 'line', item: t.item };
        return null;
    }
    function setMultiHighlight(list) {
        const m = mm();
        if (!m) return;
        m.gisSelectionMulti = list && list.length ? list.map(selFor).filter(Boolean) : null;
        if (m.gisCanvasLayer) m.gisCanvasLayer.redraw();
    }

    function select(t) {
        if (!ed) begin('pick');
        clearHandles();
        setMultiHighlight(null);
        ed.multi = null;
        ed.mode = 'edit';
        ed.target = t;
        ed.dirty = false;
        ed.selV = null;
        // 편집 도구의 '꼭지점 도구'로 블록을 고르면 바로 꼭지점 편집
        ed.vertexMode = !!(t.kind === 'block' && window.QgEdit && window.QgEdit.tool() === 'vertex');
        if (t.kind === 'point') ed.geom = { lat: t.item.lat, lng: t.item.lng };
        else ed.geom = (t.item.coordinates || t.item.c || []).map(p => [p[0], p[1]]);
        ed.origGeom = JSON.parse(JSON.stringify(ed.geom));
        const m = mm();
        if (m) {
            if (t.kind === 'point') m.setGisSelection({ kind: 'point', lat: t.item.lat, lng: t.item.lng, item: t.item });
            else if (t.kind === 'line') m.setGisSelection({ kind: 'line', item: t.item });
            else m.clearGisSelection();
        }
        drawEdit();
        syncBar();
    }

    // ───────────────────────── 편집 화면 (미리보기·손잡이) ─────────────────────────
    function clearHandles() {
        if (!ed || !ed.group) return;
        ed.group.clearLayers();
        ed.preview = null;
        ed.handles = [];
        ed.moveHandle = null;
        ed.ind = null;
        ed.rubber = null;
    }
    function handleIcon(cls, size) {
        return L.divIcon({ className: 'fa-vertex-wrap', html: `<span class="${cls}"></span>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
    }
    function centerOf(cs) {
        const bb = bboxOf(cs);
        return [(bb[0] + bb[1]) / 2, (bb[2] + bb[3]) / 2];
    }
    // 여러 토막 관로면 토막마다 나눠서 (없는 선이 이어져 보이지 않게)
    const partsOf = (t, geom) => (t.item && t.item.brk && window.gisParts ? window.gisParts({ coordinates: geom, brk: t.item.brk }) : geom);
    function updatePreview() {
        if (!ed || !ed.group) return;
        const t = ed.target;
        if (ed.mode === 'draw') {
            if (!ed.preview) ed.preview = L.polygon([], { color: '#EC4899', weight: 3, fillColor: '#EC4899', fillOpacity: 0.12, interactive: false }).addTo(ed.group);
            ed.preview.setLatLngs(ed.geom);
            return;
        }
        if (!t) return;
        if (t.kind === 'point') return;
        if (!ed.preview) {
            ed.preview = t.kind === 'block'
                ? L.polygon(ed.geom, { color: '#EC4899', weight: 3, dashArray: '8 5', fillColor: '#EC4899', fillOpacity: 0.1, interactive: false }).addTo(ed.group)
                : L.polyline(partsOf(t, ed.geom), { color: '#EC4899', weight: 4, opacity: 0.95, interactive: false }).addTo(ed.group);
        } else ed.preview.setLatLngs(partsOf(t, ed.geom));
    }
    function drawEdit() {
        if (!ed || ed.mode !== 'edit') return;
        clearHandles();
        const t = ed.target;
        if (t.kind === 'point') {
            const mk = L.marker([ed.geom.lat, ed.geom.lng], { icon: handleIcon('le-point-handle', 34), draggable: true, autoPan: true, zIndexOffset: 1200, keyboard: false });
            mk.on('drag', (e) => {
                const ll = e.target.getLatLng();
                const s = pointSnap(ll);
                showIndicator(s.kind ? s : null);
            });
            mk.on('dragend', (e) => {
                const s = pointSnap(e.target.getLatLng());
                ed.geom = { lat: s.lat, lng: s.lng };
                e.target.setLatLng([s.lat, s.lng]);
                showIndicator(null);
                ed.dirty = Math.abs(s.lat - ed.origGeom.lat) > 1e-9 || Math.abs(s.lng - ed.origGeom.lng) > 1e-9;
                syncBar();
            });
            mk.addTo(ed.group);
            ed.handles.push(mk);
            return;
        }
        updatePreview();
        // ✥ 통째 이동 손잡이
        const c = centerOf(ed.geom);
        const mv = L.marker(c, { icon: handleIcon('le-move-handle', 34), draggable: true, autoPan: true, zIndexOffset: 1300, keyboard: false, title: '통째로 이동' });
        let start = null, startGeom = null;
        mv.on('dragstart', (e) => {
            start = e.target.getLatLng();
            startGeom = ed.geom.map(p => [p[0], p[1]]);
            ed.handles.forEach(h => { if (h !== mv) ed.group.removeLayer(h); });
        });
        mv.on('drag', (e) => {
            const ll = e.target.getLatLng();
            const dLat = ll.lat - start.lat, dLng = ll.lng - start.lng;
            ed.geom = startGeom.map(p => [p[0] + dLat, p[1] + dLng]);
            updatePreview();
        });
        mv.on('dragend', () => {
            ed.geom = ed.geom.map(p => [r7(p[0]), r7(p[1])]);
            afterGeomChange();
        });
        mv.addTo(ed.group);
        ed.moveHandle = mv;
        ed.handles.push(mv);
        if (t.kind === 'line' || ed.vertexMode) drawVertexHandles();
    }

    function drawVertexHandles() {
        const mp = map();
        if (!mp || !ed) return;
        const t = ed.target;
        const closed = t.kind === 'block';
        const vb = mp.getBounds().pad(0.15);
        const cs = ed.geom;
        const idx = [];
        for (let i = 0; i < cs.length; i++) if (vb.contains(cs[i])) idx.push(i);
        if (idx.length > MAX_VERTEX_HANDLES) {
            ed.tooMany = true;
            $('leHint').textContent = `꼭지점이 너무 많습니다(${idx.length}개) · 확대하면 꼭지점이 보입니다`;
            return;
        }
        ed.tooMany = false;
        idx.forEach(i => {
            const mk = L.marker(cs[i], { icon: handleIcon('fa-vertex' + (ed.selV === i ? ' le-sel' : ''), 22), draggable: true, autoPan: true, zIndexOffset: 1100, keyboard: false });
            mk.on('click', (e) => {
                L.DomEvent.stopPropagation(e);
                ed.selV = ed.selV === i ? null : i;
                drawEdit();
                syncBar();
            });
            mk.on('drag', (e) => {
                const s = vertexSnap(e.target.getLatLng());
                ed.geom[i] = [s.lat, s.lng];
                updatePreview();
                showIndicator(s.kind ? s : null);
            });
            mk.on('dragend', (e) => {
                const s = vertexSnap(e.target.getLatLng());
                ed.geom[i] = [r7(s.lat), r7(s.lng)];
                ed.selV = i;
                showIndicator(null);
                afterGeomChange();
            });
            mk.addTo(ed.group);
            ed.handles.push(mk);
        });
        // 변 가운데 + : 끌면 그 자리에 꼭지점 추가 (확대했을 때만)
        // (여러 토막 관로는 끊긴 자리가 밀리지 않게 꼭지점 옮기기만 됨)
        if (mp.getZoom() >= 16 && !(t.item && t.item.brk)) {
            const n = cs.length;
            const last = closed ? n : n - 1;
            for (let i = 0; i < last; i++) {
                const a = cs[i], b = cs[(i + 1) % n];
                const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
                if (!vb.contains(mid)) continue;
                const pa = mp.latLngToContainerPoint(a), pb = mp.latLngToContainerPoint(b);
                if (Math.hypot(pa.x - pb.x, pa.y - pb.y) < 36) continue;
                const mk = L.marker(mid, { icon: handleIcon('le-mid-handle', 18), draggable: true, autoPan: true, zIndexOffset: 1050, keyboard: false, title: '끌어서 꼭지점 추가' });
                let ins = -1;
                mk.on('dragstart', () => { ed.geom.splice(i + 1, 0, mid.slice()); ins = i + 1; });
                mk.on('drag', (e) => {
                    const s = vertexSnap(e.target.getLatLng());
                    ed.geom[ins] = [s.lat, s.lng];
                    updatePreview();
                    showIndicator(s.kind ? s : null);
                });
                mk.on('dragend', (e) => {
                    const s = vertexSnap(e.target.getLatLng());
                    ed.geom[ins] = [r7(s.lat), r7(s.lng)];
                    ed.selV = ins;
                    showIndicator(null);
                    afterGeomChange();
                });
                mk.addTo(ed.group);
                ed.handles.push(mk);
            }
        }
    }

    async function afterGeomChange() {
        if (!ed || ed.mode !== 'edit') return;
        const t = ed.target;
        if (t.kind === 'block' && !overlapOn) {
            const r = await clipAgainstOthers(ed.geom, t.id).catch(() => ({ cs: ed.geom, failed: true }));
            if (!r) {
                alert('다른 블록과 완전히 겹쳐 남는 부분이 없습니다. 이전 모양으로 되돌립니다.\n(겹치게 하려면 [중첩 금지]를 눌러 허용으로 바꾸세요)');
                ed.geom = ed.lastGood ? ed.lastGood.map(p => p.slice()) : ed.origGeom.map(p => p.slice());
            } else {
                if (r.failed) $('leHint').textContent = '겹침 검사 도구를 불러오지 못해 그대로 둡니다';
                ed.geom = r.cs;
                if (r.cut) flash(`겹친 부분을 잘라 냈습니다${r.removed.length ? ' (' + r.removed.slice(0, 4).join(', ') + ')' : ''}`);
            }
        }
        if (ed.selV !== null && ed.selV >= ed.geom.length) ed.selV = null;
        ed.lastGood = ed.geom.map(p => p.slice());
        ed.dirty = JSON.stringify(ed.geom) !== JSON.stringify(ed.origGeom);
        drawEdit();
        syncBar();
    }

    let flashTimer = null;
    function flash(msg) {
        const h = $('leHint');
        if (!h) return;
        h.textContent = msg;
        h.classList.add('le-flash');
        clearTimeout(flashTimer);
        flashTimer = setTimeout(() => { h.classList.remove('le-flash'); syncBar(); }, 3500);
    }

    function pointSnap(ll) {
        if (!snapOn || !ed || !ed.target) return { lat: ll.lat, lng: ll.lng, kind: null };
        if (/^BIL-/.test(ed.target.id) || (ed.target.item && ed.target.item.t === 'consumer')) return { lat: ll.lat, lng: ll.lng, kind: null };
        if (!window.FieldAdd) return { lat: ll.lat, lng: ll.lng, kind: null };
        const s = window.FieldAdd.snapLatLng(ll, { force: true });
        return { lat: s.lat, lng: s.lng, kind: s.kind };
    }
    function vertexSnap(ll) {
        if (!ed || !ed.target && ed.mode !== 'draw') return { lat: ll.lat, lng: ll.lng, kind: null };
        if (ed.mode === 'draw' || ed.target.kind === 'block') return snapToBlocks(ll, ed.target ? ed.target.id : null);
        if (!snapOn || !window.FieldAdd) return { lat: ll.lat, lng: ll.lng, kind: null };
        const s = window.FieldAdd.snapLatLng(ll, { force: true, exclude: ed.target.item });
        return { lat: s.lat, lng: s.lng, kind: s.kind };
    }
    function showIndicator(s) {
        if (!ed || !ed.group) return;
        if (!s) { if (ed.ind) { ed.group.removeLayer(ed.ind); ed.ind = null; } return; }
        const icon = L.divIcon({ className: 'fa-vertex-wrap', html: `<span class="fa-snap-ind ${s.kind}"></span>`, iconSize: [26, 26], iconAnchor: [13, 13] });
        if (!ed.ind) ed.ind = L.marker([s.lat, s.lng], { icon, interactive: false, keyboard: false, zIndexOffset: 900 }).addTo(ed.group);
        else { ed.ind.setLatLng([s.lat, s.lng]); ed.ind.setIcon(icon); }
    }

    // ───────────────────────── 지도 이벤트 ─────────────────────────
    function onMapClick(e) {
        if (!ed) return;
        if (ed.mode === 'draw') {
            const s = snapToBlocks(e.latlng, null);
            const last = ed.geom[ed.geom.length - 1];
            if (last && Math.abs(last[0] - s.lat) < 1e-9 && Math.abs(last[1] - s.lng) < 1e-9) return;
            ed.geom.push([r7(s.lat), r7(s.lng)]);
            drawDrawHandles();
            syncBar();
            return;
        }
        if ((ed.mode === 'edit' || ed.mode === 'multi') && ed.dirty) {
            flash('수정한 내용이 있습니다 · [저장] 또는 [취소]를 누르세요');
            return;
        }
        const shift = !!(e.originalEvent && e.originalEvent.shiftKey);
        const t = pickAt(e.latlng);
        if (shift) {
            if (!t) return;
            const cur = ed.mode === 'multi' ? ed.multi.map(x => x.t) : (ed.mode === 'edit' && ed.target ? [ed.target] : []);
            const i = cur.findIndex(x => x.id === t.id && x.src === t.src);
            if (i >= 0) cur.splice(i, 1); else cur.push(t);
            if (cur.length >= 2) enterMulti(cur);
            else if (cur.length === 1) select(cur[0]);
            else toPick();
            return;
        }
        if (t) select(t);
        else if (ed.mode === 'edit' || ed.mode === 'multi') toPick();
    }
    function toPick() {
        clearHandles();
        setMultiHighlight(null);
        ed.mode = 'pick'; ed.target = null; ed.multi = null; ed.dirty = false;
        const m = mm(); if (m) m.clearGisSelection();
        syncBar();
    }
    // 오른쪽 클릭: 블록 그리기 완료
    function onContextMenu(e) {
        if (e && e.originalEvent) e.originalEvent.preventDefault();
        if (ed && ed.mode === 'draw' && ed.geom.length >= 3) finishDraw();
    }

    // ───────────────────────── 여러 개 선택 (Shift+클릭): 함께 이동·삭제 ─────────────────────────
    function geomOf(t) {
        return t.kind === 'point' ? { lat: t.item.lat, lng: t.item.lng } : (t.item.coordinates || t.item.c || []).map(p => [p[0], p[1]]);
    }
    function enterMulti(targets) {
        clearHandles();
        ed.mode = 'multi';
        ed.target = null;
        ed.dirty = false;
        ed.vertexMode = false;
        ed.selV = null;
        ed.multi = targets.map(t => ({ t, geom: geomOf(t), orig: geomOf(t) }));
        const m = mm(); if (m) m.setGisSelection(null);
        setMultiHighlight(targets);
        drawMulti();
        syncBar();
    }
    function multiBounds() {
        const pts = [];
        ed.multi.forEach(x => { if (x.t.kind === 'point') pts.push([x.geom.lat, x.geom.lng]); else x.geom.forEach(p => pts.push(p)); });
        return pts;
    }
    function drawMulti() {
        if (!ed || ed.mode !== 'multi') return;
        clearHandles();
        const shapes = ed.multi.map(x => {
            if (x.t.kind === 'point') return L.circleMarker([x.geom.lat, x.geom.lng], { radius: 9, color: '#EC4899', weight: 3, fillOpacity: 0.15, interactive: false }).addTo(ed.group);
            if (x.t.kind === 'line') return L.polyline(partsOf(x.t, x.geom), { color: '#EC4899', weight: 4, opacity: 0.9, interactive: false }).addTo(ed.group);
            return L.polygon(x.geom, { color: '#EC4899', weight: 3, dashArray: '8 5', fillColor: '#EC4899', fillOpacity: 0.1, interactive: false }).addTo(ed.group);
        });
        const c = centerOf(multiBounds());
        const mv = L.marker(c, { icon: handleIcon('le-move-handle', 34), draggable: true, autoPan: true, zIndexOffset: 1300, keyboard: false, title: '함께 이동' });
        let start = null, startGeoms = null;
        mv.on('dragstart', (e) => { start = e.target.getLatLng(); startGeoms = ed.multi.map(x => JSON.parse(JSON.stringify(x.geom))); });
        mv.on('drag', (e) => {
            const ll = e.target.getLatLng();
            const dLat = ll.lat - start.lat, dLng = ll.lng - start.lng;
            ed.multi.forEach((x, i) => {
                const g0 = startGeoms[i];
                if (x.t.kind === 'point') { x.geom = { lat: g0.lat + dLat, lng: g0.lng + dLng }; shapes[i].setLatLng([x.geom.lat, x.geom.lng]); }
                else { x.geom = g0.map(p => [p[0] + dLat, p[1] + dLng]); shapes[i].setLatLngs(x.geom); }
            });
        });
        mv.on('dragend', () => {
            ed.multi.forEach(x => {
                if (x.t.kind === 'point') x.geom = { lat: r7(x.geom.lat), lng: r7(x.geom.lng) };
                else x.geom = x.geom.map(p => [r7(p[0]), r7(p[1])]);
            });
            ed.dirty = ed.multi.some(x => JSON.stringify(x.geom) !== JSON.stringify(x.orig));
            syncBar();
        });
        mv.addTo(ed.group);
        ed.moveHandle = mv;
    }

    let moveRaf = 0, moveLL = null;
    function onMouseMove(e) {
        if (!ed || ed.mode !== 'draw' || isTouch()) return;
        moveLL = e.latlng;
        if (moveRaf) return;
        moveRaf = requestAnimationFrame(() => {
            moveRaf = 0;
            if (!ed || ed.mode !== 'draw' || !moveLL) return;
            const s = snapToBlocks(moveLL, null);
            showIndicator(s.kind ? s : null);
            const last = ed.geom[ed.geom.length - 1];
            if (!last) return;
            const lls = [last, [s.lat, s.lng]];
            if (ed.geom.length >= 2) lls.push(ed.geom[0]);
            if (!ed.rubber) ed.rubber = L.polyline(lls, { color: '#EC4899', weight: 2, dashArray: '6 5', opacity: 0.9, interactive: false }).addTo(ed.group);
            else ed.rubber.setLatLngs(lls);
        });
    }
    function onMoveEnd() {
        if (!ed || ed.mode !== 'edit' || !ed.target || ed.target.kind === 'point') return;
        if (ed.target.kind === 'line' || ed.vertexMode) drawEdit();
    }

    function drawDrawHandles() {
        if (!ed || ed.mode !== 'draw') return;
        clearHandles();
        updatePreview();
        ed.geom.forEach((p, i) => {
            const mk = L.marker(p, { icon: handleIcon('fa-vertex' + (i === 0 ? ' first' : ''), 22), draggable: true, autoPan: true, zIndexOffset: 1100, keyboard: false });
            mk.on('click', (e) => {
                L.DomEvent.stopPropagation(e);
                if (i === 0 && ed.geom.length >= 3) finishDraw(); // 첫 점을 다시 누르면 닫고 완료
            });
            mk.on('drag', (e) => {
                const s = snapToBlocks(e.target.getLatLng(), null);
                ed.geom[i] = [s.lat, s.lng];
                updatePreview();
                showIndicator(s.kind ? s : null);
            });
            mk.on('dragend', (e) => {
                const s = snapToBlocks(e.target.getLatLng(), null);
                ed.geom[i] = [r7(s.lat), r7(s.lng)];
                showIndicator(null);
                drawDrawHandles();
                syncBar();
            });
            mk.addTo(ed.group);
        });
    }

    // ───────────────────────── 저장 ─────────────────────────
    function history(updates, fid, by, rec, layerName, summary) {
        const now = rec.at;
        const key = newKey(fid);
        updates[BASE + '/history/' + fid + '/' + key] = { at: now, by, memo: '', photos: 0, layer: layerName, code: fid, ...rec.hist };
        updates[BASE + '/recent/' + key] = { fid, at: now, by, layer: layerName, code: fid, summary };
    }

    /**
     * 대상 1개의 위치·모양 저장 내용을 updates 에 넣고, 저장 뒤 기기 쪽에 반영할 함수를 돌려줌
     */
    async function buildSave(t, geom, by, now, updates, excludeIds) {
        const pipe = /^(LM2?-|SP-)/.test(t.id) || /^(lm|sp|g:pipes)/.test((t.item && t.item.t) || '');
        let summary = t.kind === 'line' ? (pipe ? '관로 모양 수정' : '선 모양 수정') : '위치 이동';
        if (t.src === 'orig') {
            const rec = t.kind === 'point'
                ? { lat: r7(geom.lat), lng: r7(geom.lng), at: now, by }
                : { c: geom.map(p => [r7(p[0]), r7(p[1])]), at: now, by };
            if (t.kind === 'line' && t.item && t.item.brk) rec.b = t.item.brk;
            updates[BASE + '/geom/' + t.id] = rec;
            history(updates, t.id, by, { at: now, hist: { geom: true } }, t.layerName, summary);
            return { summary, apply: () => { geomRaw[t.id] = rec; } };
        }
        if (t.src === 'added') {
            const patch = t.kind === 'point' ? { lat: r7(geom.lat), lng: r7(geom.lng) } : { c: geom.map(p => [r7(p[0]), r7(p[1])]) };
            Object.keys(patch).forEach(k => { updates[BASE + '/added/' + t.id + '/' + k] = patch[k]; });
            history(updates, t.id, by, { at: now, hist: { geom: true } }, t.layerName, summary);
            return { summary, apply: () => { if (window.FacilityEditor && window.FacilityEditor.patchAddedLocal) window.FacilityEditor.patchAddedLocal(t.id, patch); } };
        }
        let cs = geom.map(p => [r7(p[0]), r7(p[1])]);
        if (!overlapOn) {
            const r = await clipAgainstOthers(cs, t.id, excludeIds).catch(() => ({ cs }));
            if (!r) throw new Error(`블록 '${t.item.name}'이(가) 다른 블록과 완전히 겹쳐 저장할 수 없습니다.`);
            cs = r.cs;
        }
        const rec = { ...(blockRaw[t.id] || {}), name: t.item.name, c: cs, at: now, by };
        delete rec.deleted;
        updates[BASE + '/blocks/' + t.id] = rec;
        summary = `블록 경계 수정 (${t.item.name})`;
        history(updates, t.id, by, { at: now, hist: { geom: true, block: true } }, '블록경계', summary);
        return { summary, apply: () => { blockRaw[t.id] = rec; } };
    }
    function buildDelete(t, by, now, updates) {
        if (t.src === 'orig') {
            const rec = { deleted: { at: now, by }, at: now, by };
            updates[BASE + '/geom/' + t.id] = rec;
            history(updates, t.id, by, { at: now, hist: { deleted: true } }, t.layerName, '삭제');
            return () => { geomRaw[t.id] = rec; };
        }
        if (t.src === 'added') {
            updates[BASE + '/added/' + t.id + '/deleted'] = { at: now, by };
            history(updates, t.id, by, { at: now, hist: { deleted: true } }, t.layerName, '삭제');
            return () => { if (window.FacilityEditor && window.FacilityEditor.patchAddedLocal) window.FacilityEditor.patchAddedLocal(t.id, { deleted: { at: now, by } }); };
        }
        const rec = { ...(blockRaw[t.id] || {}), name: t.item.name, deleted: { at: now, by }, at: now, by };
        if (!rec.c && t.item.coordinates) rec.c = t.item.coordinates.map(p => [r7(p[0]), r7(p[1])]);
        updates[BASE + '/blocks/' + t.id] = rec;
        history(updates, t.id, by, { at: now, hist: { deleted: true, block: true } }, '블록경계', `블록 삭제 (${t.item.name})`);
        return () => { blockRaw[t.id] = rec; };
    }
    // 기기 저장: 저장 전 편집(덧씌우기)은 빼고 저장된 것만
    function persistLocal(noRedraw) {
        const strip = (raw, ov, cloud) => {
            const o = { ...raw };
            Object.keys(ov).forEach(k => { if (k in cloud) o[k] = cloud[k]; else delete o[k]; });
            return o;
        };
        Object.keys(geomRaw).forEach(k => { if (!(k in geomOverlay)) geomCloud[k] = geomRaw[k]; });
        Object.keys(blockRaw).forEach(k => { if (!(k in blockOverlay)) blockCloud[k] = blockRaw[k]; });
        try { localStorage.setItem(LS_GEOM, JSON.stringify(strip(geomRaw, geomOverlay, geomCloud))); } catch (e) {}
        try { localStorage.setItem(LS_BLOCKS, JSON.stringify(strip(blockRaw, blockOverlay, blockCloud))); } catch (e) {}
        if (noRedraw) return;
        applyAllGeom();
        refreshBlocksOnMap();
    }
    function nameOf(t) {
        if (t.kind === 'block') return `블록 '${t.item.name}'`;
        const e = t.src === 'orig' && window.gisEditLayerById ? window.gisEditLayerById(t.id) : null;
        return `${t.layerName} ${t.id}${e && e.marker && t.item.name ? ' (' + t.item.name + ')' : ''}`;
    }

    // ───────────────────────── 편집 세션 ─────────────────────────
    function sesLayer(t) {
        if (t.kind === 'block') return 'blocks';
        if (t.src === 'added') return t.item && t.item._vis;
        const info = prefixInfo(t.id);
        return t.layerKey || (info ? info[4] : null);
    }
    function sesActive(ts) {
        const ES = window.EditSession;
        return !!(ES && ts.length && ts.every(t => ES.isOn(sesLayer(t))));
    }
    const isPend = (t) => t.src === 'added' && window.FacilityEditor && window.FacilityEditor.isPending(t.id);
    // 편집 세션 작업은 누가·언제를 저장할 때 정함 → 자리표시 글자를 넣어 두었다가 바꿈
    const PH_BY = '\u0001BY\u0001', PH_AT = '\u0001AT\u0001';
    const fill = (u, by, now) => JSON.parse(JSON.stringify(u).split(JSON.stringify(PH_BY).slice(1, -1)).join(JSON.stringify(by).slice(1, -1)).split(JSON.stringify(PH_AT).slice(1, -1)).join(now));
    // 대상 1개의 저장 내용(u)을 편집 세션에 넣고 기기 쪽에 덧씌움
    function sesQueue(t, u, kind, label) {
        const ES = window.EditSession, FE = window.FacilityEditor;
        const id = t.id;
        const build = (by, now) => fill(u, by, now);
        if (t.kind === 'block' || t.src === 'orig') {
            const isB = t.kind === 'block';
            const overlay = isB ? blockOverlay : geomOverlay;
            const rec = u[BASE + (isB ? '/blocks/' : '/geom/') + id];
            const had = Object.prototype.hasOwnProperty.call(overlay, id), prev = overlay[id];
            const raw = () => (isB ? blockRaw : geomRaw), cloud = () => (isB ? blockCloud : geomCloud);
            const redraw = () => { if (isB) refreshBlocksOnMap(); else applyAllGeom(); };
            overlay[id] = rec; raw()[id] = rec; redraw();
            ES.queue({
                layer: sesLayer(t), kind, fid: id, label, build,
                after: (by, now) => {
                    const saved = fill(rec, by, now);
                    if (overlay[id] === rec) { delete overlay[id]; raw()[id] = saved; }
                    cloud()[id] = saved;
                    persistLocal(true);
                },
                revert: () => {
                    if (had) overlay[id] = prev; else delete overlay[id];
                    const b = had ? prev : cloud()[id];
                    if (b) raw()[id] = b; else delete raw()[id];
                    redraw();
                }
            });
            return;
        }
        // 저장된 현장 추가 객체
        const pre = BASE + '/added/' + id + '/';
        const patch = {};
        Object.keys(u).forEach(k => { if (k.startsWith(pre)) patch[k.slice(pre.length)] = u[k]; });
        const prevP = FE.getAddedPatch(id);
        FE.setAddedPatch(id, patch);
        ES.queue({
            layer: sesLayer(t), kind, fid: id, label, build,
            after: (by, now) => { FE.patchAddedLocal(id, fill(patch, by, now)); FE.setAddedPatch(id, prevP, true); },
            revert: () => FE.setAddedPatch(id, prevP, true)
        });
    }
    const geomPatch = (t, geom) => (t.kind === 'point' ? { lat: r7(geom.lat), lng: r7(geom.lng) } : { c: geom.map(p => [r7(p[0]), r7(p[1])]) });
    function reselect() {
        const fresh = (t) => {
            const it = t.src === 'block' ? blockById(t.id) : t.src === 'added' ? (window.FacilityEditor && window.FacilityEditor.getAdded(t.id)) : datasetItem(t.id);
            return it && !it._deleted && !it.deleted ? { ...t, item: it } : null;
        };
        if (ed.mode === 'multi') {
            const ts = ed.multi.map(x => fresh(x.t)).filter(Boolean);
            if (ts.length >= 2) enterMulti(ts); else if (ts.length) select(ts[0]); else toPick();
        } else {
            const t = fresh(ed.target);
            if (t) select(t); else toPick();
        }
    }

    async function saveEdit() {
        if (!ed) return;
        if (ed.mode === 'draw') { finishDraw(); return; }
        if (!ed.dirty || (ed.mode !== 'edit' && ed.mode !== 'multi')) return;
        const list = ed.mode === 'multi' ? ed.multi.filter(x => JSON.stringify(x.geom) !== JSON.stringify(x.orig)) : [{ t: ed.target, geom: ed.geom }];
        // 편집 세션 중인 레이어: 클라우드에 바로 쓰지 않고 모음 (편집을 끌 때 반영)
        if (sesActive(list.map(x => x.t))) {
            const by = PH_BY, now = PH_AT;
            const exclude = new Set(list.map(x => x.t.id));
            for (const x of list) {
                if (isPend(x.t)) { window.FacilityEditor.patchPending(x.t.id, geomPatch(x.t, x.geom)); continue; }
                const u = {};
                let b;
                try { b = await buildSave(x.t, x.geom, by, now, u, exclude); } catch (err) { alert(err.message); return; }
                sesQueue(x.t, u, 'geom', `${nameOf(x.t)} ${b.summary}`);
            }
            flash('모아 두었습니다 · 편집을 끌 때 반영');
            reselect();
            return;
        }
        const by = askName('수정');
        if (!by) return;
        const now = new Date().toISOString();
        const updates = {};
        const exclude = new Set(list.map(x => x.t.id));
        const built = [];
        try {
            for (const x of list) built.push(await buildSave(x.t, x.geom, by, now, updates, exclude));
        } catch (err) { alert(err.message); return; }
        const result = await writeUpdates(updates);
        if (result === 'error') { alert('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'); return; }
        built.forEach(b => b.apply());
        persistLocal();
        const head = list.length === 1 ? `[저장 완료] ${nameOf(list[0].t)} ${built[0].summary}` : `[저장 완료] ${list.length}개 함께 이동`;
        doneMsg(head, result);
        // 저장한 뒤 새 위치로 다시 선택
        const fresh = (t) => {
            const it = t.src === 'block' ? blockById(t.id) : t.src === 'added' ? (window.FacilityEditor && window.FacilityEditor.getAdded(t.id)) : datasetItem(t.id);
            return it ? { ...t, item: it } : null;
        };
        if (ed.mode === 'multi') {
            const ts = ed.multi.map(x => fresh(x.t)).filter(Boolean);
            if (ts.length >= 2) enterMulti(ts); else if (ts.length) select(ts[0]); else toPick();
        } else {
            const t = fresh(ed.target);
            if (t) select(t); else toPick();
        }
    }
    function doneMsg(head, result) {
        flash(head.replace(/^\[저장 완료\] /, '저장했습니다: '));
        setTimeout(() => alert(`${head}\n${resultMsg(result)}`), 30);
    }

    async function deleteSelected() {
        if (!ed || (ed.mode !== 'edit' && ed.mode !== 'multi')) return;
        const list = ed.mode === 'multi' ? ed.multi.map(x => x.t) : [ed.target];
        const what = list.length === 1 ? nameOf(list[0]) : `선택한 ${list.length}개(${list.slice(0, 3).map(nameOf).join(', ')}${list.length > 3 ? ' …' : ''})`;
        if (sesActive(list)) {
            const by = PH_BY, now = PH_AT;   // QGIS 처럼 묻지 않고 지움 (편집을 끌 때 반영, 그 전에는 Ctrl+Z)
            list.forEach(t => {
                if (isPend(t)) { window.FacilityEditor.removePending(t.id); window.EditSession.drop(o => o.fid === t.id); return; }
                const u = {};
                buildDelete(t, by, now, u);
                sesQueue(t, u, 'del', `${nameOf(t)} 삭제`);
            });
            if (list.some(t => t.kind === 'block') && typeof window.closeSidePanel === 'function') window.closeSidePanel();
            flash(`${what} 지움 (저장 전 · 편집을 끌 때 반영, Ctrl+Z 되돌리기)`);
            toPick();
            return;
        }
        if (!confirm(`${what} 을(를) 지도에서 삭제할까요?\n삭제한 기록은 수정 이력에 남고, 관리자가 되살릴 수 있습니다.`)) return;
        const by = askName('삭제');
        if (!by) return;
        const now = new Date().toISOString();
        const updates = {};
        const applies = list.map(t => buildDelete(t, by, now, updates));
        const result = await writeUpdates(updates);
        if (result === 'error') { alert('삭제를 저장하지 못했습니다.'); return; }
        applies.forEach(f => f());
        persistLocal();
        if (list.some(t => t.kind === 'block') && typeof window.closeSidePanel === 'function') window.closeSidePanel();
        doneMsg(`[삭제 완료] ${what}`, result);
        toPick();
    }

    async function finishDraw() {
        if (!ed || ed.mode !== 'draw' || ed.geom.length < 3) return;
        let cs = ed.geom.map(p => [r7(p[0]), r7(p[1])]);
        let note = '';
        if (!overlapOn) {
            $('leHint').textContent = '다른 블록과 겹치는지 확인하는 중…';
            let r;
            try { r = await clipAgainstOthers(cs, null); }
            catch (e) { alert('겹침 검사 도구를 불러오지 못했습니다. 인터넷 연결을 확인하거나 [중첩 허용]으로 바꾼 뒤 다시 시도해 주세요.'); syncBar(); return; }
            if (!r) { alert('그린 영역이 기존 블록과 완전히 겹칩니다. 겹치지 않는 곳에 다시 그려 주세요.'); syncBar(); return; }
            if (r.cut) note = `\n겹친 부분은 기존 경계에 맞춰 잘라 냈습니다${r.removed.length ? ': ' + r.removed.slice(0, 6).join(', ') : ''}`;
            if (r.pieces > 1) note += `\n잘린 뒤 ${r.pieces}조각으로 나뉘어 가장 큰 조각만 저장합니다.`;
            if (r.hole) note += '\n안쪽에 다른 블록이 통째로 들어 있어 그 부분은 겹친 채로 남습니다.';
            cs = r.cs;
            ed.geom = cs; updatePreview();
        }
        const area = ringAreaM2(cs);
        const def = `새 블록 ${Object.keys(blockRaw).filter(k => k.startsWith('BLKADD-')).length + 1}`;
        let name = prompt(`블록명을 입력해 주세요. (면적 ${(area / 1e6).toFixed(3)}km²)${note}`, def);
        if (name === null) { syncBar(); return; }
        name = name.trim() || def;
        if (blockByName(name) && !confirm(`'${name}' 블록이 이미 있습니다. 같은 이름으로 저장할까요?`)) { syncBar(); return; }
        const by = askName('등록');
        if (!by) { syncBar(); return; }
        const now = new Date().toISOString();
        const id = 'BLKADD-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase();
        const rec = { name, c: cs, at: now, by, created: true };
        const updates = {};
        updates[BASE + '/blocks/' + id] = rec;
        history(updates, id, by, { at: now, hist: { created: true, block: true } }, '블록경계', `블록 추가 (${name})`);
        if (window.EditSession && window.EditSession.isOn('blocks')) {
            sesQueue({ kind: 'block', id }, updates, 'add', `블록 추가 (${name})`);
            end();
            const m0 = mm();
            if (m0 && typeof m0.highlightBlock === 'function') m0.highlightBlock(name);
            if (window.QgEdit) window.QgEdit.say(`블록 '${name}' 추가 · 저장 전 · 편집을 끌 때 반영`);
            return;
        }
        const result = await writeUpdates(updates);
        if (result === 'error') { alert('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'); return; }
        blockRaw[id] = rec;
        try { localStorage.setItem(LS_BLOCKS, JSON.stringify(blockRaw)); } catch (e) {}
        refreshBlocksOnMap();
        end();
        const m = mm();
        if (m && typeof m.highlightBlock === 'function') m.highlightBlock(name);
        setTimeout(() => alert(`[블록 추가 완료] ${name}\n${resultMsg(result)}`), 30);
    }

    function cancel() {
        if (!ed) return;
        if (ed.mode === 'draw' && ed.geom.length && !confirm('그리던 블록을 취소할까요?')) return;
        if (ed.mode === 'edit' && ed.dirty) {
            if (!confirm('수정한 내용을 버릴까요?')) return;
            select({ ...ed.target });
            return;
        }
        if (ed.mode === 'multi' && ed.dirty) {
            if (!confirm('옮긴 내용을 버릴까요?')) return;
            enterMulti(ed.multi.map(x => x.t));
            return;
        }
        if (ed.mode === 'edit' || ed.mode === 'multi') { toPick(); return; }
        end();
    }

    function deleteVertex() {
        if (!ed || ed.mode !== 'edit' || ed.selV === null) return;
        if (ed.target.item && ed.target.item.brk) { alert('여러 토막으로 된 관로라 꼭지점을 지울 수 없습니다. 옮기기와 관로 삭제는 됩니다.'); return; }
        const min = ed.target.kind === 'block' ? 3 : 2;
        if (ed.geom.length <= min) { alert(`꼭지점이 ${min}개보다 적어질 수 없습니다.`); return; }
        ed.geom.splice(ed.selV, 1);
        ed.selV = null;
        afterGeomChange();
    }

    // ───────────────────────── 외부에서 부르는 동작 (블록 상세창 버튼) ─────────────────────────
    function editBlock(id, vertex) {
        const b = blockById(id);
        if (!b) return;
        begin('pick');
        select({ kind: 'block', src: 'block', id: b.id, item: b, layerName: '블록경계' });
        if (vertex) { ed.vertexMode = true; drawEdit(); syncBar(); }
    }
    async function renameBlock(id, newName, memo) {
        const b = blockById(id);
        if (!b) return false;
        const by = askName('수정');
        if (!by) return false;
        const now = new Date().toISOString();
        const rec = { ...(blockRaw[id] || {}), name: newName, at: now, by };
        if (memo !== undefined) rec.memo = memo;
        if (!rec.c) rec.c = null; // 경계는 원본 그대로 (applyBlockEdits 가 원본 좌표 사용)
        const updates = {};
        updates[BASE + '/blocks/' + id] = rec;
        history(updates, id, by, { at: now, hist: { block: true, changes: { name: { from: b.name, to: newName } } } }, '블록경계', `블록명 ${b.name}→${newName}`);
        const result = await writeUpdates(updates);
        if (result === 'error') { alert('저장하지 못했습니다.'); return false; }
        blockRaw[id] = rec;
        try { localStorage.setItem(LS_BLOCKS, JSON.stringify(blockRaw)); } catch (e) {}
        refreshBlocksOnMap();
        setTimeout(() => alert(`[블록명 수정 완료] ${b._orig ? b._orig.name + ' → ' : ''}${newName}\n${resultMsg(result)}`), 30);
        return true;
    }

    // ───────────────────────── 초기화 ─────────────────────────
    function init() {
        const bar = $('layerEditBar');
        if (bar) {
            L.DomEvent.disableClickPropagation(bar);
            L.DomEvent.disableScrollPropagation(bar);
        }
        document.querySelectorAll('#fieldAddMenu .fam-le').forEach(b => {
            b.addEventListener('click', (e) => {
                e.stopPropagation();
                begin(b.dataset.le === 'block' ? 'draw' : 'pick');
            });
        });
        const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };
        on('leSnap', () => { snapOn = !snapOn; try { localStorage.setItem(LS_SNAP, String(snapOn)); } catch (e) {} syncBar(); if (window.FieldAdd && window.FieldAdd.setSnap) window.FieldAdd.setSnap(snapOn, true); });
        on('leOverlap', () => {
            overlapOn = !overlapOn;
            try { localStorage.setItem(LS_OVERLAP, String(overlapOn)); } catch (e) {}
            syncBar();
            if (!overlapOn) loadClipLib().catch(() => {});
            if (ed && ed.mode === 'edit' && ed.target && ed.target.kind === 'block' && !overlapOn) afterGeomChange();
        });
        on('leVertex', () => {
            if (!ed || ed.mode !== 'edit') return;
            ed.vertexMode = !ed.vertexMode;
            ed.selV = null;
            drawEdit(); syncBar();
        });
        on('leDelVertex', deleteVertex);
        on('leUndo', () => { if (ed && ed.mode === 'draw' && ed.geom.length) { ed.geom.pop(); drawDrawHandles(); syncBar(); } });
        on('leDelete', deleteSelected);
        on('leCancel', cancel);
        on('leSave', saveEdit);
        document.addEventListener('keydown', (e) => {
            if (!ed || /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) return;
            if (e.key === 'Escape') cancel();
            else if (e.key === 'Enter' && ed.mode === 'draw') finishDraw();
            else if ((e.key === 'Delete' || e.key === 'Backspace') && ed.mode === 'edit' && ed.selV !== null) { e.preventDefault(); deleteVertex(); }
            else if (e.key === 'Delete' && (ed.mode === 'multi' || (ed.mode === 'edit' && ed.selV === null))) { e.preventDefault(); deleteSelected(); }
            else if (e.key === 'Backspace' && ed.mode === 'draw') { e.preventDefault(); if (ed.geom.length) { ed.geom.pop(); drawDrawHandles(); syncBar(); } }
        });
        if (!overlapOn) setTimeout(() => loadClipLib().catch(() => {}), 8000); // 미리 받아 둠 (약 50KB)
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.LayerEdit = {
        applyBlockEdits,
        isBusy: () => !!ed,
        // 부과량 레이어를 새로 넣은 뒤 저장된 위치 이동·삭제를 다시 입힘 (js/chargeReview.js)
        reapplyGeom: (pre, skip) => Object.keys(geomRaw).forEach(id => { if (id.startsWith(pre) && geomRaw[id] && !(skip && skip(id, geomRaw[id]))) applyGeom(id, geomRaw[id]); }),
        getSnap: () => snapOn,
        setSnap: (v) => { snapOn = !!v; try { localStorage.setItem(LS_SNAP, String(snapOn)); } catch (e) {} if (ed) syncBar(); },
        start: (mode) => begin(mode === 'block' ? 'draw' : 'pick'),
        stop: end,
        editBlock,
        renameBlock,
        // 일반 화면에서 Shift+클릭으로 고른 시설물들을 레이어 수정(함께 이동·삭제)으로 넘김
        editItems: (items) => {
            const ts = (items || []).map(targetFor).filter(Boolean);
            if (!ts.length) return;
            begin('pick');
            if (ts.length >= 2) enterMulti(ts); else select(ts[0]);
        },
        // 편집 막대 선택 도구(js/qgSelect.js): 고른 것들을 지움 (편집 중이면 편집 세션에 모음)
        deleteItems: (items) => {
            const ts = (items || []).map(targetFor).filter(Boolean);
            if (!ts.length) return;
            begin('pick');
            if (ts.length >= 2) enterMulti(ts); else select(ts[0]);
            return deleteSelected();
        },
        blockById,
        blockByName,
        clipAgainstOthers,
        ringAreaM2,
        lengthM,
        pointInRing,
        bboxOf,
        datasetItem,
        _state: () => ({ ed, geomRaw, blockRaw, overlapOn, base: BASE }),
        _resetDb: () => { listening = false; listen(); }
    };
})();
