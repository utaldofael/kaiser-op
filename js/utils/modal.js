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
let previousFocusedEl = null;
let modalFieldSeq = 0;

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getFocusableElements(container) {
  if (!container) return [];
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.classList.contains('hidden') && !el.closest('.hidden') && el.getAttribute('aria-hidden') !== 'true'
  );
}

/**
 * Associa automaticamente <label class="form-label"> sem `for` ao controle irmão dentro de `.form-group`.
 */
export function bindFormGroupLabels(scope) {
  if (!scope) return;
  scope.querySelectorAll('.form-group').forEach((group) => {
    const label = group.querySelector('label.form-label');
    if (!label || label.getAttribute('for')) return;
    const control = group.querySelector('input:not([type="hidden"]):not([type="file"]), select, textarea');
    if (!control) return;
    if (!control.id) {
      control.id = `modal-field-${++modalFieldSeq}`;
    }
    label.setAttribute('for', control.id);
  });
}

export function closeModal() {
  const backdrop = document.getElementById('modal-backdrop');
  const container = document.getElementById('modal-container');
  if (!backdrop || !container) return;

  backdrop.classList.add('hidden');
  backdrop.setAttribute('aria-hidden', 'true');
  container.innerHTML = '';
  container.className = 'modal-container';
  container.removeAttribute('aria-labelledby');

  if (keyHandler) {
    document.removeEventListener('keydown', keyHandler);
    keyHandler = null;
  }

  const returnTarget = previousFocusedEl;
  previousFocusedEl = null;
  if (returnTarget && returnTarget.isConnected && !returnTarget.disabled && typeof returnTarget.focus === 'function') {
    try {
      returnTarget.focus();
    } catch {
      // Ignora se o elemento não puder receber foco
    }
  }
}

export function openModal({ title, bodyHtml, footerHtml = '', size = 'md', onMount = null }) {
  const backdrop = document.getElementById('modal-backdrop');
  const container = document.getElementById('modal-container');
  if (!backdrop || !container) return;

  // Preserva o acionador original caso um modal abra sobre outro (ex.: Portrait Picker -> Crop)
  if (backdrop.classList.contains('hidden') || !previousFocusedEl) {
    previousFocusedEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }

  if (keyHandler) {
    document.removeEventListener('keydown', keyHandler);
    keyHandler = null;
  }

  const titleId = 'modal-title-heading';
  container.className = size === 'lg' ? 'modal-container modal-lg' : 'modal-container';
  container.setAttribute('role', 'dialog');
  container.setAttribute('aria-modal', 'true');
  container.setAttribute('aria-labelledby', titleId);
  container.setAttribute('tabindex', '-1');

  container.innerHTML = `
    <div class="modal-header">
      <h2 class="modal-title" id="${titleId}">${escapeHtml(title)}</h2>
      <button type="button" class="btn-icon" data-close-modal aria-label="Fechar">✕</button>
    </div>
    <div class="modal-body">${bodyHtml}</div>
    ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
  `;

  backdrop.classList.remove('hidden');
  backdrop.setAttribute('aria-hidden', 'false');

  bindFormGroupLabels(container);

  container.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', closeModal);
  });

  backdrop.onclick = (e) => {
    if (e.target === backdrop) closeModal();
  };

  keyHandler = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
      return;
    }

    if (e.key === 'Tab') {
      const focusables = getFocusableElements(container);
      if (!focusables.length) {
        e.preventDefault();
        container.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (e.shiftKey) {
        if (active === first || !container.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !container.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  document.addEventListener('keydown', keyHandler);

  if (typeof onMount === 'function') {
    onMount(container);
  }

  // Garante associação de labels caso onMount tenha injetado campos dinâmicos
  bindFormGroupLabels(container);

  // Move foco para dentro do modal (prioriza primeiro controle no corpo do modal)
  if (!container.contains(document.activeElement)) {
    const bodyEl = container.querySelector('.modal-body');
    const bodyFocusables = getFocusableElements(bodyEl);
    const allFocusables = getFocusableElements(container);
    const initialTarget = bodyFocusables[0] || allFocusables[0] || container;
    try {
      initialTarget.focus();
    } catch {
      // Ignora em ambientes sem foco
    }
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
  toast.setAttribute('aria-live', 'assertive');

  const dismiss = () => {
    if (toast.dataset.closing) return;
    toast.dataset.closing = '1';
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 180ms ease';
    setTimeout(() => toast.remove(), 200);
  };

  const head = document.createElement('div');
  head.className = 'roll-toast-head';

  const titleEl = document.createElement('span');
  titleEl.className = 'roll-toast-title';
  titleEl.style.color = 'var(--color-danger)';
  titleEl.textContent = title;

  const headRight = document.createElement('div');
  headRight.style.display = 'inline-flex';
  headRight.style.alignItems = 'center';
  headRight.style.gap = '6px';

  const badgeEl = document.createElement('span');
  badgeEl.className = 'badge badge-danger';
  badgeEl.textContent = 'ERRO';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'toast-close-btn';
  closeBtn.setAttribute('aria-label', 'Fechar notificação');
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', dismiss);

  headRight.appendChild(badgeEl);
  headRight.appendChild(closeBtn);
  head.appendChild(titleEl);
  head.appendChild(headRight);

  const body = document.createElement('div');
  body.style.fontSize = '12px';
  body.style.color = 'var(--color-text-secondary)';
  body.textContent = String(message || 'Ocorreu um erro inesperado.');

  toast.appendChild(head);
  toast.appendChild(body);
  stack.appendChild(toast);

  while (stack.children.length > 3) {
    stack.removeChild(stack.firstChild);
  }

  setTimeout(dismiss, 5000);
}
