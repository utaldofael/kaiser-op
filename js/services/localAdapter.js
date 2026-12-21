/**
 * Adaptador Local (localStorage) — Persistência temporária para GitHub Pages.
 * Espelha exatamente as 5 tabelas do Supabase:
 *   - agentes
 *   - agente_ataques
 *   - agente_habilidades
 *   - agente_rituais
 *   - agente_itens
 */

import { isPlainObject, sanitizeAgenteForExport, sanitizeImageUrl, validateAndNormalizeBundle } from '../utils/sanitize.js';

export const STORAGE_KEY = 'kaiser_op_db_v1';
export const CORRUPTED_BACKUP_KEY = 'kaiser_op_db_v1_corrupted_backup';
export const CORRUPTED_META_KEY = 'kaiser_op_db_v1_corrupted_meta';

const TABLE_KEYS = [
  'agentes',
  'agente_ataques',
  'agente_habilidades',
  'agente_rituais',
  'agente_itens',
];

export class StorageIntegrityError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'StorageIntegrityError';
    this.code = code;
    this.details = details;
  }
}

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

function isQuotaError(err) {
  return (
    err?.name === 'QuotaExceededError' ||
    err?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    err?.code === 22 ||
    err?.code === 1014
  );
}

function preserveCorruptedBackup(raw, reason) {
  let backupSaved = false;
  try {
    const existingBackup = localStorage.getItem(CORRUPTED_BACKUP_KEY);
    if (existingBackup !== raw) {
      localStorage.setItem(CORRUPTED_BACKUP_KEY, raw);
    }
    localStorage.setItem(
      CORRUPTED_META_KEY,
      JSON.stringify({
        backed_up_at: new Date().toISOString(),
        original_key: STORAGE_KEY,
        reason: String(reason || 'JSON inválido'),
        length: raw.length,
      })
    );
    backupSaved = true;
  } catch (backupErr) {
    console.error('[localAdapter] Falha ao gravar backup do conteúdo corrompido:', backupErr);
  }
  return backupSaved;
}

function parseAndValidateRawDb(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { valid: false, reason: `JSON malformado (${err.message})` };
  }

  if (!isPlainObject(parsed)) {
    return { valid: false, reason: 'Raiz do armazenamento não é um objeto JSON válido.' };
  }

  for (const key of TABLE_KEYS) {
    if (parsed[key] !== undefined && !Array.isArray(parsed[key])) {
      return { valid: false, reason: `Tabela "${key}" corrompida (esperado array).` };
    }
  }

  return {
    valid: true,
    db: {
      ...createEmptyDb(),
      ...parsed,
    },
  };
}

function throwCorruptedError(raw, reason) {
  const backupSaved = preserveCorruptedBackup(raw, reason);
  const backupNotice = backupSaved
    ? `Um backup do conteúdo original foi preservado em "${CORRUPTED_BACKUP_KEY}".`
    : 'Não foi possível criar uma cópia de backup extra, mas os dados originais foram mantidos intactos.';

  throw new StorageIntegrityError(
    'STORAGE_CORRUPTED',
    `Os dados locais estão corrompidos (${reason}). ${backupNotice} As gravações foram bloqueadas para evitar sobrescrever seus dados.`,
    {
      backupKey: CORRUPTED_BACKUP_KEY,
      backupSaved,
      reason,
    }
  );
}

function readDb() {
  let raw;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch (err) {
    throw new StorageIntegrityError(
      'STORAGE_READ_FAILED',
      'Não foi possível acessar o armazenamento local (localStorage). Verifique as permissões do navegador.',
      { cause: err }
    );
  }

  if (raw === null) return createEmptyDb();

  const result = parseAndValidateRawDb(raw);
  if (!result.valid) {
    throwCorruptedError(raw, result.reason);
  }
  return result.db;
}

