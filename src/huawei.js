const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { detectMagic, convertHeicToJpg, compressIfLarge } = require('./image');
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
  writeJson,
  detectHuaweiFormatDiagnostics
} = require('./html-utils');
const { analyzeLocalExport, buildAuditReport } = require('./analyzer');

const HUAWEI_ORIGIN = 'https://cloud.huawei.com';
const HUAWEI_IMAGE_PREFIX = '/data/user/0/com.example.android.notepad/images/';

function parseHtmlBlocks(htmlStr) {
  if (!htmlStr) return [];
  const blocks = [];
  const re = /<element\b([^>]*)>([\s\S]*?)<\/element>/gi;
  let m;
  while ((m = re.exec(htmlStr)) !== null) {
    const attrs = m[1] || '';
    const inner = m[2] || '';
    const tm = attrs.match(/\btype\s*=\s*["']([^"']+)["']/i);
    const t = tm ? tm[1] : 'Text';

    if (t === 'Attachment') {
      const raw = stripTagsKeepBr(inner).trim();
      const fileName = raw.split('|').pop().split('/').pop().trim();
      if (fileName) blocks.push({ type: 'image', fileName });
    } else if (t === 'File') {
      const raw = stripTagsKeepBr(inner).trim();
      const fileName = raw.split('|').pop().split('/').pop().trim();
      if (fileName) blocks.push({ type: 'file', fileName });
    } else if (t === 'Bullet') {
      const raw = stripTagsKeepBr(inner);
      const hasInline = /<(b|strong|i|em|u|s|strike|del|a)\b/i.test(inner);
      const bm = raw.match(/^([01])\|?([\s\S]*)$/);
      if (bm) {
        const blk = { type: 'todo', checked: bm[1] === '1', text: bm[2] };
        if (hasInline) blk.rawHtml = inner.replace(/^(\s*(?:<[^>]+>\s*)*)[01]\|?/, '$1');
        blocks.push(blk);
      } else {
        const blk = { type: 'todo', checked: false, text: raw };
        if (hasInline) blk.rawHtml = inner;
        blocks.push(blk);
      }
    } else {
      const blk = { type: 'text', text: stripTagsKeepBr(inner) };
      if (/<(b|strong|i|em|u|s|strike|del|a)\b/i.test(inner)) blk.rawHtml = inner;
      blocks.push(blk);
    }
  }
  if (!blocks.length) {
    const txt = stripTagsKeepBr(htmlStr).trim();
    if (txt) blocks.push({ type: 'text', text: txt });
  }
  return blocks;
}

function extractTitle(content, blocks) {
  const hasHwFont = String(content.html_content || '').startsWith('<note><element type="Text"><hw_font');
  if (hasHwFont && blocks[0]?.type === 'text' && norm(blocks[0].text)) {
    return norm(blocks[0].text);
  }
  try {
    const d5 = typeof content.data5 === 'string' && content.data5 ? JSON.parse(content.data5) : content.data5;
    if (d5 && d5.data2 === 'edit' && d5.data1) return norm(d5.data1);
  } catch {}
  return norm(content.title || '');
}

/**
 * 将规范化行内 HTML（<b>/<i>/<u>/<s>/<a href>）转为华为兼容的安全行内片段
 */
function sanitizeInlineForHuawei(rawHtml) {
  const tokenRe = /<(\/?)([a-zA-Z0-9_-]+)([^>]*)>|([^<]+)/g;
  const stack = [];
  let out = '';
  let m;
  while ((m = tokenRe.exec(String(rawHtml || ''))) !== null) {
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
      } else if (['b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del'].includes(tag)) {
        const mapped = (tag === 'strong' ? 'b' : tag === 'em' ? 'i' : (tag === 'strike' || tag === 'del') ? 's' : tag);
        stack.push(mapped);
        out += `<${mapped}>`;
      } else if (tag === 'a') {
        const hm = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const rawHref = decodeHtmlEntities(hm ? (hm[1] ?? hm[2] ?? hm[3] ?? '') : '').trim();
        if (/^(https?:|mailto:)/i.test(rawHref)) {
          stack.push('a');
          out += `<a href="${escHtml(rawHref)}">`;
        }
      }
    } else {
      const mapped = (tag === 'strong' ? 'b' : tag === 'em' ? 'i' : (tag === 'strike' || tag === 'del') ? 's' : tag);
      for (let idx = stack.length - 1; idx >= 0; idx--) {
        if (stack[idx] === mapped) {
          const popped = stack.splice(idx);
          for (let p = popped.length - 1; p >= 0; p--) out += `</${popped[p]}>`;
          for (let p = 1; p < popped.length; p++) {
            stack.push(popped[p]);
            out += `<${popped[p]}>`;
          }
          break;
        }
      }
    }
  }
  while (stack.length) out += `</${stack.pop()}>`;
  return out;
}

/**
 * 将统一 canonical note 转换为华为备忘录原生 XML (<note><element ...>) 与配套元数据
 * - 标题写入 <element type="Text"><hw_font size ="1.0">标题</hw_font></element> 及 data5.data1
 * - 文本段落保持空行 1:1 对齐，图片前后补 1 个结构性 <br> 与华为原生规范一致
 * - 待办写入原生 <element type="Bullet">0/1内容</element>
 */
