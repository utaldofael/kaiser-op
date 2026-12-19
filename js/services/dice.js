/**
 * Motor de Rolagem de Dados — Ordem Paranormal v1.3
 * - Atributo >= 1: rola N d20 e escolhe o MAIOR.
 * - Atributo <= 0: rola (2 - atributo) d20 (ex: 0 -> 2d20) e escolhe o MENOR.
 * - Suporta também fórmulas livres (ex: "2d6+4", "1d10-1").
 */

function rollDie(sides) {
  return Math.floor(Math.random() * sides) + 1;
}

export function rollOrdemTest(label, atributoValor, bonus = 0) {
  const attr = Number(atributoValor) || 0;
  const mod = Number(bonus) || 0;

  let diceCount;
  let keepMode;
  if (attr >= 1) {
    diceCount = attr;
    keepMode = 'max';
  } else {
    diceCount = 2 + Math.abs(attr);
    keepMode = 'min';
  }

  const rolls = Array.from({ length: diceCount }, () => rollDie(20));
  const chosen = keepMode === 'max' ? Math.max(...rolls) : Math.min(...rolls);
  const total = chosen + mod;

  const sign = mod > 0 ? `+${mod}` : mod < 0 ? `${mod}` : '';
  const modeLabel = keepMode === 'max' ? 'maior' : 'menor';
  const detail = `${diceCount}d20 (${modeLabel}) [${rolls.join(', ')}] ${sign}`.trim();

  showRollToast({ label, total, detail, natural: chosen });
  return { rolls, chosen, mod, total };
}

export function rollFormula(label, formula) {
  const clean = String(formula || '').replace(/\s+/g, '').toLowerCase();
  const tokenRegex = /([+-]?)(\d+d\d+|\d+)/g;
  let match;
  let total = 0;
  const parts = [];

  while ((match = tokenRegex.exec(clean)) !== null) {
    const sign = match[1] === '-' ? -1 : 1;
    const token = match[2];

    if (token.includes('d')) {
      const [countStr, sidesStr] = token.split('d');
      const count = Math.min(50, Math.max(1, parseInt(countStr, 10) || 1));
      const sides = Math.min(1000, Math.max(2, parseInt(sidesStr, 10) || 6));
      const rolls = Array.from({ length: count }, () => rollDie(sides));
      const subtotal = rolls.reduce((a, b) => a + b, 0) * sign;
      total += subtotal;
      parts.push(`${sign < 0 ? '-' : parts.length ? '+' : ''}${token}[${rolls.join(',')}]`);
    } else {
      const val = parseInt(token, 10) * sign;
      total += val;
      parts.push(`${sign < 0 ? '-' : parts.length ? '+' : ''}${Math.abs(val)}`);
    }
  }

  if (!parts.length) {
    showRollToast({ label, total: '!', detail: `Fórmula inválida: "${formula}"` });
    return null;
  }

  showRollToast({ label, total, detail: parts.join(' ') });
  return { total, detail: parts.join(' ') };
}

export function showRollToast({ label, total, detail, natural = null }) {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;

  const toast = document.createElement('div');
  toast.className = 'roll-toast';
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');

  const natBadge =
    natural === 20
      ? '<span class="badge badge-accent">CRÍTICO 20</span>'
      : natural === 1
      ? '<span class="badge badge-danger">DESASTRE 1</span>'
      : '';

  toast.innerHTML = `
    <div class="roll-toast-head">
      <span class="roll-toast-title" style="display:inline-flex; align-items:center; gap:6px">
        <svg class="d20-icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">
          <polygon points="12,2 21,7 21,17 12,22 3,17 3,7" />
          <polygon points="12,6.2 17.6,15.4 6.4,15.4" />
          <line x1="12" y1="2" x2="12" y2="6.2" />
          <line x1="21" y1="7" x2="17.6" y2="15.4" />
          <line x1="3" y1="7" x2="6.4" y2="15.4" />
          <line x1="12" y1="22" x2="17.6" y2="15.4" />
          <line x1="12" y1="22" x2="6.4" y2="15.4" />
        </svg>
        <span class="roll-toast-label"></span>
      </span>
      ${natBadge}
    </div>
    <div class="roll-toast-body">
      <span class="roll-toast-total"></span>
      <span class="roll-toast-detail"></span>
    </div>
  `;

  toast.querySelector('.roll-toast-label').textContent = label;
  toast.querySelector('.roll-toast-total').textContent = String(total);
  toast.querySelector('.roll-toast-detail').textContent = detail;

  stack.appendChild(toast);

  // Limita a 4 toasts simultâneos
  while (stack.children.length > 4) {
    stack.removeChild(stack.firstChild);
  }

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 200ms ease';
    setTimeout(() => toast.remove(), 220);
  }, 5500);
}
