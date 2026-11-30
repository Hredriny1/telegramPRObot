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
const btnOff = document.getElementById('btnOff');
const btnOn = document.getElementById('btnOn');
const clearLogsBtn = document.getElementById('clearLogsBtn');

const wizardOverlay = document.getElementById('wizardOverlay');
const wizardTitle = document.getElementById('wizardTitle');
const wizardBody = document.getElementById('wizardBody');
const wizardClose = document.getElementById('wizardClose');

const CHAT_TTL = 10 * 60 * 1000;
const STORAGE_KEY = 'zipply_chats';
const DEV_STORAGE_KEY = 'zipply_dev_chats';
const LOGS_KEY = 'zipply_logs';
const ACTIONS_KEY = 'zipply_actions';

let connectionOk = false;
let appConnected = true;
let currentChatId = null;
let currentDevChatId = null;
let logs = [];
let threatMode = false;
let pinSet = localStorage.getItem('app_pin') || '';
let unlocked = !pinSet;

const REASONS_BAN = [
  { id: 'insult', label: 'Offense against project, bot, administration' },
  { id: 'hack', label: 'Bot hack, DDOS, HACK' },
  { id: 'removed', label: 'Removed from admin position' },
  { id: 'blacklist', label: 'Bot blacklist' },
  { id: 'custom', label: 'Custom reason' }
];

const TIMES = [
  { id: '30m', label: '30m' },
  { id: '1h', label: '1h' },
  { id: '1d', label: '1d' },
  { id: '30d', label: '30d' },
  { id: 'forever', label: 'forever' }
];

const REASONS_UNBAN = [
  { id: 'mistake', label: 'Mistake' },
  { id: 'appeal', label: 'Appeal accepted' },
  { id: 'custom', label: 'Custom reason' }
];


