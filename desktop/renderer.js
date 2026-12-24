// Check if preload loaded
if (typeof window.api === 'undefined') {
  console.error('window.api not available - preload.js failed to load');
  document.addEventListener('DOMContentLoaded', () => {
    const title = document.getElementById('statusTitle');
    const sub = document.getElementById('statusSub');
    if (title) title.textContent = 'Ошибка';
    if (sub) sub.textContent = 'preload не загружен';
  });
}

const statusIcon = document.getElementById('statusIcon');
const iconCheck = document.getElementById('iconCheck');
const iconCross = document.getElementById('iconCross');
const statusTitle = document.getElementById('statusTitle');
const statusSub = document.getElementById('statusSub');
const settingsStatus = document.getElementById('settingsStatus');
const settingsError = document.getElementById('settingsError');
const logsContent = document.getElementById('logsContent');
const sidebar = document.getElementById('sidebar');
const collapseBtn = document.getElementById('collapseBtn');

const messagesEl = document.getElementById('messages');
const chatInput = document.getElementById('chatInput');
const sendBtn = document.getElementById('sendBtn');
const newChatBtn = document.getElementById('newChatBtn');

const devMessagesEl = document.getElementById('devMessages');
const devInput = document.getElementById('devInput');
const devSendBtn = document.getElementById('devSendBtn');
const newDevChatBtn = document.getElementById('newDevChatBtn');
const devPlusBtn = document.getElementById('devPlusBtn');

const btnRestart = document.getElementById('btnRestart');
const botToggle = document.getElementById('botToggle');

const clearLogsBtn = document.getElementById('clearLogsBtn');

const wizardOverlay = document.getElementById('wizardOverlay');
const wizardTitle = document.getElementById('wizardTitle');
const wizardBody = document.getElementById('wizardBody');
const wizardClose = document.getElementById('wizardClose');

const CHAT_TTL = 10 * 60 * 1000;
const STORAGE_KEY = 'zipply_chats';
const DEV_STORAGE_KEY = 'zipply_dev_chats';
const LOGS_KEY = 'zipply_logs';

let connectionOk = false;
let appConnected = true;
let currentChatId = null;
let currentDevChatId = null;
let logs = [];
let threatMode = false;
let failCount = 0;
let lastConnState = null;
let pinSet = localStorage.getItem('app_pin') || '1234';
if (!localStorage.getItem('app_pin')) localStorage.setItem('app_pin', '1234');
let unlocked = !pinSet;

function addLog(level, message, category = "bot") {
  const key = level + "|" + message + "|" + category;
  const existing = logs.find(l => l.key === key);
  if (existing) {
    existing.count = (existing.count || 1) + 1;
    existing.time = new Date().toLocaleTimeString('ru-RU');
  } else {
    logs.unshift({ time: new Date().toLocaleTimeString('ru-RU'), level, message, category, key, count: 1 });
  }
  if (logs.length > 200) logs.pop();
  localStorage.setItem(LOGS_KEY, JSON.stringify(logs.slice(0, 100)));
  renderLogs();
}

function loadLogs() {
  try { const raw = localStorage.getItem(LOGS_KEY); if (raw) logs = JSON.parse(raw); } catch {}
  renderLogs();
}

let currentLogFilter = "all";
const LOG_ICONS = { ok: '✔', error: '✖', warn: '⚠', info: 'ℹ' };
function renderLogs() {
  const filtered = currentLogFilter === "all" ? logs : logs.filter(l => l.category === currentLogFilter);
  if (!filtered.length) {
    logsContent.innerHTML = '<div class="log-empty">Логов нет</div>';
    return;
  }
  logsContent.innerHTML = filtered.map(l => {
    const cnt = l.count > 1 ? ` <span class="log-count">×${l.count}</span>` : "";
    const icon = LOG_ICONS[l.level] || '·';
    return `<div class="log-line log-${l.level}"><span class="log-icon">${icon}</span><span class="log-time">${l.time}</span> ${escapeHtml(l.message)}${cnt}</div>`;
  }).join('');
}

function loadChats(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const chats = JSON.parse(raw);
    const now = Date.now();
    return chats.filter(c => now - c.created < CHAT_TTL);
  } catch { return []; }
}

function saveChats(key, chats) {
  const cleaned = chats.filter(c => Date.now() - c.created < CHAT_TTL);
  localStorage.setItem(key, JSON.stringify(cleaned));
}

