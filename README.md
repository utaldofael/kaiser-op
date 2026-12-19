# kaiser-op

Aplicação web estática para criação e gerenciamento de fichas de **Ordem Paranormal RPG (v1.3)** com cálculos automáticos.

## Stack
- **Front-end:** HTML5, CSS3 (CSS Variables 60/30/10) e JavaScript (ES Modules nativos)
- **Hospedagem:** GitHub Pages
- **Persistência:** `localStorage` (temporário via `localAdapter`) pronto para integração com **Supabase** (`supabaseAdapter` + `sql/schema.sql`)

## Como rodar localmente
Como o projeto usa ES Modules (`type="module"`), abra com qualquer servidor HTTP estático na raiz do repositório:

```bash
# Opção 1 (Python)
python -m http.server 8080

# Opção 2 (Node)
npx serve .
```

Acesse `http://localhost:8080`.

## Integração com Supabase
1. Execute [`sql/schema.sql`](./sql/schema.sql) no SQL Editor do projeto Supabase.
2. Inicialize o cliente `@supabase/supabase-js` usando apenas a chave pública (`anon key`) com RLS habilitado.
3. Plugue o adaptador em `js/services/repository.js` via `setRepositoryAdapter(createSupabaseAdapter(client))`.
