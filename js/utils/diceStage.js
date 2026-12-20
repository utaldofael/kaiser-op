/**
 * Experiência visual 3D centralizada para rolagens de dados (#dice-overlay).
 * - Renderização física 3D em Canvas 2D nativo via `dice3dRenderer.js` (zero bibliotecas).
 * - Suporta d4, d6, d8, d10, d12, d20 e d100 com geometria poliédrica real.
 * - Agrupa rolagens síncronas consecutivas (ex.: Ataque + Dano / Crítico) em um único overlay.
 * - Acessível: role="dialog", aria-modal="true", focus trap, Escape para pular/fechar,
 *   restauração de foco e suporte a prefers-reduced-motion.
 */

import { classifyRollEntry } from './diceCinematics.js';
import { getActiveAnimationCount, mountDiceCanvasScene } from './dice3dRenderer.js';
import {
  playCritical,
  playDiceRoll,
  playFumble,
  playResult,
  stopAllDiceSounds,
} from './diceAudio.js';
import { ELEMENT_LABELS, detectElementKey, mountElementVfxLayer } from './diceElementVfx.js';
import {
  canCopyImageToClipboard,
  copyRollCardToClipboard,
  exportRollCardPng,
} from './diceShareCard.js';
import { showNoticeToast } from './image.js';
import { escapeHtml, showErrorToast } from './modal.js';

const MAX_VISIBLE_DICE_PER_ENTRY = 16;
const STAGE_PAUSE_MS = 420;

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

let overlayEl = null;
let previousFocusedEl = null;
let keyHandler = null;
let currentState = 'closed'; // 'closed' | 'rolling' | 'revealed'
let currentEntries = [];
let sameTickBatchOpen = false;
let activeScenes = [];
let activeVfxLayers = [];
let mountedSceneByIdx = new Map();
let pendingStageTimers = [];
let activeRollAgent = { nome: 'Agente', jogador: '', portrait_url: '' };

/**
 * Registra o agente atualmente aberto na ficha para aparecer no cabeçalho do PNG de recordação.
 */
export function setActiveRollAgent(agente) {
  if (!agente || typeof agente !== 'object') {
    activeRollAgent = { nome: '', jogador: '', portrait_url: '' };
    return;
  }
  activeRollAgent = {
    nome: String(agente.nome || agente.personagem || '').trim(),
    jogador: String(agente.jogador || '').trim(),
    portrait_url: String(
      agente.portrait_url || agente.portrait || agente.avatar || agente.foto || ''
    ).trim(),
  };
}

function resolveCurrentRollAgent() {
  const nomeInput = document.getElementById('sheet-field-nome');
  const jogadorInput = document.getElementById('sheet-field-jogador');
  const portraitImg = document.querySelector('#btn-edit-portrait img');

  const domNome = nomeInput ? String(nomeInput.value || '').trim() : '';
  const domJogador = jogadorInput ? String(jogadorInput.value || '').trim() : '';
  const domPortrait = portraitImg ? String(portraitImg.getAttribute('src') || '').trim() : '';

  return {
    nome: domNome || activeRollAgent.nome || 'Agente',
    jogador: domJogador || activeRollAgent.jogador || '',
    portrait_url: domPortrait || activeRollAgent.portrait_url || '',
  };
}

function clearStageTimers() {
  for (const id of pendingStageTimers) {
    clearTimeout(id);
  }
  pendingStageTimers = [];
}

function scheduleStageTimer(fn, ms) {
  const id = setTimeout(() => {
    pendingStageTimers = pendingStageTimers.filter((t) => t !== id);
    fn();
  }, ms);
  pendingStageTimers.push(id);
  return id;
}

