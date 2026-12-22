const { app, BrowserWindow, ipcMain, safeStorage, Menu } = require('electron');
const fs = require('fs');
const path = require('path');

const URLS = { dev: 'https://openrouter.ai/api/v1', nvidia: 'https://integrate.api.nvidia.com/v1' };
const active = new Map();
const keyFile = () => path.join(app.getPath('userData'), 'keys.json');
const readKeys = () => { try { return JSON.parse(fs.readFileSync(keyFile(), 'utf8')); } catch { return {}; } };
const getKey = (p) => {
  const v = readKeys()[p];
  try { return v ? safeStorage.decryptString(Buffer.from(v, 'base64')) : ''; } catch { return ''; }
};
const explain = (s) => s === 401 || s === 403 ? `Ключ отклонён (${s}). Проверьте его в настройках.`
  : s === 429 ? 'Превышен лимит запросов (429). Подождите и повторите.'
  : `Ошибка сервера (${s}). Проверьте модель или повторите позже.`;

ipcMain.handle('key:has', (_e, p) => Boolean(getKey(p)));
ipcMain.handle('key:save', async (_e, p, key) => {
  if (!URLS[p]) return 'Неизвестный провайдер.';
  if (!safeStorage.isEncryptionAvailable()) return 'Защищённое хранилище ОС недоступно, ключ не сохранён.';
  let warning = '';
  if (key) {
    // /models у провайдеров открыт без ключа, поэтому для OpenRouter проверяем /key
    if (p === 'dev') {
      try {
        const r = await fetch(URLS.dev + '/key', { headers: { Authorization: `Bearer ${key}` } });
        if (!r.ok) return explain(r.status);
      } catch { warning = 'Ключ сохранён, но проверить его не удалось: нет сети.'; }
    }
  }
  const all = readKeys();
  if (key) all[p] = safeStorage.encryptString(key).toString('base64');
  else delete all[p];
  fs.writeFileSync(keyFile(), JSON.stringify(all), { mode: 0o600 });
  return warning;
});

ipcMain.on('chat:stop', (_e, id) => active.get(id)?.abort());
ipcMain.handle('chat:send', async (e, { id, provider, model, messages }) => {
  const key = getKey(provider);
  if (!key) return { error: 'Не задан API-ключ. Добавьте его в настройках.' };
  const ctl = new AbortController();
  active.set(id, ctl);
  try {
    const res = await fetch(URLS[provider] + '/chat/completions', {
      method: 'POST', signal: ctl.signal,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: true, stream_options: { include_usage: true } }),
    });
    if (!res.ok) return { error: explain(res.status) };
    const decoder = new TextDecoder();
    let buf = '';
    for await (const chunk of res.body) {
      buf += decoder.decode(chunk, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return {};
        let j;
        try { j = JSON.parse(data); } catch { continue; }
        if (j.error) return { error: j.error.code === 429 ? explain(429) : `Провайдер вернул ошибку: ${j.error.message}` };
        const d = j.choices?.[0]?.delta;
        if (!e.sender.isDestroyed()) e.sender.send('chat:chunk', {
          id, text: d?.content || '', reasoning: d?.reasoning || d?.reasoning_content || '',
          tokens: j.usage?.completion_tokens_details?.reasoning_tokens,
        });
      }
    }
    return {};
  } catch {
    return ctl.signal.aborted ? {} : { error: 'Нет связи с сервером. Проверьте интернет.' };
  } finally { active.delete(id); }
});

app.whenReady().then(() => {
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
  const open = () => {
    const win = new BrowserWindow({ width: 1100, height: 740, minWidth: 720, minHeight: 480, backgroundColor: '#1e2023',
      webPreferences: { preload: path.join(__dirname, 'preload.cjs') } });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.loadFile(path.join(__dirname, '../dist/index.html'));
  };
  open();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) open(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
