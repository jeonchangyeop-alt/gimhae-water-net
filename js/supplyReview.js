/**
 * 김해관망관리 - 공급량 '확인 필요' 판별과 담당자 판단 (js/supplyReview.js, 2026-12-03)
 *
 * 자동 보정(cloudSync.js computeSupplyGapFill: 나눠 채움·되돌아간 값·적산 차이)을 하고 나서도 애매한 날을 찾아
 * 유수율 산정에서 '우선 제외'하고, 담당자가 [적용]을 체크하면 다시 넣음. 값의 크기만으로 버리지 않음:
 *  - 급증(앞뒤 정상일 중앙값의 2.5배 넘게, 하루·이틀만) + 야간최소는 그대로  → 확인 필요 (계측 오류일 수도, 일시 사용일 수도)
 *  - 급증 + 야간최소도 1.3배 넘게 함께 오름                                  → 그대로 사용, '누수 의심' 표시만 (중요 자료)
 *  - 3일 이상 새 수준이 이어짐                                               → 그대로 사용 (블록화·구역 변경·밸브 조작 등)
 *  - 급감(0.4배 미만, 하루·이틀만)                                           → 확인 필요
 *  - 급감 + 일공급량 < 야간최소×24×0.7 (하위 블록 없는 계측만)              → 자동 제외 '일부만 들어옴' (물리적으로 불가)
 * 판단 저장: Firebase waterManager/supplyReview(_dev)/{날짜}/{블록키} = {b, use, by, at, note}
 *   (테스트는 window.__supplyReviewDb 에 가짜 저장소). 모두가 같은 판단으로 계산됨.
 */
