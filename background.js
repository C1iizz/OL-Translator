/**
 * 双语翻译 - Background Service Worker
 * 
 * 负责：
 * 1. 调用大模型 API 进行翻译
 * 2. 管理翻译状态和配置
 * 3. 处理来自 content script 和 popup 的消息
 */

// ===== 默认配置 =====
const DEFAULT_CONFIG = {
  apiEndpoint: 'https://api.deepseek.com/chat/completions',
  apiKey: '',
  model: 'deepseek-v4-flash',
  temperature: 0.3,
  maxTokens: 4096,
  targetLang: '中文',
  sourceLang: 'auto',
  translateEnabled: true,
  bilingualMode: 'paragraph', // 'paragraph' | 'hover' | 'full'
  fullPageEnabled: false,
  translationStyle: '精准翻译，符合中文表达习惯，保留原文专业术语',
  useSystemPrompt: true,
};

// ===== 存储管理 =====
async function getConfig() {
  const result = await chrome.storage.sync.get('config');
  return { ...DEFAULT_CONFIG, ...(result.config || {}) };
}

async function saveConfig(config) {
  // Merge with defaults to ensure all keys exist
  const merged = { ...DEFAULT_CONFIG, ...config };
  await chrome.storage.sync.set({ config: merged });
}

// ===== 翻译缓存（内存 + storage 双重缓存） =====
const memoryCache = new Map();
const CACHE_MAX_SIZE = 500;
const CACHE_TTL = 24 * 60 * 60 * 1000; // 24 小时

async function getCache() {
  const result = await chrome.storage.local.get('translationCache');
  return result.translationCache || {};
}

async function setCache(hash, data) {
  const cache = await getCache();
  cache[hash] = {
    data,
    timestamp: Date.now()
  };
  // 清理过期缓存
  const now = Date.now();
  for (const key in cache) {
    if (now - cache[key].timestamp > CACHE_TTL) {
      delete cache[key];
    }
  }
  // 限制缓存大小
  const keys = Object.keys(cache);
  if (keys.length > 1000) {
    const sorted = keys.sort((a, b) => cache[a].timestamp - cache[b].timestamp);
    for (let i = 0; i < sorted.length - 800; i++) {
      delete cache[sorted[i]];
    }
  }
  await chrome.storage.local.set({ translationCache: cache });
}

function simpleHash(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return hash.toString(36);
}

