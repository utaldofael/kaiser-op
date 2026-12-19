/**
 * Tela de Criação de Novo Agente — Wizard em 4 Etapas
 * 1. Atributos (Pentagrama interativo com regra v1.3)
 * 2. Origem (Busca + Acordeão com perícias e poder)
 * 3. Classe (3 colunas + opção Mundano)
 * 4. Toques Finais (Nome, Jogador, Descrição + Finalizar)
 */

import {
  ATRIBUTOS_META,
  CLASSES,
  calcRecursosMax,
  createNewAgentData,
} from '../rules/ordem-v13.js';
import { repository } from '../services/repository.js';
import { openImageCropModal } from '../utils/image.js';
import { escapeHtml, getInitials, showErrorToast } from '../utils/modal.js';
import { runWithButtonLock, runWithKeyLock } from '../utils/asyncLock.js';
import { ALLOWED_IMAGE_MIME_TYPES, sanitizeImageUrl } from '../utils/sanitize.js';

const STEPS = [
  { id: 1, label: 'Atributos' },
  { id: 2, label: 'Origem' },
  { id: 3, label: 'Classe' },
  { id: 4, label: 'Toques Finais' },
];

const WIZARD_PENTAGRAM_POS = {
  agi: { left: 50, top: 15.5 },
  for: { left: 18.8, top: 37.5 },
  int: { left: 81.2, top: 37.5 },
  pre: { left: 27.6, top: 74.5 },
  vig: { left: 72.4, top: 74.5 },
};

let origensCache = null;

async function loadOrigens() {
  if (origensCache) return origensCache;
  try {
    const res = await fetch('./data/origens.json');
    origensCache = await res.json();
  } catch {
    origensCache = [];
  }
  return origensCache;
}

