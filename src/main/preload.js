const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('viper', {
  // File operations
  openFile: () => ipcRenderer.invoke('open-file'),
  openFiles: () => ipcRenderer.invoke('open-files'),
  openFolder: () => ipcRenderer.invoke('open-folder'),
  getFileInfo: (filePath) => ipcRenderer.invoke('get-file-info', filePath),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  
  // Streaming Engine (replaces pre-transcoding for playback)
  startStream: (filePath, seekTo) => ipcRenderer.invoke('start-stream', filePath, seekTo),
  seekStream: (position) => ipcRenderer.invoke('seek-stream', position),
  stopStream: () => ipcRenderer.invoke('stop-stream'),
  getStreamUrl: () => ipcRenderer.invoke('get-stream-url'),
  setAudioTrack: (index) => ipcRenderer.invoke('set-audio-track', index),
  getAudioTracks: () => ipcRenderer.invoke('get-audio-tracks'),
  
  // Legacy transcoding (fallback, rarely used)
  transcodeFile: (filePath) => ipcRenderer.invoke('transcode-file', filePath),
  cancelTranscode: () => ipcRenderer.invoke('cancel-transcode'),
  onTranscodeProgress: (callback) => {
    ipcRenderer.on('transcode-progress', (_, progress) => callback(progress));
  },

  // Media control
  play: () => ipcRenderer.send('media-play'),
  pause: () => ipcRenderer.send('media-pause'),
  stop: () => ipcRenderer.send('media-stop'),
  seek: (time) => ipcRenderer.send('media-seek', time),
  setVolume: (volume) => ipcRenderer.send('media-volume', volume),
  setSpeed: (speed) => ipcRenderer.send('media-speed', speed),
  setLoop: (enabled) => ipcRenderer.send('media-loop', enabled),
  getMediaInfo: () => ipcRenderer.invoke('get-media-info'),
  
  // Playlist
  loadPlaylist: (name) => ipcRenderer.invoke('load-playlist', name),
  savePlaylist: (name, items) => ipcRenderer.invoke('save-playlist', name, items),
  listPlaylists: () => ipcRenderer.invoke('list-playlists'),
  deletePlaylist: (name) => ipcRenderer.invoke('delete-playlist', name),
  
  // Subtitles
  loadSubtitles: (filePath) => ipcRenderer.invoke('load-subtitles', filePath),
  extractSubtitles: (filePath, trackIndex) => ipcRenderer.invoke('extract-subtitles', filePath, trackIndex),
  openSubtitleFile: () => ipcRenderer.invoke('open-subtitle-file'),
  
  // Settings
  getSettings: () => ipcRenderer.invoke('get-settings'),
  setSetting: (key, value) => ipcRenderer.invoke('set-setting', key, value),
  resetSettings: () => ipcRenderer.invoke('reset-settings'),
  
  // Window controls
  minimizeWindow: () => ipcRenderer.send('window-minimize'),
  maximizeWindow: () => ipcRenderer.send('window-maximize'),
  closeWindow: () => ipcRenderer.send('window-close'),
  isMaximized: () => ipcRenderer.invoke('window-is-maximized'),
  
  // Events from main
  onFileOpened: (callback) => {
    ipcRenderer.on('file-opened', (_, filePath) => callback(filePath));
  },
  onMediaLoaded: (callback) => {
    ipcRenderer.on('media-loaded', (_, info) => callback(info));
  },
  onMediaError: (callback) => {
    ipcRenderer.on('media-error', (_, error) => callback(error));
  },
  onMediaTimeUpdate: (callback) => {
    ipcRenderer.on('media-time-update', (_, time) => callback(time));
  },
  onMediaEnded: (callback) => {
    ipcRenderer.on('media-ended', () => callback());
  },
  onMenuAction: (callback) => {
    ipcRenderer.on('menu-action', (_, action, value) => callback(action, value));
  },
  onWindowStateChanged: (callback) => {
    ipcRenderer.on('window-state-changed', (_, maximized) => callback(maximized));
  },
  onFullscreenChange: (callback) => {
    ipcRenderer.on('fullscreen-change', (_, isFullscreen) => callback(isFullscreen));
  },
  onSubtitlesLoaded: (callback) => {
    ipcRenderer.on('subtitles-loaded', (_, subtitles) => callback(subtitles));
  },
  onFileDropped: (callback) => {
    // Fallback for drag-and-drop when File.path is unavailable in the renderer
    // (main process extracts path from the will-navigate event)
    ipcRenderer.on('file-dropped', (_, filePath) => callback(filePath));
  },
  
  // ─── Auto-Updater ───────────────────────────────────────────
  
  /**
   * Request the main process to check for updates now.
   */
  checkForUpdates: () => {
    ipcRenderer.send('check-for-updates');
  },

  /**
   * Request the main process to download an available update.
   */
  downloadUpdate: () => {
    ipcRenderer.send('download-update');
  },

  /**
   * Restart the app to install a downloaded update.
   */
  restartApp: () => {
    ipcRenderer.send('restart-app');
  },

  /**
   * Fired when the updater is checking for updates.
   * Callback: () => void
   */
  onUpdateChecking: (callback) => {
    ipcRenderer.on('update-checking', () => callback());
  },

  /**
   * Fired when a new update is available.
   * Callback: ({ currentVersion, latestVersion, releaseNotes, releaseDate }) => void
   */
  onUpdateAvailable: (callback) => {
    ipcRenderer.on('update-available', (_, data) => callback(data));
  },

  /**
   * Fired when no update is available.
   * Callback: ({ currentVersion }) => void
   */
  onUpdateNotAvailable: (callback) => {
    ipcRenderer.on('update-not-available', (_, data) => callback(data));
  },

  /**
   * Fired with download progress updates.
   * Callback: ({ percent, bytesPerSecond, total, transferred }) => void
   */
  onUpdateProgress: (callback) => {
    ipcRenderer.on('update-progress', (_, data) => callback(data));
  },

  /**
   * Fired when the update has been fully downloaded.
   * Callback: ({ version, releaseNotes, releaseDate }) => void
   */
  onUpdateDownloaded: (callback) => {
    ipcRenderer.on('update-downloaded', (_, data) => callback(data));
  },

  /**
   * Fired when an update error occurs.
   * Callback: ({ message }) => void
   */
  onUpdateError: (callback) => {
    ipcRenderer.on('update-error', (_, data) => callback(data));
  },

  // Cleanup
  removeAllListeners: (channel) => {
    ipcRenderer.removeAllListeners(channel);
  }
});
