const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'), path = require('path');
// .env: рядом с portable exe или в папке приложения
for (const d of [process.env.PORTABLE_EXECUTABLE_DIR, __dirname]) {
  const f = d && path.join(d, '.env');
  if (f && fs.existsSync(f)) for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2]) process.env[m[1]] ??= m[2];
  }
}
const E = process.env, running = new Map();

// Обычный чат — Groq (GROQ_API_KEY)
// Dev AI — либо через бота, либо прямой Groq (GROQ_API_KEY_DEV)
const groqChat = (key, model) => key ? [['Groq', 'https://api.groq.com/openai/v1', key, model || 'openai/gpt-oss-120b']] : [];

ipcMain.handle('ask', async (ev, id, messages) => {
  const ctl = new AbortController(); running.set(id, ctl);
  const providers = groqChat(E.GROQ_API_KEY, E.GROQ_MODEL);
  const errors = [];
  try {
    for (const [name, url, key, model] of providers) {
      let got = false;
      const timer = setTimeout(() => ctl.signal.aborted || ctl.abort('timeout'), 60000);
      try {
        const res = await fetch(url + '/chat/completions', {
          method: 'POST', signal: ctl.signal,
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, messages, stream: true, max_tokens: 4096 })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
        let buf = ''; const dec = new TextDecoder();
        for await (const part of res.body) {
          buf += dec.decode(part, { stream: true });
          const lines = buf.split('\n'); buf = lines.pop();
          for (const line of lines) {
            if (!line.startsWith('data:') || line.includes('[DONE]')) continue;
            const t = JSON.parse(line.slice(5)).choices?.[0]?.delta?.content;
            if (t) { got = true; clearTimeout(timer); ev.sender.send('chunk', id, t); }
          }
        }
        if (!got) throw new Error('пустой ответ');
        return { via: name };
      } catch (e) {
        if (ctl.signal.aborted && ctl.signal.reason !== 'timeout') return { via: name };
        errors.push(`${name}: ${ctl.signal.aborted ? 'нет ответа 60 с' : e.message}`);
        if (got || ctl.signal.aborted) break;
      } finally { clearTimeout(timer); }
    }
    return { error: errors.join('\n') || 'Добавьте GROQ_API_KEY в файл .env и перезапустите.' };
  } finally { running.delete(id); }
});
ipcMain.on('stop', (_e, id) => running.get(id)?.abort('stop'));

// Dev AI: попытка прямого Groq (GROQ_API_KEY_DEV), иначе через бота
ipcMain.handle('dev', async (ev, command) => {
  if (E.GROQ_API_KEY_DEV) {
    // Прямой вызов Groq для Dev AI
    const messages = [{ role: 'user', content: command }];
    const ctl = new AbortController();
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST', signal: ctl.signal,
        headers: { Authorization: `Bearer ${E.GROQ_API_KEY_DEV}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: E.GROQ_MODEL_DEV || 'openai/gpt-oss-120b', messages, stream: false, max_tokens: 2048 })
      });
      const data = await res.json();
      const text = data.choices?.[0]?.message?.content;
      if (text) return { text, via: 'Groq Dev' };
      return { error: 'Groq Dev: пустой ответ' };
    } catch (e) {
      return { error: 'Groq Dev: ' + e.message };
    }
  }
  // fallback к боту
  try {
    const res = await fetch(`${E.BOT_API_URL || 'https://telegramprobot-production.up.railway.app'}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-App-Token': E.APP_TOKEN || '' },
      body: JSON.stringify({ command })
    });
    return await res.json();
  } catch (e) { return { error: e.message }; }
});

ipcMain.handle('table', async (_e, table) => {
  if (!['user_start', 'bans'].includes(table)) return { error: 'Неизвестная таблица' };
  if (!E.SUPABASE_URL || !E.SUPABASE_SERVICE_KEY) return { error: 'Supabase не настроен в .env' };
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
    backgroundColor: '#262624', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  win.loadFile('index.html');
});
app.on('window-all-closed', () => app.quit());
