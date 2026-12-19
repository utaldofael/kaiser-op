/**
 * Aba 4 — INVENTÁRIO (Prestígio, Patente, Limite de Itens/Crédito, Carga/Sobrecarga e CRUD)
 */

import { calcPatente } from '../rules/ordem-v13.js';
import { repository } from '../services/repository.js';
import { closeModal, escapeHtml, openModal } from '../utils/modal.js';

const ROMAN = ['0', 'I', 'II', 'III', 'IV'];
const TIPO_LABELS = {
  arma: 'Arma',
  municao: 'Munição',
  protecao: 'Proteção',
  geral: 'Geral',
  amaldicoado: 'Item Amald.',
};

let itensCatalog = null;

async function loadItensCatalog() {
  if (itensCatalog) return itensCatalog;
  try {
    const res = await fetch('./data/itens.json');
    itensCatalog = await res.json();
  } catch {
    itensCatalog = [];
  }
  return itensCatalog;
}

export function renderInventarioTab(container, ctx) {
  const { agente, itens, combate, saveAgentPatch, refresh } = ctx;
  const patente = calcPatente(agente.pontos_prestigio, itens);
  const { carga } = combate;
  let filterText = '';

  container.innerHTML = `
    <div class="tab-toolbar">
      <input type="search" id="inv-filter" placeholder="Filtrar itens..." aria-label="Filtrar itens" />
      <button type="button" class="btn btn-primary btn-sm" id="btn-inv-catalog">Adicionar</button>
    </div>

    <div class="inventory-summary">
      <div class="inv-row">
        <div class="inv-metric">
          <span class="inv-label">Pontos de Prestígio</span>
          <input
            type="number"
            id="inv-prestigio"
            min="0"
            value="${Number(agente.pontos_prestigio) || 0}"
            style="width:74px; text-align:center; font-family:var(--font-mono); padding:4px 6px"
          />
        </div>
        <div class="inv-metric">
          <span class="inv-label">Patente</span>
          <span class="inv-box">${escapeHtml(patente.nome)}</span>
        </div>
      </div>

      <div class="cat-grid">
        <span></span>
        <span class="cat-head">CAT I</span>
        <span class="cat-head">CAT II</span>
        <span class="cat-head">CAT III</span>
        <span class="cat-head">CAT IV</span>

        <span class="inv-label">Limite de Itens</span>
        ${patente.limites.map((lim) => `<span class="inv-box">${lim}</span>`).join('')}

        <span class="inv-label">No Inventário</span>
        ${patente.contagem
          .map(
            (qtd, i) =>
              `<span class="inv-box ${qtd > patente.limites[i] ? 'is-over' : ''}">${qtd}</span>`
          )
          .join('')}
      </div>

      <div class="inv-row">
        <div class="inv-metric">
          <span class="inv-label">Limite de Crédito</span>
          <span class="inv-box">${escapeHtml(patente.credito)}</span>
        </div>
        <div class="inv-metric">
          <span class="inv-label">Carga</span>
          <span class="inv-box ${carga.sobrecarregado ? 'is-over' : ''}" title="Máximo normal: ${carga.max} | Máximo absoluto: ${carga.limiteAbsoluto}">
            ${carga.atual} / ${carga.max}
          </span>
          ${carga.sobrecarregado ? '<span class="badge badge-danger">SOBRECARGA</span>' : ''}
        </div>
      </div>
    </div>

    <div class="inv-new-bar">
      <span class="inv-label">Novo:</span>
      ${Object.entries(TIPO_LABELS)
        .map(
          ([tipo, label]) =>
            `<button type="button" class="btn btn-outline btn-sm" data-new-tipo="${tipo}">${label}</button>`
        )
        .join('')}
    </div>

    <div id="inv-list"></div>
  `;

  const listEl = container.querySelector('#inv-list');

  const drawList = () => {
    const filtered = filterText
      ? itens.filter((i) =>
          `${i.nome} ${i.tipo} ${i.subtipo} ${i.descricao}`.toLowerCase().includes(filterText.toLowerCase())
        )
      : itens;

    if (!filtered.length) {
      listEl.innerHTML = `
        <div class="empty-state">
          <strong>${itens.length ? 'Nenhum item encontrado.' : 'Inventário vazio.'}</strong>
          <p>Adicione equipamentos do catálogo v1.3 ou crie itens customizados acima.</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = filtered
      .map((item) => {
        const subInfo = [];
        if (item.tipo === 'arma' && item.detalhes?.dano) {
          subInfo.push(`Dano: <strong>${escapeHtml(item.detalhes.dano)}</strong>`);
          subInfo.push(`Crítico: <strong>${item.detalhes.critico_margem || 20}/x${item.detalhes.critico_multiplicador || 2}</strong>`);
        } else if (item.tipo === 'protecao' && item.detalhes?.defesa) {
          subInfo.push(`Defesa: <strong>+${item.detalhes.defesa}</strong>`);
        }
        subInfo.push(`Cat. ${ROMAN[item.categoria] ?? '0'}`);
        subInfo.push(`${item.espacos ?? 1} esp.`);

        return `
          <div class="item-card" data-item-id="${escapeHtml(item.id)}">
            <div class="item-card-header" data-toggle-card>
              <div class="item-card-title-wrap">
                <span class="item-chevron">▼</span>
                <div>
                  <div class="item-card-title">${escapeHtml(item.nome)}</div>
                  <div class="item-card-sub">${subInfo.map((s) => `<span>${s}</span>`).join('')}</div>
                </div>
              </div>
              <label title="Equipado" style="display:flex; align-items:center; gap:4px" onclick="event.stopPropagation()">
                <input type="checkbox" class="equip-checkbox" data-equip ${item.equipado ? 'checked' : ''} />
              </label>
            </div>
            <div class="item-card-body">
              ${item.subtipo ? `<div style="font-style:italic; color:var(--color-text-muted); margin-bottom:6px">${escapeHtml(item.subtipo)}</div>` : ''}
              <p style="margin:0; white-space:pre-line">${escapeHtml(item.descricao || 'Sem descrição.')}</p>
              <div class="item-card-actions">
                <button type="button" class="btn-danger-text" data-del-item>Remover</button>
                <div style="display:flex; gap:6px">
                  ${item.tipo === 'arma' ? '<button type="button" class="btn-accent-text" data-to-attack>+ Enviar p/ Combate</button>' : ''}
                  <button type="button" class="btn-accent-text" data-edit-item>Editar</button>
                </div>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-toggle-card]').forEach((h) => {
      h.addEventListener('click', () => h.parentElement.classList.toggle('open'));
    });

    listEl.querySelectorAll('[data-item-id]').forEach((card) => {
      const item = itens.find((i) => i.id === card.dataset.itemId);
      if (!item) return;

      card.querySelector('[data-equip]')?.addEventListener('change', async (e) => {
        await repository.updateItem(item.id, { equipado: e.target.checked });
        await refresh();
      });

      card.querySelector('[data-to-attack]')?.addEventListener('click', async () => {
        await repository.createAtaque(agente.id, {
          nome: item.nome,
          dano: item.detalhes?.dano || '1d6',
          critico_margem: Number(item.detalhes?.critico_margem) || 20,
          critico_multiplicador: Number(item.detalhes?.critico_multiplicador) || 2,
          ataque_bonus: 0,
          tipo_dano: item.detalhes?.tipo_dano || '',
          alcance: item.detalhes?.alcance || '-',
          pericia: item.detalhes?.pericia || 'luta',
          atributo_dano: item.detalhes?.atributo_dano || 'for',
          descricao: item.descricao || '',
        });
        alert(`"${item.nome}" adicionado à aba Combate!`);
        await refresh();
      });

      card.querySelector('[data-edit-item]')?.addEventListener('click', () => {
        openItemModal(agente.id, item.tipo, item, refresh);
      });

      card.querySelector('[data-del-item]')?.addEventListener('click', async () => {
        if (confirm(`Remover "${item.nome}" do inventário?`)) {
          await repository.deleteItem(item.id);
          await refresh();
        }
      });
    });
  };

  drawList();

  container.querySelector('#inv-filter').addEventListener('input', (e) => {
    filterText = e.target.value.trim();
    drawList();
  });

  container.querySelector('#inv-prestigio').addEventListener('change', async (e) => {
    const val = Math.max(0, Number(e.target.value) || 0);
    await saveAgentPatch({ pontos_prestigio: val }, true);
  });

  container.querySelector('#btn-inv-catalog').addEventListener('click', () => {
    openItemCatalogModal(agente.id, refresh);
  });

  container.querySelectorAll('[data-new-tipo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openItemModal(agente.id, btn.dataset.newTipo, null, refresh);
    });
  });
}

