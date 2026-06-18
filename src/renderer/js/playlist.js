/**
 * Viper Player - Playlist Manager
 * Handles playlist creation, saving, reordering, and navigation.
 */
class PlaylistManager {
  constructor(player) {
    this.player = player;
    this.items = [];
    this.currentIndex = -1;
    this.shuffled = false;
    this.shuffleOrder = [];
    this.repeatMode = 'none'; // 'none', 'all', 'one'
    this.dragIndex = null;
    
    this.init();
  }

  init() {
    this.setupEventListeners();
    this.loadPlaylists();
  }

  setupEventListeners() {
    // Playlist clear
    document.getElementById('playlistClearBtn').addEventListener('click', () => {
      this.clear();
    });

    // Playlist save
    document.getElementById('playlistSaveBtn').addEventListener('click', () => {
      this.saveCurrentPlaylist();
    });

    // Playlist load
    document.getElementById('playlistSelect').addEventListener('change', (e) => {
      if (e.target.value) {
        this.loadPlaylist(e.target.value);
      }
    });

    // Add files to playlist (from within the sidebar)
    document.getElementById('sidebarAddFilesBtn').addEventListener('click', async () => {
      const filePaths = await window.viper.openFiles();
      if (filePaths && filePaths.length > 0) {
        this.addItems(filePaths);
        // Auto-play the first item if nothing is currently loaded
        if (this.currentIndex >= 0 && !this.player.video.src) {
          setTimeout(() => this.play(this.currentIndex), 300);
        }
      }
    });

    // Add folder to playlist (from within the sidebar)
    document.getElementById('sidebarAddFolderBtn').addEventListener('click', async () => {
      const filePaths = await window.viper.openFolder();
      if (filePaths && filePaths.length > 0) {
        this.addItems(filePaths);
        // Auto-play the first item if nothing is currently loaded
        if (this.currentIndex >= 0 && !this.player.video.src) {
          setTimeout(() => this.play(this.currentIndex), 300);
        }
      }
    });
  }

  // ─── Item Management ─────────────────────────────────────────

