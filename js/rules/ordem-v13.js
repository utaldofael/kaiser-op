/**
 * Motor de Regras — Ordem Paranormal RPG v1.3
 * Funções puras para todos os cálculos automáticos da ficha.
 */

import { calcPassivosItensEquipados, computeItemEffectiveStats } from './melhorias.js';

export const NEX_OPTIONS = [
  0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50,
  55, 60, 65, 70, 75, 80, 85, 90, 95, 99,
];

export const CLASSES = {
  Combatente: {
    nome: 'Combatente',
    pvInicial: 20,
    pvPorNex: 4,
    peInicial: 2,
    pePorNex: 2,
    sanInicial: 12,
    sanPorNex: 3,
    proficiencias: 'Armas simples, armas táticas e proteções leves',
    periciasResumo: 'Luta ou Pontaria + Fortitude ou Reflexos + (1 + INT)',
    grauTreinamentoBase: 2,
    trilhas: ['Aniquilador', 'Comandante de Campo', 'Guerreiro', 'Operações Especiais', 'Tropa de Choque'],
    resumo: 'Treinado para lutar com todo tipo de armas, e com a força e a coragem para encarar os perigos de frente. É o tipo de agente que prefere abordagens mais diretas e costuma atirar primeiro e perguntar depois.',
    descricao: [
      'Do mercenário especialista em armas de fogo até o perito em espadas, combatentes apresentam uma gama enorme de habilidades e técnicas especiais que aprimoram sua eficiência no campo de batalha, tornando-os membros essenciais em qualquer missão de extermínio.',
      'Além de treinar seu corpo, o combatente também é perito em liderar seus aliados em batalha e cuidar de seu equipamento de combate, sempre preparado para assumir a linha de frente quando a coisa fica feia.',
    ],
    habilidadesIniciais: [
      {
        nome: 'Ataque Especial',
        categoria: 'Combatente',
        descricao: 'Quando faz um ataque, você pode gastar 2 PE para receber +5 no teste de ataque ou na rolagem de dano. Conforme avança de NEX, pode gastar mais PE para aumentar esse bônus (NEX 25%: 3 PE para +10; NEX 55%: 4 PE para +15; NEX 85%: 5 PE para +20).',
      },
    ],
  },
  Especialista: {
    nome: 'Especialista',
    pvInicial: 16,
    pvPorNex: 3,
    peInicial: 3,
    pePorNex: 3,
    sanInicial: 16,
    sanPorNex: 4,
    proficiencias: 'Armas simples e proteções leves',
    periciasResumo: '(7 + INT) perícias à escolha',
    grauTreinamentoBase: 5,
    trilhas: ['Atirador de Elite', 'Infiltrador', 'Médico de Campo', 'Negociador', 'Técnico'],
    resumo: 'Um agente que confia mais em esperteza do que em força bruta. Um especialista se vale de conhecimento técnico, raciocínio rápido ou mesmo lábia para resolver mistérios e enfrentar o paranormal.',
    descricao: [
      'Cientistas, inventores, pesquisadores e técnicos de vários tipos são exemplos de especialistas, que são tão variados quanto as áreas do conhecimento e da tecnologia. Alguns ainda preferem estudar engenharia social e se tornam excelentes espiões infiltrados, ou mesmo estudam técnicas especiais de combate como artes marciais e tiro à distância.',
      'O que une todos os especialistas é sua incrível capacidade de aprender e improvisar usando seu intelecto e conhecimento avançado, que pode tirar o grupo todo dos mais diversos tipos de enrascadas.',
    ],
    habilidadesIniciais: [
      {
        nome: 'Eclético',
        categoria: 'Especialista',
        descricao: 'Quando faz um teste de uma perícia, você pode gastar 2 PE para receber os benefícios de ser treinado nesta perícia.',
      },
      {
        nome: 'Perito',
        categoria: 'Especialista',
        descricao: 'Escolha duas perícias nas quais você é treinado (exceto Luta e Pontaria). Quando faz um teste de uma dessas perícias, pode gastar 2 PE para somar +1d6 no resultado do teste (NEX 25%: 3 PE/+1d8; NEX 55%: 4 PE/+1d10; NEX 85%: 5 PE/+1d12).',
      },
    ],
  },
  Ocultista: {
    nome: 'Ocultista',
    pvInicial: 12,
    pvPorNex: 2,
    peInicial: 4,
    pePorNex: 4,
    sanInicial: 20,
    sanPorNex: 5,
    proficiencias: 'Armas simples',
    periciasResumo: 'Ocultismo + Vontade + (3 + INT)',
    grauTreinamentoBase: 3,
    trilhas: ['Conduíte', 'Flagelador', 'Graduado', 'Intuitivo', 'Lâmina Paranormal'],
    resumo: 'O Outro Lado é misterioso, perigoso e, de certa forma, cativante. Muitos estudiosos das entidades se perdem em seus reinos obscuros em busca de poder, mas existem aqueles que visam compreender e dominar os mistérios paranormais para usá-los para combater o próprio Outro Lado.',
    descricao: [
      'Esse tipo de agente não é apenas um conhecedor do oculto, como também possui talento para se conectar com elementos paranormais.',
      'Ao contrário da crendice popular, ocultistas não são intrinsecamente malignos. Para a Ordem, o Paranormal é uma força que pode ser usada para os mais diversos propósitos, de acordo com a intenção de seu usuário. Entretanto, o Outro Lado cobra um preço alto da mente de quem o manipula.',
    ],
    habilidadesIniciais: [
      {
        nome: 'Escolhido pelo Outro Lado',
        categoria: 'Ocultista',
        descricao: 'Você teve uma experiência paranormal e foi marcado pelo Outro Lado, absorvendo o conhecimento e poder necessários para realizar rituais. Você pode lançar rituais de 1º círculo (2º em NEX 25%, 3º em NEX 55%, 4º em NEX 85%). Começa com três rituais de 1º círculo e aprende um ritual adicional a cada aumento de NEX.',
      },
    ],
  },
  Mundano: {
    nome: 'Mundano',
    pvInicial: 8,
    pvPorNex: 0,
    peInicial: 1,
    pePorNex: 0,
    sanInicial: 8,
    sanPorNex: 0,
    proficiencias: 'Nenhuma',
    periciasResumo: '(1 + INT) perícias à escolha',
    grauTreinamentoBase: 0,
    trilhas: [],
    resumo: 'Uma pessoa comum (NEX 0%) que ainda não recebeu treinamento formal da Ordo Realitas nem teve contato profundo com o Outro Lado.',
    descricao: [
      'Ideal para campanhas introdutórias onde os personagens descobrem o paranormal durante a própria história antes de escolherem sua classe em NEX 5%.',
    ],
    habilidadesIniciais: [
      {
        nome: 'Empenho',
        categoria: 'Geral',
        descricao: 'Você pode não ter treinamento especial, mas compensa com esforço e dedicação. Quando faz um teste de perícia, você pode gastar 1 PE para receber +2 nesse teste.',
      },
    ],
  },
};

