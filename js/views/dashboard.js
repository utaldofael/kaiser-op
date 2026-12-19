/**
 * Tela 1 — Dashboard de Agentes
 */

import { calcRecursosMax } from '../rules/ordem-v13.js';
import { repository } from '../services/repository.js';
import { openPortraitPickerModal, showNoticeToast } from '../utils/image.js';
import { escapeHtml, formatShortDate, getInitials } from '../utils/modal.js';

export async function renderDashboard(root) {
  const agentes = await repository.listAgentes();
  let searchQuery = '';

  root.innerHTML = `
    <section class="dashboard-view">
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
          <button type="button" class="btn btn-outline" id="btn-import-agent">Importar JSON</button>
          <input type="file" id="import-file-input" accept="application/json" class="hidden" />
          <a href="#/novo-agente" class="btn btn-primary" id="btn-new-agent">+ Novo Agente</a>
        </div>
      </div>

      <div id="agents-grid-container"></div>
    </section>
  `;

  const gridContainer = root.querySelector('#agents-grid-container');
  const searchInput = root.querySelector('#dashboard-search');
  const importInput = root.querySelector('#import-file-input');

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
    bindCardEvents(gridContainer, root);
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
    try {
      const text = await file.text();
      const bundle = JSON.parse(text);
      if (!bundle || typeof bundle !== 'object' || !bundle.agente || !bundle.agente.nome) {
        throw new Error('Estrutura de ficha inválida. Use um arquivo exportado pelo kaiser-op.');
      }
      const imported = await repository.importAgenteBundle(bundle);
      showNoticeToast('Ficha importada', `"${imported.nome}" foi adicionada com um novo ID.`);
      await renderDashboard(root);
    } catch (err) {
      showNoticeToast('Erro ao importar JSON', err.message, true);
    }
  });
}

function renderAgentCard(agente) {
  const max = calcRecursosMax(agente);
  const avatarHtml = agente.portrait_url
    ? `<img src="${escapeHtml(agente.portrait_url)}" alt="${escapeHtml(agente.nome)}" />`
    : escapeHtml(getInitials(agente.nome));

  return `
    <article class="agent-card" data-agent-id="${escapeHtml(agente.id)}">
      <div class="agent-card-top">
        <div class="agent-card-identity">
          <div class="agent-avatar">${avatarHtml}</div>
          <div style="min-width:0">
            <h3 class="agent-card-name">${escapeHtml(agente.nome)}</h3>
            <div class="agent-card-meta">
              ${escapeHtml(agente.classe)} · NEX ${Number(agente.nex) ?? 5}%
            </div>
            <div class="agent-card-meta">
              ${escapeHtml(agente.origem || 'Sem origem')}${agente.jogador ? ` · ${escapeHtml(agente.jogador)}` : ''}
            </div>
          </div>
        </div>

        <div class="dropdown">
          <button type="button" class="btn-icon" data-menu-toggle aria-label="Opções do agente" title="Opções">⚙</button>
          <div class="dropdown-menu hidden" data-menu>
            <button type="button" class="dropdown-item" data-action="portrait">Alterar ícone</button>
            <button type="button" class="dropdown-item" data-action="duplicate">Duplicar ficha</button>
            <button type="button" class="dropdown-item" data-action="export">Exportar JSON</button>
            <button type="button" class="dropdown-item danger" data-action="delete">Deletar agente</button>
          </div>
        </div>
      </div>

      <div class="agent-card-stats">
        <div class="mini-stat">
          <span class="mini-stat-label">Vida</span>
          <span class="mini-stat-value" style="color: var(--color-pv)">${agente.pv_atual ?? max.pvMax}/${max.pvMax}</span>
        </div>
        <div class="mini-stat">
          <span class="mini-stat-label">Sanidade</span>
          <span class="mini-stat-value" style="color: var(--color-san)">${agente.san_atual ?? max.sanMax}/${max.sanMax}</span>
        </div>
        <div class="mini-stat">
          <span class="mini-stat-label">Esforço</span>
          <span class="mini-stat-value" style="color: var(--color-pe)">${agente.pe_atual ?? max.peMax}/${max.peMax}</span>
        </div>
      </div>

      <div class="agent-card-footer">
        <span class="agent-card-date">Registrado em ${formatShortDate(agente.created_at)}</span>
        <a href="#/agente/${encodeURIComponent(agente.id)}" class="btn btn-primary btn-sm">Acessar Ficha</a>
      </div>
    </article>
  `;
}

function bindCardEvents(container, root) {
  const closeAllMenus = () => {
    container.querySelectorAll('[data-menu]').forEach((m) => m.classList.add('hidden'));
  };

  container.querySelectorAll('[data-menu-toggle]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const menu = btn.parentElement.querySelector('[data-menu]');
      const wasOpen = !menu.classList.contains('hidden');
      closeAllMenus();
      if (!wasOpen) menu.classList.remove('hidden');
    });
  });

  document.addEventListener('click', closeAllMenus, { once: true });

  container.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const action = btn.dataset.action;
      const card = btn.closest('[data-agent-id]');
      const id = card?.dataset.agentId;
      if (!id) return;
      closeAllMenus();

      if (action === 'portrait') {
        const agente = await repository.getAgente(id);
        if (!agente) return;
        openPortraitPickerModal({
          currentUrl: agente.portrait_url || '',
          agentName: agente.nome,
          onSave: async (portrait_url) => {
            await repository.updateAgente(id, { portrait_url });
            renderDashboard(root);
          },
        });
      } else if (action === 'duplicate') {
        await repository.duplicateAgente(id);
        renderDashboard(root);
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
          renderDashboard(root);
        }
      }
    });
  });
}
