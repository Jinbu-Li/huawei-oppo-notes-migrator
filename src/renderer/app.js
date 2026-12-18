const $ = (id) => document.getElementById(id);

if (navigator.userAgent.includes('Windows')) {
  document.documentElement.classList.add('win');
}

const DIRECTION_META = {
  hw2oppo: {
    sourcePlatform: 'huawei',
    sourceName: '华为备忘录',
    targetName: 'OPPO 便签',
    defaultSuffix: '（华为迁移）',
    desc: '当前方向：从华为备忘录直接迁入 OPPO / 一加 / 真我便签。保留原云端笔记不删除，登录态仅存在内存中，关闭即销毁。',
    backupDesc: '仅需登录华为账号，即可把全部华为备忘录正文、原图、HEIC 原件与非图片附件导出到本地文件夹。'
  },
  oppo2hw: {
    sourcePlatform: 'oppo',
    sourceName: 'OPPO 便签',
    targetName: '华为备忘录',
    defaultSuffix: '（OPPO迁移）',
    desc: '当前方向：从 OPPO / 一加 / 真我便签直接迁入华为备忘录。保留原云端笔记不删除，登录态仅存在内存中，关闭即销毁。',
    backupDesc: '仅需登录 OPPO 账号，即可把全部 OPPO 便签正文、原图与附件导出到本地文件夹。'
  }
};

const VIEW_TITLES = {
  migrate: '一键迁移',
  backup: '本地备份',
  audit: '审查报告',
  logs: '运行日志'
};

const state = {
  direction: 'hw2oppo',
  activeView: 'migrate',
  hwLogged: false,
  hwHasUserId: false,
  oppoLogged: false,
  customWorkDir: '',
  backupDir: '',
  activeWorkDir: '',
  fetchedReadyByDir: {}, // direction -> workDir
  hasTestGroupRun: false,
  busy: false,
  analysis: null,
  conflicts: [],
  groupOverrides: {},
  lastAuditReport: null,
  auditFilter: 'all',
  theme: 'auto'
};

const logBox = $('logBox');
const progressBar = $('progressBar');
const progressStage = $('progressStage');
const progressStats = $('progressStats');
const progressPct = $('progressPct');

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function getDirMeta() {
  return DIRECTION_META[state.direction];
}

function appendLog(msg) {
  if (!msg) return;
  const ts = new Date().toTimeString().slice(0, 8);
  logBox.textContent += `[${ts}] ${msg}\n`;
  logBox.scrollTop = logBox.scrollHeight;
}

function setProgress({ stage, current, total, statsText }) {
  if (stage) progressStage.textContent = stage;
  if (typeof current === 'number' && typeof total === 'number' && total > 0) {
    const pct = Math.min(100, Math.round((current / total) * 100));
    progressBar.style.width = `${pct}%`;
    progressPct.textContent = `${pct}%`;
  }
  if (statsText !== undefined) progressStats.textContent = statsText;
}

function switchView(viewName) {
  state.activeView = viewName;
  document.querySelectorAll('.nav-item').forEach(el => {
    el.classList.toggle('active', el.dataset.view === viewName);
  });
  document.querySelectorAll('.view').forEach(el => {
    el.classList.toggle('active', el.id === `view-${viewName}`);
  });
  $('viewTitle').textContent = VIEW_TITLES[viewName] || '一键迁移';
}

/* ---- Theme (auto / light / dark) ---- */
const THEME_CYCLE = ['auto', 'light', 'dark'];
const THEME_LABELS = { auto: '自动', light: '浅色', dark: '深色' };

function applyTheme(mode) {
  state.theme = THEME_CYCLE.includes(mode) ? mode : 'auto';
  if (state.theme === 'auto') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.setAttribute('data-theme', state.theme);
  }
  $('themeLabel').textContent = THEME_LABELS[state.theme];
  try { localStorage.setItem('migrator_theme', state.theme); } catch {}
}

