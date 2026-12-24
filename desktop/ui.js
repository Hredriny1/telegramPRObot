const $ = s => document.querySelector(s), all = s => document.querySelectorAll(s);
const el = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text ?? ''; if (cls) e.className = cls; return e; };
let chats = { nvidia: [], dev: [], console: [] };
try { Object.assign(chats, JSON.parse(localStorage.chats)); } catch {}
let cur = 'nvidia', tab = '';
const busy = {};
const started = {};
const save = () => { try { localStorage.chats = JSON.stringify(chats); } catch {} };
const NAMES = { nvidia: 'NVIDIA AI', dev: 'Dev AI', console: 'Console' };
const isBot = id => id !== 'nvidia';

const icon = d => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const I = { up: 'M5 12h11M12 7l5 5-5 5', stop: 'M7 7h10v10H7z' };

function inline(node, text) {
  text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/).forEach(t => {
    if (/^`.+`$/.test(t)) node.append(el('code', t.slice(1, -1)));
    else if (/^\*\*.+\*\*$/.test(t)) node.append(el('b', t.slice(2, -2)));
    else node.append(t);
  });
  return node;
}
function markdown(node, text) {
  text.split('```').forEach((part, i) => {
    if (i % 2) return node.append(el('pre', part.replace(/^[\w+-]*\n/, '')));
    let list, p;
    for (const line of part.split('\n')) {
      const li = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)/), h = line.match(/^#{1,4}\s+(.*)/);
      if (li) { if (!list) node.append(list = el(/^\s*\d/.test(line) ? 'ol' : 'ul')); list.append(inline(el('li'), li[1])); p = null; continue; }
      list = null;
      if (h) { node.append(inline(el('h4'), h[1])); p = null; }
      else if (!line.trim()) p = null;
      else { if (p) p.append('\n'); else node.append(p = el('p')); inline(p, line); }
    }
  });
}
function fill(node, m, cmd) {
  node.textContent = '';
  const waiting = busy[cur] === m;
  node.className = 'msg ai' + (cmd != null ? ' tool' : '') + (m.failed ? ' err' : '') + (waiting ? ' wait' : '');
  if (cmd != null) {
    const call = el('div', '', 'call');
    call.append(el('b', cur === 'console' ? 'Bash' : 'Bot'), el('span', '('), cmd, el('span', ')'));
    node.append(call);
    const out = el('div', '', 'out');
    out.append(el('div', waiting ? 'Выполняется…' : m.content || 'No response'));
    node.append(out);
    return;
  }
  if (!m.content && waiting) return;
  markdown(node, m.content);
  if (m.via === 'Groq') node.append(el('small', 'Ответ через Groq'));
}

function actions(m, i) {
  const bar = el('div', '', 'acts');
  const add = (label, title, fn) => { const b = el('button', label); b.title = title; b.onclick = () => fn(b); bar.append(b); };
  add('copy', 'Копировать', b => navigator.clipboard.writeText(m.content).then(() => { b.textContent = 'copied ✓'; setTimeout(() => b.textContent = 'copy', 1200); }));
  if (cur === 'nvidia' && !busy[cur]) {
    const at = m.role === 'user' ? i : i - 1;
    const rewind = () => { const text = chats[cur][at].content; chats[cur].length = at; $('#input').value = text; save(); render(); grow(); };
    add('retry', 'Повторить', () => { rewind(); send(); });
    if (m.role === 'user') add('edit', 'Изменить', () => { rewind(); $('#input').focus(); });
  }
  return bar;
}

function welcome() {
  const box = el('div', '', 'welcome');
  box.append(el('b', 'Добро пожаловать в TelegramPRO!'));
  box.append(el('div', '/help — список команд, ? — горячие клавиши', 'd'));
  box.append(el('div', `cwd: ~/telegrampro/${cur}`, 'd'));
  const tips = el('div', '', 'tips');
  tips.append(el('div', 'С чего начать:'));
  const lines = isBot(cur)
    ? ['Введите команду бота, например <em>list bans</em>', 'Таблицы — <em>/users</em> и <em>/bans</em>', 'Результат команды показывается под ⎿']
    : ['Задайте вопрос или опишите задачу', 'Нажмите <em>Esc</em>, чтобы прервать ответ', '<em>/clear</em> — начать разговор заново'];
  lines.forEach((t, n) => { const d = el('div'); d.innerHTML = `${n + 1}. ${t}`; tips.append(d); });
  return [box, tips];
}

