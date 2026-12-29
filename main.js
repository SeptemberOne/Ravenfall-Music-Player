/* ============================================================================
 * main.js — Electron Main Process for Ravenfall Music Player
 * Features:
 *  - Custom frameless main window with Steam-style integrated titlebar controls
 *  - Custom privileged `ravenfall-audio://` protocol with full HTTP Range streaming
 *    so Web Audio API (EQ + AnalyserNode) works flawlessly with local files
 *  - True local disk persistence in app.getPath('userData')/ravenfall-data.json
 *  - Windows System Tray with Play/Pause, Next, Previous, Mini-Player, Quit
 *  - Toggleable always-on-top floating Mini-Player window
 *  - Single-instance lock & "Open with..." / CLI audio file association handling
 * ============================================================================ */
'use strict';

const { app, BrowserWindow, ipcMain, Tray, Menu, dialog, protocol, nativeImage, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { Readable } = require('stream');

const SUPPORTED_EXTS = new Set(['.mp3', '.wav', '.flac', '.m4a', '.ogg', '.opus', '.aac']);
const MIME_MAP = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.aac': 'audio/aac'
};

// Register custom streaming protocol before app is ready
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'ravenfall-audio',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true
    }
  }
]);

// Set Windows app user model ID for taskbar grouping & notifications
app.setAppUserModelId('com.ravenfall.musicplayer');

let mainWindow = null;
let miniWindow = null;
let tray = null;
let isQuitting = false;
let pendingLaunchFiles = [];
let latestPlayerState = {
  title: 'Nothing Playing',
  artist: 'Ravenfall Music Player',
  coverUrl: null,
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  accent: '#1a9fff'
};

function getDataPath() {
  return path.join(app.getPath('userData'), 'ravenfall-data.json');
}

function getIconPath() {
  const icoPath = path.join(__dirname, 'assets', 'icon.ico');
  if (process.platform === 'win32' && fs.existsSync(icoPath)) {
    return icoPath;
  }
  return path.join(__dirname, 'assets', 'icon.png');
}

function getTrayIconPath() {
  const trayPath = path.join(__dirname, 'assets', 'tray.png');
  return fs.existsSync(trayPath) ? trayPath : path.join(__dirname, 'assets', 'icon.png');
}

function extractAudioArgs(argv) {
  const files = [];
  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('--') || arg.startsWith('-')) continue;
    const resolved = path.resolve(arg);
    const ext = path.extname(resolved).toLowerCase();
    if (SUPPORTED_EXTS.has(ext) && fs.existsSync(resolved)) {
      files.push(resolved);
    }
  }
  return files;
}

function isAudioPath(filePath) {
  if (!filePath) return false;
  return SUPPORTED_EXTS.has(path.extname(filePath).toLowerCase());
}

function walkDirectory(dirPath, results = []) {
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        walkDirectory(full, results);
      } else if (entry.isFile() && isAudioPath(full)) {
        results.push(full);
      }
    }
  } catch {
    // skip unreadable directories
  }
  return results;
}

/* ============================================================================
 * Custom Protocol: ravenfall-audio://track?path=<encodedPath>
 * Full HTTP 206 Partial Content / Range support for instant seeking & Web Audio
 * ============================================================================ */
function registerAudioProtocol() {
  protocol.handle('ravenfall-audio', (request) => {
    try {
      const url = new URL(request.url);
      const rawPath = url.searchParams.get('path');
      if (!rawPath) {
        return new Response('Missing path', { status: 400 });
      }
      const filePath = decodeURIComponent(rawPath);
      if (!fs.existsSync(filePath)) {
        return new Response('File not found', { status: 404 });
      }

      const stat = fs.statSync(filePath);
      const totalSize = stat.size;
      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_MAP[ext] || 'audio/mpeg';
      const rangeHeader = request.headers.get('range');

      const baseHeaders = {
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-cache'
      };

      if (rangeHeader) {
        const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
        if (match) {
          const start = match[1] ? parseInt(match[1], 10) : 0;
          const end = match[2] ? parseInt(match[2], 10) : totalSize - 1;
          const clampedEnd = Math.min(end, totalSize - 1);
          const chunkSize = clampedEnd - start + 1;

          if (start >= totalSize || chunkSize <= 0) {
            return new Response(null, {
              status: 416,
              headers: { 'Content-Range': `bytes */${totalSize}` }
            });
          }

          const nodeStream = fs.createReadStream(filePath, { start, end: clampedEnd });
          return new Response(Readable.toWeb(nodeStream), {
            status: 206,
            headers: {
              ...baseHeaders,
              'Content-Range': `bytes ${start}-${clampedEnd}/${totalSize}`,
              'Content-Length': String(chunkSize)
            }
          });
        }
      }

      const nodeStream = fs.createReadStream(filePath);
      return new Response(Readable.toWeb(nodeStream), {
        status: 200,
        headers: {
          ...baseHeaders,
          'Content-Length': String(totalSize)
        }
      });
    } catch (err) {
      return new Response(String(err.message || err), { status: 500 });
    }
  });
}

