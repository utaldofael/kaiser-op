/**
 * Validação, normalização e sanitização centralizada de dados — kaiser-op
 * Protege importação de JSON, leitura de armazenamento e renderização contra
 * XSS, tipos inválidos e propriedades inesperadas, mantendo compatibilidade
 * com fichas legítimas exportadas pelo sistema.
 */

import {
  ATRIBUTOS_META,
  CLASSES,
  PERICIAS_LIST,
  calcRecursosMax,
  createEmptyPericias,
} from '../rules/ordem-v13.js';

const VALID_CLASSES = new Set(Object.keys(CLASSES));
const VALID_PERICIA_IDS = new Set(PERICIAS_LIST.map((p) => p.id));
const VALID_ATTR_KEYS = new Set(ATRIBUTOS_META.map((a) => a.key));
const VALID_ATRIBUTO_DANO = new Set([...VALID_ATTR_KEYS, 'nenhum']);
const VALID_TREINO = new Set([0, 5, 10, 15]);
const VALID_ITEM_TIPOS = new Set(['arma', 'municao', 'protecao', 'geral', 'amaldicoado']);
const VALID_HABILIDADE_FONTES = new Set(['oficial', 'custom']);
const MAX_URL_LENGTH = 2048;

/**
 * Formatos rasterizados seguros permitidos para upload e Data URLs de avatar.
 * Limite de 150.000 caracteres corresponde a aproximadamente 112,5 KB de conteúdo binário Base64.
 * SVG, GIF, HTML e outros formatos não autorizados são explicitamente rejeitados.
 */
export const ALLOWED_IMAGE_MIME_TYPES = Object.freeze(['image/png', 'image/jpeg', 'image/webp']);
export const MAX_DATA_URL_LENGTH = 150000;
const SAFE_DATA_URL_REGEX = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/i;

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function toSafeBoolean(value, fallback = false) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const norm = value.trim().toLowerCase();
    if (norm === 'true') return true;
    if (norm === 'false') return false;
  }
  return fallback;
}

/**
 * Converte um valor arbitrário em número finito seguro.
 * Rejeita strings não numéricas, HTML, objetos, arrays, booleanos, NaN e Infinity.
 */
export function toSafeNumber(
  value,
  fallback = 0,
  { min = -Infinity, max = Infinity, integer = false } = {}
) {
  if (
    value === null ||
    value === undefined ||
    value === '' ||
    typeof value === 'boolean' ||
    typeof value === 'object'
  ) {
    return fallback;
  }

  const parsed = typeof value === 'string' ? Number(value.trim()) : Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  const normalized = integer ? Math.trunc(parsed) : parsed;
  return Math.min(max, Math.max(min, normalized));
}

/**
 * Converte um valor arbitrário em string segura (rejeitando objetos/arrays).
 */
export function toSafeString(value, fallback = '', maxLength = 5000) {
  if (typeof value === 'string') {
    return value.length > maxLength ? value.slice(0, maxLength) : value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return fallback;
}

/**
 * Valida URL de imagem permitindo exclusivamente:
 * - URLs HTTP/HTTPS (até 2048 caracteres); ou
 * - Data URLs Base64 estritas de PNG, JPEG ou WebP (até 150.000 caracteres ≈ 112,5 KB binários).
 * Rejeita SVG, GIF, HTML, javascript:, file:, blob: e Base64 malformado.
 */
export function sanitizeImageUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  if (/^data:/i.test(trimmed)) {
    if (trimmed.length > MAX_DATA_URL_LENGTH) return '';
    const match = SAFE_DATA_URL_REGEX.exec(trimmed);
    if (!match) return '';
    const mime = match[1].toLowerCase();
    const b64 = match[2];
    if (!ALLOWED_IMAGE_MIME_TYPES.includes(mime)) return '';
    if (b64.length === 0 || b64.length % 4 !== 0) return '';
    return `data:${mime};base64,${b64}`;
  }

  if (trimmed.length > MAX_URL_LENGTH) return '';

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.href;
  } catch {
    return '';
  }
}

function toSafeIsoDate(value, fallback) {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date.toISOString();
}

