# Codex 额度岛 · Windows 本地试用

基于 Wallpaper Codex Engine 0.1.1 的独立扩展。运行它不用替换 WCE、修改 Codex 或新建调试端口。启动器提供两种显示方式。

| 模式 | 入口和使用方法 |
| --- | --- |
| 顶栏用量按钮，默认 | 先启动 Codex (Prism)。WCE 三角按钮左侧显示主号最近一个官方统计日的已用 Token 数。悬停只显示日期和精确值。点击或按 Alt + Shift + Q 查看玻璃面板。再次点击、按 Esc 或点击编辑器即可收起。 |
| 独立桌面悬浮窗 | 勾选“改用独立桌面悬浮窗”。可独立于 WCE 运行。拖动胶囊或展开面板顶部移动，悬停预览，点击固定，Esc 收起。双账号时紧凑视图优先显示每个账号的周额度。点击账号查看它的其他周期。右键切换材质、置顶、隐藏或退出。 |

## 构建和运行

使用 Windows 11 x64、商店版 Codex、Node.js 22 或更高版本、系统自带的 .NET Framework 4.8、WPF 和 Windows Runtime 元数据。无需 npm 生产依赖。请给构建工具指定一个新目录。可以在完整源码或便携包内的 `app` 目录中运行。

```powershell
node bin/quota-island.mjs self-check
node src/quota/windows/build.mjs .\dist\quota-local
```

打开新目录中的 `启动额度岛.exe`。如需同时只读查看已登录的 B 副号，启动前勾选对应选项。默认只看主号，历史只在内存中。选项按本次启动生效。启动器参数 `--button` 直接启动顶栏按钮，`--floating` 直接启动独立窗口。可以另加 `--dual` 读取 B 副号，另加 `--lens` 表示同意实时读取可见玻璃窗口下方的像素。启动器不会通过命令行直接开启长期保存。

单独运行 `node bin/quota-island.mjs start` 保留原来与 WCE 任务提示合并的中央胶囊。用 Ctrl+C 退出，`--dual` 开启副号，`--keep` 表示同意保留匿名历史。请避免同时启动两份。托盘图标的“停止并退出”会关闭本次启动的进程，已有的 Codex 和 WCE 保持运行。

## 桌面玻璃

