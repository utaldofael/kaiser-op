/**
 * Aba 4 — INVENTÁRIO (Prestígio, Patente, Limite de Itens/Crédito, Carga/Sobrecarga e CRUD)
 */

import {
  MELHORIAS_META,
  MUNICOES_OFICIAIS,
  canItemHaveCheckbox,
  checkMelhoriaCompatibility,
  classifyItemForMelhorias,
  computeItemEffectiveStats,
  getExplosiveCombatProfile,
  isExplosiveItem,
  loadMelhoriasCatalog,
  normalizeItemMelhorias,
  renderMelhoriasAplicadasHtml,
  supportsMelhorias,
} from '../rules/melhorias.js';
import { CREDITO_OPCOES, PATENTES, calcPatente, renderTipoDanoOptions } from '../rules/ordem-v13.js';
import { captureRepositoryContext, repository } from '../services/repository.js';
import { runWithButtonLock, runWithKeyLock } from '../utils/asyncLock.js';
import { openImageCropModal, showNoticeToast } from '../utils/image.js';
import { bindFormGroupLabels, closeModal, escapeHtml, openModal, showErrorToast } from '../utils/modal.js';
import { sanitizeImageUrl, toSafeNumber } from '../utils/sanitize.js';

const ARMA_ALCANCES = [
  { value: '-', label: '- (Corpo a corpo)' },
  { value: 'Curto', label: 'Curto' },
  { value: 'Médio', label: 'Médio' },
  { value: 'Longo', label: 'Longo' },
  { value: 'Extremo', label: 'Extremo' },
];

function buildMunicaoOptions(currentValue) {
  const raw = String(currentValue || '').trim();
  const norm = raw.toLowerCase();
  const normalizedVal =
    !norm || norm === 'nenhuma' || norm === '-'
      ? ''
      : norm === 'foguete'
      ? 'Foguetes'
      : MUNICOES_OFICIAIS.find((o) => o.toLowerCase() === norm) || raw;

  const opts = [`<option value="" ${normalizedVal === '' ? 'selected' : ''}>Nenhuma</option>`];
  for (const m of MUNICOES_OFICIAIS) {
    opts.push(
      `<option value="${escapeHtml(m)}" ${normalizedVal.toLowerCase() === m.toLowerCase() ? 'selected' : ''}>${escapeHtml(m)}</option>`
    );
  }
  if (normalizedVal && !MUNICOES_OFICIAIS.some((o) => o.toLowerCase() === normalizedVal.toLowerCase())) {
    opts.push(`<option value="${escapeHtml(normalizedVal)}" selected>${escapeHtml(normalizedVal)} (Personalizada)</option>`);
  }
  return opts.join('');
}

const INV_GROUP_ORDER = [
  { tipo: 'arma', label: 'Armas' },
  { tipo: 'protecao', label: 'Proteções' },
  { tipo: 'municao', label: 'Munições' },
  { tipo: 'amaldicoado', label: 'Itens Amaldiçoados' },
  { tipo: 'geral', label: 'Geral' },
];

function buildAlcanceOptions(currentValue) {
  const val = String(currentValue || '-').trim() || '-';
  const hasMatch = ARMA_ALCANCES.some((o) => o.value.toLowerCase() === val.toLowerCase());
  const opts = ARMA_ALCANCES.map(
    (o) =>
      `<option value="${escapeHtml(o.value)}" ${o.value.toLowerCase() === val.toLowerCase() ? 'selected' : ''}>${escapeHtml(o.label)}</option>`
  );
  if (!hasMatch) {
    opts.push(`<option value="${escapeHtml(val)}" selected>${escapeHtml(val)} (Personalizado)</option>`);
  }
  return opts.join('');
}

/**
 * Sincroniza uma arma ou explosivo do Inventário com a aba Combate de forma idempotente,
 * usando `source_item_id` para evitar duplicação de ataques.
 */
