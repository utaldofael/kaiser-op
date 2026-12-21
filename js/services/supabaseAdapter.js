/**
 * Adaptador Supabase (PostgreSQL + RLS).
 *
 * Como ativar quando a autenticação estiver integrada:
 * 1. Executar `sql/schema.sql` no projeto Supabase (com RLS ativo).
 * 2. Carregar `@supabase/supabase-js` via CDN ESM:
 *      import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
 * 3. Fornecer apenas a URL do projeto e a chave pública (`publishable` / `anon key`).
 *    NUNCA colocar `service_role key` no código front-end.
 * 4. Trocar o adapter ativo em `js/services/repository.js`.
 */

import { sanitizeAgenteForExport, sanitizeImageUrl, validateAndNormalizeBundle } from '../utils/sanitize.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Erro padronizado do adaptador Supabase.
 * Mantém mensagem segura para interface (sem SQL, tabelas ou segredos) e
 * preserva detalhes técnicos em `details` para diagnóstico em desenvolvimento.
 */
export class SupabaseAdapterError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'SupabaseAdapterError';
    this.code = code;
    this.details = details;
  }
}

/**
 * Converte erros brutos do cliente Supabase / PostgREST / rede em códigos internos estáveis.
 * Nunca transforma erros desconhecidos em sucesso e não expõe SQL/detalhes internos na mensagem.
 */
export function normalizeSupabaseError(err, context = {}) {
  if (err instanceof SupabaseAdapterError) {
    return err;
  }

  const rawCode = String(err?.code || '').trim();
  const status = Number(err?.status ?? err?.statusCode ?? 0) || 0;
  const rawMessage = String(err?.message || '');
  const lowerMsg = rawMessage.toLowerCase();

  const details = {
    operation: context.operation || 'unknown',
    status: status || null,
    pgCode: rawCode || null,
    cause: err || null,
  };

  // Falha de rede / offline / DNS / timeout
  if (
    err?.name === 'AbortError' ||
    (err instanceof TypeError && /fetch|network|load failed/i.test(rawMessage)) ||
    lowerMsg.includes('failed to fetch') ||
    lowerMsg.includes('networkerror') ||
    lowerMsg.includes('network request failed')
  ) {
    return new SupabaseAdapterError(
      'SUPABASE_NETWORK',
      'Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.',
      details
    );
  }

  // Autenticação / sessão expirada
  if (
    status === 401 ||
    rawCode === 'PGRST301' ||
    rawCode === 'PGRST302' ||
    lowerMsg.includes('jwt') ||
    lowerMsg.includes('not authenticated') ||
    lowerMsg.includes('session_not_found')
  ) {
    return new SupabaseAdapterError(
      'SUPABASE_AUTH',
      'Sua sessão expirou ou não está autenticada. Faça login novamente.',
      details
    );
  }

  // Autorização / RLS
  if (
    status === 403 ||
    rawCode === '42501' ||
    lowerMsg.includes('row-level security') ||
    lowerMsg.includes('permission denied')
  ) {
    return new SupabaseAdapterError(
      'SUPABASE_FORBIDDEN',
      'Você não tem permissão para realizar esta operação.',
      details
    );
  }

  // Conflito / duplicidade
  if (
    status === 409 ||
    rawCode === '23505' ||
    lowerMsg.includes('duplicate key') ||
    lowerMsg.includes('conflict')
  ) {
    return new SupabaseAdapterError(
      'SUPABASE_CONFLICT',
      'Conflito ao salvar: o registro já existe ou foi alterado recentemente.',
      details
    );
  }

  // Validação / constraints / tipos inválidos
  if (
    status === 400 ||
    status === 422 ||
    rawCode.startsWith('22') ||
    rawCode === '23502' ||
    rawCode === '23503' ||
    rawCode === '23514' ||
    rawCode === 'PGRST204'
  ) {
    return new SupabaseAdapterError(
      'SUPABASE_VALIDATION',
      'Os dados informados são inválidos ou incompatíveis com o formato esperado.',
      details
    );
  }

  // Registro não encontrado
  if (status === 404 || rawCode === 'PGRST116') {
    return new SupabaseAdapterError(
      'SUPABASE_NOT_FOUND',
      'Registro não encontrado.',
      details
    );
  }

  return new SupabaseAdapterError(
    'SUPABASE_UNKNOWN',
    'Não foi possível concluir a operação no servidor. Tente novamente.',
    details
  );
}

