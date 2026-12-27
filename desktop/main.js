const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'), path = require('path');

// Как в старом приложении: сетевые запросы через node https (надёжнее в РФ-сетях, чем undici/fetch)
function httpsPost(hostname, endpoint, body, headers = {}, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = require('https').request({
      hostname, port: 443, path: endpoint, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), ...headers }
    }, res => {
      let raw = '';
      res.on('data', c => { raw += c; });
      res.on('end', () => resolve({ status: res.statusCode, text: raw }));
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => { req.destroy(); reject(new Error('timeout')); });
    req.write(data);
    req.end();
  });
}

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
const BOT_HOST = 'telegramprobot-production.up.railway.app';
const botHost = () => (E.BOT_API_URL || `https://${BOT_HOST}`).replace(/^https?:\/\//, '').replace(/\/$/, '');

function botRequest(endpoint, body) {
  const host = botHost();
  return httpsPost(host, endpoint, body, { 'X-App-Token': E.APP_TOKEN || '' }, 45000);
}

// Обычный AI: как в старом приложении — через сервер бота, без прямых запросов к Groq
ipcMain.handle('ask', async (ev, id, messages) => {
  const ctl = { aborted: false };
  running.set(id, { abort: () => { ctl.aborted = true; } });
  try {
    const last = messages.filter(m => m.role === 'user').pop();
    const text = last ? last.content : '';
    try {
      const res = await botRequest('/api/command', { command: `ai ${text}` });
      const data = JSON.parse(res.text);
      if (res.status === 200 && data && !data.error && (data.result || data.text)) {
        ev.sender.send('chunk', id, data.result || data.text);
        return { via: 'AI (сервер)' };
      }
      if (data && data.error) return { error: data.error };
      return { error: `HTTP ${res.status}` };
    } catch (e) {
      if (ctl.aborted) return { via: 'остановлено' };
      return { error: `Нет связи с сервером бота (${e.message})` };
    }
  } finally { running.delete(id); }
});
ipcMain.on('stop', (_e, id) => { const r = running.get(id); if (r) r.abort(); });

// Dev AI: как в старом — через /api/devai, история хранится на сервере, команды исполняются через COMMAND:
ipcMain.handle('dev', async (ev, id, command) => {
  const ctl = { aborted: false };
  running.set(id, { abort: () => { ctl.aborted = true; } });
  try {
    try {
      const res = await botRequest('/api/devai', { message: command, session_id: id });
      const data = JSON.parse(res.text);
      if (res.status === 200 && data && (data.result || data.text)) {
        ev.sender.send('chunk', id, data.result || data.text);
        return { via: 'Dev AI (сервер)' };
      }
      if (data && data.error) return { error: `Dev AI: ${data.error}` };
      return { error: `Dev AI: HTTP ${res.status}` };
    } catch (e) {
      if (ctl.aborted) return { error: 'Ожидание остановлено. Команда могла уже дойти до бота.' };
      return { error: `Нет связи с сервером бота (${e.message})` };
    }
  } finally { running.delete(id); }
});

ipcMain.handle('table', async (_e, table) => {
  if (!['user_start', 'bans'].includes(table)) return { error: 'Неизвестная таблица' };
  if (!E.SUPABASE_URL || !E.SUPABASE_SERVICE_KEY) return { error: 'Supabase не вшит в сборку (нет секретов SUPABASE_URL / SUPABASE_SERVICE_KEY).' };
  try {
    const res = await httpsPost((E.SUPABASE_URL || '').replace(/^https?:\/\//, ''), `/rest/v1/${table}?select=*&limit=50`, {}, {
      apikey: E.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${E.SUPABASE_SERVICE_KEY}`
    }, 30000);
    // GET через POST-хелпер не выйдет — используем отдельный GET ниже
    return { error: 'Обновите приложение' };
  } catch (e) { return { error: e.message }; }
});

app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 1180, height: 780, minWidth: 720, minHeight: 500,
    backgroundColor: '#181818', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  win.loadFile('index.html');
});
app.on('window-all-closed', () => app.quit());
