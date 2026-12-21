/**
 * Tela 1 — Dashboard de Agentes
 */

import { calcRecursosMax } from '../rules/ordem-v13.js';
import { getCurrentUser } from '../services/authService.js';
import { listPendingRecoverySnapshots } from '../services/pendingRecoveryService.js';
import { describeStorageError, getStorageMode, repository } from '../services/repository.js';
import { runWithButtonLock, runWithKeyLock } from '../utils/asyncLock.js';
import { openPortraitPickerModal, showNoticeToast } from '../utils/image.js';
import { escapeHtml, formatShortDate, getInitials, showErrorToast } from '../utils/modal.js';
import { sanitizeImageUrl, toSafeNumber } from '../utils/sanitize.js';

let activeGridContainer = null;
let outsideClickBound = false;

function closeAllMenus(container = activeGridContainer, { restoreFocus = false } = {}) {
  if (!container) return;
  let triggerToFocus = null;
  container.querySelectorAll('[data-menu]').forEach((m) => {
    const wasOpen = !m.classList.contains('hidden');
    m.classList.add('hidden');
    const toggle = m.parentElement?.querySelector('[data-menu-toggle]');
    if (toggle) {
      toggle.setAttribute('aria-expanded', 'false');
      if (restoreFocus && wasOpen) triggerToFocus = toggle;
    }
  });
  if (triggerToFocus && triggerToFocus.isConnected) {
    triggerToFocus.focus();
  }
}

function handleDocumentClick(e) {
  if (!activeGridContainer || !activeGridContainer.isConnected) return;
  if (e.target.closest('[data-menu]') || e.target.closest('[data-menu-toggle]')) return;
  closeAllMenus(activeGridContainer);
}

function handleDocumentKeydown(e) {
  if (e.key !== 'Escape') return;
  if (!activeGridContainer || !activeGridContainer.isConnected) return;
  const openMenu = activeGridContainer.querySelector('[data-menu]:not(.hidden)');
  if (!openMenu) return;
  e.preventDefault();
  closeAllMenus(activeGridContainer, { restoreFocus: true });
}

function ensureOutsideClickListener() {
  if (outsideClickBound) return;
  document.addEventListener('click', handleDocumentClick);
  document.addEventListener('keydown', handleDocumentKeydown);
  outsideClickBound = true;
}

