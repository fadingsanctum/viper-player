const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { setupIpcHandlers, openMediaFile, MEDIA_EXTENSIONS } = require('./ipc');
const { createMenu } = require('./menu');
const { MediaEngine } = require('./media-engine');
const { setupAutoUpdater, cleanup: cleanupUpdater } = require('./updater');

// Prevent multiple instances
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
  return;
}

let mainWindow = null;
let mediaEngine = null;

/**
 * Parses command line arguments to find a media file path.
 */
function getFilePathFromArgs(argv) {
  // On Windows, the file path is usually the last argument
  // Skip the first argument (executable path) and any flags starting with --
  const args = argv.slice(app.isPackaged ? 1 : 2);
  
  for (const arg of args) {
    if (arg.startsWith('--')) continue;
    
    // Check if it's a valid file path
    try {
      if (fs.existsSync(arg) && fs.statSync(arg).isFile()) {
        const ext = path.extname(arg).toLowerCase().slice(1);
        if (MEDIA_EXTENSIONS.has(ext)) {
          return path.resolve(arg);
        }
      }
    } catch (e) {
      // Ignore invalid paths
    }
  }
  return null;
}

/**
 * Handles file opening from arguments.
 */
function handleArgv(argv) {
  const filePath = getFilePathFromArgs(argv);
  if (filePath && mainWindow) {
    if (mainWindow.webContents.isLoading()) {
      mainWindow.webContents.once('did-finish-load', () => {
        openMediaFile(mainWindow, mediaEngine, filePath);
      });
    } else {
      openMediaFile(mainWindow, mediaEngine, filePath);
    }
  }
}

function createWindow() {
  // Load saved window state or use defaults
  const windowState = loadWindowState();

  mainWindow = new BrowserWindow({
    width: windowState.width || 1280,
    height: windowState.height || 720,
    x: windowState.x,
    y: windowState.y,
    minWidth: 800,
    minHeight: 500,
    title: 'Viper Player',
    frame: false,
    backgroundColor: '#0a0a0f',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      spellcheck: false,
      autoplayPolicy: 'no-user-gesture-required'
    }
  });

  // Set custom menu
  const menu = createMenu(mainWindow);
  Menu.setApplicationMenu(menu);

  // Load the app
  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  // Show window when ready
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (windowState.maximized) {
      mainWindow.maximize();
    }
  });

  // Save window state on resize/move
  mainWindow.on('resize', saveWindowState);
  mainWindow.on('move', saveWindowState);
  mainWindow.on('maximize', saveWindowState);
  mainWindow.on('unmaximize', saveWindowState);

  // Forward maximize/unmaximize events to renderer
  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window-state-changed', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window-state-changed', false);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    if (mediaEngine) {
      mediaEngine.destroy();
      mediaEngine = null;
    }
  });

  // Handle external protocol
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    return { action: 'deny' };
  });

  // Prevent navigation when files are dropped (Electron's default behavior
  // tries to navigate to the dropped file URL, which breaks drag-and-drop)
  mainWindow.webContents.on('will-navigate', (event, url) => {
    // Only block file:// navigations (drag-and-drop) to allow legitimate navigations
    if (url.startsWith('file://')) {
      event.preventDefault();
      // Extract the file path from the file:// URL as a fallback for the renderer
      try {
        const { fileURLToPath } = require('url');
        const filePath = fileURLToPath(url);
        
        // Send the resolved path to the renderer for loading
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('file-dropped', filePath);
        }
      } catch (e) {
        console.error('Failed to parse dropped file URL:', e.message);
      }
    }
  });
  
  // Setup IPC handlers NOW that mainWindow is ready
  setupIpcHandlers(mainWindow, mediaEngine);

  // Initialize auto-updater
  setupAutoUpdater(mainWindow);
}

function loadWindowState() {
  const statePath = path.join(app.getPath('userData'), 'window-state.json');
  try {
    if (fs.existsSync(statePath)) {
      return JSON.parse(fs.readFileSync(statePath, 'utf-8'));
    }
  } catch (e) {
    // Ignore corrupt state
  }
  return {};
}

function saveWindowState() {
  if (!mainWindow) return;
  try {
    const bounds = mainWindow.getBounds();
    const state = {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      maximized: mainWindow.isMaximized()
    };
    const statePath = path.join(app.getPath('userData'), 'window-state.json');
    fs.writeFileSync(statePath, JSON.stringify(state));
  } catch (e) {
    // Ignore write errors
  }
}

// Application lifecycle
app.whenReady().then(() => {
  mediaEngine = new MediaEngine();
  createWindow();

  // Handle file passed via command line on initial launch
  handleArgv(process.argv);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('second-instance', (event, argv) => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    
    // Handle file passed via command line on second instance
    handleArgv(argv);
  }
});

// Handle file open events (macOS)
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (mainWindow) {
    mainWindow.webContents.send('file-opened', filePath);
  }
});

// Graceful shutdown
app.on('before-quit', () => {
  if (mediaEngine) {
    mediaEngine.destroy();
  }
  cleanupUpdater();
});
