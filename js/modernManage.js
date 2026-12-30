/**
 * 김해관망관리 - 2.유수율분석 ▸ 5.현대화관리 (js/modernManage.js)
 *
 * 현대화 사업 블록을 연도별(1월~12월 + 최신 달까지 평균) 표로 정리
 *  - 진영현대화: 진영총괄 / 진영3-7(총괄 유량계) / 진영3·4·5·6·7 / 구역외
 *      · 진영3-7 자료가 없는 달: 진영총괄 = 진영3~7 합
 *      · 진영3-7 자료가 있는 달: 구역외 = 진영3-7 유량 − (진영3~7 유량 합)  ← 같은 날짜끼리 빼서 평균
 *                               진영총괄 = 진영3~7 합 + 구역외
 *      · 구역외 부과량: 부과자료에 '구역외' 블록이 생기면 자동으로 들어감 (지금은 없음 → 총괄은 진영3~7 부과량 합)
 *  - 구산현대화: 구산총괄(구산2~4 합, 구산1 제외) / 구산2·3·4
 *  - 월 값은 유수율 리포트와 같은 방식: 공급량·야간최소 = 검침 기간(전월 16일~당월 15일) 일평균, 부과량 = 해당 월 일평균
 *    (유수율 리포트 기간 안의 달은 getYieldBlockSeries 값을 그대로 써서 두 화면 숫자가 같게 함)
 *  - 통합유수율 = 부과량 합 ÷ 공급량 합 × 100,  평균 = 공급량·부과량이 함께 있는 달(부과량이 올라온 최신 달까지)의 평균 (유수율은 평균 부과량 ÷ 평균 공급량)
 *  - 관리 기간(2026-12-21 사용자 요청): 진영현대화는 사업 기간 2026.07 ~ 2027.06 고정(`period`, 연도 선택과 무관),
 *    구산현대화는 고른 연도 1월~12월. 기간을 바꾸려면 GROUPS 의 period 를 고침
 *  - 구역외 부과량(2026-12-21 사용자 요청, 2026-12-24 고침): 그 달 부과자료에 '진영3-7' 블록이 있으면 그 사용량,
 *    없으면 '진영배수지' 블록 사용량 → outsideCharge (앞의 것부터). 소블록 이름을 바꾼 부과량 파일부터는 '진영3-7'로 들어옴
 *  - 목표(2026-12-24 사용자 요청): 통합유수율 진영현대화 86.6%, 구산현대화 85%(GROUPS 의 goal) → 총괄 줄 아래 목표절감량·목표야간최소,
 *    표 위 요약, 총괄 그래프 목표선, 엑셀. 목표절감량(m³/h) = (목표 × 공급량 − 부과량) ÷ 목표 ÷ 24 (목표유수율 관리와 같은 식), 목표야간최소 = 야간최소 − 목표절감량
 *    진영3-7 줄 부과량 = 진영3~7 + 구역외 부과량(구역외 부과량이 있는 달만), 유수율 = 그 부과량 ÷ 진영3-7 공급량
 */
