/**
 * 김해관망관리 - 클라우드 실시간 중앙 동기화 엔진 (Firebase Realtime Database)
 * 1. 기존 프로젝트(water-manager-85b72) 배포 데이터 100% 자동 동기화
 * 2. JSZip 기반 초경량 데이터 압축 / 해제
 * 3. 블록명 표준 정규화 매핑 (Alias Dictionary)
 * 4. 상하위 수리 종속 순유량 차감 엔진 (getNetFlow)
 * 5. 5대 기초자료(공급량, 부과량, 누수수리, 목표유수율, 관망도GIS) 파싱 및 클라우드 배포
 */

const CLOUD_FIREBASE_CONFIG = {
    apiKey: "AIzaSyAjMWA6U0GbpqLQjGrwSb6HmfHDog_COC8",
    authDomain: "gimhae-water-net.firebaseapp.com",
    databaseURL: "https://gimhae-water-net-default-rtdb.firebaseio.com",
    projectId: "gimhae-water-net",
    storageBucket: "gimhae-water-net.firebasestorage.app",
    messagingSenderId: "89194434025",
    appId: "1:89194434025:web:96c734cc25ce094d50cf78"
};

// 전역 물 관리 통합 상태
window.GlobalWaterData = {
    supplyData: {},      // { 'YYYY-MM-DD': { '블록명': { totalSupply, nightMin, ... } } }
    chargeData: {},      // { 'YYYY-MM': { '블록명': billedUsage } }
    repairData: {},      // { '블록명': ['2025-05-22', ...] }
    targetYieldData: {}, // { '블록명': { std: 70, target: 85 } }
    supplyDeps: {},      // { '부모블록': [{ name: '자식', type: 'subtract|include' }] }
    chargeDeps: {},      // { '부모블록': ['자식1', '자식2'] }
    metadata: null
};

let cloudDb = null;
let isCloudReady = false;

/**
 * 블록명 표준 정규화 (엑셀과 계통도 간 명칭 불일치 자동 매핑)
 */
function getNormalizedBlockName(name, sheetName = '') {
    if (!name) return "";
    const cleanName = String(name).trim();
    const cleanSheet = String(sheetName || '').trim();

    // 1. 직결 및 중블록 처리
    if (cleanSheet.includes('중블록') || cleanName === '한림중블록' || cleanName === '진례직결' || cleanName === '망천직결' || cleanName === '주촌직결2') {
        if (cleanName === '진례' || cleanName === '진례직결') return '진례직결';
        if (cleanName === '한림' || cleanName === '한림중블록') return '한림직결5';
        if (cleanName === '망천' || cleanName === '망천직결') return '망천직결';
        if (cleanName === '주촌2' || cleanName === '주촌직결2') return '주촌직결2';
    }

    if (cleanName === '한림5') return '한림5';

    // 2. 동의어 매핑 사전
    const mapping = {
        '진례': '진례직결',
        '진례직결': '진례직결',
        '한림': '한림직결5',
        '한림중블록': '한림직결5',
        '한림1': '한림직결1',
        '한림2': '한림직결2',
        '한림3': '한림직결3',
        '한림4': '한림직결4',
        '망천': '망천직결',
        '망천직결': '망천직결',
        '주촌2': '주촌직결2',
        '주촌직결2': '주촌직결2'
    };

    if (mapping[cleanName]) return mapping[cleanName];
    return cleanName;
}

/**
 * 빠진 날 나눠 채우기 (2026-12-03)
 *  계측이 며칠 안 들어오다가 다음 날 값이 크게 들어오면(그날 적산 시작값이 0 이라 '적산 끝값 전체'가 하루 공급량으로 들어옴),
 *  실제 그 동안의 공급량 = 그날 적산 끝값 − 마지막으로 들어온 날의 적산 끝값 을 '빠진 날 + 그날' 일수로 나눔.
 *  나눈 값이 앞뒤 정상일(최대 7일씩) 공급량 중앙값의 ±35% 안이면 그 값으로 빠진 날과 그날을 모두 채움.
 *  적산값이 없는 자료는 그날 값 자체를 일수로 나눠 같은 방법으로 봄.
 *  - 원본 supplyData 는 건드리지 않음 (관리자 '기초자료 배포'로 채운 값이 클라우드에 올라가지 않게) → 겹쳐 보는 표 SUPPLY_GAP_FILL
 *  - getNetFlow 의 totalSupply 가 이 표를 먼저 봄 → 유수율 리포트·공급량 분석·현대화관리·블록 정보 모두 같은 값
 *  - 예: 2025-12-05~07 전 계측 결측, 12-08 한림직결5 = 14,180,139(적산 끝값) → (14,180,139 − 14,146,482) ÷ 4 = 8,414 m³/일
 */
const GAP_FILL_TOL = 0.35;      // 앞뒤 정상일 중앙값과의 차이 허용 비율
const GAP_FILL_MAX_DAYS = 31;
// 적은 날·많은 날 짝 기준 (2026-12-11 다시 정함, 사용자 지적: 감독은 요일을 보지 않고 빠지거나 튀는 값만 고침)
//  - 감독 보정 시트의 짝 205개를 보면 적은 날이 주변의 절반 이상인 짝은 거의 그대로 둠(예: 활천5 2026-02-22 314 · 02-23 581)
//  - 적은 날 < 주변 0.5배 그리고 많은 날 > 1.4배일 때만 나눔 → 감독과 같게 나눔 40 · 감독은 그대로 10 · 감독만 나눔 13
//  - 비교용: window.__LH_OPT = {low, high} 또는 {off:true}
const LH_LOW = 0.5, LH_HIGH = 1.4, LH_TOL = 0.2;
let SUPPLY_GAP_FILL = {};        // {날짜: {계측명: {v, n, total, from, to, orig, nb}}}
let SUPPLY_GAP_FILL_LOG = [];
let GAP_FILL_OFF = false;        // true 면 나눠 채우기 전 값으로 계산 (보정 내역의 '기존' 값)
let SUPPLY_EXTRA = null;         // data/supply_extra.json (계측 자료에 없는 외부 자료, 예: 매리1·2배수지 유출량)
(function loadSupplyExtra() {
    if (typeof fetch !== 'function' || location.protocol === 'file:') return;
    fetch('data/supply_extra.json?v=20261203A').then(r => (r.ok ? r.json() : null)).then(j => {
        if (!j || !j.data) return;
        SUPPLY_EXTRA = j;
        const sd = window.GlobalWaterData && window.GlobalWaterData.supplyData;
        if (sd && Object.keys(sd).length > 2) {
            try { computeSupplyGapFill(); } catch (e) { console.warn('[CloudSync] 외부 자료 반영 생략:', e); }
            if (typeof window.onCloudDataRefreshed === 'function') { try { window.onCloudDataRefreshed(); } catch (e) {} }
        }
    }).catch(() => {});
})();

