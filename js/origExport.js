/**
 * 김해관망관리 - 원본 DB 형식 SHP 내보내기 (2026-12-12 사용자 요청)
 *
 * 화면에는 속도 때문에 원본 DBF 의 일부 항목만 올려 두지만, 내보낼 때는 원본 DBF 를 그대로 읽어
 *  · 필드 정의(이름·형식·길이·소수)와 값은 원본 그대로 (바이트 그대로 복사)
 *  · 기존 레이어에 반영된 수정값만 맞는 필드에 넣음 (관종 → MOP_CDE 코드 + PIP_LBL, 구경 → STD_DIP, 심도 → LOW_DEP/HGH_DEP,
 *    개폐 → OFF_CDE·OP/CL·조작날짜, 회전수 → TRO_CNT, 계량기번호·업종 …, 현장 반영은 출처구분 '현장확인', 관망도보완은 관망도보완·보완내용·보완번호)
 *  · 위치 이동은 지금 좌표, 삭제한 시설은 뺌, 현장 추가(반영된 것)는 끝에 붙임. 현장조사 레이어(반영 전)는 넣지 않음
 *  · 바꾼 칸은 zip 안 '수정내역.csv' 에 원본값·내보낸 값으로 정리
 * 원본 DBF: ① 이 기기에 보관한 것(IndexedDB) ② 같은 서버의 data/gimhae_gis_extracted (PC 작업 폴더) ③ 클라우드에 올려 둔 'orig_dbf.zip'(js/dataFiles.js, 2026-12-22) ④ 사용자가 고른 '김해(gis).zip' 또는 .dbf
 *  (원본 DB 는 공개 사이트에 올리지 않음 - 보안 매뉴얼 적용 전 결정 보류)
 */