(function () {
    'use strict';

    const IS_DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const BASE = IS_DEV ? 'waterManager/supplyReview_dev' : 'waterManager/supplyReview';
    const LS = 'supply_review_v1' + (IS_DEV ? '_dev' : '');
    const SPIKE = 2.5, DROP = 0.4, MNF_UP = 1.3;
    const has = (v) => typeof v === 'number' && isFinite(v);
    const median = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
    const canon = (b) => (window.canonSupplyName ? window.canonSupplyName(b) : b);
    const keyOf = (b) => String(canon(b)).replace(/[.#$\[\]\/]/g, '_');

    // ── 담당자 판단 ──
    let decisions = {};   // {날짜: {블록키: {b, use, by, at, note}}}
    try { decisions = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { decisions = {}; }
    function getDb() {
        if (window.__supplyReviewDb) return window.__supplyReviewDb;
        try { if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) return firebase.database(); } catch (e) {}
        return null;
    }
    let listening = false, refreshTimer = null;
    function listen() {
        if (listening) return;
        const db = getDb();
        if (!db) { setTimeout(listen, 3000); return; }
        listening = true;
        db.ref(BASE).on('value', (snap) => {
            const v = (snap && snap.val && snap.val()) || {};
            const changed = JSON.stringify(v) !== JSON.stringify(decisions);
            decisions = v;
            try { localStorage.setItem(LS, JSON.stringify(decisions)); } catch (e) {}
            if (changed) refreshViews();
        });
    }
    function refreshViews() {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => {
            if (typeof window.onCloudDataRefreshed === 'function') { try { window.onCloudDataRefreshed(); } catch (e) { console.warn('[SupplyReview]', e); } }
            document.dispatchEvent(new CustomEvent('supply-review-changed'));
        }, 120);
    }
    function decision(b, d) { const x = decisions[d]; return x ? x[keyOf(b)] || null : null; }
    async function decide(b, d, use, note) {
        const by = ((document.getElementById('inputSurveyor') || {}).value || '').trim() || (localStorage.getItem('surveyor_name') || '') || '담당자';
        const rec = use === null ? null : { b: canon(b), use: !!use, by, at: new Date().toISOString(), note: note || '' };
        (decisions[d] = decisions[d] || {});
        if (rec) decisions[d][keyOf(b)] = rec; else delete decisions[d][keyOf(b)];
        try { localStorage.setItem(LS, JSON.stringify(decisions)); } catch (e) {}
        const db = getDb();
        if (db) {
            try { await db.ref(`${BASE}/${d}/${keyOf(b)}`).set(rec); }
            catch (e) { alert('판단을 저장하지 못했습니다: ' + (e && e.message)); }
        }
        refreshViews();
    }

    // ── 블록별 판별 (자료가 바뀌면 다시) ──
    let cache = new Map(), cacheVer = -1;
    let calendar = null;
    function cal() {
        const sd = (window.GlobalWaterData && window.GlobalWaterData.supplyData) || {};
        const days = Object.keys(sd).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
        if (!days.length) return [];
        const out = [];
        const p = days[0].split('-').map(Number), q = days[days.length - 1].split('-').map(Number);
        for (let dt = new Date(p[0], p[1] - 1, p[2]); dt <= new Date(q[0], q[1] - 1, q[2]); dt.setDate(dt.getDate() + 1)) out.push(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`);
        return out;
    }
    function analyze(block) {
        const ver = window.__supplyDataVer || 0;
        if (ver !== cacheVer) { cache = new Map(); cacheVer = ver; calendar = cal(); }
        if (cache.has(block)) return cache.get(block);
        const days = calendar || (calendar = cal());
        const special = /배수지|정수장/.test(block);
        const gnf = window.getNetFlow;
        const v = days.map(d => { const x = gnf ? gnf(d, block, 'totalSupply', true, 'net') : null; return has(x) && x > 0 && (special || x < 20000) ? x : null; });
        const mn = days.map(d => { const x = gnf ? gnf(d, block, 'nightMin', true, 'net') : null; return has(x) && x > 0 && x < 10000 ? x : null; });
        const name = canon(block);
        const leaf = !((window.GlobalWaterData.supplyDeps || {})[name] || []).length;
        const res = new Map();
        const n = days.length;
        const nbOf = (i0, i1, arr) => {
            const a = [];
            for (let k = i0 - 1, c = 0; k >= 0 && c < 7; k--) if (arr[k] !== null) { a.push(arr[k]); c++; }
            for (let k = i1 + 1, c = 0; k < n && c < 7; k++) if (arr[k] !== null) { a.push(arr[k]); c++; }
            return a.length >= 4 ? median(a) : null;
        };
        for (let i = 0; i < n; i++) {
            if (v[i] === null) continue;
            const nb0 = nbOf(i, i, v);
            if (!nb0) continue;
            const up = v[i] > SPIKE * nb0, down = v[i] < DROP * nb0;
            if (!up && !down) continue;
            // 같은 쪽으로 벗어난 날이 몇 날 이어지는지 (3일 이상이면 수준 변화 → 그대로 사용)
            let j = i;
            while (j + 1 < n && v[j + 1] !== null && (up ? v[j + 1] > SPIKE * nb0 : v[j + 1] < DROP * nb0)) j++;
            const len = j - i + 1;
            if (len >= 3) { i = j; continue; }
            const nb = nbOf(i, j, v) || nb0, mnb = nbOf(i, j, mn);
            for (let k = i; k <= j; k++) {
                const mUp = mn[k] !== null && mnb && mn[k] >= MNF_UP * mnb;
                let kind, auto;
                if (up) { kind = mUp ? 'leak' : 'spike'; auto = mUp ? 'use' : 'review'; }
                else if (leaf && mn[k] !== null && v[k] < mn[k] * 24 * 0.7) { kind = 'partial'; auto = 'exclude'; }
                else { kind = 'drop'; auto = 'review'; }
                res.set(days[k], { kind, auto, v: v[k], nb: Math.round(nb), m: mn[k], mnb: mnb !== null ? +mnb.toFixed(1) : null, ratio: +(v[k] / nb).toFixed(2), len });
            }
            i = j;
        }
        cache.set(block, res);
        return res;
    }
    function status(block, d) {
        const r = analyze(block).get(d) || null;
        const dec = decision(block, d);
        return r || dec ? Object.assign({}, r || { kind: 'manual', auto: 'use' }, { dec }) : null;
    }
    // 유수율 계산에서 뺄 날인지: 확인 필요·자동 제외는 [적용] 체크 전까지 뺌, 담당자가 제외로 정한 날도 뺌
    function excluded(block, d) {
        const dec = decision(block, d);
        if (dec) return dec.use === false;
        const r = analyze(block).get(d);
        return !!r && (r.auto === 'review' || r.auto === 'exclude');
    }
    const KIND_TEXT = { spike: '급증 (야간최소 그대로)', drop: '급감', partial: '일부만 들어옴', leak: '급증 + 야간최소 동반 (누수 의심)', manual: '담당자 판단' };
    window.SupplyReview = { analyze, status, excluded, decide, decision, KIND_TEXT, _decisions: () => decisions };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(listen, 1500));
    else setTimeout(listen, 1500);
})();
