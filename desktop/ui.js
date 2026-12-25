const $ = s => document.querySelector(s);
const el = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text ?? ''; if (cls) e.className = cls; return e; };
const svg = d => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const I = { panel: 'M4 4h16v16H4zM9 4v16', plus: 'M12 5v14M5 12h14', up: 'M12 19V5M6 11l6-6 6 6', stop: 'M8 8h8v8H8z', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', retry: 'M20 12a8 8 0 1 1-2.5-5.8M20 3v4h-4', edit: 'M4 20l4-1L19 8l-3-3L5 16z', x: 'M6 6l12 12M18 6 6 18' };

let chats = { nvidia: [], dev: [], console: [] };
try { Object.assign(chats, JSON.parse(localStorage.chats || '{}')); } catch {}
let cur = 'nvidia';
const busy = {};
const save = () => { try { localStorage.chats = JSON.stringify(chats); } catch {} };

function render() {
  $('#title').textContent = { nvidia: 'NVIDIA AI', dev: 'Dev AI', console: 'Console' }[cur] || cur;
  document.querySelectorAll('[data-c]').forEach(b => b.classList.toggle('on', b.dataset.c === cur));
  const log = $('#log');
  log.replaceChildren();
  if (!chats[cur].length) {
    log.append(el('div', cur === 'nvidia' ? 'Добрый вечер' : 'Какую команду выполнить?', 'empty'));
    log.lastChild.id = 'empty';
  } else {
    chats[cur].forEach((m, i) => {
      const d = el('div', m.content, m.role === 'user' ? 'user' : 'ai');
      log.append(d);
      if (m.role !== 'user' && !busy[cur]) {
        const bar = el('div', '', 'acts');
        const add = (icon, title, fn) => { const b = el('button'); b.innerHTML = svg(I[icon]); b.title = title; b.onclick = fn; bar.append(b); };
        add('copy', 'Копировать', () => navigator.clipboard.writeText(m.content));
        if (cur === 'nvidia') add('retry', 'Повторить', () => { chats[cur].length = i; save(); render(); send(); });
        log.append(bar);
      }
    });
  }
  $('#input').placeholder = cur === 'nvidia' ? 'Напишите сообщение...' : 'list bans / ban 123 30m';
  $('#note').textContent = cur === 'nvidia' ? 'NVIDIA может ошибаться' : cur === 'dev' ? 'Команды бота' : 'Console';
  $('#send').innerHTML = busy[cur] ? svg(I.stop) : svg(I.up);
  $('#send').classList.toggle('stop', !!busy[cur]);
  $('#scroll').scrollTop = $('#scroll').scrollHeight;
}

async function send() {
  const text = $('#input').value.trim();
  if (!text || busy[cur]) return;
  $('#input').value = '';
  chats[cur].push({ role: 'user', content: text });
  const reply = { role: 'assistant', content: '' };
  chats[cur].push(reply);
  busy[cur] = reply;
  render();
  try {
    const res = cur === 'nvidia'
      ? await api.ask(cur, chats[cur].filter(m => m.content).map(m => ({ role: m.role, content: m.content })))
      : await api.dev(cur, text);
    reply.content = res.error || res.text || res.result || 'No response';
    if (res.via) reply.via = res.via;
  } catch (e) {
    reply.content = 'Ошибка: ' + e.message;
  }
  delete busy[cur];
  save();
  render();
}

api.onChunk((id, t) => {
  if (id !== cur || !busy[id]) return;
  busy[id].content += t;
  const last = $('#log').querySelector('.ai:last-of-type');
  if (last) last.textContent = busy[id].content;
  $('#scroll').scrollTop = $('#scroll').scrollHeight;
});

$('#hide').onclick = () => document.body.classList.toggle('closed');
$('#new').onclick = () => { if (!busy[cur]) { chats[cur] = []; save(); render(); } };
$('#send').onclick = () => busy[cur] ? api.stop(cur) : send();
$('#input').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
document.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { cur = b.dataset.c; render(); $('#input').focus(); });
render();