function buildHuaweiXml(note, uploadedByUsage, { appendTime = false, nativeTodos = true } = {}) {
  const blocks = note.blocks || [];
  const titleText = norm(note.title) || '无标题';
  let bodyBlocks = blocks;
  if (blocks[0]?.type === 'text' && norm(blocks[0].text) === titleText) {
    bodyBlocks = blocks.slice(1);
  }

  const elements = [
    `<element type="Text"><hw_font size ="1.0">${escHtml(titleText)}</hw_font></element>`
  ];
  const plainLines = [];
  const contentParts = [`Text|${titleText}`];
  const usedNames = new Set();
  let hasTodo = 0;

  let textRun = []; // 连续文本行缓冲
  let prevWasAttachment = false;

  const flushTextRun = (followedByAttachment) => {
    if (!textRun.length) {
      if (prevWasAttachment && followedByAttachment) {
        // 两张连续图片之间插入华为标准单个 <br> 换行（0 空行）
        elements.push('<element type="Text"><br></element>');
      }
      return;
    }
    const prefix = prevWasAttachment ? '<br>' : '';
    const suffix = followedByAttachment ? '<br>' : '';
    const joinedHtml = prefix + textRun.map(r => r.html).join('<br>') + suffix;
    elements.push(`<element type="Text">${joinedHtml}</element>`);
    const plainJoined = textRun.map(r => r.plain).join('\n');
    if (plainJoined.trim()) plainLines.push(plainJoined);
    contentParts.push(`Text|${plainJoined}`);
    textRun = [];
  };

  for (const b of bodyBlocks) {
    if (b.type === 'image') {
      const up = uploadedByUsage.get(b.fileName);
      if (up) {
        flushTextRun(true);
        usedNames.add(up.fileName);
        elements.push(`<element type="Attachment">${HUAWEI_IMAGE_PREFIX}${escHtml(up.fileName)}</element>`);
        contentParts.push(`Attachment|${HUAWEI_IMAGE_PREFIX}${up.fileName}`);
        prevWasAttachment = true;
      }
      continue;
    }
    if (b.type === 'file') continue;

    if (b.type === 'todo') {
      flushTextRun(false);
      prevWasAttachment = false;
      let checked = Boolean(b.checked);
      let raw = String(b.text || '');
      const m = raw.match(/^([01])\|?([\s\S]*)$/);
      if (m) { checked = m[1] === '1'; raw = m[2]; }
      const innerHtml = b.rawHtml ? sanitizeInlineForHuawei(b.rawHtml) : escHtml(raw.replace(/\n+/g, ' '));
      if (nativeTodos) {
        hasTodo = 1;
        elements.push(`<element type="Bullet">${checked ? '1' : '0'}${innerHtml}</element>`);
        contentParts.push(`Bullet|${checked ? '1' : '0'}${raw}`);
      } else {
        const mark = checked ? '☑ ' : '☐ ';
        elements.push(`<element type="Text">${mark}${innerHtml}</element>`);
        contentParts.push(`Text|${mark}${raw}`);
      }
      if (raw.trim()) plainLines.push(raw.trim());
      continue;
    }

    // 普通文本块
    const rawTxt = String(b.text || '').replace(/\r\n?/g, '\n');
    if (b.rawHtml) {
      const htmlLines = sanitizeInlineForHuawei(b.rawHtml).split(/<br\s*\/?>/i);
      const txtLines = rawTxt.split('\n');
      const len = Math.max(htmlLines.length, txtLines.length);
      for (let i = 0; i < len; i++) {
        textRun.push({ html: htmlLines[i] || '', plain: txtLines[i] || '' });
      }
    } else {
      for (const ln of rawTxt.split('\n')) {
        textRun.push({ html: escHtml(ln), plain: ln });
      }
    }
  }

  // 补挂未在正文引用的上传图片
  const unref = [...uploadedByUsage.values()].filter(up => !usedNames.has(up.fileName));
  if (unref.length) {
    flushTextRun(true);
    for (let i = 0; i < unref.length; i++) {
      if (i > 0) elements.push('<element type="Text"><br></element>');
      elements.push(`<element type="Attachment">${HUAWEI_IMAGE_PREFIX}${escHtml(unref[i].fileName)}</element>`);
      contentParts.push(`Attachment|${HUAWEI_IMAGE_PREFIX}${unref[i].fileName}`);
      prevWasAttachment = true;
    }
  } else {
    // 去掉正文末尾无意义的空行
    while (textRun.length > 0 && textRun[textRun.length - 1].plain === '' && textRun[textRun.length - 1].html === '') {
      textRun.pop();
    }
    flushTextRun(false);
  }

  if (appendTime) {
    const cTime = fmtTime(note.created);
    const mTime = fmtTime(note.modified);
    if (cTime) {
      const srcLabel = note.sourcePlatform === 'oppo' ? 'OPPO 便签' : '原备忘录';
      const timeLine = mTime && mTime !== cTime ? `原${srcLabel}时间：${cTime}（修改于 ${mTime}）` : `原${srcLabel}时间：${cTime}`;
      const prefix = prevWasAttachment ? '<br>' : '';
      elements.push(`<element type="Text">${prefix}<br>${escHtml(timeLine)}</element>`);
      plainLines.push(timeLine);
    }
  }

  const htmlContent = `<note>${elements.join('')}</note>`;
  const preview = plainLines.join('\n').slice(0, 200);
  const fullTitle = preview ? `${titleText}\n${preview}` : titleText;

  return {
    titleText,
    fullTitle,
    htmlContent,
    content: contentParts.join('\n'),
    hasTodo
  };
}

class HuaweiClient {
  constructor(electronSession) {
    this.session = electronSession;
    this.capturedHdrs = {};
    this.fallbackCsrf = '';
    this.traceSample = '';
    this.fileProxyVersion = '';
    this.ctagNoteInfo = '';
    this.ctagNoteTag = '';
    this.startCursor = '';
    this.discardList = [];
    this._hookSession();
  }

  _hookSession() {
    if (!this.session?.webRequest) return;
    this.session.webRequest.onBeforeSendHeaders(
      { urls: ['https://cloud.huawei.com/notepad/*', 'https://cloud.huawei.com/proxyserver/*', 'https://cloud.huawei.com/nsp/*', 'https://cloud.huawei.com/proxy/*', 'https://cloud.huawei.com/html/*'] },
      (details, callback) => {
        const hdrs = details.requestHeaders || {};
        for (const [k, v] of Object.entries(hdrs)) {
          if (!v) continue;
          const kl = k.toLowerCase();
          if (kl === 'csrftoken') {
            this.fallbackCsrf = v;
          } else if (kl === 'userid') {
            this.capturedHdrs.userId = v;
          } else if (kl === 'x-hw-trace-id') {
            this.traceSample = v;
          } else if (kl === 'version' && details.url.includes('/proxy/v1/')) {
            this.fileProxyVersion = v;
          } else if (kl.startsWith('x-hw-')) {
            this.capturedHdrs[kl] = v;
          }
        }
        callback({ requestHeaders: hdrs });
      }
    );
  }

