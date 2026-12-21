/**
 * Bootstrap, Tema (Claro/Escuro), Drawer Mobile e Roteador por Hash — kaiser-op
 * Rotas:
 *   #/agentes        -> Dashboard de Agentes
 *   #/novo-agente    -> Wizard de Criação em 4 Etapas
 *   #/agente/:id     -> Ficha Principal do Agente
 */

import { createAuthAdapterController, getCurrentUser } from './services/authService.js';
import { getStorageMode, onRepositoryAuthError } from './services/repository.js';
import { loadMelhoriasCatalog } from './rules/melhorias.js';
import { isSoundEnabled, preloadDiceSounds, toggleSoundEnabled } from './utils/diceAudio.js';
import { setActiveRollAgent } from './utils/diceStage.js';
import { closeModal, escapeHtml, showErrorToast } from './utils/modal.js';
import { openAccountModal } from './views/authModal.js';
import { renderDashboard } from './views/dashboard.js';
import {
  capturePendingUnsavedDraft,
  destroyActiveTab,
  flushActiveTab,
  flushBeforeContextSwitch,
  invalidateSheetContext,
  renderSheet,
} from './views/sheet.js';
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

const ICON_SUN_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`;
const ICON_MOON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;

function syncThemeButtons(theme) {
  const isLight = theme === 'light';
  document.querySelectorAll('[data-theme-icon]').forEach((el) => {
    el.innerHTML = isLight ? ICON_MOON_SVG : ICON_SUN_SVG;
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

const ICON_SOUND_ON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;
const ICON_SOUND_OFF_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`;

function syncSoundButtons(enabled) {
  document.querySelectorAll('[data-sound-toggle]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(!enabled));
    btn.title = enabled ? 'Som dos dados: Ligado (clique para silenciar)' : 'Som dos dados: Silenciado (clique para ativar)';
  });
  document.querySelectorAll('[data-sound-icon]').forEach((el) => {
    el.innerHTML = enabled ? ICON_SOUND_ON_SVG : ICON_SOUND_OFF_SVG;
  });
  document.querySelectorAll('[data-sound-label]').forEach((el) => {
    el.textContent = enabled ? 'Som: Ligado' : 'Som: Mudo';
  });
}

function initSoundToggle() {
  syncSoundButtons(isSoundEnabled());
  document.querySelectorAll('[data-sound-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = toggleSoundEnabled();
      syncSoundButtons(next);
    });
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

/* ---------------- STORAGE & ACCOUNT INDICATOR ---------------- */
function updateStorageIndicator() {
  const isCloud = getStorageMode() === 'supabase';
  const user = getCurrentUser();
  const text = isCloud ? 'Nuvem' : 'Local';
  const label = document.getElementById('storage-label');
  const drawerLabel = document.getElementById('drawer-storage-label');
  if (label) label.textContent = text;
  if (drawerLabel) drawerLabel.textContent = text;

  const accLabel = document.getElementById('account-label');
  const drawerAccLabel = document.getElementById('drawer-account-label');
  const displayNick = user?.nickname || (user?.email ? user.email.split('@')[0] : '');
  if (accLabel) {
    accLabel.textContent = isCloud && displayNick ? displayNick : 'Entrar';
  }
  if (drawerAccLabel) {
    drawerAccLabel.textContent = isCloud && displayNick ? `Conta: ${displayNick}` : 'Entrar / Nuvem';
  }
}

let authController = null;

function closeMobileDrawer() {
  const openBtn = document.getElementById('btn-drawer-open');
  const drawer = document.getElementById('mobile-drawer');
  const backdrop = document.getElementById('drawer-backdrop');
  if (!drawer || !backdrop) return;
  drawer.classList.remove('open');
  backdrop.classList.add('hidden');
  drawer.setAttribute('aria-hidden', 'true');
  backdrop.setAttribute('aria-hidden', 'true');
  openBtn?.setAttribute('aria-expanded', 'false');
}

