const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const https = require('https');

const RAILWAY_HOST = 'telegramprobot-production.up.railway.app';
const APP_TOKEN = '871410danil';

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
        'Connection': 'keep-alive',
        ...extraHeaders,
      },
      agent: new https.Agent({ keepAlive: true, timeout: 20000 })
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
  return httpsRequest(RAILWAY_HOST, endpoint, body, { 'X-App-Token': APP_TOKEN });
}

ipcMain.handle('ask', async (ev, id, messages) => {
  const last = messages[messages.length - 1];
  const text = last?.content || '';
  try {
    const res = await railwayRequest('/api/command', { command: `ai ${text}` });
    if (res.status === 200 && res.data && (res.data.result || res.data.text)) {
      return { text: res.data.result || res.data.text, via: 'Bot' };
    }
    return { error: res.data?.error || res.data?.result || `HTTP ${res.status}` };
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('dev', async (ev, id, command) => {
  try {
    const res = await railwayRequest('/api/devai', { message: command });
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
  try {
    const res = await railwayRequest('/api/command', { command: `list ${table}` });
    if (res.status === 200 && res.data && (res.data.result || res.data.text)) {
      // Try to parse if it's a stringified array
      let rows = res.data.result || res.data.text;
      if (typeof rows === 'string') {
        try { rows = JSON.parse(rows); } catch {}
      }
      if (Array.isArray(rows)) return { rows };
      return { rows: [], error: 'bad format' };
    }
    return { error: res.data?.error || `HTTP ${res.status}` };
  } catch (err) {
    return { error: err.message };
  }
});

app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 1180, height: 780, minWidth: 720, minHeight: 500,
    backgroundColor: '#181818', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  win.loadFile('index.html');
});
app.on('window-all-closed', () => app.quit());
