# Server Storage Manager Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build **Server Storage Manager**, a Google Drive–style web file manager packaged as a single offline-ready portable Windows folder (with auto-start on boot) for `10.122.130.202` (Windows Server 2019 Standard x64).

**Architecture:** One Node.js v24 Express backend serves both REST `/api/*` endpoints and the built React/Vite static UI on `0.0.0.0:3000`, persisting metadata (favorites, trash records, activity logs, recent items) in built-in `node:sqlite` (`data/ssm.db`) with zero native C++ addons. All file transfers stream directly to/from disk (`busboy`, HTTP `Range`, `archiver`), large cross-drive/recursive ops run in an in-memory async job runner, and `scripts/package-portable.mjs` bundles `runtime/node.exe`, production `node_modules`, backend, built UI, and Windows `.bat` scripts (including Task Scheduler `ONSTART` auto-start).

**Tech Stack:** Node.js v24.x (`node:sqlite`, `node:test`, `fs.statfs`), Express, `busboy`, `archiver`, React 19, Vite, Tailwind CSS v4, `lucide-react`, Windows Batch + PowerShell (`Get-CimInstance`, `schtasks`, `netsh`).

**Spec:** `docs/superpowers/specs/2026-12-24-server-storage-manager-design.md`

## Global Constraints

- Target OS: Microsoft Windows Server 2019 Standard (`10.0.17763 Build 17763`, x64, 4 vCPU, 8 GB RAM, hostname `S016EGSSKMPR`, Locale Indonesia / `SE Asia Standard Time`).
- **100% offline:** Zero external CDNs, Google Fonts CDN, telemetry, update checks, or `npm install` on the target server. System font stack (`"Segoe UI", system-ui, -apple-system, sans-serif`) and all JS/CSS/icons bundled locally.
- **No login:** Internal LAN only; bind `0.0.0.0:<port>` (default port `3000`, configurable in `config.json`).
- **Auto-start required:** `install-autostart.bat` registers a Windows Task Scheduler `ONSTART` task running headless with auto-restart on failure and logs to `data/server.log`.
- **Zero native addons:** Use built-in `node:sqlite` (`DatabaseSync`) only — no `better-sqlite3` or `node-gyp`.
- **UI language & locale:** Bahasa Indonesia (`id-ID`, WIB).
- **Protected app root:** `appRoot` (`runtime/`, `server/`, `public/`, `data/`, `config.json`) must always reject write/rename/move/delete mutations via API.
- **System paths:** Flag OS drive system dirs (`Windows`, `Program Files`, `Program Files (x86)`, `ProgramData`, `System Volume Information`, `$Recycle.Bin`, `Recovery`) and all-drive `System Volume Information`, `$Recycle.Bin`, plus drive roots `X:\` as `isSystem: true`, requiring `confirmSystem: true` for mutations.
- **Folder conflict `overwrite`:** Always merge contents per inner file; never delete unrelated files in destination.
- **Preview safety:** `X-Content-Type-Options: nosniff` on all file responses; `.html`/`.htm` never rendered inline actively (served as code text in preview or attachment in download); SVG preview served safely as image (`<img>`). Non-native formats (`.mkv`, `.avi`, Office, HEIC) fall back to Download.
- Note: Git is not currently initialized in `D:\laragon\www\private\ServerStorageManager`; tasks end with verified test output rather than `git commit` unless git is initialized later.

## Review Focus

1. **Windows case-insensitive path & device-path spoofing:** `\\.\C:`, null bytes `\0`, or lowercase `c:\app\data` vs `C:\APP\data` bypassing `isProtected` or `isSystem` checks -> pinned in Task 1 tests.
2. **Invalid Windows filenames & special characters:** names with `<>:"/\|?*`, trailing dots/spaces, reserved names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`), or valid spaces/Unicode/`#`/`&`/`%` -> pinned in Task 1 & Task 4 tests.
3. **Cross-drive move/trash (`EXDEV`) & folder `overwrite` merge:** moving/deleting on different drives must not fail, `.ssm-trash` must stay hidden from normal directory listings, and overwriting a folder must preserve unrelated existing files -> pinned in Task 2 & Task 4 tests.
4. **Aborted upload cleanup & unreadable directory entries:** canceled/aborted multipart uploads leave no `.ssm-part-*` temp files, and `EPERM`/`ENOENT` entries inside a folder do not crash the listing -> pinned in Task 4 tests.
5. **Offline guarantee & safe preview headers:** built `public/` bundle contains zero external CDN/font URLs, and `.html`/`.svg` responses carry `X-Content-Type-Options: nosniff` without executing active HTML scripts -> pinned in Task 4 & Task 7 checks.

