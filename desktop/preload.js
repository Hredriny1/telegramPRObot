const { contextBridge, ipcRenderer: r } = require('electron');
contextBridge.exposeInMainWorld('api', {
  ask: (id, messages) => r.invoke('ask', id, messages),
  stop: id => r.send('stop', id),
  onChunk: cb => r.on('chunk', (_e, id, t) => cb(id, t)),
  dev: cmd => r.invoke('dev', cmd),
  table: name => r.invoke('table', name)
});
