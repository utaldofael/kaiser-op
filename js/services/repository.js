/**
 * Camada única de acesso a dados (Repository Pattern).
 * Por padrão usa `localAdapter` (localStorage).
 * Para plugar o Supabase, basta chamar `setRepositoryAdapter(createSupabaseAdapter(client))`.
 */

import { localAdapter } from './localAdapter.js';

let activeAdapter = localAdapter;
let repositoryContextEpoch = 1;
const authErrorListeners = new Set();

export function setRepositoryAdapter(adapter) {
  activeAdapter = adapter;
  repositoryContextEpoch += 1;
}

export function getStorageMode() {
  return activeAdapter.mode;
}

export function getRepositoryContextEpoch() {
  return repositoryContextEpoch;
}

export function captureRepositoryContext() {
  const epoch = repositoryContextEpoch;
  const mode = activeAdapter.mode;
  return Object.freeze({
    epoch,
    mode,
    isValid: () => repositoryContextEpoch === epoch && activeAdapter.mode === mode,
  });
}

export function isRepositoryContextValid(ctx) {
  return Boolean(ctx && typeof ctx.isValid === 'function' && ctx.isValid());
}

export function onRepositoryAuthError(listener) {
  if (typeof listener !== 'function') return () => {};
  authErrorListeners.add(listener);
  return () => authErrorListeners.delete(listener);
}

export function notifyRepositoryAuthError(err) {
  if (err?.code !== 'SUPABASE_AUTH' || getStorageMode() !== 'supabase') return;
  for (const listener of authErrorListeners) {
    try {
      listener(err);
    } catch (listenerErr) {
      console.error('[repository] Erro em listener de expiração de sessão:', listenerErr);
    }
  }
}

async function runAdapterCall(fn) {
  try {
    return await fn();
  } catch (err) {
    if (err?.code === 'SUPABASE_AUTH') {
      notifyRepositoryAuthError(err);
    }
    throw err;
  }
}

export function describeStorageError(err, mode = getStorageMode()) {
  const code = err?.code || '';
  if (code === 'SUPABASE_CONFLICT') {
    return {
      title: 'Conflito de Versão',
      heading: 'Conflito de versão na nuvem',
      message:
        'Esta ficha foi modificada em outra sessão. Suas alterações locais foram preservadas em tela — recarregue a ficha antes de salvar novamente.',
    };
  }
  if (code === 'SUPABASE_AUTH') {
    return {
      title: 'Sessão Expirada',
      heading: 'Sessão expirada na nuvem',
      message: err?.message || 'Sua sessão expirou. Faça login novamente para acessar a nuvem.',
    };
  }
  if (code === 'SUPABASE_NETWORK') {
    return {
      title: 'Erro ao Salvar — Sem Conexão',
      heading: 'Sem conexão com a nuvem',
      message: err?.message || 'Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.',
    };
  }
  if (code === 'SUPABASE_FORBIDDEN') {
    return {
      title: 'Acesso Negado',
      heading: 'Sem permissão na nuvem',
      message: err?.message || 'Você não tem permissão para acessar este registro.',
    };
  }
  if (mode === 'supabase') {
    return {
      title: 'Erro ao Salvar',
      heading: 'Falha de sincronização com a nuvem',
      message: err?.message || 'Não foi possível sincronizar os dados com a nuvem.',
    };
  }
  return {
    title: 'Erro de Armazenamento',
    heading: 'Falha de integridade no armazenamento local',
    message: err?.message || 'Não foi possível ler ou gravar os dados locais.',
  };
}

export const repository = {
  listAgentes: () => runAdapterCall(() => activeAdapter.listAgentes()),
  getAgente: (id) => runAdapterCall(() => activeAdapter.getAgente(id)),
  createAgente: (data) => runAdapterCall(() => activeAdapter.createAgente(data)),
  updateAgente: (id, patch, options = {}) => runAdapterCall(() => activeAdapter.updateAgente(id, patch, options)),
  deleteAgente: (id) => runAdapterCall(() => activeAdapter.deleteAgente(id)),
  duplicateAgente: (id) => runAdapterCall(() => activeAdapter.duplicateAgente(id)),
  exportAgenteBundle: (id) => runAdapterCall(() => activeAdapter.exportAgenteBundle(id)),
  importAgenteBundle: (bundle) => runAdapterCall(() => activeAdapter.importAgenteBundle(bundle)),

  // Subtabelas
  listAtaques: (agenteId) => runAdapterCall(() => activeAdapter.listSubItems('agente_ataques', agenteId)),
  createAtaque: (agenteId, data) => runAdapterCall(() => activeAdapter.createSubItem('agente_ataques', agenteId, data)),
  updateAtaque: (id, patch) => runAdapterCall(() => activeAdapter.updateSubItem('agente_ataques', id, patch)),
  deleteAtaque: (id) => runAdapterCall(() => activeAdapter.deleteSubItem('agente_ataques', id)),

  listHabilidades: (agenteId) => runAdapterCall(() => activeAdapter.listSubItems('agente_habilidades', agenteId)),
  createHabilidade: (agenteId, data) => runAdapterCall(() => activeAdapter.createSubItem('agente_habilidades', agenteId, data)),
  updateHabilidade: (id, patch) => runAdapterCall(() => activeAdapter.updateSubItem('agente_habilidades', id, patch)),
  deleteHabilidade: (id) => runAdapterCall(() => activeAdapter.deleteSubItem('agente_habilidades', id)),

  listRituais: (agenteId) => runAdapterCall(() => activeAdapter.listSubItems('agente_rituais', agenteId)),
  createRitual: (agenteId, data) => runAdapterCall(() => activeAdapter.createSubItem('agente_rituais', agenteId, data)),
  updateRitual: (id, patch) => runAdapterCall(() => activeAdapter.updateSubItem('agente_rituais', id, patch)),
  deleteRitual: (id) => runAdapterCall(() => activeAdapter.deleteSubItem('agente_rituais', id)),

  listItens: (agenteId) => runAdapterCall(() => activeAdapter.listSubItems('agente_itens', agenteId)),
  createItem: (agenteId, data) => runAdapterCall(() => activeAdapter.createSubItem('agente_itens', agenteId, data)),
  updateItem: (id, patch) => runAdapterCall(() => activeAdapter.updateSubItem('agente_itens', id, patch)),
  deleteItem: (id) => runAdapterCall(() => activeAdapter.deleteSubItem('agente_itens', id)),

  // Biblioteca pessoal (Meus Itens)
  listCustomItens: () =>
    runAdapterCall(() => (activeAdapter.listCustomItens ? activeAdapter.listCustomItens() : Promise.resolve([]))),
  createCustomItem: (data) =>
    runAdapterCall(() => (activeAdapter.createCustomItem ? activeAdapter.createCustomItem(data) : Promise.resolve(null))),
  deleteCustomItem: (id) =>
    runAdapterCall(() => (activeAdapter.deleteCustomItem ? activeAdapter.deleteCustomItem(id) : Promise.resolve(false))),
};
