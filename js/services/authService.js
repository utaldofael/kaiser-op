/**
 * Serviço de Autenticação e Transição Segura de Adapter — kaiser-op
 *
 * Responsabilidades:
 * - signUp, signInWithPassword, signOut, getSession, onAuthStateChange.
 * - Normalização de erros de autenticação sem expor tokens ou detalhes internos.
 * - Serialização de transições de sessão (`transitionQueue` + `transitionSeq`).
 * - Flush obrigatório da aba ativa antes de trocar o adapter (`local ↔ supabase`
 *   ou troca entre usuários), abortando a troca se o flush falhar.
 * - Isolamento rigoroso de contexto: fecha modais, desmonta aba ativa, limpa
 *   referências em memória e redireciona para `#/agentes` quando necessário.
 */

import { localAdapter } from './localAdapter.js';
import { getStorageMode, setRepositoryAdapter } from './repository.js';
import { createSupabaseAdapter } from './supabaseAdapter.js';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient.js';

export class AuthServiceError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'AuthServiceError';
    this.code = code;
    this.details = details;
  }
}

export function normalizeAuthError(err) {
  if (err instanceof AuthServiceError) return err;
  const rawMsg = String(err?.message || '').trim();
  const lower = rawMsg.toLowerCase();
  const status = Number(err?.status ?? err?.statusCode ?? 0) || 0;

  if (
    err?.name === 'AbortError' ||
    (err instanceof TypeError && /fetch|network|load failed/i.test(rawMsg)) ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed')
  ) {
    return new AuthServiceError(
      'AUTH_NETWORK',
      'Sem conexão com o servidor de autenticação. Verifique sua internet e tente novamente.',
      { status }
    );
  }

  if (lower.includes('invalid login credentials') || lower.includes('invalid_credentials')) {
    return new AuthServiceError(
      'AUTH_INVALID_CREDENTIALS',
      'E-mail ou senha incorretos.',
      { status }
    );
  }

  if (lower.includes('email not confirmed') || lower.includes('email_not_confirmed')) {
    return new AuthServiceError(
      'AUTH_EMAIL_NOT_CONFIRMED',
      'Confirme seu e-mail antes de entrar.',
      { status }
    );
  }

  if (
    lower.includes('user already registered') ||
    lower.includes('already been registered') ||
    lower.includes('user_already_exists')
  ) {
    return new AuthServiceError(
      'AUTH_USER_EXISTS',
      'Já existe uma conta cadastrada com este e-mail.',
      { status }
    );
  }

  if (lower.includes('password') && (lower.includes('least') || lower.includes('weak') || lower.includes('short'))) {
    return new AuthServiceError(
      'AUTH_WEAK_PASSWORD',
      'A senha informada é muito fraca. Utilize ao menos 6 caracteres.',
      { status }
    );
  }

  if (
    status === 401 ||
    lower.includes('jwt') ||
    lower.includes('session_not_found') ||
    lower.includes('refresh_token') ||
    lower.includes('expired')
  ) {
    return new AuthServiceError(
      'AUTH_SESSION_EXPIRED',
      'Sua sessão expirou. Faça login novamente para continuar salvando na nuvem.',
      { status }
    );
  }

  return new AuthServiceError(
    'AUTH_UNKNOWN',
    'Não foi possível concluir a operação de autenticação. Tente novamente.',
    { status }
  );
}

function isSessionValid(session) {
  if (!session || typeof session !== 'object') return false;
  const userId = session.user?.id;
  if (typeof userId !== 'string' || !userId.trim()) return false;
  if (session.expires_at !== undefined && session.expires_at !== null) {
    const expSec = Number(session.expires_at);
    if (Number.isFinite(expSec) && expSec * 1000 <= Date.now()) {
      return false;
    }
  }
  return true;
}

function toSafeUser(session) {
  if (!isSessionValid(session)) return null;
  return {
    id: String(session.user.id),
    email: String(session.user.email || ''),
  };
}

let activeUser = null;
let authSubscription = null;
let transitionSeq = 0;
let transitionQueue = Promise.resolve();
let inflightTransition = null;
const listeners = new Set();

function notifyListeners(payload) {
  for (const cb of listeners) {
    try {
      cb(payload);
    } catch (err) {
      console.error('[authService] Erro em listener de autenticação:', err);
    }
  }
}

export function getCurrentUser() {
  return activeUser ? { ...activeUser } : null;
}

export function onAuthStateChange(callback) {
  if (typeof callback !== 'function') return () => {};
  listeners.add(callback);
  return () => listeners.delete(callback);
}

export async function getSession() {
  if (!isSupabaseConfigured()) return null;
  const client = await getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client.auth.getSession();
    if (error) {
      throw normalizeAuthError(error);
    }
    const session = data?.session || null;
    if (!isSessionValid(session)) {
      return null;
    }
    return {
      user: toSafeUser(session),
      expires_at: session.expires_at ?? null,
    };
  } catch (err) {
    throw normalizeAuthError(err);
  }
}

