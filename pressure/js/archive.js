/**
 * 스마트 수압 데이터 분석 시스템 - 4번 폴더형 수압자료 및 보고서 보관함
 * (Windows Explorer Style Folder & File Management System)
 * 
 * - IndexedDB 기반 영구 저장 (WaterPressureArchiveDB_v1)
 * - 윈도우 탐색기형 계층형 폴더 트리 (생성, 하위폴더, 이름변경, 삭제, 이동)
 * - 엑셀 수압 데이터(.xlsx, .xls, .csv), 공식 보고서(.html, .pdf, .json), 현장 사진 보관
 * - 컴퓨터에서 직접 드래그 앤 드롭 파일 업로드
 * - 원클릭 연동: 보관된 엑셀자료를 1번 시계열 분석, 2번 수두 분석, 3번 공식 결과표로 즉시 로드
 * - 현재 분석 중인 수압 데이터셋 및 3번 공식 보고서 원클릭 보관
 * - 파일 다운로드, 전체 보관함 JSON 백업 & 복원
 */

// 보관함 IndexedDB 관리자
const ArchiveDB = {
  dbName: 'WaterPressureArchiveDB_v1',
  storeFolders: 'folders',
  storeFiles: 'files',
  db: null,

  async open() {
    if (this.db) return this.db;
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(ArchiveDB.dbName, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(ArchiveDB.storeFolders)) {
          const folderStore = db.createObjectStore(ArchiveDB.storeFolders, { keyPath: 'id' });
          folderStore.createIndex('parentId', 'parentId', { unique: false });
        }
        if (!db.objectStoreNames.contains(ArchiveDB.storeFiles)) {
          const fileStore = db.createObjectStore(ArchiveDB.storeFiles, { keyPath: 'id' });
          fileStore.createIndex('folderId', 'folderId', { unique: false });
        }
      };
      req.onsuccess = async (e) => {
        this.db = e.target.result;
        await this.initDefaultFolders();
        resolve(this.db);
      };
      req.onerror = (e) => {
        console.warn('ArchiveDB 열기 실패:', e);
        resolve(null);
      };
    });
  },

  async initDefaultFolders() {
    const folders = await this.getAllFolders();
    const now = new Date().toISOString();
    if (!folders || folders.length === 0) {
      const initialFolders = [
        { id: 'root', parentId: null, name: '내 수압 보관함', isSystem: true, order: 0, createdAt: now },
        { id: 'f_raw', parentId: 'root', name: '01. 수압 엑셀 원시자료 (최신형 & 2종)', isSystem: false, order: 1, icon: '📊', createdAt: now },
        { id: 'f_photos', parentId: 'root', name: '02. 현장 조사 사진 (위치도·전경·근경)', isSystem: false, order: 2, icon: '📸', createdAt: now },
        { id: 'f_head', parentId: 'root', name: '03. 수리학적 수두 분석 자료', isSystem: false, order: 3, icon: '💧', createdAt: now },
        { id: 'f_report', parentId: 'root', name: '04. 공식 결과표 및 보고서', isSystem: false, order: 4, icon: '📑', createdAt: now }
      ];
      for (const f of initialFolders) {
        await this.putFolder(f);
      }
    } else {
      // 기존 보관함 폴더가 있을 경우 02번 사진 폴더 명칭 및 순서 정비
      const photoFolder = folders.find(f => f.id === 'f_photos' || (f.name && f.name.includes('사진')));
      if (photoFolder && photoFolder.name.includes('04.')) {
        photoFolder.name = '02. 현장 조사 사진 (위치도·전경·근경)';
        photoFolder.order = 2;
        await this.putFolder(photoFolder);
      }
    }
  },

  async getAllFolders() {
    if (!this.db) await this.open();
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(ArchiveDB.storeFolders, 'readonly');
        const req = tx.objectStore(ArchiveDB.storeFolders).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch (e) {
        resolve([]);
      }
    });
  },

  async getFolder(id) {
    if (!this.db) await this.open();
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(ArchiveDB.storeFolders, 'readonly');
        const req = tx.objectStore(ArchiveDB.storeFolders).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
  },

  async putFolder(folder) {
    if (!this.db) await this.open();
    return new Promise((resolve, reject) => {
      try {
        const tx = this.db.transaction(ArchiveDB.storeFolders, 'readwrite');
        const req = tx.objectStore(ArchiveDB.storeFolders).put(folder);
        req.onsuccess = () => resolve(true);
        req.onerror = (e) => reject(e);
      } catch (e) {
        reject(e);
      }
    });
  },

  async deleteFolderRecursive(folderId) {
    if (!this.db) await this.open();
    if (folderId === 'root') return false; // 루트는 삭제 불가

    const allFolders = await this.getAllFolders();
    const allFiles = await this.getAllFiles();

    // 하위 폴더 ID 수집
    const toDeleteFolderIds = [folderId];
    let changed = true;
    while (changed) {
      changed = false;
      for (const f of allFolders) {
        if (toDeleteFolderIds.includes(f.parentId) && !toDeleteFolderIds.includes(f.id)) {
          toDeleteFolderIds.push(f.id);
          changed = true;
        }
      }
    }

    // 해당 폴더들에 속한 파일들 삭제
    const toDeleteFileIds = allFiles.filter(f => toDeleteFolderIds.includes(f.folderId)).map(f => f.id);

    return new Promise((resolve, reject) => {
      try {
        const tx = this.db.transaction([ArchiveDB.storeFolders, ArchiveDB.storeFiles], 'readwrite');
        const folderStore = tx.objectStore(ArchiveDB.storeFolders);
        const fileStore = tx.objectStore(ArchiveDB.storeFiles);

        for (const fid of toDeleteFolderIds) {
          folderStore.delete(fid);
        }
        for (const fileId of toDeleteFileIds) {
          fileStore.delete(fileId);
        }

        tx.oncomplete = () => resolve(true);
        tx.onerror = (e) => reject(e);
      } catch (e) {
        reject(e);
      }
    });
  },

  async getAllFiles() {
    if (!this.db) await this.open();
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(ArchiveDB.storeFiles, 'readonly');
        const req = tx.objectStore(ArchiveDB.storeFiles).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch (e) {
        resolve([]);
      }
    });
  },

  async getFilesByFolder(folderId) {
    if (!this.db) await this.open();
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(ArchiveDB.storeFiles, 'readonly');
        const req = tx.objectStore(ArchiveDB.storeFiles).getAll();
        req.onsuccess = () => {
          const files = (req.result || []).filter(f => f.folderId === folderId);
          resolve(files);
        };
        req.onerror = () => resolve([]);
      } catch (e) {
        resolve([]);
      }
    });
  },

  async getFile(id) {
    if (!this.db) await this.open();
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(ArchiveDB.storeFiles, 'readonly');
        const req = tx.objectStore(ArchiveDB.storeFiles).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
  },

  async putFile(file) {
    if (!this.db) await this.open();
    return new Promise((resolve, reject) => {
      try {
        const tx = this.db.transaction(ArchiveDB.storeFiles, 'readwrite');
        const req = tx.objectStore(ArchiveDB.storeFiles).put(file);
        req.onsuccess = () => resolve(true);
        req.onerror = (e) => reject(e);
      } catch (e) {
        reject(e);
      }
    });
  },

  async deleteFile(id) {
    if (!this.db) await this.open();
    return new Promise((resolve, reject) => {
      try {
        const tx = this.db.transaction(ArchiveDB.storeFiles, 'readwrite');
        const req = tx.objectStore(ArchiveDB.storeFiles).delete(id);
        req.onsuccess = () => resolve(true);
        req.onerror = (e) => reject(e);
      } catch (e) {
        reject(e);
      }
    });
  }
};

// 보관함 전역 상태
const ArchiveState = {
  currentFolderId: 'root',
  selectedItems: new Set(), // '{type}:{id}' (e.g. 'folder:f_raw', 'file:file_123')
  history: ['root'],
  historyIndex: 0,
  viewMode: localStorage.getItem('winArchiveViewMode') || 'grid', // 'grid' | 'list'
  searchQuery: '',
  filterType: 'all', // 'all', 'excel', 'report', 'image'
  sortBy: 'name_asc', // 'name_asc', 'name_desc', 'date_desc', 'date_asc', 'size_desc'
  expandedFolderIds: new Set(['root', 'f_raw', 'f_head', 'f_report', 'f_photos']),
  folders: [],
  files: [],
  initialized: false
};

