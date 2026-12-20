/**
 * Serviço de Recuperação de Alterações Pendentes — kaiser-op
 *
 * Garantias:
 * - Armazenamento dedicado por usuário em localStorage:
 *   `kaiser_op_pending_recovery_v1::<userId>` (sobrevive a reload).
 * - NUNCA modifica `kaiser_op_db_v1` nem `kaiser_op_custom_itens_v1`.
 * - Isolamento rigoroso: cada snapshot é vinculado a `(userId, agenteId)`;
 *   Usuário B nunca visualiza, aplica ou descarta snapshots de Usuário A.
 * - Mesclagem segura de patches (campos independentes preservados; valores
 *   absolutos mais recentes prevalecem sem duplicar deltas).
 * - Remoção do snapshot SOMENTE após confirmação de persistência pelo servidor.
 */

import { isPlainObject } from '../utils/sanitize.js';

export const PENDING_RECOVERY_VERSION = 1;
export const PENDING_RECOVERY_PREFIX = 'kaiser_op_pending_recovery_v1::';

export class RecoveryStorageError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'RecoveryStorageError';
    this.code = 'RECOVERY_STORAGE_FAILED';
    this.details = details;
  }
}

const NESTED_MERGE_KEYS = new Set([
  'pericias',
  'atributos',
  'descricao',
  'limites_itens_manual',
]);

function assertSafeUserId(userId) {
  if (typeof userId !== 'string' || !userId.trim()) {
    throw new TypeError('[pendingRecoveryService] userId válido é obrigatório.');
  }
  return userId.trim();
}

function assertSafeAgenteId(agenteId) {
  if (typeof agenteId !== 'string' || !agenteId.trim()) {
    throw new TypeError('[pendingRecoveryService] agenteId válido é obrigatório.');
  }
  return agenteId.trim();
}

