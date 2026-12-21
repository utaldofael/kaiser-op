-- ============================================================================
-- Migration: 20261220_harden_recovery_security.sql (B4.5.3)
-- Objetivo:
--   1. [ALTO-2] Eliminar reabertura automática de reservas expiradas em
--      `reserve_recovery_attempt`: uma vez reservada, a chave antiga nunca volta
--      a ser elegível automaticamente (evita replay após troca de senha se
--      finalize_recovery_rotation e mark_recovery_consumed falharem juntos).
--   2. [MÉDIO-2] Revogar acesso de `authenticated` à RPC `rotate_my_recovery_key`
--      (que não verificava senha atual no servidor) e criar `rotate_recovery_key_admin`
--      exclusiva de `service_role`, acionada pela Edge Function `rotate-recovery-key`
--      somente após revalidação server-side da senha atual.
--   3. [BAIXO-1] Criar índice em `recovery_rate_limits(last_attempt_at)` para
--      evitar sequential scan na limpeza de buckets expirados.
--
-- Idempotente, incremental e sem alterações destrutivas em dados existentes.
-- ============================================================================

begin;

-- 1. Índice para limpeza eficiente de buckets expirados (BAIXO-1)
create index if not exists idx_recovery_rate_limits_last_attempt_at
  on public.recovery_rate_limits (last_attempt_at);

-- 2. Reserva estrita sem reabertura automática após 2 minutos (ALTO-2)
create or replace function public.reserve_recovery_attempt(
  p_user_id uuid,
  p_expected_hash text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token uuid;
begin
  update public.usuario_recovery_keys
  set
    recovery_status = 'reserved',
    reserved_at = now(),
    reserved_token = gen_random_uuid(),
    last_attempt_at = now(),
    version = version + 1
  where user_id = p_user_id
    and key_hash = p_expected_hash
    and used_at is null
    and recovery_status = 'active'
  returning reserved_token into v_token;

  return v_token;
end;
$$;

-- 3. Rotação administrativa exclusiva via Edge Function após validação server-side da senha (MÉDIO-2)
create or replace function public.rotate_recovery_key_admin(
  p_user_id uuid,
  p_new_key_hash text,
  p_email text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hash text := trim(coalesce(p_new_key_hash, ''));
  v_email text := lower(trim(coalesce(p_email, '')));
  v_norm text;
begin
  if p_user_id is null then
    raise exception 'Usuário inválido.' using errcode = '22023';
  end if;

  if v_hash not like 'pbkdf2_sha256$%' or char_length(v_hash) < 40 then
    raise exception 'Hash da chave de recuperação inválido.' using errcode = '22023';
  end if;

  if v_email like 'u.%@auth.kaiser-op.invalid' then
    v_norm := substring(v_email from '^u\.(.+)@auth\.kaiser-op\.invalid$');
    if v_norm ~ '^[a-z0-9][a-z0-9._-]{2,23}$' then
      insert into public.usuario_perfis (user_id, nickname, nickname_normalized)
      values (p_user_id, v_norm, v_norm)
      on conflict (user_id) do nothing;
    end if;
  end if;

  insert into public.usuario_recovery_keys (
    user_id, key_hash, recovery_status, reserved_at, reserved_token, used_at, failed_attempts, locked_until, version
  )
  values (p_user_id, v_hash, 'active', null, null, null, 0, null, 1)
  on conflict (user_id) do update set
    key_hash = excluded.key_hash,
    recovery_status = 'active',
    reserved_at = null,
    reserved_token = null,
    used_at = null,
    failed_attempts = 0,
    locked_until = null,
    version = public.usuario_recovery_keys.version + 1;

  return jsonb_build_object('ok', true);
end;
$$;

-- 4. Privilégios: revoga rotate_my_recovery_key de authenticated; restringe RPCs admin a service_role
revoke all on function
  public.rotate_my_recovery_key(text),
  public.reserve_recovery_attempt(uuid, text),
  public.rotate_recovery_key_admin(uuid, text, text)
  from public, anon, authenticated;

grant execute on function
  public.reserve_recovery_attempt(uuid, text),
  public.rotate_recovery_key_admin(uuid, text, text)
  to service_role;

commit;
