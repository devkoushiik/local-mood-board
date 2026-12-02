import { CanvasItem, Point, Rect, ViewportState } from '../types/board';

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 8.0;

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function worldToScreen(wx: number, wy: number, vp: ViewportState): Point {
  return {
    x: wx * vp.zoom + vp.panX,
    y: wy * vp.zoom + vp.panY,
  };
}

export function screenToWorld(sx: number, sy: number, vp: ViewportState): Point {
  return {
    x: (sx - vp.panX) / vp.zoom,
    y: (sy - vp.panY) / vp.zoom,
  };
}

export function zoomAtPoint(
  vp: ViewportState,
  targetZoom: number,
  screenX: number,
  screenY: number
): ViewportState {
  const nextZoom = clampZoom(targetZoom);
  const worldPos = screenToWorld(screenX, screenY, vp);
  return {
    zoom: nextZoom,
    panX: screenX - worldPos.x * nextZoom,
    panY: screenY - worldPos.y * nextZoom,
  };
}

export function pointInRect(px: number, py: number, r: Rect): boolean {
  return px >= r.x && px <= r.x + r.width && py >= r.y && py <= r.y + r.height;
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

export function getItemsBounds(items: CanvasItem[]): Rect | null {
  if (items.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const item of items) {
    if (item.x < minX) minX = item.x;
    if (item.y < minY) minY = item.y;
    if (item.x + item.width > maxX) maxX = item.x + item.width;
    if (item.y + item.height > maxY) maxY = item.y + item.height;
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function computeFitViewport(
  items: CanvasItem[],
  canvasWidth: number,
  canvasHeight: number,
  padding = 80
): ViewportState {
  const bounds = getItemsBounds(items);
  if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
    return {
      panX: canvasWidth / 2,
      panY: canvasHeight / 2,
      zoom: 1,
    };
  }

  const availW = Math.max(100, canvasWidth - padding * 2);
  const availH = Math.max(100, canvasHeight - padding * 2);
  const rawZoom = Math.min(availW / bounds.width, availH / bounds.height);
  const zoom = clampZoom(Math.min(rawZoom, 1.25));

  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;

  return {
    zoom,
    panX: canvasWidth / 2 - centerX * zoom,
    panY: canvasHeight / 2 - centerY * zoom,
  };
}

