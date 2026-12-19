/**
 * Módulo de efeitos cinematográficos e temas visuais condicionais do Kaiser-OP.
 * 100% JavaScript vanilla + Canvas 2D (zero bibliotecas externas).
 *
 * Temas condicionais (aplicados EXCLUSIVAMENTE após a revelação do resultado):
 * - 'default': Resultado normal (preto/carvão, detalhes discretos em vermelho-sangue, sem partículas).
 * - 'gold':    Sucesso crítico (iluminação dourada, brilho dourado no dado, partículas douradas).
 * - 'crimson': Desastre (iluminação vermelha intensa, pulsação e faíscas vermelho-sangue, sem dourado).
 *
 * Integridade matemática:
 * - Classifica exclusivamente pelos indicadores reais já calculados pelo motor (dice.js / combate.js).
 * - Nunca inventa regras nem altera resultados.
 */

/**
 * Classifica uma entrada de rolagem usando exclusivamente os indicadores reais do sistema.
 */
export function classifyRollEntry(entry) {
  if (!entry) {
    return {
      kind: 'common',
      theme: 'default',
      isSpecial: false,
      badgeText: '',
      badgeClass: '',
      classificationAttr: '',
      inscription: '',
      categoryLabel: 'Rolagem de Dados',
    };
  }

  const label = String(entry.label || '');
  let categoryLabel = 'Rolagem de Dados';
  if (/^ataque/i.test(label)) categoryLabel = 'Teste de Ataque';
  else if (/^dano/i.test(label)) categoryLabel = 'Rolagem de Dano';
  else if (/per[ií]cia/i.test(label)) categoryLabel = 'Teste de Perícia';
  else if (/ritual|ocultismo|discente|verdadeiro/i.test(label)) categoryLabel = 'Conjuração de Ritual';
  else if (entry.type === 'test') categoryLabel = 'Teste de Atributo';
  else if (entry.type === 'formula') categoryLabel = 'Rolagem de Fórmula';

  // Crítico 20 natural (apenas quando `natural === 20` foi entregue pelo motor de teste d20)
  if (entry.natural === 20) {
    return {
      kind: 'crit-20',
      theme: 'gold',
      isSpecial: true,
      badgeText: 'CRÍTICO 20',
      badgeClass: 'badge-gold-crit',
      classificationAttr: 'crit-20',
      inscription: 'SUCESSO CRÍTICO — 20 NATURAL',
      categoryLabel,
    };
  }

  // Desastre 1 natural (apenas quando `natural === 1` foi entregue pelo motor de teste d20)
  if (entry.natural === 1) {
    return {
      kind: 'disaster-1',
      theme: 'crimson',
      isSpecial: true,
      badgeText: 'DESASTRE 1',
      badgeClass: 'badge-disaster-crimson',
      classificationAttr: 'disaster-1',
      inscription: 'DESASTRE — 1 NATURAL',
      categoryLabel,
    };
  }

  // Dano crítico gerado pelo sistema de combate quando o ataque atinge a margem de crítico
  if (/cr[ií]tico/i.test(label)) {
    return {
      kind: 'crit-damage',
      theme: 'gold',
      isSpecial: true,
      badgeText: 'CRÍTICO',
      badgeClass: 'badge-gold-crit',
      classificationAttr: 'crit-damage',
      inscription: 'IMPACTO CRÍTICO',
      categoryLabel,
    };
  }

  return {
    kind: 'common',
    theme: 'default',
    isSpecial: false,
    badgeText: '',
    badgeClass: '',
    classificationAttr: '',
    inscription: '',
    categoryLabel,
  };
}

/**
 * Desenha o círculo ritualístico do Kaiser-OP no fundo do palco 3D.
 * - Durante a rolagem: SEMPRE tema padrão (carvão + vermelho-sangue discreto).
 * - Após revelação:
 *   - 'default': mantém o tema padrão moderado.
 *   - 'gold':    transiciona iluminação e anéis para dourado luminoso.
 *   - 'crimson': intensifica a energia e pulsação em vermelho-sangue (zero dourado).
 */
