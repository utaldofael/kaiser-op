/**
 * Aba 1 — COMBATE (Filtro, rolador livre, lista e CRUD de ataques com D20 SVG)
 */

import {
  computeItemEffectiveStats,
  getCompatibleEquippedAmmo,
  getWeaponRequiredAmmo,
  renderMelhoriasAplicadasHtml,
} from '../rules/melhorias.js';
import {
  PERICIAS_LIST,
  calcBonusAtaqueHabilidades,
  calcPePorTurno,
  calcPericiaTotal,
  getAtaqueEspecialTier,
  renderTipoDanoOptions,
} from '../rules/ordem-v13.js';
import { rollFormula, rollOrdemTest } from '../services/dice.js';
import { captureRepositoryContext, repository } from '../services/repository.js';
import { runWithButtonLock, runWithKeyLock } from '../utils/asyncLock.js';
import { openImageCropModal, showNoticeToast } from '../utils/image.js';
import { bindFormGroupLabels, closeModal, escapeHtml, openModal, showErrorToast } from '../utils/modal.js';
import { sanitizeImageUrl, toSafeNumber } from '../utils/sanitize.js';

export const D20_SVG = `
  <svg class="d20-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true">
    <polygon points="12,2 21,7 21,17 12,22 3,17 3,7" />
    <polygon points="12,6.2 17.6,15.4 6.4,15.4" />
    <line x1="12" y1="2" x2="12" y2="6.2" />
    <line x1="21" y1="7" x2="17.6" y2="15.4" />
    <line x1="3" y1="7" x2="6.4" y2="15.4" />
    <line x1="12" y1="22" x2="17.6" y2="15.4" />
    <line x1="12" y1="22" x2="6.4" y2="15.4" />
    <line x1="21" y1="17" x2="17.6" y2="15.4" />
    <line x1="3" y1="17" x2="6.4" y2="15.4" />
    <line x1="12" y1="6.2" x2="21" y2="7" />
    <line x1="12" y1="6.2" x2="3" y2="7" />
  </svg>
`;

const ARMA_ALCANCES = [
  { value: '-', label: '- (Corpo a corpo)' },
  { value: 'Curto', label: 'Curto' },
  { value: 'Médio', label: 'Médio' },
  { value: 'Longo', label: 'Longo' },
  { value: 'Extremo', label: 'Extremo' },
];