function getCurrentChat() {
  const chats = loadChats(STORAGE_KEY);
  if (!currentChatId) {
    currentChatId = Date.now().toString();
    const newChat = { id: currentChatId, created: Date.now(), messages: [] };
    chats.push(newChat);
    saveChats(STORAGE_KEY, chats);
    return newChat;
  }
  let chat = chats.find(c => c.id === currentChatId);
  if (!chat) {
    chat = { id: currentChatId, created: Date.now(), messages: [] };
    chats.push(chat);
    saveChats(STORAGE_KEY, chats);
  }
  return chat;
}

function getCurrentDevChat() {
  const chats = loadChats(DEV_STORAGE_KEY);
  if (!currentDevChatId) {
    currentDevChatId = Date.now().toString();
    const newChat = { id: currentDevChatId, created: Date.now(), messages: [] };
    chats.push(newChat);
    saveChats(DEV_STORAGE_KEY, chats);
    return newChat;
  }
  let chat = chats.find(c => c.id === currentDevChatId);
  if (!chat) {
    chat = { id: currentDevChatId, created: Date.now(), messages: [] };
    chats.push(chat);
    saveChats(DEV_STORAGE_KEY, chats);
  }
  return chat;
}

function renderMessages() {
  const chat = getCurrentChat();
  messagesEl.innerHTML = '';
  if (chat.messages.length === 0) {
    renderEmptyChat(messagesEl);
    return;
  }
  chat.messages.forEach(m => addMessage(m.text, m.isUser, true));
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function renderDevMessages() {
  const chat = getCurrentDevChat();
  devMessagesEl.innerHTML = '';
  if (chat.messages.length === 0) {
    addDevMessage('Я Разработчик AI. Могу выполнять команды бота: бан, разбан, статус и т.д. Используй + для быстрого бана/разбана.', false, true);
    return;
  }
  chat.messages.forEach(m => addDevMessage(m.text, m.isUser, true));
  devMessagesEl.scrollTop = devMessagesEl.scrollHeight;
}

function showToast(msg, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = 'toast toast-' + type;
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 4000);
}

function updateStatusCard(connected, ping) {
  const icon = document.getElementById('statusCardIcon');
  const title = document.getElementById('statusCardTitle');
  const sub = document.getElementById('statusCardSub');
  if (!icon) return;
  if (connected) {
    icon.className = 'status-card-icon online';
    icon.textContent = '✓';
    if (title) title.textContent = 'Бот онлайн';
    if (sub) sub.textContent = ping >= 0 ? ping + ' мс' : '';
    failCount = 0;
  } else {
    icon.className = 'status-card-icon offline';
    icon.textContent = '✕';
    title.textContent = 'Нет связи';
    sub.textContent = '';
    failCount++;
  }
}

function setUIConnection(connected, ping, error) {
  updateStatusCard(connected, ping);
  connectionOk = connected && appConnected;
  if (connectionOk) {
    if (iconCheck) iconCheck.style.display = 'block';
    if (iconCross) iconCross.style.display = 'none';
    if (statusTitle) statusTitle.textContent = 'Бот подключен';
    if (statusSub) statusSub.textContent = ping >= 0 ? `Пинг: ${ping} мс` : 'Онлайн';
    if (settingsStatus) settingsStatus.textContent = 'Подключено';
    if (settingsError) settingsError.textContent = '';
  } else {
    if (iconCheck) iconCheck.style.display = 'none';
    if (iconCross) iconCross.style.display = 'block';
    if (statusTitle) statusTitle.textContent = 'Нет связи';
    if (statusSub) statusSub.textContent = error || 'Ошибка подключения';
    if (error) addLog('error', 'Подключение: ' + error, 'host');
    if (settingsStatus) settingsStatus.textContent = appConnected ? 'Не подключено' : 'Отключено';
    if (settingsError) settingsError.textContent = error || '';
  }
  updateControlButtons();
}

function updateControlButtons() {
  if (btnRestart) btnRestart.style.display = appConnected ? 'inline-block' : 'none';
  if (botToggle) botToggle.checked = appConnected;
}

function setBotState(on) {
  if (on) {
    appConnected = true;
    addLog('info', 'Включение бота...');
    updateConnection();
  } else {
    appConnected = false;
    setUIConnection(false, -1, 'Отключено вручную');
    addLog('warn', 'Бот отключен в приложении');
  }
  updateControlButtons();
}

