/**
 * [김해 관망관리 반영 2026-12-12] 4.현장조사 수압측정 자료 불러오기
 * - 김해 관망관리 7.수압분석 안(iframe)에서 열렸을 때만: STEP 01 파일 불러오기 아래 [현장조사 수압자료] 버튼
 * - 부모 창 window.PressureSurvey(js/pressureSurvey.js)에서 지점 정보·원자료를 받아 데이터셋으로 넣음
 *   (원자료 = 수압계 파일의 시각·수압 그대로 → 1분 정리·결측 보정은 이 프로그램이 파일과 똑같이 함)
 * - 데이터셋: 이름 '블록_P1', 표고 = 수압계 설치 표고, 결과표 위치 = 주소, 블록(소) = 블록명, 배수지·H.W.L = 계통·계통표고
 * - 같은 지점을 다시 불러오면 새로 만들지 않고 그 데이터셋을 바꿈(surveyId)
 * - 자동 연동(sync): 화면을 열 때(pa-ready)·4번에서 자료를 올리거나 지점을 고칠 때 → 새로 올린 자료는 데이터셋으로 넣고,
 *   이미 있는 데이터셋은 지점 정보·자료를 맞춤. 여기서 지운 데이터셋은 그 지점에 새 자료가 올라올 때만 다시 넣음
 *   (localStorage survey_link_synced_v1 = {지점: {up 올린 시각, at 수정 시각}})
 */
