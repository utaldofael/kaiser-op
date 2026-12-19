/**
 * Tela 1 — Dashboard de Agentes
 */

import {
  CLASSES,
  NEX_OPTIONS,
  calcRecursosMax,
  createNewAgentData,
} from '../rules/ordem-v13.js';
import { repository } from '../services/repository.js';
import {
  closeModal,
  escapeHtml,
  formatShortDate,
  getInitials,
  openModal,
} from '../utils/modal.js';

let origensCache = null;

async function loadOrigens() {
  if (origensCache) return origensCache;
  try {
    const res = await fetch('./data/origens.json');
    origensCache = await res.json();
  } catch {
    origensCache = [
      { nome: 'Investigador', pericias: ['investigacao', 'percepcao'], poder: 'Faro para Pistas' },
      { nome: 'Militar', pericias: ['pontaria', 'tatica'], poder: 'Para Bellum' },
      { nome: 'Acadêmico', pericias: ['ciencias', 'investigacao'], poder: 'Saber é Poder' },
    ];
  }
  return origensCache;
}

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
          <button type="button" class="btn btn-primary" id="btn-new-agent">+ Novo Agente</button>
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

  root.querySelector('#btn-new-agent').addEventListener('click', () => {
    openNewAgentModal(root);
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
      await repository.importAgenteBundle(bundle);
      renderDashboard(root);
    } catch (err) {
      alert(`Não foi possível importar o arquivo: ${err.message}`);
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
              ${escapeHtml(agente.classe)} · NEX ${Number(agente.nex) || 5}%
            </div>
            <div class="agent-card-meta">
              ${escapeHtml(agente.origem || 'Sem origem')}${agente.jogador ? ` · ${escapeHtml(agente.jogador)}` : ''}
            </div>
          </div>
        </div>

        <div class="dropdown">
          <button type="button" class="btn-icon" data-menu-toggle aria-label="Opções do agente" title="Opções">⚙</button>
          <div class="dropdown-menu hidden" data-menu>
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

      if (action === 'duplicate') {
        await repository.duplicateAgente(id);
        renderDashboard(root);
      } else if (action === 'export') {
        const bundle = await repository.exportAgenteBundle(id);
        if (!bundle) return;
        const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const safeName = (bundle.agente.nome || 'agente').toLowerCase().replace(/[^a-z0-9]+/gi, '-');
        a.href = url;
        a.download = `kaiser-op-${safeName}.json`;
        a.click();
        URL.revokeObjectURL(url);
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

async function openNewAgentModal(root) {
  const origens = await loadOrigens();

  const classOptions = Object.keys(CLASSES)
    .map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
    .join('');

  const origemOptions = origens
    .map((o) => `<option value="${escapeHtml(o.nome)}">${escapeHtml(o.nome)}</option>`)
    .join('');

  const nexOptions = NEX_OPTIONS.map((n) => `<option value="${n}">${n}%</option>`).join('');

  openModal({
    title: 'Novo Agente — Ordem Paranormal v1.3',
    bodyHtml: `
      <form id="new-agent-form" class="form-grid">
        <div class="form-group full">
          <label class="form-label" for="na-nome">Nome do Personagem *</label>
          <input id="na-nome" name="nome" type="text" placeholder="Ex: Arthur Cervero" required />
        </div>

        <div class="form-group">
          <label class="form-label" for="na-jogador">Jogador</label>
          <input id="na-jogador" name="jogador" type="text" placeholder="Seu nome" />
        </div>

        <div class="form-group">
          <label class="form-label" for="na-nex">NEX Inicial</label>
          <select id="na-nex" name="nex">${nexOptions}</select>
        </div>

        <div class="form-group">
          <label class="form-label" for="na-classe">Classe</label>
          <select id="na-classe" name="classe">${classOptions}</select>
        </div>

        <div class="form-group">
          <label class="form-label" for="na-origem">Origem</label>
          <select id="na-origem" name="origem">${origemOptions}</select>
        </div>

        <div class="form-group full">
          <div class="inventory-summary" id="na-preview" style="margin-bottom:0"></div>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-outline" data-close-modal>Cancelar</button>
      <button type="submit" form="new-agent-form" class="btn btn-primary">Criar Agente</button>
    `,
    onMount: (container) => {
      const form = container.querySelector('#new-agent-form');
      const preview = container.querySelector('#na-preview');
      const classeEl = container.querySelector('#na-classe');
      const nexEl = container.querySelector('#na-nex');
      const origemEl = container.querySelector('#na-origem');

      const updatePreview = () => {
        const cls = CLASSES[classeEl.value] || CLASSES.Combatente;
        const origem = origens.find((o) => o.nome === origemEl.value);
        const mock = createNewAgentData({
          classe: classeEl.value,
          nex: Number(nexEl.value),
          origem: origemEl.value,
        });
        const max = calcRecursosMax(mock);

        preview.innerHTML = `
          <div class="inv-row">
            <span class="inv-label">Cálculo Inicial (Atributos base 1)</span>
            <span class="badge badge-accent">${escapeHtml(cls.nome)} · NEX ${nexEl.value}%</span>
          </div>
          <div class="agent-card-stats" style="padding:6px 0; border-bottom:none">
            <div class="mini-stat">
              <span class="mini-stat-label">PV Máx</span>
              <span class="mini-stat-value" style="color:var(--color-pv)">${max.pvMax}</span>
            </div>
            <div class="mini-stat">
              <span class="mini-stat-label">SAN Máx</span>
              <span class="mini-stat-value" style="color:var(--color-san)">${max.sanMax}</span>
            </div>
            <div class="mini-stat">
              <span class="mini-stat-label">PE Máx</span>
              <span class="mini-stat-value" style="color:var(--color-pe)">${max.peMax}</span>
            </div>
          </div>
          <div style="font-size:12px; color:var(--color-text-muted)">
            <strong>Proficiências:</strong> ${escapeHtml(cls.proficiencias)}<br />
            ${origem ? `<strong>Origem (${escapeHtml(origem.nome)}):</strong> Poder <em>${escapeHtml(origem.poder)}</em>` : ''}
          </div>
        `;
      };

      updatePreview();
      classeEl.addEventListener('change', updatePreview);
      nexEl.addEventListener('change', updatePreview);
      origemEl.addEventListener('change', updatePreview);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        const origemObj = origens.find((o) => o.nome === fd.get('origem'));

        const agentPayload = createNewAgentData({
          nome: String(fd.get('nome') || ''),
          jogador: String(fd.get('jogador') || ''),
          classe: String(fd.get('classe') || 'Combatente'),
          origem: String(fd.get('origem') || 'Investigador'),
          nex: Number(fd.get('nex') || 5),
          periciasOrigem: origemObj?.pericias || [],
        });

        const created = await repository.createAgente(agentPayload);

        // Adiciona automaticamente o Poder de Origem na aba Habilidades
        if (origemObj?.poder) {
          await repository.createHabilidade(created.id, {
            nome: origemObj.poder,
            fonte: 'oficial',
            categoria: 'Origem',
            descricao: `Poder da origem ${origemObj.nome} (Ordem Paranormal v1.3).`,
            imagem_url: '',
          });
        }

        closeModal();
        window.location.hash = `#/agente/${encodeURIComponent(created.id)}`;
      });
    },
  });
}
