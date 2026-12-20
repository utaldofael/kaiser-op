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

import { sanitizeImageUrl } from '../utils/sanitize.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  ]),
});

export const OPTIONAL_UUID_FIELDS = Object.freeze({
  agente_ataques: Object.freeze(['source_item_id', 'selected_ammo_id']),
});

const IMAGE_URL_FIELDS = new Set(['portrait_url', 'imagem_url']);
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
    } else if (IMAGE_URL_FIELDS.has(col)) {
      clean[col] = sanitizeImageUrl(val);
    } else {
      clean[col] = val;
    }
  }

  return clean;
}

function assertAllowedSubtable(table) {
  if (!ALLOWED_SUBTABLES.has(table)) {
    throw new Error(`[supabaseAdapter] Subtabela inválida: "${table}".`);
  }
}

export function createSupabaseAdapter(supabaseClient) {
  if (!supabaseClient) {
    throw new Error('[supabaseAdapter] Cliente Supabase não inicializado.');
  }

  return {
    mode: 'supabase',

    async listAgentes() {
      const { data, error } = await supabaseClient
        .from('agentes')
        .select('*')
        .order('updated_at', { ascending: false });
      if (error) throw error;
      return data || [];
    },

    async getAgente(id) {
      const { data, error } = await supabaseClient
        .from('agentes')
        .select('*')
        .eq('id', id)
        .single();
      if (error) throw error;
      return data;
    },

    async createAgente(payload) {
      const safePayload = prepareTablePayload('agentes', payload);
      const { data, error } = await supabaseClient
        .from('agentes')
        .insert(safePayload)
        .select()
        .single();
      if (error) throw error;
      return data;
    },

    async updateAgente(id, patch) {
      const safePatch = prepareTablePayload('agentes', patch);
      const { data, error } = await supabaseClient
        .from('agentes')
        .update(safePatch)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },

    async deleteAgente(id) {
      const { error } = await supabaseClient.from('agentes').delete().eq('id', id);
      if (error) throw error;
      return true;
    },

    async duplicateAgente(id) {
      const bundle = await this.exportAgenteBundle(id);
      if (!bundle) return null;
      bundle.agente.nome = `${bundle.agente.nome} (Cópia)`;
      return this.importAgenteBundle(bundle);
    },

    async exportAgenteBundle(id) {
      const [agente, ataques, habilidades, rituais, itens] = await Promise.all([
        this.getAgente(id),
        this.listSubItems('agente_ataques', id),
        this.listSubItems('agente_habilidades', id),
        this.listSubItems('agente_rituais', id),
        this.listSubItems('agente_itens', id),
      ]);
      return {
        version: 'kaiser-op-v1',
        exported_at: new Date().toISOString(),
        agente,
        ataques,
        habilidades,
        rituais,
        itens,
      };
    },

    async importAgenteBundle(bundle) {
      const agenteData = prepareTablePayload('agentes', bundle.agente);
      const created = await this.createAgente(agenteData);

      const copyRows = async (table, rows = []) => {
        if (!rows.length) return;
        assertAllowedSubtable(table);
        const sanitized = rows.map((row) => ({
          ...prepareTablePayload(table, row),
          agente_id: created.id,
        }));
        const { error } = await supabaseClient.from(table).insert(sanitized);
        if (error) throw error;
      };

      await Promise.all([
        copyRows('agente_ataques', bundle.ataques),
        copyRows('agente_habilidades', bundle.habilidades),
        copyRows('agente_rituais', bundle.rituais),
        copyRows('agente_itens', bundle.itens),
      ]);

      return created;
    },

    async listSubItems(table, agenteId) {
      assertAllowedSubtable(table);
      const { data, error } = await supabaseClient
        .from(table)
        .select('*')
        .eq('agente_id', agenteId)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return data || [];
    },

    async createSubItem(table, agenteId, payload) {
      assertAllowedSubtable(table);
      const safePayload = {
        ...prepareTablePayload(table, payload),
        agente_id: agenteId,
      };
      const { data, error } = await supabaseClient
        .from(table)
        .insert(safePayload)
        .select()
        .single();
      if (error) throw error;
      return data;
    },

    async updateSubItem(table, id, patch) {
      assertAllowedSubtable(table);
      const safePatch = prepareTablePayload(table, patch);
      const { data, error } = await supabaseClient
        .from(table)
        .update(safePatch)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },

    async deleteSubItem(table, id) {
      assertAllowedSubtable(table);
      const { error } = await supabaseClient.from(table).delete().eq('id', id);
      if (error) throw error;
      return true;
    },

    async listCustomItens() {
      const { data, error } = await supabaseClient
        .from('usuario_itens_custom')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data || [];
    },

    async createCustomItem(payload) {
      const safePayload = prepareTablePayload('usuario_itens_custom', payload);
      const { data, error } = await supabaseClient
        .from('usuario_itens_custom')
        .insert(safePayload)
        .select()
        .single();
      if (error) throw error;
      return data;
    },

    async deleteCustomItem(id) {
      const { error } = await supabaseClient
        .from('usuario_itens_custom')
        .delete()
        .eq('id', id);
      if (error) throw error;
      return true;
    },
  };
}
