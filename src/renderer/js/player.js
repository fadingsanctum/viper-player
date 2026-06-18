/**
 * Viper Player - Core Player Controller
 * Manages the HTML5 video/audio element and playback logic.
 */
class Player {
  constructor() {
    this.video = document.getElementById('videoElement');
    this.mediaInfo = null;
    this.currentFile = null;
    this.isPlaying = false;
    this.seeking = false;
    this.playbackStarted = false;
    this.loopEnabled = false;
    this.previousVolume = 100;
    this._isMuted = false;
    this._streamOffset = 0;
    this.audioTracks = [];
    this.audioTrackIndex = 0;

    // Bind methods
    this.onTimeUpdate = this.onTimeUpdate.bind(this);
    this.onLoadedMetadata = this.onLoadedMetadata.bind(this);
    this.onEnded = this.onEnded.bind(this);
    this.onError = this.onError.bind(this);
    this.onPlay = this.onPlay.bind(this);
    this.onPause = this.onPause.bind(this);
    this.onKeyDown = this.onKeyDown.bind(this);

    this.init();
  }

  init() {
    // Set up video element listeners
    this.video.addEventListener('timeupdate', this.onTimeUpdate);
    this.video.addEventListener('loadedmetadata', this.onLoadedMetadata);
    this.video.addEventListener('ended', this.onEnded);
    this.video.addEventListener('error', this.onError);
    this.video.addEventListener('play', this.onPlay);
    this.video.addEventListener('pause', this.onPause);
    this.video.addEventListener('waiting', () => {
      document.body.classList.add('buffering');
    });
    this.video.addEventListener('canplay', () => {
      document.body.classList.remove('buffering');
    });

    // Floating action button
    document.getElementById('floatActionBtn').addEventListener('click', () => this.handleFloatAction());

    // Handle fullscreen changes
    document.addEventListener('fullscreenchange', () => this.onFullscreenChange());
    document.addEventListener('webkitfullscreenchange', () => this.onFullscreenChange());

    // Listen for file openings (external: Windows Open with, command line, etc.)
    // Auto-play after a short delay to allow the stream/video to initialize
    window.viper.onFileOpened((filePath) => {
      this.loadFile(filePath);
      setTimeout(() => this.play(), 300);
    });
    
    // Listen for menu actions from main process (keyboard shortcuts from native menu)
    document.addEventListener('menu-action', (e) => {
      const { action, value } = e.detail;
      if (window.app) {
        window.app.handleMenuAction(action, value);
      }
    });
  }

  async loadFile(filePath) {
    // Prevent duplicate loads
    if (this._loadingPath === filePath) return;
    this._loadingPath = filePath;

    try {
      // Stop any previous stream first
      await this._stopStream();

      // Get file info (probes format, codecs, duration, etc.)
      const info = await window.viper.getFileInfo(filePath);
      this.mediaInfo = info;
      this.currentFile = filePath;
      this._isStreaming = false;
      this._streamMode = null;
      this._streamOffset = 0;
      this.audioTracks = info.audioStreams || [];
      this.audioTrackIndex = 0;

      let fileUrl;

      if (info.needsTranscoding) {
        // ── Unsupported format → stream via FFmpeg ──
        this.showToast('Opening media...', 'info');
        
        try {
          const result = await window.viper.startStream(filePath, 0);
          if (result && result.streamUrl) {
            fileUrl = result.streamUrl;
            this._isStreaming = true;
            this._streamMode = result.streamMode || 'transcode';
            this.showToast('', '');
          } else if (result && result.error) {
            this.showToast(`Streaming failed: ${result.error}. Trying direct playback...`, 'warning');
            fileUrl = this.normalizeFileUrl(filePath);
          }
        } catch (streamErr) {
          this.showToast(`Streaming error: ${streamErr.message}. Trying direct playback...`, 'warning');
          fileUrl = this.normalizeFileUrl(filePath);
        }
      } else {
        // ── Natively supported format → direct playback ──
        fileUrl = this.normalizeFileUrl(filePath);
      }

      this.updateStreamStatus();

      if (fileUrl) {
        this.video.src = fileUrl;
        this.video.load();
      }

      // Update title bar
      document.getElementById('currentFile').textContent = info.fileName || filePath.split(/[\\/]/).pop();
      document.getElementById('dropZone').classList.remove('active');
      this.updateVideoInfo();

    } catch (err) {
      console.error('Failed to load file:', err);
      this.showToast(`Failed to load file: ${err.message}`, 'error');
    } finally {
      this._loadingPath = null;
    }
  }

