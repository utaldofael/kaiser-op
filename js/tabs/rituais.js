/**
 * Aba 3 — RITUAIS (DT automática, catálogo oficial + rituais customizados)
 */

import {
  RITUAL_CUSTO_PE,
  calcCustoInvocandoMedo,
  calcDtRituais,
  calcPePorTurno,
  calcPericiaTotal,
} from '../rules/ordem-v13.js';
import { rollFormula, rollOrdemTest } from '../services/dice.js';
import { captureRepositoryContext, repository } from '../services/repository.js';
import { runWithButtonLock, runWithKeyLock } from '../utils/asyncLock.js';
import { showNoticeToast } from '../utils/image.js';
import { closeModal, escapeHtml, openModal, showErrorToast } from '../utils/modal.js';
import { toSafeNumber } from '../utils/sanitize.js';
import { D20_SVG } from './combate.js';

const D20_SVG_SM = D20_SVG.replace('class="d20-icon"', 'class="d20-icon-sm"');

function parseRitualUpgradeExtraPe(descricao, mode) {
  const text = String(descricao || '');
  const re =
    mode === 'discente'
      ? /discente\s*\(\s*\+\s*(\d+)\s*pe/i
      : /verdadeiro\s*\(\s*\+\s*(\d+)\s*pe/i;
  const m = text.match(re);
  return m ? Number(m[1]) || 0 : 0;
}

function getRitualModePeCost(rit, mode) {
  const safeCirculo = toSafeNumber(rit?.circulo, 1, { min: 1, max: 4, integer: true });
  const basePe = RITUAL_CUSTO_PE[safeCirculo] || 1;
  if (mode === 'discente') {
    const extra = parseRitualUpgradeExtraPe(rit?.descricao, 'discente');
    return basePe + (extra || 2);
  }
  if (mode === 'verdadeiro') {
    const extra = parseRitualUpgradeExtraPe(rit?.descricao, 'verdadeiro');
    return basePe + (extra || 5);
  }
  return basePe;
}

function hasRitualMode(rit, mode) {
  const desc = String(rit?.descricao || '');
  if (mode === 'discente') return Boolean(rit?.dados_discente || /discente\s*\(/i.test(desc));
  if (mode === 'verdadeiro') return Boolean(rit?.dados_verdadeiro || /verdadeiro\s*\(/i.test(desc));
  return true;
}

function isRitualMedo(rit) {
  return String(rit?.elemento || '').trim().toLowerCase() === 'medo';
}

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
  const { agente, rituais, habilidades = [], itens = [], getLatestState, saveAgentPatch, updateResourceBarDom, refresh } = ctx;
  const dt = calcDtRituais(agente, habilidades, itens);
  const selectedModeByRitId = new Map();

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
        const hasDisc = hasRitualMode(rit, 'discente');
        const hasVerd = hasRitualMode(rit, 'verdadeiro');
        const activeMode = selectedModeByRitId.get(rit.id) || 'base';
        const activePe = getRitualModePeCost(rit, activeMode);
        const isMedo = isRitualMedo(rit);
        const medoCost = isMedo ? calcCustoInvocandoMedo(activePe, activeMode) : null;
        const dtParanormal = 20 + activePe;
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
              <div class="ritual-paranormal-bar">
                ${
                  hasDisc || hasVerd
                    ? `<div class="ritual-mode-pills" role="group" aria-label="Versão do ritual">
                        <button type="button" class="ae-pill ${activeMode === 'base' ? 'active' : ''}" data-rit-mode="base">Normal (${getRitualModePeCost(rit, 'base')} PE)</button>
                        ${hasDisc ? `<button type="button" class="ae-pill ${activeMode === 'discente' ? 'active' : ''}" data-rit-mode="discente">Discente (${getRitualModePeCost(rit, 'discente')} PE)</button>` : ''}
                        ${hasVerd ? `<button type="button" class="ae-pill ${activeMode === 'verdadeiro' ? 'active' : ''}" data-rit-mode="verdadeiro">Verdadeiro (${getRitualModePeCost(rit, 'verdadeiro')} PE)</button>` : ''}
                      </div>`
                    : ''
                }
                ${
                  isMedo
                    ? `<div class="ritual-medo-notice">
                        <strong>Invocando o Medo:</strong> sem teste de Ocultismo — perde
                        <span class="ritual-medo-loss">−<span data-medo-san>${medoCost.sanAtualLoss}</span> SAN e −<span data-medo-san-perm>${medoCost.sanPermanenteLoss}</span> SAN perm.</span>
                      </div>`
                    : ''
                }
                <div class="ritual-paranormal-actions">
                  ${
                    isMedo
                      ? `<button
                          type="button"
                          class="btn btn-outline btn-sm btn-medo-cost"
                          data-apply-medo-cost
                          title="Invocando o Medo (v1.3): perde SAN atual igual ao custo em PE e SAN permanente (1 Normal / 2 Discente / 3 Verdadeiro)"
                        >
                          Aplicar Custo do Medo (−<span data-medo-san>${medoCost.sanAtualLoss}</span> SAN / −<span data-medo-san-perm>${medoCost.sanPermanenteLoss}</span> SAN perm.)
                        </button>`
                      : `<button type="button" class="btn btn-outline btn-sm" data-paranormal-test title="Rola Ocultismo contra DT 20 + custo em PE (v1.3)">
                          Teste do Paranormal (DT <span data-para-dt>${dtParanormal}</span>)
                        </button>`
                  }
                  <button type="button" class="btn btn-outline btn-sm btn-spend-pe" data-spend-rit-pe title="Deduzir PE do esforço atual do agente">
                    Gastar <span data-para-pe>${activePe}</span> PE
                  </button>
                </div>
              </div>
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

      const syncRitModeUi = () => {
        const mode = selectedModeByRitId.get(rit.id) || 'base';
        const pe = getRitualModePeCost(rit, mode);
        card.querySelectorAll('[data-rit-mode]').forEach((p) => {
          p.classList.toggle('active', p.dataset.ritMode === mode);
        });
        const dtEl = card.querySelector('[data-para-dt]');
        if (dtEl) dtEl.textContent = String(20 + pe);
        const peEl = card.querySelector('[data-para-pe]');
        if (peEl) peEl.textContent = String(pe);
        if (isRitualMedo(rit)) {
          const { sanAtualLoss, sanPermanenteLoss } = calcCustoInvocandoMedo(pe, mode);
          card.querySelectorAll('[data-medo-san]').forEach((el) => {
            el.textContent = String(sanAtualLoss);
          });
          card.querySelectorAll('[data-medo-san-perm]').forEach((el) => {
            el.textContent = String(sanPermanenteLoss);
          });
        }
      };

      card.querySelectorAll('[data-rit-mode]').forEach((pill) => {
        pill.addEventListener('click', () => {
          selectedModeByRitId.set(rit.id, pill.dataset.ritMode || 'base');
          syncRitModeUi();
        });
      });

      card.querySelector('[data-apply-medo-cost]')?.addEventListener('click', async () => {
        const mode = selectedModeByRitId.get(rit.id) || 'base';
        const costPe = getRitualModePeCost(rit, mode);
        const { sanAtualLoss, sanPermanenteLoss } = calcCustoInvocandoMedo(costPe, mode);
        let applied = null;

        const buildPatch = (latest) => {
          const ag = latest.agente || agente;
          const currentSanMax = toSafeNumber(latest.max?.sanMax, 0, { min: 0, integer: true });
          const sanAutoMax = Number(latest.max?.sanAutoMax);
          const nextSanMax = Math.max(0, currentSanMax - sanPermanenteLoss);
          const nextSanMaxExtra = Number.isFinite(sanAutoMax)
            ? Math.max(-999, Math.min(9999, nextSanMax - sanAutoMax))
            : (Number(ag.san_max_extra) || 0) - sanPermanenteLoss;

          const currentSanAtual = toSafeNumber(ag.san_atual, currentSanMax, { min: 0, integer: true });
          const nextSanAtual = Math.max(0, Math.min(nextSanMax, currentSanAtual - sanAtualLoss));

          applied = { nextSanAtual, nextSanMax };
          return {
            san_max_extra: nextSanMaxExtra,
            san_atual: nextSanAtual,
          };
        };

        if (typeof saveAgentPatch === 'function') {
          const ok = await saveAgentPatch(buildPatch, false);
          if (!ok || !applied) return;
          if (typeof updateResourceBarDom === 'function') {
            updateResourceBarDom('san');
          }
        } else {
          const latest = typeof getLatestState === 'function' ? getLatestState() : { agente, max: null };
          const ag = latest.agente || agente;
          const patch = buildPatch(latest);
          if (!patch || !applied) return;
          try {
            const updated = await repository.updateAgente(ag.id, patch);
            if (!updated) {
              showErrorToast('Esta ficha não foi encontrada ou foi excluída.', 'Ficha Não Encontrada');
              return;
            }
            await refresh();
          } catch (err) {
            showErrorToast(err.message || 'Não foi possível aplicar o custo de Invocando o Medo.', 'Erro ao Salvar');
            return;
          }
        }

        const modeLabel = mode === 'discente' ? ' (Discente)' : mode === 'verdadeiro' ? ' (Verdadeiro)' : '';
        showNoticeToast(
          `Invocando o Medo — ${rit.nome}${modeLabel}`,
          `−${sanAtualLoss} SAN atual e −${sanPermanenteLoss} SAN perm. · Sanidade: ${applied.nextSanAtual} / ${applied.nextSanMax}`
        );
      });

      card.querySelector('[data-paranormal-test]')?.addEventListener('click', () => {
        const latest = typeof getLatestState === 'function' ? getLatestState() : { agente, habilidades, itens };
        const ag = latest.agente || agente;
        const habs = latest.habilidades || habilidades;
        const its = latest.itens || itens;
        const mode = selectedModeByRitId.get(rit.id) || 'base';
        const costPe = getRitualModePeCost(rit, mode);
        const dtPara = 20 + costPe;

        const ocult = calcPericiaTotal(ag, 'ocultismo', false, false, habs, its);
        const attrKey = ocult.atributo || 'int';
        const attrVal = Number(ag.atributos?.[attrKey] ?? 1);
        const modeLabel = mode === 'discente' ? ' (Discente)' : mode === 'verdadeiro' ? ' (Verdadeiro)' : '';

        rollOrdemTest(
          `Custo do Paranormal: ${rit.nome}${modeLabel}`,
          attrVal,
          ocult.total,
          {
            element: rit.elemento || '',
            agent: ag,
            note: `Ocultismo · DT ${dtPara}`,
            paranormalCheck: {
              dt: dtPara,
              costPe,
              onApplySan: async (sanLoss, isSevere) => {
                const buildPatch = (curState) => {
                  const curAg = curState.agente || ag;
                  const sanMax = curState.max?.sanMax ?? Math.max(1, Number(curAg.san_atual) || 1);
                  const sanAtual = toSafeNumber(curAg.san_atual, sanMax, { min: 0, integer: true });
                  const novoSan = Math.max(0, sanAtual - sanLoss);
                  const patch = { san_atual: novoSan };
                  if (isSevere) {
                    patch.san_max_extra = (Number(curAg.san_max_extra) || 0) - 1;
                  }
                  return patch;
                };

                if (typeof saveAgentPatch === 'function') {
                  const ok = await saveAgentPatch(buildPatch, isSevere);
                  if (!ok) {
                    throw new Error('Não foi possível aplicar a perda de sanidade.');
                  }
                  if (!isSevere && typeof updateResourceBarDom === 'function') {
                    updateResourceBarDom('san');
                  }
                } else {
                  const curState = typeof getLatestState === 'function' ? getLatestState() : { agente: ag, max: null };
                  const curAg = curState.agente || ag;
                  const updated = await repository.updateAgente(curAg.id, buildPatch(curState));
                  if (!updated) {
                    showErrorToast('Esta ficha não foi encontrada ou foi excluída.', 'Ficha Não Encontrada');
                    throw new Error('Ficha não encontrada.');
                  }
                  await refresh();
                }
              },
            },
          }
        );
      });

      card.querySelector('[data-spend-rit-pe]')?.addEventListener('click', async () => {
        const mode = selectedModeByRitId.get(rit.id) || 'base';
        const costPe = getRitualModePeCost(rit, mode);
        let insufficient = null;
        let applied = null;

        const buildPatch = (latest) => {
          const ag = latest.agente || agente;
          const peMax = latest.max?.peMax ?? Math.max(1, Number(ag.pe_atual) || 1);
          const peAtual = toSafeNumber(ag.pe_atual, peMax, { min: 0, integer: true });
          const peTurnoBase = calcPePorTurno(ag.nex);
          const peTurnoMax =
            peTurnoBase +
            (latest.combate?.passivos?.peTurnoExtra || 0) +
            (latest.combate?.passivos?.peTurnoRituaisExtra || 0);

          if (peAtual < costPe) {
            insufficient = { peAtual, cost: costPe };
            return null;
          }

          const novoPe = Math.max(0, peAtual - costPe);
          applied = { novoPe, peMax, peTurnoMax };
          return { pe_atual: novoPe };
        };

        if (typeof saveAgentPatch === 'function') {
          const ok = await saveAgentPatch(buildPatch, false);
          if (insufficient) {
            showErrorToast(
              `PE insuficiente (${insufficient.peAtual} atual para gastar ${insufficient.cost} PE).`,
              'Esforço Insuficiente'
            );
            return;
          }
          if (!ok || !applied) return;
          if (typeof updateResourceBarDom === 'function') updateResourceBarDom('pe');
        } else {
          const latest = typeof getLatestState === 'function' ? getLatestState() : { agente, max: null, combate: null };
          const ag = latest.agente || agente;
          const patch = buildPatch(latest);
          if (insufficient) {
            showErrorToast(
              `PE insuficiente (${insufficient.peAtual} atual para gastar ${insufficient.cost} PE).`,
              'Esforço Insuficiente'
            );
            return;
          }
          if (!patch || !applied) return;
          try {
            const updated = await repository.updateAgente(ag.id, patch);
            if (!updated) {
              showErrorToast('Esta ficha não foi encontrada ou foi excluída.', 'Ficha Não Encontrada');
              return;
            }
            await refresh();
          } catch (err) {
            showErrorToast(err.message || 'Não foi possível gastar PE.', 'Erro ao Salvar');
            return;
          }
        }

        const warnTurno = costPe > applied.peTurnoMax ? ` (⚠ acima do limite de ${applied.peTurnoMax} PE/turno)` : '';
        showNoticeToast(
          `-${costPe} PE gastos (${rit.nome})`,
          `Esforço atual: ${applied.novoPe} / ${applied.peMax}${warnTurno}`
        );
      });

      card.querySelector('[data-edit-rit]')?.addEventListener('click', () => {
        openRitualModal(agente.id, rit, refresh);
      });

      const delRitBtn = card.querySelector('[data-del-rit]');
      delRitBtn?.addEventListener('click', async () => {
        await runWithButtonLock(delRitBtn, () =>
          runWithKeyLock(`rit:delete:${rit.id}`, async () => {
            if (confirm(`Remover ritual "${rit.nome}"?`)) {
              const repoCtx = captureRepositoryContext();
              try {
                await repository.deleteRitual(rit.id);
                if (!repoCtx.isValid()) return;
                await refresh();
              } catch (err) {
                if (!repoCtx.isValid()) return;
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