function generateSnapshotId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `rec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

export function getPendingRecoveryKey(userId) {
  return `${PENDING_RECOVERY_PREFIX}${assertSafeUserId(userId)}`;
}

/**
 * Mescla dois patches de agente de forma segura e determinística:
 * - Campos escalares: o valor mais recente prevalece.
 * - Objetos aninhados conhecidos (`pericias`, `atributos`, `descricao`,
 *   `limites_itens_manual`): mesclagem por subchave para não perder edições
 *   em campos independentes.
 */
export function mergeAgentPatches(prevPatch, nextPatch) {
  const base = isPlainObject(prevPatch) ? structuredClone(prevPatch) : {};
  if (!isPlainObject(nextPatch)) return base;

  for (const [key, val] of Object.entries(nextPatch)) {
    if (val === undefined) continue;
    if (NESTED_MERGE_KEYS.has(key) && isPlainObject(val)) {
      const prevNested = isPlainObject(base[key]) ? base[key] : {};
      base[key] = { ...prevNested, ...structuredClone(val) };
    } else {
      base[key] = structuredClone(val);
    }
  }
  return base;
}

function readUserStore(userId) {
  const safeUserId = assertSafeUserId(userId);
  const key = getPendingRecoveryKey(safeUserId);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) {
      return { version: PENDING_RECOVERY_VERSION, userId: safeUserId, snapshots: {} };
    }
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed) || !isPlainObject(parsed.snapshots)) {
      return { version: PENDING_RECOVERY_VERSION, userId: safeUserId, snapshots: {} };
    }
    const cleanSnapshots = {};
    for (const [aid, rec] of Object.entries(parsed.snapshots)) {
      if (!isPlainObject(rec)) continue;
      if (rec.userId !== safeUserId || rec.agenteId !== aid) continue;
      if (!isPlainObject(rec.patch) || Object.keys(rec.patch).length === 0) continue;
      cleanSnapshots[aid] = {
        id: typeof rec.id === 'string' && rec.id ? rec.id : generateSnapshotId(),
        userId: safeUserId,
        agenteId: aid,
        agenteNome: typeof rec.agenteNome === 'string' ? rec.agenteNome : '',
        baseVersion:
          Number.isInteger(rec.baseVersion) && rec.baseVersion >= 1 ? rec.baseVersion : null,
        patch: structuredClone(rec.patch),
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
        reason: typeof rec.reason === 'string' ? rec.reason : 'SESSION_EXPIRED',
        requiresManualReview: Boolean(rec.requiresManualReview),
        notes: Array.isArray(rec.notes) ? rec.notes.filter((n) => typeof n === 'string') : [],
      };
    }
    return {
      version: PENDING_RECOVERY_VERSION,
      userId: safeUserId,
      snapshots: cleanSnapshots,
    };
  } catch {
    return { version: PENDING_RECOVERY_VERSION, userId: safeUserId, snapshots: {} };
  }
}

function writeUserStore(userId, store) {
  const safeUserId = assertSafeUserId(userId);
  const key = getPendingRecoveryKey(safeUserId);
  const hasEntries = store.snapshots && Object.keys(store.snapshots).length > 0;
  try {
    if (!hasEntries) {
      localStorage.removeItem(key);
      return { ok: true };
    }
    localStorage.setItem(
      key,
      JSON.stringify({
        version: PENDING_RECOVERY_VERSION,
        userId: safeUserId,
        snapshots: store.snapshots,
      })
    );
    return { ok: true };
  } catch (err) {
    throw new RecoveryStorageError(
      'Não foi possível salvar o snapshot de recuperação no armazenamento local do navegador.',
      { cause: err, key }
    );
  }
}

/**
 * Salva ou mescla um snapshot de alterações pendentes para `(userId, agenteId)`.
 * Preserva a `baseVersion` mais antiga ainda não confirmada no servidor.
 */
export function savePendingRecoverySnapshot({
  userId,
  agenteId,
  agenteNome = '',
  baseVersion = null,
  patch,
  reason = 'SESSION_EXPIRED',
  requiresManualReview = false,
  note = '',
}) {
  const safeUserId = assertSafeUserId(userId);
  const safeAgenteId = assertSafeAgenteId(agenteId);
  if (!isPlainObject(patch) || Object.keys(patch).length === 0) {
    return null;
  }

  const store = readUserStore(safeUserId);
  const prev = store.snapshots[safeAgenteId] || null;
  const mergedPatch = mergeAgentPatches(prev?.patch || {}, patch);
  const safeBaseVersion =
    prev?.baseVersion ??
    (Number.isInteger(baseVersion) && baseVersion >= 1 ? baseVersion : null);

  const notes = [...(prev?.notes || [])];
  if (typeof note === 'string' && note.trim() && !notes.includes(note.trim())) {
    notes.push(note.trim());
  }

  const record = {
    id: prev?.id || generateSnapshotId(),
    userId: safeUserId,
    agenteId: safeAgenteId,
    agenteNome: String(agenteNome || prev?.agenteNome || '').trim(),
    baseVersion: safeBaseVersion,
    patch: mergedPatch,
    updatedAt: new Date().toISOString(),
    reason: String(reason || prev?.reason || 'SESSION_EXPIRED'),
    requiresManualReview: Boolean(prev?.requiresManualReview || requiresManualReview),
    notes,
  };

  store.snapshots[safeAgenteId] = record;
  writeUserStore(safeUserId, store);
  return structuredClone(record);
}

export function listPendingRecoverySnapshots(userId) {
  if (typeof userId !== 'string' || !userId.trim()) return [];
  const store = readUserStore(userId.trim());
  return Object.values(store.snapshots)
    .map((rec) => structuredClone(rec))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export function getPendingRecoverySnapshot(userId, agenteId) {
  if (typeof userId !== 'string' || !userId.trim()) return null;
  if (typeof agenteId !== 'string' || !agenteId.trim()) return null;
  const store = readUserStore(userId.trim());
  const rec = store.snapshots[agenteId.trim()];
  if (!rec || rec.userId !== userId.trim()) return null;
  return structuredClone(rec);
}

export function discardPendingRecoverySnapshot(userId, agenteId) {
  const safeUserId = assertSafeUserId(userId);
  const safeAgenteId = assertSafeAgenteId(agenteId);
  const store = readUserStore(safeUserId);
  if (!store.snapshots[safeAgenteId]) return false;
  delete store.snapshots[safeAgenteId];
  writeUserStore(safeUserId, store);
  return true;
}

/**
 * Reaplica explicitamente (opt-in) um snapshot pendente na nuvem com controle
 * otimista de versão (`expectedVersion: record.baseVersion`).
 *
 * - Valida estritamente `currentUserId === userId` e `storageMode === 'supabase'`.
 * - Mantém o snapshot intacto em caso de conflito, rede, autenticação ou revisão manual.
 * - Remove o snapshot SOMENTE após confirmação de persistência pelo repository.
 */
export async function applyPendingRecoverySnapshot({
  userId,
  agenteId,
  currentUserId,
  storageMode,
  repo,
  isContextStillValid = null,
}) {
  const safeUserId = assertSafeUserId(userId);
  const safeAgenteId = assertSafeAgenteId(agenteId);

  if (storageMode !== 'supabase') {
    return {
      ok: false,
      code: 'NOT_IN_CLOUD_MODE',
      message: 'Faça login na nuvem antes de reaplicar alterações pendentes.',
    };
  }
  if (!currentUserId || currentUserId !== safeUserId) {
    return {
      ok: false,
      code: 'USER_MISMATCH',
      message: 'Este snapshot pertence a outra conta e não pode ser aplicado neste usuário.',
    };
  }
  if (!repo || typeof repo.updateAgente !== 'function') {
    return {
      ok: false,
      code: 'INVALID_REPOSITORY',
      message: 'Repositório inválido para reaplicar o snapshot.',
    };
  }

  const record = getPendingRecoverySnapshot(safeUserId, safeAgenteId);
  if (!record) {
    return {
      ok: false,
      code: 'SNAPSHOT_NOT_FOUND',
      message: 'Nenhuma alteração pendente encontrada para este agente.',
    };
  }

  if (record.requiresManualReview) {
    return {
      ok: false,
      code: 'MANUAL_REVIEW_REQUIRED',
      record,
      message:
        'Este snapshot contém operações que exigem revisão manual antes de serem reaplicadas.',
    };
  }

  const options =
    Number.isInteger(record.baseVersion) && record.baseVersion >= 1
      ? { expectedVersion: record.baseVersion }
      : {};

  try {
    const updated = await repo.updateAgente(safeAgenteId, structuredClone(record.patch), options);
    if (typeof isContextStillValid === 'function' && !isContextStillValid()) {
      // Contexto ou conta mudou durante a operação: não descarta snapshot de A nem confirma na UI de B
      return {
        ok: false,
        code: 'CONTEXT_CHANGED',
        record,
        message: 'A conta ou o contexto mudou durante a recuperação. O snapshot original foi mantido.',
      };
    }
    if (!updated) {
      return {
        ok: false,
        code: 'AGENT_NOT_FOUND',
        record,
        message: 'A ficha não foi encontrada na nuvem. O snapshot local foi preservado.',
      };
    }

    // Limpeza SOMENTE após confirmação efetiva do servidor no mesmo contexto
    discardPendingRecoverySnapshot(safeUserId, safeAgenteId);
    return {
      ok: true,
      updated,
      record,
    };
  } catch (err) {
    // Em conflito, rede, auth ou qualquer erro, preserva integralmente o snapshot
    return {
      ok: false,
      code: err?.code || 'RECOVERY_FAILED',
      error: err,
      record,
      message: err?.message || 'Não foi possível reaplicar as alterações pendentes.',
    };
  }
}
