/**
 * 김해관망관리 - 현장조사·관망관리 레이어 → 기존 레이어(관망도)에 반영 (2026-12-12 사용자 요청)
 *
 * - 4.현장조사 화면에서 고친 속성(survey/edits)·추가한 시설(added.sv)은 '현장조사 레이어'에 따로 있다가
 *   여기서 골라 [반영]하면 기존 레이어(current·added)로 들어감. [버리기]는 현장조사 레이어에서 지움.
 * - 5.관망관리: 관망도보완(현장현황 관종·관경·심도 → 대상 관로, 대상 없는 선 = 새 상수관로, '신규밸브' 점 = 새 밸브)
 *   · 경계밸브현황(개폐·구경·회전수 → 대상 밸브)을 반영. 반영한 기록은 manage/{종류}/{ID}/applied = {at, by}.
 * - 반영 내용은 기존 수정과 같은 형식(current·history·recent)이라 내보내기(원본 DB 형식)에 그대로 들어감.
 */
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s === undefined || s === null ? '' : s)
        .replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const FE = () => window.FacilityEditor;
    const NM = () => window.NetManage;
    const fmtT = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    const FAC_CDE = { '제수밸브': 'SA200', '소화전': 'SA119', '공기밸브': 'SA203', '퇴수밸브': 'SA202', '감압밸브': 'SA204', '역지밸브': 'SA201', '안전밸브': 'SA205' };
    const ST_MAP = { CLOSE: '닫힘', OPEN: '열림', '반개': '일부 열림' };

    function whoAmI() {
        let by = ($('inputSurveyor') && $('inputSurveyor').value.trim()) || localStorage.getItem('last_surveyor_name') || '';
        if (!by) by = (prompt('반영하는 사람 이름을 입력해 주세요.') || '').trim();
        if (by) { try { localStorage.setItem('last_surveyor_name', by); } catch (e) {} }
        return by;
    }
    function itemOf(id) {
        const f = FE();
        if (!f || !id) return null;
        return f.itemById ? f.itemById(id) : null;
    }
    const firstLine = (t) => String(t || '').split(/\r?\n/).map(x => x.replace(/^[·\s]+/, '').trim()).find(Boolean) || '';

    // ── 반영할 것 모으기 ──
    function collect(scope) {
        const rows = [];
        const fe = FE();
        if (!fe) return rows;
        if (scope !== 'manage') {
            fe.surveyPendingEdits().forEach(e => rows.push({
                key: 'se:' + e.fid, grp: '현장조사 · 속성 수정', sv: true, ok: true,
                title: `${e.layer.name} ${e.code || e.fid}`, sub: `${e.rec.by || ''} · ${fmtT(e.rec.at)}`,
                chg: e.changes.map(c => `${c.label} ${c.from || '-'} → <b>${esc(c.to || '-')}</b>`).join(', '),
                fid: e.fid, f: e.f, nv: { ...e.rec.fields, _src: '현장확인' }
            }));
            fe.surveyAdds().forEach(a => {
                const L = fe.layerOf(a);
                rows.push({ key: 'sa:' + a.id, grp: '현장조사 · 추가', sv: true, ok: true, title: `${(L && L.name) || '현장 추가'} ${a.id}`,
                    sub: `${a.createdBy || ''} · ${fmtT(a.createdAt)}`, chg: `${((a.auto || {}).parcel || (a.auto || {}).road || '').replace(/^경상남도 김해시\s*/, '')} ${Object.keys(a.init || {}).filter(k => a.init[k]).map(k => `${k} ${esc(a.init[k])}`).join(' · ')}`, aid: a.id, f: a });
            });
        }
        if (scope !== 'survey' && NM() && NM().records) {
            NM().records('netfix').forEach(r => {
                if (r.applied) return;
                const fv = r.f || {};
                const mark = { _src: '현장확인', _nf: '관망도보완', _nft: firstLine(fv.content) || fv.gubun || '', _nfn: r.no || '' };
                const tgt = r.ref && r.ref.id ? itemOf(r.ref.id) : null;
                const gb = String(fv.gubun || '');
                if (/철거/.test(gb)) {
                    rows.push({ key: 'nf:' + r.id, grp: '관망관리 · 관망도보완', ok: false, title: `${r.no || r.id} ${gb}`, sub: fv.date || '', chg: '철거는 관망도 화면에서 그 시설을 지워 주세요 (자동 반영 안 함)', rid: r.id });
                    return;
                }
                if (tgt) {
                    const L = FE().layerOf(tgt);
                    const nv = { ...mark };
                    if (L && L.kind === 'pipe') { if (fv.fmat) nv.mat = fv.fmat; if (fv.fdia) nv.dia = fv.fdia; if (fv.fdep) nv.dep = fv.fdep; }
                    if (L && (L.kind === 'valve' || L.kind === 'valveNew') && FAC_CDE[fv.fac] && L.kind === 'valveNew') nv.cde = FAC_CDE[fv.fac];
                    const eff = (FE().effective(tgt) || {}).eff || {};
                    const chg = ['mat', 'dia', 'dep', 'cde'].filter(k => nv[k] !== undefined && String(nv[k]) !== String(eff[k] === undefined ? '' : eff[k])).map(k => `${{ mat: '관종', dia: '관경', dep: '심도', cde: '종류' }[k]} ${eff[k] || '-'} → <b>${esc(nv[k])}</b>`).join(', ');
                    rows.push({ key: 'nf:' + r.id, grp: '관망관리 · 관망도보완', ok: true, title: `${r.no || r.id} ${gb} → ${(L && L.name) || ''} ${r.ref.code || r.ref.id}`, sub: `${fv.blk || ''} ${fv.addr || ''} · ${fv.date || ''}`, chg: chg || '값 바뀜 없음 (관망도보완 표시만)', rid: r.id, kind: 'netfix', f: tgt, nv });
                } else if (r.g && r.g.t === 'ln' && r.g.c && r.g.c.length >= 2) {
                    const init = { year: '', mat: fv.fmat || '', dia: fv.fdia || '', len: fv.len ? String(fv.len) : '', dep: fv.fdep || '' };
                    rows.push({ key: 'nf:' + r.id, grp: '관망관리 · 관망도보완', ok: true, title: `${r.no || r.id} ${gb || '관로'} → 새 상수관로`, sub: `${fv.blk || ''} ${fv.addr || ''} · ${fv.date || ''}`, chg: `관종 ${init.mat || '-'} · 관경 ${init.dia || '-'} · 연장 ${init.len || '-'}m · 심도 ${init.dep || '-'}`, rid: r.id, kind: 'netfix', add: { t: 'lm', c: r.g.c, init, fv, mark } });
                } else if (r.g && r.g.t === 'pt') {
                    const cde = FAC_CDE[fv.fac] || 'SA200';
                    const init = { cde, year: '', dia: fv.fdia || '', turn: '', state: '' };
                    rows.push({ key: 'nf:' + r.id, grp: '관망관리 · 관망도보완', ok: true, title: `${r.no || r.id} ${gb || '밸브'} → 새 밸브(${fv.fac || '제수밸브'})`, sub: `${fv.blk || ''} ${fv.addr || ''} · ${fv.date || ''}`, chg: `구경 ${init.dia || '-'}`, rid: r.id, kind: 'netfix', add: { t: 'valve', lat: r.g.lat, lng: r.g.lng, init, fv, mark } });
                }
            });
            NM().records('bvalve').forEach(r => {
                if (r.applied) return;
                const fv = r.f || {};
                const tgt = r.ref && r.ref.id ? itemOf(r.ref.id) : null;
                if (!tgt) return;
                const nv = { _src: '현장확인' };
                if (ST_MAP[fv.state]) nv.state = ST_MAP[fv.state];
                if (fv.dia) nv.dia = fv.dia;
                if (fv.turn) nv.turn = fv.turn;
                const eff = (FE().effective(tgt) || {}).eff || {};
                const chg = ['state', 'dia', 'turn'].filter(k => nv[k] !== undefined && String(nv[k]) !== String(eff[k] || '')).map(k => `${{ state: '개폐', dia: '구경', turn: '회전수' }[k]} ${eff[k] || '-'} → <b>${esc(nv[k])}</b>`).join(', ');
                rows.push({ key: 'bv:' + r.id, grp: '관망관리 · 경계밸브현황', ok: true, title: `${r.no || r.id} → 밸브 ${r.ref.code || r.ref.id}`, sub: `${fv.blk || ''} · ${fv.date || ''}`, chg: chg || '값 바뀜 없음', rid: r.id, kind: 'bvalve', f: tgt, nv, same: !chg });
            });
        }
        return rows;
    }
    function counts() {
        const fe = FE();
        if (!fe || !fe.surveyPendingEdits) return { e: 0, a: 0 };
        return { e: fe.surveyPendingEdits().length, a: fe.surveyAdds().length };
    }

    // ── 창 ──
    async function open(scope) {
        if (scope !== 'survey' && NM() && NM().need) await NM().need(6000);
        const old = $('laModal');
        if (old) old.remove();
        const rows = collect(scope);
        const wrap = document.createElement('div');
        wrap.className = 'svm-backdrop';
        wrap.id = 'laModal';
        const groups = [...new Set(rows.map(r => r.grp))];
        wrap.innerHTML = `<div class="svm-card la-card" role="dialog">
            <div class="svm-head"><b><i class="fa-solid fa-file-circle-check"></i> 기존 레이어에 반영 <small>(${scope === 'manage' ? '관망관리' : scope === 'survey' ? '현장조사' : '현장조사·관망관리'})</small></b><button type="button" class="svm-x" title="닫기"><i class="fa-solid fa-xmark"></i></button></div>
            <div class="svm-body">
                <div class="svm-note">고른 항목을 관망도(기존 레이어)에 넣습니다. 원본 값은 그대로 보관되고 수정 이력에 '반영'으로 남습니다. 내보내기 → '원본 DB 형식'에서 원본 필드(관종 코드·구경·심도·개폐 등)에 들어갑니다.</div>
                ${rows.length ? `<label class="la-all"><input type="checkbox" id="laAll" checked> 모두 선택</label>
                <div class="la-list">${groups.map(g => `<div class="la-grp">${esc(g)} <small>${rows.filter(r => r.grp === g).length}</small></div>` + rows.filter(r => r.grp === g).map(r => `
                    <label class="la-row ${r.ok ? '' : 'off'}"><input type="checkbox" data-k="${esc(r.key)}" ${r.ok && !r.same ? 'checked' : ''} ${r.ok ? '' : 'disabled'}>
                        <span class="la-t"><b>${esc(r.title)}</b><small>${esc(r.sub)}</small></span>
                        <span class="la-c">${r.chg}</span>
                        ${r.f && (r.f.lat !== undefined || r.f.coordinates) ? `<button type="button" class="la-go" data-go="${esc(r.key)}" title="위치로"><i class="fa-solid fa-location-crosshairs"></i></button>` : ''}</label>`).join('')).join('')}</div>`
                    : '<div class="la-empty">반영할 것이 없습니다.</div>'}
                <div class="svm-note" id="laMsg"></div>
            </div>
            <div class="svm-foot">
                <button type="button" class="svm-btn" data-x>닫기</button>
                ${rows.some(r => r.sv) ? '<button type="button" class="svm-btn danger" id="laDrop" title="고른 현장조사 수정·추가를 지움 (기존 레이어는 그대로)"><i class="fa-solid fa-trash-can"></i> 선택 버리기</button>' : ''}
                ${rows.length ? '<button type="button" class="svm-btn primary" id="laRun"><i class="fa-solid fa-file-circle-check"></i> 선택 반영</button>' : ''}
            </div></div>`;
        document.body.appendChild(wrap);
        const close = () => wrap.remove();
        wrap.querySelector('.svm-x').onclick = close;
        wrap.querySelector('[data-x]').onclick = close;
        const byKey = new Map(rows.map(r => [r.key, r]));
        const picked = () => [...wrap.querySelectorAll('input[data-k]:checked')].map(i => byKey.get(i.dataset.k)).filter(Boolean);
        const all = $('laAll');
        const sync = () => { const n = picked().length; const b = $('laRun'); if (b) b.innerHTML = `<i class="fa-solid fa-file-circle-check"></i> 선택 반영 (${n})`; };
        if (all) all.onchange = () => { wrap.querySelectorAll('input[data-k]:not(:disabled)').forEach(i => { i.checked = all.checked; }); sync(); };
        wrap.querySelectorAll('input[data-k]').forEach(i => i.onchange = sync);
        sync();
        wrap.querySelectorAll('[data-go]').forEach(b => b.onclick = (e) => {
            e.preventDefault();
            const r = byKey.get(b.dataset.go), m = window.mapManager;
            if (!r || !m || !m.map) return;
            const it = r.f;
            const p = it.lat !== undefined ? [it.lat, it.lng] : it.coordinates[Math.floor(it.coordinates.length / 2)];
            m.map.setView(p, Math.max(m.map.getZoom(), 18));
        });
        const msg = $('laMsg');
        const run = async (drop) => {
            const list = picked();
            if (!list.length) { msg.textContent = '고른 항목이 없습니다.'; return; }
            if (drop) {
                const sv = list.filter(r => r.sv);
                if (!sv.length) { msg.textContent = '버릴 수 있는 것은 현장조사 수정·추가뿐입니다.'; return; }
                if (!confirm(`고른 현장조사 수정·추가 ${sv.length}건을 지울까요?\n(기존 레이어는 그대로이고, 수정 이력은 남습니다)`)) return;
            }
            const by = whoAmI();
            if (!by) return;
            const fe = FE(), B = fe.base(), now = new Date().toISOString();
            const entries = [];
            const recKey = () => 'LA' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
            (drop ? list.filter(r => r.sv) : list).forEach(r => {
                const ex = {};
                if (r.key.startsWith('se:')) {
                    if (drop) ex[B + '/survey/edits/' + r.fid] = null;
                    else { ex[B + '/survey/edits/' + r.fid + '/applied'] = { at: now, by }; entries.push({ f: r.f, nv: r.nv, tag: '현장조사 반영', extra: ex }); return; }
                } else if (r.key.startsWith('sa:')) {
                    const k = recKey();
                    if (drop) ex[B + '/added/' + r.aid + '/deleted'] = true;
                    else ex[B + '/added/' + r.aid + '/sv'] = null;
                    ex[B + '/recent/' + k] = { fid: r.aid, at: now, by, layer: (fe.layerOf(r.f) || {}).name || '현장 추가', code: r.aid, summary: drop ? '[현장조사 추가 버림]' : '[현장조사 반영] 추가' };
                } else if (r.add) {
                    const id = fe.newId();
                    const a = r.add, fv = a.fv || {};
                    const rec = { t: a.t, auto: { blk: fv.blk || '', parcel: fv.addr || '', src: a.mark._nfn }, init: a.init, createdAt: now, createdBy: by, from: 'netfix:' + r.rid };
                    if (a.c) rec.c = a.c.map(p => [Math.round(p[0] * 1e7) / 1e7, Math.round(p[1] * 1e7) / 1e7]); else { rec.lat = a.lat; rec.lng = a.lng; }
                    ex[B + '/added/' + id] = rec;
                    ex[B + '/current/' + id] = { fields: { _src: '현장확인', _nf: a.mark._nf, _nft: a.mark._nft, _nfn: a.mark._nfn }, at: now, by, count: 1, layer: a.t === 'lm' ? '상수관로' : '밸브류' };
                    ex[B + '/manage/netfix/' + r.rid + '/applied'] = { at: now, by, add: id };
                    const k = recKey();
                    ex[B + '/recent/' + k] = { fid: id, at: now, by, layer: a.t === 'lm' ? '상수관로' : '밸브류', code: a.mark._nfn, summary: '[관망도보완 반영] 새 ' + (a.t === 'lm' ? '관로' : '밸브') };
                } else if (r.kind) {
                    ex[B + '/manage/' + r.kind + '/' + r.rid + '/applied'] = { at: now, by };
                    entries.push({ f: r.f, nv: r.nv, tag: r.kind === 'netfix' ? '관망도보완 반영' : '경계밸브 반영', extra: ex });
                    return;
                }
                entries.push({ f: null, extra: ex });
            });
            const btn = $(drop ? 'laDrop' : 'laRun');
            if (btn) btn.disabled = true;
            msg.textContent = '저장 중…';
            const t0 = performance.now();
            const res = await fe.applyToLayer(entries, by);
            if (res.result === 'error') { msg.textContent = '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'; if (btn) btn.disabled = false; return; }
            close();
            renderBox();
            const ms = performance.now() - t0;
            setTimeout(() => alert(`[${drop ? '버림' : '반영 완료'}] ${list.length}건 (${ms.toFixed(0)}ms)\n${res.result === 'ok' ? '클라우드에 저장되어 모든 직원에게 공유됩니다.' : res.result === 'timeout' ? '기기에 저장했습니다. 인터넷이 연결되면 자동으로 올라갑니다.' : '기기에만 저장했습니다.'}`), 30);
        };
        if ($('laRun')) $('laRun').onclick = () => run(false);
        if ($('laDrop')) $('laDrop').onclick = () => run(true);
    }

    // ── 현장조사 레이어 창 위 상자: 반영 전 건수 + [기존 레이어에 반영] ──
    function renderBox() {
        const box = $('svApplyBox');
        if (!box) return;
        const c = counts();
        box.innerHTML = `<div class="sv-apply ${c.e + c.a ? 'has' : ''}">
            <div class="sv-apply-t"><i class="fa-solid fa-layer-group"></i> 현장조사 레이어 <small>(관망도와 따로)</small></div>
            <div class="sv-apply-n">속성 수정 <b>${c.e}</b> · 추가 <b>${c.a}</b> <small>반영 전</small></div>
            <div class="sv-apply-btns"><button type="button" class="sv-mini" id="svApplyBtn" ${c.e + c.a ? '' : 'disabled'}><i class="fa-solid fa-file-circle-check"></i> 기존 레이어에 반영</button></div>
        </div>`;
        const b = $('svApplyBtn');
        if (b) b.onclick = () => open('survey');
    }
    let tm = 0;
    const later = () => { clearTimeout(tm); tm = setTimeout(renderBox, 80); };
    document.addEventListener('survey-layer-change', later);
    document.addEventListener('survey-mode-change', later);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', later); else later();

    window.LayerApply = { open, collect, renderBox };
})();
