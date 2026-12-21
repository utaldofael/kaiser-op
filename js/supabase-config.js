/**
 * Configuração pública do projeto Supabase (kaiser-op).
 *
 * Contém EXCLUSIVAMENTE a URL pública e a chave publishable (nunca service_role/secret).
 * A segurança de acesso aos dados é garantida por PostgreSQL RLS + 24 políticas ativas.
 * Se este arquivo não estiver presente ou o ambiente estiver offline, a aplicação
 * opera normalmente no modo LocalAdapter.
 */
window.__KAISER_OP_SUPABASE_CONFIG__ = window.__KAISER_OP_SUPABASE_CONFIG__ || Object.freeze({
  url: 'https://twsbpsqnvssqpxhfkfqi.supabase.co',
  publishableKey: 'sb_publishable_ntq57LR5OmbSIWOP_qgdzw_EAgHx9gg',
});
