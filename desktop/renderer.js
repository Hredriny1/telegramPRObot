const $ = id => document.getElementById(id);

// Window controls
$('minBtn').onclick = () => window.api.minimize();
$('maxBtn').onclick = () => window.api.maximize();
$('closeBtn').onclick = () => window.api.close();

// Navigation
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
    $(btn.dataset.view + 'View').classList.remove('hidden');
  };
});

// Status check
async function checkStatus() {
  const res = await window.api.request('/health');
  const ok = res.status === 'ok';
  $('statusDot').className = 'dot ' + (ok ? 'ok' : 'err');
  $('statusText').textContent = ok ? 'Подключено' : 'Нет связи';
  $('botStatus').textContent = ok ? 'Онлайн' : 'Офлайн';
}
$('checkBtn').onclick = checkStatus;
checkStatus();
setInterval(checkStatus, 30000);

// Chat
function addMsg(text, isUser) {
  const div = document.createElement('div');
  div.className = 'msg ' + (isUser ? 'user' : 'ai');
  div.textContent = text;
  $('messages').appendChild(div);
  $('messages').scrollTop = $('messages').scrollHeight;
}

async function sendMsg() {
  const input = $('chatInput');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  addMsg(text, true);
  
  const res = await window.api.request('/ai', { message: text });
  addMsg(res.reply || res.error || 'Нет ответа', false);
}

$('sendBtn').onclick = sendMsg;
$('chatInput').onkeydown = e => { if (e.key === 'Enter') sendMsg(); };

addMsg('Привет! Напиши сообщение.', false);
