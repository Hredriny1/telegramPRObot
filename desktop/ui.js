const $ = s => document.querySelector(s), all = s => document.querySelectorAll(s);
const el = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text ?? ''; if (cls) e.className = cls; return e; };
let chats = { nvidia: [], dev: [], console: [] };
try { Object.assign(chats, JSON.parse(localStorage.chats)); } catch {}
let cur = 'nvidia', tab = '';
const busy = {}; // chat -> ответ, который ещё пишется
const save = () => { try { localStorage.chats = JSON.stringify(chats); } catch {} };

const icon = d => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const I = { copy: 'M9 9h11v11H9zM5 15H4V4h11v1', retry: 'M20 12a8 8 0 1 1-2.5-5.8M20 3v4h-4', edit: 'M4 20l4-1L19 8l-3-3L5 16z', up: 'M12 19V5M6 11l6-6 6 6', stop: 'M7 7h10v10H7z' };
const iconAcc = d => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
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
  if (m.via === 'Groq') node.append(el('small', 'Ответ через Groq'));
  node.classList.toggle('wait', busy[cur] === m);
}
function actions(m, i) {
  const bar = el('div', '', 'acts' + (m.role === 'user' ? ' u' : ''));
  const add = (name, title, fn) => { const b = el('button'); b.title = title; b.innerHTML = icon(I[name]); b.onclick = () => fn(b); bar.append(b); };
  add('copy', 'Копировать', b => navigator.clipboard.writeText(m.content).then(() => { b.textContent = 'Скопировано'; setTimeout(() => b.innerHTML = icon(I.copy), 1200); }));
  // повтор и правка только для NVIDIA AI: команды боту повторно не отправляем
  if (cur === 'nvidia' && !busy[cur]) {
    const at = m.role === 'user' ? i : i - 1;
    const rewind = () => { const text = chats[cur][at].content; chats[cur].length = at; $('#input').value = text; save(); render(); };
    add('retry', 'Повторить', () => { rewind(); send(); });
    if (m.role === 'user') add('edit', 'Изменить', () => { rewind(); $('#input').focus(); });
  }
  return bar;
}
function render() {
  $('#title').textContent = { nvidia: 'NVIDIA AI', dev: 'Dev AI', console: 'Console' }[cur];
  document.body.classList.toggle('empty', !chats[cur].length && !tab);
  all('[data-c]').forEach(b => b.classList.toggle('on', b.dataset.c === cur));
  all('.tab').forEach(b => { b.hidden = cur !== 'dev'; b.classList.toggle('on', b.dataset.t === tab); });
  $('#log').hidden = !!tab; $('#data').hidden = !tab; $('footer').hidden = !!tab;
  $('#log').replaceChildren(...chats[cur].flatMap((m, i) => {
    const d = el('div', '', m.role === 'user' ? 'user' : 'ai');
    if (m.role === 'user') d.textContent = m.content; else fill(d, m);
    return busy[cur] === m ? [d] : [d, actions(m, i)];
  }));
  $('#model').textContent = cur !== 'nvidia' ? 'Команды бота' : 'NVIDIA AI';
  // подпись под полем ввода зависит от чата
  $('#note-text').textContent = cur === 'nvidia' ? 'NVIDIA может ошибаться' : cur === 'dev' ? 'Это разработчик, без ошибок' : 'ИИ может ошибаться';
  if (!chats[cur].length) $('#log').append(el('div', cur !== 'nvidia' ? 'Какую команду выполнить?' : 'Добрый вечер, как дела?', '') );
  if (!chats[cur].length) $('#log').lastChild.id = 'empty';
  $('#input').placeholder = cur !== 'nvidia' ? 'list bans' : 'Напишите сообщение';
  $('#send').innerHTML = icon(busy[cur] ? I.stop : I.up);
  $('#send').title = busy[cur] ? 'Остановить ответ (Esc)' : 'Отправить сообщение (Enter)';
  $('#send').setAttribute('aria-label', busy[cur] ? 'Остановить ответ' : 'Отправить сообщение');
  $('#send').dataset.key = busy[cur] ? 'Esc' : 'Enter';
  $('#send').classList.toggle('stop', !!busy[cur]);
  toggleSend();
  $('#scroll').scrollTop = $('#scroll').scrollHeight;
}
const toggleSend = () => { $('#send').classList.toggle('idle', !busy[cur] && !$('#input').value.trim()); };
async function send() {
  const id = cur, text = $('#input').value.trim();
  if (!text || busy[id]) return;
  $('#input').value = ''; $('#input').style.height = '';
  chats[id].push({ role: 'user', content: text });
  const history = chats[id].filter(m => !m.failed && m.content).map(({ role, content }) => ({ role, content }));
  const reply = { role: 'assistant', content: '' };
  chats[id].push(reply); busy[id] = reply; render();
  $('#scroll').scrollTop = $('#scroll').scrollHeight;
  let res;
  try { res = id !== 'nvidia' ? await api.dev(id, text) : await api.ask(id, history); }
  catch (e) { res = { error: e.message }; }
  if (id !== 'nvidia') reply.content = res.error || res.text || 'No response';
  else if (res.error) { reply.content += (reply.content ? '\n\n' : '') + res.error; reply.failed = true; }
  reply.via = res.via;
  delete busy[id]; save(); render();
}
api.onChunk((id, t) => {
  if (!busy[id]) return;
  busy[id].content += t;
  if (id !== cur || tab) return;
  const s = $('#scroll'), bottom = s.scrollHeight - s.scrollTop - s.clientHeight < 80;
  fill($('#log').lastChild, busy[id]);
  if (bottom) s.scrollTop = s.scrollHeight;
});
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
const panel = closed => document.body.classList.toggle('closed', closed);
$('#hide').onclick = () => panel(!document.body.classList.contains('closed'));
all('[data-c]').forEach(b => b.onclick = () => { cur = b.dataset.c; tab = ''; render(); $('#input').focus(); });
all('.tab').forEach(b => b.onclick = () => openTab(b.dataset.t));
$('#new').onclick = () => { if (busy[cur]) return; chats[cur] = []; tab = ''; save(); render(); };
$('#send').onclick = () => busy[cur] ? api.stop(cur) : send();
$('#input').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } };
$('#input').oninput = e => { toggleSend(); e.target.style.height = ''; e.target.style.height = e.target.scrollHeight + 'px'; };
render();
$('#search').onclick = () => { const f = $('#find'); f.hidden = !f.hidden; f.value = ''; f.oninput(); f.focus(); };
$('#find').oninput = () => all('[data-c]').forEach(b => b.hidden = !b.textContent.toLowerCase().includes($('#find').value.toLowerCase()));
addEventListener('keydown', e => { if (e.ctrlKey && e.code === 'KeyB') { e.preventDefault(); panel(!document.body.classList.contains('closed')); } });
addEventListener('keydown', e => { if (e.key === 'Escape' && busy[cur]) api.stop(cur); });
