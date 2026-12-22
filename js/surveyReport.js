/**
 * 김해관망관리 - 현장조사 조서·대장 (2026-12-19 사용자 요청)
 *
 * - 4.현장조사의 조사 작업 카드·조사 대상 줄·상세창에 있는 [조서] [대장] 아이콘으로 엶. 창은 관망관리 조서·대장 창과 같은 것(NetManage.ui)
 * - 수용가조사 조서 = 사용자 제공 '##수용가_조사_집계표.xlsx' 의 '수용가조서' 시트 (묶음 5개 35칸)
 *     기본현황·수도미터현황 = 부과량 자료, 급수전현황·수용가조사 = 현장 입력(js/consumerSurvey.js)
 * - 다른 조사(밸브·경계밸브·감압밸브·고립 및 단계·수압측정)의 조서와 모든 대장은 임시 양식. 양식을 받으면 COLS(조서 칸)·sheetHtml(대장)을 고침
 * - 조서 줄을 누르면 그 건의 대장, 두 번 누르면 지도에서 그 시설 상세창. 인쇄 조서 = A3/A4 가로, 대장 = A4 세로 한 건씩
 */
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const filled = (v) => v !== undefined && v !== null && String(v).trim() !== '';
    const UI = () => window.NetManage.ui, ST = () => window.SurveyTargets, CS = () => window.ConsumerSurvey;
    const strip = (t) => String(t || '').replace(/^경상남도\s*/, '').replace(/^김해시\s*/, '').trim();
    const day = (d) => { if (/^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))) return String(d).replace(/-/g, '.'); const x = new Date(d); if (!d || isNaN(x)) return ''; const p = (n) => String(n).padStart(2, '0'); return `${x.getFullYear()}.${p(x.getMonth() + 1)}.${p(x.getDate())}`; };
    const today = () => day(new Date());
    const ORG = '김해시 상수도관망 전문유지관리 용역';
    const LS_PAPER = 'survey_report_paper_v1';
    const STEP = { summary: 120, ledger: 8 };   // 화면에 한 번에 그리는 줄·장 (아래로 내리면 이어서 그림)
    let attrsOk = false;
    let st = null;       // { type, key, one, ids(고른 것만), label, range, stf(상태), q, picked, paper, shown }

    // ───────────────────────── 조사 종류별 칸: [묶음, [{h 이름, w 폭(비율), v 값, l 왼쪽 정렬, num 숫자, wide 대장에서 한 줄 전체, tbl 조서에만}]] ─────────────────────────
    const done = (r) => (r.st === 'done' ? '조사완료' : r.st === 'fail' ? '조사불가' : '');
    function consumerCols() {
        const mo = CS().months();
        const f = (k, o) => ({ v: (x) => x.f[k], ...o });
        const b = (k, o) => ({ v: (x) => x.b[k], ...o });
        return [
            ['기본현황', [{ h: '구분', w: 8, v: (x) => x.no, num: true, tbl: true }, { h: '조사번호', hx: '조사\n번호', w: 9, v: (x) => x.sno, num: true }, b('blk', { h: '블록', w: 14 }), b('name', { h: '성명', w: 19, l: true }),
                b('addr', { h: '주소', w: 28, l: true, wide: true }), b('road', { h: '신주소', w: 32, l: true, wide: true }), b('cno', { h: '수용가번호', w: 19 })]],
            ['수도미터현황', [b('mno', { h: '기물번호', w: 18 }), b('dia', { h: '구경', w: 8, num: true }), ...[0, 1, 2].map(i => ({ h: mo.lab[i] || '-', p: mo.lab[i] ? mo.lab[i] + ' 사용량' : '월 사용량', w: 10, v: (x) => x.b.use[i], num: true, sep: true })),
                b('cat', { h: '업종', w: 14 }), f('dia1', { h: '구경-1', w: 9, num: true }), f('hist', { h: '이력현황', w: 13, l: true })]],
            ['급수전현황(수도미터)', [f('dia', { h: '구경', w: 8, num: true }), f('read', { h: '지침', w: 12, num: true }), f('diff', { h: '지침차이', hx: '지침\n차이', w: 10, num: true }), f('est', { h: '인정부과여부', hx: '인정부과\n여부', w: 12 }), f('ctrl', { h: '제어방식', hx: '제어\n방식', w: 11 }),
                f('seal', { h: '봉인', w: 8 }), f('mno', { h: '기물번호', w: 18 }), f('state', { h: '계량기상태', hx: '계량기\n상태', w: 11 }), f('swap', { h: '교체필요', hx: '교체\n필요', w: 9 })]],
            ['급수전현황(보호통)', [f('box', { h: '보호통위치', hx: '보호통\n위치', w: 12 }), f('boxSt', { h: '보호통상태', hx: '보호통\n상태', w: 12 }), f('move', { h: '이설필요여부', hx: '이설\n필요여부', w: 11 })]],
            ['수용가조사', [f('hh', { h: '가구수', hx: '가구\n수', w: 8, num: true }), f('fl', { h: '층수', w: 7, num: true }), f('pres', { h: '수압', w: 7, num: true }), { h: '조사일자', w: 15, v: (x) => day(x.f.date) || (x.r.st !== 'todo' ? day(x.r.at) : '') },
                { h: '조사자', w: 13, v: (x) => x.f.by || (x.r.st !== 'todo' ? x.r.by : '') }, { h: '조사유무', w: 12, v: (x) => done(x.r) }, f('first', { h: '1차조사 구분', hx: '1차조사\n구분', w: 10 }), f('note', { h: '비고', w: 26, l: true, wide: true })]]
        ];
    }
    function valveCols(kind) {
        const iso = kind === 'iso';
        return [
            ['기본현황', [{ h: '연번', w: 8, v: (x) => x.no, num: true }, ...(iso ? [{ h: '이름', w: 12, v: (x) => ST().isoName(x.r) }, { h: '구분', w: 13, v: (x) => ST().roleName(x.r) }] : []), { h: '블록', w: 16, v: (x) => x.blk },
                { h: '종류', w: 18, v: (x) => x.t }, { h: '관리번호', w: 14, v: (x) => x.code }, { h: '구경', w: 9, v: (x) => (x.it || {}).dia || '', num: true }, { h: '인근 주소', w: 40, v: (x) => x.addr, l: true, wide: true }]],
            [iso ? '확인 내용' : '조사 내용', [{ h: '개폐', w: 14, v: (x) => { const o = ST().opOf(x.key, x.r); return o ? `${{ OP: '열림', CL: '닫힘', NA: '확인불가' }[o]}${iso && !x.r.op ? ' (관망도)' : ''}` : ''; } },
                ...(iso ? [{ h: '확인일자', w: 16, v: (x) => day(x.r.opAt) }, { h: '확인자', w: 12, v: (x) => x.r.opBy }] : [{ h: '조사상태', w: 12, v: (x) => ST().ST[x.r.st].name }, { h: '조사일자', w: 16, v: (x) => (x.r.st === 'todo' ? '' : day(x.r.at)) }, { h: '조사자', w: 12, v: (x) => (x.r.st === 'todo' ? '' : x.r.by) }]),
                { h: '사진', w: 8, v: (x) => x.ph || '' }, { h: '메모', w: 34, v: (x) => x.r.memo, l: true, wide: true }]]
        ];
    }
    function pressCols() {
        const s = (k) => (x) => (x.r.stats && x.r.stats.n ? x.r.stats[k] : '');
        return [
            ['측정 지점', [{ h: '연번', w: 8, v: (x) => x.no, num: true }, { h: '블록', w: 14, v: (x) => x.r.blk }, { h: '지점', w: 8, v: (x) => x.r.pno }, { h: '표고(m)', w: 10, v: (x) => x.r.elev, num: true }, { h: '공급계통', w: 22, v: (x) => x.r.sys }, { h: '주소', w: 36, v: (x) => strip(x.r.addr), l: true, wide: true }]],
            ['측정 결과', [{ h: '상태', w: 12, v: (x) => ((window.PressureSurvey.ST[x.r.st] || {}).n) || '' }, { h: '평균', w: 9, v: s('avg'), num: true }, { h: '최저', w: 9, v: s('min'), num: true }, { h: '최고', w: 9, v: s('max'), num: true },
                { h: '자료 올린 날', w: 15, v: (x) => day(s('up')(x)) }, { h: '측정자', w: 12, v: (x) => x.r.by }, { h: '메모', w: 34, v: (x) => x.r.memo, l: true, wide: true }]]
        ];
    }
    const TITLE = { consumer: '급수전 및 수용가조사 조서' };

    // ───────────────────────── 자료 ─────────────────────────
    const taskList = () => ST().tasks();
    const taskOf = (key) => taskList().find(g => g.key === key) || null;
    function model() {
        const g = st && taskOf(st.key);
        if (!g) return null;
        const kind = g.kind, S = ST(), mm = window.mapManager, pr = g.pz ? window.PressureSurvey._state().raw : null;
        const count = (id) => (window.SurveyPhotos ? window.SurveyPhotos.count(id) : 0);
        let items = g.ids.map((key, i) => {
            const id = S.baseOf(key), r = pr ? pr[key] || {} : S.get(key) || {}, it = pr ? null : S.itemById(id), x = { key, id, r, it, i, ph: count(id) };
            if (kind === 'consumer') { x.b = CS().baseOf(it || {}); x.f = CS().get(g.name, id); x.sno = filled(x.f.sno) ? x.f.sno : r.sno || ''; }
            else if (!pr) {
                const p = S.posOf(key, r) || {}, near = p.lat && mm && mm.findNearestBillingAddress ? mm.findNearestBillingAddress(p.lat, p.lng, 60) : null;
                x.t = it ? (it.cat || it.name || '') : ''; x.blk = p.lat && mm ? UI().blkName(mm.findContainingBlock(p.lat, p.lng) || '') : '';
                x.addr = near ? strip(near.parcel || near.road) : ''; x.code = (it && it._added) ? '현장추가' : String((it && window.FacilityEditor.attrsOf(it).ftr) || id.replace(/^[A-Z]+-/, '#'));
            }
            return x;
        });
        const nat = S.natCmp;
        if (kind === 'consumer') {
            // 조사번호 순. 번호가 없던 예전 작업은 블록 → 지번 순으로 뒤에 이어 매김
            items.sort((a, b) => (filled(b.sno) - filled(a.sno)) || (filled(a.sno) ? nat(String(a.sno), String(b.sno)) : nat(`${a.b.blk} ${a.b.addr}`, `${b.b.blk} ${b.b.addr}`)));
            let n = items.reduce((m, x) => Math.max(m, parseFloat(x.sno) || 0), 0);
            items.forEach(x => { if (!filled(x.sno)) x.sno = ++n; });
        } else if (kind === 'iso') items.sort((a, b) => nat(S.isoName(a.r), S.isoName(b.r)));
        else if (pr) items.sort((a, b) => nat(`${a.r.blk || ''} ${a.r.pno || ''}`, `${b.r.blk || ''} ${b.r.pno || ''}`));
        else items.sort((a, b) => nat(a.blk, b.blk) || nat(a.addr, b.addr));
        items.forEach((x, i) => { x.no = i + 1; });
        return { g, kind, items, cols: kind === 'consumer' ? consumerCols() : pr ? pressCols() : valveCols(kind) };
    }
    const hasSt = (M) => M.kind !== 'iso' && !M.g.pz;
    function view(M, type, forPrint) {
        let l = M.items;
        if (st.stf && hasSt(M)) l = l.filter(x => x.r.st === st.stf);
        const q = (st.q || '').trim();
        if (q) { const cs = M.cols.flatMap(g => g[1]); l = l.filter(x => cs.some(c => String(c.v(x) || '').includes(q))); }
        if (type === 'ledger') {
            if (st.one) return M.items.filter(x => x.key === st.one);
            if (st.ids) l = l.filter(x => st.ids.has(x.key));
            const rg = forPrint ? UI().parseRange(st.range, M.items.length) : null;
            if (rg) l = l.filter(x => rg.has(x.no));
        }
        return l;
    }

    // ───────────────────────── 조서 표 ─────────────────────────
    const nf = (v, c) => (c.sep && typeof v === 'number' ? v.toLocaleString() : v);   // 쉼표는 사용량만
    const cellsOf = (M) => M.cols.flatMap(g => g[1]);
    const titleOf = (M) => TITLE[M.kind] || `${ST().KIND[M.kind].name} 조서`;
    function rowHtml(M, cs, x, pick) {
        const pc = pick ? `<td class="np bv-pick"><input type="checkbox" data-pick="${esc(x.key)}" ${st.picked.has(x.key) ? 'checked' : ''} title="고르기"><button type="button" class="nm-loc" data-sloc="${esc(x.key)}" title="지도에서 보기"><i class="fa-solid fa-location-crosshairs"></i></button></td>` : '';
        return `<tr data-skey="${esc(x.key)}" class="nm-keyrow">${pc}${cs.map(c => { const v = c.v(x), t = filled(v) ? nf(v, c) : ''; return `<td class="${c.l ? 'l' : ''}" ${t !== '' && c.l ? `title="${esc(t)}"` : ''}>${esc(t)}</td>`; }).join('')}</tr>`;
    }
    function tableHtml(M, rows, pick, all) {
        const cs = cellsOf(M), tw = cs.reduce((a, c) => a + c.w, 0);
        const cond = [st.stf && hasSt(M) ? ST().ST[st.stf].name : '', st.q ? `'${st.q}' 찾기` : ''].filter(Boolean).join(' · ');
        const blank = all.length ? '' : `<tr>${pick ? '<td class="np"></td>' : ''}${'<td>&nbsp;</td>'.repeat(cs.length)}</tr>`.repeat(10);
        return `<div class="sr-sum" style="--sr-n:${cs.length}"><div class="sr-title">${esc(titleOf(M))}</div>
            <div class="sr-sub"><span>${esc(M.g.name)} · ${all.length.toLocaleString()}건${cond ? ` · <b>${esc(cond)}</b>` : ''}</span><span>${ORG}</span></div>
            <table class="sr-t"><colgroup>${pick ? '<col class="np" style="width:46px">' : ''}${cs.map(c => `<col style="width:${(c.w / tw * 100).toFixed(3)}%">`).join('')}</colgroup>
            <thead><tr class="h1">${pick ? '<th class="np bv-pick" rowspan="2">선택</th>' : ''}${M.cols.map(([n, l]) => `<th colspan="${l.length}">${esc(n)}</th>`).join('')}</tr>
            <tr class="h2">${cs.map(c => `<th>${esc(c.hx || c.h)}</th>`).join('')}</tr></thead><tbody>${rows.map(x => rowHtml(M, cs, x, pick)).join('')}${blank}</tbody></table></div>`;
    }

    // ───────────────────────── 대장 (임시 양식, A4 세로 한 건씩) ─────────────────────────
    function infoTable(list, x) {
        const lines = [];
        let cur = [];
        const cell = (c, span) => { const v = c.v(x); return `<th>${esc(c.p || c.h)}</th><td ${span > 1 ? `colspan="${span}"` : ''} class="${c.wide ? 'l' : ''}">${esc(filled(v) ? nf(v, c) : '')}</td>`; };
        const flush = () => { if (cur.length) lines.push(`<tr>${cur.map((c, i) => cell(c, i === cur.length - 1 ? (4 - cur.length) * 2 + 1 : 1)).join('')}</tr>`); cur = []; };
        [...list.filter(c => !c.wide && !c.tbl), ...list.filter(c => c.wide)].forEach(c => { if (c.wide) { flush(); lines.push(`<tr>${cell(c, 7)}</tr>`); } else { cur.push(c); if (cur.length === 4) flush(); } });
        flush();
        return `<table class="sr-i"><colgroup>${'<col style="width:11%"><col style="width:14%">'.repeat(4)}</colgroup><tbody>${lines.join('')}</tbody></table>`;
    }
    function sheetHtml(M, x) {
        const im = (u, s) => `<div class="sr-ph" data-im="${s}">${u ? `<img src="${u}" alt="">` : ''}</div>`, P = x.P || {};
        return `<div class="sr-page" data-skey="${esc(x.key)}">
            <div class="sr-title">${esc(titleOf(M).replace(/조서$/, '대장'))}</div>
            <div class="sr-sub"><span>${esc(M.g.name)} · ${x.no}번</span><span>${ORG}</span></div>
            <div class="sr-box">${M.cols.map(([n, l]) => `<div class="sr-bar">${esc(n)}</div>${infoTable(l, x)}`).join('')}
                <div class="sr-bar">위치도</div>${im(P.map, 'map')}
                <div class="sr-bar two"><span>현장사진 (근경)</span><span>현장사진 (원경)</span></div><div class="sr-ph2">${im(P.near, 'near')}${im(P.far, 'far')}</div></div></div>`;
    }
    async function photosOf(M, x) {
        const p = M.g.pz ? x.r : ST().posOf(x.key, x.r), out = window.SurveyPhotos ? await window.SurveyPhotos.get(x.id) : {};
        if (p && p.lat) out.map = await UI().snapshot({ t: 'pt', lat: p.lat, lng: p.lng }, { base: 'base', w: 1140, h: 400, zmax: 19, mark: 'ring', fade: 0.35 }) || '';
        return out;
    }

    const CSS = `
        .sr-title{font-size:20pt;font-weight:800;text-align:center;letter-spacing:3px;color:#000;margin:0 0 2mm}
        .sr-sub{display:flex;justify-content:space-between;align-items:flex-end;gap:10px;font-size:9pt;color:#000;margin:0 0 1.5mm}
        .sr-sub b{color:#B91C1C}
        .sr-t{border-collapse:collapse;width:100%;table-layout:fixed;font-size:11px;color:#000;background:#fff}
        .sr-t th,.sr-t td{border:1px solid #555;padding:2px;text-align:center;line-height:1.2;overflow:hidden;word-break:break-all;color:#000}
        .sr-t td{height:22px}
        .sr-t td.l{text-align:left}
        .sr-t th{background:#E5E7EB;font-weight:800;word-break:keep-all;white-space:pre-line}
        .sr-t tr.h1 th{height:24px;font-size:1.1em}
        .sr-t tr.h2 th{height:32px}
        .sr-page{width:210mm;height:297mm;box-sizing:border-box;padding:9mm 10mm;background:#fff;color:#000;font-family:'Malgun Gothic','맑은 고딕',sans-serif;overflow:hidden;display:flex;flex-direction:column}
        .sr-box{border:2px solid #000;flex:1 1 auto;min-height:0;display:flex;flex-direction:column}
        .sr-bar{flex:none;height:6mm;display:flex;align-items:center;justify-content:center;background:#E5E7EB;border-top:1.5px solid #000;border-bottom:1px solid #555;font-size:9.5pt;font-weight:800;box-sizing:border-box}
        .sr-box>.sr-bar:first-child{border-top:0}
        .sr-bar.two span{flex:1 1 50%;text-align:center}
        .sr-i{border-collapse:collapse;width:100%;table-layout:fixed;font-size:8.8pt;flex:none}
        .sr-i th,.sr-i td{border:1px solid #777;height:6.6mm;padding:0 1mm;text-align:center;line-height:1.15;color:#000;word-break:break-all}
        .sr-i td.l{text-align:left;padding-left:2mm}
        .sr-i th{background:#F4F4F5;font-weight:700;word-break:keep-all}
        .sr-i tr:first-child>*{border-top:0}.sr-i tr:last-child>*{border-bottom:0}
        .sr-i tr>*:first-child{border-left:0}.sr-i tr>*:last-child{border-right:0}
        .sr-ph{flex:1 1 0;min-width:0;min-height:0;overflow:hidden;background:#fff}
        .sr-ph img{width:100%;height:100%;object-fit:cover;display:block}
        .sr-ph2{flex:1 1 0;min-height:0;display:flex;gap:1mm}`;
    function ensureCss() {
        if ($('srFormCss')) return;
        const s = document.createElement('style');
        s.id = 'srFormCss';
        s.textContent = CSS;
        document.head.appendChild(s);
    }

    // ───────────────────────── 창 ─────────────────────────
    // only: 대장을 한 건만 볼 때 그 열쇠
    function open(type, key, only) {
        if (!window.NetManage || !window.NetManage.ui) return;
        const g = taskOf(key);
        if (!g) { alert('이 작업을 찾지 못했습니다.'); return; }
        const same = st && st.key === key;
        let paper = 'A3';
        try { paper = localStorage.getItem(LS_PAPER) || 'A3'; } catch (e) {}
        st = { type, key, one: only || null, ids: null, label: '', range: '', stf: same ? st.stf : '', q: same ? st.q : '', picked: same ? st.picked : new Set(), paper, shown: STEP[type] };
        ensureCss();
        render();
        if (g.kind !== 'consumer' && !g.pz && !attrsOk && window.FacilityEditor && window.FacilityEditor.loadAttrs) { const my = st; window.FacilityEditor.loadAttrs().then(() => { attrsOk = true; if (st === my && isOpen()) render(true); }); }   // 관리번호(data/gis_attrs.json)는 처음 한 번 받음
        // 수용가조사: 현장 입력값과 월 사용량을 받은 뒤 다시 그림
        if (g.kind === 'consumer') {
            const my = st;
            Promise.all([CS().ensure(g.name), CS().ensureCharge()]).then(([ok, ch]) => { if (st !== my || !isOpen()) return; my.warn = [ok ? '' : '현장 입력값을 받지 못했습니다.', ch ? '' : '월 사용량 자료를 받지 못했습니다.'].filter(Boolean).join(' '); my.loaded = true; render(); });
        }
    }
    const isOpen = () => { const el = $('nmReport'); return !!(st && el && el.style.display !== 'none' && el.dataset.owner === 'sv'); };
    function close() { if (isOpen()) UI().close(); st = null; }
    const goType = (type, o) => { Object.assign(st, { type, one: null, ids: null, label: '', range: '', shown: STEP[type] }, o || {}); render(); };

    function render(keepScroll) {
        const M = model();
        if (!M) { close(); return; }
        const led = st.type === 'ledger', k = M.kind, name = ST().KIND[k].name;
        if (st.one && !M.items.some(x => x.key === st.one)) st.one = null;
        const old = $('nmReportBody'), sc = keepScroll && old ? [old.scrollTop, old.scrollLeft] : null;
        const wasMin = keepScroll && $('nmReport') && $('nmReport').classList.contains('min');
        const el = UI().open();
        el.dataset.owner = 'sv';
        const list = view(M, st.type, false), n = st.picked.size, wait = k === 'consumer' && !st.loaded && !(CS().isReady(M.g.name));
        const title = `${name} ${led ? '대장' : '조서'} · ${M.g.name}`;
        const help = led ? '임시 양식 (A4 세로 한 건씩) · 누르면 지도에서 위치, 두 번 누르면 상세창 · 위치도는 자동으로 그림' : '줄을 누르면 그 건의 대장, 두 번 누르면 지도에서 상세창 · 과녁 단추 = 지도에서 보기';
        el.innerHTML = `${['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map(d => `<div class="nm-rs nm-rs-${d}" data-rs="${d}"></div>`).join('')}
            <div class="nm-report-head"><b><i class="fa-solid ${led ? 'fa-book' : 'fa-table-list'}" style="color:${ST().KIND[k].color}"></i> ${esc(title)}</b>
                <div class="nm-report-tools">
                    <div class="nm-seg"><button type="button" data-srt="summary" class="${led ? '' : 'on'}">조서</button><button type="button" data-srt="ledger" class="${led ? 'on' : ''}">대장</button></div>
                    ${led ? `<select class="svm-input nm-kindsel" id="srOne" title="대장을 볼 시설"><option value="">전체 ${M.items.length.toLocaleString()}건</option>${M.items.map(x => `<option value="${esc(x.key)}" ${x.key === st.one ? 'selected' : ''}>${x.no}. ${esc(optName(M, x))}</option>`).join('')}</select>`
                        : `<button type="button" class="svm-btn nm-pick-go" id="srPickGo" ${n ? '' : 'disabled'}><i class="fa-solid fa-filter"></i><span> 선택 항목 대장${n ? ` (${n})` : ''}</span></button><button type="button" class="svm-btn" id="srPickPrint" ${n ? '' : 'disabled'} title="체크한 항목의 대장을 바로 인쇄·PDF"><i class="fa-solid fa-print"></i><span> 선택 항목 출력</span></button>`}
                    <select class="svm-input nm-kindsel" id="srTask" title="조사 작업">${taskList().map(g => `<option value="${esc(g.key)}" ${g.key === st.key ? 'selected' : ''}>${esc(g.name)} (${g.ids.length})</option>`).join('')}</select>
                    ${led ? '' : `<select class="svm-input" id="srPaper" title="조서 인쇄 용지">${['A3', 'A4'].map(p => `<option ${p === st.paper ? 'selected' : ''}>${p}</option>`).join('')}</select>`}
                    <button type="button" class="svm-btn" id="srPrint"><i class="fa-solid fa-print"></i><span> 인쇄</span></button>
                    <button type="button" class="svm-btn" id="srPdf" title="인쇄 창에서 'PDF로 저장'"><i class="fa-solid fa-file-pdf" style="color:#DC2626"></i><span> PDF</span></button>
                    <button type="button" class="svm-btn primary" id="srXlsx" title="조서를 엑셀로 저장"><i class="fa-solid fa-file-excel"></i><span> 엑셀</span></button>
                    <button type="button" class="svm-btn" id="srShp" title="지금 보이는 항목을 SHP(점, EPSG:5187)로 저장 · 조서 칸 + 상태 + 사진 파일 이름"><i class="fa-solid fa-map-location-dot" style="color:#059669"></i><span> SHP</span></button>
                    <button type="button" class="svm-btn" id="srPhoto" title="지금 보이는 항목의 현장 사진(근경·원경)을 jpg 로 모아 zip 으로 저장"><i class="fa-solid fa-images" style="color:#7C3AED"></i><span> 사진</span></button>
                    <button type="button" class="svm-x" id="nmRepMin" title="접기/펼치기"><i class="fa-solid fa-window-minimize"></i></button>
                    <button type="button" class="svm-x" id="nmRepClose" title="닫기"><i class="fa-solid fa-xmark"></i></button>
                </div></div>
            <div class="nm-pdf-tip" id="nmPdfTip" style="display:none;"><i class="fa-solid fa-file-pdf"></i> 인쇄 창의 <b>대상(프린터)</b>에서 <b>'PDF로 저장'</b>을 고른 뒤 [저장]을 누르세요.</div>
            <div class="nm-report-body us-body" id="nmReportBody">
                <div class="nm-report-sub np">${help}</div>
                <div class="nm-led-bar np">
                    ${hasSt(M) ? `<select class="svm-input sr-f" id="srSt"><option value="">상태 전체</option>${Object.keys(ST().ST).map(s => `<option value="${s}" ${st.stf === s ? 'selected' : ''}>${ST().ST[s].name} (${M.items.filter(x => x.r.st === s).length})</option>`).join('')}</select>` : ''}
                    <input type="search" class="svm-input sr-f" id="srQ" value="${esc(st.q)}" placeholder="찾기 (이름·주소·번호)" autocomplete="off">
                    ${led && st.ids ? `<span class="nm-filter-chip"><i class="fa-solid fa-filter"></i> 조서에서 고른 ${st.ids.size}건 <button type="button" id="srIdsClr">✕ 전체 보기</button></span>` : ''}
                    ${led && !st.one ? `<label class="nm-range">출력 번호 <input type="text" id="srRange" value="${esc(st.range)}" placeholder="예: 1-10, 15 (비우면 전체)" autocomplete="off"></label>` : ''}
                    <span class="nm-range-info" id="srInfo">${wait ? '<i class="fa-solid fa-spinner fa-spin"></i> 현장 입력값·사용량 받는 중' : `${list.length.toLocaleString()}건`}</span>${st.warn ? `<span class="sr-warn">${esc(st.warn)} <button type="button" class="sv-link" id="srRetry">다시 받기</button></span>` : ''}
                </div>
                <div id="srBody"></div></div>`;
        if (wasMin) el.classList.add('min');
        const draw = () => {
            const l = view(M, st.type, false);
            $('srBody').innerHTML = (led ? `<div class="sr-pages">${l.slice(0, st.shown).map(x => sheetHtml(M, x)).join('')}</div>` : `<div class="nm-ledger-wrap sr-wrap ${k === 'consumer' ? 'wide' : ''}">${tableHtml(M, l.slice(0, st.shown), true, l)}</div>`) + (l.length > st.shown ? '<div class="sr-more np" id="srMore">이어서 그리는 중…</div>' : '');
            if (led && !l.length) $('srBody').innerHTML = '<div class="nm-empty-note np">조건에 맞는 항목이 없습니다.</div>';
            bindBody(M, l);
            return l;
        };
        draw();
        if (sc) { const b = $('nmReportBody'); b.scrollTop = sc[0]; b.scrollLeft = sc[1]; }

        $('nmRepClose').onclick = close;
        $('nmRepMin').onclick = () => el.classList.toggle('min');
        el.querySelectorAll('[data-srt]').forEach(b => { b.onclick = () => goType(b.dataset.srt); });
        $('srTask').onchange = (e) => open(st.type, e.target.value);
        const on = (id, ev, fn) => { const x = $(id); if (x) x[ev] = fn; };
        on('srOne', 'onchange', (e) => goType('ledger', { one: e.target.value || null }));
        on('srPaper', 'onchange', (e) => { st.paper = e.target.value; try { localStorage.setItem(LS_PAPER, st.paper); } catch (er) {} });
        on('srSt', 'onchange', (e) => { st.stf = e.target.value; st.one = null; st.shown = STEP[st.type]; render(); });
        let qt = 0;
        on('srQ', 'oninput', (e) => { st.q = e.target.value; clearTimeout(qt); qt = setTimeout(() => { if (!isOpen()) return; st.shown = STEP[st.type]; $('srInfo').textContent = draw().length.toLocaleString() + '건'; }, 200); });
        on('srQ', 'onkeydown', (e) => e.stopPropagation());
        on('srRange', 'oninput', (e) => { st.range = e.target.value; $('srInfo').textContent = `출력 ${view(M, 'ledger', true).length.toLocaleString()}건`; });
        on('srRange', 'onkeydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') doPrint(); });
        on('srIdsClr', 'onclick', () => goType('ledger'));
        on('srRetry', 'onclick', () => open(st.type, st.key, st.one));
        on('srPickGo', 'onclick', () => goType('ledger', { ids: new Set(st.picked) }));
        on('srPickPrint', 'onclick', () => printLedger(M, M.items.filter(x => st.picked.has(x.key)), $('srPickPrint')));
        const doPrint = () => (led ? printLedger(M, view(M, 'ledger', true), $('srPrint')) : printSummary(M));
        $('srPrint').onclick = doPrint;
        $('srPdf').onclick = () => { const t = $('nmPdfTip'); t.style.display = 'flex'; setTimeout(() => { t.style.display = 'none'; }, 9000); doPrint(); };
        $('srXlsx').onclick = () => saveXlsx(M, led ? view(M, 'ledger', true) : view(M, 'summary'), $('srXlsx'));
        const cur = () => (led ? view(M, 'ledger', true) : view(M, 'summary'));
        $('srShp').onclick = () => saveShp(M, cur(), $('srShp'));
        $('srPhoto').onclick = () => savePhotos(M, cur(), $('srPhoto'));
        UI().ready(el);
        // 넓은 표를 옆으로 밀어도 제목은 보이는 폭 가운데에
        if (vwObs) vwObs.disconnect();
        (vwObs = new ResizeObserver(() => el.style.setProperty('--sr-vw', $('nmReportBody').clientWidth + 'px'))).observe($('nmReportBody'));
    }
    const optName = (M, x) => (M.kind === 'consumer' ? `${x.b.name} ${x.b.addr || x.b.road}` : M.g.pz ? `${x.r.blk || ''} ${x.r.pno || ''}` : M.kind === 'iso' ? `${ST().isoName(x.r) || '이름 없음'} ${x.t}` : `${x.blk} ${x.t} ${x.code}`);
    let vwObs = null, obs = null, moreObs = null, clickT = 0;
    function bindBody(M, l) {
        const body = $('nmReportBody'), box = $('srBody');
        if (obs) obs.disconnect();
        if (moreObs) moreObs.disconnect();
        const by = new Map(M.items.map(x => [x.key, x]));
        obs = st.type === 'ledger' ? new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; obs.unobserve(e.target); fill(M, by.get(e.target.dataset.skey), e.target); }), { root: body, rootMargin: '600px 0px' }) : null;
        const bindNew = (root) => {
            root.querySelectorAll('[data-skey]:not([data-b])').forEach(el => {
                el.dataset.b = '1';
                const x = by.get(el.dataset.skey), tr = el.tagName === 'TR';
                el.onclick = (e) => {
                    if (e.target.closest('input')) return;
                    if (e.target.closest('[data-sloc]') || !tr) { mark(el); locate(M, x); return; }
                    clearTimeout(clickT); clickT = setTimeout(() => goType('ledger', { one: x.key }), 260);   // 두 번 누르기와 구분
                };
                el.ondblclick = (e) => { if (e.target.closest('input, button')) return; clearTimeout(clickT); if (M.g.pz) window.PressureSurvey.openPanel(x.key); else ST().goTo(x.key); locate(M, x); };
                const c = tr && el.querySelector('[data-pick]');
                if (c) c.onchange = () => { if (c.checked) st.picked.add(x.key); else st.picked.delete(x.key); const n = st.picked.size, go = $('srPickGo'); go.disabled = $('srPickPrint').disabled = !n; go.querySelector('span').textContent = ` 선택 항목 대장${n ? ` (${n})` : ''}`; };
                if (obs && !tr) obs.observe(el);
            });
        };
        bindNew(box);
        const more = $('srMore');
        if (!more) return;
        moreObs = new IntersectionObserver(es => {
            if (!es.some(e => e.isIntersecting) || !st) return;
            const next = l.slice(st.shown, st.shown + STEP[st.type]), cs = cellsOf(M);
            st.shown += next.length;
            if (st.type === 'ledger') box.querySelector('.sr-pages').insertAdjacentHTML('beforeend', next.map(x => sheetHtml(M, x)).join(''));
            else box.querySelector('tbody').insertAdjacentHTML('beforeend', next.map(x => rowHtml(M, cs, x, true)).join(''));
            bindNew(box);
            if (st.shown >= l.length) { moreObs.disconnect(); more.remove(); } else { moreObs.unobserve(more); moreObs.observe(more); }
        }, { root: body, rootMargin: '900px 0px' });
        moreObs.observe(more);
    }
    async function fill(M, x, el) {
        if (!x) return;
        const P = await photosOf(M, x);
        Object.keys(P).forEach(s => { const d = el.querySelector(`[data-im="${s}"]`); if (d && P[s]) d.innerHTML = `<img src="${P[s]}" alt="">`; });
    }
    const mark = (el) => { $('srBody').querySelectorAll('.on').forEach(x => x.classList.remove('on')); el.classList.add('on'); };
    function locate(M, x) {
        const p = M.g.pz ? x.r : ST().posOf(x.key, x.r);
        if (!p || !p.lat) { alert('위치를 찾지 못했습니다.'); return; }
        UI().fitVisible(L.latLngBounds([[p.lat - 0.0004, p.lng - 0.0005], [p.lat + 0.0004, p.lng + 0.0005]]), 18);
        setTimeout(() => UI().flash({ t: 'pt', lat: p.lat, lng: p.lng }), 450);
    }

    // ───────────────────────── 인쇄·엑셀 ─────────────────────────
    function printSummary(M) {
        const l = view(M, 'summary'), wide = cellsOf(M).length > 20, a3 = st.paper === 'A3';
        const fs = wide ? (a3 ? 6.4 : 4.6) : (a3 ? 10 : 8);
        UI().print(`${titleOf(M)}_${M.g.name}`, tableHtml(M, l, false, l), CSS + `
            body{font-family:'Malgun Gothic',sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}.np{display:none!important}
            .sr-t{font-size:${fs}pt;width:calc(100% - 1px)}.sr-t tr.h2 th{font-size:.93em}.sr-t th,.sr-t td{padding:0.4mm;border-width:0.5px}.sr-t td{height:${a3 ? 6 : 5}mm}.sr-t tr.h1 th{height:6mm}.sr-t tr.h2 th{height:${wide ? 8 : 6}mm}
            .sr-t thead{display:table-header-group}.sr-t tr{break-inside:avoid}
            @page{size:${st.paper} landscape;margin:8mm}`);
    }
    async function printLedger(M, l, btn) {
        if (!l.length) { alert('출력할 대장이 없습니다.'); return; }
        if (l.length > 200 && !confirm(`대장 ${l.length.toLocaleString()}장을 만듭니다. 시간이 걸리고 컴퓨터가 느려질 수 있습니다.\n출력 번호로 나눠 인쇄하는 것이 좋습니다. 그대로 진행할까요?`)) return;
        const old = btn.innerHTML;
        btn.disabled = true;
        try {
            await UI().runPool(l.map(x => async () => { x.P = await photosOf(M, x); }), 4, (d, n) => { if (n > 3) btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span> 준비 ${d}/${n}</span>`; });
            UI().print(`${titleOf(M).replace(/조서$/, '대장')}_${M.g.name}`, l.map(x => sheetHtml(M, x)).join(''), CSS + `
                body{-webkit-print-color-adjust:exact;print-color-adjust:exact}.np{display:none!important}.sr-page{height:296.5mm;break-after:page}.sr-page:last-child{break-after:auto}@page{size:A4 portrait;margin:0}`);
        } finally { l.forEach(x => { delete x.P; }); if (btn.isConnected) { btn.disabled = false; btn.innerHTML = old; } }
    }
    // 원본 시트와 같은 모양: 1행 제목 · 2행 개수(SUBTOTAL) · 3행 묶음 · 4행 칸 이름 · 5행부터 자료, 자동 필터·틀 고정·머리글 반복
    function buildBook(M, l) {
        const cs = cellsOf(M), n = cs.length, FN = '맑은 고딕', wb = new window.ExcelJS.Workbook(), consumer = M.kind === 'consumer';
        const line = { style: 'thin', color: { argb: 'FF7F7F7F' } }, border = { top: line, left: line, bottom: line, right: line }, gray = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } };
        const ws = wb.addWorksheet(consumer ? '수용가조서' : '조서', { views: [{ state: 'frozen', xSplit: consumer ? 4 : 0, ySplit: 4, showGridLines: false }],
            pageSetup: { paperSize: st && st.paper === 'A4' ? 9 : 8, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true, printTitlesRow: '1:4', margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } }, headerFooter: { oddFooter: '&C&P / &N' } });
        cs.forEach((c, i) => { ws.getColumn(i + 1).width = Math.max(7, c.w * 0.95 * (consumer ? 1 : 1.2)); });
        ws.mergeCells(1, 1, 1, n);
        Object.assign(ws.getCell(1, 1), { value: titleOf(M), font: { name: FN, size: 24, bold: true }, alignment: { horizontal: 'center', vertical: 'middle' } });
        ws.getRow(1).height = 42;
        const last = Math.max(5, 4 + l.length);
        cs.forEach((c, i) => {
            if (!(consumer ? ['블록', '계량기상태', '이설필요여부', '조사유무', '1차조사 구분'] : ['블록']).includes(c.h)) return;
            const L1 = ws.getColumn(i + 1).letter, cnt = l.filter(x => filled(c.v(x))).length;
            Object.assign(ws.getCell(2, i + 1), { value: { formula: `SUBTOTAL(3,${L1}5:${L1}${last})`, result: cnt }, font: { name: FN, size: 9, color: { argb: 'FF595959' } }, alignment: { horizontal: 'center' } });
        });
        let at = 1;
        M.cols.forEach(([g, list]) => { ws.mergeCells(3, at, 3, at + list.length - 1); ws.getCell(3, at).value = g; at += list.length; });
        cs.forEach((c, i) => { ws.getCell(4, i + 1).value = c.hx || c.h; });
        [3, 4].forEach(r => { for (let i = 1; i <= n; i++) Object.assign(ws.getCell(r, i), { font: { name: FN, size: r === 3 ? 11 : 10, bold: true }, fill: gray, border, alignment: { horizontal: 'center', vertical: 'middle', wrapText: true } }); });
        ws.getRow(3).height = 21; ws.getRow(4).height = 31;
        l.forEach((x, ri) => {
            const row = ws.getRow(5 + ri);
            row.height = 21;
            cs.forEach((c, i) => {
                let v = c.v(x);
                v = !filled(v) ? null : c.num && /^-?\d+(\.\d+)?$/.test(String(v)) ? +v : String(v);
                Object.assign(row.getCell(i + 1), { value: v, font: { name: FN, size: 10 }, border, alignment: { horizontal: c.l ? 'left' : 'center', vertical: 'middle', wrapText: !!c.l } });
            });
        });
        ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: last, column: n } };
        return wb;
    }
    async function saveXlsx(M, l, btn) {
        const old = btn.innerHTML;
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i><span> 만드는 중</span>';
        try {
            await window.BlockExcel._load();
            const buf = await buildBook(M, l).xlsx.writeBuffer();
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
            a.download = `${titleOf(M)}_${M.g.name}_${today().replace(/\./g, '-')}.xlsx`.replace(/[\\/:*?"<>|]/g, '-');
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        } catch (e) { alert(e.message || '엑셀을 만들지 못했습니다.'); }
        finally { if (btn.isConnected) { btn.disabled = false; btn.innerHTML = old; } }
    }

    // ───────────────────────── SHP·사진 내려받기 (2026-12-22 사용자 요청) ─────────────────────────
    //  SHP = 조사 대상 점(EPSG:5187, EUC-KR) + 조서 칸 그대로 + 상태·시설ID·사진 파일 이름, 사진 = 근경·원경 jpg 를 zip 으로
    //  사진 파일 이름은 둘 다 같음('사진/001_VLV-12_근경.jpg') → SHP 의 사진 칸으로 맞춰 볼 수 있음
    const safe = (t) => String(t).replace(/[\\/:*?"<>|]/g, '_');
    const phName = (x, s) => `${String(x.no).padStart(3, '0')}_${safe(x.id)}_${s === 'near' ? '근경' : '원경'}.jpg`;
    const phSlots = (x) => (window.SurveyPhotos && window.SurveyPhotos.slots ? window.SurveyPhotos.slots(x.id) : []);
    const fileBase = (M, what) => safe(`${ST().KIND[M.kind].name}_${what}_${M.g.name}_${today().replace(/\./g, '-')}`);
    function shpLayer(M, l) {
        const C = window.ShpExport, cs = cellsOf(M), used = new Set(), cnt = {};
        cs.forEach(c => { cnt[c.h] = (cnt[c.h] || 0) + 1; });
        const uniq = (nm) => { nm = String(nm).replace(/\s+/g, ''); let n = C.cutBytes(nm, 10), k = 1; while (used.has(n)) n = C.cutBytes(nm, 8) + (++k); used.add(n); return n; };
        const cols = [];
        M.cols.forEach(([grp, list]) => list.forEach(c => { const h = cnt[c.h] > 1 && /현황\(|급수전/.test(grp) ? '현장' + c.h : c.h; cols.push({ name: uniq(h), label: `${grp} · ${c.p || c.h}`, get: (x) => c.v(x), num: !!c.num }); }));
        if (hasSt(M) && !cs.some(c => c.h === '조사상태' || c.h === '조사유무')) cols.push({ name: uniq('조사상태'), label: '조사 상태', get: (x) => ST().ST[x.r.st] ? ST().ST[x.r.st].name : '' });
        cols.push({ name: uniq('작업'), label: '조사 작업 이름', get: () => M.g.name });
        cols.push({ name: uniq('사진근경'), label: "근경 사진 파일 (같이 받은 사진 zip 의 '사진' 폴더)", get: (x) => (phSlots(x).includes('near') ? phName(x, 'near') : ''), min: 40 });
        cols.push({ name: uniq('사진원경'), label: '원경 사진 파일', get: (x) => (phSlots(x).includes('far') ? phName(x, 'far') : ''), min: 40 });
        cols.push({ name: 'FAC_ID', label: '시설 ID (관망도 안 번호)', get: (x) => x.id });
        // 조서에서 숫자 칸이고 값이 모두 숫자일 때만 숫자로 (관리번호·수용가번호 같은 번호는 글자 그대로)
        const rows = l.map(x => cols.map(c => { const v = c.get(x); return filled(v) ? String(v) : ''; }));
        const fields = cols.map((c, i) => {
            const vs = rows.map(r => r[i]).filter(v => v !== '');
            const num = c.num && vs.length && vs.every(v => /^-?\d+(\.\d+)?$/.test(v.replace(/,/g, '')) && !/^0\d/.test(v));
            const dec = num ? Math.min(3, Math.max(0, ...vs.map(v => (v.split('.')[1] || '').length))) : 0;
            return { name: c.name, label: c.label, type: num ? 'N' : 'C', dec, min: num ? 12 : (c.min || 50) };
        });
        const features = l.map((x, ri) => {
            const p = M.g.pz ? x.r : ST().posOf(x.key, x.r), props = {};
            fields.forEach((f, i) => { props[f.name] = rows[ri][i]; });
            return { g: p && isFinite(p.lat) && isFinite(p.lng) ? [p.lat, p.lng] : null, p: props };
        });
        return { name: safe(`${ST().KIND[M.kind].name}_${M.g.name}`), type: 'point', fields, features };
    }
    async function photoFiles(M, l, say) {
        const out = [], P = window.SurveyPhotos, todo = l.filter(x => phSlots(x).length);
        if (!P || !todo.length) return out;
        let i = 0, done = 0, fail = 0;
        const run = async () => {
            while (i < todo.length) {
                const x = todo[i++];
                try {
                    const got = await P.get(x.id);
                    phSlots(x).forEach(s => { const m = /^data:image\/[\w+.-]+;base64,(.+)$/.exec(got[s] || ''); if (m) out.push({ path: '사진/' + phName(x, s), data: m[1], base64: true, x, s }); else fail++; });
                } catch (e) { fail++; }
                say(`사진 받는 중 ${++done}/${todo.length}`);
            }
        };
        await Promise.all(Array.from({ length: Math.min(6, todo.length) }, run));
        out.fail = fail;
        out.sort((a, b) => (a.path < b.path ? -1 : 1));
        return out;
    }
    async function busyBtn(btn, fn) {
        if (!btn || btn.disabled) return;
        const old = btn.innerHTML, say = (t) => { if (btn.isConnected) btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span> ${t}</span>`; };
        btn.disabled = true; say('만드는 중');
        try { await fn(say); } catch (e) { console.warn('[조사 내려받기]', e); alert((e && e.message) || '파일을 만들지 못했습니다.'); }
        finally { if (btn.isConnected) { btn.disabled = false; btn.innerHTML = old; } }
    }
    function saveShp(M, l, btn) {
        return busyBtn(btn, async () => {
            if (!window.ShpExport) throw new Error('SHP 도구를 불러오지 못했습니다. 새로고침 후 다시 해 주세요.');
            if (!l.length) throw new Error('내보낼 항목이 없습니다.');
            const L0 = shpLayer(M, l), noPos = L0.features.filter(f => !f.g).length;
            await window.ShpExport.download(fileBase(M, 'SHP'), [L0]);
            if (noPos) alert(`위치를 모르는 ${noPos}건은 SHP 에서 빠졌습니다.`);
        });
    }
    function savePhotos(M, l, btn) {
        return busyBtn(btn, async (say) => {
            if (typeof JSZip === 'undefined') throw new Error('압축 도구(JSZip)를 불러오지 못했습니다.');
            const files = await photoFiles(M, l, say);
            if (!files.length) throw new Error(files.fail ? '사진을 받지 못했습니다. 잠시 뒤 다시 해 주세요.' : '이 목록에는 현장 사진(근경·원경)이 없습니다.');
            say('압축하는 중');
            const zip = new JSZip(), q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
            files.forEach(f => zip.file(f.path, f.data, { base64: true }));
            const byX = new Map();
            files.forEach(f => { const r = byX.get(f.x) || {}; r[f.s] = f.path.replace(/^사진\//, ''); byX.set(f.x, r); });
            const csv = ['연번,시설ID,이름,근경,원경'].concat([...byX].map(([x, r]) => [x.no, x.id, optName(M, x).trim(), r.near || '', r.far || ''].map(q).join(',')));
            zip.file('사진목록.csv', '\uFEFF' + csv.join('\r\n'));
            const blob = await zip.generateAsync({ type: 'blob' });     // jpg 는 이미 압축돼 있어 그대로 담음
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob); a.download = fileBase(M, '사진') + '.zip';
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 60000);
            if (files.fail) alert(`사진 ${files.fail}장은 받지 못해 빠졌습니다. 잠시 뒤 다시 해 보세요.`);
        });
    }
    // 작업 카드의 [SHP]·[사진] (창을 열지 않고 작업 전체)
    async function exportTask(key, what, btn) {
        const g = taskOf(key);
        if (!g) { alert('이 작업을 찾지 못했습니다.'); return; }
        return busyBtn(btn, async (say) => {
            say('준비 중');
            if (g.kind === 'consumer') await Promise.all([CS().ensure(g.name), CS().ensureCharge()]);
            else if (!g.pz && !attrsOk && window.FacilityEditor && window.FacilityEditor.loadAttrs) { await window.FacilityEditor.loadAttrs(); attrsOk = true; }
            const keep = st;
            st = { key, type: 'summary', stf: '', q: '', picked: new Set() };
            let M;
            try { M = model(); } finally { st = keep; }
            if (!M) throw new Error('작업을 읽지 못했습니다.');
            if (btn) btn.disabled = false;
            await (what === 'shp' ? saveShp : savePhotos)(M, M.items, btn);
        });
    }

    // 조사 상태·입력·사진이 바뀌면 열린 창도 다시 (창 안 입력칸에 쓰는 중이면 그대로)
    let rt = 0;
    const later = () => { if (!isOpen()) return; clearTimeout(rt); rt = setTimeout(() => { const a = document.activeElement; if (!isOpen() || (a && a.closest && a.closest('#nmReport') && a.matches('input, select'))) return; render(true); }, 300); };
    ['survey-targets-change', 'consumer-form-change', 'survey-photos-change', 'pz-change'].forEach(e => document.addEventListener(e, later));
    document.addEventListener('survey-mode-change', (e) => { if (!e.detail.on) close(); });
    window.SurveyReport = { open, close, isOpen, exportTask, _shpLayer: (M, l) => shpLayer(M, l || M.items), _model: () => model(), _state: () => st, _book: async () => { await window.BlockExcel._load(); const M = model(); return buildBook(M, view(M, 'summary')); } };
})();
