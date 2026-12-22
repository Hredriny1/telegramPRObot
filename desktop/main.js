const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const https = require('https');

const RAILWAY_HOST = 'telegramprobot-production.up.railway.app';
const APP_TOKEN = process.env.APP_TOKEN || '';
const OPENROUTER_KEY = process.env.OPENROUTER_API_KEY || "";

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
        ...extraHeaders,
      },
    };
    const req = https.request(options, (res) => {
      let raw = '';
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(raw) });
        } catch (e) {
          resolve({ status: res.statusCode, data: { error: raw || 'invalid response' } });
        }
      });
    });
    req.on('error', (err) => reject(err));
    req.setTimeout(60000, () => { req.destroy(); reject(new Error('timeout')); });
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
    frame: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile('index.html');
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('ask-ai', async (e, text, level) => {
  try {
    const res = await railwayRequest('/ask-ai', { text, level });
    return { result: res.data.result || res.data.reply || res.data.error || 'Нет ответа' };
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('ask-dev-ai', async (e, text, level) => {
  try {
    const res = await railwayRequest('/ask-dev-ai', { text, level });
    return { result: res.data.result || res.data.reply || res.data.error || 'Нет ответа' };
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('ask-nvidia', async (e, text) => {
  try {
    const res = await httpsRequest('openrouter.ai', '/api/v1/chat/completions', {
      model: 'nvidia/nemotron-3.5-super-vl:free',
      messages: [{ role: 'user', content: text }],
      stream: false,
    }, {
      'Authorization': `Bearer ${OPENROUTER_KEY}`,
      'HTTP-Referer': 'https://telegramprobot-production.up.railway.app',
      'X-Title': 'Zipply UI',
    });
    const content = res.data?.choices?.[0]?.message?.content;
    return { result: content || res.data?.error?.message || 'Нет ответа от NVIDIA' };
  } catch (err) {
    return { error: err.message };
  }
});
