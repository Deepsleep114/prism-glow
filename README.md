# Prism Glow

给 Windows 版 Codex 桌面端加入响应鼠标的壁纸类别，现在可以观看各个模型Token用量。优化了桌面性能，增加了壁纸分辨率，终于支持高精度壁纸以及特效了。

**[下载 Windows 版 v0.1.0](https://github.com/Deepsleep114/prism-glow/releases/download/v0.1.0/Prism-Glow-v0.1.0-Windows.zip)**　·　[使用指南](README.zh-CN.md)　·　[更新记录](CHANGELOG.md)　·　[GPL-3.0-only](LICENSE)

![深色外观、极光壁纸和按模型展示的示例数据](docs/preview.png)

*图为独立预览页。模型名称和数值都是演示样例。*

## 开始使用

1. 安装 [Node.js 22 或更高版本](https://nodejs.org/)。需要 Windows 版 Codex 桌面应用，只有命令行工具无法使用。
2. 从 [Releases](https://github.com/Deepsleep114/prism-glow/releases/latest) 下载 `Prism-Glow-v0.1.0-Windows.zip`。完整解压到一个长期保留的文件夹。
3. 双击 **Install.cmd**，核对提示后输入 **Y** 并回车。无需安装 npm 依赖。
4. 保存工作，从系统托盘完全退出 Codex。在开始菜单打开 **Codex (Prism)**，按 **Alt + Shift + P** 打开面板。

已有 Codex Prism 的用户请先保留旧版目录。两版共用用户设置、启动入口和登录启动任务，一次启用一个版本。安装脚本会在本机备份已有配置和启动脚本。

## 三个入口

| 面板 | 试一试 |
| --- | --- |
| 外观 | 选「清透」「磨砂」或「流光」。保留正在使用的壁纸，再单独调整玻璃折射和环境光。 |
| 壁纸 | 选内置风景、导入图片或视频，打开「光随鼠标」。装有 Wallpaper Engine 且有兼容项目时，主窗口会出现工坊图库。 |
| 数据 | 点「读取本机用量」，切换今天、近 7 天、近 30 天。展开模型可看输入、缓存、输出、推理和响应次数。 |

数据中心只在点击时读取本机用量条目。结果保留在内存中，关闭面板后清除。计数取决于本机可用日志，包含归档和子任务。**它和账号账单、首页热力图各自独立。** 同一目录内的不同账号可能合计。安装包没有个人会话、壁纸订阅或第三方播放器。

## 使用边界与卸载

这是非官方社区项目。启动器使用本机回环调试端口，其他本地程序可能通过该端口控制应用。请在可信电脑上使用。客户端升级可能影响兼容性。网页壁纸的原引擎模式需要每次明确确认，可能联网或播放音频。

双击 **Uninstall.cmd** 移除当前 Prism 启动入口，保留本地设置与图库。完全退出后再从原始 Codex 快捷方式打开。切回旧版、使用说明和测试命令见 [中文指南](README.zh-CN.md)。

## 来源与许可

本版由 [Deepsleep114](https://github.com/Deepsleep114) 于 2026-12-28 基于 [XiGuaOhh / Codex Prism v0.4.7](https://github.com/XiGuaOhh/codex-prism/tree/v0.4.7) 修改。原作为 [RMvdesi / Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)。与 OpenAI、上游作者和 Wallpaper Engine 没有官方隶属或代言关系。

[GPL-3.0-only](LICENSE) · [修改声明](NOTICE) · [第三方致谢](THIRD_PARTY_NOTICES.md) · [更新记录](CHANGELOG.md)

## English

An unofficial Windows edition of Codex Prism with three glass presets, pointer-responsive backgrounds, local Wallpaper Engine integration and an on-demand breakdown of local token usage by model. Extract the full archive, keep it in place and run **Install.cmd** with Node.js 22+. Quit the desktop app completely, then start **Codex (Prism)** and press **Alt + Shift + P**. Use **Uninstall.cmd** to remove the shared launcher. Read usage only on trusted profiles, as the local 30-day snapshot can include several accounts. This unofficial launcher enables loopback debugging, which other local processes may access.
