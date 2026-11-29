/**
 * 김해관망관리 - 시설물 상세정보(레이어별) · 기본정보 수정(원본 비교) · 수정 이력
 *
 * - 상수관로(LM/LM2)·급수관로·밸브류·부과 수용가를 선택하면 레이어에 맞는 정보만 표시
 *   (관로: 용도코드 SAA, 관리번호, 소블록, 년도·관종·구경·연장·심도)
 * - '수정'으로 기본정보를 고치면 수정값과 원본값을 함께 보여주고, 수정자·메모·사진과 함께 이력으로 남김
 * - 수정 내용은 클라우드(Firebase)에 저장해 모든 직원·기기에서 같은 내용을 봄
 *   (실제 사이트: waterManager/facilityEdits, PC 테스트(localhost): waterManager/facilityEdits_dev)
 * - 인터넷이 끊겨도 기기에 먼저 저장하고, 연결되면 Firebase 가 자동으로 전송
 */
(function () {
    'use strict';

    const IS_DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const BASE = IS_DEV ? 'waterManager/facilityEdits_dev' : 'waterManager/facilityEdits';
    const LS_CURRENT = 'gis_edit_current_v1' + (IS_DEV ? '_dev' : '');
    const LS_LOCAL_HISTORY = 'gis_edit_local_history_v1' + (IS_DEV ? '_dev' : '');
    const MAX_PHOTOS = 5;

    const esc = (s) => String(s === undefined || s === null ? '' : s)
        .replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

    // ───────────────────────── 레이어 판별 ─────────────────────────
    const LAYERS = {
        'LM2-': { key: 'pipesLm2', name: '상수관로(LM2)', kind: 'pipe' },
        'LM-': { key: 'pipesLm', name: '상수관로(LM)', kind: 'pipe' },
        'SP-': { key: 'servicePipes', name: '급수관로', kind: 'pipe' },
        'VLV-': { key: 'valves', name: '밸브류', kind: 'valve' },
        'BIL-': { key: 'billingConsumers', name: '부과 수용가', kind: 'consumer' }
    };
    function layerOf(f) {
        if (!f || !f.id) return null;
        const id = String(f.id);
        for (const p of ['LM2-', 'LM-', 'SP-', 'VLV-', 'BIL-']) {
            if (id.startsWith(p)) return LAYERS[p];
        }
        return null;
    }

    // ───────────────────────── 레이어별 항목 ─────────────────────────
    const FIELDS = {
        pipe: [
            { key: 'year', label: '년도', type: 'text', placeholder: '예: 2008' },
            { key: 'mat', label: '관종', type: 'text', placeholder: '예: DCIP' },
            { key: 'dia', label: '구경', unit: 'mm', type: 'number' },
            { key: 'len', label: '연장', unit: 'm', type: 'number', step: '0.1' },
            { key: 'dep', label: '심도', unit: 'm', type: 'number', step: '0.1' }
        ],
        valve: [
            { key: 'year', label: '설치년도', type: 'text', placeholder: '예: 2008' },
            { key: 'dia', label: '구경', unit: 'mm', type: 'number' },
            { key: 'turn', label: '회전수', unit: '회', type: 'number' },
            { key: 'state', label: '개폐 상태', type: 'select', options: ['', '열림', '닫힘', '일부 열림'] }
        ],
        consumer: [
            { key: 'mno', label: '계량기번호', type: 'text' },
            { key: 'dia', label: '계량기 구경', unit: 'mm', type: 'number' },
            { key: 'cat', label: '업종', type: 'text' }
        ]
    };

    // ───────────────────────── 추가 속성 (data/gis_attrs.json, 최초 1회 로드) ─────────────────────────
    let attrs = null;
    let attrsPromise = null;
    function loadAttrs() {
        if (attrs) return Promise.resolve(attrs);
        if (!attrsPromise) {
            attrsPromise = fetch('data/gis_attrs.json')
                .then(r => (r.ok ? r.json() : {}))
                .then(j => (attrs = j || {}))
                .catch(() => (attrs = {}));
        }
        return attrsPromise;
    }
    function attrOf(f, layer) {
        if (!attrs || !layer) return {};
        const L = attrs[layer.key];
        if (!L || !L.r) return {};
        const n = parseInt(String(f.id).split('-').pop(), 10);
        const row = L.r[n - 1];
        if (!row) return {};
        const o = {};
        L.f.forEach((k, i) => { o[k] = row[i]; });
        return o;
    }

    // 관로 라벨 '년도/관종/Ø구경/L연장/D심도[/용도]' → 항목별 값
    function parsePipeLabel(lbl) {
        const s = String(lbl || '').split('/');
        const clean = (v, re) => String(v || '').replace(re, '').replace(/^-+$/, '').trim();
        return {
            year: clean(s[0], /^\s+/),
            mat: clean(s[1], /^\s+/),
            dia: clean(s[2], /^[ØøΦ¨ª\s]+/),
            len: clean(s[3], /^L/),
            dep: clean(s[4], /^D/)
        };
    }

    function originalValues(f, layer, at) {
        if (layer.kind === 'pipe') {
            const p = parsePipeLabel(f.pip_lbl || at.lbl || '');
            return {
                year: p.year,
                mat: p.mat,
                dia: p.dia || (f.dia ? String(f.dia) : ''),
                len: p.len || (f.len ? String(f.len) : ''),
                dep: p.dep
            };
        }
        if (layer.kind === 'valve') {
            return {
                year: String(at.ist || '').slice(0, 4),
                dia: f.dia ? String(f.dia) : '',
                turn: f.turn !== undefined && f.turn !== null ? String(f.turn) : '',
                state: ''
            };
        }
        return { mno: f.mno || '', dia: f.dia ? String(f.dia) : '', cat: f.cat || '' };
    }

    function displayValue(field, v) {
        if (v === undefined || v === null || v === '') return '-';
        if (field.key === 'year' && /^(1900|0000)$/.test(String(v))) return `${v} (미상)`;
        return field.unit ? `${v} ${field.unit}` : String(v);
    }

    // ───────────────────────── 저장소 (Firebase + 기기 보관) ─────────────────────────
    let current = {};
    try { current = JSON.parse(localStorage.getItem(LS_CURRENT) || '{}') || {}; } catch (e) { current = {}; }
    function saveLocalCurrent() {
        try { localStorage.setItem(LS_CURRENT, JSON.stringify(current)); } catch (e) {}
    }
    function getDb() {
        if (window.__facilityEditDb) return window.__facilityEditDb; // 테스트용 대체 저장소
        try {
            if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) return firebase.database();
        } catch (e) {}
        return null;
    }
    let listening = false;
    function listen() {
        if (listening) return;
        const db = getDb();
        if (!db) return;
        listening = true;
        db.ref(BASE + '/current').on('value', (snap) => {
            current = snap.val() || {};
            saveLocalCurrent();
            applyAllToMap();
            if (selected) {
                renderDetail(selected);
                updateHistoryBadge(selected);
            }
        }, () => { listening = false; });
    }
    // Firebase 초기화가 늦을 수 있어 몇 번 재시도
    let listenTries = 0;
    const listenTimer = setInterval(() => {
        listen();
        if (listening || ++listenTries > 30) clearInterval(listenTimer);
    }, 1000);

    function localHistory() {
        try { return JSON.parse(localStorage.getItem(LS_LOCAL_HISTORY) || '{}') || {}; } catch (e) { return {}; }
    }
    function saveLocalHistory(h) {
        try { localStorage.setItem(LS_LOCAL_HISTORY, JSON.stringify(h)); } catch (e) {}
    }

    function withTimeout(p, ms) {
        return Promise.race([p.then(() => 'ok'), new Promise(r => setTimeout(() => r('timeout'), ms))]);
    }

    async function blobToDataUrl(blob) {
        return new Promise((resolve) => {
            const fr = new FileReader();
            fr.onload = () => resolve(fr.result);
            fr.onerror = () => resolve(null);
            fr.readAsDataURL(blob);
        });
    }

    // ───────────────────────── 지도 라벨 반영 ─────────────────────────
    let idIndex = null;
    function itemById(id) {
        const gis = (window.mapManager && window.mapManager.gisData) || window.GIMHAE_GIS_DATA;
        if (!gis) return null;
        if (!idIndex) {
            idIndex = new Map();
            ['pipesLm', 'pipesLm2', 'servicePipes', 'valves'].forEach(k => {
                (gis[k] || []).forEach(it => idIndex.set(it.id, it));
            });
        }
        return idIndex.get(id) || null;
    }
    function effectiveValues(f, layer, at) {
        const orig = originalValues(f, layer, at);
        const ed = (current[f.id] && current[f.id].fields) || {};
        return { orig, eff: { ...orig, ...ed }, edited: ed };
    }
    function applyToMap(fid, redraw = true) {
        const it = itemById(fid);
        if (!it) return;
        const layer = layerOf(it);
        if (!layer || layer.kind !== 'pipe' || !it.pip_lbl) return;
        const ed = current[fid] && current[fid].fields;
        if (ed && Object.keys(ed).length) {
            const v = { ...originalValues(it, layer, {}), ...ed };
            it._editLbl = `${v.year}/${v.mat}/Ø${v.dia}/L${v.len}/D${v.dep}`;
        } else {
            delete it._editLbl;
        }
        if (redraw) redrawMap();
    }
    let redrawTimer = null;
    function redrawMap() {
        if (redrawTimer) return;
        redrawTimer = setTimeout(() => {
            redrawTimer = null;
            const mm = window.mapManager;
            if (mm && mm.gisCanvasLayer) mm.gisCanvasLayer.redraw();
        }, 50);
    }
    function applyAllToMap() {
        Object.keys(current).forEach(fid => applyToMap(fid, false));
        redrawMap();
    }

    // ───────────────────────── 화면 ─────────────────────────
    let selected = null;
    let editMode = false;

    function midPoint(f) {
        if (!isNaN(parseFloat(f.lat)) && !isNaN(parseFloat(f.lng))) return [parseFloat(f.lat), parseFloat(f.lng)];
        const cs = f.coordinates || f.c;
        if (cs && cs.length) {
            const m = cs[Math.floor(cs.length / 2)];
            if (cs.length >= 2 && cs.length % 2 === 0) {
                const a = cs[cs.length / 2 - 1], b = cs[cs.length / 2];
                return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            }
            return [m[0], m[1]];
        }
        return null;
    }

    function subBlockOf(f, layer) {
        const mm = window.mapManager;
        const p = midPoint(f);
        if (mm && p && typeof mm.findContainingBlock === 'function') {
            const b = mm.findContainingBlock(p[0], p[1]);
            if (b) return b;
        }
        return (layer.kind === 'consumer' && f.blk) ? f.blk : '-';
    }

    function headerInfo(f, layer, at) {
        if (layer.kind === 'pipe') {
            const code = at.saa || '';
            const names = (attrs && attrs.saaNames) || {};
            return { code: code || '-', codeName: names[code] || '' };
        }
        if (layer.kind === 'valve') return { code: f.cde || '-', codeName: f.cat || '' };
        return { code: f.cat || '부과 수용가', codeName: f.cls && f.cls !== '정상' ? f.cls : '' };
    }

    function formatTime(iso) {
        if (!iso) return '-';
        const d = new Date(iso);
        if (isNaN(d)) return String(iso);
        const p = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
    }

    function renderDetail(f) {
        const container = document.getElementById('facilityDetailContent');
        const layer = layerOf(f);
        if (!container || !layer) return;
        const at = attrOf(f, layer);
        const { orig, eff, edited } = effectiveValues(f, layer, at);
        const head = headerInfo(f, layer, at);
        const cur = current[f.id];
        const p = midPoint(f);
        const fields = FIELDS[layer.kind];
        const title = layer.kind === 'consumer' ? (f.name || '수용가') : '';

        const idText = at.ftr ? `${at.ftr}` : '';
        const fieldHtml = fields.map(fd => {
            const isEdited = Object.prototype.hasOwnProperty.call(edited, fd.key) && String(edited[fd.key]) !== String(orig[fd.key]);
            let valHtml;
            if (editMode) {
                if (fd.type === 'select') {
                    valHtml = `<select class="fe-input" data-key="${fd.key}">${fd.options.map(o => `<option value="${esc(o)}" ${String(eff[fd.key]) === o ? 'selected' : ''}>${o ? esc(o) : '선택 안 함'}</option>`).join('')}</select>`;
                } else {
                    valHtml = `<input class="fe-input" data-key="${fd.key}" type="${fd.type === 'number' ? 'number' : 'text'}" ${fd.step ? `step="${fd.step}"` : ''} inputmode="${fd.type === 'number' ? 'decimal' : 'text'}" value="${esc(eff[fd.key])}" placeholder="${esc(fd.placeholder || '')}">`;
                }
            } else {
                valHtml = `<span class="fe-val">${esc(displayValue(fd, eff[fd.key]))}</span>`;
            }
            return `
                <div class="fe-item ${isEdited ? 'edited' : ''}">
                    <span class="fe-label">${esc(fd.label)}${fd.unit && editMode ? ` (${fd.unit})` : ''}${isEdited ? ' <span class="fe-edited-badge">수정</span>' : ''}</span>
                    ${valHtml}
                    ${isEdited ? `<span class="fe-orig">원본 ${esc(displayValue(fd, orig[fd.key]))}</span>` : ''}
                </div>`;
        }).join('');

        container.innerHTML = `
            <div class="fe-head">
                <div class="fe-head-row">
                    <span class="fe-layer-tag">${esc(layer.name)}</span>
                    <span class="fe-code">${esc(head.code)}</span>
                    ${head.codeName ? `<span class="fe-code-name">${esc(head.codeName)}</span>` : ''}
                </div>
                <div class="fe-actions">
                    ${p ? `<button type="button" class="fe-btn fe-btn-rv" id="feBtnRoadview" title="이 위치 로드뷰"><i class="fa-solid fa-street-view"></i></button>` : ''}
                    <button type="button" class="fe-btn ${editMode ? 'fe-btn-cancel' : 'fe-btn-edit'}" id="feBtnEdit">
                        <i class="fa-solid ${editMode ? 'fa-xmark' : 'fa-pen-to-square'}"></i> ${editMode ? '수정 취소' : '수정'}
                    </button>
                </div>
            </div>
            ${title ? `<div class="fe-title">${esc(title)}</div>` : ''}
            <div class="fe-grid">
                <div class="fe-item">
                    <span class="fe-label">관리번호</span>
                    <span class="fe-val">${esc(idText || f.id)}${idText ? ` <small class="fe-sub">${esc(f.id)}</small>` : ''}</span>
                </div>
                <div class="fe-item">
                    <span class="fe-label">소블록</span>
                    <span class="fe-val">${esc(subBlockOf(f, layer))}</span>
                </div>
                ${layer.kind === 'consumer' ? `
                <div class="fe-item">
                    <span class="fe-label">수용가번호</span>
                    <span class="fe-val">${esc(f.cno || '-')}</span>
                </div>
                <div class="fe-item">
                    <span class="fe-label">일평균 사용량</span>
                    <span class="fe-val">${f.day !== undefined ? esc(Number(f.day).toLocaleString()) + ' m³/일' : '-'}</span>
                </div>` : ''}
                ${fieldHtml}
                ${layer.kind === 'consumer' && (f.addr || f.oaddr) ? `
                <div class="fe-item fe-span2">
                    <span class="fe-label">주소</span>
                    <span class="fe-val fe-val-sm">${esc(f.addr || f.oaddr)}</span>
                </div>` : ''}
            </div>
            ${cur && cur.at ? `
            <div class="fe-last">
                <i class="fa-solid fa-clock-rotate-left"></i>
                최근 수정 ${esc(formatTime(cur.at))} · ${esc(cur.by || '-')}
                <button type="button" class="fe-link" id="feBtnShowHistory">수정 이력 ${cur.count ? `(${cur.count})` : ''} 보기</button>
            </div>` : ''}
            ${editMode ? `<div class="fe-hint"><i class="fa-solid fa-circle-info"></i> 값을 고친 뒤 아래 <b>수정 내용 저장</b>을 누르세요. 원본 값은 그대로 보관됩니다.</div>` : ''}
        `;

        const btnEdit = document.getElementById('feBtnEdit');
        if (btnEdit) btnEdit.onclick = () => { editMode = !editMode; renderDetail(f); };
        const btnRv = document.getElementById('feBtnRoadview');
        if (btnRv && p) btnRv.onclick = () => window.mapManager && window.mapManager.openRoadview(p[0], p[1], layer.name);
        const btnHist = document.getElementById('feBtnShowHistory');
        if (btnHist) btnHist.onclick = () => { if (typeof window.switchTab === 'function') window.switchTab('historyTab'); else renderHistory(f); };
    }

    // 하단 입력칸: 수정자 · 수정 사유(메모) · 사진 만
    function setupBottom(f) {
        const sec = document.getElementById('surveySectionForm');
        if (!sec) return;
        sec.style.display = 'block';
        const title = document.getElementById('surveySectionTitle');
        if (title) title.textContent = '수정 기록 (수정자 · 메모 · 사진)';
        const dyn = document.getElementById('dynamicSurveyFields');
        if (dyn) dyn.innerHTML = '';
        const surveyor = document.getElementById('inputSurveyor');
        if (surveyor) {
            const lbl = surveyor.closest('.form-group') && surveyor.closest('.form-group').querySelector('.form-label');
            if (lbl) lbl.textContent = '수정자';
            surveyor.value = localStorage.getItem('last_surveyor_name') || surveyor.value || '';
            surveyor.placeholder = '수정자 이름';
        }
        const memo = document.getElementById('inputSurveyMemo');
        if (memo) {
            const lbl = memo.closest('.form-group') && memo.closest('.form-group').querySelector('.form-label');
            if (lbl) lbl.textContent = '수정 사유 / 메모';
            memo.placeholder = '예: 현장 확인 결과 구경 150 확인';
        }
        const btn = document.getElementById('btnSaveSurvey');
        if (btn) btn.innerHTML = '<i class="fa-solid fa-check"></i> 수정 내용 저장';
    }

    // 일반(기존) 화면으로 돌아갈 때 하단 입력칸 문구 원래대로
    function restoreBottomLabels() {
        const surveyor = document.getElementById('inputSurveyor');
        if (surveyor) {
            const lbl = surveyor.closest('.form-group') && surveyor.closest('.form-group').querySelector('.form-label');
            if (lbl) lbl.textContent = '조사자 성명';
        }
        const memo = document.getElementById('inputSurveyMemo');
        if (memo) {
            const lbl = memo.closest('.form-group') && memo.closest('.form-group').querySelector('.form-label');
            if (lbl) lbl.textContent = '현장 특이사항 / 메모';
        }
        const btn = document.getElementById('btnSaveSurvey');
        if (btn) btn.innerHTML = '<i class="fa-solid fa-check"></i> 현장조사 완료 (기기 즉시 저장)';
    }

    function updateHistoryBadge(f) {
        const badge = document.getElementById('historyCountBadge');
        if (!badge) return;
        const cur = f && current[f.id];
        const local = f ? (localHistory()[f.id] || []) : [];
        badge.textContent = cur && cur.count ? cur.count : local.length;
    }

    async function show(f) {
        selected = f;
        editMode = false;
        listen();
        await loadAttrs();
        if (selected !== f) return;
        renderDetail(f);
        setupBottom(f);
        updateHistoryBadge(f);
        const histPane = document.getElementById('historyTab');
        if (histPane && histPane.style.display !== 'none') renderHistory(f);
    }

    // 저장: 위쪽에서 고친 값 + 하단 수정자·메모·사진
    async function saveFromForm() {
        const f = selected;
        if (!f) return;
        const layer = layerOf(f);
        const at = attrOf(f, layer);
        const { orig, eff } = effectiveValues(f, layer, at);
        const changes = {};
        if (editMode) {
            document.querySelectorAll('#facilityDetailContent .fe-input').forEach(inp => {
                const k = inp.dataset.key;
                const v = String(inp.value || '').trim();
                if (v !== String(eff[k] || '')) changes[k] = { from: String(eff[k] || ''), to: v, orig: String(orig[k] || '') };
            });
        }
        const by = (document.getElementById('inputSurveyor')?.value || '').trim();
        const memo = (document.getElementById('inputSurveyMemo')?.value || '').trim();
        const photos = (window.__getCurrentPhotos && window.__getCurrentPhotos()) || [];

        if (!Object.keys(changes).length && !memo && !photos.length) {
            alert(editMode ? '바뀐 값이 없습니다. 값을 고치거나 메모·사진을 추가해 주세요.' : '먼저 [수정]을 눌러 값을 고치거나, 메모·사진을 입력해 주세요.');
            return;
        }
        if (!by) {
            alert('수정자 이름을 입력해 주세요.');
            document.getElementById('inputSurveyor')?.focus();
            return;
        }
        localStorage.setItem('last_surveyor_name', by);

        const fid = f.id;
        const now = new Date().toISOString();
        const prev = current[fid] || {};
        const fields = { ...(prev.fields || {}) };
        Object.keys(changes).forEach(k => {
            // 원본과 같아지면 수정값에서 제거
            if (changes[k].to === String(orig[k] || '')) delete fields[k];
            else fields[k] = changes[k].to;
        });
        const head = headerInfo(f, layer, at);
        const fieldLabel = (k) => (FIELDS[layer.kind].find(x => x.key === k) || {}).label || k;
        const summary = Object.keys(changes).map(k => `${fieldLabel(k)} ${changes[k].from || '-'}→${changes[k].to || '-'}`).join(', ') || (memo ? '메모' : '사진');
        const count = (prev.count || 0) + 1;
        const curRec = { fields, at: now, by, count, layer: layer.name };
        const histRec = { at: now, by, memo, changes, photos: photos.length, layer: layer.name, code: head.code };

        const btn = document.getElementById('btnSaveSurvey');
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 저장 중…'; }

        let result = 'local';
        const db = getDb();
        try {
            if (db) {
                const key = db.ref(BASE + '/history/' + fid).push().key;
                const updates = {};
                updates[BASE + '/current/' + fid] = curRec;
                updates[BASE + '/history/' + fid + '/' + key] = histRec;
                updates[BASE + '/recent/' + key] = { fid, at: now, by, layer: layer.name, code: head.code, summary };
                if (photos.length) {
                    const urls = [];
                    for (const ph of photos.slice(0, MAX_PHOTOS)) {
                        const u = ph.blob ? await blobToDataUrl(ph.blob) : ph.thumb;
                        if (u) urls.push(u);
                    }
                    updates[BASE + '/photos/' + key] = urls;
                }
                // 서버 응답을 6초까지 기다리고, 그 이상이면 연결 시 자동 전송(Firebase 오프라인 대기열)
                result = await withTimeout(db.ref().update(updates), 6000);
            } else {
                const h = localHistory();
                (h[fid] = h[fid] || []).push(histRec);
                saveLocalHistory(h);
            }
        } catch (e) {
            console.warn('[FacilityEditor] 저장 실패:', e);
            result = 'error';
        }

        if (result === 'error') {
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-check"></i> 수정 내용 저장'; }
            alert('클라우드 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.');
            return;
        }

        current[fid] = curRec;
        saveLocalCurrent();
        applyToMap(fid);
        editMode = false;

        // 입력칸·사진 비우기
        const memoEl = document.getElementById('inputSurveyMemo');
        if (memoEl) memoEl.value = '';
        if (window.__clearCurrentPhotos) window.__clearCurrentPhotos();
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-check"></i> 수정 내용 저장'; }

        renderDetail(f);
        updateHistoryBadge(f);
        const msg = result === 'ok' ? '클라우드에 저장되어 모든 직원에게 공유됩니다.'
            : result === 'timeout' ? '기기에 저장했습니다. 인터넷이 연결되면 자동으로 클라우드에 올라갑니다.'
            : '기기에만 저장했습니다 (클라우드 연결 없음).';
        alert(`[수정 저장 완료] ${layer.name} ${at.ftr || fid}\n${summary}\n${msg}`);
    }

    // ───────────────────────── 수정 이력 탭 ─────────────────────────
    async function renderHistory(f) {
        const listEl = document.getElementById('historyListContainer');
        if (!listEl) return;
        const headEl = listEl.previousElementSibling;
        if (headEl) headEl.textContent = '기본정보 수정 이력입니다. 수정값과 원본값, 수정자·메모·사진이 함께 남습니다.';
        listEl.innerHTML = '<div class="fe-empty">불러오는 중…</div>';

        const db = getDb();
        let mine = [];
        let recent = [];
        const layer = f ? layerOf(f) : null;
        try {
            if (db && f && layer) {
                const snap = await db.ref(BASE + '/history/' + f.id).once('value');
                const v = snap.val() || {};
                mine = Object.keys(v).map(k => ({ key: k, ...v[k] }));
            } else if (f) {
                mine = (localHistory()[f.id] || []).map((x, i) => ({ key: 'L' + i, ...x }));
            }
            if (db) {
                const snap = await db.ref(BASE + '/recent').limitToLast(30).once('value');
                const v = snap.val() || {};
                recent = Object.keys(v).map(k => ({ key: k, ...v[k] }));
            }
        } catch (e) {
            console.warn('[FacilityEditor] 이력 불러오기 실패:', e);
        }
        mine.sort((a, b) => String(b.at).localeCompare(String(a.at)));
        recent.sort((a, b) => String(b.at).localeCompare(String(a.at)));

        const fieldLabel = (lay, k) => {
            const kind = lay && lay.kind;
            const fd = kind && FIELDS[kind].find(x => x.key === k);
            return fd ? fd.label : k;
        };
        const at = f && layer ? attrOf(f, layer) : {};

        let html = '';
        if (f && layer) {
            html += `<div class="fe-hist-title">${esc(layer.name)} ${esc(at.ftr || f.id)} 수정 이력 (${mine.length}건)</div>`;
            if (!mine.length) {
                html += '<div class="fe-empty">이 시설물의 수정 이력이 없습니다.</div>';
            } else {
                html += mine.map(h => `
                    <div class="fe-hist-card">
                        <div class="fe-hist-top"><b>${esc(formatTime(h.at))}</b><span>${esc(h.by || '-')}</span></div>
                        ${h.changes && Object.keys(h.changes).length ? `<div class="fe-hist-changes">${Object.keys(h.changes).map(k => {
                            const c = h.changes[k];
                            return `<div><span class="fe-hist-k">${esc(fieldLabel(layer, k))}</span> ${esc(c.from || '-')} → <b>${esc(c.to || '-')}</b>${c.orig !== undefined && c.orig !== c.from ? ` <span class="fe-sub">(원본 ${esc(c.orig || '-')})</span>` : ''}</div>`;
                        }).join('')}</div>` : ''}
                        ${h.memo ? `<div class="fe-hist-memo"><i class="fa-regular fa-note-sticky"></i> ${esc(h.memo)}</div>` : ''}
                        ${h.photos ? `<button type="button" class="fe-link fe-photo-btn" data-key="${esc(h.key)}"><i class="fa-solid fa-image"></i> 사진 ${h.photos}장 보기</button><div class="fe-photo-box" id="fePhotos_${esc(h.key)}"></div>` : ''}
                    </div>`).join('');
            }
        }
        if (recent.length) {
            html += `<div class="fe-hist-title" style="margin-top:14px;">최근 전체 수정 (${recent.length}건)</div>`;
            html += recent.map(r => `
                <div class="fe-hist-card fe-hist-recent" data-fid="${esc(r.fid)}">
                    <div class="fe-hist-top"><b>${esc(r.layer || '')} ${esc(r.fid)}</b><span>${esc(formatTime(r.at))} · ${esc(r.by || '-')}</span></div>
                    <div class="fe-sub">${esc(r.summary || '')}</div>
                </div>`).join('');
        }
        if (!html) html = '<div class="fe-empty">수정 이력이 없습니다. 지도에서 관로·밸브·수용가를 선택하세요.</div>';
        listEl.innerHTML = html;

        listEl.querySelectorAll('.fe-photo-btn').forEach(b => {
            b.onclick = async () => {
                const box = document.getElementById('fePhotos_' + b.dataset.key);
                if (!box || box.dataset.loaded) return;
                box.dataset.loaded = '1';
                box.innerHTML = '<span class="fe-sub">불러오는 중…</span>';
                try {
                    const snap = await getDb().ref(BASE + '/photos/' + b.dataset.key).once('value');
                    const urls = snap.val() || [];
                    box.innerHTML = urls.map(u => `<img src="${esc(u)}" class="fe-photo" alt="현장 사진">`).join('') || '<span class="fe-sub">사진 없음</span>';
                    box.querySelectorAll('img').forEach(img => { img.onclick = () => { const w = window.open(); if (w) w.document.write(`<img src="${img.src}" style="max-width:100%">`); }; });
                } catch (e) {
                    box.innerHTML = '<span class="fe-sub">사진을 불러오지 못했습니다.</span>';
                }
            };
        });
        listEl.querySelectorAll('.fe-hist-recent').forEach(card => {
            card.onclick = () => focusFacility(card.dataset.fid);
        });
    }

    function focusFacility(fid) {
        const it = itemById(fid);
        const mm = window.mapManager;
        if (!it || !mm || !mm.map) return;
        const p = midPoint(it);
        if (p) mm.map.setView(p, Math.max(mm.map.getZoom(), 18), { animate: true });
        const layer = layerOf(it);
        const facilityType = layer && layer.kind === 'valve' ? 'VALVE' : 'PIPE';
        if (facilityType === 'VALVE' && typeof mm.highlightGisValve === 'function') mm.highlightGisValve(it);
        else if (typeof mm.highlightGisPipe === 'function') mm.highlightGisPipe(it);
        if (typeof window.onFacilitySelected === 'function') {
            window.onFacilitySelected({ ...it, facilityType });
        }
    }

    window.FacilityEditor = {
        handles: (f) => !!layerOf(f),
        show,
        saveFromForm,
        renderHistory,
        restoreBottomLabels,
        loadAttrs,
        _state: () => ({ current, selected, editMode, base: BASE })
    };
})();
