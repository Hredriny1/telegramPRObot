const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  hasKey: (p) => ipcRenderer.invoke('key:has', p),
  saveKey: (p, k) => ipcRenderer.invoke('key:save', p, k),
  send: (req) => ipcRenderer.invoke('chat:send', req),
  stop: (id) => ipcRenderer.send('chat:stop', id),
  onChunk: (cb) => {
    const fn = (_e, c) => cb(c);
    ipcRenderer.on('chat:chunk', fn);
    return () => ipcRenderer.removeListener('chat:chunk', fn);
  },
});
