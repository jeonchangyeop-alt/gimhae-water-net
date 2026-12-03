/**
 * 김해관망관리 - 6. 관망해석 계산 작업자 (js/netAnalysisWorker.js, module worker)
 *
 * 화면이 멈추지 않도록 EPANET 계산은 여기서 함. 엔진: epanet-js 0.9.0 (MIT, OWA-EPANET WASM)
 *  - init  {inp}             : 모델 열기 → 절점·링크 ID 순서와 종류를 돌려줌
 *  - solve {set:{링크ID:0|1}}  : 모델을 처음 상태로 다시 연 뒤 지정 링크를 닫거나(0) 열고(1) 정상류 해석 → 결과 배열
 * 결과 단위: 모델 단위 그대로 (CMD → 유량 m³/일, 수압·수두 m, 유속 m/s)
 */
import { Workspace, Project, NodeProperty, LinkProperty, CountType, NodeType, LinkType } from 'https://cdn.jsdelivr.net/npm/epanet-js@0.9.0/dist/index.mjs';

let ws = null, p = null, inpText = '', nN = 0, nL = 0;
let nodeIds = [], linkIds = [], linkIndex = new Map();
const INP = 'net.inp', RPT = 'net.rpt', OUT = 'net.out';

function openModel() {
    try { p.close(); } catch (e) { /* 처음이면 무시 */ }
    p.open(INP, RPT, OUT);
}

// 여러 값을 한 번에 읽기 (EPANET 2.3 이상), 안 되면 하나씩
function readNodes(prop) {
    if (typeof p.getNodeValues === 'function') {
        try { return Float64Array.from(p.getNodeValues(prop)); } catch (e) { /* 아래로 */ }
    }
    const a = new Float64Array(nN);
    for (let i = 0; i < nN; i++) a[i] = p.getNodeValue(i + 1, prop);
    return a;
}
function readLinks(prop) {
    if (typeof p.getLinkValues === 'function') {
        try { return Float64Array.from(p.getLinkValues(prop)); } catch (e) { /* 아래로 */ }
    }
    const a = new Float64Array(nL);
    for (let i = 0; i < nL; i++) a[i] = p.getLinkValue(i + 1, prop);
    return a;
}
function reportTail() {
    try {
        const t = ws.readFile(RPT);
        const s = typeof t === 'string' ? t : new TextDecoder().decode(t);
        // 경고·오류 줄만 (너무 길면 앞 40줄)
        const lines = s.split(/\r?\n/).filter(l => /WARNING|Error|오류|unbalanced|disconnected|negative|closed/i.test(l));
        return lines.slice(0, 40).join('\n');
    } catch (e) { return ''; }
}

self.onmessage = async (ev) => {
    const msg = ev.data || {};
    const id = msg.id;
    const t0 = performance.now();
    try {
        if (msg.cmd === 'init') {
            inpText = msg.inp;
            ws = new Workspace();
            await ws.loadModule();
            p = new Project(ws);
            ws.writeFile(INP, inpText);
            openModel();
            nN = p.getCount(CountType.NodeCount);
            nL = p.getCount(CountType.LinkCount);
            nodeIds = new Array(nN); linkIds = new Array(nL);
            const nodeTypes = new Int8Array(nN), linkTypes = new Int8Array(nL);
            for (let i = 0; i < nN; i++) { nodeIds[i] = p.getNodeId(i + 1); nodeTypes[i] = p.getNodeType(i + 1); }
            for (let i = 0; i < nL; i++) {
                linkIds[i] = p.getLinkId(i + 1); linkTypes[i] = p.getLinkType(i + 1);
                linkIndex.set(linkIds[i], i + 1);
            }
            const elev = readNodes(NodeProperty.Elevation);
            const dia = readLinks(LinkProperty.Diameter);
            let ver = '';
            try { ver = String(p.getVersion ? p.getVersion() : ''); } catch (e) { /* 없음 */ }
            self.postMessage({ id, ok: true, nodeIds, linkIds, nodeTypes, linkTypes, elev, dia, ver,
                enums: { junction: NodeType.Junction, reservoir: NodeType.Reservoir, tank: NodeType.Tank, pipe: LinkType.Pipe, pump: LinkType.Pump, cv: LinkType.CVPipe },
                ms: Math.round(performance.now() - t0) });
            return;
        }
        if (msg.cmd === 'solve') {
            if (!p) throw new Error('모델이 아직 열리지 않았습니다');
            openModel(); // 매번 처음 상태(밸브 자동 상태 포함)에서 시작
            // set: {링크ID: 0(닫힘) | 1(열림)} - 모델 기본 상태를 바꿀 링크만
            const set = msg.set || {};
            (msg.closed || []).forEach(lid => { set[lid] = 0; });
            const miss = [];
            Object.keys(set).forEach(lid => {
                const k = linkIndex.get(lid);
                if (!k) { miss.push(lid); return; }
                p.setLinkValue(k, LinkProperty.InitStatus, set[lid] ? 1 : 0);
            });
            let err = '';
            try { p.solveH(); } catch (e) { err = String(e && e.message || e); }
            const res = {
                pressure: readNodes(NodeProperty.Pressure),
                head: readNodes(NodeProperty.Head),
                demand: readNodes(NodeProperty.Demand),
                flow: readLinks(LinkProperty.Flow),
                velocity: readLinks(LinkProperty.Velocity),
                status: readLinks(LinkProperty.Status)
            };
            self.postMessage({ id, ok: !err, err, miss, rpt: reportTail(), res, ms: Math.round(performance.now() - t0) },
                [res.pressure.buffer, res.head.buffer, res.demand.buffer, res.flow.buffer, res.velocity.buffer, res.status.buffer]);
            return;
        }
        throw new Error('알 수 없는 명령: ' + msg.cmd);
    } catch (e) {
        self.postMessage({ id, ok: false, err: String(e && e.message || e), rpt: p ? reportTail() : '' });
    }
};
