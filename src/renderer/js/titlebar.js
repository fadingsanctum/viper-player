/**
 * Viper Player - Custom Titlebar Manager
 * Handles custom titlebar, menus, and window controls.
 */
class TitlebarManager {
  constructor() {
    this.activeMenu = null;
    this.init();
  }

  init() {
    this.setupWindowControls();
    this.setupMenuButtons();
    this.setupMenuItems();
    this.setupBackdrop();
    this.setupMaximizeListener();
  }

  // ─── Window Controls ─────────────────────────────────────────

  setupWindowControls() {
    document.getElementById('minimizeBtn').addEventListener('click', () => {
      window.viper.minimizeWindow();
    });

    document.getElementById('maximizeBtn').addEventListener('click', () => {
      window.viper.maximizeWindow();
    });

    document.getElementById('closeBtn').addEventListener('click', () => {
      window.viper.closeWindow();
    });
  }

  setupMaximizeListener() {
    // Update maximize icon when window state changes via IPC events
    const updateIcon = (isMax) => {
      const btn = document.getElementById('maximizeBtn');
      if (isMax) {
        btn.innerHTML = `<svg viewBox="0 0 12 12" width="12" height="12">
          <rect x="2.5" y="2.5" width="9" height="9" rx="1" fill="none" stroke="currentColor" stroke-width="1.2"/>
          <rect x="0.5" y="0.5" width="9" height="9" rx="1" fill="var(--bg-secondary)" stroke="currentColor" stroke-width="1.2"/>
        </svg>`;
      } else {
        btn.innerHTML = `<svg viewBox="0 0 12 12" width="12" height="12">
          <rect x="1" y="1" width="10" height="10" rx="1" fill="none" stroke="currentColor" stroke-width="1.2"/>
        </svg>`;
      }
    };
    
    // Listen for IPC events from main process
    window.viper.onWindowStateChanged((maximized) => {
      updateIcon(maximized);
    });
    
    // Initial check
    window.viper.isMaximized().then(updateIcon);
  }

  // ─── Menu Buttons ────────────────────────────────────────────

  setupMenuButtons() {
    document.querySelectorAll('.titlebar-menu-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const menuName = btn.dataset.menu;
        this.toggleMenu(menuName, btn);
      });

      btn.addEventListener('mouseenter', () => {
        if (this.activeMenu) {
          const menuName = btn.dataset.menu;
          this.showMenu(menuName, btn);
        }
      });
    });
  }

  toggleMenu(menuName, btn) {
    if (this.activeMenu === menuName) {
      this.hideAllMenus();
      return;
    }
    this.showMenu(menuName, btn);
  }

  showMenu(menuName, btn) {
    this.hideAllMenus();

    const menuEl = document.getElementById(`${menuName}Menu`);
    if (!menuEl) return;

    this.activeMenu = menuName;
    menuEl.classList.add('visible');
    btn.classList.add('active');
    document.getElementById('menuBackdrop').classList.add('visible');

    // Position the menu below the button
    const rect = btn.getBoundingClientRect();
    menuEl.style.left = `${rect.left}px`;
    menuEl.style.top = `${rect.bottom}px`;
  }

  hideAllMenus() {
    document.querySelectorAll('.menu-dropdown').forEach(el => el.classList.remove('visible'));
    document.querySelectorAll('.titlebar-menu-btn').forEach(el => el.classList.remove('active'));
    document.getElementById('menuBackdrop').classList.remove('visible');
    this.activeMenu = null;
  }

  // ─── Menu Items ──────────────────────────────────────────────

  setupMenuItems() {
    document.querySelectorAll('.menu-item').forEach(item => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        
        const action = item.dataset.action;
        const value = item.dataset.value;
        
        // Handle submenus
        if (action === 'speed-submenu') {
          this.showSpeedSubmenu(item);
          return;
        }
        
        this.handleAction(action, value);
        this.hideAllMenus();
      });
    });
  }

  showSpeedSubmenu(menuItem) {
    const speedMenu = document.getElementById('speedMenu');
    const rect = menuItem.getBoundingClientRect();
    
    speedMenu.classList.add('visible');
    speedMenu.style.left = `${rect.right + 4}px`;
    speedMenu.style.top = `${rect.top}px`;
  }

  handleAction(action, value) {
    // Forward to app handler
    if (window.app) {
      window.app.handleMenuAction(action, value);
    }
  }

  setupBackdrop() {
    document.getElementById('menuBackdrop').addEventListener('click', () => {
      this.hideAllMenus();
    });
  }
}

// Initialize titlebar manager
document.addEventListener('DOMContentLoaded', () => {
  window.titlebarManager = new TitlebarManager();
});
