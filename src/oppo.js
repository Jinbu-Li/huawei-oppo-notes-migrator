const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { detectMagic, magicToMime, convertHeicToJpg, compressIfLarge } = require('./image');
const {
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
  writeJson
} = require('./html-utils');
const { analyzeLocalExport, buildAuditReport } = require('./analyzer');

const OPPO_API_BASE = 'https://owork-api-cn.oppo.com/owork-server';
const OPPO_ORIGIN = 'https://cloud.heytap.com';
const DEFAULT_GROUP_GUID = '00000000_0000_0000_0000_000000000000';

const OPPO_RSA_PEM =
  '-----BEGIN PUBLIC KEY-----\n' +
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAlh6qqqYM/E/ruZ+nb/ep\n' +
  'fhCWMlVKJqFpzc9AL7PIl5mdk/HN1U57Z4kFMvT+m81kYle3foPWrl02bZ93BtmY\n' +
  'PW5fEEHw2gRgTNum9BMhKEVSuvkBTLxqVoOA+iOwPsSZMUNAOg6eTWK93JeUSKBa\n' +
  '2VZTNegBvVXZyq1nXrq40QuixZlViX6eR0QgHNVzb3q/qmRdXulRWtVr48plzVr2\n' +
  'oRnVb+iPapswfeAuUT173IiIDDShdAU52wcBuvW6LKBw3y7XqfOm8yPBumSQ5px/\n' +
  '4XyI6lcJnIWybTPlSW9BEiuaZzQLvUSj2lvPv4JmZ5omzXO52OlGx0n/HdCoe4eG\n' +
  'fQIDAQAB\n' +
  '-----END PUBLIC KEY-----';

function rsaEncryptPkcs1(plainStr) {
  const buf = crypto.publicEncrypt(
    { key: OPPO_RSA_PEM, padding: crypto.constants.RSA_PKCS1_PADDING },
    Buffer.from(plainStr, 'utf8')
  );
  return buf.toString('base64');
}

function aesEncryptCbc(plainStr, keyStr, ivStr) {
  const cipher = crypto.createCipheriv('aes-256-cbc', Buffer.from(keyStr, 'utf8'), Buffer.from(ivStr, 'utf8'));
  return Buffer.concat([cipher.update(plainStr, 'utf8'), cipher.final()]).toString('base64');
}

function aesDecryptCbc(b64Str, keyStr, ivStr) {
  const decipher = crypto.createDecipheriv('aes-256-cbc', Buffer.from(keyStr, 'utf8'), Buffer.from(ivStr, 'utf8'));
  return Buffer.concat([decipher.update(Buffer.from(b64Str, 'base64')), decipher.final()]).toString('utf8');
}

function md5Hex(buf) {
  return crypto.createHash('md5').update(buf).digest('hex');
}

/**
 * 将 OPPO 正文段内的行内样式（<span class="text-weight-bold"> 等）规整为通用标准行内 HTML（<b>/<i>/<u>/<s>/<a href>）
 */
