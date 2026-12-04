# JudgeIP Chrome 插件

一键检测当前出口 IP 的纯净度、风险与类型。数据来自 [judgeip.com](https://judgeip.com) 的多源证据聚合评分 API。

## 功能

- 点击图标即测当前出口 IP（无需打开网站）
- 纯净度评分环 + 风险徽标（高/低/覆盖有限）
- 关键信号速览：网络类型、代理/VPN、信誉威胁、原生/广播
- 一键复制 IP、一键跳转完整报告页
- 中英双语 UI（跟随浏览器语言）
- **零权限请求**：不读取任何浏览数据，只访问 `judgeip.com` 的公开 API

## 安装（开发者模式）

1. 打开 `chrome://extensions/`
2. 右上角开启「开发者模式」
3. 点击「加载已解压的扩展程序」，选择本目录（`extension/`）
4. 点击工具栏拼图图标中的 JudgeIP 即可检测

## 打包

在仓库根目录运行：

```bash
node scripts/pack-extension.mjs
```

产物：`extension/dist/judgeip-extension-<version>.zip`（可直接上传到 Chrome Web Store）。

## 文件结构

```
extension/
├── manifest.json          # MV3 清单，零 permissions，仅 judgeip.com host 权限
├── popup.html / popup.css / popup.js   # 弹窗 UI 与逻辑
├── icons/                 # 16/32/48/128 PNG（由 public/logo.svg 衍生）
├── _locales/              # zh_CN / en 商店文案
└── README.md
```

## 隐私

插件不收集、不存储、不上传任何用户数据。每次检测仅向 `judgeip.com/api/v1/verdict` 发起一次 HTTPS 请求，等同于访问网站本身。详见 [隐私政策](https://judgeip.com/privacy)。