---

### Task 1: Project Scaffold, Config, SQLite DB & Path Guardrails

**Files:**
- Create: `package.json`
- Create: `config.json`
- Create: `server/src/config.js`
- Create: `server/src/db.js`
- Create: `server/src/paths.js`
- Test: `server/test/paths-db.test.js`

**Interfaces:**
- Produces:
  - `loadConfig(appRoot?: string) -> { host: string, port: number, maxSearchResults: number, maxTextPreviewBytes: number, driveCacheMs: number, appRoot: string, dataDir: string, dbPath: string, publicDir: string }`
  - `createDb(dbPath: string) -> { db, addFavorite(item), removeFavorite(p), listFavorites(), isFavorite(p), addTrashItem(item), getTrashItem(id), listTrashItems(), deleteTrashItem(id), clearTrashItems(), logActivity({ action, path, detail, clientIp }), listActivity(limit), touchRecent({ path, name, isDir, lastAction }), listRecent(limit), close() }`
  - `normalizeWinPath(rawPath: string) -> string` (throws `PathError` with `status: 400` on invalid/null-byte/device paths)
  - `validateName(name: string) -> string` (rejects empty, `.`, `..`, `<>:"/\|?*`, trailing dot/space, Windows reserved names)
  - `getDriveRoot(p: string) -> string` (e.g. `"D:\\"`)
  - `classifyPath(p: string, opts: { appRoot: string, systemDrive?: string }) -> { normalized: string, isDriveRoot: boolean, isProtected: boolean, isSystem: boolean, isTrashInternal: boolean }`
  - `resolveUniqueName(dirPath: string, fileName: string) -> Promise<string>`

- [ ] **Step 1: Initialize `package.json`, `config.json`, and install backend deps (`express`, `busboy`, `archiver`)**
  Set `"type": "module"` in root `package.json`, scripts: `"test": "node --test server/test/*.test.js"`, `"build:web": "npm --prefix web run build"`, `"package:portable": "node scripts/package-portable.mjs"`. `config.json` defaults: `host: "0.0.0.0"`, `port: 3000`, `maxSearchResults: 500`, `maxTextPreviewBytes: 2097152`, `driveCacheMs: 15000`.
- [ ] **Step 2: Write failing tests in `server/test/paths-db.test.js`**
  Cover:
  - `normalizeWinPath` rejects `\0`, `\\.\C:`, `\\?\Volume{abc}`, relative traversal resolving outside valid drive, normalizes `d:/folder/../data` -> `D:\data`.
  - `classifyPath` case-insensitively flags `appRoot` and nested `c:\ssm\data\ssm.db` as `isProtected: true`, flags `C:\`, `C:\Windows`, `C:\Windows\System32`, `C:\Program Files`, `D:\System Volume Information`, `D:\$Recycle.Bin`, and `D:\` as `isSystem: true`, flags `D:\.ssm-trash` and children as `isTrashInternal: true`, and leaves `D:\DataKantor\laporan #1 (final).pdf` false for all three.
  - `validateName` rejects `""`, `"."`, `".."`, `"a/b"`, `"a:b"`, `"file."`, `"CON"`, `"nul.txt"`, accepts `"Laporan 2026 & Rekap #1 (100%).pdf"`.
  - `createDb` (using temp dir): creates all 4 tables (`favorites`, `trash_items`, `activity_logs`, `recent_items`), verifies CRUD round-trips and ordering, handles case-insensitive Windows path deduplication.
