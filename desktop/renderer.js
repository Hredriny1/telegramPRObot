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
const SOURCE_COLORS = { ai: '#a78bfa', dev: '#2dd4bf', bot: '#60a5fa', host: '#f59e0b', supabase: '#34d399' };
function renderLogs() {
  const filtered = currentLogFilter === "all" ? logs : logs.filter(l => l.category === currentLogFilter);
  if (!filtered.length) {
    logsContent.innerHTML = '<div class="log-empty">Логов нет</div>';
    return;
  }
  logsContent.innerHTML = filtered.map(l => {
    const cnt = l.count > 1 ? ` <span class="log-count">×${l.count}</span>` : "";
    const icon = LOG_ICONS[l.level] || '·';
    const src = SOURCE_COLORS[l.category] || '#888';
    return `<div class="log-line log-${l.level}" style="border-left-color:${src}"><span class="log-icon">${icon}</span><span class="log-time">${l.time}</span><span class="log-src" style="color:${src}">[${l.category}]</span> ${escapeHtml(l.message)}${cnt}</div>`;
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
  const fails = document.getElementById('statusCardFails');
  if (!icon) return;
  if (connected) {
    icon.className = 'status-card-icon online';
    icon.textContent = '✓';
    if (title) title.textContent = 'Бот онлайн';
    if (sub) sub.textContent = ping >= 0 ? ping + ' мс' : '';
    if (fails) fails.textContent = '';
    failCount = 0;
  } else {
    icon.className = 'status-card-icon offline';
    icon.textContent = '✕';
    title.textContent = 'Нет связи';
    sub.textContent = '';
    failCount++;
    fails.textContent = failCount > 1 ? failCount + ' ошибок' : '';
  }
}


let prevConnected = null;
function notifyConnChange(connected) {
  if (prevConnected === null) { prevConnected = connected; return; }
  if (connected !== prevConnected) {
    prevConnected = connected;
    if (connected) showToast('Связь восстановлена', 'success', 3000);
    else showToast('Нет связи с ботом', 'error', 5000);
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
  addLog('info', `DEV AI: ${text.slice(0, 80)}`, 'dev');
  const loading = document.createElement('div');
  loading.className = 'msg ai';
  loading.innerHTML = '<div class="avatar dev-avatar">DEV</div><div class="bubble"><span class="typing"><span></span><span></span><span></span></span></div>';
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
        reply = reply.replace(/COMMAND:\s*.+/i, '').trim();
        if (await askConfirm('Команда:\n' + cmd, 'Выполнить команду?')) {
          addLog('info', 'Выполняю: ' + cmd, 'dev');
          const execRes = await window.api.executeCommand(cmd);
          if (execRes.ok) {
            reply += '\n\n✅ Выполнено: ' + execRes.result;
          } else {
            reply += '\n\n❌ Ошибка команды: ' + execRes.error;
          }
        } else {
          reply += '\n\n⏸ Команда отменена: ' + cmd;
          addLog('warn', 'Команда отменена: ' + cmd, 'dev');
        }
      }
      addDevMessage(reply, false);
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
      <input id="wizId" class="wizard-input" placeholder="123456789 or @username" value="${escapeHtml(s.id || '')}">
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
      showUsersSkeleton(listEl);
      addLog('info', 'Запрос списка пользователей...', 'supabase');
      try {
        const res = await window.api.getUsers();
        addLog('info', 'Ответ: ok=' + res.ok + ' users=' + (res.users ? res.users.length : 0) + ' err=' + (res.error || 'none'), 'supabase');
        if (res.ok && res.users && res.users.length) {
          listEl.innerHTML = res.users.map(u => `
            <div class="wizard-option user-item" data-id="${escapeHtml(String(u.tg_id))}" data-user="${escapeHtml(u.username || '')}">
              <strong>${escapeHtml(String(u.tg_id))}</strong> ${u.username ? '@' + escapeHtml(u.username) : ''} ${escapeHtml(u.first_name || '')}
            </div>
          `).join('');
          listEl.querySelectorAll('.user-item').forEach(el => {
            el.onclick = () => {
              document.getElementById('wizId').value = el.dataset.id;
              listEl.innerHTML = '';
            };
          });
        } else {
          listEl.innerHTML = '<div style="color:#fca5a5;font-size:13px">Пусто или ошибка: ' + (res.error || 'empty') + '</div>';
          addLog('error', 'Список пуст: ' + (res.error || 'empty'), 'supabase');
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
      <textarea id="wizCustom" class="wizard-input" rows="3" placeholder="Write your reason..." style="resize:vertical;min-height:70px">${escapeHtml(s.custom || '')}</textarea>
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





if (btnRestart) {
  btnRestart.addEventListener('click', async () => {
    addLog('info', 'Перезапуск бота...', 'bot');
    btnRestart.disabled = true;
    btnRestart.textContent = '...';
    try {
      // Pause then resume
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

if (clearLogsBtn) {
  clearLogsBtn.addEventListener('click', () => {
    logs = [];
    localStorage.removeItem(LOGS_KEY);
    renderLogs();
  });
}

if (collapseBtn) collapseBtn.addEventListener('click', () => {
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
// Delayed connection check for faster startup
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


// Hotkeys
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key >= '1' && e.key <= '4') {
    e.preventDefault();
    const views = ['chats', 'devai', 'logs', 'settings'];
    document.querySelector(`[data-view="${views[parseInt(e.key) - 1]}"]`)?.click();
  }
  if (e.key === 'Escape') {
    document.getElementById('wizardOverlay').style.display = 'none';
    document.getElementById('confirmOverlay').style.display = 'none';
  }
});

// Command history
const cmdHistory = [];
let cmdIndex = -1;
const consoleInput = document.getElementById('consoleInput');
if (consoleInput) {
  consoleInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' && cmdHistory.length) {
      cmdIndex = Math.min(cmdIndex + 1, cmdHistory.length - 1);
      consoleInput.value = cmdHistory[cmdHistory.length - 1 - cmdIndex];
      e.preventDefault();
    }
    if (e.key === 'ArrowDown' && cmdIndex >= 0) {
      cmdIndex = Math.max(cmdIndex - 1, -1);
      consoleInput.value = cmdIndex >= 0 ? cmdHistory[cmdHistory.length - 1 - cmdIndex] : '';
      e.preventDefault();
    }
  });
}

// Console command input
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

// PIN lock
function checkPin() {
  const pin = localStorage.getItem('app_pin') || '1234';
  const overlay = document.getElementById('pinOverlay');
  if (!overlay) return;
  overlay.style.display = 'flex';
  const input = document.getElementById('pinInput');
  const submit = document.getElementById('pinSubmit');
  const err = document.getElementById('pinError');
  if (submit) {
    submit.onclick = () => {
      if (input.value === pin) {
        overlay.style.display = 'none';
        if (err) err.textContent = '';
      } else {
        if (err) err.textContent = 'Неверный PIN';
        input.value = '';
        const card = document.querySelector('.pin-card');
        if (card) {
          card.classList.remove('shake');
          void card.offsetWidth;
          card.classList.add('shake');
        }
      }
    };
  }
  if (input) {
    input.onkeydown = (e) => { if (e.key === 'Enter') submit?.click(); };
    input.focus();
  }
}
setTimeout(checkPin, 100);

function askConfirm(text, title = 'Подтвердите действие') {
  return new Promise((resolve) => {
    const overlay = document.getElementById('confirmOverlay');
    if (!overlay) { resolve(confirm(text)); return; }
    document.getElementById('confirmTitle').textContent = title;
    document.getElementById('confirmText').textContent = text;
    overlay.style.display = 'flex';
    const yes = document.getElementById('confirmYes');
    const no = document.getElementById('confirmNo');
    const done = (result) => {
      overlay.style.display = 'none';
      yes.onclick = null;
      no.onclick = null;
      resolve(result);
    };
    yes.onclick = () => done(true);
    no.onclick = () => done(false);
  });
}

function renderEmptyChat(container) {
  if (!container || container.children.length > 0) return;
  container.innerHTML = `<div class="empty-state">
    <div class="empty-icon">💬</div>
    <div class="empty-title">Напиши сообщение</div>
    <div class="empty-hints">
      <button class="hint-chip" data-q="Привет">Привет</button>
      <button class="hint-chip" data-q="Как дела?">Как дела?</button>
    </div>
  </div>`;
  container.querySelectorAll('.hint-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.getElementById('chatInput').value = chip.dataset.q;
      document.getElementById('sendBtn').click();
    });
  });
}

const pinOverlayEl = document.getElementById('pinOverlay');
const pinInputEl = document.getElementById('pinInput');

function lockApp() {
  if (pinOverlayEl) {
    pinOverlayEl.style.display = 'flex';
    if (pinInputEl) { pinInputEl.value = ''; pinInputEl.focus(); }
  }
}

document.getElementById('lockBtn')?.addEventListener('click', lockApp);

const IDLE_MS = 10 * 60 * 1000;
let idleTimer = null;
function resetIdle() { clearTimeout(idleTimer); idleTimer = setTimeout(lockApp, IDLE_MS); }
['mousemove', 'keydown', 'click'].forEach((ev) => document.addEventListener(ev, resetIdle));
resetIdle();

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === 'l') { e.preventDefault(); lockApp(); }
});

