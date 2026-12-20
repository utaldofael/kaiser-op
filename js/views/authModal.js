/**
 * Modal de Conta (Login, Cadastro, Sessão Autenticada e Migração Opt-in) — kaiser-op
 */

import {
  getCurrentUser,
  signInWithPassword,
  signOut,
  signUp,
} from '../services/authService.js';
import { localAdapter } from '../services/localAdapter.js';
import {
  inspectLocalDataForMigration,
  migrateLocalToSupabase,
  reconcileRemoteAgente,
} from '../services/migrationService.js';
import { getStorageMode } from '../services/repository.js';
import { createSupabaseAdapter } from '../services/supabaseAdapter.js';
import { getSupabaseClient, isSupabaseConfigured } from '../services/supabaseClient.js';
import { runWithButtonLock } from '../utils/asyncLock.js';
import { showNoticeToast } from '../utils/image.js';
import { closeModal, escapeHtml, openModal, showErrorToast } from '../utils/modal.js';

function describeTransitionFailure(res) {
  if (res?.reason === 'flush_failed') {
    return 'Salve ou resolva as alterações pendentes antes de trocar de conta.';
  }
  if (res?.reason === 'client_unavailable') {
    return 'Serviço de nuvem indisponível no momento. Tente novamente.';
  }
  if (res?.reason === 'stale') {
    return 'A sessão foi alterada simultaneamente. Tente novamente.';
  }
  return 'Não foi possível concluir a troca de modo de armazenamento.';
}