- [ ] **Step 3: Run `node --test server/test/paths-db.test.js` and verify it fails**
  Expected: FAIL (missing modules).
- [ ] **Step 4: Implement `server/src/config.js`, `server/src/db.js`, and `server/src/paths.js`**
  Use `node:sqlite` `DatabaseSync` with `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`. Store `path_key` normalized lowercase for Windows case-insensitive uniqueness on `favorites` and `recent_items` while keeping original display `path`.
- [ ] **Step 5: Run `node --test server/test/paths-db.test.js`**
  Expected: PASS (all tests green).

---

### Task 2: Windows Drive Enumeration & Per-Drive Trash Storage

**Files:**
- Create: `server/src/drives.js`
- Create: `server/src/trash.js`
- Test: `server/test/drives-trash.test.js`

**Interfaces:**
- Consumes: `getDriveRoot`, `classifyPath`, `resolveUniqueName` from `paths.js`; `addTrashItem`, `getTrashItem`, `listTrashItems`, `deleteTrashItem`, `clearTrashItems` from `db.js`.
- Produces:
  - `createDriveService({ cacheMs, systemDrive, execFn?, probeFn? }) -> { listDrives(forceRefresh?: boolean): Promise<DriveInfo[]>, getDriveInfo(p: string): Promise<DriveInfo | null> }` where `DriveInfo = { id: "C:\\", letter: "C", name: string, type: "fixed" | "removable" | "network" | "optical", fileSystem: string, total: number, free: number, used: number, readOnly: boolean, offline: boolean }`
  - `parseCimDriveOutput(jsonText: string) -> DriveInfo[]` (handles single object vs array returned by PowerShell `ConvertTo-Json`)
  - `moveToTrash(targetPath: string, opts: { db, appRoot, trashRootOverride? }) -> Promise<TrashRecord>`
  - `restoreFromTrash(id: string, opts: { db, appRoot }) -> Promise<{ restoredPath: string, renamed: boolean }>`
  - `deleteTrashPermanently(id: string, opts: { db }) -> Promise<void>`
  - `emptyTrash(opts: { db }) -> Promise<{ deleted: number, errors: Array<{ id, message }> }>`

- [ ] **Step 1: Write failing tests in `server/test/drives-trash.test.js`**
  Cover:
  - `parseCimDriveOutput` handles both single-object JSON and array JSON, maps `DriveType` 2/3/4/5 accurately, flags optical as `readOnly: true`.
  - `createDriveService` caches results for `cacheMs` and falls back to `probeFn` when `execFn` throws/times out; skips inaccessible offline network drives without throwing.
  - `moveToTrash` moves a file & folder into `.ssm-trash\<id>` inside the same drive root (using `trashRootOverride` in tests), records metadata + computed size in SQLite, hides `.ssm-trash` cleanly, and restores back to original path (or auto-renamed unique name if original path is already occupied).
  - `deleteTrashPermanently` removes both disk item and DB record; `emptyTrash` clears all and reports partial errors without aborting remaining items.