function updateMainControls() {
  const readyCount = (state.hwLogged ? 1 : 0) + (state.oppoLogged ? 1 : 0);
  const bothReady = state.hwLogged && state.oppoLogged;
  const meta = getDirMeta();

  const badge = $('badgeReady');
  badge.textContent = `${readyCount}/2`;
  badge.classList.toggle('ok', bothReady);

  $('btnDirectMigrate').disabled = state.busy || !bothReady;
  $('btnReFetch').disabled = state.busy || !bothReady;
  $('btnCleanTestMain').disabled = state.busy || !bothReady;

  const hasCached = Boolean(state.fetchedReadyByDir[state.direction]);
  $('btnReFetch').hidden = !hasCached;
  $('btnCleanTestMain').hidden = !state.hasTestGroupRun;

  if (bothReady) {
    $('heroActionTitle').textContent = `双端已就绪：可一键将${meta.sourceName}迁入${meta.targetName}`;
    $('heroActionDesc').textContent = hasCached
      ? '本次会话已拉取过来源笔记，点击右侧按钮可直接打开确认清单开始写入（或点「重新拉取」刷新云端最新变动）。'
      : '无需手动建文件夹：点击开始后将自动读取来源笔记并弹出确认清单，确认后直接写入目标云端。';
    $('btnDirectMigrate').textContent = hasCached ? '打开迁移清单' : '开始一键迁移';
  } else {
    const missing = [];
    if (!state.hwLogged) missing.push('华为云空间');
    if (!state.oppoLogged) missing.push('OPPO 便签');
    $('heroActionTitle').textContent = `还差登录：${missing.join('、')}`;
    $('heroActionDesc').textContent = '在上方拉起官方网页扫码登录即可；登录态仅保留在内存中，关闭程序自动清空。';
    $('btnDirectMigrate').textContent = '开始一键迁移';
  }

  $('btnBackupAll').disabled = state.busy;
  $('btnBackupPatch').disabled = state.busy;
  $('btnImportFromBackup').disabled = state.busy;
  $('btnPause').disabled = !state.busy;
}

function setBusy(busy) {
  state.busy = busy;
  const lockIds = [
    'btnDirHw2Oppo', 'btnDirOppo2Hw',
    'btnWipePrivacy', 'btnPickCustomDir', 'btnClearCustomDir',
    'btnPickBackupDir', 'btnModalRunAll', 'btnModalRunTest',
    'btnResultWipe'
  ];
  for (const id of lockIds) {
    const el = $(id);
    if (el) el.disabled = busy;
  }
  updateMainControls();
}

function getConflictStrategy() {
  return document.querySelector('input[name="conflictStrategy"]:checked')?.value || 'suffix';
}

function getOptions() {
  const meta = getDirMeta();
  return {
    preferOriginal: $('optPreferOriginal').checked,
    autoConvertHeic: $('optAutoHeic').checked,
    nativeTodos: $('optNativeTodos').checked,
    fixTodos: $('optNativeTodos').checked,
    appendTime: $('optAppendTime').checked,
    groupConflictStrategy: getConflictStrategy(),
    groupConflictSuffix: ($('optConflictSuffix').value || '').trim() || meta.defaultSuffix,
    groupOverrides: { ...state.groupOverrides }
  };
}

function applyDirectionUI(dir) {
  state.direction = dir === 'oppo2hw' ? 'oppo2hw' : 'hw2oppo';
  const meta = getDirMeta();
  const isOppo2Hw = state.direction === 'oppo2hw';

  $('btnDirHw2Oppo').classList.toggle('active', !isOppo2Hw);
  $('btnDirOppo2Hw').classList.toggle('active', isOppo2Hw);

  $('directionDesc').textContent = meta.desc;
  $('backupDesc').textContent = meta.backupDesc;

  const list = $('accountsList');
  const hwCard = $('hwAccountCard');
  const oppoCard = $('oppoAccountCard');
  if (isOppo2Hw) {
    list.appendChild(oppoCard);
    list.appendChild(hwCard);
    $('oppoRoleBadge').textContent = '来源';
    $('oppoRoleBadge').className = 'role-tag role-src';
    $('hwRoleBadge').textContent = '目标';
    $('hwRoleBadge').className = 'role-tag role-dst';
  } else {
    list.appendChild(hwCard);
    list.appendChild(oppoCard);
    $('hwRoleBadge').textContent = '来源';
    $('hwRoleBadge').className = 'role-tag role-src';
    $('oppoRoleBadge').textContent = '目标';
    $('oppoRoleBadge').className = 'role-tag role-dst';
  }

  const sfxInput = $('optConflictSuffix');
  if (!sfxInput.value || sfxInput.value === '（华为迁移）' || sfxInput.value === '（OPPO迁移）') {
    sfxInput.value = meta.defaultSuffix;
  }

  state.groupOverrides = {};
  state.analysis = null;
  state.conflicts = [];
  updateMainControls();
}

