/**
 * 김해관망관리 - 조사항목 (현장 조사할 밸브·수용가를 미리 골라 두고 현장에서 상태 기록)
 *
 * - 레이어 창 [지도에서 선택]을 켜면 QGIS 처럼 고름: 끌어서 사각형(선택을 바꿈) · Shift+끌기 더함 · Ctrl+끌기 뺌
 *   · 시설을 누르면 선택에 넣고, 이미 선택된 것을 누르면 뺌 · Space 를 누른 채 끌면 지도 이동
 *   · 화면에 켜 둔 레이어·소분류만 선택 (예: 제수변만 켜 두면 제수변만)
 * - [조사항목 지정] 아이콘(선택 개수 표시) → 종류별로 새 작업을 만들거나 기존 작업에 더해 '미조사'로 저장 (클라우드 공유)
 * - 조사항목은 원래 심볼 대신 색 채운 원으로 표시: 미조사 검정 · 조사완료 초록 · 조사불가 빨강
 *   [조사항목 표시] 아이콘으로 켜고 끔 (끄면 원래 밸브 심볼로 종류 확인)
 * - 시설을 누르면 상세창 위쪽에서 상태(미조사/조사완료/조사불가)를 바꾸고, 이력에 남김
 * - 고립 및 단계(kind 'iso', 2026-12-16): 밸브마다 밸브명(V11·V02·예비1 …)을 붙여 지도 라벨·상세창 위 큰 글씨로 보여 줌.
 *   같은 밸브가 다른 조사나 여러 시험에 함께 들어갈 수 있어 열쇠를 '시설ID~구분'으로 씀 (baseOf 로 시설ID 를 얻음)
 *   조사 상태(미조사·완료·불가)는 쓰지 않고(2026-12-17 사용자 요청) 구분(rl: 'bv' 경계밸브 · 'sv' 단계밸브 · 'pr' 수압측정 · 'dr' 퇴수위치)과
 *   개폐(op 'OP'|'CL'|'NA'(확인불가), 없으면 관망도 값)를 작업마다 따로 기록하고 지도에 표시. 관망도 개폐 상태는 바꾸지 않음
 *   예전 기록은 bv:1 = 경계밸브. 저장할 때 bv 도 함께 맞춤. st 는 기록에 'todo' 로만 남고 화면에 쓰지 않음
 * - 여러 개 한꺼번에(2026-12-16): 상세창 밸브 단추·작업 목록 줄을 Shift·Ctrl 로 고르거나 지도에서 사각형으로 골라 상태(고립 및 단계는 구분·개폐)를 함께 바꿈 (patchMany)
 * - 휴대폰 선택 중 지도 이동: 꾹 누른 뒤 끌기(map.js gisHoldPan), 두 손가락, 위쪽 [고르기|지도 이동] 단추
 * 저장: {facilityEdits|facilityEdits_dev}/survey/targets/{시설ID 또는 시설ID~구분} = { st, task, at, by, layer, lat, lng, memo?, kind, name?, rl?, bv?, op?, opAt?, opBy? }
 */
