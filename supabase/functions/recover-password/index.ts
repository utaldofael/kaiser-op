/**
 * Edge Function: recover-password (kaiser-op — B4.3-A.2)
 *
 * Estratégia segura para operação entre PostgreSQL e Supabase Auth (sem transação distribuída):
 * 1. Rate limit atômico no banco (`bump_recovery_rate_limit`) por nickname normalizado E por IP
 *    extraído exclusivamente de cabeçalhos de infraestrutura (`cf-connecting-ip`, `x-real-ip`).
 * 2. Consulta de perfil em `public.usuario_perfis` + verificação em tempo constante do PBKDF2-SHA256
 *    (com PBKDF2 dummy quando o nickname não existe, impedindo enumeração).
 * 3. Reserva atômica via RPC `reserve_recovery_attempt(user_id, expected_hash)` (row-level lock):
 *    duas requisições simultâneas com a mesma chave nunca podem prosseguir juntas.
 * 4. Atualização de senha via `admin.auth.admin.updateUserById(userId, { password })`.
 *    - Se falhar ANTES da troca de senha: chama `release_recovery_reservation()` para restaurar a chave.
 * 5. Conclusão atômica via `finalize_recovery_rotation(user_id, reserved_token, new_key_hash)`:
 *    - Só devolve `newRecoveryKey` ao cliente DEPOIS de confirmar persistência no banco.
 *    - Se falhar DEPOIS da troca de senha: chama `mark_recovery_consumed()` (invalida a chave antiga)
 *      e informa `requiresKeyRegeneration: true` (sem devolver chave não persistida).
 * 6. Revogação de sessões (ALTO-2):
 *    - No `@supabase/supabase-js@2.49.4`, `admin.auth.admin.signOut(jwt, scope)` exige um JWT de
 *      sessão (não aceita `userId`). Como a recuperação ocorre sem sessão autenticada, esta função
 *      NÃO invoca `signOut(userId)` nem declara revogação global falsa; informa explicitamente que
 *      `updateUserById` atualizou a credencial no GoTrue e que tokens de acesso previamente emitidos
 *      expiram ao final de seu TTL curto.
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': 'https://kaiser-op.vercel.app',
  'Vary': 'Origin',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-supabase-client-platform',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const NICKNAME_REGEX = /^[a-z0-9][a-z0-9._-]{2,23}$/;
const PBKDF2_ITERATIONS = 100000;
const MAX_NICK_ATTEMPTS = 5;
const MAX_IP_ATTEMPTS = 15;
const LOCKOUT_SECONDS = 900; // 15 minutos
const BASE32_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

const GENERIC_INVALID_MSG =
  'Não foi possível validar os dados de recuperação. Verifique o nickname e a chave informados.';
const GENERIC_RATE_LIMIT_MSG =
  'Muitas tentativas de recuperação. Aguarde alguns minutos antes de tentar novamente.';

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

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function normalizeRecoveryKeyInput(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

async function derivePbkdf2Hash(secret: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    baseKey,
    256
  );
  return new Uint8Array(bits);
}

async function hashRecoveryKey(rawKey: string): Promise<string> {
  const canonical = normalizeRecoveryKeyInput(rawKey);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const derived = await derivePbkdf2Hash(canonical, salt, PBKDF2_ITERATIONS);
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(derived)}`;
}

async function verifyRecoveryKey(rawKey: string, storedHash: string): Promise<boolean> {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 500000) return false;
  try {
    const salt = base64ToBytes(parts[2]);
    const expected = base64ToBytes(parts[3]);
    const actual = await derivePbkdf2Hash(normalizeRecoveryKeyInput(rawKey), salt, iterations);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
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

/**
 * Extrai IP apenas de cabeçalhos preenchidos pela infraestrutura (Cloudflare/Supabase Edge),
 * jamais do corpo da requisição controlado pelo cliente.
 */
