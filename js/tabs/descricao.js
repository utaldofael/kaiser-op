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
  const desc = agente.descricao || {};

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
          >${escapeHtml(desc[f.key] || '')}</textarea>
        </div>
      `
      ).join('')}
    </div>
  `;

  let timer = null;
  container.querySelectorAll('[data-desc-key]').forEach((ta) => {
    ta.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const nextDesc = { ...(agente.descricao || {}) };
        container.querySelectorAll('[data-desc-key]').forEach((el) => {
          nextDesc[el.dataset.descKey] = el.value;
        });
        saveAgentPatch({ descricao: nextDesc }, false);
      }, 350);
    });
  });
}
