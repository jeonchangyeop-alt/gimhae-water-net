/**
 * 김해관망관리 - 5. 관망관리 (js/netManage.js)
 *
 * 경계밸브현황·누수관리·불용관관리·관망도보완 기록을 관망도 지도 위에서 등록·관리하고, 총괄조서·대장으로 봄 (4.현장조사와 같은 틀)
 *  - 상단 메뉴 5.관망관리 ▸ 경계밸브현황(BVALVE_MGMT) / 누수관리(LEAK_MGMT) / 불용관관리(UNUSED_PIPE) / 관망도보완(NET_FIX) → 같은 지도 화면 + body.manage-mode
 *  - 레이어 창: 관리 종류 탭, [위치 찍기] [선 그리기] [기존 시설 선택], [조서] [대장] [가져오기], 상태 필터, 기록 목록
 *  - 기록 하나 = 대상(기존 시설 관리번호 연결 또는 새로 찍은 점·선) + 양식 항목 + 상태 + 등록·수정 이력
 *  - 3.관망도 시설물 상세창의 [관리 등록] 으로도 바로 등록 (facilityEditor.js 가 panelHtml/bindPanel 호출)
 *  - 양식 항목은 아래 KINDS 의 fields 한 곳만 고치면 입력창·조서·대장·엑셀·가져오기에 모두 반영됨
 *    (지금은 기본 틀. 실제 조서·대장 양식을 받으면 항목을 맞춰 고칠 예정)
 *
 * 저장: {BASE}/manage/{bvalve|leak|unused|netfix}/{기록ID} = { no, st, g:{t:'pt',lat,lng}|{t:'ln',c}|null, ref?:{id,layer,code}, f:{항목}, createdAt, createdBy, at, by, imp?, deleted? }
 *       이력은 {BASE}/history/{기록ID}, {BASE}/recent (facilityEditor 와 같은 곳)
 */
