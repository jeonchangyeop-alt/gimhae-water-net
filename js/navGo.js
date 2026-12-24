/**
 * 길찾기 (2026-12-11, 사용자 요청: 관망도에서 주소를 검색한 지점으로 내비게이션)
 *
 * ① 길찾기 앱 연결 `NavGo.open(lat, lng, name)`
 *    - 휴대폰: 카카오맵·티맵·네이버 지도 앱을 그 지점을 목적지로 바로 엽니다.
 *      안드로이드는 intent:// (앱이 없으면 플레이스토어로), 아이폰은 앱 주소 + 앱이 안 열리면 설치 안내.
 *    - PC: 카카오맵 웹 길찾기를 새 탭으로.
 *    - 마지막으로 고른 앱은 localStorage `nav_app_v1` (목록 맨 위·강조).
 * ② 관망도 안 목적지 모드 `NavGo.startDest(lat, lng, name)`
 *    - 목적지 깃발 + 내 위치(GPS)에서 목적지까지 점선, 아래 막대에 남은 거리·방향 화살표.
 *    - [따라가기] 내 위치를 화면 가운데로(지도를 손으로 끌면 꺼짐), [전체 보기] 나와 목적지를 한 화면에,
 *      [진행방향 위로](휴대폰, 지도 회전 가능할 때) 움직이는 방향이 위로 오게 회전, [앱으로] ①, [✕] 끝.
 *    - 목적지 25m 안이면 '도착' (진동 한 번). 켜 둔 동안 화면 꺼짐 방지(Wake Lock, 되는 기기만).
 *    - 설정은 localStorage `nav_dest_opt_v1` {follow, headUp}.
 */
