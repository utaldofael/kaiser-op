-- ============================================================================
-- Migration: 20261220_add_nickname_auth_and_recovery
-- Etapas B4.3-A / B4.3-A.2 — Autenticação por Nickname e Recuperação Segura
--
-- Garantias de segurança e consistência:
-- - `public.usuario_perfis`: somente SELECT próprio para `authenticated`;
--   escrita exclusivamente via RPCs `SECURITY DEFINER` que validam o vínculo
--   exato com `auth.jwt() ->> 'email'`.
-- - `public.usuario_recovery_keys` e `public.recovery_rate_limits`:
--   RLS habilitado e ZERO privilégios para PUBLIC, anon e authenticated.
-- - Consumo atômico da chave via máquina de estados (`active` -> `reserved`
--   com TTL de 2 min -> `active` rotacionada ou `consumed`), impedindo TOCTOU
--   e replay sob requisições concorrentes.
-- - Rate limit atômico no banco (`bump_recovery_rate_limit`) para nickname e IP,
--   com expiração e limpeza automática de registros antigos (> 24h).
-- - Operação aditiva, transacional e idempotente; preserva as 6 tabelas base
--   e as 24 políticas RLS existentes.
-- ============================================================================

begin;

-- 1. Perfis de Nickname (fonte confiável de unicidade, sem INSERT direto)
create table if not exists public.usuario_perfis (
  user_id             uuid primary key references auth.users (id) on delete cascade,
  nickname            text not null,
  nickname_normalized text not null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint chk_usuario_perfis_nickname_len
    check (char_length(nickname_normalized) between 3 and 24),
  constraint chk_usuario_perfis_nickname_fmt
    check (nickname_normalized ~ '^[a-z0-9][a-z0-9._-]{2,23}$')
);

create unique index if not exists uq_usuario_perfis_nickname_normalized
  on public.usuario_perfis (nickname_normalized);

drop trigger if exists trg_usuario_perfis_updated_at on public.usuario_perfis;
create trigger trg_usuario_perfis_updated_at
  before update on public.usuario_perfis
  for each row execute function public.handle_updated_at();

alter table public.usuario_perfis enable row level security;

drop policy if exists "usuario_perfis_select_own" on public.usuario_perfis;
drop policy if exists "usuario_perfis_insert_own" on public.usuario_perfis;

create policy "usuario_perfis_select_own" on public.usuario_perfis
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- 2. Hashes de Chaves de Recuperação com Máquina de Estados Atômica
create table if not exists public.usuario_recovery_keys (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  key_hash        text not null,
  recovery_status text not null default 'active',
  reserved_at     timestamptz default null,
  reserved_token  uuid default null,
  used_at         timestamptz default null,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until    timestamptz default null,
  last_attempt_at timestamptz default null,
  version         integer not null default 1 check (version >= 1),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint chk_usuario_recovery_keys_hash_fmt
    check (key_hash like 'pbkdf2_sha256$%'),
  constraint chk_usuario_recovery_keys_status
    check (recovery_status in ('active', 'reserved', 'consumed'))
);

drop trigger if exists trg_usuario_recovery_keys_updated_at on public.usuario_recovery_keys;
create trigger trg_usuario_recovery_keys_updated_at
  before update on public.usuario_recovery_keys
  for each row execute function public.handle_updated_at();

alter table public.usuario_recovery_keys enable row level security;

-- 3. Rate Limit Persistente e Atômico (Nickname + IP)
create table if not exists public.recovery_rate_limits (
  bucket_key      text primary key,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until    timestamptz default null,
  last_attempt_at timestamptz not null default now()
);

alter table public.recovery_rate_limits enable row level security;

-- 4. Privilégios restritos (menor privilégio)
revoke all on table
  public.usuario_perfis,
  public.usuario_recovery_keys,
  public.recovery_rate_limits
  from public, anon, authenticated;

-- Somente leitura própria em usuario_perfis (escrita exclusiva via RPC validada)
grant select on table public.usuario_perfis to authenticated;

