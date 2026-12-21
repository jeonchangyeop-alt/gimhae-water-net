/**
 * 스마트 수압 데이터 분석 & 다중 비교 시스템 - JavaScript
 * 
 * - IndexedDB 기반 다중 엑셀/주소 데이터 저장소
 * - B열(수압) & E열(등록일자) 파싱 및 초 단위 절사
 * - 1분 단위(1,440개/일) 및 5분 단위(288개/일) 해상도
 * - 결측 분 자동 보간 (앞/뒤 수압값으로 24시간 1,440개 연속 채움)
 * - 0 ~ 15 kgf/cm² Y축 범위 고정
 * - 얇고 선명한 다중 시계열 라인 (안 겹치고 눈에 잘 띔)
 * - 대형 고대비 최대/최소 수압 텍스트 배지
 */

// 주소별 고유 컬러 팔레트 (높은 식별력)
const COLOR_PALETTE = [
  '#2563eb', // Royal Blue
  '#f59e0b', // Amber Orange
  '#10b981', // Emerald Green
  '#e11d48', // Rose Red
  '#8b5cf6', // Violet
  '#06b6d4', // Cyan
  '#ea580c', // Bright Orange
  '#ec4899', // Pink
  '#84cc16', // Lime Green
  '#6366f1', // Indigo
  '#0d9488', // Teal
  '#d97706', // Bronze
  '#475569', // Slate
  '#0284c7'  // Sky Blue
];

// 전역 상태
const AppState = {
  // 저장된 주소별 데이터셋 목록
  // { id, name, rawRows, gaugeType, gaugeTypeName, columnPressureIdx, columnDateIdx, color, selected, processedData }
  datasets: [],

  // 수압계 기종 자동감지 모드 및 기본 열 설정
  gaugeDetectionMode: localStorage.getItem('gaugeDetectionMode') || 'auto', // 'auto', 'type1', 'type2', 'custom'
  defaultColPressure: localStorage.getItem('defaultColPressure') !== null ? parseInt(localStorage.getItem('defaultColPressure'), 10) : 1,
  defaultColDate: localStorage.getItem('defaultColDate') !== null ? parseInt(localStorage.getItem('defaultColDate'), 10) : 4,
  
  // 분석 옵션
  intervalMinutes: 1,      // 1: 1분 단위(1440개/일), 5: 5분 단위(288개/일)
  fillGaps: true,          // 결측 분 앞/뒤 수압으로 자동 채우기
  aggregationMode: 'avg',  // 'avg', 'latest', 'max', 'min'

  // 수압 데이터 그래프 표시 옵션 (처음 엑셀 누락수압 vs 보정 수압 개별 선택 및 동시 비교)
  showRawPressure: localStorage.getItem('showRawPressure') !== null ? (localStorage.getItem('showRawPressure') === 'true') : true,
  showCorrectedPressure: localStorage.getItem('showCorrectedPressure') !== null ? (localStorage.getItem('showCorrectedPressure') === 'true') : true,
  showMissingHighlight: localStorage.getItem('showMissingHighlightV2') !== null ? (localStorage.getItem('showMissingHighlightV2') === 'true') : true, // 결측 보정 구간·마커 자연스럽게 기본 표시
  
  // Y축 범위 및 수압폭 (0 ~ 15, 간격 2.5)
  yMin: 0,
  yMax: 15,
  yInterval: 2.5,          // 수압폭 눈금 간격 (사용자 지정 가능)
  unit: 'kgf/cm²',
  
  // 차트 스타일 및 최대/최소 배지 모드
  lineWidth: 1.3,
  smoothLine: true,
  showArea: false,
  markBadgeMode: 'global', // 'global' (통합 최고/최저, 겹침 방지), 'staggered' (분산), 'none'
  showAvgLine: false,
  
  // 날짜 범위 필터
  minTime: null,
  maxTime: null,
  viewStartTime: null,
  viewEndTime: null,

  // 테이블 보기 모드 ('all' 또는 'missing')
  tableViewMode: 'all',

  // 카테고리 뷰 모드 ('pressure', 'head', 'all')
  activeCategory: 'pressure',

  // 수리학적 수두 분석 옵션 (정수장 표고 기본 103.0m)
  plantElevation: parseFloat(localStorage.getItem('plantElevation')) || 103.0,
  headDiagramMode: 'single', // 'single' (단일 상세) 또는 'all' (전체 나란히 비교)
  selectedDiagramDsId: null, // 단일 보기 모드에서 선택된 데이터셋 ID
  standardPressureMin: 1.5,  // 평균 적정 수압 기준 최소값 (kgf/cm²)
  standardPressureMax: 4.5,  // 평균 적정 수압 기준 최대값 (kgf/cm²)

  // 카테고리 3: 공식 보고서 (수압측정조사 결과표)
  selectedReportDsId: null,   // 보고서 대상 데이터셋 ID
  reportContinuousChart: null,
  reportHourlyChart: null,
  reportGraphDays: 7,         // 상단 수압연속 그래프 표시 기간 (일수, 최대 7일, 기본 7일)
  reportGraphStartTime: null, // 상단 수압연속 그래프 시작 일시 (Date)
  reportGraphEndTime: null,   // 상단 수압연속 그래프 종료 일시 (Date)
  reportSelectedDate: null,   // 24시간 수압패턴 단독 분석 기준일 ('YYYY-MM-DD')

  // 차트 인스턴스
  chart: null,
  headChart: null,
  db: null
};

/* ========================================================
   1. IndexedDB 데이터 영구 저장소
   ======================================================== */
const DB = {
  dbName: 'WaterPressureDB_v2',
  storeName: 'datasets',

  async open() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB.dbName, 1);
      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(DB.storeName)) {
          db.createObjectStore(DB.storeName, { keyPath: 'id' });
        }
      };
      request.onsuccess = (e) => {
        AppState.db = e.target.result;
        resolve(AppState.db);
      };
      request.onerror = (e) => {
        console.warn('IndexedDB 열기 실패 (메모리 모드로 실행):', e);
        resolve(null);
      };
    });
  },

  async getAll() {
    if (!AppState.db) return [];
    return new Promise((resolve) => {
      try {
        const tx = AppState.db.transaction(DB.storeName, 'readonly');
        const store = tx.objectStore(DB.storeName);
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch (err) {
        resolve([]);
      }
    });
  },

  async save(dataset) {
    if (!AppState.db) return;
    try {
      const tx = AppState.db.transaction(DB.storeName, 'readwrite');
      const store = tx.objectStore(DB.storeName);
      store.put({
        id: dataset.id,
        name: dataset.name,
        rawRows: dataset.rawRows,
        gaugeType: dataset.gaugeType || 'type1',
        gaugeTypeName: dataset.gaugeTypeName || '최신형 수압계 (B:수압 / E:등록일)',
        columnPressureIdx: dataset.columnPressureIdx,
        columnDateIdx: dataset.columnDateIdx,
        selected: dataset.selected,
        elevation: dataset.elevation !== undefined ? Number(dataset.elevation) : 20.0,
        customMaxP: (dataset.customMaxP !== undefined && dataset.customMaxP !== null && !isNaN(dataset.customMaxP)) ? Number(dataset.customMaxP) : null,
        customMinP: (dataset.customMinP !== undefined && dataset.customMinP !== null && !isNaN(dataset.customMinP)) ? Number(dataset.customMinP) : null,
        color: dataset.color,
        createdAt: dataset.createdAt
      });
    } catch (err) {
      console.warn('DB 저장 오류:', err);
    }
  },

  async delete(id) {
    if (!AppState.db) return;
    try {
      const tx = AppState.db.transaction(DB.storeName, 'readwrite');
      const store = tx.objectStore(DB.storeName);
      store.delete(id);
    } catch (err) {
      console.warn('DB 삭제 오류:', err);
    }
  },

  async clear() {
    if (!AppState.db) return;
    try {
      const tx = AppState.db.transaction(DB.storeName, 'readwrite');
      const store = tx.objectStore(DB.storeName);
      store.clear();
    } catch (err) {
      console.warn('DB 초기화 오류:', err);
    }
  }
};

/* ========================================================
   1-B. 글로벌 드래그 앤 드롭 관리자 (화면 어디든 파일/사진 드래그 지원)
   ======================================================== */
function initGlobalDragAndDrop() {
  const overlay = document.getElementById('globalDropOverlay');
  const titleEl = document.getElementById('globalDropTitle');
  const descEl = document.getElementById('globalDropDesc');
  const iconEl = document.getElementById('globalDropIcon');
  
  const targetExcel = document.getElementById('dropTargetExcel');
  const targetPhoto = document.getElementById('dropTargetPhoto');
  const targetArchive = document.getElementById('dropTargetArchive');

  let hideTimer = null;

  function isFileDrag(e) {
    if (!e || !e.dataTransfer) return false;
    const types = e.dataTransfer.types;
    if (types && Array.from(types).includes('Files')) return true;
    return Boolean(e.dataTransfer.files && e.dataTransfer.files.length > 0);
  }

  function clearHideTimer() {
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  }

  function hideOverlay() {
    clearHideTimer();
    overlay?.classList.remove('active');
    document.querySelectorAll('.global-drop-target').forEach(el => el.classList.remove('target-hover'));
  }

  function scheduleHideOverlay() {
    clearHideTimer();
    hideTimer = setTimeout(hideOverlay, 90);
  }

  function applyDefaultTargetHighlight() {
    const currentTab = AppState.activeCategory;
    const hoveredAny = document.querySelector('.global-drop-target.target-hover');
    if (hoveredAny) return;

    if (currentTab === 'report') {
      if (titleEl) titleEl.textContent = '📷 현장 사진이나 수압 파일을 놓으세요';
      if (descEl) descEl.textContent = '사진은 3번 공식 결과표(위치도·원경·근경)에 등록되고, 엑셀은 분석 데이터셋으로 자동 추가됩니다.';
      if (iconEl) iconEl.textContent = '📷';
      targetPhoto?.classList.add('target-hover');
    } else if (currentTab === 'archive') {
      if (titleEl) titleEl.textContent = '📁 보관함에 파일이나 사진을 놓으세요';
      if (descEl) descEl.textContent = '현재 열려있는 폴더에 파일(수압 엑셀, 현장 사진, 보고서)이 안전하게 저장됩니다.';
      if (iconEl) iconEl.textContent = '📁';
      targetArchive?.classList.add('target-hover');
    } else {
      if (titleEl) titleEl.textContent = '📊 수압 파일이나 현장 사진을 놓으세요';
      if (descEl) descEl.textContent = '엑셀/CSV는 주소별 시계열로 즉시 분석되고, 사진은 3번 보고서 또는 보관함에 자동 등록됩니다.';
      if (iconEl) iconEl.textContent = '📥';
      targetExcel?.classList.add('target-hover');
    }
  }

  function showOverlay() {
    clearHideTimer();
    if (!overlay) return;
    if (!overlay.classList.contains('active')) {
      overlay.classList.add('active');
    }
    applyDefaultTargetHighlight();
  }

  window.hideGlobalDropOverlay = hideOverlay;
  window.clearGlobalDropHideTimer = clearHideTimer;

  // 브라우저 기본 파일 열기 / 탭 이동 완전 차단 + 깜빡임 없는 오버레이 유지
  ['dragenter', 'dragover'].forEach(evtName => {
    window.addEventListener(evtName, (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      clearHideTimer();

      const el = e.target instanceof Element ? e.target : null;
      if (AppState.activeCategory === 'archive' && el?.closest('.win-explorer-container')) {
        hideOverlay();
        return;
      }
      if (el?.closest('#dropzone')) {
        hideOverlay();
        return;
      }
      showOverlay();
    }, false);
  });

  window.addEventListener('dragleave', (e) => {
    if (!e.relatedTarget || e.clientX <= 0 || e.clientY <= 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight) {
      scheduleHideOverlay();
    }
  }, false);

  window.addEventListener('dragend', hideOverlay, false);
  window.addEventListener('blur', hideOverlay, false);

  // 개별 타겟 상자에 마우스를 올렸을 때 하이라이트 전환
  [targetExcel, targetPhoto, targetArchive].forEach(target => {
    if (!target) return;
    ['dragenter', 'dragover'].forEach(evtName => {
      target.addEventListener(evtName, (e) => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        clearHideTimer();
        document.querySelectorAll('.global-drop-target').forEach(el => el.classList.remove('target-hover'));
        target.classList.add('target-hover');
      });
    });
  });

  // 안전장치: 혹시 오버레이가 켜져 있어 클릭이 막히는 현상을 100% 방지 (클릭 시 즉시 해제)
  overlay?.addEventListener('click', hideOverlay);

  // 창/오버레이 어디에 드롭해도 파일이 유실되지 않도록 동기 스냅샷 후 처리
  window.addEventListener('drop', async (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();

    const targetEl = e.target instanceof Element ? e.target : document.elementFromPoint(e.clientX, e.clientY);
    const dropTargetBox = targetEl?.closest('.global-drop-target');
    const specificAction = dropTargetBox ? dropTargetBox.getAttribute('data-action') : null;

    // Chromium/Edge에서는 await 이후 e.dataTransfer.files가 비워지므로 반드시 동기적으로 먼저 추출 시작
    const filesPromise = getAllFilesFromDataTransfer(e.dataTransfer);
    hideOverlay();

    const files = await filesPromise;
    if (!files || files.length === 0) return;

    await processDroppedFiles(files, specificAction);
  }, false);
}

/**
 * DataTransfer 객체로부터 폴더 내부 파일까지 재귀적으로 모든 파일 추출 (webkitGetAsEntry 지원)
 * - 브라우저 비동기 해제 전에 동기적으로 FileList와 Entry를 먼저 확보하여 드롭 누락 방지
 */
async function getAllFilesFromDataTransfer(dataTransfer) {
  if (!dataTransfer) return [];

  // 1) 동기 스냅샷 (await 이전에 반드시 확보)
  const syncFiles = dataTransfer.files ? Array.from(dataTransfer.files) : [];
  const entries = [];
  if (dataTransfer.items && dataTransfer.items.length > 0) {
    for (let i = 0; i < dataTransfer.items.length; i++) {
      const item = dataTransfer.items[i];
      if (item.kind === 'file' && typeof item.webkitGetAsEntry === 'function') {
        const entry = item.webkitGetAsEntry();
        if (entry) entries.push(entry);
      }
    }
  }

  if (entries.length > 0) {
    const files = [];

    async function readAllDirectoryEntries(dirReader) {
      const all = [];
      while (true) {
        const batch = await new Promise((resolve) => {
          dirReader.readEntries(resolve, () => resolve([]));
        });
        if (!batch || batch.length === 0) break;
        all.push(...batch);
      }
      return all;
    }

    async function traverseEntry(entry) {
      if (!entry) return;
      if (entry.isFile) {
        return new Promise((resolve) => {
          entry.file((file) => {
            if (file) files.push(file);
            resolve();
          }, () => resolve());
        });
      } else if (entry.isDirectory) {
        const subEntries = await readAllDirectoryEntries(entry.createReader());
        for (const sub of subEntries) {
          await traverseEntry(sub);
        }
      }
    }

    for (const entry of entries) {
      await traverseEntry(entry);
    }
    if (files.length > 0) return files;
  }

  return syncFiles;
}

/**
 * 드롭된 파일들을 분류하여 목적지에 맞게 자동 처리
 * @param {File[]} files
 * @param {string|null} specificAction ('excel' | 'photo' | 'archive' | null)
 */
async function processDroppedFiles(files, specificAction = null) {
  if (!files || files.length === 0) return;

  const excelFiles = [];
  const imageFiles = [];
  const otherFiles = [];

  for (const file of files) {
    const ext = file.name.split('.').pop().toLowerCase();
    if (['xlsx', 'xls', 'csv'].includes(ext)) {
      excelFiles.push(file);
    } else if (file.type?.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].includes(ext)) {
      imageFiles.push(file);
    } else {
      otherFiles.push(file);
    }
  }

  // 1. 특정 타겟 상자에 명시적으로 드롭한 경우
  if (specificAction === 'archive') {
    if (window.ArchiveManager) {
      switchCategory('archive');
      await ArchiveManager.handleUploadFiles(files);
      return;
    }
  }

  if (specificAction === 'photo') {
    if (excelFiles.length > 0) {
      await handleMultipleFiles(excelFiles);
    }
    if (imageFiles.length > 0) {
      switchCategory('report');
      await assignPhotosToReport(imageFiles);
    } else {
      showToast('선택한 영역은 사진 전용입니다. 사진 파일을 드롭해주세요.', 'warning');
    }
    return;
  }

  if (specificAction === 'excel') {
    if (excelFiles.length > 0) {
      switchCategory('pressure');
      await handleMultipleFiles(excelFiles);
    } else {
      showToast('선택한 영역은 수압 데이터 전용입니다. 엑셀/CSV 파일을 드롭해주세요.', 'warning');
    }
    if (imageFiles.length > 0) {
      await assignPhotosToReport(imageFiles);
    }
    return;
  }

  // 2. 일반 드롭 (현재 열려있는 화면에 따라 지능형 자동 처리)
  const currentTab = AppState.activeCategory;

  // A. 보관함(archive) 화면: 모든 파일을 보관함에 전달(보관함이 자동 분류 및 메인/보고서 연동 처리)
  if (currentTab === 'archive' && window.ArchiveManager) {
    await ArchiveManager.handleUploadFiles(files);
    return;
  }

  // B. 일반 대시보드 또는 보고서 화면:
  // 1) 엑셀 파일 먼저 등록 & 보관함 01번 폴더에 지점 폴더 자동 생성 및 저장
  if (excelFiles.length > 0) {
    await handleMultipleFiles(excelFiles);
  }

  // 2) 현장 사진 파일 보고서 슬롯에 자동 매칭 및 등록
  if (imageFiles.length > 0) {
    await assignPhotosToReport(imageFiles);
  }

  // 3) 기타 문서 보관함 저장
  if (otherFiles.length > 0 && window.ArchiveManager) {
    await ArchiveManager.handleUploadFiles(otherFiles);
  }
}

/* ========================================================
   2. DOM 초기화, 실시간 시계 & 다크모드 테마 관리자
   ======================================================== */
function initLiveClockAndTheme() {
  const clockEl = document.getElementById('headerLiveClock');
  function updateClock() {
    if (!clockEl) return;
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    clockEl.textContent = `${y}.${m}.${d} ${hh}:${mm}:${ss} KST`;
  }
  updateClock();
  setInterval(updateClock, 1000);

  const savedTheme = localStorage.getItem('appTheme') || 'light';
  applyTheme(savedTheme);

  const themeBtn = document.getElementById('btnThemeToggle');
  themeBtn?.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    showToast(`테마를 [${next === 'dark' ? '다크 모드' : '라이트 모드'}]로 전환했습니다.`, 'info');
  });

  // 🎨 배경 테마 초기화 및 이벤트 리스너 등록
  const bgSelect = document.getElementById('selectBgTheme');
  const savedBgTheme = localStorage.getItem('appBgTheme') || 'ocean';
  applyBgTheme(savedBgTheme);
  if (bgSelect) {
    bgSelect.value = savedBgTheme;
    bgSelect.addEventListener('change', (e) => {
      const theme = e.target.value;
      applyBgTheme(theme);
      const themeNames = {
        ocean: '🌊 오션 아쿠아 그리드',
        cyber: '🌌 사이버 관제소 매트릭스',
        blueprint: '📐 엔지니어링 청사진',
        midnight: '🚀 미드나잇 오로라',
        clean: '💎 퓨어 크리스털'
      };
      showToast(`배경 스타일이 [${themeNames[theme] || theme}]로 변경되었습니다.`, 'info');
    });
  }
}

/**
 * 홈페이지 전체 배경 테마 적용 함수
 * @param {string} theme ('ocean' | 'cyber' | 'blueprint' | 'midnight' | 'clean')
 */
function applyBgTheme(theme) {
  const allThemes = ['ocean', 'cyber', 'blueprint', 'midnight', 'clean'];
  allThemes.forEach(t => document.body.classList.remove(`bg-theme-${t}`));
  document.body.classList.add(`bg-theme-${theme}`);
  localStorage.setItem('appBgTheme', theme);

  const bgSelect = document.getElementById('selectBgTheme');
  if (bgSelect && bgSelect.value !== theme) {
    bgSelect.value = theme;
  }
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('appTheme', theme);
  const icon = document.getElementById('themeToggleIcon');
  const text = document.getElementById('themeToggleText');
  if (icon && text) {
    if (theme === 'dark') {
      icon.textContent = '☀️';
      text.textContent = '라이트 모드';
    } else {
      icon.textContent = '🌙';
      text.textContent = '다크 모드';
    }
  }

  // ECharts 차트 리사이즈 및 테마 동기화
  setTimeout(() => {
    if (AppState.chart) AppState.chart.resize();
    if (AppState.headChart) AppState.headChart.resize();
    if (AppState.reportContinuousChart) AppState.reportContinuousChart.resize();
    if (AppState.reportHourlyChart) AppState.reportHourlyChart.resize();
  }, 100);
}

document.addEventListener('DOMContentLoaded', async () => {
  initLiveClockAndTheme();
  initGlobalDragAndDrop();
  initChart();
  initHeadChart();
  bindEvents();

  // IndexedDB 열기 및 저장된 데이터 복원
  await DB.open();

  // 정수장 표고 초기화
  const plantElevInput = document.getElementById('inputPlantElevation');
  if (plantElevInput) {
    plantElevInput.value = AppState.plantElevation;
  }

  const savedList = await DB.getAll();
  if (savedList && savedList.length > 0) {
    AppState.datasets = savedList.map((ds, idx) => ({
      ...ds,
      gaugeType: ds.gaugeType || ((ds.columnDateIdx === 1 && ds.columnPressureIdx === 2) ? 'type2' : 'type1'),
      gaugeTypeName: ds.gaugeTypeName || ((ds.columnDateIdx === 1 && ds.columnPressureIdx === 2) ? '2종 수압계 (B:일자 / C:수압)' : '최신형 수압계 (B:수압 / E:등록일)'),
      elevation: ds.elevation !== undefined ? Number(ds.elevation) : (20.0 + (idx % 4) * 5.0),
      customMaxP: (ds.customMaxP !== undefined && ds.customMaxP !== null && !isNaN(ds.customMaxP)) ? Number(ds.customMaxP) : null,
      customMinP: (ds.customMinP !== undefined && ds.customMinP !== null && !isNaN(ds.customMinP)) ? Number(ds.customMinP) : null,
      color: ds.color || COLOR_PALETTE[idx % COLOR_PALETTE.length],
      selected: ds.selected !== undefined ? ds.selected : true
    }));
    recalculateAllDatasets();
    renderAll();
    showToast(`저장소에서 ${savedList.length}개 주소 데이터를 복원했습니다.`, 'info');
  } else {
    // 저장된 데이터가 없으면 자동 샘플 로드 안내
    updateWorkspaceList();
    renderHeadAnalysis();
  }
  // [김해 관망관리 반영 2026-12-12] 저장된 데이터셋 복원이 끝남 → 4.현장조사 수압측정 자료 연동(js/surveyLink.js)
  window.__paReady = true;
  document.dispatchEvent(new Event('pa-ready'));
});

function initChart() {
  const chartDom = document.getElementById('pressureChart');
  if (!chartDom) return;

  AppState.chart = echarts.init(chartDom);
  window.addEventListener('resize', () => {
    if (AppState.chart) AppState.chart.resize();
  });

  // dataZoom 동기화
  AppState.chart.on('datazoom', (params) => {
    let startVal, endVal;
    if (params.batch && params.batch.length > 0) {
      startVal = params.batch[0].startValue;
      endVal = params.batch[0].endValue;
    } else if (params.startValue !== undefined) {
      startVal = params.startValue;
      endVal = params.endValue;
    }

    if (startVal && endVal) {
      AppState.viewStartTime = new Date(startVal);
      AppState.viewEndTime = new Date(endVal);
      updateDateInputDisplays();
      updateGlobalStats();
      clearTimeout(window._reportZoomTimeout);
      window._reportZoomTimeout = setTimeout(() => {
        renderReportSheet();
      }, 100);
    }
  });
}

function initHeadChart() {
  const chartDom = document.getElementById('headBarChart');
  if (!chartDom) return;
  AppState.headChart = echarts.init(chartDom);
  window.addEventListener('resize', () => {
    if (AppState.headChart) AppState.headChart.resize();
  });
}

/**
 * 카테고리 뷰 전환 (수압 시계열 분석 vs 수리학적 수두 분석 vs 공식 보고서 결과표)
 */
function switchCategory(targetMode) {
  AppState.activeCategory = targetMode;

  const btnPressure = document.getElementById('tabBtnPressure');
  const btnHead = document.getElementById('tabBtnHead');
  const btnReport = document.getElementById('tabBtnReport');
  const btnArchive = document.getElementById('tabBtnArchive');
  const btnAll = document.getElementById('tabBtnAll');

  const viewPressure = document.getElementById('categoryPressureView');
  const viewHead = document.getElementById('categoryHeadView');
  const viewReport = document.getElementById('categoryReportView');
  const viewArchive = document.getElementById('categoryArchiveView');

  const uploadCard = document.getElementById('uploadCard');
  const workspaceCard = document.getElementById('workspaceCard');

  btnPressure?.classList.toggle('active', targetMode === 'pressure');
  btnHead?.classList.toggle('active', targetMode === 'head');
  btnReport?.classList.toggle('active', targetMode === 'report');
  btnArchive?.classList.toggle('active', targetMode === 'archive');
  btnAll?.classList.toggle('active', targetMode === 'all');

  if (targetMode === 'archive') {
    if (uploadCard) uploadCard.style.display = 'none';
    if (workspaceCard) workspaceCard.style.display = 'none';
  } else {
    if (uploadCard) uploadCard.style.display = 'block';
    if (workspaceCard) workspaceCard.style.display = 'block';
  }

  if (targetMode === 'pressure') {
    if (viewPressure) viewPressure.style.display = 'block';
    if (viewHead) viewHead.style.display = 'none';
    if (viewReport) viewReport.style.display = 'none';
    if (viewArchive) viewArchive.style.display = 'none';
  } else if (targetMode === 'head') {
    if (viewPressure) viewPressure.style.display = 'none';
    if (viewHead) viewHead.style.display = 'block';
    if (viewReport) viewReport.style.display = 'none';
    if (viewArchive) viewArchive.style.display = 'none';
  } else if (targetMode === 'report') {
    if (viewPressure) viewPressure.style.display = 'none';
    if (viewHead) viewHead.style.display = 'none';
    if (viewReport) viewReport.style.display = 'block';
    if (viewArchive) viewArchive.style.display = 'none';
    
    // 데이터가 없는 상태에서 결과표 탭 진입 시 자동으로 샘플 데이터 로드하여 흰색 빈 화면 방지
    if (!AppState.datasets || AppState.datasets.length === 0) {
      loadMultiSampleData();
    } else {
      renderReportSheet();
    }
  } else if (targetMode === 'archive') {
    if (viewPressure) viewPressure.style.display = 'none';
    if (viewHead) viewHead.style.display = 'none';
    if (viewReport) viewReport.style.display = 'none';
    if (viewArchive) viewArchive.style.display = 'block';
    if (window.ArchiveManager) {
      ArchiveManager.onTabActivated();
    }
  } else {
    // 'all'
    if (viewPressure) viewPressure.style.display = 'block';
    if (viewHead) viewHead.style.display = 'block';
    if (viewReport) viewReport.style.display = 'block';
    if (viewArchive) viewArchive.style.display = 'block';
    renderReportSheet();
  }

  // 탭 전환 시 차트 리사이즈
  setTimeout(() => {
    if (AppState.chart) AppState.chart.resize();
    if (AppState.headChart) {
      AppState.headChart.resize();
      updateHeadBarChart();
    }
    if (AppState.reportContinuousChart) AppState.reportContinuousChart.resize();
    if (AppState.reportHourlyChart) AppState.reportHourlyChart.resize();
  }, 100);
}

/* ========================================================
   수압 그래프 표시 모드 (처음 누락수압 vs 보정 수압) 전역 컨트롤러
   ======================================================== */
function updatePressureModeUI() {
  const toggleRaw = document.getElementById('toggleRawPressure');
  const toggleCorrected = document.getElementById('toggleCorrectedPressure');
  const toggleHighlight = document.getElementById('toggleMissingHighlight');
  const toggleHighlightChart = document.getElementById('toggleMissingHighlightChart');
  const btnModeBoth = document.getElementById('btnModeBoth');
  const btnModeRaw = document.getElementById('btnModeRaw');
  const btnModeCorrected = document.getElementById('btnModeCorrected');

  if (toggleRaw) toggleRaw.checked = AppState.showRawPressure;
  if (toggleCorrected) toggleCorrected.checked = AppState.showCorrectedPressure;
  if (toggleHighlight) toggleHighlight.checked = AppState.showMissingHighlight;
  if (toggleHighlightChart) toggleHighlightChart.checked = AppState.showMissingHighlight;

  if (btnModeBoth && btnModeRaw && btnModeCorrected) {
    btnModeBoth.classList.remove('active');
    btnModeRaw.classList.remove('active');
    btnModeCorrected.classList.remove('active');

    if (AppState.showRawPressure && AppState.showCorrectedPressure) {
      btnModeBoth.classList.add('active');
    } else if (AppState.showRawPressure && !AppState.showCorrectedPressure) {
      btnModeRaw.classList.add('active');
    } else if (!AppState.showRawPressure && AppState.showCorrectedPressure) {
      btnModeCorrected.classList.add('active');
    }
  }
  localStorage.setItem('showRawPressure', AppState.showRawPressure);
  localStorage.setItem('showCorrectedPressure', AppState.showCorrectedPressure);
  localStorage.setItem('showMissingHighlightV2', AppState.showMissingHighlight);
}

function setMissingHighlight(enabled) {
  AppState.showMissingHighlight = enabled;
  updatePressureModeUI();
  updateChart();
  showToast(enabled ? '⚠️ 누락 보정 지점(◆ 마커)이 그래프에 표시됩니다.' : '누락 보정 마커가 숨겨졌습니다.', 'info');
}

function setPressureMode(showRaw, showCorrected, message) {
  if (!showRaw && !showCorrected) {
    showToast('최소 한 가지 수압 데이터(처음 누락수압 또는 보정 수압)는 선택되어야 합니다.', 'warning');
    updatePressureModeUI();
    return;
  }
  AppState.showRawPressure = showRaw;
  AppState.showCorrectedPressure = showCorrected;
  updatePressureModeUI();
  updateChart();
  if (message) showToast(message, 'info');
}

