/**
 * Aba 3 — RITUAIS (DT automática, catálogo oficial + rituais customizados)
 */

import { RITUAL_CUSTO_PE, calcDtRituais } from '../rules/ordem-v13.js';
import { rollFormula } from '../services/dice.js';
import { repository } from '../services/repository.js';
import { closeModal, escapeHtml, openModal } from '../utils/modal.js';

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
  const { agente, rituais, refresh } = ctx;
  const dt = calcDtRituais(agente);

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
        const custoPe = RITUAL_CUSTO_PE[rit.circulo] || 1;
        return `
          <div class="item-card" data-rit-id="${escapeHtml(rit.id)}">
            <div class="item-card-header" data-toggle-card>
              <div class="item-card-title-wrap">
                <span class="item-chevron">▼</span>
                <div>
                  <div class="item-card-title">${escapeHtml(rit.nome)}</div>
                  <div class="item-card-sub">
                    <span><strong>${escapeHtml(rit.elemento)}</strong></span>
                    <span>${Number(rit.circulo) || 1}º Círculo (${custoPe} PE)</span>
                    <span>${escapeHtml(rit.execucao || 'Padrão')}</span>
                  </div>
                </div>
              </div>
              ${
                rit.dados_base
                  ? `<button type="button" class="btn btn-primary btn-sm" data-roll-rit="base" onclick="event.stopPropagation()">🎲 ${escapeHtml(rit.dados_base)}</button>`
                  : ''
              }
            </div>
            <div class="item-card-body">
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
                      ${rit.dados_discente ? `<button type="button" class="btn btn-outline btn-sm" data-roll-rit="discente">🎲 Discente (${escapeHtml(rit.dados_discente)})</button>` : ''}
                      ${rit.dados_verdadeiro ? `<button type="button" class="btn btn-outline btn-sm" data-roll-rit="verdadeiro">🎲 Verdadeiro (${escapeHtml(rit.dados_verdadeiro)})</button>` : ''}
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

    listEl.querySelectorAll('[data-toggle-card]').forEach((h) => {
      h.addEventListener('click', () => h.parentElement.classList.toggle('open'));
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
          rollFormula(`Ritual: ${rit.nome} (${mode})`, formula);
        });
      });

      card.querySelector('[data-edit-rit]')?.addEventListener('click', () => {
        openRitualModal(agente.id, rit, refresh);
      });

      card.querySelector('[data-del-rit]')?.addEventListener('click', async () => {
        if (confirm(`Remover ritual "${rit.nome}"?`)) {
          await repository.deleteRitual(rit.id);
          await refresh();
        }
      });
    });
  }

  container.querySelector('#btn-ritual-catalog').addEventListener('click', () => {
    openRitualCatalogModal(agente.id, refresh);
  });

  container.querySelector('#btn-ritual-custom').addEventListener('click', () => {
    openRitualModal(agente.id, null, refresh);
  });
}

async function openRitualCatalogModal(agenteId, refresh) {
  const catalog = await loadRituaisCatalog();

  openModal({
    title: 'Catálogo de Rituais (v1.3)',
    size: 'lg',
    bodyHtml: `
      <div class="tab-toolbar" style="margin-bottom:0">
        <input type="search" id="cat-rit-search" placeholder="Buscar ritual..." />
        <select id="cat-rit-el">
          <option value="">Todos os elementos</option>
          <option value="Conhecimento">Conhecimento</option>
          <option value="Energia">Energia</option>
          <option value="Morte">Morte</option>
          <option value="Sangue">Sangue</option>
          <option value="Medo">Medo</option>
          <option value="Varia">Varia</option>
        </select>
        <select id="cat-rit-circ">
          <option value="">Círculo</option>
          <option value="1">1º Círculo</option>
          <option value="2">2º Círculo</option>
          <option value="3">3º Círculo</option>
          <option value="4">4º Círculo</option>
        </select>
      </div>
      <div class="catalog-list" id="cat-rit-list"></div>
    `,
    onMount: (el) => {
      const searchEl = el.querySelector('#cat-rit-search');
      const elFilter = el.querySelector('#cat-rit-el');
      const circFilter = el.querySelector('#cat-rit-circ');
      const listEl = el.querySelector('#cat-rit-list');

      const draw = () => {
        const q = searchEl.value.trim().toLowerCase();
        const elem = elFilter.value;
        const circ = circFilter.value;

        const items = catalog.filter((r) => {
          const mEl = !elem || r.elemento === elem;
          const mCirc = !circ || String(r.circulo) === circ;
          const mQ = !q || `${r.nome} ${r.descricao}`.toLowerCase().includes(q);
          return mEl && mCirc && mQ;
        });

        listEl.innerHTML = items.length
          ? items
              .map(
                (r, idx) => `
              <div class="catalog-item">
                <div>
                  <div class="catalog-item-title">${escapeHtml(r.nome)}</div>
                  <div class="catalog-item-meta">${escapeHtml(r.elemento)} · ${r.circulo}º Círculo · ${escapeHtml(r.execucao)}</div>
                  <p class="catalog-item-desc">${escapeHtml(r.descricao)}</p>
                </div>
                <button type="button" class="btn btn-primary btn-sm" data-add-idx="${idx}">Adicionar</button>
              </div>
            `
              )
              .join('')
          : '<div class="empty-state">Nenhum ritual encontrado.</div>';

        listEl.querySelectorAll('[data-add-idx]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const chosen = items[Number(btn.dataset.addIdx)];
            if (!chosen) return;
            await repository.createRitual(agenteId, { ...chosen });
            btn.textContent = 'Adicionado ✓';
            btn.disabled = true;
            await refresh();
          });
        });
      };

      draw();
      searchEl.addEventListener('input', draw);
      elFilter.addEventListener('change', draw);
      circFilter.addEventListener('change', draw);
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
          <input name="execucao" type="text" value="${escapeHtml(rit.execucao)}" />
        </div>
        <div class="form-group">
          <label class="form-label">Alcance</label>
          <input name="alcance" type="text" value="${escapeHtml(rit.alcance)}" />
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
      el.querySelector('#ritual-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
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

        if (existing) {
          await repository.updateRitual(existing.id, payload);
        } else {
          await repository.createRitual(agenteId, payload);
        }
        closeModal();
        await refresh();
      });
    },
  });
}
