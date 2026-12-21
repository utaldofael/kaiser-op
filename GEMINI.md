# GEMINI.md — Guia de Desenvolvimento do `kaiser-op`

## Visão Geral
`kaiser-op` é uma aplicação web estática (HTML + CSS + JavaScript ESM) para criação e gerenciamento de fichas de RPG de **Ordem Paranormal v1.3**, preparada para hospedagem no **GitHub Pages** com persistência abstraída para integração futura com **Supabase**.

## Regras de Arquitetura
- **Zero build step obrigatório:** usar ES Modules nativos (`<script type="module">`) e hash routing (`#/agentes`, `#/agente/:id`) para compatibilidade direta com GitHub Pages.
- **Camada de Dados (`js/services/`):**
  - Toda leitura/escrita passa por `js/services/repository.js`.
  - O padrão local é `localAdapter.js` (`localStorage`), espelhando as tabelas definidas em `sql/schema.sql`.
  - O modo nuvem utiliza `supabaseAdapter.js` com **apenas** a `anon key` pública e **RLS** ativo no banco. **Nunca** commitar `service_role key`, senhas ou tokens privados.
  - Todo `.insert([...])` em lote no Supabase **deve** passar por `prepareBulkRows(tableName, rows)` para garantir chaves 100% homogêneas, whitelist estrita e preenchimento de defaults em colunas `NOT NULL` (evitando erro PostgreSQL `23502` por expansão de `NULL` no PostgREST).
  - Toda importação de JSON **deve** passar por `migrateAgenteBundle()` + `validateAndNormalizeBundle()` (`js/utils/sanitize.js`), e toda exportação deve omitir metadados privados (`user_id`, `share_token`, `version`, `source_local_id`).
- **Motor de Regras (`js/rules/ordem-v13.js`):**
  - Centralizar todas as fórmulas de Ordem Paranormal v1.3 em funções puras (PV, PE, SAN, PE/turno, Defesa, Bloqueio, Esquiva, 28 Perícias, DT de Rituais, Carga/Sobrecarga e Tabela de Patentes).

## Regras de Git & Qualidade
- **Nunca executar `git commit` ou `git push` automaticamente** sem autorização explícita do usuário.
- **Contrato de Schema & Regressão:** toda alteração em `sql/schema.sql`, `js/utils/sanitize.js`, `js/services/supabaseAdapter.js` ou `js/services/localAdapter.js` **deve**:
  1. Manter `TABLE_COLUMN_WHITELISTS`, `TABLE_COLUMN_DEFAULTS`, `TABLE_NULLABLE_COLUMNS` e os `DEFAULT` explícitos de colunas `NOT NULL` em `sql/schema.sql` 100% sincronizados;
  2. Passar integralmente em `node tests/schema-contract.test.mjs` antes de finalizar a tarefa.

## Identidade Visual (Regra 60 / 30 / 10)
Definida via CSS Variables em `css/tokens.css`:
- **60% Principal:** `#0A0A0A` (fundo) + superfícies `#141414` / `#1E1E1E`.
- **30% Secundária:** `#FFFFFF` (tipografia principal, ícones, números) + `#A3A3A3` (labels).
- **10% Acento:** `#C6F432` (CTAs, aba ativa, foco, perícias treinadas) — sempre usar texto `#0A0A0A` sobre elementos com fundo `#C6F432`.
- **Semânticas:** apenas para barras de status (`--color-pv`, `--color-san`, `--color-pe`) e alertas (`--color-danger`).
