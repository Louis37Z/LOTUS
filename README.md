# LOTUS

五语学习网页。运行 `python3 -m http.server 8000` 后访问 http://localhost:8000 。远程部署请使用 HTTPS，并保留仓库中的相对目录和 JavaScript MIME 类型。

## 语音

内置音频由 [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) 在构建机器上预生成，遵循 [Open RAIL-M](vendor/MODEL-LICENSE.txt) 许可。网页无需下载语音模型。设置中可调语速和试听对话，播放条显示当前音源。首课示范和五篇入门广播随网站提供。

打开单元时优先准备整句和角色台词，再准备可点读词语。阅读、广播、复习和各类题库以本次活动为缓存范围。每次最多并行预取四个文件，点播可直接请求未排到的片段。快慢速复用同一份录音。完成、退出、切换或离开页面后取消请求并释放内存。再次进入需要联网。应用升级时会清除旧版模型、朗读和广播缓存，保留学习记录。

广播加载中断时点「继续」重试同一段。自定义文本无法预先列举，主站和 jsDelivr 都返回 404 时，可手动选择设备的本地语音。下载失败会自动换地址重试同一份录音。录音地址只包含语言、分片编号及文本和角色的散列，不会上传课程文件。系统语音服务的联网行为取决于设备。

## 维护音频

`tools/catalog.cjs` 读取课程、阅读、题库、单词、变位表及分词结果，和浏览器共用 `clips.js` 的规范化、角色和文件名规则。GitHub Actions 按需补齐 `say-v1-语言-分片` 分支中的 MP3。法语 16 个分片，其余语言各 4 个。广播按节目及段落存放在 `radio-v1-语言-分片` 分支，每种语言 2 个分片。网页从 GitHub Raw 读取文件。迁移仓库时需要同步这些分支并修改 unit-audio.js 和 recordings.js 的地址。

合并相关内容到 main 后会触发对应工作流，也可在 Actions 中手动重跑。更换模型或语音映射时应同时更换文件版本。检查发布情况时先获取远端音频分支，再在仓库根目录运行以下命令。加入 `--decode` 需要 Python 的 soundfile 和 numpy，可逐条解码检查。更新广播后运行 `python3 tools/check_radio.py --catalog` 刷新随页面发布的索引。

```sh
git fetch origin 'refs/heads/say-v1-*:refs/remotes/origin/say-v1-*' 'refs/heads/radio-v1-*:refs/remotes/origin/radio-v1-*'
node tools/catalog.cjs fr de it es ja > /tmp/lotus-clips.jsonl
python3 tools/check_clips.py --decode < /tmp/lotus-clips.jsonl
python3 tools/check_radio.py --decode
```

## 课程与测试

learning.js 在显示主线时按词条、例句、答案与语法目标组合去重，对话按目标语言全文去重。可用原编号跳转到隐藏单元。旧版完成记录保留。新版单元完成要求学完所有微课或通过整单元练习。学习记录保存在当前浏览器中。

用 Node.js 22 或更新版本运行 `node --test tests/*.cjs`。测试会读取五种语言的内置课程包。

## 中文提示填空和广播

课程和闪卡的填空题要求键入目标语言。题库会优先显示 data/fill_zh.js 中的补充译文，也会使用题目原有的中文释义、变位要求或语法提示。提交后可以朗读答案。拼写检查保留重音和日语浊音差异。对话与阅读理解题保留选择形式。

对话中的角色按名字和出场顺序分配语速与停顿风格。单句播放沿用对应角色的风格。广播页面的「广播音效」默认关闭，可在播放中切换，设置保存在浏览器中。该功能通过 Web Audio 调整频段和动态范围，可在播放期间开关。

## 学习路线与本机存档

首页优先恢复当前语言上次中断的主线练习。每种语言保存一份未完成练习，另开课时会替换它。第一单元可展开「发音入门」，也可以从首页进入「情景接话」，选角色后先看中文说出回应，再展开示范。接话按自行完成记录，不评判发音。

学习进度、错题和近七天练习记录保存在当前浏览器。换设备前请在设置中导出进度。自定义课程和词库单独保存在 IndexedDB，需要另行保留原文件。

内置课程和题库按需加载。请使用 HTTP 服务测试，发布时一并上传 data、images、vendor 等资源目录。修改 HTML 或 study.js 中的 Tailwind 类后，用 Python 3 和 Node.js 运行 `bash tools/build-css.sh`，提交重新生成的 utilities.css。应用运行时使用本地样式，无需连接 Tailwind CDN。

安装 Python Playwright 和 Chromium 后，在项目根目录运行 `python3 tests/browser.py`，可检查移动端宽度下的五语切换、断点续学、加载失败重试和填空判分。

运行 `python3 tests/unit_cache.py` 检查离线完成单元、退出清理和旧缓存迁移。运行 `python3 tests/audio_buffer.py` 模拟慢速网络，检查句间停顿、同一轮复用和刷新后重新获取。运行 `python3 tests/radio.py` 检查缓存就绪后的断网播放、重试及退出清理。
