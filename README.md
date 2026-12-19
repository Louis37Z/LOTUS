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