function updateLoginUI(platform, st) {
  if (platform === 'huawei') {
    state.hwLogged = Boolean(st?.loggedIn);
    state.hwHasUserId = Boolean(st?.hasUserId);
    const pill = $('hwStatus');
    const dot = $('miniDotHw');
    const val = $('miniValHw');
    if (st?.loggedIn) {
      const ok = Boolean(st.hasUserId);
      pill.innerHTML = `<span class="dot ${ok ? 'dot-ok' : 'dot-warn'}"></span>${ok ? '已就绪' : '已登录'}`;
      pill.className = `status-tag ${ok ? 'tag-ok' : 'tag-warn'}`;
      dot.className = `dot ${ok ? 'dot-ok' : 'dot-warn'}`;
      val.textContent = `${st.noteCount ?? 0} 条`;
      $('hwMeta').textContent = `已检测到 ${st.noteCount ?? 0} 条华为备忘录、${st.folderCount ?? 0} 个分组。${st.hint ? ' ' + st.hint : ''}`;
    } else {
      pill.innerHTML = '<span class="dot dot-idle"></span>未登录';
      pill.className = 'status-tag';
      dot.className = 'dot dot-idle';
      val.textContent = '未登录';
      $('hwMeta').textContent = '点击右侧拉起官方网页扫码登录；就绪后会自动关闭登录窗（手动关闭也不会掉登录）。';
    }
  } else {
    state.oppoLogged = Boolean(st?.loggedIn);
    const pill = $('oppoStatus');
    const dot = $('miniDotOppo');
    const val = $('miniValOppo');
    if (st?.loggedIn) {
      pill.innerHTML = '<span class="dot dot-ok"></span>已就绪';
      pill.className = 'status-tag tag-ok';
      dot.className = 'dot dot-ok';
      val.textContent = `${st.noteCount ?? 0} 条`;
      $('oppoMeta').textContent = `已检测到 ${st.noteCount ?? 0} 条 OPPO 便签、${st.customGroupCount ?? 0} 个自定义分组。`;
    } else {
      pill.innerHTML = '<span class="dot dot-idle"></span>未登录';
      pill.className = 'status-tag';
      dot.className = 'dot dot-idle';
      val.textContent = '未登录';
      $('oppoMeta').textContent = '适用 OPPO / 一加 / 真我手机。扫码登录首页后会自动进入「便签」页并关闭窗口。';
    }
  }
  updateMainControls();
}

