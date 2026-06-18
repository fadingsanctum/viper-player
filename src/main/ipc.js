const { ipcMain, dialog, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

// ─── Media file opener helper ─────────────────────────────────

async function openMediaFile(mainWindow, mediaEngine, filePath) {
  if (!mainWindow || !mediaEngine || !filePath) return;
  
  try {
    const info = await mediaEngine.getFileInfo(filePath);
    if (info) {
      // Send the file path to renderer for native playback
      mainWindow.webContents.send('file-opened', filePath);
      // Also send media info
      mainWindow.webContents.send('media-loaded', info);

      // Auto-load external subtitles if available
      const externalSubs = findExternalSubtitles(filePath);
      if (externalSubs.length > 0) {
        // Load the first matching subtitle file automatically
        const subPath = externalSubs[0];
        const content = fs.readFileSync(subPath, 'utf-8');
        const ext = path.extname(subPath).toLowerCase().slice(1);
        const subtitles = parseSubtitles(content, ext);
        mainWindow.webContents.send('subtitles-loaded', subtitles, subPath);
      }
    }
  } catch (err) {
    console.error('Failed to open media file:', err.message);
  }
}

function setupIpcHandlers(mainWindow, mediaEngine) {

  // ─── File Dialogs ─────────────────────────────────────────────
  
  ipcMain.handle('open-file', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Open Media File',
      filters: [
        { name: 'Media Files', extensions: [
          'mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'mpeg', 'mpg', 'ts',
          'mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'wma'
        ]},
        { name: 'Video Files', extensions: ['mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'mpeg', 'mpg', 'ts'] },
        { name: 'Audio Files', extensions: ['mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'wma'] },
        { name: 'All Files', extensions: ['*'] }
      ],
      properties: ['openFile']
    });
    
    if (!result.canceled && result.filePaths.length > 0) {
      const filePath = result.filePaths[0];
      await openMediaFile(mainWindow, mediaEngine, filePath);
      return filePath;
    }
    return null;
  });

  ipcMain.handle('open-files', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Open Media Files',
      filters: [
        { name: 'Media Files', extensions: [
          'mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'mpeg', 'mpg', 'ts',
          'mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'wma'
        ]},
        { name: 'All Files', extensions: ['*'] }
      ],
      properties: ['openFile', 'multiSelections']
    });
    
    if (!result.canceled && result.filePaths.length > 0) {
      return result.filePaths;
    }
    return [];
  });

  ipcMain.handle('open-folder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Open Media Folder',
      properties: ['openDirectory']
    });
    
    if (!result.canceled && result.filePaths.length > 0) {
      const folderPath = result.filePaths[0];
      const mediaFiles = scanFolderForMedia(folderPath);
      return mediaFiles;
    }
    return [];
  });

  // ─── Media Control ────────────────────────────────────────────

  ipcMain.handle('get-media-info', async () => {
    return mediaEngine ? mediaEngine.getCurrentInfo() : null;
  });

  ipcMain.handle('get-file-info', async (_, filePath) => {
    return mediaEngine ? mediaEngine.getFileInfo(filePath) : null;
  });

  ipcMain.on('media-play', () => {
    if (mainWindow) {
      mainWindow.webContents.send('media-command', 'play');
    }
  });

  ipcMain.on('media-pause', () => {
    if (mainWindow) {
      mainWindow.webContents.send('media-command', 'pause');
    }
  });

  ipcMain.on('media-stop', () => {
    if (mainWindow) {
      mainWindow.webContents.send('media-command', 'stop');
    }
  });

  ipcMain.on('media-seek', (_, time) => {
    if (mainWindow) {
      mainWindow.webContents.send('media-command', 'seek', time);
    }
  });

  ipcMain.on('media-volume', (_, volume) => {
    if (mainWindow) {
      mainWindow.webContents.send('media-command', 'volume', volume);
    }
  });

  ipcMain.on('media-speed', (_, speed) => {
    if (mainWindow) {
      mainWindow.webContents.send('media-command', 'speed', speed);
    }
  });

  ipcMain.on('media-loop', (_, enabled) => {
    if (mainWindow) {
      mainWindow.webContents.send('media-command', 'loop', enabled);
    }
  });

  // ─── Window Controls ──────────────────────────────────────────

  ipcMain.on('window-minimize', () => {
    if (mainWindow) mainWindow.minimize();
  });

  ipcMain.on('window-maximize', () => {
    if (mainWindow) {
      if (mainWindow.isMaximized()) {
        mainWindow.unmaximize();
      } else {
        mainWindow.maximize();
      }
    }
  });

  ipcMain.on('window-close', () => {
    if (mainWindow) mainWindow.close();
  });

  ipcMain.handle('window-is-maximized', () => {
    return mainWindow ? mainWindow.isMaximized() : false;
  });

  // ─── Subtitles ────────────────────────────────────────────────

  ipcMain.handle('load-subtitles', async (_, filePath) => {
    try {
      const content = fs.readFileSync(filePath, 'utf-8');
      const ext = path.extname(filePath).toLowerCase().slice(1);
      const subtitles = parseSubtitles(content, ext);
      if (mainWindow) {
        mainWindow.webContents.send('subtitles-loaded', subtitles);
      }
      return subtitles;
    } catch (err) {
      console.error('Failed to load subtitles:', err);
      return null;
    }
  });

  ipcMain.handle('extract-subtitles', async (_, filePath, trackIndex) => {
    if (!mediaEngine) return null;
    try {
      const vttContent = await mediaEngine.extractSubtitles(filePath, trackIndex);
      const subtitles = parseSubtitles(vttContent, 'vtt');
      if (mainWindow) {
        mainWindow.webContents.send('subtitles-loaded', subtitles);
      }
      return subtitles;
    } catch (err) {
      console.error('Failed to extract subtitles:', err);
      return null;
    }
  });

  // ─── Playlists ────────────────────────────────────────────────

  ipcMain.handle('load-playlist', async (_, name) => {
    const playlistPath = getPlaylistPath(name);
    try {
      if (fs.existsSync(playlistPath)) {
        return JSON.parse(fs.readFileSync(playlistPath, 'utf-8'));
      }
    } catch (e) {
      console.error('Failed to load playlist:', e);
    }
    return [];
  });

  ipcMain.handle('save-playlist', async (_, name, items) => {
    const playlistPath = getPlaylistPath(name);
    try {
      const dir = path.dirname(playlistPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(playlistPath, JSON.stringify(items, null, 2), 'utf-8');
      return true;
    } catch (e) {
      console.error('Failed to save playlist:', e);
      return false;
    }
  });

  ipcMain.handle('list-playlists', async () => {
    const playlistsDir = getPlaylistsDir();
    try {
      if (!fs.existsSync(playlistsDir)) return [];
      const files = fs.readdirSync(playlistsDir);
      return files
        .filter(f => f.endsWith('.json'))
        .map(f => path.basename(f, '.json'));
    } catch (e) {
      return [];
    }
  });

  ipcMain.handle('delete-playlist', async (_, name) => {
    const playlistPath = getPlaylistPath(name);
    try {
      if (fs.existsSync(playlistPath)) {
        fs.unlinkSync(playlistPath);
        return true;
      }
    } catch (e) {
      console.error('Failed to delete playlist:', e);
    }
    return false;
  });

  // ─── Streaming ────────────────────────────────────────────────
  
  /**
   * Start streaming a media file via local HTTP + ffmpeg.
   * Returns { streamUrl } on success, or { error } on failure.
   */
  ipcMain.handle('start-stream', async (_, filePath, seekTo) => {
    if (!mediaEngine) return { error: 'Media engine not available' };
    try {
      const result = await mediaEngine.startStream(filePath, seekTo || 0);
      return result;
    } catch (err) {
      return { error: err.message };
    }
  });

  /**
   * Seek the current stream to the given position (seconds).
   */
  ipcMain.handle('seek-stream', async (_, position) => {
    if (mediaEngine) {
      mediaEngine.seekStream(position);
    }
    return true;
  });

  /**
   * Set the active audio track for the current stream.
   */
  ipcMain.handle('set-audio-track', async (_, index) => {
    if (mediaEngine) {
      mediaEngine.setAudioTrack(index);
    }
    return true;
  });

  /**
   * Get the list of available audio tracks for the current file.
   */
  ipcMain.handle('get-audio-tracks', async () => {
    if (mediaEngine) {
      return mediaEngine.getAudioTracks();
    }
    return [];
  });

  /**
   * Stop the current stream.
   */
  ipcMain.handle('stop-stream', async () => {
    if (mediaEngine) {
      mediaEngine.stopStream();
    }
    return true;
  });

  /**
   * Get the current stream URL, or null.
   */
  ipcMain.handle('get-stream-url', async () => {
    if (mediaEngine) {
      return { url: mediaEngine.getStreamUrl() };
    }
    return { url: null };
  });

  // ─── Transcoding (legacy fallback) ──────────────────────────────

  ipcMain.handle('transcode-file', async (_, filePath) => {
    if (!mediaEngine) return { error: 'Media engine not available', errorType: 'unavailable' };
    try {
      const result = await mediaEngine.transcodeFile(filePath, (progress) => {
        if (mainWindow) {
          mainWindow.webContents.send('transcode-progress', progress);
        }
      });
      return result;
    } catch (err) {
      console.error('Transcoding failed:', err);
      const msg = err.message || '';
      let errorType = 'unknown';
      if (msg.includes('timed out')) errorType = 'timeout';
      else if (msg.includes('libx264') || msg.includes('encoder')) errorType = 'encoder';
      return { error: msg, errorType, filePath };
    }
  });

  ipcMain.handle('cancel-transcode', async () => {
    if (mediaEngine) {
      mediaEngine.cancelTranscoding();
    }
    return true;
  });

  // ─── Subtitle File Dialog ──────────────────────────────────────

  ipcMain.handle('open-subtitle-file', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Load Subtitle File',
      filters: [
        { name: 'Subtitle Files', extensions: ['srt', 'vtt', 'ass', 'ssa'] },
        { name: 'All Files', extensions: ['*'] }
      ],
      properties: ['openFile']
    });
    
    if (!result.canceled && result.filePaths.length > 0) {
      return result.filePaths[0];
    }
    return null;
  });

  // ─── Settings ─────────────────────────────────────────────────

  ipcMain.handle('get-settings', async () => {
    return loadSettings();
  });

  ipcMain.handle('set-setting', async (_, key, value) => {
    const settings = loadSettings();
    settings[key] = value;
    saveSettings(settings);
    return true;
  });

  ipcMain.handle('reset-settings', async () => {
    saveSettings(getDefaultSettings());
    return getDefaultSettings();
  });
}