export async function renderDashboard(root, { isStale = () => false } = {}) {
  let agentes;
  try {
    agentes = await repository.listAgentes();
  } catch (err) {
    if (isStale()) return;
    const info = describeStorageError(err, getStorageMode());
    root.innerHTML = `
      <section class="dashboard-view">
        <div class="empty-state" style="border-color: var(--color-danger)">
          <strong style="color: var(--color-danger)">${escapeHtml(info.heading)}</strong>
          <p>${escapeHtml(info.message)}</p>
        </div>
      </section>
    `;
    showErrorToast(info.message, info.title);
    return;
  }
  if (isStale()) return;
  let searchQuery = '';

  const activeCloudUid = getStorageMode() === 'supabase' ? getCurrentUser()?.id || null : null;
  const pendingSnapshots = activeCloudUid ? listPendingRecoverySnapshots(activeCloudUid) : [];
  const pendingBannerHtml = pendingSnapshots.length
    ? `
      <div id="dashboard-recovery-notice" role="alert" style="margin-bottom:16px; padding:12px 14px; border:1px solid var(--color-accent); border-radius:var(--radius-md); background:var(--color-surface-2); font-size:13px">
        <strong>Alterações não sincronizadas encontradas</strong>
        <span style="color:var(--color-text-muted)">
          — ${pendingSnapshots.length} ficha(s) possuem rascunho pendente de recuperação. Abra a ficha correspondente para reaplicar ou descartar.
        </span>
      </div>
    `
    : '';

  root.innerHTML = `
    <section class="dashboard-view">
      ${pendingBannerHtml}
      <div class="dashboard-header">
        <div class="dashboard-title-group">
          <h1>Agentes <span class="badge badge-accent" id="agent-count">${agentes.length}</span></h1>
          <p class="dashboard-subtitle">Ordem Paranormal RPG v1.3 — Gerencie suas fichas com cálculos automáticos.</p>
        </div>

        <div class="dashboard-toolbar">
          <input
            type="search"
            id="dashboard-search"
            placeholder="Filtrar agentes..."
            aria-label="Filtrar agentes"
          />
          <button type="button" class="btn btn-outline" id="btn-import-agent">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            Importar JSON
          </button>
          <input type="file" id="import-file-input" accept="application/json" class="hidden" />
          <a href="#/novo-agente" class="btn btn-primary" id="btn-new-agent">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            Novo Agente
          </a>
        </div>
      </div>

      <div id="agents-grid-container"></div>
    </section>
  `;

  const gridContainer = root.querySelector('#agents-grid-container');
  const searchInput = root.querySelector('#dashboard-search');
  const importInput = root.querySelector('#import-file-input');

  activeGridContainer = gridContainer;
  ensureOutsideClickListener();

  const drawGrid = (list) => {
    const filtered = searchQuery
      ? list.filter((a) => {
          const haystack = `${a.nome} ${a.classe} ${a.origem} ${a.jogador}`.toLowerCase();
          return haystack.includes(searchQuery.toLowerCase());
        })
      : list;

    if (!filtered.length) {
      gridContainer.innerHTML = `
        <div class="empty-state">
          <strong>${list.length ? 'Nenhum agente encontrado para este filtro.' : 'Você ainda não possui agentes cadastrados.'}</strong>
          <p>${list.length ? 'Tente outro termo de busca.' : 'Clique em "+ Novo Agente" para criar sua primeira ficha de Ordem Paranormal v1.3.'}</p>
        </div>
      `;
      return;
    }

    gridContainer.innerHTML = `<div class="agents-grid">${filtered.map(renderAgentCard).join('')}</div>`;
    bindCardEvents(gridContainer, root, isStale);
  };

  drawGrid(agentes);

  searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value.trim();
    drawGrid(agentes);
  });

  root.querySelector('#btn-import-agent').addEventListener('click', () => {
    importInput.value = '';
    importInput.click();
  });

  importInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const importBtn = root.querySelector('#btn-import-agent');
    await runWithButtonLock(importBtn, () =>
      runWithKeyLock('dashboard:import', async () => {
        try {
          const text = await file.text();
          let bundle;
          try {
            bundle = JSON.parse(text);
          } catch {
            throw new Error('O arquivo selecionado não contém um JSON válido.');
          }
          const imported = await repository.importAgenteBundle(bundle);
          await renderDashboard(root, { isStale });
          showNoticeToast('Ficha importada', `"${imported.nome}" foi adicionada com sucesso.`);
        } catch (err) {
          if (err?.code) {
            const info = describeStorageError(err, getStorageMode());
            showErrorToast(info.message, info.title);
          } else {
            showErrorToast(err.message || 'Falha ao importar o arquivo JSON.', 'Erro na Importação');
          }
        }
      })
    );
  });
}

function renderAgentCard(agente) {
  const max = calcRecursosMax(agente);
  const safePortrait = sanitizeImageUrl(agente.portrait_url);
  const safeNex = toSafeNumber(agente.nex, 5, { min: 0, max: 99, integer: true });
  const safePv = toSafeNumber(agente.pv_atual, max.pvMax, { min: 0, integer: true });
  const safeSan = toSafeNumber(agente.san_atual, max.sanMax, { min: 0, integer: true });
  const safePe = toSafeNumber(agente.pe_atual, max.peMax, { min: 0, integer: true });
  const avatarHtml = safePortrait
    ? `<img src="${escapeHtml(safePortrait)}" alt="${escapeHtml(agente.nome)}" />`
    : escapeHtml(getInitials(agente.nome));

  return `
    <article class="agent-card" data-agent-id="${escapeHtml(agente.id)}">
      <div class="agent-card-top">
        <div class="agent-card-identity">
          <div class="agent-avatar">${avatarHtml}</div>
          <div style="min-width:0">
            <h3 class="agent-card-name">${escapeHtml(agente.nome)}</h3>
            <div class="agent-card-meta">
              ${escapeHtml(agente.classe)} · NEX ${safeNex}%
            </div>
            <div class="agent-card-meta">
              ${escapeHtml(agente.origem || 'Sem origem')}${agente.jogador ? ` · ${escapeHtml(agente.jogador)}` : ''}
            </div>
          </div>
        </div>

        <div class="dropdown">
          <button
            type="button"
            class="btn-icon"
            data-menu-toggle
            aria-label="Opções de ${escapeHtml(agente.nome)}"
            aria-haspopup="menu"
            aria-expanded="false"
            aria-controls="agent-menu-${escapeHtml(agente.id)}"
            title="Opções"
          >⚙</button>
          <div class="dropdown-menu hidden" id="agent-menu-${escapeHtml(agente.id)}" data-menu role="menu">
            <button type="button" class="dropdown-item" data-action="portrait" role="menuitem">Alterar ícone</button>
            <button type="button" class="dropdown-item" data-action="duplicate" role="menuitem">Duplicar ficha</button>
            <button type="button" class="dropdown-item" data-action="export" role="menuitem">Exportar JSON</button>
            <button type="button" class="dropdown-item danger" data-action="delete" role="menuitem">Deletar agente</button>
          </div>
        </div>
      </div>

      <div class="agent-card-stats">
        <div class="mini-stat">
          <span class="mini-stat-label">Vida</span>
          <span class="mini-stat-value" style="color: var(--color-pv)">${safePv}/${max.pvMax}</span>
        </div>
        <div class="mini-stat">
          <span class="mini-stat-label">Sanidade</span>
          <span class="mini-stat-value" style="color: var(--color-san)">${safeSan}/${max.sanMax}</span>
        </div>
        <div class="mini-stat">
          <span class="mini-stat-label">Esforço</span>
          <span class="mini-stat-value" style="color: var(--color-pe)">${safePe}/${max.peMax}</span>
        </div>
      </div>

      <div class="agent-card-footer">
        <span class="agent-card-date">Registrado em ${formatShortDate(agente.created_at)}</span>
        <a href="#/agente/${encodeURIComponent(agente.id)}" class="btn btn-primary btn-sm">Acessar Ficha</a>
      </div>
    </article>
  `;
}

