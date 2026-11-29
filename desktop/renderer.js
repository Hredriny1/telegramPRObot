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

const btnRestart = document.getElementById('btnRestart');
const btnOff = document.getElementById('btnOff');
const btnOn = document.getElementById('btnOn');
const clearLogsBtn = document.getElementById('clearLogsBtn');

const CHAT_TTL = 10 * 60 * 1000;
const STORAGE_KEY = 'zipply_chats';
const DEV_STORAGE_KEY = 'zipply_dev_chats';
const LOGS_KEY = 'zipply_logs';

let connectionOk = false;
let appConnected = true;
let currentChatId = null;
let currentDevChatId = null;
let logs = [];

function addLog(level, message) {
  const entry = { time: new Date().toLocaleTimeString('ru-RU'), level, message };
  logs.unshift(entry);
  if (logs.length > 100) logs.pop();
  localStorage.setItem(LOGS_KEY, JSON.stringify(logs.slice(0, 50)));
  renderLogs();
}

function loadLogs() {
  try { const raw = localStorage.getItem(LOGS_KEY); if (raw) logs = JSON.parse(raw); } catch {}
  renderLogs();
}

function renderLogs() {
  if (!logs.length) {
    logsContent.innerHTML = '<div class="log-empty">Логов пока нет</div>';
    return;
  }
  logsContent.innerHTML = logs.map(l =>
    `<div class="log-line log-${l.level}"><span class="log-time">${l.time}</span> <span class="log-level">${l.level.toUpperCase()}</span> ${escapeHtml(l.message)}</div>`
  ).join('');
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
    addMessage('Привет! Я готов ответить. Напиши сообщение.', false, true);
    return;
  }
  chat.messages.forEach(m => addMessage(m.text, m.isUser, true));
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function renderDevMessages() {
  const chat = getCurrentDevChat();
  devMessagesEl.innerHTML = '';
  if (chat.messages.length === 0) {
    addDevMessage('Я Разработчик AI. Могу выполнять команды бота: бан, разбан, статус и т.д. Например: "Заблокируй ID 123456789 навсегда за спам".', false, true);
    return;
  }
  chat.messages.forEach(m => addDevMessage(m.text, m.isUser, true));
  devMessagesEl.scrollTop = devMessagesEl.scrollHeight;
}

function setUIConnection(connected, ping, error) {
  connectionOk = connected && appConnected;
  if (connectionOk) {
    iconCheck.style.display = 'block';
    iconCross.style.display = 'none';
    statusTitle.textContent = 'Бот подключен';
    statusSub.textContent = ping >= 0 ? `Пинг: ${ping} мс` : 'Онлайн';
    settingsStatus.textContent = 'Подключено';
    settingsError.textContent = '';
  } else {
    iconCheck.style.display = 'none';
    iconCross.style.display = 'block';
    statusTitle.textContent = appConnected ? 'Бот не подключен' : 'Отключено';
    statusSub.textContent = appConnected ? 'Ошибка подключения' : 'Приложение отключено от бота';
    settingsStatus.textContent = appConnected ? 'Не подключено' : 'Отключено';
    settingsError.textContent = error || '';
  }
  updateControlButtons();
}

function updateControlButtons() {
  if (appConnected) {
    btnOn.style.display = 'none';
    btnOff.style.display = 'inline-block';
    btnRestart.style.display = 'inline-block';
  } else {
    btnOn.style.display = 'inline-block';
    btnOff.style.display = 'none';
    btnRestart.style.display = 'none';
  }
}

