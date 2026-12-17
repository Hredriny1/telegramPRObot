const $ = (id) => document.getElementById(id);

let currentView = 'chats';
let busy = false;

function showToast(text, type = 'success', ms = 3000) {
  const box = $('toastContainer');
  if (!box) return;
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.textContent = text;
  t.onclick = () => t.remove();
  box.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

function addLog(level, text) {
  const el = $('consoleLog');
  if (!el) return;
  const line = document.createElement('div');
  line.className = `log-line ${level}`;
  const time = new Date().toLocaleTimeString('ru-RU', { hour12: false });
  line.textContent = `[${time}] ${text}`;
  el.appendChild(line);
  el.scrollTop = el.scrollHeight;
}

function setStatus(ok, ping, err) {
  const dot = $('statusDot');
  const title = $('statusTitle');
  const sub = $('statusSub');
  if (!dot || !title || !sub) return;
  dot.className = 'status-dot ' + (ok ? 'ok' : 'err');
  title.textContent = ok ? 'Бот онлайн' : 'Нет связи';
  sub.textContent = ok ? `${ping} мс` : (err || 'ошибка');
}

async function updateConnection() {
  try {
    const res = await window.api.ping();
    setStatus(!!res.connected, res.ping, res.error);
    if (res.connected) addLog('ok', `Подключено (${res.ping} мс)`);
    else addLog('error', `Не подключено: ${res.error || 'unknown'}`);
  } catch (e) {
    setStatus(false, -1, e.message);
    addLog('error', e.message);
  }
}

function switchView(name) {
  currentView = name;
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
  const view = $(`view-${name}`);
  if (view) view.classList.add('active');
  const btn = document.querySelector(`.nav-item[data-view="${name}"]`);
  if (btn) btn.classList.add('active');
  const titles = { chats: 'Чаты', dev: 'Dev AI', console: 'Консоль', settings: 'Настройки' };
  $('viewTitle').textContent = titles[name] || name;
  $('newChatBtn').style.display = name === 'chats' || name === 'dev' ? 'inline-flex' : 'none';
}

function addMsg(containerId, text, isUser, isDev) {
  const box = $(containerId);
  if (!box) return;
  const msg = document.createElement('div');
  msg.className = `msg ${isUser ? 'user' : 'ai'}${isDev && !isUser ? ' dev' : ''}`;
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = text;
  msg.appendChild(bubble);
  box.appendChild(msg);
  box.scrollTop = box.scrollHeight;
}

async function sendChat() {
  if (busy) return;
  const input = $('chatInput');
  const text = (input.value || '').trim();
  if (!text) return;
  input.value = '';
  addMsg('messages', text, true, false);
  busy = true;
  $('sendBtn').disabled = true;
  try {
    const res = await window.api.askAi(text, 'chat');
    if (res.ok) addMsg('messages', res.text, false, false);
    else {
      addMsg('messages', 'Ошибка: ' + (res.error || 'unknown'), false, false);
      showToast(res.error || 'Ошибка AI', 'error');
    }
  } catch (e) {
    addMsg('messages', 'Ошибка: ' + e.message, false, false);
  } finally {
    busy = false;
    $('sendBtn').disabled = false;
  }
}

async function sendDev() {
  if (busy) return;
  const input = $('devInput');
  const text = (input.value || '').trim();
  if (!text) return;
  input.value = '';
  addMsg('devMessages', text, true, true);
  busy = true;
  $('devSendBtn').disabled = true;
  try {
    const res = await window.api.askAi(text, 'dev');
    let reply = res.ok ? res.text : ('Ошибка: ' + (res.error || 'unknown'));
    const m = String(reply).match(/COMMAND:\s*(.+)/i);
    if (m) {
      const cmd = m[1].trim();
      reply = reply.replace(/COMMAND:\s*.+/i, '').trim();
      if (confirm('Выполнить команду?\n' + cmd)) {
        const execRes = await window.api.executeCommand(cmd);
        reply += execRes.ok
          ? `\n\n✅ Выполнено: ${execRes.result}`
          : `\n\n❌ Ошибка: ${execRes.error}`;
        addLog(execRes.ok ? 'ok' : 'error', execRes.ok ? execRes.result : execRes.error);
      } else {
        reply += `\n\n⏸ Команда отменена: ${cmd}`;
      }
    }
    addMsg('devMessages', reply, false, true);
  } catch (e) {
    addMsg('devMessages', 'Ошибка: ' + e.message, false, true);
  } finally {
    busy = false;
    $('devSendBtn').disabled = false;
  }
}

async function sendConsole() {
  const input = $('consoleInput');
  const cmd = (input.value || '').trim();
  if (!cmd) return;
  input.value = '';
  addLog('warn', '> ' + cmd);
  try {
    const res = await window.api.executeCommand(cmd);
    if (res.ok) addLog('ok', String(res.result));
    else addLog('error', String(res.error || 'error'));
  } catch (e) {
    addLog('error', e.message);
  }
}

document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

$('sendBtn').onclick = sendChat;
$('chatInput').onkeydown = (e) => { if (e.key === 'Enter') sendChat(); };
$('devSendBtn').onclick = sendDev;
$('devInput').onkeydown = (e) => { if (e.key === 'Enter') sendDev(); };
$('consoleSendBtn').onclick = sendConsole;
$('consoleInput').onkeydown = (e) => { if (e.key === 'Enter') sendConsole(); };

$('newChatBtn').onclick = () => {
  if (currentView === 'dev') $('devMessages').innerHTML = '';
  else $('messages').innerHTML = '';
};

$('btnRefresh').onclick = () => updateConnection();
$('btnRestart').onclick = async () => {
  addLog('warn', 'Перезапуск...');
  const res = await window.api.executeCommand('restart');
  showToast(res.ok ? 'Команда отправлена' : (res.error || 'Ошибка'), res.ok ? 'success' : 'error');
  setTimeout(updateConnection, 1500);
};

window.api.getVersion().then((v) => {
  const el = $('appVersion');
  if (el) el.textContent = 'v' + v;
}).catch(() => {});

updateConnection();
setInterval(updateConnection, 20000);
