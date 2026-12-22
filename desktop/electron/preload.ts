import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('api', {
  askNvidia: (messages: any[]) => ipcRenderer.invoke('ask-nvidia', messages),
  devCommand: (cmd: string) => ipcRenderer.invoke('dev-command', cmd),
  getTable: (table: string) => ipcRenderer.invoke('get-table', table)
});
