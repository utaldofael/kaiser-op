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
import { rollOrdemTest } from '../services/dice.js';
import { repository } from '../services/repository.js';
import { renderCombateTab } from '../tabs/combate.js';
import { renderDescricaoTab } from '../tabs/descricao.js';
import { renderHabilidadesTab } from '../tabs/habilidades.js';
import { renderInventarioTab } from '../tabs/inventario.js';
import { renderRituaisTab } from '../tabs/rituais.js';
import { openPortraitPickerModal, showNoticeToast } from '../utils/image.js';
import { closeModal, escapeHtml, getInitials, openModal } from '../utils/modal.js';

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

export async function renderSheet(root, agenteId) {
  let agente = await repository.getAgente(agenteId);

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
    ]);
  };

  const saveAgentPatch = async (patch, rerender = true) => {
    agente = await repository.updateAgente(agenteId, patch);
    if (rerender) {
      draw();
    }
  };

  const refresh = async () => {
    await loadSubData();
    draw();
  };

  const draw = () => {
    if (!agente) return;
    const max = calcRecursosMax(agente, habilidades);
    const combate = calcCombateStats(agente, itens, habilidades);
    const passivos = combate.passivos;
    const peTurnoBase = calcPePorTurno(agente.nex);
    const peTurno = peTurnoBase + (passivos.peTurnoExtra || 0);
    const cls = CLASSES[agente.classe] || CLASSES.Combatente;

    const avatarHtml = agente.portrait_url
      ? `<img src="${escapeHtml(agente.portrait_url)}" alt="${escapeHtml(agente.nome)}" />`
      : escapeHtml(getInitials(agente.nome));

    const activeMobileLabel =
      MOBILE_SECTIONS.find((s) => s.id === currentMobileSection)?.label || 'Informações';

    root.innerHTML = `
      <section class="sheet-wrapper" data-mobile-section="${currentMobileSection}">
        <!-- Banner compacto de seção (visível apenas no mobile <= 900px) -->
        <div class="mobile-section-banner">
          <span>${escapeHtml(agente.nome)}</span>
          <span class="badge badge-accent">${escapeHtml(activeMobileLabel)}</span>
        </div>

        <!-- Cabeçalho da Ficha -->
        <div class="sheet-topbar">
          <div style="display:flex; align-items:center; gap:12px">
            <a href="#/agentes" class="btn-icon" title="Voltar para Agentes" aria-label="Voltar">←</a>
            <div class="agent-avatar agent-avatar-lg" id="btn-edit-portrait" title="Clique para alterar imagem do avatar">
              ${avatarHtml}
            </div>
          </div>

          <div class="sheet-identity-col">
            <div class="sheet-id-row">
              <span class="sheet-id-label">Personagem</span>
              <input class="line-input" data-field="nome" value="${escapeHtml(agente.nome)}" />
            </div>
            <div class="sheet-id-row">
              <span class="sheet-id-label">Origem</span>
              <input class="line-input" data-field="origem" value="${escapeHtml(agente.origem)}" />
            </div>
          </div>

          <div class="sheet-identity-col">
            <div class="sheet-id-row">
              <span class="sheet-id-label">Jogador</span>
              <input class="line-input" data-field="jogador" value="${escapeHtml(agente.jogador)}" placeholder="Nome do jogador" />
            </div>
            <div class="sheet-id-row">
              <span class="sheet-id-label">Classe / Trilha</span>
              <div class="sheet-class-trilha">
                <select class="line-input" data-field="classe" aria-label="Classe">
                  ${Object.keys(CLASSES)
                    .map(
                      (c) =>
                        `<option value="${c}" ${agente.classe === c ? 'selected' : ''} style="background:var(--color-surface); color:var(--color-text)">${c}</option>`
                    )
                    .join('')}
                </select>
                <select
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
            <button type="button" class="btn btn-outline btn-sm" id="btn-export-sheet" title="Baixar ficha completa em JSON">Exportar JSON</button>
            <button type="button" class="btn-icon" id="btn-copy-summary" title="Copiar resumo da ficha (Discord/WhatsApp)" aria-label="Copiar resumo">⤴</button>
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
                  ${NEX_OPTIONS.map((n) => `<option value="${n}" ${Number(agente.nex) === n ? 'selected' : ''}>${n}%</option>`).join('')}
                </select>
              </div>
              <div class="stat-box" title="${passivos.peTurnoRituaisExtra ? `Limite de PE/turno (${peTurno}) · +${passivos.peTurnoRituaisExtra} p/ rituais (Presença Poderosa)` : 'Limite de PE por turno'}">
                <span class="stat-box-label">PE/Turno</span>
                <span class="stat-box-value" style="color:var(--color-accent-text)">${peTurno}${passivos.peTurnoRituaisExtra ? ` (+${passivos.peTurnoRituaisExtra})` : ''}</span>
              </div>
              <div class="stat-box" title="${combate.carga.sobrecarregado ? 'Sobrecarga ativa (-3m)' : 'Deslocamento base editável em metros'}">
                <span class="stat-box-label">Deslocamento</span>
                <span class="stat-box-value" style="${combate.carga.sobrecarregado ? 'color:var(--color-danger)' : ''}">
                  ${combate.deslocEfetivo}m / ${combate.quadrados}q
                </span>
              </div>
            </div>

            <!-- Barras PV / SAN / PE -->
            <div class="bars-stack">
              ${renderResourceBar('pv', 'Vida', agente.pv_atual ?? max.pvMax, max.pvMax)}
              ${renderResourceBar('san', 'Sanidade', agente.san_atual ?? max.sanMax, max.sanMax)}
              ${renderResourceBar('pe', 'Esforço', agente.pe_atual ?? max.peMax, max.peMax)}
            </div>

            <!-- Defesa, Bloqueio e Esquiva -->
            <div class="defense-panel">
              <div class="defense-shield" title="${combate.carga.sobrecarregado ? 'Inclui -2 por Sobrecarga' : '10 + AGI + Equip + Outros'}">
                <span class="defense-shield-val">${combate.defesa}</span>
                <span class="defense-shield-lbl">Defesa</span>
              </div>

              <div class="defense-formula">
                <span>= 10 + AGI(${agente.atributos?.agi ?? 1})${combate.bonusHabilidadesDefesa ? ` + Hab(${combate.bonusHabilidadesDefesa})` : ''}${combate.penalidadeSobrecarga ? ' − 2 (Sobrecarga)' : ''}</span>
                <div class="defense-inputs">
                  <label class="defense-input-group" title="${combate.bonusProtecoesEquipadas ? `Inclui +${combate.bonusProtecoesEquipadas} de itens equipados no inventário` : 'Bônus de equipamento'}">
                    <span>Equip.</span>
                    <input type="number" data-equip-total value="${combate.equipTotal}" />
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
                <label>Proteção</label>
                <input
                  class="line-input"
                  data-field="protecao_texto"
                  value="${escapeHtml(agente.protecao_texto || combate.protecoesEquipadasResumo || '')}"
                  placeholder="${escapeHtml(combate.protecoesEquipadasResumo || 'Ex: Proteção leve (+5)')}"
                />
              </div>
              <div class="note-field-row">
                <label>Resistências</label>
                <input
                  class="line-input"
                  data-field="resistencias"
                  value="${escapeHtml(agente.resistencias || passivos.resistenciasAuto.join(', ') || '')}"
                  placeholder="${escapeHtml(passivos.resistenciasAuto.join(', ') || 'Ex: Corte 5, Sangue 5')}"
                />
              </div>
              <div class="note-field-row">
                <label>Proficiências</label>
                <input class="line-input" data-field="proficiencias" value="${escapeHtml(agente.proficiencias || '')}" />
              </div>
            </div>
          </div>

          <!-- COLUNA 2: 28 Perícias -->
          <div class="sheet-col sheet-col-skills">
            <div class="skills-header">
              <h2>Perícias</h2>
              ${combate.carga.sobrecarregado ? '<span class="badge badge-danger">Sobrecarga: -5 em (+)</span>' : '<span class="badge">28 Perícias v1.3</span>'}
            </div>

            <div class="skills-table-head">
              <span>Perícia</span>
              <span>Atrib.</span>
              <span>Bônus</span>
              <span>Treino</span>
              <span>Outros</span>
            </div>

            <div class="skills-list">
              ${PERICIAS_LIST.map((p) => renderSkillRow(agente, p, combate.carga.sobrecarregado, habilidades)).join('')}
            </div>

            <div class="skills-legend">
              <span><strong>+</strong> Penalidade de carga</span>
              <span><strong>*</strong> Somente treinada</span>
            </div>
          </div>

          <!-- COLUNA 3: 5 Abas -->
          <div class="sheet-col sheet-col-tabs">
            <div class="tabs-bar" role="tablist">
              ${TABS.map(
                (t) => `
                <button
                  type="button"
                  role="tab"
                  class="tab-btn ${currentActiveTab === t.id ? 'active' : ''}"
                  data-tab-id="${t.id}"
                >${t.label}</button>
              `
              ).join('')}
            </div>

            <div id="sheet-tab-content"></div>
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

    bindSheetEvents(root, { agente, combate, max, habilidades, saveAgentPatch, refresh, redraw: draw });
    renderActiveTab(root.querySelector('#sheet-tab-content'), {
      agente,
      ataques,
      habilidades,
      rituais,
      itens,
      combate,
      saveAgentPatch,
      refresh,
    });
  };

  await loadSubData();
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
      >${isEditingAttrs ? '✓' : '✎'}</button>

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
                      title="Clique no número para rolar ${a.nome} (${val})"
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

function renderResourceBar(key, label, atual, max) {
  const pct = Math.max(0, Math.min(100, Math.round((atual / Math.max(1, max)) * 100)));
  return `
    <div class="resource-block">
      <div class="resource-header">
        <span>${label}</span>
        <span>${pct}%</span>
      </div>
      <div class="resource-bar ${key}">
        <div class="resource-fill" style="width:${pct}%"></div>
        <button type="button" class="resource-step" data-res="${key}" data-delta="-5" title="-5">«</button>
        <button type="button" class="resource-step" data-res="${key}" data-delta="-1" title="-1">‹</button>
        <div class="resource-numbers">
          <input
            type="number"
            class="resource-current-input"
            data-res-input="${key}"
            value="${atual}"
            aria-label="${label} atual"
          />
          <span>/ ${max}</span>
        </div>
        <button type="button" class="resource-step" data-res="${key}" data-delta="1" title="+1">›</button>
        <button type="button" class="resource-step" data-res="${key}" data-delta="5" title="+5">»</button>
      </div>
    </div>
  `;
}

function renderSkillRow(agente, pericia, sobrecarregado, habilidades = []) {
  const calc = calcPericiaTotal(agente, pericia.id, sobrecarregado, habilidades);
  const flags = `${pericia.somenteTreinada ? '*' : ''}${pericia.carga ? '+' : ''}`;
  const bonusSign = calc.total >= 0 ? `+${calc.total}` : `${calc.total}`;
  const isCustomAttr = calc.atributo !== pericia.atributo;
  const bonusTips = [];
  if (calc.bonusHabilidades) bonusTips.push(`+${calc.bonusHabilidades} de habilidades`);
  if (calc.penalidadeCarga) bonusTips.push('-5 de Sobrecarga');

  return `
    <div class="skill-row ${calc.treinada ? 'is-trained' : ''}" data-skill-id="${pericia.id}">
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
      <span class="skill-bonus" title="${escapeHtml(bonusTips.join(' · '))}">${bonusSign}</span>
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

function bindSheetEvents(root, { agente, combate, max, habilidades = [], saveAgentPatch, redraw }) {
  // Campos de texto do cabeçalho e notas
  root.querySelectorAll('[data-field]').forEach((el) => {
    el.addEventListener('change', async () => {
      const field = el.dataset.field;
      const value = el.value;
      if (field === 'classe') {
        const cls = CLASSES[value];
        const validTrilha = cls?.trilhas?.includes(agente.trilha) ? agente.trilha : '';
        await saveAgentPatch({
          classe: value,
          trilha: validTrilha,
          proficiencias: cls ? cls.proficiencias : agente.proficiencias,
        });
      } else {
        await saveAgentPatch({ [field]: value }, field === 'nome' || field === 'trilha');
      }
    });
  });

  // Campo Equip. sincronizado com itens equipados (salva apenas o delta manual)
  root.querySelector('[data-equip-total]')?.addEventListener('change', async (e) => {
    const desiredTotal = Number(e.target.value) || 0;
    const manualDelta = desiredTotal - (combate.bonusProtecoesEquipadas || 0);
    await saveAgentPatch({ defesa_equip: manualDelta });
  });

  // Campos numéricos de defesa (Outros)
  root.querySelectorAll('[data-num-field]').forEach((el) => {
    el.addEventListener('change', async () => {
      await saveAgentPatch({ [el.dataset.numField]: Number(el.value) || 0 });
    });
  });

  // NEX (permite 0% para Mundano)
  root.querySelector('#sheet-nex')?.addEventListener('change', async (e) => {
    const parsed = Number(e.target.value);
    await saveAgentPatch({ nex: Number.isNaN(parsed) ? 5 : parsed });
  });

  // Botões de passo das barras PV / SAN / PE
  root.querySelectorAll('[data-res]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.res;
      const delta = Number(btn.dataset.delta);
      const field = `${key}_atual`;
      const current = Number(agente[field] ?? max[`${key}Max`]);
      const next = Math.max(0, current + delta);
      await saveAgentPatch({ [field]: next });
    });
  });

  // Input direto das barras PV / SAN / PE
  root.querySelectorAll('[data-res-input]').forEach((input) => {
    input.addEventListener('change', async () => {
      const key = input.dataset.resInput;
      await saveAgentPatch({ [`${key}_atual`]: Math.max(0, Number(input.value) || 0) });
    });
  });

  // Botão Lápis (✎) <-> Check (✓) para editar atributos no Pentagrama
  const commitAttrEdits = async () => {
    const nextAttrs = { ...(agente.atributos || { agi: 1, for: 1, int: 1, pre: 1, vig: 1 }) };
    root.querySelectorAll('[data-edit-attr]').forEach((inp) => {
      nextAttrs[inp.dataset.editAttr] = Math.max(0, Math.min(10, Number(inp.value) || 0));
    });
    isEditingAttrs = false;
    await saveAgentPatch({ atributos: nextAttrs });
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

  // Clique nos hexágonos do Pentagrama: rola no modo leitura; foca input no modo edição
  root.querySelectorAll('[data-roll-attr]').forEach((node) => {
    node.addEventListener('click', () => {
      if (isEditingAttrs) {
        const inp = node.querySelector('[data-edit-attr]');
        inp?.focus();
        inp?.select();
        return;
      }
      const key = node.dataset.rollAttr;
      const meta = ATRIBUTOS_META.find((a) => a.key === key);
      const val = Number(agente.atributos?.[key] ?? 1);
      rollOrdemTest(`Atributo: ${meta?.nome || key}`, val, 0);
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
    openInterludioModal(agente, max, saveAgentPatch);
  });

  // Modal de bônus máximos de PV/SAN/PE e deslocamento
  root.querySelector('#btn-bonus-modal')?.addEventListener('click', () => {
    openBonusModal(agente, saveAgentPatch);
  });

  // Copiar resumo da ficha para Discord/WhatsApp
  root.querySelector('#btn-copy-summary')?.addEventListener('click', async (e) => {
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

  // Modal de imagem/upload do avatar
  root.querySelector('#btn-edit-portrait')?.addEventListener('click', () => {
    openPortraitPickerModal({
      currentUrl: agente.portrait_url || '',
      agentName: agente.nome,
      onSave: (portrait_url) => saveAgentPatch({ portrait_url }),
    });
  });

  // Exportar JSON da ficha
  root.querySelector('#btn-export-sheet')?.addEventListener('click', async () => {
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
  });

  // Rolagem de perícias (usa o atributo selecionado na linha)
  root.querySelectorAll('[data-roll-skill]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.dataset.rollSkill;
      const meta = PERICIAS_LIST.find((p) => p.id === pid);
      if (!meta) return;
      const calc = calcPericiaTotal(agente, pid, combate.carga.sobrecarregado, habilidades);
      const attrVal = Number(agente.atributos?.[calc.atributo] ?? 1);
      rollOrdemTest(`Perícia: ${meta.nome} (${calc.atributo.toUpperCase()})`, attrVal, calc.total);
    });
  });

  // Alteração de atributo-base de uma perícia
  root.querySelectorAll('[data-skill-attr]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const pid = sel.dataset.skillAttr;
      const pericias = structuredClone(agente.pericias || {});
      pericias[pid] = { ...(pericias[pid] || { treino: 0, outros: 0 }), atributo: sel.value };
      await saveAgentPatch({ pericias });
    });
  });

  // Alteração de treino de perícia
  root.querySelectorAll('[data-skill-treino]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const pid = sel.dataset.skillTreino;
      const pericias = structuredClone(agente.pericias || {});
      pericias[pid] = { ...(pericias[pid] || { outros: 0 }), treino: Number(sel.value) || 0 };
      await saveAgentPatch({ pericias });
    });
  });

  // Alteração de "Outros" de perícia
  root.querySelectorAll('[data-skill-outros]').forEach((inp) => {
    inp.addEventListener('change', async () => {
      const pid = inp.dataset.skillOutros;
      const pericias = structuredClone(agente.pericias || {});
      pericias[pid] = { ...(pericias[pid] || { treino: 0 }), outros: Number(inp.value) || 0 };
      await saveAgentPatch({ pericias });
    });
  });

  // Troca de abas (sem disparar write desnecessário no storage/Supabase)
  root.querySelectorAll('[data-tab-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentActiveTab = btn.dataset.tabId;
      redraw();
    });
  });

  // FAB Flutuante Mobile (3x3 -> X) + Menu 2x4
  root.querySelector('#mobile-fab-toggle')?.addEventListener('click', () => {
    mobileFabOpen = !mobileFabOpen;
    redraw();
  });

  root.querySelector('#mobile-fab-overlay')?.addEventListener('click', () => {
    mobileFabOpen = false;
    redraw();
  });

  root.querySelectorAll('[data-mobile-goto]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sec = btn.dataset.mobileGoto;
      currentMobileSection = sec;
      if (TABS.some((t) => t.id === sec)) {
        currentActiveTab = sec;
      }
      mobileFabOpen = false;
      redraw();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
}

