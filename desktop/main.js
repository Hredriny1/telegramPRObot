const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const https = require('https');

const RAILWAY_HOST = 'telegramprobot-production.up.railway.app';
const APP_TOKEN = '871410danil';

let mainWindow;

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
    req.setTimeout(30000, () => {
      req.destroy();
      reject(new Error('timeout'));
    });
    req.write(data);
    req.end();
  });
}

function railwayRequest(endpoint, body = {}) {
  return httpsRequest(RAILWAY_HOST, endpoint, body, { 'X-App-Token': APP_TOKEN });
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
      sandbox: true,
    },
    title: 'Zipply UI',
    autoHideMenuBar: true,
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  console.log('preload exists:', require('fs').existsSync(path.join(__dirname, 'preload.js')));
  mainWindow.webContents.on('did-fail-load', (e, code, desc) => console.error('LOAD FAIL', code, desc));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('check-connection', async () => {
  try {
    const res = await railwayRequest('/api/ping');
    if (res.status === 200 && res.data) {
      return {
        connected: res.data.status === 'online' || res.data.api_ping >= 0,
        ping: res.data.api_ping || 0,
        paused: res.data.paused,
        error: null,
      };
    }
    return { connected: false, error: res.data?.error || `HTTP ${res.status}` };
  } catch (err) {
    return { connected: false, error: err.message };
  }
});

ipcMain.handle('ask-ai', async (event, message) => {
  try {
    const res = await railwayRequest('/api/command', { command: `ai ${message}` });
    if (res.status === 200 && res.data && (res.data.result || res.data.text)) {
      return { ok: true, text: res.data.result || res.data.text };
    }
    return { ok: false, error: res.data?.error || res.data?.result || `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('ask-dev-ai', async (event, message) => {
  try {
    const res = await railwayRequest('/api/devai', { message });
    if (res.status === 200 && res.data && (res.data.result || res.data.text)) {
      return { ok: true, text: res.data.result || res.data.text };
    }
    return {
      ok: false,
      error: res.data?.error || res.data?.result || `HTTP ${res.status}`,
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('execute-command', async (event, command) => {
  try {
    const res = await railwayRequest('/api/command', { command });
    if (res.status === 200 && res.data && (res.data.result || res.data.text)) {
      return { ok: true, result: res.data.result || res.data.text };
    }
    return { ok: false, error: res.data?.error || res.data?.result || `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('get-users', async () => {
  try {
    const res = await railwayRequest('/api/users', {});
    if (res.status === 200 && res.data && res.data.users) {
      return { ok: true, users: res.data.users };
    }
    return { ok: false, users: [], error: res.data?.error || `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, users: [], error: err.message };
  }
});

ipcMain.handle('get-version', () => app.getVersion());

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.whenReady().then(createWindow);
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