const VERBS = ['Думаю', 'Размышляю', 'Обдумываю', 'Колдую', 'Соображаю', 'Вычисляю', 'Сочиняю', 'Анализирую', 'Прикидываю'];
const FRAMES = ['·', '✢', '✳', '✶', '✻', '✽', '✻', '✶', '✳', '✢'];
let frame = 0, verb = VERBS[0], ticker;
function spinner() {
  const s = $('#spin'); if (!s || !busy[cur]) return;
  const sec = Math.floor((Date.now() - started[cur]) / 1000);
  const tokens = Math.round((busy[cur].content || '').length / 4);
  s.innerHTML = '';
  s.append(`${FRAMES[frame % FRAMES.length]} ${verb}… `);
  const meta = el('span', `(${sec}s${tokens ? ` · ↓ ${tokens} tokens` : ''} · `);
  const k = el('span', 'esc', 'k'); k.onclick = () => api.stop(cur);
  meta.append(k, ' чтобы прервать)');
  s.append(meta);
}
function startTicker() {
  if (ticker) return;
  ticker = setInterval(() => {
    if (!Object.keys(busy).length) { clearInterval(ticker); ticker = null; return; }
    frame++; if (frame % 30 === 0) verb = VERBS[Math.floor(Math.random() * VERBS.length)];
    spinner();
  }, 120);
}

function render() {
  document.title = `TelegramPRO — ${NAMES[cur]}`;
  document.body.classList.toggle('busy', !!busy[cur]);
  all('[data-c]').forEach(b => { b.classList.toggle('on', b.dataset.c === cur); b.classList.toggle('busy', !!busy[b.dataset.c]); });
  $('#views').hidden = cur !== 'dev';
  all('.tab').forEach(b => b.classList.toggle('on', b.dataset.t === tab));
  $('#log').hidden = !!tab; $('#data').hidden = !tab; $('footer').hidden = !!tab;

  const items = [...welcome()];
  const list = chats[cur];
  list.forEach((m, i) => {
    if (m.role === 'user') {
      if (isBot(cur) && list[i + 1]?.role === 'assistant') return;
      const d = el('div', '', 'msg user'); d.append(el('span', m.content));
      if (!busy[cur]) d.append(actions(m, i));
      items.push(d);
    } else {
      const d = el('div');
      const cmd = isBot(cur) ? (list[i - 1]?.role === 'user' ? list[i - 1].content : '') : null;
      fill(d, m, cmd);
      if (busy[cur] !== m) d.append(actions(m, i));
      items.push(d);
    }
  });
  if (busy[cur]) { const s = el('div'); s.id = 'spin'; items.push(s); }
  $('#log').replaceChildren(...items);
  spinner();

  $('#model').textContent = isBot(cur) ? `${NAMES[cur]} · команды бота` : 'NVIDIA AI · nemotron';
  $('#note-text').textContent = cur === 'nvidia' ? '? горячие клавиши · NVIDIA может ошибаться' : cur === 'dev' ? '? горячие клавиши · это разработчик, без ошибок' : '? горячие клавиши · ИИ может ошибаться';
  $('#input').placeholder = isBot(cur) ? 'Попробуйте "list bans"' : 'Попробуйте "объясни, как работает этот бот"';
  $('#send').innerHTML = busy[cur] ? icon(I.stop) + ' esc' : '↵';
  $('#send').title = busy[cur] ? 'Остановить ответ (Esc)' : 'Отправить (Enter)';
  $('#send').classList.toggle('stop', !!busy[cur]);
  $('#scroll').scrollTop = $('#scroll').scrollHeight;
}

