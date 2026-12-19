/**
 * Adaptador Local (localStorage) — Persistência temporária para GitHub Pages.
 * Espelha exatamente as 5 tabelas do Supabase:
 *   - agentes
 *   - agente_ataques
 *   - agente_habilidades
 *   - agente_rituais
 *   - agente_itens
 */

const STORAGE_KEY = 'kaiser_op_db_v1';

function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
}

function createEmptyDb() {
  return {
    agentes: [],
    agente_ataques: [],
    agente_habilidades: [],
    agente_rituais: [],
    agente_itens: [],
  };
}

function readDb() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyDb();
    const parsed = JSON.parse(raw);
    return {
      ...createEmptyDb(),
      ...parsed,
    };
  } catch (err) {
    console.error('[localAdapter] Erro ao ler localStorage:', err);
    return createEmptyDb();
  }
}

function writeDb(db) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

export const localAdapter = {
  mode: 'local',

  // --- AGENTES ---
  async listAgentes() {
    const db = readDb();
    return [...db.agentes].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
  },

  async getAgente(id) {
    const db = readDb();
    return db.agentes.find((a) => a.id === id) || null;
  },

  async createAgente(data) {
    const db = readDb();
    const now = new Date().toISOString();
    const agente = {
      ...data,
      id: generateId(),
      created_at: now,
      updated_at: now,
    };
    db.agentes.push(agente);
    writeDb(db);
    return agente;
  },

  async updateAgente(id, patch) {
    const db = readDb();
    const idx = db.agentes.findIndex((a) => a.id === id);
    if (idx === -1) return null;
    db.agentes[idx] = {
      ...db.agentes[idx],
      ...patch,
      id,
      updated_at: new Date().toISOString(),
    };
    writeDb(db);
    return db.agentes[idx];
  },

  async deleteAgente(id) {
    const db = readDb();
    db.agentes = db.agentes.filter((a) => a.id !== id);
    db.agente_ataques = db.agente_ataques.filter((r) => r.agente_id !== id);
    db.agente_habilidades = db.agente_habilidades.filter((r) => r.agente_id !== id);
    db.agente_rituais = db.agente_rituais.filter((r) => r.agente_id !== id);
    db.agente_itens = db.agente_itens.filter((r) => r.agente_id !== id);
    writeDb(db);
    return true;
  },

  async duplicateAgente(id) {
    const db = readDb();
    const original = db.agentes.find((a) => a.id === id);
    if (!original) return null;

    const now = new Date().toISOString();
    const newId = generateId();
    const clone = {
      ...structuredClone(original),
      id: newId,
      nome: `${original.nome} (Cópia)`,
      created_at: now,
      updated_at: now,
    };
    db.agentes.push(clone);

    const subTables = ['agente_ataques', 'agente_habilidades', 'agente_rituais', 'agente_itens'];
    for (const table of subTables) {
      const rows = db[table].filter((r) => r.agente_id === id);
      for (const row of rows) {
        db[table].push({
          ...structuredClone(row),
          id: generateId(),
          agente_id: newId,
        });
      }
    }

    writeDb(db);
    return clone;
  },

  async exportAgenteBundle(id) {
    const db = readDb();
    const agente = db.agentes.find((a) => a.id === id);
    if (!agente) return null;
    return {
      version: 'kaiser-op-v1',
      exported_at: new Date().toISOString(),
      agente: structuredClone(agente),
      ataques: db.agente_ataques.filter((r) => r.agente_id === id),
      habilidades: db.agente_habilidades.filter((r) => r.agente_id === id),
      rituais: db.agente_rituais.filter((r) => r.agente_id === id),
      itens: db.agente_itens.filter((r) => r.agente_id === id),
    };
  },

  async importAgenteBundle(bundle) {
    if (!bundle?.agente) throw new Error('Arquivo JSON inválido para importação.');
    const db = readDb();
    const now = new Date().toISOString();
    const newId = generateId();

    const agente = {
      ...bundle.agente,
      id: newId,
      created_at: now,
      updated_at: now,
    };
    db.agentes.push(agente);

    const mapInsert = (table, list = []) => {
      for (const row of list) {
        db[table].push({
          ...row,
          id: generateId(),
          agente_id: newId,
        });
      }
    };

    mapInsert('agente_ataques', bundle.ataques);
    mapInsert('agente_habilidades', bundle.habilidades);
    mapInsert('agente_rituais', bundle.rituais);
    mapInsert('agente_itens', bundle.itens);

    writeDb(db);
    return agente;
  },

  // --- SUBTABELAS GENÉRICAS (ataques, habilidades, rituais, itens) ---
  async listSubItems(table, agenteId) {
    const db = readDb();
    return (db[table] || []).filter((r) => r.agente_id === agenteId);
  },

  async createSubItem(table, agenteId, data) {
    const db = readDb();
    const item = {
      ...data,
      id: generateId(),
      agente_id: agenteId,
    };
    db[table].push(item);
    writeDb(db);
    return item;
  },

  async updateSubItem(table, id, patch) {
    const db = readDb();
    const idx = (db[table] || []).findIndex((r) => r.id === id);
    if (idx === -1) return null;
    db[table][idx] = {
      ...db[table][idx],
      ...patch,
      id,
    };
    writeDb(db);
    return db[table][idx];
  },

  async deleteSubItem(table, id) {
    const db = readDb();
    db[table] = (db[table] || []).filter((r) => r.id !== id);
    writeDb(db);
    return true;
  },
};
