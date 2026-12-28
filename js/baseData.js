/**
 * 기초자료(공급량·부과량·누수수리·목표유수율) 항목별 올리기·배포·받기 (2026-12-14 사용자 요청)
 *  - 이 프로그램이 주 프로그램: 관리자 '기초자료 관리' 창에서 엑셀을 올리면 Water Manager 와 같은 방식으로 읽고,
 *    바뀐 항목만 클라우드에 배포. 관망도(GIS)는 사이트 파일로 배포되므로 클라우드에 올리지 않음.
 *  - 클라우드(water-manager-85b72):
 *      waterManager/payload + metadata          = 예전 Water Manager 가 올린 전체 묶음(그대로 둠, 기준 자료)
 *      waterManager/parts/{묶음}                = 'ZIP:' 압축 문자열, 묶음 = supply-YYYY-MM(공급량 한 달) · charge · repair · target
 *      waterManager/partsMeta/{묶음}            = {ts, at, by, size, n, first, last, lastFile, files}
 *      waterManager/deployLog/{ts}              = {at, by, keys, text}
 *    화면 자료 = 기준 묶음(없으면 로컬 시드) 위에 '기준보다 늦게 배포된' 묶음을 덮어씀(공급량은 그 달 전체를 바꿈).
 *    Water Manager 로 다시 전체를 올리면(기준이 더 새것) 그 전 묶음은 덮어쓰지 않음.
 *  - 받은 자료는 이 기기 IndexedDB(gimhae_basedata_v1)에 두고, 다음부터는 바뀐 묶음만 받음(무료 요금제 내려받기 절약).
 *  - 시험할 때는 window.__baseDataDb 에 가짜 저장소를 넣음(운영 클라우드에 쓰지 않음).
 */