function normalizeTreino(value) {
  const num = toSafeNumber(value, 0, { min: 0, max: 15, integer: true });
  return VALID_TREINO.has(num) ? num : 0;
}

/**
 * Normaliza um objeto de Agente com lista branca estrita de propriedades.
 */
export function normalizeAgente(raw, { preserveId = false, preserveTimestamps = false } = {}) {
  if (!isPlainObject(raw)) {
    throw new Error('Estrutura de agente inválida.');
  }

  const rawClasse = toSafeString(raw.classe, 'Combatente', 40).trim();
  const classe = VALID_CLASSES.has(rawClasse) ? rawClasse : 'Combatente';
  const defaultNex = classe === 'Mundano' ? 0 : 5;
  const nex = toSafeNumber(raw.nex, defaultNex, { min: 0, max: 99, integer: true });

  const rawAttrs = isPlainObject(raw.atributos) ? raw.atributos : {};
  const atributos = {};
  for (const meta of ATRIBUTOS_META) {
    atributos[meta.key] = toSafeNumber(rawAttrs[meta.key], 1, {
      min: 0,
      max: 20,
      integer: true,
    });
  }

  const rawPericias = isPlainObject(raw.pericias) ? raw.pericias : {};
  const pericias = createEmptyPericias();
  for (const meta of PERICIAS_LIST) {
    const entry = isPlainObject(rawPericias[meta.id]) ? rawPericias[meta.id] : {};
    const normalizedEntry = {
      treino: normalizeTreino(entry.treino),
      outros: toSafeNumber(entry.outros, 0, { min: -99, max: 99, integer: true }),
    };
    const rawAttr = typeof entry.atributo === 'string' ? entry.atributo.trim().toLowerCase() : '';
    if (VALID_ATTR_KEYS.has(rawAttr)) {
      normalizedEntry.atributo = rawAttr;
    }
    pericias[meta.id] = normalizedEntry;
  }

  const rawDesc = isPlainObject(raw.descricao) ? raw.descricao : {};
  const descricao = {
    anotacoes: toSafeString(rawDesc.anotacoes, '', 20000),
    aparencia: toSafeString(rawDesc.aparencia, '', 20000),
    personalidade: toSafeString(rawDesc.personalidade, '', 20000),
    historico: toSafeString(rawDesc.historico, '', 20000),
    objetivo: toSafeString(rawDesc.objetivo, '', 20000),
  };

  const base = {
    nome: toSafeString(raw.nome, '', 200).trim() || 'Agente Importado',
    jogador: toSafeString(raw.jogador, '', 200).trim(),
    origem: toSafeString(raw.origem, '', 200).trim(),
    classe,
    trilha: toSafeString(raw.trilha, '', 200).trim(),
    nex,
    atributos,
    deslocamento_m: toSafeNumber(raw.deslocamento_m, 9, { min: 0, max: 100 }),
    pv_max_extra: toSafeNumber(raw.pv_max_extra, 0, { min: -999, max: 9999, integer: true }),
    san_max_extra: toSafeNumber(raw.san_max_extra, 0, { min: -999, max: 9999, integer: true }),
    pe_max_extra: toSafeNumber(raw.pe_max_extra, 0, { min: -999, max: 9999, integer: true }),
    defesa_equip: toSafeNumber(raw.defesa_equip, 0, { min: -99, max: 999, integer: true }),
    defesa_outros: toSafeNumber(raw.defesa_outros, 0, { min: -99, max: 999, integer: true }),
    protecao_texto: toSafeString(raw.protecao_texto, '', 500),
    resistencias: toSafeString(raw.resistencias, '', 500),
    proficiencias: toSafeString(raw.proficiencias, CLASSES[classe].proficiencias, 500),
    pontos_prestigio: toSafeNumber(raw.pontos_prestigio, 0, { min: 0, max: 99999, integer: true }),
    limites_itens_manual:
      Array.isArray(raw.limites_itens_manual) && raw.limites_itens_manual.length === 4
        ? raw.limites_itens_manual.map((n) => toSafeNumber(n, 0, { min: 0, max: 99, integer: true }))
        : null,
    limite_credito_manual:
      typeof raw.limite_credito_manual === 'string' && raw.limite_credito_manual.trim()
        ? toSafeString(raw.limite_credito_manual, '', 40).trim()
        : null,
    carga_max_manual:
      raw.carga_max_manual !== null && raw.carga_max_manual !== undefined && raw.carga_max_manual !== ''
        ? toSafeNumber(raw.carga_max_manual, 2, { min: 0, max: 999, integer: true })
        : null,
    pericias,
    descricao,
    portrait_url: sanitizeImageUrl(raw.portrait_url),
  };

  const recursos = calcRecursosMax(base);
  const normalized = {
    ...base,
    pv_atual: toSafeNumber(raw.pv_atual, recursos.pvMax, { min: 0, max: 99999, integer: true }),
    san_atual: toSafeNumber(raw.san_atual, recursos.sanMax, { min: 0, max: 99999, integer: true }),
    pe_atual: toSafeNumber(raw.pe_atual, recursos.peMax, { min: 0, max: 99999, integer: true }),
  };

  if (preserveId && typeof raw.id === 'string' && raw.id.trim()) {
    normalized.id = raw.id.trim();
  }

  if (preserveTimestamps) {
    const now = new Date().toISOString();
    normalized.created_at = toSafeIsoDate(raw.created_at, now);
    normalized.updated_at = toSafeIsoDate(raw.updated_at, normalized.created_at);
  }

  return normalized;
}

