/**
 * NAS 저장 · 자료 찾기 (2026-12-28 사용자 요청: SHP·사진을 NAS 에 두고 다른 PC 에서도 보기, 고치거나 더한 것도 NAS 에, 찾아서 출력·PDF)
 *  1) 저장: 관망관리 기록이 바뀌면 레이어 폴더의 '프로그램 저장' 에 SHP 와 클라우드 사진을 씀
 *     - NAS 를 연결했고 관망관리 수정 권한이 있는 PC 가 함(관망관리 자료를 받은 뒤, 마지막 변경 8초 뒤). 휴대폰에서 고친 것은 그런 PC 가 5.관망관리를 열 때
 *     - 기준 = NAS 의 '프로그램 저장/저장정보.json' {sig(기록 전체의 지문), files(쓴 파일의 지문), ph(사진마다 쓴 이름)}
 *     - 두 PC 가 함께 쓰지 않게 클라우드 {nas}/busy/{레이어} 로 차례를 잡음(3분), 마지막 저장 = {nas}/sync/{레이어}
 *     - '프로그램 저장' 밖의 파일은 건드리지 않음. 안의 SHP 를 누가 고쳤으면 '직접 고친 파일/날짜' 로 옮겨 두고 새로 씀. 사진은 지우거나 덮지 않음
 *     - 기록이 0건이면 쓰지 않음(모두 지운 뒤에도 마지막 SHP 가 남게)
 *  2) 자료 찾기: 기록(클라우드) · 사진 · 파일(NAS 목록) → 대장·사진 출력/PDF, SHP 지도에서 보기, 파일 열기
 */
