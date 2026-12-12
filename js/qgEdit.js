/**
 * 김해관망관리 - QGIS 방식 편집 도구 막대 (js/qgEdit.js, 2026-12-04)
 *
 * [+] 버튼을 누르면 옆으로 도구 막대가 펼쳐지고, 다시 누를 때까지 그대로 있음.
 *   ✏ 편집 전환   : 레이어 창에서 이름을 눌러 고른 레이어(현재 레이어)를 편집 상태로 켜고 끔 → 레이어 줄에 연필 표시
 *   점 객체 추가   : 점 레이어(밸브류·부과 수용가·누수지점·정수·배수지·가압장·유량계 …)에 새로 찍기 → js/fieldAdd.js
 *   선 객체 추가   : 선 레이어(상수관로 LM·LM2·급수관로 …)에 새로 그리기                          → js/fieldAdd.js
 *   (레이어 목록과 모양은 map.js gisEditLayers() 한 곳, 새 레이어도 점이면 점·선이면 선으로 편집됨 2026-12-12)
 *   폴리곤 추가    : 블록경계에 새 블록 그리기                                   → js/layerEdit.js (draw)
 *   꼭지점 도구    : 편집 중인 레이어 것만 골라 점 이동·삭제, 선·블록 꼭지점 수정 → js/layerEdit.js (pick)
 *   스냅           : 꼭지점·선에 붙이기 (fieldAdd·layerEdit 같이 켜고 끔)
 * 도구는 '현재 레이어'가 편집 중일 때만 켜지고, 레이어 종류에 맞지 않는 도구는 흐리게(사용 안 함) 표시됨 (QGIS 와 같음).
 * 관망관리 화면(2026-12-07): 관리 레이어(경계밸브현황·누수관리·불용관관리·관망도보완) 이름을 누르면 그것이 현재 레이어('nm:종류')가 되고,
 *   점·선 객체 추가 → js/netManage.js startPlacing('pt'|'ln') → 관망도현황(관로 제원) 자동 기입 입력창. 관망 레이어 이름을 누르면 다시 GIS 레이어.
 */
