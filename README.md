# LOTUS

五语学习网页。运行 `python3 -m http.server 8000` 后访问 http://localhost:8000 。远程部署请使用 HTTPS，并保留仓库中的相对目录和 JavaScript MIME 类型。

## 语音

第一单元「初次见面」附带 20 条 AI 合成的 MP3，可直接试听。在「设置 → 语音设置」选用 Supertonic 3 后，词汇、例句、听力与广播共用本地模型。首次播放其他内容时，浏览器从 Hugging Face 下载约 290 MB 的权重和配置，并从 jsDelivr 加载 ONNX Runtime Web 1.22.0。每种性别最多轮用五种音色。同一段对话按说话人名称分配音色，单句回放沿用同一分配。

浏览器会尝试缓存模型。首次加载与长句合成需要时间，低内存设备可能无法运行。为避免自动下载，未选用模型的设备沿用已有设置。原有云端服务可能失效。自动回退可能把朗读文本发送给在线语音服务，请避免朗读敏感内容。

- [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) 采用 [Open RAIL-M](vendor/MODEL-LICENSE.txt) 许可。使用模型须遵守其用途限制。
- [官方网页示例](https://github.com/supertone-inc/supertonic/tree/main/web) 的辅助代码按 [MIT](vendor/SUPERTONIC-LICENSE) 许可改编，增加了固定版本的运行时和浏览器缓存。
- 首课音频由同一模型的 F1 和 M1 音色合成，文本见 learning.js。

## 课程与测试

learning.js 在显示主线时按词条、例句、答案与语法目标组合去重，对话按目标语言全文去重。可用原编号跳转到隐藏单元。旧版完成记录保留。新版单元完成要求学完所有微课或通过整单元练习。学习记录保存在当前浏览器中。

用 Node.js 22 或更新版本运行 `node --test tests/*.cjs`。测试会读取五种语言的内置课程包。

## 中文提示填空和广播

课程和闪卡的填空题要求键入目标语言。题库会优先显示 data/fill_zh.js 中的补充译文，也会使用题目原有的中文释义、变位要求或语法提示。提交后可以朗读答案。拼写检查保留重音和日语浊音差异。对话与阅读理解题保留选择形式。

对话中的角色按名字和出场顺序分配语速与停顿风格。单句播放沿用对应角色的风格。广播页面的「广播音效」默认关闭，可在播放中切换，设置保存在浏览器中。该功能通过 Web Audio 调整频段和动态范围，适用于 Supertonic 3 和以音频文件返回的 Edge 语音。系统朗读和受跨域限制的备用音源使用原声。

## 学习路线与本机存档

首页优先恢复当前语言上次中断的主线练习。每种语言保存一份未完成练习，另开课时会替换它。第一单元可展开「发音入门」，也可以从首页进入「情景接话」，选角色后先看中文说出回应，再展开示范。接话按自行完成记录，不评判发音。

学习进度、错题和近七天练习记录保存在当前浏览器。换设备前请在设置中导出进度。自定义课程和词库单独保存在 IndexedDB，需要另行保留原文件。

内置课程和题库按需加载。请使用 HTTP 服务测试，发布时一并上传 data、images、vendor 等资源目录。修改 HTML 或 study.js 中的 Tailwind 类后，用 Python 3 和 Node.js 运行 `bash tools/build-css.sh`，提交重新生成的 utilities.css。应用运行时使用本地样式，无需连接 Tailwind CDN。

安装 Python Playwright 和 Chromium 后，在项目根目录运行 `python3 tests/browser.py`，可检查移动端宽度下的五语切换、断点续学、加载失败重试和填空判分。