// ─── Settings helpers ─────────────────────────────────────────

function getSettingsPath() {
  const { app } = require('electron');
  const userDataPath = app.getPath('userData');
  return path.join(userDataPath, 'settings.json');
}

function getPlaylistsDir() {
  const { app } = require('electron');
  return path.join(app.getPath('userData'), 'playlists');
}

function getPlaylistPath(name) {
  return path.join(getPlaylistsDir(), `${name}.json`);
}

function getDefaultSettings() {
  return {
    volume: 100,
    muted: false,
    playbackSpeed: 1.0,
    loopEnabled: false,
    subtitleEnabled: true,
    subtitleSize: 24,
    subtitlePosition: 90,
    subtitleDelay: 0,
    lastWindowWidth: 1280,
    lastWindowHeight: 720,
    lastPlaylist: null
  };
}

function loadSettings() {
  const settingsPath = getSettingsPath();
  try {
    if (fs.existsSync(settingsPath)) {
      const data = JSON.parse(fs.readFileSync(settingsPath, 'utf-8'));
      return { ...getDefaultSettings(), ...data };
    }
  } catch (e) {
    console.error('Failed to load settings:', e);
  }
  return getDefaultSettings();
}

function saveSettings(settings) {
  const settingsPath = getSettingsPath();
  try {
    const dir = path.dirname(settingsPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), 'utf-8');
  } catch (e) {
    console.error('Failed to save settings:', e);
  }
}

