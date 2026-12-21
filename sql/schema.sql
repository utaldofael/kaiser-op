-- ============================================================================
-- kaiser-op — Schema Oficial para Supabase (PostgreSQL 17 + RLS)
-- Ordem Paranormal RPG v1.3
-- Projeto Supabase: kaiser-op (ref: twsbpsqnvssqpxhfkfqi)
--
-- Características:
-- - 6 tabelas relacionais espelhando integralmente o modelo atual da aplicação.
-- - Integridade referencial intra-agente via chaves estrangeiras compostas
--   (PostgreSQL 15+ ON DELETE SET NULL (coluna)) para source_item_id e selected_ammo_id.
-- - Índices em todas as chaves estrangeiras (incluindo índices compostos para
--   as FKs compostas intra-agente) e ordenações principais.
-- - Privilégios explícitos: acesso revogado de PUBLIC/anon e restrito a authenticated.
-- - Row Level Security (RLS) explícito por operação (SELECT/INSERT/UPDATE/DELETE)
--   com `to authenticated` e `(select auth.uid())` para initPlan cacheado.
-- - Colunas de imagem (`portrait_url`, `imagem_url`) mantidas como `text` sem limite
--   arbitrário no banco nesta etapa; a validação de formato ocorre na camada de aplicação.
-- - Script idempotente para banco limpo.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ============================================================================
-- FUNÇÕES AUXILIARES DE TIMESTAMP E CONTADOR DE VERSÃO
-- Nota: `version` atua apenas como contador automático incrementado a cada UPDATE;
-- não implementa sozinho controle de concorrência otimista (que exige comparação
-- condicional `where version = <esperado>` na camada de aplicação).
-- ============================================================================

create or replace function public.handle_agentes_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.version := old.version + 1;
  return new;
end;
$$;

create or replace function public.handle_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ============================================================================
-- 1. AGENTES (Ficha Principal + Aba Descrição)
-- ============================================================================

create table if not exists public.agentes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  nome text not null default 'Novo Agente' check (char_length(trim(nome)) > 0),
  jogador text not null default '',
  origem text not null default '',
  classe text not null default 'Combatente' check (classe in ('Combatente', 'Especialista', 'Ocultista', 'Mundano')),
  trilha text not null default '',
  nex int not null default 5 check (nex between 0 and 99),
  atributos jsonb not null default '{"agi":1,"for":1,"int":1,"pre":1,"vig":1}'::jsonb
    check (jsonb_typeof(atributos) = 'object'),
  deslocamento_m numeric not null default 9 check (deslocamento_m >= 0),
  pv_atual int not null default 20 check (pv_atual >= 0),
  pv_max_extra int not null default 0,
  san_atual int not null default 12 check (san_atual >= 0),
  san_max_extra int not null default 0,
  pe_atual int not null default 2 check (pe_atual >= 0),
  pe_max_extra int not null default 0,
  defesa_equip int not null default 0,
  defesa_outros int not null default 0,
  protecao_texto text not null default '',
  resistencias text not null default '',
  proficiencias text not null default '',
  pontos_prestigio int not null default 0 check (pontos_prestigio >= 0),
  limites_itens_manual jsonb default null
    check (
      limites_itens_manual is null
      or (jsonb_typeof(limites_itens_manual) = 'array' and jsonb_array_length(limites_itens_manual) = 4)
    ),
  limite_credito_manual text default null,
  carga_max_manual int default null
    check (carga_max_manual is null or carga_max_manual >= 0),
  pericias jsonb not null default '{}'::jsonb
    check (jsonb_typeof(pericias) = 'object'),
  descricao jsonb not null default '{"anotacoes":"","aparencia":"","personalidade":"","historico":"","objetivo":""}'::jsonb
    check (jsonb_typeof(descricao) = 'object'),
  portrait_url text not null default '',
  source_local_id text default null,
  share_token uuid unique default gen_random_uuid(),
  -- Contador automático de atualizações (não garante concorrência otimista sozinho)
  version int not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_agentes_updated_at on public.agentes;
