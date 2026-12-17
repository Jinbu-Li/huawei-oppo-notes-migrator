const $ = (id) => document.getElementById(id);

const VIEW_TITLES = {
  step1: '第 1 步 · 登录双端账号',
  step2: '第 2 步 · 选择中转目录与偏好',
  step3: '第 3 步 · 导出笔记与体检',
  step4: '第 4 步 · 全类型代表试迁与确认',
  step5: '第 5 步 · 全量迁移与清理隐私',
  audit: '审查报告',
  logs: '运行日志'
};

const state = {
  view: 'step1',
  theme: 'auto', // 'auto' | 'light' | 'dark'
  direction: 'hw2oppo', // 'hw2oppo' | 'oppo2hw'
  exportDir: '',
  hwLoggedIn: false,
  hwHasUserId: false,
  oppoLoggedIn: false,
  busy: false,
  analysis: null,
  conflicts: [],
  groupOverrides: {},
  testCompleted: false,
  fullCompleted: false,
  lastAuditReport: null,
  auditFilter: 'all'
};

function dirMeta() {
  if (state.direction === 'oppo2hw') {
    return {
      srcKey: 'oppo',
      dstKey: 'huawei',
      srcName: 'OPPO 便签',
      dstName: '华为备忘录',
      srcShort: 'OPPO',
      dstShort: '华为',
      defaultSuffix: '（OPPO迁移）'
    };
  }
  return {
    srcKey: 'huawei',
    dstKey: 'oppo',
    srcName: '华为备忘录',
    dstName: 'OPPO 便签',
    srcShort: '华为',
    dstShort: 'OPPO',
    defaultSuffix: '（华为迁移）'
  };
}

function escHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function setStepDone(num, done) {
  const dot = $(`step-dot-${num}`);
  if (!dot) return;
  dot.classList.toggle('done', Boolean(done));
  dot.textContent = done ? '✓' : String(num);
}

function updateWizardIndicators() {
  const m = dirMeta();

  // Step 1: Dual login status
  const loginCount = (state.hwLoggedIn ? 1 : 0) + (state.oppoLoggedIn ? 1 : 0);
  const bothReady = state.hwLoggedIn && state.oppoLoggedIn;
  setStepDone(1, bothReady);
  const b1 = $('nav-badge-step1');
  b1.textContent = bothReady ? '就绪' : `${loginCount}/2`;
  b1.className = `nav-badge ${bothReady ? '' : ''}`;

  const bar1 = $('step1-status-bar');
  const txt1 = $('step1-status-text');
  if (bothReady) {
    bar1.className = 'readiness-bar ready';
    txt1.textContent = state.hwHasUserId
      ? '✅ 华为与 OPPO 双账号均已就绪，可以点击右下角「下一步：选择中转目录」继续！'
      : '✅ 双账号已登录（华为图片权限正在自动激活中），可以点击右下角「下一步」继续。';
  } else {
    bar1.className = 'readiness-bar';
    const parts = [
      state.hwLoggedIn ? '✅ 华为已登录' : '⏳ 等待登录华为云空间',
      state.oppoLoggedIn ? '✅ OPPO 已登录' : '⏳ 等待登录 OPPO 便签'
    ];
    txt1.textContent = parts.join('　·　');
  }

  // Step 2: Export dir chosen
  const hasDir = Boolean(state.exportDir);
  setStepDone(2, hasDir);
  const b2 = $('nav-badge-step2');
  b2.style.display = hasDir ? 'inline-block' : 'none';
  b2.textContent = hasDir ? '已选' : '';

  // Step 3: Exported & analyzed
  const hasAnalysis = Boolean(state.analysis && state.analysis.totalNotes > 0);
  setStepDone(3, hasAnalysis);
  const b3 = $('nav-badge-step3');
  if (hasAnalysis) {
    b3.style.display = 'inline-block';
    b3.textContent = `${state.analysis.totalNotes}条`;
    b3.className = `nav-badge ${state.conflicts.length ? 'warn' : ''}`;
  } else {
    b3.style.display = 'none';
  }

  // Step 4: Test confirmed
  const testConfirmed = Boolean(state.testCompleted && $('chk-test-confirmed').checked);
  setStepDone(4, testConfirmed);
  const b4 = $('nav-badge-step4');
  if (testConfirmed) {
    b4.style.display = 'inline-block';
    b4.textContent = '已确认';
    b4.className = 'nav-badge';
  } else if (state.testCompleted) {
    b4.style.display = 'inline-block';
    b4.textContent = '待核对';
    b4.className = 'nav-badge warn';
  } else if (state.analysis?.representativeSamples?.length) {
    b4.style.display = 'inline-block';
    b4.textContent = `${state.analysis.representativeSamples.length}样本`;
    b4.className = 'nav-badge';
  } else {
    b4.style.display = 'none';
  }

  // Step 5: Full migration completed + live summary
  setStepDone(5, state.fullCompleted);
  const b5 = $('nav-badge-step5');
  b5.style.display = state.fullCompleted ? 'inline-block' : 'none';
  b5.textContent = state.fullCompleted ? '完成' : '';

  $('sum-direction').textContent = `${m.srcName} → ${m.dstName}`;
  $('sum-dir').textContent = state.exportDir || '尚未选择（请回第 2 步选择）';
  $('sum-notes').textContent = state.analysis ? `${state.analysis.totalNotes} 条（${state.analysis.localFolders.length} 个分组）` : '尚未导出或扫描';
  const strat = getConflictStrategy();
  const sfx = $('conflict-suffix').value.trim() || m.defaultSuffix;
  $('sum-conflict').textContent = state.conflicts.length
    ? (strat === 'merge' ? `发现 ${state.conflicts.length} 个冲突 · 合并到现有同名分组` : `发现 ${state.conflicts.length} 个冲突 · 加后缀「${sfx}」新建`)
    : (strat === 'merge' ? '无冲突（策略：合并同名分组）' : `无冲突（策略：加后缀「${sfx}」）`);
}