(function () {
    'use strict';

    const LS_APP = 'nav_app_v1';
    const LS_OPT = 'nav_dest_opt_v1';
    const ARRIVE_M = 25;
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const enc = encodeURIComponent;
    const UA = navigator.userAgent || '';
    const isAndroid = /Android/i.test(UA);
    const isIOS = /iPhone|iPad|iPod/i.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isPhone = () => isAndroid || isIOS || /Mobile/i.test(UA);
    const mm = () => window.mapManager;
    const mapOf = () => (mm() && mm().map) || null;

    // ── ① 길찾기 앱 ───────────────────────────────────────────────
    const APPS = [
        {
            k: 'kakao', n: '카카오맵', bg: '#FEE500', fg: '#3C1E1E', ic: 'fa-solid fa-k',
            scheme: (d) => `kakaomap://route?ep=${d.lat},${d.lng}&by=CAR`,
            pkg: 'net.daum.android.map',
            ios: 'https://apps.apple.com/kr/app/id304608425',
            web: (d) => `https://map.kakao.com/link/to/${enc(d.name)},${d.lat},${d.lng}`
        },
        {
            k: 'tmap', n: '티맵', bg: '#E2E8F0', fg: '#0F172A', ic: 'fa-solid fa-t',
            scheme: (d) => `tmap://route?goalname=${enc(d.name)}&goalx=${d.lng}&goaly=${d.lat}&rGoName=${enc(d.name)}&rGoX=${d.lng}&rGoY=${d.lat}`,
            pkg: 'com.skt.tmap.ku',
            ios: 'https://apps.apple.com/kr/app/id431589174'
        },
        {
            k: 'naver', n: '네이버 지도', bg: '#03C75A', fg: '#FFFFFF', ic: 'fa-solid fa-n',
            scheme: (d) => `nmap://navigation?dlat=${d.lat}&dlng=${d.lng}&dname=${enc(d.name)}&appname=${enc(location.hostname || 'gimhae-water-net')}`,
            pkg: 'com.nhn.android.nmap',
            ios: 'https://apps.apple.com/kr/app/id311867728'
        }
    ];

    function lastApp() { try { return localStorage.getItem(LS_APP) || ''; } catch (e) { return ''; } }

    function cleanName(name, lat, lng) {
        const s = String(name || '').replace(/\[클릭\s*확인\]\s*/g, '').replace(/\s*인근\s*\([^)]*\)/g, '').trim();
        return s || `목적지 (${(+lat).toFixed(5)}, ${(+lng).toFixed(5)})`;
    }

    function launchApp(a, d) {
        try { localStorage.setItem(LS_APP, a.k); } catch (e) {}
        closeSheet();
        if (!isPhone()) {
            if (a.web) window.open(a.web(d), '_blank', 'noopener');
            return;
        }
        const sch = a.scheme(d);
        if (isAndroid) {
            // intent:// = 앱이 있으면 앱, 없으면 크롬이 플레이스토어로 보냄
            const m = sch.match(/^([a-z]+):\/\/(.*)$/i);
            location.href = `intent://${m[2]}#Intent;scheme=${m[1]};package=${a.pkg};end`;
            return;
        }
        // 아이폰: 앱 주소로 열고, 1.6초 뒤에도 이 화면이 그대로면 앱이 없다고 봄
        let left = false;
        const onHide = () => { if (document.visibilityState === 'hidden') left = true; };
        document.addEventListener('visibilitychange', onHide);
        window.addEventListener('pagehide', onHide);
        location.href = sch;
        setTimeout(() => {
            document.removeEventListener('visibilitychange', onHide);
            window.removeEventListener('pagehide', onHide);
            if (left || document.visibilityState === 'hidden') return;
            if (a.web && confirm(`${a.n} 앱이 열리지 않았습니다.\n카카오맵 웹 길찾기로 열까요?`)) location.href = a.web(d);
            else if (!a.web && confirm(`${a.n} 앱이 설치되어 있지 않은 것 같습니다.\n앱스토어를 열까요?`)) location.href = a.ios;
        }, 1600);
    }

    function closeSheet() { const s = $('navSheet'); if (s) s.remove(); }

    function open(lat, lng, name) {
        lat = +lat; lng = +lng;
        if (!isFinite(lat) || !isFinite(lng)) return;
        const d = { lat: +lat.toFixed(7), lng: +lng.toFixed(7), name: cleanName(name, lat, lng) };
        closeSheet();
        const last = lastApp();
        const list = isPhone() ? APPS.slice().sort((a, b) => (b.k === last) - (a.k === last)) : APPS.filter(a => a.web);
        const box = document.createElement('div');
        box.id = 'navSheet';
        box.className = 'nav-sheet-back';
        box.innerHTML = `
            <div class="nav-sheet" role="dialog" aria-label="길찾기">
                <div class="nav-sheet-head">
                    <div><i class="fa-solid fa-route"></i> 길찾기</div>
                    <button type="button" class="nav-x" data-act="close" title="닫기"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <div class="nav-sheet-dest"><i class="fa-solid fa-flag-checkered"></i> ${esc(d.name)}</div>
                <button type="button" class="nav-opt nav-opt-in" data-act="dest">
                    <span class="nav-ic" style="background:#DBEAFE;color:#1D4ED8;"><i class="fa-solid fa-location-arrow"></i></span>
                    <span class="nav-t"><b>관망도에서 목적지 모드</b><small>내 위치 → 목적지 거리·방향, 관로를 보면서 이동</small></span>
                </button>
                <div class="nav-sheet-sub">${isPhone() ? '내비 앱으로 길안내 (음성 안내)' : '길찾기 (PC: 웹 지도 새 탭)'}</div>
                ${list.map(a => `
                <button type="button" class="nav-opt${a.k === last ? ' last' : ''}" data-app="${a.k}">
                    <span class="nav-ic" style="background:${a.bg};color:${a.fg};"><i class="${a.ic}"></i></span>
                    <span class="nav-t"><b>${a.n}${isPhone() ? '' : ' 웹'}</b>${a.k === last ? '<small>마지막으로 쓴 앱</small>' : ''}</span>
                    <i class="fa-solid fa-arrow-up-right-from-square nav-go"></i>
                </button>`).join('')}
                ${isPhone() ? '' : '<div class="nav-sheet-note">휴대폰에서 열면 카카오맵·티맵·네이버 지도 앱으로 바로 길안내합니다.</div>'}
            </div>`;
        document.body.appendChild(box);
        box.addEventListener('click', (e) => {
            if (e.target === box) { closeSheet(); return; }
            const b = e.target.closest('button');
            if (!b) return;
            if (b.dataset.act === 'close') closeSheet();
            else if (b.dataset.act === 'dest') { closeSheet(); startDest(d.lat, d.lng, d.name); }
            else if (b.dataset.app) { const a = APPS.find(x => x.k === b.dataset.app); if (a) launchApp(a, d); }
        });
    }

    // ── ② 목적지 모드 ──────────────────────────────────────────────
    let S = null; // {lat,lng,name, layer, flag, line, watch, me, acc, heading, arrived, wake, fitDone}
    const opt = (() => { try { return Object.assign({ follow: true, headUp: false }, JSON.parse(localStorage.getItem(LS_OPT) || '{}')); } catch (e) { return { follow: true, headUp: false }; } })();
    const saveOpt = () => { try { localStorage.setItem(LS_OPT, JSON.stringify(opt)); } catch (e) {} };

    function distM(a1, o1, a2, o2) {
        const R = 6371008.8, r = Math.PI / 180;
        const dA = (a2 - a1) * r, dO = (o2 - o1) * r;
        const h = Math.sin(dA / 2) ** 2 + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(dO / 2) ** 2;
        return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
    }
    function bearingDeg(a1, o1, a2, o2) {
        const r = Math.PI / 180;
        const y = Math.sin((o2 - o1) * r) * Math.cos(a2 * r);
        const x = Math.cos(a1 * r) * Math.sin(a2 * r) - Math.sin(a1 * r) * Math.cos(a2 * r) * Math.cos((o2 - o1) * r);
        return (Math.atan2(y, x) / r + 360) % 360;
    }
    const fmtDist = (m) => m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)}km` : `${Math.round(m)}m`;
    const DIRS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
    const canRotate = () => { const m = mm(), map = mapOf(); return !!(m && m.rotateAvailable && map && typeof map.setBearing === 'function'); };

    function bar() {
        let b = $('navDestBar');
        if (b) return b;
        const host = $('map') || document.body; // 지도 칸 안 아래쪽 (오른쪽 정보창 위에 겹치지 않게)
        b = document.createElement('div');
        b.id = 'navDestBar';
        b.className = 'nav-dest-bar';
        b.innerHTML = `
            <div class="nd-main">
                <div class="nd-arrow" id="ndArrow" title="목적지 방향"><i class="fa-solid fa-location-arrow"></i></div>
                <div class="nd-info">
                    <div class="nd-dist" id="ndDist">내 위치 찾는 중…</div>
                    <div class="nd-name" id="ndName"></div>
                </div>
                <button type="button" class="nd-x" data-nd="stop" title="목적지 모드 끝내기"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="nd-btns">
                <button type="button" data-nd="follow" title="내 위치를 화면 가운데로 따라가기 (지도를 끌면 꺼짐)"><i class="fa-solid fa-crosshairs"></i> 따라가기</button>
                <button type="button" data-nd="fit" title="나와 목적지를 한 화면에"><i class="fa-solid fa-expand"></i> 전체 보기</button>
                <button type="button" data-nd="head" title="움직이는 방향이 위로 오게 지도 회전"><i class="fa-solid fa-compass"></i> 진행방향 위로</button>
                <button type="button" data-nd="app" title="카카오맵·티맵·네이버 지도로 길안내"><i class="fa-solid fa-route"></i> 앱으로</button>
            </div>`;
        host.appendChild(b);
        if (window.L && L.DomEvent) { L.DomEvent.disableClickPropagation(b); L.DomEvent.disableScrollPropagation(b); }
        b.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-nd]');
            if (!btn || !S) return;
            const a = btn.dataset.nd;
            if (a === 'stop') stopDest();
            else if (a === 'follow') { opt.follow = !opt.follow; saveOpt(); if (opt.follow && S.me) panToMe(true); paintBtns(); }
            else if (a === 'fit') { opt.follow = false; saveOpt(); fitBoth(0); paintBtns(); }
            else if (a === 'head') { opt.headUp = !opt.headUp; saveOpt(); if (!opt.headUp && mm() && mm().resetMapBearing) mm().resetMapBearing(); else applyHeading(); paintBtns(); update(); }
            else if (a === 'app') open(S.lat, S.lng, S.name);
        });
        return b;
    }

    function paintBtns() {
        const b = $('navDestBar');
        if (!b) return;
        b.querySelector('[data-nd="follow"]').classList.toggle('on', !!opt.follow);
        const h = b.querySelector('[data-nd="head"]');
        h.style.display = canRotate() ? '' : 'none';
        h.classList.toggle('on', !!opt.headUp);
    }

    function flagIcon(name) {
        return L.divIcon({
            className: 'nav-dest-divicon',
            html: `<div class="nav-dest-flag"><i class="fa-solid fa-flag-checkered"></i></div><div class="nav-dest-lbl">${esc(name)}</div>`,
            iconSize: [34, 34], iconAnchor: [8, 32]
        });
    }

    function panToMe(force) {
        const map = mapOf();
        if (!map || !S || !S.me) return;
        if (!force && map.getBounds().pad(-0.25).contains(S.me)) return; // 가운데 근처면 그대로 (자주 움직이지 않게)
        S.autoMove = true;
        map.panTo(S.me, { animate: true, duration: 0.45 });
        setTimeout(() => { if (S) S.autoMove = false; }, 600);
    }

    function fitBoth(tries) {
        const map = mapOf();
        if (!map || !S) return;
        // 확대 애니메이션 중에는 Leaflet 이 새 이동을 무시하므로 끝난 뒤 다시
        if ((map._animatingZoom || map._flyToFrame) && (tries || 0) < 8) { setTimeout(() => fitBoth((tries || 0) + 1), 250); return; }
        S.autoMove = true;
        if (S.me) map.fitBounds(L.latLngBounds([S.me, [S.lat, S.lng]]), { padding: [70, 70], maxZoom: 18, animate: true });
        else map.setView([S.lat, S.lng], Math.max(map.getZoom(), 17), { animate: true });
        setTimeout(() => { if (S) S.autoMove = false; }, 900);
    }

    function applyHeading() {
        if (!S || !opt.headUp || !canRotate() || S.heading == null) return;
        const map = mapOf();
        const want = (360 - S.heading) % 360;
        const cur = ((map.getBearing() % 360) + 360) % 360;
        let dd = Math.abs(want - cur); if (dd > 180) dd = 360 - dd;
        if (dd > 4) map.setBearing(want);
    }

    function update() {
        if (!S) return;
        const dEl = $('ndDist'), aEl = $('ndArrow'), b = $('navDestBar');
        if (!dEl) return;
        if (!S.me) {
            dEl.textContent = S.geoErr || '내 위치 찾는 중…';
            aEl.style.visibility = 'hidden';
            return;
        }
        const d = distM(S.me[0], S.me[1], S.lat, S.lng);
        const br = bearingDeg(S.me[0], S.me[1], S.lat, S.lng);
        const map = mapOf();
        const mapB = map && map.getBearing ? map.getBearing() : 0;
        const arrived = d <= ARRIVE_M;
        if (arrived && !S.arrived && navigator.vibrate) { try { navigator.vibrate([80, 60, 80]); } catch (e) {} }
        S.arrived = arrived;
        b.classList.toggle('arrived', arrived);
        dEl.innerHTML = arrived
            ? `<b>도착</b> <span class="nd-sub">목적지 ${Math.round(d)}m</span>`
            : `<b>${fmtDist(d)}</b> <span class="nd-sub">${DIRS[Math.round(br / 45) % 8]}쪽${S.acc > 30 ? ` · GPS 오차 ±${Math.round(S.acc)}m` : ''}</span>`;
        aEl.style.visibility = '';
        // 화살표 아이콘(fa-location-arrow)은 기본이 오른쪽 위(45°)를 가리킴
        aEl.firstElementChild.style.transform = `rotate(${br + mapB - 45}deg)`;
        if (S.line) S.line.setLatLngs([S.me, [S.lat, S.lng]]);
    }

    function onPos(pos) {
        if (!S) return;
        const c = pos.coords;
        S.me = [c.latitude, c.longitude];
        S.acc = c.accuracy || 0;
        S.geoErr = '';
        if (c.heading != null && !isNaN(c.heading) && (c.speed == null || c.speed > 1.2)) S.heading = c.heading;
        if (!S.line) {
            // 관망 캔버스 위에 보이도록 따로 칸(pane)·SVG 로 그림 (선 하나라 가벼움)
            const map = mapOf();
            if (!map.getPane('navGoPane')) { const p = map.createPane('navGoPane', map._rotatePane || undefined); p.style.zIndex = 590; p.style.pointerEvents = 'none'; }
            if (!S.rend) S.rend = L.svg({ pane: 'navGoPane', padding: 0.5 });
            S.line = L.polyline([S.me, [S.lat, S.lng]], { color: '#E11D48', weight: 4, opacity: 0.9, dashArray: '10 8', lineCap: 'round', interactive: false, renderer: S.rend, pane: 'navGoPane' }).addTo(S.layer);
        }
        update();
        if (!S.fitDone) { S.fitDone = true; fitBoth(0); }
        else if (opt.follow) panToMe(false);
        applyHeading();
    }

    function onGeoErr(err) {
        if (!S) return;
        S.geoErr = err && err.code === 1 ? '위치 권한이 꺼져 있습니다 (주소창 왼쪽 자물쇠 → 위치 허용)'
            : (err && err.code === 3 ? 'GPS 신호를 기다리는 중…' : '내 위치를 알 수 없습니다');
        update();
    }

    async function keepAwake() {
        if (!S || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
        try { S.wake = await navigator.wakeLock.request('screen'); } catch (e) { S.wake = null; }
    }
    function onVis() { if (S && document.visibilityState === 'visible') keepAwake(); }

    function onUserMove() {
        if (!S || S.autoMove || !opt.follow) return;
        opt.follow = false; saveOpt(); paintBtns();
    }
    function onRotate() { if (S) update(); }

    function startDest(lat, lng, name) {
        const map = mapOf();
        if (!map || typeof L === 'undefined') { alert('지도가 아직 준비되지 않았습니다.'); return; }
        stopDest(true);
        lat = +lat; lng = +lng;
        S = { lat, lng, name: cleanName(name, lat, lng), me: null, acc: 0, heading: null, arrived: false, fitDone: false, autoMove: false };
        S.layer = L.layerGroup().addTo(map);
        S.flag = L.marker([lat, lng], { icon: flagIcon(S.name), zIndexOffset: 9000, interactive: false }).addTo(S.layer);
        const b = bar();
        b.style.display = 'flex';
        $('ndName').textContent = S.name;
        document.body.classList.add('nav-dest-on');
        // 휴대폰: 아래 정보창이 지도를 가리므로 닫고 지도를 넓게
        if (window.innerWidth <= 768 && typeof window.closeSidePanel === 'function') { try { window.closeSidePanel(); } catch (e) {} setTimeout(() => { try { map.invalidateSize(); } catch (e) {} }, 350); }
        paintBtns();
        update();
        // 내 위치 파란 점은 기존 기능(내 위치 버튼과 같은 표시)을 그대로 씀
        if (mm() && typeof mm().locateUser === 'function' && !mm().userLocationMarker) { try { mm().locateUser(false, false); } catch (e) {} }
        if (navigator.geolocation) {
            S.watch = navigator.geolocation.watchPosition(onPos, onGeoErr, { enableHighAccuracy: true, timeout: 20000, maximumAge: 2000 });
        } else {
            S.geoErr = '이 기기는 위치(GPS)를 쓸 수 없습니다';
            update();
        }
        // 첫 위치가 2.5초 안에 안 오면 목적지만 먼저 보여 줌 (오면 나와 목적지를 한 화면에)
        const me0 = S;
        if (!navigator.geolocation) map.setView([lat, lng], Math.max(map.getZoom(), 17), { animate: true });
        else setTimeout(() => { if (S === me0 && !S.me) map.setView([lat, lng], Math.max(map.getZoom(), 17), { animate: true }); }, 2500);
        map.on('dragstart', onUserMove);
        map.on('rotate', onRotate);
        document.addEventListener('visibilitychange', onVis);
        keepAwake();
    }

    function stopDest(silent) {
        if (!S) return;
        const map = mapOf();
        if (S.watch != null && navigator.geolocation) navigator.geolocation.clearWatch(S.watch);
        if (S.layer && map) map.removeLayer(S.layer);
        if (S.wake) { try { S.wake.release(); } catch (e) {} }
        if (map) { map.off('dragstart', onUserMove); map.off('rotate', onRotate); }
        document.removeEventListener('visibilitychange', onVis);
        const wasHead = opt.headUp && canRotate();
        S = null;
        if (!silent) {
            const b = $('navDestBar');
            if (b) b.style.display = 'none';
            document.body.classList.remove('nav-dest-on');
            if (wasHead && mm() && mm().resetMapBearing) mm().resetMapBearing();
        }
    }

    // ── 모양 ─────────────────────────────────────────────────────
    const css = document.createElement('style');
    css.textContent = `
