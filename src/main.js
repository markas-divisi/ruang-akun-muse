const { app, BrowserWindow, WebContentsView, session, ipcMain, shell, dialog, nativeImage, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Nama tampil baru Ruang Kreatif, tetapi folder data lama dipertahankan
// persis agar akun, sesi login, dan pengaturan pengguna tetap terbawa.
app.setName('Ruang Kreatif');
app.setPath('userData', path.join(app.getPath('appData'), 'ruang-akun-muse'));
const HOME_URL = 'https://muse.ai';
// Layanan AI yang bisa ditambah sebagai akun. Tiap akun membuka situs
// resmi layanannya di sesi login terpisah; kata sandi tidak disimpan
// aplikasi. Navigasi di domain layanan + halaman login terkait tetap di
// dalam aplikasi, tautan keluar lain dibuka di browser bawaan.
const SERVICE_COLORS = { muse:'#7c3aed', gemini:'#4285f4', claude:'#d97757', chatgpt:'#10a37f' };
const OTHER_COLORS = ['#0e9594','#d64570','#e07b24','#2563eb','#b8860b','#5b8c5a'];
const SERVICES = {
  muse:    { label: 'Muse',    url: 'https://muse.ai',
             hosts: ['muse.ai', 'meta.com', 'facebook.com'] },
  gemini:  { label: 'Gemini',  url: 'https://gemini.google.com',
             hosts: ['gemini.google.com', 'google.com', 'googleusercontent.com', 'gstatic.com'] },
  claude:  { label: 'Claude',  url: 'https://claude.ai',
             hosts: ['claude.ai', 'anthropic.com', 'accounts.google.com'] },
  chatgpt: { label: 'ChatGPT', url: 'https://chatgpt.com',
             hosts: ['chatgpt.com', 'openai.com', 'accounts.google.com',
                     'login.microsoftonline.com', 'appleid.apple.com'] },
  lainnya: { label: 'Lainnya', url: '', hosts: [] }
};
const AUTH_HOSTS = ['accounts.google.com', 'login.microsoftonline.com', 'appleid.apple.com'];
function accountUrl(a) {
  if (a.url) return a.url;
  const svc = SERVICES[a.service] || SERVICES.muse;
  return svc.url || HOME_URL;
}
function hostAllowed(account, url) {
  let host;
  try { host = new URL(url).hostname.toLowerCase(); } catch (_) { return false; }
  const svc = SERVICES[account.service] || SERVICES.muse;
  const hosts = svc.hosts.slice();
  if (account.service === 'lainnya' || !SERVICES[account.service]) {
    try { hosts.push(new URL(accountUrl(account)).hostname.toLowerCase()); } catch (_) {}
    hosts.push(...AUTH_HOSTS);
  }
  return hosts.some(h => host === h || host.endsWith('.' + h));
}
function normalizeAccount(a) {
  const out = Object.assign({ icon: (a.name || '?').trim().charAt(0).toUpperCase(), zoom: 1 }, a);
  if (!SERVICES[out.service]) out.service = out.url ? 'lainnya' : 'muse';
  if (!out.url) out.url = SERVICES[out.service].url || HOME_URL;
  return out;
}

// Tema aplikasi diteruskan ke halaman layanan: prefers-color-scheme lewat
// nativeTheme, plus penanda tema umum (kelas dark, data-theme, localStorage
// theme) agar tampilan Muse ikut gelap/terang mengikuti saklar aplikasi.
function applyThemeToView(view) {
  if (!view || view.webContents.isDestroyed()) return;
  const dark = settings.theme === 'dark';
  const js = `(() => { const dark = ${dark};
    try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch (_) {}
    const el = document.documentElement;
    el.classList.toggle('dark', dark);
    el.classList.toggle('light', !dark);
    el.setAttribute('data-theme', dark ? 'dark' : 'light');
    el.style.colorScheme = dark ? 'dark' : 'light';
  })()`;
  view.webContents.executeJavaScript(js).catch(() => {});
}
function applyThemeEverywhere() {
  nativeTheme.themeSource = settings.theme === 'dark' ? 'dark' : 'light';
  for (const view of views.values()) applyThemeToView(view);
}

const SIDEBAR = 372;
const TOPBAR = 72;
let win = null;
let views = new Map();
let accounts = [];
let activeId = null;
let settings = { theme: 'light', window: { width: 1400, height: 900 }, permissions: {}, sidebar: 372, iconSize: 'sedang' };
let overlayOpen = false;
let statusMap = {};

const DEFAULT_ACCOUNTS = [
  { id: 'no-name-1', name: 'No Name', service: 'muse', color: SERVICE_COLORS.muse, icon: 'N', zoom: 1 },
  { id: 'no-name-2', name: 'No Name', service: 'muse', color: SERVICE_COLORS.muse, icon: 'N', zoom: 1 }
];

function configPath() { return path.join(app.getPath('userData'), 'accounts.json'); }
function loadConfig() {
  try {
    const data = JSON.parse(fs.readFileSync(configPath(), 'utf8'));
    if (Array.isArray(data.accounts) && data.accounts.length) accounts = data.accounts;
    if (data.settings) settings = Object.assign(settings, data.settings);
  } catch (_) {}
  if (!accounts.length) accounts = DEFAULT_ACCOUNTS.slice();
  // Migrasi sekali: akun bawaan lama yang belum pernah dipakai diganti
  // dua No Name agar pengguna login dan menata namanya sendiri.
  const oldNames = ['Hub Hesoyam','Divisi','Thehunter','Kuliahonline','Jejak Atsar','Serabutan','Non Teks','Youtube Sound Alam','Microstok','Website','Konten 3D'];
  if (!settings.noNameMigrated && accounts.length && accounts.every(a => oldNames.includes(a.name))) {
    accounts = DEFAULT_ACCOUNTS.slice();
  }
  settings.noNameMigrated = true;
  accounts = accounts.map(normalizeAccount);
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
const iconCache = {};
function iconDataUrl(account) {
  if (!account.iconImage) return '';
  const file = path.join(app.getPath('userData'), 'icons', account.iconImage);
  try {
    const mtime = fs.statSync(file).mtimeMs;
    if (!iconCache[account.id] || iconCache[account.id].mtime !== mtime) {
      iconCache[account.id] = { mtime, data: 'data:image/png;base64,' + fs.readFileSync(file).toString('base64') };
    }
    return iconCache[account.id].data;
  } catch (_) { return ''; }
}
function sendState() {
  if (!win) return;
  const accountsOut = orderedAccounts().map(a => Object.assign({}, a, { iconImg: iconDataUrl(a) }));
  win.webContents.send('state', { accounts: accountsOut, activeId, theme: settings.theme, statusMap, version: app.getVersion(), iconSize: settings.iconSize || 'sedang', sidebar: settings.sidebar || 372 });
}
function layout() {
  if (!win) return;
  const [w, h] = win.getContentSize();
  const sb = settings.sidebar || SIDEBAR;
  for (const [id, view] of views) {
    view.setBounds({ x: sb, y: TOPBAR, width: Math.max(200, w - sb), height: Math.max(200, h - TOPBAR) });
    view.setVisible(id === activeId && !overlayOpen);
    // Room latar belakang diturunkan laju gambarnya agar tidak
    // membebani room yang sedang dipakai.
    if (view.webContents && !view.webContents.isDestroyed())
      view.webContents.setFrameRate(id === activeId ? 60 : 1);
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
  // Sebagian situs (mis. Claude) menampilkan halaman kosong untuk
  // identitas Electron; pakai identitas Chrome biasa.
  view.webContents.setUserAgent('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0');
  let retried = false;
  view.webContents.on('did-fail-load', (_e, code, _desc, _url, isMain) => {
    if (isMain && code !== -3 && !retried) {
      retried = true;
      setTimeout(() => { if (view.webContents && !view.webContents.isDestroyed()) view.webContents.loadURL(accountUrl(account)); }, 1500);
    }
  });
  view.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url) && hostAllowed(account, url)) view.webContents.loadURL(url);
    else if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  view.webContents.on('will-navigate', (e, url) => {
    if (/^https?:\/\//.test(url) && !hostAllowed(account, url)) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });
  view.webContents.on('did-navigate', () => { touch(account.id); sendState(); });
  view.webContents.on('did-finish-load', () => { applyThemeToView(view); touch(account.id); pollAccount(account); });
  view.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape' && !overlayOpen) {
      activeId = null; layout(); sendState();
      if (win) win.webContents.focus();
    }
  });
  view.webContents.on('zoom-changed', (_e, direction) => {
    const acc = accounts.find(a => a.id === account.id); if (!acc) return;
    acc.zoom = Math.min(1.6, Math.max(0.6, (acc.zoom || 1) + (direction === 'in' ? 0.1 : -0.1)));
    view.webContents.setZoomFactor(acc.zoom); saveConfig();
  });
  view.webContents.loadURL(accountUrl(account));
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
const SCRAPE = `(async () => {
  const text = document.body ? document.body.innerText : '';
  const isLogin = !!document.querySelector('input[type="password"]')
    || !document.querySelector('textarea, [contenteditable="true"]');
  const btnEls = Array.from(document.querySelectorAll('button, [role="button"]'))
    .filter(el => el.offsetParent !== null || el.getClientRects().length);
  const buttons = btnEls.map(el => (el.innerText || el.textContent || '').trim().toLowerCase());
  const hasApprove = buttons.some(b => /^(setujui|approve|izinkan|allow)$/.test(b));
  const hasDecline = buttons.some(b => /^(tolak|decline|deny|jangan izinkan)$/.test(b));
  const approval = !isLogin && hasApprove && hasDecline;
  // Sedang bekerja: tombol berhenti tampil, atau frasa status, atau
  // indikator mengetik. Tombol berhenti adalah tanda paling pasti.
  const stopBtn = btnEls.some(el => {
    const label = ((el.getAttribute('aria-label') || '') + ' ' + (el.title || '') + ' ' + (el.innerText || '')).toLowerCase();
    return /(hentikan|berhenti|stop|cancel generation|batalkan)/.test(label);
  });
  const typing = !!document.querySelector('[class*="typing" i], [class*="thinking" i], [data-testid*="typing" i], [aria-label*="mengetik" i], [aria-label*="typing" i]');
  const working = !isLogin && (stopBtn || typing ||
    /(sedang bekerja|sedang mengetik|sedang berpikir|working on|thinking|is working|menjalankan tugas)/i.test(text));
  // Kuota: persen terpakai kartu Penggunaan. Teks itu hanya ada di
  // halaman Penggunaan, jadi selain teks halaman, tanya data penggunaan
  // yang sama yang dimuat situs (sumber daya jaringan halaman ini dan
  // jalur data umum), memakai sesi login akun itu sendiri.
  const allText = document.body ? document.body.textContent : '';
  let quota = '';
  const m = allText.match(/(\d{1,3})\s*%\s*(?:digunakan|used)/i);
  if (m) quota = m[1] + '%';
  if (!quota && window.__rkQuota && Date.now() - window.__rkQuotaAt < 60000) quota = window.__rkQuota;
  if (!quota && !isLogin) {
    const parse = (txt) => {
      const mm = String(txt).match(/(\d{1,3})\s*%\s*(?:digunakan|used)/i);
      if (mm) return mm[1] + '%';
      try {
        const walk = (o) => {
          if (!o || typeof o !== 'object') return '';
          for (const [k, v] of Object.entries(o)) {
            if (typeof v === 'number' && /(percent|percentage|utilization|usage_ratio|used_ratio)/i.test(k)) {
              const pct = v <= 1 ? Math.round(v * 100) : Math.round(v);
              if (pct >= 0 && pct <= 100) return pct + '%';
            }
            const r = walk(v); if (r) return r;
          }
          return '';
        };
        return walk(JSON.parse(txt));
      } catch (_) { return ''; }
    };
    const seen = new Set();
    const urls = [];
    try {
      for (const e of performance.getEntriesByType('resource')) {
        if (/(usage|subscription|billing|quota|allowance|credits)/i.test(e.name) && !seen.has(e.name)) {
          seen.add(e.name); urls.push(e.name);
        }
      }
    } catch (_) {}
    for (const p of ['/api/usage','/api/subscription','/api/subscriptions','/api/billing/usage','/api/account/usage','/api/me/usage','/api/credits','/api/quota','/api/allowance','/api/subscription/status']) {
      urls.push(location.origin + p);
    }
    for (const u of urls.slice(0, 14)) {
      try {
        const res = await fetch(u, { credentials: 'include', headers: { accept: 'application/json' } });
        if (!res.ok) continue;
        quota = parse(await res.text());
        if (quota) break;
      } catch (_) {}
    }
  }
  if (quota) { window.__rkQuota = quota; window.__rkQuotaAt = Date.now(); }
  const resetMatch = allText.match(/(?:diatur ulang|reset|resets)[^\n]{0,40}/i);
  return { approval, working, isLogin, quota, reset: resetMatch ? resetMatch[0].trim() : '' };
})()`;
async function pollAccount(account) {
  const view = views.get(account.id);
  if (!view) return;
  // Status/kuota/reset/lencana persetujuan khusus akun Muse. Layanan
  // lain hanya status dasar jujur, tanpa tanda yang bisa palsu.
  if ((account.service || 'muse') !== 'muse') {
    const prev = statusMap[account.id] || {};
    let st = prev.state || 'idle';
    try {
      const r = await view.webContents.executeJavaScript(`(() => {
        const pw = !!document.querySelector('input[type="password"]');
        const loginUrl = /login|signin|sign-in|auth/i.test(location.href);
        const box = !!document.querySelector('textarea, [contenteditable="true"]');
        return { isLogin: pw || (loginUrl && !box) };
      })()`, true);
      st = r.isLogin ? 'login' : 'idle';
    } catch (_) {}
    statusMap[account.id] = { state: st, badge: '', quota: '', reset: '',
      lastActivity: prev.lastActivity || Date.now() };
    if (st !== prev.state) sendState();
    return;
  }
  try {
    const r = await view.webContents.executeJavaScript(SCRAPE, true);
    const prev = statusMap[account.id] || { state: 'idle', badge: '', lastActivity: Date.now() };
    const state = r.isLogin ? 'login' : r.approval ? 'approval' : r.working ? 'working' : prev.state === 'working' ? 'done' : 'idle';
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
        if (process.env.RUANG_SCREENSHOT_JS) {
          try { await win.webContents.executeJavaScript(process.env.RUANG_SCREENSHOT_JS, true); } catch (_) {}
          await new Promise(r => setTimeout(r, 700));
        }
        const img = await win.webContents.capturePage();
        fs.writeFileSync(process.env.RUANG_SCREENSHOT, img.toPNG());
        app.quit();
      }, 2500);
    }
  });
  setInterval(pollAll, 15000);
}

