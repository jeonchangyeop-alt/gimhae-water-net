/**
 * 김해관망관리 - 4.현장조사 · 수압측정 (2026-12-12 사용자 요청)
 *
 * - 현장조사 레이어 창 '선택 대상'에서 [수압측정]을 고르면(setActive) 지도를 누를 때마다 그 자리에 측정 지점(절점)이 생기고
 *   바로 저장됨(밸브·소화전·수용가를 누르면 그 시설에 붙음). 블록명·측정지점(P1, P2 … 블록마다 다음 번호)·주소(카카오)·
 *   표고(V-World 지형값, 안 되면 open-meteo 90m)·계통(계통도에서 위 배수지/정수장)·계통표고(그 배수지 H.W.L)가 자동.
 * - 옮기기(현장에 소화전이 없거나 고장일 때): 수압측정을 고른 상태에서 지점을 끌기 / 정보창 [위치 옮기기](지도에서 새 자리 누르기) /
 *   [내 위치로](GPS). 옮기면 블록·주소·표고·계통을 다시 채우고 옮긴 기록(moves)을 남김.
 * - [측정 자료 올리기](정보창 또는 목록 줄의 ⬆): 수압계 엑셀·CSV 를 7.수압분석 프로그램의 읽기·기종 판별·1분 정리(결측 보정)로
 *   그대로 처리해 바로 저장 → 기간·평균·최고·최저·결측 보정 수와 시간별 그래프. 7.수압분석에 자동으로 연동(pressure/js/surveyLink.js sync).
 * - 저장: {BASE}/survey/pressure/{PZ-…} = 지점 정보 + 요약(stats·spark), {BASE}/survey/pressure_data/{PZ-…} = 원자료(시각·수압)
 * - 7.수압분석 STEP 01 [현장조사 수압자료] 또는 여기 [7.수압분석에서 보기]로 그 자료를 데이터셋으로 불러옴
 *   (이름 '블록_P1', 표고 = 수압계 설치 표고, 주소 = 결과표 위치, 계통표고 = 기준 정수장 표고).
 */
