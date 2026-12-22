# 乐舞胡旋 · 当前 V3 展机代码快照

来源：远端当前运行目录 `D:\TangSancai-V3-20261217\releases\20261217-kinect`，2026-12-22 提取。
实际启动参数为 `--device azure --port 8767`，使用 Azure Kinect DK。网页和 C# 源码直接来自远端；媒体和依赖不在本仓库中。

## 结构

- `web/`：当前网页、动作判断和衣物识色代码。
- `src/kinect_bridge/`：远端保留的采集桥原始 C# 源码。
- `tools/`：远端部署、启动和验证脚本；其中有历史路径和安装包引用，按实际机器调整后使用。
- `experiments/orientation-cycle-v1/`：**未启用**的免采样旋转实验源码，单独保留，不覆盖当前版本。
- `CODE_MANIFEST.json`：本次提交每个文件的大小及 SHA-256。

对应运行程序集 SHA-256：`A5F8DA353511A59CFB744EE37F3F576E25111DFCF1ADA454708844CB9A235419`。程序集、运行库与模型不上传。

## 恢复运行

1. 安装 .NET 10 SDK，从 `src/kinect_bridge/TangSancai.Kinect.csproj` 构建。
2. 按项目包引用准备 Azure Kinect Sensor 1.4.2、Body Tracking 1.1.2 原生依赖、DirectML 及 `dnn_model_2_0_op11.onnx`，不要把这些大文件提交到 Git。
3. 单独恢复原有 `web/video`、`web/final_vid`、图片、配乐、`assets/vendor` 和衣物分割模型。MediaPipe 任务库与模型用于衣物分割，不是本快照的转圈分类器。
4. 以 `--root <web目录> --device azure --port 8767` 启动采集桥，在同机浏览器访问 `http://127.0.0.1:8767/`。

本次只做代码归档，未修改或重启当前展机，没有重新验收硬件动作。恢复依赖及媒体后仍须进行现场验证。

## 下载代码快照

现有 main 含原项目历史素材。要只获取本版本代码，使用：

```sh
git clone --single-branch --depth 1 --branch terminal-current-v3 https://github.com/TerryHank/tangsancai-demo-v2.git
```

旧版分支：`terminal-legacy-v2`。两个快照分别有标签 `terminal-legacy-v2-20261222` 和 `terminal-current-v3-20261222`；GitHub/Gitee 使用相同提交。

## 排除项

不上传视频、音频、图片、ONNX/TFLite/WASM 模型、DLL/EXE/PDB、驱动、第三方 vendor/MediaPipe/Playwright、NuGet 缓存、Python 环境、浏览器配置、摄像头采样及运行日志。仅保留依赖声明和恢复说明。
