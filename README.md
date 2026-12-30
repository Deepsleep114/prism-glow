# Wallpaper Codex Engine

**English** · [简体中文](README.zh-CN.md#wallpaper-codex-engine)

Bring your **Wallpaper Engine** library to the Codex desktop app for Windows. Set a live scene behind your chats, add a soft light that follows your pointer, and see token usage by model.

**[Download the latest Windows release](https://github.com/Deepsleep114/prism-glow/releases/latest)** · [All releases](https://github.com/Deepsleep114/prism-glow/releases) · [Install](#install) · [Usage](#token-usage)

Prism Glow is now **Wallpaper Codex Engine**. Your settings, wallpaper library and **Codex (Prism)** shortcut carry over. [Changelog](CHANGELOG.md)

> **[Wallpaper Engine integration](#wallpaper-engine)**
>
> Play Workshop videos directly or run native scenes at up to **4K**. On battery power, switch to **Eco loop** to replay a short clip instead of rendering every frame live.

![The Aurora wallpaper and the English Usage panel showing a seven-day chart and token shares for three sample models](docs/preview-en.png)

*Standalone preview with sample model names and token counts.*

### Optional quota island for Windows

[Build the Windows preview](docs/quota-island.zh-CN.md) to add the latest daily token count beside the WCE triangle. Click it to check remaining limits and reset times. You can also use a draggable desktop window. Both panels use Token Monitor's native Windows 11 background. Optional chromatic refraction samples pixels under the visible panel locally. Refraction, a second profile and saved history all start off. The companion is separate from the v0.1.1 installer.

The Token Usage tab shows daily counts by calendar week and totals across eight weeks. It uses the official account statistics by default. The optional local source counts usage records in the selected Codex profile's session and archive logs. Account totals and machine totals stay separate.

## Install

Install the **Codex desktop app for Windows** and [Node.js 22 or later](https://nodejs.org/). The Codex CLI alone won’t work. Built-in wallpapers, local media and usage reports work without Wallpaper Engine.

1. Open the [latest release](https://github.com/Deepsleep114/prism-glow/releases/latest). Under **Assets**, download the file ending in `-Windows.zip` and extract it into a folder you plan to keep.
2. Double-click **Install.cmd**, review the prompt, type **Y** and press Enter. The installer creates a Start menu shortcut and sets up automatic launch at sign-in for your Windows account. No npm dependencies are required.
3. Save your work and quit Codex completely from the system tray. Launch **Codex (Prism)** from the Start menu.
4. Press **Alt + Shift + P** to open the panel. Pin it to adjust settings while you chat. To switch the panel to English, choose **System → Language → EN**.

**Already using Prism Glow or Codex Prism?** Keep the old folder. Both versions share settings, a shortcut and a sign-in task. Enable only one version at a time. See [Backups and removal](#backups-and-removal).

**Use a trusted PC.** The launcher opens a local debugging port that other programs on the same computer could use to control Codex. Turning off visual effects leaves this port open. To end debugging, save your work, quit Codex from the system tray, then use the regular **Codex** shortcut.

<details>
<summary>Check your setup or fix a missing panel</summary>

Run `.\Install.cmd --check` in PowerShell from the extracted folder to check the Windows app, Node.js, the interface build, bundled media, saved settings and launcher state without installing. Setup stops if another program owns a shortcut with the same name. If the launcher says Codex is already running, save your work, quit from the tray and reopen **Codex (Prism)**. The launcher leaves running sessions alone.

Codex updates may change the layout. In the **development build**, choose **System → Compatibility → Check** to inspect the current window’s app frame, title bar and composer without reading chat content. If the page is not ready, open a chat and try again after it loads. The v0.1.1 installer predates this button.

If the panel won't open, run `npm.cmd run probe` from the project folder. The development build reports each main and detached window in `windows`. `primaryOk` describes the preferred window, while `ok` requires every window to pass. A loading window leaves wallpaper playback in other windows alone.

</details>

## Wallpaper Engine

1. Start the 64-bit Steam version of Wallpaper Engine. Subscribe to a compatible Steam Workshop item and wait for it to finish downloading.
2. In the main Codex window, press **Alt + Shift + P**. Open **Gallery** and select a built-in wallpaper such as **Aurora**.
3. Open **Wallpaper Engine** in the gallery. Wallpaper Codex Engine looks for compatible items across your Steam libraries. Select an item to start it, or switch back to a regular wallpaper to stop it.

| What you want | What to choose |
| --- | --- |
| A scene that keeps changing | **Live** renders native scenes as you work. Choose **Native**, **1080p**, **1440p** or **4K** under **Scene resolution**. Set **Frame limit** to **24**, **30** or **60 FPS**. Capture pauses when the window is hidden. |
| Less rendering on battery | **Eco loop** records up to 24 seconds of animation at up to 24 FPS. Once the loop is ready, live capture stops and the clip repeats. |
| The original video | Select a compatible **MP4** or **WebM** Workshop item to play the source file directly. You can still turn on **Pointer light**. |

**4K (3840 × 2160) and 60 FPS are selectable limits.** Actual resolution and frame rate depend on the source, your GPU and Wallpaper Engine settings. Wallpaper Codex Engine leaves the engine’s global frame rate unchanged.

<details>
<summary>Web wallpapers and rain effects</summary>

Some web projects support only a preview or a local background. For **Night City Rain**, switch between **WebGL rain** and **Video only**. On supported projects, **Original WE → Run once** lets Wallpaper Engine run the original web project outside the chat window. Confirm each run only for projects you trust. Scripts may access the network or play audio.

The ZIP includes the [Source Wallpapers extension](SOURCE-WALLPAPERS.md). Wallpaper Engine, Workshop content and third-party players are distributed separately.

</details>

## Glass and pointer effects

Try **Gallery → Aurora** and turn on **Pointer light**. Move your pointer across the wallpaper. In **Look**, choose **Clear** to see more of the scene, **Frost** for easier reading, or **Glow** for moving highlights and refraction. Changing the finish keeps your wallpaper.

- If the light is missing, enable Windows animations, set **Look → Intensity** above zero, select **Smooth** or **Ultra** in **Motion**, and turn off **Lightweight Prism**.
- Import up to 16 local items. Images can be PNG, JPEG, WebP, GIF or AVIF up to 25 MB each. Compatible MP4 and WebM videos can be up to 50 MB each. Built-in videos have a separate allowance.

## Token usage

Open **Usage → Read local usage**, then choose **Today**, **7 days** or **30 days**. Expand a model to see input, cached input, output, reasoning, cache hit rate and response count.

Wallpaper Codex Engine reads local usage records only when you ask. It keeps the summary in memory and uploads nothing. **Clear snapshot** or close the panel to discard the results. The totals can include archived sessions, subagents and multiple accounts sharing the same folder. They can differ from your account bill and the home heatmap.

<details>
<summary>How totals, percentages and the heatmap work</summary>

- The reader scans `sessions` and `archived_sessions` under `CODEX_HOME`, which defaults to `%USERPROFILE%\.codex`. It parses `token_usage_record` entries without decoding chat messages, reading account credentials or calling account APIs.
- Each period includes today and follows the local calendar. Each response ID counts once across files. Cumulative thread totals are excluded. One conversation can have many responses.
- **Total tokens** = input + output. Input already includes cached tokens. Output already includes reasoning tokens. **Model share** divides the model’s total by the local total for that period.
- **Cache hit rate** divides all cached input tokens by all input tokens in the period. A dash means there was no input. Models with no name appear as **Unspecified**. Each period shows up to 128 named models and groups any remaining names under **Other models**.
- Older logs, deleted files, records without response IDs and work on other devices can leave gaps. The panel flags partial results if it encounters unreadable records, finds usage records larger than 64 KiB or reaches a scan limit.
- The optional home heatmap stores daily totals separately. Windows share short-lived deduplication information in memory. Enable it under **Usage** and choose the last 7 days, the last 30 days or a full year. Reading usage leaves heatmap history intact. Clearing the heatmap keeps your session files.

</details>

## Backups and removal

Double-click **Uninstall.cmd** to remove the shared Prism launcher. Quit Codex completely and reopen it from the original **Codex** shortcut. Your settings and local gallery stay on disk.

<details>
<summary>Restore an earlier Codex Prism installation</summary>

The install and uninstall scripts back up existing settings, Workshop preferences and launch scripts in `%USERPROFILE%\.codex-prism\glow-backups`. The backups exclude wallpapers and conversations.

To restore settings, run `node bin/codex-prism.mjs stop` in the current installation folder, then restore the configuration files you need from the backup made before the change. Run `node bin/codex-prism.mjs install` in the **old installation folder** to switch back.

</details>

<details>
<summary>Developer checks</summary>

Run these commands in the project root on Windows.

```powershell
npm.cmd test
npm.cmd run test:gates
```

[GitHub Actions](.github/workflows/checks.yml) runs the Windows checks on Node.js 22 and 24 for pushes to main and pull requests. A separate UI job uses a test browser and the [v0.1.0 source](https://github.com/Deepsleep114/prism-glow/tree/v0.1.0) to exercise rollback. Use synthetic data and keep local logs and settings out of commits.

For the same UI checks locally, set `PRISM_PREVIOUS_DIR` to the root of a separate v0.1.0 checkout. Without it, the previous-host rollback case is omitted. The following dependencies are only needed for testing.

```powershell
npm.cmd install --no-save --package-lock=false --ignore-scripts playwright-core@1.62.1
node node_modules/playwright-core/cli.js install --no-shell chromium
$env:PRISM_BROWSER_PATH = node -p "require('playwright-core').chromium.executablePath()"
npm.cmd run test:renderer
```

[Panel and lighting](src/runtime/glow.js) · [Local usage](src/daemon/local-usage.mjs) · [Wallpaper service](src/daemon/wallpaper-engine/service.mjs) · [Heatmap layout](src/runtime/composer-controls.js)

</details>

## Credits and license

[Deepsleep114](https://github.com/Deepsleep114) released Prism Glow v0.1.0 on 2026-12-28 as an independent modification of [Codex Prism v0.4.7 by XiGuaOhh](https://github.com/XiGuaOhh/codex-prism/tree/v0.4.7), based on [Obsidian Prism by RMvdesi](https://github.com/RMvdesi/obsidian-prism). This community project has no official affiliation with or endorsement from OpenAI, Wallpaper Engine or the upstream authors. Keep the license, notices and in-app credits when redistributing.

[GPL-3.0-only](LICENSE) · [Modification notice](NOTICE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Changelog](CHANGELOG.md) · [简体中文](README.zh-CN.md#wallpaper-codex-engine)
