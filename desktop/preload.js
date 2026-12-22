const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  askAi: (text, level) => ipcRenderer.invoke('ask-ai', text, level),
  askDevAi: (text, level) => ipcRenderer.invoke('ask-dev-ai', text, level),
  askNvidia: (text) => ipcRenderer.invoke('ask-nvidia', text),
});
