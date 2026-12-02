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
        const isSpecial = /배수지|정수장/.test(block);
        const ds = periodOf(label);
        const kids = children(block);
        const rows = [];
        const reason = { none: 0, zero: 0, neg: 0, big: 0 };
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
            rows.push({ d, raw, kids: kidVals, net, use, why, rawN, netN, useN, whyN });
        });
        if (opts.inCache || !window.runWithNetFlowCache) run(); else window.runWithNetFlowCache(run);
        // 출처: 일자료로 계산됐으면 daily, 아니면 검증된 엑셀 계산값(verifiedYieldData)이 있으면 verified
        const i = months().findIndex(m => m.label === label);
        let shown = null, source = 'none';
        if (sN > 0) source = 'daily';
        else {
            const V = window.VERIFIED_YIELD_DATA || {};
            const vs = V[block] || (typeof normalizeTopologySubBlockName === 'function' ? V[normalizeTopologySubBlockName(block)] : null);
            if (vs && i >= 0 && has(vs.supply && vs.supply[i])) source = 'verified';
        }
        // 리포트에 실제로 나온 값 (창에서만: 시리즈 계산이 무거움)
        if (!opts.light && i >= 0 && typeof getYieldBlockSeries === 'function') {
            const s = getYieldBlockSeries(block);
            shown = { supply: s.supply[i], mnf: s.mnf[i] };
        }
        return {
            block, label, rows, kids, isSpecial,
            used: sN, excluded: ds.length - sN, total: ds.length, reason,
            supplyAvg: sN ? sSum / sN : null, mnfAvg: nN ? nSum / nN : null, mnfUsed: nN,
            shown, source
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
    function openModal(block, label) {
        const blocks = (typeof getAllYieldReportBlocks === 'function') ? getAllYieldReportBlocks() : [];
        block = block || (typeof currentYieldSelectedBlock !== 'undefined' ? currentYieldSelectedBlock : blocks[0]);
        const ms = months();
        label = label || (ms.length ? ms[ms.length - 1].label : '');
        const a = auditMonth(block, label);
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
            r.big ? `<span class="sa-chip warn">튀는 값 ${r.big}일</span>` : ''
        ].join('');
        const srcTxt = a.source === 'daily' ? '클라우드 일자료로 계산' : a.source === 'verified' ? '클라우드 일자료가 없어 검증된 엑셀 계산값(verifiedYieldData) 사용' : '자료 없음';
        w.innerHTML = `<div class="svm-card sa-card" role="dialog">
            <div class="svm-head"><b><i class="fa-solid fa-magnifying-glass-chart" style="color:#D97706"></i> 공급량 보정 내역</b><button type="button" class="svm-x" title="닫기"><i class="fa-solid fa-xmark"></i></button></div>
            <div class="svm-body">
                <div class="svm-row">
                    <select class="svm-input" id="saBlock">${blocks.map(b => `<option ${b === block ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>
                    <select class="svm-input" id="saMonth" style="max-width:130px">${ms.map(m => `<option ${m.label === label ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select>
                </div>
                <div class="sa-summary">
                    <div><span>리포트 공급량</span><b>${fmt(a.shown && a.shown.supply)} m³/일</b></div>
                    <div><span>리포트 야간최소</span><b>${fmt(a.shown && a.shown.mnf, 1)} m³/h</b></div>
                    <div><span>계산 기간</span><b>${esc(a.rows.length ? a.rows[0].d.slice(5) + ' ~ ' + a.rows[a.rows.length - 1].d.slice(5) : '-')}</b></div>
                </div>
                <div class="sa-src ${a.source}">${esc(srcTxt)}${a.source === 'daily' ? ` · ${a.total}일 중 ${a.used}일 평균 = <b>${fmt(a.supplyAvg)}</b>` : ''}</div>
                <div class="sa-chips">${chips}</div>
                ${kidsTxt ? `<div class="svm-note">하루 공급량 = ${esc(block)} 계측값 ${esc(kidsTxt)} (계통 종속 차감)</div>` : ''}
                <div class="sa-table-wrap"><table class="nm-tbl sa-table">
                    <thead><tr><th>날짜</th><th>계측 공급량</th>${a.kids.length ? '<th>하위 블록</th>' : ''}<th>순공급량</th><th>공급량</th><th>야간최소</th><th>야간최소</th></tr></thead>
                    <tbody>${a.rows.map(x => `<tr class="${x.use ? '' : 'sa-ex'}">
                        <td>${esc(x.d.slice(5))}</td>
                        <td>${fmt(x.raw)}</td>
                        ${a.kids.length ? `<td class="sa-kids">${x.kids.map(k => `${esc(k.name)} ${fmt(k.v)}`).join('<br>')}</td>` : ''}
                        <td><b>${fmt(x.net)}</b></td>
                        <td>${x.use ? '<span class="sa-ok">사용</span>' : `<span class="sa-no">제외</span> <small>${esc(x.why)}</small>`}</td>
                        <td>${fmt(x.netN, 1)}</td>
                        <td>${x.useN ? '<span class="sa-ok">사용</span>' : `<span class="sa-no">제외</span> <small>${esc(x.whyN)}</small>`}</td></tr>`).join('')}</tbody>
                </table></div>
                <details class="blk-notes"><summary><i class="fa-solid fa-circle-info"></i> 보정 규칙</summary><ul>
                    <li>계산 기간: 전월 16일 ~ 당월 15일, 월 공급량 = 사용한 날의 <b>평균</b> (빠진 날을 다른 값으로 채우지 않음)</li>
                    <li>하루 공급량 = 블록 적산차 − 하위(차감) 블록 적산차</li>
                    <li>빼는 날: 자료 없음 · 0 이하 · ${SUP_MAX.toLocaleString()} m³ 이상 (배수지·정수장은 상한 없음)</li>
                    <li>야간최소: 엑셀을 올릴 때 시간별 순시유량 중 0 초과 ${MNF_MAX.toLocaleString()} 미만의 최솟값, 월값은 0 초과 ${MNF_MAX.toLocaleString()} 미만인 날의 평균</li>
                    <li>클라우드 일자료로 계산이 안 되는 달은 검증된 엑셀 계산값을 씀</li>
                </ul></details>
            </div>
            <div class="svm-foot"><button type="button" class="svm-btn" id="saXlsx"><i class="fa-solid fa-file-excel"></i> 엑셀</button><button type="button" class="svm-btn primary" data-x>닫기</button></div></div>`;
        document.body.appendChild(w);
        const close = () => w.remove();
        w.querySelector('.svm-x').onclick = close;
        w.querySelector('[data-x]').onclick = close;
        w.addEventListener('click', (e) => { if (e.target === w) close(); });
        $('saBlock').onchange = (e) => openModal(e.target.value, $('saMonth').value);
        $('saMonth').onchange = (e) => openModal($('saBlock').value, e.target.value);
        $('saXlsx').onclick = () => {
            if (typeof XLSX === 'undefined') return;
            const head = ['날짜', '계측 공급량', ...(a.kids.length ? ['하위 블록'] : []), '순공급량', '공급량 사용', '제외 사유', '야간최소', '야간최소 사용', '제외 사유'];
            const aoa = [[`${block} ${label} 공급량 보정 내역`], [srcTxt], head, ...a.rows.map(x => [x.d, x.raw, ...(a.kids.length ? [x.kids.map(k => `${k.name} ${has(k.v) ? Math.round(k.v) : '-'}`).join(', ')] : []), has(x.net) ? Math.round(x.net) : '', x.use ? '사용' : '제외', x.why, has(x.netN) ? x.netN : '', x.useN ? '사용' : '제외', x.whyN]),
                [], ['사용 일수', a.used, '평균', a.supplyAvg ? Math.round(a.supplyAvg) : '']];
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '보정내역');
            XLSX.writeFile(wb, `공급량보정_${block}_${label.replace(/\s/g, '')}.xlsx`);
        };
    }

    window.SupplyAudit = { auditMonth, decorateMatrix, openModal };
})();