export async function signUp({ email, password }) {
  const safeEmail = String(email || '').trim();
  const safePassword = String(password || '');
  if (!safeEmail || !safeEmail.includes('@')) {
    throw new AuthServiceError('AUTH_VALIDATION', 'Informe um endereço de e-mail válido.');
  }
  if (safePassword.length < 6) {
    throw new AuthServiceError('AUTH_WEAK_PASSWORD', 'A senha deve ter pelo menos 6 caracteres.');
  }

  const client = await getSupabaseClient();
  if (!client) {
    throw new AuthServiceError(
      'AUTH_NOT_CONFIGURED',
      'Serviço de nuvem não configurado neste ambiente. O modo Local continua disponível.'
    );
  }

  try {
    const { data, error } = await client.auth.signUp({
      email: safeEmail,
      password: safePassword,
    });
    if (error) throw normalizeAuthError(error);
    const session = isSessionValid(data?.session) ? data.session : null;
    return {
      user: session ? toSafeUser(session) : data?.user?.id ? { id: String(data.user.id), email: String(data.user.email || safeEmail) } : null,
      requiresEmailConfirmation: !session,
      session: session ? { user: toSafeUser(session), expires_at: session.expires_at ?? null } : null,
    };
  } catch (err) {
    throw normalizeAuthError(err);
  }
}

export async function signInWithPassword({ email, password }) {
  const safeEmail = String(email || '').trim();
  const safePassword = String(password || '');
  if (!safeEmail || !safePassword) {
    throw new AuthServiceError('AUTH_VALIDATION', 'Preencha e-mail e senha.');
  }

  const client = await getSupabaseClient();
  if (!client) {
    throw new AuthServiceError(
      'AUTH_NOT_CONFIGURED',
      'Serviço de nuvem não configurado neste ambiente. O modo Local continua disponível.'
    );
  }

  try {
    const { data, error } = await client.auth.signInWithPassword({
      email: safeEmail,
      password: safePassword,
    });
    if (error) throw normalizeAuthError(error);
    if (!isSessionValid(data?.session)) {
      throw new AuthServiceError('AUTH_SESSION_EXPIRED', 'Sessão retornada inválida ou expirada.');
    }
    return {
      user: toSafeUser(data.session),
      expires_at: data.session.expires_at ?? null,
    };
  } catch (err) {
    throw normalizeAuthError(err);
  }
}

export async function signOut() {
  const client = await getSupabaseClient();
  if (!client) {
    return true;
  }
  try {
    const { error } = await client.auth.signOut();
    if (error) throw normalizeAuthError(error);
    return true;
  } catch (err) {
    throw normalizeAuthError(err);
  }
}

/**
 * Cria um controlador de transição segura entre LocalAdapter e SupabaseAdapter.
 *
 * Garantias:
 * - Serializa transições concorrentes (e descarta callbacks obsoletos).
 * - Exige `flushActiveTab()` bem-sucedido antes de trocar o adapter.
 * - Fecha modais, desmonta aba anterior e limpa agente ativo em memória.
 * - Redireciona para `#/agentes` quando o contexto muda com ficha aberta.
 */