function prefersReducedMotion() {
  try {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function getOverlay() {
  if (overlayEl && overlayEl.isConnected) return overlayEl;
  let el = document.getElementById('dice-overlay');
  if (!el) {
    el = document.createElement('div');
    el.id = 'dice-overlay';
    el.className = 'dice-overlay hidden';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  overlayEl = el;
  return el;
}

function getFocusable(container) {
  if (!container) return [];
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.classList.contains('hidden') && !el.closest('.hidden')
  );
}

function destroyActiveScenes() {
  clearStageTimers();
  stopAllDiceSounds();
  for (const scene of activeScenes) {
    try {
      scene.destroy();
    } catch {
      // Ignora erro ao encerrar cena
    }
  }
  activeScenes = [];
  for (const vfx of activeVfxLayers) {
    try {
      vfx.destroy();
    } catch {
      // Ignora erro ao encerrar VFX
    }
  }
  activeVfxLayers = [];
  mountedSceneByIdx.clear();
}

function getDieShapeKind(sides) {
  const s = Number(sides) || 20;
  if (s === 6) return 'd6';
  if (s === 4) return 'd4';
  if (s === 8) return 'd8';
  if (s === 10) return 'd10';
  if (s === 12) return 'd12';
  if (s === 100) return 'd100';
  return 'd20';
}

function renderDieChipHtml(die) {
  const kind = getDieShapeKind(die.sides);
  const stateCls = [
    die.kept === true ? 'is-chosen' : die.kept === false ? 'is-discarded' : '',
    die.exploded ? 'is-exploded' : '',
    die.isExtra ? 'is-explosion-extra' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const finalVal = escapeHtml(String(die.value));
  const starHtml = die.exploded ? ' <span class="die-explode-star" title="Explodiu (+1d6)">★</span>' : '';

  return `
    <span
      class="die-unit die-chip die-kind-${kind} ${stateCls}"
      data-die-sides="${die.sides}"
      data-die-value="${finalVal}"
      data-die-kept="${die.kept === true ? 'true' : die.kept === false ? 'false' : 'neutral'}"
      ${die.isExtra ? 'title="Dado adicional de explosão (Motosserra)"' : ''}
    >
      <span class="die-type-tag">${die.isExtra ? '+d' : 'd'}${die.sides}</span>
      <strong class="die-val-num">${finalVal}${starHtml}</strong>
    </span>
  `;
}

function getBadgeHtml(entry) {
  const meta = classifyRollEntry(entry);
  if (!meta.badgeText) return '';
  return `<span class="badge ${meta.badgeClass}" data-roll-classification="${meta.classificationAttr}">${escapeHtml(meta.badgeText)}</span>`;
}

function getDtBadgeHtml(entry) {
  const dtVal = entry?.dt ?? entry?.difficulty ?? null;
  if (dtVal === null || dtVal === undefined || dtVal === '') return '';
  return `<span class="dice-dt-pill" data-roll-dt>DT ${escapeHtml(String(dtVal))}</span>`;
}

function resolveOverlayTheme(entries) {
  const themes = entries.map((e) => classifyRollEntry(e).theme);
  if (themes.includes('gold')) return 'gold';
  if (themes.includes('crimson')) return 'crimson';
  return 'default';
}

function renderEntryHtml(entry, entryIdx) {
  const dice = Array.isArray(entry.dice) ? entry.dice : [];
  const visibleDice = dice.slice(0, MAX_VISIBLE_DICE_PER_ENTRY);
  const hiddenCount = Math.max(0, dice.length - visibleDice.length);
  const compactCls = visibleDice.length > 6 ? 'is-compact' : '';
  const meta = classifyRollEntry(entry);
  const badgeHtml = getBadgeHtml(entry);
  const dtHtml = getDtBadgeHtml(entry);
  const isStagedPending = currentState === 'rolling' && currentEntries.length > 1 && entryIdx > 0;
  const entryState = currentState === 'revealed' ? 'revealed' : isStagedPending ? 'pending' : 'rolling';
  const activeEntryTheme = entryState === 'revealed' ? meta.theme : 'default';
  const elementKey = detectElementKey(entry.element, entry.label);
  const elemBadgeHtml = elementKey
    ? `<span class="dice-elem-pill elem-${elementKey}">${escapeHtml(ELEMENT_LABELS[elementKey] || elementKey)}</span>`
    : '';
  const explosionBadgeHtml =
    Number(entry.explosionCount) > 0
      ? `<span class="badge badge-accent dice-explode-badge" title="Dados extras gerados por 6 no d6">★ Explosão +${entry.explosionCount}d6</span>`
      : '';

  return `
    <section
      class="dice-entry ${isStagedPending ? 'is-pending-stage' : ''}"
      data-dice-entry="${entryIdx}"
      data-entry-state="${entryState}"
      data-roll-kind="${meta.kind}"
      data-roll-theme="${meta.theme}"
      data-active-theme="${activeEntryTheme}"
      ${elementKey ? `data-roll-element="${elementKey}"` : ''}
    >
      <div class="dice-entry-head">
        <div class="dice-entry-heading-group">
          <span class="dice-entry-category">${escapeHtml(meta.categoryLabel)}</span>
          <span class="dice-entry-label">${escapeHtml(entry.label || 'Rolagem')}</span>
        </div>
        <div class="dice-entry-meta-badges">
          ${explosionBadgeHtml}
          ${elemBadgeHtml}
          ${dtHtml}
          <span class="dice-entry-badge">${badgeHtml}</span>
        </div>
      </div>

      ${
        visibleDice.length
          ? `<div class="dice-stage ${compactCls}" data-dice-stage>
              <canvas class="dice-3d-canvas" data-dice-canvas="${entryIdx}" aria-hidden="true"></canvas>
              ${hiddenCount > 0 ? `<span class="dice-overflow-pill">+${hiddenCount} dados</span>` : ''}
            </div>
            <div class="dice-chips-row" aria-label="Valores individuais dos dados">
              ${visibleDice.map(renderDieChipHtml).join('')}
            </div>`
          : ''
      }

      <div class="dice-result-block">
        <div class="dice-result-rolling-hint" aria-hidden="true">
          <span class="dice-ritual-dot" aria-hidden="true"></span>
          Invocando resultado...
        </div>
        <div class="dice-result-final">
          <span class="dice-result-total ${meta.isSpecial ? `is-special-total is-theme-${meta.theme}` : ''}" data-roll-total>${escapeHtml(String(entry.total))}</span>
          <span class="dice-result-detail" data-roll-detail>${escapeHtml(entry.detail || '')}</span>
          ${
            meta.inscription
              ? `<span class="dice-special-inscription is-theme-${meta.theme}" data-roll-inscription>${escapeHtml(meta.inscription)}</span>`
              : ''
          }
        </div>
      </div>
    </section>
  `;
}

function buildAnnouncementText(entries) {
  return entries
    .map((e) => {
      const nat = e.natural === 20 ? ' Crítico 20.' : e.natural === 1 ? ' Desastre 1.' : '';
      return `${e.label}: resultado ${e.total}.${nat} ${e.detail || ''}`.trim();
    })
    .join(' ');
}

function mountSingleEntryScene(entryIdx, { immediate = false, onSettled = null } = {}) {
  if (mountedSceneByIdx.has(entryIdx)) {
    if (immediate) {
      try {
        mountedSceneByIdx.get(entryIdx).skipToFinal();
      } catch {
        // Ignora
      }
    }
    return;
  }

  const root = getOverlay();
  const canvas = root.querySelector(`canvas[data-dice-canvas="${entryIdx}"]`);
  const entry = currentEntries[entryIdx];
  const dice = Array.isArray(entry?.dice) ? entry.dice.slice(0, MAX_VISIBLE_DICE_PER_ENTRY) : [];

  if (!canvas || !dice.length) {
    if (typeof onSettled === 'function') onSettled();
    return;
  }

  const isDamageOrRitual =
    entry.type === 'formula' || /dano|cr[ií]tico|ritual/i.test(entry.label || '');
  const accentMode = isDamageOrRitual ? 'crimson' : 'obsidian';
  const meta = classifyRollEntry(entry);
  const elementKey = detectElementKey(entry.element, entry.label);
  const durationScale = meta.isSpecial ? 1.0 : 0.88;

  if (elementKey) {
    const entryEl = root.querySelector(`.dice-entry[data-dice-entry="${entryIdx}"]`);
    if (entryEl) {
      const vfx = mountElementVfxLayer(entryEl, elementKey, {
        reducedMotion: immediate || prefersReducedMotion(),
      });
      activeVfxLayers.push(vfx);
    }
  }

  if (!immediate) {
    playDiceRoll({ diceCount: dice.length, durationMs: Math.round(1150 * durationScale) });
  }

  const scene = mountDiceCanvasScene(canvas, dice, {
    immediate,
    accentMode,
    theme: meta.theme,
    element: elementKey,
    durationScale,
    onAllSettled: () => {
      if (typeof onSettled === 'function') onSettled();
    },
  });
  activeScenes.push(scene);
  mountedSceneByIdx.set(entryIdx, scene);
}

function playEntryRevealSound(entry) {
  if (!entry) return;
  const meta = classifyRollEntry(entry);
  if (meta.theme === 'gold') {
    playCritical();
  } else if (meta.theme === 'crimson') {
    playFumble();
  } else {
    const elementKey = detectElementKey(entry.element, entry.label);
    playResult({ element: elementKey });
  }
}

function revealSingleEntryDom(entryIdx) {
  const root = getOverlay();
  const entryEl = root.querySelector(`.dice-entry[data-dice-entry="${entryIdx}"]`);
  if (!entryEl) return;
  entryEl.classList.remove('is-pending-stage');
  entryEl.dataset.entryState = 'revealed';
  entryEl.dataset.activeTheme = entryEl.dataset.rollTheme || 'default';

  playEntryRevealSound(currentEntries[entryIdx]);

  // Se a primeira etapa revelou um Crítico ou Desastre, atualiza o clima visual do painel
  const panel = root.querySelector('.dice-modal-panel');
  if (panel && entryEl.dataset.activeTheme !== 'default') {
    panel.dataset.overlayTheme = entryEl.dataset.activeTheme;
  }

  if (entryIdx > 0) {
    try {
      entryEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch {
      // Ignora
    }
  }
}

function mountAllCanvasScenes(immediate) {
  destroyActiveScenes();
  const root = getOverlay();
  if (!currentEntries.length) {
    if (!immediate) revealDiceOverlay();
    return;
  }

  // Modo imediato (prefers-reduced-motion ou sem dados): monta tudo de uma vez
  if (immediate) {
    currentEntries.forEach((_, idx) => {
      mountSingleEntryScene(idx, { immediate: true });
    });
    return;
  }

  // Modo sequencial (ex.: Fase 1 Ataque -> pausa dramática -> Fase 2 Dano)
  const runStage = (idx) => {
    if (currentState !== 'rolling') return;
    const entryEl = root.querySelector(`.dice-entry[data-dice-entry="${idx}"]`);
    if (entryEl) {
      if (idx > 0) {
        entryEl.classList.remove('is-pending-stage');
        entryEl.classList.add('is-entering-stage');
        entryEl.dataset.entryState = 'rolling';
        try {
          entryEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        } catch {
          // Ignora em ambientes sem scrollIntoView
        }
      } else {
        entryEl.dataset.entryState = 'rolling';
      }
    }

    mountSingleEntryScene(idx, {
      immediate: false,
      onSettled: () => {
        if (currentState !== 'rolling') return;
        revealSingleEntryDom(idx);

        if (idx + 1 < currentEntries.length) {
          scheduleStageTimer(() => {
            if (currentState !== 'rolling') return;
            runStage(idx + 1);
          }, STAGE_PAUSE_MS);
        } else {
          revealDiceOverlay({ skipEffects: false });
        }
      },
    });
  };

  runStage(0);
}

function extractDamageTag(entry) {
  if (entry.element) return String(entry.element).trim();
  const lbl = String(entry.label || '');
  const bracket = lbl.match(/\[([^\]]+)\]/);
  if (bracket) return bracket[1].trim();
  const paren = lbl.match(/Dano Extra \(([^)]+)\)/i);
  if (paren) return paren[1].split('·')[0].trim();
  return 'Principal';
}

function renderDamageSummaryHtml(entries) {
  const dmgEntries = entries.filter(
    (e) => e.type === 'formula' && typeof e.total === 'number' && Number.isFinite(e.total)
  );
  if (dmgEntries.length < 2) return '';

  const grandTotal = dmgEntries.reduce((sum, e) => sum + e.total, 0);
  const breakdown = dmgEntries
    .map((e) => `${e.total} (${extractDamageTag(e)})`)
    .join(' + ');

  return `
    <div class="dice-damage-summary ${currentState === 'rolling' ? 'hidden' : ''}" data-damage-summary>
      <div class="dice-damage-summary-left">
        <span class="dice-damage-summary-kicker">Dano Total (Soma Geral)</span>
        <span class="dice-damage-summary-breakdown">${escapeHtml(breakdown)}</span>
      </div>
      <strong class="dice-damage-summary-total" data-damage-grand-total>${grandTotal}</strong>
    </div>
  `;
}

function renderParanormalOutcomeHtml(entries) {
  const entry = entries.find((e) => e?.paranormalOutcome);
  if (!entry) return '';
  const out = entry.paranormalOutcome;
  const hiddenCls = currentState === 'rolling' ? 'hidden' : '';

  if (out.passed) {
    return `
      <div class="dice-paranormal-card is-passed ${hiddenCls}" data-paranormal-card>
        <div class="dice-paranormal-head">
          <span class="dice-paranormal-badge is-passed">RESISTIU</span>
          <span class="dice-paranormal-vs">Ocultismo <strong>${out.total}</strong> vs DT <strong>${out.dt}</strong></span>
        </div>
        <p class="dice-paranormal-msg">Você suportou o Custo do Paranormal sem perder Sanidade.</p>
      </div>
    `;
  }

  const severeNote = out.isSevere
    ? ` <strong class="dice-paranormal-severe">Falha por 5+: perde ${out.costPe} SAN permanente (-1 SAN máx.)!</strong>`
    : '';

  return `
    <div class="dice-paranormal-card is-failed ${hiddenCls}" data-paranormal-card>
      <div class="dice-paranormal-head">
        <span class="dice-paranormal-badge is-failed">FALHOU</span>
        <span class="dice-paranormal-vs">Ocultismo <strong>${out.total}</strong> vs DT <strong>${out.dt}</strong></span>
      </div>
      <div class="dice-paranormal-body-row">
        <p class="dice-paranormal-msg">Perde <strong>${out.costPe} SAN</strong>.${severeNote}</p>
        ${
          out.onApplySan
            ? `<button type="button" class="btn btn-outline btn-sm dice-paranormal-apply-btn" data-apply-paranormal-san>
                Aplicar -${out.costPe} SAN${out.isSevere ? ' (-1 máx)' : ''}
              </button>`
            : ''
        }
      </div>
    </div>
  `;
}

function renderOverlayDom() {
  const root = getOverlay();
  const isCombined = currentEntries.length > 1;
  const primaryMeta = classifyRollEntry(currentEntries[0]);
  // Durante a rolagem, o tema visual é SEMPRE 'default' (sem contaminação nem spoiler)
  const resolvedTheme = resolveOverlayTheme(currentEntries);
  const activeOverlayTheme = currentState === 'revealed' ? resolvedTheme : 'default';
  const kickerText = isCombined ? 'Sequência de Combate' : primaryMeta.categoryLabel;
  const headingText = isCombined
    ? 'Resultado do Ataque e Dano'
    : currentEntries[0]?.label || 'Rolagem de Dados';

  root.innerHTML = `
    <div
      class="dice-modal-panel ${currentState === 'rolling' ? 'is-rolling' : 'is-revealed'} ${isCombined ? 'is-combined' : ''}"
      data-overlay-theme="${activeOverlayTheme}"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dice-overlay-title"
      tabindex="-1"
    >
      <span class="dice-corner dice-corner-tl" aria-hidden="true"></span>
      <span class="dice-corner dice-corner-tr" aria-hidden="true"></span>
      <span class="dice-corner dice-corner-bl" aria-hidden="true"></span>
      <span class="dice-corner dice-corner-br" aria-hidden="true"></span>

      <div class="dice-modal-header">
        <div class="dice-modal-header-text">
          <span class="dice-modal-kicker">${escapeHtml(kickerText)}</span>
          <h2 class="dice-modal-title" id="dice-overlay-title">${escapeHtml(headingText)}</h2>
        </div>
        <button type="button" class="btn-icon dice-close-icon" data-dice-close aria-label="Fechar rolagem">✕</button>
      </div>

      <div class="dice-modal-body" data-dice-skip-area>
        ${currentEntries.map((e, idx) => renderEntryHtml(e, idx)).join('')}
        ${renderDamageSummaryHtml(currentEntries)}
        ${renderParanormalOutcomeHtml(currentEntries)}
      </div>

      <div class="dice-modal-footer">
        <button
          type="button"
          class="btn btn-outline btn-sm ${currentState === 'rolling' ? '' : 'hidden'}"
          data-dice-skip
        >Pular animação</button>
        ${
          canCopyImageToClipboard()
            ? `<button
                type="button"
                class="btn btn-outline btn-sm"
                data-dice-copy-img
                title="Copiar imagem da rolagem para colar no Discord/WhatsApp"
                ${currentState === 'rolling' ? 'disabled' : ''}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                Copiar
              </button>`
            : ''
        }
        <button
          type="button"
          class="btn btn-outline btn-sm"
          data-dice-save-img
          title="Baixar imagem PNG de recordação desta rolagem"
          ${currentState === 'rolling' ? 'disabled' : ''}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
          Salvar imagem
        </button>
        <button
          type="button"
          class="btn btn-primary btn-sm"
          data-dice-close
        >Fechar</button>
      </div>

      <div class="sr-only" role="status" aria-live="polite" data-dice-live></div>
    </div>
  `;

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const panel = root.querySelector('.dice-modal-panel');

  const applySanBtn = root.querySelector('[data-apply-paranormal-san]');
  if (applySanBtn) {
    applySanBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const entry = currentEntries.find((en) => en?.paranormalOutcome?.onApplySan);
      if (!entry || applySanBtn.disabled) return;
      const out = entry.paranormalOutcome;
      applySanBtn.disabled = true;
      try {
        await out.onApplySan(out.costPe, out.isSevere);
        applySanBtn.textContent = 'Sanidade aplicada ✓';
        applySanBtn.classList.add('is-applied');
      } catch {
        applySanBtn.disabled = false;
      }
    });
  }

  root.querySelectorAll('[data-dice-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (currentState === 'rolling') {
        revealDiceOverlay();
      } else {
        closeDiceOverlay();
      }
    });
  });

  root.querySelector('[data-dice-skip]')?.addEventListener('click', () => {
    revealDiceOverlay();
  });

  const saveImgBtn = root.querySelector('[data-dice-save-img]');
  saveImgBtn?.addEventListener('click', async () => {
    if (currentState !== 'revealed') return;
    saveImgBtn.disabled = true;
    try {
      const filename = await exportRollCardPng(root, currentEntries, resolveCurrentRollAgent());
      showNoticeToast('Imagem salva', `Recordação baixada como ${filename}.`);
    } catch (err) {
      showErrorToast(err?.message || 'Não foi possível exportar a imagem da rolagem.', 'Erro ao Exportar');
    } finally {
      if (saveImgBtn.isConnected) saveImgBtn.disabled = false;
    }
  });

  const copyImgBtn = root.querySelector('[data-dice-copy-img]');
  copyImgBtn?.addEventListener('click', async () => {
    if (currentState !== 'revealed') return;
    copyImgBtn.disabled = true;
    try {
      await copyRollCardToClipboard(root, currentEntries, resolveCurrentRollAgent());
      showNoticeToast('Imagem copiada', 'Cole direto no Discord ou WhatsApp com Ctrl + V.');
    } catch (err) {
      showErrorToast(err?.message || 'Não foi possível copiar a imagem.', 'Erro ao Copiar');
    } finally {
      if (copyImgBtn.isConnected) copyImgBtn.disabled = false;
    }
  });

  root.querySelector('[data-dice-skip-area]')?.addEventListener('click', () => {
    if (currentState === 'rolling') {
      revealDiceOverlay();
    }
  });

  root.onclick = (e) => {
    if (e.target === root) {
      if (currentState === 'rolling') {
        revealDiceOverlay();
      } else {
        closeDiceOverlay();
      }
    }
  };

  if (currentState === 'revealed') {
    const live = root.querySelector('[data-dice-live]');
    if (live) live.textContent = buildAnnouncementText(currentEntries);
  }

  // Foco acessível dentro do overlay
  if (panel && !panel.contains(document.activeElement)) {
    const target =
      root.querySelector('[data-dice-skip]:not(.hidden)') ||
      root.querySelector('.dice-modal-footer [data-dice-close]') ||
      panel;
    try {
      target.focus();
    } catch {
      // Ignora em ambientes sem foco
    }
  }
}

