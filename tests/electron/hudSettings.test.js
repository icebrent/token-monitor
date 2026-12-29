 'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

test('startup uses mini dimensions and expanding restores the full HUD', async () => {
  const handlers = new Map(); const options = [];
  const display = { workArea: { x: 0, y: 0, width: 1920, height: 1080 } };
  let minimum; let bounds; let appId;
  const electron = {
    nativeTheme: {},
    app: { setName() {}, setAppUserModelId(value) { appId = value; }, setPath() {}, getPath: () => path.join(__dirname, 'missing-settings-fixture'), whenReady: () => ({ then() {} }), on() {} },
    ipcMain: { handle: (key, handler) => handlers.set(key, handler), on() {} },
    screen: { getPrimaryDisplay: () => display, getDisplayNearestPoint: () => display },
    BrowserWindow: class {
      constructor(value) { options.push(value); bounds = { x: 8, y: 8, width: value.width, height: value.height }; this.webContents = { send() {} }; }
      isDestroyed() { return false; }
      setOpacity() {} loadFile() {} on() {} once() {}
      getBounds() { return bounds; }
      setMinimumSize(width, height) { minimum = [width, height]; }
      setMaximumSize(width, height) { assert.deepEqual([width, height], minimum); }
      setBounds(value) { bounds = value; }
    }
  };
  const context = vm.createContext({ require: (name) => name === 'electron' ? electron
    : name === './codexAppServerClient' ? { CodexAppServerClient: class {} }
      : name === '../shared/officialUsage' ? { OfficialUsageStore: class {} }
        : name === './trayQuota' ? require('../../src/electron/trayQuota')
          : name === './offlinePolicy' ? { lockWebContents() {} } : require(name),
    __dirname: path.join(__dirname, '../../src/electron'), process });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../src/electron/main.js'), 'utf8'), context);
  vm.runInContext('createWindow(); registerIpc();', context);
  assert.deepEqual([options[0].width, options[0].height, options[0].minWidth, options[0].minHeight], [268, 136, 268, 136]);
  assert.equal(path.basename(options[0].icon), process.platform === 'win32' ? 'icon-win.ico' : 'icon.png');
  assert.ok(fs.existsSync(options[0].icon));
  assert.equal(options[0].resizable, false);
  assert.equal(appId, process.platform === 'win32' ? 'local.codex.offlinemonitor' : undefined);
  const event = { sender: vm.runInContext('mainWindow.webContents', context) };
  handlers.get('window:expand')(event);
  assert.deepEqual([bounds.width, bounds.height], [378, 676]);
  handlers.get('window:collapse')(event);
  assert.deepEqual(minimum, [268, 136]);
  assert.deepEqual([bounds.width, bounds.height], [268, 136]);
  const store = vm.runInContext('officialStore', context);
  store.refresh = async () => {};
  const windows = [{ windowDurationMins: 10080 }];
  store.snapshot = { limits: [{ id: 'codex', windows }] };
  await vm.runInContext('collectNow()', context);
  assert.deepEqual(minimum, [268, 88]);
  windows.push({ windowDurationMins: 300 });
  await vm.runInContext('collectNow()', context);
  assert.equal(bounds.height, 136);
  handlers.get('window:preferences')(event, true);
  windows.shift();
  await vm.runInContext('collectNow()', context);
  assert.equal(bounds.height, 268);
  handlers.get('window:preferences')(event, false);
  assert.equal(bounds.height, 88);
  handlers.get('window:preferences')(event, true);
  assert.equal(bounds.height, 268);
  handlers.get('window:expand')(event);
  assert.deepEqual(minimum, [378, 676]);
  assert.deepEqual([bounds.width, bounds.height], [378, 676]);
  display.workArea = { x: 0, y: 0, width: 400, height: 650 };
  handlers.get('window:expand')(event);
  assert.deepEqual(minimum, [378, 634]);
  assert.deepEqual([bounds.width, bounds.height], [378, 634]);
});