  addItems(filePaths) {
    let added = 0;
    for (const fp of filePaths) {
      // Check for duplicates
      if (this.items.some(item => item.filePath === fp)) continue;
      
      const name = fp.split(/[\\/]/).pop();
      const ext = fp.split('.').pop()?.toLowerCase() || '';
      const isVideo = ['mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'mpeg', 'mpg', 'ts'].includes(ext);
      
      this.items.push({
        filePath: fp,
        name: name,
        isVideo,
        duration: 0
      });
      added++;
    }

    if (added > 0) {
      this.render();
      if (this.currentIndex === -1) {
        this.currentIndex = 0;
      }
      
      window.player.showToast(`Added ${added} file${added > 1 ? 's' : ''} to playlist`, 'success');
    }
  }

  removeItem(index) {
    if (index < 0 || index >= this.items.length) return;
    
    const wasActive = index === this.currentIndex;
    this.items.splice(index, 1);
    
    if (wasActive) {
      if (this.items.length === 0) {
        this.currentIndex = -1;
        this.player.stop();
      } else if (index >= this.items.length) {
        this.currentIndex = this.items.length - 1;
      } else {
        this.currentIndex = index;
      }
    } else if (index < this.currentIndex) {
      this.currentIndex--;
    }
    
    this.render();
  }

  clear() {
    this.items = [];
    this.currentIndex = -1;
    this.shuffleOrder = [];
    this.player.stop();
    this.render();
  }

  // ─── Navigation ──────────────────────────────────────────────

  play(index) {
    if (index < 0 || index >= this.items.length) return;
    
    this.currentIndex = index;
    this.player.loadFile(this.items[index].filePath);
    this.render();
    
    // Auto-play after a short delay
    setTimeout(() => this.player.play(), 200);
  }

  playNext() {
    if (this.items.length === 0) return;

    if (this.repeatMode === 'one') {
      this.play(this.currentIndex);
      return;
    }

    let nextIndex;
    if (this.shuffled) {
      const currentShufflePos = this.shuffleOrder.indexOf(this.currentIndex);
      if (currentShufflePos < this.shuffleOrder.length - 1) {
        nextIndex = this.shuffleOrder[currentShufflePos + 1];
      } else if (this.repeatMode === 'all') {
        // Reshuffle or restart
        this.generateShuffleOrder();
        nextIndex = this.shuffleOrder[0];
      } else {
        return; // Stop at end
      }
    } else {
      nextIndex = this.currentIndex + 1;
      if (nextIndex >= this.items.length) {
        if (this.repeatMode === 'all') {
          nextIndex = 0;
        } else {
          return;
        }
      }
    }

    this.play(nextIndex);
  }

  playPrevious() {
    if (this.items.length === 0) return;
    if (this.repeatMode === 'one') {
      this.play(this.currentIndex);
      return;
    }

    let prevIndex;
    if (this.shuffled) {
      const currentShufflePos = this.shuffleOrder.indexOf(this.currentIndex);
      if (currentShufflePos > 0) {
        prevIndex = this.shuffleOrder[currentShufflePos - 1];
      } else {
        prevIndex = this.shuffleOrder[this.shuffleOrder.length - 1];
      }
    } else {
      prevIndex = this.currentIndex - 1;
      if (prevIndex < 0) {
        prevIndex = this.repeatMode === 'all' ? this.items.length - 1 : 0;
      }
    }

    this.play(prevIndex);
  }

  // ─── Shuffle & Repeat ────────────────────────────────────────

  toggleShuffle() {
    this.shuffled = !this.shuffled;
    if (this.shuffled) {
      this.generateShuffleOrder();
      window.player.showToast('Shuffle enabled', 'info');
    } else {
      this.shuffleOrder = [];
      window.player.showToast('Shuffle disabled', 'info');
    }
  }

  generateShuffleOrder() {
    this.shuffleOrder = Array.from({ length: this.items.length }, (_, i) => i);
    // Fisher-Yates shuffle
    for (let i = this.shuffleOrder.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.shuffleOrder[i], this.shuffleOrder[j]] = [this.shuffleOrder[j], this.shuffleOrder[i]];
    }
    // Ensure current item is first
    const currentPos = this.shuffleOrder.indexOf(this.currentIndex);
    if (currentPos > 0) {
      [this.shuffleOrder[0], this.shuffleOrder[currentPos]] = [this.shuffleOrder[currentPos], this.shuffleOrder[0]];
    }
  }

  cycleRepeatMode() {
    const modes = ['none', 'all', 'one'];
    const currentIdx = modes.indexOf(this.repeatMode);
    this.repeatMode = modes[(currentIdx + 1) % modes.length];
    
    const labels = { none: 'Repeat: Off', all: 'Repeat: All', one: 'Repeat: One' };
    window.player.showToast(labels[this.repeatMode], 'info');
    return this.repeatMode;
  }

  // ─── Reordering ──────────────────────────────────────────────

  moveItem(fromIndex, toIndex) {
    if (fromIndex === toIndex) return;
    const [item] = this.items.splice(fromIndex, 1);
    this.items.splice(toIndex, 0, item);
    
    // Update current index
    if (this.currentIndex === fromIndex) {
      this.currentIndex = toIndex;
    } else {
      if (fromIndex < this.currentIndex && toIndex >= this.currentIndex) {
        this.currentIndex--;
      } else if (fromIndex > this.currentIndex && toIndex <= this.currentIndex) {
        this.currentIndex++;
      }
    }
    
    this.render();
  }

  // ─── Persistence ─────────────────────────────────────────────

  async saveCurrentPlaylist() {
    const name = prompt('Enter playlist name:');
    if (!name || !name.trim()) return;
    
    const success = await window.viper.savePlaylist(name.trim(), this.items);
    if (success) {
      window.player.showToast(`Playlist "${name}" saved`, 'success');
      this.loadPlaylists();
    } else {
      window.player.showToast('Failed to save playlist', 'error');
    }
  }

  async loadPlaylist(name) {
    const items = await window.viper.loadPlaylist(name);
    if (items && items.length > 0) {
      this.items = items;
      this.currentIndex = 0;
      this.render();
      window.player.showToast(`Loaded playlist "${name}" (${items.length} items)`, 'success');
    }
  }

