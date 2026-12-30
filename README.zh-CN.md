# Wallpaper Codex Engine

[English](README.md#wallpaper-codex-engine) · **简体中文**

给 Windows 版 Codex 桌面端加入响应鼠标的壁纸类别，现在可以观看各个模型Token用量。优化了桌面性能，增加了壁纸分辨率，终于支持高精度壁纸以及特效了。

**[下载 Windows 最新正式版](https://github.com/Deepsleep114/prism-glow/releases/latest)** · [全部版本](https://github.com/Deepsleep114/prism-glow/releases) · [开始使用](#开始使用) · [分模型用量](#分模型用量)

Prism Glow 已更名为 **Wallpaper Codex Engine**，沿用原设置、壁纸图库和 **Codex (Prism)** 入口。[更新记录](CHANGELOG.md)

> **[Wallpaper Engine 原生联动与性能优化](#wallpaper-engine)**
>
> 在 Codex 里直接挑选已下载的创意工坊壁纸。视频可直接播放原片，原生场景最高可选 **4K**，还能在「纯实时」和「省电循环」之间切换。

![极光湾壁纸与中文数据面板，展示近 7 天用量和三个示例模型的 Token 占比](docs/preview.png)

*图为独立预览页。模型名称和数值都是演示样例。*

### 可选的 Codex 额度岛

[构建与使用 Windows 试用版](docs/quota-island.zh-CN.md)。WCE 三角按钮左侧显示最近一个官方统计日的 Token 用量，点击查看剩余额度和重置时间。也可改用能拖动的独立桌面悬浮窗。两种面板都使用 Token Monitor 的 Windows 11 原生背景。可选彩边折射需在本机采样可见面板下方的像素。折射、副号与历史保存默认关闭。这个试用版独立于 v0.1.1 安装包。

“Token 使用量”可以按自然周查看每天的用量，也可以对比连续八周。默认使用官方账号统计。主动选择“本机”后才会扫描所选配置目录的会话和归档日志，提取用量记录。两种统计分开显示。

## 开始使用

需要 **Windows 版 Codex 桌面应用** 和 [Node.js 22 或更高版本](https://nodejs.org/)。只装命令行工具无法使用。即使没有安装 Wallpaper Engine，也能用内置壁纸、本地图片和视频，还能看用量统计。

1. 打开[最新正式版](https://github.com/Deepsleep114/prism-glow/releases/latest)，在 **Assets**（附件）中下载文件名以 `-Windows.zip` 结尾的安装包，完整解压到一个长期保留的文件夹。
2. 双击 **Install.cmd**，核对提示后输入 **Y** 并回车。程序会为当前用户创建开始菜单快捷方式，并配置登录启动。无需安装 npm 依赖。
3. 保存工作，从系统托盘完全退出 Codex，再从开始菜单打开 **Codex (Prism)**。
4. 按 **Alt + Shift + P** 打开面板。固定面板后可以边聊天边调整。要切换为中文，选择「系统 → 界面语言 → 中文」。

**已经装过 Prism Glow 或 Codex Prism？** 请先保留旧版目录。两版共用设置、启动入口和登录启动任务，一次启用一个版本。详见[备份与卸载](#备份与卸载)。

**请在可信电脑上使用。** 启动器会开启本机回环调试端口，其他本地程序可能通过该端口控制 Codex。关闭美化时端口仍然开放。如需结束调试，请保存工作，从系统托盘完全退出，再用普通 **Codex** 入口启动。

<details>
<summary>检查安装环境或排查面板未显示的问题</summary>

在解压目录打开 PowerShell，运行 `.\Install.cmd --check`。它会检查 Windows 客户端、Node.js、界面编译、内置资源、已有配置和启动入口，不会安装。遇到其他程序的同名快捷方式时，安装会停止并保留原件。如果启动器提示普通版 Codex 已打开，请先保存工作，从托盘完全退出后再打开 **Codex (Prism)**。启动器不会强制结束会话。

客户端更新后，部分页面的结构可能发生变化。**当前开发版**可在「系统 → 窗口兼容性 → 检查」中检查当前窗口的界面框架、标题栏和输入区，不读取对话。如果页面尚未就绪，先打开对话，等待加载完成后再试。这个按钮尚未包含在 v0.1.1 安装包中。

面板打不开时，可在项目目录运行 `npm.cmd run probe`。开发版的 `windows` 会分别列出主窗口和分离窗口的状态。`primaryOk` 表示首选窗口的检查结果，`ok` 要求所有窗口通过。某个窗口仍在加载时，其他窗口的壁纸会继续运行。

</details>

## Wallpaper Engine

1. 启动 Steam 版 64 位 Wallpaper Engine。在创意工坊订阅兼容的壁纸，等待下载完成。
2. 在 Codex 主窗口按 **Alt + Shift + P**，打开「壁纸」，先选一张基础壁纸，比如「极光湾」。
3. 打开 **Wallpaper Engine** 图库。Wallpaper Codex Engine 会从多个 Steam 库中查找兼容的工坊项目。选中项目即可使用，切回普通壁纸就能停止工坊播放。

| 想要的效果 | 怎么选 |
| --- | --- |
| 看原生场景的实时变化 | 选「**纯实时**」。场景分辨率可选原生、1080p、1440p 或 4K，渲染上限可选 24、30 或 60 FPS。窗口隐藏时暂停采集。 |
| 用电池时减少持续渲染 | 选「**省电循环**」。最多缓存 24 秒画面，以最高 24 FPS 循环播放。缓存完成后停止实时采集。 |
| 保留视频原画质 | 选择兼容的 **MP4** 或 **WebM** 工坊壁纸，直接播放原片。打开「光随鼠标」还可以叠加跟随指针移动的柔光。 |

**4K（3840 × 2160）和 60 FPS 是可设置的上限。** 实际清晰度与帧率取决于壁纸源文件、显卡和引擎设置。Wallpaper Codex Engine 不会修改 Wallpaper Engine 的全局帧率。

<details>
<summary>网页壁纸兼容性与雨滴特效</summary>

部分网页壁纸只支持预览或提取本地背景。选择 **Night City Rain** 后，可以切换「WebGL 雨滴」和「仅原片」。对于支持的项目，可选「原引擎 → 本次运行」，让 Wallpaper Engine 在聊天窗口之外运行原始网页。网页脚本可能联网或播放音频，每次运行都需要确认，请只对信任的项目启用。

安装包已包含[原画壁纸扩展](SOURCE-WALLPAPERS.md)，不含 Wallpaper Engine、工坊内容或第三方播放器。

</details>

## 玻璃质感与鼠标光效

第一次用可以试试「壁纸 → 极光湾」，打开「光随鼠标」，在画面上移动鼠标。再去「外观」选一种质感。想看清背景就选「清透」，想让文字更易读就选「磨砂」，喜欢移动高光和折射就选「流光」。切换质感会保留当前壁纸。

- 如果看不到光效，请开启 Windows 系统动画，将「外观 → 光效强度」调到大于零，在「动效」里选择「顺滑」或「灵动」，并关闭「Prism 轻量模式」。
- 最多保存 16 个本地导入项。图片支持 PNG、JPEG、WebP、GIF、AVIF，每张最多 25 MB。视频支持兼容的 MP4、WebM，每个最多 50 MB。内置视频单独计算。

## 分模型用量

打开「**数据 → 读取本机用量**」，选择「今天」「近 7 天」或「近 30 天」。展开任一模型，就能查看输入、缓存输入、输出、推理、缓存命中率和响应次数。

数据中心只在点击时读取本机用量条目。汇总结果只保留在内存中，不上传。点击「清除本次结果」或关闭面板即可清除。归档、子任务和同一目录下不同账号的用量可能一起统计，因此结果可能与账号账单、首页热力图不同。

<details>
<summary>统计口径、模型占比和首页热力图</summary>

- 程序扫描 `CODEX_HOME` 目录下的 `sessions` 和 `archived_sessions`，默认位置为 `%USERPROFILE%\.codex`。只解析 `token_usage_record` 用量条目，不解析聊天正文，不读取账号令牌，也不请求账号接口。
- 按本地日历日统计，包含今天。跨文件按响应 ID 去重，只计每次响应自己的用量，不重复累加线程总量。一次对话可以包含多次响应。
- **Token 总量** 为输入加输出。缓存输入已计入输入，推理已计入输出。**模型占比** 为该模型总量除以同一时段的本机总量。
- **缓存命中率** 为时段内缓存输入之和除以输入之和。没有输入时显示横线，缺少模型名时显示「未标注」。每个时段最多单列 128 个模型，其余有名称的模型合计到「其他模型」。
- 旧版日志、已清理的文件、缺少响应 ID 的记录或其他设备上的用量可能无法计入。遇到不可读条目、超过 64 KiB 的用量记录或达到扫描上限时，面板会提示结果不完整。
- 首页热力图只保存每日汇总。在多窗口之间交接时，去重信息只在内存中传递。可在「数据」下方开启，支持近 7 天、近 30 天或全年视图。读取本机用量不会覆盖历史热力图，清空热力图也不会删除会话文件。

</details>

## 备份与卸载

双击 **Uninstall.cmd** 移除共用的 Prism 启动入口。完全退出 Codex 后，从原始 **Codex** 快捷方式打开。本地设置和图库会保留。

<details>
<summary>切回原来的 Codex Prism</summary>

安装和卸载脚本会将已有的主要设置、工坊偏好和启动脚本备份到 `%USERPROFILE%\.codex-prism\glow-backups`，不复制图库或聊天记录。

如需恢复设置，请先在当前安装目录运行 `node bin/codex-prism.mjs stop`，再从改动前的备份还原需要的配置文件。最后在 **原来的完整程序目录** 运行 `node bin/codex-prism.mjs install`，切回旧版。

</details>

<details>
<summary>开发验证</summary>

在 Windows 项目根目录运行以下命令。

```powershell
npm.cmd test
npm.cmd run test:gates
```

[GitHub Actions](.github/workflows/checks.yml) 在推送到 main 或提交合并请求时检查 Windows 上的 Node.js 22 和 24。界面回归使用单独的测试浏览器和 [v0.1.0 源码](https://github.com/Deepsleep114/prism-glow/tree/v0.1.0)验证回退。请用合成数据测试，勿提交本机日志或用户配置。

如需在本机复现界面回归，把 `PRISM_PREVIOUS_DIR` 设为单独解压的 v0.1.0 项目根目录。未设置时，测试会省略旧版回退用例。下列依赖仅用于开发测试。

```powershell
npm.cmd install --no-save --package-lock=false --ignore-scripts playwright-core@1.62.1
node node_modules/playwright-core/cli.js install --no-shell chromium
$env:PRISM_BROWSER_PATH = node -p "require('playwright-core').chromium.executablePath()"
npm.cmd run test:renderer
```

[面板与光效](src/runtime/glow.js) · [本机统计](src/daemon/local-usage.mjs) · [壁纸服务](src/daemon/wallpaper-engine/service.mjs) · [日历布局](src/runtime/composer-controls.js)

</details>

## 来源与许可

[Deepsleep114](https://github.com/Deepsleep114) 于 2026-12-28 发布的 Prism Glow v0.1.0 基于 [XiGuaOhh 的 Codex Prism v0.4.7](https://github.com/XiGuaOhh/codex-prism/tree/v0.4.7) 修改。原作为 [RMvdesi 的 Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)。本项目独立维护，与 OpenAI、Wallpaper Engine 和上游作者没有官方隶属或代言关系。再分发时请保留许可证、声明和界面致谢。

[GPL-3.0-only](LICENSE) · [修改声明](NOTICE) · [第三方致谢](THIRD_PARTY_NOTICES.md) · [更新记录](CHANGELOG.md) · [English](README.md#wallpaper-codex-engine)
