/**
 * 김해관망관리 - 블록경계 상세정보 (js/blockInfo.js)
 *
 * 블록을 누르면 오른쪽 상세창에 표시:
 *  - 블록명(수정 가능), 면적, 비고
 *  - 경계 안 부과 수용가 수, 대수용가(일평균 100톤 이상 또는 구경 75mm 이상) 수·목록
 *  - 일평균 사용량(경계 안 수용가 합계), 일공급량·최근 유수율(유수율분석 자료, 블록명 기준)
 *  - 최고·최저 표고: 경계 안 수용가·관로 위치의 지형 표고 (Copernicus DEM 90m, open-meteo 표고 API)
 *    → 원본 GIS 에는 지반고 항목이 없어 수치표고모델에서 읽어 옴. 블록별로 기기에 저장해 두고 다시 묻지 않음
 *  - [경계 수정] [꼭지점 편집] [삭제] → js/layerEdit.js
 */
(function () {
    'use strict';

    const LS_ELEV = 'blk_elev_cache_v1';
    const ELEV_API = 'https://api.open-meteo.com/v1/elevation';
    const MAX_SAMPLES = 400;

    const mm = () => window.mapManager;
    const LE = () => window.LayerEdit;
    const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const num = (v, dig) => (v === null || v === undefined || isNaN(v) ? '-' : Number(v).toLocaleString(undefined, { maximumFractionDigits: dig === undefined ? 1 : dig }));

    let shown = null; // 지금 상세창에 보이는 블록 id

    function blockFor(facility) {
        const le = LE();
        if (!le) return null;
        const id = String(facility.blockId || '');
        return (id && le.blockById(id)) || le.blockByName(facility.name || facility.id) || null;
    }

    // ───────────────────────── 경계 안 수용가·관로 집계 ─────────────────────────
    function insideStats(b) {
        const m = mm(), le = LE();
        const cs = b.coordinates;
        const bb = le.bboxOf(cs);
        const out = { consumers: [], large: [], dayTotal: 0, largeDay: 0, pipeLen: 0, pipeVerts: [] };
        if (!m) return out;
        const cands = m.spatialIndexBilling ? m.spatialIndexBilling.query(bb[0], bb[1], bb[2], bb[3], []) : [];
        for (const c of cands) {
            if (c._deleted || c._g === 3 || !le.pointInRing(c.lat, c.lng, cs)) continue;
            out.consumers.push(c);
            const day = Number(c.day) || 0;
            out.dayTotal += day;
            if (day >= 100 || (Number(c.dia) || 0) >= 75) { out.large.push(c); out.largeDay += day; }
        }
        out.large.sort((a, c) => (Number(c.day) || 0) - (Number(a.day) || 0));
        // 배수관로: 선분 가운데가 경계 안이면 연장에 넣음(켜 둔 상수관로 레이어 하나만, LM + LM2 는 두 배가 됨). 꼭지점은 둘 다 표고 표본으로 씀
        const mainIx = m.mainPipe().ix;
        [m.spatialIndexLm, m.spatialIndexLm2].forEach(ix => {
            if (!ix) return;
            const ps = ix.query(bb[0], bb[1], bb[2], bb[3], []);
            for (const p of ps) {
                const pc = p.coordinates || p.c;
                if (!pc || pc.length < 2) continue;
                for (let i = 1; i < pc.length; i++) {
                    if (p.brk && p.brk.includes(i)) continue;      // 토막 사이는 관로가 없음
                    const a = pc[i - 1], c = pc[i];
                    const mlat = (a[0] + c[0]) / 2, mlng = (a[1] + c[1]) / 2;
                    if (!le.pointInRing(mlat, mlng, cs)) continue;
                    const kx = 111320 * Math.cos(mlat * Math.PI / 180);
                    if (ix === mainIx) out.pipeLen += Math.hypot((c[1] - a[1]) * kx, (c[0] - a[0]) * 110574);
                    out.pipeVerts.push(a);
                }
            }
        });
        return out;
    }

    // 지도 블록명(예: '동상동1블록', '구산 1블록', '북부1_수정')을 유수율 자료 블록명(예: '동상1', '구산1')으로 바꿔 볼 후보
    function nameCandidates(n) {
        const c = [n];
        let s = String(n || '').replace(/\s+/g, '');
        c.push(s);
        s = s.replace(/_?수정$/, ''); c.push(s);
        s = s.replace(/블록$/, ''); c.push(s);
        c.push(s.replace(/^(.+?)동(\d)/, '$1$2'));
        return [...new Set(c.filter(Boolean))];
    }
    // 공급량 계측 이름 → 유수율 표·목표유수율 표 이름 (유수율 리포트 YIELD_BLOCKS_92 기준)
    const YIELD_ALIAS = { '한림직결1': '한림1', '한림직결2': '한림2', '한림직결3': '한림3', '한림직결4': '한림4', '한림직결5': '한림5', '진례직결': '진례(직결)', '명동산단': '명동산단(중블록)' };
    // 목표유수율을 여러 블록 합으로 정한 경우 (목표유수율 표 기준)
    const TARGET_GROUP = { '대동5': '대동5+6', '대동6': '대동5+6' };
    function toTableName(n) {
        const a = YIELD_ALIAS[n];
        if (!a || typeof getYieldBlockSeries !== 'function') return n;
        try { return seriesHasData(getYieldBlockSeries(a)) ? a : n; } catch (e) { return n; }
    }
    function seriesHasData(s) {
        return s && ((s.yield || []).some(v => v !== null && v !== undefined) || (s.supply || []).some(v => v !== null && v !== undefined));
    }
    /**
     * 유수율 자료에서 쓸 블록명 찾기: ① 블록명 그대로·정리한 이름 ② 경계 안 수용가 절반 이상이 속한 소블록(부과자료 blk)
     */
    function yieldNameFor(b, st) {
        if (typeof getYieldBlockSeries !== 'function') return null;
        for (const n of nameCandidates(b.name)) {
            try { if (seriesHasData(getYieldBlockSeries(n))) return { name: toTableName(n), how: n === b.name ? 'name' : 'norm' }; } catch (e) {}
        }
        if (st && st.consumers.length) {
            const cnt = {};
            st.consumers.forEach(c => { if (c.blk) cnt[c.blk] = (cnt[c.blk] || 0) + 1; });
            const top = Object.entries(cnt).sort((a, c) => c[1] - a[1])[0];
            if (top && top[1] >= st.consumers.length * 0.5) {
                try { if (seriesHasData(getYieldBlockSeries(top[0]))) return { name: toTableName(top[0]), how: 'consumer', share: top[1] / st.consumers.length }; } catch (e) {}
            }
        }
        return null;
    }

    // 유수율분석(대시보드) 자료에서 가장 최근 달 값
    function yieldInfo(name) {
        if (typeof getYieldBlockSeries !== 'function' || !name) return null;
        let s;
        try { s = getYieldBlockSeries(name); } catch (e) { return null; }
        if (!s) return null;
        const months = (typeof YIELD_REPORT_MONTHS !== 'undefined') ? YIELD_REPORT_MONTHS : [];
        const last = (arr) => {
            for (let i = (arr || []).length - 1; i >= 0; i--) if (arr[i] !== null && arr[i] !== undefined && !isNaN(arr[i])) return i;
            return -1;
        };
        const si = last(s.supply), yi = last(s.yield), bi = last(s.billed);
        if (si < 0 && yi < 0) return null;
        const lab = (i) => (months[i] && months[i].label) || '';
        let pi = -1;
        for (let i = Math.min((s.supply || []).length, (s.billed || []).length) - 1; i >= 0; i--) {
            if (s.supply[i] > 0 && s.billed[i] > 0) { pi = i; break; }
        }
        return {
            supply: si >= 0 ? s.supply[si] : null, supplyMonth: lab(si),
            billed: bi >= 0 ? s.billed[bi] : null, billedMonth: lab(bi),
            yld: yi >= 0 ? s.yield[yi] : null, yieldMonth: lab(yi),
            pSupply: pi >= 0 ? s.supply[pi] : null, pBilled: pi >= 0 ? s.billed[pi] : null, pMonth: lab(pi)
        };
    }

    // 목표유수율 (4.목표유수율 관리와 같은 자료: TARGET_YIELD_STANDARDS, 블록명 별칭 포함)
    function targetInfo(name) {
        const T = window.TARGET_YIELD_STANDARDS || {};
        const n = (v) => (typeof v === 'number' && !isNaN(v) ? v : null);
        const key = T[name] ? name : (T[YIELD_ALIAS[name]] ? YIELD_ALIAS[name] : null);
        const it = key ? T[key] : null;
        // 묶음 목표(예: 대동5+6)가 숫자로 있으면 그것을 씀
        const gk = TARGET_GROUP[name];
        if (gk && T[gk] && n(T[gk].target) !== null) {
            return { std: n(T[gk].std), target: n(T[gk].target), remark: T[gk].remark || '', group: gk, own: it ? String(it.target) : '' };
        }
        if (!it) return null;
        const t = n(it.target);
        return { std: n(it.std), target: t, remark: it.remark || '', status: t === null ? String(it.target || '') : '' };
    }

    // 최근 1주일 야간최소유량 (공급량 일자료의 마지막 7일, 유수율 리포트와 같은 순유량 계산)
    function recentMnf(name) {
        const G = window.GlobalWaterData;
        if (!G || !G.supplyData || !window.getNetFlow) return null;
        const days = Object.keys(G.supplyData).sort().reverse();
        const vals = [];
        let zeros = 0;
        for (let i = 0; i < days.length; i++) {
            const d = days[i];
            const v = window.getNetFlow(d, name, 'nightMin', true, 'net');
            if (typeof v === 'number' && v > 0 && v < 10000) vals.push({ d, v });
            else if (i < 7 && typeof v === 'number' && v === 0) zeros++;
            if (vals.length >= 7) break;
            if (i >= 13 && vals.length === 0) break; // 최근 2주 안에 값이 없으면 '최근 자료 없음'
        }
        if (!vals.length) {
            // 대신 유수율 표의 최근 월평균 야간최소
            let mon = null;
            try {
                const sr = getYieldBlockSeries(name);
                const ms = (typeof YIELD_REPORT_MONTHS !== 'undefined') ? YIELD_REPORT_MONTHS : [];
                for (let i = (sr.mnf || []).length - 1; i >= 0; i--) if (sr.mnf[i] > 0) { mon = { v: sr.mnf[i], label: (ms[i] || {}).label || '' }; break; }
            } catch (e) {}
            return { none: true, zero: zeros >= 3, last: days[0], month: mon };
        }
        const arr = vals.map(x => x.v);
        return { avg: arr.reduce((a, b) => a + b, 0) / arr.length, min: Math.min(...arr), max: Math.max(...arr), n: arr.length, from: vals[vals.length - 1].d, to: vals[0].d };
    }

    // ───────────────────────── 표고 (수치표고모델) ─────────────────────────
    function elevCache() { try { return JSON.parse(localStorage.getItem(LS_ELEV) || '{}') || {}; } catch (e) { return {}; } }
    function geomKey(b) {
        const cs = b.coordinates || [];
        let h = 0;
        for (let i = 0; i < cs.length; i += Math.max(1, Math.floor(cs.length / 40))) h = (h * 31 + Math.round(cs[i][0] * 1e5) + Math.round(cs[i][1] * 1e5)) | 0;
        return `${b.id}:${cs.length}:${h}`;
    }
    function samplePoints(st) {
        // 약 50m 칸마다 1점 (DEM 해상도가 90m 라 더 촘촘할 필요 없음)
        const cells = new Map();
        const put = (lat, lng) => {
            const k = Math.round(lat / 0.00045) + ',' + Math.round(lng / 0.00055);
            if (!cells.has(k)) cells.set(k, [lat, lng]);
        };
        st.consumers.forEach(c => put(c.lat, c.lng));
        st.pipeVerts.forEach(p => put(p[0], p[1]));
        let pts = [...cells.values()];
        if (pts.length > MAX_SAMPLES) {
            const step = pts.length / MAX_SAMPLES;
            pts = Array.from({ length: MAX_SAMPLES }, (_, i) => pts[Math.floor(i * step)]);
        }
        return pts;
    }
    const elevPending = new Map();
    async function elevation(b, st) {
        const key = geomKey(b);
        const cache = elevCache();
        if (cache[key]) return cache[key];
        if (elevPending.has(key)) return elevPending.get(key);
        const job = (async () => {
            const pts = samplePoints(st);
            if (!pts.length) return { n: 0 };
            const chunks = [];
            for (let i = 0; i < pts.length; i += 100) chunks.push(pts.slice(i, i + 100));
            const res = await Promise.all(chunks.map(async (ch) => {
                const url = `${ELEV_API}?latitude=${ch.map(p => p[0].toFixed(5)).join(',')}&longitude=${ch.map(p => p[1].toFixed(5)).join(',')}`;
                const r = await fetch(url);
                if (!r.ok) throw new Error('표고 조회 실패 ' + r.status);
                const j = await r.json();
                return (j.elevation || []).map((e, i) => ({ e, p: ch[i] }));
            }));
            let max = null, min = null;
            res.flat().forEach(x => {
                if (x.e === null || x.e === undefined || isNaN(x.e)) return;
                if (!max || x.e > max.e) max = x;
                if (!min || x.e < min.e) min = x;
            });
            const out = { n: pts.length, max: max && max.e, maxLL: max && max.p, min: min && min.e, minLL: min && min.p, at: new Date().toISOString().slice(0, 10) };
            const c2 = elevCache();
            c2[key] = out;
            try { localStorage.setItem(LS_ELEV, JSON.stringify(c2)); } catch (e) {}
            return out;
        })();
        elevPending.set(key, job);
        try { return await job; } finally { elevPending.delete(key); }
    }

    // ───────────────────────── 화면 ─────────────────────────
    function row(label, val, cls) {
        return `<div class="fe-item ${cls || ''}"><span class="fe-label">${label}</span><span class="fe-val">${val}</span></div>`;
    }

    async function show(facility) {
        const container = document.getElementById('facilityDetailContent');
        if (!container) return false;
        const b = blockFor(facility);
        if (!b || !b.coordinates || b.coordinates.length < 3) return false;
        shown = b.id;
        container.dataset.owner = 'blk:' + b.id;
        const surveySection = document.getElementById('surveySectionForm');
        if (surveySection) surveySection.style.display = 'none';
        const le = LE();
        const t0 = performance.now();
        const st = insideStats(b);
        const yn = yieldNameFor(b, st);
        const y = yn ? yieldInfo(yn.name) : null;
        const area = le.ringAreaM2(b.coordinates);
        const tg = yn ? targetInfo(yn.name) : null;
        const mnf = yn ? recentMnf(yn.name) : null;
        // 묶음 목표(대동5+6 등)는 묶음 유수율로 달성 여부·절감량을 봄
        const yT = tg && tg.group ? (yieldInfo(tg.group) || y) : y;
        // 목표절감량(m³/h) = (목표유수율 × 공급량 − 부과량) ÷ 목표유수율 ÷ 24  ← 4.목표유수율 관리와 같은 식, 공급·부과가 함께 있는 최근 달 기준
        let red = null;
        if (tg && tg.target > 0 && yT && yT.pSupply > 0 && yT.pBilled > 0) {
            const t = tg.target / 100;
            red = Math.max(0, (t * yT.pSupply - yT.pBilled) / t / 24);
        }
        const achieved = tg && tg.target !== null && yT && yT.yld !== null ? yT.yld >= tg.target : null;
        const mnfOk = mnf && !mnf.none;
        const tStat = performance.now() - t0;
        const renamed = b._orig && b._orig.name !== b.name;
        const largeList = st.large.slice(0, 30).map(c => `
            <li data-id="${esc(c.id)}"><b>${esc(c.name || c.cno || c.id)}</b>
                <span>${esc(c.cat || '')} · Ø${esc(c.dia || '-')} · ${num(c.day)} m³/일</span></li>`).join('');

        container.innerHTML = `
        <div class="fe-head">
            <div class="fe-head-row">
                <span class="fe-layer-tag">블록경계</span>
                <span class="fe-code">${esc(b.id)}</span>
                ${b._added ? '<span class="blk-tag-new">신규</span>' : (b._edited ? '<span class="blk-tag-new">수정됨</span>' : '')}
            </div>
            <div class="fe-actions">
                <button type="button" class="fe-btn" id="blkBtnRename" title="블록명 수정"><i class="fa-solid fa-pen"></i></button>
            </div>
        </div>
        <div class="fe-title">${esc(b.name)}${renamed ? ` <small class="fe-sub">원래 ${esc(b._orig.name)}</small>` : ''}</div>
        <div class="blk-sec"><span>유수율</span></div>
        <div class="fe-grid blk-grid">
            ${row('목표유수율', tg && tg.target !== null
                ? `<b class="blk-target">${num(tg.target)} %</b>${tg.std !== null ? ` <small class="fe-sub">기준 ${num(tg.std)}%</small>` : ''}${tg.group ? `<br><small class="fe-sub">${esc(tg.group)} 묶음 목표</small>` : ''}`
                : tg && tg.status ? `<span class="blk-badge warn">${esc(tg.status === '필요' ? '목표 설정 필요' : tg.status)}</span><br><small class="fe-sub">목표유수율 표</small>` : '<span class="fe-sub">목표유수율 표에 없음</span>')}
            ${row('최근 유수율', y && y.yld !== null ? `<b class="blk-yield ${achieved === true ? 'ok' : achieved === false ? 'ng' : ''}">${num(y.yld)} %</b>${achieved === true ? ' <span class="blk-badge ok">달성</span>' : achieved === false ? ' <span class="blk-badge ng">미달</span>' : ''}<br><small class="fe-sub">${esc(y.yieldMonth)}${tg && tg.group && yT && yT !== y && yT.yld !== null ? ` · ${esc(tg.group)} ${num(yT.yld)}%` : ''}</small>` : '-')}
            ${row('일공급량', y && y.supply !== null ? `${num(y.supply)} m³/일 <small class="fe-sub">${esc(y.supplyMonth)}</small>` : '-')}
            ${row('일 부과량', y && y.billed !== null ? `${num(y.billed)} m³/일 <small class="fe-sub">${esc(y.billedMonth)}</small>` : '-')}
        </div>
        <div class="blk-sec"><span>야간최소유량</span></div>
        <div class="fe-grid blk-grid">
            ${row('최근 1주 야간최소', mnfOk
                ? `<b>${num(mnf.avg)} m³/h</b><br><small class="fe-sub">${esc(mnf.from.slice(5).replace('-', '/'))}~${esc(mnf.to.slice(5).replace('-', '/'))} ${mnf.n}일 평균 · ${num(mnf.min)}~${num(mnf.max)}</small>`
                : mnf ? `<span class="blk-badge warn">${mnf.zero ? '계측값 0 (결측 의심)' : '최근 자료 없음'}</span>${mnf.month ? `<br><small class="fe-sub">월평균 ${num(mnf.month.v)} m³/h · ${esc(mnf.month.label)}</small>` : ''}` : '-')}
            ${row('목표절감량', red !== null ? `<b class="blk-red ${red > 0 ? 'ng' : 'ok'}">${num(red)} m³/h</b>${red > 0 ? ` <small class="fe-sub">일 ${num(red * 24, 0)} m³</small>` : ' <span class="blk-badge ok">절감 불필요</span>'}${red > 0 && (mnfOk || (mnf && mnf.month)) ? `<br><small class="fe-sub">목표 야간최소 ${num(Math.max(0, (mnfOk ? mnf.avg : mnf.month.v) - red))} m³/h</small>` : ''}${tg && tg.group ? `<br><small class="fe-sub">${esc(tg.group)} 기준</small>` : ''}` : '<span class="fe-sub">-</span>')}
        </div>
        <div class="blk-sec"><span>수용가</span></div>
        <div class="fe-grid blk-grid">
            ${row('수용가 수', `${num(st.consumers.length, 0)} 개`)}
            ${row('대수용가', `${num(st.large.length, 0)} 개 <small class="fe-sub">${num(st.largeDay)} m³/일</small>`)}
            ${row('일평균 사용량', `${num(st.dayTotal)} m³/일 <small class="fe-sub">경계 안 수용가 합계</small>`, 'fe-span2')}
        </div>
        <div class="blk-sec"><span>지형 · 관로</span></div>
        <div class="fe-grid blk-grid">
            ${row('최고 표고', '<span id="blkElevMax"><i class="fa-solid fa-spinner fa-spin"></i></span>')}
            ${row('최저 표고', '<span id="blkElevMin"><i class="fa-solid fa-spinner fa-spin"></i></span>')}
            ${row('면적', `${num(area / 1e6, 3)} km²`)}
            ${row('배수관로 연장', `${num(st.pipeLen / 1000, 2)} km`)}
            ${b.memo ? row('비고', `<span class="fe-val-sm">${esc(b.memo)}</span>`, 'fe-span2') : ''}
        </div>
        ${st.large.length ? `<details class="blk-large"><summary>대수용가 목록 (${st.large.length}개${st.large.length > 30 ? ', 사용량 상위 30' : ''})</summary><ul>${largeList}</ul></details>` : ''}
        <details class="blk-notes"><summary><i class="fa-solid fa-circle-info"></i> 값 기준</summary>
            <ul>
                <li>유수율·공급량·야간최소: 유수율분석 자료${yn ? ` '<b>${esc(yn.name)}</b>'${yn.how === 'consumer' ? ` (경계 안 수용가 ${Math.round(yn.share * 100)}%가 속한 소블록)` : ''}` : ' (같은 이름의 블록 자료 없음)'}</li>
                <li>목표절감량 = (목표유수율 × 공급량 − 부과량) ÷ 목표유수율 ÷ 24${y && y.pMonth ? ` · ${esc(y.pMonth)} 기준` : ''} (목표유수율 관리와 같은 식)</li>
                <li>수용가·사용량·연장: 지금 경계 안 시설로 계산 · 대수용가 = 일평균 100톤 이상 또는 75mm 이상</li>
                <li>표고: 경계 안 수용가·관로 위치의 지형 표고 (수치표고모델 90m)</li>
            </ul>
        </details>
        <div class="blk-actions">
            <button type="button" class="fe-btn-wide" id="blkBtnSheet"><i class="fa-solid fa-file-image"></i> 현황도</button>
            <button type="button" class="fe-btn-wide" id="blkBtnEdit"><i class="fa-solid fa-up-down-left-right"></i> 경계 수정</button>
            <button type="button" class="fe-btn-wide" id="blkBtnVertex"><i class="fa-solid fa-draw-polygon"></i> 꼭지점 편집</button>
            <button type="button" class="fe-btn-wide danger" id="blkBtnDelete"><i class="fa-solid fa-trash"></i> 삭제</button>
        </div>`;
        console.debug(`[BlockInfo] ${b.name} 집계 ${tStat.toFixed(1)}ms (수용가 ${st.consumers.length}, 관로 꼭지점 ${st.pipeVerts.length})`);

        const $ = (id) => document.getElementById(id);
        $('blkBtnRename').onclick = async () => {
            const nn = prompt('새 블록명을 입력해 주세요.', b.name);
            if (nn === null) return;
            const v = nn.trim();
            if (!v || v === b.name) return;
            if (le.blockByName(v) && !confirm(`'${v}' 블록이 이미 있습니다. 같은 이름으로 바꿀까요?`)) return;
            if (await le.renameBlock(b.id, v)) {
                const nb = le.blockById(b.id);
                if (nb) { window.setSidePanelTitle && window.setSidePanelTitle({ id: nb.name, name: nb.name, facilityType: 'BLOCK', category: '블록경계' }); show({ blockId: nb.id, name: nb.name }); }
            }
        };
        $('blkBtnSheet').onclick = () => {
            if (typeof window.switchMainView === 'function') window.switchMainView('BLOCK_MAP');
            setTimeout(() => window.BlockSheet && window.BlockSheet.open(b.name), 120);
        };
        $('blkBtnEdit').onclick = () => le.editBlock(b.id, false);
        $('blkBtnVertex').onclick = () => le.editBlock(b.id, true);
        $('blkBtnDelete').onclick = () => {
            le.editBlock(b.id, false);
            setTimeout(() => { const d = document.getElementById('leDelete'); if (d) d.click(); }, 50);
        };
        container.querySelectorAll('.blk-large li').forEach(li => {
            li.onclick = () => {
                const c = st.large.find(x => x.id === li.dataset.id);
                const m = mm();
                if (!c || !m || !m.map) return;
                m.map.setView([c.lat, c.lng], Math.max(m.map.getZoom(), 18), { animate: true });
                m.highlightGisBilling(c);
            };
        });

        // 표고는 인터넷 조회라 나중에 채움
        const setElev = (id, v, ll) => {
            const el = $(id);
            if (!el || shown !== b.id) return;
            if (v === null || v === undefined) { el.textContent = '-'; return; }
            el.innerHTML = `EL. ${num(v)} m ${ll ? `<button type="button" class="blk-goto" title="그 위치로 이동"><i class="fa-solid fa-location-dot"></i></button>` : ''}`;
            const go = el.querySelector('.blk-goto');
            if (go) go.onclick = () => { const m = mm(); if (m && m.map) { m.map.setView(ll, Math.max(m.map.getZoom(), 17), { animate: true }); m.setGisSelection({ kind: 'point', lat: ll[0], lng: ll[1], item: { id: 'ELEV' } }); } };
        };
        try {
            const ev = await elevation(b, st);
            if (!ev.n) { setElev('blkElevMax', null); setElev('blkElevMin', null); return true; }
            setElev('blkElevMax', ev.max, ev.maxLL);
            setElev('blkElevMin', ev.min, ev.minLL);
            const el = $('blkElevMin');
            if (el && shown === b.id && ev.max !== null && ev.min !== null) el.insertAdjacentHTML('beforeend', ` <small class="fe-sub">차이 ${num(ev.max - ev.min)} m · 표본 ${ev.n}곳</small>`);
        } catch (e) {
            console.warn('[BlockInfo] 표고 조회 실패', e);
            ['blkElevMax', 'blkElevMin'].forEach(id => { const el = $(id); if (el && shown === b.id) el.innerHTML = '<span class="fe-sub">조회 실패 (인터넷 연결 확인)</span>'; });
        }
        return true;
    }

    // 경계가 바뀌면 열려 있는 블록 상세창을 새로 계산
    function onBlocksChanged() {
        if (!shown) return;
        const panel = document.getElementById('facilityDetailContent');
        if (!panel || !panel.querySelector('#blkBtnEdit')) { shown = null; return; }
        const b = LE() && LE().blockById(shown);
        if (!b) { shown = null; return; }
        show({ blockId: b.id, name: b.name });
    }

    window.BlockInfo = {
        show,
        onBlocksChanged,
        insideStats,
        yieldInfo,
        yieldNameFor,
        targetInfo,
        recentMnf,
        elevation,
        clearShown: () => { shown = null; }
    };
})();
