/**
 * Tela 2 — Ficha Principal do Agente (Layout em 3 Colunas)
 * - Coluna Esquerda: Pentagrama SVG, NEX, PE/Turno, Deslocamento, PV/SAN/PE, Defesa/Bloqueio/Esquiva, Proteção/Resistências/Proficiências
 * - Coluna Central: 28 Perícias com rolagem, atributo, bônus, Treino (0/5/10/15), Outros e flags (+/*)
 * - Coluna Direita: 5 Abas (COMBATE, HABILIDADES, RITUAIS, INVENTÁRIO, DESCRIÇÃO)
 */

import {
  ATRIBUTOS_META,
  CLASSES,
  NEX_OPTIONS,
  PERICIAS_LIST,
  TREINO_OPTIONS,
  calcCombateStats,
  calcPePorTurno,
  calcPericiaTotal,
  calcRecursosMax,
} from '../rules/ordem-v13.js';
import { loadMelhoriasCatalog } from '../rules/melhorias.js';
import { getCurrentUser } from '../services/authService.js';
import { rollOrdemTest } from '../services/dice.js';
import {
  applyPendingRecoverySnapshot,
  discardPendingRecoverySnapshot,
  getPendingRecoverySnapshot,
  mergeAgentPatches,
  savePendingRecoverySnapshot,
} from '../services/pendingRecoveryService.js';
import {
  captureRepositoryContext,
  describeStorageError,
  getRepositoryContextEpoch,
  getStorageMode,
  repository,
} from '../services/repository.js';
import { renderCombateTab } from '../tabs/combate.js';
import { renderDescricaoTab } from '../tabs/descricao.js';
import { renderHabilidadesTab } from '../tabs/habilidades.js';
import { renderInventarioTab } from '../tabs/inventario.js';
import { renderRituaisTab } from '../tabs/rituais.js';
import { runWithButtonLock, runWithKeyLock } from '../utils/asyncLock.js';
import { openPortraitPickerModal, showNoticeToast } from '../utils/image.js';
import { setActiveRollAgent } from '../utils/diceStage.js';
import { closeModal, escapeHtml, getInitials, openModal, showErrorToast } from '../utils/modal.js';
import { sanitizeImageUrl, toSafeNumber } from '../utils/sanitize.js';

const TABS = [
  { id: 'combate', label: 'Combate' },
  { id: 'habilidades', label: 'Habilidades' },
  { id: 'rituais', label: 'Rituais' },
  { id: 'inventario', label: 'Inventário' },
  { id: 'descricao', label: 'Descrição' },
];

const MOBILE_SECTIONS = [
  { id: 'informacoes', label: 'Informações' },
  { id: 'descricao', label: 'Descrição' },
  { id: 'atributos', label: 'Atributos' },
  { id: 'pericias', label: 'Perícias' },
  { id: 'combate', label: 'Combate' },
  { id: 'inventario', label: 'Inventário' },
  { id: 'habilidades', label: 'Habilidades' },
  { id: 'rituais', label: 'Rituais' },
];

const PENTAGRAM_HEX_POS = {
  agi: { left: 50, top: 19.5 },
  for: { left: 18.8, top: 41.5 },
  int: { left: 81.2, top: 41.5 },
  pre: { left: 27.6, top: 78.5 },
  vig: { left: 72.4, top: 78.5 },
};

let currentActiveTab = 'combate';
let currentMobileSection = 'informacoes';
let mobileFabOpen = false;
let isEditingAttrs = false;
let activeTabController = null;
let sheetRequestSeq = 0;
let sheetMountedSeq = 0;
let activeFlushCount = 0;
let activeSheetDrain = null;
let activeSheetCapture = null;

export const UNSAVED_DRAFT_SESSION_KEY = 'kaiser_op_unsaved_draft_v1';

// Contadores clicáveis de 3 rodadas para estados críticos (Morrendo / Enlouquecendo)
const dyingTurnsByAgent = new Map();
const insaneTurnsByAgent = new Map();

function getCriticalTurns(agentId, key) {
  const map = key === 'pv' ? dyingTurnsByAgent : insaneTurnsByAgent;
  return Math.max(0, Math.min(3, Number(map.get(agentId)) || 0));
}

function setCriticalTurns(agentId, key, val) {
  const map = key === 'pv' ? dyingTurnsByAgent : insaneTurnsByAgent;
  map.set(agentId, Math.max(0, Math.min(3, Number(val) || 0)));
}

function renderCriticalStatusHtml(agentId, key, safeAtual, safeMax) {
  if (key !== 'pv' && key !== 'san') return '';
  if (safeAtual > 0) {
    setCriticalTurns(agentId, key, 0);
  }
  const half = Math.floor(safeMax / 2);

  if (key === 'pv') {
    if (safeAtual === 0) {
      const turns = getCriticalTurns(agentId, 'pv');
      const dots = [1, 2, 3].map((i) => (i <= turns ? '●' : '○')).join(' ');
      return `
        <span class="res-status-wrap">
          <span class="res-status-badge is-morrendo">MORRENDO</span>
          <button
            type="button"
            class="res-turns-btn is-morrendo"
            data-critical-turns="pv"
            title="Turnos Morrendo (clique para marcar 0/3 a 3/3)"
            aria-label="Turnos Morrendo: ${turns} de 3"
          >${dots} <small>${turns}/3</small></button>
        </span>
      `;
    }
    if (safeAtual <= half) {
      return `<span class="res-status-badge is-machucado" title="PV atual <= 50% do máximo">MACHUCADO</span>`;
    }
    return '';
  }

  if (key === 'san') {
    if (safeAtual === 0) {
      const turns = getCriticalTurns(agentId, 'san');
      const dots = [1, 2, 3].map((i) => (i <= turns ? '●' : '○')).join(' ');
      return `
        <span class="res-status-wrap">
          <span class="res-status-badge is-enlouquecendo">ENLOUQUECENDO</span>
          <button
            type="button"
            class="res-turns-btn is-enlouquecendo"
            data-critical-turns="san"
            title="Turnos Enlouquecendo (clique para marcar 0/3 a 3/3)"
            aria-label="Turnos Enlouquecendo: ${turns} de 3"
          >${dots} <small>${turns}/3</small></button>
        </span>
      `;
    }
    if (safeAtual <= half) {
      return `<span class="res-status-badge is-perturbado" title="SAN atual <= 50% do máximo">PERTURBADO</span>`;
    }
    return '';
  }

  return '';
}

export async function flushActiveTab() {
  if (!activeTabController?.flush) return true;
  activeFlushCount += 1;
  try {
    return Boolean(await activeTabController.flush());
  } finally {
    activeFlushCount = Math.max(0, activeFlushCount - 1);
  }
}

export function destroyActiveTab() {
  if (activeTabController?.destroy) {
    activeTabController.destroy();
  }
  activeTabController = null;
}

export async function drainPendingSheetSaves() {
  if (typeof activeSheetDrain !== 'function') return true;
  try {
    return Boolean(await activeSheetDrain());
  } catch {
    return false;
  }
}

export async function flushBeforeContextSwitch() {
  const ok = await flushActiveTab();
  if (!ok) return false;
  const queueOk = await drainPendingSheetSaves();
  return Boolean(queueOk);
}

export function capturePendingUnsavedDraft(userId = null, reason = 'SESSION_EXPIRED') {
  if (typeof activeSheetCapture === 'function') {
    const captured = activeSheetCapture(userId, reason);
    if (captured) return captured;
  }
  const pending = activeTabController?.getUnsavedDraft?.();
  if (!pending) return null;
  const record = {
    userId: userId || null,
    agenteId: pending.agenteId || null,
    descricao: pending.descricao,
    savedAt: new Date().toISOString(),
  };
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(UNSAVED_DRAFT_SESSION_KEY, JSON.stringify(record));
    }
  } catch {
    // sessionStorage pode estar indisponível em modos restritos
  }
  return record;
}

export function invalidateSheetContext({ clearMemory = true } = {}) {
  sheetRequestSeq += 1;
  sheetMountedSeq += 1;
  destroyActiveTab();
  activeSheetDrain = null;
  activeSheetCapture = null;
  if (clearMemory) {
    dyingTurnsByAgent.clear();
    insaneTurnsByAgent.clear();
  }
}

export async function beforeLeaveSheet({ isStale = () => false } = {}) {
  const ok = await flushActiveTab();
  if (!ok || isStale()) return false;
  destroyActiveTab();
  return true;
}

