/**
 * Utilitário Seguro de Imagem + Modal de Recorte Quadrado (Crop 1:1)
 * - Aceita exclusivamente PNG, JPEG e WebP (verificação de MIME, tamanho, magic bytes e decodificação real).
 * - Reutiliza ALLOWED_IMAGE_MIME_TYPES, MAX_DATA_URL_LENGTH e sanitizeImageUrl() de sanitize.js.
 * - Protege confirmação/salvamento com runWithButtonLock() + runWithKeyLock().
 * - Só fecha o modal e exibe sucesso após confirmação real da persistência.
 */

import { runWithButtonLock, runWithKeyLock } from './asyncLock.js';
import { closeModal, getInitials, openModal, showErrorToast } from './modal.js';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_DATA_URL_LENGTH,
  sanitizeImageUrl,
} from './sanitize.js';

export const MAX_UPLOAD_FILE_BYTES = 5 * 1024 * 1024; // 5 MB antes do recorte 300x300
const ACCEPTED_ATTR = ALLOWED_IMAGE_MIME_TYPES.join(',');

export function showNoticeToast(title, detail, isError = false, durationMs = 2500) {
  if (isError) {
    showErrorToast(detail, title);
    return;
  }

  const stack = document.getElementById('toast-stack');
  if (!stack) return;

  const toast = document.createElement('div');
  toast.className = 'roll-toast';
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');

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
  titleEl.textContent = String(title || '');

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'toast-close-btn';
  closeBtn.setAttribute('aria-label', 'Fechar notificação');
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', dismiss);

  head.appendChild(titleEl);
  head.appendChild(closeBtn);

  const body = document.createElement('div');
  body.style.fontSize = '12px';
  body.style.color = 'var(--color-text-secondary)';
  body.textContent = String(detail || '');

  toast.appendChild(head);
  toast.appendChild(body);
  stack.appendChild(toast);

  while (stack.children.length > 3) {
    stack.removeChild(stack.firstChild);
  }

  setTimeout(dismiss, Math.max(1200, Number(durationMs) || 2500));
}

/**
 * Verifica os magic bytes do arquivo para impedir falsificação de MIME/extensão.
 */
async function hasValidRasterMagicBytes(file) {
  if (typeof file.slice !== 'function') return false;
  const headerBuf = await file.slice(0, 12).arrayBuffer();
  const b = new Uint8Array(headerBuf);
  if (b.length < 4) return false;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const isPng =
    b.length >= 8 &&
    b[0] === 0x89 &&
    b[1] === 0x50 &&
    b[2] === 0x4e &&
    b[3] === 0x47 &&
    b[4] === 0x0d &&
    b[5] === 0x0a &&
    b[6] === 0x1a &&
    b[7] === 0x0a;

  // JPEG: FF D8 FF
  const isJpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

  // WebP: RIFF....WEBP
  const isWebp =
    b.length >= 12 &&
    b[0] === 0x52 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x46 &&
    b[8] === 0x57 &&
    b[9] === 0x45 &&
    b[10] === 0x42 &&
    b[11] === 0x50;

  return isPng || isJpeg || isWebp;
}

/**
 * Valida MIME permitido, tamanho, magic bytes e lê o arquivo como Data URL.
 */
export async function readFileAsDataUrl(file) {
  if (!file || typeof file !== 'object') {
    throw new Error('Selecione um arquivo de imagem válido (PNG, JPEG ou WebP).');
  }

  const mime = String(file.type || '').toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(mime)) {
    throw new Error('Formato não permitido. Utilize apenas imagens PNG, JPEG ou WebP.');
  }

  if (typeof file.size !== 'number' || file.size <= 0) {
    throw new Error('Arquivo de imagem vazio ou inválido.');
  }

  if (file.size > MAX_UPLOAD_FILE_BYTES) {
    throw new Error('A imagem selecionada excede o limite de 5 MB.');
  }

  const validMagic = await hasValidRasterMagicBytes(file);
  if (!validMagic) {
    throw new Error('Conteúdo de imagem inválido ou incompatível com PNG, JPEG ou WebP.');
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo de imagem.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        reject(new Error('Arquivo de imagem inválido ou sem dimensões válidas.'));
        return;
      }
      resolve(img);
    };
    img.onerror = () => reject(new Error('Arquivo de imagem inválido ou corrompido.'));
    img.src = src;
  });
}