function switchView(name) {
  if (!VIEW_TITLES[name]) return;
  state.view = name;
  $('view-title').textContent = VIEW_TITLES[name];
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === name);
  });
  document.querySelectorAll('.view').forEach(v => {
    v.classList.toggle('active', v.id === `view-${name}`);
  });
  if (name === 'logs') {
    $('nav-dot-logs').style.display = 'none';
    const box = $('log-box');
    box.scrollTop = box.scrollHeight;
  }
  updateWizardIndicators();
}

function applyTheme(mode) {
  state.theme = mode;
  const root = document.documentElement;
  if (mode === 'auto') {
    delete root.dataset.theme;
    $('theme-label').textContent = '自动';
  } else if (mode === 'light') {
    root.dataset.theme = 'light';
    $('theme-label').textContent = '浅色';
  } else {
    root.dataset.theme = 'dark';
    $('theme-label').textContent = '深色';
  }
}

function appendLog(msg) {
  const box = $('log-box');
  const now = new Date();
  const ts = [now.getHours(), now.getMinutes(), now.getSeconds()].map(n => String(n).padStart(2, '0')).join(':');
  box.textContent += `[${ts}] ${msg}\n`;
  box.scrollTop = box.scrollHeight;
  if (state.view !== 'logs') $('nav-dot-logs').style.display = 'inline-block';
}

function setBusy(busy) {
  state.busy = busy;
  const ids = [
    'dir-hw2oppo', 'dir-oppo2hw',
    'btn-choose-dir', 'btn-exp-test', 'btn-exp-all', 'btn-exp-patch',
    'btn-scan', 'btn-imp-test', 'btn-imp-all', 'btn-oneclick',
    'btn-wipe', 'btn-wipe-step5',
    'btn-hw-logout', 'btn-oppo-logout', 'btn-del-test-group'
  ];
  for (const id of ids) {
    const el = $(id);
    if (el) el.disabled = busy;
  }
  $('btn-confirm-go').disabled = busy || !$('chk-test-confirmed').checked;
  $('btn-cancel').style.display = busy ? 'inline-flex' : 'none';
}

function applyDirectionUI(dir, silent = false) {
  if (state.busy) return;
  const prevSuffix = dirMeta().defaultSuffix;
  state.direction = dir;
  const m = dirMeta();

  $('dir-hw2oppo').classList.toggle('active', dir === 'hw2oppo');
  $('dir-hw2oppo').setAttribute('aria-selected', String(dir === 'hw2oppo'));
  $('dir-oppo2hw').classList.toggle('active', dir === 'oppo2hw');
  $('dir-oppo2hw').setAttribute('aria-selected', String(dir === 'oppo2hw'));
  $('dir-tip').textContent = `当前方向：从${m.srcName}导出并迁入${m.dstName}。点击下方按钮拉起官方网页扫码登录，所有登录态仅保存在内存中，关闭程序即清空。`;

  const hwRole = $('hw-role-badge');
  const oppoRole = $('oppo-role-badge');
  hwRole.textContent = dir === 'hw2oppo' ? '来源' : '目标';
  hwRole.className = `role-tag ${dir === 'hw2oppo' ? 'role-src' : 'role-dst'}`;
  oppoRole.textContent = dir === 'hw2oppo' ? '目标' : '来源';
  oppoRole.className = `role-tag ${dir === 'hw2oppo' ? 'role-dst' : 'role-src'}`;

  $('step3-title').textContent = `导出${m.srcName}到本地，并自动体检`;
  $('lbl-step1').textContent = `导出${m.srcName}到本地`;
  $('btn-exp-all').textContent = `开始导出全部${m.srcShort}`;
  $('sample-title').textContent = `全类型代表样本试迁（写入${m.dstShort}「迁移测试」分组）`;
  $('confirm-chk-text').textContent = `我已在${m.dstName}网页/手机端检查上述全部类型样本（原生待办可勾选、大标题、空行与高清图片正常），确认进入全量迁移`;
  $('step5-title').textContent = `开始全量迁入${m.dstShort}，并在完成后清理隐私`;
  $('lbl-step3').textContent = `正式全量迁入${m.dstShort}（含全部分组）`;
  $('btn-imp-all').textContent = `开始全量迁入${m.dstShort}`;

  const sufInput = $('conflict-suffix');
  if (!sufInput.value.trim() || sufInput.value.trim() === prevSuffix) {
    sufInput.value = m.defaultSuffix;
  }

  state.conflicts = [];
  state.groupOverrides = {};
  state.testCompleted = false;
  state.fullCompleted = false;
  $('chk-test-confirmed').checked = false;
  $('btn-confirm-go').disabled = true;

  updateWizardIndicators();
  if (!silent) {
    appendLog(`🔀 已切换迁移方向为：${m.srcName} → ${m.dstName}`);
    if (state.exportDir) {
      window.bridge.hasLocalExport(state.exportDir).then((has) => {
        if (has) runPreflightScan();
      });
    }
  }
}