/* ---- Confirmation Modal Rendering ---- */
function openMigrateModal(workDir, analysis, conflicts) {
  const meta = getDirMeta();
  state.activeWorkDir = workDir;
  state.analysis = analysis;
  state.conflicts = conflicts || [];

  const imgCount = typeof analysis.totalImages === 'number' ? analysis.totalImages : 0;

  $('modalTitle').textContent = `确认迁移：${meta.sourceName} → ${meta.targetName}`;
  $('modalSub').textContent = `已读取 ${analysis.totalNotes} 条有效笔记。不会删除来源端原笔记，点击下方按钮即可写入目标云端。`;
  $('kpiNotes').textContent = String(analysis.totalNotes || 0);
  $('kpiImages').textContent = String(imgCount);
  $('kpiFolders').textContent = String((analysis.localFolders || []).length);

  // Type chips
  const chips = (analysis.categories || []).map(cat => {
    const cnt = cat.count || 0;
    if (cnt === 0) return '';
    const isWarn = ['graffiti', 'non_image_att', 'special_format', 'heic_photo', 'hd_or_large_img'].includes(cat.key);
    return `<div class="type-chip ${isWarn ? 'warn' : 'active'}"><span>${esc(cat.label)}</span><span class="cnt">${cnt}</span></div>`;
  }).filter(Boolean);
  $('modalTypeGrid').innerHTML = chips.length
    ? chips.join('')
    : '<div class="type-chip active">常规笔记</div>';

  // Duplicate group conflicts
  const box = $('modalConflictList');
  $('modalConflictTitle').textContent = conflicts.length
    ? `检测到 ${conflicts.length} 个同名分组冲突（默认加后缀隔离，可在此调整）`
    : '同名分组检测';

  if (!conflicts.length) {
    box.innerHTML = `<div class="conflict-ok">未发现同名分组冲突，所有自定义分组将按原名迁移，未分类原样归入未分类。</div>`;
  } else {
    const defaultStrat = getConflictStrategy();
    const defaultSfx = ($('optConflictSuffix').value || '').trim() || meta.defaultSuffix;
    box.innerHTML = conflicts.map(c => {
      const ov = state.groupOverrides[c.folderName] || { action: 'default', targetName: `${c.folderName}${defaultSfx}` };
      return `
        <div class="conflict-row" data-folder="${esc(c.folderName)}">
          <div>
            <strong>${esc(c.folderName)}</strong>
            <span style="color:var(--muted);margin-left:6px">（${c.localCount} 条笔记，与${esc(meta.targetName)}同名）</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <select class="ov-action">
              <option value="default" ${ov.action === 'default' ? 'selected' : ''}>跟随默认（${defaultStrat === 'merge' ? '合并' : '加后缀 ' + esc(defaultSfx)}）</option>
              <option value="rename" ${ov.action === 'rename' ? 'selected' : ''}>新建隔离分组</option>
              <option value="merge" ${ov.action === 'merge' ? 'selected' : ''}>合并到现有同名</option>
            </select>
            <input type="text" class="ov-name" value="${esc(ov.targetName || (c.folderName + defaultSfx))}" style="width:140px;${ov.action === 'rename' ? '' : 'display:none'}" />
          </div>
        </div>`;
    }).join('');

    box.querySelectorAll('.conflict-row').forEach(row => {
      const folder = row.dataset.folder;
      const sel = row.querySelector('.ov-action');
      const inp = row.querySelector('.ov-name');
      const sync = () => {
        inp.style.display = sel.value === 'rename' ? '' : 'none';
        if (sel.value === 'default') delete state.groupOverrides[folder];
        else state.groupOverrides[folder] = { action: sel.value, targetName: inp.value.trim() };
      };
      sel.addEventListener('change', sync);
      inp.addEventListener('input', sync);
    });
  }

  // Representative samples preview
  const samples = analysis.representativeSamples || [];
  $('modalSampleSummary').textContent = `查看代表样本清单（共 ${samples.length} 条，仅在选择「仅试迁代表样本」时使用）`;
  $('modalSampleBody').innerHTML = samples.map(s => {
    const tags = (s.matchedTypes || []).map(t => `<span class="tag tag-blue">${esc(t)}</span>`).join('');
    const warn = (s.warnings || []).length
      ? `<span class="tag tag-amber">${esc(s.warnings.join(' / '))}</span>`
      : '<span class="tag tag-green">标准兼容</span>';
    return `<tr><td>${tags}</td><td>${esc(s.folderName || '未分类')}</td><td>${esc(s.title)}</td><td>${warn}</td></tr>`;
  }).join('');

  $('btnModalRunAll').textContent = `立即迁移全部 (${analysis.totalNotes} 条)`;
  $('btnModalRunTest').textContent = `仅试迁代表样本 (${samples.length} 条，可选)`;
  $('btnModalRunTest').hidden = samples.length === 0 || analysis.totalNotes <= 1;

  $('migrateModal').hidden = false;
}

function closeMigrateModal() {
  $('migrateModal').hidden = true;
}

/* ---- Audit Report Rendering ---- */
function renderAuditReport(report) {
  if (!report) return;
  state.lastAuditReport = report;
  const totalIssues = report.errorCount + report.warningCount;
  const badge = $('badgeAudit');
  badge.hidden = false;
  badge.textContent = String(totalIssues);
  badge.classList.toggle('warn', report.errorCount > 0 || report.warningCount > 0);
  badge.classList.toggle('ok', totalIssues === 0);

  $('auditEmptyState').hidden = true;
  $('auditContent').hidden = false;
  $('btnOpenAuditMd').hidden = !report.mdPath;
  $('btnOpenExportFromAudit').hidden = !state.activeWorkDir;
  $('auditFileMeta').textContent = report.mdPath ? '已保存 migration_audit_report.md' : '';

  $('auditStats').innerHTML = `
    <span class="stat-pill">扫描总数 ${report.totalNotes}</span>
    <span class="stat-pill ${report.errorCount ? 'err' : 'ok'}">失败/缺失 ${report.errorCount}</span>
    <span class="stat-pill ${report.warningCount ? 'warn' : 'ok'}">降级/附件提醒 ${report.warningCount}</span>
    <span class="stat-pill ok">完全正常 ${report.cleanNotes}</span>
  `;

  const tbody = $('auditTableBody');
  const filtered = (report.items || []).filter(it => state.auditFilter === 'all' || it.severity === state.auditFilter);
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--green);padding:26px">当前筛选条件下无任何异常或格式不兼容记录。</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(it => {
    const sev = it.severity === 'error'
      ? '<span class="tag tag-red">失败</span>'
      : '<span class="tag tag-amber">提醒</span>';
    return `
      <tr>
        <td>${sev}</td>
        <td><strong>${esc(it.category)}</strong></td>
        <td>${esc(it.folder)}</td>
        <td>${esc(it.title)}</td>
        <td>${esc(it.detail)}</td>
      </tr>`;
  }).join('');
}

