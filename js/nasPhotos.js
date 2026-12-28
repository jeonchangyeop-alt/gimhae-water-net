/**
 * 회사 폴더(NAS) 사진 (2026-12-28 사용자 요청: 사진이 많아 클라우드 무료 용량(1GB)이 모자람 → 지난 사진은 회사 NAS 에 두고 대장에서 바로 봄)
 *  - 기록에는 사진 이름만 `pf:{b,a,s}` (js/netManage.js), 파일은 이 PC 에서 연결한 폴더에서 읽음. 인터넷으로 올라가지 않음
 *  - 설정(모두 함께 봄) = {facilityEdits|_dev}/nas = { root:'\\\\서버\\폴더', k:{leak:{dir:'2. 누수관리', who:'이름'}, …}, at, by }
 *    dir 이 '\\\\' 로 시작하면 그 레이어만 다른 곳(담당자 PC 등)에서 읽음 → 따로 연결
 *  - 연결(PC 마다 한 번) = 브라우저가 준 폴더 손잡이. IndexedDB gimhae_nas_v1. 크롬·엣지 PC 만 됨
 *  - 파일 목록은 한 번 훑어 기기에 둠(이름 → 경로). 10분이 지났거나 못 찾은 이름이 있으면 다시 훑음
 *  - 회사 NAS 주소를 이 파일에 적지 말 것(공개 저장소)
 */