async function updateConnection() {
  if (!window.api) {
    setUIConnection(false, -1, 'preload не загружен');
    return;
  }
  if (threatMode) { setUIConnection(false, -1, 'Null error'); return; }
  if (!appConnected) {
    setUIConnection(false, -1, 'Приложение отключено');
    return;
  }
  try {
    const res = await window.api.checkConnection();
    if (!res) { setUIConnection(false, -1, 'Нет ответа'); return; }
    setUIConnection(res.connected, res.ping, res.error);
    const state = res.connected ? 'ok' : 'error';
    if (state !== lastConnState) {
      lastConnState = state;
      if (res.connected) addLog('ok', 'Подключено (пинг ' + res.ping + ' мс)');
      else addLog('error', 'Не подключено: ' + (res.error || 'неизвестно'));
    }
  } catch (e) {
    setUIConnection(false, -1, e.message);
    if (lastConnState !== 'error') {
      lastConnState = 'error';
      addLog('error', 'Ошибка проверки: ' + e.message);
    }
  }
}

function addMessage(text, isUser, skipSave = false) {
  const div = document.createElement('div');
  div.className = `msg ${isUser ? 'user' : 'ai'}`;
  div.innerHTML = isUser
    ? `<div class="bubble">${escapeHtml(text)}</div><div class="avatar">You</div>`
    : `<div class="avatar">AI</div><div class="bubble">${escapeHtml(text)}</div>`;
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  if (!skipSave) {
    const chats = loadChats(STORAGE_KEY);
    const chat = chats.find(c => c.id === currentChatId);
    if (chat) {
      chat.messages.push({ text, isUser, time: Date.now() });
      saveChats(STORAGE_KEY, chats);
    }
  }
}

function addDevMessage(text, isUser, skipSave = false) {
  const div = document.createElement('div');
  div.className = `msg ${isUser ? 'user' : 'ai'}`;
  const formatted = escapeHtml(text).replace(/\n/g, '<br>');
  div.innerHTML = isUser
    ? `<div class="bubble">${formatted}</div><div class="avatar">You</div>`
    : `<div class="avatar">DEV</div><div class="bubble">${formatted}</div>`;
  devMessagesEl.appendChild(div);
  devMessagesEl.scrollTop = devMessagesEl.scrollHeight;
  if (!skipSave) {
    const chats = loadChats(DEV_STORAGE_KEY);
    const chat = chats.find(c => c.id === currentDevChatId);
    if (chat) {
      chat.messages.push({ text, isUser, time: Date.now() });
      saveChats(DEV_STORAGE_KEY, chats);
    }
  }
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function sendMessage() {
  const text = chatInput.value.trim();
  if (!text) return;
  if (!appConnected || !connectionOk) {
    addMessage('Бот отключен. Включи в Settings.', false);
    return;
  }
  addMessage(text, true);
  chatInput.value = '';
  sendBtn.disabled = true;
  addLog('info', `Запрос к AI: ${text.slice(0, 60)}...`, 'ai');
  const loading = document.createElement('div');
  loading.className = 'msg ai';
  loading.innerHTML = '<div class="avatar">AI</div><div class="bubble"><span class="typing"><span></span><span></span><span></span></span></div>';
  messagesEl.appendChild(loading);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  try {
    const res = await window.api.askAI(text);
    loading.remove();
    if (res.ok) {
      addMessage(res.text, false);
      addLog('ok', 'Ответ AI получен', 'ai');
    } else {
      addMessage(`Ошибка: ${res.error}`, false);
      addLog('error', `Ошибка AI: ${res.error}`);
    }
  } catch (e) {
    loading.remove();
    addMessage(`Ошибка: ${e.message}`, false);
  } finally {
    sendBtn.disabled = false;
    chatInput.focus();
  }
}

async function sendDevMessage(forcedText) {
  const text = forcedText || devInput.value.trim();
  if (!text) return;
  if (!appConnected || !connectionOk) {
    addDevMessage('Бот отключен.', false);
    return;
  }
  addDevMessage(text, true);
  if (!forcedText) devInput.value = '';
  devSendBtn.disabled = true;
  addLog('info', `DEV AI: ${text.slice(0, 80)}`, 'dev');
  const loading = document.createElement('div');
  loading.className = 'msg ai';
  loading.innerHTML = '<div class="avatar">DEV</div><div class="bubble"><span class="typing"><span></span><span></span><span></span></span></div>';
  devMessagesEl.appendChild(loading);
  devMessagesEl.scrollTop = devMessagesEl.scrollHeight;
  try {
    const res = await window.api.askDevAI(text);
    loading.remove();
    if (res.ok) {
      addDevMessage(res.text, false);
      addLog('ok', 'DEV AI ответил', 'dev');
    } else {
      addDevMessage(`Ошибка: ${res.error}`, false);
      addLog('error', `Ошибка DEV AI: ${res.error}`);
    }
  } catch (e) {
    loading.remove();
    addDevMessage(`Ошибка: ${e.message}`, false);
  } finally {
    devSendBtn.disabled = false;
    if (!forcedText) devInput.focus();
  }
}

function renderEmptyChat(container) {
  if (!container || container.children.length > 0) return;
  container.innerHTML = `<div class="empty-state"><div class="empty-title">Напиши сообщение</div></div>`;
}

sendBtn.addEventListener('click', sendMessage);
chatInput.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); } });

