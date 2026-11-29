const statusIcon = document.getElementById('statusIcon');
const iconCheck = document.getElementById('iconCheck');
const iconCross = document.getElementById('iconCross');
const statusTitle = document.getElementById('statusTitle');
const statusSub = document.getElementById('statusSub');
const settingsStatus = document.getElementById('settingsStatus');
const settingsError = document.getElementById('settingsError');
const logsContent = document.getElementById('logsContent');
const controlButtons = document.getElementById('controlButtons');

const messagesEl = document.getElementById('messages');
const chatInput = document.getElementById('chatInput');
const sendBtn = document.getElementById('sendBtn');
const newChatBtn = document.getElementById('newChatBtn');
const btnRestart = document.getElementById('btnRestart');
const btnOff = document.getElementById('btnOff');
const btnOn = document.getElementById('btnOn');
const clearLogsBtn = document.getElementById('clearLogsBtn');

const CHAT_TTL = 10 * 60 * 1000;
const STORAGE_KEY = 'zipply_chats';
const LOGS_KEY = 'zipply_logs';

let connectionOk = false;
let appConnected = true; // local app connection switch
let currentChatId = null;
let logs = [];

function addLog(level, message) {
  const entry = {
    time: new Date().toLocaleTimeString('ru-RU'),
    level,
    message
  };
  logs.unshift(entry);
  if (logs.length > 100) logs.pop();
  localStorage.setItem(LOGS_KEY, JSON.stringify(logs.slice(0, 50)));
  renderLogs();
}

function loadLogs() {
  try {
    const raw = localStorage.getItem(LOGS_KEY);
    if (raw) logs = JSON.parse(raw);
  } catch {}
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

function loadChats() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const chats = JSON.parse(raw);
    const now = Date.now();
    return chats.filter(c => now - c.created < CHAT_TTL);
  } catch { return []; }
}

function saveChats(chats) {
  const cleaned = chats.filter(c => Date.now() - c.created < CHAT_TTL);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
}

function getCurrentChat() {
  const chats = loadChats();
  if (!currentChatId) {
    currentChatId = Date.now().toString();
    const newChat = { id: currentChatId, created: Date.now(), messages: [] };
    chats.push(newChat);
    saveChats(chats);
    return newChat;
  }
  let chat = chats.find(c => c.id === currentChatId);
  if (!chat) {
    chat = { id: currentChatId, created: Date.now(), messages: [] };
    chats.push(chat);
    saveChats(chats);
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
    if (res.connected) {
      addLog('ok', `Подключено (пинг ${res.ping} мс)`);
    } else {
      addLog('error', `Не подключено: ${res.error || 'неизвестно'}`);
    }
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
    const chats = loadChats();
    const chat = chats.find(c => c.id === currentChatId);
    if (chat) {
      chat.messages.push({ text, isUser, time: Date.now() });
      saveChats(chats);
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
    addLog('warn', 'Попытка отправить сообщение при отключенном боте');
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
    addLog('error', `Исключение AI: ${e.message}`);
  } finally {
    sendBtn.disabled = false;
    chatInput.focus();
  }
}

sendBtn.addEventListener('click', sendMessage);
chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

newChatBtn.addEventListener('click', () => {
  currentChatId = Date.now().toString();
  const chats = loadChats();
  chats.push({ id: currentChatId, created: Date.now(), messages: [] });
  saveChats(chats);
  renderMessages();
  addLog('info', 'Создан новый чат');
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

document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', () => {
    document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
    item.classList.add('active');
    const view = item.dataset.view;
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    const id = view === 'chats' ? 'viewChats' : view === 'logs' ? 'viewLogs' : 'viewSettings';
    document.getElementById(id).classList.add('active');
  });
});

loadLogs();
renderMessages();
updateConnection();
setInterval(updateConnection, 20000);
