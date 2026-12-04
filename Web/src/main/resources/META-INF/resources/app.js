(function () {
  'use strict';

  const C = window.SkyVaultCrypto;

  const IDLE_TIMEOUT_MS = 10 * 60 * 1000;
  const IDLE_CHECK_INTERVAL_MS = 5000;
  const PREVIEW_TEXT_LIMIT = 512 * 1024;

  const THEMES = ['mono', 'nord', 'forest', 'amber'];

  const PLANS = [
    {
      id: 'free',
      name: 'Free',
      storage: '5 GB',
      tagline: 'A private drive for everyday files.',
      features: ['5 GB encrypted storage', 'Zero-knowledge encryption', 'All devices and color themes',
        'Trash and restore']
    },
    {
      id: 'plus',
      name: 'Plus',
      storage: '200 GB',
      recommended: true,
      tagline: 'More room for photos, documents and backups.',
      features: ['200 GB encrypted storage', 'Everything in Free', 'Room for photos and backups',
        'The same zero-knowledge privacy']
    },
    {
      id: 'pro',
      name: 'Pro',
      storage: '1 TB',
      tagline: 'A full encrypted archive in the cloud.',
      features: ['1 TB encrypted storage', 'Everything in Plus', 'Built for large archives',
        'The same zero-knowledge privacy']
    }
  ];

  const VIEW_TITLES = {
    home: 'My Drive',
    computers: 'Computers',
    documents: 'Documents',
    images: 'Images',
    videos: 'Videos',
    music: 'Music',
    recent: 'Recent',
    starred: 'Starred',
    trash: 'Trash',
    storage: 'Storage',
    settings: 'Settings'
  };

  const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif', 'heic', 'heif', 'tiff', 'tif'];
  const VIDEO_EXT = ['mp4', 'webm', 'mkv', 'mov', 'avi', 'm4v'];
  const AUDIO_EXT = ['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'opus', 'wma'];
  const ARCHIVE_EXT = ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz'];
  const TEXT_EXT = ['txt', 'md', 'json', 'csv', 'log', 'xml', 'yaml', 'yml', 'html', 'css', 'js', 'ts',
    'java', 'sql', 'sh', 'bat', 'ps1', 'ini', 'cfg', 'conf', 'tex', 'rtf'];
  const DOCUMENT_EXT = ['pdf', 'doc', 'docx', 'odt', 'rtf', 'txt', 'md', 'xls', 'xlsx', 'ods', 'csv',
    'ppt', 'pptx', 'odp', 'json', 'xml', 'yaml', 'yml', 'log', 'tex'];

  const CATEGORY_EXTENSIONS = {
    documents: DOCUMENT_EXT,
    images: IMAGE_EXT,
    videos: VIDEO_EXT,
    music: AUDIO_EXT
  };

  const GALLERY_VIEWS = ['images', 'videos', 'music'];
  const THUMBNAIL_LIMITS = {
    image: 48 * 1024 * 1024,
    video: 96 * 1024 * 1024,
    audio: 32 * 1024 * 1024
  };
  const THUMBNAIL_MAX_EDGE = 720;
  const THUMBNAIL_CONCURRENCY = 2;
  const THUMBNAIL_CACHE_LIMIT = 80;

  const MIME_BY_EXT = {
    txt: 'text/plain;charset=utf-8', md: 'text/markdown;charset=utf-8', json: 'application/json',
    csv: 'text/csv;charset=utf-8', html: 'text/html;charset=utf-8', css: 'text/css;charset=utf-8',
    js: 'text/javascript;charset=utf-8', xml: 'application/xml',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
    bmp: 'image/bmp', svg: 'image/svg+xml', avif: 'image/avif', heic: 'image/heic',
    tiff: 'image/tiff', tif: 'image/tiff',
    mp4: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mov: 'video/quicktime',
    avi: 'video/x-msvideo', m4v: 'video/mp4',
    mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', m4a: 'audio/mp4',
    aac: 'audio/aac', opus: 'audio/opus', wma: 'audio/x-ms-wma',
    pdf: 'application/pdf',
    zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed',
    tar: 'application/x-tar', gz: 'application/gzip', bz2: 'application/x-bzip2', xz: 'application/x-xz'
  };

  const dateFormatter = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const dayFormatter = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' });

  const state = {
    user: null,
    files: [],
    trash: [],
    view: 'home',
    path: '',
    search: '',
    typeFilter: 'all',
    sort: 'name-asc',
    viewMode: 'list',
    loading: false,
    inApp: false,
    selectedHash: null,
    authMode: 'login',
    sessionStartedAt: null,
    uploading: false,
    previewUrl: null,
    planChanging: false,
    pendingPlan: null,
    planExpired: false
  };

  let modalResolver = null;
  let modalAllowEmpty = false;
  let menuActions = [];
  let notifyTimer = null;
  let idleTimer = null;
  let lastActivityAt = 0;
  let themeSaveQueue = Promise.resolve();
  let recoveryAckMemory = new Set();

  const thumbnailReady = new Map();
  const thumbnailFailed = new Set();
  const thumbnailPromises = new Map();
  const thumbnailQueued = new Set();
  const thumbnailOrder = [];
  const thumbnailQueue = [];
  let thumbnailObserver = null;
  let thumbnailObserverTimer = null;
  let thumbnailActive = 0;
  let thumbnailEpoch = 0;
  let thumbnailCacheEpoch = 0;

  function applyTheme(name, persist) {
    const theme = THEMES.indexOf(name) >= 0 ? name : 'mono';
    document.documentElement.dataset.theme = theme;

    document.querySelectorAll('[data-theme-option]').forEach((button) => {
      button.setAttribute('aria-checked', button.dataset.themeOption === theme ? 'true' : 'false');
    });

    if (persist) {
      try {
        localStorage.setItem('skyvaultTheme', theme);
      } catch (error) {
        // Private mode or blocked storage: the theme still applies to this tab.
      }
    }
  }

  function setThemeMenu(open) {
    $('themeMenu').hidden = !open;
    $('themeButton').setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function persistTheme(theme) {
    if (!state.inApp) {
      return;
    }

    themeSaveQueue = themeSaveQueue
      .catch(() => {})
      .then(async () => {
        const payload = await C.encryptSettings({ theme });
        await api('/api/auth/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      })
      .catch((error) => {
        if (!error || error.status !== 401) {
          notify('Theme saved only in this browser. The encrypted account setting could not be updated.', 'error');
        }
      });
  }

  async function applyProfileTheme(profile) {
    if (!profile) {
      return;
    }

    if (!profile.encryptedSettings || !profile.settingsIv) {
      // Upgrade path: move a theme chosen before encrypted settings existed into the account.
      let cached = null;
      try {
        cached = localStorage.getItem('skyvaultTheme');
      } catch (error) {
        cached = null;
      }
      if (cached && THEMES.indexOf(cached) >= 0) {
        persistTheme(cached);
      }
      return;
    }

    try {
      const settings = await C.decryptSettings(profile.encryptedSettings, profile.settingsIv);
      if (settings && THEMES.indexOf(settings.theme) >= 0) {
        applyTheme(settings.theme, true);
      }
    } catch (error) {
      // Keep the cached theme when the account settings cannot be decrypted.
    }
  }

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function recoveryAckKey(userId) {
    return 'skyvaultRecoveryAck:' + String(userId);
  }

  function isRecoveryAcknowledged(userId) {
    if (userId == null) {
      return false;
    }
    const id = String(userId);
    if (recoveryAckMemory.has(id)) {
      return true;
    }
    try {
      return localStorage.getItem(recoveryAckKey(id)) === '1';
    } catch (error) {
      return false;
    }
  }

  function acknowledgeRecovery(userId) {
    if (userId == null) {
      return;
    }
    const id = String(userId);
    recoveryAckMemory.add(id);
    try {
      localStorage.setItem(recoveryAckKey(id), '1');
    } catch (error) {
      // Storage can be blocked; the in-memory flag still covers this session.
    }
  }

  function updateRecoveryBanner() {
    const banner = $('recoveryBanner');
    if (!banner) {
      return;
    }
    banner.hidden = !state.inApp
      || !state.user
      || isRecoveryAcknowledged(state.user.userId);
  }

  function enhancePasswordFields() {
    document.querySelectorAll('input[type="password"]').forEach((input) => {
      if (input.dataset.passwordEnhanced === 'true' || !input.parentNode) {
        return;
      }
      const wasHidden = input.hidden;
      const wrapper = document.createElement('div');
      wrapper.className = 'password-wrap';
      wrapper.hidden = wasHidden;
      input.hidden = false;
      input.parentNode.insertBefore(wrapper, input);
      wrapper.appendChild(input);

      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'password-toggle';
      toggle.dataset.passwordToggle = input.id;
      toggle.setAttribute('aria-label', 'Show password');
      toggle.setAttribute('aria-pressed', 'false');
      toggle.title = 'Show password';
      toggle.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-eye"></use></svg>';
      wrapper.appendChild(toggle);
      input.dataset.passwordEnhanced = 'true';
    });
  }

  function resetPasswordVisibility() {
    document.querySelectorAll('[data-password-toggle]').forEach((button) => {
      const input = document.getElementById(button.dataset.passwordToggle);
      if (!input) {
        return;
      }
      input.type = 'password';
      button.setAttribute('aria-label', 'Show password');
      button.setAttribute('aria-pressed', 'false');
      button.title = 'Show password';
      const use = button.querySelector('use');
      if (use) {
        use.setAttribute('href', '#i-eye');
      }
    });
  }

  function togglePasswordVisibility(button) {
    const input = document.getElementById(button.dataset.passwordToggle);
    if (!input) {
      return;
    }
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    button.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    button.setAttribute('aria-pressed', show ? 'true' : 'false');
    button.title = show ? 'Hide password' : 'Show password';
    const use = button.querySelector('use');
    if (use) {
      use.setAttribute('href', show ? '#i-eye-off' : '#i-eye');
    }
    input.focus();
  }

  function normalizePath(value) {
    return String(value || '')
      .replaceAll('\\', '/')
      .split('/')
      .map((part) => part.trim())
      .filter((part) => part && part !== '.' && part !== '..' && !part.includes('..'))
      .join('/');
  }

  function displayName(path) {
    const normalized = normalizePath(path);
    const index = normalized.lastIndexOf('/');
    return index < 0 ? normalized : normalized.slice(index + 1);
  }

  function parentPath(path) {
    const normalized = normalizePath(path);
    const index = normalized.lastIndexOf('/');
    return index < 0 ? '' : normalized.slice(0, index);
  }

  function joinPath(folder, name) {
    const cleanFolder = normalizePath(folder);
    const cleanName = String(name || '').replaceAll('/', ' ').replaceAll('\\', ' ').trim();
    return cleanFolder ? cleanFolder + '/' + cleanName : cleanName;
  }

  function isDirectChild(path, directory) {
    const normalized = normalizePath(path);
    const current = normalizePath(directory);
    if (!current) {
      return !normalized.includes('/');
    }
    if (!normalized.startsWith(current + '/')) {
      return false;
    }
    return !normalized.slice(current.length + 1).includes('/');
  }

  function sanitizeName(name) {
    return String(name || '')
      .replace(/[\\/]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 180);
  }

  function extensionOf(name) {
    const value = String(name || '');
    const index = value.lastIndexOf('.');
    return index > 0 ? value.slice(index + 1).toLowerCase() : '';
  }

  function plural(count, one, many) {
    return count === 1 ? one : many;
  }

  function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) {
      return value + ' B';
    }
    const units = ['KB', 'MB', 'GB', 'TB'];
    let size = value / 1024;
    let index = 0;
    while (size >= 1024 && index < units.length - 1) {
      size /= 1024;
      index += 1;
    }
    const digits = size >= 10 ? 0 : 1;
    return size.toLocaleString('en-US', { maximumFractionDigits: digits }) + ' ' + units[index];
  }

  function formatDate(value) {
    if (!value) {
      return '—';
    }
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : dateFormatter.format(date);
  }

  function formatDay(value) {
    if (!value) {
      return '—';
    }
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : dayFormatter.format(date);
  }

  function countLabel(count) {
    return count + ' ' + plural(count, 'item', 'items');
  }

  function iconFor(entry) {
    if (entry.isFolder) {
      return 'i-folder';
    }
    const ext = extensionOf(entry.name);
    if (IMAGE_EXT.includes(ext)) {
      return 'i-image-file';
    }
    if (VIDEO_EXT.includes(ext)) {
      return 'i-video-file';
    }
    if (AUDIO_EXT.includes(ext)) {
      return 'i-audio-file';
    }
    if (ARCHIVE_EXT.includes(ext)) {
      return 'i-archive-file';
    }
    if (TEXT_EXT.includes(ext) || DOCUMENT_EXT.includes(ext)) {
      return 'i-text-file';
    }
    return 'i-file';
  }

  function mimeFor(ext) {
    return MIME_BY_EXT[ext] || 'application/octet-stream';
  }

  function matchesCategory(name, view) {
    const allowed = CATEGORY_EXTENSIONS[view];
    return Boolean(allowed) && allowed.includes(extensionOf(name));
  }

  class ApiError extends Error {
    constructor(status, message, code) {
      super(message);
      this.status = status;
      this.code = code || null;
    }
  }

  const API_TIMEOUT_MS = 15000;

  async function api(url, options = {}, settings = {}) {
    const { timeoutMs = API_TIMEOUT_MS, ...fetchOptions } = options;
    const controller = new AbortController();
    let timedOut = false;
    const timer = timeoutMs > 0 ? setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs) : null;

    if (fetchOptions.signal) {
      if (fetchOptions.signal.aborted) {
        controller.abort();
      } else {
        fetchOptions.signal.addEventListener('abort', () => controller.abort(), { once: true });
      }
    }

    let response;
    try {
      response = await fetch(url, {
        cache: 'no-store',
        credentials: 'same-origin',
        ...fetchOptions,
        signal: controller.signal
      });
    } catch (error) {
      if (timedOut) {
        throw new ApiError(0,
          'The server did not respond in time. Reload the page (Ctrl+F5), check that SkyVault is running, and try again.');
      }
      if (error && error.name === 'AbortError') {
        throw error;
      }
      throw new ApiError(0, 'Could not reach the server. Check the connection and try again.');
    } finally {
      if (timer !== null) {
        clearTimeout(timer);
      }
    }

    if (response.status === 401 && !settings.allow401) {
      expireSession();
      throw new ApiError(401, 'Session expired.');
    }

    if (!response.ok) {
      let message = 'The operation failed (' + response.status + ').';
      let code = null;
      try {
        const payload = await response.json();
        if (payload && payload.message) {
          message = payload.message;
        }
        if (payload && payload.code) {
          code = payload.code;
        }
      } catch (ignored) {
      }
      if (code === 'PLAN_EXPIRED') {
        markPlanExpired();
      }
      throw new ApiError(response.status, message, code);
    }

    if (response.status === 204) {
      return null;
    }

    const type = response.headers.get('content-type') || '';
    return type.includes('application/json') ? response.json() : response;
  }

  function uploadWithProgress(form, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/files');
      xhr.withCredentials = true;
      xhr.responseType = 'text';
      xhr.upload.addEventListener('progress', (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress(event.loaded, event.total);
        }
      });
      xhr.addEventListener('load', () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(xhr.responseText ? JSON.parse(xhr.responseText) : null);
          } catch (error) {
            resolve(null);
          }
          return;
        }
        let message = 'The operation failed (' + xhr.status + ').';
        let code = null;
        try {
          const payload = JSON.parse(xhr.responseText);
          if (payload && payload.message) {
            message = payload.message;
          }
          if (payload && payload.code) {
            code = payload.code;
          }
        } catch (error) {
        }
        if (xhr.status === 401) {
          expireSession();
        }
        if (code === 'PLAN_EXPIRED') {
          markPlanExpired();
        }
        reject(new ApiError(xhr.status, message, code));
      });
      xhr.addEventListener('error', () => {
        reject(new ApiError(0, 'Could not reach the server. Check the connection and try again.'));
      });
      xhr.addEventListener('abort', () => {
        reject(new ApiError(0, 'Upload canceled.'));
      });
      xhr.addEventListener('timeout', () => {
        reject(new ApiError(0, 'The upload timed out.'));
      });
      xhr.send(form);
    });
  }

  async function fetchProfile() {
    try {
      const response = await fetch('/api/auth/me', { cache: 'no-store', credentials: 'same-origin' });
      if (!response.ok) {
        return null;
      }
      return await response.json();
    } catch (error) {
      return null;
    }
  }

  function notify(message, kind = 'info') {
    let toast = $('appToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'appToast';
      toast.className = 'app-toast';
      toast.setAttribute('role', 'status');
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.dataset.kind = kind;
    toast.hidden = false;
    clearTimeout(notifyTimer);
    notifyTimer = setTimeout(() => {
      toast.hidden = true;
    }, 4600);
  }

  function markPlanExpired() {
    if (!state.inApp || !state.user || state.user.planActive === false) {
      return;
    }
    state.user.planActive = false;
    state.planExpired = true;
    state.view = 'settings';
    state.path = '';
    state.loading = false;
    updateAccountUI();
    render();
    notify('Your plan has expired. The account is disabled until you choose a plan again.', 'error');
  }

  function showAuthMessage(message) {
    const element = $('authMessage');
    element.textContent = message;
    element.hidden = false;
  }

  function hideAuthMessage() {
    $('authMessage').hidden = true;
  }

  function setAuthMode(mode) {
    state.authMode = mode === 'register' ? 'register' : 'login';
    document.querySelectorAll('[data-auth-mode]').forEach((button) => {
      button.classList.toggle('active', button.dataset.authMode === state.authMode);
    });
    $('authTitle').textContent = state.authMode === 'register' ? 'Create account' : 'Sign in';
    $('authSubmit').textContent = state.authMode === 'register' ? 'Create account' : 'Sign in';
    const registering = state.authMode === 'register';
    $('authPassword').autocomplete = registering ? 'new-password' : 'current-password';
    $('authPassword').value = '';
    $('authPasswordConfirmLabel').hidden = !registering;
    const confirmInput = $('authPasswordConfirm');
    const confirmWrap = confirmInput.closest('.password-wrap');
    if (confirmWrap) {
      confirmWrap.hidden = !registering;
    }
    confirmInput.hidden = false;
    confirmInput.value = '';
    confirmInput.autocomplete = 'new-password';
    $('authHint').hidden = !registering;
    $('authHint').textContent = 'Your password protects the entire drive. Minimum 10 characters. Keep your recovery card offline: it lets you set a new password if you forget this one.';
    $('recoveryLink').hidden = registering;
    resetPasswordVisibility();
    hideAuthMessage();
  }

  function setBusy(busy, label) {
    $('authSubmit').disabled = busy;
    $('authSubmit').textContent = busy
      ? (label || 'Processing...')
      : (state.authMode === 'register' ? 'Create account' : 'Sign in');
    $('authEmail').disabled = busy;
    $('authPassword').disabled = busy;
    $('authPasswordConfirm').disabled = busy;
  }

  async function handleAuthSubmit(event) {
    event.preventDefault();
    hideAuthMessage();

    const email = $('authEmail').value.trim().toLowerCase();
    const password = $('authPassword').value;

    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      showAuthMessage('Enter a valid email address.');
      return;
    }
    if (!password) {
      showAuthMessage('Enter your master password.');
      return;
    }
    if (state.authMode === 'register' && password.length < 10) {
      showAuthMessage('The password must be at least 10 characters long.');
      return;
    }
    if (state.authMode === 'register' && password !== $('authPasswordConfirm').value) {
      showAuthMessage('The passwords do not match. Type the master password again.');
      return;
    }

    setBusy(true, 'Deriving key...');
    try {
      if (state.authMode === 'register') {
        await register(email, password);
      } else {
        await login(email, password);
      }
    } catch (error) {
      showAuthMessage(error.message || 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  }

  async function register(email, password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const masterKey = crypto.getRandomValues(new Uint8Array(32));
    const keys = await C.deriveKeys(password, salt);
    const wrapped = await C.wrapMasterKey(keys.kek, masterKey);
    const recoveryVerifier = await C.deriveRecoveryVerifier(masterKey);

    setBusy(true, 'Creating account...');
    await api('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: email,
        authVerifier: C.toBase64(keys.authVerifier),
        recoveryVerifier: C.toBase64(recoveryVerifier),
        passwordSalt: C.toBase64(salt),
        wrappedMasterKey: C.toBase64(wrapped.ciphertext),
        wrappedMasterKeyIv: C.toBase64(wrapped.iv)
      })
    }, { allow401: true });

    C.storeMasterKey(email, masterKey);
    const profile = await api('/api/auth/me');
    await enterApp(profile);
    offerRecoverySheet(email, masterKey);
  }

  async function login(email, password) {
    const material = await api('/api/auth/crypto?email=' + encodeURIComponent(email), {}, { allow401: true });
    const keys = await C.deriveKeys(password, C.fromBase64(material.passwordSalt));

    let masterKey;
    try {
      masterKey = await C.unwrapMasterKey(
        keys.kek,
        C.fromBase64(material.wrappedMasterKey),
        C.fromBase64(material.wrappedMasterKeyIv)
      );
    } catch (error) {
      throw new Error('Invalid email or password.');
    }

    const recoveryVerifier = await C.deriveRecoveryVerifier(masterKey);

    setBusy(true, 'Signing in...');
    await api('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: email,
        authVerifier: C.toBase64(keys.authVerifier),
        recoveryVerifier: C.toBase64(recoveryVerifier)
      })
    }, { allow401: true });

    C.storeMasterKey(email, masterKey);
    const profile = await api('/api/auth/me');
    await enterApp(profile);
  }

  function startIdleTimer() {
    stopIdleTimer();
    lastActivityAt = Date.now();
    idleTimer = setInterval(checkIdle, IDLE_CHECK_INTERVAL_MS);
  }

  function stopIdleTimer() {
    if (idleTimer !== null) {
      clearInterval(idleTimer);
      idleTimer = null;
    }
  }

  function noteActivity() {
    if (state.inApp) {
      lastActivityAt = Date.now();
    }
  }

  function checkIdle() {
    if (!state.inApp) {
      return;
    }
    if (state.uploading) {
      // A long upload is activity, not an idle account.
      lastActivityAt = Date.now();
      return;
    }
    if (Date.now() - lastActivityAt >= IDLE_TIMEOUT_MS) {
      stopIdleTimer();
      logout('idle');
    }
  }

  function enterApp(profile) {
    state.user = profile;
    state.inApp = true;
    startIdleTimer();
    state.planExpired = profile.planActive === false;
    applyProfileTheme(profile);
    state.sessionStartedAt = Date.now();
    state.view = state.planExpired ? 'settings' : 'home';
    state.viewMode = storedViewMode(state.view);
    syncViewModeButtons();
    state.path = '';
    state.selectedHash = null;
    state.search = '';
    state.loading = !state.planExpired;
    $('searchInput').value = '';
    $('authScreen').hidden = true;
    $('appScreen').hidden = false;
    $('authPassword').value = '';
    $('authPasswordConfirm').value = '';
    resetPasswordVisibility();
    hideAuthMessage();
    updateAccountUI();
    updateRecoveryBanner();
    render();
    if (!state.planExpired) {
      refreshDataSafe(true);
    } else {
      notify('The plan has expired. The account is disabled — choose a plan to reactivate it.', 'error');
    }
  }

  function resetToAuth(message) {
    stopIdleTimer();
    state.inApp = false;
    state.user = null;
    state.planExpired = false;
    state.files = [];
    state.trash = [];
    state.loading = false;
    state.uploading = false;
    state.selectedHash = null;
    clearThumbnailCache();
    C.clearMasterKey();
    closePasswordChange();
    closeDeleteAccount();
    closeContextMenu();
    $('appScreen').hidden = true;
    $('authScreen').hidden = false;
    $('recoveryBanner').hidden = true;
    $('uploadToast').hidden = true;
    resetPasswordVisibility();
    setAuthMode('login');
    if (message) {
      showAuthMessage(message);
    }
  }

  function expireSession() {
    if (!state.inApp) {
      return;
    }
    resetToAuth('Session expired. Sign in again to recreate the master key from your password.');
  }

  async function logout(reason) {
    const idle = reason === 'idle';
    const message = idle ? 'Signed out after 10 minutes of inactivity.' : null;
    try {
      await api('/api/auth/logout', { method: 'POST' }, { allow401: true });
    } catch (error) {
    }
    resetToAuth(message);
    notify(message || 'Signed out.', idle ? 'error' : 'info');
  }

  function offerRecoverySheet(email, masterKey) {
    const safeEmail = email.replace(/[^a-z0-9@._-]/gi, '_');
    confirmAction(
      'Recovery card',
      'Your account has been created. Download your recovery card and keep it offline. '
        + 'If you forget your password, the card lets you set a new one. Without the card, '
        + 'SkyVault cannot recover your data. You can download it again later from '
        + 'Account → Recovery card.',
      'Download card'
    ).then((accepted) => {
      if (!accepted) {
        return;
      }
      saveBlob(C.recoverySheet(email, masterKey), 'SkyVault-recovery-' + safeEmail + '.txt');
      acknowledgeRecovery(state.user && state.user.userId);
      updateRecoveryBanner();
      notify('Recovery card downloaded. Keep it offline.', 'success');
    });
  }

  function downloadRecovery() {
    const masterKey = C.loadMasterKey();
    if (!masterKey) {
      notify('No key in this tab. Sign in again.', 'error');
      return;
    }
    const email = state.user ? state.user.email : C.storedEmail();
    const safeEmail = email.replace(/[^a-z0-9@._-]/gi, '_');
    saveBlob(C.recoverySheet(email, masterKey), 'SkyVault-recovery-' + safeEmail + '.txt');
    acknowledgeRecovery(state.user && state.user.userId);
    updateRecoveryBanner();
    notify('Recovery card downloaded. Keep it offline.');
  }

  function showPasswordMessage(message) {
    const element = $('passwordMessage');
    element.textContent = message;
    element.hidden = false;
  }

  function closePasswordChange() {
    $('passwordModal').hidden = true;
    $('passwordForm').reset();
    $('passwordMessage').hidden = true;
    $('passwordSubmit').disabled = false;
    $('passwordSubmit').textContent = 'Change password';
    resetPasswordVisibility();
  }

  function openPasswordChange() {
    $('accountPanel').hidden = true;
    $('passwordForm').reset();
    $('passwordMessage').hidden = true;
    $('passwordSubmit').disabled = false;
    $('passwordSubmit').textContent = 'Change password';
    resetPasswordVisibility();
    $('passwordModal').hidden = false;
    setTimeout(() => $('currentPassword').focus(), 0);
  }

  async function handlePasswordChange(event) {
    event.preventDefault();
    $('passwordMessage').hidden = true;

    const current = $('currentPassword').value;
    const next = $('newPassword').value;
    const confirmation = $('confirmPassword').value;

    if (!current) {
      showPasswordMessage('Enter your current master password.');
      return;
    }
    if (next.length < 10) {
      showPasswordMessage('The new password must be at least 10 characters long.');
      return;
    }
    if (next !== confirmation) {
      showPasswordMessage('The new passwords do not match.');
      return;
    }
    if (next === current) {
      showPasswordMessage('The new password must be different from the current one.');
      return;
    }

    const submit = $('passwordSubmit');
    submit.disabled = true;
    submit.textContent = 'Deriving keys...';

    try {
      const email = state.user ? state.user.email : '';
      if (!email) {
        throw new Error('Sign in again to change the password.');
      }

      const material = await api('/api/auth/crypto?email=' + encodeURIComponent(email));
      const currentKeys = await C.deriveKeys(current, C.fromBase64(material.passwordSalt));

      let masterKey;
      try {
        masterKey = await C.unwrapMasterKey(
          currentKeys.kek,
          C.fromBase64(material.wrappedMasterKey),
          C.fromBase64(material.wrappedMasterKeyIv)
        );
      } catch (error) {
        throw new Error('The current password is incorrect.');
      }

      submit.textContent = 'Wrapping master key...';
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const newKeys = await C.deriveKeys(next, salt);
      const wrapped = await C.wrapMasterKey(newKeys.kek, masterKey);

      await api('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentAuthVerifier: C.toBase64(currentKeys.authVerifier),
          authVerifier: C.toBase64(newKeys.authVerifier),
          passwordSalt: C.toBase64(salt),
          wrappedMasterKey: C.toBase64(wrapped.ciphertext),
          wrappedMasterKeyIv: C.toBase64(wrapped.iv)
        })
      });

      C.storeMasterKey(email, masterKey);
      closePasswordChange();
      notify('Master password changed. Other devices were signed out.', 'success');
    } catch (error) {
      showPasswordMessage(error.message || 'Could not change the password.');
      submit.disabled = false;
      submit.textContent = 'Change password';
    }
  }

  function showRecoveryMessage(message) {
    const element = $('recoveryMessage');
    element.textContent = message;
    element.hidden = false;
  }

  function closeRecovery() {
    $('recoveryModal').hidden = true;
    $('recoveryForm').reset();
    $('recoveryMessage').hidden = true;
    $('recoverySubmit').disabled = false;
    $('recoverySubmit').textContent = 'Change password';
    resetPasswordVisibility();
  }

  function openRecovery() {
    $('recoveryForm').reset();
    $('recoveryMessage').hidden = true;
    $('recoverySubmit').disabled = false;
    $('recoverySubmit').textContent = 'Change password';
    resetPasswordVisibility();
    const email = $('authEmail').value.trim();
    if (email) {
      $('recoveryEmail').value = email;
    }
    $('recoveryModal').hidden = false;
    setTimeout(() => {
      const target = email ? $('recoveryKey') : $('recoveryEmail');
      target.focus();
    }, 0);
  }

  function masterKeyFromCard(value) {
    const compact = value.replace(/\s+/g, '');
    const match = compact.match(/[A-Za-z0-9+/]{43}=/);
    if (!match) {
      throw new Error('Paste the master key from your recovery card.');
    }

    let bytes;
    try {
      bytes = C.fromBase64(match[0]);
    } catch (error) {
      throw new Error('The master key is not valid base64.');
    }
    if (bytes.length !== 32) {
      throw new Error('The master key must be 32 bytes.');
    }
    return bytes;
  }

  async function handleRecovery(event) {
    event.preventDefault();
    $('recoveryMessage').hidden = true;

    const email = $('recoveryEmail').value.trim().toLowerCase();
    const next = $('recoveryPassword').value;
    const confirmation = $('recoveryConfirm').value;

    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      showRecoveryMessage('Enter a valid email address.');
      return;
    }

    let masterKey;
    try {
      masterKey = masterKeyFromCard($('recoveryKey').value);
    } catch (error) {
      showRecoveryMessage(error.message);
      return;
    }

    if (next.length < 10) {
      showRecoveryMessage('The new password must be at least 10 characters long.');
      return;
    }
    if (next !== confirmation) {
      showRecoveryMessage('The new passwords do not match.');
      return;
    }

    const submit = $('recoverySubmit');
    submit.disabled = true;
    submit.textContent = 'Deriving key...';

    try {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const keys = await C.deriveKeys(next, salt);
      const wrapped = await C.wrapMasterKey(keys.kek, masterKey);
      const recoveryVerifier = await C.deriveRecoveryVerifier(masterKey);
      submit.textContent = 'Changing password...';
      const slowTimer = setTimeout(() => {
        submit.textContent = 'Still waiting for the server...';
      }, 5000);

      try {
        await api('/api/auth/recover', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: email,
            recoveryVerifier: C.toBase64(recoveryVerifier),
            authVerifier: C.toBase64(keys.authVerifier),
            passwordSalt: C.toBase64(salt),
            wrappedMasterKey: C.toBase64(wrapped.ciphertext),
            wrappedMasterKeyIv: C.toBase64(wrapped.iv)
          })
        }, { allow401: true });
      } finally {
        clearTimeout(slowTimer);
      }

      C.storeMasterKey(email, masterKey);
      closeRecovery();
      // The key now lives only in this tab's memory, so a reload would lose
      // it. Open the drive with the fresh session directly instead.
      await enterApp(await api('/api/auth/me'));
      notify('Master password changed. The drive is unlocked.', 'success');
    } catch (error) {
      const message = error.message || 'Could not change the password.';
      showRecoveryMessage(error.status === 401
        ? message + ' If this account was created before recovery support, sign in once with your current password first.'
        : message);
      submit.disabled = false;
      submit.textContent = 'Change password';
    }
  }

  function showDeleteAccountMessage(message) {
    const element = $('deleteAccountMessage');
    element.textContent = message;
    element.hidden = false;
  }

  function closeDeleteAccount() {
    $('deleteAccountModal').hidden = true;
    $('deleteAccountForm').reset();
    $('deleteAccountMessage').hidden = true;
    $('deleteAccountSubmit').disabled = false;
    $('deleteAccountSubmit').textContent = 'Delete forever';
    resetPasswordVisibility();
  }

  function openDeleteAccount() {
    $('accountPanel').hidden = true;
    $('deleteAccountForm').reset();
    $('deleteAccountMessage').hidden = true;
    $('deleteAccountSubmit').disabled = false;
    $('deleteAccountSubmit').textContent = 'Delete forever';
    resetPasswordVisibility();
    $('deleteAccountEmail').value = '';
    $('deleteAccountEmail').placeholder = state.user ? state.user.email : '';
    $('deleteAccountModal').hidden = false;
    setTimeout(() => $('deleteAccountEmail').focus(), 0);
  }

  async function handleDeleteAccount(event) {
    event.preventDefault();
    $('deleteAccountMessage').hidden = true;

    const email = state.user ? state.user.email : '';
    const typed = $('deleteAccountEmail').value.trim().toLowerCase();
    const password = $('deleteAccountPassword').value;

    if (!email) {
      showDeleteAccountMessage('Sign in again to delete the account.');
      return;
    }
    if (typed !== email.toLowerCase()) {
      showDeleteAccountMessage('Type the account email exactly to confirm.');
      return;
    }
    if (!password) {
      showDeleteAccountMessage('Enter your current master password.');
      return;
    }
    if (!$('deleteAccountConfirm').checked) {
      showDeleteAccountMessage('Confirm that you understand the files will be deleted.');
      return;
    }

    const submit = $('deleteAccountSubmit');
    submit.disabled = true;
    submit.textContent = 'Checking password...';

    try {
      const material = await api('/api/auth/crypto?email=' + encodeURIComponent(email));
      const keys = await C.deriveKeys(password, C.fromBase64(material.passwordSalt));
      submit.textContent = 'Deleting...';

      await api('/api/auth/account/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentAuthVerifier: C.toBase64(keys.authVerifier) })
      });

      closeDeleteAccount();
      resetToAuth();
      setAuthMode('register');
      $('authEmail').value = email;
      $('authPassword').value = '';
      showAuthMessage('Account and all encrypted files deleted. Register again with the same email to get a new master key and a new recovery card.');
      setTimeout(() => $('authPassword').focus(), 0);
    } catch (error) {
      showDeleteAccountMessage(error.message || 'Could not delete the account.');
      submit.disabled = false;
      submit.textContent = 'Delete forever';
    }
  }

  async function refreshData(initial = false) {
    if (initial) {
      state.loading = true;
      render();
    }

    const profile = await api('/api/auth/me');
    state.user = profile;
    state.planExpired = profile.planActive === false;
    if (state.planExpired) {
      state.loading = false;
      state.view = 'settings';
      updateAccountUI();
      render();
      return;
    }

    const [active, trash] = await Promise.all([
      api('/api/files'),
      api('/api/files/trash')
    ]);

    state.files = await decryptEntries(active);
    state.trash = await decryptEntries(trash);
    state.loading = false;
    updateAccountUI();
    render();
  }

  async function refreshDataSafe(initial = false) {
    try {
      await refreshData(initial);
    } catch (error) {
      state.loading = false;
      if (state.inApp) {
        render();
        if (!error || error.status !== 401) {
          notify((error && error.message) || 'Could not load data.', 'error');
        }
      }
    }
  }

  async function refresh() {
    try {
      await refreshData(false);
      notify('Refreshed.');
    } catch (error) {
      notify(error.message || 'Could not refresh.', 'error');
    }
  }

  async function decryptEntries(views) {
    const entries = [];
    for (const view of views) {
      let path = '';
      let integrityError = false;
      try {
        const decrypted = normalizePath(await C.decryptPath(view.encryptedVirtualPath, view.virtualPathIv));
        const computedHash = await C.pathHash(decrypted);
        if (computedHash !== view.pathHash) {
          throw new Error('Path integrity check failed');
        }
        path = decrypted;
      } catch (error) {
        integrityError = true;
        path = 'unreadable-' + String(view.pathHash).slice(0, 8);
      }
      entries.push({
        id: view.id,
        pathHash: view.pathHash,
        encryptedVirtualPath: view.encryptedVirtualPath,
        virtualPathIv: view.virtualPathIv,
        blobId: view.blobId,
        sizeBytes: view.sizeBytes || 0,
        storedSizeBytes: view.storedSizeBytes || 0,
        isFolder: Boolean(view.folder),
        isTrashed: Boolean(view.inTrash),
        trashedAt: view.trashedAt,
        starred: Boolean(view.starred),
        modifiedAt: view.modifiedAt,
        path: path,
        name: displayName(path) || path,
        integrityError: integrityError
      });
    }
    return entries;
  }

  function guardIntegrity(entry) {
    if (entry && entry.integrityError) {
      notify('This item failed the path integrity check. Refresh the drive or inspect the server.', 'error');
      return false;
    }
    return true;
  }

  function findEntry(hash) {
    return state.files.find((entry) => entry.pathHash === hash)
      || state.trash.find((entry) => entry.pathHash === hash)
      || null;
  }

  function currentEntries() {
    let entries;

    if (state.view === 'trash') {
      entries = state.trash.slice();
    } else if (state.view === 'starred') {
      entries = state.files.filter((entry) => entry.starred);
    } else if (state.view === 'recent') {
      entries = state.files.filter((entry) => !entry.isFolder);
    } else if (CATEGORY_EXTENSIONS[state.view]) {
      entries = state.files.filter((entry) => !entry.isFolder && matchesCategory(entry.name, state.view));
    } else {
      entries = state.files.filter((entry) => isDirectChild(entry.path, state.path));
    }

    if (state.view === 'home') {
      if (state.typeFilter === 'folder') {
        entries = entries.filter((entry) => entry.isFolder);
      } else if (state.typeFilter === 'file') {
        entries = entries.filter((entry) => !entry.isFolder);
      }
    }

    const query = state.search.trim().toLowerCase();
    if (query) {
      entries = entries.filter((entry) =>
        entry.name.toLowerCase().includes(query) || entry.path.toLowerCase().includes(query));
    }

    entries = sortEntries(entries);

    if (state.view === 'recent') {
      entries = entries.slice(0, 60);
    }
    return entries;
  }

  function sortEntries(entries) {
    const key = state.sort.split('-')[0];
    const direction = state.sort.endsWith('desc') ? -1 : 1;

    return entries.slice().sort((a, b) => {
      if (state.view === 'home' && a.isFolder !== b.isFolder) {
        return a.isFolder ? -1 : 1;
      }
      let result = 0;
      if (key === 'name') {
        result = a.name.localeCompare(b.name, 'en', { sensitivity: 'base', numeric: true });
      } else if (key === 'size') {
        result = (a.sizeBytes || 0) - (b.sizeBytes || 0);
      } else {
        const aDate = state.view === 'trash' ? (a.trashedAt || a.modifiedAt) : a.modifiedAt;
        const bDate = state.view === 'trash' ? (b.trashedAt || b.modifiedAt) : b.modifiedAt;
        result = new Date(aDate || 0).getTime() - new Date(bDate || 0).getTime();
      }
      return result * direction;
    });
  }

  function render() {
    if (!state.inApp) {
      return;
    }

    if (state.planExpired && state.view !== 'settings') {
      state.view = 'settings';
      state.path = '';
      state.selectedHash = null;
    }

    const galleryView = isGalleryView(state.view) && state.viewMode === 'grid';
    const workspace = document.querySelector('.workspace');
    if (workspace) {
      workspace.classList.toggle('is-gallery-view', galleryView);
    }

    updateAccountUI();
    updateToolbar();
    updateNav();
    updateBreadcrumbs();
    $('workspaceTitle').textContent = viewTitle();
    $('settingsPanel').hidden = state.view !== 'settings';

    if (state.view === 'settings') {
      $('filesSurface').hidden = true;
      $('storageView').hidden = true;
      $('computersView').hidden = true;
      renderSettings();
      return;
    }

    if (state.view === 'storage') {
      $('filesSurface').hidden = true;
      $('storageView').hidden = false;
      $('computersView').hidden = true;
      renderStorage();
      return;
    }

    if (state.view === 'computers') {
      $('filesSurface').hidden = true;
      $('storageView').hidden = true;
      $('computersView').hidden = false;
      renderComputers();
      return;
    }

    $('storageView').hidden = true;
    $('computersView').hidden = true;
    $('filesSurface').hidden = false;

    if (state.loading) {
      $('fileCount').textContent = 'Loading...';
      $('filesSurface').innerHTML = '<div class="empty-state"><p>Decrypting drive contents...</p></div>';
      return;
    }

    const entries = currentEntries();
    $('fileCount').textContent = countLabel(entries.length);
    renderFiles(entries);
  }

  function viewTitle() {
    if (state.view === 'home' && state.path) {
      return displayName(state.path);
    }
    return VIEW_TITLES[state.view] || 'SkyVault';
  }

  function updateToolbar() {
    const fileView = state.view !== 'storage' && state.view !== 'computers' && state.view !== 'settings';
    $('filters').hidden = !fileView || state.view === 'trash';
    $('sectionHead').hidden = !fileView;
    const locationRow = document.querySelector('.location-row');
    if (locationRow) {
      locationRow.hidden = !fileView;
    }
    $('typeFilterLabel').hidden = state.view !== 'home';
    $('newFolderButton').hidden = state.view !== 'home';
    $('uploadButton').hidden = !(state.view === 'home'
      || state.view === 'documents'
      || state.view === 'images'
      || state.view === 'videos'
      || state.view === 'music'
      || state.view === 'recent'
      || state.view === 'starred');
    $('emptyTrashButton').hidden = state.view !== 'trash';
  }

  function updateNav() {
    document.querySelectorAll('.nav-item[data-view]').forEach((button) => {
      button.classList.toggle('active', button.dataset.view === state.view);
    });
  }

  function updateBreadcrumbs() {
    const container = $('breadcrumbs');
    container.hidden = state.view !== 'home';
    container.innerHTML = '';

    if (state.view !== 'home') {
      return;
    }

    const root = document.createElement('button');
    root.type = 'button';
    root.dataset.crumb = '';
    root.textContent = 'My Drive';
    root.className = state.path ? '' : 'current';
    container.appendChild(root);

    if (!state.path) {
      return;
    }

    const parts = state.path.split('/');
    let cumulative = '';
    parts.forEach((part, index) => {
      cumulative = cumulative ? cumulative + '/' + part : part;
      const separator = document.createElement('span');
      separator.className = 'separator';
      separator.textContent = '/';
      container.appendChild(separator);

      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.crumb = cumulative;
      button.textContent = part;
      if (index === parts.length - 1) {
        button.className = 'current';
      }
      container.appendChild(button);
    });
  }

  function updateAccountUI() {
    const user = state.user;
    const initial = user && user.email ? user.email.charAt(0).toUpperCase() : '?';
    $('accountButton').textContent = initial;

    if (!user) {
      return;
    }

    const used = Number(user.usedBytes) || 0;
    const quota = Number(user.quotaBytes) || 0;
    const percent = quota > 0 ? Math.min(100, (used / quota) * 100) : 0;
    const usage = formatBytes(used) + ' of ' + formatBytes(quota) + ' (' + percent.toFixed(1) + '%)';
    const plan = planFor(user.plan);
    const active = user.planActive !== false;
    const expires = formatDay(user.planExpiresAt);

    $('accountEmail').textContent = user.email;
    $('accountPlan').textContent = active
      ? plan.name + ' plan · ' + plan.storage + ' · until ' + expires
      : plan.name + ' plan · expired ' + expires;
    $('accountPlan').classList.toggle('is-expired', !active);
    $('accountUsage').textContent = active
      ? usage
      : 'Account disabled — plan expired. Choose a plan to reactivate.';
    $('sidebarUsage').textContent = formatBytes(used) + ' of ' + formatBytes(quota);
    $('sidebarMeter').style.width = percent + '%';
    $('accountMeter').style.width = percent + '%';
  }

  function planFor(id) {
    return PLANS.find((plan) => plan.id === id) || PLANS[0];
  }

  function renderSettings() {
    const user = state.user || {};
    const current = planFor(user.plan);
    const used = Number(user.usedBytes) || 0;
    const quota = Number(user.quotaBytes) || 0;
    const percent = quota > 0 ? Math.min(100, (used / quota) * 100) : 0;
    const active = user.planActive !== false;
    const expires = formatDay(user.planExpiresAt);
    const expiresAt = user.planExpiresAt ? new Date(user.planExpiresAt).getTime() : 0;
    const daysLeft = expiresAt > Date.now()
      ? Math.max(1, Math.round((expiresAt - Date.now()) / 86400000))
      : 0;

    const cards = PLANS.map((plan) => {
      const isCurrent = user.plan === plan.id;
      const isPending = state.pendingPlan === plan.id;
      const isRecommended = Boolean(plan.recommended) && !isCurrent;
      const isExpiredCurrent = isCurrent && !active;
      const badge = isExpiredCurrent
        ? '<span class="plan-badge is-expired">Expired</span>'
        : (isCurrent
          ? '<span class="plan-badge is-current">Current plan</span>'
          : (isRecommended ? '<span class="plan-badge">Recommended</span>' : ''));
      let label;
      if (isPending) {
        label = 'Switching...';
      } else if (isCurrent && active) {
        label = 'Current plan';
      } else if (isExpiredCurrent) {
        label = 'Renew ' + plan.name + ' for 30 days';
      } else {
        label = 'Choose ' + plan.name;
      }
      const buttonClass = plan.recommended ? 'primary' : 'secondary';

      return '<article class="plan-card' + (isCurrent && active ? ' is-current' : '')
        + (isExpiredCurrent ? ' is-expired' : '')
        + (isRecommended ? ' is-recommended' : '') + '">'
        + badge
        + '<h3>' + escapeHtml(plan.name) + '</h3>'
        + '<p class="plan-tagline">' + escapeHtml(plan.tagline) + '</p>'
        + '<p class="plan-price"><strong>0 zł</strong><span>/ 30 days</span></p>'
        + '<p class="plan-price-note">'
        + (isCurrent && active
          ? 'Active until ' + expires
          : (isExpiredCurrent ? 'Expired on ' + expires : 'A fresh 30-day period'))
        + '</p>'
        + '<p class="plan-storage">' + escapeHtml(plan.storage)
        + '<span>encrypted storage</span></p>'
        + '<ul class="plan-features">'
        + plan.features.map((feature) =>
          '<li><svg class="icon"><use href="#i-check"></use></svg><span>'
          + escapeHtml(feature) + '</span></li>').join('')
        + '</ul>'
        + '<button class="' + buttonClass + ' plan-select" type="button" data-plan="' + plan.id + '"'
        + ((isCurrent && active) || state.planChanging ? ' disabled' : '') + '>'
        + escapeHtml(label) + '</button>'
        + '</article>';
    }).join('');

    const lockBanner = active ? ''
      : '<div class="plan-lock">'
        + '<strong>Account disabled</strong>'
        + '<p>The plan expired on ' + expires + '. Files, folders and uploads are locked. '
        + 'Choose any plan to start a new 30-day period and reactivate the account.</p>'
        + '</div>';

    $('settingsPanel').innerHTML =
      '<div class="settings-hero">'
      + '<span class="settings-kicker">Plans &amp; storage</span>'
      + (active ? '<h2>Choose your plan</h2>' : '<h2>Your plan has expired</h2>')
      + '<p>'
      + (active
        ? 'Every plan is free and gives you 30 days of access. Change your plan at any time — '
          + 'your encrypted files stay exactly where they are.'
        : 'The account is disabled until you renew. Pick any plan to get another 30 days, free, '
          + 'with the same encrypted files waiting for you.')
      + '</p>'
      + '</div>'
      + lockBanner
      + '<section class="plan-summary">'
      + '<div class="plan-summary-copy">'
      + '<span class="plan-summary-label">' + (active ? 'Your plan' : 'Account status') + '</span>'
      + '<strong>' + escapeHtml(current.name) + ' · ' + escapeHtml(current.storage) + '</strong>'
      + '<span class="plan-summary-detail">'
      + (active
        ? formatBytes(used) + ' of ' + formatBytes(quota) + ' used (' + percent.toFixed(1) + '%)'
          + ' · active until ' + expires + ' · ' + daysLeft + ' ' + plural(daysLeft, 'day', 'days') + ' left'
        : 'Expired on ' + expires + ' · disabled, files locked')
      + '</span>'
      + '</div>'
      + '<div class="plan-summary-meter">'
      + '<div class="meter"><span style="width:' + percent + '%"></span></div>'
      + '<span class="plan-summary-note">'
      + (active ? 'Storage limit from your current plan' : 'Renew any plan to unlock the drive')
      + '</span>'
      + '</div>'
      + '</section>'
      + '<div class="plan-grid">' + cards + '</div>'
      + '<p class="settings-footnote">Each plan is valid for 30 days. Payments are not enabled yet, '
      + 'so choosing a plan costs 0 zł and resets the 30-day period. The server stores the plan and '
      + 'both dates in a plain-text state file and enforces them.</p>';
  }

  async function changePlan(planId) {
    const wasExpired = Boolean(state.user && state.user.planActive === false);
    if (!state.user || state.planChanging
        || (state.user.plan === planId && !wasExpired)) {
      return;
    }

    const plan = planFor(planId);
    state.planChanging = true;
    state.pendingPlan = planId;
    renderSettings();

    try {
      await api('/api/auth/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: planId })
      });
      state.user = await api('/api/auth/me');
      state.planExpired = state.user.planActive === false;
      notify(
        state.planExpired
          ? 'The plan could not be reactivated.'
          : (wasExpired
            ? 'Account reactivated. ' + plan.name + ' is active for the next 30 days.'
            : 'Plan changed to ' + plan.name + '. Active for 30 days.'),
        state.planExpired ? 'error' : 'success'
      );
    } catch (error) {
      notify(error.message || 'Could not change the plan.', 'error');
    } finally {
      state.planChanging = false;
      state.pendingPlan = null;
      if (state.inApp) {
        updateAccountUI();
        render();
        if (!state.planExpired && wasExpired) {
          refreshDataSafe(false);
        }
      }
    }
  }

  function renderFiles(entries) {
    const surface = $('filesSurface');
    const gallery = isGalleryView(state.view) && state.viewMode === 'grid';
    surface.dataset.viewMode = state.viewMode;
    surface.classList.toggle('is-gallery', gallery);
    resetThumbnailQueue();

    if (!entries.length) {
      surface.innerHTML = emptyState();
      return;
    }

    surface.innerHTML = state.viewMode === 'grid'
      ? gridMarkup(entries, gallery)
      : tableMarkup(entries);

    if (gallery) {
      setupThumbnailObserver();
    }
  }

  function emptyState() {
    let title = 'This folder is empty.';
    let hint = 'Drag files here to encrypt and upload them. '
      + 'Right-click to create a folder or upload an entire folder.';
    if (state.search.trim()) {
      title = 'No results for "' + state.search.trim() + '".';
      hint = 'Change your search or clear the search box.';
    } else if (state.view === 'trash') {
      title = 'Trash is empty.';
      hint = 'Items moved to trash can be restored or permanently deleted here.';
    } else if (state.view === 'starred') {
      title = 'Nothing is starred.';
      hint = 'Use a file context menu to add a star.';
    } else if (state.view === 'recent') {
      title = 'No recently modified files.';
      hint = 'This view shows the 60 most recent files on the entire drive.';
    } else if (state.view === 'documents') {
      title = 'No documents.';
      hint = 'Documents (PDF, text, spreadsheets) appear here automatically.';
    } else if (state.view === 'images') {
      title = 'No images.';
      hint = 'Images appear here automatically after upload.';
    } else if (state.view === 'videos') {
      title = 'No videos.';
      hint = 'Videos appear here automatically after upload.';
    } else if (state.view === 'music') {
      title = 'No music.';
      hint = 'Audio files appear here automatically after upload.';
    }

    return '<div class="empty-state"><svg class="icon"><use href="#i-folder"></use></svg>'
      + '<p>' + escapeHtml(title) + '</p>'
      + '<p class="empty-hint">' + escapeHtml(hint) + '</p></div>';
  }

  function tableMarkup(entries) {
    const rows = entries.map((entry) => {
      const icon = iconFor(entry);
      const selected = entry.pathHash === state.selectedHash ? ' is-selected' : '';
      const parts = entry.path.split('/');
      const location = state.view === 'home' || parts.length < 2
        ? ''
        : parts.slice(0, -1).join(' / ');

      return '<tr class="file-row' + selected + '" data-hash="' + entry.pathHash + '" draggable="true">'
        + '<td><div class="file-name">'
        + '<svg class="icon"><use href="#' + icon + '"></use></svg>'
        + '<div class="file-text">'
        + '<button type="button" class="file-link" data-select="' + entry.pathHash + '" title="'
        + escapeHtml(entry.path) + '">' + escapeHtml(entry.name) + '</button>'
        + (location ? '<span class="file-location">' + escapeHtml(location) + '</span>' : '')
        + '</div>'
        + (entry.starred ? '<svg class="icon star-mark"><use href="#i-star"></use></svg>' : '')
        + (entry.isTrashed ? '<span class="trash-chip">Trash</span>' : '')
        + '</div></td>'
        + '<td><span class="owner-chip"><span class="owner-avatar">' + escapeHtml(userInitial())
        + '</span><span class="owner-name">Me</span></span></td>'
        + '<td class="nowrap">' + formatDate(entry.modifiedAt) + '</td>'
        + '<td class="nowrap">' + (entry.isFolder ? '—' : formatBytes(entry.sizeBytes)) + '</td>'
        + '<td class="row-actions"><button type="button" class="icon-button row-menu" data-menu="'
        + entry.pathHash + '" aria-label="More"><svg class="icon"><use href="#i-dots"></use></svg></button></td>'
        + '</tr>';
    }).join('');

    return '<table class="files-table"><thead><tr>'
      + '<th>Name</th><th>Owner</th><th>Modified</th><th>Size</th><th></th>'
      + '</tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function gridMarkup(entries, gallery) {
    const cards = entries.map((entry) => gallery ? galleryCardMarkup(entry) : standardCardMarkup(entry)).join('');
    return '<div class="files-grid' + (gallery ? ' is-gallery' : '') + '">' + cards + '</div>';
  }

  function standardCardMarkup(entry) {
    const icon = iconFor(entry);
    const selected = entry.pathHash === state.selectedHash ? ' is-selected' : '';
    const parts = entry.path.split('/');
    const location = state.view === 'home' || parts.length < 2
      ? ''
      : parts.slice(0, -1).join(' / ');
    const meta = entry.isFolder
      ? 'Folder' + (location ? ' · ' + location : '')
      : formatBytes(entry.sizeBytes) + (location ? ' · ' + location : '');

    return '<div class="file-card' + selected + '" data-hash="' + entry.pathHash + '" draggable="true">'
      + '<div class="file-card-preview"><svg class="icon"><use href="#' + icon + '"></use></svg></div>'
      + '<div class="file-card-body">'
      + '<button type="button" class="file-card-name" data-select="' + entry.pathHash + '" title="'
      + escapeHtml(entry.path) + '">' + escapeHtml(entry.name) + '</button>'
      + '<span class="file-card-meta">' + escapeHtml(meta) + '</span>'
      + '</div></div>';
  }

  function galleryCardMarkup(entry) {
    const kind = mediaKind(entry);
    const selected = entry.pathHash === state.selectedHash ? ' is-selected' : '';
    const hue = mediaHue(entry);
    const hue2 = (hue + 38) % 360;
    const ext = extensionOf(entry.name);
    const meta = formatBytes(entry.sizeBytes) + ' · ' + formatDay(entry.modifiedAt);

    return '<article class="file-card media-card' + selected + '" data-hash="' + entry.pathHash
      + '" draggable="true" style="--media-hue:' + hue + ';--media-hue-2:' + hue2 + '">'
      + '<div class="media-frame">'
      + '<button type="button" class="media-thumb is-loading" data-open="' + entry.pathHash
      + '" data-thumb-hash="' + entry.pathHash + '" data-media-kind="' + kind
      + '" aria-label="Preview ' + escapeHtml(entry.name) + '">'
      + mediaPlaceholderMarkup(kind)
      + '<span class="media-type">' + escapeHtml(ext.toUpperCase() || 'FILE') + '</span>'
      + (kind === 'video' ? '<span class="media-play" aria-hidden="true"></span>' : '')
      + '<span class="media-duration" hidden></span>'
      + '</button>'
      + '<button type="button" class="media-menu icon-button" data-menu="' + entry.pathHash
      + '" aria-label="More"><svg class="icon"><use href="#i-dots"></use></svg></button>'
      + '</div>'
      + '<div class="file-card-body">'
      + '<button type="button" class="file-card-name" data-select="' + entry.pathHash + '" title="'
      + escapeHtml(entry.path) + '">' + escapeHtml(entry.name) + '</button>'
      + '<span class="file-card-meta">' + escapeHtml(meta) + '</span>'
      + '</div></article>';
  }

  function mediaPlaceholderMarkup(kind) {
    const icon = kind === 'image' ? 'i-images' : (kind === 'video' ? 'i-videos' : 'i-music');
    return '<span class="media-placeholder" aria-hidden="true">'
      + (kind === 'audio'
        ? '<span class="media-eq"><i></i><i></i><i></i><i></i><i></i></span>'
        : '<svg class="icon"><use href="#' + icon + '"></use></svg>')
      + '<span class="media-placeholder-label">' + (kind === 'audio' ? 'Reading audio' : 'Building preview')
      + '</span></span>';
  }

  function mediaKind(entry) {
    if (!entry || entry.isFolder) {
      return '';
    }
    const ext = extensionOf(entry.name);
    if (IMAGE_EXT.indexOf(ext) >= 0) {
      return 'image';
    }
    if (VIDEO_EXT.indexOf(ext) >= 0) {
      return 'video';
    }
    if (AUDIO_EXT.indexOf(ext) >= 0) {
      return 'audio';
    }
    return '';
  }

  function mediaHue(entry) {
    const value = String(entry && entry.pathHash ? entry.pathHash : '');
    const seed = parseInt(value.slice(0, 6), 16);
    return Number.isFinite(seed) ? seed % 360 : 210;
  }

  function formatDuration(seconds) {
    const value = Number(seconds);
    if (!Number.isFinite(value) || value <= 0) {
      return '';
    }
    const total = Math.round(value);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hours > 0) {
      return hours + ':' + String(minutes).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
    }
    return minutes + ':' + String(secs).padStart(2, '0');
  }

  function resetThumbnailQueue() {
    thumbnailEpoch += 1;
    thumbnailQueue.length = 0;
    thumbnailQueued.clear();
    if (thumbnailObserverTimer) {
      clearTimeout(thumbnailObserverTimer);
      thumbnailObserverTimer = null;
    }
    if (thumbnailObserver) {
      thumbnailObserver.disconnect();
      thumbnailObserver = null;
    }
  }

  function clearThumbnailCache() {
    clearThumbnailCacheInternal();
    thumbnailCacheEpoch += 1;
  }

  function clearThumbnailCacheInternal() {
    resetThumbnailQueue();
    thumbnailReady.forEach((item) => {
      if (item && item.url) {
        URL.revokeObjectURL(item.url);
      }
    });
    thumbnailReady.clear();
    thumbnailFailed.clear();
    thumbnailPromises.clear();
    thumbnailOrder.length = 0;
    thumbnailActive = 0;
  }

  function setupThumbnailObserver() {
    const cards = Array.from(document.querySelectorAll('.media-thumb[data-thumb-hash]'));
    if (!cards.length) {
      return;
    }

    const root = document.querySelector('.workspace');
    const observer = new IntersectionObserver((items) => {
      items.forEach((item) => {
        if (!item.isIntersecting) {
          return;
        }
        observer.unobserve(item.target);
        const entry = findEntry(item.target.dataset.thumbHash);
        if (entry) {
          enqueueThumbnail(entry);
        }
      });
    }, { root: root || null, rootMargin: '420px 0px', threshold: 0.01 });
    thumbnailObserver = observer;

    const observedCards = [];
    cards.forEach((card) => {
      const hash = card.dataset.thumbHash;
      if (thumbnailReady.has(hash)) {
        applyThumbnail(card, thumbnailReady.get(hash));
        return;
      }
      if (thumbnailFailed.has(hash)) {
        markThumbnailFallback(card);
        return;
      }
      const pending = thumbnailPromises.get(hash);
      if (pending) {
        pending.then((result) => {
          if (result) {
            applyThumbnail(card, result);
          } else {
            markThumbnailFallback(card);
          }
        });
        return;
      }
      observer.observe(card);
      observedCards.push(card);
    });

    if (observedCards.length) {
      // Some embedded browsers pause IntersectionObserver callbacks when the
      // window is occluded. Load the cards that are already in view anyway;
      // off-screen cards still wait for the observer.
      thumbnailObserverTimer = setTimeout(() => {
        thumbnailObserverTimer = null;
        if (thumbnailObserver !== observer) {
          return;
        }
        const rootRect = (root || document.documentElement).getBoundingClientRect();
        observedCards.forEach((card) => {
          if (!card.isConnected) {
            return;
          }
          const hash = card.dataset.thumbHash;
          if (thumbnailReady.has(hash) || thumbnailFailed.has(hash)
              || thumbnailPromises.has(hash) || thumbnailQueued.has(hash)) {
            return;
          }
          const rect = card.getBoundingClientRect();
          if (rect.bottom < rootRect.top - 420 || rect.top > rootRect.bottom + 420) {
            return;
          }
          observer.unobserve(card);
          const entry = findEntry(hash);
          if (entry) {
            enqueueThumbnail(entry);
          }
        });
      }, 1200);
    }
  }

  function enqueueThumbnail(entry) {
    const hash = entry.pathHash;
    if (thumbnailReady.has(hash) || thumbnailFailed.has(hash)
        || thumbnailPromises.has(hash) || thumbnailQueued.has(hash)) {
      return;
    }
    thumbnailQueued.add(hash);
    thumbnailQueue.push({ entry: entry, epoch: thumbnailEpoch });
    pumpThumbnailQueue();
  }

  function pumpThumbnailQueue() {
    while (thumbnailActive < THUMBNAIL_CONCURRENCY && thumbnailQueue.length) {
      const job = thumbnailQueue.shift();
      const hash = job.entry.pathHash;
      thumbnailQueued.delete(hash);
      if (job.epoch !== thumbnailEpoch || thumbnailReady.has(hash)
          || thumbnailFailed.has(hash) || thumbnailPromises.has(hash)) {
        continue;
      }

      const cacheEpoch = thumbnailCacheEpoch;
      thumbnailActive += 1;
      const promise = generateThumbnail(job.entry)
        .catch(() => null)
        .then((result) => {
          if (cacheEpoch !== thumbnailCacheEpoch) {
            if (result && result.url) {
              URL.revokeObjectURL(result.url);
            }
            return null;
          }
          if (result && result.url) {
            rememberThumbnail(hash, result);
            return result;
          }
          thumbnailFailed.add(hash);
          return null;
        })
        .then((result) => {
          if (job.epoch === thumbnailEpoch) {
            applyThumbnailToVisible(hash, result);
          }
          return result;
        })
        .finally(() => {
          thumbnailPromises.delete(hash);
          thumbnailActive = Math.max(0, thumbnailActive - 1);
          pumpThumbnailQueue();
        });
      thumbnailPromises.set(hash, promise);
    }
  }

  function rememberThumbnail(hash, result) {
    thumbnailReady.set(hash, result);
    thumbnailOrder.push(hash);
    while (thumbnailOrder.length > THUMBNAIL_CACHE_LIMIT) {
      const oldest = thumbnailOrder.shift();
      if (oldest === hash) {
        continue;
      }
      const cached = thumbnailReady.get(oldest);
      if (cached && cached.url) {
        URL.revokeObjectURL(cached.url);
      }
      thumbnailReady.delete(oldest);
    }
  }

  function applyThumbnailToVisible(hash, result) {
    document.querySelectorAll('.media-thumb[data-thumb-hash="' + hash + '"]').forEach((card) => {
      if (result) {
        applyThumbnail(card, result);
      } else {
        markThumbnailFallback(card);
      }
    });
  }

  function applyThumbnail(card, result) {
    if (!card || !result || !result.url) {
      markThumbnailFallback(card);
      return;
    }

    card.classList.remove('is-loading', 'is-fallback');
    card.classList.toggle('is-audio', result.kind === 'audio');
    if (result.kind) {
      card.dataset.mediaKind = result.kind;
    }

    const duration = card.querySelector('.media-duration');
    const durationLabel = formatDuration(result.duration);
    if (duration && durationLabel) {
      duration.textContent = durationLabel;
      duration.hidden = false;
    }

    let image = card.querySelector('.media-image');
    if (!image) {
      image = document.createElement('img');
      image.className = 'media-image';
      image.alt = '';
      image.decoding = 'async';
      image.draggable = false;
      image.addEventListener('load', () => card.classList.add('is-ready'), { once: true });
      image.addEventListener('error', () => {
        image.remove();
        markThumbnailFallback(card);
      }, { once: true });
      card.prepend(image);
      image.src = result.url;
    }

    if (image.complete && image.naturalWidth) {
      card.classList.add('is-ready');
    }
  }

  function markThumbnailFallback(card) {
    if (!card) {
      return;
    }
    card.classList.remove('is-loading');
    card.classList.add('is-fallback');
    const label = card.querySelector('.media-placeholder-label');
    if (label) {
      label.textContent = 'Preview unavailable';
    }
  }

  async function generateThumbnail(entry) {
    const kind = mediaKind(entry);
    if (!kind) {
      return null;
    }
    const limit = THUMBNAIL_LIMITS[kind];
    if (limit && Number(entry.sizeBytes || 0) > limit) {
      return null;
    }

    const bytes = await fetchPlain(entry);
    if (!bytes || !bytes.length) {
      return null;
    }

    const ext = extensionOf(entry.name);
    if (kind === 'image') {
      const image = await rasterizeImage(new Blob([bytes], { type: mimeFor(ext) }));
      return { kind: 'image', url: image.url, duration: 0 };
    }
    if (kind === 'video') {
      return videoPoster(bytes, ext);
    }
    return audioArtwork(entry, bytes, ext);
  }

  async function rasterizeImage(blob) {
    let source = null;
    try {
      source = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch (error) {
      try {
        source = await createImageBitmap(blob);
      } catch (fallbackError) {
        source = await loadImageElement(blob);
      }
    }

    const width = source.width || source.naturalWidth || 0;
    const height = source.height || source.naturalHeight || 0;
    if (!width || !height) {
      if (source.close) {
        source.close();
      }
      throw new Error('The image has no visible dimensions');
    }

    const scale = Math.min(1, THUMBNAIL_MAX_EDGE / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    if (source.close) {
      source.close();
    }

    return { url: await canvasUrl(canvas), width: width, height: height };
  }

  function loadImageElement(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => {
        URL.revokeObjectURL(url);
        resolve(image);
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('This image format cannot be previewed'));
      };
      image.src = url;
    });
  }

  function drawToCanvas(source, width, height) {
    if (!width || !height) {
      return null;
    }
    const scale = Math.min(1, THUMBNAIL_MAX_EDGE / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function canvasBlob(canvas) {
    return new Promise((resolve) => {
      if (!canvas.toBlob) {
        resolve(null);
        return;
      }
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
          return;
        }
        canvas.toBlob(resolve, 'image/jpeg', 0.84);
      }, 'image/webp', 0.82);
    });
  }

  async function canvasUrl(canvas) {
    const blob = await canvasBlob(canvas);
    if (!blob) {
      throw new Error('Could not encode the preview');
    }
    return URL.createObjectURL(blob);
  }

  function waitForMediaEvent(media, type, timeoutMs) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        finish(new Error('Preparing the preview timed out'));
      }, timeoutMs);

      function cleanup() {
        clearTimeout(timer);
        media.removeEventListener(type, onEvent);
        media.removeEventListener('error', onError);
      }

      function finish(error) {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      }

      function onEvent() {
        finish(null);
      }

      function onError() {
        finish(new Error('This format cannot be previewed by the browser'));
      }

      media.addEventListener(type, onEvent);
      media.addEventListener('error', onError);
    });
  }

  function nextVideoFrame(video) {
    return new Promise((resolve) => {
      if (!video.requestVideoFrameCallback) {
        setTimeout(resolve, 180);
        return;
      }
      let settled = false;
      const done = () => {
        if (settled) {
          return;
        }
        settled = true;
        resolve();
      };
      const handle = video.requestVideoFrameCallback(done);
      setTimeout(() => {
        if (!settled && video.cancelVideoFrameCallback) {
          try {
            video.cancelVideoFrameCallback(handle);
          } catch (error) {
            // The callback may already be running.
          }
        }
        done();
      }, 900);
    });
  }

  async function videoPoster(bytes, ext) {
    const blob = new Blob([bytes], { type: mimeFor(ext) });
    const url = URL.createObjectURL(blob);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.style.cssText = 'position:fixed;left:-10000px;top:0;width:2px;height:2px;'
      + 'opacity:0;pointer-events:none;';
    document.body.appendChild(video);

    try {
      const metadata = waitForMediaEvent(video, 'loadedmetadata', 15000);
      video.src = url;
      video.load();
      await metadata;

      let duration = Number.isFinite(video.duration) ? video.duration : 0;
      if (!duration) {
        // MediaRecorder WebM files report an unknown duration until the browser
        // seeks past the end. This also makes the poster seek reliable.
        await new Promise((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) {
              return;
            }
            settled = true;
            clearTimeout(timer);
            video.removeEventListener('durationchange', finish);
            resolve();
          };
          const timer = setTimeout(finish, 1800);
          video.addEventListener('durationchange', finish);
          try {
            video.currentTime = 1e101;
          } catch (error) {
            finish();
          }
        });
        duration = Number.isFinite(video.duration) ? video.duration : 0;
      }
      const seekTo = duration > 0.2 ? Math.min(1.5, Math.max(0.1, duration * 0.15)) : 0.1;
      const seeked = waitForMediaEvent(video, 'seeked', 9000);
      try {
        video.currentTime = seekTo;
      } catch (error) {
        // Draw whatever frame is available when seeking is not supported.
      }
      await seeked.catch(() => {});
      await nextVideoFrame(video);

      const canvas = drawToCanvas(video, video.videoWidth || 1280, video.videoHeight || 720);
      if (!canvas) {
        return null;
      }
      return { kind: 'video', url: await canvasUrl(canvas), duration: duration };
    } finally {
      video.pause();
      video.removeAttribute('src');
      video.load();
      video.remove();
      URL.revokeObjectURL(url);
    }
  }

  async function audioArtwork(entry, bytes, ext) {
    const artwork = embeddedArtwork(bytes, ext);
    if (artwork && artwork.bytes && artwork.bytes.length) {
      try {
        const image = await rasterizeImage(new Blob([artwork.bytes], { type: artwork.mime || 'image/jpeg' }));
        const duration = await probeAudioDuration(bytes, ext);
        return { kind: 'audio', url: image.url, duration: duration };
      } catch (error) {
        // Fall back to a generated waveform.
      }
    }
    return waveformArtwork(entry, bytes);
  }

  async function probeAudioDuration(bytes, ext) {
    const url = URL.createObjectURL(new Blob([bytes], { type: mimeFor(ext) }));
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    audio.muted = true;
    audio.style.cssText = 'position:fixed;left:-10000px;top:0;width:1px;height:1px;'
      + 'opacity:0;pointer-events:none;';
    document.body.appendChild(audio);
    try {
      const metadata = waitForMediaEvent(audio, 'loadedmetadata', 6000);
      audio.src = url;
      audio.load();
      await metadata;
      return Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    } catch (error) {
      return 0;
    } finally {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      audio.remove();
      URL.revokeObjectURL(url);
    }
  }

  async function waveformArtwork(entry, bytes) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      return null;
    }
    let context;
    try {
      context = new AudioContextClass();
    } catch (error) {
      return null;
    }
    try {
      const buffer = await decodeAudioData(context, bytes);
      if (!buffer || !buffer.length) {
        return null;
      }
      const canvas = drawWaveform(entry, buffer);
      return { kind: 'audio', url: await canvasUrl(canvas), duration: buffer.duration };
    } catch (error) {
      return null;
    } finally {
      context.close().catch(() => {});
    }
  }

  function decodeAudioData(context, bytes) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const succeed = (value) => {
        if (!settled) {
          settled = true;
          resolve(value);
        }
      };
      const fail = (error) => {
        if (!settled) {
          settled = true;
          reject(error);
        }
      };
      try {
        const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        const result = context.decodeAudioData(copy, succeed, fail);
        if (result && typeof result.then === 'function') {
          result.then(succeed, fail);
        }
      } catch (error) {
        fail(error);
      }
    });
  }

  function drawWaveform(entry, buffer) {
    const width = 720;
    const height = 540;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    const hue = mediaHue(entry);
    const hue2 = (hue + 34) % 360;

    const background = context.createLinearGradient(0, 0, width, height);
    background.addColorStop(0, 'hsl(' + hue + ', 54%, 34%)');
    background.addColorStop(0.55, 'hsl(' + hue2 + ', 44%, 18%)');
    background.addColorStop(1, '#0d1216');
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);

    const glow = context.createRadialGradient(
      width * 0.78, height * 0.18, 0, width * 0.78, height * 0.18, width * 0.72);
    glow.addColorStop(0, 'hsla(' + hue2 + ', 86%, 70%, 0.34)');
    glow.addColorStop(1, 'hsla(' + hue2 + ', 86%, 70%, 0)');
    context.fillStyle = glow;
    context.fillRect(0, 0, width, height);

    context.strokeStyle = 'rgba(255, 255, 255, 0.07)';
    context.lineWidth = 1;
    for (let y = 90; y < height; y += 90) {
      context.beginPath();
      context.moveTo(0, y);
      context.lineTo(width, y);
      context.stroke();
    }

    const data = buffer.getChannelData(0);
    const bars = 64;
    const gap = 5;
    const side = 48;
    const barWidth = (width - side * 2 - gap * (bars - 1)) / bars;
    const center = height * 0.53;
    const maxBarHeight = height * 0.58;
    const step = Math.max(1, Math.floor(data.length / bars));
    const peaks = new Array(bars).fill(0);
    let maximum = 0;

    for (let index = 0; index < bars; index += 1) {
      const start = index * step;
      const end = Math.min(data.length, start + step);
      let peak = 0;
      for (let sample = start; sample < end; sample += 1) {
        const value = Math.abs(data[sample]);
        if (value > peak) {
          peak = value;
        }
      }
      peaks[index] = peak;
      if (peak > maximum) {
        maximum = peak;
      }
    }

    const normalize = maximum > 0 ? 1 / maximum : 0;
    for (let index = 0; index < bars; index += 1) {
      const normalized = Math.pow(peaks[index] * normalize, 0.72);
      const barHeight = Math.max(5, normalized * maxBarHeight);
      const x = side + index * (barWidth + gap);
      const y = center - barHeight / 2;
      context.fillStyle = index % 2 === 0
        ? 'rgba(255, 255, 255, 0.84)'
        : 'rgba(255, 255, 255, 0.62)';
      roundedRect(context, x, y, barWidth, barHeight, Math.min(barWidth / 2, 4));
      context.fill();
    }

    return canvas;
  }

  function roundedRect(context, x, y, width, height, radius) {
    context.beginPath();
    if (typeof context.roundRect === 'function') {
      context.roundRect(x, y, width, height, radius);
      return;
    }
    const r = Math.min(radius, width / 2, height / 2);
    context.moveTo(x + r, y);
    context.arcTo(x + width, y, x + width, y + height, r);
    context.arcTo(x + width, y + height, x, y + height, r);
    context.arcTo(x, y + height, x, y, r);
    context.arcTo(x, y, x + width, y, r);
    context.closePath();
  }

  function embeddedArtwork(bytes, ext) {
    const id3 = id3Artwork(bytes);
    if (id3) {
      return id3;
    }
    if (ext === 'flac') {
      return flacArtwork(bytes);
    }
    if (ext === 'm4a' || ext === 'mp4') {
      return mp4Artwork(bytes);
    }
    return null;
  }

  function id3Artwork(bytes) {
    if (bytes.length < 10 || asciiAt(bytes, 0, 3) !== 'ID3') {
      return null;
    }
    const version = bytes[3];
    if (version < 2 || version > 4) {
      return null;
    }
    const flags = bytes[5];
    const tagEnd = Math.min(bytes.length, 10 + readSyncSafe(bytes, 6));
    let position = 10;

    if (flags & 0x40) {
      if (version === 3) {
        position += readUint32BE(bytes, position) + 4;
      } else if (version === 4) {
        position += readSyncSafe(bytes, position);
      }
    }

    while (position + 6 <= tagEnd) {
      const headerSize = version === 2 ? 6 : 10;
      if (position + headerSize > tagEnd) {
        break;
      }
      const id = asciiAt(bytes, position, version === 2 ? 3 : 4);
      if (!/^[A-Z0-9]+$/.test(id)) {
        break;
      }
      const size = version === 2
        ? ((bytes[position + 3] << 16) | (bytes[position + 4] << 8) | bytes[position + 5])
        : (version === 4 ? readSyncSafe(bytes, position + 4) : readUint32BE(bytes, position + 4));
      const bodyStart = position + headerSize;
      if (size <= 0 || bodyStart + size > tagEnd) {
        break;
      }
      if (id === 'APIC') {
        return parseApic(bytes, bodyStart, bodyStart + size);
      }
      if (id === 'PIC') {
        return parsePic(bytes, bodyStart, bodyStart + size);
      }
      position = bodyStart + size;
    }
    return null;
  }

  function parseApic(bytes, start, end) {
    let position = start;
    const encoding = bytes[position];
    position += 1;
    const mimeEnd = findByte(bytes, 0, position, end);
    if (mimeEnd < 0) {
      return null;
    }
    let mime = asciiAt(bytes, position, mimeEnd - position).toLowerCase();
    if (!mime || mime === 'image/jpg') {
      mime = mime === 'image/jpg' ? 'image/jpeg' : 'image/jpeg';
    }
    position = mimeEnd + 1 + 1;
    const descriptionEnd = findTextTerminator(bytes, position, end, encoding);
    if (descriptionEnd < 0) {
      return null;
    }
    position = descriptionEnd + ((encoding === 1 || encoding === 2) ? 2 : 1);
    if (position >= end) {
      return null;
    }
    const image = bytes.slice(position, end);
    return { bytes: image, mime: sniffImageMime(image) || mime || 'image/jpeg' };
  }

  function parsePic(bytes, start, end) {
    let position = start;
    const format = asciiAt(bytes, position, 3).toLowerCase();
    position += 3 + 1;
    const descriptionEnd = findByte(bytes, 0, position, end);
    if (descriptionEnd < 0) {
      return null;
    }
    position = descriptionEnd + 1;
    if (position >= end) {
      return null;
    }
    const image = bytes.slice(position, end);
    const mime = format === 'png' ? 'image/png' : 'image/jpeg';
    return { bytes: image, mime: sniffImageMime(image) || mime };
  }

  function flacArtwork(bytes) {
    if (bytes.length < 8 || asciiAt(bytes, 0, 4) !== 'fLaC') {
      return null;
    }
    let position = 4;
    while (position + 4 <= bytes.length) {
      const header = bytes[position];
      const last = Boolean(header & 0x80);
      const type = header & 0x7f;
      const size = (bytes[position + 1] << 16) | (bytes[position + 2] << 8) | bytes[position + 3];
      const start = position + 4;
      const end = Math.min(bytes.length, start + size);
      if (end <= start) {
        break;
      }
      if (type === 6) {
        return parseFlacPicture(bytes, start, end);
      }
      position = end;
      if (last) {
        break;
      }
    }
    return null;
  }

  function parseFlacPicture(bytes, start, end) {
    let position = start;
    if (position + 8 > end) {
      return null;
    }
    position += 4;
    const mimeLength = readUint32BE(bytes, position);
    position += 4;
    if (position + mimeLength > end) {
      return null;
    }
    let mime = asciiAt(bytes, position, mimeLength).toLowerCase();
    position += mimeLength;
    if (position + 4 > end) {
      return null;
    }
    const descriptionLength = readUint32BE(bytes, position);
    position += 4 + descriptionLength + 16;
    if (position + 4 > end) {
      return null;
    }
    const dataLength = readUint32BE(bytes, position);
    position += 4;
    if (position + dataLength > end || dataLength <= 0) {
      return null;
    }
    const image = bytes.slice(position, position + dataLength);
    return { bytes: image, mime: sniffImageMime(image) || mime || 'image/jpeg' };
  }

  function mp4Artwork(bytes) {
    if (asciiAt(bytes, 4, 4) !== 'ftyp') {
      return null;
    }
    const cover = indexOfAscii(bytes, 'covr', 0, Math.min(bytes.length, 4 * 1024 * 1024));
    if (cover < 0) {
      return null;
    }
    const data = indexOfAscii(bytes, 'data', cover + 4, Math.min(bytes.length, cover + 4096));
    if (data < 4) {
      return null;
    }
    const size = readUint32BE(bytes, data - 4);
    if (size < 16) {
      return null;
    }
    const start = data + 12;
    const end = Math.min(bytes.length, data - 4 + size);
    if (end <= start) {
      return null;
    }
    const image = bytes.slice(start, end);
    return { bytes: image, mime: sniffImageMime(image) || 'image/jpeg' };
  }

  function readUint32BE(bytes, offset) {
    return ((bytes[offset] << 24) | (bytes[offset + 1] << 16)
      | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
  }

  function readSyncSafe(bytes, offset) {
    return ((bytes[offset] & 0x7f) << 21)
      | ((bytes[offset + 1] & 0x7f) << 14)
      | ((bytes[offset + 2] & 0x7f) << 7)
      | (bytes[offset + 3] & 0x7f);
  }

  function asciiAt(bytes, offset, length) {
    let value = '';
    for (let index = 0; index < length && offset + index < bytes.length; index += 1) {
      value += String.fromCharCode(bytes[offset + index]);
    }
    return value;
  }

  function indexOfAscii(bytes, text, from, to) {
    const start = Math.max(0, from || 0);
    const end = Math.min(bytes.length, to == null ? bytes.length : to);
    outer:
    for (let index = start; index <= end - text.length; index += 1) {
      for (let offset = 0; offset < text.length; offset += 1) {
        if (bytes[index + offset] !== text.charCodeAt(offset)) {
          continue outer;
        }
      }
      return index;
    }
    return -1;
  }

  function findByte(bytes, value, from, to) {
    const end = Math.min(bytes.length, to == null ? bytes.length : to);
    for (let index = Math.max(0, from); index < end; index += 1) {
      if (bytes[index] === value) {
        return index;
      }
    }
    return -1;
  }

  function findTextTerminator(bytes, from, to, encoding) {
    if (encoding === 1 || encoding === 2) {
      for (let index = Math.max(0, from); index + 1 < to; index += 1) {
        if (bytes[index] === 0 && bytes[index + 1] === 0) {
          return index;
        }
      }
      return -1;
    }
    return findByte(bytes, 0, from, to);
  }

  function sniffImageMime(bytes) {
    if (!bytes || bytes.length < 4) {
      return null;
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'image/jpeg';
    }
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      return 'image/png';
    }
    if (asciiAt(bytes, 0, 6) === 'GIF87a' || asciiAt(bytes, 0, 6) === 'GIF89a') {
      return 'image/gif';
    }
    if (asciiAt(bytes, 0, 4) === 'RIFF' && asciiAt(bytes, 8, 4) === 'WEBP') {
      return 'image/webp';
    }
    if (asciiAt(bytes, 0, 2) === 'BM') {
      return 'image/bmp';
    }
    return null;
  }

  function userInitial() {
    return state.user && state.user.email ? state.user.email.charAt(0).toUpperCase() : '?';
  }

  function updateSelection() {
    document.querySelectorAll('#filesSurface [data-hash]').forEach((element) => {
      element.classList.toggle('is-selected', element.dataset.hash === state.selectedHash);
    });
  }

  function renderStorage() {
    const user = state.user;
    const files = state.files.filter((entry) => !entry.isFolder);
    const folders = state.files.filter((entry) => entry.isFolder);
    const used = user ? Number(user.usedBytes) || 0 : 0;
    const quota = user ? Number(user.quotaBytes) || 0 : 0;
    const percent = quota > 0 ? Math.min(100, (used / quota) * 100) : 0;
    const plainTotal = files.reduce((sum, entry) => sum + (entry.sizeBytes || 0), 0);
    const storedTotal = files.reduce((sum, entry) => sum + (entry.storedSizeBytes || 0), 0);
    const overhead = Math.max(0, storedTotal - plainTotal);
    const top = files.slice().sort((a, b) => b.sizeBytes - a.sizeBytes).slice(0, 5);

    const topRows = top.length
      ? top.map((entry) => '<div class="storage-row"><span>' + escapeHtml(entry.name)
        + '</span><span>' + formatBytes(entry.sizeBytes) + '</span></div>').join('')
      : '<p class="muted">No files.</p>';

    $('storageView').innerHTML =
      '<div class="storage-overview">'
      + '<div class="storage-main-stat"><span>Storage used</span><strong>'
      + formatBytes(used) + '<small> / ' + formatBytes(quota) + '</small></strong></div>'
      + '<div class="meter"><span style="width:' + percent + '%"></span></div>'
      + '<p class="storage-percent">' + percent.toFixed(1) + '% of quota · '
      + formatBytes(Math.max(0, quota - used)) + ' left</p>'
      + '</div>'
      + '<div class="storage-stats">'
      + '<div><span>Files</span><strong>' + files.length + '</strong></div>'
      + '<div><span>Folders</span><strong>' + folders.length + '</strong></div>'
      + '<div><span>In trash</span><strong>' + state.trash.length + '</strong></div>'
      + '<div><span>Encrypted</span><strong>' + formatBytes(storedTotal) + '</strong></div>'
      + '</div>'
      + '<div class="storage-block"><h2>Largest files</h2>' + topRows + '</div>'
      + '<div class="storage-block"><h2>Encryption overhead</h2>'
      + '<div class="storage-row"><span>Plain data</span><span>' + formatBytes(plainTotal) + '</span></div>'
      + '<div class="storage-row"><span>Encrypted blobs</span><span>' + formatBytes(storedTotal) + '</span></div>'
      + '<div class="storage-row"><span>IV + tag + header</span><span>' + formatBytes(overhead) + '</span></div>'
      + '</div>';
  }

  function browserInfo() {
    const ua = navigator.userAgent;
    let browser = 'Browser';
    let system = 'System';

    if (/Edg\//.test(ua)) {
      browser = 'Microsoft Edge';
    } else if (/Firefox\//.test(ua)) {
      browser = 'Firefox';
    } else if (/Chrome\//.test(ua)) {
      browser = 'Chrome';
    } else if (/Safari\//.test(ua)) {
      browser = 'Safari';
    }

    if (/Windows/.test(ua)) {
      system = 'Windows';
    } else if (/Android/.test(ua)) {
      system = 'Android';
    } else if (/iPhone|iPad|iPod/.test(ua)) {
      system = 'iOS';
    } else if (/Mac OS X/.test(ua)) {
      system = 'macOS';
    } else if (/Linux/.test(ua)) {
      system = 'Linux';
    }

    return { browser: browser, system: system };
  }

  function renderComputers() {
    const info = browserInfo();
    const started = state.sessionStartedAt ? formatDate(new Date(state.sessionStartedAt).toISOString()) : '—';

    $('computersView').innerHTML =
      '<div class="device-card">'
      + '<div class="device-identity"><svg class="icon"><use href="#i-computers"></use></svg>'
      + '<div><strong>' + escapeHtml(info.browser) + ' on ' + escapeHtml(info.system) + '</strong>'
      + '<span>This browser · session active</span></div></div>'
      + '<div><span class="device-label">Signed in</span><strong>' + escapeHtml(started) + '</strong></div>'
      + '<div><span class="device-label">Key</span><strong>in tab memory</strong></div>'
      + '<div class="device-status">Online</div>'
      + '</div>'
      + '<div class="storage-block">'
      + '<h2>How devices work</h2>'
      + '<p class="muted">SkyVault does not keep a list of devices or IP addresses in this view. '
      + 'Each browser unlocks the drive separately: after signing in, the master key is recreated '
      + 'from your password locally and kept only in this tab\'s memory. Closing the tab forgets the key.</p>'
      + '<p class="muted">Signing out invalidates the session on the server.</p>'
      + '</div>';
  }

  function isGalleryView(view) {
    return GALLERY_VIEWS.indexOf(view) >= 0;
  }

  function viewModeStorageKey(view) {
    return isGalleryView(view) ? 'skyvaultViewMode:' + view : 'skyvaultViewMode';
  }

  function storedViewMode(view) {
    let stored = null;
    try {
      stored = localStorage.getItem(viewModeStorageKey(view));
    } catch (error) {
      stored = null;
    }
    if (stored === 'grid' || stored === 'list') {
      return stored;
    }
    return isGalleryView(view) ? 'grid' : 'list';
  }

  function syncViewModeButtons() {
    document.querySelectorAll('.view-button[data-view-mode]').forEach((button) => {
      const active = button.dataset.viewMode === state.viewMode;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    const gridButton = document.querySelector('.view-button[data-view-mode="grid"]');
    if (gridButton) {
      const label = isGalleryView(state.view) ? 'Gallery' : 'Grid';
      gridButton.title = label;
      gridButton.setAttribute('aria-label', label + ' view');
    }
  }

  function setView(view, path) {
    if (state.planExpired && view !== 'settings') {
      notify('The account is disabled. Choose a plan to reactivate it.', 'error');
      view = 'settings';
      path = '';
    }
    state.view = view;
    state.viewMode = storedViewMode(view);
    syncViewModeButtons();
    state.path = view === 'home' ? normalizePath(path) : '';
    state.search = '';
    state.selectedHash = null;
    $('searchInput').value = '';

    if (view === 'recent' || view === 'trash') {
      state.sort = 'modified-desc';
      $('sortSelect').value = state.sort;
    }

    closeContextMenu();
    $('accountPanel').hidden = true;
    render();
    document.querySelector('.workspace').scrollTop = 0;
  }

  function setViewMode(mode, options = {}) {
    state.viewMode = mode === 'grid' ? 'grid' : 'list';
    if (options.persist !== false) {
      try {
        localStorage.setItem(viewModeStorageKey(state.view), state.viewMode);
      } catch (error) {
        // The view still changes in this tab when storage is unavailable.
      }
    }
    syncViewModeButtons();
    const surface = $('filesSurface');
    if (surface) {
      surface.dataset.viewMode = state.viewMode;
    }
    if (state.inApp && options.render !== false) {
      render();
    }
  }

  function uploadFolder() {
    return state.view === 'home' ? state.path : '';
  }

  async function openEntry(entry) {
    if (!guardIntegrity(entry)) {
      return;
    }
    if (entry.isFolder) {
      setView('home', entry.path);
      return;
    }
    await previewEntry(entry);
  }

  async function toggleStar(entry) {
    try {
      await api('/api/files/' + entry.pathHash + '/star', { method: 'POST' });
      await refreshData(false);
      notify(entry.starred ? 'Star removed.' : 'Star added.');
    } catch (error) {
      notify(error.message, 'error');
    }
  }

  function collectWithDescendants(entry, list) {
    if (!entry.isFolder) {
      return [entry];
    }
    return [entry].concat(list.filter((candidate) =>
      candidate.pathHash !== entry.pathHash && candidate.path.startsWith(entry.path + '/')));
  }

  async function trashEntry(entry) {
    const children = collectWithDescendants(entry, state.files);
    const confirmed = await confirmAction(
      'Move to trash?',
      '"' + entry.name + '"' + (entry.isFolder ? ' and its contents (' + (children.length - 1) + ' items)' : '')
      + ' will be moved to trash. You can restore it later.',
      'Move to trash'
    );
    if (!confirmed) {
      return;
    }

    try {
      for (const item of children) {
        await api('/api/files/' + item.pathHash + '/trash', { method: 'POST' });
      }
      state.selectedHash = null;
      await refreshData(false);
      notify('Moved to trash.');
    } catch (error) {
      notify(error.message, 'error');
      await refreshDataSafe(false);
    }
  }

  async function restoreEntry(entry) {
    const children = collectWithDescendants(entry, state.trash);
    try {
      for (const item of children) {
        await api('/api/files/' + item.pathHash + '/restore', { method: 'POST' });
      }
      state.selectedHash = null;
      await refreshData(false);
      notify('Restored from trash.');
    } catch (error) {
      notify(error.message, 'error');
      await refreshDataSafe(false);
    }
  }

  async function deleteEntry(entry) {
    const children = collectWithDescendants(entry, state.trash);
    const confirmed = await confirmAction(
      'Delete permanently?',
      '"' + entry.name + '"' + (entry.isFolder ? ' and all of its contents' : '')
      + ' will be permanently deleted. This cannot be undone.',
      'Delete permanently'
    );
    if (!confirmed) {
      return;
    }

    children.sort((a, b) => b.path.split('/').length - a.path.split('/').length);
    try {
      for (const item of children) {
        await api('/api/files/' + item.pathHash, { method: 'DELETE' });
      }
      state.selectedHash = null;
      await refreshData(false);
      notify('Permanently deleted.');
    } catch (error) {
      notify(error.message, 'error');
      await refreshDataSafe(false);
    }
  }

  async function emptyTrash() {
    if (!state.trash.length) {
      return;
    }
    const confirmed = await confirmAction(
      'Empty trash?',
      'All items in trash (' + state.trash.length + ') will be permanently deleted. This cannot be undone.',
      'Empty trash'
    );
    if (!confirmed) {
      return;
    }

    const items = state.trash.slice().sort((a, b) => b.path.split('/').length - a.path.split('/').length);
    try {
      for (const item of items) {
        await api('/api/files/' + item.pathHash, { method: 'DELETE' });
      }
      state.selectedHash = null;
      await refreshData(false);
      notify('Trash emptied.');
    } catch (error) {
      notify(error.message, 'error');
      await refreshDataSafe(false);
    }
  }

  async function moveEntryTo(entry, newPath) {
    const target = normalizePath(newPath);
    if (!target || target === entry.path) {
      return;
    }
    if (entry.isFolder && (target === entry.path || target.startsWith(entry.path + '/'))) {
      notify('You cannot move a folder into itself.', 'error');
      return;
    }

    const affected = collectWithDescendants(entry, state.files);
    const mappings = affected.map((item) => ({
      item: item,
      newPath: target + item.path.slice(entry.path.length)
    }));

    const affectedHashes = new Set(affected.map((item) => item.pathHash));
    const lowered = new Set(state.files
      .filter((item) => !affectedHashes.has(item.pathHash))
      .map((item) => item.path.toLowerCase()));
    if (mappings.some((mapping) => lowered.has(mapping.newPath.toLowerCase()))) {
      notify('An item with this name already exists in the target folder.', 'error');
      return;
    }

    try {
      for (const mapping of mappings) {
        const meta = await C.encryptPath(mapping.newPath);
        await api('/api/files/' + mapping.item.pathHash + '/move', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pathHash: meta.pathHash,
            encryptedVirtualPath: meta.encryptedVirtualPath,
            virtualPathIv: meta.virtualPathIv
          })
        });
      }
      await refreshData(false);
      notify('Moved.');
    } catch (error) {
      notify(error.message, 'error');
      await refreshDataSafe(false);
    }
  }

  async function renameEntry(entry) {
    const value = await askText('Rename', 'Enter a new name for "' + entry.name + '".', entry.name);
    if (!value || value === entry.name) {
      return;
    }
    if (/[\\/]/.test(value)) {
      notify('The name cannot contain slashes.', 'error');
      return;
    }
    await moveEntryTo(entry, joinPath(parentPath(entry.path), sanitizeName(value)));
  }

  async function moveEntryDialog(entry) {
    const value = await askText(
      'Move',
      'Enter the destination folder. Leave empty for My Drive.',
      parentPath(entry.path),
      'e.g. Documents/2026',
      true
    );
    if (value === null) {
      return;
    }
    const folder = normalizePath(value);
    await moveEntryTo(entry, joinPath(folder, entry.name));
  }

  async function moveInto(source, targetFolder) {
    if (source.pathHash === targetFolder.pathHash) {
      return;
    }
    if (parentPath(source.path) === targetFolder.path) {
      return;
    }
    await moveEntryTo(source, joinPath(targetFolder.path, source.name));
  }

  async function createFolder() {
    const folder = uploadFolder();
    const value = await askText('New folder', 'Enter a folder name.', '', 'New folder');
    if (value === null) {
      return;
    }
    const name = sanitizeName(value);
    if (!name) {
      return;
    }

    const reserved = new Set(state.files.map((entry) => entry.path.toLowerCase()));
    const path = uniquePath(folder, name, reserved);

    try {
      const meta = await C.encryptPath(path);
      await api('/api/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pathHash: meta.pathHash,
          encryptedVirtualPath: meta.encryptedVirtualPath,
          virtualPathIv: meta.virtualPathIv
        })
      });
      await refreshData(false);
      notify('Created folder "' + displayName(path) + '".');
    } catch (error) {
      notify(error.message, 'error');
    }
  }

  function uniquePath(folder, name, reserved) {
    const clean = sanitizeName(name) || 'file';
    const existing = reserved || new Set(state.files.map((entry) => entry.path.toLowerCase()));
    const direct = joinPath(folder, clean);
    if (!existing.has(direct.toLowerCase())) {
      return direct;
    }

    const dot = clean.lastIndexOf('.');
    const base = dot > 0 ? clean.slice(0, dot) : clean;
    const extension = dot > 0 ? clean.slice(dot) : '';

    for (let index = 1; index < 1000; index += 1) {
      const candidate = joinPath(folder, base + ' (' + index + ')' + extension);
      if (!existing.has(candidate.toLowerCase())) {
        return candidate;
      }
    }
    return joinPath(folder, base + ' (' + Date.now() + ')' + extension);
  }

  function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  async function fetchPlain(entry) {
    const response = await api('/api/files/' + entry.pathHash + '/content', { timeoutMs: 0 });
    const buffer = await response.arrayBuffer();
    return C.decryptBlob(buffer);
  }

  async function downloadEntry(entry) {
    if (!guardIntegrity(entry)) {
      return;
    }
    try {
      notify('Decrypting "' + entry.name + '"...');
      const plain = await fetchPlain(entry);
      const ext = extensionOf(entry.name);
      saveBlob(new Blob([plain], { type: mimeFor(ext) }), entry.name);
      notify('Downloaded "' + entry.name + '".');
    } catch (error) {
      notify(error.message, 'error');
    }
  }

  function releasePreviewUrl() {
    if (state.previewUrl) {
      URL.revokeObjectURL(state.previewUrl);
      state.previewUrl = null;
    }
  }

  async function previewEntry(entry) {
    if (!guardIntegrity(entry)) {
      return;
    }
    $('previewTitle').textContent = entry.name;
    $('previewBody').innerHTML = '<p class="preview-note">Decrypting in your browser...</p>';
    $('previewModal').hidden = false;

    try {
      const plain = await fetchPlain(entry);
      const ext = extensionOf(entry.name);
      releasePreviewUrl();

      if (IMAGE_EXT.includes(ext)) {
        state.previewUrl = URL.createObjectURL(new Blob([plain], { type: mimeFor(ext) }));
        $('previewBody').innerHTML = '<img src="' + state.previewUrl + '" alt="">';
      } else if (VIDEO_EXT.includes(ext)) {
        state.previewUrl = URL.createObjectURL(new Blob([plain], { type: mimeFor(ext) }));
        $('previewBody').innerHTML = '<video controls src="' + state.previewUrl + '"></video>';
      } else if (AUDIO_EXT.includes(ext)) {
        state.previewUrl = URL.createObjectURL(new Blob([plain], { type: mimeFor(ext) }));
        $('previewBody').innerHTML = '<audio controls src="' + state.previewUrl + '"></audio>';
      } else if (ext === 'pdf') {
        state.previewUrl = URL.createObjectURL(new Blob([plain], { type: 'application/pdf' }));
        // Chrome's built-in PDF viewer does not render inside a sandboxed
        // iframe. The viewer itself is a separate browser process; the blob is
        // same-origin and the PDF is never inserted into the app document.
        $('previewBody').innerHTML = '<iframe class="preview-frame" src="' + state.previewUrl + '" title="PDF"></iframe>';
      } else if (TEXT_EXT.includes(ext) || isProbablyText(plain)) {
        const slice = plain.length > PREVIEW_TEXT_LIMIT ? plain.subarray(0, PREVIEW_TEXT_LIMIT) : plain;
        const text = new TextDecoder('utf-8', { fatal: false }).decode(slice);
        $('previewBody').innerHTML = '<pre>' + escapeHtml(text)
          + (plain.length > slice.length ? '\n\n... preview truncated' : '') + '</pre>';
      } else {
        $('previewBody').innerHTML = '<p class="preview-note">No preview available for this file type. Download the file to open it.</p>';
      }
    } catch (error) {
      $('previewBody').innerHTML = '<p class="preview-note preview-error">' + escapeHtml(error.message) + '</p>';
    }
  }

  function isProbablyText(bytes) {
    const sample = bytes.subarray(0, Math.min(bytes.length, 512));
    if (!sample.length) {
      return true;
    }
    let suspicious = 0;
    for (const byte of sample) {
      if (byte === 0) {
        return false;
      }
      if (byte < 9 || (byte > 13 && byte < 32)) {
        suspicious += 1;
      }
    }
    return suspicious / sample.length < 0.05;
  }

  function closePreview() {
    releasePreviewUrl();
    $('previewBody').innerHTML = '';
    $('previewModal').hidden = true;
  }

  function uploadFiles(files, folder) {
    const list = Array.from(files || []);
    if (!list.length) {
      return;
    }
    if (state.view !== 'home') {
      notify('Files will be added to My Drive.');
    }
    performUpload(list.map((file) => ({ file: file, folder: folder })));
  }

  async function uploadRelativeEntries(entries) {
    if (!entries.length) {
      return;
    }

    const base = uploadFolder();
    const known = new Set(state.files.map((entry) => entry.path.toLowerCase()));
    const foldersToCreate = new Set();

    for (const entry of entries) {
      const parts = entry.path.split('/').filter(Boolean);
      let current = base;
      for (const directory of parts.slice(0, -1)) {
        const next = joinPath(current, directory);
        if (!known.has(next.toLowerCase())) {
          foldersToCreate.add(next);
          known.add(next.toLowerCase());
        }
        current = next;
      }
    }

    if (foldersToCreate.size) {
      try {
        const ordered = Array.from(foldersToCreate)
          .sort((a, b) => a.split('/').length - b.split('/').length);
        for (const path of ordered) {
          const meta = await C.encryptPath(path);
          await api('/api/folders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              pathHash: meta.pathHash,
              encryptedVirtualPath: meta.encryptedVirtualPath,
              virtualPathIv: meta.virtualPathIv
            })
          });
        }
        await refreshData(false);
      } catch (error) {
        notify(error.message, 'error');
        return;
      }
    }

    const items = entries.map((entry) => {
      const parts = entry.path.split('/').filter(Boolean);
      return { file: entry.file, folder: joinPath(base, parts.slice(0, -1).join('/')) };
    });

    performUpload(items);
  }

  function handleFolderUpload(fileList) {
    const entries = Array.from(fileList || []).map((file) => ({
      file: file,
      path: String(file.webkitRelativePath || file.name).split('/').filter(Boolean).join('/')
    }));
    uploadRelativeEntries(entries);
  }

  function readDirectoryEntries(reader) {
    return new Promise((resolve, reject) => reader.readEntries(resolve, reject));
  }

  function readDroppedEntry(entry, parentPath, collected) {
    const path = joinPath(parentPath, entry.name);

    if (entry.isFile) {
      return new Promise((resolve, reject) => {
        entry.file((file) => {
          collected.push({ file: file, path: path });
          resolve();
        }, reject);
      });
    }

    if (!entry.isDirectory) {
      return Promise.resolve();
    }

    const reader = entry.createReader();
    const readBatch = () => readDirectoryEntries(reader).then((batch) => {
      if (!batch.length) {
        return undefined;
      }
      return batch.reduce((chain, child) =>
        chain.then(() => readDroppedEntry(child, path, collected)), Promise.resolve())
        .then(readBatch);
    });

    return readBatch();
  }

  async function handleWorkspaceDrop(dataTransfer) {
    const transferItems = Array.from(dataTransfer.items || []);
    const entries = transferItems
      .map((item) => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))
      .filter(Boolean);

    if (entries.length) {
      try {
        const collected = [];
        for (const entry of entries) {
          await readDroppedEntry(entry, '', collected);
        }
        await uploadRelativeEntries(collected);
      } catch (error) {
        notify(error.message || 'Could not read the dropped files.', 'error');
      }
      return;
    }

    if (dataTransfer.files && dataTransfer.files.length) {
      uploadFiles(dataTransfer.files, uploadFolder());
    }
  }

  function showUploadToast(items) {
    $('uploadToast').hidden = false;
    $('uploadTitle').textContent = 'Uploading ' + items.length + ' '
      + plural(items.length, 'file', 'files');
    $('uploadSubtitle').textContent = 'Files are encrypted in this tab before upload.';
    $('uploadMeter').style.width = '0%';
    $('uploadQueue').innerHTML = items.map((item, index) =>
      '<div class="upload-item" data-upload-index="' + index + '" data-status="pending">'
      + '<div class="upload-item-head">'
      + '<span class="upload-item-name" title="' + escapeHtml(item.file.name) + '">'
      + escapeHtml(item.file.name) + '</span>'
      + '<span class="upload-item-detail">Waiting...</span>'
      + '</div>'
      + '<div class="upload-item-meter" aria-hidden="true"><span></span></div>'
      + '</div>').join('');
  }

  function setUploadItem(index, status, detail) {
    const node = $('uploadQueue').querySelector('[data-upload-index="' + index + '"]');
    if (!node) {
      return;
    }
    node.dataset.status = status;
    const label = node.querySelector('.upload-item-detail');
    if (label) {
      label.textContent = detail;
    }
  }

  function setUploadItemProgress(index, percent) {
    const node = $('uploadQueue').querySelector('[data-upload-index="' + index + '"]');
    if (!node) {
      return;
    }
    const bar = node.querySelector('.upload-item-meter span');
    if (bar) {
      bar.style.width = Math.max(0, Math.min(100, percent)) + '%';
    }
  }

  function updateUploadProgress(done, total) {
    noteActivity();
    $('uploadMeter').style.width = total ? Math.round((done / total) * 100) + '%' : '0%';
    $('uploadSubtitle').textContent = done + ' of ' + total + ' · AES-GCM encryption in your browser';
  }

  async function performUpload(items) {
    if (!items.length) {
      return;
    }
    if (state.uploading) {
      notify('An upload is already in progress. Wait for it to finish.', 'error');
      return;
    }

    state.uploading = true;
    const total = items.length;
    const reserved = new Set(state.files.map((entry) => entry.path.toLowerCase()));
    const quota = state.user ? Number(state.user.quotaBytes) || 0 : 0;
    let projectedUsed = state.user ? Number(state.user.usedBytes) || 0 : 0;
    let succeeded = 0;
    let failed = 0;

    showUploadToast(items);
    updateUploadProgress(0, total);

    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      const file = item.file;
      const path = uniquePath(item.folder, file.name, reserved);
      reserved.add(path.toLowerCase());

      try {
        if (quota > 0 && projectedUsed + file.size > quota) {
          throw new Error('The account storage limit has been exceeded.');
        }
        if (!C.loadMasterKey()) {
          throw new Error('No key in this tab.');
        }

        setUploadItem(index, 'working', 'Encrypting...');
        setUploadItemProgress(index, 0);
        const meta = await C.encryptPath(path);
        const encrypted = await C.encryptBlob(await file.arrayBuffer());

        setUploadItem(index, 'working', 'Uploading 0%');
        setUploadItemProgress(index, 0);
        const form = new FormData();
        form.append('pathHash', meta.pathHash);
        form.append('encryptedVirtualPath', meta.encryptedVirtualPath);
        form.append('virtualPathIv', meta.virtualPathIv);
        form.append('sizeBytes', String(file.size));
        form.append('blob', encrypted, 'blob.bin');

        await uploadWithProgress(form, (loaded, total) => {
          const percent = Math.max(0, Math.min(99, Math.round((loaded / total) * 100)));
          setUploadItem(index, 'working',
            'Uploading ' + percent + '% · ' + formatBytes(loaded) + ' / ' + formatBytes(total));
          setUploadItemProgress(index, percent);
        });
        setUploadItemProgress(index, 100);
        projectedUsed += file.size;
        succeeded += 1;
        setUploadItem(index, 'done', 'Encrypted and uploaded');
      } catch (error) {
        failed += 1;
        setUploadItem(index, 'error', error.message || 'Upload failed');
      }

      updateUploadProgress(index + 1, total);
    }

    state.uploading = false;
    $('uploadTitle').textContent = failed ? 'Upload finished' : 'Upload complete';
    $('uploadSubtitle').textContent = 'Done: ' + succeeded + ' · errors: ' + failed;

    if (succeeded) {
      await refreshDataSafe(false);
    }
    if (!failed) {
      setTimeout(() => {
        if (!state.uploading) {
          $('uploadToast').hidden = true;
        }
      }, 4600);
    }
  }

  function openContextMenu(entry, anchor) {
    const menu = $('contextMenu');
    $('accountPanel').hidden = true;
    menuActions = [];

    if (!entry) {
      menuActions = [
        { label: 'New folder', action: createFolder },
        { label: 'Upload files', action: () => $('fileInput').click() },
        { label: 'Upload folder', action: () => $('folderInput').click() },
        { label: 'Refresh', action: refresh }
      ];
    } else if (entry.isTrashed) {
      menuActions = [
        { label: 'Restore', action: () => restoreEntry(entry) },
        { label: 'Delete permanently', action: () => deleteEntry(entry) },
        { label: 'Details', action: () => showInfo(entry) }
      ];
    } else {
      menuActions = [
        { label: entry.isFolder ? 'Open' : 'Preview', action: () => openEntry(entry) }
      ];
      if (!entry.isFolder) {
        menuActions.push({ label: 'Download', action: () => downloadEntry(entry) });
      }
      menuActions.push({ label: entry.starred ? 'Remove star' : 'Add star', action: () => toggleStar(entry) });
      menuActions.push({ label: 'Rename', action: () => renameEntry(entry) });
      menuActions.push({ label: 'Move', action: () => moveEntryDialog(entry) });
      menuActions.push({ label: 'Details', action: () => showInfo(entry) });
      menuActions.push({ label: 'Move to trash', action: () => trashEntry(entry) });
    }

    menu.innerHTML = menuActions.map((item, index) =>
      '<button type="button" role="menuitem" data-index="' + index + '">'
      + escapeHtml(item.label) + '</button>').join('');
    menu.hidden = false;

    const isElement = anchor instanceof Element;
    const rect = isElement
      ? anchor.getBoundingClientRect()
      : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };

    let left = isElement ? rect.right - menu.offsetWidth : rect.left;
    let top = rect.bottom + 6;
    const margin = 8;

    if (left + menu.offsetWidth > window.innerWidth - margin) {
      left = window.innerWidth - menu.offsetWidth - margin;
    }
    if (top + menu.offsetHeight > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - menu.offsetHeight - 4);
    }

    menu.style.left = Math.max(margin, left) + 'px';
    menu.style.top = Math.max(margin, top) + 'px';
  }

  function closeContextMenu() {
    const menu = $('contextMenu');
    if (!menu) {
      return;
    }
    menu.hidden = true;
    menuActions = [];
  }

  function closeModalElement(id) {
    if (id === 'previewModal') {
      closePreview();
      return;
    }
    if (id === 'passwordModal') {
      closePasswordChange();
      return;
    }
    if (id === 'recoveryModal') {
      closeRecovery();
      return;
    }
    if (id === 'deleteAccountModal') {
      closeDeleteAccount();
      return;
    }
    $(id).hidden = true;
  }

  function askText(title, message, value = '', placeholder = '', allowEmpty = false) {
    $('modalTitle').textContent = title;
    $('modalMessage').textContent = message;
    const input = $('modalInput');
    input.hidden = false;
    input.value = value;
    input.placeholder = placeholder;
    modalAllowEmpty = allowEmpty;
    $('modalOk').textContent = 'Save';
    $('modal').hidden = false;
    setTimeout(() => {
      input.focus();
      input.select();
    }, 0);
    return new Promise((resolve) => {
      modalResolver = resolve;
    });
  }

  function confirmAction(title, message, okLabel) {
    $('modalTitle').textContent = title;
    $('modalMessage').textContent = message;
    const input = $('modalInput');
    input.hidden = true;
    input.value = '';
    modalAllowEmpty = false;
    $('modalOk').textContent = okLabel || 'OK';
    $('modal').hidden = false;
    setTimeout(() => $('modalOk').focus(), 0);
    return new Promise((resolve) => {
      modalResolver = resolve;
    });
  }

  function cancelModal() {
    const resolve = modalResolver;
    modalResolver = null;
    $('modal').hidden = true;
    if (resolve) {
      resolve(null);
    }
  }

  function showInfo(entry) {
    $('infoList').innerHTML =
      '<dt>Name</dt><dd>' + escapeHtml(entry.name) + '</dd>'
      + '<dt>Path</dt><dd>' + escapeHtml(entry.path) + '</dd>'
      + '<dt>Type</dt><dd>' + (entry.isFolder ? 'Folder' : escapeHtml(extensionOf(entry.name).toUpperCase() || 'file'))
      + '</dd>'
      + '<dt>Size</dt><dd>' + (entry.isFolder ? '—' : formatBytes(entry.sizeBytes)) + '</dd>'
      + '<dt>On server</dt><dd>'
      + (entry.isFolder ? '—' : formatBytes(entry.storedSizeBytes) + ' (encrypted)') + '</dd>'
      + '<dt>Modified</dt><dd>' + formatDate(entry.modifiedAt) + '</dd>'
      + '<dt>Starred</dt><dd>' + (entry.starred ? 'Yes' : 'No') + '</dd>'
      + '<dt>Hash</dt><dd class="mono">' + escapeHtml(entry.pathHash) + '</dd>';
    $('infoModal').hidden = false;
  }

  function bindEvents() {
    document.querySelectorAll('[data-auth-mode]').forEach((button) => {
      button.addEventListener('click', () => setAuthMode(button.dataset.authMode));
    });
    $('authForm').addEventListener('submit', handleAuthSubmit);
    $('recoveryLink').addEventListener('click', openRecovery);
    $('recoveryForm').addEventListener('submit', handleRecovery);

    document.querySelectorAll('.nav-item[data-view]').forEach((button) => {
      button.addEventListener('click', () => setView(button.dataset.view, button.dataset.path || ''));
    });
    document.querySelectorAll('[data-action="root"]').forEach((button) => {
      button.addEventListener('click', () => setView('home', ''));
    });
    document.querySelectorAll('[data-nav="home"]').forEach((button) => {
      button.addEventListener('click', () => setView('home', ''));
    });

    document.querySelectorAll('.view-button[data-view-mode]').forEach((button) => {
      button.addEventListener('click', () => setViewMode(button.dataset.viewMode));
    });

    $('uploadButton').addEventListener('click', () => $('fileInput').click());
    $('newFolderButton').addEventListener('click', createFolder);
    $('emptyTrashButton').addEventListener('click', emptyTrash);
    $('fileInput').addEventListener('change', (event) => {
      const files = Array.from(event.target.files || []);
      event.target.value = '';
      uploadFiles(files, uploadFolder());
    });
    $('folderInput').addEventListener('change', (event) => {
      const files = Array.from(event.target.files || []);
      event.target.value = '';
      handleFolderUpload(files);
    });

    $('searchInput').addEventListener('input', (event) => {
      state.search = event.target.value;
      render();
    });
    $('typeFilter').addEventListener('change', (event) => {
      state.typeFilter = event.target.value;
      render();
    });
    $('sortSelect').addEventListener('change', (event) => {
      state.sort = event.target.value;
      render();
    });

    $('accountButton').addEventListener('click', (event) => {
      event.stopPropagation();
      $('accountPanel').hidden = !$('accountPanel').hidden;
      setThemeMenu(false);
    });
    $('settingsButton').addEventListener('click', (event) => {
      event.stopPropagation();
      $('accountPanel').hidden = true;
      setThemeMenu(false);
      setView('settings');
    });
    $('plansButton').addEventListener('click', () => {
      $('accountPanel').hidden = true;
      setView('settings');
    });
    $('settingsPanel').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-plan]');
      if (button && !button.disabled) {
        changePlan(button.dataset.plan);
      }
    });
    $('themeButton').addEventListener('click', (event) => {
      event.stopPropagation();
      setThemeMenu($('themeMenu').hidden);
      $('accountPanel').hidden = true;
    });
    document.querySelectorAll('[data-theme-option]').forEach((button) => {
      button.addEventListener('click', () => {
        applyTheme(button.dataset.themeOption, true);
        persistTheme(button.dataset.themeOption);
        setThemeMenu(false);
        $('themeButton').focus();
      });
    });
    $('helpButton').addEventListener('click', () => {
      $('aboutModal').hidden = false;
    });
    $('logoutButton').addEventListener('click', () => logout());
    ['pointerdown', 'keydown', 'touchstart', 'wheel'].forEach((type) => {
      document.addEventListener(type, noteActivity, { passive: true });
    });
    document.addEventListener('scroll', noteActivity, { passive: true, capture: true });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        checkIdle();
      }
    });
    $('changePasswordButton').addEventListener('click', openPasswordChange);
    $('passwordForm').addEventListener('submit', handlePasswordChange);
    $('recoveryButton').addEventListener('click', downloadRecovery);
    $('recoveryBannerDownload').addEventListener('click', downloadRecovery);
    $('recoveryBannerDismiss').addEventListener('click', () => {
      acknowledgeRecovery(state.user && state.user.userId);
      updateRecoveryBanner();
      notify('Recovery card marked as saved. Keep it offline.', 'success');
    });
    $('deleteAccountButton').addEventListener('click', openDeleteAccount);
    $('deleteAccountForm').addEventListener('submit', handleDeleteAccount);

    $('uploadClose').addEventListener('click', () => {
      $('uploadToast').hidden = true;
    });

    $('breadcrumbs').addEventListener('click', (event) => {
      const button = event.target.closest('[data-crumb]');
      if (button) {
        setView('home', button.dataset.crumb);
      }
    });

    $('contextMenu').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-index]');
      if (!button) {
        return;
      }
      const action = menuActions[Number(button.dataset.index)];
      closeContextMenu();
      if (action) {
        action.action();
      }
    });

    document.addEventListener('click', (event) => {
      const passwordToggle = event.target.closest('[data-password-toggle]');
      if (passwordToggle) {
        event.preventDefault();
        togglePasswordVisibility(passwordToggle);
      }
      if (!event.target.closest('#contextMenu') && !event.target.closest('[data-menu]')) {
        closeContextMenu();
      }
      if (!event.target.closest('#accountPanel') && !event.target.closest('#accountButton')) {
        $('accountPanel').hidden = true;
      }
      if (!event.target.closest('#themeMenu') && !event.target.closest('#themeButton')) {
        setThemeMenu(false);
      }
    });

    window.addEventListener('scroll', closeContextMenu, { passive: true });
    window.addEventListener('resize', closeContextMenu);
    window.addEventListener('storage', (event) => {
      if (!event.key || event.key.startsWith('skyvaultRecoveryAck:')) {
        updateRecoveryBanner();
      }
    });

    bindSurfaceEvents();
    bindWorkspaceDrop();
    bindModalEvents();
    bindKeys();
  }

  function bindSurfaceEvents() {
    const surface = $('filesSurface');

    surface.addEventListener('click', (event) => {
      const menuButton = event.target.closest('[data-menu]');
      if (menuButton) {
        const entry = findEntry(menuButton.dataset.menu);
        if (entry) {
          state.selectedHash = entry.pathHash;
          updateSelection();
          openContextMenu(entry, menuButton);
        }
        return;
      }

      const openButton = event.target.closest('[data-open]');
      if (openButton) {
        const entry = findEntry(openButton.dataset.open);
        if (entry) {
          state.selectedHash = entry.pathHash;
          updateSelection();
          openEntry(entry);
        }
        return;
      }

      const row = event.target.closest('[data-hash]');
      if (!row) {
        state.selectedHash = null;
        updateSelection();
        return;
      }
      state.selectedHash = row.dataset.hash;
      updateSelection();
    });

    surface.addEventListener('dblclick', (event) => {
      const row = event.target.closest('[data-hash]');
      if (!row) {
        return;
      }
      const entry = findEntry(row.dataset.hash);
      if (entry) {
        openEntry(entry);
      }
    });

    surface.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      const row = event.target.closest('[data-hash]');
      if (row) {
        const entry = findEntry(row.dataset.hash);
        state.selectedHash = row.dataset.hash;
        updateSelection();
        openContextMenu(entry, { x: event.clientX, y: event.clientY });
      } else {
        state.selectedHash = null;
        updateSelection();
        openContextMenu(null, { x: event.clientX, y: event.clientY });
      }
    });

    surface.addEventListener('dragstart', (event) => {
      const row = event.target.closest('[data-hash]');
      if (!row) {
        return;
      }
      event.dataTransfer.setData('text/skyvault-hash', row.dataset.hash);
      event.dataTransfer.effectAllowed = 'move';
    });

    surface.addEventListener('dragover', (event) => {
      const row = event.target.closest('[data-hash]');
      if (!row) {
        return;
      }
      const target = findEntry(row.dataset.hash);
      if (target && target.isFolder) {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        row.classList.add('is-drop-target');
      }
    });

    surface.addEventListener('dragleave', (event) => {
      const row = event.target.closest('[data-hash]');
      if (row) {
        row.classList.remove('is-drop-target');
      }
    });

    surface.addEventListener('drop', async (event) => {
      const row = event.target.closest('[data-hash]');
      if (!row) {
        return;
      }
      row.classList.remove('is-drop-target');
      const hash = event.dataTransfer.getData('text/skyvault-hash');
      if (!hash) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const source = findEntry(hash);
      const target = findEntry(row.dataset.hash);
      if (source && target && target.isFolder) {
        await moveInto(source, target);
      }
    });

    surface.addEventListener('dragend', () => {
      document.querySelectorAll('#filesSurface .is-drop-target').forEach((element) => {
        element.classList.remove('is-drop-target');
      });
    });
  }

  function bindWorkspaceDrop() {
    const workspace = document.querySelector('.workspace');
    let dragDepth = 0;

    workspace.addEventListener('dragenter', (event) => {
      if (!event.dataTransfer || !event.dataTransfer.types.includes('Files')) {
        return;
      }
      dragDepth += 1;
      workspace.classList.add('is-dropping');
    });

    workspace.addEventListener('dragover', (event) => {
      if (event.dataTransfer && event.dataTransfer.types.includes('Files')) {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }
    });

    workspace.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) {
        workspace.classList.remove('is-dropping');
      }
    });

    workspace.addEventListener('drop', (event) => {
      dragDepth = 0;
      workspace.classList.remove('is-dropping');
      if (!event.dataTransfer) {
        return;
      }
      if (!event.dataTransfer.items || !event.dataTransfer.items.length) {
        if (!event.dataTransfer.files || !event.dataTransfer.files.length) {
          return;
        }
      }
      event.preventDefault();
      handleWorkspaceDrop(event.dataTransfer);
    });
  }

  function bindModalEvents() {
    $('modalForm').addEventListener('submit', (event) => {
      event.preventDefault();
      const resolve = modalResolver;
      if (!resolve) {
        return;
      }
      const input = $('modalInput');
      const value = input.hidden ? true : input.value.trim();
      if (!input.hidden && !value && !modalAllowEmpty) {
        return;
      }
      modalResolver = null;
      $('modal').hidden = true;
      resolve(value);
    });

    $('modalCancel').addEventListener('click', cancelModal);

    document.querySelectorAll('[data-close-modal]').forEach((button) => {
      button.addEventListener('click', () => {
        const modal = button.closest('.modal');
        if (modal) {
          closeModalElement(modal.id);
        }
      });
    });

    document.querySelectorAll('.modal').forEach((modal) => {
      modal.addEventListener('click', (event) => {
        if (event.target !== modal) {
          return;
        }
        if (modal.id === 'modal') {
          cancelModal();
        } else {
          closeModalElement(modal.id);
        }
      });
    });
  }

  function bindKeys() {
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        closeContextMenu();
        setThemeMenu(false);
        $('accountPanel').hidden = true;
        if (!$('modal').hidden) {
          cancelModal();
        }
        if (!$('previewModal').hidden) {
          closePreview();
        }
        if (!$('infoModal').hidden) {
          $('infoModal').hidden = true;
        }
        if (!$('aboutModal').hidden) {
          $('aboutModal').hidden = true;
        }
        if (!$('passwordModal').hidden) {
          closePasswordChange();
        }
        if (!$('recoveryModal').hidden) {
          closeRecovery();
        }
        if (!$('deleteAccountModal').hidden) {
          closeDeleteAccount();
        }
        return;
      }

      if (!state.inApp) {
        return;
      }
      if (event.target.matches('input, textarea, select')) {
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        $('searchInput').focus();
        return;
      }

      if (!state.selectedHash) {
        return;
      }
      const entry = findEntry(state.selectedHash);
      if (!entry) {
        return;
      }

      if (event.key === 'Enter' && !entry.isTrashed) {
        event.preventDefault();
        openEntry(entry);
      } else if (event.key === 'F2' && !entry.isTrashed) {
        event.preventDefault();
        renameEntry(entry);
      } else if (event.key === 'Delete' && !entry.isTrashed) {
        event.preventDefault();
        trashEntry(entry);
      }
    });
  }

  async function init() {
    state.viewMode = storedViewMode('home');
    applyTheme(document.documentElement.dataset.theme || 'mono', false);
    enhancePasswordFields();
    bindEvents();
    setViewMode(state.viewMode, { persist: false, render: false });
    setAuthMode('login');

    try {
      await C.ensureSodium();
    } catch (error) {
      showAuthMessage('Could not load the cryptography library. Refresh the page.');
      return;
    }

    if (!window.crypto || !window.crypto.subtle) {
      showAuthMessage('This browser does not provide Web Crypto. Open SkyVault through localhost or HTTPS.');
      return;
    }

    const profile = await fetchProfile();
    if (profile && C.loadMasterKey()) {
      await enterApp(profile);
      return;
    }

    if (profile) {
      $('authEmail').value = profile.email || C.storedEmail();
      setAuthMode('login');
      showAuthMessage('The session is active, but the master key is not loaded in this tab. '
        + 'Enter your password to unlock the drive.');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