function getConflictStrategy() {
  const checked = document.querySelector('input[name="conflict-strategy"]:checked');
  return checked ? checked.value : 'suffix';
}

function getOptions() {
  const m = dirMeta();
  const overrides = {};
  for (const [folder, cfg] of Object.entries(state.groupOverrides)) {
    if (cfg.action === 'merge') overrides[folder] = { action: 'merge' };
    else if (cfg.action === 'rename' && cfg.targetName?.trim()) {
      overrides[folder] = { action: 'rename', targetName: cfg.targetName.trim() };
    }
  }
  return {
    autoConvertHeic: $('opt-heic').checked,
    preferOriginal: $('opt-orig').checked,
    nativeTodos: $('opt-todo').checked,
    fixTodos: $('opt-todo').checked,
    appendTime: $('opt-time').checked,
    groupConflictStrategy: getConflictStrategy(),
    groupConflictSuffix: $('conflict-suffix').value.trim() || m.defaultSuffix,
    groupOverrides: overrides
  };
}

function isPlatformLoggedIn(platformKey) {
  return platformKey === 'huawei' ? state.hwLoggedIn : state.oppoLoggedIn;
}

function updateLoginUI(platform, st) {
  if (platform === 'huawei') {
    state.hwLoggedIn = Boolean(st?.loggedIn);
    state.hwHasUserId = Boolean(st?.hasUserId);
    const pill = $('hw-pill');
    const info = $('hw-info');
    const sDot = $('side-dot-hw');
    const sTxt = $('side-txt-hw');
    if (st?.loggedIn) {
      const ok = Boolean(st.hasUserId);
      pill.className = `status-tag ${ok ? 'tag-ok' : 'tag-warn'}`;
      pill.innerHTML = `<span class="dot ${ok ? 'dot-ok' : 'dot-warn'}"></span>${ok ? '已就绪' : '激活中'}`;
      info.textContent = `已检测到 ${st.noteCount} 条华为备忘录、${st.folderCount} 个分组。${st.hint ? '\n⚠️ ' + st.hint : ''}`;
      sDot.className = `dot ${ok ? 'dot-ok' : 'dot-warn'}`;
      sTxt.textContent = `${st.noteCount} 条`;
    } else {
      pill.className = 'status-tag tag-idle';
      pill.innerHTML = '<span class="dot dot-idle"></span>未登录';
      info.textContent = '点击右侧拉起官方网页扫码登录；就绪后会自动关闭登录窗（手动关闭也不会掉登录）。';
      sDot.className = 'dot dot-idle';
      sTxt.textContent = '未登录';
    }
  } else {
    state.oppoLoggedIn = Boolean(st?.loggedIn);
    const pill = $('oppo-pill');
    const info = $('oppo-info');
    const sDot = $('side-dot-oppo');
    const sTxt = $('side-txt-oppo');
    if (st?.loggedIn) {
      pill.className = 'status-tag tag-ok';
      pill.innerHTML = '<span class="dot dot-ok"></span>已就绪';
      info.textContent = `已检测到 ${st.noteCount ?? 0} 条 OPPO 便签、${st.groupCount} 个自定义分组，随时可读写。`;
      sDot.className = 'dot dot-ok';
      sTxt.textContent = `${st.noteCount ?? 0} 条`;
    } else if (st?.hint) {
      pill.className = 'status-tag tag-warn';
      pill.innerHTML = '<span class="dot dot-warn"></span>请点进「便签」';
      info.textContent = `⚠️ ${st.hint}`;
      sDot.className = 'dot dot-warn';
      sTxt.textContent = '待进便签';
    } else {
      pill.className = 'status-tag tag-idle';
      pill.innerHTML = '<span class="dot dot-idle"></span>未登录';
      info.textContent = '点击右侧拉起官方网页扫码登录并进入「便签」页；就绪后会自动关闭登录窗。';
      sDot.className = 'dot dot-idle';
      sTxt.textContent = '未登录';
    }
  }
  updateWizardIndicators();
}

function requireDir() {
  if (!state.exportDir) {
    appendLog('⚠️ 请先在第 2 步选择一个本地中转文件夹（例如 桌面新建文件夹 或 C:\\notes-export）。');
    switchView('step2');
    return false;
  }
  return true;
}

function renderTypeChips(analysis) {
  const wrap = $('type-chips');
  wrap.innerHTML = '';
  const warnKeys = new Set(['graffiti', 'non_image_att', 'special_format']);
  for (const c of analysis.categories) {
    const div = document.createElement('div');
    const cls = c.count === 0 ? 'type-chip' : (warnKeys.has(c.key) ? 'type-chip warn' : 'type-chip active');
    div.className = cls;
    div.title = c.desc;
    div.innerHTML = `${escHtml(c.label)}<span class="cnt">${c.count}</span>`;
    wrap.appendChild(div);
  }
}

