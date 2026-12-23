const $ = s => document.querySelector(s), all = s => document.querySelectorAll(s);
const el = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text ?? ''; if (cls) e.className = cls; return e; };
let chats = { nvidia: [], dev: [] };
try { chats = JSON.parse(localStorage.chats); } catch {}
let cur = 'nvidia', tab = '';
const busy = {};
const save = () => { try { localStorage.chats = JSON.stringify(chats); } catch {} };

function fill(node, m) {
  node.textContent = '';
  m.content.split('```').forEach((part, i) =>
    node.append(i % 2 ? el('pre', part.replace(/^[\w+-]*\n/, '')) : document.createTextNode(part)));
  if (m.via) node.append(el('small', 'Через ' + m.via));
  node.classList.toggle('wait', busy[cur] === m);
}
function render() {
  $('#title').textContent = cur === 'dev' ? 'Dev AI' : 'AI';
  all('[data-c]').forEach(b => b.classList.toggle('on', b.dataset.c === cur));
  all('.tab').forEach(b => { b.hidden = cur !== 'dev'; b.classList.toggle('on', b.dataset.t === tab); });
  $('#log').hidden = !!tab; $('#data').hidden = !tab; $('footer').hidden = !!tab;
  $('#log').replaceChildren(...chats[cur].map(m => { const d = el('div', '', m.role === 'user' ? 'user' : 'ai'); fill(d, m); return d; }));
  if (!chats[cur].length) $('#log').append(el('div', cur === 'dev' ? 'Какую команду выполнить?' : 'Чем помочь?', ''));
  if (!chats[cur].length) $('#log').lastChild.id = 'empty';
  $('#input').placeholder = cur === 'dev' ? 'list bans / ban id time reason' : 'Напишите сообщение';
  $('#send').textContent = busy[cur] ? 'Стоп' : 'Отправить';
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
  try { res = id === 'dev' ? await api.dev(text) : await api.ask(id, history); }
  catch (e) { res = { error: e.message }; }
  if (res.error) { reply.content = res.error; reply.failed = true; }
  else { reply.content = res.text || 'No response'; }
  reply.via = res.via;
  delete busy[id]; save(); render();
}
async function openTab(name) {
  tab = name; render();
  if (!name) return;
  const box = $('#data'); box.textContent = 'Загрузка…';
  const res = await api.table(name);
  if (tab !== name) return;
  if (res.error || !res.rows.length) { box.textContent = res.error || 'Записей нет'; return; }
  const t = el('table'), keys = Object.keys(res.rows[0]);
  const row = (vals, tag) => { const tr = el('tr'); vals.forEach(v => tr.append(el(tag, v))); t.append(tr); };
  row(keys, 'th'); res.rows.forEach(r => row(keys.map(k => r[k]), 'td'));
  box.replaceChildren(t);
}
const panel = closed => { document.body.classList.toggle('closed', closed); $('#show').hidden = !closed; };
$('#hide').onclick = () => panel(true);
$('#show').onclick = () => panel(false);
all('[data-c]').forEach(b => b.onclick = () => { cur = b.dataset.c; tab = ''; render(); $('#input').focus(); });
all('.tab').forEach(b => b.onclick = () => openTab(b.dataset.t));
$('#new').onclick = () => { if (busy[cur]) return; chats[cur] = []; tab = ''; save(); render(); };
$('#send').onclick = () => send();
$('#input').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } };
$('#input').oninput = e => { e.target.style.height = ''; e.target.style.height = e.target.scrollHeight + 'px'; };
render();
