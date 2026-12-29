/**
 * Motor de Modificações, Maldições (v1.3), Compatibilidade Estrita e Polimento de Inventário
 */

const ALCANCE_STEPS = ['Curto', 'Médio', 'Longo', 'Extremo'];

function normStr(val) {
  return String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Mapa síncrono de efeitos mecânicos das Modificações e Maldições oficiais v1.3.
 * Permite cálculos determinísticos a partir dos valores BASE do item sem depender de fetch assíncrono.
 */
export const MELHORIAS_META = {
  // --- Modificações Armas CaC / Disparo / Fogo ---
  certeira: { nome: 'Certeira', kind: 'modificacao', elemento: null, ataqueBonus: 2 },
  cruel: { nome: 'Cruel', kind: 'modificacao', elemento: null, danoBonus: 2 },
  discreta_arma: { nome: 'Discreta', kind: 'modificacao', elemento: null, espacosDelta: -1 },
  perigosa: { nome: 'Perigosa', kind: 'modificacao', elemento: null, margemBonus: 2 },
  tatica: { nome: 'Tática', kind: 'modificacao', elemento: null },
  alongada: { nome: 'Alongada', kind: 'modificacao', elemento: null, ataqueBonus: 2 },
  calibre_grosso: { nome: 'Calibre Grosso', kind: 'modificacao', elemento: null, extraDice: 1 },
  compensador: { nome: 'Compensador', kind: 'modificacao', elemento: null },
  ferrolho_automatico: { nome: 'Ferrolho Automático', kind: 'modificacao', elemento: null },
  mira_laser: { nome: 'Mira Laser', kind: 'modificacao', elemento: null, margemBonus: 2 },
  mira_telescopica: { nome: 'Mira Telescópica', kind: 'modificacao', elemento: null, alcanceStep: 1 },
  silenciador: { nome: 'Silenciador', kind: 'modificacao', elemento: null },
  visao_de_calor: { nome: 'Visão de Calor', kind: 'modificacao', elemento: null },

  // --- Modificações Munições ---
  dum_dum: { nome: 'Dum Dum', kind: 'modificacao', elemento: null, critMultBonus: 1 },
  explosiva: { nome: 'Explosiva', kind: 'modificacao', elemento: null, danoExtra: { dano: '2d6', tipo: 'Impacto', critMult: false } },

  // --- Modificações Proteções ---
  antibombas: { nome: 'Antibombas', kind: 'modificacao', elemento: null },
  blindada: { nome: 'Blindada', kind: 'modificacao', elemento: null, espacosDelta: 1 },
  discreta_protecao: { nome: 'Discreta', kind: 'modificacao', elemento: null, espacosDelta: -1 },
  reforcada: { nome: 'Reforçada', kind: 'modificacao', elemento: null, defesaBonus: 2, espacosDelta: 1 },

  // --- Modificações Acessórios ---
  aprimorado: { nome: 'Aprimorado', kind: 'modificacao', elemento: null },
  discreto_acessorio: { nome: 'Discreto', kind: 'modificacao', elemento: null, espacosDelta: -1 },
  funcao_adicional: { nome: 'Função Adicional', kind: 'modificacao', elemento: null },
  instrumental: { nome: 'Instrumental', kind: 'modificacao', elemento: null },

  // --- Maldições Armas ---
  antielemento: { nome: 'Antielemento', kind: 'maldicao', elemento: 'Conhecimento' },
  ritualistica: { nome: 'Ritualística', kind: 'maldicao', elemento: 'Conhecimento' },
  senciente: { nome: 'Senciente', kind: 'maldicao', elemento: 'Conhecimento' },
  empuxo: { nome: 'Empuxo', kind: 'maldicao', elemento: 'Energia' },
  energetica: { nome: 'Energética', kind: 'maldicao', elemento: 'Energia' },
  vibrante: { nome: 'Vibrante', kind: 'maldicao', elemento: 'Energia' },
  consumidora: { nome: 'Consumidora', kind: 'maldicao', elemento: 'Morte' },
  erosiva: { nome: 'Erosiva', kind: 'maldicao', elemento: 'Morte', danoExtra: { dano: '1d8', tipo: 'Morte', critMult: false } },
  repulsora: { nome: 'Repulsora', kind: 'maldicao', elemento: 'Morte', defesaPassiva: 2 },
  lancinante: { nome: 'Lancinante', kind: 'maldicao', elemento: 'Sangue', danoExtra: { dano: '1d8', tipo: 'Sangue', critMult: true } },
  predadora: { nome: 'Predadora', kind: 'maldicao', elemento: 'Sangue', dobraMargem: true, alcanceStepDistancia: 1 },
  sanguinaria: { nome: 'Sanguinária', kind: 'maldicao', elemento: 'Sangue' },

  // --- Maldições Proteções ---
  abascanta: { nome: 'Abascanta', kind: 'maldicao', elemento: 'Conhecimento' },
  profetica: { nome: 'Profética', kind: 'maldicao', elemento: 'Conhecimento' },
  sombria: { nome: 'Sombria', kind: 'maldicao', elemento: 'Conhecimento', periciasBonus: { furtividade: 5 } },
  cinetica: { nome: 'Cinética', kind: 'maldicao', elemento: 'Energia', defesaBonus: 2 },
  lepida: { nome: 'Lépida', kind: 'maldicao', elemento: 'Energia', periciasBonus: { atletismo: 10 }, deslocamentoExtra: 3 },
  voltaica: { nome: 'Voltaica', kind: 'maldicao', elemento: 'Energia' },
  letargica: { nome: 'Letárgica', kind: 'maldicao', elemento: 'Morte', defesaBonus: 2 },
  repulsiva: { nome: 'Repulsiva', kind: 'maldicao', elemento: 'Morte' },
  regenerativa: { nome: 'Regenerativa', kind: 'maldicao', elemento: 'Sangue' },
  sadica: { nome: 'Sádica', kind: 'maldicao', elemento: 'Sangue' },

  // --- Maldições Acessórios ---
  carisma: { nome: 'Carisma', kind: 'maldicao', elemento: 'Conhecimento', atributoBonus: { pre: 1 } },
  conjuracao: { nome: 'Conjuração', kind: 'maldicao', elemento: 'Conhecimento' },
  escudo_mental: { nome: 'Escudo Mental', kind: 'maldicao', elemento: 'Conhecimento' },
  reflexao: { nome: 'Reflexão', kind: 'maldicao', elemento: 'Conhecimento' },
  sagacidade: { nome: 'Sagacidade', kind: 'maldicao', elemento: 'Conhecimento', atributoBonus: { int: 1 } },
  defesa_acessorio: { nome: 'Defesa', kind: 'maldicao', elemento: 'Energia', defesaPassiva: 5 },
  destreza: { nome: 'Destreza', kind: 'maldicao', elemento: 'Energia', atributoBonus: { agi: 1 } },
  potencia: { nome: 'Potência', kind: 'maldicao', elemento: 'Energia', dtBonus: 1 },
  esforco_adicional: { nome: 'Esforço Adicional', kind: 'maldicao', elemento: 'Morte', peBonus: 5 },
  disposicao: { nome: 'Disposição', kind: 'maldicao', elemento: 'Sangue', atributoBonus: { vig: 1 } },
  pujanca: { nome: 'Pujança', kind: 'maldicao', elemento: 'Sangue', atributoBonus: { for: 1 } },
  vitalidade: { nome: 'Vitalidade', kind: 'maldicao', elemento: 'Sangue', pvBonus: 15 },
  protecao_elemental: { nome: 'Proteção Elemental', kind: 'maldicao', elemento: 'Varia' },
};

let cachedCatalog = null;
let cachedCatalogMap = null;

export async function loadMelhoriasCatalog() {
  if (cachedCatalog) return cachedCatalog;
  try {
    const res = await fetch('./data/melhorias.json');
    cachedCatalog = await res.json();
    cachedCatalogMap = new Map(cachedCatalog.map((m) => [m.id, m]));
  } catch {
    cachedCatalog = [];
    cachedCatalogMap = new Map();
  }
  return cachedCatalog;
}

export function getMelhoriaDetails(id) {
  if (cachedCatalogMap && cachedCatalogMap.has(id)) {
    return cachedCatalogMap.get(id);
  }
  const meta = MELHORIAS_META[id];
  if (!meta) return null;
  return {
    id,
    nome: meta.nome,
    kind: meta.kind,
    elemento: meta.elemento || null,
    descricao: '',
  };
}

export function renderMelhoriasAplicadasHtml(melhoriasIds, escapeHtml) {
  const ids = normalizeItemMelhorias(melhoriasIds);
  if (!ids.length) return '';

  const cards = ids
    .map((id) => {
      const m = getMelhoriaDetails(id);
      if (!m) return '';
      const isMaldicao = m.kind === 'maldicao';
      const elemNorm = m.elemento ? normStr(m.elemento) : '';
      const borderCls = isMaldicao && elemNorm ? `elem-${elemNorm}` : 'is-mod';
      const badgeHtml = isMaldicao && m.elemento
        ? `<span class="melhoria-elem-badge elem-${elemNorm}">${escapeHtml(m.elemento)}</span>`
        : `<span class="melhoria-kind-badge">Modificação</span>`;

      return `
        <div class="melhoria-applied-card ${borderCls}">
          <div class="melhoria-applied-head">
            <strong class="melhoria-applied-name">${escapeHtml(m.nome)}</strong>
            ${badgeHtml}
          </div>
          ${m.descricao ? `<p class="melhoria-applied-desc">${escapeHtml(m.descricao)}</p>` : ''}
        </div>
      `;
    })
    .filter(Boolean)
    .join('');

  if (!cards) return '';

  return `
    <div class="melhorias-applied-section">
      <div class="melhorias-applied-heading">Melhorias Aplicadas</div>
      <div class="melhorias-applied-list">${cards}</div>
    </div>
  `;
}

/**
 * Explosivos oficiais com dados/efeitos roláveis em combate.
 */
export function getExplosiveCombatProfile(item) {
  if (!item) return null;
  const nome = normStr(item.nome);
  const sub = normStr(item.subtipo);
  if (!sub.includes('explosiv') && !nome.includes('granada') && !nome.includes('mina antipessoal')) {
    return null;
  }
  if (nome.includes('fragmenta')) {
    return { dano: '8d6', tipo_dano: 'Perfuração', alcance: 'Médio', pericia: 'pontaria', atributo_dano: 'nenhum' };
  }
  if (nome.includes('incendi')) {
    return { dano: '6d6', tipo_dano: 'Fogo', alcance: 'Médio', pericia: 'pontaria', atributo_dano: 'nenhum' };
  }
  if (nome.includes('mina antipessoal')) {
    return { dano: '12d6', tipo_dano: 'Perfuração', alcance: 'Longo', pericia: 'pontaria', atributo_dano: 'nenhum' };
  }
  if (nome.includes('atordoamento')) {
    return { dano: '0', tipo_dano: 'Impacto', alcance: 'Médio', pericia: 'pontaria', atributo_dano: 'nenhum' };
  }
  if (nome.includes('fumaca')) {
    return { dano: '0', tipo_dano: 'Químico', alcance: 'Médio', pericia: 'pontaria', atributo_dano: 'nenhum' };
  }
  return { dano: '6d6', tipo_dano: 'Impacto', alcance: 'Médio', pericia: 'pontaria', atributo_dano: 'nenhum' };
}

export function isExplosiveItem(item) {
  return Boolean(getExplosiveCombatProfile(item));
}

export function isMochilaMilitar(item) {
  return normStr(item?.nome).includes('mochila militar');
}

export function isAcessorioItem(item) {
  if (!item || item.tipo !== 'geral') return false;
  const nome = normStr(item.nome);
  const sub = normStr(item.subtipo);
  return (
    sub.includes('acessorio') ||
    sub.includes('utensilio') ||
    sub.includes('vestimenta') ||
    nome.includes('utensilio') ||
    nome.includes('vestimenta') ||
    nome.includes('kit de pericia')
  );
}

/**
 * Classifica o item para validação estrita de compatibilidade de Modificações e Maldições.
 */
export function classifyItemForMelhorias(item) {
  if (!item) return 'outro';
  const tipo = item.tipo;
  const nome = normStr(item.nome);
  const sub = normStr(item.subtipo);
  const det = item.detalhes || {};

  if (tipo === 'arma') {
    const tipoDano = normStr(det.tipo_dano);
    const municao = normStr(det.municao);
    const pericia = normStr(det.pericia);

    if (
      sub.includes('fogo') ||
      tipoDano.includes('balistico') ||
      municao.includes('bala') ||
      municao.includes('cartucho') ||
      municao.includes('foguete') ||
      municao.includes('combustivel') ||
      nome.includes('pistola') ||
      nome.includes('revolver') ||
      nome.includes('fuzil') ||
      nome.includes('espingarda') ||
      nome.includes('submetralhadora') ||
      nome.includes('metralhadora') ||
      nome.includes('bazuca') ||
      nome.includes('lanca-chamas')
    ) {
      return 'arma_fogo';
    }
    if (
      sub.includes('disparo') ||
      municao.includes('flecha') ||
      nome.includes('arco') ||
      nome.includes('balestra') ||
      nome.includes('besta') ||
      (pericia === 'pontaria' && !sub.includes('corpo a corpo') && !sub.includes('arremesso'))
    ) {
      return 'arma_disparo';
    }
    return 'arma_cac';
  }

  if (tipo === 'municao') {
    if (nome.includes('balas curtas') || nome.includes('balas longas')) {
      return 'municao_balas';
    }
    return 'municao_outra';
  }

  if (tipo === 'protecao') {
    if (nome.includes('escudo')) return 'protecao_escudo';
    if (nome.includes('pesada')) return 'protecao_pesada';
    return 'protecao_leve';
  }

  if (isAcessorioItem(item)) {
    return 'acessorio';
  }

  return 'outro';
}

export function supportsMelhorias(item) {
  const cat = classifyItemForMelhorias(item);
  return cat !== 'outro' && cat !== 'municao_outra';
}

/**
 * Parte 1 — Polimento dos Checkboxes de Habilitar no Inventário:
 * Mostra o checkbox apenas em itens com efeito mecânico ativo na ficha.
 */
export function canItemHaveCheckbox(item) {
  if (!item) return false;
  if (item.tipo === 'arma' || item.tipo === 'protecao' || item.tipo === 'municao') return true;
  if (isExplosiveItem(item)) return true;
  if (isMochilaMilitar(item)) return true;
  if (Number(item.detalhes?.defesa) > 0) return true;
  if (Array.isArray(item.melhorias) && item.melhorias.length > 0) return true;
  if (isAcessorioItem(item)) return true;
  return false;
}

/**
 * Normaliza a lista de melhorias de um item para um array único de IDs válidos.
 */
export function normalizeItemMelhorias(rawList) {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set();
  const out = [];
  for (const entry of rawList) {
    const id = typeof entry === 'string' ? entry.trim() : String(entry?.id || '').trim();
    if (!id || !MELHORIAS_META[id] || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/**
 * Incrementa uma fórmula de dado em +N dados do mesmo tipo (ex.: 2d6 -> 3d6).
 */
export function addDiceSameType(formula, extraCount = 1) {
  if (!extraCount) return String(formula || '1d6');
  return String(formula || '1d6').replace(/(\d+)d(\d+)/i, (_, count, sides) => {
    return `${Number(count) + extraCount}d${sides}`;
  });
}

/**
 * Sobe o alcance em N categorias (Curto -> Médio -> Longo -> Extremo).
 */
export function stepAlcance(alcance, steps = 1) {
  if (!steps) return alcance || '-';
  const raw = String(alcance || '-').trim();
  const idx = ALCANCE_STEPS.findIndex((s) => normStr(s) === normStr(raw));
  if (idx === -1) return raw;
  return ALCANCE_STEPS[Math.min(ALCANCE_STEPS.length - 1, idx + steps)];
}

/**
 * Calcula todos os valores EFETIVOS de um item a partir de seus valores BASE + `item.melhorias`.
 * Nunca altera os campos base salvos, evitando acúmulo de erros ao editar múltiplas vezes.
 */
export function computeItemEffectiveStats(item) {
  const baseCategoria = Math.max(0, Math.min(4, Math.trunc(Number(item?.categoria) || 0)));
  const baseEspacos = Math.max(0, Number(item?.espacos ?? 1) || 0);
  const baseDefesa = Number(item?.detalhes?.defesa) || 0;
  const melhoriasIds = normalizeItemMelhorias(item?.melhorias);
  const itemClass = classifyItemForMelhorias(item);

  let modCount = 0;
  let curseCount = 0;
  let espacosDelta = 0;
  let defesaDelta = 0;
  let ataqueBonus = 0;
  let danoBonus = 0;
  let margemBonus = 0;
  let dobraMargem = false;
  let extraDice = 0;
  let alcanceStep = 0;
  let critMultBonus = 0;
  const danoExtraMelhorias = [];
  const melhoriasInfo = [];

  for (const id of melhoriasIds) {
    const m = MELHORIAS_META[id];
    if (!m) continue;
    melhoriasInfo.push({ id, ...m });
    if (m.kind === 'modificacao') modCount += 1;
    if (m.kind === 'maldicao') curseCount += 1;
    if (m.espacosDelta) espacosDelta += m.espacosDelta;
    if (m.defesaBonus) defesaDelta += m.defesaBonus;
    if (m.ataqueBonus) ataqueBonus += m.ataqueBonus;
    if (m.danoBonus) danoBonus += m.danoBonus;
    if (m.margemBonus) margemBonus += m.margemBonus;
    if (m.dobraMargem) dobraMargem = true;
    if (m.extraDice) extraDice += m.extraDice;
    if (m.alcanceStep) alcanceStep += m.alcanceStep;
    if (m.alcanceStepDistancia && (itemClass === 'arma_fogo' || itemClass === 'arma_disparo')) {
      alcanceStep += m.alcanceStepDistancia;
    }
    if (m.critMultBonus) critMultBonus += m.critMultBonus;
    if (m.danoExtra) {
      danoExtraMelhorias.push({ ...m.danoExtra, fonte: m.nome });
    }
  }

  // Regra oficial v1.3 de Categoria:
  // Cada modificação +1; 1ª maldição +2; cada maldição adicional +1 (teto Cat. IV = 4)
  const catDelta = modCount + (curseCount > 0 ? 2 + (curseCount - 1) : 0);
  const categoriaEfetiva = Math.min(4, baseCategoria + catDelta);

  // Espaços: se base >= 1, reduções deixam mínimo 1 (ex.: Discreta em arma/proteção)
  const minEsp = baseEspacos > 0 ? 1 : 0;
  const espacosEfetivos = Math.max(minEsp, baseEspacos + espacosDelta);

  const defesaEfetiva = baseDefesa + defesaDelta;

  // Arma ou explosivo efetivo (quando aplicável)
  const explosiveProfile = getExplosiveCombatProfile(item);
  const rawBaseDano =
    item?.detalhes?.dano !== undefined && String(item.detalhes.dano).trim() !== ''
      ? item.detalhes.dano
      : explosiveProfile
      ? explosiveProfile.dano
      : '1d6';
  const baseDano = String(rawBaseDano).trim() || '1d6';
  const danoBaseEfetivo = extraDice > 0 ? addDiceSameType(baseDano, extraDice) : baseDano;
  const baseMargem = Math.max(1, Math.min(20, Math.trunc(Number(item?.detalhes?.critico_margem ?? 20) || 20)));
  let margemEfetiva = baseMargem;
  if (dobraMargem) {
    // Ex.: margem 19 (intervalo 2: 19-20) -> intervalo 4 (17-20 => 17); margem 20 (1) -> 19
    const span = Math.max(1, 21 - margemEfetiva);
    margemEfetiva = Math.max(1, 21 - span * 2);
  }
  margemEfetiva = Math.max(1, margemEfetiva - margemBonus);

  const baseMult = Math.max(2, Math.trunc(Number(item?.detalhes?.critico_multiplicador ?? 2) || 2));
  const multEfetivo = baseMult + critMultBonus;
  const rawBaseAlcance =
    item?.detalhes?.alcance !== undefined && String(item.detalhes.alcance).trim() !== ''
      ? item.detalhes.alcance
      : explosiveProfile
      ? explosiveProfile.alcance
      : '-';
  const alcanceEfetivo = stepAlcance(rawBaseAlcance, alcanceStep);

  return {
    melhoriasIds,
    melhoriasInfo,
    modCount,
    curseCount,
    baseCategoria,
    categoriaEfetiva,
    baseEspacos,
    espacosEfetivos,
    baseDefesa,
    defesaEfetiva,
    ataqueBonus,
    danoBonus,
    danoBaseEfetivo,
    margemEfetiva,
    multEfetivo,
    alcanceEfetivo,
    danoExtraMelhorias,
  };
}

/**
 * Calcula passivos globais na ficha a partir de itens EQUIPADOS (incluindo proteções base e melhorias/maldições).
 * Respeita a regra oficial: maldições iguais não se acumulam; RD numérica do mesmo tipo soma entre fontes distintas.
 */
export function calcPassivosItensEquipados(itens = []) {
  const result = {
    defesaExtra: 0,
    deslocamentoExtra: 0,
    pvBonus: 0,
    peBonus: 0,
    dtBonus: 0,
    periciasBonus: {},
    atributosBonus: { agi: 0, for: 0, int: 0, pre: 0, vig: 0 },
    resistenciasMap: {},
    resistenciasNotas: [],
    resistenciasAuto: [],
  };

  const addRd = (tipo, val) => {
    if (!val || val <= 0) return;
    result.resistenciasMap[tipo] = (result.resistenciasMap[tipo] || 0) + val;
  };

  const addNota = (txt) => {
    if (txt && !result.resistenciasNotas.includes(txt)) {
      result.resistenciasNotas.push(txt);
    }
  };

  const appliedCurses = new Set();

  for (const item of itens) {
    if (!item?.equipado) continue;
    const itemClass = classifyItemForMelhorias(item);
    const ids = normalizeItemMelhorias(item.melhorias);

    // RD base da Proteção Pesada (v1.3: Balístico, Corte, Impacto, Perfuração 2; ou 5 se Blindada)
    if (itemClass === 'protecao_pesada') {
      const rdFisica = ids.includes('blindada') ? 5 : 2;
      addRd('Balístico', rdFisica);
      addRd('Corte', rdFisica);
      addRd('Impacto', rdFisica);
      addRd('Perfuração', rdFisica);
    }

    for (const id of ids) {
      const m = MELHORIAS_META[id];
      if (!m) continue;
      if (m.kind === 'maldicao') {
        if (appliedCurses.has(id)) continue;
        appliedCurses.add(id);
      }
      if (m.defesaPassiva) result.defesaExtra += m.defesaPassiva;
      if (m.deslocamentoExtra) result.deslocamentoExtra += m.deslocamentoExtra;
      if (m.pvBonus) result.pvBonus += m.pvBonus;
      if (m.peBonus) result.peBonus += m.peBonus;
      if (m.dtBonus) result.dtBonus += m.dtBonus;
      if (m.periciasBonus) {
        for (const [pid, bonus] of Object.entries(m.periciasBonus)) {
          result.periciasBonus[pid] = (result.periciasBonus[pid] || 0) + bonus;
        }
      }
      if (m.atributoBonus) {
        for (const [attr, bonus] of Object.entries(m.atributoBonus)) {
          result.atributosBonus[attr] = (result.atributosBonus[attr] || 0) + bonus;
        }
      }

      // Resistências de Modificações e Maldições oficiais v1.3
      if (id === 'antibombas') {
        addNota('+5 Resistência vs Área (Antibombas)');
      } else if (id === 'abascanta') {
        addNota('+5 Resistência vs Rituais (Abascanta)');
      } else if (id === 'profetica') {
        addRd('Conhecimento', 10);
      } else if (id === 'cinetica') {
        const rdCin = itemClass === 'protecao_pesada' ? 5 : 2;
        addRd('Dano Geral', rdCin);
      } else if (id === 'voltaica') {
        addRd('Energia', 10);
      } else if (id === 'letargica') {
        addNota(itemClass === 'protecao_pesada' ? 'Ignora Crítico/Furtivo 50% (Letárgica)' : 'Ignora Crítico/Furtivo 25% (Letárgica)');
      } else if (id === 'repulsiva') {
        addRd('Morte', 10);
      } else if (id === 'regenerativa') {
        addRd('Sangue', 10);
      } else if (id === 'escudo_mental') {
        addRd('Mental', 10);
      } else if (id === 'protecao_elemental') {
        addRd('Elemental', 10);
      }
    }
  }

  // Agrupa Balístico/Corte/Impacto/Perfuração quando todos têm o mesmo valor para ficar mais limpo
  const physKeys = ['Balístico', 'Corte', 'Impacto', 'Perfuração'];
  const physVals = physKeys.map((k) => result.resistenciasMap[k] || 0);
  const allPhysSame = physVals[0] > 0 && physVals.every((v) => v === physVals[0]);

  if (allPhysSame) {
    result.resistenciasAuto.push(`Físico (Bal/Cor/Imp/Per) ${physVals[0]}`);
  }
  for (const [tipo, val] of Object.entries(result.resistenciasMap)) {
    if (allPhysSame && physKeys.includes(tipo)) continue;
    result.resistenciasAuto.push(`${tipo} ${val}`);
  }
  for (const nota of result.resistenciasNotas) {
    result.resistenciasAuto.push(nota);
  }

  return result;
}

/**
 * Opções oficiais de munição para dropdown de armas.
 */
export const MUNICOES_OFICIAIS = [
  'Balas Curtas',
  'Balas Longas',
  'Cartuchos',
  'Combustível',
  'Flechas',
  'Foguetes',
];

/**
 * Retorna o tipo de munição exigido por um ataque/arma ('' se não usar munição, ex.: corpo a corpo).
 */
export function getWeaponRequiredAmmo(attack, itens = []) {
  const linkedItem = attack?.source_item_id
    ? itens.find((i) => i.id === attack.source_item_id)
    : null;

  const raw = String(linkedItem?.detalhes?.municao || attack?.municao || '').trim();
  const norm = normStr(raw);
  if (!norm || norm === 'nenhuma' || norm === '-') return '';
  if (norm.includes('curta')) return 'Balas Curtas';
  if (norm.includes('longa')) return 'Balas Longas';
  if (norm.includes('cartucho')) return 'Cartuchos';
  if (norm.includes('combust')) return 'Combustível';
  if (norm.includes('flecha')) return 'Flechas';
  if (norm.includes('foguete')) return 'Foguetes';
  return raw;
}

/**
 * Retorna as munições HABILITADAS (equipadas) no Inventário compatíveis com uma arma que usa munição.
 */
export function getCompatibleEquippedAmmo(attack, itens = []) {
  const requiredAmmo = getWeaponRequiredAmmo(attack, itens);
  if (!requiredAmmo) return [];

  const reqNorm = normStr(requiredAmmo);
  const equippedAmmo = itens.filter((i) => i.tipo === 'municao' && i.equipado);
  if (!equippedAmmo.length) return [];

  return equippedAmmo.filter((m) => {
    const mName = normStr(m.nome);
    if (reqNorm.includes('curta')) return mName.includes('balas curtas');
    if (reqNorm.includes('longa')) return mName.includes('balas longas');
    if (reqNorm.includes('cartucho')) return mName.includes('cartucho');
    if (reqNorm.includes('combust')) return mName.includes('combust');
    if (reqNorm.includes('flecha')) return mName.includes('flecha');
    if (reqNorm.includes('foguete')) return mName.includes('foguete');
    return mName.includes(reqNorm);
  });
}

/**
 * Verifica se duas melhorias são incompatíveis (ex.: Discreta vs Reforçada em proteção,
 * ou elementos opressores em maldições).
 */
export function checkMelhoriaCompatibility(candidate, existingIds = []) {
  if (!candidate) return { ok: false, reason: 'Melhoria inválida.' };
  if (existingIds.includes(candidate.id)) {
    return { ok: false, reason: 'Esta melhoria já está aplicada neste item.' };
  }
  if (Array.isArray(candidate.incompatibleWith)) {
    for (const inc of candidate.incompatibleWith) {
      if (existingIds.includes(inc)) {
        const incName = MELHORIAS_META[inc]?.nome || inc;
        return { ok: false, reason: `Incompatível com ${incName}.` };
      }
    }
  }
  return { ok: true, reason: '' };
}