(function () {
    'use strict';

    const $ = (id) => document.getElementById(id);
    const mm = () => window.mapManager;

    // 레이어별 편집 가능 기능 (2026-12-12): map.js gisEditLayers() 목록에서 모양을 읽음
    //  점 레이어 → 점 추가·이동·삭제, 선 레이어 → 선 추가·꼭지점 수정·삭제, 블록경계 → 폴리곤
    //  add = fieldAdd 종류(밸브·수용가·누수·LM·급수관은 전용 입력창), 나머지는 'g:레이어키'(명칭·비고, LM2 는 관로 항목)
    //  정수·배수지·가압장·유량계와 앞으로 들어올 레이어도 같은 방식 (예전에는 '편집할 수 없습니다')
    function capFor(key) {
        const e = window.gisEditLayerOf ? window.gisEditLayerOf(key) : null;
        if (!e) return null;
        if (e.geom === 'polygon') return e.layer === 'blocks' ? { geom: 'polygon', add: 'block' } : null;
        return { geom: e.geom, add: e.add || ('g:' + key) };
    }

    // QGIS 아이콘을 본뜬 작은 그림
    const STAR = '<path d="M18.5 1.5l1.1 2.4 2.6.3-1.9 1.8.5 2.6-2.3-1.3-2.3 1.3.5-2.6-1.9-1.8 2.6-.3z" fill="#FFD43B" stroke="#B7791F" stroke-width=".8"/>';
    const ICONS = {
        pencil: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M4 20l1.3-4.8L16.4 4.1a1.7 1.7 0 0 1 2.4 0l1.1 1.1a1.7 1.7 0 0 1 0 2.4L8.8 18.7z" fill="#F5C518" stroke="#6B4E00" stroke-width="1.2" stroke-linejoin="round"/><path d="M4 20l1.3-4.8 3.5 3.5z" fill="#F6DFB0" stroke="#6B4E00" stroke-width="1" stroke-linejoin="round"/><path d="M4 20l.6-2.2 1.6 1.6z" fill="#333"/><path d="M14.8 5.7l3.5 3.5" stroke="#6B4E00" stroke-width="1.2"/></svg>',
        point: '<svg viewBox="0 0 24 24" width="20" height="20"><circle cx="7" cy="15" r="3" fill="#E5484D" stroke="#7A1E20" stroke-width="1"/><circle cx="14.5" cy="19" r="2.3" fill="#E5484D" stroke="#7A1E20" stroke-width="1"/><circle cx="12" cy="10.5" r="2.3" fill="#E5484D" stroke="#7A1E20" stroke-width="1"/>' + STAR + '</svg>',
        line: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M3 20L8.5 11.5 13.5 16.5 19 10" fill="none" stroke="#2563EB" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/><g fill="#fff" stroke="#1E3A8A" stroke-width="1"><rect x="1.8" y="18.8" width="2.6" height="2.6"/><rect x="7.2" y="10.2" width="2.6" height="2.6"/><rect x="12.2" y="15.2" width="2.6" height="2.6"/></g>' + STAR + '</svg>',
        polygon: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M3.5 18.5L5.5 8.5 13 6.5 18.5 14 11.5 21z" fill="#A7F3D0" stroke="#047857" stroke-width="1.6" stroke-linejoin="round"/>' + STAR + '</svg>',
        vertex: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M2.5 19L8 9.5 14.5 15 21 5" fill="none" stroke="#475569" stroke-width="2" stroke-linejoin="round"/><g fill="#fff" stroke="#334155" stroke-width="1"><rect x="1.2" y="17.7" width="2.6" height="2.6"/><rect x="19.7" y="3.7" width="2.6" height="2.6"/><rect x="13.2" y="13.7" width="2.6" height="2.6"/></g><rect x="6.2" y="7.7" width="3.6" height="3.6" fill="#EF4444" stroke="#7F1D1D" stroke-width="1"/><path d="M8 2.5v3M8 2.5l-1.3 1.3M8 2.5l1.3 1.3M2.6 9.5h2.4M2.6 9.5l1.2-1.2M2.6 9.5l1.2 1.2" stroke="#7F1D1D" stroke-width="1" fill="none" stroke-linecap="round"/></svg>',
        magnet: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M5 3.5h4.5v8.5a2.5 2.5 0 0 0 5 0V3.5H19V12a7 7 0 0 1-14 0z" fill="#DC2626" stroke="#7F1D1D" stroke-width="1" stroke-linejoin="round"/><rect x="5" y="3.5" width="4.5" height="3.6" fill="#CBD5E1" stroke="#475569" stroke-width="1"/><rect x="14.5" y="3.5" width="4.5" height="3.6" fill="#CBD5E1" stroke="#475569" stroke-width="1"/></svg>',
        pencilSmall: '<svg viewBox="0 0 24 24" width="13" height="13"><path d="M4 20l1.3-4.8L16.4 4.1a1.7 1.7 0 0 1 2.4 0l1.1 1.1a1.7 1.7 0 0 1 0 2.4L8.8 18.7z" fill="#F5C518" stroke="#6B4E00" stroke-width="1.6" stroke-linejoin="round"/><path d="M4 20l1.3-4.8 3.5 3.5z" fill="#F6DFB0" stroke="#6B4E00" stroke-width="1.2"/></svg>'
    };

    let open = false;
    const editing = new Set();     // 편집 상태인 레이어 키 (QGIS 처럼 여러 개 가능)
    let msgTimer = null;
    let toolLayer = null;          // 지금 도구를 시작한 레이어

    const nm = () => window.NetManage;
    let nmFocus = true;            // 관망관리 화면에서 마지막으로 고른 것이 관리 레이어인지 (false = 관망 레이어)
    const nmKey = () => {
        const N = nm();
        if (!N || !N.isActive || !N.isActive() || !nmFocus) return null;
        const k = N.activeLayer && N.activeLayer();
        return k ? 'nm:' + k : null;
    };
    const active = () => nmKey() || (mm() && mm().activeLayerKey) || null;
    // 관리 레이어는 점·선 모두 추가 가능 (노후관선정 'nm:aging' 은 편집 불가)
    const capOf = (key) => {
        if (!key) return null;
        if (key.startsWith('nm:')) { const N = nm(); return N && N.KINDS && N.KINDS[key.slice(3)] ? { geom: 'both', add: 'nm', nm: key.slice(3) } : null; }
        return capFor(key);
    };
    const layerName = (key) => {
        if (key && key.startsWith('nm:')) {
            const N = nm(), k = key.slice(3);
            return N && N.KINDS && N.KINDS[k] ? N.KINDS[k].name : k === 'aging' ? '노후관선정' : k;
        }
        const c = document.querySelector(`.glc-checkbox[data-layer="${key}"]`);
        const n = c && c.closest('.glc-layer-group') && c.closest('.glc-layer-group').querySelector('.glc-name');
        return n ? n.textContent.trim() : key;
    };
    const fa = () => window.FieldAdd;
    const le = () => window.LayerEdit;

    // 지금 돌아가는 도구: 'point' | 'line' | 'polygon' | 'vertex' | null
    function tool() {
        const F = fa(), E = le(), N = nm();
        if (N && N.isPlacing && N.isPlacing()) return N.placingMode() === 'pt' ? 'point' : 'line';
        if (F && F.isDrawing && F.isDrawing()) {
            const st = F._state();
            return st && st.type && st.type.geom === 'point' ? 'point' : 'line';
        }
        if (E && E.isBusy && E.isBusy()) {
            const ed = E._state().ed;
            return ed && ed.mode === 'draw' ? 'polygon' : 'vertex';
        }
        return null;
    }

    function build() {
        if ($('qgEditBar')) return;
        const bar = document.createElement('div');
        bar.id = 'qgEditBar';
        bar.className = 'qg-edit-bar';
        bar.style.display = 'none';
        bar.innerHTML = `
            <button type="button" class="qg-btn" data-qg="edit" title="편집 전환 (현재 레이어)">${ICONS.pencil}</button>
            <span class="qg-sep"></span>
            <button type="button" class="qg-btn" data-qg="point" title="점 객체 추가">${ICONS.point}</button>
            <button type="button" class="qg-btn" data-qg="line" title="선 객체 추가">${ICONS.line}</button>
            <button type="button" class="qg-btn" data-qg="polygon" title="폴리곤(블록) 객체 추가">${ICONS.polygon}</button>
            <span class="qg-sep"></span>
            <button type="button" class="qg-btn" data-qg="vertex" title="꼭지점 도구: 점 이동·삭제, 선·블록 꼭지점 수정">${ICONS.vertex}</button>
            <span class="qg-sep"></span>
            <button type="button" class="qg-btn" data-qg="snap" title="스냅 (꼭지점·선에 붙이기)">${ICONS.magnet}</button>
            <span class="qg-layer" id="qgEditLayer"></span>
            <div class="qg-msg" id="qgEditMsg" style="display:none;"></div>`;
        const fab = $('btnFieldAdd');
        (fab && fab.parentElement ? fab.parentElement : document.body).appendChild(bar);
        if (window.L) { L.DomEvent.disableClickPropagation(bar); L.DomEvent.disableScrollPropagation(bar); }
        bar.querySelectorAll('.qg-btn').forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); onBtn(b.dataset.qg); }));
    }

    function place() {
        const bar = $('qgEditBar'), fab = $('btnFieldAdd');
        if (!bar || !fab || !open) return;
        const host = bar.parentElement;
        const left = fab.offsetLeft + fab.offsetWidth + 8;
        const maxW = Math.max(160, host.clientWidth - left - 8);
        bar.style.left = left + 'px';
        bar.style.top = (fab.offsetTop + fab.offsetHeight / 2) + 'px';
        bar.style.maxWidth = maxW + 'px';
        // 그리기·수정 안내 막대(.field-add-bar)를 이 막대 아래로 내림
        host.style.setProperty('--qg-bottom', Math.round(bar.offsetTop + bar.offsetHeight / 2) + 'px');
    }

    function say(t, ms) {
        const m = $('qgEditMsg');
        if (!m) return;
        m.textContent = t;
        m.style.display = 'block';
        clearTimeout(msgTimer);
        msgTimer = setTimeout(() => { m.style.display = 'none'; }, ms || 3200);
    }

    // 돌아가는 도구 끝내기 (그린 내용이 있으면 물어봄) → 끝냈으면 true
    function stopTools(ask) {
        const F = fa(), E = le(), N = nm();
        if (N && N.isPlacing && N.isPlacing()) {
            if (ask && N.placingPts() && !confirm('그리던 내용을 취소할까요?')) return false;
            N.stopPlacing();
        }
        if (F && F.isDrawing && F.isDrawing()) {
            const st = F._state();
            if (ask && st && st.pts && st.pts.length && !confirm('그리던 내용을 취소할까요?')) return false;
            F.stop();
        }
        if (E && E.isBusy && E.isBusy()) {
            const ed = E._state().ed;
            if (ask && ed && (ed.dirty || (ed.mode === 'draw' && ed.geom && ed.geom.length)) && !confirm('수정 중인 내용을 버리고 끝낼까요?')) return false;
            E.stop();
        }
        return true;
    }

    function setOpen(v) {
        if (!v && !stopTools(true)) return;
        open = !!v;
        build();
        const bar = $('qgEditBar');
        if (bar) bar.style.display = open ? 'flex' : 'none';
        const fab = $('btnFieldAdd');
        if (fab) fab.classList.toggle('active', open);
        if (!open) editing.clear();
        document.body.classList.toggle('qg-open', open);
        place();
        sync();
    }

    function ensureVisible(key) {
        if (key.startsWith('nm:')) return;   // 관리 레이어는 추가할 때 켜짐 (netManage startPlacing)
        const m = mm();
        if (!m || !m.layerVisibility || m.layerVisibility[key]) return;
        if (typeof m.toggleGisLayer === 'function') m.toggleGisLayer(key, true, true);
        const chk = document.querySelector(`.glc-checkbox[data-layer="${key}"]`);
        if (chk) chk.checked = true;
    }

    function onBtn(kind) {
        const key = active();
        if (kind === 'snap') {
            const F = fa();
            const on = F && F.getSnap ? !F.getSnap() : true;
            if (F && F.setSnap) F.setSnap(on); else if (le() && le().setSnap) le().setSnap(on);
            sync();
            return;
        }
        if (kind === 'edit') {
            if (!key) { say('레이어 창에서 편집할 레이어 이름을 먼저 누르세요'); return; }
            if (!capOf(key)) { say(`'${layerName(key)}' 레이어는 편집할 수 없습니다`); return; }
            if (editing.has(key)) {
                if (!stopTools(true)) return;
                editing.delete(key);
            } else {
                editing.add(key);
                ensureVisible(key);
                say(`'${layerName(key)}' 편집 중 · 위 도구를 고르세요`);
            }
            sync();
            return;
        }
        if (!key || !editing.has(key)) { say(key ? `먼저 ✏ 로 '${layerName(key)}' 편집을 켜세요` : '레이어 창에서 레이어를 고른 뒤 ✏ 로 편집을 켜세요'); return; }
        const cap = capOf(key);
        const now = tool();
        if (now === kind) {
            // 선을 그리는 중(꼭지점 2개 이상)에 선 도구를 다시 누르면 완료, 아니면 끔
            const F = fa(), st = F && F.isDrawing && F.isDrawing() ? F._state() : null;
            if (kind === 'line' && st && st.pts && st.pts.length >= 2) { F.finish(); sync(); return; }
            stopTools(true); sync(); return;
        }
        if (!stopTools(true)) return;
        toolLayer = key;
        if (cap.nm) {
            // 관리 레이어: 점·선만 (폴리곤·꼭지점 도구 없음)
            if (kind === 'point' || kind === 'line') nm().startPlacing(kind === 'point' ? 'pt' : 'ln', cap.nm);
            else { toolLayer = null; say('관리 기록의 위치는 상세창에서 고칩니다'); }
            sync();
            return;
        }
        if (kind === 'point' || kind === 'line') {
            if (cap.geom !== kind || !cap.add) return;
            fa() && fa().start(cap.add);
            const touch = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);
            say(kind === 'point' ? '지도에서 위치를 누르면 바로 입력창이 열립니다 · Esc 취소'
                : touch ? '꼭지점을 차례로 누르고, 선 도구를 다시 누르면 완료'
                : '꼭지점을 차례로 누르고, 두 번 누르기·오른쪽 클릭·Enter 또는 선 도구를 다시 누르면 완료 · Backspace 되돌리기 · Esc 취소', 6000);
        } else if (kind === 'polygon') {
            if (cap.geom !== 'polygon') return;
            le() && le().start('block');
        } else if (kind === 'vertex') {
            le() && le().start('pick');
            say(cap.geom === 'point' ? '옮기거나 지울 점을 누르세요' : cap.geom === 'line' ? '고칠 관로를 누르세요 · 꼭지점을 끌어 옮김' : '고칠 블록을 누르세요 · 꼭지점을 끌어 옮김');
        }
        sync();
    }

    // 레이어 줄의 연필 표시 + 도구 버튼 켜짐·사용 가능 상태
    function sync() {
        document.querySelectorAll('.glc-layer-group').forEach(g => {
            const c = g.querySelector('.glc-checkbox');
            const key = c && c.dataset.layer;
            let pen = g.querySelector('.glc-edit-pencil');
            const on = !!(key && editing.has(key));
            if (on && !pen) {
                pen = document.createElement('span');
                pen.className = 'glc-edit-pencil';
                pen.title = '편집 중';
                pen.innerHTML = ICONS.pencilSmall;
                const name = g.querySelector('.glc-name');
                if (name) name.parentNode.insertBefore(pen, name);
            } else if (!on && pen) pen.remove();
            g.classList.toggle('glc-editing', on);
        });
        // 관리 레이어 줄(관망관리 화면)의 연필
        document.querySelectorAll('#nmSection .nm-layer[data-k]').forEach(g => {
            const on = editing.has('nm:' + g.dataset.k);
            let pen = g.querySelector('.glc-edit-pencil');
            if (on && !pen) {
                pen = document.createElement('span');
                pen.className = 'glc-edit-pencil';
                pen.title = '편집 중';
                pen.innerHTML = ICONS.pencilSmall;
                const name = g.querySelector('.nm-layer-name');
                if (name) name.parentNode.insertBefore(pen, name);
            } else if (!on && pen) pen.remove();
            g.classList.toggle('glc-editing', on);
        });
        const bar = $('qgEditBar');
        if (!bar) return;
        const key = active();
        const cap = capOf(key);
        const isEd = !!(key && editing.has(key));
        const now = tool();
        const F = fa();
        const snap = F && F.getSnap ? F.getSnap() : true;
        const set = (k, enabled, on) => {
            const b = bar.querySelector(`[data-qg="${k}"]`);
            if (!b) return;
            b.classList.toggle('disabled', !enabled);
            b.classList.toggle('on', !!on);
        };
        set('edit', !!cap, isEd);
        set('point', isEd && (cap.geom === 'point' || cap.geom === 'both') && !!cap.add, now === 'point');
        set('line', isEd && (cap.geom === 'line' || cap.geom === 'both') && !!cap.add, now === 'line');
        set('polygon', isEd && cap.geom === 'polygon', now === 'polygon');
        set('vertex', isEd && !cap.nm, now === 'vertex');
        set('snap', true, snap);
        const lab = $('qgEditLayer');
        if (lab) lab.innerHTML = key ? `${isEd ? '<b>편집 중</b> · ' : ''}${layerName(key)}` : '<i>레이어를 고르세요</i>';
        if (open) place();   // 글자 길이로 막대 높이가 바뀔 수 있어 다시 맞춤
    }

    function onLayerChange() {
        // 다른 레이어를 고르면 그 전 레이어로 돌던 도구는 끝냄 (편집 상태는 레이어마다 유지)
        if (tool() && toolLayer && toolLayer !== active()) stopTools(true);
        sync();
    }

    function init() {
        build();
        document.addEventListener('glc-active-layer', () => { nmFocus = false; onLayerChange(); });
        document.addEventListener('nm-active-layer', () => { nmFocus = true; onLayerChange(); });
        document.addEventListener('glc-drawer-change', () => setTimeout(place, 300));
        window.addEventListener('resize', place);
        const fab = $('btnFieldAdd');
        if (fab) fab.addEventListener('pointerup', () => setTimeout(place, 0));
        sync();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.QgEdit = {
        toggleBar: () => setOpen(!open),
        open: () => setOpen(true),
        close: () => setOpen(false),
        isOpen: () => open,
        tool,
        sync,
        // 꼭지점 도구가 고를 수 있는 레이어 (편집 막대로 연 경우만, 그 밖에는 제한 없음)
        onlyLayer: () => { const k = active(); return open && k && !k.startsWith('nm:') && editing.has(k) ? k : null; },
        editing: () => [...editing],
        isEditing: (key) => editing.has(key),
        pencilSvg: ICONS.pencilSmall,
        capOf: (key) => capOf(key)
    };
})();
