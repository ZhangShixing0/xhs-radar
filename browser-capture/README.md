# 从小红书官方搜索页采入笔记

在 Windows 上用 Edge 或 Chrome 搜自己的词，逐页确认可见笔记的顺序，再导出逐词明细和去重清单。这个交互式入口可以独立安装，无需旧雷达设备、搜索程序或现成的 CSV。

## 安装

1. [从 GitHub 下载浏览器扩展 ZIP](https://github.com/ZhangShixing0/xhs-radar/raw/refs/heads/main/downloads/xhs-radar-browser.zip)，解压到一个保留的文件夹。也可以直接使用仓库中的 `browser-capture` 文件夹。
2. 在 Edge 打开 `edge://extensions`，在 Chrome 打开 `chrome://extensions`。启用开发人员模式，选择「加载解压缩的扩展」，选中直接包含 `manifest.json` 的文件夹。
3. 从浏览器工具栏的扩展菜单打开雷达。需要时可将它固定到工具栏。

## 搜索与核对

1. 每行输入一个关键词并保存。首次使用可先点「打开官网」，让平台选择小红书或 RedNote 站点，在官网按正常流程登录。在官网标签页打开扩展，选中第一个词并打开搜索页。若官网显示访问受限或验证错误，请停止该次采样。
2. 在结果页顶部，选好本次要用的排序和时间筛选。各词使用相同条件。在工具栏打开雷达并采入当前首屏。
3. 逐项对照预览与页面上的笔记。**扩展只记录从首屏顶部开始连续、完整显示的行。** 根据卡片顶端的位置从上向下排列，同一行从左向右编号。遇到第一行被窗口底边截断的卡片，采样到上一行结束。确认顺序一致后再保存。如果弹窗遮挡结果，可以先关闭它来核对。遇到缺卡、重复或顺序难以判断时，放弃这次预览。
4. 依次打开其余词并重复。导出逐词明细和去重清单。明细每次命中占一行，含关键词、首屏序位、笔记 ID、标题和时间。去重清单让同一笔记只占一行，同时列出它在各词下的序位。出现于一个词而未出现在另一个词的首屏，只说明本次首屏没有观察到。
5. 需要交叉检查时，在[雷达网页版](https://zhangshixing0.github.io/xhs-radar/)选择 **Open your CSV**，打开逐词明细，展开同一笔记核对各词序位。用电子表格打开明细时，把笔记 ID 列作为文本导入以保留长数字和前导零。

点击读取时，扩展会预览当前标签页的可见卡片；点击确认保存时，它会再次检查页面顺序是否仍然一致。关键词和结果保存在当前浏览器配置中。两份 CSV 都带有站点和排名口径（`source_origin`、`rank_scope`），同一批次只比较同一站点的笔记。不同站点、日期、账号或排序条件都可能影响结果。

## English

Download and unzip the [browser extension](https://github.com/ZhangShixing0/xhs-radar/raw/refs/heads/main/downloads/xhs-radar-browser.zip). In Edge or Chrome, open the extensions page, enable developer mode and load the unpacked folder containing `manifest.json`. You can also load this source directory directly.

Enter one keyword per line. On first use, click **打开官网** to visit the official homepage and let the platform choose the site. From the assigned Xiaohongshu or RedNote tab, open each search via the extension. Sign in on the official site if prompted and use the same filters for each term. At the top of the results, preview the notes and verify their positions before saving. The extension records consecutive, fully visible rows in order of their top edges, then left to right within each row. It stops before the first row that the bottom of the window cuts off. Stop if the site reports an access restriction. Export the hit list or the deduplicated list with per-keyword positions. Both files record the site and identify the positions as first-screen observations. The [web viewer](https://zhangshixing0.github.io/xhs-radar/) accepts the hit list.

## 从源码构建 / Build from source

从仓库根目录运行以下命令。打包只需 Python 3.10 及以上版本的标准库。第二条命令会对发布的 ZIP 和本地源码生成的 ZIP 逐字节比对，并打印 SHA-256。

```shell
python scripts/package-browser-capture.py
python scripts/package-browser-capture.py --check
```

To verify an existing download before rebuilding, run `python scripts/package-browser-capture.py --check --out PATH_TO_DOWNLOADED_ZIP` from the matching revision of the repository.

开发测试使用 Node.js 20+。先运行 `node --test tests/capture-csv.test.cjs`。浏览器测试另需 Playwright 和本机 Edge，在同一个 PowerShell 会话中执行：

```powershell
npm install --no-save --package-lock=false playwright
$env:CAPTURE_TEST_BROWSER_CHANNEL = 'msedge'
$env:RADAR_BROWSER_CHANNEL = 'msedge'
node --test tests/capture-page.test.cjs tests/capture-popup.test.cjs
```

这些测试用本地构造的结果页核对读取、复核和下载流程。真实序位来自本人在官网确认的当次采样。