  async loadPlaylists() {
    const names = await window.viper.listPlaylists();
    const select = document.getElementById('playlistSelect');
    const currentValue = select.value;
    
    select.innerHTML = '<option value="">-- Load Playlist --</option>';
    for (const name of names) {
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = name;
      select.appendChild(opt);
    }
    
    if (currentValue && names.includes(currentValue)) {
      select.value = currentValue;
    }
  }

  // ─── Rendering ───────────────────────────────────────────────

  render() {
    const container = document.getElementById('playlistItems');
    const empty = document.getElementById('playlistEmpty');
    
    container.innerHTML = '';
    
    if (this.items.length === 0) {
      empty.style.display = 'flex';
      return;
    }
    
    empty.style.display = 'none';

    this.items.forEach((item, index) => {
      const li = document.createElement('li');
      li.className = `playlist-item${index === this.currentIndex ? ' active' : ''}`;
      li.dataset.index = index;
      li.draggable = true;
      
      const ext = item.filePath.split('.').pop()?.toLowerCase() || '';
      const isVideo = ['mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'mpeg', 'mpg', 'ts'].includes(ext);
      
      li.innerHTML = `
        <div class="playlist-item-drag" data-index="${index}">
          <svg viewBox="0 0 12 12" width="10" height="10"><circle cx="3" cy="3" r="1" fill="currentColor"/><circle cx="9" cy="3" r="1" fill="currentColor"/><circle cx="3" cy="6" r="1" fill="currentColor"/><circle cx="9" cy="6" r="1" fill="currentColor"/><circle cx="3" cy="9" r="1" fill="currentColor"/><circle cx="9" cy="9" r="1" fill="currentColor"/></svg>
        </div>
        <div class="playlist-item-icon">
          ${isVideo ? '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M2 3v10l12-5L2 3z" fill="currentColor"/></svg>' 
                     : '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M6 2H3a1 1 0 00-1 1v10a1 1 0 001 1h10a1 1 0 001-1V3a1 1 0 00-1-1H6z" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>'}
        </div>
        <div class="playlist-item-info">
          <div class="playlist-item-name">${this.escapeHtml(item.name)}</div>
          <div class="playlist-item-meta">${isVideo ? 'Video' : 'Audio'} · ${item.filePath.split(/[\\/]/).slice(-2, -1)[0] || ''}</div>
        </div>
        <button class="playlist-item-remove" data-index="${index}" title="Remove from playlist">
          <svg viewBox="0 0 12 12" width="10" height="10"><line x1="2" y1="2" x2="10" y2="10" stroke="currentColor" stroke-width="1.5"/><line x1="10" y1="2" x2="2" y2="10" stroke="currentColor" stroke-width="1.5"/></svg>
        </button>
      `;
      
      // Click to play
      li.addEventListener('click', (e) => {
        if (e.target.closest('.playlist-item-remove') || e.target.closest('.playlist-item-drag')) return;
        this.play(index);
      });
      
      // Remove button
      li.querySelector('.playlist-item-remove').addEventListener('click', (e) => {
        e.stopPropagation();
        this.removeItem(index);
      });
      
      // Drag and drop
      li.addEventListener('dragstart', (e) => {
        this.dragIndex = index;
        li.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
      });
      
      li.addEventListener('dragend', () => {
        li.classList.remove('dragging');
        document.querySelectorAll('.playlist-item').forEach(el => el.classList.remove('drag-over'));
      });
      
      li.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        document.querySelectorAll('.playlist-item').forEach(el => el.classList.remove('drag-over'));
        li.classList.add('drag-over');
      });
      
      li.addEventListener('dragleave', () => {
        li.classList.remove('drag-over');
      });
      
      li.addEventListener('drop', (e) => {
        e.preventDefault();
        li.classList.remove('drag-over');
        if (this.dragIndex !== null && this.dragIndex !== index) {
          this.moveItem(this.dragIndex, index);
        }
        this.dragIndex = null;
      });
      
      container.appendChild(li);
    });
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
}

// Initialize playlist manager
window.playlistManager = new PlaylistManager(window.player);