(function () {
    'use strict';

    const IS_DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const BASE = IS_DEV ? 'waterManager/facilityEdits_dev' : 'waterManager/facilityEdits';
    const PATH = BASE + '/manage';
    const LS_CACHE = 'net_manage_v1' + (IS_DEV ? '_dev' : '');
    const LS_SHOWLAYERS = 'net_manage_show_layers_v1';

    // ───────────────────────── 양식 (기본 틀) ─────────────────────────
    // type: text·date·num·select·area / auto: 위치에서 자동으로 채움(addr·blk·ref·mat·dia·len) / sum: 조서 합계 / group: 조서 항목별 건수
    const COMMON_HEAD = [
        { k: 'addr', l: '주소', type: 'text', auto: 'addr', wide: true },
        { k: 'blk', l: '블록', type: 'text', auto: 'blk' },
        { k: 'ref', l: '대상 관리번호', type: 'text', auto: 'ref' },
        { k: 'mat', l: '관종', type: 'text', auto: 'mat' },
        { k: 'dia', l: '관경(mm)', type: 'num', auto: 'dia' }
    ];
    const KINDS = {
        // 경계밸브현황(2026-12-04, 사용자 요청: 관리 레이어 맨 앞): 블록 경계 밸브의 위치·개폐 상태·점검 결과 (기본 틀)
        bvalve: {
            name: '경계밸브현황', short: '경계밸브', color: '#0891B2', prefix: 'B', view: 'BVALVE_MGMT', icon: 'fa-road-barrier', geom: 'pt',
            dateLabel: '확인일',
            status: [{ k: 'todo', n: '차단(정상)', c: '#0891B2' }, { k: 'open', n: '개방', c: '#DC2626' }, { k: 'check', n: '점검필요', c: '#F59E0B' }],
            fields: [
                { k: 'date', l: '확인일', type: 'date', req: true },
                ...COMMON_HEAD,
                { k: 'blk2', l: '인접 블록', type: 'text' },
                { k: 'vtype', l: '밸브 종류', type: 'select', opts: ['제수밸브', '제수변(원형)', '감압밸브', '기타'], group: true },
                { k: 'state', l: '개폐 상태', type: 'select', opts: ['닫힘', '열림', '반개', '확인 불가'], group: true },
                { k: 'turn', l: '회전수', type: 'num' },
                { k: 'loc', l: '설치 위치', type: 'select', opts: ['차도', '보도', '사유지', '기타'], group: true },
                { k: 'cond', l: '점검 결과', type: 'select', opts: ['양호', '조작 불가', '맨홀 매몰', '누수', '기타'], group: true },
                { k: 'memo', l: '비고', type: 'area', wide: true }
            ]
        },
        leak: {
            name: '누수관리', short: '누수', color: '#DC2626', prefix: 'L', view: 'LEAK_MGMT', icon: 'fa-droplet', geom: 'pt',
            dateLabel: '발견일',
            status: [{ k: 'todo', n: '미수리', c: '#DC2626' }, { k: 'done', n: '수리완료', c: '#16A34A' }, { k: 'false', n: '오탐', c: '#94A3B8' }],
            fields: [
                { k: 'date', l: '발견일', type: 'date', req: true },
                ...COMMON_HEAD,
                { k: 'part', l: '누수 부위', type: 'select', opts: ['배수관(본관)', '급수관', '계량기 주변', '밸브', '소화전', '기타'], group: true },
                { k: 'cause', l: '누수 원인', type: 'select', opts: ['부식', '노후', '접합부 불량', '외부 충격', '동파', '지반 침하', '기타'], group: true },
                { k: 'detect', l: '탐지 방법', type: 'select', opts: ['청음', '상관식', '육안', '민원 신고', '기타'], group: true },
                { k: 'qty', l: '누수량(m³/일)', type: 'num', sum: true },
                { k: 'rdate', l: '수리일', type: 'date' },
                { k: 'rmethod', l: '수리 방법', type: 'select', opts: ['관 교체', '보수밴드', '접합부 재시공', '밸브 교체', '기타'], group: true },
                { k: 'firm', l: '시공업체', type: 'text' },
                { k: 'cost', l: '공사비(원)', type: 'num', sum: true },
                { k: 'memo', l: '비고', type: 'area', wide: true }
            ]
        },
        unused: {
            name: '불용관관리', short: '불용관', color: '#EA580C', prefix: 'U', view: 'UNUSED_PIPE', icon: 'fa-link-slash', geom: 'ln',
            dateLabel: '발견일',
            status: [{ k: 'todo', n: '정비대상', c: '#EA580C' }, { k: 'done', n: '정비완료', c: '#16A34A' }],
            fields: [
                { k: 'date', l: '발견일', type: 'date', req: true },
                ...COMMON_HEAD,
                { k: 'len', l: '연장(m)', type: 'num', auto: 'len', sum: true },
                { k: 'how', l: '발견 경위', type: 'select', opts: ['수리 중 발견', '현장 조사', '민원', '도면 검토', '기타'], group: true },
                { k: 'flow', l: '통수 여부', type: 'select', opts: ['통수', '단수', '확인 불가'], group: true },
                { k: 'plan', l: '조치 방안', type: 'select', opts: ['절단·캡 처리', '철거', '폐관 매몰 유지', '재사용', '검토 중'], group: true },
                { k: 'adate', l: '조치일', type: 'date' },
                { k: 'firm', l: '시공업체', type: 'text' },
                { k: 'cost', l: '공사비(원)', type: 'num', sum: true },
                { k: 'memo', l: '비고', type: 'area', wide: true }
            ]
        },
        netfix: {
            name: '관망도보완', short: '보완', color: '#7C3AED', prefix: 'N', view: 'NET_FIX', icon: 'fa-pen-ruler', geom: 'ln',
            dateLabel: '확인일',
            status: [{ k: 'todo', n: '보완대상', c: '#7C3AED' }, { k: 'done', n: '반영완료', c: '#16A34A' }],
            fields: [
                { k: 'date', l: '확인일', type: 'date', req: true },
                ...COMMON_HEAD,
                { k: 'len', l: '연장(m)', type: 'num', auto: 'len', sum: true },
                { k: 'ftype', l: '보완 유형', type: 'select', opts: ['관로 누락', '관로 위치 오류', '관로 속성 오류', '밸브 누락', '밸브 위치 오류', '기타'], group: true },
                { k: 'how', l: '확인 방법', type: 'select', opts: ['현장 확인', '준공도면', '관로 탐사', '기타'], group: true },
                { k: 'content', l: '보완 내용', type: 'area', wide: true },
                { k: 'adate', l: '반영일', type: 'date' },
                { k: 'memo', l: '비고', type: 'area', wide: true }
            ]
        }
    };
    const VIEW_KIND = { BVALVE_MGMT: 'bvalve', LEAK_MGMT: 'leak', UNUSED_PIPE: 'unused', NET_FIX: 'netfix' };

    const $ = (id) => document.getElementById(id);
    const mm = () => window.mapManager;
    const map = () => (window.mapManager && window.mapManager.map) || null;
    const isTouch = () => (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);
    const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const r7 = (x) => Math.round(Number(x) * 1e7) / 1e7;
    const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const numFmt = (v, dig) => (v === null || v === undefined || v === '' || isNaN(v) ? '-' : Number(v).toLocaleString(undefined, { maximumFractionDigits: dig === undefined ? 1 : dig }));

    // ───────────────────────── 저장소 ─────────────────────────
    let data = { bvalve: {}, leak: {}, unused: {}, netfix: {} };
    try { const c = JSON.parse(localStorage.getItem(LS_CACHE) || 'null'); if (c) data = Object.assign(data, c); } catch (e) {}
    function getDb() {
        if (window.__facilityEditDb) return window.__facilityEditDb;
        try { if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) return firebase.database(); } catch (e) {}
        return null;
    }
    function withTimeout(p, ms) { return Promise.race([p.then(() => 'ok'), new Promise(r => setTimeout(() => r('timeout'), ms))]); }
    async function writeUpdates(updates) {
        const db = getDb();
        if (!db) return 'local';
        try { return await withTimeout(db.ref().update(updates), 8000); } catch (e) { console.warn('[NetManage] 저장 실패', e); return 'error'; }
    }
    function newKey(fid) {
        const db = getDb();
        try { if (db) return db.ref(BASE + '/history/' + fid).push().key; } catch (e) {}
        return 'L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    }
    function resultMsg(r) {
        return r === 'ok' ? '클라우드에 저장되어 모든 직원에게 공유됩니다.' : r === 'timeout' ? '기기에 저장했습니다. 인터넷이 연결되면 자동으로 올라갑니다.' : '기기에만 저장했습니다 (클라우드 연결 없음).';
    }
    function saveCache() { try { localStorage.setItem(LS_CACHE, JSON.stringify(data)); } catch (e) {} }
    function askName(action) {
        let by = (localStorage.getItem('last_surveyor_name') || '').trim();
        if (!by) by = (prompt(`${action}하는 사람 이름을 입력해 주세요.`) || '').trim();
        if (by) { try { localStorage.setItem('last_surveyor_name', by); } catch (e) {} }
        return by;
    }

    let listening = false;
    function listen() {
        if (listening) return;
        const db = getDb();
        if (!db) return;
        listening = true;
        db.ref(PATH).on('value', (snap) => {
            const v = snap.val() || {};
            data = { bvalve: v.bvalve || {}, leak: v.leak || {}, unused: v.unused || {}, netfix: v.netfix || {} };
            saveCache();
            refreshAll();
        }, () => { listening = false; });
    }
    let listenTries = 0;
    const listenTimer = setInterval(() => { listen(); if (listening || ++listenTries > 30) clearInterval(listenTimer); }, 1000);

    function records(kind, withDeleted) {
        const o = data[kind] || {};
        return Object.keys(o).map(id => ({ id, ...o[id] })).filter(r => withDeleted || !r.deleted);
    }
    function recById(id) {
        for (const k of Object.keys(KINDS)) if (data[k] && data[k][id]) return { id, kind: k, ...data[k][id] };
        return null;
    }
    function statusOf(kind, st) { return KINDS[kind].status.find(s => s.k === st) || KINDS[kind].status[0]; }
    function nextNo(kind, dateStr) {
        const y = String(dateStr || today()).slice(0, 4);
        const pre = `${KINDS[kind].prefix}-${y}-`;
        let max = 0;
        records(kind, true).forEach(r => { if (r.no && r.no.startsWith(pre)) max = Math.max(max, parseInt(r.no.slice(pre.length), 10) || 0); });
        return pre + String(max + 1).padStart(3, '0');
    }
    function centerOf(g) {
        if (!g) return null;
        if (g.t === 'pt') return [g.lat, g.lng];
        const c = g.c || [];
        if (!c.length) return null;
        const m = c[Math.floor(c.length / 2)];
        if (c.length % 2 === 0 && c.length >= 2) { const a = c[c.length / 2 - 1]; return [(a[0] + m[0]) / 2, (a[1] + m[1]) / 2]; }
        return m;
    }
    function lengthM(c) {
        let s = 0;
        for (let i = 1; i < (c || []).length; i++) {
            const a = c[i - 1], b = c[i];
            s += Math.hypot((b[1] - a[1]) * 111320 * Math.cos(a[0] * Math.PI / 180), (b[0] - a[0]) * 110574);
        }
        return s;
    }

    // ───────────────────────── 화면 상태 ─────────────────────────
    let kind = null;              // 지금 화면의 관리 종류 (null 이면 관망관리 화면 아님)
    let filterSt = 'all';
    let searchText = '';
    let selectedId = null;
    let placing = null;           // { mode:'pt'|'ln'|'pick', pts:[], group, ind, rubber }
    // 관망 레이어 창 열림 여부: 화면별 { manage, survey }
    const LS_NETOPEN = 'net_layers_open_v1';
    let netOpen = { manage: false, survey: false, analysis: false };
    try { netOpen = Object.assign(netOpen, JSON.parse(localStorage.getItem(LS_NETOPEN) || 'null') || {}); } catch (e) {}
    try { if (localStorage.getItem(LS_SHOWLAYERS) === 'true') netOpen.manage = true; } catch (e) {}
    function netMode() { return kind ? 'manage' : document.body.classList.contains('survey-mode') ? 'survey' : document.body.classList.contains('na-mode') ? 'analysis' : null; }
    let showLayers = false; // 지금 화면 기준 (버튼 표시용)

    // ───────────────────────── 레이어 켜고 끄기 (관리 종류·상태별) ─────────────────────────
    const LS_VIS = 'net_manage_vis_v2';
    const vis = {};
    Object.keys(KINDS).forEach(k => { vis[k] = { on: true, open: false }; KINDS[k].status.forEach(s => { vis[k][s.k] = true; }); });
    try {
        const v = JSON.parse(localStorage.getItem(LS_VIS) || 'null');
        if (v) Object.keys(v).forEach(k => { if (vis[k]) Object.assign(vis[k], v[k]); });
    } catch (e) {}
    function saveVis() { try { localStorage.setItem(LS_VIS, JSON.stringify(vis)); } catch (e) {} }
    // 레이어 창에서 이름을 눌러 고른 레이어 = [총괄조서]·[대장] 대상 (leak·unused·netfix·aging)
    let activeLayer = null;
    try { activeLayer = localStorage.getItem('net_manage_active_v1') || null; } catch (e) {}
    function setActiveLayer(k) {
        activeLayer = k;
        try { localStorage.setItem('net_manage_active_v1', k); } catch (e) {}
        renderPanel();
    }
    function stKey(k, r) { const s = r.st || 'todo'; return KINDS[k].status.some(x => x.k === s) ? s : KINDS[k].status[0].k; }

    // ───────────────────────── 지도 표시 ─────────────────────────
    let grp = null, renderer = null;
    function ensureLayer() {
        const mp = map();
        if (!mp) return null;
        if (!renderer) renderer = L.canvas({ padding: 0.3 });
        if (!grp) grp = L.layerGroup();
        if (kind && !mp.hasLayer(grp)) grp.addTo(mp);
        if (!kind && mp.hasLayer(grp)) mp.removeLayer(grp);
        return grp;
    }
    function matchSearch(r) {
        const q = searchText.trim().toLowerCase();
        return !q || [r.no, (r.f || {}).addr, (r.f || {}).blk, (r.f || {}).ref, (r.f || {}).memo].some(v => String(v || '').toLowerCase().includes(q));
    }
    // 지도에 보이는 기록 (켜 둔 종류·상태 + 검색)
    function visibleRecords(onlyKind) {
        if (!kind) return [];
        const out = [];
        (onlyKind ? [onlyKind] : Object.keys(KINDS)).forEach(k => {
            if (!vis[k].on) return;
            records(k).forEach(r => { if (vis[k][stKey(k, r)] !== false && matchSearch(r)) out.push({ ...r, kind: k }); });
        });
        return out;
    }
    function drawMap() {
        const g = ensureLayer();
        if (!g) return;
        g.clearLayers();
        if (!kind) return;
        visibleRecords().forEach(r => {
            if (!r.g) return;
            const s = statusOf(r.kind, stKey(r.kind, r));
            const sel = r.id === selectedId;
            if (r.g.t === 'pt') {
                L.circleMarker([r.g.lat, r.g.lng], {
                    renderer, interactive: false, radius: sel ? 10 : 7,
                    color: sel ? '#FFEB00' : '#FFFFFF', weight: sel ? 4 : 2, fillColor: s.c, fillOpacity: 0.95
                }).addTo(g);
            } else if (r.g.c && r.g.c.length >= 2) {
                if (sel) L.polyline(r.g.c, { renderer, interactive: false, color: '#FFEB00', weight: 11, opacity: 0.9 }).addTo(g);
                L.polyline(r.g.c, { renderer, interactive: false, color: '#FFFFFF', weight: 8, opacity: 0.9 }).addTo(g);
                L.polyline(r.g.c, { renderer, interactive: false, color: s.c, weight: 5, opacity: 1, dashArray: stKey(r.kind, r) === 'done' ? null : '10 6' }).addTo(g);
            }
        });
        drawAging();
    }
    function hitTest(ll) {
        const mp = map();
        if (!mp || !kind) return null;
        const cp = mp.latLngToContainerPoint(ll);
        let best = null, bd = isTouch() ? 18 : 11;
        const recs = visibleRecords();
        recs.forEach(r => {
            if (!r.g || r.g.t !== 'pt') return;
            const q = mp.latLngToContainerPoint([r.g.lat, r.g.lng]);
            const d = Math.hypot(q.x - cp.x, q.y - cp.y);
            if (d < bd) { bd = d; best = r; }
        });
        if (best) return best;
        bd = isTouch() ? 12 : 7;
        recs.forEach(r => {
            if (!r.g || r.g.t !== 'ln' || !r.g.c) return;
            let prev = mp.latLngToContainerPoint(r.g.c[0]);
            for (let j = 1; j < r.g.c.length; j++) {
                const q = mp.latLngToContainerPoint(r.g.c[j]);
                const dx = q.x - prev.x, dy = q.y - prev.y, L2 = dx * dx + dy * dy;
                const t = L2 ? Math.max(0, Math.min(1, ((cp.x - prev.x) * dx + (cp.y - prev.y) * dy) / L2)) : 0;
                const d = Math.hypot(prev.x + t * dx - cp.x, prev.y + t * dy - cp.y);
                if (d < bd) { bd = d; best = r; }
                prev = q;
            }
        });
        return best;
    }
    // 지도 클릭(map.js): 관망관리 화면에서 기록을 누르면 그 기록 상세를 열고 true
    function onMapClick(e) {
        if (!kind || placing) return false;
        const r = hitTest(e.latlng);
        if (r) { openRecord(r.id); return true; }
        const a = agingHit(e.latlng);
        if (a) { openAgingItem(a); return true; }
        return false;
    }

    // ───────────────────────── 화면 전환 ─────────────────────────
    function setView(viewType) {
        const k = VIEW_KIND[viewType] || null;
        if (k === kind) { if (k) renderPanel(); return; }
        if (placing) stopPlacing();
        const wasOn = !!kind;
        kind = k;
        selectedId = null;
        if (kind && !activeLayer) activeLayer = kind;
        if (!kind) closeReport();
        document.body.classList.toggle('manage-mode', !!kind);
        syncNetPanel();
        const title = document.querySelector('#gisLayerControlPanel .glc-title');
        if (title && kind) title.textContent = '관망관리';
        else if (title && !document.body.classList.contains('survey-mode')) title.textContent = 'GIS 관망 레이어';
        ensureLayer();
        drawMap();
        renderPanel();
        if (kind && !wasOn && mm() && typeof mm().setLayerDrawerOpen === 'function' && mm().isLayerDrawerOpen && !mm().isLayerDrawerOpen() && window.innerWidth > 768) mm().setLayerDrawerOpen(true);
    }

    // ───────────────────────── 레이어 창: 조서·대장·가져오기 + 관리 레이어 트리 + 노후관선정 ─────────────────────────
    function kindRowHtml(k) {
        const K = KINDS[k];
        const all = records(k);
        const cnt = {};
        all.forEach(r => { const s = stKey(k, r); cnt[s] = (cnt[s] || 0) + 1; });
        const showSubs = K.status.length > 1 && k !== 'netfix';
        const list = vis[k].open ? visibleRecords(k).filter(r => r.kind === k).sort((a, b) => String((b.f || {}).date || b.createdAt || '').localeCompare(String((a.f || {}).date || a.createdAt || ''))) : [];
        const noLoc = all.filter(r => !r.g).length;
        return `<div class="nm-layer ${vis[k].on ? '' : 'off'} ${activeLayer === k ? 'active' : ''}" data-k="${k}" style="--c:${K.color}">
            <div class="nm-layer-head">
                <span class="nm-layer-chk"><input type="checkbox" data-vis="${k}" ${vis[k].on ? 'checked' : ''} title="지도에 보이기">
                    <button type="button" class="nm-layer-sel" data-sel="${k}" title="이 레이어 선택 (총괄조서·대장 대상)"><span class="nm-layer-ic" style="background:${K.color}"><i class="fa-solid ${K.icon}"></i></span>
                    <span class="nm-layer-name">${esc(K.name)}</span></button></span>
                <span class="nm-layer-cnt">${all.length}</span>
                <span class="nm-layer-acts">
                <button type="button" class="nm-ic-btn" data-add="${k}" title="${esc(K.name)} 등록"><i class="fa-solid fa-plus"></i></button>
                <button type="button" class="nm-ic-btn" data-shp="${k}" title="${esc(K.name)} SHP 내보내기"><i class="fa-solid fa-file-export"></i></button>
                <button type="button" class="nm-ic-btn" data-open="${k}" title="목록 보기"><i class="fa-solid fa-chevron-${vis[k].open ? 'up' : 'down'}"></i></button>
                </span>
            </div>
            ${showSubs ? `<div class="nm-subs">${K.status.map(s => `<label class="nm-sub"><input type="checkbox" data-sub="${k}:${s.k}" ${vis[k][s.k] !== false ? 'checked' : ''}>
                <span class="nm-dot" style="background:${s.c}"></span><span>${esc(s.n)}</span><b>${cnt[s.k] || 0}</b></label>`).join('')}</div>` : ''}
            ${noLoc ? `<div class="nm-warn">위치 없는 기록 ${noLoc}건 · 목록에서 눌러 위치 지정</div>` : ''}
            ${vis[k].open ? `<div class="nm-list">${list.slice(0, 300).map(r => {
                const s = statusOf(k, stKey(k, r)); const f = r.f || {};
                return `<div class="nm-row ${r.id === selectedId ? 'on' : ''}" data-id="${esc(r.id)}"><span class="nm-dot" style="background:${s.c}"></span>
                    <span class="nm-row-main"><b>${esc(r.no || '-')}</b> <small>${esc(f.date || '')}</small><br><span class="nm-row-sub">${esc(f.addr || (r.g ? '' : '위치 없음'))}${f.blk ? ' · ' + esc(f.blk) : ''}</span></span>
                    <span class="nm-st" style="color:${s.c}">${esc(s.n)}</span></div>`;
            }).join('') || '<div class="sv-task-empty">기록이 없습니다</div>'}${list.length > 300 ? `<div class="sv-task-empty">… 외 ${list.length - 300}건</div>` : ''}</div>` : ''}
        </div>`;
    }
    function agingHtml() {
        const m = mm();
        const blocks = ((m && m.gisData && m.gisData.blocks) || []).map(b => b.name).sort((a, b) => a.localeCompare(b, 'ko'));
        const res = aging.results;
        return `<div class="nm-layer nm-aging ${aging.on ? '' : 'off'} ${activeLayer === 'aging' ? 'active' : ''}" style="--c:#F59E0B">
            <div class="nm-layer-head">
                <span class="nm-layer-chk"><input type="checkbox" id="nmAgingOn" ${aging.on ? 'checked' : ''} title="지도에 보이기">
                    <button type="button" class="nm-layer-sel" data-sel="aging" title="이 레이어 선택 (총괄조서·대장 대상)"><span class="nm-layer-ic" style="background:#F59E0B"><i class="fa-solid fa-clock-rotate-left"></i></span>
                    <span class="nm-layer-name">노후관선정</span></button></span>
                <span class="nm-layer-cnt">${res.length}</span>
                <button type="button" class="nm-ic-btn" id="nmAgingShp" title="선정 결과 SHP 내보내기" ${res.length ? '' : 'disabled'}><i class="fa-solid fa-file-export"></i></button>
            </div>
            <div class="nm-aging-run">
                <select class="nm-sel" id="nmAgingBlk"><option value="">블록 선택…</option>${blocks.map(b => `<option ${b === aging.blk ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>
                <button type="button" class="nm-ic-btn strong" id="nmAgingRun" title="선택한 블록에서 노후관 선정"><i class="fa-solid fa-play"></i></button>
                <button type="button" class="nm-ic-btn strong" id="nmAgingAll" title="김해 전체 블록에서 점수가 높은 관로 자동 선정"><i class="fa-solid fa-wand-magic-sparkles"></i></button>
                <button type="button" class="nm-ic-btn" id="nmAgingClear" title="결과 지우기" ${res.length ? '' : 'disabled'}><i class="fa-solid fa-eraser"></i></button>
            </div>
            <div class="nm-aging-opt">경과 <input type="number" id="nmAgingAge" value="${aging.minAge}" min="0" max="80"> 년 이상 · 점수 = 경과연수 + 관종 + 누수 이력</div>
            ${aging.msg ? `<div class="nm-aging-msg">${esc(aging.msg)}</div>` : ''}
            ${res.length ? `<div class="nm-list">${res.slice(0, 100).map((a, i) => `<div class="nm-row ${aging.sel === a.id ? 'on' : ''}" data-aging="${esc(a.id)}"><span class="nm-rank">${i + 1}</span>
                <span class="nm-row-main"><b>${esc(a.lbl)}</b><br><span class="nm-row-sub">${esc(a.blk || '')} · ${a.age}년 · 누수 ${a.leaks}건</span></span>
                <span class="nm-st" style="color:#D97706">${a.score}점</span></div>`).join('')}${res.length > 100 ? `<div class="sv-task-empty">… 외 ${res.length - 100}건 (SHP 로 모두 내보낼 수 있음)</div>` : ''}</div>` : ''}
        </div>`;
    }
    function renderPanel() {
        const box = $('nmSection');
        if (!box) return;
        if (!kind) { box.innerHTML = ''; return; }
        const scroll = box.querySelector('.nm-tree') ? box.querySelector('.nm-tree').scrollTop : 0;
        box.innerHTML = `
            <div class="nm-top">
                <button type="button" class="nm-top-btn" data-act="summary"><i class="fa-solid fa-table-list"></i><span>총괄조서</span></button>
                <button type="button" class="nm-top-btn" data-act="ledger"><i class="fa-solid fa-book"></i><span>대장</span></button>
                <button type="button" class="nm-top-btn" data-act="import"><i class="fa-solid fa-file-import"></i><span>가져오기</span></button>
            </div>
            <div class="nm-active-note">조서·대장 대상: <b style="color:${layerColor(activeLayer || kind)}">${esc(layerName(activeLayer || kind))}</b> <small>(아래 레이어 이름을 눌러 바꿈)</small></div>
            <input type="search" class="nm-search" id="nmSearch" placeholder="관리번호·주소·블록 검색" value="${esc(searchText)}">
            <div class="nm-tree">
                ${Object.keys(KINDS).map(kindRowHtml).join('')}
                ${agingHtml()}
            </div>
            <button type="button" class="nm-layers-toggle ${showLayers ? 'on' : ''}" id="nmLayersToggle"><i class="fa-solid fa-layer-group"></i> 관망 레이어 ${showLayers ? '닫기' : '열기'} <i class="fa-solid fa-chevron-${showLayers ? 'left' : 'right'}"></i></button>`;
        const tree = box.querySelector('.nm-tree');
        if (tree) tree.scrollTop = scroll;
        box.querySelectorAll('[data-act]').forEach(b => b.onclick = () => {
            const a = b.dataset.act;
            if (a === 'summary') openReport('summary');
            else if (a === 'ledger') openReport('ledger');
            else if (a === 'import') openImport(activeLayer && activeLayer !== 'aging' ? activeLayer : null);
        });
        box.querySelectorAll('[data-sel]').forEach(b => b.onclick = () => {
            setActiveLayer(b.dataset.sel);
            const rep = $('nmReport');
            if (rep && rep.style.display !== 'none' && reportState) openReport(reportState.type, b.dataset.sel, 'all');
        });
        box.querySelectorAll('[data-vis]').forEach(c => c.onchange = () => { vis[c.dataset.vis].on = c.checked; saveVis(); drawMap(); renderPanel(); });
        box.querySelectorAll('[data-sub]').forEach(c => c.onchange = () => { const [k, s] = c.dataset.sub.split(':'); vis[k][s] = c.checked; saveVis(); drawMap(); renderPanel(); });
        box.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { const k = b.dataset.open; vis[k].open = !vis[k].open; saveVis(); renderPanel(); });
        box.querySelectorAll('[data-shp]').forEach(b => b.onclick = () => exportKindShp(b.dataset.shp));
        box.querySelectorAll('[data-add]').forEach(b => b.onclick = (e) => { e.stopPropagation(); openAddMenu(b, b.dataset.add); });
        box.querySelectorAll('.nm-row[data-id]').forEach(el => el.onclick = () => openRecord(el.dataset.id, true));
        box.querySelectorAll('.nm-row[data-aging]').forEach(el => el.onclick = () => { const a = aging.results.find(x => x.id === el.dataset.aging); if (a) openAgingItem(a, true); });
        const s = $('nmSearch');
        if (s) {
            s.oninput = () => {
                searchText = s.value;
                clearTimeout(s._t);
                s._t = setTimeout(() => { drawMap(); const pos = s.selectionStart; renderPanel(); const s2 = $('nmSearch'); if (s2) { s2.focus(); try { s2.setSelectionRange(pos, pos); } catch (e) {} } }, 250);
            };
        }
        const lt = $('nmLayersToggle');
        if (lt) lt.onclick = () => setShowLayers(!showLayers);
        // 노후관선정
        const on = $('nmAgingOn');
        if (on) on.onchange = () => { aging.on = on.checked; drawAging(); renderPanel(); };
        const bs = $('nmAgingBlk');
        if (bs) bs.onchange = () => { aging.blk = bs.value; };
        const ag = $('nmAgingAge');
        if (ag) ag.onchange = () => { aging.minAge = Math.max(0, parseInt(ag.value, 10) || 0); };
        const run = $('nmAgingRun');
        if (run) run.onclick = () => { if (!aging.blk) { alert('노후관을 선정할 블록을 먼저 고르세요.'); return; } runAging('block'); };
        const all = $('nmAgingAll');
        if (all) all.onclick = () => runAging('all');
        const clr = $('nmAgingClear');
        if (clr) clr.onclick = () => { aging.results = []; aging.msg = ''; aging.sel = null; drawAging(); renderPanel(); if (reportState && reportState.k === 'aging' && $('nmReport') && $('nmReport').style.display !== 'none') openReport(reportState.type, 'aging'); };
        const ashp = $('nmAgingShp');
        if (ashp) ashp.onclick = exportAgingShp;
    }

    // ───── 관망 레이어 창: 관망관리 레이어 창 오른쪽에 붙어 열리고, X 로 닫힘 ─────
    // 3.관망도 레이어 목록(.glc-network-section)을 이 창으로 옮겨 그대로 씀 (닫거나 관망관리를 떠나면 원래 자리로)
    let netHome = null;
    // 지금 화면(관망관리·현장조사)에 맞춰 창을 열거나 닫고, 두 화면의 버튼 글자를 맞춤
    function syncNetPanel() {
        const md = netMode();
        showLayers = !!(md && netOpen[md]);
        if (showLayers) openNetPanel(); else closeNetPanel();
        const sv = $('svNetToggle');
        if (sv) {
            const on = !!netOpen.survey;
            sv.classList.toggle('on', on);
            sv.innerHTML = `<i class="fa-solid fa-layer-group"></i> 관망 레이어 ${on ? '닫기' : '열기'} <i class="fa-solid fa-chevron-${on ? 'left' : 'right'}"></i>`;
        }
    }
    function setShowLayers(on) {
        const md = netMode();
        if (!md) return;
        netOpen[md] = !!on;
        try { localStorage.setItem(LS_NETOPEN, JSON.stringify(netOpen)); localStorage.removeItem(LS_SHOWLAYERS); } catch (e) {}
        syncNetPanel();
        if (kind) renderPanel();
    }
    function openNetPanel() {
        const sec = document.querySelector('.glc-network-section');
        const drawer = $('gisLayerControlPanel');
        if (!sec || !drawer) return;
        let pn = $('nmNetPanel');
        if (!pn) {
            pn = document.createElement('div');
            pn.id = 'nmNetPanel';
            pn.className = 'nm-net-panel';
            pn.innerHTML = `<div class="nm-net-head"><b><i class="fa-solid fa-layer-group"></i> 관망 레이어</b>
                <button type="button" class="glc-toggle-all-btn" id="nmNetAll" title="관망 레이어 모두 켜기/끄기">전체</button>
                <button type="button" class="nm-net-x" id="nmNetClose" title="닫기"><i class="fa-solid fa-xmark"></i></button></div>
                <div class="nm-net-body"></div>`;
            drawer.parentElement.appendChild(pn);
            if (window.L) { L.DomEvent.disableClickPropagation(pn); L.DomEvent.disableScrollPropagation(pn); }
            $('nmNetClose').onclick = () => setShowLayers(false);
            $('nmNetAll').onclick = () => { const b = $('btnGlcToggleAll'); if (b) b.click(); };
        }
        if (!netHome) netHome = { parent: sec.parentElement, next: sec.nextSibling };
        pn.querySelector('.nm-net-body').appendChild(sec);
        pn.style.display = 'flex';
        document.body.classList.add('nm-net-open');
    }
    function closeNetPanel() {
        const pn = $('nmNetPanel');
        const sec = pn && pn.querySelector('.glc-network-section');
        if (sec && netHome) netHome.parent.insertBefore(sec, netHome.next && netHome.next.parentElement === netHome.parent ? netHome.next : null);
        netHome = null;
        if (pn) pn.style.display = 'none';
        document.body.classList.remove('nm-net-open');
    }
    // 레이어 서랍을 접으면 관망 레이어 창도 닫음
    document.addEventListener('glc-drawer-change', () => {
        const m = mm();
        if (showLayers && m && m.isLayerDrawerOpen && !m.isLayerDrawerOpen()) setShowLayers(false);
    });

    // [+] 등록 방법 고르기
    function openAddMenu(btn, k) {
        closeAddMenu();
        const K = KINDS[k];
        const r = btn.getBoundingClientRect();
        const el = document.createElement('div');
        el.id = 'nmAddMenu';
        el.className = 'nav-sub-menu nm-add-menu';
        el.style.left = Math.min(r.left, window.innerWidth - 200) + 'px';
        el.style.top = (r.bottom + 4) + 'px';
        el.innerHTML = `<div class="nm-add-title" style="color:${K.color}">${esc(K.name)} 등록</div>
            <button type="button" class="nm-item" data-m="pt"><i class="fa-solid fa-location-dot"></i><span><b>위치 찍기</b><small>점으로 등록 (관로에 붙음)</small></span></button>
            <button type="button" class="nm-item" data-m="ln"><i class="fa-solid fa-bezier-curve"></i><span><b>선 그리기</b><small>구간을 선으로 등록</small></span></button>
            <button type="button" class="nm-item" data-m="pick"><i class="fa-solid fa-arrow-pointer"></i><span><b>기존 시설 선택</b><small>관로·밸브·수용가와 연결</small></span></button>`;
        document.body.appendChild(el);
        el.querySelectorAll('.nm-item').forEach(b => b.onclick = (e) => {
            e.stopPropagation();
            closeAddMenu();
            if (kind !== k && typeof window.switchMainView === 'function') window.switchMainView(K.view);
            startPlacing(b.dataset.m);
        });
        setTimeout(() => document.addEventListener('click', closeAddMenu, { once: true }), 0);
    }
    function closeAddMenu() { const m = $('nmAddMenu'); if (m) m.remove(); }

    // ───────────────────────── 노후관선정 (기본: 경과연수 + 관종 + 누수 이력 점수) ─────────────────────────
    const aging = { on: true, blk: '', minAge: 30, results: [], msg: '', sel: null, grp: null };
    // 관종 점수 (기본값, 나중에 기준표를 받으면 조정). 원본 라벨이 영문·한글이 섞여 있어 둘 다 봄
    const MAT_RULES = [
        [/DCIP|KCIP|닥타일|덕타일|DUCTILE/i, 5, '덕타일주철관'],
        [/STS|SSP|스테인|스텐/i, 0, '스테인리스관'],
        [/^GSP|아연도/i, 25, '아연도강관'],
        [/^CIP$|^CI$|주철관\(CI\)|회주철|^주철관$/i, 25, '주철관'],
        [/^SP|^ASP|^SPOL|강관|PLP|피복강/i, 15, '강관'],
        [/PVC|HI-?VP|HI-?3P|비닐/i, 15, 'PVC계'],
        [/^PE|폴리에틸렌|PE관|^EP$/i, 8, 'PE계']
    ];
    function matPts(mat) {
        const m = String(mat || '').trim();
        if (!m || m === '--' || m === '미분류' || m === '기타') return 8;
        for (const [re, p] of MAT_RULES) if (re.test(m)) return p;
        return 8;
    }
    function agePts(age) { return age >= 40 ? 40 : age >= 30 ? 30 : age >= 20 ? 15 : age >= 10 ? 5 : 0; }
    function runAging(scope) {
        const m = mm(), le = window.LayerEdit;
        if (!m || !m.gisData) return;
        const t0 = performance.now();
        const year = new Date().getFullYear();
        let ring = null, bb = null;
        if (scope === 'block') {
            const b = le && le.blockByName(aging.blk);
            if (!b) { alert('블록을 찾지 못했습니다.'); return; }
            ring = b.coordinates; bb = le.bboxOf(ring);
        }
        // 누수 기록(오탐 제외) 격자: 관로 10m 안의 누수 건수
        const leakGrid = new Map(), C = 1 / 0.0005;
        records('leak').forEach(r => {
            if (!r.g || stKey('leak', r) === 'false') return;
            const c = centerOf(r.g);
            const key = Math.floor(c[0] * C) + ',' + Math.floor(c[1] * C);
            (leakGrid.get(key) || leakGrid.set(key, []).get(key)).push(c);
        });
        const leaksNear = (cs) => {
            let n = 0;
            const seen = new Set();
            cs.forEach(p => {
                const gx = Math.floor(p[0] * C), gy = Math.floor(p[1] * C);
                for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
                    (leakGrid.get((gx + dx) + ',' + (gy + dy)) || []).forEach(q => {
                        if (seen.has(q)) return;
                        for (let i = 1; i < cs.length; i++) {
                            if (m.distToSegmentMeters(q[0], q[1], cs[i - 1][0], cs[i - 1][1], cs[i][0], cs[i][1]) <= 10) { seen.add(q); n++; break; }
                        }
                    });
                }
            });
            return n;
        };
        const out = [];
        ['pipesLm', 'pipesLm2'].forEach(key => {
            let list = m.gisData[key] || [];
            if (bb) {
                const ix = key === 'pipesLm' ? m.spatialIndexLm : m.spatialIndexLm2;
                list = ix ? ix.query(bb[0], bb[1], bb[2], bb[3], []) : list;
            }
            list.forEach(p => {
                if (p._deleted) return;
                const cs = p.coordinates || p.c;
                if (!cs || cs.length < 2) return;
                const lbl = p._editLbl || p.pip_lbl || '';
                const parts = String(lbl).split('/');
                const y = parseInt(parts[0], 10);
                if (!(y > 1900 && y <= year)) return;
                const age = year - y;
                if (age < aging.minAge) return;
                if (ring) {
                    const mid = cs[Math.floor(cs.length / 2)];
                    if (!le.pointInRing(mid[0], mid[1], ring)) return;
                }
                const lk = leakGrid.size ? leaksNear(cs) : 0;
                const score = agePts(age) + matPts(parts[1]) + Math.min(30, lk * 10);
                out.push({ id: p.id, item: p, lbl, age, mat: parts[1] || '', dia: p.dia, len: p.len, leaks: lk, score });
            });
        });
        out.sort((a, b) => b.score - a.score || b.age - a.age);
        const total = out.length;
        aging.results = scope === 'all' ? out.slice(0, 200) : out.slice(0, 1000);
        aging.results.forEach(a => {
            const cs = a.item.coordinates || a.item.c;
            const mid = cs[Math.floor(cs.length / 2)];
            a.blk = (m.findContainingBlock && m.findContainingBlock(mid[0], mid[1])) || '';
        });
        aging.on = true;
        aging.sel = null;
        aging.msg = scope === 'all'
            ? `김해 전체에서 ${aging.minAge}년 이상 ${total.toLocaleString()}개 중 점수 상위 ${aging.results.length}개 (${Math.round(performance.now() - t0)}ms)`
            : `${aging.blk}: ${aging.minAge}년 이상 ${total.toLocaleString()}개${total > aging.results.length ? `, 상위 ${aging.results.length}개` : ''}`;
        drawAging();
        if (activeLayer !== 'aging') activeLayer = 'aging';
        renderPanel();
        const rep = $('nmReport');
        if (rep && rep.style.display !== 'none' && reportState && reportState.k === 'aging') openReport(reportState.type, 'aging');
        if (aging.results.length && map()) {
            const pts = [];
            aging.results.forEach(a => (a.item.coordinates || a.item.c).forEach(p => pts.push(p)));
            map().fitBounds(L.latLngBounds(pts).pad(0.1), { maxZoom: 17, animate: true });
        }
    }
    function drawAging() {
        const mp = map();
        if (!mp) return;
        if (!aging.grp) aging.grp = L.layerGroup();
        aging.grp.clearLayers();
        if (!kind || !aging.on || !aging.results.length) { if (mp.hasLayer(aging.grp)) mp.removeLayer(aging.grp); return; }
        if (!mp.hasLayer(aging.grp)) aging.grp.addTo(mp);
        if (!renderer) renderer = L.canvas({ padding: 0.3 });
        aging.results.forEach(a => {
            const cs = a.item.coordinates || a.item.c;
            const sel = a.id === aging.sel;
            L.polyline(cs, { renderer, interactive: false, color: sel ? '#FFEB00' : '#78350F', weight: sel ? 11 : 9, opacity: 0.55 }).addTo(aging.grp);
            L.polyline(cs, { renderer, interactive: false, color: a.score >= 70 ? '#DC2626' : a.score >= 50 ? '#F59E0B' : '#FBBF24', weight: 5, opacity: 1 }).addTo(aging.grp);
        });
    }
    function agingHit(ll) {
        const mp = map();
        if (!mp || !aging.on || !aging.results.length) return null;
        const cp = mp.latLngToContainerPoint(ll);
        let best = null, bd = isTouch() ? 12 : 7;
        aging.results.forEach(a => {
            const cs = a.item.coordinates || a.item.c;
            let prev = mp.latLngToContainerPoint(cs[0]);
            for (let j = 1; j < cs.length; j++) {
                const q = mp.latLngToContainerPoint(cs[j]);
                const dx = q.x - prev.x, dy = q.y - prev.y, L2 = dx * dx + dy * dy;
                const t = L2 ? Math.max(0, Math.min(1, ((cp.x - prev.x) * dx + (cp.y - prev.y) * dy) / L2)) : 0;
                const d = Math.hypot(prev.x + t * dx - cp.x, prev.y + t * dy - cp.y);
                if (d < bd) { bd = d; best = a; }
                prev = q;
            }
        });
        return best;
    }
    function openAgingItem(a, pan) {
        aging.sel = a.id;
        drawAging();
        renderPanel();
        const m = mm();
        if (!m) return;
        const cs = a.item.coordinates || a.item.c;
        if (pan) m.map.fitBounds(L.latLngBounds(cs).pad(0.8), { maxZoom: 19, animate: true });
        m.setGisSelection({ kind: 'line', item: a.item });
        if (typeof window.onFacilitySelected === 'function') window.onFacilitySelected({ ...a.item, category: '상수관로', facilityType: 'PIPE' });
    }

    // ───────────────────────── SHP 내보내기 (관리 레이어·노후관 선정 결과) ─────────────────────────
    function fieldName(fd) { return String(fd.k).toUpperCase().slice(0, 10); }
    function exportKindShp(k) {
        if (!window.ShpExport) { alert('SHP 내보내기 도구를 불러오지 못했습니다.'); return; }
        const K = KINDS[k];
        const recs = records(k).filter(r => r.g);
        if (!recs.length) { alert(`${K.name}: 위치가 있는 기록이 없습니다.`); return; }
        const fields = [
            { name: 'MNG_NO', label: '관리번호', type: 'C' },
            { name: 'STATUS', label: '상태', type: 'C' },
            ...K.fields.map(fd => ({ name: fieldName(fd), label: fd.l, type: fd.type === 'num' ? 'N' : 'C', dec: fd.type === 'num' ? 2 : 0 })),
            { name: 'REF_ID', label: '연결 시설 ID', type: 'C' },
            { name: 'REF_LAYER', label: '연결 시설 레이어', type: 'C' },
            { name: 'REG_DATE', label: '등록일', type: 'C' },
            { name: 'REG_BY', label: '등록자', type: 'C' },
            { name: 'REC_ID', label: '기록 ID', type: 'C' }
        ];
        const feat = (r) => {
            const p = { MNG_NO: r.no, STATUS: statusOf(k, stKey(k, r)).n, REF_ID: r.ref ? r.ref.id : '', REF_LAYER: r.ref ? r.ref.layer : '', REG_DATE: String(r.createdAt || '').slice(0, 10), REG_BY: r.createdBy || '', REC_ID: r.id };
            K.fields.forEach(fd => { p[fieldName(fd)] = (r.f || {})[fd.k] || ''; });
            return { g: r.g.t === 'pt' ? [r.g.lat, r.g.lng] : r.g.c, p };
        };
        const layers = [];
        const pts = recs.filter(r => r.g.t === 'pt'), lns = recs.filter(r => r.g.t === 'ln');
        if (pts.length) layers.push({ name: `${K.name}_점`, type: 'point', fields, features: pts.map(feat) });
        if (lns.length) layers.push({ name: `${K.name}_선`, type: 'line', fields, features: lns.map(feat) });
        window.ShpExport.download(`${K.name}_SHP_${today()}`, layers);
    }
    function exportAgingShp() {
        if (!window.ShpExport || !aging.results.length) return;
        window.ShpExport.download(`노후관선정_${today()}`, [{
            name: '노후관선정', type: 'line',
            fields: [
                { name: 'RANK', label: '순위', type: 'N' }, { name: 'PIPE_ID', label: '관로 ID', type: 'C' }, { name: 'LABEL', label: '관로 라벨', type: 'C' },
                { name: 'BLOCK', label: '블록', type: 'C' }, { name: 'AGE', label: '경과연수', type: 'N' }, { name: 'MAT', label: '관종', type: 'C' },
                { name: 'DIA', label: '관경', type: 'N' }, { name: 'LEN', label: '연장(m)', type: 'N', dec: 1 }, { name: 'LEAKS', label: '10m 안 누수 건수', type: 'N' },
                { name: 'SCORE', label: '점수', type: 'N' }
            ],
            features: aging.results.map((a, i) => ({ g: a.item.coordinates || a.item.c, p: { RANK: i + 1, PIPE_ID: a.id, LABEL: a.lbl, BLOCK: a.blk, AGE: a.age, MAT: a.mat, DIA: a.dia, LEN: a.len, LEAKS: a.leaks, SCORE: a.score } }))
        }]);
    }

    // ───────────────────────── 위치 찍기·선 그리기·기존 시설 선택 ─────────────────────────
    function setBar(on, title, hint) {
        const bar = $('nmBar');
        if (!bar) return;
        bar.style.display = on ? 'flex' : 'none';
        if (!on) return;
        $('nmBarTitle').textContent = title;
        $('nmBarHint').textContent = hint;
        const done = $('nmBarDone');
        if (done) {
            done.style.display = placing && placing.mode === 'ln' ? '' : 'none';
            done.disabled = !(placing && placing.pts.length >= 2);
        }
        const undo = $('nmBarUndo');
        if (undo) undo.style.display = placing && placing.mode === 'ln' ? '' : 'none';
    }
    function placingHint() {
        if (!placing) return '';
        if (placing.mode === 'pick') return '관리할 관로·밸브·수용가를 누르세요';
        if (placing.mode === 'pt') return '지도에서 위치를 누르세요 (관로에 자동으로 붙음)';
        const n = placing.pts.length;
        return n < 2 ? (n ? '다음 꼭지점을 누르세요' : '시작점을 누르세요') : `꼭지점 ${n}개 · ${lengthM(placing.pts).toFixed(1)}m · [완료] 또는 오른쪽 클릭`;
    }
    function startPlacing(mode) {
        const mp = map();
        if (!mp || !kind) return;
        if (placing) stopPlacing();
        if (window.LayerEdit && window.LayerEdit.isBusy()) window.LayerEdit.stop();
        if (window.FieldAdd && window.FieldAdd.isDrawing()) window.FieldAdd.stop();
        placing = { mode, pts: [], group: L.layerGroup().addTo(mp), line: null, rubber: null };
        mp.on('click', onPlaceClick);
        mp.on('contextmenu', onPlaceContext);
        mp.on('mousemove', onPlaceMove);
        if (mp.doubleClickZoom) mp.doubleClickZoom.disable();
        mp.getContainer().classList.add('field-add-drawing');
        if (mode !== 'pick' && mp.getZoom() < 16) mp.setZoom(17);
        setBar(true, `${KINDS[kind].name} · ${mode === 'pick' ? '기존 시설 선택' : mode === 'pt' ? '위치 찍기' : '선 그리기'}`, placingHint());
    }
    function stopPlacing() {
        const mp = map();
        if (mp) {
            mp.off('click', onPlaceClick);
            mp.off('contextmenu', onPlaceContext);
            mp.off('mousemove', onPlaceMove);
            if (mp.doubleClickZoom) mp.doubleClickZoom.enable();
            mp.getContainer().classList.remove('field-add-drawing');
            if (placing && placing.group) mp.removeLayer(placing.group);
        }
        placing = null;
        setBar(false);
    }
    function snap(ll) {
        if (!window.FieldAdd || !window.FieldAdd.snapLatLng) return { lat: ll.lat, lng: ll.lng, pipe: null };
        const s = window.FieldAdd.snapLatLng(ll, { force: true });
        return { lat: s.lat, lng: s.lng, pipe: s.pipe };
    }
    function drawPlacing() {
        if (!placing || !placing.group) return;
        placing.group.clearLayers();
        placing.line = null; placing.rubber = null;
        if (placing.pts.length) {
            placing.line = L.polyline(placing.pts.map(p => [p.lat, p.lng]), { color: KINDS[kind].color, weight: 4, interactive: false }).addTo(placing.group);
            placing.pts.forEach((p, i) => L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'fa-vertex-wrap', html: `<span class="fa-vertex ${i === 0 ? 'first' : ''}"></span>`, iconSize: [22, 22], iconAnchor: [11, 11] }), interactive: false, keyboard: false }).addTo(placing.group));
        }
    }
    function onPlaceClick(e) {
        if (!placing) return;
        const m = mm();
        if (placing.mode === 'pick') {
            const hit = m && m.pickFacilityAt(e.latlng);
            if (!hit) { $('nmBarHint').textContent = '여기에는 시설물이 없습니다 · 관로·밸브·수용가를 정확히 누르세요'; return; }
            const it = hit.item;
            const cs = it.coordinates || it.c;
            const g = cs && cs.length >= 2 ? { t: 'ln', c: cs.map(p => [r7(p[0]), r7(p[1])]) } : { t: 'pt', lat: r7(it.lat), lng: r7(it.lng) };
            stopPlacing();
            newDraft(g, it);
            return;
        }
        const s = snap(e.latlng);
        if (placing.mode === 'pt') {
            stopPlacing();
            newDraft({ t: 'pt', lat: r7(s.lat), lng: r7(s.lng) }, s.pipe);
            return;
        }
        placing.pts.push(s);
        drawPlacing();
        setBar(true, $('nmBarTitle').textContent, placingHint());
    }
    function onPlaceContext(e) {
        if (e && e.originalEvent) e.originalEvent.preventDefault();
        if (placing && placing.mode === 'ln' && placing.pts.length >= 2) finishLine();
    }
    function onPlaceMove(e) {
        if (!placing || placing.mode !== 'ln' || !placing.pts.length || isTouch()) return;
        const last = placing.pts[placing.pts.length - 1];
        const lls = [[last.lat, last.lng], [e.latlng.lat, e.latlng.lng]];
        if (!placing.rubber) placing.rubber = L.polyline(lls, { color: KINDS[kind].color, weight: 2, dashArray: '6 5', interactive: false }).addTo(placing.group);
        else placing.rubber.setLatLngs(lls);
    }
    function finishLine() {
        if (!placing || placing.pts.length < 2) return;
        const pts = placing.pts;
        const ref = pts[0].pipe || pts[pts.length - 1].pipe || null;
        stopPlacing();
        newDraft({ t: 'ln', c: pts.map(p => [r7(p.lat), r7(p.lng)]) }, ref);
    }

    // ───────────────────────── 새 기록 (위치에서 자동 기입) ─────────────────────────
    let draft = null; // { id, kind, g, ref, f, st, isNew }
    function refInfo(it) {
        if (!it) return null;
        const FE = window.FacilityEditor;
        const id = String(it.id || '');
        const out = { id, layer: '', code: '', mat: '', dia: '' };
        if (FE && FE.layerOf(it)) {
            const L0 = FE.layerOf(it);
            out.layer = L0.name;
            const at = FE.attrsOf(it) || {};
            out.code = at.ftr ? String(at.ftr) : id;
            if (L0.kind === 'pipe' && FE.pipeInfo) {
                const pi = FE.pipeInfo(it, 0) || {};
                out.mat = pi.mat || ''; out.dia = pi.dia || '';
            } else {
                out.dia = it.dia ? String(it.dia) : '';
            }
        } else {
            out.code = id;
        }
        return out;
    }
    async function newDraft(g, refItem) {
        if (!kind) return;
        const FE = window.FacilityEditor;
        if (FE && FE.loadAttrs) { try { await FE.loadAttrs(); } catch (e) {} }
        const m = mm();
        const c = centerOf(g);
        const f = { date: today() };
        const ref = refInfo(refItem);
        if (ref) { f.ref = ref.code; f.mat = ref.mat; f.dia = ref.dia; }
        else if (m && c) {
            // 연결 시설이 없으면 30m 안의 가장 가까운 관로에서 관종·관경만 참고
            const p = m.findNearestGisPipe(c[0], c[1], 30);
            const pi = p && FE && FE.pipeInfo ? FE.pipeInfo(p, null) : null;
            if (pi) { f.mat = pi.mat; f.dia = pi.dia; }
        }
        if (c && m) f.blk = (m.findContainingBlock && m.findContainingBlock(c[0], c[1])) || '';
        if (g.t === 'ln' && KINDS[kind].fields.some(x => x.k === 'len')) f.len = (Math.round(lengthM(g.c) * 10) / 10).toString();
        draft = { id: KINDS[kind].prefix + 'X' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase(), kind, g, ref: ref ? { id: ref.id, layer: ref.layer, code: ref.code } : null, f, st: 'todo', isNew: true, addrPending: true };
        selectedId = null;
        showDetail(draft);
        if (m && c) {
            m.map.panTo(c, { animate: true });
            try {
                const ad = await Promise.race([m.resolveAddressAt(c[0], c[1]), new Promise(r => setTimeout(() => r(null), 5000))]);
                if (draft && draft.isNew) {
                    draft.addrPending = false;
                    const addr = ad ? (ad.road || ad.parcel || (ad.nearRoad ? '인근 ' + ad.nearRoad : '')) : '';
                    const inp = document.querySelector('#facilityDetailContent .nm-input[data-k="addr"]');
                    if (inp && !inp.value) inp.value = addr;
                    draft.f.addr = draft.f.addr || addr;
                }
            } catch (e) {}
        }
    }

    // ───────────────────────── 상세창 (입력·수정) ─────────────────────────
    function fieldInput(fd, v) {
        const val = v === undefined || v === null ? '' : v;
        const base = `class="nm-input" data-k="${fd.k}"`;
        if (fd.type === 'select') {
            const opts = [...fd.opts];
            if (val && !opts.includes(val)) opts.push(val);
            return `<select ${base}><option value="">-</option>${opts.map(o => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
        }
        if (fd.type === 'area') return `<textarea ${base} rows="2">${esc(val)}</textarea>`;
        const t = fd.type === 'date' ? 'date' : fd.type === 'num' ? 'number' : 'text';
        return `<input ${base} type="${t}" ${fd.type === 'num' ? 'step="any" inputmode="decimal"' : ''} value="${esc(val)}" ${fd.auto === 'addr' && draft && draft.addrPending && !val ? 'placeholder="주소 찾는 중…"' : ''}>`;
    }
    function showDetail(rec) {
        const container = $('facilityDetailContent');
        if (!container) return;
        container.dataset.owner = 'nm:' + rec.id;
        const K = KINDS[rec.kind];
        if (typeof window.openSidePanel === 'function') window.openSidePanel();
        if (typeof window.switchTab === 'function') window.switchTab('surveyTab');
        const ss = $('surveySectionForm');
        if (ss) ss.style.display = 'none';
        const ttl = $('sidePanelMainTitle');
        if (ttl) ttl.textContent = `${K.name}${rec.isNew ? ' · 신규 등록' : ''}`;
        const st = rec.st || 'todo';
        const f = rec.f || {};
        const loc = !rec.g ? '<span class="nm-warn-inline">위치 없음</span>' : rec.g.t === 'pt' ? '점' : `선 ${numFmt(lengthM(rec.g.c), 1)}m`;
        container.innerHTML = `
            <div class="fe-head">
                <div class="fe-head-row">
                    <span class="fe-layer-tag" style="background:${K.color}1A;color:${K.color}">${esc(K.name)}</span>
                    <span class="fe-code">${esc(rec.no || (rec.isNew ? '저장 시 번호 부여' : ''))}</span>
                </div>
                <div class="fe-actions">
                    ${rec.g ? '<button type="button" class="fe-btn" id="nmGo" title="지도에서 위치 보기"><i class="fa-solid fa-location-crosshairs"></i></button>' : ''}
                </div>
            </div>
            <div class="nm-status">${K.status.map(s => `<button type="button" class="nm-st-btn ${s.k === st ? 'on' : ''}" data-st="${s.k}" style="--c:${s.c}">${esc(s.n)}</button>`).join('')}</div>
            <div class="nm-meta">대상: ${rec.ref ? `<button type="button" class="nm-link" id="nmRefOpen" title="원본 시설물 정보 보기">${esc(rec.ref.layer || '')} ${esc(rec.ref.code || rec.ref.id)} <i class="fa-solid fa-arrow-up-right-from-square"></i></button>` : '새로 지정한 위치'} · ${loc}
                ${!rec.isNew ? `<br>등록 ${esc((rec.createdAt || '').slice(0, 10))} ${esc(rec.createdBy || '')}${rec.at && rec.at !== rec.createdAt ? ` · 최근 수정 ${esc(String(rec.at).slice(0, 10))} ${esc(rec.by || '')}` : ''}${rec.imp ? ` · 가져옴(${esc(rec.imp.file || '')})` : ''}` : ''}</div>
            <div class="nm-form">${K.fields.map(fd => `<label class="nm-field ${fd.wide || fd.type === 'area' ? 'wide' : ''}"><span>${esc(fd.l)}${fd.req ? ' *' : ''}${fd.auto ? ' <i class="fa-solid fa-wand-magic-sparkles" title="위치에서 자동으로 채움"></i>' : ''}</span>${fieldInput(fd, f[fd.k])}</label>`).join('')}</div>
            <div class="blk-actions">
                <button type="button" class="fe-btn-wide nm-save" id="nmSave"><i class="fa-solid fa-check"></i> ${rec.isNew ? '등록 저장' : '수정 저장'}</button>
                ${!rec.g ? '<button type="button" class="fe-btn-wide" id="nmSetLoc"><i class="fa-solid fa-location-dot"></i> 위치 지정</button>' : ''}
                ${rec.isNew ? '<button type="button" class="fe-btn-wide" id="nmCancel"><i class="fa-solid fa-xmark"></i> 취소</button>' : '<button type="button" class="fe-btn-wide danger" id="nmDelete"><i class="fa-solid fa-trash"></i> 삭제</button>'}
            </div>
            <div class="fe-hint"><i class="fa-solid fa-circle-info"></i> 지금 항목은 기본 틀입니다. 실제 조서·대장 양식에 맞춰 항목을 바꿀 예정입니다. <i class="fa-solid fa-wand-magic-sparkles"></i> 표시는 위치에서 자동으로 채운 값입니다.</div>`;
        let curSt = st;
        container.querySelectorAll('.nm-st-btn').forEach(b => b.onclick = () => {
            curSt = b.dataset.st;
            container.querySelectorAll('.nm-st-btn').forEach(x => x.classList.toggle('on', x === b));
        });
        const go = $('nmGo');
        if (go) go.onclick = () => focusRec(rec);
        const refBtn = $('nmRefOpen');
        if (refBtn) refBtn.onclick = () => openOriginal(rec.ref);
        $('nmSave').onclick = () => saveRecord(rec, curSt);
        const cancel = $('nmCancel');
        if (cancel) cancel.onclick = () => { draft = null; if (typeof window.closeSidePanel === 'function') window.closeSidePanel(); };
        const del = $('nmDelete');
        if (del) del.onclick = () => deleteRecord(rec);
        const setLoc = $('nmSetLoc');
        if (setLoc) setLoc.onclick = () => { relocating = rec.id; startPlacing(KINDS[rec.kind].geom === 'ln' ? 'ln' : 'pt'); };
    }
    let relocating = null; // 위치 없는 기록에 위치를 붙이는 중
    function readForm() {
        const f = {};
        document.querySelectorAll('#facilityDetailContent .nm-input').forEach(inp => { f[inp.dataset.k] = String(inp.value || '').trim(); });
        return f;
    }
    async function saveRecord(rec, st) {
        const K = KINDS[rec.kind];
        const f = readForm();
        const miss = K.fields.filter(fd => fd.req && !f[fd.k]);
        if (miss.length) { alert(`${miss.map(x => x.l).join(', ')} 을(를) 입력해 주세요.`); return; }
        const by = askName(rec.isNew ? '등록' : '수정');
        if (!by) return;
        const now = new Date().toISOString();
        const id = rec.isNew ? rec.id.replace(/X/, '') : rec.id;
        const prev = rec.isNew ? null : (data[rec.kind][rec.id] || {});
        const out = rec.isNew
            ? { no: nextNo(rec.kind, f.date), st, g: rec.g || null, ref: rec.ref || null, f, createdAt: now, createdBy: by, at: now, by }
            : { ...prev, st, f, at: now, by };
        const changes = {};
        if (prev) {
            K.fields.forEach(fd => { const a = (prev.f || {})[fd.k] || '', b = f[fd.k] || ''; if (a !== b) changes[fd.k] = { from: a, to: b }; });
            if ((prev.st || 'todo') !== st) changes.st = { from: statusOf(rec.kind, prev.st).n, to: statusOf(rec.kind, st).n };
        }
        if (!rec.isNew && !Object.keys(changes).length) { alert('바뀐 내용이 없습니다.'); return; }
        const key = newKey(id);
        const summary = rec.isNew ? `${K.name} 등록` : Object.keys(changes).map(k => `${k === 'st' ? '상태' : (K.fields.find(x => x.k === k) || {}).l || k} ${changes[k].from || '-'}→${changes[k].to || '-'}`).join(', ');
        const updates = {};
        updates[`${PATH}/${rec.kind}/${id}`] = JSON.parse(JSON.stringify(out));
        updates[`${BASE}/history/${id}/${key}`] = { at: now, by, layer: K.name, code: out.no, manage: rec.kind, created: !!rec.isNew, changes: rec.isNew ? null : changes, memo: '', photos: 0 };
        updates[`${BASE}/recent/${key}`] = { fid: id, at: now, by, layer: K.name, code: out.no, summary };
        const btn = $('nmSave');
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 저장 중…'; }
        const result = await writeUpdates(updates);
        if (btn) btn.disabled = false;
        if (result === 'error') { if (btn) btn.innerHTML = '<i class="fa-solid fa-check"></i> 다시 저장'; alert('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'); return; }
        data[rec.kind][id] = JSON.parse(JSON.stringify(out));
        saveCache();
        draft = null;
        selectedId = id;
        refreshAll();
        openRecord(id);
        setTimeout(() => alert(`[${rec.isNew ? '등록' : '수정'} 완료] ${K.name} ${out.no}\n${resultMsg(result)}`), 30);
    }
    async function deleteRecord(rec) {
        const K = KINDS[rec.kind];
        if (!confirm(`${K.name} ${rec.no} 기록을 삭제할까요?\n삭제한 기록은 이력에 남고 되살릴 수 있습니다.`)) return;
        const by = askName('삭제');
        if (!by) return;
        const now = new Date().toISOString();
        const key = newKey(rec.id);
        const updates = {};
        updates[`${PATH}/${rec.kind}/${rec.id}/deleted`] = { at: now, by };
        updates[`${BASE}/history/${rec.id}/${key}`] = { at: now, by, layer: K.name, code: rec.no, manage: rec.kind, deleted: true, memo: '', photos: 0 };
        updates[`${BASE}/recent/${key}`] = { fid: rec.id, at: now, by, layer: K.name, code: rec.no, summary: '삭제' };
        const result = await writeUpdates(updates);
        if (result === 'error') { alert('삭제를 저장하지 못했습니다.'); return; }
        if (data[rec.kind][rec.id]) data[rec.kind][rec.id].deleted = { at: now, by };
        saveCache();
        selectedId = null;
        refreshAll();
        if (typeof window.closeSidePanel === 'function') window.closeSidePanel();
        setTimeout(() => alert(`[삭제 완료] ${K.name} ${rec.no}\n${resultMsg(result)}`), 30);
    }
    // 연결된 원본 시설물 상세 (원본 값·수정 이력 확인)
    function openOriginal(ref) {
        if (!ref) return;
        const FE = window.FacilityEditor, m = mm();
        const it = (String(ref.id).startsWith('ADD-') && FE && FE.getAdded(ref.id)) || (window.LayerEdit && window.LayerEdit.datasetItem(ref.id));
        if (!it) { alert('연결된 원본 시설물을 찾지 못했습니다 (삭제되었을 수 있음).'); return; }
        const cs = it.coordinates || it.c;
        if (m) {
            m.setGisSelection(cs ? { kind: 'line', item: it } : { kind: 'point', lat: it.lat, lng: it.lng, item: it });
            if (cs) m.map.fitBounds(L.latLngBounds(cs).pad(0.8), { maxZoom: 19, animate: true });
            else m.map.setView([it.lat, it.lng], Math.max(m.map.getZoom(), 18), { animate: true });
        }
        const ft = it._added && FE ? FE.facilityTypeOf(it) : /^BIL-/.test(it.id) ? 'CONSUMER' : /^VLV-/.test(it.id) ? 'VALVE' : 'PIPE';
        if (typeof window.onFacilitySelected === 'function') window.onFacilitySelected({ ...it, facilityType: ft });
    }
    function focusRec(rec) {
        const m = mm();
        const c = centerOf(rec.g);
        if (!m || !c) return;
        if (rec.g.t === 'ln' && rec.g.c.length >= 2) m.map.fitBounds(L.latLngBounds(rec.g.c).pad(0.6), { maxZoom: 19, animate: true });
        else m.map.setView(c, Math.max(m.map.getZoom(), 18), { animate: true });
    }
    function openRecord(id, pan) {
        const r = recById(id);
        if (!r) return;
        if (!kind && typeof window.switchMainView === 'function') window.switchMainView(KINDS[r.kind].view);
        selectedId = id;
        drawMap();
        renderPanel();
        showDetail({ ...r, isNew: false });
        if (pan && r.g) focusRec(r);
    }

    // 위치 없는 기록에 위치 붙이기 (가져온 기록 등)
    const _newDraft = newDraft;
    newDraft = async function (g, refItem) {
        if (relocating) {
            const id = relocating;
            relocating = null;
            const r = recById(id);
            if (!r) return;
            const by = askName('위치 지정');
            if (!by) return;
            const now = new Date().toISOString();
            const updates = {};
            updates[`${PATH}/${r.kind}/${id}/g`] = g;
            updates[`${PATH}/${r.kind}/${id}/at`] = now;
            updates[`${PATH}/${r.kind}/${id}/by`] = by;
            const ref = refInfo(refItem);
            if (ref) updates[`${PATH}/${r.kind}/${id}/ref`] = { id: ref.id, layer: ref.layer, code: ref.code };
            // 비어 있는 블록·연장은 새 위치에서 채움
            const c = centerOf(g), m = mm();
            const fNew = { ...(r.f || {}) };
            if (!fNew.blk && c && m && m.findContainingBlock) fNew.blk = m.findContainingBlock(c[0], c[1]) || '';
            if (g.t === 'ln' && !fNew.len && KINDS[r.kind].fields.some(x => x.k === 'len')) fNew.len = (Math.round(lengthM(g.c) * 10) / 10).toString();
            updates[`${PATH}/${r.kind}/${id}/f`] = fNew;
            data[r.kind][id].f = fNew;
            const result = await writeUpdates(updates);
            if (result === 'error') { alert('저장하지 못했습니다.'); return; }
            data[r.kind][id].g = g;
            if (ref) data[r.kind][id].ref = { id: ref.id, layer: ref.layer, code: ref.code };
            saveCache();
            refreshAll();
            openRecord(id);
            return;
        }
        return _newDraft(g, refItem);
    };

    // ───────────────────────── 3.관망도 상세창의 [관리 등록] ─────────────────────────
    function linkedRecords(facId) {
        const out = [];
        Object.keys(KINDS).forEach(k => records(k).forEach(r => { if (r.ref && r.ref.id === facId) out.push({ ...r, kind: k }); }));
        return out;
    }
    function panelHtml(f) {
        if (!f || f._draft || !f.id) return '';
        const linked = linkedRecords(String(f.id));
        return `<div class="nm-reg">
            <span class="nm-reg-lbl"><i class="fa-solid fa-toolbox"></i> 관리 등록</span>
            ${Object.keys(KINDS).map(k => `<button type="button" class="nm-reg-btn" data-k="${k}" style="--c:${KINDS[k].color}"><i class="fa-solid ${KINDS[k].icon}"></i> ${KINDS[k].short}</button>`).join('')}
            ${linked.length ? `<div class="nm-reg-linked">${linked.map(r => `<button type="button" class="nm-reg-rec" data-id="${esc(r.id)}" style="--c:${KINDS[r.kind].color}">${esc(KINDS[r.kind].short)} ${esc(r.no)} · ${esc(statusOf(r.kind, r.st).n)}</button>`).join('')}</div>` : ''}
        </div>`;
    }
    function bindPanel(f) {
        document.querySelectorAll('#facilityDetailContent .nm-reg-btn').forEach(b => b.onclick = () => createFromFacility(b.dataset.k, f));
        document.querySelectorAll('#facilityDetailContent .nm-reg-rec').forEach(b => b.onclick = () => openRecord(b.dataset.id, true));
    }
    function createFromFacility(k, f) {
        const K = KINDS[k];
        if (!K) return;
        const it = (window.FacilityEditor && window.FacilityEditor.getAdded && f._added && window.FacilityEditor.getAdded(f.id))
            || (window.LayerEdit && window.LayerEdit.datasetItem && window.LayerEdit.datasetItem(f.id)) || f;
        const cs = it.coordinates || it.c;
        const g = cs && cs.length >= 2 ? { t: 'ln', c: cs.map(p => [r7(p[0]), r7(p[1])]) } : (it.lat ? { t: 'pt', lat: r7(it.lat), lng: r7(it.lng) } : null);
        if (!g) return;
        if (typeof window.switchMainView === 'function') window.switchMainView(K.view);
        // 누수는 '점' 기록: 관로에서 등록하면 그 관로 위의 누수 위치를 찍게 함 (찍은 점은 관로에 붙고 관로와 연결됨)
        if (K.geom === 'pt' && g.t === 'ln') {
            setTimeout(() => {
                startPlacing('pt');
                const h = $('nmBarHint');
                if (h) h.textContent = `관로 ${refInfo(it) ? refInfo(it).code : ''} 위의 누수 위치를 누르세요`;
            }, 250);
            return;
        }
        setTimeout(() => newDraft(g, it), 250);
    }

    // ───────────────────────── 총괄조서·대장 ─────────────────────────
    function yearsOf(k) {
        const ys = new Set();
        records(k).forEach(r => { const y = String((r.f || {}).date || r.createdAt || '').slice(0, 4); if (/^\d{4}$/.test(y)) ys.add(y); });
        return [...ys].sort().reverse();
    }
    function inYear(r, y) { return y === 'all' || String((r.f || {}).date || r.createdAt || '').slice(0, 4) === y; }
    function buildSummary(k, y) {
        const K = KINDS[k];
        const list = records(k).filter(r => inYear(r, y));
        const sums = K.fields.filter(fd => fd.sum);
        const sumOf = (arr, key) => arr.reduce((s, r) => s + (parseFloat(String((r.f || {})[key] || '').replace(/,/g, '')) || 0), 0);
        const tables = [];
        // 1. 총괄 (상태별)
        tables.push({
            title: '1. 총괄',
            head: ['구분', '건수', ...sums.map(s => s.l)],
            rows: [...K.status.map(s => { const a = list.filter(r => stKey(k, r) === s.k); return [s.n, a.length, ...sums.map(x => sumOf(a, x.k))]; }),
                ['합계', list.length, ...sums.map(x => sumOf(list, x.k))]],
            totalRow: true
        });
        // 2. 블록별
        const byBlk = {};
        list.forEach(r => { const b = (r.f || {}).blk || '(블록 없음)'; (byBlk[b] = byBlk[b] || []).push(r); });
        tables.push({
            title: '2. 블록별',
            head: ['블록', '건수', ...K.status.map(s => s.n), ...sums.map(s => s.l)],
            rows: [...Object.keys(byBlk).sort((a, b) => byBlk[b].length - byBlk[a].length || a.localeCompare(b)).map(b => {
                const a = byBlk[b];
                return [b, a.length, ...K.status.map(s => a.filter(r => stKey(k, r) === s.k).length), ...sums.map(x => sumOf(a, x.k))];
            }), ['합계', list.length, ...K.status.map(s => list.filter(r => stKey(k, r) === s.k).length), ...sums.map(x => sumOf(list, x.k))]],
            totalRow: true
        });
        // 3. 월별
        const months = Array.from({ length: 12 }, (_, i) => i + 1);
        const monthOf = (r) => parseInt(String((r.f || {}).date || r.createdAt || '').slice(5, 7), 10);
        tables.push({
            title: `3. 월별 (${K.dateLabel} 기준)`,
            head: ['구분', ...months.map(m => `${m}월`), '합계'],
            rows: [['건수', ...months.map(m => list.filter(r => monthOf(r) === m).length), list.length]]
        });
        // 4. 항목별 건수 (부위·원인 등)
        K.fields.filter(fd => fd.group).forEach((fd, i) => {
            const c = {};
            list.forEach(r => { const v = (r.f || {})[fd.k] || '(미입력)'; c[v] = (c[v] || 0) + 1; });
            const keys = [...fd.opts.filter(o => c[o]), ...Object.keys(c).filter(o => !fd.opts.includes(o))];
            if (!keys.length) return;
            tables.push({ title: `${4 + i}. ${fd.l}별`, head: [fd.l, '건수', '비율'], rows: keys.map(v => [v, c[v], list.length ? `${(c[v] / list.length * 100).toFixed(1)}%` : '-']), small: true });
        });
        return { list, tables };
    }
    function buildLedger(k, y) {
        const K = KINDS[k];
        const list = records(k).filter(r => inYear(r, y)).sort((a, b) => String(a.no || '').localeCompare(String(b.no || '')));
        const head = ['연번', '관리번호', '상태', ...K.fields.map(f => f.l), '위도', '경도', '등록자', '등록일'];
        const rows = list.map((r, i) => {
            const c = centerOf(r.g);
            return [i + 1, r.no || '', statusOf(k, r.st).n, ...K.fields.map(f => (r.f || {})[f.k] || ''), c ? c[0] : '', c ? c[1] : '', r.createdBy || '', String(r.createdAt || '').slice(0, 10)];
        });
        return { list, head, rows };
    }
    // 노후관선정 결과 조서·대장 (선정 결과는 화면에만 있음)
    function buildAgingSummary() {
        const list = aging.results;
        const lenSum = (a) => a.reduce((s, x) => s + (parseFloat(x.len) || 0), 0);
        const group = (keyFn, order) => {
            const g = {};
            list.forEach(a => { const k = keyFn(a); (g[k] = g[k] || []).push(a); });
            const keys = order ? order.filter(k => g[k]) : Object.keys(g).sort((x, y) => g[y].length - g[x].length);
            return keys.map(k => [k, g[k].length, lenSum(g[k]), Math.round(g[k].reduce((s, x) => s + x.score, 0) / g[k].length)]);
        };
        const ageBand = (a) => a.age >= 40 ? '40년 이상' : a.age >= 30 ? '30~39년' : a.age >= 20 ? '20~29년' : '20년 미만';
        const scoreBand = (a) => a.score >= 70 ? '70점 이상' : a.score >= 50 ? '50~69점' : '50점 미만';
        const head = (t) => [t, '관로 수', '연장(m)', '평균 점수'];
        return {
            list,
            tables: [
                { title: '1. 총괄', head: ['구분', '관로 수', '연장(m)', '평균 점수'], rows: [['선정 관로', list.length, lenSum(list), list.length ? Math.round(list.reduce((s, x) => s + x.score, 0) / list.length) : 0]], totalRow: true },
                { title: '2. 블록별', head: head('블록'), rows: group(a => a.blk || '(블록 없음)'), blockCol: 0 },
                { title: '3. 경과연수별', head: head('경과연수'), rows: group(ageBand, ['40년 이상', '30~39년', '20~29년', '20년 미만']), small: true },
                { title: '4. 관종별', head: head('관종'), rows: group(a => a.mat || '(미입력)'), small: true },
                { title: '5. 점수대별', head: head('점수'), rows: group(scoreBand, ['70점 이상', '50~69점', '50점 미만']), small: true }
            ]
        };
    }
    function buildAgingLedger() {
        const head = ['순위', '관로 ID', '관로 라벨', '블록', '경과연수', '관종', '관경', '연장(m)', '10m 안 누수', '점수'];
        const rows = aging.results.map((a, i) => [i + 1, a.id, a.lbl, a.blk || '', a.age, a.mat, a.dia || '', a.len || '', a.leaks, a.score]);
        return { list: aging.results, head, rows };
    }

    function tableHtml(head, rows, opts) {
        const fmt = (v) => (typeof v === 'number' ? numFmt(v, 2) : esc(v));
        return `<table class="nm-tbl ${opts && opts.small ? 'small' : ''}"><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>
            <tbody>${rows.map((r, i) => {
                const total = opts && opts.totalRow && i === rows.length - 1;
                const id = opts && opts.ids ? opts.ids[i] : '';
                const blk = !total && opts && opts.blockCol !== undefined && r[opts.blockCol] && !String(r[opts.blockCol]).startsWith('(') ? r[opts.blockCol] : '';
                return `<tr class="${total ? 'total' : ''} ${id && id === reportSel ? 'on' : ''}" ${id ? `data-id="${esc(id)}"` : ''} ${blk ? `data-blk="${esc(blk)}"` : ''}>${r.map(c => `<td>${fmt(c)}</td>`).join('')}</tr>`;
            }).join('')}</tbody></table>`;
    }

    // ───────────────────────── 조서·대장 창: 관망도 지도 위 큰 창 (지도는 그대로 움직일 수 있음) ─────────────────────────
    let reportState = null; // { type, k, y }
    let reportSel = null;
    const LS_REP_GEO = 'net_manage_report_geo_v1'; // 창 위치·크기 {l,t,w,h} (지도 영역 기준 px)
    function layerName(k) { return k === 'aging' ? '노후관선정' : KINDS[k].name; }
    function layerColor(k) { return k === 'aging' ? '#F59E0B' : KINDS[k].color; }
    function reportHost() {
        const mapEl = $('map');
        return (mapEl && mapEl.parentElement) || document.body;
    }
    function openReport(type, k, y) {
        k = k || activeLayer || kind || 'leak';
        const isAging = k === 'aging';
        const ys = isAging ? [] : yearsOf(k);
        y = isAging ? 'all' : (y || (reportState && reportState.k === k && reportState.y) || 'all');
        if (!reportState || reportState.k !== k || reportState.type !== type) reportSel = null;
        reportState = { type, k, y };
        let el = $('nmReport');
        if (!el) {
            el = document.createElement('div');
            el.id = 'nmReport';
            el.className = 'nm-report-dock';
            reportHost().appendChild(el);
            if (window.L) { L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el); }
            try { const g = JSON.parse(localStorage.getItem(LS_REP_GEO) || 'null'); if (g && g.w > 200) applyGeo(el, g); } catch (e) {}
        }
        el.classList.remove('min');
        const title = `${layerName(k)} ${type === 'summary' ? '총괄조서' : '대장'}${y !== 'all' ? ` (${y}년)` : ''}`;
        let body = '';
        if (type === 'summary') {
            const s = isAging ? buildAgingSummary() : buildSummary(k, y);
            body = s.list.length ? s.tables.map(t => `<h4>${esc(t.title)}</h4>${tableHtml(t.head, t.rows, { ...t, blockCol: t.blockCol !== undefined ? t.blockCol : (/블록별/.test(t.title) ? 0 : undefined) })}`).join('')
                : `<div class="nm-empty">${isAging ? '노후관선정 결과가 없습니다. 레이어 창에서 블록을 골라 [▶] 또는 [전체 자동 선정]을 먼저 실행하세요.' : '기록이 없습니다.'}</div>`;
        } else {
            const l = isAging ? buildAgingLedger() : buildLedger(k, y);
            body = l.list.length ? `<div class="nm-ledger-wrap">${tableHtml(l.head, l.rows, { ids: l.list.map(r => r.id) })}</div>`
                : `<div class="nm-empty">${isAging ? '노후관선정 결과가 없습니다.' : '기록이 없습니다.'}</div>`;
        }
        const layerOpts = [...Object.keys(KINDS), 'aging'].map(x => `<option value="${x}" ${x === k ? 'selected' : ''}>${layerName(x)}</option>`).join('');
        el.innerHTML = `
            ${['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map(d => `<div class="nm-rs nm-rs-${d}" data-rs="${d}"></div>`).join('')}
            <div class="nm-report-head">
                <b><i class="fa-solid ${type === 'summary' ? 'fa-table-list' : 'fa-book'}" style="color:${layerColor(k)}"></i> ${esc(title)}</b>
                <div class="nm-report-tools">
                    <div class="nm-seg"><button type="button" class="${type === 'summary' ? 'on' : ''}" data-type="summary">총괄조서</button><button type="button" class="${type === 'ledger' ? 'on' : ''}" data-type="ledger">대장</button></div>
                    <select class="svm-input nm-kindsel" id="nmRepKind">${layerOpts}</select>
                    ${isAging ? '' : `<select class="svm-input nm-year" id="nmYear"><option value="all">전체 기간</option>${ys.map(v => `<option value="${v}" ${v === y ? 'selected' : ''}>${v}년</option>`).join('')}</select>`}
                    <button type="button" class="svm-btn" id="nmRepPrint" title="인쇄 (PDF 로 저장 가능)"><i class="fa-solid fa-print"></i><span> 인쇄</span></button>
                    <button type="button" class="svm-btn primary" id="nmRepXlsx" title="엑셀로 저장"><i class="fa-solid fa-file-excel"></i><span> 엑셀</span></button>
                    <button type="button" class="svm-x" id="nmRepMin" title="접기/펼치기"><i class="fa-solid fa-window-minimize"></i></button>
                    <button type="button" class="svm-x" id="nmRepClose" title="닫기"><i class="fa-solid fa-xmark"></i></button>
                </div>
            </div>
            <div class="nm-report-body" id="nmReportBody">
                <div class="nm-report-title">${esc(title)}</div>
                <div class="nm-report-sub">작성일 ${today()} · 김해시 상수도 관망관리 · 기본 양식(양식 확정 전)${type === 'ledger' ? ' · 줄을 누르면 지도에서 위치를 보여 줍니다 (두 번 누르면 상세)' : ' · 블록 줄을 누르면 그 블록을 보여 줍니다'}</div>
                ${body}
            </div>`;
        el.style.display = 'flex';
        $('nmRepClose').onclick = closeReport;
        $('nmRepMin').onclick = () => el.classList.toggle('min');
        el.querySelectorAll('[data-type]').forEach(b => b.onclick = () => openReport(b.dataset.type, k, y));
        const ysel = $('nmYear');
        if (ysel) ysel.onchange = (e) => openReport(type, k, e.target.value);
        $('nmRepKind').onchange = (e) => { setActiveLayer(e.target.value); openReport(type, e.target.value, 'all'); };
        $('nmRepPrint').onclick = () => printReport(title);
        $('nmRepXlsx').onclick = () => exportXlsx(type, k, y, title);
        el.querySelectorAll('tr[data-id]').forEach(tr => {
            tr.onclick = () => {
                reportSel = tr.dataset.id;
                el.querySelectorAll('tr.on').forEach(x => x.classList.remove('on'));
                tr.classList.add('on');
                locateItem(k, tr.dataset.id);
            };
            tr.ondblclick = () => {
                if (isAging) { const a = aging.results.find(x => x.id === tr.dataset.id); if (a) openAgingItem(a, false); }
                else openRecord(tr.dataset.id, false);
            };
        });
        el.querySelectorAll('tr[data-blk]').forEach(tr => tr.onclick = () => {
            el.querySelectorAll('tr.on').forEach(x => x.classList.remove('on'));
            tr.classList.add('on');
            locateBlock(tr.dataset.blk);
        });
        initWindow(el);
        if (el.dataset.geo === '1') applyGeo(el, readGeo(el)); // 화면 크기가 바뀌었으면 안쪽으로 당김
    }
    function closeReport() {
        const el = $('nmReport');
        if (el) el.style.display = 'none';
    }
    // ───── 창 끌어서 옮기기·크기 조절 (마우스·손가락) ─────
    function readGeo(el) { return { l: el.offsetLeft, t: el.offsetTop, w: el.offsetWidth, h: el.classList.contains('min') ? (parseFloat(el.dataset.h) || 300) : el.offsetHeight }; }
    function applyGeo(el, g) {
        const host = el.parentElement;
        const W = host ? host.clientWidth : window.innerWidth, H = host ? host.clientHeight : window.innerHeight;
        const w = Math.max(280, Math.min(g.w, W - 8)), h = Math.max(140, Math.min(g.h, H - 8));
        const l = Math.max(-w + 120, Math.min(g.l, W - 120));   // 머리 일부(120px)는 항상 보이게
        const t = Math.max(0, Math.min(g.t, H - 44));
        Object.assign(el.style, { left: l + 'px', top: t + 'px', width: w + 'px', height: h + 'px', right: 'auto', bottom: 'auto' });
        el.dataset.h = String(h);
        el.dataset.geo = '1';
    }
    function saveGeo(el) { try { localStorage.setItem(LS_REP_GEO, JSON.stringify(readGeo(el))); } catch (e) {} }
    function initWindow(el) {
        const head = el.querySelector('.nm-report-head');
        // 머리(제목줄) 끌기 → 이동. 단추·선택칸을 누를 때는 끌지 않음
        if (head) head.onpointerdown = (e) => {
            if (e.button && e.button !== 0) return;
            if (e.target.closest('button, select, input, a, .nm-seg')) return;
            e.preventDefault();
            const g0 = readGeo(el), x0 = e.clientX, y0 = e.clientY;
            applyGeo(el, g0);
            el.classList.add('dragging');
            try { head.setPointerCapture(e.pointerId); } catch (er) {}
            head.onpointermove = (ev) => applyGeo(el, { ...g0, l: g0.l + ev.clientX - x0, t: g0.t + ev.clientY - y0 });
            head.onpointerup = head.onpointercancel = () => { head.onpointermove = null; el.classList.remove('dragging'); saveGeo(el); };
        };
        // 가장자리·모서리 끌기 → 크기 조절
        el.querySelectorAll('[data-rs]').forEach(hd => {
            hd.onpointerdown = (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (el.classList.contains('min')) el.classList.remove('min');
                const d = hd.dataset.rs, g0 = readGeo(el), x0 = e.clientX, y0 = e.clientY;
                applyGeo(el, g0);
                el.classList.add('dragging');
                try { hd.setPointerCapture(e.pointerId); } catch (er) {}
                hd.onpointermove = (ev) => {
                    const dx = ev.clientX - x0, dy = ev.clientY - y0;
                    const g = { ...g0 };
                    if (d.includes('e')) g.w = g0.w + dx;
                    if (d.includes('s')) g.h = g0.h + dy;
                    if (d.includes('w')) { g.w = Math.max(280, g0.w - dx); g.l = g0.l + (g0.w - g.w); }
                    if (d.includes('n')) { g.h = Math.max(140, g0.h - dy); g.t = g0.t + (g0.h - g.h); }
                    applyGeo(el, g);
                };
                hd.onpointerup = hd.onpointercancel = () => { hd.onpointermove = null; el.classList.remove('dragging'); saveGeo(el); };
            };
        });
        // 머리를 두 번 누르면 처음 자리(지도 아래쪽)로
        if (head) head.ondblclick = (e) => {
            if (e.target.closest('button, select, input')) return;
            ['left', 'top', 'width', 'height', 'right', 'bottom'].forEach(k => { el.style[k] = ''; });
            delete el.dataset.geo;
            try { localStorage.removeItem(LS_REP_GEO); } catch (er) {}
        };
    }
    // 창에 가려지지 않게: 지도에서 창이 차지하지 않은 가장 넓은 쪽에 대상이 오도록 맞춤
    function fitVisible(bounds, maxZoom) {
        const m = map();
        if (!m) return;
        const el = $('nmReport');
        let pTL = [40, 60], pBR = [40, 20];
        if (el && el.style.display !== 'none') {
            const mr = m.getContainer().getBoundingClientRect(), r = el.getBoundingClientRect();
            const free = { top: r.top - mr.top, bottom: mr.bottom - r.bottom, left: r.left - mr.left, right: mr.right - r.right };
            const best = Object.keys(free).sort((a, b) => free[b] - free[a])[0];
            const W = mr.width, H = mr.height;
            if (best === 'top') pBR = [40, Math.max(20, H - free.top + 16)];
            else if (best === 'bottom') pTL = [40, Math.max(60, H - free.bottom + 16)];
            else if (best === 'left') pBR = [Math.max(40, W - free.left + 16), 20];
            else pTL = [Math.max(40, W - free.right + 16), 60];
        }
        m.fitBounds(bounds, { paddingTopLeft: pTL, paddingBottomRight: pBR, maxZoom: maxZoom || 18, animate: true });
    }
    function locateItem(k, id) {
        let g = null;
        if (k === 'aging') {
            const a = aging.results.find(x => x.id === id);
            if (!a) return;
            aging.sel = id; drawAging(); renderPanel();
            g = { t: 'ln', c: a.item.coordinates || a.item.c };
        } else {
            const r = recById(id);
            if (!r || !r.g) { alert('위치가 없는 기록입니다. 상세창에서 [위치 지정]을 하세요.'); return; }
            if (!vis[k].on) { vis[k].on = true; saveVis(); }
            selectedId = id; drawMap(); renderPanel();
            g = r.g;
        }
        if (g.t === 'pt') fitVisible(L.latLngBounds([[g.lat - 0.0004, g.lng - 0.0005], [g.lat + 0.0004, g.lng + 0.0005]]), 18);
        else fitVisible(L.latLngBounds(g.c).pad(0.5), 19);
        setTimeout(() => flash(g), 450);
    }
    function locateBlock(name) {
        const le = window.LayerEdit;
        const b = le && le.blockByName(name);
        if (!b) return;
        fitVisible(L.latLngBounds(b.coordinates).pad(0.05), 17);
        setTimeout(() => flash({ t: 'pg', c: b.coordinates }), 450);
    }
    // 반짝임: 노란 고리·선이 3번 깜빡이고 사라짐 (SVG 로 그려 CSS 애니메이션)
    let flashGrp = null, flashTimer = null, svgR = null;
    function flash(g) {
        const mp = map();
        if (!mp || !g) return;
        if (!flashGrp) flashGrp = L.layerGroup().addTo(mp);
        if (!mp.hasLayer(flashGrp)) flashGrp.addTo(mp);
        if (!svgR) svgR = L.svg({ padding: 0.5 });
        flashGrp.clearLayers();
        clearTimeout(flashTimer);
        if (g.t === 'pt') {
            L.marker([g.lat, g.lng], { interactive: false, keyboard: false, zIndexOffset: 2000,
                icon: L.divIcon({ className: 'nm-flash-wrap', html: '<span class="nm-flash-ring"></span><span class="nm-flash-ring r2"></span>', iconSize: [60, 60], iconAnchor: [30, 30] }) }).addTo(flashGrp);
        } else {
            const opt = { renderer: svgR, interactive: false, className: 'nm-flash-line', color: '#FFEB00', weight: 14, opacity: 0.95, fill: g.t === 'pg', fillColor: '#FFEB00', fillOpacity: 0.15 };
            (g.t === 'pg' ? L.polygon(g.c, opt) : L.polyline(g.c, opt)).addTo(flashGrp);
        }
        flashTimer = setTimeout(() => flashGrp.clearLayers(), 3300);
    }
    function printReport(title) {
        const body = $('nmReportBody');
        if (!body) return;
        // 새 창을 열지 않고 숨긴 틀(iframe)에서 인쇄 (인쇄 창에서 'PDF로 저장' 가능)
        let fr = $('nmPrintFrame');
        if (fr) fr.remove();
        fr = document.createElement('iframe');
        fr.id = 'nmPrintFrame';
        fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
        document.body.appendChild(fr);
        const d = fr.contentDocument;
        d.open();
        d.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
            body{font-family:'Malgun Gothic',sans-serif;margin:0;color:#000}
            .nm-report-title{font-size:20px;font-weight:800;text-align:center;margin-bottom:4px}
            .nm-report-sub{font-size:11px;text-align:center;color:#444;margin-bottom:14px}
            h4{font-size:13px;margin:14px 0 6px}
            table{border-collapse:collapse;width:100%;font-size:11px;page-break-inside:auto}
            tr{page-break-inside:avoid}
            th,td{border:1px solid #333;padding:3px 5px;text-align:center}
            th{background:#E5E7EB}
            tr.total td{font-weight:700;background:#F3F4F6}
            @page{size:A4 landscape;margin:12mm}
        </style></head><body>${body.innerHTML.replace(/ · 줄을 누르면[^<]*| · 블록 줄을 누르면[^<]*/g, '')}</body></html>`);
        d.close();
        setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { alert('인쇄를 시작하지 못했습니다.'); } }, 250);
    }
    function exportXlsx(type, k, y, title) {
        if (typeof XLSX === 'undefined') { alert('엑셀 도구를 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.'); return; }
        const wb = XLSX.utils.book_new();
        const isAging = k === 'aging';
        if (type === 'summary') {
            const s = isAging ? buildAgingSummary() : buildSummary(k, y);
            const aoa = [[title], [`작성일 ${today()}`], []];
            s.tables.forEach(t => { aoa.push([t.title]); aoa.push(t.head); t.rows.forEach(r => aoa.push(r)); aoa.push([]); });
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '총괄조서');
        }
        const l = isAging ? buildAgingLedger() : buildLedger(k, y);
        const ws = XLSX.utils.aoa_to_sheet([l.head, ...l.rows]);
        ws['!cols'] = l.head.map(h => ({ wch: Math.max(8, String(h).length * 2 + 2) }));
        XLSX.utils.book_append_sheet(wb, ws, '대장');
        XLSX.writeFile(wb, `${title.replace(/[\\/:*?"<>|]/g, '')}_${today()}.xlsx`);
    }

    // ───────────────────────── 기존 엑셀 가져오기 ─────────────────────────
    // TM(동부원점 EPSG:5187 / 중부원점 EPSG:5186, GRS80) → 위경도
    function tmToWgs(x, y, lon0) {
        const a = 6378137, f = 1 / 298.257222101, k0 = 1, FE = 200000, FN = 600000, lat0 = 38 * Math.PI / 180;
        const e2 = 2 * f - f * f, ep2 = e2 / (1 - e2);
        const M = (phi) => a * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256) * phi - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * phi) + (15 * e2 * e2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * phi) - (35 * e2 ** 3 / 3072) * Math.sin(6 * phi));
        const M1 = M(lat0) + (y - FN) / k0;
        const mu = M1 / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256));
        const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
        const phi1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
        const C1 = ep2 * Math.cos(phi1) ** 2, T1 = Math.tan(phi1) ** 2;
        const N1 = a / Math.sqrt(1 - e2 * Math.sin(phi1) ** 2), R1 = a * (1 - e2) / Math.pow(1 - e2 * Math.sin(phi1) ** 2, 1.5);
        const D = (x - FE) / (N1 * k0);
        const lat = phi1 - (N1 * Math.tan(phi1) / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24 + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
        const lon = lon0 * Math.PI / 180 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / Math.cos(phi1);
        return [lat * 180 / Math.PI, lon * 180 / Math.PI];
    }
    function normAddr(s) { return String(s || '').replace(/경상남도|경남|김해시/g, '').replace(/\s+/g, '').replace(/[()]/g, ''); }
    let addrIndex = null;
    function addrLookup(s) {
        const m = mm();
        if (!addrIndex) {
            addrIndex = new Map();
            ((m && m.gisData && m.gisData.billingConsumers) || []).forEach(c => {
                [c.addr, c.oaddr].forEach(a => { const k = normAddr(a); if (k && !addrIndex.has(k)) addrIndex.set(k, c); });
            });
        }
        const k = normAddr(s);
        if (!k) return null;
        return addrIndex.get(k) || null;
    }
    let ftrIndex = null;
    async function ftrLookup(code) {
        const FE = window.FacilityEditor, m = mm();
        if (!ftrIndex) {
            ftrIndex = new Map();
            if (FE && FE.loadAttrs) { try { await FE.loadAttrs(); } catch (e) {} }
            ['pipesLm', 'pipesLm2', 'servicePipes', 'valves'].forEach(key => ((m && m.gisData && m.gisData[key]) || []).forEach(it => {
                const at = FE ? FE.attrsOf(it) : {};
                if (at && at.ftr) { const k = String(Math.round(Number(at.ftr))); if (!ftrIndex.has(k)) ftrIndex.set(k, it); }
            }));
        }
        const k = String(code || '').replace(/[^0-9]/g, '').replace(/^0+/, '');
        return k ? ftrIndex.get(k) || null : null;
    }
    function guessCol(headers, fd) {
        const keys = { date: ['일자', '발견', '확인일', '날짜', '접수'], addr: ['주소', '위치', '소재'], blk: ['블록'], ref: ['관리번호', 'FTR'], mat: ['관종', '재질'], dia: ['관경', '구경', '口徑'],
            part: ['부위'], cause: ['원인'], detect: ['탐지'], qty: ['누수량'], rdate: ['복구일', '복구일자'], rmethod: ['복구방법', '복구 방법'], firm: ['업체', '시공'], cost: ['공사비', '금액', '비용'],
            memo: ['비고'], len: ['연장', '길이'], how: ['경위', '확인방법', '확인 방법'], flow: ['통수'], plan: ['조치방안', '조치 방안'], adate: ['조치일', '반영일'], ftype: ['유형'], content: ['내용'] }[fd.k] || [fd.l];
        const i = headers.findIndex(h => keys.some(kw => String(h).replace(/\s/g, '').includes(kw.replace(/\s/g, ''))));
        return i;
    }
    function cellText(v) {
        if (v === null || v === undefined) return '';
        if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
        return String(v).trim();
    }
    function normDate(s) {
        s = cellText(s);
        const m1 = s.match(/(\d{4})[.\-/년\s]+(\d{1,2})[.\-/월\s]+(\d{1,2})/);
        if (m1) return `${m1[1]}-${m1[2].padStart(2, '0')}-${m1[3].padStart(2, '0')}`;
        const m2 = s.match(/^(\d{4})(\d{2})(\d{2})$/);
        if (m2) return `${m2[1]}-${m2[2]}-${m2[3]}`;
        return s;
    }
    function openModal(title, html, buttons) {
        closeModal();
        const wrap = document.createElement('div');
        wrap.className = 'svm-backdrop';
        wrap.id = 'nmModal';
        wrap.innerHTML = `<div class="svm-card nm-import-card" role="dialog"><div class="svm-head"><b>${esc(title)}</b><button type="button" class="svm-x" title="닫기"><i class="fa-solid fa-xmark"></i></button></div><div class="svm-body">${html}</div><div class="svm-foot"></div></div>`;
        const foot = wrap.querySelector('.svm-foot');
        (buttons || []).forEach(b => {
            const el = document.createElement('button');
            el.type = 'button';
            el.className = 'svm-btn' + (b.primary ? ' primary' : '');
            el.innerHTML = b.label;
            if (b.id) el.id = b.id;
            el.onclick = async () => { if (!b.onClick) { closeModal(); return; } el.disabled = true; const keep = await b.onClick(); el.disabled = false; if (keep !== false) closeModal(); };
            foot.appendChild(el);
        });
        wrap.querySelector('.svm-x').onclick = closeModal;
        document.body.appendChild(wrap);
        return wrap;
    }
    function closeModal() { const m = $('nmModal'); if (m) m.remove(); }

    function openImport(kk) {
        const k = kk || kind || 'leak';
        const K = KINDS[k];
        const w = openModal('기존 엑셀 가져오기', `
            <div class="svm-row"><span class="svm-lbl">넣을 곳</span><select class="svm-input" id="nmImpKind">${Object.keys(KINDS).map(x => `<option value="${x}" ${x === k ? 'selected' : ''}>${KINDS[x].name}</option>`).join('')}</select></div>
            <div class="svm-note">예전에 엑셀로 작성한 ${K.name} 기록을 불러옵니다. 첫 줄이 제목줄(열 이름)인 표를 고르세요. (.xlsx·.xls·.csv)</div>
            <input type="file" id="nmImpFile" accept=".xlsx,.xls,.csv" class="svm-input">
            <div id="nmImpStep"></div>`, [{ label: '닫기' }]);
        w.querySelector('#nmImpKind').onchange = (e) => openImport(e.target.value);
        w.querySelector('#nmImpFile').onchange = async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            if (typeof XLSX === 'undefined') { alert('엑셀 도구를 불러오지 못했습니다.'); return; }
            const buf = await file.arrayBuffer();
            const wb = XLSX.read(buf, { type: 'array', cellDates: true });
            showImportMapping(k, file.name, wb);
        };
    }
    function showImportMapping(k, fileName, wb) {
        const K = KINDS[k];
        const step = $('nmImpStep');
        if (!step) return;
        const sheetName = (step.dataset.sheet && wb.SheetNames.includes(step.dataset.sheet)) ? step.dataset.sheet : wb.SheetNames[0];
        const headRow = parseInt(step.dataset.head || '1', 10);
        const aoa = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: '', raw: true });
        const headers = (aoa[headRow - 1] || []).map((h, i) => cellText(h) || `열${i + 1}`);
        const rows = aoa.slice(headRow).filter(r => r.some(c => cellText(c)));
        const colSel = (id, sel) => `<select class="svm-input nm-imp-col" id="${id}"><option value="-1">(없음)</option>${headers.map((h, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select>`;
        const findH = (kws) => headers.findIndex(h => kws.some(kw => String(h).toUpperCase().replace(/\s/g, '').includes(kw)));
        const latI = findH(['위도', 'LAT']), lngI = findH(['경도', 'LON', 'LNG']), xI = findH(['X좌표', 'X']), yI = findH(['Y좌표', 'Y']);
        const stI = findH(['상태', '복구여부', '처리', '진행']);
        const defLoc = latI >= 0 && lngI >= 0 ? 'latlng' : (xI >= 0 && yI >= 0 ? 'tm' : (guessCol(headers, { k: 'ref' }) >= 0 ? 'ftr' : 'addr'));
        step.innerHTML = `
            <div class="svm-row"><span class="svm-lbl">시트</span><select class="svm-input" id="nmImpSheet">${wb.SheetNames.map(s => `<option ${s === sheetName ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
                <span class="svm-lbl" style="flex-basis:60px">제목줄</span><input class="svm-input" id="nmImpHead" type="number" min="1" value="${headRow}" style="width:70px"></div>
            <div class="svm-note">${esc(fileName)} · 자료 ${rows.length}줄. 양식 항목마다 엑셀의 어느 열인지 고르세요(이름이 비슷한 열은 미리 골라 두었습니다).</div>
            <div class="nm-imp-grid">${K.fields.map(fd => `<span>${esc(fd.l)}</span>${colSel('nmImpC_' + fd.k, guessCol(headers, fd))}`).join('')}
                <span>상태</span>${colSel('nmImpC__st', stI)}</div>
            <div class="svm-note">상태 열의 글자가 ${K.status.map(x => `'${esc(x.n)}'`).join('·')} 중 하나이면 그대로, '완료'가 들어 있으면 ${esc((K.status.find(x => x.k === 'done') || K.status[0]).n)}, 그 밖에는 ${esc(K.status[0].n)}(으)로 넣습니다.</div>
            <div class="svm-row"><span class="svm-lbl">위치 찾기</span><select class="svm-input" id="nmImpLoc">
                <option value="latlng" ${defLoc === 'latlng' ? 'selected' : ''}>위도·경도 열</option>
                <option value="tm" ${defLoc === 'tm' ? 'selected' : ''}>X·Y 좌표 열 (TM 동부원점 EPSG:5187)</option>
                <option value="tm5186">X·Y 좌표 열 (TM 중부원점 EPSG:5186)</option>
                <option value="ftr" ${defLoc === 'ftr' ? 'selected' : ''}>관리번호로 관로·밸브 찾기</option>
                <option value="addr" ${defLoc === 'addr' ? 'selected' : ''}>주소로 찾기 (부과 수용가 주소와 같은 곳)</option>
                <option value="none">위치 없이 가져오기 (나중에 지정)</option></select></div>
            <div class="nm-imp-grid" id="nmImpXY">
                <span>위도 / X</span>${colSel('nmImpX', defLoc === 'tm' ? xI : latI)}
                <span>경도 / Y</span>${colSel('nmImpY', defLoc === 'tm' ? yI : lngI)}
            </div>
            <div class="svm-note">위치를 찾지 못한 줄도 '위치 없음'으로 가져오고, 목록에서 눌러 위치를 지정할 수 있습니다. 같은 파일을 두 번 가져오면 두 번 들어가니 주의하세요.</div>
            <button type="button" class="svm-btn primary" id="nmImpRun"><i class="fa-solid fa-file-import"></i> ${rows.length}건 가져오기</button>
            <div id="nmImpResult" class="svm-note"></div>`;
        step.dataset.sheet = sheetName;
        step.dataset.head = String(headRow);
        $('nmImpSheet').onchange = (e) => { step.dataset.sheet = e.target.value; showImportMapping(k, fileName, wb); };
        $('nmImpHead').onchange = (e) => { step.dataset.head = String(Math.max(1, parseInt(e.target.value, 10) || 1)); showImportMapping(k, fileName, wb); };
        $('nmImpRun').onclick = () => runImport(k, fileName, headers, rows);
    }
    async function runImport(k, fileName, headers, rows) {
        const K = KINDS[k];
        const col = (key) => parseInt(($('nmImpC_' + key) || {}).value || '-1', 10);
        const loc = $('nmImpLoc').value;
        const xi = parseInt($('nmImpX').value, 10), yi = parseInt($('nmImpY').value, 10);
        const by = askName('가져오기');
        if (!by) return;
        const btn = $('nmImpRun');
        btn.disabled = true;
        const res = $('nmImpResult');
        const now = new Date().toISOString();
        const doneSt = K.status.find(x => x.k === 'done') || K.status[K.status.length - 1];
        const updates = {};
        let found = 0, noLoc = 0;
        const base = Date.now();
        const usedNo = new Map();
        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            const f = {};
            K.fields.forEach(fd => {
                const c = col(fd.k);
                if (c < 0) return;
                let v = cellText(row[c]);
                if (fd.type === 'date') v = normDate(row[c]);
                if (fd.type === 'num') v = v.replace(/,/g, '');
                if (v) f[fd.k] = v;
            });
            const stc = col('_st');
            const stv = stc >= 0 ? cellText(row[stc]) : '';
            const exact = K.status.find(x => stv && stv.includes(x.n));
            const st = exact ? exact.k : (stv && stv.includes('완료') ? doneSt.k : (k === 'leak' && /오탐|아님|없음/.test(stv) ? 'false' : K.status[0].k));
            let g = null, ref = null;
            try {
                if ((loc === 'latlng') && xi >= 0 && yi >= 0) {
                    const la = parseFloat(cellText(row[xi])), ln = parseFloat(cellText(row[yi]));
                    if (la > 33 && la < 39 && ln > 124 && ln < 132) g = { t: 'pt', lat: r7(la), lng: r7(ln) };
                } else if ((loc === 'tm' || loc === 'tm5186') && xi >= 0 && yi >= 0) {
                    const x = parseFloat(cellText(row[xi])), y = parseFloat(cellText(row[yi]));
                    if (x > 0 && y > 0) {
                        const p = tmToWgs(x, y, loc === 'tm' ? 129 : 127);
                        if (p[0] > 33 && p[0] < 39 && p[1] > 124 && p[1] < 132) g = { t: 'pt', lat: r7(p[0]), lng: r7(p[1]) };
                    }
                } else if (loc === 'ftr' && f.ref) {
                    const it = await ftrLookup(f.ref);
                    if (it) {
                        const cs = it.coordinates || it.c;
                        g = cs && cs.length >= 2 ? { t: 'ln', c: cs.map(p => [r7(p[0]), r7(p[1])]) } : { t: 'pt', lat: r7(it.lat), lng: r7(it.lng) };
                        const ri = refInfo(it);
                        ref = { id: ri.id, layer: ri.layer, code: ri.code };
                        if (!f.mat && ri.mat) f.mat = ri.mat;
                        if (!f.dia && ri.dia) f.dia = ri.dia;
                    }
                } else if (loc === 'addr' && f.addr) {
                    const c = addrLookup(f.addr);
                    if (c) g = { t: 'pt', lat: r7(c.lat), lng: r7(c.lng) };
                }
            } catch (e) {}
            if (g) {
                found++;
                const c = centerOf(g);
                if (!f.blk && mm() && mm().findContainingBlock) f.blk = mm().findContainingBlock(c[0], c[1]) || '';
                if (g.t === 'ln' && !f.len && K.fields.some(x => x.k === 'len')) f.len = (Math.round(lengthM(g.c) * 10) / 10).toString();
            } else noLoc++;
            // 관리번호: 연도별로 이어서 부여
            const y = String(f.date || '').slice(0, 4) || String(new Date().getFullYear());
            if (!usedNo.has(y)) { const n = nextNo(k, `${y}-01-01`); usedNo.set(y, parseInt(n.slice(-3), 10)); } else usedNo.set(y, usedNo.get(y) + 1);
            const no = `${K.prefix}-${y}-${String(usedNo.get(y)).padStart(3, '0')}`;
            const id = K.prefix + (base + i).toString(36).toUpperCase();
            updates[`${PATH}/${k}/${id}`] = JSON.parse(JSON.stringify({ no, st, g, ref, f, createdAt: now, createdBy: by, at: now, by, imp: { file: fileName, row: i + 1 } }));
            if (i % 200 === 0) { res.textContent = `준비 중… ${i + 1}/${rows.length}`; await new Promise(r => setTimeout(r, 0)); }
        }
        const key = newKey('IMPORT');
        updates[`${BASE}/recent/${key}`] = { fid: 'IMPORT', at: now, by, layer: K.name, code: fileName, summary: `엑셀 가져오기 ${rows.length}건` };
        res.textContent = '저장 중…';
        const result = await writeUpdates(updates);
        btn.disabled = false;
        if (result === 'error') { res.textContent = '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'; return; }
        Object.keys(updates).forEach(p => {
            if (!p.startsWith(PATH + '/')) return;
            const id = p.split('/').pop();
            data[k][id] = updates[p];
        });
        saveCache();
        refreshAll();
        res.innerHTML = `<b>${rows.length}건을 가져왔습니다.</b> 위치 찾음 ${found}건 · 위치 없음 ${noLoc}건<br>${esc(resultMsg(result))}`;
    }

    function refreshAll() {
        drawMap();
        renderPanel();
        const rep = $('nmReport');
        if (rep && rep.style.display !== 'none' && reportState) {
            const wasMin = rep.classList.contains('min');
            const sc = rep.querySelector('.nm-report-body') ? rep.querySelector('.nm-report-body').scrollTop : 0;
            openReport(reportState.type, reportState.k, reportState.y);
            if (wasMin) rep.classList.add('min');
            const b2 = rep.querySelector('.nm-report-body'); if (b2) b2.scrollTop = sc;
        }
    }

    // ───────────────────────── 초기화 ─────────────────────────
    function init() {
        const bar = $('nmBar');
        if (bar && window.L) { L.DomEvent.disableClickPropagation(bar); L.DomEvent.disableScrollPropagation(bar); }
        const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };
        on('nmBarCancel', () => { relocating = null; stopPlacing(); });
        on('nmBarDone', finishLine);
        on('nmBarUndo', () => { if (placing && placing.pts.length) { placing.pts.pop(); drawPlacing(); setBar(true, $('nmBarTitle').textContent, placingHint()); } });
        document.addEventListener('keydown', (e) => {
            if (!placing || /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) return;
            if (e.key === 'Escape') { relocating = null; stopPlacing(); }
            else if (e.key === 'Enter' && placing.mode === 'ln') finishLine();
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.NetManage = {
        KINDS,
        setView,
        isActive: () => !!kind,
        isPlacing: () => !!placing,
        onMapClick,
        hitTest,
        panelHtml,
        bindPanel,
        openRecord,
        openReport,
        records,
        exportKindShp,
        runAging,
        syncNetPanel,
        toggleNetPanel: () => setShowLayers(!showLayers),
        setActiveLayer,
        flash,
        tmToWgs,
        _state: () => ({ kind, data, draft, placing, base: BASE }),
        _resetDb: () => { listening = false; listen(); }
    };
})();