export const ATRIBUTOS_META = [
  { key: 'agi', sigla: 'AGI', nome: 'Agilidade' },
  { key: 'for', sigla: 'FOR', nome: 'Força' },
  { key: 'int', sigla: 'INT', nome: 'Intelecto' },
  { key: 'pre', sigla: 'PRE', nome: 'Presença' },
  { key: 'vig', sigla: 'VIG', nome: 'Vigor' },
];

/**
 * 28 Perícias oficiais de Ordem Paranormal v1.3
 * carga: true (+) sofre penalidade de carga (-5 em sobrecarga)
 * somenteTreinada: true (*) somente treinada
 */
export const PERICIAS_LIST = [
  { id: 'acrobacia', nome: 'Acrobacia', atributo: 'agi', carga: true, somenteTreinada: false },
  { id: 'adestramento', nome: 'Adestramento', atributo: 'pre', carga: false, somenteTreinada: true },
  { id: 'artes', nome: 'Artes', atributo: 'pre', carga: false, somenteTreinada: true },
  { id: 'atletismo', nome: 'Atletismo', atributo: 'for', carga: false, somenteTreinada: false },
  { id: 'atualidades', nome: 'Atualidades', atributo: 'int', carga: false, somenteTreinada: false },
  { id: 'ciencias', nome: 'Ciências', atributo: 'int', carga: false, somenteTreinada: true },
  { id: 'crime', nome: 'Crime', atributo: 'agi', carga: true, somenteTreinada: true },
  { id: 'diplomacia', nome: 'Diplomacia', atributo: 'pre', carga: false, somenteTreinada: false },
  { id: 'enganacao', nome: 'Enganação', atributo: 'pre', carga: false, somenteTreinada: false },
  { id: 'fortitude', nome: 'Fortitude', atributo: 'vig', carga: false, somenteTreinada: false },
  { id: 'furtividade', nome: 'Furtividade', atributo: 'agi', carga: true, somenteTreinada: false },
  { id: 'iniciativa', nome: 'Iniciativa', atributo: 'agi', carga: false, somenteTreinada: false },
  { id: 'intimidacao', nome: 'Intimidação', atributo: 'pre', carga: false, somenteTreinada: false },
  { id: 'intuicao', nome: 'Intuição', atributo: 'pre', carga: false, somenteTreinada: false },
  { id: 'investigacao', nome: 'Investigação', atributo: 'int', carga: false, somenteTreinada: false },
  { id: 'luta', nome: 'Luta', atributo: 'for', carga: false, somenteTreinada: false },
  { id: 'medicina', nome: 'Medicina', atributo: 'int', carga: false, somenteTreinada: false },
  { id: 'ocultismo', nome: 'Ocultismo', atributo: 'int', carga: false, somenteTreinada: true },
  { id: 'percepcao', nome: 'Percepção', atributo: 'pre', carga: false, somenteTreinada: false },
  { id: 'pilotagem', nome: 'Pilotagem', atributo: 'agi', carga: false, somenteTreinada: true },
  { id: 'pontaria', nome: 'Pontaria', atributo: 'agi', carga: false, somenteTreinada: false },
  { id: 'profissao', nome: 'Profissão', atributo: 'int', carga: false, somenteTreinada: true },
  { id: 'reflexos', nome: 'Reflexos', atributo: 'agi', carga: false, somenteTreinada: false },
  { id: 'religiao', nome: 'Religião', atributo: 'pre', carga: false, somenteTreinada: true },
  { id: 'sobrevivencia', nome: 'Sobrevivência', atributo: 'int', carga: false, somenteTreinada: false },
  { id: 'tatica', nome: 'Tática', atributo: 'int', carga: false, somenteTreinada: true },
  { id: 'tecnologia', nome: 'Tecnologia', atributo: 'int', carga: false, somenteTreinada: true },
  { id: 'vontade', nome: 'Vontade', atributo: 'pre', carga: false, somenteTreinada: false },
];

export const TREINO_OPTIONS = [
  { value: 0, label: '0 (Destr.)' },
  { value: 5, label: '+5 (Trein.)' },
  { value: 10, label: '+10 (Vet.)' },
  { value: 15, label: '+15 (Exp.)' },
];

/**
 * Tabela 3.1 — Patentes da Ordo Realitas (v1.3)
 */
export const PATENTES = [
  { minPrestigio: 200, nome: 'Agente de Elite', credito: 'Ilimitado', limites: [3, 3, 3, 2] },
  { minPrestigio: 100, nome: 'Oficial de Operações', credito: 'Alto', limites: [3, 3, 2, 1] },
  { minPrestigio: 50, nome: 'Agente Especial', credito: 'Médio', limites: [3, 2, 1, 0] },
  { minPrestigio: 20, nome: 'Operador', credito: 'Médio', limites: [3, 1, 0, 0] },
  { minPrestigio: 0, nome: 'Recruta', credito: 'Baixo', limites: [2, 0, 0, 0] },
];

