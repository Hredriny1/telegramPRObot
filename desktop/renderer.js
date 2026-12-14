const $ = id => document.getElementById(id);
const messages = $('messages');
const input = $('chatInput');
const sidebar = $('sidebar');
const modelBtn = $('modelBtn');
const modelPopup = $('modelPopup');
const statusBar = $('statusBar');
const footerModel = $('footerModel');
const levelLabel = $('levelLabel');
const levels = ['low', 'high', 'max'];

let chatType = 'ai';
let chatLevel = 'low';
let locked = false;
let busy = false;

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

function updateLabel() {
  const label = (chatType === 'dev' ? 'Dev AI' : 'AI') + ' · ' + cap(chatLevel);
  modelBtn.textContent = label;
  footerModel.textContent = label;
}

function addMsg(text, user, isError) {
  const row = document.createElement('div');
  row.className = 'msg ' + (user ? 'user' : 'ai');
  const bubble = document.createElement('div');
  bubble.className = 'bubble' + (isError ? ' error' : '');
  bubble.textContent = text;
  row.appendChild(bubble);
  messages.appendChild(row);
  messages.scrollTop = messages.scrollHeight;
}

async function sendMsg() {
  const text = input.value.trim();
  if (!text || busy) return;
  input.value = '';
  addMsg(text, true);
  locked = true;
  busy = true;
  modelBtn.style.opacity = '.6';
  statusBar.style.display = 'block';
  statusBar.textContent = 'Готовлю ответ...';
  try {
    const fn = chatType === 'dev' ? window.api.askDevAI : window.api.askAI;
    const r = await fn(text);
    addMsg(r.ok ? r.text : 'Ошибка: ' + (r.error || 'неизвестно'), false);
  } catch (e) {
    addMsg('Ошибка: ' + e.message, false, true);
  } finally {
    statusBar.style.display = 'none';
    busy = false;
  }
}

$('sidebarToggle').onclick = () => sidebar.classList.toggle('open');
$('settingsBtn').onclick = () => $('settingsOverlay').style.display = 'flex';
$('closeSettings').onclick = () => $('settingsOverlay').style.display = 'none';
$('winClose').onclick = () => window.close();

modelBtn.onclick = () => {
  if (!locked) modelPopup.style.display = modelPopup.style.display === 'none' ? 'block' : 'none';
};

modelPopup.querySelectorAll('.popup-opt').forEach(opt => {
  opt.onclick = () => {
    if (locked) return;
    chatType = opt.dataset.type;
    updateLabel();
    modelPopup.style.display = 'none';
  };
});

$('levelSlider').oninput = e => {
  if (locked) return;
  chatLevel = levels[e.target.value];
  levelLabel.textContent = cap(chatLevel);
  updateLabel();
};

document.onclick = e => {
  if (!modelBtn.contains(e.target) && !modelPopup.contains(e.target)) modelPopup.style.display = 'none';
};

$('sendBtn').onclick = sendMsg;
input.onkeydown = e => { if (e.key === 'Enter') sendMsg(); };

$('newChatBtn').onclick = () => {
  messages.innerHTML = '';
  locked = false;
  modelBtn.style.opacity = '1';
  sidebar.classList.remove('open');
};

updateLabel();
