/**
 * Motor de Áudio Real (MP3) para Dados 3D — Web Audio API + Fallback HTMLAudioElement
 * - Pré-carrega os 4 MP3s em memória (`assets/sounds/*.mp3`) para reprodução com zero latência.
 * - Sincroniza `dice-roll.mp3` (offset ~1.2s) com a animação 3D e faz fade-out suave (~120ms)
 *   exatamente quando o dado assenta.
 * - Toca `dice-result.mp3`, `dice-crit.mp3` e `dice-fumble.mp3` com volumes equilibrados.
 * - Respeita Mute/Unmute persistido no localStorage e cancela tudo em `stopAllDiceSounds()`.
 */

const SOUND_STORAGE_KEY = 'kaiser_op_sound';

const SOUND_URLS = {
  roll: './assets/sounds/dice-roll.mp3?v=2',
  result: './assets/sounds/dice-result.mp3?v=3',
  crit: './assets/sounds/dice-crit.mp3?v=2',
  fumble: './assets/sounds/dice-fumble.mp3?v=2',
};

const SOUND_VOLUMES = {
  roll: 0.65,
  result: 0.62,
  crit: 0.72,
  fumble: 0.70,
};

let audioCtx = null;
const rawArrayBuffers = new Map();
const decodedBuffers = new Map();
const loadingPromises = new Map();

const activeSources = new Set();
const activeHtmlAudios = new Set();
let activeRollHandle = null; // { stopWithFade(ms), stopNow() }

export function isSoundEnabled() {
  try {
    const raw = localStorage.getItem(SOUND_STORAGE_KEY);
    if (raw === null) return true; // Ligado por padrão
    return raw !== 'false' && raw !== '0';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled) {
  const next = Boolean(enabled);
  try {
    localStorage.setItem(SOUND_STORAGE_KEY, next ? 'true' : 'false');
  } catch {
    // Ignora falha de storage
  }
  if (!next) {
    stopAllDiceSounds();
  }
  return next;
}

export function toggleSoundEnabled() {
  return setSoundEnabled(!isSoundEnabled());
}

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  try {
    if (!audioCtx) {
      audioCtx = new Ctor();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

async function fetchRawSound(key) {
  if (rawArrayBuffers.has(key)) return rawArrayBuffers.get(key);
  const url = SOUND_URLS[key];
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    rawArrayBuffers.set(key, buf);
    return buf;
  } catch {
    return null;
  }
}

async function ensureDecoded(key) {
  if (decodedBuffers.has(key)) return decodedBuffers.get(key);
  if (loadingPromises.has(key)) return loadingPromises.get(key);

  const task = (async () => {
    const raw = await fetchRawSound(key);
    if (!raw) return null;
    const ctx = getAudioContext();
    if (!ctx) return null;
    try {
      // slice(0) evita detached ArrayBuffer em decodificações repetidas
      const audioBuffer = await ctx.decodeAudioData(raw.slice(0));
      decodedBuffers.set(key, audioBuffer);
      return audioBuffer;
    } catch {
      return null;
    } finally {
      loadingPromises.delete(key);
    }
  })();

  loadingPromises.set(key, task);
  return task;
}

/**
 * Pré-carrega os 4 arquivos MP3 em memória (pode ser chamado no boot da página).
 */
export function preloadDiceSounds() {
  for (const key of Object.keys(SOUND_URLS)) {
    void fetchRawSound(key);
  }
}

function playFallbackHtmlAudio(key, { offsetSec = 0, volume = 0.65, isRoll = false } = {}) {
  try {
    const el = new Audio(SOUND_URLS[key]);
    el.volume = Math.max(0, Math.min(1, volume));
    if (offsetSec > 0) {
      const applyOffset = () => {
        try {
          if (el.duration && offsetSec < el.duration - 0.1) {
            el.currentTime = offsetSec;
          }
        } catch {
          // Ignora
        }
      };
      if (el.readyState >= 1) applyOffset();
      else el.addEventListener('loadedmetadata', applyOffset, { once: true });
    }

    activeHtmlAudios.add(el);
    el.addEventListener(
      'ended',
      () => {
        activeHtmlAudios.delete(el);
      },
      { once: true }
    );
    el.play().catch(() => {
      activeHtmlAudios.delete(el);
    });

    if (isRoll) {
      let fadeTimer = null;
      const stopNow = () => {
        if (fadeTimer) {
          clearInterval(fadeTimer);
          fadeTimer = null;
        }
        try {
          el.pause();
          el.currentTime = 0;
        } catch {
          // Ignora
        }
        activeHtmlAudios.delete(el);
      };
      const stopWithFade = (fadeMs = 120) => {
        const steps = 6;
        const stepMs = Math.max(15, Math.round(fadeMs / steps));
        const startVol = el.volume;
        let step = 0;
        fadeTimer = setInterval(() => {
          step += 1;
          const nextVol = Math.max(0, startVol * (1 - step / steps));
          try {
            el.volume = nextVol;
          } catch {
            // Ignora
          }
          if (step >= steps) stopNow();
        }, stepMs);
      };
      activeRollHandle = { stopWithFade, stopNow };
    }
  } catch {
    // Fallback silencioso
  }
}

function playWebAudioBuffer(ctx, buffer, { offsetSec = 0, volume = 0.65, maxDurationSec = null, isRoll = false } = {}) {
  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const gain = ctx.createGain();
  const now = ctx.currentTime;
  const safeOffset = Math.max(0, Math.min(offsetSec, Math.max(0, buffer.duration - 0.15)));

  gain.gain.setValueAtTime(Math.max(0.0001, volume), now);
  source.connect(gain);
  gain.connect(ctx.destination);

  activeSources.add(source);
  source.onended = () => {
    activeSources.delete(source);
    if (isRoll && activeRollHandle?.source === source) {
      activeRollHandle = null;
    }
  };

  if (maxDurationSec && maxDurationSec > 0.15) {
    const fadeStart = now + Math.max(0.05, maxDurationSec - 0.12);
    gain.gain.setValueAtTime(volume, fadeStart);
    gain.gain.linearRampToValueAtTime(0.0001, now + maxDurationSec);
    source.start(now, safeOffset, maxDurationSec + 0.03);
  } else {
    source.start(now, safeOffset);
  }

  if (isRoll) {
    const stopNow = () => {
      try {
        source.stop();
      } catch {
        // Já parado
      }
      activeSources.delete(source);
      if (activeRollHandle?.source === source) activeRollHandle = null;
    };
    const stopWithFade = (fadeMs = 120) => {
      const t = ctx.currentTime;
      const fadeSec = Math.max(0.04, fadeMs / 1000);
      try {
        gain.gain.cancelScheduledValues(t);
        gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value || volume), t);
        gain.gain.linearRampToValueAtTime(0.0001, t + fadeSec);
        source.stop(t + fadeSec + 0.02);
      } catch {
        stopNow();
      }
      if (activeRollHandle?.source === source) activeRollHandle = null;
    };
    activeRollHandle = { source, stopWithFade, stopNow };
  }
}