export async function renderWizard(root, { isStale = () => false } = {}) {
  const origens = await loadOrigens();
  if (isStale()) return;

  const state = {
    step: 1,
    atributos: { agi: 1, for: 1, int: 1, pre: 1, vig: 1 },
    origem: null,
    classe: null,
    originSearch: '',
    expandedOrigins: new Set(),
    final: {
      nome: '',
      jogador: '',
      portrait_url: '',
      aparencia: '',
      personalidade: '',
      historico: '',
      objetivo: '',
    },
  };

  const getPointsRemaining = () => {
    const sum = Object.values(state.atributos).reduce((acc, v) => acc + v, 0);
    return 9 - sum;
  };

  const getZerosCount = () => Object.values(state.atributos).filter((v) => v === 0).length;

  const draw = () => {
    root.innerHTML = `
      <section class="wizard-wrapper">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap">
          <a href="#/agentes" class="btn btn-outline btn-sm">← Voltar para Agentes</a>
          <span class="badge">Criação de Agente · Ordem Paranormal v1.3</span>
        </div>

        <nav class="wizard-stepper" aria-label="Etapas de criação">
          ${STEPS.map((s, idx) => {
            const isActive = state.step === s.id;
            const isDone =
              (s.id === 1 && getPointsRemaining() === 0 && state.step > 1) ||
              (s.id === 2 && Boolean(state.origem)) ||
              (s.id === 3 && Boolean(state.classe));
            return `
              <button
                type="button"
                class="stepper-item ${isActive ? 'active' : ''} ${isDone && !isActive ? 'done' : ''}"
                data-goto-step="${s.id}"
              >
                <span class="stepper-dot">${isDone && !isActive ? '✓' : s.id}</span>
                <span>${s.label}</span>
              </button>
              ${idx < STEPS.length - 1 ? '<span class="stepper-line" aria-hidden="true"></span>' : ''}
            `;
          }).join('')}
        </nav>

        <div id="wizard-step-body"></div>
      </section>
    `;

    root.querySelectorAll('[data-goto-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.step = Number(btn.dataset.gotoStep);
        draw();
      });
    });

    const body = root.querySelector('#wizard-step-body');
    if (state.step === 1) renderStepAtributos(body);
    else if (state.step === 2) renderStepOrigem(body);
    else if (state.step === 3) renderStepClasse(body);
    else renderStepFinal(body);
  };

  /* ---------------- ETAPA 1: ATRIBUTOS ---------------- */
  const renderStepAtributos = (body) => {
    const remaining = getPointsRemaining();
    const zeros = getZerosCount();

    body.innerHTML = `
      <div class="wizard-attrs-grid">
        <div class="wizard-attrs-copy">
          <p>
            Quando você cria um personagem, todos os seus atributos começam em <strong>1</strong> e você recebe <strong>4 pontos</strong> para distribuir entre eles como quiser.
          </p>
          <p>
            Você também pode reduzir <strong>um único atributo para 0</strong> para receber <strong>1 ponto adicional</strong>. O valor máximo inicial que você pode ter em cada atributo é <strong>3</strong>.
          </p>

          <div class="points-counter-box">
            <div>
              <div class="inv-label">Pontos restantes</div>
              <div style="font-size:12px; color:var(--color-text-muted)">
                ${zeros > 0 ? '1 atributo reduzido para 0 (+1 pt aplicado)' : 'Você pode zerar 1 atributo para +1 pt'}
              </div>
            </div>
            <span class="points-counter-val ${remaining < 0 ? 'is-over' : ''}">${remaining}</span>
          </div>

          <div style="display:flex; gap:10px; flex-wrap:wrap">
            <button type="button" class="btn btn-outline" id="btn-reset-attrs">Resetar (1 em tudo)</button>
            <button type="button" class="btn btn-primary" id="btn-next-origin">Próximo: Origem →</button>
          </div>
        </div>

        <div class="pentagram-img-stage is-wizard">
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
            const pos = WIZARD_PENTAGRAM_POS[a.key];
            const val = state.atributos[a.key];
            const canDec = val > 1 || (val === 1 && zeros === 0);
            const canInc = val < 3 && remaining > 0;
            return `
              <div class="wizard-hex-controls" style="left:${pos.left}%; top:${pos.top}%">
                <button type="button" class="wizard-attr-step" data-attr-dec="${a.key}" ${canDec ? '' : 'disabled'} aria-label="Diminuir ${a.nome}">−</button>
                <span class="wizard-attr-num">${val}</span>
                <button type="button" class="wizard-attr-step" data-attr-inc="${a.key}" ${canInc ? '' : 'disabled'} aria-label="Aumentar ${a.nome}">+</button>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    body.querySelectorAll('[data-attr-inc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.attrInc;
        if (state.atributos[k] < 3 && getPointsRemaining() > 0) {
          state.atributos[k] += 1;
          draw();
        }
      });
    });

    body.querySelectorAll('[data-attr-dec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.attrDec;
        const val = state.atributos[k];
        if (val > 1 || (val === 1 && getZerosCount() === 0)) {
          state.atributos[k] -= 1;
          draw();
        }
      });
    });

    body.querySelector('#btn-reset-attrs').addEventListener('click', () => {
      state.atributos = { agi: 1, for: 1, int: 1, pre: 1, vig: 1 };
      draw();
    });

    body.querySelector('#btn-next-origin').addEventListener('click', () => {
      state.step = 2;
      draw();
    });
  };

  /* ---------------- ETAPA 2: ORIGEM ---------------- */
  const renderStepOrigem = (body) => {
    body.innerHTML = `
      <div class="wizard-intro">
        <p>O que seu personagem fazia antes de se envolver com o paranormal e ingressar na Ordem da Realidade? A origem representa como a vida pregressa influencia sua carreira de investigador.</p>
        <p><strong>Ao escolher uma origem, você recebe duas perícias treinadas e um poder da origem.</strong></p>
        <p style="font-size:12px; color:var(--color-text-muted)">Perícias concedidas e o poder da origem serão adicionados automaticamente ao finalizar a criação.</p>
      </div>

      <div class="tab-toolbar" style="margin-bottom:0">
        <input
          type="search"
          id="wizard-origin-search"
          value="${escapeHtml(state.originSearch)}"
          placeholder="Buscar origem, perícia ou poder..."
          aria-label="Buscar origem"
        />
        ${state.origem ? `<span class="badge badge-accent">Selecionada: ${escapeHtml(state.origem.nome)}</span>` : ''}
      </div>

      <div class="origin-accordion-list" id="wizard-origin-list"></div>
    `;

    const listEl = body.querySelector('#wizard-origin-list');
    const searchEl = body.querySelector('#wizard-origin-search');

    const drawOrigins = () => {
      const q = state.originSearch.trim().toLowerCase();
      const filtered = q
        ? origens.filter((o) =>
            `${o.nome} ${o.descricao} ${o.periciasTexto} ${o.poder} ${o.poderDescricao}`
              .toLowerCase()
              .includes(q)
          )
        : origens;

      if (!filtered.length) {
        listEl.innerHTML = '<div class="empty-state">Nenhuma origem encontrada para essa busca.</div>';
        return;
      }

      listEl.innerHTML = filtered
        .map((o, idx) => {
          const isOpen = state.expandedOrigins.has(o.nome);
          const isSelected = state.origem?.nome === o.nome;
          const bodyId = `wizard-origin-body-${idx}`;
          return `
            <article class="origin-card ${isOpen ? 'open' : ''} ${isSelected ? 'is-selected' : ''}" data-origin-name="${escapeHtml(o.nome)}">
              <div class="origin-card-head">
                <button
                  type="button"
                  class="item-card-title-wrap accordion-trigger"
                  data-origin-toggle
                  aria-expanded="${isOpen ? 'true' : 'false'}"
                  aria-controls="${bodyId}"
                >
                  <span class="item-chevron" aria-hidden="true">▼</span>
                  <div>
                    <div class="item-card-title">${escapeHtml(o.nome)}</div>
                    <div class="item-card-sub">
                      <span>${escapeHtml(o.periciasTexto || '')}</span>
                      <span>Poder: <strong>${escapeHtml(o.poder)}</strong></span>
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  class="btn ${isSelected ? 'btn-primary' : 'btn-outline'} btn-sm"
                  data-choose-origin
                >${isSelected ? 'Escolhida ✓' : 'Escolher'}</button>
              </div>
              <div class="origin-card-body" id="${bodyId}">
                <p style="margin:0 0 10px">${escapeHtml(o.descricao || '')}</p>
                <p style="margin:0 0 8px"><span class="origin-highlight">Perícias treinadas.</span> ${escapeHtml(o.periciasTexto || '—')}</p>
                <p style="margin:0"><span class="origin-highlight">${escapeHtml(o.poder)}.</span> ${escapeHtml(o.poderDescricao || '')}</p>
              </div>
            </article>
          `;
        })
        .join('');

      listEl.querySelectorAll('[data-origin-toggle]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const card = btn.closest('.origin-card');
          if (!card) return;
          const name = card.dataset.originName;
          if (state.expandedOrigins.has(name)) state.expandedOrigins.delete(name);
          else state.expandedOrigins.add(name);
          const isOpen = card.classList.toggle('open');
          btn.setAttribute('aria-expanded', String(isOpen));
        });
      });

      listEl.querySelectorAll('[data-choose-origin]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const name = btn.closest('[data-origin-name]').dataset.originName;
          state.origem = origens.find((o) => o.nome === name) || null;
          state.step = 3;
          draw();
        });
      });
    };

    drawOrigins();
    searchEl.addEventListener('input', (e) => {
      state.originSearch = e.target.value;
      drawOrigins();
    });
  };

  /* ---------------- ETAPA 3: CLASSE ---------------- */
  const renderStepClasse = (body) => {
    const mainClasses = ['Combatente', 'Especialista', 'Ocultista'];

    body.innerHTML = `
      <div class="wizard-intro">
        <p>Sua classe indica o treinamento que você recebeu na Ordem para enfrentar os perigos do Outro Lado. Em termos de jogo, define seu papel no grupo de investigadores, seus pontos iniciais e habilidades de classe.</p>
        <p style="font-size:12px; color:var(--color-text-muted)">Perícias concedidas automaticamente e habilidades iniciais serão aplicadas na ficha ao finalizar.</p>
      </div>

      <div class="mundano-banner">
        <span>Como uma alternativa, você pode não escolher uma classe e começar como uma pessoa comum (NEX 0%).</span>
        <button
          type="button"
          class="btn ${state.classe === 'Mundano' ? 'btn-primary' : 'btn-outline'}"
          data-choose-class="Mundano"
        >${state.classe === 'Mundano' ? 'Mundano ✓' : 'Começar como Mundano'}</button>
      </div>

      <div class="classes-grid">
        ${mainClasses
          .map((key) => {
            const cls = CLASSES[key];
            const isSelected = state.classe === key;
            const poderNames = cls.habilidadesIniciais.map((h) => h.nome).join(', ');
            return `
              <article class="class-card ${isSelected ? 'is-selected' : ''}">
                <div class="class-card-header">
                  <h2>${escapeHtml(cls.nome)}</h2>
                  ${isSelected ? '<span class="badge badge-accent">Selecionada</span>' : ''}
                </div>
                <div class="class-card-scroll">
                  <p><strong>${escapeHtml(cls.resumo)}</strong></p>
                  ${cls.descricao.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}
                  <div class="class-specs">
                    <div><strong class="origin-highlight">PV Inicial:</strong> ${cls.pvInicial} + VIG (+${cls.pvPorNex} + VIG por NEX)</div>
                    <div><strong class="origin-highlight">PE Inicial:</strong> ${cls.peInicial} + PRE (+${cls.pePorNex} + PRE por NEX)</div>
                    <div><strong class="origin-highlight">SAN Inicial:</strong> ${cls.sanInicial} (+${cls.sanPorNex} por NEX)</div>
                    <div><strong class="origin-highlight">Proficiências:</strong> ${escapeHtml(cls.proficiencias)}</div>
                    <div><strong class="origin-highlight">Perícias:</strong> ${escapeHtml(cls.periciasResumo)}</div>
                    <div><strong class="origin-highlight">NEX 5%:</strong> ${escapeHtml(poderNames)}</div>
                  </div>
                </div>
                <div class="class-card-footer">
                  <button
                    type="button"
                    class="btn ${isSelected ? 'btn-primary' : 'btn-outline'}"
                    data-choose-class="${key}"
                  >${isSelected ? 'Escolhida ✓' : 'Escolher'}</button>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `;

    body.querySelectorAll('[data-choose-class]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.classe = btn.dataset.chooseClass;
        state.step = 4;
        draw();
      });
    });
  };

  /* ---------------- ETAPA 4: TOQUES FINAIS ---------------- */
  const renderStepFinal = (body) => {
    const chosenClass = state.classe || 'Combatente';
    const chosenOrigin = state.origem || origens[0] || { nome: 'Investigador', pericias: [] };
    const previewAgent = createNewAgentData({
      classe: chosenClass,
      origem: chosenOrigin.nome,
      atributos: state.atributos,
      periciasOrigem: chosenOrigin.pericias || [],
    });
    const max = calcRecursosMax(previewAgent);

    body.innerHTML = `
      <div class="wizard-intro">
        <p>Até aqui, você definiu as características mecânicas de sua ficha — mas um bom personagem é mais do que apenas números. Agora, vamos trabalhar na descrição de seu agente, definindo aspectos como nome, aparência, personalidade e objetivo.</p>
      </div>

      <form id="wizard-final-form" class="wizard-final-card">
        <div class="wizard-final-top">
          <div class="wizard-summary-chips">
            <span class="badge badge-accent">${escapeHtml(chosenClass)} (NEX ${previewAgent.nex}%)</span>
            <span class="badge">${escapeHtml(chosenOrigin.nome)}</span>
            <span class="badge">PV ${max.pvMax} · SAN ${max.sanMax} · PE ${max.peMax}</span>
            <span class="badge">AGI ${state.atributos.agi} · FOR ${state.atributos.for} · INT ${state.atributos.int} · PRE ${state.atributos.pre} · VIG ${state.atributos.vig}</span>
          </div>
          <button type="submit" class="btn btn-primary">Finalizar</button>
        </div>

        <div class="form-grid">
          <div class="form-group full">
            <label class="form-label">Ícone / Portrait do Personagem (opcional)</label>
            <div style="display:flex; align-items:center; gap:14px; flex-wrap:wrap">
              <div
                id="wf-portrait-preview"
                class="agent-avatar"
                style="width:68px; height:68px; font-size:22px; border-radius:var(--radius-md)"
              >
                ${
                  sanitizeImageUrl(state.final.portrait_url)
                    ? `<img src="${escapeHtml(sanitizeImageUrl(state.final.portrait_url))}" alt="Ícone do agente" />`
                    : escapeHtml(getInitials(state.final.nome || 'AG'))
                }
              </div>
              <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center">
                <button type="button" class="btn btn-outline btn-sm" id="wf-btn-upload">Escolher imagem</button>
                ${sanitizeImageUrl(state.final.portrait_url) ? '<button type="button" class="btn btn-ghost btn-sm" id="wf-btn-clear-img">Remover</button>' : ''}
                <input type="file" id="wf-file-input" accept="${ALLOWED_IMAGE_MIME_TYPES.join(',')}" class="hidden" />
                <span style="font-size:11px; color:var(--color-text-muted)">PNG, JPEG ou WebP</span>
              </div>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="wf-nome">Personagem *</label>
            <input id="wf-nome" name="nome" type="text" value="${escapeHtml(state.final.nome)}" placeholder="Nome do personagem" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="wf-jogador">Jogador</label>
            <input id="wf-jogador" name="jogador" type="text" value="${escapeHtml(state.final.jogador)}" placeholder="Nome do jogador" />
          </div>
          <div class="form-group full">
            <label class="form-label" for="wf-aparencia">Aparência</label>
            <textarea id="wf-aparencia" name="aparencia" placeholder="Nome completo, gênero, idade, descrição física...">${escapeHtml(state.final.aparencia)}</textarea>
          </div>
          <div class="form-group full">
            <label class="form-label" for="wf-personalidade">Personalidade</label>
            <textarea id="wf-personalidade" name="personalidade" placeholder="Traços marcantes, opiniões, ideais...">${escapeHtml(state.final.personalidade)}</textarea>
          </div>
          <div class="form-group full">
            <label class="form-label" for="wf-historico">Histórico</label>
            <textarea id="wf-historico" name="historico" placeholder="Infância, relação com a família, contato com o Paranormal, eventos bons e ruins...">${escapeHtml(state.final.historico)}</textarea>
          </div>
          <div class="form-group full">
            <label class="form-label" for="wf-objetivo">Objetivo</label>
            <textarea id="wf-objetivo" name="objetivo" placeholder="Por que ele faz parte da Ordem? Por que luta contra o Outro Lado?">${escapeHtml(state.final.objetivo)}</textarea>
          </div>
        </div>
      </form>
    `;

    const form = body.querySelector('#wizard-final-form');

    // Upload e recorte 1:1 de imagem na etapa 4 (com guarda contra navegação obsoleta)
    const fileInput = body.querySelector('#wf-file-input');
    const isStepFinalStale = () => isStale() || state.step !== 4 || !form.isConnected;

    body.querySelector('#wf-btn-upload')?.addEventListener('click', () => {
      fileInput.value = '';
      fileInput.click();
    });
    fileInput?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      void openImageCropModal(file, {
        isStale: isStepFinalStale,
        onConfirm: (croppedDataUrl) => {
          if (isStepFinalStale()) return true;
          state.final.portrait_url = sanitizeImageUrl(croppedDataUrl);
          draw();
          return true;
        },
      });
    });
    body.querySelector('#wf-btn-clear-img')?.addEventListener('click', () => {
      state.final.portrait_url = '';
      draw();
    });

    // Preserva os campos se o usuário voltar no stepper antes de finalizar
    form.querySelectorAll('input:not([type="file"]), textarea').forEach((el) => {
      el.addEventListener('input', () => {
        state.final[el.name] = el.value;
      });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = form.querySelector('button[type="submit"]');
      await runWithButtonLock(submitBtn, () =>
        runWithKeyLock('wizard:create-agent', async () => {
          const fd = new FormData(form);
          const clsObj = CLASSES[chosenClass] || CLASSES.Combatente;

          const payload = createNewAgentData({
            nome: String(fd.get('nome') || 'Novo Agente'),
            jogador: String(fd.get('jogador') || ''),
            origem: chosenOrigin.nome,
            classe: chosenClass,
            atributos: state.atributos,
            periciasOrigem: chosenOrigin.pericias || [],
            descricao: {
              anotacoes: '',
              aparencia: String(fd.get('aparencia') || ''),
              personalidade: String(fd.get('personalidade') || ''),
              historico: String(fd.get('historico') || ''),
              objetivo: String(fd.get('objetivo') || ''),
            },
          });
          payload.portrait_url = sanitizeImageUrl(state.final.portrait_url || '');

          try {
            const created = await repository.createAgente(payload);

            // Poder da Origem
            if (chosenOrigin?.poder) {
              await repository.createHabilidade(created.id, {
                nome: chosenOrigin.poder,
                fonte: 'oficial',
                categoria: 'Origem',
                descricao: chosenOrigin.poderDescricao || `Poder da origem ${chosenOrigin.nome}.`,
                imagem_url: '',
              });
            }

            // Habilidades iniciais da Classe (NEX 5% ou Mundano NEX 0%)
            for (const hab of clsObj.habilidadesIniciais || []) {
              await repository.createHabilidade(created.id, {
                nome: hab.nome,
                fonte: 'oficial',
                categoria: hab.categoria,
                descricao: hab.descricao,
                imagem_url: '',
              });
            }

            window.location.hash = `#/agente/${encodeURIComponent(created.id)}`;
          } catch (err) {
            showErrorToast(err.message || 'Não foi possível criar o agente.', 'Erro ao Salvar');
          }
        })
      );
    });
  };

  draw();
}
