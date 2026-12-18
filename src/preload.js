const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bridge', {
  chooseExportDir: () => ipcRenderer.invoke('choose-export-dir'),
  getAutoWorkDir: (direction) => ipcRenderer.invoke('get-auto-work-dir', direction),
  clearAutoWorkDir: (direction) => ipcRenderer.invoke('clear-auto-work-dir', direction),
  openFolder: (dir) => ipcRenderer.invoke('open-folder', dir),
  openFile: (filePath) => ipcRenderer.invoke('open-file', filePath),
  hasLocalExport: (dir) => ipcRenderer.invoke('has-local-export', dir),
  openLogin: (platform) => ipcRenderer.invoke('open-login', platform),
  checkLogin: (platform) => ipcRenderer.invoke('check-login', platform),
  logout: (platform) => ipcRenderer.invoke('logout', platform),
  analyzeExport: (exportDir) => ipcRenderer.invoke('analyze-export', exportDir),
  checkGroupConflicts: (args) => ipcRenderer.invoke('check-group-conflicts', args),
  deleteTestGroup: (args) => ipcRenderer.invoke('delete-test-group', args),
  startExport: (args) => ipcRenderer.invoke('start-export', args),
  startImport: (args) => ipcRenderer.invoke('start-import', args),
  startOneClick: (args) => ipcRenderer.invoke('start-one-click', args),
  cancelTask: () => ipcRenderer.invoke('cancel-task'),
  wipePrivacy: (args) => ipcRenderer.invoke('wipe-privacy', args),
  onProgress: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('task-progress', handler);
    return () => ipcRenderer.removeListener('task-progress', handler);
  },
  onLoginUpdate: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('login-update', handler);
    return () => ipcRenderer.removeListener('login-update', handler);
  }
});
