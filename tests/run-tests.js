const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const { parseHtmlBlocks, buildHuaweiXml } = require(path.join(ROOT, 'src', 'huawei'));
const { buildOppoHtml, parseOppoHtmlToBlocks } = require(path.join(ROOT, 'src', 'oppo'));
const { detectMagic, magicToMime } = require(path.join(ROOT, 'src', 'image'));
const { DEFAULT_FOLDER_NAMES } = require(path.join(ROOT, 'src', 'html-utils'));
const { analyzeLocalExport, buildAuditReport } = require(path.join(ROOT, 'src', 'analyzer'));
const heicConvert = require('heic-convert');

function run(name, fn) {
  fn();
  console.log(`  [PASS] ${name}`);
}

console.log('Running offline verification suite...');

run('DOM ID bindings in renderer', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');
  const js = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.js'), 'utf8');
  const referencedIds = new Set();
  const re = /\$\('([^']+)'\)/g;
  let m;
  while ((m = re.exec(js)) !== null) referencedIds.add(m[1]);
  const missing = [...referencedIds].filter(id => !html.includes(`id="${id}"`));
  assert.deepStrictEqual(missing, [], `Missing DOM IDs: ${missing.join(', ')}`);
  assert.ok(referencedIds.size >= 80, 'Expected at least 80 DOM IDs');
});

run('OPPO -> Huawei -> OPPO round-trip (headings, inline styles, blank lines, native todos)', () => {
  const oppoHtml =
    '<div>第一行<span class="text-weight-bold">粗体</span><span class="text-italic">斜体</span><span class="text-decoration-underline">下划线</span><span class="text-line-through">删除线</span><a href="https://example.com">链接</a></div>' +
    '<br>' +
    '<div>空一行后</div>' +
    '<ul><li class="unchecked">待办1</li><li class="checked">待办2</li></ul>';

  const parsed = parseOppoHtmlToBlocks(oppoHtml, []);
  const hw = buildHuaweiXml({ title: '双向测试', blocks: parsed.blocks }, new Map(), { nativeTodos: true });

  assert.ok(hw.htmlContent.includes('<hw_font size ="1.0">双向测试</hw_font>'));
  assert.ok(hw.htmlContent.includes('<b>粗体</b>'));
  assert.ok(hw.htmlContent.includes('<i>斜体</i>'));
  assert.ok(hw.htmlContent.includes('<u>下划线</u>'));
  assert.ok(hw.htmlContent.includes('<s>删除线</s>'));
  assert.ok(hw.htmlContent.includes('<a href="https://example.com">链接</a>'));
  assert.ok(hw.htmlContent.includes('<element type="Bullet">0待办1</element>'));
  assert.ok(hw.htmlContent.includes('<element type="Bullet">1待办2</element>'));

  const back = buildOppoHtml(
    { title: '双向测试', html_content: hw.htmlContent, blocks: parseHtmlBlocks(hw.htmlContent) },
    new Map(),
    { nativeTodos: true }
  );
  assert.strictEqual(back.rawTitle, '<div>双向测试</div>');
  assert.strictEqual(back.rawText, oppoHtml);
});

run('Huawei Attachment path prefix and image block parsing', () => {
  const uploaded = new Map([
    ['img1', { fileName: 'uuid_800_600_12345.png', assetId: 'a1', versionId: 'v1' }]
  ]);
  const hw = buildHuaweiXml(
    {
      title: '含图笔记',
      blocks: [
        { type: 'text', text: '图前文字' },
        { type: 'image', fileName: 'img1' },
        { type: 'text', text: '图后文字' }
      ]
    },
    uploaded
  );
  assert.ok(
    hw.htmlContent.includes('<element type="Attachment">/data/user/0/com.example.android.notepad/images/uuid_800_600_12345.png</element>')
  );
  const parsedBack = parseHtmlBlocks(hw.htmlContent);
  const imgBlock = parsedBack.find(b => b.type === 'image');
  assert.ok(imgBlock, 'Parsed image block missing');
  assert.strictEqual(imgBlock.fileName, 'uuid_800_600_12345.png');
});

run('Unsafe link protocol sanitization', () => {
  const badHtml = '<div><a href="javascript:alert(1)">xss</a></div>';
  const parsed = parseOppoHtmlToBlocks(badHtml, []);
  const hw = buildHuaweiXml({ title: '安全测试', blocks: parsed.blocks }, new Map());
  assert.ok(!hw.htmlContent.includes('javascript:'), 'javascript: URL must be stripped');
});

run('Default/uncategorized folder whitelist & image magic detection', () => {
  for (const name of ['', '全部笔记', '未分类', '默认']) {
    assert.ok(DEFAULT_FOLDER_NAMES.has(name), `Expected default folder: ${name}`);
  }
  assert.strictEqual(detectMagic(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D])), 'png');
  assert.strictEqual(detectMagic(Buffer.from([0xFF, 0xD8, 0xFF, 0xE0])), 'jpg');
  assert.strictEqual(detectMagic(Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63])), 'heic');
  assert.strictEqual(magicToMime('png').mime, 'image/png');
  assert.strictEqual(typeof heicConvert, 'function');
});

run('Analyzer preflight & audit report generation on synthetic export', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-migrator-test-'));
  try {
    const notesDir = path.join(tmpDir, 'notes');
    fs.mkdirSync(notesDir, { recursive: true });
    fs.writeFileSync(path.join(notesDir, 'n1.json'), JSON.stringify({
      sourcePlatform: 'huawei',
      guid: 'g1',
      title: '纯文字示例',
      folderName: '',
      delete_flag: 0,
      blocks: [{ type: 'text', text: '测试内容' }],
      attachments: []
    }));
    fs.writeFileSync(path.join(notesDir, 'n2.json'), JSON.stringify({
      sourcePlatform: 'huawei',
      guid: 'g2',
      title: '待办示例',
      folderName: '工作',
      delete_flag: 0,
      blocks: [{ type: 'todo', checked: false, text: '完成核对' }],
      attachments: []
    }));

    const analysis = analyzeLocalExport(tmpDir);
    assert.strictEqual(analysis.totalNotes, 2);
    assert.strictEqual(analysis.localFolders.length, 1);
    assert.strictEqual(analysis.localFolders[0].name, '工作');
    assert.ok(analysis.representativeSamples.length >= 2);

    const report = buildAuditReport({
      exportDir: tmpDir,
      analysis,
      runtimeRecords: [],
      directionLabel: '华为备忘录 → OPPO 便签'
    });
    assert.ok(fs.existsSync(path.join(tmpDir, 'migration_audit_report.md')));
    assert.ok(fs.existsSync(path.join(tmpDir, 'migration_audit_report.json')));
    assert.strictEqual(report.totalNotes, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

console.log('All offline checks passed.');
