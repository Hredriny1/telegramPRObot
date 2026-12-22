import { app, BrowserWindow, ipcMain } from 'electron';
import path from 'path';
import { createClient } from '@supabase/supabase-js';

const OPENROUTER_KEY = process.env.OPENROUTER_API_KEY || '';
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || '';
const BOT_API = process.env.BOT_API_URL || 'https://telegramprobot-production.up.railway.app';
const APP_TOKEN = process.env.APP_TOKEN || '';

let supabase: any = null;
if (SUPABASE_URL && SUPABASE_KEY) {
  supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
}

function createWindow() {
  const win = new BrowserWindow({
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
    }
  });

  if (process.env.NODE_ENV === 'development') {
    win.loadURL('http://localhost:5173');
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

ipcMain.handle('ask-nvidia', async (_e, messages: any[]) => {
  if (!OPENROUTER_KEY) return { error: 'OPENROUTER_API_KEY not set' };
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${OPENROUTER_KEY}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://telegrampro.local',
        'X-Title': 'TelegramPRO Desktop'
      },
      body: JSON.stringify({
        model: 'nvidia/nemotron-3.5-super-vl:free',
        messages,
        stream: false
      })
    });
    const data = await res.json();
    return { text: data.choices?.[0]?.message?.content || 'Empty response' };
  } catch (err: any) {
    return { error: err.message };
  }
});

ipcMain.handle('dev-command', async (_e, cmd: string) => {
  try {
    const res = await fetch(`${BOT_API}/api/command`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-App-Token': APP_TOKEN
      },
      body: JSON.stringify({ command: cmd })
    });
    const data = await res.json();
    return data;
  } catch (err: any) {
    return { error: err.message };
  }
});

ipcMain.handle('get-table', async (_e, table: string) => {
  if (!supabase) return { error: 'Supabase not configured' };
  try {
    const { data, error } = await supabase.from(table).select('*').limit(50);
    if (error) return { error: error.message };
    return { rows: data || [] };
  } catch (err: any) {
    return { error: err.message };
  }
});
