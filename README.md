# Viper Player

A modern, professional, high-performance desktop media player built with Electron and FFmpeg.

## Features

### Video Playback
- Open files, drag-and-drop support
- Play, pause, stop, seek with frame-accurate seeking
- Playback speed control (0.25x - 2.0x)
- Loop mode
- Double-click fullscreen
- Hardware-accelerated decoding

### Audio
- Volume slider (0% - 300%)
- Mute toggle
- Software amplification with limiter protection
- Smooth, click-free volume transitions

### Subtitles
- Load external subtitles (SRT, VTT, ASS)
- Toggle subtitles on/off
- Adjustable subtitle size
- Adjustable subtitle position
- Subtitle delay adjustment

### Playlist
- Create and save playlists
- Load and manage playlists
- Drag-and-drop reordering
- Next / Previous / Shuffle / Repeat
- Auto-advance to next item

### Keyboard Shortcuts
| Key | Action |
|-----|--------|
| Space | Play / Pause |
| Left / Right Arrow | Seek -5s / +5s |
| Ctrl+Left / Right | Seek -10s / +10s |
| Up / Down Arrow | Volume +5 / -5 |
| Ctrl+Up / Down | Volume +10 / -10 |
| F | Toggle Fullscreen |
| M | Toggle Mute |
| Esc | Exit Fullscreen |
| Ctrl+O | Open File |
| Ctrl+L | Load Subtitles |
| Ctrl+P | Toggle Playlist |
| Ctrl+H | Toggle Subtitles |
| Ctrl+R | Toggle Loop |
| Ctrl+W | Close File |

### Supported Formats

**Video:** MP4, MKV, AVI, MOV, WEBM, FLV, MPEG

**Audio:** MP3, WAV, FLAC, AAC, OGG, M4A

**Subtitles:** SRT, VTT, ASS

## Tech Stack

- **Desktop Framework:** Electron
- **Frontend:** HTML5, CSS3, JavaScript
- **Media Backend:** FFmpeg integration
- **Architecture:** Modular, scalable, MVC-inspired separation of concerns

## Project Structure

```
viper-player/
├── package.json
├── src/
│   ├── main/                  # Electron main process
│   │   ├── main.js            # Application entry point
│   │   ├── preload.js         # Context bridge (IPC)
│   │   ├── ipc.js             # IPC handlers & subtitle parser
│   │   ├── menu.js            # Application menu
│   │   └── media-engine.js     # FFmpeg integration
│   └── renderer/              # UI layer
│       ├── index.html         # Main HTML
│       ├── css/
│       │   ├── main.css       # Base styles & layout
│       │   ├── titlebar.css   # Custom title bar
│       │   ├── controls.css   # Playback controls
│       │   ├── sidebar.css    # Playlist sidebar
│       │   ├── subtitles.css  # Subtitle overlay
│       │   ├── settings.css   # Settings panel
│       │   └── animations.css # Animations & transitions
│       └── js/
│           ├── player.js      # Core video/audio player
│           ├── controls.js    # Control bindings
│           ├── playlist.js    # Playlist manager
│           ├── subtitles.js   # Subtitle engine
│           ├── keyboard.js    # Keyboard shortcuts
│           ├── titlebar.js    # Title bar & menus
│           ├── settings.js    # Settings persistence
│           └── app.js         # Application controller
├── assets/icons/              # Application icons
└── build/resources/           # Build resources
```

## Getting Started

### Prerequisites

- Node.js 18+
- npm 9+

### Installation

```bash
# Clone the repository
git clone https://github.com/your-username/viper-player.git
cd viper-player

# Install dependencies
npm install

# Run in development mode
npm start

# Run with developer tools
npm run dev
```

### Building for Distribution

```bash
# Build for current platform
npm run build

# Build for specific platform
npm run build:win     # Windows
npm run build:mac     # macOS
npm run build:linux   # Linux

# Package without installer (portable)
npm run pack
```

## Architecture

- **Main Process:** Handles window management, file I/O, FFmpeg integration, and IPC communication
- **Renderer Process:** Pure UI layer with modular JavaScript classes for each component
- **Preload Bridge:** Secure context isolation bridge between main and renderer

## Performance

- Startup time: < 2 seconds
- UI responsiveness: 60 FPS
- Optimized memory usage
- Non-blocking background tasks
- Hardware acceleration support

## License

MIT