function renderConflicts(conflicts, targetChecked) {
  const m = dirMeta();
  const wrap = $('conflict-list');
  wrap.innerHTML = '';
  if (!targetChecked) {
    wrap.innerHTML = `<div class="conflict-info">登录${escHtml(m.dstShort)}账号后再次点「重新扫描」，即可自动比对${escHtml(m.dstShort)}现有分组。</div>`;
    return;
  }
  if (!conflicts || !conflicts.length) {
    wrap.innerHTML = `<div class="conflict-ok">✅ 未检测到同名分组冲突，所有${escHtml(m.srcShort)}分组均可在${escHtml(m.dstShort)}中直接按原名创建。</div>`;
    return;
  }

  const suffix = $('conflict-suffix').value.trim() || m.defaultSuffix;
  const globalStrategy = getConflictStrategy();

  for (const cf of conflicts) {
    const ov = state.groupOverrides[cf.folderName] || { action: 'default', targetName: `${cf.folderName}${suffix}` };
    const row = document.createElement('div');
    row.className = 'conflict-row';

    const left = document.createElement('div');
    const defaultTarget = globalStrategy === 'merge' ? `合并到「${cf.folderName}」` : `新建「${cf.folderName}${suffix}」`;
    left.innerHTML = `<span class="tag tag-amber">同名冲突</span> <strong>${escHtml(cf.folderName)}</strong>（${escHtml(m.srcShort)} ${cf.localCount} 条，${escHtml(m.dstShort)}已有同名分组）`;

    const right = document.createElement('div');
    right.className = 'row-actions';

    const sel = document.createElement('select');
    sel.innerHTML = `
      <option value="default">跟随全局（${escHtml(defaultTarget)}）</option>
      <option value="merge">强制合并到现有「${escHtml(cf.folderName)}」</option>
      <option value="rename">单独重命名...</option>
    `;
    sel.value = ov.action || 'default';

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.placeholder = '输入新分组名';
    inp.value = ov.targetName || `${cf.folderName}${suffix}`;
    inp.style.display = sel.value === 'rename' ? 'inline-block' : 'none';

    sel.onchange = () => {
      inp.style.display = sel.value === 'rename' ? 'inline-block' : 'none';
      state.groupOverrides[cf.folderName] = { action: sel.value, targetName: inp.value };
    };
    inp.oninput = () => {
      state.groupOverrides[cf.folderName] = { action: 'rename', targetName: inp.value };
    };

    right.appendChild(sel);
    right.appendChild(inp);
    row.appendChild(left);
    row.appendChild(right);
    wrap.appendChild(row);
  }
}

