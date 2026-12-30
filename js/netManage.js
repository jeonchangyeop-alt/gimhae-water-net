/**
 * 김해관망관리 - 5. 관망관리 (js/netManage.js)
 *
 * 경계밸브현황·누수관리·불용관관리·관망도보완 기록을 관망도 지도 위에서 등록·관리하고, 총괄조서·대장으로 봄 (4.현장조사와 같은 틀)
 *  - 상단 메뉴 5.관망관리 ▸ 경계밸브현황(BVALVE_MGMT) / 누수관리(LEAK_MGMT) / 불용관관리(UNUSED_PIPE) / 관망도보완(NET_FIX) → 같은 지도 화면 + body.manage-mode
 *  - 레이어 창: 관리 종류 탭, [위치 찍기] [선 그리기] [기존 시설 선택], [조서] [대장] [가져오기], 상태 필터, 기록 목록
 *  - 기록 하나 = 대상(기존 시설 관리번호 연결 또는 새로 찍은 점·선) + 양식 항목 + 상태 + 등록·수정 이력
 *  - 3.관망도 시설물 상세창의 [관리 등록] 으로도 바로 등록 (facilityEditor.js 가 panelHtml/bindPanel 호출)
 *  - 양식 항목은 아래 KINDS 의 fields 한 곳만 고치면 입력창·조서·대장·엑셀·가져오기에 모두 반영됨
 *    (지금은 기본 틀. 실제 조서·대장 양식을 받으면 항목을 맞춰 고칠 예정)
 *
 * 사진: 클라우드 manage_photos(장수 ph) 또는 회사 폴더(이름 pf:{b,a,s}, js/nasPhotos.js 가 읽음)
 * 저장: {BASE}/manage/{bvalve|leak|unused|netfix}/{기록ID} = { no, st, g:{t:'pt',lat,lng}|{t:'ln',c}|null, ref?:{id,layer,code}, f:{항목}, createdAt, createdBy, at, by, imp?, deleted? }
 *       이력은 {BASE}/history/{기록ID}, {BASE}/recent (facilityEditor 와 같은 곳)
 */
(function () {
    'use strict';

    const IS_DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const BASE = IS_DEV ? 'waterManager/facilityEdits_dev' : 'waterManager/facilityEdits';
    const PATH = BASE + '/manage';
    const LS_CACHE = 'net_manage_v1' + (IS_DEV ? '_dev' : '');
    const LS_SHOWLAYERS = 'net_manage_show_layers_v1';

    // ───────────────────────── 양식 (기본 틀) ─────────────────────────
    // type: text·date·num·select·area / auto: 위치에서 자동으로 채움(addr·blk·ref·mat·dia·len) / sum: 조서 합계 / group: 조서 항목별 건수
    const COMMON_HEAD = [
        { k: 'addr', l: '주소', type: 'text', auto: 'addr', wide: true },
        { k: 'blk', l: '블록', type: 'text', auto: 'blk' },
        { k: 'ref', l: '대상 관리번호', type: 'text', auto: 'ref' },
        { k: 'mat', l: '관종', type: 'text', auto: 'mat' },
        { k: 'dia', l: '관경(mm)', type: 'num', auto: 'dia' }
    ];
    // 현장현황 관종·관경 선택 목록 (2026-12-07 사용자 지정, 목록에 없으면 '직접 입력…')
    const PIPE_MATS = ['PVC', 'HI-3P', 'HI-VP', 'SP', 'SOPL', 'STS', 'PE', 'DCIP', 'CIP', 'GRP'];
    const PIPE_DIAS = ['13', '15', '16', '18', '20', '25', '30', '40', '50', '65', '75', '80', '100', '125', '150', '200', '250', '300', '350', '400', '450', '500', '600', '700', '800', '900', '1000', '1100', '1200'];
    const KINDS = {
        // 경계밸브현황(2026-12-04, 사용자 요청: 관리 레이어 맨 앞): 블록 경계 밸브의 위치·개폐 상태·점검 결과 (기본 틀)
        bvalve: {
            // 양식(2026-12-08, 사용자 제공 '24년경계밸브 보고서(김해)VER3.pdf'): 총괄조서(전체 블록별 목록) / 대장 = 블록마다 '□ 블록 경계밸브현황' 표 + 위치도 한 장, 그 뒤 한 장에 2개소씩 건별 대장
            name: '경계밸브현황', short: '경계밸브', color: '#0891B2', prefix: 'B', view: 'BVALVE_MGMT', icon: 'fa-road-barrier', geom: 'pt',
            dateLabel: '조사일자', addrPref: 'parcel', shortBlk: true, photos: true, bv: true,
            // 사진: 위치도(관망도) 1 (비우면 대장에서 자동 그림) · 사진대지 원경·근경 2
            phSlots: [{ k: 'b', t: '위치도(관망도)', n: 1, gis: true }, { k: 's', t: '사진대지 (원경·근경)', n: 2, re: /원경|근경|사진대지/ }],
            gisOpt: { base: 'base', w: 640, h: 600, zmax: 19.5, mark: 'circle', fade: 0.4 },
            status: [{ k: 'todo', n: '차단(정상)', c: '#0891B2' }, { k: 'open', n: '개방', c: '#DC2626' }, { k: 'check', n: '점검필요', c: '#F59E0B' }],
            fields: [
                { k: 'date', l: '조사일자', type: 'date', req: true, sec: 'base' },
                { k: 'sno', l: '조사번호 (비우면 블록 경계를 따라 자동)', type: 'num', sec: 'base' },
                { k: 'addr', l: '조사위치(주소)', type: 'text', auto: 'addr', wide: true, sec: 'base', ph: '예: 부원동 137-8' },
                { k: 'blk', l: '블록명', type: 'text', auto: 'blk', sec: 'base' },
                { k: 'ref', shp: '밸브번호', l: '밸브 관리번호', type: 'text', auto: 'ref', sec: 'base' },
                { k: 'blk2', l: '인접 블록', type: 'text', sec: 'base' },
                { k: 'vtype', l: '종류', type: 'select', opts: ['제수밸브', '제수변(원형)', '감압밸브', '역지밸브', '기타'], auto: 'vtype', group: true, sec: 'valve' },
                { k: 'state', l: '개폐여부', type: 'select', opts: ['CLOSE', 'OPEN', '반개', '확인불가'], auto: 'state', group: true, sec: 'valve' },
                { k: 'dir', l: '밸브방향', type: 'select', opts: ['우폐', '좌폐'], group: true, sec: 'valve' },
                { k: 'dia', l: '구경(mm)', type: 'select', opts: PIPE_DIAS, custom: true, num: true, auto: 'dia', sec: 'valve' },
                { k: 'mat', l: '재질', type: 'select', opts: ['STS', 'SRS', 'DCIP', 'CIP', 'GC', '기타'], custom: true, sec: 'valve' },
                { k: 'dep', l: '심도(m)', type: 'num', sec: 'valve' },
                { k: 'cover', l: '철개규격', type: 'select', opts: ['235', '300', '400', '600', '648'], custom: true, sec: 'valve' },
                { k: 'room', l: '밸브실규격', type: 'text', sec: 'valve' },
                { k: 'guard', l: '보호시설', type: 'text', sec: 'valve' },
                { k: 'turn', l: '회전수', type: 'num', sec: 'valve' },
                { k: 'memo', l: '특이사항 (비고)', type: 'text', wide: true, sec: 'valve', ph: '예: 수몰, 토몰, 관망도 상이' }
            ],
            sections: [{ k: 'base', t: '기본현황' }, { k: 'valve', t: '밸브현황', cols: 2 }]
        },
        // 누수관리(2026-12-08 양식 = 사용자 제공 '25년 김해 민원 누수탐사 수리 대장.xlsm'·481.pdf): 총괄조서 = LIST '김해시 누수탐사 적출조서' + 누수복구 내역,
        // 대장 = 건별 A4 가로 (왼쪽 '누수탐사 보고서' · 오른쪽 '누수복구 내역'). 상태 = 오탐유무
        leak: {
            name: '누수관리', short: '누수', color: '#DC2626', prefix: 'L', view: 'LEAK_MGMT', icon: 'fa-droplet', geom: 'pt',
            dateLabel: '탐사일시', addrPref: 'parcel', shortBlk: true, stLabel: '오탐유무', photos: true, lk: true,
            // 사진: 누수위치도 1 (비우면 대장에서 자동 그림) · 현장사진(원경·근경) 2 · 누수복구 사진 4
            phSlots: [{ k: 'b', t: '누수위치도', n: 1, gis: true, re: /위치도/ }, { k: 's', t: '현장사진 (원경·근경)', n: 2, re: /원경|근경|^현장사진/ }, { k: 'a', t: '누수복구 현장사진', n: 4, re: /복구(현장)?(사진)?\d+$|복구.*사진/ }],
            gisOpt: { base: 'base', w: 1000, h: 440, zmax: 19.5, mark: 'ring', fade: 0.4 },
            status: [{ k: 'todo', n: '미수리', c: '#DC2626' }, { k: 'done', n: '정탐', c: '#16A34A' }, { k: 'false', n: '오탐', c: '#94A3B8' }, { k: 'hold', n: '보류', c: '#F59E0B' }],
            fields: [
                { k: 'sno', l: '탐사번호 (비우면 순번)', type: 'num', sec: 'survey' },
                { k: 'date', l: '탐사일시', type: 'date', req: true, sec: 'survey' },
                { k: 'weather', l: '날씨', type: 'select', opts: ['맑음', '흐림', '비', '눈'], sec: 'survey' },
                { k: 'blk', l: '구역번호', type: 'text', auto: 'blk', sec: 'survey' },
                { k: 'addr', l: '누수위치', type: 'text', auto: 'addr', sec: 'survey', ph: '예: 봉림리 673-1' },
                { k: 'surveyor', l: '탐사자', type: 'combo', opts: [], dyn: true, sec: 'survey' },
                { k: 'equip', l: '탐사장비', type: 'select', opts: ['HG-10A II', 'LDR-20', 'DNR-18', 'HG-II'], custom: true, dyn: true, group: true, sec: 'survey' },
                { k: 'gmat', l: '추정관종', type: 'select', opts: PIPE_MATS, custom: true, auto: 'mat', group: true, sec: 'survey' },
                { k: 'gdia', l: '추정관경(mm)', type: 'select', opts: PIPE_DIAS, custom: true, num: true, auto: 'dia', sec: 'survey' },
                { k: 'pave', l: '포장종류', type: 'select', opts: ['아스팔트', "Con'c", '보도', '우레탄', '비포장'], custom: true, group: true, sec: 'survey' },
                { k: 'road', l: '도로폭(m)', type: 'select', opts: ['2', '3', '4', '6', '8', '10', '12', '15', '20'], custom: true, num: true, sec: 'survey' },
                { k: 'ref', shp: '대상번호', l: '대상 관리번호', type: 'text', auto: 'ref', sec: 'survey' },
                { k: 'memo', l: '비고', type: 'area', wide: true, sec: 'survey', ph: '예: 급수2팀, 재탐사 필요' },
                { k: 'rdate', l: '수리일자', type: 'date', sec: 'repair' },
                { k: 'rmat', l: '누수관종', type: 'select', opts: [...PIPE_MATS, 'KP', 'XL'], custom: true, group: true, sec: 'repair' },
                { k: 'rdia', l: '관경(mm)', type: 'select', opts: PIPE_DIAS, custom: true, sec: 'repair' },
                { k: 'part', l: '누수부위', type: 'select', opts: ['소켓', '밸브', '직관', '새들', '지수전', '분기', '곡관', '엘보', '플랜지', '캡', '불용관', '기타'], custom: true, group: true, sec: 'repair' },
                { k: 'cause', l: '누수원인', type: 'select', opts: ['노후', '충격', '손괴', '하자', '전식', '심도부족', '불용관 미폐쇄', '기타'], custom: true, group: true, sec: 'repair' },
                { k: 'rmethod', l: '수리내용', type: 'combo', opts: ['소켓 교체', '밸브 교체', '새들 교체', '직관 교체', '지수전 교체', '단관 설치', '분기 폐쇄', '플랜지 볼트 교체'], dyn: true, wide: true, sec: 'repair' },
                { k: 'rnote', shp: '수리업체', l: '비고 (수리업체 등)', type: 'combo', opts: [], dyn: true, wide: true, sec: 'repair' }
            ],
            sections: [{ k: 'survey', t: '누수탐사', cols: 2 }, { k: 'repair', t: '누수복구 내역 (수리 후 작성)', cols: 2 }]
        },
        // 불용관관리(2026-12-07): 실제 양식 '불용관정비LIST'(대장) · '불용관 정비대상 LIST'(건별 조서, 사진 포함)에 맞춤
        unused: {
            name: '불용관관리', short: '불용관', color: '#EA580C', prefix: 'U', view: 'UNUSED_PIPE', icon: 'fa-link-slash', geom: 'ln',
            dateLabel: '날짜', addrPref: 'parcel', shortBlk: true, stLabel: '정비유무', photos: true, sheet: true,
            status: [{ k: 'todo', n: '미정비', c: '#EA580C' }, { k: 'done', n: '정비완료', c: '#16A34A' }],
            fields: [
                { k: 'date', l: '날짜', type: 'date', req: true, sec: 'base' },
                { k: 'blk', l: '블록명', type: 'text', auto: 'blk', sec: 'base' },
                { k: 'addr', l: '위치(주소)', type: 'text', auto: 'addr', wide: true, sec: 'base', ph: '예: 장방리 1141-1' },
                { k: 'gubun', l: '구분', type: 'select', opts: ['불용관', '노후관', '기타'], group: true, sec: 'base' },
                { k: 'action', l: '정비 내용 (정비유무 괄호 안)', type: 'text', sec: 'base', ph: '예: 분기점 폐쇄' },
                { k: 'gmat', shp: '관망도관종', l: '관종', type: 'text', auto: 'mat', sec: 'gis' },
                { k: 'gdia', shp: '관망도관경', l: '관경', type: 'num', auto: 'dia', sec: 'gis' },
                { k: 'gdep', shp: '관망도심도', l: '심도', type: 'num', auto: 'dep', sec: 'gis' },
                { k: 'fmat', shp: '현장관종', l: '관종', type: 'select', opts: PIPE_MATS, custom: true, group: true, sec: 'field' },
                { k: 'fdia', shp: '현장관경', l: '관경', type: 'select', opts: PIPE_DIAS, custom: true, num: true, sec: 'field' },
                { k: 'fdep', shp: '현장심도', l: '심도', type: 'num', sec: 'field' },
                { k: 'content', l: '내용 (한 줄에 한 항목, 첫 줄은 대장에 들어감)', type: 'area', rows: 5, wide: true, sec: 'content', ph: '예:\n장안사 일대 단수로 인한 누수탐사 진행\n누수수리 중 PE관 D50-D20 T소켓 발견 (불명관)\n불용관으로 추정되어 폐쇄 조치' }
            ],
            sections: [{ k: 'base', t: '기본' }, { k: 'gis', t: '관망도현황', cols: 3 }, { k: 'field', t: '현장현황', cols: 3 }, { k: 'content', t: '내용' }]
        },
        // 관망도보완(2026-12-08 양식 = 사용자 제공 '김해시 관망도보완.pdf'): 총괄조서 '관망도 보완조서'(목록) · 대장 '관망도 보완대장'(건별, 보완전·보완후·현장사진)
        // 선(관로) / 점(밸브 등) 둘 다. 보완전 = 지금 관망도, 보완후 = 같은 축척에 그린 관로·밸브를 빨강으로 (비워 두면 대장에서 그때 그림)
        netfix: {
            name: '관망도보완', short: '보완', color: '#7C3AED', prefix: 'N', view: 'NET_FIX', icon: 'fa-pen-ruler', geom: 'ln', bothGeom: true,
            dateLabel: '날짜', addrPref: 'parcel', shortBlk: true, photos: true, sheet: true, nf: true,
            phSlots: [{ k: 'b', t: '보완전 (비우면 지금 관망도)', n: 1, gis: true }, { k: 'a', t: '보완후 (비우면 그린 관로·밸브를 빨강으로)', n: 1, gis: true }, { k: 's', t: '현장사진', n: 6 }],
            gisOpt: { base: 'base', w: 950, h: 680, zmax: 20.5, fit: 0.6, fade: 0.3 },   // 대상이 그림의 약 60% (짧은 관로·밸브는 줌 20.5 까지)
            status: [{ k: 'todo', n: '보완대상', c: '#7C3AED' }, { k: 'done', n: '반영완료', c: '#16A34A' }],
            fields: [
                { k: 'date', l: '날짜', type: 'date', req: true, sec: 'base' },
                { k: 'blk', l: '블록명', type: 'text', auto: 'blk', sec: 'base' },
                { k: 'addr', l: '위치(주소)', type: 'text', auto: 'addr', wide: true, sec: 'base', ph: '예: 부원동 775' },
                { k: 'gubun', l: '구분', type: 'select', opts: ['관망도 미상', '관망도 상이', '관로재원 상이', '신규밸브', '신규관로', '관로 철거', '밸브 철거'], custom: true, group: true, sec: 'base' },
                { k: 'fac', l: '시설 종류', type: 'select', geom: 'pt', group: true, sec: 'base', opts: ['제수밸브', '소화전', '공기밸브', '퇴수밸브', '감압밸브', '역지밸브', '안전밸브', '유량계', '기타'] },
                { k: 'len', l: '관로연장(m)', type: 'num', auto: 'len', sum: true, sec: 'base' },
                { k: 'ref', shp: '대상번호', l: '대상 관리번호', type: 'text', auto: 'ref', sec: 'base' },
                { k: 'gmat', shp: '관망도관종', l: '관종', type: 'text', auto: 'mat', sec: 'gis' },
                { k: 'gdia', shp: '관망도관경', l: '관경', type: 'num', auto: 'dia', sec: 'gis' },
                { k: 'gdep', shp: '관망도심도', l: '심도', type: 'num', auto: 'dep', sec: 'gis' },
                { k: 'fmat', shp: '현장관종', l: '관종', type: 'select', opts: [...PIPE_MATS, 'SRS'], custom: true, group: true, sec: 'field' },
                { k: 'fdia', shp: '현장관경', l: '관경', type: 'select', opts: PIPE_DIAS, custom: true, num: true, sec: 'field' },
                { k: 'fdep', shp: '현장심도', l: '심도', type: 'num', sec: 'field' },
                { k: 'content', l: '보완내용 (한 줄에 한 항목, 첫 줄은 총괄조서에 들어감)', type: 'area', rows: 4, wide: true, sec: 'content', ph: '예:\n관망도 관종 기입 (PVC 40mm)\n누수수리 중 노후관 확인\n일부 관로 교체 (PE 40mm)' },
                { k: 'adate', shp: '반영일', l: '관망도 반영일', type: 'date', sec: 'content' }
            ],
            sections: [{ k: 'base', t: '기본', cols: 2 }, { k: 'gis', t: '관망도현황', cols: 3 }, { k: 'field', t: '현장현황', cols: 3 }, { k: 'content', t: '보완내용' }]
        }
    };
    // 기록 모양(pt·ln)에 맞는 항목: geom 이 다른 항목은 빼고, optsBy 가 있으면 그 모양의 선택지로
    function fieldsFor(K, gt) {
        return K.fields.filter(fd => !fd.geom || !gt || fd.geom === gt).map(fd => (fd.optsBy && gt && fd.optsBy[gt] ? { ...fd, opts: fd.optsBy[gt] } : fd));
    }
    const geomOf = (r) => (r && r.g ? (r.g.t === 'pt' ? 'pt' : 'ln') : null);
    const GEOM_NAME = { pt: '점', ln: '선' };
    const VIEW_KIND = { BVALVE_MGMT: 'bvalve', LEAK_MGMT: 'leak', UNUSED_PIPE: 'unused', NET_FIX: 'netfix' };

    const $ = (id) => document.getElementById(id);
    const mm = () => window.mapManager;
    const map = () => (window.mapManager && window.mapManager.map) || null;
    const isTouch = () => (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);
    const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const r7 = (x) => Math.round(Number(x) * 1e7) / 1e7;
    const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const numFmt = (v, dig) => (v === null || v === undefined || v === '' || isNaN(v) ? '-' : Number(v).toLocaleString(undefined, { maximumFractionDigits: dig === undefined ? 1 : dig }));

    // ───────────────────────── 저장소 ─────────────────────────
    let data = { bvalve: {}, leak: {}, unused: {}, netfix: {} };
    // 기기 사본 (2026-12-27): localStorage 는 한 출처 약 5MB 라 기록 약 9,000건이면 가득 차 다른 화면 설정까지 저장이 안 됨 → IndexedDB
    const IDB_CACHE = 'gimhae_net_manage_v1' + (IS_DEV ? '_dev' : '');
    const NP = () => window.NasPhotos || null;
    let ready = false;            // 이번에 연 뒤 클라우드에서 받았는지
    function idb(mode, fn) {
        return new Promise((res) => {
            try {
                const q = indexedDB.open(IDB_CACHE, 1);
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
    (async () => {
        let c = null;
        try { c = JSON.parse(localStorage.getItem(LS_CACHE) || 'null'); } catch (e) {}
        const old = !!c;
        if (!c) c = await idb('readonly', (st) => st.get('data'));
        if (c && !ready) { data = Object.assign(data, c); setTimeout(refreshAll, 0); }
        if (old) { await idb('readwrite', (st) => st.put(data, 'data')); try { localStorage.removeItem(LS_CACHE); } catch (e) {} }
    })();
    function getDb() {
        if (window.__facilityEditDb) return window.__facilityEditDb;
        try { if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) return firebase.database(); } catch (e) {}
        return null;
    }
    function withTimeout(p, ms) { return Promise.race([p.then(() => 'ok'), new Promise(r => setTimeout(() => r('timeout'), ms))]); }
    async function writeUpdates(updates, ms) {
        const db = getDb();
        if (!db) return 'local';
        try { return await withTimeout(db.ref().update(updates), ms || 8000); } catch (e) { console.warn('[NetManage] 저장 실패', e); return 'error'; }
    }
    function newKey(fid) {
        const db = getDb();
        try { if (db) return db.ref(BASE + '/history/' + fid).push().key; } catch (e) {}
        return 'L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    }
    function resultMsg(r) {
        return r === 'ok' ? '클라우드에 저장되어 모든 직원에게 공유됩니다.' : r === 'timeout' ? '아직 클라우드 확인을 받지 못했습니다. 인터넷이 연결되면 올라가니, 그때까지 이 창을 닫지 마세요.' : '기기에만 저장했습니다 (클라우드 연결 없음).';
    }
    let cacheT = 0;
    function saveCache() { clearTimeout(cacheT); cacheT = setTimeout(() => { if (window.__deviceWiping === undefined) idb('readwrite', (st) => st.put(data, 'data')); }, 800); }
    function askName(action) {
        let by = (localStorage.getItem('last_surveyor_name') || '').trim();
        if (!by) by = (prompt(`${action}하는 사람 이름을 입력해 주세요.`) || '').trim();
        if (by) { try { localStorage.setItem('last_surveyor_name', by); } catch (e) {} }
        return by;
    }

    // 클라우드에서 받기 (2026-12-27): 관망관리 화면·시설물 상세·반영·월간공정보고를 열 때 처음 한 번 시작. 다른 화면만 쓰는 동안은 받지 않음(무료 요금제 내려받기 월 10GB)
    let listening = false, listenTimer = 0, listenTries = 0;
    const waiters = [];
    function listen() {
        if (listening) return;
        const db = getDb();
        if (!db) return;
        listening = true;
        if (NP()) NP().load();
        db.ref(PATH).on('value', (snap) => {
            const v = snap.val() || {};
            data = { bvalve: v.bvalve || {}, leak: v.leak || {}, unused: v.unused || {}, netfix: v.netfix || {} };
            const first = !ready;
            ready = true;
            waiters.splice(0).forEach(f => f());
            saveCache();
            refreshAll();
            if (first) relinkPanel();
            document.dispatchEvent(new CustomEvent('nm-data'));
        }, () => { listening = false; });
    }
    function load() {
        listen();
        if (listening || listenTimer) return;
        listenTries = 0;
        listenTimer = setInterval(() => { listen(); if (listening || ++listenTries > 30) { clearInterval(listenTimer); listenTimer = 0; } }, 1000);
    }
    /** 클라우드 기록을 받을 때까지 기다림 (최대 ms) → 받았는지 */
    function need(ms) {
        load();
        if (ready || !getDb()) return Promise.resolve(ready);
        return new Promise(r => { waiters.push(() => r(true)); setTimeout(() => r(ready), ms || 8000); });
    }

    // 예전 기본 틀(mat·dia·how·plan·memo)로 넣은 불용관 기록은 새 양식 항목으로 바꿔 보여 줌 (저장된 값은 그대로)
    function normRec(k, r) {
        // 경계밸브 예전 기본 틀(개폐 상태 닫힘·열림, 설치 위치·점검 결과)은 새 양식으로 바꿔 보여 줌
        if (k === 'bvalve' && r.f && (/^(닫힘|열림|반개|확인 불가)$/.test(r.f.state || '') || r.f.loc || r.f.cond)) {
            const f = { ...r.f };
            f.state = ({ '닫힘': 'CLOSE', '열림': 'OPEN', '반개': '반개', '확인 불가': '확인불가' })[f.state] || f.state || '';
            if (!f.memo && (f.cond || f.loc)) f.memo = [f.cond && f.cond !== '양호' ? f.cond : '', f.loc].filter(Boolean).join(', ');
            return { ...r, f };
        }
        // 누수관리 예전 기본 틀(관종·관경·시공업체)은 새 양식 이름으로
        if (k === 'leak' && r.f && (r.f.mat || r.f.dia || r.f.firm) && r.f.gmat === undefined && r.f.rnote === undefined) {
            const f = { ...r.f, gmat: r.f.mat || '', gdia: r.f.dia || '', rnote: r.f.firm || '' };
            return { ...r, f };
        }
        // 관망도보완 예전 기본 틀(보완 유형·관종·관경·설치년도·확인 방법·비고)은 새 양식 이름으로
        if (k === 'netfix' && r.f && r.f.gubun === undefined && (r.f.ftype || r.f.mat || r.f.dia || r.f.memo || r.f.how)) {
            const f = r.f;
            return { ...r, f: { ...f, gubun: f.ftype || '', gmat: f.gmat || f.mat || '', gdia: f.gdia || f.dia || '', content: [f.content, f.memo, f.how ? '확인 방법: ' + f.how : ''].filter(Boolean).join('\n') } };
        }
        if (k !== 'unused' || !r.f) return r;
        const f = r.f;
        if (['gmat', 'gdia', 'gubun', 'content', 'fmat'].some(x => f[x] !== undefined)) return r;
        if (!(f.mat || f.dia || f.memo || f.how || f.plan)) return r;
        return { ...r, f: { ...f, gmat: f.mat || '', gdia: f.dia || '', content: [f.how, f.plan, f.memo].filter(Boolean).join('\n') } };
    }
    function records(kind, withDeleted) {
        const o = data[kind] || {};
        return Object.keys(o).map(id => normRec(kind, { id, ...o[id] })).filter(r => withDeleted || !r.deleted);
    }
    function recById(id) {
        for (const k of Object.keys(KINDS)) if (data[k] && data[k][id]) return normRec(k, { id, kind: k, ...data[k][id] });
        return null;
    }
    function statusOf(kind, st) { return KINDS[kind].status.find(s => s.k === st) || KINDS[kind].status[0]; }
    function nextNo(kind, dateStr) {
        const y = String(dateStr || today()).slice(0, 4);
        const pre = `${KINDS[kind].prefix}-${y}-`;
        let max = 0;
        records(kind, true).forEach(r => { if (r.no && r.no.startsWith(pre)) max = Math.max(max, parseInt(r.no.slice(pre.length), 10) || 0); });
        return pre + String(max + 1).padStart(3, '0');
    }
    function centerOf(g) {
        if (!g) return null;
        if (g.t === 'pt') return [g.lat, g.lng];
        const c = g.c || [];
        if (!c.length) return null;
        const m = c[Math.floor(c.length / 2)];
        if (c.length % 2 === 0 && c.length >= 2) { const a = c[c.length / 2 - 1]; return [(a[0] + m[0]) / 2, (a[1] + m[1]) / 2]; }
        return m;
    }
    function lengthM(c) {
        let s = 0;
        for (let i = 1; i < (c || []).length; i++) {
            const a = c[i - 1], b = c[i];
            const a0 = a.lat !== undefined ? a.lat : a[0], a1 = a.lng !== undefined ? a.lng : a[1], b0 = b.lat !== undefined ? b.lat : b[0], b1 = b.lng !== undefined ? b.lng : b[1];   // [lat,lng] 또는 {lat,lng}
            s += Math.hypot((b1 - a1) * 111320 * Math.cos(a0 * Math.PI / 180), (b0 - a0) * 110574);
        }
        return s;
    }

    // ───────────────────────── 화면 상태 ─────────────────────────
    let kind = null;              // 지금 화면의 관리 종류 (null 이면 관망관리 화면 아님)
    let filterSt = 'all';
    let searchText = '';
    let selectedId = null;
    let placing = null;           // { mode:'pt'|'ln'|'pick', pts:[], group, ind, rubber }
    // 관망 레이어 창 열림 여부: 화면별 { manage, survey }
    const LS_NETOPEN = 'net_layers_open_v1';
    let netOpen = { manage: false, survey: false, analysis: false };
    try { netOpen = Object.assign(netOpen, JSON.parse(localStorage.getItem(LS_NETOPEN) || 'null') || {}); } catch (e) {}
    try { if (localStorage.getItem(LS_SHOWLAYERS) === 'true') netOpen.manage = true; } catch (e) {}
    function netMode() { return kind ? 'manage' : document.body.classList.contains('survey-mode') ? 'survey' : document.body.classList.contains('na-mode') ? 'analysis' : null; }
    let showLayers = false; // 지금 화면 기준 (버튼 표시용)

    // ───────────────────────── 레이어 켜고 끄기 (관리 종류·상태별) ─────────────────────────
    const LS_VIS = 'net_manage_vis_v2';
    const vis = {};
    Object.keys(KINDS).forEach(k => { vis[k] = { on: true, open: false }; KINDS[k].status.forEach(s => { vis[k][s.k] = true; }); });
    try {
        const v = JSON.parse(localStorage.getItem(LS_VIS) || 'null');
        if (v) Object.keys(v).forEach(k => { if (vis[k]) Object.assign(vis[k], v[k]); });
    } catch (e) {}
    function saveVis() { try { localStorage.setItem(LS_VIS, JSON.stringify(vis)); } catch (e) {} }
    // ───── 관리 레이어 모양 (2026-12-08 사용자 요청): 상태별 색 · 선 굵기 · 심볼 크기 · 완료 전 점선 (기본값 = 예전 모양) ─────
    const LS_STY = 'net_manage_style_v1';
    const STY_DEF = {};
    Object.keys(KINDS).forEach(k => { STY_DEF[k] = { col: Object.fromEntries(KINDS[k].status.map(s => [s.k, s.c])), lw: 5, pr: 7, dash: true }; });
    STY_DEF.aging = { col: { hi: '#DC2626', mid: '#F59E0B', lo: '#FBBF24' }, lw: 5 };
    const styCopy = (k) => JSON.parse(JSON.stringify(STY_DEF[k]));
    const sty = {};
    Object.keys(STY_DEF).forEach(k => { sty[k] = styCopy(k); });
    const okCol = (c) => /^#[0-9a-f]{6}$/i.test(String(c || ''));
    try {
        const v = JSON.parse(localStorage.getItem(LS_STY) || 'null') || {};
        Object.keys(v).forEach(k => {
            if (!sty[k] || !v[k]) return;
            const o = v[k];
            Object.keys(o.col || {}).forEach(c => { if (c in sty[k].col && okCol(o.col[c])) sty[k].col[c] = o.col[c]; });
            if (+o.lw > 0) sty[k].lw = +o.lw;
            if (+o.pr > 0 && 'pr' in sty[k]) sty[k].pr = +o.pr;
            if (typeof o.dash === 'boolean' && 'dash' in sty[k]) sty[k].dash = o.dash;
        });
    } catch (e) {}
    // 상태 색은 KINDS 에 바로 넣음 → 지도·레이어 창·목록 점이 모두 같은 색
    function applyStyColors() { Object.keys(KINDS).forEach(k => KINDS[k].status.forEach(s => { s.c = sty[k].col[s.k] || STY_DEF[k].col[s.k]; })); }
    applyStyColors();
    function saveSty() { try { localStorage.setItem(LS_STY, JSON.stringify(sty)); } catch (e) {} }
    const styOpen = new Set();   // 모양 설정을 펼친 레이어 (화면에서만)
    function styHtml(k) {
        const S = sty[k], isA = k === 'aging';
        const cols = isA ? [['hi', '70점 이상'], ['mid', '50~69점'], ['lo', '50점 미만']] : KINDS[k].status.map(x => [x.k, x.n]);
        const rng = (key, lab, mn, mx) => `<label class="nm-sty-rng"><span>${lab}</span><input type="range" min="${mn}" max="${mx}" step="0.5" data-rng="${k}:${key}" value="${S[key]}"><b>${S[key]}</b></label>`;
        return `<div class="nm-sty">
            <div class="nm-sty-cols">${cols.map(([c, n]) => `<label class="nm-sty-col" title="${esc(n)} 색 바꾸기"><input type="color" data-col="${k}:${c}" value="${S.col[c]}"><span>${esc(n)}</span></label>`).join('')}</div>
            ${rng('lw', '선 굵기', 1, 14)}
            ${isA ? '' : rng('pr', '심볼 크기', 3, 16)}
            <div class="nm-sty-foot">${isA ? '<span></span>' : `<label class="nm-sty-chk"><input type="checkbox" data-dash="${k}" ${S.dash ? 'checked' : ''}> 완료 전 선은 점선</label>`}
                <button type="button" class="nm-sty-reset" data-styreset="${k}" title="색·굵기·크기를 처음 값으로">기본값</button></div>
        </div>`;
    }
    // 레이어 창에서 이름을 눌러 고른 레이어 = [총괄조서]·[대장] 대상 (leak·unused·netfix·aging)
    let activeLayer = null;
    try { activeLayer = localStorage.getItem('net_manage_active_v1') || null; } catch (e) {}
    function setActiveLayer(k) {
        activeLayer = k;
        try { localStorage.setItem('net_manage_active_v1', k); } catch (e) {}
        renderPanel();
        document.dispatchEvent(new CustomEvent('nm-active-layer', { detail: k }));
    }
    function stKey(k, r) { const s = r.st || 'todo'; return KINDS[k].status.some(x => x.k === s) ? s : KINDS[k].status[0].k; }

    // ───────────────────────── 지도 표시 ─────────────────────────
    let grp = null, renderer = null;
    function ensureLayer() {
        const mp = map();
        if (!mp) return null;
        if (!renderer) renderer = L.canvas({ padding: 0.3 });
        if (!grp) grp = L.layerGroup();
        if (kind && !mp.hasLayer(grp)) grp.addTo(mp);
        if (!kind && mp.hasLayer(grp)) mp.removeLayer(grp);
        return grp;
    }
    function matchSearch(r) {
        const q = searchText.trim().toLowerCase();
        return !q || [r.no, (r.f || {}).addr, (r.f || {}).blk, (r.f || {}).ref, (r.f || {}).memo].some(v => String(v || '').toLowerCase().includes(q));
    }
    // 지도에 보이는 기록 (켜 둔 종류·상태 + 검색)
    function visibleRecords(onlyKind) {
        if (!kind) return [];
        const out = [];
        (onlyKind ? [onlyKind] : Object.keys(KINDS)).forEach(k => {
            if (!vis[k].on) return;
            records(k).forEach(r => { const gt = geomOf(r); if (vis[k][stKey(k, r)] !== false && (!gt || vis[k]['g_' + gt] !== false) && matchSearch(r)) out.push({ ...r, kind: k }); });
        });
        return out;
    }
    function drawMap() {
        const g = ensureLayer();
        if (!g) return;
        g.clearLayers();
        if (!kind) return;
        visibleRecords().forEach(r => {
            if (!r.g) return;
            const s = statusOf(r.kind, stKey(r.kind, r));
            const S = sty[r.kind], lw = S.lw, pr = S.pr;
            const sel = r.id === selectedId;
            if (r.g.t === 'pt') {
                L.circleMarker([r.g.lat, r.g.lng], {
                    renderer, interactive: false, radius: sel ? pr + 3 : pr,
                    color: sel ? '#FFEB00' : '#FFFFFF', weight: sel ? 4 : 2, fillColor: s.c, fillOpacity: 0.95
                }).addTo(g);
            } else if (r.g.c && r.g.c.length >= 2) {
                if (sel) L.polyline(r.g.c, { renderer, interactive: false, color: '#FFEB00', weight: lw + 6, opacity: 0.9 }).addTo(g);
                L.polyline(r.g.c, { renderer, interactive: false, color: '#FFFFFF', weight: lw + 3, opacity: 0.9 }).addTo(g);
                L.polyline(r.g.c, { renderer, interactive: false, color: s.c, weight: lw, opacity: 1, dashArray: S.dash && stKey(r.kind, r) !== 'done' ? `${Math.round(lw * 2)} ${Math.round(lw * 1.2)}` : null }).addTo(g);
            }
        });
        drawAging();
    }
    function hitTest(ll) {
        const mp = map();
        if (!mp || !kind) return null;
        const cp = mp.latLngToContainerPoint(ll);
        let best = null, bd = isTouch() ? 18 : 11;
        const recs = visibleRecords();
        recs.forEach(r => {
            if (!r.g || r.g.t !== 'pt') return;
            bd = Math.max(bd, sty[r.kind].pr + 4);
            const q = mp.latLngToContainerPoint([r.g.lat, r.g.lng]);
            const d = Math.hypot(q.x - cp.x, q.y - cp.y);
            if (d < bd) { bd = d; best = r; }
        });
        if (best) return best;
        bd = isTouch() ? 12 : 7;
        recs.forEach(r => {
            if (r.g && r.g.t === 'ln') bd = Math.max(bd, sty[r.kind].lw / 2 + 4);
            if (!r.g || r.g.t !== 'ln' || !r.g.c) return;
            let prev = mp.latLngToContainerPoint(r.g.c[0]);
            for (let j = 1; j < r.g.c.length; j++) {
                const q = mp.latLngToContainerPoint(r.g.c[j]);
                const dx = q.x - prev.x, dy = q.y - prev.y, L2 = dx * dx + dy * dy;
                const t = L2 ? Math.max(0, Math.min(1, ((cp.x - prev.x) * dx + (cp.y - prev.y) * dy) / L2)) : 0;
                const d = Math.hypot(prev.x + t * dx - cp.x, prev.y + t * dy - cp.y);
                if (d < bd) { bd = d; best = r; }
                prev = q;
            }
        });
        return best;
    }
    // 지도 클릭(map.js): 관망관리 화면에서 기록을 누르면 그 기록 상세를 열고 true
    function onMapClick(e) {
        if (!kind || placing) return false;
        const r = hitTest(e.latlng);
        if (r) { openRecord(r.id); return true; }
        const a = agingHit(e.latlng);
        if (a) { openAgingItem(a); return true; }
        return false;
    }

    // ───────────────────────── 화면 전환 ─────────────────────────
    function setView(viewType) {
        const k = VIEW_KIND[viewType] || null;
        if (k || viewType === 'MONTHLY_REPORT') load();
        if (k === kind) { if (k) renderPanel(); return; }
        if (placing) stopPlacing();
        const wasOn = !!kind;
        kind = k;
        selectedId = null;
        if (kind && !activeLayer) activeLayer = kind;
        if (!kind) closeReport();
        document.body.classList.toggle('manage-mode', !!kind);
        syncNetPanel();
        const title = document.querySelector('#gisLayerControlPanel .glc-title');
        if (title && kind) title.textContent = '관망관리';
        else if (title && !document.body.classList.contains('survey-mode')) title.textContent = '관망 레이어';
        ensureLayer();
        drawMap();
        renderPanel();
        if (kind && !wasOn) document.dispatchEvent(new CustomEvent('nm-active-layer', { detail: activeLayer }));
        else if (window.QgEdit) window.QgEdit.sync();
        if (kind && !wasOn && mm() && typeof mm().setLayerDrawerOpen === 'function' && mm().isLayerDrawerOpen && !mm().isLayerDrawerOpen() && window.innerWidth > 768) mm().setLayerDrawerOpen(true);
    }

    // ───────────────────────── 레이어 창: 조서·대장·가져오기 + 관리 레이어 트리 + 노후관선정 ─────────────────────────
    function kindRowHtml(k) {
        const K = KINDS[k];
        const all = records(k);
        const cnt = {};
        all.forEach(r => { const s = stKey(k, r); cnt[s] = (cnt[s] || 0) + 1; });
        const showSubs = K.status.length > 1 && k !== 'netfix';
        const list = vis[k].open ? visibleRecords(k).filter(r => r.kind === k).sort((a, b) => String((b.f || {}).date || b.createdAt || '').localeCompare(String((a.f || {}).date || a.createdAt || ''))) : [];
        const noLoc = all.filter(r => !r.g).length;
        // 점·선 하위 레이어: 관망도보완은 늘, 다른 레이어는 두 모양이 다 있을 때
        const gc = { pt: 0, ln: 0 };
        all.forEach(r => { const gt = geomOf(r); if (gt) gc[gt]++; });
        const showGeo = K.bothGeom || (gc.pt && gc.ln);
        return `<div class="nm-layer ${vis[k].on ? '' : 'off'} ${activeLayer === k ? 'active' : ''}" data-k="${k}" style="--c:${K.color}">
            <div class="nm-layer-head">
                <span class="nm-layer-chk"><input type="checkbox" data-vis="${k}" ${vis[k].on ? 'checked' : ''} title="지도에 보이기">
                    <button type="button" class="nm-layer-sel" data-sel="${k}" title="이 레이어 선택 (총괄조서·대장 대상)"><span class="nm-layer-ic" style="background:${K.color}"><i class="fa-solid ${K.icon}"></i></span>
                    ${window.QgEdit && window.QgEdit.isEditing && window.QgEdit.isEditing('nm:' + k) ? `<span class="glc-edit-pencil" title="편집 중">${window.QgEdit.pencilSvg}</span>` : ''}<span class="nm-layer-name">${esc(K.name)}</span></button></span>
                <span class="nm-layer-cnt">${all.length}</span>
                <span class="nm-layer-acts">
                <button type="button" class="nm-ic-btn ${styOpen.has(k) ? 'on' : ''}" data-sty="${k}" title="색·선 굵기·심볼 크기"><i class="fa-solid fa-palette"></i></button>
                <button type="button" class="nm-ic-btn" data-shp="${k}" title="${esc(K.name)} SHP 내보내기"><i class="fa-solid fa-file-export"></i></button>
                ${all.length && isAdminUser() ? `<button type="button" class="nm-ic-btn" data-clr="${k}" title="${esc(K.name)} 기록 모두 지우기 (백업 받은 뒤, 관리자)"><i class="fa-solid fa-trash"></i></button>` : ''}
                <button type="button" class="nm-ic-btn" data-open="${k}" title="목록 보기"><i class="fa-solid fa-chevron-${vis[k].open ? 'up' : 'down'}"></i></button>
                </span>
            </div>
            ${NP() && NP().who(k) ? `<div class="nm-who">담당 ${esc(NP().who(k))}</div>` : ''}
            ${styOpen.has(k) ? styHtml(k) : ''}
            ${showSubs ? `<div class="nm-subs">${K.status.map(s => `<label class="nm-sub"><input type="checkbox" data-sub="${k}:${s.k}" ${vis[k][s.k] !== false ? 'checked' : ''}>
                <span class="nm-dot" data-dot="${k}:${s.k}" style="background:${s.c}"></span><span>${esc(s.n)}</span><b>${cnt[s.k] || 0}</b></label>`).join('')}</div>` : ''}
            ${showGeo ? `<div class="nm-subs nm-geo">${['ln', 'pt'].map(gt => `<span class="nm-sub"><input type="checkbox" data-geo="${k}:${gt}" ${vis[k]['g_' + gt] !== false ? 'checked' : ''} title="지도에 보이기">
                <span class="nm-geo-ic ${gt}"></span><span>${gt === 'ln' ? '선' : '점'} 레이어${k === 'netfix' ? (gt === 'ln' ? ' (관로)' : ' (밸브 등)') : ''}</span><b>${gc[gt]}</b>
                <button type="button" class="nm-ic-btn sm" data-shpg="${k}:${gt}" title="${esc(K.name)} ${gt === 'ln' ? '선' : '점'} 레이어만 SHP 로 내보내기" ${gc[gt] ? '' : 'disabled'}><i class="fa-solid fa-file-export"></i></button></span>`).join('')}</div>` : ''}
            ${noLoc ? `<div class="nm-warn">위치 없는 기록 ${noLoc}건 · 목록에서 눌러 위치 지정</div>` : ''}
            ${vis[k].open ? `<div class="nm-list">${list.slice(0, 300).map(r => {
                const s = statusOf(k, stKey(k, r)); const f = r.f || {};
                return `<div class="nm-row ${r.id === selectedId ? 'on' : ''}" data-id="${esc(r.id)}"><span class="nm-dot" style="background:${s.c}"></span>
                    <span class="nm-row-main"><b>${esc(r.no || '-')}</b> <small>${esc(f.date || '')}</small><br><span class="nm-row-sub">${esc(f.addr || (r.g ? '' : '위치 없음'))}${f.blk ? ' · ' + esc(f.blk) : ''}</span></span>
                    <span class="nm-st" style="color:${s.c}">${esc(s.n)}</span></div>`;
            }).join('') || '<div class="sv-task-empty">기록이 없습니다</div>'}${list.length > 300 ? `<div class="sv-task-empty">… 외 ${list.length - 300}건</div>` : ''}</div>` : ''}
        </div>`;
    }
    function agingHtml() {
        const m = mm();
        const blocks = ((m && m.gisData && m.gisData.blocks) || []).map(b => b.name).sort((a, b) => a.localeCompare(b, 'ko'));
        const res = aging.results;
        return `<div class="nm-layer nm-aging ${aging.on ? '' : 'off'} ${activeLayer === 'aging' ? 'active' : ''}" style="--c:#F59E0B">
            <div class="nm-layer-head">
                <span class="nm-layer-chk"><input type="checkbox" id="nmAgingOn" ${aging.on ? 'checked' : ''} title="지도에 보이기">
                    <button type="button" class="nm-layer-sel" data-sel="aging" title="이 레이어 선택 (총괄조서·대장 대상)"><span class="nm-layer-ic" style="background:#F59E0B"><i class="fa-solid fa-clock-rotate-left"></i></span>
                    <span class="nm-layer-name">노후관선정</span></button></span>
                <span class="nm-layer-cnt">${res.length}</span>
                <button type="button" class="nm-ic-btn ${styOpen.has('aging') ? 'on' : ''}" data-sty="aging" title="색·선 굵기"><i class="fa-solid fa-palette"></i></button>
                <button type="button" class="nm-ic-btn" id="nmAgingShp" title="선정 결과 SHP 내보내기" ${res.length ? '' : 'disabled'}><i class="fa-solid fa-file-export"></i></button>
            </div>
            ${styOpen.has('aging') ? styHtml('aging') : ''}
            <div class="nm-aging-run">
                <select class="nm-sel" id="nmAgingBlk"><option value="">블록 선택…</option>${blocks.map(b => `<option ${b === aging.blk ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>
                <button type="button" class="nm-ic-btn strong" id="nmAgingRun" title="선택한 블록에서 노후관 선정"><i class="fa-solid fa-play"></i></button>
                <button type="button" class="nm-ic-btn strong" id="nmAgingAll" title="김해 전체 블록에서 점수가 높은 관로 자동 선정"><i class="fa-solid fa-wand-magic-sparkles"></i></button>
                <button type="button" class="nm-ic-btn" id="nmAgingClear" title="결과 지우기" ${res.length ? '' : 'disabled'}><i class="fa-solid fa-eraser"></i></button>
            </div>
            <div class="nm-aging-opt">경과 <input type="number" id="nmAgingAge" value="${aging.minAge}" min="0" max="80"> 년 이상 · 점수 = 경과연수 + 관종 + 누수 이력</div>
            ${aging.msg ? `<div class="nm-aging-msg">${esc(aging.msg)}</div>` : ''}
            ${res.length ? `<div class="nm-list">${res.slice(0, 100).map((a, i) => `<div class="nm-row ${aging.sel === a.id ? 'on' : ''}" data-aging="${esc(a.id)}"><span class="nm-rank">${i + 1}</span>
                <span class="nm-row-main"><b>${esc(a.lbl)}</b><br><span class="nm-row-sub">${esc(a.blk || '')} · ${a.age}년 · 누수 ${a.leaks}건</span></span>
                <span class="nm-st" style="color:#D97706">${a.score}점</span></div>`).join('')}${res.length > 100 ? `<div class="sv-task-empty">… 외 ${res.length - 100}건 (SHP 로 모두 내보낼 수 있음)</div>` : ''}</div>` : ''}
        </div>`;
    }
    function renderPanel() {
        const box = $('nmSection');
        if (!box) return;
        if (!kind) { box.innerHTML = ''; return; }
        const scroll = box.querySelector('.nm-tree') ? box.querySelector('.nm-tree').scrollTop : 0;
        box.innerHTML = `
            <div class="nm-top">
                <button type="button" class="nm-top-btn" data-act="summary"><i class="fa-solid fa-table-list"></i><span>총괄조서</span></button>
                <button type="button" class="nm-top-btn" data-act="ledger"><i class="fa-solid fa-book"></i><span>대장</span></button>
                <button type="button" class="nm-top-btn" data-act="import"><i class="fa-solid fa-file-import"></i><span>가져오기</span></button>
                <button type="button" class="nm-top-btn" data-act="shp" title="관리 레이어를 SHP 로 내보내기 (레이어·점·선마다 파일)"><i class="fa-solid fa-file-export"></i><span>SHP</span></button>
                <button type="button" class="nm-top-btn nm-top-apply" data-act="apply" title="관망도보완(관종·관경·심도, 새 관로·밸브)·경계밸브현황(개폐·구경·회전수)을 관망도 기존 레이어에 반영"><i class="fa-solid fa-file-circle-check"></i><span>반영</span></button>
            </div>
            <div class="nm-active-note">조서·대장 대상: <b style="color:${layerColor(activeLayer || kind)}">${esc(layerName(activeLayer || kind))}</b> <small>(아래 레이어 이름을 눌러 바꿈)</small></div>
            ${NP() ? `<button type="button" class="nm-nas-line" id="nmNas" title="레이어마다 담당자와 회사 폴더를 정하고 이 PC 에 연결합니다"><i class="fa-solid fa-folder-open"></i> NAS 폴더 <b>${({ off: 'PC 에서만', none: '연결 전', prompt: '열기 필요', error: '못 읽음', ready: '연결됨' })[NP().status(KINDS[activeLayer] ? activeLayer : kind)]}</b></button>${window.NasFiles ? window.NasFiles.panelHtml() : ''}` : ''}
            <input type="search" class="nm-search" id="nmSearch" placeholder="관리번호·주소·블록 검색" value="${esc(searchText)}">
            <div class="nm-tree">
                ${Object.keys(KINDS).map(kindRowHtml).join('')}
                ${agingHtml()}
            </div>
            <button type="button" class="nm-layers-toggle ${showLayers ? 'on' : ''}" id="nmLayersToggle"><i class="fa-solid fa-layer-group"></i> 관망 레이어 ${showLayers ? '닫기' : '열기'} <i class="fa-solid fa-chevron-${showLayers ? 'left' : 'right'}"></i></button>`;
        const tree = box.querySelector('.nm-tree');
        if (tree) tree.scrollTop = scroll;
        box.querySelectorAll('[data-act]').forEach(b => b.onclick = () => {
            const a = b.dataset.act;
            if (a === 'summary') openReport('summary');
            else if (a === 'ledger') openReport('ledger');
            else if (a === 'import') openImport(activeLayer && activeLayer !== 'aging' ? activeLayer : null);
            else if (a === 'apply') { if (window.LayerApply) window.LayerApply.open('manage'); }
            else if (a === 'shp') openShpDialog(KINDS[activeLayer] ? [activeLayer + ':ln', activeLayer + ':pt'] : null);
        });
        const nb = $('nmNas'); if (nb) nb.onclick = () => NP().openSetup();
        const fb = $('nmFind'); if (fb) fb.onclick = () => window.NasFiles.openSearch();
        box.querySelectorAll('[data-sel]').forEach(b => b.onclick = () => {
            setActiveLayer(b.dataset.sel);
            const rep = $('nmReport');
            if (rep && rep.style.display !== 'none' && reportState) openReport(reportState.type, b.dataset.sel, 'all');
        });
        box.querySelectorAll('[data-vis]').forEach(c => c.onchange = () => { vis[c.dataset.vis].on = c.checked; saveVis(); drawMap(); renderPanel(); });
        box.querySelectorAll('[data-sub]').forEach(c => c.onchange = () => { const [k, s] = c.dataset.sub.split(':'); vis[k][s] = c.checked; saveVis(); drawMap(); renderPanel(); });
        box.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { const k = b.dataset.open; vis[k].open = !vis[k].open; saveVis(); renderPanel(); });
        // 모양(색·굵기·크기): 움직이는 동안은 지도만 다시 그림(한 프레임에 한 번), 놓으면 저장
        let styRaf = 0;
        const redraw = () => { cancelAnimationFrame(styRaf); styRaf = requestAnimationFrame(drawMap); };
        box.querySelectorAll('[data-sty]').forEach(b => b.onclick = () => { const k = b.dataset.sty; if (styOpen.has(k)) styOpen.delete(k); else styOpen.add(k); renderPanel(); });
        box.querySelectorAll('[data-col]').forEach(inp => {
            const [k, c] = inp.dataset.col.split(':');
            inp.oninput = () => { sty[k].col[c] = inp.value; applyStyColors(); redraw(); box.querySelectorAll(`.nm-dot[data-dot="${k}:${c}"]`).forEach(d => { d.style.background = inp.value; }); };
            inp.onchange = () => { inp.oninput(); saveSty(); renderPanel(); };
        });
        box.querySelectorAll('[data-rng]').forEach(inp => {
            const [k, key] = inp.dataset.rng.split(':');
            inp.oninput = () => { sty[k][key] = +inp.value; const b = inp.parentNode.querySelector('b'); if (b) b.textContent = inp.value; redraw(); };
            inp.onchange = () => { inp.oninput(); saveSty(); };
            inp.ondblclick = () => { inp.value = STY_DEF[k][key]; inp.onchange(); };   // 두 번 누르면 처음 값
        });
        box.querySelectorAll('[data-dash]').forEach(c => c.onchange = () => { sty[c.dataset.dash].dash = c.checked; saveSty(); drawMap(); });
        box.querySelectorAll('[data-styreset]').forEach(b => b.onclick = () => { const k = b.dataset.styreset; sty[k] = styCopy(k); applyStyColors(); saveSty(); drawMap(); renderPanel(); });
        box.querySelectorAll('[data-shp]').forEach(b => b.onclick = () => openShpDialog([b.dataset.shp + ':ln', b.dataset.shp + ':pt']));
        box.querySelectorAll('[data-clr]').forEach(b => b.onclick = () => openClear(b.dataset.clr));
        box.querySelectorAll('[data-shpg]').forEach(b => b.onclick = () => { const [k, gt] = b.dataset.shpg.split(':'); exportShp([{ k, gt }], `${KINDS[k].name}_${GEOM_NAME[gt]}_SHP_${today()}`); });
        box.querySelectorAll('[data-geo]').forEach(c => c.onchange = () => { const [k, gt] = c.dataset.geo.split(':'); vis[k]['g_' + gt] = c.checked; saveVis(); drawMap(); });
        box.querySelectorAll('.nm-row[data-id]').forEach(el => el.onclick = () => openRecord(el.dataset.id, true));
        box.querySelectorAll('.nm-row[data-aging]').forEach(el => el.onclick = () => { const a = aging.results.find(x => x.id === el.dataset.aging); if (a) openAgingItem(a, true); });
        const s = $('nmSearch');
        if (s) {
            s.oninput = () => {
                searchText = s.value;
                clearTimeout(s._t);
                s._t = setTimeout(() => { drawMap(); const pos = s.selectionStart; renderPanel(); const s2 = $('nmSearch'); if (s2) { s2.focus(); try { s2.setSelectionRange(pos, pos); } catch (e) {} } }, 250);
            };
        }
        const lt = $('nmLayersToggle');
        if (lt) lt.onclick = () => setShowLayers(!showLayers);
        // 노후관선정
        const on = $('nmAgingOn');
        if (on) on.onchange = () => { aging.on = on.checked; drawAging(); renderPanel(); };
        const bs = $('nmAgingBlk');
        if (bs) bs.onchange = () => { aging.blk = bs.value; };
        const ag = $('nmAgingAge');
        if (ag) ag.onchange = () => { aging.minAge = Math.max(0, parseInt(ag.value, 10) || 0); };
        const run = $('nmAgingRun');
        if (run) run.onclick = () => { if (!aging.blk) { alert('노후관을 선정할 블록을 먼저 고르세요.'); return; } runAging('block'); };
        const all = $('nmAgingAll');
        if (all) all.onclick = () => runAging('all');
        const clr = $('nmAgingClear');
        if (clr) clr.onclick = () => { aging.results = []; aging.msg = ''; aging.sel = null; drawAging(); renderPanel(); if (reportState && reportState.k === 'aging' && $('nmReport') && $('nmReport').style.display !== 'none') openReport(reportState.type, 'aging'); };
        const ashp = $('nmAgingShp');
        if (ashp) ashp.onclick = exportAgingShp;
    }

    // ───── 관망 레이어 창: 관망관리 레이어 창 오른쪽에 붙어 열리고, X 로 닫힘 ─────
    // 3.관망도 레이어 목록(.glc-network-section)을 이 창으로 옮겨 그대로 씀 (닫거나 관망관리를 떠나면 원래 자리로)
    let netHome = null;
    // 지금 화면(관망관리·현장조사)에 맞춰 창을 열거나 닫고, 두 화면의 버튼 글자를 맞춤
    function syncNetPanel() {
        const md = netMode();
        showLayers = !!(md && netOpen[md]);
        if (showLayers) openNetPanel(); else closeNetPanel();
        const sv = $('svNetToggle');
        if (sv) {
            const on = !!netOpen.survey;
            sv.classList.toggle('on', on);
            sv.innerHTML = `<i class="fa-solid fa-layer-group"></i> 관망 레이어 ${on ? '닫기' : '열기'} <i class="fa-solid fa-chevron-${on ? 'left' : 'right'}"></i>`;
        }
    }
    function setShowLayers(on) {
        const md = netMode();
        if (!md) return;
        netOpen[md] = !!on;
        try { localStorage.setItem(LS_NETOPEN, JSON.stringify(netOpen)); localStorage.removeItem(LS_SHOWLAYERS); } catch (e) {}
        syncNetPanel();
        if (kind) renderPanel();
    }
    // 관망 레이어 창 폭: 오른쪽 끝을 끌어 조절 (PC, 200~520px, 두 번 누르면 250px). [+]·편집 막대·조서 창이 CSS --nm-net-w 를 따라 비켜남
    const LS_NETW = 'net_panel_width_v1';
    function netWidthGrip(pn) {
        const set = (w) => {
            if (w) document.body.style.setProperty('--nm-net-w', w + 'px'); else document.body.style.removeProperty('--nm-net-w');
            document.dispatchEvent(new CustomEvent('nm-net-change'));
        };
        const lim = (w) => Math.round(Math.max(200, Math.min(520, w)));
        try { const w = parseInt(localStorage.getItem(LS_NETW), 10); if (w) set(lim(w)); } catch (e) {}
        const g = document.createElement('div');
        g.className = 'glc-width-resizer';
        g.title = '끌어서 관망 레이어 창 폭 조절 (두 번 누르면 기본 폭)';
        let x0 = 0, w0 = 0, on = false;
        g.addEventListener('pointerdown', (e) => { on = true; x0 = e.clientX; w0 = pn.offsetWidth; try { g.setPointerCapture(e.pointerId); } catch (er) {} g.classList.add('resizing'); e.preventDefault(); e.stopPropagation(); });
        g.addEventListener('pointermove', (e) => { if (on) set(lim(w0 + e.clientX - x0)); });
        const end = () => { if (!on) return; on = false; g.classList.remove('resizing'); try { localStorage.setItem(LS_NETW, String(pn.offsetWidth)); } catch (er) {} };
        g.addEventListener('pointerup', end);
        g.addEventListener('pointercancel', end);
        g.addEventListener('dblclick', (e) => { e.stopPropagation(); set(0); try { localStorage.removeItem(LS_NETW); } catch (er) {} });
        pn.appendChild(g);
    }
    function openNetPanel() {
        const sec = document.querySelector('.glc-network-section');
        const drawer = $('gisLayerControlPanel');
        if (!sec || !drawer) return;
        let pn = $('nmNetPanel');
        if (!pn) {
            pn = document.createElement('div');
            pn.id = 'nmNetPanel';
            pn.className = 'nm-net-panel';
            pn.innerHTML = `<div class="nm-net-head"><b><i class="fa-solid fa-layer-group"></i> 관망 레이어</b>
                <button type="button" class="glc-toggle-all-btn" id="nmNetAll" title="관망 레이어 모두 켜기/끄기">전체</button>
                <button type="button" class="nm-net-x" id="nmNetClose" title="닫기"><i class="fa-solid fa-xmark"></i></button></div>
                <div class="nm-net-body"></div>`;
            drawer.parentElement.appendChild(pn);
            if (window.L) { L.DomEvent.disableClickPropagation(pn); L.DomEvent.disableScrollPropagation(pn); }
            $('nmNetClose').onclick = () => setShowLayers(false);
            $('nmNetAll').onclick = () => { const b = $('btnGlcToggleAll'); if (b) b.click(); };
            netWidthGrip(pn);
        }
        if (!netHome) netHome = { parent: sec.parentElement, next: sec.nextSibling };
        pn.querySelector('.nm-net-body').appendChild(sec);
        pn.style.display = 'flex';
        document.body.classList.add('nm-net-open');
        document.dispatchEvent(new CustomEvent('nm-net-change'));
    }
    function closeNetPanel() {
        const pn = $('nmNetPanel');
        const sec = pn && pn.querySelector('.glc-network-section');
        if (sec && netHome) netHome.parent.insertBefore(sec, netHome.next && netHome.next.parentElement === netHome.parent ? netHome.next : null);
        netHome = null;
        if (pn) pn.style.display = 'none';
        document.body.classList.remove('nm-net-open');
        document.dispatchEvent(new CustomEvent('nm-net-change'));
    }
    // 레이어 서랍을 접으면 관망 레이어 창도 닫음
    document.addEventListener('glc-drawer-change', () => {
        const m = mm();
        if (showLayers && m && m.isLayerDrawerOpen && !m.isLayerDrawerOpen()) setShowLayers(false);
    });

    // 등록은 관망도 [+] 편집 막대(js/qgEdit.js)의 점·선 객체 추가로 함 (2026-12-07, 레이어별 [+] 메뉴 삭제)

    // ───────────────────────── 노후관선정 (기본: 경과연수 + 관종 + 누수 이력 점수) ─────────────────────────
    const aging = { on: true, blk: '', minAge: 30, results: [], msg: '', sel: null, grp: null };
    // 관종 점수 (기본값, 나중에 기준표를 받으면 조정). 원본 라벨이 영문·한글이 섞여 있어 둘 다 봄
    const MAT_RULES = [
        [/DCIP|KCIP|닥타일|덕타일|DUCTILE/i, 5, '덕타일주철관'],
        [/STS|SSP|스테인|스텐/i, 0, '스테인리스관'],
        [/^GSP|아연도/i, 25, '아연도강관'],
        [/^CIP$|^CI$|주철관\(CI\)|회주철|^주철관$/i, 25, '주철관'],
        [/^SP|^ASP|^SPOL|강관|PLP|피복강/i, 15, '강관'],
        [/PVC|HI-?VP|HI-?3P|비닐/i, 15, 'PVC계'],
        [/^PE|폴리에틸렌|PE관|^EP$/i, 8, 'PE계']
    ];
    function matPts(mat) {
        const m = String(mat || '').trim();
        if (!m || m === '--' || m === '미분류' || m === '기타') return 8;
        for (const [re, p] of MAT_RULES) if (re.test(m)) return p;
        return 8;
    }
    function agePts(age) { return age >= 40 ? 40 : age >= 30 ? 30 : age >= 20 ? 15 : age >= 10 ? 5 : 0; }
    function runAging(scope) {
        const m = mm(), le = window.LayerEdit;
        if (!m || !m.gisData) return;
        const t0 = performance.now();
        const year = new Date().getFullYear();
        let ring = null, bb = null;
        if (scope === 'block') {
            const b = le && le.blockByName(aging.blk);
            if (!b) { alert('블록을 찾지 못했습니다.'); return; }
            ring = b.coordinates; bb = le.bboxOf(ring);
        }
        // 누수 기록(오탐 제외) 격자: 관로 10m 안의 누수 건수
        const leakGrid = new Map(), C = 1 / 0.0005;
        records('leak').forEach(r => {
            if (!r.g || stKey('leak', r) === 'false') return;
            const c = centerOf(r.g);
            const key = Math.floor(c[0] * C) + ',' + Math.floor(c[1] * C);
            (leakGrid.get(key) || leakGrid.set(key, []).get(key)).push(c);
        });
        const leaksNear = (cs, brk) => {
            let n = 0;
            const seen = new Set();
            cs.forEach(p => {
                const gx = Math.floor(p[0] * C), gy = Math.floor(p[1] * C);
                for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
                    (leakGrid.get((gx + dx) + ',' + (gy + dy)) || []).forEach(q => {
                        if (seen.has(q)) return;
                        for (let i = 1; i < cs.length; i++) {
                            if (brk && brk.includes(i)) continue;
                            if (m.distToSegmentMeters(q[0], q[1], cs[i - 1][0], cs[i - 1][1], cs[i][0], cs[i][1]) <= 10) { seen.add(q); n++; break; }
                        }
                    });
                }
            });
            return n;
        };
        const out = [];
        ['pipesLm', 'pipesLm2'].forEach(key => {
            let list = m.gisData[key] || [];
            if (bb) {
                const ix = key === 'pipesLm' ? m.spatialIndexLm : m.spatialIndexLm2;
                list = ix ? ix.query(bb[0], bb[1], bb[2], bb[3], []) : list;
            }
            list.forEach(p => {
                if (p._deleted) return;
                const cs = p.coordinates || p.c;
                if (!cs || cs.length < 2) return;
                const lbl = p._editLbl || p.pip_lbl || '';
                const parts = String(lbl).split('/');
                const y = parseInt(parts[0], 10);
                if (!(y > 1900 && y <= year)) return;
                const age = year - y;
                if (age < aging.minAge) return;
                if (ring) {
                    const mid = cs[Math.floor(cs.length / 2)];
                    if (!le.pointInRing(mid[0], mid[1], ring)) return;
                }
                const lk = leakGrid.size ? leaksNear(cs, p.brk) : 0;
                const score = agePts(age) + matPts(parts[1]) + Math.min(30, lk * 10);
                out.push({ id: p.id, item: p, lbl, age, mat: parts[1] || '', dia: p.dia, len: p.len, leaks: lk, score });
            });
        });
        out.sort((a, b) => b.score - a.score || b.age - a.age);
        const total = out.length;
        aging.results = scope === 'all' ? out.slice(0, 200) : out.slice(0, 1000);
        aging.results.forEach(a => {
            const cs = a.item.coordinates || a.item.c;
            const mid = cs[Math.floor(cs.length / 2)];
            a.blk = (m.findContainingBlock && m.findContainingBlock(mid[0], mid[1])) || '';
        });
        aging.on = true;
        aging.sel = null;
        aging.msg = scope === 'all'
            ? `김해 전체에서 ${aging.minAge}년 이상 ${total.toLocaleString()}개 중 점수 상위 ${aging.results.length}개 (${Math.round(performance.now() - t0)}ms)`
            : `${aging.blk}: ${aging.minAge}년 이상 ${total.toLocaleString()}개${total > aging.results.length ? `, 상위 ${aging.results.length}개` : ''}`;
        drawAging();
        if (activeLayer !== 'aging') activeLayer = 'aging';
        renderPanel();
        const rep = $('nmReport');
        if (rep && rep.style.display !== 'none' && reportState && reportState.k === 'aging') openReport(reportState.type, 'aging');
        if (aging.results.length && map()) {
            const pts = [];
            aging.results.forEach(a => (a.item.coordinates || a.item.c).forEach(p => pts.push(p)));
            map().fitBounds(L.latLngBounds(pts).pad(0.1), { maxZoom: 17, animate: true });
        }
    }
    function drawAging() {
        const mp = map();
        if (!mp) return;
        if (!aging.grp) aging.grp = L.layerGroup();
        aging.grp.clearLayers();
        if (!kind || !aging.on || !aging.results.length) { if (mp.hasLayer(aging.grp)) mp.removeLayer(aging.grp); return; }
        if (!mp.hasLayer(aging.grp)) aging.grp.addTo(mp);
        if (!renderer) renderer = L.canvas({ padding: 0.3 });
        const S = sty.aging, lw = S.lw;
        aging.results.forEach(a => {
            const cs = a.item.brk ? window.gisParts(a.item) : a.item.coordinates || a.item.c;
            const sel = a.id === aging.sel;
            L.polyline(cs, { renderer, interactive: false, color: sel ? '#FFEB00' : '#78350F', weight: sel ? lw + 6 : lw + 4, opacity: 0.55 }).addTo(aging.grp);
            L.polyline(cs, { renderer, interactive: false, color: a.score >= 70 ? S.col.hi : a.score >= 50 ? S.col.mid : S.col.lo, weight: lw, opacity: 1 }).addTo(aging.grp);
        });
    }
    function agingHit(ll) {
        const mp = map();
        if (!mp || !aging.on || !aging.results.length) return null;
        const cp = mp.latLngToContainerPoint(ll);
        let best = null, bd = isTouch() ? 12 : 7;
        aging.results.forEach(a => {
            const cs = a.item.coordinates || a.item.c;
            let prev = mp.latLngToContainerPoint(cs[0]);
            for (let j = 1; j < cs.length; j++) {
                const q = mp.latLngToContainerPoint(cs[j]);
                if (a.item.brk && a.item.brk.includes(j)) { prev = q; continue; }
                const dx = q.x - prev.x, dy = q.y - prev.y, L2 = dx * dx + dy * dy;
                const t = L2 ? Math.max(0, Math.min(1, ((cp.x - prev.x) * dx + (cp.y - prev.y) * dy) / L2)) : 0;
                const d = Math.hypot(prev.x + t * dx - cp.x, prev.y + t * dy - cp.y);
                if (d < bd) { bd = d; best = a; }
                prev = q;
            }
        });
        return best;
    }
    function openAgingItem(a, pan) {
        aging.sel = a.id;
        drawAging();
        renderPanel();
        const m = mm();
        if (!m) return;
        const cs = a.item.coordinates || a.item.c;
        if (pan) m.map.fitBounds(L.latLngBounds(cs).pad(0.8), { maxZoom: 19, animate: true });
        m.setGisSelection({ kind: 'line', item: a.item });
        if (typeof window.onFacilitySelected === 'function') window.onFacilitySelected({ ...a.item, category: '상수관로', facilityType: 'PIPE' });
    }

    // ───────────────────────── SHP 내보내기 (관리 레이어·노후관 선정 결과) ─────────────────────────
    function fieldName(fd) { return String(fd.k).toUpperCase().slice(0, 10); }   // 예전(2026-12-07~08 오전) 내보내기 필드 이름 = 항목 키 대문자
    // SHP 필드 이름 (2026-12-08): 원본 SHP 처럼 한글, DBF 한계 10바이트(EUC-KR 한글 = 2바이트 → 5자). fd.shp 가 있으면 그 이름
    const kLen = (s) => [...String(s)].reduce((n, ch) => n + (ch.charCodeAt(0) < 128 ? 1 : 2), 0);
    const kCut = (s, n) => { let t = ''; for (const ch of String(s)) { if (kLen(t + ch) > n) break; t += ch; } return t; };
    function shpFieldName(fd) { return fd.shp || kCut(String(fd.l || fd.k).replace(/\(.*?\)/g, '').replace(/[\s·.,/]+/g, ''), 10) || fieldName(fd); }
    // 사진 칸 필드 이름: '사진' + 칸 이름 첫 말 (누수위치도 → 사진누수위, 보완전 → 사진보완전 …)
    function phFieldName(sl) { const w0 = String(sl.t).replace(/\(.*?\)/g, '').trim().split(/\s+/)[0].replace(/^사진|사진$/g, ''); return kCut('사진' + w0, 10); }
    // SHP 내보내기(2026-12-07, 12-08 한글 필드·EUC-KR·사진): 관리 레이어 × 모양(점·선)마다 SHP 한 벌, 작성한 항목은 모두 DBF 속성으로
    // 필드 = 관리번호·상태 + 양식 항목(한글) + 선길이/X·Y좌표 + 사진 칸(파일 이름) + 연결 시설 + 등록·수정 + REC_ID(다시 가져올 때 같은 기록 고침)
    function shpLayer(k, gt, list, phNames, fileName) {
        const K = KINDS[k];
        const fl = fieldsFor(K, gt);
        const num = (fd) => fd.type === 'num' || !!fd.num;
        const sls = K.photos ? phSlotsOf(K) : [];
        const fields = [
            { name: '관리번호', key: 'MNG_NO', label: '관리번호 (이 프로그램 기록 번호)', type: 'C' },
            { name: K.stLabel || '상태', key: 'STATUS', label: (K.stLabel || '상태') + ' (' + K.status.map(x => x.n).join('/') + ')', type: 'C' },
            ...fl.map(fd => ({ name: shpFieldName(fd), key: 'f:' + fd.k, label: fd.l + (fd.sec && K.sections ? ` [${(K.sections.find(x => x.k === fd.sec) || {}).t || ''}]` : ''), type: num(fd) ? 'N' : 'C', dec: num(fd) ? 2 : 0, fd })),
            gt === 'ln' ? { name: '선길이', key: 'LEN_M', label: '선 길이(m, 지도에서 계산)', type: 'N', dec: 1 } : null,
            gt === 'pt' ? { name: 'X좌표', key: 'X_5187', label: 'X 좌표 (EPSG:5187)', type: 'N', dec: 3 } : null,
            gt === 'pt' ? { name: 'Y좌표', key: 'Y_5187', label: 'Y 좌표 (EPSG:5187)', type: 'N', dec: 3 } : null,
            ...sls.map(sl => ({ name: phFieldName(sl), key: 'ph:' + sl.k, label: `사진 파일 이름: ${sl.t} (zip 안 '사진' 폴더 또는 회사 폴더, 여러 장은 ;)`, type: 'C', ph: true })),
            K.photos ? { name: '사진수', key: 'PHOTO_N', label: '사진 장수 (' + sls.map(x => x.t).join('+') + ')', type: 'N' } : null,
            { name: 'REF_ID', key: 'REF_ID', label: '연결 시설 ID', type: 'C' },
            { name: 'REF_CODE', key: 'REF_CODE', label: '연결 시설 관리번호', type: 'C' },
            { name: 'REF_LAYER', key: 'REF_LAYER', label: '연결 시설 레이어', type: 'C' },
            { name: '등록일', key: 'REG_DATE', label: '등록일', type: 'C' },
            { name: '등록자', key: 'REG_BY', label: '등록자', type: 'C' },
            { name: '수정일', key: 'UPD_DATE', label: '최근 수정일', type: 'C' },
            { name: '수정자', key: 'UPD_BY', label: '최근 수정자', type: 'C' },
            { name: 'REC_ID', key: 'REC_ID', label: '기록 ID (다시 가져오면 이 기록을 고침, 지우거나 바꾸지 마세요)', type: 'C' }
        ].filter(Boolean);
        // 이름 겹침 방지 (10바이트 안에서 끝에 숫자)
        const seen = new Set();
        fields.forEach(x => { let n = x.name, i = 2; while (seen.has(n)) n = kCut(x.name, 9 - String(i).length) + '_' + (i++); x.name = n; seen.add(n); });
        const one = (v) => String(v === undefined || v === null ? '' : v).replace(/\s*\r?\n\s*/g, ' / ').trim();
        // 최소 폭: 글 50·긴 글 254·날짜 10·숫자 12 (빈 칸이어도 QGIS 등에서 이어서 입력할 수 있게), 사진 이름 칸 80
        fields.forEach(x => { x.min = x.type === 'N' ? 12 : x.ph ? 80 : x.fd && x.fd.type === 'area' ? 254 : (x.fd && x.fd.type === 'date') || /_DATE$/.test(x.key) ? 10 : 50; });
        const features = list.map(r => {
            const f = r.f || {};
            const p = {
                MNG_NO: r.no || '', STATUS: statusOf(k, stKey(k, r)).n,
                REF_ID: r.ref ? r.ref.id || '' : '', REF_CODE: r.ref ? r.ref.code || '' : '', REF_LAYER: r.ref ? r.ref.layer || '' : '',
                REG_DATE: String(r.createdAt || '').slice(0, 10), REG_BY: r.createdBy || '',
                UPD_DATE: String(r.at || r.createdAt || '').slice(0, 10), UPD_BY: r.by || r.createdBy || '', REC_ID: r.id
            };
            fl.forEach(fd => { p['f:' + fd.k] = one(f[fd.k]); });
            if (gt === 'ln') p.LEN_M = lengthM(r.g.c);
            else if (window.ShpExport.toTM) { const t = window.ShpExport.toTM(r.g.lat, r.g.lng); p.X_5187 = t[0]; p.Y_5187 = t[1]; }
            const pn = phNames && phNames.get(r.id);
            sls.forEach(sl => { p['ph:' + sl.k] = [...pfOf(r, sl.k).filter(Boolean).map(x => (x.startsWith('프로그램 저장/') ? baseName(x) : x)), ...((pn && pn[sl.k]) || [])].join(';'); });
            if (K.photos) p.PHOTO_N = (r.ph ? (r.ph.b || 0) + (r.ph.a || 0) + (r.ph.s || 0) : 0) + pfN(r);
            return { g: gt === 'pt' ? [r.g.lat, r.g.lng] : r.g.c, p };
        });
        // 항목 숫자가 모두 정수면 소수 자리 없이 (관경 75.00 → 75)
        fields.forEach(fd => {
            if (fd.type !== 'N' || fd.dec !== 2) return;
            const vs = features.map(ft => parseFloat(String(ft.p[fd.key] ?? '').replace(/,/g, ''))).filter(v => !isNaN(v));
            if (vs.length && vs.every(v => Number.isInteger(v))) fd.dec = 0;   // 값이 하나도 없으면 소수 2자리 그대로 (심도 1.2 등 나중 입력용)
        });
        // ShpExport 는 p[name] 으로 읽음 → 키를 필드 이름으로 바꿔 넘김
        features.forEach(ft => { const q = {}; fields.forEach(x => { q[x.name] = ft.p[x.key]; }); ft.p = q; });
        return { name: fileName || `${K.name}_${GEOM_NAME[gt]}`, type: gt === 'pt' ? 'point' : 'line', fields: fields.map(x => ({ name: x.name, label: x.label, type: x.type, dec: x.dec, min: x.min })), features };
    }
    // sel = [{k, gt}], opt.visible = 지도에 보이는 것만(상태·점선 끄기·검색 반영)
    function shpRecords(k, gt, visibleOnly) {
        const src = visibleOnly ? visibleRecords(k).filter(r => r.kind === k) : records(k);
        return src.filter(r => geomOf(r) === gt && (gt === 'pt' ? isFinite(r.g.lat) : r.g.c && r.g.c.length >= 2));
    }
    // 사진: 저장된 사진을 받아 '사진/관리번호_칸번호.jpg' 로 (6건씩 함께 받음). onStep(n, N)
    async function shpPhotos(groups, onStep) {
        const files = [], names = new Map();
        const todo = [];
        groups.forEach(({ k, list }) => { if (KINDS[k].photos) list.forEach(r => { if (r.ph && (r.ph.b || r.ph.a || r.ph.s)) todo.push(r); }); });
        const b64 = (u) => { const i = u.indexOf(','), bin = atob(u.slice(i + 1)), a = new Uint8Array(bin.length); for (let j = 0; j < bin.length; j++) a[j] = bin.charCodeAt(j); return a; };
        await runPool(todo.map(r => async () => {
            const P = await loadPhotos(r.id);
            const base = String(r.no || r.id).replace(/[\\/:*?"<>|\s]/g, '_');
            const nm = {};
            ['b', 'a', 's'].forEach(sk => {
                nm[sk] = [];
                (P[sk] || []).forEach((u, i) => {
                    if (!/^data:image\//.test(u)) return;
                    const ext = /^data:image\/png/.test(u) ? 'png' : 'jpg';
                    const fn = `${base}_${sk}${i + 1}.${ext}`;
                    files.push({ path: '사진/' + fn, data: b64(u) });
                    nm[sk].push(fn);
                });
            });
            names.set(r.id, nm);
        }), 6, onStep);
        return { files, names };
    }
    // 한 관리 레이어에 점·선 중 한 모양만 내보내면 파일 이름은 '누수관리.shp' 하나 (둘 다면 '_점'·'_선')
    async function exportShp(sel, zipName, visibleOnly, opt) {
        if (!window.ShpExport) { alert('SHP 내보내기 도구를 불러오지 못했습니다.'); return false; }
        opt = opt || {};
        const groups = sel.map(x => ({ ...x, list: shpRecords(x.k, x.gt, visibleOnly) })).filter(o => o.list.length);
        if (!groups.length) { alert('내보낼 기록이 없습니다 (위치가 있는 기록만 내보냅니다).'); return false; }
        const per = {}; groups.forEach(o => { per[o.k] = (per[o.k] || 0) + 1; });
        let ph = { files: [], names: new Map() };
        if (opt.photos !== false) ph = await shpPhotos(groups, opt.onStep);
        const layers = groups.map(o => shpLayer(o.k, o.gt, o.list, ph.names, per[o.k] > 1 ? `${KINDS[o.k].name}_${GEOM_NAME[o.gt]}` : KINDS[o.k].name));
        return window.ShpExport.download(zipName, layers, { files: ph.files });
    }
    function exportKindShp(k) { return exportShp([{ k, gt: 'ln' }, { k, gt: 'pt' }], `${KINDS[k].name}_SHP_${today()}`); }
    // 내보낼 레이어 고르기 창: 관리 레이어마다 선·점 줄, 고른 것을 zip 하나에 레이어별 SHP 로
    function openShpDialog(pre) {
        const old = $('nmShpDlg'); if (old) old.remove();
        const rows = [];
        Object.keys(KINDS).forEach(k => ['ln', 'pt'].forEach(gt => {
            const n = shpRecords(k, gt, false).length;
            if (!n && !(KINDS[k].bothGeom || KINDS[k].geom === gt)) return;
            rows.push({ k, gt, n, on: n > 0 && (pre ? pre.includes(k + ':' + gt) : true) });
        }));
        const el = document.createElement('div');
        el.id = 'nmShpDlg';
        el.className = 'svm-backdrop';
        el.innerHTML = `<div class="svm-card nm-shp-dlg" role="dialog">
            <div class="svm-head"><b><i class="fa-solid fa-file-export"></i> 관리 레이어 SHP 내보내기</b><button type="button" class="svm-x" data-x>✕</button></div>
            <div class="svm-body">
                <div class="nm-shp-note">관리 레이어마다 SHP 파일 하나(점·선이 섞인 레이어는 점·선 두 파일)를 zip 하나로 받습니다. 입력창에 작성한 항목·상태·연결 시설·등록/수정 정보가 한글 필드 이름으로 모두 속성(DBF)에 들어갑니다. 좌표계 EPSG:5187, 글자 EUC-KR(원본 김해 GIS 와 같음 → 엑셀·QGIS·ArcGIS 에서 그대로 보임).<br>QGIS 에서 고친 뒤 [가져오기]로 다시 넣으면 REC_ID 가 같은 기록을 고칩니다.</div>
                <table class="nm-shp-tbl"><thead><tr><th><input type="checkbox" id="nmShpAll"></th><th>레이어</th><th>모양</th><th>건수</th></tr></thead><tbody>
                ${rows.map((r, i) => `<tr class="${r.n ? '' : 'dim'}"><td><input type="checkbox" data-i="${i}" ${r.on ? 'checked' : ''} ${r.n ? '' : 'disabled'}></td>
                    <td><span class="nm-dot" style="background:${KINDS[r.k].color}"></span> ${esc(KINDS[r.k].name)}</td><td><span class="nm-geo-ic ${r.gt}"></span> ${r.gt === 'ln' ? '선' : '점'}</td><td>${r.n}</td></tr>`).join('')}
                </tbody></table>
                <label class="nm-shp-opt"><input type="checkbox" id="nmShpVis"> 지도에 보이는 것만 (상태·점선 끄기·검색 반영)</label>
                ${(() => { const n = Object.keys(KINDS).filter(k => KINDS[k].photos).reduce((a, k) => a + records(k).filter(r => r.ph && (r.ph.b || r.ph.a || r.ph.s)).length, 0);
                    return `<label class="nm-shp-opt"><input type="checkbox" id="nmShpPh" ${n ? 'checked' : 'disabled'}> 사진도 함께 (zip 안 '사진' 폴더, DBF 사진 칸에 파일 이름 · 사진 있는 기록 ${n}건)</label>`; })()}
            </div>
            <div class="svm-foot"><button type="button" class="svm-btn" data-x>취소</button><button type="button" class="svm-btn primary" id="nmShpGo"><i class="fa-solid fa-download"></i> 내보내기</button></div>
        </div>`;
        document.body.appendChild(el);
        const close = () => el.remove();
        el.querySelectorAll('[data-x]').forEach(b => b.onclick = close);
        el.addEventListener('click', (e) => { if (e.target === el) close(); });
        const boxes = [...el.querySelectorAll('input[data-i]')];
        const all = el.querySelector('#nmShpAll');
        const syncAll = () => { const en = boxes.filter(b => !b.disabled); all.checked = en.length && en.every(b => b.checked); };
        syncAll();
        all.onchange = () => { boxes.forEach(b => { if (!b.disabled) b.checked = all.checked; }); };
        boxes.forEach(b => b.onchange = syncAll);
        el.querySelector('#nmShpGo').onclick = async () => {
            const sel = boxes.filter(b => b.checked).map(b => rows[+b.dataset.i]);
            if (!sel.length) { alert('내보낼 레이어를 고르세요.'); return; }
            const ks = [...new Set(sel.map(r => r.k))];
            const name = ks.length === 1 ? `${KINDS[ks[0]].name}_SHP_${today()}` : `관망관리_SHP_${today()}`;
            const go = el.querySelector('#nmShpGo'), ph = el.querySelector('#nmShpPh');
            go.disabled = true;
            const ok = await exportShp(sel, name, el.querySelector('#nmShpVis').checked, { photos: !!(ph && ph.checked), onStep: (d, n) => { go.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> 사진 받는 중 ${d}/${n}`; } });
            go.disabled = false;
            if (ok) close(); else go.innerHTML = '<i class="fa-solid fa-download"></i> 내보내기';
        };
    }
    function exportAgingShp() {
        if (!window.ShpExport || !aging.results.length) return;
        window.ShpExport.download(`노후관선정_${today()}`, [{
            name: '노후관선정', type: 'line',
            fields: [
                { name: 'RANK', label: '순위', type: 'N' }, { name: 'PIPE_ID', label: '관로 ID', type: 'C' }, { name: 'LABEL', label: '관로 라벨', type: 'C' },
                { name: 'BLOCK', label: '블록', type: 'C' }, { name: 'AGE', label: '경과연수', type: 'N' }, { name: 'MAT', label: '관종', type: 'C' },
                { name: 'DIA', label: '관경', type: 'N' }, { name: 'LEN', label: '연장(m)', type: 'N', dec: 1 }, { name: 'LEAKS', label: '10m 안 누수 건수', type: 'N' },
                { name: 'SCORE', label: '점수', type: 'N' }
            ],
            features: aging.results.map((a, i) => ({ g: a.item.coordinates || a.item.c, b: a.item.brk, p: { RANK: i + 1, PIPE_ID: a.id, LABEL: a.lbl, BLOCK: a.blk, AGE: a.age, MAT: a.mat, DIA: a.dia, LEN: a.len, LEAKS: a.leaks, SCORE: a.score } }))
        }]);
    }

    // ───────────────────────── 위치 찍기·선 그리기·기존 시설 선택 ─────────────────────────
    function setBar(on, title, hint) {
        const bar = $('nmBar');
        if (!bar) return;
        bar.style.display = on ? 'flex' : 'none';
        if (!on) return;
        $('nmBarTitle').textContent = title;
        $('nmBarHint').textContent = hint;
        const done = $('nmBarDone');
        if (done) {
            done.style.display = placing && placing.mode === 'ln' ? '' : 'none';
            done.disabled = !(placing && placing.pts.length >= 2);
        }
        const undo = $('nmBarUndo');
        if (undo) undo.style.display = placing && placing.mode === 'ln' ? '' : 'none';
    }
    function placingHint() {
        if (!placing) return '';
        if (placing.mode === 'pt') return '지도에서 위치를 누르세요 (밸브 등 시설을 누르면 그 시설과 연결, 아니면 관로에 붙음)';
        const n = placing.pts.length;
        return n < 2 ? (n ? '다음 꼭지점을 누르세요' : '시작점을 누르세요') : `꼭지점 ${n}개 · ${lengthM(placing.pts).toFixed(1)}m · [완료] 또는 오른쪽 클릭`;
    }
    const tellQg = () => { if (window.QgEdit) window.QgEdit.sync(); };
    // 관망도 [+] 편집 막대(점·선 객체 추가)에서 부름. k = 넣을 관리 레이어 (지금 화면과 다르면 그 화면으로 바꿈)
    function startPlacing(mode, k) {
        const mp = map();
        if (k && KINDS[k] && k !== kind && typeof window.switchMainView === 'function') window.switchMainView(KINDS[k].view);
        if (!mp || !kind) return;
        if (placing) stopPlacing();
        if (window.LayerEdit && window.LayerEdit.isBusy()) window.LayerEdit.stop();
        if (window.FieldAdd && window.FieldAdd.isDrawing()) window.FieldAdd.stop();
        if (vis[kind] && !vis[kind].on) { vis[kind].on = true; saveVis(); drawMap(); renderPanel(); }
        placing = { mode, pts: [], group: L.layerGroup().addTo(mp), line: null, rubber: null };
        mp.on('click', onPlaceClick);
        mp.on('contextmenu', onPlaceContext);
        mp.on('mousemove', onPlaceMove);
        if (mp.doubleClickZoom) mp.doubleClickZoom.disable();
        mp.getContainer().classList.add('field-add-drawing');
        if (mp.getZoom() < 16) mp.setZoom(17);
        setBar(true, `${KINDS[kind].name} · ${mode === 'pt' ? '점 추가' : '선 추가'}`, placingHint());
        tellQg();
    }
    function stopPlacing() {
        const mp = map();
        if (mp) {
            mp.off('click', onPlaceClick);
            mp.off('contextmenu', onPlaceContext);
            mp.off('mousemove', onPlaceMove);
            if (mp.doubleClickZoom) mp.doubleClickZoom.enable();
            mp.getContainer().classList.remove('field-add-drawing');
            if (placing && placing.group) mp.removeLayer(placing.group);
        }
        placing = null;
        setBar(false);
        tellQg();
    }
    // 스냅은 편집 막대의 자석(FieldAdd 스냅)을 따름
    function snap(ll) {
        const F = window.FieldAdd;
        if (!F || !F.snapLatLng) return { lat: ll.lat, lng: ll.lng, pipe: null };
        const s = F.snapLatLng(ll, { force: F.getSnap ? F.getSnap() : true });
        return { lat: s.lat, lng: s.lng, pipe: s.pipe };
    }
    function drawPlacing() {
        if (!placing || !placing.group) return;
        placing.group.clearLayers();
        placing.line = null; placing.rubber = null;
        if (placing.pts.length) {
            placing.line = L.polyline(placing.pts.map(p => [p.lat, p.lng]), { color: KINDS[kind].color, weight: 4, interactive: false }).addTo(placing.group);
            placing.pts.forEach((p, i) => L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'fa-vertex-wrap', html: `<span class="fa-vertex ${i === 0 ? 'first' : ''}"></span>`, iconSize: [22, 22], iconAnchor: [11, 11] }), interactive: false, keyboard: false }).addTo(placing.group));
        }
    }
    function onPlaceClick(e) {
        if (!placing) return;
        const m = mm();
        if (placing.mode === 'pt') {
            // 점 시설(밸브·수용가 등)을 누르면 그 자리에 놓고 그 시설과 연결 (예: 경계밸브현황 = 밸브)
            const hit = m && m.pickFacilityAt ? m.pickFacilityAt(e.latlng) : null;
            const it = hit && hit.item;
            if (it && !(it.coordinates || it.c) && isFinite(it.lat) && isFinite(it.lng)) {
                stopPlacing();
                newDraft({ t: 'pt', lat: r7(it.lat), lng: r7(it.lng) }, it);
                return;
            }
            const s = snap(e.latlng);
            stopPlacing();
            newDraft({ t: 'pt', lat: r7(s.lat), lng: r7(s.lng) }, s.pipe);
            return;
        }
        const s = snap(e.latlng);
        placing.pts.push(s);
        drawPlacing();
        setBar(true, $('nmBarTitle').textContent, placingHint());
    }
    function onPlaceContext(e) {
        if (e && e.originalEvent) e.originalEvent.preventDefault();
        if (placing && placing.mode === 'ln' && placing.pts.length >= 2) finishLine();
    }
    function onPlaceMove(e) {
        if (!placing || placing.mode !== 'ln' || !placing.pts.length || isTouch()) return;
        const last = placing.pts[placing.pts.length - 1];
        const lls = [[last.lat, last.lng], [e.latlng.lat, e.latlng.lng]];
        if (!placing.rubber) placing.rubber = L.polyline(lls, { color: KINDS[kind].color, weight: 2, dashArray: '6 5', interactive: false }).addTo(placing.group);
        else placing.rubber.setLatLngs(lls);
    }
    function finishLine() {
        if (!placing || placing.pts.length < 2) return;
        const pts = placing.pts;
        // 꼭지점이 가장 많이 붙은 관로 (없으면 newDraft 가 선 가운데의 가까운 관로를 찾음)
        const cnt = new Map();
        pts.forEach(p => { if (p.pipe) cnt.set(p.pipe, (cnt.get(p.pipe) || 0) + 1); });
        let ref = null, best = 0;
        cnt.forEach((n, pp) => { if (n > best) { best = n; ref = pp; } });
        stopPlacing();
        newDraft({ t: 'ln', c: pts.map(p => [r7(p.lat), r7(p.lng)]) }, ref);
    }

    // GIS 관종 이름 → 선택 목록 이름
    function normMat(s) {
        const t = String(s || '').trim(), u = t.toUpperCase().replace(/\s+/g, '');
        if (!t || /^(미분류|선택|기타|-)$/.test(t)) return '';
        if (/HI-?3P/.test(u)) return 'HI-3P';
        if (/HI-?VP/.test(u)) return 'HI-VP';
        if (/DCIP|닥타일|덕타일|DUCTILE/.test(u)) return 'DCIP';
        if (/STS|스테인/.test(u)) return 'STS';
        if (/SOPL|SPOL/.test(u)) return 'SOPL';
        if (/GRP|유리섬유/.test(u)) return 'GRP';
        if (/폴리에틸렌|^PE|\(PE\)|PE관/.test(u)) return 'PE';
        if (/PVC|염화비닐/.test(u)) return 'PVC';
        if (/^CIP|주철/.test(u)) return 'CIP';
        if (/^SP|강관|\(SP\)/.test(u)) return 'SP';
        return t;
    }
    // ───────────────────────── 새 기록 (위치에서 자동 기입) ─────────────────────────
    let draft = null; // { id, kind, g, ref, f, st, isNew }
    function refInfo(it) {
        if (!it) return null;
        const FE = window.FacilityEditor;
        const id = String(it.id || '');
        const out = { id, layer: '', code: '', mat: '', dia: '', dep: '', year: '' };
        if (FE && FE.layerOf(it)) {
            const L0 = FE.layerOf(it);
            out.layer = L0.name;
            const at = FE.attrsOf(it) || {};
            out.code = at.ftr ? String(at.ftr) : id;
            if (L0.kind === 'pipe' && FE.pipeInfo) {
                const pi = FE.pipeInfo(it, 0) || {};
                out.mat = pi.mat || ''; out.dia = pi.dia || ''; out.dep = pi.dep || ''; out.year = pi.year || '';
            } else {
                out.dia = it.dia ? String(it.dia) : '';
            }
        } else {
            out.code = id;
        }
        return out;
    }
    async function newDraft(g, refItem) {
        if (!kind) return;
        const FE = window.FacilityEditor;
        if (FE && FE.loadAttrs) { try { await FE.loadAttrs(); } catch (e) {} }
        const m = mm();
        const c = centerOf(g);
        const f = { date: today() };
        const K = KINDS[kind];
        // 연결 시설이 없으면 그린 위치에서 가장 가까운 관로를 대상으로 (선은 몇 곳을 짚어 가장 많이 가까운 관로, 점은 30m 안)
        if (!refItem && m && m.findNearestGisPipe) {
            const samp = g.t === 'pt' ? [[g.lat, g.lng]] : [0, 0.25, 0.5, 0.75, 1].map(t => alongLine(g.c, t));
            const cnt = new Map();
            samp.forEach(q => { const p = q && m.findNearestGisPipe(q[0], q[1], g.t === 'pt' ? 30 : 15); if (p) cnt.set(p, (cnt.get(p) || 0) + 1); });
            let best = 0;
            cnt.forEach((n, p) => { if (n > best) { best = n; refItem = p; } });
            if (!refItem && g.t === 'ln' && c) refItem = m.findNearestGisPipe(c[0], c[1], 30) || null;
        }
        const ref = refInfo(refItem);
        // 자동으로 채울 값: 연결 시설(관로·밸브) → 없거나 빈 값은 30m 안의 가장 가까운 관로에서
        const av = { ref: '', mat: '', dia: '', dep: '', blk: '', len: '', year: '', vtype: '', state: '' };
        if (ref) { av.ref = ref.code; av.mat = ref.mat; av.dia = ref.dia; av.dep = ref.dep; av.year = ref.year; }
        // 밸브에 붙였으면 종류·개폐 (경계밸브현황)
        if (refItem && refItem.cde && /^VLV-|^ADD-/.test(String(refItem.id || ''))) {
            const cde = String(refItem.cde);
            av.vtype = ({ SA200: '제수밸브', SA910: '제수변(원형)', SA220: '제수변(원형)', SA204: '감압밸브', SA201: '역지밸브' })[cde] || '';
            av.state = refItem.off === 2 ? 'CLOSE' : refItem.off === 1 ? 'OPEN' : '';        }
        if ((!av.mat || !av.dep) && m && c) {
            const p = m.findNearestGisPipe(c[0], c[1], 30);
            const pi = p && FE && FE.pipeInfo ? FE.pipeInfo(p, null) : null;
            if (pi) { if (!av.mat) av.mat = pi.mat; if (!av.dia) av.dia = pi.dia; if (!av.dep) av.dep = pi.dep || ''; if (!av.year) av.year = pi.year || ''; }
        }
        if (av.dep !== '' && !(+av.dep > 0)) av.dep = '';   // 원본 심도 0 = 입력 안 됨
        if (c && m) av.blk = (m.findContainingBlock && m.findContainingBlock(c[0], c[1])) || '';
        // 양식처럼 '삼안2블록' → '삼안2', '불암동3블록' → '불암3'
        if (K.shortBlk) av.blk = normBlkName(av.blk);
        if (g.t === 'ln') av.len = (Math.round(lengthM(g.c) * 10) / 10).toString();
        fieldsFor(K, g.t === 'pt' ? 'pt' : 'ln').forEach(fd => {
            if (!fd.auto || fd.auto === 'addr' || !av[fd.auto]) return;
            let v = String(av[fd.auto]);
            if (fd.type === 'select' && fd.auto === 'mat') v = normMat(v);   // 선택 목록 이름으로 ('PE관'→PE, '닥타일주철관'→DCIP)
            else if (K.nf && fd.auto === 'mat') v = normMat(v) || v;   // 관망도보완 관망도현황도 양식처럼 짧게 (미분류는 그대로)
            if (v) f[fd.k] = v;
        });
        if (kind === 'unused' && !f.gubun) f.gubun = '불용관';   // 구분 기본값
        if (kind === 'netfix') {
            // 점: 밸브에 붙였으면 '관망도 상이' + 그 밸브 종류, 아니면 '신규밸브' / 선: '관망도 미상'
            const onValve = refItem && refItem.cde && /^VLV-|^ADD-/.test(String(refItem.id || ''));
            if (!f.gubun) f.gubun = g.t === 'pt' ? (onValve ? '관망도 상이' : '신규밸브') : '관망도 미상';
            if (g.t === 'pt' && !f.fac) f.fac = (onValve && Object.keys(FAC_CDE).find(n => FAC_CDE[n] === String(refItem.cde))) || '제수밸브';
        }
        if (kind === 'leak') {   // 날씨 맑음 · 탐사자 = 마지막 입력자 · 탐사장비 = 최근 기록의 장비
            if (!f.weather) f.weather = '맑음';
            try { if (!f.surveyor) f.surveyor = localStorage.getItem('last_surveyor_name') || ''; } catch (e) {}
            const last = records('leak').filter(r => (r.f || {}).equip).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0];
            if (last && !f.equip) f.equip = last.f.equip;
        }
        draft = { id: KINDS[kind].prefix + 'X' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase(), kind, g, ref: ref ? { id: ref.id, layer: ref.layer, code: ref.code } : null, f, st: 'todo', isNew: true, addrPending: true };
        selectedId = null;
        showDetail(draft);
        if (m && c) {
            m.map.panTo(c, { animate: true });
            try {
                const ad = await Promise.race([m.resolveAddressAt(c[0], c[1]), new Promise(r => setTimeout(() => r(null), 5000))]);
                if (draft && draft.isNew) {
                    draft.addrPending = false;
                    let addr = ad ? (K.addrPref === 'parcel' ? (ad.parcel || ad.road) : (ad.road || ad.parcel)) || (ad.nearRoad ? '인근 ' + ad.nearRoad : '') : '';
                    if (K.addrPref === 'parcel') addr = shortAddr(addr);
                    const afd = K.fields.find(x => x.auto === 'addr');
                    if (afd) {
                        const inp = document.querySelector(`#facilityDetailContent .nm-input[data-k="${afd.k}"]`);
                        if (inp && !inp.value) inp.value = addr;
                        draft.f[afd.k] = draft.f[afd.k] || addr;
                    }
                }
            } catch (e) {}
        }
    }

    // ───────────────────────── 상세창 (입력·수정) ─────────────────────────
    function fieldInput(fd, v) {
        const val = v === undefined || v === null ? '' : v;
        const base = `class="nm-input" data-k="${fd.k}"`;
        if (fd.type === 'select') {
            const opts = [...fd.opts];
            if (val && !opts.includes(val)) opts.push(val);
            return `<select ${base}${fd.custom ? ' data-custom="1"' : ''}><option value="">-</option>${opts.map(o => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}${fd.custom ? '<option value="__c">직접 입력…</option>' : ''}</select>`;
        }
        const ph = fd.ph ? ` placeholder="${esc(fd.ph)}"` : '';
        if (fd.type === 'area') return `<textarea ${base} rows="${fd.rows || 2}"${ph}>${esc(val)}</textarea>`;
        if (fd.type === 'combo') return `<input ${base} type="text" list="nmdl_${fd.k}" value="${esc(val)}"${ph}><datalist id="nmdl_${fd.k}">${fd.opts.map(o => `<option value="${esc(o)}">`).join('')}</datalist>`;
        const t = fd.type === 'date' ? 'date' : fd.type === 'num' ? 'number' : 'text';
        return `<input ${base} type="${t}" ${fd.type === 'num' ? 'step="any" inputmode="decimal"' : ''} value="${esc(val)}" ${fd.auto === 'addr' && draft && draft.addrPending && !val ? 'placeholder="주소 찾는 중…"' : ph}>`;
    }
    function fieldHtml(fd, f) {
        return `<label class="nm-field ${fd.wide || fd.type === 'area' ? 'wide' : ''}"><span>${esc(fd.l)}${fd.req ? ' *' : ''}${fd.auto ? ' <i class="fa-solid fa-wand-magic-sparkles" title="위치에서 자동으로 채움"></i>' : ''}</span>${fieldInput(fd, f[fd.k])}</label>`;
    }
    // 양식 묶음(sections)이 있으면 묶음별로 (불용관: 기본 / 관망도현황 / 현장현황 / 내용)
    // dyn: 지금까지 입력한 값도 선택지에 (탐사자·탐사장비·수리내용·업체 등, 많이 쓴 순)
    function withDyn(K, fl) {
        const kk = Object.keys(KINDS).find(x => KINDS[x] === K);
        if (!kk || !fl.some(fd => fd.dyn)) return fl;
        const recs = records(kk);
        return fl.map(fd => {
            if (!fd.dyn) return fd;
            const c = new Map();
            recs.forEach(r => { const v = String((r.f || {})[fd.k] || '').trim(); if (v) c.set(v, (c.get(v) || 0) + 1); });
            const extra = [...c.keys()].filter(v => !fd.opts.includes(v)).sort((a, b) => c.get(b) - c.get(a)).slice(0, 40);
            return { ...fd, opts: [...fd.opts, ...extra] };
        });
    }
    function formHtml(K, f, gt) {
        const fl = withDyn(K, fieldsFor(K, gt));
        if (!K.sections) return `<div class="nm-form">${fl.map(fd => fieldHtml(fd, f)).join('')}</div>`;
        return K.sections.map(sc => { const l = fl.filter(fd => fd.sec === sc.k); return l.length ? `<div class="nm-sec"><div class="nm-sec-t">${esc(sc.t)}</div>
            <div class="nm-form ${sc.cols ? 'cols' + sc.cols : ''}">${l.map(fd => fieldHtml(fd, f)).join('')}</div></div>` : ''; }).join('');
    }

    // ───── 사진 (불용관 조서: 보완전 1 · 보완후 1 · 현장사진 6) ─────
    // 기록과 따로 {BASE}/manage_photos/{기록ID} = {b:[], a:[], s:[]} (사진은 필요할 때만 받음), 기록에는 장수만 ph:{b,a,s}
    const PHOTO_PATH = BASE + '/manage_photos';
    const PH_SLOTS = [{ k: 'b', t: '보완전', n: 1 }, { k: 'a', t: '보완후', n: 1 }, { k: 's', t: '현장사진', n: 6 }];
    const photoCache = new Map();
    let phEdit = null;
    function normPh(v) {
        v = v || {};
        const arr = (x) => (Array.isArray(x) ? x : (x && typeof x === 'object' ? Object.values(x) : [])).filter(u => typeof u === 'string' && u);
        return { b: arr(v.b).slice(0, 1), a: arr(v.a).slice(0, 4), s: arr(v.s).slice(0, 6) };
    }
    async function loadPhotos(id) {
        if (photoCache.has(id)) return photoCache.get(id);
        const db = getDb();
        if (!db) return normPh(null);
        try {
            const snap = await Promise.race([db.ref(PHOTO_PATH + '/' + id).once('value'), new Promise((_, rj) => setTimeout(() => rj(new Error('timeout')), 10000))]);
            const P = normPh(snap && snap.val ? snap.val() : null);
            photoCache.set(id, P);
            return P;
        } catch (e) { return normPh(null); }
    }
    // 회사 폴더(NAS) 사진 이름 (2026-12-28, js/nasPhotos.js): 기록의 pf = {b:[이름], a:[], s:[]}. 빈 글자 = 그 자리는 비움(원경 없이 근경만)
    const pfOf = (r, s) => { const v = r && r.pf && r.pf[s]; return v ? (Array.isArray(v) ? v : Object.values(v)).map(x => String(x || '')) : []; };
    const hasPf = (r) => ['b', 'a', 's'].some(s => pfOf(r, s).some(Boolean));
    const hasPh = (r) => !!(r && r.ph && (r.ph.b || r.ph.a || r.ph.s));
    // 뒤쪽 빈 자리는 떼고, 아무것도 없으면 null
    const pfPack = (P) => { const o = {}; ['b', 'a', 's'].forEach(s => { const v = [...(P[s] || [])]; while (v.length && !v[v.length - 1]) v.pop(); if (v.length) o[s] = v; }); return Object.keys(o).length ? o : null; };
    const pfN = (r) => ['b', 'a', 's'].reduce((n, s) => n + pfOf(r, s).filter(Boolean).length, 0);
    // 대장·인쇄에 쓸 사진: 회사 폴더 것 먼저, 그 뒤 클라우드 것. 못 읽은 자리는 '' (nas = 이름)
    async function photosOf(r, px) {
        const P = hasPh(r) ? await loadPhotos(r.id) : { b: [], a: [], s: [] };
        if (!hasPf(r) || !NP()) return P;
        const k = r.kind || Object.keys(data).find(x => data[x][r.id]);      // 목록(records)으로 받은 기록에는 kind 가 없음
        const out = { b: P.b, a: P.a, s: P.s, nas: {}, k };
        for (const s of ['b', 'a', 's']) {
            const nm = pfOf(r, s);
            if (!nm.some(Boolean)) continue;
            const U = await Promise.all(nm.map(x => (x ? NP().url(k, x, px) : null)));
            const cloud = [...P[s]];
            out[s] = U.map((u, i) => u || (nm[i] ? '' : cloud.shift() || '')).concat(cloud);
            out.nas[s] = nm;
        }
        return out;
    }
    const cachedP = (r) => (hasPf(r) ? null : photoCache.get(r.id));
    // 대장 사진 칸 하나 채우기
    function fillPh(d, P) {
        const s = d.dataset.ph[0], i = +d.dataset.ph.slice(1), u = P[s] && P[s][i], nm = P.nas && P.nas[s] && P.nas[s][i];
        if (d.querySelector('img')) return;
        if (u) d.innerHTML = `<img src="${u}" alt="">`;
        else if (nm) d.innerHTML = `<span class="nm-nas-wait np"><i class="fa-solid fa-folder-open"></i> ${esc(baseName(nm))}<small>${esc(NP().why(P.k))}</small></span>`;
    }
    // 여러 건을 인쇄할 때는 조금 작게(메모리)
    const printPx = (n) => (n > 60 ? 900 : 1400);
    // 인쇄 전: 회사 폴더 사진이 있는데 못 읽는 상태면 먼저 열어 봄 → 계속할지
    async function nasGate(k, list) {
        const n = list.filter(hasPf).length;
        if (!n || !NP()) return true;
        if (NP().status(k) === 'prompt') await NP().open(k);
        if (NP().status(k) === 'ready' && await NP().index(k)) return true;
        return confirm(`회사 폴더(NAS)에 있는 사진을 읽을 수 없습니다 (${n}건).\n${NP().why(k)}.\n\n그 사진 없이 출력할까요?`);
    }
    // 대장 위 안내 줄
    function nasBar(k) {
        if (!KINDS[k] || !KINDS[k].photos || !NP()) return '';
        const n = records(k).filter(hasPf).length, st = n ? NP().status(k) : '';
        if (!n || st === 'ready') return '';
        return `<div class="nm-nas-bar np"><i class="fa-solid fa-folder-open"></i> 회사 폴더(NAS)에 사진이 있는 기록 <b>${n}건</b> · ${esc(NP().why(k))} ${st === 'off' ? '' : `<button type="button" class="svm-btn primary" data-nas-open>${st === 'none' ? '사진 폴더 연결' : st === 'prompt' ? '사진 폴더 열기' : '다시 연결'}</button>`}</div>`;
    }
    // 긴 변 1024px, JPEG 0.6 (한 장 약 50~120KB) - 2026-12-13 사용자 요청: 무료 저장 용량(1GB) 안에서 오래 쓰게 줄임 (예전 1280px·0.72)
    function compressImg(file, max) {
        return new Promise((res, rej) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                const M = max || 1024, sc = Math.min(1, M / Math.max(img.naturalWidth, img.naturalHeight));
                const w = Math.max(1, Math.round(img.naturalWidth * sc)), h = Math.max(1, Math.round(img.naturalHeight * sc));
                const cv = document.createElement('canvas');
                cv.width = w; cv.height = h;
                const cx = cv.getContext('2d');
                cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
                cx.drawImage(img, 0, 0, w, h);
                URL.revokeObjectURL(url);
                res(cv.toDataURL('image/jpeg', M < 1024 ? 0.55 : 0.6));
            };
            img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('image')); };
            img.src = url;
        });
    }
    // ───── 보완전 '관망도 현황' 그림 (2026-12-07): 그린 관로·밸브를 가운데 두고 항공사진 + 관로·밸브 + 대상(빨강)을 조서 칸 비율로 ─────
    const SNAP_W = 960, SNAP_H = 700;   // 대장 보완전 칸(가로 5/9 · 세로 68mm)과 같은 비율
    const snapCache = new Map();
    function loadTile(url) {
        return new Promise(res => {
            const im = new Image();
            im.crossOrigin = 'anonymous';
            const t = setTimeout(() => res(null), 7000);
            im.onload = () => { clearTimeout(t); res(im); };
            im.onerror = () => { clearTimeout(t); res(null); };
            im.src = url;
        });
    }
    async function gisSnapshot(g, opt) {
        const m = mm();
        if (!m || !g || !window.L) return null;
        opt = opt || {};
        const key = JSON.stringify(g) + JSON.stringify(opt);
        if (snapCache.has(key)) return snapCache.get(key);
        const W = opt.w || SNAP_W, H = opt.h || SNAP_H, crs = L.CRS.EPSG3857;
        const pts = g.t === 'pt' ? [[g.lat, g.lng]] : g.c;
        if (!pts || !pts.length) return null;
        const bb = L.latLngBounds(pts);
        // 대상이 그림의 약 45% 안에 들어오는 가장 큰 확대 (점은 18, 선은 18.5 까지)
        let z = opt.zmax || (g.t === 'pt' ? 18 : 18.5);
        for (; z > 12; z -= 0.25) {
            const a = crs.latLngToPoint(bb.getNorthWest(), z), b = crs.latLngToPoint(bb.getSouthEast(), z);
            if (b.x - a.x <= W * (opt.fit || 0.45) && b.y - a.y <= H * (opt.fit || 0.45)) break;
        }
        const c0 = crs.latLngToPoint(bb.getCenter(), z);
        const ox = c0.x - W / 2, oy = c0.y - H / 2;
        const P = (lat, lng) => { const q = crs.latLngToPoint(L.latLng(lat, lng), z); return [q.x - ox, q.y - oy]; };
        const cv = document.createElement('canvas');
        cv.width = W; cv.height = H;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#E5E7EB';
        ctx.fillRect(0, 0, W, H);
        // 배경 항공사진 (VWorld, 19레벨까지)
        const zt = Math.min(19, Math.round(z)), k = Math.pow(2, z - zt), ts = 256 * k;
        const tx0 = Math.floor(ox / ts), ty0 = Math.floor(oy / ts), tx1 = Math.floor((ox + W) / ts), ty1 = Math.floor((oy + H) / ts);
        const base = (opt && opt.base) === 'base' ? 'Base/service/{z}/{x}/{y}.png' : 'Satellite/service/{z}/{x}/{y}.jpeg';
        const jobs = [];
        for (let tx = tx0; tx <= tx1; tx++) for (let ty = ty0; ty <= ty1; ty++) {
            const url = 'https://xdworld.vworld.kr/2d/' + base.replace('{z}', zt).replace('{x}', tx).replace('{y}', ty);
            jobs.push(loadTile(url).then(im => { if (im) ctx.drawImage(im, tx * ts - ox, ty * ts - oy, ts + 0.5, ts + 0.5); }));
        }
        await Promise.all(jobs);
        if (opt.fade) { ctx.fillStyle = `rgba(255,255,255,${opt.fade})`; ctx.fillRect(0, 0, W, H); }   // 배경을 옅게 (관로·밸브가 잘 보이게)
        // 화면 범위 (조금 넉넉히)
        const nw = crs.pointToLatLng(L.point(ox - 20, oy - 20), z), se = crs.pointToLatLng(L.point(ox + W + 20, oy + H + 20), z);
        const inView = (it) => !(it._maxLat < se.lat || it._minLat > nw.lat || it._maxLng < nw.lng || it._minLng > se.lng);
        const gd = m.gisData || {};
        const line = (cs, color, w, halo) => {
            if (!cs || cs.length < 2) return;
            ctx.beginPath();
            cs.forEach((p, i) => { const q = P(p[0], p[1]); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); });
            if (halo) { ctx.strokeStyle = halo; ctx.lineWidth = w + 3; ctx.stroke(); }
            ctx.strokeStyle = color; ctx.lineWidth = w; ctx.stroke();
        };
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        (gd.servicePipes || []).forEach(p => { if (!p._deleted && inView(p)) window.gisParts(p).forEach(c => line(c, '#38BDF8', 1.6, 'rgba(255,255,255,.55)')); });
        [...(gd.pipesLm2 || []), ...(gd.pipesLm || [])].forEach(p => { if (!p._deleted && inView(p)) window.gisParts(p).forEach(c => line(c, '#1D4ED8', 3, 'rgba(255,255,255,.75)')); });
        // 밸브: 관망도와 같은 심볼
        (gd.valves || []).forEach(v => {
            if (v._deleted || !inView(v)) return;
            const q = P(v.lat, v.lng);
            if (q[0] < -10 || q[1] < -10 || q[0] > W + 10 || q[1] > H + 10) return;
            if (typeof window.drawValveSymbol === 'function') {
                try { ctx.save(); window.drawValveSymbol(ctx, { cde: String(v.cde || 'SA200') + (v.off === 2 ? '#CL' : '') }, q[0], q[1], 6.5); ctx.restore(); return; } catch (e) { ctx.restore(); }
            }
            ctx.fillStyle = '#fff'; ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5;
            ctx.fillRect(q[0] - 5, q[1] - 5, 10, 10); ctx.strokeRect(q[0] - 5, q[1] - 5, 10, 10);
        });
        const sym = (cde, q, r) => {
            if (typeof window.drawValveSymbol === 'function') { try { ctx.save(); window.drawValveSymbol(ctx, { cde }, q[0], q[1], r); ctx.restore(); return; } catch (e) { ctx.restore(); } }
            ctx.fillStyle = '#fff'; ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5; ctx.fillRect(q[0] - 5, q[1] - 5, 10, 10); ctx.strokeRect(q[0] - 5, q[1] - 5, 10, 10);
        };
        // 앞서 보완한 기록(관망도보완): 지금 관망도의 일부로 보고 빨강 (두 그림 모두)
        (opt.extra || []).forEach(x => {
            if (!x || !x.g) return;
            if (x.g.t === 'pt') { const q = P(x.g.lat, x.g.lng); if (q[0] > -20 && q[1] > -20 && q[0] < W + 20 && q[1] < H + 20) sym(x.cde || 'SA200', q, 6.5); }
            else line(x.g.c, '#E11D48', 2.4, 'rgba(255,255,255,.8)');
        });
        // 대상: 빨강 (선은 굵은 선, 점·선 가운데에 별)
        const star = (x, y, r) => {
            ctx.beginPath();
            for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; ctx.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a)); }
            ctx.closePath(); ctx.fillStyle = '#EF4444'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.fill(); ctx.stroke();
        };
        if (opt.mark === 'none') {
            // 관망도보완 보완전: 지금 관망도 그대로 (대상 표시 없음)
        } else if (opt.mark === 'fix') {
            // 관망도보완 보완후: 그린 관로는 빨간 선, 점은 그 시설 심볼 + 빨간 점선 동그라미
            if (g.t === 'pt') {
                const q = P(g.lat, g.lng);
                sym(opt.cde || 'SA200', q, 8);
                ctx.beginPath(); ctx.arc(q[0], q[1], 17, 0, Math.PI * 2);
                ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 5; ctx.stroke();
                ctx.setLineDash([5, 4]); ctx.strokeStyle = '#E11D48'; ctx.lineWidth = 2.6; ctx.stroke(); ctx.setLineDash([]);
            } else line(g.c, '#E11D48', 3.6, 'rgba(255,255,255,.9)');
        } else if (g.t === 'pt' && opt.mark === 'ring') {
            // 누수위치도: 빨간 타원 (대장 양식처럼)
            const q = P(g.lat, g.lng);
            ctx.beginPath(); ctx.ellipse(q[0], q[1], 26, 17, 0, 0, Math.PI * 2);
            ctx.strokeStyle = '#fff'; ctx.lineWidth = 6; ctx.stroke();
            ctx.strokeStyle = '#E11D48'; ctx.lineWidth = 3.2; ctx.stroke();
        } else if (g.t === 'pt' && opt.mark === 'circle') {
            // 경계밸브 대장: 밸브 심볼은 그대로 두고 빨간 동그라미 (닫힌 제수밸브 심볼을 한 번 더 그려 강조)
            const q = P(g.lat, g.lng);
            if (typeof window.drawValveSymbol === 'function') { try { ctx.save(); window.drawValveSymbol(ctx, { cde: 'SA200#CL' }, q[0], q[1], 8); ctx.restore(); } catch (e) { ctx.restore(); } }
            ctx.beginPath(); ctx.arc(q[0], q[1], 22, 0, Math.PI * 2);
            ctx.strokeStyle = '#fff'; ctx.lineWidth = 6; ctx.stroke();
            ctx.strokeStyle = '#E11D48'; ctx.lineWidth = 3.2; ctx.stroke();
        } else if (g.t === 'pt') { const q = P(g.lat, g.lng); star(q[0], q[1], 15); }
        else {
            ctx.setLineDash([]);
            line(g.c, '#EF4444', 6, '#FFFFFF');
            const mid = midPoint(g.c);
            if (mid) { const q = P(mid[0], mid[1]); star(q[0], q[1], 13); }
        }
        // 축척 막대 + 북쪽
        const mpp = 40075016.686 * Math.cos(bb.getCenter().lat * Math.PI / 180) / (256 * Math.pow(2, z));
        const nice = [10, 20, 25, 50, 100, 200, 250, 500].find(v => v / mpp >= 80) || 500;
        const bl = nice / mpp;
        ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(14, H - 40, bl + 54, 28);
        ctx.fillStyle = '#111'; ctx.fillRect(22, H - 22, bl, 4);
        ctx.font = 'bold 15px "Malgun Gothic", sans-serif'; ctx.textBaseline = 'middle';
        ctx.fillText(nice + 'm', 28 + bl, H - 22);
        ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath(); ctx.arc(W - 34, 36, 22, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#111'; ctx.beginPath(); ctx.moveTo(W - 34, 18); ctx.lineTo(W - 42, 40); ctx.lineTo(W - 34, 35); ctx.lineTo(W - 26, 40); ctx.closePath(); ctx.fill();
        ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('N', W - 34, 49); ctx.textAlign = 'left';
        let url = null;
        try { url = cv.toDataURL('image/jpeg', 0.82); } catch (e) { url = null; }
        if (url) { snapCache.set(key, url); if (snapCache.size > 40) snapCache.delete(snapCache.keys().next().value); }
        return url;
    }
    // 선 위 t(0~1) 지점
    function alongLine(c, t) {
        if (!c || !c.length) return null;
        if (c.length < 2 || t <= 0) return c[0];
        const L0 = lengthM(c) * Math.min(1, t);
        let acc = 0;
        for (let i = 1; i < c.length; i++) {
            const d = lengthM([c[i - 1], c[i]]);
            if (acc + d >= L0) { const u = d ? (L0 - acc) / d : 0; return [c[i - 1][0] + (c[i][0] - c[i - 1][0]) * u, c[i - 1][1] + (c[i][1] - c[i - 1][1]) * u]; }
            acc += d;
        }
        return c[c.length - 1];
    }
    // 선 길이의 가운데 점
    function midPoint(c) {
        if (!c || c.length < 2) return c && c[0];
        const L0 = lengthM(c) / 2;
        let acc = 0;
        for (let i = 1; i < c.length; i++) {
            const d = lengthM([c[i - 1], c[i]]);
            if (acc + d >= L0) { const t = d ? (L0 - acc) / d : 0; return [c[i - 1][0] + (c[i][0] - c[i - 1][0]) * t, c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t]; }
            acc += d;
        }
        return c[c.length - 1];
    }
    const phSlotsOf = (K) => (K && K.phSlots) || PH_SLOTS;
    function photoHtml(K) {
        return `<div class="nm-sec"><div class="nm-sec-t">사진 <small>(대장에 들어감)</small></div>
            <div class="nm-ph-grid ${K && K.phSlots ? 'n' + phSlotsOf(K).length : ''}">${phSlotsOf(K).map(sl => `<div class="nm-ph-slot ${sl.n > 2 ? 'site' : ''}"><span>${sl.t}${sl.n > 1 ? ` <small>(최대 ${sl.n}장)</small>` : ''}${sl.k === 'b' && !(K && K.nf) ? ' <button type="button" class="nm-ph-gis" id="nmPhGis" title="그린 관로·밸브를 가운데 둔 관망도 현황(배경지도 + 관로·밸브) 그림을 넣기"><i class="fa-solid fa-map-location-dot"></i> 관망도 현황</button>' : ''}</span><div class="nm-ph-list" data-slot="${sl.k}"></div></div>`).join('')}</div></div>`;
    }
    function renderPhEdit() {
        if (!phEdit) return;
        document.querySelectorAll('#facilityDetailContent .nm-ph-list').forEach(el => {
            const sl = phSlotsOf(phEdit.K).find(x => x.k === el.dataset.slot);
            if (!sl) return;
            const arr = phEdit[sl.k], my = phEdit, pf = my.pf[sl.k], pn = pf.filter(Boolean).length;
            const nas = NP() && NP().status(my.kind) === 'ready';
            el.innerHTML = pf.map((x, i) => (x ? `<div class="nm-ph-it nas" title="회사 폴더: ${esc(x)}"><span class="nm-ph-nm" data-nas="${i}"><i class="fa-solid fa-image"></i>${esc(baseName(x))}</span><b>NAS</b><button type="button" class="nm-ph-x" data-ni="${i}" title="이 기록에서만 뺌 (폴더의 파일은 그대로)">✕</button></div>` : '')).join('') + arr.map((u, i) => `<div class="nm-ph-it"><img src="${u}" alt=""><button type="button" class="nm-ph-x" data-i="${i}" title="이 사진 빼기">✕</button></div>`).join('')
                + (phEdit.loading ? '<span class="nm-ph-wait"><i class="fa-solid fa-spinner fa-spin"></i> 불러오는 중</span>'
                    : arr.length + pn < sl.n ? `${nas ? '<button type="button" class="nm-ph-add nas" title="회사 폴더(NAS)에서 고르기"><i class="fa-solid fa-folder-open"></i></button>' : ''}<label class="nm-ph-add" title="사진 넣기 (촬영 또는 파일)"><i class="fa-solid fa-camera"></i><input type="file" accept="image/*" ${sl.n > 1 ? 'multiple' : ''} hidden></label>` : '');
            el.querySelectorAll('[data-ni]').forEach(b => b.onclick = (e) => { e.preventDefault(); pf.splice(+b.dataset.ni, 1); my.pfDirty = true; renderPhEdit(); });
            if (nas) el.querySelectorAll('[data-nas]').forEach(d => NP().url(my.kind, pf[+d.dataset.nas], 360).then(u => { if (u && d.isConnected) d.innerHTML = `<img src="${u}" alt="">`; }));
            const nb = el.querySelector('.nm-ph-add.nas');
            if (nb) nb.onclick = async (e) => {
                e.preventDefault();
                const got = await NP().pick(my.kind, sl.n > 1);
                if (phEdit !== my || !got.length) return;
                got.filter(x => !pf.includes(x)).forEach(x => { const h = pf.indexOf(''); if (h >= 0) pf[h] = x; else if (arr.length + pf.filter(Boolean).length < sl.n) pf.push(x); });
                my.pfDirty = true; renderPhEdit();
            };
            el.querySelectorAll('.nm-ph-x[data-i]').forEach(b => b.onclick = (e) => { e.preventDefault(); arr.splice(+b.dataset.i, 1); phEdit.dirty = true; renderPhEdit(); });
            const inp = el.querySelector('input[type=file]');
            if (inp) inp.onchange = async () => {
                const files = [...inp.files].slice(0, sl.n - arr.length - pn);
                for (const fl of files) { try { arr.push(await compressImg(fl)); } catch (e) { alert('사진을 읽지 못했습니다: ' + fl.name); } }
                phEdit.dirty = true;
                renderPhEdit();
            };
        });
    }
    function showDetail(rec) {
        const container = $('facilityDetailContent');
        if (!container) return;
        container.dataset.owner = 'nm:' + rec.id;
        const K = KINDS[rec.kind];
        if (typeof window.openSidePanel === 'function') window.openSidePanel();
        if (typeof window.switchTab === 'function') window.switchTab('surveyTab');
        const ss = $('surveySectionForm');
        if (ss) ss.style.display = 'none';
        const ttl = $('sidePanelMainTitle');
        if (ttl) ttl.textContent = `${K.name}${rec.isNew ? ' · 신규 등록' : ''}`;
        const st = rec.st || 'todo';
        const f = rec.f || {};
        const loc = !rec.g ? '<span class="nm-warn-inline">위치 없음</span>' : rec.g.t === 'pt' ? '점' : `선 ${numFmt(lengthM(rec.g.c), 1)}m`;
        container.innerHTML = `
            <div class="fe-head">
                <div class="fe-head-row">
                    <span class="fe-layer-tag" style="background:${K.color}1A;color:${K.color}">${esc(K.name)}</span>
                    <span class="fe-code">${esc(rec.no || (rec.isNew ? '저장 시 번호 부여' : ''))}</span>
                </div>
                <div class="fe-actions">
                    ${rec.g ? '<button type="button" class="fe-btn" id="nmGo" title="지도에서 위치 보기"><i class="fa-solid fa-location-crosshairs"></i></button>' : ''}
                </div>
            </div>
            ${K.stLabel ? `<div class="nm-st-lbl">${esc(K.stLabel)}</div>` : ''}
            <div class="nm-status">${K.status.map(s => `<button type="button" class="nm-st-btn ${s.k === st ? 'on' : ''}" data-st="${s.k}" style="--c:${s.c}">${esc(s.n)}</button>`).join('')}</div>
            <div class="nm-meta">대상: ${rec.ref ? `<button type="button" class="nm-link" id="nmRefOpen" title="원본 시설물 정보 보기">${esc(rec.ref.layer || '')} ${esc(rec.ref.code || rec.ref.id)} <i class="fa-solid fa-arrow-up-right-from-square"></i></button>` : '새로 지정한 위치'} · ${loc}
                ${!rec.isNew ? `<br>등록 ${esc((rec.createdAt || '').slice(0, 10))} ${esc(rec.createdBy || '')}${rec.at && rec.at !== rec.createdAt ? ` · 최근 수정 ${esc(String(rec.at).slice(0, 10))} ${esc(rec.by || '')}` : ''}${rec.imp ? ` · 가져옴(${esc(rec.imp.file || '')})` : ''}` : ''}</div>
            ${formHtml(K, f, geomOf(rec))}
            ${K.photos ? photoHtml(K) : ''}
            <div class="blk-actions">
                <button type="button" class="fe-btn-wide nm-save" id="nmSave"><i class="fa-solid fa-check"></i> ${rec.isNew ? '등록 저장' : '수정 저장'}</button>
                ${!rec.g ? '<button type="button" class="fe-btn-wide" id="nmSetLoc"><i class="fa-solid fa-location-dot"></i> 위치 지정</button>' : ''}
                ${rec.isNew ? '<button type="button" class="fe-btn-wide" id="nmCancel"><i class="fa-solid fa-xmark"></i> 취소</button>' : '<button type="button" class="fe-btn-wide danger" id="nmDelete"><i class="fa-solid fa-trash"></i> 삭제</button>'}
            </div>
            <div class="fe-hint"><i class="fa-solid fa-circle-info"></i> ${K.lk ? '항목은 실제 양식(누수탐사 수리 대장: LIST·누수대장)과 같습니다. 관로를 누르면 구역번호·누수위치(지번)·추정관종·추정관경이 자동으로 들어가고, 누수복구 내역은 수리 후 적습니다. 누수위치도는 비워 두면 대장에서 자동으로 그립니다.' : K.bv ? '항목은 실제 양식(24년 경계밸브 보고서)과 같습니다. 밸브를 눌러 등록하면 관리번호·종류·개폐·구경·주소·블록이 자동으로 들어가고, 위치도(관망도)는 비워 두면 대장에서 자동으로 그립니다. 사진대지에는 원경·근경 2장을 넣습니다.' : K.nf ? '항목은 실제 양식(김해시 관망도보완: 총괄조서 \'관망도 보완조서\', 대장 \'관망도 보완대장\')과 같습니다. 블록명·위치(지번)·관망도현황(관종·관경·심도)·관로연장은 그린 관로·밸브에서 자동으로 채우고, 현장현황과 보완내용을 적습니다. 보완전(지금 관망도)·보완후(그린 관로·밸브를 빨강으로)는 비워 두면 대장에서 같은 축척으로 자동으로 그립니다.' : K.sheet ? '항목은 실제 양식(총괄조서 \'불용관정비LIST\', 대장 \'불용관 정비대상 LIST\')과 같습니다. 관망도현황·주소·블록명은 그린 관로(또는 가까운 관로·밸브)에서 자동으로 채우고, 보완전에는 관망도 현황 그림이 들어갑니다.' : '지금 항목은 기본 틀입니다. 실제 조서·대장 양식에 맞춰 항목을 바꿀 예정입니다.'} <i class="fa-solid fa-wand-magic-sparkles"></i> 표시는 위치에서 자동으로 채운 값입니다.</div>`;
        if (K.photos) {
            const my = phEdit = { id: rec.id, kind: rec.kind, K, b: [], a: [], s: [], pf: { b: pfOf(rec, 'b'), a: pfOf(rec, 'a'), s: pfOf(rec, 's') }, pfDirty: false, dirty: false, loading: false };
            if (hasPf(rec) && NP()) NP().index(rec.kind).then(() => { if (phEdit === my) renderPhEdit(); });
            if (!rec.isNew && rec.ph && (rec.ph.b || rec.ph.a || rec.ph.s)) {
                my.loading = true;
                loadPhotos(rec.id).then(P => { if (phEdit !== my || my.dirty) return; my.b = [...P.b]; my.a = [...P.a]; my.s = [...P.s]; my.loading = false; renderPhEdit(); });
            }
            renderPhEdit();
            // 보완전 = 관망도 현황: 새로 그린 기록은 자동으로, [관망도 현황] 단추로 언제든 다시
            const putGis = async (force) => {
                const btn = $('nmPhGis');
                if (!rec.g) { if (force) alert('위치가 없는 기록입니다. 먼저 위치를 지정하세요.'); return; }
                if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 만드는 중'; }
                const url = await gisSnapshot(rec.g, K.gisOpt);
                if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-map-location-dot"></i> 관망도 현황'; }
                if (phEdit !== my || !url) return;
                if (!force && (my.b.length || my.loading)) return;
                my.b = [url];
                if (my.pf.b.length) { my.pf.b = []; my.pfDirty = true; }
                my.dirty = true;
                renderPhEdit();
            };
            const gb = $('nmPhGis');
            if (gb) gb.onclick = (e) => { e.preventDefault(); if ((my.b.length || my.pf.b.length) && !confirm(`${phSlotsOf(K)[0].t} 그림을 관망도 현황 그림으로 바꿀까요?`)) return; putGis(true); };
            if (rec.isNew && rec.g && !K.bv && !K.lk && !K.nf) putGis(false);   // 경계밸브·누수는 저장하지 않고 대장에서 그때그때 그림
        } else phEdit = null;
        let curSt = st;
        container.querySelectorAll('.nm-st-btn').forEach(b => b.onclick = () => {
            curSt = b.dataset.st;
            container.querySelectorAll('.nm-st-btn').forEach(x => x.classList.toggle('on', x === b));
        });
        const go = $('nmGo');
        if (go) go.onclick = () => focusRec(rec);
        const refBtn = $('nmRefOpen');
        if (refBtn) refBtn.onclick = () => openOriginal(rec.ref);
        $('nmSave').onclick = () => saveRecord(rec, curSt);
        // 선택 목록의 '직접 입력…' (관종·관경)
        document.querySelectorAll('#facilityDetailContent select.nm-input[data-custom]').forEach(sel => {
            sel.dataset.prev = sel.value;
            sel.onchange = () => {
                if (sel.value !== '__c') { sel.dataset.prev = sel.value; return; }
                const v = String(prompt('직접 입력', '') || '').trim();
                if (!v) { sel.value = sel.dataset.prev || ''; return; }
                let o = [...sel.options].find(x => x.value === v);
                if (!o) { o = document.createElement('option'); o.textContent = v; sel.insertBefore(o, sel.lastElementChild); }
                sel.value = v;
                sel.dataset.prev = v;
            };
        });
        const cancel = $('nmCancel');
        if (cancel) cancel.onclick = () => { draft = null; if (typeof window.closeSidePanel === 'function') window.closeSidePanel(); };
        const del = $('nmDelete');
        if (del) del.onclick = () => deleteRecord(rec);
        const setLoc = $('nmSetLoc');
        if (setLoc) setLoc.onclick = () => { relocating = rec.id; startPlacing(KINDS[rec.kind].geom === 'ln' ? 'ln' : 'pt'); };
    }
    let relocating = null; // 위치 없는 기록에 위치를 붙이는 중
    function readForm() {
        const f = {};
        document.querySelectorAll('#facilityDetailContent .nm-input').forEach(inp => { const v = String(inp.value || '').trim(); f[inp.dataset.k] = v === '__c' ? '' : v; });
        return f;
    }
    async function saveRecord(rec, st) {
        const K = KINDS[rec.kind];
        const f = readForm();
        const miss = K.fields.filter(fd => fd.req && !f[fd.k]);
        if (miss.length) { alert(`${miss.map(x => x.l).join(', ')} 을(를) 입력해 주세요.`); return; }
        const by = askName(rec.isNew ? '등록' : '수정');
        if (!by) return;
        if (rec.isNew && !ready) await need(5000);   // 관리번호가 겹치지 않게
        const now = new Date().toISOString();
        const id = rec.isNew ? rec.id.replace(/X/, '') : rec.id;
        const prev = rec.isNew ? null : (data[rec.kind][rec.id] || {});
        const out = rec.isNew
            ? { no: nextNo(rec.kind, f.date), st, g: rec.g || null, ref: rec.ref || null, f, createdAt: now, createdBy: by, at: now, by }
            : { ...prev, st, f, at: now, by };
        const changes = {};
        if (prev) {
            K.fields.forEach(fd => { const a = (prev.f || {})[fd.k] || '', b = f[fd.k] || ''; if (a !== b) changes[fd.k] = { from: a, to: b }; });
            if ((prev.st || 'todo') !== st) changes.st = { from: statusOf(rec.kind, prev.st).n, to: statusOf(rec.kind, st).n };
        }
        // 사진 (불용관 조서): 바뀐 경우에만 따로 저장
        let phData = null;
        if (K.photos && phEdit && phEdit.id === rec.id && phEdit.dirty) {
            const lim = (sk) => { const sl = phSlotsOf(K).find(x => x.k === sk); return sl ? Math.max(0, sl.n - phEdit.pf[sk].filter(Boolean).length) : 0; };
            phData = { b: phEdit.b.slice(0, lim('b')), a: phEdit.a.slice(0, lim('a')), s: phEdit.s.slice(0, lim('s')) };
            out.ph = { b: phData.b.length, a: phData.a.length, s: phData.s.length, t: now };
            if (prev) changes.ph = { from: '', to: `사진 ${phData.b.length + phData.a.length + phData.s.length}장` };
        }
        if (K.photos && phEdit && phEdit.id === rec.id && phEdit.pfDirty) {      // 회사 폴더 사진 이름
            const pf = pfPack(phEdit.pf);
            if (pf) out.pf = pf; else delete out.pf;
            if (prev) changes.pf = { from: `${pfN(prev)}장`, to: `${pfN({ pf })}장` };
        }
        if (!rec.isNew && !Object.keys(changes).length) { alert('바뀐 내용이 없습니다.'); return; }
        const key = newKey(id);
        const summary = rec.isNew ? `${K.name} 등록` : Object.keys(changes).map(k => `${k === 'st' ? '상태' : k === 'ph' ? '사진' : k === 'pf' ? '회사 폴더 사진' : (K.fields.find(x => x.k === k) || {}).l || k} ${changes[k].from || '-'}→${changes[k].to || '-'}`).join(', ');
        const updates = {};
        updates[`${PATH}/${rec.kind}/${id}`] = JSON.parse(JSON.stringify(out));
        if (phData) updates[`${PHOTO_PATH}/${id}`] = (phData.b.length || phData.a.length || phData.s.length) ? phData : null;
        updates[`${BASE}/history/${id}/${key}`] = { at: now, by, layer: K.name, code: out.no, manage: rec.kind, created: !!rec.isNew, changes: rec.isNew ? null : changes, memo: '', photos: phData ? out.ph.b + out.ph.a + out.ph.s : 0 };
        updates[`${BASE}/recent/${key}`] = { fid: id, at: now, by, layer: K.name, code: out.no, summary };
        const btn = $('nmSave');
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 저장 중…'; }
        const result = await writeUpdates(updates);
        if (btn) btn.disabled = false;
        if (result === 'error') { if (btn) btn.innerHTML = '<i class="fa-solid fa-check"></i> 다시 저장'; alert('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'); return; }
        data[rec.kind][id] = JSON.parse(JSON.stringify(out));
        if (phData) photoCache.set(id, phData);
        saveCache();
        draft = null;
        selectedId = id;
        refreshAll();
        openRecord(id);
        setTimeout(() => alert(`[${rec.isNew ? '등록' : '수정'} 완료] ${K.name} ${out.no}\n${resultMsg(result)}`), 30);
    }
    async function deleteRecord(rec) {
        const K = KINDS[rec.kind];
        if (!confirm(`${K.name} ${rec.no} 기록을 삭제할까요?\n삭제한 기록은 이력에 남고 되살릴 수 있습니다.`)) return;
        const by = askName('삭제');
        if (!by) return;
        const now = new Date().toISOString();
        const key = newKey(rec.id);
        const updates = {};
        updates[`${PATH}/${rec.kind}/${rec.id}/deleted`] = { at: now, by };
        updates[`${BASE}/history/${rec.id}/${key}`] = { at: now, by, layer: K.name, code: rec.no, manage: rec.kind, deleted: true, memo: '', photos: 0 };
        updates[`${BASE}/recent/${key}`] = { fid: rec.id, at: now, by, layer: K.name, code: rec.no, summary: '삭제' };
        const result = await writeUpdates(updates);
        if (result === 'error') { alert('삭제를 저장하지 못했습니다.'); return; }
        if (data[rec.kind][rec.id]) data[rec.kind][rec.id].deleted = { at: now, by };
        saveCache();
        selectedId = null;
        refreshAll();
        if (typeof window.closeSidePanel === 'function') window.closeSidePanel();
        setTimeout(() => alert(`[삭제 완료] ${K.name} ${rec.no}\n${resultMsg(result)}`), 30);
    }
    // 연결된 원본 시설물 상세 (원본 값·수정 이력 확인)
    function openOriginal(ref) {
        if (!ref) return;
        const FE = window.FacilityEditor, m = mm();
        const it = (String(ref.id).startsWith('ADD-') && FE && FE.getAdded(ref.id)) || (window.LayerEdit && window.LayerEdit.datasetItem(ref.id));
        if (!it) { alert('연결된 원본 시설물을 찾지 못했습니다 (삭제되었을 수 있음).'); return; }
        const cs = it.coordinates || it.c;
        if (m) {
            m.setGisSelection(cs ? { kind: 'line', item: it } : { kind: 'point', lat: it.lat, lng: it.lng, item: it });
            if (cs) m.map.fitBounds(L.latLngBounds(cs).pad(0.8), { maxZoom: 19, animate: true });
            else m.map.setView([it.lat, it.lng], Math.max(m.map.getZoom(), 18), { animate: true });
        }
        const ft = it._added && FE ? FE.facilityTypeOf(it) : /^BIL-/.test(it.id) ? 'CONSUMER' : /^VLV-/.test(it.id) ? 'VALVE' : 'PIPE';
        if (typeof window.onFacilitySelected === 'function') window.onFacilitySelected({ ...it, facilityType: ft });
    }
    function focusRec(rec) {
        const m = mm();
        const c = centerOf(rec.g);
        if (!m || !c) return;
        if (rec.g.t === 'ln' && rec.g.c.length >= 2) m.map.fitBounds(L.latLngBounds(rec.g.c).pad(0.6), { maxZoom: 19, animate: true });
        else m.map.setView(c, Math.max(m.map.getZoom(), 18), { animate: true });
    }
    function openRecord(id, pan) {
        const r = recById(id);
        if (!r) return;
        if (!kind && typeof window.switchMainView === 'function') window.switchMainView(KINDS[r.kind].view);
        selectedId = id;
        drawMap();
        renderPanel();
        showDetail({ ...r, isNew: false });
        if (pan && r.g) focusRec(r);
    }

    // 위치 없는 기록에 위치 붙이기 (가져온 기록 등)
    const _newDraft = newDraft;
    newDraft = async function (g, refItem) {
        if (relocating) {
            const id = relocating;
            relocating = null;
            const r = recById(id);
            if (!r) return;
            const by = askName('위치 지정');
            if (!by) return;
            const now = new Date().toISOString();
            const updates = {};
            updates[`${PATH}/${r.kind}/${id}/g`] = g;
            updates[`${PATH}/${r.kind}/${id}/at`] = now;
            updates[`${PATH}/${r.kind}/${id}/by`] = by;
            const ref = refInfo(refItem);
            if (ref) updates[`${PATH}/${r.kind}/${id}/ref`] = { id: ref.id, layer: ref.layer, code: ref.code };
            // 비어 있는 블록·연장은 새 위치에서 채움
            const c = centerOf(g), m = mm();
            const fNew = { ...(r.f || {}) };
            if (!fNew.blk && c && m && m.findContainingBlock) fNew.blk = m.findContainingBlock(c[0], c[1]) || '';
            if (g.t === 'ln' && !fNew.len && KINDS[r.kind].fields.some(x => x.k === 'len')) fNew.len = (Math.round(lengthM(g.c) * 10) / 10).toString();
            updates[`${PATH}/${r.kind}/${id}/f`] = fNew;
            data[r.kind][id].f = fNew;
            const result = await writeUpdates(updates);
            if (result === 'error') { alert('저장하지 못했습니다.'); return; }
            data[r.kind][id].g = g;
            if (ref) data[r.kind][id].ref = { id: ref.id, layer: ref.layer, code: ref.code };
            saveCache();
            refreshAll();
            openRecord(id);
            return;
        }
        return _newDraft(g, refItem);
    };

    // ───────────────────────── 3.관망도 상세창의 [관리 등록] ─────────────────────────
    function linkedRecords(facId) {
        const out = [];
        Object.keys(KINDS).forEach(k => records(k).forEach(r => { if (r.ref && r.ref.id === facId) out.push({ ...r, kind: k }); }));
        return out;
    }
    let panelF = null;
    // 시설물 상세를 연 뒤에 기록이 오면 '연결된 기록' 줄만 다시
    function relinkPanel() {
        const el = document.querySelector('#facilityDetailContent .nm-reg');
        if (!el || !panelF) return;
        el.outerHTML = panelHtml(panelF);
        bindPanel(panelF);
    }
    function panelHtml(f) {
        if (!f || f._draft || !f.id) return '';
        panelF = f;
        load();
        const linked = linkedRecords(String(f.id));
        return `<div class="nm-reg">
            <span class="nm-reg-lbl"><i class="fa-solid fa-toolbox"></i> 관리 등록</span>
            ${Object.keys(KINDS).map(k => `<button type="button" class="nm-reg-btn" data-k="${k}" style="--c:${KINDS[k].color}"><i class="fa-solid ${KINDS[k].icon}"></i> ${KINDS[k].short}</button>`).join('')}
            ${linked.length ? `<div class="nm-reg-linked">${linked.map(r => `<button type="button" class="nm-reg-rec" data-id="${esc(r.id)}" style="--c:${KINDS[r.kind].color}">${esc(KINDS[r.kind].short)} ${esc(r.no)} · ${esc(statusOf(r.kind, r.st).n)}</button>`).join('')}</div>` : ''}
        </div>`;
    }
    function bindPanel(f) {
        document.querySelectorAll('#facilityDetailContent .nm-reg-btn').forEach(b => b.onclick = () => createFromFacility(b.dataset.k, f));
        document.querySelectorAll('#facilityDetailContent .nm-reg-rec').forEach(b => b.onclick = () => openRecord(b.dataset.id, true));
    }
    function createFromFacility(k, f) {
        const K = KINDS[k];
        if (!K) return;
        const it = (window.FacilityEditor && window.FacilityEditor.getAdded && f._added && window.FacilityEditor.getAdded(f.id))
            || (window.LayerEdit && window.LayerEdit.datasetItem && window.LayerEdit.datasetItem(f.id)) || f;
        const cs = it.brk ? window.gisLongPart(it) : it.coordinates || it.c;      // 기록은 선 하나라 여러 토막이면 가장 긴 토막
        const g = cs && cs.length >= 2 ? { t: 'ln', c: cs.map(p => [r7(p[0]), r7(p[1])]) } : (it.lat ? { t: 'pt', lat: r7(it.lat), lng: r7(it.lng) } : null);
        if (!g) return;
        if (typeof window.switchMainView === 'function') window.switchMainView(K.view);
        // 누수는 '점' 기록: 관로에서 등록하면 그 관로 위의 누수 위치를 찍게 함 (찍은 점은 관로에 붙고 관로와 연결됨)
        if (K.geom === 'pt' && g.t === 'ln') {
            setTimeout(() => {
                startPlacing('pt');
                const h = $('nmBarHint');
                if (h) h.textContent = `관로 ${refInfo(it) ? refInfo(it).code : ''} 위의 누수 위치를 누르세요`;
            }, 250);
            return;
        }
        setTimeout(() => newDraft(g, it), 250);
    }

    // ───────────────────────── 총괄조서·대장 ─────────────────────────
    function yearsOf(k) {
        const ys = new Set();
        records(k).forEach(r => { const y = String((r.f || {}).date || r.createdAt || '').slice(0, 4); if (/^\d{4}$/.test(y)) ys.add(y); });
        return [...ys].sort().reverse();
    }
    function inYear(r, y) { return y === 'all' || String((r.f || {}).date || r.createdAt || '').slice(0, 4) === y; }
    function buildSummary(k, y) {
        const K = KINDS[k];
        const list = records(k).filter(r => inYear(r, y));
        const sums = K.fields.filter(fd => fd.sum);
        const sumOf = (arr, key) => arr.reduce((s, r) => s + (parseFloat(String((r.f || {})[key] || '').replace(/,/g, '')) || 0), 0);
        const tables = [];
        // 1. 총괄 (상태별)
        tables.push({
            title: '1. 총괄',
            head: ['구분', '건수', ...sums.map(s => s.l)],
            rows: [...K.status.map(s => { const a = list.filter(r => stKey(k, r) === s.k); return [s.n, a.length, ...sums.map(x => sumOf(a, x.k))]; }),
                ['합계', list.length, ...sums.map(x => sumOf(list, x.k))]],
            keys: [...K.status.map(s => 'st:' + s.k), null],
            totalRow: true
        });
        // 2. 블록별
        const byBlk = {};
        list.forEach(r => { const b = (r.f || {}).blk || '(블록 없음)'; (byBlk[b] = byBlk[b] || []).push(r); });
        const blks = Object.keys(byBlk).sort((a, b) => byBlk[b].length - byBlk[a].length || a.localeCompare(b));
        tables.push({
            title: '2. 블록별',
            head: ['블록', '건수', ...K.status.map(s => s.n), ...sums.map(s => s.l)],
            rows: [...blks.map(b => {
                const a = byBlk[b];
                return [b, a.length, ...K.status.map(s => a.filter(r => stKey(k, r) === s.k).length), ...sums.map(x => sumOf(a, x.k))];
            }), ['합계', list.length, ...K.status.map(s => list.filter(r => stKey(k, r) === s.k).length), ...sums.map(x => sumOf(list, x.k))]],
            keys: [...blks.map(b => 'blk:' + b), null],
            totalRow: true
        });
        // 3. 월별
        const months = Array.from({ length: 12 }, (_, i) => i + 1);
        const monthOf = (r) => parseInt(String((r.f || {}).date || r.createdAt || '').slice(5, 7), 10);
        tables.push({
            title: `3. 월별 (${K.dateLabel} 기준)`,
            head: ['구분', ...months.map(m => `${m}월`), '합계'],
            rows: [['건수', ...months.map(m => list.filter(r => monthOf(r) === m).length), list.length]]
        });
        // 4. 항목별 건수 (부위·원인 등)
        K.fields.filter(fd => fd.group).forEach((fd, i) => {
            const c = {};
            list.forEach(r => { const v = (r.f || {})[fd.k] || '(미입력)'; c[v] = (c[v] || 0) + 1; });
            // 기록이 없으면 선택지를 0건으로 보여 양식을 확인할 수 있게
            const keys = list.length ? [...fd.opts.filter(o => c[o]), ...Object.keys(c).filter(o => !fd.opts.includes(o))] : [...fd.opts];
            if (!keys.length) return;
            tables.push({ title: `${4 + i}. ${fd.l}별`, head: [fd.l, '건수', '비율'], rows: keys.map(v => [v, c[v] || 0, list.length ? `${((c[v] || 0) / list.length * 100).toFixed(1)}%` : '-']), keys: keys.map(v => 'f:' + fd.k + ':' + v), small: true });
        });
        return { list, tables };
    }
    function buildLedger(k, y) {
        const K = KINDS[k];
        const list = records(k).filter(r => inYear(r, y)).sort((a, b) => String(a.no || '').localeCompare(String(b.no || '')));
        const head = ['연번', '관리번호', '상태', ...K.fields.map(f => f.l), '위도', '경도', '등록자', '등록일'];
        const rows = list.map((r, i) => {
            const c = centerOf(r.g);
            return [i + 1, r.no || '', statusOf(k, r.st).n, ...K.fields.map(f => (r.f || {})[f.k] || ''), c ? c[0] : '', c ? c[1] : '', r.createdBy || '', String(r.createdAt || '').slice(0, 10)];
        });
        return { list, head, rows };
    }
    // 노후관선정 결과 조서·대장 (선정 결과는 화면에만 있음)
    function buildAgingSummary() {
        const list = aging.results;
        const lenSum = (a) => a.reduce((s, x) => s + (parseFloat(x.len) || 0), 0);
        const group = (keyFn, order) => {
            const g = {};
            list.forEach(a => { const k = keyFn(a); (g[k] = g[k] || []).push(a); });
            const keys = order ? order.filter(k => g[k]) : Object.keys(g).sort((x, y) => g[y].length - g[x].length);
            return keys.map(k => [k, g[k].length, lenSum(g[k]), Math.round(g[k].reduce((s, x) => s + x.score, 0) / g[k].length)]);
        };
        const ageBand = (a) => a.age >= 40 ? '40년 이상' : a.age >= 30 ? '30~39년' : a.age >= 20 ? '20~29년' : '20년 미만';
        const scoreBand = (a) => a.score >= 70 ? '70점 이상' : a.score >= 50 ? '50~69점' : '50점 미만';
        const head = (t) => [t, '관로 수', '연장(m)', '평균 점수'];
        return {
            list,
            tables: [
                { title: '1. 총괄', head: ['구분', '관로 수', '연장(m)', '평균 점수'], rows: [['선정 관로', list.length, lenSum(list), list.length ? Math.round(list.reduce((s, x) => s + x.score, 0) / list.length) : 0]], totalRow: true },
                { title: '2. 블록별', head: head('블록'), rows: group(a => a.blk || '(블록 없음)'), blockCol: 0 },
                { title: '3. 경과연수별', head: head('경과연수'), rows: group(ageBand, ['40년 이상', '30~39년', '20~29년', '20년 미만']), small: true },
                { title: '4. 관종별', head: head('관종'), rows: group(a => a.mat || '(미입력)'), small: true },
                { title: '5. 점수대별', head: head('점수'), rows: group(scoreBand, ['70점 이상', '50~69점', '50점 미만']), small: true }
            ]
        };
    }
    function buildAgingLedger() {
        const head = ['순위', '관로 ID', '관로 라벨', '블록', '경과연수', '관종', '관경', '연장(m)', '10m 안 누수', '점수'];
        const rows = aging.results.map((a, i) => [i + 1, a.id, a.lbl, a.blk || '', a.age, a.mat, a.dia || '', a.len || '', a.leaks, a.score]);
        return { list: aging.results, head, rows };
    }

    // ───────────────────────── 불용관 양식: 대장 '불용관정비LIST' · 조서 '불용관 정비대상 LIST' (2026-12-07) ─────────────────────────
    function shortAddr(a) { return String(a || '').replace(/^\s*(경상남도|경남)\s*/, '').replace(/^\s*김해시\s*/, '').trim(); }
    function yymmdd(d) { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[1].slice(2) + m[2] + m[3] : String(d || ''); }
    const dash = (v) => (v === undefined || v === null || String(v).trim() === '' ? '-' : String(v));
    function contentLines(s) { return String(s || '').split(/\r?\n/).map(x => x.replace(/^[\s·ㆍ•\-]+/, '').trim()).filter(Boolean); }
    // 불용관·관망도보완 양식(같은 틀): 총괄조서 = 목록 표 / 대장 = 건별 A4 세로 (보완전·보완후·현장사진)
    const US_FORM = {
        unused: { list: '불용관정비LIST', sheet: '불용관 정비대상 LIST', last: '정비유무', content: '내용' },
        netfix: { list: '관망도 보완조서', sheet: '관망도 보완대장', last: '관로연장', content: '보완내용' }
    };
    const usForm = (k) => US_FORM[k] || US_FORM.unused;
    function nfLen(f) { const v = parseFloat(String((f && f.len) || '').replace(/m$/i, '')); return isFinite(v) && v > 0 ? `${(Math.round(v * 10) / 10).toFixed(1)}m` : '-'; }
    function usState(r, k) {
        if (!r.id) return '';
        if (k === 'netfix') return nfLen(r.f);   // 관망도보완: 마지막 칸 = 관로연장
        const n = statusOf('unused', r.st).n, a = ((r.f || {}).action || '').trim(); return a ? `${n} (${a})` : n;
    }
    // 번호 = 등록 순서
    function unusedList(y, k) {
        return records(k || 'unused').filter(r => inYear(r, y)).sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || String(a.no || '').localeCompare(String(b.no || '')));
    }
    function usRow(r, i, k) {
        const f = r.f || {};
        return [i + 1, f.blk || '', shortAddr(f.addr), f.gubun || '', dash(f.gmat), dash(f.gdia), dash(f.gdep), dash(f.fmat), dash(f.fdia), dash(f.fdep), yymmdd(f.date), contentLines(f.content)[0] || '', usState(r, k)];
    }
    const US_COLW = [42, 57, 130, 130, 57, 57, 57, 57, 57, 57, 80, 245, 110];
    // pick = 화면에서만 줄 옆 체크 칸 (총괄조서에서 골라 대장으로) · 인쇄용은 pick 없이
    function usLedgerTable(rows, ids, fill, pick, k) {
        const tw = US_COLW.reduce((a, b) => a + b, 0), F = usForm(k);
        const picked = (reportState && reportState.picked) || new Set();
        const pc = (id) => (pick ? `<td class="np us-pick">${id ? `<input type="checkbox" data-pick="id:${esc(id)}" ${picked.has('id:' + id) ? 'checked' : ''} title="고르기"><button type="button" class="nm-loc" data-locid="${esc(id)}" title="지도에서 보기"><i class="fa-solid fa-location-crosshairs"></i></button>` : ''}</td>` : '');
        return `<table class="us-led"><colgroup>${pick ? '<col class="np" style="width:46px">' : ''}${US_COLW.map(w => `<col style="width:${(w / tw * 100).toFixed(2)}%">`).join('')}</colgroup>
            <thead><tr>${pick ? '<th rowspan="2" class="np us-pick">선택</th>' : ''}<th rowspan="2">번호</th><th rowspan="2">블록명</th><th rowspan="2">주소</th><th rowspan="2">구분</th><th colspan="3">관망도현황</th><th colspan="3">현장현황</th><th rowspan="2">날짜</th><th rowspan="2">${esc(F.content)}</th><th rowspan="2">${esc(F.last)}</th></tr>
            <tr><th>관종</th><th>관경</th><th>심도</th><th>관종</th><th>관경</th><th>심도</th></tr></thead>
            <tbody>${rows.map((r, i) => { const id = ids && ids[i]; return `<tr ${id ? (pick ? `data-key="id:${esc(id)}"` : `data-id="${esc(id)}"`) : ''} class="${id && id === reportSel ? 'on' : ''} ${pick && id ? 'nm-keyrow' : ''}">${pc(id)}${r.map(c => `<td title="${esc(c)}">${esc(c)}</td>`).join('')}</tr>`; }).join('')}${fill > 0 ? ('<tr class="blank">' + (pick ? '<td class="np"></td>' : '') + '<td>&nbsp;</td>'.repeat(13) + '</tr>').repeat(fill) : ''}</tbody></table>`;
    }
    function usLedgerPage(title, inner) {
        return `<div class="us-page us-led-page"><div class="us-title">${esc(title)}</div><div class="us-org">김해시 상수도관망 전문유지관리 용역</div>${inner}</div>`;
    }
    const US_ROWS_PER_PAGE = 30;
    function usLedgerPrintHtml(list, all, k) {
        const rows = list.map(r => usRow(r, all ? all.indexOf(r) : list.indexOf(r), k));
        const P = Math.max(1, Math.ceil(rows.length / US_ROWS_PER_PAGE));
        let html = '';
        for (let p = 0; p < P; p++) {
            const part = rows.slice(p * US_ROWS_PER_PAGE, (p + 1) * US_ROWS_PER_PAGE);
            html += usLedgerPage(`${usForm(k).list} (${p + 1}/${P})`, usLedgerTable(part, null, US_ROWS_PER_PAGE - part.length, false, k));
        }
        return html;
    }
    // 보완전 | 보완후 = 같은 폭(50:50) → 같은 비율 그림이 같은 축척으로 들어감
    function usSheet(r, no, P, k) {
        const f = r.f || {}, F = usForm(k);
        const lines = contentLines(f.content);
        while (lines.length < (k === 'netfix' ? 4 : 5)) lines.push('');
        const ph = (slot) => { const u = P && P[slot[0]] && P[slot[0]][+slot.slice(1)]; return `<div class="us-ph" data-ph="${slot}">${u ? `<img src="${u}" alt="">` : ''}</div>`; };
        return `<div class="us-page us-sheet ${k === 'netfix' ? 'nf-sheet' : ''}" data-id="${esc(r.id)}">
            <div class="us-stitle">${esc(F.sheet)}</div>
            <table class="us-st"><colgroup>${[11, 5, 11, 11, 12, 17, 11, 11, 11].map(w => `<col style="width:${w}%">`).join('')}</colgroup><tbody>
                <tr><th>번호</th><td>${no}</td><th>위치</th><td colspan="2">${esc(shortAddr(f.addr))}</td><th>블록명</th><td>${esc(f.blk || '')}</td><th>날짜</th><td>${esc(yymmdd(f.date))}</td></tr>
                <tr><th colspan="2">구분</th><td colspan="3">${esc(f.gubun || '')}</td><th>${esc(F.last)}</th><td colspan="3">${esc(usState(r, k))}</td></tr>
                <tr><th colspan="2" rowspan="2">관망도현황</th><th>관종</th><th>관경</th><th>심도</th><th rowspan="2">현장현황</th><th>관종</th><th>관경</th><th>심도</th></tr>
                <tr><td>${esc(dash(f.gmat))}</td><td>${esc(dash(f.gdia))}</td><td>${esc(dash(f.gdep))}</td><td>${esc(dash(f.fmat))}</td><td>${esc(dash(f.fdia))}</td><td>${esc(dash(f.fdep))}</td></tr>
                ${lines.map((l, i) => `<tr>${i === 0 ? `<th colspan="2" rowspan="${lines.length}">내용</th>` : ''}<td colspan="7" class="us-line">${l ? '· ' + esc(l) : '&nbsp;'}</td></tr>`).join('')}
                <tr><th colspan="5">보완전</th><th colspan="4">보완후</th></tr>
                <tr class="us-ph-big"><td colspan="5">${ph('b0')}</td><td colspan="4">${ph('a0')}</td></tr>
                <tr><th colspan="9">현장사진</th></tr>
                <tr class="us-ph-site"><td colspan="9"><div class="us-site">${[0, 1, 2, 3, 4, 5].map(i => ph('s' + i)).join('')}</div></td></tr>
            </tbody></table></div>`;
    }
    const US_CSS = `
        .us-page{background:#fff;color:#000;font-family:'Malgun Gothic','맑은 고딕',sans-serif}
        .us-led-page{padding:4px 2px 14px}
        .nm-ledger-wrap .us-led-page{min-width:1080px}
        .us-sheets{min-width:600px}
        .us-title{font-size:22px;font-weight:800;text-align:center;margin:4px 0 10px}
        .us-org{text-align:right;font-size:11.5px;font-weight:800;margin-bottom:3px}
        .us-led{border-collapse:collapse;width:100%;table-layout:fixed;font-size:11px}
        .us-led th,.us-led td{border:1px solid #000;padding:2px 3px;text-align:center;height:19px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
        .us-led th{background:#D9D9D9;font-weight:800;color:#000;position:static}
        .us-led td{color:#333}
        .us-led tr[data-id]{cursor:pointer}
        .us-led tr[data-id]:hover td{background:#EFF6FF}
        .us-led tr.on td{background:#FEF3C7}
        .us-sheet{width:100%;max-width:760px;margin:0 auto 26px;padding:14px 18px 18px;box-shadow:0 1px 8px rgba(0,0,0,.22);box-sizing:border-box;cursor:pointer}
        .us-sheet.on{outline:3px solid #F59E0B}
        .us-stitle{font-size:25px;font-weight:500;text-align:center;margin:4px 0 12px;letter-spacing:-.5px}
        .us-st{border-collapse:collapse;width:100%;table-layout:fixed;font-size:12.5px}
        .us-st th,.us-st td{border:1px solid #000;padding:3px 5px;text-align:center;height:24px;color:#000}
        .us-st th{background:#D9D9D9;font-weight:800}
        .us-st td.us-line{text-align:left}
        .us-ph{width:100%;height:100%;overflow:hidden;background:#fff}
        .us-ph img{width:100%;height:100%;object-fit:cover;display:block}
        .us-st .us-ph-big td{padding:0;height:270px}
        .us-st .us-ph-site td{padding:0}
        .us-site{display:grid;grid-template-columns:repeat(3,1fr);grid-auto-rows:200px}
        .us-site .us-ph{border-right:1px solid #000;border-bottom:1px solid #000;box-sizing:border-box}
        .us-site .us-ph:nth-child(3n){border-right:0}
        .us-site .us-ph:nth-child(n+4){border-bottom:0}`;
    function ensureUsCss() {
        if ($('usFormCss')) return;
        const st = document.createElement('style');
        st.id = 'usFormCss';
        st.textContent = US_CSS;
        document.head.appendChild(st);
    }
    // ── 관망도보완 보완전·보완후 그림: 같은 대상·같은 크기·같은 확대 → 같은 축척·같은 범위
    const FAC_CDE = { '제수밸브': 'SA200', '소화전': 'SA119', '공기밸브': 'SA203', '퇴수밸브': 'SA202', '감압밸브': 'SA204', '역지밸브': 'SA201', '안전밸브': 'SA205' };
    const nfCde = (r) => FAC_CDE[((r && r.f) || {}).fac] || 'SA200';
    // 이 기록보다 먼저(날짜 → 등록 순) 보완한 근처 기록 = 지금 관망도의 일부 (두 그림 모두 빨강)
    function nfEarlier(r) {
        const c = centerOf(r.g);
        if (!c) return [];
        const key = (x) => String((x.f || {}).date || '') + '|' + String(x.createdAt || '');
        const me = key(r);
        return records('netfix').filter(x => x.id !== r.id && x.g && key(x) < me).filter(x => { const q = centerOf(x.g); return q && Math.abs(q[0] - c[0]) < 0.004 && Math.abs(q[1] - c[1]) < 0.005; })
            .map(x => ({ g: x.g, cde: nfCde(x) }));
    }
    function nfSnap(r, after) {
        return gisSnapshot(r.g, { ...KINDS.netfix.gisOpt, mark: after ? 'fix' : 'none', cde: nfCde(r), extra: nfEarlier(r) });
    }
    // 넣은 사진이 없는 칸은 관망도 그림으로 (불용관 보완전 = 관망도 현황 / 관망도보완 보완전·보완후)
    async function usGisFill(r, P, k) {
        P = { ...(P || {}), b: (P && P.b) || [], a: (P && P.a) || [], s: (P && P.s) || [] };
        if (!r || !r.g) return P;
        if (k === 'netfix') {
            const [b, a] = await Promise.all([P.b[0] ? null : nfSnap(r, false), P.a[0] ? null : nfSnap(r, true)]);
            return { ...P, b: b ? [b] : P.b, a: a ? [a] : P.a };
        }
        if (P.b[0]) return P;
        const u = await gisSnapshot(r.g);
        return u ? { ...P, b: [u] } : P;
    }
    async function usPhotos(r, k, px) {
        return usGisFill(r, await photosOf(r, px), k);
    }
    // 화면의 대장에 사진 채우기 (보이는 곳만, 사진은 필요할 때만 받음)
    let usObs = null;
    function fillSheetPhotos(root, k) {
        if (usObs) { usObs.disconnect(); usObs = null; }
        const run = (sh) => {
            const r = recById(sh.dataset.id);
            if (!r) return;
            usPhotos(r, k).then(P => sh.querySelectorAll('.us-ph[data-ph]').forEach(d => fillPh(d, P)));
        };
        const els = [...root.querySelectorAll('.us-sheet[data-id]')].filter(x => x.dataset.id);
        if (!('IntersectionObserver' in window)) { els.forEach(run); return; }
        usObs = new IntersectionObserver(ents => ents.forEach(en => { if (en.isIntersecting) { usObs.unobserve(en.target); run(en.target); } }), { root: $('nmReportBody'), rootMargin: '700px 0px' });
        els.forEach(el => usObs.observe(el));
    }
    let printSink = null;   // 전체 인쇄: 각 양식의 인쇄물을 바로 인쇄하지 않고 모음
    function printDoc(title, html, css) {
        if (printSink) { printSink.push({ title, html, css }); return; }
        let fr = $('nmPrintFrame');
        if (fr) fr.remove();
        fr = document.createElement('iframe');
        fr.id = 'nmPrintFrame';
        fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
        document.body.appendChild(fr);
        const d = fr.contentDocument;
        d.open();
        d.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{margin:0}${css}</style></head><body>${html}</body></html>`);
        d.close();
        setTimeout(() => { if (!fr.isConnected) return; try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { alert('인쇄를 시작하지 못했습니다.'); } }, 600);   // 그새 다른 인쇄로 바뀌었으면 그냥 넘어감
    }
    // 불용관: 총괄조서 = '불용관정비LIST'(목록, A4 가로 30줄씩) / 대장 = 건별 '불용관 정비대상 LIST'(A4 세로 한 장씩)
    // onlyIds 가 있으면 그 기록의 대장만 (총괄조서에서 체크한 것 바로 출력)
    // ───── 전체 인쇄 (2026-12-08 사용자 요청): 블록별 누계·총괄조서·대장을 한 문서로 → 'PDF로 저장'하면 한 파일 ─────
    // 양식마다 용지 방향이 달라 이름 붙인 페이지(@page pN)로 나누고, 양식 CSS 는 .ppN 안으로 넣어(중첩) 서로 섞이지 않게 함
    function printTypesOf(k) { return k === 'leak' ? ['tally', 'summary', 'ledger'] : ['summary', 'ledger']; }
    const PRINT_TYPE_NAME = { tally: '블록별 누계', summary: '총괄조서', ledger: '대장' };
    function combinePrint(parts) {
        let css = '.np{display:none!important}.pp+.pp{break-before:page}', html = '';
        parts.forEach((p, i) => {
            const pg = ((p.css || '').match(/@page\s*\{([^}]*)\}/) || [])[1] || 'size:A4 portrait;margin:10mm';
            css += `@page p${i}{${pg}}.pp${i}{page:p${i};${(p.css || '').replace(/@page\s*\{[^}]*\}/g, '')}}`;
            html += `<div class="pp pp${i}">${p.html}</div>`;
        });
        return { html, css };
    }
    // 고른 기록들의 대장만 (자료 찾기 창, js/nasFiles.js). sel = {레이어:[기록 ID]}, 레이어가 여럿이면 한 문서로
    let printSay = null;
    async function printIds(sel, title, say) {
        const ks = Object.keys(KINDS).filter(k => (sel[k] || []).length), parts = [], keep = reportState, lc = { st: lkCond.st, team: lkCond.team };
        printSink = parts; printSay = say || null;
        lkCond.st = {}; lkCond.team = {};          // 누수 조건(상태·담당)과 상관없이 고른 것 모두
        try {
            for (const k of ks) {
                const t = `${layerName(k)} 대장`;
                reportState = { ...(keep || {}), k, y: 'all', one: null, filter: null, range: '', picked: new Set() };
                if (k === 'leak') await printLk('ledger', 'all', t, sel[k]);
                else if (k === 'bvalve') await printBv('ledger', 'all', t, sel[k]);
                else await printUnused('ledger', 'all', t, sel[k], k);
            }
        } finally { printSink = null; printSay = null; reportState = keep; lkCond.st = lc.st; lkCond.team = lc.team; }
        if (!parts.length) return false;
        const c = combinePrint(parts);
        printDoc(title, c.html, c.css);
        return true;
    }
    // NAS 에 넣는 사진 이름: 프로그램 저장/사진/2026/L-2026-001_누수위치도1.jpg
    function nasPhotoPath(k, r, s, i, mime) {
        const sl = phSlotsOf(KINDS[k]).find(x => x.k === s) || { t: s };
        const y = String((r.f || {}).date || r.createdAt || '').slice(0, 4) || '날짜 없음';
        return `프로그램 저장/사진/${y}/${String(r.no || r.id).replace(/[\\/:*?"<>|]/g, '_')}_${String(sl.t).replace(/\(.*?\)/g, '').trim().split(/\s+/)[0]}${i + 1}.${mime === 'png' ? 'png' : mime === 'webp' ? 'webp' : 'jpg'}`;
    }
    async function printAll(k, y) {
        const types = printTypesOf(k);
        const title = `${layerName(k)} ${types.map(t => PRINT_TYPE_NAME[t]).join('·')}${y !== 'all' ? ` (${y}년)` : ''}${k === 'leak' && lkCondLabel() ? ` [${lkCondLabel()}]` : ''}`;
        const parts = [], keep = reportState;
        // 대장 위에서 고른 블록·건, 조서에서 고른 항목, 출력 번호는 빼고 전부
        reportState = { ...(keep || {}), k, y, one: null, filter: null, range: '', picked: new Set() };
        printSink = parts;
        try {
            for (const t of types) {
                const tt = `${layerName(k)} ${PRINT_TYPE_NAME[t]}${k === 'leak' && lkCondLabel() ? ` [${lkCondLabel()}]` : ''}`;
                if (k === 'leak') await printLk(t, y, tt);
                else if (k === 'bvalve') await printBv(t, y, tt);
                else if (k === 'unused' || k === 'netfix') await printUnused(t, y, tt, null, k);
                else printReport(tt, t, k, y);
            }
        } finally { printSink = null; reportState = keep; }
        if (!parts.length) return;
        const c = combinePrint(parts);
        printDoc(title, c.html, c.css);
    }
    async function printUnused(type, y, title, onlyIds, k) {
        k = k || 'unused';
        if (type === 'summary') {
            const all = unusedList(y, k);
            printDoc(title, usLedgerPrintHtml(all, all, k), US_CSS + `
                @page{size:A4 landscape;margin:9mm}
                .us-led-page{min-width:0}
                .us-led-page{page-break-after:always;padding:0}
                .us-led-page:last-child{page-break-after:auto}
                .us-led td{height:5mm;padding:0 2px}
                .us-led tr.on td{background:none}`);
            return;
        }
        const v = ledgerView(k, y, true), all = v.all;
        const list = onlyIds ? all.filter(r => onlyIds.includes(r.id)) : reportState && reportState.k === k && reportState.one ? all.filter(r => r.id === reportState.one) : v.show;
        if (!list.length && all.length) { alert('출력할 항목이 없습니다. 출력 번호·고른 항목을 확인하세요.'); return; }
        const btn = $('nmRepPrint'), old = btn ? btn.innerHTML : '';
        const Ps = new Map();
        if (!await nasGate(k, list)) return;
        if (btn) btn.disabled = true;
        await runPool(list.map(r => async () => { Ps.set(r.id, await usPhotos(r, k, printPx(list.length))); }), 4, (d, n) => { if (printSay) printSay(d, n); if (btn && n > 3) btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span> 준비 ${d}/${n}</span>`; });
        if (btn) { btn.disabled = false; btn.innerHTML = old; }
        // 기록이 없으면 빈 양식 한 장
        const html = list.length ? list.map(r => usSheet(r, all.indexOf(r) + 1, Ps.get(r.id), k)).join('') : usSheet({ id: '', f: {} }, '', null, k);
        printDoc(title, html, US_CSS + `
            @page{size:A4 portrait;margin:10mm}
            .us-sheet{box-shadow:none;max-width:none;margin:0;padding:0;page-break-after:always;outline:none}
            .us-sheet:last-child{page-break-after:auto}
            .us-stitle{font-size:23px;margin:0 0 5mm}
            .us-st{font-size:11.5px}
            .us-st th,.us-st td{height:6.6mm;padding:0 4px}
            .us-st .us-ph-big td{height:68mm}
            .us-site{grid-auto-rows:49mm}`);
    }
    function exportUnusedXlsx(y, title, k) {
        k = k || 'unused';
        const F = usForm(k);
        const v = ledgerView(k, y, true), list = reportState && reportState.type === 'ledger' ? v.show : v.all;
        const aoa = [[F.list], ['', '', '', '', '', '', '', '', '', '', '', '', '김해시 상수도관망 전문유지관리 용역'],
            ['번호', '블록명', '주소', '구분', '관망도현황', '', '', '현장현황', '', '', '날짜', F.content, F.last],
            ['', '', '', '', '관종', '관경', '심도', '관종', '관경', '심도', '', '', ''], ...list.map(r => usRow(r, v.all.indexOf(r), k))];
        const ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 12 } }, ...[0, 1, 2, 3, 10, 11, 12].map(c => ({ s: { r: 2, c }, e: { r: 3, c } })),
            { s: { r: 2, c: 4 }, e: { r: 2, c: 6 } }, { s: { r: 2, c: 7 }, e: { r: 2, c: 9 } }];
        ws['!cols'] = US_COLW.map(w => ({ wch: Math.round(w / 7) }));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, `총괄조서(${F.list})`);
        // 조서 내용(내용 전체 줄)도 한 시트로
        const det = [['번호', '위치', '블록명', '날짜', '구분', F.last, '관망도 관종', '관망도 관경', '관망도 심도', '현장 관종', '현장 관경', '현장 심도', '내용(전체)', '사진(장)', '관리번호']];
        list.forEach((r) => { const f = r.f || {}; det.push([v.all.indexOf(r) + 1, shortAddr(f.addr), f.blk || '', yymmdd(f.date), f.gubun || '', usState(r, k), dash(f.gmat), dash(f.gdia), dash(f.gdep), dash(f.fmat), dash(f.fdia), dash(f.fdep), contentLines(f.content).join('\n'), r.ph ? (r.ph.b || 0) + (r.ph.a || 0) + (r.ph.s || 0) : 0, r.no || '']); });
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(det), '대장 내용');
        XLSX.writeFile(wb, `${title.replace(/[\\/:*?"<>|]/g, '')}_${today()}.xlsx`);
    }

    // ───────────────────────── 경계밸브 양식 (2026-12-08, '24년경계밸브 보고서(김해)VER3.pdf') ─────────────────────────
    // 총괄조서 = 전체 블록별 목록(밸브 관리번호·번호) / 대장 = 블록마다 '□ 블록 경계밸브현황' 표 + 위치도 (A4 한 장) → 그 블록 밸브를 한 장에 2개소씩
    const natCmp = (a, b) => String(a).localeCompare(String(b), 'ko', { numeric: true });
    // '삼안2블록' → '삼안2', '불암동3블록' → '불암3', '활천2_수정' → '활천2'
    function normBlkName(n) { return String(n || '').replace(/\s+/g, '').replace(/_수정$/, '').replace(/블록$/, '').replace(/^([가-힣]{2,})동(\d)/, '$1$2'); }
    const NO_BLK = '(블록 없음)';
    let bvBlkIdx = null, bvBlkIdxN = -1;
    document.addEventListener('gis-blocks-changed', () => { bvBlkIdx = null; });
    function bvBlock(name) {
        const bl = (mm() && mm().gisData && mm().gisData.blocks) || [];
        if (!bvBlkIdx || bvBlkIdxN !== bl.length) {
            bvBlkIdx = new Map();
            bl.forEach(b => { if (b.coordinates && b.coordinates.length >= 3) { const k = normBlkName(b.name); if (!bvBlkIdx.has(k)) bvBlkIdx.set(k, b); } });
            bvBlkIdxN = bl.length;
        }
        return bvBlkIdx.get(normBlkName(name)) || null;
    }
    // 점이 블록 경계를 따라 몇 m 지점에 있는지 (번호 순서)
    function edgePos(lat, lng, cs) {
        const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110574;
        let best = Infinity, pos = 0, acc = 0;
        for (let i = 0; i < cs.length; i++) {
            const a = cs[i], b = cs[(i + 1) % cs.length];
            const ax = (a[1] - lng) * kx, ay = (a[0] - lat) * ky, bx = (b[1] - lng) * kx, by = (b[0] - lat) * ky;
            const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy, segL = Math.sqrt(L2);
            const t = L2 ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / L2)) : 0;
            const d = Math.hypot(ax + t * vx, ay + t * vy);
            if (d < best) { best = d; pos = acc + t * segL; }
            acc += segL;
        }
        return pos;
    }
    // 블록별 묶음 + 번호: 블록 이름 순, 블록 안은 조사번호 → 경계를 따라간 위치 → 등록 순
    // sub = 블록 안 번호(구분·조사번호·위치도 V01), seq = 전체 연번(총괄조서 번호·대장 연번·출력 번호)
    function bvIndex(y) {
        const by = new Map();
        records('bvalve').filter(r => inYear(r, y)).forEach(r => { const b = (r.f || {}).blk || NO_BLK; if (!by.has(b)) by.set(b, []); by.get(b).push(r); });
        const groups = [], all = [], sub = new Map(), seq = new Map();
        [...by.keys()].sort((a, b) => (a === NO_BLK) - (b === NO_BLK) || natCmp(a, b)).forEach(blk => {
            const block = blk === NO_BLK ? null : bvBlock(blk);
            const arr = by.get(blk).map(r => {
                const c = centerOf(r.g), sn = parseFloat((r.f || {}).sno);
                return { r, sn: isFinite(sn) ? sn : Infinity, pos: block && c ? edgePos(c[0], c[1], block.coordinates) : Infinity };
            });
            arr.sort((a, b) => (a.sn - b.sn) || (a.pos - b.pos) || String(a.r.createdAt || '').localeCompare(String(b.r.createdAt || '')));
            const items = arr.map(x => x.r);
            items.forEach((r, i) => { sub.set(r.id, i + 1); all.push(r); seq.set(r.id, all.length); });
            groups.push({ blk, block, items });
        });
        return { groups, all, sub, seq };
    }
    const vNo = (n) => 'V' + String(n).padStart(2, '0');
    const bvStShort = (s) => ({ CLOSE: 'CL', OPEN: 'OP' })[s] || s || '';
    function bvDirState(f) { const d = f.dir || '', s = bvStShort(f.state); return d || s ? `${d}${s ? `[${s}]` : ''}` : '-'; }
    const filled = (v) => v !== undefined && v !== null && String(v).trim() !== '';
    function bvMatDep(f) { return [f.mat, f.dep].filter(filled).join(' ') || '-'; }
    function bvCoverRoom(f) { return [f.cover, f.room].filter(filled).join(' / ') || '-'; }
    const bvBlkFull = (b) => (b && b !== NO_BLK ? (/블록$/.test(b) ? b : b + '블록') : '');

    // ── 총괄조서 (화면은 줄 옆 체크 칸·과녁 단추, 인쇄에서는 숨김)
    function bvSummaryHtml(ix, pick) {
        const picked = (reportState && reportState.picked) || new Set();
        const pc = (key, loc) => (pick ? `<td class="np bv-pick"><input type="checkbox" data-pick="${esc(key)}" ${picked.has(key) ? 'checked' : ''} title="고르기">${loc}</td>` : '');
        const ph = pick ? '<th class="np bv-pick">선택</th>' : '';
        const cnt = (g, st) => g.items.filter(r => stKey('bvalve', r) === st).length;
        const stl = KINDS.bvalve.status;
        const gRows = ix.groups.map(g => {
            const a = ix.seq.get(g.items[0].id), b = ix.seq.get(g.items[g.items.length - 1].id);
            const loc = g.block ? `<button type="button" class="nm-loc" data-loc="${esc(g.block.name)}" title="지도에서 이 블록 보기"><i class="fa-solid fa-location-crosshairs"></i></button>` : '';
            return `<tr data-key="blk:${esc(g.blk)}" class="nm-keyrow">${pc('blk:' + g.blk, loc)}<td>${esc(g.blk)}</td><td>${g.items.length}</td>${stl.map(s => `<td>${cnt(g, s.k) || '-'}</td>`).join('')}<td>${a === b ? a : `${a} ~ ${b}`}</td><td>${vNo(1)}${g.items.length > 1 ? ' ~ ' + vNo(g.items.length) : ''}</td></tr>`;
        }).join('');
        const tot = `<tr class="bv-tot">${pick ? '<td class="np"></td>' : ''}<td>계 (${ix.groups.length}개 블록)</td><td>${ix.all.length}</td>${stl.map(s => `<td>${ix.all.filter(r => stKey('bvalve', r) === s.k).length || '-'}</td>`).join('')}<td>${ix.all.length ? '1 ~ ' + ix.all.length : '-'}</td><td></td></tr>`;
        const blankG = ix.groups.length ? '' : `<tr>${pick ? '<td class="np"></td>' : ''}${'<td>&nbsp;</td>'.repeat(4 + stl.length)}</tr>`.repeat(3);
        const rows = ix.all.map(r => {
            const f = r.f || {}, id = r.id;
            const loc = `<button type="button" class="nm-loc" data-locid="${esc(id)}" title="지도에서 보기"><i class="fa-solid fa-location-crosshairs"></i></button>`;
            return `<tr data-key="id:${esc(id)}" class="nm-keyrow ${id === reportSel ? 'on' : ''}">${pc('id:' + id, loc)}<td>${ix.seq.get(id)}</td><td>${esc(f.blk || '')}</td><td>${ix.sub.get(id)}</td><td>${esc(f.ref || '-')}</td><td class="l" title="${esc(shortAddr(f.addr))}">${esc(shortAddr(f.addr))}</td><td>${esc(bvDirState(f))}</td><td>${esc(f.vtype || '-')}</td><td>${esc(dash(f.dia))}</td><td>${esc(bvMatDep(f))}</td><td>${esc(bvCoverRoom(f))}</td><td title="${esc(f.memo || '')}">${esc(f.memo || '')}</td><td>${esc(statusOf('bvalve', stKey('bvalve', r)).n)}</td></tr>`;
        }).join('') || `<tr>${pick ? '<td class="np"></td>' : ''}${'<td>&nbsp;</td>'.repeat(12)}</tr>`.repeat(12);
        const W = [5, 9, 5, 10, 17, 9, 8, 6, 8, 9, 8, 6];
        return `<div class="bv-sum">
            <div class="bv-sum-title">경계밸브 총괄조서</div>
            <div class="bv-org">김해시 상수도관망 전문유지관리 용역</div>
            <div class="bv-sum-h">1. 블록별 현황</div>
            <table class="bv-st bv-st-blk"><thead><tr>${ph}<th>블록</th><th>경계밸브(개소)</th>${stl.map(s => `<th>${esc(s.n)}</th>`).join('')}<th>총괄 번호</th><th>블록 안 번호</th></tr></thead><tbody>${gRows}${blankG}${tot}</tbody></table>
            <div class="bv-sum-h">2. 경계밸브 목록 (블록별)</div>
            <table class="bv-st"><colgroup>${pick ? '<col class="np" style="width:46px">' : ''}${W.map(w => `<col style="width:${w}%">`).join('')}</colgroup>
                <thead><tr>${ph}<th>번호</th><th>블록</th><th>구분</th><th>밸브<br>관리번호</th><th>위 치</th><th>개폐여부<br>밸브방향</th><th>종류</th><th>관경<br>(mm)</th><th>재질<br>심도</th><th>철개<br>밸브실 규격</th><th>비고</th><th>상태</th></tr></thead>
                <tbody>${rows}</tbody></table></div>`;
    }

    // ── 대장: 블록 현황표 + 위치도 (A4 세로 한 장)
    const BV_PAGE_H = 277;   // A4 297 − 위아래 여백 10
    function bvRowH(n) { return n > 22 ? 4.6 : n > 16 ? 5.4 : 6.3; }
    function bvMapH(n) { return Math.max(70, Math.min(205, BV_PAGE_H - 10 - 12 - Math.max(n, 3) * bvRowH(n) - 14)); }
    function bvBlockPage(g, ix, url) {
        const n = g.items.length, rh = bvRowH(n);
        const rows = g.items.map(r => {
            const f = r.f || {};
            return `<tr data-bid="${esc(r.id)}"><td>${ix.sub.get(r.id)}</td><td>${esc(f.blk || '')}</td><td>${esc(shortAddr(f.addr))}</td><td>${esc(bvDirState(f))}</td><td>${esc(f.vtype || '-')}</td><td>${esc(dash(f.dia))}</td><td>${esc(bvMatDep(f))}</td><td>${esc(bvCoverRoom(f))}</td><td>${esc(f.memo || '')}</td></tr>`;
        }).join('') + '<tr class="blank"><td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>'.repeat(Math.max(0, 3 - n));
        return `<div class="bv-page bv-blk-page ${n > 36 ? 'long' : ''}" data-blk="${esc(g.blk)}" style="--rh:${rh}mm">
            <div class="bv-h">□ ${esc(g.blk && g.blk !== NO_BLK ? g.blk : '○○')} 경계밸브현황</div>
            <table class="bv-tbl"><colgroup>${[7, 11, 21, 12, 11, 8, 11, 10, 9].map(w => `<col style="width:${w}%">`).join('')}</colgroup>
                <thead><tr><th>구분</th><th>블록</th><th>위 치</th><th>개폐여부<br>밸브방향</th><th>종류</th><th>관경<br>(mm)</th><th>재질<br>심도</th><th>철개<br>밸브실 규격</th><th>비고</th></tr></thead>
                <tbody>${rows}</tbody></table>
            <div class="bv-map" ${n ? `data-blkmap="${esc(g.blk)}"` : ''} style="height:${bvMapH(n)}mm">${url ? `<img src="${url}" alt="">` : n ? '<span class="bv-wait np"><i class="fa-solid fa-spinner fa-spin"></i> 위치도 그리는 중</span>' : ''}</div>
            <div class="bv-cap">〈그림〉 ${esc(bvBlkFull(g.blk))} 경계밸브 위치도</div>
        </div>`;
    }
    // ── 대장: 건별 (한 장에 2개소)
    function bvCard(r, ix, P) {
        const f = r.f || {};
        const u = (s, i) => (P && P[s] && P[s][i]) || '';
        const img = (src) => (src ? `<img src="${src}" alt="">` : '');
        return `<table class="bv-card" ${r.id ? `data-id="${esc(r.id)}"` : ''}><colgroup><col style="width:9%"><col style="width:16%"><col style="width:27%"><col style="width:19%"><col style="width:29%"></colgroup><tbody>
            <tr><th rowspan="2">기본<br>현황</th><th>조사번호</th><td>${r.id ? ix.sub.get(r.id) : ''}</td><th>조사일자</th><td>${esc(f.date || '')}</td></tr>
            <tr><th>조사위치</th><td>${esc(shortAddr(f.addr))}</td><th>블록명</th><td>${esc(bvBlkFull(f.blk))}</td></tr>
            <tr><th rowspan="4">밸브<br>현황</th><th>종류</th><td>${esc(f.vtype || '')}</td><th>개폐여부 및 방향</th><td>${esc([f.state, f.dir ? `(${f.dir})` : ''].filter(Boolean).join(' '))}</td></tr>
            <tr><th>구경(mm)</th><td>${filled(f.dia) ? esc(f.dia) + 'mm' : ''}</td><th>철개규격</th><td>${r.id ? esc(dash(f.cover)) : ''}</td></tr>
            <tr><th>재질 및 심도[m]</th><td>${r.id ? esc(bvMatDep(f)) : ''}</td><th>밸브실규격</th><td>${r.id ? esc(dash(f.room)) : ''}</td></tr>
            <tr><th>보호시설</th><td>${r.id ? esc(dash(f.guard)) : ''}</td><th>특이사항</th><td>${esc(f.memo || '')}</td></tr>
            <tr><th>연번</th><th colspan="2">위치도(관망도)</th><th colspan="2">사진대지(원경)</th></tr>
            <tr class="bv-ph-row"><td>${r.id ? ix.seq.get(r.id) : ''}</td><td colspan="2"><div class="bv-ph bv-gis" data-ph="b0">${img(u('b', 0))}</div></td><td colspan="2"><div class="bv-ph2"><div class="bv-ph" data-ph="s0">${img(u('s', 0))}</div><div class="bv-ph" data-ph="s1">${img(u('s', 1))}</div></div></td></tr>
        </tbody></table>`;
    }
    // 고른 범위: 블록마다 {g, cards} (블록 현황표는 그 블록 전체, 건별 대장은 고른 것만)
    function bvSelection(ix, y, forPrint, onlyIds) {
        const st = reportState;
        let show;
        if (onlyIds) show = ix.all.filter(r => onlyIds.includes(r.id));
        else if (st && st.k === 'bvalve' && st.one) show = ix.all.filter(r => ((r.f || {}).blk || NO_BLK) === st.one);
        else show = ledgerView('bvalve', y, forPrint).show;
        const set = new Set(show.map(r => r.id));
        return ix.groups.map(g => ({ g, cards: g.items.filter(r => set.has(r.id)) })).filter(x => x.cards.length);
    }
    function bvPagesHtml(sel, ix, maps, photos) {
        if (!sel.length) return bvBlockPage({ blk: '', items: [] }, ix, null) + `<div class="bv-page bv-card-page">${bvCard({ id: '', f: {} }, ix, null)}${bvCard({ id: '', f: {} }, ix, null)}</div>`;
        let html = '';
        sel.forEach(({ g, cards }) => {
            html += bvBlockPage(g, ix, maps ? maps.get(g.blk) : null);
            for (let i = 0; i < cards.length; i += 2) {
                const pair = cards.slice(i, i + 2);
                html += `<div class="bv-page bv-card-page">${pair.map(r => bvCard(r, ix, photos ? photos.get(r.id) : cachedP(r))).join('')}</div>`;
            }
        });
        return html;
    }
    // 블록 위치도 그림: 배경지도(옅게) + 블록 밖 어둡게 + 배수·급수관 + 블록경계(일점쇄선) + 경계밸브(빨강 ⋈, V01…) + 범례·축척·북쪽
    const bvMapCache = new Map();
    async function bvBlockMap(g, ix, wmm, hmm) {
        const m = mm();
        if (!m || !window.L) return null;
        const pts = g.items.map(r => centerOf(r.g)).filter(Boolean);
        const cs = g.block && g.block.coordinates;
        if (!cs && !pts.length) return null;
        const W = 1500, H = Math.round(W * hmm / wmm);
        const key = `${g.blk}|${W}x${H}|${cs ? cs.length + ':' + cs[0] : ''}|` + g.items.map(r => `${r.id}:${ix.sub.get(r.id)}:${JSON.stringify(r.g)}`).join(',');
        if (bvMapCache.has(key)) return bvMapCache.get(key);
        const crs = L.CRS.EPSG3857;
        const bb = L.latLngBounds(cs || pts);
        pts.forEach(p => bb.extend(p));
        const a0 = crs.latLngToPoint(bb.getNorthWest(), 0), b0 = crs.latLngToPoint(bb.getSouthEast(), 0);
        const dx = Math.max(1e-7, b0.x - a0.x), dy = Math.max(1e-7, b0.y - a0.y);
        const z = Math.min(18.5, Math.log2(W * 0.9 / dx), Math.log2(H * 0.88 / dy));
        const c0 = crs.latLngToPoint(bb.getCenter(), z);
        const ox = c0.x - W / 2, oy = c0.y - H / 2;
        const P = (lat, lng) => { const q = crs.latLngToPoint(L.latLng(lat, lng), z); return [q.x - ox, q.y - oy]; };
        const cv = document.createElement('canvas');
        cv.width = W; cv.height = H;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#F1F5F9';
        ctx.fillRect(0, 0, W, H);
        const zt = Math.max(1, Math.min(19, Math.round(z))), k = Math.pow(2, z - zt), ts = 256 * k;
        const jobs = [];
        for (let tx = Math.floor(ox / ts); tx <= Math.floor((ox + W) / ts); tx++) for (let ty = Math.floor(oy / ts); ty <= Math.floor((oy + H) / ts); ty++) {
            const url = `https://xdworld.vworld.kr/2d/Base/service/${zt}/${tx}/${ty}.png`;
            jobs.push(loadTile(url).then(im => { if (im) ctx.drawImage(im, tx * ts - ox, ty * ts - oy, ts + 0.5, ts + 0.5); }));
        }
        await Promise.all(jobs);
        ctx.fillStyle = 'rgba(255,255,255,.35)';
        ctx.fillRect(0, 0, W, H);
        const ring = () => { cs.forEach((p, i) => { const q = P(p[0], p[1]); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.closePath(); };
        if (cs) {   // 블록 밖 어둡게
            ctx.beginPath(); ctx.rect(0, 0, W, H); ring();
            ctx.fillStyle = 'rgba(71,85,105,.42)'; ctx.fill('evenodd');
        }
        const nw = crs.pointToLatLng(L.point(ox - 20, oy - 20), z), se = crs.pointToLatLng(L.point(ox + W + 20, oy + H + 20), z);
        const inView = (it) => !(it._maxLat < se.lat || it._minLat > nw.lat || it._maxLng < nw.lng || it._minLng > se.lng);
        const gd = m.gisData || {};
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        const line = (pc, color, w, halo) => {
            if (!pc || pc.length < 2) return;
            ctx.beginPath();
            pc.forEach((p, i) => { const q = P(p[0], p[1]); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); });
            if (halo) { ctx.strokeStyle = halo; ctx.lineWidth = w + 2.5; ctx.stroke(); }
            ctx.strokeStyle = color; ctx.lineWidth = w; ctx.stroke();
        };
        (gd.servicePipes || []).forEach(p => { if (!p._deleted && inView(p)) window.gisParts(p).forEach(c => line(c, '#EF4444', 1.1)); });
        [...(gd.pipesLm2 || []), ...(gd.pipesLm || [])].forEach(p => { if (!p._deleted && inView(p)) window.gisParts(p).forEach(c => line(c, '#1D4ED8', 2.4, 'rgba(255,255,255,.7)')); });
        if (cs) {   // 블록 경계: 흰 테두리 + 검정 일점쇄선
            ctx.beginPath(); ring(); ctx.setLineDash([]); ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 6.5; ctx.stroke();
            ctx.beginPath(); ring(); ctx.setLineDash([18, 6, 3, 6]); ctx.strokeStyle = '#111'; ctx.lineWidth = 3; ctx.stroke(); ctx.setLineDash([]);
        }
        // 경계밸브 + 번호 (번호 상자는 서로·심볼과 겹치지 않는 쪽)
        const boxes = [];
        const hit = (b) => boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
        const sym = (x, y) => {
            if (typeof window.drawValveSymbol === 'function') { try { ctx.save(); window.drawValveSymbol(ctx, { cde: 'SA200#CL' }, x, y, 10); ctx.restore(); return; } catch (e) { ctx.restore(); } }
            ctx.fillStyle = '#DC2626'; ctx.beginPath(); ctx.moveTo(x - 10, y - 8); ctx.lineTo(x + 10, y + 8); ctx.lineTo(x + 10, y - 8); ctx.lineTo(x - 10, y + 8); ctx.closePath(); ctx.fill();
        };
        const vs = g.items.map(r => { const c = centerOf(r.g); return c ? { r, q: P(c[0], c[1]) } : null; }).filter(Boolean);
        vs.forEach(v => boxes.push([v.q[0] - 13, v.q[1] - 11, v.q[0] + 13, v.q[1] + 11]));
        vs.forEach(v => sym(v.q[0], v.q[1]));
        ctx.font = 'bold 21px "Malgun Gothic", sans-serif';
        ctx.textBaseline = 'middle';
        vs.forEach(v => {
            const t = vNo(ix.sub.get(v.r.id)), tw = ctx.measureText(t).width + 14, th = 28, x = v.q[0], y = v.q[1];
            const cand = [[x + 10, y + 10], [x + 10, y - 10 - th], [x - 10 - tw, y + 10], [x - 10 - tw, y - 10 - th], [x - tw / 2, y + 16], [x - tw / 2, y - 16 - th], [x + 16, y - th / 2], [x - 16 - tw, y - th / 2]];
            let pos = cand.find(c => { const b = [c[0], c[1], c[0] + tw, c[1] + th]; return b[0] >= 2 && b[1] >= 2 && b[2] <= W - 2 && b[3] <= H - 2 && !hit(b); }) || cand[0];
            const b = [pos[0], pos[1], pos[0] + tw, pos[1] + th];
            boxes.push(b);
            ctx.fillStyle = '#fff'; ctx.strokeStyle = '#111'; ctx.lineWidth = 2;
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(b[0], b[1], tw, th, 6); else ctx.rect(b[0], b[1], tw, th);
            ctx.fill(); ctx.stroke();
            ctx.fillStyle = '#111';
            ctx.fillText(t, b[0] + 7, b[1] + th / 2 + 1);
        });
        // 범례 (오른쪽 아래)
        const lw = 250, lh = 166, lx = W - lw - 16, ly = H - lh - 16;
        ctx.fillStyle = 'rgba(255,255,255,.95)'; ctx.strokeStyle = '#333'; ctx.lineWidth = 2;
        ctx.fillRect(lx, ly, lw, lh); ctx.strokeRect(lx, ly, lw, lh);
        ctx.fillStyle = '#334155'; ctx.fillRect(lx, ly, lw, 34);
        ctx.fillStyle = '#fff'; ctx.font = 'bold 20px "Malgun Gothic", sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('범  례', lx + lw / 2, ly + 18); ctx.textAlign = 'left';
        ctx.font = 'bold 18px "Malgun Gothic", sans-serif'; ctx.fillStyle = '#111';
        const rowY = (i) => ly + 34 + 16 + i * 32;
        sym(lx + 34, rowY(0)); ctx.fillStyle = '#111'; ctx.fillText('경계밸브', lx + 80, rowY(0));
        ctx.strokeStyle = '#1D4ED8'; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.moveTo(lx + 14, rowY(1)); ctx.lineTo(lx + 56, rowY(1)); ctx.stroke(); ctx.fillText('배수관로', lx + 80, rowY(1));
        ctx.strokeStyle = '#EF4444'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(lx + 14, rowY(2)); ctx.lineTo(lx + 56, rowY(2)); ctx.stroke(); ctx.fillText('급수관로', lx + 80, rowY(2));
        ctx.strokeStyle = '#111'; ctx.lineWidth = 3; ctx.setLineDash([12, 4, 3, 4]); ctx.beginPath(); ctx.moveTo(lx + 12, rowY(3)); ctx.lineTo(lx + 58, rowY(3)); ctx.stroke(); ctx.setLineDash([]); ctx.fillText('블록경계', lx + 80, rowY(3));
        // 북쪽 (왼쪽 위) · 축척 (왼쪽 아래)
        ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.beginPath(); ctx.arc(44, 46, 30, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#111'; ctx.beginPath(); ctx.moveTo(44, 22); ctx.lineTo(33, 52); ctx.lineTo(44, 45); ctx.lineTo(55, 52); ctx.closePath(); ctx.fill();
        ctx.font = 'bold 16px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('N', 44, 65); ctx.textAlign = 'left';
        const mpp = 40075016.686 * Math.cos(bb.getCenter().lat * Math.PI / 180) / (256 * Math.pow(2, z));
        const nice = [20, 50, 100, 200, 250, 500, 1000, 2000].find(v => v / mpp >= 120) || 2000, bl = nice / mpp;
        ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.fillRect(14, H - 50, bl + 90, 36);
        ctx.fillStyle = '#111'; ctx.fillRect(24, H - 30, bl, 6);
        ctx.font = 'bold 18px "Malgun Gothic", sans-serif'; ctx.textBaseline = 'middle';
        ctx.fillText(nice >= 1000 ? nice / 1000 + 'km' : nice + 'm', 32 + bl, H - 28);
        let out = null;
        try { out = cv.toDataURL('image/jpeg', 0.85); } catch (e) { out = null; }
        if (out) { bvMapCache.set(key, out); if (bvMapCache.size > 30) bvMapCache.delete(bvMapCache.keys().next().value); }
        return out;
    }
    // 한 건의 위치도·사진 (저장된 위치도가 없으면 그 자리에서 그림)
    async function bvPhotos(r, px) {
        const P = await photosOf(r, px);
        if (P.b && P.b[0]) return P;
        const u = r.g ? await gisSnapshot(r.g, KINDS.bvalve.gisOpt) : null;
        return u ? { ...P, b: [u] } : P;
    }
    // 화면: 보이는 곳에 다가가면 위치도·사진을 채움
    let bvObs = null;
    function bvFill(root, ix) {
        if (bvObs) { bvObs.disconnect(); bvObs = null; }
        const groups = new Map(ix.groups.map(g => [g.blk, g]));
        const run = (el) => {
            if (el.dataset.blkmap !== undefined) {
                const g = groups.get(el.dataset.blkmap);
                if (!g) return;
                bvBlockMap(g, ix, 190, parseFloat(el.style.height) || 150).then(u => { if (!el.isConnected) return; el.innerHTML = u ? `<img src="${u}" alt="">` : '<span class="bv-wait np">위치를 찾지 못했습니다</span>'; });
                return;
            }
            const r = recById(el.dataset.id);
            if (!r) return;
            bvPhotos(r).then(P => {
                el.querySelectorAll('.bv-ph[data-ph]').forEach(d => fillPh(d, P));
            });
        };
        const host = $('nmReportBody');
        if (!('IntersectionObserver' in window)) { root.querySelectorAll('.bv-map[data-blkmap], .bv-card[data-id]').forEach(run); return; }
        bvObs = new IntersectionObserver(ents => ents.forEach(en => { if (en.isIntersecting) { bvObs.unobserve(en.target); run(en.target); } }), { root: host, rootMargin: '700px 0px' });
        root.querySelectorAll('.bv-map[data-blkmap], .bv-card[data-id]').forEach(el => bvObs.observe(el));
    }
    async function runPool(tasks, n, onStep) {
        let i = 0, done = 0;
        const worker = async () => { while (i < tasks.length) { const t = tasks[i++]; try { await t(); } catch (e) {} done++; if (onStep) onStep(done, tasks.length); } };
        await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, worker));
    }
    const BV_CSS = `
        .bv-page{width:210mm;height:297mm;box-sizing:border-box;padding:10mm 10mm 8mm;background:#fff;color:#000;font-family:'Malgun Gothic','맑은 고딕',sans-serif;display:flex;flex-direction:column;overflow:hidden}
        .bv-page.long{height:auto;min-height:297mm;overflow:visible}
        .bv-h{font-size:16pt;font-weight:800;margin:0 0 3mm;letter-spacing:-.3px}
        .bv-tbl{border-collapse:collapse;width:100%;table-layout:fixed;font-size:9.5pt;border-top:2px solid #444;border-bottom:2px solid #444}
        .bv-tbl th{background:#D9D9D9;font-weight:700;border:1px solid #999;height:11mm;padding:0 2px;line-height:1.15;color:#000}
        .bv-tbl td{border:1px solid #BBB;height:var(--rh,6.3mm);padding:0 2px;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#111}
        .bv-map{margin-top:4mm;border:1px solid #333;position:relative;overflow:hidden;background:#F3F4F6;flex:none;display:flex;align-items:center;justify-content:center}
        .bv-map img{width:100%;height:100%;display:block;object-fit:cover}
        .bv-wait{color:#64748B;font-size:12px}
        .bv-cap{text-align:center;font-size:11pt;font-weight:700;margin-top:2.5mm}
        .bv-card{border-collapse:collapse;width:100%;table-layout:fixed;font-size:10pt;border:2px solid #000;margin-bottom:7mm}
        .bv-card th,.bv-card td{border:1px solid #000;height:6.2mm;padding:0 3px;text-align:center;color:#000;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
        .bv-card th{background:#D9D9D9;font-weight:700;white-space:normal;line-height:1.15}
        .bv-card .bv-ph-row td{height:86mm;padding:0}
        .bv-ph{width:100%;height:86mm;overflow:hidden;background:#fff}
        .bv-ph img{width:100%;height:100%;object-fit:cover;display:block}
        .bv-ph2{display:grid;grid-template-rows:1fr 1fr;height:86mm}
        .bv-ph2 .bv-ph{height:43mm}
        .bv-ph2 .bv-ph:first-child{border-bottom:1px solid #000}
        .bv-sum{background:#fff;color:#000;font-family:'Malgun Gothic','맑은 고딕',sans-serif;padding:4px 2px 14px}
        .bv-sum-title{font-size:22px;font-weight:800;text-align:center;margin:4px 0 8px}
        .bv-org{text-align:right;font-size:11.5px;font-weight:800;margin-bottom:3px}
        .bv-sum-h{font-size:13px;font-weight:800;margin:10px 0 4px}
        .bv-st{border-collapse:collapse;width:100%;table-layout:fixed;font-size:11px}
        .bv-st-blk{table-layout:auto}
        .bv-st th,.bv-st td{border:1px solid #000;padding:2px 3px;text-align:center;height:19px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
        .bv-st th{background:#D9D9D9;font-weight:800;color:#000;position:static;line-height:1.15}
        .bv-st td{color:#222}
        .bv-st td.l{text-align:left}
        .bv-st tr.bv-tot td{font-weight:800;background:#F3F4F6}
        .bv-st tr.on td{background:#FEF3C7}`;
    function ensureBvCss() {
        if ($('bvFormCss')) return;
        const st = document.createElement('style');
        st.id = 'bvFormCss';
        st.textContent = BV_CSS;
        document.head.appendChild(st);
    }
    // 인쇄: 총괄조서 A4 가로 / 대장 A4 세로 (블록 현황표+위치도 한 장 → 2개소씩)
    async function printBv(type, y, title, onlyIds) {
        const ix = bvIndex(y);
        if (type === 'summary') {
            printDoc(title, bvSummaryHtml(ix, false), BV_CSS + `
                @page{size:A4 landscape;margin:9mm}
                .np{display:none!important}
                .bv-sum{padding:0}
                .bv-st thead{display:table-header-group}
                .bv-st tr{page-break-inside:avoid}
                .bv-st td{height:5.2mm;padding:0 2px}
                .bv-st tr.on td{background:none}`);
            return;
        }
        const sel = bvSelection(ix, y, true, onlyIds);
        if (!sel.length && ix.all.length) { alert('출력할 항목이 없습니다. 출력 번호·고른 항목을 확인하세요.'); return; }
        const btn = $('nmRepPrint'), old = btn ? btn.innerHTML : '';
        const maps = new Map(), photos = new Map(), nCard = sel.reduce((n, x) => n + x.cards.length, 0);
        if (!await nasGate('bvalve', sel.flatMap(x => x.cards))) return;
        const tasks = [];
        sel.forEach(({ g, cards }) => {
            tasks.push(async () => { maps.set(g.blk, await bvBlockMap(g, ix, 190, bvMapH(g.items.length))); });
            cards.forEach(r => tasks.push(async () => { photos.set(r.id, await bvPhotos(r, printPx(nCard))); }));
        });
        if (btn) btn.disabled = true;
        await runPool(tasks, 4, (d, n) => { if (printSay) printSay(d, n); if (btn && n > 3) btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span> 준비 ${d}/${n}</span>`; });
        if (btn) { btn.disabled = false; btn.innerHTML = old; }
        printDoc(title, bvPagesHtml(sel, ix, maps, photos), BV_CSS + `
            @page{size:A4 portrait;margin:0}
            .np{display:none!important}
            .bv-page{page-break-after:always}
            .bv-page:last-child{page-break-after:auto}`);
    }
    function exportBvXlsx(y, title) {
        const ix = bvIndex(y);
        const v = ledgerView('bvalve', y, true), list = reportState && reportState.type === 'ledger' ? v.show : ix.all;
        const head = ['번호', '블록', '구분', '밸브 관리번호', '위치', '개폐여부', '밸브방향', '종류', '관경(mm)', '재질', '심도(m)', '철개규격', '밸브실규격', '보호시설', '회전수', '인접 블록', '특이사항', '상태', '조사일자', '기록번호'];
        const rows = list.map(r => { const f = r.f || {}; return [ix.seq.get(r.id), f.blk || '', ix.sub.get(r.id), f.ref || '', shortAddr(f.addr), f.state || '', f.dir || '', f.vtype || '', f.dia || '', f.mat || '', f.dep || '', f.cover || '', f.room || '', f.guard || '', f.turn || '', f.blk2 || '', f.memo || '', statusOf('bvalve', stKey('bvalve', r)).n, f.date || '', r.no || '']; });
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet([['경계밸브 총괄조서'], [], head, ...rows]);
        ws['!cols'] = head.map(h => ({ wch: h === '위치' ? 22 : h === '특이사항' ? 18 : 10 }));
        XLSX.utils.book_append_sheet(wb, ws, '총괄조서');
        const stl = KINDS.bvalve.status;
        const blk = [['블록', '경계밸브(개소)', ...stl.map(s => s.n), '총괄 번호'], ...ix.groups.map(g => [g.blk, g.items.length, ...stl.map(s => g.items.filter(r => stKey('bvalve', r) === s.k).length), `${ix.seq.get(g.items[0].id)} ~ ${ix.seq.get(g.items[g.items.length - 1].id)}`])];
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(blk), '블록별 현황');
        XLSX.writeFile(wb, `${title.replace(/[\\/:*?"<>|]/g, '')}_${today()}.xlsx`);
    }

    // ───────────────────────── 누수관리 양식 (2026-12-08, '25년 김해 민원 누수탐사 수리 대장.xlsm' LIST·누수대장 / 481.pdf) ─────────────────────────
    // 총괄조서 = LIST '김해시 누수탐사 적출조서'(탐사 13칸 + 누수복구 내역 7칸) / 대장 = 건별 A4 가로 (왼쪽 누수탐사 보고서 · 오른쪽 누수복구 내역)
    // 순서 = 탐사일시 → 탐사번호 → 등록 순, 탐사번호 = 입력한 번호(없으면 순번)
    // ───── 누수 조건 선택 (2026-12-08 사용자 요청): 상태(미수리·정탐·오탐·보류) × 담당(급수1팀 = 명동계통, 급수2팀 = 삼계·덕산계통) ─────
    // 누계·총괄조서·대장·인쇄·전체 출력·엑셀이 모두 lkList 를 쓰므로 여기서 거르면 다 같이 따라감. 번호(_seq)는 거르기 전 순서
    const LK_TEAMS = [{ k: '1', n: '급수1팀', d: '명동계통' }, { k: '2', n: '급수2팀', d: '삼계·덕산계통' }, { k: '0', n: '블록 없음', d: '' }];
    const LS_LKCOND = 'net_manage_leak_cond_v1';
    const lkCond = { st: {}, team: {} };
    try { const v = JSON.parse(localStorage.getItem(LS_LKCOND) || 'null'); if (v) { Object.assign(lkCond.st, v.st || {}); Object.assign(lkCond.team, v.team || {}); } } catch (e) {}
    function saveLkCond() { try { localStorage.setItem(LS_LKCOND, JSON.stringify(lkCond)); } catch (e) {} }
    // 블록 → 담당 팀 (계통 = getBlockRegion: 명동권역 → 1팀, 삼계·덕산권역 → 2팀)
    function lkTeamOfBlk(b) {
        if (!b || b === NO_BLK) return '0';
        const rg = typeof window.getBlockRegion === 'function' ? window.getBlockRegion(lkBlk(b)) : '';
        return /명동/.test(rg) ? '1' : '2';
    }
    const lkTeam = (r) => lkTeamOfBlk((r.f || {}).blk);
    const lkCondOn = () => Object.values(lkCond.st).some(v => v === false) || Object.values(lkCond.team).some(v => v === false);
    const lkCondOk = (r) => lkCond.st[stKey('leak', r)] !== false && lkCond.team[lkTeam(r)] !== false;
    // 고른 조건 글 (예: '미수리 · 급수1팀(명동계통)'), 거르지 않으면 ''
    function lkCondLabel() {
        if (!lkCondOn()) return '';
        const parts = [];
        const sts = KINDS.leak.status.filter(x => lkCond.st[x.k] !== false);
        if (sts.length < KINDS.leak.status.length) parts.push(sts.map(x => x.n).join('·') || '상태 없음');
        const tms = LK_TEAMS.filter(t => lkCond.team[t.k] !== false);
        if (tms.length < LK_TEAMS.length) parts.push(tms.map(t => t.n + (t.d ? `(${t.d})` : '')).join('·') || '담당 없음');
        return parts.join(' · ');
    }
    function lkCondHtml(raw) {
        const inTeam = raw.filter(r => lkCond.team[lkTeam(r)] !== false), inSt = raw.filter(r => lkCond.st[stKey('leak', r)] !== false);
        const n = raw.filter(lkCondOk).length;
        const chk = (key, on, label, cnt, dot) => `<label class="nm-cond-c ${on ? '' : 'off'}"><input type="checkbox" data-lkc="${key}" ${on ? 'checked' : ''}>${dot ? `<span class="nm-dot" style="background:${dot}"></span>` : ''}<span>${label}</span><small>${cnt}</small></label>`;
        return `<div class="nm-cond np">
            <b class="nm-cond-t"><i class="fa-solid fa-filter"></i> 조건</b>
            <span class="nm-cond-g"><span class="nm-cond-l">상태</span>${KINDS.leak.status.map(x => chk('st:' + x.k, lkCond.st[x.k] !== false, esc(x.n), inTeam.filter(r => stKey('leak', r) === x.k).length, x.c)).join('')}</span>
            <span class="nm-cond-g"><span class="nm-cond-l">담당</span>${LK_TEAMS.map(t => chk('team:' + t.k, lkCond.team[t.k] !== false, `${t.n}${t.d ? ` <em>(${t.d})</em>` : ''}`, inSt.filter(r => lkTeam(r) === t.k).length)).join('')}</span>
            <span class="nm-cond-n"><b>${n}</b> / ${raw.length}건</span>
            ${lkCondOn() ? '<button type="button" class="nm-cond-clr" data-lkc-clr title="조건을 모두 풀고 전체 보기">✕ 조건 해제</button>' : ''}
        </div>`;
    }
    function lkList(y, raw) {
        const all = lkListAll(y);
        all.forEach((r, i) => { r._seq = i + 1; });
        return raw ? all : all.filter(lkCondOk);
    }
    function lkListAll(y) {
        return records('leak').filter(r => inYear(r, y)).sort((a, b) => {
            const fa = a.f || {}, fb = b.f || {};
            const sa = parseFloat(fa.sno), sb = parseFloat(fb.sno);
            return String(fa.date || '').localeCompare(String(fb.date || '')) || ((isFinite(sa) ? sa : 1e12) - (isFinite(sb) ? sb : 1e12)) || String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
        });
    }
    function numOf(k, r, all) {
        if (k === 'leak') { const n = parseFloat(((r && r.f) || {}).sno); if (isFinite(n)) return n; if (r && r._seq) return r._seq; }
        const i = all.indexOf(r);
        return (i >= 0 ? i : all.findIndex(x => x.id === r.id)) + 1;   // 목록을 새로 읽은 경우에도 같은 번호
    }
    const dotDate = (d) => { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[1]}.${m[2]}.${m[3]}` : String(d || ''); };
    const lkSt = (r) => (r && r.id ? statusOf('leak', stKey('leak', r)).n : '');
    const firstLine = (s) => String(s || '').split(/\r?\n/)[0];
    function lkRow(r, all) {
        const f = r.f || {};
        return [numOf('leak', r, all), dotDate(f.date), f.weather || '', f.blk || '', shortAddr(f.addr), f.surveyor || '', f.equip || '', f.gmat || '', f.gdia || '', f.pave || '', f.road || '', lkSt(r), firstLine(f.memo),
            f.rdate ? dotDate(f.rdate) : (stKey('leak', r) === 'todo' ? '미수리' : ''), f.rmat || '', f.rdia || '', f.part || '', f.cause || '', f.rmethod || '', f.rnote || ''];
    }
    const LK_TOT = () => ['done', 'false', 'todo', 'hold'].map(k => statusOf('leak', k));   // 누계 칸 순서 = 엑셀 '누계'(정탐·오탐·미수리)
    const LK_HEAD = ['탐사번호', '탐사일시', '날씨', '구역번호', '누수위치', '탐사자', '탐사장비', '추정관종', '추정관경(mm)', '포장종류', '도로폭(m)', '오탐유무', '비고', '수리일자', '누수관종', '관경(mm)', '누수부위', '누수원인', '수리내용', '비고'];
    // 화면·인쇄 머리글: 좁은 칸은 미리 정한 곳에서만 두 줄로 (글자가 칸에 눌려 아무 데서나 꺾이지 않게)
    const LK_HEAD_H = ['탐사<br>번호', '탐사일시', '날씨', '구역번호', '누수위치', '탐사자', '탐사장비', '추정<br>관종', '추정관경<br>(mm)', '포장<br>종류', '도로폭<br>(m)', '오탐<br>유무', '비고', '수리일자', '누수<br>관종', '관경<br>(mm)', '누수<br>부위', '누수<br>원인', '수리내용', '비고'];
    const LK_COLW = [10, 17, 9, 14, 26, 12, 15, 10, 13, 13, 10, 10, 18, 17, 10, 10, 10, 10, 22, 16];   // mm 비율 (A4 가로 281mm 에 맞춤)
    // 블록별 누계 블록 순서 = 엑셀 '누계' 시트 (95개)
    const LK_BLOCKS = '진영1,진영2,진영3,진영4,진영5,진영6,진영7,진례직결,한림직결,한림1,한림2,한림3,한림4,한림5,병동농공,명동산단,금음마을,망천직결,주촌1,주촌직결2,주촌2,주촌5,주촌6,주촌7,주촌3,주촌4,장유배수지,장유1,장유2,장유3,장유4,장유5,장유6,장유7,장유8,장유9,율하2,생림1,생림2,생림3,구산1,구산2,구산3,구산4,내외1,내외2,내외3,내외4,내외5,내외6,내외7,내외8,동상1,동상2,부원6,부원7-1,부원7-2,부원7-3,부원8,북부1,북부2,북부3,북부4,북부5,북부6,불암1,불암2,불암3,불암4,불암5,불암6,삼안1,삼안2,삼안3,삼안4,삼안5,삼안6,칠산1,칠산2,칠산3,활천1,활천2,활천3,활천4,활천5,대동1,대동2,대동3,대동4,대동5,대동6,상동1,상동2,상동3'.split(',');
    // GIS 블록 이름 → 엑셀 누계 이름 (한림직결1 → 한림1, 칠산서부동 3블록 → 칠산3, 불암4수정 → 불암4 …)
    function lkBlk(b) {
        const s = normBlkName(b).replace(/수정$/, '');
        if (!s) return NO_BLK;
        return s.replace(/^한림직결(\d)$/, '한림$1').replace(/^칠산서부(\d)$/, '칠산$1').replace(/^(병동농공|명동산단|금음마을)직결$/, '$1');
    }
    function lkTallyRows(list) {
        const by = new Map();
        list.forEach(r => { const b = lkBlk((r.f || {}).blk); if (!by.has(b)) by.set(b, []); by.get(b).push(r); });
        const extra = [...by.keys()].filter(b => !LK_BLOCKS.includes(b)).sort((x, y) => (x === NO_BLK) - (y === NO_BLK) || natCmp(x, y));
        // 담당 팀을 골랐으면 그 팀 블록만 (기록이 있는 블록은 늘 보임)
        return [...LK_BLOCKS, ...extra].filter(b => by.has(b) || lkCond.team[lkTeamOfBlk(b)] !== false).map(b => ({ b, arr: by.get(b) || [] }));
    }
    function lkSummaryHtml(list, all, pick) {
        const picked = (reportState && reportState.picked) || new Set();
        const tw = LK_COLW.reduce((a, b) => a + b, 0);
        const pc = (key, loc) => (pick ? `<td class="np bv-pick"><input type="checkbox" data-pick="${esc(key)}" ${picked.has(key) ? 'checked' : ''} title="고르기">${loc}</td>` : '');
        const rows = list.map(r => {
            const id = r.id, loc = `<button type="button" class="nm-loc" data-locid="${esc(id)}" title="지도에서 보기"><i class="fa-solid fa-location-crosshairs"></i></button>`;
            return `<tr data-key="id:${esc(id)}" class="nm-keyrow ${id === reportSel ? 'on' : ''} st-${stKey('leak', r)}">${pc('id:' + id, loc)}${lkRow(r, all).map((c, i) => `<td class="${i === 4 || i === 12 || i === 18 || i === 19 ? 'l' : ''}" title="${esc(c)}">${esc(c)}</td>`).join('')}</tr>`;
        }).join('') || `<tr>${pick ? '<td class="np"></td>' : ''}${'<td>&nbsp;</td>'.repeat(20)}</tr>`.repeat(15);
        return `<div class="bv-sum lk-sum">
            <div class="bv-sum-title">김해시 누수탐사 적출조서</div>
            <div class="bv-org lk-org">${lkCondLabel() ? `<span class="lk-cond-lbl">조건: ${esc(lkCondLabel())} (${list.length}건)</span>` : '<span></span>'}<span>김해시 상수도관망 전문유지관리 용역</span></div>
            <table class="bv-st lk-st"><colgroup>${pick ? '<col class="np" style="width:46px">' : ''}${LK_COLW.map(w => `<col style="width:${(w / tw * 100).toFixed(2)}%">`).join('')}</colgroup>
                <thead><tr class="lk-h1">${pick ? '<th class="np bv-pick" rowspan="2">선택</th>' : ''}<th colspan="13">누수탐사 적출 내역</th><th colspan="7" class="lk-rep-h">누수복구 내역</th></tr>
                <tr class="lk-h2">${LK_HEAD_H.map((h, i) => `<th class="${i >= 13 ? 'lk-rep-h' : ''}">${h}</th>`).join('')}</tr></thead>
                <tbody>${rows}</tbody></table>
        </div>`;
    }
    // 블록별 누계 (엑셀 '누계' 시트) : A4 세로 한 장에 두 단
    function lkTallyHtml(list, pick) {
        const picked = (reportState && reportState.picked) || new Set();
        const stl = LK_TOT();
        const rows = lkTallyRows(list);
        const half = Math.ceil((rows.length + 1) / 2);   // +1 = 합계 줄
        const rh = Math.max(3.4, Math.min(5.4, 238 / half)).toFixed(2);   // 한 장에 들어가게 줄 높이(mm)
        const cnt = (arr, k) => arr.filter(r => stKey('leak', r) === k).length;
        const z = (n) => (n ? n : '-');
        const cells = rows.map(({ b, arr }, i) => {
            const bk = bvBlock(b);
            const loc = bk ? `<button type="button" class="nm-loc" data-loc="${esc(bk.name)}" title="지도에서 이 블록 보기"><i class="fa-solid fa-location-crosshairs"></i></button>` : '';
            const pcell = pick ? `<td class="np bv-pick">${arr.length ? `<input type="checkbox" data-pick="blk:${esc(b)}" ${picked.has('blk:' + b) ? 'checked' : ''} title="고르기">` : ''}${loc}</td>` : '';
            return `<tr ${arr.length ? `data-key="blk:${esc(b)}" class="nm-keyrow"` : 'class="z"'}>${pcell}<td>${i + 1}</td><td class="b">${esc(b)}</td><td class="t">${z(arr.length)}</td>${stl.map(s => `<td>${z(cnt(arr, s.k))}</td>`).join('')}</tr>`;
        });
        cells.push(`<tr class="bv-tot">${pick ? '<td class="np"></td>' : ''}<td colspan="2">합계</td><td class="t">${list.length}</td>${stl.map(s => `<td>${cnt(list, s.k)}</td>`).join('')}</tr>`);
        const blank = `<tr class="z">${pick ? '<td class="np"></td>' : ''}${'<td>&nbsp;</td>'.repeat(3 + stl.length)}</tr>`;
        const L = cells.slice(0, half), R = cells.slice(half);
        while (R.length < half) R.push(blank);
        const cols = `<colgroup>${pick ? '<col class="np" style="width:44px">' : ''}<col style="width:9mm"><col style="width:22mm"><col style="width:13mm">${stl.map(() => '<col style="width:12mm">').join('')}</colgroup>`;
        const head = `<thead><tr>${pick ? '<th class="np bv-pick">선택</th>' : ''}<th>No</th><th>블록</th><th>합계</th>${stl.map(s => `<th>${esc(s.n)}</th>`).join('')}</tr></thead>`;
        const ds = list.map(r => (r.f || {}).date).filter(Boolean).map(String).sort();
        const period = ds.length ? `탐사기간 ${dotDate(ds[0])} ~ ${dotDate(ds[ds.length - 1])}` : '탐사기간 -';
        const tbl = (body) => `<table class="bv-st lk-tt">${cols}${head}<tbody>${body.join('')}</tbody></table>`;
        return `<div class="bv-sum lk-tally" style="--lk-rh:${rh}mm">
            <div class="bv-sum-title">김해시 누수탐사 블록별 누계</div>
            <div class="lk-tally-sub"><span>${esc(period)} · ${rows.length}개 블록${lkCondLabel() ? ` · 조건: ${esc(lkCondLabel())}` : ''}</span><span>김해시 상수도관망 전문유지관리 용역</span></div>
            <div class="lk-tally-cols">${tbl(L)}${tbl(R)}</div>
        </div>`;
    }
    // 대장 한 장 (A4 가로): 왼쪽 누수탐사 보고서 · 오른쪽 누수복구 내역
    function lkSheet(r, all, P) {
        const f = r.f || {}, has = !!r.id;
        const u = (s, i) => (P && P[s] && P[s][i]) || '';
        const ph = (s, i, cls) => `<div class="lk-ph ${cls || ''}" data-ph="${s}${i}">${u(s, i) ? `<img src="${u(s, i)}" alt="">` : ''}</div>`;
        const mmv = (v) => (filled(v) ? `${esc(String(v).replace(/\s*mm$/i, ''))} mm` : '');
        const rdate = f.rdate ? dotDate(f.rdate) : (has && stKey('leak', r) === 'todo' ? '미수리' : '');
        return `<div class="lk-page" ${has ? `data-id="${esc(r.id)}"` : ''}><div class="lk-box">
            <div class="lk-half lk-l">
                <div class="lk-t">누수탐사 보고서</div>
                <table class="lk-info"><colgroup>${[15, 15, 15, 22, 13, 20].map(w => `<col style="width:${w}%">`).join('')}</colgroup><tbody>
                    <tr><th>탐사번호</th><td>${has ? numOf('leak', r, all) : ''}</td><th>탐사일시</th><td>${esc(dotDate(f.date))}</td><th>날씨</th><td>${esc(f.weather || '')}</td></tr>
                    <tr><th>구역번호</th><td>${esc(f.blk || '')}</td><th>누수위치</th><td>${esc(shortAddr(f.addr))}</td><th>탐사자</th><td>${esc(f.surveyor || '')}</td></tr>
                    <tr><th>추정관종</th><td>${esc(f.gmat || '')}</td><th>추정관경</th><td>${esc(f.gdia || '')}</td><th>탐사장비</th><td>${esc(f.equip || '')}</td></tr>
                    <tr><th>포장종류</th><td>${esc(f.pave || '')}</td><th>도로폭</th><td>${filled(f.road) ? esc(f.road) + ' m' : ''}</td><th>오탐유무</th><td>${esc(lkSt(r))}</td></tr>
                </tbody></table>
                <div class="lk-bar">《 누 수 위 치 도 》</div>
                ${ph('b', 0, 'lk-big')}
                <div class="lk-bar s">《 현 장 사 진 》</div>
                <div class="lk-ph2">${ph('s', 0)}${ph('s', 1)}</div>
                <div class="lk-bar s">비 고</div>
                <div class="lk-memo">${esc(f.memo || '')}</div>
            </div>
            <div class="lk-half lk-r">
                <div class="lk-t">누수복구 내역</div>
                <table class="lk-info r"><colgroup>${[15, 18, 15, 18, 13, 21].map(w => `<col style="width:${w}%">`).join('')}</colgroup><tbody>
                    <tr><th>수리일자</th><td>${esc(rdate)}</td><th>누수관종</th><td>${esc(f.rmat || '')}</td><th>관경</th><td>${mmv(f.rdia)}</td></tr>
                    <tr><th>누수부위</th><td>${esc(f.part || '')}</td><th>누수원인</th><td>${esc(f.cause || '')}</td><th>수리내용</th><td class="wrap">${esc(f.rmethod || '')}</td></tr>
                </tbody></table>
                <div class="lk-bar">《 현 장 사 진 》</div>
                <div class="lk-ph2 lk-big">${ph('a', 0)}${ph('a', 1)}</div>
                <div class="lk-bar s">《 현 장 사 진 》</div>
                <div class="lk-ph2">${ph('a', 2)}${ph('a', 3)}</div>
                <div class="lk-bar s">비 고</div>
                <div class="lk-memo">${esc(f.rnote || '')}</div>
            </div>
        </div></div>`;
    }
    const LK_CSS = `
        .lk-page{width:297mm;height:210mm;box-sizing:border-box;padding:10mm;background:#fff;color:#000;font-family:'Malgun Gothic','맑은 고딕',sans-serif;overflow:hidden}
        .lk-box{display:flex;height:190mm;border:2px solid #000;box-sizing:border-box}
        .lk-half{flex:1 1 50%;display:flex;flex-direction:column;min-width:0}
        .lk-l{border-right:2px solid #000}
        .lk-t{height:14mm;flex:none;display:flex;align-items:center;justify-content:center;font-size:19pt;font-weight:500;letter-spacing:2px;border-bottom:1.5px solid #000}
        .lk-info{border-collapse:collapse;width:100%;table-layout:fixed;font-size:8.6pt;flex:none}
        .lk-info th,.lk-info td{border:1px solid #777;height:6.5mm;padding:0 2px;text-align:center;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:#000}
        .lk-info.r th,.lk-info.r td{height:13mm}
        .lk-info td.wrap{white-space:normal;line-height:1.2;font-size:8pt}
        .lk-info th{background:#E5E7EB;font-weight:700}
        .lk-info tr:first-child th,.lk-info tr:first-child td{border-top:0}
        .lk-info th:first-child{border-left:0}.lk-info td:last-child{border-right:0}
        .lk-bar{height:7mm;flex:none;display:flex;align-items:center;justify-content:center;background:#F1F1F1;border-top:1.5px solid #000;border-bottom:1px solid #777;font-size:8.5pt;font-weight:700;letter-spacing:1px}
        .lk-bar.s{height:5mm;font-size:8pt}
        .lk-ph{flex:1 1 0;min-width:0;overflow:hidden;background:#fff}
        .lk-ph img{width:100%;height:100%;object-fit:cover;display:block}
        .lk-big{height:62mm!important;flex:none}
        .lk-ph.lk-big{width:100%}
        .lk-ph2{display:flex;height:52mm;flex:none;gap:1mm;padding:0.6mm;box-sizing:border-box}
        .lk-ph2.lk-big{height:62mm}
        .lk-memo{flex:1 1 auto;min-height:0;padding:1.5mm 3mm;font-size:9pt;white-space:pre-wrap;overflow:hidden;border-top:0}
        .lk-st{font-size:11px}
        .lk-st th{white-space:nowrap;line-height:1.2;padding:2px 1px;letter-spacing:-0.2px}
        .lk-st tr.lk-h1 th{height:22px;font-size:12px;letter-spacing:1px}
        .lk-st tr.lk-h2 th{height:32px}
        .lk-st td{padding:2px 2px}
        .lk-st th.lk-rep-h{background:#DDE7F3}
        .lk-st tr.st-false td{color:#94A3B8}
        .lk-org{display:flex;justify-content:space-between;align-items:flex-end;gap:10px}
        .lk-cond-lbl{color:#B91C1C;text-align:left}
        .lk-tally{width:194mm;margin:0 auto;padding:0}
        .lk-tally .bv-sum-title{margin:0 0 3mm}
        .lk-tally-sub{display:flex;justify-content:space-between;font-size:8.5pt;font-weight:700;margin-bottom:1.5mm}
        .lk-tally-cols{display:flex;gap:4mm;align-items:flex-start}
        .lk-tt{width:auto;flex:1 1 0;font-size:8.5pt}
        .lk-tt th{height:6mm;padding:0 1px;font-size:8.5pt}
        .lk-tt td{height:var(--lk-rh,5mm);padding:0 2px;line-height:1}
        .lk-tt td.b{font-weight:700;color:#000}
        .lk-tt td.t{font-weight:700;color:#000;background:#F8FAFC}
        .lk-tt tr.z td{color:#9CA3AF}
        .lk-tt tr.z td.b{color:#374151;font-weight:400}`;
    function ensureLkCss() {
        if ($('lkFormCss')) return;
        const st = document.createElement('style');
        st.id = 'lkFormCss';
        st.textContent = LK_CSS;
        document.head.appendChild(st);
    }
    // 사진 + 누수위치도(없으면 그때 그림)
    async function photosWithGis(r, K, px) {
        const P = await photosOf(r, px);
        if (P.b && P.b[0]) return P;
        const u = r.g ? await gisSnapshot(r.g, K.gisOpt) : null;
        return u ? { ...P, b: [u] } : P;
    }
    let lkObs = null;
    function lkFill(root) {
        if (lkObs) { lkObs.disconnect(); lkObs = null; }
        const run = (el) => {
            const r = recById(el.dataset.id);
            if (!r) return;
            photosWithGis(r, KINDS.leak).then(P => {
                el.querySelectorAll('.lk-ph[data-ph]').forEach(d => fillPh(d, P));
            });
        };
        const els = root.querySelectorAll('.lk-page[data-id]');
        if (!('IntersectionObserver' in window)) { els.forEach(run); return; }
        lkObs = new IntersectionObserver(ents => ents.forEach(en => { if (en.isIntersecting) { lkObs.unobserve(en.target); run(en.target); } }), { root: $('nmReportBody'), rootMargin: '700px 0px' });
        els.forEach(el => lkObs.observe(el));
    }
    // 인쇄: 총괄조서 A4 가로(목록) / 대장 A4 가로 한 건씩
    async function printLk(type, y, title, onlyIds) {
        const all = lkList(y);
        if (type === 'tally') {
            // 블록별 누계: A4 세로 한 장
            printDoc(title, lkTallyHtml(all, false), BV_CSS + LK_CSS + `
                @page{size:A4 portrait;margin:8mm}
                html,body{margin:0}
                .np{display:none!important}
                .lk-tally{width:194mm;margin:0;page-break-inside:avoid}
                .bv-sum-title{font-size:17pt;margin:0 0 2.5mm}
                .bv-st tr.on td{background:none}`);
            return;
        }
        if (type === 'summary') {
            printDoc(title, lkSummaryHtml(all, all, false), BV_CSS + LK_CSS + `
                @page{size:A4 landscape;margin:8mm}
                .np{display:none!important}
                .bv-sum{padding:0}
                .bv-sum-title{font-size:17pt;margin:0 0 1mm}
                .bv-org{font-size:8.5pt;margin-bottom:1mm}
                .bv-st thead{display:table-header-group}
                .bv-st tr{page-break-inside:avoid}
                .lk-st{font-size:7.6pt}
                .lk-st th{font-size:7.6pt;padding:0.3mm 0.2mm}
                .lk-st tr.lk-h1 th{height:6mm;font-size:9pt}
                .lk-st tr.lk-h2 th{height:8.5mm}
                .lk-st td{height:5.6mm;padding:0 0.6mm}
                .bv-st tr.on td{background:none}`);
            return;
        }
        const st = reportState;
        const list = onlyIds ? all.filter(r => onlyIds.includes(r.id)) : st && st.k === 'leak' && st.one ? all.filter(r => r.id === st.one) : ledgerView('leak', y, true).show;
        if (!list.length && all.length) { alert('출력할 항목이 없습니다. 출력 번호·고른 항목을 확인하세요.'); return; }
        const btn = $('nmRepPrint'), old = btn ? btn.innerHTML : '';
        const photos = new Map();
        if (!await nasGate('leak', list)) return;
        if (btn) btn.disabled = true;
        await runPool(list.map(r => async () => { photos.set(r.id, await photosWithGis(r, KINDS.leak, printPx(list.length))); }), 4, (d, n) => { if (printSay) printSay(d, n); if (btn && n > 3) btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span> 준비 ${d}/${n}</span>`; });
        if (btn) { btn.disabled = false; btn.innerHTML = old; }
        const html = list.length ? list.map(r => lkSheet(r, all, photos.get(r.id))).join('') : lkSheet({ id: '', f: {} }, all, null);
        printDoc(title, html, LK_CSS + `
            @page{size:A4 landscape;margin:0}
            .np{display:none!important}
            .lk-page{page-break-after:always}
            .lk-page:last-child{page-break-after:auto}`);
    }
    function exportLkXlsx(y, title) {
        const all = lkList(y);
        const v = ledgerView('leak', y, true), list = reportState && reportState.type === 'ledger' ? v.show : all;
        const aoa = [['김해시 누수탐사 적출조서', '', '', '', '', '', '', '', '', '', '', '', '', '누수복구 내역'], LK_HEAD, ...list.map(r => lkRow(r, all))];
        const ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 12 } }, { s: { r: 0, c: 13 }, e: { r: 0, c: 19 } }];
        ws['!cols'] = LK_COLW.map(w => ({ wch: Math.round(w * 2.4) }));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'LIST');
        const stl = LK_TOT(), cnt = (arr, k) => arr.filter(r => stKey('leak', r) === k).length;
        const blk = [['블록', '합계', ...stl.map(s => s.n)], ...lkTallyRows(list).map(({ b, arr }) => [b, arr.length, ...stl.map(s => cnt(arr, s.k))]), ['합계', list.length, ...stl.map(s => cnt(list, s.k))]];
        const ws2 = XLSX.utils.aoa_to_sheet(blk);
        ws2['!cols'] = [{ wch: 14 }, ...stl.map(() => ({ wch: 8 })), { wch: 8 }];
        XLSX.utils.book_append_sheet(wb, ws2, '누계');
        XLSX.writeFile(wb, `${title.replace(/[\\/:*?"<>|]/g, '')}_${today()}.xlsx`);
    }

    function tableHtml(head, rows, opts) {
        const fmt = (v) => (typeof v === 'number' ? numFmt(v, 2) : esc(v));
        const pick = !!(opts && opts.pick && opts.keys);
        const picked = (reportState && reportState.picked) || new Set();
        return `<table class="nm-tbl ${opts && opts.small ? 'small' : ''}"><thead><tr>${pick ? '<th class="np nm-pick-h" title="고른 항목만 대장으로">선택</th>' : ''}${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>
            <tbody>${rows.map((r, i) => {
                const total = opts && opts.totalRow && i === rows.length - 1;
                const id = opts && opts.ids ? opts.ids[i] : '';
                const blk = !total && opts && opts.blockCol !== undefined && r[opts.blockCol] && !String(r[opts.blockCol]).startsWith('(') ? r[opts.blockCol] : '';
                const key = pick ? opts.keys[i] : null;
                const pc = pick ? `<td class="np nm-pick">${key ? `<input type="checkbox" data-pick="${esc(key)}" ${picked.has(key) ? 'checked' : ''} title="고르기 (여러 개 고른 뒤 [선택 항목 대장])">${blk ? `<button type="button" class="nm-loc" data-loc="${esc(blk)}" title="지도에서 이 블록 보기"><i class="fa-solid fa-location-crosshairs"></i></button>` : ''}` : ''}</td>` : '';
                return `<tr class="${total ? 'total' : ''} ${id && id === reportSel ? 'on' : ''} ${key ? 'nm-keyrow' : ''}" ${id ? `data-id="${esc(id)}"` : ''} ${blk && !pick ? `data-blk="${esc(blk)}"` : ''} ${key ? `data-key="${esc(key)}"` : ''}>${pc}${r.map(c => `<td>${fmt(c)}</td>`).join('')}</tr>`;
            }).join('')}</tbody></table>`;
    }
    // 대장 출력 번호: '1-10, 15, 20~25' → Set (비우면 null = 모두)
    function parseRange(str, max) {
        const t = String(str || '').trim();
        if (!t) return null;
        const out = new Set();
        t.split(/[,\s]+/).forEach(part => {
            const m = part.match(/^(\d+)\s*[-~]\s*(\d+)$/);
            if (m) { let a = +m[1], b = +m[2]; if (a > b) [a, b] = [b, a]; for (let n = Math.max(1, a); n <= Math.min(max, b); n++) out.add(n); }
            else if (/^\d+$/.test(part)) { const n = +part; if (n >= 1 && n <= max) out.add(n); }
        });
        return out;
    }
    // 총괄조서 줄 키에 맞는 기록 (st:상태 / blk:블록 / f:항목:값 / id:기록)
    function matchKey(k, r, key) {
        const f = r.f || {};
        if (key.startsWith('id:')) return r.id === key.slice(3);
        if (key.startsWith('st:')) return stKey(k, r) === key.slice(3);
        if (key.startsWith('blk:')) return (k === 'leak' ? lkBlk(f.blk) : (f.blk || '(블록 없음)')) === key.slice(4);
        if (key.startsWith('f:')) { const i = key.indexOf(':', 2), fk = key.slice(2, i), v = key.slice(i + 1); return (f[fk] || '(미입력)') === v; }
        return false;
    }
    function keyLabel(k, key) {
        if (key.startsWith('id:')) {
            const r = recById(key.slice(3));
            if (r && k === 'leak') { const all = lkList((reportState && reportState.y) || 'all'); const rr = all.find(x => x.id === r.id); return `${rr ? numOf(k, rr, all) : ''}번 ${(r.f || {}).blk || ''} ${shortAddr((r.f || {}).addr)}`.trim(); }
            if (r && k === 'bvalve') { const ix = bvIndex((reportState && reportState.y) || 'all'); return `${ix.seq.get(r.id) || ''}번 ${(r.f || {}).blk || ''} ${vNo(ix.sub.get(r.id) || 0)}`; }
            return r ? r.no || '' : '';
        }
        if (key.startsWith('st:')) return statusOf(k, key.slice(3)).n;
        if (key.startsWith('blk:')) return key.slice(4);
        if (key.startsWith('f:')) { const i = key.indexOf(':', 2), fd = KINDS[k].fields.find(x => x.k === key.slice(2, i)); return `${fd ? fd.l : ''} ${key.slice(i + 1)}`; }
        return key;
    }
    // 대장 기록: 전체(번호 = 전체 순서) → 조서에서 고른 것만(filter) → 출력 번호(range)
    function ledgerAll(k, y) {
        if (k === 'aging') return aging.results;
        if (k === 'unused' || k === 'netfix') return unusedList(y, k);
        if (k === 'bvalve') return bvIndex(y).all;
        if (k === 'leak') return lkList(y);
        return buildLedger(k, y).list;
    }
    function ledgerView(k, y, forPrint) {
        const all = ledgerAll(k, y);
        const fl = reportState && reportState.k === k && reportState.filter;
        let show = fl ? all.filter(r => fl.ids.includes(r.id)) : all;
        const maxNo = k === 'leak' ? all.reduce((mx, r) => Math.max(mx, numOf(k, r, all)), all.length) : all.length;
        const rg = forPrint && reportState ? parseRange(reportState.range, maxNo) : null;
        if (rg) show = show.filter(r => rg.has(numOf(k, r, all)));
        return { all, show };
    }

    // ───────────────────────── 조서·대장 창: 관망도 지도 위 큰 창 (지도는 그대로 움직일 수 있음) ─────────────────────────
    let reportState = null; // { type, k, y }
    let reportSel = null;
    const LS_REP_GEO = 'net_manage_report_geo_v1'; // 창 위치·크기 {l,t,w,h} (지도 영역 기준 px)
    function layerName(k) { return k === 'aging' ? '노후관선정' : KINDS[k].name; }
    function layerColor(k) { return k === 'aging' ? '#F59E0B' : KINDS[k].color; }
    function reportHost() {
        const mapEl = $('map');
        return (mapEl && mapEl.parentElement) || document.body;
    }
    // 조서·대장 창 자리 (4.현장조사 조서 창 js/surveyReport.js 와 함께 씀)
    function reportEl() {
        let el = $('nmReport');
        if (!el) {
            el = document.createElement('div');
            el.id = 'nmReport';
            el.className = 'nm-report-dock';
            reportHost().appendChild(el);
            if (window.L) { L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el); }
            try { const g = JSON.parse(localStorage.getItem(LS_REP_GEO) || 'null'); if (g && g.w > 200) applyGeo(el, g); } catch (e) {}
        }
        return el;
    }
    function openReport(type, k, y) {
        k = k || activeLayer || kind || 'leak';
        const isAging = k === 'aging';
        const isUs = k === 'unused' || k === 'netfix';   // 불용관·관망도보완 = 같은 양식 틀 (US_FORM)
        const isBv = k === 'bvalve';
        const isLk = k === 'leak';
        const custom = isUs || isBv || isLk;   // 실제 양식(제목·머리 포함)을 그대로 보여 주는 레이어
        if (type === 'tally' && !isLk) type = 'summary';   // 블록별 누계는 누수관리만
        // 불용관은 총괄조서 대신 건별 조서(sheet)
        if (type === 'sheet') type = isUs ? 'ledger' : 'summary';   // 예전 불용관 'sheet'(건별) = 대장
        const ys = isAging ? [] : yearsOf(k);
        y = isAging ? 'all' : (y || (reportState && reportState.k === k && reportState.y) || 'all');
        const same = reportState && reportState.k === k && reportState.y === y;
        const keepOne = reportState && reportState.k === k ? reportState.one : null;
        if (!reportState || reportState.k !== k || (reportState.type !== type && !isUs)) reportSel = null;
        // filter = 조서에서 고른 항목만 대장에 / picked = 조서에서 체크한 항목 / range = 대장 출력 번호
        reportState = { type, k, y, one: keepOne || null, filter: same ? reportState.filter : null, picked: same && reportState.picked ? reportState.picked : new Set(), range: same ? reportState.range || '' : '' };
        const el = reportEl();
        el.classList.remove('min');
        const title = `${layerName(k)} ${type === 'tally' ? '블록별 누계' : type === 'summary' ? '총괄조서' : '대장'}${y !== 'all' ? ` (${y}년)` : ''}${isLk && lkCondLabel() ? ` [${lkCondLabel()}]` : ''}`;
        const lkRaw = isLk ? lkList(y, true) : null;
        const st = reportState;
        let body = '', empty = false, usAll = null, lv = null, bvIx = null, lkAll = null;
        const ledBar = (lvv) => `<div class="nm-led-bar np">
                ${st.filter ? `<span class="nm-filter-chip"><i class="fa-solid fa-filter"></i> 총괄조서에서 고른 항목만: <b>${esc(st.filter.label)}</b> · ${lvv.show.length}건 <button type="button" id="nmFilterClr" title="전체 대장 보기">✕ 전체 보기</button></span>` : ''}
                <label class="nm-range">출력 번호 <input type="text" id="nmRange" value="${esc(st.range)}" placeholder="예: 1-10, 15, 20~25 (비우면 전체)" autocomplete="off"></label>
                <span class="nm-range-info" id="nmRangeInfo"></span>
            </div>`;
        if (isLk && type === 'tally') {
            // 누수 블록별 누계 = 엑셀 '누계' 시트 (95개 블록, A4 세로 한 장)
            ensureBvCss(); ensureLkCss();
            lkAll = lkList(y);
            empty = !lkAll.length;
            body = lkCondHtml(lkRaw) + `<div class="nm-ledger-wrap bv-sum-wrap lk-tally-wrap">${lkTallyHtml(lkAll, true)}</div>`;
        } else if (isLk && type === 'summary') {
            // 누수 총괄조서 = LIST '김해시 누수탐사 적출조서' + 누수복구 내역
            ensureBvCss(); ensureLkCss();
            lkAll = lkList(y);
            empty = !lkAll.length;
            body = lkCondHtml(lkRaw) + `<div class="nm-ledger-wrap bv-sum-wrap lk-sum-wrap">${lkSummaryHtml(lkAll, lkAll, true)}</div>`;
        } else if (isLk) {
            // 누수 대장 = 건별 A4 가로 (누수탐사 보고서 | 누수복구 내역)
            ensureLkCss();
            lv = ledgerView(k, y, false);
            lkAll = lv.all;
            empty = !lkAll.length;
            if (st.one && !lkAll.some(r => r.id === st.one)) st.one = null;
            const show = st.one ? lkAll.filter(r => r.id === st.one) : lv.show;
            body = lkCondHtml(lkRaw) + (empty ? '' : ledBar(lv)) + `<div class="lk-pages">${empty ? lkSheet({ id: '', f: {} }, [], null) : show.map(r => lkSheet(r, lkAll, cachedP(r))).join('')}</div>`;
        } else if (isBv && type === 'summary') {
            // 경계밸브 총괄조서 = 블록별 현황 + 전체 목록(밸브 관리번호·번호)
            ensureBvCss();
            bvIx = bvIndex(y);
            empty = !bvIx.all.length;
            body = `<div class="nm-ledger-wrap bv-sum-wrap">${bvSummaryHtml(bvIx, true)}</div>`;
        } else if (isBv) {
            // 경계밸브 대장 = 블록마다 현황표+위치도 한 장 → 2개소씩
            ensureBvCss();
            bvIx = bvIndex(y);
            lv = ledgerView(k, y, false);
            empty = !bvIx.all.length;
            if (st.one && !bvIx.groups.some(g => g.blk === st.one)) st.one = null;
            body = (empty ? '' : ledBar(lv)) + `<div class="bv-pages">${bvPagesHtml(bvSelection(bvIx, y, false), bvIx, null, null)}</div>`;
        } else if (isUs && type === 'summary') {
            // 불용관 총괄조서 = 전체 내역 목록 '불용관정비LIST' (줄 옆 체크 칸은 화면에서만)
            ensureUsCss();
            usAll = unusedList(y, k);
            empty = !usAll.length;
            const rows = usAll.map((r, i) => usRow(r, i, k));
            body = `<div class="nm-ledger-wrap us-pickable">${usLedgerPage(usForm(k).list, usLedgerTable(rows, usAll.map(r => r.id), Math.max(0, (empty ? 20 : 0) - rows.length), true, k))}</div>`;
        } else if (isUs) {
            // 불용관 대장 = 건별 상세 '불용관 정비대상 LIST' (사진 포함)
            ensureUsCss();
            lv = ledgerView(k, y, false);
            usAll = lv.all;
            empty = !usAll.length;
            if (st.one && !usAll.some(r => r.id === st.one)) st.one = null;
            if (empty) body = `<div class="us-sheets"><div class="us-wrap">${usSheet({ id: '', f: {} }, '', null, k)}</div></div>`;
            else {
                const show = st.one ? usAll.filter(r => r.id === st.one) : lv.show;
                body = ledBar(lv) + `<div class="us-sheets">${show.map(r => `<div class="us-wrap" data-id="${esc(r.id)}"><div class="us-sheet-bar np"><b>${usAll.indexOf(r) + 1}. ${esc(r.no || '')}</b><span>${esc(statusOf(k, stKey(k, r)).n)}</span></div>
                    ${usSheet(r, usAll.indexOf(r) + 1, cachedP(r), k)}</div>`).join('')}</div>`;
            }
        } else if (type === 'ledger') {
            lv = ledgerView(k, y, false);
            empty = !lv.all.length;
            const l = isAging ? buildAgingLedger() : buildLedger(k, y);
            const rows = lv.show.map(r => l.rows[lv.all.indexOf(r)]);
            const blank = empty ? Array.from({ length: 10 }, () => l.head.map(() => '')) : [];
            body = ledBar(lv) + `<div class="nm-ledger-wrap">${tableHtml(l.head, rows.concat(blank), { ids: lv.show.map(r => r.id) })}</div>`;
        } else {
            const s = isAging ? buildAgingSummary() : buildSummary(k, y);
            empty = !s.list.length;
            body = (isAging && empty) ? '<div class="nm-empty">노후관선정 결과가 없습니다. 레이어 창에서 블록을 골라 [▶] 또는 [전체 자동 선정]을 먼저 실행하세요.</div>'
                : s.tables.map(t => `<h4>${esc(t.title)}</h4>${tableHtml(t.head, t.rows, { ...t, pick: !isAging, blockCol: t.blockCol !== undefined ? t.blockCol : (/블록별/.test(t.title) ? 0 : undefined) })}`).join('');
        }
        if (type === 'ledger') body = nasBar(k) + body;
        const pickN = st.picked.size;
        const canPick = !isAging && type !== 'ledger';
        const layerOpts = [...Object.keys(KINDS), 'aging'].map(x => `<option value="${x}" ${x === k ? 'selected' : ''}>${layerName(x)}</option>`).join('');
        const emptyNote = empty && !(isAging && type !== 'ledger') ? `<div class="nm-empty-note np"><i class="fa-solid fa-circle-info"></i> ${isLk && lkRaw.length ? '고른 조건에 맞는 기록이 없어 빈 양식을 보여 줍니다. 위 조건을 바꿔 보세요.' : '아직 기록이 없어 빈 양식을 보여 줍니다. 인쇄·PDF 로 빈 양식을 뽑을 수 있습니다.'}</div>` : '';
        const help = type === 'ledger'
            ? (isLk ? '한 건에 A4 가로 한 장 (누수탐사 보고서 | 누수복구 내역) · 누르면 지도에서 위치 (두 번 누르면 입력창) · 누수위치도는 비어 있으면 자동으로 그림 · 출력 번호(탐사번호)를 적으면 그 번호만'
                : isBv ? '블록마다 현황표·위치도 한 장 → 한 장에 2개소씩 · 표 줄·대장을 누르면 지도에서 위치 (두 번 누르면 입력창) · 위치도는 비어 있으면 자동으로 그림 · 출력 번호(총괄 번호)를 적으면 그 번호만'
                : isUs ? '건별 상세(A4 한 장씩) · 누르면 지도에서 위치 (두 번 누르면 입력창) · 출력 번호를 적으면 그 번호만 인쇄·PDF·엑셀' : '줄을 누르면 지도에서 위치를 보여 줍니다 (두 번 누르면 입력창) · 출력 번호를 적으면 그 번호만 인쇄·PDF·엑셀')
            : isLk && type === 'tally' ? '엑셀 누계 시트와 같은 95개 블록 (A4 세로 한 장으로 인쇄) · 블록 줄을 누르면 그 블록 대장 · 체크한 뒤 [선택 항목 대장]/[선택 항목 출력] · 과녁 단추 = 지도에서 블록 보기'
            : isLk ? '줄을 누르면 그 건의 대장 · 왼쪽 칸을 체크한 뒤 [선택 항목 대장] 또는 [선택 항목 출력] (체크 칸은 인쇄되지 않음) · 과녁 단추 = 지도에서 보기 · A4 가로로 인쇄'
            : isBv ? '블록 줄을 누르면 그 블록 대장, 밸브 줄을 누르면 그 밸브 대장 · 왼쪽 칸을 체크한 뒤 [선택 항목 대장] 또는 [선택 항목 출력] (체크 칸은 인쇄되지 않음) · 과녁 단추 = 지도에서 보기'
            : isUs ? '줄을 누르면 그 건의 대장 · 왼쪽 칸을 체크한 뒤 [선택 항목 대장] 또는 [선택 항목 출력] (체크 칸은 인쇄되지 않음) · 과녁 단추 = 지도에서 보기'
                : isAging ? '블록 줄을 누르면 그 블록을 보여 줍니다'
                    : '줄을 누르면 그 항목만 대장으로 · 여러 줄을 체크한 뒤 [선택 항목 대장] · 블록의 과녁 단추 = 지도에서 보기';
        el.innerHTML = `
            ${['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map(d => `<div class="nm-rs nm-rs-${d}" data-rs="${d}"></div>`).join('')}
            <div class="nm-report-head">
                <b><i class="fa-solid ${type === 'ledger' ? 'fa-book' : 'fa-table-list'}" style="color:${layerColor(k)}"></i> ${esc(title)}</b>
                <div class="nm-report-tools">
                    <div class="nm-seg">${isLk ? `<button type="button" class="${type === 'tally' ? 'on' : ''}" data-type="tally">블록별 누계</button>` : ''}<button type="button" class="${type === 'summary' ? 'on' : ''}" data-type="summary">총괄조서</button><button type="button" class="${type === 'ledger' ? 'on' : ''}" data-type="ledger">대장</button></div>
                    ${canPick ? `<button type="button" class="svm-btn nm-pick-go" id="nmPickGo" ${pickN ? '' : 'disabled'} title="체크한 항목만 대장으로"><i class="fa-solid fa-filter"></i><span> 선택 항목 대장${pickN ? ` (${pickN})` : ''}</span></button>${custom ? `<button type="button" class="svm-btn" id="nmPickPrint" ${pickN ? '' : 'disabled'} title="체크한 항목의 대장(건별 상세)을 바로 인쇄·PDF"><i class="fa-solid fa-print"></i><span> 선택 항목 출력</span></button>` : ''}${pickN ? '<button type="button" class="svm-x" id="nmPickClr" title="선택 해제">✕</button>' : ''}` : ''}
                    ${isBv && type === 'ledger' && bvIx.groups.length ? `<select class="svm-input nm-kindsel" id="nmSheetOne" title="대장을 볼 블록"><option value="">전체 ${bvIx.groups.length}개 블록 · ${bvIx.all.length}개소</option>${bvIx.groups.map(g => `<option value="${esc(g.blk)}" ${g.blk === st.one ? 'selected' : ''}>${esc(g.blk)} (${g.items.length})</option>`).join('')}</select>` : ''}
                    ${isLk && type === 'ledger' && lkAll.length ? `<select class="svm-input nm-kindsel" id="nmSheetOne" title="대장을 볼 기록"><option value="">전체 ${lkAll.length}건</option>${lkAll.map(r => `<option value="${esc(r.id)}" ${r.id === st.one ? 'selected' : ''}>${numOf('leak', r, lkAll)}. ${esc((r.f || {}).blk || '')} ${esc(shortAddr((r.f || {}).addr))}</option>`).join('')}</select>` : ''}
                    ${isUs && type === 'ledger' && usAll.length ? `<select class="svm-input nm-kindsel" id="nmSheetOne" title="대장을 볼 기록"><option value="">전체 ${usAll.length}건</option>${usAll.map((r, i) => `<option value="${esc(r.id)}" ${r.id === st.one ? 'selected' : ''}>${i + 1}. ${esc((r.f || {}).blk || '')} ${esc(shortAddr((r.f || {}).addr))}</option>`).join('')}</select>` : ''}
                    <select class="svm-input nm-kindsel" id="nmRepKind">${layerOpts}</select>
                    ${isAging ? '' : `<select class="svm-input nm-year" id="nmYear"><option value="all">전체 기간</option>${ys.map(v => `<option value="${v}" ${v === y ? 'selected' : ''}>${v}년</option>`).join('')}</select>`}
                    <button type="button" class="svm-btn" id="nmRepPrint" title="지금 보는 양식만 인쇄"><i class="fa-solid fa-print"></i><span> 인쇄</span></button>
                    <button type="button" class="svm-btn nm-print-all" id="nmRepAll" title="${esc(printTypesOf(k).map(t => PRINT_TYPE_NAME[t]).join(' · '))} 전부를 한 번에 인쇄 (인쇄 창에서 'PDF로 저장'하면 한 파일)"><i class="fa-solid fa-layer-group"></i><span> 전체 출력</span></button>
                    <button type="button" class="svm-btn" id="nmRepPdf" title="PDF 로 저장 (인쇄 창에서 'PDF로 저장')"><i class="fa-solid fa-file-pdf" style="color:#DC2626"></i><span> PDF</span></button>
                    <button type="button" class="svm-btn primary" id="nmRepXlsx" title="엑셀로 저장"><i class="fa-solid fa-file-excel"></i><span> 엑셀</span></button>
                    <button type="button" class="svm-x" id="nmRepMin" title="접기/펼치기"><i class="fa-solid fa-window-minimize"></i></button>
                    <button type="button" class="svm-x" id="nmRepClose" title="닫기"><i class="fa-solid fa-xmark"></i></button>
                </div>
            </div>
            <div class="nm-pdf-tip" id="nmPdfTip" style="display:none;"><i class="fa-solid fa-file-pdf"></i> 인쇄 창의 <b>대상(프린터)</b>에서 <b>'PDF로 저장'</b>을 고른 뒤 [저장]을 누르세요.</div>
            <div class="nm-report-body ${custom ? 'us-body' : ''}" id="nmReportBody">
                ${custom ? '' : `<div class="nm-report-title">${esc(title)}</div>`}
                <div class="nm-report-sub ${custom ? 'np' : ''}">${custom ? '' : `작성일 ${today()} · 김해시 상수도 관망관리 · 기본 양식(양식 확정 전)`}<span class="np">${custom ? '' : ' · '}${help}</span></div>
                ${emptyNote}
                ${body}
            </div>`;
        el.style.display = 'flex';
        $('nmRepClose').onclick = closeReport;
        $('nmRepMin').onclick = () => el.classList.toggle('min');
        el.querySelectorAll('[data-type]').forEach(b => b.onclick = () => openReport(b.dataset.type, k, y));
        const ysel = $('nmYear');
        if (ysel) ysel.onchange = (e) => openReport(type, k, e.target.value);
        $('nmRepKind').onchange = (e) => { setActiveLayer(e.target.value); openReport(type, e.target.value, 'all'); };
        const doPrint = () => (isLk ? printLk(type, y, title) : isBv ? printBv(type, y, title) : isUs ? printUnused(type, y, title, null, k) : printReport(title, type, k, y));
        $('nmRepPrint').onclick = doPrint;
        // 누수 조건(상태 × 담당 팀): 바꾸면 누계·총괄조서·대장·인쇄·엑셀이 모두 그 조건으로
        el.querySelectorAll('[data-lkc]').forEach(c => c.onchange = () => { const [g, v] = c.dataset.lkc.split(':'); lkCond[g][v] = c.checked; saveLkCond(); st.one = null; openReport(type, k, y); });
        const lcc = el.querySelector('[data-lkc-clr]');
        if (lcc) lcc.onclick = () => { lkCond.st = {}; lkCond.team = {}; saveLkCond(); openReport(type, k, y); };
        $('nmRepAll').onclick = async () => {
            const b = $('nmRepAll'), old = b.innerHTML;
            const tip = $('nmPdfTip');
            if (tip) { tip.style.display = 'flex'; clearTimeout(tip._t); tip._t = setTimeout(() => { tip.style.display = 'none'; }, 9000); }
            b.disabled = true; b.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i><span> 준비 중</span>';
            try { await printAll(k, y); } finally { if (b.isConnected) { b.disabled = false; b.innerHTML = old; } }
        };
        $('nmRepPdf').onclick = () => {
            const tip = $('nmPdfTip');
            if (tip) { tip.style.display = 'flex'; clearTimeout(tip._t); tip._t = setTimeout(() => { tip.style.display = 'none'; }, 9000); }
            setTimeout(doPrint, 350);
        };
        $('nmRepXlsx').onclick = () => { if (typeof XLSX === 'undefined') { alert('엑셀 도구를 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.'); return; } if (isLk) exportLkXlsx(y, title); else if (isBv) exportBvXlsx(y, title); else if (isUs) exportUnusedXlsx(y, title, k); else exportXlsx(type, k, y, title); };
        const one = $('nmSheetOne');
        if (one) one.onchange = () => { st.one = one.value || null; if (isBv) st.filter = null; else reportSel = st.one; openReport('ledger', k, y); };
        // ── 조서에서 고르기 → 대장
        const toLedger = (keys) => {
            const all = ledgerAll(k, y);
            const ids = all.filter(r => keys.some(key => matchKey(k, r, key))).map(r => r.id);
            const label = keys.map(key => keyLabel(k, key)).join(', ');
            st.filter = { label: label.length > 60 ? label.slice(0, 58) + '…' : label, ids };
            st.range = '';
            st.one = null;   // 대장 위 블록·건 선택보다 조서에서 고른 것이 먼저
            openReport('ledger', k, y);
        };
        el.querySelectorAll('input[data-pick]').forEach(c => {
            c.onclick = (e) => e.stopPropagation();
            c.onchange = () => {
                if (c.checked) st.picked.add(c.dataset.pick); else st.picked.delete(c.dataset.pick);
                const n = st.picked.size, go = $('nmPickGo'), pp = $('nmPickPrint');
                if (go) { go.disabled = !n; go.querySelector('span').textContent = ` 선택 항목 대장${n ? ` (${n})` : ''}`; }
                if (pp) pp.disabled = !n;
            };
        });
        const go = $('nmPickGo');
        if (go) go.onclick = () => { if (st.picked.size) toLedger([...st.picked]); };
        const pp = $('nmPickPrint');
        if (pp) pp.onclick = () => {
            const keys = [...st.picked];
            const ids = ledgerAll(k, y).filter(r => keys.some(key => matchKey(k, r, key))).map(r => r.id);
            if (!ids.length) return;
            const t = `${layerName(k)} 대장 (선택 ${ids.length}건)`;
            if (isLk) printLk('ledger', y, t, ids); else if (isBv) printBv('ledger', y, t, ids); else printUnused('ledger', y, t, ids, k);
        };
        el.querySelectorAll('[data-locid]').forEach(b => b.onclick = (e) => { e.stopPropagation(); reportSel = b.dataset.locid; el.querySelectorAll('tr.on').forEach(x => x.classList.remove('on')); const tr = b.closest('tr'); if (tr) tr.classList.add('on'); locateItem(k, b.dataset.locid); });
        el.querySelectorAll('.us-pickable tr[data-key]').forEach(tr => tr.ondblclick = () => openRecord(tr.dataset.key.slice(3), false));
        const pclr = $('nmPickClr');
        if (pclr) pclr.onclick = () => { st.picked.clear(); openReport(type, k, y); };
        el.querySelectorAll('tr[data-key]').forEach(tr => tr.onclick = (e) => {
            if (e.target.closest('input, button')) return;
            toLedger([tr.dataset.key]);
        });
        el.querySelectorAll('[data-loc]').forEach(b => b.onclick = (e) => { e.stopPropagation(); locateBlock(b.dataset.loc); });
        const fclr = $('nmFilterClr');
        if (fclr) fclr.onclick = () => { st.filter = null; openReport('ledger', k, y); };
        // ── 대장 출력 번호: 입력하면 바로 범위 밖 줄을 흐리게
        const rg = $('nmRange');
        if (rg) {
            const apply = () => {
                st.range = rg.value;
                const set = parseRange(st.range, lv.all.reduce((mx, r) => Math.max(mx, numOf(k, r, lv.all)), lv.all.length));
                let n = 0;
                el.querySelectorAll('.nm-report-body tr[data-id], .nm-report-body .us-wrap[data-id], .nm-report-body .bv-card[data-id], .nm-report-body .lk-page[data-id]').forEach(tr => {
                    const rec = lv.all.find(r => r.id === tr.dataset.id), no = rec ? numOf(k, rec, lv.all) : 0;
                    const out = !!set && !set.has(no);
                    tr.classList.toggle('out', out);
                    if (!out) n++;
                });
                const info = $('nmRangeInfo');
                if (info) info.textContent = set ? `출력 ${n}건${set.size && !n ? ' (번호를 확인하세요)' : ''}` : `출력 ${lv.show.length}건 (전체)`;
            };
            rg.oninput = apply;
            rg.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') doPrint(); };
            apply();
        }
        el.querySelectorAll('[data-nas-open]').forEach(b => b.onclick = async () => { if (NP().status(k) === 'none') NP().openSetup(); else if (NP().status(k) === 'error') { await NP().open(k); NP().openSetup(); } else await NP().open(k); });
        if (isLk && type === 'ledger') {
            lkFill(el);
            el.querySelectorAll('.lk-page[data-id]').forEach(pg => {
                pg.onclick = () => { reportSel = pg.dataset.id; el.querySelectorAll('.lk-page.on').forEach(x => x.classList.remove('on')); pg.classList.add('on'); locateItem(k, pg.dataset.id); };
                pg.ondblclick = () => openRecord(pg.dataset.id, false);
                if (pg.dataset.id === reportSel) pg.classList.add('on');
            });
        }
        if ((isBv || isLk) && type === 'summary') el.querySelectorAll('.bv-sum tr[data-key^="id:"]').forEach(tr => tr.ondblclick = () => openRecord(tr.dataset.key.slice(3), false));
        if (isBv && type === 'ledger') {
            bvFill(el, bvIx);
            const pick = (id, node) => { reportSel = id; el.querySelectorAll('.bv-card.on, .bv-tbl tr.on').forEach(x => x.classList.remove('on')); if (node) node.classList.add('on'); locateItem(k, id); };
            el.querySelectorAll('.bv-card[data-id]').forEach(c => { c.onclick = () => pick(c.dataset.id, c); c.ondblclick = () => openRecord(c.dataset.id, false); if (c.dataset.id === reportSel) c.classList.add('on'); });
            el.querySelectorAll('.bv-tbl tr[data-bid]').forEach(tr => { tr.onclick = () => pick(tr.dataset.bid, tr); tr.ondblclick = () => openRecord(tr.dataset.bid, false); });
            el.querySelectorAll('.bv-map[data-blkmap]').forEach(mp => mp.onclick = () => { const g = bvIx.groups.find(x => x.blk === mp.dataset.blkmap); if (g && g.block) locateBlock(g.block.name); });
        }
        if (isUs && type === 'ledger') {
            fillSheetPhotos(el, k);
            el.querySelectorAll('.us-sheet[data-id]').forEach(sh => {
                if (!sh.dataset.id) return;
                sh.onclick = () => { reportSel = sh.dataset.id; el.querySelectorAll('.us-sheet.on').forEach(x => x.classList.remove('on')); sh.classList.add('on'); locateItem(k, sh.dataset.id); };
                sh.ondblclick = () => openRecord(sh.dataset.id, false);
                if (sh.dataset.id === reportSel) sh.classList.add('on');
            });
        }
        el.querySelectorAll('tr[data-id]').forEach(tr => {
            tr.onclick = () => {
                reportSel = tr.dataset.id;
                if (isUs) st.one = tr.dataset.id;
                el.querySelectorAll('tr.on').forEach(x => x.classList.remove('on'));
                tr.classList.add('on');
                locateItem(k, tr.dataset.id);
            };
            tr.ondblclick = () => {
                if (isAging) { const a = aging.results.find(x => x.id === tr.dataset.id); if (a) openAgingItem(a, false); }
                else openRecord(tr.dataset.id, false);
            };
        });
        el.querySelectorAll('tr[data-blk]').forEach(tr => tr.onclick = () => {
            el.querySelectorAll('tr.on').forEach(x => x.classList.remove('on'));
            tr.classList.add('on');
            locateBlock(tr.dataset.blk);
        });
        initWindow(el);
        if (el.dataset.geo === '1') applyGeo(el, readGeo(el)); // 화면 크기가 바뀌었으면 안쪽으로 당김
    }
    function closeReport() {
        const el = $('nmReport');
        if (el) el.style.display = 'none';
    }
    // ───── 창 끌어서 옮기기·크기 조절 (마우스·손가락) ─────
    function readGeo(el) { return { l: el.offsetLeft, t: el.offsetTop, w: el.offsetWidth, h: el.classList.contains('min') ? (parseFloat(el.dataset.h) || 300) : el.offsetHeight }; }
    function applyGeo(el, g) {
        const host = el.parentElement;
        const W = host ? host.clientWidth : window.innerWidth, H = host ? host.clientHeight : window.innerHeight;
        const w = Math.max(280, Math.min(g.w, W - 8)), h = Math.max(140, Math.min(g.h, H - 8));
        const l = Math.max(-w + 120, Math.min(g.l, W - 120));   // 머리 일부(120px)는 항상 보이게
        const t = Math.max(0, Math.min(g.t, H - 44));
        Object.assign(el.style, { left: l + 'px', top: t + 'px', width: w + 'px', height: h + 'px', right: 'auto', bottom: 'auto' });
        el.dataset.h = String(h);
        el.dataset.geo = '1';
    }
    function saveGeo(el) { try { localStorage.setItem(LS_REP_GEO, JSON.stringify(readGeo(el))); } catch (e) {} }
    function initWindow(el) {
        const head = el.querySelector('.nm-report-head');
        // 머리(제목줄) 끌기 → 이동. 단추·선택칸을 누를 때는 끌지 않음
        if (head) head.onpointerdown = (e) => {
            if (e.button && e.button !== 0) return;
            if (e.target.closest('button, select, input, a, .nm-seg')) return;
            e.preventDefault();
            const g0 = readGeo(el), x0 = e.clientX, y0 = e.clientY;
            applyGeo(el, g0);
            el.classList.add('dragging');
            try { head.setPointerCapture(e.pointerId); } catch (er) {}
            head.onpointermove = (ev) => applyGeo(el, { ...g0, l: g0.l + ev.clientX - x0, t: g0.t + ev.clientY - y0 });
            head.onpointerup = head.onpointercancel = () => { head.onpointermove = null; el.classList.remove('dragging'); saveGeo(el); };
        };
        // 가장자리·모서리 끌기 → 크기 조절
        el.querySelectorAll('[data-rs]').forEach(hd => {
            hd.onpointerdown = (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (el.classList.contains('min')) el.classList.remove('min');
                const d = hd.dataset.rs, g0 = readGeo(el), x0 = e.clientX, y0 = e.clientY;
                applyGeo(el, g0);
                el.classList.add('dragging');
                try { hd.setPointerCapture(e.pointerId); } catch (er) {}
                hd.onpointermove = (ev) => {
                    const dx = ev.clientX - x0, dy = ev.clientY - y0;
                    const g = { ...g0 };
                    if (d.includes('e')) g.w = g0.w + dx;
                    if (d.includes('s')) g.h = g0.h + dy;
                    if (d.includes('w')) { g.w = Math.max(280, g0.w - dx); g.l = g0.l + (g0.w - g.w); }
                    if (d.includes('n')) { g.h = Math.max(140, g0.h - dy); g.t = g0.t + (g0.h - g.h); }
                    applyGeo(el, g);
                };
                hd.onpointerup = hd.onpointercancel = () => { hd.onpointermove = null; el.classList.remove('dragging'); saveGeo(el); };
            };
        });
        // 머리를 두 번 누르면 처음 자리(지도 아래쪽)로
        if (head) head.ondblclick = (e) => {
            if (e.target.closest('button, select, input')) return;
            ['left', 'top', 'width', 'height', 'right', 'bottom'].forEach(k => { el.style[k] = ''; });
            delete el.dataset.geo;
            try { localStorage.removeItem(LS_REP_GEO); } catch (er) {}
        };
    }
    // 창에 가려지지 않게: 지도에서 창이 차지하지 않은 가장 넓은 쪽에 대상이 오도록 맞춤
    function fitVisible(bounds, maxZoom) {
        const m = map();
        if (!m) return;
        const el = $('nmReport');
        let pTL = [40, 60], pBR = [40, 20];
        if (el && el.style.display !== 'none') {
            const mr = m.getContainer().getBoundingClientRect(), r = el.getBoundingClientRect();
            const free = { top: r.top - mr.top, bottom: mr.bottom - r.bottom, left: r.left - mr.left, right: mr.right - r.right };
            const best = Object.keys(free).sort((a, b) => free[b] - free[a])[0];
            const W = mr.width, H = mr.height;
            if (best === 'top') pBR = [40, Math.max(20, H - free.top + 16)];
            else if (best === 'bottom') pTL = [40, Math.max(60, H - free.bottom + 16)];
            else if (best === 'left') pBR = [Math.max(40, W - free.left + 16), 20];
            else pTL = [Math.max(40, W - free.right + 16), 60];
        }
        m.fitBounds(bounds, { paddingTopLeft: pTL, paddingBottomRight: pBR, maxZoom: maxZoom || 18, animate: true });
    }
    function locateItem(k, id) {
        let g = null;
        if (k === 'aging') {
            const a = aging.results.find(x => x.id === id);
            if (!a) return;
            aging.sel = id; drawAging(); renderPanel();
            g = { t: 'ln', c: a.item.coordinates || a.item.c };
        } else {
            const r = recById(id);
            if (!r || !r.g) { alert('위치가 없는 기록입니다. 상세창에서 [위치 지정]을 하세요.'); return; }
            if (!vis[k].on) { vis[k].on = true; saveVis(); }
            selectedId = id; drawMap(); renderPanel();
            g = r.g;
        }
        if (g.t === 'pt') fitVisible(L.latLngBounds([[g.lat - 0.0004, g.lng - 0.0005], [g.lat + 0.0004, g.lng + 0.0005]]), 18);
        else fitVisible(L.latLngBounds(g.c).pad(0.5), 19);
        setTimeout(() => flash(g), 450);
    }
    function locateBlock(name) {
        const le = window.LayerEdit;
        const b = le && le.blockByName(name);
        if (!b) return;
        fitVisible(L.latLngBounds(b.coordinates).pad(0.05), 17);
        setTimeout(() => flash({ t: 'pg', c: b.coordinates }), 450);
    }
    // 반짝임: 노란 고리·선이 3번 깜빡이고 사라짐 (SVG 로 그려 CSS 애니메이션)
    let flashGrp = null, flashTimer = null, svgR = null;
    function flash(g) {
        const mp = map();
        if (!mp || !g) return;
        if (!flashGrp) flashGrp = L.layerGroup().addTo(mp);
        if (!mp.hasLayer(flashGrp)) flashGrp.addTo(mp);
        if (!svgR) svgR = L.svg({ padding: 0.5 });
        flashGrp.clearLayers();
        clearTimeout(flashTimer);
        if (g.t === 'pt') {
            L.marker([g.lat, g.lng], { interactive: false, keyboard: false, zIndexOffset: 2000,
                icon: L.divIcon({ className: 'nm-flash-wrap', html: '<span class="nm-flash-ring"></span><span class="nm-flash-ring r2"></span>', iconSize: [60, 60], iconAnchor: [30, 30] }) }).addTo(flashGrp);
        } else {
            const opt = { renderer: svgR, interactive: false, className: 'nm-flash-line', color: '#FFEB00', weight: 14, opacity: 0.95, fill: g.t === 'pg', fillColor: '#FFEB00', fillOpacity: 0.15 };
            (g.t === 'pg' ? L.polygon(g.c, opt) : L.polyline(g.c, opt)).addTo(flashGrp);
        }
        flashTimer = setTimeout(() => flashGrp.clearLayers(), 3300);
    }
    function printReport(title, type, k, y) {
        const body = $('nmReportBody');
        if (!body) return;
        let html;
        if (type === 'ledger') {
            const v = ledgerView(k, y, true);
            const l = k === 'aging' ? buildAgingLedger() : buildLedger(k, y);
            const rows = v.show.map(r => l.rows[v.all.indexOf(r)]);
            const blank = v.all.length ? [] : Array.from({ length: 15 }, () => l.head.map(() => ''));
            html = `<div class="nm-report-title">${esc(title)}</div><div class="nm-report-sub">작성일 ${today()} · 김해시 상수도 관망관리${reportState && reportState.filter ? ` · ${esc(reportState.filter.label)}` : ''} · ${rows.length}건</div>${tableHtml(l.head, rows.concat(blank), {})}`;
        } else if (reportState && reportState.type === type && reportState.k === k && !printSink) html = body.innerHTML;
        else {
            const s = k === 'aging' ? buildAgingSummary() : buildSummary(k, y);
            html = `<div class="nm-report-title">${esc(title)}</div><div class="nm-report-sub">작성일 ${today()} · 김해시 상수도 관망관리</div>` + (s.list.length || k !== 'aging' ? s.tables.map(t => `<h4>${esc(t.title)}</h4>${tableHtml(t.head, t.rows, {})}`).join('') : '<p>노후관선정 결과가 없습니다.</p>');
        }
        // 새 창을 열지 않고 숨긴 틀(iframe)에서 인쇄 (인쇄 창에서 'PDF로 저장' 가능)
        printDoc(title, html, `
            body{font-family:'Malgun Gothic',sans-serif;margin:0;color:#000}
            .np{display:none!important}
            .nm-report-title{font-size:20px;font-weight:800;text-align:center;margin-bottom:4px}
            .nm-report-sub{font-size:11px;text-align:center;color:#444;margin-bottom:14px}
            h4{font-size:13px;margin:14px 0 6px}
            table{border-collapse:collapse;width:100%;font-size:11px;page-break-inside:auto}
            tr{page-break-inside:avoid}
            th,td{border:1px solid #333;padding:3px 5px;text-align:center;height:14px}
            th{background:#E5E7EB}
            tr.total td{font-weight:700;background:#F3F4F6}
            @page{size:A4 landscape;margin:12mm}`);
    }
    function exportXlsx(type, k, y, title) {
        if (typeof XLSX === 'undefined') { alert('엑셀 도구를 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.'); return; }
        const wb = XLSX.utils.book_new();
        const isAging = k === 'aging';
        if (type === 'summary') {
            const s = isAging ? buildAgingSummary() : buildSummary(k, y);
            const aoa = [[title], [`작성일 ${today()}`], []];
            s.tables.forEach(t => { aoa.push([t.title]); aoa.push(t.head); t.rows.forEach(r => aoa.push(r)); aoa.push([]); });
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '총괄조서');
        }
        const l = isAging ? buildAgingLedger() : buildLedger(k, y);
        const v = ledgerView(k, y, true);
        const ws = XLSX.utils.aoa_to_sheet([l.head, ...v.show.map(r => l.rows[v.all.indexOf(r)])]);
        ws['!cols'] = l.head.map(h => ({ wch: Math.max(8, String(h).length * 2 + 2) }));
        XLSX.utils.book_append_sheet(wb, ws, '대장');
        XLSX.writeFile(wb, `${title.replace(/[\\/:*?"<>|]/g, '')}_${today()}.xlsx`);
    }

    // ───────────────────────── 기존 엑셀 가져오기 ─────────────────────────
    // TM(동부원점 EPSG:5187 / 중부원점 EPSG:5186, GRS80) → 위경도
    // P(선택) = {lon0, lat0, k0, fe, fn, a, f} : .prj 에서 읽은 TM 변수 (UTM-K·중부원점 50만 등)
    function tmToWgs(x, y, lon0, P) {
        P = P || {};
        if (P.lon0 !== undefined && P.lon0 !== null) lon0 = P.lon0;
        const a = P.a || 6378137, f = P.f || 1 / 298.257222101, k0 = P.k0 || 1, FE = P.fe ?? 200000, FN = P.fn ?? 600000, lat0 = (P.lat0 ?? 38) * Math.PI / 180;
        const e2 = 2 * f - f * f, ep2 = e2 / (1 - e2);
        const M = (phi) => a * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256) * phi - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * phi) + (15 * e2 * e2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * phi) - (35 * e2 ** 3 / 3072) * Math.sin(6 * phi));
        const M1 = M(lat0) + (y - FN) / k0;
        const mu = M1 / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256));
        const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
        const phi1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
        const C1 = ep2 * Math.cos(phi1) ** 2, T1 = Math.tan(phi1) ** 2;
        const N1 = a / Math.sqrt(1 - e2 * Math.sin(phi1) ** 2), R1 = a * (1 - e2) / Math.pow(1 - e2 * Math.sin(phi1) ** 2, 1.5);
        const D = (x - FE) / (N1 * k0);
        const lat = phi1 - (N1 * Math.tan(phi1) / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24 + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
        const lon = lon0 * Math.PI / 180 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / Math.cos(phi1);
        return [lat * 180 / Math.PI, lon * 180 / Math.PI];
    }
    function normAddr(s) { return String(s || '').replace(/경상남도|경남|김해시/g, '').replace(/\s+/g, '').replace(/[()]/g, ''); }
    let addrIndex = null;
    document.addEventListener('billing-layer-changed', () => { addrIndex = null; });   // 1.부과량검토에서 수용가 레이어를 바꾸면 다시 색인
    function addrLookup(s) {
        const m = mm();
        if (!addrIndex) {
            addrIndex = new Map();
            ((m && m.gisData && m.gisData.billingConsumers) || []).forEach(c => {
                if (c._g === 3) return;   // 김해시청에 임시로 모아 둔 수용가
                [c.addr, c.oaddr].forEach(a => { const k = normAddr(a); if (k && !addrIndex.has(k)) addrIndex.set(k, c); });
            });
        }
        const k = normAddr(s);
        if (!k) return null;
        return addrIndex.get(k) || null;
    }
    let ftrIndex = null;
    async function ftrLookup(code) {
        const FE = window.FacilityEditor, m = mm();
        if (!ftrIndex) {
            ftrIndex = new Map();
            if (FE && FE.loadAttrs) { try { await FE.loadAttrs(); } catch (e) {} }
            ['pipesLm', 'pipesLm2', 'servicePipes', 'valves'].forEach(key => ((m && m.gisData && m.gisData[key]) || []).forEach(it => {
                const at = FE ? FE.attrsOf(it) : {};
                if (at && at.ftr) { const k = String(Math.round(Number(at.ftr))); if (!ftrIndex.has(k)) ftrIndex.set(k, it); }
            }));
        }
        const k = String(code || '').replace(/[^0-9]/g, '').replace(/^0+/, '');
        return k ? ftrIndex.get(k) || null : null;
    }
    function guessCol(headers, fd) {
        // 0) 이 프로그램에서 내보낸 SHP: 필드 이름 = 항목 키 대문자 10자 (DATE·ADDR·GMAT …)
        if (fd.shp) { const j = headers.findIndex(h => String(h).trim() === fd.shp); if (j >= 0) return j; }   // 한글 SHP 필드 이름 (2026-12-08)
        const fn0 = fieldName(fd), i0 = headers.findIndex(h => String(h).trim().toUpperCase() === fn0);
        if (i0 >= 0) return i0;
        if (fd.k === 'ref') { const j = headers.findIndex(h => /^FTR_IDN$/i.test(String(h).trim())); if (j >= 0 && !headers.some(h => String(h).replace(/\s/g, '').includes('관리번호'))) return j; }
        const keys = { date: ['일자', '발견', '확인일', '날짜', '접수'], addr: ['주소', '위치', '소재'], blk: ['블록'], ref: ['관리번호', 'FTR_IDN', 'FTR'], mat: ['관종', '재질'], dia: ['관경', '구경', '口徑'], rnote: ['수리업체', '시공업체'],
            part: ['부위'], cause: ['원인'], detect: ['탐지'], qty: ['누수량'], rdate: ['복구일', '복구일자'], rmethod: ['복구방법', '복구 방법'], firm: ['업체', '시공'], cost: ['공사비', '금액', '비용'],
            memo: ['비고'], len: ['연장', '길이'], how: ['경위', '확인방법', '확인 방법'], flow: ['통수'], plan: ['조치방안', '조치 방안'], adate: ['조치일', '반영일'], ftype: ['유형'], content: ['내용'] }[fd.k] || [fd.l];
        // 1) 양식 이름과 같은 열 (누수 LIST: 탐사일시·구역번호·누수위치·누수관종·관경(mm) 등) 2) 괄호 뺀 이름 3) 비슷한 말
        const nz = (t) => String(t || '').replace(/\s/g, '');
        const lbl = nz(fd.l), lbl2 = nz(String(fd.l || '').replace(/\(.*?\)/g, ''));
        if (fd.sec === 'gis' || fd.sec === 'field') {   // 불용관·관망도보완: '관망도현황 관종' / '현장현황 관종' 처럼 앞에 묶음 이름
            const pre = fd.sec === 'gis' ? '관망도' : '현장', base = nz(fd.l);
            const j = headers.findIndex(h => nz(h).includes(pre) && nz(h).replace(/\(.*?\)/g, '').endsWith(base));
            if (j >= 0) return j;
        }
        if (fd.k === 'rnote') { const idx = headers.map((h, j) => (nz(h) === '비고' ? j : -1)).filter(j => j >= 0); if (idx.length > 1) return idx[idx.length - 1]; }   // 누수복구 쪽 비고 = 두 번째 '비고'
        let i = lbl ? headers.findIndex(h => nz(h) === lbl) : -1;
        if (i < 0 && lbl2) i = headers.findIndex(h => nz(h).replace(/\(.*?\)/g, '') === lbl2);
        for (let q = 0; i < 0 && q < keys.length; q++) i = headers.findIndex(h => nz(h).toUpperCase().includes(nz(keys[q]).toUpperCase()));   // 비슷한 말은 앞의 것부터
        return i;
    }
    function cellText(v) {
        if (v === null || v === undefined) return '';
        if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
        return String(v).replace(/\r\n?/g, '\n').trim();   // 엑셀 줄바꿈 CRLF → LF
    }
    function normDate(s) {
        s = cellText(s);
        const m1 = s.match(/(\d{4})[.\-/년\s]+(\d{1,2})[.\-/월\s]+(\d{1,2})/);
        if (m1) return `${m1[1]}-${m1[2].padStart(2, '0')}-${m1[3].padStart(2, '0')}`;
        const m2 = s.match(/^(\d{4})(\d{2})(\d{2})$/);
        if (m2) return `${m2[1]}-${m2[2]}-${m2[3]}`;
        return s;
    }
    function openModal(title, html, buttons) {
        closeModal();
        const wrap = document.createElement('div');
        wrap.className = 'svm-backdrop';
        wrap.id = 'nmModal';
        wrap.innerHTML = `<div class="svm-card nm-import-card" role="dialog"><div class="svm-head"><b>${esc(title)}</b><button type="button" class="svm-x" title="닫기"><i class="fa-solid fa-xmark"></i></button></div><div class="svm-body">${html}</div><div class="svm-foot"></div></div>`;
        const foot = wrap.querySelector('.svm-foot');
        (buttons || []).forEach(b => {
            const el = document.createElement('button');
            el.type = 'button';
            el.className = 'svm-btn' + (b.primary ? ' primary' : '');
            el.innerHTML = b.label;
            if (b.id) el.id = b.id;
            el.onclick = async () => { if (!b.onClick) { closeModal(); return; } el.disabled = true; const keep = await b.onClick(); el.disabled = false; if (keep !== false) closeModal(); };
            foot.appendChild(el);
        });
        wrap.querySelector('.svm-x').onclick = closeModal;
        document.body.appendChild(wrap);
        return wrap;
    }
    function closeModal() { const m = $('nmModal'); if (m) m.remove(); }

    // ───────── SHP 읽기 (2026-12-08): .shp(모양) + .dbf(속성) + .prj(좌표계) + .cpg(글자) → 표(열 = DBF 필드 + '도형(WKT)' 위경도) ─────────
    // 좌표계: 경위도 · TM(Transverse_Mercator: 5186·5187·5185·5188·5181·UTM-K 5179 …, .prj 의 원점·가산값 그대로) · Web Mercator.
    // Bessel(5174 등)은 7변수(towgs84 -115.80,474.99,674.11,1.16,-2.31,-1.63,6.43)로 GRS80 에 맞춤. .prj 가 없으면 좌표 범위로 판단(TM 이면 아래 '위치 찾기'에서 고름)
    function prjInfo(prj) {
        const s = String(prj || '');
        if (!s.trim()) return null;
        const num = (nm) => { const m = s.match(new RegExp('PARAMETER\\[\\s*"' + nm + '"\\s*,\\s*([-+0-9.eE]+)', 'i')); return m ? parseFloat(m[1]) : null; };
        const sph = s.match(/SPHEROID\[\s*"([^"]*)"\s*,\s*([0-9.eE+]+)\s*,\s*([0-9.eE+]+)/i);
        const a = sph ? parseFloat(sph[2]) : 6378137, invf = sph ? parseFloat(sph[3]) : 298.257222101;
        const bessel = /bessel/i.test(sph ? sph[1] : s) || Math.abs(a - 6377397.155) < 1;
        const name = (s.match(/^\s*\w+\[\s*"([^"]*)"/) || [])[1] || '';
        if (!/PROJCS/i.test(s)) return { kind: 'geo', bessel, name };
        if (/Auxiliary_Sphere|Pseudo.?Mercator|Popular_Visuali/i.test(s)) return { kind: 'merc', name };
        if (/Transverse_Mercator/i.test(s)) {
            return { kind: 'tm', bessel, name, P: { lon0: num('central_meridian') ?? 129, lat0: num('latitude_of_origin') ?? 38, k0: num('scale_factor') ?? 1, fe: num('false_easting') ?? 200000, fn: num('false_northing') ?? 600000, a, f: invf ? 1 / invf : 0 } };
        }
        return { kind: 'unk', name };
    }
    // Bessel 경위도 → GRS80(WGS84) 경위도 (지심좌표 + 7변수, 위치벡터 방식 = proj4 towgs84)
    function besselToGrs(lat, lon) {
        const d2r = Math.PI / 180, s2r = Math.PI / 648000;
        const xyz = (la, lo, a, f) => { const e2 = 2 * f - f * f, N = a / Math.sqrt(1 - e2 * Math.sin(la) ** 2); return [N * Math.cos(la) * Math.cos(lo), N * Math.cos(la) * Math.sin(lo), N * (1 - e2) * Math.sin(la)]; };
        const [X, Y, Z] = xyz(lat * d2r, lon * d2r, 6377397.155, 1 / 299.1528128);
        const T = [-115.80, 474.99, 674.11], rx = 1.16 * s2r, ry = -2.31 * s2r, rz = -1.63 * s2r, M = 1 + 6.43e-6;
        const x = T[0] + M * (X - rz * Y + ry * Z), y = T[1] + M * (rz * X + Y - rx * Z), z = T[2] + M * (-ry * X + rx * Y + Z);
        const a = 6378137, f = 1 / 298.257222101, e2 = 2 * f - f * f, p = Math.hypot(x, y);
        let la = Math.atan2(z, p * (1 - e2));
        for (let i = 0; i < 6; i++) { const N = a / Math.sqrt(1 - e2 * Math.sin(la) ** 2); la = Math.atan2(z + e2 * N * Math.sin(la), p); }
        return [la / d2r, Math.atan2(y, x) / d2r];
    }
    // .shp → [{t:'pt'|'ln'|'pg', parts:[[ [x,y], … ], …]} | null] (레코드 순서 = .dbf 순서)
    function shpGeoms(buf) {
        const dv = new DataView(buf), L = buf.byteLength, out = [];
        let o = 100;
        while (o + 12 <= L) {
            const len = dv.getInt32(o + 4, false) * 2, c = o + 8;
            o = c + len;
            if (o > L) break;
            const t = dv.getInt32(c, true);
            const pt = (i) => [dv.getFloat64(i, true), dv.getFloat64(i + 8, true)];
            if (t === 1 || t === 11 || t === 21) out.push({ t: 'pt', parts: [[pt(c + 4)]] });
            else if (t === 8 || t === 18 || t === 28) { const n = dv.getInt32(c + 36, true); out.push(n ? { t: 'pt', parts: [[pt(c + 40)]] } : null); }
            else if ([3, 13, 23, 5, 15, 25].includes(t)) {
                const np = dv.getInt32(c + 36, true), n = dv.getInt32(c + 40, true), p0 = c + 44 + np * 4;
                const st = []; for (let i = 0; i < np; i++) st.push(dv.getInt32(c + 44 + i * 4, true));
                const parts = st.map((s, i) => { const e = i + 1 < np ? st[i + 1] : n, a = []; for (let j = s; j < e; j++) a.push(pt(p0 + j * 16)); return a; }).filter(a => a.length);
                out.push(parts.length ? { t: t % 10 === 5 ? 'pg' : 'ln', parts } : null);
            } else out.push(null);
        }
        return out;
    }
    // .dbf → {headers, rows, del}. 글자: .cpg(UTF-8·EUC-KR·949) → 없으면 UTF-8 로 읽어 보고 깨지면 EUC-KR(=CP949)
    function dbfRead(buf, cpg) {
        const dv = new DataView(buf), u8 = new Uint8Array(buf);
        const n = dv.getUint32(4, true), hl = dv.getUint16(8, true), rl = dv.getUint16(10, true);
        const fl = [];
        for (let o = 32; o + 32 <= hl && u8[o] !== 0x0D; o += 32) {
            let e = o; while (e < o + 11 && u8[e]) e++;
            fl.push({ nb: u8.subarray(o, e), type: String.fromCharCode(u8[o + 11]).toUpperCase(), len: u8[o + 16] });
        }
        const c = String(cpg || '');
        let enc = /utf-?8|65001/i.test(c) ? 'utf-8' : /949|euc|kr|ks_?c|korean|hangul/i.test(c) ? 'euc-kr' : '';
        if (!enc) { try { new TextDecoder('utf-8', { fatal: true }).decode(u8.subarray(32, Math.min(u8.length, hl + rl * n))); enc = 'utf-8'; } catch (e) { enc = 'euc-kr'; } }
        const td = new TextDecoder(enc), asc = new TextDecoder('ascii');
        const headers = fl.map((f, i) => td.decode(f.nb).replace(/\0/g, '').trim() || `필드${i + 1}`);
        const rows = [], del = [];
        for (let r = 0; r < n; r++) {
            const off = hl + r * rl;
            if (off + rl > u8.length) break;
            del.push(u8[off] === 0x2A);
            let p = off + 1;
            rows.push(fl.map(f => {
                const raw = u8.subarray(p, p + f.len); p += f.len;
                if (f.type === 'N' || f.type === 'F') { const s = asc.decode(raw).trim(); return s && !/^\*+$/.test(s) && isFinite(+s) ? +s : ''; }
                if (f.type === 'D') { const s = asc.decode(raw).trim(); return /^\d{8}$/.test(s) && !/^0+$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : ''; }
                if (f.type === 'L') { const s = asc.decode(raw).trim().toUpperCase(); return /^[YT]/.test(s) ? 'Y' : /^[NF]/.test(s) ? 'N' : ''; }
                return td.decode(raw).replace(/\0/g, '').trim();
            }));
        }
        return { headers, rows, del, enc };
    }
    // SHP 한 벌 → 표. 모양은 '도형(WKT)' 열(위경도, 좌표계를 모르는 TM 은 원래 숫자 그대로)
    function shpToTable(set) {
        const geoms = set.shp ? shpGeoms(set.shp) : [];
        const d = set.dbf ? dbfRead(set.dbf, set.cpg) : { headers: [], rows: [], del: [], enc: '' };
        let info = prjInfo(set.prj);
        const first = (geoms.find(g => g) || { parts: [[[0, 0]]] }).parts[0][0];
        const looksGeo = Math.abs(first[0]) <= 180 && Math.abs(first[1]) <= 90;
        if (!info || info.kind === 'unk') info = looksGeo ? { kind: 'geo', name: info ? info.name : '', guess: true } : { kind: 'raw', name: info ? info.name : '' };
        const R = 6378137;
        const conv = info.kind === 'geo' ? (p) => (info.bessel ? besselToGrs(p[1], p[0]) : [p[1], p[0]])
            : info.kind === 'tm' ? (p) => { const q = tmToWgs(p[0], p[1], info.P.lon0, info.P); return info.bessel ? besselToGrs(q[0], q[1]) : q; }
            : info.kind === 'merc' ? (p) => [Math.atan(Math.sinh(p[1] / R)) * 180 / Math.PI, p[0] / R * 180 / Math.PI]
            : null;
        const fmt = (p) => { if (!conv) return `${p[0].toFixed(3)} ${p[1].toFixed(3)}`; const q = conv(p); return `${q[1].toFixed(7)} ${q[0].toFixed(7)}`; };
        const tol = conv && info.kind !== 'geo' ? 0.001 : (conv ? 1e-8 : 0.001);
        const cnt = { pt: 0, ln: 0, pg: 0, none: 0, multi: 0 };
        const wkt = geoms.map(g => {
            if (!g) { cnt.none++; return ''; }
            cnt[g.t]++;
            if (g.t === 'pt') return `POINT (${fmt(g.parts[0][0])})`;
            // 선: 여러 토막은 이어 붙임(맞닿은 끝점은 한 번만) · 면: 바깥 테두리를 선으로
            let pts = [];
            if (g.t === 'pg') pts = g.parts[0].slice();
            else {
                if (g.parts.length > 1) cnt.multi++;
                g.parts.forEach(a => { const l = pts[pts.length - 1]; pts.push(...(l && Math.abs(l[0] - a[0][0]) < tol && Math.abs(l[1] - a[0][1]) < tol ? a.slice(1) : a)); });
            }
            return pts.length >= 2 ? `LINESTRING (${pts.map(fmt).join(', ')})` : `POINT (${fmt(pts[0])})`;
        });
        const N = Math.max(wkt.length, d.rows.length), rows = [];
        for (let i = 0; i < N; i++) {
            if (d.del[i]) continue;
            const r = (d.rows[i] || d.headers.map(() => '')).slice();
            r.push(wkt[i] || '');
            rows.push(r);
        }
        const lon0 = info.kind === 'raw' ? 129 : null;
        const crs = info.kind === 'tm' ? `${info.name || 'TM'} (원점 ${info.P.lon0}°, ${info.P.fe}/${info.P.fn})${info.bessel ? ' · Bessel → GRS80' : ''}`
            : info.kind === 'geo' ? `경위도${info.bessel ? ' (Bessel → GRS80)' : ''}${info.guess ? ' (좌표 범위로 판단)' : ''}` : info.kind === 'merc' ? 'Web Mercator' : '알 수 없음 (.prj 없음)';
        return { headers: [...d.headers, '도형(WKT)'], rows, info: { crs, raw: info.kind === 'raw', lon0, cnt, enc: d.enc, noDbf: !set.dbf } };
    }
    // 파일 목록(낱개 또는 zip 안) 에서 .shp 마다 같은 이름의 .dbf·.prj·.cpg 를 찾아 시트로. srcs = [{name, ab(), tx()}]
    async function shpWorkbook(srcs) {
        const wb = XLSX.utils.book_new();
        wb.__shp = {};
        const stem = (n) => n.replace(/\.[^./\\]+$/, '').toLowerCase();
        for (const s of srcs.filter(x => /\.shp$/i.test(x.name))) {
            const b = stem(s.name), sib = (ext) => srcs.find(x => stem(x.name) === b && new RegExp('\\.' + ext + '$', 'i').test(x.name));
            const dbf = sib('dbf'), prj = sib('prj'), cpg = sib('cpg');
            const t = shpToTable({ shp: await s.ab(), dbf: dbf ? await dbf.ab() : null, prj: prj ? await prj.tx() : '', cpg: cpg ? await cpg.tx() : '' });
            let nm = s.name.split(/[\\/]/).pop().replace(/\.shp$/i, '').replace(/[\[\]:*?/\\]/g, '').slice(0, 28) || 'SHP';
            while (wb.SheetNames.includes(nm)) nm = nm.slice(0, 26) + '_' + wb.SheetNames.length;
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([t.headers, ...t.rows]), nm);
            wb.__shp[nm] = t.info;
        }
        return wb;
    }

    /** SHP 파일들(낱개 또는 zip) → [{name, headers, rows(끝 칸 = 'POINT (경도 위도)'), info}] (1.부과량검토 SHP 올리기도 씀) */
    async function shpTables(files) {
        let srcs = [];
        for (const f of files) {
            if (/\.zip$/i.test(f.name)) {
                const zip = await JSZip.loadAsync(await f.arrayBuffer(), zipOpt);
                Object.values(zip.files).filter(x => !x.dir && !/(^|\/)__MACOSX/.test(x.name)).forEach(x => srcs.push({ name: String(x.name).replace(/\0+$/, ''), ab: () => x.async('arraybuffer'), tx: () => x.async('string') }));
            } else srcs.push({ name: f.name, ab: () => f.arrayBuffer(), tx: () => f.text() });
        }
        const stem = (n) => n.replace(/\.[^./\\]+$/, '').toLowerCase(), out = [];
        for (const s of srcs.filter(x => /\.shp$/i.test(x.name))) {
            const sib = (ext) => srcs.find(x => stem(x.name) === stem(s.name) && x.name.toLowerCase().endsWith('.' + ext));
            const dbf = sib('dbf'), prj = sib('prj'), cpg = sib('cpg');
            out.push({ name: s.name.split(/[\\/]/).pop(), ...shpToTable({ shp: await s.ab(), dbf: dbf ? await dbf.ab() : null, prj: prj ? await prj.tx() : '', cpg: cpg ? await cpg.tx() : '' }) });
        }
        return out;
    }

    // ───────────────────────── 가져오기 (2026-12-27 다시 짬, 사용자 요청) ─────────────────────────
    // 엑셀 · SHP(.shp·.dbf·.prj·.cpg) · 사진을 낱개·zip·폴더로 함께 골라 넣음. 엑셀과 SHP 가 같이 있으면 번호(탐사번호 등)로 맞춰 한 표로 합침(속성 = 엑셀, 모양 = SHP).
    // 사진은 폴더째 골라도 파일 이름만 읽어 두고, 올릴 때 한 장씩 열어 줄임(원본 수 GB 도 됨).
    const PHOTO_EXT = /\.(jpe?g|png|gif|webp|bmp)$/i;
    let impS = null;             // {k, srcs, dirs, xl, shp, label, photos: Map(이름 → [파일]), mode, xs, xh, ss, kx, ks, rest}
    const isAdminUser = () => { const A = window.Access, m = A && A.me ? A.me() : null; return m ? !!m.admin : IS_DEV; };
    const phTotal = (k) => Object.values(data[k] || {}).reduce((a, r) => a + (r && r.ph ? (r.ph.b || 0) + (r.ph.a || 0) + (r.ph.s || 0) : 0), 0);
    const PH_MB = 0.13;          // 줄인 사진 한 장이 클라우드에서 차지하는 어림 크기 (MB)
    const mbText = (mb) => (mb >= 1000 ? `${(mb / 1000).toFixed(1)}GB` : mb >= 10 ? `${Math.round(mb)}MB` : `${mb.toFixed(1)}MB`);
    // zip 안 한글 이름: UTF-8 표시가 없으면 UTF-8 로 읽어 보고 안 되면 CP949 (윈도우 탐색기 압축)
    const zipOpt = { decodeFileName: (b) => { const u = b instanceof Uint8Array ? b : Uint8Array.from(b, (c) => (typeof c === 'string' ? c.charCodeAt(0) : c)); try { return new TextDecoder('utf-8', { fatal: true }).decode(u); } catch (e) { return new TextDecoder('euc-kr').decode(u); } } };
    async function expandFiles(files, depth) {
        const out = [];
        for (const f of files) {
            const name = String(f.webkitRelativePath || f.name || '').replace(/\0+$/, '').normalize('NFC');
            if (/(^|\/)(__MACOSX|~\$)/.test(name)) continue;
            if (/\.zip$/i.test(name) && (depth || 0) < 2) {
                if (typeof JSZip === 'undefined') throw new Error('압축 도구(JSZip)를 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.');
                const ab = f.ab ? await f.ab() : await f.arrayBuffer();
                let z;
                try { z = await JSZip.loadAsync(ab, zipOpt); } catch (e) { throw new Error(`zip 파일을 열지 못했습니다 (${name})`); }
                const ents = Object.values(z.files).filter(x => !x.dir).map(x => ({ name: String(x.name).replace(/\0+$/, ''), ab: () => x.async('arraybuffer'), tx: () => x.async('string'), b64: () => x.async('base64') }));
                out.push(...await expandFiles(ents, (depth || 0) + 1));
            } else out.push(f.ab ? { ...f, name } : { name, ab: () => f.arrayBuffer(), tx: () => f.text(), file: f });
        }
        return out;
    }
    const baseName = (n) => String(n || '').split(/[\\/]/).pop().trim();
    const phKey = (n) => baseName(n).normalize('NFC').toLowerCase();
    // 칸에 적힌 이름 → 사진 파일 (폴더까지 적혀 있으면 그 폴더 것, 확장자가 없으면 이름만)
    function findPhoto(nm) {
        const M = impS && impS.photos;
        if (!M) return null;
        const c = M.get(phKey(nm)) || M.get('=' + phKey(nm).replace(PHOTO_EXT, ''));
        if (!c) return null;
        if (c.length > 1) { const p = String(nm).replace(/\\/g, '/').toLowerCase(); return c.find(x => x.name.toLowerCase().endsWith('/' + p)) || c[0]; }
        return c[0];
    }
    const aoaMemo = new WeakMap();
    function aoaOf(wb, sheet) {
        let m = aoaMemo.get(wb);
        if (!m) aoaMemo.set(wb, m = {});
        return m[sheet] || (m[sheet] = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: '', raw: true, blankrows: false }));
    }
    // 제목줄로 볼 만한 정도 = 양식 항목과 이름이 맞는 칸 수
    function headScore(k, row) {
        const hs = (row || []).map(h => (typeof h === 'string' ? cellText(h) : ''));
        if (hs.filter(Boolean).length < 2) return 0;
        const used = new Set();
        KINDS[k].fields.forEach(fd => { const i = guessCol(hs, fd); if (i >= 0 && hs[i]) used.add(i); });
        return used.size;
    }
    function bestHead(k, wb, sheet) {
        const top = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: '', raw: true, blankrows: false, range: { s: { r: 0, c: 0 }, e: { r: 14, c: 79 } } });
        let b = { row: 1, sc: 0 };
        top.slice(0, 10).forEach((r, i) => { const sc = headScore(k, r); if (sc > b.sc) b = { row: i + 1, sc }; });
        return b;
    }
    const keyNorm = (v) => cellText(v).replace(/\.0+$/, '').replace(/^0+(?=\d)/, '').toUpperCase();
    // 엑셀 열 × SHP 필드 가운데 값이 가장 많이 겹치는 짝 (번호처럼 거의 겹치지 않는 값만)
    function guessKey(X, T) {
        const cols = (t) => t.headers.map((h, i) => { const s = new Set(); let n = 0; t.rows.forEach(r => { const v = keyNorm(r[i]); if (v) { n++; s.add(v); } }); return { i, h: String(h).replace(/\s/g, ''), s, ok: n >= 2 && s.size >= n * 0.8 && !/WKT|도형/.test(h) }; }).filter(c => c.ok);
        const A = cols(X), B = cols(T);
        let b = { kx: -1, ks: -1, sc: 0 };
        A.forEach(x => B.forEach(y => { let m = 0; x.s.forEach(v => { if (y.s.has(v)) m++; }); const sc = m / Math.max(1, Math.min(x.s.size, y.s.size)) + (x.h === y.h && m ? 0.3 : 0); if (m >= 2 && sc > b.sc) b = { kx: x.i, ks: y.i, sc }; }));
        return b.sc >= 0.3 ? b : { kx: -1, ks: -1, sc: 0 };
    }
    const xlTable = (S) => { const a = aoaOf(S.xl, S.xs); const headers = (a[S.xh - 1] || []).map((h, i) => cellText(h) || `열${i + 1}`); return { headers, rows: a.slice(S.xh).filter(r => r.some(c => cellText(c))) }; };
    const shpTable = (S) => { const a = aoaOf(S.shp, S.ss); return { headers: (a[0] || []).map(String), rows: a.slice(1) }; };
    // 합치기: 엑셀 줄마다 같은 번호의 SHP 모양을 붙임. 엑셀에 없는 항목은 SHP 필드로, 엑셀에 없는 SHP 객체는 뒤에 이어 붙임(S.rest)
    function joinTables(S) {
        const X = xlTable(S), T = shpTable(S), K = KINDS[S.k];
        const w = T.headers.length - 1;                           // 끝 칸 = 도형(WKT)
        const ref = [...K.fields, { st: true }].map(fd => {
            const f = (h) => (fd.st ? stCol(h) : guessCol(h, fd));
            return { x: f(X.headers), s: f(T.headers.slice(0, w)) };
        }).filter(p => p.s >= 0);
        const extra = [...new Set(ref.filter(p => p.x < 0).map(p => p.s))];
        const n = X.headers.length, at = new Map();
        T.rows.forEach((r, i) => { const v = S.ks >= 0 ? keyNorm(r[S.ks]) : ''; if (v && !at.has(v)) at.set(v, i); });
        const used = new Set();
        let hit = 0;
        const rows = X.rows.map(r => {
            const v = S.kx >= 0 ? keyNorm(r[S.kx]) : '', i = v ? at.get(v) : undefined, t = i !== undefined && !used.has(i) ? T.rows[i] : null;
            if (t) { used.add(i); hit++; }
            const o = r.slice(0, n); while (o.length < n) o.push('');
            return [...o, ...extra.map(j => (t ? t[j] : '')), t ? t[w] : ''];
        });
        const left = T.rows.filter((r, i) => !used.has(i));
        if (S.rest) left.forEach(t => {
            const o = Array(n).fill('');
            ref.forEach(p => { if (p.x >= 0) o[p.x] = t[p.s]; });
            if (S.kx >= 0 && S.ks >= 0) o[S.kx] = t[S.ks];
            rows.push([...o, ...extra.map(j => t[j]), t[w]]);
        });
        return { headers: [...X.headers, ...extra.map(j => T.headers[j]), '도형(WKT)'], rows, X, T, hit, left: left.length };
    }
    const stCol = (headers) => headers.findIndex(h => ['STATUS', '상태', '오탐유무', '정비유무', '반영여부', '복구여부', '처리', '진행'].some(kw => String(h).toUpperCase().replace(/\s/g, '').includes(kw)));

    function openImport(kk, nasFiles) {      // nasFiles = 자료 찾기에서 고른 NAS 파일
        const k = kk || kind || 'leak';
        const K = KINDS[k];
        impS = { k, srcs: [], dirs: [] };
        const w = openModal('기존 자료 가져오기', `
            <div class="svm-row"><span class="svm-lbl">넣을 곳</span><select class="svm-input" id="nmImpKind">${Object.keys(KINDS).map(x => `<option value="${x}" ${x === k ? 'selected' : ''}>${KINDS[x].name}</option>`).join('')}</select></div>
            <div class="nm-imp-now" id="nmImpNow"></div>
            <div class="svm-note">예전에 작성한 ${K.name} 자료를 넣습니다. <b>엑셀·SHP·사진</b>을 따로 또는 함께 고를 수 있습니다.
                <details class="nm-imp-help"><summary>파일 고르는 방법</summary>
                · <b>엑셀</b>(.xlsx·.xlsm·.xls·.csv): 제목줄(열 이름)은 저절로 찾습니다.<br>
                · <b>SHP</b>: .shp·.dbf·.prj·.cpg 를 함께 고르거나 묶은 .zip.<br>
                · <b>엑셀 + SHP</b>: 둘을 함께 고르거나 한 zip 에 넣으면 번호(탐사번호 등)로 맞춰 합칩니다. 내용은 엑셀, 위치·모양은 SHP 를 씁니다.<br>
                · <b>사진</b>: 엑셀의 사진 칸(위치도·원경·근경·누수복구1 …)에 적힌 파일 이름으로 찾습니다. 사진을 회사 폴더(NAS)에 두면 이름만 넣으면 되고, 클라우드에 올릴 때만 [사진 폴더]로 폴더째 고르세요.<br>
                · 이 프로그램에서 내보낸 SHP 를 고쳐 다시 넣으면 같은 기록(REC_ID)을 고칩니다.<br>
                · [모두 지우기]에서 받은 백업 zip 을 넣으면 그대로 되살립니다.</details></div>
            <div class="nm-imp-pick"><label class="svm-btn"><i class="fa-solid fa-file-circle-plus"></i> 엑셀·SHP·zip 파일<input type="file" id="nmImpFile" accept=".xlsx,.xls,.xlsm,.csv,.zip,.shp,.dbf,.prj,.cpg,.shx,.jpg,.jpeg,.png" multiple hidden></label>
                <label class="svm-btn"><i class="fa-solid fa-folder-open"></i> 사진 폴더<input type="file" id="nmImpDir" webkitdirectory multiple hidden></label><span id="nmImpPicked"></span></div>
            <div id="nmImpStep"></div>`, [{ label: '닫기' }]);
        w.querySelector('#nmImpKind').onchange = (e) => openImport(e.target.value);
        const now = () => {
            const el = $('nmImpNow');
            if (!el || !impS || impS.k !== k) return;
            const n = records(k).length, p = phTotal(k);
            el.innerHTML = ready || !getDb() ? `지금 들어 있는 ${esc(K.name)} 기록 <b>${n}건</b>${p ? ` · 사진 ${p.toLocaleString()}장` : ''}${n && isAdminUser() ? ' <button type="button" class="nm-imp-clr" id="nmImpClear"><i class="fa-solid fa-trash"></i> 모두 지우고 새로 넣기</button>' : ''}` : '클라우드 기록을 받는 중…';
            const b = $('nmImpClear'); if (b) b.onclick = () => openClear(k);
        };
        now();
        need(15000).then(now);
        const pick = async (e, key) => {
            const files = [...(e.target.files || [])];
            if (!files.length) return;
            const S = impS, P = $('nmImpPicked'), step = $('nmImpStep');
            if (typeof XLSX === 'undefined') { alert('엑셀 도구를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'); return; }
            P.textContent = '읽는 중…';
            try {
                S[key] = await expandFiles(files);
                if (key === 'srcs') S.label = files.length === 1 ? files[0].name : `${files[0].name} 외 ${files.length - 1}개`;
                e.target.value = '';
                await loadSources(S);
            } catch (er) { console.warn('[NetManage] 가져오기 파일 읽기 실패', er); P.textContent = ''; alert('파일을 읽지 못했습니다: ' + ((er && er.message) || er)); return; }
            if (impS !== S || !$('nmImpStep')) return;
            const np = new Set([...S.photos.values()].flat()).size;
            P.textContent = [S.label, S.dirs.length ? '사진 폴더' : '', np ? `사진 ${np.toLocaleString()}장` : ''].filter(Boolean).join(' · ');
            if (S.backup) { showRestore(S); return; }
            if (!S.xl && !S.shp) {
                step.innerHTML = `<div class="svm-note nm-imp-shp">${S.srcs.some(x => /\.dbf$/i.test(x.name)) ? 'SHP 는 .shp 파일(모양)도 함께 골라 주세요.' : np ? '이제 엑셀이나 SHP 파일을 골라 주세요. 사진 이름이 적힌 엑셀이 있어야 어느 기록의 사진인지 알 수 있습니다.' : '엑셀이나 SHP(.shp) 파일이 없습니다.'}</div>`;
                return;
            }
            showImportMapping();
        };
        w.querySelector('#nmImpFile').onchange = (e) => pick(e, 'srcs');
        w.querySelector('#nmImpDir').onchange = (e) => pick(e, 'dirs');
        if (nasFiles) pick({ target: { files: nasFiles } }, 'srcs');
    }
    // 고른 파일들 → 엑셀 책·SHP 책·사진 목록
    async function loadSources(S) {
        const all = [...S.srcs, ...S.dirs.filter(d => PHOTO_EXT.test(d.name) || !S.srcs.length)];
        S.photos = new Map();
        all.filter(x => PHOTO_EXT.test(x.name)).forEach(x => [phKey(x.name), '=' + phKey(x.name).replace(PHOTO_EXT, '')].forEach(key => { if (!S.photos.has(key)) S.photos.set(key, []); S.photos.get(key).push(x); }));
        const sig = all.filter(x => !PHOTO_EXT.test(x.name)).map(x => x.name).join('|') + '#' + S.label;
        S.backup = all.find(x => baseName(x.name) === 'nm_backup.json') || null;
        if (S.backup || S.sig === sig) return;                     // 사진 폴더만 새로 골랐으면 표는 그대로
        S.sig = sig; S.sel = null;
        const xs = all.filter(x => /\.(xlsx|xlsm|xls|csv)$/i.test(x.name));
        S.xl = null; S.shp = null;
        if (xs.length) {
            S.xl = { SheetNames: [], Sheets: {} };
            for (const x of xs.slice(0, 8)) {
                let wb;
                if (/\.csv$/i.test(x.name)) { const u = new Uint8Array(await x.ab()); let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(u); } catch (e) { t = new TextDecoder('euc-kr').decode(u); } wb = XLSX.read(t, { type: 'string', cellDates: true, sheetRows: 50001 }); }
                else wb = XLSX.read(await x.ab(), { type: 'array', cellDates: true, sheetRows: 50001 });
                wb.SheetNames.forEach(n => { if (!wb.Sheets[n] || !wb.Sheets[n]['!ref']) return; const nm = xs.length > 1 ? `${baseName(x.name)} › ${n}` : n; S.xl.SheetNames.push(nm); S.xl.Sheets[nm] = wb.Sheets[n]; });
            }
            let b = { sc: -1 };
            S.xl.SheetNames.forEach(n => { const h = bestHead(S.k, S.xl, n); if (h.sc > b.sc) b = { ...h, n }; });
            if (!b.n) S.xl = null; else { S.xs = b.n; S.xh = b.row; }
        }
        if (all.some(x => /\.shp$/i.test(x.name))) {
            S.shp = await shpWorkbook(all);
            // 여러 SHP 가 들어 있으면 이 레이어 이름과 비슷한 것부터
            const want = { leak: /누수/, unused: /불용/, netfix: /보완/, bvalve: /경계/ }[S.k];
            S.ss = S.shp.SheetNames.find(n => want.test(n)) || S.shp.SheetNames[0];
        }
        S.mode = S.xl && S.shp ? 'join' : S.xl ? 'xl' : 'shp';
        S.rest = true;
        if (S.mode === 'join') { const g = guessKey(xlTable(S), shpTable(S)); S.kx = g.kx; S.ks = g.ks; if (g.kx < 0) S.mode = 'xl'; }
    }
    function showImportMapping() {
        const S = impS, k = S.k, K = KINDS[k], step = $('nmImpStep');
        if (!step) return;
        const J = S.mode === 'join' ? joinTables(S) : null;
        const { headers, rows } = J || (S.mode === 'xl' ? xlTable(S) : shpTable(S));
        const shp = S.mode === 'shp' ? S.shp.__shp[S.ss] : null, shpI = S.mode === 'xl' ? null : S.shp.__shp[S.ss];
        // 같은 표에서 고른 칸은 다시 그려도 그대로 (사진 폴더를 나중에 고를 때)
        const tk = [S.sig, S.mode, S.xs, S.xh, S.ss].join('|'), keep = S.sel && S.sel.tk === tk ? S.sel.v : {};
        const selOf = (id, g) => { const v = keep[id]; return v !== undefined ? parseInt(v, 10) : g; };
        const colSel = (id, sel) => { const v = selOf(id, sel); return `<select class="svm-input nm-imp-col" id="${id}"><option value="-1">(없음)</option>${headers.map((h, i) => `<option value="${i}" ${i === v ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select>`; };
        const findH = (kws) => headers.findIndex(h => kws.some(kw => String(h).toUpperCase().replace(/\s/g, '').includes(kw)));
        const latI = findH(['위도', 'LAT']), lngI = findH(['경도', 'LON', 'LNG']), xI = findH(['X좌표', 'X']), yI = findH(['Y좌표', 'Y']);
        const wktI = J ? headers.length - 1 : findH(['WKT', '도형']);
        const exact = (nm) => headers.findIndex(h => String(h).trim().toUpperCase() === nm);
        const recI = exact('REC_ID'), mngI = exact('MNG_NO') >= 0 ? exact('MNG_NO') : (recI >= 0 ? exact('관리번호') : -1);
        const addrFd = K.fields.find(x => x.auto === 'addr');
        const addrGuess = addrFd ? guessCol(headers, addrFd) : -1;
        // 주소 열이 없거나 절반 넘게 비었으면 '위치로 주소 찾기'를 미리 켬
        const addrOn = addrGuess < 0 || rows.filter(r => !cellText(r[addrGuess])).length > rows.length / 2;
        const hasFiles = !!(S.photos && S.photos.size);
        // 사진 칸 하나에 엑셀 열이 여러 개일 수 있음 (원경·근경, 누수복구1~6)
        const phGuess = (sl) => {
            const j0 = headers.findIndex(h => String(h).trim() === phFieldName(sl)); if (j0 >= 0) return [j0];
            const w0 = String(sl.t).replace(/\(.*?\)/g, '').trim().split(/\s+/)[0].replace(/사진$/, '');
            const re = sl.re || (sl.k === 'b' ? /보완전|정비전|위치도/ : sl.k === 'a' ? /보완후|정비후/ : null);
            return headers.map((h, i) => { const t = String(h).replace(/\s/g, ''); if (re && re.test(t)) return i; if (!t.includes('사진')) return -1; const u = t.replace(/사진|[():\-_\d]/g, ''); return u && (u.includes(w0) || w0.includes(u)) ? i : -1; }).filter(i => i >= 0);
        };
        const phSl = K.photos && (hasFiles || phSlotsOf(K).some(sl => phGuess(sl).length)) ? phSlotsOf(K) : [];
        const nasOn = !!(NP() && (NP().cfg().root || NP().folderName(k)));
        const phMode = (() => { const v = keep.nmImpPhM || (nasOn || !hasFiles ? 'nas' : 'cloud'); return v === 'cloud' && !hasFiles ? 'nas' : v; })();
        const phCols = phSl.map(sl => { const g = phGuess(sl); return { sl, ids: (g.length ? g : [-1]).map((c, i) => ({ id: `nmImpP_${sl.k}_${i}`, c })) }; });
        const defLoc = J ? (xI >= 0 && yI >= 0 ? 'tm' : 'none') : shp ? (shp.raw ? 'tm' : 'none') : latI >= 0 && lngI >= 0 ? 'latlng' : (xI >= 0 && yI >= 0 ? 'tm' : (guessCol(headers, { k: 'ref' }) >= 0 ? 'ftr' : 'addr'));
        const shpNote = shpI ? (() => {
            const c = shpI.cnt, parts = [c.pt ? `점 ${c.pt}` : '', c.ln ? `선 ${c.ln}` : '', c.pg ? `면 ${c.pg}(테두리를 선으로)` : '', c.none ? `모양 없음 ${c.none}` : ''].filter(Boolean).join(' · ');
            return `<div class="svm-note nm-imp-shp"><b>SHP</b> ${esc(S.ss)} · ${parts}${c.multi ? ` · 여러 토막 선 ${c.multi}개는 한 선으로 이어 붙임` : ''}<br>좌표계: ${esc(shpI.crs)}${shpI.raw ? ' → 아래 \'위치 찾기\'에서 TM 원점을 고르세요(김해 GIS 는 동부원점 5187)' : ''}${shpI.noDbf ? '<br>속성 파일(.dbf)이 없어 모양만 가져옵니다.' : ` · 글자 ${esc(shpI.enc === 'utf-8' ? 'UTF-8' : 'EUC-KR')}`}</div>`;
        })() : '';
        const opts = (hs, v) => `<option value="-1">(고르기)</option>${hs.map((h, i) => `<option value="${i}" ${i === v ? 'selected' : ''}>${esc(h)}</option>`).join('')}`;
        const L = (v) => { const el = $('nmImpLoc'); return keep.nmImpLoc || v; };
        const loc = L(defLoc);
        step.innerHTML = `
            ${S.xl && S.shp ? `<div class="svm-row"><span class="svm-lbl">넣는 방법</span><select class="svm-input" id="nmImpMode"><option value="join" ${S.mode === 'join' ? 'selected' : ''}>엑셀 + SHP 합치기 (번호로 맞춤)</option><option value="xl" ${S.mode === 'xl' ? 'selected' : ''}>엑셀만</option><option value="shp" ${S.mode === 'shp' ? 'selected' : ''}>SHP 만</option></select></div>` : ''}
            ${S.mode !== 'shp' ? `<div class="svm-row"><span class="svm-lbl">엑셀 시트</span><select class="svm-input" id="nmImpSheet">${S.xl.SheetNames.map(s => `<option ${s === S.xs ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
                <span class="svm-lbl" style="flex-basis:46px">제목줄</span><input class="svm-input" id="nmImpHead" type="number" min="1" value="${S.xh}" style="width:62px"></div>` : ''}
            ${S.mode !== 'xl' ? `<div class="svm-row"><span class="svm-lbl">SHP</span><select class="svm-input" id="nmImpShp">${S.shp.SheetNames.map(s => `<option ${s === S.ss ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></div>` : ''}
            ${shpNote}
            ${J ? `<div class="svm-row"><span class="svm-lbl">번호 맞추기</span><select class="svm-input" id="nmImpKx" title="엑셀 열">${opts(J.X.headers, S.kx)}</select><b>=</b><select class="svm-input" id="nmImpKs" title="SHP 필드">${opts(J.T.headers.slice(0, -1), S.ks)}</select></div>
                <div class="svm-note nm-imp-join ${J.hit === J.X.rows.length ? 'ok' : 'warn'}">엑셀 ${J.X.rows.length}줄 가운데 <b>${J.hit}줄</b>의 위치를 SHP 에서 찾았습니다.${J.X.rows.length - J.hit ? ` 못 찾은 ${J.X.rows.length - J.hit}줄은 ${defLoc === 'tm' ? '엑셀 좌표로 찾거나 ' : ''}위치 없이 들어갑니다.` : ''}
                ${J.left ? `<label class="nm-imp-chk"><input type="checkbox" id="nmImpRest" ${S.rest ? 'checked' : ''}> 엑셀에 없는 SHP 객체 ${J.left}개도 넣기</label>` : ''}</div>`
            : S.xl && S.shp && S.mode === 'xl' && S.kx < 0 ? '<div class="svm-note nm-imp-join warn">엑셀과 SHP 에서 서로 맞는 번호 칸을 찾지 못해 엑셀만 골라 두었습니다. 번호 칸이 있으면 \'합치기\'를 고르고 직접 정해 주세요.</div>' : ''}
            <div class="svm-note">자료 <b>${rows.length}건</b>. 양식 항목마다 ${shp ? 'SHP 속성(필드)' : '엑셀의 어느 열'}인지 확인하세요(이름이 비슷한 것은 미리 골라 두었습니다).</div>
            <div class="nm-imp-grid">${K.fields.map(fd => `<span>${esc(fd.l)}</span>${colSel('nmImpC_' + fd.k, guessCol(headers, fd))}`).join('')}
                <span>상태</span>${colSel('nmImpC__st', stCol(headers))}</div>
            <div class="svm-note">상태 열의 글자가 ${K.status.map(x => `'${esc(x.n)}'`).join('·')} 중 하나이면 그대로, '완료'가 들어 있으면 ${esc((K.status.find(x => x.k === 'done') || K.status[0]).n)}, 그 밖에는 ${esc(K.status[0].n)}(으)로 넣습니다.</div>
            <div class="svm-row"><span class="svm-lbl">위치 찾기</span><select class="svm-input" id="nmImpLoc">
                <option value="latlng" ${loc === 'latlng' ? 'selected' : ''}>위도·경도 열</option>
                <option value="tm" ${loc === 'tm' ? 'selected' : ''}>X·Y 좌표 열 (TM 동부원점 EPSG:5187)</option>
                <option value="tm5186" ${loc === 'tm5186' ? 'selected' : ''}>X·Y 좌표 열 (TM 중부원점 EPSG:5186)</option>
                <option value="ftr" ${loc === 'ftr' ? 'selected' : ''}>관리번호로 관로·밸브 찾기</option>
                <option value="addr" ${loc === 'addr' ? 'selected' : ''}>주소로 찾기 (부과 수용가 주소와 같은 곳)</option>
                <option value="none" ${loc === 'none' ? 'selected' : ''}>${shpI ? 'SHP 모양만 (모양 없는 것은 위치 없이)' : '위치 없이 가져오기 (나중에 지정)'}</option></select></div>
            <div class="nm-imp-grid" id="nmImpXY">
                <span>위도 / X</span>${colSel('nmImpX', defLoc === 'tm' ? xI : latI)}
                <span>경도 / Y</span>${colSel('nmImpY', defLoc === 'tm' ? yI : lngI)}
                <span>도형 (WKT)</span>${colSel('nmImpW', wktI)}
            </div>
            <div class="svm-note">위치를 찾지 못한 줄도 '위치 없음'으로 들어가고, 목록에서 눌러 위치를 지정할 수 있습니다.</div>
            ${phSl.length ? `<div class="nm-imp-ph"><div class="svm-row"><span class="svm-lbl"><b>사진</b></span><select class="svm-input" id="nmImpPhM">
                <option value="nas" ${phMode === 'nas' ? 'selected' : ''}>회사 폴더(NAS)에 두고 이름만 저장 (클라우드 용량 안 씀)</option>
                <option value="cloud" ${phMode === 'cloud' ? 'selected' : ''} ${hasFiles ? '' : 'disabled'}>클라우드에 올리기 (휴대폰에서도 보임)${hasFiles ? '' : ' - 사진 폴더를 먼저 고르세요'}</option>
                <option value="off" ${phMode === 'off' ? 'selected' : ''}>사진은 빼고 글자·위치만</option></select></div>
                <div class="nm-imp-grid" ${phMode === 'off' ? 'hidden' : ''}>${phCols.map(p => `<span>${esc(p.sl.t)}${p.sl.n > 1 ? ` <small>최대 ${p.sl.n}장</small>` : ''}</span><div class="nm-imp-multi">${p.ids.map(x => colSel(x.id, x.c)).join('')}</div>`).join('')}
                ${phMode === 'cloud' ? `<span>사진 크기</span><select class="svm-input" id="nmImpPhQ"><option value="1024" ${keep.nmImpPhQ === '800' ? '' : 'selected'}>보통 (긴 변 1,024px · 지금 쓰는 크기)</option><option value="800" ${keep.nmImpPhQ === '800' ? 'selected' : ''}>작게 (긴 변 800px · 용량 약 절반)</option></select>` : ''}</div>
                <div class="svm-note" id="nmImpPhEst"></div></div>` : ''}
            ${recI >= 0 ? `<label class="nm-imp-chk"><input type="checkbox" id="nmImpUpd" checked> 기록 ID(REC_ID)가 같은 기록은 이 파일 내용(속성·모양·상태)으로 고치기 <span class="nm-imp-sub">이 프로그램에서 내보낸 SHP·엑셀을 고쳐서 다시 넣을 때</span></label>` : ''}
            ${(() => {   // 같은 번호의 기존 기록에 채우기 (예: SHP 로 먼저 넣은 누수 → 엑셀 대장 값 채움)
                const sf = K.fields.find(x => x.k === 'sno'), sc = sf ? guessCol(headers, sf) : -1;
                if (sc < 0) return '';
                const ex = new Set(Object.values(data[k] || {}).filter(r => r && !r.deleted && r.f && r.f.sno).map(r => keyNorm(r.f.sno)));
                const hit = ex.size ? rows.filter(r => ex.has(keyNorm(r[sc]))).length : 0;
                return hit ? `<label class="nm-imp-chk"><input type="checkbox" id="nmImpMerge" checked> 같은 ${esc(sf.l.replace(/\s*\(.*$/, ''))}의 기존 기록 ${hit}건은 새로 만들지 않고 이 파일 값으로 채우기 <span class="nm-imp-sub">파일의 빈 칸은 원래 값 그대로, 위치는 그대로, 상태는 파일 값으로</span></label>` : '';
            })()}
            <label class="nm-imp-chk"><input type="checkbox" id="nmImpSkip" checked> 이미 들어 있는 기록(같은 번호, 또는 같은 날짜·위치·내용)은 건너뛰기</label>
            ${addrFd ? `<label class="nm-imp-chk"><input type="checkbox" id="nmImpAddr" ${addrOn ? 'checked' : ''}> ${esc(addrFd.l.replace(/\s*\(.*$/, ''))} 칸이 비어 있으면 위치로 주소(지번) 찾아 채우기 <span class="nm-imp-sub">건당 약 0.1~0.3초</span></label>` : ''}
            <button type="button" class="svm-btn primary" id="nmImpRun"><i class="fa-solid fa-file-import"></i> ${rows.length}건 가져오기</button>
            <div id="nmImpResult" class="svm-note"></div>`;
        const remember = () => { const v = {}; step.querySelectorAll('.nm-imp-col').forEach(s => { v[s.id] = s.value; }); v.nmImpLoc = $('nmImpLoc').value; if ($('nmImpPhM')) v.nmImpPhM = $('nmImpPhM').value; v.nmImpPhQ = $('nmImpPhQ') ? $('nmImpPhQ').value : keep.nmImpPhQ; S.sel = { tk, v }; };
        const again = (id, fn) => { const el = $(id); if (el) el.onchange = () => { fn(el); showImportMapping(); }; };
        const rekey = () => { if (S.mode === 'join') { const g = guessKey(xlTable(S), shpTable(S)); S.kx = g.kx; S.ks = g.ks; } };
        again('nmImpMode', el => { S.mode = el.value; if (S.kx < 0) rekey(); });
        again('nmImpSheet', el => { S.xs = el.value; S.xh = bestHead(k, S.xl, S.xs).row; rekey(); });
        again('nmImpHead', el => { S.xh = Math.max(1, parseInt(el.value, 10) || 1); rekey(); });
        again('nmImpShp', el => { S.ss = el.value; rekey(); });
        again('nmImpKx', el => { S.kx = +el.value; });
        again('nmImpKs', el => { S.ks = +el.value; });
        again('nmImpRest', el => { S.rest = el.checked; });
        step.querySelectorAll('.nm-imp-col').forEach(s => s.addEventListener('change', remember));
        again('nmImpPhM', remember);
        ['nmImpLoc', 'nmImpPhQ'].forEach(id => { const el = $(id); if (el) el.addEventListener('change', remember); });
        const phc = () => phCols.map(p => ({ k: p.sl.k, n: p.sl.n, c: p.ids.map(x => parseInt(($(x.id) || {}).value || '-1', 10)).filter(c => c >= 0) }));
        if (phSl.length && phMode !== 'off') {
            const est = () => (phMode === 'nas' ? checkNas(k, rows, phc()) : estimatePhotos(S, k, rows, phc()));
            step.querySelectorAll('.nm-imp-multi select, #nmImpPhQ').forEach(s => s.addEventListener('change', est));
            est();
        }
        $('nmImpRun').onclick = () => runImport(k, S.mode === 'join' ? `${S.label} (엑셀+SHP)` : S.label, headers, rows, phSl.length && phMode === 'cloud' ? phc() : [], { nas: phSl.length && phMode === 'nas' ? phc() : null, recI, mngI, shp, src: J ? '엑셀+SHP' : shp ? 'SHP' : '엑셀' });
    }
    // 한 줄의 사진 파일 {b:[],a:[],s:[]} (칸보다 많은 것은 over, 못 찾은 것은 miss)
    function rowPhotos(row, phc) {
        const Q = { b: [], a: [], s: [], miss: 0, over: 0 };
        phc.forEach(p => {
            const names = p.c.flatMap(c => cellText(row[c]).split(/[;,\n]+/)).map(x => x.trim()).filter(Boolean);
            names.forEach(nm => { const e = findPhoto(nm); if (!e) { Q.miss++; } else if (Q[p.k].length >= p.n) Q.over++; else Q[p.k].push(e); });
        });
        return Q;
    }
    // 한 줄에 적힌 사진 이름 {b,a,s} (회사 폴더에 둘 때). 열이 여러 개면 자리를 지킴(원경이 비면 빈 자리)
    function rowNames(row, phc) {
        const Q = { b: [], a: [], s: [] };
        phc.forEach(p => { Q[p.k] = p.c.flatMap(c => { const v = cellText(row[c]).split(/[;,\n]+/).map(x => x.trim()).filter(Boolean); return v.length ? v : ['']; }).slice(0, p.n); });
        return Q;
    }
    async function checkNas(k, rows, phc) {
        const el = $('nmImpPhEst');
        if (!el) return;
        const tk = el._t = {}, names = rows.flatMap(r => { const Q = rowNames(r, phc); return [...Q.b, ...Q.a, ...Q.s].filter(Boolean); });
        if (!names.length) { el.innerHTML = '사진 이름이 적힌 칸이 없습니다.'; return; }
        const head = `사진 이름 <b>${names.length.toLocaleString()}개</b>를 기록에 넣습니다. 사진 파일은 회사 폴더에 그대로 둡니다.<br>`, st = NP() ? NP().status(k) : 'off';
        const btn = (t) => ` <button type="button" class="nm-imp-clr nas" id="nmImpNas">${t}</button>`;
        if (st !== 'ready') { el.innerHTML = head + (st === 'off' ? '이 기기에서는 사진이 있는지 확인할 수 없습니다. PC 크롬·엣지에서 보입니다.' : '사진 폴더를 연결하면 파일이 있는지 미리 확인합니다. 지금 연결하지 않아도 가져올 수 있습니다.' + btn(st === 'prompt' ? '사진 폴더 열기' : '사진 폴더 연결')); }
        else {
            el.innerHTML = head + '회사 폴더에서 찾는 중…';
            const c = await NP().check(k, names);
            if (el._t !== tk) return;
            el.innerHTML = head + (!c ? '<b class="nm-imp-red">회사 폴더를 읽지 못했습니다.</b>' + btn('다시 연결') : `회사 폴더 '${esc(NP().folderName(k))}' 의 사진 ${c.n.toLocaleString()}장에서 <b>${c.hit.toLocaleString()}개</b>를 찾았습니다.${c.miss.length ? ` <b class="nm-imp-red">못 찾음 ${c.miss.length.toLocaleString()}개</b> (예: ${c.miss.slice(0, 3).map(esc).join(', ')}) - 나중에 폴더에 넣으면 보입니다.` : ''}${c.dup ? `<br>같은 이름의 파일이 여러 폴더에 있는 것 ${c.dup}개는 첫 번째 것을 씁니다.` : ''}`);
        }
        const b = $('nmImpNas'); if (b) b.onclick = async () => { await NP().open(k); checkNas(k, rows, phc); };
    }
    // 올릴 사진 수와 용량 어림: 고르게 뽑은 6장을 실제로 줄여 봄
    async function estimatePhotos(S, k, rows, phc) {
        const el = $('nmImpPhEst');
        if (!el) return;
        const tk = el._t = {}, q = $('nmImpPhQ').value;
        let n = 0, miss = 0, over = 0; const all = [];
        rows.forEach(r => { const Q = rowPhotos(r, phc); miss += Q.miss; over += Q.over; ['b', 'a', 's'].forEach(s => { n += Q[s].length; all.push(...Q[s]); }); });
        if (!n) { el.innerHTML = `엑셀 칸에 적힌 이름과 맞는 사진이 없습니다${miss ? ` (이름 ${miss}개, 같은 이름의 파일을 찾지 못함)` : ''}.`; return; }
        el.textContent = `맞는 사진 ${n.toLocaleString()}장 · 용량을 재는 중…`;
        const smp = [...new Set([0, 1, 2, 3, 4, 5].map(i => all[Math.floor(i * (all.length - 1) / 5)]))];
        let sum = 0, c = 0;
        for (const e of smp) { try { sum += (await compressImg(new Blob([await e.ab()]), +q)).length; c++; } catch (er) {} if (el._t !== tk) return; }
        const mb = c ? sum / c * n / 1e6 : n * PH_MB;
        const have = Object.keys(KINDS).reduce((a, x) => a + phTotal(x), 0) * PH_MB;
        el.innerHTML = `맞는 사진 <b>${n.toLocaleString()}장</b>${miss ? ` · 파일 없음 ${miss}개` : ''}${over ? ` · 양식 칸보다 많아 빼는 사진 ${over}장` : ''}<br>줄여서 올리면 약 <b>${mbText(mb)}</b> (무료 저장 공간 1GB 의 ${(mb / 10).toFixed(mb < 100 ? 1 : 0)}%)${have >= 1 ? ` · 관망관리에 이미 있는 사진 약 ${mbText(have)}` : ''}${mb + have > 600 ? '<br><b class="nm-imp-red">용량이 커서 권하지 않습니다. 사진 크기를 [작게]로 하거나 꼭 필요한 칸만 고르세요.</b>' : ''}`;
    }
    let phBusy = false;
    window.addEventListener('beforeunload', (e) => { if (phBusy) { e.preventDefault(); e.returnValue = ''; } });
    // 사진 올리기: items = [기록 ID, async () => {b,a,s}(dataURL)]. 사진과 장수(ph)를 한 번에 써서, 끊겨도 올라간 것만 장수에 남고 다시 가져오면 이어짐
    async function putPhotos(k, items, say) {
        const db = getDb(), st = { done: 0, n: 0, miss: 0, err: 0, stop: false };
        phBusy = true;
        let batch = {}, size = 0, ids = [], cnt = 0, bad = 0;
        const flush = async () => {
            if (!ids.length) return;
            let ok = !db;
            for (let t = 0; db && !ok && t < 3; t++) {   // 잠깐 끊긴 것은 다시 해 봄
                if (t) await new Promise(r => setTimeout(r, 1500 * t));
                try { await Promise.race([db.ref().update(batch), new Promise((_, rj) => setTimeout(() => rj(new Error('timeout')), 90000))]); ok = true; } catch (e) { console.warn('[NetManage] 사진 저장 실패', e); if (/timeout|permission/i.test(String((e && (e.code || e.message)) || e))) break; }
            }
            if (ok) { st.done += ids.length; st.n += cnt; bad = 0; ids.forEach(([id, ph]) => { if (data[k][id]) data[k][id].ph = ph; photoCache.delete(id); }); } else { st.err += ids.length; bad++; }
            batch = {}; size = 0; ids = []; cnt = 0;
        };
        try {
            for (let q = 0; q < items.length && !st.stop && bad < 2; q++) {
                const [id, get] = items[q];
                const P = await get(st), old = (data[k][id] || {}).ph || {}, ph = { b: old.b || 0, a: old.a || 0, s: old.s || 0, t: new Date().toISOString() };
                ['b', 'a', 's'].forEach(s => { if (!P[s] || !P[s].length) return; batch[`${PHOTO_PATH}/${id}/${s}`] = P[s]; ph[s] = P[s].length; cnt += P[s].length; size += P[s].reduce((a, u) => a + u.length, 0); });
                batch[`${PATH}/${k}/${id}/ph`] = ph;
                ids.push([id, ph]);
                if (size > 4e6 || ids.length >= 10) await flush();
                if (say) say(q + 1, items.length, st);
            }
            await flush();
        } finally { phBusy = false; }
        st.left = items.length - st.done;
        return st;
    }

    // ───────────────────────── 레이어 기록 모두 지우기 · 되살리기 (2026-12-27 사용자 요청: 예전 자료를 클라우드에서 지우고 최신 파일로 바꾸기) ─────────────────────────
    // 관리자만. 먼저 백업 zip(기록 + 사진 원래 내용 그대로)을 PC 로 받고, 기록과 사진을 40건씩 함께 지움(중간에 끊겨도 짝이 맞음). 이력(history)은 남김.
    async function loadPhotosStrict(id) {
        for (let t = 0; ; t++) {
            try {
                const snap = await Promise.race([getDb().ref(PHOTO_PATH + '/' + id).once('value'), new Promise((_, rj) => setTimeout(() => rj(new Error('timeout')), 30000))]);
                const v = snap.val() || {}, arr = (x) => (Array.isArray(x) ? x : Object.values(x || {})).filter(u => typeof u === 'string' && u);
                return { b: arr(v.b), a: arr(v.a), s: arr(v.s) };
            } catch (e) { if (t >= 2) throw e; }
        }
    }
    async function backupZip(k, say) {
        const K = KINDS[k], recs = data[k] || {}, ids = Object.keys(recs), zip = new JSZip(), photos = {};
        let n = 0;
        const withPh = ids.filter(id => recs[id].ph && (recs[id].ph.b || recs[id].ph.a || recs[id].ph.s));
        await runPool(withPh.map(id => async () => {
            const P = await loadPhotosStrict(id), o = {};
            ['b', 'a', 's'].forEach(s => { o[s] = P[s].map((u, i) => { const m = /^data:([^;]+);base64,(.*)$/.exec(u); if (!m) return u; const f = `사진/${String(recs[id].no || id).replace(/[\\/:*?"<>|]/g, '_')}_${id}_${s}${i + 1}.${m[1] === 'image/png' ? 'png' : m[1] === 'image/webp' ? 'webp' : 'jpg'}`; zip.file(f, m[2], { base64: true, compression: 'STORE' }); n++; return f; }); });
            photos[id] = o;
        }), 4, (d, t) => say(`사진 받는 중… ${d}/${t}건`));
        if (Object.keys(photos).length !== withPh.length) throw new Error('사진을 모두 받지 못했습니다');
        const at = new Date();
        zip.file('nm_backup.json', JSON.stringify({ v: 1, kind: k, name: K.name, at: at.toISOString(), n: ids.length, photoN: n, records: recs, photos }), { compression: 'DEFLATE' });
        zip.file('읽어보기.txt', `\uFEFF${K.name} 백업 (${ids.length}건 · 사진 ${n}장)\r\n\r\n되살리기: 5.관망관리 → [가져오기]에서 이 zip 을 그대로 고르면 됩니다.\r\nnm_backup.json 과 사진 폴더의 이름은 바꾸지 마세요.\r\n`);
        say('zip 만드는 중…');
        const blob = await zip.generateAsync({ type: 'blob', streamFiles: true });
        const p2 = (x) => String(x).padStart(2, '0'), name = `${K.name}_백업_${today().replace(/-/g, '')}_${p2(at.getHours())}${p2(at.getMinutes())}.zip`;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = name;
        document.body.appendChild(a); a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 60000);
        return { name, n, size: blob.size };
    }
    async function openClear(k) {
        const K = KINDS[k];
        if (!isAdminUser()) { alert('모두 지우기는 관리자만 할 수 있습니다.'); return; }
        openModal(`${K.name} 모두 지우기`, '<div class="svm-note" id="nmClr">클라우드 기록을 받는 중…</div>', [{ label: '닫기' }]);
        const got = await need(15000), box = $('nmClr');
        if (!box) return;
        if (!got && getDb()) { box.textContent = '클라우드 기록을 받지 못했습니다. 인터넷 연결을 확인하고 다시 열어 주세요.'; return; }
        const ids = Object.keys(data[k] || {}), live = records(k), ph = phTotal(k), ap = live.filter(r => r.applied).length;
        if (!ids.length) { box.innerHTML = `${esc(K.name)}에 지울 기록이 없습니다.`; return; }
        const cnt = K.status.map(s => [s.n, live.filter(r => stKey(k, r) === s.k).length]).filter(x => x[1]).map(x => `${esc(x[0])} ${x[1]}`).join(' · ');
        box.outerHTML = `<div id="nmClr"><div class="nm-clr-big"><b>${esc(K.name)} ${live.length}건</b>${cnt ? ` (${cnt})` : ''}${ids.length > live.length ? ` · 삭제 표시된 ${ids.length - live.length}건` : ''}<br>사진 ${ph.toLocaleString()}장${ph ? ` (약 ${mbText(ph * PH_MB)})` : ''}</div>
            <div class="svm-note">클라우드에서 지워져 <b>모든 직원 화면에서 사라집니다.</b> 다른 관리 레이어와 관망도(관로·밸브)는 그대로입니다.${ap ? `<br>이 중 ${ap}건은 관망도에 이미 반영했습니다. 반영된 값은 관망도에 남습니다.` : ''}</div>
            <label class="nm-imp-chk"><input type="checkbox" id="nmClrBak" checked> <b>지우기 전에 백업 zip 을 PC 로 받기</b> <span class="nm-imp-sub">되돌리려면 이 파일이 필요합니다. [가져오기]에 넣으면 사진까지 그대로 되살아납니다</span></label>
            <div class="svm-row"><span class="svm-lbl">확인</span><input class="svm-input" id="nmClrTxt" placeholder="지우려면 '지우기' 라고 적으세요" autocomplete="off"></div>
            <button type="button" class="svm-btn danger" id="nmClrRun" disabled><i class="fa-solid fa-trash"></i> ${ids.length}건 모두 지우기</button>
            <div class="svm-note" id="nmClrMsg"></div></div>`;
        const run = $('nmClrRun'), txt = $('nmClrTxt'), msg = (t) => { const m = $('nmClrMsg'); if (m) m.innerHTML = t; };
        txt.oninput = () => { run.disabled = txt.value.trim() !== '지우기'; };
        run.onclick = async () => {
            const by = askName('지우기');
            if (!by) return;
            run.disabled = txt.disabled = true;
            let bak = null;
            if ($('nmClrBak').checked) {
                try { bak = await backupZip(k, (t) => msg(esc(t))); } catch (e) { console.warn('[NetManage] 백업 실패', e); msg('<b class="nm-imp-red">백업을 다 받지 못해 지우지 않았습니다.</b> 인터넷 연결을 확인하고 다시 해 주세요.'); run.disabled = txt.disabled = false; return; }
                if (!confirm(`백업 파일을 내려받았습니다.\n${bak.name} (${mbText(bak.size / 1e6)}, 사진 ${bak.n}장)\n\n다운로드 폴더에 파일이 있는지 확인한 뒤 [확인]을 누르면 ${K.name} ${ids.length}건을 지웁니다.`)) { msg('지우지 않았습니다. 백업 파일은 받아 두었습니다.'); run.disabled = txt.disabled = false; return; }
            }
            let done = 0, res = 'ok';
            for (let i = 0; i < ids.length && (res === 'ok' || res === 'local'); i += 40) {
                const u = {}, part = ids.slice(i, i + 40);
                part.forEach(id => { u[`${PATH}/${k}/${id}`] = null; u[`${PHOTO_PATH}/${id}`] = null; });
                if (i + 40 >= ids.length) u[`${BASE}/recent/${newKey('CLEAR')}`] = { fid: 'CLEAR', at: new Date().toISOString(), by, layer: K.name, code: '', summary: `전체 삭제 ${ids.length}건${ph ? ` (사진 ${ph}장)` : ''}` };
                res = await writeUpdates(u, 30000);
                if (res === 'ok' || res === 'local') { part.forEach(id => { delete data[k][id]; photoCache.delete(id); }); done += part.length; msg(`지우는 중… ${done}/${ids.length}건`); }
            }
            selectedId = null; saveCache(); refreshAll();
            if (document.querySelector('#facilityDetailContent[data-owner^="nm:"]') && typeof window.closeSidePanel === 'function') window.closeSidePanel();
            if (done < ids.length) { msg(`<b class="nm-imp-red">${done}건을 지우고 멈췄습니다 (남은 기록 ${ids.length - done}건).</b> 인터넷 연결이나 권한을 확인하고 창을 다시 열어 이어서 지워 주세요.`); return; }
            msg(`<b>${done}건을 지웠습니다.</b>${bak ? ` 백업: ${esc(bak.name)}` : ''}<br><button type="button" class="svm-btn primary" id="nmClrNext"><i class="fa-solid fa-file-import"></i> 최신 파일 올리기</button>`);
            $('nmClrNext').onclick = () => openImport(k);
        };
    }
    // 클라우드 사진을 회사 폴더로 옮기기 (2026-12-28): 폴더에 쓰고 다시 읽어 확인한 것만 클라우드에서 지움
    function openMovePhotos() {
        const ks = Object.keys(KINDS).filter(k => KINDS[k].photos && NP() && NP().isOwner(k) && NP().status(k) === 'ready');
        if (!ks.length) { alert('폴더가 연결된 레이어 가운데 옮길 권한이 있는 것이 없습니다 (관리자 또는 담당자).'); return; }
        const thisY = String(new Date().getFullYear()), yOf = (r) => String((r.f || {}).date || r.createdAt || '').slice(0, 4) || '날짜 없음';
        openModal('클라우드 사진을 회사 폴더로 옮기기', `<div class="svm-note">고른 기록의 사진을 회사 폴더에 저장하고, 제대로 저장됐는지 확인한 뒤 클라우드에서 지웁니다. 대장에서는 그대로 보이지만 <b>휴대폰에서는 보이지 않게 됩니다.</b></div>
            <div class="svm-row"><span class="svm-lbl">레이어</span><select class="svm-input" id="nmMvK">${ks.map(k => `<option value="${k}" ${k === activeLayer ? 'selected' : ''}>${esc(KINDS[k].name)}</option>`).join('')}</select></div>
            <div id="nmMvY"></div><label class="nm-imp-chk"><input type="checkbox" id="nmMvDone" checked> 처리가 끝난 것만 <span class="nm-imp-sub" id="nmMvSt"></span></label>
            <div class="nm-imp-now" id="nmMvN"></div>
            <button type="button" class="svm-btn primary" id="nmMvRun"><i class="fa-solid fa-right-left"></i> 옮기기</button> <button type="button" class="svm-btn" id="nmMvStop" hidden>멈추기</button><div class="svm-note" id="nmMvMsg"></div>`, [{ label: '닫기' }]);
        const cur = () => $('nmMvK').value, all = () => records(cur()).filter(hasPh);
        const list = () => { const ys = new Set([...document.querySelectorAll('#nmMvY input:checked')].map(x => x.value)), d = $('nmMvDone').checked; return all().filter(r => ys.has(yOf(r)) && (!d || !['todo', 'hold', 'check'].includes(stKey(cur(), r)))); };
        const count = () => { const l = list(), n = l.reduce((a, r) => a + (r.ph.b || 0) + (r.ph.a || 0) + (r.ph.s || 0), 0); $('nmMvN').innerHTML = `옮길 기록 <b>${l.length}건</b> · 사진 ${n.toLocaleString()}장 (약 ${mbText(n * PH_MB)})`; $('nmMvRun').disabled = !l.length; };
        const years = () => {
            const c = {}; all().forEach(r => { c[yOf(r)] = (c[yOf(r)] || 0) + 1; });
            $('nmMvY').innerHTML = `<div class="nas-years">${Object.keys(c).sort().map(y => `<label class="nm-imp-chk"><input type="checkbox" value="${esc(y)}" ${y < thisY ? 'checked' : ''}> ${esc(y)}${/^\d/.test(y) ? '년' : ''} ${c[y]}건</label>`).join('') || '클라우드에 사진이 있는 기록이 없습니다.'}</div>`;
            $('nmMvSt').textContent = KINDS[cur()].status.filter(s => !['todo', 'hold', 'check'].includes(s.k)).map(s => s.n).join('·');
            document.querySelectorAll('#nmMvY input').forEach(x => x.onchange = count);
            count();
        };
        $('nmMvK').onchange = years; $('nmMvDone').onchange = count; years();
        $('nmMvRun').onclick = async () => {
            const k = cur(), K = KINDS[k], l = list(), msg = (t) => { const m = $('nmMvMsg'); if (m) m.innerHTML = t; };
            if (!await NP().allowWrite(k)) { msg('폴더에 저장하도록 허용해 주세요. NAS 에서 이 계정에 [읽기 쓰기] 권한도 있어야 합니다.'); return; }
            if (!confirm(`${K.name} ${l.length}건의 사진을 회사 폴더로 옮기고 클라우드에서 지울까요?\n옮긴 뒤에는 휴대폰에서 보이지 않습니다.`)) return;
            const by = askName('옮기기');
            if (!by) return;
            let stop = false, done = 0, n = 0, err = '', skip = 0;
            const sb = $('nmMvStop'); sb.hidden = false; sb.onclick = () => { stop = true; sb.disabled = true; };
            $('nmMvRun').disabled = true; phBusy = true;
            try {
                for (const r of l) {
                    if (stop) break;
                    const raw = data[k][r.id], was = JSON.stringify(raw), P = await loadPhotosStrict(r.id), pf = { b: pfOf(raw, 'b'), a: pfOf(raw, 'a'), s: pfOf(raw, 's') };
                    let c = 0;
                    for (const s of ['b', 'a', 's']) for (let i = 0; i < P[s].length; i++) {
                        const m = /^data:image\/(\w+);base64,(.*)$/.exec(P[s][i]);
                        if (!m) throw new Error('사진 형식을 알 수 없습니다 (' + r.no + ')');
                        const bin = atob(m[2]), u8 = Uint8Array.from(bin, x => x.charCodeAt(0));
                        const p = await NP().save(k, nasPhotoPath(k, raw, s, i, m[1]), u8);
                        const h = pf[s].indexOf(''); if (h >= 0) pf[s][h] = p; else pf[s].push(p);
                        c++;
                    }
                    if (!c || JSON.stringify(data[k][r.id]) !== was) { skip++; continue; }      // 그새 누가 고친 기록은 그대로 둠
                    const now = new Date().toISOString(), ph = { b: 0, a: 0, s: 0 }, np = pfPack(pf), u = {};
                    u[`${PATH}/${k}/${r.id}/pf`] = np; u[`${PATH}/${k}/${r.id}/ph`] = ph; u[`${PHOTO_PATH}/${r.id}`] = null;
                    u[`${BASE}/history/${r.id}/${newKey(r.id)}`] = { at: now, by, layer: K.name, code: r.no || '', manage: k, created: false, changes: { pf: { from: '클라우드', to: `회사 폴더 ${c}장` } }, memo: '', photos: 0 };
                    const res = await writeUpdates(u, 30000);
                    if (res !== 'ok') throw new Error('클라우드에 저장하지 못했습니다');
                    if (data[k][r.id]) { data[k][r.id].pf = np; data[k][r.id].ph = ph; }
                    photoCache.delete(r.id); done++; n += c;
                    msg(`옮기는 중… ${done}/${l.length}건 (사진 ${n}장)`);
                }
            } catch (e) { console.warn('[NetManage] 사진 옮기기 실패', e); err = (e && e.name === 'NotAllowedError' ? '폴더에 쓸 수 없습니다 (NAS 의 [읽기 쓰기] 권한을 확인하세요)' : (e && e.message) || String(e)); }
            phBusy = false;
            if (done) await writeUpdates({ [`${BASE}/recent/${newKey('MOVE')}`]: { fid: 'MOVE', at: new Date().toISOString(), by, layer: K.name, code: '', summary: `클라우드 사진 ${n}장을 회사 폴더로 옮김 (${done}건)` } });
            saveCache(); refreshAll();
            if (!$('nmMvY')) return;
            sb.hidden = true; sb.disabled = false; years();
            msg(`<b>${done}건 · 사진 ${n}장을 옮겼습니다.</b>${skip ? ` 그새 바뀐 기록 ${skip}건은 그대로 두었습니다.` : ''}${err ? `<br><b class="nm-imp-red">멈췄습니다: ${esc(err)}</b> 옮기지 못한 사진은 클라우드에 그대로 있습니다.` : stop ? ' 멈췄습니다. 나머지는 클라우드에 그대로 있습니다.' : ''}`);
        };
    }
    async function showRestore(S) {
        const step = $('nmImpStep');
        let B;
        try { B = JSON.parse(await S.backup.tx()); if (!KINDS[B.kind] || !B.records) throw new Error('형식'); } catch (e) { step.innerHTML = '<div class="svm-note nm-imp-join warn">백업 파일을 읽지 못했습니다.</div>'; return; }
        const k = B.kind, K = KINDS[k];
        await need(15000);
        const ids = Object.keys(B.records), add = ids.filter(id => !(data[k] || {})[id]), at = new Date(B.at);
        const all = [...S.srcs, ...S.dirs], file = (f) => all.find(x => x.name === f || x.name.endsWith('/' + f));
        step.innerHTML = `<div class="svm-note nm-imp-shp"><b>${esc(K.name)} 백업</b> · ${at.toLocaleString('ko-KR')} · ${ids.length}건 · 사진 ${B.photoN || 0}장<br>지금 없는 <b>${add.length}건</b>을 그때 내용 그대로 되살립니다.${ids.length - add.length ? ` 이미 있는 ${ids.length - add.length}건은 지금 내용을 그대로 둡니다.` : ''}${records(k).length - (ids.length - add.length) > 0 ? '<br>백업 뒤에 새로 넣은 기록도 그대로 남습니다. 통째로 되돌리려면 먼저 모두 지우고 되살리세요.' : ''}</div>
            <button type="button" class="svm-btn primary" id="nmImpRun" ${add.length && isAdminUser() ? '' : 'disabled'}><i class="fa-solid fa-rotate-left"></i> ${add.length}건 되살리기</button>${isAdminUser() ? '' : ' <span class="nm-imp-sub">관리자만 할 수 있습니다</span>'}<div id="nmImpResult" class="svm-note"></div>`;
        $('nmImpRun').onclick = async () => {
            const by = askName('되살리기');
            if (!by) return;
            const btn = $('nmImpRun'), say = (t) => { const r = $('nmImpResult'); if (r) r.innerHTML = t; };
            btn.disabled = true; say('저장 중…');
            const u = {}, put = {};
            add.forEach(id => { const r = JSON.parse(JSON.stringify(B.records[id])); if (B.photos && B.photos[id]) delete r.ph; put[id] = r; u[`${PATH}/${k}/${id}`] = r; });
            u[`${BASE}/recent/${newKey('RESTORE')}`] = { fid: 'RESTORE', at: new Date().toISOString(), by, layer: K.name, code: '', summary: `백업에서 되살림 ${add.length}건 추가` };
            const res = await writeUpdates(u, 30000);
            if (res === 'error' || res === 'timeout') { btn.disabled = false; say('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'); return; }
            Object.assign(data[k], put); saveCache(); refreshAll();
            let miss = 0;
            const toUrl = async (f) => { if (/^data:/.test(f)) return f; const e = file(f); if (!e) { miss++; return null; } const mime = /\.png$/i.test(f) ? 'image/png' : /\.webp$/i.test(f) ? 'image/webp' : 'image/jpeg'; const b64 = e.b64 ? await e.b64() : await new Promise(async (r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(new Blob([await e.ab()])); }); return `data:${mime};base64,${b64}`; };
            const items = add.filter(id => B.photos && B.photos[id]).map(id => [id, async () => { const o = {}; for (const s of ['b', 'a', 's']) o[s] = (await Promise.all((B.photos[id][s] || []).map(toUrl))).filter(Boolean); return o; }]);
            const st = items.length ? await putPhotos(k, items, (d, n) => say(`사진 되살리는 중… ${d}/${n}건`)) : { n: 0, left: 0 };
            saveCache(); refreshAll();
            say(`<b>${add.length}건을 되살렸습니다.</b> 사진 ${st.n}장${miss ? ` (zip 에 없는 사진 ${miss}장)` : ''}${st.left ? ` <b class="nm-imp-red">· 사진을 못 올린 기록 ${st.left}건</b>` : ''}`);
        };
    }
    // WKT(POINT·LINESTRING, MULTI 는 이어 붙임) → g. 값이 경위도 범위면 위경도(x=경도), 아니면 TM(lon0)
    function parseWkt(str, lon0) {
        const m = String(str || '').trim().match(/^(MULTI)?(POINT|LINESTRING)\s*\((.*)\)$/i);
        if (!m) return null;
        let pts = m[3].replace(/[()]/g, ' ').split(',').map(t => t.trim().split(/\s+/).map(Number)).filter(p => p.length >= 2 && isFinite(p[0]) && isFinite(p[1]));
        if (!pts.length) return null;
        pts = pts.map(p => (Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90 ? [p[1], p[0]] : tmToWgs(p[0], p[1], lon0))).map(p => [r7(p[0]), r7(p[1])]);
        if (!pts.every(p => p[0] > 33 && p[0] < 39 && p[1] > 124 && p[1] < 132)) return null;
        if (/POINT/i.test(m[2])) return { t: 'pt', lat: pts[0][0], lng: pts[0][1] };
        return pts.length >= 2 ? { t: 'ln', c: pts } : null;
    }
    // 같은 기록 판단: 번호(탐사번호 등)가 있으면 번호+연도, 없으면 날짜·주소·내용 첫 줄·구분
    function impSig(f) {
        f = f || {};
        if (f.sno) return `n|${String(f.sno).trim()}|${String(f.date || '').slice(0, 4)}`;
        return ['d', f.date || '', normAddr(f.addr || ''), String(f.content || f.memo || '').split('\n')[0].trim(), f.gubun || ''].join('|');
    }
    // 같은 모양인지 (위경도 1e-6° ≈ 0.1m 안)
    function sameGeom(a, b) {
        if (!a || !b || a.t !== b.t) return !a && !b;
        const near = (p, q) => Math.abs(p[0] - q[0]) < 1e-6 && Math.abs(p[1] - q[1]) < 1e-6;
        if (a.t === 'pt') return near([a.lat, a.lng], [b.lat, b.lng]);
        return a.c && b.c && a.c.length === b.c.length && a.c.every((p, i) => near(p, b.c[i]));
    }
    async function runImport(k, fileName, headers, rows, phSl, opt) {
        const K = KINDS[k];
        phSl = phSl || [];
        opt = opt || {};
        const recI = opt.recI ?? -1, mngI = opt.mngI ?? -1, isShp = !!opt.shp;
        const doUpd = recI >= 0 && !!$('nmImpUpd') && $('nmImpUpd').checked;
        const addrFd = K.fields.find(x => x.auto === 'addr');
        const doAddr = !!addrFd && !!$('nmImpAddr') && $('nmImpAddr').checked && !!(mm() && mm().resolveAddressAt);
        const autoFds = K.fields.filter(fd => ['mat', 'dia', 'dep'].includes(fd.auto));
        let updated = 0, same = 0;
        const addrQ = [];   // 주소 찾을 기록 [저장 경로, 위도, 경도]
        const usedNos = new Set(Object.values(data[k] || {}).map(r => r && r.no).filter(Boolean));
        const noRe = new RegExp(`^${K.prefix}-\\d{4}-\\d{3,}$`);
        // 같은 번호 기존 기록 색인 (sno → 기록 ID 들)
        const doMerge = !!$('nmImpMerge') && $('nmImpMerge').checked;
        const normSno = (s) => String(s || '').trim().replace(/\.0+$/, '').replace(/^0+(?=\d)/, '');
        const snoIdx = new Map(), merged = new Set();
        const snoYear = (id) => String(((data[k][id] || {}).f || {}).date || '').slice(0, 4);
        if (doMerge) Object.keys(data[k] || {}).forEach(id => { const r = data[k][id]; const s = r && !r.deleted && r.f && normSno(r.f.sno); if (s) { if (!snoIdx.has(s)) snoIdx.set(s, []); snoIdx.get(s).push(id); } });
        const col = (key) => parseInt(($('nmImpC_' + key) || {}).value || '-1', 10);
        const loc = $('nmImpLoc').value;
        const xi = parseInt($('nmImpX').value, 10), yi = parseInt($('nmImpY').value, 10);
        const wi = parseInt(($('nmImpW') || {}).value || '-1', 10);
        const lon0 = loc === 'tm5186' ? 127 : 129;
        const skipDup = !$('nmImpSkip') || $('nmImpSkip').checked;
        // 클라우드 기록을 못 받은 채로 넣으면 같은 자료가 두 번 들어갈 수 있음
        if (getDb() && !await need(10000)) { alert('클라우드에 있는 기록을 받지 못했습니다. 인터넷 연결을 확인한 뒤 다시 눌러 주세요.'); return; }
        const by = askName('가져오기');
        if (!by) return;
        const btn = $('nmImpRun');
        btn.disabled = true;
        const res = $('nmImpResult');
        const now = new Date().toISOString();
        const doneSt = K.status.find(x => x.k === 'done') || K.status[K.status.length - 1];
        const updates = {};
        let found = 0, noLoc = 0, skipped = 0, phMiss = 0, added = 0;
        const base = Date.now();
        const usedNo = new Map();
        const have = new Map();   // 같은 기록 판단 → 기록 ID
        if (skipDup) Object.keys(data[k] || {}).forEach(id => { const r = data[k][id]; if (r && !r.deleted) have.set(impSig(r.f), id); });
        const phQueue = [];   // [id, {b:[파일], a:[], s:[]}] · phSl = [{k 칸, n 최대 장수, c:[열]}]
        let phOver = 0, linked = 0;
        // 회사 폴더에 둔 사진 이름: 클라우드 사진이 이미 있는 칸은 그대로 → 바뀐 pf (안 바뀌면 null)
        const newPf = (raw, row) => {
            if (!opt.nas) return null;
            const Q = rowNames(row, opt.nas), old = raw || {}, P = {};
            ['b', 'a', 's'].forEach(s => { P[s] = Q[s].some(Boolean) && !(old.ph && old.ph[s]) ? Q[s] : pfOf(old, s); });
            const pf = pfPack(P);
            if (!pf || JSON.stringify(pf) === JSON.stringify(pfPack({ b: pfOf(old, 'b'), a: pfOf(old, 'a'), s: pfOf(old, 's') }))) return null;
            linked += pfN({ pf }) - pfN(old);
            return pf;
        };
        // 다른 내용은 그대로 두고 pf 만 (같은 기록을 통째로 쓰는 경우와 겹치지 않게)
        const setPf = (id, pf) => { const p = `${PATH}/${k}/${id}`; if (updates[p]) updates[p].pf = pf; else pfOnly.set(id, pf); };
        const pfOnly = new Map();
        // 이미 사진이 있는 칸은 그대로 두고 빈 칸만
        const queuePh = (id, row, old) => {
            if (!phSl.length) return;
            const Q = rowPhotos(row, phSl);
            phMiss += Q.miss; phOver += Q.over;
            if (old) ['b', 'a', 's'].forEach(s => { if (old[s]) Q[s] = []; });
            if (Q.b.length + Q.a.length + Q.s.length) phQueue.push([id, Q]);
        };
        // 관리번호: 연도별로 이어서 부여 (이미 쓴 번호는 건너뜀)
        const allocNo = (y) => {
            let no;
            do {
                if (!usedNo.has(y)) { const n = nextNo(k, `${y}-01-01`); usedNo.set(y, parseInt(n.slice(-3), 10)); } else usedNo.set(y, usedNo.get(y) + 1);
                no = `${K.prefix}-${y}-${String(usedNo.get(y)).padStart(3, '0')}`;
            } while (usedNos.has(no));
            usedNos.add(no);
            return no;
        };
        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            const f = {};
            K.fields.forEach(fd => {
                const c = col(fd.k);
                if (c < 0) return;
                let v = cellText(row[c]);
                if (fd.type === 'date') { v = normDate(row[c]); if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) v = ''; }   // '미수리' 같은 글자는 날짜로 넣지 않음
                if (fd.type === 'num' || fd.num) v = v.replace(/,/g, '').replace(/\s*(mm|m)$/i, '');   // '100mm' → 100, '6 m' → 6
                if (fd.type === 'area' && isShp) v = v.replace(/\s+\/\s+/g, '\n');   // SHP 내보내기에서 여러 줄을 ' / ' 로 이었던 것을 다시 줄로
                if (v) f[fd.k] = v;
            });
            let recId = recI >= 0 ? cellText(row[recI]) : '';
            let prevRaw = doUpd && recId && data[k] && data[k][recId] && !data[k][recId].deleted ? data[k][recId] : null;
            let fillOnly = false;
            // 같은 번호(탐사번호 등)의 기존 기록에 채우기 (2026-12-08): 연도가 둘 다 있으면 같은 해만, 후보가 하나일 때만
            if (!prevRaw && doMerge && f.sno) {
                const y = String(f.date || '').slice(0, 4);
                const cand = (snoIdx.get(normSno(f.sno)) || []).filter(id => !merged.has(id) && (!y || !snoYear(id) || snoYear(id) === y));
                if (cand.length === 1) { recId = cand[0]; prevRaw = data[k][recId]; fillOnly = true; merged.add(recId); }
            }
            if (!prevRaw && skipDup && have.has(impSig(f))) { const hid = have.get(impSig(f)), pf = newPf(data[k][hid], row); queuePh(hid, row, data[k][hid].ph || {}); if (pf) setPf(hid, pf); skipped++; continue; }
            const stc = col('_st');
            const stv = stc >= 0 ? cellText(row[stc]) : '';
            const exact = K.status.find(x => stv && stv.includes(x.n));
            const st = exact ? exact.k : (stv && stv.includes('완료') ? doneSt.k : (k === 'leak' && /오탐|아님|없음/.test(stv) ? 'false' : K.status[0].k));
            let g = null, ref = null;
            try {
                if (wi >= 0) g = parseWkt(cellText(row[wi]), lon0);
                if (g) {}
                else if ((loc === 'latlng') && xi >= 0 && yi >= 0) {
                    const la = parseFloat(cellText(row[xi])), ln = parseFloat(cellText(row[yi]));
                    if (la > 33 && la < 39 && ln > 124 && ln < 132) g = { t: 'pt', lat: r7(la), lng: r7(ln) };
                } else if ((loc === 'tm' || loc === 'tm5186') && xi >= 0 && yi >= 0) {
                    const x = parseFloat(cellText(row[xi])), y = parseFloat(cellText(row[yi]));
                    if (x > 0 && y > 0) {
                        const p = tmToWgs(x, y, lon0);
                        if (p[0] > 33 && p[0] < 39 && p[1] > 124 && p[1] < 132) g = { t: 'pt', lat: r7(p[0]), lng: r7(p[1]) };
                    }
                } else if (loc === 'ftr' && f.ref) {
                    const it = await ftrLookup(f.ref);
                    if (it) {
                        const cs = it.brk ? window.gisLongPart(it) : it.coordinates || it.c;
                        g = cs && cs.length >= 2 ? { t: 'ln', c: cs.map(p => [r7(p[0]), r7(p[1])]) } : { t: 'pt', lat: r7(it.lat), lng: r7(it.lng) };
                        const ri = refInfo(it);
                        ref = { id: ri.id, layer: ri.layer, code: ri.code };
                        if (!f.mat && ri.mat) f.mat = ri.mat;
                        if (!f.dia && ri.dia) f.dia = ri.dia;
                    }
                } else if (loc === 'addr' && f.addr) {
                    const c = addrLookup(f.addr);
                    if (c) g = { t: 'pt', lat: r7(c.lat), lng: r7(c.lng) };
                }
                // 관리번호가 있으면 원본 시설과 연결만 (위치는 위에서 정한 것)
                if (!ref && f.ref && loc !== 'ftr' && /^\s*\d+(\.0+)?\s*$/.test(f.ref)) {
                    const it = await ftrLookup(f.ref);
                    if (it) {
                        const ri = refInfo(it); ref = { id: ri.id, layer: ri.layer, code: ri.code };
                        if (!prevRaw) autoFds.forEach(fd => { if (!f[fd.k] && ri[fd.auto] && String(ri[fd.auto]).trim() !== '0') f[fd.k] = fd.auto === 'mat' ? (normMat(ri.mat) || ri.mat) : (isFinite(+ri[fd.auto]) ? String(Math.round(+ri[fd.auto] * 100) / 100) : String(ri[fd.auto])); });   // 관망도현황 관종·관경·심도는 연결한 관로에서
                    }
                }
                if (f.ref) f.ref = f.ref.replace(/\.0+$/, '');
            } catch (e) {}
            // 기록 ID 가 같은 기록 고치기 (파일에 있는 항목만 바꿈, 빈 칸 = 지움)
            if (prevRaw) {
                queuePh(recId, row, prevRaw.ph || {});
                const prev = normRec(k, { id: recId, ...prevRaw });
                const nf = { ...(prev.f || {}) };
                const isNum = (fd) => fd.type === 'num' || !!fd.num;
                const sameNum = (a, b) => a !== '' && b !== '' && isFinite(+a) && isFinite(+b) && Math.abs(+a - +b) < 1e-6 * Math.max(1, Math.abs(+a));   // 2.0 = 2, 0.70000001 = 0.7
                K.fields.forEach(fd => {
                    if (col(fd.k) < 0) return;
                    if (!f[fd.k]) { if (!fillOnly) delete nf[fd.k]; }   // 번호로 채울 때는 빈 칸이면 원래 값 그대로
                    else if (!(isNum(fd) && sameNum(String(nf[fd.k] ?? ''), f[fd.k]))) nf[fd.k] = f[fd.k];
                });
                const changes = {};
                K.fields.forEach(fd => { const a = String((prev.f || {})[fd.k] || ''), b = String(nf[fd.k] || ''); if (a !== b) changes[fd.k] = { from: a, to: b }; });
                const nst = stc >= 0 && stv ? st : stKey(k, prev);
                if (stKey(k, prev) !== nst) changes.st = { from: statusOf(k, prev.st).n, to: statusOf(k, nst).n };
                let ng = prevRaw.g || null;
                if (g && !(fillOnly && prevRaw.g) && !sameGeom(prevRaw.g, g)) { ng = g; changes.g = { from: '', to: g.t === 'pt' ? '위치 이동' : '모양 바뀜' }; if (g.t === 'ln' && col('len') < 0 && K.fields.some(x => x.k === 'len')) nf.len = (Math.round(lengthM(g.c) * 10) / 10).toString(); }
                const pf = newPf(prevRaw, row);
                if (!Object.keys(changes).length) { if (pf) setPf(recId, pf); same++; continue; }
                const out = { ...prevRaw, f: nf, st: nst, g: ng, at: now, by };
                if (pf) { out.pf = pf; changes.pf = { from: `${pfN(prevRaw)}장`, to: `${pfN({ pf })}장` }; }
                // 가져오기로 만든 기록의 관리번호 연도가 새 날짜와 다르면 그 해 번호로 다시 (예: 날짜 없이 L-2026 → 탐사일시 2025 → L-2025)
                const ny = String(nf.date || '').slice(0, 4);
                if (prevRaw.imp && /^\d{4}$/.test(ny) && out.no && out.no.split('-')[1] !== ny) { usedNos.delete(out.no); out.no = allocNo(ny); changes.no = { from: prevRaw.no, to: out.no }; }
                updates[`${PATH}/${k}/${recId}`] = JSON.parse(JSON.stringify(out));
                const hk = newKey(recId);
                updates[`${BASE}/history/${recId}/${hk}`] = { at: now, by, layer: K.name, code: out.no || '', manage: k, created: false, changes, memo: `${isShp ? 'SHP' : '엑셀'} 가져오기로 ${fillOnly ? '채움' : '고침'}`, photos: 0 };
                updated++;
                continue;
            }
            if (g) {
                found++;
                const c = centerOf(g);
                if (!f.blk && mm() && mm().findContainingBlock) f.blk = mm().findContainingBlock(c[0], c[1]) || '';
                if (g.t === 'ln' && !f.len && K.fields.some(x => x.k === 'len')) f.len = (Math.round(lengthM(g.c) * 10) / 10).toString();
            } else noLoc++;
            // 관리번호: 연도별로 이어서 부여
            // (이 프로그램에서 내보낸 파일의 관리번호 MNG_NO 는 겹치지 않으면 그대로)
            const y = String(f.date || '').slice(0, 4) || String(new Date().getFullYear());
            const mv = mngI >= 0 ? cellText(row[mngI]) : '';
            let no = '';
            if (noRe.test(mv) && !usedNos.has(mv)) { no = mv; usedNos.add(no); }
            else no = allocNo(y);
            // 기록 ID: 내보낸 파일의 REC_ID 가 여기 없으면 그대로 씀(다른 곳에서 옮겨 올 때 연결 유지)
            const id = (recId && /^[A-Z][A-Z0-9]{4,}$/.test(recId) && !(data[k] || {})[recId] && !updates[`${PATH}/${k}/${recId}`]) ? recId : K.prefix + (base + i).toString(36).toUpperCase();
            if (doAddr && g && !f[addrFd.k]) { const c = centerOf(g); if (c) addrQ.push([`${PATH}/${k}/${id}`, c[0], c[1]]); }
            queuePh(id, row, null);
            const rec = { no, st, g, ref, f, createdAt: now, createdBy: by, at: now, by, imp: { file: fileName, row: i + 1 } };
            const pf = newPf(null, row); if (pf) rec.pf = pf;
            updates[`${PATH}/${k}/${id}`] = JSON.parse(JSON.stringify(rec));
            added++;
            if (i % 200 === 0) { res.textContent = `준비 중… ${i + 1}/${rows.length}`; await new Promise(r => setTimeout(r, 0)); }
        }
        pfOnly.forEach((pf, id) => { const p = `${PATH}/${k}/${id}`; if (updates[p]) updates[p].pf = pf; else updates[p + '/pf'] = pf; });
        if (!added && !updated && !phQueue.length && !pfOnly.size) { btn.disabled = false; res.innerHTML = `<b>새로 넣거나 고칠 기록이 없습니다.</b>${skipped ? ` 이미 들어 있는 기록 ${skipped}건을 건너뛰었습니다.` : ''}${same ? ` 이미 들어 있는 ${same}건은 바뀐 내용이 없습니다.` : ''}`; return; }
        // 비어 있는 주소: 위치로 찾아 채움 (6곳씩 함께, 한 곳 5초까지)
        if (addrQ.length) {
            const m = mm();
            await runPool(addrQ.map(([p, la, ln]) => async () => {
                const ad = await Promise.race([m.resolveAddressAt(la, ln), new Promise(r => setTimeout(() => r(null), 5000))]);
                let a = ad ? (K.addrPref === 'parcel' ? (ad.parcel || ad.road) : (ad.road || ad.parcel)) || (ad.nearRoad ? '인근 ' + ad.nearRoad : '') : '';
                if (K.addrPref === 'parcel') a = shortAddr(a);
                if (a && updates[p]) { updates[p].f = updates[p].f || {}; updates[p].f[addrFd.k] = a; }
            }), 6, (d, n) => { res.textContent = `주소 찾는 중… ${d}/${n}`; });
        }
        const key = newKey('IMPORT');
        const src = opt.src || (isShp ? 'SHP' : '엑셀');
        updates[`${BASE}/recent/${key}`] = { fid: 'IMPORT', at: now, by, layer: K.name, code: fileName, summary: `${src} 가져오기${added ? ` ${added}건` : ''}${updated ? ` · 고침 ${updated}건` : ''}${phQueue.length ? ` (사진 ${phQueue.length}건)` : ''}${linked ? ` (회사 폴더 사진 ${linked}장)` : ''}` };
        res.textContent = '저장 중…';
        const result = await writeUpdates(updates, 40000);
        if (result === 'error') { btn.disabled = false; res.textContent = '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'; return; }
        Object.keys(updates).forEach(p => {
            if (!p.startsWith(PATH + '/')) return;
            if (p.endsWith('/pf')) { const r = data[k][p.split('/').slice(-2)[0]]; if (r) r.pf = updates[p]; return; }
            const id = p.split('/').pop();
            data[k][id] = updates[p];
        });
        saveCache();
        refreshAll();
        // 사진: 한 장씩 줄여서 묶음으로 저장 (멈추거나 끊기면 다시 가져오기 할 때 이어서)
        let ps = { n: 0, left: 0 };
        if (phQueue.length) {
            const q = +(($('nmImpPhQ') || {}).value || 1024);
            const items = phQueue.map(([id, Q]) => [id, async () => {
                const P = { b: [], a: [], s: [] };
                for (const sk of ['b', 'a', 's']) for (const ent of Q[sk]) { try { P[sk].push(await compressImg(new Blob([await ent.ab()]), q)); } catch (e) { phMiss++; } }
                return P;
            }]);
            res.innerHTML = `<b>글자와 위치는 저장했습니다.</b> <span id="nmImpPg"></span> <button type="button" class="svm-btn" id="nmImpStop">사진 멈추기</button><br>다 올릴 때까지 이 창을 닫지 마세요.`;
            const t0 = Date.now();
            let cur = null;
            $('nmImpStop').onclick = () => { if (cur) cur.stop = true; };
            ps = await putPhotos(k, items, (d, n, st) => { cur = st; const pg = $('nmImpPg'), left = (Date.now() - t0) / d * (n - d) / 1000; if (pg) pg.textContent = `사진 올리는 중… ${d}/${n}건 (남은 시간 약 ${left > 90 ? Math.round(left / 60) + '분' : Math.max(1, Math.round(left)) + '초'})`; });
            saveCache();
            refreshAll();
        }
        btn.disabled = false;
        res.innerHTML = `<b>${added ? `${added}건을 가져왔습니다.` : !updated ? (phQueue.length ? '사진을 넣었습니다.' : '사진 이름을 넣었습니다.') : ''}${updated ? ` ${updated}건을 고쳤습니다.` : ''}</b>${added ? ` 위치 찾음 ${found}건 · 위치 없음 ${noLoc}건` : ''}${addrQ.length ? ` · 주소 찾기 ${addrQ.length}건` : ''}${same ? ` · 바뀐 내용 없음 ${same}건` : ''}${skipped ? ` · 이미 있어 건너뜀 ${skipped}건` : ''}${linked ? ` · 회사 폴더 사진 ${linked.toLocaleString()}장 연결` : ''}${phQueue.length ? ` · 사진 ${ps.n}장${phMiss ? ` (못 찾은 파일 ${phMiss}개)` : ''}${phOver ? ` (양식 칸보다 많아 뺀 사진 ${phOver}장)` : ''}${ps.left ? `<br><b class="nm-imp-red">사진을 아직 못 올린 기록 ${ps.left}건</b> · [가져오기]를 다시 누르면 이어서 올립니다` : ''}` : ''}<br>${esc(resultMsg(result))}`;
    }

    function refreshAll() {
        drawMap();
        renderPanel();
        const rep = $('nmReport');
        if (rep && rep.style.display !== 'none' && reportState) {
            const wasMin = rep.classList.contains('min');
            const sc = rep.querySelector('.nm-report-body') ? rep.querySelector('.nm-report-body').scrollTop : 0;
            openReport(reportState.type, reportState.k, reportState.y);
            if (wasMin) rep.classList.add('min');
            const b2 = rep.querySelector('.nm-report-body'); if (b2) b2.scrollTop = sc;
        }
    }

    // ───────────────────────── 초기화 ─────────────────────────
    let nasT = 0;
    function init() {
        const bar = $('nmBar');
        if (bar && window.L) { L.DomEvent.disableClickPropagation(bar); L.DomEvent.disableScrollPropagation(bar); }
        const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };
        on('nmBarCancel', () => { relocating = null; stopPlacing(); });
        on('nmBarDone', finishLine);
        on('nmBarUndo', () => { if (placing && placing.pts.length) { placing.pts.pop(); drawPlacing(); setBar(true, $('nmBarTitle').textContent, placingHint()); } });
        // 회사 폴더를 연결하거나 다시 읽으면 단추·대장을 다시 그림
        document.addEventListener('nas-change', () => { clearTimeout(nasT); nasT = setTimeout(() => { if (kind) { renderPanel(); if (reportState && reportState.type === 'ledger') refreshAll(); } if (phEdit && (phEdit.pf.b.length || phEdit.pf.a.length || phEdit.pf.s.length || (NP() && NP().status(phEdit.kind) === 'ready'))) renderPhEdit(); }, 150); });
        document.addEventListener('keydown', (e) => {
            if (!placing || /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) return;
            if (e.key === 'Escape') { relocating = null; stopPlacing(); }
            else if (e.key === 'Enter' && placing.mode === 'ln') finishLine();
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.NetManage = {
        KINDS,
        // 4.현장조사 조서·대장 창(js/surveyReport.js)이 같은 창·인쇄·위치도를 씀
        ui: {
            open: () => { reportState = null; reportSel = null; const el = reportEl(); el.classList.remove('min'); el.style.display = 'flex'; return el; },
            ready: (el) => { initWindow(el); if (el.dataset.geo === '1') applyGeo(el, readGeo(el)); },
            close: closeReport, print: printDoc, combine: combinePrint, parseRange, fitVisible, flash, snapshot: gisSnapshot, blkName: normBlkName, runPool, modal: openModal
        },
        hasRecord: (id) => !!recById(id),
        load, need,
        openRecord: (id) => openRecord(id, true),
        setView,
        isActive: () => !!kind,
        isPlacing: () => !!placing,
        placingMode: () => (placing ? placing.mode : null),
        placingPts: () => (placing ? placing.pts.length : 0),
        startPlacing,
        stopPlacing,
        activeLayer: () => (kind ? (KINDS[activeLayer] ? activeLayer : activeLayer === 'aging' ? 'aging' : kind) : null),
        onMapClick,
        hitTest,
        panelHtml,
        bindPanel,
        openRecord,
        openReport,
        records,
        exportKindShp,
        exportShp,
        openShpDialog,
        openImport,
        openClear,
        openMovePhotos,
        _shpLayer: shpLayer,
        // NAS 저장·자료 찾기(js/nasFiles.js)가 쓰는 것
        _nas: { ready: () => ready, busy: () => phBusy || !!printSink, raw: (k) => data[k] || {}, shpLayer, shpRecords, loadPhotosStrict, photoPath: nasPhotoPath, pfOf, hasPh, photosOf, printIds, parseWkt, statusName: (k, r) => statusOf(k, stKey(k, r)).n, today },
        runAging,
        syncNetPanel,
        toggleNetPanel: () => setShowLayers(!showLayers),
        setActiveLayer,
        flash,
        tmToWgs,
        shpTables,
        _state: () => ({ kind, data, draft, placing, base: BASE }),
        _resetDb: () => { listening = false; ready = false; listen(); }
    };
})();
