<div align="center">

<img src="docs/images/icon.png" width="88" alt="Kanban Panel">

# Kanban Panel · 看板浮窗

贴在屏幕顶部的个人看板。平时只是一条小悬浮条，点一下垂下完整看板，用完自动收回。

[![Windows 10 | 11](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4)](#下载)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![Electron 44](https://img.shields.io/badge/Electron-44-47848F)](https://www.electronjs.org/)

[English](README.md) · **简体中文**

</div>

![Kanban Panel 主界面](docs/images/zh/board.webp)

## 特性

- **不占地方**：收起时只是屏幕顶部正中的一条悬浮条，显示今天到期的卡片数或番茄钟倒计时。点一下或按 `Ctrl+Alt+K` 展开，点别处或按 `Esc` 收回，也可以钉住常开。
- **完整的看板**：多列、泳道、多看板，拖拽卡片；颜色、截止日期、子任务、WIP 上限；按关键词、颜色、日期筛选。
- **番茄钟与计时**：番茄钟或秒表，用时记在卡片上，到点弹系统通知。
- **重复任务**：每天、工作日、每周几、每月几号，到日子自动生成新卡片。
- **撤销与归档**：`Ctrl+Z` 撤销最近 50 步；完成超过 7 天的卡片自动归档，可以搜索、恢复。
- **导出图片**：把整个看板存成一张 PNG，或直接复制到剪贴板。
- **脚本 / AI 加卡片**：往收件箱放一个 JSON 文件，或者用自带的命令行脚本。
- **一点趣味**：泳道是晾衣绳，卡片用夹子挂着，挂得越多绳子越沉；做完的卡片叠好收进完成列，再撒一把纸屑。不喜欢可以在设置里关掉。
- **数据在本机**：只存在一个 JSON 文件里，不联网，没有账号。
- 中文 / English，浅色 / 深色 / 跟随系统。

## 截图

<table>
  <tr>
    <td width="50%"><img src="docs/images/zh/detail.webp" alt="卡片详情"></td>
    <td width="50%"><img src="docs/images/zh/dark.webp" alt="深色主题"></td>
  </tr>
  <tr>
    <td align="center">卡片详情：重复、子任务、番茄钟</td>
    <td align="center">深色主题</td>
  </tr>
  <tr>
    <td><img src="docs/images/zh/archive.webp" alt="归档"></td>
    <td><img src="docs/images/zh/poster.webp" alt="导出的看板图片"></td>
  </tr>
  <tr>
    <td align="center">归档：搜索、恢复</td>
    <td align="center">导出的看板图片</td>
  </tr>
</table>

收起时的悬浮条：番茄钟在计时，迷你晾衣绳上挂着今天到期的卡片。

<img src="docs/images/zh/strip.webp" width="240" alt="收起时的悬浮条">

## 下载

在 [Releases](https://github.com/violet227/kanban-panel/releases) 查看 Windows 安装包。64 位 Intel / AMD 电脑选 x64，Windows on Arm 电脑选 ARM64。若还没有可下载的版本，请参照[从源码运行](#从源码运行)。

| 文件 | 说明 |
|---|---|
| `KanbanPanel-Setup-<版本>-x64.exe` | x64 安装版 |
| `KanbanPanel-Setup-<版本>-arm64.exe` | ARM64 安装版 |
| `KanbanPanel-<版本>-win-x64.zip` | x64 免安装版：解压后运行 `Kanban Panel.exe` |

安装包没有代码签名，Windows 可能提示「Windows 已保护你的电脑」，点「更多信息 → 仍要运行」即可。

## 快速上手

| 操作 | 方法 |
|---|---|
| 展开 / 收起 | 点顶部悬浮条或按 `Ctrl+Alt+K`；点看板外面或按 `Esc` 收起 |
| 新建卡片 | 格子底部「+ 添加卡片」，回车添加 |
| 移动卡片 | 拖到任意列、任意泳道 |
| 编辑卡片 | 点卡片打开详情：颜色、截止日期、重复、描述、子任务、计时 |
| 撤销 / 重做 | `Ctrl+Z` / `Ctrl+Y` |
| 钉住 | 顶栏 📌：切到别的窗口也不收起 |
| 开机启动 | 右键托盘图标 →「开机启动」 |

全部功能、设置和收件箱格式见 **[使用指南](docs/guide.md)**。

## 用脚本添加卡片

往收件箱 `%APPDATA%\Kanban Panel\workspace\inbox\` 放一个 JSON 文件，几秒内卡片就会出现在看板上：

```powershell
'[{"title":"写周报","column":"今天要做","color":"green","due":"2027-01-08"}]' |
  Set-Content "$env:APPDATA\Kanban Panel\workspace\inbox\weekly.json" -Encoding utf8
```

装了 Node.js 的话，也可以用自带的脚本 `resources\app\scripts\add-card.js`（安装版在 `%LOCALAPPDATA%\Programs\Kanban Panel\` 下）：

```bash
node add-card.js --title "准备周会材料" --column "今天要做" --subtask "整理数据" --subtask "做 PPT"
```

让 Claude Code 这类 AI 助手调用这个脚本，它就能直接把任务加进你的看板。

## 数据

所有数据都在 `%APPDATA%\Kanban Panel\workspace\board.json`，上一版自动保留为 `board.json.bak`。备份这个文件夹就行，卸载软件不会删除它。

## 从源码运行

需要 Node.js 22 以上。

```bash
npm install
npm start            # 运行
npm test             # 单元测试 + Electron 冒烟测试
npm run build:win         # x64 安装版和免安装 ZIP
npm run build:win:arm64   # ARM64 安装版
```

在国内下载 Electron 慢的话，先设置 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`。代码结构见[使用指南 · 开发](docs/guide.md#开发)。

## 致谢

- [TO-DO Panel](https://github.com/xiaopu-ai/TO-DO-Panel)（MIT）：贴顶浮窗的交互和脚本收件箱
- Hangline / Tendedero（MIT）：晾衣绳泳道的设计
- 功能参考了 [KanbanFlow](https://kanbanflow.com)

完整声明见 [NOTICE.md](NOTICE.md)。

## 许可证

[MIT](LICENSE)