(function () {
  'use strict';
  function PS() {
    try { return window.parent && window.parent !== window && window.parent.PressureSurvey ? window.parent.PressureSurvey : null; } catch (e) { return null; }
  }
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  async function load(ids, opt) {
    opt = opt || {};
    const ps = PS();
    if (!ps) return 0;
    let n = 0;
    const sysEl = new Set();
    for (const id of ids || []) {
      const it = await ps.getForAnalysis(id);
      if (!it || !it.data || !it.data.t) continue;
      const m = it.meta, d = it.data;
      const rows = [['일시', '수압(kgf/cm²)']];
      for (let i = 0; i < d.t.length; i++) rows.push([new Date(d.t0 + d.t[i] * 1000), d.v[i]]);
      // 다른 작업에도 같은 '블록_P번호'가 있으면 작업 이름을 붙여 구분 (민원마다 따로 측정)
      let name = [m.blk, m.pno].filter(Boolean).join('_') || id;
      const task = String(m.task || '').trim();
      if (task && ps.list().some(r => r.id !== id && (r.blk || '') === (m.blk || '') && String(r.pno || '') === String(m.pno || '') && String(r.task || '').trim() !== task)) name += ' · ' + task;
      const elev = m.elev !== undefined && m.elev !== '' && isFinite(Number(m.elev)) ? Number(m.elev) : 20.0;
      const meta = { branchCode: `${m.blk || ''} ${m.pno || ''}`.trim(), location: m.addr || name, elevation: elev, blockSmall: m.blk || '',
        reservoirName: String(m.sys || '').replace(/\s*(계통|직결)$/, ''), hwl: m.sysElev !== undefined && m.sysElev !== '' ? Number(m.sysElev) : '' };
      if (meta.hwl !== '' && isFinite(meta.hwl)) sysEl.add(meta.hwl);
      let ds = AppState.datasets.find(x => x.surveyId === id);
      if (ds) {
        ds.rawRows = rows; ds.name = name; ds.elevation = elev; ds.columnPressureIdx = 1; ds.columnDateIdx = 0;
        ds.reportMeta = Object.assign(ds.reportMeta || { photos: {}, photosMeta: {} }, meta);
        ds.selected = true;
      } else {
        ds = {
          id: 'ds_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
          name, rawRows: rows, gaugeType: 'survey', gaugeTypeName: '현장조사 자료' + (d.gname ? ` (${d.gname})` : ''),
          columnPressureIdx: 1, columnDateIdx: 0, selected: true, elevation: elev, customMaxP: null, customMinP: null,
          color: COLOR_PALETTE[AppState.datasets.length % COLOR_PALETTE.length],
          reportMeta: Object.assign({ photos: {}, photosMeta: {} }, meta),
          createdAt: new Date().toISOString(), surveyId: id
        };
        AppState.datasets.push(ds);
      }
      if (!opt.quiet) AppState.selectedReportDsId = ds.id;
      DB.save(ds);
      markSynced(id, m);
      n++;
    }
    if (!n) { if (!opt.quiet) showToast('불러올 현장조사 수압자료가 없습니다.', 'error'); return 0; }
    if (opt.quiet) {
      recalculateAllDatasets();
      renderAll();
      showToast(`4.현장조사 수압자료 ${n}개를 연동했습니다.`, 'info');
      updateButton();
      return n;
    }
    if (sysEl.size === 1) {   // 불러온 지점의 계통표고가 하나면 기준 정수장(계통) 표고로
      const v = [...sysEl][0];
      AppState.plantElevation = v;
      localStorage.setItem('plantElevation', v);
      const inp = document.getElementById('inputPlantElevation');
      if (inp) inp.value = v;
    }
    recalculateAllDatasets();
    renderAll();
    switchCategory('pressure');
    showToast(`현장조사 수압자료 ${n}개를 불러왔습니다.${sysEl.size === 1 ? ` (기준 표고 = 계통표고 ${[...sysEl][0]} m)` : ''}`, 'success');
    updateButton();
    return n;
  }

  const LS_SYNC = 'survey_link_synced_v1' + (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? '_dev' : '');
  function synced() { try { return JSON.parse(localStorage.getItem(LS_SYNC) || '{}') || {}; } catch (e) { return {}; } }
  function markSynced(id, m) {
    const s = synced();
    s[id] = { up: (m.stats && (m.stats.up || m.stats.file + m.stats.t0)) || '', at: m.at || '' };
    try { localStorage.setItem(LS_SYNC, JSON.stringify(s)); } catch (e) {}
  }
  let syncing = null;
  async function sync() {
    const ps = PS();
    if (!ps || !window.__paReady) return 0;
    if (syncing) return syncing;
    syncing = (async () => {
      const s = synced();
      const has = new Set(AppState.datasets.map(d => d.surveyId).filter(Boolean));
      const ids = ps.list().filter(r => r.stats && r.stats.n).filter(r => {
        const up = r.stats.up || (r.stats.file + r.stats.t0), prev = s[r.id] || {};
        if (has.has(r.id)) return prev.at !== (r.at || '') || prev.up !== up;   // 있는 데이터셋: 지점·자료가 바뀌었으면 맞춤
        return prev.up !== up;                                                  // 없는 것: 새 자료일 때만 (여기서 지운 것은 다시 안 넣음)
      }).map(r => r.id);
      return ids.length ? load(ids, { quiet: true }) : 0;
    })();
    try { return await syncing; } finally { syncing = null; }
  }

  function openPicker() {
    const ps = PS();
    if (!ps) return;
    const L = ps.list().filter(r => r.stats && r.stats.n);
    const old = document.getElementById('svLinkModal');
    if (old) old.remove();
    const loaded = new Set(AppState.datasets.map(d => d.surveyId).filter(Boolean));
    const box = document.createElement('div');
    box.id = 'svLinkModal';
    box.className = 'svlink-back';
    box.innerHTML = `<div class="svlink-card">
      <div class="svlink-head"><b>🗺️ 현장조사 수압자료</b><button type="button" class="svlink-x" title="닫기">✕</button></div>
      <div class="svlink-note">4.현장조사 → 수압측정에서 올린 지점입니다. 고른 지점을 데이터셋으로 불러옵니다 (표고·주소·계통표고 함께).</div>
      ${L.length ? `<label class="svlink-all"><input type="checkbox" id="svLinkAll"> 모두 선택</label>
      <div class="svlink-list">${L.map(r => `<label class="svlink-row"><input type="checkbox" value="${esc(r.id)}" ${loaded.has(r.id) ? '' : 'checked'}>
        <b>${esc(r.blk || '')} ${esc(r.pno || '')}</b><span>${esc(r.task ? r.task + ' · ' : '')}${esc(r.addr || '')}</span>
        <small>${new Date(r.stats.t0).toLocaleDateString()}~${new Date(r.stats.t1).toLocaleDateString()} · 평균 ${r.stats.avg} (${r.stats.min}~${r.stats.max}) · 표고 ${esc(r.elev === undefined ? '-' : r.elev)}m${loaded.has(r.id) ? ' · <em>불러옴</em>' : ''}</small></label>`).join('')}</div>`
        : '<div class="svlink-empty">아직 자료를 올린 측정 지점이 없습니다. 4.현장조사 → 수압측정에서 지점을 만들고 수압계 파일을 올려 주세요.</div>'}
      <div class="svlink-foot"><button type="button" class="btn btn-sm svlink-cancel">닫기</button>${L.length ? '<button type="button" class="btn btn-primary btn-sm" id="svLinkGo">불러오기</button>' : ''}</div></div>`;
    document.body.appendChild(box);
    const close = () => box.remove();
    box.querySelector('.svlink-x').onclick = close;
    box.querySelector('.svlink-cancel').onclick = close;
    box.addEventListener('click', (e) => { if (e.target === box) close(); });
    const all = document.getElementById('svLinkAll');
    if (all) all.onchange = () => box.querySelectorAll('.svlink-row input').forEach(i => { i.checked = all.checked; });
    const go = document.getElementById('svLinkGo');
    if (go) go.onclick = async () => {
      const ids = [...box.querySelectorAll('.svlink-row input:checked')].map(i => i.value);
      if (!ids.length) return;
      go.disabled = true; go.textContent = '불러오는 중…';
      await load(ids);
      close();
    };
  }

  function updateButton() {
    const b = document.getElementById('btnSurveyLink');
    const ps = PS();
    if (!b || !ps) return;
    const n = ps.list().filter(r => r.stats && r.stats.n).length;
    const c = b.querySelector('.svlink-n');
    if (c) c.textContent = n;
  }
  function init() {
    if (!PS()) return;   // 따로 열었을 때는 버튼 없음
    const card = document.getElementById('uploadCard');
    if (!card || document.getElementById('btnSurveyLink')) return;
    const bar = document.createElement('div');
    bar.className = 'svlink-bar';
    bar.innerHTML = `<button type="button" class="btn btn-primary btn-sm" id="btnSurveyLink">🗺️ 현장조사 수압자료 <span class="svlink-n">0</span></button>
      <span class="svlink-hint">4.현장조사 수압측정 지점에 올린 자료는 자동으로 연동됩니다 (블록·측정지점·주소·표고·계통표고 포함). 지운 것은 여기서 다시 불러오기</span>`;
    card.appendChild(bar);
    document.getElementById('btnSurveyLink').onclick = openPicker;
    updateButton();
    setInterval(updateButton, 5000);
    if (window.__paReady) sync(); else document.addEventListener('pa-ready', () => sync(), { once: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.__surveyLink = { load, openPicker, updateButton, sync };
})();
