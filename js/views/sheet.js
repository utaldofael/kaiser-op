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
import { closeModal, escapeHtml, getInitials, openModal } from '../utils/modal.js';

const TABS = [
  { id: 'combate', label: 'Combate' },
  { id: 'habilidades', label: 'Habilidades' },
  { id: 'rituais', label: 'Rituais' },
  { id: 'inventario', label: 'Inventário' },
  { id: 'descricao', label: 'Descrição' },
];

const PENTAGRAM_COORDS = {
  agi: { x: 134, y: 42 },
  for: { x: 46, y: 108 },
  int: { x: 222, y: 108 },
  pre: { x: 78, y: 204 },
  vig: { x: 190, y: 204 },
};

let currentActiveTab = 'combate';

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
    const max = calcRecursosMax(agente);
    const combate = calcCombateStats(agente, itens);
    const peTurno = calcPePorTurno(agente.nex);
    const cls = CLASSES[agente.classe] || CLASSES.Combatente;

    const avatarHtml = agente.portrait_url
      ? `<img src="${escapeHtml(agente.portrait_url)}" alt="${escapeHtml(agente.nome)}" />`
      : escapeHtml(getInitials(agente.nome));

    root.innerHTML = `
      <section class="sheet-wrapper">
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
              <div style="display:flex; gap:8px">
                <select class="line-input" data-field="classe" style="width:auto; min-width:120px">
                  ${Object.keys(CLASSES)
                    .map(
                      (c) =>
                        `<option value="${c}" ${agente.classe === c ? 'selected' : ''} style="background:var(--color-surface)">${c}</option>`
                    )
                    .join('')}
                </select>
                <input
                  class="line-input"
                  data-field="trilha"
                  list="trilhas-datalist"
                  value="${escapeHtml(agente.trilha || '')}"
                  placeholder="Trilha (NEX 10%+)"
                />
                <datalist id="trilhas-datalist">
                  ${cls.trilhas.map((t) => `<option value="${escapeHtml(t)}"></option>`).join('')}
                </datalist>
              </div>
            </div>
          </div>

          <div class="sheet-topbar-actions">
            <button type="button" class="btn btn-outline btn-sm" id="btn-bonus-modal" title="Ajustar bônus manuais de PV/SAN/PE">Bônus Máx.</button>
            <button type="button" class="btn btn-outline btn-sm" id="btn-export-sheet" title="Exportar ficha em JSON">Exportar</button>
          </div>
        </div>

        <!-- Grid Principal em 3 Colunas -->
        <div class="sheet-grid">
          <!-- COLUNA 1: Atributos, Status e Defesa -->
          <div class="sheet-col">
            ${renderPentagram(agente)}

            <div class="nex-row">
              <div class="stat-box">
                <span class="stat-box-label">NEX</span>
                <select id="sheet-nex" aria-label="NEX">
                  ${NEX_OPTIONS.map((n) => `<option value="${n}" ${Number(agente.nex) === n ? 'selected' : ''}>${n}%</option>`).join('')}
                </select>
              </div>
              <div class="stat-box" title="Limite de PE por turno">
                <span class="stat-box-label">PE/Turno</span>
                <span class="stat-box-value" style="color:var(--color-accent)">${peTurno}</span>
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
                <span>= 10 + AGI(${agente.atributos?.agi ?? 1})${combate.bonusProtecoesEquipadas ? ` + Prot(${combate.bonusProtecoesEquipadas})` : ''}${combate.penalidadeSobrecarga ? ' - 2' : ''}</span>
                <div class="defense-inputs">
                  <span>+</span>
                  <input type="number" data-num-field="defesa_equip" value="${Number(agente.defesa_equip) || 0}" title="Bônus de Equipamento manual" />
                  <span>+</span>
                  <input type="number" data-num-field="defesa_outros" value="${Number(agente.defesa_outros) || 0}" title="Outros bônus de Defesa" />
                </div>
              </div>

              <div class="reaction-box ${combate.bloqueioDisponivel ? 'is-ready' : ''}" title="${combate.bloqueioDisponivel ? 'RD igual ao bônus de Fortitude' : 'Requer treinamento em Fortitude'}">
                <span class="reaction-box-lbl">Bloqueio</span>
                <span class="reaction-box-val">${combate.bloqueioDisponivel ? combate.bloqueioRD : '—'}</span>
              </div>

              <div class="reaction-box ${combate.esquivaDisponivel ? 'is-ready' : ''}" title="${combate.esquivaDisponivel ? 'Defesa + Reflexos' : 'Requer treinamento em Reflexos'}">
                <span class="reaction-box-lbl">Esquiva</span>
                <span class="reaction-box-val">${combate.esquivaDisponivel ? combate.esquivaTotal : '—'}</span>
              </div>
            </div>

            <div class="notes-fields">
              <div class="note-field-row">
                <label>Proteção</label>
                <input class="line-input" data-field="protecao_texto" value="${escapeHtml(agente.protecao_texto || '')}" placeholder="Ex: Proteção leve (+5)" />
              </div>
              <div class="note-field-row">
                <label>Resistências</label>
                <input class="line-input" data-field="resistencias" value="${escapeHtml(agente.resistencias || '')}" placeholder="Ex: Corte 5, Sangue 5" />
              </div>
              <div class="note-field-row">
                <label>Proficiências</label>
                <input class="line-input" data-field="proficiencias" value="${escapeHtml(agente.proficiencias || '')}" />
              </div>
            </div>
          </div>

          <!-- COLUNA 2: 28 Perícias -->
          <div class="sheet-col">
            <div class="skills-header">
              <h2>Perícias</h2>
              ${combate.carga.sobrecarregado ? '<span class="badge badge-danger">Sobrecarga: -5 em (+)</span>' : '<span class="badge">28 Perícias v1.3</span>'}
            </div>

            <div class="skills-table-head">
              <span></span>
              <span>Perícia</span>
              <span>Atrib.</span>
              <span>Bônus</span>
              <span>Treino</span>
              <span>Outros</span>
            </div>

            <div class="skills-list">
              ${PERICIAS_LIST.map((p) => renderSkillRow(agente, p, combate.carga.sobrecarregado)).join('')}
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
      </section>
    `;

    bindSheetEvents(root, { agente, combate, max, saveAgentPatch, refresh, redraw: draw });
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
  const pts = PENTAGRAM_COORDS;
  const starPath = `M ${pts.agi.x} ${pts.agi.y} L ${pts.vig.x} ${pts.vig.y} L ${pts.for.x} ${pts.for.y} L ${pts.int.x} ${pts.int.y} L ${pts.pre.x} ${pts.pre.y} Z`;

  return `
    <div class="pentagram-box">
      <svg class="pentagram-svg" viewBox="0 0 268 256" aria-label="Pentagrama de Atributos">
        <circle cx="134" cy="130" r="88" fill="none" stroke="var(--color-border-strong)" stroke-width="1.2" stroke-dasharray="4 4" />
        <path d="${starPath}" fill="none" stroke="var(--color-border-strong)" stroke-width="1.4" />
        <text x="134" y="134" text-anchor="middle" fill="var(--color-text-muted)" font-size="11" font-weight="800" letter-spacing="2">ATRIBUTOS</text>
        ${ATRIBUTOS_META.map((a) => {
          const c = pts[a.key];
          const val = Number(attrs[a.key] ?? 1);
          return `
            <g class="attr-node" data-roll-attr="${a.key}" role="button" tabindex="0">
              <title>Clique para rolar ${a.nome} (${val})</title>
              <circle class="attr-circle" cx="${c.x}" cy="${c.y}" r="28" />
              <text class="attr-val" x="${c.x}" y="${c.y + 4}">${val}</text>
              <text class="attr-key" x="${c.x}" y="${c.y + 19}">${a.sigla}</text>
            </g>
          `;
        }).join('')}
      </svg>

      <div class="pentagram-hint">
        <span>Clique no círculo para rolar</span>
        <button type="button" class="btn-accent-text" id="btn-edit-attrs">✎ Editar Atributos</button>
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

function renderSkillRow(agente, pericia, sobrecarregado) {
  const calc = calcPericiaTotal(agente, pericia.id, sobrecarregado);
  const flags = `${pericia.somenteTreinada ? '*' : ''}${pericia.carga ? '+' : ''}`;
  const bonusSign = calc.total >= 0 ? `+${calc.total}` : `${calc.total}`;

  return `
    <div class="skill-row ${calc.treinada ? 'is-trained' : ''}" data-skill-id="${pericia.id}">
      <button type="button" class="skill-roll-btn" data-roll-skill="${pericia.id}" title="Rolar ${pericia.nome}">🎲</button>
      <span class="skill-name" title="${pericia.nome}">
        ${pericia.nome}<span class="skill-flags">${flags}</span>
      </span>
      <span class="skill-attr">${pericia.atributo.toUpperCase()}</span>
      <span class="skill-bonus" title="${calc.penalidadeCarga ? 'Inclui -5 de Sobrecarga' : ''}">${bonusSign}</span>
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

