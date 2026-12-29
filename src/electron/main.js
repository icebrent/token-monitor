'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain, Menu, nativeImage, nativeTheme, screen, session, Tray } = require('electron');
const { CodexAppServerClient } = require('./codexAppServerClient');
const { OfficialUsageStore } = require('../shared/officialUsage');
const { installOfflineSessionPolicy, lockWebContents } = require('./offlinePolicy');
const { createTrayQuota, quotaWindows } = require('./trayQuota');

const APP_NAME = 'Codex Offline Monitor';
const APP_ID = 'local.codex.offlinemonitor';
const APP_ICON = path.join(__dirname, '..', '..', 'assets', 'icon.png');
const WINDOW_ICON = process.platform === 'win32' ? path.join(__dirname, '..', '..', 'assets', 'icon-win.ico') : APP_ICON;
const RENDERER_HTML = path.join(__dirname, 'renderer', 'index.html');
const PRELOAD = path.join(__dirname, 'preload.js');
const NORMAL_MINIMUM_SIZE = { width: 378, height: 676 };
const WORK_AREA_MARGIN = 8;
const COMPACT_SIZE = { width: 268, height: 136 };
const SETTINGS_KEYS = new Set(['alwaysOnTop', 'opacity', 'theme']);
const SESSION_PARTITION = 'codex-offline-memory';
const trayQuota = createTrayQuota({ portrait: WINDOW_ICON });

app.setName(APP_NAME);
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
app.setPath('userData', path.join(app.getPath('appData'), APP_NAME));

let mainWindow = null;
let tray = null;
const officialClient = new CodexAppServerClient();
const officialStore = new OfficialUsageStore(officialClient);
let refreshTimer = null;
let quitting = false;
let latestStats = null;
let compactMode = false;
let compactPreferencesOpen = false;
let moveTimer;



function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function defaultSettings() {
  return { alwaysOnTop: false, opacity: 1, theme: 'system' };
}

function normalizeSettings(value) {
  const input = value && typeof value === 'object' ? value : {};
  return {
    alwaysOnTop: input.alwaysOnTop === true,
    position: Number.isSafeInteger(input.position?.x) && Number.isSafeInteger(input.position?.y)
      ? { x: input.position.x, y: input.position.y } : null,
    opacity: typeof input.opacity === 'number' && input.opacity > 0 && input.opacity < 0.95 ? 0.9 : 1,
    theme: ['system', 'light', 'dark'].includes(input.theme) ? input.theme : 'system',
  };
}