function normalizeOppoInlineToSimpleHtml(innerHtml, formatHints) {
  const raw = String(innerHtml || '');
  if (/<span\b[^>]*style\s*=\s*["'][^"']*color\s*:/i.test(raw) && !formatHints.includes('文字颜色/高亮样式已转为普通文本')) {
    formatHints.push('文字颜色/高亮样式已转为普通文本');
  }
  const tokenRe = /<(\/?)([a-zA-Z0-9_-]+)([^>]*)>|([^<]+)/g;
  const openStack = [];
  let out = '';
  let hasMarkup = false;
  let m;
  while ((m = tokenRe.exec(raw)) !== null) {
    if (m[4] !== undefined) {
      out += escHtml(decodeHtmlEntities(m[4]));
      continue;
    }
    const isClose = m[1] === '/';
    const tag = m[2].toLowerCase();
    const attrs = m[3] || '';
    if (!isClose) {
      if (tag === 'br') {
        out += '<br>';
      } else if (tag === 'span') {
        const cm = attrs.match(/\bclass\s*=\s*["']([^"']*)["']/i);
        const clsList = (cm ? cm[1] : '').split(/\s+/);
        const tags = [];
        if (clsList.includes('text-weight-bold')) tags.push('b');
        if (clsList.includes('text-italic')) tags.push('i');
        if (clsList.includes('text-decoration-underline')) tags.push('u');
        if (clsList.includes('text-line-through')) tags.push('s');
        openStack.push({ orig: 'span', tags });
        if (tags.length) {
          hasMarkup = true;
          for (const t of tags) out += `<${t}>`;
        }
      } else if (['b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del'].includes(tag)) {
        const mapped = (tag === 'strong' ? 'b' : tag === 'em' ? 'i' : (tag === 'strike' || tag === 'del') ? 's' : tag);
        openStack.push({ orig: tag, tags: [mapped] });
        hasMarkup = true;
        out += `<${mapped}>`;
      } else if (tag === 'a') {
        const hm = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const rawHref = decodeHtmlEntities(hm ? (hm[1] ?? hm[2] ?? hm[3] ?? '') : '').trim();
        if (/^(https?:|mailto:)/i.test(rawHref)) {
          openStack.push({ orig: 'a', tags: ['a'] });
          hasMarkup = true;
          out += `<a href="${escHtml(rawHref)}">`;
        } else {
          openStack.push({ orig: 'a', tags: [] });
        }
      }
    } else {
      for (let i = openStack.length - 1; i >= 0; i--) {
        if (openStack[i].orig === tag) {
          const item = openStack.splice(i, 1)[0];
          for (let j = item.tags.length - 1; j >= 0; j--) out += `</${item.tags[j]}>`;
          break;
        }
      }
    }
  }
  while (openStack.length) {
    const item = openStack.pop();
    for (let j = item.tags.length - 1; j >= 0; j--) out += `</${item.tags[j]}>`;
  }
  return { simpleHtml: hasMarkup ? out : '', plainText: stripTagsKeepBr(raw) };
}

/**
 * 解析 OPPO 便签 rawText 为跨平台统一 canonical blocks 结构
 */
function parseOppoHtmlToBlocks(rawText, attachments = []) {
  const blocks = [];
  const unknownElements = [];
  const formatHints = [];
  const attById = new Map();
  for (const a of (attachments || [])) {
    if (a && a.id) attById.set(String(a.id), a);
  }

  let html = String(rawText || '').replace(/\r\n?/g, '\n');
  if (/<table\b/i.test(html)) formatHints.push('包含 OPPO 表格，已展平为纯文本');
  if (/<div\b[^>]*class="[^"]*quote/i.test(html) || /<blockquote\b/i.test(html)) {
    formatHints.push('包含引用块样式，已转为普通文本段落');
  }
  if (/<div\b[^>]*class="[^"]*hr-style-/i.test(html) || /<hr\b/i.test(html)) {
    formatHints.push('包含分隔线元素，已转为文本分隔线');
  }

  // 逐块解析顶层标签（ul / ol / table / div / p / h1-h3 / br / img）
  const blockRe = /<ul\b[^>]*>[\s\S]*?<\/ul>|<ol\b[^>]*>[\s\S]*?<\/ol>|<table\b[^>]*>[\s\S]*?<\/table>|<div\b[^>]*>[\s\S]*?<\/div>|<p\b[^>]*>[\s\S]*?<\/p>|<h[1-6]\b[^>]*>[\s\S]*?<\/h[1-6]>|<hr\b[^>]*\/?>|<br\s*\/?>|<img\b[^>]*\/?>|[^<]+/gi;
  let m;
  while ((m = blockRe.exec(html)) !== null) {
    const chunk = m[0];
    if (!chunk) continue;

    if (/^<br\s*\/?>$/i.test(chunk)) {
      blocks.push({ type: 'text', text: '' });
      continue;
    }
    if (/^<hr\b/i.test(chunk)) {
      blocks.push({ type: 'text', text: '────────' });
      continue;
    }
    if (/^<ul\b/i.test(chunk)) {
      const inner = chunk.replace(/^<ul\b[^>]*>|<\/ul>$/gi, '');
      const isTaskList = /\bclass="[^"]*\b(checked|unchecked)\b/i.test(inner) || /data-type="taskItem"/i.test(inner);
      if (isTaskList) {
        // 同时兼容 OPPO 网页 <li class="checked">文字</li> 与旧安卓 <li class="checked"></li>文字<br>
        const normalizedUl = inner
          .replace(/<li\b([^>]*)><\/li>([^<]+)(?:<br\s*\/?>)?/gi, '<li$1>$2</li>');
        const liRe = /<li\b([^>]*)>([\s\S]*?)<\/li>/gi;
        let lm;
        while ((lm = liRe.exec(normalizedUl)) !== null) {
          const attrs = lm[1] || '';
          const body = lm[2] || '';
          const checked = (/data-checked="true"/i.test(attrs)) || (/\bclass="[^"]*\bchecked\b/i.test(attrs) && !/\bunchecked\b/i.test(attrs));
          const { simpleHtml, plainText } = normalizeOppoInlineToSimpleHtml(body, formatHints);
          const blk = { type: 'todo', checked, text: plainText.replace(/\n+/g, ' ') };
          if (simpleHtml) blk.rawHtml = simpleHtml;
          blocks.push(blk);
        }
      } else {
        const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
        let lm;
        while ((lm = liRe.exec(inner)) !== null) {
          const { simpleHtml, plainText } = normalizeOppoInlineToSimpleHtml(lm[1], formatHints);
          const blk = { type: 'text', text: `• ${plainText}` };
          if (simpleHtml) blk.rawHtml = `• ${simpleHtml}`;
          blocks.push(blk);
        }
      }
      continue;
    }
    if (/^<ol\b/i.test(chunk)) {
      const inner = chunk.replace(/^<ol\b[^>]*>|<\/ol>$/gi, '');
      const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
      let lm;
      let idx = 1;
      while ((lm = liRe.exec(inner)) !== null) {
        const { simpleHtml, plainText } = normalizeOppoInlineToSimpleHtml(lm[1], formatHints);
        const blk = { type: 'text', text: `${idx}. ${plainText}` };
        if (simpleHtml) blk.rawHtml = `${idx}. ${simpleHtml}`;
        blocks.push(blk);
        idx++;
      }
      continue;
    }
    if (/^<table\b/i.test(chunk)) {
      const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
      let tr;
      while ((tr = trRe.exec(chunk)) !== null) {
        const cells = [];
        const tdRe = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
        let td;
        while ((td = tdRe.exec(tr[1])) !== null) cells.push(stripTagsKeepBr(td[1]).trim());
        if (cells.length) blocks.push({ type: 'text', text: cells.join(' | ') });
      }
      continue;
    }
    if (/^<img\b/i.test(chunk)) {
      const sm = chunk.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
      const srcId = sm ? sm[1].trim() : '';
      if (srcId) {
        const att = attById.get(srcId);
        if (att && att.type !== 0) {
          blocks.push({ type: 'file', fileName: srcId });
          if (!unknownElements.includes(`OPPO卡片(type=${att.type})`)) unknownElements.push(`OPPO卡片(type=${att.type})`);
        } else {
          blocks.push({ type: 'image', fileName: srcId });
        }
      }
      continue;
    }
    if (/^<(div|p|h[1-6])\b/i.test(chunk)) {
      if (/class="[^"]*hr-style-/i.test(chunk)) {
        blocks.push({ type: 'text', text: '────────' });
        continue;
      }
      const inner = chunk.replace(/^<(div|p|h[1-6])\b[^>]*>|<\/(div|p|h[1-6])>$/gi, '');
      // 如果 div 内含 <img>，把图片提取为独立 image/file 块
      if (/<img\b/i.test(inner)) {
        const imgRe = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
        let im;
        let foundImg = false;
        while ((im = imgRe.exec(inner)) !== null) {
          foundImg = true;
          const srcId = im[1].trim();
          const att = attById.get(srcId);
          if (att && att.type !== 0) {
            blocks.push({ type: 'file', fileName: srcId });
            if (!unknownElements.includes(`OPPO卡片(type=${att.type})`)) unknownElements.push(`OPPO卡片(type=${att.type})`);
          } else {
            blocks.push({ type: 'image', fileName: srcId });
          }
        }
        const restTxt = stripTagsKeepBr(inner.replace(/<img\b[^>]*>/gi, '')).trim();
        if (restTxt) blocks.push({ type: 'text', text: restTxt });
        if (foundImg) continue;
      }
      if (/^\s*(<br\s*\/?>)?\s*$/i.test(inner)) {
        blocks.push({ type: 'text', text: '' });
        continue;
      }
      const { simpleHtml, plainText } = normalizeOppoInlineToSimpleHtml(inner, formatHints);
      const blk = { type: 'text', text: plainText };
      if (simpleHtml) blk.rawHtml = simpleHtml;
      blocks.push(blk);
      continue;
    }

    // 裸文本节点
    const plain = decodeHtmlEntities(chunk).replace(/\n/g, '');
    if (plain.trim()) blocks.push({ type: 'text', text: plain });
  }

  return { blocks, unknownElements, formatHints };
}

/**
 * 将华为行内富文本（<b>/<i>/<u>/<s>/<a href>）无损转换为 OPPO 原生行内标签，
 * 按 <br> 切分为独立行，并确保每一行的 HTML 标签严格配对闭合且防 XSS。
 */