/**
 * Renderiza o preview no container sem interpolar URLs em innerHTML.
 */
function renderSafePreviewInto(box, rawUrl, agentName) {
  box.textContent = '';
  const safeUrl = sanitizeImageUrl(rawUrl);
  if (safeUrl) {
    const img = document.createElement('img');
    img.src = safeUrl;
    img.alt = String(agentName || 'Agente');
    img.style.width = '100%';
    img.style.height = '100%';
    img.style.objectFit = 'cover';
    box.appendChild(img);
  } else {
    box.textContent = getInitials(agentName);
  }
}

/**
 * Exporta canvas 300x300 em WebP ou JPEG respeitando MAX_DATA_URL_LENGTH e sanitizeImageUrl().
 */
export function exportSafeCroppedDataUrl(loadedImg, sx, sy, sSize, outputSize = 300) {
  const canvas = document.createElement('canvas');
  canvas.width = outputSize;
  canvas.height = outputSize;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, outputSize, outputSize);
  ctx.drawImage(loadedImg, sx, sy, sSize, sSize, 0, 0, outputSize, outputSize);

  const qualities = [0.88, 0.76, 0.62];
  for (const q of qualities) {
    const webp = canvas.toDataURL('image/webp', q);
    if (webp.startsWith('data:image/webp;base64,')) {
      const safe = sanitizeImageUrl(webp);
      if (safe && safe.length <= MAX_DATA_URL_LENGTH) {
        return safe;
      }
    }
  }

  // Fallback que preserva transparência (PNG) antes de recorrer a JPEG
  const pngCandidate = canvas.toDataURL('image/png');
  const safePng = sanitizeImageUrl(pngCandidate);
  if (safePng && safePng.length <= MAX_DATA_URL_LENGTH) {
    return safePng;
  }

  for (const q of qualities) {
    const jpeg = canvas.toDataURL('image/jpeg', q);
    const safe = sanitizeImageUrl(jpeg);
    if (safe && safe.length <= MAX_DATA_URL_LENGTH) {
      return safe;
    }
  }

  throw new Error(
    `A imagem recortada excedeu o limite máximo permitido (${MAX_DATA_URL_LENGTH} caracteres). Tente outra imagem.`
  );
}

/**
 * Abre o modal "Imagem" com recorte quadrado 1:1 arrastável e redimensionável.
 */
