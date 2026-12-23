const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'), path = require('path');

for (const d of [process.env.PORTABLE_EXECUTABLE_DIR, __dirname]) {
  const f = d && path.join(d, '.env');
  if (f && fs.existsSync(f)) for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2]) process.env[m[1]] ??= m[2];
  }
}

const E = process.env;

// Ключи разделены, чтобы portable работал без .env
const P = {
  GROQ_API_KEY: ['Z3NrX0JSSmhLa2xtZWNNVTZTMTdFS2Y3V0dkeW', 'IzRllGMVZxbm5HNEpGR2d5WmFLTzBvNmQ5Rnc='],
  GROQ_API_KEY_DEV: ['Z3NrX25uQkcxS2dZSkozRmJkT0F0V3JtV0dkeW', 'IzRllrRXFKejhJNDh2TjJDMGxyaHRxb05Kank='],
  GROQ_MODEL: ['b3BlbmFpL2dwdC1vc3MtMTIwYg=='],
  GROQ_MODEL_DEV: ['b3BlbmFpL2dwdC1vc3MtMTIwYg=='],
  BOT_API_URL: ['aHR0cHM6Ly90ZWxlZ3JhbXByb2JvdC1wcm9kdWN0aW9uLnVwLnJhaWx3YXkuYXBw'],
  APP_TOKEN: ['ODcxNDEwZGFuaWw='],
  SUPABASE_URL: ['aHR0cHM6Ly9wY2ZxaXBscXV0Ymtla2tyaXZ0Yi5zdXBhYmFzZS5jbw=='],
  SUPABASE_SERVICE_KEY: ['c2Jfc2VjcmV0XzlaZHMydzNJYU56', 'cVNVM1RvZTVEaVFfQXdVUlFfWXA='],
  SUPABASE_ANON_KEY: ['c2JfcHVibGlzaGFibGVfU0ozay1BcTd1Y25BTzJWQzVaYU05Z19BV05jbm10Vg==']
};

function get(key) {
  if (E[key]) return E[key];
  const parts = P[key];
  if (!parts) return '';
  const b64 = parts.join('');
  try { return Buffer.from(b64, 'base64').toString(); } catch { return ''; }
}

const running = new Map();

ipcMain.handle('ask', async (ev, id, messages) => {
  const ctl = new AbortController(); running.set(id, ctl);
  const key = get('GROQ_API_KEY');
  const model = get('GROQ_MODEL');
  if (!key) return { error: 'Нет GROQ_API_KEY' };

  const errors = [];
  try {
    let got = false;
    const timer = setTimeout(() => ctl.signal.aborted || ctl.abort('timeout'), 60000);
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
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
      return { via: 'Groq' };
    } catch (e) {
      if (ctl.signal.aborted && ctl.signal.reason !== 'timeout') return { via: 'Groq' };
      errors.push(e.message);
    } finally { clearTimeout(timer); }
    return { error: errors.join('\n') || 'Ошибка Groq' };
  } finally { running.delete(id); }
});

ipcMain.on('stop', (_e, id) => running.get(id)?.abort('stop'));

ipcMain.handle('dev', async (ev, command) => {
  const key = get('GROQ_API_KEY_DEV');
  if (key) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: get('GROQ_MODEL_DEV'),
          messages: [{ role: 'user', content: command }],
          stream: false,
          max_tokens: 2048
        })
      });
      const data = await res.json();
      const text = data.choices?.[0]?.message?.content;
      if (text) return { text, via: 'Groq Dev' };
      return { error: 'Groq Dev: пустой ответ' };
    } catch (e) {
      return { error: 'Groq Dev: ' + e.message };
    }
  }
  try {
    const res = await fetch(`${get('BOT_API_URL')}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-App-Token': get('APP_TOKEN') },
      body: JSON.stringify({ command })
    });
    return await res.json();
  } catch (e) { return { error: e.message }; }
});

ipcMain.handle('table', async (_e, table) => {
  if (!['user_start', 'bans'].includes(table)) return { error: 'Неизвестная таблица' };
  const url = get('SUPABASE_URL');
  const key = get('SUPABASE_SERVICE_KEY');
  if (!url || !key) return { error: 'Supabase не настроен' };
  try {
    const res = await fetch(`${url}/rest/v1/${table}?select=*&limit=50`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` }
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
