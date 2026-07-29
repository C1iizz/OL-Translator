/**
 * 双语翻译 - Content Script (v2)
 *
 * 1. 段落双语翻译
 * 2. 鼠标选词翻译
 * 3. 网页全翻译
 */

// ===== 常量 =====
const ATTR = 'data-bt-translated';
const CLS = 'bt-translation';
const CLS_POPUP = 'bt-selection-popup';
const SKIP = 'script,style,noscript,iframe,svg,code,pre,meta,link';
const MIN_LEN = 10;

const state = {
  enabled: true,
  mode: 'paragraph',
  translating: false,
  queue: [],
  popup: null,
  debug: true,
};

let observer = null;

// ===== 日志 =====
function log(...a) { console.log('[BT]', ...a); }

// ===== 注入样式（单次） =====
(function injectOnce() {
  if (document.getElementById('bt-style')) return;
  const s = document.createElement('style');
  s.id = 'bt-style';
  s.textContent = [
    '.bt-translation{font-size:inherit;line-height:inherit;color:#2d3748;padding:3px 0 3px 12px;margin:2px 0;border-left:3px solid #4285f4;opacity:0;transform:translateY(-4px);transition:opacity .35s,transform .35s;font-family:inherit;letter-spacing:normal}',
    '.bt-translation.bt-show{opacity:1;transform:translateY(0)}',
    '.bt-translation.bt-hide{opacity:0;max-height:0;overflow:hidden;transition:opacity .2s,max-height .2s}',
    '.bt-translation.bt-hide:hover,.bt-translation.bt-hide-show{opacity:1;max-height:300px}',
    '.bt-sel{position:fixed;z-index:2147483647;max-width:min(420px,80vw);max-height:55vh;overflow-y:auto;background:#fff;border:1px solid #e2e8f0;border-radius:10px;box-shadow:0 8px 32px rgba(0,0,0,.12);padding:10px 14px;font-size:13.5px;line-height:1.5;animation:btin .18s ease-out}',
    '.bt-sel-or{color:#718096;font-size:12.5px;word-break:break-word;margin-bottom:4px}',
    '.bt-sel-div{height:1px;background:#e2e8f0;margin:4px 0}',
    '.bt-sel-tr{color:#1a202c;font-size:13.5px;font-weight:500;word-break:break-word}',
    '#bt-bar{position:fixed;top:0;left:0;right:0;z-index:2147483646;background:#4285f4;color:#fff;text-align:center;padding:5px 12px;font-size:13px;font-weight:500;box-shadow:0 2px 8px rgba(0,0,0,.15);animation:btsd .3s ease-out}',
    '#bt-err{position:fixed;bottom:20px;right:20px;z-index:2147483647;background:#fed7d7;color:#c53030;border:1px solid #feb2b2;border-radius:8px;padding:8px 14px;font-size:13px;max-width:360px;box-shadow:0 4px 12px rgba(0,0,0,.1);animation:btin .25s ease-out}',
    '@keyframes btin{from{opacity:0;transform:scale(.95) translateY(-4px)}to{opacity:1;transform:scale(1) translateY(0)}}',
    '@keyframes btsd{from{transform:translateY(-100%)}to{transform:translateY(0)}}',
  ].join('');
  document.head.appendChild(s);
})();

// ===== 初始化 =====
(async function init() {
  try {
    const r = await chrome.runtime.sendMessage({ action: 'getConfig' });
    if (r && r.success && r.data) {
      state.enabled = r.data.translateEnabled !== false;
      state.mode = r.data.bilingualMode || 'paragraph';
    }
    log('config loaded, enabled=', state.enabled);
  } catch (e) {
    log('init getConfig failed:', e);
  }
  if (state.enabled) {
    watchDOM();
    start();
  }
  document.addEventListener('mouseup', onSelect);
  document.addEventListener('mousedown', onDown);
  chrome.runtime.onMessage.addListener(onMsg);
})();

// ===== 消息 =====
function onMsg(msg, _, resp) {
  switch (msg.action) {
    case 'toggleTranslation':
      state.enabled = msg.enabled;
      if (state.enabled) { watchDOM(); start(); }
      else { stopWatch(); clearAll(); }
      if (resp) resp({ success: true }); break;
    case 'toggleBilingual':
      cycleMode(); if (resp) resp({ success: true }); break;
    case 'fullPageTranslate':
      fullPage().then(() => { if (resp) resp({ success: true }); }).catch(e => { if (resp) resp({ success: false, error: e.message }); }); break;
    case 'configUpdated':
      state.mode = msg.config.bilingualMode || 'paragraph';
      state.enabled = msg.config.translateEnabled !== false;
      updateDisplay(); if (resp) resp({ success: true }); break;
    default:
      if (resp) resp({ success: false, error: 'unknown' });
  }
}