export function fadeOutDiceRoll(fadeMs = 120) {
  if (activeRollHandle) {
    const handle = activeRollHandle;
    activeRollHandle = null;
    handle.stopWithFade(fadeMs);
  }
}

export function stopAllDiceSounds() {
  if (activeRollHandle) {
    const handle = activeRollHandle;
    activeRollHandle = null;
    handle.stopNow();
  }
  for (const src of activeSources) {
    try {
      src.stop();
    } catch {
      // Já encerrado
    }
  }
  activeSources.clear();

  for (const el of activeHtmlAudios) {
    try {
      el.pause();
      el.currentTime = 0;
    } catch {
      // Ignora
    }
  }
  activeHtmlAudios.clear();
}

export const stopAll = stopAllDiceSounds;

function triggerSound(key, { offsetSec = 0, maxDurationSec = null, isRoll = false } = {}) {
  if (!isSoundEnabled()) return;
  const volume = SOUND_VOLUMES[key] ?? 0.65;
  const ctx = getAudioContext();

  if (ctx && decodedBuffers.has(key)) {
    playWebAudioBuffer(ctx, decodedBuffers.get(key), { offsetSec, volume, maxDurationSec, isRoll });
    return;
  }

  if (ctx) {
    void ensureDecoded(key).then((buf) => {
      if (!isSoundEnabled()) return;
      if (buf) {
        playWebAudioBuffer(ctx, buf, { offsetSec, volume, maxDurationSec, isRoll });
      } else {
        playFallbackHtmlAudio(key, { offsetSec, volume, isRoll });
      }
    });
    return;
  }

  playFallbackHtmlAudio(key, { offsetSec, volume, isRoll });
}

/**
 * 1. Rolagem dos dados na mesa (`dice-roll.mp3` tocando do 0.0s, já cortado).
 */
export function playDiceRoll({ durationMs = 1150 } = {}) {
  if (!isSoundEnabled()) return;
  fadeOutDiceRoll(80);
  const maxDurationSec = Math.max(0.7, Math.min(2.1, ((Number(durationMs) || 1150) + 180) / 1000));
  triggerSound('roll', { offsetSec: 0, maxDurationSec, isRoll: true });
}

/**
 * 2. Resultado normal revelado (`dice-result.mp3`).
 */
export function playResult() {
  if (!isSoundEnabled()) return;
  fadeOutDiceRoll(100);
  triggerSound('result');
}

/**
 * 3. Sucesso Crítico / 20 Natural (`dice-crit.mp3`).
 */
export function playCritical() {
  if (!isSoundEnabled()) return;
  fadeOutDiceRoll(100);
  triggerSound('crit');
}

/**
 * 4. Falha Crítica / Desastre 1 Natural (`dice-fumble.mp3`).
 */
export function playFumble() {
  if (!isSoundEnabled()) return;
  fadeOutDiceRoll(100);
  triggerSound('fumble');
}
