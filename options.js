/**
 * 双语翻译 - 配置页面逻辑
 */

// ===== DOM 元素引用 =====
const elements = {
  apiEndpoint: document.getElementById('apiEndpoint'),
  apiKey: document.getElementById('apiKey'),
  model: document.getElementById('model'),
  temperature: document.getElementById('temperature'),
  temperatureValue: document.getElementById('temperatureValue'),
  maxTokens: document.getElementById('maxTokens'),
  targetLang: document.getElementById('targetLang'),
  translationStyle: document.getElementById('translationStyle'),
  useSystemPrompt: document.getElementById('useSystemPrompt'),
  translateEnabled: document.getElementById('translateEnabled'),
  fullPageEnabled: document.getElementById('fullPageEnabled'),
  bilingualMode: document.getElementById('bilingualMode'),
  presetSelect: document.getElementById('presetSelect'),
  saveBtn: document.getElementById('saveBtn'),
  saveIndicator: document.getElementById('saveIndicator'),
  statusBar: document.getElementById('statusBar'),
  testConnectionBtn: document.getElementById('testConnectionBtn'),
  clearCacheBtn: document.getElementById('clearCacheBtn'),
  toggleKeyBtn: document.getElementById('toggleKeyBtn'),
};

// ===== 预设配置 =====
const PRESETS = {
  deepseek: {
    apiEndpoint: 'https://api.deepseek.com/chat/completions',
    model: 'deepseek-v4-flash',
  },
  openai: {
    apiEndpoint: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4o-mini',
  },
  qwen: {
    apiEndpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    model: 'qwen-plus',
  },
  groq: {
    apiEndpoint: 'https://api.groq.com/openai/v1/chat/completions',
    model: 'llama-3.3-70b-versatile',
  },
  siliconflow: {
    apiEndpoint: 'https://api.siliconflow.cn/v1/chat/completions',
    model: 'Qwen/Qwen2.5-7B-Instruct',
  },
};

// ===== 加载配置 =====
async function loadConfig() {
  try {
    const response = await chrome.runtime.sendMessage({ action: 'getConfig' });
    if (response.success) {
      const config = response.data;
      elements.apiEndpoint.value = config.apiEndpoint || '';
      elements.apiKey.value = config.apiKey || '';
      elements.model.value = config.model || '';
      elements.temperature.value = config.temperature ?? 0.3;
      elements.temperatureValue.textContent = config.temperature ?? 0.3;
      elements.maxTokens.value = config.maxTokens || 4096;
      elements.targetLang.value = config.targetLang || '中文';
      elements.translationStyle.value = config.translationStyle || '';
      elements.useSystemPrompt.checked = config.useSystemPrompt !== false;
      elements.translateEnabled.checked = config.translateEnabled !== false;
      elements.fullPageEnabled.checked = config.fullPageEnabled || false;
      elements.bilingualMode.value = config.bilingualMode || 'paragraph';
    }
  } catch (error) {
    showStatus('加载配置失败: ' + error.message, 'error');
  }
}

// ===== 保存配置 =====
async function saveConfig() {
  const config = {
    apiEndpoint: elements.apiEndpoint.value.trim(),
    apiKey: elements.apiKey.value.trim(),
    model: elements.model.value.trim(),
    temperature: parseFloat(elements.temperature.value),
    maxTokens: parseInt(elements.maxTokens.value),
    targetLang: elements.targetLang.value,
    translationStyle: elements.translationStyle.value.trim(),
    useSystemPrompt: elements.useSystemPrompt.checked,
    translateEnabled: elements.translateEnabled.checked,
    fullPageEnabled: elements.fullPageEnabled.checked,
    bilingualMode: elements.bilingualMode.value,
  };

  if (!config.apiEndpoint) {
    showStatus('请填写 API 端点地址', 'error');
    return;
  }

  if (!config.apiKey) {
    showStatus('请填写 API Key', 'error');
    return;
  }

  if (!config.model) {
    showStatus('请填写模型名称', 'error');
    return;
  }

  try {
    await chrome.runtime.sendMessage({ action: 'saveConfig', config });
    showSaveIndicator();
    showStatus('设置已保存 ✓', 'success');
  } catch (error) {
    showStatus('保存失败: ' + error.message, 'error');
  }
}

// ===== 显示状态 =====
function showStatus(message, type = 'info') {
  const bar = elements.statusBar;
  bar.textContent = message;
  bar.className = 'status-bar show ' + type;
  
  // 自动隐藏成功消息
  if (type === 'success') {
    setTimeout(() => {
      bar.classList.remove('show');
    }, 3000);
  }
}

function showSaveIndicator() {
  const indicator = elements.saveIndicator;
  indicator.textContent = '✓ 已保存';
  indicator.classList.add('show');
  setTimeout(() => indicator.classList.remove('show'), 2000);
}

// ===== 测试连接 =====
async function testConnection() {
  const config = {
    apiEndpoint: elements.apiEndpoint.value.trim(),
    apiKey: elements.apiKey.value.trim(),
    model: elements.model.value.trim(),
    temperature: parseFloat(elements.temperature.value),
    maxTokens: parseInt(elements.maxTokens.value),
    targetLang: elements.targetLang.value,
  };

  if (!config.apiEndpoint || !config.apiKey || !config.model) {
    showStatus('请先填写 API 端点、Key 和模型名称', 'error');
    return;
  }

  const btn = elements.testConnectionBtn;
  btn.classList.add('loading');
  btn.disabled = true;

  try {
    const response = await chrome.runtime.sendMessage({ 
      action: 'testConnection', 
      config 
    });
    
    if (response.success) {
      showStatus(response.message, 'success');
    } else {
      showStatus(response.message, 'error');
    }
  } catch (error) {
    showStatus('连接测试失败: ' + error.message, 'error');
  } finally {
    btn.classList.remove('loading');
    btn.disabled = false;
  }
}

// ===== 清除缓存 =====
async function clearCache() {
  try {
    await chrome.runtime.sendMessage({ action: 'clearCache' });
    showStatus('翻译缓存已清除 ✓', 'success');
  } catch (error) {
    showStatus('清除缓存失败: ' + error.message, 'error');
  }
}

// ===== 事件绑定 =====

// Temperature 滑块联动
elements.temperature.addEventListener('input', () => {
  elements.temperatureValue.textContent = elements.temperature.value;
});

// 预设选择
elements.presetSelect.addEventListener('change', () => {
  const preset = PRESETS[elements.presetSelect.value];
  if (preset) {
    elements.apiEndpoint.value = preset.apiEndpoint;
    elements.model.value = preset.model;
  }
});

// API Key 显示/隐藏
elements.toggleKeyBtn.addEventListener('click', () => {
  const input = elements.apiKey;
  input.type = input.type === 'password' ? 'text' : 'password';
});

// 保存按钮
elements.saveBtn.addEventListener('click', saveConfig);

// 测试连接
elements.testConnectionBtn.addEventListener('click', testConnection);

// 清除缓存
elements.clearCacheBtn.addEventListener('click', clearCache);

// Ctrl+S 快捷键保存
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault();
    saveConfig();
  }
});

// ===== 初始化 =====
document.addEventListener('DOMContentLoaded', loadConfig);
