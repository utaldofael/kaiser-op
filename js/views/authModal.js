/**
 * Modal de Conta (Login por Nickname, Cadastro com Chave de Recuperação Única,
 * Recuperação de Senha, Sessão Autenticada e Migração Opt-in) — kaiser-op
 */

import {
  getCurrentUser,
  getMyRecoveryStatus,
  recoverPasswordWithKey,
  rotateMyRecoveryKey,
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

/**
 * Exibe a chave de recuperação UMA ÚNICA VEZ, exigindo confirmação explícita
 * de que o usuário a guardou em local seguro antes de concluir.
 */
function openRecoveryKeyOnceModal({ title, nickname, recoveryKey, subtitle, onDone = null }) {
  openModal({
    title: title || 'Guarde sua Chave de Recuperação',
    bodyHtml: `
      <div style="display:flex; flex-direction:column; gap:12px">
        <p style="margin:0; font-size:13px; color:var(--color-text-muted)">
          ${escapeHtml(
            subtitle ||
              `Conta "${nickname}" criada com sucesso. Esta chave será exibida uma única vez e é a única forma de recuperar sua senha.`
          )}
        </p>

        <div style="padding:12px; border:1px solid var(--color-accent); border-radius:var(--radius-md); background:var(--color-surface-2); display:flex; flex-direction:column; gap:8px">
          <div style="font-size:11px; text-transform:uppercase; color:var(--color-text-muted)">Chave de Recuperação (exibição única)</div>
          <code id="recovery-key-display" style="font-family:var(--font-mono); font-size:14px; font-weight:700; word-break:break-all; color:var(--color-accent)">${escapeHtml(recoveryKey)}</code>
          <div>
            <button type="button" class="btn btn-outline btn-sm" id="btn-copy-recovery-key">Copiar chave</button>
          </div>
        </div>

        <label style="display:flex; align-items:flex-start; gap:8px; font-size:12px; cursor:pointer">
          <input type="checkbox" id="chk-recovery-saved" style="margin-top:2px" />
          <span>Confirmo que salvei esta chave de recuperação em local seguro e sei que ela não será exibida novamente.</span>
        </label>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-primary" id="btn-confirm-recovery-saved" disabled>Concluir</button>
    `,
    onMount: (el) => {
      const copyBtn = el.querySelector('#btn-copy-recovery-key');
      const chk = el.querySelector('#chk-recovery-saved');
      const confirmBtn = el.querySelector('#btn-confirm-recovery-saved');

      copyBtn?.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(recoveryKey);
          copyBtn.textContent = 'Chave copiada ✓';
        } catch {
          showNoticeToast('Copie manualmente', 'Selecione e copie a chave exibida na tela.');
        }
      });

      chk?.addEventListener('change', () => {
        if (confirmBtn) confirmBtn.disabled = !chk.checked;
      });

      confirmBtn?.addEventListener('click', () => {
        if (!chk?.checked) return;
        closeModal();
        if (typeof onDone === 'function') {
          onDone();
        }
      });
    },
  });
}

