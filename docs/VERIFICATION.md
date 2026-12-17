# 验证记录

本文档记录 `v1.0.0` 发布前的离线自动化校验与真实云端实测范围。

## 离线自动化校验（`npm test`）

离线测试套件位于 [tests/run-tests.js](../tests/run-tests.js)，每次提交均由 [GitHub Actions](../.github/workflows/build.yml) 在 `windows-latest` 环境自动执行：

1. **渲染层 DOM 绑定完整性**：检查 `src/renderer/app.js` 引用的全部 DOM ID 均在 `src/renderer/index.html` 中存在。
2. **双向内容往返转换**：验证 `OPPO HTML → 华为 XML → OPPO HTML` 往返无损（涵盖一级大标题、粗体、斜体、下划线、删除线、安全超链接、单空行、已勾选与未勾选原生待办）。
3. **华为附件路径规范**：验证华为写入的 `<element type="Attachment">/data/user/0/com.example.android.notepad/images/...</element>` 可被正确解析回图片块。
4. **安全过滤**：验证 `javascript:` 等非安全链接协议会被自动剥离。
5. **魔数识别与默认分组白名单**：验证 PNG / JPG / HEIC 文件头识别、内置 `heic-convert` 加载及默认/未分类分组白名单。
6. **体检与审查报告引擎**：在临时目录构造合成笔记数据，验证 `analyzeLocalExport()` 与 `buildAuditReport()` 的分类统计、代表抽样及 Markdown/JSON 报告生成。

---

## 真实环境实测范围（v1.0.0）

| 场景 | 状态 | 实测结果摘要 |
| --- | :---: | --- |
| Windows 11 x64 单文件便携版启动与窗口图标 | 通过 | `HuaweiOppoNotesMigrator-1.0.0-Portable.exe`（76.02 MB）独立启动正常，嵌入多分辨率图标 |
| 双端官方登录窗自动识别与自动关窗 | 通过 | 华为自动就绪、OPPO 首页自动跳转「便签」并完成跨站 Cookie 鉴权，任务栏双窗独立显示 |
| 华为 → OPPO 全量导出与迁移 | 通过 | 实测 500+ 条真实备忘录与百余张图片（含 HEIC 网格照片、高清原图、原生待办、多分组）端到端迁移并在手机端核对 |
| OPPO → 华为 导出与代表样本试迁 | 通过 | 实测 OPPO 导出、新建华为分组、新建笔记、签名传图、带官方 `images/` 前缀绑定更新与图片正常显示 |
| 华为/OPPO 测试分组清理 | 通过 | 支持一键删除 `迁移测试` 分组；华为端先彻底删除测试组内笔记再删分组，避免残留到未分类 |

## 尚未覆盖的场景

- 暂未在 macOS 或 Linux 桌面环境测试打包与运行（当前仅提供 Windows x64 构建）。
- 暂未覆盖超大规模单账号（如 10,000+ 条笔记）的长时间连续压测。
- 厂商若在后续版本中调整网页端私有接口字段或加密公钥，可能需要跟进适配。
