/**
 * 김해관망관리 - SHP 내보내기 (js/shpExport.js)
 *
 * 화면의 레이어를 ESRI Shapefile(.shp .shx .dbf .prj .cpg)로 만들어 zip 하나로 내려받음
 *  - 좌표계: 원본 SHP 와 같은 KGD2002 동부원점(EPSG:5187), .prj 도 원본과 같은 내용
 *  - 속성 글자: EUC-KR(CP949, .cpg = EUC-KR, 2026-12-08) = 원본 김해 GIS·누수탐사 SHP 와 같음 → 엑셀·ArcGIS·QGIS 에서 깨지지 않음
 *    (예전 UTF-8 은 엑셀로 DBF 를 열면 깨졌음. opt.enc = 'utf-8' 이면 예전처럼)
 *  - 필드 이름은 10바이트 이내(한글 5자), 뜻은 zip 안 '필드설명.txt' 에 적음
 *
 * ShpExport.download(zipName, layers, opt)   opt = { enc:'euc-kr'|'utf-8', files:[{ path, data(Uint8Array) }] (사진 등 함께 넣을 파일) }
 *   layers = [{ name, type:'point'|'line'|'polygon', fields:[{ name, label, type:'C'|'N', dec? }], features:[{ g, p }] }]
 *     b: line 이 여러 토막이면 새 토막이 시작하는 꼭지점 번호들 (2026-12-30)
 *     g: point → [lat,lng],  line → [[lat,lng],…],  polygon → [[lat,lng],…] (바깥 경계 1개)
 *     p: { 필드이름: 값 }
 */
