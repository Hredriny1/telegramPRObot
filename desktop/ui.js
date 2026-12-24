const $ = s => document.querySelector(s), all = s => document.querySelectorAll(s);
const el = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text ?? ''; if (cls) e.className = cls; return e; };
let chats = { nvidia: [], dev: [], console: [] };
try { Object.assign(chats, JSON.parse(localStorage.chats)); } catch {}
let cur = 'nvidia', tab = '';
const busy = {};
const save = () => { try { localStorage.chats = JSON.stringify(chats); } catch {} };

function logConsole(text) {
  const line = { role: 'assistant', content: text, via: 'Console' };
  chats.console.push(line);
  if (cur === 'console' && !tab) render();
  save();
}

const icon = d => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const I = { copy: 'M9 9h11v11H9zM5 15H4V4h11v1', retry: 'M20 12a8 8 0 1 1-2.5-5.8M20 3v4h-4', edit: 'M4 20l4-1L19 8l-3-3L5 16z', up: 'M12 19V5M6 11l6-6 6 6', stop: 'M7 7h10v10H7z' };

function inline(node, text) {
  text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/).forEach(t => {
    if (/^`.+`$/.test(t)) node.append(el('code', t.slice(1, -1)));
    else if (/^\*\*.+\*\*$/.test(t)) node.append(el('b', t.slice(2, -2)));
    else node.append(t);
  });
  return node;
}
function fill(node, m) {
  node.textContent = '';
  m.content.split('```').forEach((part, i) => {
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
  if (m.via) node.append(el('small', 'Через ' + m.via));
  node.classList.toggle('wait', busy[cur] === m);
}
function render() {
  $('#title').textContent = cur === 'dev' ? 'Dev AI' : cur === 'console' ? 'Console' : 'AI';
  document.body.classList.toggle('term', cur === 'console');
  all('[data-c]').forEach(b => b.classList.toggle('on', b.dataset.c === cur));
  all('.tab').forEach(b => { b.hidden = cur !== 'dev'; b.classList.toggle('on', b.dataset.t === tab); });
  $('#log').hidden = !!tab; $('#data').hidden = !tab; $('footer').hidden = !!tab;
  $('#log').replaceChildren(...chats[cur].map(m => { const d = el('div', '', m.role === 'user' ? 'user' : 'ai'); fill(d, m); return d; }));
  if (!chats[cur].length) $('#log').append(el('div', cur === 'dev' ? 'Какую команду выполнить?' : cur === 'console' ? 'Консоль' : 'Чем помочь?', ''));
  if (!chats[cur].length) $('#log').lastChild.id = 'empty';
  $('#input').placeholder = cur === 'dev' ? 'list bans / ban id time reason' : cur === 'console' ? 'Команда' : 'Напишите сообщение';
  $('#send').textContent = busy[cur] ? 'Стоп' : '';
  $('#scroll').scrollTop = $('#scroll').scrollHeight;
}
async function send() {
  const id = cur, text = $('#input').value.trim();
  if (!text || busy[id]) return;
  $('#input').value = ''; $('#input').style.height = '';
  chats[id].push({ role: 'user', content: text });
  const history = chats[id].filter(m => !m.failed && m.content).map(({ role, content }) => ({ role, content }));
  const reply = { role: 'assistant', content: '' };
  chats[id].push(reply); busy[id] = reply; render();
  let res;
  try { res = id !== 'nvidia' ? await api.dev(id, text) : await api.ask(id, history); }
  catch (e) { res = { error: e.message }; }
  if (res.error) {
    reply.content = res.error;
    reply.failed = true;
    logConsole(`[ERROR] ${id.toUpperCase()}: ${res.error}`);
  } else {
    reply.content = res.text || 'No response';
  }
  reply.via = res.via;
  delete busy[id]; save(); render();
}
async function openTab(name) {
  tab = name; render();
  if (!name) return;
  const box = $('#data'); box.textContent = 'Загрузка…';
  const res = await api.table(name);
  if (tab !== name) return;
  if (res.error || !res.rows || !res.rows.length) {
    box.textContent = res.error || 'Записей нет';
    if (res.error) logConsole(`[ERROR] TABLE ${name}: ${res.error}`);
    return;
  }
  const t = el('table'), keys = Object.keys(res.rows[0]);
  const row = (vals, tag) => { const tr = el('tr'); vals.forEach(v => tr.append(el(tag, v))); t.append(tr); };
  row(keys, 'th'); res.rows.forEach(r => row(keys.map(k => r[k]), 'td'));
  box.replaceChildren(t);
}
const panel = closed => { document.body.classList.toggle('closed', closed); };
$('#hide').onclick = () => panel(true);
$('#show').onclick = () => panel(!document.body.classList.contains('closed'));
$('#extraBtn').onclick = () => {}; // placeholder, does nothing
all('[data-c]').forEach(b => b.onclick = () => { cur = b.dataset.c; tab = ''; render(); $('#input').focus(); });
all('.tab').forEach(b => b.onclick = () => openTab(b.dataset.t));
$('#new').onclick = () => { if (busy[cur]) return; chats[cur] = []; tab = ''; save(); render(); };
$('#send').onclick = () => send();
$('#input').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } };
$('#input').oninput = e => { e.target.style.height = ''; e.target.style.height = e.target.scrollHeight + 'px'; };
render();