const navKeys = { '1': 'chats', '2': 'devai', '3': 'logs', '4': 'settings' };
document.addEventListener('keydown', (e) => {
  if (!e.ctrlKey) return;
  const view = navKeys[e.key];
  if (view) {
    e.preventDefault();
    document.querySelector('.nav-item[data-view="' + view + '"]')?.click();
  }
});

if (botToggle) {
  botToggle.addEventListener('change', () => setBotState(botToggle.checked));
}

// ===== Helpers added in update =====
function showUsersSkeleton(container) {
  if (!container) return;
  container.innerHTML = Array.from({ length: 3 }, () =>
    '<div class="skeleton" style="height:44px;border-radius:8px;margin-bottom:6px"></div>'
  ).join('');
}

// App version from main process
if (window.api && window.api.getVersion) {
  window.api.getVersion().then((v) => {
    const el = document.getElementById('appVersion');
    if (el) el.textContent = 'Zipply UI, версия ' + v;
  }).catch(() => {});
}

// Ripple effect on button clicks
document.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn || btn.disabled) return;
  const r = btn.getBoundingClientRect();
  const dot = document.createElement('span');
  dot.className = 'ripple';
  dot.style.left = (e.clientX - r.left) + 'px';
  dot.style.top = (e.clientY - r.top) + 'px';
  btn.style.position = 'relative';
  btn.style.overflow = 'hidden';
  btn.appendChild(dot);
  setTimeout(() => dot.remove(), 600);
});


