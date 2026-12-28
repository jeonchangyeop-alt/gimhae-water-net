/**
 * 수용가별 월 사용량 (2026-12-28 사용자 요청: 관리자가 올린 부과량 엑셀을 그대로 써서 대시보드 급증·0톤 목록이 최신 달까지 나오게)
 *  - 부과량 엑셀을 올릴 때(2-1 유수율분석에만 / 1.부과량검토) 파일에 든 모든 달의 수용가별 사용량을 묶음 하나로 만들어
 *    유수율 부과량과 함께 클라우드 waterManager/parts/consumer 에 저장 (js/baseData.js)
 *  - 묶음에는 수용가번호·소블럭·업종·구경·사용량만 있음. 이름·주소·전화번호는 넣지 않음 (이름은 볼 때 예전 자료·관망도 레이어에서 찾음)
 *  - 화면 자료 = 예전 consumer_charge_data.json 의 달 + 묶음의 달. 달은 모두 '사용 달'(파일 달의 한 달 전)
 */
(function () {
    'use strict';
    const KEEP = 24;        // 묶음에 남기는 달 수
    const pad = (n) => String(n).padStart(2, '0');
    const noOf = (k) => { const m = /^(\d{4})-(\d{2})$/.exec(k || ''); return m ? +m[1] * 12 + +m[2] - 1 : -1; };
    const keyOf = (n) => `${Math.floor(n / 12)}-${pad(n % 12 + 1)}`;
    const fileLabel = (k) => keyOf(noOf(k) + 1).replace('-', '.');        // 사용 달 → 파일 달 '2026.12' (부과량 현황 표기)
    /** 검침 기간 일수: 전월 16일 ~ 당월 15일 */
    const daysOf = (k) => { const n = noOf(k), y = Math.floor(n / 12), m = n % 12; return Math.round((Date.UTC(y, m, 15) - Date.UTC(y, m - 1, 16)) / 864e5) + 1; };
    const lastOf = (p) => (p && p.months && p.months.length ? noOf(p.months[p.months.length - 1]) : -1);

    /** 두 묶음 합치기. 같은 달·같은 수용가는 nw 값, 블록·업종·구경은 더 최근 달이 든 쪽 */
    function merge(old, nw) {
        if (!old || !old.no) return nw;
        if (!nw || !nw.no) return old;
        const months = [...new Set([...old.months, ...nw.months])].sort().slice(-KEEP);
        const at = new Map(), no = [], io = [], iw = [];
        old.no.forEach((n, i) => { at.set(n, no.length); no.push(n); io.push(i); iw.push(-1); });
        nw.no.forEach((n, i) => { const k = at.get(n); if (k === undefined) { no.push(n); io.push(-1); iw.push(i); } else iw[k] = i; });
        const u = {};
        months.forEach(m => {
            const a = old.u[m], b = nw.u[m];
            u[m] = no.map((_, r) => { const x = b && iw[r] >= 0 ? b[iw[r]] : null; if (x !== null && x !== undefined) return x; const y = a && io[r] >= 0 ? a[io[r]] : null; return y === undefined ? null : y; });
        });
        const first = lastOf(nw) >= lastOf(old), bl = [], bi = new Map(), cl = [], ci = new Map(), b = [], c = [], d = [];
        const put = (l, m, v) => { let i = m.get(v); if (i === undefined) { i = l.length; l.push(v); m.set(v, i); } return i; };
        const keep = no.map((_, r) => months.some(m => u[m][r] !== null));
        no.forEach((_, r) => {
            const useNew = iw[r] >= 0 && (first || io[r] < 0), p = useNew ? nw : old, i = useNew ? iw[r] : io[r];
            b.push(put(bl, bi, p.bl[p.b[i]] || '')); c.push(put(cl, ci, p.cl[p.c[i]] || '')); d.push(p.d[i] || 0);
        });
        const f = (l) => l.filter((_, r) => keep[r]);
        months.forEach(m => { u[m] = f(u[m]); });
        return { v: 1, file: first ? nw.file : old.file, months, no: f(no), bl, b: f(b), cl, c: f(c), d: f(d), u };
    }

    /** 예전 자료 파일(consumer_charge_data.json, 최근 3개월) → 같은 묶음 모양 */
    function fromBase(D) {
        if (!D || !D.blocks) return null;
        const months = (D.months || []).map(x => { const t = /(\d{4})\D+(\d{1,2})/.exec(String(x)); return t ? keyOf(+t[1] * 12 + +t[2] - 2) : ''; });
        const p = { v: 1, file: '', months: months.filter(Boolean), no: [], bl: [], b: [], cl: [], c: [], d: [], u: {} }, ci = new Map();
        p.months.forEach(m => { p.u[m] = []; });
        Object.keys(D.blocks).forEach((k, n) => {
            p.bl.push(k);
            D.blocks[k].forEach(x => {
                let i = ci.get(x.type); if (i === undefined) { i = p.cl.length; p.cl.push(x.type); ci.set(x.type, i); }
                p.no.push(String(x.cNo)); p.b.push(n); p.c.push(i); p.d.push(x.caliber);
                months.forEach((m, j) => { if (m) p.u[m].push(typeof x['m' + (j + 1)] === 'number' ? x['m' + (j + 1)] : 0); });
            });
        });
        return p;
    }

    // build_latest_consumer_data.py 와 같은 블록 이름·구경 판정
    const BLK = { '진례': '진례직결', '한림': '한림직결5', '한림중블록': '한림직결5', '한림1': '한림직결1', '한림2': '한림직결2', '한림3': '한림직결3', '한림4': '한림직결4', '망천': '망천직결', '주촌2': '주촌직결2' };
    const blkOf = (b) => { const t = String(b || '').trim(), k = BLK[t] || t; return !k || /^(null|undefined|w)$/i.test(k) ? '미분류' : k; };
    const RULE = {      // 구경: [[이보다 작으면, 하향 구경]…], [[이보다 크면, 상향 구경]… 큰 것부터]
        13: [[], [[10, 25], [4.5, 20]]], 20: [[[0.25, 15]], [[20, 32], [12, 25]]], 25: [[[1.5, 15]], [[40, 50], [25, 40]]], 32: [[[1.5, 15]], []],
        40: [[[2.5, 20], [5, 25]], [[50, 50]]], 50: [[[2.5, 20], [6, 25], [12, 32]], [[120, 75]]], 75: [[[6, 25], [15, 40], [30, 50]], []], 100: [[[6, 40], [30, 50], [50, 75]], []]
    };
    function evalDia(cal, du) {
        const r = RULE[cal] || (cal >= 150 ? [[[50, 75]], []] : [[], []]);
        for (const [t, d] of r[0]) if (du < t) return ['oversized', '과대구경', `과대구경 (하향 권고: ${d}mm)`, d];
        for (const [t, d] of r[1]) if (du > t) return ['undersized', '과소구경', `과소구경 (상향 권고: ${d}mm)`, d];
        return ['optimal', '적정', `적정 (${cal}mm)`, cal];
    }
    const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;

    /** 화면 자료: 예전과 같은 모양 {months, summary, blocks} + keys(든 달 모두)·all(모든 수용가)·use(수용가, 달) */
    function build(base, part) {
        const p = merge(fromBase(base), part);
        if (!p || !p.months || !p.months.length) return null;
        const names = new Map(), G = window.mapManager && window.mapManager.gisData;
        ((G && G.billingConsumers) || []).forEach(x => { if (x.cno && x.name) names.set(String(x.cno), x.name); });
        if (base && base.blocks) Object.values(base.blocks).forEach(l => l.forEach(x => { if (x.name) names.set(String(x.cNo), x.name); }));
        const keys = p.months, l3 = keys.slice(-3), days = l3.reduce((t, k) => t + daysOf(k), 0);
        while (l3.length < 3) l3.unshift('');
        const cols = l3.map(k => p.u[k] || null), last = cols[2], bn = p.bl.map(blkOf);
        const blocks = {}, summary = {}, all = [];
        p.no.forEach((no, i) => {
            const v = cols.map(c => (c && c[i] !== null ? c[i] : 0)), tot = r2(v[0] + v[1] + v[2]), du = r2(tot / days), cal = p.d[i] || 13, blk = bn[p.b[i]];
            const e = evalDia(cal, du);
            const c = { cNo: no, name: names.get(no) || '', block: blk, caliber: cal, type: p.cl[p.c[i]] || '가정용', m1: v[0], m2: v[1], m3: v[2], dailyUsage: du, total3m: tot, isLarge: du >= 100 || cal >= 75, evalStatus: e[1], evalDesc: e[2], evalType: e[0], recCaliber: e[3], _i: i };
            all.push(c);
            if (last[i] !== null) (blocks[blk] = blocks[blk] || []).push(c);        // 부과량 현황에는 가장 최근 달에 있는 수용가만
        });
        Object.keys(blocks).forEach(b => {
            const l = blocks[b], big = l.filter(c => c.isLarge), sum = (a) => r1(a.reduce((t, c) => t + c.dailyUsage, 0)), n = (t) => l.filter(c => c.evalType === t).length;
            const td = sum(l), ld = sum(big), ov = n('oversized'), un = n('undersized');
            summary[b] = { totalCount: l.length, totalDailyUsage: td, largeCount: big.length, largeDailyUsage: ld, largeRatio: td > 0 ? r1(ld / td * 100) : 0, oversizedCount: ov, undersizedCount: un, optimalCount: n('optimal'), unfitCount: ov + un };
        });
        const lab = l3.map(k => (k ? fileLabel(k) : '-'));
        return { version: lab[2], months: lab, monthLabels: lab, file: p.file || '', summary, blocks, keys, all, use: (c, k) => { const x = p.u[k] ? p.u[k][c._i] : null; return x === undefined ? null : x; } };
    }

    window.ConsumerCharge = { merge, build, fromBase, daysOf, keyOf, noOf };
})();
