/**
 * 접근 관리 (2026-12-21 사용자 요청: 지정한 사람만 들어오게, 무료) — 1단계
 *
 *  - 로그인: Firebase Authentication (구글 계정 / 이메일·비밀번호). 콘솔에서 두 방식을 켜고, 승인된 도메인에 사이트 주소를 넣어야 동작.
 *  - 허용 명단: waterManager/access(localhost 는 access_dev)/users/{이메일키} = {email, name, role:'admin'|'user', at, by, note}
 *      이메일키 = 소문자 이메일에서 '.' → ','  (클라우드 규칙에서 auth.token.email.toLowerCase().replace('.', ',') 로 같은 키를 만듦)
 *  - 접근 요청: access/requests/{uid} = {email, name, at}  → 관리자가 [허용]/[거절]
 *  - 마지막 접속: access/seen/{이메일키} = {at, name}
 *  - 로그인 필수(시험): access/config/gate = true 면 명단에 없는 사람에게 화면 전체 로그인 창. 화면에서만 막는 것이라
 *      진짜 잠금은 3단계에서 클라우드 규칙(firebase_rules_draft.json)을 넣어야 함. 1단계 기본값은 꺼짐 = 지금처럼 누구나 씀.
 *  - 시험용 가짜: window.__accessDb (firebase.database() 와 같은 ref() 모양), window.__accessAuth (onAuthStateChanged·signIn… 모양)
 *  - 명단·이메일은 공개 코드에 넣지 않음 (클라우드에만).
 */