function bindEvents() {
  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('excelFileInput');

  // 카테고리 네비게이션 탭 전환 버튼
  document.getElementById('tabBtnPressure')?.addEventListener('click', () => switchCategory('pressure'));
  document.getElementById('tabBtnHead')?.addEventListener('click', () => switchCategory('head'));
  document.getElementById('tabBtnReport')?.addEventListener('click', () => switchCategory('report'));
  document.getElementById('tabBtnArchive')?.addEventListener('click', () => switchCategory('archive'));
  document.getElementById('tabBtnAll')?.addEventListener('click', () => switchCategory('all'));

  // 보관함 빠른 연동 버튼 이벤트
  document.getElementById('btnSaveToArchive')?.addEventListener('click', () => {
    if (window.ArchiveManager) {
      ArchiveManager.openSaveDatasetsModal();
    }
  });

  document.getElementById('btnSaveReportToArchive')?.addEventListener('click', () => {
    if (window.ArchiveManager) {
      ArchiveManager.saveCurrentReport();
    }
  });

  // 카테고리 3: 공식 보고서 툴바 이벤트
  document.getElementById('selectReportAddress')?.addEventListener('change', (e) => {
    AppState.selectedReportDsId = e.target.value;
    renderReportSheet();
  });
  document.getElementById('btnReportLoadSample')?.addEventListener('click', () => {
    loadMultiSampleData();
    switchCategory('report');
  });
  document.getElementById('btnPrintReport')?.addEventListener('click', () => window.print());
  document.getElementById('btnDownloadReportPng')?.addEventListener('click', exportReportAsImage);
  document.getElementById('btnLoadSamplePhotos')?.addEventListener('click', loadSampleReportPhotos);
  document.getElementById('btnClearReportPhotos')?.addEventListener('click', clearReportPhotos);

  // 상단 수압연속 그래프 기간 직접 입력 및 프리셋 버튼 (사용자 직접 선택 & 최대 7일 제한)
  const inputReportStart = document.getElementById('reportStartDateInput');
  const inputReportEnd = document.getElementById('reportEndDateInput');
  const btnApplyCustomRange = document.getElementById('btnApplyReportCustomRange');

  // 직접 기간 적용 버튼
  btnApplyCustomRange?.addEventListener('click', () => {
    if (!inputReportStart || !inputReportEnd) return;
    const startVal = inputReportStart.value;
    const endVal = inputReportEnd.value;
    if (!startVal || !endVal) {
      showToast('시작 일시와 종료 일시를 모두 선택해주세요.', 'warning');
      return;
    }

    let startMs = new Date(startVal).getTime();
    let endMs = new Date(endVal).getTime();

    if (isNaN(startMs) || isNaN(endMs)) {
      showToast('올바른 일시 형식을 입력해주세요.', 'warning');
      return;
    }

    if (startMs >= endMs) {
      showToast('종료 일시는 시작 일시보다 뒤여야 합니다.', 'warning');
      return;
    }

    const durationMs = endMs - startMs;
    const maxLimitMs = 7 * 24 * 3600 * 1000; // 최대 7일 (168시간)

    if (durationMs > maxLimitMs) {
      endMs = startMs + maxLimitMs;
      inputReportEnd.value = toInputDateTimeString(new Date(endMs));
      showToast('수압연속 그래프는 최대 7일까지만 설정 가능하여 시작 일시 기준 7일로 자동 제한되었습니다.', 'warning');
    } else {
      const days = (durationMs / (24 * 3600 * 1000)).toFixed(1);
      const hours = (durationMs / 3600000).toFixed(0);
      showToast(`선택하신 기간(${days}일간 / ${hours}시간)으로 수압연속 그래프가 설정되었습니다.`, 'success');
    }

    AppState.reportGraphDays = 'custom';
    AppState.reportGraphStartTime = new Date(startMs);
    AppState.reportGraphEndTime = new Date(endMs);

    document.querySelectorAll('#reportGraphPresetBtns .report-preset-btn').forEach(b => {
      b.classList.remove('active', 'btn-primary');
      b.classList.add('btn-secondary');
    });

    renderReportSheet();
  });

  // 단축 프리셋 버튼 (24시간, 48시간, 72시간, 120시간, 168시간=7일, 전체)
  document.querySelectorAll('#reportGraphPresetBtns .report-preset-btn')?.forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#reportGraphPresetBtns .report-preset-btn').forEach(b => {
        b.classList.remove('active', 'btn-primary');
        b.classList.add('btn-secondary');
      });
      btn.classList.add('active', 'btn-primary');
      btn.classList.remove('btn-secondary');

      const hoursVal = btn.dataset.hours;
      const allDs = AppState.datasets || [];
      const targetDs = allDs.find(d => d.id === AppState.selectedReportDsId) || allDs[0];
      const pts = (targetDs && targetDs.processedData) || [];

      let firstMs = AppState.minTime ? AppState.minTime.getTime() : null;
      let lastMs = AppState.maxTime ? AppState.maxTime.getTime() : null;
      if (pts.length > 0) {
        firstMs = pts[0].timestamp;
        lastMs = pts[pts.length - 1].timestamp;
      }

      if (!firstMs || !lastMs) {
        showToast('선택된 데이터셋의 시간 정보가 없습니다.', 'warning');
        return;
      }

      // 시작 기준: 현재 사용자가 입력해둔 시작일시가 있으면 그 시점 기준, 없으면 데이터 첫 시점
      let curStartMs = firstMs;
      if (inputReportStart && inputReportStart.value) {
        const parsed = new Date(inputReportStart.value).getTime();
        if (!isNaN(parsed) && parsed >= firstMs && parsed < lastMs) {
          curStartMs = parsed;
        }
      }

      if (hoursVal === 'all') {
        const fullSpanMs = lastMs - firstMs;
        const max7dMs = 7 * 24 * 3600 * 1000;
        if (fullSpanMs > max7dMs) {
          // 전체 기간이 7일을 넘으면 최대 7일로 제한
          AppState.reportGraphDays = 7;
          AppState.reportGraphStartTime = new Date(firstMs);
          AppState.reportGraphEndTime = new Date(firstMs + max7dMs);
          showToast('전체 기간 중 최대 7일(168시간) 범위로 설정되었습니다.', 'info');
        } else {
          AppState.reportGraphDays = 'all';
          AppState.reportGraphStartTime = new Date(firstMs);
          AppState.reportGraphEndTime = new Date(lastMs);
          showToast('수압연속 그래프가 전체 데이터 기간으로 설정되었습니다.', 'info');
        }
      } else {
        const h = parseInt(hoursVal, 10);
        AppState.reportGraphDays = Number((h / 24).toFixed(1));
        const durMs = h * 3600 * 1000;
        AppState.reportGraphStartTime = new Date(curStartMs);
        AppState.reportGraphEndTime = new Date(Math.min(lastMs, curStartMs + durMs));

        const dText = h >= 24 ? `${(h / 24).toFixed(0)}일간` : `${h}시간`;
        showToast(`수압연속 그래프 기간이 [${h === 168 ? '최대 일주일(7일)' : dText}]으로 설정되었습니다.`, 'success');
      }

      if (inputReportStart && AppState.reportGraphStartTime) {
        inputReportStart.value = toInputDateTimeString(AppState.reportGraphStartTime);
      }
      if (inputReportEnd && AppState.reportGraphEndTime) {
        inputReportEnd.value = toInputDateTimeString(AppState.reportGraphEndTime);
      }

      renderReportSheet();
    });
  });

  document.getElementById('btnReport24hFromStart')?.addEventListener('click', () => {
    if (!AppState.minTime || !AppState.maxTime) return;
    const startMs = AppState.viewStartTime ? AppState.viewStartTime.getTime() : AppState.minTime.getTime();
    const endMs = Math.min(AppState.maxTime.getTime(), startMs + 24 * 3600 * 1000);
    AppState.viewStartTime = new Date(startMs);
    AppState.viewEndTime = new Date(endMs);
    AppState.reportGraphDays = 1;
    AppState.reportGraphStartTime = new Date(startMs);
    AppState.reportGraphEndTime = new Date(endMs);
    updateDateInputDisplays();
    if (AppState.chart) {
      AppState.chart.dispatchAction({
        type: 'dataZoom',
        startValue: startMs,
        endValue: endMs
      });
    }
    updateGlobalStats();
    renderReportSheet();
    showToast(`24시간 분석 범위로 설정되었습니다 (${formatDateTime(AppState.viewStartTime)} ~ ${formatDateTime(AppState.viewEndTime)})`, 'success');
  });

  document.getElementById('btnReportResetRange')?.addEventListener('click', () => {
    resetDateFilter();
    AppState.reportGraphDays = 7;
    AppState.reportGraphStartTime = null;
    AppState.reportGraphEndTime = null;
    renderReportSheet();
  });

  // 파일 업로드 (드롭존 클릭으로 파일 선택창 열기 + 드래그 시 input 간섭 차단)
  dropzone.addEventListener('click', (e) => {
    if (e.target !== fileInput) {
      fileInput.click();
    }
  });

  fileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files.length > 0) {
      handleMultipleFiles(Array.from(e.target.files));
      fileInput.value = '';
    }
  });

  // 드래그 앤 드롭 영역 이벤트 (깜빡임 방지 및 폴더/다중 파일 안정 처리)
  ['dragenter', 'dragover'].forEach(name => {
    dropzone.addEventListener(name, (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      if (typeof window.clearGlobalDropHideTimer === 'function') window.clearGlobalDropHideTimer();
      if (typeof window.hideGlobalDropOverlay === 'function') window.hideGlobalDropOverlay();
      dropzone.classList.add('dragover');
    });
  });
  dropzone.addEventListener('dragleave', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!e.relatedTarget || !dropzone.contains(e.relatedTarget)) {
      dropzone.classList.remove('dragover');
    }
  });
  dropzone.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropzone.classList.remove('dragover');
    if (typeof window.hideGlobalDropOverlay === 'function') window.hideGlobalDropOverlay();

    const files = await getAllFilesFromDataTransfer(e.dataTransfer);
    if (files && files.length > 0) {
      await handleMultipleFiles(files);
    }
  });

  // 샘플 데이터 버튼
  document.getElementById('btnLoadMultiSample')?.addEventListener('click', loadMultiSampleData);
  document.getElementById('btnLoadGauge2Sample')?.addEventListener('click', loadGauge2SampleData);
  document.getElementById('btnDownloadSample')?.addEventListener('click', downloadSampleExcel);
  document.getElementById('btnDownloadGauge2Sample')?.addEventListener('click', downloadGauge2Sample);

  // 저장소 일괄 제어 버튼
  document.getElementById('btnSelectAll').addEventListener('click', () => {
    AppState.datasets.forEach(ds => { ds.selected = true; DB.save(ds); });
    updateWorkspaceList();
    renderAll();
  });
  document.getElementById('btnUnselectAll').addEventListener('click', () => {
    AppState.datasets.forEach(ds => { ds.selected = false; DB.save(ds); });
    updateWorkspaceList();
    renderAll();
  });
  document.getElementById('btnClearAll').addEventListener('click', async () => {
    if (confirm('저장된 모든 주소의 수압 데이터를 삭제하시겠습니까?')) {
      AppState.datasets = [];
      await DB.clear();
      updateWorkspaceList();
      renderAll();
      showToast('모든 수압 데이터가 삭제되었습니다.', 'info');
    }
  });

  // 기준 정수장 표고 적용 버튼 & 엔터키
  const btnApplyPlant = document.getElementById('btnApplyPlantElevation');
  const plantElevInput = document.getElementById('inputPlantElevation');
  if (btnApplyPlant && plantElevInput) {
    btnApplyPlant.addEventListener('click', applyPlantElevation);
    plantElevInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        applyPlantElevation();
      }
    });
  }

  // 🏛️ 수리학적 수두 & 수압 다이어그램 컨트롤 이벤트
  const btnDiagSingle = document.getElementById('btnDiagramSingleView');
  const btnDiagAll = document.getElementById('btnDiagramAllView');
  const selDiagAddr = document.getElementById('selectDiagramAddress');
  const btnDownDiag = document.getElementById('btnDownloadDiagramImg');

  if (btnDiagSingle) {
    btnDiagSingle.addEventListener('click', () => {
      AppState.headDiagramMode = 'single';
      renderHeadProfileDiagrams();
    });
  }
  if (btnDiagAll) {
    btnDiagAll.addEventListener('click', () => {
      AppState.headDiagramMode = 'all';
      renderHeadProfileDiagrams();
    });
  }
  if (selDiagAddr) {
    selDiagAddr.addEventListener('change', (e) => {
      AppState.selectedDiagramDsId = e.target.value;
      renderHeadProfileDiagrams();
    });
  }
  if (btnDownDiag) {
    btnDownDiag.addEventListener('click', exportHeadDiagramAsImage);
  }

  // 분 단위 설정 토글 (1분 vs 5분)
  document.getElementById('btnInterval1m').addEventListener('click', () => {
    setIntervalSetting(1);
  });
  document.getElementById('btnInterval5m').addEventListener('click', () => {
    setIntervalSetting(5);
  });

  // 결측치 자동 채우기 토글 (하위 호환)
  const toggleFillGapsEl = document.getElementById('toggleFillGaps');
  if (toggleFillGapsEl) {
    toggleFillGapsEl.addEventListener('change', (e) => {
      AppState.fillGaps = e.target.checked;
      recalculateAllDatasets();
      renderAll();
      showToast(AppState.fillGaps ? '결측 분 자동 보간(앞/뒤 수압 채우기)이 적용되었습니다.' : '결측치 보간이 해제되었습니다.', 'info');
    });
  }

  // [수압 선택] 처음 누락수압 vs 보정 수압 켜고 끄기 및 모드 프리셋 이벤트
  const toggleRaw = document.getElementById('toggleRawPressure');
  const toggleCorrected = document.getElementById('toggleCorrectedPressure');
  const btnModeBoth = document.getElementById('btnModeBoth');
  const btnModeRaw = document.getElementById('btnModeRaw');
  const btnModeCorrected = document.getElementById('btnModeCorrected');

  if (toggleRaw) {
    toggleRaw.addEventListener('change', (e) => {
      setPressureMode(e.target.checked, AppState.showCorrectedPressure,
        e.target.checked ? '📉 처음 엑셀 누락수압(원본 실측)이 켜졌습니다.' : '처음 엑셀 누락수압이 꺼졌습니다.');
    });
  }

  if (toggleCorrected) {
    toggleCorrected.addEventListener('change', (e) => {
      setPressureMode(AppState.showRawPressure, e.target.checked,
        e.target.checked ? '✨ 보정해서 나오는 수압(결측 채움)이 켜졌습니다.' : '보정 수압이 꺼졌습니다.');
    });
  }

  if (btnModeBoth) {
    btnModeBoth.addEventListener('click', () => {
      setPressureMode(true, true, '🔀 처음 누락수압(실선)과 보정 수압(점선)을 한 차트에서 동시 비교합니다.');
    });
  }

  if (btnModeRaw) {
    btnModeRaw.addEventListener('click', () => {
      setPressureMode(true, false, '📉 처음 엑셀파일의 누락된 원본 수압선만 표시합니다. (결측 구간 단절)');
    });
  }

  if (btnModeCorrected) {
    btnModeCorrected.addEventListener('click', () => {
      setPressureMode(false, true, '✨ 누락된 부분을 보정해서 채운 수압선만 표시합니다.');
    });
  }

  // 누락 보정 지점 및 구간 그래프 강조 표식 토글 이벤트
  const toggleHighlight = document.getElementById('toggleMissingHighlight');
  const toggleHighlightChart = document.getElementById('toggleMissingHighlightChart');
  if (toggleHighlight) {
    toggleHighlight.addEventListener('change', (e) => {
      setMissingHighlight(e.target.checked);
    });
  }
  if (toggleHighlightChart) {
    toggleHighlightChart.addEventListener('change', (e) => {
      setMissingHighlight(e.target.checked);
    });
  }

  // 초기 UI 동기화
  updatePressureModeUI();

  // Y축 범위 및 수압폭(간격) 수동 적용
  document.getElementById('btnApplyYRange').addEventListener('click', () => {
    const minVal = parseFloat(document.getElementById('inputYMin').value);
    const maxVal = parseFloat(document.getElementById('inputYMax').value);
    const intVal = parseFloat(document.getElementById('inputYInterval').value);

    if (!isNaN(minVal) && !isNaN(maxVal) && minVal < maxVal) {
      AppState.yMin = minVal;
      AppState.yMax = maxVal;
      if (!isNaN(intVal) && intVal > 0) {
        AppState.yInterval = intVal;
      }
      updateChart();
      showToast(`Y축 범위가 ${minVal} ~ ${maxVal} ${AppState.unit} (수압폭: ${AppState.yInterval})로 적용되었습니다.`, 'success');
    } else {
      showToast('최소값은 최대값보다 작아야 합니다.', 'warning');
    }
  });

  // 선 굵기 조절
  document.getElementById('selectLineWidth').addEventListener('change', (e) => {
    AppState.lineWidth = parseFloat(e.target.value);
    updateChart();
  });

  // 기간 필터 적용 & 리셋
  document.getElementById('btnApplyDateFilter').addEventListener('click', applyDateFilterFromInputs);
  document.getElementById('btnResetDateFilter').addEventListener('click', resetDateFilter);

  // 퀵 프리셋
  document.querySelectorAll('.preset-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.preset-chip').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const hours = parseInt(btn.dataset.hours, 10);
      applyPresetRange(hours);
    });
  });

  // 최대/최소 수압 겹침 방지 표시 모드 변경
  document.getElementById('selectMarkBadgeMode').addEventListener('change', (e) => {
    AppState.markBadgeMode = e.target.value;
    updateChart();
    const modeText = e.target.options[e.target.selectedIndex].text;
    showToast(`최대/최소 수압 표시: [${modeText}]`, 'info');
  });

  // 차트 JPG 이미지 다운로드 버튼
  document.getElementById('btnExportJpg').addEventListener('click', exportChartJpg);
  document.getElementById('btnExportJpgBottom').addEventListener('click', exportChartJpg);
  document.getElementById('toggleSmooth').addEventListener('change', (e) => {
    AppState.smoothLine = e.target.checked;
    updateChart();
  });
  document.getElementById('toggleArea').addEventListener('change', (e) => {
    AppState.showArea = e.target.checked;
    updateChart();
  });
  document.getElementById('toggleAvgLine').addEventListener('change', (e) => {
    AppState.showAvgLine = e.target.checked;
    updateChart();
  });

  // 단위 변경
  document.getElementById('selectUnit').addEventListener('change', (e) => {
    AppState.unit = e.target.value;
    document.querySelectorAll('.unit-text').forEach(el => el.textContent = AppState.unit);
    updateChart();
  });

  // 엑셀/CSV 다운로드
  document.getElementById('btnExportExcel').addEventListener('click', exportCombinedExcel);
  document.getElementById('btnExportMissingExcel').addEventListener('click', exportMissingOnlyExcel);
  document.getElementById('btnExportCsv').addEventListener('click', exportCombinedCsv);

  // 테이블 보기 모드 탭 (전체 vs 누락)
  document.getElementById('tabViewAll').addEventListener('click', () => {
    AppState.tableViewMode = 'all';
    document.getElementById('tabViewAll').classList.add('active');
    document.getElementById('tabViewMissing').classList.remove('active');
    renderDataTable();
  });
  document.getElementById('tabViewMissing').addEventListener('click', () => {
    AppState.tableViewMode = 'missing';
    document.getElementById('tabViewMissing').classList.add('active');
    document.getElementById('tabViewAll').classList.remove('active');
    renderDataTable();
  });

  // 수압계 기종 및 열 설정 모달
  const modal = document.getElementById('columnModal');
  document.getElementById('btnOpenColSetting')?.addEventListener('click', () => {
    populateModalColumnSelectors();
    modal.classList.add('active');
  });
  document.getElementById('btnCloseModal')?.addEventListener('click', () => modal.classList.remove('active'));
  document.getElementById('btnCancelColSetting')?.addEventListener('click', () => modal.classList.remove('active'));
  document.getElementById('btnSaveColSetting')?.addEventListener('click', saveModalColumnSetting);
}

/**
 * 분 단위 설정 변경 (1분 vs 5분)
 */
function setIntervalSetting(interval) {
  AppState.intervalMinutes = interval;
  document.getElementById('btnInterval1m').classList.toggle('active', interval === 1);
  document.getElementById('btnInterval5m').classList.toggle('active', interval === 5);

  recalculateAllDatasets();
  renderAll();
  showToast(interval === 1 ? '1분 단위 (하루 1,440개)로 재구성되었습니다.' : '5분 단위 (하루 288개)로 재구성되었습니다.', 'info');
}

/* ========================================================
   3. 다중 엑셀 파일 및 현장 사진 처리 & 파싱 (스마트 자동 분류 & 보관함 연동)
   ======================================================== */
async function handleMultipleFiles(files) {
  if (!files || files.length === 0) return;

  const excelFiles = [];
  const imageFiles = [];
  const otherFiles = [];

  for (const file of files) {
    const ext = file.name.split('.').pop().toLowerCase();
    if (['xlsx', 'xls', 'csv'].includes(ext)) {
      excelFiles.push(file);
    } else if (file.type?.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].includes(ext)) {
      imageFiles.push(file);
    } else {
      otherFiles.push(file);
    }
  }

  // 1. 엑셀 파일 먼저 등록 & 보관함 01번 폴더에 지점 폴더 자동 생성 및 저장!
  const newlyRegisteredDs = [];
  if (excelFiles.length > 0) {
    showToast(`${excelFiles.length}개 엑셀/CSV 파일을 분석하고 01번 보관함 폴더에 자동 정리 중입니다...`, 'info');

    for (const file of excelFiles) {
      try {
        const typeInfo = await processSingleFile(file);
        const latestDs = AppState.datasets[AppState.datasets.length - 1];
        if (latestDs) {
          newlyRegisteredDs.push(latestDs);
        }
      } catch (err) {
        console.error(err);
        showToast(`[${file.name}] 읽기 실패: ${err.message}`, 'error');
      }
    }

    recalculateAllDatasets();
    renderAll();
  }

  // 2. 그 다음 현장 사진 파일 처리 (새로 등록된 엑셀 데이터셋 또는 이름이 매칭되는 데이터셋에 자동 배정)
  if (imageFiles.length > 0) {
    await assignPhotosToReport(imageFiles, newlyRegisteredDs);
  }

  // 3. 기타 문서 파일 처리
  if (excelFiles.length === 0 && imageFiles.length === 0 && otherFiles.length > 0 && window.ArchiveManager) {
    await ArchiveManager.handleUploadFiles(otherFiles);
    return;
  }

  if (excelFiles.length === 0 && imageFiles.length === 0) {
    showToast('수압 엑셀(.xlsx, .csv) 또는 현장 사진(.jpg, .png) 파일을 선택해주세요.', 'error');
    return;
  }
}

/**
 * 사진 파일명에서 슬롯(location:위치도, overview:전경, detail:근경) 판별
 * - 예: 한림3_3-1 -> 위치도, 한림3_3-2 -> 전경, 한림3_3-3 -> 근경
 */
function detectPhotoSlotFromFileName(fileName) {
  if (!fileName) return null;
  const base = fileName.replace(/\.[^/.]+$/, '').trim();

  // 1. 키워드 우선 검사
  if (/위치도|위치|location|map|loc/i.test(base)) return 'location';
  if (/전경|원경|overview|front|view/i.test(base)) return 'overview';
  if (/근경|근접|상세|detail|close/i.test(base)) return 'detail';

  // 2. 끝 번호 패턴 검사: -1, _1,  1, (1), [1] 또는 단독 1
  if (/(?:[-_\s\(\[]|^)1(?:\)|\])?$/i.test(base)) return 'location';
  if (/(?:[-_\s\(\[]|^)2(?:\)|\])?$/i.test(base)) return 'overview';
  if (/(?:[-_\s\(\[]|^)3(?:\)|\])?$/i.test(base)) return 'detail';

  return null;
}

/**
 * 사진 파일명에서 접두사(예: '한림3_3-1' -> '한림3_3', '부원7-3-1' -> '부원7-3') 추출
 */
function extractPhotoBasePrefix(fileName) {
  if (!fileName) return '';
  let base = fileName.replace(/\.[^/.]+$/, '').trim();
  base = base.replace(/(?:[-_\s\(\[]|^)[123](?:\)|\])?$/i, '');
  base = base.replace(/[-_]?(위치도|전경|원경|근경|location|overview|detail)$/i, '');
  return base.trim();
}

/**
 * 사진 파일명들과 가장 잘 어울리는 수압 데이터셋 찾기
 */
function findTargetDatasetForPhotos(imageFiles, candidateDatasets = null) {
  const allDatasets = (candidateDatasets && candidateDatasets.length > 0)
    ? candidateDatasets
    : (AppState.datasets || []);

  if (!allDatasets || allDatasets.length === 0) return null;

  const prefixes = imageFiles.map(f => extractPhotoBasePrefix(f.name || '')).filter(Boolean);

  let bestDs = null;
  let maxScore = -1;

  for (const ds of allDatasets) {
    const dsName = (ds.name || '').trim();
    const dsNameLower = dsName.toLowerCase();
    const dsClean = dsNameLower.replace(/[\s\-_]/g, '');

    for (const prefix of prefixes) {
      const pLower = prefix.toLowerCase();
      const pClean = pLower.replace(/[\s\-_]/g, '');
      let score = 0;

      // 1. 완전 일치
      if (dsClean === pClean) {
        score = 100;
      }
      // 2. 포함 관계 (예: '부원7-3' in '부원7-3P2')
      else if (dsClean.includes(pClean) || pClean.includes(dsClean)) {
        score = 80 + Math.min(dsClean.length, pClean.length);
      }
      // 3. 앞자리 공통 접두사 검사 (예: '한림3' 일치)
      else {
        let commonLen = 0;
        const minLen = Math.min(dsNameLower.length, pLower.length);
        while (commonLen < minLen && dsNameLower[commonLen] === pLower[commonLen]) {
          commonLen++;
        }
        if (commonLen >= 2) {
          score = commonLen * 15;
        }

        // 토큰 단위 매칭 (예: '한림3', '한림')
        const tokens = pLower.split(/[\s\-_]/).filter(t => t.length >= 2);
        for (const tok of tokens) {
          if (dsNameLower.includes(tok)) {
            score += tok.length * 10;
          }
        }
      }

      if (score > maxScore) {
        maxScore = score;
        bestDs = ds;
      }
    }
  }

  if (maxScore > 0 && bestDs) {
    return bestDs;
  }

  // 기본값: 현재 선택된 보고서 데이터셋 또는 최신 데이터셋
  return allDatasets.find(d => d.id === AppState.selectedReportDsId)
    || allDatasets[allDatasets.length - 1]
    || allDatasets[0];
}

/**
 * 전달받은 현장 사진 파일들을 3번 공식 결과표 사진 슬롯(위치도, 전경, 근경)에 자동 배정
 * @param {Array<File|Object>} imageFiles
 * @param {Array<Object>|null} candidateDatasets
 */
async function assignPhotosToReport(imageFiles, candidateDatasets = null) {
  if (!imageFiles || imageFiles.length === 0) return;

  const allDatasets = AppState.datasets;
  if (!allDatasets || allDatasets.length === 0) {
    // 등록된 데이터셋이 없는 경우 기본 데이터셋 생성
    const defaultDs = {
      id: 'ds_' + Date.now(),
      address: '현장 수압 조사 지점',
      name: '현장 수압 조사 지점',
      visible: true,
      selected: true,
      color: '#2563eb',
      rows: [],
      stats: { max: 0, min: 0, avg: 0, diff: 0, count: 0 },
      reportMeta: { branchCode: '현장 수압 조사 지점', location: '현장 수압 조사 지점', photos: {}, photosMeta: {} }
    };
    AppState.datasets.push(defaultDs);
    AppState.selectedReportDsId = defaultDs.id;
    await DB.save(defaultDs);
  }

  // 대상 데이터셋 탐색 (이름 유사도 및 접두사 스마트 매칭)
  const targetDs = findTargetDatasetForPhotos(imageFiles, candidateDatasets) || AppState.datasets[0];
  if (!targetDs.reportMeta) targetDs.reportMeta = {};
  if (!targetDs.reportMeta.photos) targetDs.reportMeta.photos = {};
  if (!targetDs.reportMeta.photosMeta) targetDs.reportMeta.photosMeta = {};

  const slotOrder = ['location', 'overview', 'detail'];
  const slotLabels = { location: '위치도', overview: '전경', detail: '근경' };

  // 파일들을 파일명 기준 자연 정렬(Natural Sort: 1, 2, 3 순서 보장)
  const sortedFiles = Array.from(imageFiles).sort((a, b) => {
    return (a.name || '').localeCompare(b.name || '', undefined, { numeric: true, sensitivity: 'base' });
  });

  // 슬롯 할당 맵
  const assignmentMap = {}; // { location: file, overview: file, detail: file }
  const remainingFiles = [];

  for (const file of sortedFiles) {
    const slotKey = detectPhotoSlotFromFileName(file.name || '');
    if (slotKey && !assignmentMap[slotKey]) {
      assignmentMap[slotKey] = file;
    } else {
      remainingFiles.push(file);
    }
  }

  // 슬롯이 지정되지 않은 파일들은 순서대로(위치도 -> 전경 -> 근경) 빈 슬롯에 채움
  for (const slotKey of slotOrder) {
    if (!assignmentMap[slotKey] && remainingFiles.length > 0) {
      assignmentMap[slotKey] = remainingFiles.shift();
    }
  }

  const assignedSummary = [];

  for (const slotKey of slotOrder) {
    const file = assignmentMap[slotKey];
    if (!file) continue;

    let dataUrl = file.directDataUrl;
    if (!dataUrl) {
      dataUrl = await readFileAsDataURL(file);
    }

    targetDs.reportMeta.photos[slotKey] = dataUrl;
    if (!targetDs.reportMeta.photosMeta[slotKey]) {
      targetDs.reportMeta.photosMeta[slotKey] = {
        scale: 1.0,
        fit: 'cover',
        posX: 0,
        posY: 0
      };
    }
    assignedSummary.push(`${slotLabels[slotKey]}: ${file.name}`);
  }

  await DB.save(targetDs);

  // 대상 보고서 데이터셋 활성화 및 UI 연동
  AppState.selectedReportDsId = targetDs.id;
  const selectReportEl = document.getElementById('selectReportAddress');
  if (selectReportEl) {
    selectReportEl.value = targetDs.id;
  }

  // 3번 보고서 화면이 열려있거나 열릴 때 즉시 반영
  if (AppState.activeCategory === 'report') {
    renderReportSheet();
  }

  // 4번 보관함에도 해당 사진 파일들을 자동 저장 (01번 하위 지점 폴더 또는 02번 사진폴더)
  if (window.ArchiveManager && typeof window.ArchiveManager.autoSavePhotosToFolders === 'function') {
    window.ArchiveManager.autoSavePhotosToFolders(sortedFiles, targetDs.name).catch(e => console.warn('사진 보관함 자동저장 경고:', e));
  }

  showToast(`📷 [${targetDs.name}] 보고서에 사진 자동 등록 완료!\n${assignedSummary.join(' · ')}`, 'success');
}

/**
 * File 객체를 Base64 DataURL로 변환
 */
function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    if (file.directDataUrl) return resolve(file.directDataUrl);
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target.result);
    reader.onerror = (e) => reject(e);
    reader.readAsDataURL(file);
  });
}

/**
 * 수압계 엑셀/CSV 데이터 구조 및 기종 자동 판별
 * - 최신형 수압계 (Model 1): B열(1) 수압, E열(4) 데이터등록일 (순번, 수압, 유량, 배터리, 등록일)
 * - 2종 수압계 (Model 2): B열(1) 일자, C열(2) 수압계 (dataSeq, 일자, 수압계)
 * - 3종 / 기타 수압계: 헤더 및 데이터 행 정밀 분석으로 자동 탐지
 */
function detectGaugeFormat(rawRows) {
  if (!rawRows || rawRows.length === 0) {
    return {
      type: 'type1',
      typeName: '최신형 수압계 (B:수압 / E:등록일)',
      colDate: 4,
      colPressure: 1
    };
  }

  // 1. 헤더 행(row 0) 키워드 정밀 분석
  const header = Array.isArray(rawRows[0]) ? rawRows[0] : [];
  const headerTexts = header.map(c => (c !== null && c !== undefined) ? String(c).toLowerCase().trim() : '');

  // 명시적 2종 수압계 헤더 패턴 체크:
  // e.g. B열(idx 1)이 '일자', C열(idx 2)이 '수압계' 또는 '수압'
  const isType2Header = (
    headerTexts.length >= 3 &&
    (headerTexts[1].includes('일자') || headerTexts[1].includes('일시') || headerTexts[1].includes('date') || headerTexts[1].includes('시간') || headerTexts[1].includes('날짜')) &&
    (headerTexts[2].includes('수압') || headerTexts[2].includes('수압계') || headerTexts[2].includes('압력') || headerTexts[2].includes('pressure'))
  );

  // 명시적 최신형(1종) 수압계 헤더 패턴 체크:
  // e.g. B열(idx 1)이 '수압', E열(idx 4)이 '등록일' 또는 '일시'
  const isType1Header = (
    headerTexts.length >= 5 &&
    (headerTexts[1].includes('수압') || headerTexts[1].includes('압력') || headerTexts[1].includes('kgf') || headerTexts[1].includes('pressure')) &&
    (headerTexts[4].includes('등록일') || headerTexts[4].includes('일시') || headerTexts[4].includes('시간') || headerTexts[4].includes('date') || headerTexts[4].includes('일자'))
  );

  if (isType2Header) {
    return {
      type: 'type2',
      typeName: '2종 수압계 (B:일자 / C:수압)',
      colDate: 1, // B열
      colPressure: 2 // C열
    };
  }

  if (isType1Header) {
    return {
      type: 'type1',
      typeName: '최신형 수압계 (B:수압 / E:등록일)',
      colDate: 4, // E열
      colPressure: 1 // B열
    };
  }

  let colDate = -1;
  let colPressure = -1;

  // 일반 헤더 키워드 검색
  headerTexts.forEach((text, idx) => {
    if (!text) return;
    if (text.includes('등록일') || text.includes('일자') || text.includes('일시') || text.includes('시간') || 
        text.includes('날짜') || text.includes('date') || text.includes('time') || text.includes('timestamp') || text.includes('측정')) {
      if (colDate === -1) colDate = idx;
    }
    if (text.includes('수압계') || text.includes('수압') || text.includes('압력') || 
        text.includes('pressure') || text.includes('kgf') || text.includes('bar') || text.includes('mpa')) {
      if (colPressure === -1) colPressure = idx;
    }
  });

  // 2. 만약 헤더에서 둘 다 찾지 못했거나 헤더가 없는 경우: 데이터 행 샘플링 (1행 ~ 30행)
  if (colDate === -1 || colPressure === -1 || colDate === colPressure) {
    const sampleLimit = Math.min(rawRows.length, 30);
    const dateScores = {};
    const pressureScores = {};

    for (let r = 0; r < sampleLimit; r++) {
      const row = rawRows[r];
      if (!Array.isArray(row)) continue;

      for (let c = 0; c < row.length; c++) {
        const val = row[c];
        if (val === null || val === undefined || val === '') continue;

        // 날짜 검사
        const parsedD = parseDateTime(val);
        if (parsedD && !isNaN(parsedD.getTime())) {
          const year = parsedD.getFullYear();
          if (year >= 2000 && year <= 2050) {
            dateScores[c] = (dateScores[c] || 0) + 1;
          }
        }

        // 수압 수치 검사 (0 ~ 30 사이의 숫자)
        let num = NaN;
        if (typeof val === 'number') num = val;
        else if (typeof val === 'string') num = parseFloat(val.replace(/[^0-9.-]/g, ''));

        if (!isNaN(num) && num >= 0 && num <= 30) {
          pressureScores[c] = (pressureScores[c] || 0) + 1;
        }
      }
    }

    // 가장 점수가 높은 날짜 열
    let bestDateCol = -1;
    let maxDateScore = 0;
    Object.keys(dateScores).forEach(c => {
      const col = parseInt(c, 10);
      if (dateScores[col] > maxDateScore) {
        maxDateScore = dateScores[col];
        bestDateCol = col;
      }
    });

    // 가장 점수가 높은 수압 열 (날짜 열 제외)
    let bestPressureCol = -1;
    let maxPressureScore = 0;
    Object.keys(pressureScores).forEach(c => {
      const col = parseInt(c, 10);
      if (col !== bestDateCol && pressureScores[col] > maxPressureScore) {
        maxPressureScore = pressureScores[col];
        bestPressureCol = col;
      }
    });

    if (bestDateCol !== -1) colDate = bestDateCol;
    if (bestPressureCol !== -1) colPressure = bestPressureCol;
  }

  // 3. 최종 판별 및 기종 분류
  const colToLetter = (idx) => String.fromCharCode(65 + idx);
  if (colDate === 1 && colPressure === 2) {
    return {
      type: 'type2',
      typeName: '2종 수압계 (B:일자 / C:수압)',
      colDate: 1,
      colPressure: 2
    };
  } else if (colDate === 4 && colPressure === 1) {
    return {
      type: 'type1',
      typeName: '최신형 수압계 (B:수압 / E:등록일)',
      colDate: 4,
      colPressure: 1
    };
  } else if (colDate !== -1 && colPressure !== -1) {
    return {
      type: 'type3',
      typeName: `기타/3종 수압계 (${colToLetter(colPressure)}:수압 / ${colToLetter(colDate)}:일자)`,
      colDate: colDate,
      colPressure: colPressure
    };
  }

  // 기본값 폴백 (최신형 수압계)
  return {
    type: 'type1',
    typeName: '최신형 수압계 (기본값 B:수압 / E:등록일)',
    colDate: 4,
    colPressure: 1
  };
}

/**
 * [김해 관망관리 반영 2026-12-12] 엑셀/CSV 첫 시트를 행 배열로 읽기.
 * CSV 는 SheetJS 0.18.5 가 날짜 글자를 한국 시간(UTC+9)에서 9시간 앞당겨 읽으므로
 * (예: 2026-09-28 01:05 → 09-27 16:05) 글자 그대로 읽고 숫자 모양만 숫자로 바꿈.
 * 날짜 글자는 parseDateTime 이 현지 시각 그대로 읽음. 엑셀(.xlsx/.xls)은 원래 방식 그대로.
 */
function readSheetRows(u8, fileName) {
  const isCsv = /\.(csv|txt)$/i.test(fileName || '');
  const wb = XLSX.read(u8, isCsv ? { type: 'array', raw: true }
    : { type: 'array', cellDates: true, dateNF: 'yyyy-mm-dd hh:mm:ss' });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: null });
  if (isCsv) {
    const NUM_RE = /^-?\d+(\.\d+)?$/;
    rows.forEach(row => {
      if (!Array.isArray(row)) return;
      for (let i = 0; i < row.length; i++) {
        const v = row[i];
        if (typeof v === 'string' && NUM_RE.test(v.trim())) row[i] = Number(v.trim());
      }
    });
  }
  return rows;
}

function processSingleFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target.result);
        const rawRows = readSheetRows(data, file.name);

        if (!rawRows || rawRows.length === 0) {
          return reject(new Error('시트에 데이터가 없습니다.'));
        }

        // 파일명에서 확장자를 제거하여 '주소'로 사용
        const addressName = file.name.replace(/\.[^/.]+$/, '').trim();

        // 수압계 기종 및 열 매핑 결정
        let colPressure = 1;
        let colDate = 4;
        let gaugeType = 'type1';
        let gaugeTypeName = '최신형 수압계 (B:수압 / E:등록일)';

        if (AppState.gaugeDetectionMode === 'auto') {
          const det = detectGaugeFormat(rawRows);
          colPressure = det.colPressure;
          colDate = det.colDate;
          gaugeType = det.type;
          gaugeTypeName = det.typeName;
        } else if (AppState.gaugeDetectionMode === 'type1') {
          colPressure = 1;
          colDate = 4;
          gaugeType = 'type1';
          gaugeTypeName = '최신형 수압계 (B:수압 / E:등록일)';
        } else if (AppState.gaugeDetectionMode === 'type2') {
          colPressure = 2;
          colDate = 1;
          gaugeType = 'type2';
          gaugeTypeName = '2종 수압계 (B:일자 / C:수압)';
        } else {
          colPressure = AppState.defaultColPressure;
          colDate = AppState.defaultColDate;
          gaugeType = 'custom';
          const colToLetter = (idx) => String.fromCharCode(65 + idx);
          gaugeTypeName = `직접지정 (${colToLetter(colPressure)}:수압 / ${colToLetter(colDate)}:일자)`;
        }

        const colorIndex = AppState.datasets.length % COLOR_PALETTE.length;
        const newDataset = {
          id: 'ds_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
          name: addressName,
          rawRows: rawRows,
          gaugeType: gaugeType,
          gaugeTypeName: gaugeTypeName,
          columnPressureIdx: colPressure,
          columnDateIdx: colDate,
          selected: true,
          elevation: 20.0,
          customMaxP: null,
          customMinP: null,
          color: COLOR_PALETTE[colorIndex],
          reportMeta: {
            branchCode: addressName,
            location: addressName,
            elevation: 20.0,
            photos: {},
            photosMeta: {}
          },
          createdAt: new Date().toISOString()
        };

        AppState.datasets.push(newDataset);
        AppState.selectedReportDsId = newDataset.id;
        DB.save(newDataset);

        // 01번 원시자료 보관함 폴더에 addressName 하위 폴더 자동 생성 및 엑셀 파일 저장
        if (window.ArchiveManager && typeof window.ArchiveManager.autoSaveExcelToSubFolder === 'function') {
          window.ArchiveManager.autoSaveExcelToSubFolder(file, addressName, rawRows, gaugeType, gaugeTypeName)
            .then(res => {
              if (res && res.folder) {
                showToast(`📁 01번 원시자료에 [${addressName}] 폴더가 자동 생성되어 엑셀이 저장되었습니다!`, 'success');
              }
            })
            .catch(archErr => console.warn('보관함 자동저장 중 오류:', archErr));
        }

        resolve(gaugeTypeName);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

/* ========================================================
   4. 초 단위 절사, 1분/5분 집계 및 결측치 연속 보간 로직
   ======================================================== */
function recalculateAllDatasets() {
  for (const ds of AppState.datasets) {
    ds.processedData = calculateDatasetTimeline(ds, AppState.intervalMinutes, AppState.fillGaps);
  }

  // 전체 기간 윈도우 계산
  calculateGlobalMinMaxTime();
}

/**
 * 특정 데이터셋을 1분 또는 5분 단위로 절사하고 누락된 시간을 앞/뒤 수압으로 연속 채움
 */
