/**
 * Edge Function: recover-password (kaiser-op — B4.5.3)
 *
 * Garantias de segurança (auditoria B4.5.2 -> B4.5.3):
 * 1. Rate limit atômico FAIL-CLOSED:
 *    - Erros no SELECT de `recovery_rate_limits` ou na RPC `bump_recovery_rate_limit`
 *      retornam HTTP 503 e bloqueiam qualquer tentativa de alteração de senha.
 *    - IP extraído exclusivamente de cabeçalhos de infraestrutura confiáveis
 *      (`cf-connecting-ip`, `x-real-ip`); nunca confia em `x-forwarded-for` arbitrário.
 *    - Quando o IP não está disponível (`unknown`), aplica bucket de fallback
 *      conservador (`ip:unknown`), nunca desabilitando a proteção por IP.
 * 2. Consultas de perfil e chave com distinção entre ausência e erro de banco (MÉDIO-1):
 *    - Erros de infraestrutura retornam HTTP 503 sem consumir tentativas do usuário.
 *    - Ausência de perfil ou chave executa PBKDF2 dummy (anti-enumeração) e retorna 400 genérico.
 * 3. Garantia estrita de uso único da chave (ALTO-2):
 *    - `reserve_recovery_attempt` aceita exclusivamente `recovery_status = 'active'`
 *      (sem reabertura automática após 2 minutos) e gera `reserved_token` (fencing token).
 *    - Falha ANTES da troca de senha (`updateUserById`) libera a reserva com verificação do retorno.
 *    - Falha DEPOIS da troca de senha tenta `mark_recovery_consumed` com verificação explícita
 *      e retentativa. Se ambas falharem, retorna HTTP 503 (`ROTATION_PERSISTENCE_FAILED`) e
 *      a linha permanece em `reserved` sem possibilidade de reuso automático da chave antiga.
 * 4. Resposta honesta sobre sessões (GoTrue Admin signOut exige JWT de sessão, não userId).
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
const MAX_UNKNOWN_IP_ATTEMPTS = 10;
const LOCKOUT_SECONDS = 900; // 15 minutos
const BASE32_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

const GENERIC_INVALID_MSG =
  'Não foi possível validar os dados de recuperação. Verifique o nickname e a chave informados.';
const GENERIC_RATE_LIMIT_MSG =
  'Muitas tentativas de recuperação. Aguarde alguns minutos antes de tentar novamente.';
const GENERIC_UNAVAILABLE_MSG =
  'Serviço de recuperação temporariamente indisponível. Tente novamente em instantes.';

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
 * Extrai IP apenas de cabeçalhos preenchidos pela infraestrutura (Cloudflare/Supabase Edge).
 * Não confia em `x-forwarded-for` (controlável pelo cliente em proxies sem sanitização estrita).
 */