export function normalizeAtaque(raw) {
  if (!isPlainObject(raw)) {
    throw new Error('Estrutura de ataque inválida no arquivo JSON.');
  }

  const rawPericia = toSafeString(raw.pericia, 'luta', 40).trim();
  const rawAttrDano = toSafeString(raw.atributo_dano, 'for', 20).trim();

  const normalized = {
    nome: toSafeString(raw.nome, '', 200).trim() || 'Ataque',
    dano: toSafeString(raw.dano, '1d4', 60).trim() || '1d4',
    critico_margem: toSafeNumber(raw.critico_margem, 20, { min: 1, max: 20, integer: true }),
    critico_multiplicador: toSafeNumber(raw.critico_multiplicador, 2, { min: 2, max: 10, integer: true }),
    ataque_bonus: toSafeNumber(raw.ataque_bonus, 0, { min: -99, max: 99, integer: true }),
    tipo_dano: toSafeString(raw.tipo_dano, '', 100).trim(),
    alcance: toSafeString(raw.alcance, '-', 100).trim() || '-',
    pericia: VALID_PERICIA_IDS.has(rawPericia) ? rawPericia : 'luta',
    atributo_dano: VALID_ATRIBUTO_DANO.has(rawAttrDano) ? rawAttrDano : 'for',
    municao: toSafeString(raw.municao, '', 60).trim(),
    dano_extra: Array.isArray(raw.dano_extra)
      ? raw.dano_extra
          .filter((entry) => typeof entry === 'string' || isPlainObject(entry))
          .slice(0, 20)
      : [],
    melhorias: Array.isArray(raw.melhorias)
      ? raw.melhorias.filter((m) => typeof m === 'string' && m.trim()).slice(0, 20)
      : [],
    source_item_id: toSafeString(raw.source_item_id, '', 100).trim(),
    selected_ammo_id: toSafeString(raw.selected_ammo_id, '', 100).trim(),
    descricao: toSafeString(raw.descricao, '', 5000).trim(),
    imagem_url: sanitizeImageUrl(raw.imagem_url),
  };

  return normalized;
}

export function normalizeHabilidade(raw) {
  if (!isPlainObject(raw)) {
    throw new Error('Estrutura de habilidade inválida no arquivo JSON.');
  }

  const rawFonte = toSafeString(raw.fonte, 'custom', 20).trim();
  return {
    nome: toSafeString(raw.nome, '', 200).trim() || 'Habilidade',
    fonte: VALID_HABILIDADE_FONTES.has(rawFonte) ? rawFonte : 'custom',
    categoria: toSafeString(raw.categoria, 'Geral', 80).trim() || 'Geral',
    elemento: toSafeString(raw.elemento, '', 60).trim(),
    trilha: toSafeString(raw.trilha, '', 120).trim(),
    afinidade: toSafeBoolean(raw.afinidade, false),
    descricao: toSafeString(raw.descricao, '', 10000).trim(),
    imagem_url: sanitizeImageUrl(raw.imagem_url),
  };
}