function calculateDatasetTimeline(dataset, intervalMinutes, fillGaps) {
  const rows = dataset.rawRows;
  if (!rows || rows.length === 0) return [];

  const intervalMs = intervalMinutes * 60 * 1000;
  const validEntries = [];

  // 1. 행 파싱
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;

    const rawPressure = row[dataset.columnPressureIdx];
    const rawDate = row[dataset.columnDateIdx];
    if (rawPressure === null || rawPressure === undefined || rawDate === null || rawDate === undefined) continue;

    let pNum = NaN;
    if (typeof rawPressure === 'number') pNum = rawPressure;
    else if (typeof rawPressure === 'string') pNum = parseFloat(rawPressure.replace(/[^0-9.-]/g, ''));
    if (isNaN(pNum)) continue;

    const parsedDate = parseDateTime(rawDate);
    if (!parsedDate || isNaN(parsedDate.getTime())) continue;

    validEntries.push({
      date: parsedDate,
      pressure: pNum
    });
  }

  // 1-1. 유효 데이터가 0건일 때 자동 기종 교차 보정 (Auto-Recovery Guard)
  if (validEntries.length === 0 && rows.length > 1) {
    let altP = -1, altD = -1, altType = '', altTypeName = '';
    if (dataset.columnDateIdx === 4 && dataset.columnPressureIdx === 1) {
      // 최신형으로 시도해서 0건이면 -> 2종 수압계(B:일자, C:수압)로 자동 복구
      altD = 1; altP = 2; altType = 'type2'; altTypeName = '2종 수압계 (B:일자 / C:수압)';
    } else if (dataset.columnDateIdx === 1 && dataset.columnPressureIdx === 2) {
      // 2종으로 시도해서 0건이면 -> 최신형(B:수압, E:등록일)으로 자동 복구
      altD = 4; altP = 1; altType = 'type1'; altTypeName = '최신형 수압계 (B:수압 / E:등록일)';
    } else {
      // 스마트 탐지 재시도
      const redet = detectGaugeFormat(rows);
      if (redet.colDate !== dataset.columnDateIdx || redet.colPressure !== dataset.columnPressureIdx) {
        altD = redet.colDate; altP = redet.colPressure; altType = redet.type; altTypeName = redet.typeName;
      }
    }

    if (altD !== -1 && altP !== -1) {
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (!row || row.length === 0) continue;
        const rawPressure = row[altP];
        const rawDate = row[altD];
        if (rawPressure === null || rawPressure === undefined || rawDate === null || rawDate === undefined) continue;

        let pNum = NaN;
        if (typeof rawPressure === 'number') pNum = rawPressure;
        else if (typeof rawPressure === 'string') pNum = parseFloat(rawPressure.replace(/[^0-9.-]/g, ''));
        if (isNaN(pNum)) continue;

        const parsedDate = parseDateTime(rawDate);
        if (!parsedDate || isNaN(parsedDate.getTime())) continue;

        validEntries.push({
          date: parsedDate,
          pressure: pNum
        });
      }

      if (validEntries.length > 0) {
        dataset.columnDateIdx = altD;
        dataset.columnPressureIdx = altP;
        dataset.gaugeType = altType;
        dataset.gaugeTypeName = altTypeName;
        DB.save(dataset);
      }
    }
  }

  if (validEntries.length === 0) return [];

  // 시간순 정렬
  validEntries.sort((a, b) => a.date - b.date);

  // 2. interval 단위로 버킷 그룹화 (초 단위 절사 및 버킷팅)
  const bucketMap = new Map(); // timestamp -> array of pressures
  for (const entry of validEntries) {
    const t = entry.date.getTime();
    // intervalMs 단위로 내림 (Floor)
    const bucketTime = Math.floor(t / intervalMs) * intervalMs;
    if (!bucketMap.has(bucketTime)) {
      bucketMap.set(bucketTime, []);
    }
    bucketMap.get(bucketTime).push(entry.pressure);
  }

  // 버킷별 집계 (평균값 계산)
  const aggregatedMap = new Map();
  bucketMap.forEach((pressures, time) => {
    let finalVal = 0;
    switch (AppState.aggregationMode) {
      case 'max': finalVal = Math.max(...pressures); break;
      case 'min': finalVal = Math.min(...pressures); break;
      case 'latest': finalVal = pressures[pressures.length - 1]; break;
      default: finalVal = pressures.reduce((s, v) => s + v, 0) / pressures.length;
    }
    aggregatedMap.set(time, {
      pressure: Number(finalVal.toFixed(2)),
      count: pressures.length
    });
  });

  // 3. 결측 분(Gaps) 자동 채우기
  // minTime부터 maxTime까지 intervalMs 단위로 1개도 빠짐없이 연속된 시계열 생성!
  const sortedTimes = Array.from(aggregatedMap.keys()).sort((a, b) => a - b);
  if (sortedTimes.length === 0) return [];

  const startTime = sortedTimes[0];
  const endTime = sortedTimes[sortedTimes.length - 1];

  let result = [];
  let lastKnownVal = aggregatedMap.get(startTime).pressure;
  let lastKnownDateStr = formatDateTime(new Date(startTime), false);
  let filledGapsCount = 0;

  for (let t = startTime; t <= endTime; t += intervalMs) {
    if (aggregatedMap.has(t)) {
      const data = aggregatedMap.get(t);
      lastKnownVal = data.pressure;
      lastKnownDateStr = formatDateTime(new Date(t), false);
      result.push({
        timestamp: t,
        dateStr: formatDateTime(new Date(t), false),
        pressure: data.pressure,
        rawPressure: data.pressure,          // 처음 엑셀파일 원본 실측값
        correctedPressure: data.pressure,    // 보정 수압 (정상이므로 동일)
        count: data.count,
        isFilled: false,
        statusText: '정상 계측',
        fillReason: '정상 측정값'
      });
    } else {
      // 없어진 시간(결측 분): 원본은 null(누락 단절), 보정은 앞선 시간의 수압으로 채움 (Forward-fill)
      filledGapsCount++;
      result.push({
        timestamp: t,
        dateStr: formatDateTime(new Date(t), false),
        pressure: lastKnownVal,
        rawPressure: null,                  // ★ 처음 엑셀 누락 수압: null (차트에서 선이 끊겨 결측 드러남)
        correctedPressure: lastKnownVal,    // ★ 보정해서 나오는 수압: 직전 수압으로 자동 보정
        count: 0,
        isFilled: true,
        statusText: '누락 보간',
        fillReason: `직전 계측(${lastKnownDateStr}: ${lastKnownVal.toFixed(2)} ${AppState.unit})으로 보간`
      });
    }
  }

  dataset.filledCount = filledGapsCount;
  dataset.missingStreaks = computeMissingStreaks(result);
  dataset.dataMap = new Map();
  for (let i = 0; i < result.length; i++) {
    dataset.dataMap.set(result[i].timestamp, result[i]);
  }
  return result;
}

/**
 * 연속된 누락(결측) 구간 계산
 */
function computeMissingStreaks(items) {
  const streaks = [];
  let cur = null;
  for (const item of items) {
    if (item.isFilled) {
      if (!cur) {
        cur = {
          start: item.dateStr,
          startTimestamp: item.timestamp,
          end: item.dateStr,
          endTimestamp: item.timestamp,
          count: 1,
          pressure: item.pressure,
          reason: item.fillReason || '직전 수압값 보간'
        };
      } else {
        cur.end = item.dateStr;
        cur.endTimestamp = item.timestamp;
        cur.count++;
      }
    } else {
      if (cur) {
        streaks.push(cur);
        cur = null;
      }
    }
  }
  if (cur) streaks.push(cur);
  return streaks;
}

/**
 * 모든 선택된 데이터셋의 전체 시작/종료 일시 범위 계산
 */
function calculateGlobalMinMaxTime() {
  let minT = Infinity;
  let maxT = -Infinity;

  AppState.datasets.filter(d => d.selected).forEach(ds => {
    if (ds.processedData && ds.processedData.length > 0) {
      const first = ds.processedData[0].timestamp;
      const last = ds.processedData[ds.processedData.length - 1].timestamp;
      if (first < minT) minT = first;
      if (last > maxT) maxT = last;
    }
  });

  if (minT !== Infinity && maxT !== -Infinity) {
    AppState.minTime = new Date(minT);
    AppState.maxTime = new Date(maxT);
    if (!AppState.viewStartTime || AppState.viewStartTime < AppState.minTime) {
      AppState.viewStartTime = new Date(AppState.minTime);
    }
    if (!AppState.viewEndTime || AppState.viewEndTime > AppState.maxTime) {
      AppState.viewEndTime = new Date(AppState.maxTime);
    }
  } else {
    AppState.minTime = null;
    AppState.maxTime = null;
    AppState.viewStartTime = null;
    AppState.viewEndTime = null;
  }
}

/* ========================================================
   5. 날짜 파싱 유틸리티
   ======================================================== */
function parseDateTime(val) {
  if (!val) return null;
  if (val instanceof Date) return val;

  // 엑셀 숫자 시리얼 넘버
  if (typeof val === 'number') {
    if (window.XLSX && XLSX.SSF && typeof XLSX.SSF.parse_date_code === 'function') {
      try {
        const code = XLSX.SSF.parse_date_code(val);
        if (code && code.y) {
          return new Date(code.y, code.m - 1, code.d, code.H || 0, code.M || 0, Math.round(code.S || 0));
        }
      } catch (err) {}
    }
    const msPerDay = 86400000;
    const dateMs = (val - 25569) * msPerDay;
    const d = new Date(dateMs);
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
  }

  if (typeof val === 'string') {
    const clean = val.trim();
    const match = clean.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/);
    if (match) {
      return new Date(
        parseInt(match[1], 10),
        parseInt(match[2], 10) - 1,
        parseInt(match[3], 10),
        parseInt(match[4], 10),
        parseInt(match[5], 10),
        match[6] ? parseInt(match[6], 10) : 0
      );
    }
    const numOnly = clean.replace(/[^0-9]/g, '');
    if (numOnly.length >= 12) {
      const year = parseInt(numOnly.substr(0, 4), 10);
      const month = parseInt(numOnly.substr(4, 2), 10) - 1;
      const day = parseInt(numOnly.substr(6, 2), 10);
      const hour = parseInt(numOnly.substr(8, 2), 10);
      const min = parseInt(numOnly.substr(10, 2), 10);
      const sec = numOnly.length >= 14 ? parseInt(numOnly.substr(12, 2), 10) : 0;
      return new Date(year, month, day, hour, min, sec);
    }
    const standardDate = new Date(clean);
    if (!isNaN(standardDate.getTime())) return standardDate;
  }
  return null;
}

function formatDateTime(d, includeSeconds = false) {
  if (!d) return '';
  const pad = n => String(n).padStart(2, '0');
  const year = d.getFullYear();
  const month = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  const hours = pad(d.getHours());
  const minutes = pad(d.getMinutes());
  if (includeSeconds) {
    return `${year}-${month}-${day} ${hours}:${minutes}:${pad(d.getSeconds())}`;
  }
  return `${year}-${month}-${day} ${hours}:${minutes}`;
}

