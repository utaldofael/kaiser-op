/**
 * Aba 2 — HABILIDADES (Filtro, catálogo oficial + habilidades customizadas)
 */

import { CLASSES } from '../rules/ordem-v13.js';
import { captureRepositoryContext, repository } from '../services/repository.js';
import { runWithButtonLock, runWithKeyLock } from '../utils/asyncLock.js';
import { closeModal, escapeHtml, openModal, showErrorToast } from '../utils/modal.js';

let habilidadesCatalog = null;
let origensPoderesCache = null;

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

async function loadOrigensPoderes() {
  if (origensPoderesCache) return origensPoderesCache;
  try {
    const res = await fetch('./data/origens.json');
    const origens = await res.json();
    origensPoderesCache = origens.map((o) => ({
      nome: o.poder,
      subtipo: `Origem: ${o.nome}`,
      categoria: 'Origem',
      descricao: o.poderDescricao || o.descricao || '',
    }));
  } catch {
    origensPoderesCache = [];
  }
  return origensPoderesCache;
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
      .map((hab) => {
        const isParanormal = hab.categoria === 'Paranormal' && hab.nome.toLowerCase() !== 'aprender ritual';
        const hasAfinidade = Boolean(hab.afinidade);
        const bodyId = `hab-body-${escapeHtml(hab.id)}`;
        return `
        <div class="item-card" data-hab-id="${escapeHtml(hab.id)}">
          <div class="item-card-header">
            <button
              type="button"
              class="item-card-title-wrap accordion-trigger"
              data-toggle-card
              aria-expanded="false"
              aria-controls="${bodyId}"
            >
              <span class="item-chevron" aria-hidden="true">⌄</span>
              <div>
                <div class="item-card-title">${escapeHtml(hab.nome)}</div>
                <div class="item-card-sub">
                  <span>${escapeHtml(hab.categoria || 'Geral')}${hab.elemento ? ` · ${escapeHtml(hab.elemento)}` : ''}</span>
                  ${hasAfinidade ? '<span class="badge badge-accent">Afinidade</span>' : ''}
                </div>
              </div>
            </button>
            <div style="display:flex; align-items:center; gap:6px">
              ${
                isParanormal
                  ? `<label class="afinidade-toggle ${hasAfinidade ? 'is-active' : ''}" title="Ativar/desativar efeito de Afinidade">
                      <input type="checkbox" data-toggle-afinidade ${hasAfinidade ? 'checked' : ''} />
                      <span>Afinidade</span>
                    </label>`
                  : `<span class="badge">${hab.fonte === 'oficial' ? 'v1.3' : 'Custom'}</span>`
              }
            </div>
          </div>
          <div class="item-card-body" id="${bodyId}">
            <p style="margin:0; white-space:pre-line">${escapeHtml(hab.descricao || 'Sem descrição.')}</p>
            <div class="item-card-actions">
              <button type="button" class="btn-danger-text" data-del-hab>Remover</button>
              <button type="button" class="btn-accent-text" data-edit-hab>Editar</button>
            </div>
          </div>
        </div>
      `;
      })
      .join('');

    listEl.querySelectorAll('[data-toggle-card]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const card = btn.closest('.item-card');
        if (!card) return;
        const isOpen = card.classList.toggle('open');
        btn.setAttribute('aria-expanded', String(isOpen));
      });
    });

    listEl.querySelectorAll('[data-hab-id]').forEach((card) => {
      const hab = habilidades.find((h) => h.id === card.dataset.habId);
      if (!hab) return;

      card.querySelector('[data-toggle-afinidade]')?.addEventListener('change', async (e) => {
        const input = e.target;
        const nextChecked = Boolean(input.checked);
        await runWithButtonLock(input, () =>
          runWithKeyLock(`hab:afinidade:${hab.id}`, async () => {
            const repoCtx = captureRepositoryContext();
            try {
              await repository.updateHabilidade(hab.id, { afinidade: nextChecked });
              if (!repoCtx.isValid()) return;
              await refresh();
            } catch (err) {
              if (!repoCtx.isValid()) return;
              input.checked = !nextChecked;
              showErrorToast(err.message || 'Não foi possível atualizar a afinidade.', 'Erro ao Salvar');
            }
          })
        );
      });

      card.querySelector('[data-edit-hab]')?.addEventListener('click', () => {
        openHabilidadeModal(agente.id, hab, refresh);
      });

      const delHabBtn = card.querySelector('[data-del-hab]');
      delHabBtn?.addEventListener('click', async () => {
        await runWithButtonLock(delHabBtn, () =>
          runWithKeyLock(`hab:delete:${hab.id}`, async () => {
            if (confirm(`Remover habilidade "${hab.nome}"?`)) {
              const repoCtx = captureRepositoryContext();
              try {
                await repository.deleteHabilidade(hab.id);
                if (!repoCtx.isValid()) return;
                await refresh();
              } catch (err) {
                if (!repoCtx.isValid()) return;
                showErrorToast(err.message || 'Não foi possível remover a habilidade.', 'Erro ao Salvar');
              }
            }
          })
        );
      });
    });
  };

  drawList();

  container.querySelector('#hab-filter').addEventListener('input', (e) => {
    filterText = e.target.value.trim();
    drawList();
  });

  container.querySelector('#btn-hab-catalog').addEventListener('click', () => {
    openHabilidadeCatalogModal(agente.id, habilidades, refresh);
  });

  container.querySelector('#btn-hab-custom').addEventListener('click', () => {
    openHabilidadeModal(agente.id, null, refresh);
  });
}