-- 5. RPCs para usuário autenticado (SECURITY DEFINER + search_path fixo + validação JWT)
create or replace function public.register_my_recovery_key(
  p_nickname text,
  p_key_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_jwt_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_display text := trim(coalesce(p_nickname, ''));
  v_norm text := lower(trim(coalesce(p_nickname, '')));
  v_hash text := trim(coalesce(p_key_hash, ''));
  v_expected_email text;
  v_existing_status text;
begin
  if v_uid is null then
    raise exception 'Usuário não autenticado.' using errcode = '42501';
  end if;

  if v_norm !~ '^[a-z0-9][a-z0-9._-]{2,23}$' then
    raise exception 'Nickname inválido.' using errcode = '22023';
  end if;

  v_expected_email := 'u.' || v_norm || '@auth.kaiser-op.invalid';
  if v_jwt_email <> v_expected_email then
    raise exception 'Nickname incompatível com a identidade autenticada.' using errcode = '42501';
  end if;

  if v_hash not like 'pbkdf2_sha256$%' or char_length(v_hash) < 40 then
    raise exception 'Hash da chave de recuperação inválido.' using errcode = '22023';
  end if;

  -- Idempotente para reparo de cadastro parcial
  insert into public.usuario_perfis (user_id, nickname, nickname_normalized)
  values (v_uid, v_display, v_norm)
  on conflict (user_id) do nothing;

  select recovery_status into v_existing_status
  from public.usuario_recovery_keys
  where user_id = v_uid
  for update;

  if found and v_existing_status <> 'consumed' then
    raise exception 'Chave de recuperação já registrada para esta conta.' using errcode = '23505';
  end if;

  insert into public.usuario_recovery_keys (
    user_id, key_hash, recovery_status, reserved_at, reserved_token, used_at, failed_attempts, locked_until, version
  )
  values (v_uid, v_hash, 'active', null, null, null, 0, null, 1)
  on conflict (user_id) do update set
    key_hash = excluded.key_hash,
    recovery_status = 'active',
    reserved_at = null,
    reserved_token = null,
    used_at = null,
    failed_attempts = 0,
    locked_until = null,
    version = public.usuario_recovery_keys.version + 1;

  return jsonb_build_object(
    'ok', true,
    'nickname', v_display,
    'nickname_normalized', v_norm
  );
end;
$$;

create or replace function public.rotate_my_recovery_key(
  p_new_key_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_jwt_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_hash text := trim(coalesce(p_new_key_hash, ''));
  v_norm text;
begin
  if v_uid is null then
    raise exception 'Usuário não autenticado.' using errcode = '42501';
  end if;

  if v_hash not like 'pbkdf2_sha256$%' or char_length(v_hash) < 40 then
    raise exception 'Hash da chave de recuperação inválido.' using errcode = '22023';
  end if;

  if v_jwt_email like 'u.%@auth.kaiser-op.invalid' then
    v_norm := substring(v_jwt_email from '^u\.(.+)@auth\.kaiser-op\.invalid$');
    if v_norm ~ '^[a-z0-9][a-z0-9._-]{2,23}$' then
      insert into public.usuario_perfis (user_id, nickname, nickname_normalized)
      values (v_uid, v_norm, v_norm)
      on conflict (user_id) do nothing;
    end if;
  end if;

  insert into public.usuario_recovery_keys (
    user_id, key_hash, recovery_status, reserved_at, reserved_token, used_at, failed_attempts, locked_until, version
  )
  values (v_uid, v_hash, 'active', null, null, null, 0, null, 1)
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

create or replace function public.get_my_recovery_status()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_nick text;
  v_status text;
begin
  if v_uid is null then
    raise exception 'Usuário não autenticado.' using errcode = '42501';
  end if;

  select nickname into v_nick from public.usuario_perfis where user_id = v_uid;
  select recovery_status into v_status from public.usuario_recovery_keys where user_id = v_uid;

  return jsonb_build_object(
    'hasProfile', v_nick is not null,
    'nickname', v_nick,
    'hasActiveRecoveryKey', v_status = 'active',
    'recoveryStatus', coalesce(v_status, 'missing')
  );
end;
$$;

-- 6. RPCs administrativas atômicas (exclusivas para service_role na Edge Function)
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
    and (
      recovery_status = 'active'
      or (recovery_status = 'reserved' and reserved_at < now() - interval '2 minutes')
    )
  returning reserved_token into v_token;

  return v_token;
end;
$$;

create or replace function public.release_recovery_reservation(
  p_user_id uuid,
  p_reserved_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.usuario_recovery_keys
  set
    recovery_status = 'active',
    reserved_at = null,
    reserved_token = null,
    version = version + 1
  where user_id = p_user_id
    and reserved_token = p_reserved_token
    and recovery_status = 'reserved';

  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

create or replace function public.finalize_recovery_rotation(
  p_user_id uuid,
  p_reserved_token uuid,
  p_new_key_hash text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if p_new_key_hash not like 'pbkdf2_sha256$%' or char_length(p_new_key_hash) < 40 then
    raise exception 'Hash da nova chave inválido.' using errcode = '22023';
  end if;

  update public.usuario_recovery_keys
  set
    key_hash = p_new_key_hash,
    recovery_status = 'active',
    reserved_at = null,
    reserved_token = null,
    used_at = null,
    failed_attempts = 0,
    locked_until = null,
    last_attempt_at = now(),
    version = version + 1
  where user_id = p_user_id
    and reserved_token = p_reserved_token
    and recovery_status = 'reserved';

  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

create or replace function public.mark_recovery_consumed(
  p_user_id uuid,
  p_reserved_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.usuario_recovery_keys
  set
    recovery_status = 'consumed',
    used_at = now(),
    reserved_at = null,
    reserved_token = null,
    version = version + 1
  where user_id = p_user_id
    and reserved_token = p_reserved_token
    and recovery_status = 'reserved';

  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

create or replace function public.bump_recovery_rate_limit(
  p_bucket_key text,
  p_max_attempts integer default 5,
  p_lockout_seconds integer default 900
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempts integer;
  v_locked timestamptz;
begin
  -- Limpeza oportunista de buckets expirados há mais de 24h
  delete from public.recovery_rate_limits
  where last_attempt_at < now() - interval '24 hours';

  insert into public.recovery_rate_limits (bucket_key, failed_attempts, locked_until, last_attempt_at)
  values (
    p_bucket_key,
    1,
    case when 1 >= p_max_attempts then now() + make_interval(secs => p_lockout_seconds) else null end,
    now()
  )
  on conflict (bucket_key) do update set
    failed_attempts = case
      when public.recovery_rate_limits.locked_until is not null
        and public.recovery_rate_limits.locked_until <= now()
      then 1
      else public.recovery_rate_limits.failed_attempts + 1
    end,
    locked_until = case
      when (
        case
          when public.recovery_rate_limits.locked_until is not null
            and public.recovery_rate_limits.locked_until <= now()
          then 1
          else public.recovery_rate_limits.failed_attempts + 1
        end
      ) >= p_max_attempts
      then now() + make_interval(secs => p_lockout_seconds)
      else null
    end,
    last_attempt_at = now()
  returning failed_attempts, locked_until into v_attempts, v_locked;

  return jsonb_build_object(
    'failed_attempts', v_attempts,
    'locked_until', v_locked
  );
end;
$$;

-- Privilégios explícitos nas RPCs
revoke all on function
  public.register_my_recovery_key(text, text),
  public.rotate_my_recovery_key(text),
  public.get_my_recovery_status(),
  public.reserve_recovery_attempt(uuid, text),
  public.release_recovery_reservation(uuid, uuid),
  public.finalize_recovery_rotation(uuid, uuid, text),
  public.mark_recovery_consumed(uuid, uuid),
  public.bump_recovery_rate_limit(text, integer, integer)
  from public, anon, authenticated;

grant execute on function
  public.register_my_recovery_key(text, text),
  public.rotate_my_recovery_key(text),
  public.get_my_recovery_status()
  to authenticated;

grant execute on function
  public.reserve_recovery_attempt(uuid, text),
  public.release_recovery_reservation(uuid, uuid),
  public.finalize_recovery_rotation(uuid, uuid, text),
  public.mark_recovery_consumed(uuid, uuid),
  public.bump_recovery_rate_limit(text, integer, integer)
  to service_role;

commit;
