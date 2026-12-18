<div align="center">

<a href="https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/latest"><img src="assets/icon.png" width="104" alt="HuaweiOppoNotesMigrator"></a>

# HuaweiOppoNotesMigrator

### 华为备忘录 ⇄ OPPO 便签，两步完整互迁。

**换了手机，把旧云端的图文、分组与原生待办一并带走。**<br>
支持华为云空间「备忘录」与 OPPO / 一加 / 真我欢太云「便签」双向迁移。<br>
纯本地直连官方服务，不经任何第三方服务器，登录态仅驻留内存，关闭即销毁。

[![Release](https://img.shields.io/github/v/release/Jinbu-Li/huawei-oppo-notes-migrator?label=release&color=111111)](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/latest) [![CI](https://img.shields.io/github/actions/workflow/status/Jinbu-Li/huawei-oppo-notes-migrator/build.yml?label=build&color=111111)](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/actions/workflows/build.yml) [![License](https://img.shields.io/badge/license-MIT-111111)](LICENSE)<br>
![Windows](https://img.shields.io/badge/Windows%2010%2F11%20x64-0078D4?logo=windows&logoColor=white)

**[下载](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/latest)** &nbsp;·&nbsp; **[使用指南](docs/GUIDE.md)** &nbsp;·&nbsp; **[兼容性](docs/COMPATIBILITY.md)** &nbsp;·&nbsp; **[验证记录](docs/VERIFICATION.md)** &nbsp;·&nbsp; **[安全与隐私](SECURITY.md)** &nbsp;·&nbsp; **[开发说明](README-development.md)** &nbsp;·&nbsp; **简体中文** · [English](README.en.md)

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/preview-dark.png">
  <img src="assets/preview-light.png" width="880" alt="HuaweiOppoNotesMigrator 主界面：登录双端账号，点击一键迁移">
</picture>

</div>

<br>

## 为什么做这个工具

华为备忘录与 OPPO / 一加 / 真我便签各自封闭在厂商云端，换机时没有官方互通渠道；手动复制不仅耗时，还容易丢失原图清晰度、待办勾选状态、分组结构和空行排版。本工具把跨端协议转换封装在一个免安装的本地桌面程序里：

- **两步直接迁移**：打开软件分别扫码登录华为和 OPPO，点击 **开始一键迁移**，在自动弹出的确认清单中点击 **立即迁移全部** 即可完成，无需手动建空文件夹。
- **保留原生排版与待办**：一级大标题、原生可勾选待办清单、加粗/斜体/下划线/删除线与安全超链接、段落空行 1:1 双向映射；未分类原样归入未分类，不额外新建分组。
- **原图无损直传与 HEIC 自动拼合**：JPG 与 PNG 在限额内原字节直传、零二次编码；内置 WASM `libheif`（95 画质）自动解码华为 HEIC 网格图，优先去重上传高清原图。
- **同名分组冲突隔离**：写入前自动比对目标端现有分组，同名分组默认加后缀新建隔离，也支持合并或逐组自定义重命名。
- **可控、可核对、可断点续传**：谨慎用户可在弹窗内先选 **仅试迁代表样本** 写入 `迁移测试` 分组核对；迁移中途可随时暂停续传，结束后自动生成审查报告，不删除来源端原笔记。

## 下载与使用

从 [Releases](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/latest) 下载单文件便携版，直接双击运行（免安装，无需 Node.js 或 FFmpeg；首次启动自动解包约 2～3 秒）：

- **Windows (x64)：** [`HuaweiOppoNotesMigrator-1.1.0-Portable.exe`](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/download/v1.1.0/HuaweiOppoNotesMigrator-1.1.0-Portable.exe)（76.10 MB）
- **SHA-256：** `813d3165394fd90e4b3a68abdaa197d367e7db57db98cc4a6702ce521eefc4ec`

> Release 页面底部的 `Source code (zip / tar.gz)` 是 GitHub 自动生成的源码压缩包，普通用户下载上方 `.exe` 即可。首次运行如遇 Windows SmartScreen 提示，点「更多信息 → 仍要运行」；也可参考 [开发与构建说明](README-development.md) 自行从源码编译。

### 迁移链路

**来源云端 → HuaweiOppoNotesMigrator（本地） → 目标云端 → 目标手机**

1. 顶部选择 **`华为 → OPPO`** 或 **`OPPO → 华为`**，分别登录两端官方账号（就绪后登录窗自动关闭）。
2. 点击 **开始一键迁移**，核对弹窗中的笔记数、图片数与同名分组策略，点 **立即迁移全部**。
3. 完成后到目标端网页或手机 App 检查内容（目标手机需开启官方云同步）。

如需将笔记单独备份到本地电脑，可切换到左侧 **本地备份** 页操作。

## 支持范围与边界

| 项目 | 华为 → OPPO | OPPO → 华为 | 说明 |
| :--- | :---: | :---: | :--- |
| 正文、一级标题、空行 | ✓ | ✓ | 自动消除跨厂结构性 `<br>` 差异 |
| 原生可勾选待办 | ✓ | ✓ | 保留已勾选 / 未勾选状态 |
| 加粗 / 斜体 / 下划线 / 删除线 / 链接 | ✓ | ✓ | 过滤不安全链接协议 |
| JPG / PNG 原图 | ✓ | ✓ | 限额内零重编码直传（华为 ≤ 9.5 MB，OPPO ≤ 3.9 MB） |
| HEIC 照片 | ✓ | ✓ | 内置 `libheif`（95 画质）转 JPG，原件备份在 `images_heic_raw/` |
| 自定义分组与未分类 | ✓ | ✓ | 同名冲突默认加后缀隔离，未分类原样归入未分类 |
| 涂鸦与非图片附件 | 部分 | 部分 | 涂鸦迁入静态预览图；录音/视频/文档备份至 `other_files/` 并写入审查报告 |

默认不读取加密私密笔记和回收站；新建笔记时间以目标云端写入时间为准，程序按原时间从旧到新依次写入以维持列表顺序。完整细节见 [兼容性说明](docs/COMPATIBILITY.md)。

## 文档

| | |
| :-- | :-- |
| **[使用指南](docs/GUIDE.md)** | 完整两步操作说明、确认清单、高级选项与独立本地备份 |
| **[兼容性说明](docs/COMPATIBILITY.md)** | 字段映射规则、图片/HEIC 处理与平台客观边界 |
| **[验证记录](docs/VERIFICATION.md)** | 离线自动化测试项与真实云端实测范围 |
| **[安全与隐私](SECURITY.md)** | 内存会话隔离架构、防同步盘策略与漏洞反馈 |
| **[开发与构建](README-development.md)** | 源码运行、离线测试、架构说明与自行打包便携 `.exe` |
| **[变更日志](CHANGELOG.md)** | 各版本更新记录 |

## 隐私

本工具仅在你的本机与华为云空间（`cloud.huawei.com`）、OPPO 欢太云（`cloud.heytap.com`、`owork-api-cn.oppo.com`）之间直连，**没有第三方服务器、统计埋点或任何遥测上报**。

两个平台的登录窗口运行在非持久化内存分区（Cookie 不落盘），Electron 渲染进程开启 `sandbox: true` 与 `contextIsolation: true`，直迁使用的临时工作区在退出程序时自动删除。迁移核对完成后，建议在软件提供的官方快捷入口手动退出账号，并点击 **清理隐私** 销毁本地会话与临时数据。

## 反馈与许可

遇到问题或格式差异请通过 [Issues](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/issues/new/choose) 反馈（请勿在反馈中粘贴真实 Cookie、令牌或私人笔记内容），参与贡献见 [CONTRIBUTING.md](CONTRIBUTING.md)。

[MIT](LICENSE)

本项目为独立开源工具，与华为技术有限公司、OPPO 广东移动通信有限公司无任何官方关联。
