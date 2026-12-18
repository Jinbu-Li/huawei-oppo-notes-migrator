const fs = require('fs');
const path = require('path');
const { DEFAULT_FOLDER_NAMES, detectHuaweiFormatDiagnostics } = require('./html-utils');

const NOTE_TYPE_DEFS = [
  { key: 'plain_text', label: '纯文字', desc: '仅含文字段落的普通笔记' },
  { key: 'text_image', label: '普通图文', desc: '包含常规 JPG/PNG/GIF/WebP 图片的笔记' },
  { key: 'heic_photo', label: 'HEIC 照片', desc: 'HEIC 格式照片（已自动转高清 JPG）' },
  { key: 'hd_or_large_img', label: '高清原图 / 超4MB大图', desc: '含高清原图或大于 3.9MB 需保真压缩的图片' },
  { key: 'todo_list', label: '待办清单', desc: '含未完成/已完成勾选项（双端均转为原生可勾选待办）' },
  { key: 'graffiti', label: '涂鸦 / 手写', desc: '含手写/涂鸦图层（仅迁入静态预览图）' },
  { key: 'non_image_att', label: '非图片附件', desc: '含 .txt / 录音 / 视频 / 文档等非图片附件（备份在 other_files）' },
  { key: 'special_format', label: '特殊格式 / 旧版笔记', desc: '旧版格式或含特殊元素/颜色/表格等富文本降级' }
];

function readJsonSafe(filePath, fallback) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); }
  catch { return fallback; }
}

function isInternalAndroidPathText(txt) {
  return /^\/data\/(?:data|user\/\d+)\/com\.example\.android\.notepad\/.+$/i.test(String(txt || '').trim());
}

function isHuaweiInternalSdeTxt(usage) {
  return /sde\.txt$|_\d+_\d+_\d+\.txt$/i.test(String(usage || ''));
}

function classifyNote(note, exportDir) {
  const blocks = note.blocks || [];
  const atts = note.attachments || [];
  const isOppoSource = note.sourcePlatform === 'oppo' || note.kind === 'oppo_v2';
  const diag = (note.unknownElements || note.formatHints)
    ? { unknownElements: note.unknownElements || [], formatHints: note.formatHints || [] }
    : (isOppoSource ? { unknownElements: [], formatHints: [] } : detectHuaweiFormatDiagnostics(note.html_content || ''));

  const types = new Set();
  const staticWarnings = [];
  const staticErrors = [];

  const imgAtts = atts.filter(a => a.ok && a.isImage !== false && a.localFile && a.localFile.startsWith('images/'));
  const nonImgAtts = atts.filter(a => a.ok && a.isImage === false);
  const failedAtts = atts.filter(a => a.ok === false);

  const hasTodo = blocks.some(b => b.type === 'todo');
  const hasGraffiti = imgAtts.some(a => /graffiti\./i.test(a.usage || ''));
  const hasHeic = imgAtts.some(a => a.origMagic === 'heic' || a.magic === 'heic');
  const hasOriginal = imgAtts.some(a => (a.usage || '').includes('_original'));
  let hasLargeImg = false;
  for (const a of imgAtts) {
    if ((a.size || 0) > 3900000) {
      hasLargeImg = true;
      break;
    }
    if (exportDir && a.localFile) {
      try {
        const st = fs.statSync(path.join(exportDir, a.localFile));
        if (st.size > 3900000) { hasLargeImg = true; break; }
      } catch {}
    }
  }
  const hasNormalImg = imgAtts.some(a => !/graffiti\./i.test(a.usage || '') && a.origMagic !== 'heic');
  const realNonImgAtts = nonImgAtts.filter(a => !isHuaweiInternalSdeTxt(a.usage));
  const hasFileBlock = blocks.some(b => b.type === 'file');

  if (hasTodo) types.add('todo_list');
  if (hasHeic) types.add('heic_photo');
  if (hasOriginal || hasLargeImg) types.add('hd_or_large_img');
  if (hasGraffiti) types.add('graffiti');
  if (hasNormalImg) types.add('text_image');
  if (realNonImgAtts.length > 0 || hasFileBlock) types.add('non_image_att');

  const isLegacyKind = !isOppoSource && note.kind && note.kind !== 'newnote';
  const hasSpecialFmt = isLegacyKind || diag.unknownElements.length > 0 || diag.formatHints.length > 0;
  if (hasSpecialFmt) types.add('special_format');

  if (imgAtts.length === 0 && !hasTodo && realNonImgAtts.length === 0 && !hasFileBlock) {
    types.add('plain_text');
  }

  if (failedAtts.length > 0) {
    staticErrors.push(`导出阶段有 ${failedAtts.length} 个附件下载失败：${failedAtts.map(a => a.usage || a.assetId).join('、')}`);
  }
  if (realNonImgAtts.length > 0) {
    staticWarnings.push(`含 ${realNonImgAtts.length} 个非图片附件（目标平台不支持直接迁入，已备份至 other_files）：${realNonImgAtts.map(a => a.usage).join('、')}`);
  } else if (hasFileBlock) {
    const fNames = blocks.filter(b => b.type === 'file').map(b => b.fileName);
    staticWarnings.push(`正文引用了非图片文件/卡片块（目标平台不支持直接迁入）：${fNames.join('、')}`);
  }
  if (hasGraffiti) {
    staticWarnings.push('含涂鸦/手写内容：仅迁入了静态预览图，目标平台无法继续擦除或二次编辑手写笔画');
  }
  if (diag.unknownElements.length > 0) {
    staticWarnings.push(`含不兼容或未识别元素类型（已降级处理）：${diag.unknownElements.join('、')}`);
  }
  if (diag.formatHints.length > 0) {
    staticWarnings.push(`富文本格式降级：${diag.formatHints.join('；')}`);
  }
  if (blocks.some(b => b.type === 'text' && isInternalAndroidPathText(b.text))) {
    staticWarnings.push('已自动清理华为内部安卓缓存路径文本');
  }

  return {
    types: [...types],
    staticWarnings,
    staticErrors,
    meta: {
      imgCount: imgAtts.length,
      todoCount: blocks.filter(b => b.type === 'todo').length,
      checkedTodoCount: blocks.filter(b => b.type === 'todo' && b.checked).length,
      nonImgCount: realNonImgAtts.length
    }
  };
}