// ===== API 调用 =====
async function callTranslationAPI(texts, config, contextText = '') {
  if (!config.apiKey) {
    throw new Error('请先在设置页面配置 API Key');
  }

  const systemPrompt = config.useSystemPrompt
    ? `你是一个专业的网页翻译助手。你的任务是将以下文本${config.targetLang === '中文' ? '从外语' : ''}翻译成${config.targetLang}。

翻译要求：
1. ${config.translationStyle || '翻译要准确、自然、符合中文表达习惯'}
2. 保持原文的格式和标点
3. 专业术语保持准确一致
4. 不需要输出任何解释，直接给出翻译结果
5. 如果原文已经是${config.targetLang}，直接返回原文
${contextText ? `6. 以下是当前翻译的上下文（附近段落），请参考上下文使翻译更加准确连贯：\n${contextText}` : ''}
7. 必须严格按照 JSON 格式返回，不要包含任何其他内容`
    : `Translate the following text to ${config.targetLang}. Return a JSON array of translations. No explanations.`;

  const messages = [
    { role: 'system', content: systemPrompt }
  ];

  // 如果是批量翻译（多个文本），构建批量请求
  if (Array.isArray(texts) && texts.length > 1) {
    const textArray = texts.map((t, i) => `[${i}] ${t}`);
    const userContent = `请将以下 ${texts.length} 段文本翻译成${config.targetLang}。直接返回一个 JSON 数组，数组中的每个元素是对应索引文本的翻译结果。不要包含任何其他内容。

示例输出格式：
["翻译1", "翻译2", "翻译3"]

待翻译文本：
${textArray.join('\n---\n')}`;
    messages.push({ role: 'user', content: userContent });
  } else {
    const text = Array.isArray(texts) ? texts[0] : texts;
    messages.push({ role: 'user', content: `请将以下文本翻译成${config.targetLang}，直接返回翻译结果，不要任何解释：\n\n${text}` });
  }

  const requestBody = {
    model: config.model,
    messages: messages,
    temperature: config.temperature,
    max_tokens: config.maxTokens,
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000);

  try {
    const response = await fetch(config.apiEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${config.apiKey}`
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      const errorText = await response.text();
      const detail = errorText.length > 500 ? errorText.slice(0, 500) + '...' : errorText;
      throw new Error(
        `API 请求失败 (${response.status})
模型: ${config.model}
端点: ${config.apiEndpoint}
响应: ${detail}`
      );
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content?.trim();
    
    if (!content) {
      throw new Error('API 返回内容为空');
    }

    // 尝试解析 JSON
    try {
      // 提取 JSON 部分（可能被 markdown 包裹）
      const jsonMatch = content.match(/\[[\s\S]*\]/);
      if (jsonMatch && Array.isArray(texts) && texts.length > 1) {
        return JSON.parse(jsonMatch[0]);
      }
    } catch (e) {
      // 不是 JSON 也没关系，返回原始内容
    }

    // 如果是批量请求但返回的不是数组，尝试按分隔符拆分
    if (Array.isArray(texts) && texts.length > 1) {
      const lines = content.split('\n').filter(l => l.trim());
      if (lines.length >= texts.length) {
        return lines.slice(0, texts.length);
      }
      // 如果拆分行数不够，用同一个结果填充
      return texts.map(() => content);
    }

    return content;
  } catch (error) {
    clearTimeout(timeoutId);
    throw error;
  }
}

// ===== 带缓存/重试的翻译 =====
async function translateWithCache(text, contextData = null) {
  const config = await getConfig();
  if (!config.translateEnabled) return null;
  if (!text || text.trim().length === 0) return '';

  const hash = simpleHash(text + config.targetLang);
  
  // 检查内存缓存
  if (memoryCache.has(hash)) {
    const cached = memoryCache.get(hash);
    if (Date.now() - cached.timestamp < CACHE_TTL) {
      return cached.data;
    }
    memoryCache.delete(hash);
  }

  // 检查 storage 缓存
  try {
    const cache = await getCache();
    if (cache[hash] && Date.now() - cache[hash].timestamp < CACHE_TTL) {
      memoryCache.set(hash, { data: cache[hash].data, timestamp: cache[hash].timestamp });
      return cache[hash].data;
    }
  } catch (e) {
    // 缓存读取失败不影响主要功能
  }

  // 获取上下文
  let contextText = '';
  if (contextData?.context) {
    contextText = contextData.context;
  }

  // 调用 API（带重试）
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await callTranslationAPI(text, config, contextText);
      
      // 写入缓存
      memoryCache.set(hash, { data: result, timestamp: Date.now() });
      try {
        await setCache(hash, result);
      } catch (e) {
        // 缓存写入失败忽略
      }
      
      return result;
    } catch (error) {
      lastError = error;
      if (attempt === 0) {
        // 第一次失败后等待 1 秒再试
        await new Promise(r => setTimeout(r, 1000));
      }
    }
  }
  
  throw lastError;
}

// ===== 批量翻译 =====
async function translateBatch(texts, contextData = null) {
  const config = await getConfig();
  if (!config.translateEnabled) return texts.map(() => null);
  if (!texts || texts.length === 0) return [];

  // 检查哪些需要真正翻译
  const needsTranslation = texts.map((text, i) => {
    if (!text || text.trim().length === 0) return { index: i, text: '', cached: true, result: '' };
    const hash = simpleHash(text + config.targetLang);
    if (memoryCache.has(hash)) {
      const cached = memoryCache.get(hash);
      if (Date.now() - cached.timestamp < CACHE_TTL) {
        return { index: i, text, cached: true, result: cached.data, hash };
      }
    }
    return { index: i, text, cached: false, hash };
  });

  const results = new Array(texts.length);
  
  // 填充缓存结果
  const uncached = [];
  for (const item of needsTranslation) {
    if (item.cached) {
      results[item.index] = item.result;
    } else if (item.text) {
      uncached.push(item);
    }
  }

  if (uncached.length === 0) return results;

  // 获取上下文
  let contextText = '';
  if (contextData?.context) {
    contextText = contextData.context;
  }

  // 分段翻译（每次最多 10 段）
  const batchSize = 10;
  for (let i = 0; i < uncached.length; i += batchSize) {
    const batch = uncached.slice(i, i + batchSize);
    const textsToTranslate = batch.map(item => item.text);
    
    let batchResults;
    try {
      // 如果是单段或少量，无需强制 JSON
      if (textsToTranslate.length <= 2) {
        batchResults = [];
        for (const t of textsToTranslate) {
          const r = await callTranslationAPI(t, config, contextText);
          batchResults.push(r);
        }
      } else {
        batchResults = await callTranslationAPI(textsToTranslate, config, contextText);
        if (!Array.isArray(batchResults)) {
          batchResults = textsToTranslate.map(() => batchResults);
        }
      }
    } catch (error) {
      // 批量失败，逐个尝试
      batchResults = [];
      for (const item of batch) {
        try {
          const r = await translateWithCache(item.text, contextData);
          batchResults.push(r);
        } catch (e) {
          batchResults.push(null);
          log('single translate failed:', item.text.slice(0,50), e.message);
        }
      }
      // 如果全部失败，抛出原始错误
      if (batchResults.every(r => r === null)) {
        throw error;
      }
    }

    // 写入缓存并填充结果
    for (let j = 0; j < batch.length; j++) {
      const item = batch[j];
      const result = batchResults[j];
      if (result) {
        memoryCache.set(item.hash, { data: result, timestamp: Date.now() });
        try {
          await setCache(item.hash, result);
        } catch (e) {}
      }
      results[item.index] = result || null;
    }
  }

  return results;
}

// ===== 消息监听 =====
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.action) {
    case 'translate':
      translateWithCache(message.text, { context: message.context })
        .then(result => sendResponse({ success: true, data: result }))
        .catch(error => sendResponse({ success: false, error: error.message }));
      return true; // 保持异步响应

    case 'translateBatch':
      translateBatch(message.texts, { context: message.context })
        .then(results => sendResponse({ success: true, data: results }))
        .catch(error => sendResponse({ success: false, error: error.message }));
      return true;

    case 'getConfig':
      getConfig().then(config => sendResponse({ success: true, data: config }));
      return true;

    case 'saveConfig':
      saveConfig(message.config).then(() => {
        // 通知所有标签页配置已更新
        chrome.tabs.query({}, (tabs) => {
          tabs.forEach(tab => {
            chrome.tabs.sendMessage(tab.id, { action: 'configUpdated', config: message.config }).catch(() => {});
          });
        });
        sendResponse({ success: true });
      });
      return true;

    case 'testConnection':
      testAPIConnection(message.config).then(result => sendResponse(result));
      return true;

    case 'clearCache':
      chrome.storage.local.remove('translationCache').then(() => {
        memoryCache.clear();
        sendResponse({ success: true });
      });
      return true;

    default:
      sendResponse({ success: false, error: 'Unknown action' });
  }
});

// ===== 测试 API 连接 =====
async function testAPIConnection(config) {
  try {
    const testText = 'Hello, world!';
    const result = await callTranslationAPI(testText, config);
    return { success: true, message: `连接成功！翻译示例：\n"Hello, world!" → "${result}"` };
  } catch (error) {
    return { success: false, message: `连接失败：${error.message}` };
  }
}

// ===== 快捷键命令监听 =====
chrome.commands.onCommand.addListener(async (command) => {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tabs[0]) return;

  switch (command) {
    case 'toggle-translation':
      const config = await getConfig();
      config.translateEnabled = !config.translateEnabled;
      await saveConfig(config);
      chrome.tabs.sendMessage(tabs[0].id, { 
        action: 'toggleTranslation', 
        enabled: config.translateEnabled 
      }).catch(() => {});
      break;

    case 'toggle-bilingual':
      chrome.tabs.sendMessage(tabs[0].id, { action: 'toggleBilingual' }).catch(() => {});
      break;

    case 'translate-full-page':
      chrome.tabs.sendMessage(tabs[0].id, { action: 'fullPageTranslate' }).catch(() => {});
      break;
  }
});

// ===== 安装/更新事件 =====
chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') {
    // 首次安装，打开配置页面
    chrome.runtime.openOptionsPage();
  }
});

const log = (...args) => console.log('[BT:bg]', ...args);
console.log('双语翻译 Background Service Worker 已加载');
