export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CanvasItem {
  id: string;
  blobId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  naturalWidth: number;
  naturalHeight: number;
  zIndex: number;
  createdAt: number;
}

export interface ViewportState {
  panX: number;
  panY: number;
  zoom: number;
}

export type ThemeMode = 'light' | 'dark';

export type ToolMode = 'select' | 'hand';

export type HandlePosition = 'nw' | 'ne' | 'sw' | 'se';