export function renderCombateTab(container, ctx) {
  const { agente, ataques, habilidades = [], itens = [], combate, refresh, getLatestState, saveAgentPatch, updateResourceBarDom } = ctx;
  const getState = () =>
    typeof getLatestState === 'function'
      ? getLatestState()
      : { agente, combate, habilidades, itens };

  const hasAtaqueEspecial = (state) =>
    (state.habilidades || habilidades).some(
      (h) => String(h?.nome || '').trim().toLowerCase() === 'ataque especial'
    );

  // Estado opcional de Ataque Especial ('off' | 'ataque' | 'dano') — desligado por padrão
  let ataqueEspecialMode = 'off';
  // Estados rápidos por ataque: Fuzil de Precisão (Mirando) e Armas Versáteis (1 Mão vs 2 Mãos)
  const aimModeByAtkId = new Map();
  const gripModeByAtkId = new Map();

  const formatSigned = (val) => (val >= 0 ? `+${val}` : `${val}`);

  const getAttackTestStats = (atk, state) => {
    const habsList = state.habilidades || habilidades;
    const itensList = state.itens || itens;
    const requiredAmmo = getWeaponRequiredAmmo(atk, itensList);
    const compatAmmo = getCompatibleEquippedAmmo(atk, itensList);
    const missingAmmo = Boolean(requiredAmmo && compatAmmo.length === 0);
    const selectedAmmo = requiredAmmo
      ? (atk.selected_ammo_id ? compatAmmo.find((a) => a.id === atk.selected_ammo_id) : null) || compatAmmo[0] || null
      : null;

    const periciaMeta = PERICIAS_LIST.find((p) => p.id === atk.pericia) || PERICIAS_LIST.find((p) => p.id === 'luta');
    const periciaCalc = calcPericiaTotal(
      state.agente,
      periciaMeta.id,
      state.combate.carga.sobrecarregado,
      state.combate.protecaoPesadaEquipada,
      habsList,
      itensList
    );
    const isAiming = Boolean(aimModeByAtkId.get(atk.id));
    const gripMode = gripModeByAtkId.get(atk.id) === '2h' ? '2h' : '1h';
    const habBonus = calcBonusAtaqueHabilidades(state.agente, atk, habsList, itensList, selectedAmmo, {
      isAiming,
      gripMode,
    });
    const aeTier = getAtaqueEspecialTier(state.agente.nex);
    const aeActive = hasAtaqueEspecial(state) ? ataqueEspecialMode : 'off';
    const aeAtkBonus = aeActive === 'ataque' ? aeTier.bonus : 0;
    const aeDmgBonus = aeActive === 'dano' ? aeTier.bonus : 0;

    const totalAtkBonus =
      periciaCalc.total + (Number(atk.ataque_bonus) || 0) + habBonus.ataqueBonus + aeAtkBonus;
    const attrVal = Number(state.agente.atributos?.[periciaCalc.atributo] ?? 1);

    const attrDanoVal =
      atk.atributo_dano && atk.atributo_dano !== 'nenhum'
        ? toSafeNumber(state.agente.atributos?.[atk.atributo_dano], 0, { integer: true })
        : 0;
    const totalDanoMod = attrDanoVal + habBonus.danoBonus + aeDmgBonus;
    const danoFormula = totalDanoMod
      ? `${habBonus.danoBase}${totalDanoMod > 0 ? '+' + totalDanoMod : totalDanoMod}`
      : habBonus.danoBase;

    const safeMargem = toSafeNumber(habBonus.effectiveMargem, 20, { min: 1, max: 20, integer: true });
    const safeMult = toSafeNumber(habBonus.effectiveMult, 2, { min: 2, max: 10, integer: true });
    const critDice = String(habBonus.danoBase).replace(
      /(\d+)d(\d+)/gi,
      (_, c, s) => `${Number(c) * safeMult}d${s}`
    );
    const critFormula = totalDanoMod
      ? `${critDice}${totalDanoMod > 0 ? '+' + totalDanoMod : totalDanoMod}`
      : critDice;

    const fontes = [...habBonus.fontes];
    if (aeActive === 'ataque') fontes.push(`Ataque Especial +${aeTier.bonus} teste (${aeTier.pe} PE)`);
    if (aeActive === 'dano') fontes.push(`Ataque Especial +${aeTier.bonus} dano (${aeTier.pe} PE)`);

    return {
      periciaMeta,
      totalAtkBonus,
      attrVal,
      danoFormula,
      critFormula,
      safeMargem,
      safeMult,
      effectiveAlcance: habBonus.effectiveAlcance || atk.alcance || '-',
      danoExtraAuto: habBonus.danoExtraAuto || [],
      attackDiceDelta: habBonus.attackDiceDelta || 0,
      explodingD6: Boolean(habBonus.explodingD6),
      isFuzilPrecisao: Boolean(habBonus.isFuzilPrecisao),
      canSnipeAim: Boolean(habBonus.canSnipeAim),
      isAiming: Boolean(habBonus.isAiming),
      versatile: habBonus.versatile || null,
      gripMode: habBonus.gripMode || '1h',
      requiredAmmo,
      missingAmmo,
      compatAmmo,
      selectedAmmo,
      fontes,
      aeActive,
      aeTier,
    };
  };

  let filterText = '';
  const initialState = getState();
  const showAeBar = hasAtaqueEspecial(initialState);
  const initialAeTier = getAtaqueEspecialTier(initialState.agente.nex);

  container.innerHTML = `
    <div class="tab-toolbar">
      <input type="search" id="combate-filter" placeholder="Filtrar ataques..." aria-label="Filtrar ataques" />
      <button type="button" class="btn btn-primary btn-sm" id="btn-new-attack">+ Novo Ataque</button>
    </div>

    <form id="free-roll-form" class="tab-toolbar">
      <input
        type="text"
        id="free-roll-input"
        placeholder="Rolar dados (ex: 2d6+4, 1d20+5)..."
        aria-label="Fórmula de rolagem livre"
      />
      <button type="submit" class="d20-btn" title="Rolar fórmula" aria-label="Rolar dados">${D20_SVG}</button>
    </form>

    ${
      showAeBar
        ? `<div class="ataque-especial-bar" id="ataque-especial-bar">
            <span class="ataque-especial-label">Ataque Especial (+${initialAeTier.bonus} · ${initialAeTier.pe} PE)</span>
            <div class="ataque-especial-pills" role="group" aria-label="Modo de Ataque Especial">
              <button type="button" class="ae-pill active" data-ae-mode="off">Off</button>
              <button type="button" class="ae-pill" data-ae-mode="ataque">+${initialAeTier.bonus} Teste</button>
              <button type="button" class="ae-pill" data-ae-mode="dano">+${initialAeTier.bonus} Dano</button>
              <button type="button" class="ae-pill btn-spend-pe hidden" id="btn-spend-ae-pe" title="Deduzir ${initialAeTier.pe} PE do esforço atual">Gastar ${initialAeTier.pe} PE</button>
            </div>
          </div>`
        : ''
    }

    <div id="attacks-list"></div>
  `;

  const listEl = container.querySelector('#attacks-list');

  const drawList = () => {
    const filtered = filterText
      ? ataques.filter((a) =>
          `${a.nome} ${a.tipo_dano} ${a.alcance}`.toLowerCase().includes(filterText.toLowerCase())
        )
      : ataques;

    if (!filtered.length) {
      listEl.innerHTML = `
        <div class="empty-state">
          <strong>${ataques.length ? 'Nenhum ataque encontrado.' : 'Nenhum ataque cadastrado.'}</strong>
          <p>Clique em "+ Novo Ataque" ou marque o checkbox de equipado de uma arma na aba Inventário.</p>
        </div>
      `;
      return;
    }

    const currentState = getState();

    listEl.innerHTML = filtered
      .map((atk) => {
        const stats = getAttackTestStats(atk, currentState);
        const critDisplay = `${stats.safeMargem}/x${stats.safeMult}`;
        const bonusTooltip = stats.fontes.length ? stats.fontes.join(' · ') : '';
        const safeThumb = sanitizeImageUrl(atk.imagem_url || '');
        const manualExtras = Array.isArray(atk.dano_extra)
          ? atk.dano_extra.filter((ex) => ex && String(ex.dano || '').trim())
          : [];
        const allExtras = [...manualExtras, ...(stats.danoExtraAuto || [])];
        const extrasInline = allExtras.length
          ? ` + ${allExtras.map((ex) => `${ex.dano}${ex.tipo ? ` ${ex.tipo}` : ''}`).join(' + ')}`
          : '';
        const ammoSelectHtml = stats.requiredAmmo
          ? stats.missingAmmo
            ? `<div class="atk-ammo-warning" role="alert">
                ⚠ Sem munição compatível habilitada no Inventário (${escapeHtml(stats.requiredAmmo)})
              </div>`
            : `<div class="atk-ammo-selector">
                <label for="atk-ammo-${escapeHtml(atk.id)}">Munição:</label>
                <select id="atk-ammo-${escapeHtml(atk.id)}" class="atk-ammo-select" data-ammo-select>
                  ${stats.compatAmmo
                    .map((am) => {
                      const amEff = computeItemEffectiveStats(am);
                      const modTag = amEff.melhoriasInfo.length
                        ? ` (${amEff.melhoriasInfo.map((m) => m.nome).join(', ')})`
                        : '';
                      const isSel = stats.selectedAmmo?.id === am.id;
                      return `<option value="${escapeHtml(am.id)}" ${isSel ? 'selected' : ''}>${escapeHtml(am.nome + modTag)}</option>`;
                    })
                    .join('')}
                </select>
              </div>`
          : '';

        const attrDanoLabels = {
          for: 'Força',
          agi: 'Agilidade',
          int: 'Intelecto',
          pre: 'Presença',
          vig: 'Vigor',
          nenhum: 'Nenhum',
        };
        const attrDanoLabel = attrDanoLabels[atk.atributo_dano] || 'Força';

        const quickControlsHtml = [
          stats.isFuzilPrecisao
            ? `<div class="atk-quick-row">
                <button
                  type="button"
                  class="ae-pill ${stats.isAiming ? 'active' : ''}"
                  data-toggle-aim
                  ${stats.canSnipeAim ? '' : 'disabled title="Requer Veterano em Pontaria (+10)"'}
                >Mirar (+5 margem)</button>
                ${
                  stats.canSnipeAim
                    ? stats.isAiming
                      ? '<span class="atk-quick-note is-active">Mirando (+5 margem)</span>'
                      : ''
                    : '<span class="atk-quick-note">Requer Veterano em Pontaria (+10)</span>'
                }
              </div>`
            : '',
          stats.versatile
            ? `<div class="atk-quick-row" role="group" aria-label="Empunhadura de ${escapeHtml(atk.nome)}">
                <button
                  type="button"
                  class="ae-pill ${stats.gripMode === '1h' ? 'active' : ''}"
                  data-grip-mode="1h"
                >${escapeHtml(stats.versatile.oneLabel)} (${escapeHtml(stats.versatile.oneHand)})</button>
                <button
                  type="button"
                  class="ae-pill ${stats.gripMode === '2h' ? 'active' : ''}"
                  data-grip-mode="2h"
                >${escapeHtml(stats.versatile.twoLabel)} (${escapeHtml(stats.versatile.twoHand)})</button>
              </div>`
            : '',
        ]
          .filter(Boolean)
          .join('');

        const linkedItemForAtk = atk.source_item_id
          ? (currentState.itens || itens).find((i) => i.id === atk.source_item_id)
          : null;
        const atkMelhoriasIds = linkedItemForAtk?.melhorias?.length
          ? linkedItemForAtk.melhorias
          : atk.melhorias || [];
        const bodyId = `atk-body-${escapeHtml(atk.id)}`;
        return `
          <div class="item-card" data-atk-id="${escapeHtml(atk.id)}">
            <div class="item-card-header">
              <button
                type="button"
                class="item-card-title-wrap accordion-trigger"
                data-toggle-card
                aria-expanded="false"
                aria-controls="${bodyId}"
              >
                <span class="item-chevron" aria-hidden="true">⌄</span>
                <div style="min-width:0">
                  <div class="item-card-title">${escapeHtml(atk.nome)}</div>
                  <div class="item-card-sub" title="${escapeHtml(bonusTooltip)}">
                    <span>Dano: <strong>${escapeHtml(stats.danoFormula)}${escapeHtml(extrasInline)}</strong></span>
                    <span>Crítico: <strong>${escapeHtml(critDisplay)}</strong></span>
                    <span>Teste: <strong data-atk-bonus>${formatSigned(stats.totalAtkBonus)}</strong></span>
                    ${stats.attackDiceDelta < 0 ? '<span class="atk-penalty-tag">Motosserra: -1d20</span>' : ''}
                  </div>
                  ${
                    stats.missingAmmo
                      ? `<div class="atk-ammo-inline-warn">Sem munição (${escapeHtml(stats.requiredAmmo)})</div>`
                      : ''
                  }
                </div>
              </button>
              <button
                type="button"
                class="d20-btn"
                data-roll-atk
                ${stats.missingAmmo ? `disabled title="Habilite ${escapeHtml(stats.requiredAmmo)} no Inventário para rolar"` : `title="Rolar ataque e dano de ${escapeHtml(atk.nome)}"`}
                aria-label="Rolar ${escapeHtml(atk.nome)}"
              >${D20_SVG}</button>
            </div>
            ${quickControlsHtml ? `<div class="atk-quick-bar">${quickControlsHtml}</div>` : ''}
            <div class="item-card-body" id="${bodyId}">
              <div class="item-body-split">
                <div class="item-body-info">
                  <div class="item-props-list">
                    <span><span class="catalog-meta-label">Ataque Bônus:</span> ${Number(atk.ataque_bonus) || 0}</span>
                    <span><span class="catalog-meta-label">Tipo de Dano:</span> ${escapeHtml(atk.tipo_dano || '—')}</span>
                    <span><span class="catalog-meta-label">Alcance:</span> ${escapeHtml(stats.effectiveAlcance)}</span>
                    <span><span class="catalog-meta-label">Perícia:</span> ${escapeHtml(stats.periciaMeta.nome)}</span>
                    <span><span class="catalog-meta-label">Atributo Dano:</span> ${escapeHtml(attrDanoLabel)}</span>
                  </div>
                  ${ammoSelectHtml}
                  ${
                    allExtras.length
                      ? `<div class="dano-extra-badges">
                          ${allExtras
                            .map(
                              (ex) =>
                                `<span class="dano-extra-pill">+ ${escapeHtml(ex.dano)}${ex.tipo ? ` (${escapeHtml(ex.tipo)})` : ''}${ex.critMult ? ' · Crit' : ''}</span>`
                            )
                            .join('')}
                        </div>`
                      : ''
                  }
                  ${
                    stats.fontes.length
                      ? `<div class="atk-bonus-badges" style="margin-bottom:0; margin-top:4px">
                          ${stats.fontes.map((f) => `<span class="badge badge-accent">${escapeHtml(f)}</span>`).join('')}
                        </div>`
                      : ''
                  }
                  ${atk.descricao ? `<p style="margin:4px 0 0; white-space:pre-line">${escapeHtml(atk.descricao)}</p>` : ''}
                </div>
                ${
                  safeThumb
                    ? `<div class="item-body-media">
                        <img src="${escapeHtml(safeThumb)}" alt="${escapeHtml(atk.nome)}" />
                      </div>`
                    : ''
                }
              </div>
              ${renderMelhoriasAplicadasHtml(atkMelhoriasIds, escapeHtml)}
              <div class="item-card-actions">
                <button type="button" class="btn-danger-text" data-del-atk>Remover</button>
                <div style="display:flex; gap:6px; flex-wrap:wrap">
                  <button type="button" class="btn-accent-text" data-roll-dmg ${stats.missingAmmo ? 'disabled title="Sem munição compatível habilitada no Inventário"' : ''}>Rolar Dano</button>
                  <button type="button" class="btn-accent-text" data-roll-crit ${stats.missingAmmo ? 'disabled title="Sem munição compatível habilitada no Inventário"' : ''}>Rolar Crítico</button>
                  <button type="button" class="btn-accent-text" data-edit-atk>Editar</button>
                </div>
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

    listEl.querySelectorAll('[data-atk-id]').forEach((card) => {
      const id = card.dataset.atkId;
      const atk = ataques.find((a) => a.id === id);
      if (!atk) return;

      card.querySelector('[data-toggle-aim]')?.addEventListener('click', () => {
        const wasOpen = card.classList.contains('open');
        aimModeByAtkId.set(atk.id, !aimModeByAtkId.get(atk.id));
        drawList();
        if (wasOpen) {
          const reopened = listEl.querySelector(`[data-atk-id="${CSS.escape(atk.id)}"]`);
          reopened?.classList.add('open');
        }
      });

      card.querySelectorAll('[data-grip-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const wasOpen = card.classList.contains('open');
          gripModeByAtkId.set(atk.id, btn.dataset.gripMode === '2h' ? '2h' : '1h');
          drawList();
          if (wasOpen) {
            const reopened = listEl.querySelector(`[data-atk-id="${CSS.escape(atk.id)}"]`);
            reopened?.classList.add('open');
          }
        });
      });

      card.querySelector('[data-ammo-select]')?.addEventListener('change', async (e) => {
        const nextAmmoId = String(e.target.value || '').trim();
        const repoCtx = captureRepositoryContext();
        try {
          await repository.updateAtaque(atk.id, { selected_ammo_id: nextAmmoId });
          if (!repoCtx.isValid()) return;
          await refresh();
        } catch (err) {
          if (!repoCtx.isValid()) return;
          showErrorToast(err.message || 'Não foi possível alterar a munição.', 'Erro ao Salvar');
        }
      });

      const rollExtraDamages = (stats, isCrit = false, activeAgent = null) => {
        const manualExtras = Array.isArray(atk.dano_extra) ? atk.dano_extra : [];
        const autoExtras = Array.isArray(stats?.danoExtraAuto) ? stats.danoExtraAuto : [];
        const combined = [...manualExtras, ...autoExtras];
        const mult = stats?.safeMult || 2;

        for (const ex of combined) {
          let formula = String(ex?.dano || '').trim();
          if (!formula) continue;
          if (isCrit && ex?.critMult) {
            formula = formula.replace(/(\d+)d(\d+)/gi, (_, c, s) => `${Number(c) * mult}d${s}`);
          }
          const tipoLabel = String(ex?.tipo || 'Extra').trim();
          const fonteLabel = ex?.fonte ? ` · ${ex.fonte}` : '';
          rollFormula(
            `Dano Extra (${tipoLabel}${fonteLabel}${isCrit && ex?.critMult ? ` x${mult}` : ''}): ${atk.nome}`,
            formula,
            { element: ex?.tipo || '', agent: activeAgent }
          );
        }
      };

      // Clique no D20: rola Teste de Ataque + Dano (ou Crítico automático pela margem efetiva) + Danos Extras
      card.querySelector('[data-roll-atk]')?.addEventListener('click', () => {
        const latest = getState();
        const stats = getAttackTestStats(atk, latest);
        if (stats.missingAmmo) return;
        const aeAtkSuffix = stats.aeActive === 'ataque' ? ` (Ataque Especial +${stats.aeTier.bonus})` : '';
        const aeDmgSuffix = stats.aeActive === 'dano' ? ` (Ataque Especial +${stats.aeTier.bonus})` : '';
        const tipoSuffix = atk.tipo_dano ? ` [${atk.tipo_dano}]` : '';
        const effectiveAttr = stats.attrVal + (stats.attackDiceDelta || 0);
        const testNoteParts = [];
        if (stats.attackDiceDelta < 0) testNoteParts.push('Motosserra: -1d20');
        if (stats.isAiming) testNoteParts.push('Mirando (+5 margem)');
        const testNote = testNoteParts.join(' · ');
        const res = rollOrdemTest(`Ataque: ${atk.nome}${aeAtkSuffix}`, effectiveAttr, stats.totalAtkBonus, {
          agent: latest.agente,
          note: testNote,
        });
        const isCrit = res.chosen >= stats.safeMargem;
        const dmgOpts = {
          element: atk.tipo_dano || '',
          agent: latest.agente,
          explodeOn: stats.explodingD6 ? { sides: 6, value: 6, maxExtras: 30 } : null,
        };
        if (isCrit) {
          rollFormula(
            `Dano Crítico (x${stats.safeMult}): ${atk.nome}${tipoSuffix}${aeDmgSuffix}`,
            stats.critFormula,
            dmgOpts
          );
        } else {
          rollFormula(
            `Dano: ${atk.nome}${tipoSuffix}${aeDmgSuffix}`,
            stats.danoFormula,
            dmgOpts
          );
        }
        rollExtraDamages(stats, isCrit, latest.agente);
      });

      card.querySelector('[data-roll-dmg]')?.addEventListener('click', () => {
        const latest = getState();
        const stats = getAttackTestStats(atk, latest);
        if (stats.missingAmmo) return;
        const aeDmgSuffix = stats.aeActive === 'dano' ? ` (Ataque Especial +${stats.aeTier.bonus})` : '';
        const tipoSuffix = atk.tipo_dano ? ` [${atk.tipo_dano}]` : '';
        rollFormula(`Dano: ${atk.nome}${tipoSuffix}${aeDmgSuffix}`, stats.danoFormula, {
          element: atk.tipo_dano || '',
          agent: latest.agente,
          explodeOn: stats.explodingD6 ? { sides: 6, value: 6, maxExtras: 30 } : null,
        });
        rollExtraDamages(stats, false, latest.agente);
      });

      card.querySelector('[data-roll-crit]')?.addEventListener('click', () => {
        const latest = getState();
        const stats = getAttackTestStats(atk, latest);
        if (stats.missingAmmo) return;
        const aeDmgSuffix = stats.aeActive === 'dano' ? ` (Ataque Especial +${stats.aeTier.bonus})` : '';
        const tipoSuffix = atk.tipo_dano ? ` [${atk.tipo_dano}]` : '';
        rollFormula(`Crítico (x${stats.safeMult}): ${atk.nome}${tipoSuffix}${aeDmgSuffix}`, stats.critFormula, {
          element: atk.tipo_dano || '',
          agent: latest.agente,
          explodeOn: stats.explodingD6 ? { sides: 6, value: 6, maxExtras: 30 } : null,
        });
        rollExtraDamages(stats, true, latest.agente);
      });

      card.querySelector('[data-edit-atk]')?.addEventListener('click', () => {
        openAttackModal(agente.id, atk, refresh);
      });

      const delAtkBtn = card.querySelector('[data-del-atk]');
      delAtkBtn?.addEventListener('click', async () => {
        await runWithButtonLock(delAtkBtn, () =>
          runWithKeyLock(`atk:delete:${atk.id}`, async () => {
            if (confirm(`Remover ataque "${atk.nome}"?`)) {
              const repoCtx = captureRepositoryContext();
              try {
                await repository.deleteAtaque(atk.id);
                if (!repoCtx.isValid()) return;
                await refresh();
              } catch (err) {
                if (!repoCtx.isValid()) return;
                showErrorToast(err.message || 'Não foi possível remover o ataque.', 'Erro ao Salvar');
              }
            }
          })
        );
      });
    });
  };

  drawList();

  const aeBar = container.querySelector('#ataque-especial-bar');
  const spendAeBtn = container.querySelector('#btn-spend-ae-pe');
  aeBar?.querySelectorAll('[data-ae-mode]').forEach((pill) => {
    pill.addEventListener('click', () => {
      ataqueEspecialMode = pill.dataset.aeMode || 'off';
      aeBar.classList.toggle('is-active', ataqueEspecialMode !== 'off');
      spendAeBtn?.classList.toggle('hidden', ataqueEspecialMode === 'off');
      aeBar.querySelectorAll('[data-ae-mode]').forEach((p) => {
        p.classList.toggle('active', p === pill);
      });
      drawList();
    });
  });

  spendAeBtn?.addEventListener('click', async () => {
    let insufficient = null;
    let applied = null;

    const buildPatch = (latest) => {
      const ag = latest.agente || agente;
      const tier = getAtaqueEspecialTier(ag.nex);
      if (!tier) return null;
      const peMax = latest.max?.peMax ?? Math.max(1, Number(ag.pe_atual) || 1);
      const peAtual = toSafeNumber(ag.pe_atual, peMax, { min: 0, integer: true });
      const peTurnoMax = calcPePorTurno(ag.nex) + (latest.combate?.passivos?.peTurnoExtra || 0);

      if (peAtual < tier.pe) {
        insufficient = { peAtual, cost: tier.pe };
        return null;
      }

      const novoPe = Math.max(0, peAtual - tier.pe);
      applied = { cost: tier.pe, novoPe, peMax, peTurnoMax };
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
      const latest = getState();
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

    const warnTurno = applied.cost > applied.peTurnoMax ? ` (⚠ acima do limite de ${applied.peTurnoMax} PE/turno)` : '';
    showNoticeToast(
      `-${applied.cost} PE gastos (Ataque Especial)`,
      `Esforço atual: ${applied.novoPe} / ${applied.peMax}${warnTurno}`
    );
  });

  container.querySelector('#combate-filter').addEventListener('input', (e) => {
    filterText = e.target.value.trim();
    drawList();
  });

  container.querySelector('#free-roll-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = container.querySelector('#free-roll-input');
    const formula = input.value.trim();
    if (!formula) return;
    rollFormula('Rolagem Livre', formula, { agent: getState().agente });
  });

  container.querySelector('#btn-new-attack').addEventListener('click', () => {
    openAttackModal(agente.id, null, refresh);
  });

  const syncSkillBonuses = (periciaId = null) => {
    const latest = getState();
    listEl.querySelectorAll('[data-atk-id]').forEach((card) => {
      const atk = ataques.find((a) => a.id === card.dataset.atkId);
      if (!atk) return;
      const { periciaMeta, totalAtkBonus } = getAttackTestStats(atk, latest);
      if (periciaId && periciaMeta.id !== periciaId) return;
      const bonusEl = card.querySelector('[data-atk-bonus]');
      if (bonusEl) {
        bonusEl.textContent = formatSigned(totalAtkBonus);
      }
    });
  };

  return { syncSkillBonuses };
}

function openAttackModal(agenteId, existing, refresh) {
  const atk = existing || {
    nome: '',
    dano: '1d6',
    critico_margem: 20,
    critico_multiplicador: 2,
    ataque_bonus: 0,
    tipo_dano: 'Corte',
    alcance: '-',
    pericia: 'luta',
    atributo_dano: 'for',
    dano_extra: [],
    imagem_url: '',
    descricao: '',
  };

  let currentImageUrl = sanitizeImageUrl(atk.imagem_url || '');
  const initialExtras = Array.isArray(atk.dano_extra)
    ? atk.dano_extra.map((ex) => ({
        dano: String(ex?.dano || '').trim(),
        tipo: String(ex?.tipo || '').trim(),
      }))
    : [];

  const periciaOpts = ['luta', 'pontaria', 'ocultismo', 'atletismo']
    .map((pid) => {
      const p = PERICIAS_LIST.find((x) => x.id === pid);
      return `<option value="${pid}" ${atk.pericia === pid ? 'selected' : ''}>${p.nome}</option>`;
    })
    .join('');

  const attrDanoOpts = [
    { val: 'for', label: 'Força' },
    { val: 'agi', label: 'Agilidade' },
    { val: 'int', label: 'Intelecto' },
    { val: 'pre', label: 'Presença' },
    { val: 'vig', label: 'Vigor' },
    { val: 'nenhum', label: 'Nenhum' },
  ]
    .map((o) => `<option value="${o.val}" ${atk.atributo_dano === o.val ? 'selected' : ''}>${o.label}</option>`)
    .join('');

  const curAlcanceRaw = String(atk.alcance || '-').trim() || '-';
  const hasStdAlcance = ARMA_ALCANCES.some((o) => o.value.toLowerCase() === curAlcanceRaw.toLowerCase());
  const alcanceOpts = [
    ...(hasStdAlcance ? [] : [{ value: curAlcanceRaw, label: curAlcanceRaw }]),
    ...ARMA_ALCANCES,
  ]
    .map(
      (o) =>
        `<option value="${escapeHtml(o.value)}" ${o.value.toLowerCase() === curAlcanceRaw.toLowerCase() ? 'selected' : ''}>${escapeHtml(o.label)}</option>`
    )
    .join('');

  openModal({
    title: existing ? 'Editar Ataque' : 'Novo Ataque',
    bodyHtml: `
      <form id="attack-form" class="form-grid">
        <div class="form-group full">
          <label class="form-label">Imagem (opcional)</label>
          <div class="item-img-picker">
            <button type="button" class="item-img-preview-btn" id="btn-atk-img-pick" title="Selecionar e recortar imagem 1:1">
              ${
                currentImageUrl
                  ? `<img src="${escapeHtml(currentImageUrl)}" alt="Pré-visualização do ataque" />`
                  : `<span class="item-img-preview-placeholder"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg><span>Imagem</span></span>`
              }
            </button>
            <div class="item-img-actions">
              <button type="button" class="btn btn-outline btn-sm" id="btn-atk-img-choose">${currentImageUrl ? 'Trocar imagem' : 'Escolher imagem'}</button>
              <button type="button" class="btn-danger-text ${currentImageUrl ? '' : 'hidden'}" id="btn-atk-img-remove">Remover imagem</button>
            </div>
            <input type="file" id="atk-img-file-input" accept="image/png,image/jpeg,image/webp" class="hidden" />
          </div>
        </div>
        <div class="form-group full">
          <label class="form-label">Nome do Ataque / Arma *</label>
          <input name="nome" type="text" value="${escapeHtml(atk.nome)}" placeholder="Ex: Katana" required />
        </div>
        <div class="form-group">
          <label class="form-label">Perícia de Ataque</label>
          <select name="pericia">${periciaOpts}</select>
        </div>
        <div class="form-group">
          <label class="form-label">Bônus Extra no Teste</label>
          <input name="ataque_bonus" type="number" value="${Number(atk.ataque_bonus) || 0}" />
        </div>
        <div class="form-group">
          <label class="form-label">Dano Base</label>
          <input name="dano" type="text" value="${escapeHtml(atk.dano)}" placeholder="Ex: 1d10" />
        </div>
        <div class="form-group">
          <label class="form-label">Atributo no Dano</label>
          <select name="atributo_dano">${attrDanoOpts}</select>
        </div>
        <div class="form-group">
          <label class="form-label">Margem de Crítico</label>
          <input name="critico_margem" type="number" min="1" max="20" value="${Number(atk.critico_margem) || 20}" />
        </div>
        <div class="form-group">
          <label class="form-label">Multiplicador Crítico (x)</label>
          <input name="critico_multiplicador" type="number" min="2" max="6" value="${Number(atk.critico_multiplicador) || 2}" />
        </div>
        <div class="form-group">
          <label class="form-label">Tipo de Dano</label>
          <select name="tipo_dano">${renderTipoDanoOptions(atk.tipo_dano)}</select>
        </div>
        <div class="form-group">
          <label class="form-label">Alcance</label>
          <select name="alcance">${alcanceOpts}</select>
        </div>
        <div class="form-group full dano-extra-section">
          <div class="dano-extra-header">
            <span class="dano-extra-header-label">Dano extra:</span>
            <button type="button" class="btn btn-primary btn-sm" id="btn-atk-add-extra">Adicionar</button>
          </div>
          <div class="dano-extra-list" id="atk-dano-extra-list">
            ${initialExtras
              .map(
                (ex, idx) => `
              <div class="dano-extra-card" data-extra-row="${idx}">
                <div class="dano-extra-row">
                  <div class="form-group">
                    <label class="form-label">Dano *</label>
                    <input type="text" data-extra-dano value="${escapeHtml(ex.dano)}" placeholder="Ex: 1d6" required />
                  </div>
                  <div class="form-group">
                    <label class="form-label">Tipo *</label>
                    <select data-extra-tipo>${renderTipoDanoOptions(ex.tipo || 'Sangue')}</select>
                  </div>
                  <button type="button" class="btn-danger-text" data-remove-extra>Remover</button>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
        <div class="form-group full">
          <label class="form-label">Observações</label>
          <textarea name="descricao" placeholder="Detalhes, maldições ou modificações...">${escapeHtml(atk.descricao)}</textarea>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-outline" data-close-modal>Cancelar</button>
      <button type="submit" form="attack-form" class="btn btn-primary">Salvar</button>
    `,
    onMount: (el) => {
      const form = el.querySelector('#attack-form');
      const submitBtn = el.querySelector('button[type="submit"][form="attack-form"]');

      // Upload e recorte 1:1 de imagem
      const imgPickBtn = form.querySelector('#btn-atk-img-pick');
      const imgChooseBtn = form.querySelector('#btn-atk-img-choose');
      const imgRemoveBtn = form.querySelector('#btn-atk-img-remove');
      const imgFileInput = form.querySelector('#atk-img-file-input');

      const syncImgPickerUI = () => {
        if (!imgPickBtn) return;
        imgPickBtn.innerHTML = currentImageUrl
          ? `<img src="${escapeHtml(currentImageUrl)}" alt="Pré-visualização do ataque" />`
          : `<span class="item-img-preview-placeholder"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg><span>Imagem</span></span>`;
        if (imgChooseBtn) imgChooseBtn.textContent = currentImageUrl ? 'Trocar imagem' : 'Escolher imagem';
        if (imgRemoveBtn) imgRemoveBtn.classList.toggle('hidden', !currentImageUrl);
      };

      const triggerImgFile = () => {
        if (!imgFileInput) return;
        imgFileInput.value = '';
        imgFileInput.click();
      };
      imgPickBtn?.addEventListener('click', triggerImgFile);
      imgChooseBtn?.addEventListener('click', triggerImgFile);
      imgRemoveBtn?.addEventListener('click', () => {
        currentImageUrl = '';
        syncImgPickerUI();
      });
      imgFileInput?.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        void openImageCropModal(file, {
          stacked: true,
          onConfirm: (croppedDataUrl) => {
            currentImageUrl = sanitizeImageUrl(croppedDataUrl);
            syncImgPickerUI();
            return true;
          },
        });
      });

      // Dano extra dinâmico
      const extraList = form.querySelector('#atk-dano-extra-list');
      const addExtraBtn = form.querySelector('#btn-atk-add-extra');
      const wireRemove = (scope) => {
        scope.querySelectorAll('[data-remove-extra]').forEach((btn) => {
          btn.addEventListener('click', () => {
            btn.closest('[data-extra-row]')?.remove();
          });
        });
      };
      if (extraList) wireRemove(extraList);

      addExtraBtn?.addEventListener('click', () => {
        if (!extraList) return;
        const idx = extraList.querySelectorAll('[data-extra-row]').length;
        const card = document.createElement('div');
        card.className = 'dano-extra-card';
        card.dataset.extraRow = String(idx);
        card.innerHTML = `
          <div class="dano-extra-row">
            <div class="form-group">
              <label class="form-label">Dano *</label>
              <input type="text" data-extra-dano value="" placeholder="Ex: 1d6" required />
            </div>
            <div class="form-group">
              <label class="form-label">Tipo *</label>
              <select data-extra-tipo>${renderTipoDanoOptions('Sangue')}</select>
            </div>
            <button type="button" class="btn-danger-text" data-remove-extra>Remover</button>
          </div>
        `;
        extraList.appendChild(card);
        bindFormGroupLabels(card);
        wireRemove(card);
        card.querySelector('[data-extra-dano]')?.focus();
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        await runWithButtonLock(submitBtn, () =>
          runWithKeyLock(`atk:save:${existing?.id || 'new'}`, async () => {
            const fd = new FormData(form);
            const danoExtra = [];
            form.querySelectorAll('[data-extra-row]').forEach((row) => {
              const d = String(row.querySelector('[data-extra-dano]')?.value || '').trim();
              const t = String(row.querySelector('[data-extra-tipo]')?.value || '').trim();
              if (d) danoExtra.push({ dano: d, tipo: t });
            });

            const payload = {
              nome: String(fd.get('nome') || '').trim(),
              pericia: String(fd.get('pericia') || 'luta'),
              ataque_bonus: Number(fd.get('ataque_bonus') || 0),
              dano: String(fd.get('dano') || '1d4').trim(),
              atributo_dano: String(fd.get('atributo_dano') || 'nenhum'),
              critico_margem: Number(fd.get('critico_margem') || 20),
              critico_multiplicador: Number(fd.get('critico_multiplicador') || 2),
              tipo_dano: String(fd.get('tipo_dano') || '').trim(),
              alcance: String(fd.get('alcance') || '-').trim(),
              dano_extra: danoExtra,
              imagem_url: sanitizeImageUrl(currentImageUrl),
              descricao: String(fd.get('descricao') || '').trim(),
            };

            try {
              if (existing) {
                await repository.updateAtaque(existing.id, payload);
              } else {
                await repository.createAtaque(agenteId, payload);
              }
              closeModal();
              await refresh();
            } catch (err) {
              showErrorToast(err.message || 'Não foi possível salvar o ataque.', 'Erro ao Salvar');
            }
          })
        );
      });
    },
  });
}