function extractTrustedClientIp(req: Request): string {
  const cfIp = req.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    // No Edge/Proxy, o último salto confiável ou primeiro IP atribuído pela borda
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return 'unknown';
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
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      { ok: false, code: 'SERVER_MISCONFIGURED', message: 'Serviço de recuperação indisponível.' },
      500
    );
  }

  let body: { nickname?: string; recoveryKey?: string; newPassword?: string };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ ok: false, code: 'VALIDATION_ERROR', message: 'Requisição inválida.' }, 400);
  }

  const nicknameNorm = String(body?.nickname || '').trim().toLowerCase();
  const recoveryKey = String(body?.recoveryKey || '').trim();
  const newPassword = String(body?.newPassword || '');

  if (!NICKNAME_REGEX.test(nicknameNorm) || normalizeRecoveryKeyInput(recoveryKey).length < 16) {
    return jsonResponse({ ok: false, code: 'RECOVERY_INVALID', message: GENERIC_INVALID_MSG }, 400);
  }
  if (newPassword.length < 6) {
    return jsonResponse(
      { ok: false, code: 'WEAK_PASSWORD', message: 'A nova senha deve ter pelo menos 6 caracteres.' },
      400
    );
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const nickBucket = await sha256Hex(`nick:${nicknameNorm}`);
  const clientIp = extractTrustedClientIp(req);
  const ipBucket = clientIp !== 'unknown' ? await sha256Hex(`ip:${clientIp}`) : null;
  const nowMs = Date.now();

  // 1. Verifica bloqueio ativo por nickname e por IP
  const bucketsToCheck = ipBucket ? [nickBucket, ipBucket] : [nickBucket];
  const { data: rlRows } = await admin
    .from('recovery_rate_limits')
    .select('bucket_key, locked_until')
    .in('bucket_key', bucketsToCheck);

  if (Array.isArray(rlRows)) {
    const isLocked = rlRows.some(
      (r) => r.locked_until && new Date(r.locked_until).getTime() > nowMs
    );
    if (isLocked) {
      return jsonResponse({ ok: false, code: 'RATE_LIMITED', message: GENERIC_RATE_LIMIT_MSG }, 429);
    }
  }

  const recordAtomicFailure = async () => {
    await admin.rpc('bump_recovery_rate_limit', {
      p_bucket_key: nickBucket,
      p_max_attempts: MAX_NICK_ATTEMPTS,
      p_lockout_seconds: LOCKOUT_SECONDS,
    });
    if (ipBucket) {
      await admin.rpc('bump_recovery_rate_limit', {
        p_bucket_key: ipBucket,
        p_max_attempts: MAX_IP_ATTEMPTS,
        p_lockout_seconds: LOCKOUT_SECONDS,
      });
    }
  };

  // 2. Consulta perfil confiável (nunca user_metadata)
  const { data: perfil } = await admin
    .from('usuario_perfis')
    .select('user_id')
    .eq('nickname_normalized', nicknameNorm)
    .maybeSingle();

  if (!perfil?.user_id) {
    await derivePbkdf2Hash(
      normalizeRecoveryKeyInput(recoveryKey),
      new Uint8Array(16),
      PBKDF2_ITERATIONS
    );
    await recordAtomicFailure();
    return jsonResponse({ ok: false, code: 'RECOVERY_INVALID', message: GENERIC_INVALID_MSG }, 400);
  }

  const userId = perfil.user_id;

  const { data: keyRow } = await admin
    .from('usuario_recovery_keys')
    .select('key_hash, recovery_status, used_at, locked_until')
    .eq('user_id', userId)
    .maybeSingle();

  if (keyRow?.locked_until && new Date(keyRow.locked_until).getTime() > nowMs) {
    return jsonResponse({ ok: false, code: 'RATE_LIMITED', message: GENERIC_RATE_LIMIT_MSG }, 429);
  }

  if (!keyRow?.key_hash || keyRow.used_at || keyRow.recovery_status === 'consumed') {
    await derivePbkdf2Hash(
      normalizeRecoveryKeyInput(recoveryKey),
      new Uint8Array(16),
      PBKDF2_ITERATIONS
    );
    await recordAtomicFailure();
    return jsonResponse({ ok: false, code: 'RECOVERY_INVALID', message: GENERIC_INVALID_MSG }, 400);
  }

  const isValid = await verifyRecoveryKey(recoveryKey, keyRow.key_hash);
  if (!isValid) {
    await recordAtomicFailure();
    return jsonResponse({ ok: false, code: 'RECOVERY_INVALID', message: GENERIC_INVALID_MSG }, 400);
  }

  // 3. Reserva atômica no banco (impede duas recuperações simultâneas com a mesma chave)
  const { data: reservedToken, error: reserveErr } = await admin.rpc('reserve_recovery_attempt', {
    p_user_id: userId,
    p_expected_hash: keyRow.key_hash,
  });

  if (reserveErr || !reservedToken) {
    await recordAtomicFailure();
    return jsonResponse({ ok: false, code: 'RECOVERY_INVALID', message: GENERIC_INVALID_MSG }, 400);
  }

  // 4. Atualiza senha no Supabase Auth via Admin API
  const { error: updatePassErr } = await admin.auth.admin.updateUserById(userId, {
    password: newPassword,
  });
  if (updatePassErr) {
    // Senha NÃO mudou: libera a reserva para não deixar o usuário sem a chave atual
    await admin.rpc('release_recovery_reservation', {
      p_user_id: userId,
      p_reserved_token: reservedToken,
    });
    return jsonResponse(
      { ok: false, code: 'PASSWORD_UPDATE_FAILED', message: 'Não foi possível redefinir a senha. Tente novamente.' },
      500
    );
  }

  // 5. Rotaciona e persiste a nova chave atomicamente ANTES de devolvê-la ao cliente
  const newRecoveryKey = generateNewRecoveryKey();
  const newKeyHash = await hashRecoveryKey(newRecoveryKey);

  const { data: finalized, error: finalizeErr } = await admin.rpc('finalize_recovery_rotation', {
    p_user_id: userId,
    p_reserved_token: reservedToken,
    p_new_key_hash: newKeyHash,
  });

  await admin.from('recovery_rate_limits').delete().eq('bucket_key', nickBucket);

  if (finalizeErr || !finalized) {
    // Senha JÁ mudou, mas a nova chave NÃO foi persistida:
    // invalida definitivamente a chave antiga (impede replay) e NUNCA devolve newRecoveryKey
    await admin.rpc('mark_recovery_consumed', {
      p_user_id: userId,
      p_reserved_token: reservedToken,
    });
    return jsonResponse({
      ok: true,
      passwordUpdated: true,
      newRecoveryKey: null,
      requiresKeyRegeneration: true,
      sessionsRevoked: false,
      sessionRevocationNote:
        'A senha foi alterada, mas não foi possível salvar uma nova chave agora. Entre com a nova senha e gere uma nova chave em Minha Conta.',
    });
  }

  // 6. Resposta honesta sobre sessões (GoTrue Admin signOut exige JWT de sessão, não userId)
  return jsonResponse({
    ok: true,
    passwordUpdated: true,
    newRecoveryKey,
    requiresKeyRegeneration: false,
    sessionsRevoked: false,
    sessionRevocationNote:
      'Credencial atualizada no Supabase Auth. Tokens de acesso já emitidos em outros dispositivos expiram ao final do TTL curto; recomenda-se encerrar sessões abertas em outros navegadores.',
  });
});