async function openItemCatalogModal(agenteId, refresh) {
  const catalog = await loadItensCatalog();

  openModal({
    title: 'Catálogo de Equipamentos (v1.3)',
    size: 'lg',
    bodyHtml: `
      <div class="tab-toolbar" style="margin-bottom:0">
        <input type="search" id="cat-item-search" placeholder="Buscar item..." />
        <select id="cat-item-tipo">
          <option value="">Todos os tipos</option>
          ${Object.entries(TIPO_LABELS)
            .map(([k, v]) => `<option value="${k}">${v}</option>`)
            .join('')}
        </select>
      </div>
      <div class="catalog-list" id="cat-item-list"></div>
    `,
    onMount: (el) => {
      const searchEl = el.querySelector('#cat-item-search');
      const tipoEl = el.querySelector('#cat-item-tipo');
      const listEl = el.querySelector('#cat-item-list');

      const draw = () => {
        const q = searchEl.value.trim().toLowerCase();
        const tipo = tipoEl.value;
        const items = catalog.filter((i) => {
          const mTipo = !tipo || i.tipo === tipo;
          const mQ = !q || `${i.nome} ${i.subtipo} ${i.descricao}`.toLowerCase().includes(q);
          return mTipo && mQ;
        });

        listEl.innerHTML = items.length
          ? items
              .map(
                (i, idx) => `
              <div class="catalog-item">
                <div>
                  <div class="catalog-item-title">${escapeHtml(i.nome)}</div>
                  <div class="catalog-item-meta">
                    ${escapeHtml(TIPO_LABELS[i.tipo] || i.tipo)} · Cat. ${ROMAN[i.categoria] ?? '0'} · ${i.espacos} espaço(s)
                  </div>
                  <p class="catalog-item-desc">${escapeHtml(i.descricao)}</p>
                </div>
                <button type="button" class="btn btn-primary btn-sm" data-add-idx="${idx}">Adicionar</button>
              </div>
            `
              )
              .join('')
          : '<div class="empty-state">Nenhum item encontrado.</div>';

        listEl.querySelectorAll('[data-add-idx]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const chosen = items[Number(btn.dataset.addIdx)];
            if (!chosen) return;
            await repository.createItem(agenteId, { ...chosen, equipado: false });
            btn.textContent = 'Adicionado ✓';
            btn.disabled = true;
            await refresh();
          });
        });
      };

      draw();
      searchEl.addEventListener('input', draw);
      tipoEl.addEventListener('change', draw);
    },
  });
}

