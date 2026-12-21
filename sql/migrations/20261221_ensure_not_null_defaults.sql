-- ============================================================================
-- Migration: 20261221_ensure_not_null_defaults
-- Garante DEFAULT explícito em todas as colunas NOT NULL de domínio
-- (exceto PKs/FKs obrigatórias) no banco de produção já existente.
--
-- Segurança e compatibilidade:
-- - Operação puramente de metadados (`SET DEFAULT`), 100% idempotente.
-- - Não reescreve tabelas, não altera dados existentes, constraints ou RLS.
-- ============================================================================

begin;

alter table public.agentes
  alter column nome set default 'Novo Agente',
  alter column classe set default 'Combatente';

alter table public.agente_itens
  alter column nome set default 'Item';

alter table public.agente_ataques
  alter column nome set default 'Ataque';

alter table public.agente_habilidades
  alter column nome set default 'Habilidade',
  alter column elemento set default '',
  alter column trilha set default '';

alter table public.agente_rituais
  alter column nome set default 'Ritual';

alter table public.usuario_itens_custom
  alter column nome set default 'Item Customizado';

commit;
