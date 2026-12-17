<div align="center">

<img src="assets/icon.png" width="96" height="96" alt="Notes Migrator Icon" />

# 华为备忘录 ⇄ OPPO 便签 双向迁移工具

**Huawei Cloud Notepad ⇄ OPPO Cloud Notes Bidirectional Migrator**

纯本地运行的跨品牌云笔记双向迁移桌面工具 · 原图无损直传 · 原生待办保留 · 内存会话关闭即清

[![Release](https://img.shields.io/github/v/release/Jinbu-Li/huawei-oppo-notes-migrator?style=flat-square&color=4f46e5&label=Download)](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/Jinbu-Li/huawei-oppo-notes-migrator/build.yml?style=flat-square&label=Build)](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/actions/workflows/build.yml)
[![Platform](https://img.shields.io/badge/Platform-Windows%20x64-0078d4?style=flat-square)](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/latest)
[![Electron](https://img.shields.io/badge/Electron-35-47848f?style=flat-square&logo=electron&logoColor=white)](https://www.electronjs.org/)
[![Privacy](https://img.shields.io/badge/Privacy-100%25%20Local%20Only-10b981?style=flat-square)](#-隐私与安全架构)
[![License](https://img.shields.io/github/license/Jinbu-Li/huawei-oppo-notes-migrator?style=flat-square)](LICENSE)

[**⬇️ 直接下载 Windows 单文件便携版**](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/latest) · [**📖 5 步使用指南**](#-5-步使用指南) · [**🔒 隐私与安全说明**](#-隐私与安全架构) · [**❓ 常见问题**](#-常见问题-faq)

</div>

---

## ✨ 为什么做这个工具？

更换手机品牌（华为 ⇄ OPPO / 一加 / 真我）时，系统自带的云备忘录/便签长期缺乏官方互通方案，手动复制粘贴不仅耗时，还极易丢失图片清晰度、待办勾选状态、分组结构与排版空行。

本工具以**完全本地运行、零第三方中转、高保真协议级转换**为核心设计，将迁移流程拆解为清晰的 **5 步新手向导**，让普通用户无需安装任何开发环境即可安全完成数百条图文笔记的双向迁移。

---

## 🚀 快速下载（普通用户推荐）

1. 前往 [**GitHub Releases 最新版本**](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/latest)
2. 下载附件中的单个文件：**`HuaweiOppoNotesMigrator-1.0.0-Portable.exe`**（约 76 MB）
3. **双击直接运行**（免安装、无需 Node.js、无需 FFmpeg；首次启动自动解包约 2～3 秒）

> 提示：Release 列表底部的 `Source code (zip / tar.gz)` 是 GitHub 自动生成的源码包，普通用户直接下载上面的 `.exe` 即可。

---

## 🎯 核心特性与格式保真矩阵

| 笔记元素 | 华为 → OPPO | OPPO → 华为 | 实现说明 |
| :--- | :---: | :---: | :--- |
| **一级大标题** | ✅ 原生还原 | ✅ 原生还原 | 华为 `<hw_font size="1.0">` ⇄ OPPO `<div>标题</div>`，网页与手机端均为原生大标题 |
| **待办清单** | ✅ 原生可勾选 | ✅ 原生可勾选 | 华为 `<element type="Bullet">` ⇄ OPPO `<ul data-type="taskList">`，保留已勾选/未勾选状态 |
| **行内富文本** | ✅ 原生保留 | ✅ 原生保留 | 加粗、斜体、下划线、删除线与安全 `http/https/mailto` 超链接双向映射 |
| **空行与段落** | ✅ 1:1 对齐 | ✅ 1:1 对齐 | 自动消除跨厂结构性 `<br>` 差异，避免空行翻倍或段落粘连 |
| **JPG / PNG 原图** | ✅ 原字节无损 | ✅ 原字节无损 | 限额内零重编码直传；华为→OPPO 自动优先挑选最高清原图并去重 |
| **HEIC 照片** | ✅ 自动转高画质 JPG | ✅ 自动转高画质 JPG | 内置 WASM `libheif`（95 画质）完整拼合网格原图，同时本地保留原始 `.heic` 备份 |
| **超限大图** | ✅ 优先保真压缩 | ✅ 优先保真压缩 | 优先在 100% 原分辨率下轻度调优，压缩明细写入审查报告 |
| **自定义分组** | ✅ 冲突检测与隔离 | ✅ 冲突检测与隔离 | 支持同名分组自动加后缀隔离、合并到现有分组、或逐组自定义重命名 |
| **未分类 / 默认** | ✅ 原样归入未分类 | ✅ 原样归入未分类 | 不创建多余分组，自动落入目标平台系统未分类 |
| **涂鸦 / 手写** | ⚠️ 静态预览图 | ⚠️ 静态预览图 | 跨厂笔迹不互通，迁入高清预览图并在审查报告中标注 |
| **非图片附件** | 📦 本地完整备份 | 📦 本地完整备份 | 录音/视频/文档等自动备份至 `other_files/` 并在审查报告中逐条列出 |

### 更多贴心设计
- **正式迁移前「全类型代表样本试迁」**：自动检索本地存在的所有笔记形态（纯文字、图文、HEIC、超大图、待办、涂鸦、非图片附件、特殊格式），每类自动抽 1 条写入 `迁移测试` 分组，确认无误后再全量迁移，并支持一键清理测试分组。
- **全流程断点续传与安全暂停**：按原笔记时间从旧到新依次写入（保持目标端最新笔记排在最前），随时可暂停、续传或单补失败项。
- **完整迁移审查报告**：结束后在界面内可筛选查看，并自动落盘 `migration_audit_report.md` 与 `.json`。
- **现代极简界面**：支持浅色 / 深色 / 跟随系统主题切换，登录窗采用独立任务栏窗口并在就绪后自动关闭。

---

## 📖 5 步使用指南

1. **第 1 步 · 选择方向并登录双端账号**
   - 顶部居中切换 **`华为 → OPPO`** 或 **`OPPO → 华为`**；
   - 点击按钮拉起官方网页登录窗扫码登录（OPPO 登录后自动跳转至「便签」页，双端就绪后登录窗自动关闭）。
2. **第 2 步 · 选择本地中转目录与偏好**
   - 选择一个普通本地空目录（如桌面新建文件夹或 `C:\notes-export`；程序会自动拦截 OneDrive / 百度网盘等云同步目录以防明文泄露）；
   - 按需确认高清原图优先、HEIC 自动转码、原生待办、同名分组隔离策略等选项。
3. **第 3 步 · 导出数据并自动体检**
   - 点击 **「导出全部」**，完成后自动输出笔记类型分布与同名分组冲突列表，可按需调整冲突处理方式。
4. **第 4 步 · 全类型代表样本试迁与核对**
   - 点击 **「执行代表样本试迁」**，在目标端网页或手机 App 核对 `迁移测试` 分组内的各类样本；
   - 确认满意后勾选确认框，并可一键 **「删除测试分组」**。
5. **第 5 步 · 全量迁移、查看审查报告与隐私清理**
   - 点击 **「开始全量迁移」**；完成后到左侧 **「审查报告」** 核查是否存在降级项或非图片附件；
   - **迁移完毕后**：建议先点击第 5 步内的官方退出按钮，在华为 / OPPO 官网页面手动点击 **「退出登录」**，再点击 **「一键清理隐私数据」** 销毁内存会话并永久删除本地明文中转目录。

---

## 🔒 隐私与安全架构

个人笔记属于高度敏感数据，本项目在设计上严格遵循「最小权限 + 零外部传输 + 用完即焚」原则：

- **100% 本地直连官方域名**：程序仅在你的本机与 `cloud.huawei.com`、`cloud.heytap.com`、`owork-api-cn.oppo.com` 之间直接通信，**无任何第三方服务器、统计埋点、遥测上报或外部 CDN**。
- **纯内存非持久化会话**：华为与 OPPO 登录窗运行在独立的内存隔离分区（无 `persist:` 前缀），Cookie 与鉴权头绝不写入磁盘；程序关闭瞬间即自动销毁。
- **沙盒进程隔离**：Electron 渲染进程显式开启 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`，仅通过白名单 `preload.js` 暴露受控 IPC 接口。
- **临时目录自动清扫**：运行时缓存隔离在系统临时目录，程序正常退出时立即删除；若遇异常强杀，下次启动时会自动检测并清理残留临时目录。
- **代码完全透明**：所有源码公开接受审计，并配置 [GitHub Actions 构建工作流](.github/workflows/build.yml) 清晰展示打包过程。

---

## 🛠️ 开发者构建指南

### 环境要求
- Node.js `>= 18`（推荐 Node.js 20 / 22）
- Windows 10 / 11 (x64)

### 克隆与开发运行
```bash
git clone https://github.com/Jinbu-Li/huawei-oppo-notes-migrator.git
cd huawei-oppo-notes-migrator
npm install
npm start
```

### 打包单文件便携版 `.exe`
```bash
npm run pack
```
产物输出至 `dist/HuaweiOppoNotesMigrator-<version>-Portable.exe`。

### 项目结构
```text
huawei-oppo-notes-migrator/
├── .github/
│   ├── ISSUE_TEMPLATE/     # Bug 反馈与功能建议模板
│   └── workflows/build.yml # CI 语法校验与 Windows 便携版构建工作流
├── assets/                 # 多分辨率应用图标 (.ico / .png / .svg)
├── src/
│   ├── main.js             # 主进程、内存隔离登录窗、IPC 调度与退出清理
│   ├── preload.js          # 受控 ContextBridge 安全桥接
│   ├── huawei.js           # 华为云空间备忘录读写、同步游标与签名传图客户端
│   ├── oppo.js             # OPPO 欢太云便签 RSA+AES 加密读写与跨站鉴权客户端
│   ├── image.js            # 魔数检测、WASM libheif HEIC 转码与保真压缩
│   ├── analyzer.js         # 全类型体检、代表样本抽样与审查报告引擎
│   ├── html-utils.js       # 通用 HTML 清洗、实体编解码与格式诊断
│   └── renderer/           # 桌面端 5 步向导界面 (index.html / styles.css / app.js)
├── CHANGELOG.md
├── LICENSE                 # MIT License
└── package.json
```

---

## ❓ 常见问题 (FAQ)

<details>
<summary><b>1. Windows SmartScreen 弹出“Windows 已保护你的电脑”怎么办？</b></summary>

开源个人项目未购买商业 EV 代码签名证书，首次运行新发布的 `.exe` 时 Windows Defender SmartScreen 可能会给出未知发布者提示。点击 **「更多信息」→「仍要运行」** 即可；你也可以直接克隆本仓库自行执行 `npm install && npm run pack` 本地编译。
</details>

<details>
<summary><b>2. 为什么迁移后的笔记在时间上变成迁移当天？</b></summary>

华为与 OPPO 云端新建笔记接口均由服务端生成最终更新时间。本工具会在迁移前严格按**原笔记时间从旧到新**依次写入，确保列表排序与原来一致；同时提供可选开关「在正文末尾附注原笔记创建/修改时间」以保留原始日期记录。
</details>

<details>
<summary><b>3. 为什么私密/加锁笔记和回收站没有迁移？</b></summary>

为保护隐私并避免误搬运已删除内容，本工具默认仅读取正常可见的备忘录/便签列表，不访问加密私密笔记和回收站。
</details>

<details>
<summary><b>4. 迁移中途断网或想暂停怎么办？</b></summary>

导出与迁移均内置增量断点记录（`progress.json` / `oppo_progress.json` / `huawei_progress.json`）。点击底部「暂停」后，下次选择同一中转目录继续即可自动跳过已完成条目，不会重复创建笔记。
</details>

---

## 📄 开源协议与免责声明

- 本项目基于 [**MIT License**](LICENSE) 开源。
- 本项目为独立开源工具，与华为技术有限公司、OPPO 广东移动通信有限公司无任何官方关联。
- 仅用于个人合法数据备份与跨设备迁移；正式全量迁移前请先使用内置的「全类型代表样本试迁」功能核对效果。
