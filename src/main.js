const { app, BrowserWindow, WebContentsView, session, ipcMain, shell, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Nama tampil baru Ruang Kreatif, tetapi folder data lama dipertahankan
// persis agar akun, sesi login, dan pengaturan pengguna tetap terbawa.
app.setName('Ruang Kreatif');
app.setPath('userData', path.join(app.getPath('appData'), 'ruang-akun-muse'));
const HOME_URL = 'https://muse.ai';
const SIDEBAR = 372;
const TOPBAR = 72;
let win = null;
let views = new Map();
let accounts = [];
let activeId = null;
let settings = { theme: 'dark', window: { width: 1400, height: 900 }, permissions: {} };
let statusMap = {};

const DEFAULT_ACCOUNTS = [
  { id: 'jejak-atsar', name: 'Jejak Atsar', color: '#1f9d72', icon: 'J', zoom: 1 },
  { id: 'serabutan', name: 'Serabutan', color: '#2563eb', icon: 'S', zoom: 1 },
  { id: 'non-teks', name: 'Non Teks', color: '#2b7de0', icon: 'N', zoom: 1 },
  { id: 'youtube-sound-alam', name: 'Youtube Sound Alam', color: '#0e9594', icon: 'Y', zoom: 1 },
  { id: 'microstok', name: 'Microstok', color: '#d64570', icon: 'M', zoom: 1 },
  { id: 'website', name: 'Website', color: '#e07b24', icon: 'W', zoom: 1 },
  { id: 'konten-3d', name: 'Konten 3D', color: '#5b8c5a', icon: '3', zoom: 1 }
];

function configPath() { return path.join(app.getPath('userData'), 'accounts.json'); }
function loadConfig() {
  try {
    const data = JSON.parse(fs.readFileSync(configPath(), 'utf8'));
    if (Array.isArray(data.accounts) && data.accounts.length) accounts = data.accounts;
    if (data.settings) settings = Object.assign(settings, data.settings);
  } catch (_) {}
  if (!accounts.length) accounts = DEFAULT_ACCOUNTS.slice();
  accounts = accounts.map(a => Object.assign({ icon: (a.name || '?').trim().charAt(0).toUpperCase(), zoom: 1 }, a));
}
function saveConfig() {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify({ accounts, settings }, null, 2));
}
function orderedAccounts() {
  const rank = a => {
    const s = statusMap[a.id];
    if (s && s.state === 'approval') return 0;
    if (s && s.badge) return 1;
    return 2;
  };
  return accounts.slice().sort((x, y) => rank(x) - rank(y));
}
function sendState() {
  if (!win) return;
  win.webContents.send('state', { accounts: orderedAccounts(), activeId, theme: settings.theme, statusMap });
}
function layout() {
  if (!win) return;
  const [w, h] = win.getContentSize();
  for (const [id, view] of views) {
    view.setBounds({ x: SIDEBAR, y: TOPBAR, width: Math.max(200, w - SIDEBAR), height: Math.max(200, h - TOPBAR) });
    view.setVisible(id === activeId);
  }
}
function touch(id) {
  if (!statusMap[id]) statusMap[id] = { state: 'idle', badge: '', lastActivity: Date.now() };
  statusMap[id].lastActivity = Date.now();
}
async function askPermission(account, permission) {
  const key = account.id + ':' + permission;
  if (settings.permissions[key] === 'always') return true;
  const names = { media: 'kamera/mikrofon', geolocation: 'lokasi', notifications: 'notifikasi' };
  const { response } = await dialog.showMessageBox(win, {
    type: 'question',
    buttons: ['Izinkan sekali ini', 'Izinkan selalu untuk akun ini', 'Jangan izinkan sekarang'],
    defaultId: 2, cancelId: 2,
    message: 'Akun "' + account.name + '" meminta izin ' + (names[permission] || permission),
    detail: 'Pilihan "jangan izinkan sekarang" hanya menolak kali ini, bukan selamanya. Izin selalu bisa dicabut lewat klik kanan akun, menu Cabut izin.'
  });
  if (response === 1) { settings.permissions[key] = 'always'; saveConfig(); return true; }
  return response === 0;
}
function ensureView(account) {
  if (views.has(account.id)) return views.get(account.id);
  const ses = session.fromPartition('persist:akun-' + account.id);
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    if (permission === 'notifications') return callback(true);
    askPermission(account, permission).then(callback).catch(() => callback(false));
  });
  ses.on('will-download', (_e, item) => {
    const target = dialog.showSaveDialogSync(win, { defaultPath: path.join(app.getPath('downloads'), item.getFilename()) });
    if (target) item.setSavePath(target); else item.cancel();
  });
  const view = new WebContentsView({ webPreferences: { session: ses, contextIsolation: true, nodeIntegration: false, sandbox: true } });
  view.webContents.setZoomFactor(account.zoom || 1);
  view.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/(muse\.ai|.*\.meta\.com|.*\.facebook\.com)\//.test(url)) view.webContents.loadURL(url);
    else shell.openExternal(url);
    return { action: 'deny' };
  });
  view.webContents.on('did-navigate', () => { touch(account.id); sendState(); });
  view.webContents.on('did-finish-load', () => { touch(account.id); pollAccount(account); });
  view.webContents.loadURL(HOME_URL);
  win.contentView.addChildView(view);
  views.set(account.id, view);
  return view;
}
function activate(id) {
  const acc = accounts.find(a => a.id === id);
  if (!acc) return;
  activeId = id;
  ensureView(acc);
  if (statusMap[id] && statusMap[id].state !== 'approval') statusMap[id].badge = '';
  layout(); sendState();
}
const SCRAPE = `(() => {
  const text = document.body ? document.body.innerText : '';
  // Halaman login/kosong tidak pernah dianggap menunggu persetujuan:
  // ada kolom kata sandi, atau tidak ada kotak pesan chat sama sekali.
  const isLogin = !!document.querySelector('input[type="password"]')
    || !document.querySelector('textarea, [contenteditable="true"]');
  // Kartu persetujuan sungguhan punya tombol Setujui DAN Tolak yang
  // benar-benar tampil sebagai tombol, bukan sekadar kata di teks halaman
  // (halaman login memuat kata "izinkan/konfirmasi" sehingga pola lama palsu).
  const buttons = Array.from(document.querySelectorAll('button, [role="button"]'))
    .filter(el => el.offsetParent !== null || el.getClientRects().length)
    .map(el => (el.innerText || el.textContent || '').trim().toLowerCase());
  const hasApprove = buttons.some(b => /^(setujui|approve|izinkan|allow)$/.test(b));
  const hasDecline = buttons.some(b => /^(tolak|decline|deny|jangan izinkan)$/.test(b));
  const approval = !isLogin && hasApprove && hasDecline;
  const working = !isLogin && /(sedang bekerja|working|thinking|berpikir|menjalankan)/i.test(text);
  const quotaMatch = text.match(/(\\d{1,3})\\s*%/);
  const resetMatch = text.match(/reset[^\\n]{0,40}/i);
  return { approval, working, quota: quotaMatch ? quotaMatch[1] + '%' : '', reset: resetMatch ? resetMatch[0].trim() : '' };
})()`;
async function pollAccount(account) {
  const view = views.get(account.id);
  if (!view) return;
  try {
    const r = await view.webContents.executeJavaScript(SCRAPE, true);
    const prev = statusMap[account.id] || { state: 'idle', badge: '', lastActivity: Date.now() };
    const state = r.approval ? 'approval' : r.working ? 'working' : prev.state === 'working' ? 'done' : 'idle';
    let badge = prev.badge || '';
    if (state === 'approval') badge = '!';
    else if (state === 'done' && account.id !== activeId) badge = String((parseInt(badge) || 0) + 1);
    else if (account.id === activeId && state !== 'approval') badge = '';
    const changed = state !== prev.state || badge !== prev.badge || r.quota !== prev.quota;
    statusMap[account.id] = {
      state, badge, quota: r.quota || prev.quota || '', reset: r.reset || prev.reset || '',
      lastActivity: changed ? Date.now() : (prev.lastActivity || Date.now())
    };
    // Notifikasi laptop dihapus atas permintaan pengguna; tanda cukup
    // lewat lencana kuning/hijau dan status di panel kiri.
    if (changed) sendState();
  } catch (_) {}
}
function pollAll() { for (const a of accounts) if (views.has(a.id)) pollAccount(a); }

