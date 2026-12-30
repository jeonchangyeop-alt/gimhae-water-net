/**
 * 김해관망관리 - 시설물 상세정보(레이어별) · 기본정보 수정(원본 비교) · 수정 이력
 *
 * - 상수관로(LM/LM2)·급수관로·밸브류·부과 수용가를 선택하면 레이어에 맞는 정보만 표시
 *   (관로: 용도코드 SAA, 관리번호, 소블록, 년도·관종·구경·연장·심도)
 * - '수정'으로 기본정보를 고치면 수정값과 원본값을 함께 보여주고, 수정자·메모·사진과 함께 이력으로 남김
 * - 수정 내용은 클라우드(Firebase)에 저장해 모든 직원·기기에서 같은 내용을 봄
 *   (실제 사이트: waterManager/facilityEdits, PC 테스트(localhost): waterManager/facilityEdits_dev)
 * - 인터넷이 끊겨도 기기에 먼저 저장하고, 연결되면 Firebase 가 자동으로 전송
 */
(function () {
    'use strict';

    const IS_DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const BASE = IS_DEV ? 'waterManager/facilityEdits_dev' : 'waterManager/facilityEdits';
    const LS_CURRENT = 'gis_edit_current_v1' + (IS_DEV ? '_dev' : '');
    const LS_LOCAL_HISTORY = 'gis_edit_local_history_v1' + (IS_DEV ? '_dev' : '');
    const MAX_PHOTOS = 5;
    // 4.현장조사 화면(body.survey-mode)에서 고친 속성·추가한 시설은 '현장조사 레이어'에 따로 둠 (2026-12-12 사용자 요청)
    //  · 속성: {BASE}/survey/edits/{fid} = { fields, at, by, count, layer, code, applied? }  → [기존 레이어에 반영] 때 current 로 옮김
    //  · 추가: added/{id}.sv = 1 (현장조사 화면에서만 보임) → 반영하면 sv 를 지움
    const LS_SV = 'gis_survey_edits_v1' + (IS_DEV ? '_dev' : '');
    const svMode = () => document.body.classList.contains('survey-mode');

    const esc = (s) => String(s === undefined || s === null ? '' : s)
        .replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

    // ───────────────────────── 레이어 판별 ─────────────────────────
    const LAYERS = {
        'LM2-': { key: 'pipesLm2', name: '상수관로(LM2)', kind: 'pipe' },
        'LM-': { key: 'pipesLm', name: '상수관로(LM)', kind: 'pipe' },
        'SP-': { key: 'servicePipes', name: '급수관로', kind: 'pipe' },
        'VLV-': { key: 'valves', name: '밸브류', kind: 'valve' },
        'BIL-': { key: 'billingConsumers', name: '부과 수용가', kind: 'consumer' }
    };
    // 현장에서 새로 추가한 시설물 (id 'ADD-…', 종류 f.t) → 원래 레이어에 속하게 표시
    const ADD_TYPES = {
        lm: { key: 'pipesLm', name: '상수관로', kind: 'pipe', geom: 'line', vis: 'pipesLm', added: true },
        sp: { key: 'servicePipes', name: '급수관로', kind: 'pipe', geom: 'line', vis: 'servicePipes', added: true },
        valve: { key: 'valves', name: '밸브류', kind: 'valveNew', geom: 'point', vis: 'valves', added: true },
        leak: { key: 'fieldLeaks', name: '누수지점', kind: 'leak', geom: 'point', vis: 'fieldLeaks', added: true },
        consumer: { key: 'billingConsumers', name: '부과 수용가', kind: 'consumerNew', geom: 'point', vis: 'billing', added: true }
    };
    // 그 밖의 레이어(LM2·정수·배수지·가압장·유량계·앞으로 들어올 레이어)는 종류 'g:레이어키' (2026-12-12)
    //  → map.js gisEditLayerOf 로 모양을 알아내 점은 점, 선은 선으로 저장. 관로 레이어(pipes…)는 관로 항목, 나머지는 명칭·비고
    function addTypeOf(t) {
        if (ADD_TYPES[t]) return ADD_TYPES[t];
        if (!t || !String(t).startsWith('g:')) return null;
        const key = String(t).slice(2);
        const e = window.gisEditLayerOf ? window.gisEditLayerOf(key) : null;
        if (!e || (e.geom !== 'point' && e.geom !== 'line')) return null;
        const kind = e.geom === 'line' ? (/^pipes/.test(key) ? 'pipe' : 'lineNew') : (key === 'reservoirs' ? 'resNew' : 'facNew');
        return (ADD_TYPES[t] = { key: e.data || key, name: e.name, kind, geom: e.geom, vis: key, added: true, generic: true });
    }
    const VALVE_TYPES = [
        { v: 'SA200', l: '제수변' }, { v: 'SA910', l: '제수변(원형)' }, { v: 'SA201', l: '역지밸브' },
        { v: 'SA119', l: '소화전' }, { v: 'SA203', l: '공기변' }, { v: 'SA202', l: '퇴수밸브' },
        { v: 'SA205', l: '안전밸브' }, { v: 'SA204', l: '감압변' }, { v: 'SA220', l: '밸브기타' }
    ];
    const valveTypeName = (cde) => (VALVE_TYPES.find(x => x.v === cde) || {}).l || '';

    function layerOf(f) {
        if (!f || !f.id) return null;
        const id = String(f.id);
        if (id.startsWith('ADD-')) return addTypeOf(f.t);
        for (const p of ['LM2-', 'LM-', 'SP-', 'VLV-', 'BIL-']) {
            if (id.startsWith(p)) return LAYERS[p];
        }
        return null;
    }

    // ───────────────────────── 레이어별 항목 ─────────────────────────
    const FIELDS = {
        pipe: [
            { key: 'year', label: '년도', type: 'text', placeholder: '예: 2008' },
            { key: 'mat', label: '관종', type: 'text', placeholder: '예: DCIP' },
            { key: 'dia', label: '구경', unit: 'mm', type: 'number' },
            { key: 'len', label: '연장', unit: 'm', type: 'number', step: '0.1' },
            { key: 'dep', label: '심도', unit: 'm', type: 'number', step: '0.1' }
        ],
        valve: [
            { key: 'year', label: '설치년도', type: 'text', placeholder: '예: 2008' },
            { key: 'dia', label: '구경', unit: 'mm', type: 'number' },
            { key: 'turn', label: '회전수', unit: '회', type: 'number' },
            { key: 'state', label: '개폐 상태', type: 'select', options: ['', '열림', '닫힘', '일부 열림'] }
        ],
        consumer: [
            { key: 'mno', label: '계량기번호', type: 'text' },
            { key: 'dia', label: '계량기 구경', unit: 'mm', type: 'number' },
            { key: 'cat', label: '업종', type: 'text' }
        ],
        // 현장 추가 전용
        valveNew: [
            { key: 'cde', label: '밸브 종류', type: 'select', options: VALVE_TYPES },
            { key: 'year', label: '설치년도', type: 'text', placeholder: '예: 2026' },
            { key: 'dia', label: '구경', unit: 'mm', type: 'number' },
            { key: 'turn', label: '회전수', unit: '회', type: 'number' },
            { key: 'state', label: '개폐 상태', type: 'select', options: ['', '열림', '닫힘', '일부 열림'] }
        ],
        leak: [
            { key: 'date', label: '발견일', type: 'date' },
            { key: 'part', label: '누수 부위', type: 'select', options: ['', '배수관(본관)', '급수관', '계량기', '밸브', '소화전', '기타'] },
            { key: 'cause', label: '누수 원인', type: 'select', options: ['', '관 파손', '이음부 이탈', '부식', '균열', '외부 충격', '기타'] },
            { key: 'mat', label: '관종', type: 'text', placeholder: '예: PE' },
            { key: 'dia', label: '구경', unit: 'mm', type: 'number' },
            { key: 'qty', label: '추정 누수량', unit: 'm³/일', type: 'number', step: '0.1' },
            { key: 'state', label: '복구 상태', type: 'select', options: ['미복구', '복구 완료'] },
            { key: 'rdate', label: '복구일', type: 'date' }
        ],
        // 일반 레이어 현장 추가 (2026-12-12)
        facNew: [
            { key: 'name', label: '명칭', type: 'text' },
            { key: 'year', label: '설치년도', type: 'text', placeholder: '예: 2026' },
            { key: 'memo', label: '비고', type: 'text' }
        ],
        resNew: [
            { key: 'cde', label: '구분', type: 'select', options: [{ v: 'SA114', l: '배수지' }, { v: 'SA113', l: '정수장' }] },
            { key: 'name', label: '명칭', type: 'text' },
            { key: 'year', label: '설치년도', type: 'text', placeholder: '예: 2026' },
            { key: 'memo', label: '비고', type: 'text' }
        ],
        lineNew: [
            { key: 'name', label: '명칭', type: 'text' },
            { key: 'len', label: '연장', unit: 'm', type: 'number', step: '0.1' },
            { key: 'memo', label: '비고', type: 'text' }
        ],
        consumerNew: [
            { key: 'name', label: '수용가명', type: 'text' },
            { key: 'cno', label: '수용가번호', type: 'text' },
            { key: 'mno', label: '계량기번호', type: 'text' },
            { key: 'dia', label: '계량기 구경', unit: 'mm', type: 'number' },
            { key: 'cat', label: '업종', type: 'text' }
        ]
    };
    const optVal = (o) => (typeof o === 'object' ? o.v : o);
    const optLabel = (o) => (typeof o === 'object' ? `${o.l} (${o.v})` : o);

    // ───────────────────────── 추가 속성 (data/gis_attrs.json, 최초 1회 로드) ─────────────────────────
    let attrs = null;
    let attrsPromise = null;
    function loadAttrs() {
        if (attrs) return Promise.resolve(attrs);
        if (!attrsPromise) {
            attrsPromise = window.DataFiles.get('gis_attrs.json')
                .then(r => (r.ok ? r.json() : {}))
                .then(j => (attrs = j || {}))
                .catch(() => (attrs = {}));
        }
        return attrsPromise;
    }
    function attrOf(f, layer) {
        if (!attrs || !layer) return {};
        const L = attrs[layer.key];
        if (!L || !L.r) return {};
        const n = parseInt(String(f.id).split('-').pop(), 10);
        const row = L.r[n - 1];
        if (!row) return {};
        const o = {};
        L.f.forEach((k, i) => { o[k] = row[i]; });
        return o;
    }

    // 관로 라벨 '년도/관종/Ø구경/L연장/D심도[/용도]' → 항목별 값
    function parsePipeLabel(lbl) {
        const s = String(lbl || '').split('/');
        const clean = (v, re) => String(v || '').replace(re, '').replace(/^-+$/, '').trim();
        return {
            year: clean(s[0], /^\s+/),
            mat: clean(s[1], /^\s+/),
            dia: clean(s[2], /^[ØøΦ¨ª\s]+/),
            len: clean(s[3], /^L/),
            dep: clean(s[4], /^D/)
        };
    }

    function originalValues(f, layer, at) {
        if (layer.added) {
            // 현장 추가 시설물의 '원본' = 처음 등록할 때 입력한 값
            const o = {};
            FIELDS[layer.kind].forEach(fd => { o[fd.key] = (f.init && f.init[fd.key] !== undefined) ? String(f.init[fd.key]) : ''; });
            return o;
        }
        if (layer.kind === 'pipe') {
            const p = parsePipeLabel(f.pip_lbl || at.lbl || '');
            return {
                year: p.year,
                mat: p.mat,
                dia: p.dia || (f.dia ? String(f.dia) : ''),
                len: p.len || (f.len ? String(f.len) : ''),
                dep: p.dep
            };
        }
        if (layer.kind === 'valve') {
            return {
                year: String(at.ist || '').slice(0, 4),
                dia: f.dia ? String(f.dia) : '',
                turn: f.turn !== undefined && f.turn !== null ? String(f.turn) : '',
                // 원본 개폐코드: OFF001 열림, OFF002 닫힘 (add_valve_state.py)
                state: f.off === 2 ? '닫힘' : (f.off === 1 ? '열림' : '')
            };
        }
        return { mno: f.mno || '', dia: f.dia ? String(f.dia) : '', cat: f.cat || '' };
    }

    function displayValue(field, v) {
        if (v === undefined || v === null || v === '') return '-';
        if (field.key === 'cde') return valveTypeName(v) ? `${valveTypeName(v)} (${v})` : String(v);
        if (field.key === 'year' && /^(1900|0000)$/.test(String(v))) return `${v} (미상)`;
        return field.unit ? `${v} ${field.unit}` : String(v);
    }

    // ───────────────────────── 저장소 (Firebase + 기기 보관) ─────────────────────────
    let current = {};
    try { current = JSON.parse(localStorage.getItem(LS_CURRENT) || '{}') || {}; } catch (e) { current = {}; }
    function saveLocalCurrent() {
        try { localStorage.setItem(LS_CURRENT, JSON.stringify(current)); } catch (e) {}
    }
    let svEdits = {};
    try { svEdits = JSON.parse(localStorage.getItem(LS_SV) || '{}') || {}; } catch (e) { svEdits = {}; }
    function saveLocalSv() { try { localStorage.setItem(LS_SV, JSON.stringify(svEdits)); } catch (e) {} }
    // 지금 화면에서 덧씌울 현장조사 수정값 (현장조사 화면 + 아직 반영 안 됨)
    function svFieldsOf(fid) {
        const r = svEdits[fid];
        return svMode() && r && !r.applied && r.fields && Object.keys(r.fields).length ? r.fields : null;
    }
    function getDb() {
        if (window.__facilityEditDb) return window.__facilityEditDb; // 테스트용 대체 저장소
        try {
            if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) return firebase.database();
        } catch (e) {}
        return null;
    }
    // ── 현장 추가 시설물: added/{id} = { t, lat,lng | c, auto, init, createdAt, createdBy, deleted? } ──
    const LS_ADDED = 'gis_added_v1' + (IS_DEV ? '_dev' : '');
    let addedRaw = {};
    try { addedRaw = JSON.parse(localStorage.getItem(LS_ADDED) || '{}') || {}; } catch (e) { addedRaw = {}; }
    let addedObjs = new Map();   // id → 지도용 객체 (삭제 포함)
    let addedActive = [];        // 지도에 그릴 목록 (삭제 제외)
    function saveLocalAdded() {
        try { localStorage.setItem(LS_ADDED, JSON.stringify(addedRaw)); } catch (e) {}
    }
    function bboxOf(cs) {
        let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
        cs.forEach(p => { a = Math.min(a, p[0]); b = Math.max(b, p[0]); c = Math.min(c, p[1]); d = Math.max(d, p[1]); });
        return [a, b, c, d];
    }
    function featureFromRec(id, rec) {
        const type = addTypeOf(rec.t);
        if (!type) return null;
        const prev = addedObjs.get(id);
        const f = prev || { id };
        Object.assign(f, {
            t: rec.t, auto: rec.auto || {}, init: rec.init || {}, createdAt: rec.createdAt, createdBy: rec.createdBy, sv: rec.sv ? 1 : 0,
            deleted: rec.deleted || null, _rec: rec, _added: true, _geom: type.geom, _vis: type.vis
        });
        if (type.geom === 'line') {
            const cs = (rec.c || []).map(p => [Number(p[0]), Number(p[1])]);
            f.coordinates = cs;
            if (typeof window.gisPreprojectCoords === 'function') f._normCoords = window.gisPreprojectCoords(cs);
            f._bb = cs.length ? bboxOf(cs) : null;
        } else {
            f.lat = Number(rec.lat); f.lng = Number(rec.lng);
            if (typeof window.gisProjectLatLngToNorm === 'function') {
                const n = window.gisProjectLatLngToNorm(f.lat, f.lng);
                f._nx = n[0]; f._ny = n[1];
            }
        }
        refreshAddedLook(f);
        return f;
    }
    // 수정값까지 반영한 지도 표시용 값(관경 색상·밸브 심볼·관로 라벨)
    function refreshAddedLook(f) {
        const layer = addTypeOf(f.t);
        const v = { ...originalValues(f, layer, {}), ...((current[f.id] && current[f.id].fields) || {}), ...(svFieldsOf(f.id) || {}) };
        f.dia = parseFloat(v.dia) || 0;
        if (layer.kind === 'valveNew') { f.cde = v.cde || 'SA200'; f._editCl = v.state === '닫힘'; }
        if (layer.kind === 'leak') f.state = v.state || '미복구';
        if (layer.kind === 'resNew') f.cde = v.cde || 'SA114';
        if (layer.kind === 'facNew' || layer.kind === 'resNew' || layer.kind === 'lineNew') f.name = v.name || '';
        if (layer.kind === 'pipe') {
            f.pip_lbl = `${v.year || ''}/${v.mat || ''}/Ø${v.dia || ''}/L${v.len || ''}/D${v.dep || ''}`;
            delete f._editLbl;
        }
    }
    // 편집 세션(js/editSession.js): 저장 전 추가(pendingAdds)·저장 전 위치 변경(addedPatch)·저장 전 속성(currentOverlay)을 기기 쪽에만 덧씌움
    const pendingAdds = {};      // id → { t, lat,lng | c, auto, init }
    const addedPatch = {};       // id → { lat,lng | c | deleted }
    const currentOverlay = {};   // fid → current 기록
    function rebuildAdded() {
        const next = new Map();
        const ids = new Set([...Object.keys(addedRaw || {}), ...Object.keys(pendingAdds)]);
        ids.forEach(id => {
            const base = addedRaw[id] || pendingAdds[id];
            const rec = addedPatch[id] ? { ...base, ...addedPatch[id] } : base;
            const f = featureFromRec(id, rec);
            if (f) { f._pending = !addedRaw[id] && !!pendingAdds[id]; next.set(id, f); }
        });
        addedObjs = next;
        addedActive = [...next.values()].filter(f => !f.deleted);
        const cnt = document.getElementById('cntLayer_fieldLeaks');
        if (cnt) cnt.textContent = addedActive.filter(f => f.t === 'leak').length.toLocaleString();
        redrawMap();
    }

    // 상세창이 지금도 이 시설물을 보여 주고 있는지 (관리 기록·블록 정보 등으로 바뀌었으면 false)
    function ownsPanel(f) {
        const c = document.getElementById('facilityDetailContent');
        return !!(c && f && c.dataset.owner === 'fe:' + f.id);
    }

    let listening = false;
    // 수용가 조사 칸(js/consumerSurvey.js)에 쓰는 중이면 다른 사람이 저장해도 상세창을 다시 그리지 않음 (칸을 벗어난 뒤에 그림)
    function typingSurvey() {
        const a = document.activeElement;
        if (!a || !a.closest || !a.closest('#facilityDetailContent .cs-form')) return false;
        if (!a._feLate) { a._feLate = true; a.addEventListener('blur', () => { a._feLate = false; setTimeout(() => { if (selected && ownsPanel(selected) && !typingSurvey()) renderDetail(selected); }, 250); }, { once: true }); }
        return true;
    }
    function listen() {
        if (listening) return;
        const db = getDb();
        if (!db) return;
        listening = true;
        db.ref(BASE + '/current').on('value', (snap) => {
            current = snap.val() || {};
            saveLocalCurrent();
            Object.assign(current, currentOverlay);   // 저장 전 편집(편집 세션)은 계속 보이게
            applyAllToMap();
            if (selected && !selected._draft && ownsPanel(selected) && !typingSurvey()) {
                renderDetail(selected);
                updateHistoryBadge(selected);
            }
        }, () => { listening = false; });
        db.ref(BASE + '/survey/edits').on('value', (snap) => {
            svEdits = snap.val() || {};
            saveLocalSv();
            applyAllToMap();
            if (selected && !selected._draft && ownsPanel(selected) && !typingSurvey()) renderDetail(selected);
            document.dispatchEvent(new CustomEvent('survey-layer-change'));
        });
        db.ref(BASE + '/added').on('value', (snap) => {
            addedRaw = snap.val() || {};
            saveLocalAdded();
            rebuildAdded();
            if (selected && selected._added && !selected._draft) {
                const f = addedObjs.get(selected.id);
                if (f && ownsPanel(selected)) { selected = f; renderDetail(f); }
            }
        });
    }
    // Firebase 초기화가 늦을 수 있어 몇 번 재시도
    let listenTries = 0;
    const listenTimer = setInterval(() => {
        listen();
        if (listening || ++listenTries > 30) clearInterval(listenTimer);
    }, 1000);

    function localHistory() {
        try { return JSON.parse(localStorage.getItem(LS_LOCAL_HISTORY) || '{}') || {}; } catch (e) { return {}; }
    }
    function saveLocalHistory(h) {
        try { localStorage.setItem(LS_LOCAL_HISTORY, JSON.stringify(h)); } catch (e) {}
    }

    function withTimeout(p, ms) {
        return Promise.race([p.then(() => 'ok'), new Promise(r => setTimeout(() => r('timeout'), ms))]);
    }

    async function blobToDataUrl(blob) {
        return new Promise((resolve) => {
            const fr = new FileReader();
            fr.onload = () => resolve(fr.result);
            fr.onerror = () => resolve(null);
            fr.readAsDataURL(blob);
        });
    }

    // ───────────────────────── 지도 라벨 반영 ─────────────────────────
    let idIndex = null;
    function itemById(id) {
        if (String(id).startsWith('ADD-')) return addedObjs.get(id) || null;
        const gis = (window.mapManager && window.mapManager.gisData) || window.GIMHAE_GIS_DATA;
        if (!gis) return null;
        if (!idIndex) {
            idIndex = new Map();
            ['pipesLm', 'pipesLm2', 'servicePipes', 'valves'].forEach(k => {
                (gis[k] || []).forEach(it => idIndex.set(it.id, it));
            });
        }
        return idIndex.get(id) || null;
    }
    function effectiveValues(f, layer, at) {
        const orig = originalValues(f, layer, at);
        const ed = (current[f.id] && current[f.id].fields) || {};
        const base = { ...orig, ...ed };                 // 기존 레이어 값 (원본 + 반영된 수정)
        const sv = svFieldsOf(f.id) || {};               // 현장조사 레이어 값 (반영 전)
        return { orig, eff: { ...base, ...sv }, edited: ed, base, sv };
    }
    function applyToMap(fid, redraw = true) {
        const it = itemById(fid);
        if (!it) return;
        if (it._added) {
            refreshAddedLook(it);
            if (redraw) redrawMap();
            return;
        }
        const layer = layerOf(it);
        // 밸브: 개폐 상태를 고치면 지도 심볼(닫힘 = 빨강 채움)도 바로 바뀜
        const svf = svFieldsOf(fid);
        if (layer && layer.kind === 'valve') {
            const st = (svf && svf.state) || (current[fid] && current[fid].fields && current[fid].fields.state);
            if (st === '닫힘') it._editCl = true;
            else if (st === '열림') it._editCl = false;
            else delete it._editCl;
            if (redraw) redrawMap();
            return;
        }
        if (!layer || layer.kind !== 'pipe' || !it.pip_lbl) return;
        const ed = { ...((current[fid] && current[fid].fields) || {}), ...(svf || {}) };
        if (ed && Object.keys(ed).length) {
            const v = { ...originalValues(it, layer, {}), ...ed };
            it._editLbl = `${v.year}/${v.mat}/Ø${v.dia}/L${v.len}/D${v.dep}`;
        } else {
            delete it._editLbl;
        }
        if (redraw) redrawMap();
    }
    let redrawTimer = null;
    function redrawMap() {
        if (redrawTimer) return;
        redrawTimer = setTimeout(() => {
            redrawTimer = null;
            const mm = window.mapManager;
            if (mm && mm.gisCanvasLayer) mm.gisCanvasLayer.redraw();
        }, 50);
    }
    // 관망 자료가 뒤늦게 온 뒤(js/gisPack.js) 저장된 수정 내용을 지도에 다시 반영
    document.addEventListener('gis-data-ready', () => { idIndex = null; applyAllToMap(); });
    function applyAllToMap() {
        new Set([...Object.keys(current), ...Object.keys(svEdits)]).forEach(fid => applyToMap(fid, false));
        redrawMap();
    }

    // ───────────────────────── 화면 ─────────────────────────
    let selected = null;
    let editMode = false;

    function midPoint(f) {
        if (!isNaN(parseFloat(f.lat)) && !isNaN(parseFloat(f.lng))) return [parseFloat(f.lat), parseFloat(f.lng)];
        const cs = f.brk && window.gisLongPart ? window.gisLongPart(f) : f.coordinates || f.c;
        if (cs && cs.length) {
            const m = cs[Math.floor(cs.length / 2)];
            if (cs.length >= 2 && cs.length % 2 === 0) {
                const a = cs[cs.length / 2 - 1], b = cs[cs.length / 2];
                return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            }
            return [m[0], m[1]];
        }
        return null;
    }

    function subBlockOf(f, layer) {
        if (layer.added && f.auto && f.auto.blk) return f.auto.blk;
        if (f._g === 3) return f.blk || '-';   // 주소를 못 찾아 김해시청에 모아 둔 수용가는 그 자리 블록이 아님
        const mm = window.mapManager;
        const p = midPoint(f);
        if (mm && p && typeof mm.findContainingBlock === 'function') {
            const b = mm.findContainingBlock(p[0], p[1]);
            if (b) return b;
        }
        return (layer.kind === 'consumer' && f.blk) ? f.blk : '-';
    }

    function headerInfo(f, layer, at) {
        if (layer.added) {
            const v = { ...originalValues(f, layer, at), ...((current[f.id] && current[f.id].fields) || {}) };
            if (layer.kind === 'valveNew') return { code: v.cde || '-', codeName: valveTypeName(v.cde) };
            if (layer.kind === 'leak') return { code: '누수지점', codeName: v.state || '' };
            if (layer.kind === 'consumerNew') return { code: v.cat || '수용가', codeName: v.name || '' };
            if (layer.kind === 'resNew') return { code: v.cde === 'SA113' ? '정수장' : '배수지', codeName: v.name || '' };
            if (layer.kind === 'facNew' || layer.kind === 'lineNew') return { code: layer.name, codeName: v.name || '' };
            return { code: layer.name, codeName: v.dia ? `Ø${v.dia}` : '' };
        }
        if (layer.kind === 'pipe') {
            const code = at.saa || '';
            const names = (attrs && attrs.saaNames) || {};
            return { code: code || '-', codeName: names[code] || '' };
        }
        if (layer.kind === 'valve') return { code: f.cde || '-', codeName: f.cat || '' };
        return { code: f.cat || '부과 수용가', codeName: f.cls && f.cls !== '정상' ? f.cls : '' };
    }

    function formatTime(iso) {
        if (!iso) return '-';
        const d = new Date(iso);
        if (isNaN(d)) return String(iso);
        const p = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
    }

    // ───────────────────────── 현장 추가 시설물: 자동 기입 정보 ─────────────────────────
    function pipeInfo(p, dist) {
        const layer = layerOf(p);
        if (!layer) return null;
        const at = attrOf(p, layer);
        const v = effectiveValues(p, layer, at).eff;
        const saa = at.saa || '';
        const names = (attrs && attrs.saaNames) || {};
        return {
            id: String(p.id), layer: layer.name, ftr: at.ftr ? String(at.ftr) : '',
            saa: String(saa), saaName: names[saa] || '',
            year: String(v.year || ''), mat: String(v.mat || ''), dia: String(v.dia || ''), dep: String(v.dep || ''),
            dist: dist !== undefined && dist !== null ? Math.round(dist * 10) / 10 : null
        };
    }
    function pipeText(n) {
        if (!n) return '-';
        const spec = [n.year, n.mat, n.dia ? 'Ø' + n.dia : ''].filter(Boolean).join(' ');
        return `${n.layer} ${n.ftr || n.id}${n.saaName ? ' · ' + n.saaName : ''}${spec ? ' · ' + spec : ''}${n.dist !== null && n.dist !== undefined ? ` (${n.dist}m)` : ''}`;
    }
    function addrText(a) {
        if (!a) return '-';
        if (a.addrPending) return '주소 찾는 중…';
        const parts = [];
        if (a.road) parts.push(esc(a.road));
        if (a.parcel) parts.push(`<span class="fe-sub">${esc(a.parcel)}</span>`);
        if (!a.road && a.nearRoad) parts.push(`<span class="fe-sub">인근 건물 ${esc(a.nearRoad)}</span>`);
        return parts.length ? parts.join('<br>') : '주소 없음';
    }
    function addedAutoHtml(f, layer) {
        const a = f.auto || {};
        let h = `
                <div class="fe-item fe-span2 fe-auto">
                    <span class="fe-label">주소 <span class="fe-auto-badge">자동</span></span>
                    <span class="fe-val fe-val-sm" id="feAutoAddr">${addrText(a)}</span>
                </div>`;
        if (layer.geom === 'line') {
            h += `
                <div class="fe-item fe-span2 fe-auto">
                    <span class="fe-label">시점 연결 <span class="fe-auto-badge">자동</span></span>
                    <span class="fe-val fe-val-sm">${esc(a.start ? pipeText(a.start) : '연결 없음')}</span>
                </div>
                <div class="fe-item fe-span2 fe-auto">
                    <span class="fe-label">종점 연결 <span class="fe-auto-badge">자동</span></span>
                    <span class="fe-val fe-val-sm">${esc(a.end ? pipeText(a.end) : '연결 없음')}</span>
                </div>`;
        } else {
            h += `
                <div class="fe-item fe-span2 fe-auto">
                    <span class="fe-label">인근 관로 <span class="fe-auto-badge">자동</span></span>
                    <span class="fe-val fe-val-sm">${esc(a.near ? pipeText(a.near) : '30m 안에 관로 없음')}</span>
                </div>`;
        }
        return h;
    }
    function refreshDraftAddress(f) {
        if (selected !== f) return;
        const el = document.getElementById('feAutoAddr');
        if (el) el.innerHTML = addrText(f.auto);
    }
    function facilityTypeOf(f) {
        if (!f || !f._added) return null;
        const g = addTypeOf(f.t);
        if (g && g.generic) {
            if (g.kind === 'pipe') return 'PIPE';
            const e = window.gisEditLayerOf ? window.gisEditLayerOf(g.vis) : null;
            return (e && e.ftype) || (g.geom === 'line' ? 'LINE' : 'FACILITY');
        }
        return { valve: 'VALVE', leak: 'LEAK', consumer: 'CONSUMER' }[f.t] || 'PIPE';
    }

    function renderDetail(f) {
        const container = document.getElementById('facilityDetailContent');
        const layer = layerOf(f);
        if (!container || !layer) return;
        container.dataset.owner = 'fe:' + f.id; // 다른 창(관리 기록·블록 등)이 덮어쓰면 클라우드 갱신 때 다시 그리지 않음
        const at = attrOf(f, layer);
        const { orig, eff, edited, base, sv } = effectiveValues(f, layer, at);
        const head = headerInfo(f, layer, at);
        const cur = current[f.id];
        const svRec = svFieldsOf(f.id) ? svEdits[f.id] : null;
        const p = midPoint(f);
        const fields = FIELDS[layer.kind];
        const title = layer.kind === 'consumer' ? (f.name || '수용가') : '';

        const idText = at.ftr ? `${at.ftr}` : '';
        const fieldHtml = fields.map(fd => {
            const isEdited = !f._draft && Object.prototype.hasOwnProperty.call(edited, fd.key) && String(edited[fd.key]) !== String(orig[fd.key]);
            const isSv = !f._draft && Object.prototype.hasOwnProperty.call(sv, fd.key) && String(sv[fd.key]) !== String(base[fd.key]);
            let valHtml;
            if (editMode) {
                if (fd.type === 'select') {
                    valHtml = `<select class="fe-input" data-key="${fd.key}">${fd.options.map(o => `<option value="${esc(optVal(o))}" ${String(eff[fd.key]) === optVal(o) ? 'selected' : ''}>${optVal(o) ? esc(optLabel(o)) : '선택 안 함'}</option>`).join('')}</select>`;
                } else {
                    const tp = fd.type === 'number' ? 'number' : (fd.type === 'date' ? 'date' : 'text');
                    valHtml = `<input class="fe-input" data-key="${fd.key}" type="${tp}" ${fd.step ? `step="${fd.step}"` : ''} inputmode="${fd.type === 'number' ? 'decimal' : 'text'}" value="${esc(eff[fd.key])}" placeholder="${esc(fd.placeholder || '')}">`;
                }
            } else {
                valHtml = `<span class="fe-val">${esc(displayValue(fd, eff[fd.key]))}</span>`;
            }
            return `
                <div class="fe-item ${isEdited || isSv ? 'edited' : ''} ${isSv ? 'sv-edited' : ''}">
                    <span class="fe-label">${esc(fd.label)}${fd.unit && editMode ? ` (${fd.unit})` : ''}${isSv ? ' <span class="fe-sv-badge">조사 수정</span>' : isEdited ? ' <span class="fe-edited-badge">수정</span>' : ''}</span>
                    ${valHtml}
                    ${isSv ? `<span class="fe-orig">기존 레이어 ${esc(displayValue(fd, base[fd.key]))}</span>` : isEdited ? `<span class="fe-orig">원본 ${esc(displayValue(fd, orig[fd.key]))}</span>` : ''}
                </div>`;
        }).join('');

        container.innerHTML = `
            <div class="fe-head">
                <div class="fe-head-row">
                    <span class="fe-layer-tag">${esc(layer.name)}</span>
                    ${layer.added ? `<span class="fe-new-tag">${f._draft ? '신규 등록' : f._pending ? '저장 전' : f.sv ? '현장조사 추가 · 반영 전' : '현장 추가'}</span>` : ''}
                    ${svRec ? '<span class="fe-sv-tag" title="4.현장조사에서 고친 값입니다. 현장조사 레이어 창의 [기존 레이어에 반영]으로 관망도에 넣습니다.">현장조사 수정 · 반영 전</span>' : ''}
                    <span class="fe-code">${esc(head.code)}</span>
                    ${head.codeName ? `<span class="fe-code-name">${esc(head.codeName)}</span>` : ''}
                </div>
                <div class="fe-actions">
                    ${p ? `<button type="button" class="fe-btn fe-btn-rv" id="feBtnRoadview" title="이 위치 로드뷰"><i class="fa-solid fa-street-view"></i></button>` : ''}
                    ${f._draft ? `<button type="button" class="fe-btn fe-btn-cancel" id="feBtnDraftCancel"><i class="fa-solid fa-xmark"></i> 등록 취소</button>` : `
                    ${layer.added && !editMode ? `<button type="button" class="fe-btn fe-btn-del" id="feBtnDelete" title="현장 추가 시설물 삭제"><i class="fa-solid fa-trash-can"></i></button>` : ''}
                    <button type="button" class="fe-btn ${editMode ? 'fe-btn-cancel' : 'fe-btn-edit'}" id="feBtnEdit">
                        <i class="fa-solid ${editMode ? 'fa-xmark' : 'fa-pen-to-square'}"></i> ${editMode ? '수정 취소' : '수정'}
                    </button>`}
                </div>
            </div>
            ${title ? `<div class="fe-title">${esc(title)}</div>` : ''}
            <div class="fe-grid">
                <div class="fe-item">
                    <span class="fe-label">관리번호</span>
                    <span class="fe-val">${esc(idText || f.id)}${idText ? ` <small class="fe-sub">${esc(f.id)}</small>` : ''}</span>
                </div>
                <div class="fe-item">
                    <span class="fe-label">소블록</span>
                    <span class="fe-val">${esc(subBlockOf(f, layer))}</span>
                </div>
                ${layer.kind === 'consumer' ? `
                <div class="fe-item">
                    <span class="fe-label">수용가번호</span>
                    <span class="fe-val">${esc(f.cno || '-')}</span>
                </div>
                <div class="fe-item">
                    <span class="fe-label">일평균 사용량</span>
                    <span class="fe-val">${f.day !== undefined ? esc(Number(f.day).toLocaleString()) + ' m³/일' : '-'}</span>
                </div>` : ''}
                ${layer.added ? addedAutoHtml(f, layer) : ''}
                ${fieldHtml}
                ${layer.kind === 'consumer' && (f.addr || f.oaddr) ? `
                <div class="fe-item fe-span2">
                    <span class="fe-label">주소</span>
                    <span class="fe-val fe-val-sm">${esc(f.addr || f.oaddr)}</span>
                </div>` : ''}
            </div>
            ${layer.added && !f._draft ? `
            <div class="fe-last"><i class="fa-solid fa-circle-plus"></i> 현장 등록 ${esc(formatTime(f.createdAt))} · ${esc(f.createdBy || '-')}</div>` : ''}
            ${cur && cur.at ? `
            <div class="fe-last">
                <i class="fa-solid fa-clock-rotate-left"></i>
                최근 수정 ${esc(formatTime(cur.at))} · ${esc(cur.by || '-')}
                <button type="button" class="fe-link" id="feBtnShowHistory">수정 이력 ${cur.count ? `(${cur.count})` : ''} 보기</button>
            </div>` : ''}
            ${svRec ? `<div class="fe-last fe-sv-last"><i class="fa-solid fa-clipboard-check"></i> 현장조사 수정 ${esc(formatTime(svRec.at))} · ${esc(svRec.by || '-')} · 관망도(기존 레이어)에는 아직 반영 안 됨</div>` : ''}
            ${editMode && svMode() && !f.sv && !f._draft ? `<div class="fe-hint fe-sv-hint"><i class="fa-solid fa-clipboard-check"></i> 현장조사 화면에서 고친 값은 <b>현장조사 레이어</b>에 따로 저장됩니다. 관망도에는 [기존 레이어에 반영] 때 들어갑니다.</div>` : ''}
            ${f._draft ? `<div class="fe-hint"><i class="fa-solid fa-circle-info"></i> 주소·소블록·인근 관로는 자동으로 들어갔습니다. 나머지 값을 확인한 뒤 아래에 <b>등록자</b>를 적고 <b>신규 등록 저장</b>을 누르세요.</div>`
                : editMode ? `<div class="fe-hint"><i class="fa-solid fa-circle-info"></i> 값을 고친 뒤 아래 <b>수정 내용 저장</b>을 누르세요. 원본 값은 그대로 보관됩니다.</div>` : ''}
        `;
        // 조사항목 상태 (미조사/조사완료/조사불가) - js/surveyTargets.js
        if (window.SurveyTargets) {
            const sv = window.SurveyTargets.panelHtml(f);
            if (sv) container.insertAdjacentHTML('afterbegin', sv);
            window.SurveyTargets.bindPanel(f);
        }
        // 소화전(SA119)·부과 수용가: V-World 지형 표고 (map.js facilityElev). 주소 못 찾아 김해시청에 모아 둔 수용가(_g 3)는 뺌
        if ((f.cde === 'SA119' || (layer.kind === 'consumer' && f._g !== 3)) && f.lat && window.mapManager && window.mapManager.facilityElev) {
            window.mapManager.facilityElev(f).then(el => {
                const box = document.querySelector('#facilityDetailContent .fe-grid');
                if (el === undefined || !box || box.querySelector('.fe-hyd-elev') || selected !== f) return;
                box.insertAdjacentHTML('beforeend', `<div class="fe-item fe-hyd-elev"><span class="fe-label">표고</span><span class="fe-val">EL. ${el.toFixed(1)} m <small class="fe-sub">지반 표고 · V-World</small></span></div>`);
            });
        }
        // 감압밸브(SA204): 원본 전단·후단·설정 수압 (data/prv_press.json)
        if (f.cde === 'SA204' && window.mapManager && window.mapManager.ensurePrvPress) {
            window.mapManager.ensurePrvPress().then(tbl => {
                const pr = tbl && tbl[f.id];
                const box = document.querySelector('#facilityDetailContent .fe-grid');
                if (!box || box.querySelector('.fe-prv-press') || selected !== f) return;
                const v = (x) => (x === null || x === undefined ? '-' : x);
                box.insertAdjacentHTML('beforeend', pr
                    ? `<div class="fe-item fe-prv-press"><span class="fe-label">전단 수압</span><span class="fe-val">${v(pr[0])}</span></div><div class="fe-item fe-prv-press"><span class="fe-label">후단 수압</span><span class="fe-val">${v(pr[1])}</span></div>${pr[2] ? `<div class="fe-item fe-prv-press"><span class="fe-label">설정 수압</span><span class="fe-val">${pr[2]}</span></div>` : ''}`
                    : `<div class="fe-item fe-prv-press fe-span2"><span class="fe-label">전단·후단 수압</span><span class="fe-val fe-sub">원본 자료에 값 없음</span></div>`);
            });
        }
        // 관리 등록 (누수·불용관·관망도보완) - js/netManage.js
        if (window.NetManage && !f._draft) {
            const nm = window.NetManage.panelHtml(f);
            if (nm) container.insertAdjacentHTML('beforeend', nm);
            window.NetManage.bindPanel(f);
        }

        const btnEdit = document.getElementById('feBtnEdit');
        if (btnEdit) btnEdit.onclick = () => { editMode = !editMode; renderDetail(f); };
        const btnDraftCancel = document.getElementById('feBtnDraftCancel');
        if (btnDraftCancel) btnDraftCancel.onclick = () => cancelDraft();
        const btnDel = document.getElementById('feBtnDelete');
        if (btnDel) btnDel.onclick = () => deleteAdded(f);
        const btnRv = document.getElementById('feBtnRoadview');
        if (btnRv && p) btnRv.onclick = () => window.mapManager && window.mapManager.openRoadview(p[0], p[1], layer.name);
        const btnHist = document.getElementById('feBtnShowHistory');
        if (btnHist) btnHist.onclick = () => { if (typeof window.switchTab === 'function') window.switchTab('historyTab'); else renderHistory(f); };
    }

    // 하단 입력칸: 수정자 · 수정 사유(메모) · 사진 만
    function setupBottom(f) {
        const sec = document.getElementById('surveySectionForm');
        if (!sec) return;
        sec.style.display = 'block';
        const title = document.getElementById('surveySectionTitle');
        const isDraft = !!f._draft;
        if (title) title.textContent = isDraft ? '등록 기록 (등록자 · 메모 · 사진)' : (document.body.classList.contains('sv-ph-on') ? '수정 기록 (수정자 · 메모)' : '수정 기록 (수정자 · 메모 · 사진)');
        const dyn = document.getElementById('dynamicSurveyFields');
        if (dyn) dyn.innerHTML = '';
        const surveyor = document.getElementById('inputSurveyor');
        if (surveyor) {
            const lbl = surveyor.closest('.form-group') && surveyor.closest('.form-group').querySelector('.form-label');
            if (lbl) lbl.textContent = isDraft ? '등록자' : '수정자';
            surveyor.value = localStorage.getItem('last_surveyor_name') || surveyor.value || '';
            surveyor.placeholder = isDraft ? '등록자 이름' : '수정자 이름';
        }
        const memo = document.getElementById('inputSurveyMemo');
        if (memo) {
            const lbl = memo.closest('.form-group') && memo.closest('.form-group').querySelector('.form-label');
            if (lbl) lbl.textContent = isDraft ? '현장 메모' : '수정 사유 / 메모';
            memo.placeholder = isDraft ? '예: 도로 굴착 중 미등록 제수변 발견' : '예: 현장 확인 결과 구경 150 확인';
        }
        const btn = document.getElementById('btnSaveSurvey');
        if (btn) btn.innerHTML = isDraft ? '<i class="fa-solid fa-check"></i> 신규 등록 저장' : '<i class="fa-solid fa-check"></i> 수정 내용 저장';
    }

    // 일반(기존) 화면으로 돌아갈 때 하단 입력칸 문구 원래대로
    function restoreBottomLabels() {
        const surveyor = document.getElementById('inputSurveyor');
        if (surveyor) {
            const lbl = surveyor.closest('.form-group') && surveyor.closest('.form-group').querySelector('.form-label');
            if (lbl) lbl.textContent = '조사자 성명';
        }
        const memo = document.getElementById('inputSurveyMemo');
        if (memo) {
            const lbl = memo.closest('.form-group') && memo.closest('.form-group').querySelector('.form-label');
            if (lbl) lbl.textContent = '현장 특이사항 / 메모';
        }
        const btn = document.getElementById('btnSaveSurvey');
        if (btn) btn.innerHTML = '<i class="fa-solid fa-check"></i> 현장조사 완료 (기기 즉시 저장)';
    }

    function updateHistoryBadge(f) {
        const badge = document.getElementById('historyCountBadge');
        if (!badge) return;
        const cur = f && current[f.id];
        const local = f ? (localHistory()[f.id] || []) : [];
        badge.textContent = cur && cur.count ? cur.count : local.length;
    }

    async function show(f) {
        if (selected && selected._draft && selected !== f && window.FieldAdd) window.FieldAdd.onDraftCancelled();
        selected = f;
        editMode = !!f._draft;
        listen();
        await loadAttrs();
        if (selected !== f) return;
        renderDetail(f);
        setupBottom(f);
        updateHistoryBadge(f);
        const histPane = document.getElementById('historyTab');
        if (histPane && histPane.style.display !== 'none') renderHistory(f);
    }

    // 저장: 위쪽에서 고친 값 + 하단 수정자·메모·사진
    async function saveFromForm() {
        const f = selected;
        if (!f) return;
        if (f._draft) return saveDraft(f);
        const layer = layerOf(f);
        const at = attrOf(f, layer);
        const { orig, eff } = effectiveValues(f, layer, at);
        const changes = {};
        if (editMode) {
            document.querySelectorAll('#facilityDetailContent .fe-input').forEach(inp => {
                const k = inp.dataset.key;
                const v = String(inp.value || '').trim();
                if (v !== String(eff[k] || '')) changes[k] = { from: String(eff[k] || ''), to: v, orig: String(orig[k] || '') };
            });
        }
        const by = (document.getElementById('inputSurveyor')?.value || '').trim();
        const memo = (document.getElementById('inputSurveyMemo')?.value || '').trim();
        const photos = (window.__getCurrentPhotos && window.__getCurrentPhotos()) || [];

        if (!Object.keys(changes).length && !memo && !photos.length) {
            alert(editMode ? '바뀐 값이 없습니다. 값을 고치거나 메모·사진을 추가해 주세요.' : '먼저 [수정]을 눌러 값을 고치거나, 메모·사진을 입력해 주세요.');
            return;
        }
        {
        const fid = f.id;
        // 저장 전에 추가한 객체: 처음 값(init)을 바로 고침 (편집을 끌 때 함께 저장)
        if (f._pending) {
            const nv = {};
            Object.keys(changes).forEach(k => { nv[k] = changes[k].to; });
            patchPending(fid, { init: { ...(pendingAdds[fid].init || {}), ...nv } });
            editMode = false;
            const nf = addedObjs.get(fid);
            if (nf) { selected = nf; renderDetail(nf); }
            return;
        }
        // 편집 세션 중인 레이어: 모아 두었다가 편집을 끌 때 반영
        const lk = layerKeyOf(f);
        if (window.EditSession && window.EditSession.isOn(lk) && Object.keys(changes).length) {
            const nv = {};
            Object.keys(changes).forEach(k => { nv[k] = changes[k].to; });
            queueAttrs([f], nv, memo);
            editMode = false;
            renderDetail(f);
            if (window.QgEdit) window.QgEdit.say('속성 수정을 모아 두었습니다 · 편집을 끌 때 반영');
            return;
        }
        }
        if (!by) {
            alert('수정자 이름을 입력해 주세요.');
            document.getElementById('inputSurveyor')?.focus();
            return;
        }
        localStorage.setItem('last_surveyor_name', by);

        // 현장조사 화면: 현장조사 레이어에 따로 저장 (기존 레이어는 그대로)
        if (svMode() && !f.sv && !f._pending) {
            const nv = {};
            Object.keys(changes).forEach(k => { nv[k] = changes[k].to; });
            const btn0 = document.getElementById('btnSaveSurvey');
            if (btn0) { btn0.disabled = true; btn0.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 저장 중…'; }
            const r = await writeSurveyEdits([{ f, nv }], by, memo, photos);
            if (btn0) { btn0.disabled = false; btn0.innerHTML = '<i class="fa-solid fa-check"></i> 수정 내용 저장'; }
            if (r.result === 'error') { alert('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'); return; }
            editMode = false;
            const memoEl = document.getElementById('inputSurveyMemo');
            if (memoEl) memoEl.value = '';
            if (window.__clearCurrentPhotos) window.__clearCurrentPhotos();
            renderDetail(f);
            updateHistoryBadge(f);
            alert(`[현장조사 레이어에 저장] ${layer.name} ${at.ftr || f.id}\n${r.summary || '메모'}\n관망도(기존 레이어)에는 [기존 레이어에 반영] 때 들어갑니다.\n${resultMsg(r.result)}`);
            return;
        }

        const fid = f.id;
        const now = new Date().toISOString();
        const prev = current[fid] || {};
        const fields = { ...(prev.fields || {}) };
        Object.keys(changes).forEach(k => {
            // 원본과 같아지면 수정값에서 제거
            if (changes[k].to === String(orig[k] || '')) delete fields[k];
            else fields[k] = changes[k].to;
        });
        const head = headerInfo(f, layer, at);
        const fieldLabel = (k) => (FIELDS[layer.kind].find(x => x.key === k) || {}).label || k;
        const summary = Object.keys(changes).map(k => `${fieldLabel(k)} ${changes[k].from || '-'}→${changes[k].to || '-'}`).join(', ') || (memo ? '메모' : '사진');
        const count = (prev.count || 0) + 1;
        const curRec = { fields, at: now, by, count, layer: layer.name };
        const histRec = { at: now, by, memo, changes, photos: photos.length, layer: layer.name, code: head.code };

        const btn = document.getElementById('btnSaveSurvey');
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 저장 중…'; }

        let result = 'local';
        const db = getDb();
        try {
            if (db) {
                const key = db.ref(BASE + '/history/' + fid).push().key;
                const updates = {};
                updates[BASE + '/current/' + fid] = curRec;
                updates[BASE + '/history/' + fid + '/' + key] = histRec;
                updates[BASE + '/recent/' + key] = { fid, at: now, by, layer: layer.name, code: head.code, summary };
                if (photos.length) {
                    const urls = [];
                    for (const ph of photos.slice(0, MAX_PHOTOS)) {
                        const u = ph.blob ? await blobToDataUrl(ph.blob) : ph.thumb;
                        if (u) urls.push(u);
                    }
                    updates[BASE + '/photos/' + key] = urls;
                }
                // 서버 응답을 6초까지 기다리고, 그 이상이면 연결 시 자동 전송(Firebase 오프라인 대기열)
                result = await withTimeout(db.ref().update(updates), 6000);
            } else {
                const h = localHistory();
                (h[fid] = h[fid] || []).push(histRec);
                saveLocalHistory(h);
            }
        } catch (e) {
            console.warn('[FacilityEditor] 저장 실패:', e);
            result = 'error';
        }

        if (result === 'error') {
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-check"></i> 수정 내용 저장'; }
            alert('클라우드 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.');
            return;
        }

        current[fid] = curRec;
        saveLocalCurrent();
        applyToMap(fid);
        editMode = false;

        // 입력칸·사진 비우기
        const memoEl = document.getElementById('inputSurveyMemo');
        if (memoEl) memoEl.value = '';
        if (window.__clearCurrentPhotos) window.__clearCurrentPhotos();
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-check"></i> 수정 내용 저장'; }

        renderDetail(f);
        updateHistoryBadge(f);
        const msg = result === 'ok' ? '클라우드에 저장되어 모든 직원에게 공유됩니다.'
            : result === 'timeout' ? '기기에 저장했습니다. 인터넷이 연결되면 자동으로 클라우드에 올라갑니다.'
            : '기기에만 저장했습니다 (클라우드 연결 없음).';
        alert(`[수정 저장 완료] ${layer.name} ${at.ftr || fid}\n${summary}\n${msg}`);
    }

    // ───────────────────────── 현장 추가: 신규 등록 저장 · 등록 취소 · 삭제 ─────────────────────────
    const r7 = (x) => Math.round(Number(x) * 1e7) / 1e7;
    const plain = (o) => JSON.parse(JSON.stringify(o, (k, v) => (v === undefined ? null : v)));

    async function writeUpdates(updates) {
        const db = getDb();
        if (!db) return 'local';
        try {
            return await withTimeout(db.ref().update(updates), 6000);
        } catch (e) {
            console.warn('[FacilityEditor] 저장 실패:', e);
            return 'error';
        }
    }
    function newKey(fid) {
        const db = getDb();
        try { if (db) return db.ref(BASE + '/history/' + fid).push().key; } catch (e) {}
        return 'L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    }
    function resultMsg(result) {
        return result === 'ok' ? '클라우드에 저장되어 모든 직원에게 공유됩니다.'
            : result === 'timeout' ? '기기에 저장했습니다. 인터넷이 연결되면 자동으로 클라우드에 올라갑니다.'
            : '기기에만 저장했습니다 (클라우드 연결 없음).';
    }

    async function saveDraft(f) {
        const layer = layerOf(f);
        const vals = {};
        document.querySelectorAll('#facilityDetailContent .fe-input').forEach(inp => {
            vals[inp.dataset.key] = String(inp.value || '').trim();
        });
        const by = (document.getElementById('inputSurveyor')?.value || '').trim();
        const memo = (document.getElementById('inputSurveyMemo')?.value || '').trim();
        const photos = (window.__getCurrentPhotos && window.__getCurrentPhotos()) || [];
        if (!by) {
            alert('등록자 이름을 입력해 주세요.');
            document.getElementById('inputSurveyor')?.focus();
            return;
        }
        localStorage.setItem('last_surveyor_name', by);

        const fid = f.id;
        const now = new Date().toISOString();
        const auto = { ...(f.auto || {}) };
        delete auto.addrPending;
        const rec = plain({ t: f.t, auto, init: vals, createdAt: now, createdBy: by });
        if (svMode()) rec.sv = 1;
        if (layer.geom === 'line') rec.c = f.coordinates.map(p => [r7(p[0]), r7(p[1])]);
        else { rec.lat = r7(f.lat); rec.lng = r7(f.lng); }
        if (memo) rec.memo = memo;
        const head = headerInfo({ ...f, init: vals }, layer, {});

        const btn = document.getElementById('btnSaveSurvey');
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 저장 중…'; }

        const key = newKey(fid);
        const updates = {};
        updates[BASE + '/added/' + fid] = rec;
        updates[BASE + '/history/' + fid + '/' + key] = { at: now, by, memo, created: true, photos: photos.length, layer: layer.name, code: head.code };
        updates[BASE + '/recent/' + key] = { fid, at: now, by, layer: layer.name, code: head.code, summary: '신규 등록' };
        if (photos.length) {
            const urls = [];
            for (const ph of photos.slice(0, MAX_PHOTOS)) {
                const u = ph.blob ? await blobToDataUrl(ph.blob) : ph.thumb;
                if (u) urls.push(u);
            }
            updates[BASE + '/photos/' + key] = urls;
        }
        const result = await writeUpdates(updates);
        if (btn) btn.disabled = false;
        if (result === 'error') {
            if (btn) btn.innerHTML = '<i class="fa-solid fa-check"></i> 신규 등록 저장';
            alert('클라우드 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.');
            return;
        }
        if (result === 'local') {
            const h = localHistory();
            (h[fid] = h[fid] || []).push({ at: now, by, memo, created: true, layer: layer.name, code: head.code });
            saveLocalHistory(h);
        }
        addedRaw[fid] = rec;
        saveLocalAdded();
        rebuildAdded();
        const nf = addedObjs.get(fid);
        const memoEl = document.getElementById('inputSurveyMemo');
        if (memoEl) memoEl.value = '';
        if (window.__clearCurrentPhotos) window.__clearCurrentPhotos();
        if (window.FieldAdd) window.FieldAdd.onDraftSaved(nf);
        selected = nf;
        editMode = false;
        selectOnMap(nf);
        if (typeof window.setSidePanelTitle === 'function') window.setSidePanelTitle(nf);
        renderDetail(nf);
        setupBottom(nf);
        updateHistoryBadge(nf);
        alert(`[신규 등록 완료] ${layer.name} ${head.codeName || head.code}\n${resultMsg(result)}`);
    }

    function cancelDraft() {
        if (!selected || !selected._draft) return;
        selected = null;
        if (window.FieldAdd) window.FieldAdd.onDraftCancelled();
        if (typeof window.closeSidePanel === 'function') window.closeSidePanel();
    }

    async function deleteAdded(f) {
        const layer = layerOf(f);
        if (!layer || !layer.added) return;
        if (f._pending) {   // 저장 전에 추가한 것: 그냥 지움 (추가 작업도 함께 없어짐)
            removePending(f.id);
            if (window.EditSession) window.EditSession.drop(o => o.fid === f.id);
            return;
        }
        if (!confirm(`${layer.name}(현장 추가) 항목을 지도에서 삭제할까요?\n삭제한 기록은 수정 이력에 남습니다.`)) return;
        let by = (document.getElementById('inputSurveyor')?.value || '').trim();
        if (!by) by = (prompt('삭제하는 사람 이름을 입력해 주세요.') || '').trim();
        if (!by) return;
        localStorage.setItem('last_surveyor_name', by);
        const memo = (document.getElementById('inputSurveyMemo')?.value || '').trim();
        const now = new Date().toISOString();
        const head = headerInfo(f, layer, {});
        const key = newKey(f.id);
        const updates = {};
        updates[BASE + '/added/' + f.id + '/deleted'] = { at: now, by };
        updates[BASE + '/history/' + f.id + '/' + key] = { at: now, by, memo, deleted: true, photos: 0, layer: layer.name, code: head.code };
        updates[BASE + '/recent/' + key] = { fid: f.id, at: now, by, layer: layer.name, code: head.code, summary: '삭제' };
        const result = await writeUpdates(updates);
        if (result === 'error') { alert('삭제를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'); return; }
        if (addedRaw[f.id]) addedRaw[f.id].deleted = { at: now, by };
        saveLocalAdded();
        rebuildAdded();
        selected = null;
        if (typeof window.closeSidePanel === 'function') window.closeSidePanel();
        alert(`[삭제 완료] ${layer.name} 현장 추가 항목\n${resultMsg(result)}`);
    }

    function selectOnMap(f) {
        const mm = window.mapManager;
        if (!mm || !f) return;
        if (f._added && f._geom === 'point') mm.setGisSelection({ kind: 'point', lat: f.lat, lng: f.lng, item: f });
        else if ((f.coordinates || f.c) && typeof mm.highlightGisPipe === 'function') mm.highlightGisPipe(f);
        else if (typeof mm.highlightGisValve === 'function') mm.highlightGisValve(f);
    }

    // ───────────────────────── 수정 이력 탭 ─────────────────────────
    async function renderHistory(f) {
        const listEl = document.getElementById('historyListContainer');
        if (!listEl) return;
        const headEl = listEl.previousElementSibling;
        if (headEl) headEl.textContent = '기본정보 수정 이력입니다. 수정값과 원본값, 수정자·메모·사진이 함께 남습니다.';
        listEl.innerHTML = '<div class="fe-empty">불러오는 중…</div>';

        const db = getDb();
        let mine = [];
        let recent = [];
        const layer = f ? layerOf(f) : null;
        try {
            if (db && f && layer) {
                const snap = await db.ref(BASE + '/history/' + f.id).once('value');
                const v = snap.val() || {};
                mine = Object.keys(v).map(k => ({ key: k, ...v[k] }));
            } else if (f) {
                mine = (localHistory()[f.id] || []).map((x, i) => ({ key: 'L' + i, ...x }));
            }
            if (db) {
                const snap = await db.ref(BASE + '/recent').limitToLast(30).once('value');
                const v = snap.val() || {};
                recent = Object.keys(v).map(k => ({ key: k, ...v[k] }));
            }
        } catch (e) {
            console.warn('[FacilityEditor] 이력 불러오기 실패:', e);
        }
        mine.sort((a, b) => String(b.at).localeCompare(String(a.at)));
        recent.sort((a, b) => String(b.at).localeCompare(String(a.at)));

        const fieldLabel = (lay, k) => {
            const kind = lay && lay.kind;
            const fd = kind && FIELDS[kind].find(x => x.key === k);
            return fd ? fd.label : k;
        };
        const at = f && layer ? attrOf(f, layer) : {};

        let html = '';
        if (f && layer) {
            html += `<div class="fe-hist-title">${esc(layer.name)} ${esc(at.ftr || f.id)} 수정 이력 (${mine.length}건)</div>`;
            if (!mine.length) {
                html += '<div class="fe-empty">이 시설물의 수정 이력이 없습니다.</div>';
            } else {
                html += mine.map(h => `
                    <div class="fe-hist-card">
                        <div class="fe-hist-top"><b>${esc(formatTime(h.at))}</b><span>${esc(h.by || '-')}</span></div>
                        ${h.created ? '<div class="fe-hist-changes"><b>현장 신규 등록</b></div>' : ''}
                        ${h.deleted ? '<div class="fe-hist-changes"><b style="color:#DC2626;">삭제</b></div>' : ''}
                        ${h.survey ? `<div class="fe-hist-changes"><b>조사 ${esc(window.SurveyTargets ? window.SurveyTargets.statusName(h.survey) : h.survey)}</b>${h.task ? ` <span class="fe-sub">(${esc(h.task)})</span>` : ''}</div>` : ''}
                        ${h.changes && Object.keys(h.changes).length ? `<div class="fe-hist-changes">${Object.keys(h.changes).map(k => {
                            const c = h.changes[k];
                            return `<div><span class="fe-hist-k">${esc(fieldLabel(layer, k))}</span> ${esc(c.from || '-')} → <b>${esc(c.to || '-')}</b>${c.orig !== undefined && c.orig !== c.from ? ` <span class="fe-sub">(원본 ${esc(c.orig || '-')})</span>` : ''}</div>`;
                        }).join('')}</div>` : ''}
                        ${h.memo ? `<div class="fe-hist-memo"><i class="fa-regular fa-note-sticky"></i> ${esc(h.memo)}</div>` : ''}
                        ${h.photos ? `<button type="button" class="fe-link fe-photo-btn" data-key="${esc(h.key)}"><i class="fa-solid fa-image"></i> 사진 ${h.photos}장 보기</button><div class="fe-photo-box" id="fePhotos_${esc(h.key)}"></div>` : ''}
                    </div>`).join('');
            }
        }
        if (recent.length) {
            html += `<div class="fe-hist-title" style="margin-top:14px;">최근 전체 수정 (${recent.length}건)</div>`;
            html += recent.map(r => `
                <div class="fe-hist-card fe-hist-recent" data-fid="${esc(r.fid)}">
                    <div class="fe-hist-top"><b>${esc(r.layer || '')} ${esc(r.fid)}</b><span>${esc(formatTime(r.at))} · ${esc(r.by || '-')}</span></div>
                    <div class="fe-sub">${esc(r.summary || '')}</div>
                </div>`).join('');
        }
        if (!html) html = '<div class="fe-empty">수정 이력이 없습니다. 지도에서 관로·밸브·수용가를 선택하세요.</div>';
        listEl.innerHTML = html;

        listEl.querySelectorAll('.fe-photo-btn').forEach(b => {
            b.onclick = async () => {
                const box = document.getElementById('fePhotos_' + b.dataset.key);
                if (!box || box.dataset.loaded) return;
                box.dataset.loaded = '1';
                box.innerHTML = '<span class="fe-sub">불러오는 중…</span>';
                try {
                    const snap = await getDb().ref(BASE + '/photos/' + b.dataset.key).once('value');
                    const urls = snap.val() || [];
                    box.innerHTML = urls.map(u => `<img src="${esc(u)}" class="fe-photo" alt="현장 사진">`).join('') || '<span class="fe-sub">사진 없음</span>';
                    box.querySelectorAll('img').forEach(img => { img.onclick = () => { const w = window.open(); if (w) w.document.write(`<img src="${img.src}" style="max-width:100%">`); }; });
                } catch (e) {
                    box.innerHTML = '<span class="fe-sub">사진을 불러오지 못했습니다.</span>';
                }
            };
        });
        listEl.querySelectorAll('.fe-hist-recent').forEach(card => {
            card.onclick = () => focusFacility(card.dataset.fid);
        });
    }

    function focusFacility(fid) {
        const it = itemById(fid) || (/^BIL-/.test(fid) && window.SurveyTargets ? window.SurveyTargets.itemById(fid) : null);   // 부과 수용가는 여기 색인에 없음
        const mm = window.mapManager;
        if (!it || !mm || !mm.map) return;
        const p = midPoint(it);
        if (p) mm.map.setView(p, Math.max(mm.map.getZoom(), 18), { animate: true });
        const layer = layerOf(it);
        const facilityType = facilityTypeOf(it) || (layer && layer.kind === 'valve' ? 'VALVE' : 'PIPE');
        selectOnMap(it);
        if (typeof window.onFacilitySelected === 'function') {
            window.onFacilitySelected({ ...it, facilityType });
        }
    }

    // ───────────────────────── 편집 세션 (js/editSession.js) ─────────────────────────
    function layerKeyOf(f) {
        if (!f) return null;
        if (f._added) return f._vis || null;
        const e = window.gisEditLayerById ? window.gisEditLayerById(f.id) : null;
        return e ? e.layer : null;
    }
    function addPending(id, rec) {
        pendingAdds[id] = plain(rec);
        if (svMode()) pendingAdds[id].sv = 1;
        rebuildAdded();
        return addedObjs.get(id) || null;
    }
    function patchPending(id, patch) {
        if (!pendingAdds[id]) return;
        Object.keys(patch).forEach(k => {
            const v = JSON.parse(JSON.stringify(patch[k]));
            if (k === 'auto' && pendingAdds[id].auto) Object.assign(pendingAdds[id].auto, v);
            else pendingAdds[id][k] = v;
        });
        rebuildAdded();
    }
    function removePending(id) {
        if (!pendingAdds[id]) return;
        delete pendingAdds[id];
        delete addedPatch[id];
        if (selected && selected.id === id) { selected = null; if (typeof window.closeSidePanel === 'function') window.closeSidePanel(); }
        const m = window.mapManager;
        if (m && m.gisSelection && m.gisSelection.item && m.gisSelection.item.id === id) m.clearGisSelection();
        rebuildAdded();
    }
    // 저장 전 추가 1건 → 클라우드 저장 내용 (편집을 끌 때 만들어짐: 그때의 위치·값·등록자)
    function buildAddUpdates(id, by, now) {
        const p = pendingAdds[id];
        if (!p) return null;
        const layer = addTypeOf(p.t);
        if (!layer) return null;
        const auto = { ...(p.auto || {}) };
        delete auto.addrPending;
        const rec = plain({ ...p, auto, createdAt: now, createdBy: by });
        const head = headerInfo({ id, t: p.t, init: p.init || {} }, layer, {});
        const key = newKey(id);
        const u = {};
        u[BASE + '/added/' + id] = rec;
        u[BASE + '/history/' + id + '/' + key] = { at: now, by, memo: '', created: true, photos: 0, layer: layer.name, code: head.code };
        u[BASE + '/recent/' + key] = { fid: id, at: now, by, layer: layer.name, code: head.code, summary: '신규 등록' };
        pendingAdds[id]._saved = rec;
        return u;
    }
    function commitPending(id) {
        const p = pendingAdds[id];
        if (!p) return;
        addedRaw[id] = p._saved || plain(p);
        delete pendingAdds[id];
        saveLocalAdded();
        rebuildAdded();
    }
    // 저장된 현장 추가 객체의 저장 전 위치 변경·삭제 (덧씌우기, null = 지움)
    function setAddedPatch(id, patch, replace) {
        if (patch) addedPatch[id] = { ...(replace ? {} : (addedPatch[id] || {})), ...JSON.parse(JSON.stringify(patch)) };
        else delete addedPatch[id];
        rebuildAdded();
    }

    // 여러 객체 속성 함께 수정: 항목 목록 + 객체별 지금 값 (공통 값은 채우고, 다르면 비움)
    function attrForm(items) {
        const rows = [];
        items.forEach(f => {
            const layer = layerOf(f);
            if (!layer || !FIELDS[layer.kind]) return;
            const at = attrOf(f, layer);
            rows.push({ f, layer, eff: effectiveValues(f, layer, at).eff });
        });
        if (!rows.length) return null;
        // 객체마다 항목 묶음이 다르면(예: 원본 밸브 + 새로 넣은 밸브) 모두에 있는 항목만
        let fields = FIELDS[rows[0].layer.kind].slice();
        rows.forEach(r => { const ks = new Set(FIELDS[r.layer.kind].map(x => x.key)); fields = fields.filter(fd => ks.has(fd.key)); });
        const common = {};
        fields.forEach(fd => {
            const vs = new Set(rows.map(r => String(r.eff[fd.key] === undefined || r.eff[fd.key] === null ? '' : r.eff[fd.key])));
            common[fd.key] = vs.size === 1 ? { same: true, v: [...vs][0] } : { same: false, n: vs.size };
        });
        return { fields, common, rows, skipped: items.length - rows.length, layerName: rows[0].layer.name };
    }
    // 속성 변경을 편집 세션에 넣음 (객체마다 1건). nv = { 항목: 새 값 }
    function queueAttrs(items, nv, memo) {
        const ES = window.EditSession;
        let n = 0;
        if (svMode()) {   // 현장조사 화면: 현장조사 레이어에 바로 저장 (저장 전 추가·현장조사 추가는 아래처럼 처음 값을 고침)
            const direct = items.filter(f => !f._pending && !f.sv);
            if (direct.length) {
                const by = (document.getElementById('inputSurveyor')?.value || '').trim() || localStorage.getItem('last_surveyor_name') || (prompt('조사자 이름을 입력해 주세요.') || '').trim();
                if (!by) return 0;
                writeSurveyEdits(direct.map(f => ({ f, nv })), by, memo || '', []).then(r => {
                    if (r.result === 'error') alert('저장하지 못했습니다.');
                    else if (window.QgEdit) window.QgEdit.say(`현장조사 레이어에 ${r.n}개 저장 · 관망도에는 [기존 레이어에 반영] 때`, 4000);
                });
                n += direct.length;
                items = items.filter(f => f._pending || f.sv);
                if (!items.length) return n;
            }
        }
        items.forEach(f => {
            const layer = layerOf(f);
            if (!layer || !FIELDS[layer.kind]) return;
            const keys = Object.keys(nv).filter(k => FIELDS[layer.kind].some(fd => fd.key === k));
            if (!keys.length) return;
            if (f._pending) {   // 저장 전 추가: 처음 값을 바로 고침
                const init = { ...(pendingAdds[f.id] && pendingAdds[f.id].init || {}) };
                keys.forEach(k => { init[k] = nv[k]; });
                patchPending(f.id, { init });
                n++;
                return;
            }
            const at = attrOf(f, layer);
            const { orig, eff } = effectiveValues(f, layer, at);
            const changes = {};
            keys.forEach(k => { if (String(nv[k]) !== String(eff[k] === undefined || eff[k] === null ? '' : eff[k])) changes[k] = { from: String(eff[k] || ''), to: String(nv[k]), orig: String(orig[k] || '') }; });
            if (!Object.keys(changes).length) return;
            const fid = f.id;
            const before = current[fid] ? JSON.parse(JSON.stringify(current[fid])) : null;
            const hadOverlay = Object.prototype.hasOwnProperty.call(currentOverlay, fid) ? currentOverlay[fid] : undefined;
            const prev = current[fid] || {};
            const fields = { ...(prev.fields || {}) };
            Object.keys(changes).forEach(k => { if (changes[k].to === String(orig[k] || '')) delete fields[k]; else fields[k] = changes[k].to; });
            const fieldLabel = (k) => (FIELDS[layer.kind].find(x => x.key === k) || {}).label || k;
            const summary = Object.keys(changes).map(k => `${fieldLabel(k)} ${changes[k].from || '-'}→${changes[k].to || '-'}`).join(', ');
            const head = headerInfo(f, layer, at);
            const cur = { fields, at: '', by: '', count: (prev.count || 0) + 1, layer: layer.name };
            current[fid] = cur;
            currentOverlay[fid] = cur;
            applyToMap(fid, false);
            n++;
            ES.queue({
                layer: layerKeyOf(f), kind: 'attr', fid, label: `${layer.name} ${at.ftr || fid} 속성`,
                build: (by, now) => {
                    const key = newKey(fid);
                    const c2 = { ...currentOverlay[fid] || cur, at: now, by };
                    const u = {};
                    u[BASE + '/current/' + fid] = c2;
                    u[BASE + '/history/' + fid + '/' + key] = { at: now, by, memo: memo || '', changes, photos: 0, layer: layer.name, code: head.code };
                    u[BASE + '/recent/' + key] = { fid, at: now, by, layer: layer.name, code: head.code, summary };
                    return u;
                },
                after: (by, now) => {
                    if (currentOverlay[fid]) current[fid] = { ...currentOverlay[fid], at: now, by };
                    delete currentOverlay[fid];
                    saveLocalCurrent();
                },
                revert: () => {
                    if (hadOverlay !== undefined) currentOverlay[fid] = hadOverlay; else delete currentOverlay[fid];
                    if (before) current[fid] = before; else delete current[fid];
                    applyToMap(fid);
                    if (selected && selected.id === fid && ownsPanel(selected)) renderDetail(selected);
                }
            });
        });
        redrawMap();
        if (selected && ownsPanel(selected) && items.includes(selected)) renderDetail(selected);
        return n;
    }

    // ───────────────────────── 현장조사 레이어 (2026-12-12) ─────────────────────────
    // list = [{ f, nv:{항목:값} }] → survey/edits 에 한꺼번에 저장. 기존 레이어 값과 같아지면 그 항목은 뺌
    async function writeSurveyEdits(list, by, memo, photos) {
        const now = new Date().toISOString();
        const updates = {}, local = {}, sums = [];
        let n = 0, firstKey = null;
        list.forEach(({ f, nv }) => {
            const layer = layerOf(f);
            if (!layer || !FIELDS[layer.kind]) return;
            const at = attrOf(f, layer);
            const { base, eff } = effectiveValues(f, layer, at);
            const prev = svEdits[f.id] && !svEdits[f.id].applied ? svEdits[f.id] : null;
            const fields = { ...((prev && prev.fields) || {}) };
            const changes = {};
            Object.keys(nv).forEach(k => {
                if (!FIELDS[layer.kind].some(fd => fd.key === k)) return;
                const to = String(nv[k] === undefined || nv[k] === null ? '' : nv[k]);
                const from = String(eff[k] === undefined || eff[k] === null ? '' : eff[k]);
                if (to === from) return;
                changes[k] = { from, to, orig: String(base[k] === undefined || base[k] === null ? '' : base[k]) };
                if (to === changes[k].orig) delete fields[k]; else fields[k] = to;
            });
            if (!Object.keys(changes).length && !memo && !(photos || []).length) return;
            const head = headerInfo(f, layer, at);
            const label = (k) => (FIELDS[layer.kind].find(x => x.key === k) || {}).label || k;
            const summary = Object.keys(changes).map(k => `${label(k)} ${changes[k].from || '-'}→${changes[k].to || '-'}`).join(', ') || (memo ? '메모' : '사진');
            const rec = Object.keys(fields).length ? { fields, at: now, by, count: ((prev && prev.count) || 0) + 1, layer: layer.name, code: head.code } : null;
            const key = newKey(f.id);
            if (!firstKey) firstKey = key;
            updates[BASE + '/survey/edits/' + f.id] = rec;
            updates[BASE + '/history/' + f.id + '/' + key] = { at: now, by, memo: memo || '', changes, photos: (photos || []).length, layer: layer.name, code: head.code, stage: 'survey' };
            updates[BASE + '/recent/' + key] = { fid: f.id, at: now, by, layer: layer.name, code: head.code, summary: '[현장조사] ' + summary };
            local[f.id] = rec;
            sums.push(summary);
            n++;
        });
        if (!n) return { result: 'none', n: 0, summary: '' };
        if ((photos || []).length && firstKey) {
            const urls = [];
            for (const ph of photos.slice(0, MAX_PHOTOS)) { const u = ph.blob ? await blobToDataUrl(ph.blob) : ph.thumb; if (u) urls.push(u); }
            updates[BASE + '/photos/' + firstKey] = urls;
        }
        const result = await writeUpdates(updates);
        if (result === 'error') return { result, n: 0 };
        Object.keys(local).forEach(fid => { if (local[fid]) svEdits[fid] = local[fid]; else delete svEdits[fid]; applyToMap(fid, false); });
        saveLocalSv();
        redrawMap();
        document.dispatchEvent(new CustomEvent('survey-layer-change'));
        return { result, n, summary: sums.join(' / ') };
    }
    // 반영할 현장조사 속성 수정 목록
    function surveyPendingEdits() {
        const out = [];
        Object.keys(svEdits).forEach(fid => {
            const r = svEdits[fid];
            if (!r || r.applied || !r.fields || !Object.keys(r.fields).length) return;
            const f = itemById(fid);
            const layer = f && layerOf(f);
            if (!f || !layer) return;
            const at = attrOf(f, layer);
            const orig = originalValues(f, layer, at);
            const base = { ...orig, ...((current[fid] && current[fid].fields) || {}) };
            const label = (k) => (FIELDS[layer.kind].find(x => x.key === k) || {}).label || k;
            out.push({ fid, f, layer, rec: r, code: r.code || headerInfo(f, layer, at).code, changes: Object.keys(r.fields).map(k => ({ k, label: label(k), from: base[k] === undefined ? '' : String(base[k]), to: String(r.fields[k]) })) });
        });
        return out;
    }
    // 기존 레이어(current)에 바로 반영. entries = [{ f, nv, memo, tag, extra:{경로:값} }]
    async function applyToLayer(entries, by) {
        const now = new Date().toISOString();
        const updates = {}, local = {};
        let n = 0;
        entries.forEach(({ f, nv, memo, tag, extra }) => {
            Object.assign(updates, extra || {});
            const layer = f && layerOf(f);
            if (!layer || !FIELDS[layer.kind]) return;
            const at = attrOf(f, layer);
            const orig = originalValues(f, layer, at);
            const prev = local[f.id] || current[f.id] || {};
            const fields = { ...(prev.fields || {}) };
            const base = { ...orig, ...fields };
            const changes = {};
            Object.keys(nv || {}).forEach(k => {
                const to = String(nv[k] === undefined || nv[k] === null ? '' : nv[k]);
                if (k.charAt(0) === '_') { if (to) fields[k] = to; else delete fields[k]; return; }   // 내보내기용 표시(_src·_nf…)
                if (!FIELDS[layer.kind].some(fd => fd.key === k)) return;
                const from = String(base[k] === undefined || base[k] === null ? '' : base[k]);
                if (to === from) return;
                changes[k] = { from, to, orig: String(orig[k] === undefined || orig[k] === null ? '' : orig[k]) };
                if (to === changes[k].orig) delete fields[k]; else fields[k] = to;
            });
            const head = headerInfo(f, layer, at);
            const label = (k) => (FIELDS[layer.kind].find(x => x.key === k) || {}).label || k;
            const summary = Object.keys(changes).map(k => `${label(k)} ${changes[k].from || '-'}→${changes[k].to || '-'}`).join(', ') || '표시만';
            const rec = { fields, at: now, by, count: (prev.count || 0) + 1, layer: layer.name };
            const key = newKey(f.id);
            updates[BASE + '/current/' + f.id] = rec;
            updates[BASE + '/history/' + f.id + '/' + key] = { at: now, by, memo: memo || '', changes, photos: 0, layer: layer.name, code: head.code, applied: tag || '반영' };
            updates[BASE + '/recent/' + key] = { fid: f.id, at: now, by, layer: layer.name, code: head.code, summary: `[${tag || '반영'}] ${summary}` };
            local[f.id] = rec;
            n++;
        });
        if (!Object.keys(updates).length) return { result: 'none', n: 0 };
        const result = await writeUpdates(updates);
        if (result === 'error') return { result, n: 0 };
        Object.keys(local).forEach(fid => { current[fid] = local[fid]; });
        Object.keys(updates).forEach(p => {   // 함께 쓴 현장조사 기록·추가 기록도 기기 쪽에 바로
            const mSv = p.match(/\/survey\/edits\/([^/]+)(\/applied)?$/);
            if (mSv) { if (mSv[2]) { if (svEdits[mSv[1]]) svEdits[mSv[1]].applied = updates[p]; } else if (updates[p]) svEdits[mSv[1]] = updates[p]; else delete svEdits[mSv[1]]; }
            const mCu = p.match(/\/current\/([^/]+)$/);
            if (mCu && !local[mCu[1]] && updates[p]) current[mCu[1]] = updates[p];
            const mAd = p.match(/\/added\/([^/]+)(?:\/(sv|deleted))?$/);
            if (mAd) {
                if (!mAd[2]) { if (updates[p]) addedRaw[mAd[1]] = updates[p]; }
                else if (addedRaw[mAd[1]]) { if (updates[p] === null) delete addedRaw[mAd[1]][mAd[2]]; else addedRaw[mAd[1]][mAd[2]] = updates[p]; }
            }
        });
        saveLocalCurrent(); saveLocalSv(); saveLocalAdded();
        rebuildAdded();
        applyAllToMap();
        if (selected && ownsPanel(selected)) renderDetail(selected);
        document.dispatchEvent(new CustomEvent('survey-layer-change'));
        return { result, n };
    }
    // 화면이 바뀔 때(현장조사 ↔ 다른 화면): 현장조사 덧씌우기·현장조사 추가 보이기를 다시
    function onModeChange() {
        Object.keys(svEdits).forEach(fid => applyToMap(fid, false));
        addedActive.forEach(f => { if (f.sv || svEdits[f.id]) refreshAddedLook(f); });
        if (selected && ownsPanel(selected) && !selected._draft) renderDetail(selected);
        redrawMap();
    }

    rebuildAdded();

    window.FacilityEditor = {
        // 현장조사 레이어 (2026-12-12)
        svMode, writeSurveyEdits, surveyPendingEdits, applyToLayer, onModeChange,
        surveyAdds: () => addedActive.filter(f => f.sv),
        surveyEdit: (fid) => svEdits[fid] || null,
        currentOf: (fid) => current[fid] || null,
        effective: (f) => { const L = layerOf(f); return L ? effectiveValues(f, L, attrOf(f, L)) : null; },
        newId: () => 'ADD-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase(),
        base: () => BASE,
        // 편집 세션 (js/editSession.js)
        layerKeyOf, addPending, patchPending, removePending, buildAddUpdates, commitPending, setAddedPatch,
        isPending: (id) => !!pendingAdds[id],
        getAddedPatch: (id) => (addedPatch[id] ? JSON.parse(JSON.stringify(addedPatch[id])) : null),
        getAddedRaw: (id) => addedRaw[id] || null,
        attrForm, queueAttrs,
        focus: focusFacility,
        itemById,
        handles: (f) => !!layerOf(f),
        // 현장 추가
        addedFeatures: () => (svMode() ? addedActive : addedActive.filter(f => !f.sv)),
        allAdded: () => addedActive,
        getAdded: (id) => addedObjs.get(id) || null,
        // 레이어 수정(js/layerEdit.js): 위치 이동·삭제를 저장한 뒤 기기 쪽 목록에 바로 반영
        patchAddedLocal: (id, patch) => {
            if (!addedRaw[id]) return;
            Object.assign(addedRaw[id], JSON.parse(JSON.stringify(patch)));
            saveLocalAdded();
            rebuildAdded();
        },
        layerOf,
        pipeInfo,
        loadAttrsReady: () => !!attrs,
        facilityTypeOf,
        addTypeOf,
        refreshDraftAddress,
        cancelDraft,
        _resetDb: () => { listening = false; listen(); },
        show,
        saveFromForm,
        renderHistory,
        restoreBottomLabels,
        loadAttrs,
        // 조건 선택용: 추가 속성(관리번호·설치일자 등). loadAttrs() 뒤에 사용
        attrsOf: (f) => { const L = layerOf(f); return L ? attrOf(f, L) : {}; },
        _state: () => ({ current, selected, editMode, base: BASE })
    };
})();
