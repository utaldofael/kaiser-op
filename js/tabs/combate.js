/**
 * Aba 1 — COMBATE (Filtro, rolador livre, lista e CRUD de ataques com D20 SVG)
 */

import { PERICIAS_LIST, calcPericiaTotal } from '../rules/ordem-v13.js';
import { rollFormula, rollOrdemTest } from '../services/dice.js';
import { repository } from '../services/repository.js';
import { runWithButtonLock, runWithKeyLock } from '../utils/asyncLock.js';
import { closeModal, escapeHtml, openModal, showErrorToast } from '../utils/modal.js';
import { toSafeNumber } from '../utils/sanitize.js';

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
  const { agente, ataques, combate, refresh, getLatestState } = ctx;
  const getState = () => (typeof getLatestState === 'function' ? getLatestState() : { agente, combate });
  const getAttackTestStats = (atk, state) => {
    const periciaMeta = PERICIAS_LIST.find((p) => p.id === atk.pericia) || PERICIAS_LIST.find((p) => p.id === 'luta');
    const periciaCalc = calcPericiaTotal(
      state.agente,
      periciaMeta.id,
      state.combate.carga.sobrecarregado,
      state.combate.protecaoPesadaEquipada
    );
    const totalAtkBonus = periciaCalc.total + (Number(atk.ataque_bonus) || 0);
    const attrVal = Number(state.agente.atributos?.[periciaMeta.atributo] ?? 1);
    return { periciaMeta, totalAtkBonus, attrVal };
  };
  const formatSigned = (val) => (val >= 0 ? `+${val}` : `${val}`);
  let filterText = '';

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
        const { periciaMeta, totalAtkBonus } = getAttackTestStats(atk, currentState);
        const attrDanoVal = atk.atributo_dano && atk.atributo_dano !== 'nenhum'
          ? Number(currentState.agente.atributos?.[atk.atributo_dano] ?? 0)
          : 0;
        const danoDisplay = attrDanoVal
          ? `${atk.dano || '1d4'}${attrDanoVal > 0 ? '+' + attrDanoVal : attrDanoVal}`
          : atk.dano || '1d4';
        const safeMargem = toSafeNumber(atk.critico_margem, 20, { min: 1, max: 20, integer: true });
        const safeMult = toSafeNumber(atk.critico_multiplicador, 2, { min: 2, max: 10, integer: true });
        const critDisplay = `${safeMargem}/x${safeMult}`;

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
                  <div class="item-card-sub">
                    <span>Dano: <strong>${escapeHtml(danoDisplay)}</strong></span>
                    <span>Crítico: <strong>${escapeHtml(critDisplay)}</strong></span>
                    <span>Teste: <strong data-atk-bonus>${formatSigned(totalAtkBonus)}</strong></span>
                  </div>
                </div>
              </button>
              <button
                type="button"
                class="d20-btn"
                data-roll-atk
                title="Rolar ataque e dano de ${escapeHtml(atk.nome)}"
                aria-label="Rolar ${escapeHtml(atk.nome)}"
              >${D20_SVG}</button>
            </div>
            <div class="item-card-body" id="${bodyId}">
              <div class="inv-detail-grid">
                <span><span class="catalog-meta-label">Perícia:</span> ${escapeHtml(periciaMeta.nome)}</span>
                <span><span class="catalog-meta-label">Tipo:</span> ${escapeHtml(atk.tipo_dano || '—')}</span>
                <span><span class="catalog-meta-label">Alcance:</span> ${escapeHtml(atk.alcance || '-')}</span>
              </div>
              ${atk.descricao ? `<p style="margin:0; white-space:pre-line">${escapeHtml(atk.descricao)}</p>` : ''}
              <div class="item-card-actions">
                <button type="button" class="btn-danger-text" data-del-atk>Remover</button>
                <div style="display:flex; gap:6px; flex-wrap:wrap">
                  <button type="button" class="btn-accent-text" data-roll-dmg>Rolar Dano</button>
                  <button type="button" class="btn-accent-text" data-roll-crit>Rolar Crítico</button>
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

      const buildDanoFormula = (latestState) => {
        const attrDanoVal = atk.atributo_dano && atk.atributo_dano !== 'nenhum'
          ? toSafeNumber(latestState.agente.atributos?.[atk.atributo_dano], 0, { integer: true })
          : 0;
        return attrDanoVal
          ? `${atk.dano || '1d4'}${attrDanoVal > 0 ? '+' + attrDanoVal : attrDanoVal}`
          : atk.dano || '1d4';
      };

      const buildCritFormula = (latestState) => {
        const attrDanoVal = atk.atributo_dano && atk.atributo_dano !== 'nenhum'
          ? toSafeNumber(latestState.agente.atributos?.[atk.atributo_dano], 0, { integer: true })
          : 0;
        const mult = toSafeNumber(atk.critico_multiplicador, 2, { min: 2, max: 10, integer: true });
        const base = String(atk.dano || '1d4').replace(/(\d+)d(\d+)/gi, (_, c, s) => `${Number(c) * mult}d${s}`);
        return { mult, formula: attrDanoVal ? `${base}${attrDanoVal > 0 ? '+' + attrDanoVal : attrDanoVal}` : base };
      };

      // Clique no D20: rola Teste de Ataque + Dano (ou Crítico automático se cair na margem), sempre usando o estado mais recente
      card.querySelector('[data-roll-atk]')?.addEventListener('click', () => {
        const latest = getState();
        const { attrVal, totalAtkBonus } = getAttackTestStats(atk, latest);
        const res = rollOrdemTest(`Ataque: ${atk.nome}`, attrVal, totalAtkBonus);
        const margem = toSafeNumber(atk.critico_margem, 20, { min: 1, max: 20, integer: true });
        if (res.chosen >= margem) {
          const { mult, formula } = buildCritFormula(latest);
          rollFormula(`Dano Crítico (x${mult}): ${atk.nome}`, formula);
        } else {
          rollFormula(`Dano: ${atk.nome}`, buildDanoFormula(latest));
        }
      });

      card.querySelector('[data-roll-dmg]')?.addEventListener('click', () => {
        const latest = getState();
        rollFormula(`Dano: ${atk.nome}`, buildDanoFormula(latest));
      });

      card.querySelector('[data-roll-crit]')?.addEventListener('click', () => {
        const latest = getState();
        const { mult, formula } = buildCritFormula(latest);
        rollFormula(`Crítico (x${mult}): ${atk.nome}`, formula);
      });

      card.querySelector('[data-edit-atk]')?.addEventListener('click', () => {
        openAttackModal(agente.id, atk, refresh);
      });

      const delAtkBtn = card.querySelector('[data-del-atk]');
      delAtkBtn?.addEventListener('click', async () => {
        await runWithButtonLock(delAtkBtn, () =>
          runWithKeyLock(`atk:delete:${atk.id}`, async () => {
            if (confirm(`Remover ataque "${atk.nome}"?`)) {
              try {
                await repository.deleteAtaque(atk.id);
                await refresh();
              } catch (err) {
                showErrorToast(err.message || 'Não foi possível remover o ataque.', 'Erro ao Salvar');
              }
            }
          })
        );
      });
    });
  };

  drawList();

  container.querySelector('#combate-filter').addEventListener('input', (e) => {
    filterText = e.target.value.trim();
    drawList();
  });

  container.querySelector('#free-roll-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = container.querySelector('#free-roll-input');
    const formula = input.value.trim();
    if (!formula) return;
    rollFormula('Rolagem Livre', formula);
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
    descricao: '',
  };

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
          <input name="tipo_dano" type="text" value="${escapeHtml(atk.tipo_dano)}" placeholder="Corte, Balístico, Impacto..." />
        </div>
        <div class="form-group">
          <label class="form-label">Alcance</label>
          <select name="alcance">${alcanceOpts}</select>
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
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        await runWithButtonLock(submitBtn, () =>
          runWithKeyLock(`atk:save:${existing?.id || 'new'}`, async () => {
            const fd = new FormData(form);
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
