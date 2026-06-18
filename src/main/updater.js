/**
 * Viper Player - Auto Updater Module
 *
 * Uses electron-updater to check for and download updates from GitHub Releases.
 * Communicates with the renderer process via IPC events.
 *
 * Events sent to renderer (via mainWindow.webContents.send):
 *   'update-available'       – { currentVersion, latestVersion, releaseNotes?, releaseDate? }
 *   'update-not-available'   – { currentVersion }
 *   'update-progress'        – { percent, bytesPerSecond, total, transferred }
 *   'update-downloaded'      – { version, releaseNotes?, releaseDate? }
 *   'update-error'           – { message }
 *   'update-checking'        – no payload
 *
 * Events received from renderer (via ipcMain):
 *   'download-update'        – triggers download
 *   'restart-app'            – quits and installs
 *   'check-for-updates'      – manually trigger update check
 */

const { autoUpdater } = require('electron-updater');
const { app, ipcMain } = require('electron');

// ─── Configure logging ──────────────────────────────────────────

// Use console for logging (no external dependency needed)
autoUpdater.logger = {
  info: (msg) => console.log('[Updater]', msg),
  warn: (msg) => console.warn('[Updater]', msg),
  error: (msg) => console.error('[Updater]', msg),
  debug: (msg) => console.log('[Updater]', msg)
};

console.log('[Updater] Auto-updater module initialized');

// ─── Configuration ──────────────────────────────────────────────

// Allow prerelease versions in dev builds (optional)
autoUpdater.allowPrerelease = false;

// Allow downgrade (set to false in production)
autoUpdater.allowDowngrade = false;

// Auto-download — we control this manually via renderer prompt
autoUpdater.autoDownload = false;

// How often to check for updates (in ms) — 1 hour
const UPDATE_CHECK_INTERVAL = 60 * 60 * 1000;

// ─── State ──────────────────────────────────────────────────────

let mainWindow = null;
let updateCheckInterval = null;

// ─── Event Handlers ─────────────────────────────────────────────

function setupAutoUpdater(window) {
  mainWindow = window;

  // ── Checking for update ──────────────────────────────────────
  autoUpdater.on('checking-for-update', () => {
    console.log('[Updater] Checking for updates...');
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('update-checking');
    }
  });

  // ── Update available ─────────────────────────────────────────
  autoUpdater.on('update-available', (info) => {
    console.log(`[Updater] Update available: v${info.version}`);

    const currentVersion = app.getVersion();
    const data = {
      currentVersion,
      latestVersion: info.version,
      releaseNotes: info.releaseNotes || null,
      releaseDate: info.releaseDate || null
    };

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('update-available', data);
    }
  });

  // ── Update not available ─────────────────────────────────────
  autoUpdater.on('update-not-available', (info) => {
    console.log('[Updater] No update available (current: v' + app.getVersion() + ')');

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('update-not-available', {
        currentVersion: app.getVersion()
      });
    }
  });

  // ── Download progress ────────────────────────────────────────
  autoUpdater.on('download-progress', (progressObj) => {
    const { percent, bytesPerSecond, total, transferred } = progressObj;

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('update-progress', {
        percent: Math.round(percent * 10) / 10, // one decimal place
        bytesPerSecond,
        total,
        transferred
      });
    }
  });

  // ── Update downloaded ────────────────────────────────────────
  autoUpdater.on('update-downloaded', (info) => {
    console.log(`[Updater] Update v${info.version} downloaded successfully`);

    const data = {
      version: info.version,
      releaseNotes: info.releaseNotes || null,
      releaseDate: info.releaseDate || null
    };

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('update-downloaded', data);
    }
  });

  // ── Error ─────────────────────────────────────────────────────
  autoUpdater.on('error', (error) => {
    console.error('[Updater] Error:', error.message, error.stack);

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('update-error', {
        message: error.message || 'An unknown update error occurred'
      });
    }
  });

  // ── IPC Handlers ───────────────────────────────────────────────

  // Download update (called when user clicks "Download Update")
  ipcMain.on('download-update', () => {
    console.log('[Updater] User requested update download');
    autoUpdater.downloadUpdate().catch(err => {
      console.error('[Updater] Download failed:', err.message);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('update-error', {
          message: `Download failed: ${err.message}`
        });
      }
    });
  });

  // Restart app to install update
  ipcMain.on('restart-app', () => {
    console.log('[Updater] User requested restart to install update');
    autoUpdater.quitAndInstall(false, true);
  });

  // Manual check for updates
  ipcMain.on('check-for-updates', () => {
    console.log('[Updater] Manual update check requested');
    checkForUpdates();
  });

  // ── Auto-check on a timer ─────────────────────────────────────
  startPeriodicCheck();

  // ── Check on startup (with delay so window renders first) ─────
  setTimeout(() => {
    checkForUpdates();
  }, 3000);
}

// ─── Check for Updates ──────────────────────────────────────────

function checkForUpdates() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  console.log('[Updater] Checking for updates...');
  
  autoUpdater.checkForUpdates().catch(err => {
    console.error('[Updater] Check failed:', err.message);
    // Don't send error to renderer for background check failures
    // (the error event already fires)
  });
}

// ─── Periodic Checking ──────────────────────────────────────────

function startPeriodicCheck() {
  // Clear any existing interval
  if (updateCheckInterval) {
    clearInterval(updateCheckInterval);
  }

  // Check every UPDATE_CHECK_INTERVAL ms
  updateCheckInterval = setInterval(() => {
    checkForUpdates();
  }, UPDATE_CHECK_INTERVAL);

  // Don't let the interval keep the process alive
  if (updateCheckInterval.unref) {
    updateCheckInterval.unref();
  }
}

function stopPeriodicCheck() {
  if (updateCheckInterval) {
    clearInterval(updateCheckInterval);
    updateCheckInterval = null;
  }
}

// ─── Cleanup ────────────────────────────────────────────────────

function cleanup() {
  stopPeriodicCheck();
  mainWindow = null;

  // Remove IPC listeners
  ipcMain.removeAllListeners('download-update');
  ipcMain.removeAllListeners('restart-app');
  ipcMain.removeAllListeners('check-for-updates');
}

module.exports = {
  setupAutoUpdater,
  checkForUpdates,
  cleanup
};
