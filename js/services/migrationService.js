/**
 * Serviço de Migração Local -> Nuvem (Supabase) — kaiser-op
 *
 * Garantias arquiteturais:
 * - Explícito (opt-in) e ESTRITAMENTE NÃO DESTRUTIVO:
 *   - NUNCA apaga ou altera `kaiser_op_db_v1` nem `kaiser_op_custom_itens_v1`.
 *   - NUNCA executa `deleteAgente()` ou substituição automática de registros
 *     remotos durante `migrateLocalToSupabase()`.
 * - Idempotente no banco via `source_local_id` + índices únicos parciais por usuário.
 * - O manifesto local (`kaiser_op_migration_state_v1::<userId>`) é apenas registro
 *   de progresso, nunca prova de conclusão remota nem autoridade de segurança.
 * - Serialização por usuário em memória (`enqueueUserMigration` + `runWithKeyLock`),
 *   mantendo usuários diferentes independentes (sem substituir idempotência remota).
 * - Qualquer agente remoto existente com subtabelas incompletas é marcado como
 *   `needs_reconciliation` com dados completos de diagnóstico, preservando 100%
 *   dos dados remotos.
 */

import { localAdapter as defaultLocalAdapter } from './localAdapter.js';
import { runWithKeyLock } from '../utils/asyncLock.js';
import { isPlainObject, sanitizeImageUrl, validateAndNormalizeBundle } from '../utils/sanitize.js';

export const MIGRATION_MANIFEST_VERSION = 1;
export const MIGRATION_MANIFEST_PREFIX = 'kaiser_op_migration_state_v1::';

const VALID_STATUSES = new Set([
  'pending',
  'in_progress',
  'migrated',
  'failed',
  'needs_reconciliation',
]);

const SUBTABLE_MAP = [
  { key: 'itens', table: 'agente_itens' },
  { key: 'ataques', table: 'agente_ataques' },
  { key: 'habilidades', table: 'agente_habilidades' },
  { key: 'rituais', table: 'agente_rituais' },
];

const migrationQueuesByUser = new Map();

function enqueueUserMigration(safeUserId, fn) {
  const prev = migrationQueuesByUser.get(safeUserId) || Promise.resolve();
  const next = prev.then(() => runWithKeyLock(`migration:${safeUserId}`, fn));
  const settled = next.catch(() => {});
  migrationQueuesByUser.set(safeUserId, settled);
  settled.finally(() => {
    if (migrationQueuesByUser.get(safeUserId) === settled) {
      migrationQueuesByUser.delete(safeUserId);
    }
  });
  return next;
}

function assertValidUserId(userId) {
  if (typeof userId !== 'string' || !userId.trim()) {
    throw new TypeError('[migrationService] userId válido é obrigatório.');
  }
  return userId.trim();
}

export function getMigrationManifestKey(userId) {
  return `${MIGRATION_MANIFEST_PREFIX}${assertValidUserId(userId)}`;
}

function createEmptyManifest(userId) {
  return {
    version: MIGRATION_MANIFEST_VERSION,
    userId,
    updatedAt: new Date().toISOString(),
    agentes: {},
    customItens: {},
  };
}

function normalizeManifestEntry(raw) {
  if (!isPlainObject(raw)) return null;
  const status = VALID_STATUSES.has(raw.status) ? raw.status : 'pending';
  return {
    status,
    remoteId: typeof raw.remoteId === 'string' && raw.remoteId.trim() ? raw.remoteId.trim() : null,
    remoteVersion:
      Number.isInteger(raw.remoteVersion) && raw.remoteVersion >= 1 ? raw.remoteVersion : null,
    attempts: Number.isInteger(raw.attempts) && raw.attempts >= 0 ? raw.attempts : 0,
    lastError: typeof raw.lastError === 'string' ? raw.lastError : null,
    resolution: typeof raw.resolution === 'string' ? raw.resolution : null,
    missingSubtables: Array.isArray(raw.missingSubtables)
      ? raw.missingSubtables.filter((s) => typeof s === 'string')
      : [],
    counts: isPlainObject(raw.counts) ? raw.counts : null,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
  };
}

