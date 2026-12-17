const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const https = require('https');
const http = require('http');

const BOT_URL = process.env.BOT_URL || 'https://telegramprobot-production.up.railway.app';
const APP_TOKEN = process.env.APP_TOKEN || '';

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0b0c12',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    },
    title: 'TelegramPRO'
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.setMenuBarVisibility(false);
}

function request(method, apiPath, body) {
  return new Promise((resolve) => {
    try {
      const url = new URL(apiPath, BOT_URL);
      const isHttps = url.protocol === 'https:';
      const lib = isHttps ? https : http;
      const data = body ? JSON.stringify(body) : null;
      const opts = {
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: url.pathname + url.search,
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(APP_TOKEN ? { 'X-App-Token': APP_TOKEN } : {}),
          ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {})
        },
        timeout: 15000
      };
      const req = lib.request(opts, (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            const json = raw ? JSON.parse(raw) : {};
            resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, ...json });
          } catch {
            resolve({ ok: false, error: raw || 'invalid response', status: res.statusCode });
          }
        });
      });
      req.on('error', (e) => resolve({ ok: false, error: e.message }));
      req.on('timeout', () => {
        req.destroy();
        resolve({ ok: false, error: 'timeout' });
      });
      if (data) req.write(data);
      req.end();
    } catch (e) {
      resolve({ ok: false, error: e.message });
    }
  });
}

ipcMain.handle('ping', async () => {
  const t0 = Date.now();
  const res = await request('GET', '/health');
  const ping = Date.now() - t0;
  if (res.ok) return { connected: true, ping, ...res };
  return { connected: false, ping: -1, error: res.error || `HTTP ${res.status}` };
});

ipcMain.handle('ask-ai', async (_e, { message, mode }) => {
  const res = await request('POST', '/ai', { message, mode: mode || 'chat' });
  if (res.ok && (res.text || res.result)) return { ok: true, text: res.text || res.result };
  return { ok: false, error: res.error || res.message || 'AI error' };
});

ipcMain.handle('execute-command', async (_e, cmd) => {
  const res = await request('POST', '/command', { command: cmd });
  if (res.ok) return { ok: true, result: res.result || res.text || 'OK' };
  return { ok: false, error: res.error || res.message || 'command failed' };
});

ipcMain.handle('get-version', () => app.getVersion());

app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
