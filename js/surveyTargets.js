/**
 * 김해관망관리 - 조사항목 (현장 조사할 밸브·수용가를 미리 골라 두고 현장에서 상태 기록)
 *
 * - [선택] 아이콘을 켜고 지도에서 두 점을 차례로 누르면 그 사각형 안의 시설이 선택됨 (같은 곳을 두 번 누르면 1개)
 *   · 화면에 켜 둔 레이어·소분류만 선택 (예: 제수변만 켜 두면 제수변만)
 *   · [빼기]를 켜면 사각형 안의 시설을 선택에서 뺌
 * - [조사항목 지정] → 선택한 시설을 '미조사' 조사항목으로 저장 (클라우드 공유)
 * - 조사항목은 원래 심볼 대신 색 채운 원으로 표시: 미조사 검정 · 조사완료 초록 · 조사불가 빨강
 *   [조사항목 표시] 아이콘으로 켜고 끔 (끄면 원래 밸브 심볼로 종류 확인)
 * - 시설을 누르면 상세창 위쪽에서 상태(미조사/조사완료/조사불가)를 바꾸고, 이력에 남김
 * 저장: {facilityEdits|facilityEdits_dev}/survey/targets/{시설ID} = { st, task, at, by, layer, lat, lng, memo? }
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
    let visible = new Map();          // 켜 둔 작업의 조사항목만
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
        visible = new Map([...targets].filter(([, r]) => !hiddenTasks.has(taskOf(r))));
        updateLegend();
        renderTaskList();
        redraw();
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
    function itemById(id) {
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
    function hiddenSet() { return mode && shown && visible.size ? visible : null; }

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
        // 1) 조사항목: 색 채운 원
        if (mode && shown && visible.size && o.zoom >= 13) {
            const r = (o.zoom >= 15 ? 5.5 : 3.5) * zs;
            const paths = { todo: new Path2D(), done: new Path2D(), fail: new Path2D() };
            let any = false;
            visible.forEach((rec, id) => {
                const p = posOf(id, rec);
                if (!p || !inView(p)) return;
                const [x, y] = toPx(p);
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
        }
        // 2) 지금 고르고 있는 시설: 파란 테두리
        if (sel.size) {
            const r = 9 * zs;
            const path = new Path2D();
            sel.forEach((p) => {
                if (!inView(p)) return;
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
    }

    // ───────────────────────── 선택 모드 (클릭 투 클릭 사각형) ─────────────────────────
    let selecting = false;
    let removeMode = false;
    let cornerA = null;      // 첫 점 (위경도)
    let lastMouse = null;    // 마지막 마우스 위치 (화면 좌표)
    const sel = new Map();   // 시설ID → {lat,lng}
    let rectEl = null, dotEl = null;

    function ensureOverlay() {
        const mp = map();
        if (!mp) return;
        const c = mp.getContainer();
        if (!rectEl) {
            rectEl = document.createElement('div');
            rectEl.className = 'survey-sel-rect';
            dotEl = document.createElement('div');
            dotEl.className = 'survey-sel-dot';
        }
        if (rectEl.parentNode !== c) { c.appendChild(rectEl); c.appendChild(dotEl); }
    }
    function updateOverlay() {
        const mp = map();
        if (!mp || !rectEl) return;
        if (!selecting || !cornerA) { rectEl.style.display = 'none'; dotEl.style.display = 'none'; return; }
        const a = mp.latLngToContainerPoint(cornerA);
        dotEl.style.display = 'block';
        dotEl.style.left = a.x + 'px';
        dotEl.style.top = a.y + 'px';
        if (!lastMouse) { rectEl.style.display = 'none'; return; }
        const x0 = Math.min(a.x, lastMouse.x), y0 = Math.min(a.y, lastMouse.y);
        rectEl.style.display = 'block';
        rectEl.style.left = x0 + 'px';
        rectEl.style.top = y0 + 'px';
        rectEl.style.width = Math.abs(lastMouse.x - a.x) + 'px';
        rectEl.style.height = Math.abs(lastMouse.y - a.y) + 'px';
        rectEl.classList.toggle('remove', removeMode);
    }

    // 화면 사각형 안의 '보이는' 시설 (켜 둔 레이어·소분류만)
    function itemsInRect(p1, p2) {
        const m = mm(), mp = map();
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
        if (vis.valves && m.spatialIndexValves) {
            const sv = sub.valves || {};
            m.spatialIndexValves.query(minLat, maxLat, minLng, maxLng, []).forEach(v => {
                const k = sv[v.cde || 'OTHER'] !== undefined ? (v.cde || 'OTHER') : 'OTHER';
                if (sv[k] === false) return;
                if (inside(v)) out.push(v);
            });
        }
        if (vis.billing && m.spatialIndexBilling) {
            const sb = sub.billing || {};
            m.spatialIndexBilling.query(minLat, maxLat, minLng, maxLng, []).forEach(b => {
                const t = b.cls === '폐전' ? 'closed' : (((b.use && b.use >= 300) || (b.dia && b.dia >= 32)) ? 'bulk' : 'normal');
                if (sb[t] === false) return;
                if (inside(b)) out.push(b);
            });
        }
        if (window.FacilityEditor) {
            window.FacilityEditor.addedFeatures().forEach(a => {
                if (a._geom !== 'point' || (a._vis && vis[a._vis] === false)) return;
                if (a.lat < minLat || a.lat > maxLat || a.lng < minLng || a.lng > maxLng) return;
                if (inside(a)) out.push(a);
            });
        }
        // 조사항목 원으로만 보이는 시설(레이어를 꺼도 원은 보임)도 포함
        if (shown) {
            visible.forEach((rec, id) => {
                const p = posOf(id, rec);
                if (!p || out.some(o => o.id === id)) return;
                if (p.lat < minLat || p.lat > maxLat || p.lng < minLng || p.lng > maxLng) return;
                if (inside(p)) out.push(Object.assign({ id }, p));
            });
        }
        return out;
    }

    function onMapClick(e) {
        if (!selecting) return;
        const mp = map();
        if (!cornerA) {
            cornerA = e.latlng;
            lastMouse = isTouch() ? null : e.containerPoint;
            updateOverlay();
            setHint();
            return;
        }
        const p1 = mp.latLngToContainerPoint(cornerA), p2 = e.containerPoint;
        let items;
        if (Math.hypot(p1.x - p2.x, p1.y - p2.y) < 10) {
            // 같은 곳을 두 번 누름 → 가장 가까운 1개
            const tol = isTouch() ? 24 : 16;
            items = itemsInRect({ x: p2.x - tol, y: p2.y - tol }, { x: p2.x + tol, y: p2.y + tol });
            items.sort((a, b) => {
                const qa = mp.latLngToContainerPoint([a.lat, a.lng]), qb = mp.latLngToContainerPoint([b.lat, b.lng]);
                return Math.hypot(qa.x - p2.x, qa.y - p2.y) - Math.hypot(qb.x - p2.x, qb.y - p2.y);
            });
            items = items.slice(0, 1);
        } else {
            items = itemsInRect(p1, p2);
        }
        items.forEach(it => {
            if (removeMode) sel.delete(it.id);
            else sel.set(it.id, { lat: it.lat, lng: it.lng });
        });
        cornerA = null;
        lastMouse = null;
        updateOverlay();
        setHint(items.length ? `${removeMode ? '뺌' : '추가'} ${items.length}개` : '사각형 안에 보이는 시설이 없습니다');
        redraw();
    }
    let moveRaf = 0;
    function onMouseMove(e) {
        if (!selecting || !cornerA || isTouch()) return;
        lastMouse = e.containerPoint;
        if (moveRaf) return;
        moveRaf = requestAnimationFrame(() => { moveRaf = 0; updateOverlay(); });
    }
    function onMapMove() { if (selecting && cornerA) updateOverlay(); }

    function setHint(extra) {
        const h = $('surveySelHint');
        if (!h) return;
        const base = cornerA ? '반대쪽 모서리를 누르세요' : '사각형의 한 모서리를 누르세요 (같은 곳 두 번 = 1개)';
        h.textContent = `선택 ${sel.size}개 · ${base}${extra ? ' · ' + extra : ''}`;
        $('svBtnRemove') && $('svBtnRemove').classList.toggle('active', removeMode);
        const n = sel.size;
        ['svBtnAssign', 'svBtnUnassign', 'svBtnClear'].forEach(id => { if ($(id)) $(id).disabled = !n; });
    }

    function startSelect() {
        const mp = map();
        if (!mp) return;
        if (window.FieldAdd && window.FieldAdd.isDrawing()) window.FieldAdd.stop();
        selecting = true;
        removeMode = false;
        cornerA = null;
        ensureOverlay();
        mp.on('click', onMapClick);
        mp.on('mousemove', onMouseMove);
        mp.on('move zoom', onMapMove);
        if (mp.doubleClickZoom) mp.doubleClickZoom.disable();
        mp.getContainer().classList.add('survey-selecting');
        $('surveySelectBar').style.display = 'flex';
        $('btnSurveySelect') && $('btnSurveySelect').classList.add('active');
        // 원래 심볼이 보여야 고르기 쉬우므로, 고르는 동안에도 조사항목 원은 그대로 둠
        setHint();
    }
    function stopSelect() {
        const mp = map();
        selecting = false;
        cornerA = null;
        sel.clear();
        if (mp) {
            mp.off('click', onMapClick);
            mp.off('mousemove', onMouseMove);
            mp.off('move zoom', onMapMove);
            if (mp.doubleClickZoom) mp.doubleClickZoom.enable();
            mp.getContainer().classList.remove('survey-selecting');
        }
        updateOverlay();
        if ($('surveySelectBar')) $('surveySelectBar').style.display = 'none';
        $('btnSurveySelect') && $('btnSurveySelect').classList.remove('active');
        redraw();
    }

    function defaultTaskName() {
        const first = [...sel.keys()][0];
        const p = first && sel.get(first);
        const blk = p && mm() && mm().findContainingBlock ? (mm().findContainingBlock(p.lat, p.lng) || '') : '';
        const kinds = new Set([...sel.keys()].map(id => (/^VLV-/.test(id) ? '밸브' : /^BIL-/.test(id) ? '수용가' : '시설')));
        const d = new Date();
        return `${blk ? blk + ' ' : ''}${[...kinds].join('·')}조사 ${d.getMonth() + 1}/${d.getDate()}`;
    }

    async function assign() {
        if (!sel.size) return;
        const ids = [...sel.keys()];
        const already = ids.filter(id => targets.has(id));
        const fresh = ids.filter(id => !targets.has(id));
        if (!fresh.length) { alert('선택한 시설은 모두 이미 조사항목입니다.'); return; }
        const task = prompt(`선택한 ${fresh.length}개를 조사항목(미조사)으로 지정합니다.${already.length ? `\n(이미 조사항목인 ${already.length}개는 그대로 둡니다)` : ''}\n작업 이름:`, defaultTaskName());
        if (task === null) return;
        const by = whoAmI();
        if (!by) return;
        const now = new Date().toISOString();
        const updates = {};
        fresh.forEach(id => {
            const p = sel.get(id);
            const rec = { st: 'todo', task: task.trim(), at: now, by, layer: layerName(id), lat: Math.round(p.lat * 1e7) / 1e7, lng: Math.round(p.lng * 1e7) / 1e7 };
            updates[PATH + '/' + id] = rec;
            raw[id] = rec;
        });
        const r = await writeUpdates(updates);
        if (r === 'error') { alert('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'); return; }
        try { localStorage.setItem(LS_CACHE, JSON.stringify(raw)); } catch (e) {}
        rebuild();
        sel.clear();
        setHint();
        redraw();
        if (!shown) setShown(true);
        alert(`[조사항목 지정] ${fresh.length}개 · ${task}\n${resultMsg(r)}`);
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
        const c = { todo: 0, done: 0, fail: 0 };
        visible.forEach(r => { c[r.st]++; });
        const total = visible.size;
        el.style.display = mode && total ? 'flex' : 'none';
        el.classList.toggle('off', !shown);
        el.innerHTML = `<b>조사항목</b>` +
            Object.keys(ST).map(k => `<span><i style="background:${ST[k].color}"></i>${ST[k].name} ${c[k]}</span>`).join('') +
            `<span class="sv-progress">${total ? Math.round((c.done + c.fail) * 100 / total) : 0}%</span>` +
            (shown ? '' : '<span class="sv-off">(숨김)</span>');
    }

    // ───────────────────────── 상세창 (facilityEditor 에서 호출) ─────────────────────────
    function supports(f) {
        return mode && !!f && !f._draft && (/^VLV-|^BIL-/.test(String(f.id)) || (f._added && f._geom === 'point'));
    }
    function formatTime(iso) {
        const d = new Date(iso);
        if (isNaN(d)) return '';
        const p = (n) => String(n).padStart(2, '0');
        return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
    }
    function panelHtml(f) {
        if (!supports(f)) return '';
        const rec = targets.get(f.id);
        if (!rec) {
            return `<div class="sv-panel sv-panel-none"><span><i class="fa-regular fa-square"></i> 조사항목 아님</span>
                <button type="button" class="sv-mini" id="svPanelAdd"><i class="fa-solid fa-plus"></i> 조사항목으로 지정</button></div>`;
        }
        return `<div class="sv-panel">
            <div class="sv-panel-top"><span class="sv-dot" style="background:${ST[rec.st].color}"></span>
                <b>조사항목</b><span class="sv-task">${esc(rec.task || '')}</span>
                <button type="button" class="sv-link" id="svPanelRemove">목록에서 빼기</button></div>
            <div class="sv-status-row">
                ${Object.keys(ST).map(k => `<button type="button" class="sv-status-btn ${rec.st === k ? 'on' : ''}" data-st="${k}" style="--c:${ST[k].color}">${ST[k].name}</button>`).join('')}
            </div>
            <div class="sv-panel-meta">${esc(ST[rec.st].name)} · ${esc(formatTime(rec.at))} · ${esc(rec.by || '-')}${rec.memo ? ' · ' + esc(rec.memo) : ''}</div>
        </div>`;
    }
    let panelItem = null;
    function bindPanel(f) {
        panelItem = supports(f) ? f : null;
        if (!panelItem) return;
        const add = $('svPanelAdd');
        if (add) add.onclick = async () => {
            sel.clear();
            sel.set(f.id, { lat: f.lat, lng: f.lng });
            await assign();
            sel.clear();
        };
        const rm = $('svPanelRemove');
        if (rm) rm.onclick = () => unassign([f.id]);
        document.querySelectorAll('#facilityDetailContent .sv-status-btn').forEach(b => {
            b.onclick = () => setStatus(f, b.dataset.st);
        });
    }
    function refreshPanel() {
        if (!panelItem) return;
        const box = document.querySelector('#facilityDetailContent .sv-panel');
        if (!box) return;
        const tmp = document.createElement('div');
        tmp.innerHTML = panelHtml(panelItem);
        if (tmp.firstElementChild) box.replaceWith(tmp.firstElementChild);
        bindPanel(panelItem);
    }
    async function setStatus(f, st) {
        const rec = targets.get(f.id);
        if (!rec || !ST[st] || rec.st === st) return;
        const by = whoAmI();
        if (!by) return;
        const memo = ($('inputSurveyMemo') && $('inputSurveyMemo').value.trim()) || '';
        const now = new Date().toISOString();
        const next = Object.assign({}, rec, { st, at: now, by });
        if (memo) next.memo = memo; else delete next.memo;
        const key = newKey(f.id);
        const updates = {};
        updates[PATH + '/' + f.id] = next;
        updates[BASE + '/history/' + f.id + '/' + key] = { at: now, by, memo, survey: st, task: rec.task || '', layer: rec.layer || layerName(f.id), changes: {} };
        updates[BASE + '/recent/' + key] = { fid: f.id, at: now, by, layer: rec.layer || layerName(f.id), code: rec.task || '조사', summary: '조사 ' + ST[st].name };
        const r = await writeUpdates(updates);
        if (r === 'error') { alert('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'); return; }
        raw[f.id] = next;
        try { localStorage.setItem(LS_CACHE, JSON.stringify(raw)); } catch (e) {}
        rebuild();
        refreshPanel();
        if (memo && $('inputSurveyMemo')) $('inputSurveyMemo').value = '';
        const badge = $('historyCountBadge');
        if (badge && !isNaN(parseInt(badge.textContent, 10))) badge.textContent = String(parseInt(badge.textContent, 10) + 1);
        if (r !== 'ok') alert(`[${ST[st].name}] ${resultMsg(r)}`);
    }

    // ───────────────────────── 레이어 창: 조사 작업 목록 (현장조사 화면) ─────────────────────────
    function tasks() {
        const m = new Map();
        targets.forEach((r, id) => {
            const t = taskOf(r);
            if (!m.has(t)) m.set(t, { name: t, ids: [], todo: 0, done: 0, fail: 0, last: '' });
            const g = m.get(t);
            g.ids.push(id);
            g[r.st]++;
            if (String(r.at) > g.last) g.last = String(r.at);
        });
        return [...m.values()].sort((a, b) => b.last.localeCompare(a.last));
    }
    function renderTaskList() {
        const box = $('svTaskList');
        if (!box) return;
        const list = tasks();
        if (!list.length) {
            box.innerHTML = '<div class="sv-task-empty">아직 조사 작업이 없습니다.</div>';
            return;
        }
        box.innerHTML = list.map((g, i) => {
            const total = g.ids.length;
            const pct = total ? Math.round((g.done + g.fail) * 100 / total) : 0;
            const on = !hiddenTasks.has(g.name);
            return `<div class="sv-task ${on ? '' : 'off'}" data-i="${i}">
                <div class="sv-task-row">
                    <label class="sv-task-chk"><input type="checkbox" ${on ? 'checked' : ''} data-act="toggle" data-i="${i}">
                        <span class="sv-task-name" title="${esc(g.name)}">${esc(g.name)}</span></label>
                    <span class="sv-task-total">${total}</span>
                    <button type="button" class="sv-task-btn" data-act="zoom" data-i="${i}" title="이 작업 위치로 이동"><i class="fa-solid fa-location-crosshairs"></i></button>
                    <button type="button" class="sv-task-btn danger" data-act="del" data-i="${i}" title="이 작업의 조사항목 모두 해제"><i class="fa-solid fa-trash-can"></i></button>
                </div>
                <div class="sv-task-sub">
                    ${Object.keys(ST).map(k => `<span><i style="background:${ST[k].color}"></i>${ST[k].name} <b>${g[k]}</b></span>`).join('')}
                </div>
                <div class="sv-task-bar"><span style="width:${pct}%"></span><em>${pct}%</em></div>
            </div>`;
        }).join('');
        box.querySelectorAll('[data-act]').forEach(el => {
            const g = list[+el.dataset.i];
            if (!g) return;
            const act = el.dataset.act;
            if (act === 'toggle') {
                el.addEventListener('change', () => {
                    if (el.checked) hiddenTasks.delete(g.name); else hiddenTasks.add(g.name);
                    try { localStorage.setItem(LS_HIDDEN_TASKS, JSON.stringify([...hiddenTasks])); } catch (e) {}
                    rebuild();
                });
            } else if (act === 'zoom') {
                el.addEventListener('click', () => {
                    const pts = g.ids.map(id => posOf(id, targets.get(id))).filter(Boolean).map(p => [p.lat, p.lng]);
                    const mp = map();
                    if (mp && pts.length) mp.fitBounds(pts, { padding: [50, 50], maxZoom: 18, animate: true });
                    if (hiddenTasks.has(g.name)) { hiddenTasks.delete(g.name); try { localStorage.setItem(LS_HIDDEN_TASKS, JSON.stringify([...hiddenTasks])); } catch (e) {} rebuild(); }
                });
            } else if (act === 'del') {
                el.addEventListener('click', async () => {
                    if (!confirm(`작업 '${g.name}'의 조사항목 ${g.ids.length}개를 모두 해제할까요?\n(지금까지 남긴 조사 이력은 그대로 남습니다)`)) return;
                    await unassign(g.ids, false);
                });
            }
        });
    }

    // 상단 메뉴 '현장조사' 화면 켜고 끄기 (관망도 화면에서는 조사항목·선택 도구를 숨기고 원래 심볼로 표시)
    function setMode(on) {
        on = !!on;
        if (!on && selecting) stopSelect();
        mode = on;
        document.body.classList.toggle('survey-mode', on);
        const title = document.querySelector('#gisLayerControlPanel .glc-title');
        if (title) title.textContent = on ? '현장조사 작업' : 'GIS 관망 레이어';
        updateLegend();
        renderTaskList();
        redraw();
    }

    // ───────────────────────── 초기화 ─────────────────────────
    function init() {
        const bSel = $('btnSurveySelect'), bShow = $('btnSurveyShow');
        if (bSel) bSel.addEventListener('click', (e) => { e.stopPropagation(); selecting ? stopSelect() : startSelect(); });
        if (bShow) bShow.addEventListener('click', (e) => { e.stopPropagation(); setShown(!shown); });
        const bar = $('surveySelectBar');
        if (bar && window.L) { L.DomEvent.disableClickPropagation(bar); L.DomEvent.disableScrollPropagation(bar); }
        const legend = $('surveyLegend');
        if (legend && window.L) { L.DomEvent.disableClickPropagation(legend); legend.addEventListener('click', () => setShown(!shown)); }
        $('svBtnRemove') && $('svBtnRemove').addEventListener('click', () => { removeMode = !removeMode; updateOverlay(); setHint(); });
        $('svBtnClear') && $('svBtnClear').addEventListener('click', () => { sel.clear(); setHint(); redraw(); });
        $('svBtnAssign') && $('svBtnAssign').addEventListener('click', assign);
        $('svBtnUnassign') && $('svBtnUnassign').addEventListener('click', async () => { if (await unassign([...sel.keys()])) { sel.clear(); setHint(); redraw(); } });
        $('svBtnClose') && $('svBtnClose').addEventListener('click', stopSelect);
        document.addEventListener('keydown', (e) => {
            if (!selecting) return;
            if (e.key === 'Escape') { if (cornerA) { cornerA = null; updateOverlay(); setHint(); } else stopSelect(); }
        });
        setShown(shown);
        rebuild();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    // 지도 도구 사용 중(현장 추가 그리기·조사항목 선택)에는 시설·블록 클릭 선택을 막음
    window.__gisToolBusy = () => selecting || !!(window.FieldAdd && window.FieldAdd.isDrawing());

    // 지도에서 조사항목 원을 눌렀을 때 (레이어를 꺼 두어도 원은 보이므로 따로 찾음)
    function hitTest(ll) {
        const mp = map();
        if (!mode || !mp || !shown || !visible.size || mp.getZoom() < 13) return null;
        const cp = mp.latLngToContainerPoint(ll);
        let best = null, bd = isTouch() ? 22 : 14;
        visible.forEach((rec, id) => {
            const p = posOf(id, rec);
            if (!p) return;
            const q = mp.latLngToContainerPoint([p.lat, p.lng]);
            const d = Math.hypot(q.x - cp.x, q.y - cp.y);
            if (d < bd) { bd = d; best = id; }
        });
        return best ? itemById(best) : null;
    }

    window.SurveyTargets = {
        hitTest,
        setMode,
        isMode: () => mode,
        isShown: () => shown,
        hiddenSet,
        draw,
        isSelecting: () => selecting,
        startSelect,
        stopSelect,
        setShown,
        get: (id) => targets.get(id) || null,
        panelHtml,
        bindPanel,
        statusName: (st) => (ST[st] || {}).name || st,
        _state: () => ({ targets, sel, raw, path: PATH })
    };
})();