function normalizeManifestBucket(rawBucket) {
  if (!isPlainObject(rawBucket)) return {};
  const clean = {};
  for (const [localId, entry] of Object.entries(rawBucket)) {
    if (!localId || typeof localId !== 'string') continue;
    const normalized = normalizeManifestEntry(entry);
    if (normalized) {
      clean[localId] = normalized;
    }
  }
  return clean;
}

/**
 * Lê o manifesto local do usuário com tolerância a ausência, versão antiga,
 * JSON inválido ou gravação parcial.
 */
export function readMigrationManifest(userId) {
  const safeUserId = assertValidUserId(userId);
  const key = getMigrationManifestKey(safeUserId);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return createEmptyManifest(safeUserId);
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed)) return createEmptyManifest(safeUserId);
    return {
      version: MIGRATION_MANIFEST_VERSION,
      userId: safeUserId,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      agentes: normalizeManifestBucket(parsed.agentes),
      customItens: normalizeManifestBucket(parsed.customItens),
    };
  } catch {
    return createEmptyManifest(safeUserId);
  }
}

function writeMigrationManifest(userId, manifest) {
  const safeUserId = assertValidUserId(userId);
  const key = getMigrationManifestKey(safeUserId);
  const next = {
    version: MIGRATION_MANIFEST_VERSION,
    userId: safeUserId,
    updatedAt: new Date().toISOString(),
    agentes: manifest.agentes || {},
    customItens: manifest.customItens || {},
  };
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch (err) {
    console.error('[migrationService] Não foi possível salvar o manifesto local:', err);
  }
  return next;
}

