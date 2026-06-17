/**
 * Viper Player - Subtitle Manager
 * Handles subtitle loading, rendering, and configuration.
 */
class SubtitleManager {
  constructor(player) {
    this.player = player;
    this.subtitles = [];
    this.enabled = true;
    this.currentIndex = -1;
    this.size = 24;
    this.position = 90; // percentage from top
    this.delay = 0; // seconds
    this.activeCues = [];
    this.animationFrame = null;
    
    // Track management
    this.availableTracks = []; // { type: 'internal'|'external', id: string|number, label: string, lang: string, active: boolean }
    this.activeTrackIndex = -1; // Index in availableTracks, or -1 for None
    
    this.init();
  }

  init() {
    this.container = document.getElementById('subtitleContainer');
    this.optionsContainer = document.getElementById('subtitleOptions');
    this.delayValueEl = document.getElementById('subDelayValue');
    
    // Listen for subtitles loaded from main process (usually auto-loaded external or internal)
    window.viper.onSubtitlesLoaded((subtitles, subPath) => {
      // If subPath is provided, it's an external file that was auto-loaded
      if (subPath) {
        const track = {
          type: 'external',
          id: subPath,
          label: subPath.split(/[\\/]/).pop(),
          lang: '',
          active: true
        };
        this.addTrack(track, subtitles);
      } else {
        // This might be from a manual load or internal extraction that didn't provide a path
        this.loadSubtitles(subtitles);
      }
    });

    // Listen for media loaded to refresh internal tracks
    window.viper.onMediaLoaded((info) => {
      this.refreshInternalTracks(info);
    });

    // Listen for file open to clear subtitles
    window.viper.onFileOpened((filePath) => {
      this.currentFile = filePath;
      this.clearSubtitles();
    });

    // Start high-frequency update loop
    this.startUpdateLoop();
  }

  startUpdateLoop() {
    const update = () => {
      if (this.player && this.player.isPlaying && !this.player.seeking) {
        this.onTimeUpdate(this.player.getStreamTime());
      }
      this.animationFrame = requestAnimationFrame(update);
    };
    this.animationFrame = requestAnimationFrame(update);
  }

  stopUpdateLoop() {
    if (this.animationFrame) {
      cancelAnimationFrame(this.animationFrame);
    }
  }

  refreshInternalTracks(mediaInfo) {
    this.clearSubtitles();
    this.currentFile = mediaInfo.filePath;
    
    if (mediaInfo && mediaInfo.subtitleStreams && mediaInfo.subtitleStreams.length > 0) {
      let defaultTrackIndex = -1;
      
      mediaInfo.subtitleStreams.forEach((s, i) => {
        const langCode = this._formatLangCode(s.language);
        const label = s.title || `Track ${s.index + 1}`;
        const codec = (s.codec || '').toLowerCase();
        const isImage = codec.includes('pgs') || codec.includes('dvd') || codec.includes('dvb') || codec.includes('vobsub');
        
        this.availableTracks.push({
          type: 'internal',
          id: s.index,
          label: label,
          lang: langCode,
          codec: codec,
          isImage: isImage,
          active: false
        });

        if (defaultTrackIndex === -1 && s.disposition && (s.disposition.default || s.disposition.forced)) {
          if (!isImage) defaultTrackIndex = i;
        }
      });

      this.updateUI();

      // Auto-load default internal track if no external sub was loaded yet
      if (defaultTrackIndex !== -1 && this.subtitles.length === 0) {
        this.setTrack(defaultTrackIndex);
      }
    } else {
      this.updateUI();
    }
  }

  addTrack(track, subtitles) {
    // Check if already exists
    const existingIndex = this.availableTracks.findIndex(t => t.type === track.type && t.id === track.id);
    if (existingIndex !== -1) {
      if (track.active) this.setTrack(existingIndex, subtitles);
      return;
    }

    this.availableTracks.push(track);
    const index = this.availableTracks.length - 1;
    
    if (track.active) {
      this.setTrack(index, subtitles);
    } else {
      this.updateUI();
    }
  }

