/**
 * Viper Player - Application Controller
 * Initializes and orchestrates all application modules.
 */
class App {
  constructor() {
    this.initialized = false;
    this.init();
  }

  async init() {
    try {
      // Set up drag and drop
      this.setupDragAndDrop();
      
      // Set up IPC command forwarding
      this.setupIpcCommands();
      
      // Set up menu action forwarding
      this.setupMenuActions();
      
      // Listen for menu actions from native Electron menu
      this.setupNativeMenuActions();
      
      // Set up auto-updater
      this.setupAutoUpdater();
      
      // Load initial settings
      this.loadInitialSettings();

      this.initialized = true;
      console.log('Viper Player initialized successfully');
    } catch (err) {
      console.error('Failed to initialize Viper Player:', err);
    }
  }

  // ─── Drag & Drop ─────────────────────────────────────────────

  setupDragAndDrop() {
    const dropZone = document.getElementById('dropZone');
    let dragCounter = 0;
    let pendingDrop = false; // prevent double-handling with will-navigate fallback

    document.addEventListener('dragenter', (e) => {
      e.preventDefault();
      e.stopPropagation();
      
      // Only show drop zone if files are being dragged
      if (e.dataTransfer.types && Array.from(e.dataTransfer.types).includes('Files')) {
        dragCounter++;
        dropZone.classList.add('active');
      }
    });

    document.addEventListener('dragleave', (e) => {
      e.preventDefault();
      e.stopPropagation();
      
      if (e.dataTransfer.types && Array.from(e.dataTransfer.types).includes('Files')) {
        dragCounter--;
        if (dragCounter <= 0) {
          dragCounter = 0;
          dropZone.classList.remove('active');
        }
      }
    });

    document.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
      
      if (e.dataTransfer.types && Array.from(e.dataTransfer.types).includes('Files')) {
        e.dataTransfer.dropEffect = 'copy';
      }
    });

    // Helper: extract File objects from a drop event (handles both files and items)
    const getFilesFromEvent = (e) => {
      // Try dataTransfer.items first (more reliable cross-platform)
      if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
        return Array.from(e.dataTransfer.items)
          .filter(item => item.kind === 'file')
          .map(item => item.getAsFile())
          .filter(f => f !== null);
      }
      // Fallback to dataTransfer.files
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        return Array.from(e.dataTransfer.files);
      }
      return [];
    };

    // Helper: safely resolve a File object to its path using Electron's extension
    const getFilePath = (file) => {
      try {
        // Use the newly exposed webUtils.getPathForFile via preload
        const path = window.viper.getPathForFile(file);
        if (path && path.length > 0) return path;
      } catch (e) {
        console.warn('webUtils.getPathForFile failed, trying legacy .path');
      }

      // Legacy fallback (might work if context isolation is off or in older Electron)
      if (file && typeof file.path === 'string' && file.path.length > 0) {
        return file.path;
      }
      return null;
    };

    document.addEventListener('drop', async (e) => {
      // Don't prevent default immediately if we want to allow will-navigate fallback
      // BUT if we handle it here, we SHOULD prevent default.
      
      dragCounter = 0;
      dropZone.classList.remove('active');

      const files = getFilesFromEvent(e);
      if (files.length === 0) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      // Resolve paths for all media files
      const mediaFiles = files.filter(f => this.isMediaFile(f.name));
      const subtitleFiles = files.filter(f => this.isSubtitleFile(f.name));

      const paths = [];
      for (const file of mediaFiles) {
        const filePath = getFilePath(file);
        if (filePath) {
          paths.push(filePath);
        }
      }

      if (paths.length === 0 && subtitleFiles.length === 0) {
        // No paths could be resolved from the drop event in renderer.
        // Let Electron's default behavior proceed so will-navigate can catch it
        // unless it's obviously not a file (e.g. dragging text).
        // Actually, for multiple files, will-navigate only fires for the first one.
        // It's better to try to handle it here if possible.
        window.player.showToast('Processing dropped files...', 'info');
        pendingDrop = false; // We didn't handle it, let main process try
        return;
      }

      // We are handling it here
      e.preventDefault();
      e.stopPropagation();
      pendingDrop = true; // Mark as handled to prevent IPC duplicate

      // Handle subtitles
      if (subtitleFiles.length > 0 && window.subtitleManager) {
        const subPath = getFilePath(subtitleFiles[0]);
        if (subPath) {
          window.viper.loadSubtitles(subPath);
        }
      }

      if (paths.length === 0) return;

      if (paths.length === 1) {
        // Single file - play immediately
        window.player.loadFile(paths[0]);
        setTimeout(() => window.player.play(), 300);
      } else {
        // Multiple files - add to playlist
        window.playlistManager.addItems(paths);
        // Play the first one
        setTimeout(() => window.playlistManager.play(0), 300);
      }
      
      // Reset pendingDrop after a short delay to allow IPC event to be ignored
      setTimeout(() => { pendingDrop = false; }, 1000);
    });

    // ─── IPC fallback for drag-and-drop ──────────────────────────
    // If the renderer couldn't resolve file paths (File.path unavailable),
    // the main process catches the navigation attempt and sends the path here.
    window.viper.onFileDropped((filePath) => {
      if (pendingDrop) {
        // Already handled by the DOM drop handler — skip to avoid duplicate
        pendingDrop = false;
        return;
      }
      window.player.loadFile(filePath);
      setTimeout(() => window.player.play(), 300);
    });

    // Browse button in drop zone
    document.getElementById('dropBrowseBtn').addEventListener('click', () => {
      this.handleMenuAction('open-file');
    });
  }

  isMediaFile(filename) {
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    const mediaExts = [
      'mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'mpeg', 'mpg', 'ts',
      'mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'wma'
    ];
    return mediaExts.includes(ext);
  }

  isSubtitleFile(filename) {
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    return ['srt', 'vtt', 'ass', 'ssa'].includes(ext);
  }

  // ─── IPC Commands ────────────────────────────────────────────

  setupIpcCommands() {
    // Media commands from the main process are handled via menu actions
    // which are already bound in setupNativeMenuActions
  }

  // ─── Menu Actions ────────────────────────────────────────────

  setupMenuActions() {
    // Menu actions are handled through the titlebar UI menus
    // and forwarded via handleMenuAction
  }
  
  setupNativeMenuActions() {
    // Listen for menu actions from the native Electron menu
    window.viper.onMenuAction((action, value) => {
      this.handleMenuAction(action, value);
    });
  }

  handleMenuAction(action, value) {
    switch (action) {
      case 'open-file':
        window.viper.openFile().then(filePath => {
          if (filePath) {
            window.player.loadFile(filePath);
            setTimeout(() => window.player.play(), 300);
          }
        });
        break;

      case 'open-files':
        window.viper.openFiles().then(filePaths => {
          if (filePaths && filePaths.length > 0) {
            window.playlistManager.addItems(filePaths);
            if (filePaths.length === 1) {
              window.player.loadFile(filePaths[0]);
              setTimeout(() => window.player.play(), 300);
            } else {
              setTimeout(() => window.playlistManager.play(0), 300);
            }
          }
        });
        break;

      case 'open-folder':
        window.viper.openFolder().then(filePaths => {
          if (filePaths && filePaths.length > 0) {
            window.playlistManager.addItems(filePaths);
            setTimeout(() => window.playlistManager.play(0), 300);
          }
        });
        break;

      case 'load-subtitles':
        window.subtitleManager.loadFromFile();
        break;

      case 'close-file':
        window.player.stop();
        window.player.video.removeAttribute('src');
        window.player.video.load();
        document.getElementById('currentFile').textContent = 'No media loaded';
        break;

      case 'toggle-play':
        window.player.togglePlay();
        break;

      case 'stop':
        window.player.stop();
        break;

      case 'set-speed':
        window.player.setPlaybackSpeed(parseFloat(value));
        break;

      case 'toggle-loop':
        window.player.toggleLoop();
        break;

      case 'fullscreen':
        window.player.toggleFullscreen();
        break;

      case 'toggle-playlist':
        if (window.controlsManager) {
          window.controlsManager.toggleSidebar();
        }
        break;

      case 'toggle-subtitles':
        const enabled = value !== undefined ? value : !window.subtitleManager.enabled;
        if (window.subtitleManager) {
          window.subtitleManager.enabled = enabled;
          document.getElementById('subtitlesBtn').dataset.active = enabled.toString();
        }
        break;

      case 'open-settings':
        document.dispatchEvent(new CustomEvent('open-settings'));
        break;

      case 'open-subtitle-settings':
        document.dispatchEvent(new CustomEvent('open-settings'));
        break;

      case 'about':
        // Show about info via toast
        window.player.showToast('Viper Player v1.0.0 — Built with Electron and FFmpeg', 'info');
        break;
    }
  }

  // ─── Auto-Updater ────────────────────────────────────────────

  /**
   * Set up listeners for auto-update events from the main process
   * and wire up the update dialog UI.
   */
  setupAutoUpdater() {
    // Reference to states
    const overlay = document.getElementById('updateOverlay');
    const availableState = document.getElementById('updateAvailableState');
    const progressState = document.getElementById('updateProgressState');
    const downloadedState = document.getElementById('updateDownloadedState');
    const checkingState = document.getElementById('updateCheckingState');
    const errorState = document.getElementById('updateErrorState');

    // Helper: hide all states, show one
    const showState = (state) => {
      [availableState, progressState, downloadedState, checkingState, errorState].forEach(s => {
        s.style.display = 'none';
      });
      if (state) state.style.display = '';
      overlay.style.display = 'block';
    };

    const hideAll = () => {
      overlay.style.display = 'none';
      [availableState, progressState, downloadedState, checkingState, errorState].forEach(s => {
        s.style.display = 'none';
      });
    };

    // ── Checking for Updates ──
    window.viper.onUpdateChecking(() => {
      console.log('[Updater] Checking for updates...');
      showState(checkingState);
    });

    // ── Update Available ──
    window.viper.onUpdateAvailable((data) => {
      console.log(`[Updater] Update available: v${data.latestVersion}`);

      document.getElementById('updateCurrentVersion').textContent = `v${data.currentVersion}`;
      document.getElementById('updateLatestVersion').textContent = `v${data.latestVersion}`;

      showState(availableState);
    });

    // ── No Update Available ──
    window.viper.onUpdateNotAvailable(() => {
      console.log('[Updater] No update available');
      hideAll();
      // Silently ignore — no notification needed for "no update"
    });

    // ── Download Progress ──
    window.viper.onUpdateProgress((data) => {
      const percent = data.percent || 0;
      document.getElementById('updateProgressFill').style.width = `${percent}%`;
      document.getElementById('updateProgressPercent').textContent = `${Math.round(percent)}%`;
      showState(progressState);
    });

    // ── Update Downloaded ──
    window.viper.onUpdateDownloaded((data) => {
      console.log(`[Updater] Update v${data.version} downloaded`);
      showState(downloadedState);
      
      // Also show a toast notification
      if (window.player) {
        window.player.showToast('Update ready — restart to install', 'success');
      }
    });

    // ── Update Error ──
    window.viper.onUpdateError((data) => {
      console.error('[Updater] Error:', data.message);
      document.getElementById('updateErrorText').textContent =
        data.message || 'An unknown error occurred while checking for updates.';
      showState(errorState);
    });

    // ── Button Handlers ──

    // Download Update
    document.getElementById('updateDownloadBtn').addEventListener('click', () => {
      // Show progress state immediately
      document.getElementById('updateProgressFill').style.width = '0%';
      document.getElementById('updateProgressPercent').textContent = '0%';
      showState(progressState);

      // Trigger download in main process
      window.viper.downloadUpdate();
    });

    // Later (from update available screen)
    document.getElementById('updateLaterBtn').addEventListener('click', hideAll);

    // Restart Now
    document.getElementById('updateRestartBtn').addEventListener('click', () => {
      window.viper.restartApp();
    });

    // Later (from update downloaded screen)
    document.getElementById('updateRestartLaterBtn').addEventListener('click', hideAll);

    // Error close
    document.getElementById('updateErrorCloseBtn').addEventListener('click', hideAll);
  }

  // ─── Initial Settings ────────────────────────────────────────

  async loadInitialSettings() {
    // Settings are loaded automatically by SettingsManager
  }
}

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  window.app = new App();
});