export function drawRitualCircleBackdrop(ctx, width, height, state) {
  const {
    elapsedMs = 0,
    revealed = false,
    revealProgress = 0,
    theme = 'default',
    reducedMotion = false,
  } = state;

  const cx = width * 0.5;
  const cy = height * 0.5;
  const baseRadius = Math.min(width * 0.44, height * 0.46);

  // Acendimento suave durante a preparação (0 -> 1 em 300ms)
  const wake = reducedMotion ? 1 : Math.min(1, elapsedMs / 300);
  // Tema especial só ativa APÓS a revelação
  const activeTheme = revealed ? theme : 'default';
  const isGold = activeTheme === 'gold';
  const isCrimson = activeTheme === 'crimson';

  // Tema Normal (padrão Kaiser-OP original pré-Fase 4): superfície escura limpa,
  // sem círculo ritualístico vermelho e sem banho de cor no fundo.
  if (!isGold && !isCrimson) {
    const bg = ctx.createRadialGradient(
      width * 0.5,
      height * 0.45,
      10,
      width * 0.5,
      height * 0.5,
      width * 0.6
    );
    bg.addColorStop(0, 'rgba(255, 255, 255, 0.03)');
    bg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
    return;
  }

  const pulse =
    revealed && !reducedMotion
      ? 0.5 + 0.5 * Math.sin(revealProgress * Math.PI * 3.5)
      : 0;

  // 1. Iluminação cinematográfica integral do tema Crítico (dourado) ou Desastre (vermelho)
  const bg = ctx.createRadialGradient(cx, cy, baseRadius * 0.06, cx, cy, Math.max(width, height) * 0.56);
  if (isGold) {
    const a = (0.24 + pulse * 0.14) * wake;
    bg.addColorStop(0, `rgba(245, 197, 66, ${a.toFixed(3)})`);
    bg.addColorStop(0.5, `rgba(180, 125, 22, ${(a * 0.45).toFixed(3)})`);
  } else {
    const a = (0.28 + pulse * 0.16) * wake;
    bg.addColorStop(0, `rgba(220, 32, 42, ${a.toFixed(3)})`);
    bg.addColorStop(0.52, `rgba(115, 14, 22, ${(a * 0.52).toFixed(3)})`);
  }
  bg.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // 2. Anéis ritualísticos concêntricos em metal escurecido + cor do tema ativo
  ctx.save();
  ctx.translate(cx, cy);

  const ringRGB = isGold ? '245, 197, 66' : isCrimson ? '239, 52, 62' : '185, 36, 46';
  const ringAlpha = (isGold || isCrimson ? 0.44 + pulse * 0.20 : 0.22) * wake;
  const metalAlpha = (isGold ? 0.34 : 0.24) * wake;

  // Anel externo metálico fino
  ctx.strokeStyle = isGold
    ? `rgba(218, 178, 92, ${metalAlpha.toFixed(3)})`
    : `rgba(148, 148, 158, ${metalAlpha.toFixed(3)})`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, baseRadius, 0, Math.PI * 2);
  ctx.stroke();

  // Anel interno de energia
  ctx.strokeStyle = `rgba(${ringRGB}, ${ringAlpha.toFixed(3)})`;
  ctx.lineWidth = isGold || isCrimson ? 1.6 : 1.05;
  ctx.beginPath();
  ctx.arc(0, 0, baseRadius * 0.86, 0, Math.PI * 2);
  ctx.stroke();

  // Rotação sutil das marcas ritualísticas durante a rolagem
  const slowRot = reducedMotion ? 0 : (elapsedMs * 0.00026) % (Math.PI * 2);
  ctx.save();
  ctx.rotate(slowRot);

  // 12 marcas rúnicas geométricas no perímetro
  ctx.strokeStyle = `rgba(${ringRGB}, ${(ringAlpha * 0.92).toFixed(3)})`;
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI * 2) / 12;
    const r0 = baseRadius * (i % 3 === 0 ? 0.80 : 0.86);
    const r1 = baseRadius * (i % 3 === 0 ? 1.0 : 0.95);
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    ctx.stroke();
  }

  // Sigilo geométrico sutil (octograma ritualístico)
  ctx.strokeStyle = `rgba(${ringRGB}, ${(ringAlpha * 0.40).toFixed(3)})`;
  ctx.lineWidth = 0.9;
  for (let sq = 0; sq < 2; sq++) {
    const offset = (sq * Math.PI) / 4;
    const sr = baseRadius * 0.78;
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      const a = offset + (k * Math.PI) / 2;
      const px = Math.cos(a) * sr;
      const py = Math.sin(a) * sr;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }

  ctx.restore();

  // Círculo central interno sutil
  ctx.setLineDash([4, 6]);
  ctx.strokeStyle = `rgba(${ringRGB}, ${(ringAlpha * 0.55).toFixed(3)})`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, baseRadius * 0.56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.restore();
}

