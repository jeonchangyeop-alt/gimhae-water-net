/**
 * 김해관망관리 - 8.블록현황도 '단수 안내문' (js/blockNotice.js, 2026-12-12 사용자 요청)
 *
 * 양식 = 사용자 제공 한글 파일 `안내문(내외5).hwp` (A4 세로 한 장):
 *   제목 상자(상수도 시설 긴급 점검을 위한 단수 안내 + 인사·근거 문단) / ■ 단수 일시 / ※ 안내(빨강) / ■ 단수 지역 : 김해시 ○○동 일원 + (주요 지명)
 *   / ■ 시행 사유 / 블록 위치도 / ■ 주민 협조 및 주의 사항(▶ 4줄 표) / ■ 문의처(대행사 ☎ · 상하수도사업소 ☎)
 * 창: 관망관리 조서·대장 창처럼 떠 있는 창(제목줄 끌어 이동, 가장자리 끌어 크기, 두 번 누르면 처음 자리).
 *   · 안내문 글은 모두 그 자리에서 눌러 고침(contenteditable). 일시는 위 날짜·시각 칸으로 만들거나 글을 바로 고침.
 *   · 단수 지역(행정구역) = 블록 안 부과 수용가 지번 주소의 동(읍·면 리) 중 많은 것, 주요 지명 = 블록 안 학교·공공시설·아파트 등(서→동 순)
 *   · 위치도 = 블록현황도와 같은 지도(BlockSheet.buildLocMap)에서 시설물은 빼고 대수용가 이름(단지당 하나)·주요 지명(학교·공공시설)만, 안에서 끌기·휠로 맞춤
 *   · A4 양쪽 모아찍기(2쪽/1장) 뒤 잘라 쓰므로 여백은 최소, 글자는 크게
 *   · 고친 글: 블록마다(일시·지역·지명·사유·제목) / 공통(본문·주의 사항·문의처) localStorage bs_notice_v1
 *   · 인쇄·PDF: A4 세로 한 장 (@page bnA4)
 */