/**
 * Whitelist explícita de colunas graváveis por tabela, espelhando exatamente `sql/schema.sql`.
 * Campos controlados pelo banco (`id`, `user_id`, `share_token`, `version`,
 * `created_at`, `updated_at`) e `agente_id` (injetado pelo adapter) ficam de fora.
 */
export const TABLE_COLUMN_WHITELISTS = Object.freeze({
  agentes: Object.freeze([
    'nome',
    'jogador',
    'origem',
    'classe',
    'trilha',
    'nex',
    'atributos',
    'deslocamento_m',
    'pv_atual',
    'pv_max_extra',
    'san_atual',
    'san_max_extra',
    'pe_atual',
    'pe_max_extra',
    'defesa_equip',
    'defesa_outros',
    'protecao_texto',
    'resistencias',
    'proficiencias',
    'pontos_prestigio',
    'limites_itens_manual',
    'limite_credito_manual',
    'carga_max_manual',
    'pericias',
    'descricao',
    'portrait_url',
    'source_local_id',
  ]),
  agente_itens: Object.freeze([
    'nome',
    'tipo',
    'subtipo',
    'categoria',
    'espacos',
    'equipado',
    'melhorias',
    'detalhes',
    'descricao',
    'imagem_url',
  ]),
  agente_ataques: Object.freeze([
    'nome',
    'dano',
    'critico_margem',
    'critico_multiplicador',
    'ataque_bonus',
    'tipo_dano',
    'alcance',
    'pericia',
    'atributo_dano',
    'municao',
    'dano_extra',
    'melhorias',
    'source_item_id',
    'selected_ammo_id',
    'descricao',
    'imagem_url',
  ]),
  agente_habilidades: Object.freeze([
    'nome',
    'fonte',
    'categoria',
    'elemento',
    'trilha',
    'afinidade',
    'descricao',
    'imagem_url',
  ]),
  agente_rituais: Object.freeze([
    'nome',
    'elemento',
    'circulo',
    'execucao',
    'alcance',
    'area',
    'alvo',
    'duracao',
    'efeito',
    'resistencia',
    'dados_base',
    'dados_discente',
    'dados_verdadeiro',
    'descricao',
    'imagem_url',
  ]),
  usuario_itens_custom: Object.freeze([
    'nome',
    'tipo',
    'subtipo',
    'categoria',
    'espacos',
    'melhorias',
    'detalhes',
    'descricao',
    'imagem_url',
    'source_local_id',
  ]),
});

export const OPTIONAL_UUID_FIELDS = Object.freeze({
  agente_ataques: Object.freeze(['source_item_id', 'selected_ammo_id']),
});

/**
 * Colunas da whitelist que aceitam NULL legitimamente no PostgreSQL (`sql/schema.sql`).
 * Todas as demais colunas da whitelist são NOT NULL e nunca podem receber null/undefined em lote.
 */
export const TABLE_NULLABLE_COLUMNS = Object.freeze({
  agentes: Object.freeze([
    'limites_itens_manual',
    'limite_credito_manual',
    'carga_max_manual',
    'source_local_id',
  ]),
  agente_itens: Object.freeze([]),
  agente_ataques: Object.freeze(['source_item_id', 'selected_ammo_id']),
  agente_habilidades: Object.freeze([]),
  agente_rituais: Object.freeze([]),
  usuario_itens_custom: Object.freeze(['source_local_id']),
});