(function () {
    'use strict';

    const IS_DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const BASE = IS_DEV ? 'waterManager/facilityEdits_dev' : 'waterManager/facilityEdits';
    const PATH = BASE + '/survey/targets';
    const LS_CACHE = 'survey_targets_v1' + (IS_DEV ? '_dev' : '');
    const LS_SHOW = 'survey_show_v1';
    const ST = {
        todo: { name: '미조사', color: '#111827' },
        done: { name: '조사완료', color: '#16A34A' },
        fail: { name: '조사불가', color: '#DC2626' }
    };

    const KIND = {
        valve: { name: '밸브조사', color: '#D97706' },
        boundary: { name: '경계밸브조사', color: '#0D9488' },
        prv: { name: '감압밸브조사', color: '#7C3AED' },
        iso: { name: '고립 및 단계', color: '#C026D3' },
        consumer: { name: '수용가조사', color: '#0EA5E9' },
        other: { name: '기타조사', color: '#64748B' },
        pressure: { name: '수압측정', color: '#2563EB' }   // 측정 지점은 js/pressureSurvey.js (survey/pressure)
    };

    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s === undefined || s === null ? '' : s)
        .replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const mm = () => window.mapManager;
    const map = () => (window.mapManager && window.mapManager.map) || null;
    const isTouch = () => (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);

    // ───────────────────────── 저장소 ─────────────────────────
    let raw = {};
    try { raw = JSON.parse(localStorage.getItem(LS_CACHE) || '{}') || {}; } catch (e) { raw = {}; }
    let targets = new Map();          // 시설ID → 기록 (전체)
    let taskOn = new Map();           // 켜 둔 작업의 조사항목
    let visible = new Map();          // 그중 켜 둔 항목(상태·경계밸브·개폐)만 = 지도에 보이는 것
    let hideIds = new Set();          // 원래 심볼을 숨길 시설ID (visible 의 시설ID)
    let isoBy = new Map();            // 시설ID → 고립 및 단계 열쇠들
    const baseOf = (id) => { const s = String(id), i = s.indexOf('~'); return i < 0 ? s : s.slice(0, i); };
    // 밸브명 순서: V01·V02 … → 예비1 같은 한글 이름 → 이름 없음
    const nmRank = (s) => (!s ? 2 : /^[가-힣]/.test(s) ? 1 : 0);
    const natCmp = (a, b) => nmRank(a) - nmRank(b) || String(a).localeCompare(String(b), 'ko', { numeric: true });
    const isoName = (r) => (r && r.name ? String(r.name) : '');
    const LS_ISO = 'survey_iso_label_v1';
    let isoLabel = true;
    try { isoLabel = localStorage.getItem(LS_ISO) !== 'false'; } catch (e) {}
    const LS_ISO_SIZE = 'survey_iso_label_size_v1';
    let isoSize = 100;                // 밸브명 라벨 크기(%)
    try { isoSize = Math.min(300, Math.max(50, +localStorage.getItem(LS_ISO_SIZE) || 100)); } catch (e) {}
    const BV_COLOR = '#EA580C', OP_COLOR = { OP: '#1D4ED8', CL: '#DC2626', NA: '#475569' }, OP_NAME = { OP: 'OP 열림', CL: 'CL 닫힘', NA: '개폐 확인불가' }, OP_TAG = { OP: 'OP', CL: 'CL', NA: '확인불가' };
    // 고립 및 단계의 구분 (2026-12-17 사용자 요청): 한 작업에서 시설 하나에 하나씩. tag = 지도·목록 꼬리표, p = 이름 자동 채우기 앞글자
    const ROLE = {
        bv: { name: '경계밸브', tag: '경계', color: BV_COLOR, p: 'V' },
        sv: { name: '단계밸브', tag: '단계', color: '#7C3AED', p: 'V' },
        pr: { name: '수압측정', tag: '수압', color: '#2563EB', p: 'P' },
        dr: { name: '퇴수위치', tag: '퇴수', color: '#0891B2', p: 'D' }
    };
    const roleOf = (r) => (r && (ROLE[r.rl] ? r.rl : r.bv ? 'bv' : '')) || '';
    const roleColor = (r) => { const k = roleOf(r); return k ? ROLE[k].color : KIND.iso.color; };
    const roleName = (r) => { const k = roleOf(r); return k ? ROLE[k].name : '구분 없음'; };
    // 관망도(현장 수정 포함)의 개폐: 'OP' | 'CL' | ''
    function gisOp(id) {
        const it = itemById(id);
        if (!it) return '';
        if (it._editCl !== undefined) return it._editCl ? 'CL' : 'OP';
        return it.off === 2 ? 'CL' : it.off === 1 ? 'OP' : '';
    }
    const opOf = (key, r) => (r && r.op) || (roleOf(r) === 'pr' ? '' : gisOp(key));   // 수압측정 자리는 관망도 개폐를 따지지 않음
    // 항목별 보기 (2026-12-16 사용자 요청, 켠 것끼리 교집합): 작업 카드 = 조사 상태 / 고립 및 단계는 구분(경계·단계·수압·퇴수)과 개폐
    //  켠 것만 보임. 아무것도 안 켠 종류(st 상태 · rl 구분 · op 개폐)는 따지지 않음, 같은 종류 안에서는 켠 것 중 하나면 됨
    //  예: 경계밸브 → 경계밸브만 / 경계밸브 + 단계밸브 → 둘 중 하나 / 경계밸브 + OP → OP 인 경계밸브
    //  작업마다 따로, 저장 '작업이름\n항목' (항목 = st:todo|done|fail · rl:bv|sv|pr|dr|'' · op:OP|CL|NA|'')
    const LS_FILTER = 'survey_filter_v3';
    let onF = new Set();
    try {
        const v3 = localStorage.getItem(LS_FILTER), v2 = localStorage.getItem('survey_filter_v2');
        onF = new Set(JSON.parse(v3 || v2 || '[]').map(x => x.replace(/\nbv:1$/, '\nrl:bv')).filter(x => !/\nbv:/.test(x)));
        localStorage.removeItem('survey_filter_v2');
    } catch (e) {}
    const filterOn = () => onF.size > 0;
    const isOn = (task, k) => onF.has(task + '\n' + k);
    const F_KEYS = { st: ['todo', 'done', 'fail'], rl: ['bv', 'sv', 'pr', 'dr', ''], op: ['OP', 'CL', 'NA', ''] };
    const groupOn = (task, g) => F_KEYS[g].some(v => isOn(task, g + ':' + v));      // 이 종류에서 켠 것이 있나
    const taskFiltered = (task) => filterOn() && Object.keys(F_KEYS).some(g => groupOn(task, g));
    const passG = (task, g, v) => isOn(task, g + ':' + v) || !groupOn(task, g);
    const passF = (key, r) => { if (!onF.size) return true; const t = taskOf(r); return r.kind === 'iso' ? passG(t, 'rl', roleOf(r)) && passG(t, 'op', opOf(key, r)) : passG(t, 'st', r.st); };
    function saveFilter() { try { if (onF.size) localStorage.setItem(LS_FILTER, JSON.stringify([...onF])); else localStorage.removeItem(LS_FILTER); } catch (e) {} }
    function setFilter(list, on) {
        list.forEach(([t, k]) => { if (on) onF.add(t + '\n' + k); else onF.delete(t + '\n' + k); });
        saveFilter();
        rebuild();
        refreshPanel();
        setHint();
    }
    const dropFilter = (tasks) => { [...onF].forEach(s => { if (tasks.has(s.slice(0, s.lastIndexOf('\n')))) onF.delete(s); }); saveFilter(); };
    let isoFocus = null;              // 마지막에 누른 고립 및 단계 열쇠 (상세창에서 먼저 보여 줌)
    let shown = true;
    try { shown = localStorage.getItem(LS_SHOW) !== 'false'; } catch (e) {}
    let mode = false;                 // 상단 메뉴 '현장조사' 화면일 때만 true
    const LS_HIDDEN_TASKS = 'survey_hidden_tasks_v1';
    let hiddenTasks = new Set();
    try { hiddenTasks = new Set(JSON.parse(localStorage.getItem(LS_HIDDEN_TASKS) || '[]')); } catch (e) {}
    const taskOf = (rec) => (rec && rec.task && String(rec.task).trim()) || '(이름 없는 작업)';

    function getDb() {
        if (window.__facilityEditDb) return window.__facilityEditDb;
        try {
            if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) return firebase.database();
        } catch (e) {}
        return null;
    }
    function rebuild() {
        targets = new Map(Object.entries(raw || {}).filter(([, v]) => v && ST[v.st]));
        taskOn = new Map([...targets].filter(([, r]) => !hiddenTasks.has(taskOf(r))));
        if (onF.size) targets.forEach(r => { if (r.kind === 'iso') F_KEYS.st.forEach(v => onF.delete(taskOf(r) + '\nst:' + v)); });   // 고립 및 단계는 조사 상태로 거르지 않음
        visible = filterOn() ? new Map([...taskOn].filter(([k, r]) => passF(k, r))) : taskOn;
        hideIds = new Set([...visible.keys()].map(baseOf));
        isoBy = new Map();
        targets.forEach((r, id) => { if (r.kind === 'iso') { const b = baseOf(id); if (!isoBy.has(b)) isoBy.set(b, []); isoBy.get(b).push(id); } });
        // 작업 안에서 고른 것 가운데 안 보이게 된 것은 선택에서 뺌 (안 보이는 것을 함께 바꾸지 않게)
        if (bulkTask !== null && filterOn()) sel.forEach((p, fid) => { if (![fid].concat(isoBy.get(fid) || []).some(k => targets.has(k) && taskOf(targets.get(k)) === bulkTask && passF(k, targets.get(k)))) sel.delete(fid); });
        updateLegend();
        renderTaskList();
        redraw();
        document.dispatchEvent(new CustomEvent('survey-targets-change'));
    }
    let listening = false;
    function listen() {
        if (listening) return;
        const db = getDb();
        if (!db) return;
        listening = true;
        db.ref(PATH).on('value', (snap) => {
            raw = snap.val() || {};
            try { localStorage.setItem(LS_CACHE, JSON.stringify(raw)); } catch (e) {}
            rebuild();
            refreshPanel();
        }, () => { listening = false; });
    }
    let tries = 0;
    const timer = setInterval(() => { listen(); if (listening || ++tries > 30) clearInterval(timer); }, 1000);

    function withTimeout(p, ms) {
        return Promise.race([p.then(() => 'ok'), new Promise(r => setTimeout(() => r('timeout'), ms))]);
    }
    async function writeUpdates(updates) {
        const db = getDb();
        if (!db) return 'local';
        try { return await withTimeout(db.ref().update(updates), 6000); } catch (e) { console.warn('[Survey] 저장 실패', e); return 'error'; }
    }
    function newKey(fid) {
        const db = getDb();
        try { if (db) return db.ref(BASE + '/history/' + fid).push().key; } catch (e) {}
        return 'L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    }
    function whoAmI() {
        let by = ($('inputSurveyor') && $('inputSurveyor').value.trim()) || localStorage.getItem('last_surveyor_name') || '';
        if (!by) by = (prompt('조사자 이름을 입력해 주세요.') || '').trim();
        if (by) { try { localStorage.setItem('last_surveyor_name', by); } catch (e) {} }
        return by;
    }
    function resultMsg(r) {
        return r === 'ok' ? '클라우드에 저장되어 모든 직원에게 공유됩니다.'
            : r === 'timeout' ? '기기에 저장했습니다. 인터넷이 연결되면 자동으로 올라갑니다.'
            : '기기에만 저장했습니다 (클라우드 연결 없음).';
    }

    // ───────────────────────── 시설 찾기 ─────────────────────────
    let index = null;
    document.addEventListener('billing-layer-changed', () => { index = null; });   // 1.부과량검토에서 수용가 레이어를 바꾸면 다시 색인
    function itemById(id) {
        id = baseOf(id);
        if (String(id).startsWith('ADD-')) return window.FacilityEditor ? window.FacilityEditor.getAdded(id) : null;
        const g = (mm() && mm().gisData) || window.GIMHAE_GIS_DATA;
        if (!g) return null;
        if (!index) {
            index = new Map();
            (g.valves || []).forEach(v => index.set(v.id, v));
            (g.billingConsumers || []).forEach(b => index.set(b.id, b));
        }
        return index.get(id) || null;
    }
    function layerName(id) {
        if (/^VLV-/.test(id)) return '밸브류';
        if (/^BIL-/.test(id)) return '부과 수용가';
        const a = itemById(id);
        return a && window.FacilityEditor ? (window.FacilityEditor.layerOf(a) || {}).name || '현장 추가' : '';
    }
    function posOf(id, rec) {
        const it = itemById(id);
        if (it && it.lat !== undefined) return it;
        return rec ? { lat: rec.lat, lng: rec.lng } : null;
    }

    // ───────────────────────── 지도 그리기 (map.js 캔버스에서 호출) ─────────────────────────
    function redraw() {
        const m = mm();
        if (m && m.gisCanvasLayer) m.gisCanvasLayer.redraw();
    }
    // 원래 심볼을 숨길 시설 (조사항목 표시가 켜져 있을 때만)
    function hiddenSet() { return mode && shown && visible.size ? hideIds : null; }

    function draw(ctx, o) {
        const zs = o.zoom >= 18 ? 1.35 : (o.zoom >= 17 ? 1.2 : 1.0);
        const toPx = (it) => {
            let nx = it._nx, ny = it._ny;
            if (nx === undefined && typeof window.gisProjectLatLngToNorm === 'function') {
                const n = window.gisProjectLatLngToNorm(it.lat, it.lng);
                nx = n[0]; ny = n[1];
            }
            return [nx * o.scale - o.originX, ny * o.scale - o.originY];
        };
        const inView = (p) => p.lat >= o.minLat && p.lat <= o.maxLat && p.lng >= o.minLng && p.lng <= o.maxLng;
        ctx.save();
        // 1) 조사항목: 색 채운 원 (고립 및 단계는 구분별 표시)
        if (mode && shown && visible.size && o.zoom >= 13) {
            const r = (o.zoom >= 15 ? 5.5 : 3.5) * zs;
            const paths = { todo: new Path2D(), done: new Path2D(), fail: new Path2D() };
            let any = false;
            const marks = [];
            visible.forEach((rec, id) => {
                const p = posOf(id, rec);
                if (!p || !inView(p)) return;
                const [x, y] = toPx(p);
                if (rec.kind === 'iso') { marks.push([x, y, roleOf(rec)]); return; }
                paths[rec.st].moveTo(x + r, y);
                paths[rec.st].arc(x, y, r, 0, Math.PI * 2);
                any = true;
            });
            if (any) {
                ctx.lineWidth = 1.6;
                ctx.strokeStyle = '#FFFFFF';
                Object.keys(paths).forEach(k => {
                    ctx.fillStyle = ST[k].color;
                    ctx.fill(paths[k]);
                    ctx.stroke(paths[k]);
                });
            }
            // 고립 및 단계: 경계밸브 주황 ⋈ · 단계밸브 보라 ⋈ · 수압측정 파란 P · 퇴수위치 청록 ▼ · 구분 없음 자홍 점 (지도를 돌려도 똑바로)
            const mp = map(), ang = mp && mp._rotate ? (mp._bearing || 0) : 0, R = r + 5, w = R * 0.62, h = R * 0.5;
            marks.forEach(([x, y, k]) => {
                const col = k ? ROLE[k].color : KIND.iso.color, valve = k === 'bv' || k === 'sv';
                ctx.save();
                ctx.translate(x, y);
                if (ang) ctx.rotate(-ang);
                ctx.beginPath(); ctx.arc(0, 0, k ? R : r, 0, Math.PI * 2);
                ctx.fillStyle = valve ? '#FFFFFF' : col; ctx.fill();
                ctx.lineWidth = valve ? 3 : 2; ctx.strokeStyle = valve ? col : '#FFFFFF'; ctx.stroke();
                ctx.fillStyle = valve ? col : '#FFFFFF';
                ctx.beginPath();
                if (valve) { ctx.moveTo(-w, -h); ctx.lineTo(w, h); ctx.lineTo(w, -h); ctx.lineTo(-w, h); ctx.closePath(); ctx.fill(); }
                else if (k === 'dr') { ctx.moveTo(-w, -h * 0.8); ctx.lineTo(w, -h * 0.8); ctx.lineTo(0, h * 1.35); ctx.closePath(); ctx.fill(); }
                else if (k === 'pr') { ctx.font = `800 ${R * 1.35}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('P', 0, R * 0.08); }
                ctx.restore();
            });
        }
        isoRects = [];
        if (mode && shown && isoLabel && isoBy.size && o.zoom >= 13) drawIsoLabels(o, toPx, inView, zs);
        // 2) 지금 고르고 있는 시설: 파란 테두리
        if (sel.size) {
            const path = new Path2D();
            sel.forEach((p, fid) => {
                if (!inView(p)) return;
                const r = (isoBy.get(fid) || []).some(k => visible.has(k) && roleOf(visible.get(k))) ? 5.5 * zs + 10 : 9 * zs;   // 구분 표시 원보다 바깥에
                const [x, y] = toPx(p);
                path.moveTo(x + r, y);
                path.arc(x, y, r, 0, Math.PI * 2);
            });
            ctx.lineWidth = 3;
            ctx.strokeStyle = 'rgba(37, 99, 235, 0.95)';
            ctx.fillStyle = 'rgba(37, 99, 235, 0.14)';
            ctx.fill(path);
            ctx.stroke(path);
        }
        ctx.restore();
        if (mode && window.PressureSurvey) window.PressureSurvey.draw(ctx, o);
    }

    // 고립 및 단계 밸브명 라벨: 지도를 돌려도 똑바로, 서로 겹치면 오른쪽 → 왼쪽 → 위 → 아래로 비킴. 라벨을 눌러도 그 밸브가 골라짐(isoRects)
    let isoRects = [];
    //  관로 라벨·블록명·시설 라벨보다 위에 그림 (map.js _labelCtx)
    function drawIsoLabels(o, toPx, inView, zs) {
        const mp = map(), ang = mp && mp._rotate ? (mp._bearing || 0) : 0, cs = Math.cos(ang), sn = Math.sin(ang);
        const fs = (o.zoom >= 17 ? 17 : o.zoom >= 15 ? 14.5 : 12) * isoSize / 100, h = fs * 1.1 + 6, gap = 6 * zs + 4;
        const font = `800 ${fs}px sans-serif`, ts = Math.max(8, fs * 0.68), tagFont = `800 ${ts}px sans-serif`, tagW = {};
        const ctx = o.labelCtx();
        ctx.save();
        ctx.font = tagFont;
        [...Object.values(ROLE).map(x => x.tag), 'OP', 'CL', '확인불가'].forEach(t => { tagW[t] = ctx.measureText(t).width + ts * 0.6; });
        ctx.font = font;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        const list = [];
        isoBy.forEach((keys) => keys.forEach(k => {
            const r = visible.get(k), p = r && posOf(k, r);
            if (p && inView(p)) list.push([k, r, p]);
        }));
        list.sort((a, b) => (b[0] === isoFocus) - (a[0] === isoFocus) || natCmp(isoName(a[1]), isoName(b[1])));
        const placed = [], jobs = [];
        list.forEach(([k, r, p]) => {
            const [x, y] = toPx(p), X = x * cs - y * sn, Y = x * sn + y * cs;   // 화면 방향 좌표
            const t = isoName(r) || '?', op = OP_TAG[opOf(k, r)], tw = ctx.measureText(t).width, rk = roleOf(r), pre = rk ? tagW[ROLE[rk].tag] + 4 : 0, w = tw + 12 + pre + (op ? tagW[op] + 4 : 0);
            const cand = [[gap, -h / 2], [-gap - w, -h / 2], [-w / 2, -gap - h], [-w / 2, gap], [gap, gap], [gap, -gap - h], [-gap - w, gap], [-gap - w, -gap - h]];
            // 몰린 곳: 한두 줄 더 떨어진 자리까지 찾고 밸브와 선으로 이음
            for (let n = 1; n <= 3; n++) [-1, 1].forEach(s => [gap + 8, -gap - 8 - w].forEach(dx => cand.push([dx, -h / 2 + s * (n * (h + 4) + gap)])));
            let free = cand.find(([dx, dy]) => !placed.some(q => X + dx < q[0] + q[2] + 2 && X + dx + w + 2 > q[0] && Y + dy < q[1] + q[3] + 2 && Y + dy + h + 2 > q[1])) || cand[0];
            const far = cand.indexOf(free) >= 8, mv = rk ? 4 : 0;   // 구분 표시는 원이 커서 조금 더 비킴
            free = [free[0] + (free[0] >= 0 ? mv : free[0] + w <= 0 ? -mv : 0), free[1] + (free[1] >= 0 ? mv : free[1] + h <= 0 ? -mv : 0)];
            placed.push([X + free[0], Y + free[1], w, h]);
            isoRects.push({ k, p, dx: free[0], dy: free[1], w, h });
            const c = roleColor(r), foc = k === isoFocus;
            if (far) {   // 이음선은 라벨보다 먼저 (다른 라벨을 가리지 않게)
                ctx.save();
                ctx.translate(x, y);
                if (ang) ctx.rotate(-ang);
                ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(free[0] < 0 ? free[0] + w : free[0], free[1] + h / 2);
                ctx.lineWidth = 1.8; ctx.strokeStyle = c; ctx.stroke();
                ctx.restore();
            }
            jobs.push(() => {
            ctx.save();
            ctx.translate(x, y);
            if (ang) ctx.rotate(-ang);
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(free[0], free[1], w, h, 5); else ctx.rect(free[0], free[1], w, h);
            ctx.fillStyle = foc ? '#FEF08A' : 'rgba(255,255,255,.96)';
            ctx.fill();
            ctx.lineWidth = foc ? 3 : 2;
            ctx.strokeStyle = c;
            ctx.stroke();
            ctx.fillStyle = isoName(r) ? '#111827' : '#94A3B8';
            const cy = free[1] + h / 2 + 0.5, th = ts + 5;
            ctx.fillText(t, free[0] + 6 + pre + tw / 2, cy);
            // 꼬리표: 구분(경계·단계·수압·퇴수) · 개폐(현장에서 확인한 값은 색 채움, 관망도 값은 테두리만)
            const tag = (x, s, col, solid) => {
                ctx.beginPath();
                if (ctx.roundRect) ctx.roundRect(x, cy - th / 2, tagW[s], th, 3); else ctx.rect(x, cy - th / 2, tagW[s], th);
                ctx.fillStyle = solid ? col : '#FFFFFF'; ctx.fill();
                ctx.lineWidth = 1.2; ctx.strokeStyle = solid ? '#FFFFFF' : col; ctx.stroke();
                ctx.fillStyle = solid ? '#FFFFFF' : col;
                ctx.fillText(s, x + tagW[s] / 2, cy + 0.5);
            };
            if (pre || op) {
                ctx.font = tagFont;
                if (pre) tag(free[0] + 5, ROLE[rk].tag, c, true);
                if (op) tag(free[0] + w - 5 - tagW[op], op, OP_COLOR[opOf(k, r)], !!r.op);
                ctx.font = font;
            }
            ctx.restore();
            });
        });
        jobs.forEach(f => f());
        ctx.restore();
    }

    // ───────────────────────── 선택 모드 (QGIS 방식: 끌어서 사각형, 2026-12-04) ─────────────────────────
    //  · 끌기 = 사각형 안 시설로 선택을 바꿈 · Shift+끌기 = 더함 · Ctrl(또는 Alt)+끌기 = 뺌
    //  · 시설을 그냥 누르기 = 선택에 넣고, 이미 선택된 것을 누르면 뺌
    //  · 선택 중에는 지도 끌기 이동을 끔(Space 를 누른 채 끌면 이동, 휴대폰은 두 손가락)
    let selecting = false;
    let drag = null;         // {id, x0, y0, x, y, moved, shift, sub}
    const pointers = new Set();
    let dragWas = null;      // 선택 시작 전 지도 끌기 상태
    let spacePan = false;
    const sel = new Map();   // 시설ID → {lat,lng}
    let rectEl = null;

    function ensureOverlay() {
        const mp = map();
        if (!mp) return;
        const c = mp.getContainer();
        if (!rectEl) {
            rectEl = document.createElement('div');
            rectEl.className = 'survey-sel-rect';
        }
        if (rectEl.parentNode !== c) c.appendChild(rectEl);
    }
    function updateOverlay() {
        if (!rectEl) return;
        if (!selecting || !drag || !drag.moved) { rectEl.style.display = 'none'; return; }
        rectEl.style.display = 'block';
        rectEl.style.left = Math.min(drag.x0, drag.x) + 'px';
        rectEl.style.top = Math.min(drag.y0, drag.y) + 'px';
        rectEl.style.width = Math.abs(drag.x - drag.x0) + 'px';
        rectEl.style.height = Math.abs(drag.y - drag.y0) + 'px';
        rectEl.classList.toggle('remove', !!drag.sub);
        rectEl.classList.toggle('add', !!drag.shift && !drag.sub);
    }

    // 선택 대상 레이어 (2026-12-04): 레이어 창에서 이름을 눌러 고른 '현재 레이어'가 점 레이어면 그 레이어만 고름
    // 누수지점은 5.관망관리(누수관리)에서 다루므로 선택 대상에서 뺌 (2026-12-12 사용자 요청)
    const SEL_KEYS = { valves: '밸브류', billing: '부과 수용가' };
    function selLayer() {
        const k = mm() && mm().activeLayerKey;
        return SEL_KEYS[k] ? k : null;
    }
    function layerKeyOf(id) {
        if (/^VLV-/.test(id)) return 'valves';
        if (/^BIL-/.test(id)) return 'billing';
        const a = itemById(id);
        return (a && a._vis) || null;
    }
    const PS = () => window.PressureSurvey;
    function syncSelLayer() {
        const s = $('svSelLayer');
        if (s) s.value = (PS() && PS().isActive()) ? 'pressure' : (selLayer() || '');
    }
    function setSelLayer(k) {
        const m = mm();
        if (!m) return;
        // 수압측정(2026-12-12): 관망 레이어가 아니라 현장조사 수압측정 레이어 → 지도를 누르면 측정 지점(절점) 생성
        if (k === 'pressure') { if (selecting) stopSelect(); if (PS()) PS().setActive(true); syncSelLayer(); return; }
        if (PS() && PS().isActive()) PS().setActive(false);
        if (k && m.setActiveLayer) { m.setActiveLayer(k); return; }
        // '켜 둔 레이어 모두': 현재 레이어 지정을 풂
        m.activeLayerKey = null;
        document.querySelectorAll('.glc-layer-group.glc-active').forEach(g => g.classList.remove('glc-active'));
        try { localStorage.removeItem('glc_active_layer_v1'); } catch (e) {}
        document.dispatchEvent(new CustomEvent('glc-active-layer', { detail: { key: null } }));
    }

    // 화면 사각형 안의 '보이는' 시설 (켜 둔 레이어·소분류만, 선택 대상 레이어가 있으면 그것만)
    function itemsInRect(p1, p2) {
        const m = mm(), mp = map();
        if (bulkTask !== null) {   // 작업 하나 안에서만 고르는 중
            const a0 = Math.min(p1.x, p2.x), a1 = Math.max(p1.x, p2.x), b0 = Math.min(p1.y, p2.y), b1 = Math.max(p1.y, p2.y), res = [];
            targets.forEach((r, k) => {
                if (taskOf(r) !== bulkTask || !passF(k, r)) return;
                const p = posOf(k, r), q = p && mp.latLngToContainerPoint([p.lat, p.lng]);
                if (q && q.x >= a0 && q.x <= a1 && q.y >= b0 && q.y <= b1) res.push({ id: baseOf(k), lat: p.lat, lng: p.lng });
            });
            return res;
        }
        const only = selLayer();
        const x0 = Math.min(p1.x, p2.x), x1 = Math.max(p1.x, p2.x), y0 = Math.min(p1.y, p2.y), y1 = Math.max(p1.y, p2.y);
        const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(c => mp.containerPointToLatLng(c));
        const minLat = Math.min(...corners.map(c => c.lat)), maxLat = Math.max(...corners.map(c => c.lat));
        const minLng = Math.min(...corners.map(c => c.lng)), maxLng = Math.max(...corners.map(c => c.lng));
        const vis = m.layerVisibility || {};
        const sub = m.subLayerVisibility || {};
        const out = [];
        const inside = (it) => {
            const q = mp.latLngToContainerPoint([it.lat, it.lng]);
            return q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1;
        };
        if (vis.valves && m.spatialIndexValves && (!only || only === 'valves')) {
            const sv = sub.valves || {};
            m.spatialIndexValves.query(minLat, maxLat, minLng, maxLng, []).forEach(v => {
                const k = sv[v.cde || 'OTHER'] !== undefined ? (v.cde || 'OTHER') : 'OTHER';
                if (sv[k] === false) return;
                if (inside(v)) out.push(v);
            });
        }
        if (vis.billing && m.spatialIndexBilling && (!only || only === 'billing')) {
            m.spatialIndexBilling.query(minLat, maxLat, minLng, maxLng, []).forEach(b => {
                if (!m.billingShown(b)) return;
                if (inside(b)) out.push(b);
            });
        }
        if (window.FacilityEditor) {
            window.FacilityEditor.addedFeatures().forEach(a => {
                if (a._geom !== 'point' || (a._vis && vis[a._vis] === false)) return;
                if (only && a._vis !== only) return;
                if (a.lat < minLat || a.lat > maxLat || a.lng < minLng || a.lng > maxLng) return;
                if (inside(a)) out.push(a);
            });
        }
        // 조사항목 원으로만 보이는 시설(레이어를 꺼도 원은 보임)도 포함
        if (shown) {
            visible.forEach((rec, id) => {
                const p = posOf(id, rec);
                id = baseOf(id);
                if (!p || (only && layerKeyOf(id) !== only) || out.some(o => o.id === id)) return;
                if (p.lat < minLat || p.lat > maxLat || p.lng < minLng || p.lng > maxLng) return;
                if (inside(p)) out.push(Object.assign({ id }, p));
            });
        }
        return out;
    }

    // 누른 곳에서 가장 가까운 시설 1개
    function itemAt(cp) {
        const mp = map();
        const tol = isTouch() ? 22 : 12;
        const lb = labelAt(cp);   // 밸브명 라벨을 눌러도 그 밸브
        if (lb && (bulkTask === null || taskOf(targets.get(lb.k)) === bulkTask)) return { id: baseOf(lb.k), lat: lb.p.lat, lng: lb.p.lng };
        const items = itemsInRect({ x: cp.x - tol, y: cp.y - tol }, { x: cp.x + tol, y: cp.y + tol });
        let best = null, bd = Infinity;
        items.forEach(it => {
            const q = mp.latLngToContainerPoint([it.lat, it.lng]);
            const d = Math.hypot(q.x - cp.x, q.y - cp.y);
            if (d < bd) { bd = d; best = it; }
        });
        return best;
    }
    const BLOCK_TARGET = '.leaflet-control-container, .leaflet-popup, button, input, select, textarea, a, .survey-legend, .field-add-bar, .qg-edit-bar, .map-toolbar-group, #mapRightFabs, #svSelBar, #svBulk';
    function relPt(e) {
        const r = map().getContainer().getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    // 휴대폰: 한 손으로 지도 옮기기 (2026-12-16 사용자 요청). 꾹 누르면 그 손가락으로 지도 이동, 위쪽 단추로 이동 전용으로도 바꿈
    let hold = null, panMode = false;
    function setPanMode(v) {
        const mp = map();
        panMode = !!v;
        if (mp && mp.dragging && selecting) { if (panMode) mp.dragging.enable(); else mp.dragging.disable(); }
        if (mp) mp.getContainer().classList.toggle('survey-panning', panMode);
        document.querySelectorAll('#svSelBar [data-pan]').forEach(b => b.classList.toggle('on', (b.dataset.pan === '1') === panMode));
    }
    function showSelBar(on) {
        let bar = $('svSelBar');
        if (!on || !isTouch()) { if (bar) bar.remove(); return; }
        if (bar) return;
        bar = document.createElement('div');
        bar.id = 'svSelBar';
        bar.innerHTML = `<div class="ssb-row"><button type="button" data-pan="0" class="on"><i class="fa-solid fa-vector-square"></i> 고르기</button><button type="button" data-pan="1"><i class="fa-solid fa-hand"></i> 지도 이동</button></div><small>꾹 누른 뒤 끌면 지도가 움직입니다</small>`;
        bar.addEventListener('click', (e) => { const b = e.target.closest('[data-pan]'); if (b) setPanMode(b.dataset.pan === '1'); });
        map().getContainer().appendChild(bar);
        window.L.DomEvent.disableClickPropagation(bar);
        setTimeout(() => { const s = bar.querySelector('small'); if (s) s.remove(); }, 9000);
    }
    function onPointerDown(e) {
        if (!selecting || spacePan) return;
        pointers.add(e.pointerId);
        if (pointers.size > 1) { drag = null; if (hold) hold.cancel(); updateOverlay(); return; } // 두 손가락 = 지도 확대·이동
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.target && e.target.closest && e.target.closest(BLOCK_TARGET)) return;
        const p = relPt(e);
        drag = { id: e.pointerId, x0: p.x, y0: p.y, x: p.x, y: p.y, moved: false, shift: e.shiftKey, sub: e.ctrlKey || e.altKey || e.metaKey };
        if (hold && !panMode) hold.down(e, () => { drag = null; updateOverlay(); });
    }
    let moveRaf = 0;
    function onPointerMove(e) {
        if (hold && hold.move(e)) return;
        if (!drag || e.pointerId !== drag.id) return;
        const p = relPt(e);
        drag.x = p.x; drag.y = p.y;
        if (!drag.moved && Math.hypot(p.x - drag.x0, p.y - drag.y0) > (e.pointerType === 'mouse' ? 5 : 10)) {
            if (panMode) { drag = null; return; }   // '지도 이동'으로 둔 동안 끌기는 지도가 처리, 누르기만 고르기
            if (hold) hold.cancel();
            drag.moved = true;
            try { map().getContainer().setPointerCapture(e.pointerId); } catch (er) {}
        }
        if (drag.moved && !moveRaf) moveRaf = requestAnimationFrame(() => { moveRaf = 0; updateOverlay(); });
    }
    function onPointerUp(e) {
        pointers.delete(e.pointerId);
        if (hold && hold.up(e)) return;
        if (!drag || e.pointerId !== drag.id) return;
        const d = drag;
        drag = null;
        updateOverlay();
        if (e.type === 'pointercancel') return;
        const t0 = performance.now();
        if (d.moved) {
            const items = itemsInRect({ x: d.x0, y: d.y0 }, { x: d.x, y: d.y });
            if (d.sub) items.forEach(it => sel.delete(it.id));
            else {
                if (!d.shift) sel.clear();
                items.forEach(it => sel.set(it.id, { lat: it.lat, lng: it.lng }));
            }
            setHint(items.length ? `${d.sub ? '뺌' : '선택'} ${items.length}개` : '사각형 안에 보이는 시설이 없습니다');
        } else {
            // 그냥 누름: 시설이면 넣거나(없을 때) 빼기(있을 때)
            const it = itemAt({ x: d.x, y: d.y });
            // 빈 곳을 누르면 선택을 풂 (2026-12-12 사용자 요청, Shift 는 그대로 둠)
            if (!it) { if (!d.shift && !d.sub && sel.size) { sel.clear(); setHint(); redraw(); } return; }
            if (sel.has(it.id)) sel.delete(it.id);
            else sel.set(it.id, { lat: it.lat, lng: it.lng });
            setHint();
        }
        lastPickMs = performance.now() - t0;
        redraw();
    }
    let lastPickMs = 0;
    function onKey(e) {
        if (!selecting || e.code !== 'Space') return;
        const tag = (e.target && e.target.tagName) || '';
        if (/INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable)) return;
        const mp = map();
        e.preventDefault();
        if (e.type === 'keydown' && !spacePan) {
            spacePan = true; drag = null; updateOverlay();
            if (mp.dragging) mp.dragging.enable();
            mp.getContainer().classList.add('survey-panning');
        } else if (e.type === 'keyup' && spacePan) {
            spacePan = false;
            if (mp.dragging) mp.dragging.disable();
            mp.getContainer().classList.remove('survey-panning');
        }
    }

    function setHint() {
        const n = sel.size + ((PS() && PS().selCount()) || 0);
        const b = $('btnSurveyAssign'), c = $('svSelCount');
        if (c) { c.textContent = n > 999 ? '999+' : String(n); c.style.display = n ? '' : 'none'; }
        if (b) {
            b.classList.toggle('has-sel', !!n);
            b.title = n ? `조사항목 지정 (선택 ${n.toLocaleString()}개)` : '조사항목 지정 (먼저 지도에서 시설을 고르세요)';
        }
        syncBulk();
    }

    // ───────────────────────── 고른 조사항목 한꺼번에 바꾸기 (2026-12-16 사용자 요청) ─────────────────────────
    //  고른 것은 지도 선택(sel, 시설ID)과 같은 것을 씀. 상세창·작업 목록에서 고르면 그 작업(bulkTask)의 기록만 바꿈
    let bulkTask = null;      // 작업 하나 안에서 고르는 중이면 작업 이름
    let bulkFilter = '';      // 지도에서 고른 것이 여러 작업에 들어 있을 때 바꿀 작업 ('' = 켜 둔 작업 모두)
    let pickMode = false;     // [여러 개 고르기]: 누르면 이동하지 않고 고름 (휴대폰에는 Shift 가 없음)
    let anchor = null;        // Shift 범위의 시작
    function keysOfSel() {
        const out = [];
        sel.forEach((p, fid) => {
            (targets.has(fid) ? [fid] : []).concat(isoBy.get(fid) || []).forEach(k => {
                if (bulkTask !== null ? taskOf(targets.get(k)) === bulkTask && passF(k, targets.get(k)) : visible.has(k)) out.push(k);
            });
        });
        return out;
    }
    function bulkKeys() {
        const all = keysOfSel(), ts = [...new Set(all.map(k => taskOf(targets.get(k))))];
        if (!ts.includes(bulkFilter)) bulkFilter = '';
        return { keys: bulkFilter ? all.filter(k => taskOf(targets.get(k)) === bulkFilter) : all, tasks: ts };
    }
    function bulkHtml() {
        const { keys, tasks: ts } = bulkKeys();
        if (!keys.length) return '';
        const iso = keys.filter(k => targets.get(k).kind === 'iso').length, skip = sel.size - new Set(keysOfSel().map(baseOf)).size;
        return `<div class="sv-bulk"><div class="svb-h"><b>${keys.length.toLocaleString()}개 고름</b>${skip > 0 ? `<small>조사항목 아닌 ${skip.toLocaleString()}개는 빼고</small>` : ''}<button type="button" class="sv-link" data-bulk="clear">선택 해제</button></div>
            ${ts.length > 1 ? `<select class="svm-input" data-bulktask title="바꿀 작업"><option value="">켜 둔 작업 모두 (${ts.length}개 작업)</option>${ts.map(t => `<option value="${esc(t)}" ${t === bulkFilter ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>` : ''}
            ${iso < keys.length ? `<div class="svb-r">${Object.keys(ST).map(k => `<button type="button" data-bulk="st:${k}" style="--c:${ST[k].color}">${ST[k].name}</button>`).join('')}</div>` : ''}
            ${iso ? `<div class="svb-r">${Object.keys(ROLE).map(k => `<button type="button" data-bulk="rl:${k}" style="--c:${ROLE[k].color}">${ROLE[k].name}</button>`).join('')}<button type="button" data-bulk="rl:" style="--c:#64748B">구분 해제</button></div><div class="svb-r"><button type="button" data-bulk="op:OP" style="--c:${OP_COLOR.OP}">OP</button><button type="button" data-bulk="op:CL" style="--c:${OP_COLOR.CL}">CL</button><button type="button" data-bulk="op:NA" style="--c:${OP_COLOR.NA}">개폐 확인불가</button></div>` : ''}</div>`;
    }
    const panelSlot = () => { const s = document.querySelector('#facilityDetailContent .sv-iso-bulk'), sp = $('sidePanel'); return s && sp && !sp.classList.contains('collapsed') ? s : null; };
    function syncBulk() {
        const html = mode ? bulkHtml() : '', slots = [...document.querySelectorAll('#facilityDetailContent .sv-iso-bulk')];
        slots.forEach(s => { const on = bulkTask !== null && s.dataset.task === bulkTask; s.innerHTML = on ? html : ''; });
        document.querySelectorAll('[data-isogo], .sv-ti[data-fid]').forEach(b => {
            const k = b.dataset.isogo || b.dataset.fid;
            b.classList.toggle('pk', bulkTask !== null && sel.has(baseOf(k)) && targets.has(k) && taskOf(targets.get(k)) === bulkTask);
        });
        document.querySelectorAll('[data-pickmode]').forEach(b => b.classList.toggle('on', pickMode));
        document.querySelectorAll('[data-pickmap]').forEach(b => b.classList.toggle('on', selecting && b.dataset.pickmap === bulkTask));
        // 상세창에 이미 보이면 지도 위 막대는 지도에서 고르는 동안만
        let bar = $('svBulk');
        const inPanel = panelSlot() && bulkTask !== null && slots.some(s => s.dataset.task === bulkTask);
        if (!html || (inPanel && !selecting)) { if (bar) bar.remove(); return; }
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'svBulk';
            map().getContainer().appendChild(bar);
            window.L.DomEvent.disableClickPropagation(bar);
        }
        bar.classList.toggle('low', !!$('svSelBar'));
        bar.innerHTML = html;
    }
    function clearPick() { sel.clear(); anchor = null; if (!selecting) bulkTask = null; setHint(); redraw(); }
    // 상세창 밸브 단추·작업 목록 줄을 누름: 그냥 = 이동, Shift = 처음 누른 것부터 여기까지, Ctrl·[여러 개 고르기] = 하나씩 넣고 빼기
    function pickClick(key, order, e) {
        const task = taskOf(targets.get(key));
        if (!e.shiftKey && !e.ctrlKey && !e.metaKey && !pickMode) { anchor = key; goTo(key); return; }
        if (bulkTask !== task) { if (selecting) stopSelect(); sel.clear(); bulkTask = task; }
        const put = (k) => { const p = posOf(k, targets.get(k)); if (p) sel.set(baseOf(k), { lat: p.lat, lng: p.lng }); };
        if (e.shiftKey) {
            const a = order.indexOf(order.includes(anchor) ? anchor : order.includes(isoFocus) ? isoFocus : key), b = order.indexOf(key);
            order.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(put);
        } else {
            if (sel.has(baseOf(key))) sel.delete(baseOf(key)); else put(key);
            anchor = key;
        }
        setHint();
        redraw();
    }
    const keysOfTask = (task) => [...targets].filter(([k, r]) => taskOf(r) === task && passF(k, r)).map(([k]) => k);
    function pickAll(task) {
        const ks = keysOfTask(task), full = bulkTask === task && ks.length && ks.every(k => sel.has(baseOf(k)));
        if (bulkTask !== task) { if (selecting) stopSelect(); bulkTask = task; }
        sel.clear();
        if (!full) ks.forEach(k => { const p = posOf(k, targets.get(k)); if (p) sel.set(baseOf(k), { lat: p.lat, lng: p.lng }); });
        setHint();
        redraw();
    }
    function pickOnMap(task) {
        if (selecting && bulkTask === task) { stopSelect(); return; }
        if (hiddenTasks.has(task)) { hiddenTasks.delete(task); try { localStorage.setItem(LS_HIDDEN_TASKS, JSON.stringify([...hiddenTasks])); } catch (e) {} rebuild(); }
        if (!shown) setShown(true);
        startSelect(task);
        // 휴대폰: 상세창이 지도를 가리므로 닫고 고름
        const sp = $('sidePanel'), mp = map();
        if (sp && mp && !sp.classList.contains('collapsed') && sp.getBoundingClientRect().width > mp.getContainer().clientWidth * 0.8 && typeof window.closeSidePanel === 'function') window.closeSidePanel();
        syncBulk();
    }
    const pickTools = (task) => `<div class="sv-pick-tools"><button type="button" class="sv-mini" data-pickall="${esc(task)}" title="이 작업 전체 고르기 / 다시 누르면 해제">전체</button><button type="button" class="sv-mini ${pickMode ? 'on' : ''}" data-pickmode="1" title="켜 두면 누를 때마다 하나씩 고름 (PC 는 Shift·Ctrl 을 누른 채 눌러도 됨)">여러 개 고르기</button><button type="button" class="sv-mini ${selecting && bulkTask === task ? 'on' : ''}" data-pickmap="${esc(task)}" title="지도에서 끌어서 사각형으로 고르기">지도에서 고르기</button></div>`;
    document.addEventListener('click', (e) => {
        const b = e.target.closest && e.target.closest('[data-bulk], [data-pickall], [data-pickmode], [data-pickmap]');
        if (!b) return;
        const d = b.dataset;
        if (d.pickall !== undefined) pickAll(d.pickall);
        else if (d.pickmap !== undefined) pickOnMap(d.pickmap);
        else if (d.pickmode) { pickMode = !pickMode; syncBulk(); }
        else if (d.bulk === 'clear') clearPick();
        else bulkApply(d.bulk);
    });
    document.addEventListener('change', (e) => { if (e.target.matches && e.target.matches('[data-bulktask]')) { bulkFilter = e.target.value; syncBulk(); } });
    // Shift+누르기로 글자가 파랗게 선택되지 않게
    document.addEventListener('mousedown', (e) => { if ((e.shiftKey || e.ctrlKey) && e.target.closest && e.target.closest('[data-isogo], .sv-ti[data-fid]')) e.preventDefault(); });
    async function bulkApply(cmd) {
        const i = cmd.indexOf(':'), k = cmd.slice(0, i), v = cmd.slice(i + 1), { keys } = bulkKeys();
        const patch = k === 'st' ? { st: v } : k === 'rl' ? { rl: v } : { op: v };
        const todo = changing(keys, patch), what = patchName(patch);
        if (!todo.length) { alert(`고른 항목이 이미 모두 '${what}' 입니다.`); return; }
        if (todo.length > 1 && !confirm(`${todo.length.toLocaleString()}개를 '${what}'(으)로 바꿀까요?${todo.length < keys.length ? `\n(고른 ${keys.length.toLocaleString()}개 중 나머지는 이미 같거나 해당 없음)` : ''}`)) return;
        await patchMany(todo, patch, '');
    }
    const patchName = (p) => (p.st ? ST[p.st].name : 'rl' in p ? (p.rl ? ROLE[p.rl].name : '구분 해제') : p.op ? OP_NAME[p.op] : '개폐 확인 지움');
    const changing = (keys, p) => keys.filter(k => {
        const r = targets.get(k);
        if (!r) return false;
        if (p.st) return r.kind !== 'iso' && r.st !== p.st;
        return r.kind === 'iso' && ('rl' in p ? roleOf(r) !== p.rl : (r.op || '') !== p.op);
    });
    // 조사 상태·구분·개폐를 저장 (1개든 여러 개든). 바뀌는 칸만 써서, 함께 조사하는 사람이 고친 다른 칸을 덮지 않음
    async function patchMany(keys, patch, memo) {
        keys = changing(keys, patch);
        if (!keys.length) return 'none';
        const by = whoAmI();
        if (!by) return 'cancel';
        const now = new Date().toISOString(), updates = {}, next = {}, what = patchName(patch);
        let first = null;
        keys.forEach(key => {
            const rec = targets.get(key), fid = baseOf(key), hk = newKey(fid), nm = isoName(rec), set = {};
            if (patch.st) Object.assign(set, { st: patch.st, at: now, by, memo: memo || null });
            else if ('rl' in patch) Object.assign(set, { rl: patch.rl || null, bv: patch.rl === 'bv' ? 1 : null });
            else Object.assign(set, patch.op ? { op: patch.op, opAt: now, opBy: by } : { op: null, opAt: null, opBy: null });
            const n = next[key] = Object.assign({}, rec);
            Object.keys(set).forEach(f => { updates[`${PATH}/${key}/${f}`] = set[f]; if (set[f] === null) delete n[f]; else n[f] = set[f]; });
            const h = { at: now, by, memo: patch.st ? memo || '' : `${nm ? nm + ' ' : ''}${what}`, kind: kindOfRec(fid, rec), task: (rec.task || '') + (nm ? ' ' + nm : ''), layer: rec.layer || layerName(fid), changes: {} };
            if (patch.st) h.survey = patch.st;
            updates[`${BASE}/history/${fid}/${hk}`] = h;
            if (!first) first = { fid, hk, rec, nm };
        });
        // 수정사항 목록에는 한 번에 바꾼 것을 한 줄로 (이력은 시설마다 남음)
        updates[`${BASE}/recent/${first.hk}`] = { fid: first.fid, at: now, by, layer: first.rec.layer || layerName(first.fid), code: first.rec.task || '조사', summary: `${first.nm ? first.nm + ' ' : ''}${keys.length > 1 ? `외 ${keys.length - 1}개 ` : ''}${patch.st ? '' : '조사 '}${what}` };
        const r = await writeUpdates(updates);
        if (r === 'error') { alert('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'); return r; }
        Object.assign(raw, next);
        try { localStorage.setItem(LS_CACHE, JSON.stringify(raw)); } catch (e) {}
        rebuild();
        refreshPanel();
        if (r !== 'ok') alert(`[${what}] ${resultMsg(r)}`);
        return r;
    }

    function startSelect(task) {
        const mp = map();
        if (!mp) return;
        if (selecting) stopSelect();
        task = typeof task === 'string' ? task : null;
        if (task !== bulkTask) sel.clear();
        bulkTask = task;
        bulkFilter = '';
        if (window.FieldAdd && window.FieldAdd.isDrawing()) window.FieldAdd.stop();
        if (PS() && PS().isActive()) PS().setActive(false);   // 시설 고르기와 수압측정 지점 찍기는 함께 안 함
        selecting = true;
        drag = null;
        pointers.clear();
        ensureOverlay();
        const c = mp.getContainer();
        c.addEventListener('pointerdown', onPointerDown, true);
        window.addEventListener('pointermove', onPointerMove, true);
        window.addEventListener('pointerup', onPointerUp, true);
        window.addEventListener('pointercancel', onPointerUp, true);
        document.addEventListener('keydown', onKey, true);
        document.addEventListener('keyup', onKey, true);
        if (mp.dragging) { dragWas = mp.dragging.enabled(); mp.dragging.disable(); }
        if (mp.boxZoom) mp.boxZoom.disable();
        if (mp.doubleClickZoom) mp.doubleClickZoom.disable();
        c.classList.add('survey-selecting');
        document.body.classList.add('survey-sel-on');
        $('svTaskSelect') && $('svTaskSelect').classList.add('active');
        hold = window.gisHoldPan ? window.gisHoldPan(mp) : null;
        panMode = false;
        showSelBar(true);
        // 원래 심볼이 보여야 고르기 쉬우므로, 고르는 동안에도 조사항목 원은 그대로 둠
        setHint();
    }
    function stopSelect() {
        const mp = map();
        selecting = false;
        drag = null;
        spacePan = false;
        panMode = false;
        if (hold) { hold.cancel(); hold = null; }
        showSelBar(false);
        pointers.clear();
        if (bulkTask === null) sel.clear();   // 작업 안에서 고른 것은 끝낸 뒤에도 남겨 상세창·막대에서 바꿀 수 있게
        if (mp) {
            const c = mp.getContainer();
            c.removeEventListener('pointerdown', onPointerDown, true);
            window.removeEventListener('pointermove', onPointerMove, true);
            window.removeEventListener('pointerup', onPointerUp, true);
            window.removeEventListener('pointercancel', onPointerUp, true);
            document.removeEventListener('keydown', onKey, true);
            document.removeEventListener('keyup', onKey, true);
            if (mp.dragging && dragWas !== false) mp.dragging.enable();
            if (mp.boxZoom) mp.boxZoom.enable();
            if (mp.doubleClickZoom) mp.doubleClickZoom.enable();
            c.classList.remove('survey-selecting', 'survey-panning');
        }
        updateOverlay();
        document.body.classList.remove('survey-sel-on');
        $('svTaskSelect') && $('svTaskSelect').classList.remove('active');
        setHint();
        redraw();
    }

    // ───────────────────────── 조사 종류 (나중에 종류별 조사 항목·보고서 양식을 붙임) ─────────────────────────
    // 밸브조사(감압밸브 제외) · 감압밸브조사(SA204, 양식이 다름) · 수용가조사 · 기타(누수지점 등)
    function kindOf(id) {
        const it = itemById(id);
        if (/^VLV-/.test(id)) return it && it.cde === 'SA204' ? 'prv' : 'valve';
        if (/^BIL-/.test(id)) return 'consumer';
        if (it && it._added) {
            if (it.t === 'valve') return it.cde === 'SA204' ? 'prv' : 'valve';
            if (it.t === 'consumer') return 'consumer';
        }
        return 'other';
    }
    const kindOfRec = (id, rec) => (rec && KIND[rec.kind] ? rec.kind : kindOf(id));

    function blockNameOf(p) {
        return p && mm() && mm().findContainingBlock ? (mm().findContainingBlock(p.lat, p.lng) || '') : '';
    }
    function defaultTaskName(kind, ids) {
        // 가장 많이 들어간 블록 이름 + 조사 종류 + 날짜
        const cnt = new Map();
        ids.slice(0, 400).forEach(id => {
            const b = blockNameOf(sel.get(id));
            if (b) cnt.set(b, (cnt.get(b) || 0) + 1);
        });
        const sum = [...cnt.values()].reduce((a, b) => a + b, 0);
        let blk = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0];
        if (blk && blk[1] / sum < 0.6) blk = null; // 여러 블록에 걸치면 블록 이름은 넣지 않음
        const d = new Date();
        return `${blk ? blk[0] + ' ' : ''}${KIND[kind].name} ${d.getMonth() + 1}/${d.getDate()}`;
    }

    const ISO_ROWS = 80;
    const roleOpts = (v) => `<option value="" ${v === '' ? 'selected' : ''}>구분 없음</option>` + Object.keys(ROLE).map(k => `<option value="${k}" ${k === v ? 'selected' : ''}>${ROLE[k].name}</option>`).join('');
    const roleGuess = (id) => { const it = itemById(id) || {}; return kindOf(id) === 'consumer' ? 'pr' : it.cde === 'SA202' ? 'dr' : ''; };
    const roleBrief = (t) => Object.keys(ROLE).map(k => [ROLE[k].tag, t.ids.filter(id => roleOf(targets.get(id)) === k).length]).filter(x => x[1]).map(x => x.join(' ')).join(' · ') || '구분 없음';
    // 조사항목 지정 창: 선택한 시설을 조사 종류별로 나눠 각각 작업으로 만듦
    function assign() {
        const pIds = PS() ? PS().selIds() : [];
        if (!sel.size && !pIds.length) return;
        const ids = [...sel.keys()];
        const already = ids.filter(id => targets.has(id));
        const pos = new Map(sel);   // 창이 열린 뒤 선택이 바뀌어도 위치를 잃지 않게
        // 밸브·수용가는 이미 다른 조사에 들어 있어도 '고립 및 단계'에 넣을 수 있음 (열쇠를 따로 씀). 수용가는 수압측정 자리로 씀
        const valvesOf = {};
        ids.forEach(id => { const k = kindOf(id); if (k === 'valve' || k === 'prv' || k === 'consumer') (valvesOf[k] = valvesOf[k] || []).push(id); });
        const groups = {};
        ids.filter(id => !targets.has(id)).forEach(id => { (groups[kindOf(id)] = groups[kindOf(id)] || []).push(id); });
        if (pIds.length) groups.pressure = pIds;
        const pRaw = PS() ? PS()._state().raw : {};
        const pInTask = pIds.filter(id => pRaw[id] && String(pRaw[id].task || '').trim());
        const fresh = Object.keys(KIND).filter(k => groups[k] && groups[k].length);
        const kinds = Object.keys(KIND).filter(k => fresh.includes(k) || valvesOf[k]);
        kinds.forEach(k => { groups[k] = groups[k] || []; });
        const isoOnly = (k) => !groups[k].length;      // 모두 이미 조사항목인 묶음 → 고립 및 단계로만 넣을 수 있음
        if (!kinds.length) {
            // 모두 이미 조사항목 → 조사항목에서 해제할지 물음 (예전 [항목 해제] 버튼 대신)
            if (confirm(`선택한 시설 ${ids.length}개는 모두 이미 조사항목입니다.\n조사항목에서 해제할까요?`)) {
                unassign(ids).then(ok => { if (ok) { sel.clear(); setHint(); redraw(); } });
            }
            return;
        }
        // 기존 작업 중 같은 종류(밸브 묶음은 밸브조사·경계밸브조사)인 것: 누락분을 기존 작업에 더할 수 있게 함
        const allTasks = tasks();
        const compat = (k) => allTasks.filter(t => (valvesOf[k] && t.kind === 'iso') || (!isoOnly(k) && (k === 'valve' ? (t.kind === 'valve' || t.kind === 'boundary') : t.kind === k)));
        const KOPT = { valve: ['valve', 'boundary', 'iso'], prv: ['prv', 'iso'], consumer: ['consumer', 'iso'] };
        const kopts = (k) => (KOPT[k] || []).filter(o => o === 'iso' || !isoOnly(k));
        const box = openModal('조사항목 지정', `
            <div class="svm-note">선택한 ${ids.length ? `시설 ${ids.length}개` : ''}${ids.length && pIds.length ? ' · ' : ''}${pIds.length ? `수압측정 지점 ${pIds.length}개` : ''}를 조사 종류별로 나눠 새 작업을 만들거나 기존 작업에 더합니다.${already.length ? `<br><b>이미 조사항목인 ${already.length}개</b>는 그대로 둡니다.` : ''}${pInTask.length ? `<br>수압측정 지점 중 <b>다른 작업에 든 ${pInTask.length}개</b>는 옮기지 않고 같은 자리의 <b>새 측정</b>으로 만듭니다(지난 측정 자료는 그대로).` : ''}</div>
            ${kinds.map(k => {
                const ex = compat(k);
                return `
            <div class="svm-kind">
                <label class="svm-kind-head"><input type="checkbox" data-kind="${k}" ${isoOnly(k) && fresh.length ? '' : 'checked'}>
                    <span class="sv-kind-badge" style="--kc:${KIND[k].color}">${k === 'valve' ? '밸브' : KIND[k].name}</span> <b data-cnt="${k}">${groups[k].length || (valvesOf[k] || []).length}개</b>${isoOnly(k) ? ' <small class="svm-hint">이미 다른 조사항목</small>' : ''}</label>
                    ${k === 'pressure' ? '<div class="svm-hint">민원·블록별로 작업 이름을 정하세요. 예: 삼방동 수압저하 수압측정, 내외4블록 수압측정. 지점 번호(P1·P2…)는 작업 안에서 블록마다 매겨집니다.</div>' : ''}
                <div class="svm-dest">
                    <label class="svm-dest-opt"><input type="radio" name="svmDest_${k}" value="new" checked> 새 작업</label>
                    <div class="svm-dest-body" data-destbody="${k}:new">
                        ${valvesOf[k] ? `<select class="svm-input svm-kind-sel" data-kindsel="${k}">${kopts(k).map(o => `<option value="${o}">${KIND[o].name}</option>`).join('')}</select>
                        <div class="svm-hint" data-bhint="${k}" style="display:none">블록 경계 제수변 조사라면 '경계밸브조사'를 고르세요. 경계 밸브만 고르려면 조건 선택의 '블록 경계까지 거리'를 쓰면 됩니다.</div>` : ''}
                        <input type="text" class="svm-input" data-task="${k}" value="${esc(k === 'pressure' ? PS().defaultTaskName(groups[k]) : defaultTaskName(isoOnly(k) ? 'iso' : k, isoOnly(k) ? valvesOf[k] : groups[k]))}" placeholder="${k === 'pressure' ? '예: 삼방동 수압저하 수압측정' : '작업 이름'}">
                    </div>
                    <label class="svm-dest-opt ${ex.length ? '' : 'disabled'}"><input type="radio" name="svmDest_${k}" value="old" ${ex.length ? '' : 'disabled'}> 기존 작업에 추가${ex.length ? '' : ' <small>(같은 종류 작업 없음)</small>'}</label>
                    ${ex.length ? `<div class="svm-dest-body" data-destbody="${k}:old" style="display:none">
                        <select class="svm-input" data-oldtask="${k}">${ex.map((t, i) => `<option value="${i}">${esc(t.name)} · ${KIND[t.kind].name} ${t.ids.length}개 (${t.pz ? `측정 완료 ${t.done}` : t.kind === 'iso' ? roleBrief(t) : `미조사 ${t.todo}`})</option>`).join('')}</select>
                    </div>` : ''}
                </div>
                ${valvesOf[k] ? `<div class="svm-iso" data-iso="${k}" style="display:none">
                    <div class="svm-iso-h"><b>이름 · 구분</b><button type="button" class="sv-mini" data-isofill="${k}" title="밸브 V01·V02 …, 수압측정 P01 …, 퇴수위치 D01 …">빈칸 이름 채우기</button><label class="svm-iso-all">모두 <select class="svm-input" data-isorlall="${k}"><option value="-">따로따로</option>${roleOpts(null)}</select></label></div>
                    <div class="svm-iso-list">${valvesOf[k].slice(0, ISO_ROWS).map((id, i) => { const lb = itemLabel(id), it = itemById(id) || {}; return `<div class="svm-iso-row"><span>${i + 1}. ${esc(lb.t)}${it.dia && !String(lb.t).includes(String(it.dia)) ? ` Ø${esc(it.dia)}` : ''} <small>${esc(lb.s)}</small></span><input type="text" class="svm-input" maxlength="12" data-isoname="${esc(id)}" placeholder="V11 · 예비1"><select class="svm-input" data-isorl="${esc(id)}" title="구분">${roleOpts(roleGuess(id))}</select></div>`; }).join('')}</div>
                    <div class="svm-hint">비워 두어도 됩니다. 지정한 뒤 지도에서 눌러 하나씩 넣거나 고칠 수 있습니다. 퇴수밸브는 퇴수위치, 수용가는 수압측정으로 미리 골라 둡니다.</div>
                </div>` : ''}
            </div>`;
            }).join('')}
        `, [{ label: '취소' }, ...(!fresh.length ? [{ label: '조사항목에서 해제', onClick: async () => { const ok = await unassign(ids); if (ok) { sel.clear(); setHint(); redraw(); } return !!ok; } }] : []), { label: '조사항목 지정', primary: true, onClick: async () => {
            const picked = kinds.filter(k => box.querySelector(`input[data-kind="${k}"]`).checked);
            if (!picked.length) { alert('지정할 조사 종류를 하나 이상 고르세요.'); return false; }
            const by = whoAmI();
            if (!by) return false;
            const now = new Date().toISOString();
            const updates = {};
            const summary = [], isoDone = [];
            // 수압측정 지점은 js/pressureSurvey.js 가 저장 (survey/pressure/{PZ}.task)
            if (picked.includes('pressure')) {
                const dest = (box.querySelector('input[name="svmDest_pressure"]:checked') || {}).value || 'new';
                const task = dest === 'old' ? compat('pressure')[+box.querySelector('select[data-oldtask="pressure"]').value].name
                    : ((box.querySelector('input[data-task="pressure"]').value || '').trim() || PS().defaultTaskName(groups.pressure));
                const pr = await PS().assignTask(groups.pressure, task, by);
                if (pr.res === 'error') { alert('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'); return false; }
                summary.push(`${dest === 'old' ? '' : '새 작업 '}${task} 수압측정 ${pr.n}개${pr.copied ? ` (새 측정 ${pr.copied}개)` : ''}`);
                hiddenTasks.delete('pz:' + task);
            }
            picked.filter(k => k !== 'pressure').forEach(k => {
                const dest = (box.querySelector(`input[name="svmDest_${k}"]:checked`) || {}).value || 'new';
                let kind, task;
                if (dest === 'old') {
                    const t = compat(k)[+box.querySelector(`select[data-oldtask="${k}"]`).value];
                    kind = t.kind; task = t.name;
                    if (kind !== 'iso') summary.push(`${task}에 ${groups[k].length}개 추가 (→ ${t.ids.length + groups[k].length}개)`);
                } else {
                    const ks = box.querySelector(`select[data-kindsel="${k}"]`);
                    kind = ks ? ks.value : k;
                    task = (box.querySelector(`input[data-task="${k}"]`).value || '').trim() || defaultTaskName(kind, groups[k]);
                    // 같은 이름의 다른 종류 작업과 섞이지 않게 함
                    if (kind === 'iso') while (allTasks.some(t => t.name === task && t.kind !== 'iso')) task += ' (고립 및 단계)';
                    if (kind !== 'iso') summary.push(`새 작업 ${task} ${groups[k].length}개`);
                }
                if (kind === 'iso') {
                    let add = 0, named = 0;
                    valvesOf[k].forEach((id, i) => {
                        const inp = box.querySelector(`input[data-isoname="${id}"]`), nm = inp ? inp.value.trim() : '';
                        const p = pos.get(id), had = (isoBy.get(id) || []).find(x => taskOf(targets.get(x)) === task);
                        if (had) {   // 이 작업에 이미 있는 밸브: 이름을 적었으면 이름만 고침
                            if (nm && nm !== isoName(raw[had])) { raw[had] = Object.assign({}, raw[had], { name: nm }); updates[PATH + '/' + had] = raw[had]; named++; }
                            return;
                        }
                        const rec = { st: 'todo', kind, task, at: now, by, layer: layerName(id), lat: Math.round(p.lat * 1e7) / 1e7, lng: Math.round(p.lng * 1e7) / 1e7 };
                        if (nm) { rec.name = nm; named++; }
                        const rs = box.querySelector(`select[data-isorl="${id}"]`), ra = box.querySelector(`select[data-isorlall="${k}"]`);
                        const rl = rs ? rs.value : ra && ra.value !== '-' ? ra.value : roleGuess(id);   // 목록에 안 나온(80개 넘는) 것은 '모두' 값
                        if (rl) { rec.rl = rl; if (rl === 'bv') rec.bv = 1; }
                        const key = id + '~' + Date.now().toString(36) + i.toString(36);
                        updates[PATH + '/' + key] = rec;
                        raw[key] = rec;
                        add++;
                    });
                    isoDone.push(k);
                    summary.push(`${task} ${k === 'consumer' ? '수용가' : '밸브'} ${add}개 추가 · 이름 ${named}개${add < valvesOf[k].length ? ` (이미 들어 있던 것 ${valvesOf[k].length - add}개)` : ''}`);
                    hiddenTasks.delete(task);
                    return;
                }
                // 수용가조사: 조서의 조사번호를 블록 → 지번 순으로, 기존 작업이면 이어서 매김
                let sno = 0;
                if (kind === 'consumer') {
                    const same = [...targets.values()].filter(r => taskOf(r) === task);
                    sno = Math.max(same.length, ...same.map(r => +r.sno || 0));
                    const sk = new Map(groups[k].map(id => { const it = itemById(id) || {}; return [id, `${it.blk || ''} ${it.oaddr || it.addr || ''}`]; }));
                    groups[k].sort((a, b) => natCmp(sk.get(a), sk.get(b)));
                }
                groups[k].forEach(id => {
                    const p = pos.get(id);
                    const rec = { st: 'todo', kind, task, at: now, by, layer: layerName(id), lat: Math.round(p.lat * 1e7) / 1e7, lng: Math.round(p.lng * 1e7) / 1e7 };
                    if (kind === 'consumer') rec.sno = ++sno;
                    updates[PATH + '/' + id] = rec;
                    raw[id] = rec;
                });
            });
            const r = Object.keys(updates).length ? await writeUpdates(updates) : 'ok';
            if (r === 'error') { alert('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'); return false; }
            try { localStorage.setItem(LS_CACHE, JSON.stringify(raw)); } catch (e) {}
            // 이번에 지정한 종류만 선택에서 빼고, 지정하지 않은 종류는 선택에 남겨 둠
            picked.filter(k => k !== 'pressure').forEach(k => (isoDone.includes(k) ? valvesOf[k] : groups[k]).forEach(id => sel.delete(id)));
            dropFilter(new Set(Object.values(updates).map(v => taskOf(v))));   // 새로 넣은 것이 안 보이지 않게
            rebuild();
            setHint();
            redraw();
            if (!shown) setShown(true);
            refreshPanel();
            alert(`[조사항목 지정]\n${summary.join('\n')}\n${resultMsg(r)}`);
            return true;
        } }]);
        // 고른 조사 종류(또는 기존 작업의 종류)가 고립 및 단계이면 밸브명 칸을 보여 줌
        const syncIso = () => kinds.filter(k => valvesOf[k]).forEach(k => {
            const dest = (box.querySelector(`input[name="svmDest_${k}"]:checked`) || {}).value || 'new';
            const ks = box.querySelector(`select[data-kindsel="${k}"]`), os = box.querySelector(`select[data-oldtask="${k}"]`);
            const iso = dest === 'old' ? !!os && compat(k)[+os.value].kind === 'iso' : !!ks && ks.value === 'iso';
            box.querySelector(`[data-iso="${k}"]`).style.display = iso ? '' : 'none';
            box.querySelector(`[data-cnt="${k}"]`).textContent = (iso ? valvesOf[k] : groups[k]).length + '개';
            const bh = box.querySelector(`[data-bhint="${k}"]`); if (bh) bh.style.display = iso || k !== 'valve' ? 'none' : '';
        });
        box.addEventListener('change', () => setTimeout(syncIso, 0));
        box.querySelectorAll('[data-isofill]').forEach(b => b.addEventListener('click', () => {
            const ins = [...b.closest('.svm-iso').querySelectorAll('[data-isoname]')], used = new Set([...box.querySelectorAll('[data-isoname]')].map(x => x.value.trim().toUpperCase()).filter(Boolean)), n = {};
            // 기존 작업에 더하는 중이면 그 작업에서 이미 쓴 이름은 건너뜀
            const k = b.dataset.isofill, old = (box.querySelector(`input[name="svmDest_${k}"]:checked`) || {}).value === 'old' && box.querySelector(`select[data-oldtask="${k}"]`);
            if (old) compat(k)[+old.value].ids.forEach(id => used.add(isoName(targets.get(id)).toUpperCase()));
            ins.forEach(x => {
                if (x.value.trim()) return;
                const rs = x.closest('.svm-iso-row').querySelector('[data-isorl]'), p = (ROLE[rs && rs.value] || ROLE.bv).p;
                let t; do { n[p] = (n[p] || 0) + 1; t = p + String(n[p]).padStart(2, '0'); } while (used.has(t));
                used.add(t);
                x.value = t;
            });
        }));
        box.querySelectorAll('[data-isorlall]').forEach(a => a.addEventListener('change', () => { if (a.value !== '-') a.closest('.svm-iso').querySelectorAll('[data-isorl]').forEach(x => { x.value = a.value; }); }));
        syncIso();
        box.querySelectorAll('input[type=radio][name^="svmDest_"]').forEach(r => r.addEventListener('change', () => {
            const k = r.name.slice(8);
            box.querySelectorAll(`[data-destbody^="${k}:"]`).forEach(b => { b.style.display = b.dataset.destbody === k + ':' + r.value ? '' : 'none'; });
        }));
    }

    // ───────────────────────── 조건으로 선택 (레이어 · 범위 · 필드 조건 AND/OR) ─────────────────────────
    const Q_LAYERS = {
        valves: {
            name: '밸브류',
            list: () => ((mm() && mm().gisData) || {}).valves || [],
            fields: [
                { k: 'cde', l: '밸브 종류', type: 'enum', get: (v) => v.cde, opts: () => [['SA200', '제수변'], ['SA910', '제수변(원형)'], ['SA201', '역지밸브'], ['SA119', '소화전'], ['SA203', '공기변'], ['SA202', '퇴수밸브'], ['SA205', '안전밸브'], ['SA204', '감압변'], ['SA220', '밸브기타']] },
                { k: 'dia', l: '구경(mm)', type: 'num', get: (v) => v.dia },
                { k: 'turn', l: '회전수', type: 'num', get: (v) => v.turn },
                { k: 'name', l: '규격·명칭', type: 'text', get: (v) => v.name },
                { k: 'ftr', l: '관리번호', type: 'num', attr: true, get: (v, a) => a.ftr },
                { k: 'year', l: '설치년도', type: 'num', attr: true, get: (v, a) => (a.ist ? parseInt(String(a.ist).slice(0, 4), 10) : null) },
                { k: 'bdist', l: '블록 경계까지 거리(m)', type: 'num', get: (v) => blockEdgeDist(v) },
                { k: 'id', l: '시설번호(VLV-)', type: 'text', get: (v) => v.id }
            ]
        },
        billing: {
            name: '부과 수용가',
            list: () => ((mm() && mm().gisData) || {}).billingConsumers || [],
            fields: [
                { k: 'cat', l: '업종', type: 'enum', get: (b) => b.cat },
                { k: 'blk', l: '부과 블록명', type: 'enum', get: (b) => b.blk },
                { k: 'dia', l: '계량기 구경(mm)', type: 'num', get: (b) => b.dia },
                { k: 'use', l: '사용량(m³)', type: 'num', get: (b) => b.use },
                { k: 'day', l: '일평균 사용량', type: 'num', get: (b) => b.day },
                { k: 'cls', l: '상태(정상/빈값=폐전)', type: 'enum', get: (b) => b.cls },
                { k: 'name', l: '수용가명', type: 'text', get: (b) => b.name },
                { k: 'cno', l: '수용가번호', type: 'text', get: (b) => b.cno },
                { k: 'mno', l: '계량기번호', type: 'text', get: (b) => b.mno },
                { k: 'addr', l: '도로명 주소', type: 'text', get: (b) => b.addr },
                { k: 'oaddr', l: '지번 주소', type: 'text', get: (b) => b.oaddr }
            ]
        }
    };
    // 가장 가까운 블록 경계선까지 거리(m). 경계밸브 고르기용, 시설마다 한 번만 계산해 둠
    let blockSegs = null;
    let blockSegsVer = 0;
    // 레이어 수정으로 블록 경계가 바뀌면 거리 캐시를 버림
    document.addEventListener('gis-blocks-changed', () => { blockSegs = null; blockSegsVer++; });
    function blockEdgeDist(it) {
        if (it._bdist !== undefined && it._bdistV === blockSegsVer) return it._bdist;
        const g = (mm() && mm().gisData) || {};
        if (!blockSegs) {
            blockSegs = [];
            const C = 1 / 0.009; // 셀 크기 약 0.009도(약 800m)
            blockSegs.grid = new Map();
            (g.blocks || []).forEach(b => {
                const cs = b.coordinates || [];
                for (let i = 0; i < cs.length; i++) {
                    const a = cs[i], c = cs[(i + 1) % cs.length];
                    const seg = [a[0], a[1], c[0], c[1]];
                    const x0 = Math.floor(Math.min(a[1], c[1]) * C), x1 = Math.floor(Math.max(a[1], c[1]) * C);
                    const y0 = Math.floor(Math.min(a[0], c[0]) * C), y1 = Math.floor(Math.max(a[0], c[0]) * C);
                    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
                        const key = x + ',' + y;
                        if (!blockSegs.grid.has(key)) blockSegs.grid.set(key, []);
                        blockSegs.grid.get(key).push(seg);
                    }
                }
            });
            blockSegs.C = C;
        }
        const C = blockSegs.C, gx = Math.floor(it.lng * C), gy = Math.floor(it.lat * C);
        const kx = 111320 * Math.cos(it.lat * Math.PI / 180), ky = 111320;
        let best = Infinity;
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
            const list = blockSegs.grid.get((gx + dx) + ',' + (gy + dy));
            if (!list) continue;
            for (const s of list) {
                const ax = (s[1] - it.lng) * kx, ay = (s[0] - it.lat) * ky, bx = (s[3] - it.lng) * kx, by = (s[2] - it.lat) * ky;
                const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy;
                const t = L2 ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / L2)) : 0;
                const d = Math.hypot(ax + t * vx, ay + t * vy);
                if (d < best) best = d;
            }
        }
        it._bdist = best === Infinity ? 9999 : Math.round(best * 10) / 10;
        it._bdistV = blockSegsVer;
        return it._bdist;
    }

    const Q_OPS = {
        num: [['=', '='], ['!=', '≠'], ['>', '>'], ['>=', '≥'], ['<', '<'], ['<=', '≤'], ['in', '다음 중 하나'], ['empty', '비어 있음']],
        text: [['has', '포함'], ['=', '='], ['!=', '≠'], ['start', '~로 시작'], ['in', '다음 중 하나'], ['empty', '비어 있음']],
        enum: [['=', '='], ['!=', '≠'], ['in', '다음 중 하나'], ['has', '포함'], ['empty', '비어 있음']]
    };
    function testCond(val, op, want, type) {
        const s = val === undefined || val === null ? '' : String(val).trim();
        if (op === 'empty') return s === '' || (type === 'num' && Number(val) === 0);
        const list = String(want).split(',').map(x => x.trim()).filter(Boolean);
        if (type === 'num') {
            const n = Number(val), w = Number(want);
            if (s === '' || isNaN(n)) return false;
            if (op === 'in') return list.some(x => Number(x) === n);
            if (op === '=') return n === w;
            if (op === '!=') return n !== w;
            if (op === '>') return n > w;
            if (op === '>=') return n >= w;
            if (op === '<') return n < w;
            if (op === '<=') return n <= w;
            return false;
        }
        const a = s.toLowerCase(), w = String(want).trim().toLowerCase();
        if (op === 'in') return list.some(x => x.toLowerCase() === a);
        if (op === '=') return a === w;
        if (op === '!=') return a !== w;
        if (op === 'has') return a.includes(w);
        if (op === 'start') return a.startsWith(w);
        return false;
    }

    async function openQuery() {
        if (!mode) return;
        if (window.FacilityEditor && window.FacilityEditor.loadAttrs) await window.FacilityEditor.loadAttrs();
        const blocks = (((mm() && mm().gisData) || {}).blocks || []).map(b => b.name).filter(Boolean).sort((a, b) => a.localeCompare(b, 'ko'));
        const box = openModal('조건으로 선택', `
            <div class="svm-row"><span class="svm-lbl">대상 레이어</span>
                <select class="svm-input" id="svqLayer">${Object.keys(Q_LAYERS).map(k => `<option value="${k}">${Q_LAYERS[k].name}</option>`).join('')}</select></div>
            <div class="svm-row"><span class="svm-lbl">범위</span>
                <select class="svm-input" id="svqArea"><option value="view">지금 보이는 화면</option><option value="block">블록 지정</option><option value="all">김해 전체</option></select></div>
            <div class="svm-row" id="svqBlockRow" style="display:none;"><span class="svm-lbl">블록</span>
                <select class="svm-input" id="svqBlock">${blocks.map(b => `<option>${esc(b)}</option>`).join('')}</select></div>
            <div class="svm-row"><span class="svm-lbl">조건 연결</span>
                <div class="svm-seg"><label><input type="radio" name="svqJoin" value="and" checked> 모두 만족 (AND)</label><label><input type="radio" name="svqJoin" value="or"> 하나라도 (OR)</label></div></div>
            <div id="svqConds" class="svm-conds"></div>
            <button type="button" class="svm-add" id="svqAdd"><i class="fa-solid fa-plus"></i> 조건 추가</button>
            <div class="svm-hint">값 여러 개는 '다음 중 하나'에 쉼표로 적습니다 (예: SA200, SA204). 조건이 없으면 범위 안의 시설 전체를 고릅니다.</div>
            <div class="svm-result" id="svqResult"></div>
        `, [
            { label: '닫기' },
            { label: '<i class="fa-solid fa-magnifying-glass"></i> 찾기', stay: true, onClick: () => { runQuery(box, false); return false; } },
            { label: '선택에 추가', primary: true, onClick: () => runQuery(box, true) }
        ]);
        const condBox = box.querySelector('#svqConds');
        const layerSel = box.querySelector('#svqLayer');
        const addCond = () => {
            const L = Q_LAYERS[layerSel.value];
            const row = document.createElement('div');
            row.className = 'svm-cond';
            row.innerHTML = `<select class="svm-input svq-f">${L.fields.map(f => `<option value="${f.k}">${esc(f.l)}</option>`).join('')}</select>
                <select class="svm-input svq-op"></select>
                <input class="svm-input svq-v" list="svqList_${Math.random().toString(36).slice(2, 7)}" placeholder="값">
                <datalist></datalist>
                <button type="button" class="svm-del" title="조건 지우기"><i class="fa-solid fa-xmark"></i></button>`;
            const fSel = row.querySelector('.svq-f'), opSel = row.querySelector('.svq-op'), vIn = row.querySelector('.svq-v'), dl = row.querySelector('datalist');
            dl.id = vIn.getAttribute('list');
            const sync = () => {
                const f = L.fields.find(x => x.k === fSel.value);
                opSel.innerHTML = Q_OPS[f.type].map(o => `<option value="${o[0]}">${o[1]}</option>`).join('');
                vIn.type = 'text';
                vIn.inputMode = f.type === 'num' ? 'decimal' : 'text';
                // 값 고르기 도움말: 정해진 값(종류·업종 등)은 목록으로 제시
                let opts = [];
                if (f.opts) opts = f.opts().map(o => [o[0], `${o[0]} ${o[1]}`]);
                else if (f.type === 'enum') {
                    const seen = new Map();
                    L.list().forEach(it => { const v = f.get(it, {}); const s = v === undefined || v === null ? '' : String(v); if (s && seen.size < 300) seen.set(s, (seen.get(s) || 0) + 1); });
                    opts = [...seen.entries()].sort((a, b) => b[1] - a[1]).map(([v, n]) => [v, `${v} (${n})`]);
                }
                dl.innerHTML = opts.map(o => `<option value="${esc(o[0])}">${esc(o[1])}</option>`).join('');
                vIn.placeholder = f.type === 'num' ? '숫자' : (opts.length ? '목록에서 고르거나 입력' : '값');
            };
            fSel.onchange = sync;
            opSel.onchange = () => { vIn.style.visibility = opSel.value === 'empty' ? 'hidden' : 'visible'; };
            row.querySelector('.svm-del').onclick = () => row.remove();
            sync();
            condBox.appendChild(row);
        };
        box.querySelector('#svqAdd').onclick = addCond;
        layerSel.onchange = () => { condBox.innerHTML = ''; addCond(); box.querySelector('#svqResult').textContent = ''; };
        box.querySelector('#svqArea').onchange = (e) => { box.querySelector('#svqBlockRow').style.display = e.target.value === 'block' ? 'flex' : 'none'; };
        addCond();
    }

    function runQuery(box, apply) {
        const L = Q_LAYERS[box.querySelector('#svqLayer').value];
        const area = box.querySelector('#svqArea').value;
        const blockName = box.querySelector('#svqBlock').value;
        const join = (box.querySelector('input[name="svqJoin"]:checked') || {}).value || 'and';
        const conds = [...box.querySelectorAll('.svm-cond')].map(row => {
            const f = L.fields.find(x => x.k === row.querySelector('.svq-f').value);
            return { f, op: row.querySelector('.svq-op').value, v: row.querySelector('.svq-v').value };
        }).filter(c => c.op === 'empty' || String(c.v).trim() !== '');
        const mp = map(), m = mm();
        let bounds = null, blockPoly = null;
        if (area === 'view' && mp) bounds = mp.getBounds();
        if (area === 'block' && m && m.gisData) {
            blockPoly = (m.gisData.blocks || []).find(b => b.name === blockName);
            if (blockPoly) bounds = L && window.L ? window.L.latLngBounds(blockPoly.coordinates) : null;
        }
        const FE = window.FacilityEditor;
        const needAttr = conds.some(c => c.f.attr);
        const found = [];
        const items = L.list();
        for (let i = 0; i < items.length; i++) {
            const it = items[i];
            if (bounds && !bounds.contains([it.lat, it.lng])) continue;
            if (blockPoly && m.findContainingBlock(it.lat, it.lng) !== blockName) continue;
            if (conds.length) {
                const a = needAttr && FE && FE.attrsOf ? FE.attrsOf(it) : {};
                const res = conds.map(c => testCond(c.f.get(it, a), c.op, c.v, c.f.type));
                if (join === 'and' ? res.includes(false) : !res.includes(true)) continue;
            }
            found.push(it);
        }
        const out = box.querySelector('#svqResult');
        const desc = `${L.name} · ${area === 'view' ? '지금 화면' : area === 'block' ? blockName : '김해 전체'} · 조건 ${conds.length}개(${join === 'and' ? 'AND' : 'OR'})`;
        if (!apply) {
            out.innerHTML = `찾은 시설 <b>${found.length.toLocaleString()}개</b> <span>${esc(desc)}</span>`;
            return false;
        }
        if (!found.length) { out.innerHTML = '조건에 맞는 시설이 없습니다.'; return false; }
        if (found.length > 3000 && !confirm(`${found.length.toLocaleString()}개가 선택됩니다. 계속할까요?`)) return false;
        if (!selecting) startSelect();
        found.forEach(it => sel.set(it.id, { lat: it.lat, lng: it.lng }));
        setHint(`조건 선택으로 ${found.length}개 추가`);
        redraw();
        // 범위가 화면 밖이면 찾은 곳이 보이도록 이동
        if (area !== 'view' && mp) {
            const b = window.L.latLngBounds(found.map(it => [it.lat, it.lng]));
            mp.fitBounds(b, { padding: [40, 40], maxZoom: 17, animate: true });
        }
        return true;
    }

    // 지정 창이 열린 뒤: 밸브 묶음의 종류를 바꾸면 작업 이름 기본값도 바꿈
    document.addEventListener('change', (e) => {
        const ks = e.target && e.target.closest && e.target.closest('select[data-kindsel]');
        if (!ks) return;
        const card = ks.closest('.svm-card');
        const inp = card && card.querySelector(`input[data-task="${ks.dataset.kindsel}"]`);
        if (!inp) return;
        // '경계밸브조사' 안에 '밸브조사'가 들어 있어 긴 이름부터 찾음
        const from = [KIND.boundary.name, KIND.prv.name, KIND.iso.name, KIND.valve.name, KIND.consumer.name].find(n => inp.value.includes(n));
        if (from) inp.value = inp.value.replace(from, KIND[ks.value].name);
    });

    // ───────────────────────── 공용 창(모달) ─────────────────────────
    function openModal(title, bodyHtml, buttons) {
        closeModal();
        const wrap = document.createElement('div');
        wrap.className = 'svm-backdrop';
        wrap.id = 'svModal';
        wrap.innerHTML = `<div class="svm-card" role="dialog" aria-label="${esc(title)}">
            <div class="svm-head"><b>${esc(title)}</b><button type="button" class="svm-x" title="닫기"><i class="fa-solid fa-xmark"></i></button></div>
            <div class="svm-body">${bodyHtml}</div>
            <div class="svm-foot"></div></div>`;
        const foot = wrap.querySelector('.svm-foot');
        (buttons || []).forEach(b => {
            const el = document.createElement('button');
            el.type = 'button';
            el.className = 'svm-btn' + (b.primary ? ' primary' : '');
            el.innerHTML = b.label;
            if (b.id) el.id = b.id;
            el.onclick = async () => {
                if (!b.onClick) { closeModal(); return; }
                el.disabled = true;
                const keep = await b.onClick();
                el.disabled = false;
                if (keep !== false && !b.stay) closeModal();
            };
            foot.appendChild(el);
        });
        wrap.querySelector('.svm-x').onclick = closeModal;
        wrap.addEventListener('click', (e) => { if (e.target === wrap) closeModal(); });
        document.body.appendChild(wrap);
        return wrap.querySelector('.svm-card');
    }
    function closeModal() {
        const m = $('svModal');
        if (m) m.remove();
    }

    async function unassign(ids, ask = true) {
        ids = ids.filter(id => targets.has(id));
        if (!ids.length) { alert('선택한 시설 중 조사항목이 없습니다.'); return false; }
        if (ask && !confirm(`조사항목 ${ids.length}개를 목록에서 뺄까요?\n(지금까지 남긴 조사 이력은 그대로 남습니다)`)) return false;
        const updates = {};
        ids.forEach(id => { updates[PATH + '/' + id] = null; delete raw[id]; });
        const r = await writeUpdates(updates);
        if (r === 'error') { alert('저장하지 못했습니다.'); return false; }
        try { localStorage.setItem(LS_CACHE, JSON.stringify(raw)); } catch (e) {}
        rebuild();
        return true;
    }

    // ───────────────────────── 표시 켜고 끄기 · 범례 ─────────────────────────
    function setShown(v) {
        shown = !!v;
        try { localStorage.setItem(LS_SHOW, shown ? 'true' : 'false'); } catch (e) {}
        const b = $('btnSurveyShow');
        if (b) {
            b.classList.toggle('active', shown);
            b.title = shown ? '조사항목 표시 중 (누르면 원래 심볼 보기)' : '조사항목 숨김 (누르면 조사항목 원 보기)';
        }
        updateLegend();
        redraw();
    }
    function updateLegend() {
        const el = $('surveyLegend');
        if (!el) return;
        // 조사 상태(미조사·완료·불가)는 고립 및 단계를 뺀 작업, 고립 및 단계는 구분별 개수
        const c = { todo: 0, done: 0, fail: 0 }, q = { bv: 0, sv: 0, pr: 0, dr: 0 };
        let nSt = 0, nIso = 0;
        taskOn.forEach(r => { if (r.kind === 'iso') { nIso++; const k = roleOf(r); if (k) q[k]++; } else { nSt++; c[r.st]++; } });
        const total = taskOn.size, hid = total - visible.size;
        el.style.display = mode && total ? 'flex' : 'none';
        el.classList.toggle('off', !shown);
        el.classList.toggle('iso', nIso > 0);
        const sp = (k, col, name, n, cls) => `<span class="lgs ${legendOn(k) ? 'on' : legendDim(k) ? 'fx' : ''}" data-lgst="${k}"><i style="background:${col}"></i><em class="${cls}">${name}</em> ${n}</span>`;
        el.innerHTML = `<b>조사항목</b>` +
            (nSt ? Object.keys(ST).map(k => sp('st:' + k, ST[k].color, ST[k].name, c[k], 'lg-name')).join('') + `<span class="sv-progress">${Math.round((c.done + c.fail) * 100 / nSt)}%</span>` : '') +
            (nIso ? Object.keys(ROLE).map(k => sp('rl:' + k, ROLE[k].color, ROLE[k].name, q[k], 'lg-rl')).join('') : '') +
            (!shown ? '<span class="sv-off">(숨김)</span>' : hid ? `<span class="sv-hid">숨김 ${hid.toLocaleString()}</span>` : '');
    }

    // 범례의 상태(또는 고립 및 단계의 구분)를 누르면 켜 둔 해당 작업 모두에서 그것만 보기 (다시 누르면 풂)
    const legendTasks = (k) => { const iso = k.startsWith('rl:'); return [...new Set([...taskOn.values()].filter(r => (r.kind === 'iso') === iso).map(taskOf))]; };
    const legendOn = (k) => { const ts = legendTasks(k); return ts.length > 0 && ts.every(t => isOn(t, k)); };
    const legendDim = (k) => { const ts = legendTasks(k); return ts.length > 0 && ts.every(t => groupOn(t, k.slice(0, 2)) && !isOn(t, k)); };
    // 작업 카드의 체크 칸 하나
    const ckHtml = (task, k, dot, name, n) => { const on = isOn(task, k); return `<label class="sv-ck ${on ? 'on' : groupOn(task, k.slice(0, 2)) ? 'off' : ''}" title="켜면 이것만 보기 (다른 줄에서 켠 것과 함께 맞는 것만)"><input type="checkbox" data-svf="${esc(k)}" data-svt="${esc(task)}" ${on ? 'checked' : ''}><i style="background:${dot}"></i>${name} <b>${n.toLocaleString()}</b></label>`; };
    const F_NAME = { 'st:todo': '미조사', 'st:done': '조사완료', 'st:fail': '조사불가', 'rl:bv': '경계밸브', 'rl:sv': '단계밸브', 'rl:pr': '수압측정', 'rl:dr': '퇴수위치', 'rl:': '구분 없음', 'op:OP': 'OP', 'op:CL': 'CL', 'op:NA': '확인불가', 'op:': '개폐 값 없음' };
    // '미조사 · 경계밸브 · OP 만 보기 4개 [전체 보기]'
    const filterNote = (g) => {
        if (!taskFiltered(g.name)) return '';
        const n = g.ids.filter(k => passF(k, targets.get(k) || {})).length;
        const t = Object.keys(F_KEYS).map(gr => F_KEYS[gr].map(v => gr + ':' + v).filter(k => isOn(g.name, k)).map(k => F_NAME[k]).join('/')).filter(Boolean).join(' · ');
        return `<div class="sv-f-note"><span>${t} <b>${n.toLocaleString()}개</b></span><button type="button" class="sv-link" data-svfall="${esc(g.name)}">전체 보기</button></div>`;
    };
    document.addEventListener('change', (e) => { const c = e.target; if (c.matches && c.matches('[data-svf]')) setFilter([[c.dataset.svt, c.dataset.svf]], c.checked); });
    document.addEventListener('click', (e) => {
        const b = e.target.closest && e.target.closest('[data-svfall], [data-lgst]');
        if (!b) return;
        if (b.dataset.svfall !== undefined) { dropFilter(new Set([b.dataset.svfall])); rebuild(); refreshPanel(); setHint(); return; }
        const k = b.dataset.lgst;
        setFilter(legendTasks(k).map(t => [t, k]), !legendOn(k));
    });

    // ───────────────────────── 상세창 (facilityEditor 에서 호출) ─────────────────────────
    function supports(f) {
        return mode && !!f && !f._draft && (/^VLV-|^BIL-/.test(String(f.id)) || (f._added && f._geom === 'point'));
    }
    // 현장 사진 칸(근경·원경)은 현장조사 화면의 모든 시설에 붙음 (저장 전 객체는 뺌)
    const photoOk = (f) => mode && !!f && !f._draft && !f._pending && !!window.SurveyPhotos;
    function formatTime(iso) {
        const d = new Date(iso);
        if (isNaN(d)) return '';
        const p = (n) => String(n).padStart(2, '0');
        return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
    }
    function panelHtml(f) {
        const s = supports(f), ph = photoOk(f);
        return s || ph ? `<div class="sv-wrap">${s ? isoHtml(f) + baseHtml(f) : ''}${ph ? window.SurveyPhotos.html(f.id) : ''}</div>` : '';
    }
    const statusRow = (key, rec) => `<div class="sv-status-row">${Object.keys(ST).map(k => `<button type="button" class="sv-status-btn ${rec.st === k ? 'on' : ''}" data-key="${esc(key)}" data-st="${k}" style="--c:${ST[k].color}">${ST[k].name}</button>`).join('')}</div>
            <div class="sv-panel-meta">${esc(ST[rec.st].name)} · ${esc(formatTime(rec.at))} · ${esc(rec.by || '-')}${rec.memo ? ' · ' + esc(rec.memo) : ''}</div>`;
    const hidNote = (n, task) => (n > 0 ? `<div class="sv-hid-note">조건에 안 맞는 ${n.toLocaleString()}개 숨김 <button type="button" class="sv-link" data-svfall="${esc(task)}">전체 보기</button></div>` : '');
    const opTag = (k, r) => { const v = opOf(k, r); return v ? `<u class="sv-op ${r.op ? 'ok' : ''}" style="--o:${OP_COLOR[v]}" title="${OP_NAME[v]} (${r.op ? '현장 확인' : '관망도 값'})">${OP_TAG[v]}</u>` : ''; };
    // 고립 및 단계: 밸브명을 맨 위에 크게 + 같은 작업 밸브로 바로 이동
    function isoHtml(f) {
        const keys = (isoBy.get(String(f.id)) || []).slice().sort((a, b) => (b === isoFocus) - (a === isoFocus));
        return keys.map(key => {
            const rec = targets.get(key), task = taskOf(rec), nm = isoName(rec);
            const all = [...targets].filter(([, r]) => r.kind === 'iso' && taskOf(r) === task), mates = all.filter(([k, r]) => k === key || passF(k, r)).sort((a, b) => natCmp(isoName(a[1]), isoName(b[1])));
            return `<div class="sv-panel sv-iso">
            <div class="sv-panel-top"><span class="sv-kind-badge" style="--kc:${KIND.iso.color}">${KIND.iso.name}</span><span class="sv-task">${esc(task)}</span>
                <button type="button" class="sv-link" data-isorm="${esc(key)}">목록에서 빼기</button></div>
            <div class="sv-iso-big ${nm ? '' : 'none'}"><b>${esc(nm || '밸브명 없음')}</b>
                <button type="button" class="sv-mini" data-isoedit="${esc(key)}"><i class="fa-solid fa-pen"></i> ${nm ? '이름 고치기' : '이름 넣기'}</button>
                <button type="button" class="sv-mini" data-isonav="${esc(key)}"><i class="fa-solid fa-diamond-turn-right"></i> 길찾기</button></div>
            <div class="sv-role-row" title="누르면 지정, 다시 누르면 풂">${Object.keys(ROLE).map(v => `<button type="button" data-isorole="${esc(key)}" data-v="${v}" class="${roleOf(rec) === v ? 'on' : ''}" style="--c:${ROLE[v].color}">${ROLE[v].name}</button>`).join('')}</div>
            <div class="sv-iso-op">
                <span class="sv-op-seg">${['OP', 'CL', 'NA'].map(v => `<button type="button" data-isoop="${esc(key)}" data-v="${v}" class="${opOf(key, rec) === v ? (rec.op ? 'on' : 'gis') : ''}" style="--c:${OP_COLOR[v]}">${v === 'NA' ? '확인불가' : OP_NAME[v]}</button>`).join('')}</span></div>
            <div class="sv-panel-meta">${rec.op ? `${rec.op === 'NA' ? '개폐 확인불가' : '개폐 현장 확인'} ${esc(formatTime(rec.opAt))} · ${esc(rec.opBy || '-')}${gisOp(key) && gisOp(key) !== rec.op ? ` · <b style="color:#B45309">관망도는 ${OP_NAME[gisOp(key)]}</b>` : ''} <button type="button" class="sv-link" data-isoop="${esc(key)}" data-v="">확인 지우기</button>` : roleOf(rec) === 'pr' ? '' : gisOp(key) ? `개폐 ${OP_NAME[gisOp(key)]}은 관망도 값 (현장 확인 전)` : '개폐 확인 전 (관망도에 값 없음)'}</div>
            ${all.length > 1 ? `${pickTools(task)}${hidNote(all.length - mates.length, task)}<div class="sv-iso-mates" title="누르면 그 밸브로 이동 · Shift 를 누른 채 누르면 범위, Ctrl 은 하나씩 고르기">${mates.map(([k, r]) => `<button type="button" data-isogo="${esc(k)}" class="${k === key ? 'on' : ''}" style="--c:${roleColor(r)}" title="${roleName(r)}">${esc(isoName(r) || '이름?')}${roleOf(r) ? `<u class="sv-op ok" style="--o:${roleColor(r)}">${ROLE[roleOf(r)].tag}</u>` : ''}${opTag(k, r)}</button>`).join('')}</div><div class="sv-iso-bulk" data-task="${esc(task)}"></div>` : ''}
        </div>`;
        }).join('');
    }
    function baseHtml(f) {
        const rec = targets.get(f.id);
        if (!rec && isoBy.has(String(f.id))) return '';
        if (!rec) {
            return `<div class="sv-panel sv-panel-none"><span><i class="fa-regular fa-square"></i> 조사항목 아님</span>
                <button type="button" class="sv-mini" id="svPanelAdd"><i class="fa-solid fa-plus"></i> 조사항목으로 지정</button></div>`;
        }
        return `<div class="sv-panel">
            <div class="sv-panel-top"><span class="sv-dot" style="background:${ST[rec.st].color}"></span>
                <span class="sv-kind-badge" style="--kc:${KIND[kindOfRec(f.id, rec)].color}">${KIND[kindOfRec(f.id, rec)].name}</span><span class="sv-task">${esc(rec.task || '')}</span>
                <button type="button" class="sv-link" id="svPanelRemove">목록에서 빼기</button></div>
            ${statusRow(f.id, rec)}
            ${repBtns(f.id)}
        </div>${kindOfRec(f.id, rec) === 'consumer' && window.ConsumerSurvey ? window.ConsumerSurvey.html(f, rec) : ''}`;
    }
    // 조서·대장 아이콘 (js/surveyReport.js): 시설 하나면 그 건의 대장
    const repBtns = (key) => (window.SurveyReport ? `<div class="sv-rep"><button type="button" data-rep="summary" data-repid="${esc(key)}" title="이 작업의 조서 보기"><i class="fa-solid fa-table-list"></i> 조서</button><button type="button" data-rep="ledger" data-repid="${esc(key)}" title="이 시설의 대장 보기"><i class="fa-solid fa-book"></i> 대장</button></div>` : '');
    let panelItem = null;
    function bindPanel(f) {
        panelItem = supports(f) || photoOk(f) ? f : null;
        document.body.classList.toggle('sv-ph-on', !!panelItem && photoOk(f));   // 아래쪽 여러 장 사진 칸은 숨김 (근경·원경 칸을 씀)
        if (!panelItem) return;
        const root = document.querySelector('#facilityDetailContent .sv-wrap');
        if (root && window.SurveyPhotos) window.SurveyPhotos.bind(root);
        if (root && window.ConsumerSurvey) window.ConsumerSurvey.bind(root, f, refreshPanel);
        if (root) root.querySelectorAll('[data-rep]').forEach(b => { b.onclick = () => { const id = b.dataset.repid, r = targets.get(id); if (r) window.SurveyReport.open(b.dataset.rep, taskOf(r), b.dataset.rep === 'ledger' ? id : null); }; });
        if (root) root.querySelectorAll('[data-isorm], [data-isoedit], [data-isonav], [data-isogo], [data-isorole], [data-isoop]').forEach(b => { b.onclick = (e) => {
            const d = b.dataset;
            if (d.isorm) unassign([d.isorm]).then(ok => { if (ok) refreshPanel(); });
            else if (d.isoedit) renameIso(d.isoedit);
            else if (d.isonav) { const r = targets.get(d.isonav), p = r && posOf(d.isonav, r); if (p && window.NavGo) window.NavGo.open(p.lat, p.lng, isoName(r) || '밸브'); }
            else if (d.isorole) patchMany([d.isorole], { rl: roleOf(targets.get(d.isorole)) === d.v ? '' : d.v }, '');
            else if (d.isoop) patchMany([d.isoop], { op: d.v }, '');
            else pickClick(d.isogo, [...b.parentElement.querySelectorAll('[data-isogo]')].map(x => x.dataset.isogo), e);
        }; });
        syncBulk();
        const add = $('svPanelAdd');
        if (add) add.onclick = async () => {
            sel.clear();
            sel.set(f.id, { lat: f.lat, lng: f.lng });
            assign();
            sel.clear();
        };
        const rm = $('svPanelRemove');
        if (rm) rm.onclick = () => unassign([f.id]);
        document.querySelectorAll('#facilityDetailContent .sv-status-btn').forEach(b => {
            b.onclick = () => setStatus(b.dataset.key || f.id, b.dataset.st);
        });
    }
    function refreshPanel() {
        if (!panelItem) return;
        const box = document.querySelector('#facilityDetailContent .sv-wrap');
        if (!box) return;
        // 수용가 조사 칸에 쓰는 중이면(다른 사람이 저장해 다시 그릴 때) 커서를 잃지 않게 칸을 벗어난 뒤에 그림
        const ac = document.activeElement;
        if (ac && box.contains(ac) && ac.matches('.cs-form input, .cs-form select, .cs-form textarea')) {
            if (!ac._svLate) { ac._svLate = true; ac.addEventListener('blur', () => { ac._svLate = false; setTimeout(refreshPanel, 250); }, { once: true }); }
            return;
        }
        const secs = [...box.querySelectorAll('.cs-sec')].map(x => x.open), tmpId = (box.querySelector('.cs-form') || { dataset: {} }).dataset.csid;
        const tmp = document.createElement('div'), tops = [...box.querySelectorAll('.sv-iso-mates')].map(x => x.scrollTop);
        tmp.innerHTML = panelHtml(panelItem);
        const nw = tmp.firstElementChild;
        if (nw && nw.querySelector('.cs-form') && nw.querySelector('.cs-form').dataset.csid === tmpId) nw.querySelectorAll('.cs-sec').forEach((x, i) => { x.open = secs[i]; });
        if (nw) { box.replaceWith(nw); nw.querySelectorAll('.sv-iso-mates').forEach((x, i) => { x.scrollTop = tops[i] || 0; }); }
        bindPanel(panelItem);
    }
    // 목록·상세창에서 조사 대상으로 이동 (지도 가운데로 옮기고 상세창을 엶)
    function goTo(key) {
        const id = baseOf(key);
        if (key !== id) isoFocus = key;
        const r = targets.get(key);
        if (r && hiddenTasks.has(taskOf(r))) { hiddenTasks.delete(taskOf(r)); try { localStorage.setItem(LS_HIDDEN_TASKS, JSON.stringify([...hiddenTasks])); } catch (e) {} rebuild(); }
        if (window.FacilityEditor && window.FacilityEditor.focus && itemById(id)) window.FacilityEditor.focus(id);
        else { const p = posOf(key, r), mp = map(); if (p && mp) mp.setView([p.lat, p.lng], Math.max(mp.getZoom(), 18), { animate: true }); }
        redraw();
        // 휴대폰: 아래에서 올라온 상세창이 지도 가운데를 가리므로, 보이는 위쪽 칸의 가운데로 다시 맞춤
        setTimeout(() => {
            const mp = map(), sp = $('sidePanel'), p = posOf(key, r);
            if (!mp || !sp || !p) return;
            const a = mp.getContainer().getBoundingClientRect(), b = sp.getBoundingClientRect();
            if (b.width < a.width * 0.8 || b.top <= a.top + 90 || b.top >= a.bottom) return;
            const q = mp.latLngToContainerPoint([p.lat, p.lng]);
            mp.panBy([q.x - a.width / 2, q.y - (b.top - a.top) / 2], { animate: true });
        }, 450);
    }
    async function renameIso(key) {
        const rec = targets.get(key);
        if (!rec) return;
        const v = prompt('이름을 입력해 주세요. (예: V11, V02, 예비1, P01)', isoName(rec));
        if (v === null) return;
        const nm = v.trim().slice(0, 12);
        if (nm === isoName(rec)) return;
        const dup = nm && [...targets].find(([k, r]) => k !== key && r.kind === 'iso' && taskOf(r) === taskOf(rec) && isoName(r).toUpperCase() === nm.toUpperCase());
        if (dup && !confirm(`이 작업에 '${nm}' 밸브가 이미 있습니다. 그래도 이 이름을 쓸까요?`)) return;
        const by = whoAmI();
        if (!by) return;
        const fid = baseOf(key), now = new Date().toISOString(), hk = newKey(fid), next = Object.assign({}, rec, { name: nm });
        if (!nm) delete next.name;
        const updates = {}, text = `밸브명 ${isoName(rec) || '(없음)'} → ${nm || '(없음)'}`;
        updates[PATH + '/' + key + '/name'] = nm || null;
        updates[BASE + '/history/' + fid + '/' + hk] = { at: now, by, memo: text, kind: 'iso', task: rec.task || '', layer: rec.layer || layerName(fid), changes: {} };
        updates[BASE + '/recent/' + hk] = { fid, at: now, by, layer: rec.layer || layerName(fid), code: rec.task || '조사', summary: '조사 ' + text };
        const r = await writeUpdates(updates);
        if (r === 'error') { alert('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'); return; }
        raw[key] = next;
        try { localStorage.setItem(LS_CACHE, JSON.stringify(raw)); } catch (e) {}
        rebuild();
        refreshPanel();
    }
    async function setStatus(key0, st) {
        if (!ST[st]) return;
        const memo = ($('inputSurveyMemo') && $('inputSurveyMemo').value.trim()) || '';
        const r = await patchMany([key0], { st }, memo);
        if (r === 'none' || r === 'cancel' || r === 'error') return;
        if (memo && $('inputSurveyMemo')) $('inputSurveyMemo').value = '';
        const badge = $('historyCountBadge');
        if (badge && !isNaN(parseInt(badge.textContent, 10))) badge.textContent = String(parseInt(badge.textContent, 10) + 1);
    }

    // ───────────────────────── 레이어 창: 조사 작업 목록 (현장조사 화면) ─────────────────────────
    function tasks() {
        const m = new Map();
        targets.forEach((r, id) => {
            const t = taskOf(r);
            if (!m.has(t)) m.set(t, { name: t, kind: kindOfRec(id, r), ids: [], todo: 0, done: 0, fail: 0, last: '', first: '' });
            const g = m.get(t);
            g.ids.push(id);
            g[r.st]++;
            if (String(r.at) > g.last) g.last = String(r.at);
            if (!g.first || String(r.at) < g.first) g.first = String(r.at);
        });
        const out = [...m.values()].map(g => ({ ...g, key: g.name }));
        // 수압측정 작업 (js/pressureSurvey.js): 상태 = 측정 예정·측정 중·측정 완료
        if (PS() && PS().taskGroups) PS().taskGroups().forEach(g => out.push({ ...g, key: 'pz:' + g.name, kind: 'pressure', pz: true, todo: g.plan, fail: 0 }));
        return out.sort((a, b) => b.last.localeCompare(a.last));
    }
    const isTaskHidden = (key) => hiddenTasks.has(key);
    const LS_CLOSED_GRP = 'survey_task_groups_closed_v1';
    let closedGroups = new Set();
    try { closedGroups = new Set(JSON.parse(localStorage.getItem(LS_CLOSED_GRP) || '[]')); } catch (e) {}
    // 하위 목록(조사 대상·측정 지점)을 펼친 작업 카드 (2026-12-13 사용자 요청: 모든 작업을 열고 닫기)
    const LS_OPEN_TASK = 'survey_task_open_v1';
    let openTasks = new Set();
    try { openTasks = new Set(JSON.parse(localStorage.getItem(LS_OPEN_TASK) || '[]')); } catch (e) {}
    const ITEM_MAX = 300;
    function itemLabel(id) {
        const it = itemById(id);
        if (!it) return { t: id, s: '' };
        if (/^BIL-/.test(id)) return { t: it.name || '수용가', s: String(it.oaddr || it.addr || '').replace(/^경상남도\s*김해시\s*/, '') };
        return { t: it.name || it.cat || layerName(id), s: id.replace(/^[A-Z]+-/, '#') };
    }
    function taskItemsHtml(g) {
        const order = { todo: 0, fail: 1, done: 2 };
        const ids = g.ids.filter(k => passF(k, targets.get(k) || {})).sort(g.kind === 'iso' ? (a, b) => natCmp(isoName(targets.get(a)), isoName(targets.get(b))) : (a, b) => (order[(targets.get(a) || {}).st] || 0) - (order[(targets.get(b) || {}).st] || 0));
        return `${pickTools(g.name)}${hidNote(g.ids.length - ids.length, g.name)}<div class="sv-ti-list" title="누르면 이동 · Shift 를 누른 채 누르면 범위, Ctrl 은 하나씩 고르기">${ids.slice(0, ITEM_MAX).map(id => {
            const r = targets.get(id) || {};
            const lb = itemLabel(baseOf(id));
            const st = r.kind === 'iso' ? { name: roleName(r), color: roleOf(r) ? roleColor(r) : '#94A3B8' } : ST[r.st] || ST.todo, pc = window.SurveyPhotos ? window.SurveyPhotos.count(id) : 0;
            if (r.kind === 'iso') { lb.s = `${lb.t} ${lb.s}`; lb.t = isoName(r) || '이름?'; }
            if (pc) lb.s += ` 📷${pc}`;
            return `<div class="sv-ti ${r.kind === 'iso' ? 'iso' : ''}" data-fid="${esc(id)}" title="${esc(lb.t + ' ' + lb.s + ' · ' + st.name)}"><i style="background:${st.color}"></i><b>${esc(lb.t)}</b><small>${r.kind === 'iso' ? opTag(id, r) : ''} ${esc(lb.s)}</small><em style="color:${st.color}">${st.name}${window.SurveyReport ? `<button type="button" class="sv-ti-rep" data-tirep="${esc(id)}" title="이 시설의 대장 보기"><i class="fa-solid fa-book"></i></button>` : ''}</em></div>`;
        }).join('')}${ids.length > ITEM_MAX ? `<div class="sv-ti-more">외 ${ids.length - ITEM_MAX}개 (지도에서 확인)</div>` : ''}</div>`;
    }
    function isoCount(g) {
        const c = { 'rl:': 0, 'op:OP': 0, 'op:CL': 0, 'op:NA': 0, 'op:': 0 };
        Object.keys(ROLE).forEach(k => { c['rl:' + k] = 0; });
        g.ids.forEach(id => { const r = targets.get(id); c['rl:' + roleOf(r)]++; c['op:' + opOf(id, r)]++; });
        const ck = (k, dot, name) => ckHtml(g.name, k, dot, name, c[k]), more = (k) => c[k] || isOn(g.name, k);
        return `<div class="sv-task-sub ck">${Object.keys(ROLE).map(k => ck('rl:' + k, ROLE[k].color, ROLE[k].name)).join('')}${more('rl:') ? ck('rl:', KIND.iso.color, '구분 없음') : ''}</div>
                <div class="sv-task-sub ck two">${ck('op:OP', OP_COLOR.OP, 'OP')}${ck('op:CL', OP_COLOR.CL, 'CL')}${more('op:NA') ? ck('op:NA', OP_COLOR.NA, '확인불가') : ''}${more('op:') ? ck('op:', '#CBD5E1', '개폐 값 없음') : ''}</div>`;
    }
    function renderTaskList() {
        const box = $('svTaskList');
        if (!box) return;
        const tops = {};   // 다시 그려도 펼친 목록의 스크롤 위치는 그대로
        box.querySelectorAll('.sv-task').forEach(t => { const l = t.querySelector('.sv-ti-list'); if (l) tops[t.dataset.key] = l.scrollTop; });
        const list = tasks();
        if (!list.length) {
            box.innerHTML = '<div class="sv-task-empty">아직 조사 작업이 없습니다.</div>';
            return;
        }
        // 조사 종류별 큰 묶음(밸브조사·수용가조사·수압측정 …) 아래에 작업을 시작한 때 최근 순으로 (2026-12-12 사용자 요청)
        const ORDER = ['valve', 'boundary', 'iso', 'prv', 'consumer', 'pressure', 'other'];
        const byKind = new Map(ORDER.map(k => [k, []]));
        list.forEach((g, i) => { g._i = i; (byKind.get(g.kind) || byKind.get('other')).push(g); });
        const pzUn = PS() && PS().unassignedIds ? PS().unassignedIds() : [];
        const card = (g) => {
            const i = g._i;
            const total = g.ids.length;
            const pct = total ? Math.round((g.done + g.fail) * 100 / total) : 0;
            const on = !hiddenTasks.has(g.key);
            const PST = g.pz && PS() ? PS().ST : null;
            const d = g.first ? new Date(g.first) : null;
            const ds = d && !isNaN(d) ? `${String(d.getFullYear()).slice(2)}.${d.getMonth() + 1}.${d.getDate()}` : '';
            return `<div class="sv-task ${on ? '' : 'off'}" data-i="${i}" data-key="${esc(g.key)}">
                <div class="sv-task-row">
                    <label class="sv-task-chk"><input type="checkbox" ${on ? 'checked' : ''} data-act="toggle" data-i="${i}">
                        <span class="sv-kind-badge" style="--kc:${KIND[g.kind].color}">${KIND[g.kind].name}</span>
                        <span class="sv-task-total">${total}</span></label>
                    <button type="button" class="sv-task-btn" data-act="zoom" data-i="${i}" title="이 작업 위치로 이동"><i class="fa-solid fa-location-crosshairs"></i></button>
                    ${g.pz && g.done ? `<button type="button" class="sv-task-btn" data-act="pa" data-i="${i}" title="이 작업 측정 자료를 7.수압분석에서 보기"><i class="fa-solid fa-chart-line"></i></button>` : ''}
                    <button type="button" class="sv-task-btn danger" data-act="del" data-i="${i}" title="${g.pz ? '작업 해제 (측정 지점·자료는 작업 미지정으로 남음)' : '이 작업의 조사항목 모두 해제'}"><i class="fa-solid fa-trash-can"></i></button>
                </div>
                <div class="sv-task-name" data-act="open" data-i="${i}" title="${esc(g.name)} · 누르면 ${openTasks.has(g.key) ? '목록 닫기' : (g.pz ? '측정지점 목록(자료 올리기)' : '조사 대상 목록')}"><i class="fa-solid fa-chevron-${openTasks.has(g.key) ? 'down' : 'right'} sv-task-caret"></i><span>${esc(g.name)}</span>${ds ? `<small class="sv-task-date">${ds}</small>` : ''}</div>
                ${g.kind === 'iso' ? isoCount(g) : `<div class="sv-task-sub ${PST ? '' : 'ck'}">
                    ${PST ? Object.keys(PST).map(k => `<span><i style="background:${PST[k].c}"></i>${PST[k].n} <b>${g[k]}</b></span>`).join('') : Object.keys(ST).map(k => ckHtml(g.name, 'st:' + k, ST[k].color, ST[k].name, g[k])).join('')}
                </div>`}
                ${PST ? '' : filterNote(g)}
                ${g.kind === 'iso' ? '' : `<div class="sv-task-bar"><span style="width:${pct}%"></span><em>${pct}%</em></div>`}
                ${window.SurveyReport ? `<div class="sv-rep"><button type="button" data-act="rep" data-type="summary" data-i="${i}" title="이 작업의 조서 보기"><i class="fa-solid fa-table-list"></i> 조서</button><button type="button" data-act="rep" data-type="ledger" data-i="${i}" title="이 작업의 대장 보기"><i class="fa-solid fa-book"></i> 대장</button><button type="button" data-act="dl" data-type="shp" data-i="${i}" title="이 작업 전체를 SHP 로 저장 (조서 칸·상태·사진 파일 이름)"><i class="fa-solid fa-map-location-dot"></i> SHP</button><button type="button" data-act="dl" data-type="photo" data-i="${i}" title="이 작업의 현장 사진(근경·원경)을 jpg 로 모아 zip 으로 저장"><i class="fa-solid fa-images"></i> 사진</button></div>` : ''}
                ${openTasks.has(g.key) ? (g.pz ? `<div class="sv-task-pz">${PS().itemsHtml(g.ids, { task: true })}</div>` : taskItemsHtml(g)) : ''}
            </div>`;
        };
        box.innerHTML = ORDER.filter(k => byKind.get(k).length || (k === 'pressure' && pzUn.length)).map(k => {
            const gs = byKind.get(k).sort((a, b) => String(b.first || b.last).localeCompare(String(a.first || a.last)));
            const closed = closedGroups.has(k);
            const nOn = gs.filter(g => !hiddenTasks.has(g.key)).length;
            const nItems = gs.reduce((a, g) => a + g.ids.length, 0);
            return `<div class="sv-grp ${closed ? 'closed' : ''}">
                <div class="sv-grp-h">
                    <button type="button" class="sv-grp-tg" data-grp="${k}" title="${closed ? '펼치기' : '접기'}"><i class="fa-solid fa-chevron-${closed ? 'right' : 'down'}"></i></button>
                    <label class="sv-grp-chk"><input type="checkbox" data-gchk="${k}" ${gs.length && nOn === gs.length ? 'checked' : ''} ${gs.length ? '' : 'disabled'}>
                        <i class="sv-grp-dot" style="--kc:${KIND[k].color}"></i><b>${KIND[k].name}</b> <small>작업 ${gs.length} · ${nItems.toLocaleString()}개</small></label>
                    ${k === 'iso' ? `<button type="button" class="sv-grp-un sv-iso-lb ${isoLabel ? 'on' : ''}" data-isolb="1" title="지도에 밸브명 라벨 켜고 끄기">밸브명 라벨 ${isoLabel ? '켬' : '끔'}</button>` : ''}
                    ${k === 'pressure' && pzUn.length ? `<button type="button" class="sv-grp-un" data-pzun="1" title="작업에 넣지 않은 측정 지점을 모두 고름 → [조사항목 지정]">미지정 ${pzUn.length}</button>` : ''}
                </div>
                ${closed ? '' : `<div class="sv-grp-body">${k === 'iso' && isoLabel ? `<label class="sv-iso-size" title="지도 밸브명 라벨 크기 (두 번 누르면 100%)">라벨 크기 <input type="range" min="50" max="300" step="5" value="${isoSize}"><b>${isoSize}%</b></label>` : ''}${gs.map(card).join('')}</div>`}
            </div>`;
        }).join('');
        box.querySelectorAll('[data-grp]').forEach(el => el.addEventListener('click', () => {
            const k = el.dataset.grp;
            if (closedGroups.has(k)) closedGroups.delete(k); else closedGroups.add(k);
            try { localStorage.setItem(LS_CLOSED_GRP, JSON.stringify([...closedGroups])); } catch (e) {}
            renderTaskList();
        }));
        box.querySelectorAll('[data-gchk]').forEach(el => el.addEventListener('change', () => {
            byKind.get(el.dataset.gchk).forEach(g => { if (el.checked) hiddenTasks.delete(g.key); else hiddenTasks.add(g.key); });
            try { localStorage.setItem(LS_HIDDEN_TASKS, JSON.stringify([...hiddenTasks])); } catch (e) {}
            rebuild();
        }));
        const il = box.querySelector('[data-isolb]');
        if (il) il.addEventListener('click', () => { isoLabel = !isoLabel; try { localStorage.setItem(LS_ISO, String(isoLabel)); } catch (e) {} renderTaskList(); redraw(); });
        const sz = box.querySelector('.sv-iso-size input');
        if (sz) {
            let raf = 0;
            const put = (v) => { isoSize = v; sz.value = v; sz.nextElementSibling.textContent = v + '%'; try { localStorage.setItem(LS_ISO_SIZE, String(v)); } catch (e) {} if (!raf) raf = requestAnimationFrame(() => { raf = 0; redraw(); }); };
            sz.addEventListener('input', () => put(+sz.value));
            sz.addEventListener('dblclick', () => put(100));
        }
        box.querySelectorAll('.sv-task').forEach(t => { const l = t.querySelector('.sv-ti-list'); if (l && tops[t.dataset.key]) l.scrollTop = tops[t.dataset.key]; });
        const un = box.querySelector('[data-pzun]');
        if (un) un.addEventListener('click', () => {
            if (PS().isActive && !PS().isActive()) PS().setActive(true);
            PS().selectIds(pzUn);
        });
        box.querySelectorAll('[data-act]').forEach(el => {
            const g = list[+el.dataset.i];
            if (!g) return;
            const act = el.dataset.act;
            if (act === 'toggle') {
                el.addEventListener('change', () => {
                    if (el.checked) hiddenTasks.delete(g.key); else hiddenTasks.add(g.key);
                    try { localStorage.setItem(LS_HIDDEN_TASKS, JSON.stringify([...hiddenTasks])); } catch (e) {}
                    rebuild();
                });
            } else if (act === 'zoom') {
                el.addEventListener('click', () => {
                    const pr = g.pz && PS() ? PS()._state().raw : null;
                    const pts = g.ids.map(id => (pr ? pr[id] : posOf(id, targets.get(id)))).filter(Boolean).map(p => [p.lat, p.lng]);
                    const mp = map();
                    if (mp && pts.length) mp.fitBounds(pts, { padding: [50, 50], maxZoom: 18, animate: true });
                    if (hiddenTasks.has(g.key)) { hiddenTasks.delete(g.key); try { localStorage.setItem(LS_HIDDEN_TASKS, JSON.stringify([...hiddenTasks])); } catch (e) {} rebuild(); }
                });
            } else if (act === 'open') {
                el.addEventListener('click', () => {
                    if (openTasks.has(g.key)) openTasks.delete(g.key); else openTasks.add(g.key);
                    try { localStorage.setItem(LS_OPEN_TASK, JSON.stringify([...openTasks])); } catch (e) {}
                    renderTaskList();
                });
            } else if (act === 'rep') {
                el.addEventListener('click', () => window.SurveyReport.open(el.dataset.type, g.key));
            } else if (act === 'dl') {
                el.addEventListener('click', () => window.SurveyReport.exportTask(g.key, el.dataset.type, el));   // SHP·사진 내려받기 (2026-12-22)
            } else if (act === 'pa') {
                el.addEventListener('click', () => { const pr = PS()._state().raw; PS().openInPressure(g.ids.filter(id => pr[id] && pr[id].stats && pr[id].stats.n)); });
            } else if (act === 'del' && g.pz) {
                el.addEventListener('click', async () => {
                    if (!confirm(`수압측정 작업 '${g.name}'을(를) 해제할까요?\n측정 지점 ${g.ids.length}개와 측정 자료는 지우지 않고 '작업 미지정'으로 남습니다.`)) return;
                    await PS().unassignTask(g.name);
                });
            } else if (act === 'del') {
                el.addEventListener('click', async () => {
                    if (!confirm(`작업 '${g.name}'의 조사항목 ${g.ids.length}개를 모두 해제할까요?\n(지금까지 남긴 조사 이력은 그대로 남습니다)`)) return;
                    await unassign(g.ids, false);
                });
            }
        });
        if (PS() && PS().bindItems) box.querySelectorAll('.sv-task-pz').forEach(el => PS().bindItems(el));
        syncBulk();
        box.querySelectorAll('.sv-ti[data-fid]').forEach(el => el.addEventListener('click', (e) => {
            const id = el.dataset.fid;
            if (e.target.closest('[data-tirep]')) { window.SurveyReport.open('ledger', taskOf(targets.get(id)), id); return; }
            if (targets.has(id)) {
                if (e.shiftKey || e.ctrlKey || e.metaKey || pickMode) { pickClick(id, [...el.parentElement.querySelectorAll('.sv-ti[data-fid]')].map(x => x.dataset.fid), e); return; }
                anchor = id;
            }
            box.querySelectorAll('.sv-ti.on').forEach(x => x.classList.remove('on'));
            el.classList.add('on');
            goTo(id);
        }));
    }

    // 상단 메뉴 '현장조사' 화면 켜고 끄기 (관망도 화면에서는 조사항목·선택 도구를 숨기고 원래 심볼로 표시)
    function setMode(on) {
        on = !!on;
        if (!on && selecting) stopSelect();
        if (!on) { sel.clear(); bulkTask = null; pickMode = false; }
        mode = on;
        setHint();
        if (!on) document.body.classList.remove('sv-ph-on');
        document.body.classList.toggle('survey-mode', on);
        // 관망 레이어 창 (관망관리와 같은 옆 창, js/netManage.js)
        if (window.NetManage && window.NetManage.syncNetPanel) window.NetManage.syncNetPanel();
        const title = document.querySelector('#gisLayerControlPanel .glc-title');
        if (title) title.textContent = on ? '현장조사 작업' : '관망 레이어';
        if (on && filterOn()) rebuild();   // 개폐 값(관망도)이 그새 바뀌었을 수 있음
        updateLegend();
        renderTaskList();
        syncSelLayer();
        if (window.FacilityEditor && window.FacilityEditor.onModeChange) window.FacilityEditor.onModeChange();
        document.dispatchEvent(new CustomEvent('survey-mode-change', { detail: { on } }));
        redraw();
    }

    // ───────────────────────── 초기화 ─────────────────────────
    function init() {
        const bShow = $('btnSurveyShow');
        if (bShow) bShow.addEventListener('click', (e) => { e.stopPropagation(); setShown(!shown); });
        const bAs = $('btnSurveyAssign');
        if (bAs) bAs.addEventListener('click', (e) => { e.stopPropagation(); if (!sel.size && PS() && PS().isActive() && !PS().selCount()) { alert('수압측정: 지도를 눌러 측정 지점을 만든 뒤(또는 지점을 눌러 고른 뒤) 다시 누르세요.\n고른 지점을 새 작업(예: 삼방동 수압저하 수압측정)이나 기존 수압측정 작업에 넣습니다.'); return; } if (!sel.size && !(PS() && PS().selCount())) { if (!selecting) startSelect(); alert('선택 모드를 켰습니다. 지도에서 시설을 고른 뒤 다시 누르세요.\n· 끌기: 사각형 안 시설 선택\n· Shift+끌기: 더하기 · Ctrl+끌기: 빼기\n· 시설 누르기: 선택에 넣기 / 다시 누르면 빼기'); return; } assign(); });
        $('svTaskQuery') && $('svTaskQuery').addEventListener('click', openQuery);
        const sl = $('svSelLayer');
        if (sl) { sl.addEventListener('change', () => setSelLayer(sl.value)); }
        // 관망 레이어 이름을 눌러 현재 레이어를 바꾸면 수압측정 선택은 끝
        document.addEventListener('glc-active-layer', (e) => { if (e.detail && e.detail.key && PS() && PS().isActive()) PS().setActive(false); syncSelLayer(); });
        document.addEventListener('pz-active-change', syncSelLayer);
        document.addEventListener('survey-photos-change', renderTaskList);
        document.addEventListener('consumer-form-change', () => { if (panelItem && document.querySelector('#facilityDetailContent .cs-form')) refreshPanel(); });
        let pzT = 0;
        document.addEventListener('gis-data-ready', () => { index = null; renderTaskList(); redraw(); });
        document.addEventListener('pz-change', () => { setHint(); clearTimeout(pzT); pzT = setTimeout(renderTaskList, 60); });
        setTimeout(syncSelLayer, 0);
        $('svNetToggle') && $('svNetToggle').addEventListener('click', () => { if (window.NetManage) window.NetManage.toggleNetPanel(); });
        // 레이어 창의 [지도에서 선택]: 한 번 누르면 켜고, 다시 누르면 끔
        $('svTaskSelect') && $('svTaskSelect').addEventListener('click', () => { selecting ? stopSelect() : startSelect(); });
        document.addEventListener('keydown', (e) => {
            if (!selecting) return;
            if (e.key === 'Escape') { if (drag) { drag = null; updateOverlay(); } else if (sel.size) { sel.clear(); setHint(); redraw(); } else stopSelect(); }
        });
        setShown(shown);
        rebuild();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    // 지도 도구 사용 중(현장 추가 그리기·조사항목 선택)에는 시설·블록 클릭 선택을 막음
    // 밸브명 라벨이 유량계 같은 마커 위에 있으면, 누른 것은 마커가 아니라 라벨의 밸브
    document.addEventListener('click', (e) => {
        if (!mode || !isoRects.length || !e.target.closest || !e.target.closest('.leaflet-marker-icon') || window.__gisToolBusy()) return;
        const mp = map();
        if (!mp || !mp.getContainer().contains(e.target)) return;
        const cp = mp.mouseEventToContainerPoint(e);
        if (!labelAt(cp)) return;
        e.stopPropagation();
        mp.fire('click', { latlng: mp.containerPointToLatLng(cp), containerPoint: cp, layerPoint: mp.containerPointToLayerPoint(cp), originalEvent: e });
    }, true);
    window.__gisToolBusy = () => selecting || !!(window.QgSelect && window.QgSelect.isOn()) || !!(window.FieldAdd && window.FieldAdd.isDrawing()) || !!(window.LayerEdit && window.LayerEdit.isBusy()) || !!(window.NetManage && window.NetManage.isPlacing()) || !!(window.PressureSurvey && window.PressureSurvey.isPlacing());

    // 밸브명 라벨을 누른 것 (그릴 때 적어 둔 자리)
    function labelAt(cp) {
        const mp = map(), pad = isTouch() ? 5 : 1;
        return isoRects.find(r => { const q = mp.latLngToContainerPoint([r.p.lat, r.p.lng]); return cp.x >= q.x + r.dx - pad && cp.x <= q.x + r.dx + r.w + pad && cp.y >= q.y + r.dy - pad && cp.y <= q.y + r.dy + r.h + pad; });
    }
    // 지도에서 조사항목 원을 눌렀을 때 (레이어를 꺼 두어도 원은 보이므로 따로 찾음)
    function hitTest(ll) {
        const mp = map();
        if (!mode || !mp || !shown || !visible.size || mp.getZoom() < 13) return null;
        const cp = mp.latLngToContainerPoint(ll);
        const lb = labelAt(cp);
        if (lb) { isoFocus = lb.k; return itemById(lb.k); }
        let best = null, bd = isTouch() ? 22 : 14;
        visible.forEach((rec, id) => {
            const p = posOf(id, rec);
            if (!p) return;
            const q = mp.latLngToContainerPoint([p.lat, p.lng]);
            const d = Math.hypot(q.x - cp.x, q.y - cp.y);
            if (d < bd) { bd = d; best = id; }
        });
        if (best && best !== baseOf(best)) isoFocus = best;
        return best ? itemById(best) : null;
    }

    window.SurveyTargets = {
        hitTest,
        setMode,
        isMode: () => mode,
        openQuery,
        kindOf,
        isShown: () => shown,
        hiddenSet,
        draw,
        isSelecting: () => selecting,
        selectedIds: () => [...sel.keys()],
        _pickMs: () => lastPickMs,
        startSelect,
        stopSelect,
        setShown,
        get: (id) => targets.get(id) || null,
        goTo,
        labelOf: (id) => { const lb = itemLabel(id), k = (isoBy.get(String(id)) || [])[0]; return { layer: layerName(id) || ((window.FacilityEditor && window.FacilityEditor.layerOf({ id })) || {}).name || '현장조사', code: (k && isoName(targets.get(k))) || (/^BIL-/.test(id) ? id : `${lb.t} ${lb.s}`.trim()) }; },
        panelHtml,
        bindPanel,
        // 조서·대장(js/surveyReport.js)·수용가조사 입력(js/consumerSurvey.js)
        tasks, KIND, ST, baseOf, itemById, posOf, natCmp, roleName, opOf, OP_NAME, isoName, whoAmI, patch: (keys, p) => patchMany(keys, p, ''),
        statusName: (st) => (ST[st] || {}).name || st,
        isTaskHidden, renderTaskList,
        _state: () => ({ targets, sel, raw, path: PATH }),
        _rebuild: () => rebuild()
    };
})();
