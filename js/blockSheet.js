/**
 * 김해관망관리 - 6. 블록현황도 (js/blockSheet.js)
 *
 * 블록 하나를 A3 가로(420×297mm) 현황도로 만들어 화면에 보여 주고 인쇄·PDF 로 냄
 *  - 지도: 배경지도(흐리게) + 블록 밖 반전 폴리곤(회색) + 블록 경계(검정 점선) + 안쪽 소블록 경계(빨강 점선)
 *          관로는 연하게(배수관 남색·대구경 분홍·급수관 하늘색), 시설물(정수장·배수지·가압장·유량계·감압밸브) 심볼과 라벨
 *  - 오른쪽: 제목, KEY-MAP(김해 전체 블록 중 위치), 블록현황 표, 시설 현황, 범례 (표의 값은 눌러서 고칠 수 있고 블록별로 기억)
 *  - 아래 띠: 경계밸브 격점별 상세도(작은 지도) + 주소 + 관리번호·구경·조사상태
 *      · 지금은 4.현장조사의 '경계밸브조사'로 지정한 밸브를 씀. 나중에 경계밸브 SHP 를 넣으면 같은 자리에 들어감(setBoundaryValves)
 *      · [경계밸브 후보] 를 켜면 블록 경계 5m 안의 제수변도 '후보'로 넣음
 *      · 첫 장에 6곳, 더 있으면 A3 장을 늘려 18곳씩
 *  - 인쇄: 현황도 장만 A3 가로로 인쇄 (브라우저 인쇄 창에서 PDF 저장 가능)
 */
