# 乐舞胡旋 · 旧 Kinect 展机代码快照

来源：远端 `D:\TangSancai-Kinect-Offline`，2026-12-22 提取。
旧运行日志记录 `Sensor opened: v2`；启动器默认 auto，也兼容 Azure Kinect DK。默认端口 8765。

## 来源与完整性

- `web/` 和启动脚本直接提取自旧展机；未改写业务代码。
- 旧展机未保存 C# 源文件。`src/kinect_bridge` 是从其自有 `TangSancai.Kinect.dll` 用 ILSpy 11.3 恢复的代码，**不是原始手写源码**。恢复工程文件已改用官方 NuGet 包引用，避免提交运行库。
- 被恢复的程序集 SHA-256：`F807DAE902DD0358FDC51F51FCCF87C5E2006CFA7E88AFA0D07C2345C2D95BEF`。二进制仅用于核对，没有上传。
- 原有启动说明见 `REMOTE_README.md`。本次没有运行、切换或修改旧展机服务。

## 使用

安装 .NET 10 SDK 后在 `src/kinect_bridge` 构建；Kinect v2 需要官方 Kinect for Windows Runtime 2.0。Azure DK 需要 Sensor SDK/Body Tracking 原生运行库及人体模型。NuGet 引用只说明依赖，运行用模型须另行准备。
将原有视频、配乐、图片及第三方前端库恢复到 `web/` 相应路径，再运行启动器。**这是代码备份，不是可以立即离线运行的完整展机包。**

## 版本

- 旧版：分支 `terminal-legacy-v2`，标签 `terminal-legacy-v2-20261222`。
- 当前 V3：分支 `terminal-current-v3`，标签 `terminal-current-v3-20261222`。
- GitHub 与 Gitee 同名仓库、分支及标签保持一致；不修改已有 main。

大文件、第三方库、媒体、模型、驱动、运行时、虚拟环境、浏览器配置和采集日志均不上传。

## 构建验证边界

本次恢复工程的构建检查被本机缺失三项 Kinect NuGet 依赖阻塞（NU1101），因此不声称已验证恢复工程可编译或可运行。未为此下载依赖，也未将依赖上传。旧网页及启动脚本仍保持远端原文。
