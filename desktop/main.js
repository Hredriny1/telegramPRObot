const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'), path = require('path');
const https = require('https');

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

function httpsRequest(hostname, endpoint, body = {}, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const options = {
      hostname,
      port: 443,
      path: endpoint,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
        ...extraHeaders,
      },
    };
    const req = https.request(options, (res) => {
      let raw = '';
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        try {
          const json = JSON.parse(raw);
          resolve({ status: res.statusCode, data: json });
        } catch (e) {
          resolve({ status: res.statusCode, data: { error: raw || 'invalid response' } });
        }
      });
    });
    req.on('error', (err) => reject(err));
    req.setTimeout(30000, () => { req.destroy(); reject(new Error('timeout')); });
    req.write(data);
    req.end();
  });
}

function railwayRequest(endpoint, body = {}) {
  const host = get('BOT_API_URL').replace(/^https?:\/\//, '');
  return httpsRequest(host, endpoint, body, { 'X-App-Token': get('APP_TOKEN') });
}

// Обычный AI через бота: command = "ai <сообщение>"
ipcMain.handle('ask', async (ev, id, messages) => {
  const last = messages[messages.length - 1];
  const text = last?.content || '';
  try {
    const res = await railwayRequest('/webhook/api/command', { command: `ai ${text}` });
    if (res.status === 200 && res.data && (res.data.result || res.data.text)) {
      return { text: res.data.result || res.data.text, via: 'Bot' };
    }
    return { error: res.data?.error || res.data?.result || `HTTP ${res.status}` };
  } catch (err) {
    return { error: err.message };
  }
});

// Dev AI через бота
ipcMain.handle('dev', async (ev, command) => {
  try {
    const res = await railwayRequest('/webhook/api/devai', { message: command });
    if (res.status === 200 && res.data && (res.data.result || res.data.text)) {
      return { text: res.data.result || res.data.text, via: 'Bot Dev' };
    }
    return { error: res.data?.error || res.data?.result || `HTTP ${res.status}` };
  } catch (err) {
    return { error: err.message };
  }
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
