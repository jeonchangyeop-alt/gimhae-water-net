/**
 * 김해관망관리 - 2.유수율분석 ▸ 5.현대화관리 (js/modernManage.js)
 *
 * 현대화 사업 블록을 연도별(1월~12월 + 1년 평균) 표로 정리
 *  - 진영현대화: 진영총괄 / 진영3-7(총괄 유량계) / 진영3·4·5·6·7 / 구역외
 *      · 진영3-7 자료가 없는 달: 진영총괄 = 진영3~7 합
 *      · 진영3-7 자료가 있는 달: 구역외 = 진영3-7 유량 − (진영3~7 유량 합)  ← 같은 날짜끼리 빼서 평균
 *                               진영총괄 = 진영3~7 합 + 구역외
 *      · 구역외 부과량: 부과자료에 '구역외' 블록이 생기면 자동으로 들어감 (지금은 없음 → 총괄은 진영3~7 부과량 합)
 *  - 구산현대화: 구산총괄(구산2~4 합, 구산1 제외) / 구산2·3·4
 *  - 월 값은 유수율 리포트와 같은 방식: 공급량·야간최소 = 검침 기간(전월 16일~당월 15일) 일평균, 부과량 = 해당 월 일평균
 *    (유수율 리포트 기간 안의 달은 getYieldBlockSeries 값을 그대로 써서 두 화면 숫자가 같게 함)
 *  - 통합유수율 = 부과량 합 ÷ 공급량 합 × 100,  1년 평균 = 값이 있는 달의 평균 (유수율은 평균 부과량 ÷ 평균 공급량)
 */