export const CREDITO_OPCOES = ['Baixo', 'Médio', 'Alto', 'Ilimitado'];

export const TIPOS_DANO_GRUPOS = [
  { label: 'Físicos', opcoes: ['Balístico', 'Corte', 'Impacto', 'Perfuração'] },
  { label: 'Elementais / Mundanos', opcoes: ['Fogo', 'Frio', 'Eletricidade', 'Químico', 'Mental'] },
  { label: 'Paranormais', opcoes: ['Conhecimento', 'Energia', 'Morte', 'Sangue', 'Medo'] },
];

export const TIPOS_DANO_OFICIAIS = TIPOS_DANO_GRUPOS.flatMap((g) => g.opcoes);

export function renderTipoDanoOptions(selected = 'Corte') {
  const selNorm = normalizeRuleText(selected || 'Corte');
  return TIPOS_DANO_GRUPOS.map(
    (g) =>
      `<optgroup label="${g.label}">${g.opcoes
        .map(
          (op) =>
            `<option value="${op}" ${normalizeRuleText(op) === selNorm ? 'selected' : ''}>${op}</option>`
        )
        .join('')}</optgroup>`
  ).join('');
}

export const RITUAL_CUSTO_PE = {
  1: 1,
  2: 3,
  3: 6,
  4: 10,
};

export const MEDO_SAN_PERMANENTE = {
  base: 1,
  discente: 2,
  verdadeiro: 3,
};

/**
 * Regra oficial "Invocando o Medo" (Ordem Paranormal v1.3):
 * Conjurar um ritual de Medo sempre causa perda obrigatória de:
 * - SAN atual igual ao custo em PE da versão conjurada
 * - SAN permanente: 1 (Normal), 2 (Discente) ou 3 (Verdadeiro)
 */
export function calcCustoInvocandoMedo(costPe, mode = 'base') {
  const sanAtualLoss = Math.max(0, Math.trunc(Number(costPe) || 0));
  const sanPermanenteLoss = MEDO_SAN_PERMANENTE[mode] ?? 1;
  return {
    sanAtualLoss,
    sanPermanenteLoss,
  };
}

/**
 * Nível de exposição N: 0% ou 5% -> 1, 10% -> 2, ..., 95% -> 19, 99% -> 20
 */
export function calcNivelExposicao(nex) {
  const n = Number(nex);
  if (Number.isNaN(n) || n <= 5) return 1;
  if (n >= 99) return 20;
  return Math.max(1, Math.floor(n / 5));
}

export function calcPePorTurno(nex) {
  return calcNivelExposicao(nex);
}

/**
 * Calcula todos os bônus passivos automáticos provenientes de:
 * - Habilidades de Trilha (ex: Casca Grossa, Inventário Otimizado, Iniciativa Aprimorada, Rituais Eficientes, Mente Sã, Inabalável, Inquebrável)
 * - Poderes Paranormais com suporte a Afinidade (ex: Sangue de Ferro, Potencial Aprimorado, Encarar a Morte, Visão do Oculto, Sensitivo, Precognição, Resistir a <Elemento>)
 * - Poderes de Origem / Classe passivos (ex: Calejado, Cicatrizes Psicológicas, Patrulha, Reflexos Defensivos, Dedicação)
 */