function toInputDateTimeString(d) {
  if (!d) return '';
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/* ========================================================
   6. UI 렌더링 & 컴포넌트 업데이트
   ======================================================== */
function renderAll() {
  updateWorkspaceList();
  initDateInputs();
  updatePressureModeUI();
  updateGlobalStats();
  updateChart();
  renderHeadAnalysis();
  renderDataTable();
  renderReportSheet();
}

/**
 * 수두편차, 동수두, 손실수두 수리학적 지표 계산
 * (수압계 꺼짐 0값 배제 및 사용자 직접 입력 최대/최소수압 지원)
 * - 수두편차 = (최대수압 - 최소수압) * 10
 * - 동수두 = 수압계 표고(m) + (최고수압 * 10)
 * - 손실수두 = 정수장 표고(m) - 동수두
 */
function calculateHeadMetrics(dataset, plantElevation) {
  let rawMaxP = -Infinity;
  let rawMinP = Infinity;
  let validMinP = Infinity; // 0보다 큰 값 중 최저 실측값 (수압계 꺼짐으로 인한 0 배제)
  let hasZeroShutoff = false;

  if (dataset.processedData && dataset.processedData.length > 0) {
    for (const p of dataset.processedData) {
      if (p.pressure > rawMaxP) rawMaxP = p.pressure;
      if (p.pressure < rawMinP) rawMinP = p.pressure;
      if (p.pressure > 0.05 && p.pressure < validMinP) {
        validMinP = p.pressure;
      }
      if (p.pressure <= 0.05) {
        hasZeroShutoff = true;
      }
    }
  }

  const elev = dataset.elevation !== undefined ? Number(dataset.elevation) : 20.0;
  const pElev = Number(plantElevation);

  // 실측 감지 기본값
  const detectedMaxP = rawMaxP !== -Infinity ? rawMaxP : 0;
  // 수압계가 꺼져서 0이 나왔다면, 0을 제외한 유효 최저압력(validMinP)을 기본값으로 추천
  const detectedMinP = (validMinP !== Infinity) ? validMinP : (rawMinP !== Infinity ? rawMinP : 0);

  // 사용자가 수동으로 직접 적은 값이 있으면 그 값을 우선 사용!
  const isMaxCustomized = (dataset.customMaxP !== undefined && dataset.customMaxP !== null && !isNaN(dataset.customMaxP));
  const isMinCustomized = (dataset.customMinP !== undefined && dataset.customMinP !== null && !isNaN(dataset.customMinP));

  const effectiveMaxP = isMaxCustomized ? Number(dataset.customMaxP) : detectedMaxP;
  const effectiveMinP = isMinCustomized ? Number(dataset.customMinP) : detectedMinP;

  if (rawMaxP === -Infinity && !isMaxCustomized) {
    return {
      rawMaxP: null,
      rawMinP: null,
      validMinP: null,
      hasZeroShutoff: false,
      detectedMaxP: null,
      detectedMinP: null,
      isMaxCustomized: false,
      isMinCustomized: false,
      effectiveMaxP: 0,
      effectiveMinP: 0,
      elevation: elev,
      plantElevation: pElev,
      headDiff: null,
      dynHead: null,
      lossHead: null,
      headDiffText: '-',
      dynHeadText: '-',
      lossHeadText: '-',
      statusText: '데이터 없음',
      statusClass: 'badge-filled'
    };
  }

  // 사용자 요청 공식 산출:
  // 1. 수두편차 = (최대수압 - 최소수압) * 10
  const headDiff = (effectiveMaxP - effectiveMinP) * 10;
  // 2. 동수두 = 수압계 표고 + (최고수압 * 10)
  const dynHead = elev + (effectiveMaxP * 10);
  // 3. 손실수두 = 정수장 표고 - 동수두
  const lossHead = pElev - dynHead;

  // 수리학적 상태 평가
  let statusText = '정상 수리학적 상태';
  let statusClass = 'badge-normal';

  if (lossHead < 0) {
    statusText = '⚠️ 음의 손실 (정수장 역류 주의)';
    statusClass = 'badge-filled';
  } else if (lossHead > 40) {
    statusText = '🔻 손실 과대 (관로 저항 주의)';
    statusClass = 'badge-filled';
  } else if (headDiff > 25) {
    statusText = '↔️ 변동폭 과대 (수두편차 큼)';
    statusClass = 'badge-filled';
  }

  return {
    rawMaxP,
    rawMinP,
    validMinP: validMinP !== Infinity ? validMinP : null,
    hasZeroShutoff,
    detectedMaxP,
    detectedMinP,
    isMaxCustomized,
    isMinCustomized,
    effectiveMaxP,
    effectiveMinP,
    elevation: elev,
    plantElevation: pElev,
    headDiff,
    dynHead,
    lossHead,
    headDiffText: headDiff.toFixed(2),
    dynHeadText: dynHead.toFixed(2),
    lossHeadText: lossHead.toFixed(2),
    statusText,
    statusClass
  };
}

/**
 * 기준 정수장 표고 변경 적용
 */
function applyPlantElevation() {
  const input = document.getElementById('inputPlantElevation');
  if (!input) return;
  const val = parseFloat(input.value);
  if (!isNaN(val)) {
    AppState.plantElevation = val;
    localStorage.setItem('plantElevation', val);
    renderAll();
    showToast(`기준 정수장 표고가 ${val}m 로 적용되었습니다. (동수두/손실수두 재계산 완료)`, 'success');
  } else {
    showToast('올바른 표고 숫자(m)를 입력해주세요.', 'warning');
  }
}

/**
 * 수두 계산용 직접 입력 최대/최저수압 실측 감지값으로 복원
 */
function resetCustomHeadPressures(id) {
  const target = AppState.datasets.find(d => d.id === id);
  if (target) {
    target.customMaxP = null;
    target.customMinP = null;
    DB.save(target);
    renderAll();
    showToast(`[${target.name}]의 최대/최저수압을 실측 자동 감지값으로 복원했습니다.`, 'info');
  }
}

/**
 * 수리학적 수두 분석 자료 섹션 렌더링
 * (수두편차, 동수두, 손실수두 요약 지표 카드 및 종합 테이블)
 */
function renderHeadAnalysis() {
  const tbody = document.getElementById('headTableBody');
  const maxDynEl = document.getElementById('statHeadMaxDyn');
  const maxDynInfoEl = document.getElementById('statHeadMaxDynInfo');
  const maxLossEl = document.getElementById('statHeadMaxLoss');
  const maxLossInfoEl = document.getElementById('statHeadMaxLossInfo');
  const maxDiffEl = document.getElementById('statHeadMaxDiff');
  const maxDiffInfoEl = document.getElementById('statHeadMaxDiffInfo');
  const avgDynEl = document.getElementById('statHeadAvgDyn');
  const avgDynInfoEl = document.getElementById('statHeadAvgDynInfo');
  const plantElevInput = document.getElementById('inputPlantElevation');

  if (plantElevInput && document.activeElement !== plantElevInput) {
    plantElevInput.value = AppState.plantElevation;
  }

  if (!tbody) return;

  const allDatasets = AppState.datasets;
  if (allDatasets.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="11" style="text-align:center; padding:30px; color:var(--text-muted);">
          등록된 수압 데이터가 없습니다. 상단에서 엑셀 파일을 업로드하거나 [샘플 3개 주소 데이터]를 로드하세요.
        </td>
      </tr>
    `;
    if (maxDynEl) maxDynEl.textContent = '-';
    if (maxDynInfoEl) maxDynInfoEl.textContent = '발생 지점: -';
    if (maxLossEl) maxLossEl.textContent = '-';
    if (maxLossInfoEl) maxLossInfoEl.textContent = '최대 손실 지점: -';
    if (maxDiffEl) maxDiffEl.textContent = '-';
    if (maxDiffInfoEl) maxDiffInfoEl.textContent = '최대 변동 지점: -';
    if (avgDynEl) avgDynEl.textContent = '-';
    if (avgDynInfoEl) avgDynInfoEl.textContent = '선택된 수압계 기준';

    if (AppState.headChart) AppState.headChart.clear();
    renderHeadProfileDiagrams();
    return;
  }

  // KPI 요약 통계 계산 (활성화/선택된 수압 데이터 기준)
  const selectedDatasets = allDatasets.filter(ds => ds.selected);
  let peakDyn = -Infinity, peakDynName = '-';
  let peakLoss = -Infinity, peakLossName = '-';
  let peakDiff = -Infinity, peakDiffName = '-';
  let sumDyn = 0, countDyn = 0;

  selectedDatasets.forEach(ds => {
    const m = calculateHeadMetrics(ds, AppState.plantElevation);
    if (m.dynHead !== null) {
      sumDyn += m.dynHead;
      countDyn++;
      if (m.dynHead > peakDyn) {
        peakDyn = m.dynHead;
        peakDynName = ds.name;
      }
      if (m.lossHead > peakLoss) {
        peakLoss = m.lossHead;
        peakLossName = ds.name;
      }
      if (m.headDiff > peakDiff) {
        peakDiff = m.headDiff;
        peakDiffName = ds.name;
      }
    }
  });

  if (maxDynEl) maxDynEl.textContent = peakDyn !== -Infinity ? peakDyn.toFixed(2) : '-';
  if (maxDynInfoEl) maxDynInfoEl.textContent = peakDynName !== '-' ? `${peakDynName}` : '발생 지점: -';
  if (maxLossEl) maxLossEl.textContent = peakLoss !== -Infinity ? peakLoss.toFixed(2) : '-';
  if (maxLossInfoEl) maxLossInfoEl.textContent = peakLossName !== '-' ? `${peakLossName}` : '최대 손실 지점: -';
  if (maxDiffEl) maxDiffEl.textContent = peakDiff !== -Infinity ? peakDiff.toFixed(2) : '-';
  if (maxDiffInfoEl) maxDiffInfoEl.textContent = peakDiffName !== '-' ? `${peakDiffName}` : '최대 변동 지점: -';
  if (avgDynEl) avgDynEl.textContent = countDyn > 0 ? (sumDyn / countDyn).toFixed(2) : '-';
  if (avgDynInfoEl) avgDynInfoEl.textContent = `선택된 ${selectedDatasets.length}개 수압계 기준`;

  // 수두선 프로파일 비교 막대/선 차트 갱신
  updateHeadBarChart();

  // 🏛️ 정수장-동수두-수압 다이어그램 갱신 (사용자 요청 형태 그래픽)
  renderHeadProfileDiagrams();

  // 테이블 행 생성 (최대수압, 최저수압 직접 입력 칸 포함)
  let trHtml = '';
  allDatasets.forEach((ds, idx) => {
    const m = calculateHeadMetrics(ds, AppState.plantElevation);
    const isSelected = ds.selected;
    const rowClass = isSelected ? '' : 'style="opacity:0.65; background-color:#f8fafc;"';

    const maxBadge = m.isMaxCustomized
      ? `<span class="input-badge-note" style="color:#dc2626; font-weight:700;">✏️ 직접수정</span>`
      : `<span class="input-badge-note">실측자동(${m.detectedMaxP.toFixed(2)})</span>`;

    const minBadge = m.isMinCustomized
      ? `<span class="input-badge-note" style="color:#0284c7; font-weight:700;">✏️ 직접수정</span>`
      : (m.hasZeroShutoff
          ? `<span class="input-badge-note" style="color:#ea580c; font-weight:600;" title="수압계 꺼짐(0)이 감지되어 0을 제외한 실제 최저수압(${m.detectedMinP.toFixed(2)})을 기본 적용했습니다">💡 0제외실측(${m.detectedMinP.toFixed(2)})</span>`
          : `<span class="input-badge-note">실측자동(${m.detectedMinP.toFixed(2)})</span>`);

    trHtml += `
      <tr ${rowClass}>
        <td style="text-align:center;">
          <label class="switch-toggle" style="transform: scale(0.85);" title="클릭하여 [${ds.name}] 수압데이터 켜기/끄기">
            <input type="checkbox" class="head-table-toggle" data-id="${ds.id}" ${isSelected ? 'checked' : ''}>
            <span class="switch-slider"></span>
          </label>
        </td>
        <td style="text-align:center; font-weight:600; color:var(--text-muted);">${idx + 1}</td>
        <td>
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="display:inline-block; width:10px; height:10px; border-radius:50%; background-color:${ds.color};"></span>
            <strong style="color:var(--text-main); font-size:13px;">${ds.name}</strong>
            ${isSelected ? '' : '<span style="font-size:11px; color:#94a3b8;">(숨김)</span>'}
          </div>
        </td>

        <!-- 최대수압 직접 입력 칸 -->
        <td style="text-align:center; background-color:#fffafa;">
          <div style="display:inline-flex; flex-direction:column; align-items:center;">
            <input type="number" step="0.01" class="head-pressure-input max-p head-table-maxp" data-id="${ds.id}" value="${m.effectiveMaxP.toFixed(2)}" title="수두 계산에 사용할 최대수압을 직접 입력하세요">
            ${maxBadge}
          </div>
        </td>

        <!-- 최저수압 직접 입력 칸 -->
        <td style="text-align:center; background-color:#f0f9ff;">
          <div style="display:inline-flex; flex-direction:column; align-items:center;">
            <input type="number" step="0.01" class="head-pressure-input min-p head-table-minp" data-id="${ds.id}" value="${m.effectiveMinP.toFixed(2)}" title="수두 계산에 사용할 최저수압을 직접 입력하세요 (꺼짐으로 인한 0 제외)">
            ${minBadge}
          </div>
        </td>

        <!-- 수압계 설치 표고(m) 직접 입력 칸 -->
        <td style="text-align:center;">
          <div style="display:inline-flex; align-items:center; justify-content:center; gap:3px;">
            <input type="number" class="head-elev-input head-table-elev-input" data-id="${ds.id}" value="${m.elevation}" step="0.5" title="클릭하여 이 지점의 수압계 설치 표고(m)를 직접 수정하세요">
            <span style="font-size:11.5px; font-weight:600; color:var(--text-muted);">m</span>
          </div>
        </td>

        <!-- 수두편차 = (최대수압 - 최소수압) * 10 -->
        <td style="text-align:right; font-weight:700; color:#7e22ce; background-color:#faf5ff;">
          ${m.headDiffText} m
        </td>

        <!-- 동수두 = 수압계 표고 + (최고수압 * 10) -->
        <td style="text-align:right; font-weight:700; color:#1d4ed8; background-color:#eff6ff;">
          ${m.dynHeadText} m
        </td>

        <!-- 손실수두 = 정수장 표고 - 동수두 -->
        <td style="text-align:right; font-weight:700; color:#c2410c; background-color:#fff7ed;">
          ${m.lossHeadText} m
        </td>

        <td style="text-align:center;">
          <span class="badge-status ${m.statusClass}" style="font-size:11px; padding:3px 6px;">${m.statusText}</span>
        </td>

        <!-- 실측 복원 버튼 -->
        <td style="text-align:center;">
          <button type="button" class="btn-reset-head" onclick="resetCustomHeadPressures('${ds.id}')" title="직접 입력한 최대/최저수압을 취소하고 실측값으로 복원">
            🔄 실측
          </button>
        </td>
      </tr>
    `;
  });

  tbody.innerHTML = trHtml;

  // 테이블 내 최대수압 직접 입력 이벤트 바인딩
  tbody.querySelectorAll('.head-table-maxp').forEach(input => {
    input.addEventListener('change', (e) => {
      const id = e.target.dataset.id;
      const val = parseFloat(e.target.value);
      const target = AppState.datasets.find(d => d.id === id);
      if (target && !isNaN(val)) {
        target.customMaxP = val;
        DB.save(target);
        renderAll();
        showToast(`[${target.name}]의 수두 계산용 최대수압: ${val.toFixed(2)} kgf/cm² 로 즉시 계산되었습니다.`, 'success');
      }
    });
  });

  // 테이블 내 최저수압 직접 입력 이벤트 바인딩
  tbody.querySelectorAll('.head-table-minp').forEach(input => {
    input.addEventListener('change', (e) => {
      const id = e.target.dataset.id;
      const val = parseFloat(e.target.value);
      const target = AppState.datasets.find(d => d.id === id);
      if (target && !isNaN(val)) {
        target.customMinP = val;
        DB.save(target);
        renderAll();
        showToast(`[${target.name}]의 수두 계산용 최저수압: ${val.toFixed(2)} kgf/cm² 로 즉시 계산되었습니다.`, 'success');
      }
    });
  });

  // 테이블 내 수압데이터 ON/OFF 토글 이벤트 바인딩
  tbody.querySelectorAll('.head-table-toggle').forEach(toggle => {
    toggle.addEventListener('change', (e) => {
      const id = e.target.dataset.id;
      const target = AppState.datasets.find(d => d.id === id);
      if (target) {
        target.selected = e.target.checked;
        DB.save(target);
        calculateGlobalMinMaxTime();
        renderAll();
        showToast(`[${target.name}] 수압데이터를 ${target.selected ? '켰습니다 (차트 및 분석 표시)' : '껐습니다 (숨김)'}.`, 'info');
      }
    });
  });

  // 테이블 내 수압계 표고 변경 이벤트 바인딩
  tbody.querySelectorAll('.head-table-elev-input').forEach(input => {
    input.addEventListener('change', (e) => {
      const id = e.target.dataset.id;
      const val = parseFloat(e.target.value);
      const target = AppState.datasets.find(d => d.id === id);
      if (target && !isNaN(val)) {
        target.elevation = val;
        DB.save(target);
        renderAll();
        showToast(`[${target.name}] 수압계 설치 표고: ${val}m 로 저장되었습니다.`, 'success');
      }
    });
  });
}

/**
 * 수두선 프로파일 비교 차트 렌더링
 * (정수장 기준선 vs 각 지점 동수두 vs 지반 표고)
 */
function updateHeadBarChart() {
  const chartDom = document.getElementById('headBarChart');
  if (!chartDom) return;
  if (!AppState.headChart) {
    AppState.headChart = echarts.init(chartDom);
  }

  const selectedDatasets = AppState.datasets.filter(ds => ds.selected);
  if (selectedDatasets.length === 0) {
    AppState.headChart.clear();
    return;
  }

  const names = selectedDatasets.map(d => d.name);
  const elevData = [];
  const pressureHeadData = [];
  const dynHeadData = [];

  selectedDatasets.forEach(ds => {
    const m = calculateHeadMetrics(ds, AppState.plantElevation);
    const elev = m.elevation;
    const pHead = m.effectiveMaxP * 10;
    elevData.push(elev);
    pressureHeadData.push(Number(pHead.toFixed(2)));
    dynHeadData.push(Number(m.dynHead.toFixed(2)));
  });

  const option = {
    animation: true,
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      backgroundColor: 'rgba(15, 23, 42, 0.92)',
      borderColor: '#334155',
      borderWidth: 1,
      padding: [10, 14],
      textStyle: { color: '#f8fafc', fontSize: 12 },
      formatter: function(params) {
        const idx = params[0].dataIndex;
        const ds = selectedDatasets[idx];
        const m = calculateHeadMetrics(ds, AppState.plantElevation);
        return `
          <div style="font-weight:700;font-size:13.5px;margin-bottom:6px;border-bottom:1px solid rgba(255,255,255,0.2);padding-bottom:5px;display:flex;align-items:center;gap:6px;">
            <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${ds.color};"></span>
            📍 ${ds.name}
          </div>
          <div style="color:#94a3b8;margin-bottom:3px;">🏛️ 기준 정수장 표고: <strong style="color:#f8fafc;">${m.plantElevation.toFixed(2)} m</strong></div>
          <div style="color:#cbd5e1;margin-bottom:3px;">🏔️ 수압계 설치 표고(G.L): <strong style="color:#e2e8f0;">${m.elevation.toFixed(2)} m</strong></div>
          <div style="color:#38bdf8;margin-bottom:3px;">💧 최고수압 수두(×10): <strong style="color:#7dd3fc;">+${(m.effectiveMaxP * 10).toFixed(2)} m</strong> (수압 ${m.effectiveMaxP.toFixed(2)} kgf/cm²)</div>
          <div style="color:#818cf8;font-weight:700;margin-top:6px;padding-top:4px;border-top:1px dashed rgba(255,255,255,0.15);">⚡ 동수두 (G.L + 최고수압): <strong style="color:#a5b4fc;font-size:13px;">${m.dynHeadText} m</strong></div>
          <div style="color:#fb923c;font-weight:700;">📉 관로 손실수두 (정수장 - 동수두): <strong style="color:#fdba74;font-size:13px;">${m.lossHeadText} m</strong></div>
          <div style="color:#c084fc;font-weight:700;">↔️ 수두편차 ((최대 - 최소) × 10): <strong style="color:#e9d5ff;">${m.headDiffText} m</strong></div>
        `;
      }
    },
    legend: {
      data: ['수압계 설치 표고(m)', '최고수압 수두(m)', '동수두(m)', '기준 정수장 표고(m)'],
      top: 4,
      textStyle: { fontSize: 12, color: '#334155', fontWeight: 600 }
    },
    grid: {
      left: '4%',
      right: '4%',
      top: '46px',
      bottom: '30px',
      containLabel: true
    },
    xAxis: {
      type: 'category',
      data: names,
      axisLabel: {
        interval: 0,
        formatter: (val) => val.length > 10 ? val.substr(0, 10) + '...' : val,
        color: '#475569',
        fontSize: 11,
        fontWeight: 600
      },
      axisLine: { lineStyle: { color: '#cbd5e1' } }
    },
    yAxis: {
      type: 'value',
      name: '수두 높이 (EL. m)',
      nameTextStyle: { color: '#1e293b', fontWeight: 700, fontSize: 12 },
      splitLine: { lineStyle: { type: 'dashed', color: '#e2e8f0' } }
    },
    series: [
      {
        name: '수압계 설치 표고(m)',
        type: 'bar',
        stack: 'totalHead',
        data: elevData,
        itemStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: '#64748b' },
            { offset: 1, color: '#334155' }
          ]),
          borderRadius: [0, 0, 4, 4]
        },
        barWidth: 34
      },
      {
        name: '최고수압 수두(m)',
        type: 'bar',
        stack: 'totalHead',
        data: pressureHeadData,
        itemStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: '#38bdf8' },
            { offset: 1, color: '#0284c7' }
          ]),
          borderRadius: [4, 4, 0, 0]
        }
      },
      {
        name: '동수두(m)',
        type: 'line',
        data: dynHeadData,
        itemStyle: { color: '#6366f1' },
        lineStyle: {
          width: 3.5,
          color: '#6366f1',
          shadowColor: 'rgba(99, 102, 241, 0.4)',
          shadowBlur: 6
        },
        symbol: 'circle',
        symbolSize: 9,
        label: {
          show: true,
          position: 'top',
          distance: 7,
          formatter: (p) => `${p.value}m`,
          fontWeight: 'bold',
          color: '#4338ca',
          backgroundColor: '#eef2ff',
          borderColor: '#c7d2fe',
          borderWidth: 1,
          borderRadius: 4,
          padding: [2, 6],
          fontSize: 11
        },
        markLine: {
          data: [
            {
              yAxis: AppState.plantElevation,
              name: '정수장 표고',
              lineStyle: { color: '#ea580c', width: 2.2, type: 'dashed' },
              label: {
                formatter: `🏛️ 기준 정수장 표고: ${AppState.plantElevation}m`,
                position: 'end',
                color: '#c2410c',
                fontWeight: 'bold',
                backgroundColor: '#fff7ed',
                borderColor: '#fed7aa',
                borderWidth: 1,
                borderRadius: 4,
                padding: [3, 8],
                fontSize: 11.5
              }
            }
          ],
          symbol: ['none', 'none']
        }
      }
    ]
  };

  AppState.headChart.setOption(option, true);
}

/* ========================================================
   수리학적 정수장-동수두-수압 다이어그램 렌더러
   (사용자 요청: 103 정수장 레벨, G.L + 수압 막대, 2.7 최저 ~ 6.7 최고 수압 바, 1.5 ~ 4.5 적정수압선)
   ======================================================== */

/**
 * 정수장-동수두-수압 다이어그램 컨테이너 렌더링
 */
function renderHeadProfileDiagrams() {
  const container = document.getElementById('headDiagramContainer');
  const selAddr = document.getElementById('selectDiagramAddress');
  const btnSingle = document.getElementById('btnDiagramSingleView');
  const btnAll = document.getElementById('btnDiagramAllView');

  if (!container) return;

  const allDatasets = AppState.datasets;
  if (!allDatasets || allDatasets.length === 0) {
    container.innerHTML = `
      <div style="text-align:center; padding:50px 20px; color:var(--text-muted);">
        <div style="font-size:36px; margin-bottom:10px;">🏛️</div>
        <div style="font-weight:600; font-size:15px; color:#334155;">등록된 수압 데이터가 없습니다.</div>
        <div style="font-size:12.5px; margin-top:4px;">상단에서 엑셀 파일을 업로드하거나 [샘플 3개 주소 데이터]를 로드하시면 다이어그램이 자동 생성됩니다.</div>
      </div>
    `;
    if (selAddr) selAddr.style.display = 'none';
    return;
  }

  // 모드 탭 상태 업데이트
  if (btnSingle && btnAll) {
    if (AppState.headDiagramMode === 'single') {
      btnSingle.classList.add('active');
      btnAll.classList.remove('active');
      if (selAddr) selAddr.style.display = 'inline-block';
    } else {
      btnAll.classList.add('active');
      btnSingle.classList.remove('active');
      if (selAddr) selAddr.style.display = 'none';
    }
  }

  // 주소 셀렉트박스 옵션 채우기
  if (selAddr) {
    selAddr.innerHTML = allDatasets.map(ds => `
      <option value="${ds.id}" ${ds.id === AppState.selectedDiagramDsId ? 'selected' : ''}>
        📍 ${ds.name}
      </option>
    `).join('');

    // 현재 선택된 ID가 유효한지 검증
    if (!AppState.selectedDiagramDsId || !allDatasets.some(d => d.id === AppState.selectedDiagramDsId)) {
      AppState.selectedDiagramDsId = allDatasets[0].id;
      selAddr.value = AppState.selectedDiagramDsId;
    }
  }

  if (AppState.headDiagramMode === 'single') {
    // 1) 단일 지점 상세 보기 모드
    const targetDs = allDatasets.find(d => d.id === AppState.selectedDiagramDsId) || allDatasets[0];
    const m = calculateHeadMetrics(targetDs, AppState.plantElevation);

    // 적정 수압 기준(1.5 ~ 4.5) 대비 상태 진단
    let statusBadge = '<span class="diagram-stat-badge safe">✅ 정상 적정 수압 (1.5 ~ 4.5 kgf/cm²)</span>';
    if (m.effectiveMaxP > 4.5 && m.effectiveMinP < 1.5) {
      statusBadge = '<span class="diagram-stat-badge high">⚠️ 변동 과대 (고압/저압 동시 주의)</span>';
    } else if (m.effectiveMaxP > 4.5) {
      statusBadge = '<span class="diagram-stat-badge high">⚠️ 고압 주의 (4.5 초과: 감압 검토)</span>';
    } else if (m.effectiveMinP < 1.5) {
      statusBadge = '<span class="diagram-stat-badge low">⚠️ 저압 주의 (1.5 미만: 출수 불량 주의)</span>';
    }

    const svgHtml = generateHeadDiagramSvg(targetDs, AppState.plantElevation, 270, 390);

    container.innerHTML = `
      <div class="head-diagram-single-wrapper">
        <div class="head-diagram-svg-wrap" id="headDiagramCaptureArea">
          <div style="font-weight:700; font-size:14px; color:#1e293b; margin-bottom:10px; display:flex; align-items:center; gap:8px;">
            <span style="display:inline-block; width:12px; height:12px; border-radius:50%; background-color:${targetDs.color}; box-shadow:0 0 0 2px rgba(0,0,0,0.1);"></span>
            <span>📍 ${targetDs.name}</span>
            <span class="badge-tag" style="background:#eff6ff; color:#1d4ed8; font-size:11px; padding:2px 6px;">상세 프로파일</span>
          </div>
          ${svgHtml}
        </div>

        <div class="head-diagram-detail-panel">
          <div class="diagram-detail-title">
            <span>📊</span> 수리학적 수두 & 수압 상세 지표
          </div>
          <div class="diagram-stat-row">
            <span class="label">🏛️ 기준 정수장 레벨</span>
            <span class="val" style="color:#1e40af; font-size:14px; font-weight:800;">${m.plantElevation.toFixed(1)} m</span>
          </div>
          <div class="diagram-stat-row">
            <span class="label">🏔️ 수압계 설치 표고 (G.L)</span>
            <span class="val" style="color:#475569; font-size:14px;">${m.elevation.toFixed(1)} m</span>
          </div>
          <div class="diagram-stat-row">
            <span class="label">🔺 최고 수압 (Peak)</span>
            <span class="val" style="color:#dc2626;">${m.effectiveMaxP.toFixed(2)} kgf/cm² <small style="color:#ef4444; font-weight:600;">(+${(m.effectiveMaxP * 10).toFixed(1)}m 수두)</small></span>
          </div>
          <div class="diagram-stat-row">
            <span class="label">🔻 최저 수압 (Lowest)</span>
            <span class="val" style="color:#0284c7;">${m.effectiveMinP.toFixed(2)} kgf/cm² <small style="color:#0369a1; font-weight:600;">(+${(m.effectiveMinP * 10).toFixed(1)}m 수두)</small></span>
          </div>
          <div class="diagram-stat-row" style="background:#eff6ff; margin:6px 0; padding:9px 8px; border-radius:6px; border:1px solid #bfdbfe;">
            <span class="label" style="font-weight:700; color:#1d4ed8;">⚡ 최종 동수두 (G.L + 최고수압×10)</span>
            <span class="val" style="color:#1d4ed8; font-size:15px; font-weight:800;">${m.dynHeadText} m</span>
          </div>
          <div class="diagram-stat-row" style="background:#fff7ed; margin:6px 0; padding:9px 8px; border-radius:6px; border:1px solid #fed7aa;">
            <span class="label" style="font-weight:700; color:#c2410c;">📉 관로 손실수두 (정수장 - 동수두)</span>
            <span class="val" style="color:#ea580c; font-size:15px; font-weight:800;">${m.lossHeadText} m</span>
          </div>
          <div class="diagram-stat-row" style="background:#faf5ff; margin:6px 0; padding:9px 8px; border-radius:6px; border:1px solid #e9d5ff;">
            <span class="label" style="font-weight:700; color:#7e22ce;">↔️ 수두편차 ((최대 - 최소) × 10)</span>
            <span class="val" style="color:#8b5cf6; font-size:15px; font-weight:800;">${m.headDiffText} m</span>
          </div>
          <div class="diagram-stat-row" style="margin-top:10px; padding-top:10px; border-top:1px solid #e2e8f0;">
            <span class="label">⚖️ 적정 수압 기준(1.5 ~ 4.5) 상태</span>
            <span class="val">${statusBadge}</span>
          </div>
        </div>
      </div>
    `;
  } else {
    // 2) 전체 지점 나란히 비교 모드
    let gridHtml = '<div class="head-diagram-grid" id="headDiagramCaptureArea">';
    allDatasets.forEach(ds => {
      const m = calculateHeadMetrics(ds, AppState.plantElevation);
      const svgHtml = generateHeadDiagramSvg(ds, AppState.plantElevation, 220, 340);
      gridHtml += `
        <div class="head-diagram-grid-item">
          <div class="head-diagram-item-name" title="${ds.name}">
            <span style="display:inline-block; width:9px; height:9px; border-radius:50%; background-color:${ds.color}; vertical-align:middle; margin-right:4px;"></span>
            ${ds.name}
          </div>
          ${svgHtml}
          <div style="margin-top:8px; font-size:11px; text-align:center; color:#64748b; line-height:1.5; background:#f8fafc; padding:6px 8px; border-radius:6px; width:100%;">
            동수두: <strong style="color:#2563eb;">${m.dynHeadText}m</strong> | 손실: <strong style="color:#ea580c;">${m.lossHeadText}m</strong><br>
            수압범위: <strong style="color:#1e293b;">${m.effectiveMinP.toFixed(1)} ~ ${m.effectiveMaxP.toFixed(1)} kgf/cm²</strong>
          </div>
        </div>
      `;
    });
    gridHtml += '</div>';
    container.innerHTML = gridHtml;
  }
}

/**
 * 정수장-동수두-수압 다이어그램 SVG 문자열 생성
 * (사용자 요청: 수리학적 수두 프로파일을 직관적인 컬러 및 모던 엔지니어링 그래픽으로 업그레이드)
 */
function generateHeadDiagramSvg(dataset, plantElevation, width = 250, height = 380) {
  const m = calculateHeadMetrics(dataset, plantElevation);
  const elev = m.elevation;         // 지반고 G.L (m)
  const maxP = m.effectiveMaxP;     // 최고수압 (kgf/cm²)
  const minP = m.effectiveMinP;     // 최저수압 (kgf/cm²)
  const dynHead = m.dynHead;         // 동수두 (m) = elev + maxP * 10
  const lossHead = m.lossHead;       // 손실수두 (m) = plantElevation - dynHead
  const headDiff = m.headDiff;       // 수두편차 (m) = (maxP - minP) * 10
  const minDynHead = elev + minP * 10; // 최저수압 동수두 (m)

  // 고유 ID 접두사 (SVG defs 그라디언트 ID 충돌 방지)
  const uid = 'diag_' + (dataset.id ? String(dataset.id).replace(/[^a-zA-Z0-9_-]/g, '_') : Math.random().toString(36).substr(2, 6));

  // 크기 및 패딩 설정
  const isCompact = width < 240;
  const padTop = isCompact ? 46 : 52;
  const padBottom = isCompact ? 32 : 36;
  const padLeft = isCompact ? 28 : 34;
  const padRight = isCompact ? 8 : 12;

  const drawH = height - padTop - padBottom;
  const yZero = height - padBottom; // EL. 0m 고도의 Y 좌표

  // 전체 수두 스케일 상한 (정수장 표고, 동수두, 적정 상한고 중 최대값 기준 12% 여유)
  const maxHead = Math.max(plantElevation, dynHead, elev + 45, 60) * 1.12;

  // 수두 높이 h(m) -> SVG Y 좌표 변환 함수
  const getY = (h) => yZero - (Math.max(0, h) / maxHead) * drawH;

  // 배경 격자선 및 Y축 눈금자 (10m 또는 20m 단위)
  let gridLinesHtml = '';
  let rulerTicksHtml = '';
  const rulerStep = maxHead > 140 ? 20 : 10;
  for (let gh = rulerStep; gh <= maxHead; gh += rulerStep) {
    const gy = getY(gh);
    gridLinesHtml += `<line x1="${padLeft}" y1="${gy.toFixed(1)}" x2="${(width - padRight).toFixed(1)}" y2="${gy.toFixed(1)}" stroke="#e2e8f0" stroke-width="1" stroke-dasharray="2,2"/>`;
    if (gh % (rulerStep * 2) === 0 || gh === 0) {
      rulerTicksHtml += `
        <line x1="${padLeft - 3}" y1="${gy.toFixed(1)}" x2="${padLeft}" y2="${gy.toFixed(1)}" stroke="#94a3b8" stroke-width="1.2"/>
        <text x="${padLeft - 5}" y="${(gy + 3.5).toFixed(1)}" fill="#94a3b8" font-size="${isCompact ? 9 : 10}" font-weight="600" text-anchor="end">${gh}</text>
      `;
    }
  }

  // 주요 기준점 Y좌표 계산
  const yPlant = getY(plantElevation);  // 정수장 레벨
  const yDynTop = getY(dynHead);         // 동수두 (G.L + 최고수압*10)
  const yGlTop = getY(elev);             // 지반고 (G.L)
  const yMinDyn = getY(minDynHead);      // 최저수압 수두
  const yStdHigh = getY(elev + 45);      // 적정 수압 상한 4.5 kgf/cm² (= 45m)
  const yStdLow = getY(elev + 15);       // 적정 수압 하한 1.5 kgf/cm² (= 15m)

  // --- 좌측 기둥 (동수두 타워: G.L + 수압) 레이아웃 ---
  const wColL = isCompact ? 54 : 64;
  const xColL = padLeft + (isCompact ? 6 : 10);
  const cxColL = xColL + wColL / 2;

  // 1) G.L (지반고) 막대 높이
  const hGl = Math.max(3, yZero - yGlTop);
  // 2) 수압 수두 막대 높이
  const hPress = Math.max(3, yGlTop - yDynTop);

  // --- 우측 기둥 (수압 계측 범위 & 적정 대역) 레이아웃 ---
  const wColR = isCompact ? 24 : 28;
  const xColR = width - padRight - wColR - (isCompact ? 28 : 34);
  const cxColR = xColR + wColR / 2;

  // 수압 바 상하 좌표
  const barTop = Math.min(yDynTop, yMinDyn);
  const barH = Math.max(6, Math.abs(yMinDyn - yDynTop));

  // 적정 수압 안전 대역 (1.5 ~ 4.5) 영역
  const wSafe = wColR + (isCompact ? 16 : 22);
  const xSafe = cxColR - wSafe / 2;
  const hSafe = Math.max(4, Math.abs(yStdLow - yStdHigh));
  const topSafe = Math.min(yStdHigh, yStdLow);

  // 손실수두 표현 (정수장 레벨과 동수두 사이)
  let lossSectionHtml = '';
  if (lossHead >= 0.5) {
    const lossH = Math.max(4, yDynTop - yPlant);
    lossSectionHtml = `
      <!-- 손실수두 낙차 브래킷 및 앰버 밴드 -->
      <g>
        <rect x="${xColL + 2}" y="${yPlant.toFixed(1)}" width="${wColL - 4}" height="${lossH.toFixed(1)}" fill="url(#${uid}_lossBg)" stroke="#f97316" stroke-width="1.2" stroke-dasharray="3,2" rx="3">
          <title>손실수두(Loss Head): ${lossHead.toFixed(1)} m = 정수장(${plantElevation.toFixed(1)}m) - 동수두(${dynHead.toFixed(1)}m)</title>
        </rect>
        <rect x="${cxColL - (isCompact ? 30 : 36)}" y="${((yPlant + yDynTop) / 2 - 8.5).toFixed(1)}" width="${isCompact ? 60 : 72}" height="17" rx="8.5" fill="#fff7ed" stroke="#ea580c" stroke-width="1.2" filter="url(#${uid}_drop)"/>
        <text x="${cxColL}" y="${((yPlant + yDynTop) / 2 + 3.5).toFixed(1)}" fill="#c2410c" font-size="${isCompact ? 8.5 : 9.5}" font-weight="800" text-anchor="middle">📉 손실 ${lossHead.toFixed(1)}m</text>
      </g>
    `;
  } else if (lossHead <= -0.5) {
    // 가압 펌프 등으로 정수장보다 동수두가 높은 경우
    lossSectionHtml = `
      <g>
        <rect x="${cxColL - 32}" y="${(yDynTop - 18).toFixed(1)}" width="64" height="15" rx="7.5" fill="#faf5ff" stroke="#9333ea" stroke-width="1"/>
        <text x="${cxColL}" y="${(yDynTop - 7).toFixed(1)}" fill="#7e22ce" font-size="9" font-weight="700" text-anchor="middle">⚡ 가압 +${Math.abs(lossHead).toFixed(1)}m</text>
      </g>
    `;
  }

  // 수압 수두 텍스트 레이블 (높이에 따라 유연하게 렌더링)
  let pressTextHtml = '';
  if (hPress >= 36) {
    pressTextHtml = `
      <text x="${cxColL}" y="${(yDynTop + hPress / 2 - 4).toFixed(1)}" fill="#ffffff" font-size="${isCompact ? 10.5 : 12}" font-weight="800" text-anchor="middle" filter="url(#${uid}_textShadow)">수압수두</text>
      <text x="${cxColL}" y="${(yDynTop + hPress / 2 + 10).toFixed(1)}" fill="#e0f2fe" font-size="${isCompact ? 9.5 : 11}" font-weight="700" text-anchor="middle">+${(maxP * 10).toFixed(1)}m</text>
    `;
  } else if (hPress >= 18) {
    pressTextHtml = `
      <text x="${cxColL}" y="${(yDynTop + hPress / 2 + 4).toFixed(1)}" fill="#ffffff" font-size="10.5" font-weight="800" text-anchor="middle" filter="url(#${uid}_textShadow)">수압 +${(maxP * 10).toFixed(1)}m</text>
    `;
  }

  // 지반고 G.L 텍스트 레이블
  let glTextHtml = '';
  if (hGl >= 36) {
    glTextHtml = `
      <text x="${cxColL}" y="${(yGlTop + hGl / 2 - 4).toFixed(1)}" fill="#ffffff" font-size="${isCompact ? 10.5 : 12}" font-weight="800" text-anchor="middle" filter="url(#${uid}_textShadow)">G.L 지반고</text>
      <text x="${cxColL}" y="${(yGlTop + hGl / 2 + 10).toFixed(1)}" fill="#f1f5f9" font-size="${isCompact ? 9.5 : 11}" font-weight="700" text-anchor="middle">EL. ${elev.toFixed(1)}m</text>
    `;
  } else if (hGl >= 18) {
    glTextHtml = `
      <text x="${cxColL}" y="${(yGlTop + hGl / 2 + 4).toFixed(1)}" fill="#ffffff" font-size="10.5" font-weight="800" text-anchor="middle" filter="url(#${uid}_textShadow)">G.L ${elev.toFixed(1)}m</text>
    `;
  }

  // 수압 바 중앙 편차 텍스트
  let barDiffTextHtml = '';
  if (barH >= 24) {
    barDiffTextHtml = `
      <text x="${cxColR}" y="${(barTop + barH / 2 + 3.5).toFixed(1)}" fill="#ffffff" font-size="${isCompact ? 8.5 : 9.5}" font-weight="800" text-anchor="middle" filter="url(#${uid}_textShadow)">Δ${(maxP - minP).toFixed(1)}</text>
    `;
  }

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="user-select:none; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Pretendard', sans-serif;">
      <defs>
        <!-- 부드러운 드롭 섀도우 -->
        <filter id="${uid}_drop" x="-10%" y="-10%" width="120%" height="130%">
          <feDropShadow dx="0" dy="1.5" stdDeviation="1.5" flood-color="#0f172a" flood-opacity="0.12"/>
        </filter>
        <!-- 텍스트 가독성용 그림자 -->
        <filter id="${uid}_textShadow">
          <feDropShadow dx="0" dy="1" stdDeviation="0.8" flood-color="#000000" flood-opacity="0.35"/>
        </filter>
        <!-- 정수장 리저버 그라디언트 -->
        <linearGradient id="${uid}_plantGrad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#1e40af"/>
          <stop offset="100%" stop-color="#2563eb"/>
        </linearGradient>
        <!-- 손실수두 앰버 배경 그라디언트 -->
        <linearGradient id="${uid}_lossBg" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#fff7ed" stop-opacity="0.85"/>
          <stop offset="100%" stop-color="#ffedd5" stop-opacity="0.5"/>
        </linearGradient>
        <!-- 수압 수두 맑은 워터 블루 그라디언트 -->
        <linearGradient id="${uid}_pressGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#38bdf8"/>
          <stop offset="50%" stop-color="#0284c7"/>
          <stop offset="100%" stop-color="#0369a1"/>
        </linearGradient>
        <!-- G.L 지반고 모던 슬레이트 어스 그라디언트 -->
        <linearGradient id="${uid}_glGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#64748b"/>
          <stop offset="50%" stop-color="#475569"/>
          <stop offset="100%" stop-color="#334155"/>
        </linearGradient>
        <!-- 우측 수압 바 바이올렛-블루 그라디언트 -->
        <linearGradient id="${uid}_pressBarGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#6366f1"/>
          <stop offset="50%" stop-color="#3b82f6"/>
          <stop offset="100%" stop-color="#1d4ed8"/>
        </linearGradient>
        <!-- 적정 수압 안전 대역(1.5 ~ 4.5) 민트/에메랄드 그린 배경 그라디언트 -->
        <linearGradient id="${uid}_safeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#ecfdf5" stop-opacity="0.65"/>
          <stop offset="100%" stop-color="#d1fae5" stop-opacity="0.9"/>
        </linearGradient>
      </defs>

      <!-- 1. 배경 은은한 수평 격자선 및 Y축 눈금자 -->
      <g>
        ${gridLinesHtml}
        <line x1="${padLeft}" y1="${padTop - 10}" x2="${padLeft}" y2="${yZero}" stroke="#cbd5e1" stroke-width="1.2"/>
        ${rulerTicksHtml}
      </g>

      <!-- 2. 지반고(G.L) 수평 가이드선 -->
      <line x1="${xColL + wColL}" y1="${yGlTop.toFixed(1)}" x2="${xColR + wColR + (isCompact ? 16 : 22)}" y2="${yGlTop.toFixed(1)}" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="3,2"/>

      <!-- 3. 동수두(최고수압) 수평 가이드선 -->
      <line x1="${xColL + wColL}" y1="${yDynTop.toFixed(1)}" x2="${xColR}" y2="${yDynTop.toFixed(1)}" stroke="#0284c7" stroke-width="1.2" stroke-dasharray="2,2"/>

      <!-- 4. 좌측 기둥: 1) G.L (지반고/표고) -->
      <g>
        <rect x="${xColL}" y="${yGlTop.toFixed(1)}" width="${wColL}" height="${hGl.toFixed(1)}" fill="url(#${uid}_glGrad)" stroke="#334155" stroke-width="1" rx="4" filter="url(#${uid}_drop)">
          <title>G.L 지반고 (수압계 설치 표고): ${elev.toFixed(1)} m</title>
        </rect>
        ${glTextHtml}
      </g>

      <!-- 4. 좌측 기둥: 2) 수압 막대 (최고수압 수두) -->
      <g>
        <rect x="${xColL}" y="${yDynTop.toFixed(1)}" width="${wColL}" height="${hPress.toFixed(1)}" fill="url(#${uid}_pressGrad)" stroke="#0369a1" stroke-width="1" rx="4" filter="url(#${uid}_drop)">
          <title>수압 수두(최고수압 × 10): ${(maxP * 10).toFixed(1)} m&#10;총 동수두: ${dynHead.toFixed(1)} m</title>
        </rect>
        ${pressTextHtml}
      </g>

      <!-- 4. 좌측 기둥: 3) 동수두 피크 인디케이터 라인 & 뱃지 -->
      <g>
        <line x1="${xColL - 2}" y1="${yDynTop.toFixed(1)}" x2="${xColL + wColL + 2}" y2="${yDynTop.toFixed(1)}" stroke="#38bdf8" stroke-width="2.5" stroke-linecap="round"/>
        <circle cx="${cxColL}" cy="${yDynTop.toFixed(1)}" r="3" fill="#ffffff" stroke="#0284c7" stroke-width="2"/>
        <rect x="${cxColL - (isCompact ? 28 : 34)}" y="${(yDynTop - 15).toFixed(1)}" width="${isCompact ? 56 : 68}" height="13" rx="3" fill="#f0f9ff" stroke="#bae6fd" stroke-width="0.8"/>
        <text x="${cxColL}" y="${(yDynTop - 5).toFixed(1)}" fill="#0284c7" font-size="${isCompact ? 8 : 9}" font-weight="700" text-anchor="middle">동수두 ${dynHead.toFixed(1)}m</text>
      </g>

      <!-- 4. 좌측 기둥: 4) 손실수두 낙차 영역 (정수장과 동수두 사이) -->
      ${lossSectionHtml}

      <!-- 4. 좌측 기둥 상단: 5) 정수장 레벨 (코발트 블루 헤더 밴드 & 엠블럼) -->
      <g>
        <line x1="${(xColL - 4)}" y1="${yPlant.toFixed(1)}" x2="${(xColL + wColL + 4)}" y2="${yPlant.toFixed(1)}" stroke="#1e40af" stroke-width="4.5" stroke-linecap="round"/>
        <rect x="${cxColL - (isCompact ? 34 : 42)}" y="${(yPlant - (isCompact ? 19 : 22)).toFixed(1)}" width="${isCompact ? 68 : 84}" height="${isCompact ? 17 : 19}" rx="4" fill="url(#${uid}_plantGrad)" filter="url(#${uid}_drop)">
          <title>기준 정수장 레벨: ${plantElevation.toFixed(1)} m&#10;손실수두: ${lossHead.toFixed(1)} m</title>
        </rect>
        <text x="${cxColL}" y="${(yPlant - (isCompact ? 7 : 8.5)).toFixed(1)}" fill="#ffffff" font-size="${isCompact ? 9 : 10.5}" font-weight="800" text-anchor="middle">🏛️ 정수장 ${plantElevation.toFixed(0)}m</text>
      </g>

      <!-- 5. 우측 기둥: 1) 평균 적정 수압 기준 대역 (1.5 ~ 4.5 kgf/cm² Safe Zone) -->
      <g>
        <!-- 에메랄드 그린 배경 영역 -->
        <rect x="${xSafe.toFixed(1)}" y="${topSafe.toFixed(1)}" width="${wSafe.toFixed(1)}" height="${hSafe.toFixed(1)}" rx="6" fill="url(#${uid}_safeGrad)" stroke="#10b981" stroke-width="1.2" stroke-dasharray="3,2">
          <title>평균 적정 수압 대역 (1.5 ~ 4.5 kgf/cm²)</title>
        </rect>
        <text x="${(xSafe + wSafe / 2).toFixed(1)}" y="${(topSafe + hSafe / 2 + 3).toFixed(1)}" fill="#059669" opacity="0.4" font-size="${isCompact ? 8.5 : 9.5}" font-weight="800" text-anchor="middle" letter-spacing="1">적정</text>

        <!-- 4.5 상한선 & 라벨 뱃지 -->
        <line x1="${xSafe - 2}" y1="${yStdHigh.toFixed(1)}" x2="${(xSafe + wSafe + (isCompact ? 18 : 22)).toFixed(1)}" y2="${yStdHigh.toFixed(1)}" stroke="#059669" stroke-width="1.4" stroke-dasharray="3,2"/>
        <rect x="${(xSafe + wSafe + 2).toFixed(1)}" y="${(yStdHigh - 8).toFixed(1)}" width="${isCompact ? 24 : 27}" height="16" rx="4" fill="#10b981" filter="url(#${uid}_drop)"/>
        <text x="${(xSafe + wSafe + (isCompact ? 14 : 15.5)).toFixed(1)}" y="${(yStdHigh + 3.5).toFixed(1)}" fill="#ffffff" font-size="${isCompact ? 9 : 10}" font-weight="800" text-anchor="middle">4.5</text>

        <!-- 1.5 하한선 & 라벨 뱃지 -->
        <line x1="${xSafe - 2}" y1="${yStdLow.toFixed(1)}" x2="${(xSafe + wSafe + (isCompact ? 18 : 22)).toFixed(1)}" y2="${yStdLow.toFixed(1)}" stroke="#059669" stroke-width="1.4" stroke-dasharray="3,2"/>
        <rect x="${(xSafe + wSafe + 2).toFixed(1)}" y="${(yStdLow - 8).toFixed(1)}" width="${isCompact ? 24 : 27}" height="16" rx="4" fill="#10b981" filter="url(#${uid}_drop)"/>
        <text x="${(xSafe + wSafe + (isCompact ? 14 : 15.5)).toFixed(1)}" y="${(yStdLow + 3.5).toFixed(1)}" fill="#ffffff" font-size="${isCompact ? 9 : 10}" font-weight="800" text-anchor="middle">1.5</text>
      </g>

      <!-- 5. 우측 기둥: 2) 최저수압 ~ 최고수압 플로팅 바 (인디고-블루 그라디언트) -->
      <g>
        <rect x="${xColR.toFixed(1)}" y="${barTop.toFixed(1)}" width="${wColR.toFixed(1)}" height="${barH.toFixed(1)}" fill="url(#${uid}_pressBarGrad)" stroke="#312e81" stroke-width="1.2" rx="5" filter="url(#${uid}_drop)">
          <title>계측 수압 범위: ${minP.toFixed(2)} ~ ${maxP.toFixed(2)} kgf/cm²&#10;수두편차: ${headDiff.toFixed(1)} m</title>
        </rect>
        ${barDiffTextHtml}

        <!-- 최고수압 상단 원형 점 & 붉은색 뱃지 -->
        <circle cx="${cxColR.toFixed(1)}" cy="${yDynTop.toFixed(1)}" r="${isCompact ? 4.5 : 5}" fill="#ffffff" stroke="#ef4444" stroke-width="2.2" filter="url(#${uid}_drop)"/>
        <rect x="${(xColR - (isCompact ? 38 : 46)).toFixed(1)}" y="${(yDynTop - 9).toFixed(1)}" width="${isCompact ? 34 : 42}" height="18" rx="4" fill="#fee2e2" stroke="#ef4444" stroke-width="1.2" filter="url(#${uid}_drop)"/>
        <text x="${(xColR - (isCompact ? 21 : 25)).toFixed(1)}" y="${(yDynTop + 3.5).toFixed(1)}" fill="#dc2626" font-size="${isCompact ? 9.5 : 10.5}" font-weight="800" text-anchor="middle">🔺${maxP.toFixed(1)}</text>

        <!-- 최저수압 하단 원형 점 & 파란색 뱃지 -->
        <circle cx="${cxColR.toFixed(1)}" cy="${yMinDyn.toFixed(1)}" r="${isCompact ? 4.5 : 5}" fill="#ffffff" stroke="#0284c7" stroke-width="2.2" filter="url(#${uid}_drop)"/>
        <rect x="${(xColR - (isCompact ? 38 : 46)).toFixed(1)}" y="${(yMinDyn - 9).toFixed(1)}" width="${isCompact ? 34 : 42}" height="18" rx="4" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.2" filter="url(#${uid}_drop)"/>
        <text x="${(xColR - (isCompact ? 21 : 25)).toFixed(1)}" y="${(yMinDyn + 3.5).toFixed(1)}" fill="#0369a1" font-size="${isCompact ? 9.5 : 10.5}" font-weight="800" text-anchor="middle">🔻${minP.toFixed(1)}</text>
      </g>

      <!-- 6. 바닥 기준선 (EL. 0m) -->
      <g>
        <line x1="${padLeft}" y1="${yZero.toFixed(1)}" x2="${(width - padRight).toFixed(1)}" y2="${yZero.toFixed(1)}" stroke="#475569" stroke-width="2" stroke-linecap="round"/>
        <text x="${padLeft}" y="${(yZero + 15).toFixed(1)}" fill="#64748b" font-size="${isCompact ? 8.5 : 9.5}" font-weight="700" text-anchor="start">EL. 0m</text>
      </g>
    </svg>
  `;
}

/**
 * 다이어그램 영역을 고해상도 PNG 이미지로 내보내기
 */
function exportHeadDiagramAsImage() {
  const area = document.getElementById('headDiagramCaptureArea');
  if (!area) {
    showToast('저장할 다이어그램 화면을 찾을 수 없습니다.', 'warning');
    return;
  }

  const svg = area.querySelector('svg');
  if (!svg) {
    showToast('저장할 SVG 그래픽이 없습니다.', 'warning');
    return;
  }

  try {
    const svgData = new XMLSerializer().serializeToString(svg);
    const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
    const URL = window.URL || window.webkitURL || window;
    const blobURL = URL.createObjectURL(svgBlob);

    const image = new Image();
    image.onload = () => {
      const scale = 2; // 2배 고해상도
      const canvas = document.createElement('canvas');
      canvas.width = (svg.clientWidth || parseInt(svg.getAttribute('width')) || 270) * scale;
      canvas.height = (svg.clientHeight || parseInt(svg.getAttribute('height')) || 390) * scale;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

      const pngData = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.download = `수두_수압_프로파일_다이어그램_${Date.now()}.png`;
      a.href = pngData;
      a.click();
      URL.revokeObjectURL(blobURL);
      showToast('다이어그램이 고화질 PNG 이미지로 저장되었습니다.', 'success');
    };
    image.onerror = () => {
      showToast('이미지 변환 중 오류가 발생했습니다.', 'error');
    };
    image.src = blobURL;
  } catch (err) {
    console.error('다이어그램 이미지 저장 실패:', err);
    showToast('다이어그램 이미지 저장 중 문제가 발생했습니다.', 'error');
  }
}

/**
 * 주소별 수압 데이터 저장소 카드 목록 렌더링
 * (수압데이터 ON/OFF 토글 및 수압계 표고, 수두 계산용 최대/최저수압 입력창 포함)
 */
function updateWorkspaceList() {
  const container = document.getElementById('datasetContainer');
  const badge = document.getElementById('datasetCountBadge');
  if (!container) return;

  const count = AppState.datasets.length;
  badge.textContent = `${count}개 주소 등록됨`;

  if (count === 0) {
    container.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 30px; color: var(--text-muted); font-size: 13px;">
        등록된 주소 데이터가 없습니다. 상단에서 엑셀 파일들을 드래그하여 올리거나 [샘플 3개 주소 데이터]를 눌러보세요.
      </div>
    `;
    return;
  }

  let html = '';
  AppState.datasets.forEach((ds) => {
    // 기본 통계
    let minP = Infinity, maxP = -Infinity, sumP = 0;
    const len = ds.processedData ? ds.processedData.length : 0;
    if (len > 0) {
      ds.processedData.forEach(p => {
        if (p.pressure < minP) minP = p.pressure;
        if (p.pressure > maxP) maxP = p.pressure;
        sumP += p.pressure;
      });
    }
    const avgP = len > 0 ? (sumP / len).toFixed(2) : '-';
    const minText = minP !== Infinity ? minP.toFixed(2) : '-';
    const maxText = maxP !== -Infinity ? maxP.toFixed(2) : '-';
    const fillBadge = ds.filledCount > 0 ? `<span class="info-pill fill" title="누락된 ${ds.filledCount}분이 앞뒤 수압으로 보간되었습니다">+결측 ${ds.filledCount}분 채움</span>` : '';

    // 수두 계산 (수두편차, 동수두, 손실수두)
    const headData = calculateHeadMetrics(ds, AppState.plantElevation);

    html += `
      <div class="dataset-card ${ds.selected ? 'selected' : 'disabled'}" data-id="${ds.id}">
        <div class="dataset-card-top">
          <div class="dataset-check-title">
            <!-- 수압데이터 선택 켜고 끄기 토글 스위치 -->
            <div class="dataset-toggle-wrap">
              <label class="switch-toggle" title="클릭하여 [${ds.name}] 수압데이터를 차트와 분석에서 켜거나 끕니다">
                <input type="checkbox" class="ds-checkbox" data-id="${ds.id}" ${ds.selected ? 'checked' : ''}>
                <span class="switch-slider"></span>
              </label>
              <span class="toggle-status-text ${ds.selected ? 'on' : 'off'}">${ds.selected ? 'ON' : 'OFF'}</span>
            </div>
            <input type="color" class="dataset-color-picker ds-color-input" data-id="${ds.id}" value="${ds.color}" title="클릭하여 이 주소의 그래프 선 색상을 변경합니다">
            <span class="dataset-name-text" title="주소: ${ds.name} (${ds.gaugeTypeName || '자동인식'}) · 클릭하여 주소/이름 변경" onclick="renameDataset('${ds.id}')">
              ${ds.name}
            </span>
          </div>
          <div class="dataset-actions">
            <button class="btn-icon" title="이 주소 수압자료를 4번 폴더 보관함에 저장" onclick="archiveSingleDataset('${ds.id}')">📁</button>
            <button class="btn-icon" title="이 주소 삭제" onclick="deleteDataset('${ds.id}')">✕</button>
          </div>
        </div>

        <!-- 수압계 설치 표고 및 수두 계산용 최대/최저수압 직접 입력란 -->
        <div class="dataset-elev-wrap" style="flex-direction:column; gap:6px; align-items:stretch;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span style="font-weight:600; color:var(--text-muted);">📍 설치 표고:</span>
            <div style="display:flex; align-items:center; gap:3px;">
              <input type="number" class="dataset-elev-input ds-elevation-input" data-id="${ds.id}" value="${headData.elevation}" step="0.5" title="수압계가 설치된 지점의 표고(m)를 입력하세요">
              <span style="font-size:11px; font-weight:600; color:var(--text-muted);">m</span>
            </div>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center; border-top:1px dashed #cbd5e1; padding-top:4px;">
            <span style="font-size:11px; font-weight:600; color:#dc2626;">🔺 수두 계산 최대수압:</span>
            <div style="display:flex; align-items:center; gap:3px;">
              <input type="number" class="dataset-elev-input ds-custom-maxp" data-id="${ds.id}" value="${headData.effectiveMaxP.toFixed(2)}" step="0.01" style="color:#dc2626; border-color:#fca5a5;" title="수두 계산용 최대수압을 직접 입력하세요">
              <span style="font-size:11px; color:var(--text-muted);">kgf</span>
            </div>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span style="font-size:11px; font-weight:600; color:#0284c7;">🔻 수두 계산 최저수압:</span>
            <div style="display:flex; align-items:center; gap:3px;">
              <input type="number" class="dataset-elev-input ds-custom-minp" data-id="${ds.id}" value="${headData.effectiveMinP.toFixed(2)}" step="0.01" style="color:#0284c7; border-color:#bae6fd;" title="수두 계산용 최저수압을 직접 입력하세요 (0 꺼짐 방지)">
              <span style="font-size:11px; color:var(--text-muted);">kgf</span>
            </div>
          </div>
        </div>

        <div class="dataset-info-pills">
          <span class="info-pill">총 ${len.toLocaleString()}분</span>
          ${fillBadge}
          <span class="info-pill max">실측최고 ${maxText}</span>
          <span class="info-pill min">실측최저 ${minText}</span>
          <span class="info-pill avg">평균 ${avgP}</span>
        </div>

        <!-- 수두 계산 알약 뱃지 (수두편차, 동수두, 손실수두) -->
        <div class="dataset-info-pills">
          <span class="info-pill head-diff" title="수두편차 = (최대수압 - 최소수압) * 10">편차 ${headData.headDiffText}m</span>
          <span class="info-pill dyn-head" title="동수두 = 수압계 표고 + (최고수압 * 10)">동수두 ${headData.dynHeadText}m</span>
          <span class="info-pill loss-head" title="손실수두 = 정수장 표고 - 동수두">손실 ${headData.lossHeadText}m</span>
        </div>
      </div>
    `;
  });

  container.innerHTML = html;

  // 수압데이터 선택 ON/OFF 토글 이벤트 바인딩
  container.querySelectorAll('.ds-checkbox').forEach(cb => {
    cb.addEventListener('change', (e) => {
      const id = e.target.dataset.id;
      const target = AppState.datasets.find(d => d.id === id);
      if (target) {
        target.selected = e.target.checked;
        DB.save(target);
        calculateGlobalMinMaxTime();
        renderAll();
        showToast(`[${target.name}] 수압데이터를 ${target.selected ? '켰습니다 (차트 및 분석 표시)' : '껐습니다 (숨김)'}.`, 'info');
      }
    });
  });

  // 수압계 설치 표고 변경 이벤트 바인딩
  container.querySelectorAll('.ds-elevation-input').forEach(input => {
    input.addEventListener('change', (e) => {
      const id = e.target.dataset.id;
      const val = parseFloat(e.target.value);
      const target = AppState.datasets.find(d => d.id === id);
      if (target && !isNaN(val)) {
        target.elevation = val;
        DB.save(target);
        renderAll();
        showToast(`[${target.name}] 수압계 설치 표고가 ${val}m 로 저장되었습니다.`, 'success');
      }
    });
  });

  // 주소 카드 내 수두 계산용 최대수압 직접 입력 이벤트 바인딩
  container.querySelectorAll('.ds-custom-maxp').forEach(input => {
    input.addEventListener('change', (e) => {
      const id = e.target.dataset.id;
      const val = parseFloat(e.target.value);
      const target = AppState.datasets.find(d => d.id === id);
      if (target && !isNaN(val)) {
        target.customMaxP = val;
        DB.save(target);
        renderAll();
        showToast(`[${target.name}]의 수두 계산용 최대수압이 ${val.toFixed(2)} kgf/cm² 로 즉시 반영되었습니다.`, 'success');
      }
    });
  });

  // 주소 카드 내 수두 계산용 최저수압 직접 입력 이벤트 바인딩
  container.querySelectorAll('.ds-custom-minp').forEach(input => {
    input.addEventListener('change', (e) => {
      const id = e.target.dataset.id;
      const val = parseFloat(e.target.value);
      const target = AppState.datasets.find(d => d.id === id);
      if (target && !isNaN(val)) {
        target.customMinP = val;
        DB.save(target);
        renderAll();
        showToast(`[${target.name}]의 수두 계산용 최저수압이 ${val.toFixed(2)} kgf/cm² 로 즉시 반영되었습니다.`, 'success');
      }
    });
  });

  // 선 색상 변경 컬러 피커 이벤트 바인딩
  container.querySelectorAll('.ds-color-input').forEach(colorInput => {
    // 마우스 드래그 / 색상 선택 중 실시간 차트 반영
    colorInput.addEventListener('input', (e) => {
      const id = e.target.dataset.id;
      const target = AppState.datasets.find(d => d.id === id);
      if (target) {
        target.color = e.target.value;
        updateChart(); // 실시간 차트 선 색상 갱신
      }
    });

    // 색상 선택 완료 시 DB 영구 저장 및 전체 UI 동기화
    colorInput.addEventListener('change', (e) => {
      const id = e.target.dataset.id;
      const target = AppState.datasets.find(d => d.id === id);
      if (target) {
        target.color = e.target.value;
        DB.save(target);
        renderAll();
        showToast(`[${target.name}]의 그래프 선 색상이 변경되었습니다.`, 'success');
      }
    });
  });
}

function renameDataset(id) {
  const ds = AppState.datasets.find(d => d.id === id);
  if (!ds) return;
  const newName = prompt('변경할 주소 또는 데이터 명칭을 입력하세요:', ds.name);
  if (newName && newName.trim() !== '') {
    ds.name = newName.trim();
    DB.save(ds);
    renderAll();
    showToast(`주소명이 [${ds.name}]으로 변경되었습니다.`, 'success');
  }
}

async function deleteDataset(id) {
  const idx = AppState.datasets.findIndex(d => d.id === id);
  if (idx !== -1) {
    const name = AppState.datasets[idx].name;
    AppState.datasets.splice(idx, 1);
    await DB.delete(id);
    calculateGlobalMinMaxTime();
    renderAll();
    showToast(`[${name}] 자료가 삭제되었습니다.`, 'info');
  }
}

/**
 * 특정 주소 수압자료를 4번 보관함 폴더에 바로 저장
 */
function archiveSingleDataset(id) {
  if (window.ArchiveManager) {
    ArchiveManager.saveSingleDataset(id);
  } else {
    showToast('보관함 모듈이 로드되지 않았습니다.', 'warning');
  }
}

/* ========================================================
   7. ECharts 다중 시계열 그래프 렌더링
   ======================================================== */
function hexToRgba(hex, alpha) {
  if (!hex || typeof hex !== 'string') return `rgba(249, 115, 22, ${alpha})`;
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(249, 115, 22, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (isNaN(r) || isNaN(g) || isNaN(b)) return `rgba(249, 115, 22, ${alpha})`;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * 데이터셋 선 색상과 겹치지 않는 선명한 보정 구간 강조 색상 반환
 */
function getCorrectionHighlightColor(dsColor) {
  const warmColors = new Set(['#f59e0b', '#ea580c', '#d97706']);
  if (dsColor && warmColors.has(dsColor.toLowerCase())) {
    return '#e11d48'; // 주황/호박 계열 지점선은 장미색으로 선명하게 대비
  }
  return '#f97316'; // 기본 주황색 (보정 점선·마커·음영 통일)
}

/**
 * 정상 실측선, 보정 브릿지선(연결 구간만 추출), 다이아몬드 마커 데이터 생성
 */
function buildChartSeriesSegments(ds) {
  const sortedItems = ds.processedData
    .filter(item => item && item.timestamp && !isNaN(item.timestamp))
    .slice()
    .sort((a, b) => a.timestamp - b.timestamp);

  const rawPoints = [];
  const corrPoints = [];
  const corrBridgePoints = [];
  const markerPoints = [];

  const n = sortedItems.length;
  for (let i = 0; i < n; i++) {
    const item = sortedItems[i];
    const t = item.timestamp;
    const rp = (item.rawPressure !== null && item.rawPressure !== undefined && !isNaN(item.rawPressure))
      ? item.rawPressure
      : null;
    const cp = (item.correctedPressure !== null && item.correctedPressure !== undefined && !isNaN(item.correctedPressure))
      ? item.correctedPressure
      : (rp !== null ? rp : 0);

    rawPoints.push([t, rp]);
    corrPoints.push([t, cp]);
  }

  let idx = 0;
  while (idx < n) {
    const item = sortedItems[idx];
    const isMissing = Boolean(item.isFilled || item.rawPressure === null || item.rawPressure === undefined || isNaN(item.rawPressure));
    if (!isMissing) {
      idx++;
      continue;
    }

    const runStart = idx;
    while (idx < n) {
      const cur = sortedItems[idx];
      const curMissing = Boolean(cur.isFilled || cur.rawPressure === null || cur.rawPressure === undefined || isNaN(cur.rawPressure));
      if (!curMissing) break;
      idx++;
    }
    const runEnd = idx - 1;
    const runLen = runEnd - runStart + 1;

    // 1) 보정 브릿지선: 직전 실측점 + 보정 구간 + 직후 실측점 연결 (실선과 매끄럽게 이어짐)
    const prevShared = runStart > 0 && runStart >= 2 && (
      sortedItems[runStart - 2].isFilled ||
      sortedItems[runStart - 2].rawPressure === null ||
      sortedItems[runStart - 2].rawPressure === undefined
    );
    if (runStart > 0 && !prevShared) {
      const prev = sortedItems[runStart - 1];
      const prevVal = (prev.rawPressure !== null && prev.rawPressure !== undefined && !isNaN(prev.rawPressure))
        ? prev.rawPressure
        : prev.correctedPressure;
      if (prevVal !== null && prevVal !== undefined && !isNaN(prevVal)) {
        corrBridgePoints.push([prev.timestamp, prevVal]);
      }
    }

    for (let k = runStart; k <= runEnd; k++) {
      const cur = sortedItems[k];
      const curVal = (cur.correctedPressure !== null && cur.correctedPressure !== undefined && !isNaN(cur.correctedPressure))
        ? cur.correctedPressure
        : 0;
      corrBridgePoints.push([cur.timestamp, curVal]);
    }

    let endAnchorTs = sortedItems[runEnd].timestamp;
    if (runEnd + 1 < n) {
      const next = sortedItems[runEnd + 1];
      const nextVal = (next.rawPressure !== null && next.rawPressure !== undefined && !isNaN(next.rawPressure))
        ? next.rawPressure
        : next.correctedPressure;
      if (nextVal !== null && nextVal !== undefined && !isNaN(nextVal)) {
        corrBridgePoints.push([next.timestamp, nextVal]);
        endAnchorTs = next.timestamp;
      }
    }

    // 다음 결측 구간이 바로 이어지지(실측점 1개 공유) 않는 경우에만 단절(null) 삽입 -> 단조 증가 보장
    const nextRunImmediatelyFollows = (runEnd + 2 < n) && (
      sortedItems[runEnd + 2].isFilled ||
      sortedItems[runEnd + 2].rawPressure === null ||
      sortedItems[runEnd + 2].rawPressure === undefined
    );
    if (!nextRunImmediatelyFollows && runEnd + 1 < n - 1) {
      corrBridgePoints.push([endAnchorTs + 1, null]);
    }

    // 2) 보정 지점 다이아몬드 마커 (짧은 구간은 전체 표시, 긴 구간은 균등 샘플링으로 깔끔함/성능 유지)
    if (runLen <= 3) {
      for (let k = runStart; k <= runEnd; k++) {
        const cur = sortedItems[k];
        const curVal = (cur.correctedPressure !== null && cur.correctedPressure !== undefined && !isNaN(cur.correctedPressure)) ? cur.correctedPressure : 0;
        markerPoints.push([cur.timestamp, curVal]);
      }
    } else {
      const sampleIndices = new Set([runStart, Math.floor((runStart + runEnd) / 2), runEnd]);
      const segments = Math.min(6, runLen - 1);
      for (let s = 1; s < segments; s++) {
        sampleIndices.add(runStart + Math.round((s * (runLen - 1)) / segments));
      }
      Array.from(sampleIndices).sort((a, b) => a - b).forEach(k => {
        const cur = sortedItems[k];
        const curVal = (cur.correctedPressure !== null && cur.correctedPressure !== undefined && !isNaN(cur.correctedPressure)) ? cur.correctedPressure : 0;
        markerPoints.push([cur.timestamp, curVal]);
      });
    }
  }

  return { rawPoints, corrPoints, corrBridgePoints, markerPoints };
}

function updateChart() {
  if (!AppState.chart) return;

  const selectedDatasets = AppState.datasets.filter(ds => ds.selected && ds.processedData && ds.processedData.length > 0);
  const emptyDom = document.getElementById('chartEmptyState');

  if (selectedDatasets.length === 0) {
    AppState.chart.clear();
    if (emptyDom) emptyDom.style.display = 'flex';
    return;
  }

  if (emptyDom) emptyDom.style.display = 'none';

  // 다중 시리즈 데이터 구성
  const seriesList = [];
  const legendNames = [];

  // 1. 선택된 주소들의 전역 최고점(Global Max)과 최저점(Global Min) 사전 탐색
  let globalMaxPoint = null;
  let globalMinPoint = null;

  selectedDatasets.forEach(ds => {
    ds.processedData.forEach(p => {
      // 실측 유효값이 있으면 우선 사용, 없으면 보정값 사용
      const val = (AppState.showRawPressure && p.rawPressure !== null)
        ? p.rawPressure
        : (AppState.showCorrectedPressure ? p.correctedPressure : null);
      if (val === null || val === undefined || isNaN(val)) return;

      if (!globalMaxPoint || val > globalMaxPoint.pressure) {
        globalMaxPoint = {
          dsId: ds.id,
          dsName: ds.name,
          color: ds.color,
          timestamp: p.timestamp,
          pressure: val,
          dateStr: p.dateStr
        };
      }
      if (!globalMinPoint || val < globalMinPoint.pressure) {
        globalMinPoint = {
          dsId: ds.id,
          dsName: ds.name,
          color: ds.color,
          timestamp: p.timestamp,
          pressure: val,
          dateStr: p.dateStr
        };
      }
    });
  });

  selectedDatasets.forEach((ds, sIdx) => {
    // 마크포인트 (최대/최소 수압 겹침 방지 배지 생성)
    const markPointData = [];

    if (AppState.markBadgeMode === 'global') {
      // 겹침 완전 방지: 전역 최고점 1개 + 전역 최저점 1개만 해당 시리즈에 표시!
      // (최고점은 상단, 최저점은 하단에 위치하여 절대 겹치지 않음)
      if (globalMaxPoint && globalMaxPoint.dsId === ds.id) {
        markPointData.push({
          name: '최고 수압',
          coord: [globalMaxPoint.timestamp, globalMaxPoint.pressure],
          value: globalMaxPoint.pressure,
          symbol: 'roundRect',
          symbolSize: [125, 36],
          symbolOffset: [0, -22],
          itemStyle: {
            color: '#dc2626',
            borderColor: '#ffffff',
            borderWidth: 2,
            shadowBlur: 8,
            shadowColor: 'rgba(0,0,0,0.35)'
          },
          label: {
            show: true,
            formatter: () => `▲ [${ds.name.substr(0, 6)}] 최고: ${globalMaxPoint.pressure.toFixed(2)}`,
            fontSize: 11,
            fontWeight: 'bold',
            color: '#ffffff',
            lineHeight: 14
          }
        });
      }
      if (globalMinPoint && globalMinPoint.dsId === ds.id) {
        markPointData.push({
          name: '최소 수압',
          coord: [globalMinPoint.timestamp, globalMinPoint.pressure],
          value: globalMinPoint.pressure,
          symbol: 'roundRect',
          symbolSize: [125, 36],
          symbolOffset: [0, 22],
          itemStyle: {
            color: '#0284c7',
            borderColor: '#ffffff',
            borderWidth: 2,
            shadowBlur: 8,
            shadowColor: 'rgba(0,0,0,0.35)'
          },
          label: {
            show: true,
            formatter: () => `▼ [${ds.name.substr(0, 6)}] 최저: ${globalMinPoint.pressure.toFixed(2)}`,
            fontSize: 11,
            fontWeight: 'bold',
            color: '#ffffff',
            lineHeight: 14
          }
        });
      }
    } else if (AppState.markBadgeMode === 'staggered') {
      // 주소별 분산 표시: 각 주소별로 지그재그 오프셋을 두어 라벨 겹침 방지
      const xOffMax = ((sIdx % 3) - 1) * 60;
      const yOffMax = -22 - Math.floor(sIdx / 3) * 22;
      const xOffMin = (((sIdx + 1) % 3) - 1) * 60;
      const yOffMin = 22 + Math.floor(sIdx / 3) * 22;

      markPointData.push(
        {
          type: 'max',
          name: '최대 수압',
          symbol: 'roundRect',
          symbolSize: [105, 32],
          symbolOffset: [xOffMax, yOffMax],
          itemStyle: {
            color: '#dc2626',
            borderColor: ds.color,
            borderWidth: 2,
            shadowBlur: 6,
            shadowColor: 'rgba(0,0,0,0.3)'
          },
          label: {
            show: true,
            formatter: (p) => `▲ ${ds.name.substr(0, 4)}: ${p.value.toFixed(2)}`,
            fontSize: 10.5,
            fontWeight: 'bold',
            color: '#ffffff'
          }
        },
        {
          type: 'min',
          name: '최소 수압',
          symbol: 'roundRect',
          symbolSize: [105, 32],
          symbolOffset: [xOffMin, yOffMin],
          itemStyle: {
            color: '#0284c7',
            borderColor: ds.color,
            borderWidth: 2,
            shadowBlur: 6,
            shadowColor: 'rgba(0,0,0,0.3)'
          },
          label: {
            show: true,
            formatter: (p) => `▼ ${ds.name.substr(0, 4)}: ${p.value.toFixed(2)}`,
            fontSize: 10.5,
            fontWeight: 'bold',
            color: '#ffffff'
          }
        }
      );
    }

    // 마크라인 (평균선)
    const markLineData = [];
    if (AppState.showAvgLine) {
      markLineData.push({
        type: 'average',
        name: `${ds.name} 평균`,
        lineStyle: { color: ds.color, type: 'dashed', width: 1.5 }
      });
    }

    // -------------------------------------------------------------
    // 차트 시리즈 구성 (정상 실측선 + 보정 브릿지선 + 다이아몬드 마커)
    // -------------------------------------------------------------
    legendNames.push(ds.name);

    const { rawPoints, corrBridgePoints, markerPoints } = buildChartSeriesSegments(ds);
    const hlColor = getCorrectionHighlightColor(ds.color);
    const showHighlight = Boolean(AppState.showMissingHighlight);

    // 1) 주 실측선 시리즈 (원본만 / 보정만 / 둘 다 비교 모두 실측 구간은 고유 색상 실선으로 표시)
    seriesList.push({
      name: ds.name,
      type: 'line',
      smooth: AppState.smoothLine ? 0.2 : false,
      smoothMonotone: 'x',
      showSymbol: false,
      connectNulls: false, // 결측 구간 단절
      data: rawPoints,
      lineStyle: {
        width: AppState.lineWidth,
        color: ds.color,
        type: 'solid'
      },
      itemStyle: { color: ds.color },
      emphasis: {
        focus: 'series',
        lineStyle: { width: Math.max(2.2, AppState.lineWidth + 0.8) }
      },
      areaStyle: (AppState.showArea && selectedDatasets.length === 1) ? {
        color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
          { offset: 0, color: ds.color + '44' },
          { offset: 1, color: ds.color + '05' }
        ])
      } : null,
      markPoint: markPointData.length > 0 ? { data: markPointData } : undefined,
      markLine: markLineData.length > 0 ? { data: markLineData, symbol: ['none', 'none'] } : undefined,
      z: 5
    });

    // 2) 보정 수압 표시 시: 결측 보정 구간 연결 점선 + 다이아몬드 마커 표시 (세로 음영/세로선 제거)
    if (AppState.showCorrectedPressure && corrBridgePoints.length > 0) {
      // 2-1) 보정 브릿지 점선 (실측선 양 끝과 빈틈없이 이어짐)
      seriesList.push({
        name: ds.name,
        type: 'line',
        smooth: AppState.smoothLine ? 0.2 : false,
        smoothMonotone: 'x',
        showSymbol: false,
        connectNulls: false,
        data: corrBridgePoints,
        lineStyle: {
          width: Math.max(1.8, AppState.lineWidth + 0.5),
          color: hlColor,
          type: [5, 3]
        },
        itemStyle: { color: hlColor },
        areaStyle: (AppState.showArea && selectedDatasets.length === 1) ? {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: hexToRgba(hlColor, 0.22) },
            { offset: 1, color: hexToRgba(hlColor, 0.03) }
          ])
        } : null,
        z: 6
      });

      // 2-2) 보정 포인트 다이아몬드 마커
      if (showHighlight && markerPoints.length > 0) {
        seriesList.push({
          name: ds.name,
          type: 'scatter',
          symbol: 'diamond',
          symbolSize: markerPoints.length <= 20 ? 9 : 7.5,
          silent: true,
          tooltip: { show: false },
          data: markerPoints,
          itemStyle: {
            color: '#ffffff',
            borderColor: hlColor,
            borderWidth: 2
          },
          z: 7
        });
      }
    }
  });

  const option = {
    animation: false, // 대용량 시계열 실시간 조작 렉 완전 제거
    legend: {
      data: legendNames,
      top: 10,
      type: 'scroll',
      textStyle: { fontSize: 12.5, fontWeight: 600, color: '#334155' }
    },
    tooltip: {
      trigger: 'axis',
      transitionDuration: 0, // 마우스 이동 시 툴팁 지연 렉 제거
      axisPointer: {
        type: 'line',
        animation: false
      },
      backgroundColor: 'rgba(15, 23, 42, 0.94)',
      borderColor: '#38bdf8',
      borderWidth: 1.5,
      padding: [8, 12],
      textStyle: { color: '#f8fafc', fontSize: 12.5 },
      formatter: function (params) {
        if (!params || params.length === 0) return '';
        const validParam = params.find(p => p && Array.isArray(p.value) && p.value[0] !== undefined) || params[0];
        if (!validParam || !Array.isArray(validParam.value)) return '';
        const currentTs = validParam.value[0];
        const d = new Date(currentTs);
        let tipHtml = `
          <div style="font-weight:700;margin-bottom:6px;border-bottom:1px solid rgba(255,255,255,0.25);padding-bottom:5px;font-size:12.5px;">
            📅 ${formatDateTime(d, false)} (${d.toLocaleDateString('ko-KR', { weekday: 'short' })})
          </div>
        `;

        selectedDatasets.forEach(ds => {
          const match = (ds.dataMap && ds.dataMap.get(currentTs)) || ds.processedData.find(p => p.timestamp === currentTs);
          if (!match) return;

          if (match.isFilled) {
            const hlColor = getCorrectionHighlightColor(ds.color);
            tipHtml += `
              <div style="margin:4px 0;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;">
                  <span style="display:inline-flex;align-items:center;gap:6px;">
                    <span style="display:inline-block;width:9px;height:9px;transform:rotate(45deg);background:#ffffff;border:2px solid ${hlColor};box-sizing:border-box;"></span>
                    <span style="color:#e2e8f0;font-size:12px;">${ds.name}:</span>
                  </span>
                  <span style="display:inline-flex;align-items:center;gap:4px;">
                    <strong style="color:#fb923c;font-size:13.5px;">${match.correctedPressure.toFixed(2)} ${AppState.unit}</strong>
                    <span style="font-size:9.5px;color:#fdba74;background:rgba(249,115,22,0.18);padding:1px 5px;border-radius:4px;font-weight:700;">[보정]</span>
                  </span>
                </div>
                <div style="margin-left:15px;margin-top:2px;">
                  <span style="font-size:10px;color:#94a3b8;">(누락 보정: ${match.fillReason || '직전값 채움'})</span>
                </div>
              </div>
            `;
          } else {
            tipHtml += `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;margin:3px 0;">
                <span style="display:inline-flex;align-items:center;gap:6px;">
                  <span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${ds.color};"></span>
                  <span style="color:#e2e8f0;font-size:12px;">${ds.name}:</span>
                </span>
                <span style="display:inline-flex;align-items:center;gap:4px;">
                  <strong style="color:#4ade80;font-size:13.5px;">${match.rawPressure.toFixed(2)} ${AppState.unit}</strong>
                  <span style="font-size:9.5px;color:#86efac;">[실측]</span>
                </span>
              </div>
            `;
          }
        });

        return tipHtml;
      }
    },
    toolbox: {
      right: 20,
      top: 8,
      feature: {
        dataZoom: { yAxisIndex: 'none', title: { zoom: '구간 확대', back: '확대 취소' } },
        restore: { title: '원래대로' },
        saveAsImage: {
          type: 'jpeg', // 사용자 요청: JPG 출력 지원!
          name: `수압다중비교_${formatDateTime(new Date()).replace(/[^0-9]/g, '')}`,
          title: '차트 JPG 이미지 저장',
          pixelRatio: 2,
          backgroundColor: '#ffffff' // 순백색 배경
        }
      }
    },
    grid: {
      left: '4%',
      right: '4%',
      top: '55px',
      bottom: '80px',
      containLabel: true
    },
    xAxis: {
      type: 'time',
      boundaryGap: false,
      axisLine: { lineStyle: { color: '#94a3b8' } },
      axisLabel: {
        color: '#64748b',
        fontSize: 11,
        formatter: '{HH}:{mm}\n{yyyy}-{MM}-{dd}'
      },
      splitLine: { show: true, lineStyle: { color: '#f1f5f9', type: 'dashed' } }
    },
    yAxis: {
      type: 'value',
      name: `수압 (${AppState.unit})`,
      nameTextStyle: { color: '#334155', fontWeight: 700, padding: [0, 0, 8, 0] },
      min: AppState.yMin, // Y축 최소값
      max: AppState.yMax, // Y축 최대값
      interval: AppState.yInterval, // 사용자 지정 수압폭(눈금 간격)!
      axisLine: { show: true, lineStyle: { color: '#cbd5e1' } },
      axisLabel: {
        color: '#475569',
        fontWeight: 600,
        formatter: '{value}'
      },
      splitLine: { lineStyle: { color: '#e2e8f0', type: 'dashed' } }
    },
    dataZoom: [
      {
        type: 'slider',
        show: true,
        xAxisIndex: [0],
        bottom: 12,
        height: 28,
        borderColor: '#cbd5e1',
        fillerColor: 'rgba(37, 99, 235, 0.15)',
        textStyle: { color: '#64748b', fontSize: 11 },
        startValue: AppState.viewStartTime ? AppState.viewStartTime.getTime() : undefined,
        endValue: AppState.viewEndTime ? AppState.viewEndTime.getTime() : undefined
      },
      {
        type: 'inside',
        xAxisIndex: [0]
      }
    ],
    series: seriesList
  };

  AppState.chart.setOption(option, true);
}

/* ========================================================
   8. 통계 및 필터 컨트롤
   ======================================================== */
function updateGlobalStats() {
  const selectedDatasets = AppState.datasets.filter(ds => ds.selected && ds.processedData && ds.processedData.length > 0);

  document.getElementById('statSelectedCount').textContent = selectedDatasets.length;

  if (selectedDatasets.length === 0) {
    document.getElementById('statTotalPoints').textContent = '0';
    document.getElementById('statMaxVal').textContent = '-';
    document.getElementById('statMaxInfo').textContent = '발생: -';
    document.getElementById('statMinVal').textContent = '-';
    document.getElementById('statMinInfo').textContent = '발생: -';
    document.getElementById('statAvgVal').textContent = '-';
    document.getElementById('statDiffVal').textContent = '-';
    document.getElementById('statPeriod').textContent = '표시할 주소를 선택해주세요.';
    return;
  }

  const startMs = AppState.viewStartTime ? AppState.viewStartTime.getTime() : -Infinity;
  const endMs = AppState.viewEndTime ? AppState.viewEndTime.getTime() : Infinity;

  let globalMax = -Infinity, globalMin = Infinity, totalSum = 0, totalPoints = 0;
  let maxAddress = '', maxTime = '', minAddress = '', minTime = '';

  selectedDatasets.forEach(ds => {
    const inView = ds.processedData.filter(d => d.timestamp >= startMs && d.timestamp <= endMs);
    inView.forEach(p => {
      totalSum += p.pressure;
      totalPoints++;
      if (p.pressure > globalMax) {
        globalMax = p.pressure;
        maxAddress = ds.name;
        maxTime = p.dateStr;
      }
      if (p.pressure < globalMin) {
        globalMin = p.pressure;
        minAddress = ds.name;
        minTime = p.dateStr;
      }
    });
  });

  const avgVal = totalPoints > 0 ? (totalSum / totalPoints).toFixed(2) : '-';
  const diffVal = (globalMax !== -Infinity && globalMin !== Infinity) ? (globalMax - globalMin).toFixed(2) : '-';

  document.getElementById('statTotalPoints').textContent = totalPoints.toLocaleString();
  document.getElementById('statMaxVal').textContent = globalMax !== -Infinity ? globalMax.toFixed(2) : '-';
  document.getElementById('statMaxInfo').textContent = maxAddress ? `${maxAddress} (${maxTime})` : '-';
  document.getElementById('statMinVal').textContent = globalMin !== Infinity ? globalMin.toFixed(2) : '-';
  document.getElementById('statMinInfo').textContent = minAddress ? `${minAddress} (${minTime})` : '-';
  document.getElementById('statAvgVal').textContent = avgVal;
  document.getElementById('statDiffVal').textContent = diffVal;

  if (AppState.minTime && AppState.maxTime) {
    document.getElementById('statPeriod').textContent = `조회 범위: ${formatDateTime(AppState.viewStartTime || AppState.minTime)} ~ ${formatDateTime(AppState.viewEndTime || AppState.maxTime)}`;
  }
}

function initDateInputs() {
  if (!AppState.minTime || !AppState.maxTime) return;

  const startInput = document.getElementById('startDateInput');
  const endInput = document.getElementById('endDateInput');

  const minStr = toInputDateTimeString(AppState.minTime);
  const maxStr = toInputDateTimeString(AppState.maxTime);

  startInput.min = minStr;
  startInput.max = maxStr;
  endInput.min = minStr;
  endInput.max = maxStr;

  startInput.value = toInputDateTimeString(AppState.viewStartTime || AppState.minTime);
  endInput.value = toInputDateTimeString(AppState.viewEndTime || AppState.maxTime);
}

function updateDateInputDisplays() {
  if (AppState.viewStartTime) {
    document.getElementById('startDateInput').value = toInputDateTimeString(AppState.viewStartTime);
  }
  if (AppState.viewEndTime) {
    document.getElementById('endDateInput').value = toInputDateTimeString(AppState.viewEndTime);
  }
}

function applyDateFilterFromInputs() {
  const startVal = document.getElementById('startDateInput').value;
  const endVal = document.getElementById('endDateInput').value;
  if (!startVal || !endVal) {
    showToast('시작 일시와 종료 일시를 선택해주세요.', 'warning');
    return;
  }
  const startDate = new Date(startVal);
  const endDate = new Date(endVal);
  if (startDate >= endDate) {
    showToast('시작 일시는 종료 일시보다 빨라야 합니다.', 'warning');
    return;
  }

  AppState.viewStartTime = startDate;
  AppState.viewEndTime = endDate;

  if (AppState.chart) {
    AppState.chart.dispatchAction({
      type: 'dataZoom',
      startValue: startDate.getTime(),
      endValue: endDate.getTime()
    });
  }

  updateGlobalStats();
  renderDataTable();
  renderReportSheet();
  showToast(`선택 기간: ${formatDateTime(startDate)} ~ ${formatDateTime(endDate)}`, 'info');
}

function resetDateFilter() {
  if (!AppState.minTime || !AppState.maxTime) return;
  AppState.viewStartTime = new Date(AppState.minTime);
  AppState.viewEndTime = new Date(AppState.maxTime);
  initDateInputs();

  if (AppState.chart) {
    AppState.chart.dispatchAction({
      type: 'dataZoom',
      startValue: AppState.minTime.getTime(),
      endValue: AppState.maxTime.getTime()
    });
  }

  document.querySelectorAll('.preset-chip').forEach(b => b.classList.remove('active'));
  document.querySelector('.preset-chip[data-hours="all"]')?.classList.add('active');
  updateGlobalStats();
  renderDataTable();
  renderReportSheet();
  showToast('전체 기간으로 초기화되었습니다.', 'info');
}

function applyPresetRange(hours) {
  if (!AppState.minTime || !AppState.maxTime) return;
  if (isNaN(hours) || hours <= 0) {
    resetDateFilter();
    return;
  }
  const endMs = AppState.maxTime.getTime();
  const startMs = Math.max(AppState.minTime.getTime(), endMs - (hours * 3600 * 1000));

  AppState.viewStartTime = new Date(startMs);
  AppState.viewEndTime = new Date(endMs);
  updateDateInputDisplays();

  if (AppState.chart) {
    AppState.chart.dispatchAction({
      type: 'dataZoom',
      startValue: startMs,
      endValue: endMs
    });
  }
  updateGlobalStats();
  renderDataTable();
  renderReportSheet();
}

/* ========================================================
   9. 데이터 테이블 뷰 & 누락 항목 점검 & 다중 엑셀 내보내기
   ======================================================== */
function renderDataTable() {
  const headerRow = document.getElementById('tableHeaderRow');
  const tbody = document.getElementById('dataTableBody');
  const countEl = document.getElementById('tableRowCount');

  const selectedDatasets = AppState.datasets.filter(ds => ds.selected && ds.processedData && ds.processedData.length > 0);

  // 누락 요약 박스 업데이트
  updateMissingSummaryBox(selectedDatasets);

  if (selectedDatasets.length === 0) {
    headerRow.innerHTML = `<th>순번</th><th>일시 (분 단위)</th><th>수압 수치</th><th>상태</th>`;
    tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; padding:30px; color:var(--text-muted);">선택된 주소 데이터가 없습니다.</td></tr>`;
    if (countEl) countEl.textContent = '';
    document.getElementById('totalRowsCountText').textContent = '0건';
    document.getElementById('missingRowsCountText').textContent = '0건';
    return;
  }

  // 공통 타임스탬프 키 수집
  const timeSet = new Set();
  selectedDatasets.forEach(ds => {
    ds.processedData.forEach(p => timeSet.add(p.timestamp));
  });
  const allTimestamps = Array.from(timeSet).sort((a, b) => a - b);

  // 각 데이터셋별 dataMap 캐시 보장 (O(1) 초고속 조회)
  selectedDatasets.forEach(ds => {
    if (!ds.dataMap) {
      ds.dataMap = new Map();
      ds.processedData.forEach(p => ds.dataMap.set(p.timestamp, p));
    }
  });

  // 누락(isFilled) 타임스탬프 수집 (O(1) 맵 룩업 최적화)
  const missingTimestamps = allTimestamps.filter(ts => {
    return selectedDatasets.some(ds => {
      const match = ds.dataMap.get(ts);
      return match && match.isFilled;
    });
  });

  document.getElementById('totalRowsCountText').textContent = `${allTimestamps.length.toLocaleString()}건`;
  document.getElementById('missingRowsCountText').textContent = `${missingTimestamps.length.toLocaleString()}건`;

  // 보기 모드에 따라 타임스탬프 필터링
  const targetTimestamps = (AppState.tableViewMode === 'missing') ? missingTimestamps : allTimestamps;

  if (countEl) {
    countEl.textContent = AppState.tableViewMode === 'missing'
      ? `(누락/보간된 ${missingTimestamps.length.toLocaleString()}건 전체 표시)`
      : `(총 ${allTimestamps.length.toLocaleString()}분 시계열 중 최근 100건 표시)`;
  }

  // 동적 헤더 생성
  let thHtml = `<th style="width:50px;">순번</th><th>일시</th>`;
  selectedDatasets.forEach(ds => {
    thHtml += `<th><span style="color:${ds.color}">●</span> ${ds.name}</th>`;
    thHtml += `<th style="width:110px;">상태</th>`;
  });
  headerRow.innerHTML = thHtml;

  if (targetTimestamps.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="${2 + selectedDatasets.length * 2}" style="text-align:center; padding:30px; color:#15803d; font-weight:600;">
          🎉 누락되거나 결측된 항목이 없습니다. (100% 정상 계측 데이터)
        </td>
      </tr>
    `;
    return;
  }

  // 표시 목록
  const displayTimes = (AppState.tableViewMode === 'missing')
    ? targetTimestamps.slice().reverse()
    : targetTimestamps.slice(-100).reverse();

  let trHtml = '';
  displayTimes.forEach((ts, idx) => {
    const dateStr = formatDateTime(new Date(ts), false);
    const hasAnyMissing = selectedDatasets.some(ds => {
      const match = ds.dataMap.get(ts);
      return match && match.isFilled;
    });

    trHtml += `<tr class="${hasAnyMissing ? 'row-filled' : ''}">`;
    trHtml += `<td>${displayTimes.length - idx}</td><td style="font-weight:600;">${dateStr}</td>`;

    selectedDatasets.forEach(ds => {
      const match = ds.dataMap.get(ts);
      if (match) {
        const valText = `${match.pressure.toFixed(2)} ${AppState.unit}`;
        if (match.isFilled) {
          trHtml += `<td><strong style="color:${ds.color};">${valText}</strong> <span style="font-size:10.5px; color:#b45309; background:#fef3c7; padding:1px 4px; border-radius:3px;" title="처음 엑셀 원본에는 누락된 데이터입니다">(원본:누락)</span></td>`;
          trHtml += `<td><span class="badge-status badge-filled" title="${match.fillReason || ''}">⚠️ 보정값</span></td>`;
        } else {
          trHtml += `<td><strong style="color:${ds.color};">${valText}</strong></td>`;
          trHtml += `<td><span class="badge-status badge-normal">정상</span></td>`;
        }
      } else {
        trHtml += `<td style="color:#cbd5e1;">-</td><td>-</td>`;
      }
    });

    trHtml += `</tr>`;
  });

  tbody.innerHTML = trHtml;
}

/**
 * 상단 누락(결측) 항목 점검 요약 박스 업데이트
 */
function updateMissingSummaryBox(selectedDatasets) {
  const box = document.getElementById('missingSummaryBox');
  const listEl = document.getElementById('missingStreakList');
  if (!box || !listEl) return;

  if (selectedDatasets.length === 0) {
    box.style.display = 'none';
    return;
  }

  box.style.display = 'block';

  let totalFilledAll = 0;
  let html = '';

  selectedDatasets.forEach(ds => {
    const totalCount = ds.processedData.length;
    const filledCount = ds.filledCount || 0;
    totalFilledAll += filledCount;
    const normalCount = totalCount - filledCount;
    const rate = totalCount > 0 ? ((normalCount / totalCount) * 100).toFixed(1) : 100;

    let streakDesc = '';
    if (ds.missingStreaks && ds.missingStreaks.length > 0) {
      const streakItems = ds.missingStreaks.map(s => {
        return `• <strong>${s.start === s.end ? s.start : s.start + ' ~ ' + s.end}</strong> (${s.count}분간 누락 ➡️ 수압 ${s.pressure.toFixed(2)} ${AppState.unit}로 자동 보간)`;
      }).join('<br>');
      streakDesc = `<div style="margin-top:5px; font-size:12px; color:#92400e; padding-left:14px; line-height:1.5;">${streakItems}</div>`;
    }

    html += `
      <div class="missing-streak-item" style="flex-direction:column; align-items:flex-start;">
        <div style="display:flex; justify-content:space-between; width:100%; align-items:center; flex-wrap:wrap; gap:6px;">
          <div>
            <span style="color:${ds.color}; font-weight:700;">● ${ds.name}</span>:
            총 ${totalCount.toLocaleString()}분 중 정상 <strong>${normalCount.toLocaleString()}분</strong>,
            누락 보간 <strong style="color:#b45309;">${filledCount}분</strong>
            <span style="color:#64748b; font-size:11px;">(정상 수신율 ${rate}%)</span>
          </div>
          ${filledCount === 0 ? '<span class="badge-status badge-normal">100% 정상 수신</span>' : '<span class="badge-status badge-filled">결측치 보간 완료</span>'}
        </div>
        ${streakDesc}
      </div>
    `;
  });

  listEl.innerHTML = html;
}

/**
 * 정리된 시계열 + 누락점검 + 품질통계 다중 시트 통합 엑셀 다운로드
 */
function exportCombinedExcel() {
  const selectedDatasets = AppState.datasets.filter(ds => ds.selected && ds.processedData && ds.processedData.length > 0);
  if (selectedDatasets.length === 0) {
    showToast('내보낼 선택된 주소 데이터가 없습니다.', 'warning');
    return;
  }

  // 타임스탬프 수집
  const timeSet = new Set();
  selectedDatasets.forEach(ds => ds.processedData.forEach(p => timeSet.add(p.timestamp)));
  const allTimes = Array.from(timeSet).sort((a, b) => a - b);

  const wb = XLSX.utils.book_new();

  // -------------------------------------------------------------
  // Sheet 1: 수리학적_수두분석 (수두편차 · 동수두 · 손실수두)
  // -------------------------------------------------------------
  const headersHead = [
    '순번', '주소명', '수압계 기종', '차트/분석 표시상태', '수압계설치표고(m)', '정수장기준표고(m)',
    `계산적용 최대수압(${AppState.unit})`, `계산적용 최저수압(${AppState.unit})`,
    '최대수압 입력방식', '최저수압 입력방식',
    '수두편차(m)', '동수두(m)', '손실수두(m)', '수리학적 진단상태',
    '수두편차 산출공식', '동수두 산출공식', '손실수두 산출공식'
  ];
  const rowsHead = [headersHead];
  AppState.datasets.forEach((ds, idx) => {
    const m = calculateHeadMetrics(ds, AppState.plantElevation);
    rowsHead.push([
      idx + 1,
      ds.name,
      ds.gaugeTypeName || '최신형 수압계',
      ds.selected ? '표시 (ON)' : '숨김 (OFF)',
      m.elevation,
      m.plantElevation,
      m.effectiveMaxP !== null ? Number(m.effectiveMaxP.toFixed(2)) : '-',
      m.effectiveMinP !== null ? Number(m.effectiveMinP.toFixed(2)) : '-',
      m.isMaxCustomized ? '사용자 직접입력' : '실측 자동감지',
      m.isMinCustomized ? '사용자 직접입력' : (m.hasZeroShutoff ? '수압계 꺼짐(0) 제외 실측값' : '실측 자동감지'),
      m.headDiff !== null ? Number(m.headDiff.toFixed(2)) : '-',
      m.dynHead !== null ? Number(m.dynHead.toFixed(2)) : '-',
      m.lossHead !== null ? Number(m.lossHead.toFixed(2)) : '-',
      m.statusText,
      '(최대수압 - 최소수압) * 10',
      '수압계설치표고 + (최고수압 * 10)',
      '정수장표고 - 동수두'
    ]);
  });
  const wsHead = XLSX.utils.aoa_to_sheet(rowsHead);
  XLSX.utils.book_append_sheet(wb, wsHead, '수리학적_수두분석');

  // -------------------------------------------------------------
  // Sheet 2: 수압데이터_통합정리 (처음 누락수압 vs 보정 수압 병행 기록)
  // -------------------------------------------------------------
  const headers1 = ['순번', '일시(분단위)'];
  selectedDatasets.forEach(ds => {
    headers1.push(`${ds.name}_처음누락수압(${AppState.unit})`);
    headers1.push(`${ds.name}_보정수압(${AppState.unit})`);
    headers1.push(`${ds.name}_상태`);
  });

  const rows1 = [headers1];
  allTimes.forEach((ts, idx) => {
    const row = [idx + 1, formatDateTime(new Date(ts), false)];
    selectedDatasets.forEach(ds => {
      const match = ds.processedData.find(p => p.timestamp === ts);
      if (match) {
        row.push(match.rawPressure !== null ? match.rawPressure : ''); // 처음 누락수압 (누락시 빈칸)
        row.push(match.correctedPressure); // 보정해서 나오는 수압
        row.push(match.isFilled ? '누락보간' : '정상계측');
      } else {
        row.push('');
        row.push('');
        row.push('미측정');
      }
    });
    rows1.push(row);
  });

  const ws1 = XLSX.utils.aoa_to_sheet(rows1);
  XLSX.utils.book_append_sheet(wb, ws1, '수압데이터_통합정리');

  // -------------------------------------------------------------
  // Sheet 3: 누락항목_상세점검
  // -------------------------------------------------------------
  const headers2 = ['순번', '주소명', '누락일시(분)', `보간수압(${AppState.unit})`, '상태', '보간사유 및 세부내용'];
  const rows2 = [headers2];
  let missingIndex = 1;

  allTimes.forEach((ts) => {
    selectedDatasets.forEach(ds => {
      const match = ds.processedData.find(p => p.timestamp === ts);
      if (match && match.isFilled) {
        rows2.push([
          missingIndex++,
          ds.name,
          formatDateTime(new Date(ts), false),
          match.pressure,
          '누락보간',
          match.fillReason || '직전 수압값으로 채움'
        ]);
      }
    });
  });

  if (rows2.length === 1) {
    rows2.push([1, '전체', '누락 없음', '-', '정상', '선택된 모든 주소의 수압 데이터가 100% 정상 수신되었습니다.']);
  }

  const ws2 = XLSX.utils.aoa_to_sheet(rows2);
  XLSX.utils.book_append_sheet(wb, ws2, '누락항목_상세점검');

  // -------------------------------------------------------------
  // Sheet 4: 데이터품질_종합보고서
  // -------------------------------------------------------------
  const headers3 = [
    '순번', '주소명', '수압계 기종', '측정시작', '측정종료', '총데이터수(분)',
    '정상계측수', '누락보간수', '수신율(%)',
    `최고수압(${AppState.unit})`, `최저수압(${AppState.unit})`, `평균수압(${AppState.unit})`,
    '수압계설치표고(m)', '수두편차(m)', '동수두(m)', '손실수두(m)'
  ];
  const rows3 = [headers3];

  selectedDatasets.forEach((ds, idx) => {
    const total = ds.processedData.length;
    const filled = ds.filledCount || 0;
    const normal = total - filled;
    const rate = total > 0 ? ((normal / total) * 100).toFixed(2) : '100.00';

    let maxP = -Infinity, minP = Infinity, sumP = 0;
    ds.processedData.forEach(p => {
      if (p.pressure > maxP) maxP = p.pressure;
      if (p.pressure < minP) minP = p.pressure;
      sumP += p.pressure;
    });

    const startStr = ds.processedData.length > 0 ? ds.processedData[0].dateStr : '-';
    const endStr = ds.processedData.length > 0 ? ds.processedData[ds.processedData.length - 1].dateStr : '-';

    const m = calculateHeadMetrics(ds, AppState.plantElevation);

    rows3.push([
      idx + 1,
      ds.name,
      ds.gaugeTypeName || '최신형 수압계',
      startStr,
      endStr,
      total,
      normal,
      filled,
      rate + '%',
      maxP !== -Infinity ? maxP : '-',
      minP !== Infinity ? minP : '-',
      total > 0 ? (sumP / total).toFixed(2) : '-',
      m.elevation,
      m.headDiff !== null ? Number(m.headDiff.toFixed(2)) : '-',
      m.dynHead !== null ? Number(m.dynHead.toFixed(2)) : '-',
      m.lossHead !== null ? Number(m.lossHead.toFixed(2)) : '-'
    ]);
  });

  const ws3 = XLSX.utils.aoa_to_sheet(rows3);
  XLSX.utils.book_append_sheet(wb, ws3, '데이터품질_종합보고서');

  const filename = `수압_수두통합분석보고서_${formatDateTime(new Date()).replace(/[^0-9]/g, '')}.xlsx`;
  XLSX.writeFile(wb, filename);
  showToast(`통합 엑셀 보고서 [${filename}]가 다운로드되었습니다. (수두분석+정리데이터+누락점검+품질보고서 포함)`, 'success');
}

/**
 * 누락된 항목들만 별도로 추출한 엑셀 파일 다운로드
 */
function exportMissingOnlyExcel() {
  const selectedDatasets = AppState.datasets.filter(ds => ds.selected && ds.processedData && ds.processedData.length > 0);
  if (selectedDatasets.length === 0) {
    showToast('선택된 주소 데이터가 없습니다.', 'warning');
    return;
  }

  const wb = XLSX.utils.book_new();

  // 누락 항목 시트
  const headers = ['순번', '주소명', '누락일시(분)', `보간수압(${AppState.unit})`, '상태', '보간세부내용'];
  const rows = [headers];
  let missingIndex = 1;

  const timeSet = new Set();
  selectedDatasets.forEach(ds => ds.processedData.forEach(p => timeSet.add(p.timestamp)));
  const allTimes = Array.from(timeSet).sort((a, b) => a - b);

  allTimes.forEach((ts) => {
    selectedDatasets.forEach(ds => {
      const match = ds.processedData.find(p => p.timestamp === ts);
      if (match && match.isFilled) {
        rows.push([
          missingIndex++,
          ds.name,
          formatDateTime(new Date(ts), false),
          match.pressure,
          '누락보간',
          match.fillReason || '직전 수압값으로 채움'
        ]);
      }
    });
  });

  if (rows.length === 1) {
    rows.push([1, '전체', '누락 없음', '-', '정상', '선택된 주소의 수압 데이터에 누락 항목이 없습니다.']);
  }

  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, '누락항목_상세점검');

  const filename = `수압_누락항목점검_${formatDateTime(new Date()).replace(/[^0-9]/g, '')}.xlsx`;
  XLSX.writeFile(wb, filename);
  showToast(`누락 항목 엑셀 파일 [${filename}]이 다운로드되었습니다.`, 'success');
}

function exportCombinedCsv() {
  const selectedDatasets = AppState.datasets.filter(ds => ds.selected && ds.processedData && ds.processedData.length > 0);
  if (selectedDatasets.length === 0) {
    showToast('내보낼 데이터가 없습니다.', 'warning');
    return;
  }

  const timeSet = new Set();
  selectedDatasets.forEach(ds => ds.processedData.forEach(p => timeSet.add(p.timestamp)));
  const allTimes = Array.from(timeSet).sort((a, b) => a - b);

  let csv = '\uFEFF'; // UTF-8 BOM
  csv += '순번,일시';
  selectedDatasets.forEach(ds => csv += `,"${ds.name}(${AppState.unit})"`);
  csv += '\n';

  allTimes.forEach((ts, idx) => {
    csv += `${idx + 1},"${formatDateTime(new Date(ts), false)}"`;
    selectedDatasets.forEach(ds => {
      const match = ds.processedData.find(p => p.timestamp === ts);
      csv += `,${match ? match.pressure : ''}`;
    });
    csv += '\n';
  });

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `수압통합분석_${formatDateTime(new Date()).replace(/[^0-9]/g, '')}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('CSV 파일이 다운로드되었습니다.', 'success');
}

/* ========================================================
   10. 현실적인 3개 주소 다중 샘플 데이터 로더 & 예시 사진 생성기
   ======================================================== */

/**
 * 보고서용 예시 현장 사진 3종 생성 (위치도, 전경, 근경)
 */
function generateSamplePhotoUrls() {
  // 1) 위치도 지도 일러스트레이션 (Canvas)
  const cMap = document.createElement('canvas');
  cMap.width = 320; cMap.height = 200;
  const ctxM = cMap.getContext('2d');
  ctxM.fillStyle = '#f8fafc'; ctxM.fillRect(0, 0, 320, 200);
  ctxM.fillStyle = '#bae6fd'; ctxM.fillRect(0, 0, 80, 200);
  ctxM.fillStyle = '#f1f5f9'; ctxM.fillRect(80, 0, 240, 200);
  ctxM.strokeStyle = '#e2e8f0'; ctxM.lineWidth = 14;
  ctxM.beginPath(); ctxM.moveTo(80, 60); ctxM.lineTo(320, 60); ctxM.stroke();
  ctxM.beginPath(); ctxM.moveTo(180, 0); ctxM.lineTo(180, 200); ctxM.stroke();
  ctxM.strokeStyle = '#ec4899'; ctxM.lineWidth = 2.5;
  ctxM.beginPath(); ctxM.moveTo(80, 66); ctxM.lineTo(180, 66); ctxM.lineTo(180, 150); ctxM.stroke();
  ctxM.fillStyle = '#ef4444'; ctxM.beginPath(); ctxM.arc(180, 66, 6, 0, Math.PI * 2); ctxM.fill();
  ctxM.strokeStyle = '#ffffff'; ctxM.lineWidth = 2; ctxM.stroke();
  ctxM.fillStyle = '#334155'; ctxM.font = 'bold 12px sans-serif'; ctxM.fillText('측정지점 (가야로)', 110, 48);

  // 2) 전경 일러스트레이션 (Canvas)
  const cOver = document.createElement('canvas');
  cOver.width = 320; cOver.height = 200;
  const ctxO = cOver.getContext('2d');
  ctxO.fillStyle = '#e0f2fe'; ctxO.fillRect(0, 0, 320, 100);
  ctxO.fillStyle = '#475569'; ctxO.fillRect(40, 40, 260, 90);
  ctxO.fillStyle = '#ef4444'; ctxO.fillRect(60, 50, 220, 25);
  ctxO.fillStyle = '#ffffff'; ctxO.font = 'bold 13px sans-serif'; ctxO.fillText('스마트 상수도 현장 계측', 85, 67);
  ctxO.fillStyle = '#94a3b8'; ctxO.fillRect(0, 130, 320, 70);
  ctxO.fillStyle = '#64748b'; ctxO.fillRect(0, 160, 320, 40);
  ctxO.fillStyle = '#ffffff'; ctxO.font = 'bold 11px sans-serif'; ctxO.fillText('📍 현장 도로 전경 (작업 차량 및 계측 구역)', 20, 185);

  // 3) 근경 일러스트레이션 (Canvas)
  const cDet = document.createElement('canvas');
  cDet.width = 320; cDet.height = 200;
  const ctxD = cDet.getContext('2d');
  ctxD.fillStyle = '#e2e8f0'; ctxD.fillRect(0, 0, 320, 200);
  ctxD.strokeStyle = '#cbd5e1'; ctxD.lineWidth = 1;
  for (let x = 0; x < 320; x += 40) { ctxD.beginPath(); ctxD.moveTo(x, 0); ctxD.lineTo(x, 200); ctxD.stroke(); }
  for (let y = 0; y < 200; y += 40) { ctxD.beginPath(); ctxD.moveTo(0, y); ctxD.lineTo(320, y); ctxD.stroke(); }
  ctxD.fillStyle = '#dc2626'; ctxD.fillRect(100, 50, 40, 120);
  ctxD.beginPath(); ctxD.arc(120, 50, 25, Math.PI, 0); ctxD.fill();
  ctxD.fillStyle = '#b91c1c'; ctxD.fillRect(90, 80, 60, 18);
  ctxD.fillStyle = '#f8fafc'; ctxD.strokeStyle = '#475569'; ctxD.lineWidth = 2;
  ctxD.fillRect(160, 70, 55, 75); ctxD.strokeRect(160, 70, 55, 75);
  ctxD.fillStyle = '#0284c7'; ctxD.font = 'bold 10px sans-serif'; ctxD.fillText('수압계측', 166, 95);
  ctxD.fillStyle = '#1e293b'; ctxD.font = 'bold 13px sans-serif'; ctxD.fillText('4.9 kgf', 165, 120);
  ctxD.fillStyle = '#334155'; ctxD.font = 'bold 11px sans-serif'; ctxD.fillText('소화전 직결 수압계 근경', 20, 185);

  return {
    location: cMap.toDataURL('image/png'),
    overview: cOver.toDataURL('image/png'),
    detail: cDet.toDataURL('image/png')
  };
}

function loadMultiSampleData() {
  showToast('3개 주소(삼계동, 반포동, 잠실동)의 최대 7일간(일주일) 실측 데이터를 로드하는 중입니다...', 'info');

  setTimeout(() => {
    const sampleProfiles = [
      {
        name: '삼계동 1418-2 (북부 3P1 소화전)',
        base: 4.88,
        minH: 0,
        maxH: 23,
        noise: 0.1,
        elevation: 82.5,
        reportMeta: {
          branchCode: '북부 3P1',
          location: '삼계동 1418-2',
          elevation: 82.5,
          blockLarge: '삼계정수장',
          reservoirName: '삼계정수장',
          blockMedium: '동지역',
          blockSmall: '북부8',
          hwl: 85.2,
          lwl: 80.2,
          measureDate: '25-11-05',
          measureInterval: '5분',
          facility: '소화전',
          pipeDiameter: '100',
          maxDynHead: 82.6,
          minDynHead: 80.5
        }
      },
      { name: '서울시 서초구 반포동 456 (평균 수압 지역)', base: 3.5, minH: 8, maxH: 3, noise: 0.25, elevation: 18.0 },
      { name: '서울시 송파구 잠실동 789 (고수압 지역)', base: 5.5, minH: 7, maxH: 4, noise: 0.3, elevation: 12.0 }
    ];

    const now = new Date();
    // 7일 전 자정(00:00:00)부터 오늘(23:59:00)까지 최대 7일(일주일) 시뮬레이션
    const startTime = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0);
    const endTime = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 0);

    AppState.datasets = [];
    AppState.plantElevation = 103.0;
    AppState.reportGraphDays = 7;
    AppState.reportGraphStartTime = new Date(startTime.getTime());
    AppState.reportGraphEndTime = new Date(endTime.getTime());
    localStorage.setItem('plantElevation', 103.0);
    const plantElevInput = document.getElementById('inputPlantElevation');
    if (plantElevInput) plantElevInput.value = 103.0;

    const samplePhotos = generateSamplePhotoUrls();

    sampleProfiles.forEach((profile, pIdx) => {
      const rawRows = [
        ['순번', '수압(kgf/cm²)', '유량(m³/h)', '배터리(%)', '데이터등록일']
      ];

      let curMs = startTime.getTime();
      let rowIdx = 1;

      while (curMs <= endTime.getTime()) {
        const d = new Date(curMs);
        const hour = d.getHours();
        const dayOfWeek = d.getDay();
        const isWeekend = (dayOfWeek === 0 || dayOfWeek === 6);

        // 수압 주기 (야간 고수압, 아침/저녁 생활용수 저수압, 주말 패턴 차이)
        let pressure = profile.base;
        if (hour >= 1 && hour <= 5) pressure += (pIdx === 0 ? 0.12 : 0.85);
        else if ((hour >= 7 && hour <= 9) || (hour >= 18 && hour <= 21)) pressure -= (pIdx === 0 ? 0.09 : 0.72);
        
        if (isWeekend) {
          // 주말에는 피크 사용 시간이 1~2시간 지연되는 자연스러운 패턴
          if (hour >= 9 && hour <= 12) pressure -= (pIdx === 0 ? 0.05 : 0.3);
        }

        // 현실적인 노이즈
        pressure += (Math.random() - 0.5) * profile.noise;
        pressure = Number(Math.max(0.5, pressure).toFixed(2));

        rawRows.push([
          rowIdx++,
          pressure, // B열
          Number((15 + Math.random() * 5).toFixed(1)),
          98,
          formatDateTime(d, true) // E열 (초단위 포함)
        ]);

        // 1분 간격 (일부 결측 시뮬레이션)
        let stepSec = 60;
        if (Math.random() < 0.005) {
          stepSec = 180 + Math.floor(Math.random() * 240); // 간헐적 3~7분 결측
        }
        curMs += stepSec * 1000;
      }

      const meta = profile.reportMeta ? JSON.parse(JSON.stringify(profile.reportMeta)) : {
        branchCode: '북부 3P1',
        location: profile.name.split(' (')[0],
        elevation: profile.elevation
      };

      if (pIdx === 0) {
        meta.photos = samplePhotos;
        meta.photosMeta = {
          location: { scale: 1.0, fit: 'cover', posX: 0, posY: 0 },
          overview: { scale: 1.0, fit: 'cover', posX: 0, posY: 0 },
          detail: { scale: 1.0, fit: 'cover', posX: 0, posY: 0 }
        };
      }

      const newDs = {
        id: 'ds_sample_' + pIdx,
        name: profile.name,
        rawRows: rawRows,
        gaugeType: 'type1',
        gaugeTypeName: '최신형 수압계 (B:수압 / E:등록일)',
        columnPressureIdx: 1, // B열
        columnDateIdx: 4,     // E열
        selected: true,
        elevation: profile.elevation,
        customMaxP: null,
        customMinP: null,
        color: COLOR_PALETTE[pIdx],
        reportMeta: meta,
        createdAt: new Date().toISOString()
      };

      AppState.datasets.push(newDs);
      DB.save(newDs);
    });

    AppState.selectedReportDsId = AppState.datasets[0].id;
    recalculateAllDatasets();
    renderAll();
    showToast('최신형 3개 주소 실측 샘플 데이터가 등록되었습니다! (수두편차·동수두·손실수두 자동 산출)', 'success');
  }, 100);
}

/**
 * 2종 수압계 실측 샘플 데이터 로드 (B열: 일자, C열: 수압계)
 * - dataSeq, 일자, 수압계 포맷
 * - 최신형 샘플과 같은 시간대(7일간)로 생성하여 차트에서 즉시 동시 비교 가능!
 */
function loadGauge2SampleData() {
  showToast('2종 수압계(B열: 일자, C열: 수압계) 실측 샘플 데이터를 생성 중입니다...', 'info');

  setTimeout(() => {
    // 기존 데이터셋이 있으면 그 시작/종료 일시를 맞추고, 없으면 최근 7일
    let startTime, endTime;
    if (AppState.datasets.length > 0 && AppState.minTime && AppState.maxTime) {
      startTime = new Date(AppState.minTime.getTime());
      endTime = new Date(AppState.maxTime.getTime());
    } else {
      const now = new Date();
      startTime = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0);
      endTime = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 0);
    }

    const rawRows = [
      ['dataSeq', '일자', '수압계'] // A열: dataSeq, B열: 일자, C열: 수압계
    ];

    let curMs = startTime.getTime();
    let rowIdx = 1;
    const baseP = 6.25;

    while (curMs <= endTime.getTime()) {
      const d = new Date(curMs);
      const hour = d.getHours();

      // 수압 변동 패턴 (야간 상승, 주간 하강)
      let pressure = baseP;
      if (hour >= 1 && hour <= 5) pressure += 0.55;
      else if ((hour >= 7 && hour <= 9) || (hour >= 18 && hour <= 21)) pressure -= 0.65;
      
      // 현실적인 미세 변동 노이즈
      pressure += (Math.random() - 0.5) * 0.22;
      pressure = Number(Math.max(1.0, pressure).toFixed(3));

      rawRows.push([
        rowIdx++,
        formatDateTime(d, true), // B열: 일자 (YYYY-MM-DD HH:mm:ss)
        pressure                 // C열: 수압계
      ]);

      // 1분 간격
      let stepSec = 60;
      if (Math.random() < 0.004) {
        stepSec = 180 + Math.floor(Math.random() * 300); // 간헐적 3~8분 결측
      }
      curMs += stepSec * 1000;
    }

    const colorIdx = (AppState.datasets.length + 3) % COLOR_PALETTE.length;
    const newDs = {
      id: 'ds_gauge2_' + Date.now(),
      name: '2종수압계 (내외동 567 소화전)',
      rawRows: rawRows,
      gaugeType: 'type2',
      gaugeTypeName: '2종 수압계 (B:일자 / C:수압)',
      columnPressureIdx: 2, // C열
      columnDateIdx: 1,     // B열
      selected: true,
      elevation: 35.0,
      customMaxP: null,
      customMinP: null,
      color: COLOR_PALETTE[colorIdx],
      createdAt: new Date().toISOString()
    };

    AppState.datasets.push(newDs);
    DB.save(newDs);

    recalculateAllDatasets();
    renderAll();
    showToast('📡 2종 수압계(B열 일자, C열 수압) 실측 샘플이 성공적으로 추가되었습니다! 최신형과 동시 비교됩니다.', 'success');
  }, 100);
}