function renderActiveTab(container, ctx) {
  if (!container) return;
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
      renderDescricaoTab(container, ctx);
      break;
    case 'combate':
    default:
      renderCombateTab(container, ctx);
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
          const fator = Number(btn.dataset.restFator);
          const ganho = Math.max(1, Math.floor(peTurno * fator));
          const nextPv = Math.min(max.pvMax, Number(agente.pv_atual ?? max.pvMax) + ganho);
          const nextPe = Math.min(max.peMax, Number(agente.pe_atual ?? max.peMax) + ganho);
          closeModal();
          await saveAgentPatch({ pv_atual: nextPv, pe_atual: nextPe });
        });
      });

      el.querySelector('#btn-restore-full').addEventListener('click', async () => {
        closeModal();
        await saveAgentPatch({
          pv_atual: max.pvMax,
          san_atual: max.sanMax,
          pe_atual: max.peMax,
        });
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
      el.querySelector('#bonus-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        closeModal();
        await saveAgentPatch({
          pv_max_extra: Number(fd.get('pv_max_extra') || 0),
          san_max_extra: Number(fd.get('san_max_extra') || 0),
          pe_max_extra: Number(fd.get('pe_max_extra') || 0),
          deslocamento_m: Number(fd.get('deslocamento_m') || 9),
        });
      });
    },
  });
}