  // ─── Stream helpers ─────────────────────────────────────────────

  async _stopStream() {
    if (this._isStreaming) {
      this._isStreaming = false;
      try {
        await window.viper.stopStream();
      } catch (e) {
        // Ignore
      }
    }
  }

  async _seekStream(time) {
    if (this._isStreaming) {
      // Store the seek position as the stream offset so time display is correct.
      // When the stream restarts at the seek position, Chrome resets currentTime
      // to 0. The actual video time is offset + currentTime.
      this._streamOffset = time;
      try {
        await window.viper.seekStream(time);
        // Force the video element to reconnect to the stream at the new position
        const url = this.video.src.split('?')[0];
        this.video.src = url + '?t=' + Date.now();
        this.video.load();
      } catch (e) {
        console.warn('Seek stream failed:', e);
      }
    }
  }

  play() {
    if (!this.video.src) return;
    this.video.play().catch(err => {
      if (err.name !== 'AbortError') {
        console.error('Play failed:', err);
      }
    });
  }

  pause() {
    this.video.pause();
  }

  togglePlay() {
    if (this.video.paused) {
      this.play();
    } else {
      this.pause();
    }
  }

  stop() {
    this.video.pause();
    this.video.currentTime = 0;
    this.isPlaying = false;
    this.playbackStarted = false;
    this.updatePlayButton();
    // Hide audio visualizer when stopped
    document.getElementById('audioVisualizer').classList.remove('visible', 'playing');
    // Stop the stream if active
    this._stopStream();
    // Update stream status indicator
    this.updateStreamStatus();
  }

  /**
   * Return the known total duration (ffprobe) when available.
   * Fall back to the video element's reported duration for direct playback.
   */
  getDuration() {
    if (this.mediaInfo && this.mediaInfo.duration > 0) {
      return this.mediaInfo.duration;
    }
    return this.video.duration || 0;
  }

  /**
   * Return the actual playback time, accounting for stream offset after seeking.
   * For streaming mode: offset + currentTime (since Chrome resets to 0 after seek).
   * For direct playback: currentTime (offset is always 0).
   */
  getStreamTime() {
    const ct = this.video.currentTime || 0;
    return this._streamOffset + ct;
  }

  seek(time) {
    if (!this.getDuration()) return;
    const clampedTime = Math.max(0, Math.min(time, this.getDuration()));
    this.seeking = true;

    if (this._isStreaming) {
      this._seekStream(clampedTime).then(() => {
        this.seeking = false;
        this.play();
      });
    } else {
      this.video.currentTime = clampedTime;
      this.seeking = false;
      this.play();
    }
  }

  seekRelative(seconds) {
    if (!this.getDuration()) return;
    const newTime = this.getStreamTime() + seconds;
    this.seek(newTime);
  }

  setVolume(volume) {
    const clamped = Math.max(0, Math.min(400, volume));
    this._isMuted = false;
    // applyAmplification handles all volume:
    //   - Uses AudioContext gain node (MediaElementSource takes over video audio)
    //   - Falls back to native video.volume when AudioContext unavailable
    this.applyAmplification(clamped);
    
    if (clamped > 0) {
      this.previousVolume = clamped;
    }

    window.viper.setSetting('volume', clamped);
    document.getElementById('volumeSlider').value = clamped;
    const volEl = document.getElementById('volumePercent');
    volEl.textContent = `${Math.round(clamped)}%`;
    // Show boosted color when amplification is active
    volEl.classList.toggle('boosted', clamped > 100);
    volEl.classList.toggle('ultra-boosted', clamped > 200);
    this.updateVolumeIcon(clamped);
  }

