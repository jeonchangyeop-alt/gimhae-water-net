/**
 * 관망 자료 불러오기 (2026-12-16 속도 개선)
 *  - data/gimhae_gis_pack.json(작게 묶은 파일, build_gis_pack.py 가 만듦)을 받아 예전 data/gimhae_gis_dataset.js 와 똑같은 모양으로 풉니다.
 *    받는 크기 8.6MB → 4.4MB. 화면(메뉴·배경지도)을 먼저 띄우고 뒤에서 받으므로 받는 동안에도 다른 메뉴를 쓸 수 있습니다.
 *  - 받기 시작은 index.html 맨 위에서 함(window.__gisPackReq). 주소에 파일 내용 번호(?v=)가 붙어 있어 한 번 받으면 다시 받지 않습니다.
 *  - 실패하거나 파일로 바로 연 경우(file://)에는 예전 파일(gimhae_gis_dataset.js)을 불러옵니다.
 *  window.GisPack.ready = 다 풀린 자료를 주는 Promise (실패하면 null)
 */
(function () {
    'use strict';
    const E7 = 1e7;
    const pause = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });   // 화면이 멈추지 않게 잠깐 쉼

    function idMaker(p) {
        const pre = p[0] + '-', gaps = p[1];
        let k = 0, off = 0;
        return (i) => { while (k < gaps.length && gaps[k][0] <= i) off = gaps[k++][1]; return pre + (i + 1 + off); };
    }
    const fix1 = (v) => (Number.isInteger(v) ? v + '.0' : String(v));
    function pipes(o) {
        const out = new Array(o.n), id = idMaker(o.id), xy = o.xy, md = o.mat.d, mi = o.mat.i, lb = o.lbl === undefined ? null : o.lbl.split('\n');
        let p = 0, y = 0, x = 0;
        for (let i = 0; i < o.n; i++) {
            const n = o.np[i], cs = new Array(n);
            for (let k = 0; k < n; k++) { y += xy[p++]; x += xy[p++]; cs[k] = [y / E7, x / E7]; }
            const dia = o.dia[i], len = o.len[i];
            if (lb) {
                let s = lb[i];
                if (s.charCodeAt(0) === 61) s = s.slice(1);   // '=' 로 시작하면 적힌 그대로
                else { const a = s.split('/'); s = a[0] + '/' + a[1] + '/Ø' + dia + '/L' + fix1(len) + '/D' + a[2]; }
                out[i] = { id: id(i), dia, mat: md[mi[i]], len, coordinates: cs, pip_lbl: s };
            } else out[i] = { id: id(i), dia, mat: md[mi[i]], len, coordinates: cs };
        }
        (o.brk || []).forEach(b => { out[b[0]].brk = b[1]; });   // 여러 토막 관로: 새 토막이 시작하는 꼭지점 번호 (2026-12-30)
        return out;
    }
    function valves(o) {
        const out = new Array(o.n), id = idMaker(o.id), xy = o.xy, c = o.cde, t = o.cat, m = o.name;
        let p = 0, y = 0, x = 0;
        for (let i = 0; i < o.n; i++) {
            y += xy[p++]; x += xy[p++];
            const v = { id: id(i), cde: c.d[c.i[i]], cat: t.d[t.i[i]], name: m.d[m.i[i]], dia: o.dia[i], turn: o.turn[i], lat: y / E7, lng: x / E7, facilityType: 'VALVE' };
            if (o.off[i] !== -1) v.off = o.off[i];
            out[i] = v;
        }
        return out;
    }
    function consumers(o) {
        const out = new Array(o.n), id = idMaker(o.id), xy = o.xy, b = o.blk, t = o.cat, c = o.cls;
        const nm = o.name.split('\n'), cno = o.cno.split('\n'), mno = o.mno.split('\n'), ad = o.addr.split('\n'), od = o.oaddr.split('\n');
        let p = 0, y = 0, x = 0;
        for (let i = 0; i < o.n; i++) {
            y += xy[p++]; x += xy[p++];
            out[i] = { id: id(i), name: nm[i], cno: cno[i], mno: mno[i], blk: b.d[b.i[i]], addr: ad[i], oaddr: od[i], cat: t.d[t.i[i]], dia: o.dia[i], use: o.use[i], day: o.day[i], cls: c.d[c.i[i]], lat: y / E7, lng: x / E7 };
        }
        return out;
    }
    async function unpack(o) {
        if (!o || o.v !== 1) throw new Error('모르는 형식');
        const g = Object.assign({}, o.plain);
        for (const k of ['pipesLm', 'pipesLm2', 'servicePipes']) { await pause(); g[k] = pipes(o[k]); o[k] = null; }
        await pause(); g.valves = valves(o.valves);
        await pause(); g.billingConsumers = consumers(o.billingConsumers);
        await pause();
        return g;
    }
    function oldFile() {
        return new Promise((res) => {
            const s = document.createElement('script');
            s.src = 'data/gimhae_gis_dataset.js?v=20261230A';
            s.onload = () => res(window.GIMHAE_GIS_DATA || null);
            s.onerror = () => res(null);
            document.head.appendChild(s);
        });
    }
    async function load() {
        const t0 = performance.now();
        const first = window.__gisPackReq, D = window.DataFiles, name = 'gimhae_gis_pack.json';
        window.__gisPackReq = null;
        // 첫 번째는 미리 받기 시작한 것, 안 되면(끊김·기기에 잘못 남은 것) 새로 한 번 더 받음
        // (2026-12-21) DataFiles = 이 기기에 보관한 것 → 사이트 → 클라우드(로그인한 사람만)
        for (const req of location.protocol === 'file:' ? [] : [() => (first ? first.then(r => r || D.get(name)) : D.get(name)), () => D.get(name, { fresh: true })]) {
            try {
                const r = await req();
                if (!r || !r.ok) throw new Error(r ? 'HTTP ' + r.status : '연결 안 됨');
                window.__gisPackVer = (r.headers && r.headers.get('x-ver')) || '';      // 화면에 나온 판 (js/dataFiles.js 새 자료 알림)
                const o = await r.json(), t1 = performance.now();
                const job = unpack(o);
                if (window.GisPack) window.GisPack.unpacking = job.catch(() => null);   // js/baseData.js 가 계산을 잠깐 미룸
                const g = await job;
                window.GisPack.unpacking = null;
                console.log(`[GisPack] 관망 자료: 받기·읽기 ${Math.round(t1 - t0)}ms, 풀기 ${Math.round(performance.now() - t1)}ms`);
                return g;
            } catch (e) { console.warn('[GisPack] 묶은 자료를 쓰지 못함:', e && e.message); }
        }
        if (D && !D.SITE) return null;      // 공개 사이트에는 예전 파일도 없음
        console.warn('[GisPack] 예전 파일(gimhae_gis_dataset.js)을 불러옵니다.');
        return oldFile();
    }
    window.GisPack = { ready: load().then(g => { if (g) window.GIMHAE_GIS_DATA = g; return g; }), unpack };
})();
