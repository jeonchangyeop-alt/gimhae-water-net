/**
 * 김해관망관리 - 야간최소유량 증가 블록 (js/mnfWatch.js, 2.유수율분석 > 1.공급량 분석)
 *
 * 목적: 조회 기간 동안 야간최소유량이 '한 번 늘어난 뒤 최근까지 그대로 유지'되고, 일공급량도 함께 늘어난 블록
 *       = 새 누수가 생겼을 가능성이 큰 블록 → 탐사·관리 대상 후보
 *
 * 판별 방식 (추천 기준, 창에서 바꿀 수 있음)
 *  1. 날마다 값: 야간최소 = getNetFlow(..,'nightMin',true,'net') 중 0 초과 10,000 미만,
 *               일공급량 = getNetFlow(..,'totalSupply',true,'net') 중 0 초과 20,000 미만(배수지·정수장은 상한 없음)
 *     (유수율 리포트 보정 규칙과 같음, js/supplyAudit.js)
 *  2. 바뀐 날: 기간을 앞·뒤 두 토막으로 나눴을 때 두 토막 평균으로 가장 잘 설명되는 날(제곱오차 최소)을 찾음
 *     (앞·뒤 모두 5일 이상)
 *  3. '증가 유지' 조건
 *     - 늘어난 양 Δ = 뒤 평균 − 앞 평균 ≥ 최소 증가량(기본 1.0 m³/h) 그리고 ≥ 최소 증가율(기본 15%)
 *     - 바뀐 날 이후 80% 이상의 날이 '앞 평균 + Δ/2' 보다 높음 (중간에 다시 내려가지 않음)
 *     - 최근 7일 중앙값 ≥ 앞 평균 + 0.7Δ (최근까지 높은 채로 유지)
 *     - 일공급량도 늘었음: 뒤 평균 − 앞 평균 ≥ 0.5 × Δ × 24 m³/일 (야간에 는 만큼 하루 내내 새는 누수의 특징)
 *  4. 나머지 분류: '야간최소만 늘었음'(일공급량 변화 없음 - 계측·사용 패턴 확인), '늘었다가 다시 줄었음'(제외)
 *  추정 누수 증가량 ≈ Δ × 24 m³/일
 */