  applyAmplification(volume) {
    // Set up AudioContext + MediaElementAudioSourceNode.
    // createMediaElementSource takes over the video element's audio output
    // entirely — the audio flows ONLY through the gain node, not the video element.
    if (!this._boostGain && !this._audioContextFailed) {
      try {
        this._boostCtx = new (window.AudioContext || window.webkitAudioContext)();
        this._boostGain = this._boostCtx.createGain();
        this._boostSrc = this._boostCtx.createMediaElementSource(this.video);
        
        // Add a DynamicsCompressorNode to act as a limiter to prevent clipping at high volumes
        this._limiter = this._boostCtx.createDynamicsCompressor();
        this._limiter.threshold.setValueAtTime(-3, this._boostCtx.currentTime); // Start limiting at -3dB
        this._limiter.knee.setValueAtTime(40, this._boostCtx.currentTime);
        this._limiter.ratio.setValueAtTime(12, this._boostCtx.currentTime);
        this._limiter.attack.setValueAtTime(0, this._boostCtx.currentTime);
        this._limiter.release.setValueAtTime(0.25, this._boostCtx.currentTime);

        this._boostSrc.connect(this._boostGain);
        this._boostGain.connect(this._limiter);
        this._limiter.connect(this._boostCtx.destination);
      } catch (e) {
        // AudioContext setup failed permanently
        this._audioContextFailed = true;
      }
    }

    if (this._boostGain) {
      // Linear mapping up to 100%, then quadratic mapping for boost range to feel "heavier"
      let gain;
      if (volume <= 100) {
        gain = volume / 100;
      } else {
        // Map 100-400% to 1.0-4.0 gain
        // Formula: 1.0 + (x-100)/100 = linear
        // Let's use a slightly more aggressive mapping for ultra-boost
        gain = 1.0 + (volume - 100) / 100;
      }
      
      try {
        if (this._boostCtx.state === 'suspended') {
          this._boostCtx.resume();
        }
        // Use setTargetAtTime for a smooth transition without clicks
        this._boostGain.gain.setTargetAtTime(gain, this._boostCtx.currentTime, 0.02);
      } catch (e) {
        this._boostGain.gain.value = gain;
      }
      this._isMuted = false;
      return;
    }

    // Fallback: AudioContext unavailable — use native video volume (0-100% only)
    this.video.volume = Math.min(1, volume / 100);
  }

  setMuted(muted) {
    this._isMuted = muted;
    window.viper.setSetting('muted', muted);
    if (muted) {
      // Mute via gain node (video.muted doesn't work with MediaElementSource)
      if (this._boostGain) {
        this._boostGain.gain.setValueAtTime(0, this._boostCtx.currentTime);
      } else {
        this.video.muted = true;
      }
      this.updateVolumeIcon(0);
    } else {
      this.setVolume(this.getCurrentVolume());
    }
  }

  toggleMute() {
    this.setMuted(!this._isMuted);
  }

  getCurrentVolume() {
    return parseInt(document.getElementById('volumeSlider').value);
  }

  setPlaybackSpeed(speed) {
    this.video.playbackRate = speed;
    window.viper.setSetting('playbackSpeed', speed);
    document.getElementById('speedLabel').textContent = `${speed}x`;
    
    // Update speed popup
    document.querySelectorAll('.speed-option').forEach(opt => {
      opt.classList.toggle('active', parseFloat(opt.dataset.speed) === speed);
    });
  }

