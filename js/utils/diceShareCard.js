/**
 * Exportação de Imagem (PNG de Recordação em 2x) do Modal de Rolagem — kaiser-op
 * - Renderiza em <canvas> 2D nativo em escala 2x (alta nitidez).
 * - Respeita tema atual (Escuro / Claro) e paleta 60/30/10 (#0A0A0A / #FFFFFF / #C6F432).
 * - Captura os dados 3D reais de cada <canvas> do palco sem cortar nada pelo scroll.
 * - Trata CORS de avatares externos com fallback elegante para iniciais do personagem.
 */

import { classifyRollEntry } from './diceCinematics.js';
import { ELEMENT_LABELS, detectElementKey } from './diceElementVfx.js';
import { getInitials } from './modal.js';
import { sanitizeImageUrl } from './sanitize.js';

const ELEMENT_CARD_STYLES = {
  morte: { border: '#7A7A86', badgeBg: '#18181F', badgeFg: '#E4E4EC', accent: '#D4D4DC', accentLight: '#27272A' },
  sangue: { border: '#DC143C', badgeBg: '#9B0A22', badgeFg: '#FFFFFF', accent: '#FF4D6A', accentLight: '#B91C1C' },
  conhecimento: { border: '#E5B22C', badgeBg: '#F5C542', badgeFg: '#0A0A0A', accent: '#F5C542', accentLight: '#A16207' },
  energia: { border: '#A855F7', badgeBg: '#7E22CE', badgeFg: '#FFFFFF', accent: '#C084FC', accentLight: '#7E22CE' },
  medo: { border: '#D1D5DB', badgeBg: '#E5E7EB', badgeFg: '#0A0A0A', accent: '#F3F4F6', accentLight: '#374151' },
};

function drawRoundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function loadSafeAvatar(url) {
  return new Promise((resolve) => {
    const safe = sanitizeImageUrl(url || '');
    if (!safe) {
      resolve(null);
      return;
    }
    const img = new Image();
    if (!safe.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    const timer = setTimeout(() => resolve(null), 3500);
    img.onload = () => {
      clearTimeout(timer);
      // Testa se a imagem não polui (taint) um mini canvas
      try {
        const probe = document.createElement('canvas');
        probe.width = 4;
        probe.height = 4;
        const pctx = probe.getContext('2d');
        pctx.drawImage(img, 0, 0, 4, 4);
        probe.toDataURL('image/png');
        resolve(img);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = safe;
  });
}

function formatDateTime(date = new Date()) {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return {
    display: `${dd}/${mm}/${yyyy} · ${hh}:${min}`,
    fileStamp: `${yyyy}-${mm}-${dd}-${hh}h${min}`,
  };
}

function slugifyName(name) {
  const clean = String(name || 'agente')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'agente';
}

function extractDamageTag(entry) {
  if (entry.element) return String(entry.element).trim();
  const lbl = String(entry.label || '');
  const bracket = lbl.match(/\[([^\]]+)\]/);
  if (bracket) return bracket[1].trim();
  const paren = lbl.match(/Dano Extra \(([^)]+)\)/i);
  if (paren) return paren[1].split('·')[0].trim();
  return 'Principal';
}

function wrapTextLines(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Gera o <canvas> em escala 2x com o card completo de recordação da rolagem.
 */
export async function buildRollShareCanvas(overlayRoot, entries, agentInfo = {}, rolledAt = new Date()) {
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const palette = isLight
    ? {
        bg: '#FFFFFF',
        cardBg: '#F4F4F6',
        border: '#D4D4DC',
        text: '#0A0A0A',
        textSub: '#3F3F46',
        textMuted: '#71717A',
        accent: '#C6F432',
        accentText: '#5C7A00',
        onAccent: '#0A0A0A',
        chipBg: '#E4E4EA',
        chipText: '#18181B',
        gold: '#B45309',
        crimson: '#DC2626',
      }
    : {
        bg: '#0A0A0A',
        cardBg: '#121216',
        border: '#27272E',
        text: '#FFFFFF',
        textSub: '#D4D4DC',
        textMuted: '#8E8E9A',
        accent: '#C6F432',
        accentText: '#C6F432',
        onAccent: '#0A0A0A',
        chipBg: '#1C1C22',
        chipText: '#E4E4EC',
        gold: '#F5C542',
        crimson: '#EF4444',
      };

  const W = 680;
  const PAD = 28;
  const INNER_W = W - PAD * 2;
  const HEADER_H = 74;
  const FOOTER_H = 38;
  const CARD_GAP = 16;

  const rawAvatarUrl =
    agentInfo?.portrait_url || agentInfo?.portrait || agentInfo?.avatar || agentInfo?.foto || '';
  const avatarImg = await loadSafeAvatar(rawAvatarUrl);
  const { display: dateDisplay } = formatDateTime(rolledAt);

  // Calcula altura de cada bloco dinamicamente para nunca cortar nada
  const entryLayouts = entries.map((entry, idx) => {
    const stageCanvas = overlayRoot?.querySelector(`canvas[data-dice-canvas="${idx}"]`) || null;
    const hasStage = Boolean(stageCanvas && stageCanvas.width > 0 && stageCanvas.height > 0);
    const dice = Array.isArray(entry.dice) ? entry.dice.slice(0, 16) : [];
    const meta = classifyRollEntry(entry);
    const elementKey = detectElementKey(entry.element, entry.label);

    const stageH = hasStage ? 186 : 0;
    const chipsRows = dice.length ? Math.ceil(dice.length / 8) : 0;
    const chipsH = chipsRows ? chipsRows * 30 + 6 : 0;
    const inscriptionH = meta.inscription ? 24 : 0;
    const cardH = 56 + stageH + (hasStage ? 10 : 0) + chipsH + (chipsH ? 10 : 0) + 64 + inscriptionH + 16;

    return {
      entry,
      idx,
      stageCanvas,
      hasStage,
      stageH,
      dice,
      meta,
      elementKey,
      cardH,
    };
  });

  const dmgEntries = entries.filter(
    (e) => e.type === 'formula' && typeof e.total === 'number' && Number.isFinite(e.total)
  );
  const hasGrandSummary = dmgEntries.length >= 2;
  const summaryH = hasGrandSummary ? 76 : 0;

  const paranormalEntry = entries.find((e) => e?.paranormalOutcome);
  const paranormalOutcome = paranormalEntry?.paranormalOutcome || null;
  const paraH = paranormalOutcome ? (paranormalOutcome.isSevere ? 94 : 78) : 0;

  const totalCardsH =
    entryLayouts.reduce((acc, l) => acc + l.cardH, 0) +
    Math.max(0, entryLayouts.length - 1) * CARD_GAP +
    (hasGrandSummary ? CARD_GAP + summaryH : 0) +
    (paranormalOutcome ? CARD_GAP + paraH : 0);

  const H = PAD + HEADER_H + 18 + totalCardsH + 18 + FOOTER_H + PAD;

  const SCALE = 2;
  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);

  // 1. Fundo principal + moldura
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, W, H);

  drawRoundRect(ctx, 10, 10, W - 20, H - 20, 16);
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Cantoneiras táticas nos 4 cantos (#C6F432)
  const drawCorner = (cx, cy, dx, dy) => {
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'square';
    ctx.beginPath();
    ctx.moveTo(cx + dx * 18, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + dy * 18);
    ctx.stroke();
  };
  drawCorner(10, 10, 1, 1);
  drawCorner(W - 10, 10, -1, 1);
  drawCorner(10, H - 10, 1, -1);
  drawCorner(W - 10, H - 10, -1, -1);

  // 2. Cabeçalho de Recordação (Avatar + Personagem/Jogador + Data/Hora)
  let y = PAD;
  const avatarSize = 54;
  const avatarX = PAD;
  const avatarY = y + 6;

  ctx.save();
  drawRoundRect(ctx, avatarX, avatarY, avatarSize, avatarSize, 10);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.clip();

  if (avatarImg) {
    const scale = Math.max(avatarSize / avatarImg.naturalWidth, avatarSize / avatarImg.naturalHeight);
    const dw = avatarImg.naturalWidth * scale;
    const dh = avatarImg.naturalHeight * scale;
    ctx.drawImage(avatarImg, avatarX + (avatarSize - dw) / 2, avatarY + (avatarSize - dh) / 2, dw, dh);
  } else {
    ctx.fillStyle = palette.accent;
    ctx.fillRect(avatarX, avatarY, avatarSize, avatarSize);
    ctx.fillStyle = palette.onAccent;
    ctx.font = '800 20px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(getInitials(agentInfo?.nome || 'KP'), avatarX + avatarSize / 2, avatarY + avatarSize / 2 + 1);
  }
  ctx.restore();

  drawRoundRect(ctx, avatarX, avatarY, avatarSize, avatarSize, 10);
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 2;
  ctx.stroke();

  const textX = avatarX + avatarSize + 14;
  const agentName = String(agentInfo?.nome || agentInfo?.personagem || 'Agente').trim();
  const playerName = String(agentInfo?.jogador || '').trim();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = palette.text;
  ctx.font = '800 20px "Inter", system-ui, sans-serif';
  ctx.fillText(agentName, textX, avatarY + 5, INNER_W - avatarSize - 170);

  ctx.fillStyle = palette.textMuted;
  ctx.font = '600 12px "Inter", system-ui, sans-serif';
  ctx.fillText(playerName ? `Jogador: ${playerName}` : 'Ficha Ordem Paranormal v1.3', textX, avatarY + 32, INNER_W - avatarSize - 170);

  // Data e Hora à direita
  ctx.textAlign = 'right';
  ctx.fillStyle = palette.accentText;
  ctx.font = '700 11px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(dateDisplay, W - PAD, avatarY + 10);

  ctx.fillStyle = palette.textMuted;
  ctx.font = '600 10px "Inter", system-ui, sans-serif';
  ctx.fillText(entries.length > 1 ? 'SEQUÊNCIA DE COMBATE' : 'REGISTRO DE ROLAGEM', W - PAD, avatarY + 29);

  // Linha divisória do cabeçalho
  y += HEADER_H;
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(W - PAD, y);
  ctx.stroke();

  y += 18;

  // 3. Renderiza cada bloco da rolagem
  for (const layout of entryLayouts) {
    const { entry, stageCanvas, hasStage, stageH, dice, meta, elementKey, cardH } = layout;
    const elemStyle = elementKey ? ELEMENT_CARD_STYLES[elementKey] : null;
    const cardBorder =
      meta.theme === 'gold'
        ? palette.gold
        : meta.theme === 'crimson'
        ? palette.crimson
        : elemStyle
        ? elemStyle.border
        : palette.border;

    // Fundo do card
    drawRoundRect(ctx, PAD, y, INNER_W, cardH, 12);
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = cardBorder;
    ctx.lineWidth = elemStyle || meta.isSpecial ? 1.8 : 1;
    ctx.stroke();

    // Cabeçalho interno do card
    let cy = y + 14;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = elemStyle
      ? isLight
        ? elemStyle.accentLight
        : elemStyle.accent
      : palette.accentText;
    ctx.font = '800 10px "Inter", system-ui, sans-serif';
    ctx.fillText(String(meta.categoryLabel || 'ROLAGEM').toUpperCase(), PAD + 16, cy);

    ctx.fillStyle = palette.text;
    ctx.font = '700 15px "Inter", system-ui, sans-serif';
    ctx.fillText(String(entry.label || 'Rolagem'), PAD + 16, cy + 15, INNER_W - 180);

    // Badges à direita (Elemento + Crítico/Desastre)
    let bx = W - PAD - 16;
    const drawBadgeRight = (text, bg, fg) => {
      ctx.font = '800 10px "Inter", system-ui, sans-serif';
      const tw = ctx.measureText(text).width;
      const bw = tw + 16;
      bx -= bw;
      drawRoundRect(ctx, bx, cy + 4, bw, 20, 999);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + bw / 2, cy + 14.5);
      bx -= 6;
    };

    if (meta.badgeText) {
      const bBg = meta.theme === 'gold' ? '#F5C542' : meta.theme === 'crimson' ? '#DC2626' : palette.accent;
      const bFg = meta.theme === 'crimson' ? '#FFFFFF' : '#0A0A0A';
      drawBadgeRight(meta.badgeText.toUpperCase(), bBg, bFg);
    }
    if (Number(entry.explosionCount) > 0) {
      drawBadgeRight(`★ EXPLOSÃO +${entry.explosionCount}D6`, palette.accent, palette.onAccent);
    }
    if (elementKey && elemStyle) {
      drawBadgeRight((ELEMENT_LABELS[elementKey] || elementKey).toUpperCase(), elemStyle.badgeBg, elemStyle.badgeFg);
    }

    cy += 42;

    // Captura real do canvas 3D
    if (hasStage && stageCanvas) {
      const boxW = INNER_W - 32;
      const aspect = stageCanvas.width / Math.max(1, stageCanvas.height);
      let drawW = stageH * aspect;
      let drawH = stageH;
      if (drawW > boxW) {
        drawW = boxW;
        drawH = boxW / aspect;
      }
      const dx = PAD + 16 + (boxW - drawW) / 2;
      const dy = cy + (stageH - drawH) / 2;
      try {
        ctx.drawImage(stageCanvas, dx, dy, drawW, drawH);
      } catch {
        // Ignora se canvas não disponível
      }
      cy += stageH + 10;
    }

    // Chips individuais dos dados
    if (dice.length) {
      const chipW = 64;
      const chipH = 24;
      const chipGap = 8;
      const perRow = Math.min(8, dice.length);
      const rows = Math.ceil(dice.length / 8);

      for (let r = 0; r < rows; r++) {
        const slice = dice.slice(r * 8, r * 8 + 8);
        const rowW = slice.length * chipW + (slice.length - 1) * chipGap;
        let cx = PAD + (INNER_W - rowW) / 2;

        for (const d of slice) {
          const isChosen = d.kept === true;
          const isDiscarded = d.kept === false;
          const isExploded = Boolean(d.exploded);
          const isExtra = Boolean(d.isExtra);

          ctx.save();
          if (isDiscarded) ctx.globalAlpha = 0.42;
          drawRoundRect(ctx, cx, cy, chipW, chipH, 6);
          ctx.fillStyle = isExploded ? '#F5C542' : isChosen ? palette.accent : palette.chipBg;
          ctx.fill();
          ctx.strokeStyle = isExploded
            ? '#FFE58F'
            : isExtra
            ? palette.accent
            : isChosen
            ? palette.accent
            : palette.border;
          ctx.lineWidth = isExploded || isExtra ? 1.5 : 1;
          ctx.stroke();

          ctx.font = '700 11px "JetBrains Mono", ui-monospace, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = isExploded || isChosen ? '#0A0A0A' : palette.chipText;
          const prefix = isExtra ? `+d${d.sides}` : `d${d.sides}`;
          const label = `${prefix}: ${d.value}${isExploded ? '★' : ''}`;
          ctx.fillText(label, cx + chipW / 2, cy + chipH / 2 + 0.5);

          if (isDiscarded) {
            ctx.strokeStyle = palette.textMuted;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(cx + 8, cy + chipH / 2);
            ctx.lineTo(cx + chipW - 8, cy + chipH / 2);
            ctx.stroke();
          }
          ctx.restore();
          cx += chipW + chipGap;
        }
        cy += chipH + 6;
      }
      cy += 6;
    }

    // Total em destaque + fórmula detalhada
    const totalColor =
      meta.theme === 'gold'
        ? palette.gold
        : meta.theme === 'crimson'
        ? palette.crimson
        : elemStyle
        ? isLight
          ? elemStyle.accentLight
          : elemStyle.accent
        : palette.text;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = totalColor;
    ctx.font = '800 34px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(String(entry.total ?? '—'), W / 2, cy);

    ctx.fillStyle = palette.textSub;
    ctx.font = '500 12px "JetBrains Mono", ui-monospace, monospace';
    const detailLines = wrapTextLines(ctx, entry.detail || '', INNER_W - 40);
    ctx.fillText(detailLines[0] || '', W / 2, cy + 40, INNER_W - 36);

    if (meta.inscription) {
      ctx.fillStyle = totalColor;
      ctx.font = '800 11px "Inter", system-ui, sans-serif';
      ctx.fillText(meta.inscription.toUpperCase(), W / 2, cy + 60);
    }

    y += cardH + CARD_GAP;
  }

  // 4. Bloco de Soma Geral de Dano (se houver 2+ danos)
  if (hasGrandSummary) {
    const grandTotal = dmgEntries.reduce((sum, e) => sum + e.total, 0);
    const breakdown = dmgEntries.map((e) => `${e.total} (${extractDamageTag(e)})`).join(' + ');

    drawRoundRect(ctx, PAD, y, INNER_W, summaryH, 12);
    ctx.fillStyle = isLight ? 'rgba(198, 244, 50, 0.22)' : 'rgba(198, 244, 50, 0.10)';
    ctx.fill();
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = palette.accentText;
    ctx.font = '800 11px "Inter", system-ui, sans-serif';
    ctx.fillText('DANO TOTAL (SOMA GERAL)', PAD + 16, y + 16);

    ctx.fillStyle = palette.textSub;
    ctx.font = '600 12px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(breakdown, PAD + 16, y + 38, INNER_W - 120);

    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = palette.accentText;
    ctx.font = '800 34px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(String(grandTotal), W - PAD - 18, y + summaryH / 2 + 2);

    y += summaryH + CARD_GAP;
  }

  // 4b. Card dedicado do Teste do Paranormal (Ocultismo vs DT)
  if (paranormalOutcome) {
    const passed = Boolean(paranormalOutcome.passed);
    const borderCol = passed ? palette.accent : '#A855F7';
    const bgCol = passed
      ? isLight
        ? 'rgba(198, 244, 50, 0.22)'
        : 'rgba(198, 244, 50, 0.10)'
      : isLight
      ? 'rgba(168, 85, 247, 0.14)'
      : 'rgba(124, 58, 237, 0.16)';
    const badgeBg = passed ? palette.accent : '#A855F7';
    const badgeFg = passed ? palette.onAccent : '#FFFFFF';
    const badgeLabel = passed ? 'RESISTIU' : 'FALHOU';

    drawRoundRect(ctx, PAD, y, INNER_W, paraH, 12);
    ctx.fillStyle = bgCol;
    ctx.fill();
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Badge
    ctx.font = '800 10px "Inter", system-ui, sans-serif';
    const bw = Math.ceil(ctx.measureText(badgeLabel).width) + 18;
    drawRoundRect(ctx, PAD + 16, y + 14, bw, 22, 6);
    ctx.fillStyle = badgeBg;
    ctx.fill();
    ctx.fillStyle = badgeFg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeLabel, PAD + 16 + bw / 2, y + 25.5);

    // Ocultismo X vs DT Y
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = passed ? palette.accentText : isLight ? '#6D28D9' : '#D8B4FE';
    ctx.font = '700 12px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(`Ocultismo ${paranormalOutcome.total} vs DT ${paranormalOutcome.dt}`, W - PAD - 16, y + 25);

    // Mensagem
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = palette.text;
    ctx.font = '600 12px "Inter", system-ui, sans-serif';
    const msg = passed
      ? 'Você suportou o Custo do Paranormal sem perder Sanidade.'
      : `Perde ${paranormalOutcome.costPe} SAN.`;
    ctx.fillText(msg, PAD + 16, y + 46, INNER_W - 32);

    if (paranormalOutcome.isSevere) {
      ctx.fillStyle = isLight ? '#B91C1C' : '#FCA5A5';
      ctx.font = '700 11px "Inter", system-ui, sans-serif';
      ctx.fillText(
        `Falha por 5+: perde ${paranormalOutcome.costPe} SAN permanente (-1 SAN máx.)!`,
        PAD + 16,
        y + 66,
        INNER_W - 32
      );
    }

    y += paraH + CARD_GAP;
  }

  // 5. Rodapé discreto
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = palette.textMuted;
  ctx.font = '700 11px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText('KAISER-OP · Ordem Paranormal', W / 2, H - PAD - 12);

  return canvas;
}

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Não foi possível gerar o arquivo PNG.'));
    }, 'image/png');
  });
}

export async function exportRollCardPng(overlayRoot, entries, agentInfo = {}) {
  const now = new Date();
  const canvas = await buildRollShareCanvas(overlayRoot, entries, agentInfo, now);
  const blob = await canvasToBlob(canvas);
  const { fileStamp } = formatDateTime(now);
  const filename = `kaiser-op-${slugifyName(agentInfo?.nome)}-${fileStamp}.png`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return filename;
}

export function canCopyImageToClipboard() {
  return Boolean(
    typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === 'function' &&
      typeof window !== 'undefined' &&
      typeof window.ClipboardItem === 'function'
  );
}

export async function copyRollCardToClipboard(overlayRoot, entries, agentInfo = {}) {
  if (!canCopyImageToClipboard()) {
    throw new Error('Seu navegador não suporta copiar imagens diretamente para a área de transferência.');
  }
  const canvas = await buildRollShareCanvas(overlayRoot, entries, agentInfo, new Date());
  const blob = await canvasToBlob(canvas);
  await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })]);
  return true;
}