function cycleMode() {
  const modes = ['paragraph', 'hover', 'full'];
  state.mode = modes[(modes.indexOf(state.mode) + 1) % modes.length];
  updateDisplay();
}
function updateDisplay() {
  document.querySelectorAll('.' + CLS).forEach(el => {
    el.dataset.mode = state.mode;
    el.classList.toggle('bt-hide', state.mode === 'hover');
  });
}

// ===== 扫描段落 =====
function start() {
  const blocks = scan();
  log('found', blocks.length, 'text blocks');
  const todo = blocks.filter(b => !b.el.hasAttribute(ATTR));
  if (todo.length) q(todo);
}

function scan() {
  const map = new Map();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: n => {
      const p = n.parentElement;
      if (!p) return NodeFilter.FILTER_REJECT;
      if (p.closest(SKIP)) return NodeFilter.FILTER_REJECT;
      if (n.textContent.trim().length < MIN_LEN) return NodeFilter.FILTER_REJECT;
      return vis(p) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }
  });
  let n;
  while ((n = w.nextNode())) {
    const par = n.parentElement;
    const k = key(par);
    if (!map.has(k)) map.set(k, { el: par, texts: [] });
    map.get(k).texts.push(n.textContent.trim());
  }
  return Array.from(map.values())
    .filter(b => b.texts.join(' ').trim().length >= MIN_LEN)
    .map(b => ({ el: b.el, text: b.texts.join(' ').trim() }));
}

function key(el) {
  let e = el;
  for (let i = 0; i < 6 && e && e !== document.body; i++) {
    const t = (e.tagName || '').toLowerCase();
    if (['p','h1','h2','h3','h4','h5','h6','li','blockquote','td','th','dt','dd','figcaption','pre'].includes(t)) {
      const idx = e.parentNode ? [...e.parentNode.children].indexOf(e) : 0;
      return t + '_' + (e.id || 'n' + idx);
    }
    e = e.parentElement;
  }
  // fallback: document position
  const p = [];
  let c = el;
  while (c && c !== document.body) {
    try { const ci = c.parentNode ? [...c.parentNode.children].indexOf(c) : 0; p.push((c.tagName || 'x') + '-' + ci); } catch(e) {}
    c = c.parentElement;
  }
  return p.join('/') || 'r';
}

function vis(el) {
  if (!el || el === document.body) return true;
  try {
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
  } catch(e) { return true; }
  return true;
}

// ===== 翻译队列 =====
function q(items) {
  state.queue.push(...items);
  if (!state.translating) process();
}

async function process() {
  if (!state.queue.length) { state.translating = false; return; }
  state.translating = true;
  const batch = state.queue.splice(0, 3);
  const texts = batch.map(b => b.text);
  log('translating batch:', texts.length, 'texts');

  let results;
  try {
    const r = await chrome.runtime.sendMessage({ action: 'translateBatch', texts });
    if (r) {
      if (r.success && r.data) {
        results = r.data;
      } else if (r.error) {
        log('translateBatch returned error:', r.error);
        showError(r.error);
      }
    }
  } catch(e) {
    log('translateBatch threw:', e);
    showError(e.message);
  }

  // 逐个 fallback if batch failed
  if (!results) {
    results = [];
    for (const item of batch) {
      try {
        const r = await chrome.runtime.sendMessage({ action: 'translate', text: item.text });
        results.push(r && r.success ? r.data : null);
      } catch(e) {
        log('single translate failed:', e.message);
        results.push(null);
      }
    }
  }

  // 渲染成功的结果，记录失败的
  let failCount = 0;
  batch.forEach((item, i) => {
    if (results && results[i]) {
      render(item.el, item.text, results[i]);
    } else {
      failCount++;
    }
  });

  if (failCount > 0 && failCount === batch.length) {
    showError('Translation failed - check your API config and connection');
  }

  setTimeout(process, 200);
}