// ===== Dev AI: quick actions and live status =====
document.querySelectorAll('#devChips .chip').forEach((chip) => {
  chip.addEventListener('click', () => sendDevMessage(chip.dataset.q));
});

const devStatusChip = document.getElementById('devStatusChip');
function syncDevStatus() {
  if (!devStatusChip) return;
  const sub = document.getElementById('statusSub');
  const online = document.getElementById('iconCheck').style.display === 'block';
  devStatusChip.className = 'dev-status ' + (online ? 'on' : 'off');
  devStatusChip.textContent = (online ? 'Бот онлайн' : 'Нет связи') + (sub && sub.textContent ? ' · ' + sub.textContent : '');
}
syncDevStatus();
setInterval(syncDevStatus, 2000);

// Breadcrumb + version in sidebar footer
document.querySelectorAll('.nav-item').forEach((item) => {
  item.addEventListener('click', () => {
    const crumb = document.getElementById('crumbTitle');
    if (crumb) crumb.textContent = item.querySelector('span')?.textContent || '';
  });
});
window.api.getVersion().then((v) => {
  const rv = document.getElementById('railVersion');
  if (rv) rv.textContent = v;
}).catch(() => {});

// ===================================================================
// DEV AI PACK: markdown-lite with code blocks, copy buttons,
// ping sparkline with uptime, export to clipboard, Ctrl+K shortcut.
// Everything below is built with DOM APIs (no innerHTML of user text).
// ===================================================================
(function devAIPack() {
  const toastSafe = (msg, type) => {
    if (typeof showToast === 'function') showToast(msg, type || 'success');
  };

  // --- markdown-lite: ```code``` blocks, `inline` code, **bold**
  function buildRich(raw) {
    const frag = document.createDocumentFragment();
    const parts = String(raw).split('```');
    parts.forEach((part, i) => {
      if (i % 2 === 1) {
        const lines = part.split('\n');
        const lang = lines[0].trim();
        const code = (lines.length > 1 ? lines.slice(1) : lines).join('\n').replace(/\n$/, '');
        const wrap = document.createElement('div');
        wrap.className = 'code-block';
        const head = document.createElement('div');
        head.className = 'code-head';
        const label = document.createElement('span');
        label.textContent = lang || 'code';
        const copy = document.createElement('button');
        copy.className = 'copy-mini';
        copy.textContent = 'Копировать';
        copy.addEventListener('click', () => {
          navigator.clipboard.writeText(code).then(() => toastSafe('Код скопирован'));
        });
        head.appendChild(label);
        head.appendChild(copy);
        const pre = document.createElement('pre');
        const codeEl = document.createElement('code');
        codeEl.textContent = code;
        pre.appendChild(codeEl);
        wrap.appendChild(head);
        wrap.appendChild(pre);
        frag.appendChild(wrap);
      } else {
        const tokens = part.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/);
        tokens.forEach((tk) => {
          if (!tk) return;
          if (tk.startsWith('`') && tk.endsWith('`') && tk.length > 2) {
            const c = document.createElement('code');
            c.className = 'inline-code';
            c.textContent = tk.slice(1, -1);
            frag.appendChild(c);
          } else if (tk.startsWith('**') && tk.endsWith('**') && tk.length > 4) {
            const b = document.createElement('strong');
            b.textContent = tk.slice(2, -2);
            frag.appendChild(b);
          } else {
            frag.appendChild(document.createTextNode(tk));
          }
        });
      }
    });
    return frag;
  }

  // --- enhance every finished AI reply in Dev AI
  const devMsgs = document.getElementById('devMessages');
  if (devMsgs) {
    const enhance = (node) => {
      if (!(node instanceof HTMLElement)) return;
      if (!node.classList.contains('msg') || !node.classList.contains('ai')) return;
      if (node.dataset.enhanced) return;
      if (node.querySelector('.typing')) return;
      const bubble = node.querySelector('.bubble');
      if (!bubble) return;
      node.dataset.enhanced = '1';
      const raw = bubble.textContent;
      bubble.textContent = '';
      bubble.appendChild(buildRich(raw));
      const copy = document.createElement('button');
      copy.className = 'msg-copy-side';
      copy.title = 'Копировать';
      copy.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
      copy.addEventListener('click', () => {
        navigator.clipboard.writeText(raw).then(() => toastSafe('Скопировано'));
      });
      msg.appendChild(copy);
    };
    new MutationObserver((muts) => {
      muts.forEach((m) => m.addedNodes.forEach(enhance));
    }).observe(devMsgs, { childList: true });
    devMsgs.querySelectorAll('.msg.ai').forEach(enhance);
  }

  // --- ping sparkline + uptime inside Dev AI strip
  const strip = document.querySelector('.dev-strip');
  const pingHist = [];
  let onlineSince = null;
  if (strip) {
    const box = document.createElement('div');
    box.className = 'spark-box';
    box.innerHTML = '<div class="spark-head"><span>Пинг, последние 30 проверок</span><span id="sparkStat">—</span></div>';
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 300 46');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.classList.add('spark');
    const area = document.createElementNS(svgNS, 'polygon');
    area.classList.add('spark-area');
    const line = document.createElementNS(svgNS, 'polyline');
    line.classList.add('spark-line');
    svg.appendChild(area);
    svg.appendChild(line);
    box.appendChild(svg);
    strip.insertBefore(box, strip.querySelector('.chips'));

    const draw = () => {
      if (pingHist.length < 2) return;
      const max = Math.max(...pingHist, 100);
      const step = 300 / (30 - 1);
      const pts = pingHist.map((v, i) => {
        const x = (i * step).toFixed(1);
        const y = (44 - (v / max) * 40).toFixed(1);
        return `${x},${y}`;
      });
      line.setAttribute('points', pts.join(' '));
      area.setAttribute('points', `0,46 ${pts.join(' ')} ${((pingHist.length - 1) * step).toFixed(1)},46`);
    };

    setInterval(() => {
      const sub = document.getElementById('statusSub');
      const iconCheck = document.getElementById('iconCheck');
      const online = iconCheck && iconCheck.style.display === 'block';
      const m = sub && sub.textContent.match(/(\d+)\s*мс/);
      if (online && m) {
        pingHist.push(Number(m[1]));
        if (pingHist.length > 30) pingHist.shift();
        draw();
      }
      if (online && !onlineSince) onlineSince = Date.now();
      if (!online) onlineSince = null;
      const stat = document.getElementById('sparkStat');
      if (stat) {
        if (!pingHist.length) {
          stat.textContent = online ? 'замеряю...' : 'нет связи';
        } else {
          const avg = Math.round(pingHist.reduce((a, b) => a + b, 0) / pingHist.length);
          const last = pingHist[pingHist.length - 1];
          const up = onlineSince ? Math.floor((Date.now() - onlineSince) / 60000) : 0;
          stat.textContent = `сейчас ${last} мс · среднее ${avg} мс · онлайн ${up} мин`;
        }
      }
    }, 2000);
  }

  // --- export Dev AI chat to clipboard
  const devTopRight = document.querySelector('#viewDevAI .topbar-right');
  if (devTopRight) {
    const exp = document.createElement('button');
    exp.className = 'ghost-btn';
    exp.textContent = 'Экспорт';
    exp.title = 'Скопировать весь диалог Dev AI';
    exp.addEventListener('click', () => {
      const lines = [];
      devMsgs.querySelectorAll('.msg').forEach((m) => {
        const bubble = m.querySelector('.bubble');
        if (!bubble || m.querySelector('.typing')) return;
        const who = m.classList.contains('user') ? 'Ты' : 'Dev AI';
        const clone = bubble.cloneNode(true);
        clone.querySelectorAll('.msg-copy, .copy-mini').forEach((b) => b.remove());
        const text = clone.textContent;
        lines.push(`${who}: ${text.trim()}`);
      });
      if (!lines.length) return toastSafe('Диалог пуст', 'warn');
      navigator.clipboard.writeText(lines.join('\n\n')).then(() => toastSafe('Диалог скопирован в буфер'));
    });
    devTopRight.insertBefore(exp, devTopRight.firstChild);
  }

  // --- Ctrl+K: jump to Dev AI and focus input
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      document.querySelector('.nav-item[data-view="devai"]')?.click();
      document.getElementById('devInput')?.focus();
    }
  });
})();