function showResultCard({ testMode, summary, workDir }) {
  const meta = getDirMeta();
  const card = $('resultCard');
  card.hidden = false;
  const hasWarn = (summary.failCount || 0) > 0 || (summary.imgFail || 0) > 0 || (summary.auditReport?.warningCount || 0) > 0;
  card.classList.toggle('is-warn', hasWarn);

  if (testMode) {
    state.hasTestGroupRun = true;
    $('resultTitle').textContent = `代表样本试迁完成（已写入${meta.targetName}「${summary.testGroupName || '迁移测试'}」分组）`;
    $('resultSub').textContent = `成功 ${summary.okCount} 条、图片 ${summary.imgOk} 张、失败 ${summary.failCount} 条。核对满意后可点「清理测试分组」并点击「打开迁移清单」继续全量迁移。`;
  } else {
    $('resultTitle').textContent = summary.failCount > 0
      ? `迁移完成（成功 ${summary.okCount} 条，失败 ${summary.failCount} 条）`
      : `迁移全部完成：成功写入 ${summary.okCount} 条笔记、${summary.imgOk} 张图片`;
    const attTip = (summary.auditReport?.warningCount || 0) > 0
      ? ` 发现 ${summary.auditReport.warningCount} 条降级/附件提醒，建议点右侧查看审查报告。`
      : ' 请到目标端网页或手机 App 确认内容，核对无误后建议退出官方账号并一键清理隐私数据。';
    $('resultSub').textContent = `累计已迁移 ${summary.totalMigrated}/${summary.totalLocalNotes} 条。${attTip}`;
  }

  $('btnResultOpenDir').hidden = !workDir;
  updateMainControls();
}

/* ---- Core Flows ---- */
async function resolveDirectWorkDir() {
  if (state.customWorkDir) return state.customWorkDir;
  return window.bridge.getAutoWorkDir(state.direction);
}

async function prepareAndOpenModal({ forceRefetch = false, specificDir = '' } = {}) {
  const meta = getDirMeta();
  if (!state.hwLogged || !state.oppoLogged) {
    alert('请先完成华为和 OPPO 双端账号登录。');
    return;
  }

  const workDir = specificDir || await resolveDirectWorkDir();
  const alreadyHasLocal = !forceRefetch && await window.bridge.hasLocalExport(workDir);

  setBusy(true);
  try {
    if (!alreadyHasLocal) {
      if (forceRefetch && !specificDir && !state.customWorkDir) {
        await window.bridge.clearAutoWorkDir(state.direction);
      }
      appendLog(`开始从${meta.sourceName}拉取笔记清单与图片...`);
      setProgress({ stage: `正在读取${meta.sourceName}...`, current: 0, total: 100, statsText: '' });
      const res = await window.bridge.startExport({
        exportDir: workDir,
        direction: state.direction,
        mode: 'all',
        autoConvertHeic: $('optAutoHeic').checked
      });
      const s = res.summary;
      appendLog(`读取完成：共 ${s.totalDone}/${s.totalInCloud} 条笔记（本次图片 ${s.imgOk} 张，HEIC 转换 ${s.heicConverted} 张，失败 ${s.thisRunFail} 条）。`);
      if (s.totalDone === 0) {
        alert(`未在${meta.sourceName}中读取到可迁移笔记。`);
        return;
      }
    }

    setProgress({ stage: `正在比对${meta.targetName}分组并生成迁移清单...`, current: 95, total: 100 });
    const checkRes = await window.bridge.checkGroupConflicts({ exportDir: workDir, direction: state.direction });
    const detectedSrc = checkRes.analysis?.sourcePlatform;
    if (detectedSrc && detectedSrc !== meta.sourcePlatform) {
      const detectedLabel = detectedSrc === 'oppo' ? 'OPPO 便签' : '华为备忘录';
      alert(`该目录中存放的是「${detectedLabel}」的数据，与当前方向（${meta.sourceName} → ${meta.targetName}）不一致，请切换顶部方向或选择其他目录。`);
      return;
    }

    state.fetchedReadyByDir[state.direction] = workDir;
    setProgress({ stage: `清单已就绪：共 ${checkRes.analysis.totalNotes} 条笔记待确认。`, current: 100, total: 100 });
    openMigrateModal(workDir, checkRes.analysis, checkRes.conflicts || []);
  } catch (e) {
    appendLog(`准备迁移清单失败：${e.message || e}`);
    alert(`拉取或扫描失败：${e.message || e}`);
  } finally {
    setBusy(false);
  }
}

