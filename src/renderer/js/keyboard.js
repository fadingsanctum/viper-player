/**
 * Viper Player - Keyboard Shortcuts
 * Manages all keyboard shortcut bindings.
 */
class KeyboardManager {
  constructor(player) {
    this.player = player;
    this.bindings = new Map();
    
    this.init();
  }

  init() {
    document.addEventListener('keydown', (e) => this.handleKeyDown(e));
  }

  handleKeyDown(e) {
    // Don't handle shortcuts when typing in inputs
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') {
      return;
    }

    const key = e.key;
    const ctrl = e.ctrlKey || e.metaKey;

    switch (true) {
      // Space: Play/Pause
      case key === ' ':
        e.preventDefault();
        this.player.togglePlay();
        break;

      // Left: Seek backward
      case key === 'ArrowLeft':
        e.preventDefault();
        this.player.seekRelative(ctrl ? -10 : -5);
        this.showSeekFeedback(-5);
        break;

      // Right: Seek forward
      case key === 'ArrowRight':
        e.preventDefault();
        this.player.seekRelative(ctrl ? 10 : 5);
        this.showSeekFeedback(5);
        break;

      // Up: Volume up
      case key === 'ArrowUp':
        e.preventDefault();
        {
          const vol = this.player.getCurrentVolume();
          this.player.setVolume(Math.min(400, vol + (ctrl ? 10 : 5)));
        }
        break;

      // Down: Volume down
      case key === 'ArrowDown':
        e.preventDefault();
        {
          const vol = this.player.getCurrentVolume();
          this.player.setVolume(Math.max(0, vol - (ctrl ? 10 : 5)));
        }
        break;

      // Hardware Volume Keys
      case key === 'AudioVolumeUp':
        {
          const vol = this.player.getCurrentVolume();
          this.player.setVolume(Math.min(400, vol + 5));
        }
        break;

      case key === 'AudioVolumeDown':
        {
          const vol = this.player.getCurrentVolume();
          this.player.setVolume(Math.max(0, vol - 5));
        }
        break;

      case key === 'AudioVolumeMute':
        this.player.toggleMute();
        break;

      case key === 'MediaPlayPause':
        this.player.togglePlay();
        break;

      case key === 'MediaStop':
        this.player.stop();
        break;

      case key === 'MediaTrackNext':
        if (window.playlistManager) window.playlistManager.playNext();
        break;

      case key === 'MediaTrackPrevious':
        if (window.playlistManager) window.playlistManager.playPrevious();
        break;

      // F: Fullscreen
      case key === 'f' || key === 'F':
        e.preventDefault();
        this.player.toggleFullscreen();
        break;

      // M: Mute
      case key === 'm' || key === 'M':
        e.preventDefault();
        this.player.toggleMute();
        break;

      // ESC: Exit fullscreen
      case key === 'Escape':
        if (document.body.classList.contains('fullscreen')) {
          this.player.toggleFullscreen();
        }
        break;

      // Ctrl shortcuts
      case ctrl && key === 'o':
        e.preventDefault();
        this.handleMenuAction('open-file');
        break;

      // Subtitle Delay
      case key === '[':
        if (window.subtitleManager) {
          window.subtitleManager.adjustDelay(-0.1);
        }
        break;

      case key === ']':
        if (window.subtitleManager) {
          window.subtitleManager.adjustDelay(0.1);
        }
        break;

      case ctrl && key === 'l':
        e.preventDefault();
        this.handleMenuAction('load-subtitles');
        break;

      case ctrl && key === 'p':
        e.preventDefault();
        if (window.controlsManager) {
          window.controlsManager.toggleSidebar();
        }
        break;

      case ctrl && key === 'h':
        e.preventDefault();
        if (window.subtitleManager) {
          const enabled = window.subtitleManager.toggle();
          document.getElementById('subtitlesBtn').dataset.active = enabled.toString();
        }
        break;

      case ctrl && key === 'r':
        e.preventDefault();
        this.player.toggleLoop();
        break;

      case ctrl && key === 'w':
        e.preventDefault();
        if (window.app) {
          window.app.handleMenuAction('close-file');
        }
        break;
    }
  }

  handleMenuAction(action) {
    if (window.app) {
      window.app.handleMenuAction(action);
    }
  }

  showSeekFeedback(seconds) {
    const sign = seconds >= 0 ? '+' : '';
    // Could show a brief OSD message
  }
}

// Initialize keyboard manager
document.addEventListener('DOMContentLoaded', () => {
  window.keyboardManager = new KeyboardManager(window.player);
});
