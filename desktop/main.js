const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'), path = require('path');

// Как в старом приложении: сетевые запросы через node https (надёжнее в РФ-сетях, чем undici/fetch)
function httpsRequest(hostname, endpoint, body, headers = {}, timeoutMs = 60000, method = 'POST') {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : JSON.stringify(body);
    const opts = {
      hostname, port: 443, path: endpoint, method,
      headers: { ...headers }
    };
    if (data != null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.headers['Content-Length'] = Buffer.byteLength(data);
    }
    const req = require('https').request(opts, res => {
      let raw = '';
      res.on('data', c => { raw += c; });
      res.on('end', () => resolve({ status: res.statusCode, text: raw }));
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => { req.destroy(); reject(new Error('timeout')); });
    if (data != null) req.write(data);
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
// Бот живёт на bot-hosting.net. Адреса пробуются по очереди; первый ответивший запоминается.
// BOT_API_URL из .env идёт первым, старый адрес Railway пропускается.
const BOT_HOSTS = ['telegrambot.apps.bot-hosting.cloud', 'cqr2dn3w6a.apps.bot-hosting.cloud'];
const cleanHost = u => String(u || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
const botHosts = () => [...new Set([cleanHost(E.BOT_API_URL), ...BOT_HOSTS].filter(h => h && !/railway\.app$/i.test(h)))];
let botAlive = null;

async function botRequest(endpoint, body) {
  const hosts = botHosts();
  if (botAlive && hosts.includes(botAlive)) hosts.unshift(...hosts.splice(hosts.indexOf(botAlive), 1));
  let lastError = null, lastRes = null;
  for (const host of hosts) {
    try {
      const res = await httpsRequest(host, endpoint, body, { 'X-App-Token': E.APP_TOKEN || '' }, 45000);
      // 502/503/504 отдаёт прокси хостинга, когда бот не слушает свой порт — пробуем следующий адрес
      if ([502, 503, 504].includes(res.status)) { lastRes = res; continue; }
      botAlive = host;
      return res;
    } catch (e) { lastError = e; }
  }
  if (lastRes) throw new Error(`хостинг ответил HTTP ${lastRes.status}: бот не запущен или не слушает порт SERVER_PORT`);
  throw lastError || new Error('адрес бота не задан');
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
    const host = (E.SUPABASE_URL || '').replace(/^https?:\/\//, '');
    const res = await httpsRequest(host, `/rest/v1/${table}?select=*&limit=50`, null, {
      apikey: E.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${E.SUPABASE_SERVICE_KEY}`
    }, 30000, 'GET');
    const data = JSON.parse(res.text);
    return res.ok ? { rows: data } : { error: data.message || `HTTP ${res.status}` };
  } catch (e) { return { error: e.message }; }
});

app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 1180, height: 780, minWidth: 720, minHeight: 500,
    backgroundColor: '#181818', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  win.loadFile('index.html');
});
app.on('window-all-closed', () => app.quit());