  async setTrack(index, preloadedSubtitles = null) {
    if (index === -1) {
      this.availableTracks.forEach(t => t.active = false);
      this.activeTrackIndex = -1;
      this.subtitles = [];
      this.activeCues = [];
      this.render([]);
      this.updateUI();
      return;
    }

    const track = this.availableTracks[index];
    if (!track) return;

    if (track.isImage) {
      window.player.showToast(`Image-based subtitles (${track.codec}) are not supported yet.`, 'warning');
      return;
    }

    // Deactivate current
    this.availableTracks.forEach(t => t.active = false);
    track.active = true;
    this.activeTrackIndex = index;

    if (preloadedSubtitles) {
      this.subtitles = preloadedSubtitles;
    } else {
      const filePath = this.currentFile || (this.player ? this.player.currentFile : null);
      if (!filePath) {
        window.player.showToast('No active file to load subtitles from', 'error');
        return;
      }

      if (track.type === 'internal') {
        // Extract from video
        window.player.showToast(`Extracting ${track.label}...`, 'info');
        const subs = await window.viper.extractSubtitles(filePath, track.id);
        if (subs) {
          this.subtitles = subs;
        } else {
          window.player.showToast('Failed to extract subtitles', 'error');
          track.active = false;
          this.activeTrackIndex = -1;
        }
      } else if (track.type === 'external') {
        // Load file
        const subs = await window.viper.loadSubtitles(track.id);
        if (subs) {
          this.subtitles = subs;
        } else {
          window.player.showToast('Failed to load subtitle file', 'error');
          track.active = false;
          this.activeTrackIndex = -1;
        }
      }
    }

    this.updateUI();
    
    if (this.subtitles.length > 0) {
      window.player.showToast(
        `Loaded ${track.label} (${this.subtitles.length} cues)`,
        'success'
      );
    }

    // Auto-play after subtitle change
    if (window.player) {
      window.player.play();
    }
  }

  loadSubtitles(subtitles) {
    this.subtitles = subtitles;
    this.currentIndex = -1;
    
    if (this.subtitles.length > 0) {
      // If we loaded subtitles but don't have an active track in availableTracks,
      // it means they were loaded via an unknown source or manual load.
      // Try to find if it matches any track or add a "Manual" track.
      if (this.activeTrackIndex === -1) {
        const track = {
          type: 'external',
          id: 'manual-' + Date.now(),
          label: 'Manual Load',
          lang: '',
          active: true
        };
        this.availableTracks.push(track);
        this.activeTrackIndex = this.availableTracks.length - 1;
        this.updateUI();
      }

      window.player.showToast(
        `Loaded ${subtitles.length} subtitle cue${subtitles.length > 1 ? 's' : ''}`,
        'success'
      );
    }
  }

  async loadFromFile() {
    // Trigger subtitle-specific file dialog via IPC
    const filePath = await window.viper.openSubtitleFile();
    if (filePath) {
      const track = {
        type: 'external',
        id: filePath,
        label: filePath.split(/[\\/]/).pop(),
        lang: '',
        active: true
      };
      this.addTrack(track);
    }
  }

  clearSubtitles() {
    this.subtitles = [];
    this.availableTracks = [];
    this.activeTrackIndex = -1;
    this.activeCues = [];
    this.render([]);
    this.updateUI();
  }

  toggle() {
    this.enabled = !this.enabled;
    window.viper.setSetting('subtitleEnabled', this.enabled);
    
    if (!this.enabled) {
      this.container.innerHTML = '';
    } else if (this.subtitles.length > 0) {
      this.onTimeUpdate(this.player.getStreamTime());
    }
    
    return this.enabled;
  }

  setSize(size) {
    this.size = size;
    window.viper.setSetting('subtitleSize', size);
    this.applyStyle();
  }

  setPosition(position) {
    this.position = position;
    window.viper.setSetting('subtitlePosition', position);
    this.applyStyle();
  }

  setDelay(delay) {
    // Round to 1 decimal place to avoid float precision issues
    this.delay = Math.round(delay * 10) / 10;
    window.viper.setSetting('subtitleDelay', this.delay);
    if (this.delayValueEl) {
      this.delayValueEl.textContent = `${this.delay > 0 ? '+' : ''}${this.delay.toFixed(1)}s`;
    }
  }

  adjustDelay(delta) {
    this.setDelay(this.delay + delta);
    window.player.showToast(`Subtitle Delay: ${this.delay > 0 ? '+' : ''}${this.delay.toFixed(1)}s`, 'info');
  }

  applyStyle() {
    // Remove existing size/position classes
    this.container.parentElement.classList.remove(
      'subtitle-size-sm', 'subtitle-size-md', 'subtitle-size-lg', 'subtitle-size-xl',
      'subtitle-pos-up', 'subtitle-pos-down'
    );

    // Apply size
    if (this.size <= 18) {
      this.container.parentElement.classList.add('subtitle-size-sm');
    } else if (this.size <= 24) {
      this.container.parentElement.classList.add('subtitle-size-md');
    } else if (this.size <= 32) {
      this.container.parentElement.classList.add('subtitle-size-lg');
    } else {
      this.container.parentElement.classList.add('subtitle-size-xl');
    }

    // Apply position
    if (this.position < 70) {
      this.container.parentElement.classList.add('subtitle-pos-up');
    } else if (this.position > 110) {
      this.container.parentElement.classList.add('subtitle-pos-down');
    }

    // Also set font size directly
    this.container.style.fontSize = `${this.size}px`;
  }

  onTimeUpdate(currentTime) {
    if (!this.enabled || this.subtitles.length === 0) {
      return;
    }

    const adjustedTime = currentTime + this.delay;
    
    // Find active cues
    const active = this.subtitles.filter(
      sub => adjustedTime >= sub.start && adjustedTime <= sub.end
    );

    // Only re-render if changed
    if (this.cuesChanged(active)) {
      this.activeCues = active;
      this.render(active);
    }
  }

