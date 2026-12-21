/**
 * 김해관망관리 - 편집 세션 (js/editSession.js, 2026-12-12 사용자 요청: QGIS 처럼)
 *
 * 편집 막대(js/qgEdit.js)의 ✏ 로 편집을 켠 레이어에서 한 추가·이동·삭제·속성 수정은 바로 클라우드에 쓰지 않고 여기에 모아 둠.
 *   · 지도·상세창에는 바로 보임 (각 모듈이 기기 쪽에 '덧씌우기'로 반영)
 *   · ✏ 로 편집을 끄거나 편집 막대를 닫으면 "수정 내용을 반영하겠습니까?" → 예(한꺼번에 저장) / 아니오(모두 되돌림) / 취소(계속 편집)
 *   · 편집 막대의 [편집 저장] 은 편집을 끄지 않고 지금까지 모은 것을 저장
 *   · Ctrl+Z (그리기 중이 아닐 때) = 그 레이어의 마지막 변경 되돌리기
 * 작업(op) = { layer, kind: 'add'|'geom'|'del'|'attr', fid, label,
 *              updates (만들 때 정해진 저장 내용) 또는 build(by, now) → updates (저장할 때 만듦),
 *              after(by, now) 저장 뒤 기기 쪽 정리, revert() 되돌리기 }
 */