function renderSampleResults(testResults, isPreviewOnly = false) {
  const block = $('sample-block');
  const empty = $('sample-empty');
  const wrap = $('sample-table-wrap');
  if (!testResults || !testResults.length) {
    block.style.display = 'none';
    empty.style.display = 'block';
    return;
  }
  block.style.display = 'block';
  empty.style.display = 'none';
  const rows = testResults.map(r => {
    const tags = (r.matchedTypes || []).map(t => `<span class="tag tag-blue">${escHtml(t)}</span>`).join('');
    let statusHtml = '<span class="tag tag-amber">待试迁</span>';
    if (!isPreviewOnly) {
      statusHtml = r.ok
        ? '<span class="tag tag-green">已迁入「迁移测试」</span>'
        : `<span class="tag tag-red">失败：${escHtml(r.error || '')}</span>`;
    }
    const detail = `图 ${r.images ?? r.meta?.imgCount ?? 0} 张 · 待办 ${r.todoCount ?? r.meta?.todoCount ?? 0} 项${r.warnings?.length ? ' · ' + r.warnings[0] : ''}`;
    return `<tr>
      <td>${tags}</td>
      <td>${escHtml(r.folderName || '默认')}</td>
      <td>${escHtml(r.title || '无标题')}</td>
      <td>${escHtml(detail)}</td>
      <td>${statusHtml}</td>
    </tr>`;
  }).join('');

  wrap.innerHTML = `<table class="data-table">
    <thead><tr><th>覆盖笔记类型</th><th>原分组</th><th>代表样本标题</th><th>内容特征</th><th>试迁状态</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function renderAuditTable() {
  const report = state.lastAuditReport;
  const wrap = $('audit-table-wrap');
  if (!report) return;

  const allItems = report.items || [];
  const filtered = state.auditFilter === 'all'
    ? allItems
    : allItems.filter(it => it.severity === state.auditFilter);

  if (!allItems.length) {
    wrap.innerHTML = '<div class="conflict-ok">🎉 太棒了！全部笔记均 100% 完整无损迁移，没有任何失败或格式降级项。</div>';
    return;
  }
  if (!filtered.length) {
    wrap.innerHTML = '<div class="conflict-info">当前筛选条件下无记录。</div>';
    return;
  }

  const rows = filtered.map(it => {
    const lv = it.severity === 'error'
      ? '<span class="tag tag-red">失败/缺失</span>'
      : '<span class="tag tag-amber">降级/提醒</span>';
    const cats = (it.categories || []).map(c => `<span class="tag ${it.severity === 'error' ? 'tag-red' : 'tag-amber'}">${escHtml(c)}</span>`).join('');
    return `<tr>
      <td>${lv}</td>
      <td>${escHtml(it.folder)}</td>
      <td>${escHtml(it.title)}</td>
      <td>${cats}</td>
      <td>${escHtml((it.details || []).join('；'))}</td>
    </tr>`;
  }).join('');

  wrap.innerHTML = `<table class="data-table">
    <thead><tr><th style="width:82px;">级别</th><th style="width:100px;">原分组</th><th style="width:180px;">笔记标题</th><th style="width:140px;">问题分类</th><th>详细说明</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function renderAuditReport(report) {
  const card = $('audit-card');
  const empty = $('audit-empty');
  const badge = $('nav-badge-audit');
  const callout = $('step5-audit-callout');
  if (!report) {
    card.style.display = 'none';
    empty.style.display = 'block';
    badge.style.display = 'none';
    callout.style.display = 'none';
    return;
  }
  state.lastAuditReport = report;
  card.style.display = 'block';
  empty.style.display = 'none';

  badge.textContent = String(report.issueNoteCount);
  badge.className = `nav-badge ${report.errorCount ? 'err' : (report.warningCount ? 'warn' : '')}`;
  badge.style.display = 'inline-block';

  $('step5-audit-text').textContent = `📋 审查报告已生成：共 ${report.totalNotes} 条，完全无损 ${report.perfectCount} 条，不兼容/降级/异常 ${report.issueNoteCount} 条。`;
  callout.style.display = 'flex';

  $('audit-stats').innerHTML = `
    <span class="stat-pill">${escHtml(report.directionLabel || '迁移报告')} · 共 ${report.totalNotes} 条</span>
    <span class="stat-pill ok">完全无损 ${report.perfectCount} 条</span>
    <span class="stat-pill ${report.errorCount ? 'err' : 'ok'}">失败 / 缺失 ${report.errorCount} 条</span>
    <span class="stat-pill ${report.warningCount ? 'warn' : 'ok'}">格式降级 / 需注意 ${report.warningCount} 条</span>
  `;

  renderAuditTable();
}

async function runPreflightScan() {
  if (!requireDir()) return null;
  const m = dirMeta();
  try {
    let analysis;
    let conflicts = [];
    let targetChecked = false;
    if (isPlatformLoggedIn(m.dstKey)) {
      const res = await window.bridge.checkGroupConflicts({ exportDir: state.exportDir, direction: state.direction });
      analysis = res.analysis;
      conflicts = res.conflicts || [];
      targetChecked = true;
    } else {
      analysis = await window.bridge.analyzeExport(state.exportDir);
    }

    if (analysis?.sourcePlatform && analysis.sourcePlatform !== m.srcKey) {
      const srcLabel = analysis.sourcePlatform === 'oppo' ? 'OPPO 便签' : '华为备忘录';
      appendLog(`⚠️ 检测到本地目录存的是「${srcLabel}」的导出数据，与当前方向（${m.srcName} → ${m.dstName}）不一致！`);
    }

    state.analysis = analysis;
    state.conflicts = conflicts;
    $('preflight-empty').style.display = 'none';
    $('preflight-card').style.display = 'block';

    const coveredCount = analysis.categories.filter(c => c.count > 0).length;
    const prePill = $('preflight-summary');
    prePill.className = 'status-tag tag-ok';
    prePill.textContent = `${analysis.sourcePlatform === 'oppo' ? 'OPPO' : '华为'} · ${analysis.totalNotes} 条 · ${coveredCount} 种类型`;

    renderTypeChips(analysis);
    renderConflicts(conflicts, targetChecked);
    renderSampleResults(analysis.representativeSamples, true);
    $('chk-test-confirmed').checked = false;
    $('btn-confirm-go').disabled = true;
    state.testCompleted = false;

    const cfMsg = targetChecked && conflicts.length ? `，发现 ${conflicts.length} 个同名分组冲突` : '';
    appendLog(`🔍 体检完成：共 ${analysis.totalNotes} 条笔记，检出 ${coveredCount} 种形态，已挑选 ${analysis.representativeSamples.length} 条全覆盖代表样本${cfMsg}。`);
    updateWizardIndicators();
    return analysis;
  } catch (e) {
    appendLog(`⚠️ 扫描失败：${e.message || e}`);
    return null;
  }
}

window.bridge.onLoginUpdate(({ platform, status }) => updateLoginUI(platform, status));

window.bridge.onProgress((p) => {
  if (p.log) appendLog(p.log);
  if (p.stage) $('prog-stage').textContent = p.stage;
  if (typeof p.total === 'number' && p.total > 0) {
    const pct = Math.min(100, Math.round((p.current / p.total) * 100));
    $('prog-bar').style.width = `${pct}%`;
    $('prog-pct').textContent = `${pct}%`;
  }
  if (p.phase === 'export' && p.okCount !== undefined) {
    $('prog-stats').textContent = `导出 ${p.okCount} 条 · 图 ${p.imgOk}（HEIC转JPG ${p.heicConverted}）· 失败 ${p.failCount}`;
  } else if (p.phase === 'import' && p.okCount !== undefined) {
    $('prog-stats').textContent = `迁入 ${p.okCount} 条 · 上传图 ${p.imgOk}（失败 ${p.imgFail}）· 笔记失败 ${p.failCount}`;
  }
});

// Sidebar navigation & theme switcher
document.querySelectorAll('.nav-item').forEach(btn => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

$('btn-theme').onclick = () => {
  const order = ['auto', 'light', 'dark'];
  applyTheme(order[(order.indexOf(state.theme) + 1) % order.length]);
};

// Wizard Prev / Next navigation buttons
$('btn-step1-next').onclick = () => {
  if (!state.hwLoggedIn || !state.oppoLoggedIn) {
    const ok = confirm('当前尚未完成双端账号登录，建议先在当前页登录华为和 OPPO 账号。\n\n点「确定」= 先跳到第 2 步\n点「取消」= 留在第 1 步完成登录');
    if (!ok) return;
  }
  switchView('step2');
};
$('btn-step2-prev').onclick = () => switchView('step1');
$('btn-step2-next').onclick = async () => {
  if (!state.exportDir) {
    await chooseDirectoryFlow();
    if (!state.exportDir) return;
  }
  switchView('step3');
};
$('btn-step2-jump3').onclick = () => switchView('step3');
$('btn-step3-prev').onclick = () => switchView('step2');
$('btn-step3-next').onclick = () => switchView('step4');
$('btn-step4-prev').onclick = () => switchView('step3');
$('btn-step4-skip').onclick = () => switchView('step5');
$('btn-confirm-go').onclick = () => switchView('step5');
$('btn-step5-prev').onclick = () => switchView('step4');
$('btn-step5-open-audit').onclick = () => switchView('audit');

// Audit filter switcher
document.querySelectorAll('#audit-filter-seg .seg-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    state.auditFilter = btn.dataset.filter;
    document.querySelectorAll('#audit-filter-seg .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
    renderAuditTable();
  });
});