export function openAccountModal({ authController = null, onAfterMigration = null } = {}) {
  const user = getCurrentUser();
  const mode = getStorageMode();

  if (user && mode === 'supabase') {
    openAuthenticatedAccountModal({ user, authController, onAfterMigration });
    return;
  }

  if (!isSupabaseConfigured()) {
    openModal({
      title: 'Conta e Sincronização em Nuvem',
      bodyHtml: `
        <div class="empty-state" style="padding:20px">
          <strong>Modo Local ativo</strong>
          <p style="margin-top:8px; color:var(--color-text-muted)">
            O serviço de nuvem (Supabase) ainda não está configurado neste ambiente.
            Suas fichas continuam sendo salvas normalmente no armazenamento local deste navegador.
          </p>
        </div>
      `,
      footerHtml: `<button type="button" class="btn btn-primary" data-close-modal>Entendi</button>`,
    });
    return;
  }

  let activeTab = 'login';

  openModal({
    title: 'Conta Kaiser-OP (Nuvem)',
    bodyHtml: `
      <div class="catalog-segmented" role="tablist" aria-label="Acesso à conta" style="margin-bottom:14px">
        <button type="button" role="tab" aria-selected="true" class="catalog-seg-btn active" data-auth-tab="login">Entrar</button>
        <button type="button" role="tab" aria-selected="false" class="catalog-seg-btn" data-auth-tab="signup">Criar Conta</button>
      </div>

      <p id="auth-mode-hint" style="margin:0 0 12px; font-size:12px; color:var(--color-text-muted)">
        Entre para acessar e salvar suas fichas na nuvem. Seus dados locais permanecem preservados.
      </p>

      <form id="auth-form" class="form-grid">
        <div class="form-group full">
          <label class="form-label" for="auth-email">E-mail</label>
          <input id="auth-email" name="email" type="email" autocomplete="email" required placeholder="agente@ordem.org" />
        </div>
        <div class="form-group full">
          <label class="form-label" for="auth-password">Senha</label>
          <input id="auth-password" name="password" type="password" autocomplete="current-password" required minlength="6" placeholder="Mínimo 6 caracteres" />
        </div>
        <div id="auth-feedback" class="full" style="font-size:12px; color:var(--color-danger); min-height:18px" role="alert"></div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-outline" data-close-modal>Cancelar</button>
      <button type="submit" form="auth-form" class="btn btn-primary" id="btn-auth-submit">Entrar</button>
    `,
    onMount: (el) => {
      const form = el.querySelector('#auth-form');
      const submitBtn = el.querySelector('#btn-auth-submit');
      const hintEl = el.querySelector('#auth-mode-hint');
      const passInput = el.querySelector('#auth-password');
      const feedbackEl = el.querySelector('#auth-feedback');

      const syncTabUi = () => {
        const isLogin = activeTab === 'login';
        submitBtn.textContent = isLogin ? 'Entrar' : 'Criar Conta';
        passInput.setAttribute('autocomplete', isLogin ? 'current-password' : 'new-password');
        hintEl.textContent = isLogin
          ? 'Entre para acessar e salvar suas fichas na nuvem. Seus dados locais permanecem preservados.'
          : 'Crie sua conta para salvar fichas na nuvem com isolamento individual (RLS).';
        feedbackEl.textContent = '';
        el.querySelectorAll('[data-auth-tab]').forEach((btn) => {
          const selected = btn.dataset.authTab === activeTab;
          btn.classList.toggle('active', selected);
          btn.setAttribute('aria-selected', String(selected));
        });
      };

      el.querySelectorAll('[data-auth-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeTab = btn.dataset.authTab;
          syncTabUi();
        });
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        feedbackEl.textContent = '';
        const fd = new FormData(form);
        const email = String(fd.get('email') || '').trim();
        const password = String(fd.get('password') || '');

        await runWithButtonLock(submitBtn, async () => {
          try {
            // 1. Flush obrigatório ANTES de autenticar no SDK Supabase
            if (authController?.prepareForAuthChange) {
              const ready = await authController.prepareForAuthChange();
              if (!ready) {
                feedbackEl.textContent =
                  'Salve ou resolva as alterações pendentes antes de trocar para a nuvem.';
                return;
              }
            }

            if (activeTab === 'login') {
              const session = await signInWithPassword({ email, password });
              if (authController) {
                const res = await authController.applyTransition('SIGNED_IN', session);
                if (!res?.applied) {
                  feedbackEl.textContent = describeTransitionFailure(res);
                  return;
                }
              }
              closeModal();
              showNoticeToast('Sessão iniciada', `Conectado como ${session.user.email}.`);
            } else {
              const result = await signUp({ email, password });
              if (result.requiresEmailConfirmation) {
                closeModal();
                showNoticeToast(
                  'Conta criada',
                  'Verifique seu e-mail para confirmar o cadastro e depois faça login.'
                );
              } else {
                if (authController && result.session) {
                  const res = await authController.applyTransition('SIGNED_IN', result.session);
                  if (!res?.applied) {
                    feedbackEl.textContent = describeTransitionFailure(res);
                    return;
                  }
                }
                closeModal();
                showNoticeToast('Conta criada', `Conectado como ${result.user?.email || email}.`);
              }
            }
          } catch (err) {
            feedbackEl.textContent = err?.message || 'Não foi possível autenticar.';
          }
        });
      });
    },
  });
}

