/**
 * 스마트 일정관리 및 공정관리 시스템 (Vanilla JavaScript)
 * - 1. 일정계획(월별 뷰): 첨부 이미지 스타일 테마, 일~토 요일 순서, 대한민국 공휴일 빨간색 표시
 * - 2. 일정계획(분기별 뷰): 2x2 4개월 축소 그리드 (기준월 + 3개월)
 * - 3. 공정관리(공정예정표):
 *      • 기초 데이터 복사/붙여넣기 및 파일 업로드 (항목번호, 공종, 규격, 수량, 수행, 잔여, 단위, 비고)
 *      • 기간 설정 (시작 연/월/주차 ~ 종료 연/월/주차)
 *      • 달 안에 주차(1~4주)를 넣고 색상 칠하기 및 간단한 문구(3개소, 착수 등) 기입
 *      • A3 가로(Landscape) 출력 최적화
 * - 글자 크기 조절 기능 (A- / 100% / A+ / 기본)
 * - localStorage 영구 보관 & JSON 내보내기/가져오기
 */

(() => {
  'use strict';

  // 로컬 스토리지 키
  const STORAGE_KEY_TODOS = 'schedule_manager_todos_v1';
  const STORAGE_KEY_MEMOS = 'schedule_manager_memos_v1';
  const STORAGE_KEY_FONT_SCALE = 'schedule_manager_font_scale_v1';
  const STORAGE_KEY_PROCESS = 'schedule_manager_process_v1';
  const STORAGE_KEY_CLOUD_URL = 'schedule_manager_cloud_url_v1';
  const STORAGE_KEY_ADMIN_PASS = 'schedule_manager_admin_pass_v1';
  const STORAGE_KEY_IS_ADMIN = 'schedule_manager_is_admin_v1';

  // 팀원 배포용 기본 Firebase Realtime Database URL (여기에 입력해두면 팀원 파일에서 설정 없이 바로 연동됩니다)
  // [김해 관망관리 반영 2026-12-15] 원본이 쓰던 kimhae-schedule 은 읽기·쓰기가 막혀 있어(HTTP 401) 관망관리와 같은 클라우드에 저장합니다.
  // 내 컴퓨터(localhost)에서 시험할 때는 실제 일정과 섞이지 않게 따로 저장합니다.
  const IS_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|)$/.test(window.location.hostname);
  const DEFAULT_FIREBASE_URL = `https://water-manager-85b72-default-rtdb.firebaseio.com/waterManager/${IS_LOCAL ? 'schedule_dev' : 'schedule'}.json`;
  const STORAGE_KEY_SYNCED = 'schedule_manager_synced_v1';     // 마지막으로 클라우드와 같았던 내용
  const STORAGE_KEY_AUTH = 'schedule_manager_auth_v1';         // 클라우드에 저장된 비밀번호 확인값(사본)
  const STORAGE_KEY_AUTH_AT = 'schedule_manager_auth_at_v1';   // 이 기기가 로그인했을 때의 비밀번호 변경 시각
  const STORAGE_KEY_CLOUD_AT = 'schedule_manager_cloud_at_v1'; // 그때 클라우드의 반영 시각
  const DEFAULT_ADMIN_PASSWORD = '1234';

  // 요일 이름 매핑 (일요일 시작)
  const DAY_NAMES = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
  const CATEGORY_MAP = {
    work: { label: '업무', emoji: '🏢' },
    meeting: { label: '회의', emoji: '👥' },
    deadline: { label: '마감', emoji: '⏰' },
    personal: { label: '개인', emoji: '🌱' },
    important: { label: '중요', emoji: '⭐' }
  };

  // ==========================================================================
  // 대한민국 공휴일 및 대체공휴일 데이터 (2024년 ~ 2035년 완벽 내장)
  // ==========================================================================
  const FIXED_HOLIDAYS = {
    '01-01': '신정',
    '03-01': '삼일절',
    '05-05': '어린이날',
    '06-06': '현충일',
    '08-15': '광복절',
    '10-03': '개천절',
    '10-09': '한글날',
    '12-25': '성탄절'
  };

  const LUNAR_AND_SUBSTITUTE_HOLIDAYS = {
    '2024-02-09': '설날 연휴', '2024-02-10': '설날', '2024-02-11': '설날 연휴', '2024-02-12': '대체공휴일(설날)',
    '2024-04-10': '제22대 국회의원선거', '2024-05-06': '대체공휴일(어린이날)', '2024-05-15': '부처님오신날',
    '2024-09-16': '추석 연휴', '2024-09-17': '추석', '2024-09-18': '추석 연휴', '2024-10-01': '임시공휴일',

    '2025-01-28': '설날 연휴', '2025-01-29': '설날', '2025-01-30': '설날 연휴', '2025-03-03': '대체공휴일(삼일절)',
    '2025-05-05': '어린이날·부처님오신날', '2025-05-06': '대체공휴일', '2025-10-05': '추석 연휴',
    '2025-10-06': '추석', '2025-10-07': '추석 연휴', '2025-10-08': '대체공휴일(추석)',

    '2026-02-16': '설날 연휴', '2026-02-17': '설날', '2026-02-18': '설날 연휴', '2026-03-02': '대체공휴일(삼일절)',
    '2026-05-24': '부처님오신날', '2026-05-25': '대체공휴일', '2026-06-03': '지방선거', '2026-08-17': '대체공휴일(광복절)',
    '2026-09-24': '추석 연휴', '2026-09-25': '추석', '2026-09-26': '추석 연휴', '2026-10-05': '대체공휴일(개천절)',

    '2027-02-06': '설날 연휴', '2027-02-07': '설날', '2027-02-08': '설날 연휴', '2027-02-09': '대체공휴일(설날)',
    '2027-05-13': '부처님오신날', '2027-08-16': '대체공휴일(광복절)', '2027-09-14': '추석 연휴', '2027-09-15': '추석',
    '2027-09-16': '추석 연휴', '2027-10-04': '대체공휴일(개천절)', '2027-10-11': '대체공휴일(한글날)', '2027-12-27': '대체공휴일(성탄절)',

    '2028-01-26': '설날 연휴', '2028-01-27': '설날', '2028-01-28': '설날 연휴', '2028-05-02': '부처님오신날',
    '2028-10-02': '추석 연휴', '2028-10-03': '개천절·추석', '2028-10-04': '추석 연휴', '2028-10-05': '대체공휴일(추석)',

    '2029-02-12': '설날 연휴', '2029-02-13': '설날', '2029-02-14': '설날 연휴', '2029-05-07': '대체공휴일(어린이날)',
    '2029-05-20': '부처님오신날', '2029-05-21': '대체공휴일', '2029-09-21': '추석 연휴', '2029-09-22': '추석',
    '2029-09-23': '추석 연휴', '2029-09-24': '대체공휴일(추석)',

    '2030-02-02': '설날 연휴', '2030-02-03': '설날', '2030-02-04': '설날 연휴', '2030-02-05': '대체공휴일(설날)',
    '2030-05-06': '대체공휴일(어린이날)', '2030-05-09': '부처님오신날', '2030-09-11': '추석 연휴', '2030-09-12': '추석',
    '2030-09-13': '추석 연휴'
  };

  function getHolidayInfo(year, month, day) {
    const fullDate = formatDate(year, month, day);
    const monthDay = `${pad(month)}-${pad(day)}`;

    if (LUNAR_AND_SUBSTITUTE_HOLIDAYS[fullDate]) {
      return { isHoliday: true, name: LUNAR_AND_SUBSTITUTE_HOLIDAYS[fullDate] };
    }
    if (FIXED_HOLIDAYS[monthDay]) {
      return { isHoliday: true, name: FIXED_HOLIDAYS[monthDay] };
    }
    return null;
  }

  // ==========================================================================
  // 애플리케이션 상태
  // ==========================================================================
  const today = new Date();
  const state = {
    currentView: 'monthly', // 'monthly' | 'quarterly' | 'process'
    year: today.getFullYear(),
    month: today.getMonth() + 1,
    selectedDate: formatDate(today.getFullYear(), today.getMonth() + 1, today.getDate()),
    fontScale: loadFontScale(),
    todos: loadTodos(),
    memos: loadMemos(),
    process: loadProcessData()
  };

  // DOM 캐싱
  const dom = {
    // 탭
    tabMonthly: document.getElementById('tabMonthly'),
    tabQuarterly: document.getElementById('tabQuarterly'),
    tabProcess: document.getElementById('tabProcess'),
    // 뷰 컨테이너
    monthlyView: document.getElementById('monthlyView'),
    quarterlyView: document.getElementById('quarterlyView'),
    processView: document.getElementById('processView'),
    calendarToolbar: document.querySelector('.calendar-toolbar'),
    bottomWorkspace: document.getElementById('bottomWorkspace'),
    calendarBody: document.getElementById('calendarBody'),
    quarterGrid: document.getElementById('quarterGrid'),
    // 네비게이션
    btnPrev: document.getElementById('btnPrev'),
    btnNext: document.getElementById('btnNext'),
    btnToday: document.getElementById('btnToday'),
    displayYear: document.getElementById('displayYear'),
    displayMonth: document.getElementById('displayMonth'),
    displayQuarterInfo: document.getElementById('displayQuarterInfo'),
    selectYear: document.getElementById('selectYear'),
    selectMonth: document.getElementById('selectMonth'),
    viewGuideText: document.getElementById('viewGuideText'),
    // 글자 크기
    btnFontDec: document.getElementById('btnFontDec'),
    btnFontInc: document.getElementById('btnFontInc'),
    btnFontReset: document.getElementById('btnFontReset'),
    fontScaleDisplay: document.getElementById('fontScaleDisplay'),
    // 하단 상세 패널
    selectedDateBadge: document.getElementById('selectedDateBadge'),
    selectedDateTitle: document.getElementById('selectedDateTitle'),
    selectedDayStats: document.getElementById('selectedDayStats'),
    todoForm: document.getElementById('todoForm'),
    inputTime: document.getElementById('inputTime'),
    inputTitle: document.getElementById('inputTitle'),
    inputCategory: document.getElementById('inputCategory'),
    inputMemo: document.getElementById('inputMemo'),
    scheduleList: document.getElementById('scheduleList'),
    emptyScheduleNotice: document.getElementById('emptyScheduleNotice'),
    // 메모
    monthMemoTitle: document.getElementById('monthMemoTitle'),
    monthMemoTextarea: document.getElementById('monthMemoTextarea'),
    memoSaveStatus: document.getElementById('memoSaveStatus'),
    // 백업/복원
    btnPrint: document.getElementById('btnPrint'),
    btnDataMenu: document.getElementById('btnDataMenu'),
    dataDropdown: document.getElementById('dataDropdown'),
    btnOpenCloudModal: document.getElementById('btnOpenCloudModal'),
    btnExportData: document.getElementById('btnExportData'),
    importFileInput: document.getElementById('importFileInput'),
    btnResetData: document.getElementById('btnResetData'),
    // 클라우드 & 관리자 모드
    cloudStatusBadge: document.getElementById('cloudStatusBadge'),
    cloudStatusDot: document.getElementById('cloudStatusDot'),
    cloudStatusText: document.getElementById('cloudStatusText'),
    btnSyncPull: document.getElementById('btnSyncPull'),
    btnSyncPush: document.getElementById('btnSyncPush'),
    btnAdminToggle: document.getElementById('btnAdminToggle'),
    viewerScheduleNotice: document.getElementById('viewerScheduleNotice'),
    viewerProcessNotice: document.getElementById('viewerProcessNotice'),
    toastContainer: document.getElementById('toastContainer'),
    printCalYear: document.getElementById('printCalYear'),
    printCalMonth: document.getElementById('printCalMonth'),
    // 관리자 모달
    adminLoginModal: document.getElementById('adminLoginModal'),
    adminLoginForm: document.getElementById('adminLoginForm'),
    adminPasswordInput: document.getElementById('adminPasswordInput'),
    btnCloseAdminModal: document.getElementById('btnCloseAdminModal'),
    btnCancelAdminLogin: document.getElementById('btnCancelAdminLogin'),
    // 클라우드 설정 모달
    cloudConfigModal: document.getElementById('cloudConfigModal'),
    cloudConfigForm: document.getElementById('cloudConfigForm'),
    cloudDatabaseUrl: document.getElementById('cloudDatabaseUrl'),
    btnCloseCloudModal: document.getElementById('btnCloseCloudModal'),
    btnCancelCloudConfig: document.getElementById('btnCancelCloudConfig'),
    // 기존 모달들
    editModal: document.getElementById('editModal'),
    editForm: document.getElementById('editForm'),
    editTodoId: document.getElementById('editTodoId'),
    editTodoDate: document.getElementById('editTodoDate'),
    editDateInput: document.getElementById('editDateInput'),
    editTimeInput: document.getElementById('editTimeInput'),
    editTitleInput: document.getElementById('editTitleInput'),
    editCategorySelect: document.getElementById('editCategorySelect'),
    editMemoInput: document.getElementById('editMemoInput'),
    btnCloseEditModal: document.getElementById('btnCloseEditModal'),
    btnCancelEdit: document.getElementById('btnCancelEdit'),
    // 공정관리 전용 DOM
    processMainTitle: document.getElementById('processMainTitle'),
    processSubTitle: document.getElementById('processSubTitle'),
    printProcessTitle: document.getElementById('printProcessTitle'),
    printProcessSubtitle: document.getElementById('printProcessSubtitle'),
    procStartYear: document.getElementById('procStartYear'),
    procStartMonth: document.getElementById('procStartMonth'),
    procStartWeek: document.getElementById('procStartWeek'),
    procEndYear: document.getElementById('procEndYear'),
    procEndMonth: document.getElementById('procEndMonth'),
    procEndWeek: document.getElementById('procEndWeek'),
    btnApplyProcessPeriod: document.getElementById('btnApplyProcessPeriod'),
    btnOpenExcelModal: document.getElementById('btnOpenExcelModal'),
    processFileInput: document.getElementById('processFileInput'),
    btnAddProcessRow: document.getElementById('btnAddProcessRow'),
    btnPrintA3: document.getElementById('btnPrintA3'),
    paletteColors: document.getElementById('paletteColors'),
    processTableHead: document.getElementById('processTableHead'),
    processTableBody: document.getElementById('processTableBody'),
    // 엑셀 모달
    excelModal: document.getElementById('excelModal'),
    excelPasteArea: document.getElementById('excelPasteArea'),
    btnCloseExcelModal: document.getElementById('btnCloseExcelModal'),
    btnCancelExcelModal: document.getElementById('btnCancelExcelModal'),
    btnApplyExcelPaste: document.getElementById('btnApplyExcelPaste'),
    // 셀 텍스트 모달
    cellTextModal: document.getElementById('cellTextModal'),
    cellTextForm: document.getElementById('cellTextForm'),
    modalCellRowId: document.getElementById('modalCellRowId'),
    modalCellColKey: document.getElementById('modalCellColKey'),
    cellTextInput: document.getElementById('cellTextInput'),
    modalPaletteColors: document.getElementById('modalPaletteColors'),
    btnCloseCellTextModal: document.getElementById('btnCloseCellTextModal'),
    btnCancelCellText: document.getElementById('btnCancelCellText')
  };

  // ==========================================================================
  // 글자 크기 조절
  // ==========================================================================
  function loadFontScale() {
    try {
      const val = localStorage.getItem(STORAGE_KEY_FONT_SCALE);
      if (val) return parseFloat(val);
    } catch (e) { console.error(e); }
    return 1.0;
  }

  function applyFontScale(scale) {
    const clamped = Math.max(0.75, Math.min(1.4, Math.round(scale * 100) / 100));
    state.fontScale = clamped;
    document.documentElement.style.setProperty('--font-scale', clamped);
    if (dom.fontScaleDisplay) {
      dom.fontScaleDisplay.textContent = `${Math.round(clamped * 100)}%`;
    }
    try {
      localStorage.setItem(STORAGE_KEY_FONT_SCALE, clamped);
    } catch (e) { console.error(e); }
  }

  function initFontControls() {
    applyFontScale(state.fontScale);
    if (dom.btnFontDec) dom.btnFontDec.addEventListener('click', () => applyFontScale(state.fontScale - 0.1));
    if (dom.btnFontInc) dom.btnFontInc.addEventListener('click', () => applyFontScale(state.fontScale + 0.1));
    if (dom.btnFontReset) dom.btnFontReset.addEventListener('click', () => applyFontScale(1.0));
  }

  // ==========================================================================
  // 토스트 알림 시스템
  // ==========================================================================
  function showToast(message, type = 'info', duration = 3200) {
    if (!dom.toastContainer) return;
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    
    let icon = 'ℹ️';
    if (type === 'success') icon = '✅';
    else if (type === 'warning') icon = '⚠️';
    else if (type === 'error') icon = '❌';

    toast.innerHTML = `
      <span class="toast-icon">${icon}</span>
      <span class="toast-text">${escapeHtml(message).replace(/\n/g, '<br>')}</span>
    `;

    dom.toastContainer.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));

    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 350);
    }, duration);
  }

  // ==========================================================================
  // 관리자 모드 & 권한 관리
  // ==========================================================================
  let isAdmin = false;

  function getStoredAdminPassword() {
    try {
      return localStorage.getItem(STORAGE_KEY_ADMIN_PASS) || DEFAULT_ADMIN_PASSWORD;
    } catch (e) {
      return DEFAULT_ADMIN_PASSWORD;
    }
  }

  // [김해 관망관리 반영 2026-12-15] 관리자 비밀번호를 클라우드에 두어 모든 기기에 함께 적용.
  // 비밀번호 자체가 아니라 되돌릴 수 없는 확인값(PBKDF2-SHA256)만 저장합니다.
  const AUTH_ITER = 310000;
  const toHex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  async function hashPassword(pw, saltHex, iter) {
    const salt = new Uint8Array(saltHex.match(/../g).map(h => parseInt(h, 16)));
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
    return toHex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
  }
  // [김해 관망관리 반영 2026-12-21] 클라우드가 잠기면 로그인한 사람만 읽고 쓸 수 있어, 관망관리의 로그인 확인표를 붙임 (우리 클라우드 주소에만)
  async function cloudFetch(url, opt) {
    let u = url;
    if (url.startsWith(DEFAULT_FIREBASE_URL.replace(/waterManager\/.*$/, ''))) {
      try {
        const A = window.parent !== window && window.parent.Access;
        const t = A && A.token ? await A.token() : '';
        if (t) u += (u.includes('?') ? '&' : '?') + 'auth=' + encodeURIComponent(t);
      } catch (e) { /* 따로 연 경우: 로그인 없이 */ }
    }
    return fetch(u, opt);
  }
  function getAuthUrl() {
    return getNormalizedFirebaseUrl(getCloudUrl()).replace(/\.json$/, '_auth.json');
  }
  // 클라우드의 확인값. null = 아직 바꾼 적 없음(처음 비밀번호). 연결이 안 되면 마지막으로 본 사본을 씀
  async function loadAuth() {
    try {
      const resp = await cloudFetch(getAuthUrl(), { cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const auth = await resp.json();
      localStorage.setItem(STORAGE_KEY_AUTH, JSON.stringify(auth));
      return auth;
    } catch (err) {
      const saved = localStorage.getItem(STORAGE_KEY_AUTH);
      if (saved !== null) return JSON.parse(saved);
      throw new Error('비밀번호를 확인하지 못했습니다. 인터넷 연결을 확인해 주세요.');
    }
  }
  async function isPasswordRight(pw, auth) {
    if (!auth) return pw === getStoredAdminPassword();
    return (await hashPassword(pw, auth.salt, auth.iter)) === auth.hash;
  }
  // 다른 기기에서 비밀번호를 바꾸면 이 기기의 관리자 모드도 풀림 (연결이 안 될 때는 그대로)
  async function checkAdminSession() {
    if (!isAdmin) return;
    try {
      const resp = await cloudFetch(getAuthUrl(), { cache: 'no-store' });
      const auth = resp.ok ? await resp.json() : null;
      if (isAdmin && auth && auth.at !== localStorage.getItem(STORAGE_KEY_AUTH_AT)) {
        setAdminMode(false, false);
        showToast('관리자 비밀번호가 바뀌었습니다. 새 비밀번호로 다시 로그인해 주세요.', 'warning', 6000);
      }
    } catch (e) { /* 오프라인 */ }
  }
  function rememberLogin(auth) {
    try { localStorage.setItem(STORAGE_KEY_AUTH_AT, (auth && auth.at) || ''); } catch (e) { console.error(e); }
  }

  function setAdminMode(active, showNotification = true) {
    isAdmin = !!active;
    try {
      localStorage.setItem(STORAGE_KEY_IS_ADMIN, isAdmin ? 'true' : 'false');
    } catch (e) {}

    if (isAdmin) {
      document.body.classList.remove('viewer-mode');
      if (dom.btnAdminToggle) {
        dom.btnAdminToggle.textContent = '👑 관리자(로그아웃)';
        dom.btnAdminToggle.classList.add('is-admin');
        dom.btnAdminToggle.title = '클릭하면 뷰어(팀원) 모드로 전환됩니다';
      }
      if (dom.btnSyncPush) {
        dom.btnSyncPush.style.display = 'inline-flex';
      }
      if (dom.monthMemoTextarea) {
        dom.monthMemoTextarea.readOnly = false;
      }
      if (showNotification) {
        showToast('👑 관리자 모드로 전환되었습니다. 이제 일정을 등록/수정하고 클라우드에 반영할 수 있습니다.', 'success');
      }
    } else {
      document.body.classList.add('viewer-mode');
      if (dom.btnAdminToggle) {
        dom.btnAdminToggle.textContent = '🔐 관리자 로그인';
        dom.btnAdminToggle.classList.remove('is-admin');
        dom.btnAdminToggle.title = '관리자 비밀번호를 입력하여 일정 수정 권한을 얻습니다';
      }
      if (dom.btnSyncPush) {
        dom.btnSyncPush.style.display = 'none';
      }
      if (dom.monthMemoTextarea) {
        dom.monthMemoTextarea.readOnly = true;
      }
      if (showNotification) {
        showToast('👀 팀원 조회(읽기 전용) 모드로 전환되었습니다.', 'info');
      }
    }

    // 모드 전환에 따른 화면 갱신
    if (state.currentView === 'process') {
      renderProcessTable();
    }
    renderMonthMemo();
  }

  function initAdminAuth() {
    // [김해 관망관리 반영 2026-12-15] 주소에 ?admin=1 을 붙이면 비밀번호 없이 관리자가 되던 것은 뺌
    let savedAdmin = false;
    try {
      savedAdmin = localStorage.getItem(STORAGE_KEY_IS_ADMIN) === 'true';
    } catch (e) {}

    setAdminMode(savedAdmin, false);
  }

  function openAdminLoginModal() {
    if (dom.adminPasswordInput) dom.adminPasswordInput.value = '';
    setFormError('adminLoginError', '');
    if (dom.adminLoginModal) dom.adminLoginModal.showModal();
  }

  function closeAdminLoginModal() {
    if (dom.adminLoginModal) dom.adminLoginModal.close();
  }

  // ==========================================================================
  // 클라우드(Firebase) 실시간 동기화 모듈
  // ==========================================================================
  function getCloudUrl() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY_CLOUD_URL);
      if (stored && stored.trim()) return stored.trim();
    } catch (e) {}
    return DEFAULT_FIREBASE_URL ? DEFAULT_FIREBASE_URL.trim() : '';
  }

  function setCloudUrl(url) {
    try {
      localStorage.setItem(STORAGE_KEY_CLOUD_URL, (url || '').trim());
      return true;
    } catch (e) {
      console.error(e);
      return false;
    }
  }

  function getNormalizedFirebaseUrl(rawUrl) {
    if (!rawUrl) return '';
    let url = rawUrl.trim();
    if (!url) return '';
    if (!/^https?:\/\//i.test(url)) {
      url = 'https://' + url;
    }
    if (url.endsWith('.json')) {
      return url;
    }
    url = url.replace(/\/+$/, '');
    return url + '/schedule_data.json';
  }

  function updateCloudStatus(type, text) {
    if (!dom.cloudStatusDot || !dom.cloudStatusText) return;
    dom.cloudStatusDot.className = `status-dot ${type}`;
    dom.cloudStatusText.textContent = text;
  }

  // [김해 관망관리 반영 2026-12-15] 아직 클라우드에 반영하지 않은 수정이 있는지 (자동 불러오기가 덮어쓰지 않게)
  function snapshot() {
    const proc = Object.assign({}, state.process);
    delete proc.selectedColor;
    return JSON.stringify([state.todos, state.memos, proc]);
  }
  function isDirty() {
    try {
      const synced = localStorage.getItem(STORAGE_KEY_SYNCED);
      if (synced !== null) return synced !== snapshot();
      return [STORAGE_KEY_TODOS, STORAGE_KEY_MEMOS, STORAGE_KEY_PROCESS].some(k => localStorage.getItem(k) !== null);
    } catch (e) { return false; }
  }
  function markSynced(at) {
    try {
      localStorage.setItem(STORAGE_KEY_SYNCED, snapshot());
      localStorage.setItem(STORAGE_KEY_CLOUD_AT, at || '');
    } catch (e) { console.error(e); }
  }
  function showDirtyStatus() {
    if (isDirty()) updateCloudStatus('syncing', '반영 전 수정 있음');
  }

  async function fetchFromCloud(isSilent = false) {
    const rawUrl = getCloudUrl();
    if (!rawUrl) {
      updateCloudStatus('local', '로컬 모드');
      return;
    }

    const apiUrl = getNormalizedFirebaseUrl(rawUrl);
    updateCloudStatus('syncing', '동기화 중...');

    try {
      const resp = await cloudFetch(apiUrl, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        cache: 'no-store'
      });

      if (!resp.ok) {
        throw new Error(`서버 응답 오류 (HTTP ${resp.status})`);
      }

      const cloudData = await resp.json();

      if (cloudData && typeof cloudData === 'object') {
        // [김해 관망관리 반영 2026-12-15] 반영하지 않은 수정은 자동으로 덮어쓰지 않고, 버튼으로 불러올 때는 물어봅니다.
        if (isDirty() && (isSilent || !confirm('아직 클라우드에 반영하지 않은 수정이 있습니다.\n클라우드 내용으로 바꾸면 그 수정은 사라집니다. 불러올까요?'))) {
          showDirtyStatus();
          if (isSilent) showToast('이 기기에 아직 클라우드에 반영하지 않은 수정이 있어 그대로 두었습니다.', 'warning');
          return;
        }
        // Firebase 는 빈 목록을 저장하지 않으므로, 없으면 빈 것으로 봅니다(모두 지운 것도 팀원에게 반영).
        state.todos = cloudData.todos || {};
        saveTodos();
        state.memos = cloudData.memos || {};
        saveMemos();
        if (cloudData.process) {
          const color = state.process.selectedColor;
          state.process = cloudData.process;
          if (!Array.isArray(state.process.rows)) state.process.rows = Object.values(state.process.rows || {});
          state.process.selectedColor = color;
          saveProcessData();
        }
        markSynced(cloudData.updatedAt);

        renderAll();
        updateCloudStatus('online', '동기화 완료');

        const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        if (!isSilent) {
          showToast(`☁️ 클라우드 최신 일정을 성공적으로 불러왔습니다. (${timeStr})`, 'success');
        }
      } else {
        updateCloudStatus('online', '클라우드 연결됨');
        showDirtyStatus();
        if (!isSilent) {
          showToast('☁️ 클라우드에 연결되었습니다. (저장된 일정이 없어 로컬 데이터를 표시합니다)', 'info');
        }
      }
    } catch (err) {
      console.warn('Firebase fetch error:', err);
      updateCloudStatus('offline', '오프라인(로컬)');
      if (!isSilent) {
        showToast('⚠️ 클라우드에서 일정을 가져오지 못했습니다. 내 컴퓨터의 로컬 일정을 표시합니다.', 'warning');
      }
    }
  }

  async function pushToCloud() {
    if (!isAdmin) {
      showToast('일정 클라우드 반영은 관리자만 가능합니다.', 'warning');
      return;
    }

    const rawUrl = getCloudUrl();
    if (!rawUrl) {
      openCloudModal();
      showToast('⚠️ 클라우드 서버 URL이 설정되어 있지 않습니다. Firebase URL을 먼저 입력해 주세요.', 'warning', 4500);
      return;
    }

    const apiUrl = getNormalizedFirebaseUrl(rawUrl);
    updateCloudStatus('syncing', '반영 중...');

    // [김해 관망관리 반영 2026-12-15] 다른 사람이 그새 반영한 내용이 있으면 덮어쓰기 전에 물어봅니다.
    try {
      const r = await cloudFetch(apiUrl.replace(/\.json$/, '/updatedAt.json'), { cache: 'no-store' });
      const at = r.ok ? await r.json() : null;
      if (at && at !== localStorage.getItem(STORAGE_KEY_CLOUD_AT) &&
          !confirm(`다른 곳에서 먼저 반영한 일정이 있습니다. (${new Date(at).toLocaleString('ko-KR')})\n지금 이 화면의 내용으로 모두 바꿀까요?`)) {
        showDirtyStatus();
        return;
      }
    } catch (e) { /* 확인하지 못하면 아래 저장에서 오류를 알립니다 */ }

    const payload = {
      version: '1.2',
      updatedAt: new Date().toISOString(),
      updatedBy: 'admin',
      todos: state.todos,
      memos: state.memos,
      process: state.process
    };

    try {
      const resp = await cloudFetch(apiUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }

      markSynced(payload.updatedAt);
      updateCloudStatus('online', '반영 완료');
      showToast('🎉 클라우드에 최신 일정이 성공적으로 반영되었습니다!\n이제 팀원들이 이 화면을 열면 방금 수정한 일정을 보게 됩니다.', 'success', 4500);
    } catch (err) {
      console.error('Firebase PUT error:', err);
      updateCloudStatus('error', '반영 실패');
      showToast(`❌ 클라우드 반영 실패: ${err.message}\n(로그인한 계정이 허용 명단에 있는지 확인해 주세요)`, 'error', 5500);
    }
  }

  function openCloudModal() {
    if (dom.cloudDatabaseUrl) dom.cloudDatabaseUrl.value = getCloudUrl();
    if (dom.cloudConfigModal) dom.cloudConfigModal.showModal();
  }

  function closeCloudModal() {
    if (dom.cloudConfigModal) dom.cloudConfigModal.close();
  }

  // ==========================================================================
  // 기본 데이터 입출력 (localStorage)
  // ==========================================================================
  function loadTodos() {
    try {
      const data = localStorage.getItem(STORAGE_KEY_TODOS);
      if (data) return JSON.parse(data);
    } catch (e) { console.error(e); }
    return getInitialSampleTodos();
  }

  function saveTodos() {
    try { localStorage.setItem(STORAGE_KEY_TODOS, JSON.stringify(state.todos)); } catch (e) { console.error(e); }
    showDirtyStatus();
  }

  function loadMemos() {
    try {
      const data = localStorage.getItem(STORAGE_KEY_MEMOS);
      if (data) return JSON.parse(data);
    } catch (e) { console.error(e); }
    return {}; // [김해 관망관리 반영 2026-12-15] 예시 메모는 넣지 않음
  }

  function saveMemos() {
    try { localStorage.setItem(STORAGE_KEY_MEMOS, JSON.stringify(state.memos)); } catch (e) { console.error(e); }
    showDirtyStatus();
  }

  function getInitialSampleTodos() {
    return {}; // [김해 관망관리 반영 2026-12-15] 예시 일정은 넣지 않음 (실제 일정과 섞이지 않게)
  }

  // ==========================================================================
  // 유틸리티 함수
  // ==========================================================================
  function pad(num) { return String(num).padStart(2, '0'); }
  function formatDate(year, month, day) { return `${year}-${pad(month)}-${pad(day)}`; }
  function parseDateString(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return { year: y, month: m, day: d };
  }
  function getDayOfWeek(year, month, day) {
    // 0: 일요일 ~ 6: 토요일
    return new Date(year, month - 1, day).getDay();
  }
  function getDayOfWeekName(year, month, day) { return DAY_NAMES[getDayOfWeek(year, month, day)]; }
  function getDaysInMonth(year, month) { return new Date(year, month, 0).getDate(); }
  function getShiftedMonth(baseYear, baseMonth, offset) {
    const d = new Date(baseYear, baseMonth - 1 + offset, 1);
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  }

  // ==========================================================================
  // 캘린더 네비게이션 툴바
  // ==========================================================================
  function initQuickJumpControls() {
    const startYear = state.year - 5;
    const endYear = state.year + 10;
    dom.selectYear.innerHTML = '';
    for (let y = startYear; y <= endYear; y++) {
      const opt = document.createElement('option');
      opt.value = y;
      opt.textContent = `${y}년`;
      if (y === state.year) opt.selected = true;
      dom.selectYear.appendChild(opt);
    }

    dom.selectMonth.innerHTML = '';
    for (let m = 1; m <= 12; m++) {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = `${m}월`;
      if (m === state.month) opt.selected = true;
      dom.selectMonth.appendChild(opt);
    }

    dom.selectYear.addEventListener('change', () => {
      state.year = parseInt(dom.selectYear.value, 10);
      renderAll();
    });

    dom.selectMonth.addEventListener('change', () => {
      state.month = parseInt(dom.selectMonth.value, 10);
      renderAll();
    });
  }

  function updateToolbarDisplay() {
    dom.displayYear.textContent = state.year;
    dom.displayMonth.textContent = `${state.month}월`;
    dom.selectYear.value = state.year;
    dom.selectMonth.value = state.month;

    // A3 인쇄 헤더 업데이트
    if (dom.printCalYear) dom.printCalYear.textContent = state.year;
    if (dom.printCalMonth) dom.printCalMonth.textContent = `${state.month}월 일정표`;

    if (state.currentView === 'quarterly') {
      const endMonthInfo = getShiftedMonth(state.year, state.month, 3);
      dom.displayQuarterInfo.style.display = 'inline-block';
      dom.displayQuarterInfo.textContent = `(4개월 뷰: ${state.month}월 ~ ${endMonthInfo.year !== state.year ? endMonthInfo.year + '년 ' : ''}${endMonthInfo.month}월)`;
      dom.viewGuideText.textContent = '💡 4개월 그리드에서 날짜를 선택하면 하단에 일정이 연동됩니다';
    } else {
      dom.displayQuarterInfo.style.display = 'none';
      dom.viewGuideText.textContent = '💡 날짜를 클릭하면 하단에 상세 일정이 열립니다';
    }
  }

  // ==========================================================================
  // 1. 월별 달력 렌더링 (일~토 요일 순서, 2027년 2월 깨짐 완벽 방어)
  // ==========================================================================
  function renderMonthlyCalendar() {
    const year = state.year;
    const month = state.month;
    const firstDayIndex = getDayOfWeek(year, month, 1); // 0=일 ~ 6=토
    const totalDays = getDaysInMonth(year, month);
    const prevMonthDays = getDaysInMonth(year, month - 1);

    dom.calendarBody.innerHTML = '';
    const cells = [];

    // 1. 이전 달 날짜 채우기
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const prevDate = prevMonthDays - i;
      const prevShift = getShiftedMonth(year, month, -1);
      const dateStr = formatDate(prevShift.year, prevShift.month, prevDate);
      cells.push(createDayCell(prevShift.year, prevShift.month, prevDate, dateStr, true, cells.length % 7));
    }

    // 2. 당월 날짜 채우기
    for (let day = 1; day <= totalDays; day++) {
      const dateStr = formatDate(year, month, day);
      cells.push(createDayCell(year, month, day, dateStr, false, cells.length % 7));
    }

    // 3. 다음 달 날짜 채우기 (최소 35칸 또는 42칸 유지)
    let nextDate = 1;
    const nextShift = getShiftedMonth(year, month, 1);
    const targetCellCount = cells.length <= 28 ? 35 : (cells.length <= 35 ? 35 : 42);

    while (cells.length < targetCellCount || cells.length % 7 !== 0) {
      const dateStr = formatDate(nextShift.year, nextShift.month, nextDate);
      cells.push(createDayCell(nextShift.year, nextShift.month, nextDate, dateStr, true, cells.length % 7));
      nextDate++;
    }

    document.body.style.setProperty('--cal-rows', cells.length / 7);
    // 4. 셀들을 정확히 7개씩 행(tr)으로 분할
    for (let i = 0; i < cells.length; i += 7) {
      const tr = document.createElement('tr');
      for (let j = 0; j < 7; j++) {
        tr.appendChild(cells[i + j]);
      }
      dom.calendarBody.appendChild(tr);
    }
  }

  function createDayCell(y, m, d, dateStr, isOtherMonth, dayOfWeekIndex) {
    const td = document.createElement('td');
    td.dataset.date = dateStr;

    if (isOtherMonth) td.classList.add('other-month');
    if (dayOfWeekIndex === 0) td.classList.add('day-sun');
    if (dayOfWeekIndex === 6) td.classList.add('day-sat');

    const holiday = getHolidayInfo(y, m, d);
    if (holiday) td.classList.add('day-holiday');

    const todayStr = formatDate(today.getFullYear(), today.getMonth() + 1, today.getDate());
    if (dateStr === todayStr) td.classList.add('today');
    if (dateStr === state.selectedDate) td.classList.add('selected');

    const dayWrap = document.createElement('div');
    dayWrap.className = 'day-number-wrap';

    const dayNumber = document.createElement('span');
    dayNumber.className = 'day-number';
    dayNumber.textContent = pad(d);
    dayWrap.appendChild(dayNumber);

    if (holiday) {
      const holidayLabel = document.createElement('span');
      holidayLabel.className = 'holiday-label';
      holidayLabel.textContent = holiday.name;
      holidayLabel.title = holiday.name;
      dayWrap.appendChild(holidayLabel);
    }
    td.appendChild(dayWrap);

    // 일정 칩
    const dayTodos = state.todos[dateStr] || [];
    if (dayTodos.length > 0) {
      const maxChips = fullOn ? dayTodos.length : 3; // 전체보기에서는 모두
      const eventList = document.createElement('div');
      eventList.className = 'cell-events-list';

      dayTodos.slice(0, maxChips).forEach(item => {
        const chip = document.createElement('div');
        chip.className = `event-chip cat-${item.category || 'work'}`;
        if (item.completed) chip.classList.add('completed');

        let html = '';
        if (item.time) html += `<span class="event-chip-time">${item.time}</span>`;
        html += `<span class="event-chip-title">${escapeHtml(item.title)}</span>`;
        chip.innerHTML = html;
        chip.title = `${item.time ? '[' + item.time + '] ' : ''}${item.title}${item.memo ? ' - ' + item.memo : ''}`;
        eventList.appendChild(chip);
      });

      if (dayTodos.length > maxChips) {
        const moreTag = document.createElement('div');
        moreTag.className = 'event-more-tag';
        moreTag.textContent = `+${dayTodos.length - maxChips}건 더보기`;
        eventList.appendChild(moreTag);
      }
      td.appendChild(eventList);
    }

    td.addEventListener('click', () => selectDate(dateStr, y, m));
    return td;
  }

  // ==========================================================================
  // 2. 분기별 달력 렌더링 (4개월 2x2 축소 그리드)
  // ==========================================================================
  function renderQuarterlyCalendar() {
    dom.quarterGrid.innerHTML = '';
    for (let i = 0; i < 4; i++) {
      const target = getShiftedMonth(state.year, state.month, i);
      const card = createMiniMonthCard(target.year, target.month, i === 0);
      dom.quarterGrid.appendChild(card);
    }
  }

  function createMiniMonthCard(year, month, isBaseMonth) {
    const card = document.createElement('div');
    card.className = 'mini-month-card';

    const header = document.createElement('div');
    header.className = 'mini-month-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'mini-month-title';
    titleWrap.innerHTML = `
      <span>${month}월</span>
      <span class="mini-month-year-badge">${year}년</span>
      ${isBaseMonth ? '<span style="font-size: 0.72rem; background: rgba(255,255,255,0.3); padding: 2px 6px; border-radius: 4px;">기준월</span>' : ''}
    `;

    const jumpBtn = document.createElement('button');
    jumpBtn.type = 'button';
    jumpBtn.className = 'btn-jump-month';
    jumpBtn.textContent = '월별로 크게 보기 ↗';
    jumpBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.year = year;
      state.month = month;
      switchView('monthly');
    });

    header.appendChild(titleWrap);
    header.appendChild(jumpBtn);
    card.appendChild(header);

    const table = document.createElement('table');
    table.className = 'mini-calendar-table';

    const thead = document.createElement('thead');
    thead.innerHTML = `
      <tr>
        <th class="col-sun">일</th><th>월</th><th>화</th><th>수</th><th>목</th><th>금</th><th class="col-sat">토</th>
      </tr>
    `;
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    const firstDayIndex = getDayOfWeek(year, month, 1);
    const totalDays = getDaysInMonth(year, month);
    const prevMonthDays = getDaysInMonth(year, month - 1);
    const cells = [];

    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const prevDate = prevMonthDays - i;
      const prevShift = getShiftedMonth(year, month, -1);
      const dateStr = formatDate(prevShift.year, prevShift.month, prevDate);
      cells.push(createMiniDayCell(prevShift.year, prevShift.month, prevDate, dateStr, true, cells.length % 7));
    }

    for (let day = 1; day <= totalDays; day++) {
      const dateStr = formatDate(year, month, day);
      cells.push(createMiniDayCell(year, month, day, dateStr, false, cells.length % 7));
    }

    let nextDate = 1;
    const nextShift = getShiftedMonth(year, month, 1);
    const targetCellCount = cells.length <= 28 ? 35 : (cells.length <= 35 ? 35 : 42);
    while (cells.length < targetCellCount || cells.length % 7 !== 0) {
      const dateStr = formatDate(nextShift.year, nextShift.month, nextDate);
      cells.push(createMiniDayCell(nextShift.year, nextShift.month, nextDate, dateStr, true, cells.length % 7));
      nextDate++;
    }

    for (let i = 0; i < cells.length; i += 7) {
      const tr = document.createElement('tr');
      for (let j = 0; j < 7; j++) tr.appendChild(cells[i + j]);
      tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    card.appendChild(table);
    return card;
  }

  function createMiniDayCell(y, m, d, dateStr, isOtherMonth, dayOfWeekIndex) {
    const td = document.createElement('td');
    td.dataset.date = dateStr;

    if (isOtherMonth) td.classList.add('other-month');
    if (dayOfWeekIndex === 0) td.classList.add('day-sun');
    if (dayOfWeekIndex === 6) td.classList.add('day-sat');

    const holiday = getHolidayInfo(y, m, d);
    if (holiday) {
      td.classList.add('day-holiday');
      td.title = `${dateStr} [${holiday.name}]`;
    }

    const todayStr = formatDate(today.getFullYear(), today.getMonth() + 1, today.getDate());
    if (dateStr === todayStr) td.classList.add('today');
    if (dateStr === state.selectedDate) td.classList.add('selected');

    const numWrap = document.createElement('div');
    numWrap.className = 'mini-day-num-wrap';

    const numSpan = document.createElement('span');
    numSpan.className = 'mini-day-num';
    numSpan.textContent = pad(d);
    numWrap.appendChild(numSpan);

    if (holiday) {
      const hBadge = document.createElement('span');
      hBadge.className = 'mini-holiday-badge';
      hBadge.textContent = holiday.name.length > 4 ? holiday.name.substring(0, 3) + '..' : holiday.name;
      numWrap.appendChild(hBadge);
    }
    td.appendChild(numWrap);

    const dayTodos = state.todos[dateStr] || [];
    if (dayTodos.length > 0) {
      const dotsWrap = document.createElement('div');
      dotsWrap.className = 'mini-event-dots';
      dayTodos.slice(0, 3).forEach(item => {
        const dot = document.createElement('span');
        dot.className = `mini-dot cat-${item.category || 'work'}`;
        dotsWrap.appendChild(dot);
      });
      td.appendChild(dotsWrap);

      const firstTitle = document.createElement('div');
      firstTitle.className = 'mini-event-summary';
      firstTitle.textContent = dayTodos[0].title;
      td.appendChild(firstTitle);
    }

    td.addEventListener('click', () => selectDate(dateStr, y, m));
    return td;
  }

  // ==========================================================================
  // 날짜 선택 및 하단 일정 관리 패널 연동
  // ==========================================================================
  function selectDate(dateStr, year, month) {
    state.selectedDate = dateStr;
    document.querySelectorAll('td.selected').forEach(el => el.classList.remove('selected'));
    document.querySelectorAll(`td[data-date="${dateStr}"]`).forEach(el => el.classList.add('selected'));
    renderSelectedDatePanel();
    if (fullOn) document.body.classList.add('full-day'); // 전체보기에서는 그날 일정을 작은 창으로
  }

  function renderSelectedDatePanel() {
    const { year, month, day } = parseDateString(state.selectedDate);
    const dayName = getDayOfWeekName(year, month, day);
    const holiday = getHolidayInfo(year, month, day);

    dom.selectedDateBadge.textContent = `${year}년 ${month}월`;
    let titleHtml = `${year}년 ${month}월 ${pad(day)}일 (${dayName})`;
    if (holiday) {
      titleHtml += ` <span style="color: var(--holiday-color); font-size: 0.9rem; font-weight: 700; margin-left: 6px;">[${holiday.name}]</span>`;
    }
    dom.selectedDateTitle.innerHTML = titleHtml;

    const todoList = state.todos[state.selectedDate] || [];
    dom.selectedDayStats.innerHTML = `<span class="badge badge-count">총 ${todoList.length}건</span>`;

    dom.scheduleList.innerHTML = '';
    if (todoList.length === 0) {
      dom.emptyScheduleNotice.style.display = 'flex';
    } else {
      dom.emptyScheduleNotice.style.display = 'none';

      const sorted = [...todoList].sort((a, b) => {
        if (!a.time) return 1;
        if (!b.time) return -1;
        return a.time.localeCompare(b.time);
      });

      sorted.forEach(item => {
        const li = document.createElement('li');
        li.className = `schedule-item cat-${item.category || 'work'}`;
        if (item.completed) li.classList.add('is-done');

        const catInfo = CATEGORY_MAP[item.category] || CATEGORY_MAP.work;
        li.innerHTML = `
          <div class="item-left">
            <input type="checkbox" class="item-checkbox" ${item.completed ? 'checked' : ''} ${isAdmin ? '' : 'disabled'} title="${isAdmin ? '완료 여부 체크' : '조회 전용'}">
            <div class="item-content">
              <div class="item-time-cat">
                <span class="item-time">${item.time || '종일'}</span>
                <span class="item-cat-badge">${catInfo.emoji} ${catInfo.label}</span>
              </div>
              <div class="item-title">${escapeHtml(item.title)}</div>
              ${item.memo ? `<div class="item-submemo">📝 ${escapeHtml(item.memo)}</div>` : ''}
            </div>
          </div>
          ${isAdmin ? `
          <div class="item-actions">
            <button type="button" class="btn-icon btn-edit" title="수정">✏️</button>
            <button type="button" class="btn-icon delete btn-delete" title="삭제">🗑️</button>
          </div>
          ` : ''}
        `;

        if (isAdmin) {
          li.querySelector('.item-checkbox').addEventListener('change', (e) => {
            item.completed = e.target.checked;
            saveTodos();
            renderSelectedDatePanel();
            renderCalendarOnly();
          });

          const btnEdit = li.querySelector('.btn-edit');
          if (btnEdit) btnEdit.addEventListener('click', () => openEditModal(item));

          const btnDel = li.querySelector('.btn-delete');
          if (btnDel) {
            btnDel.addEventListener('click', () => {
              if (confirm(`'${item.title}' 일정을 삭제하시겠습니까?`)) {
                state.todos[state.selectedDate] = state.todos[state.selectedDate].filter(t => t.id !== item.id);
                if (state.todos[state.selectedDate].length === 0) delete state.todos[state.selectedDate];
                saveTodos();
                renderSelectedDatePanel();
                renderCalendarOnly();
              }
            });
          }
        }

        dom.scheduleList.appendChild(li);
      });
    }
  }

  // 일정 추가 폼
  dom.todoForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!isAdmin) {
      showToast('일정 등록은 관리자만 가능합니다.', 'warning');
      return;
    }
    const title = dom.inputTitle.value.trim();
    if (!title) return;

    const newTodo = {
      id: 'todo_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      time: dom.inputTime.value || '',
      title,
      category: dom.inputCategory.value,
      memo: dom.inputMemo.value.trim(),
      completed: false
    };

    if (!state.todos[state.selectedDate]) state.todos[state.selectedDate] = [];
    state.todos[state.selectedDate].push(newTodo);
    saveTodos();

    dom.inputTitle.value = '';
    dom.inputMemo.value = '';
    renderSelectedDatePanel();
    renderCalendarOnly();
  });

  // 일정 수정 모달
  function openEditModal(todo) {
    dom.editTodoId.value = todo.id;
    dom.editTodoDate.value = state.selectedDate;
    dom.editDateInput.value = state.selectedDate;
    dom.editTimeInput.value = todo.time || '';
    dom.editTitleInput.value = todo.title;
    dom.editCategorySelect.value = todo.category || 'work';
    dom.editMemoInput.value = todo.memo || '';
    dom.editModal.showModal();
  }

  function closeEditModal() { dom.editModal.close(); }
  dom.btnCloseEditModal.addEventListener('click', closeEditModal);
  dom.btnCancelEdit.addEventListener('click', closeEditModal);

  dom.editForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = dom.editTodoId.value;
    const origDate = dom.editTodoDate.value;
    const targetDate = dom.editDateInput.value;
    const title = dom.editTitleInput.value.trim();
    if (!title) return;

    const origList = state.todos[origDate] || [];
    const itemIndex = origList.findIndex(t => t.id === id);
    if (itemIndex === -1) return;

    const updatedItem = {
      ...origList[itemIndex],
      time: dom.editTimeInput.value,
      title,
      category: dom.editCategorySelect.value,
      memo: dom.editMemoInput.value.trim()
    };

    if (origDate === targetDate) {
      state.todos[origDate][itemIndex] = updatedItem;
    } else {
      origList.splice(itemIndex, 1);
      if (origList.length === 0) delete state.todos[origDate];
      if (!state.todos[targetDate]) state.todos[targetDate] = [];
      state.todos[targetDate].push(updatedItem);
      state.selectedDate = targetDate;
    }

    saveTodos();
    closeEditModal();
    renderSelectedDatePanel();
    renderCalendarOnly();
  });

  // 월간 메모장
  let memoDebounceTimer = null;
  function renderMonthMemo() {
    const memoKey = `${state.year}-${pad(state.month)}`;
    dom.monthMemoTitle.textContent = `${state.month}월 중요 메모 & 알림`;
    dom.monthMemoTextarea.value = state.memos[memoKey] || '';
    dom.monthMemoTextarea.readOnly = !isAdmin;
    dom.memoSaveStatus.textContent = isAdmin ? '자동 저장됨' : '조회 전용';
    dom.memoSaveStatus.classList.remove('saving');
  }

  dom.monthMemoTextarea.addEventListener('input', () => {
    if (!isAdmin) return;
    const memoKey = `${state.year}-${pad(state.month)}`;
    dom.memoSaveStatus.textContent = '저장 중...';
    dom.memoSaveStatus.classList.add('saving');
    clearTimeout(memoDebounceTimer);
    memoDebounceTimer = setTimeout(() => {
      state.memos[memoKey] = dom.monthMemoTextarea.value;
      saveMemos();
      dom.memoSaveStatus.textContent = '자동 저장됨';
      dom.memoSaveStatus.classList.remove('saving');
    }, 600);
  });

  // ==========================================================================
  // 3. 공정관리 (공정예정표 - 주차별 간트) 로직
  // ==========================================================================
  function loadProcessData() {
    try {
      const data = localStorage.getItem(STORAGE_KEY_PROCESS);
      if (data) return JSON.parse(data);
    } catch (e) { console.error(e); }
    return getInitialProcessData();
  }

  function saveProcessData() {
    try {
      localStorage.setItem(STORAGE_KEY_PROCESS, JSON.stringify(state.process));
    } catch (e) { console.error(e); }
    showDirtyStatus();
  }

  function getInitialProcessData() {
    // [김해 관망관리 반영 2026-12-15] 공종·단위만 있는 빈 틀. 실제 수량·진행은 공개 파일에 넣지 않고 [데이터 복원] 또는 클라우드로 받음
    return {
      mainTitle: '공정예정표 (유지관리)',
      subTitle: '김해시 상수도관망 전문유지관리 용역 ( ~ 28.04.13)',
      start: { year: 2026, month: 4, week: 1 },
      end: { year: 2028, month: 4, week: 4 },
      selectedColor: '#1f6e69',
      rows: [
        { id: 'p1', itemNo: 'Ⅰ', title: '블록관리', spec: '', qty: '', done: '', remain: '', unit: '', note: '', isHeader: true, weeks: {} },
        { id: 'p2', itemNo: '가.', title: '유량 및 수압관리', spec: '', qty: '', done: '', remain: '', unit: '', note: '', isHeader: true, weeks: {} },
        { id: 'p3', itemNo: '1)', title: '유량분석', spec: '', qty: '', done: '', remain: '', unit: '회', note: '', weeks: {} },
        { id: 'p4', itemNo: '2)', title: '수압분석', spec: '', qty: '', done: '', remain: '', unit: '회', note: '가압장, 배수지', weeks: {} },
        { id: 'p5', itemNo: '나.', title: '기구축 블록정밀', spec: '', qty: '', done: '', remain: '', unit: '', note: '', isHeader: true, weeks: {} },
        { id: 'p6', itemNo: '1)', title: '경계밸브조사', spec: '', qty: '', done: '', remain: '', unit: '소블록', note: '', weeks: {} },
        { id: 'p7', itemNo: '2)', title: '블록고립확인', spec: '', qty: '', done: '', remain: '', unit: '소블록', note: '', weeks: {} },
        { id: 'p8', itemNo: '3)', title: '수압측정', spec: '', qty: '', done: '', remain: '', unit: '회', note: '', weeks: {} },
        { id: 'p9', itemNo: '4)', title: '관망해석 및 검증', spec: '', qty: '', done: '', remain: '', unit: '소블록', note: '', weeks: {} },
        { id: 'p10', itemNo: '5)', title: '인력제어 방안계획', spec: '', qty: '', done: '', remain: '', unit: '소블록', note: '', weeks: {} },
        { id: 'p11', itemNo: '다.', title: '누수관리', spec: '', qty: '', done: '', remain: '', unit: '', note: '', isHeader: true, weeks: {} },
        { id: 'p12', itemNo: '1)', title: '원격누수감시', spec: '', qty: '', done: '', remain: '', unit: '소블록', note: '', weeks: {} },
        { id: 'p13', itemNo: '2)', title: '단계시험', spec: '', qty: '', done: '', remain: '', unit: '소블록', note: '', weeks: {} },
        { id: 'p14', itemNo: '3)', title: '상관식 누수탐사', spec: '', qty: '', done: '', remain: '', unit: 'km', note: '', weeks: {} },
        { id: 'p15', itemNo: '4)', title: '노면음청조사', spec: '', qty: '', done: '', remain: '', unit: 'km', note: '', weeks: {} },
        { id: 'p16', itemNo: '5)', title: '누수확인조사', spec: '', qty: '', done: '', remain: '', unit: '건', note: '', weeks: {} },
        { id: 'p17', itemNo: '6)', title: '누수복구의뢰', spec: '', qty: '', done: '', remain: '', unit: '건', note: '', weeks: {} },
        { id: 'p18', itemNo: 'Ⅱ', title: '수질관리', spec: '', qty: '', done: '', remain: '', unit: '', note: '', isHeader: true, weeks: {} },
        { id: 'p19', itemNo: '가.', title: '관세척 계획수립', spec: '', qty: '', done: '', remain: '', unit: '식', note: '', weeks: {} },
        { id: 'p20', itemNo: '나.', title: '관세척(플러싱)', spec: '', qty: '', done: '', remain: '', unit: '식', note: '', weeks: {} },
        { id: 'p21', itemNo: 'Ⅲ', title: '시설물 관리', spec: '', qty: '', done: '', remain: '', unit: '', note: '', isHeader: true, weeks: {} },
        { id: 'p22', itemNo: '1', title: '밸브기능진단', spec: '', qty: '', done: '', remain: '', unit: '개소', note: '', weeks: {} },
        { id: 'p23', itemNo: 'Ⅳ', title: '상수관망 정보화 관리', spec: '', qty: '', done: '', remain: '', unit: '', note: '', isHeader: true, weeks: {} },
        { id: 'p24', itemNo: '1', title: '관망도 보완작성', spec: '', qty: '', done: '', remain: '', unit: 'km', note: '', weeks: {} },
        { id: 'p25', itemNo: 'Ⅴ', title: '보고서 작성', spec: '', qty: '', done: '', remain: '', unit: '식', note: '', weeks: {} },
        { id: 'p26', itemNo: 'Ⅵ', title: '블록시스템구축 기본계획 수립', spec: '', qty: '', done: '', remain: '', unit: '식', note: '', weeks: {} }
      ]
    };
  }

  // 주차 리스트 생성 알고리즘 (시작 연/월/주 ~ 종료 연/월/주)
  function getProcessWeeksInfo() {
    const start = state.process.start;
    const end = state.process.end;
    const weeks = [];
    const yearMap = {};

    let curY = start.year;
    let curM = start.month;
    let curW = start.week;

    const endCode = end.year * 1000 + end.month * 10 + end.week;

    while (curY * 1000 + curM * 10 + curW <= endCode) {
      const key = `${curY}-${pad(curM)}-w${curW}`;
      const item = { key, year: curY, month: curM, week: curW };
      weeks.push(item);

      if (!yearMap[curY]) yearMap[curY] = { count: 0, months: {} };
      yearMap[curY].count++;

      if (!yearMap[curY].months[curM]) yearMap[curY].months[curM] = { count: 0, weeks: [] };
      yearMap[curY].months[curM].count++;
      yearMap[curY].months[curM].weeks.push(item);

      curW++;
      if (curW > 4) { // 기본 4주차 구성
        curW = 1;
        curM++;
        if (curM > 12) {
          curM = 1;
          curY++;
        }
      }
    }

    return { weeks, yearMap };
  }

  function initProcessPeriodControls() {
    const startY = 2024;
    const endY = 2035;

    [dom.procStartYear, dom.procEndYear].forEach((sel, idx) => {
      sel.innerHTML = '';
      for (let y = startY; y <= endY; y++) {
        const opt = document.createElement('option');
        opt.value = y;
        opt.textContent = `${y}년`;
        sel.appendChild(opt);
      }
    });

    [dom.procStartMonth, dom.procEndMonth].forEach(sel => {
      sel.innerHTML = '';
      for (let m = 1; m <= 12; m++) {
        const opt = document.createElement('option');
        opt.value = m;
        opt.textContent = `${pad(m)}월`;
        sel.appendChild(opt);
      }
    });

    // 상태 반영
    dom.procStartYear.value = state.process.start.year;
    dom.procStartMonth.value = state.process.start.month;
    dom.procStartWeek.value = state.process.start.week;

    dom.procEndYear.value = state.process.end.year;
    dom.procEndMonth.value = state.process.end.month;
    dom.procEndWeek.value = state.process.end.week;

    dom.btnApplyProcessPeriod.addEventListener('click', () => {
      const sY = parseInt(dom.procStartYear.value, 10);
      const sM = parseInt(dom.procStartMonth.value, 10);
      const sW = parseInt(dom.procStartWeek.value, 10);
      const eY = parseInt(dom.procEndYear.value, 10);
      const eM = parseInt(dom.procEndMonth.value, 10);
      const eW = parseInt(dom.procEndWeek.value, 10);

      if (sY * 1000 + sM * 10 + sW > eY * 1000 + eM * 10 + eW) {
        alert('시작 주차가 종료 주차보다 이후일 수 없습니다.');
        return;
      }

      state.process.start = { year: sY, month: sM, week: sW };
      state.process.end = { year: eY, month: eM, week: eW };
      saveProcessData();
      renderProcessTable();
    });

    // 타이틀 입력 변경 연동
    dom.processMainTitle.value = state.process.mainTitle || '공정예정표 (유지관리)';
    dom.processSubTitle.value = state.process.subTitle || '김해시 상수도관망 전문유지관리 용역 ( ~ 28.04.13)';

    dom.processMainTitle.addEventListener('input', () => {
      state.process.mainTitle = dom.processMainTitle.value;
      dom.printProcessTitle.textContent = dom.processMainTitle.value;
      saveProcessData();
    });

    dom.processSubTitle.addEventListener('input', () => {
      state.process.subTitle = dom.processSubTitle.value;
      dom.printProcessSubtitle.textContent = dom.processSubTitle.value;
      saveProcessData();
    });

    dom.printProcessTitle.textContent = dom.processMainTitle.value;
    dom.printProcessSubtitle.textContent = dom.processSubTitle.value;

    // 팔레트 색상 선택
    dom.paletteColors.querySelectorAll('.palette-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        dom.paletteColors.querySelectorAll('.palette-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.process.selectedColor = btn.dataset.color || '';
      });
    });

    // 모달 팔레트 색상 선택
    dom.modalPaletteColors.querySelectorAll('.palette-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        dom.modalPaletteColors.querySelectorAll('.palette-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    // 행 추가 버튼
    dom.btnAddProcessRow.addEventListener('click', () => {
      const newRow = {
        id: 'p_' + Date.now(),
        itemNo: '',
        title: '신규 공종',
        spec: '',
        qty: '',
        done: '',
        remain: '',
        unit: '',
        note: '',
        weeks: {}
      };
      state.process.rows.push(newRow);
      saveProcessData();
      renderProcessTable();
    });

    // A3 가로 인쇄
    dom.btnPrintA3.addEventListener('click', () => {
      document.body.classList.add('printing-process');
      window.print();
      setTimeout(() => {
        document.body.classList.remove('printing-process');
      }, 500);
    });
  }

  // 공정표 렌더링
  // [김해 관망관리 반영 2026-12-15] 클라우드·복원으로 자료가 바뀌면 제목·기간·색상 칸도 맞춤 (원본은 처음 한 번만 채웠음)
  function syncProcessControls() {
    const p = state.process;
    const put = (el, v) => { if (el && document.activeElement !== el) el.value = v; };
    put(dom.processMainTitle, p.mainTitle || '');
    put(dom.processSubTitle, p.subTitle || '');
    dom.printProcessTitle.textContent = p.mainTitle || '';
    dom.printProcessSubtitle.textContent = p.subTitle || '';
    put(dom.procStartYear, p.start.year); put(dom.procStartMonth, p.start.month); put(dom.procStartWeek, p.start.week);
    put(dom.procEndYear, p.end.year); put(dom.procEndMonth, p.end.month); put(dom.procEndWeek, p.end.week);
    dom.paletteColors.querySelectorAll('.palette-btn').forEach(b => b.classList.toggle('active', b.dataset.color === (p.selectedColor || '')));
  }

  function renderProcessTable() {
    const { weeks, yearMap } = getProcessWeeksInfo();

    // 1. thead 3단 구조 생성
    dom.processTableHead.innerHTML = '';

    // Row 1: 연도
    const trYear = document.createElement('tr');
    trYear.innerHTML = `
      <th rowspan="3" class="th-fixed th-item-no">항목<br>번호</th>
      <th rowspan="3" class="th-fixed th-title">공 종</th>
      <th rowspan="3" class="th-fixed th-spec">규격</th>
      <th rowspan="3" class="th-fixed th-qty">수량</th>
      <th rowspan="3" class="th-fixed th-done">수행</th>
      <th rowspan="3" class="th-fixed th-remain">잔여</th>
      <th rowspan="3" class="th-fixed th-unit">단위</th>
    `;

    Object.keys(yearMap).forEach(y => {
      const th = document.createElement('th');
      th.colSpan = yearMap[y].count;
      th.textContent = `${y}년`;
      trYear.appendChild(th);
    });

    trYear.innerHTML += `
      <th rowspan="3" class="th-fixed th-note">비고</th>
      <th rowspan="3" class="th-fixed th-action col-action">관리</th>
    `;
    dom.processTableHead.appendChild(trYear);

    // Row 2: 월
    const trMonth = document.createElement('tr');
    Object.keys(yearMap).forEach(y => {
      Object.keys(yearMap[y].months).forEach(m => {
        const th = document.createElement('th');
        th.colSpan = yearMap[y].months[m].count;
        th.textContent = `${pad(m)}월`;
        trMonth.appendChild(th);
      });
    });
    dom.processTableHead.appendChild(trMonth);

    // Row 3: 주차 (1~4주)
    const trWeek = document.createElement('tr');
    weeks.forEach(w => {
      const th = document.createElement('th');
      th.className = 'th-week';
      th.textContent = `${w.week}주`;
      th.title = `${w.year}년 ${w.month}월 ${w.week}주차`;
      trWeek.appendChild(th);
    });
    dom.processTableHead.appendChild(trWeek);

    // 2. tbody 렌더링
    dom.processTableBody.innerHTML = '';
    state.process.rows.forEach((row, rowIndex) => {
      const tr = document.createElement('tr');
      if (row.isHeader) {
        tr.classList.add(row.itemNo.includes('Ⅰ') || row.itemNo.includes('Ⅱ') || row.itemNo.includes('Ⅲ') || row.itemNo.includes('Ⅳ') || row.itemNo.includes('Ⅴ') || row.itemNo.includes('Ⅵ') ? 'row-level-1' : 'row-level-2');
      }

      // 항목번호
      const tdItemNo = createEditableCell(row, 'itemNo', 'cell-center');
      tr.appendChild(tdItemNo);

      // 공종
      const tdTitle = createEditableCell(row, 'title', 'cell-left');
      if (row.itemNo && (row.itemNo.includes('1)') || row.itemNo.includes('2)') || row.itemNo.includes('3)') || row.itemNo.includes('4)') || row.itemNo.includes('5)') || row.itemNo.includes('6)'))) {
        tdTitle.style.paddingLeft = '22px';
      } else if (row.itemNo && (row.itemNo.includes('가.') || row.itemNo.includes('나.') || row.itemNo.includes('다.'))) {
        tdTitle.style.paddingLeft = '12px';
      }
      tr.appendChild(tdTitle);

      // 규격
      tr.appendChild(createEditableCell(row, 'spec', 'cell-center'));

      // 수량
      const tdQty = createEditableCell(row, 'qty', 'cell-right', (newVal) => recalculateRemain(row));
      tr.appendChild(tdQty);

      // 수행
      const tdDone = createEditableCell(row, 'done', 'cell-right', (newVal) => recalculateRemain(row));
      tr.appendChild(tdDone);

      // 잔여
      const tdRemain = createEditableCell(row, 'remain', 'cell-right');
      tdRemain.id = `remain_${row.id}`;
      tr.appendChild(tdRemain);

      // 단위
      tr.appendChild(createEditableCell(row, 'unit', 'cell-center'));

      // 주차 타임라인 셀들
      weeks.forEach(w => {
        const tdW = document.createElement('td');
        tdW.className = 'proc-cell';
        tdW.dataset.rowId = row.id;
        tdW.dataset.colKey = w.key;

        const cellData = row.weeks ? row.weeks[w.key] : null;
        if (cellData && cellData.color) {
          tdW.classList.add('filled');
          tdW.style.backgroundColor = cellData.color;
          if (cellData.text) {
            tdW.innerHTML = `<span class="proc-cell-text" title="${escapeHtml(cellData.text)}">${escapeHtml(cellData.text)}</span>`;
          }
        }

        // 클릭: 현재 선택된 팔레트 색상으로 토글
        tdW.addEventListener('click', (e) => {
          handleWeekCellClick(row, w.key, tdW);
        });

        // 더블클릭: 문구 및 색상 편집 모달 열기
        tdW.addEventListener('dblclick', (e) => {
          e.preventDefault();
          openCellTextModal(row, w);
        });

        tr.appendChild(tdW);
      });

      // 비고
      tr.appendChild(createEditableCell(row, 'note', 'cell-left'));

      // 삭제 액션 버튼
      const tdAct = document.createElement('td');
      tdAct.className = 'cell-center col-action';
      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'btn-icon delete btn-row-del';
      btnDel.innerHTML = '&times;';
      btnDel.title = '이 행 삭제';
      btnDel.addEventListener('click', () => {
        if (confirm(`'${row.title || '해당 공종'}' 행을 삭제하시겠습니까?`)) {
          state.process.rows.splice(rowIndex, 1);
          saveProcessData();
          renderProcessTable();
        }
      });
      tdAct.appendChild(btnDel);
      tr.appendChild(tdAct);

      dom.processTableBody.appendChild(tr);
    });
  }

  function createEditableCell(row, field, extraClass = '', onAfterChange = null) {
    const td = document.createElement('td');
    td.className = `cell-editable ${extraClass}`;
    td.contentEditable = isAdmin ? 'true' : 'false';
    td.textContent = row[field] || '';

    if (isAdmin) {
      td.addEventListener('blur', () => {
        const val = td.textContent.trim();
        row[field] = val;
        if (onAfterChange) onAfterChange(val);
        saveProcessData();
      });

      td.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          td.blur();
        }
      });
    }

    return td;
  }

  function recalculateRemain(row) {
    const q = parseFloat((row.qty || '').replace(/,/g, ''));
    const d = parseFloat((row.done || '').replace(/,/g, ''));

    if (!isNaN(q) && !isNaN(d)) {
      const r = Math.round((q - d) * 10) / 10;
      row.remain = r.toLocaleString();
      const remainElem = document.getElementById(`remain_${row.id}`);
      if (remainElem) remainElem.textContent = row.remain;
      saveProcessData();
    }
  }

  // 주차 셀 클릭 핸들러
  function handleWeekCellClick(row, colKey, cellElem) {
    if (!isAdmin) {
      showToast('공정표 수정은 관리자만 가능합니다.', 'warning');
      return;
    }
    if (!row.weeks) row.weeks = {};

    const currentColor = state.process.selectedColor;

    if (!currentColor) {
      // 지우개 모드
      delete row.weeks[colKey];
      cellElem.classList.remove('filled');
      cellElem.style.backgroundColor = '';
      cellElem.innerHTML = '';
    } else {
      if (row.weeks[colKey] && row.weeks[colKey].color === currentColor) {
        // 이미 같은 색이면 토글 제거
        delete row.weeks[colKey];
        cellElem.classList.remove('filled');
        cellElem.style.backgroundColor = '';
        cellElem.innerHTML = '';
      } else {
        // 색상 칠하기
        const oldText = row.weeks[colKey] ? row.weeks[colKey].text : '';
        row.weeks[colKey] = { color: currentColor, text: oldText };
        cellElem.classList.add('filled');
        cellElem.style.backgroundColor = currentColor;
        if (oldText) {
          cellElem.innerHTML = `<span class="proc-cell-text" title="${escapeHtml(oldText)}">${escapeHtml(oldText)}</span>`;
        }
      }
    }
    saveProcessData();
  }

  // 주차 셀 문구 및 색상 편집 모달
  function openCellTextModal(row, weekInfo) {
    if (!isAdmin) return;
    dom.modalCellRowId.value = row.id;
    dom.modalCellColKey.value = weekInfo.key;

    const modalTitle = document.getElementById('cellModalTitle');
    modalTitle.textContent = `[${row.title || '공종'}] ${weekInfo.year}년 ${weekInfo.month}월 ${weekInfo.week}주차`;

    const cellData = row.weeks ? row.weeks[weekInfo.key] : null;
    dom.cellTextInput.value = cellData ? cellData.text || '' : '';

    const color = cellData ? cellData.color || '#1f6e69' : state.process.selectedColor || '#1f6e69';
    dom.modalPaletteColors.querySelectorAll('.palette-btn').forEach(btn => {
      if (btn.dataset.color === color) btn.classList.add('active');
      else btn.classList.remove('active');
    });

    dom.cellTextModal.showModal();
  }

  function closeCellTextModal() { dom.cellTextModal.close(); }
  dom.btnCloseCellTextModal.addEventListener('click', closeCellTextModal);
  dom.btnCancelCellText.addEventListener('click', closeCellTextModal);

  dom.cellTextForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const rowId = dom.modalCellRowId.value;
    const colKey = dom.modalCellColKey.value;
    const text = dom.cellTextInput.value.trim();

    const activeColorBtn = dom.modalPaletteColors.querySelector('.palette-btn.active');
    const color = activeColorBtn ? activeColorBtn.dataset.color : '#1f6e69';

    const row = state.process.rows.find(r => r.id === rowId);
    if (!row) return;
    if (!row.weeks) row.weeks = {};

    if (!color && !text) {
      delete row.weeks[colKey];
    } else {
      row.weeks[colKey] = { color: color || '#1f6e69', text };
    }

    saveProcessData();
    closeCellTextModal();
    renderProcessTable();
  });

  // ==========================================================================
  // 엑셀 붙여넣기 및 파일 불러오기 기능
  // ==========================================================================
  dom.btnOpenExcelModal.addEventListener('click', () => {
    dom.excelPasteArea.value = '';
    dom.excelModal.showModal();
  });

  function closeExcelModal() { dom.excelModal.close(); }
  dom.btnCloseExcelModal.addEventListener('click', closeExcelModal);
  dom.btnCancelExcelModal.addEventListener('click', closeExcelModal);

  dom.btnApplyExcelPaste.addEventListener('click', () => {
    const raw = dom.excelPasteArea.value.trim();
    if (!raw) {
      alert('붙여넣을 텍스트가 없습니다.');
      return;
    }

    const mode = document.querySelector('input[name="pasteMode"]:checked').value;
    const newRows = parseExcelText(raw);

    if (newRows.length === 0) {
      alert('유효한 데이터 행을 찾을 수 없습니다.');
      return;
    }

    if (mode === 'replace') {
      state.process.rows = newRows;
    } else {
      state.process.rows = state.process.rows.concat(newRows);
    }

    saveProcessData();
    closeExcelModal();
    renderProcessTable();
    alert(`${newRows.length}개 공종 데이터가 성공적으로 반영되었습니다.`);
  });

  function parseExcelText(text) {
    const lines = text.split(/\r?\n/);
    const parsed = [];

    lines.forEach((line, idx) => {
      if (!line.trim()) return;

      // 탭 또는 쉼표 분리
      const cols = line.includes('\t') ? line.split('\t') : line.split(',');

      // 헤더 건너뛰기
      if (idx === 0 && (cols[0].includes('항목') || cols[1]?.includes('공종'))) return;

      const itemNo = (cols[0] || '').trim();
      const title = (cols[1] || '').trim();
      const spec = (cols[2] || '').trim();
      const qty = (cols[3] || '').trim();
      const done = (cols[4] || '').trim();
      let remain = (cols[5] || '').trim();
      const unit = (cols[6] || '').trim();
      const note = (cols[7] || '').trim();

      // 잔여 자동 계산
      if (!remain && qty && done) {
        const q = parseFloat(qty.replace(/,/g, ''));
        const d = parseFloat(done.replace(/,/g, ''));
        if (!isNaN(q) && !isNaN(d)) remain = (q - d).toLocaleString();
      }

      if (title || itemNo) {
        parsed.push({
          id: 'p_imp_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
          itemNo,
          title,
          spec,
          qty,
          done,
          remain,
          unit,
          note,
          isHeader: !qty && !done && (itemNo.includes('Ⅰ') || itemNo.includes('가.') || itemNo.includes('나.') || itemNo.includes('다.')),
          weeks: {}
        });
      }
    });

    return parsed;
  }

  // 파일 업로드
  dom.processFileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const content = event.target.result;
        const newRows = parseExcelText(content);
        if (newRows.length > 0) {
          if (confirm(`파일에서 ${newRows.length}개의 공종을 불러왔습니다. 기존 표를 교체하시겠습니까? ('취소'를 누르면 기존 표 아래에 추가됩니다)`)) {
            state.process.rows = newRows;
          } else {
            state.process.rows = state.process.rows.concat(newRows);
          }
          saveProcessData();
          renderProcessTable();
          alert('공종 데이터가 성공적으로 반영되었습니다.');
        } else {
          alert('데이터를 파싱할 수 없습니다.');
        }
      } catch (err) {
        alert('파일 처리 중 오류가 발생했습니다: ' + err.message);
      }
    };
    reader.readAsText(file);
    dom.processFileInput.value = '';
  });

  // ==========================================================================
  // 뷰 전환 컨트롤
  // ==========================================================================
  function switchView(viewName) {
    state.currentView = viewName;

    dom.tabMonthly.classList.remove('active');
    dom.tabQuarterly.classList.remove('active');
    dom.tabProcess.classList.remove('active');

    dom.monthlyView.style.display = 'none';
    dom.quarterlyView.style.display = 'none';
    dom.processView.style.display = 'none';

    if (viewName === 'monthly') {
      dom.tabMonthly.classList.add('active');
      dom.monthlyView.style.display = 'block';
      dom.calendarToolbar.style.display = 'flex';
      dom.bottomWorkspace.style.display = 'grid';
      renderMonthlyCalendar();
    } else if (viewName === 'quarterly') {
      dom.tabQuarterly.classList.add('active');
      dom.quarterlyView.style.display = 'block';
      dom.calendarToolbar.style.display = 'flex';
      dom.bottomWorkspace.style.display = 'grid';
      renderQuarterlyCalendar();
    } else if (viewName === 'process') {
      dom.tabProcess.classList.add('active');
      dom.processView.style.display = 'block';
      dom.calendarToolbar.style.display = 'none'; // 공정관리는 전용 툴바 사용
      dom.bottomWorkspace.style.display = 'none';
      renderProcessTable();
    }

    updateToolbarDisplay();
  }

  dom.tabMonthly.addEventListener('click', () => switchView('monthly'));
  dom.tabQuarterly.addEventListener('click', () => switchView('quarterly'));
  dom.tabProcess.addEventListener('click', () => switchView('process'));

  // 달력 이전/다음/오늘
  dom.btnPrev.addEventListener('click', () => {
    const prev = getShiftedMonth(state.year, state.month, -1);
    state.year = prev.year;
    state.month = prev.month;
    renderAll();
  });

  dom.btnNext.addEventListener('click', () => {
    const next = getShiftedMonth(state.year, state.month, 1);
    state.year = next.year;
    state.month = next.month;
    renderAll();
  });

  dom.btnToday.addEventListener('click', () => {
    state.year = today.getFullYear();
    state.month = today.getMonth() + 1;
    state.selectedDate = formatDate(today.getFullYear(), today.getMonth() + 1, today.getDate());
    renderAll();
  });

  // ==========================================================================
  // 클라우드 동기화 및 관리자 모드 이벤트 리스너
  // ==========================================================================
  if (dom.btnSyncPull) {
    dom.btnSyncPull.addEventListener('click', () => fetchFromCloud(false));
  }

  if (dom.btnSyncPush) {
    dom.btnSyncPush.addEventListener('click', () => pushToCloud());
  }

  if (dom.btnAdminToggle) {
    dom.btnAdminToggle.addEventListener('click', () => {
      if (isAdmin) {
        if (confirm('관리자 모드를 로그아웃하고 팀원 조회(읽기 전용) 모드로 전환하시겠습니까?')) {
          setAdminMode(false, true);
        }
      } else {
        openAdminLoginModal();
      }
    });
  }

  // 관리자 로그인 모달 이벤트
  if (dom.btnCloseAdminModal) dom.btnCloseAdminModal.addEventListener('click', closeAdminLoginModal);
  if (dom.btnCancelAdminLogin) dom.btnCancelAdminLogin.addEventListener('click', closeAdminLoginModal);
  if (dom.adminLoginForm) {
    dom.adminLoginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('btnSubmitAdminLogin');
      if (btn.disabled) return;
      btn.disabled = true;
      setFormError('adminLoginError', '');
      try {
        const auth = await loadAuth();
        if (await isPasswordRight((dom.adminPasswordInput.value || '').trim(), auth)) {
          rememberLogin(auth);
          closeAdminLoginModal();
          setAdminMode(true, true);
        } else {
          setFormError('adminLoginError', '관리자 비밀번호가 일치하지 않습니다.');
          dom.adminPasswordInput.select();
        }
      } catch (err) {
        setFormError('adminLoginError', err.message);
      } finally {
        btn.disabled = false;
      }
    });
  }

  // [김해 관망관리 반영 2026-12-15] 관리자 비밀번호 변경 (기존 비밀번호 확인 → 새 비밀번호)
  function setFormError(id, text) {
    const el = document.getElementById(id);
    el.textContent = text;
    el.style.display = text ? 'block' : 'none';
  }
  const passModal = document.getElementById('adminPassModal');
  const passForm = document.getElementById('adminPassForm');
  function openPassModal() {
    closeAdminLoginModal();
    passForm.reset();
    setFormError('adminPassError', '');
    passModal.showModal();
  }
  document.getElementById('btnOpenPassModal').addEventListener('click', openPassModal);
  document.getElementById('btnOpenPassMenu').addEventListener('click', openPassModal);
  document.getElementById('btnClosePassModal').addEventListener('click', () => passModal.close());
  document.getElementById('btnCancelPass').addEventListener('click', () => passModal.close());
  passForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('btnSavePass');
    if (btn.disabled) return;
    const oldInput = document.getElementById('passOld');
    const oldPw = oldInput.value.trim();
    const newPw = document.getElementById('passNew').value.trim();
    const again = document.getElementById('passNew2').value.trim();
    if (newPw.length < 4) return setFormError('adminPassError', '새 비밀번호는 4자 이상으로 정해 주세요.');
    if (newPw !== again) return setFormError('adminPassError', '새 비밀번호 두 칸이 서로 다릅니다.');
    if (newPw === oldPw) return setFormError('adminPassError', '새 비밀번호가 기존 비밀번호와 같습니다.');
    btn.disabled = true;
    setFormError('adminPassError', '');
    try {
      if (!(await isPasswordRight(oldPw, await loadAuth()))) {
        setFormError('adminPassError', '기존 비밀번호가 일치하지 않습니다.');
        oldInput.select();
        return;
      }
      const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
      const auth = { salt, iter: AUTH_ITER, hash: await hashPassword(newPw, salt, AUTH_ITER), at: new Date().toISOString() };
      const resp = await cloudFetch(getAuthUrl(), {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(auth)
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      localStorage.setItem(STORAGE_KEY_AUTH, JSON.stringify(auth));
      localStorage.removeItem(STORAGE_KEY_ADMIN_PASS);
      rememberLogin(auth);
      passForm.reset();
      passModal.close();
      setAdminMode(true, false);
      showToast('🔑 관리자 비밀번호를 바꿨습니다. 다른 기기에서도 새 비밀번호로 로그인합니다.', 'success', 5000);
    } catch (err) {
      setFormError('adminPassError', `바꾸지 못했습니다. 기존 비밀번호를 그대로 씁니다. (${err.message})`);
    } finally {
      btn.disabled = false;
    }
  });

  // [김해 관망관리 반영 2026-12-15] 전체보기: 달력·공정표만 화면에 가득. 전체 화면을 못 쓰는 기기(아이폰)는 창 안에 가득 채움
  let fullOn = false;
  function setFull(on) {
    if (on === fullOn) return;
    fullOn = on;
    document.body.classList.toggle('cal-full', on);
    document.body.classList.remove('full-day');
    let frame = null;
    try { frame = window.frameElement; } catch (e) { /* 다른 사이트 안 */ }
    if (frame) frame.style.cssText = on ? 'position:fixed;inset:0;width:100vw;height:100%;z-index:2147483000;' : '';
    if (on && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => { /* 창 안에 가득 채운 상태로 둠 */ });
    } else if (!on && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    renderCalendarOnly();
  }
  document.getElementById('btnFull').addEventListener('click', () => setFull(true));
  document.getElementById('btnFullExit').addEventListener('click', () => setFull(false));
  document.getElementById('btnFullDayClose').addEventListener('click', () => document.body.classList.remove('full-day'));
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) setFull(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !fullOn || document.querySelector('dialog[open]')) return;
    if (document.body.classList.contains('full-day')) document.body.classList.remove('full-day');
    else setFull(false);
  });

  // 클라우드 설정 모달 이벤트
  if (dom.btnOpenCloudModal) {
    dom.btnOpenCloudModal.addEventListener('click', () => {
      dom.btnDataMenu.parentElement.classList.remove('open');
      openCloudModal();
    });
  }
  if (dom.btnCloseCloudModal) dom.btnCloseCloudModal.addEventListener('click', closeCloudModal);
  if (dom.btnCancelCloudConfig) dom.btnCancelCloudConfig.addEventListener('click', closeCloudModal);
  if (dom.cloudConfigForm) {
    dom.cloudConfigForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const newUrl = dom.cloudDatabaseUrl.value.trim();

      setCloudUrl(newUrl);

      closeCloudModal();
      showToast('☁️ 클라우드 설정이 저장되었습니다. 동기화를 시도합니다...', 'info');
      await fetchFromCloud(false);
    });
  }

  // 데이터 백업/복원
  dom.btnDataMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    dom.btnDataMenu.parentElement.classList.toggle('open');
  });

  document.addEventListener('click', () => dom.btnDataMenu.parentElement.classList.remove('open'));

  dom.btnPrint.addEventListener('click', () => {
    if (state.currentView === 'process') {
      document.body.classList.add('printing-process');
      window.print();
      setTimeout(() => document.body.classList.remove('printing-process'), 500);
    } else {
      document.body.classList.add('printing-calendar');
      window.print();
      setTimeout(() => document.body.classList.remove('printing-calendar'), 500);
    }
  });

  window.addEventListener('afterprint', () => {
    document.body.classList.remove('printing-calendar');
    document.body.classList.remove('printing-process');
  });

  dom.btnExportData.addEventListener('click', () => {
    const exportData = {
      exportDate: new Date().toISOString(),
      version: '1.2',
      todos: state.todos,
      memos: state.memos,
      process: state.process
    };
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `일정_공정관리_백업_${formatDate(today.getFullYear(), today.getMonth() + 1, today.getDate())}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  dom.importFileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const imported = JSON.parse(event.target.result);
        if (imported) {
          if (imported.todos) state.todos = imported.todos;
          if (imported.memos) state.memos = imported.memos;
          if (imported.process) state.process = imported.process;
          saveTodos();
          saveMemos();
          saveProcessData();
          alert('데이터가 성공적으로 복원되었습니다.');
          renderAll();
        }
      } catch (err) { alert('오류: ' + err.message); }
    };
    reader.readAsText(file);
    dom.importFileInput.value = '';
  });

  dom.btnResetData.addEventListener('click', () => {
    if (confirm('모든 일정, 메모, 공정표를 초기화하시겠습니까?')) {
      state.todos = {};
      state.memos = {};
      state.process = getInitialProcessData();
      saveTodos();
      saveMemos();
      saveProcessData();
      renderAll();
    }
  });

  // ==========================================================================
  // 전체 렌더링 파이프라인
  // ==========================================================================
  function renderCalendarOnly() {
    if (state.currentView === 'monthly') renderMonthlyCalendar();
    else if (state.currentView === 'quarterly') renderQuarterlyCalendar();
    else if (state.currentView === 'process') renderProcessTable();
  }

  function renderAll() {
    syncProcessControls();
    updateToolbarDisplay();
    renderCalendarOnly();
    renderSelectedDatePanel();
    renderMonthMemo();
  }

  function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }

  // 초기 실행
  initFontControls();
  initQuickJumpControls();
  initProcessPeriodControls();
  initAdminAuth();
  renderAll();

  // [김해 관망관리 반영 2026-12-15] 9.일정표를 다시 열 때 최신 일정을 조용히 확인 (관망관리 js/app.js 가 부름)
  window.__scheduleRefresh = () => {
    checkAdminSession();
    if (!document.querySelector('dialog[open]') && !isDirty()) fetchFromCloud(true);
  };

  // 페이지 로드 시 클라우드에서 최신 데이터 자동 가져오기
  setTimeout(() => {
    fetchFromCloud(true);
    checkAdminSession();
  }, 100);

})();
