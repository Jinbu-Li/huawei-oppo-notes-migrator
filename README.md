<p align="center"><img src="assets/icon.png" width="80" alt="华为 OPPO 笔记迁移工具图标"></p>

<h1 align="center">华为备忘录 ⇄ OPPO 便签 双向迁移工具</h1>

<p align="center"><strong>换了手机，把备忘录和便签完整带走。</strong></p>
<p align="center">华为云空间 ⇄ OPPO 欢太云 · 原图无损直传 · 纯本地免费开源</p>
<p align="center">
  <a href="https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/tag/v1.0.0">下载 Windows 版</a> ·
  <a href="docs/GUIDE.md">使用指南</a> ·
  <a href="docs/COMPATIBILITY.md">兼容性说明</a> ·
  <a href="docs/VERIFICATION.md">验证记录</a> ·
  <a href="SECURITY.md">安全与隐私</a> ·
  <a href="https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/issues/new/choose">反馈问题</a>
</p>
<p align="center">
  <a href="https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/latest"><img src="https://img.shields.io/github/v/release/Jinbu-Li/huawei-oppo-notes-migrator?label=%E7%89%88%E6%9C%AC" alt="当前版本"></a>
  <a href="https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/actions/workflows/build.yml"><img src="https://img.shields.io/github/actions/workflow/status/Jinbu-Li/huawei-oppo-notes-migrator/build.yml?label=CI" alt="CI 状态"></a>
  <img src="https://img.shields.io/badge/%E5%B9%B3%E5%8F%B0-Windows%2010%2F11%20x64-blue" alt="Windows 10/11 x64">
  <a href="LICENSE"><img src="https://img.shields.io/badge/%E8%AE%B8%E5%8F%AF-MIT-green" alt="MIT 许可"></a>
</p>

换了手机品牌，旧备忘录和便签却留在原来的云端。本工具是一款纯本地运行的 Windows 桌面软件，帮助你在 **华为云空间「备忘录」** 与 **OPPO 欢太云「便签」**（适用 OPPO / 一加 / 真我）之间双向迁移图文、分组、原生可勾选待办与行内富文本，同时保留本地备份与完整审查报告。

当前版本为 **v1.0.0 正式版**，双端读写流程均已完成实测，详细支持范围与格式差异见下文。

![真实前端界面：5 步新手向导与顶部双向切换，初始未登录状态](assets/preview-wizard.png)

*真实前端运行截图（初始未登录态），未连接真实账号或发送云端请求。*

**English:** A local-only Windows desktop migrator for transferring notes bidirectionally between Huawei Cloud Notepad and OPPO Cloud Notes (HeyTap). It preserves headings, native checkable to-dos, inline rich text, folders, and original JPG/PNG images (with built-in WASM `libheif` HEIC decoding), runs ephemeral in-memory login sessions, and generates an audit report for every migration. [Verification record](docs/VERIFICATION.md) · [Security policy](SECURITY.md)

<details>
<summary><strong>目录</strong></summary>