devSendBtn.addEventListener('click', () => sendDevMessage());
devInput.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendDevMessage(); } });

newChatBtn.addEventListener('click', () => {
  currentChatId = Date.now().toString();
  const chats = loadChats(STORAGE_KEY);
  chats.push({ id: currentChatId, created: Date.now(), messages: [] });
  saveChats(STORAGE_KEY, chats);
  renderMessages();
  addLog('info', 'Создан новый чат');
});

newDevChatBtn.addEventListener('click', () => {
  currentDevChatId = Date.now().toString();
  const chats = loadChats(DEV_STORAGE_KEY);
  chats.push({ id: currentDevChatId, created: Date.now(), messages: [] });
  saveChats(DEV_STORAGE_KEY, chats);
  renderDevMessages();
});

if (btnRestart) {
  btnRestart.addEventListener('click', async () => {
    addLog('info', 'Перезапуск бота...', 'bot');
    btnRestart.disabled = true;
    btnRestart.textContent = '...';
    try {
      await window.api.executeCommand('pause');
      await new Promise(r => setTimeout(r, 500));
      await window.api.executeCommand('resume');
      await updateConnection();
      addLog('ok', 'Бот перезапущен', 'bot');
    } catch (e) {
      addLog('error', 'Ошибка перезапуска: ' + e.message, 'bot');
    }
    btnRestart.disabled = false;
    btnRestart.textContent = 'Перезапуск';
  });
}

if (collapseBtn) collapseBtn.addEventListener('click', () => {
  sidebar.classList.toggle('collapsed');
});

document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', () => {
    document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
    item.classList.add('active');
    const view = item.dataset.view;
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    const id = view === 'chats' ? 'viewChats' : view === 'devai' ? 'viewDevAI' : view === 'logs' ? 'viewLogs' : 'viewSettings';
    document.getElementById(id).classList.add('active');
    if (view === 'devai') renderDevMessages();
  });
});

loadLogs();
renderMessages();
setTimeout(() => updateConnection(), 100);
setInterval(() => { if (!threatMode) updateConnection(); }, 20000);

document.querySelectorAll(".console-tab").forEach(tab => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".console-tab").forEach(t => t.classList.remove("active"));
    tab.classList.add("active");
    currentLogFilter = tab.dataset.filter;
    renderLogs();
  });
});

const consoleInputEl = document.getElementById('consoleInput');
if (consoleInputEl) {
  consoleInputEl.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    const cmd = consoleInputEl.value.trim();
    if (!cmd) return;
    consoleInputEl.value = '';
    addLog('info', '> ' + cmd, 'bot');
    try {
      const res = await window.api.executeCommand(cmd);
      if (res && res.ok) {
        addLog('ok', String(res.result || 'ok'), 'bot');
      } else {
        addLog('error', String(res?.error || 'error'), 'bot');
      }
    } catch (err) {
      addLog('error', err.message || 'error', 'bot');
    }
  });
}

if (botToggle) {
  botToggle.addEventListener('change', () => setBotState(botToggle.checked));
}

document.querySelectorAll('#devChips .chip').forEach((chip) => {
  chip.addEventListener('click', () => sendDevMessage(chip.dataset.q));
});