function showError(msg) {
  // remove existing error
  const old = document.getElementById('bt-err');
  if (old) old.remove();
  const d = document.createElement('div');
  d.id = 'bt-err';
  d.textContent = '⚠ BT: ' + msg;
  document.body.appendChild(d);
  setTimeout(() => { if (d.parentNode) d.remove(); }, 6000);
}

// ===== 渲染翻译 =====
function render(el, orig, trans) {
  if (!el || orig === trans) return;
  // find block container
  let t = el;
  for (let i = 0; i < 8 && t && t !== document.body; i++) {
    const tag = (t.tagName || '').toLowerCase();
    if (['p','h1','h2','h3','h4','h5','h6','li','blockquote','div','td','th','section','article','header','footer','main','aside','nav','figcaption','details','summary'].includes(tag)) break;
    t = t.parentElement;
  }
  if (!t || t === document.body) t = el;
  if (t.hasAttribute(ATTR)) return;
  if (t.classList.contains(CLS)) return;

  t.setAttribute(ATTR, '1');
  t.setAttribute('data-bt-orig', orig);

  const d = document.createElement('div');
  d.className = CLS;
  d.textContent = trans;
  d.dataset.mode = state.mode;
  if (state.mode === 'hover') d.classList.add('bt-hide');

  // Insert after the target element
  if (t.parentNode) {
    t.parentNode.insertBefore(d, t.nextSibling);
    requestAnimationFrame(() => d.classList.add('bt-show'));
    log('rendered translation after', t.tagName);
  }
}

function clearAll() {
  document.querySelectorAll('.' + CLS).forEach(e => e.remove());
  document.querySelectorAll('[' + ATTR + ']').forEach(e => {
    e.removeAttribute(ATTR);
    e.removeAttribute('data-bt-orig');
  });
}

// ===== 选词翻译 =====
function onSelect(e) {
  if (!state.enabled) return;
  setTimeout(() => {
    const sel = getSelection();
    const t = sel.toString().trim();
    if (!t || t.length < 2) { rmPopup(); return; }
    if (sel.anchorNode && sel.anchorNode.parentElement && sel.anchorNode.parentElement.closest('.' + CLS_POPUP)) return;
    showPopup(t, e);
    translateSel(t);
  }, 10);
}

function onDown(e) {
  if (!e.target.closest('.' + CLS_POPUP)) rmPopup();
}

async function translateSel(text) {
  try {
    const r = await chrome.runtime.sendMessage({ action: 'translate', text });
    if (r && r.success && r.data) updPopup(text, r.data);
    else updPopupErr('translate failed');
  } catch(e) { updPopupErr(e.message); }
}

function showPopup(text, ev) {
  rmPopup();
  const d = document.createElement('div');
  d.className = CLS_POPUP;
  d.innerHTML = '<div class="bt-sel-or">' + esc(text) + '</div><div class="bt-sel-div"></div><div class="bt-sel-tr">translating...</div>';
  document.body.appendChild(d);
  state.popup = d;
  posPopup(d, ev);
}
function updPopup(orig, tr) {
  if (!state.popup) return;
  state.popup.innerHTML = '<div class="bt-sel-or">' + esc(orig) + '</div><div class="bt-sel-div"></div><div class="bt-sel-tr">' + esc(tr) + '</div>';
}
function updPopupErr(msg) {
  if (!state.popup) return;
  const e = state.popup.querySelector('.bt-sel-tr');
  if (e) { e.textContent = '❌ ' + msg; e.style.color = '#e53e3e'; }
}
function rmPopup() {
  if (state.popup) { state.popup.remove(); state.popup = null; }
}
function posPopup(d, ev) {
  const pad = 10;
  let x = ev.clientX, y = ev.clientY;
  d.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden';
  const r = d.getBoundingClientRect();
  const w = innerWidth, h = innerHeight;
  if (x + r.width + pad > w) x = w - r.width - pad;
  if (x < pad) x = pad;
  if (y + r.height + pad > h) { y = y - r.height - pad; if (y < pad) { y = pad; x += 20; } }
  else y += 10;
  d.style.cssText = 'position:fixed;left:' + x + 'px;top:' + y + 'px;visibility:visible';
}

function esc(t) {
  const d = document.createElement('div');
  d.textContent = t;
  return d.innerHTML;
}

// ===== 全页翻译 =====
let fpActive = false;

