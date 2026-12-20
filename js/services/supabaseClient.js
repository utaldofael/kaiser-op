/**
 * Inicialização segura do cliente Supabase (@supabase/supabase-js v2) — kaiser-op
 *
 * Regras de segurança:
 * - Utiliza EXCLUSIVAMENTE URL pública e publishable/anon key no navegador.
 * - Rejeita explicitamente qualquer chave privilegiada (`service_role` / `secret`).
 * - Lazy-loaded via ESM para manter zero build step e nunca quebrar o modo local
 *   quando o Supabase não estiver configurado ou estiver indisponível.
 */

// Versão exata fixada para estabilidade e mitigação de supply-chain via CDN ESM
const SUPABASE_CDN_ESM = 'https://esm.sh/@supabase/supabase-js@2.49.4';

let configuredUrl = '';
let configuredKey = '';
let customClientFactory = null;
let cachedClient = null;
let initPromise = null;
let lastInitError = null;

function looksLikePrivilegedKey(key) {
  const raw = String(key || '').trim();
  if (!raw) return false;
  if (/^sb_secret_/i.test(raw)) return true;
  if (/service_role/i.test(raw)) return true;
  // Inspeciona payload JWT (sem validar assinatura) para barrar role: "service_role"
  const parts = raw.split('.');
  if (parts.length === 3) {
    try {
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const payload = JSON.parse(atob(padded));
      if (payload && String(payload.role || '').toLowerCase() === 'service_role') {
        return true;
      }
    } catch {
      // Não é JWT decodificável (ex.: chave sb_publishable_*), segue normalmente
    }
  }
  return false;
}

function isValidSupabaseUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function readWindowConfig() {
  if (typeof window === 'undefined') return null;
  const cfg = window.__KAISER_OP_SUPABASE_CONFIG__;
  if (!cfg || typeof cfg !== 'object') return null;
  return {
    url: typeof cfg.url === 'string' ? cfg.url.trim() : '',
    publishableKey: typeof cfg.publishableKey === 'string'
      ? cfg.publishableKey.trim()
      : typeof cfg.anonKey === 'string'
      ? cfg.anonKey.trim()
      : '',
  };
}

function resolveActiveConfig() {
  if (configuredUrl && configuredKey) {
    return { url: configuredUrl, publishableKey: configuredKey };
  }
  const winCfg = readWindowConfig();
  if (winCfg && winCfg.url && winCfg.publishableKey) {
    return winCfg;
  }
  return null;
}

/**
 * Configura programaticamente o cliente Supabase (somente URL pública + publishable/anon key).
 * Aceita `clientFactory` opcional para injeção em testes isolados sem rede.
 */
export function configureSupabase({ url = '', publishableKey = '', anonKey = '', clientFactory = null } = {}) {
  const nextUrl = String(url || '').trim();
  const nextKey = String(publishableKey || anonKey || '').trim();

  if (nextKey && looksLikePrivilegedKey(nextKey)) {
    throw new Error('[supabaseClient] Chaves privilegiadas (service_role/secret) são proibidas no front-end.');
  }
  if (nextUrl && !isValidSupabaseUrl(nextUrl)) {
    throw new Error('[supabaseClient] URL do Supabase inválida.');
  }

  configuredUrl = nextUrl;
  configuredKey = nextKey;
  customClientFactory = typeof clientFactory === 'function' ? clientFactory : null;
  cachedClient = null;
  initPromise = null;
  lastInitError = null;
}

export function resetSupabaseClient() {
  configuredUrl = '';
  configuredKey = '';
  customClientFactory = null;
  cachedClient = null;
  initPromise = null;
  lastInitError = null;
}

export function isSupabaseConfigured() {
  const cfg = resolveActiveConfig();
  if (!cfg) return false;
  if (!isValidSupabaseUrl(cfg.url)) return false;
  if (!cfg.publishableKey || looksLikePrivilegedKey(cfg.publishableKey)) return false;
  return true;
}

export function getSupabaseStatus() {
  return {
    configured: isSupabaseConfigured(),
    initialized: Boolean(cachedClient),
    lastError: lastInitError ? lastInitError.message : null,
  };
}

/**
 * Retorna a instância única do cliente Supabase ou `null` caso não configurado
 * ou indisponível (nunca lança erro fatal que impeça o uso do modo local).
 */
export async function getSupabaseClient() {
  if (cachedClient) return cachedClient;
  if (!isSupabaseConfigured()) return null;
  if (initPromise) return initPromise;

  const cfg = resolveActiveConfig();
  if (!cfg || looksLikePrivilegedKey(cfg.publishableKey)) {
    return null;
  }

  initPromise = (async () => {
    try {
      let createClientFn = customClientFactory;
      if (!createClientFn) {
        const mod = await import(SUPABASE_CDN_ESM);
        createClientFn = mod?.createClient;
      }
      if (typeof createClientFn !== 'function') {
        throw new Error('SDK do Supabase não expôs createClient().');
      }
      const client = createClientFn(cfg.url, cfg.publishableKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
        },
      });
      if (!client || typeof client.from !== 'function' || !client.auth) {
        throw new Error('Instância do cliente Supabase inválida.');
      }
      cachedClient = client;
      lastInitError = null;
      return cachedClient;
    } catch (err) {
      lastInitError = err instanceof Error ? err : new Error(String(err || 'Falha ao inicializar Supabase.'));
      cachedClient = null;
      return null;
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}