function createWindow() {
  loadConfig(); saveConfig();
  win = new BrowserWindow({
    width: settings.window.width || 1400, height: settings.window.height || 900,
    minWidth: 980, minHeight: 620, title: 'Ruang Kreatif',
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  if (settings.window.maximized) win.maximize();
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'shell.html'));
  win.on('resize', layout);
  const remember = () => {
    const [w, h] = win.getSize();
    settings.window = { width: w, height: h, maximized: win.isMaximized() };
    saveConfig();
  };
  win.on('resize', remember); win.on('maximize', remember); win.on('unmaximize', remember);
  win.webContents.on('did-finish-load', () => {
    sendState(); layout();
    for (const a of accounts) ensureView(a);
    layout();
    if (process.env.RUANG_SCREENSHOT) {
      setTimeout(async () => {
        const img = await win.webContents.capturePage();
        fs.writeFileSync(process.env.RUANG_SCREENSHOT, img.toPNG());
        app.quit();
      }, 2500);
    }
  });
  setInterval(pollAll, 6000);
}

ipcMain.on('activate', (_e, id) => activate(id));
ipcMain.on('reload', () => { const v = views.get(activeId); if (v) v.webContents.reload(); });
ipcMain.on('home', () => { const v = views.get(activeId); if (v) v.webContents.loadURL(HOME_URL); });
ipcMain.on('toggle-theme', () => {
  settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
  saveConfig(); sendState();
});
ipcMain.handle('add-account', async (_e, name) => {
  const clean = String(name || '').trim().slice(0, 40);
  if (!clean) return;
  const id = 'akun-' + Date.now().toString(36);
  const colors = ['#2563eb', '#1f9d72', '#e07b24', '#d64570', '#0e9594', '#7c5cff'];
  accounts.push({ id, name: clean, color: colors[accounts.length % colors.length], icon: clean.charAt(0).toUpperCase(), zoom: 1 });
  saveConfig(); ensureView(accounts[accounts.length - 1]); activate(id);
});
ipcMain.handle('update-account', async (_e, id, patch) => {
  const acc = accounts.find(a => a.id === id);
  if (!acc) return;
  if (patch.name) acc.name = String(patch.name).trim().slice(0, 40) || acc.name;
  if (patch.color) acc.color = patch.color;
  if (patch.icon) acc.icon = String(patch.icon).trim().slice(0, 2) || acc.icon;
  if (patch.zoom) {
    acc.zoom = Math.min(1.6, Math.max(0.6, patch.zoom));
    const v = views.get(id); if (v) v.webContents.setZoomFactor(acc.zoom);
  }
  saveConfig(); sendState();
});
ipcMain.handle('remove-account', async (_e, id) => {
  const acc = accounts.find(a => a.id === id);
  if (!acc || accounts.length <= 1) return;
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Batal', 'Hapus akun ini'], defaultId: 0, cancelId: 0,
    message: 'Hapus "' + acc.name + '" dari aplikasi?',
    detail: 'Sesi login akun ini di aplikasi akan dihapus. Akun dan datanya di server tidak terpengaruh.'
  });
  if (response !== 1) return;
  const view = views.get(id);
  if (view) { win.contentView.removeChildView(view); view.webContents.close(); views.delete(id); }
  await session.fromPartition('persist:akun-' + id).clearStorageData();
  accounts = accounts.filter(a => a.id !== id);
  delete statusMap[id];
  if (activeId === id) activeId = null;
  saveConfig(); layout(); sendState();
});
ipcMain.handle('reset-permissions', async (_e, id) => {
  for (const k of Object.keys(settings.permissions)) if (k.startsWith(id + ':')) delete settings.permissions[k];
  saveConfig();
});
ipcMain.handle('export-settings', async () => {
  const target = dialog.showSaveDialogSync(win, {
    defaultPath: path.join(app.getPath('documents'), 'ruang-kreatif-cadangan.json'),
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (!target) return 'batal';
  fs.writeFileSync(target, JSON.stringify({ accounts, theme: settings.theme }, null, 2));
  return 'ok';
});
ipcMain.handle('import-settings', async () => {
  const picked = dialog.showOpenDialogSync(win, { filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] });
  if (!picked || !picked.length) return 'batal';
  try {
    const data = JSON.parse(fs.readFileSync(picked[0], 'utf8'));
    if (Array.isArray(data.accounts) && data.accounts.length) {
      accounts = data.accounts.map(a => Object.assign({ icon: 'M', zoom: 1 }, a));
      if (data.theme) settings.theme = data.theme;
      activeId = null; saveConfig();
      for (const a of accounts) ensureView(a);
      layout(); sendState(); return 'ok';
    }
  } catch (_) {}
  return 'gagal';
});
// Path file aplikasi yang stabil: nama tanpa nomor versi di folder yang
// sama. Pembaruan menimpa file ini, jadi pintasan desktop yang menunjuk
// ke sini selalu menjalankan versi terbaru tanpa dibuat ulang.
function stableAppImagePath() {
  const appImage = process.env.APPIMAGE;
  if (!appImage) return null;
  const stable = path.join(path.dirname(appImage), 'Ruang-Kreatif.AppImage');
  return fs.existsSync(stable) ? stable : appImage;
}
function shortcutIconPath() {
  const dir = path.join(os.homedir(), '.local/share/icons');
  const target = path.join(dir, 'ruang-kreatif.png');
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(target, fs.readFileSync(path.join(__dirname, 'icon.png')));
    return target;
  } catch (_) { return 'applications-internet'; }
}
function writeShortcut() {
  const target = stableAppImagePath();
  if (!target) return 'bukan-appimage';
  const entry = ['[Desktop Entry]', 'Type=Application', 'Name=Ruang Kreatif',
    'Exec="' + target + '"', 'Icon=' + shortcutIconPath(), 'Categories=Network;', 'Terminal=false', ''].join('\n');
  const dirs = [path.join(os.homedir(), '.local/share/applications'), path.join(os.homedir(), 'Desktop')];
  for (const d of dirs) {
    try {
      fs.mkdirSync(d, { recursive: true });
      const f = path.join(d, 'ruang-kreatif.desktop');
      fs.writeFileSync(f, entry); fs.chmodSync(f, 0o755);
      try { fs.unlinkSync(path.join(d, 'ruang-akun-muse.desktop')); } catch (_) {}
    } catch (_) {}
  }
  return 'ok';
}
// Perbaiki pintasan lama yang masih menunjuk nama file berversi, agar
// sesudah pembaruan pintasan desktop tetap menjalankan versi terbaru.
function repairShortcuts() {
  if (!process.env.APPIMAGE) return;
  const dirs = [path.join(os.homedir(), '.local/share/applications'), path.join(os.homedir(), 'Desktop')];
  for (const d of dirs) {
    try {
      const old = path.join(d, 'ruang-akun-muse.desktop');
      const cur = path.join(d, 'ruang-kreatif.desktop');
      const stale = (fs.existsSync(old)) ||
        (fs.existsSync(cur) && /Ruang-Akun-Muse/.test(fs.readFileSync(cur, 'utf8')));
      if (stale) { writeShortcut(); try { fs.unlinkSync(old); } catch (_) {} }
    } catch (_) {}
  }
}
// Sesudah pembaruan dari nama lama, file aplikasi yang sedang berjalan
// diganti namanya menjadi nama stabil baru di folder yang sama, sehingga
// hanya ada satu file aplikasi dan namanya Ruang-Kreatif.AppImage.
function ensureStableFileName() {
  const appImage = process.env.APPIMAGE;
  if (!appImage || path.basename(appImage) === 'Ruang-Kreatif.AppImage') return;
  const target = path.join(path.dirname(appImage), 'Ruang-Kreatif.AppImage');
  try {
    if (!fs.existsSync(target)) {
      fs.renameSync(appImage, target);
      fs.chmodSync(target, 0o755);
      process.env.APPIMAGE = target;
    }
  } catch (_) {}
}
ipcMain.handle('make-shortcut', async () => writeShortcut());
ipcMain.handle('broadcast', async (_e, ids, text) => {
  const results = [];
  for (const id of ids) {
    const acc = accounts.find(a => a.id === id);
    if (!acc) continue;
    const view = ensureView(acc);
    try {
      const ok = await view.webContents.executeJavaScript(`(() => {
        const box = document.querySelector('textarea, [contenteditable="true"]');
        if (!box) return false;
        box.focus();
        if (box.tagName === 'TEXTAREA') {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
          setter.call(box, ${JSON.stringify(text)});
        } else { document.execCommand('insertText', false, ${JSON.stringify(text)}); }
        box.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`, true);
      results.push({ name: acc.name, ok: !!ok });
    } catch (_) { results.push({ name: acc.name, ok: false }); }
  }
  return results;
});

