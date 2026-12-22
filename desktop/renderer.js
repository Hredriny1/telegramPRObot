const messagesEl = document.getElementById('messages');
const chatInput = document.getElementById('chatInput');
const sendBtn = document.getElementById('sendBtn');
const sidebar = document.getElementById('sidebar');
const sidebarToggle = document.getElementById('sidebarToggle');
const settingsBtn = document.getElementById('settingsBtn');
const settingsOverlay = document.getElementById('settingsOverlay');
const closeSettings = document.getElementById('closeSettings');
const modelBtn = document.getElementById('modelBtn');
const modelMenu = document.getElementById('modelMenu');
const footerModel = document.getElementById('footerModel');
const newChatBtn = document.getElementById('newChatBtn');

let chatType = 'ai';
let chatLevel = 'low';
let chatLocked = false;
let messages = [];

const typeNames = { ai: 'AI', dev: 'Dev AI', nvidia: 'NVIDIA AI' };
const levelNames = { low: 'Low', high: 'High', max: 'Max' };

function updateModelLabel() {
  const label = `${typeNames[chatType]} · ${levelNames[chatLevel]}`;
  modelBtn.textContent = label;
  footerModel.textContent = label;
}

sidebarToggle.addEventListener('click', () => sidebar.classList.toggle('open'));
settingsBtn.addEventListener('click', () => settingsOverlay.style.display = 'flex');
closeSettings.addEventListener('click', () => settingsOverlay.style.display = 'none');
settingsOverlay.addEventListener('click', (e) => { if (e.target === settingsOverlay) settingsOverlay.style.display = 'none'; });

modelBtn.addEventListener('click', () => {
  if (chatLocked) return;
  modelMenu.style.display = modelMenu.style.display === 'none' ? 'block' : 'none';
});

modelMenu.querySelectorAll('.model-option').forEach(opt => {
  opt.addEventListener('click', () => {
    if (opt.dataset.type) chatType = opt.dataset.type;
    if (opt.dataset.level) chatLevel = opt.dataset.level;
    updateModelLabel();
    modelMenu.style.display = 'none';
  });
});

function addMessage(text, isUser) {
  const div = document.createElement('div');
  div.className = 'msg ' + (isUser ? 'user' : 'ai');
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = text;
  div.appendChild(bubble);
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  messages.push({ text, isUser });
}

async function sendMessage() {
  const text = chatInput.value.trim();
  if (!text) return;
  chatInput.value = '';
  addMessage(text, true);
  chatLocked = true;
  modelBtn.style.opacity = '0.6';

  try {
    let res;
    if (chatType === 'nvidia') {
      res = await window.api.askNvidia(text);
    } else {
      const endpoint = chatType === 'dev' ? 'askDevAi' : 'askAi';
      res = await window.api[endpoint](text, chatLevel);
    }
    addMessage(res.result || res.error || 'Ошибка', false);
  } catch (e) {
    addMessage('Ошибка: ' + e.message, false);
  }
}

sendBtn.addEventListener('click', sendMessage);
chatInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendMessage(); });

newChatBtn.addEventListener('click', () => {
  messages = [];
  messagesEl.innerHTML = '';
  chatLocked = false;
  modelBtn.style.opacity = '1';
  sidebar.classList.remove('open');
});

document.getElementById('winClose').addEventListener('click', () => window.close());

updateModelLabel();