  resetCapture() {
    this.capturedHdrs = {};
    this.fallbackCsrf = '';
    this.traceSample = '';
    this.fileProxyVersion = '';
    this.ctagNoteInfo = '';
    this.ctagNoteTag = '';
    this.startCursor = '';
    this.discardList = [];
  }

  mkTrace(prefix = '03133') {
    const s = this.traceSample || '';
    const rand = String(Math.floor(100000 + Math.random() * 900000));
    if (s.length >= 16) return s.slice(0, s.length - 6) + rand;
    return `${prefix}_02_${Math.floor(Date.now() / 1000)}_${rand}00`;
  }

  async getFreshCsrf() {
    const cookies = await this.session.cookies.get({ url: HUAWEI_ORIGIN, name: 'CSRFToken' });
    return cookies[0]?.value || this.fallbackCsrf || '';
  }

  async buildHeaders(withTrace = false) {
    const csrf = await this.getFreshCsrf();
    const h = {
      'Accept': 'application/json, text/plain, */*',
      'Content-Type': 'application/json;charset=utf-8',
      'Cache-Control': 'no-cache',
      'Origin': HUAWEI_ORIGIN,
      'Referer': `${HUAWEI_ORIGIN}/home`,
      ...this.capturedHdrs
    };
    if (csrf) h.CSRFToken = csrf;
    if (withTrace) h['x-hw-trace-id'] = this.mkTrace();
    return h;
  }

