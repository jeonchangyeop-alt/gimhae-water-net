/**
 * 1. 부과량검토 (2026-12-15 사용자 요청: SY_geocoding 기능을 관망관리로 옮김)
 *  - 최신 부과량 엑셀을 올리면 관망도 수용가 레이어와 수용가번호로 비교:
 *      같은 번호 = 위치 그대로 + 최신 사용량 / 없어진 번호 = 삭제 / 새 번호 = 주소로 위치를 찾아 추가
 *      비교 기준은 늘 '지금 올라가 있는 달'(1월이 올라가 있으면 1월 ↔ 12월, 다음 달에는 12월 ↔ 1월)
 *  - SHP(직접 작업한 부과량 점 레이어)를 올리면 주소를 찾지 않고 SHP 의 위치·블록명 그대로 통째로 바꿈 (shpReader, o.geo)
 *  - 블록명은 블록경계(GIS)와 겹치는 것만 넣고, 경계 밖은 레이어에 그대로 두되 블록명은 빈칸(목록·지도에서 골라 직접 입력, 다음 달에도 이어짐)
 *  - 같은 엑셀로 유수율분석 부과량(블록별 합계, baseData.js 'charge' 묶음)도 함께 올림. 블록명·사용량 칸은 올릴 때 고름
 *  - [관망도에 반영] 하면 기존 부과량 레이어를 통째로 바꾸고 레이어 이름을 '부과량(26년 7월)' 처럼 바꿈
 *
 * 위치 찾는 차례(SY_geocoding 과 같음): 기존 레이어(옵션1 번호 / 옵션2 번호+주소) → 같은 주소의 기존 수용가 → 공공데이터(도로명→지번, 선택)
 *   → 카카오 주소검색(도로명→지번) → 인근좌표(부번 없이·비슷한 주소) → 불분명
 *
 * 저장(문서 doc): 원본 데이터셋은 그대로 두고 '원본과 다른 것'만 압축해 둠
 *   {v, ym, file, days, use:[원본 순서 사용량|null], chg:{원본순서:{바뀐 칸}}, add:[새 수용가], ex:[제외], gone:[삭제 번호], n:{개수}}
 *   클라우드 waterManager/billingLayer(localhost 는 billingLayer_dev) / data('ZIP:'…) · meta · prev(바로 앞 상태, 되돌리기용)
 *   기기 IndexedDB gimhae_billing_layer_v1 : doc(반영된 것) · draft(반영 전) · fixes(직접 고친 위치) · pub(공공데이터)
 *  - 월별 기록(2026-12-15): hist/{YYYY-MM} = 그 달에 마지막으로 올린 문서, histMeta/{YYYY-MM} = {ym, at, by, n, file, size, ts}
 *  - 전화번호 칸은 읽지 않음. 수용가명은 반영 창에서 고른 경우에만 클라우드에 올림. 카카오에는 주소 글자만 보냄.
 *  - 원본 수용가의 ID(BIL-번호)는 그대로(수정 이력·조사항목 유지), 새 수용가는 'BIL-' + 수용가번호 12자리.
 *  - 시험할 때는 window.__billingLayerDb 에 가짜 저장소를 넣음.
 */