- [ ] **Step 2: Run `node --test server/test/drives-trash.test.js` and verify it fails**
- [ ] **Step 3: Implement `server/src/drives.js` and `server/src/trash.js`**
  In `drives.js`, PowerShell command sets `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8` and runs `Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID,VolumeName,DriveType,Size,FreeSpace,FileSystem | ConvertTo-Json -Compress` with 5s timeout; fallback probes `A:\`–`Z:\` with `fs.access` + `fs.statfs`. On Windows, when creating `.ssm-trash`, ignore errors from optional `attrib +h`.
- [ ] **Step 4: Run `node --test server/test/drives-trash.test.js`**
  Expected: PASS.

---

### Task 3: Async Background Job Runner & Bounded Abortable Search

**Files:**
- Create: `server/src/jobs.js`
- Create: `server/src/search.js`
- Test: `server/test/jobs-search.test.js`

**Interfaces:**
- Consumes: `classifyPath`, `resolveUniqueName` from `paths.js`.
- Produces:
  - `createJobManager() -> { createJob(type: "copy" | "move" | "delete", label: string, runner: (ctx: { signal: AbortSignal, update(patch) }) => Promise<any>) -> JobView, getJob(id: string) -> JobView | null, listJobs() -> JobView[], cancelJob(id: string) -> JobView | null }` (retains latest 50 finished jobs in memory)
  - `copyPathMerge(src: string, destDir: string, opts: { conflict: "rename" | "overwrite" | "skip", signal?, onProgress? }) -> Promise<{ count: number, bytes: number, targetPath: string }>`
  - `movePathMerge(src: string, destDir: string, opts: { conflict: "rename" | "overwrite" | "skip", signal?, onProgress? }) -> Promise<{ count: number, bytes: number, targetPath: string }>`
  - `searchFiles({ root, query, maxResults, maxDepth, appRoot, signal, showHidden }) -> Promise<{ results: SearchEntry[], truncated: boolean }>`

- [ ] **Step 1: Write failing tests in `server/test/jobs-search.test.js`**
  Cover:
  - `copyPathMerge` with folder `overwrite` merges inner files (`existing-only.txt` preserved, conflicting file overwritten, new file added).
  - `copyPathMerge` with `rename` creates unique destination name; `skip` leaves existing file untouched.
  - `movePathMerge` falls back to copy+remove cleanly when `EXDEV` is simulated (via injectable `renameFn`).
  - `createJobManager` tracks `pending`/`running`/`completed`/`failed`/`cancelled`, aborts runner via `AbortSignal`, and caps finished history.
  - `searchFiles` matches case-insensitively, skips `.ssm-trash`, obeys `maxResults` (`truncated: true`), skips unreadable entries without throwing, and stops early when `AbortSignal` aborts.
- [ ] **Step 2: Run `node --test server/test/jobs-search.test.js` and verify it fails**
- [ ] **Step 3: Implement `server/src/jobs.js` and `server/src/search.js`**
  Stream file copies via `fs.createReadStream`/`fs.createWriteStream` + `pipeline` (with `signal`) so multi-GB files stay low-RAM. Prevent copying/moving a folder into itself or its own descendant!
- [ ] **Step 4: Run `node --test server/test/jobs-search.test.js`**
  Expected: PASS.

---

### Task 4: Express API Server & Streaming File Routes

**Files:**
- Create: `server/src/routes/drives.js`
- Create: `server/src/routes/files.js`
- Create: `server/src/routes/search.js`
- Create: `server/src/routes/trash.js`
- Create: `server/src/routes/favorites.js`
- Create: `server/src/routes/activity.js`
- Create: `server/src/routes/jobs.js`
- Create: `server/src/index.js`
- Test: `server/test/api.test.js`

**Interfaces:**
- Consumes: `loadConfig`, `createDb`, `normalizeWinPath`, `validateName`, `classifyPath`, `resolveUniqueName`, `createDriveService`, `moveToTrash`, `restoreFromTrash`, `deleteTrashPermanently`, `emptyTrash`, `createJobManager`, `copyPathMerge`, `movePathMerge`, `searchFiles`.
- Produces: `createApp(overrides?: Partial<{ config, db, driveService, trashRootOverride }>) -> { app, db, jobs, close() }` listening on `config.host:config.port` when run directly (`index.js`), serving all `/api/*` endpoints from the spec + static `config.publicDir` with SPA fallback.

- [ ] **Step 1: Write failing integration tests in `server/test/api.test.js`**
  Start `createApp` on ephemeral port `0` against a temp root directory. Cover:
  - `GET /api/drives` returns drives + server info (`hostname`, `port`, `appRoot`, `ips`).
  - `POST /api/files/folder`, `GET /api/files` (with sorting, hiding `.ssm-trash`, skipping broken entry gracefully), `POST /api/files/rename`, `POST /api/files/copy`, `POST /api/files/move`, `POST /api/files/delete` (trash & permanent).
  - Protected path mutation returns `403` (`isProtected`); system path mutation without `confirmSystem: true` returns `409` with `{ requiresConfirm: true, reason: "system" }`.
  - `POST /api/files/upload` streams multipart file (including nested `relativePath` folder upload), respects `conflict=rename|overwrite|skip`, handles spaces/`#`/`&`/`%` in filenames, and leaves zero `.ssm-part-*` temp files when aborted mid-stream.
  - `GET /api/files/download` returns `200`/`206` with `Range` header, `Content-Disposition: attachment`, and `X-Content-Type-Options: nosniff`.
  - `GET /api/files/preview` returns `nosniff`, serves `.html` as `text/plain` (never active `text/html`), caps text preview at `maxTextPreviewBytes`, serves `.svg` as `image/svg+xml` with `Content-Security-Policy: sandbox`.
  - `POST /api/files/download-zip` streams a valid non-empty ZIP (`PK\x03\x04` header) for selected files/folders.
  - `GET /api/search`, `/api/trash*`, `/api/favorites`, `/api/recent`, `/api/activity`, `/api/jobs*` round-trip.
- [ ] **Step 2: Run `node --test server/test/api.test.js` and verify it fails**
- [ ] **Step 3: Implement all route modules and `server/src/index.js`**
  Write uploaded files to a `.ssm-part-<uuid>` temp file inside target dir and clean it up in `req.on('aborted')` / stream error handlers before returning; atomically rename on completion (or merge per `conflict`). Detect Windows `EPERM`/`EACCES`/`EBUSY` and return `403`/`423` with clear Indonesian messages. Log client IP (`req.ip` cleaned of `::ffff:`) in `activity_logs`.
- [ ] **Step 4: Run `node --test server/test/*.test.js`**
  Expected: PASS (all unit + API integration tests green).

---

### Task 5: React/Vite Frontend Shell, Theme & Drive/File Browsing

**Files:**
- Create: `web/package.json`
- Create: `web/vite.config.js`
- Create: `web/index.html`
- Create: `web/src/index.css`
- Create: `web/src/lib/format.js`
- Create: `web/src/lib/api.js`
- Create: `web/src/components/Sidebar.jsx`
- Create: `web/src/components/TopBar.jsx`
- Create: `web/src/components/DriveGrid.jsx`
- Create: `web/src/components/FileBrowser.jsx`
- Create: `web/src/App.jsx`
- Create: `web/src/main.jsx`

**Interfaces:**
- Consumes: REST API endpoints from Task 4 (proxied `/api` -> `http://127.0.0.1:3000` in dev via `vite.config.js`).
- Produces: Clean Google Drive–style Indonesian UI with light/dark theme toggle, **zero external URLs/CDNs** (system font stack `"Segoe UI", system-ui, -apple-system, sans-serif`, `lucide-react` bundled icons), deep-link URL sync (`/?path=<encoded>`), responsive mobile drawer sidebar, Drive capacity cards, breadcrumb bar, Grid & List views, sort controls, multi-select, hidden-file toggle, and contextual selection toolbar.

- [ ] **Step 1: Scaffold `web/` with React 19, Vite, Tailwind CSS v4 (`@tailwindcss/vite`), `lucide-react` and install deps**
  Verify `web/index.html` has zero `<link>`/`<script>` pointing to any external domain; set `<title>Server Storage Manager</title>` and inline SVG favicon data URI.
- [ ] **Step 2: Create `web/src/lib/format.js` and `web/src/lib/api.js`**
  `formatBytes`, `formatDateId` (`Intl.DateTimeFormat('id-ID', ...)`), `getFileCategory(ext)` (`image`, `video`, `audio`, `pdf`, `text`, `archive`, `office`, `other`), and full API client including `uploadFilesWithProgress(files, targetPath, conflict, confirmSystem, onProgress, onAbortRef)`.
- [ ] **Step 3: Build `Sidebar.jsx`, `TopBar.jsx`, `DriveGrid.jsx`, `FileBrowser.jsx`, `App.jsx`, `main.jsx`**
  Clean neutral surface palette with crisp blue accent (`#1a73e8` light / `#60a5fa` dark), clear capacity bars on drive cards (amber >=80%, red >=92%), badges for `Sistem`, `Dilindungi`, `Jaringan`, `Read-only`, `Offline`, smooth drag-and-drop overlay across the whole main workspace, and keyboard shortcuts (`Ctrl+A`, `Delete`, `Backspace`/Up, `Escape`).
- [ ] **Step 4: Run `npm --prefix web run build`**
  Expected: PASS with clean `web/dist/` output.

---

### Task 6: Frontend Modals, Upload Drawer, Trash, Activity & Job Progress

**Files:**
- Create: `web/src/components/UploadDrawer.jsx`
- Create: `web/src/components/PreviewModal.jsx`
- Create: `web/src/components/MoveCopyModal.jsx`
- Create: `web/src/components/ConfirmDialog.jsx`
- Create: `web/src/components/TrashView.jsx`
- Create: `web/src/components/ActivityView.jsx`
- Create: `web/src/components/JobsToast.jsx`
- Modify: `web/src/App.jsx`

**Interfaces:**
- Consumes: `api.js` and state handlers from `App.jsx`.
- Produces: Complete end-to-end UX for:
  - Drag & drop / picker file & folder uploads with live progress bar, speed/bytes, conflict selector (`Ganti nama otomatis` / `Timpa (merge folder)` / `Lewati`), cancel button.
  - Inline preview modal (image with prev/next arrows, video/audio player, PDF iframe, capped read-only code/text viewer, safe fallback download card for non-native formats like `.mkv`/`.docx`/`.xlsx`).
  - Folder tree picker modal for Move & Copy (allows switching across all drives, creating new folder inside destination, conflict selector).
  - Double-confirm safety dialog when touching `isSystem` paths (requires checking confirmation / typing folder name on destructive delete/move) and clear Indonesian toast notifications on errors (`EPERM`, protected app root, disk full).
  - Dedicated views for **Terbaru**, **Favorit**, **Sampah** (restore / permanent delete / empty trash), **Aktivitas** (table with client IP, action, path, WIB timestamp), and floating **JobsToast** polling `/api/jobs` for large async copy/move/delete jobs with cancel button.

- [ ] **Step 1: Implement all 7 components and wire them into `App.jsx`**
- [ ] **Step 2: Run `npm --prefix web run build`**
  Expected: PASS with zero build errors.

---

### Task 7: Windows Portable Packager & Auto-Start Deployment Scripts

**Files:**
- Create: `scripts/package-portable.mjs`
- Create: `scripts/templates/start.bat`
- Create: `scripts/templates/stop.bat`
- Create: `scripts/templates/allow-firewall.bat`
- Create: `scripts/templates/install-autostart.bat`
- Create: `scripts/templates/uninstall-autostart.bat`
- Create: `scripts/templates/README-DEPLOY.txt`

**Interfaces:**
- Consumes: `web/dist/`, `server/src/`, root `package.json` & `config.json`, host `process.execPath` (`node.exe`).
- Produces: Self-contained `dist-portable/ServerStorageManager/` ready to zip/paste straight onto `10.122.130.202` (Windows Server 2019 x64, offline, blank).
  - `runtime/node.exe` copied from host Node v24 x64.
  - `server/src/`, `server/package.json`, production-only `node_modules/` (via copying installed prod packages or `npm ci --omit=dev` cleanly without dev dependencies).
  - `public/` copied from `web/dist/`.
  - `data/` empty folder created on first run.
  - `config.json` (port `3000`, host `0.0.0.0`).
  - `start.bat`: runs `runtime\node.exe server\src\index.js`, detects & prints local IPv4 addresses (`http://<IP>:8080`), logs stdout/stderr to `data\server.log` (optional `--bg` / `--foreground` mode), writes `data\server.pid`, warns clearly if port is already in use.
  - `stop.bat`: reads `data\server.pid` and terminates cleanly via `taskkill /PID ... /T /F` (plus deletes stale PID).
  - `allow-firewall.bat`: verifies Admin rights, reads port from `config.json` via PowerShell, adds inbound TCP rule `Server Storage Manager` via `netsh advfirewall firewall add rule`.
  - `install-autostart.bat`: verifies Admin rights, registers Windows Task Scheduler task `ServerStorageManager` (`ONSTART`, runs as `SYSTEM` with highest privileges, executes a small launcher `run-service.bat` / `wscript` hidden loop that restarts `node.exe` after 5s if it exits unexpectedly, sets restart-on-failure & no execution time limit via PowerShell `Set-ScheduledTask` / `schtasks`), also calls `allow-firewall.bat` logic or reminds to allow firewall, and starts the task immediately!
  - `uninstall-autostart.bat`: stops and removes the `ServerStorageManager` scheduled task.
  - `README-DEPLOY.txt`: short Indonesian step-by-step guide specifically for `10.122.130.202` (Windows Server 2019 offline): copy folder -> right-click `install-autostart.bat` Run as administrator -> open `http://10.122.130.202:3000` from LAN PCs -> notes on changing port to `80` in `config.json` & backup of `data/ssm.db`.

- [ ] **Step 1: Create `scripts/templates/*` (including `run-service.bat` hidden launcher with crash-restart loop and log rotation)**
- [ ] **Step 2: Create `scripts/package-portable.mjs`**
  Also runs an automated **offline check** scanning `dist-portable/ServerStorageManager/public/**/*.{html,css,js}` for external CDN URLs (`fonts.googleapis.com`, `fonts.gstatic.com`, `cdn.jsdelivr.net`, `unpkg.com`, `cdnjs.cloudflare.com`) and fails the package step if any are found.
- [ ] **Step 3: Run `npm run package:portable`**
  Expected: PASS, producing `dist-portable/ServerStorageManager/` with `runtime/node.exe`, `public/`, `server/`, `node_modules/`, `config.json`, and all `.bat` + `README-DEPLOY.txt` files.

---

### Task 8: End-to-End Verification & Portable Offline Smoke Test

**Files:**
- Verify: `dist-portable/ServerStorageManager/` (no extra source edits unless bugs surface).

- [ ] **Step 1: Run full automated test suite**
  Run: `npm test`
  Expected: PASS (all unit + API integration tests pass, 0 failures).
- [ ] **Step 2: Smoke-test the actual portable bundle using its bundled `runtime/node.exe`**
  Launch `dist-portable/ServerStorageManager/runtime/node.exe` on a temporary port (e.g. `18089`), verify:
  - `GET /` returns `200` with `<title>Server Storage Manager</title>` and zero external CDN tags.
  - `GET /api/drives` returns real local Windows drives with `total`/`free`/`used` bytes.
  - `GET /api/files?path=<tempTestDir>` works, `GET /api/activity` records requests, and `POST /api/files/delete` on `appRoot` returns `403`.
  - Cleanly stop the test server process and delete the temporary test data folder (`data/ssm.db` reset clean inside `dist-portable/ServerStorageManager/` so it ships spotless!).
- [ ] **Step 3: Print final portable folder summary (size, contents, exact deploy steps for `10.122.130.202`).**