async function executeImport(testMode) {
  const workDir = state.activeWorkDir;
  if (!workDir) return;
  const meta = getDirMeta();
  closeMigrateModal();

  setBusy(true);
  try {
    appendLog(testMode
      ? `开始试迁代表样本至${meta.targetName}「迁移测试」分组...`
      : `开始全量写入${meta.targetName}（保留原端笔记）...`
    );
    const res = await window.bridge.startImport({
      exportDir: workDir,
      direction: state.direction,
      testMode,
      options: getOptions()
    });
    const s = res.summary;
    appendLog(`${testMode ? '代表样本试迁' : '全量迁移'}完成：成功 ${s.okCount} 条，图片 ${s.imgOk} 张，失败 ${s.failCount} 条。`);
    if (s.auditReport) renderAuditReport(s.auditReport);
    showResultCard({ testMode, summary: s, workDir });
    setProgress({
      stage: testMode ? `代表样本试迁完成（成功 ${s.okCount} 条）` : `全量迁移完成（成功 ${s.okCount} 条，图片 ${s.imgOk} 张）`,
      current: 100,
      total: 100
    });
  } catch (e) {
    appendLog(`写入${meta.targetName}失败：${e.message || e}`);
    alert(`迁移失败：${e.message || e}`);
  } finally {
    setBusy(false);
  }
}