export async function openImageCropModal(
  file,
  { onConfirm, onCancel = null, isStale = () => false, stacked = false } = {}
) {
  let srcUrl;
  let loadedImg;
  try {
    srcUrl = await readFileAsDataUrl(file);
    loadedImg = await loadImage(srcUrl);
  } catch (err) {
    showErrorToast(err.message || 'Não foi possível carregar a imagem.', 'Erro na Imagem');
    return false;
  }

  if (isStale()) return false;

  const OUTPUT_SIZE = 300;
  const MIN_BOX = 48;

  const bodyHtml = `
      <div class="crop-stage" id="crop-stage">
        <div class="crop-img-wrap" id="crop-img-wrap">
          <img id="crop-source-img" alt="Pré-visualização para recorte" draggable="false" />
          <div class="crop-selection" id="crop-selection" role="application" aria-label="Área de recorte 1:1">
            <span class="crop-handle" data-handle="nw"></span>
            <span class="crop-handle" data-handle="n"></span>
            <span class="crop-handle" data-handle="ne"></span>
            <span class="crop-handle" data-handle="e"></span>
            <span class="crop-handle" data-handle="se"></span>
            <span class="crop-handle" data-handle="s"></span>
            <span class="crop-handle" data-handle="sw"></span>
            <span class="crop-handle" data-handle="w"></span>
          </div>
        </div>
      </div>
      <input type="file" id="crop-rechoose-input" accept="${ACCEPTED_ATTR}" class="hidden" />
    `;
  const footerHtml = `
      <div style="display:flex; align-items:center; justify-content:center; gap:14px; width:100%; flex-wrap:wrap">
        <button type="button" class="btn btn-ghost" id="btn-crop-rechoose" style="color:var(--color-text)">Escolher outra imagem</button>
        <button type="button" class="btn btn-primary" id="btn-crop-confirm">Confirmar</button>
      </div>
    `;

  let stackedBackdrop = null;
  const closeSelf = () => {
    if (stackedBackdrop) {
      stackedBackdrop.remove();
      stackedBackdrop = null;
    } else {
      closeModal();
    }
  };

  const mountCrop = (el) => {
      const wrap = el.querySelector('#crop-img-wrap');
      const imgEl = el.querySelector('#crop-source-img');
      const box = el.querySelector('#crop-selection');
      const rechooseInput = el.querySelector('#crop-rechoose-input');
      const confirmBtn = el.querySelector('#btn-crop-confirm');

      imgEl.src = srcUrl;

      const crop = { x: 0, y: 0, size: 120, imgW: 0, imgH: 0 };

      const applyBox = () => {
        box.style.left = `${crop.x}px`;
        box.style.top = `${crop.y}px`;
        box.style.width = `${crop.size}px`;
        box.style.height = `${crop.size}px`;
      };

      const initBox = () => {
        const rect = imgEl.getBoundingClientRect();
        crop.imgW = rect.width || loadedImg.naturalWidth;
        crop.imgH = rect.height || loadedImg.naturalHeight;
        const side = Math.min(crop.imgW, crop.imgH);
        crop.size = Math.max(MIN_BOX, Math.round(side * 0.78));
        crop.x = Math.round((crop.imgW - crop.size) / 2);
        crop.y = Math.round((crop.imgH - crop.size) / 2);
        applyBox();
      };

      requestAnimationFrame(() => {
        if (imgEl.complete) initBox();
        else imgEl.addEventListener('load', initBox, { once: true });
      });

      let dragState = null;

      box.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const rect = imgEl.getBoundingClientRect();
        crop.imgW = rect.width || crop.imgW;
        crop.imgH = rect.height || crop.imgH;

        const handle = e.target.dataset.handle || 'move';
        dragState = {
          handle,
          startX: e.clientX,
          startY: e.clientY,
          origX: crop.x,
          origY: crop.y,
          origSize: crop.size,
        };
        box.setPointerCapture(e.pointerId);
      });

      box.addEventListener('pointermove', (e) => {
        if (!dragState) return;
        e.preventDefault();
        const dx = e.clientX - dragState.startX;
        const dy = e.clientY - dragState.startY;
        const maxW = crop.imgW;
        const maxH = crop.imgH;

        if (dragState.handle === 'move') {
          crop.x = Math.max(0, Math.min(maxW - crop.size, dragState.origX + dx));
          crop.y = Math.max(0, Math.min(maxH - crop.size, dragState.origY + dy));
          applyBox();
          return;
        }

        const h = dragState.handle;
        let delta = 0;
        if (h === 'se') delta = Math.max(dx, dy);
        else if (h === 'nw') delta = Math.max(-dx, -dy);
        else if (h === 'ne') delta = Math.max(dx, -dy);
        else if (h === 'sw') delta = Math.max(-dx, dy);
        else if (h === 'e') delta = dx;
        else if (h === 'w') delta = -dx;
        else if (h === 's') delta = dy;
        else if (h === 'n') delta = -dy;

        let newSize = dragState.origSize + delta;
        let newX = dragState.origX;
        let newY = dragState.origY;

        if (h.includes('w')) newX = dragState.origX + (dragState.origSize - newSize);
        if (h.includes('n')) newY = dragState.origY + (dragState.origSize - newSize);
        if (h === 'n' || h === 's') newX = dragState.origX - (newSize - dragState.origSize) / 2;
        if (h === 'e' || h === 'w') newY = dragState.origY - (newSize - dragState.origSize) / 2;

        const maxPossible = Math.min(maxW, maxH);
        newSize = Math.max(MIN_BOX, Math.min(maxPossible, newSize));

        if (h.includes('w')) newX = dragState.origX + (dragState.origSize - newSize);
        if (h.includes('n')) newY = dragState.origY + (dragState.origSize - newSize);

        newX = Math.max(0, Math.min(maxW - newSize, newX));
        newY = Math.max(0, Math.min(maxH - newSize, newY));

        crop.x = newX;
        crop.y = newY;
        crop.size = newSize;
        applyBox();
      });

      const endDrag = (e) => {
        if (dragState) {
          try { box.releasePointerCapture(e.pointerId); } catch (_) {}
          dragState = null;
        }
      };
      box.addEventListener('pointerup', endDrag);
      box.addEventListener('pointercancel', endDrag);

      el.querySelector('#btn-crop-rechoose').addEventListener('click', () => {
        rechooseInput.value = '';
        rechooseInput.click();
      });

      rechooseInput.addEventListener('change', (e) => {
        const nextFile = e.target.files?.[0];
        if (!nextFile) return;
        if (stacked) closeSelf();
        void openImageCropModal(nextFile, { onConfirm, onCancel, isStale, stacked });
      });

      confirmBtn.addEventListener('click', async () => {
        await runWithButtonLock(confirmBtn, () =>
          runWithKeyLock('portrait:save', async () => {
            if (isStale()) {
              closeSelf();
              return;
            }
            try {
              const effW = Math.max(1, crop.imgW || loadedImg.naturalWidth);
              const effH = Math.max(1, crop.imgH || loadedImg.naturalHeight);
              const scaleX = loadedImg.naturalWidth / effW;
              const scaleY = loadedImg.naturalHeight / effH;

              const sx = Math.max(0, Math.round(crop.x * scaleX));
              const sy = Math.max(0, Math.round(crop.y * scaleY));
              const sSize = Math.max(1, Math.round((crop.size || Math.min(effW, effH)) * Math.min(scaleX, scaleY)));

              const safeDataUrl = exportSafeCroppedDataUrl(loadedImg, sx, sy, sSize, OUTPUT_SIZE);
              if (isStale()) {
                closeSelf();
                return;
              }

              if (typeof onConfirm === 'function') {
                const ok = await onConfirm(safeDataUrl);
                if (ok === false) return;
              }
              closeSelf();
            } catch (err) {
              showErrorToast(err.message || 'Não foi possível salvar a imagem recortada.', 'Erro ao Salvar Imagem');
            }
          })
        );
      });

      wrap.addEventListener('dragstart', (e) => e.preventDefault());
  };

  if (stacked) {
    stackedBackdrop = document.createElement('div');
    stackedBackdrop.className = 'modal-backdrop';
    stackedBackdrop.style.zIndex = '1200';
    stackedBackdrop.innerHTML = `
      <div class="modal-container modal-lg" role="dialog" aria-modal="true" tabindex="-1">
        <div class="modal-header">
          <h2 class="modal-title">Imagem</h2>
          <button type="button" class="btn-icon" data-close-stacked aria-label="Fechar">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        <div class="modal-footer">${footerHtml}</div>
      </div>
    `;
    document.body.appendChild(stackedBackdrop);
    const modalEl = stackedBackdrop.querySelector('.modal-container');
    stackedBackdrop.querySelector('[data-close-stacked]')?.addEventListener('click', () => {
      closeSelf();
      if (typeof onCancel === 'function') onCancel();
    });
    stackedBackdrop.addEventListener('click', (e) => {
      if (e.target === stackedBackdrop) {
        closeSelf();
        if (typeof onCancel === 'function') onCancel();
      }
    });
    mountCrop(modalEl);
  } else {
    openModal({
      title: 'Imagem',
      size: 'lg',
      bodyHtml,
      footerHtml,
      onMount: mountCrop,
    });
  }

  return true;
}