create trigger trg_agentes_updated_at
  before update on public.agentes
  for each row
  execute function public.handle_agentes_updated_at();

-- ============================================================================
-- 2. AGENTE_ITENS (Aba Inventário)
-- Criada antes de agente_ataques para sustentar FKs compostas intra-agente.
-- ============================================================================

create table if not exists public.agente_itens (
  id uuid primary key default gen_random_uuid(),
  agente_id uuid not null references public.agentes(id) on delete cascade,
  nome text not null default 'Item' check (char_length(trim(nome)) > 0),
  tipo text not null default 'geral'
    check (tipo in ('arma', 'municao', 'protecao', 'geral', 'amaldicoado')),
  subtipo text not null default '',
  categoria int not null default 0 check (categoria between 0 and 4),
  espacos numeric not null default 1 check (espacos >= 0),
  equipado boolean not null default false,
  melhorias jsonb not null default '[]'::jsonb
    check (jsonb_typeof(melhorias) = 'array'),
  detalhes jsonb not null default '{}'::jsonb
    check (jsonb_typeof(detalhes) = 'object'),
  descricao text not null default '',
  imagem_url text not null default '',
  created_at timestamptz not null default now(),
  constraint uq_agente_itens_id_agente unique (id, agente_id)
);

-- ============================================================================
-- 3. AGENTE_ATAQUES (Aba Combate)
-- FKs compostas (source_item_id, agente_id) e (selected_ammo_id, agente_id)
-- garantem no banco que um ataque só referencie itens do MESMO agente.
-- Ao excluir o item, ON DELETE SET NULL (coluna) limpa apenas a referência
-- preservando agente_id NOT NULL (suportado nativamente no PostgreSQL 15+).
-- ============================================================================

create table if not exists public.agente_ataques (
  id uuid primary key default gen_random_uuid(),
  agente_id uuid not null references public.agentes(id) on delete cascade,
  nome text not null default 'Ataque' check (char_length(trim(nome)) > 0),
  dano text not null default '1d4',
  critico_margem int not null default 20 check (critico_margem between 1 and 20),
  critico_multiplicador int not null default 2 check (critico_multiplicador between 2 and 10),
  ataque_bonus int not null default 0,
  tipo_dano text not null default '',
  alcance text not null default '-',
  pericia text not null default 'luta',
  atributo_dano text not null default 'for',
  municao text not null default '',
  dano_extra jsonb not null default '[]'::jsonb
    check (jsonb_typeof(dano_extra) = 'array'),
  melhorias jsonb not null default '[]'::jsonb
    check (jsonb_typeof(melhorias) = 'array'),
  source_item_id uuid default null,
  selected_ammo_id uuid default null,
  descricao text not null default '',
  imagem_url text not null default '',
  created_at timestamptz not null default now(),
  constraint fk_agente_ataques_source_item
    foreign key (source_item_id, agente_id)
    references public.agente_itens(id, agente_id)
    on delete set null (source_item_id),
  constraint fk_agente_ataques_selected_ammo
    foreign key (selected_ammo_id, agente_id)
    references public.agente_itens(id, agente_id)
    on delete set null (selected_ammo_id)
);

-- ============================================================================
-- 4. AGENTE_HABILIDADES (Aba Habilidades)
-- ============================================================================