/* ---- Event Bindings ---- */
document.querySelectorAll('.nav-item').forEach(btn => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

$('btnDirHw2Oppo').addEventListener('click', () => {
  if (state.direction !== 'hw2oppo') {
    applyDirectionUI('hw2oppo');
    appendLog('已切换迁移方向：华为备忘录 → OPPO 便签');
  }
});

$('btnDirOppo2Hw').addEventListener('click', () => {
  if (state.direction !== 'oppo2hw') {
    applyDirectionUI('oppo2hw');
    appendLog('已切换迁移方向：OPPO 便签 → 华为备忘录');
  }
});

$('btnTheme').addEventListener('click', () => {
  const next = THEME_CYCLE[(THEME_CYCLE.indexOf(state.theme) + 1) % THEME_CYCLE.length];
  applyTheme(next);
});

$('btnLoginHw').addEventListener('click', async () => {
  appendLog('正在打开华为云空间官方登录窗口...');
  await window.bridge.openLogin({ platform: 'huawei', autoCloseOnReady: true });
});

$('btnLoginOppo').addEventListener('click', async () => {
  appendLog('正在打开 OPPO 欢太云官方登录窗口...');
  await window.bridge.openLogin({ platform: 'oppo', autoCloseOnReady: true });
});

$('btnCheckHw').addEventListener('click', async () => {
  const st = await window.bridge.checkLogin('huawei');
  updateLoginUI('huawei', st);
  appendLog(st.loggedIn ? `华为已就绪：${st.noteCount} 条备忘录，${st.folderCount} 个分组` : `华为未登录：${st.reason}`);
});

$('btnCheckOppo').addEventListener('click', async () => {
  const st = await window.bridge.checkLogin('oppo');
  updateLoginUI('oppo', st);
  appendLog(st.loggedIn ? `OPPO 已就绪：${st.noteCount ?? 0} 条便签，${st.customGroupCount} 个自定义分组` : `OPPO 未登录：${st.reason}`);
});

$('btnLogoutHw').addEventListener('click', async () => {
  await window.bridge.logout('huawei');
  appendLog('已退出并清空华为内存会话。');
});

$('btnLogoutOppo').addEventListener('click', async () => {
  await window.bridge.logout('oppo');
  appendLog('已退出并清空 OPPO 内存会话。');
});

$('btnOfficialLogoutHw').addEventListener('click', async () => {
  appendLog('正在打开华为云空间官方页面，请在页面右上角手动点击「退出登录」。');
  await window.bridge.openLogin({ platform: 'huawei', autoCloseOnReady: false });
});

$('btnOfficialLogoutOppo').addEventListener('click', async () => {
  appendLog('正在打开 OPPO 欢太云官方页面，请在页面右上角手动点击「退出登录」。');
  await window.bridge.openLogin({ platform: 'oppo', autoCloseOnReady: false });
});

/* Direct Migration Hero Buttons */
$('btnDirectMigrate').addEventListener('click', () => prepareAndOpenModal({ forceRefetch: false }));
$('btnReFetch').addEventListener('click', () => prepareAndOpenModal({ forceRefetch: true }));

$('btnCleanTestMain').addEventListener('click', async () => {
  const meta = getDirMeta();
  if (!confirm(`确定删除${meta.targetName}中的「迁移测试」分组吗？`)) return;
  setBusy(true);
  try {
    const res = await window.bridge.deleteTestGroup({ direction: state.direction });
    if (res.deleted) {
      state.hasTestGroupRun = false;
      appendLog(`已清理${meta.targetName}中的「迁移测试」分组。`);
      alert(`已成功清理${meta.targetName}中的「迁移测试」分组。`);
    } else {
      appendLog(`未删除测试分组：${res.reason}`);
      alert(res.reason);
    }
  } catch (e) {
    appendLog(`删除测试分组失败：${e.message || e}`);
    alert(`删除失败：${e.message || e}`);
  } finally {
    setBusy(false);
  }
});

/* Modal Actions */
$('btnModalClose').addEventListener('click', closeMigrateModal);
$('btnModalCancel').addEventListener('click', closeMigrateModal);
$('btnModalRunAll').addEventListener('click', () => executeImport(false));
$('btnModalRunTest').addEventListener('click', () => executeImport(true));

/* Result Card Actions */
$('btnResultAudit').addEventListener('click', () => switchView('audit'));
$('btnResultOpenDir').addEventListener('click', () => {
  if (state.activeWorkDir) window.bridge.openFolder(state.activeWorkDir);
});

/* Advanced Custom Directory */
$('btnPickCustomDir').addEventListener('click', async () => {
  const dir = await window.bridge.chooseExportDir();
  if (!dir) return;
  state.customWorkDir = dir;
  $('customWorkDirInput').value = dir;
  $('btnClearCustomDir').hidden = false;
  delete state.fetchedReadyByDir[state.direction];
  appendLog(`已设置自定义留存目录：${dir}`);
  updateMainControls();
});

$('btnClearCustomDir').addEventListener('click', () => {
  state.customWorkDir = '';
  $('customWorkDirInput').value = '';
  $('btnClearCustomDir').hidden = true;
  delete state.fetchedReadyByDir[state.direction];
  appendLog('已恢复为自动临时工作区（退出程序自动删除）。');
  updateMainControls();
});

/* Standalone Local Backup View */
$('btnPickBackupDir').addEventListener('click', async () => {
  const dir = await window.bridge.chooseExportDir();
  if (!dir) return;
  state.backupDir = dir;
  $('backupDirInput').value = dir;
  appendLog(`已选择本地备份目录：${dir}`);
});

$('btnOpenBackupDir').addEventListener('click', () => {
  if (!state.backupDir) return alert('请先选择本地备份目录');
  window.bridge.openFolder(state.backupDir);
});

async function runBackupExport(mode) {
  const meta = getDirMeta();
  if (!state.backupDir) return alert('请先选择本地备份目录');
  const srcLogged = state.direction === 'oppo2hw' ? state.oppoLogged : state.hwLogged;
  if (!srcLogged) return alert(`请先回到「一键迁移」登录${meta.sourceName}账号`);

  setBusy(true);
  try {
    appendLog(`开始本地备份（${meta.sourceName}，模式=${mode}）...`);
    const res = await window.bridge.startExport({
      exportDir: state.backupDir,
      direction: state.direction,
      mode,
      autoConvertHeic: $('optAutoHeic').checked
    });
    const s = res.summary;
    appendLog(`本地备份完成：累计 ${s.totalDone}/${s.totalInCloud} 条，本次图片 ${s.imgOk} 张（HEIC 转换 ${s.heicConverted} 张），失败 ${s.thisRunFail} 条。`);
    setProgress({ stage: `本地备份完成（${s.totalDone}/${s.totalInCloud} 条）`, current: 100, total: 100 });
    alert(`本地备份完成！已保存至：\n${state.backupDir}`);
  } catch (e) {
    appendLog(`本地备份失败：${e.message || e}`);
    alert(`本地备份失败：${e.message || e}`);
  } finally {
    setBusy(false);
  }
}

$('btnBackupAll').addEventListener('click', () => runBackupExport('all'));
$('btnBackupPatch').addEventListener('click', () => runBackupExport('patch'));
$('btnImportFromBackup').addEventListener('click', () => {
  if (!state.backupDir) return alert('请先选择包含本地备份的文件夹');
  prepareAndOpenModal({ forceRefetch: false, specificDir: state.backupDir });
});

/* Privacy Wipe */
async function triggerPrivacyWipe() {
  const customDirs = [state.customWorkDir, state.backupDir].filter(Boolean);
  const targetDir = state.customWorkDir || state.backupDir || '';
  const deleteLocal = targetDir
    ? confirm(`将销毁华为与 OPPO 本地内存会话与自动临时工作区。\n\n是否同时永久删除本地目录？\n${targetDir}\n\n（点「确定」= 一并彻底删除；点「取消」= 仅清空登录会话与临时区）`)
    : false;
  if (!targetDir && !confirm('确定清空华为与 OPPO 内存登录会话及全部临时数据吗？\n\n提示：如需立即撤销云端会话，建议先在华为/OPPO 官网页面手动点击「退出登录」。')) {
    return;
  }

  setBusy(true);
  try {
    const res = await window.bridge.wipePrivacy({ exportDir: targetDir, deleteExportDir: deleteLocal });
    state.fetchedReadyByDir = {};
    state.analysis = null;
    state.conflicts = [];
    state.groupOverrides = {};
    state.activeWorkDir = '';
    $('resultCard').hidden = true;
    appendLog(`隐私数据已清理：内存会话与临时工作区已销毁${res.deletedDir ? `，本地目录 ${targetDir} 已永久删除` : ''}。`);
    alert(res.deletedDir
      ? '已完成隐私清理：登录会话、临时工作区与本地备份目录均已清除！\n\n（如尚未在官方网页点退出，建议顺手在华为/OPPO 官网退出登录）'
      : '已清空双端内存会话与临时工作区！'
    );
  } catch (e) {
    appendLog(`隐私清理失败：${e.message || e}`);
    alert(`清理失败：${e.message || e}`);
  } finally {
    setBusy(false);
  }
}

$('btnWipePrivacy').addEventListener('click', triggerPrivacyWipe);
$('btnResultWipe').addEventListener('click', triggerPrivacyWipe);

/* Audit Report & Logs */
document.querySelectorAll('[data-audit-filter]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.auditFilter = btn.dataset.auditFilter;
    document.querySelectorAll('[data-audit-filter]').forEach(b => b.classList.toggle('active', b === btn));
    renderAuditReport(state.lastAuditReport);
  });
});