(function () {
    'use strict';

    const PRJ_5187 = 'PROJCS["KGD2002_East_Belt_2010",GEOGCS["KGD2002",DATUM["D_Korea_Geodetic_Datum_2002",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",200000.0],PARAMETER["False_Northing",600000.0],PARAMETER["Central_Meridian",129.0],PARAMETER["Scale_Factor",1.0],PARAMETER["Latitude_Of_Origin",38.0],UNIT["Meter",1.0]]';

    // 위경도(GRS80) → TM 동부원점 (EPSG:5187)
    const A = 6378137, F = 1 / 298.257222101, E2 = 2 * F - F * F, EP2 = E2 / (1 - E2);
    const LAT0 = 38 * Math.PI / 180, LON0 = 129 * Math.PI / 180, K0 = 1, FE = 200000, FN = 600000;
    function meridian(phi) {
        return A * ((1 - E2 / 4 - 3 * E2 * E2 / 64 - 5 * E2 ** 3 / 256) * phi
            - (3 * E2 / 8 + 3 * E2 * E2 / 32 + 45 * E2 ** 3 / 1024) * Math.sin(2 * phi)
            + (15 * E2 * E2 / 256 + 45 * E2 ** 3 / 1024) * Math.sin(4 * phi)
            - (35 * E2 ** 3 / 3072) * Math.sin(6 * phi));
    }
    const M0 = meridian(LAT0);
    function toTM(lat, lng) {
        const phi = lat * Math.PI / 180, lam = lng * Math.PI / 180;
        const N = A / Math.sqrt(1 - E2 * Math.sin(phi) ** 2);
        const T = Math.tan(phi) ** 2, C = EP2 * Math.cos(phi) ** 2, Aa = (lam - LON0) * Math.cos(phi);
        const M = meridian(phi);
        const x = FE + K0 * N * (Aa + (1 - T + C) * Aa ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * EP2) * Aa ** 5 / 120);
        const y = FN + K0 * (M - M0 + N * Math.tan(phi) * (Aa * Aa / 2 + (5 - T + 9 * C + 4 * C * C) * Aa ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * EP2) * Aa ** 6 / 720));
        return [x, y];
    }

    const enc = new TextEncoder();
    // EUC-KR(CP949) 글자표: 브라우저에는 인코더가 없어 디코더로 한 번 만들어 둠 (약 2만 글자, 처음 한 번 약 20~40ms)
    let krTable = null;
    function krMap() {
        if (krTable) return krTable;
        krTable = new Map();
        const td = new TextDecoder('euc-kr'), b = new Uint8Array(2);
        for (let l = 0x81; l <= 0xFE; l++) for (let t = 0x41; t <= 0xFE; t++) {
            if ((t > 0x5A && t < 0x61) || (t > 0x7A && t < 0x81)) continue;
            b[0] = l; b[1] = t;
            const c = td.decode(b);
            if (c.length === 1 && c.charCodeAt(0) !== 0xFFFD && !krTable.has(c)) krTable.set(c, (l << 8) | t);
        }
        return krTable;
    }
    function krBytes(s) {
        const m = krMap(), out = [];
        for (const ch of s) {
            const c = ch.codePointAt(0);
            if (c < 0x80) out.push(c);
            else { const v = m.get(ch); if (v) out.push(v >> 8, v & 255); else out.push(0x3F); }   // 표에 없는 글자는 ?
        }
        return Uint8Array.from(out);
    }
    let ENC = 'euc-kr';
    function bytesOf(v) { const s = v === null || v === undefined ? '' : String(v); return ENC === 'utf-8' ? enc.encode(s) : krBytes(s); }
    // 바이트 수 기준으로 자름 (글자 중간에서 자르지 않음)
    function cutBytes(s, n) { s = String(s); while (s && bytesOf(s).length > n) s = s.slice(0, -1); return s; }

    function buildShp(layer) {
        const type = layer.type === 'point' ? 1 : layer.type === 'line' ? 3 : 5;
        // 좌표 변환·도형 정리
        const geoms = layer.features.map(f => {
            if (type === 1) return [toTM(f.g[0], f.g[1])];
            let pts = (f.g || []).map(p => toTM(p[0], p[1]));
            if (type === 5 && pts.length >= 3) {
                // 닫고, 바깥 경계는 시계 방향
                const a0 = pts[0], an = pts[pts.length - 1];
                if (a0[0] !== an[0] || a0[1] !== an[1]) pts.push([a0[0], a0[1]]);
                let s = 0;
                for (let i = 0; i < pts.length - 1; i++) s += (pts[i + 1][0] - pts[i][0]) * (pts[i + 1][1] + pts[i][1]);
                if (s < 0) pts = pts.reverse();
            }
            return pts;
        });
        let xmin = Infinity, ymin = Infinity, xmax = -Infinity, ymax = -Infinity;
        geoms.forEach(g => g.forEach(p => { if (p[0] < xmin) xmin = p[0]; if (p[0] > xmax) xmax = p[0]; if (p[1] < ymin) ymin = p[1]; if (p[1] > ymax) ymax = p[1]; }));
        if (!geoms.length) { xmin = ymin = xmax = ymax = 0; }
        const cuts = geoms.map((g, i) => (type === 3 && layer.features[i].b) || []);
        const contentLen = geoms.map((g, i) => type === 1 ? 20 : 44 + 4 * (1 + cuts[i].length) + 16 * g.length);
        const shpLen = 100 + contentLen.reduce((s, c) => s + 8 + c, 0);
        const shp = new DataView(new ArrayBuffer(shpLen));
        const shx = new DataView(new ArrayBuffer(100 + 8 * geoms.length));
        const header = (dv, lenBytes) => {
            dv.setInt32(0, 9994, false);
            dv.setInt32(24, lenBytes / 2, false);
            dv.setInt32(28, 1000, true);
            dv.setInt32(32, type, true);
            dv.setFloat64(36, xmin, true); dv.setFloat64(44, ymin, true);
            dv.setFloat64(52, xmax, true); dv.setFloat64(60, ymax, true);
        };
        header(shp, shpLen);
        header(shx, 100 + 8 * geoms.length);
        let o = 100;
        geoms.forEach((g, i) => {
            shx.setInt32(100 + i * 8, o / 2, false);
            shx.setInt32(100 + i * 8 + 4, contentLen[i] / 2, false);
            shp.setInt32(o, i + 1, false);
            shp.setInt32(o + 4, contentLen[i] / 2, false);
            o += 8;
            shp.setInt32(o, type, true);
            if (type === 1) {
                shp.setFloat64(o + 4, g[0][0], true);
                shp.setFloat64(o + 12, g[0][1], true);
                o += 20;
                return;
            }
            let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
            g.forEach(p => { if (p[0] < bx0) bx0 = p[0]; if (p[0] > bx1) bx1 = p[0]; if (p[1] < by0) by0 = p[1]; if (p[1] > by1) by1 = p[1]; });
            shp.setFloat64(o + 4, bx0, true); shp.setFloat64(o + 12, by0, true);
            shp.setFloat64(o + 20, bx1, true); shp.setFloat64(o + 28, by1, true);
            shp.setInt32(o + 36, 1 + cuts[i].length, true);
            shp.setInt32(o + 40, g.length, true);
            shp.setInt32(o + 44, 0, true);
            cuts[i].forEach((c, k) => shp.setInt32(o + 48 + k * 4, c, true));
            let q = o + 48 + 4 * cuts[i].length;
            g.forEach(p => { shp.setFloat64(q, p[0], true); shp.setFloat64(q + 8, p[1], true); q += 16; });
            o += contentLen[i];
        });
        return { shp: shp.buffer, shx: shx.buffer };
    }

    function buildDbf(layer) {
        const fields = layer.fields.map(f => ({ ...f, key: f.name, name: cutBytes(f.name, 10) }));
        const vals = layer.features.map(ft => fields.map(f => {
            const v = ft.p ? ft.p[f.key] : '';
            if (f.type === 'N') {
                const n = parseFloat(String(v === undefined || v === null ? '' : v).replace(/,/g, ''));
                return isNaN(n) ? '' : (f.dec ? n.toFixed(f.dec) : String(Math.round(n)));
            }
            return v === undefined || v === null ? '' : String(v);
        }));
        // 필드 길이: 실제 값의 바이트 길이 (최대 254)
        fields.forEach((f, i) => {
            let len = f.type === 'N' ? 1 : 1;
            vals.forEach(r => { len = Math.max(len, bytesOf(r[i]).length); });
            f.len = Math.min(254, Math.max(len, f.min || 1));   // min: 빈 칸도 나중에 GIS 에서 값을 넣을 수 있게 최소 폭
            if (f.type === 'N') f.len = Math.max(f.len, (f.dec || 0) + 2);
        });
        const headerLen = 32 + 32 * fields.length + 1;
        const recLen = 1 + fields.reduce((s, f) => s + f.len, 0);
        const buf = new Uint8Array(headerLen + recLen * vals.length + 1);
        const dv = new DataView(buf.buffer);
        const d = new Date();
        buf[0] = 0x03; buf[1] = d.getFullYear() - 1900; buf[2] = d.getMonth() + 1; buf[3] = d.getDate();
        dv.setUint32(4, vals.length, true);
        dv.setUint16(8, headerLen, true);
        dv.setUint16(10, recLen, true);
        fields.forEach((f, i) => {
            const b = 32 + i * 32;
            const nm = bytesOf(f.name);
            for (let k = 0; k < Math.min(10, nm.length); k++) buf[b + k] = nm[k];
            buf[b + 11] = (f.type === 'N' ? 'N' : 'C').charCodeAt(0);
            buf[b + 16] = f.len;
            buf[b + 17] = f.type === 'N' ? (f.dec || 0) : 0;
        });
        buf[32 + 32 * fields.length] = 0x0D;
        let o = headerLen;
        vals.forEach(r => {
            buf[o++] = 0x20;
            fields.forEach((f, i) => {
                let b = bytesOf(r[i]);
                if (b.length > f.len) {
                    // 글자 중간에서 자르지 않게 줄임
                    let s = String(r[i]);
                    while (bytesOf(s).length > f.len) s = s.slice(0, -1);
                    b = bytesOf(s);
                }
                const pad = f.len - b.length;
                if (f.type === 'N') { buf.fill(0x20, o, o + pad); buf.set(b, o + pad); }
                else { buf.set(b, o); buf.fill(0x20, o + b.length, o + f.len); }
                o += f.len;
            });
        });
        buf[o] = 0x1A;
        return buf.buffer;
    }

    function safeName(s) { return String(s).replace(/[\\/:*?"<>|]/g, '_'); }

    async function download(zipName, layers, opt) {
        if (typeof JSZip === 'undefined') { alert('압축 도구(JSZip)를 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.'); return false; }
        opt = opt || {};
        ENC = opt.enc === 'utf-8' ? 'utf-8' : 'euc-kr';
        const zip = new JSZip();
        const notes = [`${zipName}`, `만든 날: ${new Date().toLocaleString()}`, `좌표계: KGD2002 동부원점 (EPSG:5187), 속성 글자: ${ENC === 'utf-8' ? 'UTF-8' : 'EUC-KR (원본 김해 GIS 와 같음)'}`, ''];
        layers.forEach(layer => {
            const valid = { ...layer, features: layer.features.filter(f => f.g && (layer.type === 'point' ? isFinite(f.g[0]) : f.g.length >= (layer.type === 'polygon' ? 3 : 2))) };
            const nm = safeName(layer.name);
            const { shp, shx } = buildShp(valid);
            zip.file(nm + '.shp', shp);
            zip.file(nm + '.shx', shx);
            zip.file(nm + '.dbf', buildDbf(valid));
            zip.file(nm + '.prj', PRJ_5187);
            zip.file(nm + '.cpg', ENC === 'utf-8' ? 'UTF-8' : 'EUC-KR');
            notes.push(`[${layer.name}] ${valid.features.length}개 (${layer.type === 'point' ? '점' : layer.type === 'line' ? '선' : '면'})`);
            layer.fields.forEach(f => notes.push(`  ${cutBytes(f.name, 10).padEnd(10)} ${f.label || ''}`));
            notes.push('');
        });
        (opt.files || []).forEach(f => zip.file(f.path, f.data));
        if ((opt.files || []).length) notes.push(`사진 ${opt.files.length}장: zip 안 '사진' 폴더. DBF 의 사진 칸에 파일 이름(여러 장은 ;)`);
        zip.file('필드설명.txt', '﻿' + notes.join('\r\n'));
        const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
        ENC = 'euc-kr';
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = safeName(zipName) + '.zip';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
        return true;
    }

    window.ShpExport = { download, toTM, buildShp, buildDbf, PRJ_5187, bytesOf, cutBytes, setEnc: (e) => { ENC = e === 'utf-8' ? 'utf-8' : 'euc-kr'; } };

    // ───────────────────────── 3.관망도 [내보내기]: 원본 레이어를 SHP 로 ─────────────────────────
    // 기준: 'cur' = 현장 수정(위치 이동·삭제·속성 수정·블록 경계) 반영 / 'orig' = 원본 데이터셋 그대로
    const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const EXPORT_LAYERS = [
        { key: 'blocks', name: '블록경계' },
        { key: 'pipesLm', name: '상수관로(LM)' },
        { key: 'pipesLm2', name: '상수관로(LM2)' },
        { key: 'servicePipes', name: '급수관로' },
        { key: 'valves', name: '밸브류' },
        { key: 'billingConsumers', name: '부과수용가' },
        { key: 'reservoirs', name: '정수장_배수지' },
        { key: 'boosters', name: '가압장 (원본 DB 형식만)' },
        { key: 'meters', name: '유량계 (원본 DB 형식만)' },
        { key: 'added', name: '현장추가' }
    ];
    // 고친 객체인지 (속성 수정·위치 이동·삭제·라벨·블록 경계) — '수정된 것만' 내보내기와 EDITED 칸 (2026-12-22)
    let KEEP_DEL = false;
    const curEdits = () => { const FE = window.FacilityEditor; try { return (FE && FE._state && FE._state().current) || {}; } catch (e) { return {}; } };
    const attrEd = (it, cur) => { const c = cur[it.id]; return !!(c && c.fields && Object.keys(c.fields).length); };
    const edOf = (it, cur) => !!(it._geomEdited || it._editLbl || it._edited || it._added || attrEd(it, cur || curEdits()));
    function pipeLayer(list, name, mode) {
        const cur = curEdits();
        const FE = window.FacilityEditor;
        const feats = [];
        list.forEach(p => {
            if (mode === 'cur' && p._deleted && !KEEP_DEL) return;
            const cs = mode === 'orig' && p._origGeom && p._origGeom.c ? p._origGeom.c : (p.coordinates || p.c);
            if (!cs || cs.length < 2) return;
            const b = mode === 'orig' && p._origGeom && p._origGeom.c ? p._origGeom.b : p.brk;
            const at = FE ? FE.attrsOf(p) : {};
            const lbl = mode === 'orig' ? p.pip_lbl : (p._editLbl || p.pip_lbl);
            const parts = String(lbl || '').split('/');
            feats.push({ g: cs, b, p: {
                ID: p.id, FTR_IDN: at.ftr ? Math.round(at.ftr) : '', SAA_CDE: at.saa || '',
                YEAR: parts[0] || '', MAT: parts[1] || '', DIA: (parts[2] || '').replace(/[^0-9.]/g, '') || p.dia || '',
                LEN: (parts[3] || '').replace(/[^0-9.]/g, '') || p.len || '', DEP: (parts[4] || '').replace(/[^0-9.]/g, ''),
                PIP_LBL: lbl || '', EDITED: mode === 'cur' && edOf(p, cur) ? 'Y' : '', DELETED: p._deleted ? 'Y' : ''
            } });
        });
        return { name, type: 'line', features: feats, fields: [
            { name: 'ID', label: '항목 번호(원본 순서)', type: 'C' }, { name: 'FTR_IDN', label: '관리번호', type: 'N' }, { name: 'SAA_CDE', label: '용도', type: 'C' },
            { name: 'YEAR', label: '설치년도', type: 'C' }, { name: 'MAT', label: '관종', type: 'C' }, { name: 'DIA', label: '관경(mm)', type: 'N' },
            { name: 'LEN', label: '연장(m)', type: 'N', dec: 2 }, { name: 'DEP', label: '심도(m)', type: 'N', dec: 2 }, { name: 'PIP_LBL', label: '관로 라벨', type: 'C' },
            { name: 'EDITED', label: '현장 수정 여부', type: 'C' }, { name: 'DELETED', label: '현장 삭제 표시', type: 'C' }] };
    }
    // only = '수정된 것만': 고친·옮긴·삭제한(DELETED=Y) 객체만, 현장 추가는 모두
    function buildOrigLayer(key, mode, only) {
        if (!only || mode !== 'cur' || key === 'added') return buildLayer(key, mode);
        KEEP_DEL = true;
        let L0;
        try { L0 = buildLayer(key, mode); } finally { KEEP_DEL = false; }
        const g = (window.mapManager && window.mapManager.gisData) || {}, cur = curEdits();
        const src = key === 'blocks' ? (g.blocks || []) : (g[key] || []);
        const ids = new Set(src.filter(it => it._deleted || edOf(it, cur)).map(it => it.id));
        const cut = (L) => (L ? { ...L, features: L.features.filter(f => f.p && ids.has(f.p.ID)) } : L);
        return Array.isArray(L0) ? L0.map(cut) : cut(L0);
    }
    function buildLayer(key, mode) {
        const m = window.mapManager, g = (m && m.gisData) || {};
        const cur = curEdits();
        const FE = window.FacilityEditor;
        const def = EXPORT_LAYERS.find(x => x.key === key);
        if (key === 'pipesLm' || key === 'pipesLm2' || key === 'servicePipes') return pipeLayer(g[key] || [], def.name, mode);
        if (key === 'blocks') {
            const list = mode === 'orig' ? (g._blocksOrig || g.blocks || []) : (g.blocks || []);
            return { name: def.name, type: 'polygon', features: list.filter(b => b.coordinates && b.coordinates.length >= 3).map(b => ({ g: b.coordinates, p: {
                ID: b.id, NAME: b.name, AREA_M2: window.LayerEdit ? Math.round(window.LayerEdit.ringAreaM2(b.coordinates)) : '', EDITED: mode === 'cur' && b._edited ? 'Y' : '', NEW: b._added ? 'Y' : '' } })),
                fields: [{ name: 'ID', label: '블록 ID', type: 'C' }, { name: 'NAME', label: '블록명', type: 'C' }, { name: 'AREA_M2', label: '면적(m²)', type: 'N' }, { name: 'EDITED', label: '경계 수정 여부', type: 'C' }, { name: 'NEW', label: '새로 그린 블록', type: 'C' }] };
        }
        if (key === 'valves') {
            return { name: def.name, type: 'point', features: (g.valves || []).filter(v => mode === 'orig' || !v._deleted || KEEP_DEL).map(v => {
                const pos = mode === 'orig' && v._origGeom ? v._origGeom : v;
                const at = FE ? FE.attrsOf(v) : {};
                const cl = mode === 'cur' && v._editCl !== undefined ? v._editCl : v.off === 2;
                return { g: [pos.lat, pos.lng], p: { ID: v.id, FTR_IDN: at.ftr ? Math.round(at.ftr) : '', CDE: v.cde, NAME: v.cat || '', DIA: v.dia || '', OPEN: cl ? '닫힘' : (v.off === 1 || v._editCl === false ? '열림' : ''), IST_YMD: at.ist || '', EDITED: mode === 'cur' && edOf(v, cur) ? 'Y' : '', DELETED: v._deleted ? 'Y' : '' } };
            }), fields: [{ name: 'ID', label: '항목 번호', type: 'C' }, { name: 'FTR_IDN', label: '관리번호', type: 'N' }, { name: 'CDE', label: '밸브 코드', type: 'C' }, { name: 'NAME', label: '밸브 종류', type: 'C' },
                { name: 'DIA', label: '구경', type: 'N' }, { name: 'OPEN', label: '개폐', type: 'C' }, { name: 'IST_YMD', label: '설치일자', type: 'C' }, { name: 'EDITED', label: '현장 수정 여부(위치·속성)', type: 'C' }, { name: 'DELETED', label: '현장 삭제 표시', type: 'C' }] };
        }
        if (key === 'billingConsumers') {
            return { name: def.name, type: 'point', features: (g.billingConsumers || []).filter(c => mode === 'orig' || !c._deleted || KEEP_DEL).map(c => {
                const pos = mode === 'orig' && c._origGeom ? c._origGeom : c;
                return { g: [pos.lat, pos.lng], p: { ID: c.id, NAME: c.name, CNO: c.cno, MNO: c.mno, BLK: c.blk, ADDR: c.addr, OADDR: c.oaddr, CAT: c.cat, DIA: c.dia, USE_M3: c.use, DAY_M3: c.day, CLS: c.cls, EDITED: mode === 'cur' && edOf(c, cur) ? 'Y' : '', DELETED: c._deleted ? 'Y' : '' } };
            }), fields: [{ name: 'ID', label: '항목 번호', type: 'C' }, { name: 'NAME', label: '수용가명', type: 'C' }, { name: 'CNO', label: '수용가번호', type: 'C' }, { name: 'MNO', label: '계량기번호', type: 'C' },
                { name: 'BLK', label: '소블록', type: 'C' }, { name: 'ADDR', label: '도로명 주소', type: 'C' }, { name: 'OADDR', label: '지번 주소', type: 'C' }, { name: 'CAT', label: '업종', type: 'C' },
                { name: 'DIA', label: '구경', type: 'N' }, { name: 'USE_M3', label: '월 사용량(m³)', type: 'N', dec: 1 }, { name: 'DAY_M3', label: '일평균(m³)', type: 'N', dec: 1 }, { name: 'CLS', label: '상태', type: 'C' }, { name: 'EDITED', label: '현장 수정 여부', type: 'C' }, { name: 'DELETED', label: '현장 삭제 표시', type: 'C' }] };
        }
        if (key === 'reservoirs') {
            return { name: def.name, type: 'point', features: (g.reservoirs || []).filter(r => r.lat && (mode === 'orig' || !r._deleted || KEEP_DEL)).map(r => ({ g: mode === 'orig' && r._origGeom ? [r._origGeom.lat, r._origGeom.lng] : [r.lat, r.lng], p: { ID: r.id, NAME: r.name, CDE: r.cde || '', HWL: (r.info || {}).hwl, LWL: (r.info || {}).lwl, VOL: (r.info || {}).vol } })),
                fields: [{ name: 'ID', label: '항목 번호', type: 'C' }, { name: 'NAME', label: '시설명', type: 'C' }, { name: 'CDE', label: '코드(SA113 정수장/SA114 배수지)', type: 'C' }, { name: 'HWL', label: 'H.W.L(EL.m)', type: 'N', dec: 2 }, { name: 'LWL', label: 'L.W.L(EL.m)', type: 'N', dec: 2 }, { name: 'VOL', label: '시설용량(m³)', type: 'N' }] };
        }
        if (key === 'added') {
            const list = FE ? FE.addedFeatures() : [];
            const fields = [{ name: 'ID', label: '현장 추가 ID', type: 'C' }, { name: 'TYPE', label: '종류', type: 'C' }, { name: 'ADDR', label: '주소', type: 'C' }, { name: 'BLK', label: '블록', type: 'C' }, { name: 'INFO', label: '입력값(JSON)', type: 'C' }, { name: 'REG_DATE', label: '등록일', type: 'C' }, { name: 'REG_BY', label: '등록자', type: 'C' }];
            const TN = { lm: '상수관로', sp: '급수관로', valve: '밸브', leak: '누수지점', consumer: '수용가' };
            const f = (a) => ({ g: a._geom === 'line' ? a.coordinates : [a.lat, a.lng], p: { ID: a.id, TYPE: TN[a.t] || ((FE.addTypeOf && FE.addTypeOf(a.t)) || {}).name || a.t, ADDR: (a.auto || {}).road || (a.auto || {}).parcel || '', BLK: (a.auto || {}).blk || '', INFO: JSON.stringify(a.init || {}), REG_DATE: String(a.createdAt || '').slice(0, 10), REG_BY: a.createdBy || '' } });
            return [
                { name: '현장추가_점', type: 'point', fields, features: list.filter(a => a._geom === 'point').map(f) },
                { name: '현장추가_선', type: 'line', fields, features: list.filter(a => a._geom === 'line').map(f) }
            ];
        }
        return null;
    }
    function openGisExport() {
        const old = document.getElementById('shpExportModal');
        if (old) old.remove();
        const wrap = document.createElement('div');
        wrap.className = 'svm-backdrop';
        wrap.id = 'shpExportModal';
        wrap.innerHTML = `<div class="svm-card" role="dialog" style="width:min(480px,96vw)">
            <div class="svm-head"><b>관망도 내보내기</b><button type="button" class="svm-x" title="닫기"><i class="fa-solid fa-xmark"></i></button></div>
            <div class="svm-body">
                <div class="svm-row"><span class="svm-lbl">형식</span><div class="svm-seg">
                    <label><input type="radio" name="gxFmt" value="shp" checked> SHP (zip)</label>
                    <label><input type="radio" name="gxFmt" value="geojson"> GeoJSON (기존)</label></div></div>
                <div class="svm-row"><span class="svm-lbl">기준</span><div class="svm-seg">
                    <label><input type="radio" name="gxMode" value="cur" checked> 현장 수정 반영</label>
                    <label><input type="radio" name="gxMode" value="orig"> 원본 그대로</label>
                    <label title="원본 DBF 의 필드·값을 그대로 쓰고, 기존 레이어에 반영된 수정만 맞는 필드에 넣음"><input type="radio" name="gxMode" value="db"> 원본 DB 형식</label></div></div>
                <div class="svm-note">원본 그대로: 위치 이동·삭제·블록 경계 수정 전의 데이터셋 값입니다. 현장 수정 반영: 지금 지도에 보이는 상태이며, 수정한 항목에는 EDITED=Y 가 붙습니다.<br><b>원본 DB 형식</b>: 원본 SHP 의 DBF 필드(FTR_CDE·MOP_CDE·STD_DIP… 전부)를 그대로 내보내고, 기존 레이어에 반영된 수정값을 맞는 필드에 넣습니다(관종→MOP_CDE·PIP_LBL, 개폐→OFF_CDE·OP/CL 등). 바꾼 칸은 zip 안 수정내역.csv. 현장조사 레이어(반영 전)는 빠집니다.</div>
                <div class="svm-seg" id="gxLayers" style="flex-direction:column;gap:4px">${EXPORT_LAYERS.map(l => `<label><input type="checkbox" value="${l.key}" ${['blocks', 'pipesLm', 'pipesLm2', 'valves'].includes(l.key) ? 'checked' : ''}> ${esc(l.name)}</label>`).join('')}</div>
                <label class="gx-only" title="고친(속성)·옮긴·삭제한 객체와 현장 추가한 객체만 담습니다. 삭제한 것은 DELETED=Y, 원본 DB 형식이면 수정내역.csv 에 '(삭제)'"><input type="checkbox" id="gxOnly"> <b>수정된 것만</b> <small>고친·옮긴·삭제한 객체 + 현장 추가 (원본 그대로에서는 안 됨)</small></label>
                <div class="svm-note" id="gxMsg">좌표계 EPSG:5187(원본과 같음), 한글은 UTF-8 입니다.</div>
            </div>
            <div class="svm-foot"><button type="button" class="svm-btn" data-x>닫기</button><button type="button" class="svm-btn primary" id="gxRun"><i class="fa-solid fa-file-export"></i> 내보내기</button></div></div>`;
        document.body.appendChild(wrap);
        const close = () => wrap.remove();
        const syncOnly = () => { const o = wrap.querySelector('#gxOnly'), md = wrap.querySelector('input[name="gxMode"]:checked').value, fm = wrap.querySelector('input[name="gxFmt"]:checked').value; o.disabled = md === 'orig' || fm === 'geojson'; if (o.disabled) o.checked = false; };
        wrap.querySelectorAll('input[name="gxMode"], input[name="gxFmt"]').forEach(i => { i.onchange = syncOnly; });
        wrap.querySelector('.svm-x').onclick = close;
        wrap.querySelector('[data-x]').onclick = close;
        wrap.querySelector('#gxRun').onclick = async () => {
            const fmt = wrap.querySelector('input[name="gxFmt"]:checked').value;
            const mode = wrap.querySelector('input[name="gxMode"]:checked').value;
            const m = window.mapManager;
            if (fmt === 'geojson') {
                close();
                if (m && typeof m.exportModifiedGisGeoJson === 'function') m.exportModifiedGisGeoJson();
                return;
            }
            const keys = [...wrap.querySelectorAll('#gxLayers input:checked')].map(i => i.value), only = wrap.querySelector('#gxOnly').checked;
            if (!keys.length) { alert('내보낼 레이어를 고르세요.'); return; }
            const msg = wrap.querySelector('#gxMsg');
            const btn = wrap.querySelector('#gxRun');
            if (mode === 'db') {
                if (!window.OrigExport) { alert('원본 DB 형식 도구를 불러오지 못했습니다.'); return; }
                btn.disabled = true;
                try {
                    const t0 = performance.now();
                    const r = await window.OrigExport.run(keys.filter(k => k !== 'added'), (t) => { msg.textContent = t; }, { onlyChanged: only });
                    msg.textContent = `완료 (${((performance.now() - t0) / 1000).toFixed(1)}초) · 바꾼 칸 ${r.changes}개${r.miss.length ? ' · 원본 DB 없음: ' + r.miss.join(', ') : ''}`;
                    setTimeout(close, 2500);
                } catch (e) { console.error(e); msg.textContent = '내보내기에 실패했습니다: ' + e.message; btn.disabled = false; }
                return;
            }
            btn.disabled = true;
            msg.textContent = '속성 자료를 준비하는 중…';
            try {
                if (window.FacilityEditor && window.FacilityEditor.loadAttrs) await window.FacilityEditor.loadAttrs();
                await new Promise(r => setTimeout(r, 30));
                const layers = [];
                keys.forEach(k => { const L0 = buildOrigLayer(k, mode, only); if (Array.isArray(L0)) L0.forEach(x => { if (x.features.length) layers.push(x); }); else if (L0 && (L0.features.length || !only)) layers.push(L0); });
                if (only && !layers.length) { msg.textContent = '고른 레이어에 수정한 객체가 없습니다.'; btn.disabled = false; return; }
                msg.textContent = `SHP 만드는 중… (${layers.reduce((s, l) => s + l.features.length, 0).toLocaleString()}개)`;
                await new Promise(r => setTimeout(r, 30));
                const d = new Date();
                await download(`김해관망_${mode === 'orig' ? '원본' : only ? '수정분' : '현장수정반영'}_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`, layers);
                close();
            } catch (e) {
                console.error(e);
                msg.textContent = '내보내기에 실패했습니다: ' + e.message;
                btn.disabled = false;
            }
        };
    }
    window.GisExport = { open: openGisExport, buildOrigLayer };
})();