function downloadSampleExcel() {
  const sampleDs = AppState.datasets.find(d => d.gaugeType === 'type1') || AppState.datasets[0] || null;
  let rows;
  if (sampleDs && sampleDs.rawRows) {
    rows = sampleDs.rawRows;
  } else {
    rows = [
      ['순번', '수압(kgf/cm²)', '유량(m³/h)', '배터리(%)', '데이터등록일'],
      [1, 3.45, 15.2, 98, '2026-09-28 09:00:15'],
      [2, 3.48, 15.1, 98, '2026-09-28 09:00:45'],
      [3, 3.50, 15.4, 98, '2026-09-28 09:01:20']
    ];
  }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '수압원장');
  XLSX.writeFile(wb, '최신형_수압자료_샘플_B열수압_E열등록일.xlsx');
  showToast('최신형 샘플 엑셀 파일이 다운로드되었습니다.', 'success');
}

/**
 * 2종 수압계 CSV 샘플 파일 다운로드 (dataSeq, 일자, 수압계)
 */
function downloadGauge2Sample() {
  const sampleDs = AppState.datasets.find(d => d.gaugeType === 'type2') || null;
  let rows;
  if (sampleDs && sampleDs.rawRows) {
    rows = sampleDs.rawRows;
  } else {
    rows = [
      ['dataSeq', '일자', '수압계'],
      [1, '2026-10-29 15:20:45', 6.549],
      [2, '2026-10-29 15:21:45', 6.562],
      [3, '2026-10-29 15:22:45', 6.577],
      [4, '2026-10-29 15:23:45', 6.552],
      [5, '2026-10-29 15:24:45', 6.472]
    ];
  }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const csvContent = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob(["\uFEFF" + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = '2종_수압계_샘플_B열일자_C열수압.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('2종 수압계(B열 일자, C열 수압) 샘플 CSV 파일이 다운로드되었습니다.', 'success');
}

function populateModalColumnSelectors() {
  const pSel = document.getElementById('modalColPressure');
  const dSel = document.getElementById('modalColDate');
  if (!pSel || !dSel) return;

  pSel.innerHTML = '';
  dSel.innerHTML = '';

  for (let i = 0; i < 26; i++) {
    const letter = String.fromCharCode(65 + i);
    const optP = new Option(`${letter}열 (${i + 1}번째)`, i);
    const optD = new Option(`${letter}열 (${i + 1}번째)`, i);
    if (i === AppState.defaultColPressure) optP.selected = true;
    if (i === AppState.defaultColDate) optD.selected = true;
    pSel.add(optP);
    dSel.add(optD);
  }

  // 라디오 상태 동기화
  const currentMode = AppState.gaugeDetectionMode || 'auto';
  const radio = document.querySelector(`input[name="gaugeModeRadio"][value="${currentMode}"]`);
  if (radio) radio.checked = true;

  updateModalRadioUI(currentMode);

  // 라디오 클릭 이벤트
  document.querySelectorAll('input[name="gaugeModeRadio"]').forEach(r => {
    r.onchange = (e) => {
      const mode = e.target.value;
      updateModalRadioUI(mode);
      if (mode === 'type1') {
        pSel.value = 1; // B열
        dSel.value = 4; // E열
      } else if (mode === 'type2') {
        pSel.value = 2; // C열
        dSel.value = 1; // B열
      }
    };
  });
}

function updateModalRadioUI(mode) {
  const cards = {
    auto: document.getElementById('cardModeAuto'),
    type1: document.getElementById('cardModeType1'),
    type2: document.getElementById('cardModeType2'),
    custom: document.getElementById('cardModeCustom')
  };

  Object.keys(cards).forEach(k => {
    if (cards[k]) {
      if (k === mode) {
        cards[k].style.borderColor = '#2563eb';
        cards[k].style.backgroundColor = '#eff6ff';
        cards[k].style.boxShadow = '0 0 0 1px #2563eb';
      } else {
        cards[k].style.borderColor = '#cbd5e1';
        cards[k].style.backgroundColor = '#ffffff';
        cards[k].style.boxShadow = 'none';
      }
    }
  });

  const customWrap = document.getElementById('customColumnSelectWrap');
  if (customWrap) {
    if (mode === 'custom') {
      customWrap.style.display = 'block';
      customWrap.style.opacity = '1';
    } else {
      customWrap.style.display = 'block';
      customWrap.style.opacity = '0.75';
    }
  }
}

function saveModalColumnSetting() {
  const modal = document.getElementById('columnModal');
  const selectedRadio = document.querySelector('input[name="gaugeModeRadio"]:checked');
  const mode = selectedRadio ? selectedRadio.value : 'auto';

  let pCol = parseInt(document.getElementById('modalColPressure').value, 10);
  let dCol = parseInt(document.getElementById('modalColDate').value, 10);

  if (mode === 'type1') {
    pCol = 1; dCol = 4;
  } else if (mode === 'type2') {
    pCol = 2; dCol = 1;
  }

  AppState.gaugeDetectionMode = mode;
  AppState.defaultColPressure = pCol;
  AppState.defaultColDate = dCol;

  localStorage.setItem('gaugeDetectionMode', mode);
  localStorage.setItem('defaultColPressure', pCol);
  localStorage.setItem('defaultColDate', dCol);

  if (modal) modal.classList.remove('active');

  const modeNames = {
    auto: '스마트 자동 감지 (최신형 & 2종 동시 병행)',
    type1: '최신형 수압계 기본 (B:수압 / E:등록일)',
    type2: '2종 수압계 기본 (B:일자 / C:수압)',
    custom: `직접 지정 (${String.fromCharCode(65 + pCol)}열 수압 / ${String.fromCharCode(65 + dCol)}열 일자)`
  };

  showToast(`수압계 설정이 [${modeNames[mode]}]으로 저장되었습니다.`, 'success');
}

function showToast(message, type = 'info') {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.className = `toast show ${type}`;
  clearTimeout(window._toastTimeout);
  window._toastTimeout = setTimeout(() => {
    toast.className = 'toast';
  }, 3500);
}

/**
 * 차트 화면을 고해상도 JPG 이미지 파일로 다운로드
 */
function exportChartJpg() {
  if (!AppState.chart) {
    showToast('저장할 차트가 없습니다.', 'warning');
    return;
  }
  try {
    const dataUrl = AppState.chart.getDataURL({
      type: 'jpeg',
      pixelRatio: 2, // 2배 고해상도
      backgroundColor: '#ffffff' // 순백색 배경
    });
    const a = document.createElement('a');
    a.href = dataUrl;
    const ts = formatDateTime(new Date()).replace(/[^0-9]/g, '');
    a.download = `수압분석차트_${ts}.jpg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast('차트가 고해상도 JPG 이미지 파일로 저장되었습니다.', 'success');
  } catch (err) {
    console.error('JPG 내보내기 실패:', err);
    showToast('JPG 이미지 저장 중 오류가 발생했습니다.', 'error');
  }
}

/* ========================================================
   7. 카테고리 3: 수압측정조사 결과표 (공식 보고서 A4 출력 시스템)
   ======================================================== */

/**
 * 보고서 지표 및 메타데이터 계산
 */
function calculateReportMetrics(dataset, plantElevation) {
  if (!dataset) return null;

  if (!dataset.reportMeta) {
    dataset.reportMeta = {};
  }
  const rm = dataset.reportMeta;

  const branchCode = (rm.branchCode !== undefined && rm.branchCode !== '')
    ? rm.branchCode
    : (dataset.name ? dataset.name.split(' (')[0] : '북부 3P1');
  const location = rm.location !== undefined ? rm.location : '';
  const elev = (rm.elevation !== undefined && !isNaN(rm.elevation))
    ? Number(rm.elevation)
    : ((dataset.elevation !== undefined && !isNaN(dataset.elevation) && dataset.elevation !== null) ? Number(dataset.elevation) : 82.5);
  const blockLarge = rm.blockLarge !== undefined ? rm.blockLarge : '삼계정수장';
  const reservoirName = rm.reservoirName !== undefined ? rm.reservoirName : '삼계정수장';
  const blockMedium = rm.blockMedium !== undefined ? rm.blockMedium : '동지역';
  const blockSmall = rm.blockSmall !== undefined ? rm.blockSmall : '북부8';
  const hwl = (rm.hwl !== undefined && !isNaN(rm.hwl)) ? Number(rm.hwl) : (plantElevation || 85.2);
  const lwl = (rm.lwl !== undefined && !isNaN(rm.lwl)) ? Number(rm.lwl) : 80.2;

  const allProcessed = dataset.processedData || [];

  // ========================================================
  // 1. 고유 날짜(Available Dates) 목록 추출 (24시간 패턴용)
  // ========================================================
  const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
  const dateMap = new Map();
  allProcessed.forEach(p => {
    if (p.timestamp) {
      const d = new Date(p.timestamp);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const key = `${yyyy}-${mm}-${dd}`;
      if (!dateMap.has(key)) {
        dateMap.set(key, {
          dateStr: key,
          label: `${key} (${dayNames[d.getDay()]})`,
          shortLabel: `${mm}/${dd} (${dayNames[d.getDay()]})`,
          year: yyyy,
          month: d.getMonth() + 1,
          day: d.getDate(),
          sampleMs: d.getTime(),
          count: 1
        });
      } else {
        dateMap.get(key).count++;
      }
    }
  });

  const availableDates = Array.from(dateMap.values()).sort((a, b) => a.sampleMs - b.sampleMs);

  // ========================================================
  // 2. 상단 수압연속 그래프 기간 및 포인트 산출 (최대 7일까지 설정)
  // ========================================================
  let firstDataMs = (allProcessed.length > 0) ? allProcessed[0].timestamp : Date.now();
  let lastDataMs = (allProcessed.length > 0) ? allProcessed[allProcessed.length - 1].timestamp : firstDataMs;

  let graphStartMs = firstDataMs;
  let graphEndMs = lastDataMs;

  const daysSetting = AppState.reportGraphDays !== undefined ? AppState.reportGraphDays : 7;

  if (AppState.reportGraphStartTime && AppState.reportGraphEndTime) {
    graphStartMs = AppState.reportGraphStartTime.getTime();
    graphEndMs = AppState.reportGraphEndTime.getTime();
    // 사용자가 자유롭게 기간을 선택하더라도 최대 7일(168시간) 제한 준수
    const maxSpanMs = 7 * 24 * 3600 * 1000;
    if (graphEndMs - graphStartMs > maxSpanMs) {
      graphEndMs = graphStartMs + maxSpanMs;
    }
  } else if (daysSetting === 'all') {
    graphStartMs = firstDataMs;
    graphEndMs = Math.min(lastDataMs, firstDataMs + 7 * 24 * 3600 * 1000);
  } else {
    // 1, 2, 3, 5, 7일 등 (최대 7일 지원)
    const dCount = Math.min(7, Number(daysSetting) || 7);
    const durMs = dCount * 24 * 3600 * 1000;
    graphStartMs = firstDataMs;
    graphEndMs = Math.min(lastDataMs, firstDataMs + durMs);
  }

  // 상단 그래프에 표시할 데이터 포인트 (최대 7일간)
  let graphPointsToUse = allProcessed.filter(p => p.timestamp >= graphStartMs && p.timestamp <= graphEndMs);
  if (graphPointsToUse.length === 0) {
    graphPointsToUse = allProcessed;
  }

  // 상단 그래프 표시 기간 텍스트 (상세 및 콤팩트 버전 - 헤더 칸 넘침 방지)
  const gStartD = new Date(graphStartMs);
  const gEndD = new Date(graphEndMs);
  const durHours = ((graphEndMs - graphStartMs) / 3600000).toFixed(1);
  const durDays = ((graphEndMs - graphStartMs) / (24 * 3600000)).toFixed(1);
  const gStartStr = formatDateTime(gStartD, false);
  const gEndStr = formatDateTime(gEndD, false);
  const graphPeriodText = `${gStartStr} ~ ${gEndStr} (${durDays}일간 / ${durHours}h)`;

  // 헤더 칸 넘침 방지용 콤팩트 기간 텍스트 (예: 10/22 ~ 10/28 (7일))
  const sMmDd = gStartStr.slice(5, 10);
  const eMmDd = gEndStr.slice(5, 10);
  let compactPeriodText = '';
  if (sMmDd === eMmDd) {
    compactPeriodText = `${sMmDd} (${durHours}h)`;
  } else {
    compactPeriodText = `${sMmDd} ~ ${eMmDd} (${Math.round(durDays)}일)`;
  }

  // 상단 툴바 배지 실시간 동기화
  const badge = document.getElementById('reportFilterRangeBadge');
  if (badge) {
    badge.textContent = `${durDays}일간 (${sMmDd} ~ ${eMmDd})`;
  }

  // ========================================================
  // 3. 24시간 수압패턴 기준일 (내가 선택한 하루)
  // ========================================================
  let selectedPatternDate = rm.selectedPatternDate || AppState.reportSelectedDate;

  // 유효성 체크
  if (!selectedPatternDate || !availableDates.some(d => d.dateStr === selectedPatternDate)) {
    // 그래프 기간 내에 포함된 첫 날짜를 기본값으로 선택
    const insideGraphDates = availableDates.filter(d => d.sampleMs >= graphStartMs - 86400000 && d.sampleMs <= graphEndMs + 86400000);
    if (insideGraphDates.length > 0) {
      selectedPatternDate = insideGraphDates[0].dateStr;
    } else if (availableDates.length > 0) {
      selectedPatternDate = availableDates[0].dateStr;
    } else {
      const today = new Date();
      selectedPatternDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    }
  }

  rm.selectedPatternDate = selectedPatternDate;
  AppState.reportSelectedDate = selectedPatternDate;

  const foundDateObj = availableDates.find(d => d.dateStr === selectedPatternDate);
  const selectedPatternDateLabel = foundDateObj ? foundDateObj.label : selectedPatternDate;

  // ========================================================
  // 4. 선택한 그 하루의 24개 시간(0시~23시) 평균 수압 산출
  // ========================================================
  const [pYear, pMonth, pDay] = selectedPatternDate.split('-').map(Number);
  const dayStartMs = new Date(pYear, pMonth - 1, pDay, 0, 0, 0, 0).getTime();
  const dayEndMs = new Date(pYear, pMonth - 1, pDay, 23, 59, 59, 999).getTime();

  const patternDayPoints = allProcessed.filter(p => p.timestamp >= dayStartMs && p.timestamp <= dayEndMs);

  // 0시부터 23시까지 24시간 슬롯
  const sequenceHours = Array.from({ length: 24 }, (_, i) => i);
  const customHourly = (rm.customHourlyByDate && rm.customHourlyByDate[selectedPatternDate]) || rm.customHourly || {};
  const hourlyData = [];

  // 하루 전체 평균
  const dayAvg = (patternDayPoints.length > 0)
    ? (patternDayPoints.reduce((sum, p) => sum + p.pressure, 0) / patternDayPoints.length)
    : 4.8;

  for (let h = 0; h < 24; h++) {
    // 수동 수정값이 있으면 최우선
    if (customHourly[h] !== undefined && customHourly[h] !== null && !isNaN(customHourly[h])) {
      hourlyData.push(Number(Number(customHourly[h]).toFixed(1)));
      continue;
    }

    const hPts = patternDayPoints.filter(p => {
      const d = new Date(p.timestamp);
      return d.getHours() === h;
    });

    if (hPts.length > 0) {
      const avg = hPts.reduce((sum, p) => sum + p.pressure, 0) / hPts.length;
      hourlyData.push(Number(avg.toFixed(1)));
    } else {
      hourlyData.push(Number(dayAvg.toFixed(1)));
    }
  }

  // ========================================================
  // 5. 통계 지표 및 측정일자 산출 (선택된 하루 실측 기준)
  // ========================================================
  const statsPoints = (patternDayPoints.length > 0) ? patternDayPoints : graphPointsToUse;

  let rawMaxP = -Infinity;
  let rawMinP = Infinity;
  let validMinP = Infinity;
  let maxTime = '00:00';
  let minTime = '00:00';
  let sumP = 0;
  let countP = 0;

  if (statsPoints.length > 0) {
    for (const p of statsPoints) {
      const val = p.pressure;
      sumP += val;
      countP++;

      const dateStr = p.dateStr || (p.timestamp ? formatDateTime(new Date(p.timestamp), false) : '');
      const timePart = dateStr.includes(' ') ? dateStr.split(' ')[1] : (dateStr || '00:00');

      if (val > rawMaxP) {
        rawMaxP = val;
        maxTime = timePart;
      }
      if (val < rawMinP) {
        rawMinP = val;
      }
      if (val > 0.05 && val < validMinP) {
        validMinP = val;
        minTime = timePart;
      }
    }
  }

  const detectedMaxP = rawMaxP !== -Infinity ? rawMaxP : (patternDayPoints.length > 0 ? Math.max(...hourlyData) : 5.0);
  const detectedMinP = validMinP !== Infinity ? validMinP : (rawMinP !== Infinity ? rawMinP : (patternDayPoints.length > 0 ? Math.min(...hourlyData) : 4.8));
  const avgPressure = countP > 0 ? (sumP / countP) : dayAvg;

  // 측정일자 (선택된 하루의 날짜로 자동 표기, 직접 수정 가능)
  const autoMeasureDate = `${String(pYear).slice(-2)}-${String(pMonth).padStart(2, '0')}-${String(pDay).padStart(2, '0')}`;
  const measureDate = rm.measureDate !== undefined ? rm.measureDate : autoMeasureDate;
  const measureInterval = rm.measureInterval !== undefined ? rm.measureInterval : (AppState.intervalMinutes ? `${AppState.intervalMinutes}분` : '5분');
  const facility = rm.facility !== undefined ? rm.facility : '소화전';
  const pipeDiameter = rm.pipeDiameter !== undefined ? rm.pipeDiameter : '100';

  const isMaxCustom = (rm.customMaxP !== undefined && !isNaN(rm.customMaxP)) || (dataset.customMaxP !== undefined && dataset.customMaxP !== null && !isNaN(dataset.customMaxP));
  const isMinCustom = (rm.customMinP !== undefined && !isNaN(rm.customMinP)) || (dataset.customMinP !== undefined && dataset.customMinP !== null && !isNaN(dataset.customMinP));

  const effectiveMaxP = (rm.customMaxP !== undefined && !isNaN(rm.customMaxP))
    ? Number(rm.customMaxP)
    : ((dataset.customMaxP !== undefined && dataset.customMaxP !== null && !isNaN(dataset.customMaxP)) ? Number(dataset.customMaxP) : detectedMaxP);

  const effectiveMinP = (rm.customMinP !== undefined && !isNaN(rm.customMinP))
    ? Number(rm.customMinP)
    : ((dataset.customMinP !== undefined && dataset.customMinP !== null && !isNaN(dataset.customMinP)) ? Number(dataset.customMinP) : detectedMinP);

  const autoMaxDynHead = elev + (effectiveMaxP * 10);
  const autoMinDynHead = elev + (effectiveMinP * 10);
  const maxDynHead = (rm.customMaxDynHead !== undefined && !isNaN(rm.customMaxDynHead)) ? Number(rm.customMaxDynHead) : autoMaxDynHead;
  const minDynHead = (rm.customMinDynHead !== undefined && !isNaN(rm.customMinDynHead)) ? Number(rm.customMinDynHead) : autoMinDynHead;
  const headDiff = maxDynHead - minDynHead;
  const lossHead = hwl - maxDynHead;
  const pressureDiff = (effectiveMaxP - effectiveMinP);

  const reportYMin = (rm.reportYMin !== undefined && !isNaN(rm.reportYMin)) ? Number(rm.reportYMin) : 0.0;
  const reportYMax = (rm.reportYMax !== undefined && !isNaN(rm.reportYMax)) ? Number(rm.reportYMax) : 8.0;

  const matrixOverrides = rm.matrixOverrides || {};
  const matrix = {
    min: {
      low: matrixOverrides['min_low'] !== undefined ? matrixOverrides['min_low'] : (effectiveMinP < 1.5),
      rec: matrixOverrides['min_rec'] !== undefined ? matrixOverrides['min_rec'] : (effectiveMinP >= 1.5 && effectiveMinP <= 4.5),
      std: matrixOverrides['min_std'] !== undefined ? matrixOverrides['min_std'] : (effectiveMinP <= 7.1),
      high: matrixOverrides['min_high'] !== undefined ? matrixOverrides['min_high'] : (effectiveMinP > 7.1)
    },
    max: {
      low: matrixOverrides['max_low'] !== undefined ? matrixOverrides['max_low'] : (effectiveMaxP < 1.5),
      rec: matrixOverrides['max_rec'] !== undefined ? matrixOverrides['max_rec'] : (effectiveMaxP >= 1.5 && effectiveMaxP <= 4.5),
      std: matrixOverrides['max_std'] !== undefined ? matrixOverrides['max_std'] : (effectiveMaxP <= 7.1),
      high: matrixOverrides['max_high'] !== undefined ? matrixOverrides['max_high'] : (effectiveMaxP > 7.1)
    }
  };

  const photos = rm.photos || { location: null, overview: null, detail: null };
  const photosMeta = rm.photosMeta || {};

  return {
    branchCode,
    location,
    elevation: elev,
    blockLarge,
    reservoirName,
    blockMedium,
    blockSmall,
    hwl,
    lwl,
    measureDate,
    measureInterval,
    facility,
    pipeDiameter,
    avgPressure,
    effectiveMaxP,
    effectiveMinP,
    maxTime,
    minTime,
    headDiff,
    maxDynHead,
    minDynHead,
    lossHead,
    pressureDiff,
    startHour: 0,
    sequenceHours,
    hourlyData,
    matrix,
    photos,
    photosMeta,
    pointsToUse: graphPointsToUse,
    graphPointsToUse,
    graphPeriodText,
    compactPeriodText,
    graphStartMs,
    graphEndMs,
    availableDates,
    selectedPatternDate,
    selectedPatternDateLabel,
    reportYMin,
    reportYMax
  };
}

/**
 * 보고서 상단 요약 셀용 미니 수리학적 다이어그램 SVG 생성
 */
function generateReportMiniDiagramSvg(dataset, plantElevation, width = 120, height = 108) {
  const m = calculateReportMetrics(dataset, plantElevation);
  const elev = m.elevation;
  const maxP = m.effectiveMaxP;
  const minP = m.effectiveMinP;
  const dynHead = m.maxDynHead;
  const minDynHead = m.minDynHead;
  const hwl = m.hwl;

  const uid = 'rpt_mini_' + (dataset.id ? String(dataset.id).replace(/[^a-zA-Z0-9_-]/g, '_') : 'ds');

  const padTop = 15;
  const padBottom = 12;
  const padLeft = 6;
  const padRight = 4;
  const drawH = height - padTop - padBottom;
  const yZero = height - padBottom;

  const maxHead = Math.max(hwl, dynHead, elev + 45, 60) * 1.08;
  const getY = (h) => yZero - (Math.max(0, h) / maxHead) * drawH;

  const yPlant = getY(hwl);
  const yDynTop = getY(dynHead);
  const yGlTop = getY(elev);
  const yMinDyn = getY(minDynHead);
  const yStdHigh = getY(elev + 45); // 4.5
  const yStdLow = getY(elev + 15);  // 1.5

  const wColL = 28;
  const xColL = 8;
  const cxColL = xColL + wColL / 2;
  const hGl = Math.max(2, yZero - yGlTop);
  const hPress = Math.max(2, yGlTop - yDynTop);

  const wColR = 10;
  const xColR = 80;
  const cxColR = xColR + wColR / 2;
  const barTop = Math.min(yDynTop, yMinDyn);
  const barH = Math.max(3, Math.abs(yMinDyn - yDynTop));

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" style="width:100%; max-width:${width}px; height:${height}px; display:block; margin:0 auto; user-select:none; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Pretendard', sans-serif;">
      <defs>
        <linearGradient id="${uid}_press" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#38bdf8"/>
          <stop offset="100%" stop-color="#0284c7"/>
        </linearGradient>
        <linearGradient id="${uid}_gl" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#64748b"/>
          <stop offset="100%" stop-color="#334155"/>
        </linearGradient>
        <linearGradient id="${uid}_bar" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#6366f1"/>
          <stop offset="100%" stop-color="#2563eb"/>
        </linearGradient>
      </defs>

      <!-- 지반고 가이드선 -->
      <line x1="${xColL + wColL}" y1="${yGlTop.toFixed(1)}" x2="${xColR + wColR + 6}" y2="${yGlTop.toFixed(1)}" stroke="#cbd5e1" stroke-width="0.8" stroke-dasharray="2,2"/>

      <!-- 좌측 기둥: G.L 지반고 -->
      <rect x="${xColL}" y="${yGlTop.toFixed(1)}" width="${wColL}" height="${hGl.toFixed(1)}" fill="url(#${uid}_gl)" rx="2"/>
      <text x="${cxColL}" y="${(yGlTop + hGl / 2 + 2.5).toFixed(1)}" fill="#ffffff" font-size="7.5" font-weight="700" text-anchor="middle">G.L</text>

      <!-- 좌측 기둥: 수압 수두 -->
      <rect x="${xColL}" y="${yDynTop.toFixed(1)}" width="${wColL}" height="${hPress.toFixed(1)}" fill="url(#${uid}_press)" rx="2"/>
      <text x="${cxColL}" y="${(yDynTop + hPress / 2 + 2.5).toFixed(1)}" fill="#ffffff" font-size="7.5" font-weight="700" text-anchor="middle">수압</text>

      <!-- 상단 배수지 H.W.L 라인 & 텍스트 -->
      <line x1="${xColL - 2}" y1="${yPlant.toFixed(1)}" x2="${xColL + wColL + 2}" y2="${yPlant.toFixed(1)}" stroke="#1e40af" stroke-width="2" stroke-linecap="round"/>
      <text x="${cxColL}" y="${(yPlant - 2).toFixed(1)}" fill="#1e40af" font-size="7.5" font-weight="800" text-anchor="middle">${hwl.toFixed(1)}</text>

      <!-- 우측 기둥: 4.5 권장수압 상한선 -->
      <line x1="${xColR - 3}" y1="${yStdHigh.toFixed(1)}" x2="${xColR + wColR + 8}" y2="${yStdHigh.toFixed(1)}" stroke="#10b981" stroke-width="0.9" stroke-dasharray="2,1"/>
      <text x="${xColR + wColR + 10}" y="${(yStdHigh + 2.5).toFixed(1)}" fill="#059669" font-size="6.8" font-weight="700">4.5</text>

      <!-- 우측 기둥: 1.5 권장수압 하한선 -->
      <line x1="${xColR - 3}" y1="${yStdLow.toFixed(1)}" x2="${xColR + wColR + 8}" y2="${yStdLow.toFixed(1)}" stroke="#10b981" stroke-width="0.9" stroke-dasharray="2,1"/>
      <text x="${xColR + wColR + 10}" y="${(yStdLow + 2.5).toFixed(1)}" fill="#059669" font-size="6.8" font-weight="700">1.5</text>

      <!-- 우측 기둥: 최저~최고 수압 바 -->
      <rect x="${xColR}" y="${barTop.toFixed(1)}" width="${wColR}" height="${barH.toFixed(1)}" fill="url(#${uid}_bar)" rx="2"/>
      
      <!-- 최고수압 점 & 라벨 -->
      <circle cx="${cxColR}" cy="${yDynTop.toFixed(1)}" r="1.8" fill="#ffffff" stroke="#ef4444" stroke-width="1"/>
      <text x="${xColR - 2}" y="${(yDynTop + 2.5).toFixed(1)}" fill="#dc2626" font-size="7.5" font-weight="800" text-anchor="end">${maxP.toFixed(1)}</text>

      <!-- 최저수압 점 & 라벨 -->
      <circle cx="${cxColR}" cy="${yMinDyn.toFixed(1)}" r="1.8" fill="#ffffff" stroke="#0284c7" stroke-width="1"/>
      <text x="${xColR - 2}" y="${(yMinDyn + 2.5).toFixed(1)}" fill="#0369a1" font-size="7.5" font-weight="800" text-anchor="end">${minP.toFixed(1)}</text>

      <!-- 바닥 기준선 -->
      <line x1="${padLeft}" y1="${yZero.toFixed(1)}" x2="${width - padRight}" y2="${yZero.toFixed(1)}" stroke="#64748b" stroke-width="1"/>
    </svg>
  `;
}

/**
 * 공식 수압측정조사 결과표 렌더링
 */
function renderReportSheet() {
  const container = document.getElementById('reportPaper');
  const selAddr = document.getElementById('selectReportAddress');
  if (!container) return;

  try {
    const allDatasets = AppState.datasets;
    if (!allDatasets || allDatasets.length === 0) {
      container.innerHTML = `
        <div style="text-align:center; padding:70px 20px; color:#64748b;">
          <div style="font-size:46px; margin-bottom:14px;">📑</div>
          <div style="font-weight:800; font-size:18px; color:#1e293b;">등록된 수압 데이터가 없습니다.</div>
          <div style="font-size:13.5px; margin-top:8px; color:#64748b; line-height:1.6;">
            상단에서 엑셀 파일을 업로드하시거나 아래 <strong>[예시 데이터 불러오기]</strong> 버튼을 클릭하시면<br>
            <strong>수압측정조사 결과표 (공식 보고서 서식)</strong>가 실시간으로 자동 기입됩니다.
          </div>
          <button class="btn btn-primary" onclick="loadMultiSampleData(); switchCategory('report');" style="margin-top:20px; padding:10px 24px; font-weight:700; font-size:14px; box-shadow:0 4px 12px rgba(37,99,235,0.3); cursor:pointer;">
            ⚡ 예시 수압 데이터 3개 주소 즉시 로드
          </button>
        </div>
      `;
      if (selAddr) selAddr.innerHTML = '<option value="">등록된 주소 없음</option>';
      return;
    }

    // 주소 셀렉트박스 동기화
    if (selAddr) {
      selAddr.innerHTML = allDatasets.map(ds => `
        <option value="${ds.id}" ${ds.id === AppState.selectedReportDsId ? 'selected' : ''}>
          📍 ${ds.name}
        </option>
      `).join('');

      if (!AppState.selectedReportDsId || !allDatasets.some(d => d.id === AppState.selectedReportDsId)) {
        AppState.selectedReportDsId = allDatasets[0].id;
        selAddr.value = AppState.selectedReportDsId;
      }
    }

    const targetDs = allDatasets.find(d => d.id === AppState.selectedReportDsId) || allDatasets[0];
    const m = calculateReportMetrics(targetDs, AppState.plantElevation);

    // 상단 툴바의 기간 직접 입력 컨트롤 및 배지 실시간 동기화
    const inStart = document.getElementById('reportStartDateInput');
    const inEnd = document.getElementById('reportEndDateInput');
    if (inStart && inEnd && m.graphStartMs && m.graphEndMs) {
      if (document.activeElement !== inStart) {
        inStart.value = toInputDateTimeString(new Date(m.graphStartMs));
      }
      if (document.activeElement !== inEnd) {
        inEnd.value = toInputDateTimeString(new Date(m.graphEndMs));
      }
    }
    const badge = document.getElementById('reportFilterRangeBadge');
    if (badge && m.graphPeriodText) {
      const spanMatch = m.graphPeriodText.match(/\(([^)]+)\)/);
      badge.textContent = spanMatch ? spanMatch[1] : '설정 기간';
    }

    // 미니 다이어그램 SVG (A4 최적화 120x108 규격)
    const miniDiagSvg = generateReportMiniDiagramSvg(targetDs, AppState.plantElevation, 120, 108);

    // 24시간 표 HTML (1번 탭에서 조정한 시작 시간에 맞춰 자동 순차 정렬)
    let hourlyRowsHtml = '';
    for (let r = 0; r < 6; r++) {
      const i1 = r;
      const i2 = r + 6;
      const i3 = r + 12;
      const i4 = r + 18;

      const h1 = m.sequenceHours[i1];
      const h2 = m.sequenceHours[i2];
      const h3 = m.sequenceHours[i3];
      const h4 = m.sequenceHours[i4];

      hourlyRowsHtml += `
        <tr>
          <th style="width:10%;">${h1}:00</th>
          <td style="width:15%;"><span class="editable-field" contenteditable="true" data-type="hourly" data-idx="${i1}">${m.hourlyData[i1]}</span></td>
          <th style="width:10%;">${h2}:00</th>
          <td style="width:15%;"><span class="editable-field" contenteditable="true" data-type="hourly" data-idx="${i2}">${m.hourlyData[i2]}</span></td>
          <th style="width:10%;">${h3}:00</th>
          <td style="width:15%;"><span class="editable-field" contenteditable="true" data-type="hourly" data-idx="${i3}">${m.hourlyData[i3]}</span></td>
          <th style="width:10%;">${h4}:00</th>
          <td style="width:15%;"><span class="editable-field" contenteditable="true" data-type="hourly" data-idx="${i4}">${m.hourlyData[i4]}</span></td>
        </tr>
      `;
    }

    // 사진 슬롯 HTML 생성 함수 (크기/위치 조절 툴바 내장)
    const createPhotoSlotHtml = (slotKey, slotTitle, icon) => {
      const photoSrc = m.photos[slotKey];
      const pMeta = (m.photosMeta && m.photosMeta[slotKey]) || { scale: 1.0, fit: 'cover', posX: 0, posY: 0 };
      
      if (photoSrc) {
        return `
          <div class="rpt-photo-box" id="slotPhoto_${slotKey}" data-key="${slotKey}">
            <div class="rpt-photo-stage" id="stagePhoto_${slotKey}" title="드래그하여 위치 이동 / 마우스 휠로 확대·축소">
              <img src="${photoSrc}" alt="${slotTitle}" class="rpt-photo-img" id="imgPhoto_${slotKey}" style="width:100%; height:100%; object-fit:${pMeta.fit || 'cover'}; transform: scale(${pMeta.scale || 1.0}) translate(${pMeta.posX || 0}px, ${pMeta.posY || 0}px);" />
            </div>
            <div class="rpt-photo-toolbar no-print">
              <button type="button" class="rpt-photo-btn btn-photo-zoom-out" data-key="${slotKey}" title="축소 (마우스 휠 가능)">🔍-</button>
              <span class="rpt-photo-scale-text" id="scaleText_${slotKey}">${Math.round((pMeta.scale || 1.0) * 100)}%</span>
              <button type="button" class="rpt-photo-btn btn-photo-zoom-in" data-key="${slotKey}" title="확대 (마우스 휠 가능)">🔍+</button>
              <button type="button" class="rpt-photo-btn btn-photo-fit" data-key="${slotKey}" title="맞춤/채움 전환">${pMeta.fit === 'contain' ? '↔채움' : '↕맞춤'}</button>
              <button type="button" class="rpt-photo-btn btn-photo-reset" data-key="${slotKey}" title="크기/위치 리셋">↺</button>
              <button type="button" class="rpt-photo-btn btn-photo-replace" data-key="${slotKey}" title="사진 변경">📂</button>
              <button type="button" class="rpt-photo-btn btn-photo-del" data-key="${slotKey}" title="사진 삭제">🗑️</button>
            </div>
          </div>
        `;
      } else {
        return `
          <div class="rpt-photo-box" id="slotPhoto_${slotKey}" data-key="${slotKey}" style="cursor:pointer;" title="클릭하여 ${slotTitle} 첨부 (또는 끌어넣기, Ctrl+V 붙여넣기)">
            <div class="rpt-photo-placeholder">
              <span style="font-size:16px;">${icon}</span>
              <span style="font-weight:700;">${slotTitle} 첨부</span>
              <span style="font-size:8.5px; color:#94a3b8;">(클릭 / 드래그 / Ctrl+V)</span>
            </div>
          </div>
        `;
      }
    };

    container.innerHTML = `
      <!-- 1. 보고서 대제목 -->
      <div class="report-main-title">수 압 측 정 조 사   결 과 표</div>

      <!-- 2. 상단 기본제원 및 수두 요약 표 (1번째 테이블) -->
      <table class="rpt-table">
        <colgroup>
          <col style="width: 10%;">
          <col style="width: 7%;">
          <col style="width: 14%;">
          <col style="width: 8%;">
          <col style="width: 10%;">
          <col style="width: 8%;">
          <col style="width: 7%;">
          <col style="width: 12%;">
          <col style="width: 8%;">
          <col style="width: 16%;">
        </colgroup>
        <tbody>
          <tr>
            <!-- 좌측 식별 코드 (4행 병합) - 수압계명/식별코드 -->
            <th rowspan="4" style="background:#f3f4f6; font-size:13px; font-weight:800; border-right:1.4px solid #111827; vertical-align:middle; padding:4px;">
              <span class="editable-field" contenteditable="true" data-field="branchCode" placeholder="수압계명" title="수압계 식별코드 / 수압계명 (수정 가능)">${m.branchCode || '북부 3P1'}</span>
            </th>
            <th>위치</th>
            <td colspan="3" style="text-align:left; padding-left:8px; font-weight:700;">
              <span class="editable-field" contenteditable="true" data-field="location" placeholder="위치 직접 입력" title="클릭하여 위치 주소명 직접 입력">${m.location || ''}</span>
            </td>
            <th colspan="2">G.L(m)</th>
            <td colspan="2" style="font-weight:700;">
              <span class="editable-field" contenteditable="true" data-field="elevation" id="cellElev" title="클릭하여 지반 표고(G.L) 수정 (동수두·수두편차·손실수두 자동 계산)">${m.elevation.toFixed(1)}</span>
            </td>
            <!-- 우측 다이어그램 셀 (4행 병합, 칸 넘침 완전 방지) -->
            <td rowspan="4" class="rpt-diagram-cell" id="reportMiniDiagramContainer" style="border-left:1.4px solid #111827;">
              ${miniDiagSvg}
            </td>
          </tr>
          <tr>
            <th>대블록</th>
            <td><span class="editable-field" contenteditable="true" data-field="blockLarge">${m.blockLarge}</span></td>
            <th>배수지명</th>
            <td><span class="editable-field" contenteditable="true" data-field="reservoirName">${m.reservoirName}</span></td>
            <th>평균수압</th>
            <td id="cellAvgPressure" style="font-weight:700; color:#1e40af;">${m.avgPressure.toFixed(1)}</td>
            <th style="font-size:10.5px;">수두편차(m)</th>
            <td id="cellHeadDiff" style="font-weight:700; color:#7e22ce;">${m.headDiff.toFixed(1)}</td>
          </tr>
          <tr>
            <th>중블록</th>
            <td><span class="editable-field" contenteditable="true" data-field="blockMedium">${m.blockMedium}</span></td>
            <th>H.W.L</th>
            <td><span class="editable-field" contenteditable="true" data-field="hwl" id="cellHwl" title="클릭하여 최고수위(H.W.L) 수정 (손실수두 자동 계산)">${m.hwl.toFixed(1)}</span></td>
            <th>최고수압</th>
            <td style="font-weight:800; color:#dc2626;"><span class="editable-field" contenteditable="true" data-field="customMaxP" id="cellMaxP" title="클릭하여 최고수압 수정 (동수두 자동 계산)">${m.effectiveMaxP.toFixed(1)}</span></td>
            <th style="font-size:10.5px;">동수두(m) 최고</th>
            <td style="font-weight:800; color:#1d4ed8;"><span class="editable-field" contenteditable="true" data-field="maxDynHead" id="cellMaxDynHead" title="G.L 및 최고수압으로 자동 계산 (직접 수정도 가능)">${m.maxDynHead.toFixed(1)}</span></td>
          </tr>
          <tr>
            <th>소블록</th>
            <td><span class="editable-field" contenteditable="true" data-field="blockSmall">${m.blockSmall}</span></td>
            <th>L.W.L</th>
            <td><span class="editable-field" contenteditable="true" data-field="lwl" id="cellLwl" title="클릭하여 최저수위(L.W.L) 수정">${m.lwl.toFixed(1)}</span></td>
            <th>최저수압</th>
            <td style="font-weight:800; color:#0284c7;"><span class="editable-field" contenteditable="true" data-field="customMinP" id="cellMinP" title="클릭하여 최저수압 수정 (동수두 자동 계산)">${m.effectiveMinP.toFixed(1)}</span></td>
            <th style="font-size:10.5px;">동수두(m) 최저</th>
            <td style="font-weight:800; color:#0369a1;"><span class="editable-field" contenteditable="true" data-field="minDynHead" id="cellMinDynHead" title="G.L 및 최저수압으로 자동 계산 (직접 수정도 가능)">${m.minDynHead.toFixed(1)}</span></td>
          </tr>
        </tbody>
      </table>

      <!-- 3. 측정 조건 및 현장 사진 3종 (2번째 블록) -->
      <table class="rpt-table">
        <colgroup>
          <col style="width: 14%;">
          <col style="width: 14%;">
          <col style="width: 24%;">
          <col style="width: 24%;">
          <col style="width: 24%;">
        </colgroup>
        <thead>
          <tr>
            <th colspan="2" style="background:#e5e7eb;">조사 측정 조건</th>
            <th>위치도</th>
            <th>전경</th>
            <th>근경</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th>측정일자</th>
            <td><span class="editable-field" contenteditable="true" data-field="measureDate">${m.measureDate}</span></td>
            <td rowspan="4" style="padding:2px;">
              ${createPhotoSlotHtml('location', '위치도', '🗺️')}
            </td>
            <td rowspan="4" style="padding:2px;">
              ${createPhotoSlotHtml('overview', '전경', '📷')}
            </td>
            <td rowspan="4" style="padding:2px;">
              ${createPhotoSlotHtml('detail', '근경', '📸')}
            </td>
          </tr>
          <tr>
            <th>측정간격</th>
            <td><span class="editable-field" contenteditable="true" data-field="measureInterval">${m.measureInterval}</span></td>
          </tr>
          <tr>
            <th>측정시설물</th>
            <td><span class="editable-field" contenteditable="true" data-field="facility">${m.facility}</span></td>
          </tr>
          <tr>
            <th>본관구경</th>
            <td><span class="editable-field" contenteditable="true" data-field="pipeDiameter">${m.pipeDiameter}</span></td>
          </tr>
        </tbody>
      </table>

      <!-- 4. 수압연속 그래프 (3번째 블록 - 최대 7일간 시계열) -->
      <div class="rpt-chart-header" style="display:flex; justify-content:space-between; align-items:center; padding:4px 8px; font-size:10.5px;">
        <div style="display:flex; align-items:center; gap:6px; flex-shrink:1; min-width:0; overflow:hidden;">
          <span style="font-weight:800; white-space:nowrap;">수압연속 그래프</span>
          <span style="color:#64748b; font-size:9.5px; white-space:nowrap;">(kgf/cm²)</span>
          <span class="report-chart-period-badge" style="background:#eff6ff; color:#1d4ed8; padding:1px 5px; border-radius:3px; font-size:9.5px; font-weight:700; border:1px solid #bfdbfe; white-space:nowrap;" title="${m.graphPeriodText}">
            📅 ${m.compactPeriodText}
          </span>
          <span style="font-weight:600; color:#059669; font-size:9px; background:#ecfdf5; padding:1px 4px; border-radius:3px; white-space:nowrap;">🟢 1.5~4.5 권장</span>
          <span style="font-weight:600; color:#475569; font-size:9px; background:#f1f5f9; padding:1px 4px; border-radius:3px; white-space:nowrap;">⚪ 7.1 시설기준</span>
        </div>
        <div class="no-print" style="display:flex; align-items:center; gap:3px; font-size:9.5px; flex-shrink:0;">
          <span style="color:#475569; font-weight:700;">Y축:</span>
          <input type="number" id="inputReportYMin" step="0.5" value="${m.reportYMin}" style="width:36px; padding:1px 2px; font-size:9.5px; border:1px solid #cbd5e1; border-radius:3px; text-align:center;" title="수압 최소값" />
          <span style="color:#94a3b8;">~</span>
          <input type="number" id="inputReportYMax" step="0.5" value="${m.reportYMax}" style="width:36px; padding:1px 2px; font-size:9.5px; border:1px solid #cbd5e1; border-radius:3px; text-align:center;" title="수압 최대값" />
          <button type="button" id="btnApplyReportYRange" class="btn btn-primary btn-sm" style="padding:0 5px; font-size:9.5px; height:19px; line-height:17px;">적용</button>
          <button type="button" id="btnResetReportYRange" class="btn btn-secondary btn-sm" style="padding:0 4px; font-size:9.5px; height:19px; line-height:17px;" title="0~8 초기화">↺</button>
        </div>
      </div>
      <div class="rpt-chart-wrap">
        <div id="reportContinuousChart"></div>
      </div>

      <!-- 5. 24시간 수압패턴 (4번째 블록 - 내가 선택한 하루 단독 분석) -->
      <div style="display:flex; border:1.4px solid #111827; margin-bottom:5px; background:#ffffff;">
        <!-- 좌측 24시간 데이터 표 -->
        <div style="flex:1; border-right:1px solid #111827;">
          <div style="background:#f3f4f6; padding:3px 8px; border-bottom:1px solid #111827; display:flex; justify-content:space-between; align-items:center;">
            <div style="font-weight:700; font-size:10.5px; display:flex; align-items:center; gap:6px;">
              <span>24시간 수압패턴 (kgf/cm²)</span>
              <span class="report-pattern-date-badge" style="background:#dbeafe; color:#1e40af; padding:1px 6px; border-radius:3px; font-size:9.5px; font-weight:700;" title="현재 24시간 패턴이 분석된 하루">
                기준일: ${m.selectedPatternDateLabel || m.selectedPatternDate}
              </span>
            </div>
            <div class="no-print" style="display:flex; align-items:center; gap:4px;">
              <span style="font-size:10px; font-weight:700; color:#1e3a8a;">📅 패턴 분석일(하루) 선택:</span>
              <select id="selectPatternDay" class="select-control" style="font-size:10.5px; padding:1px 5px; height:22px; font-weight:700; border-color:#2563eb; background:#ffffff; color:#0f172a;" title="24시간 수압패턴으로 분석할 특정 하루를 선택하세요">
                ${(m.availableDates && m.availableDates.length > 0)
                  ? m.availableDates.map(d => `<option value="${d.dateStr}" ${d.dateStr === m.selectedPatternDate ? 'selected' : ''}>${d.label}</option>`).join('')
                  : `<option value="${m.selectedPatternDate}">${m.selectedPatternDate}</option>`
                }
              </select>
            </div>
          </div>
          <table class="rpt-table" style="border:none; margin-bottom:0;">
            <thead>
              <tr>
                <th style="width:10%;">시간</th>
                <th style="width:15%;">데이터</th>
                <th style="width:10%;">시간</th>
                <th style="width:15%;">데이터</th>
                <th style="width:10%;">시간</th>
                <th style="width:15%;">데이터</th>
                <th style="width:10%;">시간</th>
                <th style="width:15%;">데이터</th>
              </tr>
            </thead>
            <tbody>
              ${hourlyRowsHtml}
            </tbody>
          </table>
        </div>

        <!-- 우측 24시간 패턴 막대 그래프 -->
        <div style="width:235px; display:flex; flex-direction:column;">
          <div style="background:#f3f4f6; text-align:center; font-weight:700; font-size:10.5px; padding:3px; border-bottom:1px solid #111827;">
            시간대별 수압분포 (${m.selectedPatternDate ? m.selectedPatternDate.slice(5) : ''})
          </div>
          <div id="reportHourlyBarChart" style="flex:1;"></div>
        </div>
      </div>

      <!-- 6. 수압분석 & 적정 수압 범위 검토 (5번째 블록 - 출력 시 맨 밑선 제거) -->
      <table class="rpt-table rpt-last-table" style="margin-bottom:0;">
        <colgroup>
          <col style="width: 9%;">
          <col style="width: 11%;">
          <col style="width: 11%;">
          <col style="width: 11%;">
          <col style="width: 11%;">
          <col style="width: 11%;">
          <col style="width: 8%;">
          <col style="width: 14%;">
          <col style="width: 7%;">
          <col style="width: 7%;">
        </colgroup>
        <tbody>
          <tr>
            <!-- 좌측 수압분석 세로 라벨 (5행 병합) -->
            <th rowspan="5" style="background:#f3f4f6; font-size:14.5px; font-weight:800; border-right:1.4px solid #111827;">
              수압분석
            </th>
            <th colspan="4" style="background:#e5e7eb;">적정 수압 범위 검토</th>
            <th rowspan="2" style="background:#e5e7eb;">수압분포</th>
            <th style="background:#f0f9ff; font-size:11px;">저수압</th>
            <th colspan="2" style="background:#ecfdf5; font-size:11px;">시설기준 수압범위 (kgf/cm²)</th>
            <th style="background:#fef2f2; font-size:11px;">고수압</th>
          </tr>
          <tr>
            <th>최소수압</th>
            <td id="cellReviewMinP" style="font-weight:700; color:#0284c7;">${m.effectiveMinP.toFixed(1)}</td>
            <th>형성시간</th>
            <td><span class="editable-field" contenteditable="true" data-field="minTime">${m.minTime}</span></td>
            <th style="font-size:10.5px;">1.5 미만</th>
            <th style="font-size:10.5px; background:#ecfdf5;">1.5 이상 ~ 4.5 이하</th>
            <th style="font-size:10.5px; background:#ecfdf5;">7.1 이하</th>
            <th style="font-size:10.5px;">7.1 초과</th>
          </tr>
          <tr>
            <th>최고수압</th>
            <td id="cellReviewMaxP" style="font-weight:800; color:#dc2626;">${m.effectiveMaxP.toFixed(1)}</td>
            <th>형성시간</th>
            <td><span class="editable-field" contenteditable="true" data-field="maxTime">${m.maxTime}</span></td>
            <th>최소수압</th>
            <td class="dist-check-cell" data-key="min_low">${m.matrix.min.low ? '○' : ''}</td>
            <td class="dist-check-cell" data-key="min_rec" style="background:#f0fdf4;">${m.matrix.min.rec ? '○' : ''}</td>
            <td class="dist-check-cell" data-key="min_std">${m.matrix.min.std ? '○' : ''}</td>
            <td class="dist-check-cell" data-key="min_high">${m.matrix.min.high ? '○' : ''}</td>
          </tr>
          <tr>
            <th>권장검토</th>
            <th>수압격차</th>
            <td id="cellPressureDiff" colspan="2" style="font-weight:700; color:#7e22ce;">
              ${m.pressureDiff.toFixed(1)} kgf/cm²
            </td>
            <th>최고수압</th>
            <td class="dist-check-cell" data-key="max_low">${m.matrix.max.low ? '○' : ''}</td>
            <td class="dist-check-cell" data-key="max_rec" style="background:#f0fdf4;">${m.matrix.max.rec ? '○' : ''}</td>
            <td class="dist-check-cell" data-key="max_std">${m.matrix.max.std ? '○' : ''}</td>
            <td class="dist-check-cell" data-key="max_high">${m.matrix.max.high ? '○' : ''}</td>
          </tr>
          <tr>
            <th>계통검토</th>
            <th>손실수두</th>
            <td id="cellLossHead" colspan="2" style="font-weight:700; color:#ea580c;">
              ${m.lossHead.toFixed(1)} m
            </td>
            <th colspan="5" style="background:#f9fafb; font-size:10px; color:#6b7280; text-align:left; padding-left:8px;">
              * 판정 기준: 권장 1.5~4.5 kgf/cm² | 시설기준 7.1 kgf/cm² 이하 <span class="no-print rpt-toggle-guide" style="color:#2563eb; font-weight:600;">(클릭하여 ○ 토글 가능)</span>
            </th>
          </tr>
        </tbody>
      </table>
    `;

    // 차트 2종 렌더링 및 크기 자동 보정
    setTimeout(() => {
      renderReportContinuousChart(targetDs, m);
      renderReportHourlyBarChart(m.hourlyData, m.sequenceHours);
      setupReportInteractiveListeners(targetDs);
      if (AppState.reportContinuousChart) AppState.reportContinuousChart.resize();
      if (AppState.reportHourlyChart) AppState.reportHourlyChart.resize();
    }, 50);

  } catch (err) {
    console.error('보고서 생성 중 오류 발생:', err);
    container.innerHTML = `
      <div style="text-align:center; padding:50px 20px; color:#ef4444;">
        <div style="font-size:36px; margin-bottom:10px;">⚠️</div>
        <div style="font-weight:700; font-size:16px;">보고서 데이터를 처리하는 중 문제가 발생했습니다.</div>
        <div style="font-size:13px; color:#64748b; margin-top:6px; font-family:monospace;">${err.message}</div>
        <button class="btn btn-primary btn-sm" onclick="location.reload()" style="margin-top:14px;">페이지 새로고침</button>
      </div>
    `;
  }
}

/**
 * 보고서용 수압연속 시계열 그래프 렌더링 (ECharts - SVG 벡터 렌더러 적용으로 글자 깨짐/넓어짐 100% 방지)
 * - 사용자가 직접 선택한 기간(최대 7일 이내) 수압 시계열 표시
 * - 텍스트 겹침 없는 수평 정갈한 라벨링
 */
function renderReportContinuousChart(dataset, m) {
  try {
    const chartDom = document.getElementById('reportContinuousChart');
    if (!chartDom) return;
    if (AppState.reportContinuousChart) {
      AppState.reportContinuousChart.dispose();
      AppState.reportContinuousChart = null;
    }
    // SVG 벡터 렌더러를 적용하여 브라우저 확대배율 및 인쇄 시에도 글자가 절대 깨지거나 찌그러지지 않음
    AppState.reportContinuousChart = echarts.init(chartDom, null, {
      renderer: 'svg'
    });

    const points = (m && m.graphPointsToUse && m.graphPointsToUse.length > 0)
      ? m.graphPointsToUse
      : ((m && m.pointsToUse && m.pointsToUse.length > 0) ? m.pointsToUse : (dataset.processedData || []));

    const timeLabels = [];
    const pressValues = [];
    const pointMetaList = [];

    const dayNames = ['일', '월', '화', '수', '목', '금', '토'];

    if (points.length > 0) {
      const firstMs = points[0].timestamp || 0;
      const lastMs = points[points.length - 1].timestamp || firstMs;
      const totalSpanHours = (lastMs - firstMs) / (3600 * 1000);
      const isMultiDay = totalSpanHours > 26; // 24시간을 초과하는 다중 일자

      points.forEach(p => {
        const d = p.timestamp ? new Date(p.timestamp) : null;
        let datePart = '';
        let timePart = '00:00';
        let fullStr = p.dateStr || '';

        if (d) {
          const mm = String(d.getMonth() + 1).padStart(2, '0');
          const dd = String(d.getDate()).padStart(2, '0');
          const hh = String(d.getHours()).padStart(2, '0');
          const min = String(d.getMinutes()).padStart(2, '0');
          datePart = `${mm}/${dd}`;
          timePart = `${hh}:${min}`;
          fullStr = `${d.getFullYear()}-${mm}-${dd} (${dayNames[d.getDay()]}) ${timePart}`;
        } else if (p.dateStr) {
          const parts = p.dateStr.split(' ');
          const rawDate = parts[0] ? parts[0].slice(5) : '';
          datePart = rawDate.replace('-', '/');
          timePart = parts[1] || '00:00';
          fullStr = p.dateStr;
        }

        timeLabels.push(timePart);
        pressValues.push(p.pressure);
        pointMetaList.push({
          datePart,
          timePart,
          fullStr,
          pressure: p.pressure,
          hour: d ? d.getHours() : 0,
          minute: d ? d.getMinutes() : 0,
          isMidnight: (timePart === '00:00')
        });
      });
    } else {
      const fallbackDate = m.selectedPatternDate ? m.selectedPatternDate.slice(5).replace('-', '/') : '';
      (m.sequenceHours || Array.from({ length: 24 }, (_, i) => i)).forEach((h, idx) => {
        const tStr = `${String(h).padStart(2, '0')}:00`;
        timeLabels.push(tStr);
        pressValues.push(m.hourlyData[idx] || 4.8);
        pointMetaList.push({
          datePart: fallbackDate,
          timePart: tStr,
          fullStr: tStr,
          pressure: m.hourlyData[idx] || 4.8,
          hour: h,
          minute: 0,
          isMidnight: (h === 0)
        });
      });
    }

    const yMin = (m && m.reportYMin !== undefined && !isNaN(m.reportYMin)) ? Number(m.reportYMin) : 0.0;
    const yMax = (m && m.reportYMax !== undefined && !isNaN(m.reportYMax)) ? Number(m.reportYMax) : 8.0;
    const yDiff = yMax - yMin;
    let yInterval = 1.0;
    if (yDiff <= 2.5) yInterval = 0.5;
    else if (yDiff <= 5) yInterval = 0.5;
    else if (yDiff <= 12) yInterval = 1.0;
    else if (yDiff <= 20) yInterval = 2.0;
    else yInterval = Math.ceil(yDiff / 8);

    const totalPts = timeLabels.length;

    const option = {
      animation: false,
      textStyle: {
        fontFamily: '-apple-system, BlinkMacSystemFont, "Malgun Gothic", "맑은 고딕", Pretendard, sans-serif'
      },
      grid: {
        left: '42px',
        right: '52px', // markLine 라벨(7.1, 4.5, 1.5)이 잘리지 않도록 여백 확보
        top: '22px',
        bottom: '36px'
      },
      tooltip: {
        trigger: 'axis',
        backgroundColor: 'rgba(15, 23, 42, 0.94)',
        borderColor: '#334155',
        borderWidth: 1,
        padding: [6, 10],
        textStyle: { color: '#f8fafc', fontSize: 11, fontFamily: 'sans-serif' },
        formatter: function(params) {
          if (!params || params.length === 0) return '';
          const p = params[0];
          const meta = pointMetaList[p.dataIndex];
          const title = meta ? meta.fullStr : p.name;
          const val = typeof p.value === 'number' ? p.value.toFixed(2) : p.value;
          return `
            <div style="font-weight:700; color:#93c5fd; font-size:11px; margin-bottom:2px;">⏱️ ${title}</div>
            <div style="display:flex; align-items:center; justify-content:space-between; gap:12px;">
              <span style="color:#e2e8f0;">수압:</span>
              <strong style="color:#f87171; font-size:12.5px;">${val} kgf/cm²</strong>
            </div>
          `;
        }
      },
      xAxis: {
        type: 'category',
        data: timeLabels,
        axisLabel: {
          interval: function(idx, val) {
            const meta = pointMetaList[idx];
            if (!meta) return true;

            // 라벨 개수가 약 10~16개 이내로 여유롭게 배치되도록 제어하여 글자 겹침 방지
            if (totalPts > 6000) {
              // 5~7일간: 자정(00:00)과 정오(12:00)
              return (meta.minute === 0) && (meta.hour === 0 || meta.hour === 12);
            } else if (totalPts > 2500) {
              // 2~4일간: 6시간 간격 (0, 6, 12, 18시)
              return (meta.minute === 0) && (meta.hour % 6 === 0);
            } else if (totalPts > 1200) {
              // 1~2일간: 3시간 간격
              return (meta.minute === 0) && (meta.hour % 3 === 0);
            } else if (totalPts > 70) {
              // 24시간: 2시간 간격
              return (meta.minute === 0) && (meta.hour % 2 === 0);
            } else if (totalPts > 30) {
              return (meta.minute === 0);
            }
            return true;
          },
          formatter: function(val, idx) {
            const meta = pointMetaList[idx];
            if (!meta) return val;
            const time = meta.timePart || val;
            const date = meta.datePart || '';
            // 시간 밑에 날짜 표시 (1행: 시간 HH:mm, 2행: 날짜 MM/DD)
            return date ? `${time}\n${date}` : time;
          },
          rotate: 0, // 수평 정렬로 글자 외곽선 깨짐 완벽 방지
          hideOverlap: true,
          color: '#1e293b',
          fontSize: 8.5,
          lineHeight: 12,
          fontWeight: function(val, idx) {
            const meta = pointMetaList[idx];
            return (meta && meta.isMidnight) ? 'bold' : 'normal';
          }
        },
        axisLine: { lineStyle: { color: '#4b5563' } },
        axisTick: { alignWithLabel: true }
      },
      yAxis: {
        type: 'value',
        min: yMin,
        max: yMax,
        interval: yInterval,
        axisLabel: {
          formatter: '{value}',
          color: '#1e293b',
          fontSize: 9.5
        },
        splitLine: { lineStyle: { color: '#e5e7eb' } }
      },
      series: [
        {
          type: 'line',
          data: pressValues,
          showSymbol: false,
          sampling: totalPts > 5000 ? 'lttb' : undefined,
          lineStyle: {
            color: '#111827',
            width: 1.3
          },
          markLine: {
            data: [
              {
                yAxis: 7.1,
                name: '시설기준 상한',
                lineStyle: { color: '#6b7280', width: 1.2, type: 'dashed' },
                label: {
                  formatter: '7.1',
                  position: 'end',
                  color: '#374151',
                  fontSize: 9.5,
                  fontWeight: 'bold'
                }
              },
              {
                yAxis: 4.5,
                name: '권장수압 상한',
                lineStyle: { color: '#059669', width: 1.2, type: 'dashed' },
                label: {
                  formatter: '4.5',
                  position: 'end',
                  color: '#059669',
                  fontSize: 9.5,
                  fontWeight: 'bold'
                }
              },
              {
                yAxis: 1.5,
                name: '권장수압 하한',
                lineStyle: { color: '#059669', width: 1.2, type: 'dashed' },
                label: {
                  formatter: '1.5',
                  position: 'end',
                  color: '#059669',
                  fontSize: 9.5,
                  fontWeight: 'bold'
                }
              }
            ],
            symbol: ['none', 'none']
          }
        }
      ]
    };

    AppState.reportContinuousChart.setOption(option, true);
    AppState.reportContinuousChart.resize();
  } catch (err) {
    console.warn('수압연속 그래프 렌더링 스킵:', err);
  }
}

/**
 * 보고서용 24시간 패턴 막대 차트 렌더링 (ECharts - SVG 벡터 렌더러 적용)
 * - 90도 회전을 없애고 수평 라벨링(0시, 3시, 6시...)으로 글자 깨짐/뭉개짐 완전 방지
 */
function renderReportHourlyBarChart(hourlyData, sequenceHours) {
  try {
    const chartDom = document.getElementById('reportHourlyBarChart');
    if (!chartDom) return;
    if (AppState.reportHourlyChart) {
      AppState.reportHourlyChart.dispose();
      AppState.reportHourlyChart = null;
    }
    // SVG 벡터 렌더러 적용
    AppState.reportHourlyChart = echarts.init(chartDom, null, {
      renderer: 'svg'
    });

    const seq = (sequenceHours && sequenceHours.length === 24)
      ? sequenceHours
      : Array.from({ length: 24 }, (_, i) => i);
    const hours = seq.map(h => `${h}:00`);

    const maxHourP = hourlyData.length > 0 ? Math.max(...hourlyData) : 5.0;
    const yMaxHour = Math.max(6, Math.ceil(maxHourP));

    const option = {
      animation: false,
      textStyle: {
        fontFamily: '-apple-system, BlinkMacSystemFont, "Malgun Gothic", "맑은 고딕", Pretendard, sans-serif'
      },
      grid: {
        left: '26px',
        right: '12px',
        top: '16px',
        bottom: '24px'
      },
      tooltip: {
        trigger: 'axis',
        backgroundColor: 'rgba(15, 23, 42, 0.94)',
        borderColor: '#334155',
        borderWidth: 1,
        padding: [4, 8],
        textStyle: { color: '#f8fafc', fontSize: 10.5 },
        formatter: function(params) {
          if (!params || params.length === 0) return '';
          const p = params[0];
          return `
            <div style="font-weight:700; color:#93c5fd; font-size:10px;">⏰ ${p.name}</div>
            <div style="color:#ffffff; font-weight:700;">평균: <span style="color:#f87171;">${Number(p.value).toFixed(1)}</span> kgf/cm²</div>
          `;
        }
      },
      xAxis: {
        type: 'category',
        data: hours,
        axisLabel: {
          interval: 2, // 3시간 간격 (0시, 3시, 6시, 9시, 12시, 15시, 18시, 21시)
          formatter: function(val) {
            return val.replace(':00', '시');
          },
          color: '#334155',
          fontSize: 8.5,
          rotate: 0, // 90도 회전을 없애 글자 깨짐 및 뭉개짐 완벽 방지!
          hideOverlap: true
        },
        axisLine: { lineStyle: { color: '#4b5563' } }
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: yMaxHour,
        interval: yMaxHour > 8 ? 2 : 2,
        axisLabel: { color: '#4b5563', fontSize: 8.5 },
        splitLine: { lineStyle: { color: '#f3f4f6' } }
      },
      series: [
        {
          type: 'bar',
          data: hourlyData,
          itemStyle: {
            color: '#4b5563',
            borderWidth: 0.5,
            borderColor: '#111827'
          },
          barWidth: '70%'
        }
      ]
    };

    AppState.reportHourlyChart.setOption(option, true);
    AppState.reportHourlyChart.resize();
  } catch (err) {
    console.warn('24시간 패턴 막대 차트 렌더링 스킵:', err);
  }
}

/**
 * 보고서 내 상호작용 이벤트 바인딩 (직접 입력 & 사진 첨부 & 체크박스 & 수리학적 자동 연동)
 */
function setupReportInteractiveListeners(targetDs) {
  if (!targetDs) return;
  if (!targetDs.reportMeta) targetDs.reportMeta = {};
  const rm = targetDs.reportMeta;

  // 수리학적 제원(G.L, H.W.L, L.W.L, 수압 등) 변경 시 동수두·수두편차·손실수두 및 다이어그램 실시간 자동 재계산 함수
  const updateHydraulicValues = (sourceField) => {
    const elElev = document.getElementById('cellElev');
    const elHwl = document.getElementById('cellHwl');
    const elLwl = document.getElementById('cellLwl');
    const elMaxP = document.getElementById('cellMaxP');
    const elMinP = document.getElementById('cellMinP');
    const elMaxDynHead = document.getElementById('cellMaxDynHead');
    const elMinDynHead = document.getElementById('cellMinDynHead');
    const elHeadDiff = document.getElementById('cellHeadDiff');
    const elLossHead = document.getElementById('cellLossHead');
    const elPressureDiff = document.getElementById('cellPressureDiff');
    const elReviewMaxP = document.getElementById('cellReviewMaxP');
    const elReviewMinP = document.getElementById('cellReviewMinP');

    let curElev = elElev ? parseFloat(elElev.textContent.trim()) : NaN;
    if (isNaN(curElev)) curElev = (rm.elevation !== undefined ? Number(rm.elevation) : (targetDs.elevation || 82.5));

    let curHwl = elHwl ? parseFloat(elHwl.textContent.trim()) : NaN;
    if (isNaN(curHwl)) curHwl = (rm.hwl !== undefined ? Number(rm.hwl) : (AppState.plantElevation || 85.2));

    let curLwl = elLwl ? parseFloat(elLwl.textContent.trim()) : NaN;
    if (isNaN(curLwl)) curLwl = (rm.lwl !== undefined ? Number(rm.lwl) : 80.2);

    let curMaxP = elMaxP ? parseFloat(elMaxP.textContent.trim()) : NaN;
    if (isNaN(curMaxP)) curMaxP = (rm.customMaxP !== undefined ? Number(rm.customMaxP) : (targetDs.customMaxP || 5.0));

    let curMinP = elMinP ? parseFloat(elMinP.textContent.trim()) : NaN;
    if (isNaN(curMinP)) curMinP = (rm.customMinP !== undefined ? Number(rm.customMinP) : (targetDs.customMinP || 4.8));

    // G.L(elevation), H.W.L, 또는 수압 수정 시 동수두는 [G.L + (수압 * 10)] 공식으로 자동 계산 복원
    if (sourceField === 'elevation' || sourceField === 'customMaxP' || sourceField === 'customMinP') {
      delete rm.customMaxDynHead;
      delete rm.customMinDynHead;
    }

    let dynHeadMax = (rm.customMaxDynHead !== undefined && !isNaN(rm.customMaxDynHead))
      ? Number(rm.customMaxDynHead)
      : (curElev + (curMaxP * 10));

    let dynHeadMin = (rm.customMinDynHead !== undefined && !isNaN(rm.customMinDynHead))
      ? Number(rm.customMinDynHead)
      : (curElev + (curMinP * 10));

    // 사용자가 동수두 최고/최저를 직접 수정한 경우
    if (sourceField === 'maxDynHead' && elMaxDynHead) {
      const parsedMaxDyn = parseFloat(elMaxDynHead.textContent.trim());
      if (!isNaN(parsedMaxDyn)) {
        dynHeadMax = parsedMaxDyn;
        rm.customMaxDynHead = dynHeadMax;
      }
    }
    if (sourceField === 'minDynHead' && elMinDynHead) {
      const parsedMinDyn = parseFloat(elMinDynHead.textContent.trim());
      if (!isNaN(parsedMinDyn)) {
        dynHeadMin = parsedMinDyn;
        rm.customMinDynHead = dynHeadMin;
      }
    }

    const headDiff = dynHeadMax - dynHeadMin;
    const lossHead = curHwl - dynHeadMax;
    const pressureDiff = curMaxP - curMinP;

    // rm 및 targetDs 저장
    rm.elevation = curElev;
    targetDs.elevation = curElev;
    rm.hwl = curHwl;
    rm.lwl = curLwl;
    rm.customMaxP = curMaxP;
    rm.customMinP = curMinP;
    targetDs.customMaxP = curMaxP;
    targetDs.customMinP = curMinP;
    rm.maxDynHead = dynHeadMax;
    rm.minDynHead = dynHeadMin;
    rm.headDiff = headDiff;
    rm.lossHead = lossHead;

    // DOM 화면 실시간 갱신 (현재 포커스되어 타이핑 중인 요소는 덮어쓰지 않아 커서 유지)
    if (elMaxDynHead && document.activeElement !== elMaxDynHead) elMaxDynHead.textContent = dynHeadMax.toFixed(1);
    if (elMinDynHead && document.activeElement !== elMinDynHead) elMinDynHead.textContent = dynHeadMin.toFixed(1);
    if (elHeadDiff) elHeadDiff.textContent = headDiff.toFixed(1);
    if (elLossHead) elLossHead.textContent = `${lossHead.toFixed(1)} m`;
    if (elPressureDiff) elPressureDiff.textContent = `${pressureDiff.toFixed(1)} kgf/cm²`;
    if (elReviewMaxP) elReviewMaxP.textContent = curMaxP.toFixed(1);
    if (elReviewMinP) elReviewMinP.textContent = curMinP.toFixed(1);

    // 미니 다이어그램 SVG 재렌더링
    const miniContainer = document.getElementById('reportMiniDiagramContainer');
    if (miniContainer) {
      miniContainer.innerHTML = generateReportMiniDiagramSvg(targetDs, AppState.plantElevation, 120, 108);
    }
    DB.save(targetDs);
  };

  // 1) 텍스트 편집 필드 이벤트 (실시간 input 및 blur)
  const editables = document.querySelectorAll('#reportPaper .editable-field');
  editables.forEach(el => {
    const field = el.dataset.field;
    const type = el.dataset.type;

    el.addEventListener('input', () => {
      if (['elevation', 'hwl', 'lwl', 'customMaxP', 'customMinP', 'maxDynHead', 'minDynHead'].includes(field)) {
        updateHydraulicValues(field);
      }
    });

    el.addEventListener('blur', () => {
      const val = el.textContent.trim();

      if (type === 'hourly') {
        const idx = parseInt(el.dataset.idx, 10);
        const curDate = rm.selectedPatternDate || AppState.reportSelectedDate;
        if (!rm.customHourlyByDate) rm.customHourlyByDate = {};
        if (curDate && !rm.customHourlyByDate[curDate]) rm.customHourlyByDate[curDate] = {};
        if (!rm.customHourly) rm.customHourly = {};

        const num = parseFloat(val);
        if (!isNaN(num)) {
          if (curDate) rm.customHourlyByDate[curDate][idx] = num;
          rm.customHourly[idx] = num;
          const m = calculateReportMetrics(targetDs, AppState.plantElevation);
          renderReportHourlyBarChart(m.hourlyData, m.sequenceHours);
        }
      } else if (field) {
        rm[field] = val;
        if (['elevation', 'hwl', 'lwl', 'customMaxP', 'customMinP', 'maxDynHead', 'minDynHead'].includes(field)) {
          updateHydraulicValues(field);
        }
      }
      DB.save(targetDs);
    });

    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        el.blur();
      }
    });
  });

  // 1-1) 24시간 수압패턴 단독 분석 기준일(하루) 선택 셀렉트박스 변경 이벤트
  const selDay = document.getElementById('selectPatternDay');
  selDay?.addEventListener('change', (e) => {
    const chosenDay = e.target.value;
    rm.selectedPatternDate = chosenDay;
    AppState.reportSelectedDate = chosenDay;
    DB.save(targetDs);
    renderReportSheet();
    showToast(`24시간 수압패턴이 [${chosenDay}] 실측 데이터로 전환되었습니다.`, 'success');
  });

  // 2) 수압연속 그래프 Y축 범위 조절 버튼 이벤트
  const inputYMin = document.getElementById('inputReportYMin');
  const inputYMax = document.getElementById('inputReportYMax');
  const btnApplyY = document.getElementById('btnApplyReportYRange');
  const btnResetY = document.getElementById('btnResetReportYRange');

  const applyYRange = () => {
    if (!inputYMin || !inputYMax) return;
    const valMin = parseFloat(inputYMin.value);
    const valMax = parseFloat(inputYMax.value);
    if (isNaN(valMin) || isNaN(valMax)) {
      showToast('올바른 Y축 수압 수치를 입력해주세요.', 'warning');
      return;
    }
    if (valMin >= valMax) {
      showToast('최소 수압은 최대 수압보다 작아야 합니다.', 'warning');
      return;
    }
    rm.reportYMin = valMin;
    rm.reportYMax = valMax;
    DB.save(targetDs);
    const m = calculateReportMetrics(targetDs, AppState.plantElevation);
    renderReportContinuousChart(targetDs, m);
    showToast(`수압연속 그래프 Y축 범위가 [${valMin} ~ ${valMax}]로 적용되었습니다.`, 'success');
  };

  btnApplyY?.addEventListener('click', applyYRange);
  inputYMin?.addEventListener('keydown', (e) => { if (e.key === 'Enter') applyYRange(); });
  inputYMax?.addEventListener('keydown', (e) => { if (e.key === 'Enter') applyYRange(); });

  btnResetY?.addEventListener('click', () => {
    rm.reportYMin = 0.0;
    rm.reportYMax = 8.0;
    if (inputYMin) inputYMin.value = '0';
    if (inputYMax) inputYMax.value = '8';
    DB.save(targetDs);
    const m = calculateReportMetrics(targetDs, AppState.plantElevation);
    renderReportContinuousChart(targetDs, m);
    showToast('수압연속 그래프 Y축 범위가 기본값(0~8)으로 초기화되었습니다.', 'info');
  });

  // 2) 수압분포 매트릭스 ○ 클릭 토글
  const checkCells = document.querySelectorAll('#reportPaper .dist-check-cell');
  checkCells.forEach(cell => {
    cell.addEventListener('click', () => {
      const key = cell.dataset.key;
      if (!rm.matrixOverrides) rm.matrixOverrides = {};
      const current = cell.textContent.trim() === '○';
      rm.matrixOverrides[key] = !current;
      cell.textContent = !current ? '○' : '';
      DB.save(targetDs);
    });
  });

  // 3) 사진 3종 슬롯: 파일 업로드, 마우스 휠 크기 조절, 드래그 이동(Pan) 및 붙여넣기
  const setupPhotoSlot = (slotKey) => {
    const slot = document.getElementById(`slotPhoto_${slotKey}`);
    if (!slot) return;
    slot.setAttribute('tabindex', '0');

    if (!rm.photosMeta) rm.photosMeta = {};
    if (!rm.photosMeta[slotKey]) {
      rm.photosMeta[slotKey] = { scale: 1.0, fit: 'cover', posX: 0, posY: 0 };
    }
    const pMeta = rm.photosMeta[slotKey];

    const img = document.getElementById(`imgPhoto_${slotKey}`);
    const stage = document.getElementById(`stagePhoto_${slotKey}`);
    const scaleText = document.getElementById(`scaleText_${slotKey}`);

    const applyImgTransform = () => {
      if (!img) return;
      img.style.objectFit = pMeta.fit || 'cover';
      img.style.transform = `scale(${pMeta.scale}) translate(${pMeta.posX}px, ${pMeta.posY}px)`;
      if (scaleText) {
        scaleText.textContent = `${Math.round(pMeta.scale * 100)}%`;
      }
    };

    // 파일 업로드 헬퍼
    const handleFile = (file) => {
      if (!file || !file.type.startsWith('image/')) return;
      const reader = new FileReader();
      reader.onload = (evt) => {
        if (!rm.photos) rm.photos = {};
        rm.photos[slotKey] = evt.target.result;
        pMeta.scale = 1.0;
        pMeta.posX = 0;
        pMeta.posY = 0;
        DB.save(targetDs);
        renderReportSheet();
        showToast('사진이 첨부되었습니다. (마우스 휠/드래그로 크기·위치 조절 가능)', 'success');
      };
      reader.readAsDataURL(file);
    };

    // 사진이 없을 때 박스 클릭으로 파일 선택
    if (!rm.photos || !rm.photos[slotKey]) {
      slot.addEventListener('click', () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.onchange = (e) => {
          if (e.target.files && e.target.files[0]) handleFile(e.target.files[0]);
        };
        input.click();
      });
    }

    // 사진이 있을 때 툴바 버튼 이벤트 (확대 / 축소 / 리셋 / 교체 / 삭제 / 맞춤토글)
    const btnZoomIn = slot.querySelector('.btn-photo-zoom-in');
    const btnZoomOut = slot.querySelector('.btn-photo-zoom-out');
    const btnFit = slot.querySelector('.btn-photo-fit');
    const btnReset = slot.querySelector('.btn-photo-reset');
    const btnReplace = slot.querySelector('.btn-photo-replace');
    const btnDel = slot.querySelector('.btn-photo-del');

    btnZoomIn?.addEventListener('click', (e) => {
      e.stopPropagation();
      pMeta.scale = Math.min(3.5, Number((pMeta.scale + 0.1).toFixed(2)));
      applyImgTransform();
      DB.save(targetDs);
    });

    btnZoomOut?.addEventListener('click', (e) => {
      e.stopPropagation();
      pMeta.scale = Math.max(0.3, Number((pMeta.scale - 0.1).toFixed(2)));
      applyImgTransform();
      DB.save(targetDs);
    });

    btnFit?.addEventListener('click', (e) => {
      e.stopPropagation();
      pMeta.fit = pMeta.fit === 'contain' ? 'cover' : 'contain';
      btnFit.textContent = pMeta.fit === 'contain' ? '↔채움' : '↕맞춤';
      applyImgTransform();
      DB.save(targetDs);
    });

    btnReset?.addEventListener('click', (e) => {
      e.stopPropagation();
      pMeta.scale = 1.0;
      pMeta.posX = 0;
      pMeta.posY = 0;
      applyImgTransform();
      DB.save(targetDs);
      showToast('사진 크기와 위치가 초기화되었습니다.', 'info');
    });

    btnReplace?.addEventListener('click', (e) => {
      e.stopPropagation();
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.onchange = (ev) => {
        if (ev.target.files && ev.target.files[0]) handleFile(ev.target.files[0]);
      };
      input.click();
    });

    btnDel?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!rm.photos) rm.photos = {};
      rm.photos[slotKey] = null;
      DB.save(targetDs);
      renderReportSheet();
      showToast('사진이 삭제되었습니다.', 'info');
    });

    // 마우스 휠로 크기 조절 (줌인/줌아웃)
    if (stage) {
      stage.addEventListener('wheel', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const delta = e.deltaY < 0 ? 0.08 : -0.08;
        pMeta.scale = Math.min(3.5, Math.max(0.3, Number((pMeta.scale + delta).toFixed(2))));
        applyImgTransform();
        DB.save(targetDs);
      }, { passive: false });

      // 드래그하여 사진 위치 이동 (Pan)
      let isDragging = false;
      let startMouseX = 0, startMouseY = 0;
      let startPosX = 0, startPosY = 0;

      stage.addEventListener('mousedown', (e) => {
        if (e.target.closest('.rpt-photo-toolbar')) return;
        isDragging = true;
        startMouseX = e.clientX;
        startMouseY = e.clientY;
        startPosX = pMeta.posX || 0;
        startPosY = pMeta.posY || 0;
        stage.style.cursor = 'grabbing';
      });

      const onMouseMove = (e) => {
        if (!isDragging) return;
        const dx = e.clientX - startMouseX;
        const dy = e.clientY - startMouseY;
        pMeta.posX = Math.round(startPosX + dx / (pMeta.scale || 1));
        pMeta.posY = Math.round(startPosY + dy / (pMeta.scale || 1));
        applyImgTransform();
      };

      const onMouseUp = () => {
        if (isDragging) {
          isDragging = false;
          stage.style.cursor = 'grab';
          DB.save(targetDs);
        }
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    }

    // 클립보드 붙여넣기 (Ctrl + V)
    slot.addEventListener('paste', (e) => {
      const items = (e.clipboardData || window.clipboardData)?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.indexOf('image') === 0) {
          handleFile(item.getAsFile());
          e.preventDefault();
          break;
        }
      }
    });

    // 드래그 앤 드롭 (깜빡임 완전 방지 & 다중 사진 순차 등록)
    let slotDragCounter = 0;
    ['dragenter', 'dragover'].forEach(name => {
      slot.addEventListener(name, (e) => {
        e.preventDefault();
        e.stopPropagation();
        slotDragCounter++;
        slot.classList.add('dragover');
      });
    });
    slot.addEventListener('dragleave', (e) => {
      e.preventDefault();
      e.stopPropagation();
      slotDragCounter--;
      if (slotDragCounter <= 0) {
        slotDragCounter = 0;
        slot.classList.remove('dragover');
      }
    });
    slot.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      slotDragCounter = 0;
      slot.classList.remove('dragover');

      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        const droppedFiles = Array.from(e.dataTransfer.files);
        const hasImages = droppedFiles.some(f => f.type?.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name));
        if (droppedFiles.length === 1 && hasImages) {
          handleFile(droppedFiles[0]);
        } else if (hasImages) {
          assignPhotosToReport(droppedFiles);
        } else {
          processDroppedFiles(droppedFiles);
        }
      }
    });
  };

  setupPhotoSlot('location');
  setupPhotoSlot('overview');
  setupPhotoSlot('detail');
}

