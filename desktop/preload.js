const { contextBridge, ipcRenderer: r } = require('electron');
contextBridge.exposeInMainWorld('api', {
  ask: (id, messages) => r.invoke('ask', id, messages),
  dev: cmd => r.invoke('dev', cmd),
  table: name => r.invoke('table', name)
});
