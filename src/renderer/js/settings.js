/**
 * Viper Player - Settings Manager
 * Handles loading, saving, and applying user settings.
 */
class SettingsManager {
  constructor(player) {
    this.player = player;
    this.settings = {};
    this.init();
  }

  async init() {
    this.settings = await window.viper.getSettings();
    this.applySettings();
    this.setupSettingsUI();
  }

  applySettings() {
    // Volume
    if (this.settings.volume !== undefined) {
      this.player.setVolume(this.settings.volume);
    }
    
    // Muted
    if (this.settings.muted) {
      this.player.setMuted(true);
    }

    // Playback speed
    if (this.settings.playbackSpeed && this.settings.playbackSpeed !== 1.0) {
      this.player.setPlaybackSpeed(this.settings.playbackSpeed);
    }

    // Loop
    if (this.settings.loopEnabled) {
      this.player.setLoop(true);
    }

    // Subtitles
    if (this.settings.subtitleEnabled !== undefined && window.subtitleManager) {
      window.subtitleManager.enabled = this.settings.subtitleEnabled;
      document.getElementById('subtitlesBtn').dataset.active = this.settings.subtitleEnabled.toString();
    }

    // Subtitle size
    if (this.settings.subtitleSize && window.subtitleManager) {
      window.subtitleManager.setSize(this.settings.subtitleSize);
    }

    // Subtitle position
    if (this.settings.subtitlePosition && window.subtitleManager) {
      window.subtitleManager.setPosition(this.settings.subtitlePosition);
    }

    // Subtitle delay
    if (this.settings.subtitleDelay && window.subtitleManager) {
      window.subtitleManager.setDelay(this.settings.subtitleDelay);
    }
  }

  setupSettingsUI() {
    const overlay = document.getElementById('settingsOverlay');
    const closeBtn = document.getElementById('settingsCloseBtn');
    const saveBtn = document.getElementById('settingsSaveBtn');
    const resetBtn = document.getElementById('settingsResetBtn');
    
    // Open settings
    document.addEventListener('open-settings', () => {
      this.populateSettingsUI();
      overlay.classList.add('visible');
    });
    
    // Close settings
    closeBtn.addEventListener('click', () => {
      overlay.classList.remove('visible');
    });
    
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        overlay.classList.remove('visible');
      }
    });
    
    // Save settings
    saveBtn.addEventListener('click', () => {
      this.saveSettingsFromUI();
      overlay.classList.remove('visible');
      window.player.showToast('Settings saved', 'success');
    });
    
    // Reset settings
    resetBtn.addEventListener('click', async () => {
      this.settings = await window.viper.resetSettings();
      this.applySettings();
      this.populateSettingsUI();
      window.player.showToast('Settings reset to defaults', 'info');
    });
    
    // Keyboard shortcut to open settings
    document.addEventListener('keydown', (e) => {
      // Ctrl/Cmd + , to open settings
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        document.dispatchEvent(new CustomEvent('open-settings'));
      }
      // Escape to close settings modal
      if (e.key === 'Escape' && overlay.classList.contains('visible')) {
        overlay.classList.remove('visible');
      }
    });
  }
  
  populateSettingsUI() {
    document.getElementById('settingsDefaultVolume').value = this.settings.volume || 100;
    document.getElementById('settingsSubtitleSize').value = this.settings.subtitleSize || 24;
    document.getElementById('settingsSubtitlePosition').value = this.settings.subtitlePosition || 90;
    document.getElementById('settingsSubtitleDelay').value = this.settings.subtitleDelay || 0.0;
  }
  
  saveSettingsFromUI() {
    const volume = parseInt(document.getElementById('settingsDefaultVolume').value);
    this.set('volume', volume);
    this.player.setVolume(volume);
    
    const subSize = parseInt(document.getElementById('settingsSubtitleSize').value);
    this.set('subtitleSize', subSize);
    if (window.subtitleManager) {
      window.subtitleManager.setSize(subSize);
    }
    
    const subPos = parseInt(document.getElementById('settingsSubtitlePosition').value);
    this.set('subtitlePosition', subPos);
    if (window.subtitleManager) {
      window.subtitleManager.setPosition(subPos);
    }

    const subDelay = parseFloat(document.getElementById('settingsSubtitleDelay').value);
    this.set('subtitleDelay', subDelay);
    if (window.subtitleManager) {
      window.subtitleManager.setDelay(subDelay);
    }
  }

  get(key) {
    return this.settings[key];
  }

  set(key, value) {
    this.settings[key] = value;
    window.viper.setSetting(key, value);
  }
}

// Initialize settings manager
window.settingsManager = new SettingsManager(window.player);
