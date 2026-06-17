/**
 * Viper Player - Controls Manager
 * Handles all bottom bar controls (play, seek, volume, etc.)
 */
class ControlsManager {
  constructor(player) {
    this.player = player;
    this.seekBarHover = false;
    this.controlsVisible = true;
    this.controlsTimeout = null;
    
    this.init();
  }

  init() {
    this.setupSeekBar();
    this.setupPlayButton();
    this.setupStopButton();
    this.setupPrevNextButtons();
    this.setupVolumeControl();
    this.setupSpeedControl();
    this.setupLoopButton();
    this.setupShuffleButton();
    this.setupRepeatButton();
    this.setupSubtitlesButton();
    this.setupSidebarToggle();
    this.setupTrackControl();
    this.setupZoomControl();
    this.setupFullscreenButton();
    this.setupFullscreenDoubleClick();
    this.setupControlsAutoHide();
  }

  // ─── Seek Bar ────────────────────────────────────────────────

  setupSeekBar() {
    const seekInput = document.getElementById('seekInput');
    const seekBar = document.getElementById('seekBar');
    
    // Mouse/touch seek
    seekInput.addEventListener('input', (e) => {
      const progress = parseFloat(e.target.value) / 10;
      document.getElementById('seekProgress').style.width = `${progress}%`;
      document.getElementById('seekThumb').style.left = `${progress}%`;
      
      const dur = this.player.getDuration();
      if (dur) {
        const time = (progress / 100) * dur;
        document.getElementById('timeCurrent').textContent = this.player.formatTime(time);
      }
    });

    seekInput.addEventListener('change', (e) => {
      const progress = parseFloat(e.target.value) / 10;
      const dur = this.player.getDuration();
      if (dur) {
        const time = (progress / 100) * dur;
        this.player.seek(time);
      }
    });

    // Click on seek bar
    seekBar.addEventListener('click', (e) => {
      if (e.target === seekInput) return;
      const rect = seekBar.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const progress = (x / rect.width) * 100;
      const dur = this.player.getDuration();
      if (dur) {
        const time = (progress / 100) * dur;
        this.player.seek(time);
        seekInput.value = progress * 10;
        document.getElementById('seekProgress').style.width = `${progress}%`;
        document.getElementById('seekThumb').style.left = `${progress}%`;
      }
    });
  }

  // ─── Play Button ──────────────────────────────────────────────

  setupPlayButton() {
    document.getElementById('playBtn').addEventListener('click', () => {
      this.player.togglePlay();
    });
  }

  // ─── Stop Button ──────────────────────────────────────────────

  setupStopButton() {
    document.getElementById('stopBtn').addEventListener('click', () => {
      this.player.stop();
    });
  }

  // ─── Previous / Next ─────────────────────────────────────────

  setupPrevNextButtons() {
    document.getElementById('prevBtn').addEventListener('click', () => {
      if (window.playlistManager) {
        window.playlistManager.playPrevious();
      }
    });

    document.getElementById('nextBtn').addEventListener('click', () => {
      if (window.playlistManager) {
        window.playlistManager.playNext();
      }
    });
  }

  // ─── Volume Control ──────────────────────────────────────────

  setupVolumeControl() {
    const volumeSlider = document.getElementById('volumeSlider');
    const muteBtn = document.getElementById('muteBtn');

    volumeSlider.addEventListener('input', (e) => {
      const vol = parseFloat(e.target.value);
      this.player.setVolume(vol);
    });

    muteBtn.addEventListener('click', () => {
      this.player.toggleMute();
    });

    // Mouse wheel on volume area
    const volumeControl = document.querySelector('.volume-control');
    volumeControl.addEventListener('wheel', (e) => {
      e.preventDefault();
      const current = this.player.getCurrentVolume();
      const delta = e.deltaY > 0 ? -5 : 5;
      this.player.setVolume(Math.max(0, Math.min(400, current + delta)));
    }, { passive: false });
  }

  // ─── Speed Control ───────────────────────────────────────────

