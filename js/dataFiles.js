/**
 * 자료 파일(관망도·부과 자료 등)을 클라우드에서 받기 (2026-12-21 사용자 요청, 접근 관리 2단계)
 *
 *  지금까지 자료 파일은 공개 저장소(GitHub Pages)의 data/ 에 있어 주소만 알면 누구나 받을 수 있었음.
 *  → 관리자가 [자료 올리기]로 클라우드(Realtime Database)에 올려 두고, 로그인·허용된 사람만 받게 옮김.
 *
 *  받는 차례  DataFiles.get(이름) = fetch() 와 같은 Response
 *    ① 이 기기에 보관한 것(Cache Storage gimhae_datafiles_v1) ② 클라우드 (로그인·허용될 때까지 기다림, 로그인 창을 띄움)
 *    내 PC(localhost 등)에서 열면 ①과 ② 사이에 작업 폴더의 data/ 파일을 먼저 씀.
 *    공개 사이트(github.io)에는 자료 파일을 두지 않음 (2026-12-21 4단계) → SITE 가 false
 *  허용된 사람이 들어오면 뒤에서 클라우드 자료를 기기에 채워 두고(바뀐 것만), 다음에 열 때부터 ①을 씀.
 *  로그아웃하거나 명단에서 빠지면 기기에 보관한 것을 지움.
 *
 *  클라우드: waterManager/files(localhost 는 files_dev)/{이름 '.'→','}/{판}/{0,1,2…} = gzip 을 나눈 base64 토막
 *            waterManager/filesMeta(_dev)/{이름} = {name, ver, v, n, gz, raw, sha, gsha, at, by}
 *            토막을 모두 올리고 다시 받아 맞는지 본 뒤에야 filesMeta 를 바꿈 → 올리다 끊겨도 예전 판이 그대로 쓰임.
 *  시험용 가짜: window.__accessDb (js/access.js 와 같은 것)
 */