$('dir-hw2oppo').onclick = () => applyDirectionUI('hw2oppo');
$('dir-oppo2hw').onclick = () => applyDirectionUI('oppo2hw');

document.querySelectorAll('input[name="conflict-strategy"]').forEach(el => {
  el.addEventListener('change', () => {
    renderConflicts(state.conflicts, isPlatformLoggedIn(dirMeta().dstKey));
    updateWizardIndicators();
  });
});
$('conflict-suffix').addEventListener('input', () => {
  renderConflicts(state.conflicts, isPlatformLoggedIn(dirMeta().dstKey));
  updateWizardIndicators();
});
$('chk-test-confirmed').addEventListener('change', () => {
  $('btn-confirm-go').disabled = state.busy || !$('chk-test-confirmed').checked;
  updateWizardIndicators();
});

$('btn-hw-login').onclick = async () => {
  appendLog('正在打开华为云空间官方登录窗口...');
  await window.bridge.openLogin({ platform: 'huawei', autoCloseOnReady: true });
};
$('btn-reopen-hw').onclick = async () => {
  appendLog('正在打开华为云空间窗口（供手动退出官方账号）...');
  await window.bridge.openLogin({ platform: 'huawei', autoCloseOnReady: false });
};
$('btn-hw-check').onclick = async () => {
  const st = await window.bridge.checkLogin('huawei');
  appendLog(st.loggedIn ? `✅ 华为已登录：${st.noteCount} 条备忘录，${st.folderCount} 个分组` : `未检测到华为登录：${st.reason || ''}`);
};
$('btn-hw-logout').onclick = async () => {
  await window.bridge.logout('huawei');
  appendLog('已退出华为本地内存会话。');
};

$('btn-oppo-login').onclick = async () => {
  appendLog('正在打开 OPPO 欢太云官方登录窗口...');
  await window.bridge.openLogin({ platform: 'oppo', autoCloseOnReady: true });
};
$('btn-reopen-oppo').onclick = async () => {
  appendLog('正在打开 OPPO 欢太云窗口（供手动退出官方账号）...');
  await window.bridge.openLogin({ platform: 'oppo', autoCloseOnReady: false });
};
$('btn-oppo-check').onclick = async () => {
  const st = await window.bridge.checkLogin('oppo');
  appendLog(st.loggedIn ? `✅ OPPO 已登录：${st.noteCount ?? 0} 条便签，${st.groupCount} 个自定义分组` : `未检测到 OPPO 登录：${st.reason || ''}`);
};
$('btn-oppo-logout').onclick = async () => {
  await window.bridge.logout('oppo');
  appendLog('已退出 OPPO 本地内存会话。');
};

async function chooseDirectoryFlow() {
  const d = await window.bridge.chooseExportDir();
  if (!d) return;
  state.exportDir = d;
  $('export-dir').value = d;
  $('step2-existing-callout').style.display = 'none';
  appendLog(`已选择本地中转目录：${d}`);
  const hasExisting = await window.bridge.hasLocalExport(d);
  if (hasExisting) {
    appendLog('📂 检测到该目录已有导出的本地笔记，正在自动扫描类型与分组...');
    const analysis = await runPreflightScan();
    if (analysis) {
      $('step2-existing-text').textContent = `📂 检测到该目录已有 ${analysis.totalNotes} 条已导出笔记（来源：${analysis.sourcePlatform === 'oppo' ? 'OPPO' : '华为'}），已自动完成体检，可直接跳到第 3/4 步。`;
      $('step2-existing-callout').style.display = 'flex';
      if (analysis.sourcePlatform && analysis.sourcePlatform !== dirMeta().srcKey) {
        const expectedDir = analysis.sourcePlatform === 'oppo' ? 'oppo2hw' : 'hw2oppo';
        if (confirm(`检测到该目录存的是「${analysis.sourcePlatform === 'oppo' ? 'OPPO 便签' : '华为备忘录'}」的导出数据，是否自动切换迁移方向为「${expectedDir === 'oppo2hw' ? 'OPPO 便签 → 华为备忘录' : '华为备忘录 → OPPO 便签'}」？`)) {
          applyDirectionUI(expectedDir, true);
          await runPreflightScan();
        }
      }
    }
  }
  updateWizardIndicators();
}

$('btn-choose-dir').onclick = chooseDirectoryFlow;
$('btn-open-dir').onclick = async () => {
  if (!requireDir()) return;
  await window.bridge.openFolder(state.exportDir);
};