(function () {
    'use strict';

    const $ = (id) => document.getElementById(id);
    const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const has = (v) => typeof v === 'number' && isFinite(v);
    const fmt = (v, d) => (has(v) ? Number(v).toLocaleString(undefined, { maximumFractionDigits: d === undefined ? 1 : d }) : '-');
    const LS = 'mnf_watch_opt_v1';
    const REGIONS = ['전체', '명동권역', '삼계권역', '덕산권역'];

    let opt = { minAbs: 1.0, minPct: 15, needSupply: true, region: '' };
    try { opt = Object.assign(opt, JSON.parse(localStorage.getItem(LS) || '{}')); } catch (e) {}
    const saveOpt = () => { try { localStorage.setItem(LS, JSON.stringify(opt)); } catch (e) {} };

    function median(a) {
        if (!a.length) return null;
        const s = a.slice().sort((x, y) => x - y), m = s.length >> 1;
        return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    }
    const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

    function range() {
        const dates = (typeof currentActiveSupplyDates !== 'undefined' && currentActiveSupplyDates) ? currentActiveSupplyDates.slice() : [];
        return { dates, from: dates[0] || '', to: dates[dates.length - 1] || '' };
    }
    const regionOf = (b) => (typeof getBlockRegion === 'function' ? getBlockRegion(b) : '');

    // 한 블록 판별
    function analyze(block, dates) {
        const special = /배수지|정수장/.test(block);
        const m = [], s = [];  // [날짜 순번, 값]
        dates.forEach((d, i) => {
            const mv = window.getNetFlow ? window.getNetFlow(d, block, 'nightMin', true, 'net') : null;
            if (has(mv) && mv > 0 && mv < 10000) m.push([i, mv]);
            const sv = window.getNetFlow ? window.getNetFlow(d, block, 'totalSupply', true, 'net') : null;
            if (has(sv) && sv > 0 && (special || sv < 20000)) s.push([i, sv]);
        });
        const out = { block, region: regionOf(block), n: m.length, series: m, kind: 'none' };
        if (m.length < 12) { out.kind = 'short'; return out; }
        // 바뀐 날: 두 토막 평균의 제곱오차가 가장 작은 곳 (앞·뒤 5개 이상)
        const v = m.map(x => x[1]);
        const n = v.length;
        const ps = [0], ps2 = [0];
        for (let k = 0; k < n; k++) { ps.push(ps[k] + v[k]); ps2.push(ps2[k] + v[k] * v[k]); }
        const sse = (a, b) => { const c = b - a, sm = ps[b] - ps[a]; return (ps2[b] - ps2[a]) - sm * sm / c; };
        let best = -1, bs = Infinity;
        for (let k = 5; k <= n - 5; k++) { const e = sse(0, k) + sse(k, n); if (e < bs) { bs = e; best = k; } }
        const before = v.slice(0, best), after = v.slice(best);
        const mu1 = mean(before), mu2 = mean(after), delta = mu2 - mu1;
        const recent = median(v.slice(-7));
        const above = after.filter(x => x > mu1 + delta / 2).length / after.length;
        const changeIdx = m[best][0];
        Object.assign(out, { mu1, mu2, delta, pct: mu1 > 0 ? delta / mu1 * 100 : null, recent, above, changeDate: dates[changeIdx], daysAfter: dates.length - changeIdx, changeIdx });
        // 일공급량: 같은 날을 기준으로 앞·뒤 평균
        const sb = s.filter(x => x[0] < changeIdx).map(x => x[1]), sa = s.filter(x => x[0] >= changeIdx).map(x => x[1]);
        out.sup1 = mean(sb); out.sup2 = mean(sa);
        out.supDelta = (has(out.sup1) && has(out.sup2)) ? out.sup2 - out.sup1 : null;
        out.supPct = has(out.supDelta) && out.sup1 > 0 ? out.supDelta / out.sup1 * 100 : null;
        out.leak = delta * 24;
        // 분류
        const bigEnough = delta >= opt.minAbs && (out.pct === null || out.pct >= opt.minPct);
        const kept = above >= 0.8 && recent >= mu1 + 0.7 * delta;
        const supOk = has(out.supDelta) && out.supDelta >= 0.5 * delta * 24;
        if (bigEnough && kept && (supOk || !opt.needSupply)) out.kind = 'up';
        else if (bigEnough && kept && !supOk) out.kind = 'mnfOnly';
        else {
            // 늘었다가 다시 줄었는지: 7일 이동 중앙값의 최고치가 기준을 넘었지만 지금은 내려옴
            let peak = -Infinity;
            for (let k = 0; k + 7 <= n; k++) peak = Math.max(peak, median(v.slice(k, k + 7)));
            const base = median(v.slice(0, Math.min(7, n)));
            const rise = peak - base;
            if (rise >= opt.minAbs && (base <= 0 || rise / base * 100 >= opt.minPct) && recent < base + rise / 2) { out.kind = 'back'; out.peak = peak; out.base = base; }
        }
        return out;
    }

    let cache = null;   // {key, at, R, res}
    function analyzeAll() {
        const R = range();
        const key = `${R.from}|${R.to}|${R.dates.length}|${JSON.stringify([opt.minAbs, opt.minPct, opt.needSupply])}`;
        if (cache && cache.key === key && performance.now() - cache.at < 3000) return cache;
        const blocks = window.SUPPLY_BLOCKS_94 || [];
        const res = [];
        const run = () => blocks.forEach(b => res.push(analyze(b, R.dates)));
        if (window.runWithNetFlowCache) window.runWithNetFlowCache(run); else run();
        cache = { key, at: performance.now(), R, res };
        return cache;
    }
    // 표 걸러내기용: '증가 유지' 블록 이름 모음 (app.js 공급량 표에서 [야간최소 증가] 체크 시)
    function flaggedSet() { return new Set(analyzeAll().res.filter(a => a.kind === 'up').map(a => a.block)); }
    // 기준을 바꾸면 표도 다시 (체크해 둔 경우)
    function rerenderIfFiltered() {
        const chk = $('chkFilterMnfUp');
        if (chk && chk.checked && typeof renderDashboardSupply === 'function') renderDashboardSupply();
    }

    // 작은 그래프: 야간최소(선), 앞 평균(점선), 바뀐 날(세로선)
    function spark(a, len) {
        if (!a.series || a.series.length < 2) return '';
        const W = 150, H = 34, xs = a.series.map(x => x[0]), ys = a.series.map(x => x[1]);
        const y0 = Math.min(...ys), y1 = Math.max(...ys), sy = (y1 - y0) || 1;
        const X = (i) => (i / Math.max(1, len - 1)) * (W - 4) + 2, Y = (v) => H - 3 - (v - y0) / sy * (H - 6);
        const pts = a.series.map(x => `${X(x[0]).toFixed(1)},${Y(x[1]).toFixed(1)}`).join(' ');
        const col = a.kind === 'up' ? '#DC2626' : a.kind === 'mnfOnly' ? '#D97706' : '#64748B';
        let extra = '';
        if (has(a.mu1)) extra += `<line x1="2" x2="${W - 2}" y1="${Y(a.mu1).toFixed(1)}" y2="${Y(a.mu1).toFixed(1)}" stroke="#94A3B8" stroke-dasharray="3 3"/>`;
        if (has(a.changeIdx) && a.kind !== 'back') extra += `<line x1="${X(a.changeIdx).toFixed(1)}" x2="${X(a.changeIdx).toFixed(1)}" y1="2" y2="${H - 2}" stroke="${col}" stroke-width="1" opacity="0.6"/>`;
        return `<svg class="mw-spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${extra}<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="1.6"/></svg>`;
    }

    function rowHtml(a, len) {
        const sup = has(a.supDelta) ? `${a.supDelta >= 0 ? '+' : ''}${fmt(a.supDelta, 0)} m³/일${has(a.supPct) ? ` <small>(${a.supPct >= 0 ? '+' : ''}${fmt(a.supPct, 0)}%)</small>` : ''}` : '-';
        if (a.kind === 'back') {
            return `<tr data-b="${esc(a.block)}" class="mw-back"><td><b>${esc(a.block)}</b><br><small>${esc(a.region)}</small></td><td>${spark(a, len)}</td>
                <td>최고 ${fmt(a.peak)} → 최근 ${fmt(a.recent)} m³/h</td><td colspan="2"><small>늘었다가 다시 줄어 제외</small></td><td></td></tr>`;
        }
        return `<tr data-b="${esc(a.block)}" class="${a.kind === 'up' ? 'mw-up' : 'mw-mnf'}">
            <td><b>${esc(a.block)}</b><br><small>${esc(a.region)}</small></td>
            <td>${spark(a, len)}</td>
            <td>${fmt(a.mu1)} → <b>${fmt(a.mu2)}</b> m³/h <small class="mw-delta">+${fmt(a.delta)} (+${fmt(a.pct, 0)}%)</small><br><small>최근 7일 ${fmt(a.recent)}</small></td>
            <td>${esc((a.changeDate || '').slice(5))}<br><small>${a.daysAfter}일째 유지</small></td>
            <td>${sup}</td>
            <td><b>${fmt(a.leak, 0)}</b><br><small>m³/일</small></td></tr>`;
    }

    function open() {
        const t0 = performance.now();
        const { R, res } = analyzeAll();
        if (!R.dates.length) return;
        const reg = opt.region || (typeof currentSupplyRegionFilter !== 'undefined' && currentSupplyRegionFilter !== 'all' ? currentSupplyRegionFilter : '전체');
        const inReg = (a) => reg === '전체' || a.region === reg;
        const ups = res.filter(a => a.kind === 'up' && inReg(a)).sort((x, y) => y.delta - x.delta);
        const mnfOnly = res.filter(a => a.kind === 'mnfOnly' && inReg(a)).sort((x, y) => y.delta - x.delta);
        const backs = res.filter(a => a.kind === 'back' && inReg(a));
        const short = res.filter(a => a.kind === 'short' && inReg(a));
        const cnt = (r) => res.filter(a => a.kind === 'up' && (r === '전체' || a.region === r)).length;
        const len = R.dates.length;
        let w = $('mwModal');
        if (w) w.remove();
        w = document.createElement('div');
        w.id = 'mwModal';
        w.className = 'svm-backdrop';
        const head = '<thead><tr><th>블록</th><th>야간최소 추이</th><th>야간최소 (늘기 전 → 늘어난 뒤 평균)</th><th>늘어난 날</th><th>일공급량 변화</th><th>추정 증가량</th></tr></thead>';
        w.innerHTML = `<div class="svm-card sa-card mw-card" role="dialog">
            <div class="svm-head"><b><i class="fa-solid fa-arrow-trend-up" style="color:#DC2626"></i> 야간최소유량 증가 블록 <small>${esc(R.from)} ~ ${esc(R.to)} (${len}일)</small></b><button type="button" class="svm-x" title="닫기 (Esc)"><i class="fa-solid fa-xmark"></i></button></div>
            <div class="svm-body">
                <div class="mw-top">
                    <div class="mw-regions">${REGIONS.map(r => `<button type="button" data-r="${r}" class="${reg === r ? 'on' : ''}">${r === '전체' ? '전체' : r.replace('권역', '')} <span>${cnt(r)}</span></button>`).join('')}</div>
                    <details class="na-help mw-help"><summary title="판별 방식"><i class="fa-solid fa-circle-info"></i></summary><div class="na-help-body">
                        조회 기간의 야간최소유량을 '늘어나기 전/후' 두 토막으로 나눠 가장 잘 맞는 날을 찾고, 아래를 모두 만족하면 <b>증가 유지</b>로 봅니다.<br>
                        ① 늘어난 양 ≥ 최소 증가량, 그리고 ≥ 최소 증가율 ② 늘어난 뒤 80% 이상의 날이 계속 높음 ③ 최근 7일도 높음(중앙값 ≥ 앞 평균 + 증가량의 70%) ④ 일공급량도 늘었음(≥ 증가량 × 24 × 0.5).<br>
                        늘었다가 다시 줄어든 블록은 제외하고, 야간최소만 늘고 일공급량은 그대로인 블록은 따로 보여 줍니다(계측·사용 패턴 확인).<br>
                        추정 증가량 = 늘어난 야간최소 × 24 (하루 내내 같은 양이 샌다고 볼 때). 기간은 30~60일 정도가 알맞습니다.</div></details>
                </div>
                <div class="mw-opts">
                    <label>최소 증가량 <input type="number" id="mwAbs" min="0.1" step="0.1" value="${opt.minAbs}"> m³/h</label>
                    <label>최소 증가율 <input type="number" id="mwPct" min="0" step="1" value="${opt.minPct}"> %</label>
                    <label><input type="checkbox" id="mwSup" ${opt.needSupply ? 'checked' : ''}> 일공급량 증가 동반</label>
                </div>
                <div class="sa-table-wrap"><table class="nm-tbl sa-table mw-table">${head}
                    <tbody>${ups.length ? ups.map(a => rowHtml(a, len)).join('') : `<tr><td colspan="6" class="mw-none">이 기간·권역에 야간최소가 늘어난 뒤 유지된 블록이 없습니다.</td></tr>`}</tbody></table></div>
                ${mnfOnly.length ? `<details class="mw-more" ${opt.needSupply ? '' : 'open'}><summary>야간최소만 늘고 일공급량은 그대로 ${mnfOnly.length}개 <small>(계측·사용 패턴 확인)</small></summary><div class="sa-table-wrap"><table class="nm-tbl sa-table mw-table">${head}<tbody>${mnfOnly.map(a => rowHtml(a, len)).join('')}</tbody></table></div></details>` : ''}
                ${backs.length ? `<details class="mw-more"><summary>늘었다가 다시 줄어 제외 ${backs.length}개</summary><div class="sa-table-wrap"><table class="nm-tbl sa-table mw-table"><tbody>${backs.map(a => rowHtml(a, len)).join('')}</tbody></table></div></details>` : ''}
                ${short.length ? `<div class="svm-note">자료가 12일 미만이라 판단하지 않은 블록 ${short.length}개: ${esc(short.map(a => a.block).join(', '))}</div>` : ''}
            </div>
            <div class="svm-foot"><span class="sa-ms">${Math.round(performance.now() - t0)}ms · 줄을 누르면 그 블록 그래프</span><button type="button" class="svm-btn" id="mwXlsx"><i class="fa-solid fa-file-excel"></i> 엑셀</button><button type="button" class="svm-btn primary" data-x>닫기</button></div></div>`;
        document.body.appendChild(w);
        const close = () => w.remove();
        w.querySelector('.svm-x').onclick = close;
        w.querySelector('[data-x]').onclick = close;
        w.addEventListener('click', (e) => { if (e.target === w) close(); });
        w.querySelectorAll('.mw-regions [data-r]').forEach(b => b.onclick = () => { opt.region = b.dataset.r; saveOpt(); open(); });
        const num = (id, key) => { const el = $(id); if (el) el.onchange = () => { const v = parseFloat(el.value); if (has(v) && v >= 0) { opt[key] = v; saveOpt(); open(); refreshBadge(); rerenderIfFiltered(); } }; };
        num('mwAbs', 'minAbs'); num('mwPct', 'minPct');
        $('mwSup').onchange = (e) => { opt.needSupply = e.target.checked; saveOpt(); open(); refreshBadge(); rerenderIfFiltered(); };
        // 줄을 누르면 창을 닫고 그 블록을 표·그래프에서 보여 줌 (권역 필터가 맞지 않으면 전체로)
        w.querySelectorAll('tbody tr[data-b]').forEach(tr => tr.onclick = () => {
            const b = tr.dataset.b;
            close();
            try {
                if (typeof currentSupplyRegionFilter !== 'undefined' && currentSupplyRegionFilter !== 'all' && regionOf(b) !== currentSupplyRegionFilter) {
                    const pill = document.querySelector('#supplyRegionFilterGroup [data-region="all"]');
                    if (pill) pill.click();
                }
                if (typeof selectSupplyBlock === 'function') selectSupplyBlock(b);
                setTimeout(() => {
                    const td = document.querySelector(`#supplyDailyTbody td.sticky-col-1[data-block="${CSS.escape(b)}"]`);
                    if (!td) return;
                    td.scrollIntoView({ block: 'center', behavior: 'smooth' });
                    // 늘어난 날(노란 칸)이 보이게 표를 옆으로 넘김
                    const day = td.parentElement && td.parentElement.nextElementSibling && td.parentElement.nextElementSibling.querySelector('td.mw-day');
                    const vp = $('supplyTableViewport');
                    if (day && vp) vp.scrollTo({ left: Math.max(0, day.offsetLeft - vp.clientWidth / 2), behavior: 'smooth' });
                }, 120);
            } catch (e) { console.warn('[MnfWatch]', e); }
        });
        $('mwXlsx').onclick = () => {
            if (typeof XLSX === 'undefined') return;
            const aoa = [[`야간최소유량 증가 블록 ${R.from} ~ ${R.to} (${reg})`], ['구분', '블록', '권역', '늘기 전 평균 야간최소', '늘어난 뒤 평균', '최근 7일 중앙값', '증가량 m³/h', '증가율 %', '늘어난 날', '유지 일수', '일공급량 앞', '일공급량 뒤', '일공급량 변화', '추정 증가량 m³/일']];
            const put = (lab, arr) => arr.forEach(a => aoa.push([lab, a.block, a.region, round(a.mu1), round(a.mu2), round(a.recent), round(a.delta), round(a.pct, 0), a.changeDate || '', a.daysAfter || '', round(a.sup1, 0), round(a.sup2, 0), round(a.supDelta, 0), round(a.leak, 0)]));
            put('증가 유지', ups); put('야간최소만', mnfOnly); put('늘었다 줄어 제외', backs);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '야간최소증가');
            XLSX.writeFile(wb, `야간최소증가_${R.from}_${R.to}.xlsx`);
        };
    }
    const round = (v, d) => (has(v) ? +v.toFixed(d === undefined ? 1 : d) : '');

    // 버튼 숫자·표의 블록명 표시 (표를 그린 뒤 app.js 가 부름)
    let last = null;
    function refreshBadge() {
        const n = $('btnMnfWatchN');
        const R = range();
        if (!R.dates.length) return;
        const t0 = performance.now();
        const { res } = analyzeAll();
        last = res;
        const ups = res.filter(a => a.kind === 'up');
        if (n) { n.textContent = ups.length ? `${ups.length}개 블록` : '없음'; n.classList.toggle('zero', !ups.length); }
        const set = new Set(ups.map(a => a.block));
        document.querySelectorAll('#supplyDailyTbody td.mw-day').forEach(td => { td.classList.remove('mw-day'); });
        document.querySelectorAll('#supplyDailyTbody td.sticky-col-1[data-block]').forEach(td => {
            td.classList.toggle('mw-flag', set.has(td.dataset.block));
            if (!set.has(td.dataset.block)) return;
            const a = ups.find(x => x.block === td.dataset.block);
            td.title = `야간최소 증가 유지: ${fmt(a.mu1)} → ${fmt(a.mu2)} m³/h (+${fmt(a.delta)}), ${a.changeDate} 부터 · 클릭하여 분석 차트 보기`;
            // 늘어났다고 판단한 날의 야간최소 칸 (블록의 둘째 줄 = 야간최소) 을 노랗게
            const trM = td.parentElement && td.parentElement.nextElementSibling;
            const ci = R.dates.indexOf(a.changeDate);
            const cell = trM && ci >= 0 ? trM.querySelectorAll('td.date-col')[ci] : null;
            if (cell) { cell.classList.add('mw-day'); cell.title = `${a.block} ${a.changeDate}: 야간최소가 늘어났다고 판단한 날 (늘기 전 평균 ${fmt(a.mu1)} → 뒤 평균 ${fmt(a.mu2)} m³/h)`; }
        });
        console.debug(`[MnfWatch] ${ups.length}개 블록 · ${Math.round(performance.now() - t0)}ms`);
    }

    window.MnfWatch = { open, refreshBadge, analyze, flaggedSet, _last: () => last, _opt: () => opt };
})();
