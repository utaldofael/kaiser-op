/**
 * Aba 4 — INVENTÁRIO (Prestígio, Patente, Limite de Itens/Crédito, Carga/Sobrecarga e CRUD)
 */

import { PATENTES, calcPatente } from '../rules/ordem-v13.js';
import { repository } from '../services/repository.js';
import { showNoticeToast } from '../utils/image.js';
import { closeModal, escapeHtml, openModal } from '../utils/modal.js';

const ARMA_ALCANCES = [
  { value: '-', label: '- (Corpo a corpo)' },
  { value: 'Curto', label: 'Curto' },
  { value: 'Médio', label: 'Médio' },
  { value: 'Longo', label: 'Longo' },
  { value: 'Extremo', label: 'Extremo' },
];

async function syncWeaponWithCombate(agenteId, item, equipado) {
  if (!item || item.tipo !== 'arma') return;
  const ataques = await repository.listAtaques(agenteId);
  const linked = ataques.find((a) => a.source_item_id === item.id);

  if (equipado) {
    const attackPayload = {
      source_item_id: item.id,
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
    };
    if (linked) {
      await repository.updateAtaque(linked.id, attackPayload);
    } else {
      await repository.createAtaque(agenteId, attackPayload);
      showNoticeToast('Arma equipada', `"${item.nome}" adicionada à aba Combate.`);
    }
  } else if (linked) {
    await repository.deleteAtaque(linked.id);
    showNoticeToast('Arma desequipada', `"${item.nome}" removida da aba Combate.`);
  }
}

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
          <select id="inv-patente" class="inv-patente-select" aria-label="Patente">
            ${[...PATENTES]
              .reverse()
              .map(
                (p) =>
                  `<option value="${p.minPrestigio}" ${patente.nome === p.nome ? 'selected' : ''}>${escapeHtml(p.nome)}</option>`
              )
              .join('')}
          </select>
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

        const detailParts = [];
        detailParts.push(`<span><span class="catalog-meta-label">Categoria:</span> ${ROMAN[item.categoria] ?? '0'}</span>`);
        if (item.detalhes?.dano) {
          detailParts.push(`<span><span class="catalog-meta-label">Dano:</span> ${escapeHtml(item.detalhes.dano)}</span>`);
        }
        if (item.detalhes?.critico_margem || item.detalhes?.critico_multiplicador) {
          const m = item.detalhes.critico_margem;
          const x = item.detalhes.critico_multiplicador;
          const critTxt = m && m < 20 ? `${m}/x${x || 2}` : `x${x || 2}`;
          detailParts.push(`<span><span class="catalog-meta-label">Crítico:</span> ${escapeHtml(critTxt)}</span>`);
        }
        if (item.detalhes?.alcance && item.detalhes.alcance !== '-') {
          detailParts.push(`<span><span class="catalog-meta-label">Alcance:</span> ${escapeHtml(item.detalhes.alcance)}</span>`);
        }
        if (item.detalhes?.tipo_dano) {
          detailParts.push(`<span><span class="catalog-meta-label">Tipo:</span> ${escapeHtml(item.detalhes.tipo_dano)}</span>`);
        }
        if (item.detalhes?.defesa) {
          detailParts.push(`<span><span class="catalog-meta-label">Defesa:</span> +${Number(item.detalhes.defesa)}</span>`);
        }
        detailParts.push(`<span><span class="catalog-meta-label">Espaços:</span> ${item.espacos ?? 1}</span>`);
        if (item.detalhes?.municao) {
          detailParts.push(`<span><span class="catalog-meta-label">Munição:</span> ${escapeHtml(item.detalhes.municao)}</span>`);
        }

        return `
          <div class="item-card" data-item-id="${escapeHtml(item.id)}">
            <div class="item-card-header" data-toggle-card>
              <div class="item-card-title-wrap">
                <span class="item-chevron">⌄</span>
                <div style="min-width:0">
                  <div class="item-card-title">${escapeHtml(item.nome)}</div>
                  <div class="item-card-sub">${subInfo.map((s) => `<span>${s}</span>`).join('')}</div>
                </div>
              </div>
              <label title="Equipado" style="display:flex; align-items:center; gap:4px" onclick="event.stopPropagation()">
                <input type="checkbox" class="equip-checkbox" data-equip ${item.equipado ? 'checked' : ''} />
              </label>
            </div>
            <div class="item-card-body">
              ${item.subtipo ? `<div style="font-style:italic; color:var(--color-text-muted); margin-bottom:8px; font-size:12px">${escapeHtml(item.subtipo)}</div>` : ''}
              <div class="inv-detail-grid">${detailParts.join('')}</div>
              <p style="margin:0; white-space:pre-line; line-height:1.55">${escapeHtml(item.descricao || 'Sem descrição.')}</p>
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
        const checked = e.target.checked;
        const updated = await repository.updateItem(item.id, { equipado: checked });
        await syncWeaponWithCombate(agente.id, updated || item, checked);
        await refresh();
      });

      card.querySelector('[data-to-attack]')?.addEventListener('click', async () => {
        const updated = await repository.updateItem(item.id, { equipado: true });
        await syncWeaponWithCombate(agente.id, updated || item, true);
        await refresh();
      });

      card.querySelector('[data-edit-item]')?.addEventListener('click', () => {
        openItemModal(agente.id, item.tipo, item, refresh);
      });

      card.querySelector('[data-del-item]')?.addEventListener('click', async () => {
        if (confirm(`Remover "${item.nome}" do inventário?`)) {
          await syncWeaponWithCombate(agente.id, item, false);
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

  container.querySelector('#inv-patente').addEventListener('change', async (e) => {
    const basePrestigio = Number(e.target.value) || 0;
    await saveAgentPatch({ pontos_prestigio: basePrestigio }, true);
  });

  container.querySelector('#btn-inv-catalog').addEventListener('click', () => {
    openItemCatalogModal(agente.id, itens, refresh);
  });

  container.querySelectorAll('[data-new-tipo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openItemModal(agente.id, btn.dataset.newTipo, null, refresh);
    });
  });
}

const ITEM_TABS = [
  { id: 'arma', label: 'Armas' },
  { id: 'municao', label: 'Munições' },
  { id: 'protecao', label: 'Proteções' },
  { id: 'geral', label: 'Geral' },
  { id: 'amaldicoado', label: 'Itens Amaldiçoados' },
];

async function openItemCatalogModal(agenteId, agentItens, refresh) {
  const catalog = await loadItensCatalog();
  let sourceMode = 'oficial'; // 'oficial' | 'meus'
  let activeTipo = 'arma';
  let searchText = '';
  const filters = {
    proficiencia: '',
    tipoArma: '',
    empunhadura: '',
    categoria: '',
  };

  openModal({
    title: 'Adicionar Itens',
    size: 'lg',
    bodyHtml: `
      <div class="catalog-segmented" role="tablist">
        <button type="button" class="catalog-seg-btn active" data-seg="oficial">Itens</button>
        <button type="button" class="catalog-seg-btn" data-seg="meus">Meus Itens</button>
      </div>

      <div class="catalog-tabs" role="tablist">
        ${ITEM_TABS.map(
          (t) =>
            `<button type="button" class="catalog-tab-btn ${t.id === activeTipo ? 'active' : ''}" data-cat-tab="${t.id}">${t.label}</button>`
        ).join('')}
      </div>

      <div class="catalog-search-wrap">
        <span class="catalog-search-icon" aria-hidden="true">🔍</span>
        <input type="search" id="cat-item-search" placeholder="Buscar" aria-label="Buscar itens" />
      </div>

      <div class="catalog-filters-bar" id="cat-item-filters">
        <select class="catalog-filter-select" id="flt-proficiencia" data-weapon-only aria-label="Filtrar por Proficiência">
          <option value="">Proficiência: Todas</option>
          <option value="Armas Simples">Armas Simples</option>
          <option value="Armas Táticas">Armas Táticas</option>
          <option value="Armas Pesadas">Armas Pesadas</option>
        </select>

        <select class="catalog-filter-select" id="flt-tipo-arma" data-weapon-only aria-label="Filtrar por Tipo">
          <option value="">Tipo: Todos</option>
          <option value="Corpo a Corpo">Corpo a Corpo</option>
          <option value="Arremesso">Arremesso</option>
          <option value="Disparo">Disparo</option>
          <option value="Fogo">Fogo</option>
        </select>

        <select class="catalog-filter-select" id="flt-empunhadura" data-weapon-only aria-label="Filtrar por Empunhadura">
          <option value="">Empunhadura: Todas</option>
          <option value="Leve">Leve</option>
          <option value="Uma Mão">Uma Mão</option>
          <option value="Duas Mãos">Duas Mãos</option>
        </select>

        <select class="catalog-filter-select" id="flt-categoria" aria-label="Filtrar por Categoria">
          <option value="">Categoria: Todas</option>
          <option value="0">Categoria 0</option>
          <option value="1">Categoria I</option>
          <option value="2">Categoria II</option>
          <option value="3">Categoria III</option>
          <option value="4">Categoria IV</option>
        </select>

        <button type="button" class="btn-accent-text hidden" id="btn-clear-item-filters">Limpar</button>
      </div>

      <div class="catalog-acc-list" id="cat-item-list"></div>
    `,
    onMount: (el) => {
      const searchEl = el.querySelector('#cat-item-search');
      const listEl = el.querySelector('#cat-item-list');
      const fltProf = el.querySelector('#flt-proficiencia');
      const fltTipo = el.querySelector('#flt-tipo-arma');
      const fltEmp = el.querySelector('#flt-empunhadura');
      const fltCat = el.querySelector('#flt-categoria');
      const btnClear = el.querySelector('#btn-clear-item-filters');

      const syncFilterUI = () => {
        const isArma = activeTipo === 'arma';
        el.querySelectorAll('[data-weapon-only]').forEach((node) => {
          node.classList.toggle('hidden', !isArma);
        });

        fltProf.value = filters.proficiencia;
        fltTipo.value = filters.tipoArma;
        fltEmp.value = filters.empunhadura;
        fltCat.value = filters.categoria;

        fltProf.classList.toggle('is-active', Boolean(filters.proficiencia));
        fltTipo.classList.toggle('is-active', Boolean(filters.tipoArma));
        fltEmp.classList.toggle('is-active', Boolean(filters.empunhadura));
        fltCat.classList.toggle('is-active', Boolean(filters.categoria));

        const hasActive = isArma
          ? Boolean(filters.proficiencia || filters.tipoArma || filters.empunhadura || filters.categoria)
          : Boolean(filters.categoria);
        btnClear.classList.toggle('hidden', !hasActive);
      };

      const buildItemMeta = (item) => {
        const parts = [];
        parts.push(`<span><span class="catalog-meta-label">Categoria:</span> ${ROMAN[item.categoria] ?? '0'}</span>`);
        if (item.detalhes?.dano) {
          parts.push(`<span><span class="catalog-meta-label">Dano:</span> ${escapeHtml(item.detalhes.dano)}</span>`);
        }
        if (item.detalhes?.critico_margem || item.detalhes?.critico_multiplicador) {
          const m = item.detalhes.critico_margem;
          const x = item.detalhes.critico_multiplicador;
          const critTxt = m && m < 20 ? `${m}/x${x || 2}` : `x${x || 2}`;
          parts.push(`<span><span class="catalog-meta-label">Crítico:</span> ${escapeHtml(critTxt)}</span>`);
        }
        if (item.detalhes?.alcance && item.detalhes.alcance !== '-') {
          parts.push(`<span><span class="catalog-meta-label">Alcance:</span> ${escapeHtml(item.detalhes.alcance)}</span>`);
        }
        if (item.detalhes?.tipo_dano) {
          parts.push(`<span><span class="catalog-meta-label">Tipo:</span> ${escapeHtml(item.detalhes.tipo_dano)}</span>`);
        }
        if (item.detalhes?.defesa) {
          parts.push(`<span><span class="catalog-meta-label">Defesa:</span> +${item.detalhes.defesa}</span>`);
        }
        parts.push(`<span><span class="catalog-meta-label">Espaços:</span> ${item.espacos ?? 1}</span>`);
        if (item.detalhes?.municao) {
          parts.push(`<span><span class="catalog-meta-label">Munição:</span> ${escapeHtml(item.detalhes.municao)}</span>`);
        }
        return parts.join('');
      };

      const draw = () => {
        syncFilterUI();
        const q = searchText.trim().toLowerCase();
        const pool = sourceMode === 'oficial' ? catalog : agentItens;
        const items = pool.filter((i) => {
          if (i.tipo !== activeTipo) return false;
          if (filters.categoria !== '' && String(i.categoria ?? 0) !== filters.categoria) {
            return false;
          }
          if (activeTipo === 'arma') {
            const sub = String(i.subtipo || '');
            const subLow = sub.toLowerCase();
            const descLow = String(i.descricao || '').toLowerCase();

            if (filters.proficiencia && !subLow.includes(filters.proficiencia.toLowerCase())) {
              return false;
            }
            if (filters.tipoArma) {
              if (filters.tipoArma === 'Arremesso') {
                if (!subLow.includes('arremesso') && !descLow.includes('pode ser arremessada')) {
                  return false;
                }
              } else if (!subLow.includes(filters.tipoArma.toLowerCase())) {
                return false;
              }
            }
            if (filters.empunhadura && !subLow.includes(filters.empunhadura.toLowerCase())) {
              return false;
            }
          }
          const mQ = !q || `${i.nome} ${i.subtipo || ''} ${i.descricao || ''}`.toLowerCase().includes(q);
          return mQ;
        });

        if (!items.length) {
          listEl.innerHTML =
            sourceMode === 'meus'
              ? `<div class="empty-state"><strong>Nenhum item seu nesta categoria.</strong><p>Crie um item customizado usando os botões "Novo" na aba Inventário.</p></div>`
              : `<div class="empty-state">Nenhum item encontrado nesta categoria.</div>`;
          return;
        }

        listEl.innerHTML = items
          .map(
            (item, idx) => `
          <div class="catalog-acc-card">
            <div class="catalog-acc-head" data-acc-toggle>
              <div class="catalog-acc-left">
                <span class="catalog-acc-chevron">⌄</span>
                <div style="min-width:0">
                  <div class="catalog-acc-title-line">
                    <span class="catalog-acc-title">${escapeHtml(item.nome)}</span>
                    ${item.subtipo ? `<span class="catalog-acc-sub">${escapeHtml(item.subtipo)}</span>` : ''}
                  </div>
                  <div class="catalog-acc-meta">${buildItemMeta(item)}</div>
                </div>
              </div>
              <button
                type="button"
                class="catalog-add-btn"
                data-add-idx="${idx}"
                title="Adicionar à ficha"
                aria-label="Adicionar ${escapeHtml(item.nome)}"
                onclick="event.stopPropagation()"
              >+</button>
            </div>
            <div class="catalog-acc-body">${escapeHtml(item.descricao || 'Sem descrição.')}</div>
          </div>
        `
          )
          .join('');

        listEl.querySelectorAll('[data-acc-toggle]').forEach((head) => {
          head.addEventListener('click', () => head.parentElement.classList.toggle('open'));
        });

        listEl.querySelectorAll('[data-add-idx]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const chosen = items[Number(btn.dataset.addIdx)];
            if (!chosen) return;
            const { id: _id, agente_id: _aid, ...clean } = structuredClone(chosen);
            const created = await repository.createItem(agenteId, { ...clean, equipado: false });
            agentItens = [...agentItens, created];
            btn.textContent = '✓';
            showNoticeToast('Item adicionado', `"${created.nome}" foi adicionado ao inventário.`);
            setTimeout(() => { btn.textContent = '+'; }, 900);
            await refresh();
          });
        });
      };

      el.querySelectorAll('[data-seg]').forEach((btn) => {
        btn.addEventListener('click', () => {
          sourceMode = btn.dataset.seg;
          el.querySelectorAll('[data-seg]').forEach((b) => b.classList.toggle('active', b === btn));
          draw();
        });
      });

      el.querySelectorAll('[data-cat-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeTipo = btn.dataset.catTab;
          el.querySelectorAll('[data-cat-tab]').forEach((b) => b.classList.toggle('active', b === btn));
          draw();
        });
      });

      fltProf.addEventListener('change', (e) => {
        filters.proficiencia = e.target.value;
        draw();
      });

      fltTipo.addEventListener('change', (e) => {
        filters.tipoArma = e.target.value;
        draw();
      });

      fltEmp.addEventListener('change', (e) => {
        filters.empunhadura = e.target.value;
        draw();
      });

      fltCat.addEventListener('change', (e) => {
        filters.categoria = e.target.value;
        draw();
      });

      btnClear.addEventListener('click', () => {
        filters.proficiencia = '';
        filters.tipoArma = '';
        filters.empunhadura = '';
        filters.categoria = '';
        draw();
      });

      searchEl.addEventListener('input', (e) => {
        searchText = e.target.value;
        draw();
      });

      draw();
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
            <input name="critico_margem" type="number" min="1" max="20" value="${Number(item.detalhes?.critico_margem || 20)}" />
          </div>
          <div class="form-group">
            <label class="form-label">Multiplicador Crítico (x)</label>
            <input name="critico_multiplicador" type="number" min="2" max="6" value="${Number(item.detalhes?.critico_multiplicador || 2)}" />
          </div>
          <div class="form-group">
            <label class="form-label">Alcance</label>
            <select name="alcance">
              ${ARMA_ALCANCES.map(
                (o) =>
                  `<option value="${o.value}" ${o.value.toLowerCase() === String(item.detalhes?.alcance || '-').toLowerCase() ? 'selected' : ''}>${o.label}</option>`
              ).join('')}
            </select>
          </div>`
            : ''
        }
        ${
          item.tipo === 'protecao' || item.tipo === 'amaldicoado' || item.tipo === 'geral'
            ? `
          <div class="form-group full">
            <label class="form-label">Bônus de Defesa (somado em Equip. quando equipado)</label>
            <input name="defesa" type="number" min="0" value="${Number(item.detalhes?.defesa ?? (item.tipo === 'protecao' ? 5 : 0))}" />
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
        if (fd.has('critico_multiplicador')) detalhes.critico_multiplicador = Number(fd.get('critico_multiplicador') || 2);
        if (fd.has('alcance')) detalhes.alcance = String(fd.get('alcance') || '-');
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
          const updated = await repository.updateItem(existing.id, payload);
          if (updated?.equipado && updated?.tipo === 'arma') {
            await syncWeaponWithCombate(agenteId, updated, true);
          }
        } else {
          await repository.createItem(agenteId, payload);
        }
        closeModal();
        await refresh();
      });
    },
  });
}