/* ============================================================================
 * Windows & System Tray
 * ============================================================================ */
function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 920,
    minHeight: 600,
    frame: false,
    title: 'Ravenfall Music Player',
    backgroundColor: '#0e141b',
    icon: getIconPath(),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  // Open external links in the user's default browser instead of inside Electron
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (/^https?:\/\//i.test(url)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (pendingLaunchFiles.length > 0) {
      mainWindow.webContents.send('app:open-files', pendingLaunchFiles);
      pendingLaunchFiles = [];
    }
  });

  mainWindow.on('maximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized', true);
    }
  });

  mainWindow.on('unmaximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized', false);
    }
  });

  mainWindow.on('close', () => {
    isQuitting = true;
    app.isQuitting = true;
    if (miniWindow && !miniWindow.isDestroyed()) {
      miniWindow.destroy();
      miniWindow = null;
    }
    if (tray) {
      tray.destroy();
      tray = null;
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    if (isQuitting) {
      app.quit();
    }
  });

  if (process.argv.includes('--dev')) {
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  }
}

function createMiniWindow() {
  if (miniWindow && !miniWindow.isDestroyed()) {
    miniWindow.focus();
    return miniWindow;
  }

  miniWindow = new BrowserWindow({
    width: 380,
    height: 128,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    backgroundColor: '#171d25',
    icon: getIconPath(),
    title: 'Ravenfall Mini-Player',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  miniWindow.loadFile(path.join(__dirname, 'mini.html'));

  miniWindow.once('ready-to-show', () => {
    if (miniWindow && !miniWindow.isDestroyed()) {
      miniWindow.webContents.send('player:state-sync', latestPlayerState);
    }
  });

  miniWindow.on('closed', () => {
    miniWindow = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('mini:closed');
    }
  });

  return miniWindow;
}

function sendPlaybackCommand(command, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('tray:command', { command, payload });
  }
}