ipcMain.on('activate', (_e, id) => activate(id));
ipcMain.on('reload', () => { const v = views.get(activeId); if (v && v.webContents && !v.webContents.isDestroyed()) v.webContents.reload(); });
ipcMain.on('home', () => {
  const v = views.get(activeId);
  const acc = accounts.find(a => a.id === activeId);
  if (v && v.webContents && acc) v.webContents.loadURL(accountUrl(acc));
});
ipcMain.on('toggle-theme', () => {
  settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
  saveConfig(); sendState(); applyThemeEverywhere();
});
ipcMain.handle('add-account', async (_e, name, service, rawUrl) => {
  const clean = String(name || '').trim().slice(0, 40);
  if (!clean) return 'nama-kosong';
  const svcKey = SERVICES[service] ? service : 'muse';
  let url = SERVICES[svcKey].url;
  if (svcKey === 'lainnya') {
    let input = String(rawUrl || '').trim();
    if (!input) return 'alamat-kosong';
    if (!/^https?:\/\//i.test(input)) input = 'https://' + input;
    try {
      const u = new URL(input);
      if (!u.hostname.includes('.')) return 'alamat-tidak-valid';
      url = u.href;
    } catch (_) { return 'alamat-tidak-valid'; }
  }
  const id = 'akun-' + Date.now().toString(36);
  accounts.push({ id, name: clean, service: svcKey, url,
    color: SERVICE_COLORS[svcKey] || OTHER_COLORS[accounts.filter(a=>a.service==='lainnya').length % OTHER_COLORS.length],
    icon: clean.charAt(0).toUpperCase(), zoom: 1 });
  saveConfig(); ensureView(accounts[accounts.length - 1]); activate(id);
  return 'ok';
});
ipcMain.handle('update-account', async (_e, id, patch) => {
  const acc = accounts.find(a => a.id === id);
  if (!acc) return;
  if (patch.name) { acc.name = String(patch.name).trim().slice(0, 40) || acc.name;
    if (!acc.iconImage) acc.icon = acc.name.charAt(0).toUpperCase(); }
  if (patch.service && SERVICES[patch.service]) {
    acc.service = patch.service;
    let url = SERVICES[patch.service].url;
    if (patch.service === 'lainnya') {
      let input = String(patch.url || '').trim();
      if (!input) return 'alamat-kosong';
      if (!/^https?:\/\//i.test(input)) input = 'https://' + input;
      try { const u = new URL(input); if (!u.hostname.includes('.')) return 'alamat-tidak-valid'; url = u.href; }
      catch (_) { return 'alamat-tidak-valid'; }
    }
    acc.url = url;
    acc.color = SERVICE_COLORS[patch.service] || OTHER_COLORS[accounts.filter(a=>a.service==='lainnya').length % OTHER_COLORS.length];
    delete statusMap[id];
    const v = views.get(id); if (v) v.webContents.loadURL(url);
  }
  if (patch.color) acc.color = patch.color;
  if (patch.icon) {
    acc.icon = String(patch.icon).trim().slice(0, 2) || acc.icon;
    delete acc.iconImage; delete iconCache[id];
  }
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
  try { fs.unlinkSync(path.join(app.getPath('userData'), 'icons', id + '.png')); } catch (_) {}
  accounts = accounts.filter(a => a.id !== id);
  delete statusMap[id];
  if (activeId === id) activeId = null;
  saveConfig(); layout(); sendState();
});
ipcMain.handle('pick-icon', async (_e, id) => {
  const acc = accounts.find(a => a.id === id);
  if (!acc) return 'gagal';
  const picked = dialog.showOpenDialogSync(win, {
    title: 'Pilih foto/ikon untuk ' + acc.name,
    filters: [{ name: 'Gambar', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }],
    properties: ['openFile']
  });
  if (!picked || !picked.length) return 'batal';
  try {
    let img = nativeImage.createFromPath(picked[0]);
    if (img.isEmpty()) return 'gagal';
    // Salin + kecilkan ke folder data aplikasi agar file asli dipindah
    // atau dihapus tidak merusak ikon, dan terbawa antar pembaruan.
    const size = img.getSize();
    const side = Math.min(size.width, size.height);
    img = img.crop({ x: Math.floor((size.width - side) / 2), y: Math.floor((size.height - side) / 2), width: side, height: side })
             .resize({ width: 256, height: 256 });
    const dir = path.join(app.getPath('userData'), 'icons');
    fs.mkdirSync(dir, { recursive: true });
    const name = id + '.png';
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    acc.iconImage = name;
    delete iconCache[id];
    saveConfig(); sendState();
    return 'ok';
  } catch (_) { return 'gagal'; }
});
ipcMain.handle('clear-icon', async (_e, id) => {
  const acc = accounts.find(a => a.id === id);
  if (!acc) return;
  delete acc.iconImage; delete iconCache[id];
  try { fs.unlinkSync(path.join(app.getPath('userData'), 'icons', id + '.png')); } catch (_) {}
  saveConfig(); sendState();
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
      accounts = data.accounts.map(normalizeAccount);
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
ipcMain.on('deactivate', () => { activeId = null; layout(); sendState(); });
ipcMain.on('overlay', (_e, open) => { overlayOpen = !!open; layout(); });
ipcMain.on('set-sidebar', (_e, w) => { settings.sidebar = Math.min(520, Math.max(280, Math.round(w))); saveConfig(); layout(); });
ipcMain.on('set-icon-size', (_e, size) => { settings.iconSize = ['kecil','sedang','besar'].includes(size) ? size : 'sedang'; saveConfig(); sendState(); });
ipcMain.on('reload-all', () => { for (const v of views.values()) if (v && v.webContents && !v.webContents.isDestroyed()) v.webContents.reload(); });
ipcMain.on('check-update', () => {
  if (!app.isPackaged || !autoUpdater) { sendUpdateStatus({ state: 'none' }); return; }
  sendUpdateStatus({ state: 'checking' });
  autoUpdater.checkForUpdates().catch(() => sendUpdateStatus({ state: 'error' }));
});
ipcMain.handle('logout-account', async (_e, id) => {
  const acc = accounts.find(a => a.id === id); if (!acc) return;
  const { response } = await dialog.showMessageBox(win, {
    type: 'question', buttons: ['Batal', 'Keluar dari akun ini'], defaultId: 0, cancelId: 0,
    message: 'Keluar dari "' + acc.name + '"?',
    detail: 'Sesi login akun ini di aplikasi dihapus, akunnya tetap ada di daftar. Login lagi seperti biasa untuk masuk kembali.'
  });
  if (response !== 1) return;
  await session.fromPartition('persist:akun-' + id).clearStorageData();
  delete statusMap[id];
  const v = views.get(id); if (v) v.webContents.loadURL(accountUrl(acc));
  sendState();
});
ipcMain.handle('clear-account-data', async (_e, id) => {
  const acc = accounts.find(a => a.id === id); if (!acc) return;
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Batal', 'Hapus data akun ini'], defaultId: 0, cancelId: 0,
    message: 'Hapus semua data "' + acc.name + '" di aplikasi?',
    detail: 'Sesi login, cache, dan foto ikon akun ini dihapus bersih seperti baru. Akunnya tetap ada di daftar, akun lain tidak terpengaruh.'
  });
  if (response !== 1) return;
  const ses = session.fromPartition('persist:akun-' + id);
  await ses.clearStorageData(); await ses.clearCache();
  delete acc.iconImage; delete iconCache[id]; delete statusMap[id];
  try { fs.unlinkSync(path.join(app.getPath('userData'), 'icons', id + '.png')); } catch (_) {}
  saveConfig();
  const v = views.get(id); if (v) v.webContents.loadURL(accountUrl(acc));
  sendState();
});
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