function openItemModal(agenteId, tipoDefault, existing, refresh) {
  const item = existing || {
    nome: '',
    tipo: tipoDefault || 'geral',
    subtipo: '',
    categoria: 0,
    espacos: 1,
    equipado: false,
    detalhes: {},
    descricao: '',
  };

  openModal({
    title: existing ? 'Editar Item' : `Novo Item (${TIPO_LABELS[item.tipo] || 'Geral'})`,
    bodyHtml: `
      <form id="item-form" class="form-grid">
        <div class="form-group full">
          <label class="form-label">Nome *</label>
          <input name="nome" type="text" value="${escapeHtml(item.nome)}" required />
        </div>
        <div class="form-group">
          <label class="form-label">Tipo</label>
          <select name="tipo">
            ${Object.entries(TIPO_LABELS)
              .map(([k, v]) => `<option value="${k}" ${item.tipo === k ? 'selected' : ''}>${v}</option>`)
              .join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Subtipo</label>
          <input name="subtipo" type="text" value="${escapeHtml(item.subtipo)}" placeholder="Ex: Arma Tática, Acessório..." />
        </div>
        <div class="form-group">
          <label class="form-label">Categoria (0–IV)</label>
          <select name="categoria">
            ${[0, 1, 2, 3, 4]
              .map((c) => `<option value="${c}" ${Number(item.categoria) === c ? 'selected' : ''}>${c === 0 ? '0' : ROMAN[c]}</option>`)
              .join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Espaços</label>
          <input name="espacos" type="number" step="0.5" min="0" value="${Number(item.espacos ?? 1)}" />
        </div>
        ${
          item.tipo === 'arma'
            ? `
          <div class="form-group">
            <label class="form-label">Dano</label>
            <input name="dano" type="text" value="${escapeHtml(item.detalhes?.dano || '1d6')}" />
          </div>
          <div class="form-group">
            <label class="form-label">Crítico (Margem)</label>
            <input name="critico_margem" type="number" value="${Number(item.detalhes?.critico_margem || 20)}" />
          </div>`
            : ''
        }
        ${
          item.tipo === 'protecao'
            ? `
          <div class="form-group full">
            <label class="form-label">Bônus de Defesa (somado quando equipado)</label>
            <input name="defesa" type="number" value="${Number(item.detalhes?.defesa || 5)}" />
          </div>`
            : ''
        }
        <div class="form-group full">
          <label class="form-label">Descrição</label>
          <textarea name="descricao" rows="4">${escapeHtml(item.descricao)}</textarea>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-outline" data-close-modal>Cancelar</button>
      <button type="submit" form="item-form" class="btn btn-primary">Salvar</button>
    `,
    onMount: (el) => {
      el.querySelector('#item-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const tipo = String(fd.get('tipo') || 'geral');
        const detalhes = { ...(item.detalhes || {}) };
        if (fd.has('dano')) detalhes.dano = String(fd.get('dano') || '').trim();
        if (fd.has('critico_margem')) detalhes.critico_margem = Number(fd.get('critico_margem') || 20);
        if (fd.has('defesa')) detalhes.defesa = Number(fd.get('defesa') || 0);

        const payload = {
          nome: String(fd.get('nome') || '').trim(),
          tipo,
          subtipo: String(fd.get('subtipo') || '').trim(),
          categoria: Number(fd.get('categoria') || 0),
          espacos: Number(fd.get('espacos') || 0),
          equipado: Boolean(item.equipado),
          detalhes,
          descricao: String(fd.get('descricao') || '').trim(),
        };

        if (existing) {
          await repository.updateItem(existing.id, payload);
        } else {
          await repository.createItem(agenteId, payload);
        }
        closeModal();
        await refresh();
      });
    },
  });
}
