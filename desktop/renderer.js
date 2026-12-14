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
    if (chatLocked) return;
    if (opt.dataset.type) chatType = opt.dataset.type;
    if (opt.dataset.level) chatLevel = opt.dataset.level;
    updateModelLabel();
    modelMenu.style.display = 'none';
  });
});

document.addEventListener('click', (e) => {
  if (!modelBtn.contains(e.target) && !modelMenu.contains(e.target)) modelMenu.style.display = 'none';
});

function updateModelLabel() {
  const label = (chatType === 'dev' ? 'Dev AI' : 'AI') + ' · ' + chatLevel.charAt(0).toUpperCase() + chatLevel.slice(1);
  modelBtn.textContent = label;
  footerModel.textContent = label;
}

function addMessage(text, isUser) {
  const div = document.createElement('div');
  div.className = 'msg ' + (isUser ? 'user' : 'ai');
  div.innerHTML = '<div class="bubble">' + escapeHtml(text) + '</div>';
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  messages.push({ text, isUser });
  saveChat();
}

function escapeHtml(s) {
  return s.replace(/&/g, '&').replace(/</g, '<').replace(/>/g, '>');
}

async function sendMessage() {
  const text = chatInput.value.trim();
  if (!text) return;
  chatInput.value = '';
  addMessage(text, true);
  chatLocked = true;
  modelBtn.style.opacity = '0.6';

  try {
    const endpoint = chatType === 'dev' ? 'ask-dev-ai' : 'ask-ai';
    const res = await window.api[endpoint](text, chatLevel);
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

const levelSlider = document.getElementById('levelSlider');
const levels = ['low', 'high', 'max'];
if (levelSlider) {
  levelSlider.addEventListener('input', () => {
    if (chatLocked) return;
    chatLevel = levels[levelSlider.value];
    updateModelLabel();
  });
}

// Chat saving (1 hour TTL)
const CHAT_TTL = 60 * 60 * 1000;
function saveChat() {
  const data = { messages, chatType, chatLevel, savedAt: Date.now() };
  localStorage.setItem('chat_data', JSON.stringify(data));
}
function loadChat() {
  try {
    const data = JSON.parse(localStorage.getItem('chat_data') || '{}');
    if (data.savedAt && Date.now() - data.savedAt < CHAT_TTL) {
      messages = data.messages || [];
      chatType = data.chatType || 'ai';
      chatLevel = data.chatLevel || 'low';
      messages.forEach(m => addMessage(m.text, m.isUser, true));
      updateModelLabel();
      if (messages.length) { chatLocked = true; modelBtn.style.opacity = '0.6'; }
    }
  } catch(e) {}
}
loadChat();