(function () {
    'use strict';

    const ROOT = 'waterManager';
    const MAX_STR = 10485760 - 8192;      // Firebase 글자 값 한도(10MB)보다 조금 작게
    const IDB_NAME = 'gimhae_basedata_v1', IDB_STORE = 'kv';
    const ITEMS = {
        supply: { name: '공급량', input: 'fileSupplyInput', drop: 'dropZoneSupply', status: 'supplyFileStatus' },
        charge: { name: '부과량', input: 'fileChargeInput', drop: 'dropZoneCharge', status: 'chargeFileStatus' },
        repair: { name: '누수수리', input: 'fileRepairInput', drop: 'dropZoneRepair', status: 'repairFileStatus' },
        target: { name: '목표유수율', input: 'fileTargetInput', drop: 'dropZoneTarget', status: 'targetFileStatus' }
    };

    const G = () => window.GlobalWaterData;
    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const p2 = n => String(n).padStart(2, '0');
    const fmtDate = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
    const fmtAt = ts => { const d = new Date(ts); return `${fmtDate(d)} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
    const whoAmI = () => {
        let by = (document.getElementById('inputSurveyor')?.value || localStorage.getItem('last_surveyor_name') || '').trim();
        return by || '관리자';
    };
    function cloud() {
        if (window.__baseDataDb) return window.__baseDataDb;
        if (typeof firebase === 'undefined') return null;
        try { return firebase.database(); } catch (e) { return null; }
    }

    // ------------------------------------------------------------------
    // Water Manager 와 같은 블록 이름 맞춤 (water_manager.js getNormalizedBlockName 그대로)
    //  ※ cloudSync.js 의 getNormalizedBlockName 은 '주촌2' → '주촌직결2' 가 더 있어 자료가 섞이므로 쓰지 않음
    // ------------------------------------------------------------------
    function wmBlockName(name, sheetName = '') {
        if (!name) return '';
        // 엑셀 칸 안 줄바꿈: SheetJS 0.18.5 는 \r\n, Water Manager(최신판)는 \n 로 읽음 → \n 으로 맞춤('명동산단\n(중블록)')
        const cleanName = String(name).replace(/\r\n?/g, '\n').trim();
        const cleanSheet = String(sheetName || '').trim();
        if (cleanSheet.includes('중블록') || cleanName === '한림중블록' || cleanName === '진례직결' || cleanName === '망천직결' || cleanName === '주촌직결2') {
            if (cleanName === '진례' || cleanName === '진례직결') return '진례직결';
            if (cleanName === '한림' || cleanName === '한림중블록') return '한림직결5';
            if (cleanName === '망천' || cleanName === '망천직결') return '망천직결';
            if (cleanName === '주촌2' || cleanName === '주촌직결2') return '주촌직결2';
        }
        if (cleanName === '한림5') return '한림5';
        const mapping = {
            '진례': '진례직결', '진례직결': '진례직결', '한림': '한림직결5', '한림중블록': '한림직결5',
            '한림1': '한림직결1', '한림2': '한림직결2', '한림3': '한림직결3', '한림4': '한림직결4',
            '망천': '망천직결', '망천직결': '망천직결', '주촌직결2': '주촌직결2'
        };
        return mapping[cleanName] || cleanName;
    }

    // ------------------------------------------------------------------
    // 엑셀 읽기 (Water Manager 와 같은 규칙)
    // ------------------------------------------------------------------
    // 공급량: 파일 이름 YYYYMMDD(.xlsx) → 하루 전이 자료일. 시트마다 4행 블록명, 7행 0시 적산, 31행 24시 적산, 34행 일공급량,
    //   7~31행 순시유량 중 0 초과 1만 미만 최솟값 = 야간최소, 32·33행 최저·최고 수압(배수지·정수장 시트는 3칸 간격, 수압 0)
    async function readSupplyFile(file) {
        const base = file.name.split('.')[0];
        if (!/^\d{8}$/.test(base)) return { skip: '파일 이름이 날짜(YYYYMMDD)가 아님' };
        const fd = new Date(+base.slice(0, 4), +base.slice(4, 6) - 1, +base.slice(6, 8));
        fd.setDate(fd.getDate() - 1);
        const date = fmtDate(fd);
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        const out = {};
        wb.SheetNames.forEach(sheetName => {
            const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1 });
            if (rows.length < 34) return;
            const row4 = rows[3] || [], row7 = rows[6] || [], row31 = rows[30] || [], row32 = rows[31] || [], row33 = rows[32] || [], row34 = rows[33] || [];
            const special = sheetName.includes('배수지') || sheetName.includes('정수장');
            const colStep = special ? 3 : 4, pressOffset = special ? 2 : 3;
            for (let col = 1; col < row4.length; col += colStep) {
                const raw = row4[col] ? String(row4[col]).trim() : null;
                const b = wmBlockName(raw, sheetName);
                if (!b || b === 'undefined' || b === 'null' || b === 'W' || b === 'w' || (b.startsWith('B') && b.length <= 2)) break;
                let minVal = Infinity;
                for (let i = 6; i <= 30; i++) {
                    const v = rows[i] ? rows[i][col + 1] : undefined;
                    if (typeof v === 'number' && v > 0 && v < 10000) minVal = Math.min(minVal, v);
                }
                const pv = (row, c) => typeof row[c] === 'number' ? row[c].toFixed(2) : (row[c] || 0);
                out[b] = {
                    totalSupply: row34[col] || 0,
                    nightMin: minVal === Infinity ? 0 : Number(minVal.toFixed(1)),
                    minPress: special ? 0 : pv(row32, col + pressOffset),
                    maxPress: special ? 0 : pv(row33, col + pressOffset),
                    accStart: row7[col] || 0,
                    accEnd: row31[col] || 0
                };
            }
        });
        if (!Object.keys(out).length) return { skip: '블록 자료를 찾지 못함(34행 미만)' };
        return { date, blocks: out };
    }

    // 부과량: 파일 이름 '(YYMM)' → 사용월 = 한 달 전(2602 → 26년 1월분), 'sheet1' 시트, 20열(T) 블록·11열(K) 사용량,
    //   일평균 = 사용량 ÷ (M-2)월 16일 ~ (M-1)월 15일 일수. 같은 달 파일이 이번에 여러 개면 더함(다시 올리면 그 달은 새로 바꿈)
    async function readChargeFile(file, acc) {
        const m = file.name.match(/\((\d{4})\)/);
        if (!m) return { skip: '파일 이름에 (YYMM) 없음, 예: 부과량자료(2612).xlsx' };
        const yy = parseInt(m[1].slice(0, 2), 10), mm = parseInt(m[1].slice(2, 4), 10);
        let uy = yy, um = mm - 1;
        if (um === 0) { um = 12; uy = yy - 1; }
        const monthKey = `${uy}년 ${um}월`;
        const y4 = 2000 + yy;
        const days = Math.round((new Date(y4, mm - 2, 15) - new Date(y4, mm - 3, 16)) / 86400000) + 1;
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        const sn = wb.SheetNames.find(n => n.toLowerCase() === 'sheet1');
        if (!sn) return { skip: "'sheet1' 시트 없음" };
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1 });
        const mo = acc[monthKey] || (acc[monthKey] = { data: {}, days });
        let n = 0;
        for (let i = 1; i < rows.length; i++) {
            const row = rows[i];
            if (!row || row.length < 20) continue;
            let b = wmBlockName(String(row[19] || '').trim());
            if (!b || b === 'null' || b === 'undefined') b = '비어있음';
            const usage = parseFloat(row[10] || 0);
            (mo.data[b] = mo.data[b] || { usage: 0, avg: 0 }).usage += usage;
            n++;
        }
        Object.values(mo.data).forEach(v => { v.avg = v.usage / days; });
        return { month: monthKey, rows: n, days };
    }

    function parseRepairDate(str) {
        const clean = String(str).replace(/[^0-9]/g, '');
        let y, m, d;
        if (clean.length === 6) { y = '20' + clean.substring(0, 2); m = clean.substring(2, 4); d = clean.substring(4, 6); }
        else if (clean.length === 8) { y = clean.substring(0, 4); m = clean.substring(4, 6); d = clean.substring(6, 8); }
        else {
            const parts = String(str).split(/[\.\-\/]/);
            if (parts.length !== 3) return null;
            y = parts[0].length === 2 ? '20' + parts[0] : parts[0];
            m = parts[1].padStart(2, '0'); d = parts[2].padStart(2, '0');
        }
        const f = `${y}-${m}-${d}`;
        return isNaN(Date.parse(f)) ? null : f;
    }

    // 누수수리: 이번에 올린 파일들로 전체를 새로 만듦(Water Manager 와 같음). 머리글 이름으로 열을 찾음
    async function readRepairFile(file, acc) {
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        const json = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
        if (!json || json.length < 2) return { skip: '자료 없음' };
        const head = json[0] || [];
        const col = (keys, def) => {
            for (let c = 0; c < head.length; c++) { const h = String(head[c] || '').trim(); if (keys.some(k => h.includes(k))) return c; }
            return def;
        };
        const C = {
            id: col(['탐사번호', '연번', '번호'], 0), sd: col(['탐사일시', '탐사일자', '탐사일'], 1), we: col(['날씨'], 2),
            blk: col(['구역번호', '구역', '블록'], 3), loc: col(['누수위치', '위치', '주소'], 4), inv: col(['탐사자'], 5),
            eq: col(['탐사장비', '장비'], 6), pe: col(['추정관종'], 7), de: col(['추정관경'], 8), pav: col(['포장종류', '포장'], 9),
            w: col(['도로폭', '폭'], 10), st: col(['오탐유무', '오탐', '상태'], 11), n1: col(['비고_1', '비고1'], 12),
            rd: col(['수리일자', '수리일'], 13), pipe: col(['누수관종'], 14), dia: col(['관경'], 15), part: col(['누수부위'], 16),
            cause: col(['누수원인'], 17), cont: col(['수리내용'], 18), firm: col(['수리업체', '업체'], 19), n2: col(['비고_2', '비고2', '비고'], 20)
        };
        const S = v => String(v || '').trim();
        let n = 0;
        for (let i = 1; i < json.length; i++) {
            const row = json[i];
            if (!row || row.length === 0 || row.every(c => c === null || c === undefined || String(c).trim() === '')) continue;
            const rawBlock = S(row[C.blk]);
            if (!rawBlock) continue;
            const block = wmBlockName(rawBlock);
            const rawStatus = S(row[C.st]);
            const rawRepairDate = S(row[C.rd]);
            const cleanRepairDate = parseRepairDate(rawRepairDate);
            const isFalsePositive = rawStatus === '오탐';
            const isUnrepaired = !isFalsePositive && (rawStatus === '미수리' || rawRepairDate === '미수리' || !rawRepairDate || rawRepairDate === 'null');
            const isRepaired = !isFalsePositive && !isUnrepaired && cleanRepairDate !== null;
            if (block && isUnrepaired) acc.unrepairedData[block] = (acc.unrepairedData[block] || 0) + 1;
            if (block && isRepaired && cleanRepairDate) {
                const a = acc.repairData[block] || (acc.repairData[block] = []);
                if (!a.includes(cleanRepairDate)) a.push(cleanRepairDate);
            }
            let rawSurveyDate = S(row[C.sd]);
            if (typeof row[C.sd] === 'number') {
                const d = XLSX.SSF.parse_date_code(row[C.sd]);
                if (d) rawSurveyDate = `${d.y}.${p2(d.m)}.${p2(d.d)}`;
            }
            const T = v => v !== undefined ? String(v).trim() : '';
            acc.leakRecords.push({
                id: row[C.id] !== undefined ? row[C.id] : i, surveyDate: rawSurveyDate, weather: S(row[C.we]),
                block, rawBlock, location: S(row[C.loc]), investigator: S(row[C.inv]), equipment: S(row[C.eq]),
                pipeTypeEst: S(row[C.pe]), pipeDiaEst: T(row[C.de]), pavement: S(row[C.pav]), roadWidth: T(row[C.w]),
                status: rawStatus || (isRepaired ? '정탐' : ''), note1: S(row[C.n1]), repairDate: rawRepairDate, cleanRepairDate,
                pipeType: S(row[C.pipe]), pipeDia: T(row[C.dia]), leakPart: S(row[C.part]), leakCause: S(row[C.cause]),
                repairContent: S(row[C.cont]), contractor: S(row[C.firm]), note2: S(row[C.n2]),
                isFalsePositive, isUnrepaired, isRepaired
            });
            n++;
        }
        return { rows: n };
    }

    // 목표유수율: A열 블록, B열 기준, C열 목표(숫자인 줄만). 블록별로 덮어씀, '한림5' 는 '한림직결5' 에도
    async function readTargetFile(file, acc) {
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
        let n = 0;
        rows.forEach((r, i) => {
            if (i === 0 || !r) return;
            const raw = r[0] ? String(r[0]).trim() : null;
            const b = wmBlockName(raw);
            const std = parseFloat(r[1]), target = parseFloat(r[2]);
            if (!b || isNaN(target)) return;
            const o = { std: isNaN(std) ? 0 : std, target };
            acc[b] = o;
            if (raw === '한림5' || b === '한림5') acc['한림직결5'] = o;
            n++;
        });
        return n ? { rows: n } : { skip: '블록·목표 값 없음' };
    }

    // ------------------------------------------------------------------
    // 기기 저장(IndexedDB)
    // ------------------------------------------------------------------
    let idbP = null;
    function idb() {
        if (idbP) return idbP;
        idbP = new Promise((res) => {
            try {
                const rq = indexedDB.open(IDB_NAME, 1);
                rq.onupgradeneeded = () => rq.result.createObjectStore(IDB_STORE);
                rq.onsuccess = () => res(rq.result);
                rq.onerror = () => res(null);
            } catch (e) { res(null); }
        });
        return idbP;
    }
    async function idbOp(mode, fn) {
        const d = await idb();
        if (!d) return null;
        return new Promise((res) => {
            try {
                const tx = d.transaction(IDB_STORE, mode);
                const r = fn(tx.objectStore(IDB_STORE));
                tx.oncomplete = () => res(r && 'result' in r ? r.result : null);
                tx.onerror = tx.onabort = () => res(null);
            } catch (e) { res(null); }
        });
    }
    const idbGet = k => idbOp('readonly', s => s.get(k));
    const idbSet = (k, v) => idbOp('readwrite', s => s.put(v, k));
    const idbDel = k => idbOp('readwrite', s => s.delete(k));
    const idbKeys = () => idbOp('readonly', s => s.getAllKeys());

    // ------------------------------------------------------------------
    // 상태
    // ------------------------------------------------------------------
    let seed = null;            // 처음 화면에 있던 로컬 시드 (클라우드 기준 묶음이 없을 때의 바탕)
    let legacy = null;          // {ts, updatedAt, state}  예전 전체 묶음
    let legacyMeta = null;
    let parts = {};             // 묶음 → {ts, data}
    let partsMeta = {};         // 묶음 → 클라우드의 meta
    let loadedCache = false;
    let syncing = null;
    const LAZY = 'consumer';    // 수용가별 월 사용량(js/consumerCharge.js): 다른 묶음과 달리 유수율분석을 열 때만 받음
    const pending = { supply: {}, charge: {}, consumer: null, repair: null, target: null, files: { supply: [], charge: [], repair: [], target: [] }, notes: {} };

    const monthOf = d => String(d).slice(0, 7);
    const partKeysOf = item => item === 'supply'
        ? [...new Set(Object.keys(pending.supply).map(d => 'supply-' + monthOf(d)))].sort()
        : ((item === 'charge' ? Object.keys(pending.charge).length : pending[item]) ? (item === 'charge' && pending.consumer ? [item, LAZY] : [item]) : []);
    const hasPending = item => partKeysOf(item).length > 0;
    const pendingCount = () => Object.keys(ITEMS).reduce((s, k) => s + partKeysOf(k).length, 0);

    function snapshotSeed() {
        if (seed) return;
        const g = G() || {};
        seed = {
            supplyData: g.supplyData || {}, chargeData: g.chargeData || {}, repairData: g.repairData || {},
            unrepairedData: g.unrepairedData || {}, leakRecords: g.leakRecords || [], targetYieldData: g.targetYieldData || {},
            supplyDeps: g.supplyDeps || {}, chargeDeps: g.chargeDeps || {}, blocks: g.blocks || [],
            filterStartDate: g.filterStartDate, filterEndDate: g.filterEndDate
        };
    }

    // 기준 + 늦게 배포된 묶음 + 아직 배포 안 한 올린 자료
    function compose() {
        const base = (legacy && legacy.state) || seed || {};
        const o = {
            supplyData: Object.assign({}, base.supplyData),
            chargeData: Object.assign({}, base.chargeData),
            repairData: base.repairData || {}, unrepairedData: base.unrepairedData || {}, leakRecords: base.leakRecords || [],
            targetYieldData: Object.assign({}, base.targetYieldData),
            supplyDeps: base.supplyDeps || {}, chargeDeps: base.chargeDeps || {},
            blocks: (base.blocks || []).slice(),
            filterStartDate: base.filterStartDate, filterEndDate: base.filterEndDate
        };
        const lts = legacy ? legacy.ts : 0;
        Object.keys(parts).sort().forEach(k => {
            const p = parts[k];
            if (!p || !p.data || !(p.ts > lts)) return;
            if (k.startsWith('supply-')) {
                const ym = k.slice(7);
                Object.keys(o.supplyData).forEach(d => { if (d.startsWith(ym)) delete o.supplyData[d]; });
                Object.assign(o.supplyData, p.data.dates || {});
            } else if (k === 'charge') {
                o.chargeData = Object.assign({}, p.data.chargeData || {});
            } else if (k === 'repair') {
                o.repairData = p.data.repairData || {}; o.unrepairedData = p.data.unrepairedData || {}; o.leakRecords = p.data.leakRecords || [];
            } else if (k === 'target') {
                o.targetYieldData = Object.assign({}, p.data.targetYieldData || {});
            }
        });
        Object.keys(pending.supply).forEach(d => { o.supplyData[d] = Object.assign({}, o.supplyData[d], pending.supply[d]); });
        Object.keys(pending.charge).forEach(m => { o.chargeData[m] = pending.charge[m]; });
        if (pending.repair) { o.repairData = pending.repair.repairData; o.unrepairedData = pending.repair.unrepairedData; o.leakRecords = pending.repair.leakRecords; }
        if (pending.target) o.targetYieldData = Object.assign(o.targetYieldData, pending.target);
        const bs = new Set(o.blocks);
        Object.values(o.supplyData).forEach(day => Object.keys(day || {}).forEach(b => bs.add(b)));
        o.blocks = Array.from(bs);
        return o;
    }

    // 최신 파일 이름 기록: 올린 자료 → 배포 기록(partsMeta) 순
    function sourceFiles() {
        const sf = {};
        const sup = Object.keys(partsMeta).filter(k => k.startsWith('supply-') && partsMeta[k] && partsMeta[k].lastFile)
            .map(k => partsMeta[k]).sort((a, b) => String(a.last).localeCompare(String(b.last)));
        if (sup.length) { const m = sup[sup.length - 1]; sf.supply = { file: m.lastFile, dataDate: m.last, at: m.ts }; }
        if (partsMeta.charge && partsMeta.charge.lastFile) sf.charge = { file: partsMeta.charge.lastFile, month: partsMeta.charge.last, at: partsMeta.charge.ts };
        const pf = pending.notes;
        if (pf.supply) sf.supply = pf.supply;
        if (pf.charge) sf.charge = pf.charge;
        return sf;
    }

    function latestDeploy() {
        let ts = legacyMeta && legacyMeta.timestamp || 0, at = legacyMeta && legacyMeta.updatedAt || '', by = 'Water Manager';
        Object.values(partsMeta).forEach(m => { if (m && m.ts > ts) { ts = m.ts; at = m.at; by = m.by; } });
        return ts ? { ts, at, by } : null;
    }

    function apply(opt) {
        const t0 = performance.now();
        const o = compose();
        Object.assign(G(), o);
        G().sourceFiles = sourceFiles();
        const ld = latestDeploy();
        G().metadata = ld ? Object.assign({}, legacyMeta || {}, { updatedAt: ld.at, timestamp: ld.ts, by: ld.by }) : (legacyMeta || null);
        try { if (typeof window.computeSupplyGapFill === 'function') window.computeSupplyGapFill(); } catch (e) { console.warn('[BaseData] 나눠 채우기 생략:', e); }
        if (!(opt && opt.quiet) && typeof window.onCloudDataRefreshed === 'function') { try { window.onCloudDataRefreshed(); } catch (e) { console.warn(e); } }
        renderUi();
        console.log(`[BaseData] 화면 자료 반영: 공급량 ${Object.keys(o.supplyData).length}일 · 부과량 ${Object.keys(o.chargeData).length}개월 · ${Math.round(performance.now() - t0)}ms`);
    }

    async function decompress(raw) {
        if (typeof window.__cloudDecompress === 'function') return window.__cloudDecompress(raw);
        return typeof raw === 'string' ? JSON.parse(raw) : raw;
    }
    async function compress(obj) {
        if (typeof window.__cloudCompress === 'function') return window.__cloudCompress(obj);
        return JSON.stringify(obj);
    }

    async function loadCache() {
        if (loadedCache) return false;
        loadedCache = true;
        const keys = (await idbKeys()) || [];
        let got = false;
        for (const k of keys) {
            if (k === 'part:' + LAZY) continue;
            const v = await idbGet(k);
            if (!v) continue;
            if (k === 'legacy') { legacy = v; got = true; }
            else if (k === 'legacyMeta') legacyMeta = v;
            else if (k === 'partsMeta') partsMeta = v || {};
            else if (String(k).startsWith('part:')) { parts[String(k).slice(5)] = v; got = true; }
        }
        return got;
    }

    let cacheP = null, cacheUsed = false;
    function cacheOnce() { return cacheP || (cacheP = loadCache().catch(() => false)); }
    // 이 기기에 받아 둔 자료가 있는지: 있으면 처음 시드 파일(data/firebase_state.json, 8MB)을 받지 않음 (2026-12-16 속도 개선, js/cloudSync.js)
    async function hasCache() { await cacheOnce(); return !!(legacy && legacy.state && legacy.state.supplyData && Object.keys(legacy.state.supplyData).length); }

    // 클라우드와 맞추기: 배포 기록(작음)만 읽고, 바뀐 묶음만 내려받음
    async function sync(opt) {
        opt = opt || {};
        if (syncing) return syncing;
        syncing = (async () => {
            snapshotSeed();
            const fromCache = (await cacheOnce()) && !cacheUsed;
            cacheUsed = true;
            if (fromCache && window.GisPack && window.GisPack.unpacking) await window.GisPack.unpacking;   // 관망도를 푸는 중(약 0.6초)이면 끝난 뒤에 계산 (끼어들면 지도가 약 1초 늦게 뜸)
            if (fromCache && window.RefData) await window.RefData.soon(1500);     // 유수율 기준 자료가 곧 오면 함께 한 번만 그림 (js/refData.js)
            if (fromCache) apply({ quiet: false });
            const db = cloud();
            if (!db) { setStatus('normal', '클라우드 연결 없음'); return { ok: false, err: '클라우드 연결 없음' }; }
            setStatus('syncing', '클라우드 확인 중…');
            const [mSnap, pmSnap] = await Promise.all([db.ref(ROOT + '/metadata').once('value'), db.ref(ROOT + '/partsMeta').once('value')]);
            const lm = mSnap.val(), pm = pmSnap.val() || {};
            const got = [];
            if (lm && lm.timestamp && (!legacy || legacy.ts !== lm.timestamp || opt.force)) {
                const raw = (await db.ref(ROOT + '/payload').once('value')).val();
                if (raw) {
                    const st = await decompress(raw);
                    if (st && typeof st === 'object') {
                        delete st.gisData;   // 관망도는 사이트 파일 것을 씀
                        legacy = { ts: lm.timestamp, updatedAt: lm.updatedAt, state: st };
                        idbSet('legacy', legacy);
                        got.push('전체 묶음(' + (lm.updatedAt || '') + ')');
                    }
                }
            }
            legacyMeta = lm || null;
            idbSet('legacyMeta', legacyMeta);
            const keys = Object.keys(pm);
            for (const k of keys) {
                const m = pm[k];
                if (!m || !m.ts) continue;
                if (k === LAZY) { if (((partsMeta[k] || {}).ts || 0) !== m.ts) got.push(k); continue; }      // 바뀐 것만 알리고 내용은 consumerPart 가 받음
                if (parts[k] && parts[k].ts === m.ts && !opt.force) continue;
                const raw = (await db.ref(ROOT + '/parts/' + k).once('value')).val();
                if (raw == null) continue;
                const data = await decompress(raw);
                parts[k] = { ts: m.ts, data };
                idbSet('part:' + k, parts[k]);
                got.push(k);
            }
            Object.keys(parts).forEach(k => { if (!pm[k]) { delete parts[k]; idbDel('part:' + k); got.push('-' + k); } });
            partsMeta = pm;
            idbSet('partsMeta', partsMeta);
            try { localStorage.setItem('GlobalWaterData_Timestamp', String((latestDeploy() || {}).ts || 0)); } catch (e) {}
            if (got.length || !fromCache) apply();
            else renderUi();
            const ld = latestDeploy();
            setStatus('success', ld ? `최신 (${ld.at})` : '클라우드 배포 자료 없음');
            if (got.length) console.log('[BaseData] 받은 묶음:', got.join(', '));
            return { ok: true, got };
        })().catch(err => {
            console.error('[BaseData] 받기 오류:', err);
            setStatus('error', '받기 실패: ' + (err.message || err));
            return { ok: false, err: err.message || String(err) };
        }).finally(() => { syncing = null; });
        return syncing;
    }

    // 수용가별 월 사용량 묶음: 기기에 둔 것이 배포 기록과 같으면 그것, 아니면 내려받음. 배포 전 자료가 있으면 합쳐서 돌려줌
    let lazyP = null;
    async function consumerCloud() {
        await cacheOnce();
        if (syncing) await syncing;
        const m = partsMeta[LAZY];
        if (!m || !m.ts) return null;
        if (parts[LAZY] && parts[LAZY].ts === m.ts) return parts[LAZY].data;
        if (!lazyP) lazyP = (async () => {
            const c = await idbGet('part:' + LAZY);
            if (c && c.ts === m.ts) { parts[LAZY] = c; return c.data; }
            const db = cloud(), raw = db ? (await db.ref(ROOT + '/parts/' + LAZY).once('value')).val() : null;
            if (raw == null) throw new Error('수용가별 사용량을 받지 못했습니다.');
            parts[LAZY] = { ts: m.ts, data: await decompress(raw) };
            idbSet('part:' + LAZY, parts[LAZY]);
            return parts[LAZY].data;
        })().finally(() => { lazyP = null; });
        return lazyP;
    }
    async function consumerPart() {
        const c = await consumerCloud();
        return pending.consumer ? window.ConsumerCharge.merge(c, pending.consumer) : c;
    }
    const consumerVer = () => `${(partsMeta[LAZY] || {}).ts || 0}|${pending.consumer ? pending.consumer._t : ''}`;
    const setConsumer = (p) => { pending.consumer = p && p.no && p.no.length && window.ConsumerCharge ? p : null; if (pending.consumer) Object.defineProperty(p, '_t', { value: Date.now(), configurable: true }); };

    // ------------------------------------------------------------------
    // 올리기(엑셀 읽기) → pending
    // ------------------------------------------------------------------
    async function addFiles(item, fileList, opt0) {
        opt0 = opt0 || {};
        const files = Array.from(fileList || []).filter(f => !/^~\$/.test(f.name));
        if (!files.length) return;
        // 부과량은 1.부과량검토에서 칸 이름을 골라 관망도 레이어와 함께 올림 (2026-12-15 사용자 요청)
        if (item === 'charge' && window.ChargeReview && window.ChargeReview.openUpload && !opt0.legacy) {
            const inp = $(ITEMS.charge.input); if (inp) inp.value = '';
            if (files.length > 1) alert('부과량은 한 번에 한 달씩 올립니다. 첫 파일만 엽니다: ' + files[0].name);
            window.ChargeReview.openUpload(files[0]);
            return { ok: 0, skipped: [], moved: true };
        }
        if (typeof XLSX === 'undefined') { alert('엑셀 읽기 도구(SheetJS)가 아직 준비되지 않았습니다. 잠시 뒤 다시 해 주세요.'); return; }
        snapshotSeed();
        const st = $(ITEMS[item].status);
        if (st) { st.textContent = `읽는 중… (${files.length}개 파일)`; st.style.color = '#2563EB'; }
        const t0 = performance.now();
        const skipped = [], okNames = [];
        try {
            if (item === 'supply') {
                for (const f of files.sort((a, b) => a.name.localeCompare(b.name))) {
                    const r = await readSupplyFile(f);
                    if (r.skip) { skipped.push(`${f.name}: ${r.skip}`); continue; }
                    pending.supply[r.date] = Object.assign(pending.supply[r.date] || {}, r.blocks);
                    okNames.push(f.name);
                    if (!pending.notes.supply || r.date >= pending.notes.supply.dataDate) pending.notes.supply = { file: f.name, dataDate: r.date, at: Date.now() };
                }
            } else if (item === 'charge') {
                const acc = {};
                const fileOf = {};
                for (const f of files) {
                    const r = await readChargeFile(f, acc);
                    if (r.skip) { skipped.push(`${f.name}: ${r.skip}`); continue; }
                    okNames.push(f.name); fileOf[r.month] = f.name;
                }
                Object.keys(acc).forEach(mk => { pending.charge[mk] = acc[mk].data; });
                const ord = k => { const m = String(k).match(/^(\d{2})년\s*(\d{1,2})월$/); return m ? (+m[1]) * 12 + (+m[2]) : -1; };
                const last = Object.keys(pending.charge).sort((a, b) => ord(a) - ord(b)).pop();
                if (last && fileOf[last]) pending.notes.charge = { file: fileOf[last], month: last, at: Date.now() };
            } else if (item === 'repair') {
                const acc = { repairData: {}, unrepairedData: {}, leakRecords: [] };
                for (const f of files) {
                    const r = await readRepairFile(f, acc);
                    if (r.skip) { skipped.push(`${f.name}: ${r.skip}`); continue; }
                    okNames.push(f.name);
                }
                if (okNames.length) pending.repair = acc;
            } else if (item === 'target') {
                const acc = Object.assign({}, pending.target || {});
                for (const f of files) {
                    const r = await readTargetFile(f, acc);
                    if (r.skip) { skipped.push(`${f.name}: ${r.skip}`); continue; }
                    okNames.push(f.name);
                }
                if (okNames.length) pending.target = acc;
            }
        } catch (e) {
            console.error('[BaseData] 읽기 오류:', e);
            skipped.push('읽기 오류: ' + (e.message || e));
        }
        pending.files[item] = pending.files[item].concat(okNames);
        const ms = Math.round(performance.now() - t0);
        console.log(`[BaseData] ${ITEMS[item].name} ${okNames.length}개 파일 읽음 · ${ms}ms`);
        if (okNames.length) apply();
        else renderUi();
        if (skipped.length) alert(`${ITEMS[item].name} 파일 ${skipped.length}개는 읽지 않았습니다.\n\n` + skipped.slice(0, 15).join('\n'));
        return { ok: okNames.length, skipped, ms };
    }

    function discard(item) {
        if (item === 'supply') { pending.supply = {}; delete pending.notes.supply; }
        else if (item === 'charge') { pending.charge = {}; pending.consumer = null; delete pending.notes.charge; }
        else pending[item] = null;
        pending.files[item] = [];
        const inp = $(ITEMS[item].input); if (inp) inp.value = '';
        apply();
    }

    // 올린 자료 요약(배포 전)
    function pendingSummary(item) {
        const fl = pending.files[item];
        const names = fl.slice().sort();
        const fileTxt = names.length > 1 ? `${names[0]} ~ ${names[names.length - 1]} (${names.length}개)` : (names[0] || '');
        if (item === 'supply') {
            const ds = Object.keys(pending.supply).sort();
            if (!ds.length) return null;
            const cur = compose();
            const old = (legacy && legacy.state) || seed || {};
            let nNew = 0; ds.forEach(d => { if (!old.supplyData || !old.supplyData[d]) nNew++; });
            const months = partKeysOf('supply').map(k => k.slice(7).replace('-', '년 ') + '월');
            return `${fileTxt} → 자료일 ${ds[0]} ~ ${ds[ds.length - 1]} (${ds.length}일${nNew ? `, 새 날 ${nNew}` : ''}) · 배포 묶음 ${months.join(', ')}` + (cur ? '' : '');
        }
        if (item === 'charge') {
            const ms = Object.keys(pending.charge);
            if (!ms.length) return null;
            return `${fileTxt} → ${ms.join(', ')} 사용분 (블록 ${ms.map(m => Object.keys(pending.charge[m]).length).join('·')}개)${pending.consumer ? ` · 수용가별 ${pending.consumer.months.length}개월` : ''}`;
        }
        if (item === 'repair') {
            if (!pending.repair) return null;
            const r = pending.repair;
            return `${fileTxt} → 탐사 ${r.leakRecords.length}건 · 수리 블록 ${Object.keys(r.repairData).length}개 · 미수리 ${Object.values(r.unrepairedData).reduce((s, v) => s + v, 0)}건 (전체를 이 파일 내용으로 바꿈)`;
        }
        if (item === 'target') {
            if (!pending.target) return null;
            return `${fileTxt} → ${Object.keys(pending.target).length}개 블록 기준·목표 유수율`;
        }
        return null;
    }

    // ------------------------------------------------------------------
    // 배포 (바뀐 묶음만)
    // ------------------------------------------------------------------
    function partData(o, k) {
        if (k.startsWith('supply-')) {
            const ym = k.slice(7), dates = {};
            Object.keys(o.supplyData).forEach(d => { if (d.startsWith(ym)) dates[d] = o.supplyData[d]; });
            const ds = Object.keys(dates).sort();
            return { data: { dates }, n: ds.length, first: ds[0], last: ds[ds.length - 1] };
        }
        if (k === LAZY) { const c = o.consumer; return { data: c, n: c.no.length, first: c.months[0], last: c.months[c.months.length - 1] }; }
        if (k === 'charge') {
            const ms = Object.keys(o.chargeData);
            const ord = x => { const m = String(x).match(/^(\d{2})년\s*(\d{1,2})월$/); return m ? (+m[1]) * 12 + (+m[2]) : -1; };
            ms.sort((a, b) => ord(a) - ord(b));
            return { data: { chargeData: o.chargeData }, n: ms.length, first: ms[0], last: ms[ms.length - 1] };
        }
        if (k === 'repair') return { data: { repairData: o.repairData, unrepairedData: o.unrepairedData, leakRecords: o.leakRecords }, n: (o.leakRecords || []).length };
        if (k === 'target') return { data: { targetYieldData: o.targetYieldData }, n: Object.keys(o.targetYieldData || {}).length };
        return null;
    }

    let deploying = false;
    async function deploy(items, opt) {
        opt = opt || {};
        items = (items || Object.keys(ITEMS)).filter(hasPending);
        if (!items.length) { alert('배포할 새 자료가 없습니다. 먼저 엑셀 파일을 올려 주세요.'); return { ok: false }; }
        if (deploying) return { ok: false };
        const db = cloud();
        if (!db) { alert('클라우드에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.'); return { ok: false }; }
        const lines = items.map(it => `· ${ITEMS[it].name}: ${pendingSummary(it)}`);
        if (!opt.noConfirm && !confirm(`다음 자료를 클라우드에 배포할까요? 모든 직원 화면에 반영됩니다.\n\n${lines.join('\n')}\n\n(관망도 GIS 는 올리지 않습니다)`)) return { ok: false, cancel: true };
        deploying = true;
        renderUi();
        setStatus('syncing', '배포 준비: 클라우드 최신 확인…');
        try {
            const sr = await sync();            // 다른 사람이 그새 배포한 묶음을 먼저 받아 합침(올린 자료는 그 위에)
            if (!sr || !sr.ok) throw new Error('클라우드 최신 자료를 확인하지 못해 멈췄습니다(예전 자료로 덮어쓰지 않게). ' + ((sr && sr.err) || ''));
            const o = compose();
            if (items.includes('charge') && pending.consumer) o.consumer = await consumerPart();      // 클라우드에 있는 달과 합침
            const now = Date.now(), at = fmtAt(now), by = whoAmI();
            const updates = {};
            const done = [];
            const keys = [];
            items.forEach(it => partKeysOf(it).forEach(k => keys.push({ it, k })));
            let total = 0;
            for (const { it, k } of keys) {
                const pd = partData(o, k);
                const str = await compress(pd.data);
                if (str.length > MAX_STR) throw new Error(`${k} 묶음이 ${(str.length / 1048576).toFixed(1)}MB 로 클라우드 한도(10MB)를 넘습니다.`);
                const meta = { ts: now, at, by, size: str.length, n: pd.n || 0 };
                if (pd.first) meta.first = pd.first;
                if (pd.last) meta.last = pd.last;
                if (it === 'supply' && pending.notes.supply && pd.last && pending.notes.supply.dataDate === pd.last) meta.lastFile = pending.notes.supply.file;
                else if (it === 'supply' && partsMeta[k] && partsMeta[k].lastFile && partsMeta[k].last === pd.last) meta.lastFile = partsMeta[k].lastFile;
                if (k === 'charge') {
                    if (pending.notes.charge && pending.notes.charge.month === pd.last) meta.lastFile = pending.notes.charge.file;
                    else if (partsMeta.charge && partsMeta.charge.lastFile && partsMeta.charge.last === pd.last) meta.lastFile = partsMeta.charge.lastFile;
                }
                if (pending.files[it].length) meta.files = pending.files[it].length;
                updates['parts/' + k] = str;
                updates['partsMeta/' + k] = meta;
                done.push({ k, data: pd.data, meta });
                total += str.length;
            }
            updates['deployLog/' + now] = { at, by, keys: done.map(d => d.k), text: lines.join(' / ').slice(0, 900) };
            setStatus('syncing', `배포 중… ${(total / 1024).toFixed(0)}KB`);
            await db.ref(ROOT).update(updates);
            done.forEach(d => {
                parts[d.k] = { ts: d.meta.ts, data: d.data };
                partsMeta[d.k] = d.meta;
                idbSet('part:' + d.k, parts[d.k]);
            });
            idbSet('partsMeta', partsMeta);
            try { localStorage.setItem('GlobalWaterData_Timestamp', String(now)); } catch (e) {}
            items.forEach(it => {
                if (it === 'supply') { pending.supply = {}; delete pending.notes.supply; }
                else if (it === 'charge') { pending.charge = {}; pending.consumer = null; delete pending.notes.charge; }
                else pending[it] = null;
                pending.files[it] = [];
                const inp = $(ITEMS[it].input); if (inp) inp.value = '';
            });
            apply();
            setStatus('success', `배포 완료 (${at})`);
            if (!opt.noConfirm) alert(`배포했습니다 (${at}).\n\n${done.map(d => `· ${d.k} ${(d.meta.size / 1024).toFixed(0)}KB`).join('\n')}\n\n다른 직원 화면에는 새로 열거나 [상태 갱신] 때 반영됩니다.`);
            return { ok: true, keys: done.map(d => d.k), bytes: total };
        } catch (err) {
            console.error('[BaseData] 배포 실패:', err);
            setStatus('error', '배포 실패: ' + (err.message || err));
            if (!opt.noConfirm) alert('배포하지 못했습니다(클라우드 자료는 바뀌지 않았습니다).\n\n' + (err.message || err));
            return { ok: false, err: err.message || String(err) };
        } finally {
            deploying = false;
            renderUi();
        }
    }

    // ------------------------------------------------------------------
    // 화면
    // ------------------------------------------------------------------
    function setStatus(kind, text) {
        const b = $('cloudSyncStatusBadge');
        if (!b) return;
        const C = { syncing: ['#E0F2FE', '#0369A1', '⏳'], success: ['#DCFCE7', '#15803D', '🟢'], error: ['#FEE2E2', '#B91C1C', '⚠️'], normal: ['#E2E8F0', '#475569', '☁️'] }[kind] || ['#E2E8F0', '#475569', '☁️'];
        b.style.background = C[0]; b.style.color = C[1];
        b.textContent = `${C[2]} ${text}`;
        b.title = text;
    }

    function lastDeployOf(item) {
        const ks = Object.keys(partsMeta).filter(k => item === 'supply' ? k.startsWith('supply-') : k === item);
        let best = null;
        ks.forEach(k => { const m = partsMeta[k]; if (m && (!best || m.ts > best.ts)) best = Object.assign({ k }, m); });
        return best;
    }

    function renderUi() {
        Object.keys(ITEMS).forEach(item => {
            const st = $(ITEMS[item].status);
            if (!st) return;
            let box = document.getElementById('bdRow_' + item);
            if (!box) {
                box = document.createElement('div');
                box.id = 'bdRow_' + item;
                box.className = 'bd-row';
                st.insertAdjacentElement('afterend', box);
            }
            const sum = pendingSummary(item);
            const ld = lastDeployOf(item);
            const ldTxt = ld ? `최근 배포 ${esc(ld.at)} · ${esc(ld.by || '')}${item === 'supply' ? ` · ${esc(ld.k.slice(7))}` : ''}` : '이 화면에서 배포한 기록 없음(Water Manager 자료 사용 중)';
            if (sum) {
                st.textContent = `새로 읽음 · 배포 전`;
                st.style.color = '#B45309';
                box.innerHTML = `<div class="bd-sum">📥 ${esc(sum)}</div>
                    <div class="bd-act"><span class="bd-last">${ldTxt}</span>
                    <button type="button" class="bd-btn bd-cancel" data-bd-cancel="${item}">취소</button>
                    <button type="button" class="bd-btn bd-go" data-bd-deploy="${item}" ${deploying ? 'disabled' : ''}><i class="fa-solid fa-cloud-arrow-up"></i> ${ITEMS[item].name}만 배포</button></div>`;
            } else {
                st.textContent = '등록 대기 중';
                st.style.color = '';
                box.innerHTML = `<div class="bd-act"><span class="bd-last">${ldTxt}</span></div>`;
            }
        });
        const all = $('btnDeployAll');
        if (all) {
            const n = pendingCount();
            all.disabled = deploying || !n;
            all.innerHTML = deploying ? '<i class="fa-solid fa-spinner fa-spin"></i> 배포 중…'
                : `<i class="fa-solid fa-rocket"></i> 새로 올린 항목 배포${n ? ` (${Object.keys(ITEMS).filter(hasPending).map(k => ITEMS[k].name).join('·')})` : ''}`;
        }
        if (typeof window.updateCloudInspectorUI === 'function') {
            try { window.updateCloudInspectorUI(G().metadata, pendingCount() ? { pending: true } : null); } catch (e) {}
        }
    }

    function bind() {
        Object.keys(ITEMS).forEach(item => {
            const I = ITEMS[item];
            const inp = $(I.input), dz = $(I.drop);
            if (inp) {
                inp.multiple = true;
                inp.addEventListener('change', e => { const fl = Array.from(e.target.files || []); if (fl.length) addFiles(item, fl); });
            }
            if (dz) {
                ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); dz.classList.add('drag-active'); }));
                ['dragleave', 'dragend'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); dz.classList.remove('drag-active'); }));
                dz.addEventListener('drop', e => {
                    e.preventDefault(); e.stopPropagation(); dz.classList.remove('drag-active');
                    const fl = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
                    if (fl.length) addFiles(item, fl);
                });
            }
        });
        const modal = $('baseDataModal');
        if (modal) modal.addEventListener('click', e => {
            const d = e.target.closest('[data-bd-deploy]');
            if (d) { deploy([d.dataset.bdDeploy]); return; }
            const c = e.target.closest('[data-bd-cancel]');
            if (c && confirm(`${ITEMS[c.dataset.bdCancel].name} 새로 읽은 자료를 버릴까요? (배포 전이라 클라우드는 그대로)`)) discard(c.dataset.bdCancel);
        });
        const all = $('btnDeployAll');
        if (all) all.addEventListener('click', () => deploy());
        const fetchBtn = $('btnFetchCloudData');
        if (fetchBtn) fetchBtn.addEventListener('click', async () => {
            fetchBtn.disabled = true;
            const r = await sync();
            fetchBtn.disabled = false;
            alert(r.ok ? (r.got && r.got.length ? `새 자료를 받았습니다: ${r.got.join(', ')}` : '이미 최신 자료입니다.') : '받지 못했습니다: ' + (r.err || ''));
        });
        window.addEventListener('beforeunload', e => {
            if (pendingCount()) { e.preventDefault(); e.returnValue = '배포하지 않은 기초자료가 있습니다.'; }
        });
        renderUi();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
    else bind();

    // 1.부과량검토에서 같은 엑셀로 유수율 부과량 한 달을 올림 (다른 달·다른 항목은 그대로)
    async function putCharge(month, blocks, fileName, consumer) {
        if (!/^\d{2}년 \d{1,2}월$/.test(month) || !Object.keys(blocks || {}).length) return { ok: false, err: '부과량 월 또는 블록 자료가 비어 있습니다.' };
        if (hasPending('charge')) return { ok: false, err: "관리자 '기초자료 관리'에 배포하지 않은 부과량이 있습니다. 먼저 배포하거나 취소해 주세요." };
        snapshotSeed();
        const ord = k => { const m = String(k).match(/^(\d{2})년\s*(\d{1,2})월$/); return m ? (+m[1]) * 12 + (+m[2]) : -1; };
        pending.charge = { [month]: blocks };
        setConsumer(consumer);
        pending.files.charge = [fileName || month];
        const newest = !Object.keys(G().chargeData || {}).some(k => ord(k) > ord(month));
        if (newest) pending.notes.charge = { file: fileName || '', month, at: Date.now() };
        const r = await deploy(['charge'], { noConfirm: true });
        if (!r || !r.ok) discard('charge');
        return r || { ok: false, err: '배포하지 못했습니다.' };
    }

    // 유수율분석에만 올리기 (2026-12-23 사용자 요청): 읽은 한 달을 이 화면에 먼저 넣어 둠 → [부과량만 배포] 또는 바로 deploy
    function stageCharge(month, blocks, fileName, consumer) {
        if (!/^\d{2}년 \d{1,2}월$/.test(month) || !Object.keys(blocks || {}).length) throw new Error('부과량 월 또는 블록 자료가 비어 있습니다.');
        snapshotSeed();
        setConsumer(consumer);
        pending.charge = { [month]: blocks };      // 한 번에 한 달 (앞에 넣어 둔 것은 바뀜)
        pending.files.charge = [fileName || month];
        const ord = k => { const m = String(k).match(/^(\d{2})년\s*(\d{1,2})월$/); return m ? (+m[1]) * 12 + (+m[2]) : -1; };
        delete pending.notes.charge;
        if (!Object.keys(G().chargeData || {}).some(k => ord(k) > ord(month))) pending.notes.charge = { file: fileName || '', month, at: Date.now() };
        apply();
    }

    window.BaseData = {
        putCharge, stageCharge, consumerPart, consumerVer, sync, hasCache, deploy, addFiles, discard, compose,
        wmBlockName, readSupplyFile, readChargeFile, readRepairFile, readTargetFile, parseRepairDate,
        pendingSummary, pendingCount,
        _state: () => ({ legacy, legacyMeta, parts, partsMeta, pending, seed }),
        _resetCache: async () => { for (const k of ((await idbKeys()) || [])) await idbDel(k); legacy = null; parts = {}; partsMeta = {}; loadedCache = false; cacheP = null; cacheUsed = false; }
    };
})();