function bindCardEvents(container, root, isStale = () => false) {
  container.querySelectorAll('[data-menu-toggle]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const menu = btn.parentElement.querySelector('[data-menu]');
      const wasOpen = !menu.classList.contains('hidden');
      closeAllMenus(container);
      if (!wasOpen) {
        menu.classList.remove('hidden');
        btn.setAttribute('aria-expanded', 'true');
      }
    });
  });

  container.querySelectorAll('[data-menu]').forEach((menu) => {
    menu.addEventListener('click', (e) => {
      e.stopPropagation();
    });
  });

  container.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const action = btn.dataset.action;
      const card = btn.closest('[data-agent-id]');
      const id = card?.dataset.agentId;
      if (!id) return;
      closeAllMenus(container);

      await runWithButtonLock(btn, () =>
        runWithKeyLock(`dashboard:${action}:${id}`, async () => {
          try {
            if (action === 'portrait') {
              const agente = await repository.getAgente(id);
              if (!agente || isStale() || !root.isConnected) return;
              openPortraitPickerModal({
                currentUrl: agente.portrait_url || '',
                agentName: agente.nome,
                isStale: () => isStale() || !root.isConnected,
                onSave: async (portrait_url) => {
                  await repository.updateAgente(id, { portrait_url });
                  await renderDashboard(root, { isStale });
                  return true;
                },
              });
            } else if (action === 'duplicate') {
              await repository.duplicateAgente(id);
              await renderDashboard(root, { isStale });
            } else if (action === 'export') {
              const bundle = await repository.exportAgenteBundle(id);
              if (!bundle) return;
              const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              const safeName = (bundle.agente.nome || 'agente').toLowerCase().replace(/[^a-z0-9]+/gi, '-');
              const filename = `kaiser-op-${safeName}.json`;
              a.href = url;
              a.download = filename;
              a.click();
              URL.revokeObjectURL(url);
              showNoticeToast('Ficha exportada', `Arquivo ${filename} baixado com sucesso.`);
            } else if (action === 'delete') {
              const name = card.querySelector('.agent-card-name')?.textContent || 'este agente';
              if (confirm(`Deseja realmente deletar a ficha de "${name}"?`)) {
                await repository.deleteAgente(id);
                await renderDashboard(root, { isStale });
              }
            }
          } catch (err) {
            const info = describeStorageError(err, getStorageMode());
            const title =
              err?.code === 'SUPABASE_AUTH' ||
              err?.code === 'SUPABASE_NETWORK' ||
              err?.code === 'SUPABASE_FORBIDDEN' ||
              err?.code === 'SUPABASE_CONFLICT'
                ? info.title
                : 'Erro ao Salvar';
            showErrorToast(info.message || err.message || 'Não foi possível concluir a operação.', title);
          }
        })
      );
    });
  });
}
