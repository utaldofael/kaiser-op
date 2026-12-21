-- ============================================================================
-- Migration: 20261220_add_habilidades_elemento_trilha
-- Etapa B3.2 — Compatibilidade de public.agente_habilidades (elemento e trilha)
--
-- Objetivo:
-- - Adicionar as colunas `elemento` e `trilha` em `public.agente_habilidades`
--   para preservar integralmente os metadados de Poderes Paranormais e Trilhas
--   já utilizados pela interface (`js/tabs/habilidades.js`).
--
-- Segurança e compatibilidade:
-- - Operação aditiva e idempotente (`ADD COLUMN IF NOT EXISTS`).
-- - No PostgreSQL 11+, `ADD COLUMN ... TEXT NOT NULL DEFAULT ''` é operação de
--   metadados (sem reescrita física da tabela), preservando todos os registros
--   existentes com valor padrão `''`.
-- - Não altera outras tabelas, constraints, índices, triggers, privilégios ou
--   políticas RLS existentes.
-- ============================================================================

begin;

alter table public.agente_habilidades
  add column if not exists elemento text not null default '',
  add column if not exists trilha text not null default '';

commit;