create table if not exists public.agente_habilidades (
  id uuid primary key default gen_random_uuid(),
  agente_id uuid not null references public.agentes(id) on delete cascade,
  nome text not null default 'Habilidade' check (char_length(trim(nome)) > 0),
  fonte text not null default 'custom' check (fonte in ('oficial', 'custom')),
  categoria text not null default 'Geral',
  elemento text not null default '',
  trilha text not null default '',
  afinidade boolean not null default false,
  descricao text not null default '',
  imagem_url text not null default '',
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 5. AGENTE_RITUAIS (Aba Rituais)
-- ============================================================================

create table if not exists public.agente_rituais (
  id uuid primary key default gen_random_uuid(),
  agente_id uuid not null references public.agentes(id) on delete cascade,
  nome text not null default 'Ritual' check (char_length(trim(nome)) > 0),
  elemento text not null default 'Conhecimento',
  circulo int not null default 1 check (circulo between 1 and 4),
  execucao text not null default 'Padrão',
  alcance text not null default 'Curto',
  area text not null default '',
  alvo text not null default '',
  duracao text not null default 'Instantânea',
  efeito text not null default '',
  resistencia text not null default '',
  dados_base text not null default '',
  dados_discente text not null default '',
  dados_verdadeiro text not null default '',
  descricao text not null default '',
  imagem_url text not null default '',
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 6. USUARIO_ITENS_CUSTOM (Biblioteca Pessoal — "Meus Itens")
-- ============================================================================

create table if not exists public.usuario_itens_custom (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  nome text not null default 'Item Customizado' check (char_length(trim(nome)) > 0),
  tipo text not null default 'geral'
    check (tipo in ('arma', 'municao', 'protecao', 'geral', 'amaldicoado')),
  subtipo text not null default '',
  categoria int not null default 0 check (categoria between 0 and 4),
  espacos numeric not null default 1 check (espacos >= 0),
  melhorias jsonb not null default '[]'::jsonb
    check (jsonb_typeof(melhorias) = 'array'),
  detalhes jsonb not null default '{}'::jsonb
    check (jsonb_typeof(detalhes) = 'object'),
  descricao text not null default '',
  imagem_url text not null default '',
  source_local_id text default null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_usuario_itens_custom_updated_at on public.usuario_itens_custom;
create trigger trg_usuario_itens_custom_updated_at
  before update on public.usuario_itens_custom
  for each row
  execute function public.handle_updated_at();

-- ============================================================================
-- ÍNDICES (Performance de Consultas e RLS)
-- ============================================================================

create index if not exists idx_agentes_user_updated
  on public.agentes (user_id, updated_at desc);

create unique index if not exists uq_agentes_user_source_local_id
  on public.agentes (user_id, source_local_id)
  where source_local_id is not null;

create index if not exists idx_agente_itens_agente_id
  on public.agente_itens (agente_id);

create index if not exists idx_agente_ataques_agente_id
  on public.agente_ataques (agente_id);

-- Índices compostos alinhados às FKs compostas (source_item_id, agente_id) e
-- (selected_ammo_id, agente_id) para otimizar buscas e ON DELETE SET NULL
drop index if exists public.idx_agente_ataques_source_item_id;
create index if not exists idx_agente_ataques_source_item_agente
  on public.agente_ataques (source_item_id, agente_id)
  where source_item_id is not null;

drop index if exists public.idx_agente_ataques_selected_ammo_id;
create index if not exists idx_agente_ataques_selected_ammo_agente
  on public.agente_ataques (selected_ammo_id, agente_id)
  where selected_ammo_id is not null;

create index if not exists idx_agente_habilidades_agente_id
  on public.agente_habilidades (agente_id);

create index if not exists idx_agente_rituais_agente_id
  on public.agente_rituais (agente_id);

create index if not exists idx_usuario_itens_custom_user_created
  on public.usuario_itens_custom (user_id, created_at desc);

create unique index if not exists uq_usuario_itens_custom_user_source_local_id
  on public.usuario_itens_custom (user_id, source_local_id)
  where source_local_id is not null;

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) — ISOLAMENTO ESTRITO POR USUÁRIO AUTENTICADO
-- ============================================================================

alter table public.agentes enable row level security;
alter table public.agente_itens enable row level security;
alter table public.agente_ataques enable row level security;
alter table public.agente_habilidades enable row level security;
alter table public.agente_rituais enable row level security;
alter table public.usuario_itens_custom enable row level security;

-- 1. Políticas de public.agentes
drop policy if exists "agentes_owner_all" on public.agentes;
drop policy if exists "agentes_select_own" on public.agentes;
drop policy if exists "agentes_insert_own" on public.agentes;
drop policy if exists "agentes_update_own" on public.agentes;
drop policy if exists "agentes_delete_own" on public.agentes;

create policy "agentes_select_own"
  on public.agentes for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "agentes_insert_own"
  on public.agentes for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "agentes_update_own"
  on public.agentes for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "agentes_delete_own"
  on public.agentes for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 2. Políticas de public.agente_itens
drop policy if exists "itens_owner_all" on public.agente_itens;
drop policy if exists "agente_itens_select_own" on public.agente_itens;
drop policy if exists "agente_itens_insert_own" on public.agente_itens;
drop policy if exists "agente_itens_update_own" on public.agente_itens;
drop policy if exists "agente_itens_delete_own" on public.agente_itens;

create policy "agente_itens_select_own"
  on public.agente_itens for select
  to authenticated
  using (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  );

create policy "agente_itens_insert_own"
  on public.agente_itens for insert
  to authenticated
  with check (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  );

create policy "agente_itens_update_own"
  on public.agente_itens for update
  to authenticated
  using (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  );

create policy "agente_itens_delete_own"
  on public.agente_itens for delete
  to authenticated
  using (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  );

-- 3. Políticas de public.agente_ataques
drop policy if exists "ataques_owner_all" on public.agente_ataques;
drop policy if exists "agente_ataques_select_own" on public.agente_ataques;
drop policy if exists "agente_ataques_insert_own" on public.agente_ataques;
drop policy if exists "agente_ataques_update_own" on public.agente_ataques;
drop policy if exists "agente_ataques_delete_own" on public.agente_ataques;

create policy "agente_ataques_select_own"
  on public.agente_ataques for select
  to authenticated
  using (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  );

create policy "agente_ataques_insert_own"
  on public.agente_ataques for insert
  to authenticated
  with check (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  );

create policy "agente_ataques_update_own"
  on public.agente_ataques for update
  to authenticated
  using (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  );

create policy "agente_ataques_delete_own"
  on public.agente_ataques for delete
  to authenticated
  using (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  );

-- 4. Políticas de public.agente_habilidades
drop policy if exists "habilidades_owner_all" on public.agente_habilidades;
drop policy if exists "agente_habilidades_select_own" on public.agente_habilidades;
drop policy if exists "agente_habilidades_insert_own" on public.agente_habilidades;
drop policy if exists "agente_habilidades_update_own" on public.agente_habilidades;
drop policy if exists "agente_habilidades_delete_own" on public.agente_habilidades;

create policy "agente_habilidades_select_own"
  on public.agente_habilidades for select
  to authenticated
  using (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  );

create policy "agente_habilidades_insert_own"
  on public.agente_habilidades for insert
  to authenticated
  with check (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  );

create policy "agente_habilidades_update_own"
  on public.agente_habilidades for update
  to authenticated
  using (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  );

create policy "agente_habilidades_delete_own"
  on public.agente_habilidades for delete
  to authenticated
  using (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  );

-- 5. Políticas de public.agente_rituais
drop policy if exists "rituais_owner_all" on public.agente_rituais;
drop policy if exists "agente_rituais_select_own" on public.agente_rituais;
drop policy if exists "agente_rituais_insert_own" on public.agente_rituais;
drop policy if exists "agente_rituais_update_own" on public.agente_rituais;
drop policy if exists "agente_rituais_delete_own" on public.agente_rituais;

create policy "agente_rituais_select_own"
  on public.agente_rituais for select
  to authenticated
  using (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  );

create policy "agente_rituais_insert_own"
  on public.agente_rituais for insert
  to authenticated
  with check (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  );

create policy "agente_rituais_update_own"
  on public.agente_rituais for update
  to authenticated
  using (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  );

create policy "agente_rituais_delete_own"
  on public.agente_rituais for delete
  to authenticated
  using (
    exists (
      select 1 from public.agentes a
      where a.id = agente_id and a.user_id = (select auth.uid())
    )
  );

-- 6. Políticas de public.usuario_itens_custom
drop policy if exists "usuario_itens_custom_select_own" on public.usuario_itens_custom;
drop policy if exists "usuario_itens_custom_insert_own" on public.usuario_itens_custom;
drop policy if exists "usuario_itens_custom_update_own" on public.usuario_itens_custom;
drop policy if exists "usuario_itens_custom_delete_own" on public.usuario_itens_custom;

create policy "usuario_itens_custom_select_own"
  on public.usuario_itens_custom for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "usuario_itens_custom_insert_own"
  on public.usuario_itens_custom for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "usuario_itens_custom_update_own"
  on public.usuario_itens_custom for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "usuario_itens_custom_delete_own"
  on public.usuario_itens_custom for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ============================================================================
-- PRIVILÉGIOS EXPLÍCITOS (DEFESA EM PROFUNDIDADE)
-- Revoga acesso de PUBLIC e anon; concede apenas CRUD mínimo a authenticated.
-- Em PostgreSQL, a permissão EXECUTE em funções de trigger é verificada na
-- criação do trigger (owner), não exigida novamente do usuário que provoca sua
-- execução via DML; portanto revogamos EXECUTE de PUBLIC, anon e authenticated.
-- ============================================================================

revoke all on table
  public.agentes,
  public.agente_itens,
  public.agente_ataques,
  public.agente_habilidades,
  public.agente_rituais,
  public.usuario_itens_custom
from public, anon, authenticated;

grant select, insert, update, delete on table
  public.agentes,
  public.agente_itens,
  public.agente_ataques,
  public.agente_habilidades,
  public.agente_rituais,
  public.usuario_itens_custom
to authenticated;

revoke all on function public.handle_agentes_updated_at() from public, anon, authenticated;
revoke all on function public.handle_updated_at() from public, anon, authenticated;

-- ============================================================================
-- AUTENTICAÇÃO POR NICKNAME E RECUPERAÇÃO SEGURA DE SENHA (B4.3-A / B4.3-A.2)
-- Paridade integral com `sql/migrations/20261220_add_nickname_auth_and_recovery.sql`.
-- ============================================================================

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

create table if not exists public.recovery_rate_limits (
  bucket_key      text primary key,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until    timestamptz default null,
  last_attempt_at timestamptz not null default now()
);

alter table public.recovery_rate_limits enable row level security;

create index if not exists idx_recovery_rate_limits_last_attempt_at
  on public.recovery_rate_limits (last_attempt_at);

revoke all on table
  public.usuario_perfis,
  public.usuario_recovery_keys,
  public.recovery_rate_limits
  from public, anon, authenticated;

grant select on table public.usuario_perfis to authenticated;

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

revoke all on function
  public.register_my_recovery_key(text, text),
  public.rotate_my_recovery_key(text),
  public.get_my_recovery_status(),
  public.reserve_recovery_attempt(uuid, text),
  public.release_recovery_reservation(uuid, uuid),
  public.finalize_recovery_rotation(uuid, uuid, text),
  public.mark_recovery_consumed(uuid, uuid),
  public.bump_recovery_rate_limit(text, integer, integer),
  public.rotate_recovery_key_admin(uuid, text, text)
  from public, anon, authenticated;

grant execute on function
  public.register_my_recovery_key(text, text),
  public.get_my_recovery_status()
  to authenticated;

grant execute on function
  public.reserve_recovery_attempt(uuid, text),
  public.release_recovery_reservation(uuid, uuid),
  public.finalize_recovery_rotation(uuid, uuid, text),
  public.mark_recovery_consumed(uuid, uuid),
  public.bump_recovery_rate_limit(text, integer, integer),
  public.rotate_recovery_key_admin(uuid, text, text)
  to service_role;
