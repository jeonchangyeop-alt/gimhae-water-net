/**
 * 김해관망관리 - 수용가조사 현장 입력 항목 (2026-12-19 사용자 요청, 양식 = '##수용가_조사_집계표.xlsx' 의 '수용가조서' 시트)
 *
 * - 4.현장조사에서 '수용가조사' 작업에 든 수용가를 누르면 상세창에 입력 칸이 나옴:
 *   급수전현황(수도미터) · 급수전현황(보호통) · 수용가조사 + 부과량 자료에 없는 칸(조사번호·구경-1·이력현황)
 * - 기본현황·수도미터현황은 부과량 자료(수용가 레이어 + consumer_charge_data 최근 3개월)에서 읽기만 하고 여기에 저장하지 않음 (baseOf)
 * - [저장] / [저장 + 조사완료] → 조서·대장(js/surveyReport.js)에 바로 들어감. 저장 전에 쓰던 값은 이 기기에 남겨 둠(LS_DRAFT)
 * - 선택지(F[].opts)는 여기 한 곳에서 고침. 목록에 없는 값은 [직접 입력…]
 * 저장: {facilityEdits|_dev}/survey/forms/{작업이름(못 쓰는 글자는 _)}/{시설ID} = { f: {항목: 값}, at, by }
 *   작업마다 따로라서 조사항목에서 빼도 남고, 같은 작업에 다시 넣으면 이어짐. 성명·주소 같은 기본 자료는 저장하지 않음
 */