function computeSupplyGapFill() {
    const t0 = (typeof performance !== 'undefined') ? performance.now() : 0;
    const sd = (window.GlobalWaterData && window.GlobalWaterData.supplyData) || {};
    const days = Object.keys(sd).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    SUPPLY_GAP_FILL = {};
    SUPPLY_GAP_FILL_LOG = [];
    if (days.length < 3) { window.SUPPLY_GAP_FILL = SUPPLY_GAP_FILL; return; }
    // 달력 (처음~마지막 날)
    const cal = [];
    const toKey = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const p = days[0].split('-').map(Number), q = days[days.length - 1].split('-').map(Number);
    for (let dt = new Date(p[0], p[1] - 1, p[2]); dt <= new Date(q[0], q[1] - 1, q[2]); dt.setDate(dt.getDate() + 1)) cal.push(toKey(dt));
    const meters = new Set();
    days.forEach(d => Object.keys(sd[d] || {}).forEach(m => meters.add(m)));
    const lhOpt = window.__LH_OPT || {};
    const lhLow = lhOpt.low || LH_LOW, lhHigh = lhOpt.high || LH_HIGH;
    const num = (v) => (typeof v === 'number' && isFinite(v) ? v : (typeof v === 'string' && v !== '' && !isNaN(+v) ? +v : null));
    const median = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
    meters.forEach(m => {
        const rec = cal.map(d => (sd[d] && sd[d][m]) || null);
        const tot = rec.map(r => (r ? num(r.totalSupply) : null));
        const aS = rec.map(r => (r ? num(r.accStart) : null));
        const aE = rec.map(r => (r ? num(r.accEnd) : null));
        // 정상일: 값이 있고, 적산값이 있으면 시작값도 들어온 날
        const normal = (i) => tot[i] !== null && tot[i] > 0 && (aE[i] === null || (aS[i] !== null && aS[i] > 0));
        const nbMedian = (i0, i1) => {
            const v = [];
            for (let i = i0, c = 0; i >= 0 && c < 7; i--) if (normal(i)) { v.push(tot[i]); c++; }
            for (let i = i1, c = 0; i < cal.length && c < 7; i++) if (normal(i)) { v.push(tot[i]); c++; }
            return v.length >= 3 ? median(v) : null;
        };
        // (가) 되돌아간 값: 하루 튀고 다음 날 같은 크기만큼 마이너스(적산이 갔다가 그대로 돌아옴) → 두 날 모두 '자료 없음'
        //     (예: 내외4 2026-02-21 15,687 / 02-22 −15,687). 앞뒤 적산값으로 나눠 채울 수 있으면 아래 (다)에서 다시 채움
        for (let i = 0; i + 1 < cal.length; i++) {
            if (tot[i] !== null && tot[i] > 0 && tot[i + 1] !== null && tot[i + 1] < 0 && Math.abs(tot[i] + tot[i + 1]) <= Math.max(1, tot[i] * 0.02)) {
                for (const k of [i, i + 1]) {
                    (SUPPLY_GAP_FILL[cal[k]] = SUPPLY_GAP_FILL[cal[k]] || {})[m] = { v: null, kind: 'cancel', orig: tot[k] };
                    tot[k] = null; aS[k] = null; aE[k] = null;
                }
                SUPPLY_GAP_FILL_LOG.push({ meter: m, kind: 'cancel', from: cal[i], to: cal[i + 1], orig: SUPPLY_GAP_FILL[cal[i]][m].orig });
                i++;
            }
        }
        // (가-2) 음수·양수 짝: 이웃한 두 날 중 하루가 마이너스, 다른 날이 크게 플러스이고 두 날 합이 '정상 이틀치'에 가까우면
        //       합을 반씩 나눔 (2026-12-03 사용자 요청, 감독 엑셀과 같은 방식. 예: 구산4 2025-06-09/10)
        for (let i = 0; i + 1 < cal.length; i++) {
            const a = tot[i], b = tot[i + 1];
            if (a === null || b === null || !((a < 0 && b > 0) || (a > 0 && b < 0))) continue;
            const sum = a + b;
            if (sum <= 0) continue;
            const nb = nbMedian(i - 1, i + 2);
            if (!nb || nb <= 0 || Math.abs(sum / 2 - nb) / nb > GAP_FILL_TOL) continue;
            const per = sum / 2;
            const info = { v: Math.round(per), kind: 'fill', pair: true, n: 2, total: sum, from: cal[i - 1] || cal[i], to: cal[i + 1], nb: Math.round(nb) };
            for (const k of [i, i + 1]) {
                (SUPPLY_GAP_FILL[cal[k]] = SUPPLY_GAP_FILL[cal[k]] || {})[m] = Object.assign({ orig: tot[k] }, info);
                tot[k] = per; aS[k] = null;
            }
            aE[i] = null;
            SUPPLY_GAP_FILL_LOG.push({ meter: m, kind: 'fill', pair: true, from: cal[i], to: cal[i + 1], n: 2, total: sum, per: Math.round(per), nb: Math.round(nb), orig: b });
            i++;
        }
        // (가-3) 적은 날·많은 날 짝: 계측이 하루 늦게 따라잡아 하루는 적고(주변 0.5배 미만) 이웃한 날은 많을(1.4배 넘음) 때
        //       2~3일 합을 일수로 나눈 값이 앞뒤 정상일 중앙값 ±20% 안이면 그 값으로 (2026-12-04 사용자 요청, 감독 방식)
        //       예: 한림3 2026-08-04 491 · 08-05 2,373 → 각 1,432 / 07-22 437 · 07-23 0 · 07-24 3,317 → 각 1,251
        for (let i = 0; !lhOpt.off && i + 1 < cal.length; i++) {
            const nb = nbMedian(i - 1, i + 3);
            if (!nb || nb <= 0) continue;
            const free = (k) => tot[k] !== null && tot[k] >= 0 && !(SUPPLY_GAP_FILL[cal[k]] && SUPPLY_GAP_FILL[cal[k]][m]);
            const lo = (k) => free(k) && tot[k] < lhLow * nb, hi = (k) => free(k) && tot[k] > lhHigh * nb;
            let len = 0;
            if ((lo(i) && hi(i + 1)) || (hi(i) && lo(i + 1))) len = 2;
            else if (i + 2 < cal.length && lo(i) && lo(i + 1) && hi(i + 2)) len = 3;
            if (!len) continue;
            const nb2 = nbMedian(i - 1, i + len) || nb;
            let sum = 0;
            for (let k = i; k < i + len; k++) sum += tot[k];
            const per = sum / len, o0 = tot[i];
            if (Math.abs(per - nb2) / nb2 > LH_TOL) continue;
            const info = { v: Math.round(per), kind: 'fill', lh: true, n: len, total: sum, from: cal[i - 1] || cal[i], to: cal[i + len - 1], nb: Math.round(nb2) };
            for (let k = i; k < i + len; k++) {
                (SUPPLY_GAP_FILL[cal[k]] = SUPPLY_GAP_FILL[cal[k]] || {})[m] = Object.assign({ orig: tot[k] }, info);
                tot[k] = per; aS[k] = null;
            }
            SUPPLY_GAP_FILL_LOG.push({ meter: m, kind: 'fill', lh: true, from: cal[i], to: cal[i + len - 1], n: len, total: sum, per: Math.round(per), nb: Math.round(nb2), orig: o0 });
            i += len - 1;
        }
        // (나) 그날 기록이 앞뒤가 안 맞으면(마이너스, 적산 끝 < 적산 시작) '그날 적산 끝 − 전날 적산 끝'으로 바로잡음
        //     앞뒤 날(각 7일)의 같은 차이 중앙값 ±35% 안일 때만. 예: 덕산정수장(상동라인) 2026-04~ 시작값이 다른 칸에서 와서 매일 −111만
        const d1 = cal.map((_, i) => (i > 0 && aE[i] !== null && aE[i - 1] !== null && aE[i - 1] > 0 && aE[i] > 0 && aE[i] >= aE[i - 1]) ? aE[i] - aE[i - 1] : null);
        for (let i = 1; i < cal.length; i++) {
            const bad = tot[i] !== null && (tot[i] < 0 || (aS[i] !== null && aS[i] > 0 && aE[i] !== null && aE[i] > 0 && aE[i] < aS[i]));
            if (!bad || d1[i] === null || d1[i] <= 0) continue;
            const ref = [];
            for (let k = Math.max(1, i - 7); k <= Math.min(cal.length - 1, i + 7); k++) if (k !== i && d1[k] !== null && d1[k] > 0) ref.push(d1[k]);
            const r = ref.length >= 3 ? median(ref) : null;
            if (!r || Math.abs(d1[i] - r) / r > GAP_FILL_TOL) continue;
            (SUPPLY_GAP_FILL[cal[i]] = SUPPLY_GAP_FILL[cal[i]] || {})[m] = { v: Math.round(d1[i]), kind: 'acc', orig: tot[i], nb: Math.round(r) };
            SUPPLY_GAP_FILL_LOG.push({ meter: m, kind: 'acc', from: cal[i], to: cal[i], orig: tot[i], per: Math.round(d1[i]), nb: Math.round(r) });
            tot[i] = d1[i];
        }
        const off = (i, nb) => tot[i] === null || Math.abs(tot[i] - nb) / nb > GAP_FILL_TOL;   // 그날 값이 이상함(0·크게 다름)
        const tryFill = (last, j, nb) => {
            let total = null;
            if (aE[j] !== null && aE[last] !== null && aE[last] > 0 && aE[j] >= aE[last]) total = aE[j] - aE[last];
            else if (j - last - 1 > 0 && tot[j] !== null && tot[j] > 0) {
                // 적산값을 못 쓰는 경우(계량기 교체·초기화로 끝값이 앞보다 작음): 그날 값 + 사이에 일부 들어온 값
                total = tot[j];
                for (let k = last + 1; k < j; k++) if (tot[k] !== null && tot[k] > 0) total += tot[k];
            }
            if (total === null) return false;
            const n = j - last, per = total / n;
            if (Math.abs(per - nb) / nb > GAP_FILL_TOL) return false;
            const info = { v: Math.round(per), kind: 'fill', n, total, from: cal[last], to: cal[j], nb: Math.round(nb) };
            for (let k = last + 1; k <= j; k++) (SUPPLY_GAP_FILL[cal[k]] = SUPPLY_GAP_FILL[cal[k]] || {})[m] = Object.assign({ orig: tot[k] }, info);
            SUPPLY_GAP_FILL_LOG.push({ meter: m, kind: 'fill', from: cal[last + 1], to: cal[j], n, total, per: Math.round(per), nb: Math.round(nb), orig: tot[j] });
            return true;
        };
        let last = -1;   // 마지막으로 값이 들어온 날 (적산 끝값을 믿을 수 있는 날)
        for (let i = 0; i < cal.length; i++) {
            // 결측으로 보는 날: 기록 없음 / 공급량 0 인데 적산값이 안 움직임(계량기 멈춤) / 적산 끝값 0·마이너스 공급량(깨진 기록)
            //  (예: 구산4 2025-11-27~30 0, 12-01 9,602 몰림 → 11-25 끝값부터 12-01 끝값까지 6일로 나눔)
            const stuck = tot[i] === 0 && aE[i] !== null && last >= 0 && aE[last] !== null && aE[i] === aE[last];
            const broken = (aE[i] !== null && aE[i] <= 0 && tot[i] !== null && tot[i] < 0) || (tot[i] !== null && tot[i] < 0 && aE[i] === null);
            // 계량기 값이 0 으로 내려간 채 멈춘 날(적산 끝값 0, 공급량 0): 초기화 뒤 아직 안 셈 → 결측
            //  (예: 북부1 2025-12-02 −8,291,352 → 12-03~18 끝값 0 → 12-19 57,342 = 12-02~19 18일치, 감독도 ÷18)
            const zeroed = tot[i] === 0 && aE[i] === 0;
            const has = !stuck && !broken && !zeroed && (tot[i] !== null || aE[i] !== null);
            if (!has) continue;
            const gap = last >= 0 ? i - last - 1 : 0;
            const resetStart = aE[i] !== null && aE[i] > 0 && aS[i] !== null && aS[i] === 0 && last >= 0 && aE[last] !== null && aE[last] > 0;
            if (last >= 0 && (gap > 0 || resetStart) && gap < GAP_FILL_MAX_DAYS) {
                const nb = nbMedian(last, i + 1);
                if (nb && nb > 0 && (gap > 0 || off(i, nb))) {
                    // 결측 바로 앞에도 이상한 날(0·크게 다름)이 있으면 그날부터 함께 나눔 (최대 3일, 적산값이 있는 날까지)
                    let Lb = last;
                    for (let b = 0; b < 3 && Lb > 0 && off(Lb, nb) && aE[Lb - 1] !== null && aE[Lb - 1] > 0; b++) Lb--;
                    const starts = Lb !== last ? [Lb, last] : [last];
                    let done = false;
                    for (const L of starts) {
                        if (tryFill(L, i, nb)) { done = true; break; }
                        // 계측이 하루 이틀 늦게 따라잡는 경우(다음 날 0, 그다음 날 몰림): 뒤의 이상한 날까지 넓혀 봄 (최대 3일)
                        for (let j = i + 1; j <= i + 3 && j < cal.length; j++) {
                            if (!off(j, nb)) break;
                            if (tryFill(L, j, nb)) { done = true; i = j; break; }
                        }
                        if (done) break;
                    }
                }
            }
            last = i;
        }
    });
    // (라) 계측 자료에 없는 날의 외부 자료 (data/supply_extra.json): 매리1·2배수지(= 상동1·2배수지) 유출량 2025-03-16~11-26
    //     상동1 = 블록 유량계 + 매리1·2 배수지 유출량 (감독 엑셀 '(참고)' 규칙). 상동1 블록 값이 있는 날만 더함
    const ext = (SUPPLY_EXTRA && SUPPLY_EXTRA.data) || {};
    Object.keys(ext).forEach(d => {
        if (!sd[d]) return;
        Object.keys(ext[d]).forEach(m => {
            const cur = sd[d][m] ? num(sd[d][m].totalSupply) : null;
            if (cur !== null || (SUPPLY_GAP_FILL[d] && SUPPLY_GAP_FILL[d][m])) return;
            const host = m === '상동1배수지' || m === '상동2배수지' ? '상동1' : null;
            if (host && !(sd[d][host] && num(sd[d][host].totalSupply) !== null)) return;
            (SUPPLY_GAP_FILL[d] = SUPPLY_GAP_FILL[d] || {})[m] = { v: ext[d][m], kind: 'ext', orig: null, src: SUPPLY_EXTRA.src || '' };
            SUPPLY_GAP_FILL_LOG.push({ meter: m, kind: 'ext', from: d, to: d, per: ext[d][m] });
        });
    });
    window.SUPPLY_GAP_FILL = SUPPLY_GAP_FILL;
    window.SUPPLY_GAP_FILL_LOG = SUPPLY_GAP_FILL_LOG;
    window.__supplyDataVer = (window.__supplyDataVer || 0) + 1;
    console.log(`[CloudSync] 빠진 날 나눠 채움 ${SUPPLY_GAP_FILL_LOG.length}건 (${Object.keys(SUPPLY_GAP_FILL).length}일)${t0 ? ` · ${Math.round(performance.now() - t0)}ms` : ''}`);
}

