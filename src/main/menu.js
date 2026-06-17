const { Menu, dialog, app } = require('electron');

function createMenu(mainWindow) {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Open File...',
          accelerator: 'CmdOrCtrl+O',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu-action', 'open-file');
            }
          }
        },
        {
          label: 'Open Files...',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu-action', 'open-files');
            }
          }
        },
        {
          label: 'Open Folder...',
          accelerator: 'CmdOrCtrl+F',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu-action', 'open-folder');
            }
          }
        },
        { type: 'separator' },
        {
          label: 'Load Subtitles...',
          accelerator: 'CmdOrCtrl+L',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu-action', 'load-subtitles');
            }
          }
        },
        { type: 'separator' },
        {
          label: 'Close File',
          accelerator: 'CmdOrCtrl+W',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu-action', 'close-file');
            }
          }
        },
        { type: 'separator' },
        {
          label: 'Exit',
          accelerator: process.platform === 'darwin' ? 'Cmd+Q' : 'Alt+F4',
          click: () => app.quit()
        }
      ]
    },
    {
      label: 'Playback',
      submenu: [
        {
          label: 'Play / Pause',
          accelerator: 'Space',
          click: () => {
            if (mainWindow) mainWindow.webContents.send('menu-action', 'toggle-play');
          }
        },
        {
          label: 'Stop',
          accelerator: 'CmdOrCtrl+.',
          click: () => {
            if (mainWindow) mainWindow.webContents.send('menu-action', 'stop');
          }
        },
        { type: 'separator' },
        {
          label: 'Speed',
          submenu: [
            { label: '0.25x', click: () => sendSpeed(mainWindow, 0.25) },
            { label: '0.5x', click: () => sendSpeed(mainWindow, 0.5) },
            { label: '0.75x', click: () => sendSpeed(mainWindow, 0.75) },
            { label: '1.0x', click: () => sendSpeed(mainWindow, 1.0) },
            { label: '1.25x', click: () => sendSpeed(mainWindow, 1.25) },
            { label: '1.5x', click: () => sendSpeed(mainWindow, 1.5) },
            { label: '2.0x', click: () => sendSpeed(mainWindow, 2.0) }
          ]
        },
        { type: 'separator' },
        {
          label: 'Toggle Loop',
          accelerator: 'CmdOrCtrl+R',
          click: () => {
            if (mainWindow) mainWindow.webContents.send('menu-action', 'toggle-loop');
          }
        },
        { type: 'separator' },
        {
          label: 'Fullscreen',
          accelerator: 'F11',
          click: () => {
            if (mainWindow) {
              const isFullscreen = mainWindow.isFullScreen();
              mainWindow.setFullScreen(!isFullscreen);
            }
          }
        }
      ]
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Toggle Playlist',
          accelerator: 'CmdOrCtrl+P',
          click: () => {
            if (mainWindow) mainWindow.webContents.send('menu-action', 'toggle-playlist');
          }
        },
        { type: 'separator' },
        {
          label: 'Show Subtitles',
          type: 'checkbox',
          checked: true,
          accelerator: 'CmdOrCtrl+H',
          click: (menuItem) => {
            if (mainWindow) {
              mainWindow.webContents.send('menu-action', 'toggle-subtitles', menuItem.checked);
            }
          }
        },
        { type: 'separator' },
        {
          label: 'Toggle Developer Tools',
          accelerator: 'F12',
          click: () => {
            if (mainWindow) mainWindow.webContents.toggleDevTools();
          }
        }
      ]
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'About Viper Player',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'About Viper Player',
              message: 'Viper Player v1.0.0',
              detail: 'A modern, professional, high-performance desktop media player.\n\nBuilt with Electron and FFmpeg.',
              buttons: ['OK']
            });
          }
        }
      ]
    }
  ];

  // macOS additions
  if (process.platform === 'darwin') {
    template.unshift({
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    });
  }

  return Menu.buildFromTemplate(template);
}

function sendSpeed(mainWindow, speed) {
  if (mainWindow) {
    mainWindow.webContents.send('menu-action', 'set-speed', speed);
  }
}

module.exports = { createMenu };