async function runExport(mode) {
  if (!requireDir()) return;
  const m = dirMeta();
  if (!isPlatformLoggedIn(m.srcKey)) {
    const st = await window.bridge.checkLogin(m.srcKey);
    if (!st.loggedIn) { appendLog(`⚠️ 请先在第 1 步登录${m.srcName}账号。`); switchView('step1'); return; }
  }
  setBusy(true);
  $('prog-bar').style.width = '0%'; $('prog-pct').textContent = '0%';
  try {
    const res = await window.bridge.startExport({
      exportDir: state.exportDir,
      direction: state.direction,
      mode,
      autoConvertHeic: $('opt-heic').checked
    });
    const s = res.summary;
    $('prog-bar').style.width = '100%'; $('prog-pct').textContent = '100%';
    $('prog-stage').textContent = `✅ ${m.srcName}导出完成（${s.totalDone}/${s.totalInCloud}），请核对下方体检与同名分组策略后点「下一步」`;
    appendLog(`✅ ${m.srcName}导出完成：本次成功 ${s.thisRunOk} 条，图片 ${s.imgOk} 张（HEIC转JPG ${s.heicConverted} 张），失败 ${s.thisRunFail} 条。`);
    await runPreflightScan();
  } catch (e) {
    appendLog(`❌ 导出出错：${e.message || e}`);
  } finally {
    setBusy(false);
  }
}

async function runImport(testMode) {
  if (!requireDir()) return;
  const m = dirMeta();
  if (!isPlatformLoggedIn(m.dstKey)) {
    const st = await window.bridge.checkLogin(m.dstKey);
    if (!st.loggedIn) { appendLog(`⚠️ 请先在第 1 步登录${m.dstName}账号。`); switchView('step1'); return; }
  }

  if (state.analysis?.sourcePlatform && state.analysis.sourcePlatform !== m.srcKey) {
    const okMismatch = confirm(`⚠️ 警告：当前本地导出目录来自「${state.analysis.sourcePlatform === 'oppo' ? 'OPPO' : '华为'}」，而你要迁入的目标也是「${m.dstShort}」，这会导致把同一平台的笔记重复导回原账号！\n\n确认仍要继续吗？`);
    if (!okMismatch) return;
  }

  if (!testMode && !($('chk-test-confirmed').checked && state.testCompleted)) {
    const ok = confirm(`你尚未在第 4 步完成全类型代表试迁与确认。\n\n点「确定」= 跳过试迁确认，直接开始全量迁移\n点「取消」= 返回第 4 步先试迁核对`);
    if (!ok) { switchView('step4'); return; }
  }

  setBusy(true);
  $('prog-bar').style.width = '0%'; $('prog-pct').textContent = '0%';
  try {
    if (!state.analysis) await runPreflightScan();
    const res = await window.bridge.startImport({
      exportDir: state.exportDir,
      direction: state.direction,
      testMode,
      options: getOptions()
    });
    const s = res.summary;
    $('prog-bar').style.width = '100%'; $('prog-pct').textContent = '100%';
    if (testMode) {
      state.testCompleted = true;
      $('prog-stage').textContent = `✅ 全类型代表试迁完成（${s.okCount} 条），请去${m.dstName}核对后勾选下方确认框`;
      appendLog(`🧪 全类型代表试迁完成：成功 ${s.okCount} 条，图片 ${s.imgOk} 张，失败 ${s.failCount} 条。请在${m.dstName}手机/网页核对「${s.testGroupName}」分组。`);
      if (s.testResults) renderSampleResults(s.testResults, false);
      updateWizardIndicators();
    } else {
      state.fullCompleted = true;
      $('prog-stage').textContent = `🎉 全量迁入${m.dstShort}完成（${s.totalMigrated}/${s.totalLocalNotes} 条），请查看审查报告并完成隐私收尾`;
      appendLog(`✅ ${m.dstName}全量写入完成：本次成功 ${s.okCount} 条，图片 ${s.imgOk} 张（图失败 ${s.imgFail}），失败 ${s.failCount} 条。`);
      if (s.auditReport) {
        renderAuditReport(s.auditReport);
        appendLog(`📋 已生成迁移审查报告：完全无损 ${s.auditReport.perfectCount} 条，不兼容/降级/异常 ${s.auditReport.issueNoteCount} 条（已保存 migration_audit_report.md）。`);
      }
      appendLog('🔒 隐私提醒：核对无误后，请先在华为/OPPO 登录窗口内手动点击官网「退出登录」，再点「一键清理隐私数据」彻底删除本地明文导出目录。');
      updateWizardIndicators();
    }
  } catch (e) {
    appendLog(`❌ 迁入出错：${e.message || e}`);
  } finally {
    setBusy(false);
  }
}

$('btn-exp-test').onclick = () => runExport('test');
$('btn-exp-all').onclick = () => runExport('all');
$('btn-exp-patch').onclick = () => runExport('patch');
$('btn-scan').onclick = () => runPreflightScan();
$('btn-imp-test').onclick = () => runImport(true);
$('btn-imp-all').onclick = () => runImport(false);

$('btn-del-test-group').onclick = async () => {
  const m = dirMeta();
  if (!isPlatformLoggedIn(m.dstKey)) { appendLog(`⚠️ 请先在第 1 步登录${m.dstName}账号。`); return; }
  if (!confirm(`确定要删除${m.dstName}中的「迁移测试」分组吗？\n\n提示：云端删分组通常不会级联删除组内笔记，原测试样本可能会回到「未分类」，正式迁移前建议在${m.dstName}中顺手清理这几条测试样本。`)) return;
  try {
    const res = await window.bridge.deleteTestGroup({ direction: state.direction });
    appendLog(res.deleted
      ? `🗑️ 已删除${m.dstName}中的「迁移测试」分组（如组内测试样本退回「未分类」，请在${m.dstName}中顺手删掉，避免正式迁移后重复）。`
      : `ℹ️ ${res.reason}`);
  } catch (e) {
    appendLog(`❌ 删除测试分组失败：${e.message || e}`);
  }
};