function convertInlineHtmlToOppoLines(rawHtml) {
  const normalized = String(rawHtml || '').replace(/\r\n?/g, '\n').replace(/<br\s*\/?>/gi, '\n');
  const rawLines = normalized.split('\n');
  const openStack = []; // [{ kind, openTag, closeTag }]

  const mapOpen = (tagName, attrs) => {
    switch (tagName) {
      case 'b':
      case 'strong':
        return { kind: 'bold', openTag: '<span class="text-weight-bold">', closeTag: '</span>' };
      case 'i':
      case 'em':
        return { kind: 'italic', openTag: '<span class="text-italic">', closeTag: '</span>' };
      case 'u':
        return { kind: 'underline', openTag: '<span class="text-decoration-underline">', closeTag: '</span>' };
      case 's':
      case 'strike':
      case 'del':
        return { kind: 'strike', openTag: '<span class="text-line-through">', closeTag: '</span>' };
      case 'a': {
        const hm = String(attrs || '').match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const rawHref = decodeHtmlEntities(hm ? (hm[1] ?? hm[2] ?? hm[3] ?? '') : '').trim();
        if (/^(https?:|mailto:)/i.test(rawHref)) {
          return { kind: 'link', openTag: `<a href="${escHtml(rawHref)}">`, closeTag: '</a>' };
        }
        return null;
      }
      default:
        return null;
    }
  };

  const mapCloseKind = (tagName) => {
    if (tagName === 'b' || tagName === 'strong') return 'bold';
    if (tagName === 'i' || tagName === 'em') return 'italic';
    if (tagName === 'u') return 'underline';
    if (tagName === 's' || tagName === 'strike' || tagName === 'del') return 'strike';
    if (tagName === 'a') return 'link';
    return null;
  };

  const outLines = [];
  const tokenRe = /<(\/?)([a-zA-Z0-9_-]+)([^>]*)>|([^<]+)/g;

  for (const line of rawLines) {
    let out = openStack.map(s => s.openTag).join('');
    let hasVisibleText = false;
    let m;
    tokenRe.lastIndex = 0;
    while ((m = tokenRe.exec(line)) !== null) {
      if (m[4] !== undefined) {
        const decoded = decodeHtmlEntities(m[4]);
        if (decoded.length > 0) {
          out += escHtml(decoded);
          hasVisibleText = true;
        }
      } else {
        const isClose = m[1] === '/';
        const tag = m[2].toLowerCase();
        const attrs = m[3] || '';
        if (!isClose) {
          const entry = mapOpen(tag, attrs);
          if (entry) {
            openStack.push(entry);
            out += entry.openTag;
          }
        } else {
          const kind = mapCloseKind(tag);
          if (kind) {
            for (let idx = openStack.length - 1; idx >= 0; idx--) {
              if (openStack[idx].kind === kind) {
                // 依次闭合栈顶到匹配位置，保持严格嵌套，再重开内层标签
                const popped = openStack.splice(idx);
                for (let p = popped.length - 1; p >= 0; p--) out += popped[p].closeTag;
                for (let p = 1; p < popped.length; p++) {
                  openStack.push(popped[p]);
                  out += popped[p].openTag;
                }
                break;
              }
            }
          }
        }
      }
    }
    for (let idx = openStack.length - 1; idx >= 0; idx--) out += openStack[idx].closeTag;
    outLines.push(hasVisibleText ? out : '');
  }
  return outLines;
}

/**
 * 将华为解析出的 blocks 转为 OPPO 便签原生 HTML：
 * - 标题使用原生 <div>标题</div>（网页与手机端均为一级大标题）
 * - 连续待办使用 OPPO 原生 <ul><li class="unchecked|checked">...</li></ul>（双端均可点击勾选与划线）
 * - 正文支持无损保留加粗/斜体/下划线/删除线/超链接，并与华为空行 1:1 对齐
 */
function buildOppoHtml(note, uploadedByUsage, { appendTime = false, nativeTodos = true } = {}) {
  const blocks = note.blocks || [];
  const hasHwFontTitle = (note.html_content || '').startsWith('<note><element type="Text"><hw_font');
  let titleText = '';
  let bodyBlocks = blocks;

  if (hasHwFontTitle && blocks[0]?.type === 'text' && norm(blocks[0].text)) {
    titleText = norm(blocks[0].text);
    bodyBlocks = blocks.slice(1);
  } else {
    titleText = norm(note.title) || '无标题';
    if (blocks[0]?.type === 'text' && norm(blocks[0].text) === titleText) {
      bodyBlocks = blocks.slice(1);
    }
  }

  const rawTitle = `<div>${escHtml(titleText || '无标题')}</div>`;
  const htmlParts = [];
  const usedIds = new Set();
  let todoBuffer = [];

  const flushTodos = () => {
    if (!todoBuffer.length) return;
    if (nativeTodos) {
      htmlParts.push(`<ul>${todoBuffer.join('')}</ul>`);
    } else {
      htmlParts.push(...todoBuffer);
    }
    todoBuffer = [];
  };

  const isBlockElem = (blk) => Boolean(blk && blk.type !== 'text');

  for (let bi = 0; bi < bodyBlocks.length; bi++) {
    const b = bodyBlocks[bi];
    if (b.type === 'todo') {
      let checked = Boolean(b.checked);
      let raw = String(b.text || '');
      const m = raw.match(/^([01])\|?([\s\S]*)$/);
      if (m) {
        checked = m[1] === '1';
        raw = m[2];
      }
      const htmlLines = b.rawHtml
        ? convertInlineHtmlToOppoLines(b.rawHtml)
        : raw.split('\n').map(ln => escHtml(ln));
      if (nativeTodos) {
        const cls = checked ? 'checked' : 'unchecked';
        for (const hln of htmlLines) {
          todoBuffer.push(`<li class="${cls}">${hln}</li>`);
        }
      } else {
        const mark = checked ? '☑ ' : '☐ ';
        htmlLines.forEach((hln, li) => {
          todoBuffer.push(`<div>${li === 0 ? mark : ''}${hln}</div>`);
        });
      }
      continue;
    }

    flushTodos();

    if (b.type === 'image') {
      const up = uploadedByUsage.get(b.fileName);
      if (up) {
        usedIds.add(up.id);
        htmlParts.push(`<div><img src="${up.id}"></div>`);
      }
    } else if (b.type === 'file') {
      continue;
    } else {
      let rawTxt = String(b.text || '').replace(/\r\n?/g, '\n');
      if (/^\/data\/(?:data|user\/\d+)\/com\.example\.android\.notepad\/.+$/i.test(rawTxt.trim())) continue;

      const prevIsBlock = isBlockElem(bodyBlocks[bi - 1]);
      const nextIsBlock = isBlockElem(bodyBlocks[bi + 1]);
      const onlyBlankOrNl = rawTxt.replace(/[ \t\u00a0]/g, '');

      if (onlyBlankOrNl === '' || /^\n+$/.test(onlyBlankOrNl)) {
        const nlCount = (onlyBlankOrNl.match(/\n/g) || []).length;
        // 华为在图片/附件/待办前后会自动插 1 个结构性 <br> 作为换行，不代表空行
        const blankLines = (prevIsBlock || nextIsBlock)
          ? Math.max(0, nlCount - 1)
          : Math.max(1, nlCount);
        for (let k = 0; k < blankLines; k++) htmlParts.push('<br>');
        continue;
      }

      if (b.rawHtml) {
        const richLines = convertInlineHtmlToOppoLines(b.rawHtml);
        if (prevIsBlock && richLines.length > 0 && richLines[0] === '') richLines.shift();
        if (nextIsBlock && richLines.length > 0 && richLines[richLines.length - 1] === '') richLines.pop();
        for (const hln of richLines) {
          if (hln.length > 0) htmlParts.push(`<div>${hln}</div>`);
          else htmlParts.push('<br>');
        }
      } else {
        if (prevIsBlock && rawTxt.startsWith('\n')) rawTxt = rawTxt.slice(1);
        if (nextIsBlock && rawTxt.endsWith('\n')) rawTxt = rawTxt.slice(0, -1);

        for (const ln of rawTxt.split('\n')) {
          if (ln.length > 0) htmlParts.push(`<div>${escHtml(ln)}</div>`);
          else htmlParts.push('<br>');
        }
      }
    }
  }

  flushTodos();

  for (const up of uploadedByUsage.values()) {
    if (!usedIds.has(up.id)) htmlParts.push(`<div><img src="${up.id}"></div>`);
  }

  // 去掉正文末尾无意义的悬空空行
  while (htmlParts.length > 0 && htmlParts[htmlParts.length - 1] === '<br>') {
    htmlParts.pop();
  }

  if (appendTime) {
    const cTime = fmtTime(note.created);
    const mTime = fmtTime(note.modified);
    if (cTime) {
      const timeLine = mTime && mTime !== cTime ? `原华为备忘录时间：${cTime}（修改于 ${mTime}）` : `原华为备忘录时间：${cTime}`;
      htmlParts.push(`<br><div>${escHtml(timeLine)}</div>`);
    }
  }

  return { rawTitle, rawText: htmlParts.length ? htmlParts.join('') : '<div></div>' };
}