/**
 * Gera partículas luminosas APENAS para resultados especiais ('gold' ou 'crimson').
 * Resultados normais ('default') retornam array vazio (zero explosão de partículas).
 */
export function createRevealParticles(origins, { theme = 'default' } = {}) {
  if (theme !== 'gold' && theme !== 'crimson') return [];

  const particles = [];
  const perOrigin = Math.max(12, Math.floor(44 / Math.max(1, origins.length)));

  for (const origin of origins) {
    for (let i = 0; i < perOrigin; i++) {
      const angle = (Math.PI * 2 * i) / perOrigin + (Math.random() - 0.5) * 0.45;
      const speed = theme === 'gold'
        ? 58 + Math.random() * 115
        : 48 + Math.random() * 105;
      const isBright = i % 3 === 0;
      particles.push({
        x: origin.x + (Math.random() - 0.5) * 10,
        y: origin.y + (Math.random() - 0.5) * 10,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (theme === 'gold' ? 24 : 10),
        size: isBright ? 2.8 : 1.9,
        life: 0,
        maxLife: 0.38 + Math.random() * 0.24,
        theme,
        isBright,
      });
    }
  }
  return particles;
}

/**
 * Atualiza e desenha partículas + onda de choque APENAS para resultados especiais.
 * Retorna `true` enquanto ainda houver efeitos ativos.
 */
export function stepAndDrawRevealEffects(ctx, particles, origins, revealElapsedSec, { theme = 'default' } = {}) {
  if (theme !== 'gold' && theme !== 'crimson') return false;

  let hasAlive = false;

  // 1. Onda de choque circular no impacto da revelação
  const shockDuration = 0.50;
  if (revealElapsedSec >= 0 && revealElapsedSec < shockDuration) {
    hasAlive = true;
    const t = revealElapsedSec / shockDuration;
    const ease = 1 - Math.pow(1 - t, 3);
    const alpha = (1 - t) * 0.72;

    for (const origin of origins) {
      const maxR = (origin.radius || 32) * 2.55;
      const r = (origin.radius || 32) * 0.45 + ease * maxR;
      ctx.save();
      ctx.strokeStyle =
        theme === 'gold'
          ? `rgba(245, 197, 66, ${alpha.toFixed(3)})`
          : `rgba(220, 38, 38, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 2.6 * (1 - t * 0.5);
      ctx.beginPath();
      ctx.arc(origin.x, origin.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 2. Partículas luminosas (douradas para crítico; vermelho-sangue para desastre — zero dourado no desastre)
  const dt = 1 / 60;
  for (const p of particles) {
    p.life += dt;
    if (p.life >= p.maxLife) continue;
    hasAlive = true;

    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.94;
    p.vy = p.vy * 0.94 + (p.theme === 'gold' ? 14 : 30) * dt;

    const progress = p.life / p.maxLife;
    const alpha = (1 - progress) * 0.95;

    ctx.save();
    if (p.theme === 'gold') {
      ctx.fillStyle = p.isBright
        ? `rgba(255, 244, 196, ${alpha.toFixed(3)})`
        : `rgba(245, 197, 66, ${alpha.toFixed(3)})`;
    } else {
      // Desastre: estritamente vermelho-sangue / carmesim (sem dourado)
      ctx.fillStyle = p.isBright
        ? `rgba(255, 110, 116, ${alpha.toFixed(3)})`
        : `rgba(200, 24, 36, ${alpha.toFixed(3)})`;
    }
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(0.6, p.size * (1 - progress * 0.45)), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  return hasAlive;
}