function analyzeLocalExport(exportDir) {
  const notesDir = path.join(exportDir, 'notes');
  if (!fs.existsSync(notesDir)) {
    throw new Error(`找不到本地导出的 notes 目录：${notesDir}（请先执行第 1 步导出）`);
  }
  const progress = readJsonSafe(path.join(exportDir, 'progress.json'), { done: {}, failed: {} });
  const notes = [];
  for (const f of fs.readdirSync(notesDir)) {
    if (!f.endsWith('.json')) continue;
    try {
      const n = JSON.parse(fs.readFileSync(path.join(notesDir, f), 'utf8'));
      if (n.delete_flag === 0 || n.delete_flag == null) notes.push(n);
    } catch {}
  }
  notes.sort((a, b) => (a.modified || a.created || 0) - (b.modified || b.created || 0));

  const detectedSource = progress.sourcePlatform
    || (notes[0]?.sourcePlatform)
    || (notes[0]?.kind === 'oppo_v2' ? 'oppo' : 'huawei');

  const classified = notes.map(n => ({ note: n, info: classifyNote(n, exportDir) }));

  const folderCounts = new Map();
  for (const { note } of classified) {
    const clean = (note.folderName || '').trim();
    if (!DEFAULT_FOLDER_NAMES.has(clean)) {
      folderCounts.set(clean, (folderCounts.get(clean) || 0) + 1);
    }
  }
  const localFolders = [...folderCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));

  const categories = [];
  const pickedMap = new Map();

  for (const def of NOTE_TYPE_DEFS) {
    const matched = classified.filter(c => c.info.types.includes(def.key));
    let sample = null;
    if (matched.length > 0) {
      const fresh = matched.filter(c => !pickedMap.has(c.note.guid));
      const pool = fresh.length ? fresh : matched;
      if (def.key === 'plain_text') {
        sample = [...pool].reverse().find(c => (c.note.blocks || []).length >= 2) || pool[pool.length - 1];
      } else if (def.key === 'todo_list') {
        sample = [...pool].reverse().find(c => c.info.meta.checkedTodoCount > 0 && c.info.meta.checkedTodoCount < c.info.meta.todoCount)
          || [...pool].reverse().find(c => c.info.meta.todoCount >= 2)
          || pool[pool.length - 1];
      } else {
        sample = pool[pool.length - 1];
      }
      if (sample) {
        const g = sample.note.guid;
        if (!pickedMap.has(g)) {
          pickedMap.set(g, {
            guid: g,
            title: sample.note.title || '无标题',
            folderName: sample.note.folderName || '默认',
            matchedTypes: [def.label],
            matchedTypeKeys: [def.key],
            meta: sample.info.meta,
            warnings: sample.info.staticWarnings
          });
        } else {
          const entry = pickedMap.get(g);
          if (!entry.matchedTypes.includes(def.label)) {
            entry.matchedTypes.push(def.label);
            entry.matchedTypeKeys.push(def.key);
          }
        }
      }
    }
    categories.push({
      key: def.key,
      label: def.label,
      desc: def.desc,
      count: matched.length,
      sampleGuid: sample?.note.guid || null,
      sampleTitle: sample?.note.title || ''
    });
  }

  const staticIssues = [];
  for (const { note, info } of classified) {
    if (info.staticErrors.length || info.staticWarnings.length) {
      staticIssues.push({
        guid: note.guid,
        folder: note.folderName || '默认',
        title: note.title || '无标题',
        severity: info.staticErrors.length ? 'error' : 'warning',
        reasons: [...info.staticErrors, ...info.staticWarnings]
      });
    }
  }

  const exportFailedList = Object.entries(progress.failed || {}).map(([guid, err]) => ({
    guid,
    folder: '未知',
    title: `记录 ${String(guid).slice(0, 12)}`,
    severity: 'error',
    reasons: [`导出阶段失败：${err}`]
  }));

  const totalImages = classified.reduce((sum, c) => sum + (c.info?.meta?.imgCount || 0), 0);

  return {
    sourcePlatform: detectedSource,
    totalNotes: notes.length,
    totalImages,
    localFolders,
    categories,
    representativeSamples: [...pickedMap.values()],
    exportFailedCount: exportFailedList.length,
    exportFailedList,
    staticIssueCount: staticIssues.length,
    staticIssues
  };
}