class OppoClient {
  constructor(electronSession) {
    this.session = electronSession;
    this.apiBase = OPPO_API_BASE;
    this.capturedOrigin = OPPO_ORIGIN;
    this.capturedReferer = `${OPPO_ORIGIN}/`;
    this.capturedCookie = '';
    this.capturedUA = '';
    this.capturedAuthHeaders = {};
    this._hookSession();
  }

  _hookSession() {
    if (!this.session?.webRequest) return;
    const filter = {
      urls: [
        'https://owork-api-cn.oppo.com/*',
        'https://*.oppo.com/owork-server/*',
        'https://*.heytap.com/owork-server/*'
      ]
    };
    // 使用 onSendHeaders 捕获 Chromium 已附加 Cookie 后的完整跨站真实请求头（仅存于内存）
    this.session.webRequest.onSendHeaders(filter, (details) => {
      try {
        const u = new URL(details.url);
        if (u.pathname.startsWith('/owork-server/')) {
          this.apiBase = `${u.origin}/owork-server`;
        }
      } catch {}
      const hdrs = details.requestHeaders || {};
      for (const [k, v] of Object.entries(hdrs)) {
        if (!v) continue;
        const kl = k.toLowerCase();
        if (kl === 'cookie') this.capturedCookie = v;
        else if (kl === 'origin') this.capturedOrigin = v;
        else if (kl === 'referer') this.capturedReferer = v;
        else if (kl === 'user-agent') this.capturedUA = v;
        else if (/^(authorization|x-|token|csrf|s-token|owork-)/i.test(kl)) {
          this.capturedAuthHeaders[k] = v;
        }
      }
    });
  }

  resetCapture() {
    this.apiBase = OPPO_API_BASE;
    this.capturedOrigin = OPPO_ORIGIN;
    this.capturedReferer = `${OPPO_ORIGIN}/`;
    this.capturedCookie = '';
    this.capturedUA = '';
    this.capturedAuthHeaders = {};
  }

  async _getCookieHeader(targetUrl) {
    if (this.capturedCookie) return this.capturedCookie;
    if (!this.session?.cookies) return '';
    try {
      let list = await this.session.cookies.get({ url: targetUrl });
      if (!list || !list.length) {
        const host = new URL(targetUrl).hostname.toLowerCase();
        const all = await this.session.cookies.get({});
        list = (all || []).filter(c => {
          const d = String(c.domain || '').replace(/^\./, '').toLowerCase();
          return d && (host === d || host.endsWith('.' + d));
        });
      }
      if (Array.isArray(list) && list.length) {
        return list.map(c => `${c.name}=${c.value}`).join('; ');
      }
    } catch {}
    return '';
  }

  async _oppoFetch(fullUrl, init = {}) {
    const cookieStr = await this._getCookieHeader(fullUrl);
    const headers = {
      ...this.capturedAuthHeaders,
      ...(init.headers || {}),
      'Origin': this.capturedOrigin,
      'Referer': this.capturedReferer
    };
    if (this.capturedUA && !headers['User-Agent']) {
      headers['User-Agent'] = this.capturedUA;
    }
    // 有真实捕获 Cookie 时走 Node 原生 fetch，避免 Chromium 134 跨站 Cookie 分区隔离导致丢 Cookie
    if (cookieStr && typeof globalThis.fetch === 'function') {
      headers['Cookie'] = cookieStr;
      return globalThis.fetch(fullUrl, { ...init, headers });
    }
    return this.session.fetch(fullUrl, {
      ...init,
      credentials: 'include',
      headers
    });
  }

