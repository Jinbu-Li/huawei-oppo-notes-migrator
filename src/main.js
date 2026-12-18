const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow, ipcMain, dialog, session, shell, nativeImage, nativeTheme, Menu } = require('electron');
const { HuaweiClient } = require('./huawei');
const { OppoClient } = require('./oppo');
const { analyzeLocalExport } = require('./analyzer');

// 启动时自动清扫上次异常崩溃/强杀可能残留的临时目录
function cleanupStaleTempDirs() {
  const tmp = os.tmpdir();
  try {
    for (const name of fs.readdirSync(tmp)) {
      const m = name.match(/^HuaweiOppoNotesMigrator_(\d+)$/);
      if (!m) continue;
      const pid = Number(m[1]);
      if (pid === process.pid) continue;
      let alive = false;
      try {
        process.kill(pid, 0);
        alive = true;
      } catch (e) {
        if (e && e.code === 'EPERM') alive = true;
      }
      if (!alive) {
        try { fs.rmSync(path.join(tmp, name), { recursive: true, force: true }); } catch {}
      }
    }
  } catch {}
}

cleanupStaleTempDirs();

// 使用临时目录作为运行时缓存，退出时自动清理，不污染用户 AppData
const runtimeUserData = path.join(os.tmpdir(), `HuaweiOppoNotesMigrator_${process.pid}`);
app.setPath('userData', runtimeUserData);

const CLOUD_SYNC_DIR_RE = /(^|[\\/])(OneDrive[^\\/]*|iCloudDrive|iCloud|BaiduNetdisk|BaiduSyncdisk|Dropbox|Google Drive|Nutstore|坚果云|WPS Cloud|Tencent Files|WeChat Files|SynologyDrive|Nextcloud)([\\/]|$)/i;

const APP_ICON_PATH = path.join(__dirname, '..', 'assets', 'icon.png');
const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
const HW_PARTITION = 'huawei-ephemeral';
const OPPO_PARTITION = 'oppo-ephemeral';

let mainWin = null;
let hwWin = null;
let oppoWin = null;
const hwWindows = new Set();
const oppoWindows = new Set();
let hwAutoNavigated = false;
let hwAutoClose = true;
let oppoAutoClickedNotes = false;
let oppoAutoClose = true;
let hwClient = null;
let oppoClient = null;
let activeTask = false;
let cancelRequested = false;
let loginPollTimer = null;

function closePlatformWindows(platform) {
  const set = platform === 'huawei' ? hwWindows : oppoWindows;
  for (const w of [...set]) {
    if (w && !w.isDestroyed()) w.close();
  }
  set.clear();
  if (platform === 'huawei') hwWin = null;
  else oppoWin = null;
}

function hasOpenPlatformWindow(platform) {
  const set = platform === 'huawei' ? hwWindows : oppoWindows;
  for (const w of [...set]) {
    if (!w || w.isDestroyed()) set.delete(w);
  }
  return set.size > 0;
}

function sendProgress(payload) {
  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.webContents.send('task-progress', payload);
  }
}

function sendLoginUpdate(platform, status) {
  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.webContents.send('login-update', { platform, status });
  }
}

function createMainWindow() {
  Menu.setApplicationMenu(null);
  mainWin = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 920,
    minHeight: 640,
    title: '华为备忘录 ⇄ OPPO 便签 双向迁移工具',
    icon: APP_ICON_PATH,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1a1a1e' : '#f4f4f6',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWin.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWin.on('closed', () => {
    mainWin = null;
    closePlatformWindows('huawei');
    closePlatformWindows('oppo');
  });
}

