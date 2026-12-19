/**
 * Utilitário de Imagem + Modal de Recorte Quadrado (Crop 1:1)
 * Suporta mouse e toque (Pointer Events), 8 alças de redimensionamento,
 * máscara escurecida fora da seleção e exportação 300x300 em WebP/JPEG leve.
 */

import { closeModal, escapeHtml, getInitials, openModal } from './modal.js';

export function showNoticeToast(title, detail, isError = false) {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;

  const toast = document.createElement('div');
  toast.className = 'roll-toast';
  if (isError) {
    toast.style.borderColor = 'var(--color-danger)';
  }

  toast.innerHTML = `
    <div class="roll-toast-head">
      <span class="roll-toast-title" style="${isError ? 'color:var(--color-danger)' : ''}"></span>
    </div>
    <div style="font-size:12px; color:var(--color-text-secondary)"></div>
  `;

  toast.querySelector('.roll-toast-title').textContent = title;
  toast.lastElementChild.textContent = detail;

  stack.appendChild(toast);
  while (stack.children.length > 4) {
    stack.removeChild(stack.firstChild);
  }

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 200ms ease';
    setTimeout(() => toast.remove(), 220);
  }, 4200);
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      reject(new Error('Selecione um arquivo de imagem válido (PNG, JPG, WebP ou GIF).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo de imagem.'));
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Arquivo de imagem inválido ou corrompido.'));
    img.src = src;
  });
}

/**
 * Abre o modal "Imagem" com recorte quadrado 1:1 arrastável e redimensionável.
 */
export async function openImageCropModal(file, { onConfirm, onCancel = null } = {}) {
  let srcUrl;
  let loadedImg;
  try {
    srcUrl = await readFileAsDataUrl(file);
    loadedImg = await loadImage(srcUrl);
  } catch (err) {
    showNoticeToast('Erro na imagem', err.message, true);
    return;
  }

  const OUTPUT_SIZE = 300;
  const MIN_BOX = 48;

  openModal({
    title: 'Imagem',
    size: 'lg',
    bodyHtml: `
      <div class="crop-stage" id="crop-stage">
        <div class="crop-img-wrap" id="crop-img-wrap">
          <img id="crop-source-img" src="${srcUrl}" alt="Pré-visualização para recorte" draggable="false" />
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
      <input type="file" id="crop-rechoose-input" accept="image/*" class="hidden" />
    `,
    footerHtml: `
      <div style="display:flex; align-items:center; justify-content:center; gap:14px; width:100%; flex-wrap:wrap">
        <button type="button" class="btn btn-ghost" id="btn-crop-rechoose" style="color:var(--color-text)">Escolher outra imagem</button>
        <button type="button" class="btn btn-primary" id="btn-crop-confirm">Confirmar</button>
      </div>
    `,
    onMount: (el) => {
      const wrap = el.querySelector('#crop-img-wrap');
      const imgEl = el.querySelector('#crop-source-img');
      const box = el.querySelector('#crop-selection');
      const rechooseInput = el.querySelector('#crop-rechoose-input');

      // Estado da caixa em pixels relativos à imagem renderizada
      const crop = { x: 0, y: 0, size: 120, imgW: 0, imgH: 0 };

      const applyBox = () => {
        box.style.left = `${crop.x}px`;
        box.style.top = `${crop.y}px`;
        box.style.width = `${crop.size}px`;
        box.style.height = `${crop.size}px`;
      };

      const initBox = () => {
        const rect = imgEl.getBoundingClientRect();
        crop.imgW = rect.width;
        crop.imgH = rect.height;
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

      // Drag & Resize unificado (mouse + touch via Pointer Events)
      let dragState = null;

      box.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const rect = imgEl.getBoundingClientRect();
        crop.imgW = rect.width;
        crop.imgH = rect.height;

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

        // Limites mínimos e máximos dentro da imagem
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

      // Escolher outra imagem
      el.querySelector('#btn-crop-rechoose').addEventListener('click', () => {
        rechooseInput.value = '';
        rechooseInput.click();
      });

      rechooseInput.addEventListener('change', (e) => {
        const nextFile = e.target.files?.[0];
        if (!nextFile) return;
        openImageCropModal(nextFile, { onConfirm, onCancel });
      });

      // Confirmar recorte -> Canvas 300x300
      el.querySelector('#btn-crop-confirm').addEventListener('click', async () => {
        const scaleX = loadedImg.naturalWidth / Math.max(1, crop.imgW);
        const scaleY = loadedImg.naturalHeight / Math.max(1, crop.imgH);

        const sx = Math.max(0, Math.round(crop.x * scaleX));
        const sy = Math.max(0, Math.round(crop.y * scaleY));
        const sSize = Math.max(1, Math.round(crop.size * Math.min(scaleX, scaleY)));

        const canvas = document.createElement('canvas');
        canvas.width = OUTPUT_SIZE;
        canvas.height = OUTPUT_SIZE;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);
        ctx.drawImage(loadedImg, sx, sy, sSize, sSize, 0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

        let dataUrl = canvas.toDataURL('image/webp', 0.85);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        }

        closeModal();
        if (typeof onConfirm === 'function') {
          await onConfirm(dataUrl);
        }
      });

      // Mantém wrap focado apenas no tamanho real da imagem
      wrap.addEventListener('dragstart', (e) => e.preventDefault());
    },
  });
}