export function normalizeRitual(raw) {
  if (!isPlainObject(raw)) {
    throw new Error('Estrutura de ritual inválida no arquivo JSON.');
  }

  return {
    nome: toSafeString(raw.nome, '', 200).trim() || 'Ritual',
    elemento: toSafeString(raw.elemento, 'Conhecimento', 60).trim() || 'Conhecimento',
    circulo: toSafeNumber(raw.circulo, 1, { min: 1, max: 4, integer: true }),
    execucao: toSafeString(raw.execucao, 'Padrão', 80).trim() || 'Padrão',
    alcance: toSafeString(raw.alcance, 'Curto', 80).trim() || 'Curto',
    area: toSafeString(raw.area, '', 160).trim(),
    alvo: toSafeString(raw.alvo, '', 160).trim(),
    duracao: toSafeString(raw.duracao, 'Instantânea', 80).trim() || 'Instantânea',
    efeito: toSafeString(raw.efeito, '', 200).trim(),
    resistencia: toSafeString(raw.resistencia, '', 160).trim(),
    dados_base: toSafeString(raw.dados_base, '', 60).trim(),
    dados_discente: toSafeString(raw.dados_discente, '', 60).trim(),
    dados_verdadeiro: toSafeString(raw.dados_verdadeiro, '', 60).trim(),
    descricao: toSafeString(raw.descricao, '', 10000).trim(),
    imagem_url: sanitizeImageUrl(raw.imagem_url),
  };
}

export function normalizeItem(raw) {
  if (!isPlainObject(raw)) {
    throw new Error('Estrutura de item inválida no arquivo JSON.');
  }

  const rawTipo = toSafeString(raw.tipo, 'geral', 30).trim();
  const tipo = VALID_ITEM_TIPOS.has(rawTipo) ? rawTipo : 'geral';
  const rawDetalhes = isPlainObject(raw.detalhes) ? raw.detalhes : {};
  const detalhes = {};

  if (rawDetalhes.dano !== undefined) {
    detalhes.dano = toSafeString(rawDetalhes.dano, '1d6', 60).trim();
  }
  if (rawDetalhes.critico_margem !== undefined) {
    detalhes.critico_margem = toSafeNumber(rawDetalhes.critico_margem, 20, {
      min: 1,
      max: 20,
      integer: true,
    });
  }
  if (rawDetalhes.critico_multiplicador !== undefined) {
    detalhes.critico_multiplicador = toSafeNumber(rawDetalhes.critico_multiplicador, 2, {
      min: 2,
      max: 10,
      integer: true,
    });
  }
  if (rawDetalhes.defesa !== undefined) {
    detalhes.defesa = toSafeNumber(rawDetalhes.defesa, 0, { min: -99, max: 99, integer: true });
  }
  if (rawDetalhes.carga_bonus !== undefined) {
    detalhes.carga_bonus = toSafeNumber(rawDetalhes.carga_bonus, 0, { min: 0, max: 99, integer: true });
  }
  if (rawDetalhes.alcance !== undefined) {
    detalhes.alcance = toSafeString(rawDetalhes.alcance, '-', 100).trim();
  }
  if (rawDetalhes.tipo_dano !== undefined) {
    detalhes.tipo_dano = toSafeString(rawDetalhes.tipo_dano, '', 100).trim();
  }
  if (rawDetalhes.municao !== undefined) {
    detalhes.municao = toSafeString(rawDetalhes.municao, '', 100).trim();
  }
  if (rawDetalhes.pericia !== undefined) {
    const p = toSafeString(rawDetalhes.pericia, 'luta', 40).trim();
    detalhes.pericia = VALID_PERICIA_IDS.has(p) ? p : 'luta';
  }
  if (rawDetalhes.atributo_dano !== undefined) {
    const ad = toSafeString(rawDetalhes.atributo_dano, 'for', 20).trim();
    detalhes.atributo_dano = VALID_ATRIBUTO_DANO.has(ad) ? ad : 'for';
  }
  if (Array.isArray(rawDetalhes.dano_extra)) {
    detalhes.dano_extra = rawDetalhes.dano_extra
      .filter((entry) => isPlainObject(entry) && typeof entry.dano === 'string' && entry.dano.trim())
      .slice(0, 20)
      .map((entry) => ({
        dano: toSafeString(entry.dano, '', 60).trim(),
        tipo: toSafeString(entry.tipo, '', 60).trim(),
      }));
  }

  return {
    nome: toSafeString(raw.nome, '', 200).trim() || 'Item',
    tipo,
    subtipo: toSafeString(raw.subtipo, '', 160).trim(),
    categoria: toSafeNumber(raw.categoria, 0, { min: 0, max: 4, integer: true }),
    espacos: toSafeNumber(raw.espacos, 1, { min: 0, max: 999 }),
    equipado: Boolean(raw.equipado),
    melhorias: Array.isArray(raw.melhorias)
      ? raw.melhorias.filter((m) => typeof m === 'string' && m.trim()).slice(0, 20)
      : [],
    detalhes,
    descricao: toSafeString(raw.descricao, '', 10000).trim(),
    imagem_url: sanitizeImageUrl(raw.imagem_url),
  };
}

