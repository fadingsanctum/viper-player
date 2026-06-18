const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn, execFile } = require('child_process');

class MediaEngine {
  constructor() {
    this.ffmpegPath = null;
    this.ffprobePath = null;
    this.currentFile = null;
    this.currentInfo = null;
    this.transcodeProcess = null;
    this.tempFiles = [];
    this.initialized = false;
    this._initPromise = null;
    // Streaming server
    this._streamServer = null;
    this._streamPort = 0;
    this._streamProcess = null;
    this._streamFile = null;
    this._streamSeek = 0;
    this._streamResolve = null;
    this._streamResponse = null;
    this._streamAudioTrack = 0;
    // Chromium-compatible video codecs (can be remuxed directly)
    // Note: HEVC/h265 has partial support depending on platform — remux is safe
    // and Chrome picks it up when the decoder is available.
    this._compatVideoCodecs = new Set(['h264', 'vp8', 'vp9', 'av1', 'hevc', 'h265']);
    // Chromium-compatible pixel formats (8-bit planar YUV and variants)
    // Note: 10-bit+ pixel formats (yuv420p10le, p010, etc.) are NOT supported by
    // Chromium's built-in FFmpeg decoder for h264 and must be transcoded.
    // Do NOT add 10-bit formats here.
    this._compatPixelFormats = new Set([
      'yuv420p', 'yuvj420p', 'yuv422p', 'yuvj422p',
      'yuv444p', 'yuvj444p', 'nv12', 'nv21',
      'nv16', 'yuv440p', 'yuv411p', 'yuv410p'
    ]);
    // Chromium-compatible audio codecs (can be remuxed directly to MP4)
    // Note: AC3, EAC3, DTS are NOT supported by Chrome in MP4 — these must be transcoded.
    this._compatAudioCodecs = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac']);
    // Start async initialization and store the promise (catch to never reject)
    this._initPromise = this.init().catch(() => {});
  }

  async init() {
    // Phase 1: locate ffmpeg
    try {
      const ffmpegStatic = require('ffmpeg-static');
      if (ffmpegStatic) {
        this.ffmpegPath = ffmpegStatic.path || ffmpegStatic;
      }
    } catch (e) {
      console.warn('ffmpeg-static not installed, trying system ffmpeg...');
      this.ffmpegPath = 'ffmpeg';
    }

    // Phase 2: locate ffprobe
    this.ffprobePath = await this._resolveFfprobePath();

    // Phase 3: verify ffmpeg works
    try {
      await this.runCommand(this.ffmpegPath, ['-version']);
      this.initialized = true;
    } catch (e) {
      console.error('FFmpeg not available:', e.message);
    }
  }

  /**
   * Wait for initialization to complete before using the engine.
   * Methods that need FFmpeg should await this first.
   */
  async _waitForInit() {
    if (this._initPromise) {
      await this._initPromise;
    }
  }

  async _resolveFfprobePath() {
    // 1. Try ffprobe-static package (best option)
    try {
      const ffprobeStatic = require('ffprobe-static');
      if (ffprobeStatic && ffprobeStatic.path) {
        if (fs.existsSync(ffprobeStatic.path)) return ffprobeStatic.path;
      }
    } catch (e) { /* not installed */ }

    // 2. Try ffmpeg-ffprobe-static (alternative package)
    try {
      const ffmpegFfprobe = require('ffmpeg-ffprobe-static');
      if (ffmpegFfprobe) {
        const p = ffmpegFfprobe.path || ffmpegFfprobe;
        if (typeof p === 'string' && fs.existsSync(p)) return p;
      }
    } catch (e) { /* not installed */ }

    // 3. Try alongside ffmpeg-static binary
    if (this.ffmpegPath && this.ffmpegPath !== 'ffmpeg') {
      const dir = path.dirname(this.ffmpegPath);
      const base = path.basename(this.ffmpegPath);
      // Common names: ffprobe.exe, ffprobe (Unix)
      for (const name of ['ffprobe.exe', 'ffprobe']) {
        const candidate = path.join(dir, name);
        if (candidate !== this.ffmpegPath && fs.existsSync(candidate)) {
          return candidate;
        }
      }
      // Try replacing 'ffmpeg' in the filename with 'ffprobe'
      const alt = base.replace('ffmpeg', 'ffprobe');
      if (alt !== base) {
        const candidate = path.join(dir, alt);
        if (fs.existsSync(candidate)) return candidate;
      }
    }

    // 4. Fall back to system PATH
    return 'ffprobe';
  }

