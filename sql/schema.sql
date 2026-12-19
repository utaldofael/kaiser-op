-- ============================================================================
-- kaiser-op — Schema de Referência para Supabase (PostgreSQL + RLS)
-- Ordem Paranormal RPG v1.3
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. AGENTES (Ficha Principal + Aba Descrição)
create table if not exists public.agentes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  nome text not null,
  jogador text default '',
  origem text default '',
  classe text not null check (classe in ('Combatente', 'Especialista', 'Ocultista', 'Mundano')),
  trilha text default '',
  nex int not null default 5 check (nex >= 0 and nex <= 99),
  atributos jsonb not null default '{"agi":1,"for":1,"int":1,"pre":1,"vig":1}'::jsonb,
  deslocamento_m numeric not null default 9,
  pv_atual int not null default 20,
  pv_max_extra int not null default 0,
  san_atual int not null default 12,
  san_max_extra int not null default 0,
  pe_atual int not null default 2,
  pe_max_extra int not null default 0,
  defesa_equip int not null default 0,
  defesa_outros int not null default 0,
  protecao_texto text default '',
  resistencias text default '',
  proficiencias text default '',
  pontos_prestigio int not null default 0,
  pericias jsonb not null default '{}'::jsonb,
  descricao jsonb not null default '{"anotacoes":"","aparencia":"","personalidade":"","historico":"","objetivo":""}'::jsonb,
  portrait_url text default '',
  share_token uuid unique default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. AGENTE_ATAQUES (Aba Combate)
create table if not exists public.agente_ataques (
  id uuid primary key default gen_random_uuid(),
  agente_id uuid not null references public.agentes(id) on delete cascade,
  nome text not null,
  dano text default '1d4',
  critico_margem int default 20,
  critico_multiplicador int default 2,
  ataque_bonus int default 0,
  tipo_dano text default '',
  alcance text default '-',
  pericia text default 'luta',
  atributo_dano text default 'for',
  dano_extra jsonb default '[]'::jsonb,
  descricao text default '',
  imagem_url text default ''
);

-- 3. AGENTE_HABILIDADES (Aba Habilidades)
create table if not exists public.agente_habilidades (
  id uuid primary key default gen_random_uuid(),
  agente_id uuid not null references public.agentes(id) on delete cascade,
  nome text not null,
  fonte text not null default 'custom' check (fonte in ('oficial', 'custom')),
  categoria text default 'Geral',
  descricao text default '',
  imagem_url text default ''
);

-- 4. AGENTE_RITUAIS (Aba Rituais)
create table if not exists public.agente_rituais (
  id uuid primary key default gen_random_uuid(),
  agente_id uuid not null references public.agentes(id) on delete cascade,
  nome text not null,
  elemento text not null default 'Conhecimento',
  circulo int not null default 1 check (circulo between 1 and 4),
  execucao text default 'Padrão',
  alcance text default 'Curto',
  area text default '',
  alvo text default '',
  duracao text default 'Instantânea',
  efeito text default '',
  resistencia text default '',
  dados_base text default '',
  dados_discente text default '',
  dados_verdadeiro text default '',
  descricao text default '',
  imagem_url text default ''
);

-- 5. AGENTE_ITENS (Aba Inventário)
create table if not exists public.agente_itens (
  id uuid primary key default gen_random_uuid(),
  agente_id uuid not null references public.agentes(id) on delete cascade,
  nome text not null,
  tipo text not null default 'geral' check (tipo in ('arma', 'municao', 'protecao', 'geral', 'amaldicoado')),
  subtipo text default '',
  categoria int not null default 0 check (categoria between 0 and 4),
  espacos numeric not null default 1,
  equipado boolean not null default false,
  detalhes jsonb not null default '{}'::jsonb,
  descricao text default ''
);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
alter table public.agentes enable row level security;
alter table public.agente_ataques enable row level security;
alter table public.agente_habilidades enable row level security;
alter table public.agente_rituais enable row level security;
alter table public.agente_itens enable row level security;

create policy "agentes_owner_all"
  on public.agentes for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "ataques_owner_all"
  on public.agente_ataques for all
  using (exists (select 1 from public.agentes a where a.id = agente_id and a.user_id = auth.uid()))
  with check (exists (select 1 from public.agentes a where a.id = agente_id and a.user_id = auth.uid()));

create policy "habilidades_owner_all"
  on public.agente_habilidades for all
  using (exists (select 1 from public.agentes a where a.id = agente_id and a.user_id = auth.uid()))
  with check (exists (select 1 from public.agentes a where a.id = agente_id and a.user_id = auth.uid()));

create policy "rituais_owner_all"
  on public.agente_rituais for all
  using (exists (select 1 from public.agentes a where a.id = agente_id and a.user_id = auth.uid()))
  with check (exists (select 1 from public.agentes a where a.id = agente_id and a.user_id = auth.uid()));

create policy "itens_owner_all"
  on public.agente_itens for all
  using (exists (select 1 from public.agentes a where a.id = agente_id and a.user_id = auth.uid()))
  with check (exists (select 1 from public.agentes a where a.id = agente_id and a.user_id = auth.uid()));
