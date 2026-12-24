/**
 * 노면음청조사 보고서 틀 (2026-12-24 사용자 요청, 11.월간공정보고 ▸ 3.자료 확인 ▸ 누수수리 대장 옆 아이콘)
 *  - 양식 = 사용자 제공 '##노면음청조사(10월).hwp'
 *  - 넣는 것: 달, 현황 표의 대블록·소블록·누수적출(그 달 탐사일시인 건수, 합계 = 대장 건수), 블록 위치도 표의 블록명
 *  - 비워 두는 것(사용자가 한글에서 직접 넣음): 누수탐사 연장(계·배수관·급수관), 비고, 위치도 그림
 *  - 저장 = 월간공정보고와 같은 폴더에 '##노면음청조사(MM월).hwp'
 *  - 빈 양식은 공개 저장소에 두지 않고 클라우드에서 받음(data/survey_form.json, js/dataFiles.js). 없으면 지난 노면음청조사 한글 파일을 고르게 함
 */
(function () {
    'use strict';
    const REG = ['삼계', '명동', '덕산'], p2 = (n) => String(n).padStart(2, '0'), sq = (s) => String(s == null ? '' : s).replace(/\s/g, '');
    const isMain = (t) => t.cols === 7 && sq(t.get(0, 0)) === '구분' && /누수탐사연장/.test(sq(t.get(0, 2)));
    const isPic = (t) => t.rows === 2 && t.cols === 2;

    /** 빈 양식 (없으면 null) */
    async function form() {
        try { const r = await DataFiles.get('survey_form.json'), j = r.ok ? await r.json() : null; return j && j.form ? Uint8Array.from(atob(j.form), (c) => c.charCodeAt(0)) : null; } catch (e) { console.warn('[노면음청조사] 양식 자료:', e.message); return null; }
    }
    /** 블록 목록(적출 1건에 하나) → [{zone, name, n}] 삼계·명동·덕산, 블록 이름 순 */
    function count(blocks, zone) {
        const n = {}; blocks.forEach((b) => { n[b || ''] = (n[b || ''] || 0) + 1; });
        const at = (z) => (REG.indexOf(z) + 9) % 9;
        return Object.entries(n).map(([name, k]) => ({ name, n: k, zone: name ? zone(name) : null })).sort((a, b) => at(a.zone) - at(b.zone) || a.name.localeCompare(b.name, 'ko', { numeric: true }));
    }
    function fill(D, m, rows) {
        const F = D.flow(), t = F.flatMap((x) => x.tables).find(isMain), body = F.filter((x) => x.tables.some(isPic));
        if (!t || !body.length) throw new Error("노면음청조사 한글 파일이 아닌 것 같습니다 ('노면음청조사 현황' 표나 '블록 위치도' 표가 없음)");
        F.forEach((x) => { const s = HwpDoc.textOf(x.p); if (/노면음청조사/.test(s) && /\(\d+월\)/.test(s)) HwpDoc.setText(x.p, s.replace(/\(\d+월\)/, `(${p2(m)}월)`)); });
        const zones = [...new Set(rows.map((x) => x.zone))]; let r = 3;
        t.regroup(3, zones.map((z) => rows.filter((x) => x.zone === z).length), 41522);
        zones.forEach((z) => { t.set(r, 0, z ? z + '정수장' : '확인 필요'); rows.filter((x) => x.zone === z).forEach((x) => { t.set(r, 1, x.name || '블록 없음'); t.set(r, 5, String(x.n)); r++; }); });
        [2, 3, 4, 6].forEach((c) => t.set(2, c, '')); t.set(2, 5, String(rows.reduce((a, x) => a + x.n, 0)));
        // 블록 위치도: 두 블록씩 표 하나, 그림 칸은 비움
        const N = rows.map((x) => x.name).filter(Boolean), paras = D.fitParas(body[0].sec, body.map((x) => x.p), Math.max(1, Math.ceil(N.length / 2))), now = D.flow();
        paras.forEach((p, i) => { const q = now.find((x) => x.p === p).tables.find(isPic); [0, 1].forEach((c) => { q.set(0, c, N[i * 2 + c] || ''); q.clear(1, c); }); });
        D.clearImages();
    }
    /** → {name(저장한 이름, 취소하면 ''), n, blocks}. o = {m, blocks:[적출 건마다 블록], zone(블록), pick(), save(u8, 이름)} */
    async function make(o) {
        const u = await form() || await o.pick(); if (!u) return { name: '' };
        const D = HwpDoc.open(u), rows = count(o.blocks, o.zone); fill(D, o.m, rows);
        const out = await D.save(), t = HwpDoc.open(out).tables().find(isMain); let n = 0; for (let r = 3; t && r < t.rows; r++) n += +t.get(r, 5);
        if (n !== o.blocks.length || +t.get(2, 5) !== n) throw new Error('만든 파일을 다시 읽어 보니 적출 건수가 맞지 않아 저장하지 않았습니다');
        return { name: await o.save(out, `##노면음청조사(${p2(o.m)}월)`), n, blocks: rows.length, lost: rows.filter((x) => !x.zone).map((x) => x.name || '블록 없음') };
    }
    window.NoiseSurvey = { make, _: { fill, count, form } };
})();
