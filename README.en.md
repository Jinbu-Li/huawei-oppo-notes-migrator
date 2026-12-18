<div align="center">

<a href="https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/latest"><img src="assets/icon.png" width="104" alt="HuaweiOppoNotesMigrator"></a>

# HuaweiOppoNotesMigrator

### Huawei Notepad ⇄ OPPO Notes, migrated in two steps.

**Switch phones without leaving your notes behind.**<br>
Bidirectional cloud migration between Huawei Cloud Notepad and OPPO / OnePlus / realme Cloud Notes (HeyTap).<br>
100% local direct connection to official cloud APIs, zero third-party servers, ephemeral in-memory login sessions.

[![Release](https://img.shields.io/github/v/release/Jinbu-Li/huawei-oppo-notes-migrator?label=release&color=111111)](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/latest) [![CI](https://img.shields.io/github/actions/workflow/status/Jinbu-Li/huawei-oppo-notes-migrator/build.yml?label=build&color=111111)](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/actions/workflows/build.yml) [![License](https://img.shields.io/badge/license-MIT-111111)](LICENSE)<br>
![Windows](https://img.shields.io/badge/Windows%2010%2F11%20x64-0078D4?logo=windows&logoColor=white)

**[Download](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/latest)** &nbsp;·&nbsp; **[Guide](docs/GUIDE.md)** &nbsp;·&nbsp; **[Compatibility](docs/COMPATIBILITY.md)** &nbsp;·&nbsp; **[Verification](docs/VERIFICATION.md)** &nbsp;·&nbsp; **[Security](SECURITY.md)** &nbsp;·&nbsp; **[Development](README-development.md)** &nbsp;·&nbsp; [简体中文](README.md) · **English**

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/preview-dark.png">
  <img src="assets/preview-light.png" width="880" alt="HuaweiOppoNotesMigrator main window: sign in to both accounts and start one-click migration">
</picture>

</div>

<br>

## What it does

- **2-step direct migration**: Sign in to Huawei Cloud and OPPO HeyTap in isolated official web windows, click **Start One-Click Migration**, review the summary modal, and migrate directly — no manual folder setup required.
- **High-fidelity format conversion**: Preserves native top-level headings, native checkable to-do lists, inline rich text (bold, italic, underline, strikethrough, safe links), 1:1 blank lines, custom folders, and uncategorized placement.
- **Lossless images & built-in HEIC decoding**: Original-byte pass-through for JPG and PNG within platform size limits, automatic high-resolution original deduplication, and built-in WASM `libheif` (quality 95) decoding for Huawei HEIC grid photos.
- **Duplicate folder protection**: Detects colliding folder names before writing and supports suffix isolation, merging, or per-folder renaming.
- **Safe & verifiable**: Never deletes source notes; supports optional representative sample testing in a dedicated test folder, pause/resume, standalone local backup, and a full post-migration audit report.

## Download

Download the single-file portable executable from [Releases](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/latest) and double-click to run (no Node.js or FFmpeg required):

- **Windows (x64):** [`HuaweiOppoNotesMigrator-1.1.0-Portable.exe`](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases/download/v1.1.0/HuaweiOppoNotesMigrator-1.1.0-Portable.exe) (76.10 MB)
- **SHA-256:** `813d3165394fd90e4b3a68abdaa197d367e7db57db98cc4a6702ce521eefc4ec`

Or build from source:

```bash
git clone https://github.com/Jinbu-Li/huawei-oppo-notes-migrator.git
cd huawei-oppo-notes-migrator
npm install
npm test
npm start
```

## Documentation

| | |
| :-- | :-- |
| **[Guide (zh-CN)](docs/GUIDE.md)** | Step-by-step usage, confirmation modal, advanced options, and local backup |
| **[Compatibility (zh-CN)](docs/COMPATIBILITY.md)** | Format mapping, image/HEIC rules, and platform limitations |
| **[Verification (zh-CN)](docs/VERIFICATION.md)** | Offline CI checks and live cloud testing scope |
| **[Security (zh-CN)](SECURITY.md)** | Ephemeral session architecture and vulnerability reporting |
| **[Development (zh-CN)](README-development.md)** | Architecture, testing, and portable packaging guide |
| **[Changelog](CHANGELOG.md)** | Release history |

## Privacy

All traffic goes directly between your machine and the official cloud domains (`cloud.huawei.com`, `cloud.heytap.com`, `owork-api-cn.oppo.com`). There are no third-party servers, analytics, or telemetry. Login sessions run in non-persistent in-memory Electron partitions with `sandbox: true` and `contextIsolation: true`, and temporary workspaces are removed on exit.

## License

[MIT](LICENSE)

This project is an independent open-source tool and is not affiliated with Huawei Technologies Co., Ltd. or Guangdong OPPO Mobile Telecommunications Corp., Ltd.