function updateManifestEntry(manifest, userId, bucket, localId, patch) {
  const prev = manifest[bucket][localId] || {
    status: 'pending',
    remoteId: null,
    remoteVersion: null,
    attempts: 0,
    lastError: null,
    resolution: null,
    missingSubtables: [],
    counts: null,
    updatedAt: null,
  };
  manifest[bucket][localId] = {
    ...prev,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  writeMigrationManifest(userId, manifest);
  return manifest[bucket][localId];
}

async function inspectRemoteSubtablesIntegrity(supabaseAdapter, remoteAgenteId, normalizedBundle) {
  const counts = {};
  const missingSubtables = [];

  const lists = await Promise.all(
    SUBTABLE_MAP.map(({ table }) => supabaseAdapter.listSubItems(table, remoteAgenteId))
  );

  SUBTABLE_MAP.forEach(({ key, table }, idx) => {
    const expectedCount = Array.isArray(normalizedBundle[key]) ? normalizedBundle[key].length : 0;
    const remoteCount = Array.isArray(lists[idx]) ? lists[idx].length : 0;
    counts[table] = { local: expectedCount, remote: remoteCount };
    if (remoteCount < expectedCount) {
      missingSubtables.push(table);
    }
  });

  return {
    complete: missingSubtables.length === 0,
    missingSubtables,
    counts,
  };
}

function prepareCustomItemForCloud(rawItem, localId) {
  if (!isPlainObject(rawItem)) {
    throw new Error('Item personalizado local inválido.');
  }
  const nome = typeof rawItem.nome === 'string' ? rawItem.nome.trim() : '';
  if (!nome) {
    throw new Error('Item personalizado local precisa possuir um nome válido.');
  }
  const {
    id: _id,
    agente_id: _aid,
    user_id: _uid,
    equipado: _eq,
    created_at: _cat,
    updated_at: _uat,
    ...clean
  } = structuredClone(rawItem);

  return {
    ...clean,
    nome,
    imagem_url: sanitizeImageUrl(clean.imagem_url || ''),
    source_local_id: localId,
  };
}

/**
 * Inspeciona os dois armazenamentos locais (`kaiser_op_db_v1` e `kaiser_op_custom_itens_v1`)
 * e produz o plano de migração cruzado com o manifesto local do usuário.
 */
export async function inspectLocalDataForMigration(
  userId,
  { localAdapter = defaultLocalAdapter } = {}
) {
  const safeUserId = assertValidUserId(userId);
  const manifest = readMigrationManifest(safeUserId);

  const [agentes, customItens] = await Promise.all([
    localAdapter.listAgentes(),
    localAdapter.listCustomItens ? localAdapter.listCustomItens() : Promise.resolve([]),
  ]);

  const agentesPlan = agentes.map((ag) => {
    const entry = manifest.agentes[ag.id] || null;
    return {
      localId: ag.id,
      nome: ag.nome || 'Sem nome',
      classe: ag.classe || '',
      nex: ag.nex ?? 5,
      status: entry?.status || 'pending',
      remoteId: entry?.remoteId || null,
      remoteVersion: entry?.remoteVersion || null,
      attempts: entry?.attempts || 0,
      lastError: entry?.lastError || null,
      resolution: entry?.resolution || null,
      missingSubtables: entry?.missingSubtables || [],
      counts: entry?.counts || null,
    };
  });

  const customItensPlan = customItens.map((item) => {
    const entry = manifest.customItens[item.id] || null;
    return {
      localId: item.id,
      nome: item.nome || 'Sem nome',
      tipo: item.tipo || 'geral',
      status: entry?.status || 'pending',
      remoteId: entry?.remoteId || null,
      attempts: entry?.attempts || 0,
      lastError: entry?.lastError || null,
    };
  });

  const countByStatus = (list, status) => list.filter((x) => x.status === status).length;

  return {
    userId: safeUserId,
    manifestKey: getMigrationManifestKey(safeUserId),
    agentes: agentesPlan,
    customItens: customItensPlan,
    totals: {
      agentes: agentesPlan.length,
      customItens: customItensPlan.length,
      migratedAgentes: countByStatus(agentesPlan, 'migrated'),
      migratedCustomItens: countByStatus(customItensPlan, 'migrated'),
      pendingAgentes: agentesPlan.filter((a) => a.status !== 'migrated').length,
      pendingCustomItens: customItensPlan.filter((c) => c.status !== 'migrated').length,
      needsReconciliation: countByStatus(agentesPlan, 'needs_reconciliation'),
    },
  };
}

/**
 * Executa a migração idempotente e estritamente NÃO DESTRUTIVA dos dados locais
 * para o Supabase.
 *
 * - Serializada por `userId` via `enqueueUserMigration` + `runWithKeyLock`.
 * - Nunca chama `deleteAgente()` nem sobrescreve agentes existentes na nuvem.
 * - Qualquer divergência/incompletude remota é sinalizada como `needs_reconciliation`.
 */
export function migrateLocalToSupabase({
  userId,
  localAdapter = defaultLocalAdapter,
  supabaseAdapter,
  onProgress = null,
  shouldContinue = null,
}) {
  const safeUserId = assertValidUserId(userId);
  if (
    !supabaseAdapter ||
    typeof supabaseAdapter.findAgenteBySourceLocalId !== 'function' ||
    typeof supabaseAdapter.importAgenteBundle !== 'function' ||
    typeof supabaseAdapter.findCustomItemBySourceLocalId !== 'function' ||
    typeof supabaseAdapter.createCustomItem !== 'function'
  ) {
    throw new TypeError('[migrationService] supabaseAdapter inválido ou incompleto.');
  }

  return enqueueUserMigration(safeUserId, async () => {
    const manifest = readMigrationManifest(safeUserId);
    const [localAgentes, localCustomItens] = await Promise.all([
      localAdapter.listAgentes(),
      localAdapter.listCustomItens ? localAdapter.listCustomItens() : Promise.resolve([]),
    ]);

    const totalItems = localAgentes.length + localCustomItens.length;
    let processed = 0;

    const summary = {
      userId: safeUserId,
      aborted: false,
      abortReason: null,
      agentes: { total: localAgentes.length, migrated: 0, skipped: 0, failed: 0, needsReconciliation: 0 },
      customItens: { total: localCustomItens.length, migrated: 0, skipped: 0, failed: 0 },
      details: { agentes: [], customItens: [] },
    };

    const isAborted = () => typeof shouldContinue === 'function' && !shouldContinue();

    const markAborted = () => {
      summary.aborted = true;
      summary.abortReason = 'IDENTITY_CHANGED';
    };

    const emitProgress = (payload) => {
      if (typeof onProgress === 'function') {
        try {
          onProgress({ processed, total: totalItems, ...payload });
        } catch {
          // Callback de UI nunca pode interromper a migração
        }
      }
    };

    async function reconcileExistingRemoteAgente(localId, existingRemote, normalized) {
      const remoteVersion =
        Number.isInteger(existingRemote.version) && existingRemote.version >= 1
          ? existingRemote.version
          : null;

      const integrity = await inspectRemoteSubtablesIntegrity(
        supabaseAdapter,
        existingRemote.id,
        normalized
      );

      if (integrity.complete) {
        updateManifestEntry(manifest, safeUserId, 'agentes', localId, {
          status: 'migrated',
          remoteId: existingRemote.id,
          remoteVersion,
          lastError: null,
          missingSubtables: [],
          counts: integrity.counts,
        });
        summary.agentes.skipped += 1;
        return {
          localId,
          remoteId: existingRemote.id,
          remoteVersion,
          status: 'migrated',
          action: 'reconciled_existing',
        };
      }

      // NUNCA exclui nem sobrescreve automaticamente o registro remoto:
      // preserva 100% dos dados remotos e sinaliza reconciliação explícita.
      const reason = `Agente remoto existente possui menos registros nas subtabelas (${integrity.missingSubtables.join(', ')}) do que o snapshot local. Dados remotos preservados; reconciliação explícita necessária.`;
      updateManifestEntry(manifest, safeUserId, 'agentes', localId, {
        status: 'needs_reconciliation',
        remoteId: existingRemote.id,
        remoteVersion,
        lastError: reason,
        missingSubtables: integrity.missingSubtables,
        counts: integrity.counts,
      });
      summary.agentes.needsReconciliation += 1;
      return {
        localId,
        remoteId: existingRemote.id,
        remoteVersion,
        status: 'needs_reconciliation',
        missingSubtables: integrity.missingSubtables,
        counts: integrity.counts,
        reason,
      };
    }

    // --- 1. Migração dos Agentes + Subtabelas ---
    for (const ag of localAgentes) {
      if (isAborted()) {
        markAborted();
        return summary;
      }
      const localId = ag.id;
      const prevEntry = manifest.agentes[localId];
      const nextAttempts = (prevEntry?.attempts || 0) + 1;

      let bundle;
      let normalized;
      try {
        bundle = await localAdapter.exportAgenteBundle(localId);
        normalized = validateAndNormalizeBundle(bundle);
      } catch (validationErr) {
        const msg = validationErr?.message || 'Dados locais inválidos para migração.';
        updateManifestEntry(manifest, safeUserId, 'agentes', localId, {
          status: 'failed',
          attempts: nextAttempts,
          lastError: msg,
        });
        summary.agentes.failed += 1;
        const itemResult = { localId, nome: ag.nome || '', status: 'failed', error: msg };
        summary.details.agentes.push(itemResult);
        processed += 1;
        emitProgress({ kind: 'agente', ...itemResult });
        continue;
      }

      updateManifestEntry(manifest, safeUserId, 'agentes', localId, {
        status: 'in_progress',
        attempts: nextAttempts,
        lastError: null,
      });
      emitProgress({ kind: 'agente', localId, nome: normalized.agente.nome, status: 'in_progress' });

      try {
        if (isAborted()) {
          markAborted();
          return summary;
        }
        // Nunca confia apenas no manifesto: consulta o banco remoto pelo source_local_id
        const existingRemote = await supabaseAdapter.findAgenteBySourceLocalId(localId);
        if (isAborted()) {
          markAborted();
          return summary;
        }
        if (existingRemote) {
          const reconciled = await reconcileExistingRemoteAgente(
            localId,
            existingRemote,
            normalized
          );
          summary.details.agentes.push({ nome: normalized.agente.nome, ...reconciled });
          processed += 1;
          emitProgress({ kind: 'agente', nome: normalized.agente.nome, ...reconciled });
          continue;
        }

        const created = await supabaseAdapter.importAgenteBundle(bundle, {
          sourceLocalId: localId,
        });
        if (isAborted()) {
          markAborted();
          return summary;
        }
        const createdVersion =
          Number.isInteger(created?.version) && created.version >= 1 ? created.version : 1;
        updateManifestEntry(manifest, safeUserId, 'agentes', localId, {
          status: 'migrated',
          remoteId: created.id,
          remoteVersion: createdVersion,
          lastError: null,
          missingSubtables: [],
          counts: null,
        });
        summary.agentes.migrated += 1;
        const itemResult = {
          localId,
          nome: normalized.agente.nome,
          remoteId: created.id,
          remoteVersion: createdVersion,
          status: 'migrated',
          action: 'inserted',
        };
        summary.details.agentes.push(itemResult);
        processed += 1;
        emitProgress({ kind: 'agente', ...itemResult });
      } catch (err) {
        // Conflito único (23505) ou corrida: reconcilia consultando o registro remoto sem apagar nada
        if (err?.code === 'SUPABASE_CONFLICT') {
          try {
            const existingAfterConflict = await supabaseAdapter.findAgenteBySourceLocalId(localId);
            if (existingAfterConflict) {
              const reconciled = await reconcileExistingRemoteAgente(
                localId,
                existingAfterConflict,
                normalized
              );
              summary.details.agentes.push({ nome: normalized.agente.nome, ...reconciled });
              processed += 1;
              emitProgress({ kind: 'agente', nome: normalized.agente.nome, ...reconciled });
              continue;
            }
          } catch {
            // Segue para registro de falha abaixo
          }
        }

        const rollbackFailed = err?.details?.rollbackAttempted && err?.details?.rollbackSucceeded === false;
        const status = rollbackFailed ? 'needs_reconciliation' : 'failed';
        const msg = err?.message || 'Falha ao migrar agente para o servidor.';
        updateManifestEntry(manifest, safeUserId, 'agentes', localId, {
          status,
          remoteId: err?.details?.orphanedAgenteId || prevEntry?.remoteId || null,
          lastError: msg,
        });
        if (status === 'needs_reconciliation') {
          summary.agentes.needsReconciliation += 1;
        } else {
          summary.agentes.failed += 1;
        }
        const itemResult = { localId, nome: normalized.agente.nome, status, error: msg };
        summary.details.agentes.push(itemResult);
        processed += 1;
        emitProgress({ kind: 'agente', ...itemResult });
      }
    }

    // --- 2. Migração da Biblioteca Pessoal ("Meus Itens") ---
    for (const item of localCustomItens) {
      if (isAborted()) {
        markAborted();
        return summary;
      }
      const localId = item?.id;
      if (typeof localId !== 'string' || !localId.trim()) {
        summary.customItens.failed += 1;
        const itemResult = {
          localId: null,
          nome: item?.nome || '',
          status: 'failed',
          error: 'Item sem identificador local válido.',
        };
        summary.details.customItens.push(itemResult);
        processed += 1;
        emitProgress({ kind: 'custom_item', ...itemResult });
        continue;
      }

      const prevEntry = manifest.customItens[localId];
      const nextAttempts = (prevEntry?.attempts || 0) + 1;

      let payload;
      try {
        payload = prepareCustomItemForCloud(item, localId);
      } catch (validationErr) {
        const msg = validationErr?.message || 'Item personalizado inválido.';
        updateManifestEntry(manifest, safeUserId, 'customItens', localId, {
          status: 'failed',
          attempts: nextAttempts,
          lastError: msg,
        });
        summary.customItens.failed += 1;
        const itemResult = { localId, nome: item?.nome || '', status: 'failed', error: msg };
        summary.details.customItens.push(itemResult);
        processed += 1;
        emitProgress({ kind: 'custom_item', ...itemResult });
        continue;
      }

      updateManifestEntry(manifest, safeUserId, 'customItens', localId, {
        status: 'in_progress',
        attempts: nextAttempts,
        lastError: null,
      });
      emitProgress({ kind: 'custom_item', localId, nome: payload.nome, status: 'in_progress' });

      try {
        if (isAborted()) {
          markAborted();
          return summary;
        }
        const existingRemote = await supabaseAdapter.findCustomItemBySourceLocalId(localId);
        if (isAborted()) {
          markAborted();
          return summary;
        }
        if (existingRemote) {
          updateManifestEntry(manifest, safeUserId, 'customItens', localId, {
            status: 'migrated',
            remoteId: existingRemote.id,
            lastError: null,
          });
          summary.customItens.skipped += 1;
          const itemResult = {
            localId,
            nome: payload.nome,
            remoteId: existingRemote.id,
            status: 'migrated',
            action: 'reconciled_existing',
          };
          summary.details.customItens.push(itemResult);
          processed += 1;
          emitProgress({ kind: 'custom_item', ...itemResult });
          continue;
        }

        const created = await supabaseAdapter.createCustomItem(payload);
        if (isAborted()) {
          markAborted();
          return summary;
        }
        updateManifestEntry(manifest, safeUserId, 'customItens', localId, {
          status: 'migrated',
          remoteId: created.id,
          lastError: null,
        });
        summary.customItens.migrated += 1;
        const itemResult = {
          localId,
          nome: payload.nome,
          remoteId: created.id,
          status: 'migrated',
          action: 'inserted',
        };
        summary.details.customItens.push(itemResult);
        processed += 1;
        emitProgress({ kind: 'custom_item', ...itemResult });
      } catch (err) {
        if (err?.code === 'SUPABASE_CONFLICT') {
          try {
            const existingAfterConflict = await supabaseAdapter.findCustomItemBySourceLocalId(localId);
            if (existingAfterConflict) {
              updateManifestEntry(manifest, safeUserId, 'customItens', localId, {
                status: 'migrated',
                remoteId: existingAfterConflict.id,
                lastError: null,
              });
              summary.customItens.skipped += 1;
              const itemResult = {
                localId,
                nome: payload.nome,
                remoteId: existingAfterConflict.id,
                status: 'migrated',
                action: 'reconciled_after_conflict',
              };
              summary.details.customItens.push(itemResult);
              processed += 1;
              emitProgress({ kind: 'custom_item', ...itemResult });
              continue;
            }
          } catch {
            // Segue para registro de falha abaixo
          }
        }

        const msg = err?.message || 'Falha ao migrar item personalizado.';
        updateManifestEntry(manifest, safeUserId, 'customItens', localId, {
          status: 'failed',
          lastError: msg,
        });
        summary.customItens.failed += 1;
        const itemResult = { localId, nome: payload.nome, status: 'failed', error: msg };
        summary.details.customItens.push(itemResult);
        processed += 1;
        emitProgress({ kind: 'custom_item', ...itemResult });
      }
    }

    return summary;
  });
}

/**
 * Reconciliação explícita (opt-in) de um agente marcado como `needs_reconciliation`.
 *
 * Estratégias:
 * - `keep_remote`: preserva integralmente o agente remoto e suas subtabelas,
 *   registrando a decisão no manifesto local sem executar escritas remotas.
 * - `replace_with_local`: valida `expectedVersion` contra a versão remota atual
 *   (via RLS) e, mesmo em caso de versão compatível, permanece BLOQUEADA nesta
 *   etapa porque uma sequência cliente DELETE + INSERT não é atômica e exigirá
 *   uma RPC transacional com controle otimista de versão no backend.
 */
export function reconcileRemoteAgente({
  userId,
  localId,
  strategy,
  expectedVersion = null,
  localAdapter = defaultLocalAdapter,
  supabaseAdapter,
}) {
  const safeUserId = assertValidUserId(userId);
  if (typeof localId !== 'string' || !localId.trim()) {
    throw new TypeError('[migrationService] localId válido é obrigatório.');
  }
  const safeLocalId = localId.trim();

  if (strategy !== 'keep_remote' && strategy !== 'replace_with_local') {
    throw new TypeError('[migrationService] strategy deve ser "keep_remote" ou "replace_with_local".');
  }
  if (!supabaseAdapter || typeof supabaseAdapter.findAgenteBySourceLocalId !== 'function') {
    throw new TypeError('[migrationService] supabaseAdapter inválido.');
  }
  // Mantém parâmetro `localAdapter` no contrato público para futura RPC de substituição
  void localAdapter;

  return enqueueUserMigration(safeUserId, async () => {
    const manifest = readMigrationManifest(safeUserId);

    if (strategy === 'keep_remote') {
      let existingRemote;
      try {
        existingRemote = await supabaseAdapter.findAgenteBySourceLocalId(safeLocalId);
      } catch (err) {
        return {
          ok: false,
          code: err?.code || 'SUPABASE_UNKNOWN',
          localId: safeLocalId,
          strategy,
          message: err?.message || 'Não foi possível consultar o agente remoto.',
        };
      }

      if (!existingRemote) {
        return {
          ok: false,
          code: 'REMOTE_NOT_FOUND',
          localId: safeLocalId,
          strategy,
          message: 'Agente remoto não encontrado para este usuário.',
        };
      }

      const remoteVersion =
        Number.isInteger(existingRemote.version) && existingRemote.version >= 1
          ? existingRemote.version
          : null;

      updateManifestEntry(manifest, safeUserId, 'agentes', safeLocalId, {
        status: 'migrated',
        remoteId: existingRemote.id,
        remoteVersion,
        resolution: 'keep_remote',
        lastError: null,
        missingSubtables: [],
      });

      return {
        ok: true,
        localId: safeLocalId,
        remoteId: existingRemote.id,
        remoteVersion,
        status: 'migrated',
        resolution: 'keep_remote',
      };
    }

    // strategy === 'replace_with_local'
    if (
      typeof expectedVersion !== 'number' ||
      !Number.isInteger(expectedVersion) ||
      expectedVersion < 1
    ) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        localId: safeLocalId,
        strategy,
        message: 'expectedVersion inteiro positivo é obrigatório para replace_with_local.',
      };
    }

    let existingRemote;
    try {
      existingRemote = await supabaseAdapter.findAgenteBySourceLocalId(safeLocalId);
    } catch (err) {
      return {
        ok: false,
        code: err?.code || 'SUPABASE_UNKNOWN',
        localId: safeLocalId,
        strategy,
        message: err?.message || 'Falha de rede ao consultar o agente remoto antes da substituição.',
      };
    }

    if (!existingRemote) {
      return {
        ok: false,
        code: 'REMOTE_NOT_FOUND',
        localId: safeLocalId,
        strategy,
        message: 'Agente remoto não encontrado para este usuário.',
      };
    }

    const currentVersion =
      Number.isInteger(existingRemote.version) && existingRemote.version >= 1
        ? existingRemote.version
        : null;

    if (currentVersion !== expectedVersion) {
      return {
        ok: false,
        code: 'SUPABASE_CONFLICT',
        localId: safeLocalId,
        remoteId: existingRemote.id,
        expectedVersion,
        currentVersion,
        strategy,
        message: 'Conflito de versão: o agente remoto foi alterado desde a última verificação.',
      };
    }

    // Bloqueio explícito: nunca executa DELETE + INSERT cliente desprotegido.
    // Exige RPC transacional atômica no PostgreSQL com verificação de versão.
    return {
      ok: false,
      code: 'ATOMIC_REPLACE_NOT_SUPPORTED',
      localId: safeLocalId,
      remoteId: existingRemote.id,
      remoteVersion: currentVersion,
      strategy,
      message:
        'Substituição destrutiva bloqueada nesta etapa: requer RPC transacional atômica com controle otimista de versão no backend para impedir perda de dados concorrentes.',
    };
  });
}
