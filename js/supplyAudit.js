/**
 * 김해관망관리 - 공급량 보정 내역 (js/supplyAudit.js)
 *
 * 유수율 리포트의 월 공급량·야간최소가 어떤 날을 쓰고 어떤 날을 뺐는지 날짜별로 보여 줌
 * (계산식은 app.js computeDynamicYieldSeries 와 같음 - 값을 바꾸지 않고 '왜 이 값인지'만 설명)
 *
 *  보정 규칙 (현재 코드 그대로)
 *   1. 엑셀 올릴 때(cloudSync.js): 야간최소 = 시간별 순시유량 중 0 초과 10,000 미만인 값의 최솟값 (0·튀는 값 무시)
 *   2. 월 계산 기간: 전월 16일 ~ 당월 15일
 *   3. 하루 공급량 = 그 블록 적산차 − 하위(차감) 블록 적산차 (계통 종속 차감, getNetFlow)
 *   4. 그 값이 '자료 없음 / 0 이하 / 20,000 m³ 이상(배수지·정수장 제외)'이면 그날은 빼고, 남은 날의 평균을 그 달 공급량으로 씀 (보간 없음)
 *   5. 야간최소도 0 초과 10,000 미만인 날만 평균
 *   6. 클라우드 일자료로 계산이 안 되는 달은 검증된 엑셀 계산값(verifiedYieldData.js)을 씀
 *
 *  - 유수율 리포트 표의 공급량 칸에 제외한 날이 있으면 주황 삼각형 표시, 칸을 누르면 그 달 내역 창
 *  - 리포트 머리의 [보정 내역] 으로 블록·월을 골라 볼 수 있음
 */
