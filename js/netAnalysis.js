/**
 * 김해관망관리 - 6. 관망해석 (js/netAnalysis.js, body.na-mode)
 *
 * 관망도와 같은 지도 화면에서 EPANET 모델(data/net_model.json, build_net_model.py 가 .inp 로 만듦)을 해석해 보여 줌
 *  - 계산은 js/netAnalysisWorker.js (epanet-js 0.9.0, 백그라운드) 에서 함 → 화면이 멈추지 않음
 *  - 기본 표시: 기존 GIS 관로 위에 검정 화살표(물 방향), 절점 점(크기 조절), 절점별 예상 수압 숫자
 *  - 관로를 누르면 열기/닫기 → 바로 다시 해석, 물 방향이 바뀐 관로는 빨강(화살표·선)
 *  - 절점·관로를 누르고 [급수원 선택]/[급수구역 선택] → 물이 오는 길 / 물이 가는 구역의 관로·절점 선택 표시
 *  - 모델과 GIS 관망이 다른 곳: 모델 관로마다 가까운 GIS 관로(LM·LM2)를 찾아 구경·년도·관종을 붙여 보여 줌
 *      (팝업에 모델 구경과 GIS 구경을 함께, [구경 다른 관로 표시]·[관로 라벨: GIS 구경·년도])
 *  - 지도 그리기는 캔버스 1장(화면 + 여백), 좌표는 줌 0 픽셀로 미리 바꿔 둠
 */