.nav-sheet-back{position:fixed;inset:0;z-index:30000;background:rgba(15,23,42,.38);display:flex;align-items:center;justify-content:center;padding:14px}
.nav-sheet{width:min(360px,100%);background:#fff;border-radius:14px;box-shadow:0 18px 50px rgba(0,0,0,.3);padding:12px;display:flex;flex-direction:column;gap:8px;color:#0F172A}
.nav-sheet-head{display:flex;justify-content:space-between;align-items:center;font-weight:800;font-size:15px}
.nav-sheet-head i{color:#2563EB}
.nav-x{border:0;background:#F1F5F9;border-radius:8px;width:30px;height:30px;cursor:pointer;color:#475569}
.nav-sheet-dest{font-size:13px;font-weight:700;background:#FFF1F2;border:1px solid #FECDD3;color:#9F1239;border-radius:8px;padding:7px 9px;word-break:keep-all}
.nav-sheet-sub{font-size:11.5px;color:#64748B;font-weight:700;margin-top:4px}
.nav-sheet-note{font-size:11.5px;color:#64748B}
.nav-opt{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:1px solid #E2E8F0;background:#fff;border-radius:10px;padding:9px 10px;cursor:pointer;color:#0F172A}
.nav-opt:hover{background:#F8FAFC;border-color:#93C5FD}
.nav-opt.last{border-color:#60A5FA;background:#EFF6FF}
.nav-opt-in{border-color:#93C5FD}
.nav-ic{width:34px;height:34px;border-radius:9px;display:inline-flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0;font-weight:900}
.nav-t{display:flex;flex-direction:column;gap:1px;flex:1;min-width:0;font-size:14px}
.nav-t small{font-size:11.5px;color:#64748B;font-weight:500}
.nav-go{color:#94A3B8;font-size:12px}
.nav-dest-bar{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);z-index:1200;display:none;flex-direction:column;gap:7px;width:min(460px,calc(100% - 24px));background:rgba(255,255,255,.97);border:1px solid #CBD5E1;border-radius:14px;box-shadow:0 10px 30px rgba(15,23,42,.25);padding:9px 10px;color:#0F172A}
.nav-dest-bar.arrived{border-color:#22C55E;background:#F0FDF4}
.nd-main{display:flex;align-items:center;gap:10px}
.nd-arrow{width:42px;height:42px;border-radius:50%;background:#E11D48;color:#fff;display:flex;align-items:center;justify-content:center;font-size:19px;flex-shrink:0}
.nav-dest-bar.arrived .nd-arrow{background:#16A34A}
.nd-arrow i{transition:transform .35s ease}
.nd-info{flex:1;min-width:0}
.nd-dist{font-size:13px;color:#334155}
.nd-dist b{font-size:22px;font-weight:900;color:#0F172A;margin-right:4px}
.nav-dest-bar.arrived .nd-dist b{color:#15803D}
.nd-sub{font-size:12px;color:#64748B}
.nd-name{font-size:12px;color:#9F1239;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nd-x{border:0;background:#F1F5F9;border-radius:9px;width:34px;height:34px;cursor:pointer;color:#475569;font-size:15px;flex-shrink:0}
.nd-btns{display:flex;gap:6px;flex-wrap:wrap}
.nd-btns button{flex:1 1 auto;border:1px solid #CBD5E1;background:#fff;border-radius:8px;padding:6px 8px;font-size:12px;font-weight:700;color:#334155;cursor:pointer;white-space:nowrap}
.nd-btns button.on{background:#2563EB;border-color:#2563EB;color:#fff}
.nav-dest-divicon{background:none;border:0}
.nav-dest-flag{width:30px;height:30px;border-radius:50% 50% 50% 0;background:#E11D48;color:#fff;display:flex;align-items:center;justify-content:center;font-size:14px;box-shadow:0 2px 8px rgba(0,0,0,.35);border:2px solid #fff}
.nav-dest-lbl{position:absolute;left:34px;top:4px;white-space:nowrap;font-size:12px;font-weight:800;color:#9F1239;background:rgba(255,255,255,.92);border:1px solid #FECDD3;border-radius:6px;padding:1px 6px;max-width:220px;overflow:hidden;text-overflow:ellipsis}
@media (max-width:768px){.nav-dest-bar{bottom:10px;left:14px;right:60px;width:auto;transform:none}.nd-dist b{font-size:20px}.nd-btns button{padding:6px 5px;font-size:11.5px}body.nav-dest-on #btnToggleSidePanel{display:none!important}}
@media print{.nav-dest-bar{display:none!important}}`;
    document.head.appendChild(css);

    window.NavGo = {
        open, startDest, stop: () => stopDest(false),
        active: () => !!S,
        _state: () => S, _opt: opt, _dist: distM, _bearing: bearingDeg
    };
})();