/**
 * Defaults seguros por coluna alinhados integralmente a `TABLE_COLUMN_WHITELISTS` e `sql/schema.sql`.
 * Usados por `prepareBulkRows` para garantir payloads 100% homogêneos em bulk inserts do PostgREST.
 */
export const TABLE_COLUMN_DEFAULTS = Object.freeze({
  agentes: Object.freeze({
    nome: 'Novo Agente',
    jogador: '',
    origem: '',
    classe: 'Combatente',
    trilha: '',
    nex: 5,
    atributos: Object.freeze({ agi: 1, for: 1, int: 1, pre: 1, vig: 1 }),
    deslocamento_m: 9,
    pv_atual: 20,
    pv_max_extra: 0,
    san_atual: 12,
    san_max_extra: 0,
    pe_atual: 2,
    pe_max_extra: 0,
    defesa_equip: 0,
    defesa_outros: 0,
    protecao_texto: '',
    resistencias: '',
    proficiencias: '',
    pontos_prestigio: 0,
    limites_itens_manual: null,
    limite_credito_manual: null,
    carga_max_manual: null,
    pericias: Object.freeze({}),
    descricao: Object.freeze({
      anotacoes: '',
      aparencia: '',
      personalidade: '',
      historico: '',
      objetivo: '',
    }),
    portrait_url: '',
    source_local_id: null,
  }),
  agente_itens: Object.freeze({
    nome: 'Item',
    tipo: 'geral',
    subtipo: '',
    categoria: 0,
    espacos: 1,
    equipado: false,
    melhorias: Object.freeze([]),
    detalhes: Object.freeze({}),
    descricao: '',
    imagem_url: '',
  }),
  agente_ataques: Object.freeze({
    nome: 'Ataque',
    dano: '1d4',
    critico_margem: 20,
    critico_multiplicador: 2,
    ataque_bonus: 0,
    tipo_dano: '',
    alcance: '-',
    pericia: 'luta',
    atributo_dano: 'for',
    municao: '',
    dano_extra: Object.freeze([]),
    melhorias: Object.freeze([]),
    source_item_id: null,
    selected_ammo_id: null,
    descricao: '',
    imagem_url: '',
  }),
  agente_habilidades: Object.freeze({
    nome: 'Habilidade',
    fonte: 'custom',
    categoria: 'Geral',
    elemento: '',
    trilha: '',
    afinidade: false,
    descricao: '',
    imagem_url: '',
  }),
  agente_rituais: Object.freeze({
    nome: 'Ritual',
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
  }),
  usuario_itens_custom: Object.freeze({
    nome: 'Item Customizado',
    tipo: 'geral',
    subtipo: '',
    categoria: 0,
    espacos: 1,
    melhorias: Object.freeze([]),
    detalhes: Object.freeze({}),
    descricao: '',
    imagem_url: '',
    source_local_id: null,
  }),
});

function cloneDefaultValue(val) {
  if (val === null || typeof val !== 'object') return val;
  return structuredClone(val);
}

const IMAGE_URL_FIELDS = new Set(['portrait_url', 'imagem_url']);
const SOURCE_LOCAL_ID_FIELD = 'source_local_id';
const MAX_SOURCE_LOCAL_ID_LENGTH = 128;

function normalizeSourceLocalId(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') {
    throw new TypeError('[supabaseAdapter] Campo "source_local_id" deve ser uma string ou vazio.');
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_SOURCE_LOCAL_ID_LENGTH) {
    throw new TypeError('[supabaseAdapter] Campo "source_local_id" excede o limite permitido.');
  }
  return trimmed;
}
const ALLOWED_SUBTABLES = new Set([
  'agente_itens',
  'agente_ataques',
  'agente_habilidades',
  'agente_rituais',
]);

