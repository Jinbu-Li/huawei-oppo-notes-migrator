const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

function detectMagic(buf) {
  if (!buf || buf.length < 4) return 'other';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return 'png';
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'jpg';
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return 'gif';
  if (buf.length >= 12 && buf[0] === 0x52 && buf[1] === 0x49 && buf[8] === 0x57 && buf[9] === 0x45) return 'webp';
  if (buf.length >= 12 && buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) return 'heic';
  return 'other';
}

function magicToMime(magic) {
  switch (magic) {
    case 'jpg': return { mime: 'image/jpeg', ext: 'jpg' };
    case 'png': return { mime: 'image/png', ext: 'png' };
    case 'gif': return { mime: 'image/gif', ext: 'gif' };
    case 'webp': return { mime: 'image/webp', ext: 'webp' };
    default: return null;
  }
}

async function convertHeicViaFfmpeg(buf) {
  const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const tmpIn = path.join(os.tmpdir(), `h2o_${id}.heic`);
  const tmpOut = path.join(os.tmpdir(), `h2o_${id}.jpg`);
  try {
    fs.writeFileSync(tmpIn, buf);
    // 绝不加 -map 0:v:0，确保完整拼合 HEIC 瓦片网格
    await execFileAsync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', tmpIn, '-frames:v', '1', '-q:v', '2', tmpOut], { timeout: 60000 });
    const out = fs.readFileSync(tmpOut);
    if (out.length > 0 && detectMagic(out) === 'jpg') return out;
    throw new Error('ffmpeg 输出非有效 JPG');
  } finally {
    try { fs.unlinkSync(tmpIn); } catch {}
    try { fs.unlinkSync(tmpOut); } catch {}
  }
}

async function convertHeicToJpg(buf) {
  // 优先使用内置 heic-convert (WASM libheif)，不依赖外部 ffmpeg，跨电脑便携运行
  try {
    const heicConvert = require('heic-convert');
    const out = await heicConvert({ buffer: buf, format: 'JPEG', quality: 0.95 });
    const outBuf = Buffer.isBuffer(out) ? out : Buffer.from(out);
    if (outBuf.length > 0 && detectMagic(outBuf) === 'jpg') {
      return { buf: outBuf, engine: 'libheif' };
    }
  } catch (e) {
    // 若内置解码遇到罕见变体，尝试本机 ffmpeg 兜底
    try {
      const outBuf = await convertHeicViaFfmpeg(buf);
      return { buf: outBuf, engine: 'ffmpeg' };
    } catch (fe) {
      throw new Error(`HEIC 转换失败: libheif(${e.message}) / ffmpeg(${fe.message})`);
    }
  }
  throw new Error('HEIC 转换未生成有效 JPG');
}

function compressIfLarge(buf, mime, nativeImage, limitBytes = 3900000) {
  if (buf.length <= limitBytes) return { buf, mime };
  const img = nativeImage.createFromBuffer(buf);
  if (img.isEmpty()) return { buf, mime };
  const { width, height } = img.getSize();
  if (!width || !height) return { buf, mime };

  // 先在 100% 原分辨率下轻度调 JPEG 质量，避免长截图被缩糊；若极端超大再逐级降缩放，确保必定 <= limitBytes
  let smallest = null;
  for (const scale of [1, 0.85, 0.7, 0.55, 0.42, 0.32, 0.24, 0.18]) {
    const target = scale === 1
      ? img
      : img.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), quality: 'best' });
    const qualities = scale >= 0.7 ? [88, 78, 68] : [78, 68, 56];
    for (const q of qualities) {
      const jpg = target.toJPEG(q);
      if (!smallest || jpg.length < smallest.length) smallest = jpg;
      if (jpg.length <= limitBytes) return { buf: jpg, mime: 'image/jpeg' };
    }
  }
  return { buf: smallest || img.toJPEG(55), mime: 'image/jpeg' };
}

module.exports = {
  detectMagic,
  magicToMime,
  convertHeicToJpg,
  compressIfLarge
};
