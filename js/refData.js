/**
 * 유수율·목표유수율·계통도 기준 자료 받기 (2026-12-21 사용자 요청, 접근 관리 4단계)
 *
 *  예전에는 공개되는 프로그램 파일(js/topologyData.js·verifiedYieldData.js·targetYieldStandardData.js) 안에 수치가 들어 있었음
 *  → data/ref_tables.json 한 파일로 모아 다른 자료 파일처럼 클라우드에서 로그인한 사람만 받음 (js/dataFiles.js).
 *    { topology: 권역별 계통도, additions: 나중에 더한 블록, verified: 유수율 검증값, target: 기준·목표유수율 }
 *  고칠 때: data/ref_tables.json 을 고친 뒤 사이트 [내 계정 → 자료 올리기 → 파일 골라서 올리기].
 *
 *  화면은 예전 이름(window.KIMHAE_TOPOLOGY_DATA 등)으로 그대로 읽음. 늦게 오면 계통도와 유수율 화면을 다시 그림.
 */
(function () {
    'use strict';
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));

    function put(d) {
        window.KIMHAE_TOPOLOGY_DATA = d.topology;
        window.KIMHAE_TOPOLOGY_ADDITIONS = d.additions || [];
        window.VERIFIED_YIELD_DATA = d.verified;
        window.TARGET_YIELD_STANDARDS = d.target;
        window.RefData.loaded = true;
        const T = window.topologyManager;
        if (T && !T.undoStack.length) T.switchRegion(T.currentRegion);      // 받는 동안 비어 있던 계통도
        const G = window.GlobalWaterData;
        if (G && Object.keys(G.supplyData || {}).length && typeof window.onCloudDataRefreshed === 'function') window.onCloudDataRefreshed();
        document.dispatchEvent(new CustomEvent('ref-data-ready'));
    }
    async function load() {
        for (let k = 0; ; k++) {
            try {
                const r = await window.DataFiles.get('ref_tables.json');
                const d = r.ok ? await r.json() : null;
                if (!d || !d.verified) throw new Error('유수율·계통도 기준 자료가 클라우드에 없습니다. 관리자가 [자료 올리기]에서 ref_tables.json 을 올려야 합니다');
                put(d);
                return true;
            } catch (e) {
                console.warn('[기준 자료] 받지 못함:', e && e.message);
                if (k >= 2) return false;
                await wait(5000);
            }
        }
    }
    window.RefData = { loaded: false, ready: null, soon: (ms) => Promise.race([window.RefData.ready, wait(ms)]) };
    window.RefData.ready = load();
})();
