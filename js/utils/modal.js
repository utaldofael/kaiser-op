/**
 * Utilitários de UI (Modal reutilizável e sanitização HTML).
 */

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatShortDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  });
}

export function getInitials(name) {
  const parts = String(name || 'AG').trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

let keyHandler = null;

export function closeModal() {
  const backdrop = document.getElementById('modal-backdrop');
  const container = document.getElementById('modal-container');
  if (!backdrop || !container) return;

  backdrop.classList.add('hidden');
  backdrop.setAttribute('aria-hidden', 'true');
  container.innerHTML = '';
  container.className = 'modal-container';

  if (keyHandler) {
    document.removeEventListener('keydown', keyHandler);
    keyHandler = null;
  }
}

export function openModal({ title, bodyHtml, footerHtml = '', size = 'md', onMount = null }) {
  const backdrop = document.getElementById('modal-backdrop');
  const container = document.getElementById('modal-container');
  if (!backdrop || !container) return;

  container.className = size === 'lg' ? 'modal-container modal-lg' : 'modal-container';
  container.innerHTML = `
    <div class="modal-header">
      <h2 class="modal-title">${escapeHtml(title)}</h2>
      <button type="button" class="btn-icon" data-close-modal aria-label="Fechar">✕</button>
    </div>
    <div class="modal-body">${bodyHtml}</div>
    ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
  `;

  backdrop.classList.remove('hidden');
  backdrop.setAttribute('aria-hidden', 'false');

  container.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', closeModal);
  });

  backdrop.onclick = (e) => {
    if (e.target === backdrop) closeModal();
  };

  keyHandler = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  document.addEventListener('keydown', keyHandler);

  if (typeof onMount === 'function') {
    onMount(container);
  }
}

/**
 * Exibe um toast de erro seguro (usando textContent) no stack existente.
 */
export function showErrorToast(message, title = 'Erro') {
  const stack = document.getElementById('toast-stack');
  if (!stack) {
    console.error(`[kaiser-op] ${title}: ${message}`);
    return;
  }

  const toast = document.createElement('div');
  toast.className = 'roll-toast';
  toast.style.borderColor = 'var(--color-danger)';
  toast.setAttribute('role', 'alert');

  const head = document.createElement('div');
  head.className = 'roll-toast-head';

  const titleEl = document.createElement('span');
  titleEl.className = 'roll-toast-title';
  titleEl.style.color = 'var(--color-danger)';
  titleEl.textContent = title;

  const badgeEl = document.createElement('span');
  badgeEl.className = 'badge badge-danger';
  badgeEl.textContent = 'ERRO';

  head.appendChild(titleEl);
  head.appendChild(badgeEl);

  const body = document.createElement('div');
  body.style.fontSize = '12px';
  body.style.color = 'var(--color-text-secondary)';
  body.textContent = String(message || 'Ocorreu um erro inesperado.');

  toast.appendChild(head);
  toast.appendChild(body);
  stack.appendChild(toast);

  while (stack.children.length > 4) {
    stack.removeChild(stack.firstChild);
  }

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 200ms ease';
    setTimeout(() => toast.remove(), 220);
  }, 7000);
}
