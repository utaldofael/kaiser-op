/**
 * Aba 5 — DESCRIÇÃO (Anotações, Aparência, Personalidade, Histórico, Objetivo)
 */

import { escapeHtml } from '../utils/modal.js';

const FIELDS = [
  { key: 'anotacoes', label: 'Anotações', placeholder: 'Anotações pessoais do agente, pistas da missão...' },
  { key: 'aparencia', label: 'Aparência', placeholder: 'Nome completo, gênero, idade, descrição física...' },
  { key: 'personalidade', label: 'Personalidade', placeholder: 'Traços marcantes, opiniões, ideais...' },
  { key: 'historico', label: 'Histórico', placeholder: 'Infância, relação com a família, contato com o Paranormal...' },
  { key: 'objetivo', label: 'Objetivo', placeholder: 'Por que faz parte da Ordem? Por que luta contra o Outro Lado?' },
];

export function renderDescricaoTab(container, ctx) {
  const { agente, saveAgentPatch } = ctx;
  const initialDesc = agente.descricao || {};

  const buildSnapshot = (source) => {
    const snap = {};
    for (const f of FIELDS) {
      snap[f.key] = String(source?.[f.key] ?? '');
    }
    return snap;
  };

  let lastSaved = buildSnapshot(initialDesc);
  let draft = { ...lastSaved };
  let timer = null;
  let inFlight = null;
  let activeSnapshot = null;
  let dirtyDuringFlight = false;

  const hasPendingChanges = () => FIELDS.some((f) => draft[f.key] !== lastSaved[f.key]);
  const draftDiffersFrom = (snap) => Boolean(snap) && FIELDS.some((f) => draft[f.key] !== snap[f.key]);

  container.innerHTML = `
    <div style="display:flex; flex-direction:column; gap:14px">
      ${FIELDS.map(
        (f) => `
        <div class="form-group">
          <label class="form-label" for="desc-${f.key}">${f.label}</label>
          <textarea
            id="desc-${f.key}"
            data-desc-key="${f.key}"
            placeholder="${escapeHtml(f.placeholder)}"
          >${escapeHtml(draft[f.key])}</textarea>
        </div>
      `
      ).join('')}
    </div>
  `;

  const flush = async () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }

    if (!hasPendingChanges()) {
      return true;
    }

    if (inFlight) {
      if (draftDiffersFrom(activeSnapshot)) {
        dirtyDuringFlight = true;
      }
      return inFlight;
    }

    const snapshot = { ...draft };
    activeSnapshot = snapshot;

    inFlight = (async () => {
      const ok = await saveAgentPatch({ descricao: snapshot }, false);
      if (ok) {
        agente.descricao = { ...(agente.descricao || {}), ...snapshot };
        lastSaved = { ...snapshot };
      }
      return ok;
    })();

    try {
      return await inFlight;
    } finally {
      const shouldFollowUp = dirtyDuringFlight && draftDiffersFrom(snapshot);
      inFlight = null;
      activeSnapshot = null;
      dirtyDuringFlight = false;
      if (shouldFollowUp) {
        void flush();
      }
    }
  };

  const scheduleSave = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, 350);
  };

  container.querySelectorAll('[data-desc-key]').forEach((ta) => {
    ta.addEventListener('input', () => {
      draft[ta.dataset.descKey] = ta.value;
      if (inFlight && draftDiffersFrom(activeSnapshot)) {
        dirtyDuringFlight = true;
      }
      scheduleSave();
    });

    ta.addEventListener('blur', () => {
      if (hasPendingChanges()) {
        void flush();
      }
    });
  });

  const onPageHide = () => {
    if (hasPendingChanges()) {
      void flush();
    }
  };

  window.addEventListener('pagehide', onPageHide);

  const destroy = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    window.removeEventListener('pagehide', onPageHide);
  };

  const getUnsavedDraft = () => (
    hasPendingChanges()
      ? { agenteId: agente?.id || null, descricao: { ...draft } }
      : null
  );

  return { flush, destroy, getUnsavedDraft };
}
