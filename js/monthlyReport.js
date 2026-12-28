/**
 * 11. 월간공정보고 (2026-12-23 사용자 요청)
 *  - 폴더를 지정하면(예: '26년12월(11월 공정보고)') 지난달 한글 보고서를 바탕으로 그 달 보고서를 만들어 그 폴더에 저장.
 *  - 유수율 뒷부분은 2.유수율분석과 같은 계산식(computeDynamicYieldSeries)으로 채우고, 계획·수행 내용은 화면에서 직접 고침.
 *  - 한글 파일 읽기·쓰기는 js/hwpDoc.js. 보고서 내용은 클라우드·공개 저장소로 나가지 않고 이 PC 폴더에만 저장됨.
 *  - 사업소 엑셀(권역별 유수율 정리)의 블록별 값과 프로그램 값이 다르면 보고서 옆에 메모(2026-12-24 사용자 요청): [엑셀 값]/[프로그램 값]을 고르거나 칸을 직접 고침. 메모는 화면에만 있고 한글 파일에는 들어가지 않음
 *  - 누수수리 대장 엑셀을 고르면 그 달(달력 월) 탐사일시 = 누수탐사, 수리일자 = 누수수리 입회 건수·블록명을 권역별로 추진내역에 넣음
 *  - 현대화블록(진영) 표는 26.07부터 현대화관리와 같은 값(일평균), 진영총괄은 빼고 진영3-7 에 목표
 *  - 전월 칸은 다시 계산하지 않고 지난달 보고서에 적힌 값을 그대로 옮김(이미 낸 보고서와 어긋나지 않게).
 */
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);
    const p2 = (n) => String(n).padStart(2, '0');
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const sq = (s) => String(s == null ? '' : s).replace(/\s+/g, '');
    const num = (s) => { const t = sq(s).replace(/,/g, '').replace(/%$/, ''); return /^-?\d+(\.\d+)?$/.test(t) ? +t : null; };
    const dec = (s) => { const m = sq(s).match(/\.(\d+)/); return m ? m[1].length : 0; };
    const fmt = (v, d) => (v == null || !isFinite(v) ? '-' : (+v.toFixed(d)).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
    const step = (y, m, n) => { const d = new Date(y, m - 1 + n, 1); return { y: d.getFullYear(), m: d.getMonth() + 1 }; };
    const SQ = '\uDB80\uDFDA';                 // 한글 '󰏚' (화면에는 ▣ 로 보임)
    const REG = ['명동', '삼계', '덕산'];
    const NO_SUM = ['명동산단'];                // 보고서 권역 합계에 넣지 않는 블록 (26년 8~10월 보고서와 맞춰 확인)

    // ─────────────────────────── 채우기 ───────────────────────────
    const memo = new Map(); let memoSrc = [];
    const OV = new Map();                       // 사업소 엑셀 값으로 바꾼 블록: '블록|년-월' → {s,b,y,rs,rb}
    const val = (b, y, m) => { const x = OV.get(`${b}|${y}-${m}`), o = prog(b, y, m); return x ? { ...o, ...x, est: null } : o; };
    /** 사업소 엑셀의 그 달 블록 값 (없으면 null) */
    function xlOf(P, b, y, m) {
        const q = P && P.y === y && P.blk && (P.blk[b] || P.blk[b.replace(/[()]/g, '')]), v = q && q[m]; if (!v) return null;
        return { s: Math.round(v[0]), b: Math.round(v[1]), y: +(v[1] / v[0] * 100).toFixed(1), rs: v[0], rb: v[1] };
    }
    function prog(b, y, m) {
        const g = window.GlobalWaterData || {}, src = [g.supplyData, g.chargeData, window.SUPPLY_GAP_FILL, window.__supplyDataVer, window.__supplyReviewVer];
        if (src.some((x, i) => x !== memoSrc[i])) { memo.clear(); memoSrc = src; }
        const k = b + y + '-' + m; if (memo.has(k)) return memo.get(k);
        const s = computeDynamicYieldSeries(b === '명동산단' ? '명동산단(중블록)' : b === '진례직결' ? '진례(직결)' : b, [{ key: `${y}-${p2(m)}`, label: `${y % 100}년 ${m}월` }]);
        const o = s ? { s: s.supply[0], b: s.billed[0], y: s.yield[0], m: s.mnf[0], rs: s.rawSupply[0], rb: s.rawBilled[0], n: s.supplyDays[0] } : { s: null, b: null, y: null, m: null };
        // 공급량 자료가 한 달 내내 없으면(통신 이상 등) 마지막으로 들어온 7일 평균을 씀 = 보고서에서 쓰던 방식. 그대로 비우면 합계 유수율이 부풀려짐
        if (o.s == null && o.b != null && window.getNetFlow) {
            const S7 = [], M7 = []; let to = '';
            for (let i = 1; i <= 90 && S7.length < 7; i++) {
                const d = new Date(Date.UTC(y, m - 2, 16 - i)).toISOString().slice(0, 10), v = getNetFlow(d, b, 'totalSupply', true, 'net'), q = getNetFlow(d, b, 'nightMin', true, 'net');
                if (typeof v === 'number' && v > 0 && v < 20000 && !(window.SupplyReview && SupplyReview.excluded(b, d))) { S7.push(v); to = to || d; if (typeof q === 'number' && q > 0 && q < 10000) M7.push(q); }
            }
            const av = (a) => a.reduce((p, q) => p + q, 0) / a.length;
            if (S7.length) { o.rs = av(S7); o.s = Math.round(o.rs); o.y = +(o.b / o.s * 100).toFixed(1); o.m = M7.length ? +av(M7).toFixed(1) : null; o.est = to; }
        }
        memo.set(k, o); return o;
    }
    /** 보고서가 몇 월 것인지: 표지 '월간공정보고서(10월)' + 작성 연월 '2026. 11' */
    function docYM(D) {
        const f = D.flow(); let m = null, y = null;
        for (const x of f.slice(0, 40)) {
            for (const t of x.tables) t.cells.forEach((c) => { const q = sq(c.paras.map(HwpDoc.textOf).join('')).match(/보고서?\((\d{1,2})월\)/); if (q && !m) m = +q[1]; });
            const q = HwpDoc.textOf(x.p).trim().match(/^(20\d\d)\s*\.\s*(\d{1,2})\.?$/); if (q && !y) y = [+q[1], +q[2]];
        }
        if (!m) return null;
        const wy = y ? y[0] : new Date().getFullYear(), wm = y ? y[1] : m + 1;
        return { y: m > wm ? wy - 1 : wy, m };
    }

    const hm = (t, c) => { const g = String((t && t.get(0, c)) || '').match(/(\d{1,2})\s*월/); return g ? +g[1] : null; };          // 머리 칸에 적힌 달
    const find3 = (T) => T.find((t) => t.cols === 6 && t.rows === 17 && sq(t.get(1, 0)) === '총괄' && !/초기/.test(t.get(0, 2)));
    /** 표지는 이 달인데 표가 어긋난 파일: 'late' = 표가 아직 지난달 것(지난달 파일의 표지만 바꾼 것), 'broke' = 최근 3개월 표에 가운데 달이 빠짐(8·9·11월) */
    function stateOf(D, y, m) {
        const f = docYM(D), t = find3(D.tables()); if (!t || !f || f.y !== y || f.m !== m) return '';
        const p = step(y, m, -1).m, h = [2, 3, 4].map((c) => hm(t, c)); if (h.some((v) => v == null)) return '';
        return h[2] === p ? 'late' : h[2] === m && (h[1] !== p || h[0] !== step(y, m, -2).m) ? 'broke' : '';
    }
    /** 지난달 보고서의 값: 최근 3개월 표(달·줄) · 계통별 유수율(블록·권역) · 구산(줄) */
    function prevOf(u, m) {
        let D = null; try { D = u && HwpDoc.open(u); } catch (e) { /* 없으면 엑셀·프로그램 값 */ } if (!D) return null;
        const T = D.tables(), t = find3(T), g = T.find((q) => q.cols === 6 && q.rows === 17 && /초기/.test(q.get(0, 2) || '')), y = {}; let z = null;
        T.filter((q) => q.cols === 8 && sq(q.get(0, 2)) === '소블록').forEach((q) => { for (let r = 1; r < q.rows; r++) { const a = q.get(r, 0); if (a) z = REG.find((w) => a.includes(w)) || z; y[sq(q.get(r, 2)) || '권역' + z] = q.get(r, 6); } });
        return { three: (k, r) => { const c = t ? [2, 3, 4].find((i) => hm(t, i) === k) : 0; return c ? t.get(r, c) : null; }, yield: (b) => y[b], gu: (r) => (g ? g.get(r, 4) : null) };
    }

    function build(D, y, m, ctx) {
        const from = docYM(D), mark = new Map(), note = [], pv = step(y, m, -1), p2v = step(y, m, -2), nx = step(y, m, 1);
        if (!from) throw new Error('월간공정보고 한글 파일이 아닌 것 같습니다 (표지에서 \'월간공정보고서(○월)\'을 찾지 못함)');
        const st = stateOf(D, y, m), P0 = st ? prevOf(ctx.prev, pv.m) : null, plan0 = D.tables().find((t) => t.cols === 4 && /추진\s*현황/.test(t.get(0, 1) || ''));
        // 표지만 이 달로 바꾼 지난달 파일은 지난달 파일로 봄 (추진내역 제목까지 이 달로 고쳤으면 글·수행 수량은 그대로 두고 유수율 표만 옮김)
        const moved0 = st === 'late' && hm(plan0, 1) === pv.m; if (moved0) { from.y = pv.y; from.m = pv.m; }
        const same = from.y === y && from.m === m, next = from.y === pv.y && from.m === pv.m, redo = !same || !!st;
        const isOld = (t, c) => (st === 'late' ? hm(t, c) !== m : hm(t, c) === pv.m);       // 이 표의 이번 달 칸이 아직 지난달 값인지 (머리 칸 달을 잘못 적은 보고서도 있음)
        /** 전월 칸: 표의 이번 달 칸이 지난달 것이면 그것을 옮김 → 지난달 보고서 → 엑셀·프로그램 값 */
        const last = (t, r, c, other, calc) => { if (st ? isOld(t, c) : next) return t.get(r, c); const v = P0 && other(P0); return v != null && num(v) != null ? v : calc(); };
        const old1 = (b, q) => ({ ...val(b, q.y, q.m), ...(st && !OV.has(`${b}|${q.y}-${q.m}`) ? xlOf(ctx.plant, b, q.y, q.m) || {} : {}) });
        const keep = ctx.keep, mine = (n) => keep && keep.get(n) === 'user' && (mark.set(n, 'user'), true);      // 직접 고친 칸은 그대로
        const put = (t, r, c, s, how) => { if (!t.cell(r, c) || mine(t.cell(r, c).lh)) return; t.set(r, c, s); mark.set(t.cell(r, c).lh, how || 'auto'); };
        const para = (p, s, how) => { if (mine(p)) return; if (HwpDoc.setText(p, s) || how === 'check') mark.set(p, how || 'auto'); };
        if (!same || ctx.black) D.unred();                 // 빨간 글자는 모두 검정으로, 크게 변한 블록만 끝에서 다시 빨강
        const T = D.tables(), F = () => D.flow(), M = p2(m) + '월';
        const like = (t, r, c, v, d) => fmt(v, num(t.get(r, c)) != null ? dec(t.get(r, c)) : d);
        const gap = new Set();
        const V = (b, q, k) => { const o = val(b, q.y, q.m); if (q === cur && o[k] == null) gap.add(b); return o[k]; };
        const cur = { y, m };

        // 표지·제목의 달
        T.slice(0, 3).forEach((t) => t.cells.forEach((c) => { const s = t.get(c.r, c.c); if (/보\s*고\s*서?\s*\(\d{1,2}월\)/.test(s)) put(t, c.r, c.c, s.replace(/\(\d{1,2}월\)/, `(${m}월)`)); }));
        for (const x of F()) {
            const s = HwpDoc.textOf(x.p); if (!s.trim()) continue;
            if (/^\s*20\d\d\s*\.\s*\d{1,2}\s*$/.test(s)) para(x.p, `${nx.y}. ${p2(nx.m)}`);
            else if (/\d{1,2}월\s*과업수행결과/.test(s)) para(x.p, s.replace(/\d{1,2}월(\s*과업수행결과)/, `${M}$1`));
            else if (/유량및수압\s*:/.test(s)) para(x.p, s.replace(/\d\d\.\d\d\.\d\d\s*~\s*\d\d\.\d\d\.\d\d/, `${pv.y % 100}.${p2(pv.m)}.16 ~ ${y % 100}.${p2(m)}.15`));
            else if (/20\d\d년 김해시 상수도 유수율 현황/.test(s)) para(x.p, s.replace(/20\d\d년/, `${y}년`));
        }

        // 공정율
        const rate = T.find((t) => t.cols === 4 && sq(t.get(0, 1)) === '전월(%)');
        if (rate && !same) { [1, 2, 3].forEach((r) => { put(rate, r, 1, next ? rate.get(r, 2) : ''); put(rate, r, 2, '', 'check'); }); }
        if (rate) calcRate(rate, put);

        // 과업수행결과
        const work = T.find((t) => sq(t.get(0, 0)) === '구분' && sq(t.get(0, 2)) === '수량' && sq(t.get(0, 4)) === '금월');
        if (work) {
            for (let r = 1; r < work.rows; r++) {
                if (num(work.get(r, 2)) == null || (!sq(work.get(r, 5)) && !sq(work.get(r, 6)))) continue;
                if (!same) { put(work, r, 3, next ? work.get(r, 5) : ''); put(work, r, 4, '-', 'check'); }
                calcWork(work, r, put);
            }
        }

        // 추진내역: 지난달 '진행 계획'을 이번 달 '추진 현황'으로 옮겨 두고 직접 고침
        const plan = T.find((t) => t.cols === 4 && /추진\s*현황/.test(t.get(0, 1) || ''));
        if (plan && !same) {
            const to = (s, a, b) => s.replace(new RegExp(`(^|\\D)0?${a}월`, 'g'), `$1${p2(b)}월`);
            put(plan, 0, 1, `${M} 과업 추진 현황`); put(plan, 0, 2, `${p2(nx.m)}월 과업 진행 계획`);
            for (let r = 1; r < plan.rows; r++) { const s = plan.get(r, 2); if (s == null) continue; const was = step(from.y, from.m, 1).m; put(plan, r, 1, to(s, was, m), 'check'); put(plan, r, 2, to(s, was, nx.m), 'check'); }
        }

        if (plan && !same && ctx.leak) leakText(D, ctx.leak, y, m, mark, note);
        if (ctx.work) applyWork(D, ctx.work, m, put, note, { text: !same, leak: ctx.leak && leakOf(ctx.leak, y, m) });

        // 정수장별 유수율 (회사 엑셀 '전체유수율')
        const plant = T.find((t) => t.cols === 9 && /정수생산량/.test(t.get(0, 2) || ''));
        if (plant) {
            const row = (k) => { for (let r = 3; r < plant.rows; r++) if (parseInt(plant.get(r, 1), 10) === k) return r; return -1; };
            if (m === 1 && !same) note.push('새해 1월 보고서입니다. 정수장별 유수율 표의 지난해 줄은 한글에서 지워 주세요');
            const fix = [];
            for (let k = 1; k <= m && m > 1; k++) {
                let r = row(k);
                if (r < 0 && k > 1) { r = plant.rows; plant.addRow(plant.rows - 1); put(plant, r, 1, `${p2(k)}월`); put(plant, r, 8, `${p2(k - 1)}/16~${p2(k)}/15`); for (let c = 2; c < 8; c++) put(plant, r, c, '-', 'check'); }
                const x = ctx.plant && ctx.plant.y === y && ctx.plant.row[k];
                if (x) for (let c = 2; c < 8; c++) { const s = c < 4 ? fmt(x[c - 2], 0) : fmt(x[c - 2], 1); if (sq(plant.get(r, c)) !== s) { if (k < m && num(plant.get(r, c)) != null && num(plant.get(r, c)) !== num(s)) fix.push(`${k}월 ${['정수생산량', '사용수량', '유수율 전체', '유수율 삼계', '유수율 명동', '유수율 덕산'][c - 2]} ${plant.get(r, c)} → ${s}`); put(plant, r, c, s); } }
            }
            if (fix.length) note.push(`지난 보고서와 엑셀이 달라 엑셀 값으로 바꾼 곳: ${fix.join(', ')}`);
            const x = ctx.plant && ctx.plant.y === y && ctx.plant.sum(m);
            for (let c = 2; c < 8; c++) { if (x) put(plant, 2, c, c < 4 ? fmt(x[c - 2], 0) : fmt(x[c - 2], 1)); else if (!same) mark.set(plant.cell(2, c).lh, 'check'); }
            if (x) put(plant, 2, 8, `01월~${M}`);
        }

        // 계통별 유수율 표에서 블록 목록(권역·기준·목표)을 읽고 이번 달 칸을 채움
        const list = [], byName = {}, yt = T.filter((t) => t.cols === 8 && sq(t.get(0, 2)) === '소블록'), regRow = [];
        yt.forEach((t) => {
            let z = null; const A = [];                      // 머리 칸을 바꾸기 전에 전월 값을 먼저 읽음
            if (redo) for (let r = 1; r < t.rows; r++) { const b = sq(t.get(r, 2)); A[r] = b ? last(t, r, 6, (p) => p.yield(b), () => fmt(old1(b, pv).y, 1)) : null; }
            t.own = st ? isOld(t, 6) : next;
            put(t, 0, 5, `유수율(%)\n(${p2(pv.m)}월)`); put(t, 0, 6, `유수율(%)\n(${M})`);
            for (let r = 1; r < t.rows; r++) {
                const a = t.get(r, 0); if (a) z = REG.find((q) => a.includes(q)) || z;
                const b = sq(t.get(r, 2));
                if (!b) { regRow.push([t, r, z]); continue; }
                const std = t.get(r, 3), tg = sq(t.get(r, 4)), g = tg.match(/^(\d+(?:\.\d+)?)/);
                const o = { b, z, std, tg: g ? (+g[1]).toFixed(1) : '' }; list.push(o); byName[b] = o;
                if (redo) put(t, r, 5, A[r]);
                put(t, r, 6, fmt(V(b, cur, 'y'), 1), val(b, y, m).est ? 'check' : 'auto');
            }
        });
        if (!list.length) throw new Error('보고서에서 계통별 유수율 표를 찾지 못했습니다');
        const sums = {};
        const reg = (z, q) => {
            const k = z + q.y + q.m; if (sums[k]) return sums[k];
            const o = { s: 0, b: 0, m: 0 };
            (z === '총괄' ? REG.map((w) => reg(w, q)) : list.filter((x) => x.z === z && !NO_SUM.includes(x.b)).map((x) => (q === cur ? val(x.b, q.y, q.m) : old1(x.b, q)))).forEach((v) => { ['s', 'b', 'm'].forEach((f) => { o[f] += v[f] || 0; }); });
            ['s', 'b', 'm'].forEach((f) => { if (!o[f]) o[f] = null; });
            o.y = o.s && o.b ? o.b / o.s * 100 : null;
            return (sums[k] = o);
        };
        const KS = ['s', 'b', 'y', 'm'], D0 = { s: 0, b: 0, y: 1, m: 0 };

        // 과업대상지역 최근 3개월
        const three = find3(T);
        const before = {};
        if (three) {
            const qs = [p2v, pv, cur];
            const was = {}, H = [2, 3, 4].map((c) => hm(three, c)); for (let r = 1; r < 17; r++) was[r] = [2, 3, 4].map((c) => three.get(r, c));
            // 지난 두 달: 표에 그 달 칸이 있으면 그대로 옮김 → 지난달 보고서 → 엑셀·프로그램 값 (달 이름으로 맞추므로 가운데 달이 빠지지 않음)
            const got = (q, r, z, k) => { const i = H.indexOf(q.m); if (i >= 0 && num(was[r][i]) != null) return was[r][i]; const v = P0 && P0.three(q.m, r); return v != null && num(v) != null ? v : fmt(reg(z, q)[k], z === '덕산' && k === 'm' ? 1 : D0[k]); };
            qs.forEach((q, i) => { if (redo || i === 2) put(three, 0, 2 + i, `${q.m}월`); });
            ['총괄', ...REG].forEach((z, g) => KS.forEach((k, j) => {
                const r = 1 + g * 4 + j;
                if (redo) { put(three, r, 2, got(p2v, r, z, k)); put(three, r, 3, got(pv, r, z, k)); }
                put(three, r, 4, fmt(reg(z, cur)[k], z === '덕산' && k === 'm' ? 1 : D0[k]));
                (before[z] = before[z] || {})[k] = num(three.get(r, 3)); (before[z].old = before[z].old || {})[k] = num(three.get(r, 2)); (before[z].now = before[z].now || {})[k] = num(three.get(r, 4));
            }));
        }
        regRow.forEach(([t, r, z]) => { if (redo) { const v = P0 && P0.yield('권역' + z); put(t, r, 5, t.own ? t.get(r, 6) : v != null && num(v) != null ? v : fmt(reg(z, pv).y, 1)); } put(t, r, 6, fmt(reg(z, cur).y, 1)); });

        // 구산2·3·4
        const gu = T.find((t) => t.cols === 6 && t.rows === 17 && /초기/.test(t.get(0, 2) || ''));
        if (gu) {
            const bs = ['구산2', '구산3', '구산4'], tot = (q) => { const o = { s: 0, b: 0, m: 0 }; bs.forEach((b) => ['s', 'b', 'm'].forEach((k) => { o[k] += val(b, q.y, q.m)[k] || 0; })); o.y = o.s ? o.b / o.s * 100 : null; if (!o.b) { o.b = null; o.y = null; } if (!o.s) o.s = o.m = null; return o; };
            const G = Array.from({ length: 17 }, (_, r) => (redo && r ? last(gu, r, 4, (p) => p.gu(r), () => null) : null));
            if (redo) put(gu, 0, 3, `${pv.y % 100}.${p2(pv.m)}월`); put(gu, 0, 4, `${y % 100}.${M}`);
            ['총괄', ...bs].forEach((b, g) => KS.forEach((k, j) => {
                const r = 1 + g * 4 + j, d = k === 'y' || k === 'm' ? 1 : 0, f = (q) => (g ? val(b, q.y, q.m) : tot(q))[k];
                if (redo) put(gu, r, 3, G[r] != null ? G[r] : fmt(f(pv), d));
                put(gu, r, 4, fmt(f(cur), d));
            }));
            const w = tot(cur), x = F().find((q) => /목표절감량\(유수율\)/.test(HwpDoc.textOf(q.p)));
            if (x && w.s && w.b) { const s = HwpDoc.textOf(x.p), g = s.match(/\((\d+(?:\.\d+)?)%\)/); if (g) para(x.p, s.replace(/:\s*-?[\d.,]+/, `: ${fmt(save(+g[1], w.s, w.b), 0)}`)); }
        }

        // 현대화블록(진영): 26.07부터 현대화관리와 같은 값(일평균). 진영총괄은 빼고(진영3-7 이 통합 유량계) 진영3-7 에 목표를 넣음. 예전 양식이면 표를 바꿔 만듦
        const mod = T.find((t) => t.cols === 15 && /^\d\d\.\d\d월/.test(sq(t.get(0, 3)))), MM = window.ModernManage;
        if (mod && MM) {
            const g = { ...MM.GROUPS[0], over: (b, yy, mm) => { const o = OV.get(`${b}|${yy}-${mm}`); return o ? { supply: o.s, billed: o.b, mnf: prog(b, yy, mm).m } : null; } }, all = MM.monthsOf(g, y), k = all.findIndex((x) => x.y === y && x.m === m), ymt = (x) => `${x.y % 100}.${p2(x.m)}월`;
            if (k < 0) { if (y * 12 + m > all[0].y * 12 + all[0].m) note.push('현대화 사업 기간(26.07~27.06)이 지나 현대화블록 표를 채우지 않았습니다'); }
            else {
                const list = all.slice(0, k + 1), full = MM.groupRows(g, list), rows = full.slice(1), old = mod.rows !== 31 || sq(mod.get(0, 3)) !== ymt(all[0]), force = (r, c, v, how) => { if (!old && mine(mod.cell(r, c).lh)) return; mod.set(r, c, v); mark.set(mod.cell(r, c).lh, how || 'auto'); };
                const top = rows[0]; top.months.forEach((x) => MM.addGoal(x, g.goal, x.supply, x.billed)); MM.addGoal(top.avg, g.goal, top.avg.supply, top.avg.billed);
                { const a = top.months.filter((x, i) => full.avgIdx.includes(i) && x.goalMnf != null).map((x) => x.goalMnf); top.avg.goalMnf = a.length ? a.reduce((p, q) => p + q, 0) / a.length : null; }
                if (mod.rows === 35) for (let i = 0; i < 6; i++) mod.delRow(1);                       // 진영총괄 6줄
                if (mod.rows === 29) { mod.addRow(1); mod.addRow(1); }                                // 진영3-7 에 목표 두 줄
                if (mod.rows !== 1 + rows.length * 4 + 2) note.push('현대화블록 표의 줄 수가 달라 채우지 못했습니다. 한글에서 확인해 주세요');
                else {
                    const moved = [];
                    force(0, 2, `평균\n${shortAvg(MM.avgLabel(g, list, full))}`); all.forEach((x, i) => force(0, 3 + i, ymt(x)));
                    let r = 1;
                    rows.forEach((w, n) => {
                        force(r, 0, w.name);
                        const L = [['공급량(㎥/일)', 'supply', 0], ['부과량(㎥/일)', 'billed', 0], ['유수율(%)', 'yield', 1], ['야간최소유량(㎥/h)', 'mnf', 1]].concat(n ? [] : [['목표절감량(㎥/h)', 'cut', 1], ['목표야간최소(㎥/h)', 'goalMnf', 1]]);
                        L.forEach(([t, f, d]) => {
                            const tx = (x) => (f === 'cut' && x.cut != null && x.cut <= 0 ? '달성' : fmt(x[f], d));
                            force(r, 1, t); force(r, 2, tx(w.avg));
                            all.forEach((x, i) => { const v = i <= k ? tx(w.months[i]) : '', was = mod.get(r, 3 + i); if (!old && i < k && was !== v && num(was) != null) moved.push(`${w.name} ${ymt(x)}`); force(r, 3 + i, v, i === k && v === '-' && f !== 'goalMnf' ? 'check' : 'auto'); });
                            r++;
                        });
                    });
                    dressModern(D, mod);
                    if (moved.length) note.push(`현대화블록 표에서 지난 보고서와 값이 달라진 달: ${[...new Set(moved)].join(', ')}`);
                    if (rows[rows.length - 1].months[k].billed == null) note.push(`진영 구역외 부과량이 ${m}월 부과자료에 없습니다`);
                }
            }
        }

        // 중점관리 분류 (이번 달 유수율: 80~100 유지 / 100 초과 / 80 미만)
        list.forEach((o) => { const v = val(o.b, y, m); if (v.est) note.push(`${o.b}: ${m}월 공급량 자료가 없어 직전 7일 평균 ${fmt(v.s, 0)}㎥/일(${+v.est.slice(5, 7)}/${+v.est.slice(8)}까지)을 넣었습니다`); });
        const cls = (v) => (v == null ? null : v > 100 ? 1 : v >= 80 ? 0 : 2);
        const kind = T.find((t) => t.cols === 5 && t.rows === 13 && /급수계통/.test(t.get(0, 1) || ''));
        list.forEach((o) => { o.v = val(o.b, y, m); o.k = cls(o.v.y); if (o.v.y == null) gap.add(o.b); });
        if (kind) [0, 1, 2].forEach((g) => {
            const all = list.filter((o) => o.k === g);
            put(kind, 1 + g * 4, 2, String(all.length));
            REG.forEach((z, i) => { const L = all.filter((o) => o.z === z); put(kind, 2 + g * 4 + i, 2, L.length ? String(L.length) : '-'); put(kind, 2 + g * 4 + i, 3, L.length ? L.map((o) => (o.b === '진례(직결)' ? '진례직결' : o.b)).join(', ') : '-'); });
        });

        // 80% 미만 블록 표
        const low = T.filter((t) => t.cols === 10 && sq(t.get(0, 1)) === '소블록'), old = {};
        const zone = (t) => REG.find((z) => (t.get(1, 0) || '').includes(z));
        const own = {}; if (keep) low.forEach((t) => { for (let r = 1; r < t.rows; r++) for (let c = 2; c < 10; c++) { const n = t.cell(r, c).lh; if (keep.get(n) === 'user') { own[sq(t.get(r, 1)) + '|' + c] = t.get(r, c); keep.delete(n); } } });
        low.forEach((t) => { for (let r = 1; r < t.rows; r++) old[sq(t.get(r, 1))] = { std: t.get(r, 2), tg: t.get(r, 3), sv: t.get(r, 8) }; });
        // 순서는 지난 보고서대로, 새로 든 블록은 같은 이름 묶음(주촌3 → 주촌4) 안에서 번호 차례로
        const L2 = Object.keys(old).map((b) => byName[b]).filter((o) => o && o.k === 2), nm = (b) => { const g = b.match(/^(\D+)([\d-+]*)/) || [b, b, '']; return [g[1], parseFloat(g[2].replace('-', '.')) || 0]; };
        list.filter((o) => o.k === 2 && !L2.includes(o)).forEach((o) => {
            const [a, n] = nm(o.b), i = L2.findIndex((q) => q.z === o.z && nm(q.b)[0] === a && nm(q.b)[1] > n), last = L2.map((q) => q.z === o.z && nm(q.b)[0] === a).lastIndexOf(true);
            if (i >= 0) L2.splice(i, 0, o); else if (last >= 0) L2.splice(last + 1, 0, o); else { const k = L2.findIndex((q) => q.z === o.z && list.indexOf(q) > list.indexOf(o)); if (k >= 0) L2.splice(k, 0, o); else L2.push(o); }
        });
        L2.forEach((o) => {
            const w = old[o.b]; o.std2 = w && num(w.std) != null ? w.std : o.std; o.tg2 = w && num(w.tg) != null ? w.tg : o.tg;
            o.sv = (w && !sq(w.sv)) || num(o.tg2) == null || !o.v.s || !o.v.b ? null : save(num(o.tg2), o.v.s, o.v.b);     // 절감량이 비어 있던 블록(장유8)은 그대로 비움
        });
        const rank = L2.filter((o) => o.sv > 0).sort((a, b) => b.sv - a.sv).slice(0, 10); rank.forEach((o, i) => { o.rank = i + 1; });
        REG.forEach((z) => {
            const ts = low.filter((t) => zone(t) === z), L = L2.filter((o) => o.z === z); if (!ts.length) { if (L.length) note.push(`${z} 80% 미만 표를 찾지 못했습니다`); return; }
            let left = L.length;
            const want = ts.map((t, i) => { const n = i === ts.length - 1 ? Math.max(1, left) : Math.min(t.rows - 1, Math.max(1, left - (ts.length - 1 - i))); left -= n; return n; });
            let k = 0;
            ts.forEach((t, i) => {
                const d = [4, 5, 6, 7, 8].map((c) => dec(t.get(1, c)));
                while (t.rows - 1 < want[i]) t.addRow(t.rows - 1);
                while (t.rows - 1 > want[i]) t.delRow(t.rows - 1);
                put(t, 0, 4, `유수율\n(${M})`);
                for (let r = 1; r < t.rows; r++) {
                    const o = L[k++], how = o && o.v.est ? 'check' : 'auto'; if (!o) { for (let c = 1; c < 10; c++) put(t, r, c, ''); continue; }
                    [o.b, o.std2, o.tg2, fmt(o.v.y, 1), fmt(o.v.s, 0), fmt(o.v.b, 0), fmt(o.v.m, z === '덕산' ? 1 : d[3]), o.sv == null ? '' : fmt(o.sv, 1), o.rank ? `${o.rank}순위` : ''].forEach((s, c) => { const u = own[o.b + '|' + (c + 1)]; put(t, r, c + 1, u === undefined ? s : u, u === undefined ? how : 'user'); });
                }
            });
            const x = F().find((q) => new RegExp(`${z}정수장\\s*계통\\s*[-–]\\s*\\d+\\s*개소`).test(HwpDoc.textOf(q.p)));
            if (x) para(x.p, HwpDoc.textOf(x.p).replace(/\d+(\s*개소)/, `${L.length}$1`));
        });
        F().forEach((x) => { const s = HwpDoc.textOf(x.p), g = s.match(/^(\s*-\s*(명동|삼계|덕산)정수장\s*:\s*)/); if (g) para(x.p, g[1] + (rank.filter((o) => o.z === g[2]).sort((a, b) => list.indexOf(a) - list.indexOf(b)).map((o) => o.b).join(', ') || '-')); });

        // 현황분석 문장 초안
        if (three) {
            const f = F(), i = f.findIndex((x) => /현황분석\s*$/.test(HwpDoc.textOf(x.p))), L = [];
            for (let j = i + 1; i >= 0 && j < f.length && f[j].sec === f[i].sec && !f[j].tables.length && !HwpDoc.textOf(f[j].p).includes(SQ); j++) L.push(f[j].p);
            while (L.length && !HwpDoc.textOf(L[L.length - 1]).trim()) L.pop();
            const S = sentences([p2v, pv, cur], before, list, (b) => { const q = yt.map((t) => { for (let r = 1; r < t.rows; r++) if (sq(t.get(r, 2)) === b) return num(t.get(r, 5)); return undefined; }).find((v) => v !== undefined); return q; });
            if (L.length && !S) note.push(`${m}월 부과량이 없어 현황분석 문구를 새로 쓰지 못했습니다`);
            if (L.length && S && !(same && !ctx.refill)) D.setParas(f[i].sec, L, S).forEach((p) => mark.set(p, 'check'));
            else if (L.length && !S) L.forEach((p) => mark.set(p, 'check'));
        }
        if (st) note.push(`표지는 ${m}월인데 표가 ${st === 'late' ? `${pv.m}월 보고서 그대로여서` : `${pv.m}월이 빠져 있어서`} ${p2v.m}·${pv.m}·${m}월로 바로잡고, 다른 표의 전월(${pv.m}월) 칸도 다시 맞췄습니다${st === 'late' ? '' : ` (${pv.m}월 값: ${P0 ? '지난달 보고서' : ctx.plant && ctx.plant.y === pv.y ? '사업소 엑셀, 야간최소는 프로그램' : '프로그램. 지난달 보고서와 조금 다를 수 있습니다'})`}`);
        if (keep) keep.forEach((v, n) => { if (!mark.has(n)) mark.set(n, v); });
        paintYield(D);
        return { mark, note, gap: [...gap], from, same, next, rank, list };
    }
    // ── 색과 표 모양 ──
    let RED = 5; try { RED = +localStorage.getItem('mr_red_th_v1') || 5; } catch (e) { /* 없으면 5 */ }
    /** 계통별 유수율 표: 전월보다 RED %p 이상 오르거나 떨어진 블록의 전월·금월 유수율만 빨강 → 블록 수 */
    function paintYield(D) { return yieldRows(D).filter((x) => paintRow(D, x.t, x.r)).length; }
    function paintRow(D, t, r) { const a = num(t.get(r, 5)), b = num(t.get(r, 6)), on = !!sq(t.get(r, 2)) && a != null && b != null && Math.abs(b - a) >= RED - 1e-6; [5, 6].forEach((c) => { const x = t.cell(r, c); if (x) D.tint(x, on); }); return on; }
    /** '26.07~26.11 중 4개월' → '7~11월\n중 4개월' */
    const shortAvg = (s) => String(s || '-').replace(/\d\d\.0?(\d+)~\d\d\.0?(\d+)/, '$1~$2월').replace(/^\d\d\.0?(\d+)$/, '$1월').replace(/\s*중\s*/, '\n중 ');
    /** 현대화블록 표 모양: 테두리·음영·글꼴·줄 높이를 통일 (31줄이 가로 한 쪽에 들어가게 9pt) */
    function dressModern(D, t) {
        const K = 0, G = 0xA6A6A6, bold = [5, K], thin = [1, G], out = [6, K], base = D.shape(D.shapeOf(t.cell(1, 1)), { color: 0, bold: false, size: 900 }), strong = D.shape(base, { bold: true });
        for (const x of t.cells) {
            const first = x.r === 0 || x.c === 0 || /^공급량/.test(sq(t.get(x.r, 1))), end = x.r + x.rs === t.rows, next = end || /^공급량/.test(sq(t.get(x.r + x.rs, 1))), last = x.c + x.cs === t.cols, yr = /^유수율/.test(sq(t.get(x.r, 1))) && x.c > 0;
            const fill = x.r === 0 ? 0xD9D9D9 : x.c === 2 ? 0xF2F2F2 : x.c === 0 && x.r === 1 ? 0xF2F2F2 : null;
            t.style(x.r, x.c, D.border([x.c === 0 ? null : thin, last ? null : thin, x.r === 0 ? out : first ? bold : thin, end ? out : next ? bold : thin], fill), x.r === 0 || x.c === 0 || yr ? strong : base);
        }
        t.heights(Array.from({ length: t.rows }, (_, r) => (r ? 1190 : 2300)));
    }

    // ── 누수수리 대장 → 추진내역 '누수관리' 칸 ──
    const yieldRows = (D) => D.tables().filter((t) => t.cols === 8 && sq(t.get(0, 2)) === '소블록').flatMap((t) => { const L = []; let z = null; for (let r = 1; r < t.rows; r++) { const a = t.get(r, 0); if (a) z = REG.find((q) => a.includes(q)) || z; const b = sq(t.get(r, 2)); if (b) L.push({ t, r, b, z }); } return L; });
    function leakOf(K, y, m) {
        const on = (q) => q && q[0] === y && q[1] === m, a = K.rows.filter((x) => on(x.d)), z = K.rows.filter((x) => on(x.r)), n = {};
        a.forEach((x) => { n[x.st || '구분 없음'] = (n[x.st || '구분 없음'] || 0) + 1; });
        return { a, z, kinds: Object.entries(n).sort((p, q) => q[1] - p[1]).map(([k, v]) => `${k} ${v}`).join(' · ') };
    }
    /** 블록 → 계통(명동·삼계·덕산): 보고서 계통별 표 → 프로그램 권역 */
    function zoneOf(D) {
        const zone = {}; if (D) yieldRows(D).forEach((x) => { zone[x.b] = x.z; });
        return (b) => zone[b] || zone[b.replace(/직결$/, '(직결)')] || zone[b.replace(/직결(?=\d)/, '')] || REG.find((q) => String(typeof getBlockRegion === 'function' ? getBlockRegion(b) : '').startsWith(q)) || null;
    }
    function leakCell(D) { const t = D && D.tables().find((x) => x.cols === 4 && /추진\s*현황/.test(x.get(0, 1) || '')); for (let i = 1; t && i < t.rows; i++) if (sq(t.get(i, 0)) === '누수관리') return t.get(i, 1) || ''; return ''; }
    function leakText(D, K, y, m, mark, note) {
        const t = D.tables().find((x) => x.cols === 4 && /추진\s*현황/.test(x.get(0, 1) || '')); let r = -1;
        for (let i = 1; t && i < t.rows; i++) if (sq(t.get(i, 0)) === '누수관리') r = i;
        if (r < 0) { note.push("보고서에서 '누수관리' 칸을 찾지 못했습니다"); return false; }
        const { a, z } = leakOf(K, y, m); if (!a.length && !z.length) { note.push(`${K.name}에 ${y}년 ${m}월 적출·수리 자료가 없습니다`); return false; }
        const lost = new Set(), zo = zoneOf(D), of = (b) => zo(b) || (lost.add(b), null);
        const block = (L) => REG.concat(null).flatMap((q) => {
            const N = [...new Set(L.map((x) => x.b).filter(Boolean))].filter((b) => of(b) === q).sort((p, w) => p.localeCompare(w, 'ko', { numeric: true })), o = []; if (!N.length) return [];
            for (let i = 0; i < N.length; i += 4) o.push((i ? ' '.repeat(13) : ` - ${q ? q + '계통' : '계통 확인'}: `) + N.slice(i, i + 4).join(', ') + (i + 4 < N.length ? ',' : ''));
            return o;
        });
        let L = t.get(r, 1).split('\n').filter((x, i, w) => x.trim() || w.length > 1);
        const swap = (re, name, n, body) => {
            const i = L.findIndex((x) => re.test(x)); let j = i + 1; while (i >= 0 && j < L.length && !/^\s*•/.test(L[j])) j++;
            const h = `• ${name} (${n}건)`; if (i < 0) L.push(h, ...body); else L.splice(i, j - i, h, ...body);
        };
        swap(/^[•\s]*누수\s*탐사/, '누수탐사 및 확인조사', a.length, block(a)); swap(/^[•\s]*누수\s*수리/, '누수수리 입회', z.length, block(z));
        t.set(r, 1, L.join('\n')); mark.set(t.cell(r, 1).lh, 'auto');
        if (lost.size) note.push(`어느 계통인지 모르는 블록: ${[...lost].join(', ')}`);
        return true;
    }
    function readLeak(ab, name) {                           // 시트 범위가 100만 줄로 잡혀 있어 sheetRows 로 실제 줄만 읽음. 누수탐사 수리 대장.xlsm: 머리글에 탐사일시·구역번호·수리일자가 있는 시트
        const names = XLSX.read(ab, { type: 'array', bookSheets: true }).SheetNames, day = (v) => {
            if (typeof v === 'number' && v > 30000) { const d = XLSX.SSF.parse_date_code(v); return d ? [d.y, d.m] : null; }
            const g = String(v == null ? '' : v).match(/(\d{4}|\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]/); return g ? [+g[1] < 100 ? +g[1] + 2000 : +g[1], +g[2]] : null;
        };
        let best = null;
        for (const nm of names) {
            const wb = XLSX.read(ab, { type: 'array', sheets: nm, sheetRows: 20000 }), R = XLSX.utils.sheet_to_json(wb.Sheets[nm], { header: 1, raw: true, defval: null, blankrows: false });
            const h = R.slice(0, 15).findIndex((q) => q.some((c) => /^탐사일[시자]$/.test(sq(c))) && q.some((c) => sq(c) === '수리일자') && q.some((c) => /^(구역번호|블록명?|소블록)$/.test(sq(c)))); if (h < 0) continue;
            const at = (re) => R[h].findIndex((c) => re.test(sq(c))), cd = at(/^탐사일[시자]$/), cb = at(/^(구역번호|블록명?|소블록)$/), cr = at(/^수리일자$/), cs = at(/^오탐유무$|^상태$/), rows = [], bad = [];
            R.slice(h + 1).forEach((q) => { const b = sq(q[cb]); if (!b && !q[cd]) return; const d = day(q[cd]); if (!d) { bad.push(b); return; } rows.push({ d, r: day(q[cr]), b, st: cs < 0 ? '' : sq(q[cs]) }); });
            if (!best || rows.length > best.rows.length) best = { name, rows, bad: bad.length };
            if (rows.length > 20) break;
        }
        if (!best) throw new Error("'탐사일시·구역번호·수리일자' 칸이 있는 시트를 찾지 못했습니다. 누수탐사 수리 대장 엑셀을 골라 주세요");
        return best;
    }
    const save = (t, s, b) => (t / 100 * s - b) / (t / 100) / 24;
    const item = (s) => sq(s).replace(/^(\(\d+\)|\d+[).]|[가-힣][.)])/, '');
    const short = (v) => fmt(v, Math.abs(v - Math.round(v)) < 0.05 ? 0 : 1);
    function calcRate(t, put) { const a = num(t.get(3, 1)), b = num(t.get(2, 2)); if (a != null && b != null) put(t, 3, 2, fmt(a + b, 2)); }
    function calcWork(t, r, put) {
        const all = num(t.get(r, 2)), a = num(t.get(r, 3)) || 0, b = num(t.get(r, 4)) || 0, s = a + b;
        put(t, r, 5, s ? short(s) : '-'); if (all != null) put(t, r, 6, all - s > 0.04 ? short(all - s) : '-');
    }
    /** 현황분석 문구 초안: 지난 보고서들의 문장 틀(전월 대비 → 권역별 → 3개월 흐름과 할 일)에 표의 값을 넣음 */
    function sentences(qs, x, list, was) {
        const m = qs[2].m, z = x['총괄']; if (!z || z.y == null || !z.now || z.now.y == null || !z.s || !z.b || !z.m) return null;
        const pd = (a, b) => +(b - a).toFixed(1), pc = (a, b) => +((b - a) / a * 100).toFixed(1), n = z.now, dy = pd(z.y, n.y), ds = pc(z.s, n.s), db = pc(z.b, n.b), dm = pc(z.m, n.m), J = (L) => L.join('·');
        const ud = (d, u, w) => (d > 0 ? u : w), ab = (d) => Math.abs(d).toFixed(1);
        // 공급량·부과량: 같은 쪽으로 움직였으면 한 번에
        const sb = !ds || !db ? `공급량은 ${ds ? `${ab(ds)}% ${ud(ds, '증가', '감소')}` : '전월과 같은 수준'}, 부과량은 ${db ? `${ab(db)}% ${ud(db, '증가', '감소')}하였다` : '전월과 같은 수준이다'}` : ds > 0 === db > 0 ? `공급량은 ${ab(ds)}%, 부과량은 ${ab(db)}% ${ud(ds, '증가', '감소')}하였다` : `공급량은 ${ab(ds)}% ${ud(ds, '증가', '감소')}, 부과량은 ${ab(db)}% ${ud(db, '증가', '감소')}하였다`;
        const why = Math.abs(dy) < 0.3 || !ds || !db ? '' : ds > 0 !== db > 0 ? `공급량이 ${ud(ds, '늘고', '줄고')} 부과량이 ${ud(db, '늘어', '줄어')}` : dy < 0 ? (ds > 0 ? '공급량 증가폭이 부과량보다 커' : '부과량 감소폭이 공급량보다 커') : (ds > 0 ? '부과량 증가폭이 공급량보다 커' : '공급량 감소폭이 부과량보다 커');
        const a = `◦ ${m}월 과업대상지역 유수율은 ${n.y.toFixed(1)}%로 ${dy ? `전월 대비 ${ab(dy)}%p ${ud(dy, '상승', '하락')}하였으며` : '전월과 같으며'}, ${sb}. ${why ? `${why} 유수율이 ${ud(dy, '높아진', '낮아진')} 것으로 분석된다. ` : ''}야간최소유량은 ${fmt(z.m, 0)}㎥/h에서 ${fmt(n.m, 0)}㎥/h로 ${dm ? `${ab(dm)}% ${ud(dm, '증가', '감소')}하였다` : '비슷한 수준이다'}.`;
        // 권역별: 오른 곳 / 내린 곳으로 묶음
        const D = REG.map((q) => ({ q, y: x[q].y == null || x[q].now.y == null ? null : pd(x[q].y, x[q].now.y), m: x[q].m && x[q].now.m != null ? pc(x[q].m, x[q].now.m) : null }));
        const grp = (k, u, up, dn) => { const P = D.filter((o) => o[k] > 0), N = D.filter((o) => o[k] < 0), one = (L) => `${J(L.map((o) => o.q))}권역`, v = (L) => `${L.length > 1 ? '각각 ' : ''}${L.map((o) => ab(o[k]) + u).join(', ')}`; return !P.length && !N.length ? '전월과 같은 수준이다' : !P.length || !N.length ? `${one(P.length ? P : N)}에서 ${v(P.length ? P : N)} ${P.length ? up : dn}하였다` : P.length >= N.length ? `${one(P)}에서 ${v(P)} ${up}한 반면 ${one(N)}은 ${v(N)} ${dn}하였다` : `${one(N)}에서 ${v(N)} ${dn}한 반면 ${one(P)}은 ${v(P)} ${up}하였다`; };
        const b = `◦ 권역별 유수율은 ${REG.map((q) => `${q}권역 ${x[q].now.y == null ? '-' : x[q].now.y.toFixed(1) + '%'}`).join(', ')}로, ${grp('y', '%p', '상승', '하락')}. 야간최소유량은 ${grp('m', '%', '증가', '감소')}.`;
        // 최근 3개월 흐름 + 할 일
        const o = z.old || {}, way = (p, q, w) => (p == null ? null : q > p && w > q ? '증가' : q < p && w < q ? '감소' : ''), my = way(o.y, z.y, n.y), mm = way(o.m, z.m, n.m), seq = (k, d) => [o[k], z[k], n[k]].map((v) => fmt(v, d)).join(' → ');
        const flow = o.y == null || o.m == null ? '' : `최근 3개월(${qs[0].m}~${m}월) 유수율은 ${seq('y', 1)}%${my ? `로 ${my === '증가' ? '상승' : '하락'} 추세이고` : '이고'}, 야간최소유량은 ${seq('m', 0)}㎥/h${mm ? `로 ${mm} 추세이다` : '이다'}. `;
        const see = dm > 0.5 ? '야간최소유량이 증가하여 누수량 증가 가능성이 있으므로 ' : dy < -0.3 && dm < -0.5 ? '야간최소유량은 줄었으나 유수율이 낮아졌으므로 부과량 감소 원인 확인을 위한 검침자료 검토와 함께 ' : '';
        const drop = list.filter((q) => q.v.y != null && q.v.y <= 100 && !q.v.est).map((q) => [q.b, q.v.y - (was(q.b) == null ? q.v.y : was(q.b))]).filter((q) => q[1] <= -3).sort((p, q) => p[1] - q[1]).slice(0, 5);
        const lo = REG.slice().sort((p, q) => (x[p].now.y == null ? 999 : x[p].now.y) - (x[q].now.y == null ? 999 : x[q].now.y))[0];
        const c = `◦ ${flow}${see}유수율이 낮은 ${lo}권역(${x[lo].now.y == null ? '-' : x[lo].now.y.toFixed(1)}%)${drop.length ? `과 전월보다 유수율이 크게 떨어진 블록(${drop.map((q) => `${q[0]} ${(-q[1]).toFixed(1)}%p`).join(', ')})` : ''}을 중심으로 블록별 유량 분석 및 집중 누수탐사가 필요한 것으로 판단된다.`;
        return [a, b, c];
    }

    // ── 엑셀 읽기 ──
    const rowsOf = (wb, nm) => XLSX.utils.sheet_to_json(wb.Sheets[nm], { header: 1, raw: true, defval: null });
    /** 월간공정율(김해관망)-N월.xlsx → {item·prev·all{공종: 금월·전월누계·수량}, who{공종: 수행한 블록 이름}, real·total·last(금월·누계·전월 공정률 %), plan} */
    function readWork(ab, name) {
        const wb = XLSX.read(ab, { type: 'array' }), r2 = (v) => Math.round(v * 1000) / 1000, isN = (v) => typeof v === 'number';
        for (const nm of wb.SheetNames) {
            const R = rowsOf(wb, nm), h = R.findIndex((r) => r && r.some((c) => sq(c) === '금월실행')); if (h < 0) continue;
            const at = (k) => R[h].findIndex((x) => sq(x) === k), c = at('금월실행'), a = at('공종'), q = at('수량'), l = at('전월누계'), o = { name: name || '', item: {}, prev: {}, all: {}, who: {}, plan: null, real: null, total: null, last: null };
            // 공정률: 머리 두 줄의 '금월'·'전월'·'실행' 오른쪽 숫자 (계산식이라 늘 이번 달 값)
            [h, h + 1].forEach((i) => (R[i] || []).forEach((x, k) => { const w = { 금월: 'real', 전월: 'last', 실행: 'total' }[sq(x)], v = R[i][k + 1]; if (w && isN(v)) o[w] = Math.round(v * 1e8) / 1e6; }));
            const pair = [];                                // 옆에 손으로 적어 둔 계획·실행 (지난달 것과 나란히 있고 순서가 달마다 다름)
            for (let i = h + 1; i < R.length; i++) {
                const r = R[i] || [], n = R[i + 1] || [], k = item(r[a] || '');
                if (k && !(k in o.item) && isN(r[q])) {
                    o.item[k] = isN(r[c]) ? r2(r[c]) : 0; o.all[k] = r2(r[q]); if (isN(r[l])) o.prev[k] = r2(r[l]);
                    const w = r.slice(c + 1).find((x) => typeof x === 'string' && /[가-힣]/.test(x) && !/^(계획|실행)$/.test(sq(x))); if (w) o.who[k] = w.split(/[,·/\n]+/).map((x) => x.trim()).filter(Boolean);
                }
                r.forEach((x, g) => { if (sq(x) === '계획' && sq(n[g]) === '실행') for (let e = g + 1; e < r.length; e++) if (isN(r[e]) && isN(n[e])) pair.push([r[e], n[e]]); });
            }
            if (o.real == null && pair.length === 1) o.real = pair[0][1];
            const p = pair.find((x) => o.real != null && Math.abs(x[1] - o.real) < 0.015); if (p) o.plan = p[0];
            return o;
        }
        throw new Error("'금월실행' 칸이 있는 시트를 찾지 못했습니다");
    }
    /** 공정율 엑셀 → 공정률 표 · 과업수행결과 표(전월누계·금월·누계·잔여·첨부 번호) · 추진 현황 글. o = {text: 글도 고침, leak: 누수대장의 이번 달} → 채운 칸 수 */
    function applyWork(D, W, m, put, note, o) {
        const T = D.tables(), rate = T.find((t) => t.cols === 4 && sq(t.get(0, 1)) === '전월(%)'), t = T.find((x) => sq(x.get(0, 0)) === '구분' && sq(x.get(0, 2)) === '수량' && sq(x.get(0, 4)) === '금월'); let n = 0;
        const g = (W.name || '').match(/(?:^|\D)(\d{1,2})월/); if (g && +g[1] !== m) note.push(`${m}월 보고서인데 ${+g[1]}월 공정율 엑셀(${W.name})입니다`);
        if (rate) {
            if (W.real != null) { put(rate, 2, 2, fmt(W.real, 2)); n++; }
            if (W.plan != null) { put(rate, 1, 2, fmt(W.plan, 2)); n++; } else note.push('공정율 엑셀에서 이번 달 계획 공정률을 찾지 못했습니다. 직접 넣어 주세요');
            const b = num(rate.get(3, 1)); if (b == null && W.last != null) put(rate, 3, 1, fmt(W.last, 2));
            if (b != null && W.last != null && Math.abs(b - W.last) > 0.011) note.push(`전월 누계 공정률이 보고서 ${fmt(b, 2)}%, 엑셀 ${fmt(W.last, 2)}%로 다릅니다. 이번 달 엑셀이 맞는지 확인해 주세요`);
            calcRate(rate, put); if (W.total != null) { put(rate, 3, 2, fmt(W.total, 2)); n++; }
        }
        if (t) {
            const seen = new Set(), was = [], qty = [];
            for (let r = 1; r < t.rows; r++) {
                const k = item(t.get(r, 0)), all = num(t.get(r, 2)); if (all == null || !(k in W.item)) continue;
                const v = W.item[k], a = k in W.prev ? W.prev[k] : num(t.get(r, 3)) || 0, old = num(t.get(r, 3)) || 0, nm = String(t.get(r, 0)).trim().replace(/^\S+\)\s*|^\S+\.\s*/, ''), left = W.all[k] - a - v; seen.add(k); n++;
                if (Math.abs(all - W.all[k]) > 0.05) { qty.push(`${nm} ${short(all)} → ${short(W.all[k])}`); put(t, r, 2, short(W.all[k])); }
                if (Math.abs(old - a) > 0.06) was.push(`${nm} ${short(old)} → ${short(a)}`);
                put(t, r, 3, a ? short(a) : '-'); put(t, r, 4, v ? short(v) : '-'); put(t, r, 5, a + v ? short(a + v) : '-'); put(t, r, 6, left > 0.04 ? short(left) : '-');
            }
            attach(t, put);
            const miss = Object.keys(W.item).filter((k) => W.item[k] && !seen.has(k)); if (miss.length) note.push(`공정율 엑셀의 '${miss.join(', ')}'은 보고서 표에 같은 이름이 없어 넣지 못했습니다`);
            if (was.length) note.push(`전월누계가 지난 보고서와 달라 엑셀 값으로 바꿨습니다: ${was.join(', ')}`);
            if (qty.length) note.push(`수량이 달라 엑셀 값으로 바꿨습니다: ${qty.join(', ')}`);
        }
        if (o.leak) [['누수확인조사', o.leak.a.length], ['누수복구입회', o.leak.z.length]].forEach(([k, v]) => { if (k in W.item && W.item[k] !== v) note.push(`${k}는 공정율 엑셀 ${W.item[k]}건, 누수수리 대장 ${v}건으로 다릅니다`); });
        if (o.text) n += workText(T, W, put, note, o.leak);
        return n;
    }
    /** 과업수행결과 비고: 금월 수행한 항목에 위에서부터 첨부1, 첨부2 … (유량·수압분석은 한 칸) */
    function attach(t, put) {
        let n = 0;
        for (let r = 1; r < t.rows; r++) { if (!t.cell(r, 7) || num(t.get(r, 2)) == null) continue; const on = num(t.get(r, 4)) > 0, s = sq(t.get(r, 7)), w = on ? `첨부${++n}` : ''; if (s !== w && /^([첨참]부\d*)?$/.test(s)) put(t, r, 7, w); }
    }
    /** 추진 현황: 엑셀에 적힌 수행 블록을 항목 아래에 넣고, 금월 0인 항목은 뺌 (다른 글은 그대로) */
    const DONE = [['기구축블록점검', '경계밸브조사', /경계\s*밸브\s*조사/, '경계밸브조사'], ['기구축블록점검', '블록고립확인', /고립\s*확인/, '블록고립확인'], ['누수관리', '단계시험', /단계\s*시험/, '단계시험'], ['누수관리', '원격누수감시', /원격\s*누수\s*감시/, '원격누수감시(i-LMS)'], ['누수관리', '상관식누수탐사', /상관식\s*누수\s*탐사/, '상관식누수탐사']];
    function workText(T, W, put, note, leak) {
        const t = T.find((x) => x.cols === 4 && /추진\s*현황/.test(x.get(0, 1) || '')), gone = [], odd = []; let n = 0;
        for (let r = 1; t && r < t.rows; r++) {
            const z = sq(t.get(r, 0)), D = DONE.filter((d) => d[0] === z && d[1] in W.item); if (!D.length) continue;
            let L = (t.get(r, 1) || '').split('\n').filter((x) => x.trim() && x.trim() !== '-'), chk = false;
            const find = (re) => { const i = L.findIndex((x) => /^\s*•/.test(x) && re.test(x)); let j = i + 1; while (i >= 0 && j < L.length && !/^\s*•/.test(L[j])) j++; return [i, j]; };
            D.forEach(([, k, re, name]) => {
                const v = W.item[k], w = W.who[k] || [], [i, j] = find(re), body = [];
                if (!v) { if (i >= 0) { L.splice(i, j - i); gone.push(name); } return; }
                for (let q = 0; q < w.length; q += 5) body.push((q ? '   ' : ' - ') + w.slice(q, q + 5).join(', ') + (q + 5 < w.length ? ',' : ''));
                if (!w.length || (k !== '상관식누수탐사' && w.length !== v)) { chk = true; odd.push(`${name} 수량 ${short(v)}, 적힌 블록 ${w.length}개`); }
                if (i < 0) L.push(`• ${name}`, ...body); else if (body.length) L.splice(i + 1, j - i - 1, ...body); n++;
            });
            if (z === '누수관리' && !leak) [['누수확인조사', /^\s*•\s*누수\s*탐사/], ['누수복구입회', /^\s*•\s*누수\s*수리/]].forEach(([k, re]) => { const [i] = find(re); chk = true; if (i >= 0 && W.item[k]) { L[i] = `${L[i].replace(/\s*\([^)]*건\)|\s+$/g, '')} (${short(W.item[k])}건)`; n++; } });
            put(t, r, 1, L.join('\n') || '-', chk ? 'check' : 'auto');
        }
        if (gone.length) note.push(`금월 수행이 없어 추진 현황에서 뺀 항목: ${gone.join(', ')}`);
        if (odd.length) note.push(`수행 블록 확인 필요: ${odd.join(' · ')}`);
        return n;
    }
    function readPlant(ab, name) {                          // 2026년 권역별 유수율 정리.xlsx → '전체유수율'
        const wb = XLSX.read(ab, { type: 'array' }), nm = wb.SheetNames.find((n) => sq(n) === '전체유수율') || wb.SheetNames.find((n) => rowsOf(wb, n).slice(0, 8).some((r) => r && r.some((c) => /정수생산량/.test(sq(c)))));
        if (!nm) throw new Error("'전체유수율' 시트를 찾지 못했습니다");
        const R = rowsOf(wb, nm), row = {}, raw = {}; let y = +((name || '').match(/20\d\d/) || [])[0] || 0;
        R.slice(0, 3).forEach((r) => (r || []).forEach((c) => { const g = String(c || '').match(/(20\d\d)년도/); if (g) y = +g[1]; }));
        R.forEach((r) => {
            const i = (r || []).findIndex((c) => /^\d{1,2}월$/.test(sq(c))); if (i < 0) return;
            const k = parseInt(sq(r[i]), 10), v = r.slice(i + 1, i + 9).map((x) => (typeof x === 'number' ? x : 0)); if (row[k] || !v[0] || !v[4]) return;
            raw[k] = v; row[k] = calc(v);
        });
        function calc(v) { return [v[0], v[4], v[4] / v[0] * 100, v[5] / v[1] * 100, v[6] / v[2] * 100, v[7] / v[3] * 100]; }
        if (!Object.keys(row).length) throw new Error('월별 정수생산량을 찾지 못했습니다');
        // 블록별 값: 권역 시트(이름 | 공급량·부과량·유수율 | 1월~12월). 지난해 칸은 뒤에 있어 처음 나온 달만 씀
        const blk = {};
        wb.SheetNames.filter((n) => n !== nm).forEach((n) => {
            const Q = rowsOf(wb, n), col = {}; Q.slice(0, 4).forEach((r) => (r || []).forEach((c, i) => { const g = sq(c).match(/^(\d{1,2})월/); if (g && !(+g[1] in col)) col[+g[1]] = i; }));
            Q.forEach((r, i) => {
                const u = Q[i + 1]; if (!r || !u || !r[0] || !/^공급량/.test(sq(r[1])) || !/^부과량/.test(sq(u[1]))) return;
                const full = sq(r[0]), b = full.replace(/\(중블록\)$/, ''); if (/\(대블록\)/.test(full) || (b !== full && blk[b])) return;
                const o = {}; Object.keys(col).forEach((k) => { const v = r[col[k]], w = u[col[k]]; if (typeof v === 'number' && typeof w === 'number' && v > 0 && w > 0) o[k] = [v, w]; }); blk[b] = o;
            });
        });
        return { y, row, blk, sum: (m) => { const t = Array(8).fill(0); for (let k = 1; k <= m; k++) { if (!raw[k]) return null; raw[k].forEach((x, i) => { t[i] += x; }); } return calc(t); }, name };
    }

    // ─────────────────────────── 폴더 ───────────────────────────
    const CAN = () => typeof window.showDirectoryPicker === 'function';
    function kv(mode, k, v) {                               // 지난번 폴더·엑셀 파일을 기억 (내용이 아니라 위치만)
        return new Promise((res) => {
            try {
                const q = indexedDB.open('gimhae_monthly_report_v1', 1);
                q.onupgradeneeded = () => q.result.createObjectStore('kv');
                q.onerror = () => res(null);
                q.onsuccess = () => { const d = q.result, t = d.transaction('kv', mode === 'get' ? 'readonly' : 'readwrite'), s = t.objectStore('kv'), r = mode === 'get' ? s.get(k) : s.put(v, k); t.oncomplete = () => { d.close(); res(r.result); }; t.onerror = t.onabort = () => { d.close(); res(null); }; };
            } catch (e) { res(null); }
        });
    }
    const folderYM = (n) => { const g = n.match(/(\d{2,4})\s*년\s*(\d{1,2})\s*월/); if (!g) return null; const y = +g[1] % 100 + 2000, w = +g[2], q = n.match(/\(\s*(\d{1,2})\s*월/); if (w < 1 || w > 12) return null; const m = q ? +q[1] : step(y, w, -1).m; return { y: m > w ? y - 1 : y, m }; };
    async function entries(dir) { const f = [], d = []; for await (const [n, h] of dir.entries()) (h.kind === 'file' ? f : d).push([n, h]); return { f, d }; }
    const isReport = (n) => /월간\s*공정\s*보고.*\.hwp$/i.test(n) && !/^(~\$|공문|\.)/.test(n) && !/표지/.test(n);
    async function reportsIn(dir) {                         // 폴더 안의 월간공정보고 한글 파일 (표지에 적힌 달까지, 최근에 저장한 것 먼저)
        const L = [];
        for (const [n, h] of (await entries(dir)).f) {
            if (!isReport(n)) continue;
            try { const f = await h.getFile(), u = new Uint8Array(await f.arrayBuffer()), q = docYM(HwpDoc.open(u)); if (q) L.push({ name: n, u, ym: q, at: f.lastModified }); } catch (e) { console.warn('[월간공정보고] 읽지 못한 파일:', n, e.message); }
        }
        return L.sort((a, b) => b.at - a.at);
    }

    // ─────────────────────────── 화면 ───────────────────────────
    const S = { root: null, parent: null, dir: null, ym: null, base: null, doc: null, res: null, plant: null, lk: null, work: null, workName: '', dirty: false, subs: [] };
    const ST = { busy: 0 };
    function ui() {
        if (S.root) return;
        const el = $('monthlyReportViewContainer'); S.root = el;
        el.innerHTML = `<div class="mr-wrap">
          <aside class="mr-side" id="mrSide"></aside>
          <section class="mr-main">
            <div class="mr-bar"><div class="mr-title" id="mrTitle">월간공정보고</div>
              <div class="mr-legend" id="mrLegend" hidden><span class="a">자동으로 채움</span><span class="c">확인·직접 입력</span><span class="u">내가 고침</span><label class="r" title="계통별 유수율 표에서 전월보다 이만큼 오르거나 떨어진 블록의 유수율을 빨간색으로 씁니다">유수율이 전월보다 <select id="mrRed">${[3, 5, 7, 10, 15].map((v) => `<option value="${v}"${v === RED ? ' selected' : ''}>${v}</option>`).join('')}</select>%p 이상 변한 블록 <b id="mrRedN"></b></label></div>
              <div class="mr-rows" id="mrRows" hidden><button type="button" data-row="add">아래에 줄 추가</button><button type="button" data-row="del">이 줄 지우기</button></div>
              <button type="button" class="mr-save" id="mrSave" disabled><i class="fa-solid fa-floppy-disk"></i> 한글 파일로 저장</button></div>
            <div class="mr-msg" id="mrMsg" hidden></div>
            <div class="mr-scroll" id="mrScroll"></div>
          </section></div>`;
        side(); empty();
        $('mrSave').onclick = saveFile;
        $('mrSide').addEventListener('click', onSide); $('mrSide').addEventListener('change', onSideChange);
        $('mrRed').onchange = (e) => { RED = +e.target.value; try { localStorage.setItem('mr_red_th_v1', RED); } catch (q) { /* 기억만 못 함 */ } if (S.doc) { commitAll(); paintYield(S.doc); S.dirty = true; redraw(); } };
        const sc = $('mrScroll');
        sc.addEventListener('focusin', (e) => { const c = e.target.closest('[data-c]'); S.at = c; $('mrRows').hidden = !c; });
        sc.addEventListener('focusout', (e) => { const x = e.target.closest('[data-e]'); if (x) commit(x); setTimeout(() => { if (!sc.contains(document.activeElement)) $('mrRows').hidden = true; }, 0); });
        sc.addEventListener('input', () => { S.dirty = true; });
        $('mrRows').addEventListener('mousedown', (e) => e.preventDefault());
        $('mrRows').addEventListener('click', (e) => { const b = e.target.closest('[data-row]'); if (b) rowOp(b.dataset.row); });
        window.addEventListener('resize', () => { clearTimeout(S.rz); S.rz = setTimeout(() => place(), 120); });
        window.addEventListener('beforeunload', (e) => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });
        document.addEventListener('libs-ready', side);
        kv('get', 'dir').then((h) => { if (h && h.name && !S.dir) { S.last = h; side(); } });
    }
    function msg(t, kind) { const m = $('mrMsg'); m.hidden = !t; m.className = 'mr-msg ' + (kind || ''); m.textContent = t || ''; }
    function empty() {
        $('mrScroll').innerHTML = `<div class="mr-empty"><i class="fa-solid fa-folder-open"></i><b>보고서를 만들 폴더를 지정해 주세요</b>
          <span>예) <em>26년12월(11월 공정보고)</em> 폴더를 고르면 11월 월간공정보고 한글 파일을 그 안에 만듭니다.<br>달별 폴더가 들어 있는 <em>월간보고</em> 폴더를 통째로 고르면 지난달 보고서도 알아서 찾습니다.</span>
          <button type="button" class="mr-big" id="mrPick0">${CAN() ? '폴더 지정' : '지난달 한글 파일 고르기'}</button></div>`;
        $('mrPick0').onclick = () => (CAN() ? pickDir() : pickBase());
    }
    const sup = () => { const k = Object.keys((window.GlobalWaterData || {}).supplyData || {}); return k.length ? k.reduce((a, b) => (a > b ? a : b)) : ''; };
    function side() {
        const el = $('mrSide'); if (!el) return;
        const q = S.ym, has = q && ((window.GlobalWaterData || {}).chargeData || {})[`${q.y % 100}년 ${q.m}월`], last = sup(), need = q && `${q.y}-${p2(q.m)}-15`;
        const li = (ok, t, btn) => `<li class="${ok ? 'ok' : 'no'}"><i class="fa-solid ${ok ? 'fa-circle-check' : 'fa-triangle-exclamation'}"></i><span>${t}</span>${btn || ''}</li>`;
        const lk = leaks();
        el.innerHTML = `<div class="mr-card"><h4>1. 폴더</h4>
            ${CAN() ? `<button type="button" class="mr-btn main" data-a="dir"><i class="fa-solid fa-folder-open"></i> ${S.dir ? '다른 폴더 지정' : '폴더 지정'}</button>` : '<p class="mr-p">이 브라우저는 폴더 지정을 지원하지 않습니다. PC 의 크롬이나 엣지에서 열어 주세요. 여기서는 지난달 파일을 골라 만들고 내려받을 수 있습니다.</p>'}
            ${!S.dir && S.last ? `<button type="button" class="mr-btn" data-a="last">지난번 폴더 열기<small>${esc(S.last.name)}</small></button>` : ''}
            ${S.parent ? `<label class="mr-l">달 폴더<select id="mrSub">${S.subs.map((x, i) => `<option value="${i}"${S.dir === x.h ? ' selected' : ''}>${esc(x.n)}</option>`).join('')}</select></label><button type="button" class="mr-link" data-a="new">+ 다음 달 폴더 만들기</button>` : S.dir ? `<p class="mr-now">${esc(S.dir.name)}</p>` : ''}</div>
          <div class="mr-card"><h4>2. 보고 월과 바탕 파일</h4>
            <div class="mr-ym"><select id="mrY">${[-1, 0, 1].map((i) => { const y = new Date().getFullYear() + i; return `<option${q && q.y === y ? ' selected' : !q && !i ? ' selected' : ''}>${y}</option>`; }).join('')}</select>년 <select id="mrM">${Array.from({ length: 12 }, (_, i) => `<option${q && q.m === i + 1 ? ' selected' : ''}>${i + 1}</option>`).join('')}</select>월 보고서</div>
            <p class="mr-p">${S.base ? `바탕: <b>${esc(S.base.name)}</b> (${S.base.ym.m}월 보고서)` : '지난달 보고서를 아직 찾지 못했습니다'}</p>
            <button type="button" class="mr-btn" data-a="base">${S.base ? '다른 한글 파일로 바꾸기' : '지난달 한글 파일 고르기'}</button>
            ${S.mine && S.prev ? `<button type="button" class="mr-link" data-a="swap">${S.base === S.mine ? '지난달 파일로 새로 만들기' : `이미 있는 ${q.m}월 파일 이어서 고치기`}</button>` : ''}</div>
          ${q ? `<div class="mr-card"><h4>3. 자료 확인</h4><ul class="mr-ck">
            ${li(last >= need, last >= need ? `공급량 ${need.slice(5).replace('-', '/')}까지 있음` : `공급량이 ${last ? last.slice(5).replace('-', '/') : '없음'}까지만 있음 (${need.slice(5).replace('-', '/')} 필요)`)}
            ${li(!!has, has ? `부과량 ${q.y % 100}년 ${q.m}월 있음` : `부과량 ${q.y % 100}년 ${q.m}월이 아직 없음. 1.부과량검토에서 올려 주세요`)}
            ${li(!!S.work, S.work ? `공정율 엑셀: ${esc(S.workName)}${S.work.real != null ? `<b class="mr-sub">계획 ${S.work.plan == null ? '-' : fmt(S.work.plan, 2)}% / 실행 ${fmt(S.work.real, 2)}%</b><small class="mr-sub">누계 ${S.work.total == null ? '-' : fmt(S.work.total, 2)}% · 금월 수행 ${Object.values(S.work.item).filter(Boolean).length}개 항목</small>` : ''}` : `공정율 엑셀이 없음 (금월 수량은 직접 입력)`, '<button type="button" data-a="work">고르기</button>')}
            ${li(!!S.plant && S.plant.y === q.y && !!S.plant.row[q.m], S.plant ? (S.plant.y === q.y && S.plant.row[q.m] ? `정수생산량: ${esc(S.plant.name)}` : `${esc(S.plant.name)}에 ${q.m}월 값이 없음`) : '정수생산량 엑셀(권역별 유수율 정리)을 골라 주세요', '<button type="button" data-a="plant">고르기</button>')}
            ${(() => { const k = S.lk && leakOf(S.lk, q.y, q.m); return li(!!k && !!(k.a.length || k.z.length), S.lk ? `누수수리 대장: ${esc(S.lk.name)}<b class="mr-sub">${q.m}월 적출 ${k.a.length}건 / 수리 ${k.z.length}건${k.a.length ? ' <button type="button" class="mr-ns" data-a="noise" title="노면음청조사 보고서 만들기" aria-label="노면음청조사 보고서 만들기"><i class="fa-solid fa-ear-listen"></i></button>' : ''}</b>${k.kinds ? `<small class="mr-sub">적출 구분: ${esc(k.kinds)}</small>` : ''}${S.lk.bad ? `<small class="mr-sub">날짜를 읽지 못한 줄 ${S.lk.bad}개</small>` : ''}` : '누수수리 대장 엑셀을 고르면 누수관리 칸의 건수와 블록명을 넣습니다', '<button type="button" data-a="lk">고르기</button>'); })()}
            ${S.doc && lk.length ? `<li class="opt"><i class="fa-solid fa-droplet"></i><span>5.관망관리의 미수리 누수 ${lk.length}건</span><button type="button" data-a="leak">미수리 현황에 넣기</button></li>` : ''}
            </ul>${S.doc ? '<button type="button" class="mr-link" data-a="again">유수율 값 다시 채우기</button>' : ''}</div>` : ''}
          ${S.res ? `<div class="mr-card"><h4>4. 바로 가기</h4><div class="mr-nav" id="mrNav"></div></div>` : ''}`;
        nav();
    }
    async function busy(t, f) {
        if (ST.busy) return; ST.busy = 1; S.root.classList.add('mr-busy'); msg(t);
        try { await new Promise((r) => setTimeout(r, 30)); await f(); } catch (e) { if (e && e.name === 'AbortError') msg(''); else { console.error(e); msg(e.message || String(e), 'err'); } } finally { ST.busy = 0; S.root.classList.remove('mr-busy'); }
    }
    const okLose = () => !S.dirty || confirm('저장하지 않은 내용이 있습니다. 지우고 새로 만들까요?');
    function onSide(e) {
        const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a;
        if (a === 'dir') { if (okLose()) pickDir(); } else if (a === 'base') { if (okLose()) pickBase(); } else if (a === 'work') pickXl('work'); else if (a === 'plant') pickXl('plant'); else if (a === 'lk') pickXl('lk'); else if (a === 'noise') noise();
        else if (a === 'last') busy('폴더를 여는 중…', async () => { if ((await S.last.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('폴더 사용을 허용해 주세요'); await useDir(S.last); });
        else if (a === 'swap') { if (okLose()) { S.base = S.base === S.mine ? S.prev : S.mine; busy('보고서를 만드는 중…', make); } }
        else if (a === 'new') busy('폴더를 만드는 중…', newFolder); else if (a === 'leak') fillLeaks(); else if (a === 'again') again();
    }
    /** 노면음청조사 보고서 틀 (js/noiseSurvey.js): 누수수리 대장의 그 달 적출 블록·건수만 넣고 연장·비고·위치도는 빈칸 */
    function noise() {
        busy('노면음청조사 한글 파일을 만드는 중…', async () => {
            await libs(); commitAll();
            const { y, m } = S.ym, K = leakOf(S.lk, y, m), rp = leakCell(S.doc).match(/누수\s*탐사\s*및[^(\n]*\((\d+)\s*건/);
            const r = await NoiseSurvey.make({ m, blocks: K.a.map((x) => x.b), zone: zoneOf(S.doc), save: put,
                pick: async () => { if (!confirm('양식으로 쓸 지난 노면음청조사 한글 파일을 골라 주세요. 그 파일은 바뀌지 않습니다.')) return null; const f = await pickFile('.hwp'); return f ? new Uint8Array(await f.arrayBuffer()) : null; } });
            if (!r.name) { msg(''); return; }
            const w = []; if (rp && +rp[1] !== r.n) w.push(`월간공정보고 누수관리 칸에는 ${rp[1]}건으로 적혀 있습니다`); if (r.lost.length) w.push(`어느 계통인지 모르는 블록: ${r.lost.join(', ')}`);
            msg([`'${r.name}' 파일을 ${S.dir ? `'${S.dir.name}' 폴더에 저장했습니다` : '내려받았습니다'} (${r.blocks}개 블록, 적출 ${r.n}건). 연장·비고·위치도는 한글에서 넣어 주세요`, ...w].join(' · '), w.length ? 'warn' : 'ok');
        });
    }
    function onSideChange(e) {
        if (e.target.id === 'mrSub') { if (!okLose()) { side(); return; } const x = S.subs[+e.target.value]; busy('보고서를 찾는 중…', () => openMonth(x.h)); }
        else if (e.target.id === 'mrY' || e.target.id === 'mrM') { if (!okLose()) { side(); return; } S.ym = { y: +$('mrY').value, m: +$('mrM').value }; busy('보고서를 만드는 중…', S.base ? make : async () => { side(); msg(''); }); }
    }
    function pickFile(accept) { return new Promise((res) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => res(i.files[0] || null); i.oncancel = () => res(null); i.click(); }); }
    async function pickDir() {
        let d; try { d = await window.showDirectoryPicker({ mode: 'readwrite', id: 'gimhae-monthly' }); } catch (e) { if (e.name !== 'AbortError') msg('폴더를 열지 못했습니다: ' + e.message, 'err'); return; }
        busy('보고서를 찾는 중…', () => useDir(d));
    }
    async function useDir(d) {
        const { d: ds } = await entries(d), subs = ds.map(([n, h]) => ({ n, h, ym: folderYM(n) })).filter((x) => x.ym).sort((a, b) => b.ym.y - a.ym.y || b.ym.m - a.ym.m);
        kv('put', 'dir', d); S.last = d;
        if (subs.length && !folderYM(d.name)) { S.parent = d; S.subs = subs; await openMonth(subs[0].h); } else { S.parent = null; S.subs = []; await openMonth(d); }
    }
    async function openMonth(dir) {
        S.dir = dir; S.doc = S.res = S.base = S.mine = S.prev = null; S.dirty = false; S.work = null; S.workName = '';
        S.ym = folderYM(dir.name);
        const here = await reportsIn(dir);
        if (!S.ym) S.ym = here.length ? step(here[0].ym.y, here[0].ym.m, 1) : step(new Date().getFullYear(), new Date().getMonth() + 1, -1);
        const pv = step(S.ym.y, S.ym.m, -1), is = (q) => (x) => x.ym.y === q.y && x.ym.m === q.m;
        S.mine = here.find(is(S.ym)) || null; S.prev = here.find(is(pv)) || null;
        if (!S.prev) for (const x of S.subs.filter((x) => x.h !== dir && x.ym.y === pv.y && x.ym.m === pv.m)) { S.prev = (await reportsIn(x.h)).find(is(pv)) || S.prev; }
        if (!S.prev) { const k = await kv('get', 'm' + pv.y + p2(pv.m)); if (k) try { if ((await k.queryPermission({ mode: 'read' })) === 'granted') S.prev = (await reportsIn(k)).find(is(pv)) || null; } catch (e) { /* 폴더를 옮겼거나 지움 */ } }
        kv('put', 'm' + S.ym.y + p2(S.ym.m), dir);
        // 공정율·정수장 엑셀이 폴더 안에 있으면 함께 읽음
        const files = (await entries(dir)).f.filter(([n]) => /\.xls[xm]$/i.test(n) && !n.startsWith('~$'));
        const wx = files.filter(([n]) => /공정[율률].*\.xls/.test(n)), w = wx.find(([n]) => new RegExp(`(^|\\D)0?${S.ym.m}월`).test(n)) || (wx.length === 1 && !/\d월/.test(wx[0][0]) ? wx[0] : null); if (w) try { S.work = readWork(await (await w[1].getFile()).arrayBuffer(), w[0]); S.workName = w[0]; } catch (e) { console.warn('[월간공정보고]', w[0], e.message); }
        const g = files.find(([n]) => /권역별\s*유수율/.test(n)); if (g) try { S.plant = readPlant(await (await g[1].getFile()).arrayBuffer(), g[0]); } catch (e) { console.warn('[월간공정보고]', g[0], e.message); }
        const lx = files.find(([n]) => /누수/.test(n) && /대장|수리/.test(n)); if (lx) try { S.lk = readLeak(await (await lx[1].getFile()).arrayBuffer(), lx[0]); } catch (e) { console.warn('[월간공정보고]', lx[0], e.message); }
        S.base = S.mine || S.prev;
        if (S.base) await make(); else { side(); empty(); $('mrTitle').textContent = `${S.ym.y}년 ${S.ym.m}월 월간공정보고`; $('mrSave').disabled = true; $('mrLegend').hidden = true;
            $('mrScroll').innerHTML = `<div class="mr-empty"><i class="fa-regular fa-file-lines"></i><b>${pv.m}월 보고서를 골라 주세요</b><span>${S.ym.m}월 보고서는 지난달(${pv.m}월) 한글 파일을 바탕으로 만듭니다.<br>한 번만 고르면 다음 달부터는 이 폴더에서 만든 파일을 알아서 찾습니다.</span><button type="button" class="mr-big" id="mrPick1">${pv.m}월 한글 파일 고르기</button></div>`; $('mrPick1').onclick = pickBase; msg(''); }
    }
    async function pickBase() {
        const f = await pickFile('.hwp'); if (!f) return;
        busy('한글 파일을 읽는 중…', async () => {
            const u = new Uint8Array(await f.arrayBuffer()), q = docYM(HwpDoc.open(u)); if (!q) throw new Error('월간공정보고 한글 파일이 아닌 것 같습니다');
            S.base = { name: f.name, u, ym: q }; if (!S.ym) S.ym = step(q.y, q.m, 1);
            if (q.y === S.ym.y && q.m === S.ym.m) S.mine = S.base; else S.prev = S.base;
            await make();
        });
    }
    async function pickXl(k) {
        const f = await pickFile('.xlsx,.xlsm'); if (!f) return;
        busy('엑셀을 읽는 중…', async () => {
            const ab = await f.arrayBuffer(); if (k === 'lk') { S.lk = readLeak(ab, f.name); if (!S.doc) { side(); msg(''); return; } commitAll(); const n = [], ok = leakText(S.doc, S.lk, S.ym.y, S.ym.m, S.res.mark, n), c = leakOf(S.lk, S.ym.y, S.ym.m); if (ok) { S.dirty = true; redraw(); } side(); msg([...(ok ? [`누수관리 칸에 적출 ${c.a.length}건, 수리 ${c.z.length}건을 넣었습니다`] : []), ...n].join(' · '), n.length ? 'warn' : 'ok'); return; }
            if (k === 'work') { const w = readWork(ab, f.name), g = f.name.match(/(?:^|\D)(\d{1,2})월/); if (g && S.ym && +g[1] !== S.ym.m && !confirm(`${S.ym.m}월 보고서인데 ${+g[1]}월 공정율 엑셀입니다. 그래도 넣을까요?`)) { msg(''); return; } S.work = w; S.workName = f.name; } else S.plant = readPlant(ab, f.name);
            if (!S.doc) { side(); msg(''); return; }
            commitAll(); refill(k); });
    }
    /** 고친 내용은 두고 엑셀에서 온 칸만 다시 채움 */
    function refill(k) {
        const D = S.doc, R = S.res, put = (t, r, c, s, how) => { if (!t.cell(r, c)) return; t.set(r, c, s); R.mark.set(t.cell(r, c).lh, how || 'auto'); }, T = D.tables(), note = []; let n = 0;
        if (k === 'plant') {
            const t = T.find((x) => x.cols === 9 && /정수생산량/.test(x.get(0, 2) || '')), P = S.plant;
            if (P.y !== S.ym.y) throw new Error(`${P.y || '연도 모름'}년 자료입니다. ${S.ym.y}년 파일을 골라 주세요`);
            for (let r = 3; t && r < t.rows; r++) { const x = P.row[parseInt(t.get(r, 1), 10)]; if (x) for (let c = 2; c < 8; c++) { const s = fmt(x[c - 2], c < 4 ? 0 : 1); if (sq(t.get(r, c)) !== s) { put(t, r, c, s); n++; } } }
            const x = P.sum(S.ym.m); if (t && x) { for (let c = 2; c < 8; c++) put(t, 2, c, fmt(x[c - 2], c < 4 ? 0 : 1)); put(t, 2, 8, `01월~${p2(S.ym.m)}월`); }
        } else {
            n = applyWork(D, S.work, S.ym.m, put, note, { text: true, leak: S.lk && leakOf(S.lk, S.ym.y, S.ym.m) });
        }
        const df = k === 'plant' ? diffs().length : 0;
        S.dirty = true; redraw(); side(); msg([`엑셀 값으로 ${n}칸을 채웠습니다${k === 'plant' ? ` · 블록별 값을 프로그램과 견주어 ${df ? `다른 곳 ${df}개를 보고서 옆에 적었습니다` : '보니 크게 다른 곳이 없습니다'}` : ''}`, ...note].join(' · '), note.length ? 'warn' : 'ok');
    }
    async function newFolder() {
        const l = S.subs[0].ym, q = step(l.y, l.m, 1), w = step(q.y, q.m, 1), n = `${w.y % 100}년${p2(w.m)}월(${p2(q.m)}월 공정보고)`;
        if (!okLose() || !confirm(`'${S.parent.name}' 안에 '${n}' 폴더를 만들까요?`)) { msg(''); return; }
        const h = await S.parent.getDirectoryHandle(n, { create: true }); S.subs.unshift({ n, h, ym: q }); await openMonth(h);
    }
    const libs = () => new Promise((res, rej) => { if (window.XLSX && XLSX.CFB) return res(); const t = setTimeout(() => rej(new Error('필요한 도구를 불러오지 못했습니다. 새로고침해 주세요')), 15000); document.addEventListener('libs-ready', () => { clearTimeout(t); res(); }, { once: true }); });
    async function make() {
        await libs();
        // 이미 만든 이 달 파일을 다시 열면 고친 숫자가 지워지지 않게 그대로 보여 줌 ([유수율 값 다시 채우기]를 눌러야 채움)
        const D = HwpDoc.open(S.base.u), here = S.base.ym.y === S.ym.y && S.base.ym.m === S.ym.m;
        OV.clear();
        const R = here ? { mark: new Map(), note: [], gap: [], same: true, raw: true } : build(D, S.ym.y, S.ym.m, { plant: S.plant, work: S.work, leak: S.lk });
        S.doc = D; S.res = R; S.dirty = !here;
        $('mrTitle').textContent = `${S.ym.y}년 ${S.ym.m}월 월간공정보고`; $('mrLegend').hidden = false; $('mrSave').disabled = false;
        draw(); side(); $('mrScroll').scrollTop = 0;
        const w = [];
        if (!R.same && !R.next) w.push(`바탕 파일이 ${R.from.y}년 ${R.from.m}월 보고서입니다. 지난달 칸은 프로그램 값으로 채웠습니다`);
        if (R.gap.length) w.push(`값이 없는 블록 ${R.gap.length}개: ${R.gap.slice(0, 8).join(', ')}${R.gap.length > 8 ? ' …' : ''}`);
        msg([...w, ...R.note].join(' · '), w.length || R.note.length ? 'warn' : ''); if (here) { const st = stateOf(D, S.ym.y, S.ym.m), p = step(S.ym.y, S.ym.m, -1).m, h = st ? [2, 3, 4].map((c) => hm(find3(D.tables()), c)).join('·') : ''; msg(st ? `표지는 ${S.ym.m}월인데 '최근 3개월' 표가 ${h}월입니다. 왼쪽 [유수율 값 다시 채우기]를 누르면 ${step(S.ym.y, S.ym.m, -2).m}·${p}·${S.ym.m}월로 바로잡습니다` : `이미 만든 ${S.ym.m}월 보고서를 열었습니다. 이어서 고친 뒤 저장하세요`, st ? 'warn' : ''); }
    }
    const prevU = () => (S.prev && S.prev !== S.base ? S.prev.u : null);        // 표가 어긋난 파일을 바로잡을 때 전월 값을 가져올 지난달 보고서
    /** 지금 열린 보고서의 유수율·공급량 칸만 최신 프로그램 값으로 (직접 쓴 글은 그대로) */
    function again() {
        if (!confirm('유수율·공급량·부과량 칸과 80% 미만 블록 표를 프로그램 값으로 다시 채울까요? 빨간 글자는 검정으로 바꾸고 유수율이 크게 변한 블록만 빨갛게 표시합니다. 이 칸에서 직접 고친 숫자와 엑셀 값으로 바꾼 칸은 바뀝니다. 직접 쓴 글은 그대로 둡니다.')) return;
        commitAll();
        const next = docYM(S.doc); if (next.y !== S.ym.y || next.m !== S.ym.m) { msg('보고 월이 문서와 다릅니다', 'warn'); return; }
        // 현황분석 문구: 다른 달 글이면 새로 쓰고, 이 달 글이면 물어봄
        const st = stateOf(S.doc, S.ym.y, S.ym.m), F = S.doc.flow(), i = F.findIndex((x) => /현황분석\s*$/.test(HwpDoc.textOf(x.p))), now = i < 0 ? '' : F.slice(i + 1, i + 6).map((x) => HwpDoc.textOf(x.p)).find((t) => /월/.test(t)) || '', mon = now.match(/(\d{1,2})월/);
        const refill = !!st || !mon || +mon[1] !== S.ym.m || confirm('표 아래 현황분석 문구도 새 값으로 다시 쓸까요? [취소]를 누르면 지금 문구를 그대로 둡니다.');
        OV.clear(); const R = build(S.doc, S.ym.y, S.ym.m, { plant: S.plant, work: S.work, leak: S.lk, black: true, refill, prev: prevU() }); S.res = R; S.dirty = true; draw(); side();
        msg(['유수율 값을 다시 채웠습니다', ...(R.gap.length ? [`값이 없는 블록 ${R.gap.length}개`] : []), ...R.note].join(' · '), R.gap.length || R.note.length ? 'warn' : 'ok');
    }

    // ── 보고서 그리기 ──
    const show = (s) => esc(s.split(SQ).join('▣').replace(/\v/g, '\n')), back = (s) => s.replace(/▣/g, SQ).replace(/\u00a0/g, ' ').replace(/\r/g, '');
    let refs = [];                                          // data-e 번호 → {t,r,c} 또는 {sec,list}
    const ref = (o) => refs.push(o) - 1;
    const cls = (n) => ({ auto: ' a', check: ' c', user: ' u' }[S.res.mark.get(n)] || '');
    const cellText = (x) => x.paras.map(HwpDoc.textOf).join('\n');
    function tableHtml(t, sec) {
        const w = Array(t.cols).fill(0); t.cells.forEach((x) => { if (x.cs === 1) w[x.c] = Math.max(w[x.c], x.w); });
        const full = t.cells.filter((x) => x.r === 0).reduce((a, x) => a + x.w, 0) || 1, by = {};
        t.cells.forEach((x) => { (by[x.r] = by[x.r] || []).push(x); });
        const ti = ref({ table: t });
        let h = `<table class="mr-t${t.cells.length <= 4 && t.rows <= 3 ? ' plain' : ''}" data-t="${ti}" style="width:${Math.min(100, full / 480).toFixed(1)}%"><colgroup>${w.map((x) => `<col style="width:${(x / full * 100).toFixed(2)}%">`).join('')}</colgroup>`;
        for (let r = 0; r < t.rows; r++) {
            h += '<tr>';
            (by[r] || []).sort((a, b) => a.c - b.c).forEach((x) => {
                const sub = HwpDoc.cellTables(x, sec), s = cellText(x), pic = x.paras.some((p) => p.ch.some((c) => c.t === 71 && c.d[0] === 0x20 && c.d[3] === 0x67));
                h += `<td${x.cs > 1 ? ` colspan="${x.cs}"` : ''}${x.rs > 1 ? ` rowspan="${x.rs}"` : ''} class="${(r === 0 && t.rows > 2 ? 'h' : '') + (/\n/.test(s) || s.length > 26 ? ' l' : '')}">${pic ? '<div class="mr-pic">그림 (한글에서 바꿔 주세요)</div>' : ''}<div class="mr-c${cls(x.lh)}${S.doc.cellRed(x) ? ' rd' : ''}" contenteditable="plaintext-only" spellcheck="false" data-c data-e="${ref({ t, r: x.r, c: x.c, was: s })}">${show(s)}</div>${sub.map((q) => tableHtml(q, sec)).join('')}</td>`;
            });
            h += '</tr>';
        }
        return h + '</table>';
    }
    function draw() {
        refs = []; let h = '', run = null; const F = S.doc.flow();
        const flush = () => {
            if (!run) return; const s = run.list.map(HwpDoc.textOf).join('\n');
            if (s.trim() || run.list.length > 1) { const k = run.list.map((p) => S.res.mark.get(p)); h += `<div class="mr-pg${k.includes('user') ? ' u' : k.includes('check') ? ' c' : k.includes('auto') ? ' a' : ''}" contenteditable="plaintext-only" spellcheck="false" data-e="${ref({ sec: run.sec, list: run.list, was: s })}">${show(s)}</div>`; }
            run = null;
        };
        F.forEach((x, i) => {
            const s = HwpDoc.textOf(x.p);
            if (x.tables.length || x.pics) { flush(); if (s.trim()) h += `<div class="mr-pg ro">${show(s)}</div>`; x.tables.forEach((t) => { h += tableHtml(t, x.sec); }); if (x.pics) h += '<div class="mr-pic">그림 (한글에서 바꿔 주세요)</div>'; return; }
            if (run && (run.sec !== x.sec || s.includes(SQ))) flush();
            if (!s.trim() && ((F[i + 1] && !HwpDoc.textOf(F[i + 1].p).trim()) || (F[i - 1] && !HwpDoc.textOf(F[i - 1].p).trim()))) { flush(); if (!h.endsWith('mr-gap"></div>')) h += '<div class="mr-gap"></div>'; return; }   // 빈 줄이 이어진 곳은 작은 틈으로
            run = run || { sec: x.sec, list: [] }; run.list.push(x.p);
        });
        flush();
        $('mrScroll').innerHTML = `<div class="mr-sheet"><div class="mr-paper">${h}</div><aside class="mr-notes" id="mrNotes"></aside></div>`; notes(); redCount();
    }
    function redraw() { const y = $('mrScroll').scrollTop; draw(); $('mrScroll').scrollTop = y; }

    // ── 보고서 옆 메모: 프로그램 값 ↔ 사업소 엑셀 값 ──
    let TH = 0.5; try { TH = +localStorage.getItem('mr_diff_th_v1') || 0.5; } catch (e) { /* 없으면 0.5 */ }
    /** 유수율이 TH %p 넘게 다르거나 공급량·부과량이 3% 넘게 다른 블록 (보고서에 나오는 차례) */
    function diffs() {
        if (!S.doc || !S.plant || !S.ym) return [];
        const { y, m } = S.ym, far = (a, b) => a == null || Math.abs(a - b) > 0.03 * b;
        return yieldRows(S.doc).map((x) => ({ ...x, p: prog(x.b, y, m), x: xlOf(S.plant, x.b, y, m) })).filter((d) => d.x && (d.p.y == null || Math.abs(d.x.y - d.p.y) >= TH - 1e-9 || far(d.p.s, d.x.s) || far(d.p.b, d.x.b)));
    }
    function notes() {
        const el = $('mrNotes'); if (!el) return; $('mrScroll').querySelectorAll('.mr-df').forEach((n) => n.classList.remove('mr-df'));
        const { y, m } = S.ym, has = S.plant && S.plant.y === y && Object.values(S.plant.blk || {}).some((o) => o[m]); el.hidden = !has; if (!has) return;
        const L = diffs(), f = (v, d) => (v == null ? '-' : fmt(v, d));
        el.innerHTML = `<div class="mr-nh"><b>${m}월 값이 다른 블록 ${L.length}개</b><span>프로그램 ↔ 사업소 엑셀</span><label>유수율 차이 <select id="mrTh">${[0.3, 0.5, 1, 2, 3, 5].map((v) => `<option value="${v}"${v === TH ? ' selected' : ''}>${v}%p</option>`).join('')}</select> 이상</label><small>공급량·부과량이 3% 넘게 다른 블록도 적습니다. 메모는 한글 파일에 들어가지 않습니다.</small></div>`
            + L.map((d, i) => {
                const now = num(d.t.get(d.r, 6)), st = now === d.x.y && now !== d.p.y ? 'x' : now === d.p.y ? 'p' : 'u', row = (n, o, c) => `<tr class="${c}"><th>${n}</th><td${far2(d.p.s, d.x.s)}>${f(o.s, 0)}</td><td${far2(d.p.b, d.x.b)}>${f(o.b, 0)}</td><td>${f(o.y, 1)}</td></tr>`, g = d.p.y == null ? null : +(d.x.y - d.p.y).toFixed(1);
                return `<div class="mr-note ${st}" data-n="${i}"><div class="t"><b>${esc(d.b)}</b><em>${g == null ? '프로그램 값 없음' : g === 0 ? '유수율 같음' : `엑셀이 ${Math.abs(g).toFixed(1)}%p ${g > 0 ? '높음' : '낮음'}`}</em></div><table><tr><th></th><td>공급량</td><td>부과량</td><td>유수율</td></tr>${row('프로그램', d.p, 'p')}${row('엑셀', d.x, 'x')}</table>${d.p.est ? '<small>프로그램 공급량은 자료가 없어 직전 7일 평균</small>' : ''}${st === 'u' ? `<small>지금 보고서: ${now == null ? '빈칸' : now.toFixed(1) + '%'} (직접 입력)</small>` : ''}<div class="b"><button type="button" data-v="p"${d.p.y == null ? ' disabled' : ''} aria-pressed="${st === 'p'}">프로그램 값</button><button type="button" data-v="x" aria-pressed="${st === 'x'}">엑셀 값</button></div></div>`;
            }).join('');
        $('mrTh').onchange = (e) => { TH = +e.target.value; try { localStorage.setItem('mr_diff_th_v1', TH); } catch (q) { /* 기억만 못 함 */ } notes(); };
        el.querySelectorAll('.mr-note').forEach((n) => { const d = L[+n.dataset.n]; n.querySelectorAll('[data-v]').forEach((b) => { b.onclick = () => { if (b.getAttribute('aria-pressed') !== 'true') choose(d.b, b.dataset.v); }; }); n.querySelector('.t').onclick = () => { const c = cellEl(d); if (c) { c.scrollIntoView({ block: 'center', behavior: 'smooth' }); c.focus({ preventScroll: true }); } }; });
        L.forEach((d) => { const c = cellEl(d); if (c) c.classList.add('mr-df'); });
        place(L);
    }
    const far2 = (a, b) => (a == null || Math.abs(a - b) > 0.005 * b ? ' class="d"' : '');
    const cellEl = (d) => { const i = refs.findIndex((q) => q.t === d.t && q.r === d.r && q.c === 6); return i < 0 ? null : $('mrScroll').querySelector(`[data-e="${i}"]`); };
    /** 메모를 해당 줄 옆에, 겹치면 아래로 밀어 놓음 */
    function place(L) {
        const el = $('mrNotes'); if (!el || el.hidden || getComputedStyle(el).position !== 'relative') return;
        L = L || diffs(); const top = el.getBoundingClientRect().top; let at = 0;
        const N = [...el.querySelectorAll('.mr-note')], want = N.map((n) => { const c = cellEl(L[+n.dataset.n]); return c ? c.getBoundingClientRect().top - top - 8 : 0; });
        N.forEach((n, i) => { const y = Math.max(want[i], at); n.style.top = y + 'px'; at = y + n.offsetHeight + 7; });
        const h = el.querySelector('.mr-nh'); if (N.length) h.style.top = Math.max(0, parseFloat(N[0].style.top) - h.offsetHeight - 9) + 'px';
        el.style.minHeight = at + 'px';
    }
    /** 저장했다가 다시 연 보고서: 프로그램 값과 다른 칸을 '직접 고친 칸'으로 보고 지킴 (엑셀 값과 같은 블록은 엑셀을 고른 것으로) */
    function learn() {
        const { y, m } = S.ym, R = S.res; if (!R.raw) return; if (stateOf(S.doc, y, m)) { R.raw = false; return; }
        yieldRows(S.doc).forEach((d) => { const now = num(d.t.get(d.r, 6)), p = prog(d.b, y, m), x = xlOf(S.plant, d.b, y, m); if (x && now === x.y && now !== p.y) OV.set(`${d.b}|${y}-${m}`, x); });
        const D2 = HwpDoc.open(S.base.u); build(D2, y, m, { plant: S.plant, work: S.work });
        const A = S.doc.tables(), B = D2.tables(), user = (n) => { if (!R.mark.has(n)) R.mark.set(n, 'user'); }, isLow = (t) => t.cols === 10 && sq(t.get(0, 1)) === '소블록', lb = {};
        B.filter(isLow).forEach((t) => { for (let r = 1; r < t.rows; r++) lb[sq(t.get(r, 1))] = [t, r]; });
        A.forEach((t, i) => {
            const q = B[i];
            if (isLow(t)) { for (let r = 1; r < t.rows; r++) { const w = lb[sq(t.get(r, 1))]; if (w) for (let c = 2; c < 9; c++) if (t.get(r, c) !== w[0].get(w[1], c)) user(t.cell(r, c).lh); } } else if (q && q.rows === t.rows && q.cols === t.cols) t.cells.forEach((x) => { if (t.get(x.r, x.c) !== q.get(x.r, x.c)) user(x.lh); });
        });
        R.raw = false;
    }
    function choose(b, v) {
        busy('보고서에 반영하는 중…', async () => {
            commitAll(); learn();
            const { y, m } = S.ym, k = `${b}|${y}-${m}`, M = S.res.mark, D = S.doc; if (v === 'x') OV.set(k, xlOf(S.plant, b, y, m)); else OV.delete(k);
            // 이 블록 칸은 고른 값으로 (전에 직접 고친 표시를 지움)
            const free = (t, r, C) => C.forEach((c) => { const n = t.cell(r, c); if (n && M.get(n.lh) === 'user') M.delete(n.lh); });
            yieldRows(D).filter((d) => d.b === b).forEach((d) => free(d.t, d.r, [6]));
            D.tables().filter((t) => t.cols === 10 && sq(t.get(0, 1)) === '소블록').forEach((t) => { for (let r = 1; r < t.rows; r++) if (sq(t.get(r, 1)) === b) free(t, r, [4, 5, 6, 8, 9]); });
            const F = D.flow(), i = F.findIndex((x) => /현황분석\s*$/.test(HwpDoc.textOf(x.p))), txt = F.slice(i + 1, i + 8).some((x) => M.get(x.p) === 'check') && !F.slice(i + 1, i + 8).some((x) => M.get(x.p) === 'user');
            S.res = build(D, y, m, { plant: S.plant, work: S.work, keep: M, refill: i >= 0 && (txt || !!stateOf(D, y, m)), prev: prevU() }); S.dirty = true; redraw(); side();
            msg(`${b}을 ${v === 'x' ? '사업소 엑셀' : '프로그램'} 값으로 바꾸고 합계·분류·80% 미만 표를 다시 맞췄습니다${txt ? '' : ' (현황분석 문장은 그대로 두었습니다)'}`, 'ok');
        });
    }
    function nav() {
        const el = $('mrNav'); if (!el || !S.res) return; const L = [];
        $('mrScroll').querySelectorAll('.mr-paper > .mr-pg, .mr-paper > table').forEach((n) => {
            if (n.tagName === 'TABLE') { if (n.rows.length === 1 && n.rows[0].cells.length === 3) L.push([n, n.textContent.trim().replace(/\s+/g, ' '), 1]); return; }
            const s = n.textContent.split('\n').find((q) => q.includes('▣')); if (s) L.push([n, s.replace(/▣/, '').trim().slice(0, 30), 0]);
        });
        L.forEach(([n, t, big]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; if (big) b.className = 'big'; b.onclick = () => { $('mrScroll').scrollTo({ top: n.getBoundingClientRect().top - $('mrScroll').getBoundingClientRect().top + $('mrScroll').scrollTop - 14, behavior: 'smooth' }); }; el.appendChild(b); });
    }
    function readEl(el, was) { let s = back(el.innerText); if (s.endsWith('\n') && !was.endsWith('\n')) s = s.slice(0, -1); return s; }
    function commit(el) {
        const o = refs[+el.dataset.e]; if (!o || o.table) return;
        const s = readEl(el, o.was.replace(/\v/g, '\n')); if (s === o.was.replace(/\v/g, '\n')) return;
        const mk = S.res.mark; S.dirty = true;
        if (o.t) {
            o.t.set(o.r, o.c, s); mk.set(o.t.cell(o.r, o.c).lh, 'user'); o.was = cellText(o.t.cell(o.r, o.c)); el.className = 'mr-c u';
            const t = o.t, put = (q, r, c, v) => { if (mk.get(q.cell(r, c).lh) === 'user' && !(r === o.r && c === o.c) && num(q.get(r, c)) == null) return; q.set(r, c, v); mk.set(q.cell(r, c).lh, 'auto'); paint(q, r, c); };
            if (t.cols === 4 && sq(t.get(0, 1)) === '전월(%)' && o.c < 3 && !(o.r === 3 && o.c === 2)) calcRate(t, put);
            else if (sq(t.get(0, 2)) === '수량' && sq(t.get(0, 4)) === '금월' && (o.c === 3 || o.c === 4) && num(t.get(o.r, 2)) != null) { calcWork(t, o.r, put); attach(t, (q, r, c, v) => { if (mk.get(q.cell(r, c).lh) !== 'user') put(q, r, c, v); }); }
            if (t.cols === 8 && sq(t.get(0, 2)) === '소블록' && (o.c === 5 || o.c === 6)) { paintRow(S.doc, t, o.r); [5, 6].forEach((c) => { const q = elAt(t, o.r, c); if (q) q.classList.toggle('rd', S.doc.cellRed(t.cell(o.r, c))); }); redCount(); }
            if (t.cols === 8 && o.c === 6) setTimeout(notes, 0);
        } else {
            o.list = S.doc.setParas(o.sec, o.list, s.split('\n')); o.list.forEach((p) => mk.set(p, 'user')); o.was = o.list.map(HwpDoc.textOf).join('\n'); el.className = 'mr-pg u';
        }
    }
    const elAt = (t, r, c) => { const i = refs.findIndex((q) => q.t === t && q.r === r && q.c === c); return i >= 0 ? $('mrScroll').querySelector(`[data-e="${i}"]`) : null; };
    const redCount = () => { const b = $('mrRedN'); if (b) b.textContent = `${yieldRows(S.doc).filter((x) => S.doc.cellRed(x.t.cell(x.r, 6))).length}개`; };
    function paint(t, r, c) { const i = refs.findIndex((q) => q.t === t && q.r === r && q.c === c), el = i >= 0 && $('mrScroll').querySelector(`[data-e="${i}"]`); if (el) { refs[i].was = cellText(t.cell(r, c)); el.textContent = show2(refs[i].was); el.className = 'mr-c a'; } }
    const show2 = (s) => s.split(SQ).join('▣').replace(/\v/g, '\n');
    const commitAll = () => $('mrScroll').querySelectorAll('[data-e]').forEach(commit);
    function rowOp(k) {
        const el = S.at, o = el && refs[+el.dataset.e]; if (!o || !o.t) return; commit(el);
        const x = o.t.cell(o.r, o.c), last = x.r + x.rs - 1;
        if (k === 'del') { if (o.t.rows < 3 || o.r === 0) { msg('이 줄은 지울 수 없습니다', 'warn'); return; } o.t.delRow(o.r); } else o.t.addRow(last);
        S.dirty = true; const top = $('mrScroll').scrollTop; draw(); $('mrScroll').scrollTop = top; $('mrRows').hidden = true; S.at = null;
        const n = $('mrScroll').querySelector(`[data-e="${refs.findIndex((q) => q.t === o.t && q.r === (k === 'del' ? Math.min(o.r, o.t.rows - 1) : last + 1) && q.c >= o.c)}"]`); if (n) n.focus();
    }
    // 5.관망관리 누수관리의 미수리 → '참고2 미수리 현황'
    function leaks() { try { return NetManage.records('leak').filter((r) => r.st === 'todo'); } catch (e) { return []; } }
    async function fillLeaks() {
        if (window.NetManage && NetManage.need) await NetManage.need(6000);   // 관망관리 기록은 필요할 때 받음
        commitAll();
        const t = S.doc.tables().find((x) => x.cols === 5 && sq(x.get(0, 0)) === '탐사번호'); if (!t) { msg("보고서에 '미수리 현황' 표가 없습니다", 'warn'); return; }
        const memo5 = {}; for (let r = 1; r < t.rows; r++) memo5[sq(t.get(r, 0))] = t.get(r, 4);
        const L = leaks().map((r) => ({ n: String((r.f || {}).sno || r.no || ''), d: String((r.f || {}).date || ''), b: (r.f || {}).blk || '', a: String((r.f || {}).addr || '').replace(/^(경상남도|경남)?\s*김해시\s*/, '') })).sort((a, b) => a.d.localeCompare(b.d) || (parseInt(a.n, 10) || 0) - (parseInt(b.n, 10) || 0));
        if (!confirm(`미수리 현황 표(${t.rows - 1}건)를 5.관망관리 누수관리의 미수리 ${L.length}건으로 바꿀까요?`)) return;
        while (t.rows - 1 < L.length) t.addRow(t.rows - 1); while (t.rows - 1 > L.length && t.rows > 2) t.delRow(t.rows - 1);
        L.forEach((x, i) => [x.n, x.d.replace(/-/g, '.'), x.b, x.a, memo5[sq(x.n)] || ''].forEach((s, c) => { t.set(i + 1, c, s); S.res.mark.set(t.cell(i + 1, c).lh, 'auto'); }));
        S.dirty = true; draw(); side(); msg(`미수리 현황에 ${L.length}건을 넣었습니다`, 'ok');
    }

    // ── 저장 ──
    /** 지정한 폴더에 저장(같은 이름이 있으면 물음, 폴더가 없으면 내려받기) → 저장한 파일 이름, 취소하면 '' */
    async function put(out, n0) {
        let name = n0 + '.hwp';
        if (!S.dir) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([out], { type: 'application/x-hwp' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return name; }
        const names = new Set((await entries(S.dir)).f.map((x) => x[0]));
        if (names.has(name)) { const ow = await ask(name); if (!ow) return ''; if (ow === 'new') { let i = 2; while (names.has(`${n0}_${i}.hwp`)) i++; name = `${n0}_${i}.hwp`; } }
        try {
            if ((await S.dir.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('폴더에 저장하도록 허용해 주세요');
            const h = await S.dir.getFileHandle(name, { create: true }), w = await h.createWritable(); await w.write(out); await w.close();
            const f = await h.getFile(); if (f.size !== out.length) throw new Error('파일이 온전히 저장되지 않았습니다');
        } catch (e) { if (['NoModificationAllowedError', 'InvalidStateError', 'NotReadableError'].includes(e.name)) throw new Error(`'${name}'이 한글에서 열려 있으면 닫고 다시 저장해 주세요`); throw e; }
        return name;
    }
    async function saveFile() {
        if (!S.doc) return; if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); commitAll();
        busy('한글 파일을 저장하는 중…', async () => {
            const out = await S.doc.save(), n0 = `1. 월간공정보고(${p2(S.ym.m)}월)`; let name;
            const chk = docYM(HwpDoc.open(out)); if (!chk || chk.m !== S.ym.m) throw new Error('저장할 파일을 다시 읽어 보니 내용이 맞지 않아 저장하지 않았습니다');
            name = await put(out, n0); if (!name) { msg(''); return; }
            S.dirty = false; if (!S.dir) { msg(`'${name}' 파일을 내려받았습니다`, 'ok'); return; }
            S.mine = { name, u: out, ym: { ...S.ym } }; S.base = S.mine; side();
            msg(`'${S.dir.name}' 폴더에 '${name}' 파일을 저장했습니다`, 'ok');
        });
    }
    function ask(name) {
        return new Promise((res) => {
            const b = document.createElement('div'); b.className = 'mr-ask'; b.innerHTML = `<div><b>같은 이름의 파일이 이미 있습니다</b><p>${esc(name)}</p><div><button data-v="new" class="main">다른 이름으로 저장</button><button data-v="over">덮어쓰기</button><button data-v="">취소</button></div></div>`;
            b.onclick = (e) => { const q = e.target.closest('button'); if (!q && e.target !== b) return; b.remove(); res(q ? q.dataset.v : ''); }; S.root.appendChild(b);
        });
    }
    window.MonthlyReport = { onShow() { ui(); if (!S.doc) side(); }, _: { S, build, readWork, readPlant, readLeak, leakOf, diffs, OV, docYM, stateOf, sentences, useDir, folderYM, commitAll } };
})();
