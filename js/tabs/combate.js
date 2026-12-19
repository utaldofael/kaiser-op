/**
 * Aba 1 — COMBATE (Filtro, rolador livre, lista e CRUD de ataques)
 */

import { PERICIAS_LIST, calcPericiaTotal } from '../rules/ordem-v13.js';
import { rollFormula, rollOrdemTest } from '../services/dice.js';
import { repository } from '../services/repository.js';
import { runWithButtonLock, runWithKeyLock } from '../utils/asyncLock.js';
import { closeModal, escapeHtml, openModal, showErrorToast } from '../utils/modal.js';
import { toSafeNumber } from '../utils/sanitize.js';

export function renderCombateTab(container, ctx) {
  const { agente, ataques, combate, refresh, getLatestState } = ctx;
  const getState = () => (typeof getLatestState === 'function' ? getLatestState() : { agente, combate });
  const getAttackTestStats = (atk, state) => {
    const periciaMeta = PERICIAS_LIST.find((p) => p.id === atk.pericia) || PERICIAS_LIST.find((p) => p.id === 'luta');
    const periciaCalc = calcPericiaTotal(state.agente, periciaMeta.id, state.combate.carga.sobrecarregado);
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
      <button type="submit" class="btn btn-outline btn-sm" title="Rolar fórmula">🎲 Rolar</button>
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
          <p>Clique em "+ Novo Ataque" ou equipe uma arma na aba Inventário.</p>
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

        return `
          <div class="item-card" data-atk-id="${escapeHtml(atk.id)}">
            <div class="item-card-header" data-toggle-card>
              <div class="item-card-title-wrap">
                <span class="item-chevron">▼</span>
                <div>
                  <div class="item-card-title">${escapeHtml(atk.nome)}</div>
                  <div class="item-card-sub">
                    <span>Teste: <strong data-atk-bonus>${formatSigned(totalAtkBonus)}</strong></span>
                    <span>Dano: <strong>${escapeHtml(danoDisplay)}</strong></span>
                    <span>Crítico: <strong>${escapeHtml(critDisplay)}</strong></span>
                  </div>
                </div>
              </div>
              <div style="display:flex; gap:4px" onclick="event.stopPropagation()">
                <button type="button" class="btn btn-outline btn-sm" data-roll-atk title="Rolar teste de ataque">⚔ Atacar</button>
                <button type="button" class="btn btn-primary btn-sm" data-roll-dmg title="Rolar dano">🎲 Dano</button>
              </div>
            </div>
            <div class="item-card-body">
              <div style="display:flex; gap:12px; flex-wrap:wrap; margin-bottom:8px; font-size:12px">
                <span><strong>Perícia:</strong> ${escapeHtml(periciaMeta.nome)}</span>
                <span><strong>Tipo:</strong> ${escapeHtml(atk.tipo_dano || '—')}</span>
                <span><strong>Alcance:</strong> ${escapeHtml(atk.alcance || '-')}</span>
              </div>
              ${atk.descricao ? `<p style="margin:0">${escapeHtml(atk.descricao)}</p>` : ''}
              <div class="item-card-actions">
                <button type="button" class="btn-danger-text" data-del-atk>Remover</button>
                <div style="display:flex; gap:6px">
                  <button type="button" class="btn-accent-text" data-roll-crit>Rolar Crítico</button>
                  <button type="button" class="btn-accent-text" data-edit-atk>Editar</button>
                </div>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-toggle-card]').forEach((h) => {
      h.addEventListener('click', () => h.parentElement.classList.toggle('open'));
    });

    listEl.querySelectorAll('[data-atk-id]').forEach((card) => {
      const id = card.dataset.atkId;
      const atk = ataques.find((a) => a.id === id);
      if (!atk) return;

      card.querySelector('[data-roll-atk]')?.addEventListener('click', () => {
        const latest = getState();
        const { attrVal, totalAtkBonus } = getAttackTestStats(atk, latest);
        rollOrdemTest(`Ataque: ${atk.nome}`, attrVal, totalAtkBonus);
      });

      card.querySelector('[data-roll-dmg]')?.addEventListener('click', () => {
        const latest = getState();
        const attrDanoVal = atk.atributo_dano && atk.atributo_dano !== 'nenhum'
          ? Number(latest.agente.atributos?.[atk.atributo_dano] ?? 0)
          : 0;
        const formula = attrDanoVal
          ? `${atk.dano || '1d4'}${attrDanoVal > 0 ? '+' + attrDanoVal : attrDanoVal}`
          : atk.dano || '1d4';
        rollFormula(`Dano: ${atk.nome}`, formula);
      });

      card.querySelector('[data-roll-crit]')?.addEventListener('click', () => {
        const latest = getState();
        const attrDanoVal = atk.atributo_dano && atk.atributo_dano !== 'nenhum'
          ? Number(latest.agente.atributos?.[atk.atributo_dano] ?? 0)
          : 0;
        const mult = Number(atk.critico_multiplicador) || 2;
        const base = String(atk.dano || '1d4').replace(/(\d+)d(\d+)/gi, (_, c, s) => `${Number(c) * mult}d${s}`);
        const formula = attrDanoVal ? `${base}${attrDanoVal > 0 ? '+' + attrDanoVal : attrDanoVal}` : base;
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
          <input name="alcance" type="text" value="${escapeHtml(atk.alcance)}" placeholder="-, Curto, Médio..." />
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
