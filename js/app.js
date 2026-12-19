/**
 * Bootstrap e Roteador por Hash — kaiser-op
 * Rotas:
 *   #/agentes        -> Dashboard de Agentes
 *   #/agente/:id     -> Ficha Principal do Agente
 */

import { getStorageMode } from './services/repository.js';
import { renderDashboard } from './views/dashboard.js';
import { renderSheet } from './views/sheet.js';
import { renderWizard } from './views/wizard.js';

const appRoot = document.getElementById('app');

function updateStorageIndicator() {
  const label = document.getElementById('storage-label');
  if (!label) return;
  label.textContent = getStorageMode() === 'supabase' ? 'Supabase' : 'Local';
}

async function router() {
  const hash = window.location.hash || '#/agentes';
  const [, route, param] = hash.split('/');

  document.querySelectorAll('.nav-link[data-nav]').forEach((el) => {
    el.classList.toggle('active', el.dataset.nav === 'agentes');
  });

  if (route === 'novo-agente') {
    await renderWizard(appRoot);
  } else if (route === 'agente' && param) {
    await renderSheet(appRoot, decodeURIComponent(param));
  } else {
    await renderDashboard(appRoot);
  }
}

window.addEventListener('hashchange', router);
window.addEventListener('DOMContentLoaded', () => {
  updateStorageIndicator();
  if (!window.location.hash) {
    window.location.hash = '#/agentes';
  } else {
    router();
  }
});