test('settings IPC applies opacity, persists pin settings and ignores obsolete refresh choices', () => {
  const handlers = new Map(); const timers = []; const clears = []; const windowCalls = [];
  let saved = JSON.stringify({ alwaysOnTop: true, opacity: 0.94, theme: 'system', refreshIntervalSec: 300 }); let pending;
  const mockFs = { lstatSync() { if (!saved) throw new Error('missing'); return { isFile: () => true, isSymbolicLink: () => false }; },
    readFileSync: () => saved, mkdirSync() {}, writeFileSync: (_, text) => { pending = text; }, renameSync: () => { saved = pending; } };
  const electron = { app: { setName() {}, setAppUserModelId() {}, setPath() {}, getPath: () => 'C:/test', whenReady: () => ({ then() {} }), on() {} },
    nativeTheme: {},
    ipcMain: { handle: (key, handler) => handlers.set(key, handler), on() {} } };
  const context = vm.createContext({ require: (name) => name === 'electron' ? electron : name === 'node:fs' ? mockFs
    : name === './codexAppServerClient' ? { CodexAppServerClient: class {} }
      : name === '../shared/officialUsage' ? { OfficialUsageStore: class {} }
        : name === './trayQuota' ? require('../../src/electron/trayQuota')
          : name === './offlinePolicy' ? {} : require(name), __dirname: path.join(__dirname, '../../src/electron'), process: { platform: 'win32' },
    setInterval: (callback, ms) => { timers.push({ callback, ms }); return timers.length; }, clearInterval: (timer) => clears.push(timer) });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../src/electron/main.js'), 'utf8'), context);
  context.testWindow = { webContents: {}, isDestroyed: () => false, setAlwaysOnTop: (value) => windowCalls.push(['pin', value]), setOpacity: (value) => windowCalls.push(['opacity', value]) };
  vm.runInContext('mainWindow = testWindow; registerIpc(); scheduleRefresh();', context);
  assert.equal(timers.at(-1).ms, 60000);
  assert.equal(vm.runInContext('readSettings().alwaysOnTop', context), true);
  const update = handlers.get('settings:update'); const event = { sender: context.testWindow.webContents };
  assert.equal(vm.runInContext('readSettings().opacity', context), 0.9);
  const manual = update(event, { refreshIntervalSec: 0, alwaysOnTop: false, opacity: 0.9, exportDir: 'C:/ignored' });
  assert.equal(manual.refreshIntervalSec, undefined); assert.equal(timers.length, 1); assert.ok(clears.length > 0);
  assert.equal(manual.exportDir, undefined); assert.equal(manual.alwaysOnTop, false);
  assert.equal(JSON.parse(saved).alwaysOnTop, false);
  assert.deepEqual(windowCalls, [['opacity', 0.9], ['pin', false]]);
  update(event, { refreshIntervalSec: 900, opacity: 1 });
  assert.equal(timers.length, 1);
  assert.equal(JSON.parse(saved).opacity, 1);
  for (const theme of ['light', 'dark', 'system', 'invalid']) {
    const expected = theme === 'invalid' ? 'system' : theme;
    assert.equal(update(event, { theme }).theme, expected);
    assert.equal(electron.nativeTheme.themeSource, expected);
    assert.equal(JSON.parse(saved).theme, expected);
  }
  assert.throws(() => update({ sender: {} }, { theme: 'dark' }), /IPC sender/);
  assert.equal(electron.nativeTheme.themeSource, 'system');
  assert.ok([...handlers.keys()].every((key) => !/export|openUserData/.test(key)));
});


test('restored positions respect negative display coordinates and disconnected screens', () => {
  const code = fs.readFileSync(path.join(__dirname, '../../src/electron/main.js'), 'utf8');
  const fit = vm.runInNewContext('const WORK_AREA_MARGIN = 8; (' + code.slice(code.indexOf('function boundsForDisplay'), code.indexOf('function fitWindow')) + ')');
  const display = { workArea: { x: -1280, y: 0, width: 1280, height: 720 } };
  const bounds = fit(display, { x: 1800, y: -300 }, { width: 378, height: 676 });
  assert.deepEqual([bounds.x, bounds.y], [-386, 8]);
});