// ─── Subtitle parsing ─────────────────────────────────────────

const SUBTITLE_EXTENSIONS = new Set(['srt', 'vtt', 'ass', 'ssa']);

function findExternalSubtitles(videoPath) {
  const dir = path.dirname(videoPath);
  const baseName = path.basename(videoPath, path.extname(videoPath)).toLowerCase();
  const results = [];

  try {
    const files = fs.readdirSync(dir);
    for (const file of files) {
      const ext = path.extname(file).toLowerCase().slice(1);
      if (SUBTITLE_EXTENSIONS.has(ext)) {
        const name = path.basename(file, path.extname(file)).toLowerCase();
        // Match if it has the same base name (e.g., Movie.mkv -> Movie.srt)
        // or starts with the base name (e.g., Movie.mkv -> Movie.en.srt)
        if (name === baseName || name.startsWith(baseName + '.')) {
          results.push(path.join(dir, file));
        }
      }
    }
  } catch (e) {
    console.error('Failed to scan for subtitles:', e);
  }
  return results;
}

function parseSubtitles(content, format) {
  const subtitles = [];
  if (!content) return subtitles;

  const normalizeTime = (timeStr) => {
    if (!timeStr) return 0;
    // Match HH:MM:SS.mmm or HH:MM:SS,mmm or MM:SS.mmm
    const match = timeStr.trim().match(/(?:(\d+):)?(\d+):(\d+)[.,](\d+)/);
    if (!match) return 0;
    
    const h = parseInt(match[1] || 0);
    const m = parseInt(match[2]);
    const s = parseInt(match[3]);
    let msStr = match[4];
    
    // Normalize milliseconds to 3 digits
    if (msStr.length > 3) msStr = msStr.substring(0, 3);
    else while (msStr.length < 3) msStr += '0';
    const ms = parseInt(msStr);
    
    return h * 3600 + m * 60 + s + ms / 1000;
  };

  if (format === 'srt' || format === 'vtt') {
    // Both can be parsed by looking for the "-->" separator
    // Split by blank lines, but handle various newline types
    const blocks = content.trim().split(/\r?\n\s*\r?\n/);
    let vttStarted = false;

    for (const block of blocks) {
      const lines = block.trim().split(/\r?\n/);
      if (lines.length === 0) continue;

      // Skip WebVTT header
      if (format === 'vtt' && !vttStarted) {
        if (lines[0].trim().startsWith('WEBVTT')) {
          vttStarted = true;
          continue;
        }
      }

      const timeLineIdx = lines.findIndex(l => l.includes('-->'));
      if (timeLineIdx === -1) continue;

      const timeLine = lines[timeLineIdx];
      const parts = timeLine.split(/\s*-->\s*/);
      if (parts.length < 2) continue;

      const start = normalizeTime(parts[0]);
      const end = normalizeTime(parts[1]);
      
      const text = lines.slice(timeLineIdx + 1).join('\n').trim();
      if (text) {
        subtitles.push({ start, end, text });
      }
    }
  } else if (format === 'ass') {
    // Parse ASS/SSA format - simplified
    // Handle both Windows (\r\n) and Unix (\n) line endings
    const lines = content.split(/\r?\n/);
    let inEvents = false;
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('[Events]')) {
        inEvents = true;
        continue;
      }
      if (inEvents && trimmed.startsWith('[')) break;
      if (!inEvents || !trimmed.startsWith('Dialogue:')) continue;
      
      const parts = trimmed.split(',');
      if (parts.length < 10) continue;
      
      // ASS format: Dialogue: layer,start,end,style,name,marginL,marginR,marginV,effect,text
      const startParts = parts[1].trim().split(/[:.]/);
      const endParts = parts[2].trim().split(/[:.]/);
      
      if (startParts.length < 4 || endParts.length < 4) continue;
      
      const start = parseInt(startParts[0]) * 3600 +
                    parseInt(startParts[1]) * 60 +
                    parseInt(startParts[2]) +
                    parseInt(startParts[3]) / 100;
      const end = parseInt(endParts[0]) * 3600 +
                  parseInt(endParts[1]) * 60 +
                  parseInt(endParts[2]) +
                  parseInt(endParts[3]) / 100;
      
      // Text is after the 9th comma
      const textStart = trimmed.indexOf(',', trimmed.indexOf(',', trimmed.indexOf(',', 
                         trimmed.indexOf(',', trimmed.indexOf(',', trimmed.indexOf(',',
                         trimmed.indexOf(',', trimmed.indexOf(',', 0) + 1) + 1) + 1) + 1) + 1) + 1) + 1) + 1;
      const text = trimmed.slice(textStart).replace(/\\N/g, '\n').replace(/\{[^}]*\}/g, '');
      
      subtitles.push({ start, end, text });
    }
  }
  
  return subtitles;
}

// ─── Folder scanning ──────────────────────────────────────────

const MEDIA_EXTENSIONS = new Set([
  'mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'mpeg', 'mpg', 'ts',
  'mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'wma'
]);

function scanFolderForMedia(folderPath) {
  const results = [];
  try {
    const entries = fs.readdirSync(folderPath, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase().slice(1);
        if (MEDIA_EXTENSIONS.has(ext)) {
          results.push(path.join(folderPath, entry.name));
        }
      }
    }
  } catch (e) {
    console.error('Failed to scan folder:', e);
  }
  return results.sort();
}

module.exports = { setupIpcHandlers, openMediaFile, MEDIA_EXTENSIONS };