function openPasswordRecoveryModal({ authController, onAfterMigration }) {
  openModal({
    title: 'Recuperar Senha',
    bodyHtml: `
      <p style="margin:0 0 12px; font-size:12px; color:var(--color-text-muted)">
        Informe seu nickname e a chave de recuperação gerada no cadastro para definir uma nova senha.
      </p>
      <form id="recover-form" class="form-grid">
        <div class="form-group full">
          <label class="form-label" for="recover-nickname">Nickname</label>
          <input id="recover-nickname" name="nickname" type="text" autocomplete="username" required minlength="3" maxlength="24" placeholder="Ex.: arthur_cervero" />
        </div>
        <div class="form-group full">
          <label class="form-label" for="recover-key">Chave de Recuperação</label>
          <input id="recover-key" name="recoveryKey" type="text" autocomplete="off" required placeholder="KOP-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" />
        </div>
        <div class="form-group full">
          <label class="form-label" for="recover-new-password">Nova Senha</label>
          <input id="recover-new-password" name="newPassword" type="password" autocomplete="new-password" required minlength="6" placeholder="Mínimo 6 caracteres" />
        </div>
        <div class="form-group full">
          <label class="form-label" for="recover-confirm-password">Confirmar Nova Senha</label>
          <input id="recover-confirm-password" name="confirmPassword" type="password" autocomplete="new-password" required minlength="6" placeholder="Repita a nova senha" />
        </div>
        <div id="recover-feedback" class="full" style="font-size:12px; color:var(--color-danger); min-height:18px" role="alert"></div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-outline" id="btn-recover-back">Voltar ao Login</button>
      <button type="submit" form="recover-form" class="btn btn-primary" id="btn-recover-submit">Redefinir Senha</button>
    `,
    onMount: (el) => {
      const form = el.querySelector('#recover-form');
      const backBtn = el.querySelector('#btn-recover-back');
      const submitBtn = el.querySelector('#btn-recover-submit');
      const feedbackEl = el.querySelector('#recover-feedback');

      backBtn?.addEventListener('click', () => {
        openAccountModal({ authController, onAfterMigration });
      });

      form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        feedbackEl.textContent = '';
        const fd = new FormData(form);
        const nickname = String(fd.get('nickname') || '').trim();
        const recoveryKey = String(fd.get('recoveryKey') || '').trim();
        const newPassword = String(fd.get('newPassword') || '');
        const confirmPassword = String(fd.get('confirmPassword') || '');

        if (newPassword !== confirmPassword) {
          feedbackEl.textContent = 'A confirmação da nova senha não confere.';
          return;
        }

        await runWithButtonLock(submitBtn, async () => {
          try {
            const res = await recoverPasswordWithKey({
              nickname,
              recoveryKey,
              newPassword,
              confirmPassword,
            });
            if (res.newRecoveryKey) {
              openRecoveryKeyOnceModal({
                title: 'Senha Redefinida — Nova Chave de Recuperação',
                nickname,
                recoveryKey: res.newRecoveryKey,
                subtitle:
                  'Sua senha foi alterada e a chave anterior foi invalidada. Guarde esta nova chave de recuperação antes de entrar novamente.',
                onDone: () => {
                  showNoticeToast('Senha redefinida', 'Faça login usando seu nickname e sua nova senha.');
                  openAccountModal({ authController, onAfterMigration });
                },
              });
            } else if (res.requiresKeyRegeneration) {
              closeModal();
              showNoticeToast(
                'Senha redefinida — gere nova chave',
                'Sua senha foi alterada, mas a nova chave precisa ser gerada em Minha Conta após fazer login.'
              );
            } else {
              closeModal();
              showNoticeToast('Senha redefinida', 'Faça login usando seu nickname e sua nova senha.');
            }
          } catch (err) {
            feedbackEl.textContent =
              err?.message ||
              'Não foi possível validar os dados de recuperação. Verifique o nickname e a chave informados.';
          }
        });
      });
    },
  });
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
        Entre com seu nickname e senha para acessar suas fichas na nuvem. Seus dados locais permanecem preservados.
      </p>

      <form id="auth-form" class="form-grid">
        <div class="form-group full">
          <label class="form-label" for="auth-nickname">Nickname</label>
          <input id="auth-nickname" name="nickname" type="text" autocomplete="username" required minlength="3" maxlength="24" placeholder="Ex.: arthur_cervero" />
        </div>
        <div class="form-group full">
          <label class="form-label" for="auth-password">Senha</label>
          <input id="auth-password" name="password" type="password" autocomplete="current-password" required minlength="6" placeholder="Mínimo 6 caracteres" />
        </div>
        <div class="form-group full hidden" id="auth-confirm-group">
          <label class="form-label" for="auth-confirm-password">Confirmar Senha</label>
          <input id="auth-confirm-password" name="confirmPassword" type="password" autocomplete="new-password" minlength="6" placeholder="Repita a senha" />
        </div>
        <div class="full" id="auth-forgot-wrap" style="text-align:right">
          <button type="button" class="btn btn-outline btn-sm" id="btn-auth-forgot">Esqueci minha senha</button>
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
      const confirmGroup = el.querySelector('#auth-confirm-group');
      const confirmInput = el.querySelector('#auth-confirm-password');
      const forgotWrap = el.querySelector('#auth-forgot-wrap');
      const forgotBtn = el.querySelector('#btn-auth-forgot');
      const feedbackEl = el.querySelector('#auth-feedback');

      const syncTabUi = () => {
        const isLogin = activeTab === 'login';
        submitBtn.textContent = isLogin ? 'Entrar' : 'Criar Conta';
        passInput.setAttribute('autocomplete', isLogin ? 'current-password' : 'new-password');
        confirmGroup.classList.toggle('hidden', isLogin);
        confirmInput.required = !isLogin;
        if (isLogin) confirmInput.value = '';
        forgotWrap.classList.toggle('hidden', !isLogin);
        hintEl.textContent = isLogin
          ? 'Entre com seu nickname e senha para acessar suas fichas na nuvem. Seus dados locais permanecem preservados.'
          : 'Crie sua conta com nickname único e senha. Uma chave de recuperação exclusiva será gerada para proteger seu acesso.';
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

      forgotBtn?.addEventListener('click', () => {
        openPasswordRecoveryModal({ authController, onAfterMigration });
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        feedbackEl.textContent = '';
        const fd = new FormData(form);
        const nickname = String(fd.get('nickname') || '').trim();
        const password = String(fd.get('password') || '');
        const confirmPassword = String(fd.get('confirmPassword') || '');

        if (activeTab === 'signup' && password !== confirmPassword) {
          feedbackEl.textContent = 'A confirmação de senha não confere.';
          return;
        }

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
              const session = await signInWithPassword({ nickname, password });
              if (authController) {
                const res = await authController.applyTransition('SIGNED_IN', session);
                if (!res?.applied) {
                  feedbackEl.textContent = describeTransitionFailure(res);
                  return;
                }
              }
              closeModal();
              showNoticeToast('Sessão iniciada', `Conectado como ${session.user.nickname || nickname}.`);
            } else {
              const result = await signUp({ nickname, password, confirmPassword });
              if (result.requiresEmailConfirmation) {
                closeModal();
                showNoticeToast(
                  'Conta pendente',
                  'A conta foi criada, mas aguarda ativação no servidor de autenticação.'
                );
                return;
              }
              if (authController && result.session) {
                const res = await authController.applyTransition('SIGNED_IN', result.session);
                if (!res?.applied) {
                  feedbackEl.textContent = describeTransitionFailure(res);
                  return;
                }
              }
              if (result.recoveryKey) {
                openRecoveryKeyOnceModal({
                  title: 'Conta Criada — Guarde sua Chave de Recuperação',
                  nickname: result.user?.nickname || nickname,
                  recoveryKey: result.recoveryKey,
                  onDone: () => {
                    showNoticeToast('Conta criada', `Conectado como ${result.user?.nickname || nickname}.`);
                  },
                });
              } else if (result.recoveryRegistrationPending) {
                closeModal();
                showNoticeToast(
                  'Conta criada — chave pendente',
                  'Não foi possível registrar sua chave de recuperação agora. Abra Minha Conta para concluir o registro com segurança.'
                );
              } else {
                closeModal();
                showNoticeToast('Conta criada', `Conectado como ${result.user?.nickname || nickname}.`);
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
  const displayNick = user.nickname || 'Agente';

  openModal({
    title: 'Minha Conta (Nuvem)',
    bodyHtml: `
      <div style="display:flex; flex-direction:column; gap:14px">
        <div style="padding:12px; border:1px solid var(--color-border); border-radius:var(--radius-md); background:var(--color-surface-2)">
          <div style="font-size:11px; text-transform:uppercase; color:var(--color-text-muted)">Conta autenticada</div>
          <div style="font-weight:700; margin-top:4px">${escapeHtml(displayNick)}</div>
          <div style="font-size:12px; color:var(--color-accent); margin-top:4px">Persistência ativa: Nuvem (Supabase)</div>
        </div>

        <div id="recovery-key-section" style="padding:12px; border:1px solid var(--color-border); border-radius:var(--radius-md)">
          <div style="font-weight:700; margin-bottom:6px">Chave de Recuperação</div>
          <div id="recovery-key-status-body" style="font-size:12px; color:var(--color-text-muted)">
            Verificando estado da chave de recuperação...
          </div>
          <form id="rotate-key-form" class="form-grid hidden" style="margin-top:10px">
            <div class="form-group full">
              <label class="form-label" for="rotate-current-password">Confirme sua senha atual</label>
              <input id="rotate-current-password" name="currentPassword" type="password" autocomplete="current-password" required minlength="6" placeholder="Digite sua senha atual" />
            </div>
            <div id="rotate-key-feedback" class="full" style="font-size:12px; color:var(--color-danger); min-height:16px" role="alert"></div>
            <div class="full" style="display:flex; gap:8px; flex-wrap:wrap">
              <button type="submit" class="btn btn-primary btn-sm" id="btn-confirm-rotate-key">Gerar e salvar nova chave</button>
              <button type="button" class="btn btn-outline btn-sm" id="btn-cancel-rotate-key">Cancelar</button>
            </div>
          </form>
          <div id="recovery-key-actions" style="margin-top:8px">
            <button type="button" class="btn btn-outline btn-sm" id="btn-open-rotate-key">Gerar nova chave de recuperação</button>
          </div>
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
      const recStatusBody = el.querySelector('#recovery-key-status-body');
      const rotateForm = el.querySelector('#rotate-key-form');
      const rotateFeedback = el.querySelector('#rotate-key-feedback');
      const openRotateBtn = el.querySelector('#btn-open-rotate-key');
      const cancelRotateBtn = el.querySelector('#btn-cancel-rotate-key');
      const confirmRotateBtn = el.querySelector('#btn-confirm-rotate-key');

      const loadRecoveryStatus = async () => {
        if (!recStatusBody) return;
        try {
          const st = await getMyRecoveryStatus();
          if (!st.available) {
            recStatusBody.textContent = 'Verificação de chave disponível apenas com a nuvem ativa.';
            return;
          }
          if (!st.hasActiveRecoveryKey) {
            recStatusBody.innerHTML =
              '<strong style="color:var(--color-danger)">Chave de recuperação pendente ou consumida.</strong> Gere e registre uma nova chave agora para proteger sua conta.';
            if (openRotateBtn) openRotateBtn.textContent = 'Concluir registro da chave de recuperação';
          } else {
            recStatusBody.textContent =
              'Chave de recuperação ativa. Se perdeu sua chave, confirme sua senha atual para gerar uma nova (a anterior será invalidada).';
            if (openRotateBtn) openRotateBtn.textContent = 'Gerar nova chave de recuperação';
          }
        } catch {
          recStatusBody.textContent = 'Não foi possível verificar o status da chave de recuperação no momento.';
        }
      };

      void loadRecoveryStatus();

      openRotateBtn?.addEventListener('click', () => {
        rotateForm?.classList.remove('hidden');
        openRotateBtn.classList.add('hidden');
        if (rotateFeedback) rotateFeedback.textContent = '';
      });

      cancelRotateBtn?.addEventListener('click', () => {
        rotateForm?.classList.add('hidden');
        rotateForm?.reset();
        openRotateBtn?.classList.remove('hidden');
      });

      rotateForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (rotateFeedback) rotateFeedback.textContent = '';
        const fd = new FormData(rotateForm);
        const currentPassword = String(fd.get('currentPassword') || '');
        await runWithButtonLock(confirmRotateBtn, async () => {
          try {
            const res = await rotateMyRecoveryKey({ currentPassword });
            openRecoveryKeyOnceModal({
              title: 'Nova Chave de Recuperação Gerada',
              nickname: displayNick,
              recoveryKey: res.recoveryKey,
              subtitle:
                'Sua nova chave de recuperação foi salva com sucesso e a chave anterior foi invalidada. Guarde-a em local seguro.',
              onDone: () => {
                showNoticeToast('Chave atualizada', 'Nova chave de recuperação registrada com segurança.');
              },
            });
          } catch (err) {
            if (rotateFeedback) {
              rotateFeedback.textContent = err?.message || 'Não foi possível gerar uma nova chave.';
            }
          }
        });
      });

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
            await signOut();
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