const HAB_TABS = [
  { id: 'Combatente', label: 'Combatente' },
  { id: 'Especialista', label: 'Especialista' },
  { id: 'Ocultista', label: 'Ocultista' },
  { id: 'Origem', label: 'Origens' },
  { id: 'Paranormal', label: 'Poderes Paranormais' },
];

async function openHabilidadeCatalogModal(agenteId, agentHabilidades, refresh) {
  const [baseCatalog, origensPoderes] = await Promise.all([
    loadHabilidadesCatalog(),
    loadOrigensPoderes(),
  ]);
  const fullCatalog = [...baseCatalog, ...origensPoderes];

  let sourceMode = 'oficial'; // 'oficial' | 'minhas'
  let activeCat = 'Combatente';
  let activeChip = 'base';
  let searchText = '';

  openModal({
    title: 'Adicionar Habilidades',
    size: 'lg',
    bodyHtml: `
      <div class="catalog-segmented" role="tablist" aria-label="Origem das habilidades">
        <button type="button" role="tab" aria-selected="true" class="catalog-seg-btn active" data-seg="oficial">Habilidades</button>
        <button type="button" role="tab" aria-selected="false" class="catalog-seg-btn" data-seg="minhas">Minhas Habilidades</button>
      </div>

      <div class="catalog-tabs" role="tablist" aria-label="Categorias de habilidades">
        ${HAB_TABS.map(
          (t) =>
            `<button type="button" role="tab" aria-selected="${t.id === activeCat ? 'true' : 'false'}" class="catalog-tab-btn ${t.id === activeCat ? 'active' : ''}" data-hab-tab="${t.id}">${t.label}</button>`
        ).join('')}
      </div>

      <div class="catalog-chips" id="cat-hab-chips"></div>

      <div class="catalog-search-wrap">
        <span class="catalog-search-icon" aria-hidden="true">🔍</span>
        <input type="search" id="cat-hab-search" placeholder="Buscar" aria-label="Buscar habilidades" />
      </div>

      <div class="catalog-acc-list" id="cat-hab-list"></div>
    `,
    onMount: (el) => {
      const chipsEl = el.querySelector('#cat-hab-chips');
      const searchEl = el.querySelector('#cat-hab-search');
      const listEl = el.querySelector('#cat-hab-list');

const PARANORMAL_ELEMENT_CHIPS = [
  { id: 'Todos', label: 'Todos' },
  { id: 'Conhecimento', label: 'Conhecimento' },
  { id: 'Energia', label: 'Energia' },
  { id: 'Morte', label: 'Morte' },
  { id: 'Sangue', label: 'Sangue' },
  { id: 'Varia', label: 'Varia' },
];

      const drawChips = () => {
        if (sourceMode !== 'oficial') {
          chipsEl.innerHTML = '';
          chipsEl.classList.add('hidden');
          return;
        }

        let chipList = [];
        const cls = CLASSES[activeCat];
        if (cls && cls.trilhas?.length) {
          chipList = [
            { id: 'base', label: `Poderes de ${cls.nome}` },
            ...cls.trilhas.map((t) => ({ id: t, label: t })),
          ];
        } else if (activeCat === 'Paranormal') {
          chipList = PARANORMAL_ELEMENT_CHIPS;
        } else {
          chipsEl.innerHTML = '';
          chipsEl.classList.add('hidden');
          return;
        }

        chipsEl.classList.remove('hidden');
        chipsEl.innerHTML = chipList
          .map(
            (c) =>
              `<button type="button" class="catalog-chip ${activeChip === c.id ? 'active' : ''}" data-hab-chip="${escapeHtml(c.id)}">${escapeHtml(c.label)}</button>`
          )
          .join('');

        chipsEl.querySelectorAll('[data-hab-chip]').forEach((btn) => {
          btn.addEventListener('click', () => {
            activeChip = btn.dataset.habChip;
            drawChips();
            drawList();
          });
        });
      };

      const drawList = () => {
        const q = searchText.trim().toLowerCase();
        const pool =
          sourceMode === 'oficial'
            ? fullCatalog
            : agentHabilidades.filter((h) => h.fonte === 'custom');

        const items = pool.filter((item) => {
          const matchCat = sourceMode === 'minhas' ? true : item.categoria === activeCat;
          let matchChip = true;
          if (sourceMode === 'oficial') {
            if (CLASSES[activeCat]) {
              matchChip =
                activeChip === 'base'
                  ? !item.trilha
                  : (item.trilha || '').toLowerCase() === activeChip.toLowerCase();
            } else if (activeCat === 'Paranormal') {
              matchChip =
                activeChip === 'Todos' ||
                item.elemento === activeChip ||
                item.elemento === 'Varia';
            }
          }
          const matchQ =
            !q || `${item.nome} ${item.subtipo || ''} ${item.trilha || ''} ${item.elemento || ''} ${item.descricao || ''}`.toLowerCase().includes(q);
          return matchCat && matchChip && matchQ;
        });

        if (CLASSES[activeCat] && activeChip !== 'base') {
          items.sort((a, b) => (Number(a.nex) || 0) - (Number(b.nex) || 0));
        }

        if (!items.length) {
          listEl.innerHTML =
            sourceMode === 'minhas'
              ? `<div class="empty-state"><strong>Nenhuma habilidade customizada ainda.</strong><p>Use "+ Nova Habilidade" na aba Habilidades para criar suas habilidades próprias.</p></div>`
              : activeChip !== 'base'
              ? `<div class="empty-state"><strong>Trilha "${escapeHtml(activeChip)}"</strong><p>Poderes desta trilha podem ser adicionados como habilidade customizada ou na próxima expansão do catálogo.</p></div>`
              : `<div class="empty-state">Nenhuma habilidade encontrada.</div>`;
          return;
        }

        listEl.innerHTML = items
          .map(
            (item, idx) => `
          <div class="catalog-acc-card">
            <div class="catalog-acc-head">
              <button
                type="button"
                class="catalog-acc-left accordion-trigger"
                data-acc-toggle
                aria-expanded="false"
                aria-controls="cat-hab-body-${idx}"
              >
                <span class="catalog-acc-chevron" aria-hidden="true">⌄</span>
                <div style="min-width:0">
                  <div class="catalog-acc-title-line">
                    <span class="catalog-acc-title">${escapeHtml(item.nome)}</span>
                    ${item.nex ? `<span class="badge badge-accent">NEX ${item.nex}%</span>` : ''}
                    ${item.subtipo ? `<span class="catalog-acc-sub">${escapeHtml(item.subtipo)}</span>` : ''}
                  </div>
                </div>
              </button>
              <button
                type="button"
                class="catalog-add-btn"
                data-add-idx="${idx}"
                title="Adicionar à ficha"
                aria-label="Adicionar ${escapeHtml(item.nome)}"
              >+</button>
            </div>
            <div class="catalog-acc-body" id="cat-hab-body-${idx}">${escapeHtml(item.descricao || 'Sem descrição.')}</div>
          </div>
        `
          )
          .join('');

        listEl.querySelectorAll('[data-acc-toggle]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const card = btn.closest('.catalog-acc-card');
            if (!card) return;
            const isOpen = card.classList.toggle('open');
            btn.setAttribute('aria-expanded', String(isOpen));
          });
        });

        listEl.querySelectorAll('[data-add-idx]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const chosen = items[Number(btn.dataset.addIdx)];
            if (!chosen) return;
            await runWithButtonLock(btn, async () => {
              try {
                await repository.createHabilidade(agenteId, {
                  nome: chosen.nome,
                  fonte: sourceMode === 'oficial' ? 'oficial' : 'custom',
                  categoria: chosen.categoria || 'Geral',
                  elemento: chosen.elemento || '',
                  trilha: chosen.trilha || '',
                  afinidade: false,
                  descricao: chosen.descricao || '',
                  imagem_url: '',
                });
                await refresh();
                btn.textContent = '✓';
                setTimeout(() => { if (btn.isConnected) btn.textContent = '+'; }, 900);
              } catch (err) {
                showErrorToast(err.message || 'Não foi possível adicionar a habilidade.', 'Erro ao Salvar');
              }
            });
          });
        });
      };

      el.querySelectorAll('[data-seg]').forEach((btn) => {
        btn.addEventListener('click', () => {
          sourceMode = btn.dataset.seg;
          el.querySelectorAll('[data-seg]').forEach((b) => {
            b.classList.toggle('active', b === btn);
            b.setAttribute('aria-selected', String(b === btn));
          });
          drawChips();
          drawList();
        });
      });

      el.querySelectorAll('[data-hab-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeCat = btn.dataset.habTab;
          activeChip = activeCat === 'Paranormal' ? 'Todos' : 'base';
          el.querySelectorAll('[data-hab-tab]').forEach((b) => {
            b.classList.toggle('active', b === btn);
            b.setAttribute('aria-selected', String(b === btn));
          });
          drawChips();
          drawList();
        });
      });

      searchEl.addEventListener('input', (e) => {
        searchText = e.target.value;
        drawList();
      });

      drawChips();
      drawList();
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
      const form = el.querySelector('#hab-form');
      const submitBtn = el.querySelector('button[type="submit"][form="hab-form"]');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        await runWithButtonLock(submitBtn, () =>
          runWithKeyLock(`hab:save:${existing?.id || 'new'}`, async () => {
            const fd = new FormData(form);
            const payload = {
              nome: String(fd.get('nome') || '').trim(),
              categoria: String(fd.get('categoria') || 'Geral'),
              descricao: String(fd.get('descricao') || '').trim(),
              fonte: existing?.fonte || 'custom',
              ...(existing?.elemento ? { elemento: existing.elemento } : {}),
              ...(existing?.trilha ? { trilha: existing.trilha } : {}),
            };
            try {
              if (existing) {
                await repository.updateHabilidade(existing.id, payload);
              } else {
                await repository.createHabilidade(agenteId, payload);
              }
              closeModal();
              await refresh();
            } catch (err) {
              showErrorToast(err.message || 'Não foi possível salvar a habilidade.', 'Erro ao Salvar');
            }
          })
        );
      });
    },
  });
}