  async postJson(apiPath, body, withTrace = false, retries = 3) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const headers = await this.buildHeaders(withTrace);
        if (!headers.CSRFToken) throw new Error('尚未登录华为云空间（缺少 CSRFToken）');
        const res = await this.session.fetch(`${HUAWEI_ORIGIN}${apiPath}`, {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify(body)
        });
        if (res.status === 429 || res.status >= 500) throw new Error(`[${apiPath}] HTTP ${res.status}`);
        const json = await res.json();
        const ok = json?.Result?.code === '0' || json?.code === '0' || (json?.uuid && !json?.Result);
        if (!ok) {
          const msg = json?.Result?.desc || json?.info || JSON.stringify(json).slice(0, 160);
          throw new Error(`[${apiPath}] code=${json?.Result?.code ?? json?.code} ${msg}`);
        }
        if (json?.ctagNoteInfo) this.ctagNoteInfo = json.ctagNoteInfo;
        if (json?.ctagNoteTag) this.ctagNoteTag = json.ctagNoteTag;
        if (json?.startCursor) this.startCursor = json.startCursor;
        if (Array.isArray(json?.discardList)) this.discardList = json.discardList;
        if (Array.isArray(json?.rspInfo?.discardList)) this.discardList = json.rspInfo.discardList;
        return json;
      } catch (e) {
        if (attempt === retries) throw e;
        await sleep([4000, 12000, 25000][attempt] || 12000);
      }
    }
  }

  async preProcess(opts = { needToSignUrl: '', httpMethod: 'GET', generateSignFlag: false }) {
    return this.postJson('/proxyserver/driveFileProxy/preProcess', opts, true);
  }

  async listFolders() {
    const tagRes = await this.postJson('/notepad/notetag/query', { index: 0 }, false, 1);
    const list = [];
    for (const item of (tagRes?.rspInfo?.noteList || [])) {
      try {
        const c = JSON.parse(item.data).content || {};
        if (c.delete_flag && c.delete_flag !== 0) continue;
        let name = c.name || '';
        if (!name && c.data3) { try { name = JSON.parse(c.data3).mTagName || ''; } catch {} }
        if (c.uuid && name) {
          list.push({
            uuid: c.uuid,
            guid: item.guid || c.guid || '',
            etag: item.etag || '',
            name: name.trim(),
            user_order: Number(c.user_order || 0)
          });
        }
      } catch {}
    }
    return list;
  }

  async ensureSyncState(force = false) {
    if (force || !this.ctagNoteTag || !this.startCursor) {
      await this.postJson('/notepad/notetag/query', { index: 0, traceId: this.mkTrace('03135') }, false, 1);
    }
    if (force || !this.ctagNoteInfo || !this.startCursor) {
      await this.postJson('/notepad/simplenote/query', { index: 0, status: 0, guids: '', traceId: this.mkTrace('03131') }, false, 1);
    }
  }

  async createFolder(name, userOrder = 72) {
    await this.ensureSyncState();
    const now = Date.now();
    const tagContent = {
      color: '#fa2a2d',
      create_time: now,
      delete_flag: 0,
      name,
      type: 2,
      user_order: userOrder,
      guid: '',
      sort_key: '',
      uuid: 0,
      version: '8',
      last_update_time: now,
      currentNotePadVersion: crypto.randomUUID()
    };
    const res = await this.postJson('/notepad/notetag/create', {
      ctagNoteInfo: this.ctagNoteInfo,
      ctagNoteTag: this.ctagNoteTag,
      startCursor: this.startCursor,
      reqInfo: {
        data: JSON.stringify({ content: tagContent })
      },
      traceId: this.mkTrace('03132')
    });
    const info = res?.rspInfo || res || {};
    let uuid = info.uuid || '';
    if (!uuid && typeof info.data === 'string') {
      try { uuid = JSON.parse(info.data)?.content?.uuid || ''; } catch {}
    }
    return {
      uuid,
      guid: info.guid || '',
      etag: info.etag || '',
      name
    };
  }

  async deleteTestGroup() {
    await this.ensureSyncState(true);
    const folders = await this.listFolders();
    const target = folders.find(f => f.name === TEST_GROUP_NAME);
    if (!target) return { deleted: false, reason: `华为备忘录中未找到「${TEST_GROUP_NAME}」分组` };

    // 先彻底删除该测试分组内的试迁笔记，避免残留到「未分类」
    try {
      const listRes = await this.postJson('/notepad/simplenote/query', { index: 0, status: 0, guids: '', traceId: this.mkTrace('03131') }, false, 1);
      const testNotes = [];
      for (const item of (listRes?.rspInfo?.noteList || [])) {
        let tagId = item.tag_id || '';
        let uuid = item.uuid || '';
        if (!tagId && typeof item.data === 'string') {
          try {
            const d = JSON.parse(item.data);
            tagId = d.tag_id || d.content?.tag_id || '';
            if (!uuid) uuid = d.uuid || d.content?.uuid || '';
          } catch {}
        }
        if (tagId && tagId === target.uuid && item.guid) {
          testNotes.push({ guid: item.guid, uuid, kind: item.kind || 'note' });
        }
      }
      if (testNotes.length > 0) {
        await this.postJson('/notepad/note/hardDeleteNote', {
          ctagNoteInfo: this.ctagNoteInfo,
          ctagNoteTag: this.ctagNoteTag,
          startCursor: this.startCursor,
          discardList: this.discardList || [],
          notepadInfoList: testNotes,
          traceId: this.mkTrace('03134')
        }, false, 1);
      }
    } catch {}

    await this.postJson('/notepad/notetag/delete', {
      notepadInfoList: [{ guid: target.guid }],
      ctagNoteInfo: this.ctagNoteInfo,
      ctagNoteTag: this.ctagNoteTag,
      startCursor: this.startCursor,
      traceId: this.mkTrace('03138')
    }, false, 1);
    return { deleted: true, groupName: TEST_GROUP_NAME };
  }

  async getGroupConflicts(exportDir) {
    const analysis = analyzeLocalExport(exportDir);
    await this.ensureSyncState(true);
    const hwFolders = await this.listFolders();
    const hwByName = new Map(hwFolders.map(f => [f.name, f]));
    const conflicts = [];
    for (const lf of analysis.localFolders) {
      const match = hwByName.get(lf.name);
      if (match) {
        conflicts.push({
          folderName: lf.name,
          localCount: lf.count,
          targetGroupId: match.uuid
        });
      }
    }
    return {
      analysis,
      targetCustomGroups: hwFolders.map(f => ({ groupGuid: f.uuid, groupName: f.name })),
      conflicts
    };
  }

  async downloadAttachment(kind, guid, att) {
    const inner = `/v2/dataSync/callback/v1/1001/kind/${encodeURIComponent(kind)}/record/${encodeURIComponent(guid)}/assets/${encodeURIComponent(att.assetId)}/revisions/${encodeURIComponent(att.versionId)}`;
    const url = `${HUAWEI_ORIGIN}/proxy/v1/download/${encodeURIComponent(inner)}`;
    const dlHeaders = {
      'Referer': `${HUAWEI_ORIGIN}/home`,
      'x-hw-trace-id': this.mkTrace()
    };
    if (this.capturedHdrs['x-hw-client-mode']) dlHeaders['x-hw-client-mode'] = this.capturedHdrs['x-hw-client-mode'];
    if (this.capturedHdrs['x-hw-os-brand']) dlHeaders['x-hw-os-brand'] = this.capturedHdrs['x-hw-os-brand'];

    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await this.session.fetch(url, { method: 'GET', credentials: 'include', headers: dlHeaders });
      if (res.status === 401 || res.status === 403) {
        await this.preProcess();
        await sleep(1000);
        continue;
      }
      if (!res.ok) {
        if (attempt === 2) throw new Error(`HTTP ${res.status}`);
        await sleep(3000 * (attempt + 1));
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      return { buf, size: buf.length, magic: detectMagic(buf) };
    }
    throw new Error('附件下载重试失败');
  }

  async uploadImageToNote({ kind = 'note', noteGuid, noteUuid, absImgPath, nativeImage, autoConvertHeic = true }) {
    let buf = fs.readFileSync(absImgPath);
    const origSize = buf.length;
    let magic = detectMagic(buf);
    if (magic === 'heic') {
      if (!autoConvertHeic) throw new Error('检测到未转换的 HEIC 图片');
      const conv = await convertHeicToJpg(buf);
      buf = conv.buf;
      magic = 'jpg';
    }
    if (!['jpg', 'png', 'gif', 'webp'].includes(magic)) return null;

    // 华为原生支持 JPG 与 PNG（单图 <= 10 MB）；保留原图无损直传，仅将 WebP/GIF/HEIC 转为高画质 JPG
    let width = 800;
    let height = 600;
    let compressedInfo = null;
    let mime = magic === 'png' ? 'image/png' : 'image/jpeg';
    let ext = magic === 'png' ? 'png' : 'jpg';
    const img = nativeImage.createFromBuffer(buf);
    if (!img.isEmpty()) {
      const sz = img.getSize();
      if (sz.width > 0 && sz.height > 0) {
        width = sz.width;
        height = sz.height;
      }
      if (magic !== 'jpg' && magic !== 'png') {
        buf = img.toJPEG(95);
        magic = 'jpg';
        mime = 'image/jpeg';
        ext = 'jpg';
      }
      if (buf.length > 9500000) {
        const beforeComp = buf.length;
        const comp = compressIfLarge(buf, mime, nativeImage, 9500000);
        buf = comp.buf;
        mime = comp.mime || 'image/jpeg';
        ext = mime === 'image/png' ? 'png' : 'jpg';
        if (buf.length !== beforeComp) {
          compressedInfo = { origSize: Math.max(origSize, beforeComp), finalSize: buf.length };
        }
        const compImg = nativeImage.createFromBuffer(buf);
        if (!compImg.isEmpty()) {
          const csz = compImg.getSize();
          if (csz.width > 0 && csz.height > 0) { width = csz.width; height = csz.height; }
        }
      }
    }

    const prefix = noteUuid || noteGuid || 'note';
    const fileName = `${prefix}_${width}_${height}_${Date.now()}.${ext}`;
    const innerAssetPath = `/v2/1001/${kind}/record/${noteGuid}/usage/${fileName}/assets`;
    const uploadPath = `/proxy/v1/upload/${encodeURIComponent(innerAssetPath)}?uploadType=content&fields=*`;

    const pre = await this.preProcess({
      needToSignUrl: uploadPath,
      httpMethod: 'POST',
      generateSignFlag: true,
      firstUploadFileFlag: true
    });
    const sign = pre?.sign || pre?.data?.sign;
    const lock = pre?.dataSyncUserLock || pre?.data?.dataSyncUserLock || '';
    const ts = pre?.requestTimeStamp || pre?.data?.requestTimeStamp || '';
    if (!sign) throw new Error('华为图片上传签名获取失败（请在华为窗口点开任意 1 条笔记后再试）');

    const csrf = await this.getFreshCsrf();
    const fd = new FormData();
    fd.append('file', new Blob([buf], { type: mime }), fileName);

    const headers = {
      'Origin': HUAWEI_ORIGIN,
      'Referer': `${HUAWEI_ORIGIN}/home`,
      'x-hw-trace-id': this.mkTrace('03133'),
      'x-hw-lock': lock,
      'x-hw-properties': `fileName=${encodeURIComponent(fileName)}&mimeType=${encodeURIComponent(mime)}`,
      'x-hw-signature': sign,
      'x-hw-app-version': this.capturedHdrs['x-hw-app-version'] || '17.1.0.300'
    };
    if (csrf) headers.CSRFToken = csrf;
    if (this.capturedHdrs.userId) headers.userId = this.capturedHdrs.userId;
    if (this.fileProxyVersion) headers.version = this.fileProxyVersion;

    const fullUrl = `${HUAWEI_ORIGIN}${uploadPath}&timeStamp=${encodeURIComponent(ts)}`;
    const res = await this.session.fetch(fullUrl, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: fd
    });
    const j = await res.json().catch(() => ({}));
    const assetId = j?.id || j?.assetId || j?.data?.id || j?.data?.assetId || '';
    if (!res.ok || !assetId) {
      throw new Error(`华为图片上传失败: HTTP ${res.status} ${JSON.stringify(j).slice(0, 140)}`);
    }
    return {
      fileName,
      assetId,
      versionId: j?.versionId || j?.data?.versionId || '',
      compressedInfo
    };
  }

  async checkLogin() {
    try {
      const csrf = await this.getFreshCsrf();
      if (!csrf) return { loggedIn: false, reason: '未检测到登录 Cookie' };
      const tagRes = await this.postJson('/notepad/notetag/query', { index: 0 }, false, 0);
      const listRes = await this.postJson('/notepad/simplenote/query', { index: 0, status: 0, guids: '' }, false, 0);
      const noteCount = (listRes?.rspInfo?.noteList || []).length;
      const folderCount = (tagRes?.rspInfo?.noteList || []).length;
      const hasUserId = Boolean(this.capturedHdrs.userId);
      return {
        loggedIn: true,
        noteCount,
        folderCount,
        hasUserId,
        hint: hasUserId ? '' : '正在自动激活图片权限（若未自动就绪，请在华为窗口内点开任意 1 条笔记）'
      };
    } catch (e) {
      return { loggedIn: false, reason: e.message || String(e) };
    }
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

    onProgress?.({ stage: '正在读取华为备忘录分组与目录...', current: 0, total: 0 });
    const tagRes = await this.postJson('/notepad/notetag/query', { index: 0 });
    const folders = {};
    for (const item of (tagRes?.rspInfo?.noteList || [])) {
      try {
        const c = JSON.parse(item.data).content || {};
        let name = c.name || '';
        if (!name && c.data3) { try { name = JSON.parse(c.data3).mTagName || ''; } catch {} }
        if (c.uuid) folders[c.uuid] = name;
      } catch {}
    }
    writeJson(foldersPath, folders);

    const listRes = await this.postJson('/notepad/simplenote/query', { index: 0, status: 0, guids: '' });
    const startCursor = listRes?.startCursor || tagRes?.startCursor || '';
    const allRows = listRes?.rspInfo?.noteList || [];
    const rowByGuid = new Map(allRows.map(r => [r.guid, r]));
    const progress = readJson(progressPath, { sourcePlatform: 'huawei', done: {}, failed: {} });

    let targets = [];
    if (mode === 'test') {
      const pending = allRows.filter(r => !progress.done[r.guid]);
      const withImg = pending.filter(r => { try { return JSON.parse(r.data).has_attachment === 1; } catch { return false; } }).slice(0, 3);
      const textOnly = pending.filter(r => !withImg.includes(r)).slice(0, 5 - withImg.length);
      targets = [...withImg, ...textOnly];
    } else if (mode === 'patch') {
      const needGuids = new Set(allRows.filter(r => !progress.done[r.guid]).map(r => r.guid));
      for (const f of fs.readdirSync(notesDir)) {
        if (!f.endsWith('.json')) continue;
        try {
          const n = JSON.parse(fs.readFileSync(path.join(notesDir, f), 'utf8'));
          if ((n.attachments || []).some(a => !a.ok)) needGuids.add(n.guid);
        } catch {}
      }
      targets = [...needGuids].map(g => rowByGuid.get(g)).filter(Boolean);
    } else {
      targets = allRows.filter(r => !progress.done[r.guid]);
    }

    if (!targets.length) {
      const s = { sourcePlatform: 'huawei', totalInCloud: allRows.length, totalDone: Object.keys(progress.done).length, totalFailed: Object.keys(progress.failed).length, thisRunOk: 0, thisRunFail: 0, imgOk: 0, heicConverted: 0, imgFail: 0, nonImageFiles: [] };
      onProgress?.({ stage: `全部 ${allRows.length} 条华为备忘录均已导出完成！`, current: allRows.length, total: allRows.length, done: true, summary: s });
      return s;
    }

    let preProcessOk = false;
    try {
      await this.preProcess();
      preProcessOk = true;
    } catch (e) {
      onProgress?.({ log: `⚠️ preProcess 预处理提醒：${e.message}（若含图片下载失败，请在华为窗口内先点开任意 1 条笔记再点“补齐缺失项”）` });
    }

    let okCount = 0, failCount = 0, imgOk = 0, imgFail = 0, heicConverted = 0, consecFail = 0;
    const nonImageFiles = [];

    for (let idx = 0; idx < targets.length; idx++) {
      if (isCancelled?.()) {
        onProgress?.({ log: `已暂停导出。本次成功 ${okCount} 条，累计 ${Object.keys(progress.done).length}/${allRows.length}。` });
        break;
      }
      const row = targets[idx];
      const guid = row.guid;
      const kind = row.kind || 'newnote';

      onProgress?.({
        stage: `正在导出华为备忘录 [${idx + 1}/${targets.length}]（累计 ${Object.keys(progress.done).length}/${allRows.length}）`,
        current: idx + 1,
        total: targets.length,
        okCount, failCount, imgOk, heicConverted, imgFail
      });

      try {
        if (preProcessOk && idx > 0 && idx % 30 === 0) {
          try { await this.preProcess(); } catch {}
        }
        const detailRes = await this.postJson('/notepad/note/query', {
          ctagNoteInfo: '', startCursor, guid, kind, traceId: this.mkTrace()
        });
        const info = detailRes?.rspInfo || {};
        const parsedData = typeof info.data === 'string' ? JSON.parse(info.data) : (info.data || {});
        const content = parsedData.content || {};
        const blocks = parseHtmlBlocks(content.html_content || '');
        const diag = detectHuaweiFormatDiagnostics(content.html_content || '');
        const title = extractTitle(content, blocks);
        const atts = info.attachments || [];
        const savedAtts = [];

        for (const att of atts) {
          const fname = safeName(att.usage || `${att.assetId}.bin`);
          const localName = `${guid.slice(0, 10)}_${fname}`;
          try {
            const dl = await this.downloadAttachment(kind, guid, att);
            const isImg = ['png', 'jpg', 'gif', 'webp', 'heic'].includes(dl.magic);
            if (isImg) {
              let finalBuf = dl.buf;
              let finalMagic = dl.magic;
              if (dl.magic === 'heic' && autoConvertHeic) {
                fs.mkdirSync(rawHeicDir, { recursive: true });
                fs.writeFileSync(path.join(rawHeicDir, localName), dl.buf);
                const conv = await convertHeicToJpg(dl.buf);
                finalBuf = conv.buf;
                finalMagic = 'jpg';
                heicConverted++;
                onProgress?.({ log: `🔄 已将 HEIC 照片完整转为高清 JPG (${conv.engine}): ${att.usage}` });
              }
              fs.writeFileSync(path.join(imagesDir, localName), finalBuf);
              savedAtts.push({
                usage: att.usage, assetId: att.assetId, versionId: att.versionId,
                localFile: `images/${localName}`, size: finalBuf.length, origSize: dl.size,
                magic: finalMagic, origMagic: dl.magic, isImage: true, ok: true
              });
              imgOk++;
            } else {
              fs.writeFileSync(path.join(otherFilesDir, localName), dl.buf);
              savedAtts.push({
                usage: att.usage, assetId: att.assetId, versionId: att.versionId,
                localFile: `other_files/${localName}`, size: dl.size, magic: dl.magic, isImage: false, ok: true
              });
              if (!/sde\.txt$|_\d+_\d+_\d+\.txt$/i.test(att.usage || '')) {
                nonImageFiles.push({
                  folder: folders[content.tag_id] || '',
                  title,
                  file: att.usage,
                  savedTo: `other_files/${localName}`,
                  size: dl.size
                });
                onProgress?.({ log: `📄 发现非图片附件（已备份至 other_files）：[${folders[content.tag_id] || ''}] ${title} -> ${att.usage}` });
              }
            }
            await sleep(240 + Math.floor(Math.random() * 140));
          } catch (ie) {
            savedAtts.push({ usage: att.usage, assetId: att.assetId, versionId: att.versionId, ok: false, error: String(ie.message || ie) });
            imgFail++;
            onProgress?.({ log: `⚠️ 附件下载失败 (${title} / ${att.usage}): ${ie.message}` });
          }
        }

        const noteObj = {
          sourcePlatform: 'huawei',
          guid, kind,
          etag: info.etag || row.etag || '',
          title,
          folderId: content.tag_id || '',
          folderName: folders[content.tag_id] || '',
          created: content.created || 0,
          modified: content.modified || 0,
          favorite: content.favorite || 0,
          delete_flag: content.delete_flag || 0,
          has_todo: content.has_todo || 0,
          blocks,
          attachments: savedAtts,
          unknownElements: diag.unknownElements,
          formatHints: diag.formatHints,
          html_content: content.html_content || ''
        };

        writeJson(path.join(notesDir, `${safeName(guid)}.json`), noteObj);
        progress.done[guid] = { blocks: blocks.length, images: savedAtts.filter(a => a.ok && a.isImage).length };
        delete progress.failed[guid];
        writeJson(progressPath, progress);
        okCount++; consecFail = 0;
      } catch (e) {
        failCount++; consecFail++;
        progress.failed[guid] = String(e.message || e);
        writeJson(progressPath, progress);
        onProgress?.({ log: `❌ 导出失败 (${guid.slice(0, 10)}): ${e.message}` });
        if (consecFail >= 5) {
          onProgress?.({ log: '⚠️ 连续失败 5 次，已自动暂停，请检查登录状态后继续。' });
          break;
        }
      }
      await sleep(420 + Math.floor(Math.random() * 220));
    }

    const summary = {
      sourcePlatform: 'huawei',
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

  async importNotes({ exportDir, testMode = false, testGuids = null, options = {}, nativeImage, onProgress, isCancelled }) {
    const {
      appendTime = false,
      nativeTodos = true,
      fixTodos = true,
      autoConvertHeic = true,
      groupConflictStrategy = 'suffix',
      groupConflictSuffix = '（OPPO迁移）',
      groupOverrides = {}
    } = options;
    const useNativeTodos = nativeTodos !== false && fixTodos !== false;

    const notesDir = path.join(exportDir, 'notes');
    const progressPath = path.join(exportDir, 'huawei_progress.json');
    if (!fs.existsSync(notesDir)) throw new Error(`找不到导出目录中的 notes 文件夹: ${notesDir}`);

    const progress = readJson(progressPath, { migrated: {}, failed: {}, groups: {} });
    onProgress?.({ stage: '正在扫描本地笔记并校验华为分组...', current: 0, total: 0 });

    const analysis = analyzeLocalExport(exportDir);
    const allNotes = [];
    for (const f of fs.readdirSync(notesDir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const n = JSON.parse(fs.readFileSync(path.join(notesDir, f), 'utf8'));
        if (n.delete_flag === 0 || n.delete_flag == null) allNotes.push(n);
      } catch {}
    }
    allNotes.sort((a, b) => (a.modified || a.created || 0) - (b.modified || b.created || 0));
    const noteByGuid = new Map(allNotes.map(n => [n.guid, n]));

    await this.ensureSyncState(true);
    const hwFolders = await this.listFolders();
    const folderByName = new Map();
    const existingHwNames = new Set();
    let maxOrder = 10;
    for (const f of hwFolders) {
      folderByName.set(f.name, f.uuid);
      existingHwNames.add(f.name);
      if (f.user_order > maxOrder) maxOrder = f.user_order;
    }

    const createOrGetFolder = async (name) => {
      if (folderByName.has(name)) return folderByName.get(name);
      maxOrder++;
      const created = await this.createFolder(name, maxOrder);
      const uuid = created.uuid || '';
      if (uuid) folderByName.set(name, uuid);
      await sleep(350);
      return uuid;
    };

    const resolvedGroupLog = new Map();
    const ensureFolder = async (folderName) => {
      if (testMode) return createOrGetFolder(TEST_GROUP_NAME);
      const clean = (folderName || '').trim();
      if (DEFAULT_FOLDER_NAMES.has(clean)) return '';

      if (progress.groups[clean]) {
        const saved = progress.groups[clean];
        return typeof saved === 'string' ? saved : saved.uuid;
      }

      let targetName = clean;
      const ov = groupOverrides[clean];
      const isConflict = existingHwNames.has(clean);

      if (ov && ov.action === 'merge' && folderByName.has(clean)) {
        targetName = clean;
      } else if (ov && ov.action === 'rename' && ov.targetName && ov.targetName.trim()) {
        targetName = ov.targetName.trim();
      } else if (isConflict) {
        if (groupConflictStrategy === 'merge') {
          targetName = clean;
        } else {
          const sfx = groupConflictSuffix || '（OPPO迁移）';
          targetName = `${clean}${sfx}`;
        }
      }

      const uuid = await createOrGetFolder(targetName);
      progress.groups[clean] = { uuid, targetName, conflicted: isConflict };
      writeJson(progressPath, progress);

      if (!resolvedGroupLog.has(clean)) {
        resolvedGroupLog.set(clean, targetName);
        if (isConflict) {
          onProgress?.({
            log: targetName === clean
              ? `📂 同名分组「${clean}」：按策略合并到华为现有同名分组`
              : `📂 同名分组「${clean}」：为避免混杂，已迁入新建分组「${targetName}」`
          });
        }
      }
      return uuid;
    };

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
        log: `🧪 全类型代表试迁已自动检索出 ${targets.length} 条覆盖样本，将写入华为「${TEST_GROUP_NAME}」分组供核对。`
      });
    } else {
      targets = allNotes.filter(n => !progress.migrated[n.guid]);
    }

    if (!targets.length) {
      const auditReport = buildAuditReport({ exportDir, analysis, runtimeRecords: [], directionLabel: 'OPPO 便签 → 华为备忘录' });
      const s = {
        testMode,
        totalLocalNotes: allNotes.length,
        okCount: 0, failCount: 0, imgOk: 0, imgFail: 0,
        totalMigrated: Object.keys(progress.migrated).length,
        auditReport
      };
      onProgress?.({ stage: `所有 ${allNotes.length} 条本地笔记都已迁入华为备忘录！`, current: allNotes.length, total: allNotes.length, done: true, summary: s });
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
        stage: `${testMode ? '全类型代表试迁（写入华为）' : '正在迁入华为备忘录'} [${i + 1}/${targets.length}]（累计 ${Object.keys(progress.migrated).length}/${allNotes.length}）`,
        current: i + 1,
        total: targets.length,
        okCount, failCount, imgOk, imgFail
      });

      try {
        const tagId = await ensureFolder(note.folderName);
        const now = Date.now();
        const createdTs = note.created || now;
        const modifiedTs = note.modified || now;

        const imgAtts = (note.attachments || []).filter(a => a.ok && a.isImage !== false && a.localFile && a.localFile.startsWith('images/'));
        const hasImages = imgAtts.length > 0;

        // 无图笔记直接 1 步创建；含图笔记先建记录拿到 guid/uuid/etag，再上传图片并更新内容
        const initialBuilt = buildHuaweiXml(note, new Map(), { appendTime, nativeTodos: useNativeTodos });
        const createDataObj = {
          guid: '',
          simpleNote: '',
          fileList: [],
          content: {
            filedir: '',
            delete_flag: 0,
            fold_id: 0,
            is_lunar: 0,
            need_reminded: 0,
            prefix_uuid: '',
            unstruct_uuid: '',
            created: createdTs,
            modified: modifiedTs,
            content: initialBuilt.content,
            html_content: initialBuilt.htmlContent,
            title: initialBuilt.fullTitle,
            favorite: note.favorite ? 1 : 0,
            has_todo: initialBuilt.hasTodo,
            tag_id: tagId,
            first_attach_name: '',
            has_attachment: 0,
            has_image: 0,
            unstructure: '[]',
            version: '19',
            data5: JSON.stringify({ data1: initialBuilt.titleText, data2: 'edit', data4: '0' }),
            data6: '0',
            data3: ''
          },
          currentNotePadVersion: crypto.randomUUID()
        };

        const createRes = await this.postJson('/notepad/note/create', {
          reqInfo: {
            kind: 'note',
            data: JSON.stringify(createDataObj),
            simpleNote: ''
          },
          ctagNoteInfo: this.ctagNoteInfo,
          ctagNoteTag: this.ctagNoteTag,
          startCursor: this.startCursor,
          guid: '',
          traceId: this.mkTrace('03131')
        });
        const createdInfo = createRes?.rspInfo || {};
        const newGuid = createdInfo.guid || '';
        const newUuid = createdInfo.uuid || '';
        const newLuid = createdInfo.luid || '';
        const newEtag = createdInfo.etag || '';
        const newKind = createdInfo.kind || 'note';

        const uploadedByUsage = new Map();
        const uploadedList = [];

        if (hasImages && newGuid) {
          for (const att of imgAtts) {
            const absImgPath = path.join(exportDir, att.localFile);
            if (!fs.existsSync(absImgPath)) {
              runtimeRecords.push({
                guid: note.guid, folder: noteFolder, title: noteTitle,
                severity: 'error', category: '图片缺失',
                detail: `本地缺少图片文件：${att.localFile}`
              });
              continue;
            }
            try {
              const up = await this.uploadImageToNote({
                kind: newKind,
                noteGuid: newGuid,
                noteUuid: newUuid,
                absImgPath,
                nativeImage,
                autoConvertHeic
              });
              if (!up) continue;
              uploadedList.push(up);
              if (att.usage) uploadedByUsage.set(att.usage, up);
              if (up.compressedInfo) {
                runtimeRecords.push({
                  guid: note.guid, folder: noteFolder, title: noteTitle,
                  severity: 'warning', category: '大图保真压缩',
                  detail: `图片 ${att.usage || att.localFile} 超过华为 10MB 单图限制，已保真压缩（${fmtMB(up.compressedInfo.origSize)} → ${fmtMB(up.compressedInfo.finalSize)}）`
                });
              }
              imgOk++;
              await sleep(320 + Math.floor(Math.random() * 180));
            } catch (ie) {
              imgFail++;
              onProgress?.({ log: `⚠️ 华为图片上传失败 (${noteTitle} / ${att.usage || att.localFile}): ${ie.message}` });
              runtimeRecords.push({
                guid: note.guid, folder: noteFolder, title: noteTitle,
                severity: 'error', category: '图片上传失败',
                detail: `图片 ${att.usage || att.localFile} 上传至华为失败：${ie.message}`
              });
            }
          }

          if (uploadedList.length > 0) {
            const finalBuilt = buildHuaweiXml(note, uploadedByUsage, { appendTime, nativeTodos: useNativeTodos });
            const fileListArr = uploadedList.map(u => ({ name: u.fileName }));
            const attachmentsArr = uploadedList.map(u => ({
              assetId: u.assetId,
              versionId: u.versionId,
              usage: u.fileName
            }));
            const updateDataObj = {
              guid: newGuid,
              simpleNote: '',
              fileList: fileListArr,
              content: {
                filedir: '',
                delete_flag: 0,
                fold_id: 0,
                is_lunar: 0,
                need_reminded: 0,
                prefix_uuid: newUuid,
                unstruct_uuid: newLuid,
                created: createdTs,
                modified: modifiedTs,
                content: finalBuilt.content,
                html_content: finalBuilt.htmlContent,
                title: finalBuilt.fullTitle,
                favorite: note.favorite ? 1 : 0,
                has_todo: finalBuilt.hasTodo,
                tag_id: tagId,
                first_attach_name: uploadedList[0]?.fileName || '',
                has_attachment: 1,
                has_image: 1,
                unstructure: JSON.stringify(fileListArr),
                version: '19',
                data5: JSON.stringify({ data1: finalBuilt.titleText, data2: 'edit', data4: '0' }),
                data6: '0',
                data3: ''
              },
              currentNotePadVersion: crypto.randomUUID()
            };
            await this.postJson('/notepad/note/update', {
              reqInfo: {
                data: JSON.stringify(updateDataObj),
                guid: newGuid,
                etag: newEtag,
                simpleNote: '',
                attachments: attachmentsArr,
                kind: newKind
              },
              ctagNoteInfo: this.ctagNoteInfo,
              ctagNoteTag: this.ctagNoteTag,
              startCursor: this.startCursor,
              traceId: this.mkTrace('03133')
            });
          }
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
            hwGuid: newGuid,
            tagId,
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
        onProgress?.({ log: `❌ 迁入华为失败 (${noteTitle}): ${errMsg}` });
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
          onProgress?.({ log: '⚠️ 连续失败 5 次，已自动暂停，请检查华为登录状态后继续。' });
          break;
        }
      }
      await sleep(550 + Math.floor(Math.random() * 250));
    }

    if (!testMode) {
      for (const [guid, err] of Object.entries(progress.failed || {})) {
        const n = noteByGuid.get(guid);
        runtimeRecords.push({
          guid,
          folder: n?.folderName || '未知',
          title: n?.title || `记录 ${String(guid).slice(0, 12)}`,
          severity: 'error',
          category: '笔记迁移失败',
          detail: String(err)
        });
      }
    }

    const auditReport = buildAuditReport({
      exportDir,
      analysis,
      runtimeRecords,
      directionLabel: 'OPPO 便签 → 华为备忘录'
    });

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

module.exports = {
  HuaweiClient,
  parseHtmlBlocks,
  buildHuaweiXml,
  decodeHtmlEntities,
  detectFormatDiagnostics: detectHuaweiFormatDiagnostics
};
