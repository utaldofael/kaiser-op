/**
 * Aba 2 — HABILIDADES (Filtro, catálogo oficial + habilidades customizadas)
 */

import { repository } from '../services/repository.js';
import { closeModal, escapeHtml, openModal } from '../utils/modal.js';

let habilidadesCatalog = null;

async function loadHabilidadesCatalog() {
  if (habilidadesCatalog) return habilidadesCatalog;
  try {
    const res = await fetch('./data/habilidades.json');
    habilidadesCatalog = await res.json();
  } catch {
    habilidadesCatalog = [];
  }
  return habilidadesCatalog;
}

export function renderHabilidadesTab(container, ctx) {
  const { agente, habilidades, refresh } = ctx;
  let filterText = '';

  container.innerHTML = `
    <div class="tab-toolbar">
      <input type="search" id="hab-filter" placeholder="Filtrar habilidades..." aria-label="Filtrar habilidades" />
      <button type="button" class="btn btn-primary btn-sm" id="btn-hab-catalog">Adicionar</button>
    </div>

    <div class="tab-subbar">
      <span class="inv-label">${habilidades.length} habilidade(s)</span>
      <button type="button" class="btn btn-outline btn-sm" id="btn-hab-custom">+ Nova Habilidade</button>
    </div>

    <div id="hab-list"></div>
  `;

  const listEl = container.querySelector('#hab-list');

  const drawList = () => {
    const filtered = filterText
      ? habilidades.filter((h) =>
          `${h.nome} ${h.categoria} ${h.descricao}`.toLowerCase().includes(filterText.toLowerCase())
        )
      : habilidades;

    if (!filtered.length) {
      listEl.innerHTML = `
        <div class="empty-state">
          <strong>${habilidades.length ? 'Nenhuma habilidade encontrada.' : 'Nenhuma habilidade adicionada.'}</strong>
          <p>Use "Adicionar" para escolher do catálogo v1.3 ou "+ Nova Habilidade" para criar uma customizada.</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = filtered
      .map(
        (hab) => `
        <div class="item-card" data-hab-id="${escapeHtml(hab.id)}">
          <div class="item-card-header" data-toggle-card>
            <div class="item-card-title-wrap">
              <span class="item-chevron">▼</span>
              <div>
                <div class="item-card-title">${escapeHtml(hab.nome)}</div>
                <div class="item-card-sub">
                  <span>${escapeHtml(hab.categoria || 'Geral')}</span>
                </div>
              </div>
            </div>
            <span class="badge">${hab.fonte === 'oficial' ? 'v1.3' : 'Custom'}</span>
          </div>
          <div class="item-card-body">
            <p style="margin:0; white-space:pre-line">${escapeHtml(hab.descricao || 'Sem descrição.')}</p>
            <div class="item-card-actions">
              <button type="button" class="btn-danger-text" data-del-hab>Remover</button>
              <button type="button" class="btn-accent-text" data-edit-hab>Editar</button>
            </div>
          </div>
        </div>
      `
      )
      .join('');

    listEl.querySelectorAll('[data-toggle-card]').forEach((h) => {
      h.addEventListener('click', () => h.parentElement.classList.toggle('open'));
    });

    listEl.querySelectorAll('[data-hab-id]').forEach((card) => {
      const hab = habilidades.find((h) => h.id === card.dataset.habId);
      if (!hab) return;

      card.querySelector('[data-edit-hab]')?.addEventListener('click', () => {
        openHabilidadeModal(agente.id, hab, refresh);
      });

      card.querySelector('[data-del-hab]')?.addEventListener('click', async () => {
        if (confirm(`Remover habilidade "${hab.nome}"?`)) {
          await repository.deleteHabilidade(hab.id);
          await refresh();
        }
      });
    });
  };

  drawList();

  container.querySelector('#hab-filter').addEventListener('input', (e) => {
    filterText = e.target.value.trim();
    drawList();
  });

  container.querySelector('#btn-hab-catalog').addEventListener('click', () => {
    openHabilidadeCatalogModal(agente.id, refresh);
  });

  container.querySelector('#btn-hab-custom').addEventListener('click', () => {
    openHabilidadeModal(agente.id, null, refresh);
  });
}

async function openHabilidadeCatalogModal(agenteId, refresh) {
  const catalog = await loadHabilidadesCatalog();

  openModal({
    title: 'Catálogo de Habilidades (v1.3)',
    size: 'lg',
    bodyHtml: `
      <div class="tab-toolbar" style="margin-bottom:0">
        <input type="search" id="cat-hab-search" placeholder="Buscar por nome ou texto..." />
        <select id="cat-hab-cat">
          <option value="">Todas as categorias</option>
          <option value="Combatente">Combatente</option>
          <option value="Especialista">Especialista</option>
          <option value="Ocultista">Ocultista</option>
          <option value="Paranormal">Paranormal</option>
        </select>
      </div>
      <div class="catalog-list" id="cat-hab-list"></div>
    `,
    onMount: (el) => {
      const searchEl = el.querySelector('#cat-hab-search');
      const catEl = el.querySelector('#cat-hab-cat');
      const listEl = el.querySelector('#cat-hab-list');

      const draw = () => {
        const q = searchEl.value.trim().toLowerCase();
        const cat = catEl.value;
        const items = catalog.filter((item) => {
          const matchCat = !cat || item.categoria === cat;
          const matchQ = !q || `${item.nome} ${item.descricao}`.toLowerCase().includes(q);
          return matchCat && matchQ;
        });

        listEl.innerHTML = items.length
          ? items
              .map(
                (item, idx) => `
              <div class="catalog-item">
                <div>
                  <div class="catalog-item-title">${escapeHtml(item.nome)}</div>
                  <div class="catalog-item-meta">${escapeHtml(item.categoria)}</div>
                  <p class="catalog-item-desc">${escapeHtml(item.descricao)}</p>
                </div>
                <button type="button" class="btn btn-primary btn-sm" data-add-idx="${idx}">Adicionar</button>
              </div>
            `
              )
              .join('')
          : '<div class="empty-state">Nenhuma habilidade encontrada no catálogo.</div>';

        listEl.querySelectorAll('[data-add-idx]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const chosen = items[Number(btn.dataset.addIdx)];
            if (!chosen) return;
            await repository.createHabilidade(agenteId, {
              nome: chosen.nome,
              fonte: 'oficial',
              categoria: chosen.categoria,
              descricao: chosen.descricao,
              imagem_url: '',
            });
            btn.textContent = 'Adicionada ✓';
            btn.disabled = true;
            await refresh();
          });
        });
      };

      draw();
      searchEl.addEventListener('input', draw);
      catEl.addEventListener('change', draw);
    },
  });
}

function openHabilidadeModal(agenteId, existing, refresh) {
  const hab = existing || { nome: '', categoria: 'Geral', descricao: '', fonte: 'custom' };

  openModal({
    title: existing ? 'Editar Habilidade' : 'Nova Habilidade',
    bodyHtml: `
      <form id="hab-form" class="form-grid">
        <div class="form-group full">
          <label class="form-label">Nome *</label>
          <input name="nome" type="text" value="${escapeHtml(hab.nome)}" required />
        </div>
        <div class="form-group full">
          <label class="form-label">Categoria</label>
          <select name="categoria">
            ${['Combatente', 'Especialista', 'Ocultista', 'Origem', 'Paranormal', 'Geral']
              .map((c) => `<option value="${c}" ${hab.categoria === c ? 'selected' : ''}>${c}</option>`)
              .join('')}
          </select>
        </div>
        <div class="form-group full">
          <label class="form-label">Descrição</label>
          <textarea name="descricao" rows="5">${escapeHtml(hab.descricao)}</textarea>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-outline" data-close-modal>Cancelar</button>
      <button type="submit" form="hab-form" class="btn btn-primary">Salvar</button>
    `,
    onMount: (el) => {
      el.querySelector('#hab-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const payload = {
          nome: String(fd.get('nome') || '').trim(),
          categoria: String(fd.get('categoria') || 'Geral'),
          descricao: String(fd.get('descricao') || '').trim(),
          fonte: existing?.fonte || 'custom',
        };
        if (existing) {
          await repository.updateHabilidade(existing.id, payload);
        } else {
          await repository.createHabilidade(agenteId, payload);
        }
        closeModal();
        await refresh();
      });
    },
  });
}