(function () {
    'use strict';

    const GROUPS = [
        { name: '진영현대화', total: '진영총괄', master: '진영3-7', outside: '구역외', blocks: ['진영3', '진영4', '진영5', '진영6', '진영7'], color: '#2563EB', period: { y: 2026, m: 7, n: 12 }, goal: 86.6, outsideCharge: ['진영3-7', '진영배수지'] },
        { name: '구산현대화', total: '구산총괄', blocks: ['구산2', '구산3', '구산4'], goal: 85, color: '#7C3AED' }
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
    // 구역외 부과량 → {v, block} (2만 이상은 25년 12월처럼 깨진 부과 자료라 버림)
    function outsideBilled(g, y, m) {
        for (const b of (g.outsideCharge || [g.outside])) { const v = billedOf(b, y, m); if (has(v)) return v < 20000 ? { v, block: b } : { v: null, block: '' }; }
        return { v: null, block: '' };
    }
    // 진영3-7(총괄 유량계)과 구역외: 같은 날짜에 3-7 과 소블록 5개가 모두 있는 날만 빼서 평균
    function masterMonth(g, y, m) {
        const ds = periodDates(y, m);
        const ms = [], mn = [], os = [], on = [];
        let ext = 0;   // 계측 자료에 없어 외부 자료(진영3-7 일단위 보고서, data/supply_extra.json)를 쓴 날
        ds.forEach(d => {
            const v = dayVal(d, g.master, 'totalSupply', 'source');
            const gf = window.SUPPLY_GAP_FILL && window.SUPPLY_GAP_FILL[d] && window.SUPPLY_GAP_FILL[d][g.master];
            if (v !== null && gf && gf.kind === 'ext') ext++;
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
        const master = { supply: avg(ms), billed: null, mnf: avg(mn), days: ms.length, total: ds.length, ext };
        const ob = outsideBilled(g, y, m);
        const outside = { supply: os.length ? os.reduce((s, x) => s + x, 0) / os.length : null, billed: ob.v, block: ob.block, mnf: on.length ? on.reduce((s, x) => s + x, 0) / on.length : null, days: os.length };
        return { master, outside };
    }

    // 표에 놓을 달 목록: period 가 있으면 그 사업 기간(예 2026.07 ~ 2027.06), 없으면 고른 연도 1월~12월
    function monthsOf(g, y) {
        const out = [];
        if (g.period) {
            for (let i = 0; i < g.period.n; i++) { const t = new Date(g.period.y, g.period.m - 1 + i, 1); out.push({ y: t.getFullYear(), m: t.getMonth() + 1 }); }
        } else {
            for (let m = 1; m <= 12; m++) out.push({ y, m });
        }
        return out;
    }
    const ymText = (x) => `${String(x.y).slice(2)}.${String(x.m).padStart(2, '0')}`;
    function periodText(g, y) {
        const l = monthsOf(g, y), a = l[0], b = l[l.length - 1];
        return g.period ? `사업 기간 ${a.y}.${String(a.m).padStart(2, '0')} ~ ${b.y}.${String(b.m).padStart(2, '0')}` : `${y}년`;
    }
    const colLabel = (g, x) => (g.period ? ymText(x) : `${x.m}월`);

    // 목표절감량(cut)·목표야간최소(goalMnf): 이미 목표를 넘었으면 cut 은 0 이하(화면 '달성'), 일부 소블록 부과량이 없는 달은 계산 안 함
    function addGoal(x, goal, supply, billed) {
        const t = goal / 100;
        x.cut = supply > 0 && billed > 0 && !x.part ? (t * supply - billed) / t / 24 : null;
        x.goalMnf = has(x.cut) && x.cut > 0 && has(x.mnf) && x.mnf > x.cut ? x.mnf - x.cut : null;
    }
    // 평균 칸 머리: 평균에 넣은 달 ('1~11월', '26.07~26.11', 중간에 빠진 달이 있으면 'N개월')
    function avgLabel(g, list, rows) {
        const ix = rows.avgIdx, a = list[ix[0]], b = list[ix[ix.length - 1]];
        if (rows.every(r => !has(r.avg.supply))) return '';
        const t = g.period ? (ix.length > 1 ? `${ymText(a)}~${ymText(b)}` : ymText(a)) : (ix.length > 1 ? `${a.m}~${b.m}월` : `${a.m}월`);
        return ix[ix.length - 1] - ix[0] + 1 === ix.length ? t : `${t} 중 ${ix.length}개월`;
    }
    // 유수율이 나온 가장 최근 달 (표 위 요약·그래프 목표선)
    function lastGoal(total) { return total.months.filter(x => has(x.cut)).pop() || null; }

    // 한 그룹의 표 자료: rows = [{ name, kind:'total'|'master'|'block'|'outside', months:[{supply,billed,yield,mnf,note}] }]
    function groupYear(g, y) { return groupRows(g, monthsOf(g, y)); }
    function groupRows(g, list) {
        const rows = [];
        const total = { name: g.total, kind: 'total', months: [] };
        const master = g.master ? { name: g.master, kind: 'master', months: [] } : null;
        const outside = g.master ? { name: g.outside, kind: 'outside', months: [] } : null;
        const blocks = g.blocks.map(b => ({ name: b, kind: 'block', months: [] }));
        list.forEach(({ y, m }) => {
            const subs = g.blocks.map(b => (g.over && g.over(b, y, m)) || blockMonth(b, y, m));      // over = 월간공정보고에서 사업소 값으로 바꾼 블록
            subs.forEach((s, i) => blocks[i].months.push({ ...s, yield: s.supply && s.billed ? s.billed / s.supply * 100 : null }));
            const sum = (k) => { const a = subs.map(s => s[k]).filter(has); return a.length ? a.reduce((s, x) => s + x, 0) : null; };
            const missing = subs.some(s => !has(s.supply)) && subs.some(s => has(s.supply));
            let tS = sum('supply'), tB = sum('billed'), tN = sum('mnf'), note = missing ? '일부 소블록 자료 없음' : '';
            if (g.master) {
                const mm = masterMonth(g, y, m);
                // 진영3-7 부과량 = 진영3~7 + 구역외 (구역외 부과량이 있고 소블록이 다 있는 달만)
                const subB = subs.every(s => has(s.billed)) ? sum('billed') : null;
                const mB = has(subB) && has(mm.outside.billed) && has(mm.master.supply) ? subB + mm.outside.billed : null;
                master.months.push({ ...mm.master, billed: mB, yield: mB && mm.master.supply > 0 ? mB / mm.master.supply * 100 : null, note: mm.master.days ? `${mm.master.days}/${mm.master.total}일 자료${mm.master.ext ? ` (그중 ${mm.master.ext}일은 일단위 보고서 값, 야간최소 없음)` : ''}${has(mB) ? ` · 부과량 = 진영3~7 + 구역외(${mm.outside.block})` : ''}` : '' });
                outside.months.push({ ...mm.outside, yield: mm.outside.supply > 0 && mm.outside.billed ? mm.outside.billed / mm.outside.supply * 100 : null, note: mm.outside.days ? `${mm.outside.days}일 비교${has(mm.outside.billed) ? ` · 부과량 = 부과자료 '${mm.outside.block}' 사용량` : ''}` : '' });
                if (has(mm.outside.supply)) {
                    // 3-7 자료가 있는 달: 진영3~7 + 구역외
                    tS = (tS || 0) + mm.outside.supply;
                    if (has(mm.outside.billed)) tB = (tB || 0) + mm.outside.billed;
                    if (has(mm.outside.mnf)) tN = (tN || 0) + mm.outside.mnf;
                    note = (note ? note + ' · ' : '') + '진영3~7 + 구역외';
                }
            }
            total.months.push({ supply: tS, billed: tB, mnf: tN, yield: tS > 0 && tB ? tB / tS * 100 : null, note, y, m, part: tB && subs.some(s => !has(s.billed)) });
        });
        rows.push(total);
        if (master) rows.push(master);
        blocks.forEach(r => rows.push(r));
        if (outside) rows.push(outside);
        // 평균(2026-12-24 사용자 요청): 공급량·부과량이 함께 있는 달만 = 부과량이 올라온 최신 달까지.
        //  공급량만 먼저 들어온 달(예: 12월)은 부과량이 올라올 때까지 공급량·야간최소 평균에도 넣지 않음
        const on = total.months.map(x => has(x.supply) && x.supply > 0 && has(x.billed) && !x.part);
        const use = on.some(Boolean) ? on : on.map(() => true);
        rows.avgIdx = use.map((v, i) => (v ? i : -1)).filter(i => i >= 0);
        rows.forEach(r => {
            const ms = r.months.filter((x, i) => use[i]);
            const a = (k) => avg(ms.map(x => x[k]));
            const paired = ms.filter(x => has(x.supply) && has(x.billed) && x.supply > 0);
            const pS = avg(paired.map(x => x.supply)), pB = avg(paired.map(x => x.billed));
            r.avg = { supply: a('supply'), billed: a('billed'), mnf: a('mnf'), yield: pS && pB ? pB / pS * 100 : null };
            if (r === total && g.goal) { r.months.forEach(x => addGoal(x, g.goal, x.supply, x.billed)); addGoal(r.avg, g.goal, pS, pB); }
            r.avgN = { supply: ms.filter(x => has(x.supply)).length, billed: ms.filter(x => has(x.billed)).length, mnf: ms.filter(x => has(x.mnf)).length, yield: paired.length };
        });
        return rows;
    }


    // ───────────────────────── 월사용량 (2026-12-28 사용자 요청: 일평균 ↔ 월사용량 선택) ─────────────────────────
    //  월사용량 = 반올림 전 일평균 × 검침 기간 일수(전월 16일 ~ 당월 15일). 부과량은 부과자료의 그 달 사용량과 같음.
    //  계측이 빠진 날도 일평균으로 채운 셈이라 유수율은 일평균과 같음. 검침 기간이 아직 안 끝난 달은 자료가 있는 날까지만(표에 *)
    const UNIT_KEY = 'mm_unit_v1';
    let unit = 'day'; try { if (localStorage.getItem(UNIT_KEY) === 'month') unit = 'month'; } catch (e) {}
    const isMonth = () => unit === 'month';
    const val = (x, k) => (isMonth() && (k === 'supply' || k === 'billed') ? x[k === 'supply' ? 'tS' : 'tB'] : x[k]);
    function addMonthly(g, list, rows) {
        const ds = allDates(), end = ds[ds.length - 1] || '', by = (k) => rows.find(r => r.kind === k), T = by('total'), M = by('master'), O = by('outside'), B = rows.filter(r => r.kind === 'block');
        const add = (L) => { const a = L.filter(has); return a.length ? a.reduce((s, x) => s + x, 0) : null; };
        list.forEach(({ y, m }, i) => {
            const P = periodDates(y, m), n = P.length, up = P.filter(d => d <= end).length;
            const set = (x, s, b) => { const k = has(b) ? n : up; x.tS = has(s) ? s * k : null; x.tB = has(b) ? b * n : null; x.days = k; x.open = k < n && has(s) ? P[k - 1] : ''; };
            const raw = B.map(r => {
                const x = r.months[i], c = typeof computeDynamicYieldSeries === 'function' ? computeDynamicYieldSeries(r.name, [{ label: `${String(y).slice(2)}년 ${m}월` }]) : null;
                const pick = (v, w) => (has(v) && has(w) && Math.abs(v - w) <= 0.51 ? v : w);      // 표에 적힌 일평균과 같은 값일 때만 반올림 전 값을 씀
                const o = { s: pick(c && c.rawSupply[0], x.supply), b: pick(c && c.rawBilled[0], x.billed) }; set(x, o.s, o.b); return o;
            });
            const s = add(raw.map(o => o.s)), b = add(raw.map(o => o.b)), out = O && O.months[i];
            if (out) set(out, out.supply, out.billed);
            if (M) { const x = M.months[i]; set(x, x.supply, has(x.billed) ? b + out.billed : null); }
            const on = out && has(out.supply); set(T.months[i], on ? (s || 0) + out.supply : s, on && has(out.billed) ? (b || 0) + out.billed : b);
        });
        rows.forEach(r => {
            const ms = rows.avgIdx.map(i => r.months[i]); r.sum = {};
            ['tS', 'tB'].forEach(k => { r.sum[k] = add(ms.map(x => x[k])); r.avg[k] = avg(ms.map(x => x[k])); });
        });
        return rows;
    }

    // ───────────────────────── 블록 공급량 그래프 창 (2026-12-21 사용자 요청) ─────────────────────────
    //  표의 블록 칸을 누르면 작은 창(#mmChartWin)이 떠서 일공급량(막대) + 야간최소(선) 그래프.
    //  기간은 1.공급량 분석과 따로(창 안 시작·끝 날짜, 빠른 단추). 창은 끌어 옮기고 오른쪽 아래를 끌어 크기 조절,
    //  위치·크기·기간은 localStorage mm_chart_v1. 총괄 줄은 소블록(+ 구역외)을 쌓은 막대, 진영3-7 은 소블록 합 점선을 함께.
    //  그래프 모양·라벨은 1.공급량 분석 그래프와 같게(2026-12-21 사용자 요청), 창은 머리 끌기 이동 + 네 변·모서리 끌기 크기 조절
    const CW_KEY = 'mm_chart_v1';
    const PAL = ['#2563EB', '#16A34A', '#F59E0B', '#DB2777', '#7C3AED', '#0891B2', '#EA580C'];
    let cw = null, cwChart = null, cwSel = null;
    const cwOpt = (() => { try { return JSON.parse(localStorage.getItem(CW_KEY)) || {}; } catch (e) { return {}; } })();
    const cwSave = () => { try { localStorage.setItem(CW_KEY, JSON.stringify(cwOpt)); } catch (e) {} };
    function allDates() { return Object.keys((window.GlobalWaterData && window.GlobalWaterData.supplyData) || {}).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort(); }
    const ymd = (t) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    function dateRange(a, b) { const out = []; for (let t = new Date(a + 'T00:00:00'), e = new Date(b + 'T00:00:00'); t <= e; t.setDate(t.getDate() + 1)) out.push(ymd(t)); return out; }
    // 한 줄의 하루 값: { parts:[{name, v}], total, mnf, cmp(진영3-7 의 소블록 합) }
    function dayRow(g, sel, d) {
        const sub = (k) => { const a = g.blocks.map(b => dayVal(d, b, k)); return a.every(has) ? a : null; };
        if (sel.kind === 'block') return { total: dayVal(d, sel.name, 'totalSupply'), mnf: dayVal(d, sel.name, 'nightMin') };
        const sv = sub('totalSupply'), sn = sub('nightMin');
        const ssum = sv && sv.reduce((s, x) => s + x, 0), nsum = sn && sn.reduce((s, x) => s + x, 0);
        const mv = g.master ? dayVal(d, g.master, 'totalSupply', 'source') : null, mn = g.master ? dayVal(d, g.master, 'nightMin', 'source') : null;
        if (sel.kind === 'master') return { total: mv, mnf: mn, cmp: ssum };
        if (sel.kind === 'outside') return { total: has(mv) && has(ssum) ? mv - ssum : null, mnf: has(mn) && has(nsum) ? mn - nsum : null };
        // 총괄: 소블록 쌓기 + 구역외(진영3-7 이 있는 날)
        const parts = g.blocks.map((b, i) => ({ name: b, v: sv ? sv[i] : null }));
        let total = ssum, mnf = nsum;
        if (g.master) {
            const ov = has(mv) && has(ssum) ? mv - ssum : null;
            parts.push({ name: g.outside, v: ov });
            if (has(ov)) total = ssum + ov;
            if (has(mn) && has(nsum)) mnf = mn;
        }
        return { parts, total, mnf };
    }
    function ensureWin() {
        if (cw) return cw;
        cw = document.createElement('div');
        cw.id = 'mmChartWin';
        cw.className = 'mm-cw';
        cw.innerHTML = `<div class="mm-cw-head"><i class="fa-solid fa-chart-column"></i> <b class="mm-cw-title"></b><small class="mm-cw-sub"></small>
                <button type="button" class="mm-cw-col" title="그래프 배경·라벨 색"><i class="fa-solid fa-palette"></i></button>
                <button type="button" class="mm-cw-png" title="그래프 그림으로 저장"><i class="fa-solid fa-image"></i></button>
                <button type="button" class="mm-cw-x" title="닫기 (Esc)"><i class="fa-solid fa-xmark"></i></button></div>
            <div class="mm-cw-bar">
                <input type="date" class="mm-cw-s"> ~ <input type="date" class="mm-cw-e">
                <span class="mm-cw-q"><button type="button" data-q="30">30일</button><button type="button" data-q="90">90일</button><button type="button" data-q="365">1년</button><button type="button" data-q="period">사업 기간</button><button type="button" data-q="all">전체</button></span>
                <label class="mm-cw-chk"><input type="checkbox" class="mm-cw-mnf"> 야간최소</label>
            </div>
            <div class="mm-cw-stat"></div>
            <div class="mm-cw-body"><div class="chart-viewport-box mm-cw-vp"><div class="chart-inner-canvas-container mm-cw-inner"><canvas></canvas><div class="target-nmf-external-label" style="display:none"></div></div></div><div class="mm-cw-msg"></div></div>
            ${['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map(d => `<div class="mm-cw-rz mm-cw-rz-${d}" data-d="${d}"></div>`).join('')}`;
        const g0 = cwOpt.geo;
        if (g0 && g0.w) Object.assign(cw.style, { left: Math.min(g0.x, innerWidth - 120) + 'px', top: Math.min(Math.max(0, g0.y), innerHeight - 60) + 'px', width: g0.w + 'px', height: g0.h + 'px' });
        cw.querySelector('.mm-cw-mnf').checked = cwOpt.mnf !== false;
        cw.querySelector('.mm-cw-x').onclick = closeWin;
        cw.querySelector('.mm-cw-col').onclick = (ev) => window.ChartStyle.open(ev.currentTarget);
        cw.querySelector('.mm-cw-png').onclick = (ev) => {
            if (!cwChart) return;
            window.ChartStyle.savePng(ev.currentTarget, { canvas: () => cwChart && cwChart.canvas, name: () => (cwSel ? cwSel.name : ''), file: () => `공급량_${cwSel ? cwSel.name : ''}_${cwOpt.s}_${cwOpt.e}.png` });
        };
        const onDate = () => {
            let s = cw.querySelector('.mm-cw-s').value, e = cw.querySelector('.mm-cw-e').value;
            if (s && e && s > e) [s, e] = [e, s];
            cwOpt.s = s; cwOpt.e = e; cwOpt.q = ''; cwSave(); draw();
        };
        cw.querySelector('.mm-cw-s').onchange = onDate;
        cw.querySelector('.mm-cw-e').onchange = onDate;
        cw.querySelector('.mm-cw-q').onclick = (ev) => { const b = ev.target.closest('[data-q]'); if (!b) return; quick(b.dataset.q); draw(); };
        cw.querySelector('.mm-cw-mnf').onchange = (ev) => { cwOpt.mnf = ev.target.checked; cwSave(); draw(); };
        // 머리를 끌어 옮기기 (버튼 제외)
        const head = cw.querySelector('.mm-cw-head');
        head.addEventListener('pointerdown', (ev) => {
            if (ev.button !== 0 || ev.target.closest('button')) return;
            const r = cw.getBoundingClientRect(), dx = ev.clientX - r.left, dy = ev.clientY - r.top;
            try { head.setPointerCapture(ev.pointerId); } catch (e) {}
            const mv = (e) => { cw.style.left = Math.max(-r.width + 80, Math.min(innerWidth - 80, e.clientX - dx)) + 'px'; cw.style.top = Math.max(0, Math.min(innerHeight - 40, e.clientY - dy)) + 'px'; cw.style.right = 'auto'; };
            const up = () => { head.removeEventListener('pointermove', mv); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up); saveGeo(); };
            head.addEventListener('pointermove', mv); head.addEventListener('pointerup', up); head.addEventListener('pointercancel', up);
        });
        // 네 변·네 모서리를 끌어 크기 조절
        cw.querySelectorAll('.mm-cw-rz').forEach(h => h.addEventListener('pointerdown', (ev) => {
            if (ev.button !== 0) return;
            ev.preventDefault(); ev.stopPropagation();
            const d = h.dataset.d, r0 = cw.getBoundingClientRect(), x0 = ev.clientX, y0 = ev.clientY;
            const MW = 360, MH = 280;
            try { h.setPointerCapture(ev.pointerId); } catch (e) {}
            cw.classList.add('mm-cw-sizing');
            const mv = (e) => {
                const dx = e.clientX - x0, dy = e.clientY - y0;
                let { left, top, width, height } = { left: r0.left, top: r0.top, width: r0.width, height: r0.height };
                if (d.includes('e')) width = Math.max(MW, Math.min(innerWidth - left, r0.width + dx));
                if (d.includes('s')) height = Math.max(MH, Math.min(innerHeight - top, r0.height + dy));
                if (d.includes('w')) { width = Math.max(MW, r0.width - dx); left = Math.max(0, r0.right - width); width = r0.right - left; }
                if (d.includes('n')) { height = Math.max(MH, r0.height - dy); top = Math.max(0, r0.bottom - height); height = r0.bottom - top; }
                Object.assign(cw.style, { left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px', right: 'auto' });
            };
            const up = () => { cw.classList.remove('mm-cw-sizing'); h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); saveGeo(); };
            h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
        }));
        head.addEventListener('dblclick', (ev) => { if (ev.target.closest('button')) return; cw.removeAttribute('style'); delete cwOpt.geo; cwSave(); if (cwChart) cwChart.resize(); });
        // 크기 조절(CSS resize) 뒤 그래프 맞춤·저장
        if (window.ResizeObserver) { let t = 0; new ResizeObserver(() => {
            if (!cw.getClientRects().length || !cw.clientWidth) return;   // 다른 탭으로 가 숨을 때는 건너뜀
            if (stale) { redraw(); return; }
            const vp = cw.querySelector('.mm-cw-vp'), inner = cw.querySelector('.mm-cw-inner');
            if (cwChart && vp && inner) { inner.style.width = Math.max(vp.clientWidth - 10, cwChart.data.labels.length * 36) + 'px'; cwChart.resize(); }
            clearTimeout(t); t = setTimeout(saveGeo, 300);
        }).observe(cw); }
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && cw && cw.classList.contains('open') && cw.getClientRects().length && !document.querySelector('.cs-pop') && !(e.target && e.target.closest && e.target.closest('input, textarea, select'))) { closeWin(); e.stopPropagation(); } }, true);
        document.addEventListener('libs-ready', () => { if (cw && cw.classList.contains('open')) draw(); });
        return cw;
    }
    function saveGeo() {
        if (!cw || !cw.classList.contains('open') || !cw.style.left) return;
        const r = cw.getBoundingClientRect();
        cwOpt.geo = { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; cwSave();
    }
    function closeWin() { if (!cw) return; if (window.ChartStyle) window.ChartStyle.close(); document.querySelectorAll('td.mm-cw-on').forEach(td => td.classList.remove('mm-cw-on')); cw.classList.remove('open'); if (cwChart) { cwChart.destroy(); cwChart = null; } }
    function quick(q) {
        const ds = allDates(); if (!ds.length) return;
        const last = ds[ds.length - 1];
        let s = ds[0], e = last;
        if (q === 'period') {
            const g = cwSel && GROUPS[cwSel.g];
            const l = g && g.period ? monthsOf(g, year) : null;
            if (l) { const a = l[0], b = l[l.length - 1]; s = ymd(new Date(a.y, a.m - 2, 16)); e = ymd(new Date(b.y, b.m - 1, 15)); if (e > last) e = last; }
            else if (cwSel && !g) {   // 유수율 리포트: 표에 보이는 시작 월 ~ 종료 월의 검침 기간
                const ml = YIELD_REPORT_MONTHS.slice(currentYieldStartIdx, currentYieldEndIdx + 1).map(x => /(\d+)년\s+(\d+)월/.exec(x.label)).filter(Boolean), a = ml[0], b = ml[ml.length - 1];
                if (a) { s = ymd(new Date(2000 + +a[1], a[2] - 2, 16)); e = ymd(new Date(2000 + +b[1], b[2] - 1, 15)); if (s < ds[0]) s = ds[0]; if (e > last) e = last; }
            }
            else { s = `${year}-01-01`; e = `${year}-12-31`; if (e > last) e = last; }
        } else if (q !== 'all') {
            const t = new Date(last + 'T00:00:00'); t.setDate(t.getDate() - (+q - 1)); s = ymd(t);
            if (s < ds[0]) s = ds[0];
        }
        cwOpt.s = s; cwOpt.e = e; cwOpt.q = q; cwSave();
    }
    // 유수율 리포트에서 블록 하나 (현대화 묶음과 상관없음)
    function openBlock(name, host) { show({ g: null, name, kind: 'block' }, host); }
    function openChart(gi, name, kind) { show({ g: gi, name, kind }, 'sectionDashModern'); }
    const isOpen = () => !!(cw && cwSel && cw.classList.contains('open'));
    // 창을 열어 둔 채 리포트에서 다른 블록을 고르면 따라감
    function follow(name, host) { if (isOpen() && cw.parentNode === $(host) && cwSel.name !== name) openBlock(name, host); }
    // 색·밤낮모드를 바꿨을 때 (보던 날짜 그대로)
    let stale = false;   // 다른 탭에 숨어 있는 동안 색이 바뀜 → 다시 보일 때 그림
    function redraw() { if (!isOpen()) return; if (!cw.getClientRects().length) { stale = true; return; } const vp = cw.querySelector('.mm-cw-vp'), x = vp.scrollLeft; draw(); vp.scrollLeft = x; }
    function show(sel, host) {
        ensureWin();
        // 그 탭의 칸 안에 붙여 다른 탭·화면으로 가면 함께 숨고, 돌아오면 그대로 보임 (position: fixed)
        const h = $(host) || document.body;
        if (cw.parentNode !== h) h.appendChild(cw);
        const { g: gi, name } = cwSel = sel;
        if (!cwOpt.s || !cwOpt.e || cwOpt.q) quick(cwOpt.q || '90');   // 빠른 단추로 고른 기간은 새 자료에 맞춰 다시 계산
        cw.classList.add('open');
        // 저장된 위치·크기가 지금 화면보다 크거나 밖이면 안으로 (PC 에서 옮긴 창을 휴대폰에서 열 때 등)
        if (cw.style.left) {
            const r = cw.getBoundingClientRect();
            const w = Math.min(r.width, innerWidth - 8), h = Math.min(r.height, innerHeight - 8);
            Object.assign(cw.style, { width: w + 'px', height: h + 'px', left: Math.max(4, Math.min(r.left, innerWidth - w - 4)) + 'px', top: Math.max(4, Math.min(r.top, innerHeight - h - 4)) + 'px' });
        }
        document.querySelectorAll('td.mm-cw-on').forEach(td => td.classList.remove('mm-cw-on'));
        const td = document.querySelector(gi === null ? `#yieldMatrixBody td.col-block[data-block="${CSS.escape(name)}"]` : `#mmTables td.col-block[data-mm-g="${gi}"][data-mm-r="${CSS.escape(name)}"]`);
        if (td) td.classList.add('mm-cw-on');
        draw();
    }
    function draw() {
        if (!cw || !cwSel) return;
        stale = false;
        const g = GROUPS[cwSel.g] || { name: typeof getBlockRegion === 'function' ? getBlockRegion(cwSel.name) : '', blocks: [cwSel.name] }, sel = cwSel, one = cwSel.g === null;
        const sub = { total: g.master ? `${g.blocks.join('+')} + ${g.outside}` : g.blocks.join(' + '), master: '총괄 유량계 (점선 = 소블록 합)', outside: `${g.master} − 소블록 합`, block: g.name }[sel.kind];
        cw.querySelector('.mm-cw-title').textContent = sel.name;
        cw.querySelector('.mm-cw-sub').textContent = sub;
        cw.querySelector('.mm-cw-s').value = cwOpt.s || ''; cw.querySelector('.mm-cw-e').value = cwOpt.e || '';
        cw.querySelectorAll('.mm-cw-q [data-q]').forEach(b => { b.classList.toggle('on', b.dataset.q === cwOpt.q); if (b.dataset.q !== 'period') return; b.textContent = one ? '조회 기간' : '사업 기간'; b.title = one ? '표에 보이는 시작 월 ~ 종료 월 (검침 기간 기준)' : g.period ? '이 사업 기간(검침 기간 기준)' : `${year}년`; });
        const msg = cw.querySelector('.mm-cw-msg'), stat = cw.querySelector('.mm-cw-stat'), tl = cw.querySelector('.target-nmf-external-label');
        if (typeof Chart === 'undefined') { msg.textContent = '그래프 도구를 불러오는 중입니다…'; return; }
        if (typeof ChartDataLabels !== 'undefined') { try { Chart.register(ChartDataLabels); } catch (e) {} }
        const dates = cwOpt.s && cwOpt.e ? dateRange(cwOpt.s, cwOpt.e) : [];
        if (dates.length > 1200) dates.splice(0, dates.length - 1200);
        const rows = dates.map(d => dayRow(g, sel, d));
        const vals = rows.map(r => r.total).filter(has), mns = rows.map(r => r.mnf).filter(has);
        msg.textContent = vals.length ? '' : '고른 기간에 공급량 자료가 없습니다.';
        const av = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
        const f0 = (v) => (has(v) ? Math.round(v).toLocaleString() : '-'), f1 = (v) => (has(v) ? v.toFixed(1) : '-');
        stat.innerHTML = `<span>기간 <b>${dates.length}</b>일 · 자료 <b>${vals.length}</b>일</span><span>평균 공급량 <b>${f0(av(vals))}</b> m³/일</span><span>최대 ${f0(vals.length ? Math.max(...vals) : null)} · 최소 ${f0(vals.length ? Math.min(...vals) : null)}</span><span>평균 야간최소 <b>${f1(av(mns))}</b> m³/h${mns.length < vals.length ? ` <small>(${mns.length}일)</small>` : ''}</span>`;

        // ── 1.공급량 분석 그래프(app.js renderSupplyAnalyticsChart)와 같은 양식 ──
        //  일공급량 = 파란 막대(막대 안 아래쪽 흰 숫자), 야간최소유량 = 빨간 선(점 위 빨간 숫자), x = 날짜(45도), 점당 36px 넓히고 옆으로 넘김,
        //  누수 수리일 빨간 점선 + '수리', 소블록은 목표야간최소유량 연두 점선 + 오른쪽 위 글상자
        const cs = window.ChartStyle.get();   // 배경·라벨 색 (js/chartStyle.js, 보는 사람이 고름)
        const vp = cw.querySelector('.mm-cw-vp'), inner = cw.querySelector('.mm-cw-inner');
        inner.style.width = Math.max((vp.clientWidth || 500) - 10, dates.length * 36) + 'px';
        vp.style.background = cs.bg;
        const BAR = 'rgba(37, 99, 235, 0.70)', BAR_B = '#2563EB';
        const STACK = ['rgba(37, 99, 235, 0.70)', 'rgba(22, 163, 74, 0.70)', 'rgba(245, 158, 11, 0.75)', 'rgba(219, 39, 119, 0.70)', 'rgba(124, 58, 237, 0.70)', 'rgba(8, 145, 178, 0.70)'];
        const barLabel = (get) => ({ display: true, color: cs.num, anchor: 'start', align: 'top', offset: 6, font: { weight: 'bold', size: 10 }, formatter: (v, c) => { const x = get(c.dataIndex); return has(x) && x > 0 ? Math.round(x).toLocaleString() : ''; } });
        const ds = [];
        if (sel.kind === 'total') {
            const first = rows.find(r => r.parts) || { parts: [] };
            first.parts.forEach((p, i) => ds.push({
                label: p.name, data: rows.map(r => (r.parts && has(r.parts[i].v) ? Math.round(r.parts[i].v) : null)),
                backgroundColor: p.name === g.outside ? 'rgba(249, 115, 22, 0.80)' : STACK[i % STACK.length], borderColor: p.name === g.outside ? '#EA580C' : 'rgba(255,255,255,0.6)', borderWidth: 1,
                stack: 's', yAxisID: 'y', order: 2,
                // 쌓은 막대는 맨 아래 칸에 합계만 흰 숫자로 (공급량 그래프와 같은 자리)
                datalabels: i === 0 ? barLabel(k => rows[k].total) : { display: false }
            }));
        } else {
            const neg = sel.kind === 'outside';
            ds.push({
                label: neg ? '구역외 공급량' : '일공급량', data: rows.map(r => (has(r.total) ? Math.round(r.total) : null)),
                backgroundColor: rows.map(r => (r.total < 0 ? 'rgba(220, 38, 38, 0.75)' : BAR)), borderColor: rows.map(r => (r.total < 0 ? '#DC2626' : BAR_B)), borderWidth: 1.2,
                yAxisID: 'y', order: 2, datalabels: barLabel(k => rows[k].total)
            });
            if (sel.kind === 'master') ds.push({ type: 'line', label: '소블록 합', data: rows.map(r => (has(r.cmp) ? Math.round(r.cmp) : null)), borderColor: '#64748B', backgroundColor: '#64748B', borderDash: [6, 4], borderWidth: 2, pointRadius: 0, fill: false, yAxisID: 'y', order: 1, datalabels: { display: false } });
        }
        const showN = cwOpt.mnf !== false && mns.length > 0;
        if (showN) ds.push({
            label: '야간최소유량', type: 'line', data: rows.map(r => (has(r.mnf) ? +r.mnf.toFixed(1) : null)),
            borderColor: cs.mnf, backgroundColor: cs.mnf, borderWidth: 2, pointRadius: 4, pointHoverRadius: 6, fill: false, yAxisID: 'y1', order: 0,
            datalabels: { display: true, color: cs.lab, anchor: 'end', align: 'top', offset: 8, font: { weight: 'bold', size: 11 }, formatter: v => (typeof v === 'number' && v > 0 ? v.toFixed(1) : '') }
        });
        // 누수 수리일: 소블록은 그 블록, 총괄은 소블록 모두(이름 함께)
        const ann = {};
        // 누수 대장의 블록 이름은 한림직결1·진례직결·대동5처럼 리포트 이름과 다름
        const repBlocks = sel.kind !== 'block' ? g.blocks : [sel.name, ...({ '진례(직결)': ['진례직결'], '명동산단(중블록)': ['명동산단'], '대동5+6': ['대동5', '대동6'] }[sel.name] || [/^한림[1-5]$/.test(sel.name) ? sel.name.replace('한림', '한림직결') : /^칠산서부[1-3]$/.test(sel.name) ? sel.name.replace('칠산서부', '칠산') : ''])].filter(Boolean);
        const rep = (window.GlobalWaterData && window.GlobalWaterData.repairData) || {};
        const byDay = {};
        repBlocks.forEach(b => (rep[b] || []).forEach(r => { const d = String(r).trim().replace(/\//g, '-'); if (dates.includes(d)) (byDay[d] = byDay[d] || []).push(b); }));
        Object.keys(byDay).forEach((d, i) => {
            ann['rep' + i] = { type: 'line', xMin: d, xMax: d, borderColor: '#FF3B30', borderWidth: 2, borderDash: [5, 5],
                label: { display: true, content: sel.kind === 'block' ? '수리' : `수리 ${[...new Set(byDay[d])].join('·')}`, position: 'start', yAdjust: -8, backgroundColor: 'rgba(255, 59, 48, 0.95)', color: '#FFFFFF', font: { size: 10, weight: 'bold' }, padding: { top: 3, bottom: 3, left: 6, right: 6 }, borderRadius: 3 } };
        });
        let tN = null;
        if (sel.kind === 'block' && showN && typeof window.getTargetNightMin === 'function') {
            try { const t = window.getTargetNightMin(sel.name, dates); if (t && typeof t.tNmf === 'number' && t.tNmf > 0) tN = t.tNmf; } catch (e) {}
        }
        // 총괄: 현대화관리 목표(통합유수율)로 가장 최근 달에서 계산한 목표야간최소
        let tNote = '';
        if (sel.kind === 'total' && showN && g.goal) {
            const x = lastGoal(groupYear(g, year)[0]);
            if (x && x.goalMnf) { tN = x.goalMnf; tNote = ` (통합유수율 ${g.goal}% · ${ymText(x)} 기준)`; }
        }
        if (tN !== null) ann.target = { type: 'line', yMin: tN, yMax: tN, yScaleID: 'y1', borderColor: '#39FF14', borderWidth: 2, borderDash: [6, 6] };
        tl.style.cssText = cs.target;
        tl.textContent = tN !== null ? `목표야간최소유량: ${tN.toFixed(1)} m³/h${tNote}` : '';
        tl.style.display = tN !== null ? 'block' : 'none';
        const stacked = sel.kind === 'total';
        if (cwChart) { cwChart.destroy(); cwChart = null; }
        cwChart = new Chart(cw.querySelector('canvas').getContext('2d'), {
            type: 'bar',
            plugins: [window.ChartStyle.plugin],
            data: { labels: dates, datasets: ds },
            options: {
                responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
                layout: { padding: { top: 40, bottom: 12, left: 8, right: 12 } },
                interaction: { mode: 'index', intersect: false },
                scales: {
                    y: { type: 'linear', display: true, position: 'left', stacked, title: { display: true, text: sel.kind === 'outside' ? '구역외 공급량' : '일공급량', color: cs.title, font: { size: 12, weight: 'bold' } },
                        grid: { color: cs.grid }, ticks: { color: cs.tick, font: { size: 10 }, callback: v => v.toLocaleString() }, grace: '15%' },
                    y1: { type: 'linear', display: showN, position: 'right', title: { display: true, text: '야간최소유량', color: cs.mnf, font: { size: 12, weight: 'bold' } },
                        grid: { drawOnChartArea: false }, ticks: { color: cs.mnf, font: { size: 10 } }, grace: '20%' },
                    x: { stacked, grid: { color: cs.xgrid }, ticks: { color: cs.xtick, font: { size: 10, weight: '600' }, maxRotation: 45, minRotation: 45 } }
                },
                plugins: {
                    legend: { display: true, position: 'top', labels: { boxWidth: 14, padding: 18, font: { size: 11, weight: 'bold' }, color: cs.legend } },
                    datalabels: { display: true },
                    annotation: { annotations: ann },
                    tooltip: {
                        backgroundColor: 'rgba(15, 23, 42, 0.92)', titleFont: { size: 12, weight: 'bold' }, bodyFont: { size: 11 }, padding: 10, cornerRadius: 8,
                        callbacks: {
                            title: items => `${sel.name} (${dates[items[0].dataIndex]})`,
                            label: item => {
                                const v = item.raw;
                                if (!has(v)) return '';
                                if (item.dataset.yAxisID === 'y1') return ` 야간최소유량: ${v.toFixed(1)} m³/h`;
                                return ` ${item.dataset.label}: ${Math.round(v).toLocaleString()} m³/일`;
                            },
                            footer: items => { if (!stacked) return ''; const r = rows[items[0].dataIndex]; return has(r.total) ? `합계 ${Math.round(r.total).toLocaleString()} m³/일` : ''; }
                        }
                    }
                }
            }
        });
        // 처음엔 가장 최근 날짜가 보이게 오른쪽 끝으로
        vp.scrollLeft = vp.scrollWidth;
    }

    // ───────────────────────── 화면 ─────────────────────────
    function fmt(v, k) {
        if (!has(v)) return '<span class="val-dash">-</span>';
        if (k === 'yield') return v.toFixed(1) + '%';
        if (k === 'cut') return v > 0 ? v.toFixed(1) : '<span class="mm-goal-ok">달성</span>';
        if (k === 'mnf' || k === 'goalMnf') return v.toFixed(1);
        return Math.round(v).toLocaleString();
    }
    function rowsHtml(r, gi) {
        const isTotal = r.kind === 'total';
        const mo = isMonth(), lab = { supply: mo ? '공급량 (월합계)' : '공급량 (적산차)', billed: mo ? '부과량 (월사용량)' : '부과량 (일평균)', yield: isTotal ? '통합유수율 (%)' : '유수율 (%)', mnf: '야간최소 (평균)', cut: '목표절감량', goalMnf: '목표야간최소' };
        const cls = { supply: 'val-supply', billed: 'val-billed', yield: 'val-yield', mnf: 'val-mnf', cut: 'mm-goal-cut', goalMnf: 'mm-goal-mnf' };
        const goal = isTotal && GROUPS[gi].goal;
        const keys = ['supply', 'billed', 'yield', 'mnf', ...(goal ? ['cut', 'goalMnf'] : [])];
        // 칸 설명: 목표절감량은 하루 양도, 목표야간최소는 계산식
        const day = (x, k) => (mo && has(val(x, k)) ? `일평균 ${Math.round(x[k]).toLocaleString()} × ${x.days}일${x.open && k === 'supply' ? ` (${+x.open.slice(5, 7)}/${+x.open.slice(8)}까지, 검침 기간이 아직 안 끝남)` : ''}` : '');
        const tip = (x, k, j) => (j === 0 ? [day(x, k), x.note].filter(Boolean).join(' · ') : k === 'billed' ? day(x, k) : k === 'cut' && has(x.cut) ? (x.cut > 0 ? `하루 ${Math.round(x.cut * 24).toLocaleString()} m³ 줄이면 통합유수율 ${goal}%` : `통합유수율 ${goal}% 이상`) : k === 'goalMnf' && has(x.goalMnf) ? `야간최소 ${x.mnf.toFixed(1)} − 목표절감량 ${x.cut.toFixed(1)}` : '');
        const sub = r.kind === 'master' ? '<small>총괄 유량계</small>' : r.kind === 'outside' ? '<small>3-7 − 소블록 합<br>부과 = 직접 사용</small>' : '';
        return keys.map((k, j) => `<tr class="mm-${r.kind}-row ${j === keys.length - 1 ? 'block-row-last' : ''} ${j > 3 ? 'mm-goal-row' : ''}">
            ${j === 0 ? `<td rowspan="${keys.length}" class="col-block mm-${r.kind}-block mm-cw-cell" data-mm-g="${gi}" data-mm-r="${esc(r.name)}" data-mm-k="${r.kind}" title="눌러서 ${esc(r.name)} 일공급량 그래프 보기">${esc(r.name)}${sub ? '<br>' + sub : ''}</td>` : ''}
            <td class="col-type"${j > 3 ? ' title="m³/h"' : mo && j < 2 ? ' title="m³/월"' : ''}>${lab[k]}</td>
            ${r.months.map(x => `<td class="${cls[k]} ${x.supply < 0 && k === 'supply' ? 'mm-neg' : ''}" ${tip(x, k, j) ? `title="${esc(tip(x, k, j))}"` : ''}>${fmt(val(x, k), k)}${mo && j === 0 && x.open ? '<sup class="mm-partial">*</sup>' : ''}${j === 0 && x.note && r.kind === 'total' && /없음/.test(x.note) ? '<sup class="mm-partial">*</sup>' : ''}</td>`).join('')}
            <td class="${cls[k]} mm-avg" title="${j > 3 ? '평균 공급량·부과량으로 계산' : `값이 있는 ${r.avgN[k]}개월 평균`}">${fmt(val(r.avg, k), k)}</td>${mo ? `<td class="${cls[k]} mm-avg mm-sum">${j < 2 ? fmt(r.sum[j ? 'tB' : 'tS'], k) : ''}</td>` : ''}</tr>`).join('');
    }
    // 표 위 목표 요약: 유수율이 나온 가장 최근 달
    function goalHtml(g, total) {
        if (!g.goal) return '';
        const x = lastGoal(total), f = (v) => v.toFixed(1);
        const chip = (t, v, c) => `<span class="mm-goal-chip ${c || ''}">${t} <b>${v}</b></span>`;
        const out = [chip('목표 통합유수율', `${g.goal}%`)];
        if (!x) out.push('<span class="mm-goal-chip">부과량 자료가 있는 달이 없습니다</span>');
        else {
            const ok = x.cut <= 0;
            out.push(chip(`${ymText(x)} 통합유수율`, `${f(x.yield)}%`, ok ? 'ok' : 'ng') + `<small>${ok ? '목표 달성' : `목표까지 ${f(g.goal - x.yield)}%p`}</small>`);
            if (!ok) {
                out.push(chip('목표절감량', `${f(x.cut)} m³/h`, 'ng') + `<small>하루 ${Math.round(x.cut * 24).toLocaleString()} m³</small>`);
                if (has(x.goalMnf)) out.push(chip('목표야간최소', `${f(x.goalMnf)} m³/h`) + `<small>${ymText(x)} 야간최소 ${f(x.mnf)}</small>`);
            }
        }
        return `<div class="mm-goal">${out.map(t => `<span class="mm-goal-it">${t}</span>`).join('')}</div>`;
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
        box.innerHTML = GROUPS.map((g, gi) => {
            const list = monthsOf(g, year), rows = groupRows(g, list);
            if (isMonth()) addMonthly(g, list, rows);
            return `<div class="mm-group">
                <h4 class="mm-group-title" style="--c:${g.color}"><i class="fa-solid fa-city"></i> ${esc(g.name)} <small>${g.period ? `<b class="mm-period">${periodText(g, year)}</b> · ` : `${year}년 · `}${g.master ? `${esc(g.total)} = 진영3-7 자료가 있는 달은 진영3~7 + 구역외, 없는 달은 진영3~7 합` : `${esc(g.total)} = ${g.blocks.map(esc).join(' + ')}`}</small></h4>
                ${goalHtml(g, rows[0])}
                <div class="yield-table-viewport mm-viewport">
                    <table class="yield-matrix-table mm-table">
                        <thead><tr><th class="th-block">블록명</th><th class="th-type">데이터 구분</th>${list.map(x => `<th>${colLabel(g, x)}</th>`).join('')}<th class="mm-avg" title="공급량과 부과량이 함께 있는 달의 평균 (부과량이 올라온 최신 달까지)">${isMonth() ? '월평균' : '평균'}<small>${avgLabel(g, list, rows)}</small></th>${isMonth() ? `<th class="mm-avg mm-sum" title="월평균에 넣은 달의 합계">합계<small>${avgLabel(g, list, rows)}</small></th>` : ''}</tr></thead>
                        <tbody>${rows.map(r => rowsHtml(r, gi)).join('')}</tbody>
                    </table>
                </div></div>`;
        }).join('');
        const note = document.querySelector('#sectionDashModern .mm-filter-note');
        if (note) note.textContent = GROUPS.map(g => g.period ? `${g.name}: ${periodText(g, year).replace('사업 기간 ', '')} (연도 선택과 무관)` : `${g.name}: ${year}년 1월~12월`).join(' · ') + ' · 평균 = 부과량이 올라온 최신 달까지' + (isMonth() ? ' · 월사용량(m³/월) = 일평균 × 검침 기간 일수(전월 16일~당월 15일)' : '');
        document.querySelectorAll('#mmUnit [data-u]').forEach(b => { const on = b.dataset.u === unit; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
        if (isOpen() && cwSel.g !== null) {   // 다시 그린 표에도 고른 칸 표시, 새 자료면 그래프도 맞춤
            const td = box.querySelector(`td.col-block[data-mm-g="${cwSel.g}"][data-mm-r="${CSS.escape(cwSel.name)}"]`);
            if (td) td.classList.add('mm-cw-on');
            if (cwOpt.q) quick(cwOpt.q);
            draw();
        }
        console.debug(`[ModernManage] ${year}년 계산 ${Math.round(performance.now() - t0)}ms`);
    }

    // 엑셀: 3.유수율 리포트와 같은 양식(js/blockExcel.js), 현대화 사업마다 시트 하나 (2026-12-24 사용자 요청)
    function exportXlsx() {
        window.BlockExcel.run(() => {
            let wb = null;
            GROUPS.forEach(g => { wb = window.BlockExcel._build(sheetOf(g), wb); });
            return wb;
        }, `김해시_현대화관리_${year}년${isMonth() ? '_월사용량' : ''}.xlsx`, $('mmExport'));
    }
    function sheetOf(g) {
        const list = monthsOf(g, year), rows = groupRows(g, list), f = (v) => v.toFixed(1), mo = isMonth();
        if (mo) addMonthly(g, list, rows);
        const label = (x) => `${String(x.y).slice(2)}년 ${x.m}월`, avgT = avgLabel(g, list, rows);
        const num = (v, k) => (!has(v) ? null : k === 'cut' && v <= 0 ? '달성' : k === 'yield' ? Math.round(v * 10) / 1000 : v);
        const items = [
            { k: 'supply', name: mo ? '공급량 (m³/월)' : '공급량 (m³/일)', fmt: '#,##0' },
            { k: 'billed', name: mo ? '부과량 (m³/월)' : '부과량 (m³/일)', fmt: '#,##0' },
            { k: 'yield', name: '유수율 (%)', fmt: '0.0%', color: 'FF1F4E9E', bold: true },
            { k: 'mnf', name: '야간최소 (m³/h)', fmt: '#,##0.0', color: 'FFC00000' }
        ];
        const goalItems = [...items.map(x => (x.k === 'yield' ? { ...x, name: '통합유수율 (%)' } : x)),
            { k: 'cut', name: '목표절감량 (m³/h)', fmt: '#,##0.0', color: 'FFC2410C', bold: true },
            { k: 'goalMnf', name: '목표야간최소 (m³/h)', fmt: '#,##0.0', color: 'FF15803D', bold: true }];
        const x = lastGoal(rows[0]);
        const info = [`기간: ${label(list[0])} ~ ${label(list[list.length - 1])}`, `목표 통합유수율: ${g.goal}%`];
        if (x) info.push(x.cut > 0 ? `${label(x)} ${f(x.yield)}% → 목표절감량 ${f(x.cut)} m³/h${has(x.goalMnf) ? `, 목표야간최소 ${f(x.goalMnf)} m³/h` : ''}` : `${label(x)} ${f(x.yield)}% (목표 달성)`);
        info.push('평균: 부과량이 올라온 최신 달까지');
        if (mo) { info.push('월사용량 = 일평균 × 검침 기간 일수'); const o = rows[0].months.findIndex(q => q.open); if (o >= 0) info.push(`${label(list[o])} 공급량은 ${rows[0].months[o].open}까지`); }
        return {
            sheet: g.name, title: `김해시 ${g.name} 유수율`, info: info.join('   |   '),
            cols: [...list.map(label), (mo ? '월평균' : '평균') + (avgT ? ` (${avgT})` : ''), ...(mo ? ['합계' + (avgT ? ` (${avgT})` : '')] : [])], last: { fill: 'FFFFF8E1', width: 26, n: mo ? 2 : 1 }, items,
            blocks: rows.map(r => {
                const it = r.kind === 'total' ? goalItems : items;
                return { name: r.kind === 'master' ? `${r.name}\n(총괄 유량계)` : r.kind === 'outside' ? `${r.name}\n(3-7 − 소블록 합)` : r.name, items: it, rows: it.map(t => [...r.months.map(m => num(val(m, t.k), t.k)), num(val(r.avg, t.k), t.k), ...(mo ? [t.k === 'supply' ? num(r.sum.tS) : t.k === 'billed' ? num(r.sum.tB) : null] : [])]) };
            })
        };
    }

    function init() {
        const sel = $('mmYear');
        if (sel) sel.addEventListener('change', () => { year = parseInt(sel.value, 10); render(); });
        const un = $('mmUnit');
        if (un) un.addEventListener('click', (e) => { const b = e.target.closest('[data-u]'); if (!b || b.dataset.u === unit) return; unit = b.dataset.u; try { localStorage.setItem(UNIT_KEY, unit); } catch (q) {} const L = [...document.querySelectorAll('#mmTables .mm-viewport')].map(v => v.scrollLeft); render(); document.querySelectorAll('#mmTables .mm-viewport').forEach((v, i) => { v.scrollLeft = L[i] || 0; }); });
        const box = $('mmTables');
        if (box) box.addEventListener('click', (e) => { const td = e.target.closest('td.mm-cw-cell'); if (td) openChart(+td.dataset.mmG, td.dataset.mmR, td.dataset.mmK); });
        const x = $('mmExport');
        if (x) x.addEventListener('click', exportXlsx);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.ModernManage = { render, outsideBilled, GROUPS, groupYear, groupRows, monthsOf, avgLabel, addGoal, openChart, openBlock, follow, redraw, closeChart: closeWin, setYear: (y) => { year = y; render(); } };
})();
