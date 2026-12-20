/**
 * Temas Elementais 3D + Efeitos Visuais (VFX) ao redor do Card de Rolagem — Ordem Paranormal v1.3
 * Suporta: Morte, Sangue, Conhecimento (24 sigilos dourados reais), Energia e Medo.
 */

function normText(v) {
  return String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Detecta o elemento paranormal a partir de um campo explícito ou do label da rolagem.
 */
export function detectElementKey(explicitElement, label = '') {
  const sources = [explicitElement, label];
  for (const src of sources) {
    const t = normText(src);
    if (!t) continue;
    if (/\bconhecimento\b/.test(t)) return 'conhecimento';
    if (/\benergia\b/.test(t)) return 'energia';
    if (/\bmorte\b/.test(t)) return 'morte';
    if (/\bsangue\b/.test(t)) return 'sangue';
    if (/\bmedo\b/.test(t)) return 'medo';
  }
  return null;
}

export const ELEMENT_LABELS = {
  morte: 'Morte',
  sangue: 'Sangue',
  conhecimento: 'Conhecimento',
  energia: 'Energia',
  medo: 'Medo',
};

/**
 * Paletas de material 3D dos dados por elemento.
 */
export const ELEMENT_DICE_PALETTES = {
  morte: {
    base: [13, 13, 16],
    diff: [26, 26, 32],
    rim: [42, 42, 52],
    spec: [110, 110, 125],
    edge: 'rgba(138, 138, 152, 0.78)',
    glowInner: 'rgba(122, 122, 138, 0.34)',
    glowOuter: 'rgba(15, 15, 22, 0)',
    numColor: [248, 248, 252],
    numShadow: 'rgba(0, 0, 0, 0.85)',
  },
  sangue: {
    base: [118, 6, 24],
    diff: [88, 16, 28],
    rim: [95, 14, 28],
    spec: [130, 55, 65],
    edge: 'rgba(255, 46, 76, 0.85)',
    glowInner: 'rgba(220, 20, 60, 0.36)',
    glowOuter: 'rgba(139, 0, 24, 0)',
    numColor: [255, 240, 243],
    numShadow: 'rgba(42, 0, 8, 0.82)',
  },
  conhecimento: {
    base: [176, 124, 16],
    diff: [84, 72, 24],
    rim: [78, 60, 14],
    spec: [120, 108, 62],
    edge: 'rgba(255, 229, 143, 0.92)',
    glowInner: 'rgba(245, 197, 66, 0.38)',
    glowOuter: 'rgba(200, 146, 20, 0)',
    numColor: [10, 10, 10],
    numShadow: 'rgba(255, 236, 168, 0.55)',
  },
  energia: {
    base: [78, 20, 150],
    diff: [82, 34, 105],
    rim: [95, 36, 125],
    spec: [145, 95, 175],
    edge: 'rgba(216, 132, 252, 0.90)',
    glowInner: 'rgba(168, 85, 247, 0.38)',
    glowOuter: 'rgba(91, 25, 168, 0)',
    numColor: [252, 245, 255],
    numShadow: 'rgba(28, 4, 58, 0.85)',
  },
  medo: {
    base: [195, 200, 212],
    diff: [52, 54, 58],
    rim: [45, 48, 56],
    spec: [80, 82, 88],
    edge: 'rgba(255, 255, 255, 0.95)',
    glowInner: 'rgba(229, 231, 235, 0.40)',
    glowOuter: 'rgba(229, 231, 235, 0)',
    numColor: [10, 10, 14],
    numShadow: 'rgba(255, 255, 255, 0.65)',
  },
};

/* ==================== PRÉ-CARREGAMENTO DOS 24 SIGILOS DO CONHECIMENTO ==================== */

const SIGIL_COUNT = 24;
let sigilImages = null;

function getSigilImages() {
  if (sigilImages) return sigilImages;
  sigilImages = [];
  for (let i = 1; i <= SIGIL_COUNT; i++) {
    const img = new Image();
    const num = String(i).padStart(2, '0');
    img.src = `./assets/sigilos/sigilo-${num}.png`;
    sigilImages.push(img);
  }
  return sigilImages;
}

/* ==================== MONTADOR DE VFX AO REDOR DO CARD ==================== */

const MORTE_SPIRAL_SVG = `
  <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" aria-hidden="true">
    <path d="M50 50
      C50 45, 56 44, 58 49
      C61 56, 53 63, 46 61
      C36 58, 34 45, 40 37
      C48 27, 63 28, 70 38
      C78 51, 72 69, 58 76
      C41 84, 22 73, 18 55
      C13 34, 28 14, 50 12
      C74 10, 91 30, 89 54" />
  </svg>
`;

/**
 * Monta uma camada de VFX elemental (`pointer-events: none`) ao redor do card `.dice-entry`.
 * Retorna `{ destroy() }` que limpa imediatamente `requestAnimationFrame` e DOM.
 */
export function mountElementVfxLayer(entryEl, elementKey, { reducedMotion = false } = {}) {
  if (!entryEl || !elementKey || !ELEMENT_DICE_PALETTES[elementKey]) {
    return { destroy() {} };
  }

  // Remove camada anterior se existir
  entryEl.querySelectorAll('.dice-vfx-layer').forEach((n) => n.remove());

  const layer = document.createElement('div');
  layer.className = `dice-vfx-layer vfx-${elementKey}`;
  layer.setAttribute('aria-hidden', 'true');

  let rafId = null;
  let destroyed = false;

  // Espirais SVG giratórias nos cantos para Morte
  if (elementKey === 'morte') {
    layer.innerHTML = `
      <span class="vfx-morte-spiral vfx-morte-tl">${MORTE_SPIRAL_SVG}</span>
      <span class="vfx-morte-spiral vfx-morte-br">${MORTE_SPIRAL_SVG}</span>
    `;
  }

  const canvas = document.createElement('canvas');
  canvas.className = 'dice-vfx-canvas';
  layer.appendChild(canvas);
  entryEl.insertBefore(layer, entryEl.firstChild);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      destroy() {
        layer.remove();
      },
    };
  }

  let width = 320;
  let height = 240;

  const resize = () => {
    if (!entryEl.isConnected) return;
    const rect = entryEl.getBoundingClientRect();
    width = Math.max(120, Math.round(rect.width || 320));
    height = Math.max(100, Math.round(rect.height || 240));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();

  // --- Estado das partículas por elemento ---
  const particles = [];

  if (elementKey === 'conhecimento') {
    const imgs = getSigilImages();
    const count = reducedMotion ? 8 : 16;
    for (let i = 0; i < count; i++) {
      // Distribui preferencialmente nas bordas laterais e periferia para não poluir o centro
      const onLeft = i % 2 === 0;
      const x = onLeft
        ? 8 + Math.random() * Math.max(40, width * 0.24)
        : width - 8 - Math.random() * Math.max(40, width * 0.24);
      particles.push({
        x,
        y: Math.random() * height,
        size: 16 + Math.random() * 14,
        vy: -(16 + Math.random() * 24),
        vx: (Math.random() - 0.5) * 8,
        alpha: 0.25 + Math.random() * 0.55,
        sigilIdx: Math.floor(Math.random() * imgs.length),
        swapTimer: 0.25 + Math.random() * 0.55,
        rot: (Math.random() - 0.5) * 0.35,
      });
    }
  } else if (elementKey === 'sangue') {
    const drips = reducedMotion ? 10 : 18;
    for (let i = 0; i < drips; i++) {
      particles.push({
        x: 10 + Math.random() * Math.max(20, width - 20),
        y: -Math.random() * 40,
        len: 14 + Math.random() * 34,
        maxLen: 26 + Math.random() * 58,
        speed: 14 + Math.random() * 26,
        radius: 2 + Math.random() * 2.4,
        alpha: 0.45 + Math.random() * 0.4,
        falling: false,
        dropY: 0,
      });
    }
  } else if (elementKey === 'morte') {
    const motes = reducedMotion ? 10 : 22;
    for (let i = 0; i < motes; i++) {
      particles.push({
        x: Math.random() * width,
        y: Math.random() * height,
        r: 1.5 + Math.random() * 3.5,
        vy: -(8 + Math.random() * 18),
        vx: (Math.random() - 0.5) * 10,
        alpha: 0.25 + Math.random() * 0.45,
        dark: Math.random() > 0.35,
      });
    }
  } else if (elementKey === 'energia') {
    // Raios elétricos + faíscas
    const sparks = reducedMotion ? 8 : 20;
    for (let i = 0; i < sparks; i++) {
      particles.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 60,
        vy: (Math.random() - 0.5) * 60,
        life: Math.random(),
        size: 1.2 + Math.random() * 2.2,
      });
    }
  } else if (elementKey === 'medo') {
    const wisps = reducedMotion ? 8 : 16;
    for (let i = 0; i < wisps; i++) {
      particles.push({
        x: Math.random() * width,
        y: Math.random() * height,
        r: 2 + Math.random() * 4,
        vy: -(6 + Math.random() * 12),
        vx: (Math.random() - 0.5) * 8,
        alpha: 0.18 + Math.random() * 0.35,
      });
    }
  }

  let bolts = [];
  let boltTimer = 0;

  const spawnBolt = () => {
    // Arco elétrico ao longo de uma das 4 bordas do card
    const side = Math.floor(Math.random() * 4);
    let x0, y0, x1, y1;
    if (side === 0) {
      // Topo
      x0 = Math.random() * width * 0.6;
      x1 = x0 + 60 + Math.random() * Math.min(180, width * 0.45);
      y0 = 4 + Math.random() * 14;
      y1 = 4 + Math.random() * 18;
    } else if (side === 1) {
      // Base
      x0 = Math.random() * width * 0.6;
      x1 = x0 + 60 + Math.random() * Math.min(180, width * 0.45);
      y0 = height - 4 - Math.random() * 14;
      y1 = height - 4 - Math.random() * 18;
    } else if (side === 2) {
      // Esquerda
      x0 = 4 + Math.random() * 16;
      x1 = 4 + Math.random() * 18;
      y0 = Math.random() * height * 0.55;
      y1 = y0 + 50 + Math.random() * Math.min(140, height * 0.45);
    } else {
      // Direita
      x0 = width - 4 - Math.random() * 16;
      x1 = width - 4 - Math.random() * 18;
      y0 = Math.random() * height * 0.55;
      y1 = y0 + 50 + Math.random() * Math.min(140, height * 0.45);
    }

    const segs = 6;
    const pts = [{ x: x0, y: y0 }];
    for (let s = 1; s < segs; s++) {
      const t = s / segs;
      pts.push({
        x: x0 + (x1 - x0) * t + (Math.random() - 0.5) * 18,
        y: y0 + (y1 - y0) * t + (Math.random() - 0.5) * 18,
      });
    }
    pts.push({ x: x1, y: y1 });
    bolts.push({ pts, ttl: 0.12 + Math.random() * 0.14, maxTtl: 0.24 });
  };

  let lastTs = performance.now();

  const renderFrame = (now) => {
    if (destroyed || !entryEl.isConnected) return;
    const dt = Math.min(0.05, Math.max(0.008, (now - lastTs) / 1000));
    lastTs = now;

    // Reajusta se o card expandiu/mudou de altura
    const rect = entryEl.getBoundingClientRect();
    if (Math.abs(rect.width - width) > 8 || Math.abs(rect.height - height) > 8) {
      resize();
    }

    ctx.clearRect(0, 0, width, height);

    if (elementKey === 'conhecimento') {
      const imgs = getSigilImages();
      ctx.save();
      ctx.shadowColor = 'rgba(245, 197, 66, 0.85)';
      ctx.shadowBlur = 10;
      for (const p of particles) {
        if (!reducedMotion) {
          p.y += p.vy * dt;
          p.x += p.vx * dt;
          p.swapTimer -= dt;
          if (p.swapTimer <= 0) {
            p.sigilIdx = Math.floor(Math.random() * imgs.length);
            p.swapTimer = 0.28 + Math.random() * 0.45;
          }
          if (p.y < -p.size) {
            p.y = height + p.size * 0.5;
            const onLeft = Math.random() < 0.5;
            p.x = onLeft
              ? 8 + Math.random() * Math.max(40, width * 0.24)
              : width - 8 - Math.random() * Math.max(40, width * 0.24);
          }
        }
        const img = imgs[p.sigilIdx];
        if (img && img.complete && img.naturalWidth > 0) {
          const edgeFade = Math.min(1, p.y / 36, (height - p.y) / 36);
          ctx.globalAlpha = Math.max(0, p.alpha * Math.max(0.15, edgeFade));
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.drawImage(img, -p.size / 2, -p.size / 2, p.size, p.size);
          ctx.restore();
        }
      }
      ctx.restore();
    } else if (elementKey === 'sangue') {
      ctx.save();
      for (const d of particles) {
        if (!reducedMotion) {
          if (!d.falling) {
            d.len += d.speed * dt;
            if (d.len >= d.maxLen) {
              d.falling = true;
              d.dropY = d.len;
            }
          } else {
            d.dropY += d.speed * 2.4 * dt;
            d.len = Math.max(8, d.len - d.speed * 0.6 * dt);
            if (d.dropY > height + 16) {
              d.x = 10 + Math.random() * Math.max(20, width - 20);
              d.len = 6 + Math.random() * 14;
              d.maxLen = 24 + Math.random() * 54;
              d.falling = false;
              d.dropY = 0;
            }
          }
        }
        // Filete escorrendo da borda superior
        const grad = ctx.createLinearGradient(d.x, 0, d.x, d.len);
        grad.addColorStop(0, `rgba(139, 0, 24, ${(d.alpha * 0.9).toFixed(2)})`);
        grad.addColorStop(1, `rgba(220, 20, 56, ${d.alpha.toFixed(2)})`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = d.radius * 1.15;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(d.x, 0);
        ctx.lineTo(d.x, d.len);
        ctx.stroke();

        // Gota na ponta ou caindo
        const gy = d.falling ? d.dropY : d.len;
        ctx.fillStyle = `rgba(230, 24, 62, ${d.alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(d.x, gy, d.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (elementKey === 'morte') {
      ctx.save();
      for (const p of particles) {
        if (!reducedMotion) {
          p.y += p.vy * dt;
          p.x += p.vx * dt;
          if (p.y < -8) {
            p.y = height + 8;
            p.x = Math.random() * width;
          }
        }
        ctx.fillStyle = p.dark
          ? `rgba(18, 18, 24, ${p.alpha.toFixed(2)})`
          : `rgba(138, 138, 152, ${(p.alpha * 0.75).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (elementKey === 'energia') {
      if (!reducedMotion) {
        boltTimer -= dt;
        if (boltTimer <= 0) {
          spawnBolt();
          if (Math.random() < 0.45) spawnBolt();
          boltTimer = 0.09 + Math.random() * 0.16;
        }
      } else if (bolts.length === 0) {
        spawnBolt();
        spawnBolt();
      }

      // Desenha arcos elétricos
      ctx.save();
      bolts = bolts.filter((b) => {
        if (!reducedMotion) b.ttl -= dt;
        if (b.ttl <= 0) return false;
        const ratio = Math.min(1, b.ttl / b.maxTtl);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';

        // Halo roxo-neon
        ctx.strokeStyle = `rgba(168, 85, 247, ${(ratio * 0.85).toFixed(2)})`;
        ctx.shadowColor = '#C084FC';
        ctx.shadowBlur = 12;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(b.pts[0].x, b.pts[0].y);
        for (let i = 1; i < b.pts.length; i++) ctx.lineTo(b.pts[i].x, b.pts[i].y);
        ctx.stroke();

        // Núcleo branco/lilás
        ctx.strokeStyle = `rgba(248, 232, 255, ${(ratio * 0.95).toFixed(2)})`;
        ctx.shadowBlur = 4;
        ctx.lineWidth = 1.2;
        ctx.stroke();
        return true;
      });

      // Faíscas lilás
      ctx.shadowBlur = 6;
      ctx.shadowColor = '#E879F9';
      for (const s of particles) {
        if (!reducedMotion) {
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.life -= dt * 1.4;
          if (s.life <= 0) {
            const edge = Math.floor(Math.random() * 4);
            s.x = edge === 2 ? 6 : edge === 3 ? width - 6 : Math.random() * width;
            s.y = edge === 0 ? 6 : edge === 1 ? height - 6 : Math.random() * height;
            s.vx = (Math.random() - 0.5) * 70;
            s.vy = (Math.random() - 0.5) * 70;
            s.life = 0.4 + Math.random() * 0.6;
          }
        }
        ctx.fillStyle = `rgba(232, 121, 249, ${(s.life * 0.85).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (elementKey === 'medo') {
      ctx.save();
      ctx.shadowColor = 'rgba(255, 255, 255, 0.7)';
      ctx.shadowBlur = 10;
      for (const p of particles) {
        if (!reducedMotion) {
          p.y += p.vy * dt;
          p.x += p.vx * dt;
          if (p.y < -10) {
            p.y = height + 10;
            p.x = Math.random() * width;
          }
        }
        ctx.fillStyle = `rgba(229, 231, 235, ${p.alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (!reducedMotion && !destroyed) {
      rafId = requestAnimationFrame(renderFrame);
    }
  };

  if (reducedMotion) {
    renderFrame(performance.now());
  } else {
    rafId = requestAnimationFrame(renderFrame);
  }

  return {
    destroy() {
      destroyed = true;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      layer.remove();
    },
  };
}