(function () {
    'use strict';

    const SUP_MAX = 20000, MNF_MAX = 10000;
    const $ = (id) => document.getElementById(id);
    const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const has = (v) => typeof v === 'number' && !isNaN(v);
    const NF = {};   // 숫자 모양 도구는 한 번만 만듦 (toLocaleString 에 옵션을 주면 부를 때마다 새로 만들어 느림)
    const fmt = (v, d) => (has(v) ? (NF[d || 0] || (NF[d || 0] = new Intl.NumberFormat(undefined, { maximumFractionDigits: d || 0 }))).format(Number(v)) : '-');
    const months = () => (typeof YIELD_REPORT_MONTHS !== 'undefined' ? YIELD_REPORT_MONTHS : []);
    // 보정 목록·내역 창용 달 목록 = 유수율 리포트 달 + 그 뒤 공급량 일자료가 있는 달까지 (2026-12-14 사용자 요청:
    //  부과량이 없어 유수율은 26년 9월까지지만 공급량은 최신까지 있으므로 보정 내역도 최신까지)
    let _amKey = '', _am = null;
    function auditMonths() {
        const base = months();
        const sd = (window.GlobalWaterData && window.GlobalWaterData.supplyData) || {};
        let lastD = '';
        for (const d in sd) if (d > lastD && /^\d{4}-\d{2}-\d{2}$/.test(d)) lastD = d;
        const key = base.length + '|' + lastD;
        if (key === _amKey && _am) return _am;
        const out = base.slice();
        if (lastD && base.length) {
            const mt = base[base.length - 1].label.match(/(\d+)년\s+(\d+)월/);
            const ld = lastD.split('-').map(Number);
            // 마지막 자료일이 든 검침 달 (16일부터는 다음 달)
            let ey = ld[0], em = ld[1] + (ld[2] >= 16 ? 1 : 0);
            if (em > 12) { em = 1; ey++; }
            if (mt) {
                let y = 2000 + +mt[1], m = +mt[2];
                for (let k = 0; k < 36; k++) {
                    m++; if (m > 12) { m = 1; y++; }
                    if (y * 12 + m > ey * 12 + em) break;
                    out.push({ key: `${y}-${String(m).padStart(2, '0')}`, label: `${String(y).slice(2)}년 ${m}월`, extra: true });
                }
            }
        }
        _amKey = key; _am = out;
        return out;
    }

    function periodOf(label) {
        const m = String(label).match(/(\d+)년\s+(\d+)월/);
        if (!m) return [];
        const y = 2000 + parseInt(m[1], 10), mm = parseInt(m[2], 10);
        const out = [];
        const cur = new Date(y, mm - 2, 16), end = new Date(y, mm - 1, 15); // app.js 와 같은 식
        while (cur <= end) {
            out.push(`${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`);
            cur.setDate(cur.getDate() + 1);
        }
        return out;
    }
    function rawOf(d, b, f) {
        const G = window.GlobalWaterData;
        const v = G && G.supplyData && G.supplyData[d] && G.supplyData[d][b] ? G.supplyData[d][b][f] : undefined;
        return has(v) ? v : (typeof v === 'string' && v !== '' && !isNaN(+v) ? +v : null);
    }
    const canonOf = (b) => (window.canonSupplyName ? window.canonSupplyName(b) : b);
    // 자동 보정 짧은 이름 (칸 안 표시용)
    function fixShort(f) {
        if (!f) return '';
        if (f.kind === 'acc') return '적산 차이';
        if (f.kind === 'cancel') return '되돌아간 값';
        if (f.kind === 'ext') return '외부 자료';
        if (f.lh) return `적은·많은 날 짝 ${f.n}일`;
        if (f.pair) return '음수·양수 짝';
        return `나눠 채움 ${f.n || ''}일`;
    }
    // 계측 한 개 칸: 보정이 있으면 '원래 → 적용 (종류)'
    function meterCell(rawV, f, appliedV) {
        if (!f) return fmt(rawV);
        const ap = f.kind === 'cancel' ? '제외' : fmt(has(appliedV) ? appliedV : f.v);
        return `<span class="sa-old" title="원래 값">${has(rawV) ? fmt(rawV) : '없음'}</span> → <b class="sa-fill" title="${esc(fixWhy({ type: f.kind, f }))}">${ap}</b><br><small class="sa-kfix">${esc(fixShort(f))}</small>`;
    }
    function children(b) {
        const G = window.GlobalWaterData;
        return ((G && G.supplyDeps && G.supplyDeps[b]) || []).map(c => (typeof c === 'string' ? { name: c, type: 'subtract' } : c));
    }

    /**
     * 한 블록·한 달의 날짜별 내역
     */
    function auditMonth(block, label, opts) {
        opts = opts || {};
        const a = auditDates(block, periodOf(label), opts);
        // 출처: 일자료로 계산됐으면 daily, 아니면 검증된 엑셀 계산값(verifiedYieldData)이 있으면 verified
        const i = months().findIndex(m => m.label === label);
        let shown = null, source = 'none';
        if (a.used > 0) source = 'daily';
        else if (a.rows.some(x => has(x.net) || x.fill)) source = 'excluded';   // 일자료는 있었지만 모두 걸러짐 → 검증값으로 대신하지 않음
        else {
            const V = window.VERIFIED_YIELD_DATA || {};
            const vs = V[block] || (typeof normalizeTopologySubBlockName === 'function' ? V[normalizeTopologySubBlockName(block)] : null);
            if (vs && i >= 0 && has(vs.supply && vs.supply[i])) source = 'verified';
        }
        // 리포트에 실제로 나온 값 (창에서만: 시리즈 계산이 무거움)
        if (!opts.light && i >= 0 && typeof getYieldBlockSeries === 'function') {
            const sr = getYieldBlockSeries(block);
            shown = { supply: sr.supply[i], mnf: sr.mnf[i] };
        } else if (i < 0) shown = { supply: a.supplyAvg, mnf: a.mnfAvg, extra: true };   // 유수율 리포트 밖 달 = 같은 식의 일자료 평균
        return Object.assign(a, { label, shown, source, extra: i < 0 });
    }

    /**
     * 한 블록의 날짜 목록(ds) 내역 - 공급량 분석(기간 선택)과 월 리포트가 함께 씀
     */
    function auditDates(block, ds, opts) {
        opts = opts || {};
        const isSpecial = /배수지|정수장/.test(block);
        const kids = children(block);
        const rows = [];
        const reason = { none: 0, zero: 0, neg: 0, big: 0, fill: 0, fix: 0, auto: 0, leak: 0, cancel: 0 };
        let sSum = 0, sN = 0, nSum = 0, nN = 0;
        const run = () => ds.forEach(d => {
            const raw = rawOf(d, block, 'totalSupply');
            const rawN = rawOf(d, block, 'nightMin');
            const GF = window.SUPPLY_GAP_FILL || {};
            const kidVals = kids.map(k => {
                const f = GF[d] && GF[d][k.name];
                return { name: k.name, type: k.type, v: window.getNetFlow ? window.getNetFlow(d, k.name, 'totalSupply', true, 'source') : null,
                    raw: rawOf(d, k.name, 'totalSupply'), f: f ? Object.assign({ meter: k.name }, f) : null };
            });
            const selfF = GF[d] && GF[d][canonOf(block)] ? Object.assign({ meter: canonOf(block) }, GF[d][canonOf(block)]) : null;
            const net = window.getNetFlow ? window.getNetFlow(d, block, 'totalSupply', true, 'net') : raw;
            const netN = window.getNetFlow ? window.getNetFlow(d, block, 'nightMin', true, 'net') : rawN;
            let use = false, why = '';
            if (!has(net)) { why = '자료 없음'; reason.none++; }
            else if (net <= 0) {
                if (has(raw) && raw > 0 && kids.length) { why = '하위 블록 차감 후 0 이하'; reason.neg++; }
                else { why = '0 (계측 없음)'; reason.zero++; }
            } else if (!isSpecial && net >= SUP_MAX) { why = `${SUP_MAX.toLocaleString()} 이상 (튀는 값)`; reason.big++; }
            else { use = true; }
            // 자동 보정 뒤에도 튀는 날(js/supplyReview.js)은 자동 제외 · 야간최소도 함께 오른 급증은 '누수 의심'으로 그대로 사용
            const rv = window.SupplyReview ? window.SupplyReview.status(block, d) : null;
            if (rv && use && window.SupplyReview.excluded(block, d)) {
                use = false;
                why = rv.dec ? `담당자 제외${rv.dec.by ? ' (' + rv.dec.by + ')' : ''}` : `자동 제외: ${window.SupplyReview.KIND_TEXT[rv.kind] || ''}`;
                reason.auto++;
            } else if (rv && rv.kind === 'leak' && use) reason.leak++;
            if (use) { sSum += net; sN++; }
            let useN = false, whyN = '';
            if (!has(netN)) whyN = '자료 없음';
            else if (netN <= 0) whyN = '0 이하';
            else if (netN >= MNF_MAX) whyN = `${MNF_MAX.toLocaleString()} 이상`;
            else { useN = true; nSum += netN; nN++; }
            const fill = window.supplyFillInfo ? window.supplyFillInfo(d, block) : null;   // 자동 보정 (나눠 채움·적산 차이·되돌아간 값)
            if (fill && fill.kind === 'cancel') { reason.cancel++; if (!use) why = '되돌아간 값 (자동 제외)'; }
            else if (fill && use) { if (fill.kind === 'acc') reason.fix++; else reason.fill++; }
            // 나눠 채우기 전 순공급량 (기존)
            const netOrig = fill && window.getNetFlowOriginal ? window.getNetFlowOriginal(d, block, 'totalSupply', true, 'net') : undefined;
            rows.push({ d, raw, selfF, kids: kidVals, net, netOrig, use, why, rawN, netN, useN, whyN, fill, rv });
        });
        if (opts.inCache || !window.runWithNetFlowCache) run(); else window.runWithNetFlowCache(run);
        return {
            block, rows, kids, isSpecial,
            used: sN, excluded: ds.length - sN, total: ds.length, reason,
            supplyAvg: sN ? sSum / sN : null, mnfAvg: nN ? nSum / nN : null, mnfUsed: nN, mnfExcluded: ds.length - nN,
            source: sN > 0 ? 'daily' : 'none'
        };
    }

    // 자료가 바뀔 때까지 요약만 기억 (2026-12-16 속도 개선: 표를 열 때마다 94개 블록의 모든 날을 다시 따지던 것)
    let memo = new Map(), memoSrc = [];
    function remember(key, calc) {
        const g = window.GlobalWaterData || {};
        const src = [g.supplyData, g.supplyDeps, window.SUPPLY_GAP_FILL, window.__supplyDataVer, window.__supplyReviewVer, window.VERIFIED_YIELD_DATA];
        if (src.some((x, i) => x !== memoSrc[i])) { memo = new Map(); memoSrc = src; }
        if (!memo.has(key)) memo.set(key, calc());
        return memo.get(key);
    }
    const brief = (a) => ({ source: a.source, excluded: a.excluded, mnfExcluded: a.mnfExcluded, used: a.used, total: a.total, reason: a.reason });

    // ───────────────────────── 유수율 리포트 표에 표시 ─────────────────────────
    function decorateMatrix() {
        const body = $('yieldMatrixBody');
        if (!body || typeof currentYieldStartIdx === 'undefined') return;
        const ms = months();
        const t0 = performance.now();
        let marked = 0;
        const all = () => body.querySelectorAll('tr[data-block]').forEach(tr => {
            const cells = tr.querySelectorAll('td.val-supply');
            if (!cells.length) return;
            const block = tr.getAttribute('data-block');
            cells.forEach((td, k) => {
                const label = ms[currentYieldStartIdx + k] && ms[currentYieldStartIdx + k].label;
                if (!label) return;
                const a = remember('m|' + block + '|' + label, () => brief(auditMonth(block, label, { light: true, inCache: true })));
                td.dataset.saBlock = block;
                td.dataset.saMonth = label;
                td.classList.add('sa-cell');
                const r = a.reason;
                if (a.source === 'verified') {
                    td.classList.add('sa-verified');
                    td.title = `${block} ${label}: 클라우드 일자료가 없어 검증된 엑셀 계산값 사용 · 누르면 내역`;
                    marked++;
                } else if (a.source === 'daily' && a.excluded > 0) {
                    td.classList.add('sa-fixed');
                    const parts = [];
                    if (r.none) parts.push(`자료 없음 ${r.none}일`);
                    if (r.zero) parts.push(`0 ${r.zero}일`);
                    if (r.neg) parts.push(`차감 후 0 이하 ${r.neg}일`);
                    if (r.big) parts.push(`튀는 값 ${r.big}일`);
                    td.title = `${block} ${label}: ${a.total}일 중 ${a.used}일 평균 (${parts.join(', ')} 제외) · 누르면 내역`;
                    marked++;
                } else {
                    td.title = `${block} ${label}: ${a.used}일 모두 사용 · 누르면 내역`;
                }
            });
        });
        if (window.runWithNetFlowCache) window.runWithNetFlowCache(all); else all();
        body.onclick = (e) => {
            const td = e.target.closest('td.sa-cell');
            if (!td) return;
            openModal(td.dataset.saBlock, td.dataset.saMonth);
        };
        console.debug(`[SupplyAudit] 보정 표시 ${marked}칸, ${Math.round(performance.now() - t0)}ms`);
        setTimeout(() => updateReviewBadges(), 0);
    }

    // 공급량 '사용/제외' 칸: 자동 보정 종류 · 확인 필요는 [적용] 체크 (체크하면 유수율에 넣음)
    function fillText(f) {
        if (!f) return '';
        if (f.kind === 'acc') return `<span class="sa-fill" title="${esc(f.meter)}: 그날 기록이 앞뒤가 안 맞아(원래 ${fmt(f.orig)}) '적산 끝 − 전날 적산 끝' = ${fmt(f.v)} 으로 바로잡음 (앞뒤 중앙값 ${fmt(f.nb)})">사용 · 적산 차이로 바로잡음</span>`;
        if (f.kind === 'ext') return `<span class="sa-fill" title="${esc(f.meter)} ${fmt(f.v)} m³: ${has(f.orig) ? `계측 자료 ${fmt(f.orig)} 대신` : '계측 자료에 없어'} 외부 자료(${esc(f.src || '')})로 씀">사용 · ${esc(f.meter)} 외부 자료</span>`;
        if (f.kind === 'fill' && f.lh) return `<span class="sa-fill" title="${esc(f.meter)}: 적은 날·많은 날 ${f.n}일 합 ${fmt(f.total)} m³ ÷ ${f.n} = ${fmt(f.v)} (앞뒤 정상일 중앙값 ${fmt(f.nb)})">사용 · 적은 날·많은 날 짝 나눔</span> <small>${f.n}일 ÷</small>`;
        if (f.kind === 'fill' && f.pair) return `<span class="sa-fill" title="${esc(f.meter)}: 마이너스·플러스 두 날 합 ${fmt(f.total)} m³ ÷ 2 = ${fmt(f.v)} (앞뒤 정상일 중앙값 ${fmt(f.nb)})">사용 · 음수·양수 짝 나눔</span> <small>2일 ÷</small>`;
        if (f.kind === 'fill') return `<span class="sa-fill" title="${esc(f.meter)}: ${esc(f.from)} 다음 날 ~ ${esc(f.to)} ${f.n}일치 ${fmt(f.total)} m³ ÷ ${f.n} = ${fmt(f.v)}${esc(accSpan(f))} (앞뒤 정상일 중앙값 ${fmt(f.nb)})">사용 · 나눠 채움</span> <small>${f.n}일 ÷</small>`;
        return '';
    }
    function useCell(x, block) {
        const rv = x.rv;
        if (rv && rv.kind !== 'manual') {
            const k = (window.SupplyReview && window.SupplyReview.KIND_TEXT[rv.kind]) || '';
            const info = `<small class="sa-rv-info" title="주변 정상일 중앙값 ${fmt(rv.nb)} · 그날/주변 ${rv.ratio}배 · 야간최소 ${has(rv.m) ? fmt(rv.m, 1) : '-'} (주변 ${has(rv.mnb) ? fmt(rv.mnb, 1) : '-'})">${esc(k)} · ${rv.low != null ? `야간최소×24의 ${rv.low}배` : `주변의 ${rv.ratio}배`}</small>`;
            if (rv.kind === 'leak') return `<span class="sa-ok">사용</span> <span class="sa-leak">누수 의심</span> ${info}`;
            return `<span class="sa-rv">자동 제외</span> ${info}`;
        }
        if (x.use) return fillText(x.fill) || '<span class="sa-ok">사용</span>';
        return `<span class="sa-no">제외</span> <small>${esc(x.why)}</small>`;
    }

    // ───────────────────────── 내역 창 ─────────────────────────
    // range: {from, to, dates, onBack} 이면 공급량 분석의 기간 내역
    function openModal(block, label, range) {
        const blocks = range ? (range.blocks || window.SUPPLY_BLOCKS_94 || []) : ((typeof getAllYieldReportBlocks === 'function') ? getAllYieldReportBlocks(true) : []);
        block = block || (typeof currentYieldSelectedBlock !== 'undefined' ? currentYieldSelectedBlock : blocks[0]);
        const ms = auditMonths();
        const rms = months();
        label = label || (rms.length ? rms[rms.length - 1].label : '');
        const a = range ? Object.assign(auditDates(block, range.dates), { label: `${range.from} ~ ${range.to}`, shown: null }) : auditMonth(block, label);
        let w = $('saModal');
        if (w) w.remove();
        w = document.createElement('div');
        w.id = 'saModal';
        w.className = 'svm-backdrop';
        const kidsTxt = a.kids.length ? a.kids.map(k => `${k.type === 'include' ? '+' : '−'} ${k.name}`).join(', ') : '';
        const r = a.reason;
        const chips = [
            `<span class="sa-chip ok">사용 ${a.used}일</span>`,
            r.none ? `<span class="sa-chip">자료 없음 ${r.none}일</span>` : '',
            r.zero ? `<span class="sa-chip">0 (계측 없음) ${r.zero}일</span>` : '',
            r.neg ? `<span class="sa-chip">차감 후 0 이하 ${r.neg}일</span>` : '',
            r.big ? `<span class="sa-chip warn">튀는 값 ${r.big}일</span>` : '',
            r.fill ? `<span class="sa-chip fill" title="계측이 빠졌다가 몰려 들어온 값을 일수로 나눠 채움">나눠 채움 ${r.fill}일</span>` : '',
            r.fix ? `<span class="sa-chip fill" title="그날 기록이 앞뒤가 안 맞아 '적산 끝 − 전날 적산 끝'으로 바로잡음">적산 차이로 바로잡음 ${r.fix}일</span>` : '',
            r.cancel ? `<span class="sa-chip" title="하루 튀고 다음 날 그만큼 마이너스로 돌아간 값">되돌아간 값 ${r.cancel}일</span>` : '',
            r.auto ? `<span class="sa-chip review" title="나눠 채워도 앞뒤와 맞지 않는 튀는 값·급감(하루·이틀만, 야간최소 변화 없음)">자동 제외 ${r.auto}일</span>` : '',
            r.leak ? `<span class="sa-chip leak" title="급증하면서 야간최소도 함께 오름 - 그대로 사용">누수 의심 ${r.leak}일</span>` : ''
        ].join('');
        const srcTxt = range ? (a.used ? '선택 기간 일자료 (공급량 분석 표와 같은 값)' : '선택 기간에 쓸 수 있는 자료 없음')
            : a.source === 'daily' ? '클라우드 일자료로 계산' : a.source === 'excluded' ? '일자료는 있지만 모두 걸러져 이 달 공급량은 비움 (예전 검증값도 같은 오류가 있어 쓰지 않음)' : a.source === 'verified' ? '클라우드 일자료가 없어 검증된 엑셀 계산값(verifiedYieldData) 사용' : '자료 없음';
        w.innerHTML = `<div class="svm-card sa-card" role="dialog">
            <div class="svm-head"><b><i class="fa-solid fa-magnifying-glass-chart" style="color:#D97706"></i> 공급량 보정 내역</b><button type="button" class="svm-x" title="닫기"><i class="fa-solid fa-xmark"></i></button></div>
            <div class="svm-body">
                <div class="svm-row">
                    ${range && range.onBack ? '<button type="button" class="svm-btn" id="saBack"><i class="fa-solid fa-arrow-left"></i> 목록</button>' : ''}
                    <select class="svm-input" id="saBlock">${blocks.map(b => `<option ${b === block ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>
                    ${range ? `<span class="sa-range">${esc(range.from)} ~ ${esc(range.to)}</span>` : `<select class="svm-input" id="saMonth" style="max-width:130px">${ms.map(m => `<option ${m.label === label ? 'selected' : ''}>${esc(m.label)}${m.extra ? ' (공급량만)' : ''}</option>`).join('')}</select>`}
                </div>
                <div class="sa-summary">
                    ${range ? `<div><span>기간 평균 공급량</span><b>${fmt(a.supplyAvg)} m³/일</b></div>
                    <div><span>기간 평균 야간최소</span><b>${fmt(a.mnfAvg, 1)} m³/h</b></div>
                    <div><span>사용 / 전체</span><b>${a.used} / ${a.total}일</b></div>` : `<div><span>${a.extra ? '월 공급량 (리포트 밖)' : '리포트 공급량'}</span><b>${fmt(a.shown && a.shown.supply)} m³/일</b></div>
                    <div><span>${a.extra ? '월 야간최소' : '리포트 야간최소'}</span><b>${fmt(a.shown && a.shown.mnf, 1)} m³/h</b></div>
                    <div><span>계산 기간</span><b>${esc(a.rows.length ? a.rows[0].d.slice(5) + ' ~ ' + a.rows[a.rows.length - 1].d.slice(5) : '-')}</b></div>`}
                </div>
                <div class="sa-src ${a.source}">${esc(srcTxt)}${a.source === 'daily' ? ` · ${a.total}일 중 ${a.used}일 평균 = <b>${fmt(a.supplyAvg)}</b>` : ''}</div>
                ${range ? '<div class="svm-note">공급량 분석 표에는 계측값을 그대로 보여 주고, 아래에서 \'제외\'로 표시된 날은 유수율 리포트의 월 공급량·야간최소 평균을 낼 때 빠지는 날입니다.</div>' : ''}
                <div class="sa-chips">${chips}</div>
                ${kidsTxt ? `<div class="svm-note">하루 공급량 = ${esc(block)} 계측값 ${esc(kidsTxt)} (+ 더함, − 뺌). 하위 계측도 자동 보정이 있으면 '원래 → 적용'으로 보여 줍니다.</div>` : ''}
                <div class="sa-table-wrap"><table class="nm-tbl sa-table">
                    <thead><tr><th>날짜</th><th>${esc(block)}<br><small>계측 공급량</small></th>${a.kids.map(k => `<th class="sa-kid-h">${k.type === 'include' ? '+' : '−'} ${esc(k.name)}</th>`).join('')}<th>순공급량<br><small>(기존/적용)</small></th><th>공급량</th><th>야간최소</th><th>야간최소</th></tr></thead>
                    <tbody>${a.rows.map(x => `<tr class="${x.use ? '' : 'sa-ex'}">
                        <td>${esc(x.d.slice(5))}</td>
                        <td>${meterCell(x.raw, x.selfF)}</td>
                        ${x.kids.map(k => `<td class="sa-kids">${meterCell(k.raw, k.f, k.v)}${!k.f && has(k.v) && has(k.raw) && Math.abs(k.v - k.raw) > 0.5 ? `<br><small class="sa-kfix" title="이 계측의 하위 블록을 더하고 뺀 값">순 ${fmt(k.v)}</small>` : ''}</td>`).join('')}
                        <td>${x.fill ? `<span class="sa-old" title="자동 보정 전 값">기존 ${has(x.netOrig) ? fmt(x.netOrig) : '없음'}</span><br><b class="sa-fill">적용 ${has(x.net) ? fmt(x.net) : '없음'}</b>` : `<b>${fmt(x.net)}</b>`}</td>
                        <td>${useCell(x, block)}</td>
                        <td>${fmt(x.netN, 1)}</td>
                        <td>${x.useN ? '<span class="sa-ok">사용</span>' : `<span class="sa-no">제외</span> <small>${esc(x.whyN)}</small>`}</td></tr>`).join('')}</tbody>
                </table></div>
                <details class="blk-notes"><summary><i class="fa-solid fa-circle-info"></i> 보정 규칙</summary><ul>
                    <li>계산 기간: 전월 16일 ~ 당월 15일, 월 공급량 = 사용한 날의 <b>평균</b> (빠진 날을 다른 값으로 채우지 않음)</li>
                    <li>하루 공급량 = 블록 적산차 − 하위(차감) 블록 적산차</li>
                    <li>빼는 날: 자료 없음 · 0 이하 · ${SUP_MAX.toLocaleString()} m³ 이상 (배수지·정수장은 상한 없음)</li>
                    <li>야간최소: 엑셀을 올릴 때 시간별 순시유량 중 0 초과 ${MNF_MAX.toLocaleString()} 미만의 최솟값, 월값은 0 초과 ${MNF_MAX.toLocaleString()} 미만인 날의 평균</li>
                    <li>클라우드 일자료로 계산이 안 되는 달은 검증된 엑셀 계산값을 씀</li>
                    <li>자동 보정: ① 되돌아간 값(하루 튀고 다음 날 그만큼 마이너스) 두 날 제외 ② 그날 기록이 앞뒤가 안 맞으면(마이너스·적산 끝 &lt; 시작) '적산 끝 − 전날 적산 끝'으로 바로잡음(앞뒤 ±35% 안일 때) ③ 아래 나눠 채움</li>
                    <li>자동 제외: 나눠 채움으로도 앞뒤와 맞지 않는 날 중 하루·이틀만 주변의 2.5배 넘게 튄 값(야간최소는 그대로) / 0.2배 미만 급감 / 일공급량 &lt; 야간최소×24×0.7 이면서 주변의 0.5배 미만. 요일(주말·공휴일)은 따로 보지 않음.</li>
                    <li>나눠 채움: 계측이 며칠 빠졌다가 다음 날 값이 몰려 들어오면(적산 시작값 0), 실제 사용량 = 그날 적산 끝값 − 마지막 정상일 적산 끝값을 '빠진 날 + 그날' 일수로 나눠 채움. 나눈 값이 앞뒤 정상일 중앙값의 ±35% 안일 때만 (아니면 지금처럼 제외)</li>
                    <li>적은 날·많은 날 짝: 계측이 하루 늦게 따라잡아 하루는 주변의 0.5배 미만, 이웃한 날은 1.4배 넘으면 2~3일 합을 일수로 나눔(주변 ±20% 안일 때, 요일은 보지 않음).</li>
                </ul></details>
            </div>
            <div class="svm-foot"><button type="button" class="svm-btn" id="saXlsx"><i class="fa-solid fa-file-excel"></i> 엑셀</button><button type="button" class="svm-btn primary" data-x>닫기</button></div></div>`;
        document.body.appendChild(w);
        const close = () => w.remove();
        w.querySelector('.svm-x').onclick = close;
        w.querySelector('[data-x]').onclick = close;
        w.addEventListener('click', (e) => { if (e.target === w) close(); });
        $('saBlock').onchange = (e) => openModal(e.target.value, range ? null : $('saMonth').value, range);
        if ($('saMonth')) $('saMonth').onchange = (e) => openModal($('saBlock').value, e.target.value);
        if ($('saBack')) $('saBack').onclick = () => { close(); range.onBack(); };
        $('saXlsx').onclick = () => {
            if (typeof XLSX === 'undefined') return;
            const head = ['날짜', '계측 공급량', ...a.kids.map(k => `${k.type === 'include' ? '+' : '−'}${k.name}`), '순공급량(적용)', '나눠 채우기 전(기존)', '공급량 사용', '제외 사유', '야간최소', '야간최소 사용', '제외 사유'];
            const aoa = [[`${block} ${a.label || label} 공급량 보정 내역`], [srcTxt], head, ...a.rows.map(x => [x.d, x.raw, ...x.kids.map(k => (has(k.v) ? Math.round(k.v) : '') + (k.f ? ` (원래 ${has(k.raw) ? Math.round(k.raw) : '없음'}, ${fixShort(k.f)})` : '')), has(x.net) ? Math.round(x.net) : '', x.fill ? (has(x.netOrig) ? Math.round(x.netOrig) : '없음') : '', x.use ? (x.fill ? (x.fill.kind === 'acc' ? '사용(적산 차이로 바로잡음)' : x.fill.kind === 'ext' ? `사용(${x.fill.meter} 더함)` : `사용(나눠 채움 ${x.fill.n || ''}일)`) : (x.rv && x.rv.kind === 'leak' ? '사용(누수 의심)' : '사용')) : '제외', x.why + (x.rv && x.rv.kind !== 'manual' ? ` [${(window.SupplyReview.KIND_TEXT[x.rv.kind] || '')} · 주변의 ${x.rv.ratio}배]` : ''), has(x.netN) ? x.netN : '', x.useN ? '사용' : '제외', x.whyN]),
                [], ['사용 일수', a.used, '평균', a.supplyAvg ? Math.round(a.supplyAvg) : '']];
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '보정내역');
            XLSX.writeFile(wb, `공급량보정_${block}_${String(a.label || label).replace(/\s/g, '').replace(/~/g, '_')}.xlsx`);
        };
    }

    // ───────────────────────── 1. 공급량 분석 (기간 선택) ─────────────────────────
    function supplyRange() {
        const dates = (typeof currentActiveSupplyDates !== 'undefined' && currentActiveSupplyDates) ? currentActiveSupplyDates.slice() : [];
        const blocks = window.SUPPLY_BLOCKS_94 || [];
        return { dates, from: dates[0] || '', to: dates[dates.length - 1] || '', blocks };
    }
    function reasonText(r, a) {
        const parts = [];
        if (r.none) parts.push(`자료 없음 ${r.none}일`);
        if (r.zero) parts.push(`계측값 0 ${r.zero}일`);
        if (r.neg) parts.push(`차감 후 0 이하 ${r.neg}일`);
        if (r.big) parts.push(`튀는 값 ${r.big}일`);
        if (a && a.mnfExcluded) parts.push(`야간최소 제외 ${a.mnfExcluded}일`);
        return parts;
    }
    // 기간 안 모든 블록 계산 (한 번에 캐시 안에서)
    function auditSupplyRange(R) {
        const out = [];
        const run = () => R.blocks.forEach(b => out.push(auditDates(b, R.dates, { inCache: true })));
        if (window.runWithNetFlowCache) window.runWithNetFlowCache(run); else run();
        return out;
    }
    function openSupplyList(showAll) {
        const R = supplyRange();
        if (!R.dates.length) return;
        const t0 = performance.now();
        const list = auditSupplyRange(R);
        const fixed = list.filter(a => a.excluded > 0 || a.mnfExcluded > 0);
        fixed.sort((a, c) => (c.excluded - a.excluded) || (c.mnfExcluded - a.mnfExcluded));
        const shown = showAll ? list.slice().sort((a, c) => (c.excluded - a.excluded) || (c.mnfExcluded - a.mnfExcluded)) : fixed;
        const sumR = { none: 0, zero: 0, neg: 0, big: 0 };
        fixed.forEach(a => Object.keys(sumR).forEach(k => { sumR[k] += a.reason[k]; }));
        let w = $('saListModal');
        if (w) w.remove();
        w = document.createElement('div');
        w.id = 'saListModal';
        w.className = 'svm-backdrop';
        const region = (b) => (typeof getBlockRegion === 'function' ? getBlockRegion(b) : '');
        w.innerHTML = `<div class="svm-card sa-card" role="dialog">
            <div class="svm-head"><b><i class="fa-solid fa-magnifying-glass-chart" style="color:#D97706"></i> 공급량 보정 내역 · 블록 목록</b><button type="button" class="svm-x" title="닫기"><i class="fa-solid fa-xmark"></i></button></div>
            <div class="svm-body">
                <div class="sa-summary">
                    <div><span>기간</span><b>${esc(R.from)} ~ ${esc(R.to)} (${R.dates.length}일)</b></div>
                    <div><span>보정(제외일) 있는 블록</span><b>${fixed.length} / ${list.length}개</b></div>
                    <div><span>제외한 날 합계</span><b>${fixed.reduce((s, a) => s + a.excluded, 0)}일</b></div>
                </div>
                <div class="sa-chips">
                    ${sumR.none ? `<span class="sa-chip">자료 없음 ${sumR.none}일</span>` : ''}
                    ${sumR.zero ? `<span class="sa-chip">0 (계측 없음) ${sumR.zero}일</span>` : ''}
                    ${sumR.neg ? `<span class="sa-chip">차감 후 0 이하 ${sumR.neg}일</span>` : ''}
                    ${sumR.big ? `<span class="sa-chip warn">튀는 값 ${sumR.big}일</span>` : ''}
                    <label class="sa-all"><input type="checkbox" id="saListAll" ${showAll ? 'checked' : ''}> 보정 없는 블록도 보기</label>
                </div>
                <div class="svm-note">공급량 분석 표의 값은 계측값 그대로이고, 여기서 '제외'한 날은 유수율 리포트의 월 평균을 낼 때 빠집니다. 줄을 누르면 날짜별 내역을 봅니다.</div>
                <div class="sa-table-wrap"><table class="nm-tbl sa-table sa-list">
                    <thead><tr><th>블록</th><th>권역</th><th>공급량 사용</th><th>제외 사유</th><th>기간 평균</th></tr></thead>
                    <tbody>${shown.length ? shown.map(a => `<tr data-b="${esc(a.block)}" class="${a.excluded || a.mnfExcluded ? '' : 'sa-clean'}">
                        <td><b>${esc(a.block)}</b></td><td>${esc(region(a.block))}</td>
                        <td>${a.used} / ${a.total}일${a.excluded ? ` <span class="sa-no">−${a.excluded}</span>` : ''}</td>
                        <td class="sa-why">${esc(reasonText(a.reason, a).join(', ') || '없음')}</td>
                        <td>${fmt(a.supplyAvg)}</td></tr>`).join('') : '<tr><td colspan="5" style="text-align:center;padding:20px;color:#64748B">이 기간에 보정(제외)한 날이 있는 블록이 없습니다.</td></tr>'}</tbody>
                </table></div>
            </div>
            <div class="svm-foot"><span class="sa-ms">${Math.round(performance.now() - t0)}ms</span><button type="button" class="svm-btn" id="saListXlsx"><i class="fa-solid fa-file-excel"></i> 엑셀</button><button type="button" class="svm-btn primary" data-x>닫기</button></div></div>`;
        document.body.appendChild(w);
        const close = () => w.remove();
        w.querySelector('.svm-x').onclick = close;
        w.querySelector('[data-x]').onclick = close;
        w.addEventListener('click', (e) => { if (e.target === w) close(); });
        $('saListAll').onchange = (e) => openSupplyList(e.target.checked);
        w.querySelector('tbody').onclick = (e) => {
            const tr = e.target.closest('tr[data-b]');
            if (!tr) return;
            const b = tr.dataset.b;
            close();
            // 왼쪽 표·오른쪽 차트도 그 블록으로
            if (typeof selectSupplyBlock === 'function') { try { selectSupplyBlock(b); } catch (er) {} }
            openModal(b, null, Object.assign({}, R, { onBack: () => openSupplyList(showAll) }));
        };
        $('saListXlsx').onclick = () => {
            if (typeof XLSX === 'undefined') return;
            const aoa = [[`공급량 보정 내역 ${R.from} ~ ${R.to}`], ['블록', '권역', '사용 일수', '전체 일수', '제외 일수', '자료 없음', '0', '차감 후 0 이하', '튀는 값', '야간최소 제외', '기간 평균 공급량']];
            shown.forEach(a => aoa.push([a.block, region(a.block), a.used, a.total, a.excluded, a.reason.none, a.reason.zero, a.reason.neg, a.reason.big, a.mnfExcluded, a.supplyAvg ? Math.round(a.supplyAvg) : '']));
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '보정블록');
            XLSX.writeFile(wb, `공급량보정_블록목록_${R.from}_${R.to}.xlsx`);
        };
    }
    // 공급량 분석 표: 리포트 평균에서 빠지는 날의 칸에 표시 + 버튼 개수
    function decorateSupplyTable() {
        const tbody = $('supplyDailyTbody');
        const R = supplyRange();
        const btnN = $('btnSupplyAuditN');
        if (!tbody || !R.dates.length) return;
        const t0 = performance.now();
        let nBlk = 0;
        const rk = `d|${R.dates[0]}|${R.dates[R.dates.length - 1]}|${R.dates.length}|`;
        const run = () => tbody.querySelectorAll('td.sticky-col-1[data-block]:not([data-sub])').forEach(td => {
            const b = td.dataset.block;
            const tr1 = td.parentElement, tr2 = tr1.nextElementSibling;
            const a = auditDates(b, R.dates, { inCache: true });
            remember(rk + b, () => brief(a));
            if (a.excluded || a.mnfExcluded) nBlk++;
            const cells1 = tr1.querySelectorAll('td.date-col'), cells2 = tr2 ? tr2.querySelectorAll('td.date-col') : [];
            a.rows.forEach((x, i) => {
                if (!x.use && cells1[i]) { cells1[i].classList.add('sa-xday'); cells1[i].title = `${b} ${x.d}: 월 평균에서 제외 (${x.why})`; }
                else if (x.rv && x.rv.kind === 'leak' && cells1[i]) { cells1[i].classList.add('sa-leakday'); cells1[i].title = `${b} ${x.d}: 급증 + 야간최소 동반 (누수 의심) · 주변의 ${x.rv.ratio}배`; }
                if (x.rv && !x.use && x.rv.kind !== 'manual' && cells1[i]) { cells1[i].classList.remove('sa-xday'); cells1[i].classList.add('sa-rvday'); cells1[i].title = `${b} ${x.d}: ${x.why} · 주변 중앙값 ${fmt(x.rv.nb)} (그날 ${x.rv.ratio}배)`; }
                else if (x.fill && x.fill.kind === 'ext' && cells1[i]) { cells1[i].classList.add('sa-fillday'); cells1[i].title = `${b} ${x.d}: ${has(x.fill.orig) ? `계측 자료 ${fmt(x.fill.orig)} m³ 대신` : `계측 자료에 ${x.fill.meter || b} 값이 없어`} 외부 자료 ${fmt(x.fill.v)} m³ 사용 (${x.fill.src || ''})`; }
                else if (x.fill && x.fill.kind === 'acc' && cells1[i]) { cells1[i].classList.add('sa-fillday'); cells1[i].title = `${b} ${x.d}: 그날 기록이 앞뒤가 안 맞아 '적산 끝 − 전날 적산 끝' ${fmt(x.fill.v)} 으로 바로잡음`; }
                else if (x.fill && cells1[i]) { cells1[i].classList.add('sa-fillday'); cells1[i].title = `${b} ${x.d}: 계측이 빠졌다가 몰려 들어온 값을 나눠 채움 · 기존 ${has(x.netOrig) ? fmt(x.netOrig) : '없음'} → 적용 ${fmt(x.net)} (${x.fill.n}일치 ${fmt(x.fill.total)} m³ ÷ ${x.fill.n})`; }
                if (!x.useN && cells2[i]) { cells2[i].classList.add('sa-xday'); cells2[i].title = `${b} ${x.d}: 야간최소 평균에서 제외 (${x.whyN})`; }
            });
        });
        if (window.runWithNetFlowCache) window.runWithNetFlowCache(run); else run();
        // 버튼 숫자는 전체 94개 블록 기준
        if (btnN) {
            let n = 0;
            const all = () => R.blocks.forEach(b => { const a = remember(rk + b, () => brief(auditDates(b, R.dates, { inCache: true }))); if (a.excluded || a.mnfExcluded) n++; });
            if (window.runWithNetFlowCache) window.runWithNetFlowCache(all); else all();
            btnN.textContent = n ? `${n}개 블록` : '없음';
            btnN.classList.toggle('zero', !n);
        }
        console.debug(`[SupplyAudit] 공급량 표 제외일 표시 ${Math.round(performance.now() - t0)}ms`);
        setTimeout(() => updateReviewBadges(), 0);
    }

    // ───────────────────────── 보정 목록 (유수율 리포트 기간 · 모든 블록, 보기 전용) ─────────────────────────
    const FIX_TYPES = [
        ['all', '전체'],
        ['fill', '나눠 채움'],
        ['acc', '적산 차이로 바로잡음'],
        ['ext', '외부 자료 더함'],
        ['cancel', '되돌아간 값 제외'],
        ['auto', '자동 제외'],
        ['leak', '누수 의심 (사용)']
    ];
    function collectFixes() {
        const blocks = (typeof getAllYieldReportBlocks === 'function') ? getAllYieldReportBlocks(true) : (window.SUPPLY_BLOCKS_94 || []);
        const ms = auditMonths();
        if (!ms.length) return { items: [], from: '', to: '' };
        const sd = (window.GlobalWaterData && window.GlobalWaterData.supplyData) || {};
        let d0 = '', d1 = '';
        for (const d in sd) if (/^\d{4}-\d{2}-\d{2}$/.test(d)) { if (!d0 || d < d0) d0 = d; if (d > d1) d1 = d; }
        const days = [];   // 일자료 첫날 ~ 마지막 날 (중간에 기록이 통째로 빠진 날도 넣음 = 나눠 채운 날)
        ms.forEach(m => periodOf(m.label).forEach(d => { if (d >= d0 && d <= d1) days.push([d, m.label]); }));
        const from = days.length ? days[0][0] : '', to = days.length ? days[days.length - 1][0] : '';
        const items = [];
        const run = () => blocks.forEach(b => {
            const rvMap = window.SupplyReview ? window.SupplyReview.analyze(b) : new Map();
            days.forEach(([d, mo]) => {
                const f = window.supplyFillInfo ? window.supplyFillInfo(d, b) : null;
                const r = rvMap.get(d);
                if (!f && !r) return;
                const net = window.getNetFlow(d, b, 'totalSupply', true, 'net');
                let type, orig, applied;
                if (r && r.kind === 'leak') { type = 'leak'; orig = net; applied = net; }
                else if (r && r.auto === 'exclude') { type = 'auto'; orig = net; applied = null; }
                else if (f) {
                    type = f.kind === 'acc' ? 'acc' : f.kind === 'cancel' ? 'cancel' : f.kind === 'ext' ? 'ext' : 'fill';
                    orig = window.getNetFlowOriginal ? window.getNetFlowOriginal(d, b, 'totalSupply', true, 'net') : null;
                    applied = has(net) ? net : null;
                } else return;
                items.push({ b, d, mo, type, orig, applied, f, r });
            });
        });
        if (window.runWithNetFlowCache) window.runWithNetFlowCache(run); else run();
        return { items, from, to };
    }
    function fixWhy(it) {
        if (it.type === 'leak' || it.type === 'auto') return `${(window.SupplyReview && window.SupplyReview.KIND_TEXT[it.r.kind]) || ''} · ${it.r.low != null ? `일공급량이 야간최소×24의 ${it.r.low}배` : `주변 중앙값 ${fmt(it.r.nb)}의 ${it.r.ratio}배`}${has(it.r.m) ? ` · 야간최소 ${fmt(it.r.m, 1)} (주변 ${has(it.r.mnb) ? fmt(it.r.mnb, 1) : '-'})` : ''}`;
        const f = it.f;
        if (f.kind === 'acc') return `${f.meter}: 그날 기록 ${fmt(f.orig)} 이 앞뒤가 안 맞아 '적산 끝 − 전날 적산 끝'`;
        if (f.kind === 'ext') return `${f.meter} ${fmt(f.v)} m³ 를 외부 자료로 더함 (${f.src || ''})`;
        if (f.lh) return `${f.meter}: 적은 날·많은 날 ${f.n}일 합 ${fmt(f.total)} m³ ÷ ${f.n} (앞뒤 중앙값 ${fmt(f.nb)})`;
        if (f.pair) return `${f.meter}: 마이너스·플러스 두 날 합 ${fmt(f.total)} m³ ÷ 2 (앞뒤 중앙값 ${fmt(f.nb)})`;
        if (f.kind === 'cancel') return `${f.meter}: 하루 튀고 다음 날 그만큼 마이너스(${fmt(f.orig)})`;
        return `${f.meter}: ${f.from} 다음 날 ~ ${f.to} ${f.n}일치 ${fmt(f.total)} m³ ÷ ${f.n}${accSpan(f)} (앞뒤 중앙값 ${fmt(f.nb)})`;
    }
    // 나눠 채움에 쓴 적산값: 끊긴 날 00시 → 다시 들어온 날 00시(그날 00시 값이 없으면 그날 24시)
    function accSpan(f) {
        if (!f || !has(f.a0) || !has(f.a1)) return '';
        return f.at00 ? ` · 적산 ${fmt(f.a0)}(끊긴 날 00시) → ${fmt(f.a1)}(다시 들어온 날 00시)` : ` · 적산 ${fmt(f.a0)}(끊긴 날 00시) → ${fmt(f.a1)}(${f.to.slice(5)} 24시, 그날 00시 값 없음)`;
    }
    // 블록·월 단위로 묶기 (대표 한 줄: 기존 월 공급량 → 적용 월 공급량, 보정 종류별 일수)
    function groupFixes(items) {
        const map = new Map();
        items.forEach(it => {
            const k = it.b + '|' + it.mo;
            let g = map.get(k);
            if (!g) { g = { b: it.b, mo: it.mo, its: [], cnt: {} }; map.set(k, g); }
            g.its.push(it);
            g.cnt[it.type] = (g.cnt[it.type] || 0) + 1;
        });
        const ms = months().map(m => m.label);
        const ams = auditMonths().map(m => m.label);
        const groups = [...map.values()];
        const series = new Map();
        const seriesOf = (b) => { if (!series.has(b)) series.set(b, (typeof getYieldBlockSeries === 'function') ? getYieldBlockSeries(b) : null); return series.get(b); };
        const run = () => groups.forEach(g => {
            const special = /배수지|정수장/.test(g.b);
            let sum = 0, n = 0;
            periodOf(g.mo).forEach(d => {
                const v = window.getNetFlowOriginal ? window.getNetFlowOriginal(d, g.b, 'totalSupply', true, 'net') : null;
                if (has(v) && v > 0 && (special || v < SUP_MAX)) { sum += v; n++; }
            });
            g.orig = n ? sum / n : null;
            g.origN = n;
            const i = ms.indexOf(g.mo);
            if (i >= 0) {
                const sr = seriesOf(g.b);
                g.applied = sr && has(sr.supply[i]) ? sr.supply[i] : null;
            } else {
                // 유수율 리포트 밖 달: 리포트와 같은 식(보정 뒤 사용한 날 평균)
                const a = auditDates(g.b, periodOf(g.mo), { inCache: true });
                g.applied = has(a.supplyAvg) ? a.supplyAvg : null;
                g.extra = true;
            }
            g.chg = has(g.orig) && has(g.applied) && g.orig > 0 ? (g.applied - g.orig) / g.orig : null;
            g.mi = ams.indexOf(g.mo);
        });
        if (window.runWithNetFlowCache) window.runWithNetFlowCache(run); else run();
        return groups;
    }
    function openReviewList(opts) {
        opts = opts || {};
        const t0 = performance.now();
        const { items, from, to } = collectFixes();
        const groups = groupFixes(items);
        const show = opts.kind || 'all';
        const q = (opts.q || '').trim();
        const sortBy = opts.sort || 'block';
        const cnt = (k) => (k === 'all' ? groups.length : groups.filter(g => g.cnt[k]).length);
        let sel = groups.filter(g => (show === 'all' || g.cnt[show]) && (!q || g.b.includes(q)));
        if (sortBy === 'chg') sel.sort((x, y) => Math.abs(y.chg || 0) - Math.abs(x.chg || 0));
        else sel.sort((x, y) => (x.b === y.b ? x.mi - y.mi : x.b.localeCompare(y.b, 'ko')));
        const LIMIT = 600;
        const more = sel.length > LIMIT ? sel.length - LIMIT : 0;
        sel = sel.slice(0, LIMIT);
        const byBlock = {};
        groups.forEach(g => { byBlock[g.b] = (byBlock[g.b] || 0) + 1; });
        const freq = Object.entries(byBlock).sort((a, c) => c[1] - a[1]).slice(0, 10);
        const typeText = Object.fromEntries(FIX_TYPES);
        const SHORT = { fill: '나눠 채움', acc: '적산 차이', ext: '배수지 더함', cancel: '되돌아간 값', auto: '자동 제외', leak: '누수 의심' };
        const summary = (g) => Object.keys(SHORT).filter(k => g.cnt[k]).map(k => `<span class="sa-gchip ${k}">${SHORT[k]} ${g.cnt[k]}일</span>`).join(' ');
        // 대표 근거: 자동 제외 > 나눠 채움 > 그 밖 순으로 첫 날 근거
        const lead = (g) => {
            const pri = ['auto', 'cancel', 'fill', 'acc', 'ext', 'leak'];
            const it = pri.map(k => g.its.find(x => x.type === k)).find(Boolean) || g.its[0];
            const t = fixWhy(it);
            return `${it.d.slice(5)} ${t.length > 70 ? t.slice(0, 70) + '…' : t}${g.its.length > 1 ? ` 외 ${g.its.length - 1}일` : ''}`;
        };
        const chgTxt = (g) => (g.chg === null ? '' : `<small class="${Math.abs(g.chg) >= 0.05 ? 'sa-chg-big' : ''}">${g.chg >= 0 ? '+' : ''}${(g.chg * 100).toFixed(1)}%</small>`);
        let w = $('saRvModal');
        if (w) w.remove();
        w = document.createElement('div');
        w.id = 'saRvModal';
        w.className = 'svm-backdrop';
        w.innerHTML = `<div class="svm-card sa-card mw-card" role="dialog">
            <div class="svm-head"><b><i class="fa-solid fa-list-check" style="color:#7C3AED"></i> 공급량 보정 목록 <small>${esc(from)} ~ ${esc(to)} · 블록·월 단위 · 보기 전용</small></b><button type="button" class="svm-x" title="닫기 (Esc)"><i class="fa-solid fa-xmark"></i></button></div>
            <div class="svm-body">
                <div class="mw-top"><div class="mw-regions">${FIX_TYPES.map(([k, t]) => `<button type="button" data-k="${k}" class="${show === k ? 'on' : ''}">${t} <span>${cnt(k)}</span></button>`).join('')}</div>
                    <select id="saFixSort" class="svm-input" style="max-width:120px;margin-left:auto"><option value="block" ${sortBy === 'block' ? 'selected' : ''}>블록·월 순</option><option value="chg" ${sortBy === 'chg' ? 'selected' : ''}>변화 큰 순</option></select>
                    <input type="search" id="saFixFind" class="svm-input" placeholder="블록 찾기" value="${esc(q)}" style="max-width:130px"></div>
                <div class="svm-note">보정이 있었던 블록·월 ${groups.length}개 (날짜 ${items.length}일). 기존 = 보정 전 원래 자료의 월 평균, 적용 = 유수율 리포트 월 공급량(리포트 밖 '공급량만' 달은 같은 식으로 계산한 월 평균). 줄을 누르면 그 달 날짜별 값과 보정 내역을 봅니다.${freq.length ? `<br>보정 달이 많은 블록: ${freq.map(([b, n]) => `${esc(b)} ${n}`).join(' · ')}` : ''}</div>
                <div class="sa-table-wrap"><table class="nm-tbl sa-table sa-list sa-rv-list">
                    <thead><tr><th>블록</th><th>월</th><th>기존</th><th>적용</th><th>보정</th><th>대표 내용</th></tr></thead>
                    <tbody>${sel.length ? sel.map(g => `<tr data-b="${esc(g.b)}" data-m="${esc(g.mo)}">
                        <td><b>${esc(g.b)}</b></td><td>${esc(g.mo)}${g.extra ? '<br><small class="sa-extra" title="부과량이 아직 없어 유수율 리포트에는 없는 달 - 공급량만">공급량만</small>' : ''}</td>
                        <td><span class="sa-fix-orig">${has(g.orig) ? fmt(g.orig) : '없음'}</span></td>
                        <td><b>${has(g.applied) ? fmt(g.applied) : '비움'}</b> ${chgTxt(g)}</td>
                        <td>${summary(g)}</td>
                        <td class="sa-why">${esc(lead(g))}</td></tr>`).join('') : '<tr><td colspan="6" style="text-align:center;padding:20px;color:#64748B">해당하는 달이 없습니다.</td></tr>'}</tbody>
                </table></div>
                ${more ? `<div class="svm-note">${more}개 더 있음 - 블록 찾기로 좁혀 보세요.</div>` : ''}
            </div>
            <div class="svm-foot"><span class="sa-ms">${Math.round(performance.now() - t0)}ms</span><button type="button" class="svm-btn" id="saFixXlsx"><i class="fa-solid fa-file-excel"></i> 엑셀</button><button type="button" class="svm-btn primary" data-x>닫기</button></div></div>`;
        document.body.appendChild(w);
        const close = () => w.remove();
        const reopen = (o) => openReviewList(Object.assign({ kind: show, q: $('saFixFind').value, sort: $('saFixSort').value }, o));
        w.querySelector('.svm-x').onclick = close;
        w.querySelector('[data-x]').onclick = close;
        w.addEventListener('click', (e) => { if (e.target === w) close(); });
        w.querySelectorAll('.mw-regions [data-k]').forEach(b => b.onclick = () => reopen({ kind: b.dataset.k }));
        $('saFixFind').onchange = () => reopen({});
        $('saFixSort').onchange = () => reopen({});
        w.querySelectorAll('tbody tr[data-b]').forEach(tr => tr.onclick = () => { close(); openModal(tr.dataset.b, tr.dataset.m); });
        $('saFixXlsx').onclick = () => {
            if (typeof XLSX === 'undefined') return;
            const sum = [[`공급량 보정 목록 (블록·월) ${from} ~ ${to}`], ['블록', '월', '기존 월 공급량', '적용 월 공급량', '변화(%)', ...Object.values(SHORT).map(t => t + '(일)')]];
            groups.slice().sort((x, y) => (x.b === y.b ? x.mi - y.mi : x.b.localeCompare(y.b, 'ko'))).forEach(g => sum.push([g.b, g.mo, has(g.orig) ? Math.round(g.orig) : '', has(g.applied) ? Math.round(g.applied) : '비움', g.chg === null ? '' : +(g.chg * 100).toFixed(1), ...Object.keys(SHORT).map(k => g.cnt[k] || '')]));
            const day = [['블록', '날짜', '월', '기존(원래 자료)', '적용(계산에 쓴 값)', '처리', '근거']];
            items.forEach(it => day.push([it.b, it.d, it.mo, has(it.orig) ? Math.round(it.orig) : '', it.type === 'auto' || it.type === 'cancel' ? '제외' : (has(it.applied) ? Math.round(it.applied) : '제외'), typeText[it.type] || '', fixWhy(it)]));
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sum), '블록·월');
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(day), '날짜별');
            XLSX.writeFile(wb, `공급량보정목록_${from}_${to}.xlsx`);
        };
        updateReviewBadges(items, groups.length);
    }
    // 버튼 숫자: 보정이 있었던 블록·월 개수
    function updateReviewBadges(items, nGroups) {
        const n = nGroups !== undefined ? nGroups : remember('fixes', () => new Set((items || collectFixes().items).map(it => it.b + '|' + it.mo)).size);
        document.querySelectorAll('.sa-rv-n').forEach(el => { el.textContent = n ? `${n}건` : '없음'; el.classList.toggle('zero', !n); });
    }
    let badgeTimer = null;
    document.addEventListener('supply-review-changed', () => { clearTimeout(badgeTimer); badgeTimer = setTimeout(() => updateReviewBadges(), 300); });

    window.SupplyAudit = { auditMonth, auditDates, decorateMatrix, openModal, openSupplyList, decorateSupplyTable, openReviewList, updateReviewBadges };
})();
