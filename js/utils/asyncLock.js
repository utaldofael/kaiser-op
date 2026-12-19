/**
 * Utilitários leves de trava para operações assíncronas — kaiser-op
 * Impede duplo clique e execuções concorrentes sobre o mesmo botão/chave,
 * restaurando sempre o estado ao finalizar (inclusive em caso de erro).
 */

const lockedButtons = new WeakSet();
const activeKeys = new Set();

/**
 * Bloqueia um botão enquanto `fn()` está em andamento.
 * Se já estiver bloqueado, ignora cliques subsequentes.
 */
export async function runWithButtonLock(button, fn) {
  if (button && (lockedButtons.has(button) || button.disabled)) {
    return undefined;
  }

  const prevDisabled = button ? Boolean(button.disabled) : false;
  if (button) {
    lockedButtons.add(button);
    button.disabled = true;
  }

  try {
    return await fn();
  } finally {
    if (button) {
      lockedButtons.delete(button);
      if (button.isConnected) {
        button.disabled = prevDisabled;
      }
    }
  }
}

/**
 * Impede execuções concorrentes para uma mesma chave lógica (ex.: "dashboard:delete:123").
 * Operações com chaves diferentes executam normalmente sem se bloquearem.
 */
export async function runWithKeyLock(key, fn) {
  if (activeKeys.has(key)) {
    return undefined;
  }
  activeKeys.add(key);
  try {
    return await fn();
  } finally {
    activeKeys.delete(key);
  }
}
