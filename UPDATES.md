# Wallpaper Codex Engine 更新方式

v0.1.1 由 Prism Glow 更名为 Wallpaper Codex Engine，沿用原有设置和启动入口。解压新版本到新文件夹，再运行其中的 Install.cmd。验证成功前保留旧版目录。回退时运行旧版安装命令，详见 [切换指南](README.zh-CN.md)。

为避免上游热更新覆盖改动，Wallpaper Codex Engine 的后台不加载上游更新缓存，不向上游请求界面包。仓库保留的上游更新模块和测试用于兼容性回归。请勿使用上游发布工具为本版制作更新包。