export async function syncWeaponWithCombate(
  agenteId,
  item,
  equipado,
  repoCtx = captureRepositoryContext()
) {
  const explosiveProfile = getExplosiveCombatProfile(item);
  const isCombatSyncable = item && (item.tipo === 'arma' || Boolean(explosiveProfile));
  if (!isCombatSyncable) return { action: 'noop' };
  if (!repoCtx.isValid()) return { action: 'aborted', reason: 'context_changed' };

  const ataques = await repository.listAtaques(agenteId);
  if (!repoCtx.isValid()) return { action: 'aborted', reason: 'context_changed' };
  const linkedList = ataques.filter((a) => a.source_item_id === item.id);

  if (equipado) {
    const primary = linkedList[0] || null;
    const attackPayload = explosiveProfile
      ? {
          source_item_id: item.id,
          nome: item.nome,
          dano: item.detalhes?.dano || explosiveProfile.dano,
          critico_margem: 20,
          critico_multiplicador: 2,
          ataque_bonus: primary ? toSafeNumber(primary.ataque_bonus, 0, { integer: true }) : 0,
          tipo_dano: item.detalhes?.tipo_dano || explosiveProfile.tipo_dano,
          alcance: item.detalhes?.alcance || explosiveProfile.alcance,
          pericia: item.detalhes?.pericia || explosiveProfile.pericia,
          atributo_dano: 'nenhum',
          dano_extra: [],
          melhorias: [],
          imagem_url: sanitizeImageUrl(item.imagem_url || ''),
          descricao: item.descricao || '',
        }
      : {
          source_item_id: item.id,
          nome: item.nome,
          dano: item.detalhes?.dano || '1d6',
          critico_margem: toSafeNumber(item.detalhes?.critico_margem, 20, { min: 1, max: 20, integer: true }),
          critico_multiplicador: toSafeNumber(item.detalhes?.critico_multiplicador, 2, { min: 2, max: 10, integer: true }),
          ataque_bonus: primary ? toSafeNumber(primary.ataque_bonus, 0, { integer: true }) : 0,
          tipo_dano: item.detalhes?.tipo_dano || '',
          alcance: item.detalhes?.alcance || '-',
          pericia: item.detalhes?.pericia || 'luta',
          atributo_dano: item.detalhes?.atributo_dano || 'for',
          municao: item.detalhes?.municao || '',
          dano_extra: Array.isArray(item.detalhes?.dano_extra)
            ? structuredClone(item.detalhes.dano_extra)
            : [],
          melhorias: normalizeItemMelhorias(item.melhorias),
          imagem_url: sanitizeImageUrl(item.imagem_url || ''),
          descricao: item.descricao || '',
        };

    if (primary) {
      if (!repoCtx.isValid()) return { action: 'aborted', reason: 'context_changed' };
      await repository.updateAtaque(primary.id, attackPayload);
      for (const extra of linkedList.slice(1)) {
        if (!repoCtx.isValid()) return { action: 'aborted', reason: 'context_changed' };
        await repository.deleteAtaque(extra.id);
      }
      return { action: 'updated', ataqueId: primary.id };
    }

    if (!repoCtx.isValid()) return { action: 'aborted', reason: 'context_changed' };
    const created = await repository.createAtaque(agenteId, attackPayload);
    return { action: 'created', ataqueId: created?.id || null };
  }

  if (linkedList.length > 0) {
    for (const linked of linkedList) {
      if (!repoCtx.isValid()) return { action: 'aborted', reason: 'context_changed' };
      await repository.deleteAtaque(linked.id);
    }
    return { action: 'removed', count: linkedList.length };
  }

  return { action: 'noop' };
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
  const patente = calcPatente(agente.pontos_prestigio, itens, agente);
  const { carga } = combate;
  const hasAnyOverride = Boolean(patente.hasManualOverrides || carga.hasManualMax);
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
        ${
          hasAnyOverride
            ? `<button type="button" class="inv-auto-reset-btn" id="btn-inv-reset-auto" title="Restaurar Limites, Crédito e Carga Máxima para o cálculo automático">↺ Auto</button>`
            : ''
        }
      </div>

      <div class="cat-grid">
        <span></span>
        <span class="cat-head">CAT I</span>
        <span class="cat-head">CAT II</span>
        <span class="cat-head">CAT III</span>
        <span class="cat-head">CAT IV</span>

        <span class="inv-label">Limite de Itens</span>
        ${patente.limites
          .map(
            (lim, i) => `
          <input
            type="number"
            min="0"
            max="99"
            class="inv-limit-input"
            data-limit-idx="${i}"
            value="${lim}"
            aria-label="Limite de itens Categoria ${ROMAN[i + 1]}"
            title="Editável manualmente (automático pela Patente: ${patente.autoLimites[i]})"
          />
        `
          )
          .join('')}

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
          <select id="inv-credito" class="inv-credito-select" aria-label="Limite de Crédito" title="Automático pela Patente: ${escapeHtml(patente.autoCredito)}">
            ${CREDITO_OPCOES.map(
              (opt) =>
                `<option value="${escapeHtml(opt)}" ${patente.credito === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`
            ).join('')}
          </select>
        </div>
        <div class="inv-metric">
          <span class="inv-label">Carga</span>
          <div
            class="inv-carga-edit-wrap"
            data-load-box
            title="Automático: ${carga.autoMax}${carga.bonusMochilaMilitar ? ` (inclui +${carga.bonusMochilaMilitar} Mochila Militar)` : ''} | Máximo absoluto: ${carga.limiteAbsoluto}"
          >
            <span class="inv-box ${carga.sobrecarregado ? 'is-over' : ''}" style="min-width:34px; text-align:center">${carga.atual}</span>
            <span style="color:var(--color-text-muted)">/</span>
            <input
              type="number"
              min="0"
              max="999"
              id="inv-carga-max"
              class="inv-carga-input"
              value="${carga.max}"
              aria-label="Carga Máxima"
              title="Carga máxima editável manualmente (automático: ${carga.autoMax})"
            />
          </div>
          ${
            carga.excedeuLimite
              ? '<span class="badge badge-danger" data-load-status="limit-exceeded" role="status">⛔ IMPOSSÍVEL CARREGAR</span>'
              : carga.sobrecarregado
              ? '<span class="badge badge-danger" data-load-status="overloaded" role="status">⚠ SOBRECARGA (-5 / -3m)</span>'
              : ''
          }
        </div>
      </div>

      ${
        carga.excedeuLimite
          ? `<div class="inv-load-alert" data-load-alert="limit-exceeded" role="alert">
              <strong>⛔ Limite absoluto de carga excedido (${carga.atual} / ${carga.limiteAbsoluto} máx.):</strong>
              O peso carregado ultrapassou o dobro da capacidade normal (${carga.max}). Remova ou reduza itens para respeitar o limite máximo.
            </div>`
          : ''
      }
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

    const renderItemCard = (item) => {
      const eff = computeItemEffectiveStats(item);
      const showCheckbox = canItemHaveCheckbox(item);
      const isEditLocked = Boolean(item.equipado && (item.tipo === 'arma' || item.tipo === 'protecao'));
      const subInfo = [];
      if (item.tipo === 'arma' && item.detalhes?.dano) {
        subInfo.push(`Dano: <strong>${escapeHtml(eff.danoBaseEfetivo)}</strong>`);
        subInfo.push(`Crítico: <strong>${eff.margemEfetiva}/x${eff.multEfetivo}</strong>`);
      } else if (eff.defesaEfetiva > 0) {
        subInfo.push(`Defesa: <strong>+${eff.defesaEfetiva}</strong>`);
      }
      subInfo.push(`Cat. ${ROMAN[eff.categoriaEfetiva] ?? '0'}`);
      subInfo.push(`${eff.espacosEfetivos} esp.`);

      const detailParts = [];
      detailParts.push(
        `<span><span class="catalog-meta-label">Categoria:</span> ${ROMAN[eff.categoriaEfetiva] ?? '0'}${
          eff.categoriaEfetiva !== eff.baseCategoria ? ` (base ${ROMAN[eff.baseCategoria] ?? '0'})` : ''
        }</span>`
      );
      if (item.detalhes?.dano && String(item.detalhes.dano).trim() !== '0') {
        detailParts.push(`<span><span class="catalog-meta-label">Dano:</span> ${escapeHtml(eff.danoBaseEfetivo)}</span>`);
      }
      if (item.detalhes?.critico_margem || item.detalhes?.critico_multiplicador) {
        const critTxt = eff.margemEfetiva < 20 ? `${eff.margemEfetiva}/x${eff.multEfetivo}` : `x${eff.multEfetivo}`;
        detailParts.push(`<span><span class="catalog-meta-label">Crítico:</span> ${escapeHtml(critTxt)}</span>`);
      }
      if (eff.alcanceEfetivo && eff.alcanceEfetivo !== '-') {
        detailParts.push(`<span><span class="catalog-meta-label">Alcance:</span> ${escapeHtml(eff.alcanceEfetivo)}</span>`);
      }
      if (item.detalhes?.tipo_dano) {
        detailParts.push(`<span><span class="catalog-meta-label">Tipo:</span> ${escapeHtml(item.detalhes.tipo_dano)}</span>`);
      }
      if (eff.defesaEfetiva > 0) {
        detailParts.push(`<span><span class="catalog-meta-label">Defesa:</span> +${eff.defesaEfetiva}</span>`);
      }
      detailParts.push(`<span><span class="catalog-meta-label">Espaços:</span> ${eff.espacosEfetivos}</span>`);
      if (item.detalhes?.municao) {
        detailParts.push(`<span><span class="catalog-meta-label">Munição:</span> ${escapeHtml(item.detalhes.municao)}</span>`);
      }

      const bodyId = `item-body-${escapeHtml(item.id)}`;
      const safeThumb = sanitizeImageUrl(item.imagem_url || '');
      const extras = Array.isArray(item.detalhes?.dano_extra) ? item.detalhes.dano_extra : [];
      return `
        <div class="item-card" data-item-id="${escapeHtml(item.id)}">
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
                <div class="item-card-title">${escapeHtml(item.nome)}</div>
                <div class="item-card-sub">${subInfo.map((s) => `<span>${s}</span>`).join('')}</div>
              </div>
            </button>
            ${
              showCheckbox
                ? `<label title="Habilitar / Equipar" style="display:flex; align-items:center; gap:4px">
                    <input type="checkbox" class="equip-checkbox" data-equip aria-label="Equipar ${escapeHtml(item.nome)}" ${item.equipado ? 'checked' : ''} />
                  </label>`
                : ''
            }
          </div>
          <div class="item-card-body" id="${bodyId}">
            <div class="item-body-split">
              <div class="item-body-info">
                ${item.subtipo ? `<div style="font-style:italic; color:var(--color-text-muted); font-size:12px">${escapeHtml(item.subtipo)}</div>` : ''}
                <div class="item-props-list">${detailParts.join('')}</div>
                ${
                  eff.melhoriasInfo.length
                    ? `<div class="dano-extra-badges">${eff.melhoriasInfo
                        .map(
                          (m) =>
                            `<span class="dano-extra-pill">${escapeHtml(m.nome)}${m.elemento ? ` · ${escapeHtml(m.elemento)}` : ''}</span>`
                        )
                        .join('')}</div>`
                    : ''
                }
                ${
                  extras.length
                    ? `<div class="dano-extra-badges">${extras
                        .map(
                          (ex) =>
                            `<span class="dano-extra-pill">+ ${escapeHtml(ex.dano)}${ex.tipo ? ` (${escapeHtml(ex.tipo)})` : ''}</span>`
                        )
                        .join('')}</div>`
                    : ''
                }
                <p style="margin:4px 0 0; white-space:pre-line; line-height:1.55">${escapeHtml(item.descricao || 'Sem descrição.')}</p>
              </div>
              ${
                safeThumb
                  ? `<div class="item-body-media">
                      <img src="${escapeHtml(safeThumb)}" alt="${escapeHtml(item.nome)}" />
                    </div>`
                  : ''
              }
            </div>
            ${renderMelhoriasAplicadasHtml(eff.melhoriasIds, escapeHtml)}
            <div class="item-card-actions">
              <button type="button" class="btn-danger-text" data-del-item>Remover</button>
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap">
                ${isEditLocked ? '<span class="edit-locked-hint">Desequipe para editar</span>' : ''}
                ${item.tipo === 'arma' ? '<button type="button" class="btn-accent-text" data-to-attack>+ Enviar p/ Combate</button>' : ''}
                <button
                  type="button"
                  class="btn-accent-text"
                  data-edit-item
                  ${isEditLocked ? 'disabled title="Desequipe o item antes de editar ou alterar melhorias"' : ''}
                >Editar</button>
              </div>
            </div>
          </div>
        </div>
      `;
    };

    const groupedHtml = [];
    for (const grp of INV_GROUP_ORDER) {
      const groupItems = filtered
        .filter((i) => (grp.tipo === 'geral' ? !['arma', 'protecao', 'municao', 'amaldicoado'].includes(i.tipo) : i.tipo === grp.tipo))
        .sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'));
      if (!groupItems.length) continue;
      groupedHtml.push(`
        <div class="inv-group">
          <div class="inv-group-header">
            <span>${escapeHtml(grp.label)}</span>
            <span class="inv-group-count">${groupItems.length}</span>
          </div>
          <div class="inv-group-items">
            ${groupItems.map(renderItemCard).join('')}
          </div>
        </div>
      `);
    }
    listEl.innerHTML = groupedHtml.join('');

    listEl.querySelectorAll('[data-toggle-card]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const card = btn.closest('.item-card');
        if (!card) return;
        const isOpen = card.classList.toggle('open');
        btn.setAttribute('aria-expanded', String(isOpen));
      });
    });

    listEl.querySelectorAll('[data-item-id]').forEach((card) => {
      const item = itens.find((i) => i.id === card.dataset.itemId);
      if (!item) return;

      const equipCb = card.querySelector('[data-equip]');
      equipCb?.addEventListener('change', async (e) => {
        const checked = e.target.checked;
        let executed = false;
        await runWithButtonLock(equipCb, () =>
          runWithKeyLock(`item:sync:${item.id}`, async () => {
            executed = true;
            const repoCtx = captureRepositoryContext();
            const prevEquipado = Boolean(item.equipado);
            let updated;
            try {
              updated = await repository.updateItem(item.id, { equipado: checked });
            } catch (err) {
              equipCb.checked = prevEquipado;
              showErrorToast(err.message || 'Não foi possível atualizar o item.', 'Erro ao Salvar');
              return;
            }
            if (!repoCtx.isValid()) return;

            let syncRes = null;
            if (item.tipo === 'arma' || isExplosiveItem(item)) {
              try {
                syncRes = await syncWeaponWithCombate(
                  agente.id,
                  updated || { ...item, equipado: checked },
                  checked,
                  repoCtx
                );
              } catch (syncErr) {
                if (!repoCtx.isValid()) return;
                try {
                  await repository.updateItem(item.id, { equipado: prevEquipado });
                  equipCb.checked = prevEquipado;
                  showErrorToast(
                    syncErr.message || 'Não foi possível sincronizar o item com Combate. O estado anterior foi restaurado.',
                    'Erro de Sincronização'
                  );
                } catch {
                  equipCb.checked = prevEquipado;
                  showErrorToast(
                    'Falha ao sincronizar com Combate e não foi possível restaurar o estado anterior do item. Verifique o inventário e a aba Combate.',
                    'Inconsistência de Dados'
                  );
                }
                return;
              }
            }

            if (!repoCtx.isValid() || syncRes?.action === 'aborted') return;
            await refresh();
            if (syncRes?.action === 'created') {
              showNoticeToast('Equipado em Combate', `"${item.nome}" adicionada à aba Combate.`);
            } else if (syncRes?.action === 'removed') {
              showNoticeToast('Desequipado', `"${item.nome}" removida da aba Combate.`);
            }
          })
        );
        if (!executed) {
          equipCb.checked = !checked;
        }
      });

      const toAtkBtn = card.querySelector('[data-to-attack]');
      toAtkBtn?.addEventListener('click', async () => {
        await runWithButtonLock(toAtkBtn, () =>
          runWithKeyLock(`item:sync:${item.id}`, async () => {
            const repoCtx = captureRepositoryContext();
            const prevEquipado = Boolean(item.equipado);
            let updated;
            try {
              updated = await repository.updateItem(item.id, { equipado: true });
            } catch (err) {
              showErrorToast(err.message || 'Não foi possível equipar o item.', 'Erro ao Salvar');
              return;
            }
            if (!repoCtx.isValid()) return;

            let syncRes;
            try {
              syncRes = await syncWeaponWithCombate(
                agente.id,
                updated || { ...item, equipado: true },
                true,
                repoCtx
              );
            } catch (syncErr) {
              if (!repoCtx.isValid()) return;
              if (!prevEquipado) {
                try {
                  await repository.updateItem(item.id, { equipado: prevEquipado });
                  showErrorToast(
                    syncErr.message || 'Não foi possível adicionar o ataque. O estado do item foi restaurado.',
                    'Erro de Sincronização'
                  );
                } catch {
                  showErrorToast(
                    'Falha ao sincronizar com Combate e não foi possível restaurar o estado anterior do item. Verifique o inventário e a aba Combate.',
                    'Inconsistência de Dados'
                  );
                }
              } else {
                showErrorToast(syncErr.message || 'Não foi possível atualizar o ataque em Combate.', 'Erro de Sincronização');
              }
              return;
            }

            if (!repoCtx.isValid() || syncRes?.action === 'aborted') return;
            await refresh();
            showNoticeToast(
              'Arma em Combate',
              syncRes?.action === 'updated'
                ? `"${item.nome}" atualizada na aba Combate.`
                : `"${item.nome}" adicionada à aba Combate.`
            );
          })
        );
      });

      card.querySelector('[data-edit-item]')?.addEventListener('click', () => {
        if (item.equipado && (item.tipo === 'arma' || item.tipo === 'protecao')) {
          showNoticeToast('Item equipado', 'Desequipe o item antes de editar ou alterar melhorias.');
          return;
        }
        openItemModal(agente.id, item.tipo, item, refresh);
      });

      const delItemBtn = card.querySelector('[data-del-item]');
      delItemBtn?.addEventListener('click', async () => {
        await runWithButtonLock(delItemBtn, () =>
          runWithKeyLock(`item:sync:${item.id}`, async () => {
            if (!confirm(`Remover "${item.nome}" do inventário?`)) return;

            let removedRes = { action: 'noop' };
            if (item.tipo === 'arma' || isExplosiveItem(item)) {
              try {
                removedRes = await syncWeaponWithCombate(agente.id, item, false);
              } catch (syncErr) {
                showErrorToast(
                  syncErr.message || 'Não foi possível remover o ataque vinculado em Combate. O item foi mantido.',
                  'Erro ao Remover'
                );
                return;
              }
            }

            try {
              await repository.deleteItem(item.id);
            } catch (delErr) {
              if (item.tipo === 'arma' && removedRes?.action === 'removed') {
                try {
                  await syncWeaponWithCombate(agente.id, item, true);
                  showErrorToast(
                    delErr.message || 'Não foi possível remover o item. O ataque vinculado foi restaurado.',
                    'Erro ao Remover'
                  );
                } catch {
                  showErrorToast(
                    'Falha ao remover o item e não foi possível restaurar o ataque vinculado em Combate. Verifique o inventário e a aba Combate.',
                    'Inconsistência de Dados'
                  );
                }
              } else {
                showErrorToast(delErr.message || 'Não foi possível remover o item.', 'Erro ao Remover');
              }
              return;
            }

            await refresh();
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
    await saveAgentPatch(
      {
        pontos_prestigio: val,
        limites_itens_manual: null,
        limite_credito_manual: null,
      },
      true
    );
  });

  container.querySelector('#inv-patente').addEventListener('change', async (e) => {
    const basePrestigio = Number(e.target.value) || 0;
    await saveAgentPatch(
      {
        pontos_prestigio: basePrestigio,
        limites_itens_manual: null,
        limite_credito_manual: null,
      },
      true
    );
  });

  container.querySelectorAll('[data-limit-idx]').forEach((inp) => {
    inp.addEventListener('change', async () => {
      const idx = Number(inp.dataset.limitIdx);
      const val = Math.max(0, Math.min(99, Math.trunc(Number(inp.value) || 0)));
      const nextLimits = [...patente.limites];
      nextLimits[idx] = val;
      await saveAgentPatch({ limites_itens_manual: nextLimits }, true);
    });
  });

  container.querySelector('#inv-credito')?.addEventListener('change', async (e) => {
    const val = e.target.value;
    await saveAgentPatch({ limite_credito_manual: val }, true);
  });

  container.querySelector('#inv-carga-max')?.addEventListener('change', async (e) => {
    const raw = e.target.value.trim();
    if (raw === '') {
      await saveAgentPatch({ carga_max_manual: null }, true);
      return;
    }
    const val = Math.max(0, Math.min(999, Math.trunc(Number(raw) || 0)));
    await saveAgentPatch({ carga_max_manual: val }, true);
  });

  container.querySelector('#btn-inv-reset-auto')?.addEventListener('click', async () => {
    await saveAgentPatch(
      {
        limites_itens_manual: null,
        limite_credito_manual: null,
        carga_max_manual: null,
      },
      true
    );
    showNoticeToast('Valores automáticos', 'Limites, Crédito e Carga Máxima restaurados.');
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

async function openItemCatalogModal(agenteId, agentItens, refresh, opts = {}) {
  const [catalog, initialCustomItens] = await Promise.all([
    loadItensCatalog(),
    repository.listCustomItens(),
  ]);
  let customItens = Array.isArray(initialCustomItens) ? [...initialCustomItens] : [];
  let sourceMode = opts.initialSource === 'meus' ? 'meus' : 'oficial'; // 'oficial' | 'meus'
  let activeTipo = opts.initialTipo && ITEM_TABS.some((t) => t.id === opts.initialTipo) ? opts.initialTipo : 'arma';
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
      <div class="catalog-segmented" role="tablist" aria-label="Origem dos itens">
        <button type="button" role="tab" aria-selected="${sourceMode === 'oficial' ? 'true' : 'false'}" class="catalog-seg-btn ${sourceMode === 'oficial' ? 'active' : ''}" data-seg="oficial">Itens</button>
        <button type="button" role="tab" aria-selected="${sourceMode === 'meus' ? 'true' : 'false'}" class="catalog-seg-btn ${sourceMode === 'meus' ? 'active' : ''}" data-seg="meus">Meus Itens</button>
      </div>

      <div class="meus-itens-bar ${sourceMode === 'meus' ? '' : 'hidden'}" id="meus-itens-bar">
        <span class="meus-itens-bar-hint">Sua biblioteca pessoal de itens e armas customizados.</span>
        <button type="button" class="btn btn-primary btn-sm" id="btn-create-custom-item">+ Criar Item / Arma</button>
      </div>

      <div class="catalog-tabs" role="tablist" aria-label="Categorias de itens">
        ${ITEM_TABS.map(
          (t) =>
            `<button type="button" role="tab" aria-selected="${t.id === activeTipo ? 'true' : 'false'}" class="catalog-tab-btn ${t.id === activeTipo ? 'active' : ''}" data-cat-tab="${t.id}">${t.label}</button>`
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
        syncFilterUI();
        const meusBar = el.querySelector('#meus-itens-bar');
        if (meusBar) meusBar.classList.toggle('hidden', sourceMode !== 'meus');

        const q = searchText.trim().toLowerCase();
        const pool = sourceMode === 'oficial' ? catalog : customItens;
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
              ? `<div class="empty-state"><strong>Nenhum item seu nesta categoria.</strong><p>Clique em <strong>+ Criar Item / Arma</strong> acima para salvar na sua biblioteca pessoal.</p></div>`
              : `<div class="empty-state">Nenhum item encontrado nesta categoria.</div>`;
          return;
        }

        listEl.innerHTML = items
          .map((item, idx) => {
            const safeThumb = sanitizeImageUrl(item.imagem_url || '');
            return `
          <div class="catalog-acc-card">
            <div class="catalog-acc-head">
              <button
                type="button"
                class="catalog-acc-left accordion-trigger"
                data-acc-toggle
                aria-expanded="false"
                aria-controls="cat-item-body-${idx}"
              >
                <span class="catalog-acc-chevron" aria-hidden="true">⌄</span>
                ${safeThumb ? `<img src="${escapeHtml(safeThumb)}" alt="" class="item-thumb" />` : ''}
                <div style="min-width:0">
                  <div class="catalog-acc-title-line">
                    <span class="catalog-acc-title">${escapeHtml(item.nome)}</span>
                    ${item.subtipo ? `<span class="catalog-acc-sub">${escapeHtml(item.subtipo)}</span>` : ''}
                  </div>
                  <div class="catalog-acc-meta">${buildItemMeta(item)}</div>
                </div>
              </button>
              <div style="display:flex; align-items:center; gap:6px; flex-shrink:0">
                ${
                  sourceMode === 'meus'
                    ? `<button type="button" class="btn-danger-text" data-del-custom-id="${escapeHtml(item.id)}" title="Excluir de Meus Itens">Excluir</button>`
                    : ''
                }
                <button
                  type="button"
                  class="catalog-add-btn"
                  data-add-idx="${idx}"
                  title="Adicionar à ficha"
                  aria-label="Adicionar ${escapeHtml(item.nome)}"
                >+</button>
              </div>
            </div>
            <div class="catalog-acc-body" id="cat-item-body-${idx}">${escapeHtml(item.descricao || 'Sem descrição.')}</div>
          </div>
        `;
          })
          .join('');

        listEl.querySelectorAll('[data-acc-toggle]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const card = btn.closest('.catalog-acc-card');
            if (!card) return;
            const isOpen = card.classList.toggle('open');
            btn.setAttribute('aria-expanded', String(isOpen));
          });
        });

        listEl.querySelectorAll('[data-del-custom-id]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const customId = btn.dataset.delCustomId;
            const target = customItens.find((c) => c.id === customId);
            if (!target || !confirm(`Excluir "${target.nome}" de Meus Itens?`)) return;
            try {
              await repository.deleteCustomItem(customId);
              customItens = customItens.filter((c) => c.id !== customId);
              draw();
              showNoticeToast('Removido', `"${target.nome}" excluído de Meus Itens.`);
            } catch (err) {
              showErrorToast(err.message || 'Não foi possível excluir o item.', 'Erro ao Excluir');
            }
          });
        });

        listEl.querySelectorAll('[data-add-idx]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const chosen = items[Number(btn.dataset.addIdx)];
            if (!chosen) return;
            await runWithButtonLock(btn, async () => {
              const {
                id: _id,
                agente_id: _aid,
                user_id: _uid,
                created_at: _cat,
                updated_at: _uat,
                ...clean
              } = structuredClone(chosen);
              try {
                const created = await repository.createItem(agenteId, { ...clean, equipado: false });
                if (created && Array.isArray(agentItens)) {
                  agentItens.push(created);
                }
                await refresh();
                btn.textContent = '✓';
                setTimeout(() => { if (btn.isConnected) btn.textContent = '+'; }, 900);
                showNoticeToast('Item adicionado', `"${chosen.nome}" adicionado ao inventário.`);
              } catch (err) {
                showErrorToast(err.message || 'Não foi possível adicionar o item.', 'Erro ao Salvar');
              }
            });
          });
        });
      };

      el.querySelector('#btn-create-custom-item')?.addEventListener('click', () => {
        openItemModal(agenteId, activeTipo, null, refresh, {
          saveToCustomLibrary: true,
          onCustomSaved: (savedTipo) => {
            openItemCatalogModal(agenteId, agentItens, refresh, {
              initialSource: 'meus',
              initialTipo: savedTipo || activeTipo,
            });
          },
        });
      });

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

      el.querySelectorAll('[data-cat-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeTipo = btn.dataset.catTab;
          el.querySelectorAll('[data-cat-tab]').forEach((b) => {
            b.classList.toggle('active', b === btn);
            b.setAttribute('aria-selected', String(b === btn));
          });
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

function openItemModal(agenteId, tipoDefault, existing, refresh, modalOpts = {}) {
  const { saveToCustomLibrary = false, onCustomSaved = null } = modalOpts;
  const item = existing || {
    nome: '',
    tipo: tipoDefault || 'geral',
    subtipo: '',
    categoria: 0,
    espacos: 1,
    equipado: false,
    imagem_url: '',
    detalhes: {},
    descricao: '',
  };

  let currentTipo = TIPO_LABELS[item.tipo] ? item.tipo : 'geral';
  let currentImageUrl = sanitizeImageUrl(item.imagem_url || '');
  let currentMelhorias = normalizeItemMelhorias(item.melhorias);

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
      municao: item.detalhes?.municao ?? '',
      dano_extra: Array.isArray(item.detalhes?.dano_extra)
        ? item.detalhes.dano_extra.map((ex) => ({
            dano: String(ex?.dano || '').trim(),
            tipo: String(ex?.tipo || '').trim(),
          }))
        : [],
    },
    protecao: {
      defesa:
        item.tipo === 'protecao' && item.detalhes?.defesa !== undefined
          ? toSafeNumber(item.detalhes.defesa, 5, { min: -99, max: 99, integer: true })
          : 5,
    },
    geral: {
      defesa:
        item.tipo === 'geral' && item.detalhes?.defesa !== undefined
          ? toSafeNumber(item.detalhes.defesa, 0, { min: 0, max: 99, integer: true })
          : 0,
    },
    amaldicoado: {
      defesa:
        item.tipo === 'amaldicoado' && item.detalhes?.defesa !== undefined
          ? toSafeNumber(item.detalhes.defesa, 0, { min: 0, max: 99, integer: true })
          : 0,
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
          <select name="tipo_dano">${renderTipoDanoOptions(a.tipo_dano)}</select>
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
        <div class="form-group">
          <label class="form-label">Alcance</label>
          <select name="alcance">${buildAlcanceOptions(a.alcance)}</select>
        </div>
        <div class="form-group">
          <label class="form-label">Munição</label>
          <select name="municao">${buildMunicaoOptions(a.municao)}</select>
        </div>
        <div class="form-group full dano-extra-section">
          <div class="dano-extra-header">
            <span class="dano-extra-header-label">Dano extra:</span>
            <button type="button" class="btn btn-primary btn-sm" id="btn-item-add-extra">Adicionar</button>
          </div>
          <div class="dano-extra-list" id="item-dano-extra-list">
            ${a.dano_extra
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
      `;
    }

    if (tipo === 'protecao') {
      const p = tempDetalhes.protecao;
      return `
        <div class="form-group full">
          <label class="form-label">Bônus de Defesa (somado em Equip. quando equipado)</label>
          <input name="defesa" type="number" value="${p.defesa}" />
        </div>
      `;
    }

    if (tipo === 'geral' || tipo === 'amaldicoado') {
      const d = tempDetalhes[tipo];
      return `
        <div class="form-group full">
          <label class="form-label">Bônus de Defesa (opcional, somado em Equip. quando equipado)</label>
          <input name="defesa" type="number" min="0" value="${d.defesa}" />
        </div>
      `;
    }

    return '';
  };

  const hasTypeFields = (tipo) => tipo === 'arma' || tipo === 'protecao' || tipo === 'geral' || tipo === 'amaldicoado';

  openModal({
    title: saveToCustomLibrary
      ? `Criar Item / Arma em Meus Itens (${TIPO_LABELS[currentTipo] || 'Geral'})`
      : existing
      ? 'Editar Item'
      : `Novo Item (${TIPO_LABELS[currentTipo] || 'Geral'})`,
    bodyHtml: `
      <form id="item-form" class="form-grid">
        <div class="form-group full">
          <label class="form-label">Imagem (opcional)</label>
          <div class="item-img-picker">
            <button type="button" class="item-img-preview-btn" id="btn-item-img-pick" title="Selecionar e recortar imagem 1:1">
              ${
                currentImageUrl
                  ? `<img src="${escapeHtml(currentImageUrl)}" alt="Pré-visualização do item" />`
                  : `<span class="item-img-preview-placeholder"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg><span>Imagem</span></span>`
              }
            </button>
            <div class="item-img-actions">
              <button type="button" class="btn btn-outline btn-sm" id="btn-item-img-choose">${currentImageUrl ? 'Trocar imagem' : 'Escolher imagem'}</button>
              <button type="button" class="btn-danger-text ${currentImageUrl ? '' : 'hidden'}" id="btn-item-img-remove">Remover imagem</button>
            </div>
            <input type="file" id="item-img-file-input" accept="image/png,image/jpeg,image/webp" class="hidden" />
          </div>
        </div>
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
        <div id="item-type-fields" class="form-grid full ${hasTypeFields(currentTipo) ? '' : 'hidden'}">
          ${renderTypeSpecificHtml(currentTipo)}
        </div>
        <div class="form-group full melhorias-section" id="item-melhorias-section">
          <div class="melhorias-header">
            <span class="form-label" style="margin:0">Melhorias (Modificações e Maldições)</span>
            <button type="button" class="btn btn-primary btn-sm" id="btn-open-melhorias">Adicionar</button>
          </div>
          <div class="melhorias-chips-box" id="item-melhorias-chips"></div>
          <div class="melhorias-preview-note hidden" id="item-melhorias-preview"></div>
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

      const captureExtraRows = () => {
        const rows = [];
        typeFieldsWrap.querySelectorAll('[data-extra-row]').forEach((row) => {
          const dano = String(row.querySelector('[data-extra-dano]')?.value || '').trim();
          const tipo = String(row.querySelector('[data-extra-tipo]')?.value || '').trim();
          if (dano) rows.push({ dano, tipo });
        });
        return rows;
      };

      const bindExtraDamageControls = () => {
        const list = typeFieldsWrap.querySelector('#item-dano-extra-list');
        const addBtn = typeFieldsWrap.querySelector('#btn-item-add-extra');
        if (!list || !addBtn) return;

        const wireRemove = (scope) => {
          scope.querySelectorAll('[data-remove-extra]').forEach((btn) => {
            btn.addEventListener('click', () => {
              btn.closest('[data-extra-row]')?.remove();
            });
          });
        };
        wireRemove(list);

        addBtn.addEventListener('click', () => {
          const idx = list.querySelectorAll('[data-extra-row]').length;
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
          list.appendChild(card);
          bindFormGroupLabels(card);
          wireRemove(card);
          card.querySelector('[data-extra-dano]')?.focus();
        });
      };

      // Upload e recorte 1:1 de imagem
      const imgPickBtn = form.querySelector('#btn-item-img-pick');
      const imgChooseBtn = form.querySelector('#btn-item-img-choose');
      const imgRemoveBtn = form.querySelector('#btn-item-img-remove');
      const imgFileInput = form.querySelector('#item-img-file-input');

      const syncImgPickerUI = () => {
        if (!imgPickBtn) return;
        imgPickBtn.innerHTML = currentImageUrl
          ? `<img src="${escapeHtml(currentImageUrl)}" alt="Pré-visualização do item" />`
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

      const melhoriasSection = form.querySelector('#item-melhorias-section');
      const melhoriasChipsEl = form.querySelector('#item-melhorias-chips');
      const melhoriasPreviewEl = form.querySelector('#item-melhorias-preview');
      const btnOpenMelhorias = form.querySelector('#btn-open-melhorias');

      const captureTypeFields = (tipo) => {
        if (tipo === 'arma') {
          const danoEl = typeFieldsWrap.querySelector('[name="dano"]');
          const margemEl = typeFieldsWrap.querySelector('[name="critico_margem"]');
          const multEl = typeFieldsWrap.querySelector('[name="critico_multiplicador"]');
          const alcanceEl = typeFieldsWrap.querySelector('[name="alcance"]');
          const tipoDanoEl = typeFieldsWrap.querySelector('[name="tipo_dano"]');
          const periciaEl = typeFieldsWrap.querySelector('[name="pericia"]');
          const attrDanoEl = typeFieldsWrap.querySelector('[name="atributo_dano"]');
          const municaoEl = typeFieldsWrap.querySelector('[name="municao"]');
          if (danoEl) tempDetalhes.arma.dano = danoEl.value;
          if (margemEl) tempDetalhes.arma.critico_margem = toSafeNumber(margemEl.value, 20, { min: 1, max: 20, integer: true });
          if (multEl) tempDetalhes.arma.critico_multiplicador = toSafeNumber(multEl.value, 2, { min: 2, max: 10, integer: true });
          if (alcanceEl) tempDetalhes.arma.alcance = alcanceEl.value;
          if (tipoDanoEl) tempDetalhes.arma.tipo_dano = tipoDanoEl.value;
          if (periciaEl) tempDetalhes.arma.pericia = periciaEl.value;
          if (attrDanoEl) tempDetalhes.arma.atributo_dano = attrDanoEl.value;
          if (municaoEl) tempDetalhes.arma.municao = municaoEl.value;
          tempDetalhes.arma.dano_extra = captureExtraRows();
        } else if (tipo === 'protecao') {
          const defEl = typeFieldsWrap.querySelector('[name="defesa"]');
          if (defEl) tempDetalhes.protecao.defesa = toSafeNumber(defEl.value, 0, { min: -99, max: 99, integer: true });
        } else if (tipo === 'geral' || tipo === 'amaldicoado') {
          const defEl = typeFieldsWrap.querySelector('[name="defesa"]');
          if (defEl) tempDetalhes[tipo].defesa = toSafeNumber(defEl.value, 0, { min: 0, max: 99, integer: true });
        }
      };

      const buildDraftItem = () => {
        captureTypeFields(currentTipo);
        return {
          nome: String(form.querySelector('[name="nome"]')?.value || '').trim(),
          tipo: currentTipo,
          subtipo: String(form.querySelector('[name="subtipo"]')?.value || '').trim(),
          categoria: toSafeNumber(form.querySelector('[name="categoria"]')?.value, 0, { min: 0, max: 4, integer: true }),
          espacos: toSafeNumber(form.querySelector('[name="espacos"]')?.value, 1, { min: 0 }),
          detalhes: currentTipo === 'arma' ? { ...tempDetalhes.arma } : tempDetalhes[currentTipo] ? { ...tempDetalhes[currentTipo] } : {},
          melhorias: [...currentMelhorias],
        };
      };

      const renderMelhoriasUI = () => {
        const draft = buildDraftItem();
        const supported = supportsMelhorias(draft);
        melhoriasSection?.classList.toggle('hidden', !supported);
        if (!melhoriasChipsEl) return;

        if (!currentMelhorias.length) {
          melhoriasChipsEl.innerHTML = `<span class="melhorias-empty-hint">Nenhuma modificação ou maldição aplicada.</span>`;
          melhoriasPreviewEl?.classList.add('hidden');
          return;
        }

        melhoriasChipsEl.innerHTML = currentMelhorias
          .map((id) => {
            const m = MELHORIAS_META[id];
            if (!m) return '';
            return `
              <span class="melhoria-chip">
                <span>${escapeHtml(m.nome)}${m.elemento ? ` (${escapeHtml(m.elemento)})` : ''}</span>
                <button type="button" class="melhoria-chip-rm" data-rm-melhoria="${escapeHtml(id)}" title="Remover ${escapeHtml(m.nome)}" aria-label="Remover ${escapeHtml(m.nome)}">×</button>
              </span>
            `;
          })
          .join('');

        melhoriasChipsEl.querySelectorAll('[data-rm-melhoria]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const rid = btn.dataset.rmMelhoria;
            currentMelhorias = currentMelhorias.filter((x) => x !== rid);
            renderMelhoriasUI();
          });
        });

        const eff = computeItemEffectiveStats(draft);
        const notes = [`Cat. Efetiva: ${ROMAN[eff.categoriaEfetiva] ?? '0'}`, `Espaços: ${eff.espacosEfetivos}`];
        if (currentTipo === 'arma') {
          notes.push(`Dano: ${eff.danoBaseEfetivo}`, `Crítico: ${eff.margemEfetiva}/x${eff.multEfetivo}`);
          if (eff.ataqueBonus) notes.push(`Ataque +${eff.ataqueBonus}`);
          if (eff.danoBonus) notes.push(`Dano +${eff.danoBonus}`);
        } else if (eff.defesaEfetiva > 0) {
          notes.push(`Defesa: +${eff.defesaEfetiva}`);
        }
        if (melhoriasPreviewEl) {
          melhoriasPreviewEl.textContent = `Resumo com melhorias → ${notes.join(' · ')}`;
          melhoriasPreviewEl.classList.remove('hidden');
        }
      };

      btnOpenMelhorias?.addEventListener('click', () => {
        const draft = buildDraftItem();
        void openMelhoriasSubmodal(draft, currentMelhorias, (addedId) => {
          if (!currentMelhorias.includes(addedId)) {
            currentMelhorias = [...currentMelhorias, addedId];
            renderMelhoriasUI();
          }
        });
      });

      form.querySelector('[name="nome"]')?.addEventListener('input', () => renderMelhoriasUI());
      form.querySelector('[name="subtipo"]')?.addEventListener('input', () => renderMelhoriasUI());
      form.querySelector('[name="categoria"]')?.addEventListener('change', () => renderMelhoriasUI());
      form.querySelector('[name="espacos"]')?.addEventListener('input', () => renderMelhoriasUI());

      bindExtraDamageControls();
      renderMelhoriasUI();

      tipoSelect.addEventListener('change', () => {
        captureTypeFields(currentTipo);
        currentTipo = TIPO_LABELS[tipoSelect.value] ? tipoSelect.value : 'geral';
        const html = renderTypeSpecificHtml(currentTipo);
        typeFieldsWrap.innerHTML = html;
        typeFieldsWrap.classList.toggle('hidden', !html);
        bindFormGroupLabels(typeFieldsWrap);
        bindExtraDamageControls();
        renderMelhoriasUI();
        if (!existing && titleEl) {
          titleEl.textContent = saveToCustomLibrary
            ? `Criar Item / Arma em Meus Itens (${TIPO_LABELS[currentTipo] || 'Geral'})`
            : `Novo Item (${TIPO_LABELS[currentTipo] || 'Geral'})`;
        }
      });

      const submitBtn = el.querySelector('button[type="submit"][form="item-form"]');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        await runWithButtonLock(submitBtn, () =>
          runWithKeyLock(existing ? `item:sync:${existing.id}` : 'item:save:new', async () => {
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
                dano_extra: Array.isArray(tempDetalhes.arma.dano_extra) ? tempDetalhes.arma.dano_extra : [],
              };
              const municaoTxt = String(tempDetalhes.arma.municao || '').trim();
              if (municaoTxt) {
                detalhes.municao = municaoTxt;
              }
            } else if (tipo === 'protecao') {
              detalhes = {
                defesa: toSafeNumber(tempDetalhes.protecao.defesa, 0, { min: -99, max: 99, integer: true }),
              };
            } else if (tipo === 'geral' || tipo === 'amaldicoado') {
              const defVal = toSafeNumber(tempDetalhes[tipo].defesa, 0, { min: 0, max: 99, integer: true });
              if (defVal > 0) {
                detalhes = { defesa: defVal };
              }
            }

            const payload = {
              nome: String(fd.get('nome') || '').trim(),
              tipo,
              subtipo: String(fd.get('subtipo') || '').trim(),
              categoria: toSafeNumber(fd.get('categoria'), 0, { min: 0, max: 4, integer: true }),
              espacos: toSafeNumber(fd.get('espacos'), 0, { min: 0 }),
              equipado: Boolean(item.equipado),
              imagem_url: sanitizeImageUrl(currentImageUrl),
              melhorias: [...currentMelhorias],
              detalhes,
              descricao: String(fd.get('descricao') || '').trim(),
            };

            try {
              if (saveToCustomLibrary) {
                const { equipado: _equipado, ...customPayload } = payload;
                await repository.createCustomItem(customPayload);
                closeModal();
                showNoticeToast('Salvo em Meus Itens', `"${customPayload.nome}" foi adicionado à sua biblioteca pessoal.`);
                if (typeof onCustomSaved === 'function') {
                  onCustomSaved(customPayload.tipo);
                }
                return;
              }

              if (existing) {
                const prevSnapshot = {
                  nome: existing.nome,
                  tipo: existing.tipo,
                  subtipo: existing.subtipo,
                  categoria: existing.categoria,
                  espacos: existing.espacos,
                  equipado: Boolean(existing.equipado),
                  imagem_url: existing.imagem_url || '',
                  melhorias: Array.isArray(existing.melhorias) ? [...existing.melhorias] : [],
                  detalhes: structuredClone(existing.detalhes || {}),
                  descricao: existing.descricao,
                };
                const repoCtx = captureRepositoryContext();
                const updated = await repository.updateItem(existing.id, payload);
                if (!repoCtx.isValid()) return;
                const needsEquipSync = updated?.tipo === 'arma' && updated?.equipado;
                const needsRemoveSync = existing.tipo === 'arma' && (!updated?.equipado || updated?.tipo !== 'arma');

                if (needsEquipSync || needsRemoveSync) {
                  try {
                    const syncRes = await syncWeaponWithCombate(
                      agenteId,
                      needsEquipSync ? updated : existing,
                      Boolean(needsEquipSync),
                      repoCtx
                    );
                    if (!repoCtx.isValid() || syncRes?.action === 'aborted') return;
                  } catch (syncErr) {
                    if (!repoCtx.isValid()) return;
                    try {
                      await repository.updateItem(existing.id, prevSnapshot);
                      showErrorToast(
                        syncErr.message || 'Não foi possível sincronizar a arma com Combate. As alterações do item foram revertidas.',
                        'Erro de Sincronização'
                      );
                    } catch {
                      showErrorToast(
                        'Falha ao sincronizar com Combate e não foi possível reverter o item. Verifique o inventário e a aba Combate.',
                        'Inconsistência de Dados'
                      );
                    }
                    return;
                  }
                }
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

async function openMelhoriasSubmodal(draftItem, currentMelhorias, onAdd) {
  const catalog = await loadMelhoriasCatalog();
  const itemClass = classifyItemForMelhorias(draftItem);
  const compatible = catalog.filter((m) => Array.isArray(m.appliesTo) && m.appliesTo.includes(itemClass));

  const hasMods = compatible.some((m) => m.kind === 'modificacao');
  const hasCurses = compatible.some((m) => m.kind === 'maldicao');
  let activeKind = hasMods ? 'modificacao' : 'maldicao';
  let activeElem = 'Todos';
  let searchText = '';
  const selectedSet = new Set(currentMelhorias);

  const ELEMS = ['Todos', 'Conhecimento', 'Energia', 'Morte', 'Sangue', 'Varia'];

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.style.zIndex = '1200';
  backdrop.innerHTML = `
    <div class="modal-container modal-lg" role="dialog" aria-modal="true" tabindex="-1">
      <div class="modal-header">
        <h2 class="modal-title">Melhorias para itens</h2>
        <button type="button" class="btn-icon" data-close-melhorias aria-label="Fechar">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="modal-body">
        <div class="catalog-segmented" role="tablist" aria-label="Tipo de melhoria">
          <button type="button" role="tab" aria-selected="${activeKind === 'modificacao'}" class="catalog-seg-btn ${activeKind === 'modificacao' ? 'active' : ''}" data-m-kind="modificacao" ${hasMods ? '' : 'disabled'}>Modificações</button>
          <button type="button" role="tab" aria-selected="${activeKind === 'maldicao'}" class="catalog-seg-btn ${activeKind === 'maldicao' ? 'active' : ''}" data-m-kind="maldicao" ${hasCurses ? '' : 'disabled'}>Maldições</button>
        </div>

        <div class="catalog-chips ${activeKind === 'maldicao' ? '' : 'hidden'}" id="melhorias-elem-chips">
          ${ELEMS.map(
            (elem) =>
              `<button type="button" class="chip-btn ${elem === activeElem ? 'active' : ''}" data-m-elem="${elem}">${elem}</button>`
          ).join('')}
        </div>

        <div class="catalog-search-wrap" style="margin-bottom:10px">
          <span class="catalog-search-icon" aria-hidden="true">🔍</span>
          <input type="search" id="melhorias-search" placeholder="Buscar melhoria..." aria-label="Buscar melhoria" />
        </div>

        <div class="melhorias-card-list" id="melhorias-list"></div>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  const closeSelf = () => backdrop.remove();
  backdrop.querySelector('[data-close-melhorias]')?.addEventListener('click', closeSelf);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeSelf();
  });

  const listEl = backdrop.querySelector('#melhorias-list');
  const elemChipsWrap = backdrop.querySelector('#melhorias-elem-chips');
  const searchEl = backdrop.querySelector('#melhorias-search');

  const draw = () => {
    elemChipsWrap?.classList.toggle('hidden', activeKind !== 'maldicao');
    const q = searchText.trim().toLowerCase();
    const filtered = compatible.filter((m) => {
      if (m.kind !== activeKind) return false;
      if (activeKind === 'maldicao' && activeElem !== 'Todos' && m.elemento !== activeElem) {
        return false;
      }
      if (q && !`${m.nome} ${m.resumo || ''} ${m.descricao || ''} ${m.elemento || ''}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    if (!filtered.length) {
      listEl.innerHTML = `<div class="empty-state">Nenhuma melhoria compatível encontrada para este filtro.</div>`;
      return;
    }

    const currentIds = Array.from(selectedSet);
    listEl.innerHTML = filtered
      .map((m) => {
        const compat = checkMelhoriaCompatibility(m, currentIds);
        const already = selectedSet.has(m.id);
        const elemClass = m.elemento ? `elem-${m.elemento.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')}` : '';
        return `
          <div class="melhoria-option-card">
            <h3 class="melhoria-option-title">${escapeHtml(m.nome)}</h3>
            ${m.elemento ? `<span class="melhoria-elem-badge ${elemClass}">${escapeHtml(m.elemento)}</span>` : ''}
            <p class="melhoria-option-desc">${escapeHtml(m.descricao)}</p>
            <div class="melhoria-option-footer">
              ${!already && !compat.ok ? `<span class="edit-locked-hint">${escapeHtml(compat.reason)}</span>` : ''}
              <button
                type="button"
                class="btn ${already ? 'btn-outline' : 'btn-primary'} btn-sm"
                data-add-melhoria="${escapeHtml(m.id)}"
                ${!compat.ok ? 'disabled' : ''}
              >${already ? 'Adicionada' : 'Adicionar'}</button>
            </div>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-add-melhoria]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.addMelhoria;
        if (!id || selectedSet.has(id)) return;
        selectedSet.add(id);
        onAdd(id);
        draw();
      });
    });
  };

  backdrop.querySelectorAll('[data-m-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      activeKind = btn.dataset.mKind;
      backdrop.querySelectorAll('[data-m-kind]').forEach((b) => {
        b.classList.toggle('active', b === btn);
        b.setAttribute('aria-selected', String(b === btn));
      });
      draw();
    });
  });

  backdrop.querySelectorAll('[data-m-elem]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeElem = btn.dataset.mElem;
      backdrop.querySelectorAll('[data-m-elem]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      draw();
    });
  });

  searchEl?.addEventListener('input', (e) => {
    searchText = e.target.value;
    draw();
  });

  draw();
}