function bindOverlayKeyboard() {
  if (keyHandler) {
    document.removeEventListener('keydown', keyHandler, true);
    keyHandler = null;
  }

  keyHandler = (e) => {
    if (currentState === 'closed') return;
    const root = getOverlay();
    const panel = root.querySelector('.dice-modal-panel');
    if (!panel) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (currentState === 'rolling') {
        revealDiceOverlay();
      } else {
        closeDiceOverlay();
      }
      return;
    }

    if (e.key === 'Tab') {
      const focusables = getFocusable(panel);
      if (!focusables.length) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !panel.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !panel.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  document.addEventListener('keydown', keyHandler, true);
}

/**
 * Revela imediatamente o resultado final (usado ao término da animação ou ao pular).
 */
export function revealDiceOverlay({ skipEffects = true } = {}) {
  if (currentState === 'closed') return;
  clearStageTimers();
  currentState = 'revealed';

  const root = getOverlay();
  const panel = root.querySelector('.dice-modal-panel');
  if (panel) {
    panel.classList.remove('is-rolling');
    panel.classList.add('is-revealed');
    // Transição de tema ocorre EXCLUSIVAMENTE após a conclusão da rolagem
    panel.dataset.overlayTheme = resolveOverlayTheme(currentEntries);
    panel.querySelectorAll('.dice-entry').forEach((entryEl) => {
      entryEl.classList.remove('is-pending-stage');
      entryEl.dataset.entryState = 'revealed';
      entryEl.dataset.activeTheme = entryEl.dataset.rollTheme || 'default';
    });
  }

  // Garante que qualquer cena pendente (ex.: Fase 2 pulada antes de iniciar) seja montada no frame final
  currentEntries.forEach((_, idx) => {
    if (!mountedSceneByIdx.has(idx)) {
      mountSingleEntryScene(idx, { immediate: true });
    }
  });

  if (skipEffects) {
    stopAllDiceSounds();
    for (const scene of activeScenes) {
      try {
        scene.skipToFinal();
      } catch {
        // Ignora
      }
    }
    if (currentEntries.length) {
      playEntryRevealSound(currentEntries[0]);
    }
  }

  const skipBtn = root.querySelector('[data-dice-skip]');
  if (skipBtn) skipBtn.classList.add('hidden');

  const saveImgBtn = root.querySelector('[data-dice-save-img]');
  if (saveImgBtn) saveImgBtn.disabled = false;
  const copyImgBtn = root.querySelector('[data-dice-copy-img]');
  if (copyImgBtn) copyImgBtn.disabled = false;

  const summaryEl = root.querySelector('[data-damage-summary]');
  if (summaryEl) {
    summaryEl.classList.remove('hidden');
    try {
      summaryEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch {
      // Ignora
    }
  }

  const paraEl = root.querySelector('[data-paranormal-card]');
  if (paraEl) {
    paraEl.classList.remove('hidden');
    paraEl.classList.add('is-entering');
    try {
      paraEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch {
      // Ignora
    }
  }

  const live = root.querySelector('[data-dice-live]');
  if (live) live.textContent = buildAnnouncementText(currentEntries);

  if (panel && (!panel.contains(document.activeElement) || document.activeElement === skipBtn)) {
    const closeBtn = root.querySelector('.dice-modal-footer [data-dice-close]');
    try {
      closeBtn?.focus();
    } catch {
      // Ignora
    }
  }
}

/**
 * Fecha o overlay 3D de dados, encerra loops de animação e restaura o foco.
 */
export function closeDiceOverlay() {
  destroyActiveScenes();
  currentState = 'closed';
  currentEntries = [];
  sameTickBatchOpen = false;

  if (keyHandler) {
    document.removeEventListener('keydown', keyHandler, true);
    keyHandler = null;
  }

  const root = getOverlay();
  root.classList.add('hidden');
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = '';

  const returnTarget = previousFocusedEl;
  previousFocusedEl = null;
  if (returnTarget && returnTarget.isConnected && !returnTarget.disabled && typeof returnTarget.focus === 'function') {
    try {
      returnTarget.focus();
    } catch {
      // Ignora
    }
  }
}

/**
 * Retorna o estado atual do overlay e a contagem de loops ativos (útil para testes).
 */
export function getDiceOverlayState() {
  const root = overlayEl && overlayEl.isConnected ? overlayEl : null;
  const panel = root?.querySelector('.dice-modal-panel');
  return {
    state: currentState,
    activeTheme: panel?.dataset?.overlayTheme || 'default',
    entries: currentEntries,
    activeAnimations: getActiveAnimationCount(),
    scenes: activeScenes,
  };
}

/**
 * Apresenta uma rolagem de dados no overlay 3D centralizado.
 * Rolagens disparadas no mesmo tick (ex.: Ataque + Dano) são agrupadas
 * automaticamente na mesma apresentação sem sobrescrever a primeira.
 */
export function presentDiceRoll(entry) {
  if (entry?.agent) {
    setActiveRollAgent(entry.agent);
  }
  const root = getOverlay();
  const isAlreadyOpen = currentState !== 'closed' && !root.classList.contains('hidden');
  const shouldBatch = isAlreadyOpen && sameTickBatchOpen;

  if (!isAlreadyOpen) {
    previousFocusedEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }

  if (shouldBatch) {
    currentEntries = [...currentEntries, entry];
  } else {
    currentEntries = [entry];
  }

  if (!sameTickBatchOpen) {
    sameTickBatchOpen = true;
    queueMicrotask(() => {
      sameTickBatchOpen = false;
    });
  }

  const hasDice = currentEntries.some((e) => Array.isArray(e.dice) && e.dice.length > 0);
  const immediate = prefersReducedMotion() || !hasDice;

  destroyActiveScenes();
  currentState = immediate ? 'revealed' : 'rolling';
  renderOverlayDom();
  bindOverlayKeyboard();
  mountAllCanvasScenes(immediate);
}