(function () {
    'use strict';
    const DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const PATH = (DEV ? 'waterManager/facilityEdits_dev' : 'waterManager/facilityEdits') + '/nas';
    const IDB = 'gimhae_nas_v1' + (DEV ? '_dev' : '');
    const IMG = /\.(jpe?g|png|webp|bmp|gif)$/i;
    const DOC = /\.(shp|shx|dbf|prj|cpg|xlsx|xlsm|xls|csv|pdf|hwpx?|docx?|pptx?|zip|txt|dwg|dxf|qgz|qgs|kml)$/i;      // 자료 찾기(js/nasFiles.js)에 나오는 파일
    const GUESS = { bvalve: /경계/, leak: /누수/, netfix: /보완/, unused: /불용/ };
    const WAIT = 20000, FRESH = 10 * 60000;
    const MOBILE = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    const can = () => typeof window.showDirectoryPicker === 'function' && !MOBILE;
    const $ = (id) => document.getElementById(id);
    const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const norm = (s) => String(s || '').normalize('NFC').toLowerCase();
    const base = (p) => String(p || '').split(/[\\/]/).pop().trim();
    const isUnc = (d) => /^(\\\\|\/\/|[a-z]:[\\/])/i.test(String(d || '').trim());
    const lastSeg = (p) => String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop();
    const KINDS = () => (window.NetManage && window.NetManage.KINDS) || {};
    const changed = () => document.dispatchEvent(new CustomEvent('nas-change'));

    let cfg = { root: '', k: {} };
    let sync = {};                                                          // 레이어마다 NAS 에 마지막으로 저장한 때 (js/nasFiles.js)
    const H = {}, perm = {}, wperm = {}, dirs = new Map(), IX = {}, busy = {};      // 손잡이 · 허용 상태 · 폴더 손잡이 · 파일 목록

    // ── 기기 보관 ──
    function kv(mode, fn) {
        return new Promise((res) => {
            try {
                const q = indexedDB.open(IDB, 1);
                q.onupgradeneeded = () => q.result.createObjectStore('kv');
                q.onerror = q.onblocked = () => res(null);
                q.onsuccess = () => {
                    const d = q.result, t = d.transaction('kv', mode), r = fn(t.objectStore('kv'));
                    t.oncomplete = () => { d.close(); res(r ? r.result : null); };
                    t.onerror = t.onabort = () => { d.close(); res(null); };
                };
            } catch (e) { res(null); }
        });
    }
    const late = (p, ms) => Promise.race([p, new Promise((_, rj) => setTimeout(() => rj(new Error('회사 폴더가 대답하지 않습니다')), ms || WAIT))]);

    // ── 설정 · 연결 상태 ──
    let started = null, listening = false;
    function db() {
        if (window.__facilityEditDb) return window.__facilityEditDb;
        try { if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) return firebase.database(); } catch (e) {}
        return null;
    }
    function load() {
        if (!listening && db()) {
            listening = true;
            db().ref(PATH).on('value', (s) => {
                const v = (s && s.val && s.val()) || {}, old = JSON.stringify(cfg);
                cfg = { root: v.root || '', k: v.k || {}, at: v.at, by: v.by, auto: v.auto !== false };
                sync = v.sync || {};
                document.dispatchEvent(new CustomEvent('nas-save-change'));
                if (JSON.stringify(cfg) !== old) { dirs.clear(); Object.keys(IX).forEach((k) => delete IX[k]); changed(); }
            }, (e) => { listening = false; console.warn('[회사 폴더] 설정 읽기 실패:', e && e.message); });
        }
        if (!started) started = (async () => {
            if (!can()) return;
            for (const key of ['root', ...Object.keys(KINDS()).map((k) => 'k:' + k)]) {
                const h = await kv('readonly', (st) => st.get(key));
                if (!h || !h.queryPermission) continue;
                H[key] = h;
                await ask(key, true);
            }
            if (Object.keys(H).length) changed();
        })();
        return started;
    }
    // 관망관리 수정 권한이 있는 사람은 읽기+쓰기로, 나머지는 읽기만
    const canEdit = () => { const A = window.Access; return A && A.can && A.me && A.me() ? A.can('manage') : DEV && !(A && A.isOut && A.isOut()); };
    async function ask(key, quiet) {
        const h = H[key], f = quiet ? 'queryPermission' : 'requestPermission';
        if (!h) return;
        const get = async (m, fn) => { try { return await h[fn]({ mode: m }); } catch (e) { return 'prompt'; } };
        if (quiet || canEdit()) wperm[key] = await get('readwrite', f);
        perm[key] = wperm[key] === 'granted' ? 'granted' : await get('read', quiet || wperm[key] ? 'queryPermission' : f);
        if (!quiet && perm[key] !== 'granted') perm[key] = await get('read', f);
    }
    const writable = (k) => status(k) === 'ready' && wperm[keyOf(k)] === 'granted' && canEdit();
    const dirOf = (k) => String((cfg.k[k] || {}).dir || '').trim();
    const keyOf = (k) => (isUnc(dirOf(k)) ? 'k:' + k : 'root');
    /** off 이 기기에서 안 됨 · none 연결 전 · prompt 허용 필요 · error 못 읽음 · ready */
    function status(k) {
        if (!can()) return 'off';
        const key = keyOf(k);
        if (!H[key]) return 'none';
        if (perm[key] !== 'granted') return 'prompt';
        return IX[k] && IX[k].err ? 'error' : 'ready';
    }
    const WHY = { off: 'PC 의 크롬·엣지에서 보입니다', none: '사진 폴더를 연결하면 보입니다', prompt: '사진 폴더를 열면 보입니다', error: '회사 폴더에 연결되지 않습니다', ready: '폴더에 이 사진이 없습니다' };
    const why = (k) => WHY[status(k)];

    /** 폴더 고르기 (누른 순간에 불러야 함) */
    async function connect(key) {
        if (!can()) { alert('사진 폴더 연결은 PC 의 크롬이나 엣지에서 됩니다.'); return false; }
        key = key || 'root';
        let h;
        try { h = await window.showDirectoryPicker({ id: 'gimhae-nas', mode: canEdit() ? 'readwrite' : 'read' }); } catch (e) {
            if (e && e.name !== 'AbortError') alert('폴더를 열지 못했습니다: ' + (e.message || e));
            return false;
        }
        const want = lastSeg(key === 'root' ? cfg.root : dirOf(key.slice(2)));
        if (want && norm(want) !== norm(h.name) && !confirm(`정해 둔 폴더는 '${want}' 인데 고른 폴더는 '${h.name}' 입니다.\n그래도 이 폴더를 연결할까요?`)) return false;
        H[key] = h; await ask(key, true); perm[key] = 'granted';
        dirs.clear(); Object.keys(IX).forEach((k) => delete IX[k]);
        await kv('readwrite', (st) => { Object.keys(KINDS()).forEach((k) => st.delete('ix:' + k)); return st.put(h, key); });
        changed();
        return true;
    }
    /** 이미 연결한 폴더의 허용 다시 받기 (누른 순간에 불러야 함) */
    async function open(k) {
        await load();
        const key = keyOf(k), h = H[key];
        if (!h) return connect(key);
        if (perm[key] !== 'granted' || (canEdit() && wperm[key] !== 'granted')) await ask(key);
        if (IX[k] && IX[k].err) { delete IX[k]; dirs.clear(); }
        changed();
        return perm[key] === 'granted';
    }

    // ── 폴더 · 파일 목록 ──
    async function layerDir(k) {
        if (dirs.has(k + '|')) return dirs.get(k + '|');
        const key = keyOf(k), root = H[key], d = dirOf(k);
        let h = root;
        if (key === 'root') {
            const segs = d.split(/[\\/]+/).filter(Boolean);
            if (segs.length) { for (const s of segs) h = await late(h.getDirectoryHandle(s)); }
            else {      // 폴더를 정하지 않았으면 이름으로 ('2. 누수관리' → 누수관리)
                h = null;
                await late((async () => { for await (const [n, x] of root.entries()) if (x.kind === 'directory' && GUESS[k] && GUESS[k].test(n.normalize('NFC'))) { h = x; break; } })());
                if (!h) throw new Error('이 레이어의 폴더를 찾지 못했습니다');
            }
        }
        dirs.set(k + '|', h);
        return h;
    }
    function build(paths, at, docs) {
        const m = new Map(), add = (q, p) => { const a = m.get(q); if (a) a.push(p); else m.set(q, [p]); };
        const put = (p) => { const b = norm(base(p)); add(b, p); add('=' + b.replace(IMG, ''), p); };
        const ix = { m, n: 0, paths: [], docs: docs || [], at, add: (p) => { ix.paths.push(p); ix.n++; put(p); } };
        paths.forEach(ix.add);
        return ix;
    }
    async function scan(k) {
        const top = await layerDir(k), out = [], docs = [];
        let q = [['', top]], last = Date.now();
        const walk = async ([pre, h]) => {
            const sub = [];
            for await (const [n, x] of h.entries()) {
                last = Date.now();
                if (x.kind === 'directory') sub.push([pre + n + '/', x]);
                else if (/^(~\$|\.)/.test(n)) continue;                // 열려 있는 문서의 임시 파일 등
                else if (IMG.test(n)) out.push(pre + n); else if (DOC.test(n)) docs.push(pre + n);
            }
            return sub;
        };
        const all = (async () => { while (q.length) { const part = q.splice(0, 4); (await Promise.all(part.map(walk))).forEach((s) => q.push(...s)); } })();
        // 파일이 많으면 오래 걸릴 수 있으므로 '한동안 아무것도 안 올 때'만 멈춤
        await new Promise((res, rej) => { const t = setInterval(() => { if (Date.now() - last > WAIT) { clearInterval(t); rej(new Error('회사 폴더가 대답하지 않습니다')); } }, 1000); all.then(res, rej).finally(() => clearInterval(t)); });
        out.sort(); docs.sort();
        return { paths: out, docs };
    }
    /** 다시 훑기 */
    function rescan(k) {
        if (busy[k]) return busy[k];
        busy[k] = (async () => {
            try {
                const { paths, docs } = await scan(k), had = IX[k] && IX[k].paths, nd = IX[k] && IX[k].docs.length, at = Date.now();
                IX[k] = build(paths, at, docs);
                await kv('readwrite', (st) => st.put({ paths, docs, at, dir: dirOf(k) }, 'ix:' + k));
                if (!had || had.length !== paths.length || nd !== docs.length) changed();
            } catch (e) {
                console.warn('[회사 폴더] ' + k + ':', e && e.message);
                if (e && e.name === 'NotAllowedError') perm[keyOf(k)] = 'prompt';
                else { dirs.clear(); IX[k] = Object.assign(IX[k] || build([], 0), { err: (e && e.name === 'NotFoundError' ? '폴더를 찾지 못했습니다' : (e && e.message) || String(e)), errAt: Date.now() }); }
                changed();
            } finally { delete busy[k]; }
            return IX[k];
        })();
        return busy[k];
    }
    async function index(k) {
        await load();
        const s = status(k);
        if (s !== 'ready') return null;
        if (!IX[k]) {
            const c = await kv('readonly', (st) => st.get('ix:' + k));
            if (c && c.paths && c.docs && c.dir === dirOf(k) && !IX[k]) IX[k] = build(c.paths, c.at, c.docs);
            else if (!IX[k]) await rescan(k);
        }
        if (IX[k] && !IX[k].err && Date.now() - IX[k].at > FRESH) rescan(k);      // 뒤에서
        return IX[k] && !IX[k].err ? IX[k] : null;
    }
    // 이름 → 경로들 (폴더까지 적혀 있으면 그 폴더 것, 확장자가 없으면 이름만)
    function lookup(ix, name) {
        const nm = norm(String(name).replace(/\\/g, '/')), b = base(nm);
        const c = ix.m.get(b) || ix.m.get('=' + b.replace(IMG, '')) || [];
        if (c.length > 1 && nm.includes('/')) { const e = c.filter((p) => norm(p) === nm || norm(p).endsWith('/' + nm.replace(/^\/+/, ''))); if (e.length) return e; }
        return c;
    }
    async function check(k, names) {
        const ix = await index(k);
        if (!ix) return null;
        let hit = 0, dup = 0; const miss = [];
        names.forEach((n) => { const c = lookup(ix, n); if (!c.length) miss.push(n); else { hit++; if (c.length > 1) dup++; } });
        return { hit, dup, miss, n: ix.n };
    }
    async function dirAt(k, segs, create) {
        let h = await layerDir(k), key = k + '|';
        for (const s of segs) {
            key += s + '/';
            if (!create && dirs.has(key)) { h = dirs.get(key); continue; }
            h = await late(h.getDirectoryHandle(s, { create: !!create }));
            dirs.set(key, h);
        }
        return h;
    }
    async function fileAt(k, path) {
        const segs = path.split('/'), n = segs.pop();
        return late((await late((await dirAt(k, segs)).getFileHandle(n))).getFile());
    }

    // ── 사진 읽기: 줄인 그림(dataURL). 동시에 3장, 최근 150장 기억 ──
    const memo = new Map();
    let run = 0; const line = [];
    const slot = async (fn) => { if (run >= 3) await new Promise((r) => line.push(r)); run++; try { return await fn(); } finally { run--; const n = line.shift(); if (n) n(); } };
    async function shrink(file, px) {
        const bm = await createImageBitmap(file), sc = Math.min(1, px / Math.max(bm.width, bm.height));
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(bm.width * sc)); cv.height = Math.max(1, Math.round(bm.height * sc));
        const cx = cv.getContext('2d');
        cx.imageSmoothingQuality = 'high'; cx.drawImage(bm, 0, 0, cv.width, cv.height); bm.close();
        const u = cv.toDataURL('image/jpeg', px >= 1200 ? 0.75 : 0.65);
        cv.width = cv.height = 0;
        return u;
    }
    /** 사진 하나 → dataURL, 못 읽으면 null */
    async function url(k, name, px) {
        px = px || 1280;
        let ix = await index(k);
        if (!ix) return null;
        let p = lookup(ix, name)[0];
        if (!p && Date.now() - ix.at > 60000) { ix = await rescan(k); p = ix && !ix.err && lookup(ix, name)[0]; }     // 새로 넣은 파일일 수 있음
        if (!p) return null;
        const key = `${k}|${p}|${px}`;
        if (memo.has(key)) { const v = memo.get(key); memo.delete(key); memo.set(key, v); return v; }
        const v = slot(async () => {
            try { return await shrink(await fileAt(k, p), px); } catch (e) {
                console.warn('[회사 폴더] 사진 읽기 실패:', e && e.message);
                memo.delete(key);
                if (e && e.name === 'NotAllowedError') { perm[keyOf(k)] = 'prompt'; changed(); }
                else if (e && /대답하지/.test(e.message)) { IX[k] = Object.assign(IX[k] || build([], 0), { err: e.message, errAt: Date.now() }); changed(); }
                return null;
            }
        });
        memo.set(key, v);
        if (memo.size > 150) memo.delete(memo.keys().next().value);
        return v;
    }
    /** 폴더에서 사진 고르기 → 레이어 폴더 아래 경로들 */
    async function pick(k, multiple) {
        const top = await layerDir(k);
        let hs;
        try { hs = await window.showOpenFilePicker({ multiple: !!multiple, startIn: top, types: [{ description: '사진', accept: { 'image/*': ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif'] } }] }); } catch (e) { return []; }
        const out = [];
        for (const h of hs) { const r = await top.resolve(h); if (r) out.push(r.join('/')); }
        if (out.length < hs.length) alert(`'${top.name}' 폴더 안에 있는 사진만 연결할 수 있습니다.\n사진을 그 폴더에 넣은 뒤 다시 골라 주세요.`);
        const ix = IX[k];
        if (ix && out.some((p) => !ix.paths.includes(p))) await rescan(k);
        return out;
    }
    /** 쓰기 허용 (누른 순간에 불러야 함) */
    async function allowWrite(k) {
        const key = keyOf(k);
        try { wperm[key] = await H[key].requestPermission({ mode: 'readwrite' }); return wperm[key] === 'granted'; } catch (e) { return false; }
    }
    /** 사진 저장 → 실제로 쓴 경로. 다시 읽어 내용이 같은지 확인하고, 이름이 같은 다른 파일은 덮지 않음 */
    async function save(k, path, u8) {
        const segs = path.split('/'), name = segs.pop(), dir = await dirAt(k, segs, true);
        const same = async (h) => { const b = new Uint8Array(await (await late(h.getFile())).arrayBuffer()); return b.length === u8.length && b.every((x, i) => x === u8[i]); };
        for (let i = 1; i < 100; i++) {
            const n = i === 1 ? name : name.replace(/(\.\w+)$/, `_${i}$1`);
            let h = null;
            try { h = await late(dir.getFileHandle(n)); } catch (e) { if (!e || e.name !== 'NotFoundError') throw e; }
            if (h && !await same(h)) continue;
            if (!h) {
                h = await late(dir.getFileHandle(n, { create: true }));
                const w = await late(h.createWritable());
                await late(w.write(u8), 60000); await late(w.close(), 60000);
                if (!await same(h)) throw new Error('저장한 사진이 원래와 다릅니다');
            }
            const p = [...segs, n].join('/'), ix = IX[k];
            if (ix && !ix.paths.includes(p)) ix.add(p);
            return p;
        }
        throw new Error('같은 이름의 파일이 너무 많습니다');
    }

    /** 파일 내용 (없으면 null) */
    async function read(k, path) {
        try { return new Uint8Array(await late((await fileAt(k, path)).arrayBuffer(), 60000)); } catch (e) { if (e && e.name === 'NotFoundError') { dirs.clear(); return null; } throw e; }
    }
    /** 파일 쓰기 (덮어씀). 프로그램이 만든 파일에만 쓸 것 */
    async function write(k, path, data) {
        const segs = path.split('/'), n = segs.pop();
        const h = await late((await dirAt(k, segs, true)).getFileHandle(n, { create: true }));
        const w = await late(h.createWritable());
        try { await late(w.write(data), 60000); await late(w.close(), 60000); } catch (e) { try { await w.abort(); } catch (x) {} throw e; }
        const ix = IX[k];
        if (!ix) await kv('readwrite', (st) => st.delete('ix:' + k));      // 보관한 목록은 낡았으므로 다음에 새로 읽음
        else if (DOC.test(n) && !ix.docs.includes(path)) ix.docs.push(path);
    }

    // ── 누가 고칠 수 있나: 관리자 = 모두, 담당자 = 자기 레이어 (명단의 이름으로 맞춤, 화면에서만 막음) ──
    const me = () => { const A = window.Access; return A && A.me ? A.me() : null; };
    const isAdmin = () => { const m = me(); return m ? !!m.admin : DEV; };
    function isOwner(k) {
        const m = me(), c = cfg.k[k] || {};
        if (isAdmin()) return true;
        if (!m || !m.allowed) return false;
        return !!c.who && c.who === m.name;
    }

    // ── 설정 창 ──
    const ST = { off: ['이 기기에서는 안 됨', 'x'], none: ['연결 전', 'x'], prompt: ['허용 필요', 'w'], error: ['못 읽음', 'x'], ready: ['연결됨', 'o'] };
    function openSetup() {
        load();
        const K = KINDS(), adm = isAdmin(), users = adm && window.Access && window.Access._state ? Object.entries(window.Access._state.users || {}).filter(([, u]) => u) : [];
        const w = window.NetManage.ui.modal('NAS 폴더 (사진·SHP)', `
            <div class="svm-note">NAS 에 둔 사진을 대장에서 바로 보고, 여기서 고치거나 더한 내용은 NAS 에 SHP 와 사진으로 저장합니다. 회사 네트워크의 <b>PC 크롬·엣지</b>에서만 됩니다.</div>
            <div class="nas-step"><b>1. 폴더와 담당자</b> <span class="nm-imp-sub">${adm ? '모든 직원에게 똑같이 보입니다' : '관리자가 정합니다'}</span></div>
            <div class="svm-row"><span class="svm-lbl">폴더 주소</span><input class="svm-input" id="nasRoot" placeholder="예: \\\\NAS주소\\폴더이름" value="${esc(cfg.root)}" ${adm ? '' : 'disabled'} autocomplete="off"></div>
            <div class="nas-grid"><b>레이어</b><b>담당자</b><b>그 안의 폴더</b><b>이 PC</b>
                ${Object.keys(K).map((k) => { const c = cfg.k[k] || {}, own = isOwner(k); return `<span>${esc(K[k].name)}</span>
                    <select class="svm-input" data-who="${k}" ${adm ? '' : 'disabled'}><option value="">(없음)</option>${[...new Set([...users.map(([, u]) => u.name || ''), c.who || ''])].filter(Boolean).map((n) => `<option ${n === c.who ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
                    <input class="svm-input" data-dir="${k}" value="${esc(c.dir || '')}" placeholder="비우면 저절로 찾음" ${own ? '' : 'disabled'} autocomplete="off" title="다른 PC·서버에 있으면 \\\\ 로 시작하는 주소를 적으세요">
                    <span class="nas-st" data-st="${k}"></span>`; }).join('')}</div>
            <div class="svm-note">담당자는 [내 계정 → 사용자 관리] 명단에서 고릅니다. NAS 에서 따로 정할 필요는 없습니다.</div>
            ${Object.keys(K).some(isOwner) ? '<div class="nas-act"><button type="button" class="svm-btn" id="nasSave"><i class="fa-solid fa-check"></i> 폴더·담당자 저장</button><span id="nasMsg" class="nm-imp-sub"></span></div>' : ''}
            <div class="nas-step"><b>2. 이 PC 에 연결</b> <span class="nm-imp-sub">PC 마다 처음 한 번</span></div>
            <div id="nasLink"></div>
            <div class="nas-step"><b>3. NAS 에 저장</b> <span class="nm-imp-sub">고치거나 더하면 저절로</span></div>
            <div id="nasSaveBox"></div>`, [{ label: '닫기' }]);
        const alive = () => w.isConnected;
        const draw = () => {
            if (!alive()) { document.removeEventListener('nas-change', draw); return; }
            Object.keys(K).forEach((k) => {
                const s = status(k), el = w.querySelector(`[data-st="${k}"]`), ix = IX[k];
                el.className = 'nas-st ' + ST[s][1];
                el.textContent = s === 'ready' ? (busy[k] && !ix ? '읽는 중…' : ix ? `사진 ${ix.n.toLocaleString()}장${ix.docs.length ? ` · 파일 ${ix.docs.length}` : ''}` : ST[s][0]) : ST[s][0];
                el.title = s === 'error' ? IX[k].err : '';
            });
            const box = $('nasLink'), s0 = Object.keys(K).map((k) => [k, status(k)]), sep = Object.keys(K).filter((k) => keyOf(k) !== 'root');
            const needRoot = sep.length < Object.keys(K).length;
            const row = (key, addr, nm) => { const h = H[key], ok = h && perm[key] === 'granted'; return `<div class="nas-link"><span>${nm ? `<b>${esc(nm)}</b> ` : ''}${h ? `<i class="fa-solid ${ok ? 'fa-circle-check' : 'fa-lock'}"></i> ${esc(h.name)}` : '아직 연결하지 않았습니다'}</span>
                ${h && !ok ? `<button type="button" class="svm-btn primary" data-allow="${key}">폴더 열기 허용</button>` : ''}<button type="button" class="svm-btn ${h ? '' : 'primary'}" data-conn="${key}"><i class="fa-solid fa-folder-open"></i> ${h ? '다른 폴더' : '폴더 연결'}</button>
                ${addr && !ok ? `<div class="svm-note">창이 뜨면 위쪽 주소칸에 <code>${esc(addr)}</code> 를 넣고 Enter → [폴더 선택] <button type="button" class="nas-copy" data-copy="${esc(addr)}">주소 복사</button></div>` : ''}</div>`; };
            box.innerHTML = !can() ? '<div class="svm-note nm-imp-join warn">이 기기·브라우저에서는 폴더를 연결할 수 없습니다. PC 의 크롬이나 엣지에서 열어 주세요.</div>'
                : (needRoot ? row('root', cfg.root, sep.length ? '함께 쓰는 폴더' : '') : '') + sep.map((k) => row('k:' + k, dirOf(k), K[k].name)).join('')
                + (s0.some((x) => x[1] === 'error') ? `<div class="svm-note nm-imp-join warn">${s0.filter((x) => x[1] === 'error').map(([k]) => `${esc(K[k].name)}: ${esc(IX[k].err)}`).join('<br>')}<br>회사 네트워크에 연결됐는지, 폴더 이름이 맞는지 확인해 주세요.</div>` : '')
                + (s0.some((x) => x[1] === 'ready' || x[1] === 'error') ? '<div class="nas-act"><button type="button" class="svm-btn" id="nasScan"><i class="fa-solid fa-rotate"></i> 폴더 다시 읽기</button><button type="button" class="svm-btn" id="nasMove"><i class="fa-solid fa-right-left"></i> 클라우드 사진을 폴더로 옮기기</button></div>' : '');
            box.querySelectorAll('[data-conn]').forEach((b) => { b.onclick = () => connect(b.dataset.conn).then(readAll); });
            box.querySelectorAll('[data-allow]').forEach((b) => { b.onclick = async () => { await ask(b.dataset.allow); changed(); readAll(); }; });
            box.querySelectorAll('[data-copy]').forEach((b) => { b.onclick = () => navigator.clipboard.writeText(b.dataset.copy).then(() => { b.textContent = '복사했습니다'; }, () => prompt('주소를 복사하세요', b.dataset.copy)); });
            const sc = $('nasScan'); if (sc) sc.onclick = () => { memo.clear(); Object.keys(K).forEach((k) => { if (IX[k] && IX[k].err) { delete IX[k]; dirs.clear(); } }); Object.keys(K).filter((k) => status(k) === 'ready').forEach((k) => rescan(k).then(draw)); draw(); };
            if (window.NasFiles) window.NasFiles.drawSetup($('nasSaveBox'), adm);
            const mv = $('nasMove'); if (mv) mv.onclick = () => window.NetManage.openMovePhotos();
        };
        const readAll = () => { Object.keys(K).filter((k) => status(k) === 'ready').forEach((k) => index(k).then(draw)); draw(); };
        document.addEventListener('nas-change', draw);
        const drawS = () => { if (!alive()) document.removeEventListener('nas-save-change', drawS); else if (window.NasFiles) window.NasFiles.drawSetup($('nasSaveBox'), adm); };
        document.addEventListener('nas-save-change', drawS);
        (started || Promise.resolve()).then(readAll);
        draw();
        const sv = $('nasSave');
        if (sv) sv.onclick = async () => {
            const u = {}, now = new Date().toISOString(), m = me();
            const root = $('nasRoot').value.trim().replace(/[\\/]+$/, '');
            if (adm) u[PATH + '/root'] = root;
            Object.keys(K).forEach((k) => {
                if (!isOwner(k)) return;
                let d = w.querySelector(`[data-dir="${k}"]`).value.trim().replace(/[\\/]+$/, '');
                if (root && norm(d).startsWith(norm(root) + '\\')) d = d.slice(root.length + 1);      // 전체 주소로 적은 것
                u[`${PATH}/k/${k}/dir`] = d;
                if (!adm) return;
                u[`${PATH}/k/${k}/who`] = w.querySelector(`[data-who="${k}"]`).value.trim();
            });
            u[PATH + '/at'] = now; u[PATH + '/by'] = (m && m.name) || localStorage.getItem('last_surveyor_name') || '';
            sv.disabled = true; $('nasMsg').textContent = '저장 중…';
            try {
                if (!db()) throw new Error('클라우드 연결 없음');
                await late(db().ref().update(u), 10000);
                $('nasMsg').textContent = '저장했습니다. 다른 직원 화면에도 바로 보입니다.';
            } catch (e) { $('nasMsg').textContent = '저장하지 못했습니다: ' + ((e && e.message) || e); }
            sv.disabled = false;
        };
    }

    window.NasPhotos = {
        load, status, why, connect, open, index, check, url, pick, allowWrite, save, openSetup, isOwner, rescan, writable, canEdit, read, write, file: fileAt, list: (k) => (IX[k] && !IX[k].err ? IX[k] : null), lookup: (k, n) => (IX[k] ? lookup(IX[k], n) : []), db, PATH, DEV,
        can, cfg: () => cfg, sync: (k) => sync[k] || null, who: (k) => (cfg.k[k] || {}).who || '', count: (k) => (IX[k] && !IX[k].err ? IX[k].n : null),
        folderName: (k) => dirOf(k) || (H.root ? H.root.name : ''),
        _reset: () => { started = null; Object.keys(H).forEach((k) => delete H[k]); Object.keys(IX).forEach((k) => delete IX[k]); dirs.clear(); memo.clear(); }
    };
})();