function readSettings() {
  try {
    const file = settingsPath();
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink()) return defaultSettings();
    return normalizeSettings(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (_) {
    return defaultSettings();
  }
}

function writeSettings(settings) {
  const userData = app.getPath('userData');
  fs.mkdirSync(userData, { recursive: true });
  const temporary = path.join(userData, `settings-${process.pid}.tmp`);
  fs.writeFileSync(temporary, `${JSON.stringify(normalizeSettings(settings), null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600
  });
  fs.renameSync(temporary, settingsPath());
}

function publicStats() { return officialStore.snapshot; }

function scheduleRefresh() {
  clearInterval(refreshTimer);
  refreshTimer = setInterval(collectNow, 60000);
}

async function collectNow({ onShow = false } = {}) {
  await (onShow ? officialStore.refreshOnShow() : officialStore.refresh());
  latestStats = publicStats();
  if (!quitting && mainWindow && !mainWindow.isDestroyed()) {
    updateTrayQuota();
    if (compactMode && !compactPreferencesOpen && mainWindow.getBounds().height !== compactSize().height) {
      fitWindow(compactSize());
    }
    mainWindow.webContents.send('stats:changed', latestStats);
  }
  return latestStats;
}

function applyNativeTheme(settings) {
  if (process.platform === 'win32') nativeTheme.themeSource = settings.theme;
}

function applyWindowSettings(settings) {
  applyNativeTheme(settings);
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setOpacity(settings.opacity);
  mainWindow.setAlwaysOnTop(settings.alwaysOnTop);
}

function compactSize() {
  return quotaWindows(publicStats()).length === 1 ? { ...COMPACT_SIZE, height: 88 } : COMPACT_SIZE;
}

function boundsForDisplay(display, position, size) {
  const workArea = display.workArea;
  const availableWidth = Math.max(1, workArea.width - WORK_AREA_MARGIN * 2);
  const availableHeight = Math.max(1, workArea.height - WORK_AREA_MARGIN * 2);
  const width = Math.min(size.width, availableWidth);
  const height = Math.min(size.height, availableHeight);
  const bounds = { width, height };
  if (position) {
    bounds.x = Math.min(
      Math.max(position.x, workArea.x + WORK_AREA_MARGIN),
      workArea.x + workArea.width - width - WORK_AREA_MARGIN
    );
    bounds.y = Math.min(
      Math.max(position.y, workArea.y + WORK_AREA_MARGIN),
      workArea.y + workArea.height - height - WORK_AREA_MARGIN
    );
  }
  return bounds;
}

function fitWindow(size) {
  const { x, y } = mainWindow.getBounds();
  const bounds = boundsForDisplay(screen.getDisplayNearestPoint({ x, y }), { x, y }, size);
  mainWindow.setMinimumSize(bounds.width, bounds.height);
  mainWindow.setMaximumSize(bounds.width, bounds.height);
  mainWindow.setBounds(bounds);
}

function savePosition() {
  clearTimeout(moveTimer);
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const { x, y } = mainWindow.getBounds();
  try {
    writeSettings({ ...readSettings(), position: { x, y } });
  } catch (_) {
    // A read-only settings directory must not prevent the window from closing.
  }
}

function createWindow() {
  const settings = readSettings();
  applyNativeTheme(settings);
  const display = settings.position ? screen.getDisplayNearestPoint(settings.position) : screen.getPrimaryDisplay();
  const initialBounds = boundsForDisplay(display, settings.position, NORMAL_MINIMUM_SIZE);
  mainWindow = new BrowserWindow({
    ...initialBounds,
    minWidth: initialBounds.width,
    minHeight: initialBounds.height,
    alwaysOnTop: settings.alwaysOnTop,
    show: false,
    transparent: true,
    frame: false,
    resizable: false,
    maximizable: false,
    backgroundColor: '#00000000',
    icon: WINDOW_ICON,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      partition: SESSION_PARTITION,
      allowRunningInsecureContent: false,
      webviewTag: false,
      devTools: false,
      navigateOnDragDrop: false
    }
  });
  lockWebContents(mainWindow.webContents, RENDERER_HTML);
  mainWindow.setOpacity(settings.opacity);
  mainWindow.on('move', () => {
    clearTimeout(moveTimer);
    moveTimer = setTimeout(savePosition, 400);
  });
  mainWindow.loadFile(RENDERER_HTML);
  mainWindow.on('show', () => {
    mainWindow.setSkipTaskbar(false);
    updateTrayQuota();
    collectNow({ onShow: true });
  });
  mainWindow.on('hide', updateTrayQuota);
  mainWindow.on('minimize', hideWindow);
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('close', () => { if (!quitting) quitApplication(); });
}

function createTray() {
  const image = nativeImage.createFromPath(APP_ICON).resize({ width: 20, height: 20 });
  tray = new Tray(process.platform === 'win32' ? WINDOW_ICON : image);
  tray.setToolTip(APP_NAME);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show / Hide', click: () => toggleWindow() },
    { label: 'Refresh official usage', click: () => collectNow() },
    { type: 'separator' },
    { label: 'Quit', click: quitApplication }
  ]));
  tray.on('click', toggleWindow);
  updateTrayQuota();
}

function updateTrayQuota() {
  if (!tray || !mainWindow || mainWindow.isDestroyed()) return;
  trayQuota.update(tray, publicStats(), !mainWindow.isVisible() || mainWindow.isMinimized());
}

function hideWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setSkipTaskbar(true);
  mainWindow.hide();
  updateTrayQuota();
}

function quitApplication() {
  quitting = true;
  app.quit();
}

function toggleWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isVisible() && !mainWindow.isMinimized()) hideWindow();
  else {
    mainWindow.setSkipTaskbar(false);
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    updateTrayQuota();
  }
}

function requireMainSender(event) {
  if (!mainWindow || event.sender !== mainWindow.webContents) {
    throw new Error('IPC sender is not the application window');
  }
}

function registerIpc() {
  ipcMain.handle('usage:getOfficial', (event) => {
    requireMainSender(event);
    return publicStats();
  });
  ipcMain.handle('usage:refreshOfficial', (event) => {
    requireMainSender(event);
    return collectNow();
  });
  ipcMain.handle('settings:get', (event) => {
    requireMainSender(event);
    return readSettings();
  });
  ipcMain.handle('settings:update', (event, patch) => {
    requireMainSender(event);
    const current = readSettings();
    const accepted = {};
    for (const [key, value] of Object.entries(patch || {})) {
      if (SETTINGS_KEYS.has(key)) accepted[key] = value;
    }
    const next = normalizeSettings({ ...current, ...accepted });
    writeSettings(next);
    applyWindowSettings(next);
    return next;
  });
  ipcMain.handle('window:collapse', (event) => {
    requireMainSender(event);
    compactMode = true;
    compactPreferencesOpen = false;
    fitWindow(compactSize());
  });
  ipcMain.handle('window:preferences', (event, open) => {
    requireMainSender(event);
    if (!compactMode) return;
    compactPreferencesOpen = open === true;
    fitWindow(compactPreferencesOpen ? { ...COMPACT_SIZE, height: 268 } : compactSize());
  });
  ipcMain.handle('window:expand', (event) => {
    requireMainSender(event);
    compactMode = false;
    fitWindow(NORMAL_MINIMUM_SIZE);
  });
  ipcMain.on('window:minimize', (event) => {
    requireMainSender(event);
    hideWindow();
  });
  ipcMain.on('window:quit', (event) => {
    requireMainSender(event);
    quitApplication();
  });
}

app.whenReady().then(() => {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  installOfflineSessionPolicy(session.defaultSession);
  installOfflineSessionPolicy(session.fromPartition(SESSION_PARTITION, { cache: false }));

  registerIpc();
  createWindow();
  createTray();
  collectNow();
  scheduleRefresh();
});

app.on('before-quit', () => {
  quitting = true;
  clearInterval(refreshTimer);
  savePosition();
  officialClient.close();
});

app.on('window-all-closed', (event) => event.preventDefault());