// ===== Model Selector =====
let chatType = 'ai';
let chatLevel = 'low';
let chatLocked = false;

const modelBtn = document.getElementById('modelBtn');
const modelMenu = document.getElementById('modelMenu');

if (modelBtn && modelMenu) {
  modelBtn.addEventListener('click', () => {
    if (chatLocked) return;
    modelMenu.style.display = modelMenu.style.display === 'none' ? 'block' : 'none';
  });

  modelMenu.querySelectorAll('.model-option').forEach(opt => {
    opt.addEventListener('click', () => {
      if (chatLocked) return;
      if (opt.dataset.type) chatType = opt.dataset.type;
      if (opt.dataset.level) chatLevel = opt.dataset.level;
      modelBtn.textContent = (chatType === 'dev' ? 'Dev AI' : 'AI') + ' · ' + chatLevel.charAt(0).toUpperCase() + chatLevel.slice(1);
      modelMenu.style.display = 'none';
    });
  });

  document.addEventListener('click', (e) => {
    if (!modelBtn.contains(e.target) && !modelMenu.contains(e.target)) {
      modelMenu.style.display = 'none';
    }
  });
}

function lockChatType() {
  chatLocked = true;
  if (modelBtn) modelBtn.style.opacity = '0.6';
}

function unlockChatType() {
  chatLocked = false;
  if (modelBtn) modelBtn.style.opacity = '1';
}

// Lock on first message
const origSend = window.sendMessage;
if (typeof sendMessage === 'function') {
  const _send = sendMessage;
  window.sendMessage = async function() {
    lockChatType();
    return _send.apply(this, arguments);
  };
}
