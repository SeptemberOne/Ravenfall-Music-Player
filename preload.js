/* ============================================================================
 * preload.js — Secure contextBridge exposing native Ravenfall desktop APIs
 * ============================================================================ */
'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('ravenfall', {
  isElectron: true,

  // Custom protocol URL builder for local audio playback (Range + Web Audio safe)
  toAudioUrl: (filePath) => `ravenfall-audio://track?path=${encodeURIComponent(filePath)}`,

  // Resolve real disk path from dropped File objects in Electron 32+
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return file && file.path ? file.path : null;
    }
  },

  // App info & external links
  getVersion: () => ipcRenderer.invoke('app:get-version'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),

  // Window controls
  minimize: () => ipcRenderer.send('window:minimize'),
  maximizeToggle: () => ipcRenderer.send('window:maximize-toggle'),
  close: () => ipcRenderer.send('window:close'),
  showMain: () => ipcRenderer.send('window:show-main'),
  onMaximized: (cb) => ipcRenderer.on('window:maximized', (_e, val) => cb(val)),

  // Mini-player & Tray sync
  toggleMiniPlayer: () => ipcRenderer.invoke('mini:toggle'),
  closeMiniPlayer: () => ipcRenderer.send('mini:close'),
  onMiniClosed: (cb) => ipcRenderer.on('mini:closed', () => cb()),
  sendPlayerState: (state) => ipcRenderer.send('player:state-update', state),
  onPlayerStateSync: (cb) => ipcRenderer.on('player:state-sync', (_e, state) => cb(state)),
  sendMiniCommand: (command, value) => ipcRenderer.send('mini:command', { command, value }),
  onTrayCommand: (cb) => ipcRenderer.on('tray:command', (_e, payload) => cb(payload)),

  // Native disk persistence
  loadStore: () => ipcRenderer.invoke('store:load'),
  saveStore: (data) => ipcRenderer.invoke('store:save', data),

  // Dialogs & filesystem
  openFilesDialog: () => ipcRenderer.invoke('dialog:open-files'),
  openFolderDialog: () => ipcRenderer.invoke('dialog:open-folder'),
  scanFolders: (folders) => ipcRenderer.invoke('fs:scan-folders', folders),
  getFileInfo: (filePath) => ipcRenderer.invoke('fs:file-info', filePath),
  readFileHeader: (filePath, maxBytes) => ipcRenderer.invoke('fs:read-header', filePath, maxBytes),

  // OS file association / "Open with..."
  onOpenFiles: (cb) => ipcRenderer.on('app:open-files', (_e, files) => cb(files))
});