/**
 * Normaliza um campo UUID opcional para envio ao PostgreSQL:
 * - `null`, `undefined` ou string vazia/espaços -> `null`
 * - UUID válido (formato canônico 8-4-4-4-12) -> preservado (com trim)
 * - Qualquer outro valor -> lança TypeError (nunca gera UUID fictício nem envia lixo ao banco)
 */
export function normalizeOptionalUuid(value, fieldName = 'uuid') {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') {
    throw new TypeError(`[supabaseAdapter] Campo "${fieldName}" deve ser um UUID válido ou vazio.`);
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!UUID_REGEX.test(trimmed)) {
    throw new TypeError(`[supabaseAdapter] Valor inválido para o campo UUID "${fieldName}": "${trimmed}".`);
  }
  return trimmed;
}

/**
 * Filtra e prepara um payload/patch para uma tabela do schema Supabase usando
 * estritamente sua whitelist de colunas, normalização de UUIDs opcionais e
 * sanitização de URLs de imagem.
 */
export function prepareTablePayload(table, rawPayload) {
  const allowedCols = TABLE_COLUMN_WHITELISTS[table];
  if (!allowedCols) {
    throw new Error(`[supabaseAdapter] Tabela não suportada: "${table}".`);
  }
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    throw new TypeError(`[supabaseAdapter] Payload inválido para a tabela "${table}".`);
  }

  const optionalUuidSet = new Set(OPTIONAL_UUID_FIELDS[table] || []);
  const clean = {};

  for (const col of allowedCols) {
    if (!Object.prototype.hasOwnProperty.call(rawPayload, col)) continue;
    const val = rawPayload[col];
    if (val === undefined) continue;

    if (optionalUuidSet.has(col)) {
      clean[col] = normalizeOptionalUuid(val, col);
    } else if (col === SOURCE_LOCAL_ID_FIELD) {
      clean[col] = normalizeSourceLocalId(val);
    } else if (IMAGE_URL_FIELDS.has(col)) {
      clean[col] = sanitizeImageUrl(val);
    } else {
      clean[col] = val;
    }
  }

  return clean;
}

/**
 * Prepara um lote de registros para `.insert([...])` no PostgREST/Supabase:
 * - Aplica a whitelist estrita da tabela (`prepareTablePayload`);
 * - Garante que 100% dos objetos do lote possuam exatamente o mesmo conjunto de chaves;
 * - Preenche qualquer chave ausente (`undefined`) ou `null` em colunas `NOT NULL`
 *   com o default seguro definido em `TABLE_COLUMN_DEFAULTS`.
 */
export function prepareBulkRows(tableName, rows, options = {}) {
  const allowedCols = TABLE_COLUMN_WHITELISTS[tableName];
  const defaults = TABLE_COLUMN_DEFAULTS[tableName];
  if (!allowedCols || !defaults) {
    throw new Error(`[supabaseAdapter] Tabela não suportada para bulk insert: "${tableName}".`);
  }
  if (!Array.isArray(rows)) {
    throw new TypeError(`[supabaseAdapter] Esperado array de registros para "${tableName}".`);
  }
  if (rows.length === 0) return [];

  const nullableSet = new Set(TABLE_NULLABLE_COLUMNS[tableName] || []);
  const isSubtable = ALLOWED_SUBTABLES.has(tableName);
  const injectedAgenteId =
    options && typeof options.agenteId === 'string' && options.agenteId.trim()
      ? options.agenteId.trim()
      : null;

  return rows.map((rawRow) => {
    const filtered = prepareTablePayload(tableName, rawRow);
    const homogeneous = {};

    for (const col of allowedCols) {
      const hasVal = Object.prototype.hasOwnProperty.call(filtered, col);
      const val = hasVal ? filtered[col] : undefined;
      if (val === undefined || (val === null && !nullableSet.has(col))) {
        homogeneous[col] = cloneDefaultValue(defaults[col]);
      } else {
        homogeneous[col] = val;
      }
    }

    if (isSubtable) {
      const rowAgenteId =
        injectedAgenteId ||
        (typeof rawRow?.agente_id === 'string' && rawRow.agente_id.trim() ? rawRow.agente_id.trim() : null);
      if (rowAgenteId) {
        homogeneous.agente_id = rowAgenteId;
      }
    }

    return homogeneous;
  });
}

