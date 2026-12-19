/**
 * Aba 4 — INVENTÁRIO (Prestígio, Patente, Limite de Itens/Crédito, Carga/Sobrecarga e CRUD)
 */

import { calcPatente } from '../rules/ordem-v13.js';
import { repository } from '../services/repository.js';
import { runWithButtonLock, runWithKeyLock } from '../utils/asyncLock.js';
import { closeModal, escapeHtml, openModal, showErrorToast } from '../utils/modal.js';
import { toSafeNumber } from '../utils/sanitize.js';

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
          const safeMargem = toSafeNumber(item.detalhes.critico_margem, 20, { min: 1, max: 20, integer: true });
          const safeMult = toSafeNumber(item.detalhes.critico_multiplicador, 2, { min: 2, max: 10, integer: true });
          subInfo.push(`Dano: <strong>${escapeHtml(item.detalhes.dano)}</strong>`);
          subInfo.push(`Crítico: <strong>${safeMargem}/x${safeMult}</strong>`);
        } else if (item.tipo === 'protecao' && item.detalhes?.defesa) {
          const safeDef = toSafeNumber(item.detalhes.defesa, 0, { integer: true });
          subInfo.push(`Defesa: <strong>+${safeDef}</strong>`);
        }
        const safeCat = toSafeNumber(item.categoria, 0, { min: 0, max: 4, integer: true });
        const safeEsp = toSafeNumber(item.espacos, 1, { min: 0 });
        subInfo.push(`Cat. ${ROMAN[safeCat] ?? '0'}`);
        subInfo.push(`${safeEsp} esp.`);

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
        try {
          await repository.updateItem(item.id, { equipado: e.target.checked });
          await refresh();
        } catch (err) {
          e.target.checked = !e.target.checked;
          showErrorToast(err.message || 'Não foi possível atualizar o item.', 'Erro ao Salvar');
        }
      });

      const toAtkBtn = card.querySelector('[data-to-attack]');
      toAtkBtn?.addEventListener('click', async () => {
        await runWithButtonLock(toAtkBtn, () =>
          runWithKeyLock(`item:to-attack:${item.id}`, async () => {
            try {
              await repository.createAtaque(agente.id, {
                nome: item.nome,
                dano: item.detalhes?.dano || '1d6',
                critico_margem: toSafeNumber(item.detalhes?.critico_margem, 20, { min: 1, max: 20, integer: true }),
                critico_multiplicador: toSafeNumber(item.detalhes?.critico_multiplicador, 2, { min: 2, max: 10, integer: true }),
                ataque_bonus: 0,
                tipo_dano: item.detalhes?.tipo_dano || '',
                alcance: item.detalhes?.alcance || '-',
                pericia: item.detalhes?.pericia || 'luta',
                atributo_dano: item.detalhes?.atributo_dano || 'for',
                descricao: item.descricao || '',
              });
              await refresh();
              alert(`"${item.nome}" adicionado à aba Combate!`);
            } catch (err) {
              showErrorToast(err.message || 'Não foi possível adicionar o ataque.', 'Erro ao Salvar');
            }
          })
        );
      });

      card.querySelector('[data-edit-item]')?.addEventListener('click', () => {
        openItemModal(agente.id, item.tipo, item, refresh);
      });

      const delItemBtn = card.querySelector('[data-del-item]');
      delItemBtn?.addEventListener('click', async () => {
        await runWithButtonLock(delItemBtn, () =>
          runWithKeyLock(`item:delete:${item.id}`, async () => {
            if (confirm(`Remover "${item.nome}" do inventário?`)) {
              try {
                await repository.deleteItem(item.id);
                await refresh();
              } catch (err) {
                showErrorToast(err.message || 'Não foi possível remover o item.', 'Erro ao Salvar');
              }
            }
          })
        );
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

      <div class="catalog-acc-list" id="cat-item-list"></div>
    `,
    onMount: (el) => {
      const searchEl = el.querySelector('#cat-item-search');
      const listEl = el.querySelector('#cat-item-list');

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
          const safeDef = toSafeNumber(item.detalhes.defesa, 0, { integer: true });
          parts.push(`<span><span class="catalog-meta-label">Defesa:</span> +${safeDef}</span>`);
        }
        const safeEsp = toSafeNumber(item.espacos, 1, { min: 0 });
        parts.push(`<span><span class="catalog-meta-label">Espaços:</span> ${safeEsp}</span>`);
        if (item.detalhes?.municao) {
          parts.push(`<span><span class="catalog-meta-label">Munição:</span> ${escapeHtml(item.detalhes.municao)}</span>`);
        }
        return parts.join('');
      };

      const draw = () => {
        const q = searchText.trim().toLowerCase();
        const pool = sourceMode === 'oficial' ? catalog : agentItens;
        const items = pool.filter((i) => {
          const mTipo = i.tipo === activeTipo;
          const mQ = !q || `${i.nome} ${i.subtipo || ''} ${i.descricao || ''}`.toLowerCase().includes(q);
          return mTipo && mQ;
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
            await runWithButtonLock(btn, async () => {
              const { id: _id, agente_id: _aid, ...clean } = chosen;
              try {
                await repository.createItem(agenteId, { ...clean, equipado: false });
                await refresh();
                btn.textContent = '✓';
                setTimeout(() => { if (btn.isConnected) btn.textContent = '+'; }, 900);
              } catch (err) {
                showErrorToast(err.message || 'Não foi possível adicionar o item.', 'Erro ao Salvar');
              }
            });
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

  let currentTipo = TIPO_LABELS[item.tipo] ? item.tipo : 'geral';

  // Preserva valores temporários em memória caso o usuário alterne entre tipos antes de salvar
  const tempDetalhes = {
    arma: {
      dano: item.detalhes?.dano ?? '1d6',
      critico_margem: toSafeNumber(item.detalhes?.critico_margem, 20, { min: 1, max: 20, integer: true }),
      critico_multiplicador: toSafeNumber(item.detalhes?.critico_multiplicador, 2, { min: 2, max: 10, integer: true }),
      alcance: item.detalhes?.alcance ?? '-',
      tipo_dano: item.detalhes?.tipo_dano ?? '',
      pericia: item.detalhes?.pericia || 'luta',
      atributo_dano: item.detalhes?.atributo_dano || 'for',
    },
    protecao: {
      defesa: toSafeNumber(item.detalhes?.defesa, 5, { min: -99, max: 99, integer: true }),
    },
  };

  const renderTypeSpecificHtml = (tipo) => {
    if (tipo === 'arma') {
      const a = tempDetalhes.arma;
      const periciaOpts = [
        { val: 'luta', label: 'Luta' },
        { val: 'pontaria', label: 'Pontaria' },
        { val: 'ocultismo', label: 'Ocultismo' },
        { val: 'atletismo', label: 'Atletismo' },
      ]
        .map((o) => `<option value="${o.val}" ${a.pericia === o.val ? 'selected' : ''}>${o.label}</option>`)
        .join('');

      const attrDanoOpts = [
        { val: 'for', label: 'Força' },
        { val: 'agi', label: 'Agilidade' },
        { val: 'int', label: 'Intelecto' },
        { val: 'pre', label: 'Presença' },
        { val: 'vig', label: 'Vigor' },
        { val: 'nenhum', label: 'Nenhum' },
      ]
        .map((o) => `<option value="${o.val}" ${a.atributo_dano === o.val ? 'selected' : ''}>${o.label}</option>`)
        .join('');

      return `
        <div class="form-group">
          <label class="form-label">Dano</label>
          <input name="dano" type="text" value="${escapeHtml(a.dano)}" placeholder="Ex: 1d10" />
        </div>
        <div class="form-group">
          <label class="form-label">Tipo de Dano</label>
          <input name="tipo_dano" type="text" value="${escapeHtml(a.tipo_dano)}" placeholder="Corte, Balístico, Impacto..." />
        </div>
        <div class="form-group">
          <label class="form-label">Crítico (Margem)</label>
          <input name="critico_margem" type="number" min="1" max="20" value="${a.critico_margem}" />
        </div>
        <div class="form-group">
          <label class="form-label">Multiplicador Crítico (x)</label>
          <input name="critico_multiplicador" type="number" min="2" max="10" value="${a.critico_multiplicador}" />
        </div>
        <div class="form-group">
          <label class="form-label">Perícia</label>
          <select name="pericia">${periciaOpts}</select>
        </div>
        <div class="form-group">
          <label class="form-label">Atributo no Dano</label>
          <select name="atributo_dano">${attrDanoOpts}</select>
        </div>
        <div class="form-group full">
          <label class="form-label">Alcance</label>
          <input name="alcance" type="text" value="${escapeHtml(a.alcance)}" placeholder="-, Curto, Médio..." />
        </div>
      `;
    }

    if (tipo === 'protecao') {
      const p = tempDetalhes.protecao;
      return `
        <div class="form-group full">
          <label class="form-label">Bônus de Defesa (somado quando equipado)</label>
          <input name="defesa" type="number" value="${p.defesa}" />
        </div>
      `;
    }

    return '';
  };

  openModal({
    title: existing ? 'Editar Item' : `Novo Item (${TIPO_LABELS[currentTipo] || 'Geral'})`,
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
              .map(([k, v]) => `<option value="${k}" ${currentTipo === k ? 'selected' : ''}>${v}</option>`)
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
          <input name="espacos" type="number" step="0.5" min="0" value="${toSafeNumber(item.espacos, 1, { min: 0 })}" />
        </div>
        <div id="item-type-fields" class="form-grid full ${currentTipo === 'arma' || currentTipo === 'protecao' ? '' : 'hidden'}">
          ${renderTypeSpecificHtml(currentTipo)}
        </div>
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
      const form = el.querySelector('#item-form');
      const tipoSelect = form.querySelector('select[name="tipo"]');
      const typeFieldsWrap = form.querySelector('#item-type-fields');
      const titleEl = el.querySelector('.modal-title');

      const captureTypeFields = (tipo) => {
        if (tipo === 'arma') {
          const danoEl = typeFieldsWrap.querySelector('[name="dano"]');
          const margemEl = typeFieldsWrap.querySelector('[name="critico_margem"]');
          const multEl = typeFieldsWrap.querySelector('[name="critico_multiplicador"]');
          const alcanceEl = typeFieldsWrap.querySelector('[name="alcance"]');
          const tipoDanoEl = typeFieldsWrap.querySelector('[name="tipo_dano"]');
          const periciaEl = typeFieldsWrap.querySelector('[name="pericia"]');
          const attrDanoEl = typeFieldsWrap.querySelector('[name="atributo_dano"]');
          if (danoEl) tempDetalhes.arma.dano = danoEl.value;
          if (margemEl) tempDetalhes.arma.critico_margem = toSafeNumber(margemEl.value, 20, { min: 1, max: 20, integer: true });
          if (multEl) tempDetalhes.arma.critico_multiplicador = toSafeNumber(multEl.value, 2, { min: 2, max: 10, integer: true });
          if (alcanceEl) tempDetalhes.arma.alcance = alcanceEl.value;
          if (tipoDanoEl) tempDetalhes.arma.tipo_dano = tipoDanoEl.value;
          if (periciaEl) tempDetalhes.arma.pericia = periciaEl.value;
          if (attrDanoEl) tempDetalhes.arma.atributo_dano = attrDanoEl.value;
        } else if (tipo === 'protecao') {
          const defEl = typeFieldsWrap.querySelector('[name="defesa"]');
          if (defEl) tempDetalhes.protecao.defesa = toSafeNumber(defEl.value, 0, { min: -99, max: 99, integer: true });
        }
      };

      tipoSelect.addEventListener('change', () => {
        captureTypeFields(currentTipo);
        currentTipo = TIPO_LABELS[tipoSelect.value] ? tipoSelect.value : 'geral';
        const html = renderTypeSpecificHtml(currentTipo);
        typeFieldsWrap.innerHTML = html;
        typeFieldsWrap.classList.toggle('hidden', !html);
        if (!existing && titleEl) {
          titleEl.textContent = `Novo Item (${TIPO_LABELS[currentTipo] || 'Geral'})`;
        }
      });

      const submitBtn = el.querySelector('button[type="submit"][form="item-form"]');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        await runWithButtonLock(submitBtn, () =>
          runWithKeyLock(`item:save:${existing?.id || 'new'}`, async () => {
            captureTypeFields(currentTipo);
            const fd = new FormData(form);
            const tipo = TIPO_LABELS[String(fd.get('tipo'))] ? String(fd.get('tipo')) : 'geral';

            let detalhes = {};
            if (tipo === 'arma') {
              detalhes = {
                dano: String(tempDetalhes.arma.dano || '1d6').trim() || '1d6',
                critico_margem: toSafeNumber(tempDetalhes.arma.critico_margem, 20, { min: 1, max: 20, integer: true }),
                critico_multiplicador: toSafeNumber(tempDetalhes.arma.critico_multiplicador, 2, { min: 2, max: 10, integer: true }),
                alcance: String(tempDetalhes.arma.alcance || '-').trim() || '-',
                tipo_dano: String(tempDetalhes.arma.tipo_dano || '').trim(),
                pericia: tempDetalhes.arma.pericia || 'luta',
                atributo_dano: tempDetalhes.arma.atributo_dano || 'for',
              };
              if (item.tipo === 'arma' && item.detalhes?.municao) {
                detalhes.municao = item.detalhes.municao;
              }
            } else if (tipo === 'protecao') {
              detalhes = {
                defesa: toSafeNumber(tempDetalhes.protecao.defesa, 0, { min: -99, max: 99, integer: true }),
              };
            }

            const payload = {
              nome: String(fd.get('nome') || '').trim(),
              tipo,
              subtipo: String(fd.get('subtipo') || '').trim(),
              categoria: toSafeNumber(fd.get('categoria'), 0, { min: 0, max: 4, integer: true }),
              espacos: toSafeNumber(fd.get('espacos'), 0, { min: 0 }),
              equipado: Boolean(item.equipado),
              detalhes,
              descricao: String(fd.get('descricao') || '').trim(),
            };

            try {
              if (existing) {
                await repository.updateItem(existing.id, payload);
              } else {
                await repository.createItem(agenteId, payload);
              }
              closeModal();
              await refresh();
            } catch (err) {
              showErrorToast(err.message || 'Não foi possível salvar o item.', 'Erro ao Salvar');
            }
          })
        );
      });
    },
  });
}