  setupSpeedControl() {
    const speedBtn = document.getElementById('speedBtn');
    const speedPopup = document.getElementById('speedPopup');

    speedBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      speedPopup.classList.toggle('visible');
    });

    document.querySelectorAll('.speed-option').forEach(opt => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        const speed = parseFloat(opt.dataset.speed);
        this.player.setPlaybackSpeed(speed);
        speedPopup.classList.remove('visible');
      });
    });

    // Close popup on outside click
    document.addEventListener('click', (e) => {
      if (!speedPopup.contains(e.target) && e.target !== speedBtn) {
        speedPopup.classList.remove('visible');
      }
    });
  }

  // ─── Shuffle Button ──────────────────────────────────────────

  setupShuffleButton() {
    const btn = document.getElementById('shuffleBtn');
    btn.addEventListener('click', () => {
      if (window.playlistManager) {
        window.playlistManager.toggleShuffle();
        btn.dataset.active = window.playlistManager.shuffled.toString();
      }
    });
  }

  // ─── Repeat Button ───────────────────────────────────────────

  setupRepeatButton() {
    const btn = document.getElementById('repeatBtn');
    const icons = {
      none: '<path d="M4 7h12M4 7l3-3M4 7l3 3M16 13H4M16 13l-3-3M16 13l-3 3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
      all: '<path d="M4 7h12M4 7l3-3M4 7l3 3M16 13H4M16 13l-3-3M16 13l-3 3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" stroke-width="1.2"/>',
      one: '<path d="M4 7h12M4 7l3-3M4 7l3 3M16 13H4M16 13l-3-3M16 13l-3 3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><text x="10" y="13" text-anchor="middle" fill="currentColor" font-size="8" font-weight="bold">1</text>'
    };
    
    btn.addEventListener('click', () => {
      if (window.playlistManager) {
        const mode = window.playlistManager.cycleRepeatMode();
        btn.dataset.repeat = mode;
        btn.title = mode === 'none' ? 'Repeat: Off' : mode === 'all' ? 'Repeat: All' : 'Repeat: One';
        btn.innerHTML = `<svg viewBox="0 0 20 20" width="16" height="16">${icons[mode]}</svg>`;
        btn.dataset.active = (mode !== 'none').toString();
      }
    });
  }

  // ─── Loop Button ─────────────────────────────────────────────

  setupLoopButton() {
    document.getElementById('loopBtn').addEventListener('click', () => {
      this.player.toggleLoop();
    });
  }

  // ─── Subtitles Button ────────────────────────────────────────

  setupSubtitlesButton() {
    const btn = document.getElementById('subtitlesBtn');
    const subtitlePopup = document.getElementById('subtitlePopup');

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (window.subtitleManager) {
        window.subtitleManager.updateUI();
      }
      subtitlePopup.classList.toggle('visible');
    });

    // Close popup on outside click
    document.addEventListener('click', (e) => {
      if (!subtitlePopup.contains(e.target) && e.target !== btn) {
        subtitlePopup.classList.remove('visible');
      }
    });

    // Toggle subtitles on middle click (optional convenience)
    btn.addEventListener('auxclick', (e) => {
      if (e.button === 1 && window.subtitleManager) {
        const enabled = window.subtitleManager.toggle();
        btn.dataset.active = enabled.toString();
      }
    });

    // Subtitle delay buttons
    document.getElementById('subDelayMinus').addEventListener('click', (e) => {
      e.stopPropagation();
      if (window.subtitleManager) window.subtitleManager.adjustDelay(-0.1);
    });

    document.getElementById('subDelayPlus').addEventListener('click', (e) => {
      e.stopPropagation();
      if (window.subtitleManager) window.subtitleManager.adjustDelay(0.1);
    });
  }

  // ─── Audio Track Control ───────────────────────────────────────

  setupTrackControl() {
    const trackBtn = document.getElementById('trackBtn');
    const trackPopup = document.getElementById('trackPopup');

    trackBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      // Rebuild track list before showing popup
      if (window.player) window.player.updateAudioTracks();
      trackPopup.classList.toggle('visible');
    });

    // Close popup on outside click
    document.addEventListener('click', (e) => {
      if (!trackPopup.contains(e.target) && e.target !== trackBtn) {
        trackPopup.classList.remove('visible');
      }
    });
  }

  // ─── Zoom Control ──────────────────────────────────────────────

  setupZoomControl() {
    const zoomBtn = document.getElementById('zoomBtn');
    const zoomPopup = document.getElementById('zoomPopup');

    zoomBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      zoomPopup.classList.toggle('visible');
    });

    document.querySelectorAll('.zoom-option').forEach(opt => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        const zoom = opt.dataset.zoom;
        this.player.setZoom(zoom);
        zoomPopup.classList.remove('visible');
      });
    });

    // Close popup on outside click
    document.addEventListener('click', (e) => {
      if (!zoomPopup.contains(e.target) && e.target !== zoomBtn) {
        zoomPopup.classList.remove('visible');
      }
    });
  }

  // ─── Fullscreen Button ────────────────────────────────────────

  setupFullscreenButton() {
    document.getElementById('fullscreenBtn').addEventListener('click', () => {
      this.player.toggleFullscreen();
    });
  }

  // ─── Sidebar Toggle ──────────────────────────────────────────

  setupSidebarToggle() {
    document.getElementById('sidebarToggle').addEventListener('click', () => {
      this.toggleSidebar();
    });
  }

  toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    sidebar.classList.toggle('hidden');
  }

  // ─── Fullscreen Double Click ────────────────────────────────

  setupFullscreenDoubleClick() {
    const videoContainer = document.getElementById('videoContainer');
    videoContainer.addEventListener('dblclick', () => {
      this.player.toggleFullscreen();
    });
  }

  // ─── Controls Auto-Hide (Fullscreen) ─────────────────────────

  setupControlsAutoHide() {
    const controlsBar = document.getElementById('controlsBar');
    
    document.addEventListener('mousemove', () => {
      if (document.body.classList.contains('fullscreen')) {
        controlsBar.classList.add('visible');
        clearTimeout(this.controlsTimeout);
        this.controlsTimeout = setTimeout(() => {
          controlsBar.classList.remove('visible');
        }, 3000);
      }
    });

    // Prevent auto-hide when hovering controls
    controlsBar.addEventListener('mouseenter', () => {
      clearTimeout(this.controlsTimeout);
    });

    controlsBar.addEventListener('mouseleave', () => {
      if (document.body.classList.contains('fullscreen')) {
        this.controlsTimeout = setTimeout(() => {
          controlsBar.classList.remove('visible');
        }, 2000);
      }
    });
  }
}

// Initialize controls
window.controlsManager = new ControlsManager(window.player);
