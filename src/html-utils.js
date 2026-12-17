const fs = require('fs');

const DEFAULT_FOLDER_NAMES = new Set(['', '全部笔记', '未分类', '默认', 'sys-def-Untagged', 'unCategorizedNote']);
const TEST_GROUP_NAME = '迁移测试';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const safeName = (s) => String(s || 'file').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
const norm = (s) => String(s || '').replace(/\u00a0/g, ' ').trim();

const escHtml = (s) => String(s || '')
  .replace(/\u00a0/g, ' ')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      try { return String.fromCodePoint(parseInt(hex, 16)); } catch { return ''; }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try { return String.fromCodePoint(parseInt(dec, 10)); } catch { return ''; }
    })
    .replace(/&nbsp;/gi, '\u00a0')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, '&');
}

function stripTagsKeepBr(htmlFragment) {
  const withNl = String(htmlFragment || '').replace(/<br\s*\/?>/gi, '\n');
  const stripped = withNl.replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(stripped).replace(/\r/g, '');
}

function fmtTime(ms) {
  if (!ms || ms < 100000000000) return '';
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function fmtMB(bytes) {
  return `${(bytes / 1048576).toFixed(2)} MB`;
}

function readJson(filePath, fallback) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); }
  catch { return fallback; }
}

function writeJson(filePath, obj) {
  fs.writeFileSync(filePath, JSON.stringify(obj, null, 2), 'utf8');
}

function detectHuaweiFormatDiagnostics(htmlStr) {
  const unknownElements = [];
  const formatHints = [];
  const raw = String(htmlStr || '');
  const re = /<element\b([^>]*)>([\s\S]*?)<\/element>/gi;
  let m;
  let idx = 0;
  while ((m = re.exec(raw)) !== null) {
    const attrs = m[1] || '';
    const inner = m[2] || '';
    const tm = attrs.match(/\btype\s*=\s*["']([^"']+)["']/i);
    const t = tm ? tm[1] : 'Text';
    if (!['Text', 'Attachment', 'Bullet', 'File'].includes(t) && !unknownElements.includes(t)) {
      unknownElements.push(t);
    }
    const isStandardTitleFont = idx === 0 && t === 'Text' && /^<hw_font\s+size\s*=\s*["']1\.0["']\s*>[\s\S]*<\/hw_font>$/i.test(inner.trim());
    if (!isStandardTitleFont) {
      if (/<hw_font\b[^>]*color\s*=/i.test(inner) && !formatHints.includes('文字颜色样式已转为普通文本')) {
        formatHints.push('文字颜色样式已转为普通文本');
      }
      if (/<hw_font\b[^>]*size\s*=/i.test(inner) && !formatHints.includes('正文局部字号样式已转为普通文本')) {
        formatHints.push('正文局部字号样式已转为普通文本');
      }
      if (/<table\b/i.test(inner) && !formatHints.includes('包含表格标签，已展平为纯文本')) {
        formatHints.push('包含表格标签，已展平为纯文本');
      }
    }
    idx++;
  }
  return { unknownElements, formatHints };
}

module.exports = {
  DEFAULT_FOLDER_NAMES,
  TEST_GROUP_NAME,
  sleep,
  safeName,
  norm,
  escHtml,
  decodeHtmlEntities,
  stripTagsKeepBr,
  fmtTime,
  fmtMB,
  readJson,
  writeJson,
  detectHuaweiFormatDiagnostics
};
