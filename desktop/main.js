const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'), path = require('path');
const { Agent, setGlobalDispatcher } = require('undici');

setGlobalDispatcher(new Agent({
  connect: { timeout: 30000 },
  headersTimeout: 60000,
  bodyTimeout: 60000
}));

let baked = {};
try { baked = require('./baked-env'); } catch {}
for (const [k, v] of Object.entries(baked)) {
  if (v && !process.env[k]) process.env[k] = String(v);
}

for (const d of [process.env.PORTABLE_EXECUTABLE_DIR, __dirname]) {
  const f = d && path.join(d, '.env');
  if (f && fs.existsSync(f)) for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2]) process.env[m[1]] = m[2];
  }
}

const E = process.env, running = new Map();
const GROQ_URL = 'https://api.groq.com/openai/v1';

async function groqStream(ctl, key, messages, onChunk) {
  const res = await fetch(GROQ_URL + '/chat/completions', {
    method: 'POST', signal: ctl.signal,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: E.GROQ_MODEL || 'openai/gpt-oss-120b', messages, stream: true, max_tokens: 4096 })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  let buf = '', full = ''; const dec = new TextDecoder();
  for await (const part of res.body) {
    buf += dec.decode(part, { stream: true });
    const lines = buf.split('\n'); buf = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:') || line.includes('[DONE]')) continue;
      const t = JSON.parse(line.slice(5)).choices?.[0]?.delta?.content;
      if (t) { full += t; onChunk?.(t); }
    }
  }
  if (!full) throw new Error('пустой ответ');
  return full;
}

ipcMain.handle('ask', async (ev, id, messages) => {
  const ctl = new AbortController(); running.set(id, ctl);
  const errors = [];
  try {
    const chain = [E.GROQ_API_KEY, E.GROQ_API_KEY2].filter(Boolean);
    if (!chain.length) return { error: 'В сборку не вшит GROQ_API_KEY. Добавь секрет в GitHub и пересобери приложение.' };
    for (const key of chain) {
      let got = false;
      const timer = setTimeout(() => ctl.signal.aborted || ctl.abort('timeout'), 60000);
      try {
        await groqStream(ctl, key, messages, t => { got = true; clearTimeout(timer); ev.sender.send('chunk', id, t); });
        return { via: 'Groq' };
      } catch (e) {
        if (ctl.signal.aborted && ctl.signal.reason !== 'timeout') return { via: 'Groq' };
        errors.push(`Groq: ${ctl.signal.aborted ? 'нет ответа 60 с' : e.message}`);
        if (got || ctl.signal.aborted) break;
      } finally { clearTimeout(timer); }
    }
    return { error: errors.join('\n') };
  } finally { running.delete(id); }
});
ipcMain.on('stop', (_e, id) => running.get(id)?.abort('stop'));

ipcMain.handle('dev', async (ev, id, command) => {
  const ctl = new AbortController(); running.set(id, ctl);
  try {
    try {
      const res = await fetch(`${E.BOT_API_URL || 'https://telegramprobot-production.up.railway.app'}/api/command`, {
        method: 'POST', signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(45000)]),
        headers: { 'Content-Type': 'application/json', 'X-App-Token': E.APP_TOKEN || '' },
        body: JSON.stringify({ command })
      });
      const data = await res.json();
      if (res.ok && data && !data.error) return data;
    } catch (e) {
      if (ctl.signal.aborted) return { error: 'Ожидание остановлено. Команда могла уже дойти до бота.' };
    }
    const key = E.GROQ_API_KEY2 || E.GROQ_API_KEY;
    if (!key) return { error: 'Dev AI: в сборку не вшит GROQ_API_KEY2. Добавь секрет в GitHub и пересобери приложение.' };
    const sys = 'Ты — Dev AI внутри десктоп-приложения TelegramPRO. Помогаешь управлять Telegram-ботом: подсказываешь команды (list user_start, list bans и т.п.), диагностируешь ошибки, отвечаешь на вопросы. Пиши кратко и по делу на русском.';
    const timer = setTimeout(() => ctl.signal.aborted || ctl.abort('timeout'), 60000);
    try {
      const text = await groqStream(ctl, key, [
        { role: 'system', content: sys },
        { role: 'user', content: command }
      ]);
      return { text };
    } finally { clearTimeout(timer); }
  } catch (e) {
    if (ctl.signal.aborted && ctl.signal.reason !== 'timeout') return { error: 'Ожидание остановлено.' };
    return { error: `Dev AI: ${e.message}` };
  } finally { running.delete(id); }
});

ipcMain.handle('table', async (_e, table) => {
  if (!['user_start', 'bans'].includes(table)) return { error: 'Неизвестная таблица' };
  if (!E.SUPABASE_URL || !E.SUPABASE_SERVICE_KEY) return { error: 'Supabase не вшит в сборку (нет секретов SUPABASE_URL / SUPABASE_SERVICE_KEY).' };
  try {
    const res = await fetch(`${E.SUPABASE_URL}/rest/v1/${table}?select=*&limit=50`, {
      headers: { apikey: E.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${E.SUPABASE_SERVICE_KEY}` }
    });
    const data = await res.json();
    return res.ok ? { rows: data } : { error: data.message };
  } catch (e) { return { error: e.message }; }
});

app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 1180, height: 780, minWidth: 720, minHeight: 500,
    backgroundColor: '#181818', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  win.loadFile('index.html');
});
app.on('window-all-closed', () => app.quit());
