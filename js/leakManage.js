/**
 * 김해관망관리 - 2.유수율분석 ▸ 6.누수관리 (js/leakManage.js)
 *
 * Water Manager(1. 유량 및 유수율 관리) '7.누수관리'를 그대로 옮김 (2026-12-17 사용자 요청)
 *  - 자료: 관리자 기초자료 '누수수리' 엑셀 = GlobalWaterData.leakRecords (Water Manager 와 같은 클라우드 자료)
 *      · 5.관망관리 ▸ 누수관리(지도에 찍는 기록)와는 다른 자료
 *  - 절감량 = 수리일 야간최소 − 익일 야간최소 (getNetFlow nightMin, 0 초과 1만 미만만 씀)
 *      · 같은 블록·같은 수리일은 한 번만 계산(통합)
 *      · 줄지 않았거나 늘었으면, 또는 차이가 500 m³/h 이상(계측 이상)이면 건당 DEF_SAVE(0.2) m³/h (원본은 0.5, 2026-12-17 사용자 요청으로 바꿈)
 *      · 두 날 중 하루라도 야간최소가 없으면 '미측정'(합계에 안 들어감)
 */
(function () {
    'use strict';

    const $ = (id) => document.getElementById(id);
    const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const EXCELJS_URL = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
    const DEF_SAVE = 0.2;   // 야간최소가 줄지 않았을 때 건당 기본 절감량 (m³/h)
    const state = { status: 'all', block: 'all', q: '' };
    const recordsOf = () => (window.GlobalWaterData && window.GlobalWaterData.leakRecords) || [];
    const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    // ───────────────────────── 절감량 ─────────────────────────
    function nextDay(s) {
        const p = String(s || '').split('-');
        return p.length === 3 ? ymd(new Date(+p[0], +p[1] - 1, +p[2] + 1)) : '';
    }
    const evKey = (r) => `${r.block}_${r.cleanRepairDate}`;
    // '한림5'는 나중에 생긴 소블록이라 원본처럼 그 계측값을 그대로 씀 (getNetFlow 는 유수율 표 이름 맞춤 때문에 '한림직결5'로 바꿔 읽음)
    const nightMin = (d, b) => (b === '한림5' ? ((window.GlobalWaterData.supplyData[d] || {})[b] || {}).nightMin : window.getNetFlow(d, b, 'nightMin', true));
    const validNmf = (v) => (typeof v === 'number' && v > 0 && v < 10000 ? v : null);
    function savingsSummary(records) {
        const eventMap = {};
        records.forEach(r => {
            if (!r.isRepaired || !r.cleanRepairDate || !r.block) return;
            const k = evKey(r);
            (eventMap[k] || (eventMap[k] = { block: r.block, date: r.cleanRepairDate, count: 0, savings: null, nmf0: null, nmf1: null })).count++;
        });
        let total = 0, calculated = 0;
        Object.values(eventMap).forEach(ev => {
            ev.nmf0 = validNmf(nightMin(ev.date, ev.block));
            ev.nmf1 = validNmf(nightMin(nextDay(ev.date), ev.block));
            if (ev.nmf0 === null || ev.nmf1 === null) return;
            const diff = Number((ev.nmf0 - ev.nmf1).toFixed(2));
            ev.isEstimated = !(diff > 0 && diff < 500);
            ev.savings = ev.isEstimated ? Number((ev.count * DEF_SAVE).toFixed(2)) : diff;
            total += ev.savings;
            calculated++;
        });
        return { eventMap, total: Number(total.toFixed(2)), calculated };
    }

    // ───────────────────────── 화면 ─────────────────────────
    function fillBlocks(records) {
        const sel = $('lkmBlock'), n = {};
        records.forEach(r => { if (r.block) n[r.block] = (n[r.block] || 0) + 1; });
        const blocks = Object.keys(n).sort();
        if (!n[state.block]) state.block = 'all';
        sel.innerHTML = `<option value="all">전체 블록 (${blocks.length}개)</option>` + blocks.map(b => `<option value="${esc(b)}">${esc(b)} (${n[b]}건)</option>`).join('');
        sel.value = state.block;
    }
    function filtered(records) {
        const q = state.q.trim().toLowerCase();
        return records.filter(r => {
            if (state.status === 'repaired' && !r.isRepaired) return false;
            if (state.status === 'unrepaired' && !r.isUnrepaired) return false;
            if (state.status === 'false' && !r.isFalsePositive) return false;
            if (state.block !== 'all' && r.block !== state.block) return false;
            return !q || `${r.id} ${r.block} ${r.location} ${r.investigator} ${r.pipeType} ${r.pipeTypeEst} ${r.repairContent} ${r.contractor} ${r.note1} ${r.note2}`.toLowerCase().includes(q);
        });
    }
    function statusHtml(r) {
        if (r.isFalsePositive) return '<span class="lkm-badge false">❌ 오탐</span>';
        if (r.isUnrepaired) return '<span class="lkm-badge unrepaired">⚠️ 미수리</span>';
        if (r.isRepaired) return '<span class="lkm-badge repaired">✅ 수리완료</span>';
        return `<span class="lkm-badge">${esc(r.status || '-')}</span>`;
    }
    function savingsHtml(ev) {
        if (!ev) return '<span class="lkm-dim">-</span>';
        if (ev.savings === null) return '<span class="lkm-dim" title="수리일 또는 익일 공급량 데이터 없음">미측정</span>';
        const v = ev.savings.toFixed(2);
        return `<b class="lkm-save">+${v}</b>` +
            (ev.count > 1 ? `<span class="lkm-badge combined" title="같은 날 ${esc(ev.block)} ${ev.count}건 수리 통합">${ev.count}건통합</span>` : '') +
            (ev.isEstimated ? `<span class="lkm-badge est" title="야간최소유량 미감소 또는 증가로 기본 절감량 적용 (${ev.count}건 × ${DEF_SAVE}t = +${v}m³/h)">기본${DEF_SAVE}t</span>` : '');
    }
    const nmf = (v) => (typeof v === 'number' ? v.toFixed(1) : '-');
    function rowHtml(r, eventMap) {
        const ev = r.isRepaired && r.cleanRepairDate ? eventMap[evKey(r)] : null;
        const pipe = r.pipeType ? `${r.pipeType} (${r.pipeDia || '-'}mm)` : r.pipeTypeEst ? `[추정]${r.pipeTypeEst}(${r.pipeDiaEst || '-'}mm)` : '-';
        const cause = r.leakPart || r.leakCause ? `${r.leakPart || '-'}/${r.leakCause || '-'}` : '-';
        return `<tr data-block="${esc(r.block)}" title="누르면 공급량 분석에서 이 블록의 유량 차트를 봅니다.">
            <td class="c lkm-dim">${esc(r.id)}</td><td class="col-block">${esc(r.block)}</td><td class="c">${statusHtml(r)}</td>
            <td class="c ${r.cleanRepairDate ? '' : 'lkm-dim'}">${esc(r.repairDate || '-')}</td>
            <td class="lkm-sv">${savingsHtml(ev)}</td><td class="lkm-dim">${nmf(ev && ev.nmf0)}</td><td class="lkm-dim">${nmf(ev && ev.nmf1)}</td>
            <td class="c lkm-dim">${esc(r.surveyDate || '-')}</td><td class="l w">${esc(r.location || '-')}</td><td class="c">${esc(r.investigator || '-')}</td>
            <td class="c">${esc(pipe)}</td><td class="c">${esc(cause)}</td><td class="l w">${esc(r.repairContent || '-')}</td><td class="c">${esc(r.contractor || '-')}</td>
            <td class="l w lkm-dim">${esc(r.note1 || r.note2 || '-')}</td></tr>`;
    }
    function render() {
        const body = $('lkmBody');
        if (!body) return;
        const records = recordsOf(), n = records.length, has = n > 0;
        fillBlocks(records);
        $('lkmTable').hidden = !has;
        $('lkmEmpty').hidden = has;

        const cnt = (k) => records.filter(r => r[k]).length;
        const repaired = cnt('isRepaired'), sum = savingsSummary(records);
        $('lkmTotal').textContent = `${n}건`;
        $('lkmRepaired').textContent = `${repaired}건`;
        $('lkmRate').textContent = `수리 완료율 ${has ? (repaired / n * 100).toFixed(1) : 0}%`;
        $('lkmUnrepaired').textContent = `${cnt('isUnrepaired')}건`;
        $('lkmFalse').textContent = `${cnt('isFalsePositive')}건`;
        $('lkmSave').textContent = `${sum.total > 0 ? '+' : ''}${sum.total.toFixed(2)}`;
        $('lkmDaily').textContent = `일일 환산: 약 ${Math.round(sum.total * 24).toLocaleString()} m³/일 (${sum.calculated}개 수리일 기준)`;

        document.querySelectorAll('#sectionDashLeak [data-lkm]').forEach(b => b.classList.toggle('active', b.dataset.lkm === state.status));
        const list = filtered(records);
        $('lkmCount').textContent = `${list.length}건 / 전체 ${n}건`;
        body.innerHTML = list.length ? list.map(r => rowHtml(r, sum.eventMap)).join('') : '<tr><td colspan="15" class="lkm-none">검색 조건에 일치하는 누수 내역이 없습니다.</td></tr>';
    }

    // ───────────────────────── 엑셀 (원본과 같은 양식) ─────────────────────────
    function loadExcelJS() {
        if (window.ExcelJS) return Promise.resolve();
        return new Promise((ok, no) => {
            const s = document.createElement('script');
            s.src = EXCELJS_URL; s.onload = ok;
            s.onerror = () => { s.remove(); no(new Error('엑셀 도구를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.')); };
            document.head.appendChild(s);
        });
    }
    async function buildBook() {
        const records = recordsOf(), { eventMap } = savingsSummary(records);
        const wb = new window.ExcelJS.Workbook(), ws = wb.addWorksheet('누수관리및절감량');
        ws.columns = [['탐사번호', 10], ['구역(블록)', 15], ['상태', 12], ['수리일자', 14], ['절감량(m³/h)', 16], ['수리일야간(m³/h)', 16], ['익일야간(m³/h)', 16],
            ['탐사일시', 14], ['누수위치', 25], ['탐사자', 12], ['누수관종', 14], ['관경(mm)', 12], ['누수부위', 14], ['누수원인', 14], ['수리내용', 25], ['수리업체', 14], ['비고', 25]]
            .map(([header, width]) => ({ header, width }));
        const line = { style: 'thin' }, border = { top: line, left: line, bottom: line, right: line }, center = [1, 3, 4, 8, 10, 12, 16];
        const head = ws.getRow(1);
        head.height = 28;
        head.eachCell(c => {
            c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
            c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF007AFF' } };
            c.alignment = { horizontal: 'center', vertical: 'middle' };
            c.border = border;
        });
        const v = (x) => (x === null || x === undefined ? '' : x);
        records.forEach(r => {
            const ev = (r.isRepaired && r.cleanRepairDate && eventMap[evKey(r)]) || {};
            ws.addRow([r.id, r.block, r.isFalsePositive ? '오탐' : r.isUnrepaired ? '미수리' : r.isRepaired ? '수리완료' : r.status, r.repairDate || '',
                v(ev.savings), v(ev.nmf0), v(ev.nmf1), r.surveyDate || '', r.location || '', r.investigator || '', r.pipeType || r.pipeTypeEst || '', r.pipeDia || r.pipeDiaEst || '',
                r.leakPart || '', r.leakCause || '', r.repairContent || '', r.contractor || '', r.note1 || r.note2 || '']).eachCell((c, i) => {
                c.border = border;
                c.alignment = { horizontal: i >= 5 && i <= 7 ? 'right' : center.includes(i) ? 'center' : 'left' };
                if (i >= 5 && i <= 7 && typeof c.value === 'number') {
                    c.numFmt = '#,##0.00';
                    if (i === 5 && c.value > 0) c.font = { bold: true, color: { argb: 'FF007AFF' } };
                }
            });
        });
        return wb.xlsx.writeBuffer();
    }
    async function exportXlsx() {
        if (!recordsOf().length) { alert('내보낼 누수관리 데이터가 없습니다.'); return; }
        const btn = $('lkmExport');
        btn.disabled = true;
        try {
            await loadExcelJS();
            const url = URL.createObjectURL(new Blob([await buildBook()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
            const a = document.createElement('a');
            a.href = url; a.download = `누수관리및절감량현황_${ymd(new Date())}.xlsx`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 5000);
        } catch (e) {
            console.error(e);
            alert('누수관리 엑셀 내보내기 중 오류가 발생했습니다: ' + e.message);
        } finally { btn.disabled = false; }
    }

    // 누수 자료의 블록 이름 → 공급량 분석 표의 이름 (한림직결3 → 한림3, 진례직결 → 진례(직결))
    const supplyName = (b) => [b, b.replace(/^한림직결([1-5])$/, '한림$1'), b.replace(/^진례직결$/, '진례(직결)'), b.replace(/^명동산단$/, '명동산단(중블록)')].find(x => (window.SUPPLY_BLOCKS_94 || []).includes(x)) || b;

    // ───────────────────────── 이벤트 ─────────────────────────
    function init() {
        const sec = $('sectionDashLeak');
        if (!sec) return;
        sec.addEventListener('click', (e) => {
            const b = e.target.closest('[data-lkm]');
            if (b) { state.status = b.dataset.lkm; render(); return; }
            const tr = e.target.closest('#lkmBody tr[data-block]');
            if (!tr || !tr.dataset.block || String(window.getSelection())) return;   // 글자를 끌어 복사하는 중이면 넘어가지 않음
            jumpToSupplyBlock(supplyName(tr.dataset.block));
            setTimeout(() => {   // 화면이 좁아 차트가 표 아래에 있으면 차트까지 내려감
                const t = $('chartBlockTitleText'), r = t && t.getBoundingClientRect();
                if (r && (r.top < 60 || r.top > innerHeight * 0.6)) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 700);
        });
        $('lkmBlock').addEventListener('change', (e) => { state.block = e.target.value; render(); });
        let timer = null;
        $('lkmSearch').addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => { state.q = e.target.value; render(); }, 250); });
        $('lkmExport').addEventListener('click', exportXlsx);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.LeakManage = { render, savingsSummary: () => savingsSummary(recordsOf()), _buildBook: async () => { await loadExcelJS(); return buildBook(); } };
})();