function initAccountButtons() {
  const openModalHandler = () => {
    closeMobileDrawer();
    openAccountModal({
      authController,
      onAfterMigration: async () => {
        if ((window.location.hash || '#/agentes') === '#/agentes') {
          currentHash = '';
          await router();
        }
      },
    });
  };
  document.getElementById('btn-account')?.addEventListener('click', openModalHandler);
  document.getElementById('drawer-btn-account')?.addEventListener('click', openModalHandler);
}

/* ---------------- ROTEADOR ---------------- */
let currentHash = '';
let pendingNavHash = '';
let isRevertingHash = false;
let navSeq = 0;

async function router() {
  if (isRevertingHash) {
    isRevertingHash = false;
    return;
  }

  const nextHash = window.location.hash || '#/agentes';

  if (currentHash && nextHash === currentHash) {
    if (pendingNavHash && pendingNavHash !== nextHash) {
      ++navSeq;
      pendingNavHash = '';
    }
    return;
  }

  const mySeq = ++navSeq;
  const isStale = () => mySeq !== navSeq;

  if (currentHash && nextHash !== currentHash) {
    pendingNavHash = nextHash;
    const ok = await flushActiveTab();
    if (pendingNavHash === nextHash && !isStale()) {
      pendingNavHash = '';
    }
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
window.addEventListener('DOMContentLoaded', async () => {
  initThemeToggle();
  initSoundToggle();
  preloadDiceSounds();
  void loadMelhoriasCatalog();
  initMobileDrawer();

  authController = createAuthAdapterController({
    flushActiveTab: flushBeforeContextSwitch,
    destroyActiveTab,
    invalidateSheetContext,
    captureUnsavedDraft: capturePendingUnsavedDraft,
    closeModal,
    clearMemoryState: () => setActiveRollAgent(null),
    getCurrentHash: () => window.location.hash || '#/agentes',
    navigateToAgents: () => {
      if (window.location.hash !== '#/agentes') {
        window.location.hash = '#/agentes';
      }
    },
    onModeChanged: (detail) => {
      updateStorageIndicator();
      if (detail.event === 'SESSION_EXPIRED' || detail.event === 'REMOTE_SIGNED_OUT') {
        const isRemoteOut = detail.event === 'REMOTE_SIGNED_OUT';
        let msg;
        if (detail.recoveryStorageFailed) {
          msg = isRemoteOut
            ? 'Sua sessão foi encerrada em outra aba. Não foi possível garantir a recuperação local das alterações pendentes devido a uma falha no armazenamento do navegador.'
            : 'Sua sessão expirou. Não foi possível garantir a recuperação local das alterações pendentes devido a uma falha no armazenamento do navegador.';
        } else if (detail.hasUnsavedDraft) {
          msg = isRemoteOut
            ? 'Sua sessão foi encerrada em outra aba. Voltando ao modo Local — alterações pendentes foram salvas para recuperação após novo login.'
            : 'Sua sessão expirou. Voltando ao modo Local — alterações pendentes foram salvas para recuperação após novo login.';
        } else {
          msg = isRemoteOut
            ? 'Sua sessão foi encerrada em outra aba. Voltando ao modo Local.'
            : 'Sua sessão expirou. Voltando ao modo Local — faça login novamente para acessar a nuvem.';
        }
        showErrorToast(msg, isRemoteOut ? 'Sessão Encerrada' : 'Sessão Expirada');
      }
      if (!detail.redirected) {
        currentHash = '';
        void router();
      }
    },
  });

  onRepositoryAuthError(() => {
    void authController?.handleSessionExpired();
  });

  initAccountButtons();
  await authController.restoreSession();
  await authController.subscribe();
  updateStorageIndicator();

  if (!window.location.hash) {
    window.location.hash = '#/agentes';
  } else {
    router();
  }
});