- [快速上手](#快速上手)
- [用它做什么](#用它做什么)
- [下载与启动](#下载与启动)
- [开始迁移](#开始迁移)
- [支持范围](#支持范围)
- [常见问题](#常见问题)
- [反馈与贡献](#反馈与贡献)

</details>

## 快速上手

软件内置 **5 步新手向导**，建议按 **登录 → 导出与试迁 → 全量迁移与清理** 的顺序操作：

1. **下载运行。** 下载 [Windows 单文件便携版](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/download/v1.0.0/HuaweiOppoNotesMigrator-1.0.0-Portable.exe) 并双击启动（免安装，无需 Node.js 或 FFmpeg；首次启动自动解包约 2～3 秒）。
2. **导出并先做代表试迁。** 登录华为与 OPPO 官方页面 → 选择一个本地空文件夹 → 导出来源数据并自动体检 → 点击「执行代表样本试迁」，程序会自动为每种笔记类型抽 1 条写入 `迁移测试` 分组，方便在目标端手机和网页先核对效果。
3. **全量迁移并清理隐私。** 核对无误后开始全量迁移（支持随时暂停与断点续传），完成后查阅审查报告；最后在官方页面手动退出账号，并点击「一键清理隐私数据」删除本地明文中转目录。

迁移向目标云端新增笔记，不会删除来源笔记。每一步的详细说明见 [使用指南](docs/GUIDE.md)。

## 用它做什么

| 你想做的事 | 本工具提供的能力 |
| --- | --- |
| 换品牌，完整带走旧笔记 | 支持 `华为 → OPPO` 与 `OPPO → 华为` 双向迁移，保留来源云端原笔记 |
| 保留原生排版与画质 | 还原一级大标题、原生可勾选待办、加粗/斜体/下划线/删除线/超链接、1:1 空行；JPG/PNG 限额内无损直传，HEIC 自动转 95 画质 JPG |
| 迁移前心里有底 | 自动检测 8 类笔记形态并抽取全覆盖代表样本试迁到 `迁移测试` 分组，确认满意后再全量迁移 |
| 避免目标分组混杂 | 自动检出同名分组冲突，支持加后缀隔离、合并到现有分组或逐组自定义重命名；未分类原样归入未分类 |
| 逐条核对异常与附件 | 结束后生成 `migration_audit_report.md` / `.json`，列出所有失败项、超大图压缩、涂鸦预览与 `other_files/` 附件备份 |

## 下载与启动

**系统要求：Windows 10 / 11 x64（无需额外运行环境）。**

| 文件 | 大小 | 使用方式 |
| --- | :---: | --- |
| [HuaweiOppoNotesMigrator-1.0.0-Portable.exe](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/download/v1.0.0/HuaweiOppoNotesMigrator-1.0.0-Portable.exe) | 76.02 MB | 单文件便携版，下载后直接双击运行（免安装、无杂乱 `.dll` 目录） |
| [源码与自建](README-development.md) | — | 克隆仓库运行 `npm install && npm test && npm start` 或 `npm run pack` 自行构建 |

- **v1.0.0 便携版 SHA-256**：`ff176d64794545c7836dd1a9aca84314551268743e718400ee8cbc0fe5ec3854`
- Release 页面底部的 `Source code (zip / tar.gz)` 为 GitHub 自动生成的源码包，普通用户下载上方 `.exe` 即可。

[查看 v1.0.0 发布页](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/tag/v1.0.0) · [变更日志](CHANGELOG.md)

## 开始迁移

> 迁移向目标云端**新增**笔记，始终保留来源笔记。所有网络请求仅在你的本机与华为、OPPO 官方云服务域名之间直连，不经过任何第三方服务器。

1. **确认来源云同步。** 确认原手机上的备忘录/便签已同步到华为云空间或 OPPO 欢太云。
2. **登录双方官方账号。** 在软件第 1 步拉起官方登录窗口扫码登录（登录态运行在纯内存隔离分区，关闭软件即销毁）。
3. **试迁确认后再全量写入。** 导出后先执行全类型代表样本试迁，到目标手机或网页核对 `迁移测试` 分组；确认无误后执行全量迁移并查看审查报告。

**来源云端 → 迁移工具（本地） → 目标云端 → 目标手机**

目标手机需登录同一目标账号并开启厂商云同步。软件负责云端间数据迁移，手机端由厂商官方云同步拉取，无需逐条复制粘贴。

## 支持范围

| 平台 | 本地导出 | 云端迁入 | 说明 |
| --- | :---: | :---: | --- |
| 华为云空间 · 备忘录 | ✓ | ✓ | 兼容 `newnote` 与旧版 `note`；支持 JPG/PNG 原图（≤ 9.5 MB）与原生待办 |
| OPPO 欢太云 · 便签 | ✓ | ✓ | 完整支持前端 RSA+AES 加密与跨站鉴权；支持单图（≤ 3.9 MB）与原生待办 |

通用说明：

- **正文、分组与图片**：还原一级标题、待办勾选、行内富文本、段落空行与分组结构；HEIC 照片通过内置 WASM `libheif`（95 画质）完整转码，原始 `.heic` 同步备份在本地 `images_heic_raw/`。
- **涂鸦与非图片附件**：涂鸦保留高清静态预览图；录音、视频、文档等非图片附件完整备份至本地 `other_files/`，并在审查报告中逐条列出。
- **范围边界**：默认不读取加密私密笔记与回收站；新建笔记时间以目标云端写入时间为准，程序按原时间从旧到新依次写入以保持排序一致。

完整的字段映射与边界清单见 [兼容性说明](docs/COMPATIBILITY.md)。

## 常见问题

**会删除原来的笔记吗？** 不会。导出为只读操作，迁移仅向目标云端新增笔记，不会修改或删除来源账号里的原有内容。

**电脑上提示迁移成功，为什么目标手机还没看到？** 请先登录目标平台网页版确认内容已写入，再检查目标手机是否登录同一账号并开启云同步。云端写入成功不代表手机立刻同步完成，请勿重复迁移。

**Windows 弹出“Windows 已保护你的电脑”怎么办？** 个人开源项目未购买商业代码签名证书，新发布版本首次运行可能触发 SmartScreen 提示，点「更多信息 → 仍要运行」即可；如不放心，也可参考 [开发与构建说明](README-development.md) 自行从源码编译。

**隐私安全如何保障？** 登录窗使用 Electron 纯内存非持久化分区（Cookie 不写盘），渲染进程开启沙盒隔离，运行时临时目录退出即删；迁移完成后请先在官方页面手动退出账号，再点软件内「一键清理隐私数据」删除本地中转目录。详见 [安全与隐私说明](SECURITY.md)。

## 反馈与贡献

通过 [Issues](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/issues/new/choose) 提交问题或建议，请注明软件版本、迁移方向与复现步骤，并使用脱敏示例。

[使用指南](docs/GUIDE.md) · [兼容性说明](docs/COMPATIBILITY.md) · [验证记录](docs/VERIFICATION.md) · [开发与构建](README-development.md) · [参与贡献](CONTRIBUTING.md) · [安全说明](SECURITY.md)

登录在厂商官方页面完成。请勿在任何反馈中提交密码、验证码、Cookie、令牌或私人笔记内容。本项目与华为、OPPO 官方无任何关联，基于 [MIT 许可](LICENSE) 开源。
