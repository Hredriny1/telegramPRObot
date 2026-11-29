const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const https = require('https');

const API_BASE = 'https://telegramprobot-production.up.railway.app';
const APP_TOKEN = '871410danil';

let mainWindow;

function apiRequest(endpoint, body = {}) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const options = {
      hostname: 'telegramprobot-production.up.railway.app',
      port: 443,
      path: endpoint,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-App-Token': APP_TOKEN,
        'Content-Length': Buffer.byteLength(data)
      }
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
    req.write(data);
    req.end();
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: '#050508',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false
    },
    title: 'Zipply UI',
    autoHideMenuBar: true
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('check-connection', async () => {
  try {
    const res = await apiRequest('/webhook/api/ping');
    if (res.status === 200 && res.data) {
      return {
        connected: res.data.status === 'online' || res.data.api_ping >= 0,
        ping: res.data.api_ping,
        paused: res.data.paused,
        error: null
      };
    }
    return { connected: false, error: res.data?.error || `HTTP ${res.status}` };
  } catch (err) {
    return { connected: false, error: err.message };
  }
});

ipcMain.handle('ask-ai', async (event, message) => {
  try {
    const res = await apiRequest('/webhook/api/command', { command: `ai ${message}` });
    if (res.status === 200 && res.data && res.data.result) {
      return { ok: true, text: res.data.result };
    }
    return { ok: false, error: res.data?.error || res.data?.result || `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('ask-dev-ai', async (event, message) => {
  try {
    // Uses hosting endpoint that has GROQ_API_KEY2
    const res = await apiRequest('/webhook/api/devai', { message });
    if (res.status === 200 && res.data && res.data.result) {
      return { ok: true, text: res.data.result };
    }
    return { ok: false, error: res.data?.error || res.data?.result || `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('execute-command', async (event, command) => {
  try {
    const res = await apiRequest('/webhook/api/command', { command });
    if (res.status === 200 && res.data && res.data.result) {
      return { ok: true, result: res.data.result };
    }
    return { ok: false, error: res.data?.error || res.data?.result || `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
