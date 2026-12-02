import { getItemsBounds } from '../engine/coordinates';
import { CanvasItem } from '../types/board';

export function isImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(file.name);
}

export async function createImageBitmapFromBlob(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob);
  } catch {
    // Fallback via HTMLImageElement + offscreen canvas
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to decode image'));
        el.src = url;
      });
      try {
        return await createImageBitmap(img);
      } catch {
        const w = Math.max(1, img.naturalWidth || img.width || 300);
        const h = Math.max(1, img.naturalHeight || img.height || 300);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable');
        ctx.drawImage(img, 0, 0, w, h);
        return await createImageBitmap(canvas);
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

export function calculateInitialDisplaySize(
  naturalWidth: number,
  naturalHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  zoom: number
): { width: number; height: number } {
  const safeW = Math.max(1, naturalWidth);
  const safeH = Math.max(1, naturalHeight);
  const maxScreenW = Math.max(220, Math.min(viewportWidth * 0.48, 580));
  const maxScreenH = Math.max(180, Math.min(viewportHeight * 0.58, 500));

  const screenW = safeW * zoom;
  const screenH = safeH * zoom;
  const shrinkFactor = Math.min(1, maxScreenW / screenW, maxScreenH / screenH);

  return {
    width: Math.max(24, safeW * shrinkFactor),
    height: Math.max(24, safeH * shrinkFactor),
  };
}

export function extractImagesFromClipboardEvent(e: ClipboardEvent): File[] {
  const files: File[] = [];
  const data = e.clipboardData;
  if (!data) return files;

  if (data.items && data.items.length > 0) {
    for (let i = 0; i < data.items.length; i++) {
      const item = data.items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          files.push(
            file.type
              ? file
              : new File([file], file.name || 'pasted-image.png', {
                  type: item.type,
                })
          );
        }
      }
    }
  }

  if (files.length === 0 && data.files && data.files.length > 0) {
    for (let i = 0; i < data.files.length; i++) {
      const file = data.files[i];
      if (isImageFile(file)) {
        files.push(file);
      }
    }
  }

  // Fallback: extract embedded data:image/* or inline <svg> from HTML / plain text clipboard payloads
  if (files.length === 0) {
    const html = data.getData('text/html');
    const text = data.getData('text/plain').trim();

    const dataUrlMatch =
      html.match(/src=["'](data:image\/[^"']+)["']/i) ||
      (text.startsWith('data:image/') ? [text, text] : null);

    if (dataUrlMatch && dataUrlMatch[1]) {
      const file = dataUrlToFile(dataUrlMatch[1]);
      if (file) files.push(file);
    } else {
      const svgSource = html.includes('<svg')
        ? html.slice(html.indexOf('<svg'), html.lastIndexOf('</svg>') + 6)
        : text.startsWith('<svg') && text.endsWith('</svg>')
          ? text
          : '';
      if (svgSource) {
        const blob = new Blob([svgSource], { type: 'image/svg+xml' });
        files.push(new File([blob], 'pasted-vector.svg', { type: 'image/svg+xml' }));
      }
    }
  }

  return files;
}

function dataUrlToFile(dataUrl: string): File | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const header = dataUrl.slice(0, commaIdx);
    const body = dataUrl.slice(commaIdx + 1);
    const mimeMatch = header.match(/^data:(image\/[^;]+)/i);
    const mime = mimeMatch ? mimeMatch[1] : 'image/png';
    const isBase64 = /;base64/i.test(header);

    const bytes = isBase64
      ? Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
      : new TextEncoder().encode(decodeURIComponent(body));

    return new File([bytes], 'pasted-image.png', { type: mime });
  } catch {
    return null;
  }
}

export function extractImagesFromDataTransfer(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const files: File[] = [];
  if (dt.files && dt.files.length > 0) {
    for (let i = 0; i < dt.files.length; i++) {
      const file = dt.files[i];
      if (isImageFile(file)) {
        files.push(file);
      }
    }
  }
  return files;
}

async function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('Failed to encode PNG'));
      }
    }, 'image/png');
  });
}

export async function blobToPngBlob(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') {
    return blob;
  }
  const bitmap = await createImageBitmapFromBlob(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.drawImage(bitmap, 0, 0);
    return await canvasToPngBlob(canvas);
  } finally {
    bitmap.close();
  }
}

export async function compositeItemsToPng(
  selectedItems: CanvasItem[],
  bitmaps: Map<string, ImageBitmap>,
  blobs: Map<string, Blob>
): Promise<Blob> {
  const sorted = [...selectedItems].sort((a, b) => a.zIndex - b.zIndex);
  const bounds = getItemsBounds(sorted);
  if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
    throw new Error('Empty selection bounds');
  }

  // Preserve highest source resolution ratio among selected screenshots, capped cleanly
  let maxSourceRatio = 1;
  for (const item of sorted) {
    const ratio = item.naturalWidth / Math.max(1, item.width);
    if (ratio > maxSourceRatio) maxSourceRatio = ratio;
  }

  const maxExportDim = 4096;
  const maxAllowedRatio = Math.min(
    maxExportDim / bounds.width,
    maxExportDim / bounds.height
  );
  const exportScale = Math.max(0.25, Math.min(maxSourceRatio, maxAllowedRatio, 4));

  const outW = Math.max(1, Math.round(bounds.width * exportScale));
  const outH = Math.max(1, Math.round(bounds.height * exportScale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  for (const item of sorted) {
    let bitmap = bitmaps.get(item.blobId);
    let tempBitmap: ImageBitmap | null = null;
    if (!bitmap) {
      const blob = blobs.get(item.blobId);
      if (!blob) continue;
      tempBitmap = await createImageBitmapFromBlob(blob);
      bitmap = tempBitmap;
    }

    const dx = (item.x - bounds.x) * exportScale;
    const dy = (item.y - bounds.y) * exportScale;
    const dw = item.width * exportScale;
    const dh = item.height * exportScale;
    ctx.drawImage(bitmap, dx, dy, dw, dh);

    if (tempBitmap) {
      tempBitmap.close();
    }
  }

  return canvasToPngBlob(canvas);
}

export async function copySelectionToClipboard(
  selectedItems: CanvasItem[],
  bitmaps: Map<string, ImageBitmap>,
  blobs: Map<string, Blob>
): Promise<number> {
  if (selectedItems.length === 0) {
    throw new Error('Nothing selected');
  }

  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    throw new Error('Clipboard API requires HTTPS or localhost');
  }

  if (selectedItems.length === 1) {
    const item = selectedItems[0];
    const blob = blobs.get(item.blobId);
    if (!blob) throw new Error('Image data missing');

    if (blob.type === 'image/png') {
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': blob }),
      ]);
      return 1;
    }

    try {
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': blobToPngBlob(blob) }),
      ]);
    } catch {
      const pngBlob = await blobToPngBlob(blob);
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': pngBlob }),
      ]);
    }
    return 1;
  }

  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'image/png': compositeItemsToPng(selectedItems, bitmaps, blobs),
      }),
    ]);
  } catch {
    const pngBlob = await compositeItemsToPng(selectedItems, bitmaps, blobs);
    await navigator.clipboard.write([
      new ClipboardItem({ 'image/png': pngBlob }),
    ]);
  }

  return selectedItems.length;
}