  setLoop(enabled) {
    this.loopEnabled = enabled;
    this.video.loop = enabled;
    window.viper.setSetting('loopEnabled', enabled);
    document.getElementById('loopBtn').dataset.active = enabled.toString();
  }

  toggleLoop() {
    this.setLoop(!this.loopEnabled);
  }

  // ─── Event Handlers ───────────────────────────────────────────

  onTimeUpdate() {
    if (this.seeking || !this.getDuration()) return;
    
    const current = this.getStreamTime();
    const duration = this.getDuration();
    const progress = Math.min(100, (current / duration) * 100);
    
    document.getElementById('seekProgress').style.width = `${progress}%`;
    document.getElementById('seekThumb').style.left = `${progress}%`;
    document.getElementById('seekInput').value = progress * 10;
    document.getElementById('timeCurrent').textContent = this.formatTime(current);
    
    // Notify subtitle manager with the adjusted stream time
    if (window.subtitleManager) {
      window.subtitleManager.onTimeUpdate(current);
    }
  }

  onLoadedMetadata() {
    const duration = this.getDuration();
    document.getElementById('timeTotal').textContent = this.formatTime(duration);
    this.updateVideoInfo();
    this.updateAudioVisualizer();
    this.updateAudioTracks();
  }

  onEnded() {
    this.isPlaying = false;
    this.playbackStarted = false;
    this.updatePlayButton();
    
    // Stop visualizer animation
    document.getElementById('audioVisualizer').classList.remove('playing');
    
    if (!this.loopEnabled) {
      // Auto-play next in playlist
      if (window.playlistManager) {
        window.playlistManager.playNext();
      }
    }
  }

  onError() {
    const err = this.video.error;
    let message = 'An unknown error occurred during playback';
    
    switch (err ? err.code : 0) {
      case MediaError.MEDIA_ERR_ABORTED:
        message = 'Playback was aborted';
        break;
      case MediaError.MEDIA_ERR_NETWORK:
        message = 'A network error occurred while loading the media';
        break;
      case MediaError.MEDIA_ERR_DECODE:
        message = 'The media file could not be decoded. Try a different format.';
        break;
      case MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
        if (this._isStreaming) {
          message = `Streaming failed: the ${this._streamMode === 'transcode' ? 'transcoded' : 'remuxed'} stream could not be decoded. Check that FFmpeg is installed with the required codecs.`;
        } else if (this.mediaInfo && this.mediaInfo.needsTranscoding) {
          message = 'This format requires FFmpeg transcoding. Make sure FFmpeg is installed (run npm install) or convert the file to MP4.';
        } else {
          message = 'This media format is not supported. Try converting to MP4.';
        }
        break;
    }
    
    console.error('Media error:', err);
    this.showToast(message, 'error');
  }

  onPlay() {
    this.isPlaying = true;
    this.playbackStarted = true;
    this.updatePlayButton();
    
    // Animate audio visualizer when playing
    document.getElementById('audioVisualizer').classList.add('playing');
    
    // Resume audio context if suspended
    if (this._boostCtx && this._boostCtx.state === 'suspended') {
      this._boostCtx.resume();
    }
  }

  onPause() {
    this.isPlaying = false;
    this.updatePlayButton();
    
    // Pause audio visualizer animation
    document.getElementById('audioVisualizer').classList.remove('playing');
  }

  onKeyDown(e) {
    // Handle space for play/pause
    if (e.code === 'Space' && !e.repeat && 
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'SELECT' &&
        document.activeElement?.tagName !== 'TEXTAREA') {
      e.preventDefault();
      this.togglePlay();
    }
  }

  onFullscreenChange() {
    const isFullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement);
    document.body.classList.toggle('fullscreen', isFullscreen);
    
    if (isFullscreen) {
      document.getElementById('controlsBar').classList.add('visible');
    } else {
      document.getElementById('controlsBar').classList.remove('visible');
    }