function normalizeSubTableArray(rawList, fieldName, normalizer) {
  if (rawList === undefined) return [];
  if (!Array.isArray(rawList)) {
    throw new Error(`Campo "${fieldName}" deve ser uma lista no arquivo JSON.`);
  }
  return rawList.map((entry) => normalizer(entry));
}

export const CURRENT_BUNDLE_VERSION = 'kaiser-op-v1';
const EXPORT_STRIP_AGENTE_FIELDS = ['user_id', 'share_token', 'version', 'source_local_id'];

/**
 * Remove metadados internos de conta/banco de um agente ao exportar JSON,
 * garantindo que o arquivo seja 100% portável entre contas e ambientes.
 */
export function sanitizeAgenteForExport(agente) {
  if (!isPlainObject(agente)) return agente;
  const clone = structuredClone(agente);
  for (const key of EXPORT_STRIP_AGENTE_FIELDS) {
    delete clone[key];
  }
  return clone;
}

/**
 * Migra retroativamente um bundle JSON de agente de qualquer versão anterior ou
 * estrutura parcial para o formato atual (`kaiser-op-v1`), removendo metadados
 * privados de conta/banco e preenchendo campos novos com defaults seguros.
 * Preserva `itens[i].id` para permitir o remapeamento de `source_item_id` e
 * `selected_ammo_id` durante a importação.
 */