(function () {
    'use strict';

    // v = data/ 파일의 판(내용을 바꾸면 올림). 내 PC 에서 기기 보관과 다르면 data/ 파일을 먼저 씀
    const FILES = [
        { name: 'gimhae_gis_pack.json', label: '관망도 (관로·밸브·수용가·블록)', get url() { return window.__gisPackUrl || 'data/gimhae_gis_pack.json'; }, get v() { return (/[?&]v=([\w-]+)/.exec(window.__gisPackUrl || '') || [])[1] || ''; } },
        { name: 'consumer_charge_data.json', label: '수용가 부과 자료', url: 'data/consumer_charge_data.json', v: '20261120A' },
        { name: 'gis_attrs.json', label: '시설물 추가 속성', url: 'data/gis_attrs.json?v=20261230A', v: '20261230A' },
        { name: 'net_model.json', label: '관망해석 모델', url: 'data/net_model.json?v=20261203A', v: '20261203A', lazy: true },
        { name: 'consumer_elev.json', label: '수용가 표고', url: 'data/consumer_elev.json?v=20261217A', v: '20261217A' },
        { name: 'hydrant_elev.json', label: '소화전 표고', url: 'data/hydrant_elev.json?v=20261217A', v: '20261217A' },
        { name: 'supply_extra.json', label: '공급량 외부 자료', url: 'data/supply_extra.json?v=20261221A', v: '20261221A' },
        { name: 'prv_press.json', label: '감압밸브 수압', url: 'data/prv_press.json?v=20261202I', v: '20261202I' },
        { name: 'ref_tables.json', label: '유수율·목표유수율·계통도 기준', url: 'data/ref_tables.json?v=20261221A', v: '20261221A' },    // js/refData.js
        { name: 'survey_form.json', label: '노면음청조사 보고서 빈 양식', url: 'data/survey_form.json?v=20261225A', v: '20261225A', lazy: true },    // js/noiseSurvey.js
        // 원본 DBF 9개(김해(gis).zip 에서 .dbf 만, 약 6MB) → 3.관망도 '원본 DB 형식'·부과량 SHP 내보내기에서 고르지 않고 씀 (js/origExport.js, 2026-12-22 사용자 요청)
        //  만들기: data/gimhae_gis_extracted/김해(gis)/*.dbf 를 data/orig_dbf.zip 으로(작업 폴더). [파일 골라서 올리기]에서 김해(gis).zip 을 골라도 됨(.dbf 만 다시 묶음)
        { name: 'orig_dbf.zip', label: '원본 DB (DBF, 원본 형식 내보내기용)', url: 'data/orig_dbf.zip?v=20261222A', v: '20261222A', lazy: true, bin: true }
    ];
    const byName = (n) => FILES.find((f) => f.name === n);
    const DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const SITE = !(/\.github\.io$/i.test(location.hostname) || window.__noSiteData);      // data/ 파일이 함께 있는 곳인지
    const FB = 'waterManager/' + (DEV ? 'files_dev' : 'files'), MB = 'waterManager/' + (DEV ? 'filesMeta_dev' : 'filesMeta');
    const CHUNK = 600 * 1024;                 // 토막 하나(압축된 바이트). base64 로 약 0.8MB
    const FLAG = 'data_cloud_v1';             // '1' = 이 기기에 관망 자료를 보관해 둠 → index.html 이 사이트 파일을 미리 받지 않음
    const PRELOAD_WAIT = 8000;                // 첫 화면이 다 뜬 뒤에 기기 보관을 채움
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const keyOf = (n) => n.replace(/\./g, ',');
    const mb = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(b / 1024)) + 'KB');
    const setFlag = (on) => { try { if (on) localStorage.setItem(FLAG, '1'); else localStorage.removeItem(FLAG); } catch (e) {} };

    function db() {
        if (window.__accessDb) return window.__accessDb;
        try { if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) return firebase.database(); } catch (e) {}
        return null;
    }
    const limit = (p, ms, what) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error(what + ': 시간이 너무 오래 걸립니다')), ms); p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); }); });
    const readOnce = (p) => limit(db().ref(p).once('value'), 60000, '클라우드 읽기').then((s) => s.val());

    // ── 압축·글자 바꾸기 ──
    async function pako() {
        if (window.pako) return window.pako;
        await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/pako@2.1.0/dist/pako.min.js'; s.onload = res; s.onerror = () => rej(new Error('압축 도구를 불러오지 못했습니다')); document.head.appendChild(s); });
        return window.pako;
    }
    async function gzip(u8) {
        if (typeof CompressionStream === 'function') return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
        return (await pako()).gzip(u8);
    }
    async function gunzip(gz, ver) {   // → Response (x-ver = 클라우드의 판)
        const o = { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'x-ver': ver || '' } };
        if (typeof DecompressionStream === 'function') return new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip')), o);
        return new Response((await pako()).ungzip(gz), o);   // 오래된 아이폰(16.4 전)
    }
    async function sha(u8) {
        if (!(window.crypto && crypto.subtle)) return '';
        return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', u8))).slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    function toB64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
    function fromB64(t) { const s = atob(t), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }

    // ── 기기 보관 (Cache Storage: 푼 채로 두어 바로 꺼냄. IndexedDB 에 압축해 두면 푸는 동안 다른 계산과 겹쳐 가끔 1초 늦었음) ──
    //    index.html 맨 위에서도 이 보관함의 관망 자료를 미리 꺼냄(이름·주소를 바꾸면 거기도 함께)
    const BOX = 'gimhae_datafiles_v1' + (DEV ? '_dev' : ''), at = (n) => '/__datafiles/' + n;
    const box = () => (window.caches ? caches.open(BOX) : Promise.reject(new Error('보관함 없음')));
    const cacheGet = (n) => box().then((c) => c.match(at(n))).then((r) => (r ? { ver: r.headers.get('x-ver'), v: r.headers.get('x-v') || '', res: r } : null)).catch(() => null);
    async function cachePut(m, gz) {
        try {
            const b = await (await gunzip(gz)).blob();
            await (await box()).put(at(m.name), new Response(b, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'x-ver': m.ver, 'x-v': m.v || '' } }));
        } catch (e) { console.warn('[자료] 기기 보관 실패:', e && e.message); }
    }
    let cleared = false;
    async function clearCache() {
        if (cleared) return 0;
        cleared = true;
        setFlag(false);
        try { return window.caches && await caches.delete(BOX) ? 1 : 0; } catch (e) { return 0; }
    }

    // ── 나간 사람의 기기에서 클라우드 자료 사본 지우기 (2026-12-22) ──
    //    로그인 화면이 가려도 브라우저 안에 유수율·부과량·관망 수정 사본이 남아 있던 것. 다시 로그인하면 클라우드에서 새로 받음.
    //    화면 설정과 클라우드에 없는 것(수압분석에 올린 파일·일정표·현황도에 직접 적은 글)은 지우지 않음
    const LSX = DEV ? '_dev' : '';
    const LS_COPY = ['gis_edit_current_v1', 'gis_survey_edits_v1', 'gis_added_v1', 'gis_geom_edits_v1', 'gis_block_edits_v1', 'net_manage_v1', 'survey_targets_v1', 'survey_pressure_v1', 'supply_review_v1'].map((k) => k + LSX).concat('elev_cache_v1');
    const LS_WORK = ['gis_edit_local_history_v1', 'consumer_form_draft_v1'].map((k) => k + LSX);      // 아직 저장하지 않은 것
    const BIL = 'gimhae_billing_layer_v1' + LSX;
    const filledLs = (k) => { try { const v = localStorage.getItem(k); return !!v && v !== '{}' && v !== '[]' && v !== 'null'; } catch (e) { return false; } };
    // 기기 DB 안의 내용만 비움 (다른 화면이 열어 둔 채여도 됨, 없는 DB 는 만들지 않음). keys 가 없으면 모두
    async function idbClear(name, keys, onlyLook) {
        try {
            if (!window.indexedDB) return 0;
            if (indexedDB.databases && !(await indexedDB.databases()).some((d) => d.name === name)) return 0;
            return await new Promise((res) => {
                setTimeout(() => res(0), 4000);
                const q = indexedDB.open(name);
                q.onerror = () => res(0);
                q.onupgradeneeded = () => { q.transaction.abort(); };       // 없던 DB → 만들지 않음
                q.onsuccess = () => {
                    const d = q.result, all = Array.from(d.objectStoreNames);
                    if (!all.length) { d.close(); res(0); return; }
                    const t = d.transaction(all, onlyLook ? 'readonly' : 'readwrite');
                    let n = 0;
                    all.forEach((s) => {
                        const st = t.objectStore(s);
                        st.openCursor().onsuccess = (e) => {
                            const c = e.target.result;
                            if (!c) return;
                            if (!keys || keys.includes(c.key)) { const v = c.value; if (v && !(typeof v === 'object' && !Object.keys(v).length)) n++; if (!onlyLook) c.delete(); }
                            c.continue();
                        };
                    });
                    t.oncomplete = () => { d.close(); res(n); };
                    t.onerror = t.onabort = () => { d.close(); res(0); };
                };
            });
        } catch (e) { return 0; }
    }
    /** 저장하지 않은 작업이 이 기기에 있는지 → 이름 목록 */
    async function unsaved() {
        const o = [];
        if (await idbClear(BIL, ['draft', 'fixes'], true)) o.push('부과량검토에서 올리지 않은 작업');
        if (filledLs(LS_WORK[1])) o.push('수용가 조사에서 저장하지 않은 입력');
        if (filledLs(LS_WORK[0])) o.push('클라우드에 저장되지 않은 시설물 수정');
        return o;
    }
    /** 사본 지우기. work = 저장하지 않은 작업까지. 지운 것이 있으면 그 수 */
    async function wipeDevice(work) {
        window.__deviceWiping = !!work;       // 창이 닫히면서 작업을 다시 적어 두지 않게 (js/chargeReview.js)
        const ls = LS_COPY.concat(work ? LS_WORK : []);
        let n = ls.filter(filledLs).length;
        ls.forEach((k) => { try { localStorage.removeItem(k); } catch (e) {} });
        n += (await Promise.all([clearCache(), idbClear('gimhae_basedata_v1'), idbClear('gimhae_orig_dbf_v1'), idbClear('gimhae_net_manage_v1' + LSX), idbClear('gimhae_nas_v1' + LSX), idbClear(BIL, work ? ['doc', 'draft', 'fixes', 'people'] : ['doc', 'people'])])).reduce((a, b) => a + b, 0);
        return n;
    }

    // ── 클라우드에서 받기 ──
    function whenAllowed() {
        return new Promise((res) => {
            const chk = () => {
                const A = window.Access;
                if (A && A.isAllowed()) { document.removeEventListener('access-change', chk); res(); } else if (A && A.needLogin) A.needLogin();
            };
            document.addEventListener('access-change', chk);
            chk();
        });
    }
    async function pull(m, key, onPart) {
        const parts = new Array(m.n);
        let next = 0, done = 0;
        const run = async () => {
            while (next < m.n) {
                const i = next++;
                let t = null;
                for (let k = 0; ; k++) {
                    try { t = await readOnce(`${FB}/${key}/${m.ver}/${i}`); break; } catch (e) { if (k >= 2) throw e; }
                }
                if (typeof t !== 'string') throw new Error('클라우드 자료 토막이 없습니다');
                parts[i] = fromB64(t);
                if (onPart) onPart(++done, m.n);
            }
        };
        await Promise.all([run(), run(), run(), run()].slice(0, Math.max(1, m.n)));
        const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
        let o = 0;
        parts.forEach((p) => { out.set(p, o); o += p.length; });
        if (out.length !== m.gz) throw new Error('받은 크기가 다릅니다');
        if (m.gsha) { const h = await sha(out); if (h && h !== m.gsha) throw new Error('받은 내용이 다릅니다'); }
        return out;
    }
    async function download(name, onPart) {
        const key = keyOf(name);
        for (let k = 0; ; k++) {
            const m = await readOnce(`${MB}/${key}`);
            if (!m || !m.n) return null;
            try {
                const gz = await pull(m, key, onPart);
                cleared = false;
                await cachePut(m, gz);
                return { gz, ver: m.ver };
            } catch (e) { if (k >= 1) throw e; }      // 받는 사이 새 판으로 바뀌었을 수 있어 한 번 더
        }
    }
    function tip(name, a, n) {
        if (name !== FILES[0].name) return;
        const t = document.querySelector('.gis-loading-tip:not(.err)');
        if (t) t.textContent = `관망 자료를 받는 중입니다… ${Math.round(a / n * 100)}%`;
    }

    const busy = {};
    /** 자료 파일 하나 → fetch() 와 같은 Response. opt.fresh = 기기에 보관한 것을 쓰지 않음 */
    async function get(name, opt) {
        opt = opt || {};
        const f = byName(name) || { name, url: 'data/' + name, v: '' };
        if (location.protocol === 'file:') return fetch(f.url);
        const c = opt.fresh ? null : await cacheGet(name);
        if (c && (!c.v || !f.v || c.v === f.v)) return c.res;
        if (!SITE && c) return c.res;       // 새 판은 fill() 이 뒤에서 받아 두고 다음에 열 때 씀
        let r = null;
        if (SITE) try { r = await fetch(f.url, opt.fresh ? { cache: 'reload' } : undefined); } catch (e) { if (!c) throw e; }   // 인터넷이 끊긴 것
        if (r && r.ok) return r;
        if (c) return c.res;
        if (r && r.status !== 404 && r.status !== 403) return r;
        // 클라우드에서만 받을 수 있음 → 로그인·허용을 기다림
        const rec = await (busy[name] || (busy[name] = whenAllowed().then(() => download(name, (a, n) => { tip(name, a, n); if (opt.onPart) opt.onPart(a, n); })).finally(() => { delete busy[name]; })));
        if (!rec) return new Response('null', { status: 404 });
        if (name === FILES[0].name) setFlag(true);
        return gunzip(rec.gz, rec.ver);
    }
    const json = (name, opt) => get(name, opt).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });

    // ── 허용된 사람: 바뀐 자료를 뒤에서 기기에 채움 / 나간 사람: 기기 보관 지움 ──
    let filled = false;
    async function fill() {
        if (filled || !db()) return;
        filled = true;
        await new Promise((r) => setTimeout(r, window.__dfNoWait ? 0 : PRELOAD_WAIT));
        try {
            const meta = await readOnce(MB) || {};
            for (const f of FILES) {
                const m = meta[keyOf(f.name)];
                if (!m || !(window.Access && Access.isAllowed())) continue;
                const c = await cacheGet(f.name);
                if (c && c.ver === m.ver) continue;
                if (f.lazy && !c) continue;      // 관망해석 모델은 그 화면을 연 기기만
                await again(f.name);
            }
            const g = await cacheGet(FILES[0].name);
            setFlag(!!(g && (!SITE || !g.v || !FILES[0].v || g.v === FILES[0].v)));
        } catch (e) { console.warn('[자료] 기기 보관 채우기를 다음으로 미룸:', e && e.message); }
        document.dispatchEvent(new CustomEvent('data-files-filled'));
    }
    // ── 새 관망 자료 알림 (2026-12-30) ──
    //    예전에는 다른 기기에서 새 자료를 올려도 기기에 보관한 예전 관망도가 아무 말 없이 먼저 나오고, 한 번 더 열어야 새것이 보였음
    //    → 화면에 나온 판(gisPack.js 의 __gisPackVer)과 클라우드의 판이 다르면 바로 받아 두고 [새로 보기] 를 띄움 (열어 둔 동안 올라와도)
    const dl = {};
    const again = (name) => dl[name] || (dl[name] = download(name).finally(() => { delete dl[name]; }));   // 같은 자료를 두 번 받지 않게
    const EXPECT = window.__dataSha || {};      // 이 프로그램과 짝이 맞는 자료의 내용 번호 (build_gis_pack.py 가 index.html 에 적음)
    const isOther = (m) => !!(m && m.sha && EXPECT[m.name] && m.sha !== EXPECT[m.name]);
    function bar(text, label, fn) {
        let el = $('dfBar');
        if (!text) { if (el) el.remove(); return; }
        if (!el) { el = document.createElement('div'); el.id = 'dfBar'; el.className = 'df-bar'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
        el.innerHTML = `<span>${esc(text)}</span><button type="button" class="df-go">${esc(label)}</button><button type="button" class="df-x" title="닫기">✕</button>`;
        el.querySelector('.df-go').onclick = fn;
        el.querySelector('.df-x').onclick = () => el.remove();
    }
    let watching = false;
    function watchPack() {
        if (watching || !db()) return;
        watching = true;
        const name = FILES[0].name;
        Promise.resolve(window.GisPack && window.GisPack.ready).then(() => {
            db().ref(`${MB}/${keyOf(name)}`).on('value', async (s) => {
                const m = s.val(), now = window.__gisPackVer;
                if (!m || !m.ver || !now || !(window.Access && Access.isAllowed())) return;      // now 가 없으면 내 PC 의 data/ 파일을 쓰는 중
                if (m.ver === now) {
                    if (isOther(m) && Access.me().admin) bar('클라우드의 관망 자료가 이 프로그램과 맞는 판이 아닙니다. data 폴더의 ' + name + ' 을 올려 주세요.', '자료 올리기', () => { bar(''); openAdmin(); });
                    else bar('');
                    return;
                }
                try {
                    while (working) await new Promise((r) => setTimeout(r, 300));      // 이 기기에서 올리는 중이면 끝난 뒤(보관까지 되어 있음)
                    const c = await cacheGet(name);
                    if (window.caches && !(c && c.ver === m.ver)) await again(name);
                    bar('관망도 자료가 새로 올라왔습니다. 지금 화면은 예전 자료입니다.', '새로 보기', () => location.reload());
                } catch (e) { console.warn('[자료] 새 관망 자료를 받지 못함:', e && e.message); }
            }, () => { watching = false; });
        });
    }
    let outDone = false;
    document.addEventListener('access-change', () => {
        const A = window.Access;
        if (!A) return;
        if (A.isAllowed()) { outDone = false; fill(); watchPack(); }
        else if (A.isOut() && !outDone) {
            outDone = true;
            // 로그아웃·명단에서 빠짐: 사본을 지우고, 화면에 이미 읽어 둔 것까지 없애려고 한 번 새로고침 (저장하지 않은 작업은 남겨 둠)
            wipeDevice(false).then((n) => {
                if (!n || window.__loggingOut || A.isAllowed()) return;
                try { if (sessionStorage.getItem('acc_wiped')) return; sessionStorage.setItem('acc_wiped', '1'); } catch (e) { return; }
                location.reload();
            });
        }
        if ($('dfWrap')) { if (A.isAllowed() && A.me().admin) return; closeAdmin(); }
    });

    // ── 관리자: 올리기 ──
    async function upload(f, bytes, v, say) {
        const name = f.name, key = keyOf(name), me = window.Access && Access.me();
        if (!me || !me.admin) throw new Error('관리자만 올릴 수 있습니다');
        if (f.bin) { if (bytes[0] !== 0x50 || bytes[1] !== 0x4B) throw new Error('zip 파일이 아닙니다'); }
        else try { JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch (e) { throw new Error('파일 내용이 올바르지 않습니다(JSON 아님)'); }
        const old = await readOnce(`${MB}/${key}`), h = await sha(bytes);
        if (h && EXPECT[name] && h !== EXPECT[name] && !confirm(`${f.label}: 고른 파일이 지금 프로그램과 맞는 판이 아닙니다(예전 파일일 수 있음).\n작업 폴더의 data 폴더에 있는 파일인지 확인하세요.\n\n그래도 올릴까요?`)) throw new Error('예전 파일로 보여 올리지 않았습니다');
        if (old && old.sha && old.sha === h) {
            if ((old.v || '') !== (v || '')) await db().ref(`${MB}/${key}/v`).set(v || '');
            return { same: true };
        }
        say('압축하는 중…');
        const gz = await gzip(bytes), n = Math.ceil(gz.length / CHUNK), ver = 'r' + Date.now().toString(36);
        const m = { name, ver, v: v || '', n, gz: gz.length, raw: bytes.length, sha: h, gsha: await sha(gz), at: Date.now(), by: me.name };
        const base = db().ref(`${FB}/${key}/${ver}`);
        let stop = false;
        try {
            let next = 0, done = 0;
            const run = async () => { while (next < n && !stop) { const i = next++; await limit(base.child(String(i)).set(toB64(gz.subarray(i * CHUNK, (i + 1) * CHUNK))), 120000, '올리기'); say(`올리는 중… ${Math.round(++done / n * 100)}%`); } };
            await Promise.all([run(), run()]);
            say('올린 것을 다시 받아 확인하는 중…');
            await pull(m, key);
            await limit(db().ref(`${MB}/${key}`).set(m), 60000, '올리기');
        } catch (e) { stop = true; base.remove().catch(() => {}); throw e; }
        if (old && old.ver && old.ver !== ver) db().ref(`${FB}/${key}/${old.ver}`).remove().catch(() => {});
        cleared = false;
        await cachePut(m, gz);
        return { m };
    }

    // 김해(gis).zip 등을 고르면 원본 DBF 9개만 다시 묶음 (shp·사진 등은 빼서 작게)
    const DBF_NAMES = ['상수관로(LM)', '상수관로(LM2)', '급수관로', '밸브류', '부과량자료', '정수장배수지', '가압장', '유량계', '블록경계'];
    async function dbfZip(file) {
        if (typeof JSZip === 'undefined') throw new Error('압축 도구(JSZip)를 불러오지 못했습니다');
        const td = new TextDecoder('euc-kr');
        const src = await JSZip.loadAsync(file, { decodeFileName: (b) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return td.decode(b); } } });
        const out = new JSZip(), got = [];
        for (const p of Object.keys(src.files)) {
            const m = p.replace(/\0+$/, '').match(/([^/\\]+)\.dbf$/i);
            if (m && DBF_NAMES.includes(m[1]) && !got.includes(m[1])) { out.file(m[1] + '.dbf', await src.files[p].async('uint8array')); got.push(m[1]); }
        }
        if (!got.length) throw new Error('zip 안에 원본 DBF(' + DBF_NAMES.slice(0, 3).join('·') + ' 등)가 없습니다');
        return out.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    }

    let meta = {}, working = false;
    function closeAdmin() { const w = $('dfWrap'); if (w && !working) { w.remove(); document.removeEventListener('keydown', onEsc, true); } }
    function onEsc(e) { if (e.key === 'Escape' && $('dfWrap')) { e.preventDefault(); e.stopPropagation(); closeAdmin(); } }
    const fmt = (t) => { const d = new Date(t), p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
    const stateOf = (f) => { const m = meta[keyOf(f.name)]; return !m ? 'none' : isOther(m) ? 'old' : (m.v || '') && f.v && m.v !== f.v ? 'old' : 'ok'; };
    const say = (t, bad) => { const el = $('dfMsg'); if (el) { el.textContent = t || ''; el.classList.toggle('bad', !!bad); } };
    async function openAdmin() {
        const A = window.Access, me = A && A.me();
        if (!me || !me.admin || $('dfWrap')) return;
        const w = document.createElement('div');
        w.id = 'dfWrap';
        w.className = 'svm-backdrop acc-back';
        w.innerHTML = `<div class="svm-card acc-adm" role="dialog">
            <div class="svm-head"><b><i class="fa-solid fa-cloud-arrow-up"></i> 자료 올리기 <small>관망도·부과 자료를 로그인한 사람만 받게</small></b><button type="button" class="svm-x" data-r="x">✕</button></div>
            <div class="svm-body">
                <p class="svm-note">자료 파일은 공개 사이트에 두지 않고 클라우드에만 둡니다. 자료를 고쳤으면 [파일 골라서 올리기]에서 작업 폴더의 <b>data</b> 폴더에 있는 같은 이름의 파일을 고르세요.</p>
                <div class="acc-tbl df-tbl" id="dfList"><div class="acc-empty">클라우드 자료를 확인하는 중…</div></div>
                <div class="acc-row"><button type="button" class="svm-btn primary" id="dfAll" disabled${SITE ? '' : ' hidden'}>data 폴더 자료를 클라우드로 올리기</button><button type="button" class="svm-btn${SITE ? '' : ' primary'}" id="dfPick" disabled>파일 골라서 올리기</button><input type="file" id="dfFile" accept=".json,.zip" multiple hidden></div>
                <div class="acc-msg" id="dfMsg"></div>
            </div></div>`;
        document.body.appendChild(w);
        if (window.L) { L.DomEvent.disableClickPropagation(w); L.DomEvent.disableScrollPropagation(w); }
        w.addEventListener('click', (e) => { if (e.target === w) closeAdmin(); });
        w.querySelector('[data-r="x"]').onclick = () => { if (working) say('올리는 중입니다. 끝난 뒤 닫아 주세요.', true); else closeAdmin(); };
        document.addEventListener('keydown', onEsc, true);
        $('dfAll').onclick = () => { const list = FILES.filter((f) => stateOf(f) !== 'ok'); work(list.length ? list : FILES, async (f) => { const r = await fetch(f.url); if (!r.ok) throw new Error('파일이 없습니다. [파일 골라서 올리기]를 쓰세요'); return new Uint8Array(await r.arrayBuffer()); }, (f) => f.v); };
        $('dfPick').onclick = () => $('dfFile').click();
        $('dfFile').onchange = (e) => {
            const got = new Map(), bad = [];
            Array.from(e.target.files).forEach((x) => { const f = byName(x.name) || (/\.zip$/i.test(x.name) ? byName('orig_dbf.zip') : null); if (f) got.set(f, x); else bad.push(x.name); });
            e.target.value = '';
            if (bad.length) { say('쓰지 않는 이름의 파일입니다: ' + bad.join(', '), true); return; }
            if (got.size && confirm(`${[...got.keys()].map((f) => f.label).join(', ')}\n\n고른 파일로 클라우드 자료를 바꿀까요? 모든 사람에게 적용됩니다.`)) work([...got.keys()], async (f) => (f.bin ? dbfZip(got.get(f)) : new Uint8Array(await got.get(f).arrayBuffer())), () => '');
        };
        await reload();
    }
    async function reload() {
        try { meta = await readOnce(MB) || {}; render(); } catch (e) { say('클라우드를 읽지 못했습니다: ' + (e && e.message), true); }
    }
    function render() {
        if (!$('dfList')) return;
        const need = FILES.filter((f) => stateOf(f) !== 'ok').length;
        $('dfList').innerHTML = '<div class="acc-tr acc-th"><span>자료</span><span>클라우드</span><span>크기</span><span>올린 때</span></div>' + FILES.map((f) => {
            const m = meta[keyOf(f.name)], s = stateOf(f);
            return `<div class="acc-tr" data-n="${esc(f.name)}"><span title="${esc(f.name)}">${esc(f.label)}</span><span class="df-st">${s === 'ok' ? '<span class="acc-badge ok">올라감</span>' : s === 'old' ? '<span class="acc-badge no">예전 자료 · 다시 올려 주세요</span>' : '<span class="acc-badge no">아직 없음</span>'}</span><span class="acc-dim">${m ? mb(m.gz) : '-'}</span><span class="acc-dim">${m ? `${fmt(m.at)} ${esc(m.by || '')}` : '-'}</span></div>`;
        }).join('');
        $('dfAll').textContent = need ? `data 폴더 자료를 클라우드로 올리기 (${need}개)` : '모두 올라가 있음 · 다시 확인하며 올리기';
        $('dfAll').disabled = $('dfPick').disabled = working;
    }
    async function work(list, read, vOf) {
        if (working) return;
        working = true;
        render();
        const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
        window.addEventListener('beforeunload', warn);
        const fail = [];
        let up = 0, same = 0;
        for (const f of list) {
            const cell = () => { const el = document.querySelector(`#dfList [data-n="${f.name}"] .df-st`); return el || { textContent: '' }; };
            try {
                cell().textContent = '읽는 중…';
                const r = await upload(f, await read(f), vOf(f), (t) => { cell().textContent = t; });
                if (r.same) same++; else up++;
                meta = await readOnce(MB) || meta;
            } catch (e) { console.warn('[자료] 올리기 실패:', f.name, e); fail.push(`${f.label} (${e && e.message})`); }
            render();
        }
        window.removeEventListener('beforeunload', warn);
        working = false;
        render();
        if (!fail.length) { const g = await cacheGet(FILES[0].name); if (g) setFlag(true); }
        say(`${up ? up + '개를 올리고 다시 받아 확인했습니다. ' : ''}${same ? same + '개는 이미 같은 내용입니다. ' : ''}${fail.length ? '올리지 못함: ' + fail.join(', ') : ''}`, !!fail.length);
    }

    window.DataFiles = { get, json, openAdmin, FILES, clearCache, wipeDevice, unsaved, SITE, _cacheGet: cacheGet, _bases: { FB, MB } };
})();