(function () {
    'use strict';

    const ops = [];
    let seq = 0;
    const KIND_NAME = { add: '추가', geom: '이동·모양', del: '삭제', attr: '속성' };

    function getDb() {
        if (window.__facilityEditDb) return window.__facilityEditDb; // 테스트용 대체 저장소
        try {
            if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) return firebase.database();
        } catch (e) {}
        return null;
    }
    function withTimeout(p, ms) {
        return Promise.race([p.then(() => 'ok'), new Promise(r => setTimeout(() => r('timeout'), ms))]);
    }
    function askName(action) {
        let by = (document.getElementById('inputSurveyor')?.value || localStorage.getItem('last_surveyor_name') || '').trim();
        if (!by) by = (prompt(`${action || '수정'}하는 사람 이름을 입력해 주세요.`) || '').trim();
        if (by) { try { localStorage.setItem('last_surveyor_name', by); } catch (e) {} }
        return by;
    }
    function emit() {
        document.dispatchEvent(new CustomEvent('edit-session-change', { detail: { count: ops.length } }));
        if (window.QgEdit && window.QgEdit.sync) window.QgEdit.sync();
    }

    const isOn = (layer) => !!(layer && window.QgEdit && window.QgEdit.isOpen && window.QgEdit.isOpen() && window.QgEdit.isEditing(layer));
    function queue(op) {
        op.id = ++seq;
        op.at = Date.now();
        ops.push(op);
        emit();
        return op.id;
    }
    const list = (layer) => ops.filter(o => !layer || o.layer === layer || (Array.isArray(layer) && layer.includes(o.layer)));
    const match = (layers) => (o) => !layers || (Array.isArray(layers) ? layers.includes(o.layer) : o.layer === layers);
    function summary(layers) {
        const s = { add: 0, geom: 0, del: 0, attr: 0, total: 0 };
        ops.filter(match(layers)).forEach(o => { s[o.kind] = (s[o.kind] || 0) + 1; s.total++; });
        s.text = Object.keys(KIND_NAME).filter(k => s[k]).map(k => `${KIND_NAME[k]} ${s[k]}`).join(' · ');
        return s;
    }
    // 저장 없이 목록에서만 뺌 (예: 저장 전 추가한 점을 지우면 그 '추가' 작업도 없어짐)
    function drop(pred) {
        for (let i = ops.length - 1; i >= 0; i--) if (pred(ops[i])) ops.splice(i, 1);
        emit();
    }

    // 큰 저장은 나눠서 (Firebase update 한 번에 너무 많으면 느려짐)
    async function writeAll(updates) {
        const db = getDb();
        if (!db) return 'local';
        const keys = Object.keys(updates);
        let result = 'ok';
        for (let i = 0; i < keys.length; i += 1500) {
            const part = {};
            keys.slice(i, i + 1500).forEach(k => { part[k] = updates[k]; });
            try {
                const r = await withTimeout(db.ref().update(part), 8000);
                if (r === 'timeout') result = 'timeout';
            } catch (e) {
                console.warn('[EditSession] 저장 실패:', e);
                return 'error';
            }
        }
        return result;
    }
    let committing = false;
    async function commit(layers) {
        if (committing) return 'busy';
        const sel = ops.filter(match(layers));
        if (!sel.length) return 'none';
        const by = askName('수정');
        if (!by) return 'cancel';
        committing = true;
        try {
            const now = new Date().toISOString();
            const updates = {};
            for (const o of sel) {
                const u = o.build ? await o.build(by, now) : o.updates;
                if (u) Object.assign(updates, u);
            }
            const result = await writeAll(updates);
            if (result === 'error') return 'error';
            sel.forEach(o => { const i = ops.indexOf(o); if (i >= 0) ops.splice(i, 1); });
            sel.forEach(o => { try { if (o.after) o.after(by, now); } catch (e) { console.warn('[EditSession] 저장 뒤 정리 실패:', e); } });
            emit();
            return result;
        } finally {
            committing = false;
        }
    }
    function discard(layers) {
        const sel = ops.filter(match(layers)).reverse();
        sel.forEach(o => { try { if (o.revert) o.revert(); } catch (e) { console.warn('[EditSession] 되돌리기 실패:', e); } });
        sel.forEach(o => { const i = ops.indexOf(o); if (i >= 0) ops.splice(i, 1); });
        emit();
        return sel.length;
    }
    function undoLast(layer) {
        for (let i = ops.length - 1; i >= 0; i--) {
            const o = ops[i];
            if (layer && o.layer !== layer) continue;
            ops.splice(i, 1);
            try { if (o.revert) o.revert(); } catch (e) { console.warn('[EditSession] 되돌리기 실패:', e); }
            emit();
            return o;
        }
        return null;
    }
    function resultMsg(result) {
        return result === 'ok' ? '클라우드에 저장되어 모든 직원에게 공유됩니다.'
            : result === 'timeout' ? '기기에 저장했습니다. 인터넷이 연결되면 자동으로 클라우드에 올라갑니다.'
            : '기기에만 저장했습니다 (클라우드 연결 없음).';
    }

    // 반영 여부 묻는 창: 'yes' | 'no' | 'cancel'
    function askCommit(title, msg) {
        return new Promise((resolve) => {
            const wrap = document.createElement('div');
            wrap.className = 'svm-backdrop es-ask';
            wrap.innerHTML = `<div class="svm-card" role="dialog" style="width:min(420px,94vw)">
                <div class="svm-head"><b>${title}</b></div>
                <div class="svm-body"><div class="es-ask-msg">${msg}</div></div>
                <div class="svm-foot">
                    <button type="button" class="svm-btn" data-r="cancel">취소</button>
                    <button type="button" class="svm-btn es-no" data-r="no">아니오 (버림)</button>
                    <button type="button" class="svm-btn primary" data-r="yes">예 (반영)</button>
                </div></div>`;
            document.body.appendChild(wrap);
            const done = (r) => { wrap.remove(); document.removeEventListener('keydown', onKey, true); resolve(r); };
            const onKey = (e) => {
                if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done('cancel'); }
                else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done('yes'); }
            };
            document.addEventListener('keydown', onKey, true);
            wrap.querySelectorAll('[data-r]').forEach(b => b.onclick = () => done(b.dataset.r));
            setTimeout(() => { const y = wrap.querySelector('[data-r="yes"]'); if (y) y.focus(); }, 0);
        });
    }
    const escHtml = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    // 편집을 끝낼 때: 모은 것이 있으면 물어보고 저장·버림 → 끝내도 되면 true
    async function finishLayers(layers, names) {
        const s = summary(layers);
        if (!s.total) return true;
        const r = await askCommit('편집 끝내기',
            `<b>${escHtml(names)}</b> 레이어의 수정 내용 <b class="es-n">${s.total}건</b> (${escHtml(s.text)})을 반영하겠습니까?<br><small>예 = 클라우드에 저장 · 아니오 = 모두 되돌림 · 취소 = 계속 편집</small>`);
        if (r === 'cancel') return false;
        if (r === 'no') { discard(layers); return true; }
        const res = await commit(layers);
        if (res === 'cancel') return false;
        if (res === 'error') { alert('저장하지 못했습니다. 잠시 후 다시 시도해 주세요. (편집 내용은 그대로 남아 있습니다)'); return false; }
        if (res !== 'none' && res !== 'busy') setTimeout(() => alert(`[반영 완료] ${names} 수정 ${s.total}건\n${resultMsg(res)}`), 30);
        return true;
    }
    async function saveNow(layers, names) {
        const s = summary(layers);
        if (!s.total) return 'none';
        const res = await commit(layers);
        if (res === 'error') alert('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.');
        else if (res !== 'cancel' && res !== 'none' && res !== 'busy') setTimeout(() => alert(`[편집 저장] ${names} 수정 ${s.total}건 (${s.text})\n${resultMsg(res)}`), 30);
        return res;
    }

    // 저장하지 않은 편집이 있으면 창을 닫을 때 경고
    window.addEventListener('beforeunload', (e) => {
        if (!ops.length) return;
        e.preventDefault();
        e.returnValue = '';
    });

    window.EditSession = {
        isOn, queue, list, count: (layer) => list(layer).length, summary, drop,
        commit, discard, undoLast, finishLayers, saveNow, askName, askCommit, resultMsg,
        _ops: ops
    };
})();