(function () {
    'use strict';

    const IS_DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const ROOT = 'waterManager/' + (IS_DEV ? 'billingLayer_dev' : 'billingLayer');
    const RECENT = 'waterManager/' + (IS_DEV ? 'facilityEdits_dev' : 'facilityEdits') + '/recent';
    const BASE_YM = '2026-01';                      // 데이터셋에 들어 있는 원본 부과량 (부과량자료 2601)
    const MAX_STR = 10485760 - 8192;                // Firebase 글자 값 한도
    const XLSX_URL = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
    const PRE = '경상남도 김해시 ';
    const F_NEW = 1, F_FB = 2, F_FIX = 4, F_ADDR = 8, F_KEEP = 16, F_HALL = 32, F_RV = 64;   // F_KEEP = 주소는 바뀌었지만 새 주소를 못 찾아 예전 위치 유지, F_HALL = 주소를 못 찾아 김해시청에 임시로 모아 둠, F_RV = 엑셀 블록명과 지도 블록이 달라 검토필요

    const $ = (id) => document.getElementById(id);
    const mm = () => window.mapManager;
    const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const num = (v) => Number(v || 0).toLocaleString();
    const S = (v) => String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim();
    const r7 = (v) => Math.round(Number(v) * 1e7) / 1e7;
    const tick = () => new Promise(r => setTimeout(r, 0));
    const ymLabel = (ym) => { const m = /^(\d{4})-(\d{2})$/.exec(ym || ''); return m ? `${m[1].slice(2)}년 ${+m[2]}월` : '-'; };
    const layerNameOf = (ym) => `부과량(${ymLabel(ym)})`;
    const fmtAt = (iso) => { const d = new Date(iso); if (isNaN(d)) return '-'; const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };

    let on = false;
    let doc = null;          // 지금 관망도에 반영된 문서 (null = 원본 26년 1월)
    let meta = null;         // 클라우드 meta
    let W = null;            // 검토 중인 작업 {ym, from, file, days, bsrc, cb, cs, chUp, rows, gone, dirty, fromDoc}
    let busy = null;         // {text, pct}
    let tab = '', q = '', showN = 100;
    let fixes = {};
    let pub = null;          // 공공데이터 {road:Map, jib:Map, ids:Map, at, nRoad, nJib}
    let cancelRun = false;

    // ───────────────────────── IndexedDB ─────────────────────────
    let _db = null;
    let _dbBad = false;         // 기기 저장소가 막혀 있으면(다른 창이 붙잡음 등) 기다리지 않고 저장 없이 계속
    function idb() {
        if (_db) return Promise.resolve(_db);
        if (_dbBad) return Promise.reject(new Error('기기 저장소를 쓸 수 없음'));
        return new Promise((res, rej) => {
            setTimeout(() => { if (!_db) { _dbBad = true; console.warn('[ChargeReview] 기기 저장소가 열리지 않아 이 기기 보관 없이 계속합니다.'); rej(new Error('기기 저장소 응답 없음')); } }, 4000);
            const rq = indexedDB.open('gimhae_billing_layer_v1' + (IS_DEV ? '_dev' : ''), 1);
            rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
            rq.onsuccess = () => { _db = rq.result; _dbBad = false; _db.onversionchange = () => { _db.close(); _db = null; }; res(_db); };
            rq.onerror = () => rej(rq.error);
        });
    }
    async function kget(k) { try { const d = await idb(); return await new Promise(r => { const x = d.transaction('kv').objectStore('kv').get(k); x.onsuccess = () => r(x.result === undefined ? null : x.result); x.onerror = () => r(null); }); } catch (e) { return null; } }
    async function kput(k, v) { try { const d = await idb(); return await new Promise(r => { const t = d.transaction('kv', 'readwrite'); if (v === null) t.objectStore('kv').delete(k); else t.objectStore('kv').put(v, k); t.oncomplete = () => r(true); t.onerror = () => r(false); t.onabort = () => r(false); }); } catch (e) { return false; } }

    function cloud() {
        if (window.__billingLayerDb) return window.__billingLayerDb;
        if (typeof firebase === 'undefined') return null;
        try { return firebase.apps && firebase.apps.length ? firebase.database() : null; } catch (e) { return null; }
    }
    const pack = async (o) => (typeof window.__cloudCompress === 'function' ? window.__cloudCompress(o) : JSON.stringify(o));
    const unpack = async (s) => (typeof window.__cloudDecompress === 'function' ? window.__cloudDecompress(s) : JSON.parse(s));

    // ───────────────────────── 주소 다루기 ─────────────────────────
    function cleanAddr(s) {
        let t = S(s).replace(/\([^)]*\)?/g, ' ').replace(/경상남도|경남|김해시/g, ' ').replace(/\s+/g, ' ').trim();
        let typo = '';
        t = t.replace(/(대로|번길|로|길|동|리)\1(?=\s*\d)/g, (m, a) => { typo = `'${m}' → '${a}'`; return a; });
        t = t.replace(/(로\d+)번(?=\s+\d)/g, (m, a) => { typo = `'${m}' → '${a}번길'`; return a + '번길'; });
        t = t.replace(/(대로|로)\s*(\d+)\s*(번안길|번가길|번길|가길)/g, '$1$2$3');
        return { t, typo };
    }
    const RE_ROAD = /([가-힣][가-힣0-9·.]*?(?:번안길|번가길|가길|번길|대로|로|길))\s*(지하)?\s*(\d+)(?:\s*-\s*(\d+))?(?!\d|번|가길|길|호|층)/;
    const RE_JIB = /([가-힣]+\d*(?:동|리|\d가))\s*(산)?\s*(\d+)(?:\s*-\s*(\d+))?(?!\d|호|층|동|단지|차|블|[A-Za-z])/;
    const RE_EM = /([가-힣]+(?:읍|면))(?=\s|$|[가-힣]+리)/;
    /** 도로명 → {k:'분성로|407-1', nm, no} */
    function roadOf(s) {
        const c = cleanAddr(s), m = RE_ROAD.exec(c.t);
        if (!m) return null;
        const no = `${+m[3]}-${+(m[4] || 0)}`;
        return { k: `${m[1]}${m[2] ? '지하' : ''}|${no}`, nm: m[1], bon: +m[3], bu: +(m[4] || 0), q: `${m[1]} ${m[2] ? '지하 ' : ''}${+m[3]}${+m[4] ? '-' + +m[4] : ''}`, typo: c.typo };
    }
    /** 지번 → {k:'동상동|633-15', em:'진영읍'|''} */
    function jibOf(s) {
        const c = cleanAddr(s), m = RE_JIB.exec(c.t);
        if (!m) return null;
        const e = RE_EM.exec(c.t), em = e ? e[1] : '';
        return { k: `${m[1]}|${m[2] ? '산' : ''}${+m[3]}-${+(m[4] || 0)}`, em, nm: m[1], bon: +m[3], bu: +(m[4] || 0), q: `${em ? em + ' ' : ''}${m[1]} ${m[2] ? '산' : ''}${+m[3]}${+m[4] ? '-' + +m[4] : ''}`, typo: c.typo };
    }
    // 도로명 칸에 지번이, 지번 칸에 도로명이 들어 있는 경우도 읽음
    function keysOf(addr, oaddr) {
        return { r: roadOf(addr) || roadOf(oaddr), j: jibOf(oaddr) || jibOf(addr) };
    }
    function putJib(map, j, lat, lng) {
        let l = map.get(j.k);
        if (!l) { l = []; map.set(j.k, l); }
        if (!l.some(x => x[0] === j.em)) l.push([j.em, lat, lng]);
    }
    // 읍·면이 적힌 주소는 읍·면까지 같아야 하고, 안 적힌 리 주소가 여러 읍·면에 있으면 쓰지 않음(다른 곳으로 잘못 붙는 것 방지)
    function getJib(map, j) {
        const l = map.get(j.k);
        if (!l) return null;
        if (j.em) { const h = l.find(x => x[0] === j.em) || (l.length === 1 && !l[0][0] ? l[0] : null); return h ? [h[1], h[2]] : null; }
        return l.length === 1 ? [l[0][1], l[0][2]] : null;
    }

    // ───────────────────────── 원본 데이터셋 + 반영 문서 → 지도 레이어 ─────────────────────────
    let B = null;            // {arr, use, day, ov:Map(순서 → 바꾸기 전 값), byNo:Map}
    const OV_KEYS = ['name', 'mno', 'blk', 'addr', 'oaddr', 'cat', 'dia'];
    function ensureBase() {
        if (B) return B;
        const g = mm() && mm().gisData;
        if (!g || !Array.isArray(g.billingConsumers)) return null;
        const arr = g.billingConsumers.slice(), n = arr.length;
        B = { arr, use: new Float64Array(n), day: new Float64Array(n), ov: new Map(), byNo: new Map() };
        for (let i = 0; i < n; i++) { B.use[i] = arr[i].use || 0; B.day[i] = arr[i].day || 0; if (arr[i].cno) B.byNo.set(String(arr[i].cno), i); }
        return B;
    }
    const origOf = (i) => { const o = B.ov.get(i); return o ? { ...B.arr[i], ...o } : B.arr[i]; };
    const CHG = { n: 'name', m: 'mno', b: 'blk', a: 'addr', o: 'oaddr', c: 'cat', d: 'dia' };
    const dayOf = (use, days) => Math.round((Number(use) || 0) / (days || 30) * 1000) / 1000;

    function setXY(it, lat, lng) {
        it.lat = lat; it.lng = lng;
        const n = window.gisProjectLatLngToNorm(lat, lng);
        it._nx = n[0]; it._ny = n[1];
    }
    /** 문서를 관망도 레이어에 넣음 (d = null 이면 원본 26년 1월로) */
    function applyDoc(d) {
        const m = mm();
        if (!m || !m.gisData || !m.spatialIndexBilling || !ensureBase()) return false;
        const t0 = performance.now();
        B.ov.forEach((o, i) => { const it = B.arr[i]; Object.assign(it, o); if (o.lat !== undefined) { setXY(it, o.lat, o.lng); delete it._origGeom; } });
        B.ov.clear();
        const list = [], n = B.arr.length;
        for (let i = 0; i < n; i++) {
            const it = B.arr[i];
            if (it._f !== undefined) { it._f = undefined; it._x = undefined; it._q = undefined; }
            if (!d) { it.use = B.use[i]; it.day = B.day[i]; list.push(it); continue; }
            const u = d.use[i];
            if (u === null || u === undefined) continue;
            it.use = u; it.day = dayOf(u, d.days);
            const c = d.chg[i];
            if (c) {
                const o = {};
                for (const k in CHG) if (c[k] !== undefined) { o[CHG[k]] = it[CHG[k]]; it[CHG[k]] = c[k]; }
                if (c.p) { o.lat = it._origGeom ? it._origGeom.lat : it.lat; o.lng = it._origGeom ? it._origGeom.lng : it.lng; setXY(it, c.p[0], c.p[1]); it._origGeom = { lat: c.p[0], lng: c.p[1] }; }
                it._f = c.f || 0; it._x = c.x; it._q = c.q;
                B.ov.set(i, o);
            }
            list.push(it);
        }
        if (d) d.add.forEach(a => {
            const it = { id: 'BIL-' + a[0], name: a[1], cno: a[0], mno: a[2], blk: a[3], addr: a[4], oaddr: a[5], cat: a[6], dia: a[7], use: a[8], day: dayOf(a[8], d.days), cls: '정상', lat: a[9], lng: a[10], _q: a[11], _x: a[12] || undefined, _f: a[13] || 0 };
            setXY(it, it.lat, it.lng);
            list.push(it);
        });
        const grid = m.spatialIndexBilling;
        grid.clear();
        for (let i = 0; i < list.length; i++) { const it = list[i]; it._idxOut = false; it._deleted = false; if (it.lat && it.lng) grid.insertPoint(it, it.lat, it.lng); }
        m.gisData.billingConsumers = list;
        if (window.GIMHAE_GIS_DATA) window.GIMHAE_GIS_DATA.billingConsumers = list;
        doc = d;
        if (window.LayerEdit && window.LayerEdit.reapplyGeom) window.LayerEdit.reapplyGeom('BIL-', keepPos);
        afterLayer();
        console.log(`[ChargeReview] ${layerName()} ${list.length.toLocaleString()}개 레이어 반영 ${Math.round(performance.now() - t0)}ms`);
        return true;
    }
    // 부과량검토에서 직접 고친 위치가 더 나중이면 예전 위치 수정(레이어 편집)을 덮지 않음
    function keepPos(id, rec) {
        if (!doc || !/^BIL-/.test(id) || (rec && rec.deleted)) return false;
        const n = +id.slice(4) - 1;
        const c = B && B.arr[n] && B.arr[n].id === id ? doc.chg[n] : null;
        return !!(c && c.p && doc.at && (!rec.at || new Date(rec.at) < new Date(doc.at)));
    }
    const layerYm = () => (doc ? doc.ym : BASE_YM);
    const layerName = () => layerNameOf(layerYm());
    function afterLayer() {
        const m = mm(), nm = layerName();
        const el = $('billingLayerName'); if (el) el.textContent = nm;
        const op = document.querySelector('#svSelLayer option[value="billing"]'); if (op) op.textContent = nm;
        tagItems(); mm().billingHidden = hid.size ? hid : null; renderLayerSub();
        if (m.updateGisLayerCounts) m.updateGisLayerCounts();
        if (m.clearGisSelection) m.clearGisSelection();
        if (m.gisCanvasLayer) m.gisCanvasLayer.redraw();
        document.dispatchEvent(new CustomEvent('billing-layer-changed', { detail: { ym: layerYm() } }));
        if (on) render();
    }

    // ───────────────────────── 레이어 창 '부과량' 하위 목록: 블록명(유수율분석 기준) + 검토필요 · 경계 외 · 주소 못 찾음 ─────────────────────────
    const G_RV = '#rv', G_OUT = '#out', G_HALL = '#hall';
    const SPEC = [
        { k: G_RV, n: '검토필요', c: '#F97316', tab: 'rv', t: '엑셀 블록명과 실제 경계 안 블록명이 다른 수용가' },
        { k: G_OUT, n: '경계 외', c: '#DC2626', tab: 'out', t: '블록경계 밖이라 블록명이 없는 수용가' },
        { k: G_HALL, n: '주소 못 찾음 (김해시청)', c: '#DB2777', tab: 'none', t: '주소로 위치를 찾지 못해 김해시청에 모아 둔 새 수용가' }
    ];
    const LS_HID = 'billing_blk_hidden_v1';
    let hid = new Set(); try { hid = new Set(JSON.parse(localStorage.getItem(LS_HID) || '[]')); } catch (e) {}
    let grpCnt = new Map();
    // 블록 색 (2026-12-16 사용자 요청: 블록마다 다른 색, 인접 블록끼리는 확실히 다르게). 검토필요·경계 외·시청의 주황·빨강·분홍과 겹치는 색은 뺌
    const BLK_PAL = ['#16A34A', '#7C3AED', '#06B6D4', '#EAB308', '#92400E', '#1E40AF', '#A3E635', '#E879F9', '#134E4A', '#64748B', '#38BDF8', '#B8A06A'];
    const toLab = (h) => {
        const c = [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16) / 255).map(v => (v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92));
        const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
        const x = f((0.4124 * c[0] + 0.3576 * c[1] + 0.1805 * c[2]) / 0.95047), y = f(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]), z = f((0.0193 * c[0] + 0.1192 * c[1] + 0.9505 * c[2]) / 1.08883);
        return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
    };
    const PAL_D = (() => { const L = BLK_PAL.map(toLab); return L.map(a => L.map(b => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]))); })();
    let blkCol = new Map();      // 블록명 → BLK_PAL 번호
    const colorOf = (n) => (blkCol.has(n) ? BLK_PAL[blkCol.get(n)] : '');
    // 이웃 판단 = 수용가 점이 약 150m 칸에서 같은 칸·옆 칸에 있는 블록끼리. 이웃이 많은 블록부터 이웃 색과 가장 많이 다른 색(같은 정도면 덜 쓴 색)을 줌 (약 10ms)
    function colorBlocks(l) {
        const S = 600, cell = new Map(), adj = new Map();
        for (let i = 0; i < l.length; i++) {
            const b = l[i], k = b._bk;
            if (k[0] === '#') continue;
            if (!adj.has(k)) adj.set(k, new Set());
            const id = Math.floor(b.lat * S) * 100000 + Math.floor(b.lng * S * 0.815);
            let c = cell.get(id); if (!c) cell.set(id, c = new Set());
            c.add(k);
        }
        cell.forEach((c, id) => [0, 1, 99999, 100000, 100001].forEach(d => {
            const e = cell.get(id + d); if (!e) return;
            c.forEach(a => e.forEach(b => { if (a !== b) { adj.get(a).add(b); adj.get(b).add(a); } }));
        }));
        const used = BLK_PAL.map(() => 0), out = new Map();
        [...adj.keys()].sort((a, b) => adj.get(b).size - adj.get(a).size || a.localeCompare(b, 'ko', { numeric: true })).forEach(k => {
            const nb = [...adj.get(k)].filter(x => out.has(x)).map(x => out.get(x));
            let best = 0, bs = -Infinity;
            BLK_PAL.forEach((_, i) => {
                const d = nb.length ? Math.min(...nb.map(j => PAL_D[i][j])) : 999, s = Math.min(d, 70) - used[i] * 1.5;
                if (s > bs) { bs = s; best = i; }
            });
            used[best]++; out.set(k, best);
        });
        blkCol = out;
        blkAdj = adj;
    }
    let blkAdj = new Map();
    // 수용가마다 하위 목록 이름표(_bk)와 표시 구분(_g: 0 보통, 1 검토필요, 2 경계 외, 3 시청), 지도 색 번호(_c), 다량 수용가(_bulk)를 붙임
    function tagItems() {
        const l = mm().gisData.billingConsumers, bulk = [];
        grpCnt = new Map();
        for (let i = 0; i < l.length; i++) {
            const it = l[i], f = it._f || 0;
            const k = f & F_HALL ? G_HALL : f & F_RV ? G_RV : (yName(it.blk) || G_OUT);
            it._bk = k; it._g = k === G_HALL ? 3 : k === G_RV ? 1 : k === G_OUT ? 2 : 0;
            it._bulk = it.cls !== '폐전' && ((it.use && it.use >= 300) || (it.dia && it.dia >= 32)) ? 1 : 0;
            if (it._bulk) bulk.push(it);
            grpCnt.set(k, (grpCnt.get(k) || 0) + 1);
        }
        colorBlocks(l);
        for (let i = 0; i < l.length; i++) { const it = l[i]; it._c = it._g ? BLK_PAL.length + it._g - 1 : (blkCol.get(it._bk) || 0); }
        mm().billingColors = BLK_PAL.concat(SPEC.map(x => x.c));
        mm().billingBulk = bulk;
        paintBulkCnt();
    }
    // 다량 수용가 개수 = 지금 켜 둔 블록 것만 (별표도 켜 둔 블록에만 나옴)
    function paintBulkCnt() {
        const bd = $('cntBillingBulk'), l = mm().billingBulk || [];
        if (bd) bd.textContent = num(hid.size ? l.reduce((t, b) => t + (hid.has(b._bk) ? 0 : 1), 0) : l.length);
    }
    /** 권역별 블록 목록 [{n:'명동권역', b:[이름…]}] (유수율분석 블록 + 자료에만 있는 이름) */
    function blkGroups(cnt) {
        const base = yBlocks(), rest = [...cnt.keys()].filter(k => k[0] !== '#' && !base.includes(k)).sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }));
        const reg = (b) => (window.getBlockRegion ? window.getBlockRegion(b) : '블록');
        const g = ['명동권역', '삼계권역', '덕산권역'].map(n => ({ n, b: base.filter(b => reg(b) === n) })).filter(x => x.b.length);
        if (rest.length) g.push({ n: '직접 넣은 이름 · 그 밖', b: rest });
        return g;
    }
    function syncHid() {
        mm().billingHidden = hid.size ? hid : null;
        try { localStorage.setItem(LS_HID, JSON.stringify([...hid])); } catch (e) {}
        if (mm().gisCanvasLayer) mm().gisCanvasLayer.redraw();
    }
    // 권역 묶음 접기·펴기 (2026-12-16 사용자 요청, 처음에는 접힘). 펼친 권역 이름을 기억
    const LS_REG = 'billing_reg_open_v1';
    const regOpen = new Set((() => { try { return JSON.parse(localStorage.getItem(LS_REG) || '[]'); } catch (e) { return []; } })());
    function foldRegs(box, names, open) {
        names.forEach(n => { if (open) regOpen.add(n); else regOpen.delete(n); });
        try { localStorage.setItem(LS_REG, JSON.stringify([...regOpen])); } catch (e) {}
        const gs = [...box.querySelectorAll('.bb-reg')];
        gs.forEach(g => { const o = regOpen.has(g.dataset.n); g.classList.toggle('open', o); g.querySelector('.bb-fold').setAttribute('aria-expanded', String(o)); });
        const a = box.querySelector('[data-foldall]'); if (a) a.textContent = gs.every(g => g.classList.contains('open')) ? '모두 접기' : '모두 펼치기';
    }
    function renderLayerSub() {
        const host = $('glcSub_billing');
        if (!host) return;
        let box = $('billingBlkBox');
        if (!box) {
            box = document.createElement('div'); box.id = 'billingBlkBox'; host.appendChild(box);
            box.addEventListener('change', (e) => {
                const c = e.target, all = [...box.querySelectorAll('[data-bk]')].map(x => x.dataset.bk);
                const ks = c.dataset.all ? all : c.dataset.reg !== undefined ? [...c.closest('.bb-reg').querySelectorAll('[data-bk]')].map(x => x.dataset.bk) : [c.dataset.bk];
                ks.forEach(k => { if (c.checked) hid.delete(k); else hid.add(k); });
                syncHid(); paintHid();
                const bl = $('chkLayer_billing'); if (c.checked && bl && !bl.checked) bl.click();      // 레이어가 꺼져 있으면 함께 켬
            });
            box.addEventListener('click', (e) => {
                const gs = [...box.querySelectorAll('.bb-reg')], fd = e.target.closest('.bb-fold');
                if (fd) { const g = fd.closest('.bb-reg'); foldRegs(box, [g.dataset.n], !g.classList.contains('open')); return; }
                if (e.target.closest('[data-foldall]')) { foldRegs(box, gs.map(g => g.dataset.n), !gs.every(g => g.classList.contains('open'))); return; }
                const b = e.target.closest('[data-go]'); if (!b) return;
                const sp = SPEC.find(x => x.k === b.dataset.go);
                if (sp) { if (typeof window.switchMainView === 'function') window.switchMainView('CHARGE_REVIEW'); tab = sp.tab; showN = 100; picked.clear(); render(); return; }
                const l = blockLabels(), nm = [...l.keys()].find(x => l.get(x) === b.dataset.go && yName(x) === b.dataset.go) || [...l.keys()].find(x => l.get(x) === b.dataset.go);
                if (nm) mm().highlightBlock(nm); else toast(`'${b.dataset.go}' 블록경계가 없습니다.`);
            });
            // 다량 수용가 별표를 켰는데 부과량 레이어가 꺼져 있으면 함께 켬
            const bc = $('chkBillingBulk');
            if (bc) bc.addEventListener('change', () => { const x = $('chkLayer_billing'); if (bc.checked && x && !x.checked) x.click(); });
            // 부과량 레이어를 다시 켰는데 하위가 모두 꺼져 있으면 모두 켬
            const bl = $('chkLayer_billing');
            if (bl) bl.addEventListener('change', () => { if (bl.checked && [...box.querySelectorAll('[data-bk]')].every(x => hid.has(x.dataset.bk))) { hid.clear(); syncHid(); paintHid(); } });
        }
        const row = (k, n, c, t) => `<div class="bb-row ${grpCnt.get(k) ? '' : 'zero'}"><input type="checkbox" data-bk="${esc(k)}">${c ? `<i style="background:${c}"></i>` : ''}<button type="button" data-go="${esc(k)}" title="${esc(t)}">${esc(n)}</button><span>${num(grpCnt.get(k) || 0)}</span></div>`;
        const gs = blkGroups(grpCnt);
        box.innerHTML = `<div class="bb-head"><label><input type="checkbox" data-all="1"> 블록별 (${num(gs.reduce((t, g) => t + g.b.length, 0))})</label><button type="button" data-foldall="1">모두 펼치기</button><small>권역 = 접기·펴기, 블록 이름 = 이동</small></div>
            <div class="bb-list">${gs.map(g => `<div class="bb-reg" data-n="${esc(g.n)}"><div class="bb-rt"><input type="checkbox" data-reg="" title="${esc(g.n)} 블록 모두 켜고 끄기"><button type="button" class="bb-fold"><i class="fa-solid fa-chevron-right"></i>${esc(g.n)}</button><span class="bb-on"></span></div><div class="bb-in">${g.b.map(b => row(b, b, colorOf(b), `${b} 블록으로 이동`)).join('')}</div></div>`).join('')}</div>
            <div class="bb-spec">${SPEC.map(x => row(x.k, x.n, x.c, x.t + ' (누르면 1.부과량검토에서 목록 보기)')).join('')}</div>`;
        foldRegs(box, [], true);
        paintHid();
    }
    function paintHid() {
        const box = $('billingBlkBox'); if (!box) return;
        const st = (c, l) => { const on = l.filter(x => x.checked).length; c.checked = on === l.length; c.indeterminate = on > 0 && on < l.length; };
        const all = [...box.querySelectorAll('[data-bk]')];
        all.forEach(c => { c.checked = !hid.has(c.dataset.bk); });
        box.querySelectorAll('.bb-reg').forEach(g => {
            const l = [...g.querySelectorAll('[data-bk]')], on = l.filter(x => x.checked).length;
            st(g.querySelector('[data-reg]'), l);
            g.querySelector('.bb-on').textContent = on === l.length ? `${on}블록` : `${on} / ${l.length}블록`;
        });
        paintBulkCnt();
        st(box.querySelector('[data-all]'), all);
    }

    // ───────────────────────── 블록 이름 ─────────────────────────
    // 블록명은 유수율분석 창의 블록 이름으로 맞춤 ('한림직결1' → '한림1', '명동산단직결' → '명동산단(중블록)')
    //  유수율 표의 '대동5+6'은 두 블록을 더한 줄이라 수용가에는 대동5 · 대동6 을 따로 씀
    let _yb = null;
    function yBlocks() { return _yb || (_yb = (window.YIELD_BLOCKS_92 || []).map(b => (b === '대동5+6' ? '대동5' : b))); }
    const _yc = new Map();
    function yName(n) {
        if (!n) return '';
        let v = _yc.get(n);
        if (v !== undefined) return v;
        const k = normBlk(n), Y = yBlocks(), nt = (x) => (window.normalizeTopologySubBlockName ? window.normalizeTopologySubBlockName(x) : x);
        v = !k || /^블[록럭]외$|^비어있음$/.test(k) ? '' : [k, nt(k), nt(k.replace(/직결$/, '')), nt(k + '직결')].find(x => Y.includes(x)) || k;
        if (Y.length) _yc.set(n, v);
        return v;
    }
    let labels = null;       // 블록경계 이름 → 부과자료 블록명 (예: '동상동1블록' → '동상1', '단계4' → '구산4')
    const normBlk = (n) => String(n || '').replace(/\s+/g, '').replace(/_?수정$/, '').replace(/블[록럭]$/, '').replace(/^([가-힣]{2,})동(\d)/, '$1$2');
    // 블록경계를 고치면 목록을 다시 판정 (경계를 넓혀 밖에 있던 수용가를 한꺼번에 넣을 수 있게)
    document.addEventListener('gis-blocks-changed', () => {
        labels = null;
        if (!W || !B) return;
        if (recheck()) render();
        if (F) fixState();
    });
    function recheck() {
        let n = 0;
        W.rows.forEach(r => { if (r.fb || r.lat === null || r.lat === undefined) return; const a = r.st + r.blk + (r.rv ? 1 : 0); assign(r); if (a !== r.st + r.blk + (r.rv ? 1 : 0)) n++; });
        if (n) { W.dirty = true; W.fromDoc = false; W.re = (W.re || 0) + n; saveDraft(); }
        return n;
    }
    function blockLabels() {
        if (labels) return labels;
        const m = mm(), cnt = new Map(), Y = yBlocks();
        for (let i = 0; i < B.arr.length; i++) {
            const o = origOf(i), n = yName(o.blk);
            if (!n) continue;
            const b = m.findContainingBlock(o.lat, o.lng);
            if (!b) continue;
            let c = cnt.get(b); if (!c) { c = {}; cnt.set(b, c); }
            c[n] = (c[n] || 0) + 1;
        }
        labels = new Map();
        (m.gisData.blocks || []).forEach(b => {
            const n = yName(b.name);
            if (Y.includes(n)) { labels.set(b.name, n); return; }
            const top = Object.entries(cnt.get(b.name) || {}).sort((x, y) => y[1] - x[1])[0];
            labels.set(b.name, top ? top[0] : n);
        });
        return labels;
    }
    const inPoly = (cs, la, ln) => { let t = false; for (let k = 0, j = cs.length - 1; k < cs.length; j = k++) { const a = cs[k], c = cs[j]; if ((a[0] > la) !== (c[0] > la) && ln < (c[1] - a[1]) * (la - a[0]) / (c[0] - a[0]) + a[1]) t = !t; } return t; };
    // 그 자리의 블록명. 경계가 겹치면 유수율분석에 있는 블록을 먼저 씀
    function blockAt(lat, lng) {
        if (lat === null || lat === undefined) return null;
        const b = mm().findContainingBlock(lat, lng);
        if (!b) return null;
        const L = blockLabels(), Y = yBlocks(), n = L.get(b) || yName(b);
        if (Y.includes(n)) return n;
        for (const x of mm().gisData.blocks || []) { const k = L.get(x.name); if (x.name !== b && Y.includes(k) && x.coordinates && x.coordinates.length > 2 && inPoly(x.coordinates, lat, lng)) return k; }
        return n;
    }
    const D56 = ['대동5', '대동6'];
    const sameBlk = (a, b) => { const x = yName(a), y = yName(b); return x === y || (x === '대동5+6' && D56.includes(y)) || (y === '대동5+6' && D56.includes(x)); };
    const xlsBlk = (x) => yName(x);
    function assign(r) {
        r.rv = false;
        if (r.hall) { r.st = 'none'; if (!r.fb) r.blk = ''; return; }
        if (r.fb) { r.st = r.blk ? 'in' : 'out'; return; }
        const g = blockAt(r.lat, r.lng) || '', x = xlsBlk(r.xblk);
        r.gb = g;
        r.blk = W && W.bsrc === 'xls' ? x : g;
        r.st = r.blk ? 'in' : 'out';              // out = 경계 외, 블록명 빈칸 (레이어에는 들어감)
        r.rv = !!(g && x && !sameBlk(g, x));      // 엑셀 블록명 ≠ 경계 안 블록명 → 검토필요 (직접 확인하면 빠짐)
    }
    // 주소를 못 찾은 새 수용가는 김해시청에 조금씩 떨어뜨려 모아 둠 (해바라기 모양, 이웃 간격 약 8m)
    const HALL = [35.22857, 128.88932];
    function placeHall(rows) {
        const used = new Set(rows.filter(r => r.hall && r.lat).map(r => r.lat + ',' + r.lng));
        let k = 0;
        rows.forEach(r => {
            if (r.lat) return;
            for (;;) {
                const d = 5 * Math.sqrt(k + 0.5), a = k * 2.399963; k++;
                const la = r7(HALL[0] + d * Math.sin(a) / 110940), ln = r7(HALL[1] + d * Math.cos(a) / 91000);
                if (used.has(la + ',' + ln)) continue;
                used.add(la + ',' + ln); r.lat = la; r.lng = ln; break;
            }
            r.hall = true; r.q = '시청 임시'; r.src = ''; r.found = ''; r.moved = r.bi >= 0;
        });
    }

    // ───────────────────────── 문서 ↔ 작업 줄 ─────────────────────────
    function buildDoc(names) {
        const use = new Array(B.arr.length).fill(null), chg = {}, add = [];
        W.rows.forEach(r => {
            const f = (r.isNew ? F_NEW : 0) | (r.fb ? F_FB : 0) | (r.fixed ? F_FIX : 0) | (r.achg ? F_ADDR : 0) | (r.keep ? F_KEEP : 0) | (r.hall ? F_HALL : 0) | (r.rv ? F_RV : 0);
            const nm = names ? r.name : '';
            const x = r.xblk && !sameBlk(r.xblk, r.blk) ? r.xblk : '';
            if (r.bi >= 0) {
                const o = origOf(r.bi), c = {};
                use[r.bi] = r.use;
                if (names && r.name && r.name !== o.name) c.n = r.name;
                if (r.mno && r.mno !== o.mno) c.m = r.mno;
                if (r.blk !== o.blk) c.b = r.blk;
                if (r.addr && r.addr !== o.addr) c.a = r.addr;
                if (r.oaddr && r.oaddr !== o.oaddr) c.o = r.oaddr;
                if (r.cat && r.cat !== o.cat) c.c = r.cat;
                if (r.dia && r.dia !== o.dia) c.d = r.dia;
                if (x) c.x = x;
                if (r.moved) c.p = [r.lat, r.lng];
                if (r.q && r.q !== '기존') c.q = r.q;
                if (f) c.f = f;
                if (Object.keys(c).length) chg[r.bi] = c;
            } else add.push([r.no, nm, r.mno, r.blk, r.addr, r.oaddr, r.cat, r.dia, r.use, r.lat, r.lng, r.q, x, f, r.src || '', r.found || '']);
        });
        return { v: 2, ym: W.ym, from: W.from || '', file: W.file, days: W.days, bsrc: W.bsrc || 'gis', cb: W.cb || 'xls', cs: W.cs || [], chUp: !!W.chUp, baseTs: W.baseTs || 0, use, chg, add, gone: W.gone.map(g => g.no), n: { ...counts(), grp: null } };
    }
    function rowsFromDoc(d) {
        const rows = [];
        const flags = (r, f) => { r.isNew = !!(f & F_NEW); r.fb = !!(f & F_FB); r.fixed = !!(f & F_FIX); r.achg = !!(f & F_ADDR); r.keep = !!(f & F_KEEP); r.rv = !!(f & F_RV); r.hall = !!(f & F_HALL); if (r.hall) r.st = 'none'; return r; };
        for (let i = 0; i < B.arr.length; i++) {
            const u = d.use[i];
            if (u === null || u === undefined) continue;
            const o = origOf(i), c = d.chg[i] || {};
            const p = c.p || [B.arr[i].lat, B.arr[i].lng];
            const blk = c.b !== undefined ? c.b : o.blk;
            rows.push(flags({ no: String(o.cno), bi: i, name: c.n || o.name, mno: c.m || o.mno, addr: c.a || o.addr, oaddr: c.o || o.oaddr, cat: c.c || o.cat, dia: c.d || o.dia, use: u, xblk: c.x || blk, blk, lat: p[0], lng: p[1], st: blk ? 'in' : 'out', q: c.q || '기존', src: '', moved: !!c.p }, c.f || 0));
        }
        d.add.forEach(a => rows.push(flags({ no: a[0], bi: -1, name: a[1], mno: a[2], blk: a[3], addr: a[4], oaddr: a[5], cat: a[6], dia: a[7], use: a[8], lat: a[9], lng: a[10], q: a[11], xblk: a[12] || a[3], st: a[3] ? 'in' : 'out', src: a[14], found: a[15] }, a[13] || 0)));
        return rows;
    }
    function goneRow(no, it) {
        if (!it) { const i = B.byNo.get(no); it = i === undefined ? null : origOf(i); }
        return { no, name: it ? it.name : '', addr: it ? it.addr : '', oaddr: it ? it.oaddr : '', blk: it ? it.blk : '', use: it ? it.use : 0, lat: it ? it.lat : null, lng: it ? it.lng : null, q: '삭제', st: 'gone' };
    }
    function workFromDoc(d, dirty) {
        return { ym: d.ym, from: d.from || '', file: d.file, days: d.days, bsrc: d.bsrc || 'gis', cb: d.cb || 'xls', cs: d.cs || [], chUp: !!d.chUp, baseTs: dirty ? d.baseTs || 0 : (meta ? meta.ts : 0), rows: rowsFromDoc(d), gone: (d.gone || []).map(no => goneRow(no)), dirty: !!dirty, fromDoc: !dirty };
    }
    // 비교(또는 고치기 시작)한 뒤 레이어가 바뀌었나
    const stale = () => !!W && (W.baseTs || 0) !== (meta ? meta.ts : 0);
    // 다른 사람이 같은 달 레이어를 고쳐 올렸으면: 그 내용 위에 내가 고친 것(fixes)만 다시 얹음
    function rebase() {
        const ch = W.chUp;
        W = workFromDoc(doc, false); W.chUp = W.chUp || ch;
        let n = 0;
        W.rows.forEach(r => { const f = fixes[r.no]; if (!f) return; n++; if (f.fb !== undefined) { r.fb = !!f.fb; r.blk = f.fb; } if (f.lat) { r.lat = f.lat; r.lng = f.lng; r.q = '직접 수정'; r.fixed = true; r.hall = false; r.moved = r.bi >= 0; } assign(r); });
        if (n) { W.dirty = true; W.fromDoc = false; saveDraft(); } else kput('draft', null);
        return n;
    }
    let saveT = 0;
    function saveDraft() {
        clearTimeout(saveT);
        saveT = setTimeout(() => { if (W && W.dirty && !window.__deviceWiping) kput('draft', buildDoc(true)); }, 800);
    }

    // ───────────────────────── 목록(탭) ─────────────────────────
    const TABS = [
        { k: 'rv', n: '검토필요', c: '#F97316', f: r => r.rv, help: '엑셀 블록명과 실제 경계 안 블록명이 다른 수용가. 우선 경계 안 블록명(유수율분석 기준)을 넣어 두었습니다. 확인하고 맞는 이름을 고르세요.' },
        { k: 'out', n: '경계 외', c: '#DC2626', f: r => r.st === 'out', help: '블록경계와 겹치지 않아 블록명을 비워 둔 수용가. 골라서 블록명을 직접 넣으세요.' },
        { k: 'none', n: '주소 못 찾음', c: '#DB2777', f: r => r.st === 'none', help: '주소로 위치를 찾지 못해 김해시청에 모아 둔 새 수용가. 누르면 주소를 고치거나 지도에서 위치를 찍을 수 있습니다.' },
        { k: 'near', n: '인근좌표', c: '#CA8A04', f: r => r.q === '인근좌표', help: '정확한 주소가 없어 가까운 주소에 놓은 수용가' },
        { k: 'fb', n: '직접 넣은 블록', c: '#059669', f: r => r.fb, help: '블록명을 직접 넣거나 확인한 수용가 (다음 달에도 그대로 이어짐)' },
        { k: 'addr', n: '주소 바뀜', c: '#7C3AED', f: r => r.achg && !r.isNew && r.st !== 'none', help: '번호는 같지만 주소가 앞 자료와 다른 수용가' },
        { k: 'new', n: '추가', c: '#2563EB', f: r => r.isNew, help: '앞 자료에 없던 새 수용가' },
        { k: 'gone', n: '삭제', c: '#64748B', f: null, help: '최신 엑셀에 없어 지우는 수용가' }
    ];
    // 'b:구산4' = 블록별 목록 (검토필요·시청은 빼고 그 블록명이 들어간 것)
    const rowGrp = (r) => (r.hall ? G_HALL : r.rv ? G_RV : r.blk ? yName(r.blk) : G_OUT);
    const tabOf = (k) => TABS.find(x => x.k === k) || (/^b:/.test(k) ? { k, n: k.slice(2), c: '#0891B2', f: r => rowGrp(r) === k.slice(2), help: `${k.slice(2)} 블록 수용가` } : null);
    const tabRows = (k) => { const t = tabOf(k); return !W || !t ? [] : k === 'gone' ? W.gone : W.rows.filter(t.f); };
    function counts() {
        const c = { total: W.rows.length, in: 0, keep: 0 };
        TABS.forEach(t => { c[t.k] = 0; }); c.grp = new Map();
        W.rows.forEach(r => { c.in++; if (!r.isNew) c.keep++; const g = rowGrp(r); c.grp.set(g, (c.grp.get(g) || 0) + 1); TABS.forEach(t => { if (t.f && t.f(r)) c[t.k]++; }); });
        c.gone = W.gone.length;
        return c;
    }

    // ───────────────────────── 엑셀 읽기 (따로 도는 작업자에서, 화면이 멈추지 않게) ─────────────────────────
    // 작업자와 본 화면이 같이 쓰는 함수라 바깥 변수를 쓰지 않음
    function makeReader(X) {
        let wb = null;
        const cache = {};
        const cl = (v) => String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim();
        const rowsOf = (n) => cache[n] || (cache[n] = X.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }));
        const hd = {};          // 시트별로 직접 고른 제목 줄
        const known = (rows) => { for (let i = 0; i < Math.min(15, rows.length); i++) if ((rows[i] || []).some(c => /수용가\s*번호|고객\s*번호/.test(cl(c)))) return i; return -1; };
        // 제목 줄: 직접 고른 줄 → '수용가번호'가 있는 줄 → 글자 칸이 가장 많은 줄 (파일마다 제목이 달라도 칸을 골라 쓸 수 있게)
        const headAt = (rows, n) => {
            if (hd[n] !== undefined) return hd[n];
            const k = known(rows);
            if (k >= 0) return k;
            let best = -1, bn = 2;
            for (let i = 0; i < Math.min(15, rows.length); i++) { const t = (rows[i] || []).filter(c => { const v = cl(c); return v && !/^[\d.,\-\s]+$/.test(v); }).length; if (t > bn) { bn = t; best = i; } }
            return best;
        };
        const TEL = /^\(?0\d{1,2}\)?[-. ]?\d{3,4}[-. ]?\d{4}$/;
        const info = (n, row) => {
            const rows = rowsOf(n);
            if (row > 0) hd[n] = row - 1;
            const h = headAt(rows, n);
            if (h < 0) return { sheet: n, cols: [], count: 0 };
            const cols = [];
            const wide = Math.max((rows[h] || []).length, (rows[h + 1] || []).length);
            for (let i = 0; i < wide; i++) {
                const t = cl((rows[h] || [])[i]);
                if (/전화|휴대|핸드폰|연락처|주민|^ⓖ/.test(t)) continue;      // 전화번호 칸은 아예 넘기지 않음
                const s = [];
                for (let k = h + 1; k < Math.min(rows.length, h + 60) && s.length < 2; k++) { const v = cl(rows[k][i]); if (v && !s.includes(v)) s.push(v.slice(0, 22)); }
                if (!t && !s.length) continue;
                if (s.some(v => TEL.test(v))) continue;         // 제목이 없어도 전화번호처럼 보이면 넘기지 않음
                cols.push({ i, h: t || '(제목 없음)', s });
            }
            return { sheet: n, cols, count: rows.length - h - 1, head: h + 1 };
        };
        return {
            open(buf, isCsv) {
                if (isCsv) {
                    let t;
                    try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { t = new TextDecoder('euc-kr').decode(buf); }
                    wb = X.read(t.replace(/^﻿/, ''), { type: 'string', raw: true });
                } else wb = X.read(new Uint8Array(buf), { type: 'array', cellFormula: false, cellHTML: false, cellText: false });
                const names = wb.SheetNames.slice().sort((a, b) => (/^sheet1$/i.test(b) ? 1 : 0) - (/^sheet1$/i.test(a) ? 1 : 0));
                let best = null;
                for (const n of names) if (known(rowsOf(n)) >= 0) { best = info(n); break; }
                if (!best) for (const n of names) { const f = info(n); if (f.cols.length && (!best || f.count > best.count)) best = f; }
                return { sheets: wb.SheetNames, ...(best || { sheet: names[0], cols: [], count: 0 }) };
            },
            info,
            extract(n, map) {
                const rows = rowsOf(n), h = headAt(rows, n), out = [];
                const g = (r, k) => (map[k] === undefined || map[k] === null || map[k] < 0 ? '' : r[map[k]]);
                for (let i = h + 1; i < rows.length; i++) {
                    const r = rows[i];
                    let no = cl(g(r, 'no')).replace(/\D/g, '');
                    if (!no) continue;
                    if (no.length < 12) no = no.padStart(12, '0');
                    const u = g(r, 'use'), d = g(r, 'dia');
                    out.push([no, cl(g(r, 'name')), cl(g(r, 'mno')), cl(g(r, 'addr')), cl(g(r, 'oaddr')), cl(g(r, 'cat')), parseInt(String(d).replace(/[^\d]/g, ''), 10) || 0, typeof u === 'number' ? u : (parseFloat(String(u).replace(/[^\d.\-]/g, '')) || 0), cl(g(r, 'blk')), ...(map.la >= 0 ? [r[map.la], r[map.ln]] : [])]);
                }
                return out;
            },
            // 유수율 부과량: 블록 칸 글자별 사용량 합 (수용가번호가 없는 줄도 더함 = 예전 올리기와 같음)
            sums(n, map) {
                const rows = rowsOf(n), h = headAt(rows, n), o = new Map();
                for (let i = h + 1; i < rows.length; i++) {
                    const r = rows[i];
                    if (!r || !r.some(c => c !== '' && c !== null && c !== undefined)) continue;
                    const b = map.blk >= 0 ? String(r[map.blk] || '').trim() : '', u = r[map.use];
                    const x = typeof u === 'number' ? u : parseFloat(String(u || 0).replace(/,/g, ''));
                    const e = o.get(b) || [b, 0, 0];
                    e[1] += isFinite(x) ? x : 0; e[2]++;
                    o.set(b, e);
                }
                return [...o.values()];
            },
            // 수용가별 월 사용량 묶음 (js/consumerCharge.js). use = [[사용 달, 칸]…]. 이름·주소는 담지 않음
            people(n, map, use) {
                const rows = rowsOf(n), h = headAt(rows, n), p = { v: 1, months: use.map(x => x[0]), no: [], bl: [], b: [], cl: [], c: [], d: [], u: {} };
                const bi = new Map(), ci = new Map(), at = new Map(), put = (l, m, v) => { let i = m.get(v); if (i === undefined) { i = l.length; l.push(v); m.set(v, i); } return i; };
                const g = (r, k) => (map[k] >= 0 ? cl(r[map[k]]) : ''), f = (v) => { const x = typeof v === 'number' ? v : parseFloat(String(v || 0).replace(/,/g, '')); return isFinite(x) ? Math.round(x * 100) / 100 : 0; };
                const us = use.map(x => (p.u[x[0]] = []));
                for (let i = h + 1; i < rows.length; i++) {
                    const r = rows[i];
                    let no = cl(r && r[map.no]).replace(/\D/g, '');
                    if (!no) continue;
                    if (no.length < 12) no = no.padStart(12, '0');
                    const k = at.get(no);
                    if (k !== undefined) { use.forEach((x, j) => { us[j][k] = Math.round((us[j][k] + f(r[x[1]])) * 100) / 100; }); continue; }      // 같은 번호가 두 번이면 더함
                    at.set(no, p.no.length); p.no.push(no);
                    p.b.push(put(p.bl, bi, g(r, 'blk'))); p.c.push(put(p.cl, ci, g(r, 'cat'))); p.d.push(parseInt(g(r, 'dia').replace(/[^\d]/g, ''), 10) || 0);
                    use.forEach((x, j) => us[j].push(f(r[x[1]])));
                }
                return p;
            }
        };
    }
    let reader = null;
    function startReader() {
        if (reader && reader.end) reader.end();
        try {
            const src = `importScripts(${JSON.stringify(XLSX_URL)});const R=(${makeReader.toString()})(XLSX);onmessage=(e)=>{const{id,fn,a}=e.data;try{postMessage({id,ok:R[fn](...a)});}catch(x){postMessage({id,err:String(x&&x.message||x)});}};`;
            const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
            let n = 0; const wait = new Map();
            w.onmessage = (e) => { const p = wait.get(e.data.id); wait.delete(e.data.id); if (p) (e.data.err ? p[1](new Error(e.data.err)) : p[0](e.data.ok)); };
            w.onerror = (e) => { wait.forEach(p => p[1](new Error(e.message || '엑셀 작업자 오류'))); wait.clear(); };
            reader = { call: (fn, ...a) => new Promise((res, rej) => { const id = ++n; wait.set(id, [res, rej]); w.postMessage({ id, fn, a }); }), end: () => w.terminate() };
        } catch (e) { reader = directReader(); }
        return reader;
    }
    function directReader() { const R = makeReader(window.XLSX); return { call: async (fn, ...a) => { await tick(); return R[fn](...a); }, end: () => {} }; }

    // ── SHP (2026-12-15 사용자 요청: 직접 최신 작업한 부과량 SHP 로 레이어를 통째로 바꿈) ──
    const isGeo = (f) => /\.(shp|dbf|shx|prj|cpg|qmd|sbn|sbx|zip)$/i.test((f && f.name) || '');
    /** SHP → 엑셀과 같은 읽기 도구. 위도·경도는 맨 뒤 숨은 두 칸('ⓖ')으로 붙임 */
    async function shpReader(files) {
        const ts = window.NetManage && window.NetManage.shpTables ? await window.NetManage.shpTables(files) : [];
        if (!ts.length) throw new Error('.shp 파일이 없습니다. .shp·.dbf·.prj 를 함께 고르거나 zip 으로 묶어 올려 주세요.');
        const t = ts.find(x => x.headers.some(h => /수용가\s*번호|고객\s*번호/.test(h))) || ts.sort((a, b) => b.rows.length - a.rows.length)[0];
        if (t.info.noDbf) throw new Error('.dbf 파일이 없습니다. .shp·.dbf·.prj 를 함께 골라 주세요.');
        if (!t.info.cnt.pt) throw new Error('점 SHP 가 아닙니다. 수용가 점 레이어를 올려 주세요.');
        const g = t.headers.length - 1;
        let inn = 0, has = 0;
        const rows = t.rows.map(r => {
            const m = /^POINT \(([-\d.]+) ([-\d.]+)\)/.exec(r[g] || ''), o = r.slice(0, g);
            let la = '', ln = '';
            if (m) {
                if (t.info.raw) { const q = window.NetManage.tmToWgs(+m[1], +m[2], 129); la = q[0]; ln = q[1]; } else { la = +m[2]; ln = +m[1]; }   // .prj 가 없으면 원본과 같은 5187 로 봄
                has++;
                if (la > 34.9 && la < 35.7 && ln > 128.4 && ln < 129.3) inn++; else la = ln = '';
            }
            o.push(la, ln); return o;
        });
        if (inn < has * 0.5) throw new Error(`좌표가 김해 근처가 아닙니다. 좌표계(.prj)를 확인해 주세요. (읽은 좌표계: ${t.info.crs})`);
        const all = [[...t.headers.slice(0, g), 'ⓖ위도', 'ⓖ경도'], ...rows];
        const R = makeReader({ read: () => ({ SheetNames: [t.name], Sheets: { [t.name]: all } }), utils: { sheet_to_json: (x) => x } });
        const got = { ...R.open(new ArrayBuffer(0)), geo: { la: g, ln: g + 1, n: inn, out: has - inn, none: t.rows.length - has, crs: t.info.crs } };
        return { got, reader: { call: async (fn, ...a) => { await tick(); return R[fn](...a); }, end: () => {} } };
    }

    const colLet = (i) => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + i % 26);
    const FIELDS = [
        { k: 'no', n: '수용가번호', req: true }, { k: 'addr', n: '도로명주소' }, { k: 'oaddr', n: '지번주소' }, { k: 'use', n: '사용량(부과량)', req: true },
        { k: 'blk', n: '블록명' }, { k: 'name', n: '수용가명' }, { k: 'mno', n: '계량기번호' }, { k: 'cat', n: '업종' }, { k: 'dia', n: '구경' }
    ];
    // 지난번에 고른 칸 이름을 기억해 두었다가 같은 이름이 있으면 그대로 고름 (사용량 칸은 달마다 이름이 바뀌어 날짜를 뺀 이름으로 맞춤)
    const LS_COLS = 'charge_review_cols_v1', colKey = (h) => S(h).replace(/(20)?\d\d\s*[.\-년/]\s*\d{1,2}\s*[.월]?/, '#').replace(/\s/g, '');
    function pickCols(cols) {
        const g = guessCols(cols);
        let sv = {}; try { sv = JSON.parse(localStorage.getItem(LS_COLS) || '{}') || {}; } catch (e) {}
        Object.keys(sv).forEach(k => { const c = cols.filter(x => colKey(x.h) === sv[k]); if (c.length === 1) g[k] = c[0].i; });
        return g;
    }
    function keepCols(cols, map) {
        const sv = {}, g = guessCols(cols);
        FIELDS.forEach(f => { const c = cols.find(x => x.i === map[f.k]); if (c && g[f.k] !== map[f.k]) sv[f.k] = colKey(c.h); });
        try { localStorage.setItem(LS_COLS, JSON.stringify(sv)); } catch (e) {}
    }
    const RE_YM = /(20\d\d)\s*[.\-년/]\s*(\d{1,2})/;
    const RE_YS = /^(\d\d)\.(0[1-9]|1[0-2])$/;
    // 제목이 '2026.12.' 처럼 달만 적힌 칸: 같은 달이 세 칸이면 앞에서부터 검침량·사용량·요금 (한 달치 파일도, 여러 달치 파일도 이 차례)
    const ymNo = (h) => { const m = RE_YM.exec(h || ''); return m ? +m[1] * 12 + +m[2] : 0; };
    function monthKinds(cols) {
        const by = new Map(), o = new Map();
        cols.forEach(x => { const y = ymNo(x.h); if (y) by.set(y, [...(by.get(y) || []), x]); });
        by.forEach(l => { if (l.length === 3) l.forEach((x, i) => { if (!/검침|지침|사용량|부과량|금액|요금/.test(x.h)) o.set(x.i, ['검침량', '사용량', '요금'][i]); }); });
        return o;
    }
    // 여러 달이 든 파일이면 가장 최근 달(값이 있는 달)의 사용량 (2026-12-23 사용자 요청)
    function latestUse(cols) {
        const kind = monthKinds(cols), ms = cols.filter(x => ymNo(x.h) && !/검침|지침|금액|요금/.test(x.h)), has = ms.filter(x => x.s && x.s.length), l = has.length ? has : ms;
        if (!l.length) return -1;
        const y = Math.max(...l.map(x => ymNo(x.h))), c = ms.filter(x => ymNo(x.h) === y);
        return (c.find(x => /사용량|부과량/.test(x.h)) || c.find(x => kind.get(x.i) === '사용량') || c[0]).i;
    }
    /** 파일에 든 달마다 사용량 칸 [[사용 달 'YYYY-MM', 칸]…]. 고른 달(ym = 파일 달)은 고른 칸, 다른 달은 사용량 칸이 분명할 때만 */
    function useCols(cols, useI, ym) {
        const kind = monthKinds(cols), by = new Map(), prev = (y) => { const n = y - 2; return `${Math.floor(n / 12)}-${String(n % 12 + 1).padStart(2, '0')}`; };
        cols.forEach(x => { const y = ymNo(x.h); if (y && x.i !== useI && x.s && x.s.length) by.set(y, [...(by.get(y) || []), x]); });
        const me = cols.find(x => x.i === useI), out = new Map(), sel = +ym.slice(0, 4) * 12 + +ym.slice(5);
        by.forEach((l, y) => {
            if (me && ymNo(me.h) === y) return;
            const c = l.find(x => /사용량|부과량/.test(x.h) && !/금액|요금/.test(x.h)) || l.find(x => kind.get(x.i) === '사용량') || (l.length === 1 && !/검침|지침|금액|요금/.test(l[0].h) ? l[0] : null);
            if (c) out.set(prev(y), c.i);
        });
        out.set(prev(sel), useI);
        return [...out].sort((a, b) => (a[0] < b[0] ? -1 : 1));
    }
    const peopleTxt = (u) => (u.length ? `수용가별 사용량도 함께 저장합니다 (${u.length > 1 ? `${ymLabel(u[0][0])}~${ymLabel(u[u.length - 1][0])}` : ymLabel(u[0][0])} 사용분, 이름·주소는 빼고). 대시보드의 급증·0톤 목록에 씁니다.` : '');
    function guessCols(cols) {
        const f = (re, not) => { const c = cols.find(x => re.test(x.h) && !(not && not.test(x.h))); return c ? c.i : -1; };
        const g = {
            no: f(/수용가\s*번호|고객\s*번호/), addr: f(/도로명|신\s*주소/), oaddr: f(/구\s*주소|지번/), use: latestUse(cols),
            blk: f(/소\s*블[럭록]/, /변경/), name: f(/수용가\s*명|성명|고객명/), mno: f(/계량기\s*번호/), cat: f(/업종/), dia: f(/구경/)
        };
        if (g.addr < 0) g.addr = f(/주소/, /구\s*주소|지번/);
        if (g.use < 0) g.use = f(/사용량|부과량/);
        if (g.blk < 0) g.blk = f(/소\s*블[럭록]/);
        if (g.use < 0) { const c = cols.filter(x => RE_YS.test(x.h)); if (c.length) g.use = c[c.length - 1].i; }      // SHP 의 '26.12' 칸
        return g;
    }
    function ymFrom(cols, useI, fname) {
        const c = cols.find(x => x.i === useI) || {}, m = RE_YM.exec(c.h || '') || cols.map(x => RE_YM.exec(x.h)).find(Boolean);
        if (m) return `${m[1]}-${String(+m[2]).padStart(2, '0')}`;
        const y = RE_YS.exec(c.h || ''); if (y) return `20${y[1]}-${y[2]}`;
        const k = /\((\d{2})(\d{2})\)/.exec(fname || '');
        return k && +k[2] >= 1 && +k[2] <= 12 ? `20${k[1]}-${k[2]}` : '';
    }
    // 일평균 일수 = 유수율 기초자료(부과량)와 같은 검침 기간: (M-2)월 16일 ~ (M-1)월 15일
    function daysOf(ym) {
        const m = /^(\d{4})-(\d{2})$/.exec(ym || '');
        if (!m) return 30;
        return Math.round((Date.UTC(+m[1], +m[2] - 2, 15) - Date.UTC(+m[1], +m[2] - 3, 16)) / 86400000) + 1;
    }

    // ───────────────────────── 공공데이터 (도로명주소 안내시스템 match_build · match_jibun) ─────────────────────────
    async function readLines(file, region, onLine, onPct) {
        let head = new Uint8Array(await file.slice(0, 200000).arrayBuffer()), enc = 'utf-8';
        try { new TextDecoder('utf-8', { fatal: true }).decode(head, { stream: true }); } catch (e) { enc = 'euc-kr'; }
        const td = new TextDecoder(enc), rd = file.stream().getReader();
        let rest = '', got = 0, last = 0;
        for (;;) {
            const { value, done } = await rd.read();
            const txt = rest + (done ? td.decode() : td.decode(value, { stream: true }));
            const ls = txt.split('\n');
            rest = done ? '' : ls.pop();
            for (const l of ls) if (l.includes(region)) onLine(l.replace(/\r$/, ''));
            if (done) break;
            got += value.length;
            if (performance.now() - last > 120) { last = performance.now(); onPct(got / file.size); await tick(); }
        }
    }
    const splitLine = (l) => (l.includes('|') ? l.split('|') : l.includes('\t') ? l.split('\t') : l.split(',')).map(x => x.replace(/^"|"$/g, '').trim());
    async function loadPublic(kind, file, region, say) {
        const P = pub || { road: new Map(), jib: new Map(), ids: new Map() };
        const conv = window.NetManage && window.NetManage.tmToWgs;
        if (!conv) throw new Error('좌표 변환 함수를 찾지 못했습니다.');
        let n = 0;
        if (kind === 'build') {
            P.road = new Map(); P.ids = new Map();
            await readLines(file, region, (l) => {
                const p = splitLine(l);
                if (p.length < 27) return;
                const x = parseFloat(p[25]), y = parseFloat(p[26]);
                if (!(x > 0) || !(y > 0)) return;
                const g = conv(x, y, 127.5, { lon0: 127.5, lat0: 38, k0: 0.9996, fe: 1000000, fn: 2000000 });
                const la = r7(g[0]), ln = r7(g[1]);
                P.road.set(`${p[5].replace(/\s+/g, '')}${p[6] === '1' ? '지하' : ''}|${+p[7]}-${+p[8] || 0}`, [la, ln]);
                P.ids.set(p[10], [la, ln]);
                n++;
            }, (x) => say(`match_build 읽는 중… ${Math.round(x * 100)}%`));
            P.buildFile = file.name;
        } else {
            if (!P.ids.size) throw new Error('match_build.txt 를 먼저 올려 주세요. (지번 자료에는 좌표가 없어 건물 자료와 이어 씁니다)');
            P.jib = new Map();
            await readLines(file, region, (l) => {
                const p = splitLine(l), c = P.ids.get(p[18]);
                if (p.length < 19 || !c) return;
                const ri = p[4], dong = p[3];
                putJib(P.jib, { k: `${ri || dong}|${p[5] === '1' ? '산' : ''}${+p[6]}-${+p[7] || 0}`, em: ri ? dong : '' }, c[0], c[1]);
                n++;
            }, (x) => say(`match_jibun 읽는 중… ${Math.round(x * 100)}%`));
            P.jibFile = file.name;
        }
        if (!n) throw new Error(`'${region}' 자료를 한 줄도 찾지 못했습니다. 파일 형식(match_${kind}.txt)과 대상 지역을 확인해 주세요.`);
        P.at = new Date().toISOString(); P.region = region;
        pub = P;
        await kput('pub', P);
        return n;
    }

    // ───────────────────────── 위치 찾기 ─────────────────────────
    const kCache = new Map();
    function kakaoFind(text) {
        if (!kCache.has(text)) kCache.set(text, mm().queryKakaoAddressSearch(text));
        return kCache.get(text);
    }
    async function kakaoReady() {
        for (let i = 0; i < 25; i++) {
            if (mm()._kakaoReady()) return true;
            if (i === 0 && mm().initKakaoSdk) mm().initKakaoSdk();
            await new Promise(r => setTimeout(r, 200));
        }
        return false;
    }
    async function geocode(r, idx, opt) {
        const k = keysOf(r.addr, r.oaddr);
        const set = (p, qq, src, found) => { r.lat = r7(p[0]); r.lng = r7(p[1]); r.q = qq; r.src = src; r.found = found || ''; };
        r.typo = (k.r && k.r.typo) || (k.j && k.j.typo) || '';
        if (idx) {
            if (k.r && idx.road.has(k.r.k)) return set(idx.road.get(k.r.k), '정좌표', '같은 주소 수용가(도로명)');
            if (k.j) { const p = getJib(idx.jib, k.j); if (p) return set(p, '정좌표', '같은 주소 수용가(지번)'); }
        }
        if (pub) {
            if (k.r && pub.road.has(k.r.k)) return set(pub.road.get(k.r.k), '정좌표', '공공데이터(도로명)');
            if (k.j) { const p = getJib(pub.jib, k.j); if (p) return set(p, '정좌표', '공공데이터(지번)'); }
        }
        if (opt.kakao) {
            const rg = opt.region;
            const ok = (x) => (x.road + x.parcel).includes(rg);
            const R = k.r ? (await kakaoFind(`${rg} ${k.r.q}`)).filter(ok) : [];
            if (k.r) { const h = R.find(x => { const a = roadOf(x.road); return a && a.k === k.r.k; }); if (h) return set([h.lat, h.lng], '정좌표', '카카오(도로명)', h.road); }
            const J = k.j ? (await kakaoFind(`${rg} ${k.j.q}`)).filter(ok) : [];
            const emOk = (a) => !k.j.em || !a.em || a.em === k.j.em;
            if (k.j) {
                const hs = J.filter(x => { const a = jibOf(x.parcel); return a && a.k === k.j.k && emOk(a); });
                if (hs.length) return set([hs[0].lat, hs[0].lng], hs.length > 1 && !k.j.em && jibOf(hs[0].parcel).em !== jibOf(hs[1].parcel).em ? '인근좌표' : '정좌표', '카카오(지번)', hs[0].parcel);
            }
            // 인근좌표: 같은 도로·같은 동/리의 비슷한 번호 → 부번을 뺀 주소
            const nr = k.r && R.find(x => { const a = roadOf(x.road); return a && a.nm === k.r.nm; });
            if (nr) return set([nr.lat, nr.lng], '인근좌표', '카카오(도로명)', nr.road);
            const nj = k.j && J.find(x => { const a = jibOf(x.parcel); return a && a.nm === k.j.nm && emOk(a); });
            if (nj) return set([nj.lat, nj.lng], '인근좌표', '카카오(지번)', nj.parcel);
            if (k.r && k.r.bu) { const h = (await kakaoFind(`${rg} ${k.r.nm} ${k.r.bon}`)).filter(ok).find(x => { const a = roadOf(x.road); return a && a.nm === k.r.nm; }); if (h) return set([h.lat, h.lng], '인근좌표', '카카오(도로명)', h.road); }
            if (k.j && k.j.bu) { const h = (await kakaoFind(`${rg} ${k.j.q.replace(/-\d+$/, '')}`)).filter(ok).find(x => { const a = jibOf(x.parcel); return a && a.nm === k.j.nm && emOk(a); }); if (h) return set([h.lat, h.lng], '인근좌표', '카카오(지번)', h.parcel); }
        }
        r.lat = null; r.lng = null; r.q = '불분명'; r.src = ''; r.found = '';
    }
    async function pool(list, n, fn, onStep) {
        let i = 0, done = 0;
        await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
            while (i < list.length && !cancelRun) { const x = list[i++]; await fn(x); done++; onStep(done); }
        }));
    }

    function setBusy(text, pct) {
        busy = text ? { text, pct: pct === undefined ? null : pct } : null;
        const el = $('crBusy');
        if (!el) return;
        el.style.display = busy ? 'block' : 'none';
        if (busy) { el.querySelector('span').textContent = text; el.querySelector('i').style.width = (busy.pct === null ? 100 : Math.round(busy.pct * 100)) + '%'; el.classList.toggle('ind', busy.pct === null); }
    }

    /** 엑셀 ↔ 지금 레이어 비교 → 새 작업 W */
    async function run(o) {
        cancelRun = false;
        const t0 = performance.now();
        setBusy('파일 읽는 중…');
        const recs = await reader.call('extract', o.sheet, o.map), cs = await reader.call('sums', o.sheet, o.map);
        const pp = o.cols ? await reader.call('people', o.sheet, o.map, useCols(o.cols, o.map.use, o.ym)) : null;
        await kput('people', pp ? { ym: o.ym, file: o.file, p: { ...pp, file: o.file } } : null);        // 유수율 부과량을 올릴 때 함께 올림
        if (!recs.length) throw new Error('수용가번호가 있는 줄을 찾지 못했습니다. 칸 맞춤을 확인해 주세요.');
        setBusy('기존 레이어와 비교하는 중…');
        await tick();
        ensureBase(); blockLabels();
        const cur = new Map();
        mm().gisData.billingConsumers.forEach(it => { if (!it._deleted) cur.set(String(it.cno), it); });
        const rows = [], pend = [], seen = new Map();
        let dup = 0;
        const withPre = (a) => (a && !/경상남도|경남|김해시/.test(a) ? PRE + a : a);
        for (const e of recs) {
            const no = e[0];
            if (seen.has(no)) { dup++; seen.get(no).use += e[7]; continue; }        // 같은 번호가 두 번이면 사용량을 더함
            const c = cur.get(no), bi = B.byNo.has(no) ? B.byNo.get(no) : -1;
            const prev = c ? { addr: c.addr, oaddr: c.oaddr, lat: c.lat, lng: c.lng, name: c.name, mno: c.mno, cat: c.cat, dia: c.dia, f: c._f || 0, blk: c.blk, q: c._q }
                : bi >= 0 ? { ...origOf(bi), f: 0 } : null;
            const r = { no, bi, name: e[1] || (prev && prev.name) || '', mno: e[2] || (prev && prev.mno) || '', addr: e[3], oaddr: e[4], cat: e[5] || (prev && prev.cat) || '', dia: e[6] || (prev && prev.dia) || 0, use: e[7], xblk: e[8], lat: null, lng: null, q: '', src: '', found: '', isNew: !c };
            let same = false;
            if (prev) {
                const a = keysOf(e[3], e[4]), b = keysOf(prev.addr, prev.oaddr);
                const rs = !!(a.r && b.r && a.r.k === b.r.k), js = !!(a.j && b.j && a.j.k === b.j.k && (!a.j.em || !b.j.em || a.j.em === b.j.em));
                same = rs || js || (!!S(prev.addr) && S(prev.addr).replace(PRE, '') === S(e[3]).replace(PRE, ''));
                r.achg = !same && !!(a.r || a.j);
                if (rs || !e[3]) r.addr = prev.addr; else r.addr = withPre(e[3]);
                if (js || !e[4]) r.oaddr = prev.oaddr;
            } else r.addr = withPre(e[3]);
            if (o.geo) {         // SHP: 위치·블록명을 파일 그대로. 앞 자료에서 직접 고친 것은 이어받지 않음(통째로 대체)
                const q0 = bi >= 0 ? origOf(bi) : null;
                if (e[9]) {
                    r.lat = r7(e[9]); r.lng = r7(e[10]);
                    if (q0 && Math.abs(q0.lat - r.lat) < 3e-6 && Math.abs(q0.lng - r.lng) < 3e-6) { r.lat = q0.lat; r.lng = q0.lng; r.q = '기존'; } else { r.q = 'SHP 위치'; r.moved = bi >= 0; }
                } else { pend.push(r); if (prev) { r.moved = bi >= 0; r._p = prev; } }
                seen.set(no, r); rows.push(r); continue;
            }
            const fx = fixes[no];
            const wasHall = !!(prev && (prev.f & F_HALL));        // 시청에 모아 둔 것은 다시 찾아봄
            if (prev && (prev.f & F_FB)) { r.fb = true; r.blk = prev.blk; }           // 직접 넣은 블록명은 다음 달에도 이어짐
            if (fx && fx.fb !== undefined) { r.fb = !!fx.fb; r.blk = fx.fb; }
            if (fx && fx.lat) { r.lat = fx.lat; r.lng = fx.lng; r.q = '직접 수정'; r.fixed = true; r.moved = bi >= 0; }
            else if (prev && prev.lat && !wasHall && (o.mode === 1 || same)) {
                r.lat = prev.lat; r.lng = prev.lng; r.q = prev.q && prev.q !== '불분명' ? prev.q : '기존';
                r.fixed = !!(prev.f & F_FIX); r.moved = bi >= 0 && (r.fixed || (r.q !== '기존' && r.q !== ''));
            } else { pend.push(r); if (prev) { r.moved = bi >= 0; r._p = prev; } }
            seen.set(no, r); rows.push(r);
        }
        const gone = [];
        cur.forEach((it, no) => { if (!seen.has(no)) gone.push(goneRow(no, it)); });

        // 같은 주소의 기존 수용가 위치
        let idx = null;
        if (o.useSame && pend.length) {
            idx = { road: new Map(), jib: new Map() };
            cur.forEach(it => { if (!it.lat || it._q === '인근좌표' || (it._f & F_HALL)) return; const a = roadOf(it.addr), b = jibOf(it.oaddr); if (a && !idx.road.has(a.k)) idx.road.set(a.k, [it.lat, it.lng]); if (b) putJib(idx.jib, b, it.lat, it.lng); });
        }
        let kakaoOk = false;
        if (o.kakao && pend.length) { setBusy('카카오 주소검색 준비 중…'); kakaoOk = await kakaoReady(); }
        await pool(pend, 6, (r) => geocode(r, idx, { kakao: kakaoOk, region: o.region }), (d) => { if (d % 5 === 0 || d === pend.length) setBusy(`새 수용가 위치 찾는 중… ${num(d)} / ${num(pend.length)}`, d / pend.length); });
        if (cancelRun) { setBusy(null); return false; }
        setBusy('블록 넣는 중…'); await tick();
        // 앞 자료에 있던 수용가는 새 주소를 못 찾아도 예전 위치를 그대로 둠 (지도에서 사라지지 않게)
        pend.forEach(r => { const p = r._p; delete r._p; if (p && p.lat && !r.lat) { r.lat = p.lat; r.lng = p.lng; if (p.f & F_HALL) { r.hall = true; r.q = '시청 임시'; r.moved = r.bi >= 0; return; } r.q = p.q && p.q !== '불분명' ? p.q : '기존'; r.keep = true; r.fixed = !!(p.f & F_FIX); r.moved = r.bi >= 0 && (r.fixed || r.q !== '기존'); } });
        placeHall(rows);
        W = { ym: o.ym, from: layerYm(), file: o.file, days: o.days, bsrc: o.bsrc, cb: o.cb, cs, chUp: false, baseTs: meta ? meta.ts : 0, rows, gone: [] };
        rows.forEach(r => {
            // SHP 에 블록명을 적어 둔 경계 밖 수용가 = 직접 넣은 블록명 (다음 달에도 이어짐)
            if (o.geo && o.bsrc === 'xls' && !r.hall) { const x = xlsBlk(r.xblk); if (x && !blockAt(r.lat, r.lng)) { r.fb = true; r.blk = x; } }
            assign(r);
        });
        if (o.geo) { fixes = {}; kput('fixes', null); }
        W = { ...W, rows, gone, dirty: true, dup, noKakao: o.kakao && pend.length && !kakaoOk, ms: Math.round(performance.now() - t0) };
        setBusy(null);
        saveDraft();
        const c = counts();
        tab = ['rv', 'out', 'none', 'near', 'new'].find(k => c[k]) || 'rv'; q = ''; showN = 100;
        render();
        return true;
    }

    // ───────────────────────── 오른쪽 검토 창 ─────────────────────────
    function ensurePanel() {
        if ($('crPanel')) return;
        const host = document.querySelector('#mapViewContainer .main-content');
        if (!host) return;
        const p = document.createElement('aside');
        p.id = 'crPanel'; p.className = 'cr-panel';
        p.innerHTML = `<div class="cr-head"><b><i class="fa-solid fa-file-invoice"></i> 부과량검토</b><button type="button" id="crFold" title="접기/펴기"><i class="fa-solid fa-chevron-right"></i></button></div>
            <div class="cr-busy" id="crBusy" style="display:none"><span></span><div class="cr-bar"><i></i></div><button type="button" id="crStop">멈춤</button></div>
            <div class="cr-body" id="crBody"></div>`;
        host.appendChild(p);
        if (window.L) { L.DomEvent.disableClickPropagation(p); L.DomEvent.disableScrollPropagation(p); }
        $('crFold').onclick = () => { document.body.classList.toggle('cr-fold'); setTimeout(() => mm() && mm().map && mm().map.invalidateSize(), 30); };
        $('crStop').onclick = () => { cancelRun = true; };
        ['dragover', 'drop'].forEach(ev => p.addEventListener(ev, (e) => { e.preventDefault(); if (ev === 'drop' && e.dataTransfer.files.length) openSetup([...e.dataTransfer.files]); }));
    }
    const PANEL_HELP = '최신 부과량 엑셀을 올리면 지금 올라가 있는 달과 수용가번호로 비교해 같은 번호는 위치를 그대로 두고, 없어진 번호는 지우고, 새 번호는 주소로 위치를 찾아 넣습니다. 블록명은 블록경계와 겹치는 것만 유수율분석의 블록명으로 넣고, 엑셀 블록명과 다르면 검토필요, 경계 밖이면 빈칸(경계 외)으로 둡니다. 주소를 못 찾은 새 수용가는 김해시청에 모아 둡니다. 목록에서 체크하거나 지도에서 네모로 골라 블록명을 직접 넣으세요(다음 달에도 이어집니다). QGIS 에서 직접 작업한 SHP(.shp·.dbf·.prj 함께 또는 zip)를 올리면 주소를 찾지 않고 SHP 의 위치와 블록명 그대로 레이어를 통째로 바꿉니다. [올리기]를 눌러야 관망도 레이어와 유수율 부과량이 바뀝니다.';
    function render() {
        if (!on || !$('crBody')) return;
        const m = mm(), n = (m && m.gisData && m.gisData.billingConsumers || []).length;
        const bl = $('chkLayer_billing');
        if (view) {
            $('crBody').innerHTML = `<div class="cr-view"><small>월별 기록 보는 중</small><b>${esc(layerName())}</b><span>${num(n)}개 · 이 화면에서만 보입니다</span></div>
                <button type="button" class="cr-btn primary" id="cvBack"><i class="fa-solid fa-arrow-left"></i> 지금 자료로 돌아가기</button>
                <button type="button" class="cr-btn" id="cvShp"><i class="fa-solid fa-file-export"></i> 이 달 SHP 내보내기</button>
                <button type="button" class="cr-btn" id="cvHist"><i class="fa-solid fa-clock-rotate-left"></i> 다른 달 보기</button>`;
            $('cvBack').onclick = () => leaveView(); $('cvShp').onclick = exportShp; $('cvHist').onclick = openHist;
            draw(); return;
        }
        let h = `<div class="cr-cur"><div><small>지금 관망도 레이어</small><b>${esc(layerName())}</b><span>${num(n)}개${meta && !meta.base && meta.at ? ` · ${esc(fmtAt(meta.at))} ${esc(meta.by || '')}` : ' · 원본'}</span></div>
            <label title="지도에 부과량 레이어를 켭니다 (가까이 확대하면 보임)"><input type="checkbox" id="crLayer" ${bl && bl.checked ? 'checked' : ''}> 지도에 표시</label></div>
            <button type="button" class="cr-btn big" id="crUp"><i class="fa-solid fa-file-arrow-up"></i> 최신 부과량 올리기 (엑셀 · SHP)</button>
            <details class="cr-help"><summary><i class="fa-solid fa-circle-info"></i> 사용법</summary><p>${PANEL_HELP}</p></details>`;
        if (W) {
            const c = counts();
            h += `<div class="cr-sum ${W.dirty ? 'dirty' : ''}"><div class="cr-sum-t"><b>${esc(layerNameOf(W.ym))}</b><small>${esc(W.file || '')}</small><em>${W.dirty ? '반영 전' : '반영됨'}</em></div>
                <div class="cr-total">${W.dirty && W.from ? `비교: <b>${esc(ymLabel(W.from))}</b> → <b>${esc(ymLabel(W.ym))}</b>` : `${esc(ymLabel(W.from || BASE_YM))} 자료에서 최신화`}</div>
                <div class="cr-nums"><div><span>${srcN()} 수용가</span><b>${num(c.total)}</b></div><div><span>그대로</span><b>${num(c.keep)}</b></div><div class="b"><span>추가</span><b>${num(c.new)}</b></div><div class="g"><span>삭제</span><b>${num(c.gone)}</b></div><div class="o"><span>검토필요</span><b>${num(c.rv)}</b></div></div>
                <div class="cr-total">레이어 <b>${num(c.in)}개</b>${c.out ? ` · 경계 외 <b>${num(c.out)}</b>` : ''}${c.none ? ` · 시청에 모아 둠 <b>${num(c.none)}</b>` : ''}${W.dup ? ` · 번호 중복 ${num(W.dup)}건은 사용량을 합침` : ''}</div>
                ${W.re ? `<div class="cr-warn">블록경계가 바뀌어 ${num(W.re)}개의 블록명이 달라졌습니다. 올려야 관망도에 적용됩니다.</div>` : ''}
                ${W.noKakao ? '<div class="cr-warn">카카오 주소검색에 연결하지 못해 새 주소를 찾지 못했습니다. 인터넷 연결을 확인하고 다시 실행해 주세요.</div>' : ''}
                <div class="cr-act"><button type="button" class="cr-btn primary" id="crApply" ${W.dirty ? '' : 'disabled'}><i class="fa-solid fa-cloud-arrow-up"></i> 올리기</button><button type="button" class="cr-btn" id="crShp" title="지금 내용을 원본 부과량자료.shp 와 같은 양식으로 저장">SHP</button><button type="button" class="cr-btn" id="crXls" title="아래 목록을 엑셀로 저장">엑셀</button>${W.dirty ? '<button type="button" class="cr-btn" id="crDrop" title="반영하지 않고 이 검토를 버림">버리기</button>' : ''}</div></div>
                <div class="cr-tabs">${TABS.filter(t => c[t.k] || t.k === tab || ['rv', 'out', 'none'].includes(t.k)).map(t => `<button type="button" data-t="${t.k}" class="${t.k === tab ? 'on' : ''}" style="--c:${t.c}" title="${esc(t.help)}">${t.n} <b>${num(c[t.k])}</b></button>`).join('')}</div>
                ${treeHtml(c)}
                <input type="search" class="cr-q" id="crQ" placeholder="주소·번호·블록·이름 찾기" value="${esc(q)}">${tab === 'gone' || tab === 'none' ? '' : `<div class="cr-bulk" id="crBulk"></div>`}<div id="crList" class="cr-list"></div>`;
        } else h += '<button type="button" class="cr-btn" id="crShp"><i class="fa-solid fa-file-export"></i> 지금 레이어 SHP 내보내기</button>';
        if (doc || (meta && meta.hasPrev)) h += '<button type="button" class="cr-link" id="crUndo"><i class="fa-solid fa-rotate-left"></i> 바로 앞 부과량으로 되돌리기</button>';
        h += '<button type="button" class="cr-link" id="crHistB"><i class="fa-solid fa-clock-rotate-left"></i> 월별 기록 (지난 달 보기 · SHP 받기)</button>';
        $('crBody').innerHTML = h;
        $('crHistB').onclick = openHist;
        $('crUp').onclick = () => openSetup();
        $('crLayer').onchange = () => { if (bl && bl.checked !== $('crLayer').checked) bl.click(); };
        if ($('crUndo')) $('crUndo').onclick = undo;
        $('crShp').onclick = exportShp;
        if (W) {
            $('crApply').onclick = openApply;
            $('crXls').onclick = exportXlsx;
            if ($('crDrop')) $('crDrop').onclick = dropDraft;
            $('crTree').ontoggle = () => { treeOpen = $('crTree').open; };
            const ct = $('crTree').querySelector('.ct-in .on'); if (ct && treeOpen) ct.parentNode.parentNode.scrollTop = ct.offsetTop - 60;
            $('crBody').querySelectorAll('.cr-tabs button, .cr-tree button').forEach(b => { b.onclick = () => { tab = b.dataset.t; showN = 100; picked.clear(); render(); }; });
            $('crQ').oninput = () => { q = $('crQ').value; showN = 100; picked.clear(); renderBulk(); renderList(); draw(); };
            renderBulk(); renderList();
        }
        draw();
        if (busy) setBusy(busy.text, busy.pct === null ? undefined : busy.pct);
    }
    let treeOpen = false;
    function treeHtml(c) {
        const b = (k, n, t, col) => `<button type="button" data-t="${esc(t)}" class="${tab === t ? 'on' : ''} ${c.grp.get(k) ? '' : 'zero'}">${col ? `<i style="background:${col}"></i>` : ''}${esc(n)}<b>${num(c.grp.get(k) || 0)}</b></button>`;
        return `<details class="cr-tree" id="crTree" ${treeOpen ? 'open' : ''}><summary>블록별 목록${/^b:/.test(tab) ? ` · <b>${esc(tab.slice(2))}</b>` : ''}</summary><div class="ct-in">${blkGroups(c.grp).map(g => `<h5>${esc(g.n)}</h5><div class="ct-g">${g.b.map(x => b(x, x, 'b:' + x, colorOf(x))).join('')}</div>`).join('')}</div><div class="ct-g ct-s">${SPEC.map(x => b(x.k, x.n, x.tab, x.c)).join('')}</div></details>`;
    }
    const srcN = () => (W && isGeo({ name: W.file }) ? 'SHP' : '엑셀');
    const strip = (a) => S(a).replace(/^경상남도\s*/, '').replace(/^김해시\s*/, '');
    function filtered() {
        const l = tabRows(tab), k = S(q).replace(/\s/g, '').toLowerCase();
        return k ? l.filter(r => [r.no, r.name, r.addr, r.oaddr, r.xblk, r.blk].join('|').replace(/\s/g, '').toLowerCase().includes(k)) : l;
    }
    function renderList() {
        const el = $('crList');
        if (!el) return;
        const l = filtered(), t = tabOf(tab);
        el.innerHTML = `<div class="cr-hint">${esc(t ? t.help : '')}</div>` + (l.length ? l.slice(0, showN).map(r => `<div class="cr-line">${bulkOn() ? `<input type="checkbox" data-pick="${esc(r.no)}" ${picked.has(r.no) ? 'checked' : ''}>` : ''}<button type="button" class="cr-row ${F && F.r === r ? 'on' : ''}" data-no="${esc(r.no)}"><b>${esc(strip(r.addr) || strip(r.oaddr) || '(주소 없음)')}</b><span>${esc(r.oaddr && r.addr ? strip(r.oaddr) : '')}</span>
            <small>${esc(r.no)} · ${r.st === 'gone' ? esc(r.blk || '-') : `블록 <i class="${r.blk ? '' : 'no'}">${esc(r.blk || '없음')}</i>${r.xblk && !sameBlk(r.xblk, r.blk) ? ` (${srcN()} ${esc(r.xblk)})` : ''}`} · ${num(r.use)}m³${r.q && r.q !== '기존' && r.st !== 'gone' ? ` · ${esc(r.q)}` : ''}</small></button></div>`).join('') : '<div class="cr-empty">해당하는 수용가가 없습니다.</div>')
            + (l.length > showN ? `<button type="button" class="cr-link" id="crMore">더 보기 (${num(l.length - showN)}개 남음)</button>` : '');
        el.querySelectorAll('.cr-row').forEach(b => { b.onclick = () => { const r = l.find(x => x.no === b.dataset.no); if (r) openFix(r); }; });
        el.querySelectorAll('[data-pick]').forEach(c => { c.onchange = () => { if (c.checked) picked.add(c.dataset.pick); else picked.delete(c.dataset.pick); renderBulk(); draw(); }; });
        if ($('crMore')) $('crMore').onclick = () => { showN += 200; renderList(); };
    }
    // ── 여러 개 골라 블록명 한꺼번에 넣기 ──
    const picked = new Set();
    const bulkOn = () => tab !== 'gone' && tab !== 'none';
    const blkNames = () => [...new Set([...yBlocks(), ...blockLabels().values()])].sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }));
    const blkList = () => `<datalist id="crBlkList">${blkNames().map(b => `<option value="${esc(b)}">`).join('')}</datalist>`;
    // 입력한 이름이 있는 블록이면 그 이름으로 맞춤 ('내외4블록' → '내외4')
    const fitBlk = (t) => { const k = S(t), y = yName(k); return blkNames().includes(y) ? y : k; };
    function renderBulk() {
        const el = $('crBulk');
        if (!el) return;
        const l = filtered(), n = picked.size;
        el.innerHTML = `<div class="cr-bk1"><label><input type="checkbox" id="cbAll" ${n && n === l.length ? 'checked' : ''}> 목록 전체 (${num(l.length)})</label><button type="button" class="cr-btn ${rectOn ? 'on' : ''}" id="cbRect"><i class="fa-solid fa-vector-square"></i> 지도에서 네모로 고르기</button></div>
            ${n ? `<div class="cr-bk2"><b>${num(n)}개</b><input class="svm-input" id="cbBlk" list="crBlkList" placeholder="블록명 입력·선택">${blkList()}<button type="button" class="cr-btn primary" id="cbSet">넣기</button></div>
            <div class="cr-bk3">${tab === 'rv' ? '<button type="button" class="cr-link" id="cbMap">지도 블록명이 맞음</button>' : ''}<button type="button" class="cr-link" id="cbXls">${srcN()} 블록명으로 넣기</button>${tab === 'rv' ? '' : '<button type="button" class="cr-link" id="cbAuto">자동(블록경계)으로 되돌리기</button>'}</div>` : ''}`;
        $('cbAll').onchange = () => { picked.clear(); if ($('cbAll').checked) l.forEach(r => picked.add(r.no)); renderBulk(); renderList(); draw(); };
        $('cbRect').onclick = () => setRect(!rectOn);
        if (!n) return;
        const go = (fn) => { const rs = W.rows.filter(r => picked.has(r.no)); let k = 0; rs.forEach(r => { if (fn(r)) { saveBlkFix(r); k++; } }); picked.clear(); touched(null); toast(`${num(k)}개에 적용했습니다.`); };
        $('cbSet').onclick = () => { const b = fitBlk($('cbBlk').value); if (!b) { $('cbBlk').focus(); return; } if (!blkNames().includes(b) && !confirm(`'${b}'은(는) 유수율분석·블록경계에 없는 이름입니다. 그대로 넣을까요?`)) return; go(r => { r.fb = true; r.blk = b; assign(r); return true; }); };
        $('cbBlk').onkeydown = (e) => { if (e.key === 'Enter') $('cbSet').click(); };
        $('cbXls').onclick = () => go(r => { const b = xlsBlk(r.xblk); if (!b) return false; r.fb = true; r.blk = fitBlk(b); assign(r); return true; });
        if ($('cbMap')) $('cbMap').onclick = () => go(r => { r.fb = true; r.blk = r.gb || blockAt(r.lat, r.lng) || r.blk; assign(r); return true; });
        if ($('cbAuto')) $('cbAuto').onclick = () => go(r => { r.fb = false; assign(r); return true; });
    }
    // 직접 고친 것은 올리기 전까지 이 기기에 따로 보관 (같은 엑셀을 다시 비교해도 남게)
    function saveBlkFix(r) {
        const f = fixes[r.no] || (fixes[r.no] = {});
        f.fb = r.fb ? r.blk : '';
        if (r.fixed && r.lat) { f.lat = r.lat; f.lng = r.lng; }
        clearTimeout(saveBlkFix.t); saveBlkFix.t = setTimeout(() => kput('fixes', fixes), 300);
    }
    function toast(t) {
        let e = $('crToast'); if (e) e.remove();
        e = document.createElement('div'); e.id = 'crToast'; e.textContent = t;
        const mc = document.querySelector('#mapViewContainer .main-content'), hid = !mc || !mc.offsetParent;
        if (hid) e.className = 'cr-over';           // 지도 화면이 아니면(관리자 창) 창 위에 띄움
        (hid ? document.body : mc).appendChild(e);
        setTimeout(() => e.remove(), hid ? 6000 : 2600);
    }
    // 지도에서 네모로 고르기: 지도 위 투명 판에서 끌기 (휠 확대는 그대로, Shift = 더하기, Ctrl = 빼기)
    let rectOn = false, rectEl = null;
    function setRect(v) {
        rectOn = v;
        if (rectEl) { rectEl.remove(); rectEl = null; }
        if (v) {
            const mp = mm().map, box = document.createElement('div');
            rectEl = document.createElement('div'); rectEl.className = 'cr-rect'; rectEl.innerHTML = '<span>끌어서 네모로 고르기 · Shift 더하기 · Ctrl 빼기 · Esc 끝</span>';
            mp.getContainer().appendChild(rectEl);
            let a = null;
            const at = (e) => { const q0 = rectEl.getBoundingClientRect(); return [e.clientX - q0.left, e.clientY - q0.top]; };
            ['mousedown', 'touchstart', 'click', 'dblclick', 'contextmenu'].forEach(ev => rectEl.addEventListener(ev, (e) => { if (e.button !== 1) e.stopPropagation(); }));
            rectEl.onpointerdown = (e) => { if (e.button) return; e.stopPropagation(); a = at(e); rectEl.setPointerCapture(e.pointerId); rectEl.appendChild(box); box.style.cssText = 'display:none'; };
            rectEl.onpointermove = (e) => { if (!a) return; const b = at(e); box.style.cssText = `left:${Math.min(a[0], b[0])}px;top:${Math.min(a[1], b[1])}px;width:${Math.abs(a[0] - b[0])}px;height:${Math.abs(a[1] - b[1])}px`; };
            rectEl.onpointercancel = () => { a = null; box.remove(); };
            rectEl.onpointerup = (e) => {
                if (!a) return;
                const b = at(e), x0 = Math.min(a[0], b[0]) - 3, x1 = Math.max(a[0], b[0]) + 3, y0 = Math.min(a[1], b[1]) - 3, y1 = Math.max(a[1], b[1]) + 3;
                a = null; box.remove();
                if (!e.shiftKey && !e.ctrlKey && !e.metaKey) picked.clear();
                const bd = mp.getBounds().pad(0.3);
                filtered().forEach(r => { if (!r.lat || !bd.contains([r.lat, r.lng])) return; const p = mp.latLngToContainerPoint([r.lat, r.lng]); if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) return; if (e.ctrlKey || e.metaKey) picked.delete(r.no); else picked.add(r.no); });
                renderBulk(); renderList(); draw();
            };
        }
        if ($('cbRect')) $('cbRect').classList.toggle('on', rectOn);
    }

    // ── SHP 내보내기: 원본 '부과량자료' 와 같은 칸 구성 (origExport.js) ──
    async function exportShp() {
        if (!window.OrigExport) return;
        const ym = W ? W.ym : layerYm(), label = ym.slice(2).replace('-', '.');
        let items = null;
        if (W) items = W.rows.map(r => {
            const o = r.bi >= 0 ? origOf(r.bi) : null;
            const it = { id: o ? o.id : 'BIL-' + r.no, cno: r.no, name: r.name, mno: r.mno, blk: r.blk, addr: r.addr, oaddr: r.oaddr, cat: r.cat, dia: r.dia, use: r.use, day: dayOf(r.use, W.days), lat: r.lat, lng: r.lng };
            it._ch = o ? ['name', 'mno', 'blk', 'addr', 'oaddr', 'cat', 'dia'].filter(k => String(it[k] || '') !== String(o[k] || '')) : [];
            return it;
        }); else if (!doc) items = mm().gisData.billingConsumers.filter(it => !it._deleted);
        try {
            setBusy('SHP 만드는 중…');
            const x = await window.OrigExport.run(['billingConsumers'], (t) => setBusy(t), { items, info: { label, isNew: (it) => /^BIL-\d{12}/.test(it.id), changed: (it) => it._ch || [] }, blankOk: true, layerName: `부과량자료(${label.replace('.', '')})`, zipName: `부과량자료(${label.replace('.', '')})_SHP.zip` });
            setBusy(null);
            toast(`SHP로 저장했습니다 · ${num(W ? items.length : (items || mm().gisData.billingConsumers).length)}개`);
            return x;
        } catch (e) { setBusy(null); alert('SHP를 만들지 못했습니다: ' + e.message); }
    }
    function exportXlsx() {
        const wb = XLSX.utils.book_new();
        const head = ['수용가번호', '수용가명', '도로명주소', '지번주소', '엑셀 블록명', '블록명', '사용량(m³)', '구경', '업종', '위치', '위치 찾은 방법', '찾은 주소', '오타확인', '위도', '경도'];
        TABS.forEach(t => {
            const l = tabRows(t.k);
            if (!l.length) return;
            const ws = XLSX.utils.aoa_to_sheet([head, ...l.map(r => [r.no, r.name, r.addr, r.oaddr, r.xblk || '', r.blk || '', r.use, r.dia || '', r.cat || '', r.q, r.src || '', r.found || '', r.typo || '', r.lat || '', r.lng || ''])]);
            ws['!cols'] = [14, 16, 34, 28, 11, 11, 10, 6, 9, 10, 22, 30, 18, 11, 11].map(w => ({ wch: w }));
            XLSX.utils.book_append_sheet(wb, ws, t.n);
        });
        if (!wb.SheetNames.length) { alert('저장할 목록이 없습니다.'); return; }
        XLSX.writeFile(wb, `부과량검토_${W.ym}.xlsx`);
    }

    // ───────────────────────── 지도 표시 ─────────────────────────
    let grp = null, rend = null, selMk = null;
    function draw() {
        const m = mm();
        if (!m || !m.map) return;
        if (!grp) {
            m.map.createPane('crPane').style.zIndex = 585;
            m.map.getPane('crPane').style.pointerEvents = 'none';
            rend = L.canvas({ pane: 'crPane', padding: 0.2 });
            grp = L.layerGroup();
        }
        grp.clearLayers();
        if (!on || !W) { if (m.map.hasLayer(grp)) m.map.removeLayer(grp); return; }
        if (!m.map.hasLayer(grp)) grp.addTo(m.map);
        const t = tabOf(tab);
        filtered().slice(0, 6000).forEach(r => { if (r.lat) L.circleMarker([r.lat, r.lng], { renderer: rend, pane: 'crPane', interactive: false, radius: 5, weight: 1.5, color: '#FFFFFF', fillColor: picked.has(r.no) ? '#FACC15' : t.c, fillOpacity: 0.95 }).addTo(grp); });
    }
    function drawSel() {
        const m = mm();
        if (selMk) { m.map.removeLayer(selMk); selMk = null; }
        if (F && F.lat) selMk = L.circleMarker([F.lat, F.lng], { renderer: rend, pane: 'crPane', interactive: false, radius: 11, weight: 4, color: '#FACC15', fillColor: '#1D4ED8', fillOpacity: 0.85 }).addTo(m.map);
    }
    function onMapClick(e) {
        if (!on) return false;
        if (F && F.place) { setF(e.latlng.lat, e.latlng.lng, '지도에서 찍음', ''); F.place = false; syncPlace(); return true; }
        if (!W) return false;
        const mp = mm().map, p = mp.latLngToContainerPoint(e.latlng);
        let best = null, bd = 12;
        filtered().slice(0, 6000).forEach(r => { if (!r.lat || Math.abs(r.lat - e.latlng.lat) > 0.02) return; const qx = mp.latLngToContainerPoint([r.lat, r.lng]); const d = Math.hypot(qx.x - p.x, qx.y - p.y); if (d < bd) { bd = d; best = r; } });
        if (!best) return false;
        openFix(best, true);
        return true;
    }

    // ───────────────────────── 수용가 직접 수정 창 ─────────────────────────
    let F = null;    // {r, lat, lng, q, src, found, place}
    function closeFix() {
        F = null; syncPlace(); drawSel();
        const el = $('crFix'); if (el) el.remove();
        const o = document.querySelector('#crList .cr-row.on'); if (o) o.classList.remove('on');
    }
    function syncPlace() {
        document.body.classList.toggle('cr-placing', !!(F && F.place));
        const b = $('cfPlace'); if (b) { b.classList.toggle('on', !!(F && F.place)); b.lastChild.textContent = F && F.place ? ' 지도를 누르세요…' : ' 지도에서 위치 찍기'; }
    }
    function setF(lat, lng, src, found) { F.lat = r7(lat); F.lng = r7(lng); F.src = src; F.found = found; F.q = '직접 수정'; F.moved = true; if (F.pre && $('cfBlk') && $('cfBlk').value === F.pre) { $('cfBlk').value = ''; F.pre = ''; } drawSel(); fixState(); }
    function fixState() {
        const el = $('cfState'); if (!el || !F) return;
        const forced = fitBlk($('cfBlk').value), b = F.lat ? blockAt(F.lat, F.lng) : null, hall = F.r.hall && !F.moved;
        const ok = !hall && F.lat && (forced || b);
        el.className = 'cf-state ' + (ok ? 'ok' : 'bad');
        el.innerHTML = hall ? '<b>주소 못 찾음</b> 김해시청에 임시로 모아 두었습니다. 주소를 고쳐 찾거나 지도에서 위치를 찍어 주세요.'
            : forced ? `<b>${esc(forced)}</b> ${F.r.rv && forced === F.gb ? '지도 경계 기준 블록명 (저장하면 확인한 것으로 처리)' : '직접 넣은 블록명'}${blkNames().includes(forced) ? '' : ' (유수율분석·블록경계에 없는 이름)'}${new TextEncoder().encode(forced.replace(/\(.*\)$/, '')).length > 15 ? ' · SHP 소블록 칸에는 한글 5자까지만 들어감' : ''}`
            : b ? `<b>${esc(b)}</b> 블록 안${xlsBlk(F.r.xblk) && !sameBlk(F.r.xblk, b) ? ` (${srcN()}은 ${esc(F.r.xblk)})` : ''}` : '<b>블록경계 밖</b> 블록명은 빈칸으로 둡니다. 필요하면 아래에 직접 입력하세요.';
        if (F.found) el.innerHTML += `<small>찾은 주소: ${esc(F.found)}</small>`;
    }
    // 왼쪽 레이어 창·수정 창에 가리지 않은 가운데로 이동
    function focusAt(lat, lng) {
        const mp = mm().map, z = Math.max(mp.getZoom(), 17), sz = mp.getSize(), c = mp.getContainer().getBoundingClientRect();
        let x0 = 0, x1 = sz.x, y1 = sz.y;
        const host = document.querySelector('#mapViewContainer .main-content');
        const edge = parseFloat(getComputedStyle(host).getPropertyValue('--glc-edge')) || 0;
        const fx = $('crFix'), f = fx && fx.getBoundingClientRect();
        if (f && f.width > c.width * 0.9) y1 = Math.max(120, f.top - c.top); else if (f && f.left > c.left + 100 && f.left < c.right) x1 = f.left - c.left;
        if (x1 - edge > 120) x0 = edge;
        const p = mp.project([lat, lng], z).subtract([(x0 + x1) / 2 - sz.x / 2, y1 / 2 - sz.y / 2]);
        mp.setView(mp.unproject(p, z), z, { animate: true });
    }
    function openFix(r, keepView) {
        const host = document.querySelector('#mapViewContainer .main-content');
        closeFix();
        F = { r, lat: r.lat, lng: r.lng, q: r.q, src: r.src, found: r.found, place: false, moved: false, auto: true, gb: r.rv ? (r.gb || blockAt(r.lat, r.lng) || r.blk) : '' };
        F.pre = r.rv ? (W && W.bsrc === 'xls' ? fitBlk(r.xblk) : F.gb) : '';
        const gone = r.st === 'gone';
        const el = document.createElement('div');
        el.id = 'crFix'; el.className = 'svm-card cr-fix';
        const row = (l, v) => `<div class="cf-row"><label>${l}</label>${v}</div>`;
        el.innerHTML = `<div class="svm-head"><b>${gone ? '삭제되는 수용가' : '수용가 직접 수정'}</b><button type="button" class="svm-x" id="cfX">×</button></div>
            <div class="svm-body">
              <div class="cf-id"><b>${esc(r.no)}</b> ${esc(r.name || '')}<span>${esc(r.cat || '')}${r.dia ? ` · ${esc(r.dia)}mm` : ''} · ${num(r.use)}m³${r.xblk ? ` · ${srcN()} 블록 ${esc(r.xblk)}` : ''}</span></div>
              ${row('도로명주소', `<input class="svm-input" id="cfA" value="${esc(strip(r.addr))}" ${gone ? 'disabled' : ''}>`)}
              ${row('지번주소', `<input class="svm-input" id="cfO" value="${esc(strip(r.oaddr))}" ${gone ? 'disabled' : ''}>`)}
              ${gone ? '<div class="svm-note">최신 파일에 없는 번호라 반영하면 레이어에서 지워집니다.</div>' : `
              ${r.typo ? `<div class="svm-note">오타로 보임: ${esc(r.typo)}</div>` : ''}
              <div class="cf-btns"><button type="button" class="svm-btn" id="cfFind"><i class="fa-solid fa-magnifying-glass"></i> 주소로 찾기</button><button type="button" class="svm-btn" id="cfPlace"><i class="fa-solid fa-location-dot"></i> 지도에서 위치 찍기</button></div>
              <div id="cfHits" class="cf-hits"></div>
              <div id="cfState" class="cf-state"></div>
              ${row('블록명', `<input class="svm-input" id="cfBlk" list="crBlkList" placeholder="자동 (블록경계 기준)" value="${esc(r.fb ? r.blk : F.pre)}">${$('crBlkList') ? '' : blkList()}`)}
              ${r.rv ? `<div class="cf-rv"><span>검토필요: 어느 블록이 맞나요?</span><button type="button" class="cr-btn" data-rv="${esc(F.gb)}">지도 ${esc(F.gb)}</button><button type="button" class="cr-btn" data-rv="${esc(fitBlk(r.xblk))}">${srcN()} ${esc(r.xblk)}</button></div>` : xlsBlk(r.xblk) && !sameBlk(r.xblk, r.blk) ? `<button type="button" class="cr-link" id="cfXls">엑셀 블록명 '${esc(r.xblk)}' 넣기</button>` : ''}`}
            </div>
            ${gone ? '' : `<div class="svm-foot"><button type="button" class="svm-btn" id="cfNext">건너뛰기</button><button type="button" class="svm-btn primary" id="cfSave">저장하고 다음</button></div>`}`;
        host.appendChild(el);
        if (window.L) { L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el); }
        $('cfX').onclick = closeFix;
        if (!gone) {
            $('cfFind').onclick = findHits;
            [$('cfA'), $('cfO')].forEach(i => { i.onkeydown = (e) => { if (e.key === 'Enter') findHits(); }; });
            $('cfPlace').onclick = () => { F.place = !F.place; syncPlace(); };
            $('cfBlk').oninput = fixState;
            $('cfBlk').onkeydown = (e) => { if (e.key === 'Enter') saveFix(); };
            if ($('cfXls')) $('cfXls').onclick = () => { $('cfBlk').value = fitBlk(r.xblk); fixState(); };
            const rvOn = () => el.querySelectorAll('[data-rv]').forEach(b => b.classList.toggle('on', b.dataset.rv === $('cfBlk').value));
            el.querySelectorAll('[data-rv]').forEach(b => { b.onclick = () => { $('cfBlk').value = b.dataset.rv; rvOn(); fixState(); }; }); rvOn();
            $('cfNext').onclick = () => goNext(r);
            $('cfSave').onclick = saveFix;
            fixState();
        }
        const rw = document.querySelector(`#crList .cr-row[data-no="${r.no}"]`); if (rw) { rw.classList.add('on'); if (keepView) rw.scrollIntoView({ block: 'nearest' }); }
        drawSel();
        if (r.lat && !keepView) focusAt(r.lat, r.lng);
    }
    async function findHits() {
        const a = S($('cfA').value), o = S($('cfO').value), el = $('cfHits'), my = F;
        el.innerHTML = '<div class="cr-empty">찾는 중…</div>';
        const out = [], seen = new Set();
        const put = (lat, lng, t, src, exact) => { const k = `${(+lat).toFixed(5)},${(+lng).toFixed(5)}`; if (seen.has(k)) return; seen.add(k); out.push({ lat, lng, t, src, exact, b: blockAt(lat, lng) }); };
        const k = keysOf(a, o);
        const hit = mm().gisData.billingConsumers.find(it => { if (it._deleted || (it._f & F_HALL)) return false; const x = k.r && roadOf(it.addr); if (x && x.k === k.r.k) return true; const y = k.j && jibOf(it.oaddr); return !!(y && y.k === k.j.k && (!y.em || !k.j.em || y.em === k.j.em)); });
        if (hit) put(hit.lat, hit.lng, strip(hit.addr || hit.oaddr), '같은 주소 수용가');
        if (pub) { if (k.r && pub.road.has(k.r.k)) put(...pub.road.get(k.r.k), k.r.q, '공공데이터'); if (k.j) { const p = getJib(pub.jib, k.j); if (p) put(p[0], p[1], k.j.q, '공공데이터'); } }
        if (await kakaoReady()) {
            const qs = [k.r ? k.r.q : a, k.j ? k.j.q : o].filter(Boolean);
            for (const t of qs) (await kakaoFind('김해시 ' + t)).filter(x => /김해/.test(x.road + x.parcel)).slice(0, 5).forEach(x => put(x.lat, x.lng, strip(x.road.replace(/^경남/, '')) + (x.parcel && x.parcel !== x.road ? ` (${strip(x.parcel.replace(/^경남/, ''))})` : ''), '카카오 주소'));
            if (!out.length) for (const t of [a, o].filter(x => x.length > 1)) (await mm().queryKakaoPlaceSearch('김해 ' + t)).filter(x => /김해/.test((x.road || '') + (x.parcel || ''))).slice(0, 5).forEach(x => put(x.lat, x.lng, `${x.name} · ${strip((x.road || x.parcel || '').replace(/^경남/, ''))}`, '카카오 장소'));
        }
        if (F !== my || !$('cfHits')) return;
        el.innerHTML = out.length ? out.map((x, i) => `<button type="button" data-i="${i}"><b>${esc(x.t)}</b><small>${esc(x.src)} · ${x.b ? esc(x.b) + ' 블록' : '블록 밖'}</small></button>`).join('') : '<div class="cr-empty">찾은 주소가 없습니다. 주소를 고치거나 지도에서 찍어 주세요.</div>';
        el.querySelectorAll('button').forEach(b => { b.onclick = () => { const x = out[+b.dataset.i]; setF(x.lat, x.lng, x.src, x.t); el.querySelectorAll('button').forEach(z => z.classList.toggle('on', z === b)); focusAt(x.lat, x.lng); }; });
        if (out.length === 1) el.querySelector('button').click();
    }
    function touched(next) {
        W.dirty = true; W.fromDoc = false;
        saveDraft(); closeFix(); render();
        if (next && tabRows(tab).includes(next)) openFix(next);
    }
    function nextOf(r) { const l = filtered(), i = l.indexOf(r); return i < 0 ? null : l[i + 1] || null; }
    // 저장하면 목록에서 빠지므로 다음 줄은 저장 전에 찾아 둠
    function goNext(r) { const n = nextOf(r); if (n) openFix(n); else closeFix(); }
    function saveFix() {
        const r = F.r, forced = fitBlk($('cfBlk').value);
        const nx = nextOf(r);
        const a = S($('cfA').value), o = S($('cfO').value);
        if (a !== strip(r.addr)) r.addr = a ? PRE + a : '';
        if (o !== strip(r.oaddr)) r.oaddr = o;
        if (F.moved) { r.hall = false; r.lat = F.lat; r.lng = F.lng; r.q = '직접 수정'; r.src = F.src; r.found = F.found; r.fixed = true; r.moved = r.bi >= 0; }
        else if (r.q === '인근좌표') { r.q = '직접 수정'; r.fixed = true; r.moved = r.bi >= 0; }   // 인근좌표를 그대로 저장 = 확인함
        r.fb = !!forced; if (r.fb) r.blk = forced;
        r.achg = false; r.keep = false;
        assign(r);
        saveBlkFix(r);
        touched(nx);
    }

    // ───────────────────────── 설정·올리기 창 ─────────────────────────
    const LS_OPT = 'charge_review_opt_v2';
    let O = { mode: 1, same: true, kakao: true, bsrc: 'gis', cb: 'xls', region: '김해시' };
    try { O = Object.assign(O, JSON.parse(localStorage.getItem(LS_OPT) || 'null') || {}); } catch (e) {}
    function openSetup(file0) {
        if (busy) return;
        leaveView();
        if (!ensureBase()) { alert('관망도 자료를 아직 불러오는 중입니다. 잠시 뒤 다시 눌러 주세요.'); return; }
        if (W && W.dirty && !confirm('반영하지 않은 검토 내용이 있습니다.\n새 파일로 다시 비교하면 지금 목록은 새로 만들어집니다.\n(엑셀은 직접 고친 위치를 다시 적용하고, SHP 는 파일 내용 그대로 바꿉니다)\n\n계속할까요?')) return;
        let old = $('crSetup'); if (old) old.remove();
        const bk = document.createElement('div');
        bk.id = 'crSetup'; bk.className = 'svm-backdrop';
        const pubTxt = () => (pub ? `건물 ${num(pub.road.size)}곳${pub.jib.size ? ` · 지번 ${num(pub.jib.size)}곳` : ''} (이 기기에 보관)` : '없음 (없어도 됨)');
        bk.innerHTML = `<div class="svm-card cr-setup"><div class="svm-head"><b><i class="fa-solid fa-file-invoice"></i> 부과량 주소 매칭</b><button type="button" class="svm-x" id="csX">×</button></div>
          <div class="svm-body">
            <fieldset><legend>1. 수용가 리스트 (최신 부과량 엑셀 또는 SHP)</legend>
              <div class="cs-file" id="csDrop"><button type="button" class="svm-btn primary" id="csPick"><i class="fa-solid fa-folder-open"></i> 파일 선택</button><span id="csFile">엑셀(.xlsx · .xls · .csv) 또는 SHP(.shp · .dbf · .prj 함께, 또는 .zip)</span><input type="file" id="csIn" accept=".xlsx,.xlsm,.xls,.csv,.zip,.shp,.dbf,.prj,.cpg,.shx" multiple hidden></div>
              <div id="csMap"></div></fieldset>
            <fieldset class="cs-x"><legend>2. 기존 매칭결과 (관망도 레이어)</legend>
              <div class="cs-line">비교할 앞 자료 <b>${esc(layerName())}</b> · ${num(mm().gisData.billingConsumers.length)}개</div>
              <label><input type="radio" name="csMode" value="1" ${O.mode === 1 ? 'checked' : ''}> 옵션 1: 수용가번호 100% 일치 (기본)</label>
              <label><input type="radio" name="csMode" value="2" ${O.mode === 2 ? 'checked' : ''}> 옵션 2: 수용가번호 100% 일치 그리고 주소(도로명 또는 지번) 일치</label>
              <label><input type="checkbox" id="csSame" ${O.same ? 'checked' : ''}> 새 수용가는 같은 주소의 기존 수용가 위치를 먼저 씀</label></fieldset>
            <fieldset><legend>3. 대상 지역 · 관망도 레이어의 블록명</legend>
              <div class="cs-line">행정구역 <input class="svm-input" id="csRegion" value="${esc(O.region)}" style="width:120px"></div>
              <label><input type="radio" name="csBsrc" value="gis" ${O.bsrc !== 'xls' ? 'checked' : ''}> 블록경계와 겹치는 블록명(유수율분석 기준)을 넣고, 파일과 다르면 검토필요, 경계 밖은 빈칸</label>
              <label><input type="radio" name="csBsrc" value="xls" ${O.bsrc === 'xls' ? 'checked' : ''}> 파일의 블록명 칸 그대로 <small>(경계와 다르면 검토필요로 표시)</small></label></fieldset>
            <fieldset><legend>유수율분석 부과량의 블록명</legend>
              <label><input type="radio" name="csCb" value="xls" ${O.cb !== 'map' ? 'checked' : ''}> 파일의 블록명 칸 (지금까지 올린 자료와 같은 방식)</label>
              <label><input type="radio" name="csCb" value="map" ${O.cb === 'map' ? 'checked' : ''}> 관망도 블록명 (블록경계 + 직접 입력)</label></fieldset>
            <fieldset class="cs-x"><legend>4. 주소 검색 (API)</legend>
              <label><input type="checkbox" id="csKakao" ${O.kakao ? 'checked' : ''}> 카카오 주소검색 <small>(키는 프로그램에 들어 있음 · 주소 글자만 보냄)</small></label></fieldset>
            <fieldset class="cs-x"><legend>5. 공공데이터 (선택)</legend>
              <div class="cs-line"><button type="button" class="svm-btn" data-pub="build">match_build.txt</button><button type="button" class="svm-btn" data-pub="jibun">match_jibun.txt</button><span id="csPub">${esc(pubTxt())}</span></div></fieldset>
          </div>
          <div class="svm-foot"><span id="csMsg" class="cs-msg"></span><button type="button" class="svm-btn" id="csCancel">취소</button><button type="button" class="svm-btn primary" id="csRun" disabled>비교 · 위치 찾기</button></div></div>`;
        document.body.appendChild(bk);
        const close = () => bk.remove();
        $('csX').onclick = close; $('csCancel').onclick = close;
        const say = (t, bad) => { const e = $('csMsg'); if (e) { e.textContent = t || ''; e.classList.toggle('bad', !!bad); } };
        let info = null, map = null, fname = '', loading = 0;
        const drawMap = () => {
            const kind = monthKinds(info.cols);
            const o = (f) => `<label class="cs-f"><span>${f.n}${f.req ? ' *' : ''}</span><select class="svm-input" data-f="${f.k}"><option value="-1">선택 안 함</option>${info.cols.map(c => `<option value="${c.i}" ${map[f.k] === c.i ? 'selected' : ''}>${colLet(c.i)}열 ${esc(c.h)}${kind.has(c.i) ? ` ${kind.get(c.i)}` : ''}${c.s.length && f.k !== 'name' ? ` · 예: ${esc(c.s[c.s.length - 1])}` : ''}</option>`).join('')}</select></label>`;
            const ym = ymFrom(info.cols, map.use, fname);
            $('csMap').innerHTML = `<div class="cs-line">시트 <select class="svm-input" id="csSheet" style="width:auto">${info.sheets.map(s => `<option ${s === info.sheet ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select> 제목 줄 <input type="number" class="svm-input" id="csHead" min="1" max="30" value="${info.head || 1}" style="width:58px" title="칸 이름이 적힌 줄 번호"> <b>${num(info.count)}</b>줄</div>
                ${info.cols.length ? `<div class="cs-grid">${FIELDS.map(o).join('')}</div><div class="cs-line">기준 월 <input type="month" class="svm-input" id="csYm" value="${ym}" style="width:150px"> 일평균 일수 <input type="number" class="svm-input" id="csDays" min="1" max="62" value="${daysOf(ym)}" style="width:64px" title="검침 기간(전전월 16일~전월 15일) 일수. 유수율 부과량과 같은 방식"></div><div class="cs-line cs-msg" id="csYmNote"></div>` : '<div class="cr-warn">이 시트에서 \'수용가번호\' 머리글을 찾지 못했습니다. 다른 시트를 골라 주세요.</div>'}`;
            if (info.geo) {
                const g = info.geo;
                $('csMap').insertAdjacentHTML('afterbegin', `<div class="cs-geo"><b>SHP로 통째로 바꾸기</b> 주소를 찾지 않고 SHP의 위치를 그대로 씁니다. 지금 레이어 ${esc(layerName())} ${num(mm().gisData.billingConsumers.length)}개는 이 파일 내용으로 모두 바뀌고, 앞에서 직접 고친 위치·블록명도 이어지지 않습니다.<small>점 ${num(g.n)}개 · 좌표계 ${esc(g.crs)}${g.none + g.out ? ` · 위치가 없거나 김해 밖 ${num(g.none + g.out)}개는 주소로 찾음` : ''}</small></div>`);
            }
            $('csHead').onchange = () => $('csSheet').onchange(null, +$('csHead').value);
            $('csSheet').onchange = async (e, row) => { const s = $('csSheet').value; say('시트 읽는 중…'); try { info = { ...info, head: 1, ...(await reader.call('info', s, row)) }; map = pickCols(info.cols); if (info.geo) { map.la = info.geo.la; map.ln = info.geo.ln; } say(''); drawMap(); } catch (e) { say(e.message, true); } };
            $('csMap').querySelectorAll('[data-f]').forEach(s => { s.onchange = () => { map[s.dataset.f] = +s.value; if (s.dataset.f === 'use') { const y = ymFrom(info.cols, map.use, fname); if (y) { $('csYm').value = y; $('csDays').value = daysOf(y); } } chk(); }; });
            if ($('csYm')) $('csYm').onchange = () => { $('csDays').value = daysOf($('csYm').value); chk(); };
            chk();
        };
        const chk = () => {
            const miss = info && info.cols.length ? FIELDS.filter(f => f.req && !(map[f.k] >= 0)).map(f => f.n) : ['파일'];
            if (info && !info.geo && info.cols.length && !(map.addr >= 0) && !(map.oaddr >= 0)) miss.push('도로명주소 또는 지번주소');
            if (!miss.length && !$('csYm').value) miss.push('기준 월');
            $('csRun').disabled = !!miss.length;
            if ($('csYmNote')) { const y = $('csYm').value; $('csYmNote').textContent = y ? `${ymLabel(layerYm())} → ${ymLabel(y)} 비교 · 유수율분석에는 ${chargeKey(y)} 사용분으로 올라감${info.geo && y === layerYm() ? ' (같은 달을 이 파일로 바꿈)' : y <= layerYm() ? ` (지금 레이어 ${ymLabel(layerYm())}보다 새 달이 아님)` : ''}` : ''; $('csYmNote').classList.toggle('bad', !!y && (info.geo ? y < layerYm() : y <= layerYm())); }
            if (info && miss.length) say(`${miss.join(', ')} 칸을 골라 주세요.`, true); else if (info) say('');
        };
        const setGeo = (v) => {
            bk.querySelector('.cr-setup').classList.toggle('geo', v);
            bk.querySelector(`[name=csBsrc][value=${v ? 'xls' : O.bsrc === 'xls' ? 'xls' : 'gis'}]`).checked = true;      // SHP 는 파일에 적은 블록명을 먼저
            $('csRun').textContent = v ? '이 SHP로 바꾸기 (미리 보기)' : '비교 · 위치 찾기';
        };
        const load = async (fs) => {
            fs = fs && fs.name ? [fs] : [...(fs || [])];
            const f = fs.find(x => /\.shp$/i.test(x.name)) || fs[0], geo = isGeo(f);
            if (!f) return;
            setGeo(geo);
            const my = ++loading;
            fname = f.name; info = null; $('csRun').disabled = true; $('csMap').innerHTML = '';
            $('csFile').textContent = `${f.name} 읽는 중… (큰 파일은 10초 안팎)`;
            say('');
            try {
                if (geo) {
                    const x = await shpReader(fs);
                    if (my !== loading || !$('crSetup')) return;
                    if (reader && reader.end) reader.end();
                    reader = x.reader; info = x.got; map = pickCols(info.cols); map.la = info.geo.la; map.ln = info.geo.ln;
                    $('csFile').innerHTML = `<b>${esc(f.name)}</b>`;
                    drawMap();
                    return;
                }
                const csv = /\.csv$/i.test(f.name), buf = await f.arrayBuffer();
                let got;
                try { got = await startReader().call('open', buf, csv); }
                catch (e) { console.warn('[ChargeReview] 작업자 대신 화면에서 읽음:', e); reader = directReader(); got = await reader.call('open', buf, csv); }
                if (my !== loading || !$('crSetup')) return;
                info = got; map = pickCols(info.cols);
                $('csFile').innerHTML = `<b>${esc(f.name)}</b>`;
                drawMap();
            } catch (e) { if (my === loading && $('csFile')) { $('csFile').textContent = f.name; say(`파일을 읽지 못했습니다: ${e.message}`, true); } }
        };
        $('csPick').onclick = () => $('csIn').click();
        $('csIn').onchange = () => load($('csIn').files);
        ['dragover', 'drop'].forEach(ev => bk.addEventListener(ev, (e) => { e.preventDefault(); if (ev === 'drop') load(e.dataTransfer.files); }));
        bk.querySelectorAll('[data-pub]').forEach(b => { b.onclick = () => {
            const i = document.createElement('input'); i.type = 'file'; i.accept = '.txt,.csv';
            i.onchange = async () => { try { const n = await loadPublic(b.dataset.pub, i.files[0], S($('csRegion').value) || '김해시', (t) => say(t)); say(`${num(n)}줄을 읽어 이 기기에 보관했습니다.`); } catch (e) { say(e.message, true); } if ($('csPub')) $('csPub').textContent = pubTxt(); };
            i.click();
        }; });
        $('csRun').onclick = async () => {
            const keepB = O.bsrc, geo = !!info.geo;
            O = { mode: +bk.querySelector('[name=csMode]:checked').value, same: $('csSame').checked, kakao: $('csKakao').checked, bsrc: bk.querySelector('[name=csBsrc]:checked').value, cb: bk.querySelector('[name=csCb]:checked').value, region: S($('csRegion').value) || '김해시' };
            const bs = O.bsrc; if (geo) O.bsrc = keepB;      // SHP 에서 고른 블록명 방식은 엑셀 설정을 바꾸지 않음
            try { localStorage.setItem(LS_OPT, JSON.stringify(O)); } catch (e) {}
            keepCols(info.cols, map);
            const o = { sheet: info.sheet, map, cols: info.cols, file: fname, ym: $('csYm').value, days: +$('csDays').value || 30, mode: O.mode, useSame: O.same, kakao: O.kakao, geo, bsrc: bs, cb: O.cb, region: O.region };
            close(); closeFix();
            try { await run(o); } catch (e) { console.error(e); setBusy(null); alert('비교하지 못했습니다: ' + e.message); }
            if (reader) { reader.end(); reader = null; }
        };
        if (file0 && (file0.name || file0.length)) load(file0);
    }

    // ───────────────────────── 반영 · 되돌리기 ─────────────────────────
    const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('저장 응답이 없습니다. 인터넷 연결을 확인해 주세요.')), ms))]);
    function recentRow(by, at, summary, code) { return { fid: 'BILLING-LAYER', at, by, layer: '부과량', code, summary }; }
    // 유수율분석 부과량 월 이름 = 파일 달의 한 달 전 사용분 (baseData.js readChargeFile 과 같음: 2612 → '26년 11월')
    const chargeKey = (ym) => { let y = +ym.slice(2, 4), m = +ym.slice(5) - 1; if (!m) { m = 12; y--; } return `${y}년 ${m}월`; };
    const wm = (b) => (window.BaseData && window.BaseData.wmBlockName ? window.BaseData.wmBlockName(b) : b);
    /** 파일의 블록명 칸 그대로 더한 블록별 부과량 (cs = 엑셀 읽기 도구의 sums) */
    function fileBlocks(cs, days) {
        const o = {};
        cs.forEach(([b, u]) => { const w = wm(b), k = !w || w === 'null' || w === 'undefined' ? '비어있음' : w; (o[k] = o[k] || { usage: 0, avg: 0 }).usage += u; });
        Object.values(o).forEach(v => { v.avg = v.usage / days; });
        return o;
    }
    /** 블록별 부과량 {블록:{usage, avg}} */
    function chargeBlocks(cb) {
        if (cb !== 'map') return fileBlocks(W.cs, W.days);
        const o = {}, add = (b, u) => { (o[b] = o[b] || { usage: 0, avg: 0 }).usage += u; };
        {
            // 관망도 블록명 → 지금까지 쓰던 부과자료 이름 (같은 이름이 있으면 그대로, 없으면 그 블록 수용가의 엑셀 이름 중 가장 많은 것)
            const G = window.GlobalWaterData || {}, known = new Set();
            Object.values(G.chargeData || {}).forEach(m => Object.keys(m || {}).forEach(k => known.add(k)));
            W.cs.forEach(([b]) => known.add(wm(b)));
            const vote = {}, name = {}, squash = new Map([...known].map(k => [k.replace(/\s/g, ''), k]));
            const out = [...known].find(k => /^블록\s*외$/.test(k)) || '비어있음';
            W.rows.forEach(r => { if (r.blk && r.xblk) { const v = vote[r.blk] = vote[r.blk] || {}; const k = squash.get(wm(r.xblk).replace(/\s/g, '')) || wm(r.xblk); v[k] = (v[k] || 0) + 1; } });
            let sum = 0;
            W.rows.forEach(r => {
                let k = out;
                if (r.blk) k = name[r.blk] || (name[r.blk] = squash.has(wm(r.blk).replace(/\s/g, '')) ? squash.get(wm(r.blk).replace(/\s/g, '')) : ((Object.entries(vote[r.blk] || {}).sort((a, b) => b[1] - a[1])[0] || [r.blk])[0]));
                add(k, r.use); sum += r.use;
            });
            const rest = W.cs.reduce((t, x) => t + x[1], 0) - sum;        // 수용가번호 없는 줄
            if (Math.abs(rest) > 0.001) add('비어있음', rest);
        }
        Object.values(o).forEach(v => { v.avg = v.usage / W.days; });
        return o;
    }
    const sumU = (o) => Object.values(o || {}).reduce((t, v) => t + (v.usage || 0), 0);
    /** 블록별 확인표: 앞 달 · (이미 있으면) 같은 달 · 이번 */
    const chargeCheck = (cb) => checkOf(W.ym, chargeBlocks(cb));
    function checkOf(ym, now) {
        const G = (window.GlobalWaterData || {}).chargeData || {}, key = chargeKey(ym), y0 = `${ym}-01`, d = new Date(Date.UTC(+y0.slice(0, 4), +y0.slice(5, 7) - 2, 1));
        const pk = chargeKey(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
        const prev = G[pk] || null, same = G[key] || null;
        const rows = [...new Set([...Object.keys(now), ...Object.keys(prev || {})])].map(b => {
            const n = (now[b] || {}).usage || 0, p0 = prev ? (prev[b] || {}).usage || 0 : null, sm = same ? (same[b] || {}).usage || 0 : null;
            const pct = p0 ? (n - p0) / p0 * 100 : null;
            return { b, n, p: p0, s: sm, pct, warn: prev && (!p0 !== !n || (pct !== null && Math.abs(pct) >= 30 && Math.abs(n - p0) > 300)) };
        }).sort((a, b) => (b.warn ? 1 : 0) - (a.warn ? 1 : 0) || a.b.localeCompare(b.b, 'ko', { numeric: true }));
        return { key, pk, now, prev, same, rows, total: sumU(now), pTotal: prev ? sumU(prev) : null, sTotal: same ? sumU(same) : null };
    }
    function checkHtml(k) {
        const nW = k.rows.filter(x => x.warn).length, r0 = (v) => num(Math.round(v)), warn = (t) => `<div class="cr-warn">${t}</div>`;
        return `<div class="svm-note">합계 <b>${r0(k.total)}m³</b>${k.prev ? ` · 앞 달(${esc(k.pk)}) ${r0(k.pTotal)}m³ (${((k.total - k.pTotal) / k.pTotal * 100).toFixed(1)}%)` : ` · 앞 달(${esc(k.pk)}) 자료 없음`}</div>
            ${k.same ? warn(`${esc(k.key)} 자료가 이미 있습니다 (합계 ${r0(k.sTotal)}m³). 올리면 이번 내용으로 바뀝니다.`) : ''}
            <details class="ca-tb"><summary>블록별 확인 (${num(k.rows.length)}개${nW ? ` · <b>크게 다른 블록 ${nW}개</b>` : ''})</summary><div><table><tr><th>블록</th><th>${esc(k.pk)}</th>${k.same ? `<th>지금 ${esc(k.key)}</th>` : ''}<th>이번</th><th>변화</th></tr>${k.rows.map(x => `<tr class="${x.warn ? 'w' : ''}"><td>${esc(x.b)}</td><td>${x.p === null ? '-' : r0(x.p)}</td>${k.same ? `<td>${r0(x.s)}</td>` : ''}<td>${r0(x.n)}</td><td>${x.pct === null ? '-' : x.pct.toFixed(0) + '%'}</td></tr>`).join('')}</table></div></details>`;
    }
    function openApply() {
        const c = counts(), was = layerName(), to = layerNameOf(W.ym);
        const bk = document.createElement('div');
        bk.className = 'svm-backdrop'; bk.id = 'crApplyBox';
        let by = ''; try { by = localStorage.getItem('last_surveyor_name') || ''; } catch (e) {}
        const w = (t) => `<div class="cr-warn">${t}</div>`, cur = mm().gisData.billingConsumers.length;
        bk.innerHTML = `<div class="svm-card cr-apply"><div class="svm-head"><b>올리기</b><button type="button" class="svm-x" id="caX">×</button></div><div class="svm-body">
            <div class="ca-box"><label><input type="checkbox" id="caLayer" checked> <b>관망도 수용가 레이어</b></label>
              <div class="ca-ch"><span>${esc(was)}<small>${num(cur)}개</small></span><i class="fa-solid fa-arrow-right"></i><span><b>${esc(to)}</b><small>${num(c.in)}개</small></span></div>
              <div class="svm-note">그대로 ${num(c.keep)} · 추가 ${num(c.new)} · 삭제 ${num(c.gone)} · 검토필요 ${num(c.rv)} · 경계 외 ${num(c.out)}${c.none ? ` · 시청에 모아 둠 ${num(c.none)}` : ''}</div>
              ${c.rv || c.none ? '<div class="svm-note">남은 검토필요·주소 못 찾음은 올린 뒤에도 이어서 고쳐 다시 올릴 수 있습니다.</div>' : ''}
              ${W.ym < layerYm() ? w(`지금 레이어(${esc(was)})보다 이전 달 자료입니다.`) : ''}
              ${stale() ? w('비교한 뒤에 관망도 레이어가 바뀌었습니다. 엑셀을 다시 올려 새 레이어와 비교해 주세요. (직접 넣은 블록명은 남아 있습니다)') : ''}
              ${c.gone > cur * 0.05 ? w(`삭제가 ${num(c.gone)}개로 많습니다. 김해시 전체가 들어 있는 파일인지 확인해 주세요.`) : ''}
              <label class="ca-nm"><input type="checkbox" id="caNames"> 새 수용가의 이름도 함께 올리기 <small>(사이트가 공개되어 있어 기본은 올리지 않음)</small></label></div>
            <div class="ca-box"><label><input type="checkbox" id="caCharge" ${W.chUp && W.cb !== 'map' ? '' : 'checked'}> <b>유수율분석 부과량</b> · ${esc(chargeKey(W.ym))} 사용분 ${W.chUp ? '<small>(이미 올림)</small>' : ''}</label>
              <div class="cs-line">블록명 <select class="svm-input" id="caCb" style="width:auto"><option value="xls" ${W.cb !== 'map' ? 'selected' : ''}>파일의 블록명 칸</option><option value="map" ${W.cb === 'map' ? 'selected' : ''}>관망도 블록명</option></select></div>
              <div class="svm-note" id="caPp"></div><div id="caChk"></div></div>
            <div class="svm-row"><span class="svm-lbl">올리는 사람</span><input class="svm-input" id="caBy" value="${esc(by)}" placeholder="이름"></div>
            <div class="cs-msg bad" id="caMsg"></div></div>
            <div class="svm-foot"><button type="button" class="svm-btn" id="caNo">취소</button><button type="button" class="svm-btn primary" id="caGo">올리기</button></div></div>`;
        document.body.appendChild(bk);
        const chk = () => { $('caChk').innerHTML = checkHtml(chargeCheck($('caCb').value)); };
        kget('people').then(pp => { if ($('caPp')) $('caPp').textContent = pp && pp.ym === W.ym && pp.file === W.file ? peopleTxt(pp.p.months.map(m => [m])) : W.chUp ? '' : '수용가별 사용량은 이 컴퓨터에 없어 함께 올리지 않습니다. 대시보드 급증·0톤 목록까지 바꾸려면 엑셀을 다시 올려 주세요.'; });
        chk(); $('caCb').onchange = () => { W.cb = $('caCb').value; saveDraft(); chk(); };
        $('caX').onclick = $('caNo').onclick = () => bk.remove();
        $('caGo').onclick = async () => {
            const nm = S($('caBy').value), msg = $('caMsg'), doL = $('caLayer').checked, doC = $('caCharge').checked;
            msg.classList.add('bad');
            if (!doL && !doC) { msg.textContent = '올릴 자료를 하나 이상 체크해 주세요.'; return; }
            if (!nm) { msg.textContent = '이름을 입력해 주세요.'; return; }
            try { localStorage.setItem('last_surveyor_name', nm); } catch (e) {}
            $('caGo').disabled = true; msg.classList.remove('bad');
            const done = [];
            try {
                if (doC) { msg.textContent = '유수율분석 부과량 올리는 중…'; await publishCharge(); done.push('유수율분석 부과량'); $('caCharge').checked = false; }
                if (doL) { msg.textContent = '관망도 레이어 올리는 중…'; await publish(nm, $('caNames').checked); done.push('관망도 레이어'); }
                else { saveDraft(); render(); }
                bk.remove(); toast(`${done.join(' · ')}을(를) 올렸습니다.`);
            } catch (e) { console.error(e); if ($('caMsg')) { msg.classList.add('bad'); msg.textContent = `${done.length ? done.join(' · ') + '은(는) 올렸지만, ' : ''}올리지 못했습니다: ${e.message}`; $('caGo').disabled = false; } }
        };
    }
    async function publishCharge() {
        const BD = window.BaseData;
        if (!BD || !BD.putCharge) throw new Error('기초자료 기능을 찾지 못했습니다.');
        const pp = await kget('people');
        const x = await BD.putCharge(chargeKey(W.ym), chargeBlocks(W.cb), W.file, pp && pp.ym === W.ym && pp.file === W.file ? pp.p : null);
        if (!x || !x.ok) throw new Error((x && x.err) || '유수율 부과량을 올리지 못했습니다.');
        kput('people', null);
        W.chUp = true;
    }
    function histPut(u, m, str) {
        u[`${ROOT}/hist/${m.ym}`] = str;
        u[`${ROOT}/histMeta/${m.ym}`] = { ym: m.ym, at: m.at || '', by: m.by || '', n: (m.n && m.n.in) || 0, file: m.file || '', size: str.length, ts: m.ts || 0 };
    }
    async function publish(by, names) {
        const db = cloud();
        if (!db) throw new Error('클라우드에 연결되지 않았습니다.');
        const latest = (await withTimeout(db.ref(ROOT + '/meta').once('value'), 15000)).val();
        if (latest && latest.ts !== (meta ? meta.ts : 0)) { await onMeta(latest); throw new Error(`그새 다른 사람이 올려 겹쳐 쓰지 않도록 멈췄습니다 (${fmtAt(latest.at)} ${latest.by || ''} · ${layerName()}). ${stale() ? '엑셀을 다시 올려 새 레이어와 비교해 주세요.' : '새 내용을 받았으니 이 창을 닫고 다시 확인한 뒤 올려 주세요.'}`); }
        if (stale()) throw new Error('비교한 뒤에 관망도 레이어가 바뀌었습니다. 엑셀을 다시 올려 새 레이어와 비교해 주세요.');
        const at = new Date().toISOString(), ts = Date.now(), d = buildDoc(names);
        d.at = at; d.by = by;
        const str = await pack(d);
        if (str.length > MAX_STR) throw new Error(`자료가 너무 큽니다 (${(str.length / 1048576).toFixed(1)}MB).`);
        const c = d.n;
        const mt = { ts, at, by, ym: d.ym, file: d.file || '', size: str.length, n: c, hasPrev: true };
        const prev = latest ? { meta: latest, data: latest.base ? null : (await withTimeout(db.ref(ROOT + '/data').once('value'), 30000)).val() } : { meta: { ts: 0, base: true }, data: null };
        const u = {};
        // 월별 기록: 이번 달 + (기록 기능 전에 올린 앞 달이 아직 없으면 그것도)
        const hm = (await withTimeout(db.ref(ROOT + '/histMeta').once('value'), 15000)).val() || {};
        if (prev.data && latest.ym !== d.ym && !hm[latest.ym]) histPut(u, latest, prev.data);
        histPut(u, mt, str);
        u[ROOT + '/data'] = str; u[ROOT + '/meta'] = mt; u[ROOT + '/prev'] = prev;
        u[RECENT + '/' + db.ref(RECENT).push().key] = recentRow(by, at, `[부과량검토] 수용가 레이어 수정: ${layerName()} → ${layerNameOf(d.ym)} ${num(c.in)}개 (추가 ${num(c.new)} · 삭제 ${num(c.gone)} · 검토필요 ${num(c.rv)} · 경계 외 ${num(c.out)})`, layerNameOf(d.ym));
        const was = meta; meta = mt;                 // 내가 쓴 것은 다시 받지 않음
        try { await withTimeout(db.ref().update(u), 60000); } catch (e) { meta = was; throw e; }
        await kput('doc', { meta: mt, doc: d }); await kput('draft', null);
        clearTimeout(saveT); clearTimeout(saveBlkFix.t);
        fixes = {}; await kput('fixes', null);       // 고친 내용은 올린 자료에 들어 있음 (예전 수정이 나중에 다시 덮지 않게)
        picked.clear(); W = null;
        applyDoc(d);
        W = workFromDoc(d, false);
        render();
        return str.length;
    }
    async function undo() {
        const db = cloud();
        if (!db) { alert('클라우드에 연결되지 않았습니다.'); return; }
        try {
            const p = (await withTimeout(db.ref(ROOT + '/prev').once('value'), 30000)).val();
            const pm = (p && p.meta) || { base: true };
            const to = pm.base ? layerNameOf(BASE_YM) + ' 원본' : `${layerNameOf(pm.ym)} (${fmtAt(pm.at)} ${pm.by || ''})`;
            if (!confirm(`지금 ${layerName()}을(를) 바로 앞 상태로 되돌립니다.\n→ ${to}\n\n모든 직원의 관망도에 반영되고, 월별 기록에서도 지금 올린 내용이 빠집니다. 되돌릴까요?`)) return;
            let by = ''; try { by = localStorage.getItem('last_surveyor_name') || ''; } catch (e) {}
            if (!by) by = S(prompt('되돌리는 사람 이름을 입력해 주세요.')); if (!by) return;
            const curData = doc ? (await withTimeout(db.ref(ROOT + '/data').once('value'), 30000)).val() : null;
            const at = new Date().toISOString(), mt = { ...pm, ts: Date.now(), hasPrev: true };
            const u = {}, d = pm.base ? null : await unpack(p.data);
            u[ROOT + '/data'] = pm.base ? null : p.data; u[ROOT + '/meta'] = mt;
            if (doc && doc.ym !== pm.ym) { u[`${ROOT}/hist/${doc.ym}`] = null; u[`${ROOT}/histMeta/${doc.ym}`] = null; }
            if (!pm.base) histPut(u, pm, p.data);
            u[ROOT + '/prev'] = { meta: doc ? meta : { ts: 0, base: true }, data: curData };
            u[RECENT + '/' + db.ref(RECENT).push().key] = recentRow(by, at, `[부과량검토] 수용가 레이어 수정: ${layerName()} → 되돌림 ${pm.base ? '원본 ' + ymLabel(BASE_YM) : layerNameOf(pm.ym)}`, '되돌리기');
            const was = meta; meta = mt;
            try { await withTimeout(db.ref().update(u), 60000); } catch (e) { meta = was; throw e; }
            await kput('doc', d ? { meta: mt, doc: d } : { meta: mt, doc: null });
            const keep = W && W.dirty ? W : null;
            W = null; applyDoc(d); W = keep || (d ? workFromDoc(d, false) : null);
            render();
        } catch (e) { alert('되돌리지 못했습니다: ' + e.message); }
    }
    // ───────────────────────── 월별 기록 (2026-12-15 사용자 요청: 매달 최신화한 자료를 남김) ─────────────────────────
    // 보는 동안은 이 화면의 레이어만 잠깐 바꿔 놓음(저장 없음). 다른 화면으로 가거나 [지금 자료로]를 누르면 돌아옴
    let view = null;         // {ym, live: 지금 문서, W: 하던 작업}
    function leaveView(quiet) {
        if (!view) return;
        const v = view; view = null;
        applyDoc(v.live); W = v.W;
        if (!quiet) render();
    }
    async function openHist() {
        const db = cloud();
        if (!db) { alert('클라우드에 연결되지 않았습니다.'); return; }
        let hm;
        try { setBusy('월별 기록 확인 중…'); hm = (await withTimeout(db.ref(ROOT + '/histMeta').once('value'), 15000)).val() || {}; }
        catch (e) { alert('월별 기록을 받지 못했습니다: ' + e.message); return; } finally { setBusy(null); }
        const live = view ? view.live : doc, cur = live ? live.ym : BASE_YM;
        if (live && !hm[live.ym] && meta) hm[live.ym] = { ym: live.ym, at: meta.at, by: meta.by, n: (meta.n && meta.n.in) || 0, file: meta.file, live: true };
        const l = Object.values(hm).filter(x => x && /^\d{4}-\d{2}$/.test(x.ym)).sort((a, b) => (a.ym < b.ym ? 1 : -1));
        if (!hm[BASE_YM]) l.push({ ym: BASE_YM, n: B.arr.length, file: '처음 들어 있던 원본', base: true });
        let old = $('crHist'); if (old) old.remove();
        const bk = document.createElement('div');
        bk.id = 'crHist'; bk.className = 'svm-backdrop';
        bk.innerHTML = `<div class="svm-card cr-hist"><div class="svm-head"><b><i class="fa-solid fa-clock-rotate-left"></i> 월별 기록</b><button type="button" class="svm-x" id="chX">×</button></div>
            <div class="svm-body"><div class="svm-note">달마다 마지막으로 올린 내용이 하나씩 남습니다. [보기]는 이 화면에서만 잠깐 바꿔 보여 주며, 다른 직원 화면과 저장된 자료는 바뀌지 않습니다.</div>
            <div class="ch-list">${l.map(x => `<div class="ch-row"><div><b>${esc(layerNameOf(x.ym))}</b>${x.ym === cur ? '<em>지금</em>' : ''}<small>${num(x.n)}개${x.at ? ` · ${esc(fmtAt(x.at))} ${esc(x.by || '')}` : ''}${x.file ? ` · ${esc(x.file)}` : ''}</small></div>
                ${x.ym === cur ? '' : `<button type="button" class="cr-btn" data-v="${x.ym}">보기</button>${x.base ? '' : `<button type="button" class="cr-btn ch-del" data-d="${x.ym}" title="이 달 기록 지우기"><i class="fa-solid fa-trash-can"></i></button>`}`}</div>`).join('')}</div></div></div>`;
        document.body.appendChild(bk);
        $('chX').onclick = () => bk.remove();
        bk.onclick = (e) => { if (e.target === bk) bk.remove(); };
        bk.querySelectorAll('[data-v]').forEach(b => { b.onclick = () => { bk.remove(); viewMonth(b.dataset.v, !hm[b.dataset.v]); }; });
        bk.querySelectorAll('[data-d]').forEach(b => { b.onclick = async () => {
            const ym = b.dataset.d;
            if (!confirm(`${layerNameOf(ym)} 기록을 지울까요?\n지우면 되살릴 수 없습니다. (지금 관망도 레이어와 유수율 부과량은 그대로입니다)`)) return;
            let by = ''; try { by = localStorage.getItem('last_surveyor_name') || ''; } catch (e) {}
            const u = {}; u[`${ROOT}/hist/${ym}`] = null; u[`${ROOT}/histMeta/${ym}`] = null;
            u[RECENT + '/' + db.ref(RECENT).push().key] = recentRow(by, new Date().toISOString(), `[부과량검토] 월별 기록 삭제: ${layerNameOf(ym)}`, layerNameOf(ym));
            try { await withTimeout(db.ref().update(u), 30000); if (view && view.ym === ym) leaveView(); bk.remove(); openHist(); } catch (e) { alert('지우지 못했습니다: ' + e.message); }
        }; });
    }
    async function viewMonth(ym, base) {
        try {
            let d = null;
            if (!base) {
                setBusy(`${layerNameOf(ym)} 받는 중…`);
                const s = (await withTimeout(cloud().ref(`${ROOT}/hist/${ym}`).once('value'), 30000)).val();
                if (!s) throw new Error('그 달 기록이 없습니다.');
                d = await unpack(s);
                if (!d || !d.use || d.use.length !== B.arr.length) throw new Error('원본 자료가 바뀌어 이 기록을 펼칠 수 없습니다.');
            }
            if (!on) return;
            closeFix(); setRect(false); picked.clear();
            const live = view ? view.live : doc, w = view ? view.W : W;
            if (W && W.dirty) { clearTimeout(saveT); await kput('draft', buildDoc(true)); }
            view = { ym, live, W: w }; W = null;
            applyDoc(d);
        } catch (e) { alert('기록을 열지 못했습니다: ' + e.message); } finally { setBusy(null); }
        render();
    }
    async function dropDraft() {
        if (!confirm('반영하지 않은 검토 내용을 버릴까요?\n(직접 고친 위치는 남아 있어 다음에 다시 적용됩니다)')) return;
        clearTimeout(saveT); await kput('draft', null); await kput('people', null);
        closeFix(); W = doc ? workFromDoc(doc, false) : null; render();
    }

    // ───────────────────────── 시작: 기기 보관 → 클라우드 (모든 화면 공통) ─────────────────────────
    async function onMeta(m) {
        if ((m ? m.ts : 0) === (meta ? meta.ts : 0)) { if (m) meta = m; return; }
        try {
            let d = null;
            if (m && !m.base) {
                const s = (await cloud().ref(ROOT + '/data').once('value')).val();
                if (!s) return;
                d = await unpack(s);
            }
            meta = m;
            await kput('doc', { meta: m, doc: d });
            leaveView(true);
            const keep = W && W.dirty ? W : null;
            closeFix(); W = null; applyDoc(d);
            W = keep || (d && on ? workFromDoc(d, false) : null);
            if (keep && d && keep.ym === d.ym) { const n = rebase(); if (on) toast(`${m.by || '다른 사람'}이(가) 올린 내용을 받았습니다${n ? ` · 내가 고친 ${num(n)}개는 그 위에 남겨 두었습니다` : ''}`); }
            render();
        } catch (e) { console.warn('[ChargeReview] 부과량 레이어 받기 실패:', e); }
    }
    let listening = false;
    async function init() {
        for (let i = 0; i < 600; i++) {
            const m = mm();
            if (m && m.gisDataLoaded && m.spatialIndexBilling && typeof window.gisProjectLatLngToNorm === 'function') break;
            await new Promise(r => setTimeout(r, 300));
        }
        if (!mm() || !mm().gisDataLoaded || !ensureBase()) return;
        const c = await kget('doc');
        if (c && c.meta) { meta = c.meta; if (c.doc) applyDoc(c.doc); }
        if (!doc) { tagItems(); mm().billingHidden = hid.size ? hid : null; renderLayerSub(); if (mm().gisCanvasLayer) mm().gisCanvasLayer.redraw(); }
        fixes = (await kget('fixes')) || {};
        ready = true;
        if (on) await openWork();
        for (let i = 0; i < 40 && !listening; i++) {
            const db = cloud();
            if (db) { listening = true; db.ref(ROOT + '/meta').on('value', (s) => onMeta(s.val()), () => { listening = false; }); break; }
            await new Promise(r => setTimeout(r, 1000));
        }
    }
    let ready = false, opened = false;
    async function openWork() {
        if (!ready) { render(); return; }
        if (!opened) {
            opened = true;
            pub = await kget('pub');
            const d = await kget('draft');
            if (d && d.use && d.use.length === B.arr.length) W = workFromDoc(d, true);
        }
        if (!W && doc) W = workFromDoc(doc, false);
        if (W) recheck();        // 반영한 뒤 블록경계가 바뀌었으면 다시 판정
        if (W && !tab) { const c = counts(); tab = ['rv', 'out', 'none', 'near'].find(k => c[k]) || 'rv'; }
        render();
    }
    function setView(v) {
        const want = v === 'CHARGE_REVIEW';
        if (want === on) return;
        on = want;
        document.body.classList.toggle('cr-mode', on);
        if (on) { ensurePanel(); openWork(); }
        else { leaveView(true); setRect(false); closeFix(); draw(); }
    }
    function escKey() {
        if (!on) return false;
        if (F && F.place) { F.place = false; syncPlace(); return true; }
        if (F) { closeFix(); return true; }
        if (rectOn) { setRect(false); return true; }
        if (picked.size) { picked.clear(); renderBulk(); renderList(); draw(); return true; }
        return false;
    }
    window.addEventListener('beforeunload', () => { if (W && W.dirty && saveT && !window.__deviceWiping) { clearTimeout(saveT); kput('draft', buildDoc(true)); } });

    // 관리자 '기초자료 관리'의 부과량 칸에서도 여기로 옴
    function openUpload(file) {
        const md = $('baseDataModal'); if (md) md.style.display = 'none';
        if (typeof window.switchMainView === 'function') window.switchMainView('CHARGE_REVIEW');
        openSetup(file);
    }
    // ───────────────────────── 유수율분석에만 올리기 (2026-12-23 사용자 요청) ─────────────────────────
    // 관리자 '기초자료 관리' 2-1번. 파일의 소블럭 칸 그대로 더해 유수율 부과량 한 달만 바꿈.
    // 관망도 레이어·블록경계·이 화면의 검토 내용(W, fixes, 보관한 칸 이름)은 읽지도 고치지도 않음
    const YF = [{ k: 'blk', n: '소블럭' }, { k: 'use', n: '사용량(부과량)' }];
    async function openYieldOnly(file) {
        if (!file) return;
        if (!/\.(xlsx|xlsm|xls|csv)$/i.test(file.name)) { alert('엑셀(.xlsx · .xls) 또는 .csv 파일을 골라 주세요.'); return; }
        const old = $('cyBox'); if (old) old.remove();
        const bk = document.createElement('div');
        bk.id = 'cyBox'; bk.className = 'svm-backdrop cy-back';
        bk.innerHTML = `<div class="svm-card cr-apply"><div class="svm-head"><b><i class="fa-solid fa-chart-line"></i> 유수율분석에만 올리기</b><button type="button" class="svm-x" id="cyX">×</button></div>
            <div class="svm-body"><div class="svm-note"><b>${esc(file.name)}</b><br>파일의 소블럭 그대로 더합니다. 관망도 지도와 1.부과량검토는 바뀌지 않습니다.</div><div id="cyMap"></div><div id="cyChk"></div>
            <div class="svm-row"><span class="svm-lbl">올리는 사람</span><input class="svm-input" id="cyBy" placeholder="이름"></div><div class="cs-msg" id="cyMsg"></div></div>
            <div class="svm-foot"><button type="button" class="svm-btn" id="cyNo">취소</button><button type="button" class="svm-btn" id="cyView" disabled title="클라우드에 올리지 않고 이 컴퓨터 화면에서만 확인">이 화면에서 먼저 보기</button><button type="button" class="svm-btn primary" id="cyGo" disabled>유수율에 올리기</button></div></div>`;
        document.body.appendChild(bk);
        try { $('cyBy').value = localStorage.getItem('last_surveyor_name') || ''; } catch (e) {}
        const live = () => document.body.contains(bk), say = (t, bad) => { if (live()) { $('cyMsg').textContent = t || ''; $('cyMsg').classList.toggle('bad', !!bad); } };
        let info = null, map = null, cs = null, rd = null, seq = 0, sending = false;
        const close = () => { if (sending) return; bk.remove(); if (rd) rd.end(); if (reader === rd) reader = null; };
        $('cyX').onclick = $('cyNo').onclick = close;
        const ready = (v) => { $('cyView').disabled = $('cyGo').disabled = !v; };
        const now = () => fileBlocks(cs, +$('cyDays').value || daysOf($('cyYm').value));
        const check = () => {
            const ym = $('cyYm').value, ok = !!cs && /^\d{4}-\d{2}$/.test(ym);
            ready(ok);
            if (!ok) { $('cyChk').innerHTML = ''; if (cs) say('기준 월을 골라 주세요.', true); return; }
            const k = checkOf(ym, now()), no = cs.filter(x => !wm(x[0])), n = no.reduce((t, x) => t + x[2], 0), u = no.reduce((t, x) => t + x[1], 0);
            const uc = map.no >= 0 ? useCols(info.cols, map.use, ym) : [];
            $('cyChk').innerHTML = `<div class="svm-note"><b>${esc(k.key)}</b> 사용분으로 들어갑니다.<br>${uc.length ? peopleTxt(uc) : '수용가번호 칸이 없어 수용가별 사용량은 저장하지 않습니다.'}</div>${checkHtml(k)}${n ? `<div class="cr-warn">소블럭이 빈 수용가가 ${num(n)}곳(${num(Math.round(u))}m³) 있습니다. 어느 블록에도 들어가지 않습니다.</div>` : ''}`;
        };
        const sum = async () => {
            const my = ++seq; cs = null; ready(false); $('cyChk').innerHTML = '';
            const miss = YF.filter(f => !(map[f.k] >= 0)).map(f => f.n);
            if (miss.length) { say(`${miss.join(', ')} 칸을 골라 주세요.`, true); return; }
            say('더하는 중…');
            try { const r = await rd.call('sums', info.sheet, map); if (my !== seq || !live()) return; cs = r; say(''); check(); }
            catch (e) { if (my === seq) say(e.message, true); }
        };
        const draw = () => {
            const kind = monthKinds(info.cols), ym = ymFrom(info.cols, map.use, file.name);
            $('cyMap').innerHTML = `<div class="cs-line">시트 <select class="svm-input" id="cySheet" style="width:auto">${info.sheets.map(x => `<option ${x === info.sheet ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select> <b>${num(info.count)}</b>줄</div>
                <div class="cs-grid">${YF.map(f => `<label class="cs-f"><span>${f.n}</span><select class="svm-input" data-y="${f.k}"><option value="-1">선택 안 함</option>${info.cols.map(c => `<option value="${c.i}" ${map[f.k] === c.i ? 'selected' : ''}>${colLet(c.i)}열 ${esc(c.h)}${kind.has(c.i) ? ` ${kind.get(c.i)}` : ''}</option>`).join('')}</select></label>`).join('')}</div>
                <div class="cs-line">기준 월 <input type="month" class="svm-input" id="cyYm" value="${ym}" style="width:150px"> 일평균 일수 <input type="number" class="svm-input" id="cyDays" min="1" max="62" value="${daysOf(ym)}" style="width:64px" title="검침 기간(전전월 16일~전월 15일) 일수"></div>`;
            $('cySheet').onchange = async () => { say('시트 읽는 중…'); ready(false); try { info = { ...info, ...(await rd.call('info', $('cySheet').value)) }; map = guessCols(info.cols); draw(); } catch (e) { say(e.message, true); } };
            $('cyMap').querySelectorAll('[data-y]').forEach(x => { x.onchange = () => { map[x.dataset.y] = +x.value; if (x.dataset.y === 'use') { const y = ymFrom(info.cols, map.use, file.name); if (y) { $('cyYm').value = y; $('cyDays').value = daysOf(y); } } sum(); }; });
            $('cyYm').onchange = () => { $('cyDays').value = daysOf($('cyYm').value); check(); };
            $('cyDays').onchange = check;
            sum();
        };
        const people = async () => (map.no >= 0 ? { ...(await rd.call('people', info.sheet, map, useCols(info.cols, map.use, $('cyYm').value))), file: file.name } : null);
        $('cyView').onclick = async () => {
            const key = chargeKey($('cyYm').value);
            ready(false); say('수용가별 사용량 정리 중…');
            try { window.BaseData.stageCharge(key, now(), file.name, await people()); } catch (e) { ready(true); say(e.message, true); return; }
            close(); toast(`${key} 부과량을 이 화면에 넣었습니다. 유수율분석에서 확인한 뒤 [부과량만 배포]를 누르면 모두에게 올라갑니다.`);
        };
        $('cyGo').onclick = async () => {
            const nm = S($('cyBy').value), key = chargeKey($('cyYm').value);
            if (!nm) { say('이름을 입력해 주세요.', true); return; }
            try { localStorage.setItem('last_surveyor_name', nm); } catch (e) {}
            sending = true; ready(false); say('유수율분석에 올리는 중…');
            try {
                window.BaseData.stageCharge(key, now(), file.name, await people());
                const r = await window.BaseData.deploy(['charge'], { noConfirm: true });
                sending = false;
                if (!r || !r.ok) throw new Error((r && r.err) || '클라우드에 저장하지 못했습니다.');
                close(); toast(`${key} 부과량을 유수율분석에 올렸습니다.`);
            } catch (e) { sending = false; ready(true); say(`올리지 못했습니다: ${e.message} (이 화면에만 들어가 있습니다)`, true); }
        };
        say('파일 읽는 중… (큰 파일은 10초 안팎)');
        try {
            const csv = /\.csv$/i.test(file.name), buf = await file.arrayBuffer();
            let got;
            try { rd = startReader(); got = await rd.call('open', buf, csv); }
            catch (e) { console.warn('[ChargeReview] 작업자 대신 화면에서 읽음:', e); rd = reader = directReader(); got = await rd.call('open', buf, csv); }
            if (!live()) { rd.end(); return; }
            if (!got.cols.length) { say('파일에서 칸 이름을 찾지 못했습니다.', true); return; }
            info = got; map = guessCols(info.cols); draw();
        } catch (e) { say(`파일을 읽지 못했습니다: ${e.message}`, true); }
    }
    function bindYieldOnly() {
        const inp = $('fileYieldInput'), dz = $('dropZoneYield');
        const go = (l) => { const f = [...(l || [])].filter(x => !/^~\$/.test(x.name)); if (inp) inp.value = ''; if (f.length > 1) alert('한 번에 한 달씩 올립니다. 첫 파일만 엽니다: ' + f[0].name); if (f[0]) openYieldOnly(f[0]); };
        if (inp) inp.addEventListener('change', () => go(inp.files));
        if (dz) ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); dz.classList.toggle('drag-active', /enter|over/.test(ev)); if (ev === 'drop') go(e.dataTransfer.files); }));
    }
    bindYieldOnly();

    // 원본 DB 형식 내보내기(origExport.js)용: 지금 레이어의 달과 원본에서 바뀐 칸
    function exportInfo() {
        if (!doc) return null;
        return { label: doc.ym.slice(2).replace('-', '.'), isNew: (it) => /^BIL-\d{12}/.test(it.id), changed: (it) => { const n = +String(it.id).slice(4) - 1; return Object.keys((B && B.ov.get(n)) || {}); } };
    }

    window.ChargeReview = { exportInfo, openUpload, openYieldOnly,
        setView, onMapClick, esc: escKey, keepPos, layerName, monthLabel: () => ymLabel(layerYm()),
        _t: { onMeta, roadOf, jibOf, keysOf, guessCols, useCols, ymFrom, daysOf, applyDoc, buildDoc, rowsFromDoc, counts, run, chargeBlocks, chargeCheck, chargeKey, exportShp, publishCharge, picked, setRect, startReader, loadPublic, openSetup, kget, kput, publish, undo, openHist, viewMonth, leaveView, blockLabels, state: () => ({ doc, meta, W, B, F, pub, fixes }), setTab: (t) => { tab = t; render(); } }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
