/**
 * 표고 보기 (2026-12-16 사용자 요청): 오른쪽 위 산 아이콘을 켜면
 *  PC = 마우스가 있는 지점의 표고가 커서 옆에, 휴대폰 = 지도를 누른 지점의 표고가 그 자리에 나옴.
 *
 * 표고 값 = V-World 지형(국토교통부 3D 지도, 2026-12-16 사용자 인증키 mapManager.vworldApiKey)
 *  - 표고만 묻는 API 가 없어, 처음 켤 때 한 번 숨은 iframe 에 V-World 3D 엔진(약 5MB)을 띄워 지형 읽는 부분만 얻고 화면 그리기는 멈춤(약 2~6초).
 *  - 그다음은 지형 타일(14단계, 약 200m)을 받아 두고 바로 계산.
 *  - 엔진을 받는 동안·V-World 가 안 될 때만 어림값('어림'): 위성 표고(Copernicus DEM 30m) + 둘레 모델 절점으로 보정.
 *    모델 절점 표고는 V-World 지반보다 중앙값 1.35m 낮아(관로 높이로 보임) 그만큼 더해 지반고로 맞춤.
 */
(function () {
    'use strict';
    const MODEL_URL = 'data/net_model.json?v=20261203A';   // 관망해석과 같은 주소(브라우저 보관을 함께 씀)
    const SRC = [
        { z: 12, size: 512, url: (z, x, y) => `https://tiles.mapterhorn.com/${z}/${x}/${y}.webp` },
        { z: 13, size: 256, url: (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png` }   // 위 주소가 안 될 때
    ];
    const KX = 91000, KY = 111000, LA0 = 35.2, LN0 = 128.8, CELL = 150, NEAR = 600, UP = 1.35, MID = -2.35 + UP;
    let src = SRC[0], on = false, seq = 0, grid = null, nodes = [], modelP = null, modelBad = false;
    const tiles = new Map();
    const $ = (id) => document.getElementById(id);
    const mp = () => window.mapManager && window.mapManager.map;

    // ── 표고 자료 ─────────────────────────────────────────────
    function loadTile(x, y) {
        const k = x + '/' + y;
        let t = tiles.get(k);
        if (t) return t.p;
        const s = src;
        t = { d: null, p: null };
        tiles.set(k, t);
        t.p = (async () => {
            const r = await fetch(s.url(s.z, x, y));
            if (!r.ok) throw new Error('표고 타일 ' + r.status);
            const blob = await r.blob();
            const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }).catch(() => createImageBitmap(blob));   // 옛 사파리는 옵션을 모름
            const cv = document.createElement('canvas');
            cv.width = cv.height = s.size;
            const g = cv.getContext('2d', { willReadFrequently: true });
            g.drawImage(bmp, 0, 0);
            const px = g.getImageData(0, 0, s.size, s.size).data, d = new Float32Array(s.size * s.size);
            for (let i = 0, j = 0; i < d.length; i++, j += 4) d[i] = px[j] * 256 + px[j + 1] + px[j + 2] / 256 - 32768;
            if (bmp.close) bmp.close();
            cv.width = cv.height = 0;
            t.d = d;
        })().catch(e => {
            if (tiles.get(k) === t) tiles.delete(k);
            if (src === SRC[0] && s === SRC[0]) { src = SRC[1]; tiles.clear(); nodes.forEach(n => { n.r = null; }); }
            throw e;
        });
        return t.p;
    }
    // 위성 표고(둘레 4칸 보간). 타일이 아직 없으면 need 에 적고 null
    let rawStep = 0;      // 마지막으로 읽은 4칸(약 16m)의 높이 차 = 비탈
    function raw(lat, lng, need) {
        const n = 2 ** src.z * src.size, a = lat * Math.PI / 180;
        const X = (lng + 180) / 360 * n - 0.5, Y = (1 - Math.log(Math.tan(a) + 1 / Math.cos(a)) / Math.PI) / 2 * n - 0.5;
        const x = Math.floor(X), y = Math.floor(Y), fx = X - x, fy = Y - y, S = src.size;
        let bad = false;
        const px = (u, v) => {
            const tx = Math.floor(u / S), ty = Math.floor(v / S), t = tiles.get(tx + '/' + ty);
            if (!t || !t.d) { bad = true; if (need) need.set(tx + '/' + ty, [tx, ty]); return 0; }
            return t.d[(v - ty * S) * S + (u - tx * S)];
        };
        const a0 = px(x, y), a1 = px(x + 1, y), b0 = px(x, y + 1), b1 = px(x + 1, y + 1);
        rawStep = Math.max(a0, a1, b0, b1) - Math.min(a0, a1, b0, b1);
        const v = (a0 * (1 - fx) + a1 * fx) * (1 - fy) + (b0 * (1 - fx) + b1 * fx) * fy;
        return bad ? null : v;
    }
    function loadModel() {
        if (modelP) return modelP;
        modelP = (async () => {
            const r = await fetch(MODEL_URL);
            if (!r.ok) throw new Error('모델 ' + r.status);
            const d = await r.json(), s = d.inp, i = s.indexOf('[JUNCTIONS]');
            let j = s.indexOf('\n[', i + 5);
            if (j < 0) j = s.length;
            grid = new Map(); nodes = [];
            s.slice(i, j).split('\n').forEach(l => {
                const p = l.trim().split(/\s+/), c = d.nodes[p[0]];
                if (!c || !/\.\d{4,}/.test(p[1] || '')) return;      // 손으로 넣은 어림값(정수)은 뺌
                const n = { lat: c[0], lng: c[1], z: +p[1], x: (c[1] - LN0) * KX, y: (c[0] - LA0) * KY, r: null };
                const k = Math.floor(n.x / CELL) + '_' + Math.floor(n.y / CELL);
                if (grid.has(k)) grid.get(k).push(n); else grid.set(k, [n]);
                nodes.push(n);
            });
        })().catch(e => { modelBad = true; modelP = null; throw e; });
        return modelP;
    }
    // 둘레 절점 8개 (ex = 시험용: 이보다 가까운 절점은 뺌)
    function nearNodes(lat, lng, ex) {
        if (!grid) return [];
        const x = (lng - LN0) * KX, y = (lat - LA0) * KY, gx = Math.floor(x / CELL), gy = Math.floor(y / CELL), out = [];
        for (let ring = 0; ring <= NEAR / CELL; ring++) {
            for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
                if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
                const c = grid.get((gx + i) + '_' + (gy + j));
                if (c) for (const n of c) { const d = Math.hypot(n.x - x, n.y - y); if (d <= NEAR && d >= (ex || 0)) out.push([d, n]); }
            }
            if (out.filter(o => o[0] <= ring * CELL).length >= 8) break;
        }
        return out.sort((a, b) => a[0] - b[0]).slice(0, 8);
    }
    // 어림값: 바로 계산할 수 있으면 {v, d(가장 가까운 절점 거리)}, 타일이 모자라면 need 에 담고 null
    function calc(lat, lng, need, ex) {
        const base = raw(lat, lng, need), step = rawStep, ns = nearNodes(lat, lng, ex), rs = [];
        for (const [d, n] of ns) {
            if (n.r === null) { const b = raw(n.lat, n.lng, need); if (b === null) continue; n.r = n.z + UP - b; }
            rs.push([d, n.r]);
        }
        if (base === null || (need && need.size)) return null;
        if (!rs.length) return { v: base + MID, d: Infinity, step };
        const m = rs.map(r => r[1]).sort((a, b) => a - b)[rs.length >> 1];
        let w = 0, s = 0;
        for (const [d, r] of rs) { if (Math.abs(r - m) > 5 && d > 5) continue; const k = 1 / (d * d + 25); w += k; s += k * r; }   // 둘레와 동떨어진 절점 값은 뺌
        return { v: base + (w ? s / w : m), d: rs[0][0], step };
    }
    async function est(lat, lng, ex) {
        if (!grid && !modelBad) { try { await loadModel(); } catch (e) {} }
        for (let i = 0; i < 4; i++) {
            const need = new Map(), r = calc(lat, lng, need, ex);
            if (r) return r;
            try { await Promise.all([...need.values()].map(t => loadTile(t[0], t[1]))); } catch (e) { if (i > 1) throw e; }
        }
        return null;
    }
    // ── V-World 지형 ──────────────────────────────────────────
    const VZ = [14, 13, 12];      // 14단계가 없는 곳은 13 → 12 (15단계와 차이 중앙값 0.01m)
    let vw = null, vwP = null, vwBad = false;
    const busy = new Set();       // 받는 중인 타일 (마우스를 빨리 움직여도 한 번에 3개까지)
    const vt = new Map();         // '단계/x/y' → {p, d, r} (d = null 이면 그 단계에 자료 없음)
    function loadVw() {
        if (vwP) return vwP;
        vwBad = false;
        const key = (window.mapManager && mapManager.vworldApiKey) || '';
        const f = document.createElement('iframe');
        vwP = new Promise((ok, no) => {
            const bad = (m) => { clearTimeout(t); no(new Error('V-World ' + m)); };
            const t = setTimeout(() => bad('응답 없음'), 40000);
            if (!/^[0-9A-Fa-f-]{20,60}$/.test(key)) { bad('인증키 없음'); return; }
            f.title = 'V-World 지형';
            f.tabIndex = -1;
            f.setAttribute('aria-hidden', 'true');
            f.style.cssText = 'position:fixed;left:-400px;top:0;width:200px;height:150px;border:0;visibility:hidden;pointer-events:none;';
            f.srcdoc = `<!DOCTYPE html><html><head><script>window.alert = function () {};<\/script><script src="https://map.vworld.kr/js/webglMapInit.js.do?version=3.0&apiKey=${key}&domain=${encodeURIComponent(location.origin)}"><\/script></head><body style="margin:0"><div id="vmap" style="width:200px;height:150px"></div></body></html>`;
            f.onload = () => {
                const w = f.contentWindow;
                try {
                    if (w.vworldIsValid !== 'true') { bad('인증키 거절: ' + (w.vworldErrMsg || '')); return; }      // 기간 만료 등 → 어림값
                    if (!w.vw || !w.vw.Map) { bad(w.vworldErrMsg || '엔진 없음'); return; }
                    w.vw.ws3dInitCallBack = () => {
                        try {
                            const C = w.Cesium, v = w.ws3d.viewer, tp = v.terrainProvider;
                            v.useDefaultRenderLoop = false;      // 화면은 그리지 않음(느려지지 않게)
                            try { const gl = v.scene.canvas.getContext('webgl2') || v.scene.canvas.getContext('webgl'), x = gl && gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); } catch (e) {}
                            if (typeof tp.requestTileGeometry !== 'function') { bad('지형 없음'); return; }
                            vw = { C, tp, ts: tp.tilingScheme };
                            clearTimeout(t);
                            ok();
                        } catch (e) { bad(e.message); }
                    };
                    const map = new w.vw.Map();
                    map.setOption({ mapId: 'vmap', initPosition: new w.vw.CameraPosition(new w.vw.CoordZ(128.88, 35.23, 3000), new w.vw.Direction(0, -90, 0)), logo: false, navigation: false });
                    map.start();
                } catch (e) { bad(e.message); }
            };
            document.body.appendChild(f);
        }).catch(e => { vwBad = true; vwP = null; vw = null; f.remove(); console.warn('[표고]', e.message); throw e; });
        return vwP;
    }
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    function vwTile(c, z) {
        const xy = vw.ts.positionToTileXY(c, z), k = z + '/' + xy.x + '/' + xy.y;
        let t = vt.get(k);
        if (t) return t;
        if (busy.size >= 3) return { p: Promise.race([...busy].map(b => b.p)), d: undefined };      // 하나 끝나면 다시
        t = { p: null, d: undefined, r: vw.ts.tileXYToRectangle(xy.x, xy.y, z) };
        vt.set(k, t);
        if (vt.size > 300) vt.delete(vt.keys().next().value);
        busy.add(t);
        t.p = (async () => {
            for (let i = 0, fail = 0; i < 20 && fail < 2; i++) {
                try {
                    const q = vw.tp.requestTileGeometry(xy.x, xy.y, z);      // 엔진이 바쁘면 undefined → 잠깐 뒤 다시
                    if (q) {
                        const d = await Promise.race([Promise.resolve(q), wait(5000)]);
                        if (d && d.interpolateHeight) { t.d = d; return; }
                        fail++;
                    }
                } catch (e) { fail++; }
                await wait(100);
            }
            t.d = null;
        })().finally(() => busy.delete(t));
        return t;
    }
    // 받아 둔 타일로 바로 계산. 아직이면 {wait: 타일}, 자료가 없는 곳은 null
    function vwAt(lat, lng) {
        const c = vw.C.Cartographic.fromDegrees(lng, lat);
        for (const z of VZ) {
            const t = vwTile(c, z);
            if (t.d === undefined) return { wait: t };
            if (!t.d) continue;
            const v = t.d.interpolateHeight(t.r, c.longitude, c.latitude);
            if (Number.isFinite(v) && v > -100) return { v, vw: true };
        }
        return null;
    }
    // 정확한 값 (V-World, 안 되면 어림값)
    async function at(lat, lng) {
        try { await loadVw(); } catch (e) { return est(lat, lng); }
        for (let i = 0; i < 12; i++) {
            const r = vwAt(lat, lng);
            if (!r) break;
            if (!r.wait) return r;
            await r.wait.p;
        }
        return est(lat, lng);
    }
    const label = (r) => `<b>EL. ${r.v.toFixed(1)} m</b><small>${r.vw ? 'V-World' : vwBad ? '어림' : '어림 · V-World 받는 중'}</small>`;

    // ── PC: 커서 옆 ───────────────────────────────────────────
    let tip = null, raf = 0, last = null;
    function showTip(html, x, y) {
        if (!tip) { tip = document.createElement('div'); tip.id = 'elevTip'; document.body.appendChild(tip); }
        if (tip._h !== html) { tip.innerHTML = html; tip._h = html; tip._w = tip.offsetWidth || 110; }
        const w = tip._w, left = x + 16 + w > window.innerWidth - 6 ? x - 14 - w : x + 16, top = y + 48 > window.innerHeight ? y - 36 : y + 18;
        tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
        tip.style.display = 'flex';
    }
    const hideTip = () => { if (tip) tip.style.display = 'none'; last = null; seq++; };
    function frame() {
        raf = 0;
        const m = mp(), e = last;
        if (!on || !m || !e) return;
        const ll = m.mouseEventToLatLng(e), g = vw && vwAt(ll.lat, ll.lng);
        if (g && g.wait) {      // 이 자리 타일을 받는 중: 값을 지우고 받으면 다시
            showTip('<b>EL. …</b><small>V-World</small>', e.clientX, e.clientY);
            g.wait.p.then(() => { if (last && !raf) raf = requestAnimationFrame(frame); });
            return;
        }
        const r = g || (grid || modelBad ? calc(ll.lat, ll.lng, new Map()) : null);
        if (r) { showTip(label(r), e.clientX, e.clientY); return; }
        showTip('<small>표고 자료 받는 중…</small>', e.clientX, e.clientY);
        const my = ++seq;
        est(ll.lat, ll.lng).then(v => { if (my === seq && v && last) { if (!raf) raf = requestAnimationFrame(frame); } })
            .catch(() => { if (my === seq && last) showTip('<small>표고 자료를 받지 못했습니다</small>', last.clientX, last.clientY); });
    }
    function onMove(e) {
        if (!on || e.pointerType === 'touch') return;
        if (e.target.closest && e.target.closest('.leaflet-control, .leaflet-popup')) { hideTip(); return; }
        last = { clientX: e.clientX, clientY: e.clientY };
        if (!raf) raf = requestAnimationFrame(frame);
    }

    // ── 휴대폰: 누른 자리 ─────────────────────────────────────
    let mk = null, lastTouch = 0;
    function clearPin() { if (mk) { mk.remove(); mk = null; } }
    function pin(ll, html) {
        const m = mp();
        if (!m.getPane('elevPane')) { const p = m.createPane('elevPane', m._norotatePane || undefined); p.style.zIndex = 660; p.style.pointerEvents = 'none'; }
        const icon = L.divIcon({ className: 'elev-pin', html: `<i></i><span>${html}</span>`, iconSize: [0, 0] });
        if (mk) { mk.setLatLng(ll); mk.setIcon(icon); } else mk = L.marker(ll, { icon, pane: 'elevPane', interactive: false, keyboard: false }).addTo(m);
    }
    const otherTool = () => !!(window.__gisToolBusy && window.__gisToolBusy());
    const tapOn = () => on && Date.now() - lastTouch < 1500;      // 방금 손가락으로 누른 것
    function onMapClick(e) {
        if (!tapOn() || otherTool()) return false;
        const ll = e.latlng, my = ++seq;
        pin(ll, '<small>표고 찾는 중…</small>');
        if (!vw) est(ll.lat, ll.lng).then(r => { if (my === seq && on && r && !vw && !vwBad) pin(ll, label(r)); }).catch(() => {});      // 엔진을 받는 동안 어림값 먼저
        at(ll.lat, ll.lng).then(r => { if (my === seq && on) pin(ll, r ? label(r) : '<small>표고 값 없음</small>'); })
            .catch(() => { if (my === seq && on) pin(ll, '<small>표고 자료를 받지 못했습니다</small>'); });
        return true;
    }

    // ── 켜고 끄기 ─────────────────────────────────────────────
    let hintT = 0;
    function hint(t) {
        let h = $('elevHint');
        if (!h) { h = document.createElement('div'); h.id = 'elevHint'; (document.querySelector('.main-content') || document.body).appendChild(h); }
        h.textContent = t;
        h.style.display = t ? 'block' : 'none';
        clearTimeout(hintT);
        if (t) hintT = setTimeout(() => { h.style.display = 'none'; }, 3500);
    }
    let wired = false;
    function set(v) {
        on = !!v;
        const b = $('btnMapElev'), m = mp();
        if (b) { b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); }
        if (!on || !m) { hideTip(); clearPin(); hint(''); return; }
        if (!wired) {
            wired = true;
            const el = m.getContainer();
            el.addEventListener('pointermove', onMove, { passive: true });
            el.addEventListener('pointerleave', hideTip);
            document.addEventListener('pointerdown', (e) => { lastTouch = e.pointerType === 'touch' ? Date.now() : 0; }, { capture: true, passive: true });
            document.addEventListener('pointerup', (e) => { if (e.pointerType === 'touch') lastTouch = Date.now(); }, { capture: true, passive: true });
        }
        if (modelBad) modelBad = false;      // 앞에서 못 받았으면 다시
        const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
        hint(coarse ? '지도를 누르면 그 자리 표고가 나옵니다' : '마우스를 지도 위로 움직이면 표고가 나옵니다');
        const c = m.getCenter();
        loadVw().then(() => { if (on && last && !raf) raf = requestAnimationFrame(frame); }, () => {});
        if (!vw) est(c.lat, c.lng).catch(() => {});     // 엔진을 받는 동안 보여 줄 어림값 자료
    }
    function init() {
        const b = $('btnMapElev');
        if (b) b.addEventListener('click', (e) => { e.stopPropagation(); set(!on); });
        // 오른쪽 정보창 폭: 지도 도구가 창을 덮지 않고 비켜나게 (CSS --sp-w)
        const sp = $('sidePanel'), mc = document.querySelector('.main-content');
        if (sp && mc && window.ResizeObserver) new ResizeObserver(() => mc.style.setProperty('--sp-w', Math.round(sp.offsetWidth) + 'px')).observe(sp);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
    window.ElevPick = { isOn: () => on, set, at, onMapClick, tapOn, esc: () => { if (!on) return false; set(false); return true; }, _t: { calc, est, nodes: () => nodes, vw: () => vw, bad: () => vwBad } };
})();
