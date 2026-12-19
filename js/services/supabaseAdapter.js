/**
 * Adaptador Supabase (Skeleton pronto para integração).
 *
 * Como ativar quando o banco estiver configurado:
 * 1. Executar `sql/schema.sql` no SQL Editor do Supabase (com RLS ativo).
 * 2. Carregar `@supabase/supabase-js` via CDN ESM:
 *      import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
 * 3. Fornecer apenas a URL do projeto e a chave pública (`anon key`) via config externa.
 *    NUNCA colocar `service_role key` no código front-end.
 * 4. Trocar o adapter ativo em `js/services/repository.js`.
 */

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
      const { data, error } = await supabaseClient
        .from('agentes')
        .insert(payload)
        .select()
        .single();
      if (error) throw error;
      return data;
    },

    async updateAgente(id, patch) {
      const { data, error } = await supabaseClient
        .from('agentes')
        .update({ ...patch, updated_at: new Date().toISOString() })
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
      const { id: _id, created_at: _c, updated_at: _u, ...agenteData } = bundle.agente;
      const created = await this.createAgente(agenteData);

      const copyRows = async (table, rows = []) => {
        if (!rows.length) return;
        const sanitized = rows.map(({ id: _rid, agente_id: _aid, ...rest }) => ({
          ...rest,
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
      const { data, error } = await supabaseClient
        .from(table)
        .select('*')
        .eq('agente_id', agenteId);
      if (error) throw error;
      return data || [];
    },

    async createSubItem(table, agenteId, payload) {
      const { data, error } = await supabaseClient
        .from(table)
        .insert({ ...payload, agente_id: agenteId })
        .select()
        .single();
      if (error) throw error;
      return data;
    },

    async updateSubItem(table, id, patch) {
      const { data, error } = await supabaseClient
        .from(table)
        .update(patch)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },

    async deleteSubItem(table, id) {
      const { error } = await supabaseClient.from(table).delete().eq('id', id);
      if (error) throw error;
      return true;
    },
  };
}