(function () {
    'use strict';
    const IS_DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const BASE = IS_DEV ? 'waterManager/facilityEdits_dev' : 'waterManager/facilityEdits';
    const LS_DRAFT = 'consumer_form_draft_v1' + (IS_DEV ? '_dev' : '');
    const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const filled = (v) => v !== undefined && v !== null && String(v).trim() !== '';

    // g: 묶음 · n: 양식 이름 · seg: 단추로 고르기 · opts: 목록(+직접 입력) · num: 숫자 · cmp: 부과 자료와 견줄 값
    const F = [
        { k: 'dia', g: 'meter', n: '구경', u: 'mm', num: true, opts: ['13', '15', '20', '25', '32', '40', '50', '75', '80', '100', '150', '200', '250', '300'], cmp: 'dia' },
        { k: 'mno', g: 'meter', n: '기물번호', cmp: 'mno' },
        { k: 'read', g: 'meter', n: '지침', u: 'm³', num: true },
        { k: 'diff', g: 'meter', n: '지침차이', u: 'm³', num: true },
        { k: 'est', g: 'meter', n: '인정부과여부', opts: ['해당없음', '인정부과'], seg: true },
        { k: 'swap', g: 'meter', n: '교체필요', opts: ['불필요', '필요'], seg: true },
        { k: 'ctrl', g: 'meter', n: '제어방식', opts: ['기계식', '전자식', '원격검침'] },
        { k: 'seal', g: 'meter', n: '봉인', opts: ['있음', '없음', '파손'] },
        { k: 'state', g: 'meter', n: '계량기상태', opts: ['정상', '고장', '파손', '누수', '침수', '매몰', '유리 흐림', '확인불가'] },
        { k: 'box', g: 'box', n: '보호통위치', opts: ['대문 안', '대문 밖', '마당', '건물 안', '건물 벽면', '보도', '도로', '화단', '지하'] },
        { k: 'boxSt', g: 'box', n: '보호통상태', opts: ['양호', '파손', '뚜껑 없음', '침수', '토사 매몰', '적치물', '보호통 없음'] },
        { k: 'move', g: 'box', n: '이설필요여부', opts: ['불필요', '필요'], seg: true },
        { k: 'hh', g: 'etc', n: '가구수', num: true },
        { k: 'fl', g: 'etc', n: '층수', num: true },
        { k: 'pres', g: 'etc', n: '수압', u: 'kgf/cm²', num: true },
        { k: 'first', g: 'etc', n: '1차조사 구분', opts: ['조사', '부재', '거부', '공가', '철거', '위치 못 찾음'] },
        { k: 'date', g: 'etc', n: '조사일자', date: true },
        { k: 'by', g: 'etc', n: '조사자' },
        { k: 'note', g: 'etc', n: '비고', area: true },
        { k: 'sno', g: 'doc', n: '조사번호' },
        { k: 'dia1', g: 'doc', n: '구경-1' },
        { k: 'hist', g: 'doc', n: '이력현황', wide: true }
    ];
    const G = [['meter', '급수전현황 (수도미터)'], ['box', '급수전현황 (보호통)'], ['etc', '수용가조사'], ['doc', '조서에만 있는 칸 <small>부과량 자료에 없어 필요하면 직접</small>']];
    const byK = Object.fromEntries(F.map(x => [x.k, x]));

    // ───────── 저장소: 작업 하나씩 필요할 때만 받음 ─────────
    const tk = (task) => String(task || '(이름 없는 작업)').replace(/[.#$\[\]\/\u0000-\u001f\u007f]/g, '_');
    const PATH = (task, id) => `${BASE}/survey/forms/${tk(task)}${id ? '/' + id : ''}`;
    const store = new Map();     // tk → { v: {시설ID: 기록}, ready, p }
    const getDb = () => {
        if (window.__facilityEditDb) return window.__facilityEditDb;
        try { if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) return firebase.database(); } catch (e) {}
        return null;
    };
    const fire = (task) => document.dispatchEvent(new CustomEvent('consumer-form-change', { detail: { tk: tk(task) } }));
    // 처음 부르면 받기 시작, 받으면 true (8초 안에 못 받으면 false)
    function ensure(task) {
        const key = tk(task);
        let s = store.get(key);
        if (!s) store.set(key, s = { v: {}, ready: false, p: null });
        if (s.ready) return Promise.resolve(true);
        if (s.p) return s.p;
        const db = getDb();
        if (!db) return Promise.resolve(false);
        s.p = new Promise((ok) => {
            const t = setTimeout(() => { ok(false); s.p = null; }, 8000);
            if (s.on) return;
            s.on = true;
            db.ref(PATH(task)).on('value', (snap) => { s.v = snap.val() || {}; s.ready = true; prune(key, s.v); clearTimeout(t); ok(true); fire(task); },
                () => { s.on = false; s.p = null; clearTimeout(t); ok(false); });
        });
        return s.p;
    }
    const recOf = (task, id) => ((store.get(tk(task)) || {}).v || {})[id] || null;
    const get = (task, id) => (recOf(task, id) || {}).f || {};
    const isReady = (task) => !!(store.get(tk(task)) || {}).ready;

    // ───────── 부과량 자료: 기본현황·수도미터현황 ─────────
    window.addEventListener('consumer-charge-change', () => { charge = null; chargeP = null; });       // 새 부과량이 올라옴 (app.js)
    let charge = null, chargeP = null;      // Map(수용가번호 → [월 사용량 3개])
    function ensureCharge() {
        if (charge) return Promise.resolve(charge);
        if (chargeP) return chargeP;
        const job = typeof window.loadConsumerChargeData === 'function' ? window.loadConsumerChargeData() : Promise.resolve(null);
        return (chargeP = job.then(d => {
            chargeP = null;
            if (!d || !d.blocks) return null;
            const m = new Map();
            Object.values(d.blocks).forEach(l => l.forEach(c => m.set(String(c.cNo), [c.m1, c.m2, c.m3])));
            charge = { m, lab: (d.monthLabels || d.months || []).map(String) };
            return charge;
        }).catch(() => { chargeP = null; return null; }));
    }
    const ymNum = (s) => { const m = String(s || '').match(/(\d{2,4})\D+(\d{1,2})/); return m ? (+m[1] % 100) * 12 + +m[2] - 1 : 0; };
    // 조서의 월 칸 3개: 부과 자료 최근 3개월. 1.부과량검토에서 더 최근 달을 올렸으면 그 달을 마지막 칸에
    function months() {
        const lab = charge ? charge.lab : [], CR = window.ChargeReview, ly = CR && CR.monthLabel ? ymNum(CR.monthLabel()) : 0;
        const ns = lab.map(ymNum), newer = !!(ly && (!ns.length || ly > ns[ns.length - 1]));
        const two = (n) => String(n % 12 + 1).padStart(2, '0') + '월';
        if (!ns.length) return { newer: false, lab: ['', '', ''], has: false };
        return { newer, has: true, lab: newer ? [two(ns[1]), two(ns[2]), two(ly)] : ns.map(two) };
    }
    const strip = (t) => String(t || '').replace(/^경상남도\s*/, '').replace(/^김해시\s*/, '').trim();
    function baseOf(it) {
        if (!it) return {};
        let a = it;
        if (it._added && window.FacilityEditor) {
            const x = window.FacilityEditor.attrsOf(it) || {}, au = it.auto || {};
            a = { name: x.name, cno: x.cno, mno: x.mno, dia: x.dia, cat: x.cat, blk: au.block || au.blk || it.blk, addr: au.road || au.addr || it.addr, oaddr: au.parcel || it.oaddr };
        }
        const c = charge && a.cno ? charge.m.get(String(a.cno)) : null, mo = months();
        const u = c ? c.map(v => (filled(v) && isFinite(v) ? Math.round(v * 10) / 10 : '')) : ['', '', ''];
        const nb = window.NetManage && window.NetManage.ui ? window.NetManage.ui.blkName : (x) => x;
        return { name: a.name || '', cno: a.cno || '', mno: a.mno || '', dia: a.dia || '', cat: a.cat || '', blk: nb(a.blk || ''), addr: strip(a.oaddr), road: strip(a.addr),
            use: mo.newer ? [u[1], u[2], filled(it.use) ? it.use : ''] : u };
    }

    // ───────── 입력 중인 값 (저장 전) ─────────
    let drafts = {};
    try { drafts = JSON.parse(localStorage.getItem(LS_DRAFT) || '{}') || {}; } catch (e) { drafts = {}; }
    const dk = (task, id) => tk(task) + '\n' + id;
    const keepDrafts = () => { if (window.__deviceWiping) return; try { localStorage.setItem(LS_DRAFT, JSON.stringify(drafts)); } catch (e) {} };
    const draftOf = (task, id) => drafts[dk(task, id)] || null;
    const today = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
    const lastName = () => { try { return localStorage.getItem('last_surveyor_name') || ''; } catch (e) { return ''; } };
    // 저장을 늦게 확인한 경우: 저장된 값과 같아진 입력은 '저장 전'에서 뺌
    function prune(key, v) {
        let n = 0;
        Object.keys(drafts).filter(k => k.startsWith(key + '\n')).forEach(k => {
            const f = (v[k.slice(key.length + 1)] || {}).f || {}, d = drafts[k];
            Object.keys(d).forEach(x => { if (filled(f[x]) ? String(f[x]) === d[x] : !d[x]) { delete d[x]; n++; } });
            if (!Object.keys(d).length) delete drafts[k];
        });
        if (n) keepDrafts();
    }
    // 조사일자·조사자는 처음 입력할 때 오늘·마지막 이름으로 (저장을 눌러야 남음)
    const defaults = (f) => ({ date: filled(f.date) ? f.date : today(), by: filled(f.by) ? f.by : lastName() });
    const valuesOf = (task, id) => { const f = get(task, id); return { ...f, ...defaults(f), ...(draftOf(task, id) || {}) }; };

    // ───────── 상세창 입력 칸 ─────────
    function fieldHtml(x, v, b) {
        const val = filled(v[x.k]) ? String(v[x.k]) : '';
        const lab = `<span class="cs-l">${x.n}${x.u ? ` <small>${x.u}</small>` : ''}</span>`;
        let ctl;
        if (x.seg) ctl = `<span class="cs-seg">${x.opts.map(o => `<button type="button" data-seg="${x.k}" data-v="${esc(o)}" class="${o === val ? 'on' : ''} ${o === '필요' || o === '인정부과' ? 'w' : ''}">${o}</button>`).join('')}</span>`;
        else if (x.opts) ctl = `<select class="svm-input" data-cf="${x.k}"><option value="">-</option>${(val && !x.opts.includes(val) ? [val, ...x.opts] : x.opts).map(o => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}<option value="__c">직접 입력…</option></select>`;
        else if (x.area) ctl = `<textarea class="svm-input" data-cf="${x.k}" rows="2">${esc(val)}</textarea>`;
        else ctl = `<input class="svm-input" data-cf="${x.k}" type="${x.date ? 'date' : 'text'}" ${x.num ? 'inputmode="decimal"' : ''} value="${esc(val)}" autocomplete="off" ${x.k === 'sno' ? 'placeholder="비우면 자동"' : ''}>`;
        const bv = x.cmp ? String(b[x.cmp] || '') : '';
        const cmp = x.cmp ? `<span class="cs-cmp ${val && bv && val !== bv ? 'ne' : ''}" data-cmp="${x.k}" data-b="${esc(bv)}">부과 자료 ${esc(bv) || '-'}${bv && val !== bv ? ` <button type="button" class="sv-link" data-same="${x.k}">같음</button>` : ''}</span>` : '';
        return `<label class="cs-fd ${x.area || x.wide ? 'wide' : ''}">${lab}${ctl}${cmp}</label>`;
    }
    // f: 시설 · rec: 조사항목 기록(survey/targets)
    function html(f, rec) {
        const task = rec.task || '', id = String(f.id), ready = isReady(task);
        if (!ready) ensure(task);
        const r = recOf(task, id), v = valuesOf(task, id), b = baseOf(f), dr = draftOf(task, id);
        const when = r && r.at ? new Date(r.at) : null;
        return `<div class="cs-form" data-csid="${esc(id)}" data-cstask="${esc(task)}">
            <div class="cs-h"><b><i class="fa-solid fa-pen-to-square"></i> 수용가 조사 입력</b><span class="${dr ? 'dr' : ''}">${dr ? '저장 전' : r ? `저장됨 ${when ? `${when.getMonth() + 1}/${when.getDate()} ` : ''}${esc(r.by || '')}` : ready ? '아직 입력 없음' : '불러오는 중…'}</span></div>
            ${G.map(([g, n]) => `<details class="nm-sec cs-sec" ${g === 'doc' ? '' : 'open'}><summary class="nm-sec-t">${n}</summary><div class="nm-form cols2">${F.filter(x => x.g === g).map(x => fieldHtml(x, v, b)).join('')}</div></details>`).join('')}
            <div class="cs-btns"><button type="button" class="svm-btn" data-save="0"><i class="fa-solid fa-check"></i> 저장</button>${rec.st === 'done' ? '' : '<button type="button" class="svm-btn primary" data-save="1"><i class="fa-solid fa-circle-check"></i> 저장 + 조사완료</button>'}${dr ? '<button type="button" class="sv-link" data-drop="1">입력 취소</button>' : ''}</div>
        </div>`;
    }
    function bind(root, f, refresh) {
        const el = root.querySelector('.cs-form');
        if (!el) return;
        const id = el.dataset.csid, task = el.dataset.cstask;
        const put = (k, val) => {
            const key = dk(task, id), cur = get(task, id), df = defaults(cur), d = drafts[key] || (drafts[key] = {});
            val = String(val).trim();
            const was = filled(cur[k]) ? String(cur[k]) : (df[k] || '');
            if (val === was) delete d[k]; else d[k] = val;
            if (!Object.keys(d).length) delete drafts[key];
            keepDrafts();
            const st = el.querySelector('.cs-h span');
            if (drafts[key] && st) { st.textContent = '저장 전'; st.className = 'dr'; }
            const c = el.querySelector(`[data-cmp="${k}"]`);
            if (c) c.classList.toggle('ne', !!val && !!c.dataset.b && val !== c.dataset.b);
        };
        el.querySelectorAll('[data-cf]').forEach(c => {
            const x = byK[c.dataset.cf];
            c.addEventListener(c.tagName === 'SELECT' ? 'change' : 'input', () => {
                if (c.value === '__c') {
                    const t = (prompt(`${x.n}을(를) 직접 입력해 주세요.`) || '').trim();
                    if (!t) { c.value = valuesOf(task, id)[x.k] || ''; return; }
                    const o = new Option(t, t); c.insertBefore(o, c.options[1]); c.value = t;
                }
                put(x.k, c.value);
            });
            c.addEventListener('keydown', (e) => e.stopPropagation());
        });
        el.querySelectorAll('[data-seg]').forEach(b => b.addEventListener('click', (e) => {
            e.preventDefault();
            const on = !b.classList.contains('on');
            b.parentElement.querySelectorAll('button').forEach(x => x.classList.toggle('on', on && x === b));
            put(b.dataset.seg, on ? b.dataset.v : '');
        }));
        el.querySelectorAll('[data-same]').forEach(b => b.addEventListener('click', (e) => {
            e.preventDefault();
            const k = b.dataset.same, c = el.querySelector(`[data-cf="${k}"]`), v = el.querySelector(`[data-cmp="${k}"]`).dataset.b;
            if (c.tagName === 'SELECT' && ![...c.options].some(o => o.value === v)) c.insertBefore(new Option(v, v), c.options[1]);
            c.value = v; put(k, v); b.remove();
        }));
        el.querySelectorAll('[data-save]').forEach(b => b.addEventListener('click', async () => {
            const all = [...el.querySelectorAll('[data-save]')];
            all.forEach(x => { x.disabled = true; });
            const ok = await save(task, f, b.dataset.save === '1');
            if (ok) refresh(); else all.forEach(x => { x.disabled = false; });
        }));
        const dp = el.querySelector('[data-drop]');
        if (dp) dp.addEventListener('click', () => { if (!confirm('저장하지 않은 입력을 지우고 저장된 값으로 되돌릴까요?')) return; delete drafts[dk(task, id)]; keepDrafts(); refresh(); });
    }
    async function save(task, f, done) {
        const id = String(f.id), db = getDb();
        if (!db) { alert('클라우드에 연결되어 있지 않아 저장할 수 없습니다.\n입력한 값은 이 기기에 남아 있습니다.'); return false; }
        if (!isReady(task) && !await ensure(task)) { alert('저장된 값을 받지 못해 저장을 멈췄습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.\n입력한 값은 이 기기에 남아 있습니다.'); return false; }
        const cur = get(task, id), v = valuesOf(task, id), changes = {}, u = {}, next = { ...cur };
        F.forEach(({ k, n }) => {
            const a = filled(cur[k]) ? String(cur[k]) : '', b = filled(v[k]) ? String(v[k]).trim() : '';
            if (a === b) return;
            changes[n + (k === 'dia' || k === 'mno' ? ' (현장)' : '')] = { from: a, to: b };
            u[`${PATH(task, id)}/f/${k}`] = b || null;
            if (b) next[k] = b; else delete next[k];
        });
        const ST = window.SurveyTargets, rec = ST.get(id) || {};
        if (!Object.keys(changes).length) {
            if (done && rec.st !== 'done') { const r = await ST.patch([id], { st: 'done' }); return r !== 'error' && r !== 'cancel'; }
            alert('바뀐 내용이 없습니다.'); return false;
        }
        const by = ST.whoAmI();      // 저장한 사람 (조사자 칸은 따로)
        if (!by) return false;
        if (!filled(next.by)) { next.by = by; u[`${PATH(task, id)}/f/by`] = by; changes['조사자'] = { from: '', to: by }; }
        const now = new Date().toISOString();
        let hk = null;
        try { hk = db.ref(`${BASE}/history/${id}`).push().key; } catch (e) {}
        hk = hk || 'L' + Date.now().toString(36);
        const names = Object.keys(changes), lb = ST.labelOf(id);
        u[`${PATH(task, id)}/at`] = now;
        u[`${PATH(task, id)}/by`] = by;
        u[`${BASE}/history/${id}/${hk}`] = { at: now, by, memo: '수용가 조사 입력', kind: 'consumer', task, layer: lb.layer, code: lb.code, changes, stage: 'survey' };
        u[`${BASE}/recent/${hk}`] = { fid: id, at: now, by, layer: lb.layer, code: lb.code, summary: `[수용가조사] ${names.slice(0, 3).join('·')}${names.length > 3 ? ` 외 ${names.length - 3}개` : ''} 입력` };
        let r;
        try { r = await Promise.race([db.ref().update(u).then(() => 'ok'), new Promise(x => setTimeout(() => x('slow'), 12000))]); } catch (e) { console.warn('[수용가조사] 저장 실패', e); r = 'error'; }
        if (r === 'error') { alert('저장하지 못했습니다. 입력한 값은 이 기기에 남아 있으니 잠시 후 다시 눌러 주세요.'); return false; }
        if (r === 'slow') { alert('인터넷이 느려 아직 저장을 확인하지 못했습니다. 입력한 값은 이 기기에 남겨 두었으니 잠시 후 다시 눌러 주세요.'); return false; }
        delete drafts[dk(task, id)];
        keepDrafts();
        const s = store.get(tk(task));
        s.v = { ...s.v, [id]: { f: next, at: now, by } };
        fire(task);
        if (done && rec.st !== 'done') { const p = await ST.patch([id], { st: 'done' }); if (p === 'error') alert('입력한 값은 저장했지만 조사완료로 바꾸지 못했습니다. 위쪽 [조사완료]를 눌러 주세요.'); }
        return true;
    }
    window.ConsumerSurvey = { F, html, bind, save, ensure, ensureCharge, isReady, get, months, baseOf, draftOf, _reset: () => { store.clear(); drafts = {}; keepDrafts(); } };
})();
