const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'), path = require('path');

// Как в старом приложении: сетевые запросы через node http/https (надёжнее в РФ-сетях, чем undici/fetch)
// connectMs — сколько ждать само соединение: если адрес недоступен из сети пользователя, быстро идём к следующему.
function httpsRequest(hostname, endpoint, body, headers = {}, timeoutMs = 60000, method = 'POST', extra = {}) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : JSON.stringify(body);
    const secure = extra.secure !== false;
    const opts = {
      hostname, port: extra.port || (secure ? 443 : 80), path: endpoint, method,
      headers: { ...headers }
    };
    if (data != null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.headers['Content-Length'] = Buffer.byteLength(data);
    }
    let connected = false, done = false;
    const fail = (e, noConnect) => { if (done) return; done = true; clearTimeout(ct); clearTimeout(tt); e.noConnect = !!noConnect; req.destroy(); reject(e); };
    const req = require(secure ? 'https' : 'http').request(opts, res => {
      let raw = '';
      res.on('data', c => { raw += c; });
      res.on('end', () => { if (done) return; done = true; clearTimeout(ct); clearTimeout(tt); resolve({ status: res.statusCode, text: raw }); });
    });
    req.on('socket', sock => {
      const ok = () => { connected = true; clearTimeout(ct); };
      if (!sock.connecting && !secure) ok(); else sock.once(secure ? 'secureConnect' : 'connect', ok);
    });
    req.on('error', e => fail(e, !connected));
    const ct = extra.connectMs ? setTimeout(() => { if (!connected) fail(new Error('адрес не отвечает'), true); }, extra.connectMs) : null;
    const tt = setTimeout(() => fail(new Error(connected ? `бот не ответил за ${Math.round(timeoutMs / 1000)} с` : 'timeout'), !connected), timeoutMs);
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
// Последний адрес — прямой (узел хостинга и порт бота): он спасает, когда провайдер режет адреса *.apps.bot-hosting.cloud.
const BOT_HOSTS = ['https://telegrambot.apps.bot-hosting.cloud', 'https://cqr2dn3w6a.apps.bot-hosting.cloud', 'http://fi24.bot-hosting.cloud:26051'];
const parseTarget = u => {
  const m = String(u || '').trim().match(/^(?:(https?):\/\/)?([^\/:\s]+)(?::(\d+))?/i);
  if (!m) return null;
  const secure = m[1] ? m[1].toLowerCase() === 'https' : !m[3] || m[3] === '443';
  return { host: m[2], secure, port: Number(m[3]) || (secure ? 443 : 80) };
};
const botHosts = () => {
  const seen = new Set(), out = [];
  for (const t of [E.BOT_API_URL, ...BOT_HOSTS].map(parseTarget)) {
    if (!t || /railway\.app$/i.test(t.host)) continue;
    const k = `${t.host}:${t.port}`;
    if (!seen.has(k)) { seen.add(k); out.push({ ...t, key: k }); }
  }
  return out;
};
let botAlive = null;

async function botRequest(endpoint, body) {
  const hosts = botHosts();
  const i = hosts.findIndex(h => h.key === botAlive);
  if (i > 0) hosts.unshift(...hosts.splice(i, 1));
  let lastError = null, lastRes = null;
  for (const t of hosts) {
    try {
      const res = await httpsRequest(t.host, endpoint, body, { 'X-App-Token': E.APP_TOKEN || '' }, 60000, 'POST',
        { secure: t.secure, port: t.port, connectMs: 6000 });
      // 502/503/504 отдаёт прокси хостинга, когда бот не слушает свой порт — пробуем следующий адрес
      if ([502, 503, 504].includes(res.status)) { lastRes = res; continue; }
      botAlive = t.key;
      return res;
    } catch (e) {
      lastError = e;
      // Соединение было, но ответа нет — команда могла дойти, второй раз не шлём
      if (!e.noConnect) throw e;
    }
  }
  if (lastRes) throw new Error(`хостинг ответил HTTP ${lastRes.status}: бот не запущен или не слушает порт SERVER_PORT`);
  if (lastError) throw new Error(`ни один адрес бота не отвечает из вашей сети (${lastError.message}). Попробуйте VPN или другую сеть`);
  throw new Error('адрес бота не задан');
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
