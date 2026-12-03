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
    const fmt = (v, d) => (has(v) ? Number(v).toLocaleString(undefined, { maximumFractionDigits: d === undefined ? 0 : d }) : '-');
    const months = () => (typeof YIELD_REPORT_MONTHS !== 'undefined' ? YIELD_REPORT_MONTHS : []);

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
        else {
            const V = window.VERIFIED_YIELD_DATA || {};
            const vs = V[block] || (typeof normalizeTopologySubBlockName === 'function' ? V[normalizeTopologySubBlockName(block)] : null);
            if (vs && i >= 0 && has(vs.supply && vs.supply[i])) source = 'verified';
        }
        // 리포트에 실제로 나온 값 (창에서만: 시리즈 계산이 무거움)
        if (!opts.light && i >= 0 && typeof getYieldBlockSeries === 'function') {
            const sr = getYieldBlockSeries(block);
            shown = { supply: sr.supply[i], mnf: sr.mnf[i] };
        }
        return Object.assign(a, { label, shown, source });
    }

    /**
     * 한 블록의 날짜 목록(ds) 내역 - 공급량 분석(기간 선택)과 월 리포트가 함께 씀
     */
    function auditDates(block, ds, opts) {
        opts = opts || {};
        const isSpecial = /배수지|정수장/.test(block);
        const kids = children(block);
        const rows = [];
        const reason = { none: 0, zero: 0, neg: 0, big: 0, fill: 0 };
        let sSum = 0, sN = 0, nSum = 0, nN = 0;
        const run = () => ds.forEach(d => {
            const raw = rawOf(d, block, 'totalSupply');
            const rawN = rawOf(d, block, 'nightMin');
            const kidVals = kids.map(k => ({ name: k.name, type: k.type, v: window.getNetFlow ? window.getNetFlow(d, k.name, 'totalSupply', true, 'source') : null }));
            const net = window.getNetFlow ? window.getNetFlow(d, block, 'totalSupply', true, 'net') : raw;
            const netN = window.getNetFlow ? window.getNetFlow(d, block, 'nightMin', true, 'net') : rawN;
            let use = false, why = '';
            if (!has(net)) { why = '자료 없음'; reason.none++; }
            else if (net <= 0) {
                if (has(raw) && raw > 0 && kids.length) { why = '하위 블록 차감 후 0 이하'; reason.neg++; }
                else { why = '0 (계측 없음)'; reason.zero++; }
            } else if (!isSpecial && net >= SUP_MAX) { why = `${SUP_MAX.toLocaleString()} 이상 (튀는 값)`; reason.big++; }
            else { use = true; sSum += net; sN++; }
            let useN = false, whyN = '';
            if (!has(netN)) whyN = '자료 없음';
            else if (netN <= 0) whyN = '0 이하';
            else if (netN >= MNF_MAX) whyN = `${MNF_MAX.toLocaleString()} 이상`;
            else { useN = true; nSum += netN; nN++; }
            const fill = window.supplyFillInfo ? window.supplyFillInfo(d, block) : null;   // 빠진 날 나눠 채운 값
            if (fill && use) reason.fill++;
            // 나눠 채우기 전 순공급량 (기존)
            const netOrig = fill && window.getNetFlowOriginal ? window.getNetFlowOriginal(d, block, 'totalSupply', true, 'net') : undefined;
            rows.push({ d, raw, kids: kidVals, net, netOrig, use, why, rawN, netN, useN, whyN, fill });
        });
        if (opts.inCache || !window.runWithNetFlowCache) run(); else window.runWithNetFlowCache(run);
        return {
            block, rows, kids, isSpecial,
            used: sN, excluded: ds.length - sN, total: ds.length, reason,
            supplyAvg: sN ? sSum / sN : null, mnfAvg: nN ? nSum / nN : null, mnfUsed: nN, mnfExcluded: ds.length - nN,
            source: sN > 0 ? 'daily' : 'none'
        };
    }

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
                const a = auditMonth(block, label, { light: true, inCache: true });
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
    }

    // ───────────────────────── 내역 창 ─────────────────────────
    // range: {from, to, dates, onBack} 이면 공급량 분석의 기간 내역
    function openModal(block, label, range) {
        const blocks = range ? (range.blocks || window.SUPPLY_BLOCKS_94 || []) : ((typeof getAllYieldReportBlocks === 'function') ? getAllYieldReportBlocks() : []);
        block = block || (typeof currentYieldSelectedBlock !== 'undefined' ? currentYieldSelectedBlock : blocks[0]);
        const ms = months();
        label = label || (ms.length ? ms[ms.length - 1].label : '');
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
            r.fill ? `<span class="sa-chip fill" title="계측이 빠졌다가 몰려 들어온 값을 일수로 나눠 채움">나눠 채움 ${r.fill}일</span>` : ''
        ].join('');
        const srcTxt = range ? (a.used ? '선택 기간 일자료 (공급량 분석 표와 같은 값)' : '선택 기간에 쓸 수 있는 자료 없음')
            : a.source === 'daily' ? '클라우드 일자료로 계산' : a.source === 'verified' ? '클라우드 일자료가 없어 검증된 엑셀 계산값(verifiedYieldData) 사용' : '자료 없음';
        w.innerHTML = `<div class="svm-card sa-card" role="dialog">
            <div class="svm-head"><b><i class="fa-solid fa-magnifying-glass-chart" style="color:#D97706"></i> 공급량 보정 내역</b><button type="button" class="svm-x" title="닫기"><i class="fa-solid fa-xmark"></i></button></div>
            <div class="svm-body">
                <div class="svm-row">
                    ${range && range.onBack ? '<button type="button" class="svm-btn" id="saBack"><i class="fa-solid fa-arrow-left"></i> 목록</button>' : ''}
                    <select class="svm-input" id="saBlock">${blocks.map(b => `<option ${b === block ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>
                    ${range ? `<span class="sa-range">${esc(range.from)} ~ ${esc(range.to)}</span>` : `<select class="svm-input" id="saMonth" style="max-width:130px">${ms.map(m => `<option ${m.label === label ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select>`}
                </div>
                <div class="sa-summary">
                    ${range ? `<div><span>기간 평균 공급량</span><b>${fmt(a.supplyAvg)} m³/일</b></div>
                    <div><span>기간 평균 야간최소</span><b>${fmt(a.mnfAvg, 1)} m³/h</b></div>
                    <div><span>사용 / 전체</span><b>${a.used} / ${a.total}일</b></div>` : `<div><span>리포트 공급량</span><b>${fmt(a.shown && a.shown.supply)} m³/일</b></div>
                    <div><span>리포트 야간최소</span><b>${fmt(a.shown && a.shown.mnf, 1)} m³/h</b></div>
                    <div><span>계산 기간</span><b>${esc(a.rows.length ? a.rows[0].d.slice(5) + ' ~ ' + a.rows[a.rows.length - 1].d.slice(5) : '-')}</b></div>`}
                </div>
                <div class="sa-src ${a.source}">${esc(srcTxt)}${a.source === 'daily' ? ` · ${a.total}일 중 ${a.used}일 평균 = <b>${fmt(a.supplyAvg)}</b>` : ''}</div>
                ${range ? '<div class="svm-note">공급량 분석 표에는 계측값을 그대로 보여 주고, 아래에서 \'제외\'로 표시된 날은 유수율 리포트의 월 공급량·야간최소 평균을 낼 때 빠지는 날입니다.</div>' : ''}
                <div class="sa-chips">${chips}</div>
                ${kidsTxt ? `<div class="svm-note">하루 공급량 = ${esc(block)} 계측값 ${esc(kidsTxt)} (계통 종속 차감)</div>` : ''}
                <div class="sa-table-wrap"><table class="nm-tbl sa-table">
                    <thead><tr><th>날짜</th><th>계측 공급량</th>${a.kids.length ? '<th>하위 블록</th>' : ''}<th>순공급량<br><small>(기존/적용)</small></th><th>공급량</th><th>야간최소</th><th>야간최소</th></tr></thead>
                    <tbody>${a.rows.map(x => `<tr class="${x.use ? '' : 'sa-ex'}">
                        <td>${esc(x.d.slice(5))}</td>
                        <td>${fmt(x.raw)}</td>
                        ${a.kids.length ? `<td class="sa-kids">${x.kids.map(k => `${esc(k.name)} ${fmt(k.v)}`).join('<br>')}</td>` : ''}
                        <td>${x.fill ? `<span class="sa-old" title="나눠 채우기 전 값">기존 ${has(x.netOrig) ? fmt(x.netOrig) : '없음'}</span><br><b class="sa-fill">적용 ${fmt(x.net)}</b>` : `<b>${fmt(x.net)}</b>`}</td>
                        <td>${x.use ? (x.fill ? `<span class="sa-fill" title="${esc(x.fill.meter)}: ${esc(x.fill.from)} 다음 날 ~ ${esc(x.fill.to)} ${x.fill.n}일치 ${fmt(x.fill.total)} m³ ÷ ${x.fill.n} = ${fmt(x.fill.v)} (앞뒤 정상일 중앙값 ${fmt(x.fill.nb)})">사용 · 나눠 채움</span> <small>${x.fill.n}일 ÷</small>` : '<span class="sa-ok">사용</span>') : `<span class="sa-no">제외</span> <small>${esc(x.why)}</small>`}</td>
                        <td>${fmt(x.netN, 1)}</td>
                        <td>${x.useN ? '<span class="sa-ok">사용</span>' : `<span class="sa-no">제외</span> <small>${esc(x.whyN)}</small>`}</td></tr>`).join('')}</tbody>
                </table></div>
                <details class="blk-notes"><summary><i class="fa-solid fa-circle-info"></i> 보정 규칙</summary><ul>
                    <li>계산 기간: 전월 16일 ~ 당월 15일, 월 공급량 = 사용한 날의 <b>평균</b> (빠진 날을 다른 값으로 채우지 않음)</li>
                    <li>하루 공급량 = 블록 적산차 − 하위(차감) 블록 적산차</li>
                    <li>빼는 날: 자료 없음 · 0 이하 · ${SUP_MAX.toLocaleString()} m³ 이상 (배수지·정수장은 상한 없음)</li>
                    <li>야간최소: 엑셀을 올릴 때 시간별 순시유량 중 0 초과 ${MNF_MAX.toLocaleString()} 미만의 최솟값, 월값은 0 초과 ${MNF_MAX.toLocaleString()} 미만인 날의 평균</li>
                    <li>클라우드 일자료로 계산이 안 되는 달은 검증된 엑셀 계산값을 씀</li>
                    <li>나눠 채움: 계측이 며칠 빠졌다가 다음 날 값이 몰려 들어오면(적산 시작값 0), 실제 사용량 = 그날 적산 끝값 − 마지막 정상일 적산 끝값을 '빠진 날 + 그날' 일수로 나눠 채움. 나눈 값이 앞뒤 정상일 중앙값의 ±35% 안일 때만 (아니면 지금처럼 제외)</li>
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
            const head = ['날짜', '계측 공급량', ...(a.kids.length ? ['하위 블록'] : []), '순공급량(적용)', '나눠 채우기 전(기존)', '공급량 사용', '제외 사유', '야간최소', '야간최소 사용', '제외 사유'];
            const aoa = [[`${block} ${a.label || label} 공급량 보정 내역`], [srcTxt], head, ...a.rows.map(x => [x.d, x.raw, ...(a.kids.length ? [x.kids.map(k => `${k.name} ${has(k.v) ? Math.round(k.v) : '-'}`).join(', ')] : []), has(x.net) ? Math.round(x.net) : '', x.fill ? (has(x.netOrig) ? Math.round(x.netOrig) : '없음') : '', x.use ? (x.fill ? `사용(나눠 채움 ${x.fill.n}일)` : '사용') : '제외', x.why, has(x.netN) ? x.netN : '', x.useN ? '사용' : '제외', x.whyN]),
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
        const run = () => tbody.querySelectorAll('td.sticky-col-1[data-block]').forEach(td => {
            const b = td.dataset.block;
            const tr1 = td.parentElement, tr2 = tr1.nextElementSibling;
            const a = auditDates(b, R.dates, { inCache: true });
            if (a.excluded || a.mnfExcluded) nBlk++;
            const cells1 = tr1.querySelectorAll('td.date-col'), cells2 = tr2 ? tr2.querySelectorAll('td.date-col') : [];
            a.rows.forEach((x, i) => {
                if (!x.use && cells1[i]) { cells1[i].classList.add('sa-xday'); cells1[i].title = `${b} ${x.d}: 월 평균에서 제외 (${x.why})`; }
                else if (x.fill && cells1[i]) { cells1[i].classList.add('sa-fillday'); cells1[i].title = `${b} ${x.d}: 계측이 빠졌다가 몰려 들어온 값을 나눠 채움 · 기존 ${has(x.netOrig) ? fmt(x.netOrig) : '없음'} → 적용 ${fmt(x.net)} (${x.fill.n}일치 ${fmt(x.fill.total)} m³ ÷ ${x.fill.n})`; }
                if (!x.useN && cells2[i]) { cells2[i].classList.add('sa-xday'); cells2[i].title = `${b} ${x.d}: 야간최소 평균에서 제외 (${x.whyN})`; }
            });
        });
        if (window.runWithNetFlowCache) window.runWithNetFlowCache(run); else run();
        // 버튼 숫자는 전체 94개 블록 기준
        if (btnN) {
            let n = 0;
            const all = () => R.blocks.forEach(b => { const a = auditDates(b, R.dates, { inCache: true }); if (a.excluded || a.mnfExcluded) n++; });
            if (window.runWithNetFlowCache) window.runWithNetFlowCache(all); else all();
            btnN.textContent = n ? `${n}개 블록` : '없음';
            btnN.classList.toggle('zero', !n);
        }
        console.debug(`[SupplyAudit] 공급량 표 제외일 표시 ${Math.round(performance.now() - t0)}ms`);
    }

    window.SupplyAudit = { auditMonth, auditDates, decorateMatrix, openModal, openSupplyList, decorateSupplyTable };
})();
