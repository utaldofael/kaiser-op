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
  nome text not null check (char_length(trim(nome)) > 0),
  jogador text not null default '',
  origem text not null default '',
  classe text not null check (classe in ('Combatente', 'Especialista', 'Ocultista', 'Mundano')),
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
  nome text not null check (char_length(trim(nome)) > 0),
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
  nome text not null check (char_length(trim(nome)) > 0),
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
  nome text not null check (char_length(trim(nome)) > 0),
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
  nome text not null check (char_length(trim(nome)) > 0),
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
  nome text not null check (char_length(trim(nome)) > 0),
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