(function () {
    'use strict';

    const PAGE_W = 1587, PAGE_H = 1123;          // A3 가로 96dpi
    const SIDE_W = 330;                           // 오른쪽 정보란
    const STRIP_H = 268;                          // 아래 경계밸브 띠
    const CARDS_FIRST = 6, CARDS_PER_PAGE = 18;
    const LS_EDIT = 'bs_edit_v1', LS_OPT = 'bs_opt_v1';
    const TILES = {
        base: 'https://xdworld.vworld.kr/2d/Base/service/{z}/{x}/{y}.png',
        sat: 'https://xdworld.vworld.kr/2d/Satellite/service/{z}/{x}/{y}.jpeg'
    };

    const $ = (id) => document.getElementById(id);
    const mm = () => window.mapManager;
    const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const num = (v, d) => (v === null || v === undefined || isNaN(v) ? '-' : Number(v).toLocaleString(undefined, { maximumFractionDigits: d === undefined ? 1 : d }));

    let opt = { base: 'base', cand: false, pw: 1, pd: 1, ls: 1, ll: 1, tt: 0.15 };   // ll 대수용가 라벨 크기 배율   // pw 관 두께 배율, pd 관 진하기 배율, ls 라벨 크기 배율, tt 배경지도 투명도(0~0.95)
    try { opt = Object.assign(opt, JSON.parse(localStorage.getItem(LS_OPT) || '{}')); } catch (e) {}
    // 지도에 보일 것 (2026-12-12 사용자 요청): 대수용가 위치(빨간 점)·라벨, 정수·배수지, 가압장, 유량계, 감압밸브, 경계밸브, 소블록 경계
    const SHOW_DEF = { large: true, largeLbl: true, res: true, bst: true, mtr: true, prv: true, bv: true, sub: true, area: true };   // area = 그린 구역 (js/areaDraw.js)
    opt.show = Object.assign({}, SHOW_DEF, opt.show || {});
    // 단수 안내문 위치도처럼 다른 설정으로 그릴 때만 잠깐 바꿈 (showOv = 보일 것, lcNameOnly = 대수용가 이름만·단지당 하나)
    let showOv = null, lcNameOnly = false;
    const shown = (k) => (showOv ? !!showOv[k] : opt.show[k] !== false);
    let edits = {};
    try { edits = JSON.parse(localStorage.getItem(LS_EDIT) || '{}') || {}; } catch (e) {}
    let current = null;       // 지금 블록 객체
    let maps = [];            // 만든 Leaflet 지도 (다시 그릴 때 정리)
    let extValves = null;     // 나중에 SHP 로 넣을 경계밸브 [{lat,lng,id,name,dia,note}]
    const addrCache = new Map();
    let sink = null;          // 지금 만드는 지도들을 넣을 목록 (미리보기 maps / 인쇄 printMaps)
    let waits = null;         // 인쇄 전에 기다릴 일 (타일·주소)
    function track(map, tl) {
        (sink || maps).push(map);
        if (waits && tl) waits.push(new Promise(r => { let done = false; const f = () => { if (!done) { done = true; r(); } }; tl.once('load', f); setTimeout(f, 10000); }));
    }

    // ───────────────────────── 계산 도우미 ─────────────────────────
    const LE = () => window.LayerEdit;
    function blocksAll() { return ((mm() && mm().gisData && mm().gisData.blocks) || []).filter(b => b.coordinates && b.coordinates.length >= 3); }
    function inRing(lat, lng, cs) { return LE().pointInRing(lat, lng, cs); }
    // 점에서 블록 경계선까지 거리(m)와 경계를 따라간 위치(정렬용)
    function edgeInfo(lat, lng, cs) {
        const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110574;
        let best = Infinity, pos = 0, acc = 0;
        for (let i = 0; i < cs.length; i++) {
            const a = cs[i], b = cs[(i + 1) % cs.length];
            const ax = (a[1] - lng) * kx, ay = (a[0] - lat) * ky, bx = (b[1] - lng) * kx, by = (b[0] - lat) * ky;
            const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy, segL = Math.sqrt(L2);
            const t = L2 ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / L2)) : 0;
            const d = Math.hypot(ax + t * vx, ay + t * vy);
            if (d < best) { best = d; pos = acc + t * segL; }
            acc += segL;
        }
        return { dist: best, pos };
    }
    function lenInside(list, cs) {
        let s = 0;
        list.forEach(p => {
            const pc = p.coordinates || p.c;
            if (!pc || p._deleted) return;
            for (let i = 1; i < pc.length; i++) {
                if (p.brk && p.brk.includes(i)) continue;      // 토막 사이는 관로가 없음
                const a = pc[i - 1], c = pc[i];
                const mlat = (a[0] + c[0]) / 2, mlng = (a[1] + c[1]) / 2;
                if (!inRing(mlat, mlng, cs)) continue;
                s += Math.hypot((c[1] - a[1]) * 111320 * Math.cos(mlat * Math.PI / 180), (c[0] - a[0]) * 110574);
            }
        });
        return s;
    }

    function supplySystem(name) {
        if (!name || !window.KIMHAE_TOPOLOGY_DATA) return '';
        const norm = (t) => (typeof normalizeTopologySubBlockName === 'function' ? normalizeTopologySubBlockName(t) : t);
        const pretty = (l) => String(l).replace(/\(배\)$/, '배수지').replace(/\(정\)$/, '정수장').replace(/\(가\)$/, '가압장').replace(/\(취\)$/, '취수장');
        for (const key of Object.keys(window.KIMHAE_TOPOLOGY_DATA)) {
            const T = window.KIMHAE_TOPOLOGY_DATA[key];
            if (!T || !T.nodes) continue;
            const byId = {}; T.nodes.forEach(n => { byId[n.id] = n; });
            const parent = {}; (T.edges || []).forEach(e => { if (!parent[e.to]) parent[e.to] = e.from; });
            const node = T.nodes.find(n => n.type === 'SUB' && (n.label === name || norm(n.label) === name || norm(n.label) === norm(name)));
            if (!node) continue;
            let cur = parent[node.id], first = null, guard = 0;
            while (cur && guard++ < 30) {
                const n = byId[cur];
                if (n) {
                    const l = String(n.label || '');
                    if (/\(배\)$/.test(l)) return `${pretty(l)} 계통`;
                    if (!first && /\((정|가)\)$/.test(l)) first = l;
                    if (/\(정\)$/.test(l)) return `${pretty(l)} 직결`;
                }
                cur = parent[cur];
            }
            if (first) return `${pretty(first)} 계통`;
        }
        return '';
    }

    // '내외5블록' → '내외5', '불암동3블록' → '불암3', '구산 1블록' → '구산1'
    function normBlk(n) { return String(n || '').replace(/\s+/g, '').replace(/블록$/, '').replace(/^([가-힣]{2,})동(\d)/, '$1$2'); }
    // 유량계 이름의 블록: '내외4메인' → '내외4', '진영3-7총괄' → '진영3-7', '유량계 194' → null
    function meterOwner(name) {
        const t = String(name || '').replace(/\s+/g, '');
        if (/^유량계/.test(t)) return null;
        const mt = t.match(/^([가-힣]+\d+(?:-\d+)?)/);
        return mt ? normBlk(mt[1]) : null;
    }

    function gatherStats(b) {
        const m = mm(), le = LE();
        const cs = b.coordinates, bb = le.bboxOf(cs);
        const pad = 0.002;
        const q = (ix) => (ix ? ix.query(bb[0] - pad, bb[1] + pad, bb[2] - pad, bb[3] + pad, []) : []);
        const main = m.mainPipe(), lm = q(main.ix), sp = q(m.spatialIndexSp);      // 배수관로 = 켜 둔 상수관로 레이어 하나(LM 또는 LM2)
        const st = window.BlockInfo ? window.BlockInfo.insideStats(b) : { consumers: [], pipeLen: 0 };
        const yn = window.BlockInfo ? window.BlockInfo.yieldNameFor(b, st) : null;
        const y = yn ? window.BlockInfo.yieldInfo(yn.name) : null;
        const tg = yn && window.BlockInfo.targetInfo ? window.BlockInfo.targetInfo(yn.name) : null;
        const g = m.gisData;
        const inside = (lat, lng) => inRing(lat, lng, cs);
        const subs = blocksAll().filter(o => o.id !== b.id && o.coordinates.length >= 3 && le.ringAreaM2(o.coordinates) < le.ringAreaM2(cs) * 0.9 && (() => {
            const c = le.bboxOf(o.coordinates); return inRing((c[0] + c[1]) / 2, (c[2] + c[3]) / 2, cs);
        })());
        // 유량계: 이름의 블록(예: '내외4메인' → 내외4)으로 주인을 봄.
        //  - 이 블록(또는 안쪽 소블록) 이름이면 경계 30m 밖까지 넣고, 다른 블록 이름이면 경계 안에 있어도 뺌
        //  - 이름에 블록이 없으면(수용가 유량계 등) 경계 안에 있을 때만
        const own = new Set([yn ? yn.name : '', normBlk(b.name)]);
        subs.forEach(o => {
            own.add(normBlk(o.name));
            try { const sy = window.BlockInfo.yieldNameFor(o, window.BlockInfo.insideStats(o)); if (sy) own.add(sy.name); } catch (e) {}
        });
        const meterOk = (r) => {
            const ow = meterOwner(r.name);
            if (!ow) return inside(r.lat, r.lng);
            if (!own.has(ow)) return false;
            return inside(r.lat, r.lng) || edgeInfo(r.lat, r.lng, cs).dist < 30;
        };
        // 메인유량계 (2026-12-24 사용자 요청: 시설 현황 칸은 메인만): 이름이 '내외4메인'처럼 이 블록인 것. 경계에서 떨어져 있어도 이 블록 것으로 봄
        const bare = (n) => normBlk(n).replace(/\(.*?\)|직결|_?수정$/g, '').replace(/블록$/, '').replace(/^칠산서부동?/, '칠산');
        const me = new Set([yn && yn.how !== 'consumer' ? bare(yn.name) : '', bare(b.name)]);
        const mains = (g.flowMeters || []).filter(r => /메인$/.test(r.name || '') && !r._deleted && me.has(bare(r.name.replace(/메인$/, ''))));
        const fac = {
            mains,
            reservoirs: (g.reservoirs || []).filter(r => r.lat && inside(r.lat, r.lng)),
            boosters: (g.boosters || []).filter(r => r.lat && inside(r.lat, r.lng)),
            meters: (g.flowMeters || []).filter(r => r.lat && meterOk(r)),
            prv: q(m.spatialIndexValves).filter(v => v.cde === 'SA204' && !v._deleted && inside(v.lat, v.lng))
        };
        const mnf = yn && window.BlockInfo.recentMnf ? window.BlockInfo.recentMnf(yn.name) : null;
        return {
            lm, main: main.name, sp, st, yn, y, tg, fac, subs, mnf, sys: yn ? supplySystem(yn.name) : '',
            lenLm: lenInside(lm, cs), lenSp: lenInside(sp, cs),
            area: le.ringAreaM2(cs), region: typeof getBlockRegion === 'function' ? getBlockRegion(yn ? yn.name : b.name) : ''
        };
    }

    // 경계밸브: SHP 로 넣은 것 → 현장조사 '경계밸브조사' 지정 → (선택) 경계 5m 안 제수변 후보
    function boundaryValves(b) {
        const cs = b.coordinates, out = [], seen = new Set();
        const add = (v, src) => {
            const key = v.id || `${v.lat.toFixed(6)},${v.lng.toFixed(6)}`;
            if (seen.has(key)) return;
            const e = edgeInfo(v.lat, v.lng, cs);
            if (e.dist > (src === 'cand' ? 5 : 30)) return;
            seen.add(key);
            out.push({ ...v, src, pos: e.pos, edge: e.dist });
        };
        (extValves || []).forEach(v => add(v, 'shp'));
        const sv = window.SurveyTargets && window.SurveyTargets._state ? window.SurveyTargets._state().targets : null;
        if (sv) sv.forEach((r, id) => {
            if (r.kind !== 'boundary' || !(r.lat && r.lng)) return;
            const it = (window.LayerEdit && window.LayerEdit.datasetItem(id)) || {};
            add({ id, lat: +r.lat, lng: +r.lng, dia: it.dia, cde: it.cde, name: it.cat || '경계밸브', st: r.st, task: r.task }, 'survey');
        });
        if (opt.cand) {
            const m = mm(), bb = LE().bboxOf(cs), pad = 0.0005;
            (m.spatialIndexValves ? m.spatialIndexValves.query(bb[0] - pad, bb[1] + pad, bb[2] - pad, bb[3] + pad, []) : [])
                .filter(v => (v.cde === 'SA200' || v.cde === 'SA910') && !v._deleted)
                .forEach(v => add({ id: v.id, lat: v.lat, lng: v.lng, dia: v.dia, cde: v.cde, name: v.cat || '제수변' }, 'cand'));
        }
        out.sort((a, c) => a.pos - c.pos); // 경계를 따라 차례대로 번호
        out.forEach((v, i) => { v.no = i + 1; });
        return out;
    }

    // ───────────────────────── 지도 그리기 ─────────────────────────
    function tileLayer() {
        if (opt.base === 'none') return null;
        return L.tileLayer(TILES[opt.base] || TILES.base, { maxZoom: 22, maxNativeZoom: 19, crossOrigin: false });
    }
    // 관로 기본 모양 (두께·진하기는 opt.pw·opt.pd 배율)
    const PIPE_ST = { sp: ['#1EA7FF', 0.8, 0.5], lm: ['#0047FF', 1.2, 0.5], big: ['#E0157A', 2.2, 0.7] };
    function pipeStyle(kind, k) {
        const d = PIPE_ST[kind];
        return { color: d[0], weight: d[1] * k * (opt.pw || 1), opacity: Math.min(1, d[2] * (opt.pd || 1)) };
    }
    function drawPipes(map, S, renderer, light) {
        const k = light ? 1 : 1.6;
        const list = map._bsPipes = map._bsPipes || [];
        const line = (cs, kind) => { const pl = L.polyline(cs, Object.assign({ renderer, interactive: false, lineCap: 'round' }, pipeStyle(kind, k))).addTo(map); list.push([pl, kind, k]); };
        S.sp.forEach(p => { if (!p._deleted) line(p.brk ? window.gisParts(p) : p.coordinates || p.c, 'sp'); });
        S.lm.forEach(p => {
            if (p._deleted) return;
            line(p.brk ? window.gisParts(p) : p.coordinates || p.c, (p.dia || 0) > 500 ? 'big' : 'lm');
        });
    }
    function restylePipes() {
        maps.forEach(m => (m._bsPipes || []).forEach(([pl, kind, k]) => pl.setStyle(pipeStyle(kind, k))));
    }
    function applyTileOpacity() {
        const t = Math.max(0, Math.min(0.95, opt.tt === undefined ? 0.15 : +opt.tt));
        document.documentElement.style.setProperty('--bs-tile-op', (1 - t).toFixed(2));
    }
    function applyLabelScale() {
        document.documentElement.style.setProperty('--bs-lbl', String(opt.ls || 1));
        document.documentElement.style.setProperty('--bs-lc-lbl', String(opt.ll || 1));
        maps.forEach(m => { if (m._bsFacs) declutter(m); });
    }
    function inverseMask(map, cs, renderer) {
        const world = [[-85, -180], [-85, 180], [85, 180], [85, -180]];
        L.polygon([world, cs], { renderer, interactive: false, stroke: false, fillColor: '#4B5563', fillOpacity: 0.55 }).addTo(map);
        L.polygon(cs, { renderer, interactive: false, fill: false, color: '#FFFFFF', weight: 6, opacity: 0.9 }).addTo(map);
        L.polygon(cs, { renderer, interactive: false, fill: false, color: '#111827', weight: 3, dashArray: '12 7' }).addTo(map);
    }
    // 지도 위 시설물 표시(심볼+라벨) 겹침 정리. 확대 단계가 바뀔 때마다 다시 함
    const SYM_GAP = 13;   // 심볼 중심 사이 최소 거리(px): 심볼(15~20px)이 살짝만 겹침
    function declutter(map) {
        const items = (map._bsFacs || []).map(mk => {
            const el = mk.getElement && mk.getElement();
            const box = el && el.querySelector('.bs-fac');
            if (!box) return null;
            const p = map.latLngToContainerPoint(mk.getLatLng());
            const symEl = box.querySelector('.bs-sym');
            const lbl = box.querySelector('.bs-fac-lbl');
            return { box, lbl, sym: !!symEl, x: p.x, y: p.y, dx: 0, dy: 0, sw: symEl ? symEl.offsetWidth : 0, sh: symEl ? symEl.offsetHeight : 0, lw: lbl ? lbl.offsetWidth : 0, lh: lbl ? lbl.offsetHeight : 0, pri: mk._bsPri || 5 };  // 크기는 처음에 한꺼번에 읽음(되풀이 레이아웃 계산 방지)
        }).filter(Boolean);
        const syms = items.filter(o => o.sym);
        // 1. 심볼 비키기 (몇 번 되풀이)
        for (let it = 0; it < 4; it++) {
            for (let i = 0; i < syms.length; i++) for (let j = i + 1; j < syms.length; j++) {
                const a = syms[i], c = syms[j];
                let vx = (c.x + c.dx) - (a.x + a.dx), vy = (c.y + c.dy) - (a.y + a.dy);
                let d = Math.hypot(vx, vy);
                if (d >= SYM_GAP) continue;
                if (d < 0.5) { vx = 1; vy = 0; d = 1; }
                const push = (SYM_GAP - d) / 2;
                a.dx -= vx / d * push; a.dy -= vy / d * push;
                c.dx += vx / d * push; c.dy += vy / d * push;
            }
        }
        syms.forEach(o => { o.box.style.transform = `translate(calc(-50% + ${o.dx.toFixed(1)}px), calc(-50% + ${o.dy.toFixed(1)}px))`; });
        // 2. 라벨 자리 고르기: 다른 심볼·이미 놓은 라벨과 겹치지 않는 곳
        const rects = syms.map(o => ({ x: o.x + o.dx - o.sw / 2, y: o.y + o.dy - o.sh / 2, w: o.sw, h: o.sh }));
        items.filter(o => !o.sym && o.lbl).forEach(o => { rects.push({ x: o.x - o.lw / 2, y: o.y - o.lh / 2, w: o.lw, h: o.lh }); });
        const hit = (r) => { let s = 0; for (const q of rects) { const ox = Math.min(r.x + r.w, q.x + q.w) - Math.max(r.x, q.x), oy = Math.min(r.y + r.h, q.y + q.h) - Math.max(r.y, q.y); if (ox > 0 && oy > 0) s += ox * oy; } return s; };
        syms.filter(o => o.lbl).sort((a, c) => a.pri - c.pri).forEach(o => {
            const w = o.lw, h = o.lh, g = 3;
            const cx = o.x + o.dx, cy = o.y + o.dy, hw = o.sw / 2, hh = o.sh / 2;
            const cand = o.box.classList.contains('bv')
                ? [[cx + hw - 2, cy - hh - h + 4], [cx - hw - w + 2, cy - hh - h + 4], [cx + hw - 2, cy + hh - 4], [cx - hw - w + 2, cy + hh - 4], [cx + hw + g, cy - h / 2], [cx - hw - g - w, cy - h / 2]]
                : [[cx + hw + g, cy - h / 2], [cx - hw - g - w, cy - h / 2], [cx - w / 2, cy - hh - g - h], [cx - w / 2, cy + hh + g], [cx + hw + g, cy - hh - h], [cx + hw + g, cy + hh], [cx - hw - g - w, cy - hh - h], [cx - hw - g - w, cy + hh],
                    [cx + hw + g, cy - h * 1.5 - g], [cx + hw + g, cy + h / 2 + g], [cx - hw - g - w, cy - h * 1.5 - g], [cx - hw - g - w, cy + h / 2 + g]];
            let best = null, bs = Infinity;
            for (const [x, y] of cand) { const sc = hit({ x, y, w, h }); if (sc < bs) { bs = sc; best = [x, y]; if (!sc) break; } }
            rects.push({ x: best[0], y: best[1], w, h });
            // .bs-fac 상자 왼쪽 위 = 심볼 중심 - 심볼 크기/2
            o.lbl.style.left = `${(best[0] - (cx - hw)).toFixed(1)}px`;
            o.lbl.style.top = `${(best[1] - (cy - hh)).toFixed(1)}px`;
            o.lbl.style.marginLeft = '0';
        });
    }
    function facMarker(map, ll, icon, pri, z) {
        const mk = L.marker(ll, { icon, interactive: false, zIndexOffset: z || 0 }).addTo(map);
        mk._bsPri = pri;
        (map._bsFacs = map._bsFacs || []).push(mk);
        return mk;
    }
    function facIcon(html, label, cls, labelHtml) {
        const lb = labelHtml || (label ? esc(label) : '');
        return L.divIcon({ className: 'bs-fac-wrap', html: `<div class="bs-fac ${cls || ''}">${html}${lb ? `<span class="bs-fac-lbl">${lb}</span>` : ''}</div>`, iconSize: [0, 0], iconAnchor: [0, 0] });
    }
    // 대수용가 라벨: 이름(건물명)이 있으면 '이름 / (주소)' 두 줄, 없으면 주소 한 줄. 주소 앞 '경상남도 김해시' 는 뺌
    const shortAddr = (a) => String(a || '').replace(/^\s*(경상남도|경남)\s*/, '').replace(/^김해시\s*/, '').trim();
    function lcName(n) {
        return String(n || '')
            .replace(/\(주\)|㈜|주식회사|\(재\)|\(사\)|재단법인|사회복지법인|의료법인|학교법인|입주자대표회의/g, ' ')
            .replace(/\s*(관리사무소|관리소|관리실|관리단|관리주체|사무소|공용|경비실)\s*$/g, '')
            .replace(/^\s*(김해시장|김해시|경상남도지사|경남도지사|교육감|.*교육청)\s*\((.+)\)\s*$/, '$2')   // '김해시장(스포츠센타)' → '스포츠센타'
            .replace(/\s+/g, ' ').trim();
    }
    function largeLabel(c) {
        const name = String(c.name || '').trim();
        const addr = shortAddr(c.addr) || shortAddr(c.oaddr);
        if (name && addr) return `<b>${esc(name)}</b><br><small>(${esc(addr)})</small>`;
        return esc(name || addr || c.cno || c.id);
    }
    const PRV_SVG = '<svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M12 4 L20 12 L12 20 L4 12 Z" fill="#fff" stroke="#E11D2A" stroke-width="2"/><path d="M1 12 H23 M10 9 V15 M14 9 V15" stroke="#E11D2A" stroke-width="1.8"/></svg>';
    // 경계밸브 = 빨간 제수밸브 심볼 (닫힘 제수밸브와 같은 ⋈ 모양, 후보는 주황)
    const valveSvg = (col) => `<svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M3 5 L12 12 L3 19 Z M21 5 L12 12 L21 19 Z" fill="${col}" stroke="#FFFFFF" stroke-width="1.6" stroke-linejoin="round"/><path d="M3 5 L12 12 L3 19 Z M21 5 L12 12 L21 19 Z" fill="none" stroke="${col === '#E11D2A' ? '#7F1D1D' : '#92400E'}" stroke-width="0.8" stroke-linejoin="round"/></svg>`;
    const VALVE_SVG = valveSvg('#E11D2A');
    function addFacilities(map, S) {
        const sym = (t, s) => (typeof gisFacilitySymbolHtml === 'function' ? gisFacilitySymbolHtml(t, s) : '');
        // 대수용가(일평균 100톤 이상 또는 75mm 이상): 빨간 점 + (켜면) 이름/(주소) 라벨. 다른 시설 아래에 깔림
        if (shown('large') && lcNameOnly) {
            // 이름만: 관리소·공용 등을 떼고 같은 이름(상가 포함)은 사용량 큰 것 하나만, 이름 없는 곳은 뺌
            const best = new Map();
            (S.st.large || []).forEach(c => {
                if (!c.lat) return;
                const nm = lcName(c.name);
                if (nm.length < 2) return;
                const key = nm.replace(/상가$/, '');
                const o = best.get(key);
                if (!o || (Number(c.day) || 0) > o.day) best.set(key, { c, nm: o && o.nm.length < nm.length ? o.nm : nm, day: Number(c.day) || 0 });
            });
            best.forEach(({ c, nm }) => facMarker(map, [c.lat, c.lng], facIcon('<i class="bs-sym bs-lc"></i>', '', 'lc nm', shown('largeLbl') ? `<b>${esc(nm)}</b>` : ''), 7, 50));
        } else if (shown('large')) (S.st.large || []).forEach(c => {
            if (!c.lat) return;
            facMarker(map, [c.lat, c.lng], facIcon('<i class="bs-sym bs-lc"></i>', '', 'lc', shown('largeLbl') ? largeLabel(c) : ''), 7, 50);
        });
        if (shown('res')) S.fac.reservoirs.forEach(r => {
            const nm = (r.info && r.info.srv) || r.name;
            facMarker(map, [r.lat, r.lng], facIcon(`<i class="bs-sym" style="width:20px;height:20px">${sym(r.cde === 'SA113' ? 'SA113' : 'SA114', 20)}</i>`, nm, 'res'), 1, 300);
        });
        if (shown('bst')) S.fac.boosters.forEach(r => facMarker(map, [r.lat, r.lng], facIcon(`<i class="bs-sym" style="width:16px;height:16px">${sym('SA206', 16)}</i>`, r.name, 'bst'), 2, 250));
        if (shown('prv')) S.fac.prv.forEach(v => facMarker(map, [v.lat, v.lng], facIcon(`<i class="bs-sym" style="width:18px;height:18px">${PRV_SVG}</i>`, `감압밸브${v.dia ? ' Ø' + v.dia : ''}`, 'prv'), 3, 150));
        // 유량계는 감압밸브 위에 (심볼이 살짝만 겹치게 비키므로 둘 다 보임)
        if (shown('mtr')) S.fac.meters.forEach(r => facMarker(map, [r.lat, r.lng], facIcon(`<i class="bs-sym" style="width:15px;height:15px">${sym('SA117', 15)}</i>`, r.name, 'mtr'), 4, 200));
    }
    function valveBadge(no, cand) {
        return L.divIcon({ className: 'bs-fac-wrap', html: `<div class="bs-fac bv"><i class="bs-sym bs-bv">${valveSvg(cand ? '#F59E0B' : '#E11D2A')}</i><span class="bs-fac-lbl bv ${cand ? 'cand' : ''}">${no}</span></div>`, iconSize: [0, 0], iconAnchor: [0, 0] });
    }

    function buildMainMap(el, b, S, valves, padBR) {
        const map = L.map(el, { zoomControl: false, attributionControl: false, zoomSnap: 0, zoomDelta: 0.25, scrollWheelZoom: true, wheelPxPerZoomLevel: 140, wheelDebounceTime: 30, doubleClickZoom: false, boxZoom: false, keyboard: false, fadeAnimation: false, zoomAnimation: false, preferCanvas: true });
        const t = tileLayer();
        if (t) t.addTo(map);
        const renderer = L.canvas({ padding: 0.2 });
        drawPipes(map, S, renderer, true);
        inverseMask(map, b.coordinates, renderer);
        // 켜고 끌 수 있는 것(소블록·시설물·경계밸브·대수용가)은 따로 모아 다시 그릴 수 있게 (지도 위치는 그대로)
        const subGroup = L.layerGroup().addTo(map);
        const overlays = () => {
            (map._bsFacs || []).forEach(mk => map.removeLayer(mk));
            map._bsFacs = [];
            subGroup.clearLayers();
            if (shown('sub')) S.subs.forEach(o => {
                L.polygon(o.coordinates, { renderer, interactive: false, fill: false, color: '#DC2626', weight: 2, dashArray: '6 5', opacity: 0.9 }).addTo(subGroup);
                const c = LE().bboxOf(o.coordinates);
                facMarker(map, [(c[0] + c[1]) / 2, (c[2] + c[3]) / 2], facIcon('', o.name, 'sub'), 9, 0);
            });
            if (!showOv && shown('area') && window.AreaDraw) window.AreaDraw.drawSheet(subGroup, b, renderer);
            addFacilities(map, S);
            if (shown('bv')) valves.forEach(v => facMarker(map, [v.lat, v.lng], valveBadge(v.no, v.src === 'cand'), 5, 500));
        };
        overlays();
        if (!showOv) map.on('click', (e) => { if (window.AreaDraw) window.AreaDraw.onSheetClick(e, shown('area')); });
        const areaLbl = () => { if (window.AreaDraw) window.AreaDraw.fitLabels(map, subGroup); };
        map._bsOverlays = () => { overlays(); declutter(map); areaLbl(); };
        const fit = () => {
            map.invalidateSize();
            map.fitBounds(L.latLngBounds(b.coordinates), { paddingTopLeft: [padBR ? padBR[0] : 50, padBR ? padBR[1] : 50], paddingBottomRight: padBR || [50, STRIP_H + 40], animate: false });
        };
        fit();
        map._bsFit = fit;
        map.on('zoomend', () => { declutter(map); areaLbl(); });
        areaLbl();
        if (window.gisFineWheel) window.gisFineWheel(map, 0.05);   // Ctrl+휠 = 미세 조정
        declutter(map);
        track(map, t);
        return map;
    }

    function buildMiniMap(el, b, v) {
        const map = L.map(el, { zoomControl: false, attributionControl: false, zoomSnap: 0, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false, fadeAnimation: false, zoomAnimation: false });
        const t = tileLayer();
        if (t) t.addTo(map);
        const renderer = L.canvas({ padding: 0.1 });
        const m = mm(), d = 0.0006;
        const q = (ix) => (ix ? ix.query(v.lat - d, v.lat + d, v.lng - d, v.lng + d, []) : []);
        drawPipes(map, { lm: q(m.mainPipe().ix), sp: q(m.spatialIndexSp) }, renderer, false);
        L.polygon(b.coordinates, { renderer, interactive: false, fill: false, color: '#FFFFFF', weight: 5, opacity: 0.9 }).addTo(map);
        L.polygon(b.coordinates, { renderer, interactive: false, fill: false, color: '#111827', weight: 2.2, dashArray: '8 5' }).addTo(map);
        // 주변 밸브 (작게), 해당 밸브는 크게
        q(m.spatialIndexValves).forEach(o => {
            if (o._deleted || (o.lat === v.lat && o.lng === v.lng)) return;
            L.circleMarker([o.lat, o.lng], { renderer, interactive: false, radius: 2.6, color: '#334155', weight: 1, fillColor: '#FFFFFF', fillOpacity: 1 }).addTo(map);
        });
        L.marker([v.lat, v.lng], { icon: L.divIcon({ className: 'bs-fac-wrap', html: `<div class="bs-mini-v"><i>${valveSvg(v.src === 'cand' ? '#F59E0B' : '#E11D2A')}</i></div>`, iconSize: [0, 0], iconAnchor: [0, 0] }), interactive: false }).addTo(map);
        map.setView([v.lat, v.lng], 18.6, { animate: false });
        track(map, t);
        return map;
    }

    // ───────────────────────── KEY-MAP (김해 전체 블록 중 위치) ─────────────────────────
    function keyMapSvg(b) {
        const all = blocksAll();
        let s = Infinity, n = -Infinity, w = Infinity, e = -Infinity;
        all.forEach(o => o.coordinates.forEach(c => { if (c[0] < s) s = c[0]; if (c[0] > n) n = c[0]; if (c[1] < w) w = c[1]; if (c[1] > e) e = c[1]; }));
        const W = 290, H = 200, k = Math.cos(((s + n) / 2) * Math.PI / 180);
        const sx = (e - w) * k, sy = n - s, sc = Math.min((W - 12) / sx, (H - 12) / sy);
        const ox = (W - sx * sc) / 2, oy = (H - sy * sc) / 2;
        const path = (cs) => 'M' + cs.map(c => `${(ox + (c[1] - w) * k * sc).toFixed(1)},${(oy + (n - c[0]) * sc).toFixed(1)}`).join('L') + 'Z';
        return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="100%">${all.map(o => `<path d="${path(o.coordinates)}" fill="${o.id === b.id ? '#1E293B' : '#FFFFFF'}" stroke="#111827" stroke-width="${o.id === b.id ? 1.2 : 0.6}"/>`).join('')}</svg>`;
    }

    // ───────────────────────── 표고차이 · 유량계 구경 (2026-12-24 사용자 요청) ─────────────────────────
    // 표고차이 = 경계 안 수용가 표고(V-World 지형값, 관망도 표고 라벨과 같은 자료)의 최고 - 최저. 값을 모르는 수용가는 뺌
    function elevText(S) {
        const m = mm();
        if (!m || !m.consumerElev) return null;     // 자료를 아직 안 받음
        let lo = Infinity, hi = -Infinity;
        S.st.consumers.forEach(c => { const v = m.elevOf(c); if (v !== undefined && v !== null) { if (v < lo) lo = v; if (v > hi) hi = v; } });
        return hi >= lo ? `${num(hi - lo)}m (EL.${num(lo)}~${num(hi)})` : '-';
    }
    // 유량계 구경: 관망도 자료에는 없어 원본 DB(유량계.dbf STD_DIP)에서 읽음 → {FLOW-번호: 구경}
    let meterDia = null, meterDiaP = null;
    function loadMeterDia() {
        const O = window.OrigExport;
        if (!meterDiaP) meterDiaP = (O && O.quietDbf ? O.quietDbf('유량계') : Promise.resolve(null)).then(D => {
            if (!D || !D.by.STD_DIP) { meterDiaP = null; return; }
            const out = {};
            for (let i = 0; i < D.n; i++) { const v = parseFloat(O.getStr(D, O.recOf(D, i), D.by.STD_DIP)); if (v > 0) out['FLOW-' + (i + 1)] = v; }
            meterDia = out;
        }).catch(e => { console.warn('[블록현황도] 유량계 구경을 읽지 못함', e); meterDiaP = null; });
        return meterDiaP;
    }
    // '1곳 (Ø200)' · 구경이 다르면 '3곳 (Ø200×2, Ø150)' · 구경 없는 것이 섞이면 '미상 1'
    function meterText(list) {
        if (!list.length) return '-';
        const cnt = new Map();
        let none = 0;
        list.forEach(r => { const d = +r.dia || (meterDia && meterDia[r.id]); if (d) cnt.set(d, (cnt.get(d) || 0) + 1); else none++; });
        if (!cnt.size) return `${list.length}곳`;
        const one = cnt.size === 1 && !none;
        const t = [...cnt].sort((a, c) => c[0] - a[0]).map(([d, n]) => `Ø${d}${n > 1 && !one ? `×${n}` : ''}`);
        if (none) t.push(`미상 ${none}`);
        return `${list.length}곳 (${t.join(', ')})`;
    }
    // 처음 한 번은 자료를 받은 뒤 그 칸만 채움 (고쳐 둔 값·지금 고치는 칸은 그대로). 인쇄는 이것을 기다림
    function fillLate(pg, b, S) {
        const jobs = [], m = mm();
        const put = (k, v) => {
            const td = pg.querySelector(`.bs-v[data-k="${k}"]`);
            if (td && v !== null && (edits[b.id] || {})[k] === undefined && document.activeElement !== td) td.textContent = v;
        };
        if (m && m.ensureConsumerElev && !m.consumerElev) jobs.push(m.ensureConsumerElev().then(() => put('elev', elevText(S))));
        if (S.fac.mains.length && !meterDia) jobs.push(loadMeterDia().then(() => put('f_mtr', meterText(S.fac.mains))));
        return Promise.all(jobs);
    }

    // ───────────────────────── 오른쪽 정보란 ─────────────────────────
    function editVal(b, key, auto) {
        const e = (edits[b.id] || {})[key];
        return `<td class="bs-v" contenteditable="true" data-k="${key}" title="눌러서 고칠 수 있음 (블록별로 기억)">${esc(e !== undefined ? e : auto)}</td>`;
    }
    function sideHtml(b, S, valves) {
        const y = S.y, tg = S.tg;
        const ev = (k, v) => editVal(b, k, v);
        const fl = S.fac;
        const nm = (arr, f) => arr.slice(0, 4).map(f).join(', ') + (arr.length > 4 ? ` 외 ${arr.length - 4}` : '');
        return `
            <div class="bs-title">${esc(b.name)} 현황도</div>
            <div class="bs-key"><span class="bs-key-tag">KEY-MAP</span>${keyMapSvg(b)}</div>
            <div class="bs-sec">블록현황</div>
            <table class="bs-tbl">
                <tr><th>블 록 명</th>${ev('name', b.name)}</tr>
                <tr><th>공 급 권 역</th>${ev('region', S.region || '-')}</tr>
                <tr><th>급 수 계 통</th>${ev('supply', S.sys || (fl.reservoirs.length ? `${(fl.reservoirs[0].info && fl.reservoirs[0].info.srv) || fl.reservoirs[0].name} 계통` : '-'))}</tr>
                <tr><th>유 수 율</th>${ev('yield', y && y.yld !== null ? `${num(y.yld)}% (${y.yieldMonth})` : '-')}</tr>
                <tr><th>일 공 급 량</th>${ev('dsup', y && y.supply !== null ? `${num(y.supply, 0)} m³/일` : '-')}</tr>
                <tr><th>일 사 용 량</th>${ev('duse', y && y.billed !== null ? `${num(y.billed, 0)} m³/일` : `${num(S.st.dayTotal, 0)} m³/일`)}</tr>
                <tr><th>야간최소유량</th>${ev('mnf', S.mnf && !S.mnf.none ? `${num(S.mnf.avg)} m³/h` : S.mnf && S.mnf.month ? `${num(S.mnf.month.v)} m³/h (월평균)` : '-')}</tr>
                <tr><th>급 수 전 수</th>${ev('cons', `${num(S.st.consumers.length, 0)}전`)}</tr>
                <tr><th>배 수 관 로</th>${ev('lm', `${num(S.lenLm / 1000, 1)}km`)}</tr>
                <tr><th>급 수 관 로</th>${ev('sp', `${num(S.lenSp / 1000, 1)}km`)}</tr>
                <tr><th>표 고 차 이</th>${ev('elev', elevText(S) || '-')}</tr>
                <tr><th>면 적</th>${ev('area', `${num(S.area / 1e6, 2)}km²`)}</tr>
                <tr><th>대 수 용 가</th>${ev('large', `${num((S.st.large || []).length, 0)}곳`)}</tr>
            </table>
            <div class="bs-sec">시설 현황</div>
            <table class="bs-tbl">
                <tr><th>배수지·정수장</th>${ev('f_res', fl.reservoirs.length ? `${fl.reservoirs.length}곳 (${nm(fl.reservoirs, r => (r.info && r.info.srv) || r.name)})` : '-')}</tr>
                <tr><th>가 압 장</th>${ev('f_bst', fl.boosters.length ? `${fl.boosters.length}곳` : '-')}</tr>
                <tr><th>유 량 계</th>${ev('f_mtr', meterText(fl.mains))}</tr>
                <tr><th>감 압 밸 브</th>${ev('f_prv', fl.prv.length ? `${fl.prv.length}곳` : '-')}</tr>
                <tr><th>경 계 밸 브</th>${ev('f_bv', valves.length ? `${valves.length}곳` : '-')}</tr>
            </table>
            <div class="bs-sec">범 례</div>
            <div class="bs-legend">${legendHtml()}</div>
            <div class="bs-foot">김해시 상수도 관망관리 · ${new Date().toISOString().slice(0, 10)}</div>`;
    }

    // 범례: 지도에 켠 것만
    function legendHtml() {
        const g = (t, s) => (typeof gisFacilitySymbolHtml === 'function' ? gisFacilitySymbolHtml(t, s) : '');
        return [
            shown('res') ? `<div><i class="bs-sym">${g('SA113', 16)}</i>정 수 장</div><div><i class="bs-sym">${g('SA114', 16)}</i>배 수 지</div>` : '',
            '<div><i class="bs-line" style="background:#E0157A;height:3px"></i>대구경관로 (500mm 초과)</div>',
            '<div><i class="bs-line" style="background:#0047FF"></i>배 수 관 로</div>',
            '<div><i class="bs-line" style="background:#1EA7FF"></i>급 수 관 로</div>',
            shown('mtr') ? `<div><i class="bs-sym">${g('SA117', 15)}</i>유 량 계</div>` : '',
            shown('bst') ? `<div><i class="bs-sym">${g('SA206', 15)}</i>가 압 장</div>` : '',
            shown('prv') ? `<div><i class="bs-sym">${PRV_SVG}</i>감 압 밸 브</div>` : '',
            shown('bv') ? `<div><i class="bs-sym">${VALVE_SVG}</i>경 계 밸 브</div>` : '',
            shown('large') ? '<div><i class="bs-sym"><i class="bs-lc"></i></i>대 수 용 가 <small>(일 100톤↑·75mm↑)</small></div>' : '',
            '<div><i class="bs-line dash" style="border-color:#111827"></i>블 록 경 계</div>',
            shown('sub') ? '<div><i class="bs-line dash" style="border-color:#DC2626"></i>소 블 록 경 계</div>' : ''
        ].join('');
    }
    // 표시 켜고 끄기: 지도는 다시 만들지 않고 겹쳐 그린 것만 바꿈 (지도 위치 그대로)
    function applyShow() {
        const t0 = performance.now();
        const m = maps[0];
        if (m && m._bsOverlays) m._bsOverlays();
        document.querySelectorAll('#bsStage .bs-legend').forEach(el => { el.innerHTML = legendHtml(); });
        return performance.now() - t0;
    }

    // ───────────────────────── 경계밸브 상세도 카드 ─────────────────────────
    function cardHtml(v) {
        const stName = v.st && window.SurveyTargets ? window.SurveyTargets.statusName(v.st) : '';
        return `<div class="bs-card" data-vid="${esc(v.id || '')}">
            <div class="bs-card-head"><span class="bs-vno">${v.no}</span><b>격점 ${v.no}</b>${v.src === 'cand' ? '<span class="bs-cand">후보</span>' : v.src === 'shp' ? '<span class="bs-shp">조사</span>' : ''}</div>
            <div class="bs-card-map"></div>
            <div class="bs-card-info">
                <div class="bs-addr">주소 찾는 중…</div>
                <div class="bs-meta">${esc(v.name || '경계밸브')}${v.dia ? ` · Ø${esc(v.dia)}` : ''}${v.id ? ` · ${esc(v.id)}` : ''}${stName ? ` · ${esc(stName)}` : ''}</div>
            </div></div>`;
    }
    async function fillAddr(cardEl, v) {
        const key = `${v.lat.toFixed(6)},${v.lng.toFixed(6)}`;
        let a = addrCache.get(key);
        if (!a && mm() && mm().resolveAddressAt) {
            try { a = await Promise.race([mm().resolveAddressAt(v.lat, v.lng), new Promise(r => setTimeout(() => r(null), 6000))]); } catch (e) { a = null; }
            if (a) addrCache.set(key, a);
        }
        const el = cardEl.querySelector('.bs-addr');
        if (!el) return;
        const short = (t) => String(t || '').replace(/^경상남도\s*/, '').replace(/^김해시\s*/, '');
        el.textContent = a ? short(a.road || a.parcel || (a.nearRoad ? '인근 ' + a.nearRoad : '주소 없음')) : '주소를 찾지 못함';
        if (a && a.road && a.parcel) el.title = a.parcel;
    }

    // ───────────────────────── 장(페이지) 만들기 ─────────────────────────
    function clearMaps() { maps.forEach(m => { try { m.remove(); } catch (e) {} }); maps = []; }

    // 블록 하나의 장들을 container 에 붙임. 반환: {pages, valves, S, main}
    function buildSheet(container, b, keepView) {
        const S = gatherStats(b);
        const valves = boundaryValves(b);
        const first = valves.slice(0, CARDS_FIRST);
        const rest = valves.slice(CARDS_FIRST);
        const pages = [];
        pages.push(`<div class="bs-page" data-blk="${esc(b.id)}">
            <div class="bs-mapframe">
                <div class="bs-map"></div>
                <div class="bs-north"><svg viewBox="0 0 60 70" width="54" height="64"><text x="30" y="12" text-anchor="middle" font-size="12" font-weight="800" fill="#111">N</text><circle cx="30" cy="42" r="20" fill="#fff" stroke="#111" stroke-width="1.5"/><path d="M30 18 L36 42 L30 38 L24 42 Z" fill="#111"/><path d="M30 66 L24 42 L30 46 L36 42 Z" fill="#fff" stroke="#111"/></svg></div>
                <div class="bs-maptools no-print">
                    <button type="button" data-z="1" title="확대">＋</button><button type="button" data-z="-1" title="축소">－</button><button type="button" data-z="0" title="블록에 맞춤"><i class="fa-solid fa-expand"></i></button>
                </div>
                <div class="bs-strip">
                    <div class="bs-strip-head">경계밸브 격점별 상세도 <small>${valves.length ? `${valves.length}곳${rest.length ? ` · 7번부터는 다음 장` : ''}` : ''}</small></div>
                    <div class="bs-cards">${first.length ? first.map(cardHtml).join('') : `<div class="bs-empty">경계밸브 자료가 없습니다.<br><small>4.현장조사에서 '경계밸브조사'로 지정한 밸브가 여기에 나옵니다. 경계밸브 SHP 를 넣으면 그 자료로 채웁니다. 위쪽 [경계밸브 후보]를 켜면 경계 5m 안 제수변을 후보로 보여 줍니다.</small></div>`}</div>
                </div>
            </div>
            <div class="bs-side">${sideHtml(b, S, valves)}</div>
        </div>`);
        for (let i = 0; i < rest.length; i += CARDS_PER_PAGE) {
            const chunk = rest.slice(i, i + CARDS_PER_PAGE);
            pages.push(`<div class="bs-page bs-page-cards" data-blk="${esc(b.id)}">
                <div class="bs-cards-title">${esc(b.name)} 경계밸브 격점별 상세도 (${chunk[0].no}~${chunk[chunk.length - 1].no})</div>
                <div class="bs-cards bs-cards-grid">${chunk.map(cardHtml).join('')}</div>
            </div>`);
        }
        const tmp = document.createElement('div');
        tmp.innerHTML = pages.join('');
        const els = [...tmp.children];
        els.forEach(el => container.appendChild(el));
        const late = fillLate(els[0], b, S);
        if (waits) waits.push(late);
        const main = buildMainMap(els[0].querySelector('.bs-map'), b, S, valves);
        if (keepView) main.setView(keepView.center, keepView.zoom, { animate: false });
        let ci = 0;
        els.forEach(pg => pg.querySelectorAll('.bs-card').forEach(el => {
            const v = valves[ci++];
            if (!v) return;
            buildMiniMap(el.querySelector('.bs-card-map'), b, v);
            const pr = fillAddr(el, v);
            if (waits) waits.push(pr);
        }));
        return { pages: els, valves, S, main };
    }

    function render() {
        const stage = $('bsStage');
        if (!stage || !current) return;
        clearMaps();
        const t0 = performance.now();
        const b = current;
        stage.innerHTML = '';
        sink = maps; waits = null;
        const r = buildSheet(stage, b);
        // 오른쪽 표 고친 값 기억
        stage.querySelectorAll('.bs-v[contenteditable]').forEach(td => {
            let was = td.textContent;
            td.addEventListener('focus', () => { was = td.textContent; });
            td.addEventListener('blur', () => {
                if (td.textContent === was) return;      // 눌러만 보고 안 고친 칸은 자동 값 그대로
                const k = td.dataset.k;
                (edits[b.id] = edits[b.id] || {})[k] = td.textContent.trim();
                try { localStorage.setItem(LS_EDIT, JSON.stringify(edits)); } catch (e) {}
            });
        });
        stage.querySelectorAll('.bs-maptools button').forEach(btn => btn.onclick = () => {
            const m = maps[0];
            if (!m) return;
            const z = +btn.dataset.z;
            if (z === 0) m._bsFit(); else m.setZoom(m.getZoom() + z * 0.25, { animate: false });
        });
        fitStage();
        const msg = $('bsMsg');
        if (msg) msg.textContent = `${r.pages.length}장 · 경계밸브 ${r.valves.length}곳 · 배수관(${r.S.main}) ${r.S.lm.length}·급수관 ${r.S.sp.length}개 · ${Math.round(performance.now() - t0)}ms`;
        drawnMain = r.S.main;
        document.dispatchEvent(new CustomEvent('bs-rendered', { detail: { id: b.id, S: r.S } }));
    }

    // 화면 미리보기: 장을 화면 폭에 맞춰 줄여서 보여 줌 (인쇄할 때는 원래 크기)
    function fitStage() {
        const stage = $('bsStage');
        if (!stage) return;
        const avail = stage.clientWidth - 24;
        const sc = Math.min(1, avail / PAGE_W);
        stage.style.setProperty('--bs-scale', sc.toFixed(4));
        stage.querySelectorAll('.bs-page').forEach(p => {
            p.style.transform = `scale(${sc})`;
            p.style.marginBottom = `${-(PAGE_H * (1 - sc)) + 16}px`;
            p.style.marginRight = `${-(PAGE_W * (1 - sc))}px`;
        });
    }

    // ───────────────────────── 인쇄 (선택 출력, 여러 블록은 한 번에 = PDF 한 파일) ─────────────────────────
    let printMaps = [];
    const regionOf = (b) => (typeof getBlockRegion === 'function' ? getBlockRegion(b.name) : '기타');
    function sortedBlocks() { return blocksAll().slice().sort((a, c) => a.name.localeCompare(c.name, 'ko')); }

    function openPrintDialog() {
        let dlg = $('bsPrintDlg');
        if (dlg) dlg.remove();
        const all = sortedBlocks();
        const regions = {};
        all.forEach(b => { const r = regionOf(b); (regions[r] = regions[r] || []).push(b); });
        const rNames = Object.keys(regions).sort((a, c) => a.localeCompare(c, 'ko'));
        let selSet = new Set();
        try { selSet = new Set(JSON.parse(localStorage.getItem('bs_print_sel_v1') || '[]')); } catch (e) {}
        dlg = document.createElement('div');
        dlg.id = 'bsPrintDlg';
        dlg.className = 'bs-pd-back no-print';
        dlg.innerHTML = `<div class="bs-pd">
            <div class="bs-pd-head"><b><i class="fa-solid fa-print"></i> 현황도 인쇄·PDF</b><button type="button" class="bs-pd-x" title="닫기">✕</button></div>
            <div class="bs-pd-body">
                <label class="bs-pd-opt"><input type="radio" name="bsPdMode" value="cur" ${current ? 'checked' : 'disabled'}> 지금 블록 <b>${current ? esc(current.name) : '(없음)'}</b></label>
                <label class="bs-pd-opt"><input type="radio" name="bsPdMode" value="region" ${current ? '' : 'checked'}> 권역별
                    <select id="bsPdRegion">${rNames.map(r => `<option value="${esc(r)}" ${current && regionOf(current) === r ? 'selected' : ''}>${esc(r)} (${regions[r].length}개 블록)</option>`).join('')}</select></label>
                <label class="bs-pd-opt"><input type="radio" name="bsPdMode" value="sel"> 블록 골라서 <span class="bs-pd-cnt" id="bsPdCnt"></span></label>
                <div class="bs-pd-pick" id="bsPdPick">
                    <div class="bs-pd-pick-tools"><input type="search" id="bsPdFind" placeholder="블록 이름 찾기"><button type="button" data-a="all">보이는 것 모두</button><button type="button" data-a="none">모두 해제</button></div>
                    <div class="bs-pd-list">${rNames.map(r => `<div class="bs-pd-grp"><label class="bs-pd-grp-h"><input type="checkbox" data-r="${esc(r)}"> ${esc(r)}</label>${regions[r].map(b => `<label class="bs-pd-it" data-n="${esc(b.name)}"><input type="checkbox" value="${esc(b.id)}" data-r="${esc(r)}" ${selSet.has(b.id) ? 'checked' : ''}> ${esc(b.name)}</label>`).join('')}</div>`).join('')}</div>
                </div>
                <label class="bs-pd-opt"><input type="radio" name="bsPdMode" value="all"> 전체 블록 (${all.length}개)</label>
                <div class="bs-pd-note">여러 블록은 한 번에 이어서 인쇄하므로, 인쇄 창의 대상에서 <b>PDF로 저장</b>을 고르면 <b>PDF 파일 하나</b>로 만들어집니다. 용지는 A3 가로, 여백 없음입니다.<br>배경지도·경계밸브 후보는 지금 화면 설정을 따릅니다. 블록이 많으면 준비 시간이 걸립니다(블록당 약 1~3초).</div>
            </div>
            <div class="bs-pd-foot"><span id="bsPdInfo"></span><button type="button" class="bs-tb-btn" id="bsPdGo"><i class="fa-solid fa-print"></i> 인쇄</button></div>
        </div>`;
        document.body.appendChild(dlg);
        const q = (sel) => dlg.querySelector(sel);
        const mode = () => (q('input[name=bsPdMode]:checked') || {}).value;
        const chosen = () => {
            const m = mode();
            if (m === 'cur') return current ? [current] : [];
            if (m === 'region') return regions[q('#bsPdRegion').value] || [];
            if (m === 'all') return all;
            const ids = new Set([...dlg.querySelectorAll('.bs-pd-it input:checked')].map(i => i.value));
            return all.filter(b => ids.has(b.id));
        };
        const upd = () => {
            const n = dlg.querySelectorAll('.bs-pd-it input:checked').length;
            q('#bsPdCnt').textContent = n ? `${n}개 선택` : '';
            dlg.querySelectorAll('.bs-pd-grp-h input').forEach(g => {
                const its = [...dlg.querySelectorAll('.bs-pd-it input')].filter(i => i.dataset.r === g.dataset.r);
                const c = its.filter(i => i.checked).length;
                g.checked = c > 0 && c === its.length;
                g.indeterminate = c > 0 && c < its.length;
            });
            q('#bsPdPick').classList.toggle('on', mode() === 'sel');
            const k = chosen().length;
            q('#bsPdInfo').textContent = k ? `${k}개 블록` : '블록을 고르세요';
            q('#bsPdGo').disabled = !k;
        };
        dlg.addEventListener('change', (e) => {
            const t = e.target;
            if (t.matches('.bs-pd-grp-h input')) {
                dlg.querySelectorAll('.bs-pd-it input').forEach(i => { if (i.dataset.r === t.dataset.r && i.closest('.bs-pd-it').style.display !== 'none') i.checked = t.checked; });
            }
            if (t.matches('.bs-pd-pick input[type=checkbox]')) q('input[value=sel]').checked = true;
            if (t.id === 'bsPdRegion') q('input[value=region]').checked = true;
            upd();
        });
        q('#bsPdFind').oninput = () => {
            const f = q('#bsPdFind').value.trim();
            dlg.querySelectorAll('.bs-pd-it').forEach(l => { l.style.display = !f || l.dataset.n.includes(f) ? '' : 'none'; });
        };
        dlg.querySelectorAll('.bs-pd-pick-tools button').forEach(btn => btn.onclick = () => {
            dlg.querySelectorAll('.bs-pd-it').forEach(l => { if (btn.dataset.a === 'none' || l.style.display !== 'none') l.querySelector('input').checked = btn.dataset.a === 'all'; });
            q('input[value=sel]').checked = true;
            upd();
        });
        const close = () => dlg.remove();
        q('.bs-pd-x').onclick = close;
        dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) close(); });
        q('#bsPdGo').onclick = () => {
            const list = chosen();
            if (!list.length) return;
            if (mode() === 'sel') { try { localStorage.setItem('bs_print_sel_v1', JSON.stringify(list.map(b => b.id))); } catch (e) {} }
            if (list.length > 40 && !confirm(`${list.length}개 블록을 한 번에 준비합니다. 시간이 꽤 걸리고 메모리를 많이 씁니다. 계속할까요?`)) return;
            close();
            printBlocks(list);
        };
        upd();
    }

    function clearPrint() {
        printMaps.forEach(m => { try { m.remove(); } catch (e) {} });
        printMaps = [];
        const root = $('bsPrintRoot');
        if (root) root.remove();
        const ov = $('bsPrintBusy');
        if (ov) ov.remove();
        document.body.classList.remove('bs-printing');
    }

    let printing = false;
    // list: 블록 객체 배열. opts.noPrint: 준비만 하고 인쇄 창은 열지 않음(점검용)
    async function printBlocks(list, opts) {
        opts = opts || {};
        if (printing || !list || !list.length) return null;
        printing = true;
        clearPrint();
        const root = document.createElement('div');
        root.id = 'bsPrintRoot';
        document.body.appendChild(root);
        const ov = document.createElement('div');
        ov.id = 'bsPrintBusy';
        ov.className = 'bs-busy no-print';
        ov.innerHTML = `<div class="bs-busy-box"><b>현황도 인쇄 준비 중</b><div class="bs-busy-msg">0 / ${list.length}</div><div class="bs-busy-bar"><i></i></div><button type="button" class="bs-busy-stop">취소</button></div>`;
        document.body.appendChild(ov);
        let cancel = false;
        ov.querySelector('.bs-busy-stop').onclick = () => { cancel = true; };
        const setMsg = (t, f) => { ov.querySelector('.bs-busy-msg').textContent = t; ov.querySelector('.bs-busy-bar i').style.width = `${Math.round(f * 100)}%`; };
        let nPages = 0;
        const t0 = performance.now();
        const finish = () => { clearPrint(); printing = false; fitStage(); maps.forEach(m => m.invalidateSize()); };
        try {
            // 미리보기에서 옮겨 둔 지도 위치는 그 블록 인쇄에 그대로 씀
            const view = maps[0] && current ? { id: current.id, center: maps[0].getCenter(), zoom: maps[0].getZoom() } : null;
            for (let i = 0; i < list.length && !cancel; i++) {
                const b = list[i];
                setMsg(`${i + 1} / ${list.length} · ${b.name}`, i / list.length);
                sink = printMaps; waits = [];
                let r;
                try { r = buildSheet(root, b, view && view.id === b.id ? view : null); }
                finally { sink = null; }
                nPages += r.pages.length;
                const w = waits;
                waits = null;
                // 타일·주소를 기다림 (블록마다 최대 12초)
                await Promise.race([Promise.all(w), new Promise(res => setTimeout(res, 12000))]);
            }
            if (cancel) { finish(); return null; }
            const info = { blocks: list.length, pages: nPages, ms: Math.round(performance.now() - t0) };
            setMsg(`${list.length}개 블록 · ${nPages}장 · 인쇄 창을 엽니다`, 1);
            if (opts.noPrint) { ov.remove(); printing = false; return info; }
            await new Promise(res => setTimeout(res, 300));
            document.body.classList.add('bs-printing');
            let closed = false;
            const done = () => { if (closed) return; closed = true; window.removeEventListener('afterprint', done); setTimeout(finish, 200); };
            window.addEventListener('afterprint', done);
            window.print();
            setTimeout(done, 1500); // afterprint 가 오지 않는 브라우저 대비 (print()는 창이 닫힐 때까지 멈춤)
            return info;
        } catch (e) {
            console.error('[BlockSheet] print', e);
            waits = null;
            finish();
            alert('현황도 인쇄 준비 중 오류: ' + (e && e.message));
            return null;
        }
    }
    function print() { openPrintDialog(); }

    // ───────────────────────── 화면 연결 ─────────────────────────
    function fillBlockSelect() {
        const sel = $('bsBlock');
        if (!sel) return;
        const names = blocksAll().map(b => b.name).sort((a, c) => a.localeCompare(c, 'ko'));
        sel.innerHTML = `<option value="">블록을 고르세요</option>${names.map(n => `<option ${current && current.name === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}`;
    }
    function open(name) {
        const b = blocksAll().find(o => o.name === name || o.id === name);
        if (!b) return;
        current = b;
        try { localStorage.setItem('bs_last_block', b.name); } catch (e) {}
        fillBlockSelect();
        const wait = () => {
            const m = mm();
            if (!m || !m.spatialIndexLm) { setTimeout(wait, 400); return; }
            render();
        };
        wait();
    }
    let drawnMain = '';      // 지금 화면을 그린 상수관로 레이어. 관망도에서 LM ↔ LM2 를 바꿔 켜고 오면 다시 그림
    function onShow() {
        fillBlockSelect();
        if (current && mm() && drawnMain && drawnMain !== mm().mainPipe().name) { setTimeout(render, 60); return; }
        if (!current) {
            let last = null;
            try { last = localStorage.getItem('bs_last_block'); } catch (e) {}
            if (last) open(last);
        } else setTimeout(() => { fitStage(); maps.forEach(m => m.invalidateSize()); }, 60);
    }
    function init() {
        document.addEventListener('gis-data-ready', () => { if (document.body.contains($('bsBlock')) && $('bsBlock').offsetParent) onShow(); });   // 이 화면에서 관망 자료를 기다리던 경우
        const sel = $('bsBlock');
        if (sel) sel.onchange = () => { if (sel.value) open(sel.value); };
        const base = $('bsBase');
        if (base) { base.value = opt.base; base.onchange = () => { opt.base = base.value; saveOpt(); render(); }; }
        const cand = $('bsCand');
        if (cand) { cand.checked = !!opt.cand; cand.onchange = () => { opt.cand = cand.checked; saveOpt(); render(); }; }
        // d: 기본값(두 번 누르면 되돌아감)
        const rng = (id, key, after, d) => {
            const el = $(id);
            if (!el) return;
            const def = d === undefined ? 1 : d;
            if (opt[key] === undefined || opt[key] === null || isNaN(opt[key])) opt[key] = def;
            el.value = opt[key];
            const out = $(id + 'V');
            const show = () => { if (out) out.textContent = `${Math.round(opt[key] * 100)}%`; };
            show();
            el.oninput = () => { opt[key] = +el.value; show(); after(); };
            el.onchange = saveOpt;
            el.ondblclick = () => { el.value = def; opt[key] = def; show(); after(); saveOpt(); };
        };
        // 표시: 대수용가·라벨은 막대에 바로, 나머지 시설물은 [시설물 ▾] 안
        document.querySelectorAll('#blockMapViewContainer input[data-show]').forEach(ch => {
            const k = ch.dataset.show;
            ch.checked = shown(k);
            ch.onchange = () => {
                opt.show[k] = ch.checked;
                saveOpt();
                const lb = $('bsShowLbl');
                if (lb) lb.disabled = !shown('large');
                const ms = applyShow();
                const msg = $('bsMsg');
                if (msg) msg.dataset.show = `${Math.round(ms)}ms`;
            };
        });
        const lb0 = $('bsShowLbl');
        if (lb0) lb0.disabled = !shown('large');
        const dd = $('bsShowFac');
        if (dd) document.addEventListener('pointerdown', (e) => { if (dd.open && !dd.contains(e.target)) dd.open = false; });
        rng('bsTt', 'tt', applyTileOpacity, 0.15);
        applyTileOpacity();
        rng('bsPw', 'pw', restylePipes);
        rng('bsPd', 'pd', restylePipes);
        rng('bsLs', 'ls', applyLabelScale);
        rng('bsLl', 'll', applyLabelScale);
        applyLabelScale();
        const pr = $('bsPrint');
        if (pr) pr.onclick = print;
        window.addEventListener('resize', () => { if (document.getElementById('blockMapViewContainer') && document.getElementById('blockMapViewContainer').style.display !== 'none') fitStage(); });
    }
    function saveOpt() { try { localStorage.setItem(LS_OPT, JSON.stringify(opt)); } catch (e) {} }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.BlockSheet = {
        open, onShow, render, print, printBlocks, supplySystem,
        // 나중에 경계밸브 SHP 를 넣을 때: [{lat, lng, id?, name?, dia?, note?}]
        setBoundaryValves: (list) => { extValves = list || null; if (current) render(); },
        applyShow,
        // 구역 그리기(js/areaDraw.js)용: 화면의 큰 지도, 꺼 둔 '그린 구역 보기'를 다시 켜기
        mainMap: () => maps[0],
        showArea: () => { opt.show.area = true; saveOpt(); const c = document.querySelector('#bsArea input[data-show]'); if (c) c.checked = true; },
        // 단수 안내문(js/blockNotice.js)용: 블록 계산값과 현황도와 같은 위치도
        stats: (b) => gatherStats(b),
        current: () => current,
        // o = {show:{large,largeLbl,...}, nameOnly} : 안내문은 시설물 없이 대수용가 이름만
        buildLocMap: (el, b, S, pad, o) => {
            const keep = sink;
            const list = [];
            sink = list;
            if (o && o.show) showOv = o.show;
            lcNameOnly = !!(o && o.nameOnly);
            try { return buildMainMap(el, b, S || gatherStats(b), boundaryValves(b), pad || [24, 24]); }
            finally { sink = keep; showOv = null; lcNameOnly = false; }
        },
        // 지도에 주요 지명 라벨 더하기 [{lat,lng,nm}] (점 + 이름, 겹침 정리)
        declutter: (map) => declutter(map),
        addPlaceMarks: (map, list) => {
            (map._bsPlaces || []).forEach(mk => { map.removeLayer(mk); map._bsFacs = (map._bsFacs || []).filter(x => x !== mk); });
            map._bsPlaces = (list || []).filter(p => p && p.lat).map(p => facMarker(map, [p.lat, p.lng], facIcon('<i class="bs-sym bs-pl"></i>', '', 'pl', `<b>${esc(p.nm)}</b>`), 6, 80));
            declutter(map);
        },
        _state: () => ({ current, opt, maps })
    };
})();