async function fullPage() {
  if (fpActive) return;
  fpActive = true;

  const bar = document.createElement('div');
  bar.id = 'bt-bar';
  bar.textContent = 'full page translating... 0%';
  document.body.appendChild(bar);

  try {
    const blocks = scanAll();
    log('fp: found', blocks.length, 'blocks');
    if (!blocks.length) { bar.textContent = 'no translatable content'; setTimeout(() => bar.remove(), 1500); return; }

    const BS = 6;
    let done = 0;

    for (let i = 0; i < blocks.length; i += BS) {
      const batch = blocks.slice(i, i + BS);
      const texts = batch.map(b => b.text);
      const ctx = getCtx(blocks, i, batch.length);

      try {
        const r = await chrome.runtime.sendMessage({ action: 'translateBatch', texts, context: ctx });
        if (r && r.success && r.data) {
          batch.forEach((b, j) => {
            if (r.data[j] && b.el && !b.el.hasAttribute(ATTR)) render(b.el, b.text, r.data[j]);
          });
        } else if (r && r.error) {
          log('fp batch err:', r.error);
        }
      } catch(e) { log('fp batch err:', e.message); showError(e.message); }

      done += batch.length;
      bar.textContent = 'full page translating... ' + Math.min(100, Math.round(done / blocks.length * 100)) + '%';
    }

    bar.textContent = '✅ done';
    setTimeout(() => bar.remove(), 1500);
  } catch(e) {
    bar.textContent = '❌ error: ' + e.message;
    setTimeout(() => bar.remove(), 3000);
  }
  fpActive = false;
}

function scanAll() {
  const map = new Map();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: n => {
      const p = n.parentElement;
      if (!p || p.closest(SKIP)) return NodeFilter.FILTER_REJECT;
      if (n.textContent.trim().length < MIN_LEN) return NodeFilter.FILTER_REJECT;
      return vis(p) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }
  });
  let n;
  while ((n = w.nextNode())) {
    const par = n.parentElement;
    const k = deepKey(par);
    if (!map.has(k)) map.set(k, { el: par, text: '' });
    const b = map.get(k);
    b.text += (b.text ? ' ' : '') + n.textContent.trim();
  }
  return Array.from(map.values()).filter(b => b.text.length >= MIN_LEN);
}

function deepKey(el) {
  let e = el;
  for (let i = 0; i < 6 && e && e !== document.body; i++) {
    const t = (e.tagName || '').toLowerCase();
    if (['p','h1','h2','h3','h4','h5','h6','li','blockquote','div','section','article','td','th','figcaption','pre'].includes(t)) {
      const idx = e.parentNode ? [...e.parentNode.children].indexOf(e) : 0;
      return t + '_' + (e.id || 'n' + idx);
    }
    e = e.parentElement;
  }
  const p = []; let c = el;
  while (c && c !== document.body) {
    try { const ci = c.parentNode ? [...c.parentNode.children].indexOf(c) : 0; p.push((c.tagName || 'x') + '-' + ci); } catch(e) {}
    c = c.parentElement;
  }
  return p.join('/') || 'r';
}

function getCtx(blocks, start, len) {
  const c = [];
  if (start > 0) for (let i = Math.max(0, start-2); i < start; i++) c.push(blocks[i].text);
  if (start + len < blocks.length) for (let i = start+len; i < Math.min(blocks.length, start+len+2); i++) c.push(blocks[i].text);
  return c.join('\n').slice(0, 1500);
}

// ===== DOM 观察 =====
function watchDOM() {
  if (observer) return;
  observer = new MutationObserver(muts => {
    if (!state.enabled) return;
    const news = [];
    for (const m of muts) {
      if (m.type !== 'childList') continue;
      m.addedNodes.forEach(node => {
        if (node.nodeType !== 1) return;
        // Use p, h1-h6, li, blockquote, td, th directly
        const els = node.matches && node.matches('p,h1,h2,h3,h4,h5,h6,li,blockquote,td,th')
          ? [node]
          : node.querySelectorAll ? node.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,blockquote,td,th') : [];
        els.forEach(el => {
          if (!el.hasAttribute(ATTR)) {
            const t = el.textContent.trim();
            if (t.length >= MIN_LEN && vis(el)) news.push({ el, text: t });
          }
        });
      });
    }
    if (news.length) q(news);
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

function stopWatch() {
  if (observer) { observer.disconnect(); observer = null; }
}
