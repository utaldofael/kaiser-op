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

import {
  extractNicknameFromIdentity,
  generateRecoveryKey,
  hashRecoveryKey,
  nicknameToInternalEmail,
  normalizeNickname,
  normalizeRecoveryKeyInput,
} from '../utils/recoveryCrypto.js';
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
    err?.name === 'FunctionsFetchError' ||
    (err instanceof TypeError && /fetch|network|load failed/i.test(rawMsg)) ||
    lower.includes('failed to fetch') ||
    lower.includes('failed to send a request to the edge function') ||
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
      'Nickname ou senha incorretos.',
      { status }
    );
  }

  if (lower.includes('email not confirmed') || lower.includes('email_not_confirmed')) {
    return new AuthServiceError(
      'AUTH_EMAIL_NOT_CONFIRMED',
      'Conta pendente de ativação. Verifique a configuração de autenticação.',
      { status }
    );
  }

  if (
    lower.includes('user already registered') ||
    lower.includes('already been registered') ||
    lower.includes('user_already_exists') ||
    err?.code === '23505'
  ) {
    return new AuthServiceError(
      'AUTH_USER_EXISTS',
      'Este nickname já está em uso. Escolha outro.',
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

  if (status === 503) {
    return new AuthServiceError(
      'AUTH_SERVICE_UNAVAILABLE',
      'Serviço de recuperação temporariamente indisponível. Tente novamente em instantes.',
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
  const rawEmail = String(session.user.email || '');
  const nickname =
    typeof session.user.nickname === 'string' && session.user.nickname.trim()
      ? session.user.nickname.trim()
      : extractNicknameFromIdentity(rawEmail);
  return {
    id: String(session.user.id),
    nickname,
    email: rawEmail,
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

export async function signUp({ nickname, email, password, confirmPassword } = {}) {
  const usesNickname = nickname !== undefined && nickname !== null && String(nickname).trim() !== '';
  let internalEmail = '';
  let displayNickname = '';

  if (usesNickname) {
    const norm = normalizeNickname(nickname);
    if (!norm.valid) {
      throw new AuthServiceError(
        'AUTH_VALIDATION',
        'Nickname inválido. Use de 3 a 24 caracteres (letras, números, ".", "_" ou "-").'
      );
    }
    displayNickname = norm.display;
    internalEmail = nicknameToInternalEmail(norm.normalized);
  } else {
    const safeEmail = String(email || '').trim();
    if (!safeEmail || !safeEmail.includes('@')) {
      throw new AuthServiceError('AUTH_VALIDATION', 'Informe um nickname válido.');
    }
    internalEmail = safeEmail;
    displayNickname = extractNicknameFromIdentity(safeEmail);
  }

  const safePassword = String(password || '');
  if (safePassword.length < 6) {
    throw new AuthServiceError('AUTH_WEAK_PASSWORD', 'A senha deve ter pelo menos 6 caracteres.');
  }
  if (confirmPassword !== undefined && safePassword !== String(confirmPassword)) {
    throw new AuthServiceError('AUTH_VALIDATION', 'A confirmação de senha não confere.');
  }

  const client = await getSupabaseClient();
  if (!client) {
    throw new AuthServiceError(
      'AUTH_NOT_CONFIGURED',
      'Serviço de nuvem não configurado neste ambiente. O modo Local continua disponível.'
    );
  }

  let recoveryKey = null;
  let recoveryKeyHash = null;
  if (usesNickname) {
    recoveryKey = generateRecoveryKey();
    recoveryKeyHash = await hashRecoveryKey(recoveryKey);
  }

  try {
    const { data, error } = await client.auth.signUp({
      email: internalEmail,
      password: safePassword,
    });
    if (error) throw normalizeAuthError(error);
    const session = isSessionValid(data?.session) ? data.session : null;

    let recoveryRegistrationPending = false;
    if (usesNickname && session && typeof client.rpc === 'function') {
      try {
        const { error: rpcErr } = await client.rpc('register_my_recovery_key', {
          p_nickname: displayNickname,
          p_key_hash: recoveryKeyHash,
        });
        if (rpcErr) {
          const normalizedRpcErr = normalizeAuthError(rpcErr);
          if (normalizedRpcErr.code === 'AUTH_USER_EXISTS') {
            throw normalizedRpcErr;
          }
          // Cadastro no Auth concluiu, mas registro da chave falhou (ex.: rede):
          // nunca exibir chave não persistida; sinalizar reparo seguro na conta autenticada
          recoveryRegistrationPending = true;
          recoveryKey = null;
        }
      } catch (rpcCatchErr) {
        const normalizedRpcErr = normalizeAuthError(rpcCatchErr);
        if (normalizedRpcErr.code === 'AUTH_USER_EXISTS') {
          throw normalizedRpcErr;
        }
        recoveryRegistrationPending = true;
        recoveryKey = null;
      }
    }

    const safeUser = session
      ? { ...toSafeUser(session), nickname: displayNickname }
      : data?.user?.id
      ? { id: String(data.user.id), nickname: displayNickname, email: String(data.user.email || internalEmail) }
      : null;

    return {
      user: safeUser,
      requiresEmailConfirmation: !session,
      session: session ? { user: safeUser, expires_at: session.expires_at ?? null } : null,
      recoveryKey: usesNickname && !recoveryRegistrationPending ? recoveryKey : null,
      recoveryRegistrationPending,
    };
  } catch (err) {
    throw normalizeAuthError(err);
  }
}

export async function signInWithPassword({ nickname, email, password } = {}) {
  const usesNickname = nickname !== undefined && nickname !== null && String(nickname).trim() !== '';
  let internalEmail = '';

  if (usesNickname) {
    const norm = normalizeNickname(nickname);
    if (!norm.valid) {
      throw new AuthServiceError('AUTH_INVALID_CREDENTIALS', 'Nickname ou senha incorretos.');
    }
    internalEmail = nicknameToInternalEmail(norm.normalized);
  } else {
    internalEmail = String(email || '').trim();
  }

  const safePassword = String(password || '');
  if (!internalEmail || !safePassword) {
    throw new AuthServiceError('AUTH_VALIDATION', 'Preencha nickname e senha.');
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
      email: internalEmail,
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

/**
 * Redefine a senha exclusivamente no servidor via Edge Function `recover-password`,
 * exigindo nickname + chave de recuperação válida (nunca envia chave em URL).
 */
export async function recoverPasswordWithKey({ nickname, recoveryKey, newPassword, confirmPassword } = {}) {
  const norm = normalizeNickname(nickname);
  const safeKey = String(recoveryKey || '').trim();
  const safePassword = String(newPassword || '');

  if (!norm.valid || normalizeRecoveryKeyInput(safeKey).length < 16) {
    throw new AuthServiceError(
      'AUTH_RECOVERY_INVALID',
      'Não foi possível validar os dados de recuperação. Verifique o nickname e a chave informados.'
    );
  }
  if (safePassword.length < 6) {
    throw new AuthServiceError('AUTH_WEAK_PASSWORD', 'A nova senha deve ter pelo menos 6 caracteres.');
  }
  if (confirmPassword !== undefined && safePassword !== String(confirmPassword)) {
    throw new AuthServiceError('AUTH_VALIDATION', 'A confirmação da nova senha não confere.');
  }

  const client = await getSupabaseClient();
  if (!client || !client.functions || typeof client.functions.invoke !== 'function') {
    throw new AuthServiceError(
      'AUTH_NOT_CONFIGURED',
      'Serviço de recuperação em nuvem não disponível neste ambiente.'
    );
  }

  try {
    const { data, error } = await client.functions.invoke('recover-password', {
      body: {
        nickname: norm.normalized,
        recoveryKey: safeKey,
        newPassword: safePassword,
      },
    });

    if (error) {
      const status = Number(error?.context?.status ?? error?.status ?? 0) || 0;
      if (status === 429) {
        throw new AuthServiceError(
          'AUTH_RATE_LIMITED',
          'Muitas tentativas de recuperação. Aguarde alguns minutos antes de tentar novamente.',
          { status }
        );
      }
      if (status === 503) {
        throw new AuthServiceError(
          'AUTH_SERVICE_UNAVAILABLE',
          'Serviço de recuperação temporariamente indisponível. Tente novamente em instantes.',
          { status }
        );
      }
      if (status === 400 || status === 401 || status === 403) {
        throw new AuthServiceError(
          'AUTH_RECOVERY_INVALID',
          'Não foi possível validar os dados de recuperação. Verifique o nickname e a chave informados.',
          { status }
        );
      }
      throw normalizeAuthError(error);
    }

    if (!data?.ok) {
      if (data?.code === 'RATE_LIMITED') {
        throw new AuthServiceError(
          'AUTH_RATE_LIMITED',
          data?.message || 'Muitas tentativas de recuperação. Aguarde alguns minutos antes de tentar novamente.'
        );
      }
      if (data?.code === 'SERVICE_UNAVAILABLE' || data?.code === 'ROTATION_PERSISTENCE_FAILED') {
        throw new AuthServiceError(
          'AUTH_SERVICE_UNAVAILABLE',
          data?.message || 'Serviço de recuperação temporariamente indisponível. Tente novamente em instantes.',
          {
            serverCode: data.code,
            passwordUpdated: Boolean(data.passwordUpdated),
            requiresKeyRegeneration: Boolean(data.requiresKeyRegeneration),
          }
        );
      }
      throw new AuthServiceError(
        'AUTH_RECOVERY_INVALID',
        data?.message ||
          'Não foi possível validar os dados de recuperação. Verifique o nickname e a chave informados.'
      );
    }

    return {
      ok: true,
      passwordUpdated: Boolean(data.passwordUpdated ?? true),
      newRecoveryKey: typeof data.newRecoveryKey === 'string' ? data.newRecoveryKey : null,
      requiresKeyRegeneration: Boolean(data.requiresKeyRegeneration),
      sessionsRevoked: Boolean(data.sessionsRevoked),
      sessionRevocationNote: typeof data.sessionRevocationNote === 'string' ? data.sessionRevocationNote : '',
    };
  } catch (err) {
    throw normalizeAuthError(err);
  }
}

/**
 * Consulta no servidor se a conta autenticada possui perfil e chave de recuperação ativa.
 */
export async function getMyRecoveryStatus() {
  const client = await getSupabaseClient();
  if (!client || typeof client.rpc !== 'function') {
    return { available: false, hasProfile: false, hasActiveRecoveryKey: false, recoveryStatus: 'unavailable' };
  }
  try {
    const { data, error } = await client.rpc('get_my_recovery_status');
    if (error) throw normalizeAuthError(error);
    return {
      available: true,
      hasProfile: Boolean(data?.hasProfile),
      nickname: data?.nickname || null,
      hasActiveRecoveryKey: Boolean(data?.hasActiveRecoveryKey),
      recoveryStatus: data?.recoveryStatus || 'missing',
    };
  } catch (err) {
    throw normalizeAuthError(err);
  }
}

/**
 * Gera e persiste uma nova chave de recuperação para o usuário autenticado
 * (cobre reparo de cadastro parcial, resposta perdida ou substituição voluntária).
 * A validação da senha atual ocorre NO SERVIDOR via Edge Function `rotate-recovery-key`
 * (MÉDIO-2: um JWT válido sem a senha atual é rejeitado server-side).
 */
export async function rotateMyRecoveryKey({ currentPassword } = {}) {
  const user = getCurrentUser();
  if (!user?.id) {
    throw new AuthServiceError('AUTH_SESSION_EXPIRED', 'Faça login para gerenciar sua chave de recuperação.');
  }
  const safePassword = String(currentPassword || '');
  if (!safePassword) {
    throw new AuthServiceError('AUTH_VALIDATION', 'Informe sua senha atual para confirmar a operação.');
  }

  const client = await getSupabaseClient();
  if (!client || !client.functions || typeof client.functions.invoke !== 'function') {
    throw new AuthServiceError('AUTH_NOT_CONFIGURED', 'Serviço de nuvem indisponível no momento.');
  }

  try {
    const { data, error } = await client.functions.invoke('rotate-recovery-key', {
      body: { currentPassword: safePassword },
    });

    if (error) {
      const status = Number(error?.context?.status ?? error?.status ?? 0) || 0;
      if (status === 503) {
        throw new AuthServiceError(
          'AUTH_SERVICE_UNAVAILABLE',
          'Serviço temporariamente indisponível. Tente novamente em instantes.',
          { status }
        );
      }
      if (status === 401) {
        let serverCode = '';
        try {
          const parsed = error?.context && typeof error.context.json === 'function'
            ? await error.context.clone().json()
            : null;
          serverCode = String(parsed?.code || '');
        } catch {
          serverCode = '';
        }
        if (serverCode === 'UNAUTHORIZED') {
          throw new AuthServiceError(
            'AUTH_SESSION_EXPIRED',
            'Sua sessão expirou. Faça login novamente para continuar.',
            { status }
          );
        }
        throw new AuthServiceError('AUTH_INVALID_CREDENTIALS', 'Senha atual incorreta.', { status });
      }
      throw normalizeAuthError(error);
    }

    if (!data?.ok || typeof data.recoveryKey !== 'string' || !data.recoveryKey.trim()) {
      if (data?.code === 'INVALID_CREDENTIALS') {
        throw new AuthServiceError('AUTH_INVALID_CREDENTIALS', data?.message || 'Senha atual incorreta.');
      }
      if (data?.code === 'UNAUTHORIZED') {
        throw new AuthServiceError(
          'AUTH_SESSION_EXPIRED',
          data?.message || 'Sua sessão expirou. Faça login novamente para continuar.'
        );
      }
      if (data?.code === 'SERVICE_UNAVAILABLE') {
        throw new AuthServiceError(
          'AUTH_SERVICE_UNAVAILABLE',
          data?.message || 'Serviço temporariamente indisponível. Tente novamente em instantes.'
        );
      }
      throw new AuthServiceError(
        'AUTH_UNKNOWN',
        data?.message || 'Não foi possível atualizar a chave de recuperação agora.'
      );
    }

    // Só devolve a chave APÓS confirmação efetiva de persistência no banco pelo servidor
    return {
      ok: true,
      recoveryKey: data.recoveryKey,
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
