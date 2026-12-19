/**
 * Motor de Regras — Ordem Paranormal RPG v1.3
 * Funções puras para todos os cálculos automáticos da ficha.
 */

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

export const RITUAL_CUSTO_PE = {
  1: 1,
  2: 3,
  3: 6,
  4: 10,
};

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
 * Calcula PV, PE e SAN máximos com base em Classe, NEX, VIG, PRE e bônus extras.
 */
export function calcRecursosMax(agente) {
  const cls = CLASSES[agente.classe] || CLASSES.Combatente;
  const isMundano = agente.classe === 'Mundano' || Number(agente.nex) === 0;
  const n = isMundano ? 1 : calcNivelExposicao(agente.nex);
  const vig = Number(agente.atributos?.vig ?? 1);
  const pre = Number(agente.atributos?.pre ?? 1);

  const pvBase = cls.pvInicial + vig + (n - 1) * (cls.pvPorNex + vig);
  const peBase = cls.peInicial + pre + (n - 1) * (cls.pePorNex + pre);
  const sanBase = cls.sanInicial + (n - 1) * cls.sanPorNex;

  return {
    pvMax: Math.max(1, pvBase + (Number(agente.pv_max_extra) || 0)),
    peMax: Math.max(1, peBase + (Number(agente.pe_max_extra) || 0)),
    sanMax: Math.max(1, sanBase + (Number(agente.san_max_extra) || 0)),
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
 * Regra v1.3: 5 * FOR (mínimo 2 se FOR = 0) + bônus de Mochila Militar equipada (+2, não cumulativo).
 * Sobrecarga: > max até 2 * max. Limite absoluto: 2 * max.
 */
export function calcCarga(agente, itens = []) {
  const forca = Number(agente.atributos?.for ?? 1);
  const baseMax = forca <= 0 ? 2 : forca * 5;
  const bonusMochilaMilitar = hasMochilaMilitarEquipada(itens) ? 2 : 0;
  const max = baseMax + bonusMochilaMilitar;
  const atual = itens.reduce((sum, item) => sum + (Number(item.espacos) || 0), 0);
  const sobrecarregado = atual > max;
  const limiteAbsoluto = max * 2;
  const excedeuLimite = atual > limiteAbsoluto;

  return {
    atual: Math.round(atual * 10) / 10,
    baseMax,
    bonusMochilaMilitar,
    max,
    limiteAbsoluto,
    sobrecarregado,
    excedeuLimite,
  };
}

/**
 * Calcula Patente, Limite de Crédito e Limite vs. Quantidade por Categoria (I-IV).
 */
export function calcPatente(pontosPrestigio, itens = []) {
  const pts = Math.max(0, Number(pontosPrestigio) || 0);
  const patente = PATENTES.find((p) => pts >= p.minPrestigio) || PATENTES[PATENTES.length - 1];

  const contagem = [0, 0, 0, 0];
  for (const item of itens) {
    const cat = Number(item.categoria) || 0;
    if (cat >= 1 && cat <= 4) {
      contagem[cat - 1] += 1;
    }
  }

  return {
    nome: patente.nome,
    credito: patente.credito,
    limites: patente.limites,
    contagem,
  };
}

/**
 * Calcula bônus total de uma perícia (Treino + Outros - 5 em perícias '+' por Sobrecarga e/ou Proteção Pesada equipada).
 */
export function calcPericiaTotal(agente, periciaId, sobrecarregado = false, comProtecaoPesada = false) {
  const meta = PERICIAS_LIST.find((p) => p.id === periciaId);
  const state = agente.pericias?.[periciaId] || { treino: 0, outros: 0 };
  const treino = Number(state.treino) || 0;
  const outros = Number(state.outros) || 0;
  const penalidadeCarga = sobrecarregado && meta?.carga ? -5 : 0;
  const penalidadeArmadura = comProtecaoPesada && meta?.carga ? -5 : 0;

  return {
    treino,
    outros,
    penalidadeCarga,
    penalidadeArmadura,
    total: treino + outros + penalidadeCarga + penalidadeArmadura,
    treinada: treino > 0,
  };
}

/**
 * Calcula Defesa, Bloqueio (RD), Esquiva e Deslocamento efetivo.
 */
export function calcCombateStats(agente, itens = []) {
  const carga = calcCarga(agente, itens);
  const protecaoPesadaEquipada = hasProtecaoPesadaEquipada(itens);
  const agi = Number(agente.atributos?.agi ?? 1);

  const itensComDefesaEquipados = itens.filter(
    (i) => i.equipado && Number(i.detalhes?.defesa) > 0
  );
  const bonusProtecoesEquipadas = itensComDefesaEquipados.reduce(
    (sum, i) => sum + (Number(i.detalhes?.defesa) || 0),
    0
  );
  const protecoesEquipadasResumo = itensComDefesaEquipados
    .map((i) => `${i.nome} (+${Number(i.detalhes?.defesa)})`)
    .join(', ');

  const equipManual = Number(agente.defesa_equip) || 0;
  const equipTotal = equipManual + bonusProtecoesEquipadas;
  const outros = Number(agente.defesa_outros) || 0;
  const penalidadeSobrecarga = carga.sobrecarregado ? -2 : 0;

  const defesa = 10 + agi + equipTotal + outros + penalidadeSobrecarga;

  const fort = calcPericiaTotal(agente, 'fortitude', carga.sobrecarregado, protecaoPesadaEquipada);
  const refl = calcPericiaTotal(agente, 'reflexos', carga.sobrecarregado, protecaoPesadaEquipada);

  const bloqueioDisponivel = fort.treinada;
  const bloqueioRD = bloqueioDisponivel ? fort.total : 0;

  const esquivaDisponivel = refl.treinada;
  const esquivaTotal = esquivaDisponivel ? defesa + refl.total : defesa;

  const deslocBase = Number(agente.deslocamento_m) || 9;
  const deslocEfetivo = Math.max(1.5, deslocBase - (carga.sobrecarregado ? 3 : 0));
  const quadrados = Math.floor(deslocEfetivo / 1.5);

  return {
    defesa,
    equipManual,
    equipTotal,
    bonusProtecoesEquipadas,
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
  };
}

/**
 * DT de Rituais = 10 + Limite de PE/turno + PRE
 */
export function calcDtRituais(agente) {
  const peTurno = calcPePorTurno(agente.nex);
  const pre = Number(agente.atributos?.pre ?? 1);
  return 10 + peTurno + pre;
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