export function migrateAgenteBundle(rawBundle) {
  if (!isPlainObject(rawBundle)) {
    throw new Error('Arquivo JSON inválido: o conteúdo raiz deve ser um objeto.');
  }

  const detectedVersion =
    typeof rawBundle.version === 'string' && rawBundle.version.trim()
      ? rawBundle.version.trim()
      : CURRENT_BUNDLE_VERSION;

  // Suporte defensivo a JSON legado que exportava apenas o objeto do agente sem envelope
  const hasEnvelope = isPlainObject(rawBundle.agente);
  const isBareAgent =
    !hasEnvelope &&
    rawBundle.agente === undefined &&
    typeof rawBundle.nome === 'string' &&
    rawBundle.nome.trim().length > 0 &&
    (rawBundle.classe !== undefined || isPlainObject(rawBundle.atributos));

  if (!hasEnvelope && !isBareAgent) {
    throw new Error('Arquivo JSON inválido: dados do agente ausentes ou incompatíveis.');
  }

  const rawAgente = structuredClone(hasEnvelope ? rawBundle.agente : rawBundle);
  for (const key of EXPORT_STRIP_AGENTE_FIELDS) {
    delete rawAgente[key];
  }

  // Normalização retroativa de campos estruturais do agente
  if (!isPlainObject(rawAgente.atributos)) {
    rawAgente.atributos = { agi: 1, for: 1, int: 1, pre: 1, vig: 1 };
  }
  if (typeof rawAgente.descricao === 'string') {
    rawAgente.descricao = {
      anotacoes: rawAgente.descricao,
      aparencia: '',
      personalidade: '',
      historico: '',
      objetivo: '',
    };
  } else if (!isPlainObject(rawAgente.descricao)) {
    rawAgente.descricao = {
      anotacoes: '',
      aparencia: '',
      personalidade: '',
      historico: '',
      objetivo: '',
    };
  }
  if (!isPlainObject(rawAgente.pericias)) {
    rawAgente.pericias = {};
  }
  if (rawAgente.limites_itens_manual === undefined) rawAgente.limites_itens_manual = null;
  if (rawAgente.limite_credito_manual === undefined) rawAgente.limite_credito_manual = null;
  if (rawAgente.carga_max_manual === undefined) rawAgente.carga_max_manual = null;

  const migrateSubArray = (val, transformItem) => {
    if (val === undefined || val === null) return [];
    if (!Array.isArray(val)) return val; // preserva erro de validação em validateAndNormalizeBundle
    return val.map((entry) => (isPlainObject(entry) ? transformItem(structuredClone(entry)) : entry));
  };

  const ataques = migrateSubArray(hasEnvelope ? rawBundle.ataques : [], (atk) => ({
    municao: '',
    dano_extra: [],
    melhorias: [],
    source_item_id: '',
    selected_ammo_id: '',
    descricao: '',
    imagem_url: '',
    ...atk,
  }));

  const habilidades = migrateSubArray(hasEnvelope ? rawBundle.habilidades : [], (hab) => ({
    fonte: 'custom',
    categoria: 'Geral',
    elemento: '',
    trilha: '',
    afinidade: false,
    descricao: '',
    imagem_url: '',
    ...hab,
  }));

  const rituais = migrateSubArray(hasEnvelope ? rawBundle.rituais : [], (rit) => ({
    elemento: 'Conhecimento',
    circulo: 1,
    execucao: 'Padrão',
    alcance: 'Curto',
    area: '',
    alvo: '',
    duracao: 'Instantânea',
    efeito: '',
    resistencia: '',
    dados_base: '',
    dados_discente: '',
    dados_verdadeiro: '',
    descricao: '',
    imagem_url: '',
    ...rit,
  }));

  const itens = migrateSubArray(hasEnvelope ? rawBundle.itens : [], (item) => ({
    tipo: 'geral',
    subtipo: '',
    categoria: 0,
    espacos: 1,
    equipado: false,
    melhorias: [],
    detalhes: {},
    descricao: '',
    imagem_url: '',
    ...item,
  }));

  return {
    version: CURRENT_BUNDLE_VERSION,
    migrated_from: detectedVersion,
    exported_at:
      typeof rawBundle.exported_at === 'string' && rawBundle.exported_at.trim()
        ? rawBundle.exported_at.trim()
        : new Date().toISOString(),
    agente: rawAgente,
    ataques,
    habilidades,
    rituais,
    itens,
  };
}

/**
 * Valida e normaliza um bundle completo de importação de agente.
 */
export function validateAndNormalizeBundle(bundle) {
  const migrated = migrateAgenteBundle(bundle);

  const rawNome = toSafeString(migrated.agente.nome, '', 200).trim();
  if (!rawNome) {
    throw new Error('Arquivo JSON inválido: o agente precisa possuir um nome válido.');
  }

  return {
    agente: normalizeAgente(migrated.agente),
    ataques: normalizeSubTableArray(migrated.ataques, 'ataques', normalizeAtaque),
    habilidades: normalizeSubTableArray(migrated.habilidades, 'habilidades', normalizeHabilidade),
    rituais: normalizeSubTableArray(migrated.rituais, 'rituais', normalizeRitual),
    itens: normalizeSubTableArray(migrated.itens, 'itens', normalizeItem),
  };
}
