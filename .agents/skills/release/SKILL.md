---
name: release
description: >-
  Use this skill whenever the user asks to cut a release (e.g., "发版", "发布新版本", "release").
  Automates bumping the version, summarizing recent changes into release-notes.json, committing,
  pushing, and tagging to trigger the GitHub Actions release workflow.
---

# Release Workflow

Follow these steps whenever the user asks to release a new version ("发版"):

## 1. Determine Version & Gather Changes
1. Read `reading_assistant/VERSION` (e.g. `v0.3.18`) and `readest/apps/readest-app/package.json` to get the current Noesis `version`.
   - Note: `readest/apps/readest-app/src-tauri/tauri.conf.json` already sets `"version": "../package.json"`. Always keep `reading_assistant/VERSION` (`v<new_version>`) and `readest/apps/readest-app/package.json` (`<new_version>`) in sync.
2. Unless the user specifies a version (e.g. `0.4.0`), bump the patch version by 1 (e.g. `0.3.18` -> `0.3.19`).
3. Inspect recent commits since the last tag (`git describe --tags --abbrev=0 2>/dev/null` or `git log -n 20 --oneline`) to summarize user-facing features and bug fixes.

## 2. Update Version and Release Notes
1. Update `reading_assistant/VERSION` to `v<new_version>` and `"version"` in `readest/apps/readest-app/package.json` to `<new_version>`.
2. Prepend a new entry at the top of `"releases"` in `readest/apps/readest-app/release-notes.json` using today's date (`YYYY-MM-DD`) and concise Chinese user-facing `notes` (2–6 bullet items summarizing the key changes):
   ```json
   "<new_version>": {
     "date": "YYYY-MM-DD",
     "notes": [
       "...",
       "..."
     ]
   }
   ```
3. Verify `release-notes.json` and `package.json` are valid JSON (`node -e "JSON.parse(require('fs').readFileSync('...'))"`).

## 3. Commit, Push, and Tag
1. Check `git status -s` and stage **only** the release-related files (plus any pending release config files if this is the initial release setup, never unrelated dirty files):
   ```bash
   git add reading_assistant/VERSION readest/apps/readest-app/package.json readest/apps/readest-app/release-notes.json
   ```
2. Commit and push to `main`:
   ```bash
   git commit -m "chore(release): v<new_version>"
   git push
   ```
3. Create and push the tag `v<new_version>` to trigger `.github/workflows/release.yml`:
   ```bash
   git tag v<new_version>
   git push origin v<new_version>
   ```
   - Note: If `git` fails on `.git/index.lock` or network in the sandbox, re-run with `BypassSandbox: true`.

## 4. Report to User
Summarize:
- New version & tag (`v<new_version>`)
- The release notes written to `release-notes.json`
- Confirmation that the commit and tag were pushed to trigger the GitHub Actions release build (macOS, Windows, Android APK).