(function () {
    'use strict';

    const GROUPS = [
        { name: '진영현대화', total: '진영총괄', master: '진영3-7', outside: '구역외', blocks: ['진영3', '진영4', '진영5', '진영6', '진영7'], color: '#2563EB' },
        { name: '구산현대화', total: '구산총괄', blocks: ['구산2', '구산3', '구산4'], color: '#7C3AED' }
    ];
    const $ = (id) => document.getElementById(id);
    const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const has = (v) => v !== null && v !== undefined && !isNaN(v);
    let year = null;

    // ───────────────────────── 월 값 계산 ─────────────────────────
    function reportIdx(y, m) {
        const list = (typeof YIELD_REPORT_MONTHS !== 'undefined') ? YIELD_REPORT_MONTHS : [];
        const lab = `${String(y).slice(2)}년 ${m}월`;
        return list.findIndex(x => x.label === lab);
    }
    function periodDates(y, m) {
        // 검침 기간: 유수율 리포트(app.js)와 같은 식 = 전월 16일 ~ 당월 15일
        const out = [];
        const cur = new Date(y, m - 2, 16), end = new Date(y, m - 1, 15);
        while (cur <= end) {
            out.push(`${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`);
            cur.setDate(cur.getDate() + 1);
        }
        return out;
    }
    function dayVal(d, b, field, mode) {
        if (!window.getNetFlow || !window.GlobalWaterData) return null;
        const v = window.getNetFlow(d, b, field, true, mode || 'net');
        if (typeof v !== 'number' || v <= 0) return null;
        if (field === 'totalSupply' && v >= 20000 && !/배수지|정수장/.test(b)) return null;
        if (field === 'nightMin' && v >= 10000) return null;
        return v;
    }
    function avg(arr) { const a = arr.filter(has); return a.length ? a.reduce((s, x) => s + x, 0) / a.length : null; }
    function billedOf(b, y, m) {
        if (!window.getEffectiveCharge) return null;
        const r = window.getEffectiveCharge(`${String(y).slice(2)}년 ${m}월`, b);
        return r && typeof r.avg === 'number' && r.avg > 0 ? r.avg : null;
    }
    // 소블록 한 달 값 (유수율 리포트 기간이면 그 값 그대로)
    const memo = new Map();
    function blockMonth(b, y, m) {
        const key = `${b}|${y}|${m}`;
        if (memo.has(key)) return memo.get(key);
        let out;
        const i = reportIdx(y, m);
        if (i >= 0 && typeof getYieldBlockSeries === 'function') {
            const s = getYieldBlockSeries(b);
            out = { supply: s.supply[i], billed: s.billed[i], mnf: s.mnf[i] };
        } else {
            const ds = periodDates(y, m);
            out = { supply: avg(ds.map(d => dayVal(d, b, 'totalSupply'))), billed: billedOf(b, y, m), mnf: avg(ds.map(d => dayVal(d, b, 'nightMin'))) };
        }
        ['supply', 'billed', 'mnf'].forEach(k => { if (!has(out[k])) out[k] = null; });
        memo.set(key, out);
        return out;
    }
    // 진영3-7(총괄 유량계)과 구역외: 같은 날짜에 3-7 과 소블록 5개가 모두 있는 날만 빼서 평균
    function masterMonth(g, y, m) {
        const ds = periodDates(y, m);
        const ms = [], mn = [], os = [], on = [];
        ds.forEach(d => {
            const v = dayVal(d, g.master, 'totalSupply', 'source');
            const vn = dayVal(d, g.master, 'nightMin', 'source');
            if (v !== null) ms.push(v);
            if (vn !== null) mn.push(vn);
            if (v !== null) {
                const subs = g.blocks.map(b => dayVal(d, b, 'totalSupply'));
                if (subs.every(has)) os.push(v - subs.reduce((s, x) => s + x, 0));
            }
            if (vn !== null) {
                const subn = g.blocks.map(b => dayVal(d, b, 'nightMin'));
                if (subn.every(has)) on.push(vn - subn.reduce((s, x) => s + x, 0));
            }
        });
        const master = { supply: avg(ms), billed: null, mnf: avg(mn), days: ms.length, total: ds.length };
        const outBilled = billedOf(g.outside, y, m);
        const outside = { supply: os.length ? os.reduce((s, x) => s + x, 0) / os.length : null, billed: outBilled, mnf: on.length ? on.reduce((s, x) => s + x, 0) / on.length : null, days: os.length };
        return { master, outside };
    }

    // 한 그룹·한 해의 표 자료: rows = [{ name, kind:'total'|'master'|'block'|'outside', months:[{supply,billed,yield,mnf,note}] }]
    function groupYear(g, y) {
        const rows = [];
        const total = { name: g.total, kind: 'total', months: [] };
        const master = g.master ? { name: g.master, kind: 'master', months: [] } : null;
        const outside = g.master ? { name: g.outside, kind: 'outside', months: [] } : null;
        const blocks = g.blocks.map(b => ({ name: b, kind: 'block', months: [] }));
        for (let m = 1; m <= 12; m++) {
            const subs = g.blocks.map(b => blockMonth(b, y, m));
            subs.forEach((s, i) => blocks[i].months.push({ ...s, yield: s.supply && s.billed ? s.billed / s.supply * 100 : null }));
            const sum = (k) => { const a = subs.map(s => s[k]).filter(has); return a.length ? a.reduce((s, x) => s + x, 0) : null; };
            const missing = subs.some(s => !has(s.supply)) && subs.some(s => has(s.supply));
            let tS = sum('supply'), tB = sum('billed'), tN = sum('mnf'), note = missing ? '일부 소블록 자료 없음' : '';
            if (g.master) {
                const mm = masterMonth(g, y, m);
                master.months.push({ ...mm.master, yield: null, note: mm.master.days ? `${mm.master.days}/${mm.master.total}일 자료` : '' });
                outside.months.push({ ...mm.outside, yield: mm.outside.supply > 0 && mm.outside.billed ? mm.outside.billed / mm.outside.supply * 100 : null, note: mm.outside.days ? `${mm.outside.days}일 비교` : '' });
                if (has(mm.outside.supply)) {
                    // 3-7 자료가 있는 달: 진영3~7 + 구역외
                    tS = (tS || 0) + mm.outside.supply;
                    if (has(mm.outside.billed)) tB = (tB || 0) + mm.outside.billed;
                    if (has(mm.outside.mnf)) tN = (tN || 0) + mm.outside.mnf;
                    note = (note ? note + ' · ' : '') + '진영3~7 + 구역외';
                }
            }
            total.months.push({ supply: tS, billed: tB, mnf: tN, yield: tS > 0 && tB ? tB / tS * 100 : null, note });
        }
        rows.push(total);
        if (master) rows.push(master);
        blocks.forEach(r => rows.push(r));
        if (outside) rows.push(outside);
        // 1년 평균
        rows.forEach(r => {
            const ms = r.months;
            const a = (k) => avg(ms.map(x => x[k]));
            const paired = ms.filter(x => has(x.supply) && has(x.billed) && x.supply > 0);
            const pS = avg(paired.map(x => x.supply)), pB = avg(paired.map(x => x.billed));
            r.avg = { supply: a('supply'), billed: a('billed'), mnf: a('mnf'), yield: pS && pB ? pB / pS * 100 : null };
        });
        return rows;
    }

    // ───────────────────────── 화면 ─────────────────────────
    function fmt(v, k) {
        if (!has(v)) return '<span class="val-dash">-</span>';
        if (k === 'yield') return v.toFixed(1) + '%';
        if (k === 'mnf') return v.toFixed(1);
        return Math.round(v).toLocaleString();
    }
    function rowsHtml(r) {
        const isTotal = r.kind === 'total';
        const lab = { supply: '공급량 (적산차)', billed: '부과량 (일평균)', yield: isTotal ? '통합유수율 (%)' : '유수율 (%)', mnf: '야간최소 (평균)' };
        const cls = { supply: 'val-supply', billed: 'val-billed', yield: 'val-yield', mnf: 'val-mnf' };
        const keys = ['supply', 'billed', 'yield', 'mnf'];
        const sub = r.kind === 'master' ? '<small>총괄 유량계</small>' : r.kind === 'outside' ? '<small>3-7 − 소블록 합</small>' : '';
        return keys.map((k, j) => `<tr class="mm-${r.kind}-row ${j === 3 ? 'block-row-last' : ''}">
            ${j === 0 ? `<td rowspan="4" class="col-block mm-${r.kind}-block">${esc(r.name)}${sub ? '<br>' + sub : ''}</td>` : ''}
            <td class="col-type">${lab[k]}</td>
            ${r.months.map(x => `<td class="${cls[k]} ${x.supply < 0 && k === 'supply' ? 'mm-neg' : ''}" ${x.note && j === 0 ? `title="${esc(x.note)}"` : ''}>${fmt(x[k], k)}${j === 0 && x.note && r.kind === 'total' && /없음/.test(x.note) ? '<sup class="mm-partial">*</sup>' : ''}</td>`).join('')}
            <td class="${cls[k]} mm-avg">${fmt(r.avg[k], k)}</td></tr>`).join('');
    }
    function yearsAvailable() {
        const ys = new Set();
        const G = window.GlobalWaterData;
        if (G && G.supplyData) Object.keys(G.supplyData).forEach(d => ys.add(+d.slice(0, 4)));
        if (G && G.chargeData) Object.keys(G.chargeData).forEach(k => { const mt = k.match(/^(\d+)년/); if (mt) ys.add(2000 + +mt[1]); });
        if (typeof YIELD_REPORT_MONTHS !== 'undefined') YIELD_REPORT_MONTHS.forEach(x => { const mt = x.label.match(/^(\d+)년/); if (mt) ys.add(2000 + +mt[1]); });
        // 공급·부과 자료가 있는 연도
        const arr = [...ys].filter(y => y > 2000).sort((a, b) => b - a);
        return arr.length ? arr : [new Date().getFullYear()];
    }
    function render() {
        memo.clear();
        const ys = yearsAvailable();
        if (!year || !ys.includes(year)) year = ys[0];
        const sel = $('mmYear');
        if (sel) sel.innerHTML = ys.map(y => `<option value="${y}" ${y === year ? 'selected' : ''}>${y}년</option>`).join('');
        const box = $('mmTables');
        if (!box) return;
        const t0 = performance.now();
        box.innerHTML = GROUPS.map(g => {
            const rows = groupYear(g, year);
            return `<div class="mm-group">
                <h4 class="mm-group-title" style="--c:${g.color}"><i class="fa-solid fa-city"></i> ${esc(g.name)} <small>${year}년 · ${g.master ? `${esc(g.total)} = 진영3-7 자료가 있는 달은 진영3~7 + 구역외, 없는 달은 진영3~7 합` : `${esc(g.total)} = ${g.blocks.map(esc).join(' + ')}`}</small></h4>
                <div class="yield-table-viewport mm-viewport">
                    <table class="yield-matrix-table mm-table">
                        <thead><tr><th class="th-block">블록명</th><th class="th-type">데이터 구분</th>${Array.from({ length: 12 }, (_, i) => `<th>${i + 1}월</th>`).join('')}<th class="mm-avg">1년 평균</th></tr></thead>
                        <tbody>${rows.map(rowsHtml).join('')}</tbody>
                    </table>
                </div></div>`;
        }).join('');
        console.debug(`[ModernManage] ${year}년 계산 ${Math.round(performance.now() - t0)}ms`);
    }

    function exportXlsx() {
        if (typeof XLSX === 'undefined') { alert('엑셀 도구를 불러오지 못했습니다.'); return; }
        const wb = XLSX.utils.book_new();
        GROUPS.forEach(g => {
            const rows = groupYear(g, year);
            const aoa = [[`${g.name} ${year}년`], ['블록명', '데이터 구분', ...Array.from({ length: 12 }, (_, i) => `${i + 1}월`), '1년 평균']];
            const num = (v, k) => (has(v) ? (k === 'yield' || k === 'mnf' ? Math.round(v * 10) / 10 : Math.round(v)) : '');
            rows.forEach(r => {
                [['공급량 (적산차)', 'supply'], ['부과량 (일평균)', 'billed'], [r.kind === 'total' ? '통합유수율 (%)' : '유수율 (%)', 'yield'], ['야간최소 (평균)', 'mnf']].forEach(([lab, k], j) => {
                    aoa.push([j === 0 ? r.name : '', lab, ...r.months.map(x => num(x[k], k)), num(r.avg[k], k)]);
                });
            });
            const ws = XLSX.utils.aoa_to_sheet(aoa);
            ws['!cols'] = [{ wch: 12 }, { wch: 16 }, ...Array.from({ length: 13 }, () => ({ wch: 10 }))];
            XLSX.utils.book_append_sheet(wb, ws, g.name);
        });
        XLSX.writeFile(wb, `현대화관리_${year}년.xlsx`);
    }

    function init() {
        const sel = $('mmYear');
        if (sel) sel.addEventListener('change', () => { year = parseInt(sel.value, 10); render(); });
        const x = $('mmExport');
        if (x) x.addEventListener('click', exportXlsx);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.ModernManage = { render, GROUPS, groupYear, setYear: (y) => { year = y; render(); } };
})();
