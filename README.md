# 双语翻译 - Bilingual Translator

一个基于 AI 大模型的 Chrome 浏览器双语翻译插件，类似沉浸式翻译的轻量替代方案。

## ✨ 功能

1. **段落双语翻译** - 自动识别网页段落，在原文下方显示 AI 翻译（蓝色竖线区分）
2. **鼠标选词翻译** - 选中任意文本弹出翻译浮窗，即选即译
3. **全页翻译** - 一键翻译整个页面，自动结合上下文进行准确的段落翻译
4. **AI 大模型驱动** - 支持所有兼容 OpenAI API 的大模型服务

## 🚀 安装方法

### 开发者模式安装（推荐）

1. 打开 Chrome 浏览器，进入 `chrome://extensions/`
2. 开启右上角的「开发者模式」
3. 点击「加载已解压的扩展程序」
4. 选择本项目的 `bilingual-translator` 文件夹
5. 安装成功后，点击插件图标进行配置

### 配置说明

1. 点击工具栏的插件图标，点击「设置」
2. 选择一个 API 服务商预设或手动填写：
   - **API 端点地址**：OpenAI 兼容的聊天 API 地址
   - **API Key**：你的 API 密钥（仅存储在本地）
   - **模型名称**：选择的模型（如 deepseek-chat, gpt-4o-mini 等）
3. 点击「测试连接」验证配置
4. 保存设置后即可使用

### 推荐模型

| 服务商 | 端点 | 推荐模型 | 特点 |
|--------|------|----------|------|
| DeepSeek | api.deepseek.com | deepseek-chat | 性价比高，速度快 |
| OpenAI | api.openai.com | gpt-4o-mini | 翻译质量好 |
| 通义千问 | dashscope.aliyuncs.com | qwen-plus | 国内用户友好 |
| Groq | api.groq.com | llama-3.1-70b-versatile | 免费选项，速度快 |
| SiliconFlow | api.siliconflow.cn | Qwen2.5-7B-Instruct | 国内访问快 |

## ⌨️ 快捷键

| 快捷键 | 功能 |
|--------|------|
| `Alt+T` | 切换翻译开关 |
| `Alt+B` | 切换双语显示模式 |
| `Alt+F` | 全页翻译 |

## 📦 项目结构

```
bilingual-translator/
├── manifest.json          # Chrome 扩展配置
├── background.js          # 后台 Service Worker（API 调用、缓存）
├── content_script.js      # 内容脚本（段落翻译、选词翻译、全页翻译）
├── content_styles.css     # 内容注入样式
├── options.html           # 配置页面
├── options.css            # 配置页面样式
├── options.js             # 配置页面逻辑
├── popup.html             # 弹出窗口
├── popup.css              # 弹出窗口样式
├── popup.js               # 弹出窗口逻辑
├── icons/                 # 插件图标
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── README.md              # 本文件
```

## ⚙️ 技术要点

- **Manifest V3** - 使用最新的 Chrome Extension API
- **Service Worker** - 后台使用独立线程，不占用主页面资源
- **翻译缓存** - 双级缓存（内存 + Storage），避免重复翻译
- **DOM 观察器** - 监听页面变化，自动翻译动态加载的内容
- **上下文感知** - 全页翻译时结合前后文，保证翻译连贯性
- **批量处理** - 段落翻译采用队列+批量处理，防止 API 并发限制

## ⚠️ 注意事项

- API Key 仅存储在本地 Chrome Storage 中，不会上传到任何服务器
- 翻译请求直接发送到你配置的 API 端点，不经过第三方代理
- 所有数据存储在本地，卸载扩展后数据会清除
