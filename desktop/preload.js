const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  checkConnection: () => ipcRenderer.invoke('check-connection'),
  askAI: (message) => ipcRenderer.invoke('ask-ai', message),
  askDevAI: (message) => ipcRenderer.invoke('ask-dev-ai', message),
  executeCommand: (command) => ipcRenderer.invoke('execute-command', command),
  getUsers: () => ipcRenderer.invoke('get-users')
});
