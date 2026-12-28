/**
 * 김해관망관리 - '수정사항' 버튼과 변경 내역 창 (js/changeLog.js, 2026-12-12 사용자 요청)
 *
 * 오른쪽 위 관리자 버튼 옆 [수정사항 03]: 직원들이 관망도·관망관리·현장조사에서 추가·수정·삭제한 것이 저장될 때마다 숫자가 늘어남
 *   (빨간 테두리·하얀 글자). 숫자 = 마지막으로 이 창을 본 뒤 새로 생긴 변경 (기기마다 localStorage change_log_seen_v1).
 * 자료: {facilityEdits|_dev}/recent (facilityEditor·layerEdit·netManage·surveyTargets·편집 세션이 모두 여기에 한 줄씩 남김)
 *   + 줄을 누르면 {BASE}/history/{fid}/{key} 에서 항목별 '이전 → 이후' 를 불러와 보여 줌.
 * 창: 기간·종류(추가/수정/삭제)·수정자·레이어·찾기, 새 변경은 노란 '새' 표시, [위치] = 지도에서 그 대상으로, 엑셀 저장.
 */
(function () {
    'use strict';

    const IS_DEV = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    const BASE = IS_DEV ? 'waterManager/facilityEdits_dev' : 'waterManager/facilityEdits';
    const LS_SEEN = 'change_log_seen_v1' + (IS_DEV ? '_dev' : '');
    const LIMIT = 1500;
    const $ = (id) => document.getElementById(id);
    const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

    let rows = [];        // {key, fid, at, by, layer, code, summary}
    let listening = false;
    let seen = '';
    try { seen = localStorage.getItem(LS_SEEN) || ''; } catch (e) {}
    if (!seen) {   // 처음 쓰는 기기: 최근 7일 것부터 셈
        seen = new Date(Date.now() - 7 * 864e5).toISOString();
        try { localStorage.setItem(LS_SEEN, seen); } catch (e) {}
    }

    function getDb() {
        if (window.__facilityEditDb) return window.__facilityEditDb;
        try {
            if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) return firebase.database();
        } catch (e) {}
        return null;
    }

    const kindOf = (r) => {
        const s = String(r.summary || '');
        if (/삭제/.test(s)) return 'del';
        if (/신규 등록|등록$|^.*추가( \(|$)|가져오기/.test(s) && !/→/.test(s)) return 'add';
        return 'edit';
    };
    const KIND_LABEL = { add: '추가', edit: '수정', del: '삭제' };
    const fmt = (iso) => {
        const d = new Date(iso);
        if (isNaN(d)) return String(iso || '');
        const p = (x) => String(x).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
    };

    function unseen() { return rows.filter(r => String(r.at) > seen).length; }
    function updateBadge() {
        const b = $('changeLogCount'), btn = $('btnChangeLog');
        const n = unseen();
        if (b) { b.textContent = n > 99 ? '99+' : String(n).padStart(2, '0'); }
        if (btn) {
            btn.classList.toggle('has-new', n > 0);
            btn.title = n ? `수정사항 · 새 변경 ${n}건 (누르면 목록)` : '수정사항 (직원별 추가·수정·삭제 내역)';
        }
    }

    function listen() {
        if (listening) return;
        const db = getDb();
        if (!db) return;
        listening = true;
        db.ref(BASE + '/recent').limitToLast(LIMIT).on('value', (snap) => {
            const v = snap.val() || {};
            rows = Object.keys(v).map(k => ({ key: k, ...v[k] })).filter(r => r && r.at);
            rows.sort((a, b) => String(b.at).localeCompare(String(a.at)));
            updateBadge();
            if ($('clBody')) renderList();
        }, (err) => { listening = false; console.warn('[ChangeLog] 읽기 실패:', err); });
    }
    let tries = 0;
    const timer = setInterval(() => { listen(); if (listening || ++tries > 30) clearInterval(timer); }, 1000);

    // ───────────────────────── 창 ─────────────────────────
    const flt = { days: '7', kind: '', by: '', layer: '', q: '' };
    let seenAtOpen = '';
    let openKey = null;
    const histCache = new Map();

    function filtered() {
        const since = flt.days ? new Date(Date.now() - Number(flt.days) * 864e5).toISOString() : '';
        const q = flt.q.trim().toLowerCase();
        return rows.filter(r => (!since || String(r.at) >= since)
            && (!flt.kind || kindOf(r) === flt.kind)
            && (!flt.by || (r.by || '(이름 없음)') === flt.by)
            && (!flt.layer || (r.layer || '') === flt.layer)
            && (!q || `${r.code || ''} ${r.fid || ''} ${r.summary || ''} ${r.by || ''} ${r.layer || ''}`.toLowerCase().includes(q)));
    }

    function renderFilters() {
        const bys = [...new Set(rows.map(r => r.by || '(이름 없음)'))].sort();
        const lays = [...new Set(rows.map(r => r.layer || ''))].filter(Boolean).sort();
        const sb = $('clBy'), sl = $('clLayer');
        if (sb) sb.innerHTML = `<option value="">수정자 전체</option>${bys.map(b => `<option ${flt.by === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}`;
        if (sl) sl.innerHTML = `<option value="">레이어 전체</option>${lays.map(b => `<option ${flt.layer === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}`;
    }

    function renderList() {
        const body = $('clBody');
        if (!body) return;
        const list = filtered();
        const cnt = { add: 0, edit: 0, del: 0 };
        list.forEach(r => cnt[kindOf(r)]++);
        $('clSum').innerHTML = `<b>${list.length.toLocaleString()}</b>건 · <span class="cl-k add">추가 ${cnt.add}</span> <span class="cl-k edit">수정 ${cnt.edit}</span> <span class="cl-k del">삭제 ${cnt.del}</span>${rows.length >= LIMIT ? ` <small>(최근 ${LIMIT}건까지)</small>` : ''}`;
        if (!list.length) { body.innerHTML = `<div class="cl-empty">${rows.length ? '조건에 맞는 변경이 없습니다.' : getDb() ? '아직 변경 내역이 없습니다.' : '클라우드에 연결되지 않았습니다.'}</div>`; return; }
        const max = 400;
        let day = '';
        const html = [];
        list.slice(0, max).forEach(r => {
            const d = fmt(r.at).slice(0, 10);
            if (d !== day) { day = d; html.push(`<div class="cl-day">${esc(d)}</div>`); }
            const k = kindOf(r);
            const isNew = String(r.at) > seenAtOpen;
            html.push(`<div class="cl-row${isNew ? ' new' : ''}${openKey === r.key ? ' open' : ''}" data-key="${esc(r.key)}">
                <span class="cl-time">${esc(fmt(r.at).slice(11))}</span>
                <span class="cl-k ${k}">${KIND_LABEL[k]}</span>
                <span class="cl-by">${esc(r.by || '(이름 없음)')}</span>
                <span class="cl-layer">${esc(r.layer || '')}</span>
                <span class="cl-code">${esc(r.code || r.fid || '')}</span>
                <span class="cl-sum">${isNew ? '<b class="cl-new">새</b>' : ''}${esc(r.summary || '')}</span>
                <button type="button" class="cl-go" data-fid="${esc(r.fid || '')}" title="지도에서 보기"><i class="fa-solid fa-location-crosshairs"></i></button>
            </div>${openKey === r.key ? `<div class="cl-detail" id="clDetail">불러오는 중…</div>` : ''}`);
        });
        if (list.length > max) html.push(`<div class="cl-empty">앞의 ${max}건만 보입니다. 조건을 좁히거나 엑셀로 저장하세요.</div>`);
        body.innerHTML = html.join('');
        body.querySelectorAll('.cl-row').forEach(el => el.onclick = (e) => {
            if (e.target.closest('.cl-go')) return;
            openKey = openKey === el.dataset.key ? null : el.dataset.key;
            renderList();
            if (openKey) loadDetail(rows.find(r => r.key === openKey));
        });
        body.querySelectorAll('.cl-go').forEach(b => b.onclick = (e) => { e.stopPropagation(); goTo(b.dataset.fid); });
        if (openKey) loadDetail(rows.find(r => r.key === openKey));
    }

    async function loadDetail(r) {
        const box = $('clDetail');
        if (!box || !r) return;
        let h = histCache.get(r.key);
        if (h === undefined) {
            const db = getDb();
            try {
                const snap = db ? await db.ref(BASE + '/history/' + r.fid + '/' + r.key).once('value') : null;
                h = snap ? snap.val() : null;
            } catch (e) { h = null; }
            histCache.set(r.key, h);
        }
        const box2 = $('clDetail');
        if (!box2 || openKey !== r.key) return;
        const lines = [];
        lines.push(`<div><span>일시</span><b>${esc(fmt(r.at))}</b></div>`);
        lines.push(`<div><span>수정자</span><b>${esc(r.by || '(이름 없음)')}</b></div>`);
        lines.push(`<div><span>대상</span><b>${esc(r.layer || '')} ${esc(r.code || '')}</b> <small>${esc(r.fid || '')}</small></div>`);
        if (h) {
            const ch = h.changes || {};
            const ks = Object.keys(ch);
            if (ks.length) {
                lines.push(`<table class="cl-ch"><tr><th>항목</th><th>이전</th><th></th><th>이후</th></tr>${ks.map(k => `<tr><td>${esc(labelOf(r, k))}</td><td class="from">${esc(ch[k].from || '-')}</td><td>→</td><td class="to">${esc(ch[k].to || '-')}</td></tr>`).join('')}</table>`);
            } else if (h.created) lines.push('<div class="cl-note">새로 등록</div>');
            else if (h.deleted) lines.push('<div class="cl-note">삭제</div>');
            else if (h.geom) lines.push('<div class="cl-note">위치·모양 변경</div>');
            else if (h.survey || h.st) lines.push(`<div class="cl-note">${esc(r.summary || '')}</div>`);
            if (h.memo) lines.push(`<div><span>메모</span>${esc(h.memo)}</div>`);
            if (h.photos) lines.push(`<div><span>사진</span>${esc(h.photos)}장</div>`);
        } else {
            lines.push(`<div class="cl-note">${esc(r.summary || '')}</div>`);
        }
        box2.innerHTML = lines.join('');
    }
    // 항목 키 → 이름 (관리 레이어는 KINDS 의 l, 시설물은 키 그대로가 대부분 영문이라 흔한 것만 한글로)
    const COMMON = { pf: '회사 폴더 사진', year: '년도', mat: '관종', dia: '구경', len: '연장', dep: '심도', turn: '회전수', state: '개폐 상태', cde: '종류', name: '명칭', memo: '비고', mno: '계량기번호', cat: '업종', date: '날짜', part: '부위', cause: '원인', qty: '수량', rdate: '복구일', st: '상태', ph: '사진', cno: '수용가번호' };
    function labelOf(r, k) {
        const N = window.NetManage;
        if (N && N.KINDS) {
            for (const kk of Object.keys(N.KINDS)) {
                const K = N.KINDS[kk];
                if (K.name === r.layer && K.fields) { const f = K.fields.find(x => x.k === k); if (f) return f.l; }
            }
        }
        return COMMON[k] || k;
    }

    async function goTo(fid) {
        if (!fid) return;
        if (window.NetManage && window.NetManage.need && /^[BLUN][A-Z0-9]{5,}$/.test(fid)) await window.NetManage.need(5000);   // 관망관리 기록은 필요할 때 받음
        const N = window.NetManage, FE = window.FacilityEditor, m = window.mapManager;
        if (N && N.hasRecord && N.hasRecord(fid)) { close(); N.openRecord(fid); return; }
        let it = FE && FE.itemById ? FE.itemById(fid) : null;
        if (!it && window.LayerEdit) it = String(fid).startsWith('BLK') ? window.LayerEdit.blockById(fid) : window.LayerEdit.datasetItem(fid);
        if (!it || !m || !m.map) { alert('지도에서 찾을 수 없는 대상입니다 (삭제되었거나 다른 화면의 기록).'); return; }
        close();
        if (typeof window.switchMainView === 'function' && !document.body.classList.contains('manage-mode') && !document.body.classList.contains('survey-mode')) {
            const mv = $('mapViewContainer');
            if (mv && mv.style.display === 'none') window.switchMainView('MAP');
        }
        if (FE && FE.focus && FE.itemById(fid)) { FE.focus(fid); return; }
        const c = it.coordinates || it.c;
        const p = it.lat !== undefined && !c ? [it.lat, it.lng] : (c && c.length ? c[Math.floor((c.length - 1) / 2)] : null);
        if (p) m.map.setView(p, Math.max(m.map.getZoom(), 18), { animate: true });
        const hit = m.hitOfItem ? m.hitOfItem(it) : null;
        if (hit) { m.clearMultiSelect(); m._lastPickHit = hit; m.setGisSelection(hit.sel); if (typeof m.onFacilitySelect === 'function') m.onFacilitySelect(hit.facility); }
        else if (it.name && String(fid).startsWith('BLK') && m.highlightBlock) m.highlightBlock(it.name);
    }

    function exportXlsx() {
        if (typeof XLSX === 'undefined') { alert('엑셀 도구를 불러오지 못했습니다.'); return; }
        const list = filtered();
        const aoa = [['일시', '종류', '수정자', '레이어', '대상', '내용', '대상 ID']];
        list.forEach(r => aoa.push([fmt(r.at), KIND_LABEL[kindOf(r)], r.by || '', r.layer || '', r.code || '', r.summary || '', r.fid || '']));
        const ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!cols'] = [{ wch: 17 }, { wch: 6 }, { wch: 10 }, { wch: 14 }, { wch: 16 }, { wch: 60 }, { wch: 18 }];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, '수정사항');
        const d = new Date(), p = (x) => String(x).padStart(2, '0');
        XLSX.writeFile(wb, `수정사항_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.xlsx`);
    }

    function close() {
        const w = $('clWrap');
        if (w) w.remove();
        document.removeEventListener('keydown', onEsc, true);
    }
    function onEsc(e) { if (e.key === 'Escape' && $('clWrap')) { e.preventDefault(); e.stopPropagation(); close(); } }
    function open() {
        listen();
        if ($('clWrap')) { close(); return; }
        seenAtOpen = seen;
        const wrap = document.createElement('div');
        wrap.id = 'clWrap';
        wrap.className = 'svm-backdrop cl-back';
        wrap.innerHTML = `<div class="svm-card cl-card" role="dialog">
            <div class="svm-head"><b><i class="fa-solid fa-clipboard-list"></i> 수정사항 <small>직원별 추가·수정·삭제 내역</small></b><button type="button" class="svm-x" data-r="x">✕</button></div>
            <div class="cl-tools">
                <select id="clDays"><option value="1">오늘·어제</option><option value="7" selected>최근 7일</option><option value="30">최근 30일</option><option value="">전체</option></select>
                <select id="clKind"><option value="">종류 전체</option><option value="add">추가</option><option value="edit">수정</option><option value="del">삭제</option></select>
                <select id="clBy"></select>
                <select id="clLayer"></select>
                <input id="clQ" type="search" placeholder="관리번호·내용 찾기">
                <button type="button" class="svm-btn" id="clXlsx"><i class="fa-solid fa-file-excel"></i> 엑셀</button>
            </div>
            <div class="cl-sum" id="clSum"></div>
            <div class="cl-head"><span class="cl-time">시각</span><span class="cl-k">종류</span><span class="cl-by">수정자</span><span class="cl-layer">레이어</span><span class="cl-code">대상</span><span class="cl-sum">내용 (누르면 항목별 이전 → 이후)</span><span class="cl-go"></span></div>
            <div class="cl-body" id="clBody"></div>
        </div>`;
        document.body.appendChild(wrap);
        if (window.L) { L.DomEvent.disableClickPropagation(wrap); L.DomEvent.disableScrollPropagation(wrap); }
        wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
        wrap.querySelector('[data-r="x"]').onclick = close;
        document.addEventListener('keydown', onEsc, true);
        $('clDays').value = flt.days;
        $('clKind').value = flt.kind;
        $('clQ').value = flt.q;
        $('clDays').onchange = () => { flt.days = $('clDays').value; renderList(); };
        $('clKind').onchange = () => { flt.kind = $('clKind').value; renderList(); };
        $('clBy').onchange = () => { flt.by = $('clBy').value; renderList(); };
        $('clLayer').onchange = () => { flt.layer = $('clLayer').value; renderList(); };
        let qt = 0;
        $('clQ').oninput = () => { clearTimeout(qt); qt = setTimeout(() => { flt.q = $('clQ').value; renderList(); }, 150); };
        $('clXlsx').onclick = exportXlsx;
        renderFilters();
        renderList();
        // 본 것으로 표시 (창 안의 '새' 표시는 닫을 때까지 그대로)
        const newest = rows.length ? String(rows[0].at) : new Date().toISOString();
        if (newest > seen) { seen = newest; try { localStorage.setItem(LS_SEEN, seen); } catch (e) {} }
        updateBadge();
    }

    function init() {
        const btn = $('btnChangeLog');
        if (btn) btn.addEventListener('click', open);
        updateBadge();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.ChangeLog = { open, close, count: unseen, _rows: () => rows, _resetDb: () => { listening = false; listen(); } };
})();
