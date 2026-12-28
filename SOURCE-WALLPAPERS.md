# Source Wallpapers 1.0.1 · 原画壁纸扩展

**2026-12-27 · 非官方 Windows 增强版 · GPL-3.0-only**

本扩展基于 [XiGuaOhh 的 Codex Prism v0.4.7](https://github.com/XiGuaOhh/codex-prism/releases/tag/v0.4.7) 二次开发。上游为 [RMvdesi 的 Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)。保留原作者及贡献者的署名、许可和设置面板中的致谢。本项目由独立开发者维护，与 OpenAI、Wallpaper Engine、Steam 及各壁纸作者没有官方隶属或代言关系。

按 **Alt + Shift + P** 打开 Prism Dock，在「壁纸」中开启图库及 Wallpaper Engine。直接选择视频或原图即可。原生场景的分辨率和帧率可以分别设置。选择 Night City Rain 后可切换「WebGL 雨滴」和「仅原片」。选「原引擎」并确认「本次运行」，可让 Wallpaper Engine 执行本机订阅项目的原网页。请只对信任的内容启用。

## 本次修改

- 扩展 Windows 创意工坊扫描，支持多个 Steam 库、更多已验证结构的场景包、原始 MP4 与 WebM、可识别的本地网页背景和简单的跨项目背景引用。
- 新增独立 WebGL 2 雨滴渲染器。以原片作为实时纹理，模拟凝结、滑落、并滴、拖尾和折射。保留原视频单独播放的选项。
- 新增最高 3840×2160、60 FPS 的场景目标和实时统计。默认使用 JPEG 兼容路径。源代码中保留本地 FFmpeg、NVENC 和 WebCodecs 可选支持，发布包不含本机编码器配置。
- 修正在高 DPI 屏幕上弹出窗口和内层网页视图的尺寸，处理只在启动时设置一次画布大小的项目。
- 本版已将扩展合并到完整安装包，不需要额外下载或单独安装。保留原来的快捷键、主题和桌宠。请从主项目的 Install.cmd 安装。

作者原始网页和资源均来自使用者自己的合法本地订阅。程序包不含任何创意工坊内容、Wallpaper Engine、FFmpeg 二进制文件、个人配置或签名密钥。夜之城兼容目标见 [Night City Rain](https://steamcommunity.com/sharedfiles/filedetails/?id=3787104937)。作者标注的雨效来源见 [Lucas Bebber / Codrops RainEffect](https://github.com/codrops/RainEffect)。这里的 WebGL 适配器独立实现，未复制该壁纸的脚本、贴图或着色器。

## Modification notice

Source Wallpapers 1.0.1 is an unofficial, independently maintained modification dated 2026-12-27. It extends Codex Prism 0.4.7 by XiGuaOhh, derived from Obsidian Prism by RMvdesi. The add-on changes the media catalog, preference handling, rendering, Dock controls, scene capture, installation and regression tests. Distribution is under GPL-3.0-only. Retain LICENSE, NOTICE, THIRD_PARTY_NOTICES.md, this notice and the visible upstream credits. Upstream names identify compatibility and authorship only.
