/**
 * Camada única de acesso a dados (Repository Pattern).
 * Por padrão usa `localAdapter` (localStorage).
 * Para plugar o Supabase, basta chamar `setRepositoryAdapter(createSupabaseAdapter(client))`.
 */

import { localAdapter } from './localAdapter.js';

let activeAdapter = localAdapter;

export function setRepositoryAdapter(adapter) {
  activeAdapter = adapter;
}

export function getStorageMode() {
  return activeAdapter.mode;
}

export const repository = {
  listAgentes: () => activeAdapter.listAgentes(),
  getAgente: (id) => activeAdapter.getAgente(id),
  createAgente: (data) => activeAdapter.createAgente(data),
  updateAgente: (id, patch, options = {}) => activeAdapter.updateAgente(id, patch, options),
  deleteAgente: (id) => activeAdapter.deleteAgente(id),
  duplicateAgente: (id) => activeAdapter.duplicateAgente(id),
  exportAgenteBundle: (id) => activeAdapter.exportAgenteBundle(id),
  importAgenteBundle: (bundle) => activeAdapter.importAgenteBundle(bundle),

  // Subtabelas
  listAtaques: (agenteId) => activeAdapter.listSubItems('agente_ataques', agenteId),
  createAtaque: (agenteId, data) => activeAdapter.createSubItem('agente_ataques', agenteId, data),
  updateAtaque: (id, patch) => activeAdapter.updateSubItem('agente_ataques', id, patch),
  deleteAtaque: (id) => activeAdapter.deleteSubItem('agente_ataques', id),

  listHabilidades: (agenteId) => activeAdapter.listSubItems('agente_habilidades', agenteId),
  createHabilidade: (agenteId, data) => activeAdapter.createSubItem('agente_habilidades', agenteId, data),
  updateHabilidade: (id, patch) => activeAdapter.updateSubItem('agente_habilidades', id, patch),
  deleteHabilidade: (id) => activeAdapter.deleteSubItem('agente_habilidades', id),

  listRituais: (agenteId) => activeAdapter.listSubItems('agente_rituais', agenteId),
  createRitual: (agenteId, data) => activeAdapter.createSubItem('agente_rituais', agenteId, data),
  updateRitual: (id, patch) => activeAdapter.updateSubItem('agente_rituais', id, patch),
  deleteRitual: (id) => activeAdapter.deleteSubItem('agente_rituais', id),

  listItens: (agenteId) => activeAdapter.listSubItems('agente_itens', agenteId),
  createItem: (agenteId, data) => activeAdapter.createSubItem('agente_itens', agenteId, data),
  updateItem: (id, patch) => activeAdapter.updateSubItem('agente_itens', id, patch),
  deleteItem: (id) => activeAdapter.deleteSubItem('agente_itens', id),

  // Biblioteca pessoal (Meus Itens)
  listCustomItens: () => (activeAdapter.listCustomItens ? activeAdapter.listCustomItens() : Promise.resolve([])),
  createCustomItem: (data) => (activeAdapter.createCustomItem ? activeAdapter.createCustomItem(data) : Promise.resolve(null)),
  deleteCustomItem: (id) => (activeAdapter.deleteCustomItem ? activeAdapter.deleteCustomItem(id) : Promise.resolve(false)),
};