function extractTrustedClientIp(req: Request): string {
  const cfIp = req.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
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
      { ok: false, code: 'SERVICE_UNAVAILABLE', message: GENERIC_UNAVAILABLE_MSG },
      503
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
  const isUnknownIp = clientIp === 'unknown';
  const ipBucket = await sha256Hex(isUnknownIp ? 'ip:unknown' : `ip:${clientIp}`);
  const ipMaxAttempts = isUnknownIp ? MAX_UNKNOWN_IP_ATTEMPTS : MAX_IP_ATTEMPTS;
  const nowMs = Date.now();

  // 1. Verifica bloqueio ativo por nickname e por IP (FAIL-CLOSED em erro de banco)
  const { data: rlRows, error: rlErr } = await admin
    .from('recovery_rate_limits')
    .select('bucket_key, locked_until')
    .in('bucket_key', [nickBucket, ipBucket]);

  if (rlErr || !Array.isArray(rlRows)) {
    return jsonResponse(
      { ok: false, code: 'SERVICE_UNAVAILABLE', message: GENERIC_UNAVAILABLE_MSG },
      503
    );
  }

  const isLocked = rlRows.some(
    (r) => r.locked_until && new Date(r.locked_until).getTime() > nowMs
  );
  if (isLocked) {
    return jsonResponse({ ok: false, code: 'RATE_LIMITED', message: GENERIC_RATE_LIMIT_MSG }, 429);
  }

  const recordAtomicFailure = async (): Promise<boolean> => {
    const { error: nickErr } = await admin.rpc('bump_recovery_rate_limit', {
      p_bucket_key: nickBucket,
      p_max_attempts: MAX_NICK_ATTEMPTS,
      p_lockout_seconds: LOCKOUT_SECONDS,
    });
    const { error: ipErr } = await admin.rpc('bump_recovery_rate_limit', {
      p_bucket_key: ipBucket,
      p_max_attempts: ipMaxAttempts,
      p_lockout_seconds: LOCKOUT_SECONDS,
    });
    return !nickErr && !ipErr;
  };

  // 2. Consulta perfil confiável (distingue erro de banco de registro inexistente)
  const { data: perfil, error: perfilErr } = await admin
    .from('usuario_perfis')
    .select('user_id')
    .eq('nickname_normalized', nicknameNorm)
    .maybeSingle();

  if (perfilErr) {
    return jsonResponse(
      { ok: false, code: 'SERVICE_UNAVAILABLE', message: GENERIC_UNAVAILABLE_MSG },
      503
    );
  }

  if (!perfil?.user_id) {
    await derivePbkdf2Hash(
      normalizeRecoveryKeyInput(recoveryKey),
      new Uint8Array(16),
      PBKDF2_ITERATIONS
    );
    const recorded = await recordAtomicFailure();
    if (!recorded) {
      return jsonResponse(
        { ok: false, code: 'SERVICE_UNAVAILABLE', message: GENERIC_UNAVAILABLE_MSG },
        503
      );
    }
    return jsonResponse({ ok: false, code: 'RECOVERY_INVALID', message: GENERIC_INVALID_MSG }, 400);
  }

  const userId = perfil.user_id;

  const { data: keyRow, error: keyErr } = await admin
    .from('usuario_recovery_keys')
    .select('key_hash, recovery_status, used_at, locked_until')
    .eq('user_id', userId)
    .maybeSingle();

  if (keyErr) {
    return jsonResponse(
      { ok: false, code: 'SERVICE_UNAVAILABLE', message: GENERIC_UNAVAILABLE_MSG },
      503
    );
  }

  if (keyRow?.locked_until && new Date(keyRow.locked_until).getTime() > nowMs) {
    return jsonResponse({ ok: false, code: 'RATE_LIMITED', message: GENERIC_RATE_LIMIT_MSG }, 429);
  }

  if (!keyRow?.key_hash || keyRow.used_at || keyRow.recovery_status !== 'active') {
    await derivePbkdf2Hash(
      normalizeRecoveryKeyInput(recoveryKey),
      new Uint8Array(16),
      PBKDF2_ITERATIONS
    );
    const recorded = await recordAtomicFailure();
    if (!recorded) {
      return jsonResponse(
        { ok: false, code: 'SERVICE_UNAVAILABLE', message: GENERIC_UNAVAILABLE_MSG },
        503
      );
    }
    return jsonResponse({ ok: false, code: 'RECOVERY_INVALID', message: GENERIC_INVALID_MSG }, 400);
  }

  const isValid = await verifyRecoveryKey(recoveryKey, keyRow.key_hash);
  if (!isValid) {
    const recorded = await recordAtomicFailure();
    if (!recorded) {
      return jsonResponse(
        { ok: false, code: 'SERVICE_UNAVAILABLE', message: GENERIC_UNAVAILABLE_MSG },
        503
      );
    }
    return jsonResponse({ ok: false, code: 'RECOVERY_INVALID', message: GENERIC_INVALID_MSG }, 400);
  }

  // 3. Reserva atômica estrita no banco (somente recovery_status = 'active', sem reabertura por TTL)
  const { data: reservedToken, error: reserveErr } = await admin.rpc('reserve_recovery_attempt', {
    p_user_id: userId,
    p_expected_hash: keyRow.key_hash,
  });

  if (reserveErr) {
    return jsonResponse(
      { ok: false, code: 'SERVICE_UNAVAILABLE', message: GENERIC_UNAVAILABLE_MSG },
      503
    );
  }

  if (!reservedToken) {
    const recorded = await recordAtomicFailure();
    if (!recorded) {
      return jsonResponse(
        { ok: false, code: 'SERVICE_UNAVAILABLE', message: GENERIC_UNAVAILABLE_MSG },
        503
      );
    }
    return jsonResponse({ ok: false, code: 'RECOVERY_INVALID', message: GENERIC_INVALID_MSG }, 400);
  }

  // 4. Atualiza senha no Supabase Auth via Admin API
  const { error: updatePassErr } = await admin.auth.admin.updateUserById(userId, {
    password: newPassword,
  });
  if (updatePassErr) {
    // Senha NÃO mudou: libera a reserva explicitamente verificando o resultado
    const { error: releaseErr } = await admin.rpc('release_recovery_reservation', {
      p_user_id: userId,
      p_reserved_token: reservedToken,
    });
    if (releaseErr) {
      return jsonResponse(
        {
          ok: false,
          code: 'SERVICE_UNAVAILABLE',
          message: GENERIC_UNAVAILABLE_MSG,
        },
        503
      );
    }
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

  if (finalizeErr || !finalized) {
    // Senha JÁ mudou, mas a nova chave NÃO foi persistida:
    // invalida definitivamente a chave antiga (com retentativa e checagem explícita)
    let consumed = false;
    for (let attempt = 0; attempt < 2 && !consumed; attempt += 1) {
      const { data: markData, error: markErr } = await admin.rpc('mark_recovery_consumed', {
        p_user_id: userId,
        p_reserved_token: reservedToken,
      });
      if (!markErr && markData === true) {
        consumed = true;
      }
    }

    if (!consumed) {
      // Não retorna sucesso enganoso; a linha permanece em 'reserved' e nunca é reaberta por TTL
      return jsonResponse(
        {
          ok: false,
          code: 'ROTATION_PERSISTENCE_FAILED',
          passwordUpdated: true,
          rotationPersisted: false,
          keyConsumed: false,
          newRecoveryKey: null,
          requiresKeyRegeneration: true,
          sessionsRevoked: false,
          message:
            'A senha foi alterada, mas houve falha ao finalizar a chave de recuperação. Entre com a nova senha e gere uma nova chave em Minha Conta.',
        },
        503
      );
    }

    await admin.from('recovery_rate_limits').delete().eq('bucket_key', nickBucket);

    return jsonResponse({
      ok: true,
      passwordUpdated: true,
      rotationPersisted: false,
      keyConsumed: true,
      newRecoveryKey: null,
      requiresKeyRegeneration: true,
      sessionsRevoked: false,
      sessionRevocationNote:
        'A senha foi alterada, mas não foi possível salvar uma nova chave agora. Entre com a nova senha e gere uma nova chave em Minha Conta.',
    });
  }

  await admin.from('recovery_rate_limits').delete().eq('bucket_key', nickBucket);

  // 6. Resposta honesta sobre sessões (GoTrue Admin signOut exige JWT de sessão, não userId)
  return jsonResponse({
    ok: true,
    passwordUpdated: true,
    rotationPersisted: true,
    keyConsumed: false,
    newRecoveryKey,
    requiresKeyRegeneration: false,
    sessionsRevoked: false,
    sessionRevocationNote:
      'Credencial atualizada no Supabase Auth. Tokens de acesso já emitidos em outros dispositivos expiram ao final do TTL curto; recomenda-se encerrar sessões abertas em outros navegadores.',
  });
});