(function () {
    'use strict';

    const LS = 'bs_notice_v1', LS_GEO = 'bs_notice_geo_v1';
    const PAGE_W = 794, PAGE_H = 1123;   // A4 세로 96dpi
    const $ = (id) => document.getElementById(id);
    const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

    // 공통 문구 (한글 양식 그대로). 고치면 공통으로 기억
    const DEF_COMMON = {
        greet: '평소 상수도 행정에 협조해 주심에 감사드립니다.',
        p1: '본 점검은 <b class="bn-blue">수도법 제21조</b> 및 <b class="bn-blue">김해시 수도 급수 조례</b>에 의거하여, 깨끗하고 안정적인 수돗물 공급을 위한 “상수도 관망 시설점검”을 실시합니다.',
        p2: '해당작업은 유수율 향상과 수질 관리를 위한 <b class="bn-blue">공익 목적의 필수 공정</b>으로, 관련 법규에 따라 사전 공지 후 일시적인 단수를 시행하오니 주민 여러분의 넓은 양해와 대비를 부탁드립니다.',
        note: '※ 지역별 순차적으로 단수 진행 예정이며, 단수 일정 및 단수시간은 지역별 상이할 수 있음.',
        c1: '사전 대비 : 단수 시간 전 사용할 수돗물을 미리 충분히 확보(저수)하여 주시고, 혼탁수 유입방지를 위해 계량기 전단밸브를 차단하여 주시기 바랍니다.',
        c2: '기기 관리 : 단수 중에는 수돗물을 사용하는 가전제품(정수기, 세탁기 등)과 온수의 사용을 자제하여 주십시오.',
        c3: '복구 후 주의 : 급수 재개 시 일시적으로 흐린 물(탁수)이나 공기가 나올 수 있습니다. 사전에 차단하신 밸브는 천천히 개방하여 주시기 바라며, 충분히 방류하신 후 투명함을 확인하고 사용하시기 바랍니다.',
        c4: '본 작업은 관련 법령에 따른 필수 점검으로, 사전 공지된 시간 내 발생하는 영업 손실이나 부주의로 인한 기기 고장 등은 배상이 어려울 수 있으니 주민 여러분의 각별한 대비를 부탁드립니다.',
        org1: '대 행 사',
        tel1: '010-9411-3291',
        org2: '상하수도<br>사 업 소',
        tel2: '055-330-3896'
    };
    const DEF_BLK = { title: '상수도 시설 긴급 점검을 위한 단수 안내', reason: '상수도 시설 긴급 점검' };

    let store = { common: {}, blk: {} };
    try { store = Object.assign(store, JSON.parse(localStorage.getItem(LS) || '{}')); } catch (e) {}
    store.common = store.common || {}; store.blk = store.blk || {};
    const save = () => { try { localStorage.setItem(LS, JSON.stringify(store)); } catch (e) {} };

    let win = null, blk = null, S = null, nmap = null;

    // ───────────────────────── 자동으로 채우는 값 ─────────────────────────
    const WD = ['일', '월', '화', '수', '목', '금', '토'];
    const pad = (x) => String(x).padStart(2, '0');
    const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    function defaultTime() {
        const a = new Date(); a.setDate(a.getDate() + 1);
        const b = new Date(a); b.setDate(b.getDate() + 1);
        return { d1: ymd(a), t1: '23:00', d2: ymd(b), t2: '05:00' };
    }
    // '2026년 12월 17~18일(목~금) 23:00 ~ 05:00 (약 6시간)'
    function dateText(t) {
        const a = new Date(`${t.d1}T${t.t1 || '00:00'}`), b = new Date(`${t.d2 || t.d1}T${t.t2 || '00:00'}`);
        if (isNaN(a) || isNaN(b)) return '';
        const hrs = Math.round((b - a) / 36e5 * 10) / 10;
        const dur = hrs > 0 ? ` (약 ${hrs % 1 ? hrs.toFixed(1) : hrs}시간)` : '';
        const same = ymd(a) === ymd(b);
        if (same) return `${a.getFullYear()}년 ${a.getMonth() + 1}월 ${a.getDate()}일(${WD[a.getDay()]}) ${t.t1} ~ ${t.t2}${dur}`;
        if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth())
            return `${a.getFullYear()}년 ${a.getMonth() + 1}월 ${a.getDate()}~${b.getDate()}일(${WD[a.getDay()]}~${WD[b.getDay()]}) ${t.t1} ~ ${t.t2}${dur}`;
        return `${a.getFullYear()}년 ${a.getMonth() + 1}월 ${a.getDate()}일(${WD[a.getDay()]}) ${t.t1} ~ ${b.getFullYear() !== a.getFullYear() ? b.getFullYear() + '년 ' : ''}${b.getMonth() + 1}월 ${b.getDate()}일(${WD[b.getDay()]}) ${t.t2}${dur}`;
    }

    // 영향권 행정구역: 블록 안 수용가 지번 주소(oaddr)의 동 / 읍·면 + 리
    function areaOf(st) {
        const cnt = new Map();
        (st.consumers || []).forEach(c => {
            const t = String(c.oaddr || '').trim().split(/\s+/);
            if (!t[0]) return;
            let k = '';
            if (/[읍면]$/.test(t[0]) && t[1] && /리$/.test(t[1])) k = `${t[0]} ${t[1]}`;
            else if (/(동|가|읍|면)$/.test(t[0]) || /동\d*가$/.test(t[0])) k = t[0];
            if (k) cnt.set(k, (cnt.get(k) || 0) + 1);
        });
        const tot = [...cnt.values()].reduce((a, b) => a + b, 0);
        if (!tot) return '';
        const list = [...cnt.entries()].sort((a, b) => b[1] - a[1]);
        // 수용가의 8% 넘는 곳(최대 4곳), 적어도 1곳
        const pick = list.filter(([, n], i) => i === 0 || n / tot >= 0.08).slice(0, 4).map(([k]) => k);
        return pick.join(', ');
    }

    // 주요 지명 (한글 양식처럼 '(우암초~김해문화의전당~대우그린,동부 아파트)'):
    //   학교·문화시설·공공기관 = 카카오 장소 분류 검색(SC4·CT1·PO3)으로 블록 경계 안만 (서→동), 아파트 = 블록 안 부과 수용가 이름(사용량 큰 순) 묶어서 뒤에
    const pip = (lat, lng, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const yi = poly[i][0], xi = poly[i][1], yj = poly[j][0], xj = poly[j][1]; if (((yi > lat) !== (yj > lat)) && (lng < (xj - xi) * (lat - yi) / (yj - yi) + xi)) c = !c; } return c; };
    const polyOf = (b) => (b.coordinates || []).map(p => (Array.isArray(p) ? p : [p.lat, p.lng]));
    const APT_RE = /(아파트|APT|@|단지|타운|맨션|빌리지|하이츠|캐슬|자이|푸르지오|힐스테이트|e편한|래미안|휴먼시아|주공|부영|그린빌|[0-9]A$)/i;
    const PUBLIC_RE = /(초등학교|중학교|고등학교|대학교|행정복지센터|주민센터|문화의전당|도서관|체육관|시청|구청|법원|경찰서|소방서|우체국|보건소|역$|터미널)/;
    const SKIP_PLACE = /(CGV|롯데시네마|메가박스|어린이집|유치원|학원|지구대|파출소|ATM|주차장)/i;
    const shortSchool = (n) => n.replace(/초등학교$/, '초').replace(/중학교$/, '중').replace(/고등학교$/, '고');
    function aptName(raw) {
        let n = String(raw || '')
            .replace(/\(주\)|㈜|주식회사|\(재\)|\(사\)|재단법인|사회복지법인|의료법인|입주자대표회의/g, ' ')
            .replace(/\s*(관리사무소|관리소|관리실|관리단|관리주체|사무소|공용|경비실|노인정|경로당|상가동|상가|어린이집)\s*$/g, '')
            .replace(/\s*(관리사무소|관리소|관리실|공용|상가)\s*$/g, '')
            .replace(/\s*\d+동\s*$/, '')
            .replace(/(@|APT|\bA)$/i, '아파트').replace(/(\d)A$/i, '$1차아파트')
            .replace(/\s+/g, '').trim();
        if (!/(아파트|빌|타운|맨션|하이츠|캐슬|자이|푸르지오|힐스테이트|래미안)$/.test(n)) n += (/단지$/.test(n) ? '' : '아파트');
        return n;
    }
    function aptList(st) {
        const seen = new Map();
        (st.consumers || []).forEach(c => {
            const raw = String(c.name || '');
            if (!raw || !APT_RE.test(raw) || PUBLIC_RE.test(raw)) return;
            const nm = aptName(raw);
            if (nm.length < 3) return;
            const key = nm.replace(/\d+차|\d+단지|아파트|\s/g, '');
            const o = seen.get(key);
            const day = Number(c.day) || 0;
            if (!o) seen.set(key, { nm, day, lng: c.lng });
            else { o.day += day; if (nm.length < o.nm.length) o.nm = nm; }
        });
        return [...seen.values()].sort((a, b) => b.day - a.day);
    }
    function publicFromConsumers(st) {
        const out = [], seen = new Set();
        (st.consumers || []).forEach(c => {
            const raw = String(c.name || '').replace(/\(주\)|㈜/g, '').trim();
            if (!PUBLIC_RE.test(raw)) return;
            const nm = shortSchool(raw.replace(/\s*(관리실|행정실|급식실|본관|별관|공용)\s*$/, '').replace(/\s+/g, ''));
            if (seen.has(nm)) return;
            seen.add(nm);
            out.push({ nm, lng: c.lng });
        });
        return out;
    }
    function joinMarks(pub, apts) {
        const p = pub.slice(0, 4).sort((a, b) => a.lng - b.lng).map(o => o.nm);
        const a = apts.slice(0, Math.max(2, 5 - p.length)).map(o => o.nm);
        let aTxt = '';
        if (a.length) aTxt = a.every(n => /아파트$/.test(n)) && a.length > 1 ? `${a.map(n => n.replace(/아파트$/, '')).join(',')} 아파트` : a.join(',');
        return p.concat(aTxt ? [aTxt] : []).join('~');
    }
    function landmarksOf(st) { return joinMarks(publicFromConsumers(st), aptList(st)); }

    // 카카오 장소 분류 검색 (블록 테두리 상자 → 경계 안만, 분류마다 3쪽까지)
    const kakaoCache = new Map();
    function kakaoPlaces(b) {
        if (kakaoCache.has(b.id)) return kakaoCache.get(b.id);
        const pr = new Promise((resolve) => {
            const K = window.kakao && kakao.maps && kakao.maps.services;
            if (!K || !K.Places) { resolve(null); return; }
            const poly = polyOf(b);
            if (poly.length < 3) { resolve(null); return; }
            const la = poly.map(p => p[0]), ln = poly.map(p => p[1]);
            const rect = `${Math.min(...ln)},${Math.min(...la)},${Math.max(...ln)},${Math.max(...la)}`;
            const P = new K.Places();
            const one = (code) => new Promise(res => {
                const acc = [];
                let pages = 0;
                const timer = setTimeout(() => res(acc), 4000);
                try {
                    P.categorySearch(code, (d, s, pg) => {
                        if (s === K.Status.OK) acc.push(...d);
                        pages++;
                        if (s === K.Status.OK && pg && pg.hasNextPage && pages < 3) pg.nextPage();
                        else { clearTimeout(timer); res(acc); }
                    }, { rect });
                } catch (e) { clearTimeout(timer); res(acc); }
            });
            Promise.all(['SC4', 'CT1', 'PO3'].map(one)).then(([sc, ct, po]) => {
                const out = [], seen = new Set();
                const add = (d, kind) => {
                    const lat = +d.y, lng = +d.x;
                    if (!pip(lat, lng, poly)) return;
                    let nm = String(d.place_name || '').trim();
                    if (SKIP_PLACE.test(nm)) return;
                    if (kind === 'ct') nm = nm.split(/\s+/)[0];          // '김해문화의전당 마루홀' → '김해문화의전당'
                    if (kind === 'po') {                                  // 공공기관은 주요한 것만, '창원지방법원 김해시법원' → '김해시법원'
                        const parts = nm.split(/\s+/).filter(w => PUBLIC_RE.test(w));
                        if (!parts.length) return;
                        nm = parts[parts.length - 1];
                    }
                    if (kind === 'sc' && !/(초등학교|중학교|고등학교|대학교)$/.test(nm)) return;
                    nm = shortSchool(nm.replace(/\s+/g, ''));
                    if (seen.has(nm)) return;
                    seen.add(nm);
                    out.push({ nm, lat, lng, kind });
                };
                sc.forEach(d => add(d, 'sc')); ct.forEach(d => add(d, 'ct')); po.forEach(d => add(d, 'po'));
                resolve(out);
            });
        });
        kakaoCache.set(b.id, pr);
        return pr;
    }
    // 카카오 결과가 오면 (그 블록의 지명을 직접 고치지 않았을 때만) 지명 줄을 바꿈
    function upgradeMarks(b) {
        const st = S && S.st;
        kakaoPlaces(b).then(list => {
            if (!list || !list.length || !blk || blk.id !== b.id || !isOpen()) return;
            if ((store.blk[b.id] || {}).marks !== undefined) return;
            const txt = joinMarks(list, aptList(st || { consumers: [] }));
            const el = win.querySelector('.bn-ed[data-k="marks"]');
            if (el && txt && document.activeElement !== el) el.textContent = `(${txt})`;
        });
    }

    // ───────────────────────── 값 읽기·쓰기 ─────────────────────────
    function bv(k) {   // 블록 값
        const b = store.blk[blk.id] || {};
        if (b[k] !== undefined) return b[k];
        if (k === 'time') return dateText(timeOf());
        if (k === 'area') return S ? `김해시 ${areaOf(S.st) || ''} 일원` : '김해시 ○○동 일원';
        if (k === 'marks') { const m = S ? landmarksOf(S.st) : ''; return m ? `(${m})` : ''; }
        return DEF_BLK[k] || '';
    }
    function cv(k) { return store.common[k] !== undefined ? store.common[k] : (DEF_COMMON[k] || ''); }
    function timeOf() { return Object.assign(defaultTime(), (store.blk[blk.id] || {}).t || {}); }
    const BLK_KEYS = new Set(['title', 'time', 'area', 'marks', 'reason']);
    function setVal(k, html) {
        if (BLK_KEYS.has(k)) (store.blk[blk.id] = store.blk[blk.id] || {})[k] = html;
        else store.common[k] = html;
        save();
    }

    // ───────────────────────── 안내문 한 장 ─────────────────────────
    const ed = (k, html, cls, tag) => `<${tag || 'span'} class="bn-ed ${cls || ''}" data-k="${k}" contenteditable="true" spellcheck="false">${html}</${tag || 'span'}>`;
    function pageHtml() {
        const cs = ['c1', 'c2', 'c3', 'c4'];
        return `<div class="bn-page">
            <div class="bn-head">
                <div class="bn-title-wrap"><div class="bn-title">${ed('title', esc(bv('title')))}</div></div>
                <div class="bn-greet">${ed('greet', cv('greet'), '', 'div')}</div>
                <div class="bn-p">${ed('p1', cv('p1'), '', 'div')}</div>
                <div class="bn-p">${ed('p2', cv('p2'), '', 'div')}</div>
            </div>
            <div class="bn-item"><b>■</b> 단수 일시 : ${ed('time', esc(bv('time')))}</div>
            <div class="bn-note">${ed('note', cv('note'), '', 'div')}</div>
            <div class="bn-item"><b>■</b> 단수 지역 : ${ed('area', esc(bv('area')))}</div>
            <div class="bn-marks">${ed('marks', esc(bv('marks')), '', 'div')}</div>
            <div class="bn-item"><b>■</b> 시행 사유 : ${ed('reason', esc(bv('reason')))}</div>
            <div class="bn-mapbox"><div class="bn-map"></div></div>
            <div class="bn-item"><b>■</b> 주민 협조 및 주의 사항</div>
            <table class="bn-caut">${cs.map(k => `<tr><td class="bn-tri">▶</td><td>${ed(k, cv(k), '', 'div')}</td></tr>`).join('')}</table>
            <div class="bn-item"><b>■</b> 문 의 처</div>
            <div class="bn-contact">
                <span class="bn-org">${ed('org1', cv('org1'))}</span><span class="bn-tel">☎ ${ed('tel1', cv('tel1'))}</span>
                <span class="bn-org">${ed('org2', cv('org2'))}</span><span class="bn-tel">☎ ${ed('tel2', cv('tel2'))}</span>
            </div>
        </div>`;
    }

    // ───────────────────────── 창 ─────────────────────────
    function readGeo() { try { return JSON.parse(localStorage.getItem(LS_GEO) || 'null'); } catch (e) { return null; } }
    function applyGeo(g) {
        if (!win || !g) return;
        const host = win.parentElement.getBoundingClientRect();
        const w = Math.max(360, Math.min(g.w, host.width)), h = Math.max(240, Math.min(g.h, host.height));
        const l = Math.max(0, Math.min(g.l, host.width - 80)), t = Math.max(0, Math.min(g.t, host.height - 40));
        Object.assign(win.style, { left: l + 'px', top: t + 'px', width: w + 'px', height: h + 'px', right: 'auto', bottom: 'auto' });
    }
    function curGeo() { const r = win.getBoundingClientRect(), hr = win.parentElement.getBoundingClientRect(); return { l: r.left - hr.left, t: r.top - hr.top, w: r.width, h: r.height }; }
    function initWin() {
        const head = win.querySelector('.bn-win-head');
        head.onpointerdown = (e) => {
            if (e.button || e.target.closest('button, input, select, label')) return;
            e.preventDefault();
            const g0 = curGeo(), x0 = e.clientX, y0 = e.clientY;
            try { head.setPointerCapture(e.pointerId); } catch (er) {}
            head.onpointermove = (ev) => applyGeo({ ...g0, l: g0.l + ev.clientX - x0, t: g0.t + ev.clientY - y0 });
            head.onpointerup = head.onpointercancel = () => { head.onpointermove = null; try { localStorage.setItem(LS_GEO, JSON.stringify(curGeo())); } catch (er) {} };
        };
        head.ondblclick = (e) => {
            if (e.target.closest('button, input, select, label')) return;
            ['left', 'top', 'width', 'height', 'right', 'bottom'].forEach(k => { win.style[k] = ''; });
            try { localStorage.removeItem(LS_GEO); } catch (er) {}
            fitScale();
        };
        win.querySelectorAll('[data-rs]').forEach(hd => {
            hd.onpointerdown = (e) => {
                e.preventDefault(); e.stopPropagation();
                const d = hd.dataset.rs, g0 = curGeo(), x0 = e.clientX, y0 = e.clientY;
                try { hd.setPointerCapture(e.pointerId); } catch (er) {}
                hd.onpointermove = (ev) => {
                    const dx = ev.clientX - x0, dy = ev.clientY - y0, g = { ...g0 };
                    if (d.includes('e')) g.w = g0.w + dx;
                    if (d.includes('s')) g.h = g0.h + dy;
                    if (d.includes('w')) { g.w = Math.max(360, g0.w - dx); g.l = g0.l + (g0.w - g.w); }
                    if (d.includes('n')) { g.h = Math.max(240, g0.h - dy); g.t = g0.t + (g0.h - g.h); }
                    applyGeo(g);
                    fitScale();
                };
                hd.onpointerup = hd.onpointercancel = () => { hd.onpointermove = null; try { localStorage.setItem(LS_GEO, JSON.stringify(curGeo())); } catch (er) {} };
            };
        });
    }
    // 화면 배율 (인쇄는 원래 크기). 2026-12-14 사용자 요청: Ctrl+휠로 창 안 배율을 줄이고 키워 안내문 전체를 봄
    //  viewMode 'w' = 창 폭에 맞춤(처음) · 'p' = 한 장 전체가 보이게 · 숫자 = 직접 고른 배율(0.2~2)
    const LS_ZOOM = 'bs_notice_zoom_v1';
    let viewMode = (() => { try { const v = localStorage.getItem(LS_ZOOM); return v === 'p' ? 'p' : (v && !isNaN(+v) ? +v : 'w'); } catch (e) { return 'w'; } })();
    const Z_MIN = 0.2, Z_MAX = 2;
    function curScale() {
        const body = win && win.querySelector('.bn-win-body');
        if (!body) return 1;
        if (viewMode === 'w') return Math.min(1, (body.clientWidth - 24) / PAGE_W);
        if (viewMode === 'p') return Math.max(Z_MIN, Math.min((body.clientWidth - 24) / PAGE_W, (body.clientHeight - 24) / PAGE_H));
        return viewMode;
    }
    function fitScale() {
        if (!win) return;
        const body = win.querySelector('.bn-win-body'), pg = win.querySelector('.bn-page');
        if (!body || !pg) return;
        const sc = curScale();
        pg.style.transform = `scale(${sc.toFixed(4)})`;
        pg.style.marginBottom = `${-(PAGE_H * (1 - sc))}px`;
        pg.style.marginRight = `${-(PAGE_W * (1 - sc))}px`;
        const zv = $('bnZoomV');
        if (zv) zv.textContent = `${Math.round(sc * 100)}%`;
        win.querySelectorAll('[data-zm]').forEach(b => b.classList.toggle('on', b.dataset.zm === String(viewMode)));
    }
    // 배율 바꾸기: (cx, cy) = 창 본문 안 기준점(마우스 위치) → 그 점이 그대로 있게 스크롤을 맞춤
    function setZoom(mode, cx, cy) {
        const body = win && win.querySelector('.bn-win-body');
        if (!body) return;
        const s0 = curScale();
        viewMode = typeof mode === 'number' ? Math.max(Z_MIN, Math.min(Z_MAX, Math.round(mode * 100) / 100)) : mode;
        try { localStorage.setItem(LS_ZOOM, String(viewMode)); } catch (e) {}
        const px = cx === undefined ? body.clientWidth / 2 : cx, py = cy === undefined ? 0 : cy;
        const ux = (body.scrollLeft + px - 12) / s0, uy = (body.scrollTop + py - 12) / s0;
        fitScale();
        const s1 = curScale();
        body.scrollLeft = Math.max(0, ux * s1 + 12 - px);
        body.scrollTop = viewMode === 'p' ? 0 : Math.max(0, uy * s1 + 12 - py);
    }
    function bindZoom() {
        const body = win.querySelector('.bn-win-body');
        // Ctrl(⌘)+휠 = 안내문 배율 (위치도 지도 위에서는 지도 미세 확대 그대로)
        body.addEventListener('wheel', (e) => {
            if (!(e.ctrlKey || e.metaKey)) return;
            if (e.target.closest && e.target.closest('.bn-map')) return;
            e.preventDefault();
            const r = body.getBoundingClientRect();
            const k = Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * 0.0015);   // 휠 한 칸 ≈ 16%
            setZoom(curScale() * k, e.clientX - r.left, e.clientY - r.top);
        }, { passive: false });
        win.querySelectorAll('[data-zm]').forEach(b => {
            b.onclick = () => {
                const z = b.dataset.zm;
                if (z === '-' || z === '+') setZoom(curScale() * (z === '+' ? 1.15 : 1 / 1.15));
                else setZoom(z === '1' ? 1 : z);
            };
        });
    }

    function build() {
        const host = $('blockMapViewContainer');
        if (!host) return null;
        const w = document.createElement('div');
        w.id = 'bnWin';
        w.className = 'bn-win';
        w.innerHTML = `
            <div class="bn-win-head">
                <b><i class="fa-solid fa-bullhorn"></i> 단수 안내문 <span id="bnBlk"></span></b>
                <span class="bn-tools">
                    <label title="단수 시작">시작 <input type="date" id="bnD1"> <input type="time" id="bnT1" step="600"></label>
                    <label title="단수 끝">끝 <input type="date" id="bnD2"> <input type="time" id="bnT2" step="600"></label>
                    <span class="bn-rng" title="위치도 대수용가 라벨 크기 (두 번 누르면 100%)">대수용가 <input type="range" id="bnLc" min="0.6" max="2.4" step="0.05"><em id="bnLcV"></em></span>
                    <span class="bn-rng" title="위치도 주요 지명(학교·공공시설) 라벨 크기 (두 번 누르면 100%)">지명 <input type="range" id="bnPl" min="0.6" max="2.4" step="0.05"><em id="bnPlV"></em></span>
                    <button type="button" id="bnAuto" title="단수 일시·지역(행정구역)·주요 지명을 블록 자료로 다시 채움"><i class="fa-solid fa-wand-magic-sparkles"></i> 자동 채우기</button>
                    <button type="button" id="bnMap" title="위치도를 블록에 맞춰 다시 그림 (현황도의 표시 설정 그대로)"><i class="fa-solid fa-map"></i> 위치도 다시</button>
                    <button type="button" id="bnReset" title="본문·주의 사항·문의처를 한글 양식 문구로 되돌림"><i class="fa-solid fa-rotate-left"></i> 기본 문구</button>
                    <button type="button" id="bnPrint" class="primary" title="A4 세로 한 장 인쇄 (PDF로 저장 가능)"><i class="fa-solid fa-print"></i> 인쇄·PDF</button>
                </span>
                <button type="button" id="bnClose" class="bn-x" title="닫기">✕</button>
            </div>
            <div class="bn-win-tip"><span>안내문 글은 눌러서 바로 고칩니다 · 위치도는 끌기·휠로 맞춤 · Ctrl+휠 = 안내문 확대·축소 · <span id="bnMs"></span></span>
                <span class="bn-zoom" title="안내문 보기 배율 (인쇄는 원래 크기)"><button type="button" data-zm="-" title="축소">−</button><em id="bnZoomV"></em><button type="button" data-zm="+" title="확대">＋</button><button type="button" data-zm="w" title="창 폭에 맞춤">폭 맞춤</button><button type="button" data-zm="p" title="한 장 전체가 보이게">전체 보기</button><button type="button" data-zm="1" title="원래 크기">100%</button></span></div>
            <div class="bn-win-body" id="bnBody"></div>
            <span class="bn-rs" data-rs="n"></span><span class="bn-rs" data-rs="s"></span><span class="bn-rs" data-rs="e"></span><span class="bn-rs" data-rs="w"></span>
            <span class="bn-rs c" data-rs="nw"></span><span class="bn-rs c" data-rs="ne"></span><span class="bn-rs c" data-rs="sw"></span><span class="bn-rs c" data-rs="se"></span>`;
        host.appendChild(w);
        win = w;
        initWin();
        bindZoom();
        const g = readGeo();
        if (g) applyGeo(g);
        const tEl = ['bnD1', 'bnT1', 'bnD2', 'bnT2'];
        tEl.forEach(id => { $(id).onchange = onTime; });
        $('bnAuto').onclick = () => {
            if (!confirm('단수 일시·지역·주요 지명을 블록 자료로 다시 채울까요? (이 블록에서 고친 글은 지워집니다)')) return;
            const keep = store.blk[blk.id] || {};
            store.blk[blk.id] = { t: keep.t, title: keep.title, reason: keep.reason };
            save();
            renderPage();
        };
        $('bnReset').onclick = () => {
            if (!confirm('본문·주의 사항·문의처를 한글 양식 기본 문구로 되돌릴까요?')) return;
            const { lcs, pls } = store.common;
            store.common = {};
            if (lcs !== undefined) store.common.lcs = lcs;
            if (pls !== undefined) store.common.pls = pls;
            save();
            renderPage();
        };
        $('bnMap').onclick = () => buildMap();
        // 위치도 라벨 크기 (대수용가 · 주요 지명), 공통으로 기억
        [['bnLc', 'lcs'], ['bnPl', 'pls']].forEach(([id, k]) => {
            const el = $(id), out = $(id + 'V');
            const v = () => (store.common[k] === undefined ? 1 : +store.common[k]);
            const show = () => { if (out) out.textContent = `${Math.round(v() * 100)}%`; };
            el.value = v(); show();
            let raf = 0;
            el.oninput = () => { store.common[k] = +el.value; show(); applyLblScale(); cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (nmap && window.BlockSheet.declutter) window.BlockSheet.declutter(nmap); }); };
            el.onchange = save;
            el.ondblclick = () => { el.value = 1; store.common[k] = 1; show(); applyLblScale(); save(); if (nmap) window.BlockSheet.declutter(nmap); };
        });
        $('bnPrint').onclick = printNotice;
        $('bnClose').onclick = close;
        window.addEventListener('resize', fitScale);
        return w;
    }
    function onTime() {
        const t = { d1: $('bnD1').value, t1: $('bnT1').value, d2: $('bnD2').value || $('bnD1').value, t2: $('bnT2').value };
        const b = (store.blk[blk.id] = store.blk[blk.id] || {});
        b.t = t;
        b.time = dateText(t);
        save();
        const el = win.querySelector('.bn-ed[data-k="time"]');
        if (el) el.textContent = b.time;
    }
    // 라벨 크기는 장(.bn-page)에 CSS 변수로 둠 → 인쇄로 옮겨도 그대로
    function applyLblScale() {
        const pg = win && win.querySelector('.bn-page');
        if (!pg) return;
        pg.style.setProperty('--bn-lc', String(store.common.lcs === undefined ? 1 : store.common.lcs));
        pg.style.setProperty('--bn-pl', String(store.common.pls === undefined ? 1 : store.common.pls));
    }
    function buildMap() {
        if (nmap) { try { nmap.remove(); } catch (e) {} nmap = null; }
        const el = win && win.querySelector('.bn-map');
        if (!el || !blk || !window.BlockSheet) return;
        // 안내문 위치도: 시설물(정수·배수지·유량계·감압밸브·경계밸브·소블록) 없이 대수용가 이름만 + 학교·공공시설 등 주요 지명
        const b = blk, m = window.BlockSheet.buildLocMap(el, b, S, [14, 14], { show: { large: true, largeLbl: true }, nameOnly: true });
        nmap = m;
        kakaoPlaces(b).then(list => { if (list && list.length && nmap === m && blk && blk.id === b.id) window.BlockSheet.addPlaceMarks(m, list); });
    }
    function renderPage() {
        const t0 = performance.now();
        const body = $('bnBody');
        body.innerHTML = pageHtml();
        body.querySelectorAll('.bn-ed').forEach(el => {
            el.addEventListener('input', () => setVal(el.dataset.k, el.dataset.k === 'time' || BLK_KEYS.has(el.dataset.k) ? el.innerText.trim() : el.innerHTML));
            // 붙여넣기는 글자만 (서식 섞이지 않게)
            el.addEventListener('paste', (e) => { e.preventDefault(); const tx = (e.clipboardData || window.clipboardData).getData('text'); document.execCommand('insertText', false, tx); });
        });
        const t = timeOf();
        $('bnD1').value = t.d1; $('bnT1').value = t.t1; $('bnD2').value = t.d2; $('bnT2').value = t.t2;
        $('bnBlk').textContent = `· ${blk.name}`;
        fitScale();
        applyLblScale();
        buildMap();
        $('bnMs').textContent = `${Math.round(performance.now() - t0)}ms`;
        upgradeMarks(blk);
    }

    function open() {
        const BS = window.BlockSheet;
        const b = BS && BS.current();
        if (!b) { alert('먼저 블록을 고르세요.'); return; }
        if (!win) build();
        win.style.display = '';
        if (!blk || blk.id !== b.id || !S) { blk = b; S = BS.stats(b); }
        renderPage();
    }
    function close() {
        if (nmap) { try { nmap.remove(); } catch (e) {} nmap = null; }
        if (win) win.style.display = 'none';
    }
    const isOpen = () => !!(win && win.style.display !== 'none');

    // ───────────────────────── 인쇄 (A4 세로 한 장) ─────────────────────────
    function printNotice() {
        const pg = win && win.querySelector('.bn-page');
        if (!pg) return;
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        let root = $('bnPrintRoot');
        if (!root) { root = document.createElement('div'); root.id = 'bnPrintRoot'; document.body.appendChild(root); }
        const parent = pg.parentElement, tr = pg.style.transform, mb = pg.style.marginBottom, mr = pg.style.marginRight;
        root.appendChild(pg);
        pg.style.transform = 'none'; pg.style.margin = '0';
        document.body.classList.add('bn-printing');
        const title = document.title;
        document.title = `단수안내문_${blk ? blk.name.replace(/\s+/g, '') : ''}`;
        let done = false;
        const back = () => {
            if (done) return;
            done = true;
            document.body.classList.remove('bn-printing');
            document.title = title;
            parent.appendChild(pg);
            pg.style.transform = tr; pg.style.marginBottom = mb; pg.style.marginRight = mr;
            if (nmap) nmap.invalidateSize();
            window.removeEventListener('afterprint', back);
        };
        window.addEventListener('afterprint', back);
        setTimeout(() => { if (nmap) nmap.invalidateSize(); window.print(); setTimeout(back, 500); }, 120);
    }

    // 블록을 바꾸면 열려 있는 안내문도 그 블록으로
    document.addEventListener('bs-rendered', (e) => {
        if (!isOpen()) return;
        const BS = window.BlockSheet, b = BS.current();
        if (!b) return;
        if (!blk || blk.id !== b.id) { blk = b; S = (e.detail && e.detail.S) || BS.stats(b); renderPage(); }
    });
    function init() {
        const btn = $('bsNotice');
        if (btn) btn.onclick = () => (isOpen() ? close() : open());
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.BlockNotice = { open, close, isOpen, _areaOf: areaOf, _landmarksOf: landmarksOf, _kakaoPlaces: kakaoPlaces, _aptList: aptList, _dateText: dateText, _store: () => store };
})();