$('btn-oneclick').onclick = async () => {
  if (!requireDir()) return;
  const m = dirMeta();
  const hw = await window.bridge.checkLogin('huawei');
  const op = await window.bridge.checkLogin('oppo');
  if (!hw.loggedIn || !op.loggedIn) {
    appendLog('⚠️ 请先在第 1 步完成华为和 OPPO 两个账号的登录。');
    switchView('step1');
    return;
  }
  if (!confirm(`「一键跑完」会直接导出全部${m.srcName}并按当前同名分组策略全量迁入${m.dstName}（跳过第 4 步试迁确认）。\n\n确认继续吗？`)) return;
  setBusy(true);
  $('prog-bar').style.width = '0%'; $('prog-pct').textContent = '0%';
  try {
    const res = await window.bridge.startOneClick({ exportDir: state.exportDir, direction: state.direction, options: getOptions() });
    if (res.cancelled) {
      appendLog('⏹ 一键任务已安全暂停，下次可直接继续（自动断点续传）。');
    } else {
      state.fullCompleted = true;
      $('prog-bar').style.width = '100%'; $('prog-pct').textContent = '100%';
      $('prog-stage').textContent = `🎉 一键迁移完成（${res.importSummary.totalMigrated}/${res.importSummary.totalLocalNotes} 条）`;
      appendLog(`🎉 一键完成：${m.srcShort} ${res.exportSummary.totalDone}/${res.exportSummary.totalInCloud} → ${m.dstShort} ${res.importSummary.totalMigrated}/${res.importSummary.totalLocalNotes}（图片 ${res.importSummary.imgOk} 张，失败 ${res.importSummary.failCount} 条）。`);
      if (res.importSummary?.auditReport) renderAuditReport(res.importSummary.auditReport);
      appendLog('🔒 隐私提醒：核对无误后，请先在华为/OPPO 登录窗口内手动点击官网「退出登录」，再点「一键清理隐私数据」彻底删除本地明文导出目录。');
      updateWizardIndicators();
    }
  } catch (e) {
    appendLog(`❌ 一键迁移出错：${e.message || e}`);
  } finally {
    setBusy(false);
  }
};

$('btn-cancel').onclick = async () => {
  await window.bridge.cancelTask();
};

$('btn-copy-audit').onclick = async () => {
  const r = state.lastAuditReport;
  if (!r) return;
  const lines = [
    `${r.directionLabel || '笔记迁移'}审查报告（总计 ${r.totalNotes} 条，完全无损 ${r.perfectCount} 条，异常/降级 ${r.issueNoteCount} 条）`,
    ...r.items.map(it => `[${it.severity === 'error' ? '失败/缺失' : '降级/提醒'}] [${it.folder}] ${it.title} | ${it.categories.join('、')} | ${it.details.join('；')}`)
  ];
  await navigator.clipboard.writeText(lines.join('\n'));
  appendLog('📋 已将审查报告复制到剪贴板。');
};

$('btn-open-audit').onclick = async () => {
  const p = state.lastAuditReport?.reportMdPath;
  if (p) await window.bridge.openFile(p);
  else appendLog('⚠️ 尚未生成本地报告文件。');
};

$('btn-copy-log').onclick = async () => {
  await navigator.clipboard.writeText($('log-box').textContent || '');
  appendLog('📋 已将运行日志复制到剪贴板。');
};
$('btn-clear-log').onclick = () => { $('log-box').textContent = ''; };

async function handleWipePrivacy() {
  const deleteDir = state.exportDir
    ? confirm(`是否同时永久删除本地中转目录？\n\n${state.exportDir}\n\n点「确定」= 清除登录态 + 永久删除该目录\n点「取消」= 仅清除双端本地内存会话`)
    : false;
  const res = await window.bridge.wipePrivacy({ exportDir: state.exportDir, deleteExportDir: deleteDir });
  if (res.deletedDir) {
    state.exportDir = '';
    state.analysis = null;
    state.conflicts = [];
    state.groupOverrides = {};
    state.testCompleted = false;
    state.fullCompleted = false;
    state.lastAuditReport = null;
    $('export-dir').value = '';
    $('step2-existing-callout').style.display = 'none';
    $('preflight-card').style.display = 'none';
    $('preflight-empty').style.display = 'block';
    $('sample-block').style.display = 'none';
    $('sample-empty').style.display = 'block';
    renderAuditReport(null);
    updateWizardIndicators();
    appendLog('🧹 已彻底清除双端本地内存登录态、临时缓存，并永久删除本地中转目录！（如在公共电脑使用，也请确认已在官网或手机账号中心退出登录。）');
  } else {
    appendLog('🧹 已彻底清除华为与 OPPO 的本地内存登录态与缓存。（如不再需要本地明文备份，请记得删除中转目录并在官网退出账号。）');
  }
}

$('btn-wipe').onclick = handleWipePrivacy;
$('btn-wipe-step5').onclick = handleWipePrivacy;

applyTheme('auto');
applyDirectionUI('hw2oppo', true);
switchView('step1');
appendLog('5 步新手向导已就绪。请按左侧步骤 1 → 5 依次操作即可轻松完成双向迁移。');