(function () {
    'use strict';
    const IS_DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const LS = 'survey_pressure_v1' + (IS_DEV ? '_dev' : '');
    const LS_SHOW = 'survey_pressure_show_v1';
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s === undefined || s === null ? '' : s)
        .replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const mm = () => window.mapManager;
    const BASE = () => (window.FacilityEditor ? window.FacilityEditor.base() : (IS_DEV ? 'waterManager/facilityEdits_dev' : 'waterManager/facilityEdits'));
    const isTouch = () => (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);
    const svMode = () => document.body.classList.contains('survey-mode');
    const ST = { plan: { n: '측정 예정', c: '#64748B' }, run: { n: '측정 중', c: '#D97706' }, done: { n: '측정 완료', c: '#2563EB' } };

    let raw = {};
    try { raw = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { raw = {}; }
    let shown = localStorage.getItem(LS_SHOW) !== 'false';
    const LS_ACT = 'survey_pressure_target_v1';
    let active = localStorage.getItem(LS_ACT) === '1';   // 선택 대상 = 수압측정 (지도를 누르면 지점 생성)
    let moveId = null;                // [위치 옮기기]: 다음에 누른 자리로 옮길 지점
    let selId = null;
    const creating = new Map();       // 만드는 중(주소·표고 채우는 중)인 새 지점 id → rec
    let dragPos = null;               // 끄는 중 {id, lat, lng}
    let suppressClick = false;
    const psel = new Set();           // 조사항목 지정 전에 고른 측정 지점 (새로 만든 지점은 자동으로 들어감)
    const taskOfP = (r) => String((r && r.task) || '').trim();
    const ST_ = () => window.SurveyTargets;
    const hiddenTask = (r) => { const t = taskOfP(r); return !!(t && ST_() && ST_().isTaskHidden && ST_().isTaskHidden('pz:' + t)); };
    function changed() { document.dispatchEvent(new CustomEvent('pz-change')); }
    const dataCache = new Map();      // id → {t0, t:[초], v:[], gname}
    const procCache = new Map();      // id → 1분 정리 결과 요약 (그래프용)

    function getDb() {
        if (window.__facilityEditDb) return window.__facilityEditDb;
        try { if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) return firebase.database(); } catch (e) {}
        return null;
    }
    let listening = false;
    function listen() {
        if (listening) return;
        const db = getDb();
        if (!db) return;
        listening = true;
        db.ref(BASE() + '/survey/pressure').on('value', (snap) => {
            raw = snap.val() || {};
            try { localStorage.setItem(LS, JSON.stringify(raw)); } catch (e) {}
            renderBox(); redraw(); refreshPanel(true); syncPa(); changed();
        }, () => { listening = false; });
    }
    let tries = 0;
    const timer = setInterval(() => { listen(); if (listening || ++tries > 30) clearInterval(timer); }, 1000);
    function withTimeout(p, ms) { return Promise.race([p.then(() => 'ok'), new Promise(r => setTimeout(() => r('timeout'), ms))]); }
    async function write(updates) {
        const db = getDb();
        if (!db) return 'local';
        try { return await withTimeout(db.ref().update(updates), 8000); } catch (e) { console.warn('[PressureSurvey] 저장 실패', e); return 'error'; }
    }
    const newKey = () => { const db = getDb(); try { if (db) return db.ref(BASE() + '/recent').push().key; } catch (e) {} return 'L' + Date.now().toString(36); };

    // ───────── 목록 ─────────
    const pnoNum = (p) => parseInt(String(p || '').replace(/[^0-9]/g, ''), 10) || 0;
    function list() {
        return Object.keys(raw).filter(id => raw[id] && !raw[id].deleted).map(id => ({ id, ...raw[id] }))
            .sort((a, b) => String(a.blk || '').localeCompare(String(b.blk || ''), 'ko') || pnoNum(a.pno) - pnoNum(b.pno));
    }
    // 측정지점 번호 = 같은 작업(아직 작업 없음 = 지정 전 지점끼리) · 같은 블록 안에서 다음 번호
    function nextPno(blk, exceptId, task) {
        let mx = 0;
        const t = String(task || '');
        list().concat([...creating.values()]).forEach(r => { if (r.id !== exceptId && (r.blk || '') === (blk || '') && taskOfP(r) === t) mx = Math.max(mx, pnoNum(r.pno)); });
        return 'P' + (mx + 1);
    }
    const recOf = (id) => (creating.has(id) && !raw[id] ? creating.get(id) : (raw[id] ? { id, ...raw[id] } : null));

    // ───────── 자동 채우기 ─────────
    const normBlk = (n) => String(n || '').replace(/\s+/g, '').replace(/블록$/, '').replace(/^([가-힣]{2,})동(\d)/, '$1$2');
    const shortAddr = (s) => String(s || '').replace(/^경상남도\s*김해시\s*/, '').replace(/^경남\s*김해시\s*/, '');
    function sysOf(blk, rawName) {
        const BS = window.BlockSheet;
        if (!BS || !BS.supplySystem) return { sys: '', hwl: '' };
        const cands = [blk, rawName, String(blk || '').replace(/(\d)$/, '$1')];
        if (window.BlockInfo && window.BlockInfo.yieldNameFor) {
            try { const b = (mm().gisData.blocks || []).find(x => x.name === rawName); const yn = b && window.BlockInfo.yieldNameFor(b, null); if (yn) cands.unshift(yn.name); } catch (e) {}
        }
        let sys = '';
        for (const c of cands) { if (c && (sys = BS.supplySystem(c))) break; }
        let hwl = '';
        const nm = sys.replace(/\s*(계통|직결)$/, '').replace(/\s+/g, '');
        if (nm) {
            const rs = (mm().gisData.reservoirs || []);
            const n0 = (s) => String(s || '').replace(/\s+/g, '');
            const hit = rs.find(r => n0(r.name) === nm || n0((r.info || {}).srv) === nm) || rs.find(r => n0(r.name).includes(nm) || nm.includes(n0(r.name)));
            if (hit && hit.info && hit.info.hwl) hwl = hit.info.hwl;
        }
        return { sys, hwl };
    }
    async function elevAt(lat, lng, ref) {
        const m = mm();
        // V-World 지형값 (2026-12-17): 소화전은 미리 계산한 자료, 그 밖은 그 자리 값. 처음 한 번은 지형을 받느라 약 5초
        if (m.elevAt) {
            try {
                if (ref && ref.id) { const tbl = await m.ensureHydrantElev(); if (tbl && tbl[ref.id] !== undefined) return { v: tbl[ref.id], src: 'V-World 지형(소화전)' }; }
                const v = await Promise.race([m.elevAt(lat, lng), new Promise(r => setTimeout(r, 15000))]);
                if (v !== undefined) return { v, src: 'V-World 지형' };
            } catch (e) {}
        }
        try {
            const r = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lat.toFixed(6)}&longitude=${lng.toFixed(6)}`);
            const j = await r.json();
            const v = j && j.elevation && j.elevation[0];
            if (isFinite(v)) return { v: Math.round(v * 10) / 10, src: '수치표고모델 90m' };
        } catch (e) {}
        return { v: '', src: '' };
    }
    async function autoFill(rec, only) {
        const m = mm();
        const b0 = m.findContainingBlock ? m.findContainingBlock(rec.lat, rec.lng) : null;   // 블록 이름(문자)
        const bn = b0 && typeof b0 === 'object' ? b0.name : b0;
        if (!only || only === 'blk') {
            rec.blk = bn ? normBlk(bn) : (rec.blk || '');
            if (!rec.pno) rec.pno = nextPno(rec.blk, rec.id, rec.task);
            const s = sysOf(rec.blk, bn);
            if (s.sys) rec.sys = s.sys;
            if (s.hwl !== '') rec.sysElev = s.hwl;
        }
        const jobs = [];
        if (!only || only === 'addr') jobs.push(m.resolveAddressAt(rec.lat, rec.lng).then(a => { if (a) rec.addr = shortAddr(a.parcel || a.road || a.nearRoad || ''); }).catch(() => {}));
        if (!only || only === 'elev') jobs.push(elevAt(rec.lat, rec.lng, rec.ref).then(e => { if (e.v !== '') { rec.elev = e.v; rec.elevSrc = e.src; } }));
        await Promise.all(jobs);
        return rec;
    }

    // ───────── 수압분석 프로그램(iframe)으로 자료 읽기 ─────────
    function pressureWin() {
        const fr = window.ensurePressureFrame ? window.ensurePressureFrame() : $('paFrame');
        return new Promise((res, rej) => {
            if (!fr) { rej(new Error('수압분석 화면을 찾지 못했습니다')); return; }
            let n = 0;
            const tick = () => {
                let w = null;
                try { w = fr.contentWindow; } catch (e) {}
                if (w && typeof w.readSheetRows === 'function' && typeof w.calculateDatasetTimeline === 'function' && w.__surveyLink) res(w);
                else if (++n > 200) rej(new Error('수압분석 프로그램을 불러오지 못했습니다'));
                else setTimeout(tick, 100);
            };
            tick();
        });
    }
    // 수압계 파일 → 원자료 {t0, t, v} (7.수압분석과 같은 읽기·기종 판별·값 해석)
    async function parseFile(file) {
        const w = await pressureWin();
        const u8 = new Uint8Array(await file.arrayBuffer());
        const rows = w.readSheetRows(u8, file.name);
        if (!rows || !rows.length) throw new Error('시트에 데이터가 없습니다.');
        const det = w.detectGaugeFormat(rows);
        const ds = { rawRows: rows, columnPressureIdx: det.colPressure, columnDateIdx: det.colDate, gaugeType: det.type, gaugeTypeName: det.typeName };
        const proc = w.calculateDatasetTimeline(ds, 1, true);   // 열이 맞지 않으면 여기서 기종을 다시 맞춤
        const pts = [];
        rows.forEach(row => {
            if (!row) return;
            const rp = row[ds.columnPressureIdx], rd = row[ds.columnDateIdx];
            if (rp === null || rp === undefined || rd === null || rd === undefined) return;
            const p = typeof rp === 'number' ? rp : (typeof rp === 'string' ? parseFloat(rp.replace(/[^0-9.-]/g, '')) : NaN);
            if (isNaN(p)) return;
            const d = w.parseDateTime(rd);
            if (!d || isNaN(d.getTime())) return;
            pts.push([d.getTime(), p]);
        });
        if (!pts.length || !proc || !proc.length) throw new Error('수압·일시 값을 찾지 못했습니다. (기종 자동 판별 실패)');
        pts.sort((a, b) => a[0] - b[0]);
        const t0 = Math.floor(pts[0][0] / 1000) * 1000;
        const data = { t0, t: pts.map(p => Math.round((p[0] - t0) / 1000)), v: pts.map(p => Math.round(p[1] * 1000) / 1000), gname: ds.gaugeTypeName || det.typeName || '', file: file.name };
        return { data, sum: summarize(proc) };
    }
    // 1분 정리 결과 → 요약 + 시간별 그래프 자료
    function summarize(proc) {
        let mn = Infinity, mx = -Infinity, s = 0, n = 0, filled = 0, minAt = 0, maxAt = 0;
        const H = 3600000, hb = new Map();
        proc.forEach(it => {
            const p = Number(it.pressure);
            if (!isFinite(p)) return;
            n++; s += p;
            if (it.isFilled) filled++;
            if (p < mn) { mn = p; minAt = it.timestamp; }
            if (p > mx) { mx = p; maxAt = it.timestamp; }
            const k = Math.floor(it.timestamp / H);
            const b = hb.get(k) || [0, 0, Infinity, -Infinity];
            b[0] += p; b[1]++; b[2] = Math.min(b[2], p); b[3] = Math.max(b[3], p);
            hb.set(k, b);
        });
        if (!n) return null;
        const ks = [...hb.keys()].sort((a, b) => a - b);
        const k0 = ks[0], len = Math.min(ks[ks.length - 1] - k0 + 1, 24 * 31);
        const a = new Array(len).fill(null), lo = new Array(len).fill(null), hi = new Array(len).fill(null);
        ks.forEach(k => { const i = k - k0; if (i >= len) return; const b = hb.get(k); a[i] = Math.round(b[0] / b[1] * 100) / 100; lo[i] = Math.round(b[2] * 100) / 100; hi[i] = Math.round(b[3] * 100) / 100; });
        const r2 = (x) => Math.round(x * 100) / 100;
        return { t0: proc[0].timestamp, t1: proc[proc.length - 1].timestamp, n, filled, avg: r2(s / n), min: r2(mn), max: r2(mx), minAt, maxAt, spark: { k0, a, lo, hi } };
    }
    async function loadData(id) {
        if (dataCache.has(id)) return dataCache.get(id);
        const db = getDb();
        if (!db) return null;
        try {
            const snap = await db.ref(BASE() + '/survey/pressure_data/' + id).once('value');
            const d = snap.val();
            if (d) dataCache.set(id, d);
            return d || null;
        } catch (e) { return null; }
    }

    // ───────── 그래프 (캔버스, 시간별 최저~최고 띠 + 평균선) ─────────
    function drawChart(cv, sum, small) {
        if (!cv || !sum || !sum.spark) return;
        const dpr = window.devicePixelRatio || 1;
        const W = cv.clientWidth || (small ? 120 : 320), Hh = cv.clientHeight || (small ? 26 : 150);
        cv.width = Math.round(W * dpr); cv.height = Math.round(Hh * dpr);
        const c = cv.getContext('2d');
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, W, Hh);
        const sp = sum.spark, n = sp.a.length;
        const L = small ? 1 : 30, R = small ? 1 : 6, T = small ? 2 : 8, B = small ? 2 : 18;
        let lo = Infinity, hi = -Infinity;
        sp.lo.forEach(v => { if (v !== null) lo = Math.min(lo, v); });
        sp.hi.forEach(v => { if (v !== null) hi = Math.max(hi, v); });
        if (!isFinite(lo)) return;
        if (hi - lo < 0.5) { const m0 = (hi + lo) / 2; lo = m0 - 0.25; hi = m0 + 0.25; }
        const pad = (hi - lo) * 0.08; lo = Math.max(0, lo - pad); hi += pad;
        const X = (i) => L + (n <= 1 ? 0 : i / (n - 1)) * (W - L - R);
        const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (Hh - T - B);
        const dark = document.body.classList.contains('dark-mode');
        if (!small) {
            c.font = '10px sans-serif'; c.fillStyle = dark ? '#94A3B8' : '#64748B'; c.strokeStyle = dark ? 'rgba(148,163,184,.18)' : 'rgba(100,116,139,.15)'; c.lineWidth = 1;
            const step = (hi - lo) > 4 ? 1 : (hi - lo) > 2 ? 0.5 : 0.25;
            for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) { const y = Y(v); c.beginPath(); c.moveTo(L, y); c.lineTo(W - R, y); c.stroke(); c.textAlign = 'right'; c.fillText(v.toFixed(step < 1 ? 2 : 0).replace(/\.?0+$/, '') || '0', L - 4, y + 3); }
            c.textAlign = 'center';
            let lastDay = '';
            for (let i = 0; i < n; i++) {
                const d = new Date((sp.k0 + i) * 3600000);
                if (d.getHours() !== 0 && i !== 0) continue;
                const s = `${d.getMonth() + 1}/${d.getDate()}`;
                if (s === lastDay) continue;
                lastDay = s;
                const x = X(i); c.beginPath(); c.moveTo(x, T); c.lineTo(x, Hh - B); c.stroke(); c.fillText(s, Math.min(Math.max(x, L + 12), W - R - 12), Hh - 5);
            }
        }
        // 띠
        c.fillStyle = 'rgba(37,99,235,0.18)';
        let open = false;
        const seg = [];
        for (let i = 0; i <= n; i++) {
            if (i < n && sp.lo[i] !== null) { seg.push(i); continue; }
            if (seg.length) {
                c.beginPath();
                seg.forEach((j, q) => { const x = X(j), y = Y(sp.hi[j]); q ? c.lineTo(x, y) : c.moveTo(x, y); });
                for (let q = seg.length - 1; q >= 0; q--) c.lineTo(X(seg[q]), Y(sp.lo[seg[q]]));
                c.closePath(); c.fill();
                seg.length = 0;
            }
        }
        // 평균선
        c.strokeStyle = '#2563EB'; c.lineWidth = small ? 1.2 : 1.6; c.beginPath(); open = false;
        for (let i = 0; i < n; i++) { const v = sp.a[i]; if (v === null) { open = false; continue; } const x = X(i), y = Y(v); if (open) c.lineTo(x, y); else { c.moveTo(x, y); open = true; } }
        c.stroke();
        if (!small) {
            // 최고·최저 표시
            const mark = (t, v, col) => { const i = Math.floor(t / 3600000) - sp.k0; if (i < 0 || i >= n) return; c.fillStyle = col; c.beginPath(); c.arc(X(i), Y(v), 3.2, 0, Math.PI * 2); c.fill(); };
            mark(sum.maxAt, sum.max, '#DC2626'); mark(sum.minAt, sum.min, '#0891B2');
        }
    }
    const fmtD = (t) => { const d = new Date(t); return isNaN(d) ? '' : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

    // ───────── 지도 그리기 (SurveyTargets.draw 에서 부름) ─────────
    function redraw() { const m = mm(); if (m && m.gisCanvasLayer) m.gisCanvasLayer.redraw(); }
    function draw(ctx, o) {
        if (!shown || o.zoom < 12) return;
        const pts = list().filter(p => !hiddenTask(p)).concat([...creating.values()].filter(c => !raw[c.id]));
        if (!pts.length) return;
        if (dragPos) pts.forEach((p, i) => { if (p.id === dragPos.id) pts[i] = { ...p, lat: dragPos.lat, lng: dragPos.lng }; });
        const zs = o.zoom >= 18 ? 1.3 : o.zoom >= 16 ? 1.12 : 1;
        const r = 7 * zs, txt = [];
        ctx.save();
        ctx.font = `bold ${Math.round(11 * zs)}px sans-serif`;
        ctx.textBaseline = 'middle';
        pts.forEach(p => {
            if (!(p.lat >= o.minLat && p.lat <= o.maxLat && p.lng >= o.minLng && p.lng <= o.maxLng)) return;
            const n = window.gisProjectLatLngToNorm(p.lat, p.lng);
            const x = n[0] * o.scale - o.originX, y = n[1] * o.scale - o.originY;
            const has = !!(p.stats && p.stats.n);
            if (dragPos && p.id === dragPos.id) { ctx.beginPath(); ctx.arc(x, y, r + 9, 0, Math.PI * 2); ctx.setLineDash([4, 3]); ctx.lineWidth = 2; ctx.strokeStyle = '#DC2626'; ctx.stroke(); ctx.setLineDash([]); }
            if (psel.has(p.id)) { ctx.beginPath(); ctx.arc(x, y, r + 7, 0, Math.PI * 2); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(37,99,235,.95)'; ctx.fillStyle = 'rgba(37,99,235,.14)'; ctx.fill(); ctx.stroke(); }
            if (p.id === selId) { ctx.beginPath(); ctx.arc(x, y, r + 5, 0, Math.PI * 2); ctx.fillStyle = 'rgba(250,204,21,.55)'; ctx.fill(); }
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fillStyle = has ? '#2563EB' : '#FFFFFF'; ctx.fill();
            ctx.lineWidth = 2.4; ctx.strokeStyle = has ? '#FFFFFF' : '#2563EB'; ctx.stroke();
            // 게이지 바늘
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + r * 0.55, y - r * 0.5); ctx.lineWidth = 1.8; ctx.strokeStyle = has ? '#FFFFFF' : '#2563EB'; ctx.stroke();
            if (o.zoom >= 14) {
                const t = o.zoom >= 16 ? `${p.blk || ''} ${p.pno || ''}`.trim() : (p.pno || '');
                txt.push([t, x + r + 4, y, has && o.zoom >= 16 ? `평균 ${p.stats.avg}` : '']);
            }
        });
        ctx.restore();
        if (!txt.length) return;
        // 글자는 관망도 라벨(관로·블록명·시설)보다 위에 (2026-12-16)
        const g = o.labelCtx ? o.labelCtx() : ctx;
        g.save();
        g.textBaseline = 'middle';
        g.textAlign = 'left';
        g.lineJoin = 'round';
        g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.95)';
        txt.forEach(([t, x, y, s]) => {
            g.font = `bold ${Math.round(11 * zs)}px sans-serif`;
            g.strokeText(t, x, y); g.fillStyle = '#1E3A8A'; g.fillText(t, x, y);
            if (s) { g.font = `${Math.round(10 * zs)}px sans-serif`; g.strokeText(s, x, y + 12 * zs); g.fillStyle = '#2563EB'; g.fillText(s, x, y + 12 * zs); }
        });
        g.restore();
    }
    function hit(ll) {
        const m = mm();
        if (!m || !m.map || !shown) return null;
        const cp = m.map.latLngToContainerPoint(ll);
        let best = null, bd = isTouch() ? 22 : 13;
        const pts = list().filter(p => !hiddenTask(p)).concat([...creating.values()].filter(c => !raw[c.id]));
        pts.forEach(p => { const q = m.map.latLngToContainerPoint([p.lat, p.lng]); const d = Math.hypot(q.x - cp.x, q.y - cp.y); if (d < bd) { bd = d; best = p.id; } });
        return best;
    }
    // map.js 지도 클릭 처리 맨 앞에서 부름 → true 면 다른 선택을 하지 않음
    function onMapClick(e) {
        if (!svMode()) return false;
        if (suppressClick) { suppressClick = false; return true; }   // 끌어 옮긴 뒤 따라오는 클릭
        if (moveId) { const id = moveId; stopPlace(); moveTo(id, e.latlng, '지도에서 새 위치'); return true; }
        if (!active && window.__gisToolBusy && window.__gisToolBusy()) return false;
        const id = hit(e.latlng);
        if (id) {
            // 수압측정을 고른 상태: 누를 때마다 조사항목 지정용 선택에 넣고/빼고, 정보창도 엶
            if (active && raw[id]) { if (psel.has(id)) psel.delete(id); else psel.add(id); changed(); }
            openPanel(id);
            return true;
        }
        if (active) { if (window.__gisToolBusy && window.__gisToolBusy()) return false; createAt(e.latlng); return true; }
        return false;
    }
    function say(t, ms) { if (window.QgEdit && window.QgEdit.say) window.QgEdit.say(t, ms || 4000); }

    // ───────── 선택 대상 = 수압측정 ─────────
    function setActive(on) {
        on = !!on;
        if (on === active) { applyActiveLook(); return; }
        active = on;
        try { localStorage.setItem(LS_ACT, on ? '1' : '0'); } catch (e) {}
        if (on && !shown) { shown = true; try { localStorage.setItem(LS_SHOW, 'true'); } catch (e) {} }
        if (!on) stopPlace();
        applyActiveLook();
        renderBox(); redraw();
        document.dispatchEvent(new CustomEvent('pz-active-change', { detail: { on } }));
        if (on && svMode()) say('수압측정: 지도를 누르면 측정 지점이 생기고 선택됩니다 → [조사항목 지정]으로 작업 이름을 정하세요 · 지점을 끌면 옮겨짐', 6000);
    }
    function applyActiveLook() { document.body.classList.toggle('pz-placing', !!((active || moveId) && svMode())); }

    // 누른 자리에 점 시설(소화전·밸브·수용가)이 있으면 그 시설에 붙임
    function snapAt(ll) {
        const m = mm();
        let lat = ll.lat, lng = ll.lng, ref = null;
        try {
            const h = m.pickFacilityAt(ll);
            if (h && h.sel && h.sel.kind === 'point' && h.item) {
                lat = h.item.lat; lng = h.item.lng;
                const at = window.FacilityEditor && window.FacilityEditor.attrsOf ? window.FacilityEditor.attrsOf(h.item) : {};
                ref = { id: h.item.id, code: at.ftr ? String(Math.round(at.ftr)) : h.item.id, layer: h.item.cat || (h.facility && h.facility.category) || '' };
            }
        } catch (e) {}
        return { lat, lng, ref };
    }
    const lastBy = () => { try { return localStorage.getItem('last_surveyor_name') || ''; } catch (e) { return ''; } };
    const isAutoMemo = (s) => !s || /에 설치$/.test(String(s));

    // ───────── 지점 만들기: 누르는 즉시 점이 보이고, 주소·표고를 채운 뒤 바로 저장 ─────────
    async function createAt(ll) {
        const s = snapAt(ll);
        const id = 'PZ-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase();
        const rec = { id, lat: s.lat, lng: s.lng, ref: s.ref, st: 'plan', date: new Date().toISOString().slice(0, 10), by: lastBy(), task: '', _draft: true };
        if (s.ref) rec.memo = `${s.ref.layer || '시설'} ${s.ref.code} 에 설치`;
        creating.set(id, rec);
        await autoFill(rec, 'blk');
        selId = id;
        openPanel(id);
        redraw();
        await Promise.all([autoFill(rec, 'addr'), autoFill(rec, 'elev')]);
        creating.delete(id);
        if (raw[id]) { redraw(); return; }   // 그새 [저장]을 눌렀으면 그대로 둠
        const out = { ...rec }; delete out.id; delete out._draft;
        const now = new Date().toISOString();
        out.at = now; out.createdAt = now; out.createdBy = rec.by || '';
        // 채우는 동안 사람이 정보창에 적은 값은 살림
        if (selId === id && panelOwned()) { const v = formVals(true); Object.keys(v).forEach(k => { out[k] = v[k]; }); }
        psel.add(id);   // 새 지점은 바로 선택 → [조사항목 지정]으로 작업에 넣음
        await persist(id, out, '[수압측정] 지점 등록');
        if (selId === id && panelOwned()) render();
    }

    // ───────── 옮기기 ─────────
    function startPlace(id) {   // [위치 옮기기]: 다음에 지도를 누른 자리로
        if (!svMode() || !raw[id || selId]) return;
        moveId = id || selId;
        applyActiveLook();
        const b = $('pzMove'); if (b) b.classList.add('on');
        say('옮길 위치를 지도에서 누르세요 (소화전·밸브를 누르면 그 시설에 붙음) · Esc 취소', 6000);
    }
    function stopPlace() {
        moveId = null;
        applyActiveLook();
        const b = $('pzMove'); if (b) b.classList.remove('on');
    }
    async function moveTo(id, ll, how) {
        const r0 = raw[id];
        if (!r0) return;
        const m = mm();
        const s = snapAt(ll);
        const d = m && m.map ? m.map.distance([r0.lat, r0.lng], [s.lat, s.lng]) : 0;
        if (d < 0.3 && JSON.stringify(s.ref || null) === JSON.stringify(r0.ref || null)) return;
        const rec = { ...r0, id, lat: s.lat, lng: s.lng, ref: s.ref || null };
        if (isAutoMemo(r0.memo)) rec.memo = s.ref ? `${s.ref.layer || '시설'} ${s.ref.code} 에 설치` : '';
        raw[id] = { ...r0, lat: s.lat, lng: s.lng };   // 바로 보이게
        redraw();
        const blk0 = r0.blk;
        await autoFill(rec, 'blk');
        if ((rec.blk || '') !== (blk0 || '')) rec.pno = nextPno(rec.blk, id, taskOfP(r0));
        await Promise.all([autoFill(rec, 'addr'), autoFill(rec, 'elev')]);
        const by = (selId === id && panelOwned() && formVals(true).by) || lastBy();
        const now = new Date().toISOString();
        rec.moves = (r0.moves || []).slice(-9).concat([{ at: now, by, from: [r0.lat, r0.lng], d: Math.round(d * 10) / 10, how: how || '' }]);
        rec.at = now; rec.by = by;
        delete rec.id;
        await persist(id, rec, `[수압측정] 위치 옮김 ${Math.round(d)}m${(rec.blk || '') !== (blk0 || '') ? ` (${blk0 || '-'} → ${rec.blk || '-'})` : ''}`);
        if (selId === id && panelOwned()) render();
        say(`${rec.blk || ''} ${rec.pno || ''} 위치를 ${Math.round(d)}m 옮겼습니다 · 주소 ${rec.addr || '-'} · 표고 ${rec.elev === '' || rec.elev === undefined ? '-' : rec.elev + 'm'}`, 5000);
    }
    function moveToGps(id) {
        if (!navigator.geolocation) { alert('이 기기에서는 위치(GPS)를 쓸 수 없습니다.'); return; }
        const b = $('pzGps'); if (b) { b.disabled = true; b.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 위치 찾는 중'; }
        navigator.geolocation.getCurrentPosition((pos) => {
            const ll = L.latLng(pos.coords.latitude, pos.coords.longitude);
            if (!confirm(`지금 내 위치(오차 약 ${Math.round(pos.coords.accuracy)}m)로 옮길까요?`)) { render(); return; }
            moveTo(id, ll, `내 위치(GPS ±${Math.round(pos.coords.accuracy)}m)`);
            const m = mm(); if (m && m.map) m.map.setView(ll, Math.max(m.map.getZoom(), 18));
        }, (err) => { alert('위치를 찾지 못했습니다: ' + err.message); render(); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
    }
    // 수압측정을 고른 상태에서 지점을 끌어 옮김 (마우스·손가락, 두 번째 손가락이 닿으면 취소)
    let dragS = null;
    function onDown(e) {
        if (dragS) { cancelDrag(); return; }
        if (!svMode() || !active || !shown || e.shiftKey || e.ctrlKey || (e.pointerType === 'mouse' && e.button !== 0)) return;
        const mp = mm() && mm().map;
        if (!mp) return;
        const id = hit(mp.mouseEventToLatLng(e));
        if (!id || !raw[id]) return;
        dragS = { id, x: e.clientX, y: e.clientY, moved: false, was: mp.dragging && mp.dragging.enabled(), pid: e.pointerId };
        if (mp.dragging) mp.dragging.disable();
        window.addEventListener('pointermove', onMoveP, true);
        window.addEventListener('pointerup', onUp, true);
        window.addEventListener('pointercancel', cancelDrag, true);
    }
    function onMoveP(e) {
        if (!dragS || e.pointerId !== dragS.pid) return;
        if (!dragS.moved && Math.hypot(e.clientX - dragS.x, e.clientY - dragS.y) < 6) return;
        dragS.moved = true;
        e.preventDefault();
        const ll = mm().map.mouseEventToLatLng(e);
        dragPos = { id: dragS.id, lat: ll.lat, lng: ll.lng };
        redraw();
    }
    function endDrag() {
        window.removeEventListener('pointermove', onMoveP, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('pointercancel', cancelDrag, true);
        const mp = mm() && mm().map;
        if (dragS && dragS.was && mp && mp.dragging) mp.dragging.enable();
    }
    function onUp(e) {
        if (!dragS || e.pointerId !== dragS.pid) return;
        const s = dragS, p = dragPos;
        endDrag();
        dragS = null; dragPos = null;
        if (s.moved && p) {
            suppressClick = true; setTimeout(() => { suppressClick = false; }, 450);
            moveTo(s.id, L.latLng(p.lat, p.lng), '끌어 옮김');
        }
    }
    function cancelDrag() { endDrag(); dragS = null; dragPos = null; redraw(); }
    (function hookDrag() {
        const m = mm();
        if (!m || !m.map) { setTimeout(hookDrag, 600); return; }
        m.map.getContainer().addEventListener('pointerdown', onDown, true);
        applyActiveLook();
    })();

    // 지점 정보 저장 (메타·기록)
    async function persist(id, rec, summary, extra) {
        const updates = Object.assign({}, extra || {});
        const clean = JSON.parse(JSON.stringify(rec, (k, x) => (x === undefined ? null : x)));
        delete clean.id; delete clean._draft;
        updates[BASE() + '/survey/pressure/' + id] = clean;
        updates[BASE() + '/recent/' + newKey()] = { fid: id, at: rec.at || new Date().toISOString(), by: rec.by || '', layer: '수압측정', code: `${rec.blk || ''} ${rec.pno || ''}`.trim(), summary };
        const res = await write(updates);
        if (res === 'error') { alert('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'); return res; }
        raw[id] = clean;
        try { localStorage.setItem(LS, JSON.stringify(raw)); } catch (e) {}
        renderBox(); redraw();
        syncPa(); changed();
        return res;
    }

    // ───────── 조사 작업 (수압측정) ─────────
    // 작업 = 민원·블록 등 측정 건 하나(예 '삼방동 수압저하 수압측정'). 지점은 작업마다 따로 관리하고,
    // 다른 작업에 든 지점을 새 작업에 넣으면 옮기지 않고 같은 자리의 새 측정 기록을 만듦(지난 측정 자료는 그대로).
    function taskGroups() {
        const m = new Map();
        list().forEach(r => {
            const t = taskOfP(r);
            if (!t) return;
            if (!m.has(t)) m.set(t, { name: t, ids: [], plan: 0, run: 0, done: 0, last: '', first: '' });
            const g = m.get(t);
            g.ids.push(r.id);
            g[ST[r.st] ? r.st : 'plan']++;
            const at = String(r.taskAt || r.at || '');
            if (at > g.last) g.last = at;
            if (at && (!g.first || at < g.first)) g.first = at;
        });
        return [...m.values()];
    }
    function defaultTaskName(ids) {
        const cnt = new Map();
        ids.forEach(id => { const b = (raw[id] || {}).blk; if (b) cnt.set(b, (cnt.get(b) || 0) + 1); });
        const top = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0];
        const d = new Date();
        return `${top && top[1] / ids.length >= 0.6 ? top[0] + '블록 ' : ''}수압측정 ${d.getMonth() + 1}/${d.getDate()}`;
    }
    async function assignTask(ids, task, by) {
        task = String(task || '').trim();
        if (!task || !ids.length) return { n: 0, copied: 0, res: 'ok' };
        const now = new Date().toISOString();
        const u = {}, out = {};
        let n = 0, copied = 0;
        const used = new Map();   // 블록 → 이 작업에서 쓴 번호
        list().forEach(r => { if (taskOfP(r) === task) { const k = r.blk || ''; if (!used.has(k)) used.set(k, new Set()); used.get(k).add(String(r.pno || '').toUpperCase()); } });
        const take = (blk, pno) => {
            const k = blk || '';
            if (!used.has(k)) used.set(k, new Set());
            const set = used.get(k);
            let p = String(pno || '').toUpperCase();
            if (!p || set.has(p)) { let i = 1; while (set.has('P' + i)) i++; p = 'P' + i; }
            set.add(p);
            return p;
        };
        ids.map(id => raw[id] ? { id, ...raw[id] } : null).filter(Boolean)
            .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || pnoNum(a.pno) - pnoNum(b.pno))
            .forEach(r => {
                const t0 = taskOfP(r);
                if (t0 === task) return;
                let id = r.id, rec;
                if (!t0) {   // 작업 없는 지점 → 그 작업으로
                    rec = { ...raw[id], task, taskAt: now, at: now, by, pno: take(r.blk, r.pno) };
                } else {     // 다른 작업 지점 → 같은 자리 새 측정 기록
                    id = 'PZ-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
                    rec = { lat: r.lat, lng: r.lng, ref: r.ref || null, blk: r.blk || '', pno: take(r.blk, r.pno), addr: r.addr || '', elev: r.elev === undefined ? '' : r.elev, elevSrc: r.elevSrc || '', sys: r.sys || '', sysElev: r.sysElev === undefined ? '' : r.sysElev, gauge: '', memo: isAutoMemo(r.memo) ? (r.memo || '') : '', st: 'plan', date: now.slice(0, 10), task, taskAt: now, from: r.id, at: now, by, createdAt: now, createdBy: by };
                    copied++;
                }
                const clean = JSON.parse(JSON.stringify(rec, (k, x) => (x === undefined ? null : x)));
                delete clean.id; delete clean._draft;
                u[BASE() + '/survey/pressure/' + id] = clean;
                out[id] = clean;
                n++;
            });
        if (!n) return { n: 0, copied: 0, res: 'ok' };
        u[BASE() + '/recent/' + newKey()] = { fid: 'pz-task', at: now, by, layer: '수압측정', code: task, summary: `[수압측정] 조사항목 지정 '${task}' ${n}개${copied ? ` (다른 작업 지점은 새 측정 ${copied}개)` : ''}` };
        const res = await write(u);
        if (res === 'error') return { n: 0, copied: 0, res };
        Object.assign(raw, out);
        try { localStorage.setItem(LS, JSON.stringify(raw)); } catch (e) {}
        ids.forEach(id => psel.delete(id));
        renderBox(); redraw(); refreshPanel(true); syncPa(); changed();
        return { n, copied, res };
    }
    // 작업 해제: 지점·측정 자료는 그대로 두고 작업 이름만 뺌(작업 미지정 목록으로)
    async function unassignTask(task) {
        const ids = list().filter(r => taskOfP(r) === task).map(r => r.id);
        if (!ids.length) return 0;
        const now = new Date().toISOString(), by = lastBy();
        const u = {};
        ids.forEach(id => { u[BASE() + '/survey/pressure/' + id + '/task'] = ''; });
        u[BASE() + '/recent/' + newKey()] = { fid: 'pz-task', at: now, by, layer: '수압측정', code: task, summary: `[수압측정] 작업 해제 '${task}' ${ids.length}개` };
        const res = await write(u);
        if (res === 'error') { alert('저장하지 못했습니다.'); return 0; }
        ids.forEach(id => { if (raw[id]) raw[id].task = ''; });
        try { localStorage.setItem(LS, JSON.stringify(raw)); } catch (e) {}
        renderBox(); redraw(); refreshPanel(true); changed();
        return ids.length;
    }
    // 측정 지점 줄 (작업 카드·작업 미지정 목록 공통)
    function itemsHtml(ids, opt) {
        if (opt && opt.task) return taskItemsHtml(ids);
        const L = ids.map(id => raw[id] ? { id, ...raw[id] } : null).filter(Boolean)
            .sort((a, b) => String(a.blk || '').localeCompare(String(b.blk || ''), 'ko') || pnoNum(a.pno) - pnoNum(b.pno));
        const byBlk = new Map();
        L.forEach(r => { const k = r.blk || '(블록 없음)'; if (!byBlk.has(k)) byBlk.set(k, []); byBlk.get(k).push(r); });
        return `<div class="pz-list">${[...byBlk.keys()].map(b => (byBlk.size > 1 ? `<div class="pz-blk">${esc(b)} <small>${byBlk.get(b).length}</small></div>` : '') + byBlk.get(b).map(r => `
            <div class="pz-item ${r.id === selId ? 'on' : ''} ${psel.has(r.id) ? 'sel' : ''}" data-id="${esc(r.id)}" title="${esc((r.blk || '') + ' ' + (r.pno || '') + ' · ' + (r.addr || ''))}">
                <span class="pz-dot" style="--c:${(ST[r.st] || ST.plan).c}"></span><b>${esc(byBlk.size > 1 ? (r.pno || '-') : ((r.blk ? r.blk + ' ' : '') + (r.pno || '-')))}</b>
                <span class="pz-ad">${esc(r.addr || '')}</span>
                ${r.stats && r.stats.n ? `<span class="pz-v" title="평균 (최저~최고) kgf/cm²">${r.stats.avg}<small>${r.stats.min}~${r.stats.max}</small></span><canvas class="pz-spark" data-sp="${esc(r.id)}"></canvas>` : `<span class="pz-v none">${(ST[r.st] || ST.plan).n}</span>`}
                <label class="pz-iup" title="이 지점 측정 자료(수압계 엑셀·CSV) 올리기"><i class="fa-solid fa-upload"></i><input type="file" data-up="${esc(r.id)}" accept=".xlsx,.xls,.csv" hidden></label>
            </div>`).join('')).join('')}</div>`;
    }
    // 조사 작업 카드 안 하위 목록: 측정지점 P1·P2… + 옆에 자료 올리기 (2026-12-13 사용자 요청)
    function taskItemsHtml(ids) {
        const L = ids.map(id => raw[id] ? { id, ...raw[id] } : null).filter(Boolean)
            .sort((a, b) => String(a.blk || '').localeCompare(String(b.blk || ''), 'ko') || pnoNum(a.pno) - pnoNum(b.pno));
        const byBlk = new Map();
        L.forEach(r => { const k = r.blk || '(블록 없음)'; if (!byBlk.has(k)) byBlk.set(k, []); byBlk.get(k).push(r); });
        return `<div class="pz-list pz-tlist">${[...byBlk.keys()].map(b => `<div class="pz-blk">${esc(b)} <small>${byBlk.get(b).length}</small></div>` + byBlk.get(b).map(r => {
            const has = r.stats && r.stats.n;
            return `<div class="pz-item pz-titem ${r.id === selId ? 'on' : ''} ${psel.has(r.id) ? 'sel' : ''}" data-id="${esc(r.id)}" title="${esc('측정지점 ' + (r.pno || '-') + ' · ' + (r.addr || '') + ' · ' + (ST[r.st] || ST.plan).n)}">
                <span class="pz-dot" style="--c:${(ST[r.st] || ST.plan).c}"></span><b>${esc(r.pno || '-')}</b>
                <span class="pz-ad">${has ? `<em class="pz-tv">${r.stats.avg}</em> <small>${r.stats.min}~${r.stats.max}</small>` : esc(r.addr || '')}</span>
                <label class="pz-iup pz-tup ${has ? 'has' : ''}" title="${has ? '측정 자료 다시 올리기 (지금 자료를 바꿈)' : '이 지점 측정 자료(수압계 엑셀·CSV) 올리기'}"><i class="fa-solid fa-upload"></i>${has ? '다시' : '자료'}<input type="file" data-up="${esc(r.id)}" accept=".xlsx,.xls,.csv" hidden></label>
            </div>`;
        }).join('')).join('')}</div>`;
    }
    function bindItems(root) {
        if (!root) return;
        root.querySelectorAll('.pz-iup').forEach(el => el.addEventListener('click', (e) => e.stopPropagation()));
        root.querySelectorAll('input[data-up]').forEach(inp => inp.onchange = (e) => { const f = e.target.files && e.target.files[0]; if (f) uploadFile(inp.dataset.up, f); });
        root.querySelectorAll('.pz-item').forEach(el => el.onclick = () => {
            const r = recOf(el.dataset.id), m = mm();
            if (r && m && m.map) m.map.setView([r.lat, r.lng], Math.max(m.map.getZoom(), 17), { animate: true });
            openPanel(el.dataset.id);
            document.querySelectorAll('.pz-item').forEach(x => x.classList.toggle('on', x.dataset.id === el.dataset.id));
        });
        requestAnimationFrame(() => root.querySelectorAll('canvas[data-sp]').forEach(cv => { const r = raw[cv.dataset.sp]; if (r && r.stats) drawChart(cv, r.stats, true); }));
    }

    // ───────── 오른쪽 정보창 ─────────
    let pendingData = null;   // 올렸지만 아직 저장 안 한 자료 {data, sum}
    function panelOwned() { const c = $('facilityDetailContent'); return c && c.dataset.owner === 'pz:' + selId; }
    function openPanel(id) {
        const m = mm();
        if (selId !== id) pendingData = null;
        selId = id;
        const c = $('facilityDetailContent');
        if (!c) return;
        if (m && m.clearGisSelection) m.clearGisSelection();
        c.dataset.owner = 'pz:' + id;
        render();
        const sf = $('surveySectionForm'); if (sf) sf.style.display = 'none';
        if (typeof window.switchTab === 'function') window.switchTab('surveyTab');
        if (typeof window.openSidePanel === 'function') window.openSidePanel();
        const t = $('sidePanelMainTitle'); if (t) t.textContent = '수압측정 지점';
        redraw();
        const r = recOf(id);
        if (r && r.stats && r.stats.n && !dataCache.has(id)) loadData(id);
    }
    function refreshPanel(keepInputs) {
        if (!selId || !panelOwned()) return;
        if (keepInputs) {   // 자동 채움이 늦게 온 경우: 사람이 고치지 않은 칸만
            const r = recOf(selId);
            if (!r) return;
            if (!document.querySelector('#pzForm [data-touched]')) { render(); return; }
            ['addr', 'elev', 'blk', 'pno', 'sys', 'sysElev'].forEach(k => { const el = document.querySelector(`#pzForm [data-k="${k}"]`); if (el && !el.dataset.touched && r[k] !== undefined) el.value = r[k]; });
            const es = $('pzElevSrc'); if (es && r.elevSrc) es.textContent = r.elevSrc;
            return;
        }
        render();
    }
    const fld = (k, l, v, o = {}) => `<label class="pz-f ${o.wide ? 'wide' : ''}"><span>${l}</span>${o.sel ? `<select data-k="${k}">${o.sel.map(x => `<option value="${esc(x[0])}" ${String(v) === String(x[0]) ? 'selected' : ''}>${esc(x[1])}</option>`).join('')}</select>` : `<input data-k="${k}" type="${o.num ? 'number' : o.date ? 'date' : 'text'}" ${o.num ? 'step="0.1" inputmode="decimal"' : ''} value="${esc(v === undefined || v === null ? '' : v)}" placeholder="${esc(o.ph || '')}">`}${o.after || ''}</label>`;
    function render() {
        const c = $('facilityDetailContent');
        const r = recOf(selId);
        if (!c || !r) return;
        const sum = pendingData ? pendingData.sum : r.stats;
        const stHtml = sum && sum.n ? `
            <div class="pz-stats">
                <div><span>기간</span><b>${fmtD(sum.t0)} ~ ${fmtD(sum.t1)}</b><small>${sum.n.toLocaleString()}분${sum.filled ? ` · 결측 보정 ${sum.filled.toLocaleString()}분` : ''}</small></div>
                <div><span>평균</span><b>${sum.avg}</b><small>kgf/cm²</small></div>
                <div class="mx"><span>최고</span><b>${sum.max}</b><small>${fmtD(sum.maxAt)}</small></div>
                <div class="mn"><span>최저</span><b>${sum.min}</b><small>${fmtD(sum.minAt)}</small></div>
            </div>
            <canvas class="pz-chart" id="pzChart"></canvas>
            <div class="pz-chart-note">시간별 최저~최고(띠)·평균(선), 1분 정리·결측 보정은 7.수압분석과 같음${r.sysElev !== undefined && r.sysElev !== '' && r.elev !== '' && r.elev !== undefined ? ` · 동수두 평균 ${(Number(r.elev) + sum.avg * 10).toFixed(1)} m · 손실수두 ${(Number(r.sysElev) - Number(r.elev) - sum.avg * 10).toFixed(1)} m` : ''}</div>` : '<div class="pz-nodata">아직 측정 자료가 없습니다. 수압계 엑셀·CSV 를 올리면 결과가 여기에 나옵니다.</div>';
        c.innerHTML = `<div class="pz-panel">
            <div class="fe-head"><div class="fe-head-row"><span class="fe-layer-tag pz-tag">수압측정</span><span class="fe-code">${esc((r.blk || '') + ' ' + (r.pno || ''))}</span>${r._draft ? '<span class="fe-new-tag">새 지점 · 저장 전</span>' : `<span class="pz-st" style="--c:${(ST[r.st] || ST.plan).c}">${(ST[r.st] || ST.plan).n}</span>`}</div>
                <div class="fe-actions"><button type="button" class="fe-btn fe-btn-rv" id="pzRv" title="이 위치 로드뷰"><i class="fa-solid fa-street-view"></i></button>${r._draft ? '' : '<button type="button" class="fe-btn fe-btn-del" id="pzDel" title="지점 삭제"><i class="fa-solid fa-trash-can"></i></button>'}</div></div>
            <div class="pz-ref pz-task-line"><i class="fa-solid fa-clipboard-list"></i> ${taskOfP(r) ? `작업 <b>${esc(taskOfP(r))}</b>` : '<span class="pz-notask">작업 미지정 · [조사항목 지정]으로 작업에 넣으세요</span>'}${r.from ? ' <small>(다른 작업 지점의 새 측정)</small>' : ''}</div>
            ${r.ref ? `<div class="pz-ref"><i class="fa-solid fa-link"></i> ${esc(r.ref.layer || '시설')} ${esc(r.ref.code)} 에 붙음</div>` : ''}
            ${r._draft ? '<div class="pz-ref"><i class="fa-solid fa-spinner fa-spin"></i> 주소·표고를 찾는 중 · 찾으면 바로 저장됩니다</div>' : `<div class="pz-movebar">
                <button type="button" class="pz-mini" id="pzMove" title="지도에서 새 자리를 누르면 그곳으로 옮김 (수압측정을 고른 상태에서는 지점을 끌어도 됨)"><i class="fa-solid fa-up-down-left-right"></i> 위치 옮기기</button>
                <button type="button" class="pz-mini" id="pzGps" title="지금 내 위치(GPS)로 옮김"><i class="fa-solid fa-location-crosshairs"></i> 내 위치로</button>
                ${(r.moves || []).length ? `<small title="${esc(r.moves.map(x => `${String(x.at).slice(0, 16).replace('T', ' ')} ${x.by || ''} ${x.d}m ${x.how || ''}`).join('\n'))}">옮김 ${r.moves.length}회 · 마지막 ${esc(String(r.moves[r.moves.length - 1].at).slice(5, 10).replace('-', '/'))} (${r.moves[r.moves.length - 1].d}m)</small>` : ''}</div>`}
            <div class="pz-form" id="pzForm">
                ${fld('blk', '블록명', r.blk)}${fld('pno', '측정지점', r.pno, { ph: 'P1' })}
                ${fld('addr', '주소', r.addr, { wide: true })}
                ${fld('elev', '표고 (m)', r.elev, { num: true, after: `<small class="pz-src"><span id="pzElevSrc">${esc(r.elevSrc || '')}</span> <button type="button" class="pz-mini" id="pzElevRe" title="표고 다시 찾기">⟳</button></small>` })}
                ${fld('gauge', '측정기 번호', r.gauge)}
                ${fld('sys', '계통', r.sys, { ph: '예: 삼계배수지 계통' })}${fld('sysElev', '계통표고 (m)', r.sysElev, { num: true, ph: '배수지 H.W.L' })}
                ${fld('date', '설치일', r.date, { date: true })}${fld('st', '상태', r.st || 'plan', { sel: Object.keys(ST).map(k => [k, ST[k].n]) })}
                ${fld('memo', '메모', r.memo, { wide: true })}
                ${fld('by', '조사자', r.by || localStorage.getItem('last_surveyor_name') || '')}
                <div class="pz-f pz-autobtn"><button type="button" class="pz-mini" id="pzAuto" title="블록·번호·주소·표고·계통을 다시 자동으로"><i class="fa-solid fa-wand-magic-sparkles"></i> 자동 채우기</button></div>
            </div>
            <div class="pz-data">
                <div class="pz-data-h"><b><i class="fa-solid fa-gauge-high"></i> 측정 결과</b>${(pendingData || (r.stats && r.stats.file)) ? `<small>${esc((pendingData ? pendingData.data.file : r.stats.file) || '')}${pendingData ? ' · 저장 전' : ''}</small>` : ''}</div>
                ${stHtml}
                <div class="pz-btns">
                    <label class="fe-btn pz-up"><i class="fa-solid fa-file-arrow-up"></i> 측정 자료 올리기<input type="file" id="pzFile" accept=".xlsx,.xls,.csv" hidden></label>
                    ${!r._draft && r.stats && r.stats.n ? '<button type="button" class="fe-btn" id="pzOpenPa"><i class="fa-solid fa-chart-line"></i> 7.수압분석에서 보기</button>' : ''}
                </div>
                <div class="pz-msg" id="pzMsg"></div>
            </div>
            ${!r._draft && window.SurveyPhotos ? window.SurveyPhotos.html(r.id) : ''}
            <button type="button" class="btn-save-survey pz-save" id="pzSave"><i class="fa-solid fa-check"></i> 정보 저장</button>
        </div>`;
        c.querySelectorAll('#pzForm [data-k]').forEach(el => el.addEventListener('input', () => { el.dataset.touched = '1'; }));
        const cv = $('pzChart');
        if (cv && sum) requestAnimationFrame(() => drawChart(cv, sum, false));
        $('pzRv').onclick = () => mm() && mm().openRoadview(r.lat, r.lng, '수압측정');
        if ($('pzDel')) $('pzDel').onclick = () => remove(r.id);
        $('pzElevRe').onclick = async () => { const e = await elevAt(r.lat, r.lng, r.ref); const el = document.querySelector('#pzForm [data-k="elev"]'); if (e.v !== '' && el) { el.value = e.v; $('pzElevSrc').textContent = e.src; r.elevSrc = e.src; } };
        $('pzAuto').onclick = async () => { const tmp = { lat: r.lat, lng: r.lng, ref: r.ref }; const pno0 = r.pno; await autoFill(tmp); tmp.pno = (tmp.blk === r.blk && pno0) ? pno0 : nextPno(tmp.blk); ['blk', 'pno', 'addr', 'elev', 'sys', 'sysElev'].forEach(k => { const el = document.querySelector(`#pzForm [data-k="${k}"]`); if (el && tmp[k] !== undefined) el.value = tmp[k]; }); if (tmp.elevSrc) $('pzElevSrc').textContent = tmp.elevSrc; r.elevSrc = tmp.elevSrc; };
        $('pzFile').onchange = (ev) => { const f = ev.target.files && ev.target.files[0]; if (f) uploadFile(r.id, f); };
        if ($('pzMove')) $('pzMove').onclick = () => (moveId ? stopPlace() : startPlace(r.id));
        if ($('pzGps')) $('pzGps').onclick = () => moveToGps(r.id);
        if ($('pzOpenPa')) $('pzOpenPa').onclick = () => openInPressure([r.id]);
        $('pzSave').onclick = () => save(r);
        if (window.SurveyPhotos) window.SurveyPhotos.bind(c);
    }
    // 지점별 측정 자료 올리기: 읽자마자 저장 → 7.수압분석에 연동
    async function uploadFile(id, f) {
        if (selId !== id || !panelOwned()) openPanel(id);
        const r = recOf(id);
        if (!r || r._draft) { alert('지점 저장이 끝난 뒤 올려 주세요.'); return; }
        const msg = $('pzMsg');
        if (msg) msg.textContent = '수압 자료 읽는 중… (7.수압분석과 같은 방식)';
        const t0 = performance.now();
        try {
            pendingData = await parseFile(f);
            pendingData.sum.file = f.name;
        } catch (e) { console.error(e); pendingData = null; const m2 = $('pzMsg'); if (m2) m2.textContent = '읽지 못했습니다: ' + e.message; return; }
        const n = pendingData.data.v.length, gname = pendingData.data.gname, sec = ((performance.now() - t0) / 1000).toFixed(1);
        await save(recOf(id), { auto: true });
        const m3 = $('pzMsg'); if (m3) m3.textContent = `${n.toLocaleString()}개 값 · ${gname} · ${sec}초 · 저장했고 7.수압분석에 연동됩니다`;
    }
    function formVals(touchedOnly) {
        const o = {};
        document.querySelectorAll('#pzForm [data-k]').forEach(el => { if (touchedOnly && !el.dataset.touched) return; o[el.dataset.k] = String(el.value || '').trim(); });
        ['elev', 'sysElev'].forEach(k => { if (o[k] !== '' && isFinite(Number(o[k]))) o[k] = Number(o[k]); });
        return o;
    }
    async function save(r, opt) {
        opt = opt || {};
        const v = panelOwned() ? formVals() : {};
        ['blk', 'pno', 'addr', 'elev', 'sys', 'sysElev', 'gauge', 'date', 'st', 'memo', 'by'].forEach(k => { if (v[k] === undefined) v[k] = r[k] === undefined ? '' : r[k]; });
        if (!v.by) v.by = lastBy();
        if (!opt.auto && !v.by) { alert('조사자 이름을 입력해 주세요.'); return; }
        if (!opt.auto && (!v.blk || !v.pno)) { alert('블록명과 측정지점(P1 등)을 입력해 주세요.'); return; }
        const dup = !opt.auto && list().find(x => x.id !== r.id && x.blk === v.blk && String(x.pno).toUpperCase() === String(v.pno).toUpperCase());
        if (dup && !confirm(`${v.blk} ${v.pno} 지점이 이미 있습니다. 그래도 저장할까요?`)) return;
        try { localStorage.setItem('last_surveyor_name', v.by); } catch (e) {}
        const now = new Date().toISOString();
        const id = r.id;
        const prev = raw[id] || {};
        const rec = { ...prev, lat: r.lat, lng: r.lng, ref: r.ref || null, blk: v.blk, pno: String(v.pno || '').toUpperCase(), addr: v.addr, elev: v.elev, elevSrc: r.elevSrc || prev.elevSrc || '', sys: v.sys, sysElev: v.sysElev, gauge: v.gauge, date: v.date, st: v.st, memo: v.memo, at: now, by: v.by };
        if (!prev.createdAt) { rec.createdAt = now; rec.createdBy = v.by; }
        delete rec._draft; delete rec.id;
        const updates = {};
        if (pendingData) {
            rec.stats = { ...pendingData.sum, file: pendingData.data.file, gname: pendingData.data.gname, up: now };
            if (rec.st === 'plan') rec.st = 'done';
            updates[BASE() + '/survey/pressure_data/' + id] = pendingData.data;
        }
        updates[BASE() + '/survey/pressure/' + id] = JSON.parse(JSON.stringify(rec, (k, x) => (x === undefined ? null : x)));
        const key = newKey();
        updates[BASE() + '/recent/' + key] = { fid: id, at: now, by: v.by, layer: '수압측정', code: `${rec.blk} ${rec.pno}`, summary: prev.createdAt ? (pendingData ? '[수압측정] 자료 올림 · 평균 ' + rec.stats.avg : '[수압측정] 지점 정보 수정') : '[수압측정] 지점 등록' + (pendingData ? ' · 자료' : '') };
        const btn = $('pzSave'); if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 저장 중…'; }
        const res = await write(updates);
        if (res === 'error') { if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-check"></i> 저장'; } alert('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'); return; }
        raw[id] = updates[BASE() + '/survey/pressure/' + id];
        if (pendingData) dataCache.set(id, pendingData.data);
        try { localStorage.setItem(LS, JSON.stringify(raw)); } catch (e) {}
        creating.delete(id); pendingData = null;
        renderBox(); render(); redraw();
        syncPa(); changed();
        if (res !== 'ok') alert(res === 'timeout' ? '기기에 저장했습니다. 인터넷이 연결되면 자동으로 올라갑니다.' : '기기에만 저장했습니다 (클라우드 연결 없음).');
    }
    async function remove(id) {
        const r = recOf(id);
        if (!r || !confirm(`수압측정 지점 ${r.blk || ''} ${r.pno || ''}을(를) 지울까요?\n(측정 자료·현장 사진도 함께 지움)`)) return;
        const by = localStorage.getItem('last_surveyor_name') || '';
        const now = new Date().toISOString();
        const u = {};
        u[BASE() + '/survey/pressure/' + id + '/deleted'] = { at: now, by };
        u[BASE() + '/survey/pressure_data/' + id] = null;
        u[BASE() + '/survey/photos/' + id] = null;
        u[BASE() + '/survey/photos_meta/' + id] = null;
        u[BASE() + '/recent/' + newKey()] = { fid: id, at: now, by, layer: '수압측정', code: `${r.blk} ${r.pno}`, summary: '[수압측정] 지점 삭제' };
        const res = await write(u);
        if (res === 'error') { alert('지우지 못했습니다.'); return; }
        if (raw[id]) raw[id].deleted = u[BASE() + '/survey/pressure/' + id + '/deleted'];
        dataCache.delete(id);
        try { localStorage.setItem(LS, JSON.stringify(raw)); } catch (e) {}
        selId = null;
        psel.delete(id);
        if (typeof window.closeSidePanel === 'function') window.closeSidePanel();
        renderBox(); redraw(); changed();
    }

    // ───────── 현장조사 레이어 창: 수압측정 상자 (작업 미지정 지점만, 작업에 든 지점은 조사 작업 목록 카드에) ─────────
    function renderBox() {
        // 2026-12-12 사용자 요청: 따로 상자를 두지 않음. 작업에 든 지점은 조사 작업 목록 '수압측정' 묶음의 카드,
        // 작업 미지정 지점은 그 묶음 머리 [미지정 N] (누르면 모두 골라 [조사항목 지정])
        const box = $('svPzBox');
        if (box) box.innerHTML = '';
    }
    function selectIds(ids) {
        ids.forEach(id => { if (raw[id]) psel.add(id); });
        redraw(); changed();
        const pts = ids.map(id => raw[id]).filter(Boolean).map(r => [r.lat, r.lng]);
        const m = mm();
        if (m && m.map && pts.length) m.map.fitBounds(pts, { padding: [60, 60], maxZoom: 18 });
        say(`작업 미지정 측정 지점 ${pts.length}개를 골랐습니다 → 오른쪽 위 [조사항목 지정]`, 4000);
    }

    // ───────── 7.수압분석으로 ─────────
    async function openInPressure(ids) {
        if (typeof window.switchMainView === 'function') window.switchMainView('PRESSURE');
        try {
            const w = await pressureWin();
            await w.__surveyLink.load(ids);
        } catch (e) { alert('7.수압분석으로 보내지 못했습니다: ' + e.message); }
    }
    // 7.수압분석이 열려 있으면 새로 올린·바뀐 지점 자료를 바로 연동 (안 열렸으면 처음 열 때 surveyLink 가 맞춤)
    let syncT = 0;
    function syncPa() {
        clearTimeout(syncT);
        syncT = setTimeout(() => {
            const fr = $('paFrame');
            let w = null;
            try { w = fr && fr.contentWindow; } catch (e) {}
            if (w && w.__surveyLink && w.__surveyLink.sync && w.__paReady) w.__surveyLink.sync().catch(e => console.warn('[PressureSurvey] 7.수압분석 연동 실패', e));
        }, 300);
    }
    // 수압분석 프로그램이 부름
    async function getForAnalysis(id) {
        const r = raw[id];
        if (!r || r.deleted) return null;
        const data = await loadData(id);
        return { meta: { id, ...r }, data };
    }

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (dragS) { e.preventDefault(); cancelDrag(); }
        else if (moveId) { e.preventDefault(); e.stopPropagation(); stopPlace(); }
        else if (active && psel.size && svMode() && !/INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) { psel.clear(); renderBox(); redraw(); changed(); }
    }, true);
    document.addEventListener('survey-mode-change', (e) => { if (!(e.detail && e.detail.on)) { stopPlace(); cancelDrag(); pendingData = null; } applyActiveLook(); renderBox(); });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', renderBox); else renderBox();

    window.PressureSurvey = {
        draw, onMapClick, hit, list, openPanel, startPlace, stopPlace, isPlacing: () => !!moveId || !!dragS,
        setActive, isActive: () => active, createAt, moveTo, uploadFile, syncPa,
        selCount: () => psel.size, selectIds, unassignedIds: () => list().filter(r => !taskOfP(r)).map(r => r.id), selIds: () => [...psel].filter(id => raw[id]), clearSel: () => { psel.clear(); renderBox(); redraw(); changed(); },
        taskGroups, defaultTaskName, assignTask, unassignTask, itemsHtml, bindItems, ST,
        getForAnalysis, openInPressure, parseFile, summarize, drawChart, autoFill,
        _state: () => ({ raw, creating, selId, dataCache, pendingData, active, moveId })
    };
})();