export function calcPassivosHabilidades(agente, habilidades = []) {
  const n = agente.classe === 'Mundano' || Number(agente.nex) === 0 ? 0 : calcNivelExposicao(agente.nex);
  const vig = Number(agente.atributos?.vig ?? 1);
  const intAttr = Number(agente.atributos?.int ?? 1);
  const pre = Number(agente.atributos?.pre ?? 1);

  const bonus = {
    pvExtra: 0,
    peExtra: 0,
    sanExtra: 0,
    metadeSanInicial: false,
    peTurnoExtra: 0,
    peTurnoRituaisExtra: 0,
    defesaExtra: 0,
    bloqueioExtra: 0,
    cargaForcaExtra: 0,
    dtRituaisExtra: 0,
    pericias: {},
    resistenciasAuto: [],
    ativos: [],
  };

  const addPericia = (pid, val) => {
    bonus.pericias[pid] = (bonus.pericias[pid] || 0) + val;
  };

  const origemNorm = normalizeRuleText(agente?.origem || '');
  let hasCalejado = origemNorm === 'desgarrado';
  let hasCicatrizes = origemNorm === 'vitima';
  let hasTracosOutroLado = origemNorm === 'cultista arrependido';

  const seen = new Set();
  for (const hab of habilidades || []) {
    const rawName = String(hab?.nome || '').trim();
    const norm = rawName.toLowerCase();
    const normAscii = normalizeRuleText(rawName);
    if (!norm) continue;
    const af = Boolean(hab?.afinidade);
    const key = `${norm}|${af}`;
    if (seen.has(key)) continue;
    seen.add(key);

    // --- HABILIDADES DE TRILHA ---
    if (norm === 'casca grossa') {
      bonus.pvExtra += n;
      bonus.bloqueioExtra += vig;
      bonus.ativos.push(`Casca Grossa (+${n} PV, +${vig} Bloqueio)`);
    } else if (norm === 'inventário otimizado' || norm === 'inventario otimizado') {
      bonus.cargaForcaExtra += Math.max(0, intAttr);
      bonus.ativos.push(`Inventário Otimizado (+${Math.max(0, intAttr) * 5} Carga)`);
    } else if (norm === 'iniciativa aprimorada') {
      addPericia('iniciativa', 5);
      bonus.ativos.push('Iniciativa Aprimorada (+5 Iniciativa)');
    } else if (norm === 'rituais eficientes') {
      bonus.dtRituaisExtra += 5;
      bonus.ativos.push('Rituais Eficientes (+5 DT Rituais)');
    } else if (norm === 'mente sã' || norm === 'mente sa') {
      bonus.resistenciasAuto.push('Resistência Paranormal +5');
    } else if (norm === 'presença poderosa' || norm === 'presenca poderosa') {
      bonus.peTurnoRituaisExtra += Math.max(0, pre);
      bonus.ativos.push(`Presença Poderosa (+${Math.max(0, pre)} PE/turno p/ rituais)`);
    } else if (norm === 'inabalável' || norm === 'inabalavel') {
      bonus.resistenciasAuto.push('Mental 10, Paranormal 10');
    } else if (norm === 'inquebrável' || norm === 'inquebravel') {
      // Ativo automaticamente quando machucado (PV <= 50%)
      bonus._inquebravel = true;
    }

    // --- PODERES PARANORMAIS ---
    else if (norm === 'sangue de ferro') {
      bonus.pvExtra += 2 * n;
      if (af) {
        addPericia('fortitude', 5);
        bonus.resistenciasAuto.push('Imune a venenos e doenças');
        bonus.ativos.push(`Sangue de Ferro [Afinidade] (+${2 * n} PV, +5 Fortitude)`);
      } else {
        bonus.ativos.push(`Sangue de Ferro (+${2 * n} PV)`);
      }
    } else if (norm === 'potencial aprimorado') {
      const mult = af ? 2 : 1;
      bonus.peExtra += mult * n;
      bonus.ativos.push(`Potencial Aprimorado${af ? ' [Afinidade]' : ''} (+${mult * n} PE)`);
    } else if (norm === 'visão do oculto' || norm === 'visao do oculto') {
      addPericia('percepcao', 5);
      bonus.ativos.push('Visão do Oculto (+5 Percepção)');
    } else if (norm === 'sensitivo') {
      addPericia('diplomacia', 5);
      addPericia('intimidacao', 5);
      addPericia('intuicao', 5);
      bonus.ativos.push('Sensitivo (+5 Dipl/Intim/Intui)');
    } else if (norm === 'precognição' || norm === 'precognicao') {
      bonus.defesaExtra += 2;
      addPericia('fortitude', 2);
      addPericia('reflexos', 2);
      addPericia('vontade', 2);
      bonus.ativos.push('Precognição (+2 Def, +2 Resistências)');
    } else if (norm === 'encarar a morte') {
      const extra = af ? 3 : 1;
      bonus.peTurnoExtra += extra;
      bonus.ativos.push(`Encarar a Morte (+${extra} PE/turno)`);
    } else if (norm.startsWith('resistir a')) {
      bonus.resistenciasAuto.push(`Resistência Elemental ${af ? 20 : 10}`);
    }

    // --- PODERES DE ORIGEM / CLASSE PASSIVOS ---
    else if (normAscii === 'calejado') {
      hasCalejado = true;
    } else if (normAscii === 'cicatrizes psicologicas') {
      hasCicatrizes = true;
    } else if (normAscii === 'tracos do outro lado') {
      hasTracosOutroLado = true;
    } else if (norm === 'patrulha') {
      bonus.defesaExtra += 2;
    } else if (norm === 'reflexos defensivos') {
      bonus.defesaExtra += 2;
      addPericia('fortitude', 2);
      addPericia('reflexos', 2);
      addPericia('vontade', 2);
    } else if (norm === 'dedicação' || norm === 'dedicacao') {
      const impares = Math.max(0, Math.floor((Number(agente.nex) || 5) / 10));
      bonus.peExtra += 1 + impares;
      bonus.peTurnoExtra += 1;
    }
  }

  // Poderes de Origem aplicados uma única vez (detectados pela Origem do agente ou pela habilidade)
  if (hasCalejado && n > 0) {
    bonus.pvExtra += n;
    bonus.ativos.push(`Calejado (+${n} PV)`);
  }
  if (hasCicatrizes && n > 0) {
    bonus.sanExtra += n;
    bonus.ativos.push(`Cicatrizes Psicológicas (+${n} SAN)`);
  }
  if (hasTracosOutroLado) {
    bonus.metadeSanInicial = true;
    bonus.ativos.push('Traços do Outro Lado (SAN inicial reduzida pela metade)');
  }

  return bonus;
}

/**
 * Calcula PV, PE e SAN máximos com base em Classe, NEX, VIG, PRE, bônus extras e habilidades passivas.
 */
export function calcRecursosMax(agente, habilidades = [], itens = []) {
  const cls = CLASSES[agente.classe] || CLASSES.Combatente;
  const isMundano = agente.classe === 'Mundano' || Number(agente.nex) === 0;
  const n = isMundano ? 1 : calcNivelExposicao(agente.nex);
  const vig = Number(agente.atributos?.vig ?? 1);
  const pre = Number(agente.atributos?.pre ?? 1);
  const passivos = calcPassivosHabilidades(agente, habilidades);
  const passivosItens = calcPassivosItensEquipados(itens);

  const pvBase = cls.pvInicial + vig + (n - 1) * (cls.pvPorNex + vig);
  const peBase = cls.peInicial + pre + (n - 1) * (cls.pePorNex + pre);
  const sanInicial = passivos.metadeSanInicial ? Math.floor(cls.sanInicial / 2) : cls.sanInicial;
  const sanBase = sanInicial + (n - 1) * cls.sanPorNex;

  const pvAutoMax = pvBase + passivos.pvExtra + passivosItens.pvBonus;
  const peAutoMax = peBase + passivos.peExtra + passivosItens.peBonus;
  const sanAutoMax = sanBase + passivos.sanExtra;

  return {
    pvMax: Math.max(1, pvAutoMax + (Number(agente.pv_max_extra) || 0)),
    peMax: Math.max(1, peAutoMax + (Number(agente.pe_max_extra) || 0)),
    sanMax: Math.max(0, sanAutoMax + (Number(agente.san_max_extra) || 0)),
    pvAutoMax,
    peAutoMax,
    sanAutoMax,
    passivos,
    passivosItens,
  };
}