/**
 * 예시 현장 사진 3장을 자동으로 생성하여 채움
 */
function loadSampleReportPhotos() {
  const allDatasets = AppState.datasets;
  if (!allDatasets || allDatasets.length === 0) return;
  const targetDs = allDatasets.find(d => d.id === AppState.selectedReportDsId) || allDatasets[0];
  if (!targetDs) return;

  if (!targetDs.reportMeta) targetDs.reportMeta = {};
  targetDs.reportMeta.photos = generateSamplePhotoUrls();
  targetDs.reportMeta.photosMeta = {
    location: { scale: 1.0, fit: 'cover', posX: 0, posY: 0 },
    overview: { scale: 1.0, fit: 'cover', posX: 0, posY: 0 },
    detail: { scale: 1.0, fit: 'cover', posX: 0, posY: 0 }
  };

  DB.save(targetDs);
  renderReportSheet();
  showToast('예시 현장 사진 3종이 자동으로 첨부되었습니다.', 'success');
}

/**
 * 등록된 사진 3장 비우기
 */
function clearReportPhotos() {
  const allDatasets = AppState.datasets;
  if (!allDatasets || allDatasets.length === 0) return;
  const targetDs = allDatasets.find(d => d.id === AppState.selectedReportDsId) || allDatasets[0];
  if (!targetDs || !targetDs.reportMeta) return;

  targetDs.reportMeta.photos = { location: null, overview: null, detail: null };
  targetDs.reportMeta.photosMeta = {};
  DB.save(targetDs);
  renderReportSheet();
  showToast('사진이 모두 비워졌습니다.', 'info');
}

/**
 * 보고서 화면을 이미지로 내보내기 (인쇄 창 또는 이미지 저장)
 */
function exportReportAsImage() {
  showToast('A4 인쇄 미리보기 창이 열립니다. 대상 프린터에서 "PDF로 저장"을 선택하시면 원본 화질 그대로 PDF 저장이 가능합니다.', 'info');
  setTimeout(() => {
    window.print();
  }, 200);
}

// 인쇄 전후 차트 크기 자동 맞춤
window.addEventListener('beforeprint', () => {
  if (AppState.reportContinuousChart) AppState.reportContinuousChart.resize();
  if (AppState.reportHourlyChart) AppState.reportHourlyChart.resize();
});
window.addEventListener('afterprint', () => {
  if (AppState.reportContinuousChart) AppState.reportContinuousChart.resize();
  if (AppState.reportHourlyChart) AppState.reportHourlyChart.resize();
});

// 전역 함수 노출 (보관함 및 외부 연동용)
window.assignPhotosToReport = assignPhotosToReport;
window.handleMultipleFiles = handleMultipleFiles;
window.processSingleFile = processSingleFile;
window.detectPhotoSlotFromFileName = detectPhotoSlotFromFileName;