// 보관함 총괄 매니저
const ArchiveManager = {
  async init() {
    if (ArchiveState.initialized) return;
    await ArchiveDB.open();
    await this.refreshData();
    this.bindEvents();
    ArchiveState.initialized = true;
  },

  async onTabActivated() {
    await this.init();
    await this.refreshData();
    this.renderAll();
  },

  async refreshData() {
    ArchiveState.folders = await ArchiveDB.getAllFolders();
    ArchiveState.files = await ArchiveDB.getAllFiles();
    // 만약 현재 폴더가 존재하지 않으면 root로 리셋
    if (!ArchiveState.folders.some(f => f.id === ArchiveState.currentFolderId)) {
      ArchiveState.currentFolderId = 'root';
    }
  },

  bindEvents() {
    // 툴바 버튼 바인딩
    document.getElementById('btnWinNewFolder')?.addEventListener('click', () => this.openNewFolderModal());
    document.getElementById('btnWinQuickNewFolder')?.addEventListener('click', () => this.openNewFolderModal());
    document.getElementById('btnWinUploadFile')?.addEventListener('click', () => {
      document.getElementById('winFileInput')?.click();
    });

    // 파일 입력 변경 시 업로드
    document.getElementById('winFileInput')?.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        this.handleUploadFiles(Array.from(e.target.files));
        e.target.value = '';
      }
    });

    // 선택 항목 관리 버튼들
    document.getElementById('btnWinMoveSelected')?.addEventListener('click', () => this.openMoveModal());
    document.getElementById('btnWinRenameSelected')?.addEventListener('click', () => this.openRenameModal());
    document.getElementById('btnWinDeleteSelected')?.addEventListener('click', () => this.deleteSelectedItems());
    document.getElementById('btnWinDownloadSelected')?.addEventListener('click', () => this.downloadSelectedItems());

    // 보기 모드 전환 (큰 아이콘 vs 자세히)
    document.getElementById('btnWinViewGrid')?.addEventListener('click', () => this.setViewMode('grid'));
    document.getElementById('btnWinViewList')?.addEventListener('click', () => this.setViewMode('list'));

    // 필터 및 정렬
    document.getElementById('winFilterType')?.addEventListener('change', (e) => {
      ArchiveState.filterType = e.target.value;
      this.renderContent();
    });
    document.getElementById('winSortBy')?.addEventListener('change', (e) => {
      ArchiveState.sortBy = e.target.value;
      this.renderContent();
    });

    // 검색창
    const searchInput = document.getElementById('winSearchInput');
    const searchClear = document.getElementById('btnWinClearSearch');
    searchInput?.addEventListener('input', (e) => {
      ArchiveState.searchQuery = e.target.value.trim().toLowerCase();
      if (searchClear) searchClear.style.display = ArchiveState.searchQuery ? 'block' : 'none';
      this.renderContent();
    });
    searchClear?.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      ArchiveState.searchQuery = '';
      if (searchClear) searchClear.style.display = 'none';
      this.renderContent();
    });

    // 내비게이션 버튼 (뒤로, 앞으로, 상위)
    document.getElementById('btnWinNavBack')?.addEventListener('click', () => this.navBack());
    document.getElementById('btnWinNavForward')?.addEventListener('click', () => this.navForward());
    document.getElementById('btnWinNavUp')?.addEventListener('click', () => this.navUp());

    // 상단 연동 버튼들
    document.getElementById('btnArchiveSyncDatasets')?.addEventListener('click', () => this.openSaveDatasetsModal());
    document.getElementById('btnArchiveSyncReport')?.addEventListener('click', () => this.saveCurrentReport());
    document.getElementById('btnArchiveBackup')?.addEventListener('click', () => this.exportArchiveBackup());
    document.getElementById('btnArchiveRestore')?.addEventListener('click', () => {
      document.getElementById('archiveRestoreFileInput')?.click();
    });
    document.getElementById('archiveRestoreFileInput')?.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        this.importArchiveBackup(e.target.files[0]);
        e.target.value = '';
      }
    });

    // 드래그 앤 드롭 파일 업로드 이벤트 (깜빡임 방지 및 폴더/다중 파일 안정 처리)
    const explorerContainer = document.querySelector('.win-explorer-container') || document.getElementById('winContentArea');
    const dropOverlay = document.getElementById('winDropOverlay');

    if (explorerContainer) {
      ['dragenter', 'dragover'].forEach(name => {
        explorerContainer.addEventListener(name, (e) => {
          const types = e.dataTransfer?.types;
          const hasFiles = (types && Array.from(types).includes('Files')) || (e.dataTransfer?.files && e.dataTransfer.files.length > 0);
          if (hasFiles) {
            e.preventDefault();
            e.stopPropagation();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
            if (typeof window.hideGlobalDropOverlay === 'function') window.hideGlobalDropOverlay();
            dropOverlay?.classList.add('active');
          }
        });
      });

      explorerContainer.addEventListener('dragleave', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!e.relatedTarget || !explorerContainer.contains(e.relatedTarget)) {
          dropOverlay?.classList.remove('active');
        }
      });

      explorerContainer.addEventListener('drop', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropOverlay?.classList.remove('active');
        if (typeof window.hideGlobalDropOverlay === 'function') window.hideGlobalDropOverlay();

        const files = (typeof window.getAllFilesFromDataTransfer === 'function')
          ? await window.getAllFilesFromDataTransfer(e.dataTransfer)
          : (e.dataTransfer && e.dataTransfer.files ? Array.from(e.dataTransfer.files) : []);
        if (files && files.length > 0) {
          this.handleUploadFiles(files);
        }
      });

      // 오버레이 클릭 시 즉시 닫기 안전장치
      dropOverlay?.addEventListener('click', () => {
        dropOverlay.classList.remove('active');
      });
    }

    // 모달 닫기 공통 버튼들
    document.querySelectorAll('.archive-modal-close').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.archive-modal').forEach(m => m.classList.remove('active'));
      });
    });

    // 키보드 단축키 (F2: 이름 변경, Delete: 삭제)
    window.addEventListener('keydown', (e) => {
      if (AppState.activeCategory !== 'archive') return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;

      if (e.key === 'F2') {
        e.preventDefault();
        this.openRenameModal();
      } else if (e.key === 'Delete') {
        e.preventDefault();
        this.deleteSelectedItems();
      }
    });
  },

  setViewMode(mode) {
    ArchiveState.viewMode = mode;
    localStorage.setItem('winArchiveViewMode', mode);
    document.getElementById('btnWinViewGrid')?.classList.toggle('active', mode === 'grid');
    document.getElementById('btnWinViewList')?.classList.toggle('active', mode === 'list');
    const container = document.getElementById('winItemsContainer');
    if (container) {
      container.className = `win-items-container view-${mode}`;
    }
    this.renderContent();
  },

  /* ========================================================
     폴더 이동 및 내비게이션
     ======================================================== */
  openFolder(folderId, addToHistory = true) {
    const exists = ArchiveState.folders.some(f => f.id === folderId);
    if (!exists) return;

    if (addToHistory && folderId !== ArchiveState.currentFolderId) {
      // 히스토리 자르기 및 추가
      ArchiveState.history = ArchiveState.history.slice(0, ArchiveState.historyIndex + 1);
      ArchiveState.history.push(folderId);
      ArchiveState.historyIndex = ArchiveState.history.length - 1;
    }

    ArchiveState.currentFolderId = folderId;
    ArchiveState.selectedItems.clear();
    ArchiveState.expandedFolderIds.add(folderId);

    // 상위 폴더들도 자동 펼치기
    let curr = ArchiveState.folders.find(f => f.id === folderId);
    while (curr && curr.parentId) {
      ArchiveState.expandedFolderIds.add(curr.parentId);
      curr = ArchiveState.folders.find(f => f.id === curr.parentId);
    }

    this.renderAll();
  },

  navBack() {
    if (ArchiveState.historyIndex > 0) {
      ArchiveState.historyIndex--;
      const targetId = ArchiveState.history[ArchiveState.historyIndex];
      this.openFolder(targetId, false);
    }
  },

  navForward() {
    if (ArchiveState.historyIndex < ArchiveState.history.length - 1) {
      ArchiveState.historyIndex++;
      const targetId = ArchiveState.history[ArchiveState.historyIndex];
      this.openFolder(targetId, false);
    }
  },

  navUp() {
    const curr = ArchiveState.folders.find(f => f.id === ArchiveState.currentFolderId);
    if (curr && curr.parentId) {
      this.openFolder(curr.parentId);
    }
  },

  getFolderPath(folderId) {
    const path = [];
    let curr = ArchiveState.folders.find(f => f.id === folderId);
    while (curr) {
      path.unshift(curr);
      curr = ArchiveState.folders.find(f => f.id === curr.parentId);
    }
    return path;
  },

  /* ========================================================
     UI 렌더링 총괄
     ======================================================== */
  renderAll() {
    this.renderBreadcrumbs();
    this.renderFolderTree();
    this.renderContent();
    this.updateToolbarAndStatus();
  },

  renderBreadcrumbs() {
    const bar = document.getElementById('winBreadcrumbsBar');
    if (!bar) return;

    const path = this.getFolderPath(ArchiveState.currentFolderId);
    let html = '';

    path.forEach((f, idx) => {
      const isLast = idx === path.length - 1;
      const icon = f.id === 'root' ? '💻' : (f.icon || '📁');
      html += `
        <button type="button" class="win-crumb-btn ${isLast ? 'active' : ''}" onclick="ArchiveManager.openFolder('${f.id}')" title="${f.name}">
          <span class="crumb-icon">${icon}</span>
          <span class="crumb-name">${f.name}</span>
        </button>
      `;
      if (!isLast) {
        html += `<span class="win-crumb-sep">›</span>`;
      }
    });

    bar.innerHTML = html;

    // 내비 버튼 활성화 상태
    const btnBack = document.getElementById('btnWinNavBack');
    const btnForward = document.getElementById('btnWinNavForward');
    const btnUp = document.getElementById('btnWinNavUp');

    if (btnBack) btnBack.disabled = ArchiveState.historyIndex <= 0;
    if (btnForward) btnForward.disabled = ArchiveState.historyIndex >= ArchiveState.history.length - 1;
    if (btnUp) {
      const curr = ArchiveState.folders.find(f => f.id === ArchiveState.currentFolderId);
      btnUp.disabled = !curr || !curr.parentId;
    }
  },

  renderFolderTree() {
    const container = document.getElementById('winFolderTree');
    if (!container) return;

    const rootFolder = ArchiveState.folders.find(f => f.id === 'root') || { id: 'root', name: '내 수압 보관함' };

    const buildNode = (folder) => {
      const isCurrent = folder.id === ArchiveState.currentFolderId;
      const isExpanded = ArchiveState.expandedFolderIds.has(folder.id);
      const children = this.sortFoldersNatural(
        ArchiveState.folders.filter(f => f.parentId === folder.id)
      );

      const hasChildren = children.length > 0;
      const childCount = ArchiveState.files.filter(file => file.folderId === folder.id).length;
      const icon = folder.id === 'root' ? '💻' : (isExpanded ? '📂' : (folder.icon || '📁'));

      let nodeHtml = `
        <div class="win-tree-node ${isCurrent ? 'selected' : ''}" data-id="${folder.id}">
          <div class="win-tree-row" onclick="ArchiveManager.openFolder('${folder.id}')">
            <span class="win-tree-toggle ${hasChildren ? '' : 'leaf'} ${isExpanded ? 'open' : ''}" onclick="event.stopPropagation(); ArchiveManager.toggleTreeNode('${folder.id}')">
              ${hasChildren ? (isExpanded ? '▼' : '▶') : '•'}
            </span>
            <span class="win-tree-icon">${icon}</span>
            <span class="win-tree-label" title="${folder.name}">${folder.name}</span>
            <span class="win-tree-badge">${childCount}</span>
            ${folder.id !== 'root' ? `
              <div class="win-tree-hover-actions" onclick="event.stopPropagation();">
                <button type="button" class="win-mini-btn" title="하위 폴더 만들기" onclick="ArchiveManager.openNewFolderModal('${folder.id}')">➕</button>
                <button type="button" class="win-mini-btn" title="폴더 이름 바꾸기" onclick="ArchiveManager.openRenameModal('${folder.id}', 'folder')">✏️</button>
                <button type="button" class="win-mini-btn danger" title="폴더 삭제" onclick="ArchiveManager.deleteFolder('${folder.id}')">🗑️</button>
              </div>
            ` : ''}
          </div>
      `;

      if (hasChildren && isExpanded) {
        nodeHtml += `<div class="win-tree-children">`;
        for (const child of children) {
          nodeHtml += buildNode(child);
        }
        nodeHtml += `</div>`;
      }

      nodeHtml += `</div>`;
      return nodeHtml;
    };

    container.innerHTML = buildNode(rootFolder);

    // 전체 사용 용량 계산
    const totalBytes = ArchiveState.files.reduce((acc, f) => acc + (f.size || 0), 0);
    const storageStat = document.getElementById('winStorageStat');
    if (storageStat) {
      storageStat.innerHTML = `
        <span>💾 보관자료: <strong>${ArchiveState.files.length}개</strong> (${this.formatFileSize(totalBytes)})</span>
      `;
    }
  },

  compareNamesNatural(aName = '', bName = '') {
    return String(aName).localeCompare(String(bName), 'ko', { numeric: true, sensitivity: 'base' });
  },

  sortFoldersNatural(folders, descending = false) {
    return folders.sort((a, b) => {
      const orderDiff = (a.order ?? 99) - (b.order ?? 99);
      if (orderDiff !== 0) return orderDiff;
      return descending
        ? this.compareNamesNatural(b.name, a.name)
        : this.compareNamesNatural(a.name, b.name);
    });
  },

  toggleTreeNode(folderId) {
    if (ArchiveState.expandedFolderIds.has(folderId)) {
      ArchiveState.expandedFolderIds.delete(folderId);
    } else {
      ArchiveState.expandedFolderIds.add(folderId);
    }
    this.renderFolderTree();
  },

  renderContent() {
    const container = document.getElementById('winItemsContainer');
    if (!container) return;

    const currentFolder = ArchiveState.folders.find(f => f.id === ArchiveState.currentFolderId) || { name: '보관함' };

    // 하위 폴더 및 파일 필터링
    let subFolders = ArchiveState.folders.filter(f => f.parentId === ArchiveState.currentFolderId);
    let files = ArchiveState.files.filter(f => f.folderId === ArchiveState.currentFolderId);

    // 검색 필터 적용
    if (ArchiveState.searchQuery) {
      const q = ArchiveState.searchQuery;
      subFolders = subFolders.filter(f => f.name.toLowerCase().includes(q));
      files = files.filter(f => f.name.toLowerCase().includes(q) || (f.meta && f.meta.addressName && f.meta.addressName.toLowerCase().includes(q)));
    }

    // 파일 유형 필터 적용
    if (ArchiveState.filterType !== 'all') {
      files = files.filter(f => f.fileType === ArchiveState.filterType);
    }

    // 정렬 (폴더는 작은 숫자가 항상 앞으로 오도록 자연 숫자 오름차순 기본 적용)
    const sortFolderFn = (a, b) => {
      switch (ArchiveState.sortBy) {
        case 'name_desc':
          return (a.order ?? 99) - (b.order ?? 99) || this.compareNamesNatural(b.name, a.name);
        case 'date_asc':
          return (a.createdAt || '').localeCompare(b.createdAt || '') || this.compareNamesNatural(a.name, b.name);
        case 'date_desc':
          return (b.createdAt || '').localeCompare(a.createdAt || '') || this.compareNamesNatural(a.name, b.name);
        case 'name_asc':
        case 'size_desc':
        default:
          return (a.order ?? 99) - (b.order ?? 99) || this.compareNamesNatural(a.name, b.name);
      }
    };
    const sortFileFn = (a, b) => {
      switch (ArchiveState.sortBy) {
        case 'name_asc': return this.compareNamesNatural(a.name, b.name);
        case 'name_desc': return this.compareNamesNatural(b.name, a.name);
        case 'date_asc': return (a.createdAt || '').localeCompare(b.createdAt || '');
        case 'date_desc': return (b.createdAt || '').localeCompare(a.createdAt || '');
        case 'size_desc': return (b.size || 0) - (a.size || 0);
        default: return 0;
      }
    };
    subFolders.sort(sortFolderFn);
    files.sort(sortFileFn);

    const totalCount = subFolders.length + files.length;

    // 빈 폴더 처리
    if (totalCount === 0) {
      let emptyMsg = `
        <div class="win-empty-box">
          <div style="font-size:48px; margin-bottom:12px;">📂</div>
          <div style="font-size:16px; font-weight:700; color:#334155;">이 폴더는 비어 있습니다.</div>
          <div style="font-size:13px; color:#64748b; margin-top:6px; max-width:460px; line-height:1.6;">
            컴퓨터에서 수압 엑셀 파일이나 보고서를 <strong>여기로 직접 드래그</strong>하거나,<br>
            상단의 <strong>[새 폴더]</strong>, <strong>[파일 추가]</strong>, <strong>[현재 수압자료 저장]</strong> 버튼을 이용해 자료를 보관해보세요.
          </div>
          <div style="display:flex; gap:10px; margin-top:20px;">
            <button class="btn btn-primary btn-sm" onclick="ArchiveManager.openNewFolderModal()">📁 새 폴더 만들기</button>
            <button class="btn btn-secondary btn-sm" onclick="document.getElementById('winFileInput').click()">📤 파일 추가</button>
            <button class="btn btn-secondary btn-sm" onclick="ArchiveManager.seedSampleData()">⚡ 샘플 수압자료 넣기</button>
          </div>
        </div>
      `;
      container.innerHTML = emptyMsg;
      this.updateToolbarAndStatus();
      return;
    }

    if (ArchiveState.viewMode === 'grid') {
      this.renderGridView(container, subFolders, files);
    } else {
      this.renderListView(container, subFolders, files);
    }

    this.updateToolbarAndStatus();
  },

  /* 큰 아이콘 (그리드) 뷰 */
  renderGridView(container, subFolders, files) {
    let html = '';

    // 1. 하위 폴더들
    for (const folder of subFolders) {
      const isSelected = ArchiveState.selectedItems.has(`folder:${folder.id}`);
      const itemCount = ArchiveState.files.filter(f => f.folderId === folder.id).length;
      html += `
        <div class="win-grid-item folder ${isSelected ? 'selected' : ''}" 
             data-type="folder" data-id="${folder.id}"
             onclick="ArchiveManager.toggleSelectItem(event, 'folder', '${folder.id}')"
             ondblclick="ArchiveManager.openFolder('${folder.id}')">
          <div class="win-item-thumb">
            <span class="win-folder-icon-large">${folder.icon || '📁'}</span>
          </div>
          <div class="win-item-info">
            <div class="win-item-name" title="${folder.name}">${folder.name}</div>
            <div class="win-item-sub">항목 ${itemCount}개</div>
          </div>
          <div class="win-item-actions">
            <button type="button" class="win-action-btn" title="폴더 열기" onclick="event.stopPropagation(); ArchiveManager.openFolder('${folder.id}')">📂 열기</button>
            <button type="button" class="win-action-btn" title="이름 바꾸기" onclick="event.stopPropagation(); ArchiveManager.openRenameModal('${folder.id}', 'folder')">✏️</button>
            <button type="button" class="win-action-btn danger" title="폴더 삭제" onclick="event.stopPropagation(); ArchiveManager.deleteFolder('${folder.id}')">🗑️</button>
          </div>
        </div>
      `;
    }

    // 2. 파일들
    for (const file of files) {
      const isSelected = ArchiveState.selectedItems.has(`file:${file.id}`);
      const iconInfo = this.getFileIconInfo(file);
      const isExcel = file.fileType === 'excel' || file.fileType === 'csv';
      const isReport = file.fileType === 'report';
      const isImage = file.fileType === 'image';

      html += `
        <div class="win-grid-item file ${isSelected ? 'selected' : ''}" 
             data-type="file" data-id="${file.id}"
             onclick="ArchiveManager.toggleSelectItem(event, 'file', '${file.id}')"
             ondblclick="ArchiveManager.handleItemDblClick('${file.id}')">
          <div class="win-item-thumb">
            <span class="win-file-badge ${iconInfo.badgeClass}">${iconInfo.badgeText}</span>
            <span class="win-file-icon-large">${iconInfo.icon}</span>
          </div>
          <div class="win-item-info">
            <div class="win-item-name" title="${file.name}">${file.name}</div>
            <div class="win-item-sub">
              <span>${this.formatFileSize(file.size)}</span>
              <span>•</span>
              <span>${this.formatDate(file.createdAt)}</span>
            </div>
            ${file.meta && file.meta.gaugeTypeName ? `
              <div class="win-item-tag" title="${file.meta.gaugeTypeName}">${file.meta.gaugeTypeName}</div>
            ` : ''}
          </div>

          <!-- 호버 / 상시 액션 버튼 그룹 -->
          <div class="win-item-actions">
            ${isExcel ? `
              <button type="button" class="win-action-btn primary" title="1번 시계열 분석 차트로 즉시 불러오기" onclick="event.stopPropagation(); ArchiveManager.loadToAnalysis('${file.id}', 'pressure')">
                ⚡ 1번 시계열 분석
              </button>
              <button type="button" class="win-action-btn head" title="2번 수두 분석 화면으로 불러오기" onclick="event.stopPropagation(); ArchiveManager.loadToAnalysis('${file.id}', 'head')">
                💧 2번 수두 분석
              </button>
            ` : ''}
            ${isReport ? `
              <button type="button" class="win-action-btn report" title="3번 공식 보고서 결과표로 열기" onclick="event.stopPropagation(); ArchiveManager.openReportPreview('${file.id}')">
                👁️ 보고서 보기
              </button>
            ` : ''}
            ${isImage ? `
              <button type="button" class="win-action-btn primary" title="사진 미리보기 및 3번 보고서 등록" onclick="event.stopPropagation(); ArchiveManager.openImagePreview('${file.id}')">
                📷 사진 보기
              </button>
            ` : ''}
            <button type="button" class="win-action-btn" title="컴퓨터로 파일 다운로드" onclick="event.stopPropagation(); ArchiveManager.downloadFile('${file.id}')">
              📥 다운
            </button>
            <button type="button" class="win-action-btn" title="다른 폴더로 이동" onclick="event.stopPropagation(); ArchiveManager.openMoveModal('${file.id}', 'file')">
              🚚 이동
            </button>
            <button type="button" class="win-action-btn danger" title="파일 삭제" onclick="event.stopPropagation(); ArchiveManager.deleteFile('${file.id}')">
              🗑️
            </button>
          </div>
        </div>
      `;
    }

    container.innerHTML = html;
  },

  /* 자세히 (목록 리스트) 뷰 */
  renderListView(container, subFolders, files) {
    let html = `
      <table class="win-list-table">
        <thead>
          <tr>
            <th style="width:36px; text-align:center;">
              <input type="checkbox" id="winSelectAllCheckbox" onclick="ArchiveManager.toggleSelectAll(this.checked)">
            </th>
            <th style="width:38px;"></th>
            <th>이름</th>
            <th style="width:140px;">수정한 날짜</th>
            <th style="width:120px;">유형</th>
            <th style="width:90px; text-align:right;">크기</th>
            <th style="width:260px; text-align:center;">원클릭 분석 및 액션</th>
          </tr>
        </thead>
        <tbody>
    `;

    // 1. 하위 폴더들
    for (const folder of subFolders) {
      const isSelected = ArchiveState.selectedItems.has(`folder:${folder.id}`);
      const itemCount = ArchiveState.files.filter(f => f.folderId === folder.id).length;
      html += `
        <tr class="win-list-row folder ${isSelected ? 'selected' : ''}" 
            data-type="folder" data-id="${folder.id}"
            onclick="ArchiveManager.toggleSelectItem(event, 'folder', '${folder.id}')"
            ondblclick="ArchiveManager.openFolder('${folder.id}')">
          <td style="text-align:center;" onclick="event.stopPropagation();">
            <input type="checkbox" ${isSelected ? 'checked' : ''} onchange="ArchiveManager.toggleSelectItemManual('folder', '${folder.id}', this.checked)">
          </td>
          <td style="font-size:18px; text-align:center;">${folder.icon || '📁'}</td>
          <td class="win-cell-name">
            <strong>${folder.name}</strong>
          </td>
          <td class="win-cell-date">${this.formatDate(folder.createdAt)}</td>
          <td class="win-cell-type">파일 폴더 (${itemCount}개)</td>
          <td class="win-cell-size" style="text-align:right;">-</td>
          <td class="win-cell-actions">
            <button type="button" class="btn btn-secondary btn-xs" onclick="event.stopPropagation(); ArchiveManager.openFolder('${folder.id}')">📂 열기</button>
            <button type="button" class="btn btn-secondary btn-xs" onclick="event.stopPropagation(); ArchiveManager.openRenameModal('${folder.id}', 'folder')">✏️</button>
            <button type="button" class="btn btn-danger btn-xs" onclick="event.stopPropagation(); ArchiveManager.deleteFolder('${folder.id}')">🗑️</button>
          </td>
        </tr>
      `;
    }

    // 2. 파일들
    for (const file of files) {
      const isSelected = ArchiveState.selectedItems.has(`file:${file.id}`);
      const iconInfo = this.getFileIconInfo(file);
      const isExcel = file.fileType === 'excel' || file.fileType === 'csv';
      const isReport = file.fileType === 'report';
      const isImage = file.fileType === 'image';

      html += `
        <tr class="win-list-row file ${isSelected ? 'selected' : ''}" 
            data-type="file" data-id="${file.id}"
            onclick="ArchiveManager.toggleSelectItem(event, 'file', '${file.id}')"
            ondblclick="ArchiveManager.handleItemDblClick('${file.id}')">
          <td style="text-align:center;" onclick="event.stopPropagation();">
            <input type="checkbox" ${isSelected ? 'checked' : ''} onchange="ArchiveManager.toggleSelectItemManual('file', '${file.id}', this.checked)">
          </td>
          <td style="font-size:18px; text-align:center;">${iconInfo.icon}</td>
          <td class="win-cell-name">
            <span class="win-list-name-text">${file.name}</span>
            ${file.meta && file.meta.gaugeTypeName ? `
              <span class="badge-tag" style="font-size:10.5px; padding:1px 5px; margin-left:6px; background:#eff6ff; color:#1d4ed8;">${file.meta.gaugeTypeName}</span>
            ` : ''}
          </td>
          <td class="win-cell-date">${this.formatDate(file.createdAt)}</td>
          <td class="win-cell-type">${iconInfo.typeLabel}</td>
          <td class="win-cell-size" style="text-align:right;">${this.formatFileSize(file.size)}</td>
          <td class="win-cell-actions">
            ${isExcel ? `
              <button type="button" class="btn btn-primary btn-xs" title="1번 시계열 분석 차트로 즉시 로드" onclick="event.stopPropagation(); ArchiveManager.loadToAnalysis('${file.id}', 'pressure')">
                ⚡ 1번 시계열
              </button>
              <button type="button" class="btn btn-secondary btn-xs" title="2번 수두 분석 화면으로 로드" onclick="event.stopPropagation(); ArchiveManager.loadToAnalysis('${file.id}', 'head')">
                💧 2번 수두
              </button>
            ` : ''}
            ${isReport ? `
              <button type="button" class="btn btn-primary btn-xs" title="3번 보고서 결과표 열기" onclick="event.stopPropagation(); ArchiveManager.openReportPreview('${file.id}')">
                👁️ 보고서 보기
              </button>
            ` : ''}
            ${isImage ? `
              <button type="button" class="btn btn-primary btn-xs" title="사진 보기 및 보고서 등록" onclick="event.stopPropagation(); ArchiveManager.openImagePreview('${file.id}')">
                📷 사진
              </button>
            ` : ''}
            <button type="button" class="btn btn-secondary btn-xs" title="다운로드" onclick="event.stopPropagation(); ArchiveManager.downloadFile('${file.id}')">
              📥
            </button>
            <button type="button" class="btn btn-secondary btn-xs" title="이동" onclick="event.stopPropagation(); ArchiveManager.openMoveModal('${file.id}', 'file')">
              🚚
            </button>
            <button type="button" class="btn btn-danger btn-xs" title="삭제" onclick="event.stopPropagation(); ArchiveManager.deleteFile('${file.id}')">
              🗑️
            </button>
          </td>
        </tr>
      `;
    }

    html += `</tbody></table>`;
    container.innerHTML = html;
  },

  /* ========================================================
     선택 및 다중 선택 관리
     ======================================================== */
  toggleSelectItem(event, type, id) {
    const key = `${type}:${id}`;
    if (event.ctrlKey || event.metaKey) {
      if (ArchiveState.selectedItems.has(key)) {
        ArchiveState.selectedItems.delete(key);
      } else {
        ArchiveState.selectedItems.add(key);
      }
    } else {
      ArchiveState.selectedItems.clear();
      ArchiveState.selectedItems.add(key);
    }
    this.renderContent();
  },

  toggleSelectItemManual(type, id, checked) {
    const key = `${type}:${id}`;
    if (checked) {
      ArchiveState.selectedItems.add(key);
    } else {
      ArchiveState.selectedItems.delete(key);
    }
    this.updateToolbarAndStatus();
  },

  toggleSelectAll(checked) {
    const currentFolder = ArchiveState.currentFolderId;
    const subFolders = ArchiveState.folders.filter(f => f.parentId === currentFolder);
    const files = ArchiveState.files.filter(f => f.folderId === currentFolder);

    ArchiveState.selectedItems.clear();
    if (checked) {
      subFolders.forEach(f => ArchiveState.selectedItems.add(`folder:${f.id}`));
      files.forEach(f => ArchiveState.selectedItems.add(`file:${f.id}`));
    }
    this.renderContent();
  },

  updateToolbarAndStatus() {
    const selCount = ArchiveState.selectedItems.size;
    const hasSelection = selCount > 0;

    const btnMove = document.getElementById('btnWinMoveSelected');
    const btnRename = document.getElementById('btnWinRenameSelected');
    const btnDelete = document.getElementById('btnWinDeleteSelected');
    const btnDownload = document.getElementById('btnWinDownloadSelected');

    if (btnMove) btnMove.disabled = !hasSelection;
    if (btnRename) btnRename.disabled = selCount !== 1; // 1개만 이름 변경 가능
    if (btnDelete) btnDelete.disabled = !hasSelection;
    if (btnDownload) btnDownload.disabled = !hasSelection;

    // 상태바 갱신
    const currentFolder = ArchiveState.folders.find(f => f.id === ArchiveState.currentFolderId);
    const subFolders = ArchiveState.folders.filter(f => f.parentId === ArchiveState.currentFolderId);
    const files = ArchiveState.files.filter(f => f.folderId === ArchiveState.currentFolderId);

    const statusCount = document.getElementById('winStatusItemCount');
    const statusSel = document.getElementById('winStatusSelectionInfo');
    const statusPath = document.getElementById('winStatusCurrentPath');

    if (statusCount) {
      statusCount.textContent = `항목 ${subFolders.length + files.length}개 (폴더 ${subFolders.length}개, 파일 ${files.length}개)`;
    }
    if (statusSel) {
      statusSel.textContent = selCount > 0 ? `${selCount}개 항목 선택됨` : '선택된 항목 없음';
    }
    if (statusPath && currentFolder) {
      statusPath.textContent = `현재 위치: ${currentFolder.name}`;
    }
  },

  handleItemDblClick(fileId) {
    const file = ArchiveState.files.find(f => f.id === fileId);
    if (!file) return;

    if (file.fileType === 'excel' || file.fileType === 'csv') {
      this.loadToAnalysis(fileId, 'pressure');
    } else if (file.fileType === 'report') {
      this.openReportPreview(fileId);
    } else if (file.fileType === 'image') {
      this.openImagePreview(fileId);
    } else {
      this.downloadFile(fileId);
    }
  },

  /* ========================================================
     폴더 헬퍼 및 자동 아카이빙 (01번 원시자료 & 02번 사진폴더)
     ======================================================== */
  async getRawFolder() {
    const folders = await ArchiveDB.getAllFolders();
    let raw = folders.find(f => f.id === 'f_raw' || f.order === 1 || (f.name && f.name.includes('01.')));
    if (!raw) {
      raw = {
        id: 'f_raw',
        parentId: 'root',
        name: '01. 수압 엑셀 원시자료 (최신형 & 2종)',
        isSystem: false,
        order: 1,
        icon: '📊',
        createdAt: new Date().toISOString()
      };
      await ArchiveDB.putFolder(raw);
    }
    return raw;
  },

  async getPhotoFolder() {
    const folders = await ArchiveDB.getAllFolders();
    let photo = folders.find(f => f.id === 'f_photos' || (f.name && (f.name.includes('사진') || f.name.includes('02.'))));
    if (!photo) {
      photo = {
        id: 'f_photos',
        parentId: 'root',
        name: '02. 현장 조사 사진 (위치도·전경·근경)',
        isSystem: false,
        order: 2,
        icon: '📸',
        createdAt: new Date().toISOString()
      };
      await ArchiveDB.putFolder(photo);
    }
    return photo;
  },

  /**
   * 01번 원시자료 폴더(f_raw) 안에 지점명(예: 한림3_P3) 폴더를 자동으로 생성하고 엑셀 파일 저장
   */
  async autoSaveExcelToSubFolder(file, addressName, rawRows = null, gaugeType = 'auto', gaugeTypeName = '') {
    if (!ArchiveDB.db) await ArchiveDB.open();
    const rawFolder = await this.getRawFolder();
    const allFolders = await ArchiveDB.getAllFolders();

    // 01번 원시자료 폴더 아래에 addressName 폴더가 이미 있는지 확인
    let subFolder = allFolders.find(f => f.parentId === rawFolder.id && f.name.trim() === addressName.trim());
    if (!subFolder) {
      subFolder = {
        id: 'f_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
        parentId: rawFolder.id,
        name: addressName.trim(),
        icon: '📁',
        order: 99,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      await ArchiveDB.putFolder(subFolder);
    }

    // 파일 버퍼 추출
    let buffer = null;
    if (file && typeof file.arrayBuffer === 'function') {
      buffer = await file.arrayBuffer();
    } else if (file && file.dataBuffer) {
      buffer = file.dataBuffer;
    }

    const fileName = file ? (file.name || `${addressName}.xlsx`) : `${addressName}.xlsx`;
    const ext = fileName.split('.').pop().toLowerCase();
    const fileType = ext === 'csv' ? 'csv' : 'excel';
    const mimeType = (file && file.type) ? file.type : (fileType === 'csv' ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

    const newFileItem = {
      id: 'file_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
      folderId: subFolder.id,
      name: fileName,
      size: (file && file.size) ? file.size : (buffer ? buffer.byteLength : 50000),
      fileType: fileType,
      mimeType: mimeType,
      rawRows: rawRows || null,
      dataBuffer: buffer,
      meta: {
        addressName: addressName,
        gaugeType: gaugeType,
        gaugeTypeName: gaugeTypeName,
        rowCount: rawRows ? rawRows.length : 0
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await ArchiveDB.putFile(newFileItem);

    // 트리 확장 상태 유지
    ArchiveState.expandedFolderIds.add(rawFolder.id);
    ArchiveState.expandedFolderIds.add(subFolder.id);
    await this.refreshData();
    if (AppState.activeCategory === 'archive') {
      this.renderAll();
    }

    return { folder: subFolder, fileItem: newFileItem };
  },

  /**
   * 사진 파일들을 1번 폴더 내 해당 수압계 폴더 또는 02번 사진 폴더에 자동 보관
   */
  async autoSavePhotosToFolders(imageFiles, targetFolderName = null) {
    if (!imageFiles || imageFiles.length === 0) return;
    if (!ArchiveDB.db) await ArchiveDB.open();

    const photoFolder = await this.getPhotoFolder();
    const allFolders = await ArchiveDB.getAllFolders();
    const rawFolder = await this.getRawFolder();

    let subFolder = null;
    if (targetFolderName) {
      subFolder = allFolders.find(f => f.parentId === rawFolder.id && f.name.trim() === targetFolderName.trim());
    }
    const destFolderId = subFolder ? subFolder.id : photoFolder.id;

    for (const file of imageFiles) {
      try {
        let buffer = null;
        if (file && typeof file.arrayBuffer === 'function') {
          buffer = await file.arrayBuffer();
        } else if (file && file.dataBuffer) {
          buffer = file.dataBuffer;
        }

        const fileName = file.name || `photo_${Date.now()}.jpg`;
        const newFileItem = {
          id: 'file_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
          folderId: destFolderId,
          name: fileName,
          size: file.size || (buffer ? buffer.byteLength : 0),
          fileType: 'image',
          mimeType: file.type || 'image/jpeg',
          dataBuffer: buffer,
          meta: {
            addressName: targetFolderName || '현장사진'
          },
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
        await ArchiveDB.putFile(newFileItem);
      } catch (e) {
        console.warn('사진 보관 실패:', e);
      }
    }

    await this.refreshData();
    if (AppState.activeCategory === 'archive') {
      this.renderAll();
    }
  },

  /* ========================================================
     파일 업로드 처리 (드래그앤드롭 / 파일선택)
     ======================================================== */
  async handleUploadFiles(files) {
    if (!files || files.length === 0) return;

    showToast(`${files.length}개 파일을 분석 및 분류 저장하는 중입니다...`, 'info');
    let successCount = 0;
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

    // 1. 엑셀 파일: 01번 원시자료 폴더 아래에 지점 폴더를 만들고 엑셀 저장 & 메인 데이터셋 등록
    if (excelFiles.length > 0) {
      for (const file of excelFiles) {
        try {
          const addressName = file.name.replace(/\.[^/.]+$/, '').trim();
          const buffer = await file.arrayBuffer();
          const rawRows = readSheetRows(new Uint8Array(buffer), file.name); // [김해 반영] CSV 시각 9시간 밀림 방지

          let det = { type: 'auto', typeName: '자동 감지' };
          if (rawRows && rawRows.length > 0 && typeof detectGaugeFormat === 'function') {
            det = detectGaugeFormat(rawRows);
          }

          // 01번 폴더 아래에 새 폴더를 만들고 엑셀 저장
          await this.autoSaveExcelToSubFolder(file, addressName, rawRows, det.type, det.typeName);
          successCount++;

          // 메인 분석 시스템에도 등록
          if (typeof processSingleFile === 'function') {
            await processSingleFile(file);
          }
        } catch (err) {
          console.error('엑셀 저장 실패:', err);
          showToast(`[${file.name}] 엑셀 저장 실패: ${err.message}`, 'error');
        }
      }

      if (typeof recalculateAllDatasets === 'function') {
        recalculateAllDatasets();
      }
      if (typeof renderAll === 'function') {
        renderAll();
      }
    }

    // 2. 사진 파일: 보관함 사진 폴더에 보관하고, 3번 보고서 사진 슬롯에 자동 배정!
    if (imageFiles.length > 0) {
      for (const file of imageFiles) {
        try {
          const buffer = await file.arrayBuffer();
          const newFileItem = {
            id: 'file_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
            folderId: ArchiveState.currentFolderId !== 'root' ? ArchiveState.currentFolderId : 'f_photos',
            name: file.name,
            size: file.size,
            fileType: 'image',
            mimeType: file.type || 'image/jpeg',
            dataBuffer: buffer,
            meta: {
              addressName: file.name.replace(/\.[^/.]+$/, '').trim()
            },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };
          await ArchiveDB.putFile(newFileItem);
          successCount++;
        } catch (err) {
          console.error('사진 저장 실패:', err);
        }
      }

      // 3번 보고서 사진 슬롯(위치도, 전경, 근경)에 자동 연동 배정
      if (typeof assignPhotosToReport === 'function') {
        await assignPhotosToReport(imageFiles);
      }
    }

    // 3. 기타 문서 파일: 현재 열려있는 폴더에 저장
    if (otherFiles.length > 0) {
      for (const file of otherFiles) {
        try {
          const ext = file.name.split('.').pop().toLowerCase();
          const fileType = (ext === 'html' || ext === 'htm') ? 'report' : (ext === 'pdf' ? 'pdf' : 'other');
          const buffer = await file.arrayBuffer();
          const newFileItem = {
            id: 'file_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
            folderId: ArchiveState.currentFolderId,
            name: file.name,
            size: file.size,
            fileType: fileType,
            mimeType: file.type || 'application/octet-stream',
            dataBuffer: buffer,
            meta: {
              addressName: file.name.replace(/\.[^/.]+$/, '').trim()
            },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };
          await ArchiveDB.putFile(newFileItem);
          successCount++;
        } catch (err) {
          console.error('문서 저장 실패:', err);
        }
      }
    }

    await this.refreshData();
    this.renderAll();
    showToast(`총 ${successCount}개 항목이 보관함에 안전하게 저장 및 분석 시스템에 연동되었습니다.`, 'success');
  },

  /* ========================================================
     폴더 생성 / 이름변경 / 삭제 / 이동 모달
     ======================================================== */
  openNewFolderModal(parentId = null) {
    const targetParentId = parentId || ArchiveState.currentFolderId;
    const parentFolder = ArchiveState.folders.find(f => f.id === targetParentId) || { name: '보관함 루트' };

    const modal = document.getElementById('archiveModalFolder');
    const input = document.getElementById('inputArchiveFolderName');
    const title = document.getElementById('archiveModalFolderTitle');
    const submitBtn = document.getElementById('btnArchiveSubmitFolder');

    if (!modal || !input) return;

    if (title) title.textContent = `📁 새 폴더 만들기 (${parentFolder.name} 안)`;
    input.value = '';
    modal.classList.add('active');
    input.focus();

    submitBtn.onclick = async () => {
      const name = input.value.trim();
      if (!name) {
        showToast('폴더 이름을 입력해주세요.', 'warning');
        return;
      }

      const newFolder = {
        id: 'f_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
        parentId: targetParentId,
        name: name,
        icon: '📁',
        order: 99,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      await ArchiveDB.putFolder(newFolder);
      ArchiveState.expandedFolderIds.add(targetParentId);
      modal.classList.remove('active');
      await this.refreshData();
      this.renderAll();
      showToast(`[${name}] 폴더가 생성되었습니다.`, 'success');
    };

    input.onkeydown = (e) => {
      if (e.key === 'Enter') submitBtn.click();
    };
  },

  openRenameModal(targetId = null, targetType = null) {
    let id = targetId;
    let type = targetType;

    if (!id) {
      if (ArchiveState.selectedItems.size !== 1) {
        showToast('이름을 바꿀 항목을 1개만 선택해주세요.', 'warning');
        return;
      }
      const first = Array.from(ArchiveState.selectedItems)[0];
      const parts = first.split(':');
      type = parts[0];
      id = parts[1];
    }

    let currentName = '';
    if (type === 'folder') {
      const f = ArchiveState.folders.find(item => item.id === id);
      if (!f) return;
      if (f.id === 'root') {
        showToast('루트 폴더는 이름을 변경할 수 없습니다.', 'warning');
        return;
      }
      currentName = f.name;
    } else {
      const file = ArchiveState.files.find(item => item.id === id);
      if (!file) return;
      currentName = file.name;
    }

    const modal = document.getElementById('archiveModalFolder');
    const input = document.getElementById('inputArchiveFolderName');
    const title = document.getElementById('archiveModalFolderTitle');
    const submitBtn = document.getElementById('btnArchiveSubmitFolder');

    if (!modal || !input) return;

    if (title) title.textContent = `✏️ 이름 바꾸기 (${currentName})`;
    input.value = currentName;
    modal.classList.add('active');
    input.select();

    submitBtn.onclick = async () => {
      const newName = input.value.trim();
      if (!newName || newName === currentName) {
        modal.classList.remove('active');
        return;
      }

      if (type === 'folder') {
        const f = await ArchiveDB.getFolder(id);
        if (f) {
          f.name = newName;
          f.updatedAt = new Date().toISOString();
          await ArchiveDB.putFolder(f);
        }
      } else {
        const file = await ArchiveDB.getFile(id);
        if (file) {
          file.name = newName;
          file.updatedAt = new Date().toISOString();
          if (file.meta) file.meta.addressName = newName.replace(/\.[^/.]+$/, '');
          await ArchiveDB.putFile(file);
        }
      }

      modal.classList.remove('active');
      await this.refreshData();
      this.renderAll();
      showToast('이름이 성공적으로 변경되었습니다.', 'success');
    };

    input.onkeydown = (e) => {
      if (e.key === 'Enter') submitBtn.click();
    };
  },

  async deleteFolder(folderId) {
    if (folderId === 'root') {
      showToast('루트 폴더는 삭제할 수 없습니다.', 'warning');
      return;
    }

    const folder = ArchiveState.folders.find(f => f.id === folderId);
    if (!folder) return;

    const childFiles = ArchiveState.files.filter(f => f.folderId === folderId);
    let confirmMsg = `[${folder.name}] 폴더를 정말 삭제하시겠습니까?`;
    if (childFiles.length > 0) {
      confirmMsg += `\n(폴더 안에 있는 ${childFiles.length}개의 파일도 함께 삭제됩니다)`;
    }

    if (!confirm(confirmMsg)) return;

    await ArchiveDB.deleteFolderRecursive(folderId);
    if (ArchiveState.currentFolderId === folderId) {
      ArchiveState.currentFolderId = folder.parentId || 'root';
    }
    await this.refreshData();
    this.renderAll();
    showToast(`[${folder.name}] 폴더가 삭제되었습니다.`, 'info');
  },

  async deleteFile(fileId) {
    const file = ArchiveState.files.find(f => f.id === fileId);
    if (!file) return;

    if (!confirm(`[${file.name}] 파일을 정말 삭제하시겠습니까?`)) return;

    await ArchiveDB.deleteFile(fileId);
    ArchiveState.selectedItems.delete(`file:${fileId}`);
    await this.refreshData();
    this.renderAll();
    showToast(`[${file.name}] 파일이 삭제되었습니다.`, 'info');
  },

  async deleteSelectedItems() {
    const selCount = ArchiveState.selectedItems.size;
    if (selCount === 0) return;

    if (!confirm(`선택한 ${selCount}개 항목을 모두 삭제하시겠습니까?`)) return;

    for (const itemKey of ArchiveState.selectedItems) {
      const [type, id] = itemKey.split(':');
      if (type === 'folder') {
        if (id !== 'root') await ArchiveDB.deleteFolderRecursive(id);
      } else {
        await ArchiveDB.deleteFile(id);
      }
    }

    ArchiveState.selectedItems.clear();
    await this.refreshData();
    this.renderAll();
    showToast(`${selCount}개 항목이 삭제되었습니다.`, 'info');
  },

  /* 다른 폴더로 이동 모달 */
  openMoveModal(targetId = null, targetType = null) {
    let itemsToMove = [];
    if (targetId && targetType) {
      itemsToMove.push({ type: targetType, id: targetId });
    } else {
      for (const itemKey of ArchiveState.selectedItems) {
        const [type, id] = itemKey.split(':');
        itemsToMove.push({ type, id });
      }
    }

    if (itemsToMove.length === 0) {
      showToast('이동할 항목을 먼저 선택해주세요.', 'warning');
      return;
    }

    const modal = document.getElementById('archiveModalMove');
    const select = document.getElementById('selectArchiveMoveTarget');
    const submitBtn = document.getElementById('btnArchiveSubmitMove');

    if (!modal || !select) return;

    // 대상 폴더 드롭다운 구성 (계층 표시)
    let opts = '';
    const buildOpts = (folder, depth = 0) => {
      const indent = '&nbsp;&nbsp;'.repeat(depth);
      const isCur = folder.id === ArchiveState.currentFolderId;
      opts += `<option value="${folder.id}" ${isCur ? 'disabled' : ''}>${indent}📁 ${folder.name} ${isCur ? '(현재 폴더)' : ''}</option>`;
      const children = this.sortFoldersNatural(
        ArchiveState.folders.filter(f => f.parentId === folder.id)
      );
      for (const c of children) buildOpts(c, depth + 1);
    };

    const root = ArchiveState.folders.find(f => f.id === 'root') || { id: 'root', name: '내 수압 보관함' };
    buildOpts(root, 0);
    select.innerHTML = opts;

    modal.classList.add('active');

    submitBtn.onclick = async () => {
      const destFolderId = select.value;
      if (!destFolderId) return;

      let movedCount = 0;
      for (const item of itemsToMove) {
        if (item.type === 'file') {
          const file = await ArchiveDB.getFile(item.id);
          if (file) {
            file.folderId = destFolderId;
            file.updatedAt = new Date().toISOString();
            await ArchiveDB.putFile(file);
            movedCount++;
          }
        } else if (item.type === 'folder') {
          // 자기 자신이나 하위 폴더로는 이동 불가
          if (item.id === destFolderId || item.id === 'root') continue;
          const folder = await ArchiveDB.getFolder(item.id);
          if (folder) {
            folder.parentId = destFolderId;
            folder.updatedAt = new Date().toISOString();
            await ArchiveDB.putFolder(folder);
            movedCount++;
          }
        }
      }

      modal.classList.remove('active');
      ArchiveState.selectedItems.clear();
      await this.refreshData();
      this.renderAll();
      showToast(`${movedCount}개 항목이 지정된 폴더로 이동되었습니다.`, 'success');
    };
  },

  /* ========================================================
     원클릭 메인 분석 연동 (1번 시계열 / 2번 수두 / 3번 보고서)
     ======================================================== */
  async loadToAnalysis(fileId, targetCategory = 'pressure') {
    const file = ArchiveState.files.find(f => f.id === fileId);
    if (!file) return;

    showToast(`[${file.name}] 수압 데이터를 분석기로 불러오는 중입니다...`, 'info');

    let rawRows = file.rawRows;

    // 만약 rawRows가 없으면 dataBuffer로부터 파싱
    if (!rawRows && file.dataBuffer) {
      try {
        rawRows = readSheetRows(new Uint8Array(file.dataBuffer), file.name); // [김해 반영] CSV 시각 9시간 밀림 방지
      } catch (e) {
        console.error('엑셀 파싱 오류:', e);
      }
    }

    if (!rawRows || rawRows.length === 0) {
      showToast('유효한 수압 데이터 행을 찾을 수 없습니다.', 'error');
      return;
    }

    // 이미 AppState.datasets에 동일한 이름이 있는지 확인
    const addressName = (file.meta && file.meta.addressName) || file.name.replace(/\.[^/.]+$/, '').trim();
    let existing = AppState.datasets.find(d => d.name === addressName);

    if (existing) {
      existing.rawRows = rawRows;
      existing.selected = true;
    } else {
      const det = detectGaugeFormat(rawRows);
      const colorIndex = AppState.datasets.length % COLOR_PALETTE.length;
      const newDataset = {
        id: 'ds_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
        name: addressName,
        rawRows: rawRows,
        gaugeType: det.type,
        gaugeTypeName: det.typeName,
        columnPressureIdx: det.colPressure,
        columnDateIdx: det.colDate,
        selected: true,
        elevation: 20.0,
        customMaxP: null,
        customMinP: null,
        color: COLOR_PALETTE[colorIndex],
        createdAt: new Date().toISOString()
      };
      AppState.datasets.push(newDataset);
      if (DB && DB.save) DB.save(newDataset);
      existing = newDataset;
    }

    // 재계산 및 렌더링
    recalculateAllDatasets();
    renderAll();

    // 보고서 탭 대상 설정
    if (targetCategory === 'report') {
      AppState.selectedReportDsId = existing.id;
    }

    // 화면 전환
    switchCategory(targetCategory);

    const tabName = targetCategory === 'head' ? '2. 수리학적 수두 분석' : targetCategory === 'report' ? '3. 수압측정조사 결과표' : '1. 수압 시계열 & 다중 비교';
    showToast(`[${addressName}] 수압 데이터를 [${tabName}] 화면으로 불러왔습니다!`, 'success');
  },

  /* ========================================================
     현재 분석자료 보관함으로 저장 (1, 2, 3번 데이터 Sync)
     ======================================================== */
  openSaveDatasetsModal() {
    if (!AppState.datasets || AppState.datasets.length === 0) {
      showToast('현재 분석 화면에 등록된 수압 데이터가 없습니다. 먼저 엑셀 파일을 불러오세요.', 'warning');
      return;
    }

    const modal = document.getElementById('archiveModalSaveDataset');
    const folderSelect = document.getElementById('selectArchiveDatasetFolder');
    const listWrap = document.getElementById('archiveDatasetCheckList');
    const submitBtn = document.getElementById('btnArchiveSubmitSaveDataset');

    if (!modal || !listWrap) return;

    // 폴더 드롭다운 구성
    let opts = '';
    const buildOpts = (folder, depth = 0) => {
      const indent = '&nbsp;&nbsp;'.repeat(depth);
      const isCur = folder.id === (ArchiveState.currentFolderId !== 'root' ? ArchiveState.currentFolderId : 'f_raw');
      opts += `<option value="${folder.id}" ${isCur ? 'selected' : ''}>${indent}📁 ${folder.name}</option>`;
      const children = this.sortFoldersNatural(
        ArchiveState.folders.filter(f => f.parentId === folder.id)
      );
      for (const c of children) buildOpts(c, depth + 1);
    };
    const root = ArchiveState.folders.find(f => f.id === 'root') || { id: 'root', name: '내 수압 보관함' };
    buildOpts(root, 0);
    if (folderSelect) folderSelect.innerHTML = opts;

    // 주소 데이터셋 체크박스 목록
    let listHtml = '';
    AppState.datasets.forEach(ds => {
      const len = ds.rawRows ? ds.rawRows.length : 0;
      listHtml += `
        <label style="display:flex; align-items:center; gap:8px; padding:6px 8px; border:1px solid #cbd5e1; border-radius:6px; background:#ffffff; cursor:pointer;">
          <input type="checkbox" class="save-ds-check" value="${ds.id}" checked>
          <span style="display:inline-block; width:12px; height:12px; border-radius:50%; background:${ds.color};"></span>
          <strong style="font-size:12.5px; color:#1e293b; flex:1;">${ds.name}</strong>
          <span style="font-size:11px; color:#64748b;">${len.toLocaleString()}행 (${ds.gaugeTypeName || '자동인식'})</span>
        </label>
      `;
    });
    listWrap.innerHTML = listHtml;

    modal.classList.add('active');

    submitBtn.onclick = async () => {
      const destFolderId = folderSelect.value;
      const checkedIds = Array.from(modal.querySelectorAll('.save-ds-check:checked')).map(cb => cb.value);

      if (checkedIds.length === 0) {
        showToast('저장할 수압 주소를 1개 이상 선택해주세요.', 'warning');
        return;
      }

      showToast(`${checkedIds.length}개 수압자료를 보관함에 저장 중입니다...`, 'info');

      for (const dsId of checkedIds) {
        const ds = AppState.datasets.find(d => d.id === dsId);
        if (!ds || !ds.rawRows) continue;

        // SheetJS를 사용하여 XLSX 바이너리 생성
        const ws = XLSX.utils.aoa_to_sheet(ds.rawRows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, '수압데이터');
        const wbOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

        const fileName = `${ds.name}.xlsx`;
        const newFileItem = {
          id: 'file_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
          folderId: destFolderId,
          name: fileName,
          size: wbOut.byteLength || 50000,
          fileType: 'excel',
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          rawRows: ds.rawRows,
          dataBuffer: wbOut,
          meta: {
            addressName: ds.name,
            gaugeType: ds.gaugeType,
            gaugeTypeName: ds.gaugeTypeName,
            rowCount: ds.rawRows.length,
            elevation: ds.elevation
          },
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

        await ArchiveDB.putFile(newFileItem);
      }

      modal.classList.remove('active');
      await this.refreshData();
      if (ArchiveState.currentFolderId === destFolderId) {
        this.renderAll();
      }
      showToast(`${checkedIds.length}개 수압 데이터가 보관함에 성공적으로 저장되었습니다!`, 'success');
    };
  },

  async saveSingleDataset(datasetId) {
    const ds = AppState.datasets.find(d => d.id === datasetId);
    if (!ds || !ds.rawRows) return;

    // 기본 보관 대상 폴더: 01. 수압 엑셀 원시자료 (f_raw) 또는 현재 폴더
    const targetFolderId = ArchiveState.currentFolderId !== 'root' ? ArchiveState.currentFolderId : 'f_raw';
    const folder = ArchiveState.folders.find(f => f.id === targetFolderId) || { name: '원시자료' };

    const ws = XLSX.utils.aoa_to_sheet(ds.rawRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '수압데이터');
    const wbOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

    const fileName = `${ds.name}.xlsx`;
    const newFileItem = {
      id: 'file_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
      folderId: targetFolderId,
      name: fileName,
      size: wbOut.byteLength || 50000,
      fileType: 'excel',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      rawRows: ds.rawRows,
      dataBuffer: wbOut,
      meta: {
        addressName: ds.name,
        gaugeType: ds.gaugeType,
        gaugeTypeName: ds.gaugeTypeName,
        rowCount: ds.rawRows.length,
        elevation: ds.elevation
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await ArchiveDB.putFile(newFileItem);
    await this.refreshData();
    this.renderAll();
    showToast(`[${ds.name}] 수압데이터가 [${folder.name}] 보관함에 저장되었습니다.`, 'success');
  },

  /* 3번 공식 결과표 보고서 보관함에 저장 */
  async saveCurrentReport() {
    const reportPaper = document.getElementById('reportPaper');
    if (!reportPaper || !reportPaper.innerHTML.trim() || reportPaper.innerHTML.includes('등록된 수압 데이터가 없습니다')) {
      showToast('먼저 3번 공식 보고서 결과표를 작성해주세요.', 'warning');
      return;
    }

    const allDs = AppState.datasets || [];
    const targetDs = allDs.find(d => d.id === AppState.selectedReportDsId) || allDs[0];
    const addrName = targetDs ? targetDs.name : '공식보고서';
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const fileName = `수압측정조사결과표_${addrName}_${dateStr}.html`;

    // 대상 폴더: 03. 공식 결과표 및 보고서 (f_report) 또는 현재 폴더
    const targetFolderId = ArchiveState.currentFolderId === 'f_report' ? 'f_report' : (ArchiveState.folders.some(f => f.id === 'f_report') ? 'f_report' : ArchiveState.currentFolderId);

    // 완전한 독립형 HTML 문서로 래핑
    const fullHtml = `
<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <title>${fileName}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; padding: 20px; }
    .report-paper { background: #fff; max-width: 960px; margin: 0 auto; padding: 24px; border: 1px solid #cbd5e1; box-shadow: 0 4px 12px rgba(0,0,0,0.1); }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #94a3b8; padding: 6px; font-size: 12px; }
  </style>
</head>
<body>
  <div class="report-paper">
    ${reportPaper.innerHTML}
  </div>
</body>
</html>
    `.trim();

    const textEncoder = new TextEncoder();
    const dataBuffer = textEncoder.encode(fullHtml).buffer;

    const newFileItem = {
      id: 'file_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
      folderId: targetFolderId,
      name: fileName,
      size: dataBuffer.byteLength,
      fileType: 'report',
      mimeType: 'text/html',
      dataText: fullHtml,
      dataBuffer: dataBuffer,
      meta: {
        reportTitle: `${addrName} 수압측정조사 결과표`,
        addressName: addrName,
        savedAt: new Date().toISOString()
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await ArchiveDB.putFile(newFileItem);
    await this.refreshData();
    this.renderAll();

    const targetFolder = ArchiveState.folders.find(f => f.id === targetFolderId) || { name: '보고서' };
    showToast(`[${fileName}]가 [${targetFolder.name}] 폴더에 안전하게 보관되었습니다!`, 'success');
  },

  /* 보관된 보고서 미리보기 */
  async openReportPreview(fileId) {
    const file = ArchiveState.files.find(f => f.id === fileId);
    if (!file) return;

    let htmlContent = file.dataText;
    if (!htmlContent && file.dataBuffer) {
      const textDecoder = new TextDecoder();
      htmlContent = textDecoder.decode(file.dataBuffer);
    }

    if (!htmlContent) {
      showToast('보고서 내용을 불러올 수 없습니다.', 'error');
      return;
    }

    const modal = document.getElementById('archiveModalPreview');
    const container = document.getElementById('archivePreviewContainer');
    const title = document.getElementById('archivePreviewTitle');
    const downloadBtn = document.getElementById('btnArchivePreviewDownload');

    if (!modal || !container) return;

    if (title) title.textContent = `📑 ${file.name}`;
    container.innerHTML = `
      <div style="background:#ffffff; padding:16px; border-radius:8px; border:1px solid #cbd5e1; max-height:75vh; overflow-y:auto;">
        ${htmlContent}
      </div>
    `;

    if (downloadBtn) {
      downloadBtn.onclick = () => this.downloadFile(fileId);
    }

    modal.classList.add('active');
  },

  /* 이미지/현장 사진 미리보기 & 3번 공식 결과표 등록 연동 */
  async openImagePreview(fileId) {
    const file = ArchiveState.files.find(f => f.id === fileId);
    if (!file) return;

    let imgSrc = file.dataUrl;
    if (!imgSrc && file.dataBuffer) {
      const blob = new Blob([file.dataBuffer], { type: file.mimeType || 'image/png' });
      imgSrc = URL.createObjectURL(blob);
    }

    const modal = document.getElementById('archiveModalPreview');
    const container = document.getElementById('archivePreviewContainer');
    const title = document.getElementById('archivePreviewTitle');
    const downloadBtn = document.getElementById('btnArchivePreviewDownload');

    if (!modal || !container) return;

    if (title) title.textContent = `📷 ${file.name} (현장 사진 미리보기)`;
    container.innerHTML = `
      <div style="text-align:center; padding:12px; background:#0f172a; border-radius:8px;">
        <img src="${imgSrc}" alt="${file.name}" style="max-width:100%; max-height:65vh; object-fit:contain; border-radius:6px; box-shadow:0 6px 24px rgba(0,0,0,0.4);" />
        <div style="margin-top:14px; display:flex; justify-content:center; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" id="btnRegisterAsReportPhoto" style="background:#2563eb; color:#ffffff; font-weight:700;">
            📑 3번 보고서 현장 사진으로 등록
          </button>
        </div>
      </div>
    `;

    document.getElementById('btnRegisterAsReportPhoto')?.addEventListener('click', async () => {
      let dataUrl = imgSrc;
      if (imgSrc.startsWith('blob:') && file.dataBuffer) {
        dataUrl = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = (e) => resolve(e.target.result);
          reader.readAsDataURL(new Blob([file.dataBuffer], { type: file.mimeType || 'image/png' }));
        });
      }

      modal.classList.remove('active');
      if (typeof switchCategory === 'function') {
        switchCategory('report');
      }
      if (typeof assignPhotosToReport === 'function') {
        await assignPhotosToReport([{ name: file.name, type: file.mimeType || 'image/png', directDataUrl: dataUrl }]);
      }
    });

    if (downloadBtn) {
      downloadBtn.onclick = () => this.downloadFile(fileId);
    }

    modal.classList.add('active');
  },

  /* ========================================================
     파일 다운로드 (브라우저 -> 윈도우 실제 파일 저장)
     ======================================================== */
  async downloadFile(fileId) {
    const file = ArchiveState.files.find(f => f.id === fileId);
    if (!file) return;

    let blob;
    if (file.dataBuffer) {
      blob = new Blob([file.dataBuffer], { type: file.mimeType || 'application/octet-stream' });
    } else if (file.rawRows) {
      const ws = XLSX.utils.aoa_to_sheet(file.rawRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, '수압데이터');
      const wbOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      blob = new Blob([wbOut], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    } else if (file.dataText) {
      blob = new Blob([file.dataText], { type: file.mimeType || 'text/plain' });
    } else {
      showToast('다운로드할 파일 바이너리가 없습니다.', 'warning');
      return;
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast(`[${file.name}] 다운로드가 시작되었습니다.`, 'success');
  },

  async downloadSelectedItems() {
    const selCount = ArchiveState.selectedItems.size;
    if (selCount === 0) return;

    for (const itemKey of ArchiveState.selectedItems) {
      const [type, id] = itemKey.split(':');
      if (type === 'file') {
        await this.downloadFile(id);
      }
    }
  },

  /* ========================================================
     보관함 전체 백업 & 복원 (JSON 포맷)
     ======================================================== */
  async exportArchiveBackup() {
    showToast('보관함 전체 백업 파일을 생성하는 중입니다...', 'info');

    const allFolders = await ArchiveDB.getAllFolders();
    const allFiles = await ArchiveDB.getAllFiles();

    // 파일 바이너리를 base64 문자열로 변환하여 완전한 포터블 JSON 생성
    const filesExport = [];
    for (const f of allFiles) {
      let base64Data = null;
      if (f.dataBuffer) {
        base64Data = this.arrayBufferToBase64(f.dataBuffer);
      }
      filesExport.push({
        id: f.id,
        folderId: f.folderId,
        name: f.name,
        size: f.size,
        fileType: f.fileType,
        mimeType: f.mimeType,
        rawRows: f.rawRows,
        dataText: f.dataText,
        base64Data: base64Data,
        meta: f.meta,
        createdAt: f.createdAt,
        updatedAt: f.updatedAt
      });
    }

    const backupPayload = {
      version: '1.0',
      system: 'WaterPressureArchive',
      exportedAt: new Date().toISOString(),
      folders: allFolders,
      files: filesExport
    };

    const jsonStr = JSON.stringify(backupPayload, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const fileName = `스마트수압_보관함전체백업_${dateStr}.json`;

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast(`보관함 전체 백업이 완료되었습니다. (${fileName})`, 'success');
  },

  async importArchiveBackup(file) {
    if (!file) return;

    try {
      showToast('백업 파일을 검증하고 복원하는 중입니다...', 'info');
      const text = await file.text();
      const payload = JSON.parse(text);

      if (!payload.folders || !payload.files) {
        throw new Error('올바른 수압 보관함 백업 파일 형식이 아닙니다.');
      }

      if (!confirm(`백업 파일에 폴더 ${payload.folders.length}개와 파일 ${payload.files.length}개가 있습니다.\n보관함으로 복원하시겠습니까?`)) {
        return;
      }

      // 폴더 복원
      for (const folder of payload.folders) {
        await ArchiveDB.putFolder(folder);
      }

      // 파일 복원
      for (const f of payload.files) {
        let buffer = null;
        if (f.base64Data) {
          buffer = this.base64ToArrayBuffer(f.base64Data);
        }
        const fileItem = {
          id: f.id,
          folderId: f.folderId,
          name: f.name,
          size: f.size,
          fileType: f.fileType,
          mimeType: f.mimeType,
          rawRows: f.rawRows,
          dataBuffer: buffer,
          dataText: f.dataText,
          meta: f.meta,
          createdAt: f.createdAt,
          updatedAt: f.updatedAt
        };
        await ArchiveDB.putFile(fileItem);
      }

      await this.refreshData();
      this.renderAll();
      showToast('보관함 전체 복원이 성공적으로 완료되었습니다!', 'success');
    } catch (err) {
      console.error('백업 복원 실패:', err);
      showToast(`복원 실패: ${err.message}`, 'error');
    }
  },

  /* ========================================================
     예시 샘플 데이터 채우기 (처음 사용하는 사용자를 위한 배려)
     ======================================================== */
  async seedSampleData() {
    showToast('실측 수압 샘플 엑셀 파일들을 보관함에 생성 중입니다...', 'info');

    // 샘플 프로파일 3개 생성
    const sampleFiles = [
      {
        name: '역삼1동 1418-2_수압계측자료.xlsx',
        base: 4.88,
        elev: 82.5,
        type: 'type1'
      },
      {
        name: '도곡2동 952-1_수압계측자료.xlsx',
        base: 5.12,
        elev: 65.0,
        type: 'type1'
      },
      {
        name: '01252784571_2종수압계_dataList_export.csv',
        base: 3.75,
        elev: 42.0,
        type: 'type2'
      }
    ];

    const targetFolderId = ArchiveState.currentFolderId !== 'root' ? ArchiveState.currentFolderId : 'f_raw';

    for (const sample of sampleFiles) {
      let rows = [];
      const now = new Date('2026-09-28T09:00:00');

      if (sample.type === 'type2') {
        // 2종: dataSeq, 일자, 수압계
        rows.push(['dataSeq', '일자', '수압계']);
        for (let i = 0; i < 288; i++) {
          const t = new Date(now.getTime() + i * 5 * 60000);
          const timeStr = t.toISOString().slice(0, 19).replace('T', ' ');
          const pressure = (sample.base + Math.sin(i / 15) * 0.45 + (Math.random() - 0.5) * 0.08).toFixed(2);
          rows.push([i + 1, timeStr, parseFloat(pressure)]);
        }
      } else {
        // 최신형: 순번, 수압, 유량, 배터리, 데이터등록일
        rows.push(['순번', '수압(kgf/cm²)', '유량(m³/h)', '배터리(%)', '데이터등록일']);
        for (let i = 0; i < 288; i++) {
          const t = new Date(now.getTime() + i * 5 * 60000);
          const timeStr = t.toISOString().slice(0, 19).replace('T', ' ');
          const pressure = (sample.base + Math.sin(i / 15) * 0.55 + (Math.random() - 0.5) * 0.1).toFixed(2);
          rows.push([i + 1, parseFloat(pressure), 15.2, 98, timeStr]);
        }
      }

      const ws = XLSX.utils.aoa_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, '수압데이터');
      const wbOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

      const newFileItem = {
        id: 'file_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
        folderId: targetFolderId,
        name: sample.name,
        size: wbOut.byteLength || 35000,
        fileType: sample.name.endsWith('.csv') ? 'csv' : 'excel',
        mimeType: sample.name.endsWith('.csv') ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        rawRows: rows,
        dataBuffer: wbOut,
        meta: {
          addressName: sample.name.replace(/\.[^/.]+$/, ''),
          gaugeType: sample.type,
          gaugeTypeName: sample.type === 'type2' ? '2종 수압계 (B:일자 / C:수압)' : '최신형 수압계 (B:수압 / E:등록일)',
          rowCount: rows.length,
          elevation: sample.elev
        },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      await ArchiveDB.putFile(newFileItem);
    }

    await this.refreshData();
    this.renderAll();
    showToast('샘플 수압 데이터 3건이 보관함에 등록되었습니다!', 'success');
  },

  /* ========================================================
     유틸리티 함수들
     ======================================================== */
  getFileIconInfo(file) {
    const ext = file.name.split('.').pop().toLowerCase();
    if (['xlsx', 'xls'].includes(ext) || file.fileType === 'excel') {
      return { icon: '📊', badgeText: 'XLSX', badgeClass: 'excel', typeLabel: 'Microsoft Excel 수압자료' };
    }
    if (ext === 'csv' || file.fileType === 'csv') {
      return { icon: '📑', badgeText: 'CSV', badgeClass: 'csv', typeLabel: 'CSV 수압 데이터' };
    }
    if (file.fileType === 'report' || ['html', 'htm'].includes(ext)) {
      return { icon: '📑', badgeText: 'REPORT', badgeClass: 'report', typeLabel: '수압측정 공식 보고서' };
    }
    if (ext === 'pdf') {
      return { icon: '📄', badgeText: 'PDF', badgeClass: 'pdf', typeLabel: 'PDF 문서' };
    }
    if (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext) || file.fileType === 'image') {
      return { icon: '🖼️', badgeText: 'IMG', badgeClass: 'image', typeLabel: '현장 사진 / 이미지' };
    }
    return { icon: '📄', badgeText: ext.toUpperCase() || 'FILE', badgeClass: 'other', typeLabel: `${ext.toUpperCase()} 파일` };
  },

  formatFileSize(bytes) {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return (bytes / Math.pow(k, i)).toFixed(1) + ' ' + sizes[i];
  },

  formatDate(isoStr) {
    if (!isoStr) return '-';
    try {
      const d = new Date(isoStr);
      const yy = String(d.getFullYear()).slice(2);
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const mi = String(d.getMinutes()).padStart(2, '0');
      return `${yy}.${mm}.${dd} ${hh}:${mi}`;
    } catch (e) {
      return isoStr;
    }
  },

  arrayBufferToBase64(buffer) {
    let binary = '';
    const bytes = new Uint8Array(buffer);
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return window.btoa(binary);
  },

  base64ToArrayBuffer(base64) {
    const binaryString = window.atob(base64);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes.buffer;
  }
};

// 전역 객체 등록
window.ArchiveDB = ArchiveDB;
window.ArchiveManager = ArchiveManager;
window.ArchiveState = ArchiveState;

// DOM 로드 완료 시 보관함 자동 초기화
document.addEventListener('DOMContentLoaded', () => {
  ArchiveManager.init();
});
