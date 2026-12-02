import {
  getItemsBounds,
  pointInRect,
  worldToScreen,
} from './coordinates';
import {
  CanvasItem,
  HandlePosition,
  Rect,
  ThemeMode,
  ViewportState,
} from '../types/board';

export interface RenderState {
  items: CanvasItem[];
  bitmaps: Map<string, ImageBitmap>;
  viewport: ViewportState;
  selectedIds: Set<string>;
  hoveredId: string | null;
  marqueeRectWorld: Rect | null;
  theme: ThemeMode;
  isResizing: boolean;
  copyFlashUntil: number;
  copyFlashIds: Set<string>;
}

const HANDLE_SIZE = 8;
const HANDLE_HIT_RADIUS = 12;

export function getHandleScreenPositions(
  item: CanvasItem,
  vp: ViewportState
): Record<HandlePosition, { x: number; y: number }> {
  const tl = worldToScreen(item.x, item.y, vp);
  const br = worldToScreen(item.x + item.width, item.y + item.height, vp);
  return {
    nw: { x: tl.x, y: tl.y },
    ne: { x: br.x, y: tl.y },
    sw: { x: tl.x, y: br.y },
    se: { x: br.x, y: br.y },
  };
}

export function hitTestHandle(
  screenX: number,
  screenY: number,
  item: CanvasItem,
  vp: ViewportState
): HandlePosition | null {
  const handles = getHandleScreenPositions(item, vp);
  const order: HandlePosition[] = ['nw', 'ne', 'sw', 'se'];
  for (const key of order) {
    const pos = handles[key];
    if (
      Math.abs(screenX - pos.x) <= HANDLE_HIT_RADIUS &&
      Math.abs(screenY - pos.y) <= HANDLE_HIT_RADIUS
    ) {
      return key;
    }
  }
  return null;
}

export function hitTestItem(
  worldX: number,
  worldY: number,
  items: CanvasItem[]
): CanvasItem | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (
      pointInRect(worldX, worldY, {
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height,
      })
    ) {
      return item;
    }
  }
  return null;
}

function drawDotGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  vp: ViewportState,
  theme: ThemeMode
): void {
  let step = 32;
  while (step * vp.zoom < 18) {
    step *= 2;
  }
  while (step * vp.zoom > 96 && step > 16) {
    step /= 2;
  }

  const startX = Math.floor(-vp.panX / vp.zoom / step) * step;
  const startY = Math.floor(-vp.panY / vp.zoom / step) * step;
  const endX = Math.ceil((width - vp.panX) / vp.zoom / step) * step;
  const endY = Math.ceil((height - vp.panY) / vp.zoom / step) * step;

  const cols = (endX - startX) / step;
  const rows = (endY - startY) / step;
  if (cols * rows > 14000) return;

  ctx.fillStyle = theme === 'dark' ? '#25252a' : '#dddad1';
  const dotSize = vp.zoom < 0.3 ? 1.5 : 2;
  const halfDot = dotSize / 2;

  ctx.beginPath();
  for (let wx = startX; wx <= endX; wx += step) {
    const sx = wx * vp.zoom + vp.panX;
    for (let wy = startY; wy <= endY; wy += step) {
      const sy = wy * vp.zoom + vp.panY;
      ctx.rect(sx - halfDot, sy - halfDot, dotSize, dotSize);
    }
  }
  ctx.fill();
}