function openAuthenticatedAccountModal({ user, authController, onAfterMigration }) {
  openModal({
    title: 'Minha Conta (Nuvem)',
    bodyHtml: `
      <div style="display:flex; flex-direction:column; gap:14px">
        <div style="padding:12px; border:1px solid var(--color-border); border-radius:var(--radius-md); background:var(--color-surface-2)">
          <div style="font-size:11px; text-transform:uppercase; color:var(--color-text-muted)">Conta autenticada</div>
          <div style="font-weight:700; margin-top:4px">${escapeHtml(user.email || user.id)}</div>
          <div style="font-size:12px; color:var(--color-accent); margin-top:4px">Persistência ativa: Nuvem (Supabase)</div>
        </div>

        <div id="migration-section" style="padding:12px; border:1px solid var(--color-border); border-radius:var(--radius-md)">
          <div style="font-weight:700; margin-bottom:6px">Migração de Fichas Locais (Opcional)</div>
          <div id="migration-status-body" style="font-size:12px; color:var(--color-text-muted)">
            Verificando fichas locais neste navegador...
          </div>
          <div id="migration-actions" style="margin-top:10px; display:flex; gap:8px; flex-wrap:wrap"></div>
        </div>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-outline" data-close-modal>Fechar</button>
      <button type="button" class="btn btn-danger" id="btn-auth-logout">Sair da Conta</button>
    `,
    onMount: (el) => {
      const statusBody = el.querySelector('#migration-status-body');
      const actionsWrap = el.querySelector('#migration-actions');
      const logoutBtn = el.querySelector('#btn-auth-logout');

      const isSameActiveUser = () =>
        getStorageMode() === 'supabase' && getCurrentUser()?.id === user.id;

      const appendReconciliationButtons = (recItems) => {
        for (const rec of recItems) {
          const keepBtn = document.createElement('button');
          keepBtn.type = 'button';
          keepBtn.className = 'btn btn-outline btn-sm';
          keepBtn.dataset.keepRemoteId = rec.localId;
          keepBtn.textContent = `Manter versão da nuvem (${rec.nome || rec.localId})`;
          keepBtn.addEventListener('click', async () => {
            await runWithButtonLock(keepBtn, async () => {
              if (!isSameActiveUser()) {
                showErrorToast(
                  'A conta ativa foi alterada ou encerrada. Reabra o painel da conta para continuar.',
                  'Sessão Alterada'
                );
                return;
              }
              const client = await getSupabaseClient();
              if (!client) {
                showErrorToast('Cliente Supabase indisponível no momento.', 'Erro de Conexão');
                return;
              }
              const supaAdapter = createSupabaseAdapter(client);
              const keepRes = await reconcileRemoteAgente({
                userId: user.id,
                localId: rec.localId,
                strategy: 'keep_remote',
                supabaseAdapter: supaAdapter,
              });
              if (keepRes.ok) {
                showNoticeToast(
                  'Reconciliado',
                  `Versão da nuvem mantida para ${rec.nome || rec.localId}.`
                );
                await loadMigrationPlan();
              } else {
                showErrorToast(keepRes.message || 'Falha ao reconciliar.', 'Erro');
              }
            });
          });
          actionsWrap.appendChild(keepBtn);
        }
      };

      const loadMigrationPlan = async () => {
        try {
          if (!isSameActiveUser()) {
            statusBody.textContent = 'Sessão alterada. Reabra o modal da conta.';
            actionsWrap.innerHTML = '';
            return;
          }

          const plan = await inspectLocalDataForMigration(user.id);
          const pendingTotal = plan.totals.pendingAgentes + plan.totals.pendingCustomItens;
          const initialRecItems = plan.agentes.filter((a) => a.status === 'needs_reconciliation');

          if (plan.totals.agentes === 0 && plan.totals.customItens === 0) {
            statusBody.textContent = 'Nenhuma ficha ou item local encontrado neste navegador.';
            actionsWrap.innerHTML = '';
            return;
          }

          if (pendingTotal === 0) {
            statusBody.textContent = `Todos os dados locais (${plan.totals.agentes} agente(s) e ${plan.totals.customItens} item(ns) customizado(s)) já foram migrados para esta conta. Seus dados locais continuam preservados.`;
            actionsWrap.innerHTML = '';
            return;
          }

          statusBody.innerHTML = `
            Encontrados <strong>${plan.totals.pendingAgentes}</strong> agente(s) e
            <strong>${plan.totals.pendingCustomItens}</strong> item(ns) em "Meus Itens" ainda não migrados.
            Seus dados locais <strong>não</strong> serão apagados.
            ${
              plan.totals.needsReconciliation > 0
                ? `<div style="margin-top:6px; color:var(--color-danger)">${plan.totals.needsReconciliation} agente(s) aguardando reconciliação manual.</div>`
                : ''
            }
          `;

          actionsWrap.innerHTML = `
            <button type="button" class="btn btn-primary btn-sm" id="btn-run-migration">Migrar dados locais para a nuvem</button>
          `;
          if (initialRecItems.length > 0) {
            appendReconciliationButtons(initialRecItems);
          }

          const migrateBtn = actionsWrap.querySelector('#btn-run-migration');
          migrateBtn.addEventListener('click', async () => {
            await runWithButtonLock(migrateBtn, async () => {
              if (!isSameActiveUser()) {
                showErrorToast(
                  'A conta ativa mudou antes de iniciar a migração. Operação cancelada.',
                  'Sessão Alterada'
                );
                return;
              }
              const client = await getSupabaseClient();
              if (!client) {
                showErrorToast('Cliente Supabase indisponível no momento.', 'Erro de Conexão');
                return;
              }
              const supaAdapter = createSupabaseAdapter(client);
              statusBody.textContent = 'Migrando dados locais para a nuvem...';
              const result = await migrateLocalToSupabase({
                userId: user.id,
                localAdapter,
                supabaseAdapter: supaAdapter,
                shouldContinue: isSameActiveUser,
                onProgress: ({ processed, total }) => {
                  if (statusBody.isConnected) {
                    statusBody.textContent = `Migrando: ${processed} de ${total} item(ns) processado(s)...`;
                  }
                },
              });

              if (result.aborted) {
                statusBody.textContent =
                  'Migração interrompida porque a sessão ativa foi alterada. Nenhum item restante foi enviado.';
                actionsWrap.innerHTML = '';
                showErrorToast(
                  'Migração interrompida por alteração na conta autenticada.',
                  'Migração Interrompida'
                );
                return;
              }

              const recItems = result.details.agentes.filter((a) => a.status === 'needs_reconciliation');
              statusBody.innerHTML = `
                Concluído: <strong>${result.agentes.migrated}</strong> agente(s) migrado(s),
                <strong>${result.agentes.skipped}</strong> já existente(s),
                <strong>${result.agentes.failed}</strong> falha(s),
                <strong>${result.agentes.needsReconciliation}</strong> para reconciliação.
                Meus Itens: <strong>${result.customItens.migrated}</strong> migrado(s).
              `;

              actionsWrap.innerHTML = '';
              appendReconciliationButtons(recItems);

              if (typeof onAfterMigration === 'function' && isSameActiveUser()) {
                await onAfterMigration(result);
              }
            });
          });
        } catch (err) {
          statusBody.textContent = err?.message || 'Não foi possível inspecionar os dados locais.';
        }
      };

      void loadMigrationPlan();

      logoutBtn.addEventListener('click', async () => {
        await runWithButtonLock(logoutBtn, async () => {
          try {
            // 1. Flush obrigatório antes de solicitar signOut()
            if (authController?.prepareForAuthChange) {
              const ready = await authController.prepareForAuthChange();
              if (!ready) {
                showErrorToast(
                  'Não foi possível sair: salve as alterações pendentes antes de desconectar.',
                  'Alterações Pendentes'
                );
                return;
              }
            }
            // 2. Encerrar sessão no SDK Supabase primeiro (se falhar por rede, mantém consistência)
            await signOut();
            // 3. Somente após confirmação do signOut(), transicionar para LocalAdapter
            if (authController) {
              const res = await authController.applyTransition('SIGNED_OUT', null);
              if (!res?.applied) {
                showErrorToast(describeTransitionFailure(res), 'Erro ao Sair');
                return;
              }
            }
            closeModal();
            showNoticeToast('Sessão encerrada', 'Voltando ao armazenamento local.');
          } catch (err) {
            showErrorToast(
              err?.message || 'Não foi possível encerrar a sessão. Tente novamente.',
              'Erro ao Sair'
            );
          }
        });
      });
    },
  });
}