function openPlatformLoginWindow(platform, autoCloseOnReady = true) {
  const isHw = platform === 'huawei';
  if (isHw) hwAutoClose = autoCloseOnReady !== false;
  else oppoAutoClose = autoCloseOnReady !== false;

  const winSet = isHw ? hwWindows : oppoWindows;
  let win = isHw ? hwWin : oppoWin;
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.focus();
    return { opened: true };
  }

  const partition = isHw ? HW_PARTITION : OPPO_PARTITION;
  const startUrl = isHw ? 'https://cloud.huawei.com/home#/notepad/note' : 'https://cloud.heytap.com/';
  const title = isHw
    ? '登录华为云空间（登录就绪后将自动关闭，也可手动关闭）'
    : '登录 OPPO 欢太云服务（扫码后请进入「便签」，就绪后自动关闭）';
  const sameSiteRe = isHw
    ? /^https:\/\/([^/]+\.)?(huawei|hicloud|vmall)\.com(\/|$)/i
    : /^https:\/\/([^/]+\.)?(heytap|oppo|coloros|heytapcs)\.com(\/|$)/i;

  // 不设置 parent，确保任务栏正常显示独立窗口、可自由 Alt+Tab / 点击切换，不强制压在主窗口上方
  win = new BrowserWindow({
    width: 1120,
    height: 760,
    title,
    icon: APP_ICON_PATH,
    webPreferences: {
      partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  winSet.add(win);
  win.webContents.setUserAgent(CHROME_UA);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (sameSiteRe.test(url)) {
      win.loadURL(url);
      return { action: 'deny' };
    }
    if (/^https?:\/\//i.test(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 960,
          height: 700,
          icon: APP_ICON_PATH,
          webPreferences: { partition, contextIsolation: true, nodeIntegration: false, sandbox: true }
        }
      };
    }
    return { action: 'deny' };
  });

  win.webContents.on('did-create-window', (childWin) => {
    winSet.add(childWin);
    childWin.on('closed', () => winSet.delete(childWin));
  });

  win.loadURL(startUrl);
  if (isHw) hwAutoNavigated = false;
  else oppoAutoClickedNotes = false;

  win.on('closed', () => {
    winSet.delete(win);
    if (isHw) { hwWin = null; hwAutoNavigated = false; }
    else { oppoWin = null; oppoAutoClickedNotes = false; }
  });

  if (isHw) hwWin = win;
  else oppoWin = win;

  startLoginPolling();
  return { opened: true };
}

