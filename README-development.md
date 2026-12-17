# 开发与构建说明

本文档面向希望阅读源码、本地调试或自行打包 `.exe` 的开发者。普通用户请直接阅读 [README.md](README.md) 并从 Releases 下载便携版。

## 环境要求

- Windows 10 / 11 (x64)
- Node.js `>= 18`（推荐 Node.js 22 LTS）
- npm `>= 9`

## 本地运行与测试

```bash
git clone https://github.com/Jinbu-Li/huawei-oppo-notes-migrator.git
cd huawei-oppo-notes-migrator
npm install
npm test
npm start
```

- `npm test`：运行离线测试套件（[tests/run-tests.js](tests/run-tests.js)），无需账号、不发任何网络请求。
- `npm start`：启动 Electron 桌面开发窗口。

## 构建单文件便携版（Windows x64）

```bash
npm run pack
```

构建由 `electron-builder` 完成，配置位于 [package.json](package.json) 的 `build` 字段：

- 产物路径：`dist/HuaweiOppoNotesMigrator-<version>-Portable.exe`
- `asar: true` 配合 `asarUnpack: ["node_modules/libheif-js/**/*"]`，确保内置 WASM 解码库在打包后可稳定加载。
- `win.signAndEditExecutable: false`：避免在未开启开发者模式的 Windows 主机上因 `winCodeSign` 压缩包内的 macOS 符号链接导致解包失败；NSIS 仍会自动将 `assets/icon.ico` 嵌入便携版外层 `.exe`。

## 代码架构

```text
src/
├── main.js          # 主进程：内存隔离 Session、登录窗自动导航与轮询、IPC 调度、临时目录清理
├── preload.js       # ContextBridge 受控接口暴露（renderer 开启 sandbox: true）
├── huawei.js        # 华为云空间备忘录导出/导入、ctag 同步状态维护、preProcess 签名传图与 XML 编解码
├── oppo.js          # OPPO 欢太云便签 RSA-PKCS1 + AES-256-CBC 加密信道、跨站 Cookie 捕获与 HTML 转换
├── image.js         # 文件魔数识别、heic-convert (WASM libheif) + ffmpeg 兜底转码、分级保真压缩
├── analyzer.js      # 8 类笔记体检、代表样本抽样与 Markdown/JSON 审查报告生成
├── html-utils.js    # 实体编解码、默认分组白名单与格式诊断
└── renderer/        # 5 步新手向导前端（纯原生 HTML/CSS/JS，零前端打包依赖）
```

## 隐私与安全约束（开发红线）

1. **禁止引入任何第三方网络请求**：不得接入统计埋点、遥测上报、外部字体或远程 CDN。
2. **禁止持久化登录态**：华为与 OPPO 的 Electron Partition 严禁添加 `persist:` 前缀。
3. **禁止在仓库中提交任何真实账号数据**：包括 Cookie、CSRFToken、真实 `recordId`/`guid`、个人导出目录或含个人账号信息的截图。
