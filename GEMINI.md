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

## Referência Normativa de Regras (Ordem Paranormal RPG v1.3)
- **Documento oficial de referência:** `ordem-paranormal-rpg-v1-3-lyfxjj (1).pdf` (na raiz do repositório) — *Ordem Paranormal RPG — Livro de Regras*, **3ª Edição (Dezembro de 2024) | v1.3**, ISBN `978-65-88634-13-4`, Jambô Editora (332 páginas no PDF; 320 páginas de miolo; conversão: `página_PDF = página_livro + 10`).
- **Índice de consulta e guia operacional:** [`docs/regras-ordem-v13-indice.md`](docs/regras-ordem-v13-indice.md).
- **Regra fundamental:** o Kaiser-OP deve respeitar estritamente a fidelidade às regras oficiais de **Ordem Paranormal RPG v1.3**. Toda funcionalidade, cálculo, validação ou dado de jogo deve ser fundamentado no livro de referência. Não misturar regras de outras versões ou suplementos sem autorização explícita.
- **Hierarquia obrigatória de fontes:**
  1. Livro de regras oficial v1.3 (`ordem-paranormal-rpg-v1-3-lyfxjj (1).pdf`).
  2. Erratas e atualizações oficiais compatíveis com a versão 1.3, quando existentes e verificáveis (incluindo os registros de atualizações nas páginas 8–9 do PDF).
  3. Documentação complementar oficial.
  4. Documentação interna do Kaiser-OP (`GEMINI.md`, `README.md`, `docs/`).
  5. Implementações atuais do código.
  - *Importante:* o código já implementado **não** é automaticamente correto; se contradisser o livro v1.3, registrar a divergência explicitamente antes de qualquer alteração.
- **Consulta obrigatória antes de implementar ou modificar qualquer mecânica:**
  1. Consultar o livro de referência (usando `docs/regras-ordem-v13-indice.md` para localizar páginas e o procedimento de renderização descrito nele).
  2. Identificar o capítulo, seção e página do livro relevantes.
  3. Compreender a regra completa, incluindo exceções, custos, limites e condições.
  4. Verificar interações com outras regras do sistema.
  5. Comparar a regra oficial com a implementação atual.
  6. Só então propor ou executar a implementação autorizada.
- **Proibição de invenção:** nunca inventar fórmulas, valores, custos, limites, pré-requisitos, efeitos, bônus, penalidades, exceções, regras de progressão, combate ou criação/evolução de personagens. Se uma informação não puder ser confirmada no livro, sinalizar explicitamente e nunca apresentar interpretação própria como regra oficial.
- **Tratamento de ambiguidades:** quando uma regra for ambígua, (1) apresentar o contexto relevante sem copiar extensos trechos protegidos, (2) informar página e seção, (3) explicar a ambiguidade, (4) nunca escolher uma interpretação silenciosamente e (5) solicitar decisão do usuário antes de implementar quando afetar o comportamento do sistema.
- **Escopo de aplicação:** aplicável a todas as áreas mecânicas do Kaiser-OP — criação de personagens, atributos, perícias, classes e trilhas, NEX e progressão, inventário, equipamentos, armas, melhorias/maldições, combate, defesa, resistências, condições, habilidades, poderes, rituais, sanidade, morte e sobrevivência, cálculos e rolagens, e qualquer outra mecânica prevista no livro.
- **Preservação e direitos autorais:** manter o PDF original inalterado no local atual; nunca incorporar o livro ao bundle público, nunca commitar o PDF no repositório público e não transcrever extensos trechos protegidos em arquivos auxiliares.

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