async function send() {
  const id = cur, text = $('#input').value.trim();
  if (!text || busy[id]) return;
  if (slash(text)) return;
  $('#input').value = ''; grow(); closeMenu();
  chats[id].push({ role: 'user', content: text });
  const history = chats[id].filter(m => !m.failed && m.content).map(({ role, content }) => ({ role, content }));
  const reply = { role: 'assistant', content: '' };
  chats[id].push(reply); busy[id] = reply; started[id] = Date.now();
  verb = VERBS[Math.floor(Math.random() * VERBS.length)];
  render(); startTicker();
  let res;
  try { res = isBot(id) ? await api.dev(id, text) : await api.ask(id, history); }
  catch (e) { res = { error: e.message }; }
  if (isBot(id)) { reply.content = res.error || res.text || 'No response'; if (res.error) reply.failed = true; }
  else if (res.error) { reply.content += (reply.content ? '\n\n' : '') + res.error; reply.failed = true; }
  reply.via = res.via;
  delete busy[id]; delete started[id]; save(); render();
}
api.onChunk((id, t) => {
  if (!busy[id]) return;
  busy[id].content += t;
  if (id !== cur || tab) return;
  const s = $('#scroll'), bottom = s.scrollHeight - s.scrollTop - s.clientHeight < 80;
  const spin = $('#spin'), node = spin?.previousSibling;
  if (node) fill(node, busy[id], isBot(id) ? '' : null);
  spinner();
  if (bottom) s.scrollTop = s.scrollHeight;
});

async function openTab(name) {
  tab = name; render();
  if (!name) return $('#input').focus();
  const box = $('#data');
  const head = el('div', '', 'head'); head.append(el('b', 'Read'), el('span', '('), name, el('span', ')'));
  const body = el('div', '', 'body'), wrap = el('div', 'Загрузка…', 'wrap'); body.append(wrap);
  box.replaceChildren(head, body);
  const res = await api.table(name);
  if (tab !== name) return;
  if (res.error || !res.rows.length) { wrap.textContent = res.error || 'Записей нет'; return; }
  const t = el('table'), keys = Object.keys(res.rows[0]);
  const row = (vals, tag) => { const tr = el('tr'); vals.forEach(v => { const c = el(tag, v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : v); c.title = c.textContent; tr.append(c); }); t.append(tr); };
  row(keys, 'th'); res.rows.forEach(r => row(keys.map(k => r[k]), 'td'));
  wrap.replaceChildren(t);
  box.append(el('div', `${res.rows.length} строк · Esc — вернуться к чату`, 'hint'));
}