(function () {
    'use strict';

    const WORKER_URL = 'js/netAnalysisWorker.js?v=20261203C';
    const LS = 'net_analysis_opt_v3';
    const KGF = 0.1;                 // m → kgf/cm² (수두 10m ≈ 1 kgf/cm²)
    const Q_EPS = 0.5;               // m³/일 - 이보다 작으면 '흐름 없음'
    const GIS_TOL = 6;               // m - 구경이 다른 GIS 관로를 같은 관로로 볼 거리
    const GIS_TOL_SAME = 15;         // m - 구경이 같으면 이만큼 떨어져 있어도 같은 관로로 봄 (모델이 GIS 와 몇 m 어긋난 곳)
    const DIA_PENALTY = 8;           // m - 고를 때 구경이 다르면 이만큼 더 먼 것으로 침
    // 수압 구간 (kgf/cm²) - 사용자 지정 (2026-12-03)
    const P_BINS = [
        { max: 0, c: '#1D4ED8', t: '0 이하' },
        { max: 1.5, c: '#38BDF8', t: '0 ~ 1.5' },
        { max: 4.5, c: '#16A34A', t: '1.5 ~ 4.5' },
        { max: 7.1, c: '#FACC15', t: '4.5 ~ 7.1' },
        { max: Infinity, c: '#DC2626', t: '7.1 이상' }
    ];
    // 변경 후 수압이 떨어진 절점 (수압 색과 겹치지 않게 자홍 계열)
    const DROP_HI = '#A21CAF', DROP_LO = '#F472B6';
    const V_BINS = [
        { max: 0.05, c: '#94A3B8', t: '0.05 미만' },
        { max: 0.3, c: '#38BDF8', t: '0.05 ~ 0.3' },
        { max: 1.0, c: '#2563EB', t: '0.3 ~ 1.0' },
        { max: 2.0, c: '#F59E0B', t: '1.0 ~ 2.0' },
        { max: Infinity, c: '#DC2626', t: '2.0 이상' }
    ];
    const NODE_COL = '#1E3A8A';      // 절점 기본색
    const SEL_SRC = '#0891B2', SEL_ZONE = '#059669';
    const PICK_COL = '#FACC15';      // 누른 대상 강조 기본색 (opt.pkc 로 바꿈)

    const $ = (id) => document.getElementById(id);
    const mm = () => window.mapManager;
    const mapObj = () => (mm() && mm().map) || null;
    const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const fmt = (v, d) => (typeof v === 'number' && isFinite(v) ? v.toLocaleString(undefined, { maximumFractionDigits: d === undefined ? 1 : d, minimumFractionDigits: 0 }) : '-');

    // lines: none(기존 GIS 관로만) | plain | vel | gisdia, nodeCol: one | press
    let opt = { arrows: true, nodes: true, labels: true, lines: 'none', nodeCol: 'press', ns: 1, ls: 1, pkw: 1, pkc: '#FACC15', legendOpen: true, dimGis: false, mismatch: false, pipeLbl: false, quick: false, view: 'scen' };
    try { opt = Object.assign(opt, JSON.parse(localStorage.getItem(LS) || '{}')); } catch (e) {}
    const saveOpt = () => { try { localStorage.setItem(LS, JSON.stringify(opt)); } catch (e) {} };

    let on = false;
    let model = null, G = null;
    let worker = null, reqId = 0;
    const pending = new Map();
    let base = null, scen = null, cmp = null;
    const over = new Map();          // 링크ID → 0(닫음) | 1(엶)  (모델 기본 상태를 바꾼 것)
    let scenKey = '';                // scen 을 계산한 over 상태
    let busy = false, again = false, statusMsg = '', statusKind = '';
    let layer = null;
    let sel = null;                  // {kind:'src'|'zone', from:{t,i}, links:Uint8Array, nodes:Uint8Array, ...}
    let adj = null;
    let blk = null;                  // 선택 블록 {name, poly(줌0 x,y), bb, nodeIn, linkIn}
    let picked = null;               // 지도에서 누른 대상 {t:'node'|'link', i}  → 오른쪽 정보창
    let multi = [];                  // Shift+클릭으로 고른 여러 관로 (링크 번호) → 한 번에 열기·닫기
    let wantInfo = false;            // 다음 그리기 때 오른쪽 정보창을 열지

    // ───────────────────────── 계산 작업자 ─────────────────────────
    function call(cmd, data) {
        return new Promise((res, rej) => {
            const id = ++reqId;
            pending.set(id, { res, rej });
            worker.postMessage(Object.assign({ cmd, id }, data));
        });
    }
    function startWorker() {
        if (worker) return;
        worker = new Worker(WORKER_URL, { type: 'module' });
        worker.onmessage = (ev) => {
            const m = ev.data || {};
            const p = pending.get(m.id);
            if (!p) return;
            pending.delete(m.id);
            p.res(m);
        };
        worker.onerror = (ev) => {
            const msg = (ev && ev.message) || '계산 작업자를 시작하지 못했습니다 (인터넷 연결 또는 브라우저 지원 확인)';
            pending.forEach(p => p.rej(new Error(msg)));
            pending.clear();
            setStatus(msg, 'err');
        };
    }

    // ───────────────────────── 모델 불러오기 ─────────────────────────
    let loading = null;
    function ensureModel() {
        if (G) return Promise.resolve();
        if (loading) return loading;
        loading = (async () => {
            setStatus('모델 불러오는 중… (약 2MB)', 'busy');
            const t0 = performance.now();
            const r = await window.DataFiles.get('net_model.json');
            if (!r.ok) throw new Error('모델 파일을 불러오지 못했습니다: ' + r.status);
            model = await r.json();
            setStatus('해석 엔진 준비 중…', 'busy');
            startWorker();
            const init = await call('init', { inp: model.inp });
            if (!init.ok) throw new Error(init.err || '엔진 초기화 실패');
            buildGeometry(init);
            model.inp = null;
            console.debug(`[NetAnalysis] 모델 ${Math.round(performance.now() - t0)}ms (엔진 ${init.ms}ms)`);
            setTimeout(matchGisAll, 50);
        })();
        loading.catch(() => { loading = null; });
        return loading;
    }

    function buildGeometry(init) {
        const crs = L.CRS.EPSG3857;
        const nN = init.nodeIds.length, nL = init.linkIds.length;
        const nx = new Float64Array(nN), ny = new Float64Array(nN), nHas = new Uint8Array(nN);
        const nodeIdx = new Map();
        for (let i = 0; i < nN; i++) {
            const id = init.nodeIds[i];
            nodeIdx.set(id, i);
            const ll = model.nodes[id];
            if (!ll) continue;
            const pt = crs.latLngToPoint(L.latLng(ll[0], ll[1]), 0);
            nx[i] = pt.x; ny[i] = pt.y; nHas[i] = 1;
        }
        const off = new Uint32Array(nL + 1);
        const tmpX = [], tmpY = [];
        const n1a = new Int32Array(nL), n2a = new Int32Array(nL);
        const bb = new Float64Array(nL * 4);
        const linkIdx = new Map();
        for (let i = 0; i < nL; i++) {
            const id = init.linkIds[i];
            linkIdx.set(id, i);
            const lk = model.links[id] || [];
            const a = nodeIdx.has(lk[0]) ? nodeIdx.get(lk[0]) : -1, b = nodeIdx.has(lk[1]) ? nodeIdx.get(lk[1]) : -1;
            n1a[i] = a; n2a[i] = b;
            off[i] = tmpX.length;
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            const push = (x, y) => { tmpX.push(x); tmpY.push(y); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
            if (a >= 0 && nHas[a]) push(nx[a], ny[a]);
            (lk[2] || []).forEach(v => { const pt = crs.latLngToPoint(L.latLng(v[0], v[1]), 0); push(pt.x, pt.y); });
            if (b >= 0 && nHas[b]) push(nx[b], ny[b]);
            bb[i * 4] = x0; bb[i * 4 + 1] = y0; bb[i * 4 + 2] = x1; bb[i * 4 + 3] = y1;
        }
        off[nL] = tmpX.length;
        G = {
            nN, nL, nodeIds: init.nodeIds, linkIds: init.linkIds, nodeTypes: init.nodeTypes, linkTypes: init.linkTypes,
            enums: init.enums, elev: init.elev, dia: init.dia,
            nx, ny, nHas, nodeIdx, linkIdx, n1: n1a, n2: n2a, off, px: Float64Array.from(tmpX), py: Float64Array.from(tmpY), bb,
            gis: new Array(nL), gisDone: false
        };
    }
    const isJ = (i) => G.nodeTypes[i] === G.enums.junction;

    // ───────────────────────── 모델 ↔ GIS 관로 맞추기 (구경·년도·관종) ─────────────────────────
    // 모델 관로의 가장 긴 선분 가운데에서 6m 안, 방향이 비슷한 GIS 상수관로(LM·LM2) 중 가장 가까운 것
    function parseLbl(l) {
        const p = String(l || '').split('/');
        const y = /^\d{4}$/.test(p[0]) && p[0] !== '1900' ? +p[0] : null;
        return { year: y, mat: (p[1] || '').trim() };
    }
    function matchOne(i) {
        const m = mm();
        if (!m || !m.spatialIndexLm) return null;
        const a = G.off[i], e = G.off[i + 1];
        if (e - a < 2) return null;
        let best = -1, bl = -1;
        for (let k = a; k < e - 1; k++) { const l = (G.px[k + 1] - G.px[k]) ** 2 + (G.py[k + 1] - G.py[k]) ** 2; if (l > bl) { bl = l; best = k; } }
        const mx = (G.px[best] + G.px[best + 1]) / 2, my = (G.py[best] + G.py[best + 1]) / 2;
        const dx = G.px[best + 1] - G.px[best], dy = G.py[best + 1] - G.py[best], dl = Math.hypot(dx, dy) || 1;
        const ll = L.CRS.EPSG3857.pointToLatLng(L.point(mx, my), 0);
        const mPerUnit = 40075016.686 * Math.cos(ll.lat * Math.PI / 180) / 256; // 줌0 픽셀 1 = ?m
        const d = 0.00018; // 약 18m 안 후보
        const cands = [];
        [m.spatialIndexLm, m.spatialIndexLm2].forEach(ix => { if (ix) ix.query(ll.lat - d, ll.lat + d, ll.lng - d, ll.lng + d, cands); });
        let bestP = null, bd = 0, bestScore = Infinity, bpx = 0, bpy = 0, bdx = 0, bdy = 0, bSame = false;
        const x = mx / 256, y = my / 256;
        const md = G.dia[i];
        for (const p of cands) {
            if (p._deleted) continue;
            const nc = window.gisNc(p);
            if (!nc) continue;
            const n = nc.length;
            for (let k = 0; k + 3 < n; k += 2) {
                if (p.brk && p.brk.includes(k / 2 + 1)) continue;
                const ax = nc[k], ay = nc[k + 1], bx = nc[k + 2], by = nc[k + 3];
                const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
                const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / l2)) : 0;
                const dist = Math.hypot(x - (ax + t * vx), y - (ay + t * vy)) * 256 * mPerUnit;
                const same = !!(p.dia && md && Math.abs(p.dia - md) < 1);
                if (dist > (same ? GIS_TOL_SAME : GIS_TOL)) continue;
                const score = dist + (same ? 0 : DIA_PENALTY);     // 구경이 다르면 8m 더 먼 것으로 침
                if (score >= bestScore) continue;
                // 방향: 30도 안 (짧은 GIS 선분은 방향 검사 생략)
                const sl = Math.sqrt(l2) * 256 * mPerUnit;
                if (sl > 3) {
                    const cos = Math.abs(vx * dx + vy * dy) / (Math.sqrt(l2) * dl);
                    if (cos < 0.866) continue;
                }
                bd = dist; bestP = p; bestScore = score; bSame = same;
                bpx = (ax + t * vx) * 256; bpy = (ay + t * vy) * 256;
                const sg = (vx * dx + vy * dy) >= 0 ? 1 : -1;      // 모델 선분 방향(n1→n2)에 맞춤
                bdx = vx * sg; bdy = vy * sg;
            }
        }
        if (!bestP) return { none: true };
        const lb = parseLbl(bestP.pip_lbl);
        // ax, ay: 화살표 자리(GIS 관로 위, 줌0 픽셀), ux, uy: 그 자리의 관로 방향(단위 벡터, 모델 n1→n2 쪽)
        const ul = Math.hypot(bdx, bdy) || 1;
        // 강조 표시를 GIS 관로 위에 그려도 되는지: GIS 관로 길이가 모델 관로와 비슷할 때만 (너무 긴 GIS 관로 전체가 칠해지지 않게)
        const nc = bestP._normCoords;
        let gl = 0, ml = 0;
        for (let k = 0; k + 3 < nc.length; k += 2) gl += Math.hypot(nc[k + 2] - nc[k], nc[k + 3] - nc[k + 1]);
        for (let k = a; k < e - 1; k++) ml += Math.hypot(G.px[k + 1] - G.px[k], G.py[k + 1] - G.py[k]);
        gl *= 256 * mPerUnit; ml *= mPerUnit;
        const drawOnGis = !bestP.brk && gl <= ml * 2 + 20;
        return { id: bestP.id, dia: bestP.dia || null, year: lb.year, mat: lb.mat, d: bd, same: bSame, lbl: bestP.pip_lbl, ax: bpx, ay: bpy, ux: bdx / ul, uy: bdy / ul, nc: drawOnGis ? nc : null };
    }
    function gisOf(i) {
        if (G.gis[i] === undefined) G.gis[i] = matchOne(i);
        return G.gis[i];
    }
    // 전체 맞추기: 화면을 막지 않게 나눠서 (약 1초)
    function matchGisAll() {
        if (!G || G.gisDone || G.gisRunning) return;
        const m = mm();
        if (!m || !m.spatialIndexLm) { setTimeout(matchGisAll, 1000); return; }
        G.gisRunning = true;
        let i = 0;
        const t0 = performance.now();
        const step = () => {
            const end = Math.min(G.nL, i + 1500);
            for (; i < end; i++) if (G.linkTypes[i] === G.enums.pipe || G.linkTypes[i] === G.enums.cv) gisOf(i);
            if (i < G.nL) { setTimeout(step, 0); return; }
            G.gisDone = true; G.gisRunning = false;
            let mt = 0, none = 0, diff = 0, far = 0;
            for (let k = 0; k < G.nL; k++) { const g = G.gis[k]; if (!g) continue; if (g.none) none++; else { mt++; if (g.dia && Math.abs(g.dia - G.dia[k]) >= 1) diff++; if (g.d > GIS_TOL) far++; } }
            G.gisStat = { mt, none, diff, far, ms: Math.round(performance.now() - t0) };
            console.debug(`[NetAnalysis] GIS 맞추기 ${G.gisStat.ms}ms · 맞음 ${mt} · 없음 ${none} · 구경 다름 ${diff}`);
            renderPanel(); redraw();
        };
        step();
    }

    // ───────────────────────── 해석 ─────────────────────────
    const overKey = () => [...over.entries()].sort().map(([k, v]) => k + '=' + v).join('|');
    async function run() {
        if (busy) { again = true; return; }
        busy = true;
        renderPanel();
        try {
            await ensureModel();
            if (!base) {
                setStatus('기본 상태 해석 중…', 'busy');
                const r = await call('solve', { set: {} });
                base = r.res; Object.assign(base, { ms: r.ms, err: r.err, rpt: r.rpt }); base.ok = reach(base);
                setStatus(r.err ? '해석 경고: ' + r.err : `해석 완료 · ${(r.ms / 1000).toFixed(1)}초`, r.err ? 'warn' : 'ok');
            }
            if (over.size) {
                const key = overKey();
                if (key !== scenKey) {
                    setStatus(`관로 ${over.size}곳 열기·닫기 반영해 해석 중…`, 'busy');
                    const set = {};
                    over.forEach((v, k) => { set[k] = v; });
                    const r = await call('solve', { set });
                    scen = r.res; Object.assign(scen, { ms: r.ms, err: r.err, rpt: r.rpt, miss: r.miss }); scen.ok = reach(scen);
                    scenKey = key;
                    cmp = compare(base, scen);
                    opt.view = 'scen';
                    setStatus(`${over.size}곳 반영 해석 완료 · ${(r.ms / 1000).toFixed(1)}초 · 방향 바뀜 ${cmp.reversed.length} · 단수 ${cmp.iso}`, r.err ? 'warn' : 'ok');
                }
            } else { scen = null; cmp = null; scenKey = ''; if (base) setStatus(`기본 상태 · 해석 ${(base.ms / 1000).toFixed(1)}초`, 'ok'); }
            if (sel) recomputeSel();
        } catch (e) {
            console.error('[NetAnalysis]', e);
            setStatus(String(e && e.message || e), 'err');
        } finally {
            busy = false;
            renderPanel();
            redraw();
            if (again) { again = false; run(); }
        }
    }

    function buildAdj() {
        const deg = new Uint32Array(G.nN + 1);
        for (let i = 0; i < G.nL; i++) { if (G.n1[i] >= 0) deg[G.n1[i] + 1]++; if (G.n2[i] >= 0) deg[G.n2[i] + 1]++; }
        for (let i = 0; i < G.nN; i++) deg[i + 1] += deg[i];
        const fill = deg.slice(0, G.nN), lk = new Int32Array(deg[G.nN]);
        for (let i = 0; i < G.nL; i++) { if (G.n1[i] >= 0) lk[fill[G.n1[i]]++] = i; if (G.n2[i] >= 0) lk[fill[G.n2[i]]++] = i; }
        adj = { start: deg, lk };
    }
    // 단수(고립) 판단: EPANET 이 수원과 끊겼다고 본 절점만 (그 절점에는 −150만 m 같은 의미 없는 수압을 줌)
    //  예전에는 '결과 status 0 인 링크는 막힘'으로 직접 따졌는데, 역류방지·감압밸브가 잠시 닫힌 것까지 막힘으로 봐서
    //  GISPipe 에서는 물이 나오는 절점(기본 상태 8개, 436 관로 닫을 때 8개)을 단수로 잘못 표시했음 (2026-12-03)
    function reach(R) {
        const ok = new Uint8Array(G.nN);
        for (let i = 0; i < G.nN; i++) {
            if (!isJ(i)) { ok[i] = 1; continue; }
            const p = R.pressure[i], h = R.head[i];
            ok[i] = (isFinite(p) && isFinite(h) && Math.abs(p) < 1e4) ? 1 : 0;
        }
        return ok;
    }
    const live = (R, i) => G.n1[i] >= 0 && G.n2[i] >= 0 && R.ok[G.n1[i]] && R.ok[G.n2[i]] && R.status[i] > 0;
    function compare(A, B) {
        const reversed = [], stopped = [], started = [];
        for (let i = 0; i < G.nL; i++) {
            const a = live(A, i) ? A.flow[i] : 0, b = live(B, i) ? B.flow[i] : 0;
            const aa = Math.abs(a), ab = Math.abs(b);
            if (aa >= Q_EPS && ab >= Q_EPS && Math.sign(a) !== Math.sign(b)) reversed.push(i);
            else if (aa >= Q_EPS && ab < Q_EPS) stopped.push(i);
            else if (aa < Q_EPS && ab >= Q_EPS) started.push(i);
        }
        const drops = [];
        let low = 0, iso = 0;
        const isoArr = new Uint8Array(G.nN);
        for (let i = 0; i < G.nN; i++) {
            if (!isJ(i) || !A.ok[i]) continue;
            if (!B.ok[i]) { iso++; isoArr[i] = 1; continue; }
            const d = (A.pressure[i] - B.pressure[i]) * KGF;
            if (d >= 0.3) drops.push([i, d]);
            if (B.pressure[i] * KGF < 1.5 && A.pressure[i] * KGF >= 1.5) low++;
        }
        drops.sort((x, y) => y[1] - x[1]);
        const rev = new Uint8Array(G.nL);
        reversed.forEach(i => { rev[i] = 1; });
        stopped.forEach(i => { rev[i] = 2; });
        started.forEach(i => { rev[i] = 3; });
        return { reversed, stopped, started, drops, low, iso, isoArr, rev };
    }
    function shown() { return (opt.view === 'base' || !scen) ? base : scen; }
    const showingScen = () => !!(scen && opt.view !== 'base');

    // 링크의 지금 상태 (열림 true)
    function isOpen(i) {
        const id = G.linkIds[i];
        if (over.has(id)) return over.get(id) === 1;
        return base ? base.status[i] > 0 : true;
    }
    function toggleLink(i) {
        const id = G.linkIds[i];
        const baseOpen = base ? base.status[i] > 0 : true;
        const want = isOpen(i) ? 0 : 1;
        if ((want === 1) === baseOpen) over.delete(id); else over.set(id, want);
        wantInfo = true;
        renderPanel(); redraw();
        run();
    }
    // 여러 관로를 한 번에: want 0 닫음 / 1 엶 / null 원래대로 → 해석은 한 번만
    function setLinks(list, want) {
        let changed = 0;
        for (const i of list) {
            const id = G.linkIds[i];
            const baseOpen = base ? base.status[i] > 0 : true;
            const had = over.has(id) ? over.get(id) : undefined;
            if (want === null || (want === 1) === baseOpen) over.delete(id); else over.set(id, want);
            if ((over.has(id) ? over.get(id) : undefined) !== had) changed++;
        }
        wantInfo = true;
        renderPanel(); redraw();
        if (changed) run(); else renderInfo();
    }
    function toggleMulti(i) {
        const k = multi.indexOf(i);
        if (k >= 0) multi.splice(k, 1); else multi.push(i);
    }

    // ───────────────────────── 급수원·급수구역 선택 ─────────────────────────
    // 지금 보이는 결과의 물 방향 기준
    //  - src  급수원: 거슬러 올라가 정수장·배수지까지
    //  - zone 급수구역: 고른 곳의 급수원(정수장·배수지)을 찾은 뒤, 그 급수원에서 물이 가는 전체 구역
    //                   (다른 배수지를 만나면 거기서 멈춤 - 그 배수지 구역은 따로)
    //  - down 하류만: 고른 곳에서 아래쪽만
    function trace(kind, from) {
        const R = shown();
        if (!R) return null;
        if (!adj) buildAdj();
        const up = (l) => (R.flow[l] >= 0 ? G.n1[l] : G.n2[l]);
        const dn = (l) => (R.flow[l] >= 0 ? G.n2[l] : G.n1[l]);
        const flowing = (l) => Math.abs(R.flow[l]) >= Q_EPS && live(R, l);
        const startNodes = (dirUp) => {
            if (from.t === 'node') return [from.i];
            const l = from.i;
            if (flowing(l)) { const n = dirUp ? up(l) : dn(l); return n >= 0 ? [n] : []; }
            return [G.n1[l], G.n2[l]].filter(x => x >= 0);
        };
        const goUp = (links, nodes, st) => {
            const src = new Set();
            st.forEach(n => { nodes[n] = 1; });
            while (st.length) {
                const n = st.pop();
                if (!isJ(n)) { src.add(n); continue; }
                for (let k = adj.start[n]; k < adj.start[n + 1]; k++) {
                    const l = adj.lk[k];
                    if (links[l] || !flowing(l) || dn(l) !== n) continue;
                    links[l] = 1;
                    const o = up(l);
                    if (o >= 0 && !nodes[o]) { nodes[o] = 1; st.push(o); }
                }
            }
            return src;
        };
        const goDown = (links, nodes, st, starts) => {
            st.forEach(n => { nodes[n] = 1; });
            while (st.length) {
                const n = st.pop();
                if (!isJ(n) && !starts.has(n)) continue;          // 다른 배수지·정수장에서 멈춤
                for (let k = adj.start[n]; k < adj.start[n + 1]; k++) {
                    const l = adj.lk[k];
                    if (links[l] || !flowing(l) || up(l) !== n) continue;
                    links[l] = 1;
                    const o = dn(l);
                    if (o >= 0 && !nodes[o]) { nodes[o] = 1; st.push(o); }
                }
            }
        };
        let links = new Uint8Array(G.nL), nodes = new Uint8Array(G.nN), sources = [];
        if (kind === 'src') {
            if (from.t === 'link') links[from.i] = 1;
            sources = [...goUp(links, nodes, startNodes(true))];
        } else if (kind === 'down') {
            if (from.t === 'link') links[from.i] = 1;
            const st = startNodes(false);
            goDown(links, nodes, st, new Set(st));
        } else {
            const tl = new Uint8Array(G.nL), tn = new Uint8Array(G.nN);
            const src = from.t === 'node' && !isJ(from.i) ? new Set([from.i]) : goUp(tl, tn, startNodes(true));
            sources = [...src];
            if (src.size) goDown(links, nodes, [...src], src);
            else { const st = startNodes(false); goDown(links, nodes, st, new Set(st)); }
            if (from.t === 'link') links[from.i] = 1; else nodes[from.i] = 1;
        }
        let nL = 0, nN = 0, dem = 0, len = 0;
        for (let i = 0; i < G.nL; i++) if (links[i]) { nL++; len += linkLenM(i); }
        for (let i = 0; i < G.nN; i++) if (nodes[i]) { nN++; if (isJ(i) && R.demand[i] > 0) dem += R.demand[i]; }
        return { kind, from, links, nodes, nL, nN, dem, len, sources: sources.map(i => G.nodeIds[i]) };
    }
    function linkLenM(i) {
        let s = 0;
        const lat = L.CRS.EPSG3857.pointToLatLng(L.point(G.px[G.off[i]], G.py[G.off[i]]), 0).lat;
        const mpu = 40075016.686 * Math.cos(lat * Math.PI / 180) / 256;
        for (let k = G.off[i]; k < G.off[i + 1] - 1; k++) s += Math.hypot(G.px[k + 1] - G.px[k], G.py[k + 1] - G.py[k]);
        return s * mpu;
    }
    function select(kind, from) {
        sel = trace(kind, from);
        const map = mapObj();
        if (map) map.closePopup();
        wantInfo = true;
        renderPanel(); redraw();
        fitSel();
    }
    function recomputeSel() { if (sel) sel = trace(sel.kind, sel.from); }
    function fitSel() {
        const map = mapObj();
        if (!sel || !map) return;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (let i = 0; i < G.nL; i++) if (sel.links[i]) { const b = i * 4; x0 = Math.min(x0, G.bb[b]); y0 = Math.min(y0, G.bb[b + 1]); x1 = Math.max(x1, G.bb[b + 2]); y1 = Math.max(y1, G.bb[b + 3]); }
        if (!isFinite(x0)) return;
        const a = L.CRS.EPSG3857.pointToLatLng(L.point(x0, y0), 0), b = L.CRS.EPSG3857.pointToLatLng(L.point(x1, y1), 0);
        map.fitBounds(L.latLngBounds(a, b), Object.assign(fitPad(50), { maxZoom: 17 }));
    }

    // ───────────────────────── 블록 선택 ─────────────────────────
    function blocksAll() { return ((mm() && mm().gisData && mm().gisData.blocks) || []).filter(b => b.coordinates && b.coordinates.length >= 3); }
    function inPoly(x, y, P) {
        let ins = false;
        for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) {
            const xi = P[i], yi = P[i + 1], xj = P[j], yj = P[j + 1];
            if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) ins = !ins;
        }
        return ins;
    }
    function setBlock(name, fit) {
        if (!name) { blk = null; renderPanel(); redraw(); return; }
        const b = blocksAll().find(o => o.name === name);
        if (!b || !G) return;
        const crs = L.CRS.EPSG3857;
        const P = new Float64Array(b.coordinates.length * 2);
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        b.coordinates.forEach((c, k) => { const pt = crs.latLngToPoint(L.latLng(c[0], c[1]), 0); P[k * 2] = pt.x; P[k * 2 + 1] = pt.y; if (pt.x < x0) x0 = pt.x; if (pt.x > x1) x1 = pt.x; if (pt.y < y0) y0 = pt.y; if (pt.y > y1) y1 = pt.y; });
        const nodeIn = new Uint8Array(G.nN), linkIn = new Uint8Array(G.nL);
        for (let i = 0; i < G.nN; i++) {
            if (!G.nHas[i]) continue;
            const x = G.nx[i], y = G.ny[i];
            if (x < x0 || x > x1 || y < y0 || y > y1) continue;
            if (inPoly(x, y, P)) nodeIn[i] = 1;
        }
        let nN = 0, nL = 0;
        for (let i = 0; i < G.nL; i++) {
            const a = G.n1[i], c = G.n2[i];
            let inside = (a >= 0 && nodeIn[a]) || (c >= 0 && nodeIn[c]);
            if (!inside) {
                const bq = i * 4;
                if (G.bb[bq + 2] < x0 || G.bb[bq] > x1 || G.bb[bq + 3] < y0 || G.bb[bq + 1] > y1) continue;
                const m = G.off[i] + Math.floor((G.off[i + 1] - G.off[i] - 1) / 2);
                if (G.off[i + 1] - G.off[i] >= 2) inside = inPoly((G.px[m] + G.px[m + 1]) / 2, (G.py[m] + G.py[m + 1]) / 2, P);
            }
            if (inside) { linkIn[i] = 1; nL++; }
        }
        for (let i = 0; i < G.nN; i++) if (nodeIn[i]) nN++;
        blk = { name: b.name, poly: P, bb: [x0, y0, x1, y1], nodeIn, linkIn, nN, nL };
        renderPanel(); redraw();
        if (fit) {
            const map = mapObj();
            if (map) map.fitBounds(L.latLngBounds(b.coordinates), Object.assign(fitPad(40), { animate: false }));
        }
    }
    // 지도 맞춤 여백: 왼쪽 레이어 창(--glc-edge)만큼 비킴
    function fitPad(p) {
        let edge = 0;
        try { edge = parseFloat(getComputedStyle(document.querySelector('.main-content')).getPropertyValue('--glc-edge')) || 0; } catch (e) {}
        return { paddingTopLeft: [edge + p, p], paddingBottomRight: [p, p] };
    }
    const inBlkL = (i) => !blk || blk.linkIn[i];
    const inBlkN = (i) => !blk || blk.nodeIn[i];

    // ───────────────────────── 지도 그리기 (캔버스) ─────────────────────────
    const PAD = 0.25;
    const NaLayer = L.Layer.extend({
        onAdd(map) {
            this._c = L.DomUtil.create('canvas', 'na-canvas');
            this._c.style.position = 'absolute';
            this._c.style.pointerEvents = 'none';
            this._c.style.zIndex = '360';
            map.getPanes().overlayPane.appendChild(this._c);
            this._h = () => this.draw();
            this._hs = () => { if (this._c) this._c.style.visibility = 'hidden'; };
            map.on('moveend zoomend resize viewreset', this._h);
            map.on('zoomstart', this._hs);
            this.draw();
        },
        onRemove(map) {
            map.off('moveend zoomend resize viewreset', this._h);
            map.off('zoomstart', this._hs);
            if (this._c && this._c.parentNode) this._c.parentNode.removeChild(this._c);
            this._c = null;
        },
        draw() {
            if (!this._c || !this._map) return;
            const t0 = performance.now();
            drawCanvas(this._map, this._c);
            this._c.style.visibility = '';
            this._ms = performance.now() - t0;
        }
    });

    function drawCanvas(map, c) {
        const size = map.getSize();
        const w = Math.round(size.x * (1 + 2 * PAD)), h = Math.round(size.y * (1 + 2 * PAD));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const tl = map.containerPointToLayerPoint([-size.x * PAD, -size.y * PAD]).round();
        L.DomUtil.setPosition(c, tl);
        if (c.width !== w * dpr || c.height !== h * dpr) { c.width = w * dpr; c.height = h * dpr; c.style.width = w + 'px'; c.style.height = h + 'px'; }
        const ctx = c.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        if (!G || !on) return;
        const z = map.getZoom(), s = Math.pow(2, z);
        const po = map.getPixelOrigin();
        const ox = po.x + tl.x, oy = po.y + tl.y;
        const vx0 = ox / s, vy0 = oy / s, vx1 = (ox + w) / s, vy1 = (oy + h) / s;
        const R = shown();
        const sc = showingScen() && cmp;
        const detail = z >= 15;
        const lw = z >= 18 ? 3 : z >= 16 ? 2.2 : z >= 14 ? 1.6 : 1.1;

        // 보이는 링크 (allVis: 블록과 상관없이, vis: 선택 블록 안만)
        const allVis = [], vis = [];
        for (let i = 0; i < G.nL; i++) {
            const b = i * 4;
            if (G.bb[b + 2] < vx0 || G.bb[b] > vx1 || G.bb[b + 3] < vy0 || G.bb[b + 1] > vy1) continue;
            if (G.off[i + 1] - G.off[i] < 2) continue;
            allVis.push(i);
            if (inBlkL(i)) vis.push(i);
        }
        // 블록을 고르면 블록 밖을 어둡게 가리고 경계를 굵게
        if (blk) {
            const P = blk.poly;
            ctx.beginPath();
            ctx.rect(0, 0, w, h);
            ctx.moveTo(P[0] * s - ox, P[1] * s - oy);
            for (let k = 2; k < P.length; k += 2) ctx.lineTo(P[k] * s - ox, P[k + 1] * s - oy);
            ctx.closePath();
            ctx.fillStyle = 'rgba(15, 23, 42, 0.38)';
            ctx.fill('evenodd');
            ctx.beginPath();
            ctx.moveTo(P[0] * s - ox, P[1] * s - oy);
            for (let k = 2; k < P.length; k += 2) ctx.lineTo(P[k] * s - ox, P[k + 1] * s - oy);
            ctx.closePath();
            ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 5; ctx.stroke();
            ctx.strokeStyle = '#111827'; ctx.lineWidth = 2.5; ctx.setLineDash([10, 6]); ctx.stroke(); ctx.setLineDash([]);
        }
        const path = (list, onGis) => {
            ctx.beginPath();
            for (const i of list) {
                if (onGis && (G.linkTypes[i] === G.enums.pipe || G.linkTypes[i] === G.enums.cv)) {
                    const g = gisOf(i);
                    if (g && g.nc) {        // 맞춘 GIS 관로 위에 그림 (모델 관로가 GIS 와 몇 m 어긋난 곳)
                        const nc = g.nc, k256 = 256 * s;
                        ctx.moveTo(nc[0] * k256 - ox, nc[1] * k256 - oy);
                        for (let k = 2; k + 1 < nc.length; k += 2) ctx.lineTo(nc[k] * k256 - ox, nc[k + 1] * k256 - oy);
                        continue;
                    }
                }
                const a = G.off[i], e = G.off[i + 1];
                ctx.moveTo(G.px[a] * s - ox, G.py[a] * s - oy);
                if (detail) for (let k = a + 1; k < e; k++) ctx.lineTo(G.px[k] * s - ox, G.py[k] * s - oy);
                else ctx.lineTo(G.px[e - 1] * s - ox, G.py[e - 1] * s - oy);
            }
        };
        const stroke = (list, col, width, alpha, dash, onGis) => {
            if (!list.length) return;
            ctx.strokeStyle = col; ctx.lineWidth = width; ctx.globalAlpha = alpha; ctx.setLineDash(dash || []);
            path(list, onGis === undefined ? opt.lines === 'none' : onGis); ctx.stroke();
            ctx.setLineDash([]); ctx.globalAlpha = 1;
        };
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';

        // 1) 모델 관로 선 (기본은 그리지 않음: 기존 GIS 관로 위에 화살표만)
        if (opt.lines !== 'none') {
            const groups = new Map();
            for (const i of vis) {
                let key;
                if (opt.lines === 'vel' && R) { const v = Math.abs(R.velocity[i]); let k = 0; while (k < V_BINS.length - 1 && v >= V_BINS[k].max) k++; key = V_BINS[k].c; }
                else if (opt.lines === 'gisdia') { const g = G.gis[i]; key = !g || g.none ? '#CBD5E1' : (g.dia || 0) >= 300 ? '#DB2777' : (g.dia || 0) >= 150 ? '#1D4ED8' : (g.dia || 0) >= 80 ? '#0EA5E9' : '#7DD3FC'; }
                else key = '#475569';
                let gr = groups.get(key); if (!gr) { gr = []; groups.set(key, gr); } gr.push(i);
            }
            groups.forEach((list, col) => stroke(list, col, lw, 0.85, null, false));
        }
        // 2) 모델 기본 상태에서 닫혀 있는 관로·밸브 (경계 밸브 등): 검정 점선
        const closedNow = [], closedBase = [];
        for (const i of vis) {
            const id = G.linkIds[i];
            if (over.has(id)) { if (over.get(id) === 0) closedNow.push(i); }
            else if (base && base.status[i] <= 0 && G.linkTypes[i] !== G.enums.pump && G.linkTypes[i] !== G.enums.cv) closedBase.push(i);
        }
        if (z >= 14) stroke(closedBase, '#111827', lw * 0.9, 0.7, [3, 4]);
        // 3) GIS 와 구경이 다른 관로 / GIS 에 없는 관로
        if (opt.mismatch && G.gisDone) {
            const diff = [], none = [];
            for (const i of vis) { const g = G.gis[i]; if (!g) continue; if (g.none) none.push(i); else if (g.dia && Math.abs(g.dia - G.dia[i]) >= 1) diff.push(i); }
            stroke(none, '#64748B', lw * 1.6, 0.85, [2, 5]);
            stroke(diff, '#D946EF', lw * 2.2, 0.75);
        }
        // 4) 선택 (급수원·급수구역)
        if (sel) {
            const list = allVis.filter(i => sel.links[i]);   // 급수원·급수구역은 블록 밖까지 다 보여 줌
            const pw = (opt.pkw || 1);
            stroke(list, '#FFFFFF', Math.max(lw * 2.6, 4.5) * pw, 0.85);
            stroke(list, sel.kind === 'src' ? SEL_SRC : SEL_ZONE, Math.max(lw * 1.7, 3) * pw, 0.95);
        }
        // 5) 변화: 방향 바뀐 관로 빨강, 흐름 멈춘 관로 회색 점선
        if (sc) {
            stroke(vis.filter(i => cmp.rev[i] === 2), '#6B7280', lw * 1.8, 0.9, [5, 4]);
            stroke(vis.filter(i => cmp.rev[i] === 1), '#DC2626', lw * 2.4, 0.95);
        }
        // 6) 직접 닫은 관로: 검정 굵게 + ✕ / 직접 연 관로: 초록
        stroke(closedNow, '#111827', lw * 2.4, 1);
        stroke(vis.filter(i => over.get(G.linkIds[i]) === 1), '#16A34A', lw * 2.4, 1);
        ctx.strokeStyle = '#DC2626'; ctx.lineWidth = 2.5;
        closedNow.forEach(i => { const m = midPoint(i, s, ox, oy); if (!m) return; ctx.beginPath(); ctx.moveTo(m[0] - 6, m[1] - 6); ctx.lineTo(m[0] + 6, m[1] + 6); ctx.moveTo(m[0] + 6, m[1] - 6); ctx.lineTo(m[0] - 6, m[1] + 6); ctx.stroke(); });

        // 6-1) 지도에서 누른 대상: 노란 굵은 선 / 노란 원
        if (picked && picked.t === 'link' && G.off[picked.i + 1] - G.off[picked.i] >= 2) {
            const pw = (opt.pkw || 1);
            stroke([picked.i], '#111827', (lw * 2.2 + 2) * pw, 0.45);
            stroke([picked.i], opt.pkc || PICK_COL, lw * 1.6 * pw, 1);
        }
        // 6-2) Shift+클릭으로 고른 여러 관로: 노란 굵은 선 + 번호
        if (multi.length) {
            const pw = (opt.pkw || 1);
            const ml = multi.filter(i => G.off[i + 1] - G.off[i] >= 2);
            stroke(ml, '#111827', (lw * 2.2 + 2) * pw, 0.45);
            stroke(ml, opt.pkc || PICK_COL, lw * 1.6 * pw, 1);
        }
        // 7) 물 방향 화살표: 검정, 방향이 바뀐 관로는 빨강
        if (opt.arrows && R && z >= 14) {
            const minLen = z >= 18 ? 24 : z >= 17 ? 30 : z >= 16 ? 38 : z >= 15 ? 46 : 60;
            const sz = z >= 18 ? 6 : z >= 16 ? 5 : 4;
            const black = new Path2D(), red = new Path2D();
            let n = 0;
            for (const i of vis) {
                if (!live(R, i)) continue;
                const q = R.flow[i];
                if (Math.abs(q) < Q_EPS) continue;
                const isRev = sc && cmp.rev[i] === 1;
                let m = longestSeg(i, s, ox, oy, isRev ? Math.min(minLen, 18) : minLen);
                if (!m) continue;
                // 맞춘 GIS 관로가 있으면 화살표를 그 관로 위(가장 가까운 점, 그 선분 방향)에 올림
                if (G.linkTypes[i] === G.enums.pipe || G.linkTypes[i] === G.enums.cv) {
                    const g = gisOf(i);
                    if (g && !g.none && g.ux !== undefined) m = [g.ax * s - ox, g.ay * s - oy, g.ux, g.uy];
                }
                let ang = Math.atan2(m[3], m[2]);
                if (q < 0) ang += Math.PI;
                const ca = Math.cos(ang), sa = Math.sin(ang);
                const k = isRev ? sz * 1.35 : sz;
                const P = isRev ? red : black;
                P.moveTo(m[0] + ca * k, m[1] + sa * k);
                P.lineTo(m[0] - ca * k - sa * k * 0.75, m[1] - sa * k + ca * k * 0.75);
                P.lineTo(m[0] - ca * k + sa * k * 0.75, m[1] - sa * k - ca * k * 0.75);
                P.closePath();
                if (++n > 8000) break;
            }
            ctx.fillStyle = '#111827'; ctx.fill(black);
            ctx.fillStyle = '#DC2626'; ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1; ctx.stroke(red); ctx.fill(red);
        }

        // 8) 절점 점 + 수압 숫자
        if (opt.nodes && R && z >= 13) {
            const rad = (z >= 18 ? 3.6 : z >= 16 ? 2.8 : z >= 15 ? 2.3 : 1.8) * (opt.ns || 1);
            const byColor = new Map();
            const labels = [];
            for (let i = 0; i < G.nN; i++) {
                if (!G.nHas[i] || !isJ(i) || !inBlkN(i)) continue;
                const x0 = G.nx[i], y0 = G.ny[i];
                if (x0 < vx0 || x0 > vx1 || y0 < vy0 || y0 > vy1) continue;
                let col = NODE_COL;
                const dead = !R.ok[i];
                if (dead) col = '#111827';
                else if (sc) {
                    const d = (base.pressure[i] - scen.pressure[i]) * KGF;
                    col = d >= 1 ? DROP_HI : d >= 0.3 ? DROP_LO : (opt.nodeCol === 'press' ? pCol(R.pressure[i] * KGF) : NODE_COL);
                } else if (opt.nodeCol === 'press') col = pCol(R.pressure[i] * KGF);
                if (sel && sel.nodes[i]) col = sel.kind === 'src' ? SEL_SRC : SEL_ZONE;
                const x = x0 * s - ox, y = y0 * s - oy;
                let g = byColor.get(col); if (!g) { g = []; byColor.set(col, g); } g.push(x, y);
                if (opt.labels && z >= 16) labels.push([x, y, i, dead]);
            }
            byColor.forEach((pts, col) => {
                ctx.fillStyle = col; ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = rad >= 2.5 ? 1 : 0.6;
                ctx.beginPath();
                for (let k = 0; k < pts.length; k += 2) { ctx.moveTo(pts[k] + rad, pts[k + 1]); ctx.arc(pts[k], pts[k + 1], rad, 0, Math.PI * 2); }
                ctx.fill(); ctx.stroke();
            });
            if (labels.length && labels.length < 4000) {
                const fs = (z >= 18 ? 11 : 10) * (opt.ls || 1);
                ctx.font = `700 ${fs}px "Malgun Gothic", sans-serif`;
                ctx.textBaseline = 'middle';
                const used = new Map(); // 격자 색인으로 겹침 검사
                const cell = 40;
                const hitAny = (r) => {
                    const cx0 = Math.floor(r[0] / cell), cx1 = Math.floor((r[0] + r[2]) / cell), cy0 = Math.floor(r[1] / cell), cy1 = Math.floor((r[1] + r[3]) / cell);
                    for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) { const arr = used.get(cx + ',' + cy); if (arr) for (const u of arr) if (r[0] < u[0] + u[2] && r[0] + r[2] > u[0] && r[1] < u[1] + u[3] && r[1] + r[3] > u[1]) return true; }
                    for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) { const k = cx + ',' + cy; let arr = used.get(k); if (!arr) { arr = []; used.set(k, arr); } arr.push(r); }
                    return false;
                };
                labels.forEach(([x, y, i, dead]) => {
                    let t = dead ? '단수' : (R.pressure[i] * KGF).toFixed(1);   // 5.0 처럼 소수 한 자리 고정
                    if (!dead && sc) { const d = (base.pressure[i] - scen.pressure[i]) * KGF; if (Math.abs(d) >= 0.1) t += ` (${d > 0 ? '−' : '+'}${fmt(Math.abs(d), 1)})`; }
                    const tw = t.length * fs * 0.58 + 5;   // measureText 대신 어림 폭 (숫자·기호 위주, 속도)
                    const r = [x + rad + 2, y - fs * 0.75, tw, fs * 1.5];
                    if (hitAny(r)) return;
                    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillRect(r[0], r[1], r[2], r[3]);
                    ctx.fillStyle = dead ? '#111827' : (sc && (base.pressure[i] - scen.pressure[i]) * KGF >= 0.3) ? DROP_HI : '#0F172A';
                    ctx.fillText(t, r[0] + 2.5, y);
                });
            }
        }

        if (picked && picked.t === 'node' && G.nHas[picked.i]) {
            const x = G.nx[picked.i] * s - ox, y = G.ny[picked.i] * s - oy;
            ctx.beginPath(); ctx.arc(x, y, 6 + 3 * (opt.pkw || 1), 0, Math.PI * 2);
            ctx.strokeStyle = '#111827'; ctx.lineWidth = 4; ctx.stroke();
            ctx.strokeStyle = opt.pkc || PICK_COL; ctx.lineWidth = 2.5; ctx.stroke();
        }
        // 9) 관로 라벨: GIS 구경·년도 (줌 17 이상)
        if (opt.pipeLbl && z >= 17) {
            ctx.font = '600 10px "Malgun Gothic", sans-serif';
            ctx.textBaseline = 'middle';
            let n = 0;
            for (const i of vis) {
                if (G.linkTypes[i] !== G.enums.pipe && G.linkTypes[i] !== G.enums.cv) continue;
                const m = longestSeg(i, s, ox, oy, 60);
                if (!m) continue;
                const g = gisOf(i);
                const t = g && !g.none ? `Ø${g.dia || '-'}${g.year ? '·' + g.year : ''}${g.mat ? ' ' + g.mat : ''}` : `모델 Ø${fmt(G.dia[i], 0)}`;
                const diff = g && !g.none && g.dia && Math.abs(g.dia - G.dia[i]) >= 1;
                let ang = Math.atan2(m[3], m[2]);
                if (ang > Math.PI / 2) ang -= Math.PI; else if (ang < -Math.PI / 2) ang += Math.PI;
                ctx.save(); ctx.translate(m[0], m[1]); ctx.rotate(ang);
                const tw = ctx.measureText(t).width;
                ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillRect(-tw / 2 - 2, -15, tw + 4, 11);
                ctx.fillStyle = diff ? '#A21CAF' : g && !g.none ? '#1E3A8A' : '#64748B';
                ctx.fillText(t, -tw / 2, -9.5);
                ctx.restore();
                if (++n > 600) break;
            }
        }

        // 10) 정수장·배수지(탱크): 네모 + 이름
        ctx.font = '800 12px "Malgun Gothic", sans-serif';
        ctx.textBaseline = 'middle';
        for (let i = 0; i < G.nN; i++) {
            if (isJ(i) || !G.nHas[i]) continue;
            const x0 = G.nx[i], y0 = G.ny[i];
            if (x0 < vx0 || x0 > vx1 || y0 < vy0 || y0 > vy1) continue;
            const x = x0 * s - ox, y = y0 * s - oy;
            const t = G.nodeTypes[i];
            const isSel = sel && sel.nodes[i];
            ctx.fillStyle = isSel ? SEL_SRC : t === G.enums.reservoir ? '#0EA5E9' : '#0369A1';
            ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.rect(x - 6, y - 6, 12, 12); ctx.fill(); ctx.stroke();
            if (z >= 12) {
                const name = G.nodeIds[i];
                const tw = ctx.measureText(name).width + 8;
                ctx.fillStyle = 'rgba(3,105,161,0.92)'; ctx.fillRect(x + 9, y - 9, tw, 18);
                ctx.fillStyle = '#FFFFFF'; ctx.fillText(name, x + 13, y);
            }
        }
        // 11) Shift+클릭으로 고른 관로 번호 (맨 위에)
        if (multi.length) {
            ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            multi.forEach((i, k) => {
                const m = midPoint(i, s, ox, oy); if (!m) return;
                ctx.fillStyle = '#111827'; ctx.beginPath(); ctx.arc(m[0], m[1] - 13, 9, 0, Math.PI * 2); ctx.fill();
                ctx.strokeStyle = opt.pkc || PICK_COL; ctx.lineWidth = 2; ctx.stroke();
                ctx.fillStyle = '#FFFFFF'; ctx.fillText(String(k + 1), m[0], m[1] - 12.5);
            });
            ctx.textAlign = 'start';
        }
    }
    const pCol = (p) => (p <= 0 ? P_BINS[0].c : (P_BINS.find(b => p < b.max) || P_BINS[P_BINS.length - 1]).c);
    function midPoint(i, s, ox, oy) {
        const a = G.off[i], e = G.off[i + 1];
        if (e - a < 2) return null;
        const k = a + Math.floor((e - a - 1) / 2);
        return [((G.px[k] + G.px[k + 1]) / 2) * s - ox, ((G.py[k] + G.py[k + 1]) / 2) * s - oy];
    }
    function longestSeg(i, s, ox, oy, min) {
        const a = G.off[i], e = G.off[i + 1];
        let best = -1, bl = 0;
        for (let k = a; k < e - 1; k++) {
            const dx = (G.px[k + 1] - G.px[k]) * s, dy = (G.py[k + 1] - G.py[k]) * s;
            const l = dx * dx + dy * dy;
            if (l > bl) { bl = l; best = k; }
        }
        if (best < 0 || bl < min * min) return null;
        const dx = (G.px[best + 1] - G.px[best]) * s, dy = (G.py[best + 1] - G.py[best]) * s;
        return [(G.px[best] + G.px[best + 1]) / 2 * s - ox, (G.py[best] + G.py[best + 1]) / 2 * s - oy, dx, dy];
    }
    function redraw() { if (layer && layer._map) layer.draw(); }
    function ensureLayer() {
        const map = mapObj();
        if (!map) return;
        if (!layer) layer = new NaLayer();
        if (on && !map.hasLayer(layer)) layer.addTo(map);
        if (!on && map.hasLayer(layer)) map.removeLayer(layer);
    }

    // ───────────────────────── 지도에서 누르기 ─────────────────────────
    function pickAt(latlng, linkOnly) {
        const map = mapObj();
        if (!G || !map) return null;
        const z = map.getZoom(), s = Math.pow(2, z);
        const p = L.CRS.EPSG3857.latLngToPoint(latlng, 0);
        const px = p.x * s, py = p.y * s;
        const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
        const tolN = (touch ? 14 : 8) + 2 * (opt.ns || 1), tolL = touch ? 12 : 7;
        let bn = -1, bd = tolN;
        if (!linkOnly) for (let i = 0; i < G.nN; i++) {
            if (!G.nHas[i]) continue;
            if (isJ(i) && !(opt.nodes && z >= 13)) continue;
            const d = Math.hypot(G.nx[i] * s - px, G.ny[i] * s - py);
            if (d < bd) { bd = d; bn = i; }
        }
        let bl = -1, bdl = tolL;
        const tol0 = tolL / s;
        for (let i = 0; i < G.nL; i++) {
            const b = i * 4;
            if (p.x < G.bb[b] - tol0 || p.x > G.bb[b + 2] + tol0 || p.y < G.bb[b + 1] - tol0 || p.y > G.bb[b + 3] + tol0) continue;
            for (let k = G.off[i]; k < G.off[i + 1] - 1; k++) {
                const d = segDist(px, py, G.px[k] * s, G.py[k] * s, G.px[k + 1] * s, G.py[k + 1] * s);
                if (d < bdl) { bdl = d; bl = i; }
            }
        }
        if (bn >= 0 && (bl < 0 || bd <= bdl + 2)) return { t: 'node', i: bn };
        if (bl >= 0) return { t: 'link', i: bl };
        return null;
    }
    function segDist(px, py, ax, ay, bx, by) {
        const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
        const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l2)) : 0;
        return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
    }

    function onMapClick(e) {
        if (!on) return false;
        if (!G) return true;
        if (e.originalEvent && e.originalEvent.shiftKey) {   // Shift+클릭: 여러 관로 고르기 (다시 누르면 뺌)
            const hit = pickAt(e.latlng, true);
            if (hit) {
                if (!multi.length && picked && picked.t === 'link' && picked.i !== hit.i) multi.push(picked.i);
                toggleMulti(hit.i);
                picked = null;
                wantInfo = true; renderInfo(); redraw();
            }
            return true;
        }
        if (opt.quick) {                              // 바로 열기·닫기 모드
            const hit = pickAt(e.latlng, true);
            if (hit) toggleLink(hit.i);
            return true;
        }
        const hit = pickAt(e.latlng);
        if (hit) { showInfo(hit); return true; }
        // 빈 곳: 그 지점의 블록을 고름 (지도는 움직이지 않음)
        if (mm() && typeof mm().findContainingBlock === 'function') {
            const b = mm().findContainingBlock(e.latlng.lat, e.latlng.lng);
            const name = b && (typeof b === 'string' ? b : b.name);
            if (name && (!blk || blk.name !== name)) setBlock(name, false);
        }
        return true;
    }

    function linkKind(i) {
        const t = G.linkTypes[i];
        if (t === G.enums.pump) return '펌프';
        if (t === G.enums.pipe) return '관로';
        if (t === G.enums.cv) return '관로(역류방지)';
        const v = model.vinfo[G.linkIds[i]];
        return v ? `밸브 ${v[0]}` : '밸브';
    }
    // 지도에서 누른 절점·관로 → 오른쪽 정보창
    function showInfo(hit) {
        picked = hit;
        wantInfo = true;
        renderInfo();
        redraw();
    }

    // ───────────────────────── 오른쪽 정보창 (3.관망도 상세창 자리) ─────────────────────────
    function pickedHtml() {
        if (!picked || !G) return '';
        const hit = picked;
        const rows = [];
        const R = shown();
        const both = scen && base;
        const pv = (X, i) => (!X.ok[i] ? '<b style="color:#B91C1C">단수(수원과 끊김)</b>' : `<b>${fmt(X.pressure[i] * KGF, 2)}</b> kgf/cm²`);
        let title = '', btns = '';
        if (hit.t === 'node') {
            const i = hit.i;
            const tp = isJ(i) ? '절점' : G.nodeTypes[i] === G.enums.tank ? '배수지(탱크)' : '정수장·수원';
            title = `${tp} ${G.nodeIds[i]}`;
            const tag = model.tags && model.tags[G.nodeIds[i]];
            if (tag) rows.push(['이름', esc(tag)]);
            rows.push(['표고', `${fmt(G.elev[i], 1)} m`]);
            if (base) {
                rows.push(['예상 수압', both ? `${pv(base, i)} → ${pv(scen, i)} <small>(변경 후)</small>` : pv(base, i)]);
                rows.push(['수두', `${base.ok[i] ? fmt(base.head[i], 1) + ' m' : '-'}${both ? ` → ${scen.ok[i] ? fmt(scen.head[i], 1) + ' m' : '-'}` : ''}`]);
                if (isJ(i)) rows.push(['수요량', `${fmt(base.demand[i], 2)} m³/일`]);
            }
            // 이 절점에 붙은 관로 (짧아서 누르기 어려운 관로·밸브도 여기서 열고 닫음)
            if (!adj) buildAdj();
            const att = [];
            for (let k = adj.start[i]; k < adj.start[i + 1]; k++) att.push(adj.lk[k]);
            if (att.length) rows.push(['연결 관로', att.slice(0, 10).map(l => `<div class="na-att">${esc(linkKind(l))} ${esc(G.linkIds[l])} <small>Ø${fmt(G.dia[l], 0)} · ${linkLenM(l) < 10 ? fmt(linkLenM(l), 1) + 'm' : fmt(linkLenM(l), 0) + 'm'}</small>${cmp && cmp.rev[l] === 1 && showingScen() ? ' <b style="color:#DC2626">방향 바뀜</b>' : ''} <button type="button" class="na-att-btn ${isOpen(l) ? '' : 'open'}" data-tog="${l}">${isOpen(l) ? '닫기' : '열기'}</button></div>`).join('')]);
        } else {
            const i = hit.i, id = G.linkIds[i];
            title = `${linkKind(i)} ${id}`;
            const v = model.vinfo[id];
            if (v) rows.push(['설정', `${esc(v[0])} ${esc(v[1])}${v[3] ? ` · ${esc(v[3])}` : ''}`]);
            const g = (G.linkTypes[i] === G.enums.pipe || G.linkTypes[i] === G.enums.cv) ? gisOf(i) : null;
            const gd = g && !g.none ? g.dia : null;
            rows.push(['구경', `모델 Ø${fmt(G.dia[i], 0)}${gd ? ` · GIS Ø${gd}${Math.abs(gd - G.dia[i]) >= 1 ? ' <b style="color:#A21CAF">(다름)</b>' : ''}` : ''}`]);
            if (g && !g.none) rows.push(['GIS 관로', `${esc(g.id)} · ${g.year ? g.year + '년' : '년도 미상'}${g.mat ? ' · ' + esc(g.mat) : ''} <small>(${fmt(g.d, 1)}m${g.same && g.d > GIS_TOL ? ', 구경이 같아 먼 것도 맞춤' : ''})</small>`]);
            else if (g && g.none) rows.push(['GIS 관로', `<span style="color:#64748B">맞는 GIS 관로 없음 (모델에만 있는 관로)</span>`]);
            rows.push(['길이', `${fmt(linkLenM(i), 1)} m`]);
            if (R) {
                const dir = (X, k) => (!live(X, k) || Math.abs(X.flow[k]) < Q_EPS ? '흐름 없음' : X.flow[k] > 0 ? `${esc(model.links[id][0])} → ${esc(model.links[id][1])}` : `${esc(model.links[id][1])} → ${esc(model.links[id][0])}`);
                rows.push(['상태', isOpen(i) ? '열림' : '<b>닫힘</b>' + (over.has(id) ? ' (직접 닫음)' : ' (모델 기본)')]);
                rows.push(['유량', `${fmt(live(base, i) ? Math.abs(base.flow[i]) : 0, 1)} m³/일` + (both ? ` → ${fmt(live(scen, i) ? Math.abs(scen.flow[i]) : 0, 1)}` : '')]);
                rows.push(['유속', `${fmt(live(base, i) ? Math.abs(base.velocity[i]) : 0, 2)} m/s` + (both ? ` → ${fmt(live(scen, i) ? Math.abs(scen.velocity[i]) : 0, 2)}` : '')]);
                rows.push(['방향', dir(base, i) + (both ? `<br>변경 후: ${dir(scen, i)}${cmp && cmp.rev[i] === 1 ? ' <b style="color:#DC2626">(바뀜)</b>' : ''}` : '')]);
            }
            btns += `<button type="button" class="na-pop-btn ${isOpen(i) ? '' : 'open'}" data-tog="${i}">${isOpen(i) ? '닫기 (차단)' : '열기 (개방)'}</button>`;
        }
        btns += `<button type="button" class="na-pop-btn sub" data-sel="src">급수원 선택</button><button type="button" class="na-pop-btn sub" data-sel="zone">급수구역 선택</button><button type="button" class="na-pop-btn sub" data-sel="down" title="이 지점에서 아래쪽으로 물이 가는 곳만">하류만</button>`;
        return `<div class="na-card pick"><h4><i class="fa-solid fa-location-dot" style="color:#CA8A04"></i> ${esc(title)}<button type="button" class="na-x" data-unpick title="선택 해제 (Esc)">✕</button></h4>
            <table>${rows.map(r => `<tr><th>${r[0]}</th><td>${r[1]}</td></tr>`).join('')}</table><div class="na-btns">${btns}</div></div>`;
    }
    function multiHtml() {
        if (!multi.length || !G) return '';
        const showC = cmp && showingScen();
        const nClosed = multi.filter(i => !isOpen(i)).length;
        const nOver = multi.filter(i => over.has(G.linkIds[i])).length;
        const rows = multi.map((i, k) => {
            const id = G.linkIds[i], len = linkLenM(i);
            const st = isOpen(i) ? '<span class="na-mst">열림</span>' : `<span class="na-mst cl">닫힘${over.has(id) ? '' : '·기본'}</span>`;
            return `<div class="na-att na-mrow"><b class="na-mno">${k + 1}</b>${esc(linkKind(i))} ${esc(id)} <small>Ø${fmt(G.dia[i], 0)} · ${len < 10 ? fmt(len, 1) : fmt(len, 0)}m</small>${showC && cmp.rev[i] === 1 ? ' <b style="color:#DC2626">방향 바뀜</b>' : ''}${st}<button type="button" class="na-att-btn ${isOpen(i) ? '' : 'open'}" data-tog="${i}">${isOpen(i) ? '닫기' : '열기'}</button><button type="button" class="na-mx" data-mdel="${i}" title="선택에서 빼기">✕</button></div>`;
        }).join('');
        return `<div class="na-card pick na-multi"><h4><i class="fa-solid fa-layer-group" style="color:#CA8A04"></i> 선택한 관로 ${multi.length}개 <small>닫힘 ${nClosed}</small><button type="button" class="na-x" data-mclear title="선택 해제 (Esc)">✕</button></h4>
            <div class="na-mlist">${rows}</div>
            <div class="na-btns"><button type="button" class="na-pop-btn" data-mset="0">모두 닫기 (차단)</button><button type="button" class="na-pop-btn open" data-mset="1">모두 열기 (개방)</button>${nOver ? `<button type="button" class="na-pop-btn sub" data-mset="reset" title="고른 관로만 모델 기본 상태로">원래대로</button>` : ''}<button type="button" class="na-pop-btn sub" data-mfit>보이게 이동</button></div>
            ${help('Shift 를 누른 채 관로를 누르면 더하고, 다시 누르면 뺍니다. [모두 닫기]·[모두 열기]는 고른 관로를 한꺼번에 바꾸고 한 번만 해석해, 아래 \'열기·닫기 결과\'에 합친 변화(방향 바뀐 관로·수압 저하·단수)가 나옵니다.')}
        </div>`;
    }
    function fitMulti() {
        const map = mapObj(); if (!map || !multi.length) return;
        let b = null;
        for (const i of multi) for (let k = G.off[i]; k < G.off[i + 1]; k++) {
            const ll = L.CRS.EPSG3857.pointToLatLng(L.point(G.px[k], G.py[k]), 0);
            b = b ? b.extend(ll) : L.latLngBounds(ll, ll);
        }
        if (b) map.fitBounds(b, Object.assign(fitPad(60), { maxZoom: 18 }));
    }
    function statsHtml() {
        if (!base || !G) return '';
        const R = shown();
        let n = 0, sum = 0, low = 0, dry = 0, hi = 0;
        for (let i = 0; i < G.nN; i++) {
            if (!isJ(i) || !inBlkN(i)) continue;
            if (!R.ok[i]) { dry++; continue; }
            const p = R.pressure[i] * KGF;
            n++; sum += p;
            if (p <= 0) dry++; else if (p < 1.5) low++; else if (p >= 7.1) hi++;
        }
        return `<div class="na-card"><h4><i class="fa-solid fa-gauge-high" style="color:#0284C7"></i> 수압 현황 <small>${blk ? esc(blk.name) + ' 안 · ' : '김해 전체 · '}${showingScen() ? '변경 후' : '기본 상태'}</small></h4>
            <div class="na-stats">
                <div><span>절점</span><b>${fmt(n + dry, 0)}</b></div>
                <div><span>평균 수압</span><b>${fmt(sum / (n || 1), 2)}</b></div>
                <div class="${low ? 'warn' : ''}"><span>1.5 미만</span><b>${fmt(low, 0)}</b></div>
                <div class="${dry ? 'bad' : ''}"><span>0·단수</span><b>${fmt(dry, 0)}</b></div>
                <div><span>7.1 이상</span><b>${fmt(hi, 0)}</b></div>
            </div></div>`;
    }
    function cmpHtml() {
        if (!cmp || !scen) return '';
        const cL = (arr) => (blk ? arr.filter(i => blk.linkIn[i]).length : arr.length);
        let isoN = 0;
        if (blk) { for (let i = 0; i < G.nN; i++) if (cmp.isoArr[i] && blk.nodeIn[i]) isoN++; } else isoN = cmp.iso;
        const dropN = blk ? cmp.drops.filter(([i]) => blk.nodeIn[i]).length : cmp.drops.length;
        return `<div class="na-card na-cmp"><h4><i class="fa-solid fa-arrows-rotate" style="color:#DC2626"></i> 열기·닫기 결과 <small>${blk ? esc(blk.name) + ' 안 개수' : '김해 전체'}</small></h4>
            <div class="na-closed">${[...over.entries()].map(([id, v]) => { const i = G.linkIdx.get(id); return `<span class="na-chip ${v ? 'open' : ''}">${v ? '열림' : '닫힘'} · ${esc(i !== undefined ? linkKind(i) : '')} ${esc(id)}<button type="button" data-unover="${esc(id)}" title="원래대로">✕</button></span>`; }).join('')}</div>
            <div class="na-view"><button type="button" data-view="base" class="${opt.view === 'base' ? 'on' : ''}">기본 상태</button><button type="button" data-view="scen" class="${opt.view !== 'base' ? 'on' : ''}">변경 후</button></div>
            <div class="na-cmp-row"><span><i class="na-ln" style="background:#DC2626"></i>방향 바뀐 관로</span><b>${fmt(cL(cmp.reversed), 0)}</b><button type="button" class="na-go" data-go="rev" title="보이게 이동"><i class="fa-solid fa-location-crosshairs"></i></button></div>
            <div class="na-cmp-row"><span><i class="na-ln dash" style="border-color:#6B7280"></i>흐름 멈춘 관로</span><b>${fmt(cL(cmp.stopped), 0)}</b><button type="button" class="na-go" data-go="stop"><i class="fa-solid fa-location-crosshairs"></i></button></div>
            <div class="na-cmp-row"><span>새로 흐르기 시작한 관로</span><b>${fmt(cL(cmp.started), 0)}</b></div>
            <div class="na-cmp-row"><span><i class="na-dot" style="background:${DROP_HI}"></i>수압 0.3 이상 떨어진 절점</span><b>${fmt(dropN, 0)}</b><button type="button" class="na-go" data-go="drop"><i class="fa-solid fa-location-crosshairs"></i></button></div>
            <div class="na-cmp-row ${cmp.low ? 'warn' : ''}"><span>새로 1.5 미만이 된 절점</span><b>${fmt(cmp.low, 0)}</b></div>
            <div class="na-cmp-row ${isoN ? 'bad' : ''}"><span><i class="na-dot" style="background:#111827"></i>단수 절점 (EPANET: 수원과 끊김)</span><b>${fmt(isoN, 0)}</b><button type="button" class="na-go" data-go="iso"><i class="fa-solid fa-location-crosshairs"></i></button></div>
            ${scen.miss && scen.miss.length ? `<div class="na-warn">모델에서 못 찾은 링크: ${esc(scen.miss.join(', '))}</div>` : ''}
            <div class="na-row"><button type="button" class="na-btn" data-clear-over><i class="fa-solid fa-rotate-left"></i> 모두 원래대로</button></div>
        </div>`;
    }
    function selHtml() {
        if (!sel) return '';
        const nm = sel.from.t === 'node' ? `절점 ${G.nodeIds[sel.from.i]}` : `${linkKind(sel.from.i)} ${G.linkIds[sel.from.i]}`;
        return `<div class="na-card na-selbox ${sel.kind}">
            <div class="na-sel-h"><b>${{ src: '급수원 선택', zone: '급수구역 선택', down: '하류만 선택' }[sel.kind]}</b> <small>${esc(nm)} 기준</small><button type="button" data-selclear title="선택 해제 (Esc)">✕</button></div>
            <div class="na-sel-g"><span>관로</span><b>${fmt(sel.nL, 0)}개 · ${fmt(sel.len / 1000, 2)}km</b><span>절점</span><b>${fmt(sel.nN, 0)}개</b>
            ${sel.kind !== 'src' ? `<span>수요량 합</span><b>${fmt(sel.dem, 0)} m³/일</b>` : ''}
            ${sel.kind !== 'down' ? `<span>급수원</span><b>${sel.sources.length ? esc(sel.sources.join(', ')) : '찾지 못함'}</b>` : ''}</div>
            <div class="na-view na-sel-kinds">${['src', 'zone', 'down'].map(k => `<button type="button" data-selk="${k}" class="${sel.kind === k ? 'on' : ''}">${{ src: '급수원', zone: '급수구역(전체)', down: '하류만' }[k]}</button>`).join('')}</div>
            <div class="na-row"><button type="button" class="na-btn" data-selfit><i class="fa-solid fa-location-crosshairs"></i> 보이게 이동</button></div>
            ${help(`${{ src: '고른 곳까지 물이 흘러오는 관로를 거슬러 올라가 정수장·배수지까지 표시합니다.', zone: '고른 곳에 물을 대는 정수장·배수지를 찾아, 그곳에서 물이 가는 전체 구역을 표시합니다 (다른 배수지를 만나면 거기서 멈춤).', down: '고른 곳에서 아래쪽으로 물이 가는 관로·절점만 표시합니다.' }[sel.kind]} 지금 보이는 결과(${showingScen() ? '변경 후' : '기본 상태'})의 물 방향 기준입니다.`)}
        </div>`;
    }
    function renderInfo() {
        const c = $('facilityDetailContent');
        if (!c || !on) return;
        const open = wantInfo;
        wantInfo = false;
        if (!open && c.dataset.owner !== 'na') return;      // 다른 화면이 쓰는 중이면 건드리지 않음
        c.dataset.owner = 'na';
        const body = multiHtml() + pickedHtml() + selHtml() + cmpHtml() + statsHtml();
        c.innerHTML = `<div class="na-info">${body || '<div class="na-empty">지도에서 관로나 절점을 누르면 여기에 정보가 나옵니다.<br>관로를 닫거나 열면 물 방향이 바뀐 관로와 수압 변화가 여기에 정리됩니다.</div>'}</div>`;
        bindInfo(c);
        if (open) {
            if (typeof window.switchTab === 'function') window.switchTab('surveyTab');
            if (typeof window.openSidePanel === 'function') window.openSidePanel();
            const t = $('sidePanelMainTitle');
            if (t) { if (!t.dataset.naOld) t.dataset.naOld = t.textContent; t.textContent = '관망해석 결과'; }
        }
    }
    function bindInfo(c) {
        const map = mapObj();
        c.querySelectorAll('[data-tog]').forEach(tb => { tb.onclick = () => { if (map) map.closePopup(); toggleLink(+tb.dataset.tog); }; });
        c.querySelectorAll('[data-sel]').forEach(b => b.onclick = () => { if (picked) select(b.dataset.sel, picked); });
        const up = c.querySelector('[data-unpick]');
        if (up) up.onclick = () => { picked = null; renderInfo(); redraw(); };
        c.querySelectorAll('[data-mdel]').forEach(b => b.onclick = () => { toggleMulti(+b.dataset.mdel); renderInfo(); redraw(); });
        const mc = c.querySelector('[data-mclear]');
        if (mc) mc.onclick = () => { multi = []; renderInfo(); redraw(); };
        c.querySelectorAll('[data-mset]').forEach(b => b.onclick = () => { if (map) map.closePopup(); const v = b.dataset.mset; setLinks(multi.slice(), v === 'reset' ? null : +v); });
        const mf = c.querySelector('[data-mfit]');
        if (mf) mf.onclick = fitMulti;
        c.querySelectorAll('[data-unover]').forEach(b => b.onclick = () => { over.delete(b.dataset.unover); wantInfo = true; run(); });
        const co = c.querySelector('[data-clear-over]');
        if (co) co.onclick = () => { over.clear(); wantInfo = true; run(); };
        c.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { opt.view = b.dataset.view; recomputeSel(); renderPanel(); redraw(); });
        c.querySelectorAll('[data-go]').forEach(b => b.onclick = () => goTo(b.dataset.go));
        const sc = c.querySelector('[data-selclear]');
        if (sc) sc.onclick = () => { sel = null; renderPanel(); redraw(); };
        const sf = c.querySelector('[data-selfit]');
        if (sf) sf.onclick = fitSel;
        c.querySelectorAll('[data-selk]').forEach(b => b.onclick = () => select(b.dataset.selk, sel.from));
    }
    // Esc: 한 단계씩 (누른 대상 → 급수원·급수구역 선택 → 정보창 → 바로 열기·닫기 → 블록)
    function escKey() {
        const sp = $('sidePanel'), c = $('facilityDetailContent');
        const panelOpen = sp && !sp.classList.contains('collapsed') && c && c.dataset.owner === 'na';
        if (multi.length) { multi = []; renderInfo(); redraw(); return true; }
        if (picked) {
            picked = null; renderInfo(); redraw();
            if (!sel && !cmp && panelOpen && typeof window.closeSidePanel === 'function') window.closeSidePanel();
            return true;
        }
        if (sel) { sel = null; renderPanel(); redraw(); return true; }
        if (panelOpen) { window.closeSidePanel(); return true; }
        if (opt.quick) { opt.quick = false; saveOpt(); renderPanel(); return true; }
        if (blk) { setBlock('', false); return true; }
        return false;
    }

    // ───────────────────────── 왼쪽 레이어 창 ─────────────────────────
    function setStatus(t, k) { statusMsg = t; statusKind = k || ''; const el = $('naStatus'); if (el) { el.textContent = t; el.className = 'na-status ' + statusKind; } }
    function legendHtml() {
        const sc = showingScen() && cmp;
        return `<div class="na-legend">
            <div><i class="na-arr"></i>물 방향 (검정 화살표)</div>
            ${sc ? `<div><i class="na-arr red"></i><i class="na-ln" style="background:#DC2626"></i>방향이 바뀐 관로</div>
            <div><i class="na-ln dash" style="border-color:#6B7280"></i>흐름이 멈춘 관로</div>
            <div><i class="na-dot" style="background:${DROP_LO}"></i><i class="na-dot" style="background:${DROP_HI}"></i>수압 0.3 / 1 kgf/cm² 이상 떨어짐</div>` : ''}
            ${opt.nodeCol === 'press' ? `<div class="na-lg-h">절점 예상 수압 (kgf/cm², 숫자는 줌 16 이상)</div>${P_BINS.slice().reverse().map(b => `<div class="na-sub"><i class="na-dot" style="background:${b.c}"></i>${b.t}</div>`).join('')}` : `<div><i class="na-dot" style="background:${NODE_COL}"></i>절점 (숫자 = 예상 수압 kgf/cm², 줌 16 이상)</div>`}
            <div><i class="na-dot" style="background:#111827"></i>단수 (EPANET 이 수원과 끊겼다고 본 절점)</div>
            <div><i class="na-ln" style="background:#111827;height:4px"></i>직접 닫은 관로 · <i class="na-ln" style="background:#16A34A;height:4px"></i>직접 연 관로</div>
            <div><i class="na-ln dash" style="border-color:#111827"></i>모델에서 원래 닫힌 관로·밸브</div>
            <div><i class="na-ln" style="background:${opt.pkc || PICK_COL};height:4px"></i>누른 대상 (오른쪽 정보창)</div>
            ${sel ? `<div><i class="na-ln" style="background:${sel.kind === 'src' ? SEL_SRC : SEL_ZONE};height:4px"></i>${{ src: '급수원 선택', zone: '급수구역 선택', down: '하류만 선택' }[sel.kind]}</div>` : ''}
            ${opt.mismatch ? `<div><i class="na-ln" style="background:#D946EF;height:4px"></i>GIS와 구경이 다른 관로</div><div><i class="na-ln dash" style="border-color:#64748B"></i>GIS에 없는 관로 (모델에만)</div>` : ''}
            <div><i class="na-sq"></i>정수장·배수지</div>
        </div>`;
    }
    function gisHtml() {
        if (!G) return '';
        const st = G.gisStat;
        return `<div class="na-gis">${st ? `모델 관로 ${fmt(st.mt + st.none, 0)}개 중 GIS 관로와 맞은 것 <b>${fmt(st.mt, 0)}</b> (그중 구경이 같아 6~15m 떨어져도 맞춘 것 ${fmt(st.far, 0)}), 구경 다른 것 <b style="color:#A21CAF">${fmt(st.diff, 0)}</b>, GIS에 없는 것 <b>${fmt(st.none, 0)}</b>` : 'GIS 관로와 맞추는 중…'}</div>`;
    }
    // 설명은 ⓘ 를 눌러야 펼쳐짐
    const help = (txt) => `<details class="na-help"><summary title="설명 보기"><i class="fa-solid fa-circle-info"></i></summary><div class="na-help-body">${txt}</div></details>`;
    function renderPanel() {
        const box = $('naSection');
        if (!box) return;
        if (!on) { box.innerHTML = ''; return; }
        const netOpen = document.body.classList.contains('nm-net-open');
        const st = G && G.gisStat;
        box.innerHTML = `
            <div class="na-head">
                <div class="na-h"><b><i class="fa-solid fa-diagram-project" style="color:#0284C7"></i> 관망해석</b>${help(`${model ? `${esc(model.src)} · 절점 ${fmt(model.counts.JUNCTIONS, 0)} · 관로 ${fmt(model.counts.PIPES, 0)} · 모델 ${esc(model.at)}<br>` : ''}EPANET(epanet-js 0.9.0) 정상류 해석. 수압 = 수두 10m → 1 kgf/cm².<br>지도에서 관로·절점을 누르면 오른쪽 정보창에 정보와 [닫기/열기]·[급수원]·[급수구역]이 나옵니다. 바꾸면 바로 다시 해석해 물 방향이 바뀐 관로를 빨강으로 보여 줍니다.<br>Esc: 누른 대상 → 급수구역 선택 → 정보창 → 블록 순서로 하나씩 닫음.`)}</div>
                <div id="naStatus" class="na-status ${statusKind}">${esc(statusMsg || '해석 실행을 누르세요')}</div>
                <button type="button" class="na-btn primary" id="naRun" ${busy ? 'disabled' : ''}><i class="fa-solid ${busy ? 'fa-spinner fa-spin' : 'fa-play'}"></i> ${base ? '다시 해석' : '해석 실행'}</button>
            </div>
            <div class="na-blk">
                <select id="naBlock" class="na-blk-sel" title="블록을 고르면 그 블록 안만 보여 줌 (지도 빈 곳을 눌러도 됨)"><option value="">김해 전체</option>${blocksAll().map(b => b.name).sort((a, c) => a.localeCompare(c, 'ko')).map(n => `<option ${blk && blk.name === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
                ${blk ? `<button type="button" class="na-btn" id="naBlockClear" title="김해 전체 보기">전체</button>` : ''}
            </div>
            <div class="glc-section-heading na-h">관로 열기·닫기${help('관로나 절점을 누르고 오른쪽 정보창의 [닫기]/[열기]를 누르면 바로 다시 해석합니다. [바로 열기·닫기]를 켜면 관로를 누르는 즉시 바뀝니다. 결과(방향 바뀐 관로·수압 변화·단수)는 오른쪽 정보창에 나옵니다.')}</div>
            <div class="na-close">
                <label class="na-quick"><input type="checkbox" data-opt="quick" ${opt.quick ? 'checked' : ''}> 바로 열기·닫기</label>
                ${over.size ? `<div class="na-row"><span class="na-cnt">${over.size}곳 바꿈</span><button type="button" class="na-btn" id="naShowInfo" title="오른쪽 정보창 열기"><i class="fa-solid fa-table-list"></i> 결과</button></div>
                <div class="na-view"><button type="button" data-view="base" class="${opt.view === 'base' ? 'on' : ''}">기본 상태</button><button type="button" data-view="scen" class="${opt.view !== 'base' ? 'on' : ''}">변경 후</button></div>` : ''}
            </div>
            <div class="glc-section-heading na-h">표시${help('화살표는 줌 14 이상, 절점 점은 줌 13 이상, 수압 숫자는 줌 16 이상에서 보입니다. 슬라이더는 두 번 누르면 100%로 돌아갑니다. [모델 관로 선]을 \'안 그림\'으로 두면 관망도(GIS) 관로 위에 화살표와 강조 선을 올립니다.')}</div>
            <div class="na-opts">
                <label><input type="checkbox" data-opt="arrows" ${opt.arrows ? 'checked' : ''}> 물 방향 화살표</label>
                <label><input type="checkbox" data-opt="nodes" ${opt.nodes ? 'checked' : ''}> 절점 점</label>
                <label class="na-rng">절점 크기 <input type="range" id="naNs" min="0.5" max="3" step="0.1" value="${opt.ns || 1}"><em>${Math.round((opt.ns || 1) * 100)}%</em></label>
                <label><input type="checkbox" data-opt="labels" ${opt.labels ? 'checked' : ''}> 절점 수압 숫자</label>
                <label class="na-rng">라벨 크기 <input type="range" id="naLs" min="0.6" max="2.2" step="0.05" value="${opt.ls || 1}"><em>${Math.round((opt.ls || 1) * 100)}%</em></label>
                <label class="na-rng">선택 두께 <input type="range" id="naPkw" min="0.3" max="3" step="0.1" value="${opt.pkw || 1}"><em>${Math.round((opt.pkw || 1) * 100)}%</em></label>
                <label class="na-sel">선택 색 <input type="color" id="naPkc" value="${esc(opt.pkc || PICK_COL)}" title="누른 관로·절점 강조 색"><button type="button" class="na-mini" id="naPkcReset" title="기본 색으로">기본</button></label>
                <label class="na-sel">절점 색 <select data-opt="nodeCol"><option value="one" ${opt.nodeCol === 'one' ? 'selected' : ''}>한 가지 색</option><option value="press" ${opt.nodeCol === 'press' ? 'selected' : ''}>수압 구간별</option></select></label>
                <label class="na-sel">모델 관로 선 <select data-opt="lines"><option value="none" ${opt.lines === 'none' ? 'selected' : ''}>안 그림</option><option value="plain" ${opt.lines === 'plain' ? 'selected' : ''}>회색</option><option value="vel" ${opt.lines === 'vel' ? 'selected' : ''}>유속별 색</option><option value="gisdia" ${opt.lines === 'gisdia' ? 'selected' : ''}>GIS 구경별 색</option></select></label>
                <label><input type="checkbox" data-opt="dimGis" ${opt.dimGis ? 'checked' : ''}> GIS 관망 흐리게</label>
            </div>
            <details class="na-fold" ${opt.legendOpen === false ? '' : 'open'} id="naLegendFold"><summary class="glc-section-heading">범례</summary>${legendHtml()}</details>
            <div class="glc-section-heading na-h">모델 ↔ GIS 관망${help(`모델(inp) 관로마다 가까운 관망도 관로를 찾아 구경·년도·관종을 붙입니다. 구경이 같은 관로를 먼저 찾습니다(같으면 15m, 다르면 6m 안). 해석은 모델 구경 그대로 합니다.${st ? `<br>모델 관로 ${fmt(st.mt + st.none, 0)}개 중 맞음 ${fmt(st.mt, 0)} (구경이 같아 6~15m 떨어져도 맞춘 것 ${fmt(st.far, 0)}) · 구경 다름 ${fmt(st.diff, 0)} · GIS에 없음 ${fmt(st.none, 0)}` : ''}`)}</div>
            <div class="na-opts">
                <label><input type="checkbox" data-opt="mismatch" ${opt.mismatch ? 'checked' : ''}> 구경 다른·GIS에 없는 관로</label>
                <label><input type="checkbox" data-opt="pipeLbl" ${opt.pipeLbl ? 'checked' : ''}> 관로 라벨 (GIS 구경·년도)</label>
            </div>
            ${base && (base.rpt || (scen && scen.rpt)) ? `<details class="na-rpt"><summary>엔진 메시지</summary><pre>${esc(base.rpt || '')}${scen && scen.rpt ? '\n--- 변경 후 ---\n' + esc(scen.rpt) : ''}</pre></details>` : ''}
            <button type="button" class="nm-layers-toggle na-netbtn ${netOpen ? 'on' : ''}" id="naNetToggle"><i class="fa-solid fa-layer-group"></i> 관망 레이어 ${netOpen ? '닫기' : '열기'} <i class="fa-solid fa-chevron-${netOpen ? 'left' : 'right'}"></i></button>`;
        bindPanel(box);
        renderInfo();
    }
    function bindPanel(box) {
        const q = (s) => box.querySelector(s);
        if (q('#naRun')) q('#naRun').onclick = () => { base = null; scenKey = ''; run(); };
        box.querySelectorAll('input[type=checkbox][data-opt]').forEach(c => c.onchange = () => { opt[c.dataset.opt] = c.checked; saveOpt(); applyDim(); renderPanel(); redraw(); });
        box.querySelectorAll('select[data-opt]').forEach(c => c.onchange = () => { opt[c.dataset.opt] = c.value; saveOpt(); renderPanel(); redraw(); });
        // 슬라이더: 절점 크기(ns)·라벨 크기(ls), 두 번 누르면 100%
        [['#naNs', 'ns'], ['#naLs', 'ls'], ['#naPkw', 'pkw']].forEach(([sel, key]) => {
            const r = q(sel);
            if (!r) return;
            r.oninput = () => { opt[key] = +r.value; r.nextElementSibling.textContent = Math.round(opt[key] * 100) + '%'; redraw(); };
            r.onchange = saveOpt;
            r.ondblclick = () => { opt[key] = 1; saveOpt(); renderPanel(); redraw(); };
        });
        box.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { opt.view = b.dataset.view; recomputeSel(); renderPanel(); redraw(); });
        if (q('#naShowInfo')) q('#naShowInfo').onclick = () => { wantInfo = true; renderInfo(); };
        const pc = q('#naPkc');
        if (pc) { pc.oninput = () => { opt.pkc = pc.value; redraw(); }; pc.onchange = () => { saveOpt(); renderPanel(); }; }
        if (q('#naPkcReset')) q('#naPkcReset').onclick = (e) => { e.preventDefault(); opt.pkc = PICK_COL; saveOpt(); renderPanel(); redraw(); };
        const lf = q('#naLegendFold');
        if (lf) lf.ontoggle = () => { opt.legendOpen = lf.open; saveOpt(); };
        const bs = q('#naBlock');
        if (bs) bs.onchange = () => setBlock(bs.value, true);
        if (q('#naBlockClear')) q('#naBlockClear').onclick = () => setBlock('', false);
        if (q('#naNetToggle')) q('#naNetToggle').onclick = () => { if (window.NetManage && window.NetManage.toggleNetPanel) window.NetManage.toggleNetPanel(); setTimeout(renderPanel, 30); };
    }
    function goTo(kind) {
        const map = mapObj();
        if (!map || !cmp) return;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        const addL = (i) => { const b = i * 4; x0 = Math.min(x0, G.bb[b]); y0 = Math.min(y0, G.bb[b + 1]); x1 = Math.max(x1, G.bb[b + 2]); y1 = Math.max(y1, G.bb[b + 3]); };
        const addN = (i) => { x0 = Math.min(x0, G.nx[i]); y0 = Math.min(y0, G.ny[i]); x1 = Math.max(x1, G.nx[i]); y1 = Math.max(y1, G.ny[i]); };
        if (kind === 'rev') cmp.reversed.forEach(i => { if (inBlkL(i)) addL(i); });
        else if (kind === 'stop') cmp.stopped.forEach(i => { if (inBlkL(i)) addL(i); });
        else if (kind === 'iso') { for (let i = 0; i < G.nN; i++) if (cmp.isoArr[i] && inBlkN(i)) addN(i); }
        else cmp.drops.forEach(([i]) => { if (inBlkN(i)) addN(i); });
        over.forEach((v, id) => { const i = G.linkIdx.get(id); if (i !== undefined) addL(i); });
        if (!isFinite(x0)) return;
        const a = L.CRS.EPSG3857.pointToLatLng(L.point(x0, y0), 0), b = L.CRS.EPSG3857.pointToLatLng(L.point(x1, y1), 0);
        map.fitBounds(L.latLngBounds(a, b), Object.assign(fitPad(60), { maxZoom: 18 }));
    }
    function applyDim() { document.body.classList.toggle('na-dim-gis', on && !!opt.dimGis); }

    // ───────────────────────── 화면 전환 ─────────────────────────
    function setView(viewType) {
        const want = viewType === 'NET_ANALYSIS';
        if (want === on) { if (on) renderPanel(); return; }
        on = want;
        document.body.classList.toggle('na-mode', on);
        if (!on) {
            const map = mapObj(); if (map) map.closePopup();
            picked = null; multi = [];
            const c = $('facilityDetailContent');
            if (c && c.dataset.owner === 'na') { c.dataset.owner = ''; c.innerHTML = ''; if (typeof window.closeSidePanel === 'function') window.closeSidePanel(); }
            const t = $('sidePanelMainTitle'); if (t && t.dataset.naOld) { t.textContent = t.dataset.naOld; delete t.dataset.naOld; }
        }
        applyDim();
        if (window.NetManage && window.NetManage.syncNetPanel) window.NetManage.syncNetPanel();
        const title = document.querySelector('#gisLayerControlPanel .glc-title');
        if (title && on) title.textContent = '관망해석';
        else if (title && !document.body.classList.contains('survey-mode') && !document.body.classList.contains('manage-mode')) title.textContent = '관망 레이어';
        ensureLayer();
        renderPanel();
        if (on) {
            if (mm() && typeof mm().setLayerDrawerOpen === 'function' && mm().isLayerDrawerOpen && !mm().isLayerDrawerOpen() && window.innerWidth > 768) mm().setLayerDrawerOpen(true);
            if (!base && !busy) setTimeout(run, 300);
        }
    }

    document.addEventListener('gis-data-ready', () => { if (on) renderPanel(); });   // 블록 목록
    window.NetAnalysis = {
        setView, onMapClick, run,
        isOn: () => on,
        toggle: (id) => { const i = G && G.linkIdx.get(id); if (i !== undefined) toggleLink(i); },
        select: (kind, t, i) => select(kind, { t, i }),
        setBlock: (name) => setBlock(name, true),
        esc: escKey,
        pick: (t, i) => showInfo({ t, i }),
        _state: () => ({ on, G, base, scen, cmp, over, opt, layer, model, sel, blk, picked, multi })
    };
})();