- WPF 的 `GlassWindow.cs` 绘制胶囊、曲线和倒计时。`floating.mjs` 通过重定向的标准流传递当前视图。账号信息不传给背景组件。独立桌面模式不向 Codex 页面添加元素。
- 默认按钮模式只在已核验的 WCE 窗口挂载 `ui/trigger.js`。它按三角按钮的实际边界定位，空间不足时缩短标签或让出位置。按钮接收主号统计日期、总量与更新时间。点击时将屏幕坐标交给原生玻璃窗口。收起面板后关闭原生背景与光学采样，按正常间隔核对读数。
- [Token Monitor 的 Windows Edge Dock 背景](https://github.com/Javis603/token-monitor/tree/51d3fec9c661920daf93d5b55c5f74c4c3d74bc4/src/windows-dock)由 Javis 提供，采用 MIT 许可。`DockBackdrop.cs` 与 `NativeCurve.cs` 保持原样并随附许可证。构建会在便携目录的 `app` 中生成 `TokenMonitor.DockBackdrop.exe`。`MonitorBackdrop.cs` 只传入本窗口的句柄、位置、几何轮廓和透明度。系统背景单独运行时，额度岛不会自行读取屏幕像素。
- **彩边折射需要主动启用**。选中后，`LocalLens.cs` 在本机读取可见悬浮窗矩形覆盖的像素。它按边缘法线对三个颜色通道分别取样，保留中央透视，并用背景亮度选择文字颜色。像素只留在本地内存，不写文件、不传给其他进程、不进入历史。隐藏或退出时停止，右键选“Token Monitor 玻璃 · 关闭采样”可保留原生背景。由于需要排除自身以免画面递归，截图、录屏和共享屏幕可能不包含悬浮窗。共享前如需显示此窗，请关闭折射。
- 实时折射只在能够排除自身时工作。原生背景不可用时会退回分层底色。右键还可选清透玻璃、增强对比或系统磨砂。交互操作详见[便携包说明](../src/quota/windows/启动说明.txt)。

## 数据和隐私边界

- `reader.mjs` 通过官方 MSIX 附带的 Codex CLI 发起短生命周期的 stdio 读取。每次查询前后用 `account/read` 核对归属，不主动刷新令牌。额度来自 `account/rateLimits/read`，默认跳过重置权益明细。除初始化消息外，只有顶栏按钮模式会对主号再调用 `account/usage/read`，不提供会话编号。只采用最近一个有效的 `dailyUsageBuckets` 日期与数量。日期可能与本机日期不同，缺失或过期显示“—”。Token 数不能换算成配额百分比。无模型请求、会话读取、登录切换、购买、兑换或消息发送功能。
- 主号目录固定为当前用户的 `.codex`，副号目录为 `CodexProfiles\B\home`。不继承调用者的 `CODEX_HOME` 来决定主号。插件不打开、复制或传输凭据文件。官方程序自行处理登录和运行状态，可能维护自身的本机文件。每次查询使用自己的临时工作目录和日志目录。每个配置目录在本次运行中复用独立的临时 SQLite 目录，正常退出后删除。异常断电或强行终止后台可能留下临时文件。首次初始化最多等待 90 秒，初始化完成后的读数查询另有 45 秒上限。
- `model.mjs` 优先使用 `rateLimitsByLimitId`，缺失时兼容单组。按 `windowDurationMins` 区分周期，用 100 减去有效的整数 `usedPercent`。重置时间按 Unix 秒处理，超时后不提前宣布恢复。官方明确报告使用受限时会单独提示。
- `hub.mjs` 让多个窗口共享按账号分开的请求。可见时主副号默认约 120 和 180 秒刷新。正在运行任务的主号或被展开查看的账号缩短到约 60 秒。用户手动刷新间隔至少 15 秒，限流后退避。桌面额度变更通知只触发受限频率的重新核对。同一个已核实的 stdio 通道内才合并稀疏通知，身份或窗口不明时重新查询。
- `journal.mjs` 把账号、工作区、额度组和周期转换为带随机盐的独立索引。没有可靠归属时不做长期保存，只有条件明确的样本参与趋势。选择保存后，文件位于 `%LOCALAPPDATA%\WCE-Quota-Qyin\observations-v1.json`。它是本机匿名数值文件，不是加密保险库。最多保留最近 7 天的样本，按启动和写入淘汰；不运行时不会有后台清理任务。取消勾选不会删除旧文件。可从托盘或面板“…”二次确认清空。
- 本机历史不是平台回填。重置、回升、读取失败、重新打开或间隔超过 5 分钟都会开始新段。速度采用最近连续段中最多 60 分钟内的净下降量除以实际时长，以百分点/小时表示。至少需要 3 个有效样本和 10 分钟跨度。预计耗尽要求至少 6 点、覆盖 30 分钟、至少 3 次下降、前后半段速率相差不超过一倍、没有大幅单次跳变，并且预计在 24 小时内且早于重置。
- 桌面窗口连接只调用 WCE 既有的本机端点核对、顶层框架验证、专用隔离上下文和页面求值。不在宿主主世界增加绑定。连接丢失后，渲染层的约 17.5 秒租期负责卸载，窗口冻结时由恢复后的计时器执行。停止只会关闭本工具自己的进程和会话。

## 命令行中央胶囊

`ui/layout.js` 以窗口中心为基准，避让应用标题、系统控件、WCE 按钮、模态窗口和输入框。读取现有任务岛的阶段、计时及预览标识，不删除任务节点。试用停止即恢复原提示。`ui/island.js` 管理预览、固定、快捷键、切换、清空和生命周期。`ui/plot.js` 在真实采样时间位置绘制 0–100% 的 SVG 折线，键盘读取原始样本。

[青音液态玻璃 3.0.0](https://github.com/Qyin24/qyin-liquid-glass/releases/tag/v3.0.0) 的原始 Web 组件、MIT 许可和校验记录在 `src/quota/glass`。`shell` 使用 GlassSurface 展开，`pin` 使用交互式 GlassButton。优先使用已有的清晰本机图片，视频只在面板打开且允许动效时按需取样。没有可靠来源时退回带模糊的分层玻璃，轻量模式关闭重采样。没有定时截屏或页面录制。未复制参考项目的多平台及账户管理功能。

## 复验

使用项目原有测试依赖和独立的 Chromium。`PRISM_PREVIOUS_DIR` 指向 v0.1.0 的独立副本以覆盖旧宿主。完整测试需要源码仓库。浏览器测试默认使用系统 Edge，也能用 `PRISM_BROWSER_PATH` 指定 Chromium。`QUOTA_SHOTS` 可指定截图输出目录，放在源码目录外。

```powershell
npm.cmd test
npm.cmd run test:gates
npm.cmd run test:renderer
npm.cmd run test:quota-native
node test/quota/perf.mjs
node test/quota/empty.mjs (Get-Command codex.exe).Source
node test/quota/offline.mjs .\dist\offline.html
```

`test:renderer` 包含独立额度岛的浏览器回归。`test:quota-native` 在临时目录编译便携版，校验打包清单，测试模拟读数、原生控件和条纹折射，默认不采集屏幕。若要验证实际桌面合成，可在允许本地屏幕采样的 Windows 11 测试桌面单独运行 `npm.cmd run test:quota-native -- --test-on-desktop`。它会短暂显示红蓝色卡，检查背景响应、隐藏、恢复以及关闭采样，不保存桌面像素。

可选 Electron 验收使用独立的 Electron 运行时。命令为 `electron.exe test/quota/electron.cjs <绝对路径的专用临时目录>`。脚本只在自己创建的隐藏窗口中运行，用 Electron 内部调试通道替代套接字，不连接真实客户端。`test/quota` 中的样本和离线页面生成器都不进入运行包。

真实账号验收需由账号所有人授权。`node bin/quota-island.mjs verify --dual` 只读检查两份现有登录，输出可用性和窗口结构，不显示账号或凭据。只有本机人工对照需要时才追加 `--values` 查看百分比与重置时间。不要将真实响应、读数截图、运行目录或其他个人数据提交到仓库。

官方依据见 [Codex App Server](https://developers.openai.com/codex/app-server/) 和目标版本生成的 v2 JSON Schema。上游署名见根目录 NOTICE、LICENSE 和 THIRD_PARTY_NOTICES.md。