    this.updateFloatActionBtn();
  }

  // ─── Stream Status Indicator ───────────────────────────────────

  updateStreamStatus() {
    const el = document.getElementById('streamStatus');
    if (!el) return;

    // No media loaded — hide
    if (!this.video.src) {
      el.classList.remove('visible', 'ss-direct', 'ss-remux', 'ss-transcode');
      return;
    }

    if (this._isStreaming && this._streamMode === 'remux') {
      // Remuxing: fast copy, codecs are compatible
      el.className = 'stream-status visible ss-remux';
      document.getElementById('ssLabel').textContent = 'Remuxing';
      document.getElementById('ssRemux').style.display = '';
      document.getElementById('ssDirect').style.display = 'none';
      document.getElementById('ssTranscode').style.display = 'none';
    } else if (this._isStreaming && this._streamMode === 'transcode') {
      // Transcoding: re-encoding, uses CPU
      el.className = 'stream-status visible ss-transcode';
      document.getElementById('ssLabel').textContent = 'Transcoding';
      document.getElementById('ssRemux').style.display = 'none';
      document.getElementById('ssDirect').style.display = 'none';
      document.getElementById('ssTranscode').style.display = '';
    } else {
      // Direct playback
      el.className = 'stream-status visible ss-direct';
      document.getElementById('ssLabel').textContent = 'Direct Playback';
      document.getElementById('ssRemux').style.display = 'none';
      document.getElementById('ssDirect').style.display = '';
      document.getElementById('ssTranscode').style.display = 'none';
    }
  }

  // ─── UI Updates ───────────────────────────────────────────────

  updatePlayButton() {
    const playBtn = document.getElementById('playBtn');
    const playIcon = playBtn.querySelector('.play-icon');
    const pauseIcon = playBtn.querySelector('.pause-icon');
    
    if (this.isPlaying) {
      playIcon.style.display = 'none';
      pauseIcon.style.display = 'block';
    } else {
      playIcon.style.display = 'block';
      pauseIcon.style.display = 'none';
    }
  }

  updateVideoInfo() {
    const infoEl = document.getElementById('videoInfo');
    const resEl = document.getElementById('videoResolution');
    const codecEl = document.getElementById('videoCodec');
    
    if (this.mediaInfo && this.mediaInfo.width && this.mediaInfo.height) {
      resEl.textContent = `${this.mediaInfo.width}×${this.mediaInfo.height}`;
      codecEl.textContent = this.mediaInfo.codec || '';
      infoEl.classList.add('visible');
    } else {
      infoEl.classList.remove('visible');
    }
  }

  updateAudioVisualizer() {
    const visualizer = document.getElementById('audioVisualizer');
    const filenameEl = document.getElementById('avFilename');
    const metaEl = document.getElementById('avMeta');

    // Show visualizer for audio-only files (no video dimensions)
    if (this.mediaInfo && !this.mediaInfo.isVideo) {
      filenameEl.textContent = this.mediaInfo.fileName || 'Unknown file';
      
      // Build meta string with available info
      const parts = [];
      if (this.mediaInfo.audioCodec) parts.push(this.mediaInfo.audioCodec.toUpperCase());
      if (this.mediaInfo.audioSampleRate) parts.push(`${Math.round(this.mediaInfo.audioSampleRate / 1000)}kHz`);
      if (this.mediaInfo.bitrate) parts.push(`${Math.round(this.mediaInfo.bitrate / 1000)}kbps`);
      if (this.mediaInfo.duration) {
        parts.push(this.formatTime(this.mediaInfo.duration));
      }
      metaEl.textContent = parts.length > 0 ? parts.join(' \u00B7 ') : 'Audio';
      
      visualizer.classList.add('visible');
    } else {
      visualizer.classList.remove('visible');
      visualizer.classList.remove('playing');
    }
  }

  updateVolumeIcon(volume) {
    const highIcon = document.querySelector('.volume-high');
    const midIcon = document.querySelector('.volume-mid');
    const lowIcon = document.querySelector('.volume-low');
    const mutedIcon = document.querySelector('.volume-muted');
    
    [highIcon, midIcon, lowIcon, mutedIcon].forEach(el => el.style.display = 'none');
    
    // Use our tracking property instead of this.video.muted (broken with AudioContext)
    if (this._isMuted || volume === 0) {
      mutedIcon.style.display = 'block';
    } else if (volume > 70) {
      highIcon.style.display = 'block';
    } else if (volume > 30) {
      midIcon.style.display = 'block';
    } else {
      lowIcon.style.display = 'block';
    }
  }

  toggleFullscreen() {
    const container = document.getElementById('videoContainer');
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
      if (container.requestFullscreen) {
        container.requestFullscreen();
      } else if (container.webkitRequestFullscreen) {
        container.webkitRequestFullscreen();
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen();
      } else if (document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
      }
    }
  }

  // ─── Audio Tracks ──────────────────────────────────────────────

  /**
   * Format audio track detail string, e.g. "AAC 5.1 @ 48kHz" or "DTS 5.1"
   */
  _formatTrackMeta(track) {
    const parts = [];
    if (track.codec) parts.push(track.codec.toUpperCase());
    if (track.channels) {
      const chLabel = track.channels <= 2 ?
        (track.channels === 1 ? 'Mono' : 'Stereo') :
        `${track.channels}.0`;
      parts.push(chLabel);
    }
    if (track.sampleRate > 48000) {
      parts.push(`${Math.round(track.sampleRate / 1000)}kHz`);
    }
    return parts.join(' · ');
  }

  /**
   * Format language badge: 3-letter uppercase code or '??' if unknown.
   * Maps longer ISO codes to short forms.
   */
  _formatLangCode(language) {
    if (!language) return '??';
    const langMap = {
      'eng': 'ENG', 'jpn': 'JPN', 'spa': 'SPA', 'fre': 'FRE', 'fra': 'FRE',
      'deu': 'DEU', 'ger': 'DEU', 'ita': 'ITA', 'por': 'POR', 'rus': 'RUS',
      'chi': 'CHI', 'zho': 'CHI', 'ara': 'ARA', 'hin': 'HIN', 'tur': 'TUR',
      'kor': 'KOR', 'vie': 'VIE', 'tha': 'THA', 'nld': 'NLD', 'dut': 'NLD',
      'pol': 'POL', 'swe': 'SWE', 'nor': 'NOR', 'dan': 'DAN', 'fin': 'FIN',
      'ell': 'ELL', 'gre': 'ELL', 'ces': 'CES', 'cze': 'CES', 'hun': 'HUN',
      'ron': 'RON', 'rum': 'RON', 'ukr': 'UKR', 'bul': 'BUL', 'srp': 'SRP',
      'hrv': 'HRV', 'cat': 'CAT', 'heb': 'HEB'
    };
    const lower = language.toLowerCase().substring(0, 3);
    return langMap[lower] || lower.toUpperCase();
  }

  /**
   * Update the audio track popup with available tracks.
   * For streaming: uses ffprobe-detected audioStreams (rich metadata).
   * For direct playback: falls back to video.audioTracks (HTML5 API).
   */
  updateAudioTracks() {
    const container = document.getElementById('trackOptions');

    // ── Streaming mode: use ffprobe-detected tracks ──
    if (this._isStreaming && this.audioTracks && this.audioTracks.length > 0) {
      const tracks = this.audioTracks;
      if (tracks.length <= 1) {
        container.innerHTML = '<div class="track-option-disabled">Single audio track</div>';
        return;
      }

      const activeIndex = this.audioTrackIndex || 0;
      let html = '';
      for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i];
        const langCode = this._formatLangCode(t.language);
        const meta = this._formatTrackMeta(t);
        const label = t.title || meta || `Audio ${i + 1}`;
        const isActive = i === activeIndex;
        const isDefault = t.disposition && t.disposition.default;

        html += `
          <button class="track-option${isActive ? ' active' : ''}" data-track="${i}">
            <span class="track-lang">${langCode}</span>
            <span class="track-label">
              ${this.escapeHtml(label)}
              ${meta ? `<span class="track-meta">${this.escapeHtml(meta)}</span>` : ''}
              ${isDefault ? '<span class="track-badge">Default</span>' : ''}
            </span>
            <svg class="track-check" viewBox="0 0 12 12" width="12" height="12">
              <path d="M2 6l3 3 5-5" fill="none" stroke="currentColor" stroke-width="1.5"/>
            </svg>
          </button>`;
      }
      container.innerHTML = html;

      // Wire up click handlers
      container.querySelectorAll('.track-option').forEach(btn => {
        btn.addEventListener('click', () => {
          const index = parseInt(btn.dataset.track);
          this.setAudioTrack(index);
        });
      });
      return;
    }

    // ── Direct playback: use HTML5 audioTracks API ──
    const tracks = this.video.audioTracks;

    if (!tracks || tracks.length <= 1) {
      container.innerHTML = '<div class="track-option-disabled">No additional tracks</div>';
      return;
    }

    let html = '';
    for (let i = 0; i < tracks.length; i++) {
      const track = tracks[i];
      const lang = track.language || track.label || `Track ${i + 1}`;
      const langCode = track.language || '?';
      const label = track.label || `Audio ${i + 1}`;
      const isActive = track.enabled;
      html += `
        <button class="track-option${isActive ? ' active' : ''}" data-track="${i}">
          <span class="track-lang">${langCode.substring(0, 3)}</span>
          <span class="track-label">${this.escapeHtml(label)}</span>
          <svg class="track-check" viewBox="0 0 12 12" width="12" height="12">
            <path d="M2 6l3 3 5-5" fill="none" stroke="currentColor" stroke-width="1.5"/>
          </svg>
        </button>`;
    }
    container.innerHTML = html;

    // Wire up click handlers — delegate to setAudioTrack for both modes
    container.querySelectorAll('.track-option').forEach(btn => {
      btn.addEventListener('click', () => {
        this.setAudioTrack(parseInt(btn.dataset.track));
      });
    });
  }

  /**
   * Switch to a different audio track.
   * In streaming mode: switches the FFmpeg track selection and restarts the stream.
   * In direct playback: uses HTML5 audioTracks API.
   */
  async setAudioTrack(index) {
    if (this._isStreaming) {
      // ── Streaming: switch via FFmpeg track selection ──
      const tracks = this.audioTracks;
      if (!tracks || index < 0 || index >= tracks.length) {
        this.showToast('Invalid audio track', 'error');
        return;
      }

      // Save current playback position to resume from the same point
      const currentTime = this.getStreamTime();

      // Update the stream's audio track selection (kills current stream)
      await window.viper.setAudioTrack(index);
      this.audioTrackIndex = index;

      // Reconnect stream from current position with new audio track
      this._streamOffset = currentTime;
      await window.viper.seekStream(currentTime);

      const url = this.video.src.split('?')[0];
      this.video.src = url + '?t=' + Date.now();
      this.video.load();

      const track = tracks[index];
      const label = track.title || `${track.codec.toUpperCase()} ${track.channels > 2 ? track.channels + '.0' : track.channels === 1 ? 'Mono' : 'Stereo'}`;
      this.showToast(`Audio: ${label}`, 'info');

      // Update popup UI
      const container = document.getElementById('trackOptions');
      container.querySelectorAll('.track-option').forEach(btn => {
        btn.classList.toggle('active', parseInt(btn.dataset.track) === index);
      });

      document.getElementById('trackPopup').classList.remove('visible');
      this.play();

    } else {
      // ── Direct playback: use HTML5 audioTracks API ──
      const tracks = this.video.audioTracks;
      if (!tracks || index < 0 || index >= tracks.length) return;

      for (let i = 0; i < tracks.length; i++) {
        tracks[i].enabled = i === index;
      }

      const container = document.getElementById('trackOptions');
      container.querySelectorAll('.track-option').forEach(btn => {
        btn.classList.toggle('active', parseInt(btn.dataset.track) === index);
      });

      const track = tracks[index];
      const label = track.label || track.language || `Track ${index + 1}`;
      this.showToast(`Audio track: ${label}`, 'info');
      document.getElementById('trackPopup').classList.remove('visible');
      this.play();
    }
  }

  // ─── Zoom ─────────────────────────────────────────────────────

  setZoom(zoomLevel) {
    this.video.style.objectFit = zoomLevel === 'fill' ? 'cover' : 'contain';
    
    if (zoomLevel === 'fit' || zoomLevel === 'fill') {
      this.video.style.transform = 'none';
    } else {
      const scale = parseFloat(zoomLevel);
      if (!isNaN(scale) && scale > 0) {
        this.video.style.transform = `scale(${scale})`;
      }
    }

    // Update active state in zoom popup
    document.querySelectorAll('.zoom-option').forEach(opt => {
      opt.classList.toggle('active', opt.dataset.zoom === zoomLevel);
    });

    this.updateFloatActionBtn();
  }

  // ─── Floating Action Button ────────────────────────────────────

  updateFloatActionBtn() {
    const btn = document.getElementById('floatActionBtn');
    const isFullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement);
    // Check if zoom is not at default "Fit"
    const isZoomed = this.video.style.transform && this.video.style.transform !== 'none';

    if (isFullscreen || isZoomed) {
      // Show compress icon when in fullscreen, fit icon when zoomed
      const compressIcon = btn.querySelector('.fab-compress');
      const fitIcon = btn.querySelector('.fab-fit');
      if (isFullscreen) {
        compressIcon.style.display = 'block';
        fitIcon.style.display = 'none';
        btn.title = 'Exit fullscreen (Esc)';
      } else {
        compressIcon.style.display = 'none';
        fitIcon.style.display = 'block';
        btn.title = 'Fit to window (Zoom: Fit)';
      }
      btn.classList.add('visible');
    } else {
      btn.classList.remove('visible');
    }
  }

  handleFloatAction() {
    const isFullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement);
    if (isFullscreen) {
      // Exit fullscreen first
      this.toggleFullscreen();
      // Will still be shown if zoomed; button updates via onFullscreenChange
    } else {
      // Reset zoom to Fit
      this.setZoom('fit');
    }
  }

  // ─── File URL Normalization ──────────────────────────────────
  
  normalizeFileUrl(filePath) {
    // Normalize backslashes to forward slashes (Windows compatibility)
    let normalized = filePath.replace(/\\/g, '/');
    // Split into path segments and encode each to handle spaces & special chars
    const isUnc = normalized.startsWith('//');
    const segments = normalized.split('/');
    const encoded = segments.map(s => encodeURIComponent(s)).join('/');
    // Build proper file:// URL
    let url;
    if (isUnc) {
      // UNC path: file:////server/share/path (4 slashes = file:// + //server/share)
      url = 'file://' + encoded;
    } else {
      // Local path: file:///C:/path (3 slashes)
      url = 'file:///' + encoded;
      // Restore the drive letter colon (C:%3A -> C:)
      url = url.replace(/^file:\/\/\/([A-Za-z])%3A/, 'file:///$1:');
    }
    return url;
  }

  // ─── Utilities ────────────────────────────────────────────────

  formatTime(seconds) {
    if (!seconds || !isFinite(seconds)) return '00:00:00';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }

  showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    
    setTimeout(() => {
      toast.classList.add('removing');
      setTimeout(() => toast.remove(), 200);
    }, 3000);
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
}

// Initialize player
window.player = new Player();
