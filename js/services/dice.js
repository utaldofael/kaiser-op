/**
 * Motor de Rolagem de Dados — Ordem Paranormal v1.3
 * - Atributo >= 1: rola N d20 e escolhe o MAIOR.
 * - Atributo <= 0: rola (2 - atributo) d20 (ex: 0 -> 2d20) e escolhe o MENOR.
 * - Suporta também fórmulas livres (ex: "2d6+4", "1d10-1").
 */

import { presentDiceRoll } from '../utils/diceStage.js';

export function rollDie(sides) {
  return Math.floor(Math.random() * sides) + 1;
}

export function rollOrdemTest(label, atributoValor, bonus = 0, options = {}) {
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
  const chosenIdx = rolls.indexOf(chosen);
  const total = chosen + mod;

  const sign = mod > 0 ? `+${mod}` : mod < 0 ? `${mod}` : '';
  const modeLabel = keepMode === 'max' ? 'maior' : 'menor';
  const detail = `${diceCount}d20 (${modeLabel}) [${rolls.join(', ')}] ${sign}`.trim();
  const dice = rolls.map((value, idx) => ({
    sides: 20,
    value,
    kept: diceCount > 1 ? idx === chosenIdx : true,
  }));

  presentDiceRoll({
    type: 'test',
    label,
    total,
    detail,
    natural: chosen,
    keepMode,
    dice,
    element: options?.element || null,
    agent: options?.agent || null,
  });
  return { rolls, chosen, mod, total };
}

export function rollFormula(label, formula, options = {}) {
  const clean = String(formula || '').replace(/\s+/g, '').toLowerCase();
  const tokenRegex = /([+-]?)(\d+d\d+|\d+)/g;
  let match;
  let total = 0;
  const parts = [];
  const dice = [];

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
      for (const value of rolls) {
        dice.push({ sides, value, kept: null });
      }
    } else {
      const val = parseInt(token, 10) * sign;
      total += val;
      parts.push(`${sign < 0 ? '-' : parts.length ? '+' : ''}${Math.abs(val)}`);
    }
  }

  if (!parts.length) {
    presentDiceRoll({
      type: 'formula',
      label,
      total: '!',
      detail: `Fórmula inválida: "${formula}"`,
      natural: null,
      dice: [],
    });
    return null;
  }

  const detail = parts.join(' ');
  presentDiceRoll({
    type: 'formula',
    label,
    total,
    detail,
    natural: null,
    dice,
    element: options?.element || null,
    agent: options?.agent || null,
  });
  return { total, detail };
}

export function showRollToast({ label, total, detail, natural = null, dice = [] }) {
  presentDiceRoll({ type: 'custom', label, total, detail, natural, dice });
}
