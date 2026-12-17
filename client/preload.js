const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  ping: () => ipcRenderer.invoke('ping'),
  askAi: (message, mode) => ipcRenderer.invoke('ask-ai', { message, mode }),
  executeCommand: (cmd) => ipcRenderer.invoke('execute-command', cmd),
  getVersion: () => ipcRenderer.invoke('get-version')
});