export async function renderSheet(root, agenteId, { isStale = () => false } = {}) {
  const myRequestSeq = ++sheetRequestSeq;
  const isRequestStale = () => myRequestSeq !== sheetRequestSeq || isStale();

  // Persiste alterações pendentes da ficha anterior ANTES de invalidar seu sheetMountedSeq
  const ok = await flushActiveTab();
  if (!ok || isRequestStale()) return false;
  destroyActiveTab();

  const myMountedSeq = ++sheetMountedSeq;
  const mountedMode = getStorageMode();
  const mountedRepoEpoch = getRepositoryContextEpoch();
  const mountedUserId = getCurrentUser()?.id || null;
  const mountedHash = typeof window !== 'undefined' ? window.location.hash : '';
  const isNavigatedAway = () =>
    Boolean(isStale()) && (!mountedHash || window.location.hash !== mountedHash);
  const stale = () =>
    myMountedSeq !== sheetMountedSeq ||
    myRequestSeq !== sheetRequestSeq ||
    getStorageMode() !== mountedMode ||
    getRepositoryContextEpoch() !== mountedRepoEpoch ||
    isNavigatedAway();
  const isPersistStale = () =>
    myMountedSeq !== sheetMountedSeq ||
    getStorageMode() !== mountedMode ||
    getRepositoryContextEpoch() !== mountedRepoEpoch ||
    (isNavigatedAway() && activeFlushCount === 0);

  // Isolamento de estado visual entre agentes: sempre inicia no estado padrão ao montar uma ficha
  currentActiveTab = 'combate';
  currentMobileSection = 'informacoes';
  mobileFabOpen = false;
  isEditingAttrs = false;

  let agente;
  try {
    agente = await repository.getAgente(agenteId);
  } catch (err) {
    if (stale()) return false;
    const info = describeStorageError(err, getStorageMode());
    root.innerHTML = `
      <div class="empty-state" style="border-color: var(--color-danger)">
        <strong style="color: var(--color-danger)">${escapeHtml(info.heading)}</strong>
        <p>${escapeHtml(info.message)}</p>
        <div style="margin-top:16px">
          <a href="#/agentes" class="btn btn-outline">Voltar para Agentes</a>
        </div>
      </div>
    `;
    showErrorToast(info.message, info.title);
    return;
  }

  if (stale()) return false;

  if (!agente) {
    root.innerHTML = `
      <div class="empty-state">
        <strong>Agente não encontrado.</strong>
        <p>Esta ficha pode ter sido removida ou o link é inválido.</p>
        <div style="margin-top:16px">
          <a href="#/agentes" class="btn btn-primary">Voltar para Agentes</a>
        </div>
      </div>
    `;
    return;
  }

  let ataques = [];
  let habilidades = [];
  let rituais = [];
  let itens = [];

  const loadSubData = async () => {
    [agente, ataques, habilidades, rituais, itens] = await Promise.all([
      repository.getAgente(agenteId),
      repository.listAtaques(agenteId),
      repository.listHabilidades(agenteId),
      repository.listRituais(agenteId),
      repository.listItens(agenteId),
      loadMelhoriasCatalog(),
    ]);
  };

  let agentSaveQueue = Promise.resolve();
  let patchEntrySeq = 0;
  let recoveryBannerDismissed = false;
  const pendingPatchEntries = new Map();

  const captureSheetPendingState = (overrideUserId = null, reason = 'SESSION_EXPIRED') => {
    const targetUserId = overrideUserId || mountedUserId || getCurrentUser()?.id || null;
    let mergedPatch = {};
    let baseVersion = null;
    let simAgente = agente ? structuredClone(agente) : null;

    for (const entry of pendingPatchEntries.values()) {
      let resolved = entry.resolvedPatch;
      if (!resolved) {
        try {
          if (typeof entry.patchOrBuilder === 'function' && simAgente) {
            const simState = {
              agente: simAgente,
              ataques,
              habilidades,
              rituais,
              itens,
              max: calcRecursosMax(simAgente, habilidades, itens),
              combate: calcCombateStats(simAgente, itens, habilidades),
            };
            resolved = entry.patchOrBuilder(simState);
          } else if (entry.patchOrBuilder && typeof entry.patchOrBuilder === 'object') {
            resolved = entry.patchOrBuilder;
          }
        } catch {
          resolved = null;
        }
      }
      if (resolved && typeof resolved === 'object') {
        mergedPatch = mergeAgentPatches(mergedPatch, resolved);
        if (simAgente) {
          simAgente = { ...simAgente, ...structuredClone(resolved) };
        }
        if (baseVersion === null && Number.isInteger(entry.baseVersion) && entry.baseVersion >= 1) {
          baseVersion = entry.baseVersion;
        }
      }
    }

    const descPending = activeTabController?.getUnsavedDraft?.();
    if (descPending?.descricao) {
      mergedPatch = mergeAgentPatches(mergedPatch, { descricao: descPending.descricao });
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem(
            UNSAVED_DRAFT_SESSION_KEY,
            JSON.stringify({
              userId: targetUserId,
              agenteId,
              descricao: descPending.descricao,
              savedAt: new Date().toISOString(),
            })
          );
        }
      } catch {
        // sessionStorage pode estar indisponível
      }
    }

    if (Object.keys(mergedPatch).length === 0) {
      return null;
    }

    if (baseVersion === null && Number.isInteger(agente?.version) && agente.version >= 1) {
      baseVersion = agente.version;
    }

    if (targetUserId) {
      try {
        const saved = savePendingRecoverySnapshot({
          userId: targetUserId,
          agenteId,
          agenteNome: agente?.nome || '',
          baseVersion,
          patch: mergedPatch,
          reason,
        });
        return saved ? { ...saved, persisted: true, storageFailed: false } : null;
      } catch (err) {
        return {
          userId: targetUserId,
          agenteId,
          agenteNome: agente?.nome || '',
          baseVersion,
          patch: mergedPatch,
          reason,
          persisted: false,
          storageFailed: true,
          errorCode: err?.code || 'RECOVERY_STORAGE_FAILED',
        };
      }
    }

    return {
      userId: null,
      agenteId,
      agenteNome: agente?.nome || '',
      baseVersion,
      patch: mergedPatch,
      reason,
      persisted: false,
      storageFailed: false,
    };
  };

  activeSheetCapture = captureSheetPendingState;
  activeSheetDrain = async () => {
    await agentSaveQueue.catch(() => {});
    return pendingPatchEntries.size === 0;
  };

  const saveAgentPatchDetailed = (patchOrBuilder, rerender = true) => {
    const entry = {
      id: ++patchEntrySeq,
      patchOrBuilder,
      resolvedPatch: null,
      baseVersion: null,
      status: 'queued',
      errorCode: null,
    };
    pendingPatchEntries.set(entry.id, entry);

    const executeSave = async () => {
      if (isPersistStale()) {
        pendingPatchEntries.delete(entry.id);
        return { ok: false, conflict: false, stale: true };
      }
      try {
        const patch =
          typeof patchOrBuilder === 'function'
            ? patchOrBuilder(getLatestState())
            : patchOrBuilder;
        if (!patch || typeof patch !== 'object') {
          pendingPatchEntries.delete(entry.id);
          return { ok: false, conflict: false, skipped: true };
        }
        const expectedVersion =
          Number.isInteger(agente?.version) && agente.version >= 1
            ? agente.version
            : undefined;
        entry.resolvedPatch = structuredClone(patch);
        entry.baseVersion = expectedVersion ?? null;
        entry.status = 'inflight';

        const options = expectedVersion !== undefined ? { expectedVersion } : {};
        const updated = await repository.updateAgente(agenteId, patch, options);
        if (isPersistStale()) {
          pendingPatchEntries.delete(entry.id);
          return { ok: false, conflict: false, stale: true };
        }
        if (!updated) {
          entry.status = 'failed';
          entry.errorCode = 'NOT_FOUND';
          showErrorToast(
            'Esta ficha não foi encontrada ou foi excluída em outra sessão.',
            'Ficha Não Encontrada'
          );
          return { ok: false, conflict: false, notFound: true };
        }
        pendingPatchEntries.delete(entry.id);
        agente = updated;
        if (!stale()) {
          setActiveRollAgent(agente);
          if (rerender) {
            draw();
          }
        }
        return { ok: true, conflict: false };
      } catch (err) {
        entry.status = 'failed';
        entry.errorCode = err?.code || 'UNKNOWN';
        // Preserva imediatamente o patch falho em snapshot dedicado por usuário (nuvem)
        const targetUid = mountedUserId || getCurrentUser()?.id || null;
        if (mountedMode === 'supabase' && targetUid && entry.resolvedPatch) {
          try {
            savePendingRecoverySnapshot({
              userId: targetUid,
              agenteId,
              agenteNome: agente?.nome || '',
              baseVersion: entry.baseVersion ?? (Number.isInteger(agente?.version) ? agente.version : null),
              patch: entry.resolvedPatch,
              reason: err?.code || 'SAVE_FAILED',
            });
          } catch {
            // Falha de armazenamento local será sinalizada explicitamente em captureSheetPendingState
          }
        }
        if (isPersistStale()) {
          return { ok: false, conflict: false, stale: true };
        }
        const isConflict = err?.code === 'SUPABASE_CONFLICT';
        const info = describeStorageError(err, getStorageMode());
        const toastTitle =
          err?.code === 'SUPABASE_CONFLICT' || err?.code === 'SUPABASE_AUTH' || err?.code === 'SUPABASE_NETWORK'
            ? info.title
            : 'Erro ao Salvar';
        showErrorToast(info.message, toastTitle);
        if (rerender && !isConflict && !stale()) {
          draw();
        }
        return { ok: false, conflict: isConflict };
      }
    };

    const run = agentSaveQueue.then(executeSave, executeSave);
    agentSaveQueue = run.catch(() => {});
    return run;
  };

  const saveAgentPatch = async (patchOrBuilder, rerender = true) => {
    const res = await saveAgentPatchDetailed(patchOrBuilder, rerender);
    return res.ok;
  };

  const refresh = async () => {
    if (stale()) return;
    try {
      await loadSubData();
      if (stale()) return;
      draw();
    } catch (err) {
      if (stale()) return;
      showErrorToast(err.message || 'Não foi possível recarregar os dados da ficha.', 'Erro de Armazenamento');
    }
  };

  const getLatestState = () => ({
    agente,
    ataques,
    habilidades,
    rituais,
    itens,
    max: calcRecursosMax(agente, habilidades, itens),
    combate: calcCombateStats(agente, itens, habilidades),
  });

  const updateResourceBarDom = (key) => {
    const max = calcRecursosMax(agente, habilidades, itens);
    const field = `${key}_atual`;
    const extraField = `${key}_max_extra`;
    const minMax = key === 'san' ? 0 : 1;
    const safeMax = toSafeNumber(max[`${key}Max`], minMax, { min: minMax, integer: true });
    const safeAtual = toSafeNumber(agente[field], safeMax, { min: 0, integer: true });
    const extra = Number(agente[extraField]) || 0;
    const autoMax = Number(max[`${key}AutoMax`]) || 0;
    const pct = safeMax > 0 ? Math.max(0, Math.min(100, Math.round((safeAtual / safeMax) * 100))) : 0;

    const bar = root.querySelector(`.resource-bar.${key}`);
    if (!bar) return;
    const fill = bar.querySelector('.resource-fill');
    if (fill) fill.style.width = `${pct}%`;

    const pctEl = bar.closest('.resource-block')?.querySelector('[data-res-pct]');
    if (pctEl) pctEl.textContent = `${pct}%`;

    const statusSlot = bar.closest('.resource-block')?.querySelector('[data-res-status]');
    if (statusSlot) {
      statusSlot.innerHTML = renderCriticalStatusHtml(agente.id, key, safeAtual, safeMax);
    }

    const input = bar.querySelector(`[data-res-input="${key}"]`);
    if (input && input.value !== String(safeAtual)) {
      input.value = String(safeAtual);
    }

    const maxInput = bar.querySelector(`[data-res-max-input="${key}"]`);
    if (maxInput) {
      if (maxInput.value !== String(safeMax)) {
        maxInput.value = String(safeMax);
      }
      maxInput.classList.toggle('is-adjusted', extra !== 0);
      const label = key === 'pv' ? 'Vida' : key === 'san' ? 'Sanidade' : 'Esforço';
      maxInput.title = extra !== 0
        ? `${label} máxima permanente (base automática: ${autoMax} · ajuste manual: ${extra > 0 ? '+' : ''}${extra})`
        : `${label} máxima permanente (clique para editar · base automática: ${autoMax})`;
    }
  };

  const updateDefenseAndReactionsDom = () => {
    const combate = calcCombateStats(agente, itens, habilidades);
    const safeAgi = toSafeNumber(agente.atributos?.agi, 1, { integer: true });

    const shieldEl = root.querySelector('.defense-shield');
    if (shieldEl) {
      shieldEl.title = combate.carga.sobrecarregado
        ? 'Inclui -2 por Sobrecarga'
        : '10 + AGI + Equip + Outros';
    }

    const shieldVal = root.querySelector('.defense-shield-val');
    if (shieldVal) shieldVal.textContent = String(combate.defesa);

    const formulaSpan = root.querySelector('.defense-formula > span');
    if (formulaSpan) {
      formulaSpan.textContent = `= 10 + AGI(${safeAgi})${combate.bonusHabilidadesDefesa ? ` + Hab(${combate.bonusHabilidadesDefesa})` : ''}${combate.penalidadeSobrecarga ? ' − 2 (Sobrecarga)' : ''}`;
    }

    const equipGroup = root.querySelector('[data-equip-group]');
    if (equipGroup) {
      equipGroup.title = combate.bonusProtecoesEquipadas
        ? `Inclui +${combate.bonusProtecoesEquipadas} de itens equipados no inventário`
        : 'Bônus de equipamento';
    }

    const equipInput = root.querySelector('[data-equip-total]');
    if (equipInput && equipInput.value !== String(combate.equipTotal)) {
      equipInput.value = String(combate.equipTotal);
    }

    const protInput = root.querySelector('[data-field="protecao_texto"]');
    if (protInput) {
      protInput.placeholder = combate.protecoesEquipadasResumo || 'Ex: Proteção leve (+5)';
      if (!agente.protecao_texto) {
        protInput.value = combate.protecoesEquipadasResumo || '';
      }
    }

    const reactions = root.querySelectorAll('.defense-reactions .reaction-box');
    if (reactions[0]) {
      reactions[0].classList.toggle('is-ready', combate.bloqueioDisponivel);
      const valEl = reactions[0].querySelector('.reaction-box-val');
      if (valEl) valEl.textContent = combate.bloqueioDisponivel ? String(combate.bloqueioRD) : '—';
    }
    if (reactions[1]) {
      reactions[1].classList.toggle('is-ready', combate.esquivaDisponivel);
      const valEl = reactions[1].querySelector('.reaction-box-val');
      if (valEl) valEl.textContent = combate.esquivaDisponivel ? String(combate.esquivaTotal) : '—';
    }
  };

  const updatePortraitDom = () => {
    setActiveRollAgent(agente);
    const avatarEl = root.querySelector('#btn-edit-portrait');
    if (!avatarEl) return;
    const safePortrait = sanitizeImageUrl(agente.portrait_url);
    avatarEl.innerHTML = '';
    if (safePortrait) {
      const img = document.createElement('img');
      img.src = safePortrait;
      img.alt = agente.nome || '';
      avatarEl.appendChild(img);
    } else {
      avatarEl.textContent = getInitials(agente.nome);
    }
  };

  const updateSkillRowDom = (pid) => {
    const combate = calcCombateStats(agente, itens, habilidades);
    const calc = calcPericiaTotal(agente, pid, combate.carga.sobrecarregado, combate.protecaoPesadaEquipada, habilidades, itens);
    const row = root.querySelector(`.skill-row[data-skill-id="${pid}"]`);
    if (!row) return;
    row.classList.toggle('is-trained', calc.treinada);
    row.dataset.trainTier = getSkillTrainTier(calc.treino);
    const bonusEl = row.querySelector('.skill-bonus');
    if (bonusEl) {
      bonusEl.textContent = calc.total >= 0 ? `+${calc.total}` : `${calc.total}`;
    }
    const attrSel = row.querySelector('[data-skill-attr]');
    const meta = PERICIAS_LIST.find((p) => p.id === pid);
    if (attrSel && meta) {
      attrSel.classList.toggle('is-custom', calc.atributo !== meta.atributo);
    }
    if (pid === 'fortitude' || pid === 'reflexos') {
      updateDefenseAndReactionsDom();
    }
    if (currentActiveTab === 'combate' && activeTabController?.syncSkillBonuses) {
      activeTabController.syncSkillBonuses(pid);
    }
  };

  const updateNameDom = () => {
    const bannerName = root.querySelector('.mobile-section-banner span:first-child');
    if (bannerName) bannerName.textContent = agente.nome || '';
    const avatarEl = root.querySelector('#btn-edit-portrait');
    if (avatarEl) {
      const img = avatarEl.querySelector('img');
      if (img) img.alt = agente.nome || '';
      else avatarEl.textContent = getInitials(agente.nome);
    }
  };

  const syncMobileFabDom = () => {
    const overlay = root.querySelector('#mobile-fab-overlay');
    const menu = root.querySelector('#mobile-fab-menu');
    const btn = root.querySelector('#mobile-fab-toggle');
    if (overlay) overlay.classList.toggle('hidden', !mobileFabOpen);
    if (menu) menu.classList.toggle('hidden', !mobileFabOpen);
    if (btn) {
      btn.setAttribute('aria-expanded', String(mobileFabOpen));
      btn.setAttribute('aria-label', mobileFabOpen ? 'Fechar menu da ficha' : 'Abrir seções da ficha');
      btn.innerHTML = mobileFabOpen
        ? '✕'
        : `<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="3" y="3" width="4.5" height="4.5" rx="1"/>
            <rect x="9.75" y="3" width="4.5" height="4.5" rx="1"/>
            <rect x="16.5" y="3" width="4.5" height="4.5" rx="1"/>
            <rect x="3" y="9.75" width="4.5" height="4.5" rx="1"/>
            <rect x="9.75" y="9.75" width="4.5" height="4.5" rx="1"/>
            <rect x="16.5" y="9.75" width="4.5" height="4.5" rx="1"/>
            <rect x="3" y="16.5" width="4.5" height="4.5" rx="1"/>
            <rect x="9.75" y="16.5" width="4.5" height="4.5" rx="1"/>
            <rect x="16.5" y="16.5" width="4.5" height="4.5" rx="1"/>
          </svg>`;
    }
  };

  const renderOnlyActiveTab = () => {
    const tabContent = root.querySelector('#sheet-tab-content');
    if (!tabContent) return;
    const latest = getLatestState();
    root.querySelectorAll('[data-tab-id]').forEach((b) => {
      const isActive = b.dataset.tabId === currentActiveTab;
      b.classList.toggle('active', isActive);
      b.setAttribute('aria-selected', String(isActive));
      b.setAttribute('tabindex', isActive ? '0' : '-1');
    });
    tabContent.setAttribute('aria-labelledby', `sheet-tab-${currentActiveTab}`);
    renderActiveTab(tabContent, {
      agente: latest.agente,
      ataques: latest.ataques,
      habilidades: latest.habilidades,
      rituais: latest.rituais,
      itens: latest.itens,
      combate: latest.combate,
      getLatestState,
      saveAgentPatch,
      updateResourceBarDom,
      refresh,
    });
  };

  const captureTabUiState = () => {
    const filters = {};
    for (const id of ['combate-filter', 'hab-filter', 'inv-filter']) {
      const inp = root.querySelector(`#${id}`);
      if (inp && inp.value) filters[id] = inp.value;
    }
    const openCards = [];
    for (const attr of ['data-atk-id', 'data-hab-id', 'data-rit-id', 'data-item-id']) {
      root.querySelectorAll(`[${attr}].open`).forEach((el) => {
        openCards.push({ attr, id: el.getAttribute(attr) });
      });
    }
    return { filters, openCards };
  };

  const restoreTabUiState = (snap) => {
    if (!snap) return;
    for (const [id, val] of Object.entries(snap.filters)) {
      const inp = root.querySelector(`#${id}`);
      if (inp) {
        inp.value = val;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    for (const { attr, id } of snap.openCards) {
      const el = root.querySelector(`[${attr}="${CSS.escape(id)}"]`);
      if (el) {
        el.classList.add('open');
        el.querySelector('[data-toggle-card]')?.setAttribute('aria-expanded', 'true');
      }
    }
  };

  const draw = () => {
    if (!agente) return;
    setActiveRollAgent(agente);
    const tabUiSnap = captureTabUiState();
    const max = calcRecursosMax(agente, habilidades, itens);
    const combate = calcCombateStats(agente, itens, habilidades);
    const passivos = combate.passivos;
    const peTurnoBase = calcPePorTurno(agente.nex);
    const peTurno = peTurnoBase + (passivos.peTurnoExtra || 0);
    const cls = CLASSES[agente.classe] || CLASSES.Combatente;
    const safePortrait = sanitizeImageUrl(agente.portrait_url);
    const safeAgi = toSafeNumber(agente.atributos?.agi, 1, { integer: true });
    const safeNex = toSafeNumber(agente.nex, 5, { min: 0, max: 99, integer: true });

    const avatarHtml = safePortrait
      ? `<img src="${escapeHtml(safePortrait)}" alt="${escapeHtml(agente.nome)}" />`
      : escapeHtml(getInitials(agente.nome));

    const activeMobileLabel =
      MOBILE_SECTIONS.find((s) => s.id === currentMobileSection)?.label || 'Informações';

    const activeCloudUid = getStorageMode() === 'supabase' ? getCurrentUser()?.id || null : null;
    const recoverySnap =
      activeCloudUid && !recoveryBannerDismissed
        ? getPendingRecoverySnapshot(activeCloudUid, agente.id)
        : null;
    const recoveryFieldsList = recoverySnap ? Object.keys(recoverySnap.patch || {}).join(', ') : '';
    const recoveryBannerHtml = recoverySnap
      ? `
        <div id="pending-recovery-banner" role="alert" style="margin-bottom:14px; padding:12px 14px; border:1px solid var(--color-accent); border-radius:var(--radius-md); background:var(--color-surface-2); display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px">
          <div style="font-size:13px">
            <strong>Alterações não sincronizadas encontradas</strong>
            <div style="font-size:12px; color:var(--color-text-muted); margin-top:2px">
              Campos pendentes: ${escapeHtml(recoveryFieldsList)}${recoverySnap.baseVersion ? ` · Versão-base v${recoverySnap.baseVersion}` : ''}.
            </div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap">
            <button type="button" class="btn btn-primary btn-sm" data-recovery-apply>Reaplicar na nuvem</button>
            <button type="button" class="btn btn-outline btn-sm" data-recovery-later>Manter para depois</button>
            <button type="button" class="btn btn-danger btn-sm" data-recovery-discard>Descartar rascunho</button>
          </div>
        </div>
      `
      : '';

    root.innerHTML = `
      <section class="sheet-wrapper" data-mobile-section="${currentMobileSection}">
        ${recoveryBannerHtml}
        <!-- Banner compacto de seção (visível apenas no mobile <= 900px) -->
        <div class="mobile-section-banner">
          <span>${escapeHtml(agente.nome)}</span>
          <span class="badge badge-accent">${escapeHtml(activeMobileLabel)}</span>
        </div>

        <!-- Cabeçalho da Ficha -->
        <div class="sheet-topbar">
          <div style="display:flex; align-items:center; gap:12px">
            <a href="#/agentes" class="btn-icon" title="Voltar para Agentes" aria-label="Voltar">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="19" y1="12" x2="5" y2="12" />
                <polyline points="12 19 5 12 12 5" />
              </svg>
            </a>
            <button
              type="button"
              class="agent-avatar agent-avatar-lg avatar-btn"
              id="btn-edit-portrait"
              title="Alterar imagem do avatar"
              aria-label="Alterar imagem do avatar de ${escapeHtml(agente.nome || 'agente')}"
            >
              ${avatarHtml}
            </button>
          </div>

          <div class="sheet-identity-col">
            <div class="sheet-id-row">
              <label class="sheet-id-label" for="sheet-field-nome">Personagem</label>
              <input id="sheet-field-nome" class="line-input" data-field="nome" value="${escapeHtml(agente.nome)}" />
            </div>
            <div class="sheet-id-row">
              <label class="sheet-id-label" for="sheet-field-origem">Origem</label>
              <input id="sheet-field-origem" class="line-input" data-field="origem" value="${escapeHtml(agente.origem)}" />
            </div>
          </div>

          <div class="sheet-identity-col">
            <div class="sheet-id-row">
              <label class="sheet-id-label" for="sheet-field-jogador">Jogador</label>
              <input id="sheet-field-jogador" class="line-input" data-field="jogador" value="${escapeHtml(agente.jogador)}" placeholder="Nome do jogador" />
            </div>
            <div class="sheet-id-row">
              <label class="sheet-id-label" for="sheet-field-classe">Classe / Trilha</label>
              <div class="sheet-class-trilha">
                <select id="sheet-field-classe" class="line-input" data-field="classe" aria-label="Classe">
                  ${Object.keys(CLASSES)
                    .map(
                      (c) =>
                        `<option value="${c}" ${agente.classe === c ? 'selected' : ''} style="background:var(--color-surface); color:var(--color-text)">${c}</option>`
                    )
                    .join('')}
                </select>
                <select
                  id="sheet-field-trilha"
                  class="line-input"
                  data-field="trilha"
                  aria-label="Trilha"
                  ${cls.trilhas.length ? '' : 'disabled'}
                >
                  <option value="" style="background:var(--color-surface); color:var(--color-text)">Sem trilha</option>
                  ${cls.trilhas
                    .map(
                      (t) =>
                        `<option value="${escapeHtml(t)}" ${agente.trilha === t ? 'selected' : ''} style="background:var(--color-surface); color:var(--color-text)">${escapeHtml(t)}</option>`
                    )
                    .join('')}
                </select>
              </div>
            </div>
          </div>

          <div class="sheet-topbar-actions">
            <button type="button" class="btn btn-outline btn-sm" id="btn-interludio-modal" title="Cena de Interlúdio / Descanso (recuperar PV e PE)">Interlúdio</button>
            <button type="button" class="btn btn-outline btn-sm" id="btn-bonus-modal" title="Ajustar bônus manuais de PV/SAN/PE">Bônus Máx.</button>
            <button type="button" class="btn-icon" id="btn-copy-summary" title="Compartilhar / Copiar resumo da ficha (Discord/WhatsApp)" aria-label="Compartilhar resumo">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="18" cy="5" r="3" />
                <circle cx="6" cy="12" r="3" />
                <circle cx="18" cy="19" r="3" />
                <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
              </svg>
            </button>
            <button type="button" class="btn-icon" id="btn-export-sheet" title="Exportar ficha em JSON" aria-label="Exportar JSON">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
            </button>
          </div>
        </div>

        <!-- Grid Principal em 3 Colunas -->
        <div class="sheet-grid">
          <!-- COLUNA 1: Atributos, Status e Defesa -->
          <div class="sheet-col sheet-col-left">
            ${renderPentagram(agente)}

            <div class="nex-row">
              <div class="stat-box">
                <span class="stat-box-label">NEX</span>
                <select id="sheet-nex" aria-label="NEX">
                  ${NEX_OPTIONS.map((n) => `<option value="${n}" ${safeNex === n ? 'selected' : ''}>${n}%</option>`).join('')}
                </select>
              </div>
              <div class="stat-box" title="${passivos.peTurnoRituaisExtra ? `Limite de PE/turno (${peTurno}) · +${passivos.peTurnoRituaisExtra} p/ rituais (Presença Poderosa)` : 'Limite de PE por turno'}">
                <span class="stat-box-label">PE/Turno</span>
                <span class="stat-box-value" style="color:var(--color-accent-text)">${peTurno}${passivos.peTurnoRituaisExtra ? ` (+${passivos.peTurnoRituaisExtra})` : ''}</span>
              </div>
              <div class="stat-box" title="${combate.carga.excedeuLimite ? 'Impossível carregar (> 2× carga máxima)' : combate.carga.sobrecarregado ? 'Sobrecarga ativa: -5 em perícias (+) e -3m no Deslocamento' : 'Deslocamento base editável em metros'}">
                <span class="stat-box-label">Deslocamento</span>
                <span class="stat-box-value" style="${combate.carga.sobrecarregado ? 'color:var(--color-danger)' : ''}">
                  ${combate.deslocEfetivo}m / ${combate.quadrados}q
                </span>
              </div>
            </div>

            <!-- Barras PV / SAN / PE -->
            <div class="bars-stack">
              ${renderResourceBar(agente.id, 'pv', 'Vida', agente.pv_atual ?? max.pvMax, max.pvMax, Number(agente.pv_max_extra) || 0, max.pvAutoMax)}
              ${renderResourceBar(agente.id, 'san', 'Sanidade', agente.san_atual ?? max.sanMax, max.sanMax, Number(agente.san_max_extra) || 0, max.sanAutoMax)}
              ${renderResourceBar(agente.id, 'pe', 'Esforço', agente.pe_atual ?? max.peMax, max.peMax, Number(agente.pe_max_extra) || 0, max.peAutoMax)}
            </div>

            <!-- Defesa, Bloqueio e Esquiva -->
            <div class="defense-panel">
              <div class="defense-shield" title="${combate.carga.sobrecarregado ? 'Inclui -2 por Sobrecarga' : '10 + AGI + Equip + Outros'}">
                <span class="defense-shield-val">${combate.defesa}</span>
                <span class="defense-shield-lbl">Defesa</span>
              </div>

              <div class="defense-formula">
                <span>= 10 + AGI(${safeAgi})${combate.bonusHabilidadesDefesa ? ` + Hab(${combate.bonusHabilidadesDefesa})` : ''}${combate.penalidadeSobrecarga ? ' − 2 (Sobrecarga)' : ''}</span>
                <div class="defense-inputs">
                  <label class="defense-input-group" data-equip-group title="${combate.bonusProtecoesEquipadas ? `Inclui +${combate.bonusProtecoesEquipadas} de itens equipados no inventário` : 'Bônus de equipamento'}">
                    <span>Equip.</span>
                    <input type="number" data-equip-total value="${combate.equipTotal}" aria-label="Bônus de Equipamento na Defesa" />
                  </label>
                  <label class="defense-input-group">
                    <span>Outros</span>
                    <input type="number" data-num-field="defesa_outros" value="${Number(agente.defesa_outros) || 0}" title="Outros bônus de Defesa" />
                  </label>
                </div>
              </div>

              <div class="defense-reactions">
                <div class="reaction-box ${combate.bloqueioDisponivel ? 'is-ready' : ''}" title="${combate.bloqueioDisponivel ? 'RD igual ao bônus de Fortitude' : 'Requer treinamento em Fortitude'}">
                  <span class="reaction-box-lbl">Bloqueio</span>
                  <span class="reaction-box-val">${combate.bloqueioDisponivel ? combate.bloqueioRD : '—'}</span>
                </div>

                <div class="reaction-box ${combate.esquivaDisponivel ? 'is-ready' : ''}" title="${combate.esquivaDisponivel ? 'Defesa + Reflexos' : 'Requer treinamento em Reflexos'}">
                  <span class="reaction-box-lbl">Esquiva</span>
                  <span class="reaction-box-val">${combate.esquivaDisponivel ? combate.esquivaTotal : '—'}</span>
                </div>
              </div>
            </div>

            <div class="notes-fields">
              <div class="note-field-row">
                <label for="sheet-field-protecao">Proteção</label>
                <input
                  id="sheet-field-protecao"
                  class="line-input"
                  data-field="protecao_texto"
                  value="${escapeHtml(agente.protecao_texto || combate.protecoesEquipadasResumo || '')}"
                  placeholder="${escapeHtml(combate.protecoesEquipadasResumo || 'Ex: Proteção leve (+5)')}"
                />
              </div>
              <div class="note-field-row">
                <label for="sheet-field-resistencias">Resistências</label>
                <input
                  id="sheet-field-resistencias"
                  class="line-input"
                  data-field="resistencias"
                  value="${escapeHtml(agente.resistencias || '')}"
                  placeholder="Ex: Corte 5, Sangue 5 (anotações manuais)"
                />
                ${(() => {
                  const autoRes = [
                    ...(passivos.resistenciasAuto || []),
                    ...(combate.passivosItens?.resistenciasAuto || []),
                  ];
                  if (!autoRes.length) return '';
                  return `<div class="res-auto-badges" title="Resistências automáticas de Habilidades, Proteções e Melhorias equipadas">${autoRes
                    .map((r) => `<span class="res-auto-pill">${escapeHtml(r)}</span>`)
                    .join('')}</div>`;
                })()}
              </div>
              <div class="note-field-row">
                <label for="sheet-field-proficiencias">Proficiências</label>
                <input id="sheet-field-proficiencias" class="line-input" data-field="proficiencias" value="${escapeHtml(agente.proficiencias || '')}" />
              </div>
            </div>
          </div>

          <!-- COLUNA 2: 28 Perícias -->
          <div class="sheet-col sheet-col-skills">
            <div class="skills-header">
              <h2>Perícias</h2>
              ${
                combate.carga.sobrecarregado || combate.protecaoPesadaEquipada
                  ? `<span class="badge badge-danger">${
                      combate.carga.sobrecarregado && combate.protecaoPesadaEquipada
                        ? 'Sobrecarga + Prot. Pesada: -10 em (+)'
                        : combate.protecaoPesadaEquipada
                        ? 'Proteção Pesada: -5 em (+)'
                        : 'Sobrecarga: -5 em (+)'
                    }</span>`
                  : '<span class="badge">28 Perícias v1.3</span>'
              }
            </div>

            <div class="skills-table-head">
              <span>Perícia</span>
              <span>Atrib.</span>
              <span>Bônus</span>
              <span>Treino</span>
              <span>Outros</span>
            </div>

            <div class="skills-list">
              ${PERICIAS_LIST.map((p) =>
                renderSkillRow(agente, p, combate.carga.sobrecarregado, combate.protecaoPesadaEquipada, habilidades, itens)
              ).join('')}
            </div>

            <div class="skills-legend">
              <span><strong>+</strong> Penalidade de carga</span>
              <span><strong>*</strong> Somente treinada</span>
            </div>
          </div>

          <!-- COLUNA 3: 5 Abas -->
          <div class="sheet-col sheet-col-tabs">
            <div class="tabs-bar" role="tablist" aria-label="Seções da ficha">
              ${TABS.map(
                (t) => `
                <button
                  type="button"
                  role="tab"
                  id="sheet-tab-${t.id}"
                  aria-selected="${currentActiveTab === t.id ? 'true' : 'false'}"
                  aria-controls="sheet-tab-content"
                  tabindex="${currentActiveTab === t.id ? '0' : '-1'}"
                  class="tab-btn ${currentActiveTab === t.id ? 'active' : ''}"
                  data-tab-id="${t.id}"
                >${t.label}</button>
              `
              ).join('')}
            </div>

            <div id="sheet-tab-content" role="tabpanel" aria-labelledby="sheet-tab-${currentActiveTab}"></div>
          </div>
        </div>

        <!-- FAB Flutuante Mobile (Grade 3x3 -> X) + Menu 2x4 -->
        <div class="mobile-sheet-fab-wrap">
          <div class="mobile-fab-overlay ${mobileFabOpen ? '' : 'hidden'}" id="mobile-fab-overlay"></div>
          <div class="mobile-fab-menu ${mobileFabOpen ? '' : 'hidden'}" id="mobile-fab-menu" role="menu">
            ${MOBILE_SECTIONS.map(
              (sec) => `
              <button
                type="button"
                class="mobile-fab-option ${currentMobileSection === sec.id ? 'active' : ''}"
                data-mobile-goto="${sec.id}"
                role="menuitem"
              >${sec.label}</button>
            `
            ).join('')}
          </div>
          <button
            type="button"
            class="mobile-fab-btn"
            id="mobile-fab-toggle"
            aria-label="${mobileFabOpen ? 'Fechar menu da ficha' : 'Abrir seções da ficha'}"
            aria-expanded="${mobileFabOpen}"
          >
            ${
              mobileFabOpen
                ? '✕'
                : `<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <rect x="3" y="3" width="4.5" height="4.5" rx="1"/>
                    <rect x="9.75" y="3" width="4.5" height="4.5" rx="1"/>
                    <rect x="16.5" y="3" width="4.5" height="4.5" rx="1"/>
                    <rect x="3" y="9.75" width="4.5" height="4.5" rx="1"/>
                    <rect x="9.75" y="9.75" width="4.5" height="4.5" rx="1"/>
                    <rect x="16.5" y="9.75" width="4.5" height="4.5" rx="1"/>
                    <rect x="3" y="16.5" width="4.5" height="4.5" rx="1"/>
                    <rect x="9.75" y="16.5" width="4.5" height="4.5" rx="1"/>
                    <rect x="16.5" y="16.5" width="4.5" height="4.5" rx="1"/>
                  </svg>`
            }
          </button>
        </div>
      </section>
    `;

    destroyActiveTab();

    // Liga controles do banner de recuperação de alterações pendentes (se presente)
    const recoveryBanner = root.querySelector('#pending-recovery-banner');
    if (recoveryBanner && activeCloudUid) {
      const applyBtn = recoveryBanner.querySelector('[data-recovery-apply]');
      const laterBtn = recoveryBanner.querySelector('[data-recovery-later]');
      const discardBtn = recoveryBanner.querySelector('[data-recovery-discard]');

      applyBtn?.addEventListener('click', async () => {
        await runWithButtonLock(applyBtn, async () => {
          const repoCtx = captureRepositoryContext();
          const startUserId = getCurrentUser()?.id || null;
          const isContextStillValid = () =>
            !stale() &&
            repoCtx.isValid() &&
            getStorageMode() === 'supabase' &&
            Boolean(startUserId) &&
            startUserId === activeCloudUid &&
            getCurrentUser()?.id === activeCloudUid;

          if (!isContextStillValid()) return;

          const res = await applyPendingRecoverySnapshot({
            userId: activeCloudUid,
            agenteId: agente.id,
            currentUserId: startUserId,
            storageMode: getStorageMode(),
            repo: repository,
            isContextStillValid,
          });

          // Revalidação obrigatória após o await: nunca exibir toast ou refresh em outra conta/contexto
          if (!isContextStillValid() || res.code === 'CONTEXT_CHANGED') {
            return;
          }

          if (res.ok) {
            showNoticeToast('Alterações recuperadas', 'As alterações pendentes foram reaplicadas na nuvem.');
            await refresh();
          } else {
            const info = res.error
              ? describeStorageError(res.error, getStorageMode())
              : { title: 'Recuperação Pendente', message: res.message };
            showErrorToast(info.message || res.message, info.title || 'Recuperação Pendente');
          }
        });
      });

      laterBtn?.addEventListener('click', () => {
        recoveryBannerDismissed = true;
        recoveryBanner.remove();
      });

      discardBtn?.addEventListener('click', () => {
        if (confirm('Deseja realmente descartar o rascunho de alterações não sincronizadas desta ficha?')) {
          discardPendingRecoverySnapshot(activeCloudUid, agente.id);
          recoveryBanner.remove();
          showNoticeToast('Rascunho descartado', 'As alterações pendentes foram descartadas.');
        }
      });
    }

    bindSheetEvents(root, {
      getLatestState,
      saveAgentPatch,
      saveAgentPatchDetailed,
      refresh,
      redraw: draw,
      isStale: stale,
      updateResourceBarDom,
      updateDefenseAndReactionsDom,
      updatePortraitDom,
      updateSkillRowDom,
      updateNameDom,
      syncMobileFabDom,
      renderOnlyActiveTab,
    });
    renderActiveTab(root.querySelector('#sheet-tab-content'), {
      agente,
      ataques,
      habilidades,
      rituais,
      itens,
      combate,
      getLatestState,
      saveAgentPatch,
      updateResourceBarDom,
      refresh,
    });
    restoreTabUiState(tabUiSnap);
  };

  try {
    await loadSubData();
  } catch (err) {
    if (stale()) return false;
    root.innerHTML = `
      <div class="empty-state" style="border-color: var(--color-danger)">
        <strong style="color: var(--color-danger)">Não foi possível carregar os dados da ficha</strong>
        <p>${escapeHtml(err.message || 'Erro ao ler subtabelas do agente.')}</p>
        <div style="margin-top:16px">
          <a href="#/agentes" class="btn btn-outline">Voltar para Agentes</a>
        </div>
      </div>
    `;
    showErrorToast(err.message || 'Erro ao carregar dados da ficha.', 'Erro de Armazenamento');
    return false;
  }
  if (stale()) return false;
  draw();
}

function renderPentagram(agente) {
  const attrs = agente.atributos || { agi: 1, for: 1, int: 1, pre: 1, vig: 1 };

  return `
    <div class="pentagram-box">
      <button
        type="button"
        class="pentagram-edit-btn ${isEditingAttrs ? 'is-editing' : ''}"
        id="btn-toggle-attr-edit"
        title="${isEditingAttrs ? 'Salvar atributos' : 'Editar atributos'}"
        aria-label="${isEditingAttrs ? 'Salvar atributos' : 'Editar atributos'}"
      >${
        isEditingAttrs
          ? `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`
          : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`
      }</button>

      <div class="pentagram-img-stage" aria-label="Pentagrama de Atributos">
        <img
          src="./assets/atributos-pentagrama-dark.png"
          alt="Pentagrama de Atributos"
          class="pentagram-img pentagram-img-dark"
        />
        <img
          src="./assets/atributos-pentagrama-original.png"
          alt="Pentagrama de Atributos"
          class="pentagram-img pentagram-img-light"
        />

        ${ATRIBUTOS_META.map((a) => {
          const pos = PENTAGRAM_HEX_POS[a.key];
          const val = Number(attrs[a.key] ?? 1);
          return `
            <div
              class="pentagram-hex-hit"
              style="left:${pos.left}%; top:${pos.top}%"
            >
              ${
                isEditingAttrs
                  ? `<input
                      type="number"
                      min="0"
                      max="10"
                      class="pentagram-hex-input is-editing"
                      data-edit-attr="${a.key}"
                      value="${val}"
                      aria-label="Valor de ${a.nome}"
                    />`
                  : `<button
                      type="button"
                      class="pentagram-hex-val-btn"
                      data-roll-attr="${a.key}"
                      title="Clique para rolar ${a.nome} (${val})"
                      aria-label="Rolar ${a.nome} (${val})"
                    >${val}</button>`
              }
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

function renderResourceBar(agentId, key, label, atual, max, extra = 0, autoMax = max) {
  const minMax = key === 'san' ? 0 : 1;
  const safeMax = toSafeNumber(max, minMax, { min: minMax, integer: true });
  const safeAtual = toSafeNumber(atual, safeMax, { min: 0, integer: true });
  const pct = safeMax > 0 ? Math.max(0, Math.min(100, Math.round((safeAtual / safeMax) * 100))) : 0;
  const statusHtml = renderCriticalStatusHtml(agentId, key, safeAtual, safeMax);
  const maxTitle = extra !== 0
    ? `${label} máxima permanente (base automática: ${autoMax} · ajuste manual: ${extra > 0 ? '+' : ''}${extra})`
    : `${label} máxima permanente (clique para editar · base automática: ${autoMax})`;
  return `
    <div class="resource-block">
      <div class="resource-header">
        <span class="resource-header-left">
          <span>${escapeHtml(label)}</span>
          <span data-res-status="${escapeHtml(key)}">${statusHtml}</span>
        </span>
        <span class="resource-header-right">
          <span class="resource-max-controls" title="Ajustar ${escapeHtml(label)} máxima permanente">
            <span class="resource-max-label">Máx</span>
            <button type="button" class="resource-max-step" data-res-max="${escapeHtml(key)}" data-delta="-1" title="Diminuir ${escapeHtml(label)} máxima em 1" aria-label="Diminuir ${escapeHtml(label)} máxima em 1">−</button>
            <button type="button" class="resource-max-step" data-res-max="${escapeHtml(key)}" data-delta="1" title="Aumentar ${escapeHtml(label)} máxima em 1" aria-label="Aumentar ${escapeHtml(label)} máxima em 1">+</button>
          </span>
          <span data-res-pct>${pct}%</span>
        </span>
      </div>
      <div class="resource-bar ${escapeHtml(key)}">
        <div class="resource-fill" style="width:${pct}%"></div>
        <button type="button" class="resource-step" data-res="${escapeHtml(key)}" data-delta="-5" title="-5">«</button>
        <button type="button" class="resource-step" data-res="${escapeHtml(key)}" data-delta="-1" title="-1">‹</button>
        <div class="resource-numbers">
          <input
            type="number"
            class="resource-current-input"
            data-res-input="${escapeHtml(key)}"
            value="${safeAtual}"
            aria-label="${escapeHtml(label)} atual"
          />
          <span class="resource-sep">/</span>
          <input
            type="number"
            min="${minMax}"
            class="resource-max-input ${extra !== 0 ? 'is-adjusted' : ''}"
            data-res-max-input="${escapeHtml(key)}"
            value="${safeMax}"
            title="${escapeHtml(maxTitle)}"
            aria-label="${escapeHtml(label)} máxima permanente"
          />
        </div>
        <button type="button" class="resource-step" data-res="${escapeHtml(key)}" data-delta="1" title="+1">›</button>
        <button type="button" class="resource-step" data-res="${escapeHtml(key)}" data-delta="5" title="+5">»</button>
      </div>
    </div>
  `;
}

function getSkillTrainTier(treino) {
  const val = Number(treino) || 0;
  if (val >= 15) return 'expert';
  if (val >= 10) return 'veteran';
  if (val >= 5) return 'trained';
  return 'untrained';
}

function renderSkillRow(agente, pericia, sobrecarregado, comProtecaoPesada = false, habilidades = [], itens = []) {
  const calc = calcPericiaTotal(agente, pericia.id, sobrecarregado, comProtecaoPesada, habilidades, itens);
  const flags = `${pericia.somenteTreinada ? '*' : ''}${pericia.carga ? '+' : ''}`;
  const bonusSign = calc.total >= 0 ? `+${calc.total}` : `${calc.total}`;
  const isCustomAttr = calc.atributo !== pericia.atributo;
  const bonusTips = [];
  if (calc.bonusHabilidades) bonusTips.push(`+${calc.bonusHabilidades} de habilidades`);
  if (calc.penalidadeCarga) bonusTips.push('-5 de Sobrecarga');
  if (calc.penalidadeArmadura) bonusTips.push('-5 de Proteção Pesada');

  return `
    <div class="skill-row ${calc.treinada ? 'is-trained' : ''}" data-skill-id="${pericia.id}" data-train-tier="${getSkillTrainTier(calc.treino)}">
      <button
        type="button"
        class="skill-name-btn"
        data-roll-skill="${pericia.id}"
        title="Clique para rolar ${pericia.nome} (${calc.atributo.toUpperCase()})"
      >${pericia.nome}<span class="skill-flags">${flags}</span></button>
      <select
        class="skill-attr-select ${isCustomAttr ? 'is-custom' : ''}"
        data-skill-attr="${pericia.id}"
        title="Alterar atributo-base de ${pericia.nome} (padrão: ${pericia.atributo.toUpperCase()})"
        aria-label="Atributo de ${pericia.nome}"
      >
        ${ATRIBUTOS_META.map(
          (a) => `<option value="${a.key}" ${calc.atributo === a.key ? 'selected' : ''}>${a.sigla}</option>`
        ).join('')}
      </select>
      <span class="skill-bonus ${calc.penalidadeCarga || calc.penalidadeArmadura ? 'is-penalized' : ''}" title="${escapeHtml(bonusTips.join(' · '))}">${bonusSign}</span>
      <select class="skill-train-select" data-skill-treino="${pericia.id}" aria-label="Treino em ${pericia.nome}">
        ${TREINO_OPTIONS.map(
          (opt) => `<option value="${opt.value}" ${calc.treino === opt.value ? 'selected' : ''}>${opt.value === 0 ? '0' : '+' + opt.value}</option>`
        ).join('')}
      </select>
      <input
        type="number"
        class="skill-other-input"
        data-skill-outros="${pericia.id}"
        value="${calc.outros}"
        aria-label="Outros bônus em ${pericia.nome}"
      />
    </div>
  `;
}

function bindSheetEvents(
  root,
  {
    getLatestState,
    saveAgentPatch,
    saveAgentPatchDetailed,
    refresh,
    redraw,
    isStale,
    updateResourceBarDom,
    updateDefenseAndReactionsDom,
    updatePortraitDom,
    updateSkillRowDom,
    updateNameDom,
    syncMobileFabDom,
    renderOnlyActiveTab,
  }
) {
  const shouldRevertLocalized = (res) => !res.ok && !res.conflict && !res.stale && !res.notFound;
  const shouldSyncResourceBar = (res) => res.ok || (!res.conflict && !res.stale && !res.notFound);

  // Contador clicável de 3 rodadas para Morrendo (PV=0) e Enlouquecendo (SAN=0)
  root.querySelector('.bars-stack')?.addEventListener('click', (e) => {
    const btn = e.target.closest?.('[data-critical-turns]');
    if (!btn) return;
    const key = btn.dataset.criticalTurns;
    if (key !== 'pv' && key !== 'san') return;
    const latest = getLatestState();
    const cur = getCriticalTurns(latest.agente.id, key);
    setCriticalTurns(latest.agente.id, key, (cur + 1) % 4);
    updateResourceBarDom(key);
  });

  // Campos de texto do cabeçalho e notas
  root.querySelectorAll('[data-field]').forEach((el) => {
    el.addEventListener('change', async () => {
      const { agente } = getLatestState();
      const field = el.dataset.field;
      const value = el.value;
      if (field === 'classe') {
        if (currentActiveTab === 'descricao') {
          const ok = await flushActiveTab();
          if (!ok) {
            el.value = agente.classe;
            return;
          }
        }
        await saveAgentPatchDetailed(({ agente: latestAgente }) => {
          const cls = CLASSES[value];
          const validTrilha = cls?.trilhas?.includes(latestAgente.trilha) ? latestAgente.trilha : '';
          return {
            classe: value,
            trilha: validTrilha,
            proficiencias: cls ? cls.proficiencias : latestAgente.proficiencias,
          };
        });
      } else if (field === 'nome') {
        const res = await saveAgentPatchDetailed({ nome: value }, false);
        if (res.ok) {
          updateNameDom();
        } else if (shouldRevertLocalized(res)) {
          el.value = getLatestState().agente.nome || '';
        }
      } else if (field === 'origem') {
        const res = await saveAgentPatchDetailed(({ agente: latestAgente, habilidades: curHabs, itens: curItens }) => {
          const prevMax = calcRecursosMax(latestAgente, curHabs, curItens);
          const nextMax = calcRecursosMax({ ...latestAgente, origem: value }, curHabs, curItens);
          const patch = { origem: value };

          if (nextMax.sanMax !== prevMax.sanMax) {
            const curSan = toSafeNumber(latestAgente.san_atual, prevMax.sanMax, { min: 0, integer: true });
            if (curSan === prevMax.sanMax || curSan > nextMax.sanMax) {
              patch.san_atual = nextMax.sanMax;
            }
          }
          if (nextMax.pvMax !== prevMax.pvMax) {
            const curPv = toSafeNumber(latestAgente.pv_atual, prevMax.pvMax, { min: 0, integer: true });
            if (curPv === prevMax.pvMax || curPv > nextMax.pvMax) {
              patch.pv_atual = nextMax.pvMax;
            }
          }
          return patch;
        }, false);
        if (res.ok) {
          updateResourceBarDom('pv');
          updateResourceBarDom('san');
          updateResourceBarDom('pe');
          updateDefenseAndReactionsDom();
        } else if (shouldRevertLocalized(res)) {
          el.value = getLatestState().agente.origem || '';
        }
      } else {
        const res = await saveAgentPatchDetailed({ [field]: value }, false);
        if (shouldRevertLocalized(res)) {
          el.value = getLatestState().agente[field] || '';
        }
      }
    });
  });

  // Campo Equip. sincronizado com itens equipados (salva apenas o delta manual sem re-renderizar a ficha)
  root.querySelector('[data-equip-total]')?.addEventListener('change', async (e) => {
    const desiredTotal = Number(e.target.value) || 0;
    const res = await saveAgentPatchDetailed(
      ({ combate: latestCombate }) => ({
        defesa_equip: desiredTotal - (latestCombate.bonusProtecoesEquipadas || 0),
      }),
      false
    );
    if (res.ok) {
      updateDefenseAndReactionsDom();
    } else if (shouldRevertLocalized(res)) {
      e.target.value = String(getLatestState().combate.equipTotal);
    }
  });

  // Campos numéricos de defesa (Outros) — atualização localizada preserva foco, abas, filtros e cards
  root.querySelectorAll('[data-num-field]').forEach((el) => {
    el.addEventListener('change', async () => {
      const field = el.dataset.numField;
      const nextVal = Number(el.value) || 0;
      const res = await saveAgentPatchDetailed({ [field]: nextVal }, false);
      if (res.ok) {
        updateDefenseAndReactionsDom();
      } else if (shouldRevertLocalized(res)) {
        el.value = String(Number(getLatestState().agente[field]) || 0);
      }
    });
  });

  // NEX (permite 0% para Mundano; faz flush defensivo da Descrição antes do draw completo)
  root.querySelector('#sheet-nex')?.addEventListener('change', async (e) => {
    const { agente } = getLatestState();
    if (currentActiveTab === 'descricao') {
      const ok = await flushActiveTab();
      if (!ok) {
        e.target.value = String(toSafeNumber(agente.nex, 5, { min: 0, max: 99, integer: true }));
        return;
      }
    }
    const parsed = Number(e.target.value);
    await saveAgentPatch({ nex: Number.isNaN(parsed) ? 5 : parsed });
  });

  // Botões de passo das barras PV / SAN / PE (atualização localizada, calculada dentro da fila)
  root.querySelectorAll('[data-res]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.res;
      const delta = Number(btn.dataset.delta);
      const field = `${key}_atual`;
      const res = await saveAgentPatchDetailed(({ agente: latestAgente, max: latestMax }) => {
        const current = Number(latestAgente[field] ?? latestMax[`${key}Max`]);
        return { [field]: Math.max(0, current + delta) };
      }, false);
      if (shouldSyncResourceBar(res)) {
        updateResourceBarDom(key);
        if (key === 'pv') updateDefenseAndReactionsDom();
      }
    });
  });

  // Input direto das barras PV / SAN / PE (atualização localizada; preserva valor digitado em conflito)
  root.querySelectorAll('[data-res-input]').forEach((input) => {
    input.addEventListener('change', async () => {
      const key = input.dataset.resInput;
      const nextVal = Math.max(0, Number(input.value) || 0);
      const res = await saveAgentPatchDetailed({ [`${key}_atual`]: nextVal }, false);
      if (shouldSyncResourceBar(res)) {
        updateResourceBarDom(key);
        if (key === 'pv') updateDefenseAndReactionsDom();
      }
    });
  });

  // Botões de passo (− / +) para PV / SAN / PE máximos permanentes (atualização localizada, calculada dentro da fila)
  root.querySelectorAll('[data-res-max]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.resMax;
      const minMax = key === 'san' ? 0 : 1;
      const delta = Number(btn.dataset.delta);
      const res = await saveAgentPatchDetailed(({ max: latestMax }) => {
        const currentMax = toSafeNumber(latestMax[`${key}Max`], minMax, { min: minMax, integer: true });
        const autoMax = Number(latestMax[`${key}AutoMax`]) || 0;
        const desiredMax = Math.max(minMax, currentMax + delta);
        const nextExtra = Math.max(-999, Math.min(9999, desiredMax - autoMax));
        return { [`${key}_max_extra`]: nextExtra };
      }, false);
      if (shouldSyncResourceBar(res)) {
        updateResourceBarDom(key);
        if (key === 'pv') updateDefenseAndReactionsDom();
      }
    });
  });

  // Input direto do valor máximo permanente de PV / SAN / PE na barra (atualização localizada; preserva valor em conflito)
  root.querySelectorAll('[data-res-max-input]').forEach((input) => {
    input.addEventListener('change', async () => {
      const key = input.dataset.resMaxInput;
      const minMax = key === 'san' ? 0 : 1;
      const parsed = Number(input.value);
      const desiredMax = Math.max(minMax, Number.isFinite(parsed) ? Math.trunc(parsed) : minMax);
      const res = await saveAgentPatchDetailed(({ max: latestMax }) => {
        const autoMax = Number(latestMax[`${key}AutoMax`]) || 0;
        const nextExtra = Math.max(-999, Math.min(9999, desiredMax - autoMax));
        return { [`${key}_max_extra`]: nextExtra };
      }, false);
      if (shouldSyncResourceBar(res)) {
        updateResourceBarDom(key);
        if (key === 'pv') updateDefenseAndReactionsDom();
      }
    });
  });

  // Botão Lápis (✎) <-> Check (✓) para editar atributos no Pentagrama
  let isSavingAttrs = false;
  const commitAttrEdits = async () => {
    if (isSavingAttrs) return;
    isSavingAttrs = true;
    const toggleBtn = root.querySelector('#btn-toggle-attr-edit');
    if (toggleBtn) toggleBtn.disabled = true;

    const editedAttrs = {};
    root.querySelectorAll('[data-edit-attr]').forEach((inp) => {
      editedAttrs[inp.dataset.editAttr] = Math.max(0, Math.min(10, Number(inp.value) || 0));
    });

    try {
      const ok = await saveAgentPatch(
        ({ agente: latestAgente }) => ({
          atributos: {
            ...(latestAgente.atributos || { agi: 1, for: 1, int: 1, pre: 1, vig: 1 }),
            ...editedAttrs,
          },
        }),
        false
      );
      if (ok) {
        isEditingAttrs = false;
        redraw();
      }
    } finally {
      isSavingAttrs = false;
      if (toggleBtn && toggleBtn.isConnected) {
        toggleBtn.disabled = false;
      }
    }
  };

  root.querySelector('#btn-toggle-attr-edit')?.addEventListener('click', async () => {
    if (isEditingAttrs) {
      await commitAttrEdits();
    } else {
      isEditingAttrs = true;
      redraw();
      root.querySelector('[data-edit-attr]')?.focus();
    }
  });

  // Clique no hexágono durante edição foca o input correspondente
  root.querySelectorAll('.pentagram-hex-hit').forEach((hex) => {
    hex.addEventListener('click', (e) => {
      if (!isEditingAttrs) return;
      const inp = hex.querySelector('[data-edit-attr]');
      if (inp && e.target !== inp) {
        inp.focus();
        inp.select();
      }
    });
  });

  // Botão acessível de cada atributo no Pentagrama: rola o atributo via mouse, Enter ou Espaço
  root.querySelectorAll('button[data-roll-attr]').forEach((node) => {
    node.addEventListener('click', () => {
      if (isEditingAttrs) return;
      const { agente } = getLatestState();
      const key = node.dataset.rollAttr;
      const meta = ATRIBUTOS_META.find((a) => a.key === key);
      const val = Number(agente.atributos?.[key] ?? 1);
      rollOrdemTest(`Atributo: ${meta?.nome || key}`, val, 0, { agent: agente });
    });
  });

  // Tecla Enter em qualquer atributo no modo edição salva e sai do modo edição
  root.querySelectorAll('[data-edit-attr]').forEach((inp) => {
    inp.addEventListener('click', (e) => {
      e.stopPropagation();
      inp.select();
    });
    inp.addEventListener('keydown', async (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        await commitAttrEdits();
      } else if (e.key === 'Escape') {
        isEditingAttrs = false;
        redraw();
      }
    });
  });

  // Modal de Cena de Interlúdio / Descanso
  root.querySelector('#btn-interludio-modal')?.addEventListener('click', () => {
    const { agente, max } = getLatestState();
    openInterludioModal(agente, max, saveAgentPatch);
  });

  // Modal de bônus máximos de PV/SAN/PE e deslocamento
  root.querySelector('#btn-bonus-modal')?.addEventListener('click', () => {
    const { agente } = getLatestState();
    openBonusModal(agente, saveAgentPatch);
  });

  // Copiar resumo da ficha para Discord/WhatsApp
  root.querySelector('#btn-copy-summary')?.addEventListener('click', async (e) => {
    const { agente, max, combate } = getLatestState();
    const a = agente.atributos || {};
    const summary = [
      `**${agente.nome}** — ${agente.classe}${agente.trilha ? ` (${agente.trilha})` : ''} | ${agente.origem || 'Sem origem'} | NEX ${agente.nex}%`,
      `AGI ${a.agi ?? 1} · FOR ${a.for ?? 1} · INT ${a.int ?? 1} · PRE ${a.pre ?? 1} · VIG ${a.vig ?? 1}`,
      `PV: ${agente.pv_atual ?? max.pvMax}/${max.pvMax} | SAN: ${agente.san_atual ?? max.sanMax}/${max.sanMax} | PE: ${agente.pe_atual ?? max.peMax}/${max.peMax} (${calcPePorTurno(agente.nex)}/turno)`,
      `Defesa: ${combate.defesa} | Bloqueio: ${combate.bloqueioDisponivel ? combate.bloqueioRD : '—'} | Esquiva: ${combate.esquivaDisponivel ? combate.esquivaTotal : '—'}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(summary);
      const btn = e.currentTarget;
      const orig = btn.textContent;
      btn.textContent = '✓';
      setTimeout(() => { btn.textContent = orig; }, 1500);
    } catch {
      alert(summary);
    }
  });

  // Modal de seleção/recorte de avatar (atualização localizada preserva abas, filtros e foco)
  root.querySelector('#btn-edit-portrait')?.addEventListener('click', () => {
    const { agente } = getLatestState();
    openPortraitPickerModal({
      currentUrl: agente.portrait_url || '',
      agentName: agente.nome,
      isStale,
      onSave: async (portrait_url) => {
        const ok = await saveAgentPatch({ portrait_url }, false);
        if (ok) {
          updatePortraitDom();
        }
        return ok;
      },
    });
  });

  // Exportar JSON da ficha
  root.querySelector('#btn-export-sheet')?.addEventListener('click', async () => {
    const { agente } = getLatestState();
    try {
      const bundle = await repository.exportAgenteBundle(agente.id);
      if (!bundle) return;
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const filename = `kaiser-op-${(agente.nome || 'agente').toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.json`;
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      showNoticeToast('Ficha exportada', `Arquivo ${filename} baixado com sucesso.`);
    } catch (err) {
      showErrorToast(err.message || 'Não foi possível exportar a ficha.', 'Erro ao Exportar');
    }
  });

  // Rolagem de perícias (usa o atributo selecionado na linha)
  root.querySelectorAll('[data-roll-skill]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const { agente, combate, habilidades, itens } = getLatestState();
      const pid = btn.dataset.rollSkill;
      const meta = PERICIAS_LIST.find((p) => p.id === pid);
      if (!meta) return;
      const calc = calcPericiaTotal(agente, pid, combate.carga.sobrecarregado, combate.protecaoPesadaEquipada, habilidades, itens);
      const attrVal = Number(agente.atributos?.[calc.atributo] ?? 1);
      rollOrdemTest(`Perícia: ${meta.nome} (${calc.atributo.toUpperCase()})`, attrVal, calc.total, { agent: agente });
    });
  });

  // Alteração de atributo-base de uma perícia (atualização localizada, calculada dentro da fila)
  root.querySelectorAll('[data-skill-attr]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const pid = sel.dataset.skillAttr;
      const nextAttr = sel.value;
      const res = await saveAgentPatchDetailed(({ agente: latestAgente }) => {
        const pericias = structuredClone(latestAgente.pericias || {});
        pericias[pid] = { ...(pericias[pid] || { treino: 0, outros: 0 }), atributo: nextAttr };
        return { pericias };
      }, false);
      if (res.ok) {
        updateSkillRowDom(pid);
      } else if (shouldRevertLocalized(res)) {
        const meta = PERICIAS_LIST.find((p) => p.id === pid);
        sel.value = getLatestState().agente.pericias?.[pid]?.atributo || meta?.atributo || 'int';
      }
    });
  });

  // Alteração de treino de perícia (atualização localizada, calculada dentro da fila)
  root.querySelectorAll('[data-skill-treino]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const pid = sel.dataset.skillTreino;
      const nextTreino = Number(sel.value) || 0;
      const res = await saveAgentPatchDetailed(({ agente: latestAgente }) => {
        const pericias = structuredClone(latestAgente.pericias || {});
        pericias[pid] = { ...(pericias[pid] || { outros: 0 }), treino: nextTreino };
        return { pericias };
      }, false);
      if (res.ok) {
        updateSkillRowDom(pid);
      } else if (shouldRevertLocalized(res)) {
        sel.value = String(Number(getLatestState().agente.pericias?.[pid]?.treino) || 0);
      }
    });
  });

  // Alteração de "Outros" de perícia (atualização localizada, calculada dentro da fila)
  root.querySelectorAll('[data-skill-outros]').forEach((inp) => {
    inp.addEventListener('change', async () => {
      const pid = inp.dataset.skillOutros;
      const nextOutros = Number(inp.value) || 0;
      const res = await saveAgentPatchDetailed(({ agente: latestAgente }) => {
        const pericias = structuredClone(latestAgente.pericias || {});
        pericias[pid] = { ...(pericias[pid] || { treino: 0 }), outros: nextOutros };
        return { pericias };
      }, false);
      if (res.ok) {
        updateSkillRowDom(pid);
      } else if (shouldRevertLocalized(res)) {
        inp.value = String(Number(getLatestState().agente.pericias?.[pid]?.outros) || 0);
      }
    });
  });

  // Troca de abas (atualiza apenas a área da aba; bloqueia se o flush de alterações pendentes falhar)
  const tabBtns = Array.from(root.querySelectorAll('[data-tab-id]'));
  tabBtns.forEach((btn, idx) => {
    btn.addEventListener('click', async () => {
      if (btn.dataset.tabId === currentActiveTab) return;
      const ok = await flushActiveTab();
      if (!ok) return;
      currentActiveTab = btn.dataset.tabId;
      renderOnlyActiveTab();
    });

    btn.addEventListener('keydown', async (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const nextIdx = e.key === 'ArrowRight'
        ? (idx + 1) % tabBtns.length
        : (idx - 1 + tabBtns.length) % tabBtns.length;
      const nextBtn = tabBtns[nextIdx];
      if (!nextBtn) return;
      const ok = await flushActiveTab();
      if (!ok) return;
      currentActiveTab = nextBtn.dataset.tabId;
      renderOnlyActiveTab();
      nextBtn.focus();
    });
  });

  // FAB Flutuante Mobile (3x3 -> X) + Menu 2x4 (toggle localizado sem reconstruir a ficha)
  root.querySelector('#mobile-fab-toggle')?.addEventListener('click', () => {
    mobileFabOpen = !mobileFabOpen;
    syncMobileFabDom();
  });

  root.querySelector('#mobile-fab-overlay')?.addEventListener('click', () => {
    mobileFabOpen = false;
    syncMobileFabDom();
  });

  root.querySelectorAll('[data-mobile-goto]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const sec = btn.dataset.mobileGoto;
      const isTabSec = TABS.some((t) => t.id === sec);
      const tabChanged = isTabSec && sec !== currentActiveTab;
      const leavesCurrentTab = sec !== currentMobileSection || tabChanged;
      if (leavesCurrentTab) {
        const ok = await flushActiveTab();
        if (!ok) return;
      }
      currentMobileSection = sec;
      if (isTabSec) {
        currentActiveTab = sec;
      }
      mobileFabOpen = false;

      const wrapper = root.querySelector('.sheet-wrapper');
      if (wrapper) wrapper.dataset.mobileSection = currentMobileSection;
      const badge = root.querySelector('.mobile-section-banner .badge');
      if (badge) {
        badge.textContent = MOBILE_SECTIONS.find((s) => s.id === currentMobileSection)?.label || 'Informações';
      }
      root.querySelectorAll('[data-mobile-goto]').forEach((opt) => {
        opt.classList.toggle('active', opt.dataset.mobileGoto === currentMobileSection);
      });
      syncMobileFabDom();
      if (tabChanged) {
        renderOnlyActiveTab();
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
}

function renderActiveTab(container, ctx) {
  if (!container) return;
  destroyActiveTab();
  switch (currentActiveTab) {
    case 'habilidades':
      renderHabilidadesTab(container, ctx);
      break;
    case 'rituais':
      renderRituaisTab(container, ctx);
      break;
    case 'inventario':
      renderInventarioTab(container, ctx);
      break;
    case 'descricao':
      activeTabController = renderDescricaoTab(container, ctx);
      break;
    case 'combate':
    default:
      activeTabController = renderCombateTab(container, ctx);
      break;
  }
}

function openInterludioModal(agente, max, saveAgentPatch) {
  const peTurno = calcPePorTurno(agente.nex);
  const condicoes = [
    { id: 'precaria', nome: 'Precária', fator: 0.5, desc: `Recupera ${Math.max(1, Math.floor(peTurno * 0.5))} PV e PE` },
    { id: 'normal', nome: 'Normal', fator: 1, desc: `Recupera ${peTurno} PV e PE` },
    { id: 'confortavel', nome: 'Confortável', fator: 2, desc: `Recupera ${peTurno * 2} PV e PE` },
    { id: 'luxuosa', nome: 'Luxuosa', fator: 3, desc: `Recupera ${peTurno * 3} PV e PE` },
  ];

  openModal({
    title: 'Cena de Interlúdio — Descanso (v1.3)',
    bodyHtml: `
      <p style="margin:0; font-size:12px; color:var(--color-text-muted)">
        Escolha a condição de descanso para recuperar PV e PE (baseado no seu limite de PE por turno: <strong>${peTurno}</strong>), ou restaure tudo ao máximo.
      </p>
      <div style="display:grid; grid-template-columns:repeat(2, 1fr); gap:10px">
        ${condicoes
          .map(
            (c) => `
          <button type="button" class="btn btn-outline" data-rest-fator="${c.fator}" style="flex-direction:column; padding:12px; height:auto">
            <strong>${c.nome}</strong>
            <span style="font-size:11px; color:var(--color-text-muted); margin-top:4px">${c.desc}</span>
          </button>
        `
          )
          .join('')}
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-outline" data-close-modal>Fechar</button>
      <button type="button" class="btn btn-primary" id="btn-restore-full">Restaurar Tudo ao Máximo</button>
    `,
    onMount: (el) => {
      el.querySelectorAll('[data-rest-fator]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await runWithButtonLock(btn, () =>
            runWithKeyLock('sheet:interludio', async () => {
              const fator = Number(btn.dataset.restFator);
              const ganho = Math.max(1, Math.floor(peTurno * fator));
              const ok = await saveAgentPatch(({ agente: latestAgente, max: latestMax }) => ({
                pv_atual: Math.min(latestMax.pvMax, Number(latestAgente.pv_atual ?? latestMax.pvMax) + ganho),
                pe_atual: Math.min(latestMax.peMax, Number(latestAgente.pe_atual ?? latestMax.peMax) + ganho),
              }));
              if (ok) closeModal();
            })
          );
        });
      });

      const restoreBtn = el.querySelector('#btn-restore-full');
      restoreBtn.addEventListener('click', async () => {
        await runWithButtonLock(restoreBtn, () =>
          runWithKeyLock('sheet:interludio', async () => {
            const ok = await saveAgentPatch({
              pv_atual: max.pvMax,
              san_atual: max.sanMax,
              pe_atual: max.peMax,
            });
            if (ok) closeModal();
          })
        );
      });
    },
  });
}

