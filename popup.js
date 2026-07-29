/**
 * 双语翻译 - Popup 逻辑
 */

// ===== DOM 元素 =====
const els = {
  translateToggle: document.getElementById('translateToggle'),
  translatePageBtn: document.getElementById('translatePageBtn'),
  toggleBilingualBtn: document.getElementById('toggleBilingualBtn'),
  openSettingsBtn: document.getElementById('openSettingsBtn'),
  modeText: document.getElementById('modeText'),
  apiStatus: document.getElementById('apiStatus'),
  modelName: document.getElementById('modelName'),
  targetLang: document.getElementById('targetLang'),
  clearCacheBtn: document.getElementById('clearCacheBtn'),
};

// ===== 模式名称映射 =====
const MODE_NAMES = {
  paragraph: '段落双语',
  hover: '悬停显示',
  full: '仅译文',
};

// ===== 加载状态 =====
async function loadPopupState() {
  try {
    // 获取当前标签页
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    // 获取配置
    const resp = await chrome.runtime.sendMessage({ action: 'getConfig' });
    
    if (resp.success) {
      const config = resp.data;
      
      // 更新开关状态
      els.translateToggle.checked = config.translateEnabled !== false;
      
      // 更新模式
      els.modeText.textContent = MODE_NAMES[config.bilingualMode] || '段落双语';
      
      // 更新 API 状态
      if (!config.apiKey) {
        els.apiStatus.textContent = '未配置';
        els.apiStatus.className = 'info-value warning';
      } else {
        els.apiStatus.textContent = '已配置 ✓';
        els.apiStatus.className = 'info-value success';
      }
      
      // 更新模型
      els.modelName.textContent = config.model || '-';
      
      // 更新目标语言
      els.targetLang.textContent = config.targetLang || '中文';
    }
  } catch (error) {
    console.error('加载状态失败:', error);
  }
}

// ===== 发送消息到 content script =====
async function sendToActiveTab(message) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      await chrome.tabs.sendMessage(tab.id, message);
    }
  } catch (error) {
    // 页面可能还没有 content script 注入
    console.warn('发送消息失败:', error.message);
  }
}

// ===== 事件绑定 =====

// 翻译开关
els.translateToggle.addEventListener('change', async () => {
  const enabled = els.translateToggle.checked;
  
  // 更新配置
  const resp = await chrome.runtime.sendMessage({ action: 'getConfig' });
  if (resp.success) {
    resp.data.translateEnabled = enabled;
    await chrome.runtime.sendMessage({ action: 'saveConfig', config: resp.data });
  }
  
  // 通知当前页面
  await sendToActiveTab({ action: 'toggleTranslation', enabled });
});

// 全页翻译
els.translatePageBtn.addEventListener('click', async () => {
  await sendToActiveTab({ action: 'fullPageTranslate' });
  window.close();
});

// 切换模式
els.toggleBilingualBtn.addEventListener('click', async () => {
  await sendToActiveTab({ action: 'toggleBilingual' });
  
  // 刷新状态
  setTimeout(loadPopupState, 300);
});

// 打开设置
els.openSettingsBtn.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
  window.close();
});

// 清除缓存
els.clearCacheBtn.addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ action: 'clearCache' });
  window.close();
});

// ===== 初始化 =====
document.addEventListener('DOMContentLoaded', loadPopupState);