const switchTo = id => { cur = id; tab = ''; render(); $('#input').focus(); };
const clear = () => { if (busy[cur]) return; chats[cur] = []; tab = ''; save(); render(); };
const COMMANDS = [
  ['/clear', 'Очистить историю этой сессии', clear],
  ['/help', 'Показать список команд', () => openMenu('/', true)],
  ['/nvidia', 'Перейти в NVIDIA AI', () => switchTo('nvidia')],
  ['/dev', 'Перейти в Dev AI', () => switchTo('dev')],
  ['/console', 'Перейти в Console', () => switchTo('console')],
  ['/users', 'Таблица пользователей', () => { cur = 'dev'; openTab('user_start'); }],
  ['/bans', 'Таблица банов', () => { cur = 'dev'; openTab('bans'); }],
  ['/copy', 'Скопировать последний ответ', () => { const m = [...chats[cur]].reverse().find(m => m.role === 'assistant' && m.content); if (m) navigator.clipboard.writeText(m.content); }]
];
function slash(text) {
  const c = COMMANDS.find(c => c[0] === text.toLowerCase());
  if (!c) return false;
  $('#input').value = ''; grow(); closeMenu(); c[2]();
  return true;
}
let menuItems = [], menuAt = 0;
function openMenu(q, force) {
  $('#keys').hidden = true;
  menuItems = COMMANDS.filter(c => force || c[0].startsWith(q.toLowerCase()));
  if (!menuItems.length) return closeMenu();
  menuAt = Math.min(menuAt, menuItems.length - 1);
  $('#menu').replaceChildren(...menuItems.map((c, n) => {
    const d = el('div', '', n === menuAt ? 'on' : ''); d.append(el('b', c[0]), c[1]);
    d.onmousedown = e => { e.preventDefault(); $('#input').value = c[0]; send(); };
    return d;
  }));
  $('#menu').hidden = false;
}
function closeMenu() { $('#menu').hidden = true; menuItems = []; menuAt = 0; }
function toggleKeys() {
  const k = $('#keys');
  if (!k.childElementCount) [['/', 'команды'], ['Enter', 'отправить'], ['Shift+Enter', 'новая строка'], ['Esc', 'прервать ответ'], ['↑ / ↓', 'история ввода'], ['Ctrl+B', 'скрыть вкладки'], ['Ctrl+1…3', 'сменить сессию'], ['Ctrl+L', 'очистить сессию'], ['Tab', 'дополнить команду']]
    .forEach(([a, b]) => { const d = el('div'); d.innerHTML = `<em>${a}</em> ${b}`; k.append(d); });
  k.hidden = !k.hidden;
}
function grow() { const t = $('#input'); t.style.height = ''; t.style.height = t.scrollHeight + 'px'; }
let hist = -1;
$('#input').onkeydown = e => {
  const t = e.target;
  if (!$('#menu').hidden && menuItems.length) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); menuAt = (menuAt + (e.key === 'ArrowDown' ? 1 : -1) + menuItems.length) % menuItems.length; return openMenu(t.value, t.value === '/help'); }
    if (e.key === 'Tab') { e.preventDefault(); t.value = menuItems[menuAt][0]; return openMenu(t.value); }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); t.value = menuItems[menuAt][0]; return send(); }
    if (e.key === 'Escape') { e.preventDefault(); return closeMenu(); }
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); hist = -1; return send(); }
  if (e.key === '?' && !t.value) { e.preventDefault(); return toggleKeys(); }
  if ((e.key === 'ArrowUp' && !t.value.slice(0, t.selectionStart).includes('\n')) || (e.key === 'ArrowDown' && hist >= 0 && !t.value.slice(t.selectionEnd).includes('\n'))) {
    const mine = chats[cur].filter(m => m.role === 'user').map(m => m.content).reverse();
    if (!mine.length || (e.key === 'ArrowUp' && hist >= mine.length - 1 && t.value)) return;
    e.preventDefault();
    hist = e.key === 'ArrowUp' ? Math.min(hist + 1, mine.length - 1) : hist - 1;
    t.value = hist < 0 ? '' : mine[hist]; grow();
  }
};
$('#input').oninput = e => {
  grow(); $('#keys').hidden = true;
  const v = e.target.value;
  if (/^\/\S*$/.test(v)) openMenu(v); else closeMenu();
};

all('[data-c]').forEach(b => b.onclick = () => switchTo(b.dataset.c));
all('.tab').forEach(b => b.onclick = () => openTab(b.dataset.t));
$('#new').onclick = clear;
$('#send').onclick = () => busy[cur] ? api.stop(cur) : send();
$('#scroll').onmouseup = () => { if (!getSelection().toString() && !tab) $('#input').focus(); };
addEventListener('keydown', e => {
  if (e.ctrlKey && e.code === 'KeyB') { e.preventDefault(); document.body.classList.toggle('closed'); }
  if (e.ctrlKey && e.code === 'KeyL') { e.preventDefault(); clear(); }
  if (e.ctrlKey && /^Digit[123]$/.test(e.code)) { e.preventDefault(); switchTo(['nvidia', 'dev', 'console'][e.code.slice(-1) - 1]); }
  if (e.key === 'Escape') { if (busy[cur]) api.stop(cur); else if (tab) openTab(''); else $('#keys').hidden = true; }
});
render();
$('#input').focus();
