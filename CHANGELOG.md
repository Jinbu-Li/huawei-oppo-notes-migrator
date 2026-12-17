# Changelog

All notable changes to this project will be documented in this file.

## [1.0.0] - 2026-12-17

### Added
- **Bidirectional Migration**: Full support for `Huawei Cloud Notepad → OPPO Cloud Notes` and `OPPO Cloud Notes → Huawei Cloud Notepad` with direction mismatch protection.
- **5-Step Guided Wizard UI**: Clean neutral light/dark/system-theme interface with step-by-step workflow (`Login → Folder & Options → Export & Preflight → Representative Sample Test → Full Migration & Cleanup`), filterable Audit Report, and live Logs.
- **Native Format Preservation**:
  - Native top-level headings (`<hw_font size="1.0">` ⇄ `<div>title</div>`)
  - Native checkable to-do lists (`<element type="Bullet">` ⇄ `<ul data-type="taskList">`)
  - Safe inline rich text (bold, italic, underline, strikethrough, `http/https/mailto` links)
  - 1:1 blank-line alignment across structural `<br>` differences
  - Uncategorized / default folder preservation without creating duplicate groups
- **Lossless Image & HEIC Pipeline**:
  - Direct original-byte pass-through for JPG and PNG within platform size limits
  - Built-in WASM `libheif` (`heic-convert`, quality 95) for full-grid HEIC decoding with FFmpeg fallback
  - Automatic high-res original image prioritization and deduplication
- **Preflight & Safety**:
  - Automatic 8-type note detection and representative sample testing in a dedicated `迁移测试` group with one-click cleanup
  - Duplicate folder conflict detection with suffix isolation, merge, or per-folder rename
  - Post-migration audit report (`migration_audit_report.md` & `.json`)
- **Privacy Architecture**:
  - Ephemeral in-memory Electron partitions (no cookie persistence on disk)
  - `sandbox: true` + `contextIsolation: true`, temp `userData` auto-cleanup on quit and stale startup sweep
  - Cloud-sync folder warning, official logout shortcuts, and one-click local data wipe
- **Portable Packaging**: Single-file Windows x64 portable executable (`HuaweiOppoNotesMigrator-1.0.0-Portable.exe`).