/**
 * Modal de gerenciamento de Portrait (escolher arquivo -> abre Crop 1:1, ou colar URL, ou remover).
 */
export function openPortraitPickerModal({ currentUrl = '', agentName = 'Agente', onSave }) {
  let pendingUrl = currentUrl || '';

  const renderPreviewInner = (url) =>
    url
      ? `<img src="${escapeHtml(url)}" alt="${escapeHtml(agentName)}" style="width:100%; height:100%; object-fit:cover" />`
      : escapeHtml(getInitials(agentName));

  openModal({
    title: 'Ícone / Portrait do Agente',
    bodyHtml: `
      <div style="display:flex; align-items:center; gap:16px; flex-wrap:wrap">
        <div
          id="portrait-preview-box"
          class="agent-avatar"
          style="width:88px; height:88px; font-size:28px; border-radius:var(--radius-md)"
        >${renderPreviewInner(pendingUrl)}</div>

        <div style="display:flex; flex-direction:column; gap:8px; flex:1; min-width:200px">
          <div style="display:flex; gap:8px; flex-wrap:wrap">
            <button type="button" class="btn btn-primary btn-sm" id="btn-upload-portrait">Escolher imagem (com recorte)</button>
            <button type="button" class="btn btn-outline btn-sm" id="btn-clear-portrait">Remover</button>
          </div>
          <input type="file" id="portrait-file-input" accept="image/*" class="hidden" />
          <span style="font-size:11px; color:var(--color-text-muted)">
            PNG, JPG ou WebP — abre o recorte quadrado 1:1 antes de salvar.
          </span>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label" for="portrait-url-input">Ou cole a URL de uma imagem</label>
        <input
          id="portrait-url-input"
          type="url"
          value="${pendingUrl.startsWith('data:') ? '' : escapeHtml(pendingUrl)}"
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

      const updatePreview = (url) => {
        pendingUrl = url;
        previewBox.innerHTML = renderPreviewInner(url);
      };

      el.querySelector('#btn-upload-portrait').addEventListener('click', () => {
        fileInput.value = '';
        fileInput.click();
      });

      fileInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        openImageCropModal(file, {
          onConfirm: async (croppedDataUrl) => {
            await onSave(croppedDataUrl);
            showNoticeToast('Imagem atualizada', 'Avatar recortado e salvo na ficha.');
          },
        });
      });

      urlInput.addEventListener('input', () => {
        updatePreview(urlInput.value.trim());
      });

      el.querySelector('#btn-clear-portrait').addEventListener('click', () => {
        urlInput.value = '';
        updatePreview('');
      });

      el.querySelector('#btn-save-portrait').addEventListener('click', async () => {
        closeModal();
        await onSave(pendingUrl);
      });
    },
  });
}