function startLoginPolling() {
  if (loginPollTimer) return;
  loginPollTimer = setInterval(async () => {
    if (activeTask) return;
    const hwOpen = hasOpenPlatformWindow('huawei');
    const oppoOpen = hasOpenPlatformWindow('oppo');
    if (!hwOpen && !oppoOpen) {
      clearInterval(loginPollTimer);
      loginPollTimer = null;
      return;
    }
    if (hwOpen && hwClient) {
      const st = await hwClient.checkLogin();
      if (st.loggedIn && !st.hasUserId && hwWin && !hwWin.isDestroyed() && !hwAutoNavigated) {
        const curUrl = hwWin.webContents.getURL() || '';
        if (curUrl.startsWith('https://cloud.huawei.com/') && !curUrl.includes('#/notepad/note')) {
          hwAutoNavigated = true;
          hwWin.loadURL('https://cloud.huawei.com/home#/notepad/note');
        }
      }
      sendLoginUpdate('huawei', st);
      if (st.loggedIn && st.hasUserId && hwAutoClose && hwWin && !hwWin.isDestroyed()) {
        hwAutoClose = false;
        closePlatformWindows('huawei');
        sendProgress({ log: '✅ 华为云空间已登录就绪，已自动关闭登录窗口（登录态已安全保存在内存中）。' });
        if (mainWin && !mainWin.isDestroyed()) mainWin.focus();
      }
    }
    if (oppoOpen && oppoClient) {
      const st = await oppoClient.checkLogin();
      if (!st.loggedIn && oppoWin && !oppoWin.isDestroyed()) {
        const curUrl = oppoWin.webContents.getURL() || '';
        const isHeytapHome = /^https:\/\/cloud\.(heytap|oppo)\.com\/?(index\.html)?([?#].*)?$/i.test(curUrl)
          && !curUrl.includes('/note');
        if (isHeytapHome) {
          try {
            const clicked = await oppoWin.webContents.executeJavaScript(`(() => {
              const txt = document.body?.innerText || '';
              if (!/便签|Notes/i.test(txt) || /扫码登录|密码登录/.test(txt)) return 'not_logged_in';
              const els = [...document.querySelectorAll('a, button, div, span, li')];
              const target = els.find(el => {
                const t = (el.textContent || '').trim();
                return (t === '便签' || t === 'Notes') && el.offsetWidth > 0 && el.offsetHeight > 0;
              });
              if (target) {
                (target.closest('a, button, [role="button"], li, .card, .item') || target).click();
                return 'clicked';
              }
              return 'logged_in_home';
            })()`, true);
            if (clicked === 'clicked' && !oppoAutoClickedNotes) {
              oppoAutoClickedNotes = true;
              sendProgress({ log: '🔄 检测到已登录 OPPO 欢太云首页，正在自动为你进入「便签」页面...' });
            }
            if (clicked === 'clicked' || clicked === 'logged_in_home') {
              st.hint = '你当前停留在欢太云首页，请在该窗口内点击「便签」图标进入便签页（进入后将自动识别并关闭窗口）。';
            }
          } catch {}
        }
      }
      sendLoginUpdate('oppo', st);
      if (st.loggedIn && oppoAutoClose && oppoWin && !oppoWin.isDestroyed()) {
        oppoAutoClose = false;
        closePlatformWindows('oppo');
        sendProgress({ log: '✅ OPPO 便签已登录就绪，已自动关闭登录窗口（登录态已安全保存在内存中）。' });
        if (mainWin && !mainWin.isDestroyed()) mainWin.focus();
      }
    }
  }, 3000);
}

async function clearSession(ses) {
  await ses.clearStorageData();
  await ses.clearCache();
  await ses.clearAuthCache();
}

app.whenReady().then(() => {
  const hwSession = session.fromPartition(HW_PARTITION);
  const oppoSession = session.fromPartition(OPPO_PARTITION);
  hwSession.setUserAgent(CHROME_UA);
  oppoSession.setUserAgent(CHROME_UA);

  hwClient = new HuaweiClient(hwSession);
  oppoClient = new OppoClient(oppoSession);

  createMainWindow();

  ipcMain.handle('choose-export-dir', async () => {
    const res = await dialog.showOpenDialog(mainWin, {
      title: '选择本地导出/中转文件夹（建议选普通本地目录，勿选网盘同步目录）',
      properties: ['openDirectory', 'createDirectory']
    });
    if (res.canceled || !res.filePaths.length) return null;
    const chosen = res.filePaths[0];
    if (CLOUD_SYNC_DIR_RE.test(chosen)) {
      const warnRes = await dialog.showMessageBox(mainWin, {
        type: 'warning',
        title: '检测到网盘 / 同步盘目录提醒',
        message: '所选目录疑似位于网盘或云同步目录下，存在明文笔记被自动上传的风险！',
        detail: `目录：${chosen}\n\n导出期间本地笔记 JSON 与图片为明文存放，强烈建议改选普通本地目录（如 桌面新建文件夹 或 C:\\notes-export）。`,
        buttons: ['重新选择普通目录（推荐）', '我知晓风险，仍使用此目录'],
        defaultId: 0,
        cancelId: 0
      });
      if (warnRes.response === 0) return null;
    }
    return chosen;
  });

  ipcMain.handle('open-folder', async (_, dir) => {
    if (dir && fs.existsSync(dir)) {
      await shell.openPath(dir);
      return true;
    }
    return false;
  });

  ipcMain.handle('open-file', async (_, filePath) => {
    if (filePath && fs.existsSync(filePath)) {
      await shell.openPath(filePath);
      return true;
    }
    return false;
  });

  ipcMain.handle('get-auto-work-dir', async (_, direction = 'hw2oppo') => {
    const safeDir = direction === 'oppo2hw' ? 'work_oppo2hw' : 'work_hw2oppo';
    const dir = path.join(runtimeUserData, safeDir);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  });

  ipcMain.handle('clear-auto-work-dir', async (_, direction = 'hw2oppo') => {
    if (activeTask) throw new Error('已有任务正在运行中');
    const safeDir = direction === 'oppo2hw' ? 'work_oppo2hw' : 'work_hw2oppo';
    const dir = path.join(runtimeUserData, safeDir);
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  });

  ipcMain.handle('has-local-export', async (_, dir) => {
    if (!dir) return false;
    const notesDir = path.join(dir, 'notes');
    try {
      return fs.existsSync(notesDir) && fs.readdirSync(notesDir).some(f => f.endsWith('.json'));
    } catch {
      return false;
    }
  });

  ipcMain.handle('analyze-export', async (_, exportDir) => {
    if (!exportDir) throw new Error('请先选择本地导出目录');
    return analyzeLocalExport(exportDir);
  });

  ipcMain.handle('check-group-conflicts', async (_, payload) => {
    const exportDir = typeof payload === 'string' ? payload : payload?.exportDir;
    const direction = (typeof payload === 'object' && payload?.direction) || 'hw2oppo';
    if (!exportDir) throw new Error('请先选择本地导出目录');
    return direction === 'oppo2hw'
      ? hwClient.getGroupConflicts(exportDir)
      : oppoClient.getGroupConflicts(exportDir);
  });

  ipcMain.handle('delete-test-group', async (_, payload) => {
    if (activeTask) throw new Error('请先等待或暂停当前任务');
    const direction = (typeof payload === 'object' && payload?.direction) || 'hw2oppo';
    return direction === 'oppo2hw'
      ? hwClient.deleteTestGroup()
      : oppoClient.deleteTestGroup();
  });

  ipcMain.handle('open-login', async (_, payload) => {
    const platform = typeof payload === 'string' ? payload : payload?.platform;
    const autoCloseOnReady = typeof payload === 'object' ? payload?.autoCloseOnReady !== false : true;
    return openPlatformLoginWindow(platform, autoCloseOnReady);
  });

  ipcMain.handle('check-login', async (_, platform) => {
    const st = platform === 'huawei' ? await hwClient.checkLogin() : await oppoClient.checkLogin();
    sendLoginUpdate(platform, st);
    return st;
  });

  ipcMain.handle('logout', async (_, platform) => {
    if (platform === 'huawei') {
      closePlatformWindows('huawei');
      await clearSession(hwSession);
      hwClient.resetCapture();
      sendLoginUpdate('huawei', { loggedIn: false, reason: '已退出登录' });
    } else {
      closePlatformWindows('oppo');
      await clearSession(oppoSession);
      oppoClient.resetCapture();
      sendLoginUpdate('oppo', { loggedIn: false, reason: '已退出登录' });
    }
    return { ok: true };
  });

  ipcMain.handle('cancel-task', async () => {
    cancelRequested = true;
    sendProgress({ log: '⏹ 正在等待当前条目完成后安全暂停...' });
    return { ok: true };
  });

  ipcMain.handle('start-export', async (_, { exportDir, direction = 'hw2oppo', mode, autoConvertHeic }) => {
    if (activeTask) throw new Error('已有任务正在运行中');
    if (!exportDir) throw new Error('请先选择本地导出目录');
    activeTask = true;
    cancelRequested = false;
    try {
      const client = direction === 'oppo2hw' ? oppoClient : hwClient;
      const summary = await client.exportNotes({
        exportDir,
        mode,
        autoConvertHeic,
        onProgress: (p) => sendProgress({ phase: 'export', ...p }),
        isCancelled: () => cancelRequested
      });
      return { ok: true, summary };
    } finally {
      activeTask = false;
    }
  });

  ipcMain.handle('start-import', async (_, { exportDir, direction = 'hw2oppo', testMode, testGuids, options }) => {
    if (activeTask) throw new Error('已有任务正在运行中');
    if (!exportDir) throw new Error('请先选择本地导出目录');
    activeTask = true;
    cancelRequested = false;
    try {
      const client = direction === 'oppo2hw' ? hwClient : oppoClient;
      const summary = await client.importNotes({
        exportDir,
        testMode,
        testGuids,
        options,
        nativeImage,
        onProgress: (p) => sendProgress({ phase: 'import', ...p }),
        isCancelled: () => cancelRequested
      });
      return { ok: true, summary };
    } finally {
      activeTask = false;
    }
  });

  ipcMain.handle('start-one-click', async (_, { exportDir, direction = 'hw2oppo', options }) => {
    if (activeTask) throw new Error('已有任务正在运行中');
    if (!exportDir) throw new Error('请先选择本地导出目录');
    activeTask = true;
    cancelRequested = false;
    const isOppoToHw = direction === 'oppo2hw';
    const srcClient = isOppoToHw ? oppoClient : hwClient;
    const dstClient = isOppoToHw ? hwClient : oppoClient;
    const srcName = isOppoToHw ? 'OPPO 便签' : '华为备忘录';
    const dstName = isOppoToHw ? '华为备忘录' : 'OPPO 便签';
    try {
      sendProgress({ phase: 'export', log: `🚀 开始一键流程（${srcName} → ${dstName}）：第 1 阶段 — 导出 ${srcName}...` });
      const exportSummary = await srcClient.exportNotes({
        exportDir,
        mode: 'all',
        autoConvertHeic: options.autoConvertHeic !== false,
        onProgress: (p) => sendProgress({ phase: 'export', ...p }),
        isCancelled: () => cancelRequested
      });
      if (cancelRequested) {
        return { ok: true, cancelled: true, exportSummary };
      }
      sendProgress({ phase: 'import', log: `✅ ${srcName}导出完成（${exportSummary.totalDone}/${exportSummary.totalInCloud}）。开始第 2 阶段 — 写入 ${dstName}...` });
      const importSummary = await dstClient.importNotes({
        exportDir,
        testMode: false,
        options,
        nativeImage,
        onProgress: (p) => sendProgress({ phase: 'import', ...p }),
        isCancelled: () => cancelRequested
      });
      return { ok: true, exportSummary, importSummary };
    } finally {
      activeTask = false;
    }
  });

  ipcMain.handle('wipe-privacy', async (_, { exportDir, deleteExportDir }) => {
    if (activeTask) throw new Error('请先暂停当前任务再清理');
    closePlatformWindows('huawei');
    closePlatformWindows('oppo');
    await clearSession(hwSession);
    await clearSession(oppoSession);
    hwClient.resetCapture();
    oppoClient.resetCapture();
    sendLoginUpdate('huawei', { loggedIn: false, reason: '已清理会话' });
    sendLoginUpdate('oppo', { loggedIn: false, reason: '已清理会话' });

    let deletedDir = false;
    for (const sub of ['work_hw2oppo', 'work_oppo2hw']) {
      const autoDir = path.join(runtimeUserData, sub);
      if (fs.existsSync(autoDir)) {
        try { fs.rmSync(autoDir, { recursive: true, force: true }); } catch {}
      }
    }
    if (deleteExportDir && exportDir && fs.existsSync(exportDir)) {
      // 安全保护：禁止误删盘符根目录
      const resolved = path.resolve(exportDir);
      if (resolved.length > 4) {
        fs.rmSync(resolved, { recursive: true, force: true });
        deletedDir = true;
      }
    }
    return { ok: true, deletedDir };
  });
});

app.on('will-quit', () => {
  if (loginPollTimer) clearInterval(loginPollTimer);
  try { fs.rmSync(runtimeUserData, { recursive: true, force: true }); } catch {}
});

app.on('window-all-closed', () => {
  app.quit();
});