function buildAuditReport({ exportDir, analysis, runtimeRecords = [], directionLabel = '' }) {
  const map = new Map();
  const upsert = (guid, folder, title, severity, category, detail) => {
    if (!map.has(guid)) {
      map.set(guid, {
        guid,
        folder: folder || '默认',
        title: title || '无标题',
        severity,
        categories: new Set([category]),
        details: [detail]
      });
    } else {
      const item = map.get(guid);
      if (severity === 'error') item.severity = 'error';
      item.categories.add(category);
      if (!item.details.includes(detail)) item.details.push(detail);
    }
  };

  for (const ef of (analysis?.exportFailedList || [])) {
    for (const r of ef.reasons) upsert(ef.guid, ef.folder, ef.title, 'error', '导出失败', r);
  }
  for (const si of (analysis?.staticIssues || [])) {
    for (const r of si.reasons) {
      let cat = '格式降级';
      if (r.includes('附件下载失败')) cat = '附件失败';
      else if (r.includes('非图片附件') || r.includes('非图片文件')) cat = '非图片附件';
      else if (r.includes('涂鸦')) cat = '涂鸦预览降级';
      else if (r.includes('内部安卓缓存路径')) cat = '清理冗余路径';
      upsert(si.guid, si.folder, si.title, si.severity, cat, r);
    }
  }
  for (const rec of runtimeRecords) {
    upsert(rec.guid, rec.folder, rec.title, rec.severity || 'warning', rec.category || '迁移异常', rec.detail);
  }

  const items = [...map.values()]
    .map(it => ({ ...it, categories: [...it.categories] }))
    .sort((a, b) => (a.severity === 'error' ? 0 : 1) - (b.severity === 'error' ? 0 : 1) || a.folder.localeCompare(b.folder, 'zh-CN'));

  const errorCount = items.filter(i => i.severity === 'error').length;
  const warningCount = items.filter(i => i.severity === 'warning').length;
  const totalNotes = analysis?.totalNotes || 0;
  const heading = directionLabel || (analysis?.sourcePlatform === 'oppo' ? 'OPPO 便签 → 华为备忘录' : '华为备忘录 → OPPO 便签');

  const report = {
    directionLabel: heading,
    generatedAt: new Date().toISOString(),
    totalNotes,
    perfectCount: Math.max(0, totalNotes - items.length),
    issueNoteCount: items.length,
    errorCount,
    warningCount,
    items
  };

  if (exportDir && fs.existsSync(exportDir)) {
    const jsonPath = path.join(exportDir, 'migration_audit_report.json');
    const mdPath = path.join(exportDir, 'migration_audit_report.md');
    fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf8');

    const mdLines = [
      `# ${heading} 迁移审查报告`,
      '',
      `- 生成时间：${new Date().toLocaleString('zh-CN')}`,
      `- 本地笔记总数：${totalNotes} 条`,
      `- 完全无损迁移：${report.perfectCount} 条`,
      `- 含不兼容 / 格式降级 / 异常笔记：**${items.length} 条**（严重失败 ${errorCount} 条，格式提醒/部分降级 ${warningCount} 条）`,
      ''
    ];
    if (!items.length) {
      mdLines.push('🎉 所有笔记均 100% 完整无损迁移，无任何失败或格式降级项！');
    } else {
      mdLines.push('| 级别 | 原分组 | 笔记标题 | 问题分类 | 具体说明 |');
      mdLines.push('| --- | --- | --- | --- | --- |');
      for (const it of items) {
        const lv = it.severity === 'error' ? '❌ 失败/缺失' : '⚠️ 降级/提醒';
        const esc = (s) => String(s || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
        mdLines.push(`| ${lv} | ${esc(it.folder)} | ${esc(it.title)} | ${esc(it.categories.join('、'))} | ${esc(it.details.join('；'))} |`);
      }
    }
    fs.writeFileSync(mdPath, mdLines.join('\n'), 'utf8');
    report.reportMdPath = mdPath;
    report.reportJsonPath = jsonPath;
  }

  return report;
}

module.exports = {
  NOTE_TYPE_DEFS,
  DEFAULT_FOLDER_NAMES,
  classifyNote,
  analyzeLocalExport,
  buildAuditReport
};
