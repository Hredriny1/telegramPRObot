const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  checkConnection: () => ipcRenderer.invoke('check-connection'),
  askAI: (message) => ipcRenderer.invoke('ask-ai', message)
});
