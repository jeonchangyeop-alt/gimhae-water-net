/* 클라우드 백업 받기 (2026-12-22 사용자 요청)
 *  - Firebase 무료 요금제에는 자동 백업이 없음 → 관리자가 [내 계정 → 백업 받기]로 클라우드 자료 전체를 zip 하나로 내려받아 보관
 *  - 읽기만 함(백업 기록 waterManager/backupLog 한 줄만 씀). 되살리기는 Firebase 콘솔의 [JSON 가져오기]로 그 자리에 넣음(zip 안 읽어보기.txt)
 *  - 클라우드 규칙상 waterManager 바로 아래 목록은 못 읽으므로 NODES 에 적은 것만 받음 → waterManager 아래에 새 칸을 만들면 여기에도 넣을 것
 *  - 주소로 읽음(REST, Access.token): 저장된 글자를 그대로 받아 메모리를 덜 씀. 사진이 많은 칸은 한 단계 아래로 나눠 받음(?shallow=true)
 */
(function () {
    'use strict';
    const DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const DBURL = 'https://water-manager-85b72-default-rtdb.firebaseio.com';
    const E = (n) => n + (DEV ? '_dev' : '');
    const W = 'waterManager/';
    const LOG = W + E('backupLog');
    // [경로, 설명] — 경로는 클라우드 그대로
    const NODES = [
        [W + E('facilityEdits'), '시설물 수정·현장조사·관망관리 기록·사진·수정 이력'],
        [W + E('billingLayer'), '부과량검토 레이어·월별 기록'],
        [W + 'parts', '기초자료 묶음(공급량·부과량·누수·목표)'],
        [W + 'partsMeta', '기초자료 묶음 정보'],
        [W + 'payload', '기초자료 기준(Water Manager 전체 묶음)'],
        [W + 'metadata', '기초자료 기준 정보'],
        [W + 'deployLog', '기초자료 배포 기록'],
        [W + E('supplyReview'), '공급량 검토 판단'],
        [W + E('schedule'), '일정표'],
        [W + (DEV ? 'schedule_dev_auth' : 'schedule_auth'), '일정표 관리자 비밀번호(암호화된 값)'],
        // access 는 칸마다 규칙이 따로라 통째로는 못 읽음 → 나눠서
        [W + E('access') + '/users', '사용자 명단'],
        [W + E('access') + '/requests', '사용 요청'],
        [W + E('access') + '/seen', '마지막 접속 기록'],
        [W + E('access') + '/config', '로그인 필수 설정'],
        [W + 'standardsSources', '기준 및 근거 자료 목록'],
        [W + 'standardsSavedNotes', '기준 및 근거 메모'],
        [LOG, '백업 기록'],
        ['facilityModifications', '예전 방식 시설 수정']
    ];
    const FILE_NODES = [[W + E('files'), '사이트 자료 파일(관망도 묶음 등 8개)'], [W + E('filesMeta'), '사이트 자료 파일 정보']];
    // 한 번에 받기엔 클 수 있는 칸(사진 등) → 아래 칸마다 나눠 받음
    const SPLIT = new RegExp('^(?:' + [
        W + 'facilityEdits(?:_dev)?(?:/survey)?',
        W + 'facilityEdits(?:_dev)?/(?:photos|manage_photos|survey/photos|survey/pressure_data)',
        W + 'billingLayer(?:_dev)?(?:/hist)?',
        W + 'parts',
        W + 'files(?:_dev)?(?:/[^/]+)?'
    ].join('|') + ')$');
    const PAR = 6;
    // 사진을 jpg 로도 꺼낼 때 (2026-12-22 사용자 요청: 받고 싶을 때만, 체크 칸)
    const FE = W + E('facilityEdits');
    const reEsc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const PH_RE = {
        survey: new RegExp('^' + reEsc(FE) + '/survey/photos/([^/]+)$'),
        manage: new RegExp('^' + reEsc(FE) + '/manage_photos/([^/]+)$'),
        fac: new RegExp('^' + reEsc(FE) + '/photos/([^/]+)$')
    };
    const KIND_NM = { bvalve: '경계밸브현황', leak: '누수관리', unused: '불용관관리', netfix: '관망도보완' };
    const SLOT_NM = { bvalve: { b: '위치도', s: '사진대지' }, leak: { b: '누수위치도', s: '현장사진', a: '복구사진' }, def: { b: '보완전', a: '보완후', s: '현장사진' } };

    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const kb = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : n >= 1024 ? Math.round(n / 1024) + 'KB' : n + 'B';
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
    const when = (t) => { const d = new Date(t); return isNaN(d) ? '-' : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

    let working = false, result = null, stop = false;

    // ── 주소로 읽기 ──
    async function rest(path, shallow) {
        const tok = window.Access ? await Access.token() : '';
        if (!tok) throw new Error('로그인이 필요합니다');
        const url = DBURL + '/' + path.split('/').map(encodeURIComponent).join('/') + '.json?' + (shallow ? 'shallow=true&' : '') + 'auth=' + encodeURIComponent(tok);
        let last;
        for (let i = 0; i < 3; i++) {
            if (stop) throw new Error('멈춤');
            try {
                const r = await fetch(url, { cache: 'no-store' });
                if (r.status === 401 || r.status === 403) throw Object.assign(new Error('읽기 권한이 없습니다'), { fatal: true });
                if (!r.ok) throw new Error('HTTP ' + r.status);
                return await r.text();
            } catch (e) { last = e; if (e.fatal) throw e; await new Promise((res) => setTimeout(res, 800 * (i + 1))); }
        }
        throw last;
    }
    // 동시에 PAR 개까지
    function pool() {
        let run = 0; const q = [];
        const next = () => { while (run < PAR && q.length) { const [f, ok, no] = q.shift(); run++; f().then(ok, no).finally(() => { run--; next(); }); } };
        return (f) => new Promise((ok, no) => { q.push([f, ok, no]); next(); });
    }
    // 칸 하나를 JSON 글자로 (나눌 칸은 아래 칸마다 받아 이어 붙임)
    async function nodeText(path, go, tick, peek) {
        if (SPLIT.test(path)) {
            const sh = JSON.parse(await go(() => rest(path, true)));
            if (sh && typeof sh === 'object' && !Array.isArray(sh)) {
                const keys = Object.keys(sh);
                tick(0, keys.length);
                const parts = await Promise.all(keys.map(async (k) => {
                    const t = await nodeText(path + '/' + k, go, () => {}, peek);
                    tick(1);
                    return t === 'null' ? '' : JSON.stringify(k) + ':' + t;
                }));
                const body = parts.filter(Boolean);
                return body.length ? '{' + body.join(',') + '}' : 'null';
            }
        }
        const t = await go(() => rest(path, false));
        if (peek && t !== 'null') peek(path, t);
        tick(1);
        return t;
    }
    // 사진 꺼내기: 받은 칸에서 사진·이름 정보를 모아 두었다가 끝에 '사진' 폴더로
    function photoPicker() {
        const P = { list: [], hist: {}, rec: {} };
        const FEH = FE + '/history', FEM = FE + '/manage';
        P.peek = (path, text) => {
            let m, v;
            try {
                if (path === FEH) { v = JSON.parse(text) || {}; Object.keys(v).forEach((fid) => Object.keys(v[fid] || {}).forEach((k) => { P.hist[k] = { fid, at: (v[fid][k] || {}).at }; })); return; }
                if (path === FEM) { v = JSON.parse(text) || {}; Object.keys(v).forEach((kind) => Object.keys(v[kind] || {}).forEach((id) => { P.rec[id] = { kind, no: (v[kind][id] || {}).no }; })); return; }
                if ((m = PH_RE.survey.exec(path))) { v = JSON.parse(text) || {}; ['near', 'far'].forEach((s) => { if (v[s]) P.list.push({ cat: 'survey', id: m[1], slot: s, url: v[s] }); }); return; }
                if ((m = PH_RE.manage.exec(path))) { v = JSON.parse(text) || {}; Object.keys(v).forEach((s) => [].concat(v[s] || []).forEach((u, i) => { if (u) P.list.push({ cat: 'manage', id: m[1], slot: s, i, url: u }); })); return; }
                if ((m = PH_RE.fac.exec(path))) { v = JSON.parse(text) || []; [].concat(Object.values(v)).forEach((u, i) => { if (u) P.list.push({ cat: 'fac', id: m[1], i, url: u }); }); }
            } catch (e) { console.warn('[백업] 사진 꺼내기 건너뜀', path, e); }
        };
        P.put = (zip) => {
            const used = new Set(), rows = [], q = (x) => `"${String(x == null ? '' : x).replace(/"/g, '""')}"`;
            const safe = (t) => String(t).replace(/[\\/:*?"<>|]/g, '_');
            const day = (t) => { const d = new Date(t); return isNaN(d) ? '' : `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`; };
            let n = 0;
            P.list.forEach((ph) => {
                const mm = /^data:image\/([\w+.-]+);base64,(.+)$/.exec(ph.url || '');
                if (!mm) return;
                const ext = /jpe?g/i.test(mm[1]) ? 'jpg' : mm[1].replace(/\W/g, '').slice(0, 4) || 'jpg';
                let dir, name, who, slot, no = '';
                if (ph.cat === 'survey') { dir = '현장조사'; who = ph.id; slot = ph.slot === 'near' ? '근경' : '원경'; name = `${safe(ph.id)}_${slot}`; }
                else if (ph.cat === 'manage') {
                    const r = P.rec[ph.id] || {}, sn = (SLOT_NM[r.kind] || SLOT_NM.def)[ph.slot] || ph.slot;
                    dir = '관망관리/' + (KIND_NM[r.kind] || '기타'); who = ph.id; no = r.no || ''; slot = sn + (ph.i + 1);
                    name = `${safe(no || ph.id)}_${sn}${ph.i + 1}`;
                } else { const h = P.hist[ph.id] || {}; dir = '시설물'; who = h.fid || ''; slot = String(ph.i + 1); name = `${safe(h.fid || ph.id)}_${day(h.at) || 'x'}_${ph.i + 1}`; }
                let path = `사진/${dir}/${name}.${ext}`, k = 1;
                while (used.has(path)) path = `사진/${dir}/${name}_${++k}.${ext}`;
                used.add(path);
                zip.file(path, mm[2], { base64: true });
                rows.push([dir, path.replace(/^사진\//, ''), who, no, slot].map(q).join(','));
                n++;
            });
            if (n) zip.file('사진/사진목록.csv', '\uFEFF' + ['구분,파일,시설ID 또는 기록ID,관리번호,칸'].concat(rows).join('\r\n'));
            return n;
        };
        return P;
    }

    // ── 창 ──
    function close() { if (working) { say('받는 중입니다. 끝난 뒤 닫거나 [멈추기]를 눌러 주세요.', true); return; } const w = $('cbWrap'); if (w) w.remove(); document.removeEventListener('keydown', onEsc, true); }
    function onEsc(e) { if (e.key === 'Escape' && $('cbWrap')) { e.preventDefault(); e.stopPropagation(); close(); } }
    function say(t, bad) { const el = $('cbMsg'); if (el) { el.innerHTML = t || ''; el.classList.toggle('bad', !!bad); } }
    function list() { return NODES.concat($('cbFiles') && $('cbFiles').checked ? FILE_NODES : []); }
    function rows(nodes, st) {
        return '<div class="acc-tr acc-th"><span>자료</span><span>받기</span><span>크기</span></div>' + nodes.map(([p, label], i) => {
            const s = (st && st[i]) || {};
            const badge = s.err ? `<span class="acc-badge no" title="${esc(s.err)}">실패</span>` : s.done ? (s.empty ? '<span class="cb-dim">비어 있음</span>' : '<span class="acc-badge ok">받음</span>') : s.run ? `<span class="cb-dim">받는 중${s.n ? ` ${s.k}/${s.n}` : ''}…</span>` : '<span class="cb-dim">대기</span>';
            return `<div class="acc-tr"><span title="${esc(p)}">${esc(label)}</span><span>${badge}</span><span>${s.done && !s.empty ? kb(s.bytes) : ''}</span></div>`;
        }).join('');
    }
    async function open() {
        const m = window.Access && Access.me();
        if (!m || !m.admin) { alert('관리자만 백업을 받을 수 있습니다.'); return; }
        if ($('cbWrap')) return;
        const w = document.createElement('div');
        w.id = 'cbWrap';
        w.className = 'svm-backdrop acc-back';
        w.innerHTML = `<div class="svm-card acc-adm cb-card" role="dialog">
            <div class="svm-head"><b><i class="fa-solid fa-box-archive"></i> 클라우드 백업 받기 <small>클라우드 자료 전체를 파일 하나로</small></b><button type="button" class="svm-x" data-r="x">✕</button></div>
            <div class="svm-body">
                <p class="svm-note">클라우드(무료 요금제)에는 자동 백업이 없습니다. 한 달에 한두 번 받아 <b>사내 PC</b>에 보관해 주세요. 파일에는 수용가·직원 정보와 관망 자료가 들어 있으니 외부로 보내거나 공개된 곳에 두지 마세요. 받기만 하고 클라우드 자료는 바꾸지 않습니다.</p>
                <div class="cb-last" id="cbLast">최근 백업을 확인하는 중…</div>
                <div class="acc-tbl cb-tbl" id="cbList">${rows(NODES)}</div>
                <label class="cb-opt"><input type="checkbox" id="cbPhotos"> 사진을 jpg 파일로도 꺼내 넣기 <small>zip 안 '사진' 폴더(현장조사·관망관리·시설물). 파일이 사진만큼 커집니다</small></label>
                <label class="cb-opt"><input type="checkbox" id="cbFiles"> 사이트 자료 파일(관망도 묶음 등 8개, 약 12MB)도 넣기 <small>작업 폴더 data 에 원본이 있으면 넣지 않아도 됩니다</small></label>
                <div class="acc-row"><button type="button" class="svm-btn primary" id="cbGo"><i class="fa-solid fa-download"></i> 백업 받기</button><button type="button" class="svm-btn" id="cbStop" hidden>멈추기</button><button type="button" class="svm-btn" id="cbSave" hidden><i class="fa-solid fa-floppy-disk"></i> 다시 내려받기</button></div>
                <div class="acc-msg" id="cbMsg"></div>
            </div></div>`;
        document.body.appendChild(w);
        if (window.L) { L.DomEvent.disableClickPropagation(w); L.DomEvent.disableScrollPropagation(w); }
        w.addEventListener('click', (e) => { if (e.target === w) close(); });
        w.querySelector('[data-r="x"]').onclick = close;
        document.addEventListener('keydown', onEsc, true);
        $('cbFiles').onchange = () => { if (!working) $('cbList').innerHTML = rows(list()); };
        $('cbGo').onclick = run;
        $('cbStop').onclick = () => { stop = true; say('멈추는 중…'); };
        $('cbSave').onclick = () => { if (result) save(result); };
        if (result) { $('cbSave').hidden = false; say(`이번에 받은 백업: <b>${esc(result.name)}</b> (${kb(result.blob.size)}) — [다시 내려받기]로 다시 저장할 수 있습니다.`); }
        showLast();
    }
    async function showLast() {
        const el = $('cbLast');
        try {
            const snap = await firebase.database().ref(LOG).limitToLast(5).once('value');
            const v = snap.val() || {};
            const ks = Object.keys(v).sort().reverse();
            if (!el || !$('cbWrap')) return;
            el.innerHTML = ks.length ? '<b>최근 백업</b> ' + ks.map((k) => { const r = v[k] || {}; return `<span class="cb-log${r.fail ? ' bad' : ''}">${esc(when(r.at))} · ${esc(r.by || '')} · ${kb(r.bytes || 0)}${r.fail ? ` · 실패 ${r.fail}칸` : ''}</span>`; }).join('') : '아직 받은 백업이 없습니다.';
        } catch (e) { if (el) el.textContent = '최근 백업 기록을 읽지 못했습니다.'; }
    }
    async function run() {
        if (working) return;
        if (typeof JSZip === 'undefined') { say('압축 도구(JSZip)가 아직 없습니다. 잠시 뒤 다시 눌러 주세요.', true); return; }
        working = true; stop = false; result = null;
        const nodes = list(), st = nodes.map(() => ({})), t0 = Date.now(), go = pool();
        const pick = $('cbPhotos').checked ? photoPicker() : null;
        $('cbGo').disabled = true; $('cbFiles').disabled = true; $('cbPhotos').disabled = true; $('cbStop').hidden = false; $('cbSave').hidden = true;
        const draw = () => { const l = $('cbList'); if (l) l.innerHTML = rows(nodes, st); };
        let raf = 0; const redraw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
        const zip = new JSZip(), info = [];
        let total = 0, fail = 0;
        try {
            for (let i = 0; i < nodes.length && !stop; i++) {
                const [p, label] = nodes[i], s = st[i];
                s.run = true; s.k = 0; s.n = 0; redraw();
                say(`받는 중: ${esc(label)} (${i + 1}/${nodes.length})`);
                try {
                    const text = await nodeText(p, go, (d, n) => { if (n) s.n = n; else s.k += d; redraw(); }, pick && pick.peek);
                    s.run = false; s.done = true; s.empty = text === 'null'; s.bytes = text.length;
                    if (!s.empty) { zip.file(p + '.json', text); total += text.length; }
                    info.push({ path: p, label, chars: text.length, empty: s.empty });
                } catch (e) {
                    if (e && e.fatal && i === 0) throw e;
                    s.run = false; s.err = (e && e.message) || String(e); fail++;
                    info.push({ path: p, label, error: s.err });
                }
                redraw();
            }
            if (stop) throw new Error('멈췄습니다. 받은 백업은 없습니다.');
            const m = Access.me(), now = new Date();
            let nPh = 0;
            if (pick) { say('사진을 꺼내는 중…'); nPh = pick.put(zip); pick.list.length = 0; }
            zip.file('백업정보.json', JSON.stringify({ at: now.toISOString(), by: m && m.name, site: location.origin + location.pathname, env: DEV ? 'dev(_dev)' : '운영', nodes: info, fail, photos: pick ? nPh : null }, null, 1));
            zip.file('읽어보기.txt', readme(now, m && m.name, info, pick ? nPh : null));
            say('압축하는 중… 0%');
            const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } }, (x) => say(`압축하는 중… ${Math.floor(x.percent)}%`));
            result = { blob, name: `김해관망_클라우드백업_${stamp(now)}${DEV ? '_dev' : ''}.zip` };
            save(result);
            try { await firebase.database().ref(LOG + '/' + now.getTime()).set({ at: now.toISOString(), by: (m && m.name) || '', bytes: blob.size, raw: total, n: info.length, files: nodes.length > NODES.length, photos: pick ? nPh : 0, fail, sec: Math.round((Date.now() - t0) / 1000) }); } catch (e) { console.warn('[백업] 기록 남기기 실패', e); }
            say(`${fail ? `<b class="cb-bad">${fail}칸을 받지 못했습니다(빨간 '실패').</b> 나머지는 ` : ''}<b>${esc(result.name)}</b> (${kb(blob.size)}, 원래 크기 ${kb(total)}${pick ? `, 사진 ${nPh.toLocaleString()}장` : ''}, ${Math.round((Date.now() - t0) / 1000)}초)을 내려받았습니다. 내려받기 폴더에서 사내 PC 의 보관 폴더로 옮겨 주세요.`, !!fail);
            $('cbSave').hidden = false;
            showLast();
        } catch (e) {
            say('백업을 받지 못했습니다: ' + esc((e && e.message) || e), true);
        } finally {
            working = false; stop = false;
            if ($('cbGo')) { $('cbGo').disabled = false; $('cbFiles').disabled = false; $('cbPhotos').disabled = false; $('cbStop').hidden = true; }
            draw();
        }
    }
    function save(r) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(r.blob); a.download = r.name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
    function readme(now, by, info, nPh) {
        return [
            '김해시 상수도 관망관리 — 클라우드 백업',
            `받은 때: ${when(now)}   받은 사람: ${by || ''}   (${DEV ? '시험용 _dev 자료' : '운영 자료'})`,
            '',
            '■ 들어 있는 것',
            ...info.map((x) => `  ${x.path}.json  — ${x.label}${x.error ? '  [받지 못함: ' + x.error + ']' : x.empty ? '  (비어 있어 파일 없음)' : ''}`),
            '',
            ...(nPh != null ? [`  사진/  — 사진 ${nPh}장을 jpg 로 꺼낸 것 (현장조사 근경·원경 / 관망관리 레이어별 / 시설물 상세창 사진). 사진목록.csv 에 어느 시설·기록의 사진인지 적혀 있음.`, '         되살리기에는 쓰지 않음(사진은 .json 파일 안에도 들어 있음).'] : []),
            '',
            '■ 주의',
            '  수용가·직원 정보와 관망 자료가 들어 있습니다. 사내 PC 에만 두고 외부로 보내지 마세요.',
            '',
            '■ 되살리는 방법 (필요할 때만, 관리자)',
            '  1. Firebase 콘솔 → water-manager-85b72 → Realtime Database → 데이터',
            '  2. 되살릴 칸(예: waterManager → facilityEdits)을 고르고 오른쪽 ⋮ 메뉴 → [JSON 가져오기]',
            '  3. 이 zip 을 푼 폴더의 같은 이름 .json 파일(예: waterManager/facilityEdits.json)을 고릅니다.',
            '  ※ 가져오기는 그 칸 전체를 파일 내용으로 바꿉니다. 백업 뒤에 새로 저장된 내용은 사라지므로,',
            '    먼저 지금 상태를 새로 백업 받아 두고, 꼭 필요한 칸만 되살리세요.'
        ].join('\r\n');
    }

    window.CloudBackup = { open, NODES, FILE_NODES, _split: SPLIT };
})();