async function updateConnection() {
  if (!appConnected) {
    setUIConnection(false, -1, 'Приложение отключено');
    return;
  }
  try {
    addLog('info', 'Проверка подключения...');
    const res = await window.api.checkConnection();
    setUIConnection(res.connected, res.ping, res.error);
    if (res.connected) addLog('ok', `Подключено (пинг ${res.ping} мс)`);
    else addLog('error', `Не подключено: ${res.error || 'неизвестно'}`);
  } catch (e) {
    setUIConnection(false, -1, e.message);
    addLog('error', `Ошибка проверки: ${e.message}`);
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
  div.innerHTML = isUser
    ? `<div class="bubble">${escapeHtml(text)}</div><div class="avatar">You</div>`
    : `<div class="avatar">DEV</div><div class="bubble">${escapeHtml(text)}</div>`;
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
  return str.replace(/[&<>"']/g, (m) => ({
    '&': '&', '<': '<', '>': '>', '"': '"', "'": '&#39;'
  }[m]));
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
  addLog('info', `Запрос к AI: ${text.slice(0, 60)}...`);
  const loading = document.createElement('div');
  loading.className = 'msg ai';
  loading.innerHTML = '<div class="avatar">AI</div><div class="bubble">Думаю...</div>';
  messagesEl.appendChild(loading);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  try {
    const res = await window.api.askAI(text);
    loading.remove();
    if (res.ok) {
      addMessage(res.text, false);
      addLog('ok', 'Ответ AI получен');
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

async function sendDevMessage() {
  const text = devInput.value.trim();
  if (!text) return;
  if (!appConnected || !connectionOk) {
    addDevMessage('Бот отключен.', false);
    return;
  }
  addDevMessage(text, true);
  devInput.value = '';
  devSendBtn.disabled = true;
  addLog('info', `DEV AI: ${text.slice(0, 80)}`);
  const loading = document.createElement('div');
  loading.className = 'msg ai';
  loading.innerHTML = '<div class="avatar">DEV</div><div class="bubble">Анализирую...</div>';
  devMessagesEl.appendChild(loading);
  devMessagesEl.scrollTop = devMessagesEl.scrollHeight;
  try {
    const res = await window.api.askDevAI(text);
    loading.remove();
    if (res.ok) {
      let reply = res.text;
      // Simple command extraction
      const cmdMatch = reply.match(/COMMAND:\s*(.+)/i);
      if (cmdMatch) {
        const cmd = cmdMatch[1].trim();
        addLog('info', `Выполняю команду: ${cmd}`);
        const execRes = await window.api.executeCommand(cmd);
        reply = reply.replace(/COMMAND:\s*.+/i, '').trim();
        if (execRes.ok) {
          reply += `\n\n✅ Выполнено: ${execRes.result}`;
        } else {
          reply += `\n\n❌ Ошибка команды: ${execRes.error}`;
        }
      }
      addDevMessage(reply, false);
      addLog('ok', 'DEV AI ответил');
    } else {
      addDevMessage(`Ошибка: ${res.error}`, false);
      addLog('error', `Ошибка DEV AI: ${res.error}`);
    }
  } catch (e) {
    loading.remove();
    addDevMessage(`Ошибка: ${e.message}`, false);
  } finally {
    devSendBtn.disabled = false;
    devInput.focus();
  }
}

sendBtn.addEventListener('click', sendMessage);
chatInput.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); } });

devSendBtn.addEventListener('click', sendDevMessage);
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

btnOff.addEventListener('click', () => {
  appConnected = false;
  setUIConnection(false, -1, 'Отключено вручную');
  addLog('warn', 'Бот отключен в приложении');
});

btnOn.addEventListener('click', () => {
  appConnected = true;
  addLog('info', 'Включение бота...');
  updateConnection();
});

btnRestart.addEventListener('click', () => {
  addLog('info', 'Перезапуск подключения');
  updateConnection();
});

clearLogsBtn.addEventListener('click', () => {
  logs = [];
  localStorage.removeItem(LOGS_KEY);
  renderLogs();
});

collapseBtn.addEventListener('click', () => {
  sidebar.classList.toggle('collapsed');
  const svg = collapseBtn.querySelector('svg');
  if (sidebar.classList.contains('collapsed')) {
    svg.innerHTML = '<path d="M9 18l6-6-6-6"/>';
  } else {
    svg.innerHTML = '<path d="M15 18l-6-6 6-6"/>';
  }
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
updateConnection();
setInterval(updateConnection, 20000);