  runCommand(cmd, args) {
    return new Promise((resolve, reject) => {
      const proc = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      
      proc.stdout.on('data', (data) => { stdout += data.toString(); });
      proc.stderr.on('data', (data) => { stderr += data.toString(); });
      
      proc.on('close', (code) => {
        if (code === 0) resolve(stdout);
        else reject(new Error(stderr || `Process exited with code ${code}`));
      });
      proc.on('error', reject);
      
      // Longer timeout for ffprobe probing (30s); ffmpeg -version is quick
    const timeoutMs = args.includes('-version') ? 15000 : 30000;
    setTimeout(() => {
      proc.kill();
      reject(new Error('Command timed out'));
    }, timeoutMs);
  });
  }

  isFormatSupported(filePath) {
    const ext = path.extname(filePath).toLowerCase().slice(1);
    // Chromium natively supports these formats
    const nativeFormats = new Set(['mp4', 'webm', 'ogg', 'ogv', 'mov', 'mp3', 'wav', 'aac', 'm4a', 'flac']);
    return nativeFormats.has(ext);
  }

  async getFileInfo(filePath) {
    // Wait for initialization before probing
    await this._waitForInit();

    if (!fs.existsSync(filePath)) {
      return { error: 'File not found', filePath };
    }

    const stats = fs.statSync(filePath);
    const ext = path.extname(filePath).toLowerCase().slice(1);
    const isVideo = ['mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'mpeg', 'mpg', 'ogv', 'ts'].includes(ext);
    
    const info = {
      filePath,
      fileName: path.basename(filePath),
      ext,
      size: stats.size,
      isVideo,
      isAudio: !isVideo,
      needsTranscoding: !this.isFormatSupported(filePath),
      duration: 0,
      width: 0,
      height: 0,
      codec: '',
      bitrate: 0
    };

    // Try to get detailed info via ffprobe
    if (this.initialized && this.ffprobePath) {
      try {
        const probeData = await this.probeFile(filePath);
        Object.assign(info, probeData);
      } catch (e) {
        console.warn('Failed to probe file:', e.message);
      }
    }

    this.currentFile = filePath;
    this.currentInfo = info;
    return info;
  }

  async probeFile(filePath) {
    // Try ffprobe first (handles both file paths and system commands via PATH)
    if (this.ffprobePath) {
      try {
        return await this.probeWithFfprobe(filePath);
      } catch (e) {
        console.warn('ffprobe probe failed, falling back to ffmpeg:', e.message);
      }
    }
    // Fall back to parsing ffmpeg -i output
    return await this.probeWithFfmpeg(filePath);
  }

  probeWithFfprobe(filePath) {
    return new Promise((resolve, reject) => {
      const args = [
        '-v', 'quiet',
        '-print_format', 'json',
        '-show_format',
        '-show_streams',
        filePath
      ];

      const proc = spawn(this.ffprobePath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';

      proc.stdout.on('data', (data) => { stdout += data.toString(); });
      proc.stderr.on('data', (data) => { stderr += data.toString(); });

      proc.on('close', (code) => {
        if (code !== 0) {
          reject(new Error(stderr || `ffprobe exited with code ${code}`));
          return;
        }
        try {
          const parsed = this.parseFfprobeOutput(stdout);
          resolve(parsed);
        } catch (e) {
          reject(e);
        }
      });
      proc.on('error', reject);
    });
  }

  probeWithFfmpeg(filePath) {
    return new Promise((resolve, reject) => {
      const args = ['-i', filePath];
      const proc = spawn(this.ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';

      proc.stdout.on('data', (data) => { stdout += data.toString(); });
      proc.stderr.on('data', (data) => { stderr += data.toString(); });

      proc.on('close', (code) => {
        // ffmpeg -i outputs info to stderr and exits with code 1 (no output file specified)
        // This is expected behavior
        const output = stderr || stdout;
        try {
          const parsed = this.parseFfmpegOutput(output);
          resolve(parsed);
        } catch (e) {
          reject(new Error(`Failed to parse ffmpeg output: ${e.message}`));
        }
      });
      proc.on('error', reject);
    });
  }

  parseFfprobeOutput(stdout) {
    const data = JSON.parse(stdout);
    const result = {
      duration: parseFloat(data.format?.duration || 0),
      bitrate: parseInt(data.format?.bit_rate || 0),
      streams: []
    };

    // Find video stream
    const videoStream = data.streams?.find(s => s.codec_type === 'video');
    if (videoStream) {
      result.width = videoStream.width || 0;
      result.height = videoStream.height || 0;
      result.codec = videoStream.codec_name || '';
      result.pixFmt = videoStream.pix_fmt || '';
      result.fps = evalFps(videoStream.r_frame_rate);
    }

    // Collect ALL audio streams with full details
    const audioStreams = [];
    const audioStreamList = data.streams?.filter(s => s.codec_type === 'audio') || [];
    for (const st of audioStreamList) {
      const track = {
        index: audioStreams.length,
        streamIndex: st.index,
        codec: st.codec_name || '',
        channels: st.channels || 0,
        channelLayout: st.channel_layout || '',
        sampleRate: parseInt(st.sample_rate || 0),
        language: st.tags?.language || '',
        title: st.tags?.title || '',
        disposition: {
          default: !!(st.disposition?.default),
          original: !!(st.disposition?.original),
          forced: !!(st.disposition?.forced)
        }
      };
      audioStreams.push(track);
    }
    result.audioStreams = audioStreams;

    // Collect subtitle streams
    const subtitleStreams = [];
    const subtitleStreamList = data.streams?.filter(s => s.codec_type === 'subtitle') || [];
    for (const st of subtitleStreamList) {
      const track = {
        index: subtitleStreams.length,
        streamIndex: st.index,
        codec: st.codec_name || '',
        language: st.tags?.language || '',
        title: st.tags?.title || '',
        disposition: {
          default: !!(st.disposition?.default),
          forced: !!(st.disposition?.forced)
        }
      };
      subtitleStreams.push(track);
    }
    result.subtitleStreams = subtitleStreams;

    // First audio stream info (backward compat)
    const firstAudio = audioStreams[0];
    if (firstAudio) {
      result.audioCodec = firstAudio.codec;
      result.audioChannels = firstAudio.channels;
      result.audioSampleRate = firstAudio.sampleRate;
    }

    return result;
  }

  parseFfmpegOutput(output) {
    const result = {
      duration: 0,
      bitrate: 0,
      width: 0,
      height: 0,
      codec: '',
      pixFmt: '',
      fps: 0,
      audioCodec: '',
      audioChannels: 0,
      audioSampleRate: 0,
      subtitleStreams: []
    };

    // Parse duration: "Duration: 01:23:45.67, start: ..."
    const durationMatch = output.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2})\.?(\d*)/);
    if (durationMatch) {
      const hours = parseInt(durationMatch[1]);
      const minutes = parseInt(durationMatch[2]);
      const seconds = parseInt(durationMatch[3]);
      const centiseconds = durationMatch[4] ? parseInt(durationMatch[4].padEnd(2, '0')) / 100 : 0;
      result.duration = hours * 3600 + minutes * 60 + seconds + centiseconds;
    }

    // Parse bitrate: "bitrate: 1234 kb/s"
    const bitrateMatch = output.match(/bitrate:\s*(\d+)\s*kb\/s/);
    if (bitrateMatch) {
      result.bitrate = parseInt(bitrateMatch[1]) * 1000;
    }

    // Parse video stream: "Stream #0:0: Video: h264 (High), ..."
    const videoStreamMatch = output.match(/Stream\s+#\d+:\d+\s*:\s*Video:\s*([^\s,]+)/);
    if (videoStreamMatch) {
      result.codec = videoStreamMatch[1];
    }

    // Parse pixel format: "yuv420p, ..." or "yuv420p10le, ..." after "Video:" line
    // Format in ffmpeg output: "Stream #0:0: Video: h264 (High), yuv420p, 1920x1080..."
    // or on a subsequent line: "Stream #0:0: Video: h264, yuv420p(progressive)..."
    // After codec info, pixel format appears before resolution
    const pixFmtMatch = output.match(/Video:.*?,\s*([a-z0-9]+p\d*le?|yuvj?[0-9]+p|nv\d{2}|gbrap?\w*)\s*(?:\(|\d{3,4}x|,)/i);
    if (pixFmtMatch) {
      result.pixFmt = pixFmtMatch[1].toLowerCase();
    }

    // Parse resolution: "1920x1080" or "1280x720 [SAR ...]"
    const resolutionMatch = output.match(/Video:.*?(\d{3,4})x(\d{3,4})/);
    if (resolutionMatch) {
      result.width = parseInt(resolutionMatch[1]);
      result.height = parseInt(resolutionMatch[2]);
    }

    // Parse FPS: "23.98 fps" or "23.98 tbr"
    const fpsMatch = output.match(/(\d+\.?\d*)\s*fps/);
    if (fpsMatch) {
      result.fps = parseFloat(fpsMatch[1]);
    }

    // Parse audio stream: "Stream #0:1(eng): Audio: aac ..."
    const audioStreamMatch = output.match(/Stream\s+#\d+:\d+\s*.*?Audio:\s*([^\s,]+)/);
    if (audioStreamMatch) {
      result.audioCodec = audioStreamMatch[1];
    }

    // Parse sample rate: "48000 Hz"
    const sampleRateMatch = output.match(/Audio:.*?(\d+)\s*Hz/);
    if (sampleRateMatch) {
      result.audioSampleRate = parseInt(sampleRateMatch[1]);
    }

    // Parse channels: "stereo", "mono", "5.1(side)", "7.1"
    const channelsMatch = output.match(/Audio:.*?,\s*(\d+)\s*channels?/);
    if (channelsMatch) {
      result.audioChannels = parseInt(channelsMatch[1]);
    } else if (output.includes('stereo')) {
      result.audioChannels = 2;
    } else if (output.includes('mono')) {
      result.audioChannels = 1;
    } else if (output.includes('5.1')) {
      result.audioChannels = 6;
    } else if (output.includes('7.1')) {
      result.audioChannels = 8;
    }

    return result;
  }

  async extractSubtitles(filePath, trackIndex) {
    await this._waitForInit();
    if (!this.initialized) {
      throw new Error('FFmpeg not available');
    }

    return new Promise((resolve, reject) => {
      // Map 0:s:trackIndex extracts the specific subtitle track
      // We convert it to WebVTT for easiest parsing/display in the browser
      const args = [
        '-i', filePath,
        '-map', `0:s:${trackIndex}`,
        '-c:s', 'webvtt',
        '-f', 'webvtt',
        'pipe:1'
      ];

      const proc = spawn(this.ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';

      proc.stdout.on('data', (data) => { stdout += data.toString(); });
      proc.stderr.on('data', (data) => { stderr += data.toString(); });

      proc.on('close', (code) => {
        if (code === 0 && stdout.trim()) {
          resolve(stdout);
        } else {
          reject(new Error(stderr || `Failed to extract subtitles (code ${code})`));
        }
      });

      proc.on('error', reject);
    });
  }

  async transcodeFile(filePath, onProgress, { timeoutMs = 300000 } = {}) {
    await this._waitForInit();
    if (!this.initialized) {
      return { error: 'FFmpeg not available', filePath };
    }

    const ext = path.extname(filePath).toLowerCase().slice(1);
    
    // If already supported, no transcoding needed
    if (this.isFormatSupported(filePath)) {
      return { filePath, transcoded: false };
    }

    // Try libx264 first, fall back to mpeg4 if unavailable
    const encoders = ['libx264', 'mpeg4'];
    let lastEncoderError = '';

    for (const encoder of encoders) {
      if (encoder === 'mpeg4' && lastEncoderError !== 'libx264') {
        // Only try mpeg4 if libx264 failed with encoder error
        continue;
      }
      try {
        return await this._runTranscode(filePath, encoder, onProgress, timeoutMs);
      } catch (err) {
        const msg = err.message || '';
        if (msg.includes('timed out')) {
          // Timeout is not an encoder issue — don't retry
          throw err;
        }
        if (msg.includes('Unknown encoder') || msg.includes('encoder not available')) {
          lastEncoderError = encoder;
          continue; // Try next encoder
        }
        // Other error — give up
        throw err;
      }
    }

    throw new Error('No video encoder available in this FFmpeg build. Try mpeg4 or convert manually.');
  }

  async _runTranscode(filePath, encoder, onProgress, timeoutMs) {
    const tempDir = path.join(require('os').tmpdir(), 'viper-player');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }
    const tempFile = path.join(tempDir, `viper_${Date.now()}_${path.basename(filePath, path.extname(filePath))}.mp4`);

    // Estimate duration from media info for progress tracking
    const knownDuration = this.currentInfo && this.currentInfo.duration > 0 ? this.currentInfo.duration : 0;
    let lastProgressTime = Date.now();

    return new Promise((resolve, reject) => {
      // Build ffmpeg args based on encoder
      const args = [
        '-i', filePath,
        '-c:v', encoder,
        '-preset', encoder === 'libx264' ? 'veryfast' : '0',
        encoder === 'libx264' ? '-crf' : '-q:v',
        encoder === 'libx264' ? '23' : '5',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-movflags', '+faststart',
        '-y',
        tempFile
      ];

      const proc = spawn(this.ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      this.transcodeProcess = proc;
      
      let stderr = '';
      proc.stderr.on('data', (data) => {
        stderr += data.toString();
        if (onProgress) {
          const timeMatch = data.toString().match(/time=(\d{2}):(\d{2}):(\d{2})/);
          if (timeMatch) {
            const currentTime = parseInt(timeMatch[1]) * 3600 +
                               parseInt(timeMatch[2]) * 60 +
                               parseInt(timeMatch[3]);
            if (knownDuration > 0) {
              const progress = Math.min(99, (currentTime / knownDuration) * 100);
              onProgress(progress);
            } else {
              const now = Date.now();
              if (now - lastProgressTime > 5000) {
                lastProgressTime = now;
                onProgress(-1);
              }
            }
          }
        }
      });

      const timeoutId = setTimeout(() => {
        if (this.transcodeProcess === proc) {
          proc.kill();
          this.transcodeProcess = null;
          reject(new Error('Transcoding timed out'));
        }
      }, timeoutMs);

      proc.on('close', (code) => {
        clearTimeout(timeoutId);
        this.transcodeProcess = null;
        if (code === 0) {
          this.tempFiles.push(tempFile);
          resolve({ filePath: tempFile, transcoded: true, originalPath: filePath });
        } else {
          const errMsg = stderr.slice(-400);
          try { if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile); } catch (e) {}
          if (errMsg.includes('Unknown encoder')) {
            reject(new Error(`Video encoder not available (${encoder}): ${errMsg}`));
          } else {
            reject(new Error(`Transcoding failed: ${errMsg}`));
          }
        }
      });

      proc.on('error', (err) => {
        clearTimeout(timeoutId);
        this.transcodeProcess = null;
        reject(err);
      });
    });
  }

  cancelTranscoding() {
    if (this.transcodeProcess) {
      this.transcodeProcess.kill();
      this.transcodeProcess = null;
    }
  }

  // ─── Streaming Engine ──────────────────────────────────────────

  /**
   * Start (or restart after seek) the local HTTP stream for a file.
   * Returns { streamUrl, streamMode } or { error }.
   * streamMode is 'remux', 'transcode', or null.
   */
  async startStream(filePath, seekTo = 0, audioTrack = 0) {
    await this._waitForInit();
    if (!this.initialized) {
      return { error: 'FFmpeg not available' };
    }
    if (!fs.existsSync(filePath)) {
      return { error: 'File not found' };
    }

    this._streamFile = filePath;
    this._streamSeek = seekTo;
    this._streamAudioTrack = audioTrack;

    // Determine stream mode so renderer can show the status
    const info = this.currentInfo || {};
    const mode = this._determineStreamMode(info);
    const streamMode = mode.remuxVideo && mode.remuxAudio ? 'remux' : 'transcode';

    // Start the HTTP server on first call
    if (!this._streamServer) {
      await this._startStreamServer();
    }

    return {
      streamUrl: `http://127.0.0.1:${this._streamPort}/stream`,
      streamMode
    };
  }

  /**
   * Seek the current stream to a new position (seconds).
   */
  seekStream(position) {
    if (!this._streamFile) return;
    this._streamSeek = Math.max(0, position);
    this._killStreamProcess();
  }

  /**
   * Set the active audio track by index (0-based among audio streams).
   * Kills the current stream so it restarts with the new track on next request.
   */
  setAudioTrack(index) {
    if (!this.currentInfo || !this.currentInfo.audioStreams) return;
    if (index < 0 || index >= this.currentInfo.audioStreams.length) return;
    this._streamAudioTrack = index;
    this._killStreamProcess();
  }

  /**
   * Get the list of available audio tracks with details.
   */
  getAudioTracks() {
    if (this.currentInfo && this.currentInfo.audioStreams) {
      return this.currentInfo.audioStreams;
    }
    return [];
  }

  /**
   * Stop the current stream and clean up.
   */
  stopStream() {
    this._killStreamProcess();
    this._streamFile = null;
    this._streamSeek = 0;
    this._streamAudioTrack = 0;
  }

  /**
   * Get the streaming URL for the current file, or null if not streaming.
   */
  getStreamUrl() {
    if (this._streamServer && this._streamFile) {
      return `http://127.0.0.1:${this._streamPort}/stream`;
    }
    return null;
  }

  /**
   * Determine whether to remux (fast, copy codecs) or transcode (re-encode)
   * based on the probed media info.
   */
  _getSelectedAudioCodec(info) {
    // Use the selected audio track's codec when known
    const audioStreams = info.audioStreams;
    if (audioStreams && audioStreams.length > 0) {
      const idx = this._streamAudioTrack;
      const track = audioStreams[idx];
      if (track && track.codec) return track.codec.toLowerCase();
    }
    // Fall back to the first audio codec
    return (info.audioCodec || '').toLowerCase();
  }

  _determineStreamMode(info) {
    const vCodec = (info.codec || '').toLowerCase();
    const aCodec = this._getSelectedAudioCodec(info);
    const vPixFmt = (info.pixFmt || '').toLowerCase();

    // Check codec compatibility
    let remuxVideo = this._compatVideoCodecs.has(vCodec);
    let remuxAudio = this._compatAudioCodecs.has(aCodec);

    // Even if the codec is compatible, Chromium may not support the pixel format.
    // For example, h264 with yuv420p10le (10-bit) is not decodable by Chromium.
    // If we know the pixel format and it's unsupported, force video transcoding.
    if (remuxVideo && vPixFmt && !this._compatPixelFormats.has(vPixFmt)) {
      console.log(`Pixel format "${vPixFmt}" not supported by Chromium — forcing video transcoding`);
      remuxVideo = false;
    }

    return { remuxVideo, remuxAudio };
  }

  /**
   * Start the local HTTP server that serves ffmpeg streams.
   */
  _startStreamServer() {
    return new Promise((resolve) => {
      const server = http.createServer((req, res) => this._handleStreamRequest(req, res));
      server.listen(0, '127.0.0.1', () => {
        this._streamServer = server;
        this._streamPort = server.address().port;
        resolve();
      });
      server.on('error', (err) => {
        console.error('Stream server error:', err);
        this._streamServer = null;
      });
    });
  }

  /**
   * Handle an incoming stream request from the <video> element.
   */
  _handleStreamRequest(req, res) {
    // Kill any previous streaming process (e.g. after a seek)
    this._killStreamProcess();

    const filePath = this._streamFile;
    if (!filePath) {
      res.writeHead(404);
      res.end('No stream active');
      return;
    }

    const seekTo = this._streamSeek;
    const info = this.currentInfo || {};
    const mode = this._determineStreamMode(info);

    // Set up response headers for fragmented MP4
    res.writeHead(200, {
      'Content-Type': 'video/mp4',
      'Cache-Control': 'no-cache',
      'Connection': 'close',
      'Access-Control-Allow-Origin': '*'
    });

    this._streamResponse = res;

    // Buffer for stderr so we can log errors if ffmpeg fails
    let ffmpegStderr = '';

    // Build ffmpeg arguments
    const args = [];

    // Seek strategy depends on codec mode:
    //
    // Transcode mode (-c:v libx264):
    //   Two-stage seek: fast seek (before -i) to a keyframe 2s before target,
    //   then decode forward (-ss after -i) to the exact position.
    //   ffmpeg re-encodes from the exact position, producing clean frames.
    //
    // Remux mode (-c:v copy):
    //   Single keyframe seek (-ss before -i) ONLY.
    //   With copy mode, -ss after -i skips packets by timestamp, but the first
    //   retained video packet may be a P/B-frame (not a keyframe). Chrome cannot
    //   decode this, causing 2-4s of frozen video while audio plays — exactly
    //   the bug described for MKV files (H.264 remux + AC3/DTS transcode).
    if (seekTo > 0) {
      if (!mode.remuxVideo) {
        // Transcode mode: frame-accurate two-stage seek
        const fastSeek = Math.max(0, seekTo - 2);
        const accurateSeek = seekTo - fastSeek;
        args.push('-ss', String(fastSeek));
        args.push('-i', filePath);
        if (accurateSeek > 0) {
          args.push('-ss', String(accurateSeek));
        }
      } else {
        // Remux mode: keyframe-accurate seek only (no second -ss)
        // This guarantees the first output video frame is a decodable keyframe.
        args.push('-ss', String(seekTo));
        args.push('-i', filePath);
      }
    } else {
      args.push('-i', filePath);
    }

    // Explicit stream mapping for accurate track selection.
    // Map: first video stream + selected audio track + any subtitles.
    args.push('-map', '0:v:0');

    // Only map audio if the file has audio streams (guard against no-audio edge case)
    if (info.audioStreams && info.audioStreams.length > 0) {
      args.push('-map', `0:a:${this._streamAudioTrack}`);
    }

    // Subtitle handling: skip embedding subtitles in the MP4 stream.
    // Image-based subtitles (PGS, VOBSUB, DVB_SUB) from BluRay remuxes
    // cannot be embedded in fragmented MP4 — trying to map them causes
    // ffmpeg to fail with "incorrect codec parameters". Text-based subtitles
    // (SRT, ASS) could be converted to mov_text, but this adds complexity.
    // External subtitle loading (SRT/VTT/ASS) is handled separately by the
    // subtitle manager in the renderer.
    args.push('-sn');

    // Remux or transcode video
    if (mode.remuxVideo) {
      args.push('-c:v', 'copy');
    } else {
      // ultrafast preset for minimal seek-to-play delay; short GOP (30 frames)
      // so the browser can start playback from the first fragment after seek.
      args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23',
        '-g', '30', '-keyint_min', '30');
    }

    // Remux or transcode audio for the selected track
    if (mode.remuxAudio) {
      args.push('-c:a', 'copy');
      // AAC from certain containers (TS, M2TS, etc.) is stored in LATM/LOAS format
      // and needs the aac_adtstoasc bitstream filter when muxing to MP4.
      // Without this, ffmpeg fails with "Malformed AAC bitstream detected".
      const aCodec = this._getSelectedAudioCodec(info);
      if (aCodec === 'aac' || aCodec === 'aac_latm') {
        args.push('-bsf:a', 'aac_adtstoasc');
      }
    } else {
      args.push('-c:a', 'aac', '-b:a', '128k');
    }

    // Always output closed GOP for streaming: each GOP starts with a keyframe,
    // so the browser can decode from any fragment boundary without referencing
    // earlier frames. This is critical for fast reconnect after seek.
    if (!mode.remuxVideo) {
      args.push('-flags', '+cgop');
    }

    // Fragmented MP4 output for streaming.
    // Note: do NOT use 'faststart' with pipe output — it conflicts with
    // fragmented MP4 and can produce a bogus moov duration (e.g. 11s).
    args.push('-f', 'mp4', '-movflags', 'frag_keyframe+empty_moov');
    args.push('pipe:1');

    console.log(`Stream: ffmpeg ${args.join(' ')}`);

    const proc = spawn(this.ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    this._streamProcess = proc;

    // Pipe ffmpeg stdout to the HTTP response
    proc.stdout.pipe(res);

    // Buffer stderr for error diagnostics
    proc.stderr.on('data', (data) => {
      ffmpegStderr += data.toString();
      // Only log actual errors (lines containing 'error' or 'Error')
      const text = data.toString();
      if (text.toLowerCase().includes('error') || text.toLowerCase().includes('warning')) {
        console.warn('[ffmpeg-stream]', text.trim());
      }
    });

    // Handle ffmpeg exit
    proc.on('close', (code) => {
      if (this._streamProcess === proc) {
        this._streamProcess = null;
      }
      if (code !== 0) {
        // Extract a useful error message from stderr (last meaningful line)
        const lines = ffmpegStderr.trim().split(/\r?\n/);
        const errorLine = lines.filter(l => l.toLowerCase().includes('error')).pop()
          || lines.filter(l => l.length > 10).pop()
          || `ffmpeg exited with code ${code}`;
        console.error(`[ffmpeg-stream] Failed (code ${code}): ${errorLine}`);
      }
      // Don't end the response if it's already ended (e.g. client disconnected)
      try { res.end(); } catch (e) {}
    });

    proc.on('error', (err) => {
      console.error('Stream ffmpeg error:', err.message);
      this._streamProcess = null;
      try { res.end(); } catch (e) {}
    });

    // Handle client disconnection — only kill if this is still the active process
    req._streamProc = proc;
    req.on('close', () => {
      if (this._streamProcess === req._streamProc) {
        this._killStreamProcess();
      }
    });
  }

  _killStreamProcess() {
    if (this._streamProcess) {
      this._streamProcess.kill();
      this._streamProcess = null;
    }
  }

  getCurrentInfo() {
    return this.currentInfo;
  }

  destroy() {
    this.stopStream();
    if (this.transcodeProcess) {
      this.transcodeProcess.kill();
      this.transcodeProcess = null;
    }
    // Clean up temp files
    for (const tempFile of this.tempFiles) {
      try {
        if (fs.existsSync(tempFile)) {
          fs.unlinkSync(tempFile);
        }
      } catch (e) {
        // Ignore cleanup errors
      }
    }
    this.tempFiles = [];
    // Close stream server
    if (this._streamServer) {
      try { this._streamServer.close(); } catch (e) {}
      this._streamServer = null;
    }
  }
}

function evalFps(fpsString) {
  if (!fpsString) return 0;
  const parts = fpsString.split('/');
  if (parts.length === 2) {
    const num = parseInt(parts[0]);
    const den = parseInt(parts[1]);
    return den !== 0 ? Math.round((num / den) * 100) / 100 : 0;
  }
  return parseFloat(fpsString) || 0;
}

module.exports = { MediaEngine };