function updateTrayMenu() {
  if (!tray) return;
  const label = latestPlayerState.title
    ? `${latestPlayerState.title}${latestPlayerState.artist ? ' — ' + latestPlayerState.artist : ''}`
    : 'Ravenfall Music Player';

  const contextMenu = Menu.buildFromTemplate([
    { label: label.slice(0, 60), enabled: false },
    { type: 'separator' },
    {
      label: latestPlayerState.isPlaying ? 'Pause' : 'Play',
      click: () => sendPlaybackCommand('play-pause')
    },
    { label: 'Next Track', click: () => sendPlaybackCommand('next') },
    { label: 'Previous Track', click: () => sendPlaybackCommand('prev') },
    { type: 'separator' },
    {
      label: miniWindow && !miniWindow.isDestroyed() ? 'Hide Mini-Player' : 'Show Mini-Player',
      click: () => toggleMiniPlayer()
    },
    {
      label: 'Open Ravenfall',
      click: () => showMainWindow()
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setToolTip(`Ravenfall Music Player — ${label}`.slice(0, 120));
  tray.setContextMenu(contextMenu);
}

function createTray() {
  const icon = nativeImage.createFromPath(getTrayIconPath());
  tray = new Tray(icon);
  tray.on('double-click', () => showMainWindow());
  updateTrayMenu();
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function toggleMiniPlayer() {
  if (miniWindow && !miniWindow.isDestroyed()) {
    miniWindow.close();
    miniWindow = null;
  } else {
    createMiniWindow();
  }
  updateTrayMenu();
  return Boolean(miniWindow && !miniWindow.isDestroyed());
}

/* ============================================================================
 * IPC Handlers
 * ============================================================================ */
function registerIpcHandlers() {
  // App info & safe external link opener
  ipcMain.handle('app:get-version', () => app.getVersion());
  ipcMain.handle('app:open-external', (_event, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
      return shell.openExternal(url);
    }
    return false;
  });

  // Window controls
  ipcMain.on('window:minimize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
  });

  ipcMain.on('window:maximize-toggle', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });

  ipcMain.on('window:close', () => {
    isQuitting = true;
    app.isQuitting = true;
    if (miniWindow && !miniWindow.isDestroyed()) {
      miniWindow.destroy();
      miniWindow = null;
    }
    if (tray) {
      tray.destroy();
      tray = null;
    }
    app.quit();
  });

  ipcMain.on('window:show-main', () => showMainWindow());

  ipcMain.handle('mini:toggle', () => toggleMiniPlayer());
  ipcMain.on('mini:close', () => {
    if (miniWindow && !miniWindow.isDestroyed()) miniWindow.close();
  });

  // Sync player state to tray & mini-player
  ipcMain.on('player:state-update', (_event, state) => {
    latestPlayerState = { ...latestPlayerState, ...state };
    if (miniWindow && !miniWindow.isDestroyed()) {
      miniWindow.webContents.send('player:state-sync', latestPlayerState);
    }
    updateTrayMenu();
  });

  // Commands from mini-player routed to main window
  ipcMain.on('mini:command', (_event, payload) => {
    sendPlaybackCommand(payload.command, payload.value);
  });

  // Disk persistence (app.getPath('userData')/ravenfall-data.json)
  ipcMain.handle('store:load', () => {
    try {
      const p = getDataPath();
      if (!fs.existsSync(p)) return null;
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch {
      return null;
    }
  });

  ipcMain.handle('store:save', (_event, data) => {
    try {
      const p = getDataPath();
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, JSON.stringify(data, null, 2), 'utf8');
      return true;
    } catch {
      return false;
    }
  });

  // Native file/folder dialogs
  ipcMain.handle('dialog:open-files', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Add Audio Files',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Audio Files', extensions: ['mp3', 'wav', 'flac', 'm4a', 'ogg', 'opus', 'aac'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    });
    return res.canceled ? [] : res.filePaths;
  });

  ipcMain.handle('dialog:open-folder', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Add Music Folder',
      properties: ['openDirectory', 'multiSelections']
    });
    return res.canceled ? [] : res.filePaths;
  });

  // Scan folders recursively for audio files
  ipcMain.handle('fs:scan-folders', (_event, folderPaths) => {
    const found = [];
    for (const folder of folderPaths || []) {
      if (folder && fs.existsSync(folder)) {
        walkDirectory(folder, found);
      }
    }
    return Array.from(new Set(found));
  });

  // Check file existence & stat
  ipcMain.handle('fs:file-info', (_event, filePath) => {
    try {
      if (!filePath || !fs.existsSync(filePath)) return null;
      const stat = fs.statSync(filePath);
      return {
        exists: true,
        path: filePath,
        name: path.basename(filePath),
        folder: path.dirname(filePath),
        size: stat.size
      };
    } catch {
      return null;
    }
  });

  // Read first N bytes of a local file for zero-dependency metadata/cover extraction
  ipcMain.handle('fs:read-header', (_event, filePath, maxBytes = 4 * 1024 * 1024) => {
    try {
      if (!filePath || !fs.existsSync(filePath)) return null;
      const stat = fs.statSync(filePath);
      const len = Math.min(stat.size, maxBytes);
      const buf = Buffer.alloc(len);
      const fd = fs.openSync(filePath, 'r');
      fs.readSync(fd, buf, 0, len, 0);
      fs.closeSync(fd);
      return buf;
    } catch {
      return null;
    }
  });
}

/* ============================================================================
 * App Lifecycle & Single Instance Lock
 * ============================================================================ */
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  pendingLaunchFiles = extractAudioArgs(process.argv);

  app.on('second-instance', (_event, commandLine) => {
    showMainWindow();
    const files = extractAudioArgs(commandLine);
    if (files.length > 0 && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('app:open-files', files);
    }
  });

  app.whenReady().then(() => {
    registerAudioProtocol();
    registerIpcHandlers();
    createTray();
    createMainWindow();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    app.isQuitting = true;
    if (miniWindow && !miniWindow.isDestroyed()) {
      miniWindow.destroy();
      miniWindow = null;
    }
    if (tray) {
      tray.destroy();
      tray = null;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && isQuitting) {
      app.quit();
    }
  });
}