(function () {
    'use strict';

    const BASE = 'waterManager/' + (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? 'access_dev' : 'access');
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const keyOf = (email) => String(email || '').trim().toLowerCase().replace(/\./g, ',');
    const okEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());
    const fmtAt = (t) => { if (!t) return '-'; const d = new Date(t), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };

    const st = { user: null, users: {}, requests: {}, seen: {}, gate: false, loaded: false, denied: false, notMine: false, lockedOut: false, early: false, need: false, authReady: false, authErr: '' };
    let listening = false;

    // ── 연결 ──
    function db() {
        if (window.__accessDb) return window.__accessDb;
        try { if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) return firebase.database(); } catch (e) {}
        return null;
    }
    function auth() {
        if (window.__accessAuth) return window.__accessAuth;
        try { if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length && typeof firebase.auth === 'function') return firebase.auth(); } catch (e) {}
        return null;
    }
    const ref = (p) => db().ref(BASE + (p ? '/' + p : ''));

    // ── 내 상태 ──
    function me() {
        const u = st.user;
        if (!u || !u.email) return null;
        const rec = st.users[keyOf(u.email)];
        // 이메일·비밀번호로 만든 계정은 메일 인증을 해야 허용 (남의 이메일로 가입해 들어오는 것을 막음, 클라우드 규칙도 email_verified 확인)
        const verified = u.emailVerified !== false;
        return { uid: u.uid, email: u.email, name: (rec && rec.name) || u.displayName || u.email.split('@')[0], rec, verified, listed: !!rec, allowed: !!rec && verified, admin: !!(rec && rec.role === 'admin') && verified, perm: permOf(rec) || {}, readOnly: !!rec && !(permOf(rec) || {}).any };
    }
    // ── 수정 권한 (2026-12-22 사용자 요청: 사람마다 수정 / 읽기 전용) ──
    //  users/{이메일키}/perm = {gis, survey, manage, bill, base, sched, any} (true = 수정 가능). perm 이 없으면 모두 수정 가능(예전 명단 그대로), 관리자는 늘 모두.
    //  진짜 막는 것은 클라우드 규칙(firebase_rules_draft.json, 칸마다 perm 확인). 화면은 저장하기 전에 알려 주기만 함(guardWrites)
    const PERMS = [
        ['gis', '관망도 수정', '시설물 속성·위치·추가·삭제, 블록 경계, 기존 레이어에 반영'],
        ['survey', '현장조사', '조사항목·조사 상태·현장 사진·수압측정·수용가 조사 입력'],
        ['manage', '관망관리', '경계밸브·누수·불용관·관망도보완 기록과 사진'],
        ['bill', '부과량검토', '부과량 엑셀 올리기·블록명 수정'],
        ['base', '기초자료', '공급량·부과량·누수·목표 자료 배포, 공급량 검토'],
        ['sched', '일정표', '일정표 클라우드 반영']
    ];
    const permOf = (rec) => {
        if (!rec) return null;
        if (rec.role === 'admin' || !rec.perm || typeof rec.perm !== 'object') return Object.fromEntries(PERMS.map(([k]) => [k, true]).concat([['any', true]]));
        return Object.fromEntries(PERMS.map(([k]) => [k, rec.perm[k] === true]).concat([['any', rec.perm.any === true]]));
    };
    // 클라우드 경로 → 권한 칸 (규칙과 같게). null = 여기서 따지지 않음(접근 관리·자료 파일 등은 규칙이 따로)
    function areaOf(path) {
        const p = String(path || '').replace(/^\/+/, '');
        if (/^facilityModifications(\/|$)/.test(p)) return ['gis'];
        const m = /^waterManager\/([^/]+)(?:\/([^/]+))?/.exec(p);
        if (!m) return null;
        const [, n, c] = m;
        if (/^facilityEdits(_dev)?$/.test(n)) {
            if (!c) return ['any'];
            if (/^(current|added|geom|blocks)$/.test(c)) return ['gis'];
            if (c === 'survey') return ['survey'];
            if (/^(manage|manage_photos)$/.test(c)) return ['manage'];
            return ['any'];
        }
        if (/^billingLayer(_dev)?$/.test(n)) return ['bill'];
        if (/^(parts|partsMeta|deployLog)$/.test(n)) return ['base', 'bill'];
        if (/^(payload|metadata|supplyReview(_dev)?)$/.test(n)) return ['base'];
        if (/^schedule(_dev)?(_auth)?$/.test(n)) return ['sched'];
        if (/^(access|files|filesMeta)(_dev)?$/.test(n)) return null;
        return ['any'];
    }
    function canWrite(path) {
        const m = me();
        if (!m || !m.allowed) return true;          // 로그인 전·명단 밖은 규칙이 막음 (화면에서는 따지지 않음)
        const a = areaOf(path);
        return !a || a.some((k) => m.perm[k]);
    }
    const adminCount = () => Object.values(st.users).filter((r) => r && r.role === 'admin').length;

    // ── 클라우드 구독 ──
    function listen() {
        if (listening || !db()) return;
        listening = true;
        const err = (e) => console.warn('[접근관리] 읽기 실패:', e && e.message);
        // 3단계(클라우드 잠금) 뒤: 명단 전체·요청·접속 기록은 관리자만 읽음 → 나머지는 자기 칸만 읽고, 자기 칸이 없으면 로그인 화면
        ref('users').on('value', (s) => { st.users = s.val() || {}; st.loaded = true; st.denied = false; refresh(); }, (e) => { err(e); st.loaded = true; st.denied = true; readOwn(); refresh(); });
        ref('config/gate').on('value', (s) => { st.gate = s.val() === true; refresh(); }, err);
        ref('requests').on('value', (s) => { st.requests = s.val() || {}; refresh(); }, () => {
            const u = st.user;
            if (u) watchOwn('requests/' + u.uid, (v) => { st.requests = v ? { [u.uid]: v } : {}; });
        });
        ref('seen').on('value', (s) => { st.seen = s.val() || {}; refresh(); }, () => {});
    }
    // 자기 칸 하나만 지켜봄 (관리자가 허용하면 바로 알 수 있게)
    let own = [];
    function dropOwn() { own.forEach((r) => { try { r.off(); } catch (e) {} }); own = []; }
    function watchOwn(p, fn) {
        const r = ref(p);
        own.push(r);
        r.on('value', (s) => { fn(s.val()); refresh(); }, () => {});
    }

    function readOwn() {
        const u = st.user;
        if (!u || !u.email || !db()) return;
        const k = keyOf(u.email);
        watchOwn('users/' + k, (v) => { st.users = v ? { [k]: v } : {}; st.notMine = !v; });
    }
    function onAuth(u) {
        st.user = u || null;
        st.authReady = true;
        st.notMine = false;
        dropOwn();
        if (st.denied) { st.users = {}; st.requests = {}; }
        if (u && st.denied) {   // 잠긴 상태에서 로그인하면 다시 읽어 봄
            listening = false;
            try { ['users', 'config/gate', 'requests', 'seen'].forEach((p) => ref(p).off()); } catch (e) {}
            listen();
        }
        if (u && u.email) {
            // 마지막 접속 기록 (명단에 있는 사람만, 하루 한 번 정도면 충분하므로 바뀔 때만)
            const k = keyOf(u.email);
            setTimeout(() => {
                if (!st.users[k] || u.emailVerified === false) return;
                const prev = st.seen[k];
                if (prev && Date.now() - (prev.at || 0) < 3600e3) return;
                ref('seen/' + k).set({ at: Date.now(), name: st.users[k].name || u.displayName || '' }).catch(() => {});
            }, 1500);
            // 수정자 이름 칸이 비어 있으면 명단 이름으로
            const nm = (st.users[k] && st.users[k].name) || u.displayName;
            if (nm && !localStorage.getItem('last_surveyor_name')) localStorage.setItem('last_surveyor_name', nm);
        }
        refresh();
    }

    // ── 헤더 계정 단추 ──
    function renderChip() {
        const b = $('btnAccount');
        if (!b) return;
        const m = me();
        b.classList.toggle('acc-on', !!(m && m.allowed));
        b.classList.toggle('acc-wait', !!(m && !m.allowed));
        b.querySelector('.acc-name').textContent = m ? m.name : '로그인';
        b.title = m ? `${m.name} (${m.email})${m.admin ? ' · 관리자' : m.allowed ? (m.readOnly ? ' · 읽기 전용' : ' · 허용됨') : ' · 허용 명단에 없음'}` : '로그인 (지정한 사람만 사용)';
        b.classList.toggle('acc-ro', !!(m && m.allowed && m.readOnly));
        document.body.classList.toggle('acc-readonly', !!(m && m.allowed && m.readOnly));
        const pend = Object.keys(st.requests).length;
        const dot = b.querySelector('.acc-req');
        dot.textContent = pend > 99 ? '99+' : String(pend);
        dot.style.display = m && m.admin && pend ? '' : 'none';
    }

    // 잠긴 채로(로그인 전) 거부된 읽기들은 로그인해도 스스로 다시 시작하지 않음 → 허용되는 순간 한 번 새로고침
    function checkLock() {
        const m = me();
        if (st.denied) {
            if (st.early) {      // 로그인 확인보다 먼저 이어서 거부됨 → 확인되면 새로고침 (창마다 한 번만, 되풀이하지 않게)
                st.early = false;
                try { if (!sessionStorage.getItem('acc_early')) { sessionStorage.setItem('acc_early', '1'); st.lockedOut = true; } } catch (e) {}
            }
            if (st.authReady && (!m || st.notMine || !m.verified)) st.lockedOut = true;
        }
        if (!st.lockedOut || !st.authReady || !m || !m.allowed) return;
        st.lockedOut = false;
        let last = 0;
        try { last = +sessionStorage.getItem('acc_reload_at') || 0; sessionStorage.setItem('acc_reload_at', String(Date.now())); } catch (e) {}
        if (Date.now() - last > 15000) location.reload();
    }
    // 로그인 확인이 끝날 때까지 클라우드 연결을 붙잡아 둠: 먼저 나간 읽기가 로그인 안 한 것으로 거부되지 않게 (js/standardsLm.js 가 연결을 만든 바로 뒤에 부름)
    let held = null;
    const HOLD_MAX = 15000;
    function hold(d) {
        if (held || st.authReady || !d || !d.goOffline || !auth()) return;
        held = d;
        d.goOffline();
        setTimeout(() => { if (held && !st.authReady) st.early = true; release(); }, HOLD_MAX);     // 로그인 확인이 너무 늦으면 그냥 이음 (나중에 확인되면 checkLock 이 새로고침)
        begin();
    }
    function release() { const d = held; held = null; if (d) d.goOnline(); }

    function refresh() {
        checkLock();
        renderChip();
        renderGate();
        if ($('accWrap')) renderAccount();
        if ($('accAdmWrap')) renderAdmin();
        document.dispatchEvent(new CustomEvent('access-change'));   // 자료 파일 받기(js/dataFiles.js)가 들음
    }

    // ── 로그인 동작 ──
    function authMsg(e) {
        const c = (e && e.code) || '';
        const map = {
            'auth/operation-not-allowed': 'Firebase 콘솔에서 이 로그인 방식이 아직 꺼져 있습니다. (Authentication → Sign-in method 에서 켜야 함)',
            'auth/unauthorized-domain': '이 사이트 주소가 Firebase 승인된 도메인에 없습니다. (Authentication → Settings → 승인된 도메인에 추가)',
            'auth/popup-closed-by-user': '로그인 창을 닫았습니다.',
            'auth/cancelled-popup-request': '',
            'auth/popup-blocked': '팝업이 막혔습니다. 다른 방식으로 다시 시도합니다.',
            'auth/user-not-found': '등록되지 않은 이메일입니다. [새 계정 만들기]를 누르세요.',
            'auth/wrong-password': '비밀번호가 맞지 않습니다.',
            'auth/invalid-login-credentials': '이메일 또는 비밀번호가 맞지 않습니다.',
            'auth/invalid-credential': '이메일 또는 비밀번호가 맞지 않습니다.',
            'auth/invalid-email': '이메일 모양이 올바르지 않습니다.',
            'auth/email-already-in-use': '이미 있는 계정입니다. [로그인]을 누르세요.',
            'auth/weak-password': '비밀번호는 6자 이상이어야 합니다.',
            'auth/too-many-requests': '시도가 너무 많습니다. 잠시 뒤 다시 해 주세요.',
            'auth/network-request-failed': '인터넷 연결을 확인해 주세요.'
        };
        return c in map ? map[c] : ((e && e.message) || '로그인하지 못했습니다.');
    }
    function say(t, bad) { const el = $('accMsg'); if (el) { el.textContent = t || ''; el.classList.toggle('bad', !!bad); } }

    async function google() {
        const a = auth();
        if (!a) { say('로그인 도구를 불러오지 못했습니다. 새로고침해 주세요.', true); return; }
        say('구글 로그인 창을 여는 중…');
        try {
            const P = window.__accessAuth ? null : new firebase.auth.GoogleAuthProvider();
            if (P) P.setCustomParameters({ prompt: 'select_account' });
            await a.signInWithPopup(P);
            say('');
        } catch (e) {
            if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') && a.signInWithRedirect) {
                try { await a.signInWithRedirect(new firebase.auth.GoogleAuthProvider()); return; } catch (e2) { say(authMsg(e2), true); return; }
            }
            say(authMsg(e), true);
        }
    }
    async function emailLogin(create) {
        const a = auth();
        if (!a) { say('로그인 도구를 불러오지 못했습니다. 새로고침해 주세요.', true); return; }
        const em = ($('accEmail').value || '').trim(), pw = $('accPw').value || '', nm = (($('accNm') && $('accNm').value) || '').trim();   // 로그인되면 창이 다시 그려지므로 먼저 읽음
        if (!okEmail(em)) { say('이메일을 확인해 주세요.', true); return; }
        if (pw.length < 6) { say('비밀번호는 6자 이상입니다.', true); return; }
        say(create ? '계정을 만드는 중…' : '로그인하는 중…');
        try {
            if (create) {
                const r = await a.createUserWithEmailAndPassword(em, pw);
                if (nm && r && r.user && r.user.updateProfile) { try { await r.user.updateProfile({ displayName: nm }); onAuth(a.currentUser); } catch (e) {} }
                if (r && r.user && r.user.sendEmailVerification) { try { await r.user.sendEmailVerification(); } catch (e) {} }
            } else await a.signInWithEmailAndPassword(em, pw);
            say('');
        } catch (e) { say(authMsg(e), true); }
    }
    async function resendVerify() {
        const a = auth(), u = a && a.currentUser;
        if (!u) return;
        try { await u.sendEmailVerification(); say(`${u.email} 로 인증 메일을 다시 보냈습니다. 메일의 링크를 누른 뒤 [인증했어요]를 누르세요.`); } catch (e) { say(authMsg(e), true); }
    }
    async function recheckVerify() {
        const a = auth(), u = a && a.currentUser;
        if (!u || !u.reload) return;
        try { await u.reload(); if (a.currentUser.emailVerified) { try { await a.currentUser.getIdToken(true); } catch (e) {} } onAuth(a.currentUser); if (a.currentUser.emailVerified) say('인증되었습니다.'); else say('아직 인증되지 않았습니다. 메일함(스팸함 포함)을 확인해 주세요.', true); } catch (e) { say(authMsg(e), true); }
    }
    async function resetPw() {
        const a = auth(), em = ($('accEmail').value || '').trim();
        if (!okEmail(em)) { say('비밀번호를 다시 정할 이메일을 먼저 적어 주세요.', true); return; }
        try { await a.sendPasswordResetEmail(em); say(`${em} 로 비밀번호 재설정 메일을 보냈습니다.`); } catch (e) { say(authMsg(e), true); }
    }
    async function logout() {
        const a = auth();
        if (!a) return;
        const D = window.DataFiles;
        let left = [];
        try { if (D && D.unsaved) left = await D.unsaved(); } catch (e) {}
        if (!confirm(left.length ? `저장하지 않은 작업이 있습니다.\n\n${left.map((t) => '· ' + t).join('\n')}\n\n로그아웃하면 이 작업은 지워집니다. 로그아웃할까요?` : '로그아웃할까요?\n이 기기에 받아 둔 자료도 지웁니다.')) return;
        window.__loggingOut = true;
        try { await a.signOut(); } catch (e) { window.__loggingOut = false; return; }
        closeAccount();
        try { if (D && D.wipeDevice) await D.wipeDevice(true); } catch (e) {}
        location.reload();     // 화면에 남은 자료까지 비움
    }
    async function requestAccess() {
        const m = me();
        if (!m || !m.verified) return;
        try {
            await ref('requests/' + m.uid).set({ email: m.email.toLowerCase(), name: String((st.user && st.user.displayName) || m.name).slice(0, 60), at: Date.now() });
            say('관리자에게 사용 요청을 보냈습니다. 허용되면 바로 쓸 수 있습니다.');
        } catch (e) { say('요청을 보내지 못했습니다: ' + (e && e.message), true); }
    }

    // ── 계정 창 (로그인 / 내 정보) ──
    function closeAccount() { const w = $('accWrap'); if (w) w.remove(); document.removeEventListener('keydown', escAcc, true); }
    function escAcc(e) { if (e.key === 'Escape' && $('accWrap')) { e.preventDefault(); e.stopPropagation(); closeAccount(); } }
    function openAccount() {
        listen();
        if ($('accWrap')) { closeAccount(); return; }
        const w = document.createElement('div');
        w.id = 'accWrap';
        w.className = 'svm-backdrop acc-back';
        w.innerHTML = '<div class="svm-card acc-card" role="dialog"><div class="svm-head"><b><i class="fa-solid fa-user-lock"></i> <span id="accTitle">로그인</span></b><button type="button" class="svm-x" data-r="x">✕</button></div><div class="svm-body" id="accBody"></div></div>';
        document.body.appendChild(w);
        if (window.L) { L.DomEvent.disableClickPropagation(w); L.DomEvent.disableScrollPropagation(w); }
        w.addEventListener('click', (e) => { if (e.target === w) closeAccount(); });
        w.querySelector('[data-r="x"]').onclick = closeAccount;
        document.addEventListener('keydown', escAcc, true);
        renderAccount();
    }
    function loginFormHtml() {
        return `<p class="svm-note">처음이면 로그인한 뒤 [사용 요청 보내기]를 눌러 주세요. 관리자가 허용하면 바로 쓸 수 있습니다.</p>
            <button type="button" class="acc-google" id="accGoogle"><svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg> 구글 계정으로 로그인 <small>(추천)</small></button>
            <div class="acc-or"><span>또는 이메일</span></div>
            <input class="svm-input" id="accEmail" type="email" autocomplete="username" placeholder="이메일">
            <input class="svm-input" id="accPw" type="password" autocomplete="current-password" placeholder="비밀번호 (6자 이상)">
            <div class="acc-row"><button type="button" class="svm-btn primary" id="accLogin">로그인</button><button type="button" class="svm-btn" id="accJoin">새 계정 만들기</button><button type="button" class="acc-link" id="accReset">비밀번호 찾기</button></div>
            <div class="acc-join" id="accJoinBox" hidden><input class="svm-input" id="accNm" placeholder="이름 (명단·수정자 표시용)"><button type="button" class="svm-btn primary" id="accJoinGo">계정 만들기</button></div>
            <div class="acc-msg" id="accMsg"></div>`;
    }
    function renderAccount() {
        const body = $('accBody');
        if (!body) return;
        const m = me();
        const keep = body.dataset.k === (m ? 'in' : 'out');
        if (keep && !m) return;   // 입력 중인 로그인 칸은 다시 그리지 않음
        body.dataset.k = m ? 'in' : 'out';
        $('accTitle').textContent = m ? '내 계정' : '로그인';
        if (!auth()) { body.innerHTML = '<p class="svm-note">로그인 도구(Firebase Authentication)를 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.</p>'; return; }
        if (!m) {
            body.innerHTML = loginFormHtml();
            $('accGoogle').onclick = google;
            $('accLogin').onclick = () => emailLogin(false);
            $('accJoin').onclick = () => { const b = $('accJoinBox'); b.hidden = !b.hidden; if (!b.hidden) $('accNm').focus(); };
            $('accJoinGo').onclick = () => emailLogin(true);
            $('accReset').onclick = resetPw;
            $('accPw').addEventListener('keydown', (e) => { if (e.key === 'Enter') emailLogin(false); });
            return;
        }
        const req = Object.values(st.requests).some((r) => r && String(r.email).toLowerCase() === m.email.toLowerCase());
        const badge = !m.verified ? '<span class="acc-badge no">메일 인증 필요</span>' : m.admin ? '<span class="acc-badge adm">관리자</span>' : m.allowed ? '<span class="acc-badge ok">허용됨</span>' : '<span class="acc-badge no">허용 명단에 없음</span>';
        const pend = Object.keys(st.requests).length;
        body.innerHTML = `<div class="acc-me"><i class="fa-solid fa-circle-user"></i><div><b>${esc(m.name)}</b> ${badge}<br><small>${esc(m.email)}</small></div></div>
            ${m.allowed && !m.admin ? `<div class="acc-myperm"><b>수정 권한</b> ${PERMS.map(([k, n]) => `<span class="acc-pchip ${m.perm[k] ? 'on' : ''}" title="${m.perm[k] ? '수정 가능' : '읽기만'}">${m.perm[k] ? '<i class="fa-solid fa-pen"></i>' : '<i class="fa-solid fa-eye"></i>'} ${n}</span>`).join('')}${m.readOnly ? '<div class="svm-note">읽기 전용 계정입니다. 보기·검색·내려받기·인쇄는 되고, 저장은 되지 않습니다.</div>' : ''}</div>` : ''}
            ${!m.verified ? `<p class="svm-note">가입한 이메일로 보낸 인증 메일의 링크를 눌러야 쓸 수 있습니다.</p><div class="acc-row"><button type="button" class="svm-btn primary" id="accVerOk">인증했어요</button><button type="button" class="svm-btn" id="accVerRe">인증 메일 다시 보내기</button></div>` : m.allowed ? '' : `<p class="svm-note">관리자가 이 이메일을 허용 명단에 넣으면 쓸 수 있습니다. ${st.gate ? '' : '(지금은 시험 기간이라 로그인하지 않아도 쓸 수 있습니다.)'}</p>
                <button type="button" class="svm-btn primary" id="accReq"${req ? ' disabled' : ''}>${req ? '사용 요청을 보냈습니다' : '관리자에게 사용 요청 보내기'}</button>`}
            ${!adminCount() && st.loaded && !st.denied && m.verified ? `<div class="acc-first"><b>아직 관리자가 없습니다.</b><br>이 프로그램을 관리할 분이라면 아래 단추로 첫 관리자가 되세요. 그다음 [사용자 관리]에서 직원을 넣습니다.<button type="button" class="svm-btn primary" id="accFirst">나를 첫 관리자로 등록</button></div>` : ''}
            <div class="acc-row">${m.admin ? `<button type="button" class="svm-btn" id="accData"><i class="fa-solid fa-cloud-arrow-up"></i> 자료 올리기</button><button type="button" class="svm-btn" id="accBackup"><i class="fa-solid fa-box-archive"></i> 백업 받기</button><button type="button" class="svm-btn primary" id="accAdm"><i class="fa-solid fa-users-gear"></i> 사용자 관리${pend ? ` <span class="acc-cnt">${pend}</span>` : ''}</button>` : ''}<button type="button" class="svm-btn" id="accOut"><i class="fa-solid fa-right-from-bracket"></i> 로그아웃</button></div>
            <div class="acc-msg" id="accMsg"></div>`;
        if ($('accReq')) $('accReq').onclick = requestAccess;
        if ($('accVerOk')) $('accVerOk').onclick = recheckVerify;
        if ($('accVerRe')) $('accVerRe').onclick = resendVerify;
        if ($('accFirst')) $('accFirst').onclick = firstAdmin;
        if ($('accData')) $('accData').onclick = () => { closeAccount(); if (window.DataFiles) DataFiles.openAdmin(); };
        if ($('accAdm')) $('accAdm').onclick = () => { closeAccount(); openAdmin(); };
        if ($('accBackup')) $('accBackup').onclick = () => { closeAccount(); if (window.CloudBackup) CloudBackup.open(); };   // 클라우드 백업 받기 (js/cloudBackup.js, 2026-12-22)
        $('accOut').onclick = logout;
    }
    async function firstAdmin() {
        const m = me();
        if (!m || adminCount()) return;
        const nm = prompt('명단에 쓸 이름을 적어 주세요.', m.name || '');
        if (nm === null) return;
        try {
            await ref('users/' + keyOf(m.email)).set({ email: m.email.toLowerCase(), name: nm.trim() || m.name, role: 'admin', at: Date.now(), by: '첫 관리자 등록', note: '' });
            if (st.requests[m.uid]) ref('requests/' + m.uid).remove().catch(() => {});
        } catch (e) { say('등록하지 못했습니다: ' + (e && e.message), true); }
    }

    // ── 사용자 관리 (관리자) ──
    function closeAdmin() { const w = $('accAdmWrap'); if (w) w.remove(); document.removeEventListener('keydown', escAdm, true); }
    function escAdm(e) { if (e.key === 'Escape' && $('accAdmWrap')) { e.preventDefault(); e.stopPropagation(); closeAdmin(); } }
    function openAdmin() {
        listen();
        const m = me();
        if (!m || !m.admin) { openAccount(); return; }
        if ($('accAdmWrap')) return;
        const w = document.createElement('div');
        w.id = 'accAdmWrap';
        w.className = 'svm-backdrop acc-back';
        w.innerHTML = `<div class="svm-card acc-adm" role="dialog">
            <div class="svm-head"><b><i class="fa-solid fa-users-gear"></i> 사용자 관리 <small>지정한 사람만 쓰게 하기</small></b><button type="button" class="svm-x" data-r="x">✕</button></div>
            <div class="svm-body">
                <div class="acc-sec acc-gate-sec" id="accGateSec"></div>
                <div class="acc-sec"><div class="acc-sec-h"><b>사용 요청</b> <small>로그인한 뒤 [사용 요청]을 보낸 사람</small></div><div id="accReqList"></div></div>
                <div class="acc-sec"><div class="acc-sec-h"><b>허용 명단</b> <small id="accUserCnt"></small></div>
                    <div class="acc-add"><input class="svm-input" id="accAddEmail" type="email" placeholder="이메일 (구글 계정 또는 가입한 이메일)"><input class="svm-input" id="accAddName" placeholder="이름"><select class="svm-input" id="accAddRole"><option value="user">사용자 (수정 가능)</option><option value="ro">사용자 (읽기 전용)</option><option value="admin">관리자</option></select><button type="button" class="svm-btn primary" id="accAddGo"><i class="fa-solid fa-plus"></i> 추가</button></div>
                    <div class="acc-tbl" id="accUserList"></div>
                </div>
                <p class="svm-note">· 명단에 넣을 때는 그 사람이 로그인에 쓸 이메일 그대로 넣습니다(구글 로그인 = Gmail 주소). · 관리자는 명단을 고치고 사용 요청을 허용합니다. · 사람마다 <b>수정 권한</b>을 체크합니다(체크를 모두 끄면 읽기 전용: 보기·검색·내려받기·인쇄만). 클라우드 규칙이 막으므로 화면을 고쳐도 저장되지 않습니다. 관리자는 늘 모두 수정. · 퇴사·분실 때는 [삭제]하면 그 사람은 더 이상 쓸 수 없습니다(3단계 클라우드 잠금 뒤부터 완전히).</p>
                <div class="acc-msg" id="accAdmMsg"></div>
            </div></div>`;
        document.body.appendChild(w);
        if (window.L) { L.DomEvent.disableClickPropagation(w); L.DomEvent.disableScrollPropagation(w); }
        w.addEventListener('click', (e) => { if (e.target === w) closeAdmin(); });
        w.querySelector('[data-r="x"]').onclick = closeAdmin;
        document.addEventListener('keydown', escAdm, true);
        $('accAddGo').onclick = addUser;
        $('accAddName').addEventListener('keydown', (e) => { if (e.key === 'Enter') addUser(); });
        renderAdmin();
    }
    function admSay(t, bad) { const el = $('accAdmMsg'); if (el) { el.textContent = t || ''; el.classList.toggle('bad', !!bad); } }
    function renderAdmin() {
        const m = me();
        if (!$('accUserList')) return;
        if (!m || !m.admin) { closeAdmin(); return; }
        // 로그인 필수(시험)
        $('accGateSec').innerHTML = `<label class="acc-gate"><input type="checkbox" id="accGateChk"${st.gate ? ' checked' : ''}> <b>로그인 필수 (시험)</b></label>
            <div class="svm-note">켜면 명단에 없는 사람은 화면에서 로그인 창만 보입니다. 화면에서만 막는 것이라, 진짜 잠금은 3단계(클라우드 규칙)에서 됩니다. 직원들이 모두 로그인해 보고 명단이 맞는지 확인할 때 켜 보세요.</div>`;
        $('accGateChk').onchange = async (e) => {
            const on = e.target.checked;
            if (on && !confirm('명단에 없는 사람은 이 사이트를 쓸 수 없게 됩니다. 켤까요?')) { e.target.checked = false; return; }
            try { await ref('config/gate').set(on); admSay(on ? '로그인 필수를 켰습니다.' : '로그인 필수를 껐습니다.'); } catch (er) { e.target.checked = !on; admSay('바꾸지 못했습니다: ' + (er && er.message), true); }
        };
        // 사용 요청
        const reqs = Object.entries(st.requests).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
        $('accReqList').innerHTML = reqs.length ? reqs.map(([uid, r]) => `<div class="acc-req-row"><span><b>${esc(r.name || '-')}</b> <small>${esc(r.email)}</small> <small class="acc-dim">${fmtAt(r.at)}</small>${st.users[keyOf(r.email)] ? ' <span class="acc-badge ok">이미 명단에 있음</span>' : ''}</span><span><button type="button" class="svm-btn primary" data-ok="${esc(uid)}">허용</button><button type="button" class="svm-btn" data-no="${esc(uid)}">거절</button></span></div>`).join('') : '<div class="acc-empty">새 요청이 없습니다.</div>';
        $('accReqList').querySelectorAll('[data-ok]').forEach((b) => { b.onclick = () => approve(b.dataset.ok); });
        $('accReqList').querySelectorAll('[data-no]').forEach((b) => { b.onclick = () => reject(b.dataset.no); });
        // 명단
        const list = Object.entries(st.users).filter(([, r]) => r && r.email).sort((a, b) => (a[1].role === 'admin' ? 0 : 1) - (b[1].role === 'admin' ? 0 : 1) || String(a[1].name || '').localeCompare(String(b[1].name || ''), 'ko'));
        $('accUserCnt').textContent = `${list.length}명 (관리자 ${adminCount()})`;
        const mine = keyOf(m.email);
        $('accUserList').innerHTML = `<div class="acc-tr acc-th"><span>이름</span><span>이메일</span><span>권한</span><span>추가</span><span>마지막 접속</span><span></span></div>` +
            list.map(([k, r]) => `<div class="acc-tr${k === mine ? ' acc-me-row' : ''}" data-k="${esc(k)}">
                <span><input class="acc-in" data-f="name" value="${esc(r.name || '')}" title="눌러서 이름 고치기"></span>
                <span class="acc-em" title="${esc(r.email)}">${esc(r.email)}</span>
                <span><select class="acc-in" data-f="role"${k === mine ? ' disabled title="자기 권한은 바꿀 수 없습니다"' : ''}><option value="user"${r.role !== 'admin' ? ' selected' : ''}>사용자</option><option value="admin"${r.role === 'admin' ? ' selected' : ''}>관리자</option></select></span>
                <span class="acc-dim" title="${esc(r.by || '')}">${fmtAt(r.at).slice(0, 10)}</span>
                <span class="acc-dim">${st.seen[k] ? fmtAt(st.seen[k].at) : '아직 없음'}</span>
                <span>${k === mine ? '' : `<button type="button" class="acc-del" data-del="${esc(k)}" title="명단에서 빼기"><i class="fa-solid fa-trash-can"></i></button>`}</span>
                ${permRow(k, r)}</div>`).join('');
        $('accUserList').querySelectorAll('.acc-in').forEach((el) => {
            el.onchange = async () => {
                const k = el.closest('[data-k]').dataset.k, f = el.dataset.f, v = el.value.trim();
                if (f === 'role' && v !== 'admin' && st.users[k] && st.users[k].role === 'admin' && adminCount() <= 1) { el.value = 'admin'; admSay('관리자는 한 명 이상 있어야 합니다.', true); return; }
                try { await ref('users/' + k + '/' + f).set(v); admSay('고쳤습니다.'); } catch (e) { admSay('고치지 못했습니다: ' + (e && e.message), true); }
            };
        });
        $('accUserList').querySelectorAll('[data-perm]').forEach((el) => { el.onchange = () => setPerm(el.closest('[data-k]').dataset.k, el.dataset.perm, el.checked); });
        $('accUserList').querySelectorAll('[data-pall]').forEach((b) => { b.onclick = () => setPerm(b.closest('[data-k]').dataset.k, '*', b.dataset.pall === '1'); });
        $('accUserList').querySelectorAll('[data-del]').forEach((b) => {
            b.onclick = async () => {
                const k = b.dataset.del, r = st.users[k];
                if (!r) return;
                if (r.role === 'admin' && adminCount() <= 1) { admSay('마지막 관리자는 뺄 수 없습니다.', true); return; }
                if (!confirm(`${r.name || ''} (${r.email}) 을(를) 허용 명단에서 뺄까요?`)) return;
                try { await ref('users/' + k).remove(); admSay('명단에서 뺐습니다.'); } catch (e) { admSay('빼지 못했습니다: ' + (e && e.message), true); }
            };
        });
    }
    function permRow(k, r) {
        const P = permOf(r), adm = r.role === 'admin', all = PERMS.every(([x]) => P[x]), none = !P.any;
        return `<div class="acc-perm${adm ? ' adm' : ''}"><b>${adm ? '관리자: 모두 수정' : none ? '<span class="acc-ro-tag">읽기 전용</span>' : all ? '수정' : '일부 수정'}</b>
            ${PERMS.map(([x, n, d]) => `<label title="${esc(d)}"><input type="checkbox" data-perm="${x}" ${P[x] ? 'checked' : ''} ${adm ? 'disabled' : ''}> ${n}</label>`).join('')}
            ${adm ? '' : `<button type="button" class="acc-pbtn" data-pall="1" ${all ? 'disabled' : ''}>모두 수정</button><button type="button" class="acc-pbtn" data-pall="0" ${none ? 'disabled' : ''}>읽기 전용</button>`}</div>`;
    }
    async function setPerm(k, area, on) {
        const r = st.users[k];
        if (!r || r.role === 'admin') return;
        const P = permOf(r);
        if (area === '*') PERMS.forEach(([x]) => { P[x] = on; }); else P[area] = on;
        P.any = PERMS.some(([x]) => P[x]);
        const all = PERMS.every(([x]) => P[x]);
        try {
            await ref('users/' + k + '/perm').set(all ? null : P);       // 모두 수정 = 칸 없앰(예전 명단과 같음)
            admSay(`${r.name || r.email}: ${all ? '모두 수정 가능' : P.any ? PERMS.filter(([x]) => P[x]).map(([, n]) => n).join('·') + ' 수정 가능' : '읽기 전용'}으로 바꿨습니다.`);
        } catch (e) { admSay('바꾸지 못했습니다: ' + (e && e.message), true); renderAdmin(); }
    }
    async function putUser(email, name, role, by, perm) {
        const k = keyOf(email);
        const prev = st.users[k];
        await ref('users/' + k).set({ email: email.trim().toLowerCase(), name: name || (prev && prev.name) || email.split('@')[0], role: role || (prev && prev.role) || 'user', at: (prev && prev.at) || Date.now(), by, note: (prev && prev.note) || '', perm: perm !== undefined ? perm : (prev && prev.perm) || null });
    }
    async function addUser() {
        const m = me(), em = ($('accAddEmail').value || '').trim(), nm = ($('accAddName').value || '').trim(), sel = $('accAddRole').value, role = sel === 'admin' ? 'admin' : 'user';
        const perm = sel === 'ro' ? Object.fromEntries(PERMS.map(([x]) => [x, false]).concat([['any', false]])) : sel === 'admin' ? null : undefined;
        if (!okEmail(em)) { admSay('이메일을 확인해 주세요.', true); return; }
        if (st.users[keyOf(em)] && !confirm('이미 명단에 있는 이메일입니다. 이름·권한을 새로 적은 대로 바꿀까요?')) return;
        try {
            await putUser(em, nm, role, m.name, perm);
            $('accAddEmail').value = ''; $('accAddName').value = '';
            Object.entries(st.requests).forEach(([uid, r]) => { if (keyOf(r.email) === keyOf(em)) ref('requests/' + uid).remove().catch(() => {}); });
            admSay(`${em} 을(를) 명단에 넣었습니다.`);
        } catch (e) { admSay('넣지 못했습니다: ' + (e && e.message), true); }
    }
    async function approve(uid) {
        const r = st.requests[uid], m = me();
        if (!r) return;
        const nm = prompt(`${r.email} 을(를) 허용합니다. 명단에 쓸 이름:`, r.name || '');
        if (nm === null) return;
        try { await putUser(r.email, nm.trim(), 'user', m.name); await ref('requests/' + uid).remove(); admSay(`${r.email} 을(를) 허용했습니다.`); } catch (e) { admSay('허용하지 못했습니다: ' + (e && e.message), true); }
    }
    async function reject(uid) {
        const r = st.requests[uid];
        if (!r || !confirm(`${r.email} 의 요청을 거절할까요?`)) return;
        try { await ref('requests/' + uid).remove(); } catch (e) { admSay('지우지 못했습니다: ' + (e && e.message), true); }
    }

    // ── 로그인 필수(시험) 화면 ──
    function renderGate() {
        const m = me();
        const pending = m && st.denied && !m.listed && !st.notMine;      // 자기 칸을 아직 읽는 중
        const block = !pending && (st.gate || st.denied || st.need) && st.loaded && st.authReady && !(m && m.allowed);
        let g = $('accGate');
        document.body.classList.toggle('acc-gated', block);
        if (!block) { if (g) g.remove(); return; }
        if (!g) {
            g = document.createElement('div');
            g.id = 'accGate';
            g.innerHTML = `<div class="acc-gate-card"><div class="acc-gate-logo"><i class="fa-solid fa-water"></i> 김해시 관망관리</div><div id="accGateBody"></div></div>`;
            document.body.appendChild(g);
        }
        const body = $('accGateBody');
        const k = m ? 'w:' + m.email + m.verified + m.name : 'o';
        if (body.dataset.k === k) return;
        body.dataset.k = k;
        body.innerHTML = m && !m.verified
            ? `<p><b>${esc(m.name)}</b> (${esc(m.email)})<br>가입한 이메일로 보낸 인증 메일의 링크를 누른 뒤 [인증했어요]를 누르세요.</p><div class="acc-row"><button type="button" class="svm-btn primary" id="accVerOk">인증했어요</button><button type="button" class="svm-btn" id="accVerRe">인증 메일 다시 보내기</button><button type="button" class="svm-btn" id="accGateOut">다른 계정으로 로그인</button></div><div class="acc-msg" id="accMsg"></div>`
            : m
            ? `<p><b>${esc(m.name)}</b> (${esc(m.email)})<br>허용 명단에 없는 계정입니다. 관리자에게 사용 요청을 보내 주세요.</p><div class="acc-row"><button type="button" class="svm-btn primary" id="accGateReq">사용 요청 보내기</button><button type="button" class="svm-btn" id="accGateOut">다른 계정으로 로그인</button></div><div class="acc-msg" id="accMsg"></div>`
            : `<p>지정한 사람만 쓸 수 있습니다. 로그인해 주세요.</p>${loginFormHtml()}`;
        if (m) {
            if ($('accGateReq')) $('accGateReq').onclick = requestAccess;
            if ($('accVerOk')) { $('accVerOk').onclick = recheckVerify; $('accVerRe').onclick = resendVerify; }
            $('accGateOut').onclick = () => { const a = auth(); if (a) a.signOut(); };
        } else {
            $('accGoogle').onclick = google;
            $('accLogin').onclick = () => emailLogin(false);
            $('accJoin').onclick = () => { const b = $('accJoinBox'); b.hidden = !b.hidden; };
            $('accJoinGo').onclick = () => emailLogin(true);
            $('accReset').onclick = resetPw;
        }
    }

    // ── 시작 ──
    function start() {
        try { guardWrites(); } catch (e) { console.warn('[접근관리] 저장 막기 준비 실패', e); }
        const b = $('btnAccount');
        if (b) b.addEventListener('click', openAccount);
        let tries = 0;
        (function wait() {
            if (begun) return;
            if (!auth() || !db()) { if (tries++ < 80) setTimeout(wait, 150); else { st.authErr = 'no-auth'; renderChip(); } return; }
            begin();
        })();
        renderChip();
    }
    let begun = false;
    function begin() {
        try { guardWrites(); } catch (e) {}
        if (begun) return;
        begun = true;
        const a = auth();
        let seq = 0;
        a.onAuthStateChanged(async (u) => {
            const my = ++seq;
            // 메일 인증을 막 마친 계정: 예전 확인표(최대 1시간)에는 '미인증'으로 남아 있어 새로 받음
            if (u && u.emailVerified && u.getIdTokenResult) { try { const r = await u.getIdTokenResult(); if (r.claims && r.claims.email_verified === false) await u.getIdToken(true); } catch (e) {} }
            if (my !== seq) return;
            onAuth(u);
            release();
        });
        listen();
        if (a.getRedirectResult) a.getRedirectResult().catch((e) => console.warn('[접근관리] 로그인 돌아오기:', authMsg(e)));
    }
    // 로그인 확인표: 클라우드를 직접 주소로 읽는 화면(9.일정표)이 씀. 로그인 안 했으면 ''
    async function token() {
        for (let i = 0; i < 50 && !st.authReady; i++) await new Promise((r) => setTimeout(r, 100));
        const a = auth(), u = a && a.currentUser;
        return u && u.getIdToken ? u.getIdToken() : '';
    }

    // ── 읽기 전용 칸에 저장하려 할 때: 클라우드가 거절하기 전에 알림 (진짜 막는 것은 규칙) ──
    let toastT = 0;
    function roToast(path) {
        const a = areaOf(path) || [], n = PERMS.filter(([k]) => a.includes(k)).map(([, x]) => x).join('·') || '이 자료';
        let t = $('accRoToast');
        if (!t) { t = document.createElement('div'); t.id = 'accRoToast'; t.className = 'acc-ro-toast'; document.body.appendChild(t); }
        t.innerHTML = `<i class="fa-solid fa-lock"></i> <b>${esc(n)}</b> 수정 권한이 없어 저장하지 않았습니다. (관리자에게 권한 요청)`;
        t.classList.add('on');
        clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 4500);
    }
    function denied(path) {
        roToast(path);
        return Promise.reject(Object.assign(new Error('수정 권한이 없습니다 (읽기 전용)'), { code: 'PERMISSION_DENIED' }));
    }
    function guardWrites() {
        const R = window.firebase && firebase.database && firebase.database.Reference && firebase.database.Reference.prototype;
        if (!R || R.__accGuard) return;
        R.__accGuard = true;
        const pathOf = (r) => { try { return decodeURIComponent(r.toString().slice(r.root.toString().length)); } catch (e) { return ''; } };
        const join = (a, b) => (a ? a.replace(/\/$/, '') + '/' : '') + String(b).replace(/^\//, '');
        ['set', 'remove', 'setWithPriority', 'transaction'].forEach((f) => {
            const o = R[f];
            if (typeof o !== 'function') return;
            R[f] = function (...a) { const p = pathOf(this); return canWrite(p) ? o.apply(this, a) : denied(p); };
        });
        const up = R.update;
        R.update = function (u, ...a) {
            const base = pathOf(this), bad = u && typeof u === 'object' ? Object.keys(u).map((k) => join(base, k)).find((p) => !canWrite(p)) : (!canWrite(base) && base);
            return bad ? denied(bad) : up.call(this, u, ...a);
        };
        const push = R.push;
        R.push = function (v, ...a) { if (v !== undefined && !canWrite(pathOf(this))) { const r = push.call(this); const pr = denied(pathOf(this)); r.then = pr.then.bind(pr); r.catch = pr.catch.bind(pr); return r; } return push.call(this, v, ...a); };
    }

    window.Access = {
        me, keyOf, openAccount, openAdmin, hold, token, PERMS, areaOf, canWrite, _guard: guardWrites,
        can: (area) => { const m = me(); return !!(m && m.allowed && m.perm[area]); },
        isAllowed: () => { const m = me(); return !!(m && m.allowed); },
        // 확실히 나간 사람(로그아웃 · 명단에서 빠짐). 인터넷이 끊겨 아직 모르는 때는 false
        isOut: () => { if (!st.authReady) return false; const m = me(); if (!m) return true; return st.loaded && !m.listed && (!st.denied || st.notMine); },
        // 자료가 클라우드에만 있을 때: 로그인 화면을 띄움
        needLogin: () => { if (st.need) return; st.need = true; refresh(); },
        _state: st, BASE
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
