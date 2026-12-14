# @xiaoxia/dsh-sidebar-plus

Minimal-surface external DeepSeek Harness (DSH) plugin providing three focused sidebar enhancements without maintaining a fork of `dsh-better-sidebar`.

## Modules

Each feature is split into an independently toggleable subpath plugin inside DSH Plugin Manager:

1. **Terminal Enhancement (`@xiaoxia/dsh-sidebar-plus/terminal`)**
   - Takes over DSH's native right-sidebar `terminal` tab at `extension` priority (disabling reverts immediately to DSH's built-in terminal).
   - PuTTY-style right-click (copies when text is selected, pastes when empty).
   - Bare `Ctrl+C` always sends `SIGINT`; `Ctrl+Shift+C` / `Cmd+C` copies; `Ctrl+V` / `Ctrl+Shift+V` / `Cmd+V` pastes.
   - Double-click tab title to rename in place (with IME composition guard).
   - Guide card with on-demand shell selector menu and shortcut badge.
   - Mobile coarse-pointer assist key bar, read-only / Take Control banner, and live host font/theme sync.
   - Automatically adds an enhanced bottom-dock terminal tab when `dsh-better-sidebar` is also installed.

2. **Windows Explorer (`@xiaoxia/dsh-sidebar-plus/explorer`)**
   - Adds a Windows-style Explorer tab to the right sidebar (works standalone on DSH and opens files in `dsh-better-sidebar` when installed).
   - Three views: **Tree**, **Details List** (Name / Type / Size / Date Modified columns with folders-first sorting), and **Large Icons** grid.
   - Single-directory flat navigation with up-one-level row, blank-area context menu (New Folder, New File, Upload Files, Upload Folder via `webkitdirectory`, Refresh).
   - Multi-select (`Click`, `Ctrl/Cmd+Click`, `Shift+Click`), batch action footer, and `@` composer reference copy/drag.

3. **Session Header Toggle Grouping (Root Bundle)**
   - Zero-coupling CSS rule moving `dsh-better-sidebar`'s bottom workbench toggle next to the right-sidebar toggle inside `conversation.session.header.utilities`.

## Development

```bash
pnpm install
pnpm run typecheck
pnpm run build
pnpm test
```
