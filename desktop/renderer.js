const statusIcon = document.getElementById('statusIcon');
const iconCheck = document.getElementById('iconCheck');
const iconCross = document.getElementById('iconCross');
const statusTitle = document.getElementById('statusTitle');
const statusSub = document.getElementById('statusSub');
const settingsStatus = document.getElementById('settingsStatus');
const settingsError = document.getElementById('settingsError');

const messagesEl = document.getElementById('messages');
const chatInput = document.getElementById('chatInput');
const sendBtn = document.getElementById('sendBtn');
const newChatBtn = document.getElementById('newChatBtn');

const CHAT_TTL = 10 * 60 * 1000; // 10 minutes
const STORAGE_KEY = 'zipply_chats';

let connectionOk = false;
let currentChatId = null;

function loadChats() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const chats = JSON.parse(raw);
    const now = Date.now();
    return chats.filter(c => now - c.created < CHAT_TTL);
  } catch {
    return [];
  }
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

async function updateConnection() {
  try {
    const res = await window.api.checkConnection();
    connectionOk = res.connected;

    if (res.connected) {
      iconCheck.style.display = 'block';
      iconCross.style.display = 'none';
      statusTitle.textContent = 'Бот подключен';
      statusSub.textContent = res.ping >= 0 ? `Пинг: ${res.ping} мс` : 'Онлайн';
      settingsStatus.textContent = 'Подключено';
      settingsError.textContent = '';
    } else {
      iconCheck.style.display = 'none';
      iconCross.style.display = 'block';
      statusTitle.textContent = 'Бот не подключен';
      statusSub.textContent = 'Ошибка подключения';
      settingsStatus.textContent = 'Не подключено';
      settingsError.textContent = res.error || 'Неизвестная ошибка';
    }
  } catch (e) {
    connectionOk = false;
    iconCheck.style.display = 'none';
    iconCross.style.display = 'block';
    statusTitle.textContent = 'Бот не подключен';
    statusSub.textContent = 'Ошибка';
    settingsError.textContent = e.message;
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
  if (!connectionOk) {
    addMessage('Бот не подключен. Проверь статус.', false);
    return;
  }

  addMessage(text, true);
  chatInput.value = '';
  sendBtn.disabled = true;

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
    } else {
      addMessage(`Ошибка: ${res.error}`, false);
    }
  } catch (e) {
    loading.remove();
    addMessage(`Ошибка: ${e.message}`, false);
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
});

document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', () => {
    document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
    item.classList.add('active');
    const view = item.dataset.view;
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById(view === 'chats' ? 'viewChats' : 'viewSettings').classList.add('active');
  });
});

// Init
renderMessages();
updateConnection();
setInterval(updateConnection, 15000);
setInterval(() => {
  // Clean old chats periodically
  loadChats();
}, 60000);