function writeDb(db) {
  // Impede que qualquer gravação sobrescreva dados corrompidos potencialmente recuperáveis
  let existingRaw = null;
  try {
    existingRaw = localStorage.getItem(STORAGE_KEY);
  } catch (err) {
    throw new StorageIntegrityError(
      'STORAGE_READ_FAILED',
      'Não foi possível verificar o armazenamento local antes de salvar.',
      { cause: err }
    );
  }

  if (existingRaw !== null) {
    const check = parseAndValidateRawDb(existingRaw);
    if (!check.valid) {
      throwCorruptedError(existingRaw, check.reason);
    }
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch (err) {
    if (isQuotaError(err)) {
      throw new StorageIntegrityError(
        'STORAGE_QUOTA_EXCEEDED',
        'Não foi possível salvar: o espaço do armazenamento local (localStorage) está cheio. Exporte ou remova fichas antigas para liberar espaço.',
        { cause: err }
      );
    }
    throw new StorageIntegrityError(
      'STORAGE_WRITE_FAILED',
      'Não foi possível salvar os dados no armazenamento local. Verifique se o navegador permite gravação em localStorage.',
      { cause: err }
    );
  }
}

function resolveAgenteVersion(agente) {
  return Number.isInteger(agente?.version) && agente.version >= 1 ? agente.version : 1;
}

function remapItemRef(rawRef, itemIdMap) {
  if (typeof rawRef !== 'string') return null;
  const trimmed = rawRef.trim();
  if (!trimmed) return null;
  return itemIdMap.has(trimmed) ? itemIdMap.get(trimmed) : null;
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
    const safeData = { ...data };
    if (safeData.portrait_url !== undefined) {
      safeData.portrait_url = sanitizeImageUrl(safeData.portrait_url);
    }
    const agente = {
      ...safeData,
      id: generateId(),
      version: 1,
      created_at: now,
      updated_at: now,
    };
    db.agentes.push(agente);
    writeDb(db);
    return agente;
  },

  async updateAgente(id, patch, options = {}) {
    const db = readDb();
    const idx = db.agentes.findIndex((a) => a.id === id);
    if (idx === -1) return null;

    const currentVersion = resolveAgenteVersion(db.agentes[idx]);
    const expectedVersion = options?.expectedVersion;
    if (expectedVersion !== undefined && expectedVersion !== null) {
      if (typeof expectedVersion !== 'number' || !Number.isInteger(expectedVersion) || expectedVersion < 1) {
        throw new StorageIntegrityError(
          'SUPABASE_VALIDATION',
          'Versão esperada inválida para atualização da ficha.',
          { operation: 'updateAgente', expectedVersion }
        );
      }
      if (currentVersion !== expectedVersion) {
        throw new StorageIntegrityError(
          'SUPABASE_CONFLICT',
          'Esta ficha foi modificada em outra sessão ou dispositivo. Recarregue antes de salvar novamente.',
          {
            operation: 'updateAgente',
            expectedVersion,
            currentVersion,
          }
        );
      }
    }

    const { version: _ignoredVersion, ...safePatch } = { ...patch };
    if (safePatch.portrait_url !== undefined) {
      safePatch.portrait_url = sanitizeImageUrl(safePatch.portrait_url);
    }
    db.agentes[idx] = {
      ...db.agentes[idx],
      ...safePatch,
      id,
      version: currentVersion + 1,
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
      version: 1,
      created_at: now,
      updated_at: now,
    };
    db.agentes.push(clone);

    const itemIdMap = new Map();
    const origItens = db.agente_itens.filter((r) => r.agente_id === id);
    for (const row of origItens) {
      const clonedItemId = generateId();
      itemIdMap.set(row.id, clonedItemId);
      db.agente_itens.push({
        ...structuredClone(row),
        id: clonedItemId,
        agente_id: newId,
      });
    }

    const origAtaques = db.agente_ataques.filter((r) => r.agente_id === id);
    for (const row of origAtaques) {
      const cloned = {
        ...structuredClone(row),
        id: generateId(),
        agente_id: newId,
      };
      if (cloned.source_item_id !== undefined) {
        cloned.source_item_id = remapItemRef(cloned.source_item_id, itemIdMap);
      }
      if (cloned.selected_ammo_id !== undefined) {
        cloned.selected_ammo_id = remapItemRef(cloned.selected_ammo_id, itemIdMap);
      }
      db.agente_ataques.push(cloned);
    }

    for (const table of ['agente_habilidades', 'agente_rituais']) {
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
      agente: sanitizeAgenteForExport(agente),
      ataques: db.agente_ataques.filter((r) => r.agente_id === id),
      habilidades: db.agente_habilidades.filter((r) => r.agente_id === id),
      rituais: db.agente_rituais.filter((r) => r.agente_id === id),
      itens: db.agente_itens.filter((r) => r.agente_id === id),
    };
  },

  async importAgenteBundle(bundle) {
    const normalized = validateAndNormalizeBundle(bundle);
    const db = readDb();
    const now = new Date().toISOString();
    const newId = generateId();

    const agente = {
      ...normalized.agente,
      id: newId,
      version: 1,
      created_at: now,
      updated_at: now,
    };
    db.agentes.push(agente);

    const itemIdMap = new Map();
    const rawItens = Array.isArray(bundle?.itens) ? bundle.itens : [];
    normalized.itens.forEach((row, idx) => {
      const newItemId = generateId();
      const rawOldId = typeof rawItens[idx]?.id === 'string' ? rawItens[idx].id.trim() : '';
      if (rawOldId) {
        itemIdMap.set(rawOldId, newItemId);
      }
      db.agente_itens.push({
        ...row,
        id: newItemId,
        agente_id: newId,
      });
    });

    for (const row of normalized.ataques) {
      const inserted = {
        ...row,
        id: generateId(),
        agente_id: newId,
      };
      if (inserted.source_item_id !== undefined) {
        inserted.source_item_id = remapItemRef(inserted.source_item_id, itemIdMap);
      }
      inserted.selected_ammo_id = remapItemRef(inserted.selected_ammo_id, itemIdMap);
      db.agente_ataques.push(inserted);
    }

    const mapInsert = (table, list = []) => {
      for (const row of list) {
        db[table].push({
          ...row,
          id: generateId(),
          agente_id: newId,
        });
      }
    };

    mapInsert('agente_habilidades', normalized.habilidades);
    mapInsert('agente_rituais', normalized.rituais);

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

  // --- BIBLIOTECA PESSOAL (MEUS ITENS) ---
  async listCustomItens() {
    try {
      const raw = localStorage.getItem('kaiser_op_custom_itens_v1');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  async createCustomItem(data) {
    const list = await this.listCustomItens();
    const safeData = { ...data };
    if (safeData.imagem_url !== undefined) {
      safeData.imagem_url = sanitizeImageUrl(safeData.imagem_url);
    }
    const item = {
      ...safeData,
      id: generateId(),
      created_at: new Date().toISOString(),
    };
    list.unshift(item);
    try {
      localStorage.setItem('kaiser_op_custom_itens_v1', JSON.stringify(list));
    } catch (err) {
      if (isQuotaError(err)) {
        throw new StorageIntegrityError(
          'STORAGE_QUOTA_EXCEEDED',
          'Não foi possível salvar em Meus Itens: armazenamento local cheio.',
          { cause: err }
        );
      }
      throw err;
    }
    return item;
  },

  async deleteCustomItem(id) {
    const list = await this.listCustomItens();
    const next = list.filter((item) => item.id !== id);
    localStorage.setItem('kaiser_op_custom_itens_v1', JSON.stringify(next));
    return true;
  },
};