export function renderBoard(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dpr: number,
  state: RenderState
): boolean {
  const {
    items,
    bitmaps,
    viewport: vp,
    selectedIds,
    hoveredId,
    marqueeRectWorld,
    theme,
    isResizing,
    copyFlashUntil,
    copyFlashIds,
  } = state;

  ctx.save();
  ctx.scale(dpr, dpr);

  // Background
  ctx.fillStyle = theme === 'dark' ? '#111113' : '#f7f6f3';
  ctx.fillRect(0, 0, width, height);

  // Adaptive dot grid
  drawDotGrid(ctx, width, height, vp, theme);

  const accentColor = theme === 'dark' ? '#60a5fa' : '#2563eb';
  const itemBorderColor =
    theme === 'dark' ? 'rgba(255, 255, 255, 0.11)' : 'rgba(20, 20, 19, 0.1)';
  const placeholderColor =
    theme === 'dark' ? 'rgba(255, 255, 255, 0.05)' : 'rgba(20, 20, 19, 0.04)';

  const selectedItems: CanvasItem[] = [];

  // Draw screenshots sorted by zIndex (items array is already zIndex-sorted)
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  for (const item of items) {
    const isSelected = selectedIds.has(item.id);
    if (isSelected) selectedItems.push(item);

    const sx = item.x * vp.zoom + vp.panX;
    const sy = item.y * vp.zoom + vp.panY;
    const sw = item.width * vp.zoom;
    const sh = item.height * vp.zoom;

    // Frustum culling
    if (sx + sw < -4 || sy + sh < -4 || sx > width + 4 || sy > height + 4) {
      continue;
    }

    const bitmap = bitmaps.get(item.blobId);
    if (bitmap && bitmap.width > 0 && bitmap.height > 0) {
      // Whisper-subtle shadow so screenshots separate softly from canvas
      ctx.save();
      ctx.shadowColor =
        theme === 'dark' ? 'rgba(0, 0, 0, 0.38)' : 'rgba(20, 20, 19, 0.06)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;
      ctx.drawImage(bitmap, sx, sy, sw, sh);
      ctx.restore();
    } else {
      ctx.fillStyle = placeholderColor;
      ctx.fillRect(sx, sy, sw, sh);
    }

    // Hairline border around image edges (crucial for white screenshots on light canvas)
    ctx.strokeStyle = itemBorderColor;
    ctx.lineWidth = 1;
    ctx.strokeRect(sx + 0.5, sy + 0.5, Math.max(0, sw - 1), Math.max(0, sh - 1));

    // Hover outline
    if (!isSelected && hoveredId === item.id) {
      ctx.strokeStyle =
        theme === 'dark'
          ? 'rgba(96, 165, 250, 0.55)'
          : 'rgba(37, 99, 235, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(sx, sy, sw, sh);
    }
  }

  // Draw selection outlines
  for (const item of selectedItems) {
    const sx = item.x * vp.zoom + vp.panX;
    const sy = item.y * vp.zoom + vp.panY;
    const sw = item.width * vp.zoom;
    const sh = item.height * vp.zoom;

    if (sx + sw < -24 || sy + sh < -24 || sx > width + 24 || sy > height + 24) {
      continue;
    }

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(sx, sy, sw, sh);
  }

  // Single selection corner handles + optional active resize dimensions
  if (selectedItems.length === 1) {
    const item = selectedItems[0];
    const handles = getHandleScreenPositions(item, vp);
    const half = HANDLE_SIZE / 2;

    for (const key of ['nw', 'ne', 'sw', 'se'] as HandlePosition[]) {
      const h = handles[key];
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(h.x - half, h.y - half, HANDLE_SIZE, HANDLE_SIZE, 2);
      ctx.fill();
      ctx.stroke();
    }

    if (isResizing) {
      const label = `${Math.round(item.width)} × ${Math.round(item.height)}`;
      const bottomCenterX = (handles.sw.x + handles.se.x) / 2;
      const bottomY = handles.sw.y + 12;

      ctx.font = '500 11px "JetBrains Mono", monospace';
      const metrics = ctx.measureText(label);
      const pillW = metrics.width + 14;
      const pillH = 22;

      ctx.fillStyle = theme === 'dark' ? '#f4f4f2' : '#141413';
      ctx.beginPath();
      ctx.roundRect(bottomCenterX - pillW / 2, bottomY, pillW, pillH, 6);
      ctx.fill();

      ctx.fillStyle = theme === 'dark' ? '#111113' : '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bottomCenterX, bottomY + pillH / 2 + 0.5);
    }
  } else if (selectedItems.length > 1) {
    // Group bounding box
    const bounds = getItemsBounds(selectedItems);
    if (bounds) {
      const sx = bounds.x * vp.zoom + vp.panX;
      const sy = bounds.y * vp.zoom + vp.panY;
      const sw = bounds.width * vp.zoom;
      const sh = bounds.height * vp.zoom;

      ctx.save();
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(sx - 4, sy - 4, sw + 8, sh + 8);
      ctx.restore();
    }
  }

  // Copy flash feedback animation
  const now = performance.now();
  let needsAnimationFrame = false;
  if (copyFlashUntil > now && copyFlashIds.size > 0) {
    const progress = 1 - (copyFlashUntil - now) / 360;
    const alpha = Math.max(0, 1 - progress);
    const expand = progress * 8;
    needsAnimationFrame = true;

    ctx.save();
    ctx.strokeStyle =
      theme === 'dark'
        ? `rgba(96, 165, 250, ${alpha})`
        : `rgba(37, 99, 235, ${alpha})`;
    ctx.lineWidth = 2.5;
    for (const item of items) {
      if (!copyFlashIds.has(item.id)) continue;
      const sx = item.x * vp.zoom + vp.panX;
      const sy = item.y * vp.zoom + vp.panY;
      const sw = item.width * vp.zoom;
      const sh = item.height * vp.zoom;
      ctx.strokeRect(sx - expand, sy - expand, sw + expand * 2, sh + expand * 2);
    }
    ctx.restore();
  }

  // Marquee selection rectangle
  if (marqueeRectWorld) {
    const sx = marqueeRectWorld.x * vp.zoom + vp.panX;
    const sy = marqueeRectWorld.y * vp.zoom + vp.panY;
    const sw = marqueeRectWorld.width * vp.zoom;
    const sh = marqueeRectWorld.height * vp.zoom;

    ctx.fillStyle =
      theme === 'dark' ? 'rgba(96, 165, 250, 0.12)' : 'rgba(37, 99, 235, 0.08)';
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1;
    ctx.fillRect(sx, sy, sw, sh);
    ctx.strokeRect(sx + 0.5, sy + 0.5, sw, sh);
  }

  ctx.restore();
  return needsAnimationFrame;
}

