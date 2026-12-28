/**
 * 블록별 표 엑셀 내보내기 (2026-12-19 사용자 요청)
 *  - 1.공급량 분석 [엑셀 저장] · 3.유수율 리포트 [엑셀 내보내기]가 함께 씀
 *  - 블록명은 항목 줄 수만큼 병합, 표 테두리, 연한 회색 굵은 머리글, 틀 고정, 인쇄 설정(가로 · 한 폭 · 머리글 반복)
 *  - 서식(테두리·색)을 넣을 수 있는 ExcelJS 4.4.0 을 누를 때만 불러옴 (누수관리와 같은 도구)
 */
(function () {
    const URL_XL = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
    const FONT = '맑은 고딕', DATE_FMT = 'yyyy-mm-dd';
    const solid = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
    const thin = { style: 'thin', color: { argb: 'FFBFBFBF' } }, mid = { style: 'medium', color: { argb: 'FF7F7F7F' } };

    let loading = null;
    function load() {
        if (window.ExcelJS) return Promise.resolve();
        return loading || (loading = new Promise((ok, no) => {
            const s = document.createElement('script');
            s.src = URL_XL; s.onload = ok;
            s.onerror = () => { s.remove(); loading = null; no(new Error('엑셀 도구를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.')); };
            document.head.appendChild(s);
        }));
    }
    // '2026-11-14' → 엑셀 날짜 (ExcelJS 는 UTC 로 적으므로 UTC 로 만들어야 하루가 밀리지 않음)
    const toDate = (ymd) => { const [y, m, d] = String(ymd).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };

    /**
     * o = { sheet, title, info, cols:[글자|Date], items:[{name, fmt, color?, bold?}], blocks:[{name, sub?, rows:[[값…]…]}] }
     *  값이 없으면 null → '-', 글자는 그대로('달성')
     *  더 줄 수 있는 것(현대화관리, 2026-12-24): 블록마다 다른 항목 blocks[].items · 마지막 칸(평균) 바탕·너비 last:{fill, width, n: 칸 수}(이때는 한 폭에 맞춰 인쇄) · 다른 시트에 이어 넣기 build(o, wb)
     */
    function build(o, into) {
        const wb = into || new window.ExcelJS.Workbook();
        const nCol = o.cols.length + 2, HEAD = 4;
        const isDate = o.cols[0] instanceof Date, wName = 18, wVal = isDate ? 13 : 12;
        // 인쇄 배율: A3 가로 한 쪽에 35칸까지 한 폭으로, 더 많으면 31칸씩. ('한 폭에 맞춤'을 켜면 엑셀이 쪽 나눔을 무시하므로 배율을 직접 정함)
        const pt = (w) => (w * 7 + 5) * 0.75, perPage = o.cols.length <= 35 ? o.cols.length : 31;
        const scale = Math.max(10, Math.min(100, Math.floor(1147 * 0.9 / (pt(wName) * 2 + pt(wVal) * perPage) * 100)));
        const pageH = 777 * 0.97 / (scale / 100), H_ROW = 17;
        const ws = wb.addWorksheet(o.sheet, {
            views: [{ state: 'frozen', xSplit: 2, ySplit: HEAD, showGridLines: false }],
            pageSetup: { paperSize: 8, orientation: 'landscape', ...(o.last ? { fitToPage: true, fitToWidth: 1, fitToHeight: 0 } : { scale }), horizontalCentered: true,
                margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.5, header: 0.2, footer: 0.25 }, printTitlesRow: `${HEAD}:${HEAD}`, printTitlesColumn: 'A:B' },
            headerFooter: { oddFooter: '&C&P / &N' }
        });
        ws.getColumn(1).width = wName;
        ws.getColumn(2).width = wName;
        for (let c = 3; c <= nCol; c++) ws.getColumn(c).width = wVal;
        if (o.last) for (let i = 0; i < (o.last.n || 1); i++) ws.getColumn(nCol - i).width = o.last.width;

        const t = ws.getCell(1, 1);
        t.value = o.title; t.font = { name: FONT, size: 16, bold: true }; t.alignment = { vertical: 'middle' };
        ws.getRow(1).height = 28;
        const i = ws.getCell(2, 1);
        i.value = o.info; i.font = { name: FONT, size: 10, color: { argb: 'FF595959' } }; i.alignment = { vertical: 'middle' };
        ws.getRow(2).height = 18;
        ws.getRow(3).height = 6;

        // 머리글: 본문(10)보다 큰 굵은 글씨, 연한 회색
        const head = ws.getRow(HEAD);
        head.height = 26;
        ['블록명', '구분', ...o.cols].forEach((v, k) => {
            const c = head.getCell(k + 1);
            c.value = v;
            c.style = { font: { name: FONT, size: 12, bold: true }, fill: solid('FFD9D9D9'), alignment: { horizontal: 'center', vertical: 'middle' },
                numFmt: v instanceof Date ? DATE_FMT : 'General',
                border: { top: mid, bottom: mid, left: k === 0 ? mid : thin, right: k + 1 === nCol ? mid : thin } };
        });

        // 같은 모양의 칸은 서식 하나를 함께 씀 (칸이 많아도 빠름)
        const cache = {};
        const border = (r, c, n) => ({ top: thin, bottom: r === n - 1 || c === 1 ? mid : thin, left: c === 1 ? mid : thin, right: c === nCol ? mid : thin });
        const styleOf = (r, c, sub, items) => {
            const key = `${items === o.items ? '' : items.map(x => x.name).join()}|${r}|${c === 1 ? 'n' : c === 2 ? 'i' : c === nCol ? 'e' : 'v'}|${sub ? 1 : 0}`;
            if (cache[key]) return cache[key];
            const it = items[r], color = it.color ? { argb: it.color } : { argb: 'FF262626' };
            let s;
            if (c === 1) s = { font: { name: FONT, size: 11, bold: true, color: { argb: sub ? 'FF595959' : 'FF000000' } }, fill: solid('FFF7F7F7'), alignment: { horizontal: 'center', vertical: 'middle', wrapText: true } };
            else if (c === 2) s = { font: { name: FONT, size: 10, bold: !!it.bold, color }, alignment: { horizontal: 'center', vertical: 'middle' } };
            else s = { font: { name: FONT, size: 10, bold: !!it.bold, color }, alignment: { horizontal: 'right', vertical: 'middle', indent: 1 }, numFmt: it.fmt };
            if (o.last && c > nCol - (o.last.n || 1)) s.fill = solid(o.last.fill);
            s.border = border(r, c, items.length);
            return (cache[key] = s);
        };
        let row = HEAD + 1, used = 28 + 18 + 6 + 26;
        o.blocks.forEach(b => {
            const items = b.items || o.items, nItem = items.length;
            // 한 블록이 두 쪽으로 잘리지 않게 블록 사이에서 쪽을 나눔
            if (used + nItem * H_ROW > pageH) { ws.getRow(row - 1).addPageBreak(); used = 26; }
            used += nItem * H_ROW;
            for (let r = 0; r < nItem; r++) {
                const R = ws.getRow(row + r);
                R.height = H_ROW;
                for (let c = 1; c <= nCol; c++) {
                    const cell = R.getCell(c);
                    cell.style = styleOf(r, c, b.sub, items);
                    if (c === 1) { if (r === 0) cell.value = b.name; }
                    else if (c === 2) cell.value = items[r].name;
                    else { const v = b.rows[r][c - 3]; cell.value = (typeof v === 'number' && isFinite(v)) || (typeof v === 'string' && v) ? v : '-'; }
                }
            }
            ws.mergeCells(row, 1, row + nItem - 1, 1);
            row += nItem;
        });
        return wb;
    }

    const save = (o, file, btn) => run(() => build(o), file, btn);

    // make() 가 만든 통합문서를 파일로 저장 (목표유수율 관리도 함께 씀)
    async function run(make, file, btn) {
        const html = btn && btn.innerHTML;
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 만드는 중…'; }
        try {
            await load();
            await new Promise(r => setTimeout(r, 30));   // '만드는 중' 글자가 먼저 보이게
            const buf = await make().xlsx.writeBuffer();
            const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
            const a = document.createElement('a');
            a.href = url; a.download = file;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 5000);
        } catch (e) {
            console.error(e);
            alert('엑셀 내보내기 중 오류가 발생했습니다: ' + e.message);
        } finally { if (btn) { btn.disabled = false; btn.innerHTML = html; } }
    }

    window.BlockExcel = { save, run, toDate, _load: load, _build: build };
})();