function bindSheetEvents(root, { agente, combate, max, saveAgentPatch, redraw }) {
  // Campos de texto do cabeçalho e notas
  root.querySelectorAll('[data-field]').forEach((el) => {
    el.addEventListener('change', async () => {
      const field = el.dataset.field;
      const value = el.value;
      if (field === 'classe') {
        const cls = CLASSES[value];
        await saveAgentPatch({
          classe: value,
          proficiencias: cls ? cls.proficiencias : agente.proficiencias,
        });
      } else {
        await saveAgentPatch({ [field]: value }, field === 'nome');
      }
    });
  });

  // Campos numéricos de defesa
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

  // Clique nos nós do Pentagrama para rolar atributo
  root.querySelectorAll('[data-roll-attr]').forEach((node) => {
    node.addEventListener('click', () => {
      const key = node.dataset.rollAttr;
      const meta = ATRIBUTOS_META.find((a) => a.key === key);
      const val = Number(agente.atributos?.[key] ?? 1);
      rollOrdemTest(`Atributo: ${meta?.nome || key}`, val, 0);
    });
  });

  // Modal de edição de atributos
  root.querySelector('#btn-edit-attrs')?.addEventListener('click', () => {
    openAttributesModal(agente, saveAgentPatch);
  });

  // Modal de bônus máximos de PV/SAN/PE e deslocamento
  root.querySelector('#btn-bonus-modal')?.addEventListener('click', () => {
    openBonusModal(agente, saveAgentPatch);
  });

  // Modal de URL do avatar
  root.querySelector('#btn-edit-portrait')?.addEventListener('click', () => {
    openPortraitModal(agente, saveAgentPatch);
  });

  // Exportar JSON da ficha
  root.querySelector('#btn-export-sheet')?.addEventListener('click', async () => {
    const bundle = await repository.exportAgenteBundle(agente.id);
    if (!bundle) return;
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kaiser-op-${(agente.nome || 'agente').toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // Rolagem de perícias
  root.querySelectorAll('[data-roll-skill]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.dataset.rollSkill;
      const meta = PERICIAS_LIST.find((p) => p.id === pid);
      if (!meta) return;
      const calc = calcPericiaTotal(agente, pid, combate.carga.sobrecarregado);
      const attrVal = Number(agente.atributos?.[meta.atributo] ?? 1);
      rollOrdemTest(`Perícia: ${meta.nome}`, attrVal, calc.total);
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

function openAttributesModal(agente, saveAgentPatch) {
  const attrs = agente.atributos || { agi: 1, for: 1, int: 1, pre: 1, vig: 1 };

  openModal({
    title: 'Editar Atributos (v1.3)',
    bodyHtml: `
      <p style="margin:0; font-size:12px; color:var(--color-text-muted)">
        Regra v1.3 (NEX 5%): todos começam em 1, +4 pontos (máx. 3 inicial; pode reduzir 1 atributo para 0 para ganhar +1 ponto). Aumentos em NEX 20%, 50%, 80% e 95%.
      </p>
      <form id="attrs-form" class="form-grid">
        ${ATRIBUTOS_META.map(
          (a) => `
          <div class="form-group">
            <label class="form-label">${a.nome} (${a.sigla})</label>
            <input name="${a.key}" type="number" min="0" max="10" value="${Number(attrs[a.key] ?? 1)}" />
          </div>
        `
        ).join('')}
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-outline" data-close-modal>Cancelar</button>
      <button type="submit" form="attrs-form" class="btn btn-primary">Salvar Atributos</button>
    `,
    onMount: (el) => {
      el.querySelector('#attrs-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const nextAttrs = {};
        for (const a of ATRIBUTOS_META) {
          nextAttrs[a.key] = Math.max(0, Number(fd.get(a.key) || 0));
        }
        closeModal();
        await saveAgentPatch({ atributos: nextAttrs });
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

function openPortraitModal(agente, saveAgentPatch) {
  openModal({
    title: 'Imagem do Agente (Portrait)',
    bodyHtml: `
      <form id="portrait-form" class="form-grid">
        <div class="form-group full">
          <label class="form-label">URL da Imagem</label>
          <input name="portrait_url" type="url" value="${escapeHtml(agente.portrait_url || '')}" placeholder="https://..." />
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-outline" data-close-modal>Cancelar</button>
      <button type="submit" form="portrait-form" class="btn btn-primary">Salvar Imagem</button>
    `,
    onMount: (el) => {
      el.querySelector('#portrait-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        closeModal();
        await saveAgentPatch({ portrait_url: String(fd.get('portrait_url') || '').trim() });
      });
    },
  });
}