/**
 * Modal de gerenciamento de Portrait (escolher arquivo -> Crop 1:1, ou colar URL HTTP/HTTPS, ou remover).
 */
export function openPortraitPickerModal({
  currentUrl = '',
  agentName = 'Agente',
  onSave,
  isStale = () => false,
}) {
  let pendingUrl = sanitizeImageUrl(currentUrl);
  let hasInvalidUrlInput = false;

  openModal({
    title: 'Ícone / Portrait do Agente',
    bodyHtml: `
      <div style="display:flex; align-items:center; gap:16px; flex-wrap:wrap">
        <div
          id="portrait-preview-box"
          class="agent-avatar"
          style="width:88px; height:88px; font-size:28px; border-radius:var(--radius-md)"
        ></div>

        <div style="display:flex; flex-direction:column; gap:8px; flex:1; min-width:200px">
          <div style="display:flex; gap:8px; flex-wrap:wrap">
            <button type="button" class="btn btn-primary btn-sm" id="btn-upload-portrait">Escolher imagem (com recorte)</button>
            <button type="button" class="btn btn-outline btn-sm" id="btn-clear-portrait">Remover</button>
          </div>
          <input type="file" id="portrait-file-input" accept="${ACCEPTED_ATTR}" class="hidden" />
          <span style="font-size:11px; color:var(--color-text-muted)">
            PNG, JPEG ou WebP — abre o recorte quadrado 1:1 antes de salvar.
          </span>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label" for="portrait-url-input">Ou cole a URL de uma imagem (HTTP/HTTPS)</label>
        <input
          id="portrait-url-input"
          type="url"
          placeholder="https://..."
        />
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-outline" data-close-modal>Cancelar</button>
      <button type="button" class="btn btn-primary" id="btn-save-portrait">Salvar Ícone</button>
    `,
    onMount: (el) => {
      const previewBox = el.querySelector('#portrait-preview-box');
      const fileInput = el.querySelector('#portrait-file-input');
      const urlInput = el.querySelector('#portrait-url-input');
      const saveBtn = el.querySelector('#btn-save-portrait');

      urlInput.value = pendingUrl && !pendingUrl.startsWith('data:') ? pendingUrl : '';
      renderSafePreviewInto(previewBox, pendingUrl, agentName);

      el.querySelector('#btn-upload-portrait').addEventListener('click', () => {
        fileInput.value = '';
        fileInput.click();
      });

      fileInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        void openImageCropModal(file, {
          isStale,
          onConfirm: async (croppedDataUrl) => {
            if (isStale()) return true;
            const res = await onSave(croppedDataUrl);
            if (res === false) return false;
            showNoticeToast('Imagem atualizada', 'Avatar recortado e salvo.');
            return true;
          },
        });
      });

      urlInput.addEventListener('input', () => {
        const raw = urlInput.value.trim();
        if (!raw) {
          pendingUrl = '';
          hasInvalidUrlInput = false;
          renderSafePreviewInto(previewBox, '', agentName);
          return;
        }
        const safe = sanitizeImageUrl(raw);
        if (safe) {
          pendingUrl = safe;
          hasInvalidUrlInput = false;
          renderSafePreviewInto(previewBox, safe, agentName);
        } else {
          pendingUrl = '';
          hasInvalidUrlInput = true;
          renderSafePreviewInto(previewBox, '', agentName);
        }
      });

      el.querySelector('#btn-clear-portrait').addEventListener('click', () => {
        urlInput.value = '';
        pendingUrl = '';
        hasInvalidUrlInput = false;
        renderSafePreviewInto(previewBox, '', agentName);
      });

      saveBtn.addEventListener('click', async () => {
        await runWithButtonLock(saveBtn, () =>
          runWithKeyLock('portrait:save', async () => {
            if (isStale()) {
              closeModal();
              return;
            }

            const rawUrl = urlInput.value.trim();
            if (hasInvalidUrlInput || (rawUrl && !sanitizeImageUrl(rawUrl))) {
              showErrorToast(
                'Informe uma URL válida usando protocolo http:// ou https:// (SVG e scripts não são permitidos).',
                'URL Inválida'
              );
              return;
            }

            const finalUrl = rawUrl ? sanitizeImageUrl(rawUrl) : sanitizeImageUrl(pendingUrl);
            if (pendingUrl && !finalUrl) {
              showErrorToast('Imagem inválida para salvamento.', 'Erro na Imagem');
              return;
            }

            try {
              const res = await onSave(finalUrl);
              if (res === false) return;
              closeModal();
              showNoticeToast('Imagem atualizada', finalUrl ? 'Ícone salvo com sucesso.' : 'Ícone removido.');
            } catch (err) {
              showErrorToast(err.message || 'Não foi possível salvar a imagem.', 'Erro ao Salvar Imagem');
            }
          })
        );
      });
    },
  });
}
