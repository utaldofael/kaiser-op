-- ============================================================================
-- Migration: 20261220_add_source_local_id_migration_keys
-- Etapa B3.3 — Chaves de idempotência para migração Local -> Nuvem
--
-- Objetivo:
-- - Adicionar `source_local_id text default null` em `public.agentes` e
--   `public.usuario_itens_custom`.
-- - Criar índices únicos parciais compostos `(user_id, source_local_id)`
--   ignorando valores nulos para impedir duplicações por usuário durante
--   migrações repetidas ou respostas HTTP perdidas.
--
-- Segurança e compatibilidade:
-- - Operação aditiva, transacional e idempotente (`IF NOT EXISTS`).
-- - Não altera registros existentes (ficam com `source_local_id = null`).
-- - Não altera políticas RLS, privilégios, triggers, FKs ou outras tabelas.
-- - Nota: ao executar no ambiente remoto, conferir `information_schema.columns`
--   e `pg_indexes` para confirmar tipo `text` nullable e índices únicos ativos.
-- ============================================================================

begin;

alter table public.agentes
  add column if not exists source_local_id text default null;

alter table public.usuario_itens_custom
  add column if not exists source_local_id text default null;

create unique index if not exists uq_agentes_user_source_local_id
  on public.agentes (user_id, source_local_id)
  where source_local_id is not null;

create unique index if not exists uq_usuario_itens_custom_user_source_local_id
  on public.usuario_itens_custom (user_id, source_local_id)
  where source_local_id is not null;

commit;
