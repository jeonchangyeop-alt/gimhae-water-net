/**
 * 김해관망관리 - 현장조사 사진: 상세창의 왼쪽 칸 근경 · 오른쪽 칸 원경 (2026-12-16 사용자 요청)
 *
 * - 4.현장조사 화면의 모든 시설 상세창(밸브·수용가·관로·현장추가)과 수압측정 지점 창에 같은 칸을 씀
 * - 칸을 누르면 촬영·앨범에서 골라 바로 저장(긴 변 1024px 압축, js/imageCompressor.js). 들어 있는 사진을 누르면 크게 보기 → 바꾸기·지우기·내려받기
 * - 사진은 상세창을 열 때만 받고(한 장 약 100~150KB), 있는지 없는지는 작은 목록(photos_meta)만 받아 둠
 * 저장: {facilityEdits|_dev}/survey/photos/{시설ID}/{near|far} = dataURL
 *       {facilityEdits|_dev}/survey/photos_meta/{시설ID}/{near|far} = { at, by, kb }
 */
(function () {
    'use strict';
    const IS_DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const BASE = IS_DEV ? 'waterManager/facilityEdits_dev' : 'waterManager/facilityEdits';
    const SLOTS = [['near', '근경'], ['far', '원경']];
    const nameOf = (s) => (s === 'near' ? '근경' : '원경');
    const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const idOf = (id) => String(id).split('~')[0];
    let meta = {};
    const cache = new Map();      // 시설ID → {near, far, _near: 그 사진의 at}
    const busy = new Map();       // '시설ID|칸' → 올리는 중인 사진
    const getDb = () => {
        if (window.__facilityEditDb) return window.__facilityEditDb;
        try { if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) return firebase.database(); } catch (e) {}
        return null;
    };
    const changed = () => document.dispatchEvent(new CustomEvent('survey-photos-change'));
    let listening = false, tries = 0;
    function listen() {
        const db = getDb();
        if (listening || !db) return;
        listening = true;
        db.ref(BASE + '/survey/photos_meta').on('value', (snap) => {
            meta = snap.val() || {};
            // 다른 사람이 바꾸거나 지운 사진은 다시 받게 함
            cache.forEach((c, id) => SLOTS.forEach(([s]) => { if (c[s] && ((meta[id] || {})[s] || {}).at !== c['_' + s]) delete c[s]; }));
            refresh();
            changed();
        }, () => { listening = false; });
    }
    const timer = setInterval(() => { listen(); if (listening || ++tries > 30) clearInterval(timer); }, 1000);

    const metaOf = (id) => meta[idOf(id)] || {};
    const count = (id) => SLOTS.filter(([s]) => metaOf(id)[s]).length;

    function slotHtml(id, s) {
        const m = metaOf(id)[s], b = busy.get(id + '|' + s), src = b || (cache.get(id) || {})[s];
        const d = m && m.at ? new Date(m.at) : null;
        const when = b ? '저장 중…' : d && !isNaN(d) ? `${d.getMonth() + 1}/${d.getDate()} ${esc(m.by || '')}` : '';
        if (!m && !b) return `<label class="sv-ph-slot empty" data-s="${s}"><span class="sv-ph-cap">${nameOf(s)}</span><i class="fa-solid fa-camera"></i><em>사진 넣기</em><input type="file" accept="image/*" hidden></label>`;
        return `<div class="sv-ph-slot ${b ? 'busy' : ''}" data-s="${s}" role="button" title="누르면 크게 보기 · 바꾸기 · 지우기"><span class="sv-ph-cap">${nameOf(s)}</span>${src ? `<img src="${esc(src)}" alt="${nameOf(s)} 사진">` : '<em>불러오는 중…</em>'}<small>${when}</small></div>`;
    }
    const rowHtml = (id) => SLOTS.map(([s]) => slotHtml(id, s)).join('');
    function html(id) {
        id = idOf(id);
        return `<div class="sv-ph" data-phid="${esc(id)}"><div class="sv-ph-h"><i class="fa-solid fa-camera"></i> 현장 사진</div><div class="sv-ph-row">${rowHtml(id)}</div></div>`;
    }
    function refresh(id) {
        document.querySelectorAll('.sv-ph[data-phid]').forEach(el => {
            const fid = el.dataset.phid;
            if (id && fid !== id) return;
            el.querySelector('.sv-ph-row').innerHTML = rowHtml(fid);
            bindOne(el);
        });
    }
    function bindOne(el) {
        const id = el.dataset.phid;
        el.querySelectorAll('.sv-ph-slot').forEach(sl => {
            const s = sl.dataset.s, inp = sl.querySelector('input');
            if (inp) inp.onchange = () => { const f = inp.files && inp.files[0]; if (f) put(id, s, f); };
            else sl.onclick = () => { if (!busy.has(id + '|' + s)) view(id, s); };
            sl.ondragover = (e) => { e.preventDefault(); sl.classList.add('over'); };
            sl.ondragleave = () => sl.classList.remove('over');
            sl.ondrop = (e) => {
                e.preventDefault(); sl.classList.remove('over');
                const f = [...(e.dataTransfer.files || [])].find(x => /^image\//.test(x.type));
                if (f && (!metaOf(id)[s] || confirm(`${nameOf(s)} 사진을 바꿀까요?\n지금 사진은 지워집니다.`))) put(id, s, f);
            };
        });
        load(id);
    }
    function bind(root) { listen(); (root || document).querySelectorAll('.sv-ph[data-phid]').forEach(bindOne); }

    async function load(id) {
        const need = SLOTS.filter(([s]) => metaOf(id)[s] && !(cache.get(id) || {})[s]);
        const db = getDb();
        if (!need.length || !db) return;
        const c = cache.get(id) || {};
        if (c._loading) return;
        c._loading = true;
        cache.delete(id); cache.set(id, c);
        if (cache.size > 30) cache.delete(cache.keys().next().value);
        let got = 0;
        for (const [s] of need) {
            const at = metaOf(id)[s] && metaOf(id)[s].at;
            try {
                const v = (await db.ref(BASE + '/survey/photos/' + id + '/' + s).once('value')).val();
                if (v) { c[s] = v; c['_' + s] = at; got++; }
            } catch (e) { console.warn('[현장 사진] 받지 못함', e); }
        }
        c._loading = false;
        if (got) refresh(id);
    }
    // 대장용: 있는 사진만 받아 {near, far} 로
    async function get(id) {
        id = idOf(id);
        const out = {}, db = getDb();
        for (const [s] of SLOTS) {
            if (!metaOf(id)[s]) continue;
            out[s] = (cache.get(id) || {})[s] || '';
            if (!out[s] && db) try { out[s] = (await db.ref(BASE + '/survey/photos/' + id + '/' + s).once('value')).val() || ''; } catch (e) { console.warn('[현장 사진] 받지 못함', e); }
        }
        return out;
    }
    const toDataUrl = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });
    function who() {
        let by = localStorage.getItem('last_surveyor_name') || '';
        if (!by) { by = (prompt('조사자 이름을 입력해 주세요.') || '').trim(); if (by) try { localStorage.setItem('last_surveyor_name', by); } catch (e) {} }
        return by;
    }
    // 이력에 남길 레이어·이름: 수압측정 지점은 블록·번호, 나머지는 조사항목 쪽 이름
    function label(id) {
        if (/^PZ-/.test(id) && window.PressureSurvey) { const r = window.PressureSurvey._state().raw[id] || {}; return { layer: '수압측정', code: `${r.blk || ''} ${r.pno || ''}`.trim() || id }; }
        const t = window.SurveyTargets && window.SurveyTargets.labelOf ? window.SurveyTargets.labelOf(id) : null;
        return t || { layer: '현장조사', code: id };
    }
    async function write(u) {
        const db = getDb();
        if (!db) return 'error';
        try { return await Promise.race([db.ref().update(u).then(() => 'ok'), new Promise(r => setTimeout(() => r('slow'), 20000))]); }
        catch (e) { console.warn('[현장 사진] 저장 실패', e); return 'error'; }
    }
    function logTo(u, id, by, now, text) {
        let key = null;
        try { key = getDb().ref(BASE + '/history/' + id).push().key; } catch (e) {}
        key = key || 'L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        const l = label(id);
        u[BASE + '/history/' + id + '/' + key] = { at: now, by, memo: text, changes: {}, photos: 0, layer: l.layer, code: l.code, stage: 'survey' };
        u[BASE + '/recent/' + key] = { fid: id, at: now, by, layer: l.layer, code: l.code, summary: '[현장조사] ' + text };
    }
    async function put(id, s, file) {
        id = idOf(id);
        const k = id + '|' + s;
        if (busy.has(k)) return;
        if (!getDb()) { alert('클라우드에 연결되어 있지 않아 사진을 저장할 수 없습니다.'); refresh(id); return; }
        const by = who();
        if (!by) { refresh(id); return; }
        let url;
        try { url = await toDataUrl((await window.imageCompressor.processImage(file, 'normal')).compressedBlob); }
        catch (e) { alert('이 파일은 사진으로 읽을 수 없습니다.'); refresh(id); return; }
        busy.set(k, url);
        refresh(id);
        const now = new Date().toISOString(), m = { at: now, by, kb: Math.round(url.length / 1024) }, u = {};
        u[BASE + '/survey/photos/' + id + '/' + s] = url;
        u[BASE + '/survey/photos_meta/' + id + '/' + s] = m;
        logTo(u, id, by, now, `${nameOf(s)} 사진 ${metaOf(id)[s] ? '바꿈' : '넣음'}`);
        const r = await write(u);
        busy.delete(k);
        if (r === 'error') { refresh(id); alert(`${nameOf(s)} 사진을 저장하지 못했습니다. 인터넷 연결을 확인하고 다시 넣어 주세요.`); return; }
        meta[id] = Object.assign({}, meta[id], { [s]: m });
        const c = cache.get(id) || {}; c[s] = url; c['_' + s] = now; cache.set(id, c);
        refresh(id);
        changed();
        if (r === 'slow') alert('인터넷이 느려 사진을 아직 올리는 중입니다. 잠시 이 화면을 닫지 마세요.');
    }
    async function del(id, s) {
        const by = who();
        if (!by) return false;
        const now = new Date().toISOString(), u = {};
        u[BASE + '/survey/photos/' + id + '/' + s] = null;
        u[BASE + '/survey/photos_meta/' + id + '/' + s] = null;
        logTo(u, id, by, now, `${nameOf(s)} 사진 지움`);
        if (await write(u) === 'error') { alert('지우지 못했습니다. 인터넷 연결을 확인해 주세요.'); return false; }
        if (meta[id]) { const m = Object.assign({}, meta[id]); delete m[s]; meta[id] = m; }
        const c = cache.get(id); if (c) delete c[s];
        refresh(id);
        changed();
        return true;
    }
    // 크게 보기
    function view(id, s) {
        const old = document.getElementById('svPhView'); if (old) old.remove();
        const src = (cache.get(id) || {})[s], m = metaOf(id)[s] || {}, l = label(id);
        if (!src) { load(id); return; }
        const el = document.createElement('div');
        el.id = 'svPhView';
        el.className = 'svm-backdrop sv-ph-view';
        const other = s === 'near' ? 'far' : 'near';
        el.innerHTML = `<div class="sv-ph-vbox"><div class="sv-ph-vh"><b>${nameOf(s)}</b><span>${esc(l.code)} · ${esc(String(m.at || '').slice(0, 10))} ${esc(m.by || '')}</span><button type="button" class="svm-x" data-a="x" title="닫기"><i class="fa-solid fa-xmark"></i></button></div>
            <img src="${esc(src)}" alt="${nameOf(s)} 사진">
            <div class="sv-ph-vf">${(cache.get(id) || {})[other] ? `<button type="button" class="svm-btn" data-a="other">${nameOf(other)} 보기</button>` : ''}<button type="button" class="svm-btn" data-a="save">내려받기</button><label class="svm-btn">바꾸기<input type="file" accept="image/*" hidden></label><button type="button" class="svm-btn danger" data-a="del">지우기</button></div></div>`;
        el.addEventListener('click', async (e) => {
            const a = e.target.closest('[data-a]');
            if (e.target === el || (a && a.dataset.a === 'x')) { el.remove(); return; }
            if (!a) return;
            if (a.dataset.a === 'other') view(id, other);
            else if (a.dataset.a === 'save') {
                const x = document.createElement('a');
                x.href = src; x.download = `${String(l.code || id).replace(/[\\/:*?"<>|]/g, '_')}_${nameOf(s)}.${/^data:image\/webp/.test(src) ? 'webp' : 'jpg'}`;
                document.body.appendChild(x); x.click(); x.remove();
            } else if (a.dataset.a === 'del' && confirm(`${nameOf(s)} 사진을 지울까요?\n되돌릴 수 없습니다.`)) { if (await del(id, s)) el.remove(); }
        });
        el.querySelector('input').onchange = (e) => {
            const f = e.target.files && e.target.files[0];
            if (f && confirm(`${nameOf(s)} 사진을 새 사진으로 바꿀까요?\n지금 사진은 지워집니다.`)) { el.remove(); put(id, s, f); }
            else e.target.value = '';
        };
        document.body.appendChild(el);
    }
    const slots = (id) => SLOTS.filter(([s]) => metaOf(id)[s]).map(([s]) => s);   // 사진이 있는 칸 (조사 SHP·사진 내려받기)
    window.SurveyPhotos = { html, bind, count, slots, put, get, _state: () => ({ meta, cache, busy }), _reset: () => { listening = false; meta = {}; cache.clear(); listen(); } };
})();
