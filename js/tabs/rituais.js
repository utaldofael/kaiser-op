/**
 * Aba 3 — RITUAIS (DT automática, catálogo oficial + rituais customizados)
 */

import { RITUAL_CUSTO_PE, calcDtRituais } from '../rules/ordem-v13.js';
import { rollFormula } from '../services/dice.js';
import { repository } from '../services/repository.js';
import { runWithButtonLock, runWithKeyLock } from '../utils/asyncLock.js';
import { closeModal, escapeHtml, openModal, showErrorToast } from '../utils/modal.js';
import { toSafeNumber } from '../utils/sanitize.js';
import { D20_SVG } from './combate.js';

const D20_SVG_SM = D20_SVG.replace('class="d20-icon"', 'class="d20-icon-sm"');

let rituaisCatalog = null;

async function loadRituaisCatalog() {
  if (rituaisCatalog) return rituaisCatalog;
  try {
    const res = await fetch('./data/rituais.json');
    rituaisCatalog = await res.json();
  } catch {
    rituaisCatalog = [];
  }
  return rituaisCatalog;
}

export function renderRituaisTab(container, ctx) {
  const { agente, rituais, habilidades = [], itens = [], refresh } = ctx;
  const dt = calcDtRituais(agente, habilidades, itens);

  container.innerHTML = `
    <div class="tab-subbar">
      <div class="dt-box" title="10 + Limite de PE/turno + PRE">
        <span class="inv-label">DT de Rituais</span>
        <span class="dt-value">${dt}</span>
      </div>
      <div style="display:flex; gap:8px">
        <button type="button" class="btn btn-outline btn-sm" id="btn-ritual-custom">+ Novo Ritual</button>
        <button type="button" class="btn btn-primary btn-sm" id="btn-ritual-catalog">Adicionar</button>
      </div>
    </div>

    <div id="rituais-list"></div>
  `;

  const listEl = container.querySelector('#rituais-list');

  if (!rituais.length) {
    listEl.innerHTML = `
      <div class="empty-state">
        <strong>Você ainda não possui rituais.</strong>
        <p>Clique em "Adicionar" para escolher do catálogo v1.3 ou "+ Novo Ritual" para criar um customizado.</p>
      </div>
    `;
  } else {
    listEl.innerHTML = rituais
      .map((rit) => {
        const safeCirculo = toSafeNumber(rit.circulo, 1, { min: 1, max: 4, integer: true });
        const custoPe = RITUAL_CUSTO_PE[safeCirculo] || 1;
        const bodyId = `rit-body-${escapeHtml(rit.id)}`;
        return `
          <div class="item-card" data-rit-id="${escapeHtml(rit.id)}">
            <div class="item-card-header">
              <button
                type="button"
                class="item-card-title-wrap accordion-trigger"
                data-toggle-card
                aria-expanded="false"
                aria-controls="${bodyId}"
              >
                <span class="item-chevron" aria-hidden="true">▼</span>
                <div>
                  <div class="item-card-title">${escapeHtml(rit.nome)}</div>
                  <div class="item-card-sub">
                    <span><strong>${escapeHtml(rit.elemento)}</strong></span>
                    <span>${safeCirculo}º Círculo (${custoPe} PE)</span>
                    <span>${escapeHtml(rit.execucao || 'Padrão')}</span>
                  </div>
                </div>
              </button>
              ${
                rit.dados_base
                  ? `<button type="button" class="d20-pill-btn" data-roll-rit="base" title="Rolar ${escapeHtml(rit.dados_base)}">${D20_SVG_SM}<span>${escapeHtml(rit.dados_base)}</span></button>`
                  : ''
              }
            </div>
            <div class="item-card-body" id="${bodyId}">
              <div style="display:grid; grid-template-columns:repeat(2, 1fr); gap:6px; margin-bottom:10px; font-size:12px">
                <div><strong>Alcance:</strong> ${escapeHtml(rit.alcance || '—')}</div>
                <div><strong>Alvo/Área:</strong> ${escapeHtml(rit.alvo || rit.area || '—')}</div>
                <div><strong>Duração:</strong> ${escapeHtml(rit.duracao || '—')}</div>
                <div><strong>Resistência:</strong> ${escapeHtml(rit.resistencia || 'Nenhuma')}</div>
              </div>
              <p style="margin:0; white-space:pre-line">${escapeHtml(rit.descricao || 'Sem descrição.')}</p>
              ${
                rit.dados_discente || rit.dados_verdadeiro
                  ? `<div style="display:flex; gap:8px; margin-top:10px; flex-wrap:wrap">
                      ${rit.dados_discente ? `<button type="button" class="d20-pill-btn" data-roll-rit="discente">${D20_SVG_SM}<span>Discente (${escapeHtml(rit.dados_discente)})</span></button>` : ''}
                      ${rit.dados_verdadeiro ? `<button type="button" class="d20-pill-btn" data-roll-rit="verdadeiro">${D20_SVG_SM}<span>Verdadeiro (${escapeHtml(rit.dados_verdadeiro)})</span></button>` : ''}
                    </div>`
                  : ''
              }
              <div class="item-card-actions">
                <button type="button" class="btn-danger-text" data-del-rit>Remover</button>
                <button type="button" class="btn-accent-text" data-edit-rit>Editar</button>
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

    listEl.querySelectorAll('[data-rit-id]').forEach((card) => {
      const rit = rituais.find((r) => r.id === card.dataset.ritId);
      if (!rit) return;

      card.querySelectorAll('[data-roll-rit]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const mode = btn.dataset.rollRit;
          const formula =
            mode === 'discente'
              ? rit.dados_discente
              : mode === 'verdadeiro'
              ? rit.dados_verdadeiro
              : rit.dados_base;
          rollFormula(`Ritual: ${rit.nome} (${mode})`, formula, { element: rit.elemento || '', agent: agente });
        });
      });

      card.querySelector('[data-edit-rit]')?.addEventListener('click', () => {
        openRitualModal(agente.id, rit, refresh);
      });

      const delRitBtn = card.querySelector('[data-del-rit]');
      delRitBtn?.addEventListener('click', async () => {
        await runWithButtonLock(delRitBtn, () =>
          runWithKeyLock(`rit:delete:${rit.id}`, async () => {
            if (confirm(`Remover ritual "${rit.nome}"?`)) {
              try {
                await repository.deleteRitual(rit.id);
                await refresh();
              } catch (err) {
                showErrorToast(err.message || 'Não foi possível remover o ritual.', 'Erro ao Salvar');
              }
            }
          })
        );
      });
    });
  }

  container.querySelector('#btn-ritual-catalog').addEventListener('click', () => {
    openRitualCatalogModal(agente.id, rituais, refresh);
  });

  container.querySelector('#btn-ritual-custom').addEventListener('click', () => {
    openRitualModal(agente.id, null, refresh);
  });
}

const RITUAL_ELEMENTS = ['Todos', 'Conhecimento', 'Energia', 'Morte', 'Sangue', 'Medo', 'Varia'];
const RITUAL_CIRCLES = [
  { id: 'all', label: 'Todos' },
  { id: '1', label: '1º Círculo' },
  { id: '2', label: '2º Círculo' },
  { id: '3', label: '3º Círculo' },
  { id: '4', label: '4º Círculo' },
];

async function openRitualCatalogModal(agenteId, agentRituais, refresh) {
  const catalog = await loadRituaisCatalog();
  let sourceMode = 'oficial'; // 'oficial' | 'meus'
  let activeElement = 'Todos';
  let activeCircle = 'all';
  let searchText = '';

  openModal({
    title: 'Adicionar Rituais',
    size: 'lg',
    bodyHtml: `
      <div class="catalog-segmented" role="tablist" aria-label="Origem dos rituais">
        <button type="button" role="tab" aria-selected="true" class="catalog-seg-btn active" data-seg="oficial">Rituais</button>
        <button type="button" role="tab" aria-selected="false" class="catalog-seg-btn" data-seg="meus">Meus Rituais</button>
      </div>

      <div class="catalog-tabs" role="tablist" aria-label="Elementos de rituais">
        ${RITUAL_ELEMENTS.map(
          (elem) =>
            `<button type="button" role="tab" aria-selected="${elem === activeElement ? 'true' : 'false'}" class="catalog-tab-btn ${elem === activeElement ? 'active' : ''}" data-rit-el="${elem}">${elem}</button>`
        ).join('')}
      </div>

      <div class="catalog-chips">
        ${RITUAL_CIRCLES.map(
          (c) =>
            `<button type="button" class="catalog-chip ${c.id === activeCircle ? 'active' : ''}" data-rit-circ="${c.id}">${c.label}</button>`
        ).join('')}
      </div>

      <div class="catalog-search-wrap">
        <span class="catalog-search-icon" aria-hidden="true">🔍</span>
        <input type="search" id="cat-rit-search" placeholder="Buscar" aria-label="Buscar rituais" />
      </div>

      <div class="catalog-acc-list" id="cat-rit-list"></div>
    `,
    onMount: (el) => {
      const searchEl = el.querySelector('#cat-rit-search');
      const listEl = el.querySelector('#cat-rit-list');

      const draw = () => {
        const q = searchText.trim().toLowerCase();
        const pool = sourceMode === 'oficial' ? catalog : agentRituais;

        const items = pool.filter((r) => {
          const mEl =
            activeElement === 'Todos' ||
            r.elemento === activeElement ||
            (r.elemento === 'Varia' && activeElement !== 'Medo');
          const mCirc = activeCircle === 'all' || String(r.circulo) === activeCircle;
          const mQ = !q || `${r.nome} ${r.elemento} ${r.descricao || ''}`.toLowerCase().includes(q);
          return mEl && mCirc && mQ;
        });

        if (!items.length) {
          listEl.innerHTML =
            sourceMode === 'meus'
              ? `<div class="empty-state"><strong>Nenhum ritual seu encontrado.</strong><p>Use "+ Novo Ritual" na aba Rituais para criar rituais customizados.</p></div>`
              : `<div class="empty-state">Nenhum ritual encontrado com esses filtros.</div>`;
          return;
        }

        listEl.innerHTML = items
          .map(
            (r, idx) => `
          <div class="catalog-acc-card">
            <div class="catalog-acc-head">
              <button
                type="button"
                class="catalog-acc-left accordion-trigger"
                data-acc-toggle
                aria-expanded="false"
                aria-controls="cat-rit-body-${idx}"
              >
                <span class="catalog-acc-chevron" aria-hidden="true">⌄</span>
                <div style="min-width:0">
                  <div class="catalog-acc-title-line">
                    <span class="catalog-acc-title">${escapeHtml(r.nome)}</span>
                    <span class="catalog-acc-sub">${escapeHtml(r.elemento)} · ${toSafeNumber(r.circulo, 1, { min: 1, max: 4, integer: true })}º Círculo</span>
                  </div>
                  <div class="catalog-acc-meta">
                    <span><span class="catalog-meta-label">Execução:</span> ${escapeHtml(r.execucao || 'Padrão')}</span>
                    <span><span class="catalog-meta-label">Alcance:</span> ${escapeHtml(r.alcance || '—')}</span>
                    <span><span class="catalog-meta-label">Duração:</span> ${escapeHtml(r.duracao || '—')}</span>
                    ${r.resistencia && r.resistencia !== 'Nenhuma' ? `<span><span class="catalog-meta-label">Resistência:</span> ${escapeHtml(r.resistencia)}</span>` : ''}
                  </div>
                </div>
              </button>
              <button
                type="button"
                class="catalog-add-btn"
                data-add-idx="${idx}"
                title="Adicionar ritual"
                aria-label="Adicionar ${escapeHtml(r.nome)}"
              >+</button>
            </div>
            <div class="catalog-acc-body" id="cat-rit-body-${idx}">${escapeHtml(r.descricao || 'Sem descrição.')}</div>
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
              const { id: _id, agente_id: _aid, ...clean } = chosen;
              try {
                await repository.createRitual(agenteId, clean);
                await refresh();
                btn.textContent = '✓';
                setTimeout(() => { if (btn.isConnected) btn.textContent = '+'; }, 900);
              } catch (err) {
                showErrorToast(err.message || 'Não foi possível adicionar o ritual.', 'Erro ao Salvar');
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
          draw();
        });
      });

      el.querySelectorAll('[data-rit-el]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeElement = btn.dataset.ritEl;
          el.querySelectorAll('[data-rit-el]').forEach((b) => {
            b.classList.toggle('active', b === btn);
            b.setAttribute('aria-selected', String(b === btn));
          });
          draw();
        });
      });

      el.querySelectorAll('[data-rit-circ]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeCircle = btn.dataset.ritCirc;
          el.querySelectorAll('[data-rit-circ]').forEach((b) => b.classList.toggle('active', b === btn));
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

function openRitualModal(agenteId, existing, refresh) {
  const rit = existing || {
    nome: '',
    elemento: 'Conhecimento',
    circulo: 1,
    execucao: 'Padrão',
    alcance: 'Curto',
    alvo: '',
    duracao: 'Instantânea',
    resistencia: 'Nenhuma',
    dados_base: '',
    dados_discente: '',
    dados_verdadeiro: '',
    descricao: '',
  };

  const EXECUCOES = ['Padrão', 'Movimento', 'Completa', 'Reação', 'Livre'];
  const ALCANCES = ['Pessoal', 'Toque', 'Curto', 'Médio', 'Longo', 'Extremo', 'Ilimitado'];
  const curExecRaw = String(rit.execucao || 'Padrão').trim() || 'Padrão';
  const curAlcRaw = String(rit.alcance || 'Curto').trim() || 'Curto';

  const execOptions = EXECUCOES.some((o) => o.toLowerCase() === curExecRaw.toLowerCase())
    ? EXECUCOES
    : [curExecRaw, ...EXECUCOES];
  const alcOptions = ALCANCES.some((o) => o.toLowerCase() === curAlcRaw.toLowerCase())
    ? ALCANCES
    : [curAlcRaw, ...ALCANCES];

  openModal({
    title: existing ? 'Editar Ritual' : 'Novo Ritual',
    bodyHtml: `
      <form id="ritual-form" class="form-grid">
        <div class="form-group full">
          <label class="form-label">Nome *</label>
          <input name="nome" type="text" value="${escapeHtml(rit.nome)}" required />
        </div>
        <div class="form-group">
          <label class="form-label">Elemento</label>
          <select name="elemento">
            ${['Conhecimento', 'Energia', 'Morte', 'Sangue', 'Medo', 'Varia']
              .map((el) => `<option value="${el}" ${rit.elemento === el ? 'selected' : ''}>${el}</option>`)
              .join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Círculo</label>
          <select name="circulo">
            ${[1, 2, 3, 4]
              .map((c) => `<option value="${c}" ${Number(rit.circulo) === c ? 'selected' : ''}>${c}º Círculo</option>`)
              .join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Execução</label>
          <select name="execucao">
            ${execOptions
              .map(
                (opt) =>
                  `<option value="${escapeHtml(opt)}" ${opt.toLowerCase() === curExecRaw.toLowerCase() ? 'selected' : ''}>${escapeHtml(opt)}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Alcance</label>
          <select name="alcance">
            ${alcOptions
              .map(
                (opt) =>
                  `<option value="${escapeHtml(opt)}" ${opt.toLowerCase() === curAlcRaw.toLowerCase() ? 'selected' : ''}>${escapeHtml(opt)}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Alvo / Área</label>
          <input name="alvo" type="text" value="${escapeHtml(rit.alvo || rit.area || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label">Duração</label>
          <input name="duracao" type="text" value="${escapeHtml(rit.duracao)}" />
        </div>
        <div class="form-group full">
          <label class="form-label">Resistência</label>
          <input name="resistencia" type="text" value="${escapeHtml(rit.resistencia)}" />
        </div>
        <div class="form-group">
          <label class="form-label">Dados Base</label>
          <input name="dados_base" type="text" value="${escapeHtml(rit.dados_base)}" placeholder="Ex: 3d6" />
        </div>
        <div class="form-group">
          <label class="form-label">Dados Discente</label>
          <input name="dados_discente" type="text" value="${escapeHtml(rit.dados_discente)}" placeholder="Opcional" />
        </div>
        <div class="form-group full">
          <label class="form-label">Dados Verdadeiro</label>
          <input name="dados_verdadeiro" type="text" value="${escapeHtml(rit.dados_verdadeiro)}" placeholder="Opcional" />
        </div>
        <div class="form-group full">
          <label class="form-label">Descrição</label>
          <textarea name="descricao" rows="4">${escapeHtml(rit.descricao)}</textarea>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-outline" data-close-modal>Cancelar</button>
      <button type="submit" form="ritual-form" class="btn btn-primary">Salvar</button>
    `,
    onMount: (el) => {
      const form = el.querySelector('#ritual-form');
      const submitBtn = el.querySelector('button[type="submit"][form="ritual-form"]');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        await runWithButtonLock(submitBtn, () =>
          runWithKeyLock(`rit:save:${existing?.id || 'new'}`, async () => {
            const fd = new FormData(form);
            const payload = {
              nome: String(fd.get('nome') || '').trim(),
              elemento: String(fd.get('elemento') || 'Conhecimento'),
              circulo: Number(fd.get('circulo') || 1),
              execucao: String(fd.get('execucao') || '').trim(),
              alcance: String(fd.get('alcance') || '').trim(),
              alvo: String(fd.get('alvo') || '').trim(),
              duracao: String(fd.get('duracao') || '').trim(),
              resistencia: String(fd.get('resistencia') || '').trim(),
              dados_base: String(fd.get('dados_base') || '').trim(),
              dados_discente: String(fd.get('dados_discente') || '').trim(),
              dados_verdadeiro: String(fd.get('dados_verdadeiro') || '').trim(),
              descricao: String(fd.get('descricao') || '').trim(),
            };

            try {
              if (existing) {
                await repository.updateRitual(existing.id, payload);
              } else {
                await repository.createRitual(agenteId, payload);
              }
              closeModal();
              await refresh();
            } catch (err) {
              showErrorToast(err.message || 'Não foi possível salvar o ritual.', 'Erro ao Salvar');
            }
          })
        );
      });
    },
  });
}