$('btnOpenAuditMd').addEventListener('click', () => {
  if (state.lastAuditReport?.mdPath) window.bridge.openFile(state.lastAuditReport.mdPath);
});

$('btnOpenExportFromAudit').addEventListener('click', () => {
  if (state.activeWorkDir) window.bridge.openFolder(state.activeWorkDir);
});

$('btnCopyLogs').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(logBox.textContent || '');
    const btn = $('btnCopyLogs');
    const orig = btn.textContent;
    btn.textContent = '已复制';
    setTimeout(() => { btn.textContent = orig; }, 1200);
  } catch {}
});

$('btnClearLogs').addEventListener('click', () => { logBox.textContent = ''; });
$('btnPause').addEventListener('click', async () => { await window.bridge.cancelTask(); });

/* IPC Listeners */
window.bridge.onProgress((p) => {
  if (p.log) appendLog(p.log);
  const stats = [];
  if (typeof p.okCount === 'number') stats.push(`成功 ${p.okCount}`);
  if (typeof p.imgOk === 'number') stats.push(`图片 ${p.imgOk}`);
  if (typeof p.heicConverted === 'number' && p.heicConverted > 0) stats.push(`HEIC转JPG ${p.heicConverted}`);
  if (typeof p.failCount === 'number' && p.failCount > 0) stats.push(`失败 ${p.failCount}`);
  setProgress({ stage: p.stage, current: p.current, total: p.total, statsText: stats.join(' · ') });
});

window.bridge.onLoginUpdate(({ platform, ...st }) => {
  updateLoginUI(platform, st);
});

/* Init */
try {
  applyTheme(localStorage.getItem('migrator_theme') || 'auto');
} catch {
  applyTheme('auto');
}
applyDirectionUI('hw2oppo');
appendLog('已就绪：登录华为与 OPPO 账号后，点击「开始一键迁移」即可自动完成双向迁移。');