(function () {
    'use strict';
    const LAYERS = {
        pipesLm: { dbf: '상수관로(LM)', pre: 'LM-', data: 'pipesLm', type: 'line', kind: 'pipe' },
        pipesLm2: { dbf: '상수관로(LM2)', pre: 'LM2-', data: 'pipesLm2', type: 'line', kind: 'pipe' },
        servicePipes: { dbf: '급수관로', pre: 'SP-', data: 'servicePipes', type: 'line', kind: 'pipe' },
        valves: { dbf: '밸브류', pre: 'VLV-', data: 'valves', type: 'point', kind: 'valve' },
        billingConsumers: { dbf: '부과량자료', pre: 'BIL-', data: 'billingConsumers', type: 'point', kind: 'consumer' },
        reservoirs: { dbf: '정수장배수지', pre: 'RES-', data: 'reservoirs', type: 'point', kind: 'fac' },
        boosters: { dbf: '가압장', pre: 'BST-', data: 'boosters', type: 'point', kind: 'fac' },
        meters: { dbf: '유량계', pre: 'FLOW-', data: 'flowMeters', type: 'point', kind: 'fac' },
        blocks: { dbf: '블록경계', pre: 'BLK-', data: 'blocks', type: 'polygon', kind: 'block' }
    };
    const IDB = 'gimhae_orig_dbf_v1';
    const FE = () => window.FacilityEditor;

    // ── IndexedDB 보관 ──
    function idb() {
        return new Promise((res, rej) => {
            const q = indexedDB.open(IDB, 1);
            q.onupgradeneeded = () => q.result.createObjectStore('f');
            q.onsuccess = () => res(q.result);
            q.onerror = () => rej(q.error);
        });
    }
    async function idbGet(k) { try { const d = await idb(); return await new Promise(r => { const q = d.transaction('f').objectStore('f').get(k); q.onsuccess = () => r(q.result || null); q.onerror = () => r(null); }); } catch (e) { return null; } }
    async function idbPut(k, v) { try { const d = await idb(); await new Promise(r => { const t = d.transaction('f', 'readwrite'); t.objectStore('f').put(v, k); t.oncomplete = r; t.onerror = r; }); } catch (e) {} }

    async function fetchLocal(name) {
        try {
            const r = await fetch(`data/gimhae_gis_extracted/${encodeURIComponent('김해(gis)')}/${encodeURIComponent(name)}.dbf`, { cache: 'no-store' });
            if (!r.ok) return null;
            const b = await r.arrayBuffer();
            return b.byteLength > 32 ? b : null;
        } catch (e) { return null; }
    }
    // 사용자가 고른 파일들(zip·dbf)에서 원본 DBF 꺼내 보관
    async function fromFiles(files, need) {
        const got = {};
        const td = new TextDecoder('euc-kr');
        for (const file of files) {
            if (/\.zip$/i.test(file.name) && typeof JSZip !== 'undefined') {
                const zip = await JSZip.loadAsync(file, { decodeFileName: (b) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return td.decode(b); } } });
                for (const p of Object.keys(zip.files)) {
                    const m = p.replace(/\0+$/, '').match(/([^/\\]+)\.dbf$/i);
                    if (m && need.includes(m[1])) got[m[1]] = await zip.files[p].async('arraybuffer');
                }
            } else {
                const m = file.name.match(/^(.+)\.dbf$/i);
                if (m && need.includes(m[1])) got[m[1]] = await file.arrayBuffer();
            }
        }
        for (const k of Object.keys(got)) await idbPut(k, got[k]);
        return got;
    }
    function pickFiles(need, why) {
        return new Promise(res => {
            const inp = document.createElement('input');
            inp.type = 'file'; inp.multiple = true; inp.accept = '.zip,.dbf';
            inp.onchange = () => res([...inp.files]);
            inp.addEventListener('cancel', () => res([]));
            alert(`원본 DB(DBF)가 이 기기에 없습니다: ${need.join(', ')}\n원본 '김해(gis).zip' 또는 해당 .dbf 파일을 골라 주세요.\n(한 번 고르면 이 기기에 보관해 다음부터는 묻지 않습니다)${why ? `\n\n※ 클라우드에서 받지 못한 이유: ${why}` : ''}`);
            inp.click();
        });
    }
    // 원본 '부과량자료.dbf' 와 같은 칸 정의 (원본 파일이 없을 때 빈 틀로 씀)
    const BIL_FIELDS = [['추가주소', 'C', 80, 0], ['업종', 'C', 20, 0], ['구경', 'N', 11, 0], ['수용가명', 'C', 53, 0], ['계량기번호', 'C', 13, 0], ['표고', 'N', 11, 1], ['구주소', 'C', 51, 0], ['다량수용가', 'C', 10, 0], ['폐전유무', 'C', 10, 0], ['폐전(월)', 'C', 10, 0], ['수용가번호', 'C', 20, 0], ['소블록', 'C', 10, 0], ['26.01', 'N', 16, 1], ['일평균', 'N', 11, 1]];
    function blankBil() {
        const hl = 32 + 32 * BIL_FIELDS.length + 1, u = new Uint8Array(hl + 1), dv = new DataView(u.buffer);
        u[0] = 3; dv.setUint16(8, hl, true); dv.setUint16(10, 1 + BIL_FIELDS.reduce((s, f) => s + f[2], 0), true);
        BIL_FIELDS.forEach((f, i) => { const o = 32 + 32 * i; u.set(window.ShpExport.bytesOf(f[0]).subarray(0, 11), o); u[o + 11] = f[1].charCodeAt(0); u[o + 16] = f[2]; u[o + 17] = f[3]; });
        u[hl - 1] = 0x0D; u[hl] = 0x1A;
        return u.buffer;
    }
    async function loadDbfs(names, say, blankOk) {
        const out = {};
        for (const n of names) {
            say(`원본 DB 읽는 중… ${n}`);
            out[n] = await idbGet(n) || await fetchLocal(n);
        }
        // 클라우드에 올려 둔 원본 DBF 묶음(자료 올리기 'orig_dbf.zip', 로그인한 사람만) → 고르지 않고 바로 씀 (2026-12-22)
        let cloudWhy = '';
        if (names.some(n => !out[n]) && window.DataFiles && typeof JSZip !== 'undefined') {
            try {
                say('원본 DB 받는 중… (클라우드)');
                const r = await window.DataFiles.get('orig_dbf.zip', { onPart: (a, n) => say(`원본 DB 받는 중… (클라우드 ${Math.round(a / n * 100)}%)`) });
                if (!r || !r.ok) cloudWhy = r && r.status === 404 ? '클라우드에 원본 DB 가 없습니다 (관리자 [자료 올리기])' : '받기 실패 (HTTP ' + (r && r.status) + ')';
                else {
                    say('원본 DB 푸는 중…');
                    const zip = await JSZip.loadAsync(await r.arrayBuffer());
                    const inZip = Object.keys(zip.files).map(p => p.replace(/\0+$/, '')), find = (n) => Object.keys(zip.files).find(p => p.replace(/\0+$/, '').normalize('NFC').split('/').pop() === (n + '.dbf').normalize('NFC'));
                    for (const n of names) { const p = !out[n] && find(n); if (p) out[n] = await zip.files[p].async('arraybuffer'); }
                    const left = names.filter(n => !out[n]);
                    if (left.length) cloudWhy = `받은 묶음에 ${left.join(', ')} 이(가) 없습니다 (묶음 안: ${inZip.slice(0, 10).join(', ') || '비어 있음'})`;
                }
            } catch (e) { console.warn('[원본 DB] 클라우드 묶음을 쓰지 못함', e); cloudWhy = (e && e.message) || String(e); }
        }
        const need = names.filter(n => !out[n]);
        if (blankOk && need.includes('부과량자료') && !confirm("원본 '부과량자료.dbf'가 이 기기에 없습니다.\n\n[확인] 원본 김해(gis).zip 또는 .dbf 를 골라 표고·다량수용가 값까지 그대로 넣기 (한 번만)\n[취소] 원본 없이 같은 칸 구성으로 만들기 (표고·다량수용가는 빈칸)")) { out['부과량자료'] = blankBil(); return out; }
        if (need.length) {
            const files = await pickFiles(need, cloudWhy);
            if (files.length) Object.assign(out, await fromFiles(files, need));
        }
        return out;
    }

    // 원본 DBF 하나를 묻지 않고 조용히 읽음 (기기 보관 → 작업 폴더 → 클라우드 묶음, 없으면 null) - 블록현황도 유량계 구경
    async function quietDbf(name) {
        const DF = window.DataFiles;
        const own = await idbGet(name) || (DF && DF.SITE ? await fetchLocal(name) : null);
        if (own) return parseDbf(own);
        if (!DF) return null;
        const r = await DF.get('orig_dbf.zip');
        if (!r || !r.ok || typeof JSZip === 'undefined') return null;
        const zip = await JSZip.loadAsync(await r.arrayBuffer());
        const p = Object.keys(zip.files).find(k => k.replace(/\0+$/, '').normalize('NFC').split('/').pop() === (name + '.dbf').normalize('NFC'));
        return p ? parseDbf(await zip.files[p].async('arraybuffer')) : null;
    }

    // ── DBF 읽기·쓰기 (원본 바이트 그대로) ──
    function parseDbf(buf) {
        const u8 = new Uint8Array(buf), dv = new DataView(buf);
        const n = dv.getUint32(4, true), hl = dv.getUint16(8, true), rl = dv.getUint16(10, true);
        const fields = [];
        const td = new TextDecoder('euc-kr');
        let off = 32, pos = 1;
        while (u8[off] !== 0x0D && off < hl) {
            let e = off; while (e < off + 11 && u8[e]) e++;
            fields.push({ name: td.decode(u8.subarray(off, e)), type: String.fromCharCode(u8[off + 11]), len: u8[off + 16], dec: u8[off + 17], off: pos });
            pos += u8[off + 16]; off += 32;
        }
        const by = {}; fields.forEach(f => { by[f.name] = f; });
        return { u8, n, hl, rl, fields, by, td };
    }
    const recOf = (D, i) => D.u8.subarray(D.hl + i * D.rl, D.hl + (i + 1) * D.rl);
    const getStr = (D, rec, f) => D.td.decode(rec.subarray(f.off, f.off + f.len)).trim();
    function putVal(rec, f, v) {
        const SE = window.ShpExport;
        rec.fill(0x20, f.off, f.off + f.len);
        if (v === undefined || v === null || v === '') return;
        let b;
        if (f.type === 'N' || f.type === 'F') {
            const x = Number(v);
            if (!isFinite(x)) return;
            let s = f.dec ? x.toFixed(f.dec) : String(Math.round(x));
            for (let d = f.dec - 1; s.length > f.len && d >= 0; d--) s = x.toFixed(d);
            if (s.length > f.len) return;
            b = new TextEncoder().encode(s.padStart(f.len, ' '));
        } else {
            b = SE.bytesOf(SE.cutBytes(String(v), f.len));
        }
        rec.set(b.subarray(0, f.len), f.off);
    }
    function buildDbfRaw(D, recs) {
        const out = new Uint8Array(D.hl + recs.length * D.rl + 1);
        out.set(D.u8.subarray(0, D.hl), 0);
        const d = new Date(), dv = new DataView(out.buffer);
        out[1] = d.getFullYear() - 1900; out[2] = d.getMonth() + 1; out[3] = d.getDate();
        dv.setUint32(4, recs.length, true);
        recs.forEach((r, i) => out.set(r, D.hl + i * D.rl));
        out[out.length - 1] = 0x1A;
        return out;
    }

    // 관종 이름 → 원본 코드 (원본 DBF 의 PIP_LBL 관종과 MOP_CDE 를 맞춰 가장 많은 것)
    const matCodes = {};
    function learnMat(D) {
        const fL = D.by.PIP_LBL, fM = D.by.MOP_CDE;
        if (!fL || !fM) return;
        const cnt = {};
        for (let i = 0; i < D.n; i++) {
            const r = recOf(D, i);
            const lbl = getStr(D, r, fL), m = lbl.split('/')[1];
            if (!m || /[^\x20-\x7E가-힣]/.test(m)) continue;
            const c = getStr(D, r, fM);
            if (!c) continue;
            const k = m + '\t' + c;
            cnt[k] = (cnt[k] || 0) + 1;
        }
        const best = {};
        Object.keys(cnt).forEach(k => { const [m, c] = k.split('\t'); if (!best[m] || cnt[k] > best[m][1]) best[m] = [c, cnt[k]]; });
        Object.keys(best).forEach(m => { if (!matCodes[m] || best[m][1] > matCodes[m][1]) matCodes[m] = best[m]; });
    }
    const ymd = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const num = (v) => (v === undefined || v === null || v === '' ? '' : String(v).replace(/[^0-9.\-]/g, ''));

    // 수정값 → 원본 필드 (fields: 기존 레이어에 반영된 수정, v: 원본+수정)
    function mapFields(kind, ed, v, cur, isNew) {
        const o = {};
        const has = (k) => isNew ? v[k] !== undefined && v[k] !== '' : Object.prototype.hasOwnProperty.call(ed, k);
        if (kind === 'pipe') {
            if (has('year')) o.IST_YMD = v.year ? (o._keepYmd = String(v.year).slice(0, 4)) : '';
            if (has('mat')) { o.MOP_CDE = matCodes[v.mat] ? matCodes[v.mat][0] : undefined; }
            if (has('dia')) o.STD_DIP = num(v.dia);
            if (has('len')) { o.BYC_LEN = num(v.len); o['관로연장'] = num(v.len); }
            if (has('dep')) { o.LOW_DEP = num(v.dep); o.HGH_DEP = num(v.dep); }
            if (['year', 'mat', 'dia', 'len', 'dep'].some(has)) o.PIP_LBL = `${v.year || ''}/${v.mat || ''}/Ø${v.dia || ''}/L${v.len || ''}/D${v.dep || ''}`;
        } else if (kind === 'valve') {
            if (has('cde')) o.FTR_CDE = v.cde;
            if (has('year')) o.IST_YMD = v.year ? (o._keepYmd = String(v.year).slice(0, 4)) : '';
            if (has('dia')) o.STD_DIP = num(v.dia);
            if (has('turn')) o.TRO_CNT = num(v.turn);
            if (has('state') && v.state) {
                if (v.state === '열림') o.OFF_CDE = 'OFF001';
                else if (v.state === '닫힘') o.OFF_CDE = 'OFF002';
                o['OP/CL'] = { '열림': 'OPEN', '닫힘': 'CLOSE', '일부 열림': '반개' }[v.state] || v.state;
                if (cur && cur.at) o['조작날짜'] = ymd(cur.at);
            }
        } else if (kind === 'consumer') {
            if (has('name')) o['수용가명'] = v.name;
            if (has('cno')) o['수용가번호'] = v.cno;
            if (has('mno')) o['계량기번호'] = v.mno;
            if (has('dia')) o['구경'] = num(v.dia);
            if (has('cat')) o['업종'] = v.cat;
        } else if (kind === 'fac') {
            if (has('name')) { o.SRV_NAM = v.name; o.PRS_NAM = v.name; o.PRC_NAM = v.name; }
            if (has('cde')) o.FTR_CDE = v.cde;
            if (has('year')) { o.IST_YMD = v.year ? `${String(v.year).slice(0, 4)}0000` : ''; o.FNS_YMD = o.IST_YMD; }
        }
        if (ed._src) o['출처구분'] = ed._src;
        if (ed._nf) o['관망도보완'] = ed._nf;
        if (ed._nft) o['보완내용'] = ed._nft;
        if (ed._nfn) o['보완번호'] = ed._nfn;
        return o;
    }
    function applyMap(D, rec, o, log, meta) {
        Object.keys(o).forEach(k => {
            if (k.charAt(0) === '_' || o[k] === undefined) return;
            const f = D.by[k];
            if (!f) return;
            const before = getStr(D, rec, f);
            let val = o[k];
            if (k === 'IST_YMD' && o._keepYmd && before.startsWith(o._keepYmd)) return;   // 같은 해면 원래 월·일 그대로
            if (k === 'IST_YMD' && o._keepYmd) val = o._keepYmd + '0000';
            putVal(rec, f, val);
            const after = getStr(D, rec, f);
            if (after !== before) log.push([meta.layer, meta.id, meta.ftr, k, before, after]);
        });
    }

    function geomOf(L, it) {
        if (L.type === 'point') return it.lat !== undefined && isFinite(it.lat) ? [it.lat, it.lng] : null;
        const cs = it.coordinates || it.c;
        return cs && cs.length >= (L.type === 'polygon' ? 3 : 2) ? cs : null;
    }

    async function run(keys, say, opt) {
        say = say || (() => {});
        opt = opt || {};
        const fe = FE(), SE = window.ShpExport, m = window.mapManager;
        if (!fe || !SE || !m || !m.gisData) throw new Error('지도 자료가 아직 준비되지 않았습니다.');
        if (fe.loadAttrs) await fe.loadAttrs();
        const ks = keys.filter(k => LAYERS[k]);
        if (!ks.length) throw new Error('원본 DB 형식으로 내보낼 수 있는 레이어가 없습니다.');
        const order = ['pipesLm', ...ks.filter(k => k !== 'pipesLm')];   // 관종 코드는 LM 에서 먼저 배움
        const names = [...new Set(order.filter(k => ks.includes(k) || (k === 'pipesLm' && ks.some(x => LAYERS[x].kind === 'pipe'))).map(k => LAYERS[k].dbf))];
        const bufs = await loadDbfs(names, say, opt.blankOk);
        const miss = names.filter(n => !bufs[n]);
        if (miss.length === names.length) throw new Error('원본 DB 를 찾지 못했습니다.');
        const cur = (fe._state().current) || {};
        const g = m.gisData;
        const zip = new JSZip();
        const log = [['레이어', '항목 번호', '관리번호(FTR_IDN)', '필드', '원본 값', '내보낸 값']];
        const notes = ['김해 관망도 - 원본 DB 형식 내보내기', `만든 날: ${new Date().toLocaleString()}`, '필드 정의·값은 원본 DBF 그대로, 기존 레이어에 반영된 수정만 맞는 필드에 넣었습니다.', '좌표계: KGD2002 동부원점 (EPSG:5187), 속성 글자: EUC-KR(CP949, 원본과 같음)', '현장조사 레이어(반영 전)·관망관리 기록은 넣지 않았습니다. 바꾼 칸은 수정내역.csv 를 보세요.', ''];
        if (opt.onlyChanged) notes.splice(1, 0, '※ 수정된 것만: 바뀐 칸이 있거나 옮기거나 새로 넣은 레코드만 담음, 삭제한 것은 수정내역.csv 에 (삭제)');
        const stat = [];
        if (bufs['상수관로(LM)']) learnMat(parseDbf(bufs['상수관로(LM)']));
        for (const k of order) {
            if (!ks.includes(k)) continue;
            const L = LAYERS[k], buf = bufs[L.dbf];
            if (!buf) { notes.push(`[${L.dbf}] 원본 DB 없음 - 건너뜀`); continue; }
            say(`${L.dbf} 만드는 중…`);
            await new Promise(r => setTimeout(r, 20));
            const D = parseDbf(buf);
            if (L.kind === 'pipe') learnMat(D);
            const list = k === 'billingConsumers' && opt.items ? opt.items : k === 'blocks' ? (g.blocks || []) : (g[L.data] || []);
            const recs = [], feats = [];
            // 부과량검토에서 최신 부과량으로 바꾼 수용가 레이어: 사용량 칸 이름(26.01 → 26.07)·값, 바뀐 칸, 새 수용가
            const BX = k !== 'billingConsumers' ? null : opt.info ? opt.info : window.ChargeReview && window.ChargeReview.exportInfo ? window.ChargeReview.exportInfo() : null;
            // 소블록 칸은 10바이트: '명동산단(중블록)'처럼 넘치면 괄호를 뺀 이름으로
            const bval = (it, f) => (f === 'blk' && it.blk && window.ShpExport.bytesOf(it.blk).length > 10 ? String(it.blk).replace(/\(.*\)$/, '') : it[f]);
            const BF = { name: '수용가명', mno: '계량기번호', blk: '소블록', addr: '추가주소', oaddr: '구주소', cat: '업종', dia: '구경' };
            const useF = BX ? D.fields.find(f => /^\d\d\.\d\d$/.test(f.name)) : null;
            if (useF) {
                const at = 32 + 32 * D.fields.indexOf(useF);
                D.u8 = D.u8.slice();
                D.u8.fill(0, at, at + 11); D.u8.set(new TextEncoder().encode(BX.label), at);
                notes.push(`[${L.dbf}] 부과량검토 반영: 사용량 칸 '${useF.name}' → '${BX.label}', 새 수용가는 원본 뒤에 붙이고, 사용량·일평균 바뀐 값은 수정내역.csv 에 적지 않음`);
            }
            let moved = 0, edited = 0, deleted = 0, added = 0;
            const only = !!opt.onlyChanged;      // '수정된 것만' (2026-12-22): 바뀐 칸이 있거나 옮기거나 새로 넣은 레코드만, 삭제는 수정내역.csv 에 '(삭제)'
            list.forEach(it => {
                if (it._deleted || it.deleted) {
                    deleted++;
                    if (only && String(it.id || '').startsWith(L.pre)) { const i0 = parseInt(String(it.id).slice(L.pre.length), 10) - 1; log.push([L.dbf, it.id, D.by.FTR_IDN && i0 >= 0 && i0 < D.n ? getStr(D, recOf(D, i0), D.by.FTR_IDN) : '', '(삭제)', '', '']); }
                    return;
                }
                const nLog = log.length;
                const gm = geomOf(L, it);
                if (!gm) return;
                let idx = -1;
                if (String(it.id || '').startsWith(L.pre)) idx = parseInt(String(it.id).slice(L.pre.length), 10) - 1;
                const isNewBlock = k === 'blocks' && idx < 0;
                const isNewBil = !!(BX && (BX.isNew(it) || !D.n));
                if ((idx < 0 || idx >= D.n) && !isNewBlock && !isNewBil) return;
                const rec = new Uint8Array(D.rl);
                if (isNewBlock) { rec.fill(0x20); putVal(rec, D.by.BLOCK_NM || D.fields[0], it.name); added++; }
                else if (isNewBil) { rec.fill(0x20); Object.keys(BF).forEach(f => putVal(rec, D.by[BF[f]], bval(it, f))); putVal(rec, D.by['수용가번호'], it.cno); putVal(rec, D.by['폐전유무'], it.cls === '폐전' ? '' : '정상'); added++; }
                else rec.set(recOf(D, idx));
                if (BX) {
                    if (useF) putVal(rec, useF, it.use);
                    if (D.by['일평균']) putVal(rec, D.by['일평균'], it.day);
                    if (!isNewBil) { const n0 = log.length; BX.changed(it).forEach(f => { const x = D.by[BF[f]]; if (!x) return; const b = getStr(D, rec, x); putVal(rec, x, bval(it, f)); const a = getStr(D, rec, x); if (a !== b) log.push([L.dbf, it.id, it.cno, x.name, b, a]); }); if (log.length > n0) edited++; }
                }
                rec[0] = 0x20;
                if (k === 'blocks' && !isNewBlock && D.by.BLOCK_NM && it.name && getStr(D, rec, D.by.BLOCK_NM) !== it.name) { log.push([L.dbf, it.id, '', 'BLOCK_NM', getStr(D, rec, D.by.BLOCK_NM), it.name]); putVal(rec, D.by.BLOCK_NM, it.name); }
                const c = cur[it.id];
                if (c && c.fields && Object.keys(c.fields).length && L.kind !== 'block') {
                    const ev = fe.effective(it);
                    const v = ev ? ev.base : {};
                    const ftr = D.by.FTR_IDN ? getStr(D, rec, D.by.FTR_IDN) : '';
                    const n0 = log.length;
                    applyMap(D, rec, mapFields(L.kind, c.fields, v, c, false), log, { layer: L.dbf, id: it.id, ftr });
                    if (log.length > n0) edited++;
                }
                if (it._geomEdited) moved++;
                if (only && log.length === nLog && !it._geomEdited && !isNewBlock && !isNewBil) return;
                recs.push(rec);
                feats.push({ g: gm, b: it.brk });
            });
            // 현장 추가(기존 레이어에 반영된 것)
            (fe.allAdded ? fe.allAdded() : []).forEach(a => {
                if (a.sv || a.deleted || a._pending) return;
                const AL = fe.layerOf(a);
                if (!AL || AL.key !== L.data) return;
                const gm = geomOf(L, a);
                if (!gm) return;
                const rec = new Uint8Array(D.rl).fill(0x20);
                const ev = fe.effective(a);
                const v = ev ? ev.base : (a.init || {});
                const c = cur[a.id] || {};
                if (L.kind === 'pipe' && D.by.FTR_CDE) putVal(rec, D.by.FTR_CDE, k === 'servicePipes' ? 'SA002' : 'SA001');
                const o = mapFields(L.kind === 'fac' ? 'fac' : L.kind, { ...(a.init || {}), ...(c.fields || {}) }, v, c.at ? c : { at: a.createdAt }, true);
                if (L.kind === 'valve' && !o.FTR_CDE) o.FTR_CDE = v.cde || a.cde || 'SA200';
                if (!o['출처구분'] && D.by['출처구분']) o['출처구분'] = '현장확인';
                if (o.IST_YMD === undefined && v.year) o.IST_YMD = `${String(v.year).slice(0, 4)}0000`;
                if (o._keepYmd) { o.IST_YMD = o._keepYmd + '0000'; delete o._keepYmd; }
                applyMap(D, rec, o, log, { layer: L.dbf, id: a.id + ' (현장 추가)', ftr: '' });
                recs.push(rec);
                feats.push({ g: gm });
                added++;
            });
            const nm = (k === 'billingConsumers' && opt.layerName) || L.dbf;
            const { shp, shx } = SE.buildShp({ type: L.type, features: feats });
            zip.file(nm + '.shp', shp);
            zip.file(nm + '.shx', shx);
            zip.file(nm + '.dbf', buildDbfRaw(D, recs));
            zip.file(nm + '.prj', SE.PRJ_5187);
            zip.file(nm + '.cpg', 'EUC-KR');
            stat.push(`[${nm}] ${recs.length.toLocaleString()}개 (원본 ${D.n.toLocaleString()}, 필드 ${D.fields.length}개) · 속성 수정 ${edited} · 위치 이동 ${moved} · 삭제로 뺌 ${BX ? Math.max(0, D.n - (recs.length - added)) : deleted} · ${BX ? '추가' : '현장 추가'} ${added}`);
        }
        notes.push(...stat, '', '필드(원본 그대로):');
        zip.file('수정내역.csv', '﻿' + log.map(r => r.map(x => `"${String(x === undefined ? '' : x).replace(/"/g, '""')}"`).join(',')).join('\r\n'));
        zip.file('필드설명.txt', '﻿' + notes.join('\r\n'));
        say('압축하는 중…');
        const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 3 } });
        if (opt.noDownload) return { stat, changes: log.length - 1, size: blob.size, miss, blob, log };
        const d = new Date();
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = opt.zipName || `김해관망_원본DB형식${opt.onlyChanged ? '_수정분' : ''}_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.zip`;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
        return { stat, changes: log.length - 1, size: blob.size, miss };
    }

    window.OrigExport = { run, LAYERS, parseDbf, quietDbf, getStr, recOf, _matCodes: matCodes, _clear: async () => { try { indexedDB.deleteDatabase(IDB); } catch (e) {} } };
})();