// 보정 내역 표시용: 이 블록(별칭·하위 블록 포함)의 그날 값이 나눠 채운 값인지
function supplyFillInfo(dateKey, blockName, depth) {
    depth = depth || 0;
    if (depth > 6 || !SUPPLY_GAP_FILL[dateKey]) return null;
    if (blockName === '대동5+6') return supplyFillInfo(dateKey, '대동5', depth + 1) || supplyFillInfo(dateKey, '대동6', depth + 1);
    if (blockName === '진례(직결)') blockName = '진례직결';
    else if (blockName === '명동산단(중블록)') blockName = '명동산단';
    else if (/^한림([1-5])$/.test(blockName)) blockName = '한림직결' + RegExp.$1;
    if (SUPPLY_GAP_FILL[dateKey][blockName]) return Object.assign({ meter: blockName }, SUPPLY_GAP_FILL[dateKey][blockName]);
    const ch = (window.GlobalWaterData.supplyDeps || {})[blockName] || [];
    for (const c of ch) {
        const r = supplyFillInfo(dateKey, typeof c === 'string' ? c : c.name, depth + 1);
        if (r) return r;
    }
    return null;
}
window.computeSupplyGapFill = computeSupplyGapFill;
// 리포트 이름 → 계측 이름 (한림5 → 한림직결5 등, getNetFlow 와 같은 규칙)
function canonSupplyName(b) {
    if (b === '진례(직결)') return '진례직결';
    if (b === '명동산단(중블록)') return '명동산단';
    if (/^한림([1-5])$/.test(b)) return '한림직결' + RegExp.$1;
    return b;
}
window.canonSupplyName = canonSupplyName;
// 나눠 채우기 전(원래 자료 그대로)의 순유량
function getNetFlowOriginal(dateKey, blockName, field, includeAll, mode) {
    const prev = GAP_FILL_OFF;
    GAP_FILL_OFF = true;
    try { return getNetFlow(dateKey, blockName, field, includeAll, mode); } finally { GAP_FILL_OFF = prev; }
}
window.getNetFlowOriginal = getNetFlowOriginal;
window.supplyFillInfo = supplyFillInfo;

let activeNetFlowCache = null;

/**
 * 넷플로우 캐시 실행 래퍼 (유수율 매트릭스 초고속 렌더링용)
 */
function runWithNetFlowCache(fn) {
    activeNetFlowCache = new Map();
    try {
        return fn();
    } finally {
        activeNetFlowCache = null;
    }
}

/**
 * 상하위 계통 종속 순유량 차감 엔진 (Net Flow Calculation - Water Manager Pro 100% 호환)
 * 상위 블록 순공급량 = 상위 총유입량 - ∑(하위 종속 블록 공급량)
 * @param {string} dateKey - 'YYYY-MM-DD'
 * @param {string} blockName - 블록명
 * @param {string} field - 'totalSupply' | 'nightMin' | 'minPress' | 'maxPress'
 * @param {boolean} includeAll - 유수율 전용 합산 모드 여부
 * @param {string} mode - 'net' (순유량), 'source' (총유입량 - 하위 차감 제외)
 */
