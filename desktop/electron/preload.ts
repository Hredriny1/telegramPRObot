import { contextBridge } from 'electron';

contextBridge.exposeInMainWorld('api', {
  // place for future IPC: askAI, getTables, executeCommand, etc.
  ping: () => 'pong'
});
