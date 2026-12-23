/**
 * 11. 월간공정보고 (2026-12-23 사용자 요청)
 *  - 폴더를 지정하면(예: '26년12월(11월 공정보고)') 지난달 한글 보고서를 바탕으로 그 달 보고서를 만들어 그 폴더에 저장.
 *  - 유수율 뒷부분은 2.유수율분석과 같은 계산식(computeDynamicYieldSeries)으로 채우고, 계획·수행 내용은 화면에서 직접 고침.
 *  - 한글 파일 읽기·쓰기는 js/hwpDoc.js. 보고서 내용은 클라우드·공개 저장소로 나가지 않고 이 PC 폴더에만 저장됨.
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
    function val(b, y, m) {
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

    function build(D, y, m, ctx) {
        const from = docYM(D), mark = new Map(), note = [], pv = step(y, m, -1), p2v = step(y, m, -2), nx = step(y, m, 1);
        if (!from) throw new Error('월간공정보고 한글 파일이 아닌 것 같습니다 (표지에서 \'월간공정보고서(○월)\'을 찾지 못함)');
        const same = from.y === y && from.m === m, next = from.y === pv.y && from.m === pv.m;
        const put = (t, r, c, s, how) => { if (!t.cell(r, c)) return; t.set(r, c, s); mark.set(t.cell(r, c).lh, how || 'auto'); };
        const para = (p, s, how) => { if (HwpDoc.setText(p, s) || how === 'check') mark.set(p, how || 'auto'); };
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
        if (rate && ctx.work) { if (ctx.work.plan != null) put(rate, 1, 2, fmt(ctx.work.plan, 2)); if (ctx.work.real != null) put(rate, 2, 2, fmt(ctx.work.real, 2)); }
        if (rate) calcRate(rate, put);

        // 과업수행결과
        const work = T.find((t) => sq(t.get(0, 0)) === '구분' && sq(t.get(0, 2)) === '수량' && sq(t.get(0, 4)) === '금월');
        if (work) {
            const seen = new Set();
            for (let r = 1; r < work.rows; r++) {
                if (num(work.get(r, 2)) == null || (!sq(work.get(r, 5)) && !sq(work.get(r, 6)))) continue;
                if (!same) { put(work, r, 3, next ? work.get(r, 5) : ''); put(work, r, 4, '-', 'check'); }
                const k = item(work.get(r, 0));
                if (ctx.work && k in ctx.work.item) { const v = ctx.work.item[k]; put(work, r, 4, v ? short(v) : '-'); seen.add(k); }
                calcWork(work, r, put);
            }
            if (ctx.work) { const miss = Object.keys(ctx.work.item).filter((k) => ctx.work.item[k] && !seen.has(k)); if (miss.length) note.push(`공정율 엑셀의 '${miss.join(', ')}'은 보고서 표에 같은 이름이 없어 넣지 못했습니다`); }
        }

        // 추진내역: 지난달 '진행 계획'을 이번 달 '추진 현황'으로 옮겨 두고 직접 고침
        const plan = T.find((t) => t.cols === 4 && /추진\s*현황/.test(t.get(0, 1) || ''));
        if (plan && !same) {
            const to = (s, a, b) => s.replace(new RegExp(`(^|\\D)0?${a}월`, 'g'), `$1${p2(b)}월`);
            put(plan, 0, 1, `${M} 과업 추진 현황`); put(plan, 0, 2, `${p2(nx.m)}월 과업 진행 계획`);
            for (let r = 1; r < plan.rows; r++) { const s = plan.get(r, 2); if (s == null) continue; const was = step(from.y, from.m, 1).m; put(plan, r, 1, to(s, was, m), 'check'); put(plan, r, 2, to(s, was, nx.m), 'check'); }
        }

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
            let z = null;
            put(t, 0, 5, `유수율(%)\n(${p2(pv.m)}월)`); put(t, 0, 6, `유수율(%)\n(${M})`);
            for (let r = 1; r < t.rows; r++) {
                const a = t.get(r, 0); if (a) z = REG.find((q) => a.includes(q)) || z;
                const b = sq(t.get(r, 2));
                if (!b) { regRow.push([t, r, z]); continue; }
                const std = t.get(r, 3), tg = sq(t.get(r, 4)), g = tg.match(/^(\d+(?:\.\d+)?)/);
                const o = { b, z, std, tg: g ? (+g[1]).toFixed(1) : '' }; list.push(o); byName[b] = o;
                if (!same) put(t, r, 5, next ? t.get(r, 6) : fmt(V(b, pv, 'y'), 1));
                put(t, r, 6, fmt(V(b, cur, 'y'), 1), val(b, y, m).est ? 'check' : 'auto');
            }
        });
        if (!list.length) throw new Error('보고서에서 계통별 유수율 표를 찾지 못했습니다');
        const sums = {};
        const reg = (z, q) => {
            const k = z + q.y + q.m; if (sums[k]) return sums[k];
            const o = { s: 0, b: 0, m: 0 };
            (z === '총괄' ? REG.map((w) => reg(w, q)) : list.filter((x) => x.z === z && !NO_SUM.includes(x.b)).map((x) => val(x.b, q.y, q.m))).forEach((v) => { ['s', 'b', 'm'].forEach((f) => { o[f] += v[f] || 0; }); });
            ['s', 'b', 'm'].forEach((f) => { if (!o[f]) o[f] = null; });
            o.y = o.s && o.b ? o.b / o.s * 100 : null;
            return (sums[k] = o);
        };
        const KS = ['s', 'b', 'y', 'm'], D0 = { s: 0, b: 0, y: 1, m: 0 };

        // 과업대상지역 최근 3개월
        const three = T.find((t) => t.cols === 6 && t.rows === 17 && sq(t.get(1, 0)) === '총괄' && !/초기/.test(t.get(0, 2)));
        const before = {};
        if (three) {
            const qs = [p2v, pv, cur];
            const was = {}; for (let r = 1; r < 17; r++) was[r] = [2, 3, 4].map((c) => three.get(r, c));
            qs.forEach((q, i) => { if (!same || i === 2) put(three, 0, 2 + i, `${q.m}월`); });
            ['총괄', ...REG].forEach((z, g) => KS.forEach((k, j) => {
                const r = 1 + g * 4 + j;
                if (!same) { put(three, r, 2, next ? was[r][1] : fmt(reg(z, p2v)[k], z === '덕산' && k === 'm' ? 1 : D0[k])); put(three, r, 3, next ? was[r][2] : fmt(reg(z, pv)[k], z === '덕산' && k === 'm' ? 1 : D0[k])); }
                put(three, r, 4, fmt(reg(z, cur)[k], z === '덕산' && k === 'm' ? 1 : D0[k]));
                (before[z] = before[z] || {})[k] = num(three.get(r, 3)); (before[z].now = before[z].now || {})[k] = num(three.get(r, 4));
            }));
        }
        regRow.forEach(([t, r, z]) => { if (!same) put(t, r, 5, next ? t.get(r, 6) : fmt(reg(z, pv).y, 1)); put(t, r, 6, fmt(reg(z, cur).y, 1)); });

        // 구산2·3·4
        const gu = T.find((t) => t.cols === 6 && t.rows === 17 && /초기/.test(t.get(0, 2) || ''));
        if (gu) {
            const bs = ['구산2', '구산3', '구산4'], tot = (q) => { const o = { s: 0, b: 0, m: 0 }; bs.forEach((b) => ['s', 'b', 'm'].forEach((k) => { o[k] += val(b, q.y, q.m)[k] || 0; })); o.y = o.s ? o.b / o.s * 100 : null; if (!o.b) { o.b = null; o.y = null; } if (!o.s) o.s = o.m = null; return o; };
            if (!same) put(gu, 0, 3, `${pv.y % 100}.${p2(pv.m)}월`); put(gu, 0, 4, `${y % 100}.${M}`);
            ['총괄', ...bs].forEach((b, g) => KS.forEach((k, j) => {
                const r = 1 + g * 4 + j, d = k === 'y' || k === 'm' ? 1 : 0, f = (q) => (g ? val(b, q.y, q.m) : tot(q))[k];
                if (!same) put(gu, r, 3, next ? gu.get(r, 4) : fmt(f(pv), d));
                put(gu, r, 4, fmt(f(cur), d));
            }));
            const w = tot(cur), x = F().find((q) => /목표절감량\(유수율\)/.test(HwpDoc.textOf(q.p)));
            if (x && w.s && w.b) { const s = HwpDoc.textOf(x.p), g = s.match(/\((\d+(?:\.\d+)?)%\)/); if (g) para(x.p, s.replace(/:\s*-?[\d.,]+/, `: ${fmt(save(+g[1], w.s, w.b), 0)}`)); }
        }

        // 현대화(진영) 월 합계
        const mod = T.find((t) => t.cols === 15 && /^\d\d\.\d\d월/.test(sq(t.get(0, 3))));
        if (mod) {
            let c = -1; for (let i = 3; i < mod.cols; i++) if (sq(mod.get(0, i)) === `${y % 100}.${M}`) c = i;
            if (c < 0) note.push(`현대화블록 표에 '${y % 100}.${M}' 칸이 없어 채우지 못했습니다`);
            else {
                const days = Math.round((Date.UTC(y, m - 1, 15) - Date.UTC(pv.y, pv.m - 1, 15)) / 864e5), at = {};
                for (let r = 1; r < mod.rows; r += 4) at[sq(mod.get(r, 0))] = r;
                const setM = (r, s, b) => { put(mod, r, c, s == null ? '' : fmt(s, 0), s == null ? 'check' : 0); put(mod, r + 1, c, b == null ? '' : fmt(b, 0), b == null ? 'check' : 0); put(mod, r + 2, c, s && b ? fmt(b / s * 100, 1) : '', s && b ? 0 : 'check'); };
                const five = ['진영3', '진영4', '진영5', '진영6', '진영7'].filter((b) => at[b]); let ss = 0, bb = 0, full = true;
                five.forEach((b) => {
                    const v = val(b, y, m), s = v.rs == null ? null : v.rs * days, q = v.rb == null ? null : v.rb * days; if (s == null || q == null) full = false; ss += s || 0; bb += q || 0; setM(at[b], s, q);
                    const sum = (r) => { let t = 0; for (let i = 3; i <= c; i++) t += num(mod.get(r, i)) || 0; return t; }, s1 = sum(at[b]), b1 = sum(at[b] + 1);
                    put(mod, at[b], 2, fmt(s1, 0)); put(mod, at[b] + 1, 2, fmt(b1, 0)); put(mod, at[b] + 2, 2, s1 && b1 ? fmt(b1 / s1 * 100, 1) : '');
                });
                // 진영3-7 통합 유량계: 구역외(블록외) = 3-7 − 소블록 합. 구역외 부과량은 26년 11월 부과 자료부터 규칙이 정해지지 않아 비움
                const j = val('진영3-7', y, m), js = j.rs == null ? null : j.rs * days, oc = window.getEffectiveCharge && (y < 2026 || (y === 2026 && m <= 10)) ? getEffectiveCharge(`${y % 100}년 ${m}월`, '진영배수지') : null;
                const ob = oc && oc.avg > 0 && oc.avg < 20000 ? oc.avg * days : null;
                if (at['진영3-7']) setM(at['진영3-7'], js, full && ob != null ? bb + ob : null);
                if (at['블록외']) setM(at['블록외'], js != null && full ? js - ss : null, ob);
                if (ob == null) note.push('진영 블록외(구역외) 부과량은 26년 11월 자료부터 기준이 정해지지 않아 비워 두었습니다');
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
                    [o.b, o.std2, o.tg2, fmt(o.v.y, 1), fmt(o.v.s, 0), fmt(o.v.b, 0), fmt(o.v.m, z === '덕산' ? 1 : d[3]), o.sv == null ? '' : fmt(o.sv, 1), o.rank ? `${o.rank}순위` : ''].forEach((s, c) => put(t, r, c + 1, s, how));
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
            const S = sentences(m, before, list, (b) => { const q = yt.map((t) => { for (let r = 1; r < t.rows; r++) if (sq(t.get(r, 2)) === b) return num(t.get(r, 5)); return undefined; }).find((v) => v !== undefined); return q; });
            if (L.length && S && !(same && !ctx.refill)) D.setParas(f[i].sec, L, S).forEach((p) => mark.set(p, 'check'));
            else if (L.length && !S) L.forEach((p) => mark.set(p, 'check'));
        }
        return { mark, note, gap: [...gap], from, same, next, rank, list };
    }
    const save = (t, s, b) => (t / 100 * s - b) / (t / 100) / 24;
    const item = (s) => sq(s).replace(/^(\(\d+\)|\d+[).]|[가-힣][.)])/, '');
    const short = (v) => fmt(v, Math.abs(v - Math.round(v)) < 0.05 ? 0 : 1);
    function calcRate(t, put) { const a = num(t.get(3, 1)), b = num(t.get(2, 2)); if (a != null && b != null) put(t, 3, 2, fmt(a + b, 2)); }
    function calcWork(t, r, put) {
        const all = num(t.get(r, 2)), a = num(t.get(r, 3)) || 0, b = num(t.get(r, 4)) || 0, s = a + b;
        put(t, r, 5, s ? short(s) : '-'); if (all != null) put(t, r, 6, all - s > 0.04 ? short(all - s) : '-');
    }
    function sentences(m, x, list, was) {
        const z = x['총괄']; if (!z || z.y == null || !z.now || z.now.y == null || !z.s || !z.b || !z.m) return null;
        const pt = (a, b) => { const d = +(b - a).toFixed(1); return d > 0 ? `${d.toFixed(1)}%p 상승` : d < 0 ? `${(-d).toFixed(1)}%p 하락` : '변동 없음'; };
        const rt = (a, b) => { const d = +((b - a) / a * 100).toFixed(1); return d > 0 ? `${d.toFixed(1)}% 증가` : d < 0 ? `${(-d).toFixed(1)}% 감소` : '변동 없음'; };
        const n = z.now, dy = n.y - z.y;
        const a = `◦ ${m}월 과업대상지역 유수율은 ${n.y.toFixed(1)}%로 전월 대비 ${pt(z.y, n.y)}하였으며, 전월 대비 공급량은 ${rt(z.s, n.s)}, 부과량은 ${rt(z.b, n.b)}하였다. 야간최소유량은 ${fmt(z.m, 0)}㎥/h에서 ${fmt(n.m, 0)}㎥/h로 ${rt(z.m, n.m)}하였다.`.replace(/변동 없음하였/g, '변동이 없었');
        const b = `◦ 권역별 유수율은 ${REG.map((q) => `${q}권역 ${x[q].now.y == null ? '-' : x[q].now.y.toFixed(1)}%(${pt(x[q].y || 0, x[q].now.y || 0)})`).join(', ')}이며, 야간최소유량은 ${REG.map((q) => `${q}권역 ${rt(x[q].m || 1, x[q].now.m || 0)}`).join(', ')}로 나타났다.`;
        const drop = list.filter((o) => o.v.y != null && o.v.y <= 100).map((o) => [o.b, o.v.y - (was(o.b) == null ? o.v.y : was(o.b))]).filter((q) => q[1] <= -3).sort((p, q) => p[1] - q[1]).slice(0, 5);
        const lo = REG.slice().sort((p, q) => (x[p].now.y || 999) - (x[q].now.y || 999))[0];
        const c = `◦ 유수율이 낮은 ${lo}권역(${x[lo].now.y == null ? '-' : x[lo].now.y.toFixed(1)}%)${drop.length ? `과 전월보다 유수율이 크게 떨어진 블록(${drop.map((q) => `${q[0]} ${(-q[1]).toFixed(1)}%p`).join(', ')})` : ''}을 중심으로 공급량·부과량 변동 분석 및 집중 누수탐사가 필요한 것으로 판단된다.`;
        return dy === dy ? [a, b, c] : null;
    }

    // ── 엑셀 읽기 ──
    const rowsOf = (wb, nm) => XLSX.utils.sheet_to_json(wb.Sheets[nm], { header: 1, raw: true, defval: null });
    function readWork(ab) {                                 // 월간공정율(김해관망)-N월.xlsx
        const wb = XLSX.read(ab, { type: 'array' });
        for (const nm of wb.SheetNames) {
            const R = rowsOf(wb, nm), h = R.findIndex((r) => r && r.some((c) => sq(c) === '금월실행')); if (h < 0) continue;
            const c = R[h].findIndex((x) => sq(x) === '금월실행'), a = R[h].findIndex((x) => sq(x) === '공종'), o = { item: {}, plan: null, real: null };
            for (let i = h + 1; i < R.length; i++) {
                const r = R[i] || [], k = item(r[a] || ''); if (k && typeof r[c] === 'number' && !(k in o.item)) o.item[k] = Math.round(r[c] * 1000) / 1000;
                r.forEach((x, j) => { if (sq(x) === '계획' && typeof r[j + 1] === 'number') { o.plan = r[j + 1]; const n = R[i + 1] || []; if (sq(n[j]) === '실행' && typeof n[j + 1] === 'number') o.real = n[j + 1]; } });
            }
            return o;
        }
        throw new Error("'금월실행' 칸이 있는 시트를 찾지 못했습니다");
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
        return { y, row, sum: (m) => { const t = Array(8).fill(0); for (let k = 1; k <= m; k++) { if (!raw[k]) return null; raw[k].forEach((x, i) => { t[i] += x; }); } return calc(t); }, name };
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
    const S = { root: null, parent: null, dir: null, ym: null, base: null, doc: null, res: null, plant: null, work: null, workName: '', dirty: false, subs: [] };
    const ST = { busy: 0 };
    function ui() {
        if (S.root) return;
        const el = $('monthlyReportViewContainer'); S.root = el;
        el.innerHTML = `<div class="mr-wrap">
          <aside class="mr-side" id="mrSide"></aside>
          <section class="mr-main">
            <div class="mr-bar"><div class="mr-title" id="mrTitle">월간공정보고</div>
              <div class="mr-legend" id="mrLegend" hidden><span class="a">자동으로 채움</span><span class="c">확인·직접 입력</span><span class="u">내가 고침</span></div>
              <div class="mr-rows" id="mrRows" hidden><button type="button" data-row="add">아래에 줄 추가</button><button type="button" data-row="del">이 줄 지우기</button></div>
              <button type="button" class="mr-save" id="mrSave" disabled><i class="fa-solid fa-floppy-disk"></i> 한글 파일로 저장</button></div>
            <div class="mr-msg" id="mrMsg" hidden></div>
            <div class="mr-scroll" id="mrScroll"></div>
          </section></div>`;
        side(); empty();
        $('mrSave').onclick = saveFile;
        $('mrSide').addEventListener('click', onSide); $('mrSide').addEventListener('change', onSideChange);
        const sc = $('mrScroll');
        sc.addEventListener('focusin', (e) => { const c = e.target.closest('[data-c]'); S.at = c; $('mrRows').hidden = !c; });
        sc.addEventListener('focusout', (e) => { const x = e.target.closest('[data-e]'); if (x) commit(x); setTimeout(() => { if (!sc.contains(document.activeElement)) $('mrRows').hidden = true; }, 0); });
        sc.addEventListener('input', () => { S.dirty = true; });
        $('mrRows').addEventListener('mousedown', (e) => e.preventDefault());
        $('mrRows').addEventListener('click', (e) => { const b = e.target.closest('[data-row]'); if (b) rowOp(b.dataset.row); });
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
            ${li(!!S.work, S.work ? `공정율 엑셀: ${esc(S.workName)}` : `공정율 엑셀이 없음 (금월 수량은 직접 입력)`, '<button type="button" data-a="work">고르기</button>')}
            ${li(!!S.plant && S.plant.y === q.y && !!S.plant.row[q.m], S.plant ? (S.plant.y === q.y && S.plant.row[q.m] ? `정수생산량: ${esc(S.plant.name)}` : `${esc(S.plant.name)}에 ${q.m}월 값이 없음`) : '정수생산량 엑셀(권역별 유수율 정리)을 골라 주세요', '<button type="button" data-a="plant">고르기</button>')}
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
        if (a === 'dir') { if (okLose()) pickDir(); } else if (a === 'base') { if (okLose()) pickBase(); } else if (a === 'work') pickXl('work'); else if (a === 'plant') pickXl('plant');
        else if (a === 'last') busy('폴더를 여는 중…', async () => { if ((await S.last.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('폴더 사용을 허용해 주세요'); await useDir(S.last); });
        else if (a === 'swap') { if (okLose()) { S.base = S.base === S.mine ? S.prev : S.mine; busy('보고서를 만드는 중…', make); } }
        else if (a === 'new') busy('폴더를 만드는 중…', newFolder); else if (a === 'leak') fillLeaks(); else if (a === 'again') again();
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
        const w = files.find(([n]) => /공정율/.test(n) && new RegExp(`(^|\\D)0?${S.ym.m}월`).test(n)); if (w) try { S.work = readWork(await (await w[1].getFile()).arrayBuffer()); S.workName = w[0]; } catch (e) { console.warn('[월간공정보고]', w[0], e.message); }
        const g = files.find(([n]) => /권역별\s*유수율/.test(n)); if (g) try { S.plant = readPlant(await (await g[1].getFile()).arrayBuffer(), g[0]); } catch (e) { console.warn('[월간공정보고]', g[0], e.message); }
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
            const ab = await f.arrayBuffer(); if (k === 'work') { S.work = readWork(ab); S.workName = f.name; } else S.plant = readPlant(ab, f.name);
            if (!S.doc) { side(); msg(''); return; }
            commitAll(); refill(k); });
    }
    /** 고친 내용은 두고 엑셀에서 온 칸만 다시 채움 */
    function refill(k) {
        const D = S.doc, R = S.res, put = (t, r, c, s) => { if (!t.cell(r, c)) return; t.set(r, c, s); R.mark.set(t.cell(r, c).lh, 'auto'); }, T = D.tables(); let n = 0;
        if (k === 'plant') {
            const t = T.find((x) => x.cols === 9 && /정수생산량/.test(x.get(0, 2) || '')), P = S.plant;
            if (P.y !== S.ym.y) throw new Error(`${P.y || '연도 모름'}년 자료입니다. ${S.ym.y}년 파일을 골라 주세요`);
            for (let r = 3; t && r < t.rows; r++) { const x = P.row[parseInt(t.get(r, 1), 10)]; if (x) for (let c = 2; c < 8; c++) { const s = fmt(x[c - 2], c < 4 ? 0 : 1); if (sq(t.get(r, c)) !== s) { put(t, r, c, s); n++; } } }
            const x = P.sum(S.ym.m); if (t && x) { for (let c = 2; c < 8; c++) put(t, 2, c, fmt(x[c - 2], c < 4 ? 0 : 1)); put(t, 2, 8, `01월~${p2(S.ym.m)}월`); }
        } else {
            const a = T.find((x) => x.cols === 4 && sq(x.get(0, 1)) === '전월(%)'), w = T.find((x) => sq(x.get(0, 0)) === '구분' && sq(x.get(0, 2)) === '수량' && sq(x.get(0, 4)) === '금월');
            if (a) { if (S.work.plan != null) put(a, 1, 2, fmt(S.work.plan, 2)); if (S.work.real != null) put(a, 2, 2, fmt(S.work.real, 2)); calcRate(a, put); }
            for (let r = 1; w && r < w.rows; r++) { const q = item(w.get(r, 0)); if (num(w.get(r, 2)) != null && q in S.work.item) { put(w, r, 4, S.work.item[q] ? short(S.work.item[q]) : '-'); calcWork(w, r, put); n++; } }
        }
        S.dirty = true; draw(); side(); msg(`엑셀 값으로 ${n}칸을 채웠습니다`, 'ok');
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
        const R = here ? { mark: new Map(), note: [], gap: [], same: true } : build(D, S.ym.y, S.ym.m, { plant: S.plant, work: S.work });
        S.doc = D; S.res = R; S.dirty = !here;
        $('mrTitle').textContent = `${S.ym.y}년 ${S.ym.m}월 월간공정보고`; $('mrLegend').hidden = false; $('mrSave').disabled = false;
        draw(); side(); $('mrScroll').scrollTop = 0;
        const w = [];
        if (!R.same && !R.next) w.push(`바탕 파일이 ${R.from.y}년 ${R.from.m}월 보고서입니다. 지난달 칸은 프로그램 값으로 채웠습니다`);
        if (R.gap.length) w.push(`값이 없는 블록 ${R.gap.length}개: ${R.gap.slice(0, 8).join(', ')}${R.gap.length > 8 ? ' …' : ''}`);
        msg([...w, ...R.note].join(' · '), w.length || R.note.length ? 'warn' : ''); if (here) msg(`이미 만든 ${S.ym.m}월 보고서를 열었습니다. 이어서 고친 뒤 저장하세요`);
    }
    /** 지금 열린 보고서의 유수율·공급량 칸만 최신 프로그램 값으로 (직접 쓴 글은 그대로) */
    function again() {
        if (!confirm('유수율·공급량·부과량 칸과 80% 미만 블록 표를 프로그램 값으로 다시 채울까요? 이 칸에서 직접 고친 숫자는 바뀝니다. 직접 쓴 글은 그대로 둡니다.')) return;
        commitAll();
        const next = docYM(S.doc); if (next.y !== S.ym.y || next.m !== S.ym.m) { msg('보고 월이 문서와 다릅니다', 'warn'); return; }
        const R = build(S.doc, S.ym.y, S.ym.m, { plant: S.plant, work: S.work }); S.res = R; S.dirty = true; draw(); side();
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
                h += `<td${x.cs > 1 ? ` colspan="${x.cs}"` : ''}${x.rs > 1 ? ` rowspan="${x.rs}"` : ''} class="${(r === 0 && t.rows > 2 ? 'h' : '') + (/\n/.test(s) || s.length > 26 ? ' l' : '')}">${pic ? '<div class="mr-pic">그림 (한글에서 바꿔 주세요)</div>' : ''}<div class="mr-c${cls(x.lh)}" contenteditable="plaintext-only" spellcheck="false" data-c data-e="${ref({ t, r: x.r, c: x.c, was: s })}">${show(s)}</div>${sub.map((q) => tableHtml(q, sec)).join('')}</td>`;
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
        $('mrScroll').innerHTML = `<div class="mr-paper">${h}</div>`;
    }
    function nav() {
        const el = $('mrNav'); if (!el || !S.res) return; const L = [];
        $('mrScroll').querySelectorAll('.mr-paper > .mr-pg, .mr-paper > table').forEach((n) => {
            if (n.tagName === 'TABLE') { if (n.rows.length === 1 && n.rows[0].cells.length === 3) L.push([n, n.textContent.trim().replace(/\s+/g, ' '), 1]); return; }
            const s = n.textContent.split('\n').find((q) => q.includes('▣')); if (s) L.push([n, s.replace(/▣/, '').trim().slice(0, 30), 0]);
        });
        L.forEach(([n, t, big]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; if (big) b.className = 'big'; b.onclick = () => { $('mrScroll').scrollTo({ top: n.offsetTop - 14, behavior: 'smooth' }); }; el.appendChild(b); });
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
            else if (sq(t.get(0, 2)) === '수량' && sq(t.get(0, 4)) === '금월' && (o.c === 3 || o.c === 4) && num(t.get(o.r, 2)) != null) calcWork(t, o.r, put);
        } else {
            o.list = S.doc.setParas(o.sec, o.list, s.split('\n')); o.list.forEach((p) => mk.set(p, 'user')); o.was = o.list.map(HwpDoc.textOf).join('\n'); el.className = 'mr-pg u';
        }
    }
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
    function fillLeaks() {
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
    async function saveFile() {
        if (!S.doc) return; if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); commitAll();
        busy('한글 파일을 저장하는 중…', async () => {
            const out = await S.doc.save(), n0 = `1. 월간공정보고(${p2(S.ym.m)}월)`; let name = n0 + '.hwp';
            const chk = docYM(HwpDoc.open(out)); if (!chk || chk.m !== S.ym.m) throw new Error('저장할 파일을 다시 읽어 보니 내용이 맞지 않아 저장하지 않았습니다');
            if (!S.dir) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([out], { type: 'application/x-hwp' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); S.dirty = false; msg(`'${name}' 파일을 내려받았습니다`, 'ok'); return; }
            const names = new Set((await entries(S.dir)).f.map((x) => x[0]));
            if (names.has(name)) { const ow = await ask(name); if (!ow) { msg(''); return; } if (ow === 'new') { let i = 2; while (names.has(`${n0}_${i}.hwp`)) i++; name = `${n0}_${i}.hwp`; } }
            try {
                if ((await S.dir.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('폴더에 저장하도록 허용해 주세요');
                const h = await S.dir.getFileHandle(name, { create: true }), w = await h.createWritable(); await w.write(out); await w.close();
                const f = await h.getFile(); if (f.size !== out.length) throw new Error('파일이 온전히 저장되지 않았습니다');
            } catch (e) { if (['NoModificationAllowedError', 'InvalidStateError', 'NotReadableError'].includes(e.name)) throw new Error(`'${name}'이 한글에서 열려 있으면 닫고 다시 저장해 주세요`); throw e; }
            S.dirty = false; S.mine = { name, u: out, ym: { ...S.ym } }; S.base = S.mine; side();
            msg(`'${S.dir.name}' 폴더에 '${name}' 파일을 저장했습니다`, 'ok');
        });
    }
    function ask(name) {
        return new Promise((res) => {
            const b = document.createElement('div'); b.className = 'mr-ask'; b.innerHTML = `<div><b>같은 이름의 파일이 이미 있습니다</b><p>${esc(name)}</p><div><button data-v="new" class="main">다른 이름으로 저장</button><button data-v="over">덮어쓰기</button><button data-v="">취소</button></div></div>`;
            b.onclick = (e) => { const q = e.target.closest('button'); if (!q && e.target !== b) return; b.remove(); res(q ? q.dataset.v : ''); }; S.root.appendChild(b);
        });
    }
    window.MonthlyReport = { onShow() { ui(); if (!S.doc) side(); }, _: { S, build, readWork, readPlant, docYM, useDir, folderYM, commitAll } };
})();