function assertAllowedSubtable(table) {
  if (!ALLOWED_SUBTABLES.has(table)) {
    throw new Error(`[supabaseAdapter] Subtabela inválida: "${table}".`);
  }
}

function executeMaybeSingle(builder) {
  if (builder && typeof builder.maybeSingle === 'function') {
    return builder.maybeSingle();
  }
  return builder.single();
}

function normalizeExpectedVersion(options) {
  if (!options || options.expectedVersion === undefined || options.expectedVersion === null) {
    return null;
  }
  const v = options.expectedVersion;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) {
    throw new SupabaseAdapterError(
      'SUPABASE_VALIDATION',
      'Versão esperada inválida para atualização da ficha.',
      { operation: 'updateAgente', expectedVersion: v }
    );
  }
  return v;
}

export function createSupabaseAdapter(supabaseClient) {
  if (!supabaseClient) {
    throw new Error('[supabaseAdapter] Cliente Supabase não inicializado.');
  }

  async function runQuery(operation, fn) {
    try {
      const result = await fn();
      if (result?.error) {
        throw normalizeSupabaseError(result.error, { operation });
      }
      return result;
    } catch (err) {
      throw normalizeSupabaseError(err, { operation });
    }
  }

  async function getSubItemById(table, id) {
    const { data } = await runQuery(`getSubItem:${table}`, () =>
      executeMaybeSingle(supabaseClient.from(table).select('*').eq('id', id))
    );
    return data || null;
  }

  return {
    mode: 'supabase',

    async listAgentes() {
      const { data } = await runQuery('listAgentes', () =>
        supabaseClient
          .from('agentes')
          .select('*')
          .order('updated_at', { ascending: false })
      );
      return data || [];
    },

    async getAgente(id) {
      const { data } = await runQuery('getAgente', () =>
        executeMaybeSingle(supabaseClient.from('agentes').select('*').eq('id', id))
      );
      return data || null;
    },

    async findAgenteBySourceLocalId(sourceLocalId) {
      const normalized = normalizeSourceLocalId(sourceLocalId);
      if (!normalized) return null;
      const { data } = await runQuery('findAgenteBySourceLocalId', () =>
        executeMaybeSingle(
          supabaseClient
            .from('agentes')
            .select('*')
            .eq('source_local_id', normalized)
        )
      );
      return data || null;
    },

    async createAgente(payload) {
      const safePayload = prepareTablePayload('agentes', payload);
      const { data } = await runQuery('createAgente', () =>
        supabaseClient
          .from('agentes')
          .insert(safePayload)
          .select()
          .single()
      );
      return data;
    },

    async updateAgente(id, patch, options = {}) {
      const expectedVersion = normalizeExpectedVersion(options);
      const safePatch = prepareTablePayload('agentes', patch);
      if (Object.keys(safePatch).length === 0) {
        return this.getAgente(id);
      }
      const { data } = await runQuery('updateAgente', () => {
        let query = supabaseClient
          .from('agentes')
          .update(safePatch)
          .eq('id', id);
        if (expectedVersion !== null) {
          query = query.eq('version', expectedVersion);
        }
        return executeMaybeSingle(query.select());
      });
      if (data) return data;
      if (expectedVersion !== null) {
        const current = await this.getAgente(id);
        if (current) {
          throw new SupabaseAdapterError(
            'SUPABASE_CONFLICT',
            'Esta ficha foi modificada em outra sessão ou dispositivo. Recarregue antes de salvar novamente.',
            {
              operation: 'updateAgente',
              expectedVersion,
              currentVersion: current.version ?? null,
            }
          );
        }
      }
      return null;
    },

    async deleteAgente(id) {
      await runQuery('deleteAgente', () =>
        supabaseClient.from('agentes').delete().eq('id', id)
      );
      return true;
    },

    async duplicateAgente(id) {
      const bundle = await this.exportAgenteBundle(id);
      if (!bundle) return null;
      bundle.agente.nome = `${bundle.agente.nome} (Cópia)`;
      return this.importAgenteBundle(bundle);
    },

    async exportAgenteBundle(id) {
      const agente = await this.getAgente(id);
      if (!agente) return null;
      const [ataques, habilidades, rituais, itens] = await Promise.all([
        this.listSubItems('agente_ataques', id),
        this.listSubItems('agente_habilidades', id),
        this.listSubItems('agente_rituais', id),
        this.listSubItems('agente_itens', id),
      ]);
      return {
        version: 'kaiser-op-v1',
        exported_at: new Date().toISOString(),
        agente: sanitizeAgenteForExport(agente),
        ataques,
        habilidades,
        rituais,
        itens,
      };
    },

    /**
     * Importa um bundle validado na ordem segura de integridade referencial:
     * 1. Valida/normaliza tudo via `validateAndNormalizeBundle()` antes de gravar.
     * 2. Cria o agente.
     * 3. Insere `agente_itens` e constrói o mapa `oldItemId -> newItemId`.
     * 4. Remapeia `source_item_id` e `selected_ammo_id` nos ataques (ou `null` se órfão).
     * 5. Insere `agente_ataques`, `agente_habilidades` e `agente_rituais`.
     * 6. Em caso de erro após criar o agente, executa rollback compensatório via
     *    `deleteAgente(created.id)` (que remove subtabelas por ON DELETE CASCADE)
     *    e propaga o erro original, registrando falha de compensação caso ocorra.
     */
    async importAgenteBundle(bundle, options = {}) {
      const normalized = validateAndNormalizeBundle(bundle);
      const sourceLocalId = normalizeSourceLocalId(options?.sourceLocalId);
      const agentePayload = sourceLocalId
        ? { ...normalized.agente, source_local_id: sourceLocalId }
        : normalized.agente;
      const created = await this.createAgente(agentePayload);

      try {
        const itemIdMap = new Map();
        const rawItens = Array.isArray(bundle?.itens) ? bundle.itens : [];

        if (normalized.itens.length > 0) {
          const itemRows = prepareBulkRows('agente_itens', normalized.itens, { agenteId: created.id });
          const { data: insertedItems } = await runQuery('import:agente_itens', () =>
            supabaseClient.from('agente_itens').insert(itemRows).select()
          );
          const createdItems = Array.isArray(insertedItems) ? insertedItems : [];
          createdItems.forEach((inserted, idx) => {
            const rawOldId = typeof rawItens[idx]?.id === 'string' ? rawItens[idx].id.trim() : '';
            if (rawOldId && inserted?.id) {
              itemIdMap.set(rawOldId, inserted.id);
            }
          });
        }

        if (normalized.ataques.length > 0) {
          const remappedAttacks = normalized.ataques.map((row) => ({
            ...row,
            source_item_id:
              row.source_item_id && itemIdMap.has(row.source_item_id)
                ? itemIdMap.get(row.source_item_id)
                : null,
            selected_ammo_id:
              row.selected_ammo_id && itemIdMap.has(row.selected_ammo_id)
                ? itemIdMap.get(row.selected_ammo_id)
                : null,
          }));
          const attackRows = prepareBulkRows('agente_ataques', remappedAttacks, { agenteId: created.id });
          await runQuery('import:agente_ataques', () =>
            supabaseClient.from('agente_ataques').insert(attackRows)
          );
        }

        if (normalized.habilidades.length > 0) {
          const habRows = prepareBulkRows('agente_habilidades', normalized.habilidades, { agenteId: created.id });
          await runQuery('import:agente_habilidades', () =>
            supabaseClient.from('agente_habilidades').insert(habRows)
          );
        }

        if (normalized.rituais.length > 0) {
          const ritRows = prepareBulkRows('agente_rituais', normalized.rituais, { agenteId: created.id });
          await runQuery('import:agente_rituais', () =>
            supabaseClient.from('agente_rituais').insert(ritRows)
          );
        }

        return created;
      } catch (importErr) {
        const normalizedErr = normalizeSupabaseError(importErr, { operation: 'importAgenteBundle' });
        try {
          await this.deleteAgente(created.id);
          normalizedErr.details = {
            ...normalizedErr.details,
            rollbackAttempted: true,
            rollbackSucceeded: true,
          };
        } catch (rollbackErr) {
          console.error('[supabaseAdapter] Falha no rollback compensatório da importação:', rollbackErr);
          normalizedErr.details = {
            ...normalizedErr.details,
            rollbackAttempted: true,
            rollbackSucceeded: false,
            rollbackError: rollbackErr,
            orphanedAgenteId: created.id,
          };
        }
        throw normalizedErr;
      }
    },

    async listSubItems(table, agenteId) {
      assertAllowedSubtable(table);
      const { data } = await runQuery(`listSubItems:${table}`, () => {
        let query = supabaseClient
          .from(table)
          .select('*')
          .eq('agente_id', agenteId)
          .order('created_at', { ascending: true });
        if (query && typeof query.order === 'function') {
          query = query.order('id', { ascending: true });
        }
        return query;
      });
      return data || [];
    },

    async createSubItem(table, agenteId, payload) {
      assertAllowedSubtable(table);
      const safePayload = {
        ...prepareTablePayload(table, payload),
        agente_id: agenteId,
      };
      const { data } = await runQuery(`createSubItem:${table}`, () =>
        supabaseClient
          .from(table)
          .insert(safePayload)
          .select()
          .single()
      );
      return data;
    },

    async updateSubItem(table, id, patch) {
      assertAllowedSubtable(table);
      const safePatch = prepareTablePayload(table, patch);
      if (Object.keys(safePatch).length === 0) {
        return getSubItemById(table, id);
      }
      const { data } = await runQuery(`updateSubItem:${table}`, () =>
        executeMaybeSingle(
          supabaseClient
            .from(table)
            .update(safePatch)
            .eq('id', id)
            .select()
        )
      );
      return data || null;
    },

    async deleteSubItem(table, id) {
      assertAllowedSubtable(table);
      await runQuery(`deleteSubItem:${table}`, () =>
        supabaseClient.from(table).delete().eq('id', id)
      );
      return true;
    },

    async listCustomItens() {
      const { data } = await runQuery('listCustomItens', () =>
        supabaseClient
          .from('usuario_itens_custom')
          .select('*')
          .order('created_at', { ascending: false })
      );
      return data || [];
    },

    async findCustomItemBySourceLocalId(sourceLocalId) {
      const normalized = normalizeSourceLocalId(sourceLocalId);
      if (!normalized) return null;
      const { data } = await runQuery('findCustomItemBySourceLocalId', () =>
        executeMaybeSingle(
          supabaseClient
            .from('usuario_itens_custom')
            .select('*')
            .eq('source_local_id', normalized)
        )
      );
      return data || null;
    },

    async createCustomItem(payload) {
      const safePayload = prepareTablePayload('usuario_itens_custom', payload);
      const { data } = await runQuery('createCustomItem', () =>
        supabaseClient
          .from('usuario_itens_custom')
          .insert(safePayload)
          .select()
          .single()
      );
      return data;
    },

    async deleteCustomItem(id) {
      await runQuery('deleteCustomItem', () =>
        supabaseClient.from('usuario_itens_custom').delete().eq('id', id)
      );
      return true;
    },
  };
}