function getNetFlow(dateKey, blockName, field = 'totalSupply', includeAll = false, mode = 'net') {
    if (blockName === '대동5+6') {
        const v5 = getNetFlow(dateKey, '대동5', field, includeAll, mode);
        const v6 = getNetFlow(dateKey, '대동6', field, includeAll, mode);
        if (typeof v5 === 'number' || typeof v6 === 'number') {
            return (typeof v5 === 'number' ? v5 : 0) + (typeof v6 === 'number' ? v6 : 0);
        }
        return undefined;
    }
    if (blockName === '진례(직결)') return getNetFlow(dateKey, '진례직결', field, includeAll, mode);
    if (blockName === '명동산단(중블록)') return getNetFlow(dateKey, '명동산단', field, includeAll, mode);
    if (/^한림([1-5])$/.test(blockName)) return getNetFlow(dateKey, '한림직결' + RegExp.$1, field, includeAll, mode);

    const cacheKey = activeNetFlowCache ? `${GAP_FILL_OFF ? 'o|' : ''}${dateKey}|${blockName}|${field}|${includeAll}|${mode}` : null;
    if (cacheKey && activeNetFlowCache.has(cacheKey)) {
        return activeNetFlowCache.get(cacheKey);
    }

    let originVal = window.GlobalWaterData.supplyData[dateKey]?.[blockName]?.[field];
    // 빠진 날 나눠 채운 값이 있으면 그것을 씀 (computeSupplyGapFill)
    const filled = !GAP_FILL_OFF && field === 'totalSupply' && SUPPLY_GAP_FILL[dateKey] && SUPPLY_GAP_FILL[dateKey][blockName];
    if (filled) originVal = filled.v;
    const children = window.GlobalWaterData.supplyDeps[blockName] || [];

    if (field === 'minPress' || field === 'maxPress') {
        if (cacheKey && activeNetFlowCache) activeNetFlowCache.set(cacheKey, originVal);
        return originVal;
    }

    let totalVal = typeof originVal === 'number' ? originVal : 0;
    let hasValidData = typeof originVal === 'number';
    let missingChild = false;

    if (children.length > 0) {
        children.forEach(child => {
            const childName = typeof child === 'string' ? child : child.name;
            const childType = typeof child === 'string' ? 'subtract' : child.type;

            if (childType === 'include' && includeAll) {
                // [포함] 수원 자체가 확장되는 것이므로 모드와 상관없이 합산
                const childSourceVal = getNetFlow(dateKey, childName, field, includeAll, 'source');
                if (typeof childSourceVal === 'number') {
                    hasValidData = true;
                    if (field === 'totalSupply' || field === 'accStart' || field === 'accEnd' || field === 'nightMin') {
                        totalVal += childSourceVal;
                    }
                }
            } else if (childType === 'subtract' && mode === 'net') {
                // [차감] 순유량(Net) 계산 시에만 하위 블록의 '총유입량'을 뺌
                const childSourceVal = getNetFlow(dateKey, childName, field, includeAll, 'source');
                if (typeof childSourceVal === 'number') {
                    hasValidData = true;
                    totalVal -= childSourceVal;
                } else if (filled) {
                    // 나눠 채운 날인데 하위 블록 값이 없으면 순유량을 알 수 없음 (하위를 0 으로 보면 너무 커짐)
                    missingChild = true;
                }
            }
        });
    }

    if (!hasValidData || missingChild) {
        if (cacheKey && activeNetFlowCache) activeNetFlowCache.set(cacheKey, undefined);
        return undefined;
    }

    const finalVal = field === 'nightMin' ? Number(totalVal.toFixed(1)) : totalVal;
    if (cacheKey && activeNetFlowCache) activeNetFlowCache.set(cacheKey, finalVal);
    return finalVal;
}

/**
 * 부과량(급수량) 종속성 재귀 합산 엔진 (Water Manager Pro 100% 호환)
 * @param {string} monthKey - '26년 3월' 형태
 * @param {string} blockName - 블록명
 * @returns {object} { usage, avg } 합산된 부과량
 */
// 부과량을 더해야 하는 블록 (2026-12-03 사용자 확인: 진영1 = 진영1 + 테크노산단, 망천직결 = 망천직결 + 신천산단)
const CHARGE_DEPS_FIXED = { '진영1': ['테크노산단'], '망천직결': ['신천산단'] };
function getEffectiveCharge(monthKey, blockName) {
    if (blockName === '대동5+6') {
        const r5 = getEffectiveCharge(monthKey, '대동5');
        const r6 = getEffectiveCharge(monthKey, '대동6');
        return { usage: (r5?.usage || 0) + (r6?.usage || 0), avg: (r5?.avg || 0) + (r6?.avg || 0) };
    }
    if (blockName === '진례(직결)') return getEffectiveCharge(monthKey, '진례직결');
    if (blockName === '명동산단(중블록)') return getEffectiveCharge(monthKey, '명동산단');
    if (/^한림([1-5])$/.test(blockName)) return getEffectiveCharge(monthKey, '한림직결' + RegExp.$1);

    const chargeData = window.GlobalWaterData?.chargeData || {};
    const chargeDeps = window.GlobalWaterData?.chargeDeps || {};

    const original = chargeData[monthKey]?.[blockName] || { usage: 0, avg: 0 };
    // 클라우드 chargeDeps 에 진영1·망천직결 항목은 있으나 하위 이름이 비어 있음(2026-12-03 확인) → 이름이 빈 것은 빼고 고정 규칙을 더함
    const children = (chargeDeps[blockName] || []).filter(c => (typeof c === 'string' ? c : c && c.name));
    (CHARGE_DEPS_FIXED[blockName] || []).forEach(n => { if (!children.some(c => (typeof c === 'string' ? c : c.name) === n)) children.push(n); });

    let totalUsage = (typeof original === 'object' ? original.usage : original) || 0;
    let totalAvg = (typeof original === 'object' ? original.avg : (original / 30)) || 0;

    if (children.length > 0) {
        children.forEach(child => {
            const childName = typeof child === 'string' ? child : child.name;
            if (childName) {
                const childResult = getEffectiveCharge(monthKey, childName);
                totalUsage += childResult.usage;
                totalAvg += childResult.avg;
            }
        });
    }

    return { usage: totalUsage, avg: totalAvg };
}

// 전역 공개
window.getNetFlow = getNetFlow;
window.getEffectiveCharge = getEffectiveCharge;
window.runWithNetFlowCache = runWithNetFlowCache;

/**
 * JSZip 압축 해제 함수 (기존 프로젝트 "ZIP:" 프리픽스 호환)
 */
async function decompressState(raw) {
    if (!raw) return null;
    if (typeof raw === 'object') return raw;

    // 기존 프로젝트 클라우드 데이터는 "ZIP:" 프리픽스가 붙어 있음
    if (typeof raw === 'string' && raw.startsWith("ZIP:")) {
        const base64 = raw.substring(4);
        if (typeof JSZip === 'undefined') {
            throw new Error("JSZip 라이브러리가 로드되지 않았습니다.");
        }
        const zip = new JSZip();
        const loaded = await zip.loadAsync(base64, { base64: true });
        // 2026-12-14: Water Manager 1.2(2026-12-07 배포)는 zip 안 이름 끝에 \0 이 붙어('state.json\0\0…') 못 찾았음
        //   → 이름 끝 \0 을 떼고 찾음. 글자는 async('string') 대신 바이트를 UTF-8 로 풀어 읽음(그 zip 은 'string' 으로 읽으면 \0 이 섞여 JSON 이 깨짐).
        let jsonFile = loaded.file("state.json");
        if (!jsonFile) {
            const nm = Object.keys(loaded.files).find(n => n.replace(/\0+$/, '').trim() === 'state.json');
            jsonFile = nm ? loaded.files[nm] : null;
        }
        if (!jsonFile) {
            throw new Error("압축 파일 내에 state.json 데이터가 없습니다.");
        }
        const bytes = await jsonFile.async("uint8array");
        const text = new TextDecoder('utf-8').decode(bytes);
        return JSON.parse(text);
    }

    // 일반 JSON 문자열
    try {
        return JSON.parse(raw);
    } catch (e) {
        throw new Error("클라우드 데이터 JSON 파싱 실패: " + e.message);
    }
}

/**
 * JSZip 압축 함수 (배포용 "ZIP:" 프리픽스 생성)
 */
async function compressState(stateObj) {
    const jsonStr = JSON.stringify(stateObj);
    if (typeof JSZip === 'undefined') {
        return jsonStr;
    }
    try {
        const zip = new JSZip();
        zip.file("state.json", jsonStr);
        const base64 = await zip.generateAsync({
            type: "base64",
            compression: "DEFLATE",
            compressionOptions: { level: 6 }
        });
        return "ZIP:" + base64;
    } catch (e) {
        console.warn("[CloudSync] 압축 실패, 원본 문자열 반환:", e);
        return jsonStr;
    }
}

/**
 * 클라우드 동기화 UI 상태 갱신
 */