// Pembaruan otomatis dari GitHub Releases (markas-divisi/ruang-akun-muse).
// Hanya berjalan pada aplikasi terpaket (AppImage); mode pengembangan dilewati.
// File pembaruan diverifikasi checksum-nya oleh electron-updater sebelum dipasang.
// Sesi login dan pengaturan di folder data pengguna tidak disentuh proses ini.
let autoUpdater = null;
function sendUpdateStatus(status) {
  if (win && !win.isDestroyed()) win.webContents.send('update-status', status);
}
function setupAutoUpdate() {
  if (!app.isPackaged) return;
  try {
    autoUpdater = require('electron-updater').autoUpdater;
  } catch (_) { return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => sendUpdateStatus({ state: 'checking' }));
  autoUpdater.on('update-available', info =>
    sendUpdateStatus({ state: 'downloading', version: info.version, percent: 0 }));
  autoUpdater.on('download-progress', p =>
    sendUpdateStatus({ state: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', info =>
    sendUpdateStatus({ state: 'downloaded', version: info.version }));
  autoUpdater.on('update-not-available', () => sendUpdateStatus({ state: 'none' }));
  // Gagal memeriksa (mis. belum ada rilis atau tidak ada jaringan) tidak
  // mengganggu pengguna; banner disembunyikan dan dicoba lagi saat aplikasi dibuka berikutnya.
  autoUpdater.on('error', () => sendUpdateStatus({ state: 'error' }));
  const check = () => { autoUpdater.checkForUpdates().catch(() => {}); };
  setTimeout(check, 3000);
  setInterval(check, 6 * 60 * 60 * 1000);
}
ipcMain.on('install-update', () => {
  if (autoUpdater) autoUpdater.quitAndInstall(false, true);
});

app.whenReady().then(() => { ensureStableFileName(); createWindow(); repairShortcuts(); setupAutoUpdate(); });
app.on('window-all-closed', () => app.quit());