  async postEncrypted(apiPath, payload, expectDec = true, retries = 3) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const realKey = crypto.randomBytes(16).toString('hex');
        const iv = crypto.randomBytes(8).toString('hex');
        const body = {
          key: rsaEncryptPkcs1(realKey),
          iv,
          encryptContent: aesEncryptCbc(JSON.stringify(payload || {}), realKey, iv)
        };
        const res = await this._oppoFetch(`${this.apiBase}${apiPath}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json;charset=UTF-8'
          },
          body: JSON.stringify(body)
        });
        if (res.status === 429 || res.status >= 500) throw new Error(`[${apiPath}] HTTP ${res.status}`);
        const j = await res.json();
        if (j.code !== 0) throw new Error(`[${apiPath}] code=${j.code} ${j.msg || ''}`);
        if (expectDec && j?.data?.encryptContent && j?.data?.iv) {
          const dec = JSON.parse(aesDecryptCbc(j.data.encryptContent, realKey, j.data.iv));
          if (dec && typeof dec.code === 'number' && dec.code !== 0) {
            throw new Error(`[${apiPath}] inner code=${dec.code} ${dec.msg || ''}`);
          }
          return dec?.data !== undefined ? dec.data : dec;
        }
        return j.data;
      } catch (e) {
        if (attempt === retries) throw e;
        await sleep([4000, 12000, 25000][attempt] || 12000);
      }
    }
  }

  async listGroups() {
    const groups = await this.postEncrypted('/web/note/v2/group-list-new', {}, true, 1);
    return Array.isArray(groups) ? groups : [];
  }

  async checkLogin() {
    try {
      const groups = await this.postEncrypted('/web/note/v2/group-list-new', {}, true, 0);
      if (!Array.isArray(groups)) return { loggedIn: false, reason: '返回分组结构异常' };
      const customGroups = groups.filter(g => !g.systemGroupKey);
      let noteCount = 0;
      try {
        const listRes = await this.postEncrypted('/web/note/v2/list', {
          status: 0,
          queryFields: [],
          pageNo: 1,
          pageSize: 1,
          recordType: 'hypertext_item_info',
          sortFieldList: [{ field: 'updateTime', sortType: 'desc' }]
        }, true, 0);
        noteCount = Number(listRes?.totalCount || 0);
      } catch {}
      return {
        loggedIn: true,
        noteCount,
        groupCount: customGroups.length,
        groups: groups.map(g => ({
          groupGuid: g.groupGuid,
          groupName: g.groupName,
          systemGroupKey: g.systemGroupKey || '',
          version: g.version
        }))
      };
    } catch (e) {
      const diag = `capturedCookie=${Boolean(this.capturedCookie)}, api=${this.apiBase}`;
      return { loggedIn: false, reason: `${e.message || String(e)} (${diag})` };
    }
  }

  async listAllNotes(onProgress) {
    const all = [];
    let pageNo = 1;
    const pageSize = 50;
    let totalCount = Infinity;
    while (all.length < totalCount) {
      const res = await this.postEncrypted('/web/note/v2/list', {
        status: 0,
        queryFields: [],
        pageNo,
        pageSize,
        recordType: 'hypertext_item_info',
        sortFieldList: [{ field: 'topTime', sortType: 'desc' }, { field: 'updateTime', sortType: 'desc' }]
      }, true, 2);
      const records = Array.isArray(res?.records) ? res.records : [];
      if (typeof res?.totalCount === 'number') totalCount = res.totalCount;
      if (!records.length) break;
      all.push(...records);
      onProgress?.({ stage: `正在读取 OPPO 便签目录（已获取 ${all.length}/${Number.isFinite(totalCount) ? totalCount : all.length} 条）...`, current: 0, total: 0 });
      if (records.length < pageSize) break;
      pageNo++;
      await sleep(220);
    }
    return all;
  }

  async downloadAttachment(ocloudId) {
    const cleanId = String(ocloudId || '').replace(/^\//, '');
    const url = `${this.apiBase}/web/note/v2/file-download/${encodeURIComponent(cleanId)}`;
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await this._oppoFetch(url, { method: 'GET' });
      if (!res.ok) {
        if (attempt === 2) throw new Error(`HTTP ${res.status}`);
        await sleep(2500 * (attempt + 1));
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      return { buf, size: buf.length, magic: detectMagic(buf) };
    }
    throw new Error('OPPO 附件下载失败');
  }

  async exportNotes({ exportDir, mode = 'all', autoConvertHeic = true, onProgress, isCancelled }) {
    fs.mkdirSync(exportDir, { recursive: true });
    const notesDir = path.join(exportDir, 'notes');
    const imagesDir = path.join(exportDir, 'images');
    const rawHeicDir = path.join(exportDir, 'images_heic_raw');
    const otherFilesDir = path.join(exportDir, 'other_files');
    fs.mkdirSync(notesDir, { recursive: true });
    fs.mkdirSync(imagesDir, { recursive: true });
    fs.mkdirSync(otherFilesDir, { recursive: true });

    const progressPath = path.join(exportDir, 'progress.json');
    const foldersPath = path.join(exportDir, 'folders.json');
    const summaryPath = path.join(exportDir, 'summary.json');

    onProgress?.({ stage: '正在读取 OPPO 便签分组与列表...', current: 0, total: 0 });
    const oppoGroups = await this.listGroups();
    const folders = {};
    for (const g of oppoGroups) {
      if (g.groupGuid && g.groupName && !g.systemGroupKey) {
        folders[g.groupGuid] = g.groupName.trim();
      }
    }
    writeJson(foldersPath, folders);

    const allRows = await this.listAllNotes(onProgress);
    const rowById = new Map(allRows.map(r => [r.recordId || r.id, r]));
    const progress = readJson(progressPath, { sourcePlatform: 'oppo', done: {}, failed: {} });

    let targets = [];
    if (mode === 'test') {
      const pending = allRows.filter(r => !progress.done[r.recordId || r.id]);
      const withImg = pending.filter(r => (r.attachments && r.attachments.length > 0) || r.imgLink).slice(0, 3);
      const textOnly = pending.filter(r => !withImg.includes(r)).slice(0, 5 - withImg.length);
      targets = [...withImg, ...textOnly];
    } else if (mode === 'patch') {
      const needIds = new Set(allRows.filter(r => !progress.done[r.recordId || r.id]).map(r => r.recordId || r.id));
      for (const f of fs.readdirSync(notesDir)) {
        if (!f.endsWith('.json')) continue;
        try {
          const n = JSON.parse(fs.readFileSync(path.join(notesDir, f), 'utf8'));
          if ((n.attachments || []).some(a => a.ok === false)) needIds.add(n.guid);
        } catch {}
      }
      targets = [...needIds].map(id => rowById.get(id)).filter(Boolean);
    } else {
      targets = allRows.filter(r => !progress.done[r.recordId || r.id]);
    }

    if (!targets.length) {
      const s = {
        sourcePlatform: 'oppo',
        totalInCloud: allRows.length,
        totalDone: Object.keys(progress.done).length,
        totalFailed: Object.keys(progress.failed).length,
        thisRunOk: 0, thisRunFail: 0, imgOk: 0, heicConverted: 0, imgFail: 0, nonImageFiles: []
      };
      onProgress?.({ stage: `全部 ${allRows.length} 条 OPPO 便签均已导出完成！`, current: allRows.length, total: allRows.length, done: true, summary: s });
      return s;
    }

    let okCount = 0, failCount = 0, imgOk = 0, imgFail = 0, heicConverted = 0, consecFail = 0;
    const nonImageFiles = [];

    for (let idx = 0; idx < targets.length; idx++) {
      if (isCancelled?.()) {
        onProgress?.({ log: `已暂停导出。本次成功 ${okCount} 条，累计 ${Object.keys(progress.done).length}/${allRows.length}。` });
        break;
      }
      const row = targets[idx];
      const recordId = row.recordId || row.id;
      const version = row.version ?? 0;

      onProgress?.({
        stage: `正在导出 OPPO 便签 [${idx + 1}/${targets.length}]（累计 ${Object.keys(progress.done).length}/${allRows.length}）`,
        current: idx + 1,
        total: targets.length,
        okCount, failCount, imgOk, heicConverted, imgFail
      });

      try {
        let detail = row;
        try {
          const full = await this.postEncrypted(`/web/note/v2/info?recordId=${encodeURIComponent(recordId)}&version=${encodeURIComponent(version)}`, {
            recordId, version
          });
          if (full && typeof full === 'object') detail = { ...row, ...full };
        } catch {}

        const title = norm(stripTagsKeepBr(detail.rawTitle || '')) || '无标题';
        const folderId = detail.groupGuid || '';
        const folderName = folders[folderId] || '';
        const rawAtts = Array.isArray(detail.attachments) ? detail.attachments : [];
        const { blocks, unknownElements, formatHints } = parseOppoHtmlToBlocks(detail.rawText || '', rawAtts);
        const savedAtts = [];

        for (const att of rawAtts) {
          const attId = String(att.id || '');
          const ocloudId = String(att.url || '').replace(/^\//, '');
          if (!ocloudId) {
            if (att.type !== 0) {
              savedAtts.push({ usage: attId, assetId: attId, isImage: false, ok: true, magic: 'other', size: 0 });
              nonImageFiles.push({ folder: folderName, title, file: `OPPO附件(${attId}, type=${att.type})`, savedTo: '(仅云端元数据)', size: 0 });
            }
            continue;
          }

          try {
            const dl = await this.downloadAttachment(ocloudId);
            const isImg = att.type === 0 && ['png', 'jpg', 'gif', 'webp', 'heic'].includes(dl.magic);
            if (isImg) {
              let finalBuf = dl.buf;
              let finalMagic = dl.magic;
              const ext = finalMagic === 'heic' && autoConvertHeic ? 'jpg' : finalMagic;
              const localName = `${safeName(recordId).slice(0, 10)}_${safeName(attId)}.${ext}`;
              if (dl.magic === 'heic' && autoConvertHeic) {
                fs.mkdirSync(rawHeicDir, { recursive: true });
                fs.writeFileSync(path.join(rawHeicDir, `${safeName(recordId).slice(0, 10)}_${safeName(attId)}.heic`), dl.buf);
                const conv = await convertHeicToJpg(dl.buf);
                finalBuf = conv.buf;
                finalMagic = 'jpg';
                heicConverted++;
              }
              fs.writeFileSync(path.join(imagesDir, localName), finalBuf);
              savedAtts.push({
                usage: attId,
                assetId: ocloudId,
                localFile: `images/${localName}`,
                size: finalBuf.length,
                origSize: dl.size,
                magic: finalMagic,
                origMagic: dl.magic,
                isImage: true,
                ok: true
              });
              imgOk++;
            } else {
              const localName = `${safeName(recordId).slice(0, 10)}_${safeName(attId)}.bin`;
              fs.writeFileSync(path.join(otherFilesDir, localName), dl.buf);
              savedAtts.push({
                usage: attId,
                assetId: ocloudId,
                localFile: `other_files/${localName}`,
                size: dl.size,
                magic: dl.magic,
                isImage: false,
                ok: true
              });
              nonImageFiles.push({
                folder: folderName,
                title,
                file: `OPPO附件(${attId}, type=${att.type})`,
                savedTo: `other_files/${localName}`,
                size: dl.size
              });
              onProgress?.({ log: `📄 发现 OPPO 非图片附件（已备份至 other_files）：[${folderName || '默认'}] ${title}` });
            }
            await sleep(220 + Math.floor(Math.random() * 140));
          } catch (ie) {
            savedAtts.push({ usage: attId, assetId: ocloudId, ok: false, error: String(ie.message || ie) });
            imgFail++;
            onProgress?.({ log: `⚠️ OPPO 附件下载失败 (${title} / ${attId}): ${ie.message}` });
          }
        }

        const noteObj = {
          sourcePlatform: 'oppo',
          guid: recordId,
          kind: 'oppo_v2',
          etag: String(version),
          title,
          folderId,
          folderName,
          created: detail.createTime || detail.updateTime || 0,
          modified: detail.updateTime || detail.createTime || 0,
          favorite: detail.topTime ? 1 : 0,
          delete_flag: 0,
          has_todo: blocks.some(b => b.type === 'todo') ? 1 : 0,
          blocks,
          attachments: savedAtts,
          unknownElements,
          formatHints,
          html_content: detail.rawText || ''
        };

        writeJson(path.join(notesDir, `${safeName(recordId)}.json`), noteObj);
        progress.done[recordId] = { blocks: blocks.length, images: savedAtts.filter(a => a.ok && a.isImage).length };
        delete progress.failed[recordId];
        writeJson(progressPath, progress);
        okCount++; consecFail = 0;
      } catch (e) {
        failCount++; consecFail++;
        progress.failed[recordId] = String(e.message || e);
        writeJson(progressPath, progress);
        onProgress?.({ log: `❌ OPPO 导出失败 (${String(recordId).slice(0, 10)}): ${e.message}` });
        if (consecFail >= 5) {
          onProgress?.({ log: '⚠️ 连续失败 5 次，已自动暂停，请检查 OPPO 登录状态后继续。' });
          break;
        }
      }
      await sleep(360 + Math.floor(Math.random() * 180));
    }

    const summary = {
      sourcePlatform: 'oppo',
      mode,
      totalInCloud: allRows.length,
      totalDone: Object.keys(progress.done).length,
      totalFailed: Object.keys(progress.failed).length,
      thisRunOk: okCount,
      thisRunFail: failCount,
      imgOk,
      heicConverted,
      imgFail,
      foldersCount: Object.keys(folders).length,
      nonImageFiles,
      sampleErrors: Object.values(progress.failed).slice(0, 5)
    };
    writeJson(summaryPath, summary);
    return summary;
  }

  async getGroupConflicts(exportDir) {
    const analysis = analyzeLocalExport(exportDir);
    const oppoGroups = await this.listGroups();
    const oppoCustomByName = new Map();
    for (const g of oppoGroups) {
      if (g.groupName && g.groupGuid && !g.systemGroupKey) {
        oppoCustomByName.set(g.groupName.trim(), g);
      }
    }
    const conflicts = [];
    for (const lf of analysis.localFolders) {
      const match = oppoCustomByName.get(lf.name);
      if (match) {
        conflicts.push({
          folderName: lf.name,
          localCount: lf.count,
          oppoGroupGuid: match.groupGuid
        });
      }
    }
    return {
      analysis,
      oppoCustomGroups: [...oppoCustomByName.values()].map(g => ({
        groupGuid: g.groupGuid,
        groupName: g.groupName
      })),
      conflicts
    };
  }

  async deleteTestGroup() {
    const groups = await this.listGroups();
    const target = groups.find(g => (g.groupName || '').trim() === TEST_GROUP_NAME && !g.systemGroupKey);
    if (!target) return { deleted: false, reason: `未找到「${TEST_GROUP_NAME}」分组` };
    await this.postEncrypted('/web/note/v2/delete-group', {
      groupGuid: target.groupGuid,
      version: target.version
    }, false, 1);
    return { deleted: true, groupName: TEST_GROUP_NAME };
  }

  async uploadImage(filePath, nativeImage, autoConvertHeic = true) {
    let buf = fs.readFileSync(filePath);
    const origSize = buf.length;
    let magic = detectMagic(buf);
    if (magic === 'heic') {
      if (!autoConvertHeic) throw new Error('检测到未转换的 HEIC 图片');
      const conv = await convertHeicToJpg(buf);
      buf = conv.buf;
      magic = 'jpg';
    }
    const info = magicToMime(magic);
    if (!info) return null;

    let { mime, ext } = info;
    let compressedInfo = null;
    if (buf.length > 3900000) {
      const beforeComp = buf.length;
      const compressed = compressIfLarge(buf, mime, nativeImage, 3900000);
      buf = compressed.buf;
      mime = compressed.mime;
      if (mime === 'image/jpeg') ext = 'jpg';
      if (buf.length !== beforeComp) {
        compressedInfo = { origSize: Math.max(origSize, beforeComp), finalSize: buf.length };
      }
    }

    const fileMd5 = md5Hex(buf);
    const prepRes = await this._oppoFetch(`${this.apiBase}/web/note/v2/prepare-file-upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json;charset=UTF-8'
      },
      body: JSON.stringify({ fileSize: buf.length, fileMd5 })
    });
    const prep = await prepRes.json();
    if (prep.code !== 0 || !prep.data?.applyResult) {
      throw new Error(`prepare-file-upload失败: ${prep.code} ${prep.msg || ''}`);
    }
    if (prep.data.existingFile && prep.data.ocloudId && prep.data.id) {
      return {
        attachment: { id: prep.data.id, type: 0, checkPayload: prep.data.checkPayload || '', url: '/' + prep.data.ocloudId },
        compressedInfo
      };
    }

    const baseName = path.basename(filePath).replace(/\.[^.]+$/, '') + '.' + ext;
    const fd = new FormData();
    fd.append('file', new Blob([buf], { type: mime }), baseName);
    fd.append('applyId', prep.data.applyId);
    fd.append('fileMd5', fileMd5);

    const upRes = await this._oppoFetch(`${this.apiBase}/web/note/v2/small-file-upload`, {
      method: 'POST',
      body: fd
    });
    const up = await upRes.json();
    if (up.code !== 0 || !up.data?.ocloudId || !up.data?.id) {
      throw new Error(`small-file-upload失败: ${up.code} ${up.msg || ''}`);
    }
    return {
      attachment: { id: up.data.id, type: 0, checkPayload: up.data.checkPayload || '', url: '/' + up.data.ocloudId },
      compressedInfo
    };
  }

  async importNotes({ exportDir, testMode = false, testGuids = null, options = {}, nativeImage, onProgress, isCancelled }) {
    const {
      preferOriginal = true,
      appendTime = false,
      nativeTodos = true,
      fixTodos = true,
      autoConvertHeic = true,
      groupConflictStrategy = 'suffix', // 'suffix' | 'merge'
      groupConflictSuffix = '（华为迁移）',
      groupOverrides = {}
    } = options;
    const useNativeTodos = nativeTodos !== false && fixTodos !== false;

    const notesDir = path.join(exportDir, 'notes');
    const progressPath = path.join(exportDir, 'oppo_progress.json');
    if (!fs.existsSync(notesDir)) throw new Error(`找不到导出目录中的 notes 文件夹: ${notesDir}`);

    const progress = readJson(progressPath, { migrated: {}, failed: {}, groups: {} });
    onProgress?.({ stage: '正在扫描本地华为笔记并校验分类...', current: 0, total: 0 });

    const analysis = analyzeLocalExport(exportDir);
    const allNotes = [];
    for (const f of fs.readdirSync(notesDir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const n = JSON.parse(fs.readFileSync(path.join(notesDir, f), 'utf8'));
        if (n.delete_flag === 0 || n.delete_flag == null) allNotes.push(n);
      } catch {}
    }
    // 按原时间从旧到新排序写入，迁完后最新笔记自然排在最前
    allNotes.sort((a, b) => (a.modified || a.created || 0) - (b.modified || b.created || 0));
    const noteByGuid = new Map(allNotes.map(n => [n.guid, n]));

    const oppoGroups = await this.listGroups();
    const groupByName = new Map();
    const existingOppoNames = new Set();
    let ungroupedGuid = DEFAULT_GROUP_GUID;
    for (const g of oppoGroups) {
      if (g.groupName && g.groupGuid) {
        const cleanName = g.groupName.trim();
        groupByName.set(cleanName, g.groupGuid);
        if (!g.systemGroupKey) existingOppoNames.add(cleanName);
      }
      if (g.systemGroupKey === 'ungrouped' || g.groupName === '未分类') ungroupedGuid = g.groupGuid;
    }

    const createOrGetGroup = async (name) => {
      if (groupByName.has(name)) return groupByName.get(name);
      const created = await this.postEncrypted('/web/note/v2/add-group', {
        groupName: name,
        extra: JSON.stringify({ pureCover: 'img_cover_yellow', cover: 'img_cover_1' })
      });
      const guid = created?.groupGuid || ungroupedGuid;
      groupByName.set(name, guid);
      await sleep(350);
      return guid;
    };

    const resolvedGroupLog = new Map();
    const ensureGroup = async (folderName) => {
      if (testMode) return createOrGetGroup(TEST_GROUP_NAME);
      const clean = (folderName || '').trim();
      if (DEFAULT_FOLDER_NAMES.has(clean)) return ungroupedGuid;

      // 断点续传：如本轮之前已确定过映射并记录在 progress.groups，直接沿用
      if (progress.groups[clean]) {
        const saved = progress.groups[clean];
        return typeof saved === 'string' ? saved : saved.guid;
      }

      let targetName = clean;
      const ov = groupOverrides[clean];
      const isConflict = existingOppoNames.has(clean);

      if (ov && ov.action === 'merge' && groupByName.has(clean)) {
        targetName = clean;
      } else if (ov && ov.action === 'rename' && ov.targetName && ov.targetName.trim()) {
        targetName = ov.targetName.trim();
      } else if (isConflict) {
        if (groupConflictStrategy === 'merge') {
          targetName = clean;
        } else {
          const sfx = groupConflictSuffix || '（华为迁移）';
          targetName = `${clean}${sfx}`;
        }
      }

      const guid = await createOrGetGroup(targetName);
      progress.groups[clean] = { guid, targetName, conflicted: isConflict };
      writeJson(progressPath, progress);

      if (!resolvedGroupLog.has(clean)) {
        resolvedGroupLog.set(clean, targetName);
        if (isConflict) {
          onProgress?.({
            log: targetName === clean
              ? `📂 同名分组「${clean}」：按策略合并到 OPPO 现有同名分组`
              : `📂 同名分组「${clean}」：为避免混杂，已迁入新建分组「${targetName}」`
          });
        }
      }
      return guid;
    };

    // 决定待迁移列表：试迁模式自动覆盖全部存在的笔记类型
    let targets = [];
    const sampleMetaByGuid = new Map();
    if (testMode) {
      for (const s of analysis.representativeSamples) sampleMetaByGuid.set(s.guid, s);
      if (Array.isArray(testGuids) && testGuids.length) {
        targets = testGuids.map(g => noteByGuid.get(g)).filter(Boolean);
      } else {
        targets = analysis.representativeSamples.map(s => noteByGuid.get(s.guid)).filter(Boolean);
      }
      if (!targets.length) targets = allNotes.slice(-3);
      onProgress?.({
        log: `🧪 全类型代表试迁已自动检索出 ${targets.length} 条覆盖样本，将写入「${TEST_GROUP_NAME}」分组供核对。`
      });
    } else {
      targets = allNotes.filter(n => !progress.migrated[n.guid]);
    }

    if (!targets.length) {
      const auditReport = buildAuditReport({ exportDir, analysis, runtimeRecords: [] });
      const s = {
        testMode,
        totalLocalNotes: allNotes.length,
        okCount: 0,
        failCount: 0,
        imgOk: 0,
        imgFail: 0,
        totalMigrated: Object.keys(progress.migrated).length,
        auditReport
      };
      onProgress?.({ stage: `所有 ${allNotes.length} 条本地笔记都已迁移完成！`, current: allNotes.length, total: allNotes.length, done: true, summary: s });
      return s;
    }

    let okCount = 0, failCount = 0, imgOk = 0, imgFail = 0, consecFail = 0;
    const runtimeRecords = [];
    const testResults = [];

    for (let i = 0; i < targets.length; i++) {
      if (isCancelled?.()) {
        onProgress?.({ log: `已暂停迁移。本次成功 ${okCount} 条，累计已迁 ${Object.keys(progress.migrated).length}/${allNotes.length}。` });
        break;
      }
      const note = targets[i];
      const noteTitle = note.title || '无标题';
      const noteFolder = note.folderName || '默认';
      onProgress?.({
        stage: `${testMode ? '全类型代表试迁' : '正在迁入 OPPO 便签'} [${i + 1}/${targets.length}]（累计 ${Object.keys(progress.migrated).length}/${allNotes.length}）`,
        current: i + 1,
        total: targets.length,
        okCount, failCount, imgOk, imgFail
      });

      try {
        const targetGroupGuid = await ensureGroup(note.folderName);
        const uploadedList = [];
        const uploadedByUsage = new Map();
        const blockImgSet = new Set((note.blocks || []).filter(b => b.type === 'image').map(b => b.fileName));
        const origByBase = new Map();
        if (preferOriginal) {
          for (const att of (note.attachments || [])) {
            if (att.ok && att.isImage !== false && att.localFile && (att.usage || '').includes('_original')) {
              origByBase.set(att.usage.replace('_original', ''), att);
            }
          }
        }

        for (const att of (note.attachments || [])) {
          if (!att.ok || att.isImage === false || !att.localFile || !att.localFile.startsWith('images/')) continue;
          const u = att.usage || '';
          if (u.includes('_original') && blockImgSet.has(u.replace('_original', ''))) continue;
          if (/dark-graffiti\./i.test(u)) continue;
          const srcAtt = (preferOriginal && origByBase.get(u)) || att;
          const absImgPath = path.join(exportDir, srcAtt.localFile);
          if (!fs.existsSync(absImgPath)) {
            runtimeRecords.push({
              guid: note.guid, folder: noteFolder, title: noteTitle,
              severity: 'error', category: '图片缺失',
              detail: `本地缺少图片文件：${srcAtt.localFile}`
            });
            continue;
          }
          try {
            const upRes = await this.uploadImage(absImgPath, nativeImage, autoConvertHeic);
            if (!upRes) {
              runtimeRecords.push({
                guid: note.guid, folder: noteFolder, title: noteTitle,
                severity: 'warning', category: '非标准图片跳过',
                detail: `附件 ${u} 非标准可显示图片格式，已跳过`
              });
              continue;
            }
            uploadedList.push(upRes.attachment);
            if (u) uploadedByUsage.set(u, upRes.attachment);
            if (upRes.compressedInfo) {
              runtimeRecords.push({
                guid: note.guid, folder: noteFolder, title: noteTitle,
                severity: 'warning', category: '大图保真压缩',
                detail: `图片 ${u} 超过 OPPO 4MB 单图限制，已保真压缩（${fmtMB(upRes.compressedInfo.origSize)} → ${fmtMB(upRes.compressedInfo.finalSize)}）`
              });
            }
            imgOk++;
            await sleep(320 + Math.floor(Math.random() * 180));
          } catch (ie) {
            imgFail++;
            onProgress?.({ log: `⚠️ 图片上传失败 (${noteTitle} / ${u}): ${ie.message}` });
            runtimeRecords.push({
              guid: note.guid, folder: noteFolder, title: noteTitle,
              severity: 'error', category: '图片上传失败',
              detail: `图片 ${u} 上传失败：${ie.message}`
            });
          }
        }

        const { rawTitle, rawText } = buildOppoHtml(note, uploadedByUsage, {
          appendTime,
          nativeTodos: useNativeTodos
        });
        const needsTwoStep = uploadedList.some(a => !a.checkPayload);
        let createdNote;
        if (needsTwoStep) {
          const empty = await this.postEncrypted('/web/note/v2/add', {
            category: 2, groupGuid: targetGroupGuid, rawTitle: '', rawText: ''
          });
          createdNote = await this.postEncrypted(`/web/note/v2/edit?recordId=${encodeURIComponent(empty.recordId)}&version=${encodeURIComponent(empty.version)}`, {
            recordId: empty.recordId,
            version: empty.version,
            operatorType: 'modify',
            hypertext: { category: 2, groupGuid: targetGroupGuid, rawTitle, rawText, attachments: uploadedList, attachmentExtra: '' }
          });
        } else {
          createdNote = await this.postEncrypted('/web/note/v2/add', {
            category: 2, groupGuid: targetGroupGuid, rawTitle, rawText,
            attachments: uploadedList, attachmentExtra: ''
          });
        }

        if (testMode) {
          const sm = sampleMetaByGuid.get(note.guid);
          testResults.push({
            guid: note.guid,
            title: noteTitle,
            folderName: noteFolder,
            matchedTypes: sm?.matchedTypes || ['常规样本'],
            ok: true,
            images: uploadedList.length,
            todoCount: (note.blocks || []).filter(b => b.type === 'todo').length,
            warnings: sm?.warnings || []
          });
        } else {
          progress.migrated[note.guid] = {
            recordId: createdNote?.recordId || '',
            version: createdNote?.version ?? null,
            groupGuid: targetGroupGuid,
            folderName: note.folderName || '',
            images: uploadedList.length,
            at: Date.now()
          };
          delete progress.failed[note.guid];
          writeJson(progressPath, progress);
        }
        okCount++; consecFail = 0;
      } catch (e) {
        failCount++; consecFail++;
        const errMsg = String(e.message || e);
        onProgress?.({ log: `❌ 迁移失败 (${noteTitle}): ${errMsg}` });
        runtimeRecords.push({
          guid: note.guid, folder: noteFolder, title: noteTitle,
          severity: 'error', category: '笔记迁移失败',
          detail: errMsg
        });
        if (testMode) {
          const sm = sampleMetaByGuid.get(note.guid);
          testResults.push({
            guid: note.guid,
            title: noteTitle,
            folderName: noteFolder,
            matchedTypes: sm?.matchedTypes || ['常规样本'],
            ok: false,
            error: errMsg
          });
        } else {
          progress.failed[note.guid] = errMsg;
          writeJson(progressPath, progress);
        }
        if (consecFail >= 5) {
          onProgress?.({ log: '⚠️ 连续失败 5 次，已自动暂停，请检查 OPPO 登录状态后继续。' });
          break;
        }
      }
      await sleep(550 + Math.floor(Math.random() * 250));
    }

    // 把历史未能迁移成功的记录也合并进审查报告
    if (!testMode) {
      for (const [guid, err] of Object.entries(progress.failed || {})) {
        const n = noteByGuid.get(guid);
        runtimeRecords.push({
          guid,
          folder: n?.folderName || '未知',
          title: n?.title || `记录 ${guid.slice(0, 12)}`,
          severity: 'error',
          category: '笔记迁移失败',
          detail: String(err)
        });
      }
    }

    const auditReport = buildAuditReport({ exportDir, analysis, runtimeRecords });

    return {
      testMode,
      testGroupName: testMode ? TEST_GROUP_NAME : undefined,
      testResults: testMode ? testResults : undefined,
      totalLocalNotes: allNotes.length,
      okCount,
      failCount,
      imgOk,
      imgFail,
      totalMigrated: Object.keys(progress.migrated).length,
      sampleErrors: Object.values(progress.failed).slice(0, 5),
      auditReport
    };
  }
}

module.exports = { OppoClient, buildOppoHtml, parseOppoHtmlToBlocks, convertInlineHtmlToOppoLines, TEST_GROUP_NAME };