function normalizeRuleText(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Verifica se há uma Mochila Militar equipada no inventário.
 */
export function hasMochilaMilitarEquipada(itens = []) {
  return itens.some((item) => {
    if (!item || !item.equipado) return false;
    return normalizeRuleText(item.nome) === 'mochila militar';
  });
}

/**
 * Verifica se há uma Proteção Pesada equipada (exclui Escudo e Proteção Leve).
 */
export function hasProtecaoPesadaEquipada(itens = []) {
  return itens.some((item) => {
    if (!item || !item.equipado || item.tipo !== 'protecao') return false;
    const nomeNorm = normalizeRuleText(item.nome);
    const subtipoNorm = normalizeRuleText(item.subtipo);
    if (nomeNorm.includes('escudo')) return false;
    return nomeNorm.includes('protecao pesada') || subtipoNorm === 'protecao pesada';
  });
}

/**
 * Calcula Carga Máxima, Carga Atual e estado de Sobrecarga.
 * Regra v1.3: 5 * FOR (mínimo 2 se FOR = 0) + Inventário Otimizado (+INT na FOR) + Mochila Militar equipada (+2, não cumulativo).
 * Sobrecarga: > max até 2 * max. Limite absoluto: 2 * max.
 */
export function calcCarga(agente, itens = [], habilidades = []) {
  const passivos = calcPassivosHabilidades(agente, habilidades);
  const forcaEfetiva = Number(agente.atributos?.for ?? 1) + passivos.cargaForcaExtra;
  const baseMax = forcaEfetiva <= 0 ? 2 : forcaEfetiva * 5;
  const bonusMochilaMilitar = hasMochilaMilitarEquipada(itens) ? 2 : 0;
  const bonusCargaExtras = itens.reduce((sum, item) => {
    const bonus = Number(item.detalhes?.carga_bonus) || 0;
    const isMochila = normalizeRuleText(item.nome).includes('mochila militar');
    if (item.equipado && bonus > 0 && !isMochila) {
      return sum + bonus;
    }
    return sum;
  }, 0);
  const bonusCargaItens = bonusMochilaMilitar + bonusCargaExtras;
  const autoMax = baseMax + bonusCargaItens;
  const hasManualMax =
    agente.carga_max_manual !== null &&
    agente.carga_max_manual !== undefined &&
    agente.carga_max_manual !== '' &&
    Number.isFinite(Number(agente.carga_max_manual));
  const max = hasManualMax ? Math.max(0, Number(agente.carga_max_manual)) : autoMax;
  const atual = itens.reduce((sum, item) => sum + computeItemEffectiveStats(item).espacosEfetivos, 0);
  const sobrecarregado = atual > max;
  const limiteAbsoluto = max * 2;
  const excedeuLimite = atual > limiteAbsoluto;

  return {
    atual: Math.round(atual * 10) / 10,
    baseMax,
    autoMax,
    hasManualMax,
    bonusMochilaMilitar,
    max,
    bonusCargaItens,
    limiteAbsoluto,
    sobrecarregado,
    excedeuLimite,
  };
}

/**
 * Calcula Patente, Limite de Crédito e Limite vs. Quantidade por Categoria (I-IV),
 * respeitando overrides manuais salvos na ficha quando presentes.
 */
export function calcPatente(pontosPrestigio, itens = [], agente = null) {
  const pts = Math.max(0, Number(pontosPrestigio) || 0);
  const patente = PATENTES.find((p) => pts >= p.minPrestigio) || PATENTES[PATENTES.length - 1];

  const contagem = [0, 0, 0, 0];
  for (const item of itens) {
    const cat = computeItemEffectiveStats(item).categoriaEfetiva;
    if (cat >= 1 && cat <= 4) {
      contagem[cat - 1] += 1;
    }
  }

  const manualLimites = Array.isArray(agente?.limites_itens_manual) ? agente.limites_itens_manual : null;
  const limites = patente.limites.map((autoVal, i) => {
    const m = manualLimites?.[i];
    return m !== null && m !== undefined && m !== '' && Number.isFinite(Number(m))
      ? Math.max(0, Number(m))
      : autoVal;
  });

  const creditoManual = agente?.limite_credito_manual;
  const credito = CREDITO_OPCOES.includes(creditoManual) ? creditoManual : patente.credito;
  const hasManualOverrides = Boolean(
    (manualLimites && manualLimites.some((v) => v !== null && v !== undefined && v !== '')) ||
      CREDITO_OPCOES.includes(creditoManual)
  );

  return {
    nome: patente.nome,
    credito,
    autoCredito: patente.credito,
    limites,
    autoLimites: [...patente.limites],
    hasManualOverrides,
    contagem,
  };
}

/**
 * Calcula bônus total de uma perícia (Treino + Outros + Passivos - 5 em perícias '+' por Sobrecarga e/ou Proteção Pesada equipada).
 */
export function calcPericiaTotal(
  agente,
  periciaId,
  sobrecarregado = false,
  comProtecaoPesada = false,
  habilidades = [],
  itens = []
) {
  const protPesada = Array.isArray(comProtecaoPesada) ? false : Boolean(comProtecaoPesada);
  const habsList = Array.isArray(comProtecaoPesada) ? comProtecaoPesada : habilidades;
  const meta = PERICIAS_LIST.find((p) => p.id === periciaId);
  const state = agente.pericias?.[periciaId] || { treino: 0, outros: 0 };
  const passivos = calcPassivosHabilidades(agente, habsList);
  const passivosItens = calcPassivosItensEquipados(itens);
  const treino = Number(state.treino) || 0;
  const outros = Number(state.outros) || 0;
  const bonusHabilidades = (passivos.pericias[periciaId] || 0) + (passivosItens.periciasBonus[periciaId] || 0);
  const penalidadeCarga = sobrecarregado && meta?.carga ? -5 : 0;
  const penalidadeArmadura = protPesada && meta?.carga ? -5 : 0;
  const atributo = state.atributo || meta?.atributo || 'int';

  return {
    treino,
    outros,
    bonusHabilidades,
    penalidadeCarga,
    penalidadeArmadura,
    atributo,
    total: treino + outros + bonusHabilidades + penalidadeCarga + penalidadeArmadura,
    treinada: treino > 0,
  };
}

/**
 * Calcula Defesa, Bloqueio (RD), Esquiva e Deslocamento efetivo.
 */
export function calcCombateStats(agente, itens = [], habilidades = []) {
  const passivos = calcPassivosHabilidades(agente, habilidades);
  const passivosItens = calcPassivosItensEquipados(itens);
  const carga = calcCarga(agente, itens, habilidades);
  const protecaoPesadaEquipada = hasProtecaoPesadaEquipada(itens);
  const agi = Number(agente.atributos?.agi ?? 1) + (passivosItens.atributosBonus.agi || 0);

  const itensComDefesaEquipados = itens
    .filter((i) => i.equipado)
    .map((i) => ({ item: i, def: computeItemEffectiveStats(i).defesaEfetiva }))
    .filter((x) => x.def > 0);
  const bonusProtecoesEquipadas = itensComDefesaEquipados.reduce((sum, x) => sum + x.def, 0);
  const protecoesEquipadasResumo = itensComDefesaEquipados
    .map((x) => `${x.item.nome} (+${x.def})`)
    .join(', ');

  const equipManual = Number(agente.defesa_equip) || 0;
  const equipTotal = equipManual + bonusProtecoesEquipadas;
  const outros = Number(agente.defesa_outros) || 0;
  const penalidadeSobrecarga = carga.sobrecarregado ? -2 : 0;

  // Inquebrável (Tropa de Choque 99%): +5 Defesa quando machucado (PV <= metade do máx)
  let bonusInquebravel = 0;
  if (passivos._inquebravel) {
    const rec = calcRecursosMax(agente, habilidades, itens);
    if (Number(agente.pv_atual ?? rec.pvMax) <= Math.floor(rec.pvMax / 2)) {
      bonusInquebravel = 5;
    }
  }

  const defesa =
    10 +
    agi +
    equipTotal +
    outros +
    passivos.defesaExtra +
    passivosItens.defesaExtra +
    bonusInquebravel +
    penalidadeSobrecarga;

  const fort = calcPericiaTotal(agente, 'fortitude', carga.sobrecarregado, protecaoPesadaEquipada, habilidades, itens);
  const refl = calcPericiaTotal(agente, 'reflexos', carga.sobrecarregado, protecaoPesadaEquipada, habilidades, itens);

  const bloqueioDisponivel = fort.treinada;
  const bloqueioRD = bloqueioDisponivel ? fort.total + passivos.bloqueioExtra : 0;

  const esquivaDisponivel = refl.treinada;
  const esquivaTotal = esquivaDisponivel ? defesa + refl.total : defesa;

  const deslocBase = (Number(agente.deslocamento_m) || 9) + (passivosItens.deslocamentoExtra || 0);
  const deslocEfetivo = Math.max(1.5, deslocBase - (carga.sobrecarregado ? 3 : 0));
  const quadrados = Math.floor(deslocEfetivo / 1.5);

  return {
    defesa,
    equipManual,
    equipTotal,
    bonusProtecoesEquipadas,
    bonusHabilidadesDefesa: passivos.defesaExtra + passivosItens.defesaExtra + bonusInquebravel,
    protecoesEquipadasResumo,
    protecaoPesadaEquipada,
    penalidadeSobrecarga,
    bloqueioDisponivel,
    bloqueioRD,
    esquivaDisponivel,
    esquivaTotal,
    deslocEfetivo,
    quadrados,
    carga,
    passivos,
    passivosItens,
  };
}

/**
 * DT de Rituais = 10 + Limite de PE/turno base + PRE + bônus passivos (ex: Rituais Eficientes +5, Potência +1)
 */
export function calcDtRituais(agente, habilidades = [], itens = []) {
  const peTurno = calcPePorTurno(agente.nex);
  const passivos = calcPassivosHabilidades(agente, habilidades);
  const passivosItens = calcPassivosItensEquipados(itens);
  const pre = Number(agente.atributos?.pre ?? 1) + (passivosItens.atributosBonus.pre || 0);
  return 10 + peTurno + pre + passivos.dtRituaisExtra + (passivosItens.dtBonus || 0);
}

/**
 * Retorna o tier atual de Ataque Especial (Combatente) conforme o NEX do agente.
 */
export function getAtaqueEspecialTier(nex) {
  const n = Number(nex) || 5;
  if (n >= 85) return { bonus: 20, pe: 5 };
  if (n >= 55) return { bonus: 15, pe: 4 };
  if (n >= 25) return { bonus: 10, pe: 3 };
  return { bonus: 5, pe: 2 };
}

function addExtraDiceToFormula(formula, extraDice) {
  const base = String(formula || '1d4').trim();
  if (!extraDice || extraDice <= 0) return base;
  let applied = false;
  return base.replace(/(\d+)d(\d+)/i, (_, count, sides) => {
    applied = true;
    return `${Number(count) + extraDice}d${sides}`;
  }) || (applied ? base : base);
}

/**
 * Calcula todos os bônus passivos de Habilidades (Origens, Classe, Trilhas e Poderes Paranormais)
 * aplicáveis a um ataque específico na aba COMBATE.
 */
/**
 * Retorna opções de empunhadura (1 Mão vs 2 Mãos) para armas versáteis ou com dano duplo ("1d6/1d8").
 */
export function getVersatileDamageOptions(attack, linkedItem = null) {
  const rawDano = String(linkedItem?.detalhes?.dano || attack?.dano || '').trim();
  const nomeNorm = normalizeRuleText(attack?.nome || linkedItem?.nome || '');

  if (rawDano.includes('/')) {
    const [d1, d2] = rawDano.split('/').map((s) => s.trim());
    if (d1 && d2) {
      const isCoronhada = nomeNorm.includes('coronhada');
      return {
        oneHand: d1,
        twoHand: d2,
        oneLabel: isCoronhada ? 'Leve/1 Mão' : '1 Mão',
        twoLabel: '2 Mãos',
      };
    }
  }

  const sec = String(attack?.dano_secundario || linkedItem?.detalhes?.dano_secundario || '').trim();
  if (sec) {
    return {
      oneHand: rawDano || '1d6',
      twoHand: sec,
      oneLabel: '1 Mão',
      twoLabel: '2 Mãos',
    };
  }

  if (nomeNorm === 'bastao') {
    return { oneHand: '1d6', twoHand: '1d8', oneLabel: '1 Mão', twoLabel: '2 Mãos' };
  }
  if (nomeNorm === 'espada') {
    return { oneHand: '1d8', twoHand: '1d10', oneLabel: '1 Mão', twoLabel: '2 Mãos' };
  }
  if (nomeNorm.includes('coronhada')) {
    return { oneHand: '1d4', twoHand: '1d6', oneLabel: 'Leve/1 Mão', twoLabel: '2 Mãos' };
  }

  return null;
}

export function calcBonusAtaqueHabilidades(
  agente,
  attack,
  habilidades = [],
  itens = [],
  ammoItem = null,
  combatOpts = {}
) {
  const habs = Array.isArray(habilidades) ? habilidades : [];
  const linkedItem = attack?.source_item_id
    ? (itens || []).find((i) => i.id === attack.source_item_id)
    : null;

  const subNorm = normalizeRuleText(linkedItem?.subtipo || attack?.subtipo || '');
  const nomeNorm = normalizeRuleText(attack?.nome || '');
  const tipoDanoNorm = normalizeRuleText(attack?.tipo_dano || '');
  const periciaNorm = normalizeRuleText(attack?.pericia || 'luta');
  const alcanceNorm = normalizeRuleText(attack?.alcance || '-');

  const isExplosive =
    subNorm.includes('explosiv') ||
    /\b(granada|mina antipessoal)\b/.test(nomeNorm);

  const isArmaFogo =
    !isExplosive &&
    (subNorm.includes('fogo') ||
      tipoDanoNorm.includes('balistico') ||
      /\b(pistola|revolver|fuzil|espingarda|submetralhadora|metralhadora|bazuca|lanca-chamas|arcabuz)\b/.test(nomeNorm));

  const isDisparo =
    !isExplosive &&
    !isArmaFogo &&
    (subNorm.includes('disparo') || /\b(arco|besta|balestra)\b/.test(nomeNorm));

  const isCorpoACorpo =
    !isExplosive &&
    !isArmaFogo &&
    !isDisparo &&
    (subNorm.includes('corpo a corpo') || periciaNorm === 'luta' || alcanceNorm === '-' || alcanceNorm === '');

  const isTatica = subNorm.includes('tatica');
  const isMotosserra = /motosserra|motoserra/.test(nomeNorm);
  const isFuzilPrecisao = /fuzil de precis/.test(nomeNorm);
  const pontariaTreino = Number(agente?.pericias?.pontaria?.treino) || 0;
  const canSnipeAim = isFuzilPrecisao && pontariaTreino >= 10;
  const isAiming = Boolean(canSnipeAim && combatOpts?.isAiming);
  const versatile = getVersatileDamageOptions(attack, linkedItem);
  const gripMode = combatOpts?.gripMode === '2h' ? '2h' : '1h';

  const agi = Number(agente?.atributos?.agi ?? 1);
  const intAttr = Number(agente?.atributos?.int ?? 1);
  const attrDanoNorm = normalizeRuleText(attack?.atributo_dano || 'nenhum');

  let ataqueBonus = 0;
  let danoBonus = 0;
  let extraDice = 0;
  let margemBonus = 0;
  let multBonus = 0;
  let attackDiceDelta = 0;
  const fontes = [];
  const danoExtraAuto = [];

  if (isMotosserra) {
    attackDiceDelta -= 1;
    fontes.push('Motosserra: -1d20');
    fontes.push('Explosiva: 6 no d6 → +1d6');
  }
  if (isAiming) {
    margemBonus += 5;
    fontes.push('Mirando (+5 margem)');
  }

  const seen = new Set();
  for (const hab of habs) {
    const norm = normalizeRuleText(hab?.nome || '');
    if (!norm) continue;
    const af = Boolean(hab?.afinidade);
    const key = `${norm}|${af}`;
    if (seen.has(key)) continue;
    seen.add(key);

    if (norm === 'mao pesada' && isCorpoACorpo) {
      danoBonus += 2;
      fontes.push('Mão Pesada +2 dano');
    } else if (norm === 'para bellum' && isArmaFogo) {
      danoBonus += 2;
      fontes.push('Para Bellum +2 dano');
    } else if (norm === 'balistica avancada' && isArmaFogo) {
      danoBonus += 2;
      fontes.push('Balística Avançada +2 dano');
    } else if (norm === 'ninja urbano' && isTatica && (isCorpoACorpo || isDisparo)) {
      danoBonus += 2;
      fontes.push('Ninja Urbano +2 dano');
    } else if (norm === 'golpe pesado' && isCorpoACorpo) {
      extraDice += 1;
      fontes.push('Golpe Pesado +1d');
    } else if (norm === 'tiro certeiro' && isDisparo) {
      if (attrDanoNorm !== 'agi' && agi !== 0) {
        danoBonus += agi;
        fontes.push(`Tiro Certeiro +${agi} dano (AGI)`);
      }
    } else if (norm === 'tecnica letal' && isCorpoACorpo) {
      margemBonus += 2;
      fontes.push('Técnica Letal +2 margem');
    } else if (norm === 'mira de elite' && isArmaFogo) {
      if (attrDanoNorm !== 'int' && intAttr !== 0) {
        danoBonus += intAttr;
        fontes.push(`Mira de Elite +${intAttr} dano (INT)`);
      }
    } else if (norm === 'golpe de sorte') {
      margemBonus += 1;
      if (af) {
        multBonus += 1;
        fontes.push('Golpe de Sorte +1 margem, +1x crítico');
      } else {
        fontes.push('Golpe de Sorte +1 margem');
      }
    }
  }

  // Melhorias (Modificações e Maldições) da arma vinculada ou do próprio ataque
  const weaponEff = linkedItem
    ? computeItemEffectiveStats(linkedItem)
    : Array.isArray(attack?.melhorias) && attack.melhorias.length
    ? computeItemEffectiveStats({
        tipo: 'arma',
        nome: attack.nome,
        subtipo: attack.subtipo || '',
        detalhes: {
          dano: attack.dano,
          critico_margem: attack.critico_margem,
          critico_multiplicador: attack.critico_multiplicador,
          alcance: attack.alcance,
          tipo_dano: attack.tipo_dano,
          pericia: attack.pericia,
        },
        melhorias: attack.melhorias,
      })
    : null;

  if (weaponEff && weaponEff.melhoriasInfo.length) {
    ataqueBonus += weaponEff.ataqueBonus;
    danoBonus += weaponEff.danoBonus;
    for (const m of weaponEff.melhoriasInfo) {
      fontes.push(m.nome);
    }
    for (const ex of weaponEff.danoExtraMelhorias) {
      danoExtraAuto.push(ex);
    }
  }

  // Munição modificada selecionada (Dum Dum / Explosiva)
  if (ammoItem && isArmaFogo) {
    const ammoEff = computeItemEffectiveStats(ammoItem);
    if (ammoEff.multEfetivo > 2) {
      const bonusMult = ammoEff.multEfetivo - 2;
      multBonus += bonusMult;
      fontes.push(`Munição Dum Dum (+${bonusMult}x crítico)`);
    }
    for (const ex of ammoEff.danoExtraMelhorias) {
      danoExtraAuto.push({ ...ex, fonte: `Munição ${ex.fonte}` });
      fontes.push(`Munição ${ex.fonte} (+${ex.dano})`);
    }
  }

  const rawWeaponDano = versatile
    ? gripMode === '2h'
      ? versatile.twoHand
      : versatile.oneHand
    : attack?.dano || '1d4';

  const baseFormulaFromWeapon = weaponEff
    ? versatile
      ? addExtraDiceToFormula(rawWeaponDano, weaponEff.melhoriasIds.includes('calibre_grosso') ? 1 : 0)
      : weaponEff.danoBaseEfetivo
    : rawWeaponDano;
  const danoBase = addExtraDiceToFormula(baseFormulaFromWeapon, extraDice);
  const baseMargem = weaponEff ? weaponEff.margemEfetiva : Number(attack?.critico_margem) || 20;
  const baseMult = weaponEff ? weaponEff.multEfetivo : Number(attack?.critico_multiplicador) || 2;
  const minMargem = isAiming ? 2 : 1;
  const effectiveMargem = Math.max(minMargem, Math.min(20, baseMargem - margemBonus));
  const effectiveMult = Math.max(2, baseMult + multBonus);
  const effectiveAlcance = weaponEff ? weaponEff.alcanceEfetivo : attack?.alcance || '-';

  return {
    ataqueBonus,
    danoBonus,
    extraDice,
    margemBonus,
    multBonus,
    attackDiceDelta,
    explodingD6: isMotosserra,
    isFuzilPrecisao,
    canSnipeAim,
    isAiming,
    versatile,
    gripMode,
    danoBase,
    effectiveMargem,
    effectiveMult,
    effectiveAlcance,
    danoExtraAuto,
    fontes,
    classificacao: { isCorpoACorpo, isArmaFogo, isDisparo, isTatica, isMotosserra, isFuzilPrecisao },
  };
}

/**
 * Cria o mapa inicial vazio das 28 perícias.
 */
export function createEmptyPericias() {
  const map = {};
  for (const p of PERICIAS_LIST) {
    map[p.id] = { treino: 0, outros: 0 };
  }
  return map;
}

/**
 * Cria um objeto de Agente novo já alinhado ao schema do Supabase.
 */
export function createNewAgentData({
  nome = 'Novo Agente',
  jogador = '',
  origem = 'Investigador',
  classe = 'Combatente',
  trilha = '',
  nex = null,
  atributos = null,
  periciasOrigem = [],
  descricao = null,
} = {}) {
  const cls = CLASSES[classe] || CLASSES.Combatente;
  const resolvedNex = nex !== null && nex !== undefined ? Number(nex) : cls.nome === 'Mundano' ? 0 : 5;
  const pericias = createEmptyPericias();

  // Perícias treinadas da Origem
  for (const pid of periciasOrigem) {
    if (pericias[pid]) {
      pericias[pid].treino = 5;
    }
  }

  // Ocultista começa com Ocultismo e Vontade treinadas automaticamente
  if (cls.nome === 'Ocultista') {
    pericias.ocultismo.treino = 5;
    pericias.vontade.treino = 5;
  }

  const base = {
    nome: nome.trim() || 'Novo Agente',
    jogador: jogador.trim(),
    origem,
    classe: cls.nome,
    trilha,
    nex: resolvedNex,
    atributos: atributos
      ? {
          agi: Number(atributos.agi ?? 1),
          for: Number(atributos.for ?? 1),
          int: Number(atributos.int ?? 1),
          pre: Number(atributos.pre ?? 1),
          vig: Number(atributos.vig ?? 1),
        }
      : { agi: 1, for: 1, int: 1, pre: 1, vig: 1 },
    deslocamento_m: 9,
    pv_max_extra: 0,
    san_max_extra: 0,
    pe_max_extra: 0,
    defesa_equip: 0,
    defesa_outros: 0,
    protecao_texto: '',
    resistencias: '',
    proficiencias: cls.proficiencias,
    pontos_prestigio: 0,
    pericias,
    descricao: {
      anotacoes: descricao?.anotacoes || '',
      aparencia: descricao?.aparencia || '',
      personalidade: descricao?.personalidade || '',
      historico: descricao?.historico || '',
      objetivo: descricao?.objetivo || '',
    },
    portrait_url: '',
  };

  const recursos = calcRecursosMax(base);
  return {
    ...base,
    pv_atual: recursos.pvMax,
    san_atual: recursos.sanMax,
    pe_atual: recursos.peMax,
  };
}
