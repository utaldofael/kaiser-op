/**
 * Utilitários de Nickname e Criptografia de Chave de Recuperação — kaiser-op
 *
 * Regras:
 * - Nicknames normalizados para minúsculas: 3 a 24 caracteres (`[a-z0-9][a-z0-9._-]{2,23}`).
 * - Identificador interno determinístico no domínio RFC 2606 `.invalid`
 *   (nunca exibido ao usuário).
 * - Chaves de recuperação com ~150 bits de entropia via `crypto.getRandomValues`.
 * - Derivação de hash com PBKDF2-SHA256 (Web Crypto API nativa, zero dependências).
 */

export const NICKNAME_REGEX = /^[a-z0-9][a-z0-9._-]{2,23}$/;
export const INTERNAL_AUTH_DOMAIN = 'auth.kaiser-op.invalid';
const BASE32_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
const PBKDF2_ITERATIONS = 100000;

export function normalizeNickname(raw) {
  const display = String(raw || '').trim();
  const normalized = display.toLowerCase();
  const valid = NICKNAME_REGEX.test(normalized);
  return { display, normalized, valid };
}

export function nicknameToInternalEmail(rawNickname) {
  const { normalized, valid } = normalizeNickname(rawNickname);
  if (!valid) {
    throw new TypeError('Nickname inválido.');
  }
  return `u.${normalized}@${INTERNAL_AUTH_DOMAIN}`;
}

export function extractNicknameFromIdentity(rawEmailOrNick) {
  const raw = String(rawEmailOrNick || '').trim();
  if (!raw) return '';
  const suffix = `@${INTERNAL_AUTH_DOMAIN}`;
  if (raw.toLowerCase().endsWith(suffix)) {
    const localPart = raw.slice(0, -suffix.length);
    return localPart.startsWith('u.') ? localPart.slice(2) : localPart;
  }
  if (raw.includes('@')) {
    return raw.split('@')[0];
  }
  return raw;
}

export function normalizeRecoveryKeyInput(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/**
 * Gera uma chave de recuperação forte e aleatória (~150 bits de entropia)
 * usando `crypto.getRandomValues` em formato legível sem caracteres ambíguos.
 */
export function generateRecoveryKey() {
  const bytes = new Uint8Array(30);
  crypto.getRandomValues(bytes);
  let chars = '';
  for (let i = 0; i < bytes.length; i += 1) {
    chars += BASE32_ALPHABET[bytes[i] % BASE32_ALPHABET.length];
  }
  const groups = chars.match(/.{1,5}/g) || [chars];
  return `KOP-${groups.join('-')}`;
}

function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function derivePbkdf2(canonicalSecret, salt, iterations) {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(canonicalSecret),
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

export async function hashRecoveryKey(rawKey) {
  const canonical = normalizeRecoveryKeyInput(rawKey);
  if (canonical.length < 16) {
    throw new TypeError('Chave de recuperação inválida para hash.');
  }
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const derived = await derivePbkdf2(canonical, salt, PBKDF2_ITERATIONS);
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(derived)}`;
}

export async function verifyRecoveryKeyHash(rawKey, storedHash) {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 500000) return false;
  try {
    const salt = base64ToBytes(parts[2]);
    const expected = base64ToBytes(parts[3]);
    const actual = await derivePbkdf2(normalizeRecoveryKeyInput(rawKey), salt, iterations);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