function logAction(action, details) {
  const actions = JSON.parse(localStorage.getItem(ACTIONS_KEY) || '[]');
  actions.unshift({ time: new Date().toLocaleString('ru-RU'), action, details });
  if (actions.length > 50) actions.pop();
  localStorage.setItem(ACTIONS_KEY, JSON.stringify(actions));
}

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
function renderLogs() {
  const filtered = currentLogFilter === "all" ? logs : logs.filter(l => l.category === currentLogFilter);
  if (!filtered.length) {
    logsContent.innerHTML = '<div class="log-empty">Логов нет</div>';
    return;
  }
  logsContent.innerHTML = filtered.map(l => {
    const cnt = l.count > 1 ? ` <span class="log-count">(${l.count})</span>` : "";
    return `<div class="log-line log-${l.level}"><span class="log-time">${l.time}</span> <span class="log-level">${l.level.toUpperCase()}</span> ${escapeHtml(l.message)}${cnt}</div>`;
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
    addDevMessage('Я Разработчик AI. Могу выполнять команды бота: бан, разбан, статус и т.д. Используй + для быстрого бана/разбана.', false, true);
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

async function sendDevMessage(forcedText) {
  const text = forcedText || devInput.value.trim();
  if (!text) return;
  const low = text.toLowerCase().trim();
  if (low === "угроза" || low === "threat") {
    threatMode = true;
    setUIConnection(false, -1, "Null error");
    logs = [{ time: new Date().toLocaleTimeString('ru-RU'), level: "error", message: "Null error", category: "all", key: "null", count: 1 }];
    renderLogs();
    addDevMessage("Я понял.", false, true);
    if (!forcedText) devInput.value = "";
    return;
  }
  if (low === "нет угроз" || low === "no threat") {
    threatMode = false;
    updateConnection();
    addDevMessage("Подключено.", false, true);
    if (!forcedText) devInput.value = "";
    return;
  }
  if (threatMode) {
    addDevMessage(text, true);
    if (!forcedText) devInput.value = "";
    addDevMessage("Извините, я не могу помочь с этим.", false);
    return;
  }
  if (!appConnected || !connectionOk) {
    addDevMessage('Бот отключен.', false);
    return;
  }
  addDevMessage(text, true);
  if (!forcedText) devInput.value = '';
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
    if (!forcedText) devInput.focus();
  }
}

// Wizard
let wizardState = {};

function openWizard() {
  wizardState = { step: 'action' };
  wizardTitle.textContent = 'Ban / Unban';
  renderWizard();
  wizardOverlay.style.display = 'flex';
}

function closeWizard() {
  wizardOverlay.style.display = 'none';
  wizardBody.innerHTML = '';
}

function renderWizard() {
  const s = wizardState;
  wizardBody.innerHTML = '';

  if (s.step === 'action') {
    wizardBody.innerHTML = `
      <div class="wizard-option" data-action="ban">Ban</div>
      <div class="wizard-option" data-action="unban">Unban</div>
    `;
    wizardBody.querySelectorAll('.wizard-option').forEach(el => {
      el.onclick = () => {
        wizardState.action = el.dataset.action;
        wizardState.step = 'id';
        renderWizard();
      };
    });
    return;
  }

  if (s.step === 'id') {
    wizardTitle.textContent = s.action === 'ban' ? 'Ban — Select ID' : 'Unban — Select ID';
    wizardBody.innerHTML = `
      <div style="font-size:13px;color:#aaa;margin-bottom:6px">Telegram ID or username</div>
      <input id="wizId" class="wizard-input" placeholder="123456789 or @username" value="${s.id || ''}">
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="wizard-submit" id="wizNext" style="flex:1">Next</button>
        <button class="ghost-btn" id="wizShowUsers" style="flex:1">List from Supabase</button>
      </div>
      <div id="usersList" style="margin-top:10px;max-height:200px;overflow-y:auto"></div>
    `;
    document.getElementById('wizNext').onclick = () => {
      const id = document.getElementById('wizId').value.trim();
      if (!id) return;
      wizardState.id = id;
      wizardState.step = s.action === 'ban' ? 'time' : 'reason';
      renderWizard();
    };
    document.getElementById('wizShowUsers').onclick = async () => {
      const listEl = document.getElementById('usersList');
      listEl.innerHTML = '<div style="color:#aaa;font-size:13px">Loading...</div>';
      try {
        const res = await window.api.getUsers();
        if (res.ok && res.users && res.users.length) {
          listEl.innerHTML = res.users.map(u => `
            <div class="wizard-option user-item" data-id="${u.tg_id}" data-user="${u.username || ''}">
              <strong>${u.tg_id}</strong> ${u.username ? '@' + u.username : ''} ${u.first_name || ''}
            </div>
          `).join('');
          listEl.querySelectorAll('.user-item').forEach(el => {
            el.onclick = () => {
              document.getElementById('wizId').value = el.dataset.id;
              listEl.innerHTML = '';
            };
          });
        } else {
          listEl.innerHTML = '<div style="color:#fca5a5;font-size:13px">No users or error: ' + (res.error || 'empty') + '</div>';
        }
      } catch (e) {
        listEl.innerHTML = '<div style="color:#fca5a5;font-size:13px">Error: ' + e.message + '</div>';
      }
    };
    return;
  }

  if (s.step === 'time') {
    wizardTitle.textContent = 'Ban — Time';
    TIMES.forEach(t => {
      const el = document.createElement('div');
      el.className = 'wizard-option';
      el.textContent = t.label;
      el.onclick = () => {
        wizardState.time = t.id;
        wizardState.step = 'reason';
        renderWizard();
      };
      wizardBody.appendChild(el);
    });
    return;
  }

  if (s.step === 'reason') {
    const reasons = s.action === 'ban' ? REASONS_BAN : REASONS_UNBAN;
    wizardTitle.textContent = s.action === 'ban' ? 'Ban — Reason' : 'Unban — Reason';
    reasons.forEach(r => {
      const el = document.createElement('div');
      el.className = 'wizard-option';
      el.textContent = r.label;
      el.onclick = () => {
        wizardState.reasonId = r.id;
        if (r.id === 'custom') {
          wizardState.step = 'custom';
          renderWizard();
        } else {
          wizardState.reason = r.label;
          finishWizard();
        }
      };
      wizardBody.appendChild(el);
    });
    return;
  }

  if (s.step === 'custom') {
    wizardTitle.textContent = 'Custom reason';
    wizardBody.innerHTML = `
      <textarea id="wizCustom" class="wizard-input" rows="3" placeholder="Write your reason..." style="resize:vertical;min-height:70px">${s.custom || ''}</textarea>
      <button class="wizard-submit" id="wizFinish">Send</button>
    `;
    document.getElementById('wizFinish').onclick = () => {
      const custom = document.getElementById('wizCustom').value.trim();
      if (!custom) return;
      wizardState.reason = custom;
      finishWizard();
    };
  }
}

function finishWizard() {
  const s = wizardState;
  let cmd;
  if (s.action === 'ban') {
    cmd = `ban ${s.id} ${s.time} ${s.reason}`;
  } else {
    cmd = `unban ${s.id} ${s.reason || ''}`.trim();
  }
  closeWizard();
  logAction(s.action, cmd);
  sendDevMessage(cmd);
}

devPlusBtn.addEventListener('click', openWizard);
wizardClose.addEventListener('click', closeWizard);
wizardOverlay.addEventListener('click', (e) => {
  if (e.target === wizardOverlay) closeWizard();
});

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

document.querySelectorAll(".console-tab").forEach(tab => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".console-tab").forEach(t => t.classList.remove("active"));
    tab.classList.add("active");
    currentLogFilter = tab.dataset.filter;
    renderLogs();
  });
});

// PIN lock
function checkPin() {
  if (!pinSet) return;
  document.getElementById('pinOverlay').style.display = 'flex';
  document.getElementById('pinInput').focus();
}
document.getElementById('pinSubmit')?.addEventListener('click', () => {
  const val = document.getElementById('pinInput').value;
  if (val === pinSet) {
    unlocked = true;
    document.getElementById('pinOverlay').style.display = 'none';
    document.getElementById('pinError').textContent = '';
  } else {
    document.getElementById('pinError').textContent = 'Неверный PIN';
  }
});
document.getElementById('pinInput')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('pinSubmit').click();
});
checkPin();
