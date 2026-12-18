# Changelog

All notable changes to this project will be documented in this file.

## [1.1.0] - 2026-12-18

### Changed
- **2-Step Direct Migration UX**: Replaced the 5-step wizard with a streamlined single-page flow (`Login Both Accounts → Click Start One-Click Migration`), removing forced empty-folder picking and mandatory pre-migration sample gates.
- **Automatic Ephemeral Workspace**: Direct migration now automatically manages a session-scoped temporary workspace inside `os.tmpdir()` that is cleaned up automatically on exit or privacy wipe; standalone local folder backup is decoupled into a dedicated **本地备份** tab.
- **Confirmation Modal**: Clicking **开始一键迁移** fetches source notes, runs preflight + duplicate group conflict detection, and presents a concise summary modal with direct **立即迁移全部** and optional **仅试迁代表样本** actions.
- **Collapsible Advanced Options**: Default optimal settings (HD original priority, 95-quality WASM HEIC decoding, native checkable to-dos, suffix conflict isolation) are tucked into a quiet collapsible drawer to keep the main surface focused.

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