(function () {
    'use strict';
    const DIR = '프로그램 저장', STATE = DIR + '/저장정보.json';
    const $ = (id) => document.getElementById(id);
    const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const NP = () => window.NasPhotos, NM = () => window.NetManage, B = () => window.NetManage._nas;
    const KS = () => Object.keys(NM().KINDS), nameOf = (k) => NM().KINDS[k].name;
    const base = (p) => String(p).split('/').pop();
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const idle = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 1500 }) : setTimeout(r, 30)));
    // 53비트 지문 (글자 또는 바이트)
    function hash(x) {
        let a = 0xdeadbeef, b = 0x41c6ce57;
        const s = typeof x === 'string', n = x.length;
        for (let i = 0; i < n; i++) { const c = s ? x.charCodeAt(i) : x[i]; a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
        a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
        return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) + '.' + n;
    }

    // ───────────────────────── 1) NAS 에 저장 ─────────────────────────
    const ME = Math.random().toString(36).slice(2), LEASE = 180000, RETRY = 300000;
    const S = {};                               // 이 PC 의 상태 {레이어: {run, msg, err, done}}
    let timer = 0, running = false, again = 0;           // again: 저장하는 동안 또 부름 (1 보통 · 2 [지금 저장])
    const show = () => { document.dispatchEvent(new CustomEvent('nas-save-change')); const el = $('nmNasSt'); if (el) el.innerHTML = lineText(); };
    const myName = () => { const A = window.Access, m = A && A.me ? A.me() : null; return (m && m.name) || localStorage.getItem('last_surveyor_name') || ''; };
    const why = (e) => {
        const n = (e && e.name) || '';
        if (n === 'NotAllowedError') return 'NAS 에 쓸 수 없습니다. NAS 폴더가 [읽기 쓰기] 인지 확인해 주세요.';
        if (/NoModificationAllowed|InvalidState|InvalidModification|AbortError/.test(n)) return '파일을 바꾸지 못했습니다. QGIS·엑셀에서 열어 두었으면 닫아 주세요.';
        return (e && e.message) || String(e);
    };
    const marker = (r) => [r.ph.b || 0, r.ph.a || 0, r.ph.s || 0, r.ph.t || ''].join('.');

    async function lease(k) {
        const db = NP().db();
        if (!db) return true;
        try {
            const r = await Promise.race([db.ref(`${NP().PATH}/busy/${k}`).transaction((v) => (v && v.id !== ME && v.until > Date.now() ? undefined : { id: ME, until: Date.now() + LEASE })), sleep(10000).then(() => null)]);
            const v = r && r.snapshot && r.snapshot.val();
            return !!(r && r.committed && v && v.id === ME);
        } catch (e) { return false; }
    }
    const free = async (k) => { const db = NP().db(); if (db) try { await Promise.race([db.ref(`${NP().PATH}/busy/${k}`).set(null), sleep(5000)]); } catch (e) {} };

    /** 한 레이어 저장. 'same' 이미 같음 · 'ok' 저장함 · 'busy' 다른 PC 가 저장 중 · 'none' 기록 없음 */
    async function saveLayer(k, force) {
        const K = NM().KINDS[k], N = NP(), b = B(), raw = b.raw(k);
        const live = Object.keys(raw).filter((id) => !raw[id].deleted);
        if (!live.length) return 'none';
        await idle();
        const sig = hash('1' + JSON.stringify(raw));
        let st = null;
        const sb = await N.read(k, STATE);
        try { st = sb && JSON.parse(new TextDecoder().decode(sb)); } catch (e) {}
        if (st && st.sig === sig && !force) return 'same';
        st = st && st.files ? st : { files: {}, ph: {} };
        st.ph = st.ph || {};
        if (!await lease(k)) return 'busy';
        let held = Date.now();
        const keep = async () => { if (Date.now() - held > LEASE / 3) { held = Date.now(); if (!await lease(k)) throw new Error('다른 PC 가 저장하고 있습니다'); } };
        const enc = new TextEncoder(), putState = () => N.write(k, STATE, enc.encode(JSON.stringify(st)));
        try {
            // 사진: 클라우드에 있는 것 가운데 아직 안 옮겼거나 바뀐 것만
            const todo = live.map((id) => ({ id, ...raw[id] })).filter((r) => b.hasPh(r) && (!st.ph[r.id] || st.ph[r.id].m !== marker(r)));
            let n = 0, i = 0;
            const one = async () => {
                while (i < todo.length) {
                    const r = todo[i++], P = await b.loadPhotosStrict(r.id), out = {};
                    for (const s of ['b', 'a', 's']) for (let j = 0; j < P[s].length; j++) {
                        const m = /^data:image\/(\w+);base64,(.*)$/.exec(P[s][j]);
                        if (!m) continue;
                        const bin = atob(m[2]), u8 = new Uint8Array(bin.length);
                        for (let q = 0; q < bin.length; q++) u8[q] = bin.charCodeAt(q);
                        (out[s] = out[s] || []).push(await N.save(k, b.photoPath(k, r, s, j, m[1]), u8));
                    }
                    st.ph[r.id] = { m: marker(r), p: out };
                    S[k].msg = `사진 저장 중 ${++n}/${todo.length}건`; show();
                    if (n % 40 === 0) { await putState(); await keep(); }
                }
            };
            await Promise.all([one(), one()]);
            if (todo.length) await putState();
            // SHP
            S[k].msg = 'SHP 저장 중'; show();
            const names = new Map();
            live.forEach((id) => { const x = st.ph[id]; if (x && b.hasPh(raw[id])) names.set(id, Object.fromEntries(['b', 'a', 's'].map((s) => [s, (x.p[s] || []).map(base)]))); });
            const files = [];
            for (const gt of ['pt', 'ln']) {
                const fn = K.bothGeom || gt !== K.geom ? `${K.name}_${gt === 'ln' ? '선' : '점'}` : K.name, list = b.shpRecords(k, gt, false);
                if (!list.length && !st.files[fn + '.dbf']) continue;           // 지금은 없지만 전에 쓴 적이 있으면 빈 SHP 로 맞춤
                await idle();
                const L = b.shpLayer(k, gt, list, names, fn), g = window.ShpExport.buildShp(L);
                // 엑셀·QGIS 가 가장 자주 붙잡는 dbf 를 먼저: 막히면 아무것도 바뀌지 않음
                files.push([fn + '.dbf', window.ShpExport.buildDbf(L)], [fn + '.shp', g.shp], [fn + '.shx', g.shx], [fn + '.prj', enc.encode(window.ShpExport.PRJ_5187)], [fn + '.cpg', enc.encode('EUC-KR')]);
            }
            const now = new Date(), old = {}, own = [];
            for (const f of files) {
                f[1] = f[1] instanceof Uint8Array ? f[1] : new Uint8Array(f[1].buffer || f[1]);
                old[f[0]] = await N.read(k, `${DIR}/${f[0]}`);
                if (old[f[0]] && hash(old[f[0]]) !== st.files[f[0]] && hash(old[f[0]]) !== hash(f[1])) own.push(f[0]);
            }
            if (own.some((f) => /\.(dbf|shp)$/.test(f))) {      // 누가 NAS 에서 직접 고친 SHP → 따로 남겨 둠
                const d = `${DIR}/직접 고친 파일/${new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace('T', ' ').replace(':', '')}`;
                for (const f of files) if (old[f[0]]) await N.write(k, `${d}/${f[0]}`, old[f[0]]);
                S[k].own = d;
            }
            await keep();
            const wrote = [];
            try {
                for (const [f, u] of files) { if (old[f] && hash(old[f]) === hash(u)) { st.files[f] = hash(u); continue; } await N.write(k, `${DIR}/${f}`, u); wrote.push(f); st.files[f] = hash(u); }
            } catch (e) {      // 중간에 막히면 앞서 쓴 것을 되돌려 짝이 어긋나지 않게
                for (const f of wrote) if (old[f]) try { await N.write(k, `${DIR}/${f}`, old[f]); st.files[f] = hash(old[f]); } catch (x) {}
                throw e;
            }
            if (!await N.read(k, `${DIR}/읽어보기.txt`)) await N.write(k, `${DIR}/읽어보기.txt`, enc.encode(`\uFEFF이 폴더는 김해시 관망관리 프로그램이 저장하는 곳입니다.\r\n\r\n· ${K.name} SHP: 프로그램에서 기록을 고치거나 더하면 새로 저장됩니다. (EPSG:5187, 글자 EUC-KR)\r\n· 사진: 프로그램에서 올린 사진의 사본입니다.\r\n· 여기 SHP 를 직접 고쳐도 프로그램에는 들어가지 않습니다. 고친 SHP 는 5.관망관리 [가져오기]로 넣어 주세요.\r\n· 저장정보.json 은 지우지 마세요.\r\n`));
            Object.assign(st, { sig, at: now.toISOString(), by: myName(), n: live.length });
            await putState();
            const db = NP().db();
            if (db) try { await Promise.race([db.ref(`${N.PATH}/sync/${k}`).set({ at: st.at, by: st.by, n: st.n }), sleep(8000)]); } catch (e) {}
            return 'ok';
        } finally { await free(k); }
    }
    const canSave = (k) => !!(NP() && NM() && B().ready() && NP().writable(k) && NP().cfg().auto !== false);
    async function runAll(force) {
        if (running) { again = Math.max(again, force ? 2 : 1); return; }
        if (!NM() || !NP()) return;
        running = true;
        let wait = 0;
        try {
            for (const k of KS()) {
                if (!canSave(k) && !(force && B().ready() && NP().writable(k))) continue;
                if (B().busy()) { wait = 8000; continue; }                 // 가져오기·인쇄 중
                S[k] = { run: true, msg: '확인 중' }; show();
                try {
                    const r = await saveLayer(k, force);
                    S[k] = { ok: r, own: S[k].own };
                    if (r === 'busy') wait = 60000;
                } catch (e) { console.warn('[NAS 저장] ' + k + ':', e); S[k] = { err: why(e) }; wait = RETRY; }
                show();
            }
        } finally { running = false; }
        if (again) { const f = again === 2; again = 0; if (f) setTimeout(() => runAll(true), 50); else kick(); } else if (wait) kick(wait);
    }
    function kick(ms) { clearTimeout(timer); timer = setTimeout(() => runAll(), ms || window.__nasWait || 8000); }
    document.addEventListener('nm-data', () => kick());
    document.addEventListener('nas-change', () => { if (!running && KS().some((k) => canSave(k) && !(S[k] && (S[k].ok || S[k].err)))) kick(1500); });

    const when = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    function lineText(kk) {
        const k = kk || (NM().KINDS[NM().activeLayer()] ? NM().activeLayer() : 'leak'), s = S[k] || {}, y = NP() && NP().sync(k);
        if (s.run) return `<i class="fa-solid fa-rotate fa-spin"></i> NAS 에 ${esc(s.msg)}`;
        if (s.err) return `<span class="nf-err" title="${esc(s.err)}"><i class="fa-solid fa-triangle-exclamation"></i> NAS 저장 못 함: ${esc(s.err)}</span>`;
        return y && y.at ? `NAS 저장 ${when(y.at)} · ${y.n}건${y.by ? ` · ${esc(y.by)}` : ''}` : 'NAS 에 저장한 적 없음';
    }
    /** 관망관리 왼쪽 창에 들어가는 줄 */
    const panelHtml = () => `<div class="nf-line"><button type="button" class="nm-nas-line" id="nmFind"><i class="fa-solid fa-magnifying-glass"></i> 자료 찾기 · 출력</button><div class="nf-st" id="nmNasSt">${lineText()}</div></div>`;
    /** NAS 폴더 창의 3번 칸 */
    function drawSetup(box, adm) {
        if (!box) return;
        const N = NP(), on = N.cfg().auto !== false, ok = KS().filter((k) => N.writable(k)), ro = KS().filter((k) => N.status(k) === 'ready' && !N.writable(k));
        box.innerHTML = `<div class="svm-note">각 레이어 폴더의 <b>'${DIR}'</b>에 SHP 와 사진을 저장합니다. 직접 넣어 둔 파일은 바꾸지 않습니다. 휴대폰에서 고친 것은 NAS 를 연결한 PC 에서 5.관망관리를 열 때 저장됩니다.</div>
            ${adm ? `<label class="nm-imp-chk"><input type="checkbox" id="nfAuto" ${on ? 'checked' : ''}> 고치거나 더하면 저절로 저장 (모든 PC)</label>` : on ? '' : '<div class="svm-note">관리자가 자동 저장을 꺼 두었습니다.</div>'}
            <div class="nf-sts">${KS().map((k) => `<div><b>${esc(nameOf(k))}</b> <span>${lineText(k)}</span></div>`).join('')}</div>
            ${ro.length ? `<div class="svm-note nm-imp-join warn">${N.canEdit() ? '이 PC 에서는 폴더를 읽기만 하도록 허용했습니다. <button type="button" class="nas-copy" id="nfWrite">저장도 허용</button>' : '관망관리 수정 권한이 없어 이 PC 에서는 보기만 합니다.'}</div>` : ''}
            ${ok.length ? `<div class="nas-act"><button type="button" class="svm-btn" id="nfNow" ${running ? 'disabled' : ''}><i class="fa-solid fa-floppy-disk"></i> 지금 저장</button></div>` : ''}`;
        const w = $('nfWrite'); if (w) w.onclick = async () => { await N.allowWrite(ro[0]); drawSetup(box, adm); kick(500); };
        const n = $('nfNow'); if (n) n.onclick = async () => { n.disabled = true; NM().load(); await NM().need(15000); runAll(true); };
        const a = $('nfAuto'); if (a) a.onchange = async () => { try { await N.db().ref(N.PATH + '/auto').set(a.checked); } catch (e) { a.checked = !a.checked; alert('저장하지 못했습니다.'); } };
    }

    // ───────────────────────── 2) 자료 찾기 ─────────────────────────
    const nz = (s) => String(s || '').normalize('NFC').toLowerCase().replace(/\s+/g, '');
    const stem = (p) => nz(base(p)).replace(/\.[a-z0-9]+$/, '');
    const Q = { t: 'rec', q: '', k: '', y: '', n: 100, rec: new Set(), pho: new Set(), per: 4 };
    let D = null;                              // 찾을 자료 {rec, pho, doc}
    function gather() {
        const N = NP(), rec = [], pho = [], doc = [], own = new Map(), byNo = new Map();
        KS().forEach((k) => {
            NM().records(k).forEach((r) => {
                const f = r.f || {}, st = B().statusName(k, r), d = String(f.date || r.createdAt || '').slice(0, 10);
                const x = { k, r, id: r.id, d, y: d.slice(0, 4), st, key: k + '|' + r.id, tx: nz([nameOf(k), r.no, st, d, d.replace(/-/g, ''), r.ref && r.ref.code, ...Object.values(f)].join(' ')) };
                rec.push(x);
                byNo.set(k + '|' + nz(String(r.no || r.id).replace(/[\\/:*?"<>|]/g, '_')), x);
                ['b', 'a', 's'].forEach((s) => B().pfOf(r, s).forEach((n) => { if (n) own.set(k + '|' + stem(/\.\w{3,4}$/.test(n) ? n : n + '.jpg'), x); }));
            });
            const ix = N && N.status(k) === 'ready' ? N.list(k) : null;
            if (!ix) return;
            ix.paths.forEach((p) => {
                const sm = stem(p), o = own.get(k + '|' + sm) || byNo.get(k + '|' + sm.replace(/_[^_]*(_\d+)?$/, '')), y = (/(?:^|\D)(20\d\d)(?:\D|$)/.exec(p) || [])[1];
                pho.push({ k, p, o, y: o ? o.y : y || '', key: k + '|' + p, tx: nz(nameOf(k) + ' ' + p) + (o ? ' ' + o.tx : '') });
            });
            // SHP 는 한 줄로 (dbf·shx·prj·cpg 는 묶음)
            const shp = new Set(ix.docs.filter((p) => /\.shp$/i.test(p)).map((p) => p.replace(/\.shp$/i, '').toLowerCase()));
            ix.docs.forEach((p) => { if (/\.(shx|dbf|prj|cpg)$/i.test(p) && shp.has(p.replace(/\.\w+$/, '').toLowerCase())) return; if (p === DIR + '/읽어보기.txt') return; doc.push({ k, p, key: k + '|' + p, tx: nz(nameOf(k) + ' ' + p) }); });
        });
        rec.sort((a, b) => b.d.localeCompare(a.d) || String(b.r.no).localeCompare(String(a.r.no), 'ko', { numeric: true }));
        pho.sort((a, b) => b.y.localeCompare(a.y) || a.p.localeCompare(b.p, 'ko', { numeric: true }));
        D = { rec, pho, doc };
    }
    const hits = (t) => { const ws = Q.q.trim().split(/\s+/).map(nz).filter(Boolean); return D[t].filter((x) => (!Q.k || x.k === Q.k) && (!Q.y || t === 'doc' || x.y === Q.y) && ws.every((w) => x.tx.includes(w))); };
    const NEED = { off: 'NAS 사진·파일은 회사 PC 의 크롬·엣지에서 볼 수 있습니다.', none: 'NAS 폴더를 연결하면 사진과 파일도 찾습니다.', prompt: 'NAS 폴더를 열면 사진과 파일도 찾습니다.', error: 'NAS 에 연결되지 않습니다. 회사 네트워크인지 확인해 주세요.' };

    async function openSearch(tab) {
        if (tab) Q.t = tab;
        NM().load(); if (NP()) NP().load();
        const w = NM().ui.modal('자료 찾기 · 출력', `
            <div class="nf-bar"><input type="search" class="svm-input" id="nfQ" placeholder="번호·블록·주소·날짜·사진 이름·파일 이름" value="${esc(Q.q)}" autocomplete="off">
                <select class="svm-input" id="nfK"><option value="">모든 레이어</option>${KS().map((k) => `<option value="${k}" ${k === Q.k ? 'selected' : ''}>${esc(nameOf(k))}</option>`).join('')}</select>
                <select class="svm-input" id="nfY"></select></div>
            <div class="nf-tabs" id="nfT"></div><div id="nfNeed"></div><div class="nf-act" id="nfA"></div><div class="nf-body" id="nfB"></div>`, [{ label: '닫기' }]);
        w.querySelector('.svm-card').classList.add('nf-card');
        let io = null;
        const ready = () => KS().filter((k) => NP() && NP().status(k) === 'ready');
        const need = () => {
            const bad = NP() ? KS().map((k) => NP().status(k)).find((s) => s !== 'ready') : 'off';
            $('nfNeed').innerHTML = !bad ? '' : `<div class="nm-nas-bar">${NEED[bad]} ${bad === 'off' ? '' : `<button type="button" class="svm-btn primary" id="nfOpen">${bad === 'none' ? 'NAS 폴더 연결' : bad === 'prompt' ? 'NAS 폴더 열기' : '다시 연결'}</button>`}</div>`;
            const o = $('nfOpen'); if (o) o.onclick = async () => { const k = KS().find((x) => NP().status(x) !== 'ready'); if (NP().status(k) === 'none') { NP().openSetup(); return; } await NP().open(k); read(); };
        };
        const thumbs = () => {
            if (io) io.disconnect();
            io = new IntersectionObserver((es) => es.forEach((e) => {
                if (!e.isIntersecting) return;
                io.unobserve(e.target);
                const x = e.target._x;
                NP().url(x.k, x.p, 320).then((u) => { if (e.target.isConnected) e.target.querySelector('i').outerHTML = u ? `<img src="${u}" alt="">` : '<i class="nf-no">읽지 못함</i>'; });
            }), { root: $('nfB'), rootMargin: '200px' });
            w.querySelectorAll('.nf-ph').forEach((el) => io.observe(el));
        };
        const draw = () => {
            if (!w.isConnected) return;
            const H = { rec: hits('rec'), pho: hits('pho'), doc: hits('doc') }, l = H[Q.t], cut = l.slice(0, Q.n), sel = Q[Q.t];
            $('nfT').innerHTML = [['rec', '기록'], ['pho', '사진'], ['doc', '파일']].map(([t, n]) => `<button type="button" data-t="${t}" class="${t === Q.t ? 'on' : ''}">${n} <b>${H[t].length.toLocaleString()}</b></button>`).join('');
            $('nfT').querySelectorAll('button').forEach((b) => { b.onclick = () => { Q.t = b.dataset.t; Q.n = 100; draw(); }; });
            const B0 = $('nfB');
            if (!cut.length) B0.innerHTML = `<div class="nf-none">${Q.t !== 'rec' && !ready().length ? 'NAS 를 연결하면 나옵니다.' : '맞는 자료가 없습니다.'}</div>`;
            else if (Q.t === 'rec') B0.innerHTML = `<table class="nf-tbl"><thead><tr><th><input type="checkbox" id="nfAll" title="찾은 것 모두"></th><th>번호</th><th>날짜</th><th>블록</th><th>위치</th><th>상태</th><th>사진</th></tr></thead><tbody>${cut.map((x, i) => { const f = x.r.f || {}, p = x.r.ph || {}; return `<tr data-i="${i}"><td><input type="checkbox" ${sel.has(x.key) ? 'checked' : ''}></td><td><span class="nm-dot" style="background:${NM().KINDS[x.k].color}" title="${esc(nameOf(x.k))}"></span> ${esc(x.r.no)}${f.sno ? ` <small>${esc(f.sno)}번</small>` : ''}</td><td>${esc(x.d)}</td><td>${esc(f.blk)}</td><td>${esc(f.addr)}</td><td>${esc(x.st)}</td><td>${(p.b || 0) + (p.a || 0) + (p.s || 0) + ['b', 'a', 's'].reduce((n, s) => n + B().pfOf(x.r, s).filter(Boolean).length, 0) || ''}</td></tr>`; }).join('')}</tbody></table>`;
            else if (Q.t === 'pho') B0.innerHTML = `<div class="nf-grid">${cut.map((x, i) => `<label class="nf-ph ${sel.has(x.key) ? 'on' : ''}" data-i="${i}" title="${esc(x.p)}"><input type="checkbox" ${sel.has(x.key) ? 'checked' : ''}><i class="fa-regular fa-image"></i><span>${esc(base(x.p))}<small>${esc(x.o ? [x.o.r.no, (x.o.r.f || {}).blk].filter(Boolean).join(' · ') : nameOf(x.k))}</small></span><button type="button" title="크게 보기"><b class="fa-solid fa-up-right-and-down-left-from-center"></b></button></label>`).join('')}</div>`;
            else B0.innerHTML = cut.map((x, i) => { const e = (/\.(\w+)$/.exec(x.p) || [])[1].toLowerCase(); return `<div class="nf-doc" data-i="${i}"><b class="nf-ext ${e}">${esc(e.toUpperCase())}</b><span>${esc(base(x.p))}<small>${esc(nameOf(x.k))}${x.p.includes('/') ? ' / ' + esc(x.p.slice(0, x.p.lastIndexOf('/'))) : ''}</small></span>${e === 'shp' ? '<button type="button" class="svm-btn" data-d="map">지도에서 보기</button>' : e === 'pdf' ? '<button type="button" class="svm-btn" data-d="pdf">열기·인쇄</button>' : ''}${/^(shp|xlsx|xlsm|xls|csv|zip)$/.test(e) && NP().canEdit() ? '<button type="button" class="svm-btn" data-d="imp">가져오기</button>' : ''}<button type="button" class="svm-btn" data-d="get">받기</button></div>`; }).join('');
            if (l.length > cut.length) { B0.insertAdjacentHTML('beforeend', `<button type="button" class="svm-btn nf-more">더 보기 (${(l.length - cut.length).toLocaleString()})</button>`); B0.querySelector('.nf-more').onclick = () => { const y = B0.scrollTop; Q.n += 200; draw(); B0.scrollTop = y; }; }
            B0.querySelectorAll('tr[data-i]').forEach((tr) => { const x = cut[+tr.dataset.i], c = tr.querySelector('input'); c.onchange = () => { c.checked ? sel.add(x.key) : sel.delete(x.key); act(l); }; tr.onclick = (e) => { if (e.target.closest('td') === tr.cells[0]) { if (e.target !== c) c.click(); return; } w.querySelector('.svm-x').click(); NM().openRecord(x.id, true); }; });
            B0.querySelectorAll('.nf-ph').forEach((el) => { const x = el._x = cut[+el.dataset.i], c = el.querySelector('input'); c.onchange = () => { c.checked ? sel.add(x.key) : sel.delete(x.key); el.classList.toggle('on', c.checked); act(l); }; el.querySelector('button').onclick = (e) => { e.preventDefault(); big(x); }; });
            B0.querySelectorAll('.nf-doc button').forEach((b) => { b.onclick = () => docAct(b, cut[+b.parentNode.dataset.i], w); });
            const all = $('nfAll'); if (all) { all.checked = l.every((x) => sel.has(x.key)); all.onchange = () => { l.forEach((x) => (all.checked ? sel.add(x.key) : sel.delete(x.key))); draw(); }; }
            if (Q.t === 'pho') thumbs();
            act(l);
        };
        // 고른 것 위 단추 줄 (고른 것은 찾는 말을 바꿔도 남음)
        const act = (l) => {
            const A = $('nfA'), t = Q.t;
            if (t === 'doc') { A.innerHTML = '<span class="nm-imp-sub">엑셀·한글 파일은 [받기]로 받은 뒤 그 프로그램에서 인쇄합니다.</span>'; return; }
            const pick = D[t].filter((x) => Q[t].has(x.key)), n = pick.length, dis = n ? '' : 'disabled';
            A.innerHTML = `<span>고른 것 <b>${n.toLocaleString()}</b>${t === 'rec' ? '건' : '장'}</span>${n ? '<button type="button" class="nas-copy" data-a="clr">모두 풀기</button>' : ''}${t === 'pho' && l.length ? `<button type="button" class="nas-copy" data-a="all">찾은 ${l.length.toLocaleString()}장 모두</button>` : ''}
                ${t === 'pho' || n ? `<label>사진 한 쪽에 <select id="nfPer">${[1, 2, 4, 6].map((v) => `<option ${v === Q.per ? 'selected' : ''}>${v}</option>`).join('')}</select>장</label>` : ''}<span class="nf-gap"></span>
                ${t === 'rec' ? `<button type="button" class="svm-btn primary" data-a="led" ${dis}><i class="fa-solid fa-print"></i> 대장 출력</button><button type="button" class="svm-btn" data-a="ledpdf" ${dis}><i class="fa-solid fa-file-pdf"></i> 대장 PDF</button>` : ''}
                <button type="button" class="svm-btn ${t === 'pho' ? 'primary' : ''}" data-a="pho" ${dis}><i class="fa-solid fa-image"></i> 사진 출력</button><button type="button" class="svm-btn" data-a="phopdf" ${dis}><i class="fa-solid fa-file-pdf"></i> 사진 PDF</button>
                ${t === 'pho' ? `<button type="button" class="svm-btn" data-a="get" ${dis}><i class="fa-solid fa-download"></i> 받기</button>` : ''}<div class="nf-msg" id="nfMsg"></div>`;
            const per = $('nfPer'); if (per) per.onchange = () => { Q.per = +per.value; };
            A.querySelectorAll('[data-a]').forEach((b) => { b.onclick = async () => {
                const a = b.dataset.a;
                if (a === 'clr') { Q[t].clear(); draw(); return; }
                if (a === 'all') { l.forEach((x) => Q[t].add(x.key)); draw(); return; }
                if (n > 150 && !confirm(`${n.toLocaleString()}${t === 'rec' ? '건' : '장'}을 한꺼번에 만들면 오래 걸리거나 멈출 수 있습니다. 계속할까요?`)) return;
                const say = (m) => { const e = $('nfMsg'); if (e) e.innerHTML = m; };
                A.querySelectorAll('button').forEach((x) => { x.disabled = true; });
                let ok = false;
                try {
                    if (/^led/.test(a)) { const o = {}; pick.forEach((x) => { (o[x.k] = o[x.k] || []).push(x.id); }); ok = await B().printIds(o, n === 1 ? `${nameOf(pick[0].k)} 대장_${pick[0].r.no}` : `관망관리 대장 ${n}건_${B().today()}`, (d, m) => say(`준비 중… ${d}/${m}`)); }
                    else if (a === 'get') ok = await getPhotos(pick, say);
                    else ok = await printPhotos(t === 'rec' ? await recPhotos(pick, say) : pick, say);
                } catch (e) { console.warn('[자료 찾기]', e); alert('만들지 못했습니다: ' + why(e)); }
                act(l);
                if (ok && /pdf$/.test(a)) say('인쇄 창의 <b>대상(프린터)</b>에서 <b>\'PDF로 저장\'</b>을 고른 뒤 [저장]을 누르세요. 저장할 곳을 NAS 로 고를 수도 있습니다.');
            }; });
        };
        const years = () => { const ys = [...new Set([...D.rec, ...D.pho].map((x) => x.y).filter((y) => /^20\d\d$/.test(y)))].sort().reverse(); $('nfY').innerHTML = '<option value="">모든 연도</option>' + ys.map((y) => `<option ${y === Q.y ? 'selected' : ''}>${y}</option>`).join(''); if (!ys.includes(Q.y)) Q.y = ''; };
        const fresh = () => { if (!w.isConnected) return; gather(); years(); need(); draw(); };
        const read = async () => { fresh(); await Promise.all(ready().map((k) => NP().index(k))); fresh();
            ready().forEach((k) => { const ix = NP().list(k); if (ix && Date.now() - ix.at > 20000) NP().rescan(k); });      // 그새 넣은 파일 (달라지면 nas-change 로 다시 그림)
        };
        let t0 = 0;
        $('nfQ').oninput = () => { clearTimeout(t0); t0 = setTimeout(() => { Q.q = $('nfQ').value; Q.n = 100; draw(); }, 200); };
        $('nfK').onchange = () => { Q.k = $('nfK').value; Q.n = 100; draw(); };
        $('nfY').onchange = () => { Q.y = $('nfY').value; Q.n = 100; draw(); };
        let t1 = 0;
        const on = () => { if (!w.isConnected) { document.removeEventListener('nas-change', on); return; } clearTimeout(t1); t1 = setTimeout(fresh, 300); };
        document.addEventListener('nas-change', on);
        await NM().need(10000);
        if (!w.isConnected) return;
        await read();
        const q = $('nfQ'); if (q && !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)) q.focus();
    }

    // 사진 크게 보기
    async function big(x) {
        const el = document.createElement('div');
        el.className = 'nf-big';
        el.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
        const off = () => { el.remove(); document.removeEventListener('keydown', key, true); }, key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); off(); } };
        el.onclick = off; document.addEventListener('keydown', key, true);
        document.body.appendChild(el);
        const u = await NP().url(x.k, x.p, 1920);
        el.innerHTML = u ? `<img src="${u}" alt=""><span>${esc(x.p)}</span>` : '<span>사진을 읽지 못했습니다.</span>';
    }
    // 기록 → 그 기록의 사진들 (NAS + 클라우드)
    async function recPhotos(pick, say) {
        const out = [];
        for (let i = 0; i < pick.length; i++) {
            const x = pick[i], P = await B().photosOf({ ...x.r, kind: x.k }, pick.length > 30 ? 900 : 1400), sl = NM().KINDS[x.k].phSlots || [{ k: 'b', t: '보완전' }, { k: 'a', t: '보완후' }, { k: 's', t: '현장사진' }];
            say(`사진 읽는 중… ${i + 1}/${pick.length}건`);
            sl.forEach((s) => (P[s.k] || []).forEach((u) => { if (u) out.push({ u, o: x, cap: String(s.t).replace(/\(.*?\)/g, '').trim() }); }));
        }
        return out;
    }
    async function printPhotos(l, say) {
        const per = Q.per, px = l.length > 60 ? 900 : 1400, it = [];
        for (let i = 0; i < l.length; i += 3) {
            it.push(...await Promise.all(l.slice(i, i + 3).map(async (x) => ({ ...x, u: x.u || await NP().url(x.k, x.p, px) }))));
            say(`사진 준비 중… ${Math.min(i + 3, l.length)}/${l.length}장`);
        }
        const good = it.filter((x) => x.u);
        if (!good.length) { alert('출력할 사진이 없습니다.'); return false; }
        if (good.length < l.length && !confirm(`${l.length - good.length}장은 읽지 못했습니다. 나머지 ${good.length}장만 출력할까요?`)) return false;
        const cell = (x) => { const r = x.o && x.o.r, f = (r && r.f) || {}; return `<div class="c"><div class="i"><img src="${x.u}"></div><p><b>${esc(r ? r.no : base(x.p))}</b> ${esc([x.cap || (r ? base(x.p || '').replace(/\.\w+$/, '').replace(String(r.no) + '_', '') : ''), f.blk, f.addr, x.o && x.o.d].filter(Boolean).join(' · '))}</p></div>`; };
        let html = '';
        for (let i = 0; i < good.length; i += per) html += `<section class="p n${per}">${good.slice(i, i + per).map(cell).join('')}</section>`;
        NM().ui.print(`관망관리 사진 ${good.length}장_${B().today()}`, html, `
            @page{size:A4 portrait;margin:10mm} body{font-family:'Malgun Gothic',sans-serif;color:#000}
            .p,.c{box-sizing:border-box} .p{height:276mm;padding:0.4mm;display:grid;gap:5mm;page-break-after:always;overflow:hidden} .p:last-child{page-break-after:auto}
            .n1{grid-template:1fr/1fr} .n2{grid-template:repeat(2,minmax(0,1fr))/1fr} .n4{grid-template:repeat(2,minmax(0,1fr))/repeat(2,minmax(0,1fr))} .n6{grid-template:repeat(3,minmax(0,1fr))/repeat(2,minmax(0,1fr))}
            .c{display:flex;flex-direction:column;min-width:0;min-height:0;border:0.3mm solid #333} .i{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;padding:1.5mm}
            img{max-width:100%;max-height:100%;object-fit:contain} p{margin:0;padding:1.5mm 2mm;border-top:0.3mm solid #333;font-size:9pt;line-height:1.35}`);
        return true;
    }
    function saveBlob(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }
    async function getPhotos(l, say) {
        if (l.length === 1) { saveBlob(await NP().file(l[0].k, l[0].p), base(l[0].p)); return true; }
        const z = new JSZip(), used = new Set();
        for (let i = 0; i < l.length; i++) { let n = `${nameOf(l[i].k)}/${base(l[i].p)}`; if (used.has(n)) n = `${nameOf(l[i].k)}/${i + 1}_${base(l[i].p)}`; used.add(n); z.file(n, await (await NP().file(l[i].k, l[i].p)).arrayBuffer()); say(`읽는 중… ${i + 1}/${l.length}장`); }
        saveBlob(await z.generateAsync({ type: 'blob' }), `관망관리 사진 ${l.length}장_${B().today()}.zip`);
        return true;
    }

    // 파일 하나: 지도에서 보기 · 열기 · 가져오기 · 받기
    const setOf = (x) => { const s = x.p.replace(/\.\w+$/, '').toLowerCase(); return NP().list(x.k).docs.filter((p) => /\.(shp|shx|dbf|prj|cpg)$/i.test(p) && p.replace(/\.\w+$/, '').toLowerCase() === s); };
    async function docAct(b, x, w) {
        const d = b.dataset.d, old = b.textContent, shp = /\.shp$/i.test(x.p);
        b.disabled = true; b.textContent = '읽는 중…';
        try {
            const files = [];
            for (const p of shp ? setOf(x) : [x.p]) files.push(await NP().file(x.k, p));
            if (d === 'map') { const n = await showShp(files, base(x.p)); if (n) w.querySelector('.svm-x').click(); }
            else if (d === 'pdf') window.open(URL.createObjectURL(new Blob([await files[0].arrayBuffer()], { type: 'application/pdf' })), '_blank');
            else if (d === 'imp') { NM().openImport(x.k, files); return; }
            else if (shp) { const z = new JSZip(); for (const f of files) z.file(f.name, await f.arrayBuffer()); saveBlob(await z.generateAsync({ type: 'blob', compression: 'DEFLATE' }), base(x.p).replace(/\.shp$/i, '') + '.zip'); }
            else saveBlob(files[0], base(x.p));
        } catch (e) { console.warn('[자료 찾기] 파일', e); alert('파일을 읽지 못했습니다: ' + (e && e.name === 'NotFoundError' ? '그새 옮기거나 지운 파일입니다.' : why(e))); }
        if (b.isConnected) { b.disabled = false; b.textContent = old; }
    }

    // NAS 의 SHP 를 지도에 잠깐 겹쳐 보기 (저장하지 않음)
    let V = null;
    function hideShp() { if (!V) return; V.layer.remove(); V.box.remove(); V.host.removeEventListener('click', V.click, true); V = null; }
    async function showShp(files, name) {
        const T = (await NM().shpTables(files))[0], m = window.mapManager && window.mapManager.map;
        if (!T || !m) throw new Error('SHP 모양을 읽지 못했습니다');
        const last = T.headers.length - 1, its = T.rows.map((r) => ({ r, g: B().parseWkt(r[last]) })).filter((x) => x.g);
        if (!its.length) throw new Error('김해 근처의 위치가 있는 도형이 없습니다 (좌표계 .prj 파일을 확인해 주세요)');
        if (its.length > 30000 && !confirm(`도형이 ${its.length.toLocaleString()}개라 지도가 느려질 수 있습니다. 계속할까요?`)) return 0;
        hideShp();
        if (!m.getPane('nasShpPane')) { const p = m.createPane('nasShpPane', m._rotatePane || undefined); p.style.zIndex = 586; p.style.pointerEvents = 'none'; }
        const rd = L.canvas({ pane: 'nasShpPane', padding: 0.2 }), layer = L.layerGroup(), bb = L.latLngBounds([]);
        its.forEach((x) => {
            const o = { renderer: rd, pane: 'nasShpPane', interactive: false, color: '#EA580C', weight: x.g.t === 'pt' ? 2 : 4, fillColor: '#FDBA74', fillOpacity: 0.95, radius: 6 };
            x.c = x.g.t === 'pt' ? [[x.g.lat, x.g.lng]] : x.g.c;
            x.c.forEach((p) => bb.extend(p));
            (x.g.t === 'pt' ? L.circleMarker(x.c[0], o) : L.polyline(x.c, o)).addTo(layer);
        });
        layer.addTo(m);
        const host = m.getContainer(), box = document.createElement('div');
        box.className = 'nf-shp';
        box.innerHTML = `<span><b>${esc(name)}</b> ${its.length.toLocaleString()}개 <small>누르면 내용</small></span><button type="button">지우기</button><div></div>`;
        host.appendChild(box);
        L.DomEvent.disableClickPropagation(box); L.DomEvent.disableScrollPropagation(box);
        // 겹친 도형 가까이를 누르면 그 내용을 보이고, 관망도 시설 선택은 하지 않음
        const click = (e) => {
            if (e.target.closest('.nf-shp, .leaflet-control, .leaflet-popup') || (m.dragging && m.dragging.moved && m.dragging.moved())) return;
            const ll = m.mouseEventToLatLng(e), z = m.getZoom(), P = (c) => m.project(c, z), q = P([ll.lat, ll.lng]), pad = 12 / (256 * Math.pow(2, z)) * 360;
            let best = null, bd = 10;
            its.forEach((x) => {
                x.bb = x.bb || L.latLngBounds(x.c);
                if (ll.lat < x.bb.getSouth() - pad || ll.lat > x.bb.getNorth() + pad || ll.lng < x.bb.getWest() - pad || ll.lng > x.bb.getEast() + pad) return;
                const pts = x.c.map(P);
                for (let i = 0; i < pts.length; i++) { const d = i ? L.LineUtil.pointToSegmentDistance(q, pts[i - 1], pts[i]) : q.distanceTo(pts[0]); if (d < bd) { bd = d; best = x; } }
            });
            if (!best) return;
            e.stopPropagation(); e.preventDefault();
            box.lastElementChild.innerHTML = `<table>${T.headers.slice(0, last).map((h, i) => [h, best.r[i]]).filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([h, v]) => `<tr><th>${esc(h)}</th><td>${esc(v)}</td></tr>`).join('') || '<tr><td>적힌 내용이 없습니다</td></tr>'}</table>`;
        };
        host.addEventListener('click', click, true);
        V = { layer, box, host, click };
        box.querySelector('button').onclick = hideShp;
        NM().ui.fitVisible(bb.pad(0.1), 18);
        return its.length;
    }

    window.NasFiles = { openSearch, drawSetup, panelHtml, runAll, kick, hideShp, showShp, _S: S, _hash: hash };
})();