  cuesChanged(newCues) {
    if (newCues.length !== this.activeCues.length) return true;
    for (let i = 0; i < newCues.length; i++) {
      if (newCues[i].start !== this.activeCues[i].start ||
          newCues[i].end !== this.activeCues[i].end ||
          newCues[i].text !== this.activeCues[i].text) {
        return true;
      }
    }
    return false;
  }

  render(cues) {
    if (!this.enabled || cues.length === 0) {
      this.container.innerHTML = '';
      return;
    }

    // Build HTML for active cues
    let html = '';
    for (const cue of cues) {
      const lines = cue.text.split('\n');
      for (const line of lines) {
        // Basic ASS styling support
        let processedLine = line;
        // Remove ASS override blocks first (e.g., {\b1}, {\i0}, {\fnArial})
        processedLine = processedLine.replace(/\{[^}]*\}/g, '');
        // Strip ASS override remnant codes like \b1, \i, \u, \s
        processedLine = processedLine.replace(/\\[bius]\d?/g, '');
        // Escape HTML to prevent injection
        processedLine = this.escapeHtml(processedLine);

        html += `<div class="subtitle-line">${processedLine}</div>`;
      }
    }
    
    this.container.innerHTML = html;
  }

  updateUI() {
    const container = this.optionsContainer;
    if (!container) return;

    if (this.availableTracks.length === 0) {
      container.innerHTML = '<div class="subtitle-option-disabled">No subtitles available</div>';
      document.getElementById('subtitlesBtn').dataset.active = "false";
      return;
    }

    // Update main button state
    document.getElementById('subtitlesBtn').dataset.active = (this.activeTrackIndex !== -1 && this.enabled).toString();

    let html = '';
    
    // "None" option
    html += `
      <button class="subtitle-option${this.activeTrackIndex === -1 ? ' active' : ''}" data-index="-1">
        <span class="sub-type-badge">OFF</span>
        <span class="sub-label">
          <span class="sub-name">None</span>
        </span>
        <svg class="sub-check" viewBox="0 0 12 12" width="12" height="12">
          <path d="M2 6l3 3 5-5" fill="none" stroke="currentColor" stroke-width="1.5"/>
        </svg>
      </button>`;

    // Available tracks
    this.availableTracks.forEach((t, i) => {
      const typeLabel = t.type === 'internal' ? 'INT' : 'EXT';
      const isActive = i === this.activeTrackIndex;
      
      html += `
        <button class="subtitle-option${isActive ? ' active' : ''}" data-index="${i}">
          <span class="sub-type-badge">${typeLabel}</span>
          <span class="sub-label">
            <span class="sub-name">${this.escapeHtml(t.label)}</span>
            ${t.lang ? `<span class="sub-meta">${t.lang}</span>` : ''}
          </span>
          <svg class="sub-check" viewBox="0 0 12 12" width="12" height="12">
            <path d="M2 6l3 3 5-5" fill="none" stroke="currentColor" stroke-width="1.5"/>
          </svg>
        </button>`;
    });

    container.innerHTML = html;

    // Wire up handlers
    container.querySelectorAll('.subtitle-option').forEach(btn => {
      btn.addEventListener('click', () => {
        const index = parseInt(btn.dataset.index);
        this.setTrack(index);
        document.getElementById('subtitlePopup').classList.remove('visible');
      });
    });
  }

  _formatLangCode(language) {
    if (!language) return '';
    const langMap = {
      'eng': 'English', 'jpn': 'Japanese', 'spa': 'Spanish', 'fre': 'French', 'fra': 'French',
      'deu': 'German', 'ger': 'German', 'ita': 'Italian', 'por': 'Portuguese', 'rus': 'Russian',
      'chi': 'Chinese', 'zho': 'Chinese', 'ara': 'Arabic', 'hin': 'Hindi', 'tur': 'Turkish',
      'kor': 'Korean', 'vie': 'Vietnamese', 'tha': 'Thai', 'nld': 'Dutch', 'dut': 'Dutch',
      'pol': 'Polish', 'swe': 'Swedish', 'nor': 'Norwegian', 'dan': 'Danish', 'fin': 'Finnish',
      'ell': 'Greek', 'gre': 'Greek', 'ces': 'Czech', 'cze': 'Czech', 'hun': 'Hungarian',
      'ron': 'Romanian', 'rum': 'Romanian', 'ukr': 'Ukrainian', 'bul': 'Bulgarian', 'srp': 'Serbian',
      'hrv': 'Croatian', 'cat': 'Catalan', 'heb': 'Hebrew'
    };
    const lower = language.toLowerCase().substring(0, 3);
    return langMap[lower] || language.toUpperCase();
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
}

// Initialize subtitle manager
window.subtitleManager = new SubtitleManager(window.player);
