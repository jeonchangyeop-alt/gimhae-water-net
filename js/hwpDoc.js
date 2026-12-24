/**
 * 한글 파일(.hwp, HWP 5) 읽고 고쳐 쓰기 (2026-12-23, 11.월간공정보고에서 씀)
 *  - 파일 = OLE 묶음(FileHeader·DocInfo·BodyText/Section0…). 본문은 압축된 레코드 줄이고, 레코드의 단계(level)로 나무 모양이 됨.
 *  - 글꼴·표 모양·그림·문서 정보는 바이트까지 그대로 두고 문단 글과 표 줄만 바꿈. 묶음의 목록(이름·순서·속성)도 원본 그대로.
 *  - 줄 배치 정보(PARA_LINE_SEG)는 한글이 다시 계산하도록 바뀐 문단에서 뺌(한 줄에 들어가는 짧은 칸은 그대로 둠).
 *  - 압축 풀기는 SheetJS 의 XLSX.CFB._inflateRaw 를 크기 지정 없이 씀: 브라우저 DecompressionStream 은 끝에 남는 바이트가 있으면
 *    뒤쪽을 잘라 먹고, 크기를 지정하면 뒤에 0 이 붙음(2026-12-23 확인).
 */
(function () {
    'use strict';
    const FREE = 0xFFFFFFFF, END = 0xFFFFFFFE, FATS = 0xFFFFFFFD, DIFS = 0xFFFFFFFC;
    const T_HEAD = 66, T_TEXT = 67, T_SHAPE = 68, T_LINE = 69, T_RANGE = 70, T_CTRL = 71, T_LIST = 72, T_TABLE = 77;
    const dv = (u) => new DataView(u.buffer, u.byteOffset, u.byteLength);

    // ── OLE 묶음 ──
    function readOle(u8) {
        const v = dv(u8);
        if (u8.length < 1024 || v.getUint32(0, true) !== 0xE011CFD0 || v.getUint32(4, true) !== 0xE11AB1A1) throw new Error('한글 파일(.hwp)이 아닙니다');
        const SS = 1 << v.getUint16(30, true), MS = 1 << v.getUint16(32, true), CUT = v.getUint32(56, true);
        const at = (s) => (s + 1) * SS;
        const difat = [];
        for (let i = 0; i < 109; i++) { const s = v.getUint32(76 + i * 4, true); if (s < DIFS) difat.push(s); }
        for (let s = v.getUint32(68, true), n = 0; s < DIFS && n < 1000; n++) {
            for (let i = 0; i < SS / 4 - 1; i++) { const x = v.getUint32(at(s) + i * 4, true); if (x < DIFS) difat.push(x); }
            s = v.getUint32(at(s) + SS - 4, true);
        }
        const fat = [];
        difat.forEach((s) => { for (let i = 0; i < SS / 4; i++) fat.push(at(s) + i * 4 + 4 <= u8.length ? v.getUint32(at(s) + i * 4, true) : FREE); });
        const chain = (s, size) => {
            const parts = []; let n = 0;
            while (s < DIFS && n <= fat.length) { parts.push(u8.subarray(at(s), Math.min(at(s) + SS, u8.length))); s = fat[s]; n++; }
            const o = new Uint8Array(parts.reduce((a, b) => a + b.length, 0)); let p = 0;
            parts.forEach((x) => { o.set(x, p); p += x.length; });
            return size == null ? o : o.slice(0, size);
        };
        const dir = chain(v.getUint32(48, true)), dd = dv(dir), ents = [];
        for (let p = 0; p + 128 <= dir.length; p += 128) {
            const nl = dd.getUint16(p + 64, true); let name = '';
            for (let i = 0; i < nl / 2 - 1; i++) name += String.fromCharCode(dd.getUint16(p + i * 2, true));
            ents.push({ raw: dir.slice(p, p + 128), name, type: dir[p + 66], L: dd.getUint32(p + 68, true), R: dd.getUint32(p + 72, true), C: dd.getUint32(p + 76, true), start: dd.getUint32(p + 116, true), size: dd.getUint32(p + 120, true) });
        }
        const root = ents[0], mini = chain(root.start, root.size), mf = chain(v.getUint32(60, true)), mfv = dv(mf);
        ents.forEach((e) => {
            if (e.type !== 2) return;
            if (e.size >= CUT) { e.data = chain(e.start, e.size); return; }
            const o = new Uint8Array(e.size); let s = e.start, p = 0;
            while (s < DIFS && p < e.size) { o.set(mini.subarray(s * MS, Math.min(s * MS + MS, s * MS + e.size - p)), p); p += MS; s = mfv.getUint32(s * 4, true); }
            e.data = o;
        });
        const path = {};
        (function walk(i, pre) {
            if (i >= ents.length) return;
            const e = ents[i];
            walk(e.L, pre); path[pre + e.name] = e; if (e.type === 1) walk(e.C, pre + e.name + '/'); walk(e.R, pre);
        })(root.C, '');
        return { head: u8.slice(0, 512), ents, path };
    }
    function writeOle(ole) {
        const SS = 512, MS = 64, CUT = 4096, up = (n, k) => Math.ceil(n / k);
        const secs = [], fat = [];                        // secs = 512바이트 조각
        const put = (data) => {                           // 이어진 조각으로 넣고 시작 번호
            if (!data.length) return END;
            const st = secs.length, n = up(data.length, SS);
            for (let i = 0; i < n; i++) { const b = new Uint8Array(SS); b.set(data.subarray(i * SS, (i + 1) * SS)); secs.push(b); fat.push(i === n - 1 ? END : st + i + 1); }
            return st;
        };
        const miniFat = [], minis = [];
        ole.ents.forEach((e) => {
            if (e.type !== 2) return;
            const d = e.data; e.size2 = d.length;
            if (!d.length) { e.start2 = END; return; }
            if (d.length >= CUT) { e.start2 = put(d); return; }
            const st = miniFat.length, n = up(d.length, MS); e.start2 = st;
            for (let i = 0; i < n; i++) { const b = new Uint8Array(MS); b.set(d.subarray(i * MS, (i + 1) * MS)); minis.push(b); miniFat.push(i === n - 1 ? END : st + i + 1); }
        });
        const mini = new Uint8Array(minis.length * MS); minis.forEach((b, i) => mini.set(b, i * MS));
        const root = ole.ents[0]; root.start2 = put(mini); root.size2 = mini.length;
        const mfb = new Uint8Array(up(miniFat.length, 128) * SS).fill(255), mfv = dv(mfb); miniFat.forEach((x, i) => mfv.setUint32(i * 4, x, true));
        const mfStart = put(mfb);
        const dir = new Uint8Array(up(ole.ents.length, 4) * SS);
        for (let i = ole.ents.length; i < dir.length / 128; i++) dir.fill(255, i * 128 + 68, i * 128 + 80);
        ole.ents.forEach((e, i) => { const r = e.raw.slice(), v = dv(r); if (e.type === 2 || e.type === 5) { v.setUint32(116, e.start2, true); v.setUint32(120, e.size2, true); v.setUint32(124, 0, true); } dir.set(r, i * 128); });
        const dirStart = put(dir);
        let nF = 0, nD = 0;
        for (;;) { const t = secs.length + nF + nD, f = up(t, 128), d = f > 109 ? up(f - 109, 127) : 0; if (f === nF && d === nD) break; nF = f; nD = d; }
        const fatAt = secs.length, difAt = fatAt + nF;
        for (let i = 0; i < nF; i++) fat.push(FATS);
        for (let i = 0; i < nD; i++) fat.push(DIFS);
        const out = new Uint8Array(SS * (1 + secs.length + nF + nD)), H = ole.head.slice(), h = dv(H);
        h.setUint16(26, 3, true); h.setUint16(30, 9, true); h.setUint16(32, 6, true); h.setUint32(40, 0, true); h.setUint32(44, nF, true); h.setUint32(48, dirStart, true); h.setUint32(56, CUT, true);
        h.setUint32(60, mfStart, true); h.setUint32(64, mfb.length / SS, true); h.setUint32(68, nD ? difAt : END, true); h.setUint32(72, nD, true);
        for (let i = 0; i < 109; i++) h.setUint32(76 + i * 4, i < nF ? fatAt + i : FREE, true);
        out.set(H, 0); secs.forEach((b, i) => out.set(b, (i + 1) * SS));
        const o = dv(out);
        for (let i = 0; i < nF * 128; i++) o.setUint32((fatAt + 1) * SS + i * 4, i < fat.length ? fat[i] : FREE, true);
        for (let k = 0; k < nD; k++) {
            const p = (difAt + k + 1) * SS;
            for (let i = 0; i < 127; i++) { const x = 109 + k * 127 + i; o.setUint32(p + i * 4, x < nF ? fatAt + x : FREE, true); }
            o.setUint32(p + 508, k === nD - 1 ? END : difAt + k + 1, true);
        }
        return out;
    }

    // ── 압축 ──
    function inflate(u8) {
        const C = window.XLSX && XLSX.CFB, f = C && (C._inflateRaw || (C.utils && C.utils._inflateRaw));
        if (!f) throw new Error('엑셀 도구를 아직 불러오는 중입니다. 잠시 뒤 다시 해 주세요');
        const src = new Uint8Array(u8); src.l = 0;
        return new Uint8Array(f(src));
    }
    async function deflate(u8) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); }

    // ── 레코드 나무 ──
    function toTree(b) {
        const v = dv(b), root = { l: -1, ch: [] }, st = [root]; let p = 0;
        while (p + 4 <= b.length) {
            const h = v.getUint32(p, true); p += 4;
            let s = h >>> 20; if (s === 0xFFF) { s = v.getUint32(p, true); p += 4; }
            if (p + s > b.length) throw new Error('한글 파일 본문이 온전하지 않습니다');
            const n = { t: h & 1023, l: (h >>> 10) & 1023, d: b.slice(p, p + s), ch: [] }; p += s;
            while (st[st.length - 1].l >= n.l) st.pop();
            st[st.length - 1].ch.push(n); st.push(n);
        }
        return root;
    }
    function toBytes(root) {
        const L = []; (function w(n) { n.ch.forEach((c) => { L.push(c); w(c); }); })(root);
        const o = new Uint8Array(L.reduce((a, x) => a + x.d.length + (x.d.length >= 0xFFF ? 8 : 4), 0)), v = dv(o); let p = 0;
        L.forEach((x) => {
            const s = x.d.length, big = s >= 0xFFF;
            v.setUint32(p, (x.t | (x.l << 10) | ((big ? 0xFFF : s) << 20)) >>> 0, true); p += 4;
            if (big) { v.setUint32(p, s, true); p += 4; }
            o.set(x.d, p); p += s;
        });
        return o;
    }
    const clone = (n) => ({ t: n.t, l: n.l, d: n.d.slice(), ch: n.ch.map(clone) });

    // ── 문단 글 ── 글자 하나 = {c}, 표·구역 같은 개체 = {c, b(16바이트)}
    const isCtl = (c) => c > 0 && c < 24 && c !== 10 && c !== 13;
    const kid = (n, t) => n.ch.find((x) => x.t === t);
    function units(p) {
        const x = kid(p, T_TEXT); if (!x) return [];
        const v = dv(x.d), o = [];
        for (let i = 0; i + 1 < x.d.length;) { const c = v.getUint16(i, true); if (isCtl(c)) { o.push({ c, b: x.d.slice(i, i + 16) }); i += 16; } else { if (c !== 13) o.push({ c }); i += 2; } }
        return o;
    }
    const uw = (a) => a.reduce((s, u) => s + (u.b ? 8 : 1), 0);
    const sameU = (a, b) => a.c === b.c && !a.b === !b.b;
    /** 문단의 글 (표·그림 같은 개체는 뺌, 탭은 \t, 줄바꿈은 \v) */
    const textOf = (p) => units(p).map((u) => (u.c === 9 ? '\t' : u.b ? '' : u.c === 10 ? '\v' : u.c === 31 || u.c === 30 ? ' ' : u.c < 32 ? '' : String.fromCharCode(u.c))).join('');
    const hasObj = (p) => p.ch.some((x) => x.t === T_CTRL);
    const lenHead = (p, n, line) => { const h = dv(p.d); h.setUint32(0, ((h.getUint32(0, true) & 0x80000000) | n) >>> 0, true); if (line != null) h.setUint16(16, line, true); };
    function dropLines(p) { p.ch = p.ch.filter((x) => x.t !== T_LINE); dv(p.d).setUint16(16, 0, true); }
    /** 문단 글 바꾸기. 바뀌지 않은 앞뒤 글자의 글꼴은 그대로, 개체는 앞(글 앞에 있던 것)·뒤에 그대로 둠 */
    function setText(p, s) {
        if (textOf(p) === s) return false;
        const old = units(p), first = old.findIndex((u) => !u.b), pre = [], post = [], tabs = old.filter((u) => u.b && u.c === 9);
        old.forEach((u, i) => { if (u.b && u.c !== 9) (first < 0 || i < first ? pre : post).push(u); });
        const body = [];
        for (let i = 0; i < s.length; i++) { const ch = s[i]; if (ch === '\t') body.push(tabs.shift() || { c: 32 }); else if (ch === '\v') body.push({ c: 10 }); else if (ch.charCodeAt(0) >= 32) body.push({ c: ch.charCodeAt(0) }); }
        // 화면에서 빈칸으로 보이던 고정폭 빈칸(31)은 그대로 이어 줌
        const nw = pre.concat(body, post);
        let a = 0; while (a < old.length && a < nw.length && (sameU(old[a], nw[a]) || (old[a].c > 29 && old[a].c < 32 && nw[a].c === 32))) { nw[a] = old[a]; a++; }
        let z = 0; while (z < old.length - a && z < nw.length - a && sameU(old[old.length - 1 - z], nw[nw.length - 1 - z])) z++;
        const wA = uw(old.slice(0, a)), wO = uw(old), wN = uw(nw), wZ = uw(old.slice(old.length - z));
        const x = kid(p, T_TEXT);
        if (!nw.length) { p.ch = p.ch.filter((n) => n.t !== T_TEXT); }
        else {
            const d = new Uint8Array((wN + 1) * 2), v = dv(d); let q = 0;
            nw.forEach((u) => { if (u.b) { d.set(u.b, q); q += 16; } else { v.setUint16(q, u.c, true); q += 2; } });
            v.setUint16(q, 13, true);
            if (x) x.d = d; else p.ch.unshift({ t: T_TEXT, l: p.l + 1, d, ch: [] });
        }
        const sh = kid(p, T_SHAPE);
        if (sh) {
            const v = dv(sh.d), m = new Map();
            for (let i = 0; i + 8 <= sh.d.length; i += 8) {
                let at = v.getUint32(i, true); const id = v.getUint32(i + 4, true);
                if (at > wA) at = at >= wO - wZ ? at + wN - wO : wA;
                if (at === 0 || at < wN) m.set(at, id);
            }
            const L = [...m].sort((q, r) => q[0] - r[0]), d = new Uint8Array(L.length * 8), w = dv(d);
            L.forEach(([at, id], i) => { w.setUint32(i * 8, at, true); w.setUint32(i * 8 + 4, id, true); });
            sh.d = d; dv(p.d).setUint16(12, L.length, true);
        }
        if (kid(p, T_RANGE)) { p.ch = p.ch.filter((n) => n.t !== T_RANGE); dv(p.d).setUint16(14, 0, true); }
        const ls = kid(p, T_LINE); let keep = false;
        if (ls && ls.d.length === 36 && !hasObj(p)) {          // 한 줄에 들어가면 줄 배치를 그대로 씀
            const v = dv(ls.d), wide = nw.reduce((q, u) => q + (u.c > 0x1100 ? 1 : 0.62), 0) * v.getInt32(12, true);
            keep = wide <= v.getInt32(28, true);
        }
        if (!keep) dropLines(p);
        lenHead(p, wN + 1);
        return true;
    }
    function blankPara(src) {                                 // 같은 모양의 새 문단 (개체는 빼고 첫 글자모양만)
        const p = { t: T_HEAD, l: src.l, d: src.d.slice(), ch: [] }, sh = kid(src, T_SHAPE), v = dv(p.d);
        v.setUint32(0, 1, true); v.setUint32(4, 0, true); p.d[11] = 0;    // 나눔(쪽·단) 표시는 물려받지 않음
        v.setUint16(14, 0, true); v.setUint16(16, 0, true); v.setUint32(18, 0, true);
        if (sh) { p.ch.push({ t: T_SHAPE, l: src.l + 1, d: sh.d.slice(0, 8), ch: [] }); dv(p.ch[0].d).setUint32(0, 0, true); v.setUint16(12, 1, true); }
        return p;
    }
    /** 문단 목록을 줄 목록으로 맞춤 → 새 문단 배열. 같은 줄은 그대로, 개체가 있는 문단은 지우지 않음 */
    function fitLines(paras, lines) {
        const cur = paras.map(textOf); let a = 0, z = 0;
        while (a < cur.length && a < lines.length && cur[a] === lines[a]) a++;
        while (z < cur.length - a && z < lines.length - a && cur[cur.length - 1 - z] === lines[lines.length - 1 - z]) z++;
        const mid = paras.slice(a, paras.length - z), want = lines.slice(a, lines.length - z), out = [];
        want.forEach((s, i) => { let p = mid[i]; if (!p) p = blankPara(mid[mid.length - 1] || paras[a - 1] || paras[a]); setText(p, s); out.push(p); });
        mid.slice(want.length).forEach((p) => { if (hasObj(p)) { setText(p, ''); out.push(p); } });
        return paras.slice(0, a).concat(out, paras.slice(paras.length - z));
    }
    const lastFlag = (paras) => paras.forEach((p, i) => { const v = dv(p.d), n = v.getUint32(0, true) & 0x7FFFFFFF; v.setUint32(0, (i === paras.length - 1 ? n | 0x80000000 : n) >>> 0, true); });

    const T_BIN = 18, T_IDMAP = 17, T_BORDER = 20, T_CHAR = 21; let seq = 0;

    // ── 표 ──
    class Table {
        constructor(ctrl, host, sec) { this.ctrl = ctrl; this.host = host; this.sec = sec; this.read(); }
        read() {
            const T = kid(this.ctrl, T_TABLE), v = dv(T.d);
            this.rec = T; this.rows = v.getUint16(4, true); this.cols = v.getUint16(6, true); this.cells = []; this.map = {};
            let cur = null;
            this.ctrl.ch.forEach((n) => {
                if (n.t === T_LIST && n.d.length >= 34) {
                    const w = dv(n.d); cur = { lh: n, c: w.getUint16(8, true), r: w.getUint16(10, true), cs: w.getUint16(12, true), rs: w.getUint16(14, true), w: w.getUint32(16, true), h: w.getUint32(20, true), paras: [] };
                    this.cells.push(cur); this.map[cur.r + ',' + cur.c] = cur;
                } else if (n.t === T_HEAD && cur) cur.paras.push(n);
            });
        }
        cell(r, c) { return this.map[r + ',' + c] || null; }
        get(r, c) { const x = this.cell(r, c); return x ? x.paras.map(textOf).join('\n').trim() : null; }
        /** 칸 글 바꾸기 (줄마다 문단 하나) */
        set(r, c, s) {
            const x = this.cell(r, c); if (!x) return false;
            const was = x.paras.map(textOf).join('\n'); if (was === s) return false;
            const n = x.paras.length;
            x.paras = fitLines(x.paras, String(s).split('\n')); lastFlag(x.paras);
            dv(x.lh.d).setUint16(0, x.paras.length, true); this.write();
            if (x.paras.length !== n) this.moved();
            return true;
        }
        moved() { dropLines(this.host); if (this.sec) this.sec.moved = true; }
        write() {
            const head = this.ctrl.ch.filter((n) => n.t !== T_HEAD && n.t !== T_LIST), cap = [];
            // 표 제목(캡션) 목록은 TABLE 레코드 앞에 있음 - 그대로 둠
            for (const n of this.ctrl.ch) { if (n.t === T_TABLE) break; if (n.t === T_LIST || n.t === T_HEAD) cap.push(n); }
            const i = head.indexOf(this.rec), tail = head.slice(i + 1);
            this.ctrl.ch = head.slice(0, i).concat(cap, [this.rec]); this.cells.forEach((x) => { this.ctrl.ch.push(x.lh, ...x.paras); }); this.ctrl.ch.push(...tail);
        }
        _sizes() { const v = dv(this.rec.d), a = []; for (let i = 0; i < this.rows; i++) a.push(v.getUint16(18 + i * 2, true)); return a; }
        _resize(sizes, dh) {
            const d = this.rec.d, n = this.rows, o = new Uint8Array(d.length + (sizes.length - n) * 2), v = dv(o);
            o.set(d.subarray(0, 18), 0); sizes.forEach((x, i) => v.setUint16(18 + i * 2, x, true)); o.set(d.subarray(18 + n * 2), 18 + sizes.length * 2);
            v.setUint16(4, sizes.length, true); this.rec.d = o;
            const c = dv(this.ctrl.d); if (this.ctrl.d.length >= 24) c.setUint32(20, Math.max(0, c.getUint32(20, true) + dh), true);
        }
        _put(x) { const v = dv(x.lh.d); v.setUint16(8, x.c, true); v.setUint16(10, x.r, true); v.setUint16(12, x.cs, true); v.setUint16(14, x.rs, true); v.setUint32(20, x.h, true); }
        /** r 번째 줄을 베껴 바로 아래에 넣음 (글은 비움). 걸쳐 있는 합친 칸은 늘어남 */
        addRow(r) {
            const own = this.cells.filter((x) => x.r === r && x.rs === 1), h = own.length ? own[0].h : 0, sizes = this._sizes();
            const add = own.map((x) => { const y = { lh: clone(x.lh), c: x.c, r: r + 1, cs: x.cs, rs: 1, w: x.w, h: x.h, paras: [blankPara(x.paras[0])] }; lastFlag(y.paras); dv(y.lh.d).setUint16(0, 1, true); return y; });
            this.cells.forEach((x) => { if (x.r > r) x.r++; else if (x.rs > 1 && x.r + x.rs - 1 >= r) { x.rs++; x.h += h; } });
            this.cells = this.cells.concat(add).sort((a, b) => a.r - b.r || a.c - b.c); this.cells.forEach((x) => this._put(x));
            sizes.splice(r + 1, 0, add.length); this._resize(sizes, h); this.write(); this.read(); this.moved();
        }
        /** 세로로 합친 칸을 위 n 줄과 나머지로 나눔. 아래 칸은 같은 모양의 빈 칸 */
        splitCell(r, c, n) {
            const x = this.cell(r, c); if (!x || x.rs <= n) return;
            const hh = (k) => { const q = this.cells.find((z) => z.r === k && z.rs === 1); return q ? q.h : 0; }, sizes = this._sizes(); let h = 0; for (let k = 0; k < n; k++) h += hh(r + k);
            const y = { lh: clone(x.lh), c, r: r + n, cs: x.cs, rs: x.rs - n, w: x.w, h: Math.max(0, x.h - h), paras: [blankPara(x.paras[0])] }; lastFlag(y.paras); dv(y.lh.d).setUint16(0, 1, true);
            x.rs = n; x.h = h; sizes[r + n]++;
            this.cells = this.cells.concat(y).sort((a, b) => a.r - b.r || a.c - b.c); this.cells.forEach((z) => this._put(z));
            this._resize(sizes, 0); this.write(); this.read(); this.moved();
        }
        /** r0 줄부터를 묶음(왼쪽 칸을 합친 덩어리)별 줄 수에 맞춰 다시 짬. 글은 비움. 표 높이가 max 를 넘으면 줄을 낮춤 */
        regroup(r0, counts, max) {
            const at = (r) => this.cells.filter((x) => x.r === r && x.c > 0), left = this.cells.filter((x) => x.c === 0 && x.r >= r0), end = this.rows - 1, mid = this.cell(r0 + 1, 0) ? r0 : Math.min(r0 + 1, end);
            const top = this.cells.filter((x) => x.r < r0), h0 = at(r0)[0].h, n = counts.reduce((a, b) => a + b, 0), hh = left.reduce((a, x) => a + x.rs, 0) * h0, tall = this._height() - hh, h = Math.min(h0, Math.floor((max - tall) / n));
            const copy = (x, r, rs) => { const p = blankPara(x.paras[0]), y = { lh: clone(x.lh), c: x.c, r, cs: x.cs, rs, w: x.w, h: h * rs, paras: [p] }; lastFlag(y.paras); dv(y.lh.d).setUint16(0, 1, true); return y; };
            const cells = top.slice(); let r = r0;
            counts.forEach((k, g) => { for (let i = 0; i < k; i++, r++) { if (!i) cells.push(copy(left[Math.min(g, left.length - 1)], r, k)); at(r === r0 ? r0 : r === r0 + n - 1 ? end : mid).forEach((x) => cells.push(copy(x, r, 1))); } });
            this.cells = cells.sort((a, b) => a.r - b.r || a.c - b.c); this.cells.forEach((x) => this._put(x));
            this._resize(Array.from({ length: r }, (_, k) => cells.filter((x) => x.r === k).length), n * h - hh); this.write(); this.read(); this.moved();
        }
        _height() { return dv(this.ctrl.d).getUint32(20, true); }
        /** 칸을 그림까지 모두 비움 (글꼴·정렬은 그대로) */
        clear(r, c) { const x = this.cell(r, c); x.paras = [blankPara(x.paras[0])]; lastFlag(x.paras); dv(x.lh.d).setUint16(0, 1, true); this.write(); this.moved(); }
        /** 칸 모양: bf 테두리·음영 번호, cs 글자 모양 번호(칸 전체) */
        style(r, c, bf, cs) {
            const x = this.cell(r, c); if (!x) return; if (bf) dv(x.lh.d).setUint16(32, bf, true);
            if (cs != null) x.paras.forEach((p) => { const s = kid(p, T_SHAPE); if (!s) return; s.d = new Uint8Array(8); dv(s.d).setUint32(4, cs, true); dv(p.d).setUint16(12, 1, true); dropLines(p); });
        }
        /** 줄 높이를 정함 (표 높이도 맞춤) */
        heights(a) {
            const was = this._height(), old = Array(this.rows).fill(0); this.cells.forEach((x) => { if (x.rs === 1) old[x.r] = Math.max(old[x.r], x.h); });
            this.cells.forEach((x) => { x.h = a.slice(x.r, x.r + x.rs).reduce((p, q) => p + q, 0); this._put(x); });
            const sum = (q) => q.reduce((p, v) => p + v, 0); dv(this.ctrl.d).setUint32(20, Math.max(0, was + sum(a) - sum(old)), true); this.moved();
        }
        delRow(r) {
            const own = this.cells.filter((x) => x.r === r && x.rs === 1), h = own.length ? own[0].h : 0, sizes = this._sizes();
            this.cells = this.cells.filter((x) => !own.includes(x));
            this.cells.forEach((x) => {
                if (x.r === r) { x.rs--; x.h = Math.max(0, x.h - h); sizes[r + 1]++; }             // 이 줄에서 시작한 합친 칸 → 다음 줄에서 시작
                else if (x.r > r) x.r--;
                else if (x.rs > 1 && x.r + x.rs - 1 >= r) { x.rs--; x.h = Math.max(0, x.h - h); }
            });
            this.cells.sort((a, b) => a.r - b.r || a.c - b.c); this.cells.forEach((x) => this._put(x));
            sizes.splice(r, 1); this._resize(sizes, -h); this.write(); this.read(); this.moved();
        }
    }

    class Doc {
        constructor(ole) {
            const fh = ole.path.FileHeader && ole.path.FileHeader.data;
            if (!fh || !String.fromCharCode(...fh.subarray(0, 17)).startsWith('HWP Document File')) throw new Error('한글 5.0 이상에서 저장한 .hwp 파일이 아닙니다');
            const f = dv(fh).getUint32(36, true);
            if (f & 2) throw new Error('암호가 걸린 한글 파일입니다. 한글에서 암호를 풀고 저장한 뒤 다시 해 주세요');
            if (f & 4) throw new Error('배포용(편집 금지) 한글 파일입니다. 원본 파일을 골라 주세요');
            this.ole = ole; this.zip = !!(f & 1); this.secs = [];
            for (let i = 0; ; i++) { const e = ole.path['BodyText/Section' + i]; if (!e) break; this.secs.push({ e, root: toTree(this.zip ? inflate(e.data) : e.data), moved: false }); }
            if (!this.secs.length) throw new Error('한글 파일에 본문이 없습니다');
        }
        /** 본문 차례대로: {p, sec, i, tables[], obj} */
        flow() {
            const o = [];
            this.secs.forEach((s) => s.root.ch.forEach((p, i) => {
                if (p.t !== T_HEAD) return;
                const tables = [], other = [];
                p.ch.forEach((c) => { if (c.t !== T_CTRL) return; if (kid(c, T_TABLE)) { c.$t = c.$t || new Table(c, p, s); tables.push(c.$t); } else { const k = String.fromCharCode(c.d[3], c.d[2], c.d[1], c.d[0]); if (k === 'gso ') other.push(c); } });
                o.push({ p, sec: s, i, tables, pics: other.length });
            }));
            return o;
        }
        tables() { return this.flow().flatMap((x) => x.tables); }
        /** 본문 문단 p0~p1(포함, 같은 구역에 이어진 문단)을 줄 목록으로 바꿈 → 새 문단들 */
        setParas(sec, list, lines) {
            const ch = sec.root.ch, a = ch.indexOf(list[0]), now = fitLines(list, lines);
            ch.splice(a, list.length, ...now); lastFlag(ch.filter((x) => x.t === T_HEAD));
            if (now.length !== list.length) sec.moved = true;
            return now;
        }
        /** 이 문단들을 n 개로 맞춤 (모자라면 마지막 것을 베낌) → 문단 배열 */
        fitParas(sec, list, n) {
            const ch = sec.root.ch, out = list.slice(0, n); list.slice(n).forEach((p) => ch.splice(ch.indexOf(p), 1));
            while (out.length < n) { const src = out[out.length - 1], q = clone(src); q.ch.forEach((c) => { if (kid(c, T_TABLE)) dv(c.d).setUint32(36, 0x10000000 + (Date.now() % 0x8000000) + (++seq) * 4, true); }); q.d[11] = 0; ch.splice(ch.indexOf(src) + 1, 0, q); out.push(q); }
            lastFlag(ch.filter((x) => x.t === T_HEAD)); sec.moved = true; return out;
        }
        // ── 글자 모양·테두리 목록(DocInfo) ── 같은 것이 있으면 그것을 씀
        _map() { const e = this.ole.path.DocInfo; this.info = this.info || toTree(this.zip ? inflate(e.data) : e.data); return this.info.ch.find((x) => x.t === T_IDMAP); }
        _list(t) { return this._map().ch.filter((x) => x.t === t); }
        _add(t, at, d) {
            const im = this._map(), L = this._list(t), i = L.findIndex((x) => x.d.length === d.length && x.d.every((v, k) => v === d[k])); if (i >= 0) return i;
            im.ch.splice(im.ch.indexOf(L[L.length - 1]) + 1, 0, { t, l: L[0].l, d, ch: [] }); dv(im.d).setUint32(at, L.length + 1, true); return L.length;
        }
        /** 글자 모양 id 를 색(0xBBGGRR)·굵게·크기(1/100pt)만 바꾼 것의 번호 */
        shape(id, o) {
            const x = this._list(T_CHAR)[id]; if (!x) return id; const d = x.d.slice(), v = dv(d);
            if (o.color != null) v.setUint32(52, o.color, true); if (o.bold != null) v.setUint32(46, o.bold ? v.getUint32(46, true) | 2 : v.getUint32(46, true) & ~2, true); if (o.size) v.setInt32(42, o.size, true);
            return this._add(T_CHAR, 36, d);
        }
        /** 테두리·음영 번호. 왼·오른·위·아래 = [굵기 번호, 색] 또는 null, fill = 색 또는 null */
        border(sides, fill) {
            const d = new Uint8Array(fill == null ? 40 : 53), v = dv(d); v.setUint16(0, 0x40, true); d.set([0xFF, 0xFF, 0xFF], 28);
            sides.forEach((s, i) => { if (s) { d[2 + i * 6] = 1; d[3 + i * 6] = s[0]; v.setUint32(4 + i * 6, s[1], true); } });
            if (fill != null) { v.setUint32(32, 1, true); v.setUint32(36, fill, true); v.setUint32(44, 0xFFFFFFFF, true); }
            return this._add(T_BORDER, 32, d) + 1;
        }
        isRed(id) { const x = this._list(T_CHAR)[id]; return !!x && x.d[52] > 150 && x.d[53] < 90 && x.d[54] < 90; }
        /** 문서 전체의 빨간 글자를 검정으로 (색만 다른 같은 모양이 있으면 그것으로 바꿔 씀) */
        unred() {
            const L = this._list(T_CHAR), to = new Map(); let n = 0;
            L.forEach((x, i) => { if (!this.isRed(i)) return; const d = x.d.slice(); d[52] = d[53] = d[54] = 0; const k = L.findIndex((y) => y.d.length === d.length && y.d.every((v, q) => v === d[q])); if (k >= 0) to.set(i, k); else x.d = d; });
            const walk = (p) => p.ch.forEach((c) => { if (c.t === T_SHAPE) { const v = dv(c.d); for (let i = 4; i + 4 <= c.d.length; i += 8) { const k = to.get(v.getUint32(i, true)); if (k != null) { v.setUint32(i, k, true); n++; } } } else walk(c); });
            if (to.size) this.secs.forEach((s) => walk(s.root)); return n;
        }
        /** 칸 글자색을 빨강/검정으로 */
        tint(x, red) { x.paras.forEach((p) => { const s = kid(p, T_SHAPE); if (!s) return; const v = dv(s.d); for (let i = 4; i + 4 <= s.d.length; i += 8) { const id = v.getUint32(i, true); if (red !== this.isRed(id)) v.setUint32(i, this.shape(id, { color: red ? 0x0000FF : 0 }), true); } }); }
        cellRed(x) { return x.paras.some((p) => { const s = kid(p, T_SHAPE); return s && textOf(p).trim() && this.isRed(dv(s.d).getUint32(4, true)); }); }
        shapeOf(x) { const s = kid(x.paras[0], T_SHAPE); return s ? dv(s.d).getUint32(4, true) : 0; }
        /** 문서에 들어 있는 그림 파일을 모두 지움 (그림을 쓰던 칸은 먼저 비워 둘 것) */
        clearImages() {
            const O = this.ole, box = O.path.BinData, e = O.path.DocInfo, L = Object.keys(O.path).filter((k) => k.startsWith('BinData/')); if (!L.length) return;
            this.info = this.info || toTree(this.zip ? inflate(e.data) : e.data);
            const im = this.info.ch.find((x) => x.t === T_IDMAP); im.ch = im.ch.filter((x) => x.t !== T_BIN); dv(im.d).setUint32(0, 0, true);
            L.forEach((k) => { const x = O.path[k], r = new Uint8Array(128), v = dv(r); [68, 72, 76].forEach((p) => v.setUint32(p, FREE, true)); x.type = 0; x.data = null; x.name = ''; x.raw = r; delete O.path[k]; });
            box.C = FREE; dv(box.raw).setUint32(76, FREE, true);
        }
        async save() {
            if (this.info) { const b = toBytes(this.info); this.ole.path.DocInfo.data = this.zip ? await deflate(b) : b; }
            for (const s of this.secs) {
                if (s.moved) s.root.ch.forEach((p) => { if (p.t === T_HEAD) dropLines(p); });      // 줄이 늘거나 줄면 그 구역은 한글이 처음부터 다시 배치
                const b = toBytes(s.root); s.e.data = this.zip ? await deflate(b) : b;
            }
            return writeOle(this.ole);
        }
    }
    window.HwpDoc = { open: (u8) => new Doc(readOle(u8 instanceof Uint8Array ? u8 : new Uint8Array(u8))), textOf, setText, cellTables: (x, sec) => x.paras.flatMap((p) => p.ch.filter((c) => c.t === T_CTRL && kid(c, T_TABLE)).map((c) => (c.$t = c.$t || new Table(c, p, sec)))) };
})();
