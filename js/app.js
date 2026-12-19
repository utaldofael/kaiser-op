/**
 * Bootstrap, Tema (Claro/Escuro), Drawer Mobile e Roteador por Hash — kaiser-op
 * Rotas:
 *   #/agentes        -> Dashboard de Agentes
 *   #/novo-agente    -> Wizard de Criação em 4 Etapas
 *   #/agente/:id     -> Ficha Principal do Agente
 */

import { getStorageMode } from './services/repository.js';
import { closeModal, escapeHtml, showErrorToast } from './utils/modal.js';
import { renderDashboard } from './views/dashboard.js';
import { destroyActiveTab, flushActiveTab, renderSheet } from './views/sheet.js';
import { renderWizard } from './views/wizard.js';

const THEME_STORAGE_KEY = 'kaiser_op_theme';
const appRoot = document.getElementById('app');

/* ---------------- TEMA CLARO / ESCURO ---------------- */
function getTheme() {
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

function applyTheme(theme) {
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch (_) {}
  syncThemeButtons(next);
}

function syncThemeButtons(theme) {
  const isLight = theme === 'light';
  document.querySelectorAll('[data-theme-icon]').forEach((el) => {
    el.textContent = isLight ? '☾' : '☀';
  });
  document.querySelectorAll('[data-theme-label]').forEach((el) => {
    const inDrawer = Boolean(el.closest('.mobile-drawer'));
    if (inDrawer) {
      el.textContent = isLight ? 'Modo Escuro' : 'Modo Claro';
    } else {
      el.textContent = isLight ? 'Escuro' : 'Claro';
    }
  });
}

function initThemeToggle() {
  syncThemeButtons(getTheme());
  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyTheme(getTheme() === 'light' ? 'dark' : 'light');
    });
  });
}

/* ---------------- DRAWER LATERAL MOBILE ---------------- */
function initMobileDrawer() {
  const openBtn = document.getElementById('btn-drawer-open');
  const closeBtn = document.getElementById('btn-drawer-close');
  const drawer = document.getElementById('mobile-drawer');
  const backdrop = document.getElementById('drawer-backdrop');
  if (!openBtn || !drawer || !backdrop) return;

  const setOpen = (open) => {
    drawer.classList.toggle('open', open);
    backdrop.classList.toggle('hidden', !open);
    drawer.setAttribute('aria-hidden', String(!open));
    backdrop.setAttribute('aria-hidden', String(!open));
    openBtn.setAttribute('aria-expanded', String(open));
  };

  openBtn.addEventListener('click', () => setOpen(true));
  closeBtn?.addEventListener('click', () => setOpen(false));
  backdrop.addEventListener('click', () => setOpen(false));
  drawer.querySelectorAll('[data-drawer-link]').forEach((link) => {
    link.addEventListener('click', () => setOpen(false));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawer.classList.contains('open')) {
      setOpen(false);
    }
  });
}

/* ---------------- STORAGE INDICATOR ---------------- */
function updateStorageIndicator() {
  const text = getStorageMode() === 'supabase' ? 'Supabase' : 'Local';
  const label = document.getElementById('storage-label');
  const drawerLabel = document.getElementById('drawer-storage-label');
  if (label) label.textContent = text;
  if (drawerLabel) drawerLabel.textContent = text;
}

/* ---------------- ROTEADOR ---------------- */
let currentHash = '';
let isRevertingHash = false;
let navSeq = 0;

async function router() {
  if (isRevertingHash) {
    isRevertingHash = false;
    return;
  }

  const mySeq = ++navSeq;
  const isStale = () => mySeq !== navSeq;
  const nextHash = window.location.hash || '#/agentes';

  if (currentHash && nextHash === currentHash) {
    return;
  }

  if (currentHash && nextHash !== currentHash) {
    const ok = await flushActiveTab();
    if (isStale()) return;
    if (!ok) {
      if (window.history && typeof window.history.replaceState === 'function') {
        window.history.replaceState(null, '', currentHash);
      } else {
        isRevertingHash = true;
        window.location.hash = currentHash;
      }
      return;
    }
    destroyActiveTab();
    closeModal();
  }

  if (isStale()) return;
  currentHash = nextHash;
  const [, route, param] = nextHash.split('/');

  document.querySelectorAll('.nav-link[data-nav], .drawer-link[data-nav]').forEach((el) => {
    el.classList.toggle('active', el.dataset.nav === 'agentes');
  });

  try {
    if (route === 'novo-agente') {
      await renderWizard(appRoot, { isStale });
    } else if (route === 'agente' && param) {
      await renderSheet(appRoot, decodeURIComponent(param), { isStale });
    } else {
      await renderDashboard(appRoot, { isStale });
    }
  } catch (err) {
    if (isStale()) return;
    console.error('[router] Erro ao renderizar rota:', err);
    appRoot.innerHTML = `
      <div class="empty-state" style="border-color: var(--color-danger)">
        <strong style="color: var(--color-danger)">Não foi possível carregar esta página</strong>
        <p>${escapeHtml(err?.message || 'Erro inesperado.')}</p>
      </div>
    `;
    showErrorToast(err?.message || 'Erro inesperado ao navegar.', 'Erro');
  }
}

window.addEventListener('hashchange', router);
window.addEventListener('DOMContentLoaded', () => {
  initThemeToggle();
  initMobileDrawer();
  updateStorageIndicator();
  if (!window.location.hash) {
    window.location.hash = '#/agentes';
  } else {
    router();
  }
});