function openBonusModal(agente, saveAgentPatch) {
  openModal({
    title: 'Ajustes de Status Máximos & Deslocamento',
    bodyHtml: `
      <p style="margin:0; font-size:12px; color:var(--color-text-muted)">
        Use estes campos para poderes como <em>Sangue de Ferro</em>, <em>Potencial Aprimorado</em> ou itens que alteram PV/SAN/PE máximos e deslocamento.
      </p>
      <form id="bonus-form" class="form-grid">
        <div class="form-group">
          <label class="form-label">Bônus PV Máximo</label>
          <input name="pv_max_extra" type="number" value="${Number(agente.pv_max_extra) || 0}" />
        </div>
        <div class="form-group">
          <label class="form-label">Bônus SAN Máxima</label>
          <input name="san_max_extra" type="number" value="${Number(agente.san_max_extra) || 0}" />
        </div>
        <div class="form-group">
          <label class="form-label">Bônus PE Máximo</label>
          <input name="pe_max_extra" type="number" value="${Number(agente.pe_max_extra) || 0}" />
        </div>
        <div class="form-group">
          <label class="form-label">Deslocamento Base (metros)</label>
          <input name="deslocamento_m" type="number" step="1.5" min="1.5" value="${Number(agente.deslocamento_m) || 9}" />
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-outline" data-close-modal>Cancelar</button>
      <button type="submit" form="bonus-form" class="btn btn-primary">Aplicar</button>
    `,
    onMount: (el) => {
      const form = el.querySelector('#bonus-form');
      const submitBtn = el.querySelector('button[type="submit"][form="bonus-form"]');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        await runWithButtonLock(submitBtn, async () => {
          const fd = new FormData(form);
          const ok = await saveAgentPatch({
            pv_max_extra: Number(fd.get('pv_max_extra') || 0),
            san_max_extra: Number(fd.get('san_max_extra') || 0),
            pe_max_extra: Number(fd.get('pe_max_extra') || 0),
            deslocamento_m: Number(fd.get('deslocamento_m') || 9),
          });
          if (ok) closeModal();
        });
      });
    },
  });
}
