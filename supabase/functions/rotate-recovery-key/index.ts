/**
 * Edge Function: rotate-recovery-key (kaiser-op — B4.5.3 / MÉDIO-2)
 *
 * Proteção server-side para rotação autenticada da chave de recuperação:
 * 1. Valida o JWT do chamador via `admin.auth.getUser(jwt)` (nunca confia em userId do corpo).
 * 2. Revalida `currentPassword` NO SERVIDOR via `signInWithPassword` em cliente isolado
 *    sem persistência de sessão. Um JWT roubado sem a senha atual é rejeitado com HTTP 401.
 * 3. Gera a nova chave de recuperação + hash PBKDF2-SHA256 no servidor.
 * 4. Persiste atomicamente via RPC `rotate_recovery_key_admin` (exclusiva de `service_role`)
 *    e só devolve `recoveryKey` após confirmação efetiva de persistência no banco.
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': 'https://kaiser-op.vercel.app',
  'Vary': 'Origin',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-supabase-client-platform',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const PBKDF2_ITERATIONS = 100000;
const BASE32_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function normalizeRecoveryKeyInput(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

async function hashRecoveryKey(rawKey: string): Promise<string> {
  const canonical = normalizeRecoveryKeyInput(rawKey);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(canonical),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    baseKey,
    256
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(new Uint8Array(bits))}`;
}

function generateNewRecoveryKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(30));
  let chars = '';
  for (let i = 0; i < bytes.length; i += 1) {
    chars += BASE32_ALPHABET[bytes[i] % BASE32_ALPHABET.length];
  }
  const groups = chars.match(/.{1,5}/g) || [chars];
  return `KOP-${groups.join('-')}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, code: 'METHOD_NOT_ALLOWED', message: 'Método não permitido.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return jsonResponse(
      { ok: false, code: 'SERVICE_UNAVAILABLE', message: 'Serviço temporariamente indisponível.' },
      503
    );
  }

  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  const jwt = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  if (!jwt) {
    return jsonResponse({ ok: false, code: 'UNAUTHORIZED', message: 'Sessão inválida ou expirada.' }, 401);
  }

  let body: { currentPassword?: string };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ ok: false, code: 'VALIDATION_ERROR', message: 'Requisição inválida.' }, 400);
  }

  const currentPassword = String(body?.currentPassword || '');
  if (!currentPassword) {
    return jsonResponse(
      { ok: false, code: 'VALIDATION_ERROR', message: 'Informe sua senha atual para confirmar a operação.' },
      400
    );
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Valida o JWT server-side
  const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
  if (userErr || !userData?.user?.id || !userData.user.email) {
    return jsonResponse({ ok: false, code: 'UNAUTHORIZED', message: 'Sessão inválida ou expirada.' }, 401);
  }

  const userId = userData.user.id;
  const userEmail = userData.user.email;

  // 2. Revalida a senha atual NO SERVIDOR (impede rotação apenas com JWT roubado)
  const verifier = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: verifyData, error: verifyErr } = await verifier.auth.signInWithPassword({
    email: userEmail,
    password: currentPassword,
  });

  if (verifyErr || !verifyData?.user?.id || verifyData.user.id !== userId) {
    return jsonResponse(
      { ok: false, code: 'INVALID_CREDENTIALS', message: 'Senha atual incorreta.' },
      401
    );
  }

  // 3. Gera e persiste a nova chave via RPC exclusiva de service_role
  const newRecoveryKey = generateNewRecoveryKey();
  const newKeyHash = await hashRecoveryKey(newRecoveryKey);

  const { error: rpcErr } = await admin.rpc('rotate_recovery_key_admin', {
    p_user_id: userId,
    p_new_key_hash: newKeyHash,
    p_email: userEmail,
  });

  if (rpcErr) {
    return jsonResponse(
      { ok: false, code: 'SERVICE_UNAVAILABLE', message: 'Não foi possível atualizar a chave de recuperação agora. Tente novamente.' },
      503
    );
  }

  return jsonResponse({
    ok: true,
    recoveryKey: newRecoveryKey,
  });
});