export function createAuthAdapterController({
  flushActiveTab = async () => true,
  destroyActiveTab = () => {},
  invalidateSheetContext = () => {},
  captureUnsavedDraft = () => null,
  closeModal = () => {},
  clearMemoryState = () => {},
  getCurrentHash = () => (typeof window !== 'undefined' ? window.location.hash : ''),
  navigateToAgents = () => {},
  onModeChanged = () => {},
} = {}) {
  const prepareForAuthChange = async () => {
    try {
      return Boolean(await flushActiveTab());
    } catch {
      return false;
    }
  };

  const applyTransition = (event, session) => {
    const isForcedExit = event === 'SESSION_EXPIRED' || event === 'REMOTE_SIGNED_OUT';
    const validSession = !isForcedExit && isSessionValid(session);
    const nextUser = validSession ? toSafeUser(session) : null;
    const nextUserId = nextUser?.id || null;
    const wantsSupabase = Boolean(validSession && nextUserId);
    const targetKey = wantsSupabase ? `supabase:${nextUserId}` : 'local:none';

    // Deduplica transições concorrentes com exatamente o mesmo destino
    // (ex.: callback onAuthStateChange('SIGNED_IN') simultâneo à chamada manual do modal)
    if (inflightTransition && inflightTransition.targetKey === targetKey && !isForcedExit) {
      return inflightTransition.promise;
    }

    const mySeq = ++transitionSeq;
    const isStale = () => mySeq !== transitionSeq;

    const run = async () => {
      if (isStale()) {
        return { applied: false, reason: 'stale' };
      }

      const prevMode = getStorageMode();
      const prevUserId = activeUser?.id || null;

      // Se já estamos no mesmo modo e mesmo usuário, não há troca de adapter
      if (
        (wantsSupabase && prevMode === 'supabase' && prevUserId === nextUserId) ||
        (!wantsSupabase && prevMode === 'local' && prevUserId === null)
      ) {
        activeUser = nextUser;
        return {
          applied: true,
          changed: false,
          event: event || (prevMode === 'supabase' ? 'SIGNED_IN' : 'SIGNED_OUT'),
          mode: prevMode,
          user: getCurrentUser(),
        };
      }

      let capturedDraft = null;

      // 1. Flush obrigatório da aba ativa ANTES de trocar o adapter,
      //    EXCETO em saídas forçadas (SESSION_EXPIRED ou REMOTE_SIGNED_OUT de outra aba)
      if (isForcedExit) {
        try {
          capturedDraft = captureUnsavedDraft(prevUserId, event) || null;
        } catch (captureErr) {
          capturedDraft = {
            persisted: false,
            storageFailed: true,
            errorCode: captureErr?.code || 'RECOVERY_STORAGE_FAILED',
          };
        }
      } else {
        const flushed = await prepareForAuthChange();
        if (isStale()) {
          return { applied: false, reason: 'stale' };
        }
        if (!flushed) {
          return { applied: false, reason: 'flush_failed', mode: prevMode, user: getCurrentUser() };
        }
      }

      // 2. Validar cliente Supabase antes de ativar modo nuvem
      let nextAdapter = localAdapter;
      let targetMode = 'local';
      let targetUser = null;

      if (wantsSupabase) {
        const client = await getSupabaseClient();
        if (isStale()) {
          return { applied: false, reason: 'stale' };
        }
        if (!client) {
          return { applied: false, reason: 'client_unavailable', mode: prevMode, user: getCurrentUser() };
        }
        nextAdapter = createSupabaseAdapter(client);
        targetMode = 'supabase';
        targetUser = nextUser;
      }

      // 3. Invalidar contexto/filas da ficha, fechar modais, desmontar aba e limpar memória ANTES da troca
      invalidateSheetContext();
      closeModal();
      destroyActiveTab();
      clearMemoryState();

      // 4. Trocar o adapter atomicamente
      setRepositoryAdapter(nextAdapter);
      activeUser = targetUser;

      // 5. Se havia uma ficha aberta (`#/agente/...`), redirecionar para `#/agentes`
      //    para impedir mistura de IDs ou exibição de dados de outro contexto/usuário
      const curHash = String(getCurrentHash() || '');
      const shouldRedirect = curHash.startsWith('#/agente/');
      if (shouldRedirect) {
        navigateToAgents();
      }

      const detail = {
        applied: true,
        changed: true,
        event: event || (targetMode === 'supabase' ? 'SIGNED_IN' : 'SIGNED_OUT'),
        mode: targetMode,
        previousMode: prevMode,
        user: getCurrentUser(),
        redirected: shouldRedirect,
        hasUnsavedDraft: Boolean(capturedDraft && capturedDraft.persisted !== false && !capturedDraft.storageFailed),
        recoveryStorageFailed: Boolean(capturedDraft?.storageFailed),
      };
      onModeChanged(detail);
      notifyListeners(detail);
      return detail;
    };

    const chained = transitionQueue.then(run, run);
    const entry = { targetKey, promise: chained };
    inflightTransition = entry;
    const clearInflight = () => {
      if (inflightTransition === entry) {
        inflightTransition = null;
      }
    };
    chained.then(clearInflight, clearInflight);
    transitionQueue = chained.catch(() => {});
    return chained;
  };

  const restoreSession = async () => {
    if (!isSupabaseConfigured()) {
      return applyTransition('INITIAL_LOCAL', null);
    }
    try {
      const session = await getSession();
      return applyTransition(session ? 'INITIAL_SESSION' : 'SIGNED_OUT', session);
    } catch {
      return applyTransition('SESSION_EXPIRED', null);
    }
  };

  const subscribe = async () => {
    if (authSubscription?.unsubscribe) {
      authSubscription.unsubscribe();
      authSubscription = null;
    }
    const client = await getSupabaseClient();
    if (!client?.auth?.onAuthStateChange) return () => {};
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !isSessionValid(session)) {
        const forcedEvent = event === 'SIGNED_OUT' ? 'REMOTE_SIGNED_OUT' : (event || 'SESSION_EXPIRED');
        void applyTransition(forcedEvent, null);
      } else if (
        event === 'INITIAL_SESSION' ||
        event === 'SIGNED_IN' ||
        event === 'TOKEN_REFRESHED' ||
        event === 'USER_UPDATED'
      ) {
        void applyTransition(event, session);
      }
    });
    authSubscription = data?.subscription || null;
    return () => {
      if (authSubscription?.unsubscribe) {
        authSubscription.unsubscribe();
        authSubscription = null;
      }
    };
  };

  return {
    prepareForAuthChange,
    applyTransition,
    restoreSession,
    subscribe,
    handleSessionExpired: () => applyTransition('SESSION_EXPIRED', null),
  };
}

export function resetAuthServiceState() {
  if (authSubscription?.unsubscribe) {
    authSubscription.unsubscribe();
  }
  authSubscription = null;
  activeUser = null;
  inflightTransition = null;
  transitionSeq += 1;
  transitionQueue = Promise.resolve();
  listeners.clear();
}