function updateCloudStatusUI(status, label) {
    const badge = document.getElementById('cloudSyncStatusBadge');
    if (!badge) return;

    if (status === 'syncing') {
        badge.style.background = '#EFF6FF';
        badge.style.color = '#2563EB';
        badge.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${label}`;
    } else if (status === 'success') {
        badge.style.background = '#ECFDF5';
        badge.style.color = '#059669';
        badge.innerHTML = `🟢 ${label}`;
    } else if (status === 'error') {
        badge.style.background = '#FEF2F2';
        badge.style.color = '#DC2626';
        badge.innerHTML = `⚠️ ${label}`;
    } else {
        badge.style.background = '#F1F5F9';
        badge.style.color = '#475569';
        badge.innerHTML = `☁️ ${label}`;
    }
}

/**
 * 클라우드에서 최신 데이터를 내려받아 전역 데이터에 반영
 */
async function downloadDataFromCloud(isAuto = false) {
    if (!isCloudReady || !cloudDb) {
        if (typeof firebase !== 'undefined') {
            if (!firebase.apps || !firebase.apps.length) {
                firebase.initializeApp(CLOUD_FIREBASE_CONFIG);
            }
            cloudDb = firebase.database();
            isCloudReady = true;
        } else {
            console.warn("[CloudSync] Firebase SDK 준비 대기 중...");
            updateCloudStatusUI('syncing', '클라우드 통신 준비 중...');
            return;
        }
    }

    updateCloudStatusUI('syncing', '클라우드 최신 자료 수신 중...');

    try {
        // 1. 메타데이터 조회
        const metaSnap = await cloudDb.ref('waterManager/metadata').once('value');
        const metadata = metaSnap.val();
        if (!metadata) {
            updateCloudStatusUI('normal', '클라우드 배포 데이터 대기');
            return;
        }

        // 2. 압축 본문 수신
        const payloadSnap = await cloudDb.ref('waterManager/payload').once('value');
        const rawPayload = payloadSnap.val();
        if (!rawPayload) {
            updateCloudStatusUI('normal', '클라우드 본문 비어있음');
            return;
        }

        // 3. 압축 해제
        const remoteState = await decompressState(rawPayload);

        // 4. 전역 객체에 병합 (대용량 데이터이므로 localStorage 대신 메모리 유지)
        Object.assign(window.GlobalWaterData, remoteState);
        window.GlobalWaterData.metadata = metadata;
        try {
            localStorage.setItem('GlobalWaterData_Timestamp', metadata.timestamp || Date.now());
        } catch (e) {
            console.warn("[CloudSync] 타임스탬프 저장 예외 무시:", e);
        }

        // 클라우드에 배포된 GIS 관망도 동기화
        if (remoteState.gisData) {
            window.GIMHAE_GIS_DATA = remoteState.gisData;
            if (window.mapManager && typeof window.mapManager.loadGisDataset === 'function') {
                window.mapManager.loadGisDataset(window.GIMHAE_GIS_DATA);
            }
        }
        updateCloudInspectorUI(metadata);

        const supplyCount = Object.keys(window.GlobalWaterData.supplyData || {}).length;
        const chargeCount = Object.keys(window.GlobalWaterData.chargeData || {}).length;

        updateCloudStatusUI('success', `동기화 완료: ${metadata.updatedAt || '최신'}`);

        console.log(`[CloudSync] 성공! 공급량 ${supplyCount}일분, 부과량 ${chargeCount}개월분 로드 완료.`);

        // 빠진 날 나눠 채우기 (원본은 그대로, 계산용 겹쳐 보기 표만 만듦)
        try { computeSupplyGapFill(); } catch (e) { console.warn('[CloudSync] 나눠 채우기 생략:', e); }

        // 5. 대시보드 및 계통도 갱신 콜백 호출
        if (typeof window.onCloudDataRefreshed === 'function') {
            window.onCloudDataRefreshed();
        }

        if (!isAuto) {
            alert(`🎉 클라우드의 최신 데이터가 성공적으로 동기화되었습니다!\n\n- 업데이트 일시: ${metadata.updatedAt || '최신'}\n- 공급량 일자: ${supplyCount}일분\n- 부과량 월수: ${chargeCount}개월분\n\n대시보드와 계통도에 즉시 반영되었습니다.`);
        }
    } catch (err) {
        console.error("[CloudSync] 다운로드 오류:", err);
        updateCloudStatusUI('error', '동기화 실패: ' + err.message);
        if (!isAuto) {
            alert("클라우드 데이터 동기화 중 오류가 발생했습니다: " + err.message);
        }
    }
}

/**
 * 앱 구동 시 자동 동기화 체크
 */
async function checkAndAutoSyncCloud() {
    if (!isCloudReady || !cloudDb) {
        if (typeof firebase !== 'undefined') {
            if (!firebase.apps || !firebase.apps.length) {
                firebase.initializeApp(CLOUD_FIREBASE_CONFIG);
            }
            cloudDb = firebase.database();
            isCloudReady = true;
        } else {
            return;
        }
    }

    try {
        const metaSnap = await cloudDb.ref('waterManager/metadata').once('value');
        const metadata = metaSnap.val();

        if (!metadata || !metadata.timestamp) {
            updateCloudStatusUI('normal', '클라우드 배포 데이터 대기');
            return;
        }

        const localSyncTs = parseInt(localStorage.getItem('GlobalWaterData_Timestamp') || '0', 10);
        const hasLocal = Object.keys(window.GlobalWaterData.supplyData || {}).length > 0;

        if (!hasLocal || metadata.timestamp > localSyncTs) {
            console.log("[CloudSync] 클라우드에 새 버전 감지, 자동 동기화 진행...");
            await downloadDataFromCloud(true);
        } else {
            updateCloudStatusUI('success', `최신 상태 유지 (${metadata.updatedAt || '완료'})`);
        }
    } catch (err) {
        console.warn("[CloudSync] 버전 체크 오류:", err);
    }
}

/**
 * 대표자 전용: 클라우드로 최신화 배포 (uploadDataToCloud)
 */
async function uploadDataToCloud() {
    if (!isCloudReady || !cloudDb) {
        alert("클라우드 서버에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.");
        return;
    }

    const deployBtn = document.getElementById('btnDeployCloud');
    if (deployBtn) deployBtn.disabled = true;

    updateCloudStatusUI('syncing', '클라우드 압축 배포 중...');

    try {
        if (window.GIMHAE_GIS_DATA) {
            window.GlobalWaterData.gisData = window.GIMHAE_GIS_DATA;
        } else {
            delete window.GlobalWaterData.gisData;
        }
        const payloadBase64 = await compressState(window.GlobalWaterData);

        const now = new Date();
        const dateStr = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        const timestamp = now.getTime();

        const metadata = {
            updatedAt: dateStr,
            timestamp: timestamp,
            supplyDays: Object.keys(window.GlobalWaterData.supplyData || {}).length,
            chargeMonths: Object.keys(window.GlobalWaterData.chargeData || {}).length,
            gisPipeCount: window.GIMHAE_GIS_DATA?.pipes?.length || 0,
            gisValveCount: window.GIMHAE_GIS_DATA?.valves?.length || 0,
            gisBlockCount: window.GIMHAE_GIS_DATA?.blocks?.length || 0
        };
        // 최신 파일명(2026-12-14): 배포 기록에도 남겨 다른 기기에서 바로 보이게
        try {
            const src = latestSourceInfo();
            if (src.supply) { metadata.supplyLastFile = src.supply.file; metadata.supplyLastDate = src.supply.last; }
            if (src.charge) { metadata.chargeLastFile = src.charge.file; metadata.chargeLastMonth = src.charge.label; }
        } catch (e) { /* 표시용이라 무시 */ }

        // Firebase에 동시 배포
        await cloudDb.ref('waterManager').update({
            metadata: metadata,
            payload: payloadBase64
        });

        localStorage.setItem('GlobalWaterData_Timestamp', timestamp);
        updateCloudStatusUI('success', `배포 완료: ${dateStr}`);
        updateCloudInspectorUI(metadata);

        alert(`🚀 [배포 성공] 클라우드 최신화가 완료되었습니다!\n\n- 배포 일시: ${dateStr}\n- 공급량 일자: ${metadata.supplyDays}일분\n- 부과량 월수: ${metadata.chargeMonths}개월분\n- GIS 관망도: 상수관로(${metadata.gisPipeCount}구간), 밸브(${metadata.gisValveCount}개)\n\n모든 직원의 화면에 최신 자료가 즉시 반영됩니다.`);
    } catch (err) {
        console.error("[CloudSync] 배포 실패:", err);
        updateCloudStatusUI('error', '배포 실패: ' + err.message);
        alert("클라우드 배포 중 오류가 발생했습니다: " + err.message);
    } finally {
        if (deployBtn) deployBtn.disabled = false;
    }
}

/**
 * 최신 기초자료 파일 이름 (2026-12-14 사용자 요청: 상태 갱신 때 공급량·부과량 최신 파일명 표시)
 * - 업로드 프로그램(이 앱·Water Manager)이 파일 이름을 따로 저장하지 않으므로, 자료 날짜에서 파일 이름 규칙으로 되짚음:
 *   공급량 파일 'YYYYMMDD.xlsx' = 자료일 + 1일(파일 날짜 하루 전이 자료일), 부과량 '부과량자료(YYMM).xlsx' = 사용월 + 1달.
 * - 이 앱에서 파일을 올리면 실제 이름을 GlobalWaterData.sourceFiles 에 남기고(배포하면 payload·metadata 에 같이 감),
 *   그 이름의 날짜가 지금 자료의 마지막 날·달과 같을 때만 그 이름을 씀(다른 프로그램이 새 자료를 덮어쓴 경우 대비).
 */
function chargeMonthOrd(k) {
    let m = String(k).match(/^(\d{2})년\s*(\d{1,2})월$/);
    if (m) return (2000 + +m[1]) * 12 + (+m[2] - 1);
    m = String(k).match(/^(\d{4})-(\d{2})$/);
    if (m) return +m[1] * 12 + (+m[2] - 1);
    return -1;
}
function latestSourceInfo() {
    const G = window.GlobalWaterData || {};
    const rec = G.sourceFiles || {};
    const p2 = n => String(n).padStart(2, '0');
    const out = { supply: null, charge: null };

    const days = Object.keys(G.supplyData || {})
        .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && Object.keys(G.supplyData[d] || {}).length)
        .sort();
    if (days.length) {
        const last = days[days.length - 1];
        const [y, m, d] = last.split('-').map(Number);
        const f = new Date(y, m - 1, d + 1);
        const guess = `${f.getFullYear()}${p2(f.getMonth() + 1)}${p2(f.getDate())}.xlsx`;
        const r = rec.supply;
        const useRec = r && r.file && r.dataDate === last;
        out.supply = {
            file: useRec ? r.file : guess, recorded: !!useRec, at: useRec ? r.at : null,
            last, first: days[0], days: days.length,
            meters: Object.keys(G.supplyData[last] || {}).length
        };
    }

    const months = Object.keys(G.chargeData || {})
        .filter(k => chargeMonthOrd(k) >= 0 && Object.keys(G.chargeData[k] || {}).length)
        .sort((a, b) => chargeMonthOrd(a) - chargeMonthOrd(b));
    if (months.length) {
        const last = months[months.length - 1];
        const ord = chargeMonthOrd(last);
        const fy = Math.floor((ord + 1) / 12), fm = (ord + 1) % 12 + 1;
        const guess = `부과량자료(${p2(fy % 100)}${p2(fm)}).xlsx`;
        let usage = 0;
        Object.values(G.chargeData[last] || {}).forEach(v => {
            const n = typeof v === 'number' ? v : (v && typeof v.usage === 'number' ? v.usage : 0);
            if (isFinite(n)) usage += n;
        });
        const r = rec.charge;
        const useRec = r && r.file && chargeMonthOrd(r.month) === ord;
        const ly = Math.floor(ord / 12), lm = ord % 12 + 1;
        out.charge = {
            file: useRec ? r.file : guess, recorded: !!useRec, at: useRec ? r.at : null,
            last, label: `${p2(ly % 100)}년 ${lm}월`, first: months[0], months: months.length,
            blocks: Object.keys(G.chargeData[last] || {}).length, usage: Math.round(usage)
        };
    }
    return out;
}
window.latestSourceInfo = latestSourceInfo;

/**
 * 클라우드 최종 배포 현황 실시간 조회 및 UI 갱신 함수
 * opt.pending = 이 화면에서 새 파일을 읽었지만 아직 배포 전
 */
function updateCloudInspectorUI(meta, opt) {
    const deployTimeEl = document.getElementById('ciDeployTime');
    const supplyStatusEl = document.getElementById('ciSupplyStatus');
    const chargeStatusEl = document.getElementById('ciChargeStatus');
    const repairStatusEl = document.getElementById('ciRepairStatus');
    const gisStatusEl = document.getElementById('ciGisStatus');
    const badgeEl = document.getElementById('ciStatusBadge');

    const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const sub = 'display:block; font-size:11px; font-weight:500; color:#64748B; margin-top:2px;';
    const src = latestSourceInfo();
    const m = meta || (window.GlobalWaterData && window.GlobalWaterData.metadata) || null;

    if (deployTimeEl) deployTimeEl.textContent = m && m.updatedAt ? `${m.updatedAt} (클라우드 배포)` : '클라우드 배포 기록 없음';

    if (supplyStatusEl) {
        const s = src.supply;
        supplyStatusEl.innerHTML = s
            ? `<span title="최신 공급량 파일">📄 ${esc(s.file)}</span>`
              + `<span style="${sub}">자료일 ${s.last} · ${s.days.toLocaleString()}일분 (${s.first} ~) · 계측 ${s.meters}개`
              + `${s.recorded ? '' : ' · 파일명은 자료일로 추정'}</span>`
            : '<span style="color:#DC2626;">등록된 공급량 자료 없음</span>';
    }
    if (chargeStatusEl) {
        const c = src.charge;
        chargeStatusEl.innerHTML = c
            ? `<span title="최신 부과량 파일">📄 ${esc(c.file)}</span>`
              + `<span style="${sub}">${esc(c.label)} 사용분 · ${c.months}개월분 (${esc(c.first)} ~) · 블록 ${c.blocks}개 · 그달 ${c.usage.toLocaleString()} m³`
              + `${c.recorded ? '' : ' · 파일명은 사용월로 추정'}</span>`
            : '<span style="color:#DC2626;">등록된 부과량 자료 없음</span>';
    }

    let repairCount = 0;
    Object.values(window.GlobalWaterData.repairData || {}).forEach(arr => { repairCount += (Array.isArray(arr) ? arr.length : 0); });
    if (repairStatusEl) repairStatusEl.textContent = `총 ${repairCount.toLocaleString()}건`;

    const gis = window.GIMHAE_GIS_DATA;
    if (gisStatusEl && gis) {
        gisStatusEl.innerHTML = `
            <span style="background:white; border:1px solid #C4B5FD; color:#6D28D9; padding:2px 7px; border-radius:4px; font-size:11px; font-weight:600;"><i class="fa-solid fa-lines-leaning"></i> 상수관로 40,256구간 (${gis.pipes?.length || 5032} 표출)</span>
            <span style="background:white; border:1px solid #C4B5FD; color:#6D28D9; padding:2px 7px; border-radius:4px; font-size:11px; font-weight:600;"><i class="fa-solid fa-gear"></i> 제수변 31,652개 (${gis.valves?.length || 2111} 표출)</span>
            <span style="background:white; border:1px solid #C4B5FD; color:#6D28D9; padding:2px 7px; border-radius:4px; font-size:11px; font-weight:600;"><i class="fa-solid fa-draw-polygon"></i> 소블록 ${gis.blocks?.length || 103}개</span>
            <span style="background:white; border:1px solid #C4B5FD; color:#6D28D9; padding:2px 7px; border-radius:4px; font-size:11px; font-weight:600;"><i class="fa-solid fa-gauge-high"></i> 유량계 ${gis.flowMeters?.length || 326}개</span>
            <span style="background:white; border:1px solid #C4B5FD; color:#6D28D9; padding:2px 7px; border-radius:4px; font-size:11px; font-weight:600;"><i class="fa-solid fa-bolt"></i> 가압장 ${gis.boosters?.length || 63}개소</span>
            <span style="background:white; border:1px solid #C4B5FD; color:#6D28D9; padding:2px 7px; border-radius:4px; font-size:11px; font-weight:600;"><i class="fa-solid fa-water"></i> 정수·배수지 ${gis.reservoirs?.length || 44}개소</span>
        `;
    } else if (gisStatusEl) {
        gisStatusEl.innerHTML = `<span style="color:#DC2626; font-weight:600;"><i class="fa-solid fa-triangle-exclamation"></i> 배포된 GIS 자료 없음 (새로운 SHP/ZIP 등록 대기)</span>`;
    }

    if (badgeEl) {
        if (opt && opt.pending) setCiBadge('🟡 새 파일 등록됨 · 배포 전', '#FEF9C3', '#A16207');
        else if (opt && opt.badge) setCiBadge(...opt.badge);
        else setCiBadge('🟢 최신 동기화 완료', '#DCFCE7', '#15803D');
    }
}
window.updateCloudInspectorUI = updateCloudInspectorUI;

function setCiBadge(text, bg, color) {
    const b = document.getElementById('ciStatusBadge');
    if (!b) return;
    b.textContent = text; b.style.background = bg; b.style.color = color;
}

/**
 * [상태 갱신] 버튼: 클라우드 배포 기록(metadata)을 다시 읽고, 이 화면보다 새 자료면 받아 온 뒤 최신 파일명을 다시 보여 줌(읽기만 함).
 */
async function refreshCloudInspector() {
    const btn = document.getElementById('btnRefreshCloudInspector');
    if (btn) btn.disabled = true;
    setCiBadge('⏳ 클라우드 확인 중…', '#E0F2FE', '#0369A1');
    const hm = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    try {
        if (!isCloudReady || !cloudDb) {
            if (typeof firebase === 'undefined') throw new Error('클라우드 연결 없음');
            if (!firebase.apps || !firebase.apps.length) firebase.initializeApp(CLOUD_FIREBASE_CONFIG);
            cloudDb = firebase.database();
            isCloudReady = true;
        }
        const meta = (await cloudDb.ref('waterManager/metadata').once('value')).val();
        const localTs = parseInt(localStorage.getItem('GlobalWaterData_Timestamp') || '0', 10);
        let got = false;
        if (meta && meta.timestamp && meta.timestamp > localTs) {
            await downloadDataFromCloud(true);   // 새 자료 받아 화면 반영 (isAuto: 알림창 없음)
            got = true;
        } else if (meta) {
            window.GlobalWaterData.metadata = meta;
        }
        updateCloudInspectorUI(meta, { badge: [got ? `🟢 새 자료 받음 · ${hm()} 확인` : `🟢 최신 상태 · ${hm()} 확인`, '#DCFCE7', '#15803D'] });
    } catch (err) {
        console.warn('[CloudSync] 상태 갱신 오류:', err);
        updateCloudInspectorUI(null, { badge: ['🔴 클라우드 확인 실패 · ' + (err.message || err), '#FEE2E2', '#B91C1C'] });
    } finally {
        if (btn) btn.disabled = false;
    }
}
window.refreshCloudInspector = refreshCloudInspector;

/**
 * 엑셀 파일 파서 (공급량, 부과량, 누수수리, 목표유수율)
 */
async function parseSupplyExcelFiles(files) {
    if (!files || files.length === 0) return 0;
    let loadedDays = 0;
    let newDaysCount = 0;
    let updatedDaysCount = 0;
    let newest = null;   // 실제로 읽은 파일 중 자료일이 가장 늦은 것 (최신 파일명 표시용)

    for (let f of files) {
        try {
            const data = await f.arrayBuffer();
            const workbook = XLSX.read(data, { type: 'array' });
            
            // 파일명에서 날짜 추출 (YYYYMMDD)
            const match = f.name.match(/(\d{4})(\d{2})(\d{2})/);
            if (!match) continue;
            
            // 하루 전 날짜로 매핑 (현장 룰)
            const fileDate = new Date(`${match[1]}-${match[2]}-${match[3]}`);
            fileDate.setDate(fileDate.getDate() - 1);
            const dateKey = fileDate.toISOString().split('T')[0];
            if (!newest || dateKey >= newest.dataDate) newest = { file: f.name, dataDate: dateKey };

            if (!window.GlobalWaterData.supplyData[dateKey]) {
                window.GlobalWaterData.supplyData[dateKey] = {};
                newDaysCount++;
            } else {
                updatedDaysCount++;
            }

            workbook.SheetNames.forEach(sheetName => {
                const sheet = workbook.Sheets[sheetName];
                const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
                if (!rows || rows.length < 32) return;

                const headerRow = rows[3] || [];
                const row32 = rows[31] || [];
                const row33 = rows[32] || [];
                const row34 = rows[33] || [];
                const isSpecialSheet = sheetName.includes('배수지') || sheetName.includes('정수장');
                const colStep = isSpecialSheet ? 3 : 4;
                const pressOffset = isSpecialSheet ? 2 : 3;

                for (let col = 1; col < headerRow.length; col += colStep) {
                    const rawName = headerRow[col];
                    if (!rawName) continue;
                    const blockName = getNormalizedBlockName(rawName, sheetName);
                    if (!blockName || ['null', 'undefined', 'W', 'w', 'B1', 'B2', 'B7'].includes(blockName)) continue;

                    let minVal = Infinity;
                    for (let i = 6; i <= 30; i++) {
                        const instVal = rows[i] ? rows[i][col + 1] : undefined;
                        if (typeof instVal === 'number' && instVal > 0 && instVal < 10000) {
                            minVal = Math.min(minVal, instVal);
                        }
                    }
                    const nightMinCalculated = minVal === Infinity ? (parseFloat(rows[30]?.[col + 1]) || 0) : minVal;

                    const minPressVal = isSpecialSheet ? 0 : (parseFloat(row32[col + pressOffset]) || 0);
                    const maxPressVal = isSpecialSheet ? 0 : (parseFloat(row33[col + pressOffset]) || 0);
                    const totalSupply = parseFloat(row34[col]) || (parseFloat(rows[29]?.[col]) || 0);

                    // 중복 방지: 동일 날짜/블록에 대해 최신 파일 값으로 깨끗하게 갱신
                    window.GlobalWaterData.supplyData[dateKey][blockName] = {
                        totalSupply,
                        nightMin: Number(nightMinCalculated.toFixed(1)),
                        minPress: Number(minPressVal.toFixed(2)),
                        maxPress: Number(maxPressVal.toFixed(2))
                    };
                }
            });
            loadedDays++;
        } catch (e) {
            console.error("공급량 파싱 에러:", f.name, e);
        }
    }

    // 공급량 파싱 후 전체 블록 목록 자동 갱신
    const blockSet = new Set(window.GlobalWaterData.blocks || []);
    Object.keys(window.GlobalWaterData.supplyData || {}).forEach(d => {
        Object.keys(window.GlobalWaterData.supplyData[d] || {}).forEach(b => blockSet.add(b));
    });
    window.GlobalWaterData.blocks = Array.from(blockSet);
    try { computeSupplyGapFill(); } catch (e) { console.warn('[CloudSync] 나눠 채우기 생략:', e); }

    if (newest && loadedDays) {
        const sf = window.GlobalWaterData.sourceFiles || (window.GlobalWaterData.sourceFiles = {});
        sf.supply = { file: newest.file, dataDate: newest.dataDate, count: loadedDays, at: Date.now() };
    }
    updateCloudInspectorUI(null, { pending: loadedDays > 0 });
    return loadedDays;
}

/**
 * 부과량 엑셀 파서 - 스마트 당월 증분 갱신 및 수용가 중복 필터링
 */
async function parseChargeExcelFiles(files) {
    if (!files || files.length === 0) return 0;
    let loadedCount = 0;
    let newestC = null;

    for (let f of files) {
        try {
            const data = await f.arrayBuffer();
            const workbook = XLSX.read(data, { type: 'array' });
            
            // 파일명에서 월 추출 (YYYYMM)
            const match = f.name.match(/(\d{4})[._-]?(\d{2})/);
            const monthKey = match ? `${match[1]}-${match[2]}` : new Date().toISOString().substring(0, 7);
            if (!newestC || chargeMonthOrd(monthKey) >= chargeMonthOrd(newestC.month)) newestC = { file: f.name, month: monthKey };

            // 해당 월(monthKey)에 대한 기존 임시 집계를 초기화하여 중복 누적 가산 방지!
            // 기존 과거 월 데이터는 100% 온전히 보존됨!
            window.GlobalWaterData.chargeData[monthKey] = {};

            const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
            const rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });

            // 중복 수용가 검침 레코드 필터링 Set
            const seenConsumers = new Set();
            let addedCount = 0;
            let dupCount = 0;

            // T열(인덱스 19): 소블록명, K열(인덱스 10): 검침사용량
            for (let r = 1; r < rows.length; r++) {
                const row = rows[r];
                if (!row) continue;
                const rawBlock = row[19] || row[0];
                const meterId = String(row[1] || row[2] || r).trim();
                const usage = parseFloat(row[10] || row[1]) || 0;
                if (!rawBlock) continue;

                // 고유 복합 키: 월 + 블록 + 수용가 식별자 -> 중복 레코드 완벽 차단!
                const uniqueKey = `${monthKey}_${rawBlock}_${meterId}`;
                if (seenConsumers.has(uniqueKey)) {
                    dupCount++;
                    continue;
                }
                seenConsumers.add(uniqueKey);

                const blockName = getNormalizedBlockName(rawBlock);
                if (!window.GlobalWaterData.chargeData[monthKey][blockName]) {
                    window.GlobalWaterData.chargeData[monthKey][blockName] = 0;
                }
                window.GlobalWaterData.chargeData[monthKey][blockName] += usage;
                addedCount++;
            }
            loadedCount++;
        } catch (e) {
            console.error("부과량 파싱 에러:", f.name, e);
        }
    }
    if (newestC && loadedCount) {
        const sf = window.GlobalWaterData.sourceFiles || (window.GlobalWaterData.sourceFiles = {});
        sf.charge = { file: newestC.file, month: newestC.month, count: loadedCount, at: Date.now() };
    }
    updateCloudInspectorUI(null, { pending: loadedCount > 0 });
    return loadedCount;
}

async function parseRepairExcelFile(file) {
    try {
        const data = await file.arrayBuffer();
        const workbook = XLSX.read(data, { type: 'array' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });

        let count = 0;
        // D열(인덱스 3): 블록명, N열(인덱스 13): 수리일자
        for (let r = 1; r < rows.length; r++) {
            const row = rows[r];
            if (!row) continue;
            const rawBlock = row[3] || row[0];
            const dateVal = row[13] || row[1];
            if (!rawBlock || !dateVal) continue;

            const blockName = getNormalizedBlockName(rawBlock);
            if (!window.GlobalWaterData.repairData[blockName]) {
                window.GlobalWaterData.repairData[blockName] = [];
            }
            window.GlobalWaterData.repairData[blockName].push(String(dateVal).trim());
            count++;
        }
        return count;
    } catch (e) {
        console.error("누수수리 파싱 에러:", e);
        return 0;
    }
}

async function parseTargetExcelFile(file) {
    try {
        const data = await file.arrayBuffer();
        const workbook = XLSX.read(data, { type: 'array' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });

        let count = 0;
        // A열: 블록명, B열: 기준유수율, C열: 목표유수율
        for (let r = 1; r < rows.length; r++) {
            const row = rows[r];
            if (!row) continue;
            const rawBlock = row[0];
            const stdVal = parseFloat(row[1]) || 0;
            const targetVal = parseFloat(row[2]) || 0;
            if (!rawBlock) continue;

            const blockName = getNormalizedBlockName(rawBlock);
            window.GlobalWaterData.targetYieldData[blockName] = {
                std: stdVal,
                target: targetVal
            };
            count++;
        }
        return count;
    } catch (e) {
        console.error("목표유수율 파싱 에러:", e);
        return 0;
    }
}

/**
 * 초기화 및 이벤트 리스너 등록
 */
document.addEventListener('DOMContentLoaded', async () => {
    // 0. 로컬 시드(data/firebase_state.json) 우선 로드 (네트워크 지연/오프라인 방지 및 0.01초 초고속 시작)
    if (!window.GlobalWaterData.supplyData || Object.keys(window.GlobalWaterData.supplyData).length === 0) {
        try {
            const resp = await fetch('data/firebase_state.json');
            if (resp.ok) {
                const localState = await resp.json();
                Object.assign(window.GlobalWaterData, localState);
                try { computeSupplyGapFill(); } catch (e) { console.warn('[CloudSync] 나눠 채우기 생략:', e); }
                console.log(`[CloudSync] 로컬 초기 시드 로드 완료: 공급량 ${Object.keys(localState.supplyData || {}).length}일분, 부과량 ${Object.keys(localState.chargeData || {}).length}개월분, ${localState.blocks?.length || 0}개 블록`);
                if (typeof window.onCloudDataRefreshed === 'function') {
                    window.onCloudDataRefreshed();
                }
            }
        } catch (e) {
            console.warn("[CloudSync] 로컬 시드 fetch 생략:", e);
        }
    }

    // 1. Firebase SDK 초기화
    try {
        if (typeof firebase !== 'undefined') {
            if (!firebase.apps || !firebase.apps.length) {
                firebase.initializeApp(CLOUD_FIREBASE_CONFIG);
            }
            cloudDb = firebase.database();
            isCloudReady = true;
            console.log("[CloudSync] Firebase Database 준비 완료.");
        } else {
            console.warn("[CloudSync] Firebase SDK가 감지되지 않았습니다.");
        }
    } catch (e) {
        console.error("[CloudSync] 초기화 에러:", e);
    }

    // 2. 시작 시 클라우드 버전 체크 및 자동 다운로드
    await checkAndAutoSyncCloud();

    // 2-1. 현장 시설물 실시간 수정사항 리스너 가동 (팀원 간 0.1초 동기화)
    listenToRemoteFacilityModifications();

    // 3. UI 버튼 이벤트 바인딩
    const btnFetch = document.getElementById('btnFetchCloudData');
    if (btnFetch) {
        btnFetch.addEventListener('click', () => downloadDataFromCloud(false));
    }

    const btnDeploy = document.getElementById('btnDeployCloud');
    if (btnDeploy) {
        btnDeploy.addEventListener('click', () => uploadDataToCloud());
    }

    // 4. 모달 5대 파일 업로드 이벤트 바인딩
    setupModalFileInputs();
});

function setupModalFileInputs() {
    // 1. 공급량
    const supplyInput = document.getElementById('fileSupplyInput');
    const supplyStatus = document.getElementById('supplyFileStatus');
    if (supplyInput) {
        supplyInput.addEventListener('change', async (e) => {
            const files = Array.from(e.target.files);
            supplyStatus.textContent = `파싱 중... (${files.length}개 파일)`;
            const days = await parseSupplyExcelFiles(files);
            supplyStatus.textContent = `✅ 등록 완료: ${files.length}개 파일 (${days}일분 반영됨)`;
        });
    }

    // 2. 부과량
    const chargeInput = document.getElementById('fileChargeInput');
    const chargeStatus = document.getElementById('chargeFileStatus');
    if (chargeInput) {
        chargeInput.addEventListener('change', async (e) => {
            const files = Array.from(e.target.files);
            chargeStatus.textContent = `파싱 중... (${files.length}개 파일)`;
            const count = await parseChargeExcelFiles(files);
            chargeStatus.textContent = `✅ 등록 완료: ${files.length}개 파일 (${count}개월분 집계됨)`;
        });
    }

    // 3. 누수수리
    const repairInput = document.getElementById('fileRepairInput');
    const repairStatus = document.getElementById('repairFileStatus');
    if (repairInput) {
        repairInput.addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            repairStatus.textContent = `파싱 중: ${file.name}`;
            const count = await parseRepairExcelFile(file);
            repairStatus.textContent = `✅ 등록 완료: ${count}건 누수 수리 기록 반영`;
        });
    }

    // 4. 목표유수율
    const targetInput = document.getElementById('fileTargetInput');
    const targetStatus = document.getElementById('targetFileStatus');
    if (targetInput) {
        targetInput.addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            targetStatus.textContent = `파싱 중: ${file.name}`;
            const count = await parseTargetExcelFile(file);
            targetStatus.textContent = `✅ 등록 완료: ${count}개 블록 목표치 등록`;
        });
    }

    // 5. 관망도 GIS는 app.js의 handleGisUploadFiles에서 통합 관리됨
}

/**
 * 현장 시설물(관로, 밸브) 수정사항 클라우드 실시간 동기화
 */
function syncFacilityModificationToCloud(facilityId, modData) {
    if (!cloudDb) {
        if (typeof firebase !== 'undefined') {
            try {
                if (!firebase.apps || !firebase.apps.length) {
                    firebase.initializeApp(CLOUD_FIREBASE_CONFIG);
                }
                cloudDb = firebase.database();
                isCloudReady = true;
            } catch (e) {}
        }
    }
    if (cloudDb) {
        cloudDb.ref('facilityModifications/' + facilityId).set(modData)
            .then(() => console.log(`[CloudSync] ${facilityId} 클라우드 실시간 전송 완료`))
            .catch(err => console.warn(`[CloudSync] ${facilityId} 전송 실패:`, err));
    }
}

/**
 * 클라우드 실시간 리스너: 다른 팀원의 현장 수정사항을 감지하여 지도 화면에 즉시 자동 반영
 */
function listenToRemoteFacilityModifications() {
    if (!cloudDb) {
        if (typeof firebase !== 'undefined') {
            try {
                if (!firebase.apps || !firebase.apps.length) {
                    firebase.initializeApp(CLOUD_FIREBASE_CONFIG);
                }
                cloudDb = firebase.database();
                isCloudReady = true;
            } catch (e) {}
        }
    }
    if (!cloudDb) return;

    try {
        cloudDb.ref('facilityModifications').on('value', (snapshot) => {
            const val = snapshot.val();
            if (!val) return;
            const count = Object.keys(val).length;
            console.log(`[CloudSync] 클라우드 시설물 현장 수정사항 ${count}건 감지 및 지도 동기화`);
            if (window.mapManager && typeof window.mapManager.applyAllFacilityModifications === 'function') {
                window.mapManager.applyAllFacilityModifications(val);
            }
        });
    } catch (e) {
        console.warn("[CloudSync] 실시간 리스너 바인딩 예외:", e);
    }
}

window.syncFacilityModificationToCloud = syncFacilityModificationToCloud;
window.listenToRemoteFacilityModifications = listenToRemoteFacilityModifications;
window.uploadDataToCloud = uploadDataToCloud;
window.checkAndAutoSyncCloud = checkAndAutoSyncCloud;
window.downloadDataFromCloud = downloadDataFromCloud;
